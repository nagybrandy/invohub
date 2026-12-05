/* InvoHub for WooCommerce - classic checkout company fields. Vanilla JS, no secrets. */
( function () {
	'use strict';
	var cfg = window.invohubCheckout;
	if ( ! cfg ) { return; }

	var W = [ 9, 7, 3, 1, 9, 7, 3 ];
	function localValid( raw ) {
		if ( /[^0-9\s-]/.test( raw ) ) { return false; }
		var d = raw.replace( /\D+/g, '' );
		if ( d.length !== 11 ) { return false; }
		var sum = 0;
		for ( var i = 0; i < 7; i++ ) { sum += W[ i ] * Number( d.charAt( i ) ); }
		return ( ( 10 - ( sum % 10 ) ) % 10 ) === Number( d.charAt( 7 ) );
	}
	function foreign( raw ) {
		return /^[A-Za-z]{2}/.test( raw.trim() ) && ! /^hu/i.test( raw.trim() );
	}
	function $( id ) { return document.getElementById( id ); }

	var timer = null;
	var seq = 0;

	function status( text ) {
		var el = $( 'invohub-lookup-status' );
		if ( el ) { el.textContent = text || ''; }
	}
	function fill( id, value ) {
		var el = $( id );
		if ( el && value ) { el.value = value; el.dispatchEvent( new Event( 'change', { bubbles: true } ) ); }
	}

	function lookup( raw ) {
		var mine = ++seq;
		status( cfg.text.checking );
		var body = new URLSearchParams();
		body.append( 'tax_number', raw );
		body.append( 'nonce', cfg.nonce );
		fetch( cfg.url, { method: 'POST', credentials: 'same-origin', body: body } )
			.then( function ( r ) { return r.json(); } )
			.then( function ( data ) {
				if ( mine !== seq ) { return; }
				if ( data.status === 'valid' ) {
					if ( data.name ) {
						fill( 'invohub_company_name', data.name );
						fill( 'billing_company', data.name );
						fill( 'billing_postcode', data.zip );
						fill( 'billing_city', data.city );
						fill( 'billing_address_1', data.address );
						status( cfg.text.valid );
					} else {
						status( cfg.text.validNoDetail );
					}
				} else if ( data.status === 'invalid' ) {
					status( cfg.text.invalid );
				} else if ( data.status === 'notFound' ) {
					status( cfg.text.notFound );
				} else if ( data.status === 'foreign' ) {
					status( cfg.text.foreign );
				} else {
					status( cfg.text.unavailable );
				}
			} )
			.catch( function () { if ( mine === seq ) { status( cfg.text.unavailable ); } } );
	}

	function onTax() {
		var input = $( 'invohub_tax_number' );
		if ( ! input ) { return; }
		var raw = input.value.trim();
		clearTimeout( timer );
		seq++;
		if ( raw === '' ) { status( '' ); return; }
		if ( /^hu\s*\d{8}$/i.test( raw ) ) { status( cfg.text.euHu ); return; }
		if ( foreign( raw ) ) { status( cfg.text.foreign ); return; }
		if ( ! localValid( raw ) ) { status( cfg.text.invalid ); return; }
		// Debounced 600 ms; only a locally valid number is sent.
		timer = setTimeout( function () { lookup( raw ); }, 600 );
	}

	document.addEventListener( 'DOMContentLoaded', function () {
		var box = $( 'invohub_is_company' );
		var detail = $( 'invohub-company-detail' );
		var tax = $( 'invohub_tax_number' );
		if ( box && detail ) {
			var sync = function () { detail.hidden = ! box.checked; };
			box.addEventListener( 'change', sync );
			sync();
		}
		if ( tax ) { tax.addEventListener( 'input', onTax ); }
	} );
}() );
