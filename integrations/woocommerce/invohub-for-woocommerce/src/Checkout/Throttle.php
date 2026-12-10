<?php
/**
 * Sliding-window throttle for the anonymous tax lookup. PURE: the caller
 * persists the returned hits (e.g. in a transient).
 *
 * @package InvoHub_For_WooCommerce
 */

namespace InvoHub\WooCommerce\Checkout;

defined( 'ABSPATH' ) || exit;

class Throttle {

	const LIMIT  = 10;
	const WINDOW = 600;

	/** Shop-wide cap across all visitors, protecting the key's 30/min budget at InvoHub. */
	const GLOBAL_LIMIT  = 20;
	const GLOBAL_WINDOW = 60;

	/**
	 * Register one attempt.
	 *
	 * @param int[] $hits Previous hit timestamps.
	 * @param int   $now  Current unix time.
	 * @param int   $limit  Max hits in the window.
	 * @param int   $window Window in seconds.
	 * @return array{allowed: bool, hits: int[]}
	 */
	public static function check( array $hits, $now, $limit = self::LIMIT, $window = self::WINDOW ) {
		$recent = array();
		foreach ( $hits as $t ) {
			if ( (int) $t > $now - $window ) {
				$recent[] = (int) $t;
			}
		}
		if ( count( $recent ) >= $limit ) {
			return array( 'allowed' => false, 'hits' => $recent );
		}
		$recent[] = (int) $now;
		return array( 'allowed' => true, 'hits' => $recent );
	}
}
