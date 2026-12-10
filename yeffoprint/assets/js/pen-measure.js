/**
 * YeffoWraps pen measurement form (templates/pen-measurements.html).
 * Posts to yeffoprint-core/v1/pen-measurements with the page's ?k= key
 * (yeffoprint-core class-pen-measurements.php).
 */
( function () {
	'use strict';

	var cfg  = window.yeffoprintPenMeasure || {};
	var root = document.getElementById( 'yp-pen-measure' );
	if ( ! root ) {
		return;
	}

	var form     = root.querySelector( '[data-yp-pm-form]' );
	var model    = form.querySelector( '#yp-pm-model' );
	var otherBox = form.querySelector( '[data-yp-pm-other]' );
	var photos   = form.querySelector( '[data-yp-pm-photos]' );
	var thumbs   = form.querySelector( '[data-yp-pm-thumbs]' );
	var errorEl  = form.querySelector( '[data-yp-pm-error]' );
	var submit   = form.querySelector( '[data-yp-pm-submit]' );
	var done     = root.querySelector( '[data-yp-pm-done]' );
	var opened   = Date.now();
	var key      = new URLSearchParams( window.location.search ).get( 'k' ) || '';

	// Only a signed-in admin gets shareUrl: show the link to send out.
	if ( cfg.shareUrl ) {
		var share = root.querySelector( '[data-yp-pm-share]' );
		var input = share.querySelector( '[data-yp-pm-share-url]' );
		input.value  = cfg.shareUrl;
		share.hidden = false;
		share.querySelector( '[data-yp-pm-copy]' ).addEventListener( 'click', function ( e ) {
			var btn = e.currentTarget;
			var ok  = function () {
				btn.textContent = 'Copied!';
				setTimeout( function () { btn.textContent = 'Copy link'; }, 2000 );
			};
			if ( navigator.clipboard ) {
				navigator.clipboard.writeText( cfg.shareUrl ).then( ok, function () { input.select(); } );
			} else {
				input.select();
				document.execCommand( 'copy' );
				ok();
			}
		} );
	}

	model.addEventListener( 'change', function () {
		otherBox.hidden = 'other' !== model.value;
		if ( ! otherBox.hidden ) {
			otherBox.querySelector( 'input' ).focus();
		}
	} );

	photos.addEventListener( 'change', function () {
		thumbs.innerHTML = '';
		Array.prototype.slice.call( photos.files, 0, 4 ).forEach( function ( file ) {
			var img = document.createElement( 'img' );
			img.alt = file.name;
			img.src = URL.createObjectURL( file );
			thumbs.appendChild( img );
		} );
	} );

	function showError( text, focusEl ) {
		errorEl.textContent = text;
		errorEl.hidden      = false;
		if ( focusEl ) {
			focusEl.focus();
		}
	}

	form.addEventListener( 'submit', function ( e ) {
		e.preventDefault();
		errorEl.hidden = true;

		if ( ! model.value ) {
			return showError( 'Please pick which pen you measured.', model );
		}
		var other = form.querySelector( '#yp-pm-model-other' );
		if ( 'other' === model.value && ! other.value.trim() ) {
			return showError( 'Please type in the name of the pen.', other );
		}

		var filled = 0;
		var bad    = null;
		form.querySelectorAll( '.yp-pm__mm input' ).forEach( function ( input ) {
			var v = input.value.trim().replace( ',', '.' );
			input.classList.remove( 'is-invalid' );
			if ( '' === v ) {
				return;
			}
			if ( isNaN( Number( v ) ) || Number( v ) < 0 || Number( v ) > 500 ) {
				input.classList.add( 'is-invalid' );
				bad = bad || input;
				return;
			}
			filled++;
		} );
		if ( bad ) {
			return showError( 'Please enter numbers in millimeters, like 15.4.', bad );
		}
		if ( ! filled ) {
			return showError( 'Please fill in at least one measurement.', form.querySelector( '#yp-pm-a' ) );
		}
		if ( photos.files.length > 4 ) {
			return showError( 'Please pick 4 photos or fewer.', photos );
		}
		var name = form.querySelector( '#yp-pm-name' );
		if ( ! name.value.trim() ) {
			return showError( 'Please enter your name.', name );
		}

		var data = new FormData( form );
		data.append( 'k', key );
		data.append( 'yp_t', String( Date.now() - opened ) );

		submit.disabled    = true;
		submit.textContent = 'Sending…';

		var headers = {};
		if ( cfg.nonce ) {
			headers[ 'X-WP-Nonce' ] = cfg.nonce;
		}

		fetch( cfg.restUrl + 'pen-measurements', { method: 'POST', body: data, headers: headers, credentials: 'same-origin' } )
			.then( function ( res ) {
				return res.json().catch( function () { return {}; } ).then( function ( body ) {
					if ( ! res.ok ) {
						throw new Error( body.message || 'Something went wrong. Please try again.' );
					}
					return body;
				} );
			} )
			.then( function ( body ) {
				var couponBox = root.querySelector( '[data-yp-pm-coupon]' );
				if ( body && body.coupon ) {
					var codeBtn = couponBox.querySelector( '[data-yp-pm-coupon-code]' );
					codeBtn.textContent = body.coupon;
					couponBox.querySelector( '[data-yp-pm-coupon-pct]' ).textContent = ( body.percent || 50 ) + '%';
					couponBox.querySelector( '[data-yp-pm-coupon-exp]' ).textContent = body.expires || '';
					couponBox.hidden = false;
				} else {
					couponBox.hidden = true;
				}
				form.hidden = true;
				done.hidden = false;
				done.focus();
				window.scrollTo( { top: root.offsetTop - 80, behavior: 'smooth' } );
			} )
			.catch( function ( err ) {
				showError( err.message || 'Something went wrong. Please try again.' );
			} )
			.then( function () {
				submit.disabled    = false;
				submit.textContent = 'Send measurements';
			} );
	} );

	root.querySelector( '[data-yp-pm-coupon-code]' ).addEventListener( 'click', function ( e ) {
		var btn  = e.currentTarget;
		var code = btn.textContent;
		if ( navigator.clipboard && code ) {
			navigator.clipboard.writeText( code ).then( function () {
				btn.setAttribute( 'data-copied', '' );
				setTimeout( function () { btn.removeAttribute( 'data-copied' ); }, 2000 );
			} );
		}
	} );

	root.querySelector( '[data-yp-pm-again]' ).addEventListener( 'click', function () {
		var keep = {
			name: form.querySelector( '#yp-pm-name' ).value,
			email: form.querySelector( '#yp-pm-email' ).value
		};
		form.reset();
		form.querySelector( '#yp-pm-name' ).value  = keep.name;
		form.querySelector( '#yp-pm-email' ).value = keep.email;
		thumbs.innerHTML = '';
		otherBox.hidden  = true;
		opened           = Date.now();
		done.hidden      = true;
		form.hidden      = false;
		model.focus();
	} );
}() );
