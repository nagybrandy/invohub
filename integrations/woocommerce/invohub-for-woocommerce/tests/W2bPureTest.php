<?php
use InvoHub\WooCommerce\Checkout\CompanyFieldsValidator;
use InvoHub\WooCommerce\Checkout\LookupResponse;
use InvoHub\WooCommerce\Checkout\Throttle;
use InvoHub\WooCommerce\Customer\InvoiceAccess;
use InvoHub\WooCommerce\Customer\InvoiceLinkState;
use InvoHub\WooCommerce\Sync\DraftOutcome;
use InvoHub\WooCommerce\Sync\DraftSelection;
use InvoHub\WooCommerce\Sync\RefundPayload;

// ---- InvoiceAccess: the ownership check for the PDF download ------------------

ihwc_test( 'InvoiceAccess: the owner of the order may download', function () {
	assert_true( InvoiceAccess::can_download( 7, 7, 'wc_order_abc', '', false ) );
} );

ihwc_test( 'InvoiceAccess: another logged-in customer is refused even with no key', function () {
	assert_false( InvoiceAccess::can_download( 7, 8, 'wc_order_abc', '', false ) );
} );

ihwc_test( 'InvoiceAccess: a guest needs the exact order key', function () {
	assert_true( InvoiceAccess::can_download( 0, 0, 'wc_order_abc', 'wc_order_abc', false ) );
	assert_false( InvoiceAccess::can_download( 0, 0, 'wc_order_abc', 'wc_order_abd', false ) );
	assert_false( InvoiceAccess::can_download( 0, 0, 'wc_order_abc', '', false ) );
} );

ihwc_test( 'InvoiceAccess: an empty order key never authorises; guest user id 0 never matches', function () {
	assert_false( InvoiceAccess::can_download( 5, 0, '', '', false ) );
	assert_false( InvoiceAccess::can_download( 0, 0, '', '', false ) );
	assert_false( InvoiceAccess::can_download( 0, 0, 'k', '', false ) );
} );

ihwc_test( 'InvoiceAccess: a valid key works for a logged-in non-owner (shared link)', function () {
	assert_true( InvoiceAccess::can_download( 7, 8, 'wc_order_abc', 'wc_order_abc', false ) );
} );

ihwc_test( 'InvoiceAccess: shop staff may download; PDF body must start with %PDF', function () {
	assert_true( InvoiceAccess::can_download( 7, 9, 'k', '', true ) );
	assert_true( InvoiceAccess::is_pdf( "%PDF-1.7\n..." ) );
	assert_false( InvoiceAccess::is_pdf( '<html>' ) );
	assert_false( InvoiceAccess::is_pdf( '' ) );
} );

// ---- Customer link state -------------------------------------------------------

ihwc_test( 'InvoiceLinkState: finalized shows a link, queued/sent a waiting label, others nothing', function () {
	assert_same( 'link', InvoiceLinkState::for_state( 'finalized' ) );
	assert_same( 'pending_fulfilment', InvoiceLinkState::for_state( 'queued' ) );
	assert_same( 'pending_fulfilment', InvoiceLinkState::for_state( 'sent' ) );
	assert_same( 'none', InvoiceLinkState::for_state( 'draft' ) );
	assert_same( 'none', InvoiceLinkState::for_state( 'failed' ) );
	assert_same( 'none', InvoiceLinkState::for_state( '' ) );
} );

// ---- CompanyFieldsValidator ----------------------------------------------------

ihwc_test( 'CompanyFieldsValidator: only a malformed HU adoszam blocks checkout', function () {
	assert_same( null, CompanyFieldsValidator::error( false, 'garbage' ) );
	assert_same( null, CompanyFieldsValidator::error( true, '' ) );
	assert_same( null, CompanyFieldsValidator::error( true, '12345676-2-41' ) );
	assert_same( 'invalid_tax_number', CompanyFieldsValidator::error( true, '12345678-2-41' ) );
	assert_same( 'invalid_tax_number', CompanyFieldsValidator::error( true, '1234' ) );
} );

ihwc_test( 'CompanyFieldsValidator: a foreign VAT number never blocks', function () {
	assert_same( null, CompanyFieldsValidator::error( true, 'ATU12345678' ) );
	assert_same( null, CompanyFieldsValidator::error( true, 'DE123456789' ) );
} );

// ---- Throttle ------------------------------------------------------------------

ihwc_test( 'Throttle: 10 lookups per 10 minutes, window slides', function () {
	$hits = array();
	$now  = 1000000;
	for ( $i = 0; $i < 10; $i++ ) {
		$r = Throttle::check( $hits, $now + $i );
		assert_true( $r['allowed'], 'hit ' . $i );
		$hits = $r['hits'];
	}
	$r = Throttle::check( $hits, $now + 11 );
	assert_false( $r['allowed'] );
	assert_same( 10, count( $r['hits'] ) );
	$r = Throttle::check( $hits, $now + 601 );
	assert_true( $r['allowed'] );
} );

// ---- LookupResponse ------------------------------------------------------------

ihwc_test( 'LookupResponse: only whitelisted status and fields leave the proxy', function () {
	$out = LookupResponse::sanitize( array( 'status' => 'valid', 'name' => ' Minta Kft. ', 'zip' => '1117', 'city' => 'Bp', 'address' => 'Fo u. 1.', 'apiKey' => 'ih_sk_leak', 'secret' => 'x' ) );
	assert_same( array( 'status' => 'valid', 'name' => 'Minta Kft.', 'zip' => '1117', 'city' => 'Bp', 'address' => 'Fo u. 1.' ), $out );
} );

ihwc_test( 'LookupResponse: non-valid statuses carry no details; unknown status is unavailable', function () {
	assert_same( array( 'status' => 'notFound' ), LookupResponse::sanitize( array( 'status' => 'notFound', 'name' => 'X' ) ) );
	assert_same( array( 'status' => 'unavailable' ), LookupResponse::sanitize( array( 'status' => 'weird' ) ) );
	assert_same( array( 'status' => 'valid' ), LookupResponse::sanitize( array( 'status' => 'valid' ) ) );
	assert_same( array( 'status' => 'unavailable' ), LookupResponse::sanitize( array() ) );
} );

// ---- DraftOutcome / DraftSelection --------------------------------------------

ihwc_test( 'DraftOutcome: maps the server answer to state, number and reason codes', function () {
	$m = DraftOutcome::from_data( array( 'outcome' => 'finalized', 'invoice' => array( 'number' => 'INV-1' ), 'reasons' => array() ) );
	assert_same( array( 'state' => 'finalized', 'number' => 'INV-1', 'reasons' => array() ), $m );
	$m = DraftOutcome::from_data( array( 'outcome' => 'discarded', 'invoice' => null, 'reasons' => array( array( 'code' => 'orderRefunded' ) ) ) );
	assert_same( 'discarded', $m['state'] );
	assert_same( array( 'orderRefunded' ), $m['reasons'] );
	assert_same( null, DraftOutcome::from_data( array( 'outcome' => 'draft' ) ) );
	assert_same( null, DraftOutcome::from_data( array() ) );
} );

ihwc_test( 'DraftSelection: drafts younger than 30 days, batches of 20', function () {
	$now  = 10000000;
	$rows = array();
	for ( $i = 1; $i <= 30; $i++ ) {
		$rows[] = array( 'id' => $i, 'state' => 'draft', 'created' => $now - 86400 );
	}
	$rows[] = array( 'id' => 99, 'state' => 'draft', 'created' => $now - 31 * 86400 );
	$rows[] = array( 'id' => 98, 'state' => 'finalized', 'created' => $now - 86400 );
	$picked = DraftSelection::pick( $rows, $now );
	assert_same( 20, count( $picked ) );
	assert_false( in_array( 99, $picked, true ) );
	assert_false( in_array( 98, $picked, true ) );
} );

// ---- RefundPayload -------------------------------------------------------------

ihwc_test( 'RefundPayload: builds the section 8 body, never contains customer data', function () {
	$p = RefundPayload::build(
		array( 'type' => 'refund', 'refund_id' => 88, 'amount' => '23900.00', 'currency' => 'HUF', 'reason' => 'Elallt', 'occurred_at' => '2026-12-02T13:05:00+00:00', 'full' => true, 'order_total' => '23900.00' ),
		array( 'test_mode' => false )
	);
	assert_same( 1, $p['schemaVersion'] );
	assert_same( 'live', $p['mode'] );
	assert_same( 'refund', $p['type'] );
	assert_same( 'r_88', $p['refundId'] );
	assert_same( 23900.0, $p['amount'] );
	assert_true( $p['full'] );
	$c = RefundPayload::build( array( 'type' => 'cancelled', 'refund_id' => 0, 'amount' => 0, 'currency' => 'HUF', 'reason' => '', 'occurred_at' => '2026-12-02T13:05:00+00:00', 'full' => true, 'order_id' => 12 ), array( 'test_mode' => true ) );
	assert_same( 'cancelled', $c['type'] );
	assert_same( 'test', $c['mode'] );
	assert_same( 'c_12', $c['refundId'] );
} );
