<?php
/**
 * Hourly recurring check of orders still "draft" at InvoHub, to learn when the
 * merchant issued or discarded them. Batches of 20, orders younger than 30 days.
 *
 * @package InvoHub_For_WooCommerce
 */

namespace InvoHub\WooCommerce\Sync;

defined( 'ABSPATH' ) || exit;

use InvoHub\WooCommerce\Api\Client;
use InvoHub\WooCommerce\Log\Logger;
use InvoHub\WooCommerce\Settings;

class DraftPoller {

	const HOOK = 'invohub_poll_drafts';

	/**
	 * Hooks and the recurring schedule.
	 */
	public function register() {
		add_action( self::HOOK, array( $this, 'run' ) );
		add_action( 'action_scheduler_init', array( $this, 'schedule' ) );
	}

	/**
	 * Ensure one recurring action exists.
	 */
	public function schedule() {
		if ( function_exists( 'as_has_scheduled_action' ) && function_exists( 'as_schedule_recurring_action' )
			&& ! as_has_scheduled_action( self::HOOK, array(), Dispatcher::GROUP ) ) {
			as_schedule_recurring_action( time() + 300, HOUR_IN_SECONDS, self::HOOK, array(), Dispatcher::GROUP );
		}
	}

	/**
	 * Poll one batch.
	 */
	public function run() {
		if ( '' === Settings::api_key() ) {
			return;
		}
		$orders = wc_get_orders(
			array(
				'limit'        => 100,
				'orderby'      => 'date',
				'order'        => 'DESC',
				'return'       => 'objects',
				'date_created' => '>' . ( time() - DraftSelection::MAX_AGE_DAYS * DAY_IN_SECONDS ),
				'meta_key'     => '_invohub_state', // phpcs:ignore WordPress.DB.SlowDBQuery.slow_db_query_meta_key
				'meta_value'   => 'draft', // phpcs:ignore WordPress.DB.SlowDBQuery.slow_db_query_meta_value
			)
		);

		$rows = array();
		$by   = array();
		foreach ( $orders as $order ) {
			$created = $order->get_date_created();
			$rows[]  = array(
				'id'      => $order->get_id(),
				'state'   => (string) $order->get_meta( '_invohub_state' ),
				'created' => $created ? $created->getTimestamp() : 0,
			);
			$by[ $order->get_id() ] = $order;
		}

		$client = new Client();
		foreach ( DraftSelection::pick( $rows, time() ) as $id ) {
			$result = $client->get_order( (string) $id );
			Logger::log( $id, 'poll', $result->ok ? 'ok' : 'failed', $result->status, $result->code, 0 );
			if ( ! $result->ok ) {
				continue;
			}
			$mapped = DraftOutcome::from_data( $result->data );
			if ( null === $mapped ) {
				continue;
			}
			$order = $by[ $id ];
			$order->update_meta_data( '_invohub_state', $mapped['state'] );
			$order->update_meta_data( '_invohub_invoice_number', $mapped['number'] );
			$order->update_meta_data( '_invohub_reasons', $mapped['reasons'] );
			$order->add_order_note(
				'finalized' === $mapped['state']
					/* translators: %s: invoice number */
					? sprintf( __( 'InvoHub: invoice issued - %s', 'invohub-for-woocommerce' ), $mapped['number'] )
					: __( 'InvoHub: the draft was discarded', 'invohub-for-woocommerce' )
			);
			$order->save();
		}
	}
}
