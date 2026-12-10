<?php
/**
 * PHPUnit bootstrap for the integration suite. Runs inside wp-env's tests-cli container:
 *
 *   npm run test:int           (HPOS on, the default)
 *   npm run test:int:legacy    (INVOHUB_TEST_HPOS=0, legacy post storage)
 *
 * Needs the WordPress test library (WP_TESTS_DIR, provided by wp-env) and WooCommerce
 * in wp-content/plugins. HTTP is always intercepted by tests (pre_http_request).
 *
 * @package InvoHub_For_WooCommerce
 */

$ihwc_plugin_dir = dirname( __DIR__, 2 );

$ihwc_tests_dir = getenv( 'WP_TESTS_DIR' );
if ( ! $ihwc_tests_dir ) {
	$ihwc_tests_dir = is_dir( '/wordpress-phpunit' ) ? '/wordpress-phpunit' : $ihwc_plugin_dir . '/vendor/wp-phpunit/wp-phpunit';
}
if ( ! file_exists( $ihwc_tests_dir . '/includes/functions.php' ) ) {
	fwrite( STDERR, "WordPress test library not found at {$ihwc_tests_dir}. Run through wp-env (npm run test:int).\n" ); // phpcs:ignore WordPress.WP.AlternativeFunctions
	exit( 1 );
}

if ( ! defined( 'WP_TESTS_PHPUNIT_POLYFILLS_PATH' ) ) {
	define( 'WP_TESTS_PHPUNIT_POLYFILLS_PATH', $ihwc_plugin_dir . '/vendor/yoast/phpunit-polyfills' );
}

require_once $ihwc_tests_dir . '/includes/functions.php';

$ihwc_hpos = '0' !== (string) getenv( 'INVOHUB_TEST_HPOS' );
define( 'IHWC_TEST_HPOS', $ihwc_hpos );

// Order storage is decided before WooCommerce reads the options.
tests_add_filter(
	'pre_option_woocommerce_custom_orders_table_enabled',
	function () use ( $ihwc_hpos ) {
		return $ihwc_hpos ? 'yes' : 'no';
	}
);
tests_add_filter(
	'pre_option_woocommerce_custom_orders_table_data_sync_enabled',
	function () {
		return 'no';
	}
);

tests_add_filter(
	'muplugins_loaded',
	function () {
		// Older wp-env mounts WooCommerce as woocommerce/, newer as woocommerce.latest-stable/.
		$wc = WP_PLUGIN_DIR . '/woocommerce/woocommerce.php';
		if ( ! file_exists( $wc ) ) {
			$wc = WP_PLUGIN_DIR . '/woocommerce.latest-stable/woocommerce.php';
		}
		if ( ! file_exists( $wc ) ) {
			fwrite( STDERR, "WooCommerce is not installed in wp-content/plugins (wp-env installs it).\n" ); // phpcs:ignore WordPress.WP.AlternativeFunctions
			exit( 1 );
		}
		require $wc;
		require WP_PLUGIN_DIR . '/invohub-for-woocommerce/invohub-for-woocommerce.php';
	}
);

// WooCommerce tables, roles (manage_woocommerce / edit_shop_orders) and Action Scheduler tables.
tests_add_filter(
	'setup_theme',
	function () {
		\WC_Install::install();
		$GLOBALS['wp_roles'] = new \WP_Roles(); // phpcs:ignore WordPress.WP.GlobalVariablesOverride
		( new \ActionScheduler_StoreSchema() )->register_tables( true );
		( new \ActionScheduler_LoggerSchema() )->register_tables( true );
		if ( IHWC_TEST_HPOS ) {
			wc_get_container()->get( \Automattic\WooCommerce\Internal\DataStores\Orders\DataSynchronizer::class )->create_database_tables();
		}
		// What a real activation does: log table, options (key autoload off), prune schedule.
		\InvoHub\WooCommerce\Plugin::activate();
	}
);

require $ihwc_tests_dir . '/includes/bootstrap.php';
require __DIR__ . '/IntegrationTestCase.php';
require __DIR__ . '/StubInvoHub.php';
