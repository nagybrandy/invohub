<?php
/**
 * Maps an InvoHub order-status answer to order meta values. PURE.
 *
 * @package InvoHub_For_WooCommerce
 */

namespace InvoHub\WooCommerce\Sync;

defined( 'ABSPATH' ) || exit;

class DraftOutcome {

	/**
	 * Null while the order is still a draft (nothing to update).
	 *
	 * @param array $data Decoded GET /orders/{id} body.
	 * @return array{state: string, number: string, reasons: string[]}|null
	 */
	public static function from_data( array $data ) {
		$outcome = isset( $data['outcome'] ) && is_string( $data['outcome'] ) ? $data['outcome'] : '';
		if ( ! in_array( $outcome, array( 'finalized', 'discarded' ), true ) ) {
			return null;
		}
		$number = '';
		if ( isset( $data['invoice']['number'] ) && is_string( $data['invoice']['number'] ) ) {
			$number = trim( $data['invoice']['number'] );
		}
		$reasons = array();
		if ( isset( $data['reasons'] ) && is_array( $data['reasons'] ) ) {
			foreach ( $data['reasons'] as $r ) {
				if ( is_array( $r ) && isset( $r['code'] ) && is_string( $r['code'] ) ) {
					$reasons[] = preg_replace( '/[^A-Za-z0-9_]/', '', $r['code'] );
				}
			}
		}
		return array(
			'state'   => $outcome,
			'number'  => $number,
			'reasons' => $reasons,
		);
	}
}
