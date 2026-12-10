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

defined( 'ABSPATH' ) || exit;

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

		// Per visitor (session + address), then shop-wide so one crowd cannot burn the key's budget.
		if ( ! $this->allow( 'ihwc_tl_' . md5( $this->caller_id() ), Throttle::LIMIT, Throttle::WINDOW )
			|| ! $this->allow( 'ihwc_tl_global', Throttle::GLOBAL_LIMIT, Throttle::GLOBAL_WINDOW ) ) {
			wp_send_json( array( 'status' => 'unavailable' ), 429 );
		}

		$result = ( new Client() )->taxpayer_lookup( TaxNumber::format( $raw ) );
		wp_send_json( $result->ok ? LookupResponse::sanitize( $result->data ) : array( 'status' => 'unavailable' ) );
	}

	/**
	 * Register one hit against a transient-backed window.
	 *
	 * @param string $key    Transient key.
	 * @param int    $limit  Max hits.
	 * @param int    $window Window seconds.
	 * @return bool Allowed.
	 */
	private function allow( $key, $limit, $window ) {
		$hits = get_transient( $key );
		$res  = Throttle::check( is_array( $hits ) ? $hits : array(), time(), $limit, $window );
		set_transient( $key, $res['hits'], $window );
		return $res['allowed'];
	}

	/**
	 * Session id (if any) plus the connecting address. Forwarding headers are
	 * client-controlled, so they count only when the owner opts in with the
	 * INVOHUB_TRUST_PROXY constant or the invohub_wc_trust_proxy_headers filter.
	 *
	 * @return string
	 */
	private function caller_id() {
		$session = ( function_exists( 'WC' ) && WC()->session ) ? (string) WC()->session->get_customer_id() : '';
		$trust   = ( defined( 'INVOHUB_TRUST_PROXY' ) && INVOHUB_TRUST_PROXY ) || (bool) apply_filters( 'invohub_wc_trust_proxy_headers', false );
		$server  = array();
		foreach ( array( 'REMOTE_ADDR', 'HTTP_X_FORWARDED_FOR', 'HTTP_X_REAL_IP' ) as $k ) {
			if ( isset( $_SERVER[ $k ] ) ) {
				$server[ $k ] = sanitize_text_field( wp_unslash( $_SERVER[ $k ] ) );
			}
		}
		return wp_salt( 'nonce' ) . '|' . $session . '|' . ClientIp::resolve( $server, $trust );
	}
}
