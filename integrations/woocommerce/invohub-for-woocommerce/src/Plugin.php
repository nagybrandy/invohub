<?php
/**
 * Wires hooks; bails with an admin notice when WooCommerce is missing.
 *
 * @package InvoHub_For_WooCommerce
 */

namespace InvoHub\WooCommerce;

defined( 'ABSPATH' ) || exit;

use InvoHub\WooCommerce\Admin\OrderMetaBox;
use InvoHub\WooCommerce\Admin\SettingsPage;
use InvoHub\WooCommerce\Checkout\CompanyFields;
use InvoHub\WooCommerce\Checkout\TaxLookupAjax;
use InvoHub\WooCommerce\Customer\InvoiceLinks;
use InvoHub\WooCommerce\Log\LogTable;
use InvoHub\WooCommerce\Sync\Dispatcher;
use InvoHub\WooCommerce\Sync\DraftPoller;
use InvoHub\WooCommerce\Sync\RefundNotifier;
use InvoHub\WooCommerce\Sync\SendOrderJob;

class Plugin {

	const PRUNE_HOOK = 'invohub_wc_prune_log';

	/**
	 * Activation: log table, key option with autoload off, daily prune.
	 */
	public static function activate() {
		LogTable::install();
		add_option( Settings::OPT_API_KEY, '', '', false );
		foreach ( Settings::defaults() as $name => $value ) {
			if ( Settings::OPT_API_KEY !== $name ) {
				add_option( $name, $value );
			}
		}
		if ( ! wp_next_scheduled( self::PRUNE_HOOK ) ) {
			wp_schedule_event( time() + HOUR_IN_SECONDS, 'daily', self::PRUNE_HOOK );
		}
	}

	/**
	 * Deactivation: stop the prune job (data is kept; uninstall.php removes it).
	 */
	public static function deactivate() {
		wp_clear_scheduled_hook( self::PRUNE_HOOK );
	}

	/**
	 * Bootstrap on plugins_loaded.
	 */
	public static function boot() {
		load_plugin_textdomain( 'invohub-for-woocommerce', false, dirname( plugin_basename( INVOHUB_WC_FILE ) ) . '/languages' );

		if ( ! class_exists( 'WooCommerce' ) ) {
			add_action( 'admin_notices', array( __CLASS__, 'missing_woocommerce_notice' ) );
			return;
		}

		LogTable::maybe_upgrade();
		add_action( self::PRUNE_HOOK, array( LogTable::class, 'prune' ) );

		( new SettingsPage() )->register();
		( new OrderMetaBox() )->register();
		( new Dispatcher() )->register();
		( new SendOrderJob() )->register();
		( new CompanyFields() )->register();
		( new TaxLookupAjax() )->register();
		( new InvoiceLinks() )->register();
		( new RefundNotifier() )->register();
		( new DraftPoller() )->register();

		add_action( 'admin_notices', array( __CLASS__, 'connection_notice' ) );
	}

	/**
	 * Notice when WooCommerce is not active.
	 */
	public static function missing_woocommerce_notice() {
		if ( ! current_user_can( 'activate_plugins' ) ) {
			return;
		}
		echo '<div class="notice notice-error"><p>' . esc_html__( 'InvoHub for WooCommerce requires WooCommerce to be installed and active.', 'invohub-for-woocommerce' ) . '</p></div>';
	}

	/**
	 * Persistent notice after a rejected key (401/403) or a failed order.
	 */
	public static function connection_notice() {
		if ( ! current_user_can( 'manage_woocommerce' ) ) {
			return;
		}
		$conn = get_option( Settings::OPT_CONNECTION, array() );
		if ( ! is_array( $conn ) || empty( $conn['auth_failed'] ) ) {
			return;
		}
		$url = admin_url( 'admin.php?page=' . SettingsPage::SLUG );
		printf(
			'<div class="notice notice-error"><p>%s <a href="%s">%s</a></p></div>',
			esc_html__( 'InvoHub: invalid API key or disabled connection. Orders are not being sent.', 'invohub-for-woocommerce' ),
			esc_url( $url ),
			esc_html__( 'Open settings', 'invohub-for-woocommerce' )
		);
	}
}
