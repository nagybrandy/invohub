<?php
/**
 * In-process stand-in for the InvoHub webshop API, wired through the
 * pre_http_request filter. No socket is ever opened and no real InvoHub host
 * is contacted; a request to any other host is answered with a WP_Error and
 * recorded in $unexpected so a test can fail on it.
 *
 * @package InvoHub_For_WooCommerce
 */

class StubInvoHub {

	/** @var array[] Every request seen: method, url, path, headers, body (decoded JSON or raw). */
	public $requests = array();

	/** @var string[] URLs that were not under the configured InvoHub base URL. */
	public $unexpected = array();

	/** @var array Route table: "METHOD /path" => array( status, body, headers ). */
	private $routes = array();

	/**
	 * Start intercepting.
	 */
	public function install() {
		add_filter( 'pre_http_request', array( $this, 'handle' ), 10, 3 );
	}

	/**
	 * Stop intercepting.
	 */
	public function uninstall() {
		remove_filter( 'pre_http_request', array( $this, 'handle' ), 10 );
	}

	/**
	 * Answer "METHOD path" (path without host) with a status and body.
	 *
	 * @param string       $method  HTTP method.
	 * @param string       $path    Path, e.g. /api/v1/webshop/orders.
	 * @param int          $status  HTTP status.
	 * @param array|string $body    JSON-encoded when an array.
	 * @param array        $headers Lower-case response headers.
	 */
	public function on( $method, $path, $status, $body = array(), array $headers = array() ) {
		$this->routes[ strtoupper( $method ) . ' ' . $path ] = array( $status, $body, $headers );
	}

	/**
	 * Requests to one path.
	 *
	 * @param string $method Method.
	 * @param string $path   Path.
	 * @return array[]
	 */
	public function requests_to( $method, $path ) {
		return array_values(
			array_filter(
				$this->requests,
				function ( $r ) use ( $method, $path ) {
					return strtoupper( $method ) === $r['method'] && $path === $r['path'];
				}
			)
		);
	}

	/**
	 * Filter callback.
	 *
	 * @param false|array|WP_Error $pre  Short-circuit value.
	 * @param array                $args Request args.
	 * @param string               $url  URL.
	 * @return array|WP_Error
	 */
	public function handle( $pre, $args, $url ) {
		$base = \InvoHub\WooCommerce\Settings::base_url();
		if ( 0 !== strpos( $url, $base . '/' ) ) {
			$this->unexpected[] = $url;
			return new WP_Error( 'ihwc_stub_unexpected_host', 'Blocked by the integration test stub.' );
		}
		$path   = (string) wp_parse_url( $url, PHP_URL_PATH );
		$method = strtoupper( isset( $args['method'] ) ? $args['method'] : 'GET' );
		$raw    = isset( $args['body'] ) ? $args['body'] : '';
		$json   = is_string( $raw ) ? json_decode( $raw, true ) : null;

		$this->requests[] = array(
			'method'  => $method,
			'url'     => $url,
			'path'    => $path,
			'headers' => isset( $args['headers'] ) ? $args['headers'] : array(),
			'body'    => is_array( $json ) ? $json : $raw,
		);

		$route = isset( $this->routes[ $method . ' ' . $path ] ) ? $this->routes[ $method . ' ' . $path ] : array( 404, array( 'code' => 'notFound' ), array() );
		list( $status, $body, $headers ) = $route;

		return array(
			'headers'  => $headers,
			'body'     => is_array( $body ) ? wp_json_encode( $body ) : (string) $body,
			'response' => array(
				'code'    => $status,
				'message' => '',
			),
			'cookies'  => array(),
			'filename' => null,
		);
	}
}
