<?php
/**
 * HTTP only: a thin wp_safe_remote_request wrapper returning Result objects.
 *
 * @package InvoHub_For_WooCommerce
 */

namespace InvoHub\WooCommerce\Api;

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
	 * Perform one request. The key goes only into the Authorization header.
	 *
	 * @param string     $method HTTP method.
	 * @param string     $path   Path starting with /api.
	 * @param array|null $body   JSON body.
	 * @return Result
	 */
	private function request( $method, $path, $body ) {
		$key = Settings::api_key();
		if ( '' === $key ) {
			return Result::from_network_error( 'No API key configured.' );
		}
		$args = array(
			'method'      => $method,
			'timeout'     => self::TIMEOUT,
			'redirection' => 0,
			'sslverify'   => true,
			'headers'     => array(
				'Authorization' => 'Bearer ' . $key,
				'Accept'        => 'application/json',
				'Content-Type'  => 'application/json',
				'User-Agent'    => 'InvoHub-WooCommerce/' . ( defined( 'INVOHUB_WC_VERSION' ) ? INVOHUB_WC_VERSION : '0' ),
			),
		);
		if ( null !== $body ) {
			$args['body'] = wp_json_encode( $body );
		}

		$response = wp_safe_remote_request( Settings::base_url() . $path, $args );
		if ( is_wp_error( $response ) ) {
			return Result::from_network_error( $response->get_error_message() );
		}

		$retry_after = wp_remote_retrieve_header( $response, 'retry-after' );
		return Result::from_response(
			(int) wp_remote_retrieve_response_code( $response ),
			wp_remote_retrieve_body( $response ),
			is_numeric( $retry_after ) ? (int) $retry_after : null
		);
	}
}
