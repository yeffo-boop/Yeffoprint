/**
 * "Upload your COA" next to label QR code boxes.
 *
 * Direct request: customers can upload the PDF of their certificate of
 * analysis while ordering, on template labels and custom labels, and
 * the label's QR code opens it.
 *
 * Works on any QR box on the page (the template page's QR field, each
 * Custom Labels row): the file goes to POST coa-files
 * (class-coa-links.php), which hands back a short link
 * (yeffodesign.com/v/CODE). That link is put in the QR box as if the
 * customer typed it, so the rest of the order (preview, cart, print
 * files) is unchanged. Boxes are found as the forms draw them, through
 * a MutationObserver; a form that fills a box in code fires "yp-sync"
 * on it so the card here follows.
 *
 * Settings arrive in window.yeffoprintCoa (functions.php).
 */
( function () {
	'use strict';

	var cfg = window.yeffoprintCoa;
	if ( ! cfg || ! cfg.restUrl || ! window.fetch || ! window.FormData ) {
		return;
	}

	var SELECTOR = '.yp-field input[type="url"], input[data-row-field="qr_url"]';
	var MAX_BYTES = 10 * 1024 * 1024;
	var NAMES_KEY = 'ypCoaNames';
	var host = String( cfg.host || '' ).replace( /^www\./i, '' ).replace( /[.*+?^${}()|[\]\\]/g, '\\$&' );
	var LINK_RE = new RegExp( '^https?://(?:www\\.)?' + host + '/v/([A-Za-z0-9]{4,10})/?$', 'i' );

	// Files picked on this page, so "View" works before the order is paid.
	var localFiles = {};

	function esc( s ) {
		return String( s == null ? '' : s ).replace( /[&<>"']/g, function ( c ) {
			return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ c ];
		} );
	}

	/* Remembered file names, so a saved draft, an edit from the cart or a reorder still shows "COA attached". */
	function names() {
		try {
			return JSON.parse( window.localStorage.getItem( NAMES_KEY ) || '{}' ) || {};
		} catch ( e ) {
			return {};
		}
	}

	function remember( code, name ) {
		try {
			var all = names();
			all[ code ] = name;
			var keys = Object.keys( all );
			while ( keys.length > 200 ) {
				delete all[ keys.shift() ];
			}
			window.localStorage.setItem( NAMES_KEY, JSON.stringify( all ) );
		} catch ( e ) {}
	}

	function codeOf( value ) {
		var m = String( value || '' ).trim().match( LINK_RE );
		return m ? m[ 1 ].toUpperCase() : '';
	}

	function displayUrl( code ) {
		return String( cfg.host || '' ).replace( /^www\./i, '' ) + '/v/' + code;
	}

	function sizeText( bytes ) {
		if ( ! bytes ) {
			return '';
		}
		return bytes >= 1048576 ? ( bytes / 1048576 ).toFixed( 1 ) + ' MB' : Math.max( 1, Math.round( bytes / 1024 ) ) + ' KB';
	}

	/** Puts a value in the QR box the way typing would, so the form saves it and redraws the preview. */
	function setValue( input, value ) {
		input.value = value;
		input.dispatchEvent( new Event( 'input', { bubbles: true } ) );
		input.dispatchEvent( new Event( 'change', { bubbles: true } ) );
	}

	function render( box, input, state ) {
		var code = codeOf( input.value );
		var known = code ? names()[ code ] : '';
		var attached = !! code && ( known !== undefined && known !== '' || localFiles[ code ] );

		input.hidden = attached;
		box.classList.toggle( 'is-attached', attached );

		if ( state && state.busy ) {
			box.innerHTML = '<p class="yp-coa__busy"><span class="yp-coa__spin" aria-hidden="true"></span>Uploading your COA&hellip;</p>';
			return;
		}

		var error = state && state.error ? '<p class="yp-coa__error" role="alert">' + esc( state.error ) + '</p>' : '';
		var picker = '<input type="file" class="yp-coa__file" accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg" hidden>';

		if ( ! attached ) {
			box.innerHTML =
				'<div class="yp-coa__offer">' +
					'<span class="yp-coa__or">or</span>' +
					'<button type="button" class="yp-coa__upload" data-coa-pick>' +
						'<svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true"><path d="M10 13V3m0 0L6 7m4-4 4 4M4 13v3h12v-3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>' +
						'Upload your COA' +
					'</button>' +
					'<small>PDF, PNG or JPG up to 10 MB. We host it and your QR code opens it.</small>' +
				'</div>' + error + picker;
			return;
		}

		var local = localFiles[ code ];
		var name = local ? local.name : known;
		var view = local ? local.url : cfg.homeUrl + 'v/' + code;
		box.innerHTML =
			'<div class="yp-coa__card">' +
				'<span class="yp-coa__icon" aria-hidden="true">' + ( /\.pdf$/i.test( name ) ? 'PDF' : 'IMG' ) + '</span>' +
				'<div class="yp-coa__info">' +
					'<b>COA attached</b>' +
					'<span class="yp-coa__name">' + esc( name ) + ( local && local.size ? ' &middot; ' + sizeText( local.size ) : '' ) + '</span>' +
					'<span class="yp-coa__link">QR code opens <b>' + esc( displayUrl( code ) ) + '</b></span>' +
				'</div>' +
				'<div class="yp-coa__actions">' +
					'<a class="yp-coa__btn" href="' + esc( view ) + '" target="_blank" rel="noopener">View</a>' +
					'<button type="button" class="yp-coa__btn" data-coa-pick>Replace</button>' +
					'<button type="button" class="yp-coa__btn is-quiet" data-coa-remove>Remove</button>' +
				'</div>' +
			'</div>' +
			'<p class="yp-coa__note">' + ( cfg.loggedIn
				? 'Need to change the file later? Swap it in My Account &rsaquo; QR Links. The printed QR code keeps working.'
				: 'After you order, you can swap the file in My Account &rsaquo; QR Links. The printed QR code keeps working.' ) + '</p>' +
			error + picker;
	}

	function upload( box, input, file ) {
		var ext = String( file.name || '' ).split( '.' ).pop().toLowerCase();
		if ( [ 'pdf', 'png', 'jpg', 'jpeg' ].indexOf( ext ) === -1 ) {
			render( box, input, { error: 'COAs can be a PDF, PNG or JPG file.' } );
			return;
		}
		if ( file.size > MAX_BYTES ) {
			render( box, input, { error: 'That file is over 10 MB. Please use a smaller PDF.' } );
			return;
		}

		render( box, input, { busy: true } );

		var fd = new FormData();
		fd.append( 'file', file );
		fd.append( 'label', String( file.name || '' ).replace( /\.[^.]+$/, '' ) );

		var headers = {};
		if ( cfg.nonce ) {
			headers[ 'X-WP-Nonce' ] = cfg.nonce;
		}

		fetch( cfg.restUrl + 'coa-files', { method: 'POST', credentials: 'same-origin', headers: headers, body: fd } )
			.then( function ( r ) {
				return r.json().catch( function () { return {}; } ).then( function ( d ) {
					if ( ! r.ok || ! d.link ) {
						throw new Error( ( d && d.message ) || 'Couldn’t upload your COA. Please try again.' );
					}
					return d.link;
				} );
			} )
			.then( function ( link ) {
				var code = String( link.code ).toUpperCase();
				var name = ( link.file && link.file.name ) || file.name;
				remember( code, name );
				localFiles[ code ] = { name: name, size: file.size, url: window.URL && URL.createObjectURL ? URL.createObjectURL( file ) : cfg.homeUrl + 'v/' + code };
				setValue( input, link.qr_text );
				render( box, input );
			} )
			.catch( function ( e ) {
				render( box, input, { error: e.message } );
			} );
	}

	function enhance( input ) {
		if ( input.__ypCoa || input.closest( '[data-no-coa]' ) ) {
			return;
		}
		input.__ypCoa = true;

		var box = document.createElement( 'div' );
		box.className = 'yp-coa';
		input.insertAdjacentElement( 'afterend', box );

		box.addEventListener( 'click', function ( e ) {
			if ( e.target.closest( '[data-coa-pick]' ) ) {
				e.preventDefault();
				box.querySelector( '.yp-coa__file' ).click();
			} else if ( e.target.closest( '[data-coa-remove]' ) ) {
				e.preventDefault();
				setValue( input, '' );
				render( box, input );
				input.focus();
			}
		} );
		box.addEventListener( 'change', function ( e ) {
			if ( e.target.classList.contains( 'yp-coa__file' ) && e.target.files && e.target.files[ 0 ] ) {
				upload( box, input, e.target.files[ 0 ] );
			}
		} );

		// Typing a link by hand, or the form filling the box (another label picked, a draft restored).
		input.addEventListener( 'input', function () {
			render( box, input );
		} );
		input.addEventListener( 'yp-sync', function () {
			render( box, input );
		} );

		render( box, input );
	}

	function scan( root ) {
		if ( root.querySelectorAll ) {
			root.querySelectorAll( SELECTOR ).forEach( enhance );
		}
	}

	function start() {
		scan( document );
		new MutationObserver( function ( records ) {
			records.forEach( function ( record ) {
				record.addedNodes.forEach( function ( node ) {
					if ( 1 === node.nodeType ) {
						if ( node.matches && node.matches( SELECTOR ) ) {
							enhance( node );
						}
						scan( node );
					}
				} );
			} );
		} ).observe( document.body, { childList: true, subtree: true } );
	}

	if ( 'loading' === document.readyState ) {
		document.addEventListener( 'DOMContentLoaded', start );
	} else {
		start();
	}

	window.YPCoa = { scan: scan };
}() );
