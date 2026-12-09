<?php
/**
 * Settings page: saving through the Settings API, masking, capabilities, nonce.
 *
 * @package InvoHub_For_WooCommerce
 */

use InvoHub\WooCommerce\Admin\SettingsPage;
use InvoHub\WooCommerce\Settings;

class SettingsPageTest extends IntegrationTestCase {

	/** @var SettingsPage */
	private $page;

	public function set_up() {
		parent::set_up();
		$this->page = new SettingsPage();
		$this->page->register_settings();
	}

	public function tear_down() {
		foreach ( array( Settings::OPT_API_KEY, Settings::OPT_TRIGGER_STATUS, Settings::OPT_MODE, Settings::OPT_TEST_MODE, Settings::OPT_CUSTOMER_LINKS, Settings::OPT_COMPANY_FIELDS ) as $name ) {
			unregister_setting( SettingsPage::GROUP, $name );
		}
		parent::tear_down();
	}

	private function render_as( $role ) {
		wp_set_current_user( self::factory()->user->create( array( 'role' => $role ) ) );
		ob_start();
		$this->page->render();
		return ob_get_clean();
	}

	public function test_saving_a_valid_key_stores_it_without_autoload() {
		$new = 'ih_pk_' . str_repeat( 'a', 32 ) . ':ih_sk_' . str_repeat( 'b', 64 );
		update_option( Settings::OPT_API_KEY, $new );
		$this->assertSame( $new, get_option( Settings::OPT_API_KEY ) );
		wp_cache_delete( 'alloptions', 'options' );
		$this->assertArrayNotHasKey( Settings::OPT_API_KEY, wp_load_alloptions() );
	}

	public function test_empty_masked_or_malformed_input_keeps_the_stored_key() {
		foreach ( array( '', '   ', "\u{2022}\u{2022}\u{2022}\u{2022}abcd", 'not-a-key', 'ih_pk_short:ih_sk_short' ) as $input ) {
			update_option( Settings::OPT_API_KEY, $input );
			$this->assertSame( self::FAKE_KEY, get_option( Settings::OPT_API_KEY ), 'kept for input: ' . $input );
		}
	}

	public function test_allow_lists_and_booleans_are_sanitised_on_save() {
		update_option( Settings::OPT_TRIGGER_STATUS, 'on-hold' );
		update_option( Settings::OPT_MODE, 'whatever' );
		$this->assertSame( 'completed', get_option( Settings::OPT_TRIGGER_STATUS ) );
		$this->assertSame( 'auto', get_option( Settings::OPT_MODE ) );
		update_option( Settings::OPT_TRIGGER_STATUS, 'processing' );
		update_option( Settings::OPT_TEST_MODE, '1' );
		$this->assertSame( 'processing', get_option( Settings::OPT_TRIGGER_STATUS ) );
		$this->assertTrue( Settings::test_mode() );
	}

	public function test_page_renders_a_masked_key_and_never_the_secret() {
		$html = $this->render_as( 'administrator' );
		$this->assertStringContainsString( 'type="password"', $html );
		$this->assertStringContainsString( 'autocomplete="off"', $html );
		$this->assertStringContainsString( Settings::mask_key( self::FAKE_KEY ), $html );
		$this->assertStringNotContainsString( self::FAKE_KEY, $html );
		$this->assertStringNotContainsString( 'ih_sk_', $html );
		$this->assertStringNotContainsString( 'ih_pk_', $html );
		$this->assertMatchesRegularExpression( '/name="invohub_wc_api_key"[^>]*value=""/', $html );
	}

	public function test_page_shows_the_test_mode_notice_and_storage_status() {
		update_option( Settings::OPT_TEST_MODE, '1' );
		$html = $this->render_as( 'administrator' );
		$this->assertStringContainsString( 'notice-warning', $html );
		$this->assertStringContainsString( 'High-performance order storage', $html );
		$this->assertStringContainsString( 'Action Scheduler', $html );
	}

	public function test_page_is_blocked_without_manage_woocommerce() {
		$this->expectException( WPDieException::class );
		$this->render_as( 'subscriber' );
	}

	public function test_customer_role_cannot_open_the_page() {
		$this->expectException( WPDieException::class );
		$this->render_as( 'customer' );
	}

	public function test_shop_manager_can_open_the_page() {
		$html = $this->render_as( 'shop_manager' );
		$this->assertStringContainsString( 'invohub_wc_api_key', $html );
	}

	public function test_menu_entry_requires_manage_woocommerce() {
		global $submenu;
		wp_set_current_user( self::factory()->user->create( array( 'role' => 'administrator' ) ) );
		add_menu_page( 'WooCommerce', 'WooCommerce', 'manage_woocommerce', 'woocommerce' );
		$this->page->add_menu();
		$found = false;
		foreach ( (array) $submenu['woocommerce'] as $item ) {
			if ( SettingsPage::SLUG === $item[2] ) {
				$found = true;
				$this->assertSame( 'manage_woocommerce', $item[1] );
			}
		}
		$this->assertTrue( $found, 'submenu registered under WooCommerce' );
	}

	public function test_ping_without_a_nonce_is_rejected() {
		wp_set_current_user( self::factory()->user->create( array( 'role' => 'administrator' ) ) );
		$this->expectException( WPDieException::class );
		try {
			$this->page->handle_ping();
		} finally {
			$this->assertSame( array(), $this->stub->requests, 'no request without a valid nonce' );
		}
	}

	public function test_ping_without_the_capability_is_rejected_before_the_nonce() {
		wp_set_current_user( self::factory()->user->create( array( 'role' => 'subscriber' ) ) );
		$_REQUEST['_wpnonce'] = wp_create_nonce( SettingsPage::ACTION );
		$this->expectException( WPDieException::class );
		try {
			$this->page->handle_ping();
		} finally {
			$this->assertSame( array(), $this->stub->requests );
			unset( $_REQUEST['_wpnonce'] );
		}
	}
}
