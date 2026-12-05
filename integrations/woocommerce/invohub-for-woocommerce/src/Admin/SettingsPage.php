<?php
/**
 * WooCommerce > InvoHub settings page (tabs: Settings, Log).
 * Every handler re-checks capability; menu visibility is not authorization.
 *
 * @package InvoHub_For_WooCommerce
 */

namespace InvoHub\WooCommerce\Admin;

use InvoHub\WooCommerce\Api\Client;
use InvoHub\WooCommerce\Log\Logger;
use InvoHub\WooCommerce\Log\LogTable;
use InvoHub\WooCommerce\Settings;

class SettingsPage {

	const SLUG   = 'invohub-for-woocommerce';
	const GROUP  = 'invohub_wc';
	const ACTION = 'invohub_wc_ping';

	/**
	 * Hook the page, settings and the ping action.
	 */
	public function register() {
		add_action( 'admin_menu', array( $this, 'add_menu' ) );
		add_action( 'admin_init', array( $this, 'register_settings' ) );
		add_action( 'admin_post_' . self::ACTION, array( $this, 'handle_ping' ) );
	}

	/**
	 * Submenu under WooCommerce.
	 */
	public function add_menu() {
		add_submenu_page(
			'woocommerce',
			__( 'InvoHub invoicing', 'invohub-for-woocommerce' ),
			__( 'InvoHub invoicing', 'invohub-for-woocommerce' ),
			'manage_woocommerce',
			self::SLUG,
			array( $this, 'render' )
		);
	}

	/**
	 * Settings API registration, one sanitizer per option.
	 */
	public function register_settings() {
		$text = array( 'type' => 'string', 'show_in_rest' => false );
		register_setting( self::GROUP, Settings::OPT_API_KEY, $text + array( 'sanitize_callback' => array( $this, 'sanitize_key_option' ) ) );
		register_setting( self::GROUP, Settings::OPT_BASE_URL, $text + array( 'sanitize_callback' => array( Settings::class, 'validate_base_url' ), 'default' => Settings::DEFAULT_BASE_URL ) );
		register_setting( self::GROUP, Settings::OPT_TRIGGER_STATUS, $text + array( 'sanitize_callback' => array( Settings::class, 'sanitize_trigger_status' ), 'default' => 'completed' ) );
		register_setting( self::GROUP, Settings::OPT_MODE, $text + array( 'sanitize_callback' => array( Settings::class, 'sanitize_mode' ), 'default' => 'auto' ) );
		foreach ( array( Settings::OPT_TEST_MODE, Settings::OPT_CUSTOMER_LINKS, Settings::OPT_COMPANY_FIELDS ) as $name ) {
			register_setting( self::GROUP, $name, array( 'type' => 'boolean', 'show_in_rest' => false, 'sanitize_callback' => array( Settings::class, 'sanitize_bool' ) ) );
		}
	}

	/**
	 * API key sanitizer: keeps the stored value on empty, masked or malformed input.
	 *
	 * @param mixed $input Submitted value.
	 * @return string
	 */
	public function sanitize_key_option( $input ) {
		$old = (string) get_option( Settings::OPT_API_KEY, '' );
		if ( false === get_option( Settings::OPT_API_KEY, false ) ) {
			add_option( Settings::OPT_API_KEY, '', '', false ); // Autoload off.
		}
		$raw = is_string( $input ) ? sanitize_text_field( wp_unslash( $input ) ) : '';
		$new = Settings::sanitize_api_key( $raw, $old );
		if ( $new === $old && '' !== $raw && false === strpos( $raw, "\u{2022}" ) ) {
			add_settings_error( Settings::OPT_API_KEY, 'invohub_bad_key', __( 'That does not look like an InvoHub API key. The previous key was kept.', 'invohub-for-woocommerce' ) );
		}
		return $new;
	}

	/**
	 * Render the page.
	 */
	public function render() {
		if ( ! current_user_can( 'manage_woocommerce' ) ) {
			wp_die( esc_html__( 'You do not have permission to access this page.', 'invohub-for-woocommerce' ), '', array( 'response' => 403 ) );
		}
		$tab = isset( $_GET['tab'] ) && 'log' === sanitize_key( wp_unslash( $_GET['tab'] ) ) ? 'log' : 'settings'; // phpcs:ignore WordPress.Security.NonceVerification
		$base = admin_url( 'admin.php?page=' . self::SLUG );

		echo '<div class="wrap"><h1>' . esc_html__( 'InvoHub invoicing', 'invohub-for-woocommerce' ) . '</h1>';
		echo '<nav class="nav-tab-wrapper">';
		printf( '<a class="nav-tab %s" href="%s">%s</a>', 'settings' === $tab ? 'nav-tab-active' : '', esc_url( $base ), esc_html__( 'Settings', 'invohub-for-woocommerce' ) );
		printf( '<a class="nav-tab %s" href="%s">%s</a>', 'log' === $tab ? 'nav-tab-active' : '', esc_url( add_query_arg( 'tab', 'log', $base ) ), esc_html__( 'Log', 'invohub-for-woocommerce' ) );
		echo '</nav>';

		$this->render_ping_notice();
		if ( 'log' === $tab ) {
			$this->render_log();
		} else {
			$this->render_settings();
		}
		echo '</div>';
	}

	/**
	 * Result banner after "Test connection".
	 */
	private function render_ping_notice() {
		if ( ! isset( $_GET['invohub_ping'] ) ) { // phpcs:ignore WordPress.Security.NonceVerification
			return;
		}
		$res = sanitize_key( wp_unslash( $_GET['invohub_ping'] ) ); // phpcs:ignore WordPress.Security.NonceVerification
		if ( 'ok' === $res ) {
			echo '<div class="notice notice-success"><p>' . esc_html__( 'Connection works.', 'invohub-for-woocommerce' ) . '</p></div>';
		} elseif ( 'auth' === $res ) {
			echo '<div class="notice notice-error"><p>' . esc_html__( 'Invalid API key or disabled connection.', 'invohub-for-woocommerce' ) . '</p></div>';
		} else {
			echo '<div class="notice notice-error"><p>' . esc_html__( 'Could not reach InvoHub. Try again later.', 'invohub-for-woocommerce' ) . '</p></div>';
		}
	}

	/**
	 * Settings tab.
	 */
	private function render_settings() {
		$key       = Settings::api_key();
		$const     = Settings::api_key_is_constant();
		$trigger   = Settings::sanitize_trigger_status( Settings::get( Settings::OPT_TRIGGER_STATUS ) );
		$mode      = Settings::sanitize_mode( Settings::get( Settings::OPT_MODE ) );
		$test_mode = Settings::test_mode();

		if ( $test_mode ) {
			echo '<div class="notice notice-warning inline"><p>' . esc_html__( 'Test mode is on: orders are only checked (dry run), no invoice is created and no invoice number is used.', 'invohub-for-woocommerce' ) . '</p></div>';
		}

		echo '<form method="post" action="options.php">';
		settings_fields( self::GROUP );
		echo '<table class="form-table" role="presentation">';

		// API key: password field, never echoed back (masked placeholder only).
		echo '<tr><th scope="row"><label for="invohub_api_key">' . esc_html__( 'API key', 'invohub-for-woocommerce' ) . '</label></th><td>';
		printf(
			'<input type="password" id="invohub_api_key" name="%1$s" value="" autocomplete="off" class="regular-text" placeholder="%2$s" %3$s />',
			esc_attr( Settings::OPT_API_KEY ),
			esc_attr( Settings::mask_key( $key ) ),
			$const ? 'disabled' : ''
		);
		echo '<p class="description">' . esc_html(
			$const
				? __( 'The key is defined by INVOHUB_API_KEY in wp-config.php.', 'invohub-for-woocommerce' )
				: __( 'Paste the key created in InvoHub. Leave empty to keep the saved key.', 'invohub-for-woocommerce' )
		) . '</p></td></tr>';

		echo '<tr><th scope="row"><label for="invohub_base_url">' . esc_html__( 'InvoHub address', 'invohub-for-woocommerce' ) . '</label></th><td>';
		printf(
			'<input type="url" id="invohub_base_url" name="%1$s" value="%2$s" class="regular-text" />',
			esc_attr( Settings::OPT_BASE_URL ),
			esc_attr( Settings::base_url() )
		);
		echo '<p class="description">' . esc_html__( 'Change only for a staging or local InvoHub. Must be https.', 'invohub-for-woocommerce' ) . '</p></td></tr>';

		echo '<tr><th scope="row"><label for="invohub_trigger">' . esc_html__( 'Create the invoice when the order is', 'invohub-for-woocommerce' ) . '</label></th><td>';
		printf( '<select id="invohub_trigger" name="%s">', esc_attr( Settings::OPT_TRIGGER_STATUS ) );
		printf( '<option value="processing" %s>%s</option>', selected( $trigger, 'processing', false ), esc_html__( 'Processing', 'invohub-for-woocommerce' ) );
		printf( '<option value="completed" %s>%s</option>', selected( $trigger, 'completed', false ), esc_html__( 'Completed', 'invohub-for-woocommerce' ) );
		echo '</select></td></tr>';

		echo '<tr><th scope="row"><label for="invohub_mode">' . esc_html__( 'Sending', 'invohub-for-woocommerce' ) . '</label></th><td>';
		printf( '<select id="invohub_mode" name="%s">', esc_attr( Settings::OPT_MODE ) );
		printf( '<option value="auto" %s>%s</option>', selected( $mode, 'auto', false ), esc_html__( 'Automatic', 'invohub-for-woocommerce' ) );
		printf( '<option value="manual" %s>%s</option>', selected( $mode, 'manual', false ), esc_html__( 'Manual (button on the order)', 'invohub-for-woocommerce' ) );
		echo '</select></td></tr>';

		$this->checkbox_row( Settings::OPT_TEST_MODE, __( 'Test mode', 'invohub-for-woocommerce' ), __( 'Dry run only: nothing is invoiced.', 'invohub-for-woocommerce' ), $test_mode );
		$this->checkbox_row( Settings::OPT_CUSTOMER_LINKS, __( 'Invoice links for customers', 'invohub-for-woocommerce' ), __( 'Not active yet in this version.', 'invohub-for-woocommerce' ), Settings::sanitize_bool( Settings::get( Settings::OPT_CUSTOMER_LINKS ) ) );
		$this->checkbox_row( Settings::OPT_COMPANY_FIELDS, __( 'Company fields at checkout', 'invohub-for-woocommerce' ), __( 'Not active yet in this version.', 'invohub-for-woocommerce' ), Settings::sanitize_bool( Settings::get( Settings::OPT_COMPANY_FIELDS ) ) );

		echo '</table>';
		submit_button();
		echo '</form>';

		// Test connection: separate nonce-protected admin-post form.
		echo '<h2>' . esc_html__( 'Connection', 'invohub-for-woocommerce' ) . '</h2>';
		echo '<form method="post" action="' . esc_url( admin_url( 'admin-post.php' ) ) . '">';
		echo '<input type="hidden" name="action" value="' . esc_attr( self::ACTION ) . '" />';
		wp_nonce_field( self::ACTION );
		submit_button( __( 'Test connection', 'invohub-for-woocommerce' ), 'secondary', 'submit', false );
		echo '</form>';

		$this->render_status_rows();
	}

	/**
	 * One checkbox row.
	 *
	 * @param string $name    Option name.
	 * @param string $label   Label.
	 * @param string $help    Help text.
	 * @param bool   $checked Checked.
	 */
	private function checkbox_row( $name, $label, $help, $checked ) {
		echo '<tr><th scope="row">' . esc_html( $label ) . '</th><td><label>';
		// Unchecked boxes post nothing, so post an explicit 0 first.
		printf( '<input type="hidden" name="%s" value="0" />', esc_attr( $name ) );
		printf( '<input type="checkbox" name="%s" value="1" %s /> %s', esc_attr( $name ), checked( $checked, true, false ), esc_html( $help ) );
		echo '</label></td></tr>';
	}

	/**
	 * Read-only status: Action Scheduler present, HPOS on/off.
	 */
	private function render_status_rows() {
		$hpos = class_exists( \Automattic\WooCommerce\Utilities\OrderUtil::class ) && \Automattic\WooCommerce\Utilities\OrderUtil::custom_orders_table_usage_is_enabled();
		echo '<h2>' . esc_html__( 'Background sending', 'invohub-for-woocommerce' ) . '</h2><table class="form-table" role="presentation">';
		printf(
			'<tr><th scope="row">%s</th><td>%s</td></tr>',
			esc_html__( 'Action Scheduler', 'invohub-for-woocommerce' ),
			esc_html( function_exists( 'as_enqueue_async_action' ) ? __( 'Available', 'invohub-for-woocommerce' ) : __( 'Missing', 'invohub-for-woocommerce' ) )
		);
		if ( function_exists( 'as_get_scheduled_actions' ) ) {
			foreach ( array(
				'pending' => __( 'Pending', 'invohub-for-woocommerce' ),
				'failed'  => __( 'Failed', 'invohub-for-woocommerce' ),
			) as $status => $label ) {
				$ids = as_get_scheduled_actions(
					array(
						'group'    => 'invohub',
						'status'   => $status,
						'per_page' => 100,
					),
					'ids'
				);
				printf( '<tr><th scope="row">%s</th><td>%d</td></tr>', esc_html( $label ), count( $ids ) );
			}
		}
		printf(
			'<tr><th scope="row">%s</th><td>%s</td></tr>',
			esc_html__( 'High-performance order storage', 'invohub-for-woocommerce' ),
			esc_html( $hpos ? __( 'On', 'invohub-for-woocommerce' ) : __( 'Off', 'invohub-for-woocommerce' ) )
		);
		echo '</table>';
	}

	/**
	 * Log tab.
	 */
	private function render_log() {
		$rows = LogTable::recent( 100 );
		if ( ! $rows ) {
			echo '<p>' . esc_html__( 'Nothing logged yet.', 'invohub-for-woocommerce' ) . '</p>';
			return;
		}
		echo '<table class="widefat striped"><thead><tr>';
		foreach ( array( __( 'Time (UTC)', 'invohub-for-woocommerce' ), __( 'Order', 'invohub-for-woocommerce' ), __( 'Event', 'invohub-for-woocommerce' ), __( 'Result', 'invohub-for-woocommerce' ), __( 'HTTP', 'invohub-for-woocommerce' ), __( 'Code', 'invohub-for-woocommerce' ), __( 'Attempt', 'invohub-for-woocommerce' ) ) as $h ) {
			echo '<th>' . esc_html( $h ) . '</th>';
		}
		echo '</tr></thead><tbody>';
		foreach ( $rows as $row ) {
			echo '<tr>';
			foreach ( array( 'created_at', 'order_id', 'event', 'result', 'http_status', 'code', 'attempt' ) as $col ) {
				echo '<td>' . esc_html( (string) $row[ $col ] ) . '</td>';
			}
			echo '</tr>';
		}
		echo '</tbody></table>';
	}

	/**
	 * "Test connection" handler: capability, nonce, then POST /ping.
	 */
	public function handle_ping() {
		if ( ! current_user_can( 'manage_woocommerce' ) ) {
			wp_die( esc_html__( 'You do not have permission to do this.', 'invohub-for-woocommerce' ), '', array( 'response' => 403 ) );
		}
		check_admin_referer( self::ACTION );

		$result = ( new Client() )->ping();
		Logger::log( 0, 'ping', $result->ok ? 'ok' : 'failed', $result->status, $result->code, 0 );

		$conn                = get_option( Settings::OPT_CONNECTION, array() );
		$conn                = is_array( $conn ) ? $conn : array();
		$conn['auth_failed'] = $result->is_auth_failure();
		$conn['checked_at']  = time();
		update_option( Settings::OPT_CONNECTION, $conn, false );

		$flag = $result->ok ? 'ok' : ( $result->is_auth_failure() ? 'auth' : 'fail' );
		wp_safe_redirect( add_query_arg( 'invohub_ping', $flag, admin_url( 'admin.php?page=' . self::SLUG ) ) );
		exit;
	}
}
