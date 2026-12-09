<?php
/**
 * Activation, HPOS compatibility declaration, option storage.
 *
 * @package InvoHub_For_WooCommerce
 */

use InvoHub\WooCommerce\Log\LogTable;
use InvoHub\WooCommerce\Plugin;
use InvoHub\WooCommerce\Settings;

class ActivationTest extends IntegrationTestCase {

	public function test_plugin_is_loaded_with_woocommerce() {
		$this->assertTrue( class_exists( 'WooCommerce' ) );
		$this->assertTrue( defined( 'INVOHUB_WC_VERSION' ) );
		$this->assertSame( 10, has_action( 'plugins_loaded', array( Plugin::class, 'boot' ) ) );
	}

	public function test_declares_hpos_and_block_checkout_compatibility() {
		$basename = plugin_basename( INVOHUB_WC_FILE );
		foreach ( array( 'custom_order_tables', 'cart_checkout_blocks' ) as $feature ) {
			$info = \Automattic\WooCommerce\Utilities\FeaturesUtil::get_compatible_plugins_for_feature( $feature );
			$this->assertContains( $basename, $info['compatible'], "{$feature}: declared compatible" );
			$this->assertNotContains( $basename, $info['incompatible'], "{$feature}: not incompatible" );
		}
	}

	public function test_hpos_matches_the_requested_storage() {
		$this->assertSame( IHWC_TEST_HPOS, $this->hpos() );
	}

	public function test_activation_creates_log_table_defaults_and_prune_schedule() {
		global $wpdb;
		Plugin::activate();
		$table = LogTable::table();
		$this->assertSame( $table, $wpdb->get_var( $wpdb->prepare( 'SHOW TABLES LIKE %s', $table ) ) );
		$this->assertSame( LogTable::DB_VERSION, get_option( Settings::OPT_DB_VERSION ) );
		$this->assertNotFalse( wp_next_scheduled( Plugin::PRUNE_HOOK ) );
		$this->assertSame( 'completed', get_option( Settings::OPT_TRIGGER_STATUS ) );
		$this->assertSame( 'auto', get_option( Settings::OPT_MODE ) );
	}

	public function test_new_installs_start_in_test_mode() {
		delete_option( Settings::OPT_TEST_MODE );
		Plugin::activate();
		$this->assertTrue( Settings::test_mode() );
	}

	public function test_api_key_option_is_not_autoloaded() {
		wp_cache_delete( 'alloptions', 'options' );
		$this->assertArrayNotHasKey( Settings::OPT_API_KEY, wp_load_alloptions() );
		$this->assertSame( self::FAKE_KEY, get_option( Settings::OPT_API_KEY ) );
	}

	public function test_deactivation_stops_the_prune_job_but_keeps_data() {
		Plugin::activate();
		Plugin::deactivate();
		$this->assertFalse( wp_next_scheduled( Plugin::PRUNE_HOOK ) );
		$this->assertSame( self::FAKE_KEY, get_option( Settings::OPT_API_KEY ) );
		Plugin::activate();
	}
}
