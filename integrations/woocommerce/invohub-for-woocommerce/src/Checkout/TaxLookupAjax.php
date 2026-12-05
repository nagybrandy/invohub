<?php
/**
 * wc-ajax proxy to InvoHub's taxpayer lookup. Reachable by anonymous shoppers,
 * so it is nonce-protected, throttled per session/IP, validates locally first,
 * returns only whitelisted fields and never exposes the API key. The tax number
 * is never logged.
 *
 * @package InvoHub_For_WooCommerce
 */

namespace InvoHub\WooCommerce\Checkout;

use InvoHub\WooCommerce\Api\Client;
use InvoHub\WooCommerce\Order\TaxNumber;
use InvoHub\WooCommerce\Settings;

class TaxLookupAjax {

	const ACTION = 'invohub_tax_lookup';

	/**
	 * Hook the wc-ajax endpoint for logged-in and anonymous shoppers.
	 */
	public function register() {
		if ( ! Settings::sanitize_bool( Settings::get( Settings::OPT_COMPANY_FIELDS ) ) ) {
			return;
		}
		add_action( 'wc_ajax_' . self::ACTION, array( $this, 'handle' ) );
	}

	/**
	 * Handle one lookup.
	 */
	public function handle() {
		if ( ! check_ajax_referer( self::ACTION, 'nonce', false ) ) {
			wp_send_json( array( 'status' => 'unavailable' ), 403 );
		}

		$raw = isset( $_POST['tax_number'] ) ? sanitize_text_field( wp_unslash( $_POST['tax_number'] ) ) : ''; // phpcs:ignore WordPress.Security.NonceVerification -- checked above.
		if ( TaxNumber::is_foreign( $raw ) ) {
			wp_send_json( array( 'status' => 'foreign' ) );
		}
		// Local format and checksum first: no throttle budget or NAV call for garbage.
		if ( ! TaxNumber::is_valid( $raw ) ) {
			wp_send_json( array( 'status' => 'invalid' ) );
		}

		$key  = 'ihwc_tl_' . md5( $this->caller_id() );
		$hits = get_transient( $key );
		$res  = Throttle::check( is_array( $hits ) ? $hits : array(), time() );
		set_transient( $key, $res['hits'], Throttle::WINDOW );
		if ( ! $res['allowed'] ) {
			wp_send_json( array( 'status' => 'unavailable' ), 429 );
		}

		$result = ( new Client() )->taxpayer_lookup( TaxNumber::format( $raw ) );
		wp_send_json( $result->ok ? LookupResponse::sanitize( $result->data ) : array( 'status' => 'unavailable' ) );
	}

	/**
	 * Session id (if any) plus IP, hashed by the caller.
	 *
	 * @return string
	 */
	private function caller_id() {
		$session = ( function_exists( 'WC' ) && WC()->session ) ? (string) WC()->session->get_customer_id() : '';
		return wp_salt( 'nonce' ) . '|' . $session . '|' . \WC_Geolocation::get_ip_address();
	}
}
