<?php
/**
 * Refund and cancellation hooks enqueue a notification; the job reports it.
 *
 * @package InvoHub_For_WooCommerce
 */

use InvoHub\WooCommerce\Sync\RefundNotifier;

class RefundNotifierTest extends IntegrationTestCase {

	/**
	 * A completed order InvoHub already knows about.
	 *
	 * @return WC_Order
	 */
	private function sent_order() {
		$order = $this->make_order();
		$order->set_status( 'completed' );
		$order->update_meta_data( '_invohub_state', 'finalized' );
		$order->save();
		return $order;
	}

	public function test_partial_refund_enqueues_a_notification() {
		$order  = $this->sent_order();
		$refund = wc_create_refund(
			array(
				'order_id' => $order->get_id(),
				'amount'   => '5.00',
				'reason'   => 'Damaged',
			)
		);
		$this->assertNotWPError( $refund );
		$this->assertSame( array( array( $order->get_id(), $refund->get_id() ) ), $this->pending_actions( RefundNotifier::HOOK ) );
	}

	public function test_cancelling_enqueues_a_notification_with_refund_id_zero() {
		$order = $this->sent_order();
		$order->update_status( 'cancelled' );
		$this->assertSame( array( array( $order->get_id(), 0 ) ), $this->pending_actions( RefundNotifier::HOOK ) );
	}

	public function test_orders_invohub_never_saw_enqueue_nothing() {
		$order = $this->make_order();
		$order->set_status( 'completed' );
		$order->save();
		wc_create_refund(
			array(
				'order_id' => $order->get_id(),
				'amount'   => '5.00',
			)
		);
		$order->update_status( 'cancelled' );
		$this->assertSame( array(), $this->pending_actions( RefundNotifier::HOOK ) );
	}

	public function test_no_duplicate_for_the_same_refund() {
		$order  = $this->sent_order();
		$refund = wc_create_refund(
			array(
				'order_id' => $order->get_id(),
				'amount'   => '5.00',
			)
		);
		do_action( 'woocommerce_order_refunded', $order->get_id(), $refund->get_id() );
		$this->assertCount( 1, $this->pending_actions( RefundNotifier::HOOK ) );
	}

	public function test_job_posts_the_notice_and_records_it() {
		$order  = $this->sent_order();
		$refund = wc_create_refund(
			array(
				'order_id' => $order->get_id(),
				'amount'   => '5.00',
			)
		);
		$path = '/api/v1/webshop/orders/' . $order->get_id() . '/refund';
		$this->stub->on( 'POST', $path, 200, array( 'ok' => true ) );

		( new RefundNotifier() )->run( $order->get_id(), $refund->get_id() );

		$calls = $this->stub->requests_to( 'POST', $path );
		$this->assertCount( 1, $calls );
		$this->assertSame( 'Bearer ' . self::FAKE_KEY, $calls[0]['headers']['Authorization'] );
		$this->assertStringNotContainsString( 'buyer@example.test', wp_json_encode( $calls[0]['body'] ), 'no customer data in the refund notice' );
		$fresh = $this->reload( $order->get_id() );
		$this->assertSame( '1', $fresh->get_meta( '_invohub_refund_notified' ) );
		$notes = implode( ' ', wp_list_pluck( wc_get_order_notes( array( 'order_id' => $order->get_id() ) ), 'content' ) );
		$this->assertStringContainsString( 'storno', $notes );
	}

	public function test_503_schedules_a_retry_and_does_not_mark_notified() {
		$order = $this->sent_order();
		$path  = '/api/v1/webshop/orders/' . $order->get_id() . '/refund';
		$this->stub->on( 'POST', $path, 503, array( 'code' => 'unavailable' ) );

		( new RefundNotifier() )->run( $order->get_id(), 0 );

		$this->assertSame( '', (string) $this->reload( $order->get_id() )->get_meta( '_invohub_refund_notified' ) );
		$this->assertSame( array( array( $order->get_id(), 0 ) ), $this->pending_actions( RefundNotifier::HOOK ) );
	}
}
