<?php
/**
 * Order status change -> exactly one Action Scheduler job; checkout never calls InvoHub.
 *
 * @package InvoHub_For_WooCommerce
 */

use InvoHub\WooCommerce\Settings;
use InvoHub\WooCommerce\Sync\Dispatcher;

class DispatcherTest extends IntegrationTestCase {

	public function test_completed_status_enqueues_one_async_action() {
		$order = $this->make_order();
		$this->assertSame( array(), $this->pending_actions( Dispatcher::HOOK ) );

		$order->update_status( 'completed' );

		$this->assertSame( array( array( $order->get_id() ) ), $this->pending_actions( Dispatcher::HOOK ) );
		$fresh = $this->reload( $order->get_id() );
		$this->assertSame( 'queued', $fresh->get_meta( '_invohub_state' ) );
		$this->assertSame( 0, (int) $fresh->get_meta( '_invohub_attempts' ) );
		$this->assertSame( array(), $this->stub->requests, 'nothing is sent in the request path' );
	}

	public function test_a_second_status_event_does_not_enqueue_a_duplicate() {
		$order = $this->make_order();
		$order->update_status( 'completed' );
		do_action( 'woocommerce_order_status_completed', $order->get_id() );
		$this->assertCount( 1, $this->pending_actions( Dispatcher::HOOK ) );
	}

	public function test_processing_does_not_trigger_when_the_trigger_is_completed() {
		$order = $this->make_order();
		$order->update_status( 'processing' );
		$this->assertSame( array(), $this->pending_actions( Dispatcher::HOOK ) );
	}

	public function test_manual_mode_enqueues_nothing_on_status_change() {
		update_option( Settings::OPT_MODE, 'manual' );
		$order = $this->make_order();
		$order->update_status( 'completed' );
		$this->assertSame( array(), $this->pending_actions( Dispatcher::HOOK ) );
	}

	public function test_settled_orders_are_not_requeued() {
		foreach ( array( 'finalized', 'draft', 'discarded' ) as $state ) {
			$order = $this->make_order();
			$order->update_meta_data( '_invohub_state', $state );
			$order->save();
			( new Dispatcher() )->on_status( $order->get_id() );
			$this->assertSame( array(), $this->pending_actions( Dispatcher::HOOK ), "state {$state}" );
		}
	}

	public function test_force_enqueue_passes_the_flag() {
		$order = $this->make_order();
		Dispatcher::enqueue( $order->get_id(), true );
		$this->assertSame( array( array( $order->get_id(), true ) ), $this->pending_actions( Dispatcher::HOOK ) );
	}

	public function test_meta_is_stored_through_the_order_crud_api_for_the_active_storage() {
		global $wpdb;
		$order = $this->make_order();
		$order->update_status( 'completed' );
		$id = $order->get_id();
		$this->assertSame( 'queued', $this->reload( $id )->get_meta( '_invohub_state' ) );
		$legacy = get_post_meta( $id, '_invohub_state', true );
		if ( $this->hpos() ) {
			$this->assertSame( '', $legacy, 'HPOS: nothing in wp_postmeta' );
			$count = (int) $wpdb->get_var( $wpdb->prepare( "SELECT COUNT(*) FROM {$wpdb->prefix}wc_orders_meta WHERE order_id = %d AND meta_key = '_invohub_state'", $id ) );
			$this->assertSame( 1, $count );
		} else {
			$this->assertSame( 'queued', $legacy, 'legacy storage: post meta' );
		}
	}
}
