<?php
/**
 * Hungarian adoszam helpers. PURE: no WordPress or WooCommerce calls.
 * Mirrors lib/webshop/hu-tax-number.ts on the InvoHub side.
 *
 * @package InvoHub_For_WooCommerce
 */

namespace InvoHub\WooCommerce\Order;

defined( 'ABSPATH' ) || exit;

class TaxNumber {

	/**
	 * Weights over the first seven digits.
	 *
	 * @var int[]
	 */
	const WEIGHTS = array( 9, 7, 3, 1, 9, 7, 3 );

	/**
	 * Keep digits only.
	 *
	 * @param string $raw Raw input.
	 * @return string
	 */
	public static function normalize( $raw ) {
		return (string) preg_replace( '/\D+/', '', (string) $raw );
	}

	/**
	 * Eleven digits and a valid checksum on the eighth.
	 *
	 * @param string $raw Raw input.
	 * @return bool
	 */
	public static function is_valid( $raw ) {
		$raw = trim( (string) $raw );
		if ( '' === $raw || preg_match( '/[^0-9\s-]/', $raw ) ) {
			return false;
		}
		$digits = self::normalize( $raw );
		if ( 11 !== strlen( $digits ) ) {
			return false;
		}
		$sum = 0;
		foreach ( self::WEIGHTS as $i => $weight ) {
			$sum += $weight * (int) $digits[ $i ];
		}
		return ( ( 10 - ( $sum % 10 ) ) % 10 ) === (int) $digits[7];
	}

	/**
	 * Canonical 8-1-2 form; returns the trimmed input when it is not 11 digits.
	 *
	 * @param string $raw Raw input.
	 * @return string
	 */
	public static function format( $raw ) {
		$digits = self::normalize( $raw );
		if ( 11 !== strlen( $digits ) || preg_match( '/[^0-9\s-]/', (string) $raw ) ) {
			return trim( (string) $raw );
		}
		return substr( $digits, 0, 8 ) . '-' . $digits[8] . '-' . substr( $digits, 9, 2 );
	}

	/**
	 * Shape of the Hungarian EU VAT number: HU + 8 digits.
	 *
	 * @param string $raw Raw input.
	 * @return bool
	 */
	public static function is_eu_hu_format( $raw ) {
		return 1 === preg_match( '/^HU\s*\d{8}$/i', trim( (string) $raw ) );
	}

	/**
	 * The 8-digit base of a HU EU VAT number when its checksum digit is right, else null.
	 *
	 * @param string $raw Raw input.
	 * @return string|null
	 */
	public static function eu_hu_base( $raw ) {
		if ( ! self::is_eu_hu_format( $raw ) ) {
			return null;
		}
		$base = self::normalize( $raw );
		$sum  = 0;
		foreach ( self::WEIGHTS as $i => $weight ) {
			$sum += $weight * (int) $base[ $i ];
		}
		return ( ( 10 - ( $sum % 10 ) ) % 10 ) === (int) $base[7] ? $base : null;
	}

	/**
	 * A VAT number with a non-HU country prefix (e.g. ATU12345678).
	 *
	 * @param string $raw Raw input.
	 * @return bool
	 */
	public static function is_foreign( $raw ) {
		$raw = strtoupper( trim( (string) $raw ) );
		return 1 === preg_match( '/^[A-Z]{2}/', $raw ) && 0 !== strpos( $raw, 'HU' );
	}
}
