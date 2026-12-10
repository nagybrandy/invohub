<?php
/**
 * Client address for throttling. PURE (takes the server array).
 * REMOTE_ADDR only: X-Forwarded-For and X-Real-IP are client-controlled and are
 * ignored unless the shop owner explicitly opts in (reverse proxy setups).
 *
 * @package InvoHub_For_WooCommerce
 */

namespace InvoHub\WooCommerce\Checkout;

defined( 'ABSPATH' ) || exit;

class ClientIp {

	/**
	 * Resolve the address.
	 *
	 * @param array $server      $_SERVER-like array.
	 * @param bool  $trust_proxy Opt-in to forwarding headers.
	 * @return string An IP or "unknown".
	 */
	public static function resolve( array $server, $trust_proxy ) {
		if ( $trust_proxy ) {
			if ( ! empty( $server['HTTP_X_FORWARDED_FOR'] ) ) {
				$first = trim( explode( ',', (string) $server['HTTP_X_FORWARDED_FOR'] )[0] );
				if ( false !== filter_var( $first, FILTER_VALIDATE_IP ) ) {
					return $first;
				}
			}
			if ( ! empty( $server['HTTP_X_REAL_IP'] ) && false !== filter_var( trim( (string) $server['HTTP_X_REAL_IP'] ), FILTER_VALIDATE_IP ) ) {
				return trim( (string) $server['HTTP_X_REAL_IP'] );
			}
		}
		if ( ! empty( $server['REMOTE_ADDR'] ) && false !== filter_var( (string) $server['REMOTE_ADDR'], FILTER_VALIDATE_IP ) ) {
			return (string) $server['REMOTE_ADDR'];
		}
		return 'unknown';
	}
}
