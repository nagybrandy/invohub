<?php
/**
 * Regenerates tests/fixtures/payloads/*.json from tests/fixtures/dto/*.json using
 * the real PHP PayloadBuilder. The jest contract test
 * (lib/webshop/woocommerce-payload-contract.test.ts) validates the output
 * against the InvoHub server's request validator.
 *
 * Usage: php integrations/woocommerce/tests/generate-fixtures.php
 */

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
