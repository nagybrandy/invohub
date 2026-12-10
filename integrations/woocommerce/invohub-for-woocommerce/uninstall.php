<?php
/**
 * Uninstall: remove options, the log table and scheduled actions.
 * Order meta (_invohub_*) is intentionally kept.
 *
 * @package InvoHub_For_WooCommerce
 */

defined( 'WP_UNINSTALL_PLUGIN' ) || exit;

global $wpdb;

foreach ( array(
	'invohub_wc_api_key',
	'invohub_wc_base_url',
	'invohub_wc_trigger_status',
	'invohub_wc_mode',
	'invohub_wc_test_mode',
	'invohub_wc_customer_links',
	'invohub_wc_company_fields',
	'invohub_wc_connection',
	'invohub_wc_db_version',
) as $invohub_wc_option ) {
	delete_option( $invohub_wc_option );
}

$invohub_wc_table = $wpdb->prefix . 'invohub_log';
$wpdb->query( $wpdb->prepare( 'DROP TABLE IF EXISTS %i', $invohub_wc_table ) ); // phpcs:ignore WordPress.DB.DirectDatabaseQuery, WordPress.DB.DirectDatabaseQuery.SchemaChange

wp_clear_scheduled_hook( 'invohub_wc_prune_log' );
if ( function_exists( 'as_unschedule_all_actions' ) ) {
	as_unschedule_all_actions( 'invohub_send_order', array(), 'invohub' );
	as_unschedule_all_actions( 'invohub_notify_refund', array(), 'invohub' );
	as_unschedule_all_actions( 'invohub_poll_drafts', array(), 'invohub' );
}
