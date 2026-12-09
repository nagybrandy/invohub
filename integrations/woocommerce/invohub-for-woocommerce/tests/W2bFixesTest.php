<?php
use InvoHub\WooCommerce\Checkout\ClientIp;
use InvoHub\WooCommerce\Checkout\CompanyFieldsValidator;
use InvoHub\WooCommerce\Checkout\Throttle;
use InvoHub\WooCommerce\Order\TaxNumber;
use InvoHub\WooCommerce\Sync\RefundRetry;
use InvoHub\WooCommerce\Sync\SendGate;

// ---- RefundRetry: a 404 must never mark the refund as notified ----------------

ihwc_test( 'RefundRetry: success is done; 404 is retried with backoff, not done', function () {
	assert_same( array( 'action' => 'done', 'delay' => null ), RefundRetry::classify( 202, false, 1, null ) );
	$r = RefundRetry::classify( 404, false, 1, null );
	assert_same( 'retry', $r['action'] );
	assert_same( 300, $r['delay'] );
} );

ihwc_test( 'RefundRetry: retries are capped; non-retryable errors give up immediately', function () {
	assert_same( 'retry', RefundRetry::classify( 404, false, 5, null )['action'] );
	assert_same( 'give_up', RefundRetry::classify( 404, false, 6, null )['action'] );
	assert_same( 'retry', RefundRetry::classify( 503, true, 2, null )['action'] );
	assert_same( 'give_up', RefundRetry::classify( 503, true, 9, null )['action'] );
	assert_same( 'give_up', RefundRetry::classify( 400, false, 1, null )['action'] );
	assert_same( 'give_up', RefundRetry::classify( 401, false, 1, null )['action'] );
	assert_same( 600, RefundRetry::classify( 429, true, 1, 600 )['delay'] );
} );

// ---- SendGate: do not send cancelled / fully refunded orders --------------------

ihwc_test( 'SendGate: cancelled, refunded or fully refunded orders are skipped before the first send', function () {
	assert_true( SendGate::should_skip( 'cancelled', 100.0, 0.0, '' ) );
	assert_true( SendGate::should_skip( 'refunded', 100.0, 0.0, 'queued' ) );
	assert_true( SendGate::should_skip( 'completed', 100.0, 100.0, 'queued' ) );
	assert_true( SendGate::should_skip( 'completed', 100.0, 120.0, 'failed' ) );
} );

ihwc_test( 'SendGate: normal, partially refunded and already-sent orders are not skipped', function () {
	assert_false( SendGate::should_skip( 'completed', 100.0, 0.0, 'queued' ) );
	assert_false( SendGate::should_skip( 'completed', 100.0, 40.0, 'queued' ) );
	assert_false( SendGate::should_skip( 'completed', 0.0, 0.0, 'queued' ) );
	// Already sent once: InvoHub knows the order, the refund notifier handles the rest.
	assert_false( SendGate::should_skip( 'cancelled', 100.0, 0.0, 'finalized' ) );
	assert_false( SendGate::should_skip( 'cancelled', 100.0, 0.0, 'draft' ) );
	assert_false( SendGate::should_skip( 'cancelled', 100.0, 0.0, 'sent' ) );
} );

// ---- ClientIp ---------------------------------------------------------------------

ihwc_test( 'ClientIp: REMOTE_ADDR only by default, spoofed forwarding headers ignored', function () {
	$server = array( 'REMOTE_ADDR' => '203.0.113.5', 'HTTP_X_FORWARDED_FOR' => '1.2.3.4', 'HTTP_X_REAL_IP' => '5.6.7.8' );
	assert_same( '203.0.113.5', ClientIp::resolve( $server, false ) );
} );

ihwc_test( 'ClientIp: forwarding headers only when the owner opts in; garbage falls back', function () {
	$server = array( 'REMOTE_ADDR' => '10.0.0.2', 'HTTP_X_FORWARDED_FOR' => '198.51.100.7, 10.0.0.2' );
	assert_same( '198.51.100.7', ClientIp::resolve( $server, true ) );
	$server['HTTP_X_FORWARDED_FOR'] = 'not-an-ip';
	assert_same( '10.0.0.2', ClientIp::resolve( $server, true ) );
	assert_same( 'unknown', ClientIp::resolve( array(), false ) );
	assert_same( 'unknown', ClientIp::resolve( array( 'REMOTE_ADDR' => 'junk' ), false ) );
} );

// ---- Throttle global cap -----------------------------------------------------------

ihwc_test( 'Throttle: a global cap of 20 per minute protects the key budget', function () {
	$hits = array();
	$now  = 5000000;
	for ( $i = 0; $i < 20; $i++ ) {
		$r = Throttle::check( $hits, $now + $i, Throttle::GLOBAL_LIMIT, Throttle::GLOBAL_WINDOW );
		assert_true( $r['allowed'], 'hit ' . $i );
		$hits = $r['hits'];
	}
	assert_false( Throttle::check( $hits, $now + 21, Throttle::GLOBAL_LIMIT, Throttle::GLOBAL_WINDOW )['allowed'] );
	assert_true( Throttle::check( $hits, $now + 61, Throttle::GLOBAL_LIMIT, Throttle::GLOBAL_WINDOW )['allowed'] );
	assert_same( 20, Throttle::GLOBAL_LIMIT );
	assert_same( 60, Throttle::GLOBAL_WINDOW );
} );

// ---- EU VAT format HU12345678 -------------------------------------------------------

ihwc_test( 'TaxNumber: HU + 8 digits is the EU VAT format; base is checksum validated', function () {
	assert_same( '12345676', TaxNumber::eu_hu_base( 'HU12345676' ) );
	assert_same( '12345676', TaxNumber::eu_hu_base( ' hu 12345676 ' ) );
	assert_same( null, TaxNumber::eu_hu_base( 'HU12345678' ) );
	assert_same( null, TaxNumber::eu_hu_base( 'HU1234567' ) );
	assert_same( null, TaxNumber::eu_hu_base( 'DE12345676' ) );
	assert_same( null, TaxNumber::eu_hu_base( '12345676-2-41' ) );
	assert_true( TaxNumber::is_eu_hu_format( 'HU12345678' ) );
	assert_false( TaxNumber::is_foreign( 'HU12345676' ) );
} );

ihwc_test( 'CompanyFieldsValidator: valid EU VAT HU number never blocks; a bad checksum gives the invalid code', function () {
	assert_same( null, CompanyFieldsValidator::error( true, 'HU12345676' ) );
	assert_same( 'invalid_tax_number', CompanyFieldsValidator::error( true, 'HU12345678' ) );
} );
