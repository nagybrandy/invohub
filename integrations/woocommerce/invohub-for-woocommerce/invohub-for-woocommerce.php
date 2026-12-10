<?php
/**
 * Plugin Name:       InvoHub for WooCommerce
 * Plugin URI:        https://invohub.hu
 * Description:       Sends WooCommerce orders to InvoHub, which issues NAV-compliant invoices. Orders that need a human look become drafts in InvoHub.
 * Version:           0.1.0
 * Requires at least: 6.5
 * Requires PHP:      7.4
 * Requires Plugins:  woocommerce
 * Author:            InvoHub
 * License:           GPL-2.0-or-later
 * License URI:       https://www.gnu.org/licenses/gpl-2.0.html
 * Text Domain:       invohub-for-woocommerce
 * Domain Path:       /languages
 * WC requires at least: 8.9
 *
 * @package InvoHub_For_WooCommerce
 */

defined( 'ABSPATH' ) || exit;

define( 'INVOHUB_WC_VERSION', '0.1.0' );
define( 'INVOHUB_WC_FILE', __FILE__ );
define( 'INVOHUB_WC_DIR', plugin_dir_path( __FILE__ ) );

require_once INVOHUB_WC_DIR . 'src/autoload.php';

// HPOS and block checkout compatibility.
add_action(
	'before_woocommerce_init',
	function () {
		if ( class_exists( \Automattic\WooCommerce\Utilities\FeaturesUtil::class ) ) {
			\Automattic\WooCommerce\Utilities\FeaturesUtil::declare_compatibility( 'custom_order_tables', INVOHUB_WC_FILE, true );
			\Automattic\WooCommerce\Utilities\FeaturesUtil::declare_compatibility( 'cart_checkout_blocks', INVOHUB_WC_FILE, true );
		}
	}
);

register_activation_hook(
	__FILE__,
	array( \InvoHub\WooCommerce\Plugin::class, 'activate' )
);

register_deactivation_hook(
	__FILE__,
	array( \InvoHub\WooCommerce\Plugin::class, 'deactivate' )
);

add_action( 'plugins_loaded', array( \InvoHub\WooCommerce\Plugin::class, 'boot' ) );
