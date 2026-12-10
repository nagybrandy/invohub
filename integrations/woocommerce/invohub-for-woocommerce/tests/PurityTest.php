<?php
// The pure classes must never call WordPress or WooCommerce.
foreach ( array( 'Order/PayloadBuilder.php', 'Order/TaxNumber.php', 'Sync/Backoff.php', 'Sync/Staleness.php', 'Api/Result.php', 'Customer/InvoiceAccess.php', 'Customer/InvoiceLinkState.php', 'Checkout/CompanyFieldsValidator.php', 'Checkout/Throttle.php', 'Checkout/LookupResponse.php', 'Sync/DraftOutcome.php', 'Sync/DraftSelection.php', 'Sync/RefundPayload.php', 'Sync/RefundRetry.php', 'Sync/SendGate.php', 'Checkout/ClientIp.php' ) as $rel ) {
	ihwc_test(
		'Purity: ' . $rel . ' has no WP/WC calls',
		function () use ( $rel ) {
			$src = file_get_contents( IHWC_PLUGIN_DIR . 'src/' . $rel );
			// Strip comments so docblocks may mention WordPress.
			$src = preg_replace( '#/\*.*?\*/#s', '', $src );
			$src = preg_replace( '#^\s*//.*$#m', '', $src );
			assert_same( 0, preg_match( '/\b(wp_|get_option|update_option|apply_filters|do_action|add_action|add_filter|esc_[a-z]+|sanitize_[a-z_]+|wc_[a-z_]+|__|_e|_x)\s*\(|\bWC_[A-Za-z_]+|\bWP_[A-Za-z_]+|\$wpdb/', $src ) );
		}
	);
}

ihwc_test( 'Compat: no PHP 8-only syntax in the plugin sources', function () {
	$it = new RecursiveIteratorIterator( new RecursiveDirectoryIterator( IHWC_PLUGIN_DIR . 'src' ) );
	foreach ( $it as $f ) {
		if ( 'php' !== $f->getExtension() ) {
			continue;
		}
		$src = preg_replace( '#/\*.*?\*/#s', '', file_get_contents( $f->getPathname() ) );
		assert_same( 0, preg_match( '/^\s*(enum|readonly)\b|\bmatch\s*\(\s*\$|\bfn\s*\(|\?->/m', $src ), $f->getFilename() );
	}
} );
