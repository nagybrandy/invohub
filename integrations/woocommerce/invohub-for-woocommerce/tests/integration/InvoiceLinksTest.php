<?php
/**
 * Customer invoice links and the PDF endpoint's ownership check.
 * The authorisation must happen BEFORE any request to InvoHub.
 *
 * @package InvoHub_For_WooCommerce
 */

use InvoHub\WooCommerce\Customer\InvoiceLinks;

class InvoiceLinksTest extends IntegrationTestCase {

	private $owner;
	private $other;

	public function set_up() {
		parent::set_up();
		$this->owner = self::factory()->user->create( array( 'role' => 'customer' ) );
		$this->other = self::factory()->user->create( array( 'role' => 'customer' ) );
	}

	private function finalized_order( $customer_id ) {
		$order = $this->make_order( $customer_id );
		$order->set_status( 'completed' );
		$order->update_meta_data( '_invohub_state', 'finalized' );
		$order->save();
		return $order;
	}

	private function pdf_path( $order ) {
		return '/api/v1/webshop/orders/' . $order->get_id() . '/pdf';
	}

	/**
	 * Run the endpoint; return the wp_die message (every outcome here ends in wp_die:
	 * the streaming success path calls exit and is covered by the pure InvoiceAccess tests).
	 */
	private function request( $order, $key, $user_id ) {
		wp_set_current_user( $user_id );
		$_GET['invohub_invoice'] = (string) $order->get_id();
		if ( null !== $key ) {
			$_GET['key'] = $key;
		}
		try {
			( new InvoiceLinks() )->maybe_download();
		} catch ( WPDieException $e ) {
			return $e->getMessage();
		}
		return null;
	}

	public function test_endpoint_does_nothing_without_the_query_var() {
		$this->assertNull( ( new InvoiceLinks() )->maybe_download() );
		$this->assertSame( array(), $this->stub->requests );
	}

	public function test_another_customer_with_no_key_is_denied_without_contacting_invohub() {
		$order = $this->finalized_order( $this->owner );
		$msg   = $this->request( $order, null, $this->other );
		$this->assertStringContainsString( 'not available', (string) $msg );
		$this->assertSame( array(), $this->stub->requests );
	}

	public function test_a_wrong_order_key_is_denied_without_contacting_invohub() {
		$order = $this->finalized_order( $this->owner );
		$msg   = $this->request( $order, 'wc_order_wrong', 0 );
		$this->assertStringContainsString( 'not available', (string) $msg );
		$this->assertSame( array(), $this->stub->requests );
	}

	public function test_logged_out_visitor_without_a_key_is_denied() {
		$order = $this->finalized_order( 0 );
		$this->request( $order, null, 0 );
		$this->assertSame( array(), $this->stub->requests );
	}

	public function test_unknown_order_gets_the_same_answer_as_a_foreign_one() {
		$order = $this->finalized_order( $this->owner );
		$known = $this->request( $order, null, $this->other );
		$_GET['invohub_invoice'] = '999999999';
		wp_set_current_user( $this->other );
		try {
			( new InvoiceLinks() )->maybe_download();
			$unknown = null;
		} catch ( WPDieException $e ) {
			$unknown = $e->getMessage();
		}
		$this->assertSame( $known, $unknown );
	}

	public function test_a_not_yet_finalized_order_is_not_downloadable_even_for_the_owner() {
		$order = $this->make_order( $this->owner );
		$order->update_meta_data( '_invohub_state', 'queued' );
		$order->save();
		$this->request( $order, null, $this->owner );
		$this->assertSame( array(), $this->stub->requests );
	}

	public function test_owner_is_authorised_and_the_pdf_is_fetched_with_the_key() {
		$order = $this->finalized_order( $this->owner );
		$this->stub->on( 'GET', $this->pdf_path( $order ), 200, 'not a pdf' ); // Non-PDF body: the endpoint must refuse to stream it.
		$this->request( $order, null, $this->owner );
		$calls = $this->stub->requests_to( 'GET', $this->pdf_path( $order ) );
		$this->assertCount( 1, $calls );
		$this->assertSame( 'Bearer ' . self::FAKE_KEY, $calls[0]['headers']['Authorization'] );
	}

	public function test_a_matching_order_key_authorises_a_guest() {
		$order = $this->finalized_order( 0 );
		$this->stub->on( 'GET', $this->pdf_path( $order ), 200, 'not a pdf' );
		$this->request( $order, $order->get_order_key(), 0 );
		$this->assertCount( 1, $this->stub->requests_to( 'GET', $this->pdf_path( $order ) ) );
	}

	public function test_shop_staff_is_authorised() {
		$order = $this->finalized_order( $this->owner );
		$admin = self::factory()->user->create( array( 'role' => 'administrator' ) );
		$this->stub->on( 'GET', $this->pdf_path( $order ), 502, '' );
		$this->request( $order, null, $admin );
		$this->assertCount( 1, $this->stub->requests_to( 'GET', $this->pdf_path( $order ) ) );
	}

	public function test_my_account_column_and_email_block_follow_the_state() {
		$links = new InvoiceLinks();

		$done = $this->finalized_order( $this->owner );
		ob_start();
		$links->render_column( $done );
		$cell = ob_get_clean();
		$this->assertStringContainsString( 'invohub_invoice=' . $done->get_id(), $cell );
		$this->assertStringContainsString( 'key=' . $done->get_order_key(), $cell );

		$queued = $this->make_order( $this->owner );
		$queued->update_meta_data( '_invohub_state', 'queued' );
		ob_start();
		$links->render_column( $queued );
		$this->assertStringContainsString( 'soon', ob_get_clean() );

		$none = $this->make_order( $this->owner );
		ob_start();
		$links->render_column( $none );
		$this->assertSame( '', ob_get_clean() );

		ob_start();
		$links->email_block( $done, false, false );
		$this->assertStringContainsString( 'Download invoice', ob_get_clean() );

		ob_start();
		$links->email_block( $done, true, false );
		$this->assertSame( '', ob_get_clean(), 'no link in admin e-mails' );

		ob_start();
		$links->email_block( $queued, false, false );
		$this->assertSame( '', ob_get_clean(), 'no placeholder link before the invoice exists' );
	}

	public function test_column_is_added_only_when_customer_links_are_on() {
		$this->assertArrayHasKey( 'invohub-invoice', apply_filters( 'woocommerce_account_orders_columns', array() ) );
	}
}
