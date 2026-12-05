<?php
use InvoHub\WooCommerce\Order\TaxNumber;

ihwc_test( 'TaxNumber: normalise strips separators', function () {
	assert_same( '12345676241', TaxNumber::normalize( ' 12345676-2-41 ' ) );
	assert_same( '12345676241', TaxNumber::normalize( '12345676 2 41' ) );
	assert_same( '', TaxNumber::normalize( 'abc' ) );
} );

ihwc_test( 'TaxNumber: valid checksum', function () {
	assert_true( TaxNumber::is_valid( '12345676-2-41' ) );
	assert_true( TaxNumber::is_valid( '12345676241' ) );
} );

ihwc_test( 'TaxNumber: bad checksum, length and format', function () {
	assert_false( TaxNumber::is_valid( '12345678-2-41' ) );
	assert_false( TaxNumber::is_valid( '1234567-2-41' ) );
	assert_false( TaxNumber::is_valid( '' ) );
	assert_false( TaxNumber::is_valid( 'ATU12345678' ) );
} );

ihwc_test( 'TaxNumber: format', function () {
	assert_same( '12345676-2-41', TaxNumber::format( '12345676241' ) );
	assert_same( 'garbage', TaxNumber::format( 'garbage' ) );
} );

ihwc_test( 'TaxNumber: foreign prefixes', function () {
	assert_true( TaxNumber::is_foreign( 'ATU12345678' ) );
	assert_true( TaxNumber::is_foreign( 'de123456789' ) );
	assert_false( TaxNumber::is_foreign( 'HU12345676' ) );
	assert_false( TaxNumber::is_foreign( '12345676-2-41' ) );
} );
