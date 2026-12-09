<?php
use InvoHub\WooCommerce\Api\Result;

ihwc_test( 'Result: 201 and 200 are success and parse the body', function () {
	$r = Result::from_response( 201, '{"outcome":"finalized","invoice":{"number":"INV-1"},"reasons":[]}', null );
	assert_true( $r->ok );
	assert_false( $r->retryable );
	assert_same( 'finalized', $r->data['outcome'] );
	assert_true( Result::from_response( 200, '{"outcome":"draft"}', null )->ok );
} );

ihwc_test( 'Result: retryable classes', function () {
	assert_true( Result::from_response( 503, '', null )->retryable );
	assert_true( Result::from_response( 500, 'oops', null )->retryable );
	assert_true( Result::from_response( 429, '{"code":"rateLimited"}', 120 )->retryable );
	assert_same( 120, Result::from_response( 429, '{"code":"rateLimited"}', 120 )->retry_after );
	assert_true( Result::from_response( 409, '{"code":"orderInProgress"}', 5 )->retryable );
	assert_true( Result::from_network_error( 'timeout' )->retryable );
} );

ihwc_test( 'Result: non-retryable classes carry the InvoHub code', function () {
	foreach ( array( 400, 401, 403, 413 ) as $status ) {
		$r = Result::from_response( $status, '{"code":"validationFailed"}', null );
		assert_false( $r->ok );
		assert_false( $r->retryable, (string) $status );
	}
	assert_same( 'validationFailed', Result::from_response( 400, '{"code":"validationFailed"}', null )->code );
	assert_true( Result::from_response( 401, '', null )->is_auth_failure() );
	assert_true( Result::from_response( 403, '{"code":"connectionDisabled"}', null )->is_auth_failure() );
	assert_false( Result::from_response( 400, '', null )->is_auth_failure() );
} );

ihwc_test( 'Result: code is sanitised, garbage body is tolerated', function () {
	assert_same( '', Result::from_response( 400, 'not json', null )->code );
	assert_same( 'badcodescript', Result::from_response( 400, '{"code":"bad code<script>"}', null )->code );
	assert_same( array(), Result::from_response( 200, '[1,2', null )->data );
} );
