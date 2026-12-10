<?php
/**
 * Tiny self-contained assertion harness (no PHPUnit, no WordPress).
 * Not shipped in the plugin ZIP.
 */

// The plugin files exit without ABSPATH (direct-access guard).
if ( ! defined( 'ABSPATH' ) ) {
	define( 'ABSPATH', __DIR__ . '/' );
}

$GLOBALS['ihwc_tests']    = array();
$GLOBALS['ihwc_failures'] = array();

function ihwc_test( $name, $fn ) {
	$GLOBALS['ihwc_tests'][] = array( $name, $fn );
}

function ihwc_export( $v ) {
	return json_encode( $v, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PARTIAL_OUTPUT_ON_ERROR );
}

function assert_same( $expected, $actual, $msg = '' ) {
	if ( $expected !== $actual ) {
		throw new Exception( ( $msg ? $msg . ': ' : '' ) . 'expected ' . ihwc_export( $expected ) . ' got ' . ihwc_export( $actual ) );
	}
}

function assert_true( $actual, $msg = '' ) {
	assert_same( true, $actual, $msg );
}

function assert_false( $actual, $msg = '' ) {
	assert_same( false, $actual, $msg );
}

function assert_contains( $needle, $haystack, $msg = '' ) {
	if ( false === strpos( $haystack, $needle ) ) {
		throw new Exception( ( $msg ? $msg . ': ' : '' ) . "'" . $needle . "' not found in '" . $haystack . "'" );
	}
}

function ihwc_run_all() {
	$pass = 0;
	foreach ( $GLOBALS['ihwc_tests'] as $t ) {
		try {
			call_user_func( $t[1] );
			++$pass;
			echo '  ok   ' . $t[0] . "\n";
		} catch ( Throwable $e ) {
			$GLOBALS['ihwc_failures'][] = $t[0];
			echo '  FAIL ' . $t[0] . ' - ' . $e->getMessage() . "\n";
		}
	}
	$total = count( $GLOBALS['ihwc_tests'] );
	echo "\n$pass / $total passed\n";
	return empty( $GLOBALS['ihwc_failures'] ) ? 0 : 1;
}
