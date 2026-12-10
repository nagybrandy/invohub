<?php
/**
 * Order status hooks to background jobs. Checkout never waits on InvoHub.
 *
 * @package InvoHub_For_WooCommerce
 */

namespace InvoHub\WooCommerce\Sync;

defined( 'ABSPATH' ) || exit;

use InvoHub\WooCommerce\Settings;

class Dispatcher {

	const HOOK  = 'invohub_send_order';
	const GROUP = 'invohub';

	/**
	 * Hook the configured trigger status.
	 */
	public function register() {
		$status = Settings::sanitize_trigger_status( Settings::get( Settings::OPT_TRIGGER_STATUS ) );
		add_action( 'woocommerce_order_status_' . $status, array( $this, 'on_status' ), 10, 1 );
	}

	/**
	 * Status hook: enqueue in auto mode unless already queued or settled.
	 *
	 * @param int $order_id Order id.
	 */
	public function on_status( $order_id ) {
		if ( 'auto' !== Settings::sanitize_mode( Settings::get( Settings::OPT_MODE ) ) ) {
			return;
		}
		$order = wc_get_order( $order_id );
		if ( ! $order ) {
			return;
		}
		$state = (string) $order->get_meta( '_invohub_state' );
		if ( in_array( $state, array( 'finalized', 'draft', 'discarded' ), true ) ) {
			return;
		}
		self::enqueue( (int) $order_id, false );
	}

	/**
	 * Queue a send unless an identical one is already scheduled.
	 *
	 * @param int  $order_id Order id.
	 * @param bool $force    Re-open a discarded order as a draft.
	 */
	public static function enqueue( $order_id, $force ) {
		if ( ! function_exists( 'as_enqueue_async_action' ) ) {
			return;
		}
		$args = $force ? array( $order_id, true ) : array( $order_id );
		if ( function_exists( 'as_has_scheduled_action' ) && as_has_scheduled_action( self::HOOK, $args, self::GROUP ) ) {
			return;
		}
		as_enqueue_async_action( self::HOOK, $args, self::GROUP );

		$order = wc_get_order( $order_id );
		if ( $order ) {
			// A new send starts a fresh retry budget; scheduled retries do not pass through here.
			$order->update_meta_data( '_invohub_attempts', 0 );
			$order->update_meta_data( '_invohub_queued_at', time() );
			$order->update_meta_data( '_invohub_state', 'queued' );
			$order->save();
		}
	}
}
