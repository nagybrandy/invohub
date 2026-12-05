<?php
use InvoHub\WooCommerce\Settings;

$GLOBALS['ihwc_key'] = 'ih_pk_' . str_repeat( 'a', 32 ) . ':ih_sk_' . str_repeat( 'b', 64 );

ihwc_test( 'Settings: key regex accepts well-formed key', function () {
	assert_same( $GLOBALS['ihwc_key'], Settings::sanitize_api_key( $GLOBALS['ihwc_key'], 'old' ) );
} );

ihwc_test( 'Settings: empty or masked input keeps the stored key', function () {
	assert_same( 'old', Settings::sanitize_api_key( '', 'old' ) );
	assert_same( 'old', Settings::sanitize_api_key( '   ', 'old' ) );
	assert_same( 'old', Settings::sanitize_api_key( Settings::mask_key( $GLOBALS['ihwc_key'] ), 'old' ) );
	assert_same( 'old', Settings::sanitize_api_key( null, 'old' ) );
} );

ihwc_test( 'Settings: malformed key keeps the stored key', function () {
	assert_same( 'old', Settings::sanitize_api_key( 'ih_pk_short:ih_sk_short', 'old' ) );
	assert_same( 'old', Settings::sanitize_api_key( $GLOBALS['ihwc_key'] . 'x', 'old' ) );
	assert_same( 'old', Settings::sanitize_api_key( '<script>', 'old' ) );
} );

ihwc_test( 'Settings: mask never reveals more than the last 4 characters', function () {
	$mask = Settings::mask_key( $GLOBALS['ihwc_key'] );
	assert_true( substr( $mask, -4 ) === substr( $GLOBALS['ihwc_key'], -4 ) );
	assert_false( false !== strpos( $mask, 'ih_sk_' ) );
	assert_false( false !== strpos( $mask, 'bbbbbbbb' ) );
	assert_same( '', Settings::mask_key( '' ) );
} );

ihwc_test( 'Settings: allow-list sanitizers fall back to defaults', function () {
	assert_same( 'processing', Settings::sanitize_trigger_status( 'processing' ) );
	assert_same( 'completed', Settings::sanitize_trigger_status( 'refunded' ) );
	assert_same( 'manual', Settings::sanitize_mode( 'manual' ) );
	assert_same( 'auto', Settings::sanitize_mode( 'evil' ) );
	assert_true( Settings::sanitize_bool( '1' ) );
	assert_true( Settings::sanitize_bool( 'yes' ) );
	assert_false( Settings::sanitize_bool( '' ) );
	assert_false( Settings::sanitize_bool( null ) );
} );

ihwc_test( 'Settings: base URL must be https unless localhost or .test', function () {
	assert_same( 'https://app.invohub.hu', Settings::validate_base_url( 'https://app.invohub.hu/' ) );
	assert_same( 'http://localhost:8081', Settings::validate_base_url( 'http://localhost:8081' ) );
	assert_same( 'http://shop.test', Settings::validate_base_url( 'http://shop.test' ) );
	assert_same( Settings::DEFAULT_BASE_URL, Settings::validate_base_url( 'http://evil.example' ) );
	assert_same( Settings::DEFAULT_BASE_URL, Settings::validate_base_url( 'javascript:alert(1)' ) );
	assert_same( Settings::DEFAULT_BASE_URL, Settings::validate_base_url( '' ) );
} );

ihwc_test( 'Settings: base URL is constant-only; no override means the fixed default', function () {
	assert_same( Settings::DEFAULT_BASE_URL, Settings::resolve_base_url( null ) );
	assert_same( 'https://staging.invohub.hu', Settings::resolve_base_url( 'https://staging.invohub.hu' ) );
	assert_same( 'http://localhost:8081', Settings::resolve_base_url( 'http://localhost:8081' ) );
	assert_same( 'http://x.test', Settings::resolve_base_url( 'http://x.test' ) );
	assert_same( Settings::DEFAULT_BASE_URL, Settings::resolve_base_url( 'http://example.com' ) );
	assert_same( Settings::DEFAULT_BASE_URL, Settings::resolve_base_url( 42 ) );
} );

ihwc_test( 'Settings: the legacy base URL option is cleaned up and not a setting', function () {
	assert_true( in_array( 'invohub_wc_base_url', Settings::option_names(), true ) );
	assert_false( array_key_exists( 'invohub_wc_base_url', Settings::defaults() ) );
} );
