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

	/** Sends a form's answers. Rejects with a message to show and, when one box is the problem, its name. */
	function send( url, data ) {
		var headers = { 'Content-Type': 'application/json' };
		if ( window.yeffoprintGiveaway.nonce ) {
			headers[ 'X-WP-Nonce' ] = window.yeffoprintGiveaway.nonce;
		}
		return fetch( url, { method: 'POST', credentials: 'same-origin', headers: headers, body: JSON.stringify( data ) } ).then( function ( response ) {
			return response.json().then( function ( answer ) {
				if ( ! response.ok ) {
					throw Object.assign( new Error( answer.message ), { field: answer.data && answer.data.field } );
				}
			} );
		} ).catch( function ( error ) {
			throw error instanceof TypeError || error instanceof SyntaxError || ! error.message ? new Error( 'Something went wrong. Please check your connection and try again.' ) : error;
		} );
	}

	// A winner's shipping details (blocks/giveaway/prize.php).
	var claim = document.querySelector( '[data-gw-claim]' );
	if ( claim ) {
		claim.addEventListener( 'submit', function ( e ) {
			e.preventDefault();
			var claimButton = claim.querySelector( '[type="submit"]' );
			var claimLabel = claimButton.textContent;
			var claimError = claim.querySelector( '[data-gw-error]' );
			var data = { agree: claim.elements.agree.checked };
			claim.querySelectorAll( '.yp-gw__f input, .yp-gw__f select' ).forEach( function ( input ) {
				data[ input.name ] = input.value.trim();
				input.removeAttribute( 'aria-invalid' );
			} );
			claimError.hidden = true;
			claimButton.disabled = true;
			claimButton.textContent = 'Sending…';
			send( window.yeffoprintGiveaway.claimUrl, data ).then( function () {
				var done = document.querySelector( '[data-gw-claimed]' );
				document.querySelector( '[data-gw-claim-intro]' ).hidden = true;
				claim.parentNode.hidden = true;
				done.hidden = false;
				done.focus();
				window.scrollTo( 0, 0 );
			} ).catch( function ( error ) {
				claimError.textContent = error.message;
				claimError.hidden = false;
				claimButton.disabled = false;
				claimButton.textContent = claimLabel;
				var field = error.field && claim.elements[ error.field ];
				if ( field ) {
					field.setAttribute( 'aria-invalid', 'true' );
					field.focus();
				}
			} );
		} );
	}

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

		button.disabled = true;
		button.textContent = 'Sending…';
		send( window.yeffoprintGiveaway.enterUrl, {
			name: f.name.value.trim(),
			email: f.email.value.trim(),
			website: f.website.value,
			agree: true,
			all_weeks: !! ( f.all_weeks && f.all_weeks.checked ),
			news: f.news.checked,
			yp_t: Date.now() - opened
		} ).then( function () {
			sent.querySelector( '[data-gw-to]' ).textContent = f.email.value.trim();
			form.hidden = true;
			sent.hidden = false;
			sent.focus();
		} ).catch( function ( error ) {
			fail( error.message );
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
