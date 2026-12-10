<?php
/**
 * Refund / cancellation notification body (InvoHub spec section 8). PURE.
 * Carries amounts and a free-text reason only, never buyer data.
 *
 * @package InvoHub_For_WooCommerce
 */

namespace InvoHub\WooCommerce\Sync;

defined( 'ABSPATH' ) || exit;

class RefundPayload {

	/**
	 * Build the request body.
	 *
	 * @param array $dto      type, refund_id, order_id, amount, currency, reason, occurred_at, full.
	 * @param array $settings test_mode (bool).
	 * @return array
	 */
	public static function build( array $dto, array $settings ) {
		$is_refund = isset( $dto['type'] ) && 'refund' === $dto['type'];
		$id        = $is_refund
			? 'r_' . (int) ( isset( $dto['refund_id'] ) ? $dto['refund_id'] : 0 )
			: 'c_' . (int) ( isset( $dto['order_id'] ) ? $dto['order_id'] : 0 );
		$reason    = isset( $dto['reason'] ) ? trim( (string) $dto['reason'] ) : '';
		if ( function_exists( 'mb_substr' ) ) {
			$reason = mb_substr( $reason, 0, 500, 'UTF-8' );
		} else {
			$reason = substr( $reason, 0, 500 );
		}
		return array(
			'schemaVersion' => 1,
			'mode'          => ! empty( $settings['test_mode'] ) ? 'test' : 'live',
			'type'          => $is_refund ? 'refund' : 'cancelled',
			'refundId'      => $id,
			'full'          => ! empty( $dto['full'] ),
			'amount'        => round( abs( (float) ( isset( $dto['amount'] ) ? $dto['amount'] : 0 ) ), 2 ),
			'currency'      => strtoupper( substr( (string) ( isset( $dto['currency'] ) ? $dto['currency'] : '' ), 0, 3 ) ),
			'reason'        => $reason,
			'occurredAt'    => isset( $dto['occurred_at'] ) ? (string) $dto['occurred_at'] : '',
		);
	}
}
