<?php
/**
 * HTTP only: a thin wp_safe_remote_request wrapper returning Result objects.
 *
 * @package InvoHub_For_WooCommerce
 */

namespace InvoHub\WooCommerce\Api;

defined( 'ABSPATH' ) || exit;

use InvoHub\WooCommerce\Settings;

class Client {

	const TIMEOUT = 15;

	/**
	 * POST /api/v1/webshop/ping.
	 *
	 * @return Result
	 */
	public function ping() {
		return $this->request(
			'POST',
			'/api/v1/webshop/ping',
			array(
				'mode'          => Settings::test_mode() ? 'test' : 'live',
				'pluginVersion' => defined( 'INVOHUB_WC_VERSION' ) ? INVOHUB_WC_VERSION : '',
			)
		);
	}

	/**
	 * POST /api/v1/webshop/orders.
	 *
	 * @param array $payload PayloadBuilder output.
	 * @return Result
	 */
	public function send_order( array $payload ) {
		return $this->request( 'POST', '/api/v1/webshop/orders', $payload );
	}

	/**
	 * GET /api/v1/webshop/orders/{id}.
	 *
	 * @param string $order_id Platform order id.
	 * @return Result
	 */
	public function get_order( $order_id ) {
		return $this->request( 'GET', '/api/v1/webshop/orders/' . rawurlencode( (string) $order_id ), null );
	}

	/**
	 * POST /api/v1/webshop/taxpayer-lookup (the tax number is never logged).
	 *
	 * @param string $tax_number Normalised adoszam.
	 * @return Result
	 */
	public function taxpayer_lookup( $tax_number ) {
		return $this->request( 'POST', '/api/v1/webshop/taxpayer-lookup', array( 'taxNumber' => (string) $tax_number ) );
	}

	/**
	 * POST /api/v1/webshop/orders/{id}/refund.
	 *
	 * @param string $order_id Platform order id.
	 * @param array  $payload  RefundPayload output.
	 * @return Result
	 */
	public function notify_refund( $order_id, array $payload ) {
		return $this->request( 'POST', '/api/v1/webshop/orders/' . rawurlencode( (string) $order_id ) . '/refund', $payload );
	}

	/**
	 * GET /api/v1/webshop/orders/{id}/pdf. Returns the raw body for streaming.
	 *
	 * @param string $order_id Platform order id.
	 * @return array{status: int, body: string}
	 */
	public function get_pdf( $order_id ) {
		$raw = $this->raw_request( 'GET', '/api/v1/webshop/orders/' . rawurlencode( (string) $order_id ) . '/pdf', null, 'application/pdf' );
		return array(
			'status' => $raw['status'],
			'body'   => $raw['body'],
		);
	}

	/**
	 * Perform one request. The key goes only into the Authorization header.
	 *
	 * @param string     $method HTTP method.
	 * @param string     $path   Path starting with /api.
	 * @param array|null $body   JSON body.
	 * @return Result
	 */
	private function request( $method, $path, $body ) {
		$raw = $this->raw_request( $method, $path, $body, 'application/json' );
		if ( null !== $raw['error'] ) {
			return Result::from_network_error( $raw['error'] );
		}
		return Result::from_response( $raw['status'], $raw['body'], $raw['retry_after'] );
	}

	/**
	 * Transport. The key goes only into the Authorization header.
	 *
	 * @param string     $method HTTP method.
	 * @param string     $path   Path starting with /api.
	 * @param array|null $body   JSON body.
	 * @param string     $accept Accept header.
	 * @return array{status: int, body: string, retry_after: int|null, error: string|null}
	 */
	private function raw_request( $method, $path, $body, $accept ) {
		$key = Settings::api_key();
		if ( '' === $key ) {
			return array( 'status' => 0, 'body' => '', 'retry_after' => null, 'error' => 'No API key configured.' );
		}
		$args = array(
			'method'      => $method,
			'timeout'     => self::TIMEOUT,
			'redirection' => 0,
			'sslverify'   => true,
			'headers'     => array(
				'Authorization' => 'Bearer ' . $key,
				'Accept'        => $accept,
				'Content-Type'  => 'application/json',
				'User-Agent'    => 'InvoHub-WooCommerce/' . ( defined( 'INVOHUB_WC_VERSION' ) ? INVOHUB_WC_VERSION : '0' ),
			),
		);
		if ( null !== $body ) {
			$args['body'] = wp_json_encode( $body );
		}

		$response = wp_safe_remote_request( Settings::base_url() . $path, $args );
		if ( is_wp_error( $response ) ) {
			return array( 'status' => 0, 'body' => '', 'retry_after' => null, 'error' => substr( $response->get_error_message(), 0, 200 ) );
		}
		$retry_after = wp_remote_retrieve_header( $response, 'retry-after' );
		return array(
			'status'      => (int) wp_remote_retrieve_response_code( $response ),
			'body'        => (string) wp_remote_retrieve_body( $response ),
			'retry_after' => is_numeric( $retry_after ) ? (int) $retry_after : null,
			'error'       => null,
		);
	}
}
