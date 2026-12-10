<?php
/**
 * What to do after a refund notification attempt. PURE.
 * A 404 (InvoHub does not know the order yet) is retried with the capped
 * backoff, never treated as notified.
 *
 * @package InvoHub_For_WooCommerce
 */

namespace InvoHub\WooCommerce\Sync;

defined( 'ABSPATH' ) || exit;

class RefundRetry {

	/**
	 * done | retry | give_up.
	 *
	 * @param int      $status      HTTP status (0 for transport errors).
	 * @param bool     $retryable   Result flag (5xx, 429, network).
	 * @param int      $attempt     Failed attempts so far including this one.
	 * @param int|null $retry_after Retry-After seconds.
	 * @return array{action: string, delay: int|null}
	 */
	public static function classify( $status, $retryable, $attempt, $retry_after ) {
		if ( $status >= 200 && $status < 300 ) {
			return array( 'action' => 'done', 'delay' => null );
		}
		if ( 404 === (int) $status || $retryable ) {
			$delay = Backoff::delay( $attempt, $retry_after );
			if ( null !== $delay ) {
				return array( 'action' => 'retry', 'delay' => $delay );
			}
		}
		return array( 'action' => 'give_up', 'delay' => null );
	}
}
