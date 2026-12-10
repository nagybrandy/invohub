<?php
/**
 * What the customer sees for an order's invoice. PURE.
 *
 * @package InvoHub_For_WooCommerce
 */

namespace InvoHub\WooCommerce\Customer;

defined( 'ABSPATH' ) || exit;

class InvoiceLinkState {

	/**
	 * link | pending_fulfilment | none.
	 *
	 * @param string $state Order state meta.
	 * @return string
	 */
	public static function for_state( $state ) {
		if ( 'finalized' === $state ) {
			return 'link';
		}
		if ( in_array( $state, array( 'queued', 'sent' ), true ) ) {
			return 'pending_fulfilment';
		}
		return 'none';
	}
}
