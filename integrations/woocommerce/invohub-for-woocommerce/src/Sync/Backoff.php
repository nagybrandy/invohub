<?php
/**
 * Retry delay table. PURE: no WordPress or WooCommerce calls.
 *
 * @package InvoHub_For_WooCommerce
 */

namespace InvoHub\WooCommerce\Sync;

defined( 'ABSPATH' ) || exit;

class Backoff {

	/**
	 * Seconds to wait after the Nth failed attempt: 5 min, 30 min, 2 h, 12 h, 24 h.
	 *
	 * @var int[]
	 */
	const DELAYS = array( 300, 1800, 7200, 43200, 86400 );

	/**
	 * Delay before the next try, or null when retries are exhausted.
	 *
	 * @param int      $attempt     Number of failed attempts so far (1-based).
	 * @param int|null $retry_after Seconds from a Retry-After header; honoured when longer.
	 * @return int|null
	 */
	public static function delay( $attempt, $retry_after = null ) {
		$attempt = (int) $attempt;
		if ( $attempt < 1 || $attempt > count( self::DELAYS ) ) {
			return null;
		}
		$delay = self::DELAYS[ $attempt - 1 ];
		if ( null !== $retry_after && (int) $retry_after > $delay ) {
			$delay = (int) $retry_after;
		}
		return $delay;
	}

	/**
	 * Whether another try is allowed after the given number of failed attempts.
	 *
	 * @param int $attempt Failed attempts so far.
	 * @return bool
	 */
	public static function should_retry( $attempt ) {
		return null !== self::delay( $attempt );
	}
}
