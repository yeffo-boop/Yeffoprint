/**
 * Address + shipping-method step on the classic "Pay for order" page
 * (class-order-pay-address.php): shows/hides the billing fields, only
 * offers shipping methods that fit the shipping country (domestic ones
 * for the store's own country, international ones everywhere else), and
 * refreshes the totals table and the amount in the Venmo and Zelle
 * instructions when one is picked or the Express box is ticked. The card-surcharge
 * script (pay-order-surcharge.js) is then re-run by re-firing the checked
 * payment radio's change event, so its fee is sized from the new total.
 * Also saves the address and phone once they're complete, and keeps the
 * Venmo and Zelle details hidden until then: those customers can pay from
 * here without pressing "Pay for order".
 * No build step, matching the rest of this codebase's JS.
 */
( function ( $ ) {
	'use strict';

	var settings = window.yeffoprintPayOrderAddress;
	var root     = document.querySelector( '[data-yp-pay-address]' );

	if ( ! settings || ! root ) {
		return;
	}

	var billToggle   = root.querySelector( '[data-yp-bill-toggle]' );
	var billingBlock = root.querySelector( '[data-yp-billing-fields]' );

	if ( billToggle && billingBlock ) {
		billToggle.addEventListener( 'change', function () {
			billingBlock.hidden = ! billToggle.checked;
		} );
	}

	var orderKey = new URLSearchParams( window.location.search ).get( 'key' ) || '';
	var saves    = 0;

	/** Shows what's missing in place of the Venmo and Zelle details, or the details when nothing is. */
	function showMissing( errors ) {
		document.querySelectorAll( '.yp-blocks-payment-handle' ).forEach( function ( details ) {
			var box  = details.parentNode;
			var note = box.querySelector( '[data-yp-pay-missing]' );
			if ( ! note ) {
				note = document.createElement( 'div' );
				note.className = 'yp-pay-missing';
				note.setAttribute( 'data-yp-pay-missing', '' );
				note.setAttribute( 'role', 'status' );
				box.insertBefore( note, details );
			}
			note.textContent = '';
			if ( errors.length ) {
				var title = document.createElement( 'strong' );
				title.textContent = settings.missingTitle;
				note.appendChild( title );
				errors.forEach( function ( error ) {
					var line = document.createElement( 'p' );
					line.textContent = error;
					note.appendChild( line );
				} );
			}
			note.hidden = ! errors.length;
			box.classList.toggle( 'yp-pay-waiting', errors.length > 0 );
		} );
	}

	function saveAddress() {
		var turn = ++saves;
		var body = new URLSearchParams( {
			action: 'yeffoprint_pay_order_address',
			nonce: settings.nonce,
			order_id: settings.orderId,
			order_key: orderKey
		} );
		root.querySelectorAll( 'input[name], select[name]' ).forEach( function ( field ) {
			if ( ( 'checkbox' !== field.type && 'radio' !== field.type ) || field.checked ) {
				body.append( field.name, field.value );
			}
		} );

		window.fetch( settings.ajaxUrl, {
			method: 'POST',
			credentials: 'same-origin',
			headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
			body: body.toString()
		} )
			.then( function ( response ) { return response.json(); } )
			.then( function ( json ) {
				if ( turn === saves ) {
					showMissing( json && json.success && json.data && json.data.errors ? json.data.errors : [] );
				}
			} )
			.catch( function () {
				// Never keep the payment details from them over a lost request.
				if ( turn === saves ) {
					showMissing( [] );
				}
			} );
	}

	var saveTimer = null;
	function saveSoon() {
		window.clearTimeout( saveTimer );
		// Autofill changes many boxes at once.
		saveTimer = window.setTimeout( saveAddress, 400 );
	}
	// jQuery's change event also covers WooCommerce's country and state dropdowns.
	if ( $ ) {
		$( root ).on( 'change', 'input, select', saveSoon );
	} else {
		root.addEventListener( 'change', saveSoon );
	}
	// After the shipping options below have settled on a pick.
	saveSoon();

	var shippingBlock = root.querySelector( '[data-yp-pay-shipping]' );
	var expressBox    = root.querySelector( 'input[name="yp_pay_express"]' );
	if ( ! shippingBlock && ! expressBox ) {
		return;
	}

	var emptyNote = shippingBlock ? shippingBlock.querySelector( '[data-yp-shipping-empty]' ) : null;
	var tfoot     = document.querySelector( 'table.shop_table tfoot' );

	function country() {
		var field = document.getElementById( 'shipping_country' );
		return field ? String( field.value || '' ).toUpperCase() : '';
	}

	function regionFits( region ) {
		var current = country();
		if ( ! current || 'any' === region ) {
			return true;
		}
		return ( current === settings.domesticCountry ) === ( 'domestic' === region );
	}

	var sending = false;
	var pending = null;

	/** The "Please send $X" line under Venmo and Zelle. */
	function showAmount( html ) {
		document.querySelectorAll( '.yp-pay-amount' ).forEach( function ( amount ) {
			amount.innerHTML = html;
		} );
	}

	// Always sends the page's current shipping pick and Express choice,
	// so a queued call never replays a stale one.
	function sync() {
		if ( sending ) {
			pending = true;
			return;
		}
		sending = true;
		pending = null;
		// Never leave the old amount up while the new one is worked out.
		showAmount( '…' );

		var fields = {
			action: 'yeffoprint_pay_order_shipping',
			nonce: settings.nonce,
			order_id: settings.orderId,
			order_key: orderKey,
			country: country()
		};
		if ( shippingBlock ) {
			fields.option = checkedOption();
		}
		if ( expressBox ) {
			fields.express = expressBox.checked ? '1' : '0';
		}
		var body = new URLSearchParams( fields );

		window.fetch( settings.ajaxUrl, {
			method: 'POST',
			credentials: 'same-origin',
			headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
			body: body.toString()
		} )
			.then( function ( response ) { return response.json(); } )
			.then( function ( json ) {
				if ( ! json || ! json.success || ! json.data ) {
					showAmount( settings.amountUnknown );
					return;
				}
				if ( tfoot && 'string' === typeof json.data.totalsHtml ) {
					tfoot.innerHTML = json.data.totalsHtml;
				}
				showAmount( json.data.amountHtml );
				// Re-size the card fee from the new total.
				var checkedPayment = document.querySelector( '.wc_payment_methods input[name="payment_method"]:checked' );
				if ( checkedPayment ) {
					checkedPayment.dispatchEvent( new Event( 'change' ) );
				}
			} )
			.catch( function () {
				// Only the live preview is lost; the pick is still
				// validated and applied when the form is submitted.
				showAmount( settings.amountUnknown );
			} )
			.finally( function () {
				sending = false;
				if ( null !== pending ) {
					pending = null;
					sync();
				}
			} );
	}

	function checkedOption() {
		if ( ! shippingBlock ) {
			return '';
		}
		var checked = shippingBlock.querySelector( 'input[name="yp_pay_shipping"]:checked' );
		return checked ? checked.value : '';
	}

	function filterOptions( sendChange ) {
		if ( ! shippingBlock ) {
			return;
		}
		var visible     = 0;
		var lostChecked = false;

		shippingBlock.querySelectorAll( '[data-yp-region]' ).forEach( function ( row ) {
			var fits  = regionFits( row.getAttribute( 'data-yp-region' ) );
			var radio = row.querySelector( 'input' );
			row.hidden = ! fits;
			if ( fits ) {
				visible++;
			} else if ( radio.checked ) {
				radio.checked = false;
				lostChecked = true;
			}
		} );

		// One option left for this country: pick it for them.
		var visibleRadios = shippingBlock.querySelectorAll( '[data-yp-region]:not([hidden]) input' );
		if ( 1 === visibleRadios.length && ! visibleRadios[ 0 ].checked ) {
			visibleRadios[ 0 ].checked = true;
			lostChecked = true;
		}

		if ( emptyNote ) {
			emptyNote.hidden = visible > 0;
		}

		if ( sendChange && lostChecked ) {
			sync();
		}
	}

	if ( shippingBlock ) {
		shippingBlock.querySelectorAll( 'input[name="yp_pay_shipping"]' ).forEach( function ( radio ) {
			radio.addEventListener( 'change', sync );
		} );
	}

	if ( expressBox ) {
		expressBox.addEventListener( 'change', sync );
	}

	// WooCommerce's country dropdown is a selectWoo widget, which fires
	// jQuery change events rather than native ones.
	if ( $ ) {
		$( document.body ).on( 'change', '#shipping_country', function () {
			filterOptions( true );
		} );
	} else {
		var countryField = document.getElementById( 'shipping_country' );
		if ( countryField ) {
			countryField.addEventListener( 'change', function () { filterOptions( true ); } );
		}
	}

	filterOptions( true );
} )( window.jQuery );
