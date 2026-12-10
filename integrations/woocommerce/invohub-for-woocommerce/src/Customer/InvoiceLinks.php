<?php
/**
 * Customer-facing invoice links: e-mail block, My account column, and the PDF
 * download endpoint. The endpoint authorises with InvoiceAccess (order owner,
 * valid order key, or shop staff) BEFORE any request to InvoHub, and never
 * writes the PDF to disk.
 *
 * @package InvoHub_For_WooCommerce
 */

namespace InvoHub\WooCommerce\Customer;

defined( 'ABSPATH' ) || exit;

use InvoHub\WooCommerce\Api\Client;
use InvoHub\WooCommerce\Settings;

class InvoiceLinks {

	const QUERY_VAR = 'invohub_invoice';

	/**
	 * Hooks. The download endpoint is always available for existing links.
	 */
	public function register() {
		add_action( 'template_redirect', array( $this, 'maybe_download' ) );
		if ( ! Settings::sanitize_bool( Settings::get( Settings::OPT_CUSTOMER_LINKS ) ) ) {
			return;
		}
		add_action( 'woocommerce_email_after_order_table', array( $this, 'email_block' ), 20, 4 );
		add_filter( 'woocommerce_account_orders_columns', array( $this, 'add_column' ) );
		add_action( 'woocommerce_my_account_my_orders_column_invohub-invoice', array( $this, 'render_column' ) );
	}

	/**
	 * Download URL for an order (key included so guests can use it).
	 *
	 * @param \WC_Order $order Order.
	 * @return string
	 */
	private function url( \WC_Order $order ) {
		return add_query_arg(
			array(
				self::QUERY_VAR => $order->get_id(),
				'key'           => $order->get_order_key(),
			),
			home_url( '/' )
		);
	}

	/**
	 * Customer e-mail: link only when the invoice is already issued.
	 *
	 * @param \WC_Order $order         Order.
	 * @param bool      $sent_to_admin Admin e-mail.
	 * @param bool      $plain_text    Plain text e-mail.
	 */
	public function email_block( $order, $sent_to_admin, $plain_text ) {
		if ( $sent_to_admin || ! $order instanceof \WC_Order || 'link' !== InvoiceLinkState::for_state( (string) $order->get_meta( '_invohub_state' ) ) ) {
			return;
		}
		$label = __( 'Download invoice (PDF)', 'invohub-for-woocommerce' );
		if ( $plain_text ) {
			echo esc_html( $label ) . ': ' . esc_url( $this->url( $order ) ) . "\n";
			return;
		}
		printf( '<p><a href="%s">%s</a></p>', esc_url( $this->url( $order ) ), esc_html( $label ) );
	}

	/**
	 * My account > Orders: extra column.
	 *
	 * @param array $columns Columns.
	 * @return array
	 */
	public function add_column( $columns ) {
		$columns['invohub-invoice'] = __( 'Invoice', 'invohub-for-woocommerce' );
		return $columns;
	}

	/**
	 * Column cell.
	 *
	 * @param \WC_Order $order Order.
	 */
	public function render_column( $order ) {
		$kind = InvoiceLinkState::for_state( (string) $order->get_meta( '_invohub_state' ) );
		if ( 'link' === $kind ) {
			printf( '<a href="%s">%s</a>', esc_url( $this->url( $order ) ), esc_html__( 'Download', 'invohub-for-woocommerce' ) );
		} elseif ( 'pending_fulfilment' === $kind ) {
			echo esc_html__( 'The shop will issue it soon', 'invohub-for-woocommerce' );
		}
	}

	/**
	 * Endpoint: authorise, fetch from InvoHub, stream.
	 */
	public function maybe_download() {
		if ( ! isset( $_GET[ self::QUERY_VAR ] ) ) { // phpcs:ignore WordPress.Security.NonceVerification -- authorised by order ownership or order key.
			return;
		}
		$order_id = absint( wp_unslash( $_GET[ self::QUERY_VAR ] ) ); // phpcs:ignore WordPress.Security.NonceVerification
		$key      = isset( $_GET['key'] ) ? sanitize_text_field( wp_unslash( $_GET['key'] ) ) : ''; // phpcs:ignore WordPress.Security.NonceVerification
		$order    = $order_id ? wc_get_order( $order_id ) : false;

		$allowed = $order && InvoiceAccess::can_download(
			$order->get_customer_id(),
			get_current_user_id(),
			(string) $order->get_order_key(),
			$key,
			current_user_can( 'edit_shop_orders' ) && current_user_can( 'edit_shop_order', $order_id )
		);
		// Same answer for "no such order" and "not yours": do not reveal which orders exist.
		if ( ! $allowed || 'finalized' !== (string) $order->get_meta( '_invohub_state' ) ) {
			$this->fail( 404 );
		}

		$pdf = ( new Client() )->get_pdf( (string) $order_id );
		if ( 200 !== $pdf['status'] || ! InvoiceAccess::is_pdf( $pdf['body'] ) ) {
			$this->fail( 502 );
		}

		nocache_headers();
		header( 'Content-Type: application/pdf' );
		header( 'Content-Disposition: attachment; filename="invoice-' . $order_id . '.pdf"' );
		header( 'X-Content-Type-Options: nosniff' );
		header( 'Cache-Control: private, no-store' );
		header( 'Content-Length: ' . strlen( $pdf['body'] ) );
		echo $pdf['body']; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- binary PDF verified by magic bytes.
		exit;
	}

	/**
	 * Generic error page.
	 *
	 * @param int $status HTTP status.
	 */
	private function fail( $status ) {
		wp_die( esc_html__( 'The invoice is not available.', 'invohub-for-woocommerce' ), '', array( 'response' => (int) $status ) );
	}
}
