<?php
// WordPress.org review: every shipped PHP file must refuse direct web access.
ihwc_test( 'Direct access: every shipped PHP file exits without ABSPATH', function () {
	$files = array( IHWC_PLUGIN_DIR . 'invohub-for-woocommerce.php' );
	$it    = new RecursiveIteratorIterator( new RecursiveDirectoryIterator( IHWC_PLUGIN_DIR . 'src' ) );
	foreach ( $it as $f ) {
		if ( 'php' === $f->getExtension() ) {
			$files[] = $f->getPathname();
		}
	}
	foreach ( $files as $file ) {
		$ok = preg_match( "/^defined\\( 'ABSPATH' \\) \\|\\| exit;$/m", file_get_contents( $file ) );
		assert_same( 1, $ok, basename( $file ) );
	}
} );

ihwc_test( 'Direct access: uninstall.php only runs from the uninstaller', function () {
	assert_same( 1, preg_match( "/defined\\( 'WP_UNINSTALL_PLUGIN' \\)/", file_get_contents( IHWC_PLUGIN_DIR . 'uninstall.php' ) ) );
} );
