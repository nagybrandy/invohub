<?php
/**
 * Order screen meta box: invoice status and a create/resend button.
 * Works on both HPOS and legacy storage (screen id via wc_get_page_screen_id).
 *
 * @package InvoHub_For_WooCommerce
 */

namespace InvoHub\WooCommerce\Admin;

defined( 'ABSPATH' ) || exit;

use InvoHub\WooCommerce\Sync\Dispatcher;
use InvoHub\WooCommerce\Sync\Staleness;

class OrderMetaBox {

	const ACTION = 'invohub_wc_send_order';

	/**
	 * Hooks.
	 */
	public function register() {
		add_action( 'add_meta_boxes', array( $this, 'add' ) );
		add_action( 'admin_post_' . self::ACTION, array( $this, 'handle_send' ) );
	}

	/**
	 * Register the box on the order screen.
	 */
	public function add() {
		add_meta_box(
			'invohub-wc-status',
			__( 'InvoHub invoice', 'invohub-for-woocommerce' ),
			array( $this, 'render' ),
			wc_get_page_screen_id( 'shop-order' ),
			'side',
			'default'
		);
	}

	/**
	 * Render the box.
	 *
	 * @param \WP_Post|\WC_Order $post_or_order Post (legacy) or order (HPOS).
	 */
	public function render( $post_or_order ) {
		$order = wc_get_order( $post_or_order instanceof \WP_Post ? $post_or_order->ID : $post_or_order );
		if ( ! $order || ! current_user_can( 'edit_shop_order', $order->get_id() ) ) {
			return;
		}
		$state  = (string) $order->get_meta( '_invohub_state' );
		$number = (string) $order->get_meta( '_invohub_invoice_number' );

		$labels = array(
			''          => __( 'Not sent', 'invohub-for-woocommerce' ),
			'queued'    => __( 'Queued', 'invohub-for-woocommerce' ),
			'sent'      => __( 'Sent', 'invohub-for-woocommerce' ),
			'finalized' => __( 'Invoice issued', 'invohub-for-woocommerce' ),
			'draft'     => __( 'Draft, waiting for review', 'invohub-for-woocommerce' ),
			'discarded' => __( 'Discarded', 'invohub-for-woocommerce' ),
			'failed'    => __( 'Failed', 'invohub-for-woocommerce' ),
			'skipped'   => __( 'Not sent (cancelled or fully refunded)', 'invohub-for-woocommerce' ),
		);
		$label = isset( $labels[ $state ] ) ? $labels[ $state ] : $labels[''];

		echo '<p><strong>' . esc_html( $label ) . '</strong>';
		if ( '' !== $number ) {
			echo '<br />' . esc_html( $number );
		}
		echo '</p>';

		$stale = false;
		if ( 'queued' === $state ) {
			$id      = $order->get_id();
			$pending = function_exists( 'as_has_scheduled_action' )
				&& ( as_has_scheduled_action( Dispatcher::HOOK, array( $id ), Dispatcher::GROUP ) || as_has_scheduled_action( Dispatcher::HOOK, array( $id, true ), Dispatcher::GROUP ) );
			$stale   = Staleness::is_stale_queued( $state, (int) $order->get_meta( '_invohub_queued_at' ), $pending, time() );
		}
		if ( 'finalized' === $state || ( 'queued' === $state && ! $stale ) ) {
			return;
		}
		$button = ( $stale || in_array( $state, array( 'failed', 'sent', 'draft', 'discarded' ), true ) )
			? __( 'Resend to InvoHub', 'invohub-for-woocommerce' )
			: __( 'Create invoice', 'invohub-for-woocommerce' );

		$url = wp_nonce_url(
			add_query_arg(
				array(
					'action'   => self::ACTION,
					'order_id' => $order->get_id(),
				),
				admin_url( 'admin-post.php' )
			),
			self::ACTION . '_' . $order->get_id()
		);
		printf( '<a class="button button-primary" href="%s">%s</a>', esc_url( $url ), esc_html( $button ) );
	}

	/**
	 * Handler: capability + per-order nonce, then enqueue (force for discarded).
	 */
	public function handle_send() {
		$order_id = isset( $_GET['order_id'] ) ? absint( wp_unslash( $_GET['order_id'] ) ) : 0; // phpcs:ignore WordPress.Security.NonceVerification -- checked below.
		if ( ! $order_id || ! current_user_can( 'edit_shop_orders' ) || ! current_user_can( 'edit_shop_order', $order_id ) ) {
			wp_die( esc_html__( 'You do not have permission to do this.', 'invohub-for-woocommerce' ), '', array( 'response' => 403 ) );
		}
		check_admin_referer( self::ACTION . '_' . $order_id );

		$order = wc_get_order( $order_id );
		if ( $order ) {
			$force = 'discarded' === (string) $order->get_meta( '_invohub_state' );
			Dispatcher::enqueue( $order_id, $force );
		}
		$back = wp_get_referer();
		wp_safe_redirect( $back ? $back : admin_url( 'admin.php?page=wc-orders' ) );
		exit;
	}
}
