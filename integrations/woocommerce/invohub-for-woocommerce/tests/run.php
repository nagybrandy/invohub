<?php
/**
 * Runs every *Test.php in this directory.  Usage: php tests/run.php
 */

error_reporting( E_ALL );
set_error_handler(
	function ( $no, $str, $file, $line ) {
		throw new ErrorException( $str, 0, $no, $file, $line );
	}
);

define( 'IHWC_PLUGIN_DIR', dirname( __DIR__ ) . '/' );
define( 'IHWC_FIXTURES_DIR', dirname( __DIR__, 2 ) . '/tests/fixtures/' );

require __DIR__ . '/harness.php';
require IHWC_PLUGIN_DIR . 'src/autoload.php';

foreach ( glob( __DIR__ . '/*Test.php' ) as $file ) {
	echo basename( $file ) . "\n";
	require $file;
}

exit( ihwc_run_all() );
