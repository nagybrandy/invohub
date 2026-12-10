<?php
/**
 * Action Scheduler handler: build, send, record, retry.
 * Safe to retry because InvoHub is idempotent on the order id.
 *
 * @package InvoHub_For_WooCommerce
 */

namespace InvoHub\WooCommerce\Sync;

defined( 'ABSPATH' ) || exit;

use InvoHub\WooCommerce\Api\Client;
use InvoHub\WooCommerce\Api\Result;
use InvoHub\WooCommerce\Log\Logger;
use InvoHub\WooCommerce\Order\OrderAdapter;
use InvoHub\WooCommerce\Order\PayloadBuilder;
use InvoHub\WooCommerce\Settings;

class SendOrderJob {

	/**
	 * Register the Action Scheduler callback.
	 */
	public function register() {
		add_action( Dispatcher::HOOK, array( $this, 'run' ), 10, 2 );
	}

	/**
	 * Handle one send.
	 *
	 * @param int  $order_id Order id.
	 * @param bool $force    Re-open a discarded order as a draft.
	 */
	public function run( $order_id, $force = false ) {
		$order = wc_get_order( absint( $order_id ) );
		if ( ! $order ) {
			return;
		}

		// A cancelled or fully refunded order InvoHub never received must not become an invoice.
		if ( SendGate::should_skip(
			(string) $order->get_status(),
			(float) $order->get_total(),
			(float) $order->get_total_refunded(),
			(string) $order->get_meta( '_invohub_state' )
		) ) {
			$order->update_meta_data( '_invohub_state', 'skipped' );
			$order->add_order_note( __( 'InvoHub: not sent because the order was cancelled or fully refunded.', 'invohub-for-woocommerce' ) );
			$order->save();
			Logger::log( $order->get_id(), 'send', 'skipped', 0, '', 0 );
			return;
		}

		$attempt = (int) $order->get_meta( '_invohub_attempts' ) + 1;
		$payload = PayloadBuilder::build( ( new OrderAdapter() )->to_dto( $order ), Settings::payload_settings() );
		if ( $force ) {
			$payload['force'] = true;
		}

		$result = ( new Client() )->send_order( $payload );
		$this->record( $order, $result, $attempt, (bool) $force );
	}

	/**
	 * Store the outcome on the order (CRUD meta), log it, schedule a retry if needed.
	 *
	 * @param \WC_Order $order   Order.
	 * @param Result    $result  API result.
	 * @param int       $attempt Attempt number.
	 * @param bool      $force   Force flag of this run.
	 */
	private function record( \WC_Order $order, Result $result, $attempt, $force ) {
		$id = $order->get_id();
		$order->update_meta_data( '_invohub_attempts', $attempt );

		if ( $result->ok ) {
			$this->mark_connection( false );
			$outcome = isset( $result->data['outcome'] ) ? (string) $result->data['outcome'] : '';
			$state   = in_array( $outcome, array( 'finalized', 'draft', 'discarded' ), true ) ? $outcome : 'sent';
			$codes   = array();
			if ( isset( $result->data['reasons'] ) && is_array( $result->data['reasons'] ) ) {
				foreach ( $result->data['reasons'] as $reason ) {
					if ( is_array( $reason ) && isset( $reason['code'] ) && is_string( $reason['code'] ) ) {
						$codes[] = preg_replace( '/[^A-Za-z0-9_]/', '', $reason['code'] );
					}
				}
			}
			$number = '';
			if ( isset( $result->data['invoice']['number'] ) && is_string( $result->data['invoice']['number'] ) ) {
				$number = sanitize_text_field( $result->data['invoice']['number'] );
			}
			if ( 'dryRun' === $outcome ) {
				$state = 'sent';
			}
			$order->update_meta_data( '_invohub_state', $state );
			$order->update_meta_data( '_invohub_invoice_number', $number );
			$order->update_meta_data( '_invohub_reasons', $codes );
			$order->update_meta_data( '_invohub_last_error', '' );
			$order->add_order_note( $this->success_note( $outcome, $number ) );
			$order->save();
			Logger::log( $id, 'send', 'ok', $result->status, $outcome . ( $codes ? ':' . implode( ',', $codes ) : '' ), $attempt );
			return;
		}

		if ( $result->is_auth_failure() ) {
			$this->mark_connection( true );
		}

		$delay = $result->retryable ? Backoff::delay( $attempt, $result->retry_after ) : null;
		if ( null !== $delay && function_exists( 'as_schedule_single_action' ) ) {
			$order->update_meta_data( '_invohub_state', 'queued' );
			$order->update_meta_data( '_invohub_last_error', $result->code );
			$order->save();
			as_schedule_single_action( time() + $delay, Dispatcher::HOOK, $force ? array( $id, true ) : array( $id ), Dispatcher::GROUP );
			Logger::log( $id, 'send', 'retry', $result->status, $result->code, $attempt );
			return;
		}

		$order->update_meta_data( '_invohub_state', 'failed' );
		$order->update_meta_data( '_invohub_last_error', $result->code );
		$order->add_order_note( __( 'InvoHub: sending the order failed. See the InvoHub log for details.', 'invohub-for-woocommerce' ) );
		$order->save();
		Logger::log( $id, 'send', 'failed', $result->status, $result->code, $attempt );
	}

	/**
	 * Order note text for a successful send.
	 *
	 * @param string $outcome InvoHub outcome.
	 * @param string $number  Invoice number.
	 * @return string
	 */
	private function success_note( $outcome, $number ) {
		if ( 'finalized' === $outcome ) {
			/* translators: %s: invoice number */
			return sprintf( __( 'InvoHub: invoice issued - %s', 'invohub-for-woocommerce' ), $number );
		}
		if ( 'draft' === $outcome ) {
			return __( 'InvoHub: draft created, waiting for review', 'invohub-for-woocommerce' );
		}
		if ( 'dryRun' === $outcome ) {
			return __( 'InvoHub: test mode - dry run only, no invoice was created', 'invohub-for-woocommerce' );
		}
		return __( 'InvoHub: order received', 'invohub-for-woocommerce' );
	}

	/**
	 * Remember whether the key is currently rejected (drives the admin notice).
	 *
	 * @param bool $failed Auth failed.
	 */
	private function mark_connection( $failed ) {
		$conn = get_option( Settings::OPT_CONNECTION, array() );
		$conn = is_array( $conn ) ? $conn : array();
		if ( ! empty( $conn['auth_failed'] ) === $failed ) {
			return;
		}
		$conn['auth_failed'] = $failed;
		update_option( Settings::OPT_CONNECTION, $conn, false );
	}
}
