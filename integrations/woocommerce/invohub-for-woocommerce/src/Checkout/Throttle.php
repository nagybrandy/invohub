<?php
/**
 * Sliding-window throttle for the anonymous tax lookup. PURE: the caller
 * persists the returned hits (e.g. in a transient).
 *
 * @package InvoHub_For_WooCommerce
 */

namespace InvoHub\WooCommerce\Checkout;

class Throttle {

	const LIMIT  = 10;
	const WINDOW = 600;

	/**
	 * Register one attempt.
	 *
	 * @param int[] $hits Previous hit timestamps.
	 * @param int   $now  Current unix time.
	 * @return array{allowed: bool, hits: int[]}
	 */
	public static function check( array $hits, $now ) {
		$recent = array();
		foreach ( $hits as $t ) {
			if ( (int) $t > $now - self::WINDOW ) {
				$recent[] = (int) $t;
			}
		}
		if ( count( $recent ) >= self::LIMIT ) {
			return array( 'allowed' => false, 'hits' => $recent );
		}
		$recent[] = (int) $now;
		return array( 'allowed' => true, 'hits' => $recent );
	}
}
