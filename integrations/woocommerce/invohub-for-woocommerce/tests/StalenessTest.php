<?php
use InvoHub\WooCommerce\Sync\Staleness;

ihwc_test( 'Staleness: queued with no pending action past the threshold is stale', function () {
	$now = 1000000;
	assert_true( Staleness::is_stale_queued( 'queued', $now - 1801, false, $now ) );
	assert_true( Staleness::is_stale_queued( 'queued', $now - Staleness::THRESHOLD, false, $now ) );
} );

ihwc_test( 'Staleness: young, pending or non-queued orders are not stale', function () {
	$now = 1000000;
	assert_false( Staleness::is_stale_queued( 'queued', $now - 60, false, $now ) );
	assert_false( Staleness::is_stale_queued( 'queued', $now - 99999, true, $now ) );
	assert_false( Staleness::is_stale_queued( 'failed', $now - 99999, false, $now ) );
} );

ihwc_test( 'Staleness: queued without a timestamp (legacy) counts as stale when nothing is pending', function () {
	assert_true( Staleness::is_stale_queued( 'queued', 0, false, 1000000 ) );
	assert_false( Staleness::is_stale_queued( 'queued', 0, true, 1000000 ) );
} );
