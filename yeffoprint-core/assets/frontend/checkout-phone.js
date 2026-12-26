/**
 * Checks the phone number on the block checkout when the customer leaves
 * the box (class-checkout-phone-required.php): a good one is rewritten
 * the way carriers read it, a bad one shows a message under the box and
 * holds Place Order. The server checks again before payment, so nothing
 * here has to succeed.
 */
( function () {
	'use strict';

	var settings = window.yeffoprintCheckoutPhone;
	if ( ! settings || ! window.wp || ! window.wp.data ) {
		return;
	}

	var CART       = 'wc/store/cart';
	var VALIDATION = 'wc/store/validation';
	var last       = { shipping: '', billing: '' };

	function address( type ) {
		var store = window.wp.data.select( CART );
		var data  = store ? store.getCustomerData() : null;
		return ( data && data[ type + 'Address' ] ) || {};
	}

	function check( type ) {
		var now = address( type );
		var key = ( now.country || '' ) + '|' + ( now.phone || '' );
		if ( ! now.phone || ! now.country || key === last[ type ] || ! document.getElementById( type + '-phone' ) ) {
			return;
		}
		last[ type ] = key;

		window.fetch( settings.url, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify( { phone: now.phone, country: now.country } )
		} ).then( function ( response ) {
			return response.ok ? response.json() : null;
		} ).then( function ( result ) {
			var current = address( type );
			// They kept typing: the next check covers it.
			if ( ! result || current.phone !== now.phone || current.country !== now.country ) {
				return;
			}
			var id     = type + '_phone';
			var errors = {};
			if ( null === result.phone ) {
				errors[ id ] = { message: result.message, hidden: false };
				window.wp.data.dispatch( VALIDATION ).setValidationErrors( errors );
				return;
			}
			window.wp.data.dispatch( VALIDATION ).clearValidationError( id );
			if ( result.phone !== now.phone ) {
				last[ type ] = now.country + '|' + result.phone;
				window.wp.data.dispatch( CART )[ 'shipping' === type ? 'setShippingAddress' : 'setBillingAddress' ]( Object.assign( {}, current, { phone: result.phone } ) );
			}
		} ).catch( function () {
			last[ type ] = '';
		} );
	}

	document.addEventListener( 'focusout', function ( event ) {
		var match = event.target && /^(shipping|billing)-(phone|country)$/.exec( event.target.id || '' );
		if ( match ) {
			// After WooCommerce's own blur check, which clears the box's message.
			window.setTimeout( function () { check( match[ 1 ] ); }, 50 );
		}
	} );
} )();
