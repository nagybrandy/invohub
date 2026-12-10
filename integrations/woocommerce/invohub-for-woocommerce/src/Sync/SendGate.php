<?php
/**
 * Whether an order must not be sent at all. PURE.
 * A cancelled or fully refunded order that InvoHub never received must not
 * turn into an invoice. Once InvoHub knows the order, the refund notifier owns it.
 *
 * @package InvoHub_For_WooCommerce
 */

namespace InvoHub\WooCommerce\Sync;

defined( 'ABSPATH' ) || exit;

class SendGate {

	/**
	 * True when the send should be skipped.
	 *
	 * @param string $wc_status       Order status without the wc- prefix.
	 * @param float  $total           Order total.
	 * @param float  $refunded_total  Total refunded so far.
	 * @param string $state           Local _invohub_state.
	 * @return bool
	 */
	public static function should_skip( $wc_status, $total, $refunded_total, $state ) {
		if ( in_array( $state, array( 'sent', 'draft', 'finalized', 'discarded' ), true ) ) {
			return false;
		}
		if ( in_array( $wc_status, array( 'cancelled', 'refunded' ), true ) ) {
			return true;
		}
		return $total > 0 && $refunded_total >= $total;
	}
}
