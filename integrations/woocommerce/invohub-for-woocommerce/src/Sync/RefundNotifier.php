<?php
/**
 * Refund / cancellation hooks to a background notification. Notification only:
 * the plugin never creates a storno; the merchant does that in InvoHub.
 *
 * @package InvoHub_For_WooCommerce
 */

namespace InvoHub\WooCommerce\Sync;

defined( 'ABSPATH' ) || exit;

use InvoHub\WooCommerce\Api\Client;
use InvoHub\WooCommerce\Log\Logger;
use InvoHub\WooCommerce\Settings;

class RefundNotifier {

	const HOOK = 'invohub_notify_refund';

	/**
	 * Hooks.
	 */
	public function register() {
		add_action( 'woocommerce_order_refunded', array( $this, 'on_refund' ), 10, 2 );
		add_action( 'woocommerce_order_status_cancelled', array( $this, 'on_cancel' ), 10, 1 );
		add_action( self::HOOK, array( $this, 'run' ), 10, 2 );
	}

	/**
	 * A refund was created.
	 *
	 * @param int $order_id  Order id.
	 * @param int $refund_id Refund id.
	 */
	public function on_refund( $order_id, $refund_id ) {
		$this->enqueue( (int) $order_id, (int) $refund_id );
	}

	/**
	 * The order was cancelled.
	 *
	 * @param int $order_id Order id.
	 */
	public function on_cancel( $order_id ) {
		$this->enqueue( (int) $order_id, 0 );
	}

	/**
	 * Queue a notification when the order was ever sent to InvoHub.
	 *
	 * @param int $order_id  Order id.
	 * @param int $refund_id Refund id (0 for a cancellation).
	 */
	private function enqueue( $order_id, $refund_id ) {
		if ( ! function_exists( 'as_enqueue_async_action' ) ) {
			return;
		}
		$order = wc_get_order( $order_id );
		if ( ! $order || '' === (string) $order->get_meta( '_invohub_state' ) ) {
			return; // InvoHub never heard of this order.
		}
		$args = array( $order_id, $refund_id );
		if ( function_exists( 'as_has_scheduled_action' ) && as_has_scheduled_action( self::HOOK, $args, Dispatcher::GROUP ) ) {
			return;
		}
		as_enqueue_async_action( self::HOOK, $args, Dispatcher::GROUP );
	}

	/**
	 * Send the notice; retry retryable failures with Backoff.
	 *
	 * @param int $order_id  Order id.
	 * @param int $refund_id Refund id (0 for a cancellation).
	 */
	public function run( $order_id, $refund_id = 0 ) {
		$order = wc_get_order( absint( $order_id ) );
		if ( ! $order ) {
			return;
		}
		$refund_id = absint( $refund_id );
		$refund    = $refund_id ? wc_get_order( $refund_id ) : false;
		$amount    = $refund ? abs( (float) $refund->get_amount() ) : 0.0;
		$total     = (float) $order->get_total();

		$payload = RefundPayload::build(
			array(
				'type'        => $refund ? 'refund' : 'cancelled',
				'refund_id'   => $refund_id,
				'order_id'    => $order->get_id(),
				'amount'      => $amount,
				'currency'    => $order->get_currency(),
				'reason'      => $refund ? (string) $refund->get_reason() : '',
				'occurred_at' => gmdate( DATE_ATOM ),
				'full'        => $refund ? ( $amount >= $total && $total > 0 ) : true,
			),
			array( 'test_mode' => Settings::test_mode() )
		);

		$attempt = (int) $order->get_meta( '_invohub_refund_attempts' ) + 1;
		$result  = ( new Client() )->notify_refund( (string) $order->get_id(), $payload );
		$order->update_meta_data( '_invohub_refund_attempts', $attempt );

		$next = RefundRetry::classify( $result->status, $result->retryable, $attempt, $result->retry_after );
		if ( 'done' === $next['action'] ) {
			$order->update_meta_data( '_invohub_refund_notified', '1' );
			$order->update_meta_data( '_invohub_refund_attempts', 0 );
			$dry = ! empty( $result->data['dryRun'] );
			$order->add_order_note(
				$dry
					? __( 'InvoHub (test mode): refund check only, nothing was recorded.', 'invohub-for-woocommerce' )
					: __( 'InvoHub: refund reported - the storno must be done in InvoHub.', 'invohub-for-woocommerce' )
			);
			$order->save();
			Logger::log( $order->get_id(), 'refund', 'ok', $result->status, $result->code, $attempt );
			return;
		}

		$order->save();
		if ( 'retry' === $next['action'] && function_exists( 'as_schedule_single_action' ) ) {
			as_schedule_single_action( time() + (int) $next['delay'], self::HOOK, array( $order->get_id(), $refund_id ), Dispatcher::GROUP );
			Logger::log( $order->get_id(), 'refund', 'retry', $result->status, $result->code, $attempt );
			return;
		}
		Logger::log( $order->get_id(), 'refund', 'failed', $result->status, $result->code, $attempt );
	}
}
