/**
 * My Account › QR Links (class-short-links.php).
 *
 * Lists the customer's short links (yeffodesign.com/v/CODE), and lets
 * them make new ones and change where each one goes: forward to their
 * own link, or show a vial page (batch, dates, test report, vials left).
 * The printed QR never changes, only what it opens.
 */
( function () {
	'use strict';

	var cfg = window.yeffoprintQrLinks || {};
	var root = document.getElementById( 'yp-qr-links' );
	if ( ! root || ! cfg.restUrl ) {
		return;
	}

	var links = [];
	var supply = [];
	var openCode = ( new URLSearchParams( window.location.search ) ).get( 'edit' ) || '';

	function esc( s ) {
		return String( s == null ? '' : s ).replace( /[&<>"']/g, function ( c ) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ c ]; } );
	}

	function api( path, opts ) {
		opts = opts || {};
		var headers = { 'X-WP-Nonce': cfg.nonce };
		var body = opts.body;
		if ( body && ! ( body instanceof FormData ) ) {
			headers[ 'Content-Type' ] = 'application/json';
			body = JSON.stringify( body );
		}
		return fetch( cfg.restUrl + path, { method: opts.method || 'GET', credentials: 'same-origin', headers: headers, body: body } )
			.then( function ( r ) {
				return r.json().catch( function () { return {}; } ).then( function ( d ) {
					if ( ! r.ok ) { throw new Error( ( d && d.message ) || 'Something went wrong. Please try again.' ); }
					return d;
				} );
			} );
	}

	function qrSrc( link, format, download ) {
		return cfg.restUrl + 'qr?format=' + ( format || 'svg' ) + '&text=' + encodeURIComponent( link.qr_text ) +
			( download ? '&download=1&module_px=20&filename=' + encodeURIComponent( 'qr-' + link.code ) : '' );
	}

	function opensText( l ) {
		if ( 'file' === l.mode && l.file ) {
			return 'Opens your COA: ' + l.file.name;
		}
		if ( 'link' === l.mode && l.target ) {
			return 'Opens ' + l.target.replace( /^https?:\/\//, '' ).slice( 0, 48 );
		}
		return 'Opens your vial page';
	}

	function statusText( l ) {
		if ( l.disabled ) { return '<span class="yp-ql__badge is-off">Turned off</span>'; }
		if ( ! l.active ) { return '<span class="yp-ql__badge is-wait">Starts working once your order is paid</span>'; }
		return '<span class="yp-ql__badge">Working</span>';
	}

	/* ---------------------------------------------------------------
	 * List
	 * ------------------------------------------------------------- */

	function render() {
		var html = '<div class="yp-ql__head"><div><h2>QR Links</h2><p>Each QR code you print gets a short link that never changes. Change where it goes any time here, without reprinting.</p></div>' +
			'<button type="button" class="wp-block-button__link yp-ql__new" data-ql-new>New QR link</button></div>' +
			'<div data-ql-create hidden></div>';

		if ( ! links.length ) {
			html += '<div class="yp-ql__empty"><p>No QR links yet. Make one here, or order <a href="' + esc( cfg.stickerUrl ) + '">vial-top QR stickers</a> and they’ll show up here.</p></div>';
		}

		html += '<div class="yp-ql__list">' + links.map( function ( l ) {
			var title = l.label || ( l.vial && l.vial.name ) || l.display;
			return '<article class="yp-ql__item" data-ql-item="' + esc( l.code ) + '">' +
				'<div class="yp-ql__row">' +
					'<img class="yp-ql__qr" src="' + esc( qrSrc( l ) ) + '" alt="QR code for ' + esc( l.display ) + '" width="84" height="84" loading="lazy">' +
					'<div class="yp-ql__info">' +
						'<h3>' + esc( title ) + '</h3>' +
						'<p class="yp-ql__url"><a href="' + esc( l.url ) + '" target="_blank" rel="noopener">' + esc( l.display ) + '</a></p>' +
						'<p class="yp-ql__meta">' + esc( opensText( l ) ) + ' · ' + l.scans + ( 1 === l.scans ? ' scan' : ' scans' ) + ( l.printed ? ' · printed' : '' ) + '</p>' +
						statusText( l ) +
					'</div>' +
					'<div class="yp-ql__actions">' +
						'<button type="button" class="yp-ql__btn" data-ql-edit="' + esc( l.code ) + '">Edit</button>' +
						'<a class="yp-ql__btn" href="' + esc( qrSrc( l, 'png', true ) ) + '">Download QR</a>' +
					'</div>' +
				'</div>' +
				'<div class="yp-ql__editor" data-ql-editor="' + esc( l.code ) + '" hidden></div>' +
			'</article>';
		} ).join( '' ) + '</div>';

		root.innerHTML = html;

		if ( openCode ) {
			var code = openCode.toUpperCase();
			openCode = '';
			if ( find( code ) ) {
				openEditor( code );
				var el = root.querySelector( '[data-ql-item="' + code + '"]' );
				if ( el && el.scrollIntoView ) { el.scrollIntoView( { block: 'start' } ); }
			}
		}
	}

	function find( code ) {
		for ( var i = 0; i < links.length; i++ ) { if ( links[ i ].code === code ) { return links[ i ]; } }
		return null;
	}

	function replace( link ) {
		for ( var i = 0; i < links.length; i++ ) { if ( links[ i ].code === link.code ) { links[ i ] = link; return; } }
		links.unshift( link );
	}

	/* ---------------------------------------------------------------
	 * Create
	 * ------------------------------------------------------------- */

	function showCreate() {
		var box = root.querySelector( '[data-ql-create]' );
		box.hidden = false;
		box.innerHTML = '<form class="yp-ql__card" data-ql-create-form>' +
			'<h3>New QR link</h3>' +
			field( 'Name (just for you)', '<input type="text" name="label" maxlength="60" placeholder="BPC-157 batch 2411">' ) +
			modeChoice( 'new', 'vial', '' ) +
			'<div class="yp-ql__buttons"><button type="submit" class="wp-block-button__link">Make QR link</button><button type="button" class="yp-ql__btn" data-ql-cancel-create>Cancel</button></div>' +
			'<p class="yp-ql__note" data-ql-note></p></form>';
		syncMode( box );
		box.querySelector( 'input[name="label"]' ).focus();
	}

	function sizeText( bytes ) {
		return bytes >= 1048576 ? ( bytes / 1048576 ).toFixed( 1 ) + ' MB' : Math.max( 1, Math.round( ( bytes || 0 ) / 1024 ) ) + ' KB';
	}

	/** COA file (class-coa-links.php): shown when the link has one, or to swap it. */
	function fileChoice( id, mode, file ) {
		if ( ! file ) {
			return '';
		}
		return '<label><input type="radio" name="mode-' + id + '" value="file"' + ( 'file' === mode ? ' checked' : '' ) + '> My COA file <small>(opens the file you uploaded)</small></label>' +
			'<div class="yp-ql__target" data-ql-filebox>' +
				'<p class="yp-ql__file">Current file: <b>' + esc( file.name ) + '</b> <small>(' + sizeText( file.size ) + ( file.uploaded ? ', uploaded ' + esc( new Date( file.uploaded ).toLocaleDateString() ) : '' ) + ')</small></p>' +
				field( 'Replace the file', '<input type="file" name="coa_file" accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg">', 'PDF, PNG or JPG up to 10 MB. Saves right away, and the printed QR code opens the new file.' ) +
			'</div>';
	}

	function modeChoice( id, mode, target, file ) {
		return '<fieldset class="yp-ql__mode"><legend>What should the QR code open?</legend>' +
			fileChoice( id, mode, file ) +
			'<label><input type="radio" name="mode-' + id + '" value="vial"' + ( 'vial' === mode ? ' checked' : '' ) + '> A vial page <small>(batch, dates, test report, vials left)</small></label>' +
			'<label><input type="radio" name="mode-' + id + '" value="link"' + ( 'link' === mode ? ' checked' : '' ) + '> My own link <small>(a test report, spreadsheet or website)</small></label>' +
			'<div class="yp-ql__target" data-ql-target><input type="url" name="target" inputmode="url" placeholder="https://" value="' + esc( target ) + '"></div>' +
			'</fieldset>';
	}

	function syncMode( scope ) {
		var checked = scope.querySelector( '.yp-ql__mode input[type="radio"]:checked' );
		var isLink = checked && 'link' === checked.value;
		scope.querySelector( '[data-ql-target]' ).hidden = ! isLink;
		var isFile = checked && 'file' === checked.value;
		var fileBox = scope.querySelector( '[data-ql-filebox]' );
		if ( fileBox ) { fileBox.hidden = ! isFile; }
		var vial = scope.querySelector( '[data-ql-vial]' );
		if ( vial ) { vial.hidden = isLink || isFile; }
	}

	function field( label, input, hint ) {
		return '<label class="yp-ql__field"><span>' + label + '</span>' + input + ( hint ? '<small>' + hint + '</small>' : '' ) + '</label>';
	}

	/* ---------------------------------------------------------------
	 * Edit
	 * ------------------------------------------------------------- */

	function openEditor( code ) {
		root.querySelectorAll( '[data-ql-editor]' ).forEach( function ( el ) { el.hidden = true; el.innerHTML = ''; } );
		var l = find( code );
		var box = root.querySelector( '[data-ql-editor="' + code + '"]' );
		if ( ! l || ! box ) { return; }
		var v = l.vial || {};
		var id = 'e' + code;
		var input = function ( name, value, max, ph, type ) {
			return '<input type="' + ( type || 'text' ) + '" name="' + name + '" value="' + esc( value ) + '"' + ( max ? ' maxlength="' + max + '"' : '' ) + ( ph ? ' placeholder="' + esc( ph ) + '"' : '' ) + '>';
		};
		var report = v.report_file
			? '<p class="yp-ql__file">Uploaded: <a href="' + esc( v.report_file ) + '" target="_blank" rel="noopener">view file</a> <button type="button" class="yp-ql__link" data-ql-remove-file>Remove</button></p>'
			: '';

		box.innerHTML = '<form class="yp-ql__card" data-ql-edit-form="' + esc( code ) + '">' +
			field( 'Name (just for you)', input( 'label', l.label, 60, 'BPC-157 batch 2411' ) ) +
			modeChoice( id, 'file' === l.mode && l.file ? 'file' : ( 'link' === l.mode ? 'link' : 'vial' ), l.target, l.file ) +
			'<div data-ql-vial>' +
				'<h4>Vial page</h4>' +
				'<div class="yp-ql__grid">' +
					field( 'Name on the page', input( 'name', v.name, 60, 'BPC-157 10 mg' ) ) +
					field( 'Batch or lot', input( 'batch', v.batch, 40, '2411-A' ) ) +
					field( 'Supplier', input( 'supplier', v.supplier, 60 ) ) +
					field( 'Received', input( 'received', v.received, 20, 'Nov 12, 2026' ) ) +
					field( 'Mixed', input( 'mixed', v.mixed, 40, 'Nov 28 · 2 mL bac water' ) ) +
					field( 'Strength', input( 'strength', v.strength, 40, '5 mg/mL' ) ) +
					field( 'Use by', input( 'use_by', v.use_by, 20, 'Dec 26, 2026' ) ) +
				'</div>' +
				'<label class="yp-ql__check"><input type="checkbox" name="hide_supplier"' + ( v.hide_supplier ? ' checked' : '' ) + '> Hide the supplier from people who scan (you still see it)</label>' +
				field( 'Note', '<textarea name="note" maxlength="200" rows="2">' + esc( v.note ) + '</textarea>' ) +
				'<h4>Test report</h4>' +
				report +
				field( 'Upload a PDF or picture', '<input type="file" name="report_file" accept="application/pdf,image/png,image/jpeg,image/webp">', 'Up to 10 MB. Saves right away.' ) +
				field( 'Or a link to it', input( 'report_url', v.report_url, 0, 'https://', 'url' ) ) +
				field( 'Short description', input( 'report_label', v.report_label, 80, 'Purity 99.1% · Janoshik · Nov 2026' ) ) +
				'<h4>Vials left</h4>' +
				'<div class="yp-ql__grid yp-ql__grid--2">' +
					field( 'Vials in this batch', input( 'total', v.total || '', 4, '10', 'number' ) ) +
					field( 'Vials left', input( 'left', v.left || '', 4, '10', 'number' ) ) +
				'</div>' +
				'<label class="yp-ql__check"><input type="checkbox" name="public_count"' + ( v.public_count ? ' checked' : '' ) + '> Show the count to anyone who scans (otherwise only you see it, with a "Used one" button)</label>' +
				supplyField( v ) +
			'</div>' +
			'<div class="yp-ql__buttons"><button type="submit" class="wp-block-button__link">Save</button>' +
				'<a class="yp-ql__btn" href="' + esc( l.url ) + '" target="_blank" rel="noopener">Open page</a>' +
				'<button type="button" class="yp-ql__btn" data-ql-close>Close</button>' +
				( l.printed ? '' : '<button type="button" class="yp-ql__link is-danger" data-ql-delete="' + esc( code ) + '">Delete</button>' ) +
			'</div>' +
			'<p class="yp-ql__note" data-ql-note></p></form>';
		box.hidden = false;
		syncMode( box );
	}

	/** Ties "Used one" to a vial line in YeffoHealth Supply, for customers who use the tracker. */
	function supplyField( v ) {
		var html = '<h4>YeffoHealth</h4>';
		if ( ! supply.length ) {
			return html + '<p class="yp-ql__file">Track your vials in <a href="' + esc( cfg.trackerUrl ) + '" target="_blank" rel="noopener">YeffoHealth</a>? Add them under Supply and you can pick them here, so "Used one" counts them down there too.</p>';
		}
		var linked = false;
		var opts = supply.map( function ( s ) {
			var on = s.id === v.supply;
			linked = linked || on;
			return '<option value="' + esc( s.id ) + '"' + ( on ? ' selected' : '' ) + '>' + esc( s.label ) + ' (' + s.left + ' left)</option>';
		} ).join( '' );
		return field( 'Update my YeffoHealth Supply',
			'<select name="supply"><option value="">Don’t link</option>' + opts + '</select>',
			'Tapping "Used one" on the vial page also takes one off this line in YeffoHealth. Mixing a vial from Supply in the app already counts it, so you only need one or the other.' ) +
			( v.supply && ! linked ? '<p class="yp-ql__file">The YeffoHealth line this was linked to is gone. Pick another one.</p>' : '' );
	}

	function note( form, text, isError ) {
		var el = form.querySelector( '[data-ql-note]' );
		el.textContent = text;
		el.classList.toggle( 'is-error', !! isError );
	}

	function save( form ) {
		var code = form.getAttribute( 'data-ql-edit-form' );
		var val = function ( n ) { var el = form.elements[ n ]; return el ? el.value.trim() : ''; };
		var mode = ( form.querySelector( '.yp-ql__mode input:checked' ) || {} ).value || 'vial';
		var body = {
			label: val( 'label' ),
			mode: mode,
			target: val( 'target' ),
			vial: {
				name: val( 'name' ), batch: val( 'batch' ), supplier: val( 'supplier' ), received: val( 'received' ),
				mixed: val( 'mixed' ), strength: val( 'strength' ), use_by: val( 'use_by' ), note: val( 'note' ),
				report_url: val( 'report_url' ), report_label: val( 'report_label' ),
				total: parseInt( val( 'total' ), 10 ) || 0, left: parseInt( val( 'left' ), 10 ) || 0,
				hide_supplier: form.elements.hide_supplier.checked, public_count: form.elements.public_count.checked
			}
		};
		if ( form.elements.supply ) { body.vial.supply = form.elements.supply.value; }
		if ( 'link' === mode && ! body.target ) { note( form, 'Please add the link your QR code should open.', true ); return; }
		note( form, 'Saving…' );
		api( 'short-links/' + code, { method: 'POST', body: body } ).then( function ( d ) {
			replace( d.link );
			render();
			openEditor( code );
			note( root.querySelector( '[data-ql-edit-form="' + code + '"]' ), 'Saved. Your printed QR code now opens the new version.' );
		} ).catch( function ( e ) { note( form, e.message, true ); } );
	}

	function uploadCoa( form, file ) {
		var code = form.getAttribute( 'data-ql-edit-form' );
		var fd = new FormData();
		fd.append( 'file', file, file.name );
		note( form, 'Uploading your COA…' );
		api( 'short-links/' + code + '/file', { method: 'POST', body: fd } ).then( function ( d ) {
			replace( d.link );
			render();
			openEditor( code );
			note( root.querySelector( '[data-ql-edit-form="' + code + '"]' ), 'COA replaced. Your printed QR code now opens the new file.' );
		} ).catch( function ( e ) { note( form, e.message, true ); } );
	}

	function uploadReport( form, file ) {
		var code = form.getAttribute( 'data-ql-edit-form' );
		var fd = new FormData();
		fd.append( 'file', file, file.name );
		note( form, 'Uploading the test report…' );
		api( 'short-links/' + code + '/report', { method: 'POST', body: fd } ).then( function ( d ) {
			replace( d.link );
			render();
			openEditor( code );
			note( root.querySelector( '[data-ql-edit-form="' + code + '"]' ), 'Test report uploaded.' );
		} ).catch( function ( e ) { note( form, e.message, true ); } );
	}

	/* ---------------------------------------------------------------
	 * Events
	 * ------------------------------------------------------------- */

	root.addEventListener( 'click', function ( e ) {
		var t = e.target;
		if ( t.closest( '[data-ql-new]' ) ) { showCreate(); return; }
		if ( t.closest( '[data-ql-cancel-create]' ) ) { var c = root.querySelector( '[data-ql-create]' ); c.hidden = true; c.innerHTML = ''; return; }
		var edit = t.closest( '[data-ql-edit]' );
		if ( edit ) { openEditor( edit.getAttribute( 'data-ql-edit' ) ); return; }
		if ( t.closest( '[data-ql-close]' ) ) { var box = t.closest( '[data-ql-editor]' ); box.hidden = true; box.innerHTML = ''; return; }
		var del = t.closest( '[data-ql-delete]' );
		if ( del ) {
			var code = del.getAttribute( 'data-ql-delete' );
			var form = del.closest( 'form' );
			if ( del.getAttribute( 'data-armed' ) !== '1' ) {
				del.setAttribute( 'data-armed', '1' );
				del.textContent = 'Tap again to delete';
				return;
			}
			api( 'short-links/' + code, { method: 'DELETE' } ).then( function () {
				links = links.filter( function ( l ) { return l.code !== code; } );
				render();
			} ).catch( function ( err ) { note( form, err.message, true ); } );
			return;
		}
		if ( t.closest( '[data-ql-remove-file]' ) ) {
			var f = t.closest( 'form' );
			var cd = f.getAttribute( 'data-ql-edit-form' );
			api( 'short-links/' + cd, { method: 'POST', body: { vial: { remove_report_file: true } } } ).then( function ( d ) {
				replace( d.link ); render(); openEditor( cd );
			} ).catch( function ( err ) { note( f, err.message, true ); } );
		}
	} );

	root.addEventListener( 'change', function ( e ) {
		var t = e.target;
		if ( t.matches( '.yp-ql__mode input[type="radio"]' ) ) { syncMode( t.closest( 'form' ) ); }
		if ( 'report_file' === t.name && t.files && t.files[ 0 ] ) { uploadReport( t.closest( 'form' ), t.files[ 0 ] ); }
		if ( 'coa_file' === t.name && t.files && t.files[ 0 ] ) { uploadCoa( t.closest( 'form' ), t.files[ 0 ] ); }
	} );

	root.addEventListener( 'submit', function ( e ) {
		e.preventDefault();
		var form = e.target;
		if ( form.hasAttribute( 'data-ql-edit-form' ) ) { save( form ); return; }
		if ( form.hasAttribute( 'data-ql-create-form' ) ) {
			var mode = ( form.querySelector( '.yp-ql__mode input:checked' ) || {} ).value || 'vial';
			var target = form.elements.target.value.trim();
			if ( 'link' === mode && ! target ) { note( form, 'Please add the link your QR code should open.', true ); return; }
			note( form, 'Making your QR link…' );
			api( 'short-links', { method: 'POST', body: { label: form.elements.label.value.trim(), target: 'link' === mode ? target : '', vial: { name: form.elements.label.value.trim() } } } ).then( function ( d ) {
				replace( d.link );
				render();
				if ( 'vial' === d.link.mode ) { openEditor( d.link.code ); }
			} ).catch( function ( err ) { note( form, err.message, true ); } );
		}
	} );

	api( 'short-links' ).then( function ( d ) {
		links = d.links || [];
		supply = d.supply || [];
		render();
	} ).catch( function ( e ) {
		root.querySelector( '[data-ql-status]' ).textContent = e.message;
	} );
} )();
