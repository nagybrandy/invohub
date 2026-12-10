<?php
/**
 * Who may download an order's invoice PDF. PURE: no WordPress or WooCommerce calls.
 *
 * @package InvoHub_For_WooCommerce
 */

namespace InvoHub\WooCommerce\Customer;

defined( 'ABSPATH' ) || exit;

class InvoiceAccess {

	/**
	 * Authorisation for the download endpoint.
	 *
	 * Allowed when: shop staff, or the logged-in user owns the order, or the
	 * request carries the exact order key. A guest order has owner id 0, which
	 * never matches a user; an empty order key never authorises.
	 *
	 * @param int    $owner_id   Customer id on the order (0 for guest orders).
	 * @param int    $current_id Current user id (0 when logged out).
	 * @param string $order_key  The order's key.
	 * @param string $given_key  Key from the request.
	 * @param bool   $is_staff   Current user may edit shop orders.
	 * @return bool
	 */
	public static function can_download( $owner_id, $current_id, $order_key, $given_key, $is_staff ) {
		if ( $is_staff ) {
			return true;
		}
		$owner_id   = (int) $owner_id;
		$current_id = (int) $current_id;
		if ( $owner_id > 0 && $current_id === $owner_id ) {
			return true;
		}
		$order_key = (string) $order_key;
		$given_key = (string) $given_key;
		return '' !== $order_key && '' !== $given_key && hash_equals( $order_key, $given_key );
	}

	/**
	 * Only stream a body that really is a PDF.
	 *
	 * @param string $body Response body.
	 * @return bool
	 */
	public static function is_pdf( $body ) {
		return 0 === strpos( (string) $body, '%PDF' );
	}
}
