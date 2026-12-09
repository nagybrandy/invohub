<?php
/**
 * SendOrderJob: payload building, sending to the stub, outcome recording, retries.
 *
 * @package InvoHub_For_WooCommerce
 */

use InvoHub\WooCommerce\Log\LogTable;
use InvoHub\WooCommerce\Settings;
use InvoHub\WooCommerce\Sync\Dispatcher;
use InvoHub\WooCommerce\Sync\SendOrderJob;

class SendOrderJobTest extends IntegrationTestCase {

	const PATH = '/api/v1/webshop/orders';

	private function run_job( $order, $force = false ) {
		( new SendOrderJob() )->run( $order->get_id(), $force );
		return $this->reload( $order->get_id() );
	}

	public function test_builds_the_payload_and_posts_it_with_the_bearer_key() {
		$this->stub_orders_ok( 'finalized' );
		$order = $this->make_order();
		$order->update_status( 'completed' );

		$this->run_job( $order );

		$calls = $this->stub->requests_to( 'POST', self::PATH );
		$this->assertCount( 1, $calls );
		$call = $calls[0];
		$this->assertSame( Settings::base_url() . self::PATH, $call['url'] );
		$this->assertSame( 'Bearer ' . self::FAKE_KEY, $call['headers']['Authorization'] );
		$this->assertStringStartsWith( 'InvoHub-WooCommerce/', $call['headers']['User-Agent'] );
		$body = $call['body'];
		$this->assertSame( 'woocommerce', $body['shop']['platform'] );
		$this->assertSame( 'live', $body['mode'] );
		$this->assertSame( (string) $order->get_id(), (string) $body['order']['id'] );
		$this->assertSame( 'Test', $body['buyer']['firstName'] );
		$this->assertCount( 1, $body['lines'] );
		$this->assertStringNotContainsString( 'ih_sk_', wp_json_encode( $body ), 'the key is never part of the payload' );
	}

	public function test_test_mode_is_sent_as_mode_test() {
		update_option( Settings::OPT_TEST_MODE, '1' );
		$this->stub_orders_ok( 'dryRun' );
		$order = $this->make_order();
		$fresh = $this->run_job( $order );
		$calls = $this->stub->requests_to( 'POST', self::PATH );
		$this->assertSame( 'test', $calls[0]['body']['mode'] );
		$this->assertSame( 'sent', $fresh->get_meta( '_invohub_state' ), 'a dry run never counts as an invoice' );
	}

	public function test_finalized_outcome_stores_state_number_and_a_note() {
		$this->stub_orders_ok( 'finalized' );
		$order = $this->make_order();
		$fresh = $this->run_job( $order );
		$this->assertSame( 'finalized', $fresh->get_meta( '_invohub_state' ) );
		$this->assertSame( 'INV-2026-0001', $fresh->get_meta( '_invohub_invoice_number' ) );
		$this->assertSame( 1, (int) $fresh->get_meta( '_invohub_attempts' ) );
		$notes = wc_get_order_notes( array( 'order_id' => $order->get_id() ) );
		$this->assertStringContainsString( 'INV-2026-0001', implode( ' ', wp_list_pluck( $notes, 'content' ) ) );
	}

	public function test_draft_outcome_stores_reason_codes_only() {
		$this->stub_orders_ok( 'draft' );
		$order = $this->make_order();
		$fresh = $this->run_job( $order );
		$this->assertSame( 'draft', $fresh->get_meta( '_invohub_state' ) );
		$this->assertSame( array( 'invalidTaxNumber' ), $fresh->get_meta( '_invohub_reasons' ) );
	}

	public function test_503_schedules_a_retry_with_backoff() {
		$this->stub->on( 'POST', self::PATH, 503, array( 'code' => 'unavailable' ) );
		$order = $this->make_order();
		$fresh = $this->run_job( $order );

		$this->assertSame( 'queued', $fresh->get_meta( '_invohub_state' ) );
		$this->assertSame( 'unavailable', $fresh->get_meta( '_invohub_last_error' ) );
		$retry = as_get_scheduled_actions(
			array(
				'hook'   => Dispatcher::HOOK,
				'group'  => 'invohub',
				'status' => \ActionScheduler_Store::STATUS_PENDING,
			)
		);
		$this->assertCount( 1, $retry );
		$action = array_values( $retry )[0];
		$delay  = $action->get_schedule()->get_date()->getTimestamp() - time();
		$this->assertGreaterThan( 250, $delay );
		$this->assertLessThanOrEqual( 300, $delay, 'first retry after about 5 minutes' );
	}

	public function test_gives_up_after_the_last_backoff_step() {
		$this->stub->on( 'POST', self::PATH, 503, array( 'code' => 'unavailable' ) );
		$order = $this->make_order();
		$order->update_meta_data( '_invohub_attempts', 5 );
		$order->save();
		$fresh = $this->run_job( $order );
		$this->assertSame( 'failed', $fresh->get_meta( '_invohub_state' ) );
		$this->assertSame( array(), $this->pending_actions( Dispatcher::HOOK ) );
	}

	public function test_401_fails_immediately_and_raises_the_connection_notice() {
		$this->stub->on( 'POST', self::PATH, 401, array( 'code' => 'unauthorized' ) );
		$order = $this->make_order();
		$fresh = $this->run_job( $order );

		$this->assertSame( 'failed', $fresh->get_meta( '_invohub_state' ) );
		$this->assertSame( array(), $this->pending_actions( Dispatcher::HOOK ), 'no retry for a rejected key' );
		$conn = get_option( Settings::OPT_CONNECTION );
		$this->assertTrue( $conn['auth_failed'] );

		wp_set_current_user( self::factory()->user->create( array( 'role' => 'administrator' ) ) );
		ob_start();
		\InvoHub\WooCommerce\Plugin::connection_notice();
		$this->assertStringContainsString( 'notice-error', ob_get_clean() );
	}

	public function test_a_later_success_clears_the_connection_notice() {
		update_option( Settings::OPT_CONNECTION, array( 'auth_failed' => true ), false );
		$this->stub_orders_ok( 'finalized' );
		$this->run_job( $this->make_order() );
		$conn = get_option( Settings::OPT_CONNECTION );
		$this->assertFalse( $conn['auth_failed'] );
	}

	public function test_400_is_not_retried() {
		$this->stub->on( 'POST', self::PATH, 400, array( 'code' => 'invalidPayload' ) );
		$fresh = $this->run_job( $this->make_order() );
		$this->assertSame( 'failed', $fresh->get_meta( '_invohub_state' ) );
		$this->assertSame( array(), $this->pending_actions( Dispatcher::HOOK ) );
	}

	public function test_force_flag_is_added_to_the_payload() {
		$this->stub_orders_ok( 'draft' );
		$this->run_job( $this->make_order(), true );
		$calls = $this->stub->requests_to( 'POST', self::PATH );
		$this->assertTrue( $calls[0]['body']['force'] );
	}

	public function test_cancelled_order_is_skipped_without_a_request() {
		$order = $this->make_order();
		$order->update_status( 'cancelled' );
		$fresh = $this->run_job( $order );
		$this->assertSame( 'skipped', $fresh->get_meta( '_invohub_state' ) );
		$this->assertSame( array(), $this->stub->requests );
	}

	public function test_missing_key_sends_nothing_and_is_retryable() {
		update_option( Settings::OPT_API_KEY, '', false );
		$fresh = $this->run_job( $this->make_order() );
		$this->assertSame( array(), $this->stub->requests );
		$this->assertSame( 'queued', $fresh->get_meta( '_invohub_state' ) );
	}

	public function test_log_rows_hold_codes_only_never_the_key_or_personal_data() {
		global $wpdb;
		$this->stub_orders_ok( 'draft' );
		$this->run_job( $this->make_order() );
		$rows = LogTable::recent( 10 );
		$this->assertNotEmpty( $rows );
		$dump = wp_json_encode( $rows );
		foreach ( array( 'ih_sk_', 'ih_pk_', 'buyer@example.test', 'Teszt utca', 'Buyer' ) as $secret ) {
			$this->assertStringNotContainsString( $secret, $dump );
		}
	}

	public function test_job_runs_through_action_scheduler_hook() {
		$this->stub_orders_ok( 'finalized' );
		$order = $this->make_order();
		$order->update_status( 'completed' );
		do_action( Dispatcher::HOOK, $order->get_id() );
		$this->assertSame( 'finalized', $this->reload( $order->get_id() )->get_meta( '_invohub_state' ) );
	}
}
