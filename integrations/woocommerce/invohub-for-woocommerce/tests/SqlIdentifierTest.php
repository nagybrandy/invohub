<?php
// WordPress.org Plugin Check: table names go through the %i placeholder, never string interpolation.
ihwc_test( 'SQL: no table name interpolated into a query string', function () {
	foreach ( array( 'src/Log/LogTable.php', 'uninstall.php' ) as $rel ) {
		$src = file_get_contents( IHWC_PLUGIN_DIR . $rel );
		assert_same( 0, preg_match( '/"(SELECT|DELETE|DROP|UPDATE|INSERT)[^"]*\{?\$/i', $src ), $rel );
	}
} );
