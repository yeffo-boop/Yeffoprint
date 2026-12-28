/**
 * Production view (`#/design-sheet/{id}`): one order's labels to keep
 * open beside the design software (direct request: on a 35-line order
 * the order page made Jeff open every label's Details one by one).
 *
 * Labels that share a template/line name, size and material are one
 * batch. Whatever is the same on every label in a batch is listed once
 * under "Set up once"; what changes from label to label (usually
 * compound and strength) becomes the short list beside it, and a value
 * only one or two labels have ("Exp Mar 2029", a design note) shows on
 * those labels' rows. Click any value to copy it.
 *
 * A label's QR link (Custom Labels QR box, or a template's QR field)
 * shows as the code itself with PNG / SVG / PDF downloads: once under
 * "Set up once" when the whole batch shares it, else on each row. The
 * server sends every code already drawn as SVG (qr_svgs), so a big
 * order doesn't fire one request per code.
 *
 * Each label's "designed" check is saved on the order
 * (/admin/order/{id}/designed, class-order-design-sheet.php), so it
 * survives closing the window and shows on any computer or phone.
 *
 * Template labels whose Template has an SVG file are drawn exactly like
 * the site's live preview (label-print.js + label-svg.js): the
 * customer's text in the design's own spots, their color picks on each
 * part. Each one has a print-ready PDF (art + bleed + CutContour cut
 * line), and "Print sheet" lays out every label times its quantity
 * across the media width in ONE file, each material starting on its own
 * page (direct requests: "all of them with the correct quantities in one
 * file", "to save time and vinyl"; see label-print.js sheetPdf for the
 * packing). Original request:
 * "a print ready file with the correct label quantity of each already
 * done"). Sheet width, gap and margins are set once under Sheet setup
 * and kept on this computer. Labels with design notes are listed at the
 * top, flagged on their batch and row, and Print sheet asks to confirm
 * they've been checked first (direct request: "make sure if there are
 * special design notes, that its flagged ... before I just print").
 *
 * "Print design notes on labels" (direct request, 2026-12-09: customers
 * put dosing instructions in each label's Design Notes and Jeff was
 * adding them by hand in Illustrator): ticked, every preview, Print PDF
 * and Print sheet adds each label's own notes to that label, in its
 * template's note spot (`box-note`, label-svg.js). A label's own
 * "Print note" box leaves one out ("sometimes the notes are just for
 * me"). Saved on the order (/admin/order/{id}/print-note). Extra Text on
 * Label (0.9.102) always prints and needs no switch; it is only flagged
 * with the notes when its design has no spot for it.
 *
 * The order page's "Production view" button opens this in its own
 * narrow window; app.js hides the app header here (`.ypn-bare`).
 */

( function () {
	'use strict';

	var YP = window.YPAdminApp;
	if ( ! YP || typeof yeffoprintAdminApp === 'undefined' || 'next' !== yeffoprintAdminApp.shell ) {
		return;
	}

	var api = function ( path ) { return yeffoprintAdminApp.restUrl + path; };
	var esc = YP.escapeHtml;
	var escAttr = YP.escapeAttr;

	var HIDE_KEY = 'ypnSheetHideDone';
	var NOTE_RE = /note|instruction|direction|comment|request/i;

	function storedHide() {
		try {
			var v = window.localStorage.getItem( HIDE_KEY );
			if ( null !== v ) {
				return '1' === v;
			}
		} catch ( e ) {}
		return window.innerWidth < 700;
	}

	function storeHide( on ) {
		try { window.localStorage.setItem( HIDE_KEY, on ? '1' : '0' ); } catch ( e ) {}
	}

	/* ---------- Print sheet setup (kept on this computer) ---------- */

	var PRINT_KEY = 'ypnSheetPrint';
	// Corner radius and gap are kept in mm (Jeff cuts 2mm corners and needs
	// at least 3mm between cut lines to cut sheets down by hand). The old
	// inch 'gap'/'corner' keys are ignored so these defaults take over.
	// holoBorderMm: bare holographic strip left inside the cut on every
	// side when a holographic label's customer picked the border.
	// 17.75" = Jeff's printable width (as class-cut-pdf.php). Was 12", so the print
	// station app (its own WebView2 storage, nothing saved) laid runs out 12" wide
	// on a 20" roll (YP-1173, 2026-12-18).
	// maxLen: longest sheet in inches. Longer ones skew when the printer pulls
	// the vinyl back to cut (YP-1323 at 69", 2026-12-28); 36" is four rows of
	// full ship panels. The old 'length' key is ignored: it was saved as 0.
	var PRINT_DEFAULTS = { width: 17.75, margin: 0.25, gapMm: 3.2, maxLen: 36, cornerMm: 2, holoBorderMm: 1.5, perFile: 200 };
	var MIN_GAP_MM = 3;

	function printSettings() {
		var saved = {};
		try { saved = JSON.parse( window.localStorage.getItem( PRINT_KEY ) || '{}' ) || {}; } catch ( e ) {}
		var out = {};
		Object.keys( PRINT_DEFAULTS ).forEach( function ( k ) {
			var v = parseFloat( saved[ k ] );
			out[ k ] = isFinite( v ) && v >= 0 ? v : PRINT_DEFAULTS[ k ];
		} );
		if ( out.width <= 0 ) {
			out.width = PRINT_DEFAULTS.width;
		}
		out.gapMm = Math.max( MIN_GAP_MM, out.gapMm );
		return out;
	}

	function storePrintSettings( settings ) {
		try { window.localStorage.setItem( PRINT_KEY, JSON.stringify( settings ) ); } catch ( e ) {}
	}

	function cornerIn( s ) {
		return s.cornerMm / 25.4;
	}

	/** Inches of bare holo strip for this label, 0 when it has no holographic border. */
	function holoIn( label, s ) {
		return label.holo_border ? ( s || printSettings() ).holoBorderMm / 25.4 : 0;
	}

	function mm( v ) {
		return ( Math.round( v * 100 ) / 100 ) + 'mm';
	}

	function inches( v ) {
		return ( Math.round( v * 1000 ) / 1000 ) + '"';
	}

	/** Opens the production view in its own narrow window (falls back to this tab). */
	YP.openDesignSheet = function ( orderId ) {
		var hash = '#/design-sheet/' + parseInt( orderId, 10 );
		if ( window.innerWidth >= 900 ) {
			var url = window.location.href.split( '#' )[ 0 ] + hash;
			var height = Math.min( 1000, ( window.screen && window.screen.availHeight ) || 900 );
			var win = window.open( url, 'ypn-sheet-' + orderId, 'popup,width=560,height=' + height );
			if ( win ) {
				win.focus();
				return;
			}
		}
		window.location.hash = hash;
	};

	/* ---------- Batching ---------- */

	function groupLabels( labels ) {
		var groups = [];
		var byKey = {};
		labels.forEach( function ( label, i ) {
			label.n = i + 1;
			// A holographic border prints differently, so it's its own batch.
			var key = [ label.name, label.size, label.material, label.holo_border ? 'holo-border' : '' ].join( '|' );
			if ( ! byKey[ key ] ) {
				byKey[ key ] = { key: key, name: label.name, size: label.size, material: label.material, holoBorder: !! label.holo_border, labels: [] };
				groups.push( byKey[ key ] );
			}
			byKey[ key ].labels.push( label );
		} );
		groups.forEach( analyze );
		return groups;
	}

	function fieldOf( label, name ) {
		for ( var i = 0; i < label.fields.length; i++ ) {
			if ( label.fields[ i ].label === name ) {
				return label.fields[ i ];
			}
		}
		return null;
	}

	/**
	 * Sorts a batch's fields into setup (same on every label, or on all
	 * but a few), columns (change from label to label) and notes.
	 */
	function analyze( group ) {
		var names = [];
		var types = {};
		group.labels.forEach( function ( label ) {
			// The line's brand counts as a field unless the template already has one.
			if ( label.brand && ! label.fields.some( function ( f ) { return /brand/i.test( f.label ); } ) ) {
				label.fields = [ { label: 'Brand', type: 'text', value: '', display: label.brand } ].concat( label.fields );
			}
			label.fields.forEach( function ( f ) {
				if ( names.indexOf( f.label ) === -1 ) {
					names.push( f.label );
					types[ f.label ] = f.type;
				}
			} );
			label.exceptions = [];
		} );

		var n = group.labels.length;
		group.setup = [];
		group.columns = [];

		names.forEach( function ( name ) {
			var values = group.labels.map( function ( label ) {
				var f = fieldOf( label, name );
				return f ? f.display : '';
			} );
			var counts = {};
			var mode = '';
			var best = 0;
			values.forEach( function ( v ) {
				counts[ v ] = ( counts[ v ] || 0 ) + 1;
				if ( counts[ v ] > best ) {
					best = counts[ v ];
					mode = v;
				}
			} );
			var sample = fieldOf( group.labels[ values.indexOf( mode ) ], name ) || {};

			if ( best === n ) {
				if ( '' !== mode ) {
					group.setup.push( { label: name, display: mode, value: sample.value || '' } );
				}
				return;
			}

			var isNote = 'textarea' === types[ name ] || NOTE_RE.test( name );
			var fewDiffer = best >= 2 && ( n - best ) <= Math.max( 1, Math.floor( n / 4 ) );
			if ( isNote || fewDiffer ) {
				if ( '' !== mode && ! isNote ) {
					group.setup.push( { label: name, display: mode, value: sample.value || '' } );
				}
				group.labels.forEach( function ( label, i ) {
					if ( values[ i ] === mode && ! ( isNote && '' !== mode ) ) {
						return;
					}
					var f = fieldOf( label, name ) || {};
					label.exceptions.push( {
						note: isNote && EXTRA_TEXT_ID !== f.id, // Extra text just prints; only notes are flagged.
						label: name,
						display: values[ i ] || 'none',
						value: f.value || ''
					} );
				} );
				return;
			}

			group.columns.push( { label: name, type: types[ name ] } );
		} );

		// One QR link on every label in the batch: show it once, under "Set up once".
		var qrSig = group.labels.map( function ( l ) { return JSON.stringify( l.qr_codes || [] ); } );
		group.sharedQr = ( group.labels[ 0 ].qr_codes || [] ).length && qrSig.every( function ( q ) { return q === qrSig[ 0 ]; } )
			? group.labels[ 0 ].qr_codes
			: null;

		var qty = group.labels.map( function ( l ) { return l.quantity; } );
		group.sameQty = qty.every( function ( q ) { return q === qty[ 0 ]; } ) ? qty[ 0 ] : null;
		group.pieces = qty.reduce( function ( a, b ) { return a + b; }, 0 );
		group.image = group.labels[ 0 ].image_url;
	}

	/** YeffoPrint_Field_Schema::EXTRA_TEXT_ID: words that always print, so not a note to read. */
	var EXTRA_TEXT_ID = 'extra-text';

	/** A label's Extra Text on Label, or []. */
	function extraOf( label ) {
		return ( label.fields || [] ).filter( function ( f ) {
			return EXTRA_TEXT_ID === f.id && String( f.display || '' ).trim();
		} );
	}

	/** What to read before printing: the design notes, plus extra text its design has no spot for. */
	function flagsOf( label, hasSpot ) {
		return ( hasSpot ? [] : extraOf( label ).map( function ( f ) {
			return { display: 'Extra text won’t print, no spot on this design: ' + f.display };
		} ) ).concat( notesOf( label ) );
	}

	/** What prints in the design's note spot: the extra text, then the design notes when those are switched on. */
	function printedNote( label, withNotes ) {
		return extraOf( label ).concat( withNotes ? notesOf( label ) : [] ).map( function ( f ) {
			return String( f.display ).trim();
		} ).join( '\n' );
	}

	/** A label's design notes / special instructions ("make the 10mg bigger"), or []. */
	function notesOf( label ) {
		return ( label.fields || [] ).filter( function ( f ) {
			return EXTRA_TEXT_ID !== f.id && ( 'textarea' === f.type || NOTE_RE.test( f.label ) ) && String( f.display || '' ).trim();
		} );
	}

	/* ---------- Drawing ---------- */

	function swatch( hex ) {
		return /^#[0-9a-f]{3,8}$/i.test( hex || '' ) ? '<i class="ypn-ds__sw" style="background:' + escAttr( hex ) + '"></i>' : '';
	}

	/** "Custom #F0E800" -> "#F0E800": the swatch already shows it's a color. */
	function shortDisplay( f ) {
		var d = f && null !== f.display && undefined !== f.display ? String( f.display ) : '';
		var hex = f && /^#[0-9a-f]{3,8}$/i.test( f.value || '' ) ? String( f.value ).toUpperCase() : '';
		if ( hex && /^custom\b/i.test( d ) && d.toUpperCase().indexOf( hex ) !== -1 ) {
			return hex;
		}
		return d;
	}

	/**
	 * Column widths for a batch's label table, sized to its longest values so
	 * names, batch numbers and dates never break mid-word. Every row uses the
	 * same template, so columns line up; the table scrolls sideways if needed.
	 */
	function columnLayout( group ) {
		var total = 0;
		var tpl = group.columns.map( function ( c, ci ) {
			var head = String( c.label ).split( /\s+/ ).reduce( function ( m, w ) { return Math.max( m, w.length ); }, 0 );
			var full = 1;
			var word = 1;
			group.labels.forEach( function ( l ) {
				var d = shortDisplay( fieldOf( l, c.label ) );
				full = Math.max( full, d.length );
				d.split( /\s+/ ).forEach( function ( w ) { word = Math.max( word, w.length ); } );
			} );
			var px = 0 === ci ? 10 : 9; // rough bold character width; first column is bigger.
			var min = Math.max( Math.min( full, 18 ) * px, word * px, head * 8.5 ) + 34; // + swatch and copy icon.
			min = Math.ceil( min );
			total += min + 12;
			return 'minmax(' + min + 'px, ' + Math.max( 1, Math.min( full, 24 ) ) + 'fr)';
		} ).join( ' ' );
		// Checkbox, #, qty, gaps and padding around the value columns.
		return { tpl: tpl, minWidth: total + 24 + 28 + 56 + 36 + 16 };
	}

	function copyable( text, extraClass ) {
		if ( '' === text || null === text || undefined === text ) {
			return '<span class="ypn-ds__none">—</span>';
		}
		return '<button type="button" class="ypn-ds__cp' + ( extraClass ? ' ' + extraClass : '' ) + '" data-copy="' + escAttr( text ) + '" title="Copy">' + esc( text ) + '</button>';
	}

	function slug( text ) {
		return String( text ).replace( /[^a-z0-9]+/gi, '-' ).replace( /^-|-$/g, '' ).toLowerCase();
	}

	function qrUrl( url, format, filename ) {
		var q = 'text=' + encodeURIComponent( url ) + '&format=' + format + '&download=1&filename=' + encodeURIComponent( filename );
		if ( 'png' === format ) {
			q += '&module_px=20'; // ~600px+ square: sharp at label sizes.
		}
		return api( 'qr' ) + ( api( 'qr' ).indexOf( '?' ) === -1 ? '?' : '&' ) + q;
	}

	/** One QR code: the code itself (click to enlarge), its link, and downloads. */
	function qrHtml( qr, filename, state ) {
		var svg = state.svgs[ qr.url ];
		var big = !! state.qrBig[ qr.url ];
		return '<div class="ypn-ds__qr' + ( big ? ' is-big' : '' ) + '">' +
			( svg
				? '<button type="button" class="ypn-ds__qrimg" data-ypn-ds-qrzoom="' + escAttr( qr.url ) + '" title="' + ( big ? 'Smaller' : 'Bigger, to test scan' ) + '">' + svg + '</button>'
				: '<span class="ypn-ds__qrimg is-missing">No code</span>' ) +
			'<div class="ypn-ds__qrinfo">' +
				'<span class="ypn-ds__qrlbl">' + esc( qr.label || 'QR code' ) + '</span>' +
				copyable( qr.url, 'ypn-ds__qrlink' ) +
				( qr.coa ? '<a class="ypn-ds__qrcoa" href="' + escAttr( qr.coa.url ) + '" target="_blank" rel="noopener" title="Opens the COA this QR code links to">COA: ' + esc( qr.coa.name ) + '</a>' : '' ) +
				( qr.opens ? '<a class="ypn-ds__qropens" href="' + escAttr( qr.opens ) + '" target="_blank" rel="noopener noreferrer" title="The customer’s link. It’s printed as our short link so the code scans at label size.">Opens ' + esc( qr.opens ) + '</a>' : '' ) +
				'<span class="ypn-ds__qrbtns">' +
					'<a class="ypn-btn" href="' + escAttr( qrUrl( qr.url, 'png', filename ) ) + '" download>PNG</a>' +
					( svg ? '<button type="button" class="ypn-btn" data-ypn-ds-qrsvg="' + escAttr( qr.url ) + '" data-name="' + escAttr( filename ) + '">SVG</button>' : '' ) +
					'<a class="ypn-btn" href="' + escAttr( qrUrl( qr.url, 'pdf', filename ) ) + '" download>PDF</a>' +
				'</span>' +
			'</div>' +
		'</div>';
	}

	function qrListHtml( list, base, state ) {
		return '<div class="ypn-ds__qrs">' + list.map( function ( qr, i ) {
			return qrHtml( qr, base + ( list.length > 1 ? '-' + ( i + 1 ) : '' ), state );
		} ).join( '' ) + '</div>';
	}

	/** A small label drawn from the batch's colors, when the line has no picture. */
	function previewHtml( group ) {
		if ( group.image ) {
			return '<img src="' + escAttr( group.image ) + '" alt="" loading="lazy">';
		}
		var bg = '';
		var fg = '';
		group.setup.forEach( function ( s ) {
			if ( /^#/.test( s.value ) && /background|bg/i.test( s.label ) ) {
				bg = s.value;
			} else if ( /^#/.test( s.value ) && /text|font|ink/i.test( s.label ) ) {
				fg = s.value;
			}
		} );
		if ( ! bg && ! fg ) {
			return '';
		}
		var first = group.labels[ 0 ];
		var text = group.columns.slice( 0, 2 ).map( function ( c ) {
			var f = fieldOf( first, c.label );
			return f ? f.display : '';
		} ).filter( Boolean );
		var round = /circle|round/i.test( group.size + ' ' + group.name );
		return '<div class="ypn-ds__mini' + ( round ? ' is-round' : '' ) + '" style="background:' + escAttr( bg || '#fff' ) + ';color:' + escAttr( fg || '#141414' ) + '">' +
			( text[ 0 ] ? '<b>' + esc( text[ 0 ] ) + '</b>' : '' ) + ( text[ 1 ] ? '<span>' + esc( text[ 1 ] ) + '</span>' : '' ) +
		'</div>';
	}

	/** The label's picture, or a placeholder filled in once it's drawn (fillThumbs). */
	/**
	 * A customer's print-ready file: its name, a link to the original,
	 * and what the order form's check found (print-file.js), so a blurry
	 * or marked-up file is plain before printing.
	 */
	/** A customer file for label-print.js, with the label's size so trimming judges its shape. */
	function fileOf( label ) {
		var p = label.print;
		if ( ! p || ! p.file ) {
			return null;
		}
		return { url: p.file.url, mime: p.file.mime, exact: !! p.file.exact, grow: !! p.file.grow, widthMm: ( p.width_in || 0 ) * 25.4, heightMm: ( p.height_in || 0 ) * 25.4 };
	}

	function fileHtml( label ) {
		var file = label.print && label.print.file;
		if ( ! file ) {
			return '';
		}
		var c = file.check;
		var flags = [];
		var flag = function ( kind, text ) {
			flags.push( '<span class="ypn-ds__fflag is-' + kind + '">' + esc( text ) + '</span>' );
		};
		if ( file.guessed ) {
			flag( 'warn', 'Order’s only file, used for this label' );
		}
		if ( c ) {
			if ( c.blank ) {
				flag( 'bad', 'Looks blank' );
			}
			if ( c.vector ) {
				flag( 'ok', 'Vector' );
			} else if ( c.ppi ) {
				flag( c.ppi >= 300 ? 'ok' : ( c.ppi >= 200 ? 'warn' : 'bad' ), c.ppi + ' ppi' + ( c.ppi < 200 ? ', blurry' : '' ) );
			}
			flag( c.shape_ok ? 'ok' : 'bad', c.shape_ok ? 'Shape OK' : 'Different shape, edges cropped' );
			if ( c.marks ) {
				flag( 'warn', 'Had crop marks, trimmed' );
			} else if ( c.trimmed ) {
				flag( 'warn', 'White margin trimmed' );
			}
			if ( c.die_line ) {
				flag( 'bad', 'Pink die line in the art, it will print' );
			}
			if ( c.anyway ) {
				flag( 'bad', 'Customer chose Print it anyway' );
			}
		}
		// Uploaded print-ready art (print-art.js): what its checks found.
		( label.art && label.art.checks || [] ).forEach( function ( ch ) {
			flag( 'bad' === ch.level ? 'bad' : 'warn', ch.text );
		} );
		return '<div class="ypn-ds__file">' +
			'<a class="ypn-btn" href="' + escAttr( file.url ) + '" target="_blank" rel="noopener noreferrer" download title="' + escAttr( file.name ) + '">Original</a>' +
			( flags.length ? '<span class="ypn-ds__fflags">' + flags.join( '' ) + '</span>' : '' ) +
		'</div>';
	}

	function thumbHtml( label, state ) {
		var url = state.thumbs[ state.thumbKey( label ) ];
		return url
			? '<img src="' + escAttr( url ) + '" alt="Label ' + label.n + ' preview">'
			: '<span class="ypn-ds__artwait" data-ypn-ds-thumb="' + escAttr( label.key ) + '">Drawing…</span>';
	}

	/*
	 * Direct request (Jeff, 2026-12-09): "Can I just get the ability to
	 * edit these names before printing?" The order page's Edit labels
	 * data (label_lines), one label at a time, right under its row.
	 */
	function editLineOf( label, state ) {
		var parts = String( label.key ).split( ':' );
		var lines = ( state.order && state.order.label_lines ) || [];
		for ( var i = 0; i < lines.length; i++ ) {
			if ( String( lines[ i ].item_id ) !== parts[ 0 ] ) {
				continue;
			}
			for ( var j = 0; j < lines[ i ].labels.length; j++ ) {
				if ( String( lines[ i ].labels[ j ].index ) === parts[ 1 ] ) {
					return { line: lines[ i ], label: lines[ i ].labels[ j ] };
				}
			}
		}
		return null;
	}

	function editFormHtml( found ) {
		var fieldHtml = YP.next && YP.next.labelFieldHtml;
		if ( ! fieldHtml ) {
			return '';
		}
		return '<div class="ypn-ds__edit" data-ypn-ds-editform>' +
			'<div class="ypn-lfe__grid">' + found.label.fields.map( function ( field ) {
				return fieldHtml( found.line.item_id, found.label.index, field );
			} ).join( '' ) + '</div>' +
			'<div data-ypn-ds-editerror></div>' +
			'<div class="ypn-form__acts"><button type="button" class="ypn-btn ypn-btn--primary" data-ypn-ds-editsave>Save</button><button type="button" class="ypn-btn" data-ypn-ds-editcancel>Cancel</button></div>' +
			'<p class="ypn-muted">Changes the order (saved as an order note); the customer isn’t emailed. The preview and print files redraw after saving.</p>' +
		'</div>';
	}

	function rowHtml( group, label, state ) {
		var done = !! state.designed[ label.key ];
		var cls = 'ypn-ds__row' + ( done ? ' is-done' : '' ) + ( label.key === state.nextKey ? ' is-next' : '' ) + ( notesOf( label ).length ? ' has-notes' : '' );
		var cells = group.columns.map( function ( c ) {
			var f = fieldOf( label, c.label ) || {};
			return '<span class="ypn-ds__cell" data-col="' + escAttr( c.label ) + '">' + swatch( f.value ) + copyable( shortDisplay( f ) ) + '</span>';
		} ).join( '' );
		if ( ! group.columns.length ) {
			cells = '<span class="ypn-ds__cell">Label ' + ( group.labels.indexOf( label ) + 1 ) + '</span>';
		}
		var ex = label.exceptions.map( function ( e ) {
			return e.note
				? '<span class="ypn-ds__note"><b>' + esc( e.label ) + ':</b> ' + esc( e.display ) + '</span>'
				: '<span class="ypn-ds__diff">' + swatch( e.value ) + esc( e.label ) + ': ' + esc( shortDisplay( e ) ) + '</span>';
		} ).join( '' );
		var qrs = ! group.sharedQr && ( label.qr_codes || [] ).length
			? qrListHtml( label.qr_codes, 'order-' + slug( state.order.number ) + '-label-' + label.n + '-qr', state )
			: '';
		var art = '';
		if ( state.printable( label ) ) {
			art = '<div class="ypn-ds__art">' +
				'<button type="button" class="ypn-ds__artimg' + ( state.artBig[ label.key ] ? ' is-big' : '' ) + '" data-ypn-ds-artzoom="' + escAttr( label.key ) + '" title="' + ( state.artBig[ label.key ] ? 'Smaller' : 'Bigger' ) + '">' + thumbHtml( label, state ) + '</button>' +
				'<button type="button" class="ypn-btn" data-ypn-ds-pdf="' + escAttr( label.key ) + '" title="This label with its cut line, one copy">Print PDF</button>' +
				( editLineOf( label, state ) ? '<button type="button" class="ypn-btn" data-ypn-ds-edit="' + escAttr( label.key ) + '" title="Change this label’s name, strength, batch… before printing">Edit</button>' : '' ) +
				fileHtml( label ) +
				logoHtml( label ) +
				( notesOf( label ).length && state.noteSpot( label )
					? '<label class="ypn-ds__noteprint"' + ( state.note.print ? '' : ' hidden' ) + '><input type="checkbox" data-ypn-ds-noteskip="' + escAttr( label.key ) + '"' + ( state.note.skip.indexOf( label.key ) === -1 ? ' checked' : '' ) + '> Print note</label>'
					: '' ) +
			'</div>';
		}
		return '<div class="' + cls + '" data-key="' + escAttr( label.key ) + '">' +
			'<button type="button" class="ypn-ds__ck" role="checkbox" aria-checked="' + ( done ? 'true' : 'false' ) + '" aria-label="Designed" data-ypn-ds-check="' + escAttr( label.key ) + '"></button>' +
			'<span class="ypn-ds__n">' + label.n + '</span>' +
			'<span class="ypn-ds__cells">' + cells + '</span>' +
			'<span class="ypn-ds__q">' + Number( label.quantity ).toLocaleString() + '</span>' +
			( ex ? '<span class="ypn-ds__ex">' + ex + '</span>' : '' ) +
			art +
			qrs +
		'</div>';
	}

	/** The customer's logo (logo-upload.js): cleaned PNG and the file they uploaded. */
	function logoHtml( label ) {
		var logo = label.logo;
		if ( ! logo ) {
			return '';
		}
		return '<span class="ypn-ds__logo" title="Customer logo: ' + escAttr( logo.display || '' ) + '">Logo · ' + esc( logo.display || '' ) +
			' <a href="' + escAttr( logo.url ) + '" target="_blank" rel="noopener" download>PNG</a>' +
			( logo.original ? ' · <a href="' + escAttr( logo.original ) + '" download>Original</a>' : '' ) +
		'</span>';
	}

	function groupHtml( group, index, state ) {
		var done = group.labels.filter( function ( l ) { return state.designed[ l.key ]; } ).length;
		var all = done === group.labels.length;
		var open = state.open[ group.key ];
		var collapsed = all && ! open;
		var hiddenDone = state.hideDone && ! all ? done : 0;
		var rows = group.labels.filter( function ( l ) { return ! ( state.hideDone && ! all && state.designed[ l.key ] ); } );
		var firstPrintable = group.labels.filter( state.printable )[ 0 ];
		var preview = firstPrintable ? thumbHtml( firstPrintable, state ) : previewHtml( group );
		var noSvg = ! firstPrintable && group.labels.some( function ( l ) { return 'template' === l.kind; } );
		var layout = group.columns.length ? columnLayout( group ) : null;
		var cols = group.columns.length ? group.columns.map( function ( c ) { return '<span>' + esc( c.label ) + '</span>'; } ).join( '' ) : '<span>Label</span>';

		return '<section class="ypn-ds__batch' + ( all ? ' is-done' : '' ) + '" data-group="' + escAttr( group.key ) + '">' +
			'<header class="ypn-ds__bh">' +
				'<div class="ypn-ds__bt"><b>' + ( index + 1 ) + '. ' + esc( group.name ) + '</b>' +
					'<span>' + group.labels.length + ( 1 === group.labels.length ? ' label' : ' labels' ) + ' · ' + group.pieces.toLocaleString() + ' pcs</span>' +
					( group.labels.some( function ( l ) { return notesOf( l ).length; } ) ? '<span class="ypn-ds__noteflag" title="Read the design notes before printing">⚠ Design notes</span>' : '' ) +
					( group.labels.some( function ( l ) { return l.logo && l.logo.anyway; } ) ? '<span class="ypn-ds__noteflag" title="The customer kept a low-resolution logo after the warning. Check it before printing.">⚠ Low-res logo</span>' : '' ) +
					( group.holoBorder ? '<span class="ypn-ds__holoflag" title="Customer wants a bare holographic edge: the printed art sits ' + escAttr( mm( printSettings().holoBorderMm ) ) + ' inside the cut">Holo border</span>' : '' ) +
					'<span class="ypn-ds__mbar"><i style="width:' + ( done / group.labels.length * 100 ) + '%"></i></span><span>' + done + '/' + group.labels.length + '</span>' +
				'</div>' +
				'<div class="ypn-ds__btools">' +
					( collapsed
						? '<button type="button" class="ypn-btn" data-ypn-ds-open>All designed ✓ · Show</button>'
						: '<button type="button" class="ypn-btn" data-ypn-ds-copylist>Copy list</button>' +
							'<button type="button" class="ypn-btn ypn-ds__wide" data-ypn-ds-csv>CSV</button>' +
							( firstPrintable ? '<button type="button" class="ypn-btn" data-ypn-ds-sheet title="Every label in this batch × its quantity, with cut lines">Print sheet</button>' +
								'<button type="button" class="ypn-btn ypn-ds__wide" data-ypn-ds-send title="This batch’s sheet, straight to its VersaWorks hot folder">Send to VersaWorks</button>' : '' ) +
							( all ? '' : '<button type="button" class="ypn-btn ypn-ds__wide" data-ypn-ds-all>Check all</button>' ) ) +
				'</div>' +
			'</header>' +
			( collapsed ? '' :
				'<div class="ypn-ds__bb">' +
					'<div class="ypn-ds__setup"><h4>Set up once</h4>' +
						( preview ? '<div class="ypn-ds__pv">' + preview + '</div>' : '' ) +
						( noSvg ? '<p class="ypn-ds__nosvg">This template has no SVG file yet, so there’s no exact preview or print file. Upload one in Catalog › Templates.</p>' : '' ) +
						'<dl>' +
							( group.size ? '<dt>Size</dt><dd>' + copyable( group.size ) + '</dd>' : '' ) +
							( group.material ? '<dt>Material</dt><dd>' + copyable( group.material ) + '</dd>' : '' ) +
							( group.holoBorder ? '<dt>Holo border</dt><dd class="ypn-ds__holo">Yes · ' + esc( mm( printSettings().holoBorderMm ) ) + ' bare edge' +
								( firstPrintable ? '<em>Print files shrink the art inside the cut</em>' : '<em>Shrink your art ' + esc( mm( printSettings().holoBorderMm ) ) + ' in from the cut on every side</em>' ) + '</dd>' : '' ) +
							group.setup.map( function ( s ) {
								return '<dt>' + esc( s.label ) + '</dt><dd>' + swatch( s.value ) + copyable( shortDisplay( s ) ) + '</dd>';
							} ).join( '' ) +
							( null !== group.sameQty ? '<dt>Qty each</dt><dd>' + Number( group.sameQty ).toLocaleString() + '</dd>' : '' ) +
						'</dl>' +
						( group.sharedQr ? qrListHtml( group.sharedQr, 'order-' + slug( state.order.number ) + '-' + slug( group.name ) + '-qr', state ) : '' ) +
					'</div>' +
					'<div class="ypn-ds__rows" style="--cols:' + Math.max( 1, group.columns.length ) + ( layout ? ';--tpl:' + escAttr( layout.tpl ) + ';--minw:' + layout.minWidth + 'px' : '' ) + '">' +
						'<div class="ypn-ds__row ypn-ds__head"><span></span><span>#</span><span class="ypn-ds__cells">' + cols + '</span><span class="ypn-ds__q">Qty</span></div>' +
						( hiddenDone ? '<button type="button" class="ypn-ds__donebar" data-ypn-ds-showdone><i class="ypn-ds__ck" aria-hidden="true"></i>' + hiddenDone + ' designed · show</button>' : '' ) +
						rows.map( function ( l ) { return rowHtml( group, l, state ); } ).join( '' ) +
					'</div>' +
				'</div>' ) +
		'</section>';
	}

	function otherItemsHtml( items ) {
		if ( ! items.length ) {
			return '';
		}
		return '<section class="ypn-ds__batch ypn-ds__other"><header class="ypn-ds__bh"><div class="ypn-ds__bt"><b>Other items on this order</b></div></header>' +
			'<div class="ypn-ds__olist">' + items.map( function ( item ) {
				var files = item.files || [];
				return '<div class="ypn-ds__oi' + ( item.image_url ? ' has-img' : '' ) + '">' +
					( item.image_url
						? '<a class="ypn-ds__oimg" href="' + escAttr( files.length ? files[ 0 ].url : item.image_url ) + '" target="_blank" rel="noopener noreferrer" title="Open the customer’s file"><img src="' + escAttr( item.image_url ) + '" alt="" loading="lazy"></a>'
						: '' ) +
					'<div class="ypn-ds__obody"><b>' + esc( item.name ) + '</b> <span>× ' + Number( item.quantity ).toLocaleString() + '</span>' +
					( files.length ? '<div class="ypn-ds__ofiles">' + files.map( function ( f ) {
						return '<a href="' + escAttr( f.url ) + '" target="_blank" rel="noopener noreferrer" download>' + esc( f.name ) + '</a>';
					} ).join( '' ) + '</div>' : '' ) +
					stickerSendHtml( item.custom_order_id, item.print_layout, item.sent_at ) +
					( item.details.length ? '<dl>' + item.details.map( function ( d ) {
						return '<dt>' + esc( d.label ) + '</dt><dd>' + copyable( d.value ) + '</dd>';
					} ).join( '' ) + '</dl>' : '' ) +
				'</div></div>';
			} ).join( '' ) + '</div></section>';
	}

	/* ---------- View ---------- */

	/** "A-001 to A-020" on a label of 20: each printed copy gets its own number. */
	function copiesFor( label ) {
		var qty = label.quantity;
		var batch = ( label.fields || [] ).filter( function ( f ) { return f.id && /batch|lot/i.test( f.label ); } )[ 0 ];
		var raw = batch ? String( label.print.values[ batch.id ] || '' ) : '';
		var m = /^(.*?)(\d+)(\D*) to (.*?)(\d+)(\D*)$/.exec( raw );
		if ( ! m || qty < 2 || m[ 1 ] !== m[ 4 ] || m[ 3 ] !== m[ 6 ] ) {
			return null;
		}
		var first = parseInt( m[ 2 ], 10 );
		var last = parseInt( m[ 5 ], 10 );
		var step = ( last - first ) / ( qty - 1 );
		if ( step < 1 || step !== Math.floor( step ) || qty > 2000 ) {
			return null;
		}
		var copies = [];
		for ( var i = 0; i < qty; i++ ) {
			var n = String( first + i * step );
			while ( n.length < m[ 2 ].length ) {
				n = '0' + n;
			}
			var values = Object.assign( {}, label.print.values );
			values[ batch.id ] = m[ 1 ] + n + m[ 3 ];
			copies.push( values );
		}
		return copies;
	}

	/**
	 * Uploads one sheet PDF as a print job, in small pieces (any PHP or
	 * web server upload limit), for the Windows station script to drop
	 * into that material's VersaWorks hot folder (class-admin-print-queue-controller.php).
	 * meta: { order_id, keys } or { order_ids, sent_keys: { id: keys } } for a print run, plus material, filename.
	 */
	function uploadSheetJob( meta, blob, result, onProgress ) {
		return YP.request( api( 'admin/next/print-queue/sheet' ), {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify( Object.assign( {}, meta, {
				size: blob.size,
				pages: result.pages,
				length_in: result.length
			} ) )
		} ).then( function ( started ) {
			var step = started.chunk || 900 * 1024;
			var offset = 0;
			var last = null;
			function next() {
				if ( offset >= blob.size ) {
					return last;
				}
				var piece = blob.slice( offset, offset + step );
				return YP.request( api( 'admin/next/print-queue/sheet/' + started.job.id + '/chunk?offset=' + offset ), {
					method: 'POST',
					headers: { 'Content-Type': 'application/octet-stream' },
					body: piece
				} ).then( function ( res ) {
					offset += piece.size;
					last = res;
					if ( onProgress ) {
						onProgress( offset, blob.size );
					}
					return next();
				} );
			}
			return next();
		} );
	}

	/**
	 * A sticker, food label, pack, decal or skin's print file (built on
	 * the site with every copy ordered, cut and perf lines) straight to
	 * the station's VersaWorks hot folder for its material. Resolves the
	 * server's answer ({ job, copies, station_online }). remake 'R1': only
	 * that remake's copies.
	 */
	function sendStickerJob( customOrderId, remake ) {
		return YP.request( api( 'admin/next/print-queue/sticker' ), {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify( { custom_order_id: customOrderId, remake: remake || '', max_length_in: printSettings().maxLen } )
		} ).then( function ( res ) {
			return res && res.draw ? drawSticker( res ) : res;
		} );
	}

	/** A cap sticker whose art is an SVG: its panels drawn here, then uploaded like a Print runs sheet. */
	function drawSticker( res ) {
		var printer = window.YPLabelPrint;
		var l = res.draw;
		var p = l.print;
		if ( ! printer ) {
			return Promise.reject( new Error( 'The label printer code didn’t load. Reload the page.' ) );
		}
		var s = printSettings();
		var items = [ {
			file: fileOf( l ),
			values: p.values,
			width_in: p.width_in,
			height_in: p.height_in,
			shape: p.shape,
			cornerIn: p.corner_in,
			quantity: l.quantity,
			group: {
				key: String( res.order.id ),
				label: 'Order #' + res.order.number + ' · ' + ( res.order.customer || 'Guest' ) + ' · ' + l.quantity.toLocaleString() + ' stickers',
				code: printer.packCode ? printer.packCode( res.order.id, l.material ) : ''
			}
		} ];
		var sizes = { sheetWidthIn: s.width, marginIn: s.margin, gapIn: s.gapMm / 25.4, maxLengthIn: s.maxLen, panels: true, jobName: 'x' };
		var parts = printer.splitSheets( items, 0, sizes );
		var numbers = parts.length > 1 ? printer.sheetNumbers( parts, sizes ) : [];
		var chain = Promise.resolve();
		parts.forEach( function ( part, j ) {
			var last = j === parts.length - 1;
			chain = chain.then( function () {
				return printer.sheetPdf( part, Object.assign( {}, sizes, {
					cornerIn: cornerIn( s ),
					sheetNumbers: numbers[ j ] || null,
					jobName: 'Order #' + res.order.number + ' · ' + l.name + ' · ' + l.material + ( parts.length > 1 ? ' · file ' + ( j + 1 ) + ' of ' + parts.length : '' )
				} ) );
			} ).then( function ( result ) {
				return uploadSheetJob( {
					order_id: res.order.id,
					keys: last ? [ l.key ] : [], // Counts as sent with the file that finishes it.
					material: l.material,
					filename: parts.length > 1 ? l.filename.replace( /\.pdf$/i, '' ) + '-part-' + ( j + 1 ) + '-of-' + parts.length + '.pdf' : l.filename
				}, result.blob, result );
			} );
		} );
		return chain.then( function ( sent ) {
			return Object.assign( {}, sent, { copies: res.copies } );
		} );
	}

	/* What the file holds, for the button's tooltip. */
	var STICKER_LAYOUTS = {
		panels: 'Every label ordered on ship-size panels: cut line around each label, perf between panels (labels too big for a panel print full size, no perf)',
		die: 'Every sticker ordered on one sheet, each with a perf cut around it to pop out',
		kiss: 'Every sticker ordered: kiss cut around each, its backing perf cut apart',
		skin: 'Every skin ordered, kiss cut with its bleed, no perf',
		sheet: 'Every sheet ordered, perf cut at the sheet size',
		lettering: 'Every copy ordered, cut lines and weeding boxes',
		window: 'Every copy ordered, cut lines; wide ones turned to fit the roll'
	};

	/** "Send to VersaWorks" for one item, or '' when it has no site-made print file. */
	function stickerSendHtml( customOrderId, layout, sentAt ) {
		if ( ! customOrderId ) {
			return '';
		}
		var when = sentAt ? new Date( sentAt ) : null;
		return '<div class="ypn-sticker-send">' +
			'<button type="button" class="ypn-btn' + ( sentAt ? '' : ' ypn-btn--primary' ) + '" data-ypn-sticker-send="' + Number( customOrderId ) + '" title="' + escAttr( ( STICKER_LAYOUTS[ layout ] || 'Every copy ordered with its cut lines' ) + ', to this material’s VersaWorks hot folder' ) + '">' +
				( sentAt ? 'Send to VersaWorks again' : 'Send to VersaWorks' ) + '</button>' +
			( when && ! isNaN( when ) ? '<span class="ypn-sticker-send__when">Sent ' + esc( when.toLocaleString( [], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' } ) ) + '</span>' : '' ) +
		'</div>';
	}

	/** Click handler for any [data-ypn-sticker-send] button. */
	function onStickerSend( button, done ) {
		if ( button.disabled ) {
			return;
		}
		var label = button.textContent;
		button.disabled = true;
		button.textContent = 'Sending…';
		sendStickerJob( parseInt( button.getAttribute( 'data-ypn-sticker-send' ), 10 ) ).then( function ( r ) {
			var copies = Number( r.copies || 0 ).toLocaleString();
			button.textContent = r.station_online ? 'Sent ' + copies + ' to VersaWorks ✓' : 'Queued ' + copies + ', sends when the station is open';
			if ( done ) {
				done( r );
			}
		} ).catch( function ( e ) {
			button.textContent = ( e && e.message ) || 'Couldn’t send it. Try again.';
			setTimeout( function () {
				button.disabled = false;
				button.textContent = label;
			}, 4000 );
		} );
	}

	// One listener for the order page and the Production view.
	document.addEventListener( 'click', function ( e ) {
		var button = e.target && e.target.closest ? e.target.closest( '[data-ypn-sticker-send]' ) : null;
		if ( button ) {
			e.preventDefault();
			onStickerSend( button );
		}
	} );

	// Shared with the Print runs tab (print-runs.js), so a run's sheets are
	// laid out exactly like one order's.
	YP.sheetTools = {
		printSettings: printSettings,
		cornerIn: cornerIn,
		holoIn: holoIn,
		flagsOf: flagsOf,
		printedNote: printedNote,
		slug: slug,
		fileOf: fileOf,
		copiesFor: copiesFor,
		upload: uploadSheetJob,
		sendSticker: sendStickerJob,
		stickerSendHtml: stickerSendHtml,
		onStickerSend: onStickerSend
	};

	YP.views[ 'design-sheet' ] = function ( viewEl, subId ) {
		var id = parseInt( subId, 10 );
		if ( ! id ) {
			window.location.hash = '#/production';
			return;
		}

		var state = { order: null, groups: [], other: [], designed: {}, svgs: {}, qrBig: {}, hideDone: storedHide(), open: {}, nextKey: null, labelSvgs: {}, thumbs: {}, artBig: {}, setupOpen: false, note: { print: false, skip: [] } };
		var printer = window.YPLabelPrint && window.YPLabelSvg ? window.YPLabelPrint : null;

		/** A template label with an SVG file and a known size: drawable and printable. */
		state.printable = function ( label ) {
			return !! ( printer && label.print && ( label.print.file || state.labelSvgs[ label.print.svg ] ) );
		};
		/** The template's file has a spot for the order note. */
		state.noteSpot = function ( label ) {
			var svg = label.print ? state.labelSvgs[ label.print.svg ] : null;
			return !! ( svg && /data-yp-box="note"|data-flow-note=/.test( svg.markup || '' ) );
		};
		/** The words that print in the label's note spot. */
		state.printNote = function ( label ) {
			return printedNote( label, state.note.print && state.note.skip.indexOf( label.key ) === -1 );
		};
		state.thumbKey = function ( label ) {
			return label.key + '|' + JSON.stringify( label.print ? label.print.values : {} ) + ( state.noteSpot( label ) ? '|' + state.printNote( label ) : '' ) +
				( label.holo_border ? '|holo' + printSettings().holoBorderMm + '|' + printSettings().cornerMm : '' );
		};
		var saving = Promise.resolve();
		var toastTimer;
		var lastChecked = [];

		viewEl.innerHTML = '<div class="ypn-ds"><p class="yp-field__hint" style="padding:20px">Loading labels&hellip;</p></div>';
		document.title = 'Production view';

		function load( quiet ) {
			return Promise.all( [
				YP.request( api( 'admin/order/' + id ) ),
				YP.request( api( 'admin/order/' + id + '/design-sheet' ) )
			] ).then( function ( results ) {
				state.order = results[ 0 ];
				state.groups = groupLabels( results[ 1 ].labels || [] );
				state.other = results[ 1 ].other_items || [];
				state.designed = results[ 1 ].designed || {};
				state.svgs = results[ 1 ].qr_svgs || {};
				state.labelSvgs = results[ 1 ].label_svgs || {};
				state.replaced = results[ 1 ].replaced || 0;
				if ( ! noteDirty ) {
					state.note = results[ 1 ].print_note || { print: false, skip: [] };
					state.note.skip = state.note.skip || [];
				}
				draw();
			} ).catch( function ( error ) {
				if ( quiet ) {
					return;
				}
				viewEl.innerHTML = '<div class="ypn-ds"><p class="yp-form__error" style="margin:20px">Couldn’t load this order’s labels: ' + esc( error.message ) + '</p></div>';
			} );
		}

		function allLabels() {
			return state.groups.reduce( function ( a, g ) { return a.concat( g.labels ); }, [] );
		}

		function draw() {
			if ( ! document.body.contains( viewEl ) ) {
				return;
			}
			var order = state.order;
			var labels = allLabels();
			var done = labels.filter( function ( l ) { return state.designed[ l.key ]; } ).length;
			var next = labels.filter( function ( l ) { return ! state.designed[ l.key ]; } )[ 0 ];
			state.nextKey = next ? next.key : null;
			var number = ( /^\d+$/.test( String( order.number ) ) ? '#' : '' ) + order.number;
			document.title = number + ' · ' + done + '/' + labels.length + ' designed';

			var promise = order.promise && order.promise.ship_label ? 'Ship ' + order.promise.ship_label : '';
			var scrollY = window.scrollY;

			viewEl.innerHTML =
				'<div class="ypn-ds">' +
					'<div class="ypn-ds__top">' +
						'<div class="ypn-ds__id">' +
							'<a href="#/order/' + order.id + '" data-ypn-ds-order>' + esc( number ) + '</a>' +
							( order.express ? '<span class="ypn-tag-express">EXPRESS</span>' : '' ) +
							'<span class="ypn-ds__who">' + esc( order.customer_name || order.customer_email || 'Guest' ) + '</span>' +
							'<span class="ypn-ds__meta">' + [ order.label_summary, promise, state.replaced ? 'Uploaded art prints instead of ' + state.replaced + ( 1 === state.replaced ? ' form label' : ' form labels' ) : '' ].filter( Boolean ).map( esc ).join( ' · ' ) + '</span>' +
						'</div>' +
						'<div class="ypn-ds__prog">' +
							'<span><b>' + done + ' of ' + labels.length + '</b> designed</span>' +
							'<span class="ypn-ds__bar"><i style="width:' + ( labels.length ? done / labels.length * 100 : 0 ) + '%"></i></span>' +
							'<label class="ypn-ds__hide"><input type="checkbox" data-ypn-ds-hide' + ( state.hideDone ? ' checked' : '' ) + '> Hide designed</label>' +
						'</div>' +
						( labels.some( state.printable )
							? '<div class="ypn-ds__print">' +
								// Admin rebuild step 5: this screen is the design checklist; printing
								// normally happens on the Print floor with other orders on the same
								// vinyl. The single-order sheet and send stay for one-offs.
								'<a class="ypn-btn ypn-btn--primary" href="#/print-runs" data-ypn-ds-runs title="Print with the other ready orders on the same vinyl">Print in Print runs</a>' +
								'<button type="button" class="ypn-btn" data-ypn-ds-sheetall title="Every label × its quantity, with cut lines, one file per material">Sheet for this order only</button>' +
								'<button type="button" class="ypn-btn" data-ypn-ds-sendall title="This order’s sheets alone, sent straight to each material’s VersaWorks hot folder by the print station">Send this order alone</button>' +
								setupHtml() +
							'</div>'
							: '' ) +
					'</div>' +
					'<div class="ypn-ds__body">' +
						// Add-on orders going in the same box (next.js).
						( YP.next && YP.next.linkedOrdersHtml ? YP.next.linkedOrdersHtml( order, 'sheet' ) : '' ) +
						notesBannerHtml( labels ) +
						( labels.some( function ( l ) { return notesOf( l ).length && state.printable( l ); } ) ? noteCardHtml() : '' ) +
						( labels.length
							? ( labels.length === done ? '<div class="ypn-ds__alldone">All ' + labels.length + ' labels designed. Nice work.</div>' : '' ) +
								state.groups.map( function ( g, i ) { return groupHtml( g, i, state ); } ).join( '' )
							: '<p class="yp-field__hint">This order has no label text to design. Open the order for its artwork and details.</p>' ) +
						otherItemsHtml( state.other ) +
					'</div>' +
				'</div>' +
				'<div class="ypn-ds__toast" data-ypn-ds-toast hidden></div>';
			window.scrollTo( 0, scrollY );
			fillThumbs();
		}

		/** "Print design notes on labels": the switch and what it will do. */
		function noteCardHtml() {
			return '<div class="ypn-ds__pnote">' +
				'<label class="ypn-ds__pnote-print"><input type="checkbox" data-ypn-ds-noteprint' + ( state.note.print ? ' checked' : '' ) + '> Print design notes on labels</label>' +
				'<span class="ypn-ds__pnote-status" data-ypn-ds-notestatus>' + noteStatus() + '</span>' +
			'</div>';
		}

		function noteStatus() {
			var noted = allLabels().filter( function ( l ) { return notesOf( l ).length && state.printable( l ); } );
			if ( ! state.note.print ) {
				return noted.length + ( 1 === noted.length ? ' label has' : ' labels have' ) + ' design notes. Tick to print each label’s notes on it. Off, they’re just for you.';
			}
			var spot = noted.filter( state.noteSpot );
			var on = spot.filter( function ( l ) { return state.note.skip.indexOf( l.key ) === -1; } ).length;
			var skipped = spot.length - on;
			var missing = noted.length - spot.length;
			if ( ! spot.length ) {
				return '<b>Won’t print yet:</b> these designs have no spot for notes.';
			}
			return '<b>Printing notes on ' + on + ( 1 === on ? ' label' : ' labels' ) + '.</b>' +
				( skipped ? ' ' + skipped + ' left off (untick Print note on a label to leave it off).' : ' Untick Print note on a label to leave it off.' ) +
				( missing ? ' ' + missing + ( 1 === missing ? ' label’s template has' : ' labels’ templates have' ) + ' no note spot yet.' : '' );
		}

		var noteDirty = false;
		/** Saves the switch / skips and redraws only what changed (keeps the page where it is). */
		function noteChanged() {
			noteDirty = true;
			var status = viewEl.querySelector( '[data-ypn-ds-notestatus]' );
			if ( status ) {
				status.innerHTML = noteStatus();
			}
			Array.prototype.forEach.call( viewEl.querySelectorAll( '[data-ypn-ds-noteskip]' ), function ( box ) {
				var key = box.getAttribute( 'data-ypn-ds-noteskip' );
				box.checked = state.note.skip.indexOf( key ) === -1;
				box.closest( '.ypn-ds__noteprint' ).hidden = ! state.note.print;
			} );
			refreshThumbs();
			var sent = { print: state.note.print, skip: state.note.skip.slice() };
			saving = saving.then( function () {
				return YP.request( api( 'admin/order/' + id + '/print-note' ), {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify( sent )
				} );
			} ).then( function () {
				if ( sent.print === state.note.print && sent.skip.join() === state.note.skip.join() ) {
					noteDirty = false;
				}
			} ).catch( function ( error ) {
				toast( 'Couldn’t save: ' + esc( error.message ), 6000 );
			} );
		}

		/** Swaps each label picture for the current note without redrawing the page (keeps typing focus). */
		function refreshThumbs() {
			Array.prototype.forEach.call( viewEl.querySelectorAll( '[data-ypn-ds-artzoom]' ), function ( btn ) {
				var label = labelByKey( btn.getAttribute( 'data-ypn-ds-artzoom' ) );
				if ( label && state.noteSpot( label ) ) {
					btn.innerHTML = thumbHtml( label, state );
				}
			} );
			fillThumbs();
		}

		/** Every label with design notes, listed before anything is printed. */
		function notesBannerHtml( labels ) {
			var noted = labels.filter( function ( l ) { return flagsOf( l, state.noteSpot( l ) ).length; } );
			if ( ! noted.length ) {
				return '';
			}
			return '<div class="ypn-ds__notes" role="note">' +
				'<b>⚠ ' + noted.length + ( 1 === noted.length ? ' label has' : ' labels have' ) + ' design notes.</b> Check these before printing the sheet, in case one needs something custom.' +
				'<ul>' + noted.map( function ( l ) {
					return '<li><button type="button" class="ypn-ds__notejump" data-ypn-ds-jump="' + escAttr( l.key ) + '">#' + l.n + ' ' + esc( shortName( l ) ) + '</button> ' +
						flagsOf( l, state.noteSpot( l ) ).map( function ( f ) { return '<span>' + esc( f.display ) + '</span>'; } ).join( ' ' ) + '</li>';
				} ).join( '' ) + '</ul>' +
			'</div>';
		}

		function shortName( label ) {
			var first = ( label.fields || [] ).filter( function ( f ) { return 'color_choice' !== f.type && f.display && ! NOTE_RE.test( f.label ); } )[ 0 ];
			return first ? first.display : label.name;
		}

		/* ---------- Label pictures + print files ---------- */

		function labelByKey( key ) {
			return allLabels().filter( function ( l ) { return l.key === key; } )[ 0 ];
		}

		var drawing = false;
		/** Draws missing label pictures one at a time (a big order stays responsive). */
		function fillThumbs() {
			if ( drawing || ! printer ) {
				return;
			}
			var spot = viewEl.querySelector( '[data-ypn-ds-thumb]' );
			if ( ! spot ) {
				return;
			}
			var label = labelByKey( spot.getAttribute( 'data-ypn-ds-thumb' ) );
			if ( ! label || ! state.printable( label ) ) {
				spot.removeAttribute( 'data-ypn-ds-thumb' );
				fillThumbs();
				return;
			}
			drawing = true;
			var tk = state.thumbKey( label );
			var note = state.noteSpot( label ) ? state.printNote( label ) : '';
			var s = printSettings();
			var border = printer.holoBorder( { holoBorderIn: holoIn( label, s ), width_in: label.print.width_in, shape: label.print.shape, corner: label.print.corner }, { cornerIn: cornerIn( s ) } );
			if ( border ) {
				border.edge = true; // Silver strip on screen only; print files leave it unprinted.
			}
			printer.image( state.labelSvgs[ label.print.svg ] || null, label.print.values, { widthPx: 720, qrSvgs: state.svgs, note: note, border: border, file: fileOf( label ) } ).then( function ( canvas ) {
				return new Promise( function ( resolve ) {
					canvas.toBlob( function ( blob ) { resolve( blob ? URL.createObjectURL( blob ) : '' ); }, 'image/png' );
				} );
			} ).then( function ( url ) {
				state.thumbs[ tk ] = url;
			} ).catch( function () {
				state.thumbs[ tk ] = '';
			} ).then( function () {
				drawing = false;
				if ( tk !== state.thumbKey( label ) ) {
					fillThumbs(); // The note changed while drawing: draw it again.
					return;
				}
				Array.prototype.forEach.call( viewEl.querySelectorAll( '[data-ypn-ds-thumb="' + label.key.replace( /"/g, '' ) + '"]' ), function ( el ) {
					el.outerHTML = state.thumbs[ tk ]
						? '<img src="' + escAttr( state.thumbs[ tk ] ) + '" alt="Label ' + label.n + ' preview">'
						: '<span class="ypn-ds__artwait is-error">Couldn’t draw</span>';
				} );
				fillThumbs();
			} );
		}

		function printItem( label ) {
			var p = label.print;
			return {
				svgData: state.labelSvgs[ p.svg ] || null,
				// A customer's own print-ready file (Custom Labels row).
				file: fileOf( label ),
				values: p.values,
				width_in: p.width_in,
				height_in: p.height_in,
				shape: p.shape,
				corner: p.corner,
				cornerIn: null != p.corner_in ? p.corner_in : null,
				quantity: label.quantity,
				copies: p.file ? null : copiesFor( label ),
				note: state.noteSpot( label ) ? state.printNote( label ) : '',
				holoBorderIn: holoIn( label )
			};
		}

		/** "Order #1234 · Jane Smith · Holographic": printed along the top of every sheet so orders don't get mixed up. */
		function jobName( material ) {
			var o = state.order;
			var who = o.customer_name || o.customer_email || 'Guest';
			return 'Order ' + ( /^\d+$/.test( String( o.number ) ) ? '#' : '' ) + o.number + ' · ' + who + ( material ? ' · ' + material : '' );
		}

		/** The Print runs "Ship-size perf panels" switch (localStorage, on by default). */
		function panelsOn() {
			try { return '0' !== window.localStorage.getItem( 'ypPrintRunPanels' ); } catch ( e ) { return true; }
		}

		function fileBase() {
			return 'order-' + slug( state.order.number );
		}

		/**
		 * The vinyl a file prints on, for its name (direct request: name
		 * the print file by order number and the material to load), e.g.
		 * "holographic" or "white-gloss-and-clear" for a mixed sheet.
		 */
		function materialPart( labels ) {
			var names = [];
			labels.forEach( function ( l ) {
				var m = l.material ? slug( l.material ) : '';
				if ( m && names.indexOf( m ) < 0 ) {
					names.push( m );
				}
			} );
			return names.length ? '-' + names.join( '-and-' ) : '';
		}

		var busy = false;
		function runPrint( work, label ) {
			if ( busy ) {
				toast( 'Still making the last file…' );
				return;
			}
			busy = true;
			toast( esc( label ) + '…', 600000 );
			work().then( function ( msg ) {
				toast( msg || 'Downloaded.', msg && msg.length > 90 ? 10000 : 4000 );
			} ).catch( function ( error ) {
				toast( 'Couldn’t make the file: ' + esc( error.message ), 8000 );
			} ).then( function () {
				busy = false;
			} );
		}

		function oneLabelPdf( label ) {
			if ( ! label.print.width_in ) {
				toast( 'This label’s size has no measurements, so it can’t be cut. Set its print size in Catalog › Sizes.', 6000 );
				return;
			}
			var s = printSettings();
			runPrint( function () {
				return printer.labelPdf( printItem( label ), { qrSvgs: state.svgs, cornerIn: cornerIn( s ) } ).then( function ( blob ) {
					saveBlob( blob, fileBase() + materialPart( [ label ] ) + '-label-' + label.n + '-cut.pdf' );
				} );
			}, 'Making label ' + label.n + '’s PDF' );
		}

		var pendingSheet = null;

		/** One order's sheet as a print job (uploadSheetJob). keys: the labels on it, so the order's status can follow (class-order-print-progress.php). */
		function uploadSheet( blob, material, filename, result, onProgress, keys ) {
			return uploadSheetJob( { order_id: state.order.id, material: material, filename: filename, keys: keys || [] }, blob, result, onProgress );
		}

		/** Sheet PDFs for every label: one file per material, never mixed. send: queue them for VersaWorks instead of downloading. */
		function sheets( labels, nameExtra, notesChecked, send ) {
			var printable = labels.filter( state.printable );
			var noted = printable.filter( function ( l ) { return flagsOf( l, state.noteSpot( l ) ).length; } );
			if ( noted.length && ! notesChecked ) {
				// Direct request: flag special design notes before printing the whole sheet.
				pendingSheet = function () { sheets( labels, nameExtra, true, send ); };
				toast( '<b>⚠ ' + noted.length + ( 1 === noted.length ? ' label on this sheet has' : ' labels on this sheet have' ) + ' design notes:</b><ul class="ypn-ds__toastnotes">' +
					noted.map( function ( l ) {
						return '<li>#' + l.n + ' ' + esc( shortName( l ) ) + ': ' + flagsOf( l, state.noteSpot( l ) ).map( function ( f ) { return esc( f.display ); } ).join( ' · ' ) + '</li>';
					} ).join( '' ) + '</ul>' +
					'<button type="button" class="ypn-ds__undo" data-ypn-ds-printanyway>Checked, print sheet</button>', 60000 );
				return;
			}
			var sized = printable.filter( function ( l ) { return l.print.width_in; } );
			var skipped = labels.length - sized.length;
			if ( ! sized.length ) {
				toast( 'None of these labels has an SVG template file and a measured size, so there’s nothing to lay out.', 6000 );
				return;
			}
			// Direct request: a sheet never mixes materials, each one is its
			// own file (its own media on the printer).
			var order = [];
			var byMaterial = {};
			sized.forEach( function ( l ) {
				var m = l.material || 'labels';
				if ( ! byMaterial[ m ] ) {
					byMaterial[ m ] = [];
					order.push( m );
				}
				byMaterial[ m ].push( l );
			} );
			var s = printSettings();
			var pieces = sized.reduce( function ( a, l ) { return a + l.quantity; }, 0 );
			var stationUp = false;
			runPrint( function () {
				var made = [];
				var chain = Promise.resolve();
				order.forEach( function ( m, i ) {
					var group = byMaterial[ m ];
					// Ship-size perf panels like Print runs (same switch,
					// on by default): Jeff sent a single order to VersaWorks
					// from here and got no perf (2026-12-17).
					var count = group.reduce( function ( a, l ) { return a + l.quantity; }, 0 );
					var orderGroup = {
						key: String( state.order.id ),
						label: jobName( '' ) + ' · ' + count.toLocaleString() + ( 1 === count ? ' label' : ' labels' ),
						code: printer.packCode ? printer.packCode( state.order.id, 'labels' === m ? '' : m ) : ''
					};
					var items = group.map( function ( l ) { return Object.assign( printItem( l ), { group: orderGroup, labelKey: l.key } ); } );
					// About 200 labels a file (Sheet setup), so big orders don't make one huge sheet.
					var sizes = { sheetWidthIn: s.width, marginIn: s.margin, gapIn: s.gapMm / 25.4, maxLengthIn: s.maxLen, panels: panelsOn(), jobName: 'x' };
					var parts = printer.splitSheets( items, s.perFile, sizes );
					// Each order's sheets numbered across every file (Scan-to-pack needs them all).
					var numbers = parts.length > 1 && printer.sheetNumbers ? printer.sheetNumbers( parts, sizes ) : [];
					parts.forEach( function ( part, j ) {
						var partName = parts.length > 1 ? ' · file ' + ( j + 1 ) + ' of ' + parts.length : '';
						chain = chain.then( function () {
							return printer.sheetPdf( part, {
								sheetWidthIn: s.width,
								marginIn: s.margin,
								gapIn: s.gapMm / 25.4,
								maxLengthIn: s.maxLen,
								cornerIn: cornerIn( s ),
								qrSvgs: state.svgs,
								jobName: jobName( 'labels' === m ? '' : m ) + partName,
								panels: panelsOn(),
								sheetNumbers: numbers[ j ] || null,
								onProgress: function ( done, total ) {
									toast( 'Drawing ' + esc( m ) + esc( partName ) + ( order.length > 1 ? ' (material ' + ( i + 1 ) + ' of ' + order.length + ')' : '' ) + '… ' + done + ' of ' + total, 600000 );
								}
							} ).then( function ( result ) {
								var filename = fileBase() + materialPart( group ) + ( nameExtra ? '-' + slug( nameExtra ) : '' ) + ( parts.length > 1 ? '-part-' + ( j + 1 ) + '-of-' + parts.length : '' ) + '-sheet.pdf';
								var n = part.reduce( function ( a, it ) { return a + it.quantity; }, 0 );
								var line = esc( m ) + esc( partName ) + ' ' + ( parts.length > 1 ? '(' + n.toLocaleString() + ' labels) ' : '' ) + result.length.toFixed( 1 ) + '"' + ( result.pages > 1 ? ' on ' + result.pages + ' pages' : '' ) +
									( result.panels ? ' on ' + result.panels.count + ( 1 === result.panels.count ? ' perf panel' : ' perf panels' ) : '' ) +
									( result.panelMiss ? ' as a plain sheet, no perf (' + esc( result.panelMiss ) + ')' : '' );
								if ( send ) {
									// A label split across files counts as sent with the file that finishes it.
									var keys = part.filter( function ( it ) { return false !== it.lastPart; } ).map( function ( it ) { return it.labelKey; } );
									return uploadSheet( result.blob, 'labels' === m ? '' : m, filename, result, function ( sent, size ) {
										toast( 'Sending ' + esc( m ) + esc( partName ) + ' to the print station… ' + Math.round( sent / size * 100 ) + '%', 600000 );
									}, keys ).then( function ( res ) {
										made.push( line );
										stationUp = !! ( res && res.script_online );
									} );
								}
								saveBlob( result.blob, filename );
								made.push( line );
								// A moment between downloads so the browser keeps them all.
								return new Promise( function ( r ) { setTimeout( r, 400 ); } );
							} );
						} );
					} );
				} );
				return chain.then( function () {
					if ( send ) {
						return pieces.toLocaleString() + ' labels sent to VersaWorks' +
							( order.length > 1 ? ', one file per material: ' : ': ' ) + made.join( ', ' ) + '.' +
							( stationUp ? ' The print station is dropping them in the hot folders now.' : ' <b>The print station on the print computer isn’t on</b>, so they’ll go in when it starts.' ) +
							( skipped ? ' ' + skipped + ( 1 === skipped ? ' label was' : ' labels were' ) + ' left off (no SVG file or no size).' : '' );
					}
					return pieces.toLocaleString() + ' labels laid out' +
						( order.length > 1 ? ' in ' + order.length + ' files, one per material: ' : ': ' ) + made.join( ', ' ) + '.' +
						( skipped ? ' ' + skipped + ( 1 === skipped ? ' label was' : ' labels were' ) + ' left off (no SVG file or no size).' : '' );
				} );
			}, send ? 'Making the sheet for VersaWorks' : 'Making the print sheet' );
		}

		function setupHtml() {
			var s = printSettings();
			var input = function ( key, label, step, hint ) {
				return '<label class="ypn-ds__set"><span>' + label + '</span><input type="number" min="0" step="' + step + '" value="' + s[ key ] + '" data-ypn-ds-set="' + key + '"><em>' + hint + '</em></label>';
			};
			return '<details class="ypn-ds__setup-print"' + ( state.setupOpen ? ' open' : '' ) + ' data-ypn-ds-setup>' +
				'<summary>Sheet setup · ' + inches( s.width ) + ' wide</summary>' +
				'<div class="ypn-ds__sets">' +
					input( 'width', 'Media width', '0.1', 'in, printable width' ) +
					input( 'margin', 'Margin', '0.0625', 'in, around the edge' ) +
					input( 'gapMm', 'Gap', '0.1', 'mm between cut lines (3mm minimum)' ) +
					input( 'maxLen', 'Max sheet length', '1', 'in, longer runs go as more files so cuts stay straight, 0 = no limit' ) +
					input( 'cornerMm', 'Rounded corners', '0.5', 'mm radius, when the customer picked Rounded' ) +
					input( 'holoBorderMm', 'Holo border', '0.25', 'mm of bare holographic edge, when the customer picked the border' ) +
					input( 'perFile', 'Labels per file', '10', 'about this many per VersaWorks file, 0 = one file' ) +
				'</div>' +
				'<p class="yp-field__hint">Saved on this computer. Cut lines are a CutContour spot color for VersaWorks.</p>' +
			'</details>';
		}

		function toast( html, ms ) {
			var el = viewEl.querySelector( '[data-ypn-ds-toast]' );
			if ( ! el ) {
				return;
			}
			el.innerHTML = html;
			el.hidden = false;
			clearTimeout( toastTimer );
			toastTimer = setTimeout( function () { el.hidden = true; }, ms || 1800 );
		}

		function copy( text ) {
			var done = function () { toast( 'Copied <b>' + esc( text.length > 40 ? text.slice( 0, 40 ) + '…' : text ) + '</b>' ); };
			if ( navigator.clipboard && navigator.clipboard.writeText ) {
				navigator.clipboard.writeText( text ).then( done, function () { fallbackCopy( text ); done(); } );
			} else {
				fallbackCopy( text );
				done();
			}
		}

		function fallbackCopy( text ) {
			var ta = document.createElement( 'textarea' );
			ta.value = text;
			ta.style.position = 'fixed';
			ta.style.opacity = '0';
			document.body.appendChild( ta );
			ta.select();
			try { document.execCommand( 'copy' ); } catch ( e ) {}
			document.body.removeChild( ta );
		}

		// Saves one at a time, in click order, so quick clicks can't overwrite each other.
		function setDesigned( keys, done ) {
			var before = {};
			keys.forEach( function ( k ) {
				before[ k ] = state.designed[ k ];
				if ( done ) {
					state.designed[ k ] = state.designed[ k ] || Math.floor( Date.now() / 1000 );
				} else {
					delete state.designed[ k ];
				}
			} );
			draw();
			saving = saving.then( function () {
				return YP.request( api( 'admin/order/' + id + '/designed' ), {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify( { keys: keys, done: done } )
				} );
			} ).then( function ( res ) {
				if ( res && res.designed ) {
					state.designed = res.designed;
				}
			} ).catch( function ( error ) {
				keys.forEach( function ( k ) {
					if ( before[ k ] ) {
						state.designed[ k ] = before[ k ];
					} else {
						delete state.designed[ k ];
					}
				} );
				draw();
				toast( 'Couldn’t save: ' + esc( error.message ) );
			} );
		}

		function groupOf( el ) {
			var box = el.closest( '[data-group]' );
			var key = box && box.getAttribute( 'data-group' );
			return state.groups.filter( function ( g ) { return g.key === key; } )[ 0 ];
		}

		function groupRows( group ) {
			return group.labels.map( function ( label ) {
				var cols = group.columns.length ? group.columns.map( function ( c ) {
					var f = fieldOf( label, c.label );
					return f ? f.display : '';
				} ) : [ 'Label ' + ( group.labels.indexOf( label ) + 1 ) ];
				return cols;
			} );
		}

		function downloadCsv( group ) {
			var names = [];
			group.labels.forEach( function ( l ) {
				l.fields.forEach( function ( f ) {
					if ( names.indexOf( f.label ) === -1 ) {
						names.push( f.label );
					}
				} );
			} );
			var cell = function ( v ) {
				v = String( null === v || undefined === v ? '' : v );
				return /[",\n]/.test( v ) ? '"' + v.replace( /"/g, '""' ) + '"' : v;
			};
			var qrNames = [];
			group.labels.forEach( function ( l ) {
				( l.qr_codes || [] ).forEach( function ( q ) {
					if ( qrNames.indexOf( q.label ) === -1 ) {
						qrNames.push( q.label );
					}
				} );
			} );
			var lines = [ [ '#', 'Size', 'Material' ].concat( names, qrNames, [ 'Quantity', 'Designed' ] ).map( cell ).join( ',' ) ];
			group.labels.forEach( function ( l ) {
				lines.push( [ l.n, l.size, l.material ].concat( names.map( function ( name ) {
					var f = fieldOf( l, name );
					return f ? f.display : '';
				} ), qrNames.map( function ( name ) {
					var q = ( l.qr_codes || [] ).filter( function ( c ) { return c.label === name; } )[ 0 ];
					return q ? q.url : '';
				} ), [ l.quantity, state.designed[ l.key ] ? 'yes' : '' ] ).map( cell ).join( ',' ) );
			} );
			var blob = new Blob( [ '﻿' + lines.join( '\r\n' ) ], { type: 'text/csv' } );
			saveBlob( blob, 'order-' + state.order.number + '-' + group.name.replace( /[^a-z0-9]+/gi, '-' ).toLowerCase() + '.csv' );
		}

		function saveBlob( blob, filename ) {
			var a = document.createElement( 'a' );
			a.href = URL.createObjectURL( blob );
			a.download = filename;
			document.body.appendChild( a );
			a.click();
			setTimeout( function () { URL.revokeObjectURL( a.href ); a.remove(); }, 500 );
		}

		viewEl.addEventListener( 'click', function ( e ) {
			var t = e.target;
			var cp = t.closest( '[data-copy]' );
			if ( cp ) {
				copy( cp.getAttribute( 'data-copy' ) );
				return;
			}
			var qrZoom = t.closest( '[data-ypn-ds-qrzoom]' );
			if ( qrZoom ) {
				var zoomUrl = qrZoom.getAttribute( 'data-ypn-ds-qrzoom' );
				state.qrBig[ zoomUrl ] = ! state.qrBig[ zoomUrl ];
				draw();
				return;
			}
			var qrSvg = t.closest( '[data-ypn-ds-qrsvg]' );
			if ( qrSvg ) {
				var svgText = state.svgs[ qrSvg.getAttribute( 'data-ypn-ds-qrsvg' ) ];
				if ( svgText ) {
					saveBlob( new Blob( [ '<?xml version="1.0" encoding="UTF-8"?>\n' + svgText ], { type: 'image/svg+xml' } ), qrSvg.getAttribute( 'data-name' ) + '.svg' );
				}
				return;
			}
			var artZoom = t.closest( '[data-ypn-ds-artzoom]' );
			if ( artZoom ) {
				var artKey = artZoom.getAttribute( 'data-ypn-ds-artzoom' );
				state.artBig[ artKey ] = ! state.artBig[ artKey ];
				artZoom.classList.toggle( 'is-big', state.artBig[ artKey ] );
				return;
			}
			var editBtn = t.closest( '[data-ypn-ds-edit]' );
			if ( editBtn ) {
				var editRow = editBtn.closest( '.ypn-ds__row' );
				var open = viewEl.querySelector( '[data-ypn-ds-editform]' );
				var wasHere = open && open.previousElementSibling === editRow;
				if ( open ) {
					open.remove();
				}
				var found = ! wasHere && editLineOf( labelByKey( editBtn.getAttribute( 'data-ypn-ds-edit' ) ) || {}, state );
				if ( found && editRow ) {
					editRow.insertAdjacentHTML( 'afterend', editFormHtml( found ) );
					if ( YP.next.mountLogoBoxes && editRow.nextElementSibling ) {
						YP.next.mountLogoBoxes( editRow.nextElementSibling, [ { item_id: found.line.item_id, labels: [ found.label ] } ] );
					}
					var first = editRow.nextElementSibling && editRow.nextElementSibling.querySelector( 'input, textarea, select' );
					if ( first ) {
						first.focus();
					}
				}
				return;
			}
			if ( t.closest( '[data-ypn-ds-editcancel]' ) ) {
				var cancelForm = t.closest( '[data-ypn-ds-editform]' );
				if ( cancelForm ) {
					cancelForm.remove();
				}
				return;
			}
			var editSave = t.closest( '[data-ypn-ds-editsave]' );
			if ( editSave ) {
				var form = editSave.closest( '[data-ypn-ds-editform]' );
				var changes = {};
				form.querySelectorAll( '[data-ypn-lf]' ).forEach( function ( input ) {
					var p = input.getAttribute( 'data-ypn-lf' ).split( '|' );
					changes[ p[ 0 ] ] = changes[ p[ 0 ] ] || {};
					changes[ p[ 0 ] ][ p[ 1 ] ] = changes[ p[ 0 ] ][ p[ 1 ] ] || {};
					changes[ p[ 0 ] ][ p[ 1 ] ][ p.slice( 2 ).join( '|' ) ] = input.value;
				} );
				editSave.disabled = true;
				editSave.textContent = 'Saving…';
				YP.request( api( 'admin/order/' + id + '/label-details' ), {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify( { changes: changes, quantities: {} } )
				} ).then( function () {
					return load( true );
				} ).catch( function ( error ) {
					editSave.disabled = false;
					editSave.textContent = 'Save';
					form.querySelector( '[data-ypn-ds-editerror]' ).innerHTML = '<p class="yp-form__error">' + esc( error.message ) + '</p>';
				} );
				return;
			}
			var pdfBtn = t.closest( '[data-ypn-ds-pdf]' );
			if ( pdfBtn ) {
				var pdfLabel = labelByKey( pdfBtn.getAttribute( 'data-ypn-ds-pdf' ) );
				if ( pdfLabel ) {
					oneLabelPdf( pdfLabel );
				}
				return;
			}
			if ( t.closest( '[data-ypn-ds-printanyway]' ) ) {
				var go = pendingSheet;
				pendingSheet = null;
				if ( go ) {
					go();
				}
				return;
			}
			var jump = t.closest( '[data-ypn-ds-jump]' );
			if ( jump ) {
				var row = viewEl.querySelector( '.ypn-ds__row[data-key="' + jump.getAttribute( 'data-ypn-ds-jump' ).replace( /"/g, '' ) + '"]' );
				if ( row ) {
					row.scrollIntoView( { block: 'center', behavior: 'smooth' } );
					row.classList.add( 'is-flash' );
					setTimeout( function () { row.classList.remove( 'is-flash' ); }, 1600 );
				}
				return;
			}
			if ( t.closest( '[data-ypn-ds-sheetall]' ) ) {
				sheets( allLabels(), '' );
				return;
			}
			if ( t.closest( '[data-ypn-ds-sendall]' ) ) {
				sheets( allLabels(), '', false, true );
				return;
			}
			var ck = t.closest( '[data-ypn-ds-check]' );
			if ( ck ) {
				var key = ck.getAttribute( 'data-ypn-ds-check' );
				var checking = ! state.designed[ key ];
				setDesigned( [ key ], checking );
				if ( checking && state.hideDone ) {
					// The row hides once checked; a slip is one tap to undo.
					lastChecked = [ key ];
					toast( 'Marked designed <button type="button" class="ypn-ds__undo" data-ypn-ds-undo>Undo</button>', 5000 );
				}
				return;
			}
			if ( t.closest( '[data-ypn-ds-undo]' ) ) {
				if ( lastChecked.length ) {
					setDesigned( lastChecked, false );
					lastChecked = [];
				}
				var toastEl = viewEl.querySelector( '[data-ypn-ds-toast]' );
				if ( toastEl ) {
					toastEl.hidden = true;
				}
				return;
			}
			var group;
			if ( t.closest( '[data-ypn-ds-all]' ) && ( group = groupOf( t ) ) ) {
				setDesigned( group.labels.map( function ( l ) { return l.key; } ).filter( function ( k ) { return ! state.designed[ k ]; } ), true );
				return;
			}
			if ( t.closest( '[data-ypn-ds-copylist]' ) && ( group = groupOf( t ) ) ) {
				copy( groupRows( group ).map( function ( r ) { return r.join( '\t' ); } ).join( '\n' ) );
				return;
			}
			if ( t.closest( '[data-ypn-ds-sheet]' ) && ( group = groupOf( t ) ) ) {
				sheets( group.labels, group.name );
				return;
			}
			if ( t.closest( '[data-ypn-ds-send]' ) && ( group = groupOf( t ) ) ) {
				sheets( group.labels, group.name, false, true );
				return;
			}
			if ( t.closest( '[data-ypn-ds-csv]' ) && ( group = groupOf( t ) ) ) {
				downloadCsv( group );
				return;
			}
			if ( t.closest( '[data-ypn-ds-open]' ) && ( group = groupOf( t ) ) ) {
				state.open[ group.key ] = true;
				draw();
				return;
			}
			if ( t.closest( '[data-ypn-ds-showdone]' ) ) {
				state.hideDone = false;
				storeHide( false );
				draw();
				return;
			}
			var runsLink = t.closest( '[data-ypn-ds-runs]' );
			if ( runsLink && window.opener && ! window.opener.closed ) {
				// Pop-out beside the design app: open Print runs in the main window.
				try {
					window.opener.location.hash = '#/print-runs';
					window.opener.focus();
					e.preventDefault();
				} catch ( err ) {}
				return;
			}
			var orderLink = t.closest( '[data-ypn-ds-order]' );
			if ( orderLink && window.opener && ! window.opener.closed ) {
				// Opened from the order page: show the order there, keep this window as it is.
				try {
					window.opener.location.hash = '#/order/' + ( parseInt( orderLink.getAttribute( 'data-ypn-ds-order' ), 10 ) || id );
					window.opener.focus();
					e.preventDefault();
				} catch ( err ) {}
			}
		} );

		viewEl.addEventListener( 'toggle', function ( e ) {
			if ( e.target.matches && e.target.matches( '[data-ypn-ds-setup]' ) ) {
				state.setupOpen = e.target.open;
			}
		}, true );

		viewEl.addEventListener( 'change', function ( e ) {
			if ( e.target.matches( '[data-ypn-ds-set]' ) ) {
				var settings = printSettings();
				var v = parseFloat( e.target.value );
				settings[ e.target.getAttribute( 'data-ypn-ds-set' ) ] = isFinite( v ) && v >= 0 ? v : 0;
				storePrintSettings( settings );
				if ( 'gapMm' === e.target.getAttribute( 'data-ypn-ds-set' ) && ! ( v >= MIN_GAP_MM ) ) {
					e.target.value = MIN_GAP_MM;
					toast( 'The gap between cut lines is at least ' + MIN_GAP_MM + 'mm.', 4000 );
				}
				var sum = viewEl.querySelector( '[data-ypn-ds-setup] summary' );
				if ( sum ) {
					sum.textContent = 'Sheet setup · ' + inches( printSettings().width ) + ' wide';
				}
				var setKey = e.target.getAttribute( 'data-ypn-ds-set' );
				if ( ( 'holoBorderMm' === setKey || 'cornerMm' === setKey ) && allLabels().some( function ( l ) { return l.holo_border; } ) ) {
					draw(); // Redraw the holo border previews and notes at the new size.
				}
				return;
			}
			if ( e.target.matches( '[data-ypn-ds-noteprint]' ) ) {
				state.note.print = e.target.checked;
				noteChanged();
				return;
			}
			if ( e.target.matches( '[data-ypn-ds-noteskip]' ) ) {
				var skipKey = e.target.getAttribute( 'data-ypn-ds-noteskip' );
				state.note.skip = state.note.skip.filter( function ( k ) { return k !== skipKey; } );
				if ( ! e.target.checked ) {
					state.note.skip.push( skipKey );
				}
				noteChanged();
				return;
			}
			if ( e.target.matches( '[data-ypn-ds-hide]' ) ) {
				state.hideDone = e.target.checked;
				storeHide( state.hideDone );
				draw();
			}
		} );

		// Back from the design app: pick up checks made on another device.
		var lastLoad = Date.now();
		function onFocus() {
			if ( ! document.body.contains( viewEl ) ) {
				window.removeEventListener( 'focus', onFocus );
				return;
			}
			if ( Date.now() - lastLoad < 15000 ) {
				return;
			}
			lastLoad = Date.now();
			saving.then( function () { load( true ); } );
		}
		window.addEventListener( 'focus', onFocus );

		load();
	};
}() );
