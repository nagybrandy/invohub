<?php
/**
 * Which draft orders the hourly poller checks. PURE.
 *
 * @package InvoHub_For_WooCommerce
 */

namespace InvoHub\WooCommerce\Sync;

defined( 'ABSPATH' ) || exit;

class DraftSelection {

	const MAX_AGE_DAYS = 30;
	const BATCH        = 20;

	/**
	 * Order ids in state "draft", younger than 30 days, at most one batch.
	 *
	 * @param array $rows Each: id (int), state (string), created (unix time).
	 * @param int   $now  Current unix time.
	 * @return int[]
	 */
	public static function pick( array $rows, $now ) {
		$cutoff = $now - self::MAX_AGE_DAYS * 86400;
		$ids    = array();
		foreach ( $rows as $row ) {
			if ( 'draft' === $row['state'] && (int) $row['created'] >= $cutoff ) {
				$ids[] = (int) $row['id'];
				if ( count( $ids ) >= self::BATCH ) {
					break;
				}
			}
		}
		return $ids;
	}
}
