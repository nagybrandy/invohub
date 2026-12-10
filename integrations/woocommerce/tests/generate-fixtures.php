<?php
/**
 * Regenerates tests/fixtures/payloads/*.json from tests/fixtures/dto/*.json using
 * the real PHP PayloadBuilder. The jest contract test
 * (lib/webshop/woocommerce-payload-contract.test.ts) validates the output
 * against the InvoHub server's request validator.
 *
 * Usage: php integrations/woocommerce/tests/generate-fixtures.php
 */

define( 'ABSPATH', __DIR__ . '/' ); // Plugin files exit without it.
require dirname( __DIR__ ) . '/invohub-for-woocommerce/src/autoload.php';

use InvoHub\WooCommerce\Order\PayloadBuilder;

$in  = __DIR__ . '/fixtures/dto/';
$out = __DIR__ . '/fixtures/payloads/';

foreach ( glob( $in . '*.json' ) as $file ) {
	$fixture = json_decode( file_get_contents( $file ), true );
	$payload = PayloadBuilder::build( $fixture['dto'], $fixture['settings'] );
	$json    = json_encode( $payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT ) . "\n";
	file_put_contents( $out . basename( $file ), $json );
	echo 'wrote ' . basename( $file ) . "\n";
}

// Refund / cancellation notification bodies (validated by validateRefund in jest).
use InvoHub\WooCommerce\Sync\RefundPayload;

@mkdir( __DIR__ . '/fixtures/refund' );
$refunds = array(
	'refund-full'      => array( array( 'type' => 'refund', 'refund_id' => 88, 'order_id' => 1228, 'amount' => '23900.00', 'currency' => 'HUF', 'reason' => 'A vevő elállt', 'occurred_at' => '2026-12-02T13:05:00+00:00', 'full' => true ), false ),
	'refund-partial'   => array( array( 'type' => 'refund', 'refund_id' => 89, 'order_id' => 1228, 'amount' => '-1000', 'currency' => 'EUR', 'reason' => '', 'occurred_at' => '2026-12-02T13:05:00+00:00', 'full' => false ), false ),
	'cancelled-test'   => array( array( 'type' => 'cancelled', 'refund_id' => 0, 'order_id' => 1229, 'amount' => '0', 'currency' => 'HUF', 'reason' => '', 'occurred_at' => '2026-12-02T13:05:00+00:00', 'full' => true ), true ),
);
foreach ( $refunds as $name => $case ) {
	$payload = RefundPayload::build( $case[0], array( 'test_mode' => $case[1] ) );
	file_put_contents( __DIR__ . '/fixtures/refund/' . $name . '.json', json_encode( $payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT ) . "\n" );
	echo 'wrote refund/' . $name . ".json\n";
}
