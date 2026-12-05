<?php
// Stubs for the WordPress functions the key sanitizer touches.
$GLOBALS['ihwc_calls'] = array();
if ( ! function_exists( 'get_option' ) ) {
	function get_option( $name, $default = false ) {
		$GLOBALS['ihwc_calls'][] = 'get_option';
		return 'ih_stored';
	}
}
if ( ! function_exists( 'add_option' ) ) {
	function add_option() {
		$GLOBALS['ihwc_calls'][] = 'add_option';
	}
}
if ( ! function_exists( 'update_option' ) ) {
	function update_option() {
		$GLOBALS['ihwc_calls'][] = 'update_option';
	}
}
if ( ! function_exists( 'sanitize_text_field' ) ) {
	function sanitize_text_field( $v ) {
		return trim( strip_tags( $v ) );
	}
}
if ( ! function_exists( 'wp_unslash' ) ) {
	function wp_unslash( $v ) {
		return $v;
	}
}
if ( ! function_exists( 'add_settings_error' ) ) {
	function add_settings_error() {
		$GLOBALS['ihwc_calls'][] = 'add_settings_error';
	}
}
if ( ! function_exists( '__' ) ) {
	function __( $t ) {
		return $t;
	}
}

use InvoHub\WooCommerce\Admin\SettingsPage;
use InvoHub\WooCommerce\Settings;

ihwc_test( 'SettingsPage: key sanitizer never calls add_option or update_option', function () {
	$page  = new SettingsPage();
	$valid = 'ih_pk_' . str_repeat( 'a', 32 ) . ':ih_sk_' . str_repeat( 'b', 64 );
	foreach ( array( $valid, '', 'garbage', Settings::mask_key( $valid ), null ) as $input ) {
		$GLOBALS['ihwc_calls'] = array();
		$page->sanitize_key_option( $input );
		assert_false( in_array( 'add_option', $GLOBALS['ihwc_calls'], true ) );
		assert_false( in_array( 'update_option', $GLOBALS['ihwc_calls'], true ) );
	}
} );

ihwc_test( 'SettingsPage: key sanitizer returns new key, keeps old on bad input', function () {
	$page  = new SettingsPage();
	$valid = 'ih_pk_' . str_repeat( 'a', 32 ) . ':ih_sk_' . str_repeat( 'b', 64 );
	assert_same( $valid, $page->sanitize_key_option( $valid ) );
	assert_same( 'ih_stored', $page->sanitize_key_option( 'garbage' ) );
	assert_same( 'ih_stored', $page->sanitize_key_option( '' ) );
} );
