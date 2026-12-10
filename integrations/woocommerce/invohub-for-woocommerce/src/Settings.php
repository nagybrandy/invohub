<?php
/**
 * Option access and sanitizers (single source for defaults).
 *
 * The static sanitize_* / validate_* / mask_* methods are pure so they can be
 * unit tested without WordPress; only the getters call WordPress functions.
 *
 * @package InvoHub_For_WooCommerce
 */

namespace InvoHub\WooCommerce;

defined( 'ABSPATH' ) || exit;

class Settings {

	const OPT_API_KEY         = 'invohub_wc_api_key';
	/** Legacy option, removed on upgrade and uninstall (base URL is constant-only). */
	const OPT_LEGACY_BASE_URL = 'invohub_wc_base_url';
	const OPT_TRIGGER_STATUS  = 'invohub_wc_trigger_status';
	const OPT_MODE            = 'invohub_wc_mode';
	const OPT_TEST_MODE       = 'invohub_wc_test_mode';
	const OPT_CUSTOMER_LINKS  = 'invohub_wc_customer_links';
	const OPT_COMPANY_FIELDS  = 'invohub_wc_company_fields';
	const OPT_CONNECTION      = 'invohub_wc_connection';
	const OPT_DB_VERSION      = 'invohub_wc_db_version';

	/** Production API host (same host as the app). */
	const DEFAULT_BASE_URL = 'https://www.invohub.hu';

	const KEY_PATTERN = '/^ih_pk_[0-9a-f]{32}:ih_sk_[0-9a-f]{64}$/';

	/**
	 * Option names that hold plain settings (everything uninstall.php removes).
	 *
	 * @return string[]
	 */
	public static function option_names() {
		return array(
			self::OPT_API_KEY,
			self::OPT_LEGACY_BASE_URL,
			self::OPT_TRIGGER_STATUS,
			self::OPT_MODE,
			self::OPT_TEST_MODE,
			self::OPT_CUSTOMER_LINKS,
			self::OPT_COMPANY_FIELDS,
			self::OPT_CONNECTION,
			self::OPT_DB_VERSION,
		);
	}

	/**
	 * Defaults. New installs start in test mode.
	 *
	 * @return array
	 */
	public static function defaults() {
		return array(
			self::OPT_API_KEY        => '',
			self::OPT_TRIGGER_STATUS => 'completed',
			self::OPT_MODE           => 'auto',
			self::OPT_TEST_MODE      => true,
			self::OPT_CUSTOMER_LINKS => true,
			self::OPT_COMPANY_FIELDS => true,
		);
	}

	// ---- Pure sanitizers ----------------------------------------------------

	/**
	 * Accept only a well-formed key; empty, masked or malformed input keeps the old value.
	 *
	 * @param mixed  $input Submitted value.
	 * @param string $old   Stored value.
	 * @return string
	 */
	public static function sanitize_api_key( $input, $old ) {
		$input = is_string( $input ) ? trim( $input ) : '';
		if ( '' === $input || false !== strpos( $input, "\u{2022}" ) ) {
			return (string) $old;
		}
		return 1 === preg_match( self::KEY_PATTERN, $input ) ? $input : (string) $old;
	}

	/**
	 * Show only the last four characters, never the secret.
	 *
	 * @param string $key Stored key.
	 * @return string
	 */
	public static function mask_key( $key ) {
		$key = (string) $key;
		if ( '' === $key ) {
			return '';
		}
		return str_repeat( "\u{2022}", 12 ) . substr( $key, -4 );
	}

	/**
	 * Allow-list: processing|completed.
	 *
	 * @param mixed $v Value.
	 * @return string
	 */
	public static function sanitize_trigger_status( $v ) {
		return in_array( $v, array( 'processing', 'completed' ), true ) ? $v : 'completed';
	}

	/**
	 * Allow-list: auto|manual.
	 *
	 * @param mixed $v Value.
	 * @return string
	 */
	public static function sanitize_mode( $v ) {
		return in_array( $v, array( 'auto', 'manual' ), true ) ? $v : 'auto';
	}

	/**
	 * Checkbox-style boolean.
	 *
	 * @param mixed $v Value.
	 * @return bool
	 */
	public static function sanitize_bool( $v ) {
		if ( is_bool( $v ) ) {
			return $v;
		}
		return is_string( $v ) && in_array( strtolower( $v ), array( '1', 'yes', 'true', 'on' ), true );
	}

	/**
	 * Origin only (scheme://host[:port]). https required unless localhost or *.test.
	 *
	 * @param mixed $url Candidate.
	 * @return string The origin, or DEFAULT_BASE_URL when unacceptable.
	 */
	public static function validate_base_url( $url ) {
		$parts = is_string( $url ) ? parse_url( trim( $url ) ) : false; // phpcs:ignore WordPress.WP.AlternativeFunctions.parse_url_parse_url
		if ( ! is_array( $parts ) || empty( $parts['scheme'] ) || empty( $parts['host'] ) ) {
			return self::DEFAULT_BASE_URL;
		}
		$scheme = strtolower( $parts['scheme'] );
		$host   = strtolower( $parts['host'] );
		$local  = 'localhost' === $host || '.test' === substr( $host, -5 );
		if ( ! ( 'https' === $scheme || ( 'http' === $scheme && $local ) ) ) {
			return self::DEFAULT_BASE_URL;
		}
		if ( ! preg_match( '/^[a-z0-9.-]+$/', $host ) ) {
			return self::DEFAULT_BASE_URL;
		}
		return $scheme . '://' . $host . ( isset( $parts['port'] ) ? ':' . (int) $parts['port'] : '' );
	}

	// ---- WordPress-backed getters ------------------------------------------

	/**
	 * Read one option with its default.
	 *
	 * @param string $name Option name.
	 * @return mixed
	 */
	public static function get( $name ) {
		$defaults = self::defaults();
		return get_option( $name, isset( $defaults[ $name ] ) ? $defaults[ $name ] : '' );
	}

	/**
	 * API key: the wp-config constant wins over the option.
	 *
	 * @return string
	 */
	public static function api_key() {
		if ( defined( 'INVOHUB_API_KEY' ) && is_string( INVOHUB_API_KEY ) ) {
			return (string) INVOHUB_API_KEY;
		}
		return (string) self::get( self::OPT_API_KEY );
	}

	/**
	 * Whether the key comes from wp-config.php (field is then read-only).
	 *
	 * @return bool
	 */
	public static function api_key_is_constant() {
		return defined( 'INVOHUB_API_KEY' ) && is_string( INVOHUB_API_KEY );
	}

	/**
	 * Pure: the effective base URL for an optional override constant value.
	 * No override means the fixed default; an unacceptable override also falls
	 * back to the default (https only; http only for localhost or *.test).
	 *
	 * @param mixed $override Value of INVOHUB_API_BASE or null.
	 * @return string
	 */
	public static function resolve_base_url( $override ) {
		return is_string( $override ) ? self::validate_base_url( $override ) : self::DEFAULT_BASE_URL;
	}

	/**
	 * Base URL: constant-only, never an editable setting.
	 *
	 * @return string
	 */
	public static function base_url() {
		return self::resolve_base_url( defined( 'INVOHUB_API_BASE' ) ? INVOHUB_API_BASE : null );
	}

	/**
	 * Test mode (dry run at InvoHub).
	 *
	 * @return bool
	 */
	public static function test_mode() {
		return self::sanitize_bool( self::get( self::OPT_TEST_MODE ) );
	}

	/**
	 * Settings handed to PayloadBuilder.
	 *
	 * @return array
	 */
	public static function payload_settings() {
		return array(
			'test_mode'      => self::test_mode(),
			'plugin_version' => defined( 'INVOHUB_WC_VERSION' ) ? INVOHUB_WC_VERSION : '',
			/**
			 * Filter the gateway ids treated as card payments.
			 *
			 * @param string[] $ids Gateway ids.
			 */
			'card_gateways'  => (array) apply_filters( 'invohub_wc_card_gateways', array( 'stripe', 'woocommerce_payments', 'ppcp-gateway', 'paypal', 'barion', 'simplepay', 'revolut_cc' ) ),
		);
	}
}
