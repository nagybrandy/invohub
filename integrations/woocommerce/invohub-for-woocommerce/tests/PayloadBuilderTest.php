<?php
use InvoHub\WooCommerce\Order\PayloadBuilder;

function ihwc_load_json( $path ) {
	$raw = file_get_contents( $path );
	if ( false === $raw ) {
		throw new Exception( 'cannot read ' . $path );
	}
	return json_decode( $raw, true );
}

function ihwc_pretty( $v ) {
	return json_encode( $v, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT );
}

function ihwc_settings( $over = array() ) {
	return array_merge( array( 'test_mode' => false, 'plugin_version' => '1.0.0', 'card_gateways' => array() ), $over );
}

foreach ( glob( IHWC_FIXTURES_DIR . 'dto/*.json' ) as $dto_file ) {
	$name = basename( $dto_file, '.json' );
	ihwc_test(
		'PayloadBuilder: fixture ' . $name . ' matches payload file',
		function () use ( $dto_file, $name ) {
			$fixture  = ihwc_load_json( $dto_file );
			$expected = ihwc_load_json( IHWC_FIXTURES_DIR . 'payloads/' . $name . '.json' );
			$actual   = PayloadBuilder::build( $fixture['dto'], $fixture['settings'] );
			assert_same( ihwc_pretty( $expected ), ihwc_pretty( $actual ) );
		}
	);
}

function ihwc_min_dto() {
	return array(
		'id' => 7, 'number' => '7', 'status' => 'completed', 'created_at' => '2026-12-05T09:02:11+00:00',
		'paid_at' => null, 'completed_at' => null, 'currency' => 'HUF', 'prices_include_tax' => true,
		'total' => '1270', 'total_tax' => '270', 'customer_note' => '',
		'billing' => array( 'first_name' => 'A', 'last_name' => 'B', 'company' => '', 'email' => 'a@b.hu', 'country' => 'HU', 'postcode' => '1117', 'city' => 'Bp', 'address_1' => 'X 1', 'address_2' => '' ),
		'shipping' => null, 'is_company' => false, 'tax_number' => '', 'eu_vat_number' => '',
		'items' => array( array( 'type' => 'product', 'name' => 'P', 'sku' => '', 'quantity' => 1, 'total' => '1000', 'total_tax' => '270', 'subtotal' => '1000', 'rate_percent' => 27.0 ) ),
		'coupons' => array(), 'payment_method' => 'bacs', 'payment_method_title' => 'Transfer', 'transaction_id' => '', 'shop_url' => 'https://shop.example',
	);
}

ihwc_test( 'PayloadBuilder: test mode switches the mode field only', function () {
	$live = PayloadBuilder::build( ihwc_min_dto(), ihwc_settings() );
	$test = PayloadBuilder::build( ihwc_min_dto(), ihwc_settings( array( 'test_mode' => true ) ) );
	assert_same( 'live', $live['mode'] );
	assert_same( 'test', $test['mode'] );
	$live['mode'] = 'test';
	assert_same( $live, $test );
} );

ihwc_test( 'PayloadBuilder: order id is a string, schemaVersion is 1', function () {
	$p = PayloadBuilder::build( ihwc_min_dto(), ihwc_settings() );
	assert_same( 1, $p['schemaVersion'] );
	assert_same( '7', $p['order']['id'] );
	assert_same( 1270.0, $p['order']['total'] );
} );

ihwc_test( 'PayloadBuilder: does not drop, merge or reorder lines; keeps negative fee', function () {
	$dto            = ihwc_min_dto();
	$dto['items'][] = array( 'type' => 'fee', 'name' => 'Credit', 'sku' => '', 'quantity' => 1, 'total' => '-100', 'total_tax' => '-27', 'subtotal' => '-100', 'rate_percent' => 27.0 );
	$dto['items'][] = array( 'type' => 'product', 'name' => 'P', 'sku' => '', 'quantity' => 1, 'total' => '1000', 'total_tax' => '270', 'subtotal' => '1000', 'rate_percent' => 27.0 );
	$p              = PayloadBuilder::build( $dto, ihwc_settings() );
	assert_same( 3, count( $p['lines'] ) );
	assert_same( array( 'product', 'fee', 'product' ), array_column( $p['lines'], 'type' ) );
	assert_same( -100.0, $p['lines'][1]['netTotal'] );
	assert_same( 1, $p['lines'][1]['quantity'] );
} );

ihwc_test( 'PayloadBuilder: payment method map', function () {
	$map = function ( $id ) {
		$dto                   = ihwc_min_dto();
		$dto['payment_method'] = $id;
		$p                     = PayloadBuilder::build( $dto, ihwc_settings( array( 'card_gateways' => array( 'stripe', 'barion' ) ) ) );
		return $p['payment']['method'];
	};
	assert_same( 'cod', $map( 'cod' ) );
	assert_same( 'transfer', $map( 'bacs' ) );
	assert_same( 'other', $map( 'cheque' ) );
	assert_same( 'card', $map( 'stripe' ) );
	assert_same( 'other', $map( 'some_unknown_gateway' ) );
	assert_same( 'other', $map( '' ) );
} );

ihwc_test( 'PayloadBuilder: non-HUF amounts rounded to 2 decimals, HUF passes through', function () {
	$dto             = ihwc_min_dto();
	$dto['currency'] = 'EUR';
	$dto['total']    = '10.005000001';
	$p               = PayloadBuilder::build( $dto, ihwc_settings() );
	assert_same( 10.01, $p['order']['total'] );
	$dto['currency'] = 'HUF';
	$dto['total']    = '12700.5';
	$p               = PayloadBuilder::build( $dto, ihwc_settings() );
	assert_same( 12700.5, $p['order']['total'] );
} );

ihwc_test( 'PayloadBuilder: payload never contains the API key', function () {
	$p = PayloadBuilder::build( ihwc_min_dto(), ihwc_settings( array( 'api_key' => 'ih_pk_x:ih_sk_y' ) ) );
	assert_false( false !== strpos( json_encode( $p ), 'ih_sk_' ) );
} );

ihwc_test( 'PayloadBuilder W3: block checkout foreign VAT typed in the tax field goes to euVatNumber', function () {
	$dto = array_merge( ihwc_min_dto(), array( 'is_company' => true, 'tax_number' => 'atu 12345678' ) );
	$p   = PayloadBuilder::build( $dto, ihwc_settings() );
	assert_same( null, $p['buyer']['taxNumber'] );
	assert_same( 'ATU12345678', $p['buyer']['euVatNumber'] );
} );

ihwc_test( 'PayloadBuilder W3: HU EU VAT typed in the tax field goes to euVatNumber', function () {
	$dto = array_merge( ihwc_min_dto(), array( 'is_company' => true, 'tax_number' => 'HU 12345676' ) );
	$p   = PayloadBuilder::build( $dto, ihwc_settings() );
	assert_same( null, $p['buyer']['taxNumber'] );
	assert_same( 'HU12345676', $p['buyer']['euVatNumber'] );
} );

ihwc_test( 'PayloadBuilder W3: a classic-checkout EU VAT meta wins over the tax field', function () {
	$dto = array_merge( ihwc_min_dto(), array( 'is_company' => true, 'tax_number' => '', 'eu_vat_number' => 'DE123456789' ) );
	$p   = PayloadBuilder::build( $dto, ihwc_settings() );
	assert_same( 'DE123456789', $p['buyer']['euVatNumber'] );
	assert_same( null, $p['buyer']['taxNumber'] );
} );

ihwc_test( 'PayloadBuilder W3: a typed tax number makes the buyer a company even without the checkbox', function () {
	$dto = array_merge( ihwc_min_dto(), array( 'is_company' => false, 'tax_number' => '12345676-2-43' ) );
	$dto['billing']['company'] = 'Minta Kft.';
	$p = PayloadBuilder::build( $dto, ihwc_settings() );
	assert_true( $p['buyer']['isCompany'] );
	assert_same( '12345676-2-43', $p['buyer']['taxNumber'] );
	assert_same( 'Minta Kft.', $p['buyer']['companyName'] );
} );

ihwc_test( 'PayloadBuilder W3: Hungarian adószám is formatted 8-1-2', function () {
	$dto = array_merge( ihwc_min_dto(), array( 'is_company' => true, 'tax_number' => '12345676243' ) );
	$p   = PayloadBuilder::build( $dto, ihwc_settings() );
	assert_same( '12345676-2-43', $p['buyer']['taxNumber'] );
	assert_same( null, $p['buyer']['euVatNumber'] );
} );
