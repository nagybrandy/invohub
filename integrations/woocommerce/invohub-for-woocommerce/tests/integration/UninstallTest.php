<?php
/**
 * uninstall.php: options, log table and scheduled actions go; order meta stays.
 *
 * DROP TABLE is DDL, so the test-suite's temporary-table query filters are
 * lifted for this test and the real state is restored in tear_down.
 *
 * @package InvoHub_For_WooCommerce
 */

use InvoHub\WooCommerce\Log\LogTable;
use InvoHub\WooCommerce\Plugin;
use InvoHub\WooCommerce\Settings;
use InvoHub\WooCommerce\Sync\Dispatcher;

class UninstallTest extends IntegrationTestCase {

	public function set_up() {
		parent::set_up();
		remove_filter( 'query', array( $this, '_create_temporary_tables' ) );
		remove_filter( 'query', array( $this, '_drop_temporary_tables' ) );
	}

	public function tear_down() {
		// Put the plugin back the way activation leaves it.
		Plugin::activate();
		parent::tear_down();
	}

	public function test_uninstall_removes_options_table_and_actions_but_keeps_order_meta() {
		global $wpdb;

		// State a used shop would have.
		Plugin::activate();
		update_option( Settings::OPT_CONNECTION, array( 'auth_failed' => true ), false );
		$order = $this->make_order();
		$order->update_status( 'completed' ); // Enqueues a send and writes _invohub_* meta.
		$order->update_meta_data( '_invohub_invoice_number', 'INV-2026-0007' );
		$order->save();
		\InvoHub\WooCommerce\Log\Logger::log( $order->get_id(), 'send', 'ok', 200, 'finalized', 1 );
		$table = LogTable::table();
		$this->assertSame( $table, $wpdb->get_var( $wpdb->prepare( 'SHOW TABLES LIKE %s', $table ) ) );
		$this->assertNotSame( array(), $this->pending_actions( Dispatcher::HOOK ) );
		$this->assertNotFalse( wp_next_scheduled( Plugin::PRUNE_HOOK ) );

		if ( ! defined( 'WP_UNINSTALL_PLUGIN' ) ) {
			define( 'WP_UNINSTALL_PLUGIN', 'invohub-for-woocommerce/invohub-for-woocommerce.php' );
		}
		include INVOHUB_WC_DIR . 'uninstall.php';

		foreach ( Settings::option_names() as $name ) {
			$this->assertFalse( get_option( $name ), "option {$name} removed" );
		}
		$this->assertNull( $wpdb->get_var( $wpdb->prepare( 'SHOW TABLES LIKE %s', $table ) ), 'log table dropped' );
		$this->assertFalse( wp_next_scheduled( Plugin::PRUNE_HOOK ) );
		$this->assertSame( array(), $this->pending_actions( Dispatcher::HOOK ), 'scheduled sends removed' );

		$fresh = $this->reload( $order->get_id() );
		$this->assertSame( 'INV-2026-0007', $fresh->get_meta( '_invohub_invoice_number' ), 'order meta is kept' );
	}
}
