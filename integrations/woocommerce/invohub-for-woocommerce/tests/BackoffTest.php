<?php
use InvoHub\WooCommerce\Sync\Backoff;

ihwc_test( 'Backoff: delay table 5m, 30m, 2h, 12h, 24h', function () {
	assert_same( 300, Backoff::delay( 1 ) );
	assert_same( 1800, Backoff::delay( 2 ) );
	assert_same( 7200, Backoff::delay( 3 ) );
	assert_same( 43200, Backoff::delay( 4 ) );
	assert_same( 86400, Backoff::delay( 5 ) );
} );

ihwc_test( 'Backoff: stops after the last delay', function () {
	assert_same( null, Backoff::delay( 6 ) );
	assert_same( null, Backoff::delay( 99 ) );
	assert_true( Backoff::should_retry( 5 ) );
	assert_false( Backoff::should_retry( 6 ) );
} );

ihwc_test( 'Backoff: Retry-After wins only when longer', function () {
	assert_same( 600, Backoff::delay( 1, 600 ) );
	assert_same( 300, Backoff::delay( 1, 5 ) );
	assert_same( 1800, Backoff::delay( 2, null ) );
} );

ihwc_test( 'Backoff: invalid attempt numbers do not retry', function () {
	assert_same( null, Backoff::delay( 0 ) );
	assert_same( null, Backoff::delay( -3 ) );
} );
