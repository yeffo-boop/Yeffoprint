/** The /giveaway/ page: countdown and entry form (blocks/giveaway). */
( function () {
	'use strict';

	var opened = Date.now();

	var clock = document.querySelector( '[data-gw-left]' );
	if ( clock ) {
		var ends = opened + Number( clock.getAttribute( 'data-gw-left' ) ) * 1000;
		var tick = function () {
			var left = Math.max( 0, Math.floor( ( ends - Date.now() ) / 60000 ) );
			clock.querySelector( '[data-gw-d]' ).textContent = Math.floor( left / 1440 );
			clock.querySelector( '[data-gw-h]' ).textContent = Math.floor( left % 1440 / 60 );
			clock.querySelector( '[data-gw-m]' ).textContent = left % 60;
			if ( Date.now() >= ends ) {
				window.clearInterval( timer );
				window.location.reload(); // The next week opens.
			}
		};
		var timer = window.setInterval( tick, 5000 );
		tick();
	}

	var picks = document.querySelectorAll( '[data-gw-pick]' );
	picks.forEach( function ( pick ) {
		pick.addEventListener( 'click', function () {
			document.querySelector( '[data-gw-pic]' ).classList.toggle( 'is-second', '1' === pick.getAttribute( 'data-gw-pick' ) );
			picks.forEach( function ( other ) {
				other.setAttribute( 'aria-pressed', String( other === pick ) );
			} );
		} );
	} );

	var form = document.querySelector( '[data-gw-form]' );
	if ( ! form ) {
		return;
	}
	var button = form.querySelector( '[type="submit"]' );
	var label = button.textContent;
	var errorEl = form.querySelector( '[data-gw-error]' );
	var sent = document.querySelector( '[data-gw-sent]' );

	function fail( message, field ) {
		errorEl.textContent = message;
		errorEl.hidden = false;
		if ( field ) {
			field.focus();
		}
	}

	form.addEventListener( 'submit', function ( e ) {
		e.preventDefault();
		var f = form.elements;
		errorEl.hidden = true;
		if ( ! f.name.value.trim() ) {
			return fail( 'Please enter your first name.', f.name );
		}
		if ( ! f.email.value.trim() || ! f.email.checkValidity() ) {
			return fail( 'Please enter a valid email address.', f.email );
		}
		if ( ! f.agree.checked ) {
			return fail( 'Please tick the box to say you’re 18 or older, live in the US and agree to the rules.', f.agree );
		}

		var headers = { 'Content-Type': 'application/json' };
		if ( window.yeffoprintGiveaway.nonce ) {
			headers[ 'X-WP-Nonce' ] = window.yeffoprintGiveaway.nonce;
		}
		button.disabled = true;
		button.textContent = 'Sending…';
		fetch( window.yeffoprintGiveaway.enterUrl, {
			method: 'POST',
			headers: headers,
			body: JSON.stringify( {
				name: f.name.value.trim(),
				email: f.email.value.trim(),
				website: f.website.value,
				agree: true,
				all_weeks: !! ( f.all_weeks && f.all_weeks.checked ),
				news: f.news.checked,
				yp_t: Date.now() - opened
			} )
		} ).then( function ( response ) {
			return response.json().then( function ( data ) {
				if ( ! response.ok ) {
					throw new Error( data.message );
				}
			} );
		} ).then( function () {
			sent.querySelector( '[data-gw-to]' ).textContent = f.email.value.trim();
			form.hidden = true;
			sent.hidden = false;
			sent.focus();
		} ).catch( function ( error ) {
			fail( error instanceof TypeError || error instanceof SyntaxError || ! error.message ? 'Something went wrong. Please check your connection and try again.' : error.message );
		} ).then( function () {
			button.disabled = false;
			button.textContent = label;
		} );
	} );

	sent.querySelector( '[data-gw-again]' ).addEventListener( 'click', function () {
		sent.hidden = true;
		form.hidden = false;
		form.elements.email.focus();
	} );
}() );
