<?php
/**
 * Whitelists what the shop's lookup proxy returns to the browser. PURE.
 * Nothing else from the InvoHub answer (and never any key) leaves the server.
 *
 * @package InvoHub_For_WooCommerce
 */

namespace InvoHub\WooCommerce\Checkout;

defined( 'ABSPATH' ) || exit;

class LookupResponse {

	const STATUSES = array( 'valid', 'invalid', 'notFound', 'unavailable', 'notConfigured' );

	/**
	 * Reduce an InvoHub lookup answer.
	 *
	 * @param array $data Decoded answer.
	 * @return array
	 */
	public static function sanitize( array $data ) {
		$status = isset( $data['status'] ) && is_string( $data['status'] ) && in_array( $data['status'], self::STATUSES, true )
			? $data['status']
			: 'unavailable';
		$out    = array( 'status' => $status );
		if ( 'valid' !== $status ) {
			return $out;
		}
		foreach ( array( 'name', 'zip', 'city', 'address' ) as $field ) {
			if ( isset( $data[ $field ] ) && is_string( $data[ $field ] ) && '' !== trim( $data[ $field ] ) ) {
				$out[ $field ] = substr( trim( $data[ $field ] ), 0, 255 );
			}
		}
		return $out;
	}
}
