/**
 * Keeps the "You're $45.00 away from free shipping" bar on the cart and
 * checkout pages in step with the cart. The server draws it first
 * (class-free-shipping-bar.php); the cart and checkout blocks then change
 * the cart without a page load, so this reads their store and redraws
 * the text and the fill. Amount = items subtotal minus discounts, the
 * same way WooCommerce's Free shipping method measures its minimum.
 */
( function () {
	'use strict';

	var bars = document.querySelectorAll( '[data-yp-ship-bar]' );
	if ( ! bars.length || ! window.wp || ! window.wp.data ) {
		return;
	}

	function money( amount, decimals ) {
		return '$' + Number( amount ).toFixed( decimals );
	}

	function render( bar, totals, country ) {
		var min = parseFloat( bar.getAttribute( 'data-min' ) ) || 0;
		var countries = ( bar.getAttribute( 'data-countries' ) || '' ).split( ',' ).filter( Boolean );
		var ignoreDiscounts = '1' === bar.getAttribute( 'data-ignore-discounts' );
		var unit = Math.pow( 10, totals.currency_minor_unit || 2 );
		var amount = parseInt( totals.total_items, 10 ) || 0;

		if ( ! ignoreDiscounts ) {
			amount -= parseInt( totals.total_discount, 10 ) || 0;
		}
		amount = Math.max( 0, amount ) / unit;

		var hide = ! min || ( country && countries.length && countries.indexOf( country.toUpperCase() ) === -1 );
		bar.hidden = !! hide;
		if ( hide ) {
			return;
		}

		var remaining = Math.max( 0, Math.round( ( min - amount ) * 100 ) / 100 );
		var qualified = remaining <= 0;
		var text = bar.querySelector( '[data-yp-ship-bar-text]' );
		var fill = bar.querySelector( '[data-yp-ship-bar-fill]' );

		bar.classList.toggle( 'is-qualified', qualified );
		if ( text ) {
			text.innerHTML = qualified
				? '<strong>You’ve got free shipping!</strong>'
				: 'You’re <strong>' + money( remaining, 2 ) + '</strong> away from free shipping (orders over ' + money( min, min % 1 ? 2 : 0 ) + ').';
		}
		if ( fill ) {
			fill.style.width = Math.min( 100, Math.floor( amount / min * 100 ) ) + '%';
		}
	}

	var last = '';

	window.wp.data.subscribe( function () {
		var store = window.wp.data.select( 'wc/store/cart' );
		if ( ! store || ! store.getCartData ) {
			return;
		}
		var cart = store.getCartData();
		// Not loaded yet (or emptied): leave the server-drawn bar alone.
		if ( ! cart || ! cart.itemsCount ) {
			return;
		}
		var totals = store.getCartTotals();
		if ( ! totals || undefined === totals.total_items ) {
			return;
		}
		var customer = store.getCustomerData ? store.getCustomerData() : null;
		var country = customer && customer.shippingAddress ? customer.shippingAddress.country : '';
		var key = [ totals.total_items, totals.total_discount, country ].join( '|' );
		if ( key === last ) {
			return;
		}
		last = key;
		bars.forEach( function ( bar ) {
			render( bar, totals, country );
		} );
	} );
}() );
