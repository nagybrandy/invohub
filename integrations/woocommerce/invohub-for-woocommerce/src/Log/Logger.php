<?php
/**
 * Writes log rows. Never receives the API key, e-mails, names or addresses:
 * only order id, event, outcome, HTTP status, InvoHub error code and attempt.
 *
 * @package InvoHub_For_WooCommerce
 */

namespace InvoHub\WooCommerce\Log;

defined( 'ABSPATH' ) || exit;

class Logger {

	/**
	 * Record one event.
	 *
	 * @param int    $order_id Order id (0 for non-order events such as ping).
	 * @param string $event    send|ping|retry.
	 * @param string $result   ok|retry|failed.
	 * @param int    $status   HTTP status (0 for transport errors).
	 * @param string $code     InvoHub error code or reason codes.
	 * @param int    $attempt  Attempt number.
	 */
	public static function log( $order_id, $event, $result, $status = 0, $code = '', $attempt = 0 ) {
		LogTable::insert(
			array(
				'order_id'    => $order_id,
				'event'       => $event,
				'result'      => $result,
				'http_status' => $status,
				'code'        => $code,
				'attempt'     => $attempt,
			)
		);
	}
}
