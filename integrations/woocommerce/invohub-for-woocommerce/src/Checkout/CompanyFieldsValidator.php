<?php
/**
 * Checkout validation rule. PURE.
 * Only a malformed Hungarian adoszam blocks checkout; "not found", "NAV
 * unavailable" and foreign VAT numbers never do (InvoHub drafts those orders).
 *
 * @package InvoHub_For_WooCommerce
 */

namespace InvoHub\WooCommerce\Checkout;

defined( 'ABSPATH' ) || exit;

use InvoHub\WooCommerce\Order\TaxNumber;

class CompanyFieldsValidator {

	/**
	 * Error code or null.
	 *
	 * @param bool   $is_company Buyer ticked "I buy as a company".
	 * @param string $tax_number Typed number.
	 * @return string|null
	 */
	public static function error( $is_company, $tax_number ) {
		$tax_number = trim( (string) $tax_number );
		if ( ! $is_company || '' === $tax_number || TaxNumber::is_foreign( $tax_number ) ) {
			return null;
		}
		if ( TaxNumber::is_eu_hu_format( $tax_number ) ) {
			// EU VAT format (HU + 8 digits): validate the base checksum instead of a generic "malformed".
			return null !== TaxNumber::eu_hu_base( $tax_number ) ? null : 'invalid_tax_number';
		}
		return TaxNumber::is_valid( $tax_number ) ? null : 'invalid_tax_number';
	}
}
