<?php
/**
 * DTO to InvoHub order payload (schemaVersion 1). PURE: no WordPress or
 * WooCommerce calls. The plugin only forwards the order; it never computes VAT.
 *
 * @package InvoHub_For_WooCommerce
 */

namespace InvoHub\WooCommerce\Order;

defined( 'ABSPATH' ) || exit;

class PayloadBuilder {

	/**
	 * Build the request body.
	 *
	 * @param array $dto      Plain order array produced by OrderAdapter.
	 * @param array $settings Keys: test_mode (bool), plugin_version (string), card_gateways (string[]).
	 * @return array
	 */
	public static function build( array $dto, array $settings ) {
		$currency = strtoupper( self::str( self::get( $dto, 'currency', '' ), 3 ) );
		$billing  = self::get( $dto, 'billing', array() );
		$typed    = trim( (string) self::get( $dto, 'tax_number', '' ) );
		// A typed tax number means a business buyer (block checkout shows the field without the checkbox).
		$is_co    = ! empty( $dto['is_company'] ) || '' !== $typed;

		$lines = array();
		foreach ( (array) self::get( $dto, 'items', array() ) as $item ) {
			$lines[] = self::line( (array) $item, $currency );
		}

		$discounts = array();
		foreach ( (array) self::get( $dto, 'coupons', array() ) as $coupon ) {
			$discounts[] = array(
				'code'      => self::str( self::get( (array) $coupon, 'code', '' ), 64 ),
				'netAmount' => self::money( self::get( (array) $coupon, 'discount', 0 ), $currency ),
				'taxAmount' => self::money( self::get( (array) $coupon, 'discount_tax', 0 ), $currency ),
			);
		}

		$tax_number = null;
		$eu_vat     = trim( (string) self::get( $dto, 'eu_vat_number', '' ) );
		if ( '' !== $typed ) {
			if ( TaxNumber::is_foreign( $typed ) || TaxNumber::is_eu_hu_format( $typed ) ) {
				// Block checkout has one field: an EU VAT number typed there is not a HU adószám.
				if ( '' === $eu_vat ) {
					$eu_vat = strtoupper( (string) preg_replace( '/\s+/', '', $typed ) );
				}
			} else {
				$tax_number = self::str( TaxNumber::format( $typed ), 64 );
			}
		}

		$shipping = self::get( $dto, 'shipping', null );

		return array(
			'schemaVersion' => 1,
			'mode'          => ! empty( $settings['test_mode'] ) ? 'test' : 'live',
			'shop'          => array(
				'platform'      => 'woocommerce',
				'url'           => self::str( self::get( $dto, 'shop_url', '' ), 255 ),
				'pluginVersion' => self::str( self::get( $settings, 'plugin_version', '' ), 64 ),
			),
			'order'         => array(
				'id'               => self::str( self::get( $dto, 'id', '' ), 64 ),
				'number'           => self::str( self::get( $dto, 'number', '' ), 64 ),
				'status'           => self::str( self::get( $dto, 'status', '' ), 64 ),
				'createdAt'        => self::get( $dto, 'created_at', null ),
				'paidAt'           => self::get( $dto, 'paid_at', null ),
				'fulfilledAt'      => self::get( $dto, 'completed_at', null ),
				'currency'         => $currency,
				'pricesIncludeTax' => ! empty( $dto['prices_include_tax'] ),
				'total'            => self::money( self::get( $dto, 'total', 0 ), $currency ),
				'totalTax'         => self::money( self::get( $dto, 'total_tax', 0 ), $currency ),
				'customerNote'     => self::str( self::get( $dto, 'customer_note', '' ), 2000 ),
			),
			'buyer'         => array(
				'isCompany'   => $is_co,
				'companyName' => $is_co ? self::str( self::get( $billing, 'company', '' ), 500 ) : '',
				'firstName'   => self::str( self::get( $billing, 'first_name', '' ), 255 ),
				'lastName'    => self::str( self::get( $billing, 'last_name', '' ), 255 ),
				'taxNumber'   => $tax_number,
				'euVatNumber' => '' !== $eu_vat ? self::str( $eu_vat, 64 ) : null,
				'email'       => self::str( self::get( $billing, 'email', '' ), 255 ),
				'billing'     => self::address( $billing ),
				'shipping'    => is_array( $shipping ) ? self::address( $shipping ) : null,
			),
			'lines'         => $lines,
			'discounts'     => $discounts,
			'payment'       => array(
				'method'        => self::payment_method( (string) self::get( $dto, 'payment_method', '' ), (array) self::get( $settings, 'card_gateways', array() ) ),
				'methodTitle'   => self::str( self::get( $dto, 'payment_method_title', '' ), 255 ),
				'transactionId' => self::str( self::get( $dto, 'transaction_id', '' ), 255 ),
			),
		);
	}

	/**
	 * Map a WooCommerce gateway id to the contract's method enum.
	 *
	 * @param string   $gateway       Gateway id.
	 * @param string[] $card_gateways Allow-list of known card gateways.
	 * @return string
	 */
	public static function payment_method( $gateway, array $card_gateways ) {
		if ( 'cod' === $gateway ) {
			return 'cod';
		}
		if ( 'bacs' === $gateway ) {
			return 'transfer';
		}
		if ( '' !== $gateway && in_array( $gateway, $card_gateways, true ) ) {
			return 'card';
		}
		return 'other';
	}

	/**
	 * One order line. Never dropped, merged or reordered by the caller.
	 *
	 * @param array  $item     Line DTO.
	 * @param string $currency ISO currency.
	 * @return array
	 */
	private static function line( array $item, $currency ) {
		$types = array( 'product', 'shipping', 'fee' );
		$type  = in_array( self::get( $item, 'type', '' ), $types, true ) ? $item['type'] : 'product';
		$name  = self::str( self::get( $item, 'name', '' ), 500 );
		if ( '' === $name ) {
			$name = ucfirst( $type );
		}
		$qty = 1;
		if ( 'product' === $type ) {
			$q   = (float) self::get( $item, 'quantity', 1 );
			$qty = ( floor( $q ) === $q ) ? (int) $q : $q;
		}
		$rate = self::get( $item, 'rate_percent', null );

		return array(
			'type'           => $type,
			'name'           => $name,
			'sku'            => self::str( self::get( $item, 'sku', '' ), 255 ),
			'quantity'       => $qty,
			'netTotal'       => self::money( self::get( $item, 'total', 0 ), $currency ),
			'taxTotal'       => self::money( self::get( $item, 'total_tax', 0 ), $currency ),
			'netSubtotal'    => self::money( self::get( $item, 'subtotal', self::get( $item, 'total', 0 ) ), $currency ),
			'taxRatePercent' => null === $rate ? null : (float) $rate,
		);
	}

	/**
	 * Address block; missing parts become empty strings (InvoHub drafts those).
	 *
	 * @param array $a Address DTO.
	 * @return array
	 */
	private static function address( array $a ) {
		return array(
			'country' => self::str( self::get( $a, 'country', '' ), 8 ),
			'zip'     => self::str( self::get( $a, 'postcode', '' ), 32 ),
			'city'    => self::str( self::get( $a, 'city', '' ), 255 ),
			'line1'   => self::str( self::get( $a, 'address_1', '' ), 255 ),
			'line2'   => self::str( self::get( $a, 'address_2', '' ), 255 ),
		);
	}

	/**
	 * Cast once to float; amounts pass through unchanged for HUF, 2 decimals otherwise.
	 *
	 * @param mixed  $value    Amount.
	 * @param string $currency ISO currency.
	 * @return float
	 */
	private static function money( $value, $currency ) {
		$f = (float) $value;
		return 'HUF' === $currency ? $f : round( $f, 2 );
	}

	/**
	 * Trim and cap length (multibyte aware when mbstring is present).
	 *
	 * @param mixed $value Value.
	 * @param int   $max   Max characters.
	 * @return string
	 */
	private static function str( $value, $max ) {
		$s = trim( is_scalar( $value ) ? (string) $value : '' );
		if ( function_exists( 'mb_substr' ) ) {
			return mb_substr( $s, 0, $max, 'UTF-8' );
		}
		return substr( $s, 0, $max );
	}

	/**
	 * Array read with default.
	 *
	 * @param array  $a       Source.
	 * @param string $key     Key.
	 * @param mixed  $default Fallback.
	 * @return mixed
	 */
	private static function get( $a, $key, $default ) {
		return is_array( $a ) && array_key_exists( $key, $a ) ? $a[ $key ] : $default;
	}
}
