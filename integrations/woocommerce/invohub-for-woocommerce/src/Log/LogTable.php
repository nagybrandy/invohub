<?php
/**
 * Custom log table. All access goes through $wpdb->insert / prepare.
 *
 * @package InvoHub_For_WooCommerce
 */

namespace InvoHub\WooCommerce\Log;

defined( 'ABSPATH' ) || exit;

use InvoHub\WooCommerce\Settings;

class LogTable {

	const DB_VERSION = '2';
	const KEEP_DAYS  = 30;

	/**
	 * Table name.
	 *
	 * @return string
	 */
	public static function table() {
		global $wpdb;
		return $wpdb->prefix . 'invohub_log';
	}

	/**
	 * Create or upgrade the table with dbDelta.
	 */
	public static function install() {
		global $wpdb;
		require_once ABSPATH . 'wp-admin/includes/upgrade.php';
		$table   = self::table();
		$charset = $wpdb->get_charset_collate();
		dbDelta(
			"CREATE TABLE {$table} (
			id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
			created_at datetime NOT NULL,
			order_id bigint(20) unsigned NOT NULL DEFAULT 0,
			event varchar(32) NOT NULL DEFAULT '',
			result varchar(32) NOT NULL DEFAULT '',
			http_status smallint(5) unsigned NOT NULL DEFAULT 0,
			code varchar(64) NOT NULL DEFAULT '',
			attempt smallint(5) unsigned NOT NULL DEFAULT 0,
			PRIMARY KEY  (id),
			KEY order_id (order_id),
			KEY created_at (created_at)
		) {$charset};"
		);
		// v2: the base URL is constant-only; drop the old editable option.
		delete_option( Settings::OPT_LEGACY_BASE_URL );
		update_option( Settings::OPT_DB_VERSION, self::DB_VERSION );
	}

	/**
	 * Run install again when the stored schema version is older.
	 */
	public static function maybe_upgrade() {
		if ( get_option( Settings::OPT_DB_VERSION ) !== self::DB_VERSION ) {
			self::install();
		}
	}

	/**
	 * Insert one row.
	 *
	 * @param array $row order_id, event, result, http_status, code, attempt.
	 */
	public static function insert( array $row ) {
		global $wpdb;
		$wpdb->insert( // phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery
			self::table(),
			array(
				'created_at'  => gmdate( 'Y-m-d H:i:s' ),
				'order_id'    => absint( $row['order_id'] ),
				'event'       => substr( sanitize_key( $row['event'] ), 0, 32 ),
				'result'      => substr( sanitize_key( $row['result'] ), 0, 32 ),
				'http_status' => absint( $row['http_status'] ),
				'code'        => substr( preg_replace( '/[^A-Za-z0-9_.,-]/', '', (string) $row['code'] ), 0, 64 ),
				'attempt'     => absint( $row['attempt'] ),
			),
			array( '%s', '%d', '%s', '%s', '%d', '%s', '%d' )
		);
	}

	/**
	 * Latest rows, newest first.
	 *
	 * @param int $limit Row limit.
	 * @return array
	 */
	public static function recent( $limit = 100 ) {
		global $wpdb;
		$table = self::table();
		return (array) $wpdb->get_results( // phpcs:ignore WordPress.DB.DirectDatabaseQuery
			$wpdb->prepare( "SELECT * FROM {$table} ORDER BY id DESC LIMIT %d", absint( $limit ) ), // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
			ARRAY_A
		);
	}

	/**
	 * Delete rows older than KEEP_DAYS (daily action).
	 */
	public static function prune() {
		global $wpdb;
		$table  = self::table();
		$cutoff = gmdate( 'Y-m-d H:i:s', time() - self::KEEP_DAYS * DAY_IN_SECONDS );
		$wpdb->query( $wpdb->prepare( "DELETE FROM {$table} WHERE created_at < %s", $cutoff ) ); // phpcs:ignore WordPress.DB
	}
}
