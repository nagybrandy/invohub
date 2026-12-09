<?php
/**
 * Order meta states and the meta box (both storages).
 *
 * @package InvoHub_For_WooCommerce
 */

use InvoHub\WooCommerce\Admin\OrderMetaBox;
use InvoHub\WooCommerce\Sync\Dispatcher;

class OrderMetaBoxTest extends IntegrationTestCase {

	/** @var OrderMetaBox */
	private $box;

	public function set_up() {
		parent::set_up();
		$this->box = new OrderMetaBox();
		wp_set_current_user( self::factory()->user->create( array( 'role' => 'administrator' ) ) );
	}

	private function html_for( $state, $number = '' ) {
		$order = $this->make_order();
		if ( '' !== $state ) {
			$order->update_meta_data( '_invohub_state', $state );
		}
		if ( '' !== $number ) {
			$order->update_meta_data( '_invohub_invoice_number', $number );
		}
		$order->save();
		$arg = $this->hpos() ? $this->reload( $order->get_id() ) : get_post( $order->get_id() );
		ob_start();
		$this->box->render( $arg );
		return ob_get_clean();
	}

	public function test_meta_box_is_registered_on_the_order_screen_of_the_active_storage() {
		global $wp_meta_boxes;
		$screen = wc_get_page_screen_id( 'shop-order' );
		$this->box->add();
		$this->assertArrayHasKey( 'invohub-wc-status', $wp_meta_boxes[ $screen ]['side']['default'] );
		$this->assertSame( $this->hpos() ? 'woocommerce_page_wc-orders' : 'shop_order', $screen );
	}

	public function test_not_sent_shows_a_create_button_with_a_nonce() {
		$html = $this->html_for( '' );
		$this->assertStringContainsString( 'Not sent', $html );
		$this->assertStringContainsString( 'Create invoice', $html );
		$this->assertStringContainsString( 'action=invohub_wc_send_order', $html );
		$this->assertStringContainsString( '_wpnonce=', $html );
	}

	public function test_finalized_shows_the_number_and_no_button() {
		$html = $this->html_for( 'finalized', 'INV-2026-0042' );
		$this->assertStringContainsString( 'Invoice issued', $html );
		$this->assertStringContainsString( 'INV-2026-0042', $html );
		$this->assertStringNotContainsString( '<a ', $html );
	}

	public function test_failed_and_draft_offer_a_resend() {
		foreach ( array( 'failed', 'draft', 'sent', 'discarded' ) as $state ) {
			$this->assertStringContainsString( 'Resend to InvoHub', $this->html_for( $state ), $state );
		}
	}

	public function test_a_fresh_queued_state_shows_no_button() {
		$order = $this->make_order();
		Dispatcher::enqueue( $order->get_id(), false );
		$fresh = $this->reload( $order->get_id() );
		ob_start();
		$this->box->render( $this->hpos() ? $fresh : get_post( $order->get_id() ) );
		$html = ob_get_clean();
		$this->assertStringContainsString( 'Queued', $html );
		$this->assertStringNotContainsString( '<a ', $html );
	}

	public function test_a_queued_state_without_a_pending_job_offers_a_resend() {
		$order = $this->make_order();
		$order->update_meta_data( '_invohub_state', 'queued' );
		$order->update_meta_data( '_invohub_queued_at', time() - DAY_IN_SECONDS );
		$order->save();
		ob_start();
		$this->box->render( $this->hpos() ? $this->reload( $order->get_id() ) : get_post( $order->get_id() ) );
		$this->assertStringContainsString( 'Resend to InvoHub', ob_get_clean() );
	}

	public function test_render_prints_nothing_for_a_user_who_cannot_edit_the_order() {
		wp_set_current_user( self::factory()->user->create( array( 'role' => 'subscriber' ) ) );
		$order = $this->make_order();
		ob_start();
		$this->box->render( $this->hpos() ? $order : get_post( $order->get_id() ) );
		$this->assertSame( '', ob_get_clean() );
	}

	public function test_send_handler_rejects_a_missing_nonce_and_enqueues_nothing() {
		$order          = $this->make_order();
		$_GET['order_id'] = (string) $order->get_id();
		$this->expectException( WPDieException::class );
		try {
			$this->box->handle_send();
		} finally {
			$this->assertSame( array(), $this->pending_actions( Dispatcher::HOOK ) );
		}
	}

	public function test_send_handler_rejects_a_user_without_capability() {
		wp_set_current_user( self::factory()->user->create( array( 'role' => 'customer' ) ) );
		$order                = $this->make_order();
		$_GET['order_id']     = (string) $order->get_id();
		$_REQUEST['_wpnonce'] = wp_create_nonce( OrderMetaBox::ACTION . '_' . $order->get_id() );
		$this->expectException( WPDieException::class );
		try {
			$this->box->handle_send();
		} finally {
			$this->assertSame( array(), $this->pending_actions( Dispatcher::HOOK ) );
			unset( $_REQUEST['_wpnonce'] );
		}
	}
}
