/**
 * Skin designer for phone skins (/phone-skins/, class-phone-skins.php)
 * and card skins (/card-skins/, class-card-skins.php): cfg.route says
 * which. Card skins have a piece per coverage instead of a phone's
 * pieces, and can be designed upright (the art is turned to the card's
 * own direction for the print file).
 *
 * Draws the picked phone (from phone-skins/options: body size in mm,
 * the cut pieces as paths in mm, the phone drawing), and the shopper's
 * skin clipped to the pieces: a photo (zoom, rotate, drag) or a pattern,
 * plus optional text. On Add to cart it renders:
 *  - the print art: the whole phone back plus 1/8" bleed at 300 ppi
 *    (JPEG), unclipped so the art runs past every cut line, and
 *  - a preview picture of the skin on the phone (PNG),
 * uploads both (custom-orders/uploads) and posts the skin to
 * cfg.route. The server adds the cut lines from the model itself.
 */
( function () {
	'use strict';

	var root = document.getElementById( 'yp-phone-skins' );
	var cfg = window.yeffoprintPhoneSkins;
	if ( ! root || ! cfg ) {
		return;
	}
	if ( document.body.classList.contains( 'yp-skins-soon' ) ) {
		return;
	}

	var $ = function ( s ) { return root.querySelector( s ); };
	var $$ = function ( s ) { return Array.prototype.slice.call( root.querySelectorAll( s ) ); };
	var NS = 'http://www.w3.org/2000/svg';
	var PPI = 300;
	var IS_CARD = 'card-skins' === cfg.route;
	var WORDS = IS_CARD
		? { file: 'card-skin', none: 'Card skins aren’t', any: ' (any cards, any designs)', each: 'cut to fit your card', setting: 'card skins in the admin app (Pricing › Card Skins)' }
		: { file: 'phone-skin', none: 'Phone skins aren’t', any: ' (any phones, any designs)', each: 'laminated, cut to fit', setting: 'phone skins in the admin app (Pricing › Phone Skins)' };

	var form = $( '[data-sk-form]' );
	var status = $( '.yp-configurator__status' );
	var svg = $( '[data-sk-phone]' );
	var note = $( '[data-sk-note]' );

	var opts = null;
	var state = {
		model: null,
		coverage: 'full',
		direction: 'landscape', // Cards only.
		mode: 'photo',
		pattern: 0,
		img: null, // { url, w, h, file, uploadId }
		zoom: 1, rot: 0, dx: 0, dy: 0,
		text: '', tcolor: '#FFFFFF', tsize: 9, ty: 70,
		material: 0,
		qty: 1
	};

	/* Patterns: [name, background, svg pattern body, tile size (mm)]. */
	var PATTERNS = [
		[ 'Black', '#1B1E27', '', 0 ],
		[ 'Pink', '#EC008C', '', 0 ],
		[ 'Cyan', '#00AEEF', '', 0 ],
		[ 'Cream', '#F4F1EA', '', 0 ],
		[ 'Carbon', '#1A1A1A', '<rect width="1.5" height="1.5" fill="#2C2C2C"/><rect x="1.5" y="1.5" width="1.5" height="1.5" fill="#2C2C2C"/>', 3 ],
		[ 'Topo', '#0D2B4E', '<circle cx="6" cy="6" r="1.6" fill="none" stroke="#3D6EA8" stroke-width=".35"/><circle cx="6" cy="6" r="3.2" fill="none" stroke="#3D6EA8" stroke-width=".35"/><circle cx="6" cy="6" r="4.8" fill="none" stroke="#3D6EA8" stroke-width=".35"/>', 12 ],
		[ 'Dots', '#F6D1E3', '<circle cx="3" cy="3" r="1.4" fill="#EC008C"/><circle cx="9" cy="9" r="1.4" fill="#FFFFFF"/>', 12 ],
		[ 'Stripes', '#20242C', '<path d="M-3 15 L15 -3 M-9 9 L9 -9 M3 21 L21 3" stroke="#EC008C" stroke-width="2.2"/>', 12 ],
		[ 'Camo', '#2D4A2D', '<path d="M0 3 q4 -4 7 0 t5 2 v4 q-4 3 -7 0 t-5 -1z" fill="#4F6B3A"/><circle cx="9" cy="2" r="2" fill="#1E2B18"/><circle cx="3" cy="10" r="1.6" fill="#7A8A52"/>', 12 ],
		[ 'Marble', '#EFE7DC', '<path d="M0 4 C4 2 6 8 12 5 M0 10 C5 9 7 12 12 9" stroke="#B8AA96" stroke-width=".4" fill="none"/>', 12 ],
		[ 'Checker', '#FFCF3F', '<rect width="6" height="6" fill="#141414"/><rect x="6" y="6" width="6" height="6" fill="#141414"/>', 12 ],
		[ 'Waves', '#5B2BD6', '<path d="M0 6 q3 -4 6 0 t6 0" stroke="#00AEEF" stroke-width="1.2" fill="none"/>', 12 ]
	];

	var DEFS = '<linearGradient id="ypsk-alu" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#E3E1DC"/><stop offset=".5" stop-color="#C9C6C0"/><stop offset="1" stop-color="#DCD9D3"/></linearGradient>' +
		'<linearGradient id="ypsk-hinge" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#A9A6A0"/><stop offset=".5" stop-color="#E8E6E1"/><stop offset="1" stop-color="#9C9993"/></linearGradient>' +
		'<radialGradient id="ypsk-glass" cx=".35" cy=".3" r=".8"><stop offset="0" stop-color="#4A5466"/><stop offset=".45" stop-color="#11141B"/><stop offset="1" stop-color="#05060A"/></radialGradient>' +
		'<linearGradient id="ypsk-sheen" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".28"/><stop offset=".35" stop-color="#fff" stop-opacity="0"/><stop offset=".7" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#fff" stop-opacity=".12"/></linearGradient>' +
		'<linearGradient id="ypsk-prism" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff7ad9" stop-opacity=".25"/><stop offset=".33" stop-color="#7afcff" stop-opacity=".22"/><stop offset=".66" stop-color="#fff27a" stop-opacity=".22"/><stop offset="1" stop-color="#b07aff" stop-opacity=".25"/></linearGradient>';

	/* Same look as phone-skins.css, for the preview picture (an SVG drawn as an image ignores page CSS). */
	var INLINE_CSS = '.b{fill:url(#ypsk-alu);stroke:#9A9790;stroke-width:.35}.h{fill:url(#ypsk-hinge)}.p{fill:#CFCCC6;stroke:#A9A6A0;stroke-width:.25}.lr{fill:#2A2D33}.lg{fill:url(#ypsk-glass)}.lc{fill:#0A0C12;stroke:#2C3550;stroke-width:.5}.f{fill:#F3EFE2;stroke:#8D8F95;stroke-width:.3}.s{fill:#191B22}.m{fill:#333}.edge{fill:none;stroke:#000;stroke-opacity:.18;stroke-width:.18}';

	function esc( s ) {
		return String( s ).replace( /[&<>"']/g, function ( c ) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ c ]; } );
	}
	function money( v ) {
		var r = Math.round( v * 100 ) / 100;
		return '$' + ( r % 1 ? r.toFixed( 2 ) : String( r ) );
	}
	function model() { return state.model; }
	function material() {
		for ( var i = 0; i < opts.materials.length; i++ ) {
			if ( opts.materials[ i ].id === state.material ) { return opts.materials[ i ]; }
		}
		return null;
	}

	/* ---------- the skin art, in phone mm ---------- */

	function upright() { return IS_CARD && 'portrait' === state.direction; }

	/** What the skin covers, mm, in the phone's or card's own direction. */
	function area() {
		var m = model();
		return IS_CARD ? m.pieces[ state.coverage ] : m;
	}

	/** The same area as the shopper designs it: sides swapped on an upright card. */
	function frame() {
		var a = area();
		return upright() ? { w: a.h, h: a.w } : { w: a.w, h: a.h };
	}

	/** Upright art turned back to the card's own direction (chip end up = the card's left edge). */
	function turned( markup ) {
		return upright() ? '<g transform="matrix(0 -1 1 0 0 ' + area().h + ')">' + markup + '</g>' : markup;
	}

	/** How big the photo is drawn (mm per picture pixel): it covers the skin and its bleed, times the shopper's zoom. */
	function photoScale() {
		var f = frame(), b = 2 * opts.margin_in * 25.4;
		return Math.max( ( f.w + b ) / state.img.w, ( f.h + b ) / state.img.h ) * state.zoom;
	}

	var measure = document.createElement( 'canvas' ).getContext( '2d' );
	/** The text size, made smaller when the text would run past the skin's sides. */
	function textSize( width ) {
		measure.font = '800 100px Arial, Helvetica, sans-serif';
		return Math.min( state.tsize, width * 0.92 / ( measure.measureText( state.text ).width / 100 || 1 ) );
	}

	function piecesPath() {
		var m = model();
		if ( IS_CARD ) { return m.pieces[ state.coverage ].d; }
		var keys = 'back' === state.coverage ? [ 'back' ] : Object.keys( m.pieces );
		return keys.map( function ( k ) { return m.pieces[ k ].d; } ).join( ' ' );
	}

	/** The art layer (background, pattern, photo, text) over x0..x1, y0..y1. forPrint leaves out the finish sheen. */
	function artMarkup( x0, y0, w, h, forPrint ) {
		var f = frame();
		var p = PATTERNS[ state.pattern ];
		var out = '';
		var bg = 'pattern' === state.mode || ! state.img ? p[ 1 ] : '#FFFFFF';
		out += '<rect x="' + x0 + '" y="' + y0 + '" width="' + w + '" height="' + h + '" fill="' + bg + '"/>';
		if ( ( 'pattern' === state.mode || ! state.img ) && p[ 2 ] ) {
			out += '<defs><pattern id="ypsk-pat" patternUnits="userSpaceOnUse" width="' + p[ 3 ] + '" height="' + p[ 3 ] + '">' + p[ 2 ] + '</pattern></defs>';
			out += '<rect x="' + x0 + '" y="' + y0 + '" width="' + w + '" height="' + h + '" fill="url(#ypsk-pat)"/>';
		}
		if ( 'photo' === state.mode && state.img ) {
			// Cover the skin and its bleed, then the shopper's zoom/rotate/move around its center.
			var s = photoScale();
			var iw = state.img.w * s, ih = state.img.h * s;
			var cx = f.w / 2 + state.dx, cy = f.h / 2 + state.dy;
			out += '<image href="' + state.img.url + '" x="' + ( cx - iw / 2 ) + '" y="' + ( cy - ih / 2 ) + '" width="' + iw + '" height="' + ih + '" preserveAspectRatio="none" transform="rotate(' + state.rot + ' ' + cx + ' ' + cy + ')"/>';
		}
		if ( state.text ) {
			out += '<text x="' + ( f.w / 2 ) + '" y="' + ( f.h * state.ty / 100 ) + '" text-anchor="middle" dominant-baseline="middle" font-family="Arial, Helvetica, sans-serif" font-weight="800" font-size="' + textSize( f.w ) + '" fill="' + state.tcolor + '">' + esc( state.text ) + '</text>';
		}
		if ( ! forPrint ) {
			var mat = material();
			var prism = mat && 'prism' === mat.finish;
			var matte = mat && 'matte' === mat.finish;
			out += '<rect x="' + x0 + '" y="' + y0 + '" width="' + w + '" height="' + h + '" fill="url(#' + ( prism ? 'ypsk-prism' : 'ypsk-sheen' ) + ')" opacity="' + ( matte ? 0.25 : 1 ) + '"/>';
		}
		return out;
	}

	function phoneMarkup() {
		var m = model();
		var d = piecesPath();
		var f = frame();
		var body = '<defs>' + DEFS + '<clipPath id="ypsk-clip"><path d="' + d + '" clip-rule="evenodd"/></clipPath></defs>' +
			m.art +
			'<g clip-path="url(#ypsk-clip)">' + turned( artMarkup( 0, 0, f.w, f.h, false ) ) + '</g>' +
			m.top +
			'<path class="edge" d="' + d + '" fill-rule="evenodd"/>';
		return upright() ? '<g transform="matrix(0 1 -1 0 ' + m.h + ' 0)">' + body + '</g>' : body;
	}

	/** The whole phone or card as shown, plus a 2 mm margin. */
	function viewSize() {
		var m = model();
		return upright() ? { w: m.h + 4, h: m.w + 4 } : { w: m.w + 4, h: m.h + 4 };
	}

	function draw() {
		var v = viewSize();
		svg.setAttribute( 'viewBox', '-2 -2 ' + v.w + ' ' + v.h );
		svg.innerHTML = phoneMarkup();
	}

	/* ---------- price ---------- */

	function unitPrice( count ) {
		var base = opts.pricing[ state.coverage ];
		var off = 0;
		opts.pricing.tiers.forEach( function ( t ) { if ( count >= t.threshold ) { off = Math.min( base, t.value ); } } );
		var mat = material();
		return Math.max( 0, base - off + ( mat ? mat.price_adjustment : 0 ) );
	}
	function updatePrice() {
		var count = state.qty + ( opts.in_cart || 0 );
		var each = unitPrice( count );
		$( '[data-sk-price]' ).textContent = money( each * state.qty );
		$( '[data-sk-each]' ).textContent = state.qty > 1 || opts.in_cart ? money( each ) + ' each' : WORDS.each;
		var base = opts.pricing[ state.coverage ];
		$( '[data-sk-tiers]' ).textContent = opts.pricing.tiers.length
			? opts.pricing.tiers.map( function ( t ) { return t.threshold + ' for ' + money( ( base - Math.min( base, t.value ) ) * t.threshold ); } ).join( ' · ' ) + WORDS.any
			: '';
	}

	/* ---------- controls ---------- */

	function pressed( group, btn ) {
		Array.prototype.forEach.call( group.querySelectorAll( 'button' ), function ( b ) { b.setAttribute( 'aria-pressed', String( b === btn ) ); } );
	}

	function buildControls() {
		var sel = $( '[data-sk-model]' );
		if ( IS_CARD ) {
			sel.innerHTML = opts.models.map( function ( m ) {
				return '<button type="button" data-m="' + esc( m.key ) + '" aria-pressed="' + ( m === state.model ) + '"><svg viewBox="4 13 24 21" aria-hidden="true"><rect x="4" y="13" width="24" height="21" fill="#E4E6EA"/>' + m.top + '</svg><b>' + esc( m.name ) + '</b><span>' + esc( m.hint ) + '</span></button>';
			} ).join( '' );
			sel.addEventListener( 'click', function ( e ) {
				var b = e.target.closest( 'button' );
				if ( ! b ) { return; }
				pressed( sel, b ); pickModel( b.getAttribute( 'data-m' ) );
			} );
			var dir = $( '[data-sk-direction]' );
			dir.innerHTML = Object.keys( opts.directions ).map( function ( k ) {
				return '<button type="button" data-d="' + k + '" aria-pressed="' + ( k === state.direction ) + '">' + esc( opts.directions[ k ] ) + '</button>';
			} ).join( '' );
			dir.addEventListener( 'click', function ( e ) {
				var b = e.target.closest( 'button' );
				if ( ! b ) { return; }
				state.direction = b.getAttribute( 'data-d' );
				state.dx = state.dy = 0;
				pressed( dir, b );
				// Top half follows the number line across the card, which means nothing on an upright one.
				var half = $( '[data-sk-coverage] [data-c="half"]' );
				half.disabled = upright();
				if ( upright() ) {
					state.coverage = 'full';
					pressed( $( '[data-sk-coverage]' ), $( '[data-sk-coverage] [data-c="full"]' ) );
				}
				draw(); dpiCheck(); updatePrice();
			} );
		} else {
			sel.innerHTML = opts.models.map( function ( m ) {
				return '<option value="' + esc( m.key ) + '">' + esc( m.name ) + ( m.live ? '' : ' (only you see this)' ) + '</option>';
			} ).join( '' );
			sel.addEventListener( 'change', function () { pickModel( sel.value ); } );
		}

		var cov = $( '[data-sk-coverage]' );
		cov.innerHTML = Object.keys( opts.coverage ).map( function ( k ) {
			return '<button type="button" data-c="' + k + '" aria-pressed="' + ( k === state.coverage ) + '">' + esc( opts.coverage[ k ] ) + '</button>';
		} ).join( '' );
		cov.addEventListener( 'click', function ( e ) {
			var b = e.target.closest( 'button' );
			if ( ! b ) { return; }
			state.coverage = b.getAttribute( 'data-c' );
			pressed( cov, b ); draw(); dpiCheck(); updatePrice();
		} );

		var mode = $( '[data-sk-mode]' );
		mode.addEventListener( 'click', function ( e ) {
			var b = e.target.closest( 'button' );
			if ( ! b ) { return; }
			state.mode = b.getAttribute( 'data-mode' );
			pressed( mode, b );
			$( '[data-sk-photo]' ).hidden = 'photo' !== state.mode;
			$( '[data-sk-pattern]' ).hidden = 'pattern' !== state.mode;
			draw();
		} );

		var pats = $( '[data-sk-pats]' );
		pats.innerHTML = PATTERNS.map( function ( p, i ) {
			var body = p[ 2 ] ? '<defs><pattern id="ypsk-sw' + i + '" patternUnits="userSpaceOnUse" width="' + p[ 3 ] + '" height="' + p[ 3 ] + '">' + p[ 2 ] + '</pattern></defs><rect width="24" height="24" fill="url(#ypsk-sw' + i + ')"/>' : '';
			return '<button type="button" data-i="' + i + '" aria-pressed="' + ( i === state.pattern ) + '" aria-label="' + esc( p[ 0 ] ) + '" title="' + esc( p[ 0 ] ) + '"><svg viewBox="0 0 24 24" aria-hidden="true"><rect width="24" height="24" fill="' + p[ 1 ] + '"/>' + body + '</svg></button>';
		} ).join( '' );
		pats.addEventListener( 'click', function ( e ) {
			var b = e.target.closest( 'button' );
			if ( ! b ) { return; }
			state.pattern = parseInt( b.getAttribute( 'data-i' ), 10 );
			pressed( pats, b ); draw();
		} );

		var fin = $( '[data-sk-finish]' );
		fin.innerHTML = opts.materials.map( function ( m ) {
			return '<button type="button" data-id="' + m.id + '" aria-pressed="false"' + ( m.in_stock ? '' : ' disabled' ) + ' title="' + esc( m.description ) + '">' + esc( m.name.replace( /^Skin Vinyl\s*/i, '' ) || m.name ) + ( m.price_adjustment ? ' +' + money( m.price_adjustment ) : '' ) + ( m.in_stock ? '' : ' (out)' ) + '</button>';
		} ).join( '' );
		var first = fin.querySelector( 'button:not([disabled])' );
		if ( first ) { state.material = parseInt( first.getAttribute( 'data-id' ), 10 ); pressed( fin, first ); }
		fin.addEventListener( 'click', function ( e ) {
			var b = e.target.closest( 'button' );
			if ( ! b || b.disabled ) { return; }
			state.material = parseInt( b.getAttribute( 'data-id' ), 10 );
			pressed( fin, b ); draw(); updatePrice();
		} );

		var tc = $( '[data-sk-tcolor]' );
		tc.addEventListener( 'click', function ( e ) {
			var b = e.target.closest( 'button' );
			if ( ! b ) { return; }
			state.tcolor = b.getAttribute( 'data-c' );
			pressed( tc, b ); draw();
		} );

		$( '[data-sk-text]' ).addEventListener( 'input', function ( e ) { state.text = e.target.value.slice( 0, opts.max_text ); draw(); } );
		[ [ '#yp-sk-zoom', 'zoom' ], [ '#yp-sk-rot', 'rot' ], [ '#yp-sk-tsize', 'tsize' ], [ '#yp-sk-ty', 'ty' ] ].forEach( function ( r ) {
			state[ r[ 1 ] ] = parseFloat( $( r[ 0 ] ).value );
			$( r[ 0 ] ).addEventListener( 'input', function ( e ) { state[ r[ 1 ] ] = parseFloat( e.target.value ); draw(); } );
		} );
		$( '#yp-sk-qty' ).addEventListener( 'input', function ( e ) {
			state.qty = Math.max( 1, Math.min( opts.max_qty, parseInt( e.target.value, 10 ) || 1 ) );
			updatePrice();
		} );

		$$( '[data-sk-view]' ).forEach( function ( b ) {
			b.addEventListener( 'click', function () {
				$$( '[data-sk-view]' ).forEach( function ( x ) { x.setAttribute( 'aria-pressed', String( x === b ) ); } );
				$( '[data-sk-stage]' ).classList.toggle( 'is-tilt', 'tilt' === b.getAttribute( 'data-sk-view' ) );
			} );
		} );

		$( '#yp-sk-file' ).addEventListener( 'change', function ( e ) { if ( e.target.files[ 0 ] ) { loadFile( e.target.files[ 0 ] ); } } );

		// Drag the photo on the phone (pointer moves turned into phone mm).
		var drag = null;
		svg.addEventListener( 'pointerdown', function ( e ) {
			if ( 'photo' !== state.mode || ! state.img ) { return; }
			var ctm = svg.getScreenCTM();
			if ( ! ctm ) { return; }
			drag = { x: e.clientX, y: e.clientY, dx: state.dx, dy: state.dy, k: ctm.a };
			svg.setPointerCapture( e.pointerId );
		} );
		svg.addEventListener( 'pointermove', function ( e ) {
			if ( ! drag ) { return; }
			state.dx = drag.dx + ( e.clientX - drag.x ) / drag.k;
			state.dy = drag.dy + ( e.clientY - drag.y ) / drag.k;
			draw();
		} );
		svg.addEventListener( 'pointerup', function () { drag = null; } );
		svg.addEventListener( 'pointercancel', function () { drag = null; } );

		form.addEventListener( 'submit', function ( e ) { e.preventDefault(); submit(); } );
	}

	function pickModel( key ) {
		for ( var i = 0; i < opts.models.length; i++ ) {
			if ( opts.models[ i ].key === key ) { state.model = opts.models[ i ]; }
		}
		state.dx = state.dy = 0;
		draw(); dpiCheck();
	}

	/* ---------- photo ---------- */

	function loadFile( file ) {
		if ( ! /^image\/(jpeg|png)$/.test( file.type ) ) {
			showNote( 'Please choose a JPG or PNG picture.', true );
			return;
		}
		var url = URL.createObjectURL( file );
		var im = new Image();
		im.onload = function () {
			// Keep it to 3000 px on the long side (plenty for 300 ppi on a phone back) and as a data URL so it can be drawn into the print file.
			var k = Math.min( 1, 3000 / Math.max( im.naturalWidth, im.naturalHeight ) );
			var c = document.createElement( 'canvas' );
			c.width = Math.round( im.naturalWidth * k );
			c.height = Math.round( im.naturalHeight * k );
			c.getContext( '2d' ).drawImage( im, 0, 0, c.width, c.height );
			URL.revokeObjectURL( url );
			state.img = { url: c.toDataURL( 'image/png' === file.type ? 'image/png' : 'image/jpeg', 0.92 ), w: im.naturalWidth, h: im.naturalHeight, file: file, uploadId: 0 };
			state.zoom = 1; state.rot = 0; state.dx = state.dy = 0;
			$( '#yp-sk-zoom' ).value = 1; $( '#yp-sk-rot' ).value = 0;
			$( '[data-sk-file-name]' ).textContent = file.name;
			state.mode = 'photo';
			pressed( $( '[data-sk-mode]' ), $( '[data-sk-mode] [data-mode="photo"]' ) );
			draw(); dpiCheck();
			postUpload( file, file.name ).then( function ( id ) { if ( state.img && state.img.file === file ) { state.img.uploadId = id; } } ).catch( function () {} );
		};
		im.onerror = function () { showNote( 'Couldn’t open that picture. Please try another.', true ); };
		im.src = url;
	}

	/** Warn when the photo will print soft (under ~150 ppi across the phone back at this zoom). */
	function dpiCheck() {
		var el = $( '[data-sk-dpi]' );
		if ( ! state.img || ! model() ) { el.hidden = true; return; }
		var ppi = 25.4 / photoScale();
		el.hidden = ppi >= 150;
		el.textContent = 'This picture is on the small side (' + Math.round( ppi ) + ' ppi at this size), so it may print a little soft. A bigger photo will look sharper.';
	}

	/* ---------- files ---------- */

	function svgToCanvas( markup, wPx, hPx ) {
		return new Promise( function ( resolve, reject ) {
			var im = new Image();
			im.onload = function () {
				var c = document.createElement( 'canvas' );
				c.width = wPx; c.height = hPx;
				var x = c.getContext( '2d' );
				x.fillStyle = '#fff';
				x.fillRect( 0, 0, wPx, hPx );
				x.drawImage( im, 0, 0, wPx, hPx );
				resolve( c );
			};
			im.onerror = function () { reject( new Error( 'Couldn’t prepare your print file.' ) ); };
			im.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent( markup );
		} );
	}

	/** The print file: the phone back plus the bleed, every bit of art, at 300 ppi. */
	function printCanvas() {
		var a = area(), f = frame();
		var b = opts.margin_in * 25.4;
		var wmm = a.w + 2 * b, hmm = a.h + 2 * b;
		var markup = '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="' + ( -b ) + ' ' + ( -b ) + ' ' + wmm + ' ' + hmm + '" width="' + wmm + 'mm" height="' + hmm + 'mm">' + turned( artMarkup( -b, -b, f.w + 2 * b, f.h + 2 * b, true ) ) + '</svg>';
		return svgToCanvas( markup, Math.round( wmm / 25.4 * PPI ), Math.round( hmm / 25.4 * PPI ) );
	}

	function previewCanvas() {
		var v = viewSize();
		var wPx = 700, hPx = Math.round( 700 * v.h / v.w );
		var markup = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="-2 -2 ' + v.w + ' ' + v.h + '"><style>' + INLINE_CSS + '</style>' + phoneMarkup() + '</svg>';
		return svgToCanvas( markup, wPx, hPx );
	}

	function toBlob( canvas, type, q ) {
		return new Promise( function ( resolve, reject ) {
			canvas.toBlob( function ( blob ) { if ( blob ) { resolve( blob ); } else { reject( new Error( 'Couldn’t prepare your print file.' ) ); } }, type, q );
		} );
	}

	function postUpload( blob, name ) {
		var fd = new FormData();
		fd.append( 'files[]', blob, name );
		return fetch( cfg.restUrl + 'custom-orders/uploads', { method: 'POST', headers: { 'X-WP-Nonce': cfg.nonce }, body: fd, credentials: 'same-origin' } )
			.then( function ( r ) { return r.json().then( function ( d ) { return { ok: r.ok, data: d }; } ); } )
			.then( function ( res ) {
				var f = res.data && res.data.files ? res.data.files[ 0 ] : null;
				if ( ! res.ok || ! f || ! f.success ) { throw new Error( ( f && f.message ) || ( res.data && res.data.message ) || 'Upload failed.' ); }
				return f.id;
			} );
	}

	/* ---------- submit ---------- */

	function showNote( html, isError ) {
		note.innerHTML = html;
		note.classList.toggle( 'is-error', !! isError );
	}

	function submit() {
		if ( 'photo' === state.mode && ! state.img ) {
			showNote( 'Please choose a photo, or pick a pattern instead.', true );
			return;
		}
		if ( ! state.material ) {
			showNote( 'Please choose a finish.', true );
			return;
		}
		var btn = $( '[data-sk-submit]' );
		btn.disabled = true;
		btn.textContent = 'Preparing your skin…';
		showNote( '' );

		var printId, previewId;
		printCanvas()
			.then( function ( c ) { return toBlob( c, 'image/jpeg', 0.92 ); } )
			.then( function ( blob ) { return postUpload( blob, WORDS.file + '-print.jpg' ); } )
			.then( function ( id ) { printId = id; return previewCanvas(); } )
			.then( function ( c ) { return toBlob( c, 'image/png' ); } )
			.then( function ( blob ) { return postUpload( blob, WORDS.file + '-preview.png' ); } )
			.then( function ( id ) {
				previewId = id;
				btn.textContent = 'Adding…';
				return fetch( cfg.restUrl + cfg.route, {
					method: 'POST',
					headers: { 'Content-Type': 'application/json', 'X-WP-Nonce': cfg.nonce },
					credentials: 'same-origin',
					body: JSON.stringify( {
						model: state.model.key,
						coverage: state.coverage,
						direction: state.direction,
						material_id: state.material,
						quantity: state.qty,
						design: state.mode,
						pattern: 'pattern' === state.mode || ! state.img ? PATTERNS[ state.pattern ][ 0 ] : '',
						text: state.text,
						print_id: printId,
						preview_id: previewId,
						art_id: state.img && 'photo' === state.mode ? state.img.uploadId : 0,
						proof_requested: $( '[data-sk-proof]' ).checked
					} )
				} ).then( function ( r ) { return r.json().then( function ( d ) { return { ok: r.ok, data: d }; } ); } );
			} )
			.then( function ( res ) {
				btn.disabled = false;
				btn.textContent = 'Add to cart';
				if ( ! res.ok ) { showNote( esc( ( res.data && res.data.message ) || 'Couldn’t add your skin. Please try again.' ), true ); return; }
				opts.in_cart = ( opts.in_cart || 0 ) + state.qty;
				updatePrice();
				if ( ! document.getElementById( 'yp-cart-drawer' ) ) { window.location.href = res.data.checkout_url; return; }
				showNote( 'Added to your cart. Make another, or <a href="' + esc( res.data.checkout_url ) + '">go to checkout</a>.' );
				document.dispatchEvent( new CustomEvent( 'yp:cart-updated', { detail: { count: res.data.cart_count, drawerHtml: res.data.drawer_html } } ) );
			} )
			.catch( function ( err ) {
				btn.disabled = false;
				btn.textContent = 'Add to cart';
				showNote( esc( ( err && err.message ) || 'Couldn’t reach the server. Please try again.' ), true );
			} );
	}

	/* ---------- start ---------- */

	fetch( cfg.restUrl + cfg.route + '/options', { headers: { 'X-WP-Nonce': cfg.nonce }, credentials: 'same-origin' } )
		.then( function ( r ) { return r.json(); } )
		.then( function ( data ) {
			opts = data;
			if ( ! opts.models || ! opts.models.length ) {
				status.textContent = WORDS.none + ' available right now.';
				return;
			}
			status.hidden = true;
			form.hidden = false;
			if ( opts.paused || ! opts.can_order ) {
				var gate = $( '[data-sk-gate]' );
				gate.hidden = false;
				gate.textContent = opts.paused ? 'Orders are paused for a few days. You can still design your skin.' : WORDS.none + ' open for orders yet.';
				$( '[data-sk-submit]' ).disabled = true;
			} else if ( ! opts.open ) {
				var g2 = $( '[data-sk-gate]' );
				g2.hidden = false;
				g2.textContent = 'Only you can see this page: shoppers see “Coming soon” until you open ' + WORDS.setting + '.';
			}
			state.model = opts.models[ 0 ];
			buildControls();
			draw();
			updatePrice();
		} )
		.catch( function () { status.textContent = 'Couldn’t load the skin designer. Please refresh the page.'; } );
} )();
