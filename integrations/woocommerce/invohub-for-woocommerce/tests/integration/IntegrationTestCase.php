<?php
/**
 * Shared helpers for the integration tests.
 *
 * @package InvoHub_For_WooCommerce
 */

use InvoHub\WooCommerce\Settings;

abstract class IntegrationTestCase extends WP_UnitTestCase {

	/** Fake key in the real format. Never a real credential. */
	const FAKE_KEY = 'ih_pk_0123456789abcdef0123456789abcdef:ih_sk_0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

	/** @var StubInvoHub */
	protected $stub;

	public function set_up() {
		parent::set_up();
		$this->stub = new StubInvoHub();
		$this->stub->install();
		update_option( Settings::OPT_API_KEY, self::FAKE_KEY, false );
		update_option( Settings::OPT_TRIGGER_STATUS, 'completed' );
		update_option( Settings::OPT_MODE, 'auto' );
		update_option( Settings::OPT_TEST_MODE, '0' );
		wp_set_current_user( 0 );
		$_GET  = array();
		$_POST = array();
	}

	public function tear_down() {
		$this->stub->uninstall();
		$this->assertSame( array(), $this->stub->unexpected, 'The plugin contacted a host other than the configured InvoHub base URL.' );
		$_GET  = array();
		$_POST = array();
		parent::tear_down();
	}

	/**
	 * Whether this run uses High-Performance Order Storage.
	 *
	 * @return bool
	 */
	protected function hpos() {
		return \Automattic\WooCommerce\Utilities\OrderUtil::custom_orders_table_usage_is_enabled();
	}

	/**
	 * Pending Action Scheduler actions for a hook in the invohub group.
	 *
	 * @param string $hook Hook name.
	 * @return array[] Argument lists.
	 */
	protected function pending_actions( $hook ) {
		$actions = as_get_scheduled_actions(
			array(
				'hook'     => $hook,
				'group'    => 'invohub',
				'status'   => \ActionScheduler_Store::STATUS_PENDING,
				'per_page' => -1,
			)
		);
		$out     = array();
		foreach ( $actions as $action ) {
			$out[] = $action->get_args();
		}
		return $out;
	}

	/**
	 * A pending order with one product line (2 x 10.00 net, 27% VAT is not configured: no tax rows).
	 *
	 * @param int $customer_id Customer user id (0 for a guest order).
	 * @return WC_Order
	 */
	protected function make_order( $customer_id = 0 ) {
		$product = new WC_Product_Simple();
		$product->set_name( 'Integration test product' );
		$product->set_regular_price( '10' );
		$product->save();

		$order = wc_create_order( array( 'customer_id' => $customer_id ) );
		$order->add_product( $product, 2 );
		$order->set_billing_first_name( 'Test' );
		$order->set_billing_last_name( 'Buyer' );
		$order->set_billing_email( 'buyer@example.test' );
		$order->set_billing_country( 'HU' );
		$order->set_billing_postcode( '1051' );
		$order->set_billing_city( 'Budapest' );
		$order->set_billing_address_1( 'Teszt utca 1.' );
		$order->set_payment_method( 'bacs' );
		$order->calculate_totals();
		$order->save();
		return $order;
	}

	/**
	 * Reload an order from storage (so assertions see what was persisted).
	 *
	 * @param int $id Order id.
	 * @return WC_Order
	 */
	protected function reload( $id ) {
		wp_cache_flush();
		return wc_get_order( $id );
	}

	/**
	 * Standard success answer for POST /orders.
	 *
	 * @param string $outcome finalized|draft|dryRun.
	 */
	protected function stub_orders_ok( $outcome = 'finalized' ) {
		$this->stub->on(
			'POST',
			'/api/v1/webshop/orders',
			200,
			array(
				'outcome' => $outcome,
				'invoice' => array( 'number' => 'INV-2026-0001' ),
				'reasons' => 'draft' === $outcome ? array( array( 'code' => 'invalidTaxNumber' ) ) : array(),
			)
		);
	}
}
