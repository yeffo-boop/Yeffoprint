/**
 * Address + shipping-method step on the classic "Pay for order" page
 * (class-order-pay-address.php): shows/hides the billing fields, asks the
 * server for the shipping options and live prices whenever the shipping
 * address changes, and refreshes the totals table and the amount in the
 * Venmo and Zelle instructions when one is picked or the Express box is
 * ticked. The card-surcharge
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
	var sending  = false;
	var pending  = null;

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
		// The shipping options are being worked out; sync() saves after.
		if ( sending ) {
			return;
		}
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

	var shippingBlock = root.querySelector( '[data-yp-pay-shipping]' );
	var expressBox    = root.querySelector( 'input[name="yp_pay_express"]' );
	var saveTimer     = null;
	var syncTimer     = null;
	function saveSoon() {
		window.clearTimeout( saveTimer );
		// Autofill changes many boxes at once.
		saveTimer = window.setTimeout( saveAddress, 400 );
	}
	/** A change to where it ships can change the shipping prices, so those come first. */
	function changed( event ) {
		var name = event.target.name || '';
		if ( shippingBlock && /^shipping_(country|state|postcode|city|address_1|address_2)$/.test( name ) ) {
			window.clearTimeout( syncTimer );
			syncTimer = window.setTimeout( sync, 400 );
		} else if ( 'yp_pay_shipping' === name ) {
			sync();
		} else {
			saveSoon();
		}
	}
	// jQuery's change event also covers WooCommerce's country and state dropdowns.
	if ( $ ) {
		$( root ).on( 'change', 'input, select', changed );
	} else {
		root.addEventListener( 'change', changed );
	}
	saveSoon();

	if ( ! shippingBlock && ! expressBox ) {
		return;
	}

	var optionsBox = shippingBlock ? shippingBlock.querySelector( '[data-yp-shipping-options]' ) : null;
	var tfoot      = document.querySelector( 'table.shop_table tfoot' );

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
			order_key: orderKey
		};
		if ( optionsBox ) {
			fields.yp_pay_shipping = checkedOption();
			root.querySelectorAll( 'input[name^="shipping_"], select[name^="shipping_"]' ).forEach( function ( field ) {
				fields[ field.name ] = field.value;
			} );
			optionsBox.classList.add( 'is-loading' );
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
				// Unless they changed something while this was on its way: the
				// next answer is already coming.
				if ( optionsBox && null === pending && 'string' === typeof json.data.optionsHtml ) {
					showOptions( json.data.optionsHtml );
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
					return;
				}
				if ( optionsBox ) {
					optionsBox.classList.remove( 'is-loading' );
				}
				saveSoon();
			} );
	}

	/** Swaps the list in, keeping the keyboard on the option it was on. */
	function showOptions( html ) {
		var active  = document.activeElement;
		var focused = active && 'yp_pay_shipping' === active.name ? active.value : null;
		optionsBox.innerHTML = html;
		if ( null !== focused ) {
			optionsBox.querySelectorAll( 'input[name="yp_pay_shipping"]' ).forEach( function ( radio ) {
				if ( radio.value === focused ) {
					radio.focus( { preventScroll: true } );
				}
			} );
		}
	}

	function checkedOption() {
		var checked = optionsBox.querySelector( 'input[name="yp_pay_shipping"]:checked' );
		return checked ? checked.value : '';
	}

	if ( expressBox ) {
		expressBox.addEventListener( 'change', sync );
	}

	// Pick the only option for them, or bring an earlier pick up to date.
	if ( optionsBox && ( checkedOption() || 1 === optionsBox.querySelectorAll( 'input[name="yp_pay_shipping"]' ).length ) ) {
		sync();
	}
} )( window.jQuery );
