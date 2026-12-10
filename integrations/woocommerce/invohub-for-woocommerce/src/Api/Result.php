<?php
/**
 * Value object describing one InvoHub API answer. Pure (no WP calls).
 *
 * @package InvoHub_For_WooCommerce
 */

namespace InvoHub\WooCommerce\Api;

defined( 'ABSPATH' ) || exit;

class Result {

	/** @var bool */
	public $ok = false;
	/** @var int HTTP status, 0 for transport errors. */
	public $status = 0;
	/** @var string InvoHub error code (sanitised), may be empty. */
	public $code = '';
	/** @var array Decoded JSON body (empty when not JSON). */
	public $data = array();
	/** @var bool */
	public $retryable = false;
	/** @var int|null Seconds from Retry-After. */
	public $retry_after = null;
	/** @var string Transport error text (never contains secrets). */
	public $error = '';

	/**
	 * Build from an HTTP answer.
	 *
	 * @param int      $status      HTTP status.
	 * @param string   $body        Raw body.
	 * @param int|null $retry_after Retry-After seconds.
	 * @return Result
	 */
	public static function from_response( $status, $body, $retry_after ) {
		$r              = new self();
		$r->status      = (int) $status;
		$r->retry_after = null === $retry_after ? null : max( 0, (int) $retry_after );
		$decoded        = json_decode( (string) $body, true );
		$r->data        = is_array( $decoded ) ? $decoded : array();
		if ( isset( $r->data['code'] ) && is_string( $r->data['code'] ) ) {
			$r->code = substr( (string) preg_replace( '/[^A-Za-z0-9_.-]/', '', $r->data['code'] ), 0, 64 );
		}
		$r->ok        = $r->status >= 200 && $r->status < 300;
		$r->retryable = ! $r->ok && ( $r->status >= 500 || 429 === $r->status || ( 409 === $r->status && 'orderInProgress' === $r->code ) );
		return $r;
	}

	/**
	 * Build from a transport failure (timeout, DNS, TLS).
	 *
	 * @param string $message Error text.
	 * @return Result
	 */
	public static function from_network_error( $message ) {
		$r            = new self();
		$r->retryable = true;
		$r->error     = substr( (string) $message, 0, 200 );
		return $r;
	}

	/**
	 * Key rejected or connection disabled: needs the merchant, not a retry.
	 *
	 * @return bool
	 */
	public function is_auth_failure() {
		return 401 === $this->status || 403 === $this->status;
	}
}
