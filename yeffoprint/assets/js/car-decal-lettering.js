/**
 * Car Decals (/car-decals/), "Vinyl lettering" tab: solid-color text
 * with no background, printed on white outdoor vinyl, laminated and cut
 * around each letter.
 *
 * The shopper types up to four lines (each its own color and large
 * or small), picks a font and alignment and how wide it should be. The
 * text is outlined with opentype.js from the same font files the page
 * shows (assets/fonts/decal/), so the preview is exactly what gets cut.
 * It's drawn at true scale on a rear window, door or bumper
 * (car-decal-scene.js) or close up on its transfer tape.
 *
 * Add to cart uploads a preview picture and posts the letter shapes in
 * inches, one layer per color with a weeding box around them, to
 * car-decals/lettering (YeffoPrint_Car_Decals::submit_lettering()); the
 * order's print PDF is the filled letters plus their cut lines
 * (YeffoPrint_Cut_Pdf::lettering_pdf). Prices here
 * are a preview; the cart prices server-side.
 */
( function () {
	'use strict';

	if ( typeof yeffoprintCarDecals === 'undefined' ) {
		return;
	}
	var cfg = yeffoprintCarDecals;
	var root = document.getElementById( 'yp-decal-lettering' );
	if ( ! root ) {
		return;
	}
	var $ = function ( sel ) { return root.querySelector( sel ); };
	var $$ = function ( sel ) { return Array.prototype.slice.call( root.querySelectorAll( sel ) ); };

	var FONTS = {
		bold: { t: 'Bold Sans', file: 'inter-800.woff', css: 'YP Decal Bold' },
		block: { t: 'BLOCK', file: 'bebas-neue.woff', css: 'YP Decal Block' },
		tall: { t: 'TALL', file: 'anton.woff', css: 'YP Decal Tall' },
		serif: { t: 'Classic', file: 'fraunces-800.woff', css: 'YP Decal Serif' },
		script: { t: 'Script', file: 'pacifico.woff', css: 'YP Decal Script' },
		type: { t: 'Typewriter', file: 'courier-prime-700.woff', css: 'YP Decal Type' }
	};
	var FONT_ORDER = [ 'bold', 'block', 'tall', 'serif', 'script', 'type' ];
	var WIDTHS = [ 12, 18, 22, 30, 40 ];
	var QTYS = [ 1, 2, 3, 5, 10 ];
	var SMALL = 0.55;      // small line, relative to a large one
	var GAP = 0.22;        // between lines, in large-line ems
	var MARGIN = 0.5;      // page margin around the letters, inches
	var WEED = 0.25;       // weeding box this far outside the letters

	var OPT = null;
	var S = {
		lines: [ { text: 'YOUR BUSINESS', color: '#FFFFFF', size: 'large' }, { text: '(555) 123-4567', color: '#FFFFFF', size: 'small' } ],
		font: 'bold', align: 'center', width: 22, qty: 1, otherQty: 4, isOther: false,
		view: 'rear', body: '#3A3D42'
	};
	var fonts = {};       // key -> opentype.Font (or a Promise while loading)
	var layout = null;    // the current outlined lettering

	var cv = $( '[data-dl-canvas]' ), ctx = cv.getContext( '2d' ), stage = $( '[data-dl-stage]' );
	var submitButton = $( '[data-dl-submit]' );

	function esc( v ) { var d = document.createElement( 'div' ); d.textContent = v == null ? '' : String( v ); return d.innerHTML; }
	function money( n ) { return '$' + n.toFixed( 2 ); }
	function fmtIn( v ) { return ( Math.round( v * 100 ) / 100 ).toString() + '″'; }
	function dpr() { return Math.min( 2, window.devicePixelRatio || 1 ); }
	function P( k, f ) { var v = OPT && OPT.pricing && OPT.pricing[ k ]; return null == v ? f : +v; }
	function colorName( hex ) { var c = ( OPT.lettering.colors || [] ).filter( function ( x ) { return x.hex.toUpperCase() === hex.toUpperCase(); } )[ 0 ]; return c ? c.name : hex; }
	function qty() { return S.isOther ? S.otherQty : S.qty; }
	function usedLines() { return S.lines.filter( function ( l ) { return l.text.trim(); } ); }
	function colorsUsed() { var seen = []; usedLines().forEach( function ( l ) { if ( seen.indexOf( l.color ) === -1 ) { seen.push( l.color ); } } ); return seen; }

	/* ---------- fonts ---------- */
	function loadFont( key ) {
		if ( fonts[ key ] && ! fonts[ key ].then ) { return Promise.resolve( fonts[ key ] ); }
		if ( fonts[ key ] ) { return fonts[ key ]; }
		fonts[ key ] = new Promise( function ( resolve, reject ) {
			window.opentype.load( cfg.fontsUrl + FONTS[ key ].file, function ( err, font ) {
				if ( err ) { delete fonts[ key ]; reject( err ); return; }
				fonts[ key ] = font;
				resolve( font );
			} );
		} );
		return fonts[ key ];
	}

	var unions = {};
	function unionOf( key, cmds, bb ) { return unions[ key ] || ( unions[ key ] = window.YPDecalTrace.union( cmds, bb ) ); }

	/* ---------- layout: outline the text, measure, scale to width ---------- */
	/*
	 * Each line is outlined at 1 em = 1 unit (small lines at SMALL), laid
	 * out top to bottom by their real glyph bounds, aligned, then the
	 * whole block is scaled so its width is S.width inches. Paths are kept
	 * as command lists so the preview, the PNG and the cut file all use
	 * the exact same shapes.
	 */
	function build( font ) {
		var lines = usedLines();
		if ( ! lines.length ) { return null; }
		var cap = font.tables.os2 && font.tables.os2.sCapHeight ? font.tables.os2.sCapHeight / font.unitsPerEm : 0.7;
		var rows = [], y = 0, maxW = 0;
		lines.forEach( function ( l, i ) {
			var em = 'small' === l.size ? SMALL : 1;
			var path = font.getPath( l.text, 0, 0, em, { kerning: true } );
			var bb = path.getBoundingBox();
			if ( ! isFinite( bb.x1 ) || bb.x2 - bb.x1 <= 0 ) { return; }
			if ( rows.length ) { y += GAP * Math.max( em, rows[ rows.length - 1 ].em ); }
			var top = y - bb.y1; // shift so this row's top sits at y
			// Script letters overlap where they join: cut them as one outline, not letter by letter.
			var cmds = 'script' === S.font && window.YPDecalTrace ? unionOf( l.text + '|' + em, path.commands, bb ) : path.commands;
			rows.push( { line: l, em: em, cmds: cmds, bb: bb, dy: top, h: bb.y2 - bb.y1 } );
			y += bb.y2 - bb.y1;
			maxW = Math.max( maxW, bb.x2 - bb.x1 );
		} );
		if ( ! rows.length ) { return null; }
		var k = S.width / maxW, minCap = Infinity;
		rows.forEach( function ( r ) {
			var w = r.bb.x2 - r.bb.x1;
			r.dx = ( 'left' === S.align ? 0 : ( 'right' === S.align ? maxW - w : ( maxW - w ) / 2 ) ) - r.bb.x1;
			minCap = Math.min( minCap, cap * r.em * k );
		} );
		return { rows: rows, k: k, w: S.width, h: y * k, minCap: minCap };
	}

	/** Each row's commands, mapped to inches on the cut page (margin added). */
	function eachCmd( r, L, fn ) {
		var mx = function ( v ) { return MARGIN + ( v + r.dx ) * L.k; }, my = function ( v ) { return MARGIN + ( v + r.dy ) * L.k; };
		r.cmds.forEach( function ( c ) {
			fn( {
				type: c.type,
				x: null == c.x ? 0 : mx( c.x ), y: null == c.y ? 0 : my( c.y ),
				x1: null == c.x1 ? 0 : mx( c.x1 ), y1: null == c.y1 ? 0 : my( c.y1 ),
				x2: null == c.x2 ? 0 : mx( c.x2 ), y2: null == c.y2 ? 0 : my( c.y2 )
			} );
		} );
	}

	/** Cut path text for one color: its letters + the weeding box. Quadratics become cubics. */
	function layerPaths( L, hex ) {
		var out = [], f = function ( v ) { return ( Math.round( v * 10000 ) / 10000 ).toString(); }, cx = 0, cy = 0, sx = 0, sy = 0;
		L.rows.forEach( function ( r ) {
			if ( r.line.color !== hex ) { return; }
			eachCmd( r, L, function ( c ) {
				if ( 'M' === c.type ) { out.push( 'M', f( c.x ), f( c.y ) ); cx = sx = c.x; cy = sy = c.y; }
				else if ( 'L' === c.type ) { out.push( 'L', f( c.x ), f( c.y ) ); cx = c.x; cy = c.y; }
				else if ( 'C' === c.type ) { out.push( 'C', f( c.x1 ), f( c.y1 ), f( c.x2 ), f( c.y2 ), f( c.x ), f( c.y ) ); cx = c.x; cy = c.y; }
				else if ( 'Q' === c.type ) {
					out.push( 'C', f( cx + 2 / 3 * ( c.x1 - cx ) ), f( cy + 2 / 3 * ( c.y1 - cy ) ), f( c.x + 2 / 3 * ( c.x1 - c.x ) ), f( c.y + 2 / 3 * ( c.y1 - c.y ) ), f( c.x ), f( c.y ) );
					cx = c.x; cy = c.y;
				} else if ( 'Z' === c.type ) { out.push( 'Z' ); cx = sx; cy = sy; }
			} );
		} );
		var a = MARGIN - WEED, bx = MARGIN + L.w + WEED, by = MARGIN + L.h + WEED;
		out.push( 'M', f( a ), f( a ), 'L', f( bx ), f( a ), 'L', f( bx ), f( by ), 'L', f( a ), f( by ), 'Z' );
		return out.join( ' ' );
	}

	/** The lettering as Path2D per color, in canvas px: X, Y = top-left of the letters, s = px per inch. */
	function drawLetters( x, X, Y, s, opts ) {
		opts = opts || {};
		var L = layout;
		L.rows.forEach( function ( r ) {
			var p = new Path2D();
			eachCmd( r, L, function ( c ) {
				var tx = function ( v ) { return X + ( v - MARGIN ) * s; }, ty = function ( v ) { return Y + ( v - MARGIN ) * s; };
				if ( 'M' === c.type ) { p.moveTo( tx( c.x ), ty( c.y ) ); }
				else if ( 'L' === c.type ) { p.lineTo( tx( c.x ), ty( c.y ) ); }
				else if ( 'C' === c.type ) { p.bezierCurveTo( tx( c.x1 ), ty( c.y1 ), tx( c.x2 ), ty( c.y2 ), tx( c.x ), ty( c.y ) ); }
				else if ( 'Q' === c.type ) { p.quadraticCurveTo( tx( c.x1 ), ty( c.y1 ), tx( c.x ), ty( c.y ) ); }
				else if ( 'Z' === c.type ) { p.closePath(); }
			} );
			x.save();
			if ( opts.shadow ) { x.shadowColor = 'rgba(0,0,0,.28)'; x.shadowBlur = opts.shadow; x.shadowOffsetY = opts.shadow / 3; }
			x.fillStyle = r.line.color;
			x.fill( p );
			x.restore();
			if ( opts.outline ) { x.strokeStyle = 'rgba(0,0,0,.25)'; x.lineWidth = 1; x.stroke( p ); }
		} );
	}

	/* ---------- preview ---------- */
	function sizeCanvas() {
		var r = stage.getBoundingClientRect();
		cv.width = Math.max( 1, Math.round( r.width * dpr() ) );
		cv.height = Math.max( 1, Math.round( r.height * dpr() ) );
	}
	function pill( x, text, X, Y ) {
		var D = dpr();
		x.font = '600 ' + Math.round( 12 * D ) + 'px "IBM Plex Mono", monospace';
		x.textAlign = 'center'; x.textBaseline = 'middle';
		var tw = x.measureText( text ).width + 14 * D, th = 22 * D;
		x.fillStyle = 'rgba(255,255,255,.95)';
		x.beginPath(); if ( x.roundRect ) { x.roundRect( X - tw / 2, Y - th / 2, tw, th, th / 2 ); } else { x.rect( X - tw / 2, Y - th / 2, tw, th ); } x.fill();
		x.fillStyle = '#EC008C';
		x.fillText( text, X, Y );
	}
	function draw() {
		var x = ctx, W = cv.width, H = cv.height, D = dpr(), legend = $( '[data-dl-legend]' );
		x.setTransform( 1, 0, 0, 1, 0, 0 );
		x.clearRect( 0, 0, W, H );
		if ( 'close' === S.view ) {
			x.fillStyle = '#EFEDE8'; x.fillRect( 0, 0, W, H );
			if ( ! layout ) { legend.textContent = ''; return; }
			var tw = layout.w + 2 * WEED, th = layout.h + 2 * WEED, s = Math.min( W * 0.84 / tw, H * 0.7 / th );
			var X = ( W - layout.w * s ) / 2, Y = ( H - layout.h * s ) / 2;
			// transfer tape + backing
			x.fillStyle = '#fbfaf7'; x.strokeStyle = '#d7d2c8'; x.lineWidth = D;
			x.fillRect( X - WEED * s * 1.6, Y - WEED * s * 1.6, ( layout.w + WEED * 3.2 ) * s, ( layout.h + WEED * 3.2 ) * s );
			x.strokeRect( X - WEED * s * 1.6, Y - WEED * s * 1.6, ( layout.w + WEED * 3.2 ) * s, ( layout.h + WEED * 3.2 ) * s );
			var dark = colorsUsed().every( function ( h ) { return /^#F/i.test( h ) || /^#E/i.test( h ) || '#B9BDC3' === h.toUpperCase(); } );
			if ( dark ) { x.fillStyle = '#2b2d31'; x.fillRect( X - WEED * s, Y - WEED * s, tw * s, th * s ); }
			drawLetters( x, X, Y, s, { outline: ! dark } );
			x.setLineDash( [ 5 * D, 4 * D ] ); x.strokeStyle = '#EC008C';
			x.strokeRect( X - WEED * s, Y - WEED * s, tw * s, th * s );
			x.setLineDash( [] );
			pill( x, fmtIn( round2( layout.w ) ) + ' × ' + fmtIn( round2( layout.h ) ), W / 2, Y + layout.h * s + WEED * s + 26 * D );
			legend.textContent = 'Close-up on its transfer tape' + ( dark ? ' (shown on a dark panel so light vinyl shows)' : '' ) + '. The dashed box is the weeding line.';
			return;
		}
		var zone = window.YPCarScene.draw( x, W, H, { placement: S.view, body: S.body, D: D } );
		if ( ! layout ) { legend.textContent = ''; return; }
		var sc = zone.ppi, X2 = zone.x + ( zone.w - layout.w * sc ) / 2, Y2 = zone.y + ( zone.h - layout.h * sc ) / 2;
		drawLetters( x, X2, Y2, sc, { shadow: 2 * D } );
		pill( x, fmtIn( round2( layout.w ) ) + ' × ' + fmtIn( round2( layout.h ) ), X2 + layout.w * sc / 2, Math.max( 14 * D, Y2 - 16 * D ) );
		var fits = layout.w * sc <= zone.w + 1 && layout.h * sc <= zone.h + 1;
		legend.textContent = 'Lettering ' + fmtIn( round2( layout.w ) ) + ' × ' + fmtIn( round2( layout.h ) ) + ' on a typical SUV ' + zone.name + ', to scale' + ( fits ? '' : ' (bigger than this spot)' );
	}
	function round2( v ) { return Math.round( v * 100 ) / 100; }

	/** A PNG of the lettering on its weeding box for the order (max ~2400 px). */
	function previewBlob() {
		return new Promise( function ( resolve ) {
			if ( ! layout ) { resolve( null ); return; }
			var tw = layout.w + 2 * WEED, th = layout.h + 2 * WEED, s = Math.min( 100, 2400 / Math.max( tw, th ) );
			var c = document.createElement( 'canvas' ), x;
			c.width = Math.round( tw * s ); c.height = Math.round( th * s );
			x = c.getContext( '2d' );
			var light = colorsUsed().some( function ( h ) { return /^#F/i.test( h ) || /^#E/i.test( h ); } );
			x.fillStyle = light ? '#2b2d31' : '#ffffff';
			x.fillRect( 0, 0, c.width, c.height );
			drawLetters( x, WEED * s, WEED * s, s );
			x.strokeStyle = '#EC008C'; x.lineWidth = 2; x.strokeRect( 1, 1, c.width - 2, c.height - 2 );
			c.toBlob( resolve, 'image/png' );
		} );
	}

	/* ---------- price (mirrors YeffoPrint_Car_Decals::breakdown()) ---------- */
	function unitPrice( q ) {
		if ( ! layout ) { return { unit: 0, before: 0, tier: null, pct: 0 }; }
		var size = Math.max( P( 'min_unit_price', 0 ), P( 'custom_base_per_sticker', 0 ) + P( 'custom_rate_per_sq_in', 0 ) * round2( layout.w ) * round2( layout.h ) );
		var base = OPT.pricing.whole_dollars ? Math.ceil( Math.round( size * 1e4 ) / 1e4 ) : Math.round( size * 100 + 1e-6 ) / 100;
		var extra = Math.max( 0, colorsUsed().length - 1 ) * P( 'extra_color', 0 ), tier = null;
		( OPT.pricing.tiers || [] ).forEach( function ( t ) { if ( q >= t.threshold ) { tier = t; } } );
		var disc = tier ? Math.round( base * tier.value ) / 100 : 0;
		return { before: base + extra, unit: base - disc + extra, tier: tier, pct: tier ? Math.round( tier.value ) : 0, extra: extra };
	}
	function sizeProblem() {
		if ( ! layout ) { return ''; }
		var sh = Math.min( layout.w, layout.h ), lo = Math.max( layout.w, layout.h );
		if ( sh > P( 'custom_max_short_in', 17 ) + 0.005 || lo > P( 'custom_max_long_in', 48 ) + 0.005 ) { return 'Lettering can be up to ' + P( 'custom_max_short_in', 17 ) + '″ tall and ' + P( 'custom_max_long_in', 48 ) + '″ wide in one piece. Contact us for bigger.'; }
		if ( sh < P( 'custom_min_side_in', 1 ) - 0.005 ) { return 'Lettering needs to be at least ' + P( 'custom_min_side_in', 1 ) + '″ tall overall. Make it wider or add a line.'; }
		if ( layout.minCap < OPT.lettering.min_letter_in ) { return 'Some letters are only ' + fmtIn( round2( layout.minCap ) ) + ' tall, too small to cut and put on cleanly. Make it wider, or make that line large.'; }
		return '';
	}

	/* ---------- UI ---------- */
	function renderLines() {
		var colors = OPT.lettering.colors || [];
		$( '[data-dl-lines]' ).innerHTML = S.lines.map( function ( l, i ) {
			return '<div class="yp-dl__line">' +
				'<input type="text" maxlength="' + ( OPT.lettering.max_chars || 40 ) + '" value="' + esc( l.text ) + '" data-dl-text="' + i + '" aria-label="Line ' + ( i + 1 ) + '" placeholder="Line ' + ( i + 1 ) + '" autocomplete="off" />' +
				'<span class="yp-dl__sw" style="background:' + esc( l.color ) + '" aria-hidden="true"></span>' +
				'<select data-dl-color="' + i + '" aria-label="Line ' + ( i + 1 ) + ' color">' + colors.map( function ( c ) {
					return '<option value="' + esc( c.hex ) + '"' + ( c.hex.toUpperCase() === l.color.toUpperCase() ? ' selected' : '' ) + '>' + esc( c.name ) + '</option>';
				} ).join( '' ) + '</select>' +
				'<button type="button" class="yp-dl__size" data-dl-size="' + i + '" aria-pressed="' + ( 'small' === l.size ) + '" title="Large or small line">' + ( 'small' === l.size ? 'Small' : 'Large' ) + '</button>' +
				( S.lines.length > 1 ? '<button type="button" class="yp-dl__rm" data-dl-rm="' + i + '" aria-label="Remove line ' + ( i + 1 ) + '">&times;</button>' : '' ) +
			'</div>';
		} ).join( '' );
		$( '[data-dl-add-line]' ).hidden = S.lines.length >= ( OPT.lettering.max_lines || 4 );
		$$( '[data-dl-text]' ).forEach( function ( el ) { el.addEventListener( 'input', function () { S.lines[ +el.getAttribute( 'data-dl-text' ) ].text = el.value; relayout(); } ); } );
		$$( '[data-dl-color]' ).forEach( function ( el ) { el.addEventListener( 'change', function () { S.lines[ +el.getAttribute( 'data-dl-color' ) ].color = el.value; renderLines(); relayout(); } ); } );
		$$( '[data-dl-size]' ).forEach( function ( el ) { el.addEventListener( 'click', function () { var l = S.lines[ +el.getAttribute( 'data-dl-size' ) ]; l.size = 'small' === l.size ? 'large' : 'small'; renderLines(); relayout(); } ); } );
		$$( '[data-dl-rm]' ).forEach( function ( el ) { el.addEventListener( 'click', function () { S.lines.splice( +el.getAttribute( 'data-dl-rm' ), 1 ); renderLines(); relayout(); } ); } );
	}
	function renderStatic() {
		$( '[data-dl-fonts]' ).innerHTML = FONT_ORDER.filter( function ( k ) { return OPT.lettering.fonts[ k ]; } ).map( function ( k ) {
			return '<button type="button" class="yp-sd__chip yp-dl__font" data-dl-font="' + k + '" aria-pressed="false" style="font-family:\'' + FONTS[ k ].css + '\',sans-serif"><span class="yp-sd__chip-t">' + esc( FONTS[ k ].t ) + '</span></button>';
		} ).join( '' );
		$( '[data-dl-widths]' ).innerHTML = WIDTHS.filter( function ( w ) { return w <= P( 'custom_max_long_in', 48 ); } ).map( function ( w ) {
			return '<button type="button" class="yp-sd__chip" data-dl-w="' + w + '" aria-pressed="false"><span class="yp-sd__chip-t">' + w + '″</span><span class="yp-sd__chip-s">' + ( { 12: 'bumper', 22: 'rear window', 30: 'door', 40: 'tailgate' }[ w ] || 'wide' ) + '</span></button>';
		} ).join( '' );
		$( '[data-dl-views]' ).innerHTML = [ [ 'rear', 'Rear window' ], [ 'door', 'Side door' ], [ 'bumper', 'Bumper' ], [ 'close', 'Close-up' ] ].map( function ( v ) {
			return '<button type="button" data-dl-view="' + v[ 0 ] + '" aria-pressed="false">' + v[ 1 ] + '</button>';
		} ).join( '' );
		$( '[data-dl-bodies]' ).innerHTML = window.YPCarScene.BODIES.map( function ( c ) {
			return '<button type="button" data-dl-body="' + c[ 0 ] + '" aria-pressed="false" aria-label="' + c[ 1 ] + '" title="' + c[ 1 ] + '" style="background:' + c[ 0 ] + '"></button>';
		} ).join( '' );
		$$( '[data-dl-font]' ).forEach( function ( el ) { el.addEventListener( 'click', function () { S.font = el.getAttribute( 'data-dl-font' ); relayout(); } ); } );
		$$( '[data-dl-align]' ).forEach( function ( el ) { el.addEventListener( 'click', function () { S.align = el.getAttribute( 'data-dl-align' ); relayout(); } ); } );
		$$( '[data-dl-w]' ).forEach( function ( el ) { el.addEventListener( 'click', function () { S.width = +el.getAttribute( 'data-dl-w' ); $( '#yp-dl-width' ).value = S.width; relayout(); } ); } );
		$$( '[data-dl-view]' ).forEach( function ( el ) { el.addEventListener( 'click', function () { S.view = el.getAttribute( 'data-dl-view' ); updateUI(); draw(); } ); } );
		$$( '[data-dl-body]' ).forEach( function ( el ) { el.addEventListener( 'click', function () { S.body = el.getAttribute( 'data-dl-body' ); updateUI(); draw(); } ); } );
		$( '#yp-dl-width' ).addEventListener( 'input', function ( e ) { S.width = Math.max( 1, Math.min( 120, parseFloat( e.target.value ) || 0 ) ); relayout(); } );
		$( '[data-dl-add-line]' ).addEventListener( 'click', function () { S.lines.push( { text: '', color: S.lines[ S.lines.length - 1 ].color, size: 'small' } ); renderLines(); var inputs = $$( '[data-dl-text]' ); inputs[ inputs.length - 1 ].focus(); } );
	}
	function press( sel, attr, val ) { $$( sel ).forEach( function ( el ) { el.setAttribute( 'aria-pressed', String( el.getAttribute( attr ) === String( val ) ) ); } ); }
	function renderQty() {
		var el = $( '[data-dl-qty]' ), h = '';
		QTYS.forEach( function ( q ) {
			var p = unitPrice( q );
			h += '<button type="button" class="yp-sd__q" data-dl-q="' + q + '" aria-pressed="' + ( ! S.isOther && S.qty === q ) + '"><span class="yp-sd__q-n">' + q + '</span><span class="yp-sd__q-p">' + money( p.unit ) + ' ea</span>' + ( p.pct ? '<span class="yp-sd__q-save">save ' + p.pct + '%</span>' : '' ) + '</button>';
		} );
		h += '<div class="yp-sd__q" aria-pressed="' + S.isOther + '"><input type="number" min="1" max="1000" inputmode="numeric" id="yp-dl-qty-other" value="' + S.otherQty + '" aria-label="Other quantity"><span class="yp-sd__q-p">' + money( unitPrice( S.otherQty ).unit ) + ' ea</span></div>';
		el.innerHTML = h;
		$$( '[data-dl-q]' ).forEach( function ( b ) { b.addEventListener( 'click', function () { S.qty = +b.getAttribute( 'data-dl-q' ); S.isOther = false; renderQty(); renderSummary(); } ); } );
		var oq = $( '#yp-dl-qty-other' );
		oq.addEventListener( 'focus', function () { S.isOther = true; renderSummary(); press( '[data-dl-q]', 'data-dl-q', -1 ); el.lastChild.setAttribute( 'aria-pressed', 'true' ); } );
		oq.addEventListener( 'input', function () { S.otherQty = Math.max( 1, Math.min( 1000, parseInt( oq.value, 10 ) || 1 ) ); S.isOther = true; renderSummary(); } );
		oq.addEventListener( 'change', renderQty );
	}
	function renderSummary() {
		var q = qty(), p = unitPrice( q ), total = Math.round( p.unit * q * 100 ) / 100, cols = colorsUsed();
		$( '[data-dl-sum-what]' ).textContent = 'Vinyl lettering' + ( layout ? ' · ' + fmtIn( round2( layout.w ) ) + ' × ' + fmtIn( round2( layout.h ) ) : '' );
		$( '[data-dl-sum-unit]' ).textContent = money( p.unit ) + ' each';
		$( '[data-dl-sum-colors]' ).textContent = cols.length ? cols.map( colorName ).join( ' + ' ) + ( p.extra ? ' (+' + money( p.extra ) + ')' : '' ) : '—';
		$( '[data-dl-sum-qty]' ).textContent = '× ' + q;
		$( '[data-dl-sum-save-row]' ).hidden = ! ( p.tier && p.before > p.unit );
		$( '[data-dl-sum-save]' ).textContent = '−' + money( Math.round( ( p.before - p.unit ) * q * 100 ) / 100 );
		$( '[data-dl-total]' ).textContent = money( total );
		$( '[data-dl-m-total]' ).textContent = money( total );
		$( '[data-dl-m-sub]' ).textContent = q + ( 1 === q ? ' decal' : ' decals' ) + ' · ' + money( p.unit ) + ' each';
	}
	function updateUI() {
		press( '[data-dl-font]', 'data-dl-font', S.font );
		press( '[data-dl-align]', 'data-dl-align', S.align );
		press( '[data-dl-w]', 'data-dl-w', S.width );
		press( '[data-dl-view]', 'data-dl-view', S.view );
		press( '[data-dl-body]', 'data-dl-body', S.body );
		$( '[data-dl-bodies]' ).hidden = 'close' === S.view;
		var prob = sizeProblem();
		$( '[data-dl-size-out]' ).innerHTML = prob ? '<span class="yp-sd__size-err">' + esc( prob ) + '</span>' : layout ? 'Your lettering: <b>' + fmtIn( round2( layout.w ) ) + ' wide × ' + fmtIn( round2( layout.h ) ) + ' tall</b>. Smallest letters ' + fmtIn( round2( layout.minCap ) ) + ' tall.' : 'Type your lettering above.';
		renderQty();
		renderSummary();
	}

	var seq = 0;
	function relayout() {
		var mine = ++seq;
		loadFont( S.font ).then( function ( font ) {
			if ( mine !== seq ) { return; }
			layout = build( font );
			updateUI();
			draw();
		} ).catch( function () {
			showNote( 'That font couldn’t load. Please pick another or refresh the page.', true );
		} );
		updateUI();
	}

	/* ---------- submit ---------- */
	var noteEl = null;
	/** Both Add to cart buttons: the summary's, and the bar at the bottom of a phone. */
	function busy( on ) {
		$$( '.yp-sd__cta' ).forEach( function ( btn ) {
			btn.disabled = on;
			btn.textContent = on ? 'Adding…' : 'Add to cart';
		} );
	}
	function showNote( html, isError ) {
		if ( ! noteEl ) {
			noteEl = document.createElement( 'p' );
			noteEl.setAttribute( 'role', 'status' );
			submitButton.insertAdjacentElement( 'afterend', noteEl );
		}
		noteEl.className = 'yp-configurator__cart-status' + ( isError ? ' is-error' : '' );
		noteEl.innerHTML = html;
	}
	function postUpload( blob, name ) {
		var fd = new FormData();
		fd.append( 'files[]', blob, name );
		return fetch( cfg.restUrl + 'custom-orders/uploads', { method: 'POST', headers: { 'X-WP-Nonce': cfg.nonce }, body: fd } )
			.then( function ( r ) { return r.json().then( function ( d ) { return { ok: r.ok, data: d }; } ); } )
			.then( function ( res ) {
				var result = res.data && res.data.files ? res.data.files[ 0 ] : null;
				if ( ! res.ok || ! result || ! result.success ) { throw new Error( ( result && result.message ) || ( res.data && res.data.message ) || 'Upload failed.' ); }
				return result.id;
			} );
	}
	$( '[data-dl-form]' ).addEventListener( 'submit', function ( e ) {
		e.preventDefault();
		if ( ! OPT.can_order || OPT.paused ) { showNote( OPT.paused ? 'Orders are paused right now. Check back soon!' : 'Car decals aren’t open for orders yet. Check back soon!', true ); return; }
		if ( ! layout ) { showNote( 'Please type your lettering first.', true ); return; }
		var prob = sizeProblem();
		if ( prob ) { showNote( esc( prob ), true ); return; }
		var L = layout, cols = colorsUsed();
		busy( true );
		previewBlob().then( function ( blob ) {
			if ( ! blob ) { throw new Error( 'Couldn’t save your lettering preview.' ); }
			return postUpload( blob, 'vinyl-lettering-preview.png' );
		} ).then( function ( previewId ) {
			var payload = {
				lines: usedLines().map( function ( l ) { return { text: l.text.trim(), color: l.color, size: l.size }; } ),
				font: S.font,
				align: S.align,
				width_in: round2( L.w ),
				height_in: round2( L.h ),
				min_letter_in: round2( L.minCap ),
				layers: cols.map( function ( hex ) { return { color: hex, paths: layerPaths( L, hex ) }; } ),
				preview_id: previewId,
				quantity: qty(),
				placement: 'close' === S.view ? 'other' : S.view,
				instructions: $( '#yp-dl-notes' ).value,
				proof_requested: $( '#yp-dl-proof' ).checked
			};
			return fetch( cfg.restUrl + 'car-decals/lettering', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json', 'X-WP-Nonce': cfg.nonce },
				body: JSON.stringify( payload )
			} ).then( function ( r ) { return r.json().then( function ( d ) { return { ok: r.ok, data: d }; } ); } );
		} ).then( function ( res ) {
			busy( false );
			if ( ! res.ok ) { showNote( esc( ( res.data && res.data.message ) || 'Couldn’t add your lettering. Please try again.' ), true ); return; }
			if ( ! document.getElementById( 'yp-cart-drawer' ) ) { window.location.href = res.data.checkout_url; return; }
			showNote( 'Added to your cart. Make another above, or <a href="' + esc( res.data.checkout_url ) + '">go to checkout</a>.' );
			document.dispatchEvent( new CustomEvent( 'yp:cart-updated', { detail: { count: res.data.cart_count, drawerHtml: res.data.drawer_html } } ) );
		} ).catch( function ( err ) {
			busy( false );
			showNote( esc( ( err && err.message ) || 'Couldn’t reach the server. Please try again.' ), true );
		} );
	} );

	/* ---------- start (when the tab is first opened, or now if it's showing) ---------- */
	var started = false;
	function start() {
		if ( started ) { return; }
		started = true;
		fetch( cfg.restUrl + 'car-decals/options' )
			.then( function ( r ) { return r.ok ? r.json() : Promise.reject( new Error( 'options' ) ); } )
			.then( function ( d ) {
				OPT = d;
				if ( ! d.lettering || ! d.lettering.available ) { throw new Error( 'lettering' ); }
				var white = ( d.lettering.colors || [] ).filter( function ( c ) { return '#FFFFFF' === c.hex.toUpperCase(); } )[ 0 ] || d.lettering.colors[ 0 ];
				S.lines.forEach( function ( l ) { l.color = white.hex; } );
				var gate = $( '[data-dl-gate]' );
				gate.hidden = !! d.open && ! d.paused;
				gate.textContent = d.paused ? 'Orders are paused right now. Check back soon!' : ( d.can_order ? 'Only you can see Add to cart: car decals aren’t open to shoppers yet (Pricing › Car Decals).' : 'Car decals are coming soon. Have a look around, and check back shortly to order!' );
				$( '.yp-configurator__status' ).hidden = true;
				$( '[data-dl-form]' ).hidden = false;
				renderStatic();
				renderLines();
				sizeCanvas();
				relayout();
			} )
			.catch( function () {
				var st = $( '.yp-configurator__status' );
				st.textContent = 'Vinyl lettering couldn’t be loaded. Please refresh, or contact us directly.';
				st.setAttribute( 'data-state', 'error' );
			} );
	}
	var resizeT;
	window.addEventListener( 'resize', function () { if ( ! started || root.hidden ) { return; } clearTimeout( resizeT ); resizeT = setTimeout( function () { sizeCanvas(); draw(); }, 80 ); } );
	document.addEventListener( 'yp:decal-tab', function ( e ) {
		if ( 'lettering' !== e.detail ) { return; }
		start();
		if ( OPT ) { setTimeout( function () { sizeCanvas(); draw(); }, 0 ); }
	} );
	if ( ! root.hidden ) { start(); }
} )();
