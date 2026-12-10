<?php
/**
 * Detects orders stuck in "queued". PURE: no WordPress or WooCommerce calls.
 *
 * @package InvoHub_For_WooCommerce
 */

namespace InvoHub\WooCommerce\Sync;

defined( 'ABSPATH' ) || exit;

class Staleness {

	/** Seconds an order may stay queued without a pending action. */
	const THRESHOLD = 1800;

	/**
	 * True when the order is queued, nothing is scheduled for it, and it has
	 * been queued for at least THRESHOLD seconds (or has no timestamp).
	 *
	 * @param string $state      Order state meta.
	 * @param int    $queued_at  Unix time it was queued (0 = unknown).
	 * @param bool   $has_pending Whether an Action Scheduler action is pending.
	 * @param int    $now        Current unix time.
	 * @return bool
	 */
	public static function is_stale_queued( $state, $queued_at, $has_pending, $now ) {
		if ( 'queued' !== $state || $has_pending ) {
			return false;
		}
		return (int) $queued_at <= 0 || ( (int) $now - (int) $queued_at ) >= self::THRESHOLD;
	}
}
