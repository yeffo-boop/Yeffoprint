/**
 * Sticker Designer — the Custom Stickers page (templates/custom-stickers-form.html).
 *
 * The customer uploads art and sees it as a sticker right away: the cut
 * line is traced around the art on a canvas (the art's alpha is grown by
 * the border width, holes filled, edges smoothed), or it sits inside a
 * circle/square/rounded/oval shape. They pick the cut type (die-cut,
 * kiss-cut, sticker sheet), border, size, material (glossy, matte,
 * holographic, prism, clear, metallic — the light moves with the pointer)
 * and quantity, with the price on every option.
 *
 * Same endpoints as before: custom-stickers/options, custom-orders/uploads
 * (the art file, then a PNG of the finished preview), custom-stickers
 * (adds the line to the cart, with the designer's choices under
 * `design`). Prices here are a preview; the cart prices server-side
 * (YeffoPrint_Sticker_Pricing::calculate()).
 *
 * After a sticker is added the page stays put and opens the cart drawer,
 * so the customer can upload the next design.
 *
 * Decal mode (cfg.mode 'decal', /car-decals/ printed decals): the same
 * designer with car-decal options (car-decals/options: decal materials,
 * custom size only, from 1, decal prices), the decal shown at true scale
 * on a rear window, door or bumper (car-decal-scene.js), and `decal:
 * true` on the add, which YeffoPrint_Car_Decals checks.
 */
( function () {
	'use strict';

	if ( typeof yeffoprintCustomSticker === 'undefined' ) {
		return;
	}

	var root = document.getElementById( 'yp-custom-sticker' );
	if ( ! root ) {
		return;
	}

	var cfg = yeffoprintCustomSticker;
	var DECAL = 'decal' === cfg.mode;
	var CAR_VIEWS = { rear: 1, door: 1, bumper: 1 };
	var NOUN = DECAL ? 'decal' : 'sticker';
	var DECAL_LONG = [ 4, 6, 8, 10, 12, 18, 24, 36 ];
	var $ = function ( sel ) { return root.querySelector( sel ); };
	var $$ = function ( sel ) { return Array.prototype.slice.call( root.querySelectorAll( sel ) ); };

	var statusEl = $( '.yp-configurator__status' );
	var form = document.getElementById( 'yp-custom-sticker-form' );
	var stage = $( '[data-sd-stage]' );
	var cv = $( '[data-sd-canvas]' );
	var ctx = cv.getContext( '2d' );
	var fileInput = document.getElementById( 'yp-sd-file' );
	var submitButton = $( '[data-yp-cs-submit]' );
	var instructionsEl = document.getElementById( 'yp-cs-instructions' );
	var proofEl = document.getElementById( 'yp-sd-proof' );

	/* ---------- options from the server ---------- */
	var OPT = { sizes: [], materials: [], types: {}, shapes: {}, presets: [], pricing: {} };

	var TYPE_INFO = {
		die_cut: { t: 'Die-cut', d: 'Cut through the backing too. Each sticker is its own shape.', svg: '<path d="M30 8c14-6 30 2 34 12 10-2 22 6 20 18-2 10-16 12-26 8-10 6-28 4-32-6-10-2-12-16 4-32z" fill="#fff" stroke="#141414" stroke-width="1.5"/>' },
		kiss_cut: { t: 'Kiss-cut', d: 'Sticker is cut, backing stays square. Easy to peel and hand out.', svg: '<rect x="22" y="3" width="76" height="46" rx="5" fill="#F2F0EB" stroke="#c9c5bd"/><path d="M42 12c10-4 20 1 23 8 7-1 14 4 13 12-1 7-11 8-17 5-7 4-19 3-21-4-7-1-8-11 2-21z" fill="#fff" stroke="#EC008C" stroke-width="1.3" stroke-dasharray="3 2"/>' },
		sheet: { t: 'Sticker sheet', d: 'Mix several designs on one sheet. Priced per sheet.', svg: '<rect x="30" y="2" width="60" height="48" rx="3" fill="#F2F0EB" stroke="#c9c5bd"/><g fill="#fff" stroke="#EC008C" stroke-width="1.1" stroke-dasharray="2.5 1.8"><circle cx="46" cy="15" r="8"/><circle cx="74" cy="15" r="8"/><circle cx="46" cy="37" r="8"/><circle cx="74" cy="37" r="8"/></g>' }
	};
	var TYPE_ORDER = [ 'die_cut', 'kiss_cut', 'sheet' ];
	// The longer explanation under the cut cards. Shown on every screen
	// size: phones hide the card descriptions for room.
	var TYPE_HINT = {
		die_cut: '<b>Die-cut:</b> we cut through the sticker <i>and</i> the backing, right along your shape. Each sticker comes as one piece, the same shape as your design. Best for laptops, bottles and selling.',
		kiss_cut: '<b>Kiss-cut:</b> we cut only the sticker layer. The backing stays a rectangle around it, so the edges are easy to lift and stay protected until it\'s used. Best for handouts, mailers and packaging.',
		sheet: '<b>Sticker sheet:</b> kiss-cut stickers on one sheet, priced per sheet. Mix as many designs as you like: we arrange them and fill the sheet for you.'
	};
	var SHAPE_INFO = {
		custom: { t: 'Contour', svg: '<path d="M9 6c6-4 12 0 13 4 5-1 9 3 8 9-1 6-8 7-12 5-4 4-12 3-14-2-5-2-6-10 5-16z" fill="none" stroke="currentColor" stroke-width="1.8"/>' },
		circle: { t: 'Circle', svg: '<circle cx="17" cy="17" r="13" fill="none" stroke="currentColor" stroke-width="1.8"/>' },
		square: { t: 'Square', svg: '<rect x="5" y="5" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8"/>' },
		rounded_square: { t: 'Rounded', svg: '<rect x="5" y="5" width="24" height="24" rx="7" fill="none" stroke="currentColor" stroke-width="1.8"/>' },
		oval: { t: 'Oval', svg: '<ellipse cx="17" cy="17" rx="14" ry="10" fill="none" stroke="currentColor" stroke-width="1.8"/>' }
	};
	var SHAPE_ORDER = [ 'custom', 'circle', 'square', 'rounded_square', 'oval' ];
	var FINISH_SWATCH = {
		glossy: 'linear-gradient(135deg,#fff 40%,#eef1f4 52%,#fff 64%)',
		matte: '#f7f6f3',
		holographic: 'linear-gradient(110deg,#9fdcff,#ffb3e4 30%,#fff0a6 55%,#b0ffd7 75%,#c8bcff)',
		prism: '#ccc url(' + ( cfg.prismUrl || '' ) + ') 0 0/60px',
		clear: 'repeating-conic-gradient(#e7e4de 0 25%,#fff 0 50%) 0 0/10px 10px',
		metallic: 'linear-gradient(120deg,#c3c7cd,#f2f3f5 35%,#a9aeb5 55%,#eceef0 75%,#b4b9bf)'
	};
	var BORDERS = [ 0, 1 / 32, 1 / 16, 1 / 8, 3 / 16, 1 / 4 ];
	var BORDER_LABEL = [ 'None', '1/32″', '1/16″', '1/8″', '3/16″', '1/4″' ];

	/* ---------- state ---------- */
	var S = {
		type: 'die_cut', shape: 'custom', border: 3, radius: 16,
		sizeId: 0, customLong: 4, materialId: 0, qty: 50, otherQty: 75, isOther: false,
		view: DECAL ? 'rear' : 'close', cutline: true, dark: false, removeBg: true, underlay: true,
		carBody: '#F2F3F5', decal: { open: true, canOrder: true },
		tilt: 0.35, hover: false,
		// Sticker sheets (designer idea C): sheet size, auto-fill, the edited design's count.
		sheet: { key: '', auto: true, curCount: 0 },
		objColor: { bottle: '#1f8f84', laptop: '#7d8087' },
		// The other quantity set: sheets while stickers are shown, and back.
		altQ: { qty: 10, otherQty: 15, isOther: false },
		// Text added in step 1 (designer idea B).
		text: { lines: '', font: 'serif', color: '#14131A', style: 'straight', outline: false, place: 'below', size: 22 }
	};
	var art = null;     // { img, name, pxW, pxH, hadBg, vector, uploadId, uploading, error }
	var built = null;   // geometry for the current options
	var face = null;    // body + art without the moving light
	var prismImg = new Image();
	if ( cfg.prismUrl ) {
		prismImg.onload = function () { draw(); };
		prismImg.src = cfg.prismUrl;
	}

	/* ---------- helpers ---------- */
	function esc( v ) { var d = document.createElement( 'div' ); d.textContent = v == null ? '' : String( v ); return d.innerHTML; }
	function money( n ) { return '$' + n.toFixed( 2 ); }
	function money3( n ) { var s = ( Math.round( n * 1000 ) / 1000 ).toFixed( 3 ); return '$' + ( '0' === s.slice( -1 ) ? n.toFixed( 2 ) : s ); }
	function fmtIn( v ) { return ( Math.round( v * 100 ) / 100 ).toFixed( 2 ).replace( /0$/, '' ).replace( /\.0$/, '.0' ) + '″'; }
	function dpr() { return Math.min( 2, window.devicePixelRatio || 1 ); }
	function mk( w, h ) { var c = document.createElement( 'canvas' ); c.width = Math.max( 1, Math.round( w ) ); c.height = Math.max( 1, Math.round( h ) ); return c; }
	function rr( x, X, Y, W, H, r ) { x.beginPath(); if ( x.roundRect ) { x.roundRect( X, Y, W, H, r ); } else { x.rect( X, Y, W, H ); } }

	function size() { return OPT.sizes.filter( function ( s ) { return s.id === S.sizeId; } )[ 0 ] || null; }
	function material() { return OPT.materials.filter( function ( m ) { return m.id === S.materialId; } )[ 0 ] || null; }
	function finish() { var m = material(); return m ? m.finish : 'glossy'; }
	function qty() { return S.isOther ? S.otherQty : S.qty; }

	/** The box the sticker has to fit in, in inches ([w, h]). */
	function sizeBox() {
		var sz = size();
		if ( ! sz ) { return [ 3, 3 ]; }
		if ( sz.is_custom ) { var L = Math.max( P( 'custom_min_side_in', 0.5 ), Math.min( P( 'custom_max_long_in', 48 ), +S.customLong || 1 ) ); return [ L, L ]; }
		return [ sz.width_in || 3, sz.height_in || sz.width_in || 3 ];
	}

	/* ---------- pricing (mirrors YeffoPrint_Sticker_Pricing::calculate) ---------- */
	function sizeBase() {
		var sz = size();
		if ( ! sz ) { return 0; }
		if ( sz.is_custom ) {
			var w = built ? built.inW : sizeBox()[ 0 ], h = built ? built.inH : sizeBox()[ 1 ];
			return customPrice( w, h );
		}
		return sz.price || 0;
	}
	function P( key, fallback ) { var v = OPT.pricing && OPT.pricing[ key ]; return null == v ? fallback : +v; }
	function minQty() { return 'sheet' === S.type ? 1 : Math.max( 1, P( 'min_quantity', 1 ) ); }
	function presets() { return 'sheet' === S.type ? SHEET_PRESETS : OPT.presets; }
	/** base + rate × max(area, min area), rounded half up to the cent — same as YeffoPrint_Sticker_Pricing::custom_size_price(). */
	function customPrice( w, h ) {
		var area = Math.max( w * h, P( 'custom_min_area_sq_in', 0 ) );
		// Decals: never below the minimum per decal (YeffoPrint_Car_Decals::size_price()).
		if ( DECAL ) { area = Math.round( w * 100 ) / 100 * ( Math.round( h * 100 ) / 100 ); }
		var price = Math.max( P( 'min_unit_price', 0 ), P( 'custom_base_per_sticker', 0 ) + P( 'custom_rate_per_sq_in', 0 ) * area );
		return OPT.pricing.whole_dollars ? Math.ceil( Math.round( price * 1e4 ) / 1e4 ) : Math.round( price * 100 + 1e-6 ) / 100;
	}
	/** Why this custom size can't be printed, or ''. Mirrors validate_custom_dimensions(). */
	function customSizeProblem() {
		var sz = size(), b = built;
		if ( ! sz || ! sz.is_custom || ! b ) { return ''; }
		var shortSide = Math.min( b.inW, b.inH ), longSide = Math.max( b.inW, b.inH );
		var maxShort = P( 'custom_max_short_in', 18 ), maxLong = P( 'custom_max_long_in', 48 ), minSide = P( 'custom_min_side_in', 0.5 );
		var what = DECAL ? 'Decals' : 'Custom stickers';
		if ( shortSide > maxShort + 0.005 || longSide > maxLong + 0.005 ) { return what + ' can be up to ' + maxShort + '″ on the short side and ' + maxLong + '″ on the long side.' + ( DECAL ? ' Contact us for bigger ones.' : '' ); }
		if ( shortSide < minSide ) { return what + ' need to be at least ' + minSide + '″ on each side.'; }
		return '';
	}
	function unitPrice( q ) {
		if ( 'sheet' === S.type ) { return sheetUnit( q ); }
		var base = sizeBase(), m = material(), p = OPT.pricing;
		var adj = ( m ? m.price_adjustment || 0 : 0 ) + ( ( p.type_adjustments || {} )[ S.type ] || 0 ) + ( ( p.shape_adjustments || {} )[ S.shape ] || 0 );
		var tier = null;
		( p.tiers || [] ).forEach( function ( t ) { if ( q >= t.threshold ) { tier = t; } } );
		var disc = 0;
		if ( tier ) { disc = DECAL && 'percent' === tier.type ? Math.round( base * tier.value ) / 100 : 'percent' === tier.type ? base * tier.value / 100 : Math.max( 0, base - tier.value ); }
		var before = Math.max( 0, base + adj ), after = Math.max( 0, Math.max( 0, base - disc ) + adj );
		return { before: before, unit: after, tier: tier, pct: before ? Math.round( ( 1 - after / before ) * 100 ) : 0 };
	}

	/* ---------- image processing ---------- */
	// Near-white pixels connected to the edge become transparent.
	function knockOutBg( c ) {
		var x = c.getContext( '2d' ), d = x.getImageData( 0, 0, c.width, c.height ), p = d.data, W = c.width, H = c.height;
		var seen = new Uint8Array( W * H ), st = [], i, j;
		function light( k ) { return p[ k * 4 + 3 ] > 0 && p[ k * 4 ] > 235 && p[ k * 4 + 1 ] > 235 && p[ k * 4 + 2 ] > 235; }
		for ( i = 0; i < W; i++ ) { st.push( i, ( H - 1 ) * W + i ); }
		for ( j = 0; j < H; j++ ) { st.push( j * W, j * W + W - 1 ); }
		while ( st.length ) {
			var k = st.pop();
			if ( seen[ k ] ) { continue; }
			seen[ k ] = 1;
			if ( ! light( k ) ) { continue; }
			p[ k * 4 + 3 ] = 0;
			var xx = k % W, yy = ( k / W ) | 0;
			if ( xx > 0 ) { st.push( k - 1 ); }
			if ( xx < W - 1 ) { st.push( k + 1 ); }
			if ( yy > 0 ) { st.push( k - W ); }
			if ( yy < H - 1 ) { st.push( k + W ); }
		}
		x.putImageData( d, 0, 0 );
	}
	function bbox( c ) {
		var d = c.getContext( '2d' ).getImageData( 0, 0, c.width, c.height ).data, W = c.width, H = c.height, x0 = W, y0 = H, x1 = -1, y1 = -1;
		for ( var y = 0; y < H; y++ ) {
			for ( var x = 0; x < W; x++ ) {
				if ( d[ ( y * W + x ) * 4 + 3 ] > 16 ) { if ( x < x0 ) { x0 = x; } if ( x > x1 ) { x1 = x; } if ( y < y0 ) { y0 = y; } if ( y > y1 ) { y1 = y; } }
			}
		}
		return x1 < 0 ? { x: 0, y: 0, w: W, h: H } : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
	}
	function silhouette( src ) { var c = mk( src.width, src.height ), x = c.getContext( '2d' ); x.drawImage( src, 0, 0 ); x.globalCompositeOperation = 'source-in'; x.fillStyle = '#000'; x.fillRect( 0, 0, c.width, c.height ); return c; }
	// Grow a silhouette by r px (stamped around rings of circles).
	function dilate( sil, r, pad ) {
		var c = mk( sil.width + pad * 2, sil.height + pad * 2 ), x = c.getContext( '2d' );
		x.drawImage( sil, pad, pad );
		if ( r > 0 ) {
			var rings = Math.max( 1, Math.ceil( r / 3 ) );
			for ( var k = 1; k <= rings; k++ ) {
				var rad = r * k / rings, n = Math.max( 12, Math.round( rad * 1.2 ) );
				for ( var a = 0; a < n; a++ ) { var t = a / n * Math.PI * 2; x.drawImage( sil, pad + Math.cos( t ) * rad, pad + Math.sin( t ) * rad ); }
			}
		}
		return c;
	}
	// Smooth the edge, then fill every hole so the cut is one outline.
	function solidify( c, smooth ) {
		var W = c.width, H = c.height, x = c.getContext( '2d' );
		if ( smooth ) { var b = mk( W, H ), bx = b.getContext( '2d' ); bx.filter = 'blur(' + smooth + 'px)'; bx.drawImage( c, 0, 0 ); x.clearRect( 0, 0, W, H ); x.drawImage( b, 0, 0 ); }
		var d = x.getImageData( 0, 0, W, H ), p = d.data, out = new Uint8Array( W * H ), st = [], i, j;
		for ( i = 0; i < W; i++ ) { st.push( i, ( H - 1 ) * W + i ); }
		for ( j = 0; j < H; j++ ) { st.push( j * W, j * W + W - 1 ); }
		while ( st.length ) {
			var k = st.pop();
			if ( out[ k ] || p[ k * 4 + 3 ] >= 120 ) { continue; }
			out[ k ] = 1;
			var xx = k % W, yy = ( k / W ) | 0;
			if ( xx > 0 ) { st.push( k - 1 ); }
			if ( xx < W - 1 ) { st.push( k + 1 ); }
			if ( yy > 0 ) { st.push( k - W ); }
			if ( yy < H - 1 ) { st.push( k + W ); }
		}
		for ( var q = 0; q < W * H; q++ ) { p[ q * 4 ] = p[ q * 4 + 1 ] = p[ q * 4 + 2 ] = 0; p[ q * 4 + 3 ] = out[ q ] ? 0 : 255; }
		x.putImageData( d, 0, 0 );
		return c;
	}

	/* ---------- text on the sticker (designer idea B) ---------- */
	/*
	 * Up to 3 lines of text, drawn into the art itself before the cut is
	 * worked out, so the white border and cut line wrap around it. Fonts
	 * are Google Fonts loaded the first time the panel opens. On Add to
	 * Cart a full-size PNG of art + text is uploaded as the file to
	 * print (the customer's own upload stays on the order too).
	 */
	var FONTS = {
		serif: { t: 'Serif bold', family: 'Fraunces', weight: 800 },
		clean: { t: 'Clean', family: 'Inter', weight: 800 },
		script: { t: 'Script', family: 'Pacifico', weight: 400 },
		block: { t: 'BLOCK', family: 'Anton', weight: 400 },
		type: { t: 'Type', family: 'Courier Prime', weight: 700 }
	};
	var FONT_ORDER = [ 'serif', 'clean', 'script', 'block', 'type' ];
	var FONT_CSS = 'https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,800&family=Inter:wght@800&family=Pacifico&family=Anton&family=Courier+Prime:wght@700&display=swap';
	var TEXT_COLORS = [ [ '#14131A', 'Black' ], [ '#FFFFFF', 'White' ], [ '#EC008C', 'Magenta' ], [ '#00AEEF', 'Cyan' ], [ '#FFD400', 'Yellow' ], [ '#1F8F4E', 'Green' ], [ '#D7262E', 'Red' ], [ '#2B3FA8', 'Blue' ] ];
	var TEXT_PLACES = [ [ 'below', 'Below art' ], [ 'above', 'Above art' ], [ 'over', 'On the art' ] ];
	var fontsRequested = false;
	var textTimer = null;

	function textLines() {
		return String( S.text.lines || '' ).split( '\n' ).map( function ( l ) { return l.trim(); } ).filter( Boolean ).slice( 0, 3 );
	}
	function hasText() { return textLines().length > 0; }
	function fontSpec( px ) { var f = FONTS[ S.text.font ] || FONTS.serif; return f.weight + ' ' + Math.round( px ) + 'px "' + f.family + '", sans-serif'; }
	function loadFonts() {
		if ( fontsRequested ) { return; }
		fontsRequested = true;
		var link = document.createElement( 'link' );
		link.rel = 'stylesheet';
		link.href = FONT_CSS;
		document.head.appendChild( link );
		link.onload = function () {
			if ( ! document.fonts || ! document.fonts.load ) { return; }
			Promise.all( FONT_ORDER.map( function ( k ) { return document.fonts.load( FONTS[ k ].weight + ' 40px "' + FONTS[ k ].family + '"' ).catch( function () {} ); } ) )
				.then( function () { if ( hasText() ) { rebuild(); } } );
		};
	}
	function outlineColor() {
		var c = S.text.color.replace( '#', '' ), r = parseInt( c.slice( 0, 2 ), 16 ), g = parseInt( c.slice( 2, 4 ), 16 ), b = parseInt( c.slice( 4, 6 ), 16 );
		return ( r * 299 + g * 587 + b * 114 ) / 1000 < 60 ? '#FFFFFF' : '#14131A';
	}

	/** The text block alone, trimmed; U is the art's long side in px (sizes are relative to it). */
	function textBlock( U, arch ) {
		var lines = textLines(), px = U * S.text.size / 100, lineH = px * 1.18;
		var ow = S.text.outline ? Math.max( 2, px * 0.14 ) : 0;
		var m = mk( 10, 10 ).getContext( '2d' );
		m.font = fontSpec( px );
		var widths = lines.map( function ( l ) { return m.measureText( l ).width; } );
		var maxW = Math.max.apply( null, widths );
		var c, x;
		function paint( fn ) {
			x.font = fontSpec( px );
			x.textAlign = 'center';
			x.textBaseline = 'middle';
			x.lineJoin = 'round';
			if ( ow ) { x.strokeStyle = outlineColor(); x.lineWidth = ow * 2; fn( function ( t, X, Y ) { x.strokeText( t, X, Y ); } ); }
			x.fillStyle = S.text.color;
			fn( function ( t, X, Y ) { x.fillText( t, X, Y ); } );
		}
		if ( 'curved' === S.text.style ) {
			var R = Math.max( maxW * 0.62, U * 0.5, px * 2.2 );
			var size = Math.ceil( 2 * ( R + lineH * lines.length + ow + px ) );
			c = mk( size, size ); x = c.getContext( '2d' );
			var cx = size / 2, cy = size / 2;
			paint( function ( draw ) {
				lines.forEach( function ( line, i ) {
					// Arch: lines stack outward over the top; smile: inward under the bottom.
					var r = arch ? R + ( lines.length - 1 - i ) * lineH : R + i * lineH;
					var chars = Array.from( line ), total = widths[ i ], a = arch ? -Math.PI / 2 - total / r / 2 : Math.PI / 2 + total / r / 2;
					chars.forEach( function ( ch ) {
						var cw = x.measureText( ch ).width, mid = arch ? a + cw / r / 2 : a - cw / r / 2;
						x.save();
						x.translate( cx + r * Math.cos( mid ), cy + r * Math.sin( mid ) );
						x.rotate( arch ? mid + Math.PI / 2 : mid - Math.PI / 2 );
						draw( ch, 0, 0 );
						x.restore();
						a = arch ? a + cw / r : a - cw / r;
					} );
				} );
			} );
		} else {
			c = mk( maxW + ow * 2 + px, lineH * lines.length + ow * 2 + px ); x = c.getContext( '2d' );
			paint( function ( draw ) {
				lines.forEach( function ( line, i ) { draw( line, c.width / 2, ow + px / 2 + lineH * ( i + 0.5 ) ); } );
			} );
		}
		var bb = bbox( c ), t = mk( bb.w, bb.h );
		t.getContext( '2d' ).drawImage( c, -bb.x, -bb.y );
		return t;
	}

	/**
	 * Art (may be null) + text → { canvas, artBox, bridge }. bridge is
	 * the gap between art and text, filled into the cut's silhouette so
	 * a contour sticker stays one piece.
	 */
	function withText( artCanvas, U ) {
		if ( ! hasText() ) { return null; }
		var place = artCanvas ? S.text.place : 'over';
		var tb = textBlock( U, 'above' === place || ( 'over' === place && ! artCanvas ) );
		if ( ! artCanvas ) { return { canvas: tb, artBox: null, bridge: null }; }
		var aw = artCanvas.width, ah = artCanvas.height, gap = Math.round( U * 0.035 );
		var W = Math.max( aw, tb.width ), H, ax, ay, tx, ty;
		if ( 'over' === place ) {
			H = Math.max( ah, tb.height ); ax = ( W - aw ) / 2; ay = ( H - ah ) / 2; tx = ( W - tb.width ) / 2; ty = ( H - tb.height ) / 2;
		} else if ( 'above' === place ) {
			H = tb.height + gap + ah; tx = ( W - tb.width ) / 2; ty = 0; ax = ( W - aw ) / 2; ay = tb.height + gap;
		} else {
			H = ah + gap + tb.height; ax = ( W - aw ) / 2; ay = 0; tx = ( W - tb.width ) / 2; ty = ah + gap;
		}
		var c = mk( W, H ), x = c.getContext( '2d' );
		x.drawImage( artCanvas, ax, ay );
		x.drawImage( tb, tx, ty );
		var bw = Math.min( aw, tb.width ) * 0.5, bridge = null;
		if ( 'over' !== place ) {
			bridge = 'above' === place ? { x: ( W - bw ) / 2, y: ty + tb.height * 0.5, w: bw, h: ay - ty - tb.height * 0.5 + ah * 0.3 } : { x: ( W - bw ) / 2, y: ah * 0.7, w: bw, h: ty - ah * 0.7 + tb.height * 0.5 };
		}
		return { canvas: c, artBox: { x: ax, y: ay, w: aw, h: ah }, bridge: bridge };
	}

	/**
	 * The art (+ text) at full size, up to 3000 px, framed exactly like
	 * rebuild()'s working copy (same trim, same text placement), so it
	 * can be drawn over that copy's spot at print resolution.
	 */
	function hiResArt( a ) {
		var src = null;
		if ( a && a.img ) {
			var nw = a.img.naturalWidth || a.pxW, nh = a.img.naturalHeight || a.pxH, k = Math.min( 1, 3000 / Math.max( nw, nh ) );
			src = mk( nw * k, nh * k );
			src.getContext( '2d' ).drawImage( a.img, 0, 0, src.width, src.height );
			if ( a.hadBg && S.removeBg ) { knockOutBg( src ); }
			if ( ! ( a.hadBg && ! S.removeBg ) ) { var bb = bbox( src ), t = mk( bb.w, bb.h ); t.getContext( '2d' ).drawImage( src, -bb.x, -bb.y ); src = t; }
		}
		if ( ! hasText() ) { return src; }
		var b = built, longIn = b ? Math.max( b.inW, b.inH ) : 3;
		var U = src ? Math.max( src.width, src.height ) : Math.min( 3000, Math.max( 900, longIn * 300 ) * 0.75 );
		var out = withText( src, U );
		return out ? out.canvas : src;
	}

	/** Full-size art + text to print (PNG), or null without text. */
	function printBlob() {
		return new Promise( function ( resolve ) {
			if ( ! hasText() ) { resolve( null ); return; }
			var src = null;
			if ( art && art.img ) {
				var nw = art.img.naturalWidth || art.pxW, nh = art.img.naturalHeight || art.pxH, k = Math.min( 1, 3000 / Math.max( nw, nh ) );
				src = mk( nw * k, nh * k );
				src.getContext( '2d' ).drawImage( art.img, 0, 0, src.width, src.height );
				if ( art.hadBg && S.removeBg ) { knockOutBg( src ); }
				if ( ! ( art.hadBg && ! S.removeBg ) ) { var bb = bbox( src ), t = mk( bb.w, bb.h ); t.getContext( '2d' ).drawImage( src, -bb.x, -bb.y ); src = t; }
			}
			var b = built, longIn = b ? Math.max( b.inW, b.inH ) : 3;
			var U = src ? Math.max( src.width, src.height ) : Math.min( 3000, Math.max( 900, longIn * 300 ) * 0.75 );
			var out = withText( src, U );
			if ( ! out || ! out.canvas.toBlob ) { resolve( null ); return; }
			out.canvas.toBlob( function ( blob ) { resolve( blob ); }, 'image/png' );
		} );
	}

	function renderTextControls() {
		var T = S.text;
		$( '[data-sd-fonts]' ).innerHTML = FONT_ORDER.map( function ( k ) {
			var f = FONTS[ k ];
			return '<button type="button" class="yp-sd__tchip" data-sd-font="' + k + '" aria-pressed="' + ( k === T.font ) + '" style="font-family:\'' + f.family + '\',sans-serif;font-weight:' + f.weight + '">' + f.t + '</button>';
		} ).join( '' );
		$( '[data-sd-text-colors]' ).innerHTML = TEXT_COLORS.map( function ( c ) {
			return '<button type="button" class="yp-sd__tdot" data-sd-tcolor="' + c[ 0 ] + '" aria-pressed="' + ( c[ 0 ] === T.color ) + '" aria-label="' + c[ 1 ] + '" title="' + c[ 1 ] + '" style="background:' + c[ 0 ] + '"></button>';
		} ).join( '' );
		$( '[data-sd-text-styles]' ).innerHTML =
			'<button type="button" class="yp-sd__tchip" data-sd-tstyle="straight" aria-pressed="' + ( 'straight' === T.style ) + '">Straight</button>' +
			'<button type="button" class="yp-sd__tchip" data-sd-tstyle="curved" aria-pressed="' + ( 'curved' === T.style ) + '">Curved &#8978;</button>' +
			'<button type="button" class="yp-sd__tchip" data-sd-toutline aria-pressed="' + !! T.outline + '">Outline</button>';
		$( '[data-sd-text-places]' ).innerHTML = TEXT_PLACES.map( function ( pl ) {
			return '<button type="button" class="yp-sd__tchip" data-sd-tplace="' + pl[ 0 ] + '" aria-pressed="' + ( pl[ 0 ] === T.place ) + '"' + ( art ? '' : ' disabled' ) + '>' + pl[ 1 ] + '</button>';
		} ).join( '' );
		$( '[data-sd-text-size-val]' ).textContent = T.size + '%';
	}
	function textChanged( now ) {
		clearTimeout( textTimer );
		if ( now ) { rebuild(); } else { textTimer = setTimeout( rebuild, 140 ); }
	}
	function openTextPanel( open ) {
		var panel = $( '[data-sd-text-panel]' ), toggle = $( '[data-sd-text-toggle]' );
		panel.hidden = ! open;
		toggle.hidden = open;
		toggle.setAttribute( 'aria-expanded', String( open ) );
		if ( open ) { loadFonts(); renderTextControls(); }
	}
	function bindText() {
		var panel = $( '[data-sd-text-panel]' ), input = document.getElementById( 'yp-sd-text' ), sizeEl = document.getElementById( 'yp-sd-text-size' );
		if ( ! panel ) { return; }
		$( '[data-sd-text-toggle]' ).addEventListener( 'click', function () { openTextPanel( true ); input.focus(); } );
		input.addEventListener( 'input', function () {
			var lines = input.value.split( '\n' );
			if ( lines.length > 3 ) { input.value = lines.slice( 0, 3 ).join( '\n' ); }
			S.text.lines = input.value;
			textChanged();
		} );
		sizeEl.addEventListener( 'input', function () { S.text.size = +sizeEl.value; renderTextControls(); textChanged(); } );
		panel.addEventListener( 'click', function ( e ) {
			var b = e.target.closest( 'button' );
			if ( ! b || b.disabled ) { return; }
			if ( b.hasAttribute( 'data-sd-font' ) ) { S.text.font = b.getAttribute( 'data-sd-font' ); }
			else if ( b.hasAttribute( 'data-sd-tcolor' ) ) { S.text.color = b.getAttribute( 'data-sd-tcolor' ); }
			else if ( b.hasAttribute( 'data-sd-tstyle' ) ) { S.text.style = b.getAttribute( 'data-sd-tstyle' ); }
			else if ( b.hasAttribute( 'data-sd-toutline' ) ) { S.text.outline = ! S.text.outline; }
			else if ( b.hasAttribute( 'data-sd-tplace' ) ) { S.text.place = b.getAttribute( 'data-sd-tplace' ); }
			else if ( b.hasAttribute( 'data-sd-text-remove' ) ) { S.text.lines = ''; input.value = ''; openTextPanel( false ); textChanged( true ); return; }
			else { return; }
			renderTextControls();
			textChanged( true );
		} );
	}

	/* ---------- build the sticker's geometry ---------- */
	var RES = 760; // working px for the sticker's longest side
	function rebuild() {
		var hasArt = !! ( art && art.img );
		if ( ! hasArt && ! hasText() ) { built = null; face = null; updateUI(); draw(); return; }
		var box = sizeBox(), bIn = BORDERS[ S.border ];
		var nw = 0, nh = 0, a0 = null, bb = null, trimmed = null;
		if ( hasArt ) {
			nw = art.img.naturalWidth || art.pxW; nh = art.img.naturalHeight || art.pxH;
			var sc = Math.min( 1, 900 / Math.max( nw, nh ) );
			a0 = mk( nw * sc, nh * sc );
			a0.getContext( '2d' ).drawImage( art.img, 0, 0, a0.width, a0.height );
			var knocked = art.hadBg && S.removeBg;
			if ( knocked ) { knockOutBg( a0 ); }
			bb = ( art.hadBg && ! knocked ) ? { x: 0, y: 0, w: a0.width, h: a0.height } : bbox( a0 );
			trimmed = mk( bb.w, bb.h );
			trimmed.getContext( '2d' ).drawImage( a0, -bb.x, -bb.y );
		}
		var artPxLong = hasArt ? Math.max( nw * bb.w / a0.width, nh * bb.h / a0.height ) : 0;
		// Text joins the art here, so everything below (fit, border, cut) includes it.
		var withT = withText( trimmed, trimmed ? Math.max( trimmed.width, trimmed.height ) : 600 ), artFrac = { w: 1, h: 1 }, bridge = null;
		if ( withT ) {
			if ( withT.artBox ) { artFrac = { w: withT.artBox.w / withT.canvas.width, h: withT.artBox.h / withT.canvas.height }; }
			bridge = withT.bridge;
			trimmed = withT.canvas;
			bb = { x: 0, y: 0, w: trimmed.width, h: trimmed.height };
		}
		var ar = bb.w / bb.h, w, h, body, artRect;
		var boxLong = Math.max( box[ 0 ], box[ 1 ] ), ppi = RES / boxLong;

		if ( 'custom' === S.shape ) {
			// Fit art + border inside the size box.
			var fitW = Math.max( 0.3, box[ 0 ] - 2 * bIn ), fitH = Math.max( 0.3, box[ 1 ] - 2 * bIn );
			var artW = Math.min( fitW, fitH * ar ), artH = artW / ar;
			var aw = artW * ppi, ah = artH * ppi;
			var scaled = mk( aw, ah );
			scaled.getContext( '2d' ).drawImage( trimmed, 0, 0, aw, ah );
			var bpx = bIn * ppi, pad = Math.ceil( bpx + 6 );
			var sil0 = silhouette( scaled );
			if ( bridge ) { var k0 = aw / bb.w, sx0 = sil0.getContext( '2d' ); sx0.globalCompositeOperation = 'source-over'; sx0.fillStyle = '#000'; sx0.fillRect( bridge.x * k0, bridge.y * k0, bridge.w * k0, bridge.h * k0 ); }
			var sil = dilate( sil0, bpx, pad );
			solidify( sil, Math.max( 1.2, bpx * 0.25 ) );
			var sb = bbox( sil );
			body = mk( sb.w, sb.h );
			body.getContext( '2d' ).drawImage( sil, -sb.x, -sb.y );
			artRect = { img: scaled, x: pad - sb.x, y: pad - sb.y, w: aw, h: ah };
			w = sb.w; h = sb.h;
		} else {
			if ( 'oval' === S.shape ) {
				w = box[ 0 ] * ppi; h = ( box[ 0 ] === box[ 1 ] ? box[ 1 ] * 0.7 : box[ 1 ] ) * ppi;
			} else if ( 'circle' === S.shape ) {
				w = h = Math.min( box[ 0 ], box[ 1 ] ) * ppi;
			} else {
				w = box[ 0 ] * ppi; h = box[ 1 ] * ppi;
			}
			body = mk( w, h );
			var bx = body.getContext( '2d' );
			bx.beginPath();
			if ( 'circle' === S.shape || 'oval' === S.shape ) { bx.ellipse( w / 2, h / 2, w / 2, h / 2, 0, 0, Math.PI * 2 ); }
			else if ( bx.roundRect ) { bx.roundRect( 0, 0, w, h, 'rounded_square' === S.shape ? Math.min( w, h ) * S.radius / 100 : 0 ); }
			else { bx.rect( 0, 0, w, h ); }
			bx.fillStyle = '#000';
			bx.fill();
			var inset = Math.max( bIn, 1 / 16 ) * ppi, availW = w - inset * 2, availH = h - inset * 2, f;
			if ( 'circle' === S.shape || 'oval' === S.shape ) {
				// Scale so the art's farthest opaque pixel touches the inner ellipse.
				var rx = availW / 2, ry = availH / 2, td = trimmed.getContext( '2d' ).getImageData( 0, 0, bb.w, bb.h ).data, mr = 0;
				for ( var py = 0; py < bb.h; py += 2 ) {
					for ( var px = 0; px < bb.w; px += 2 ) {
						if ( td[ ( py * bb.w + px ) * 4 + 3 ] > 40 ) { var e = Math.pow( ( px - bb.w / 2 ) / rx, 2 ) + Math.pow( ( py - bb.h / 2 ) / ry, 2 ); if ( e > mr ) { mr = e; } }
					}
				}
				f = mr ? 1 / Math.sqrt( mr ) : Math.min( availW / bb.w, availH / bb.h );
			} else {
				f = Math.min( availW / bb.w, availH / bb.h );
			}
			var aw2 = bb.w * f, ah2 = bb.h * f, sc2 = mk( aw2, ah2 );
			sc2.getContext( '2d' ).drawImage( trimmed, 0, 0, aw2, ah2 );
			artRect = { img: sc2, x: ( w - aw2 ) / 2, y: ( h - ah2 ) / 2, w: aw2, h: ah2 };
		}

		// The cut line: a thin ring just outside the sticker body.
		var ring = mk( w + 8, h + 8 ), rx2 = ring.getContext( '2d' );
		for ( var t = 0; t < 16; t++ ) { var an = t / 16 * Math.PI * 2; rx2.drawImage( body, 4 + Math.cos( an ) * 1.6, 4 + Math.sin( an ) * 1.6 ); }
		rx2.globalCompositeOperation = 'source-in';
		rx2.fillStyle = '#EC008C';
		rx2.fillRect( 0, 0, ring.width, ring.height );
		rx2.globalCompositeOperation = 'destination-out';
		rx2.drawImage( body, 4, 4 );

		built = {
			w: w, h: h, ppi: ppi, body: body, art: artRect, ring: ring,
			shape: S.shape, radiusPct: S.radius,
			inW: w / ppi, inH: h / ppi,
			artPxLong: artPxLong,
			artInLong: Math.max( artRect.w * artFrac.w, artRect.h * artFrac.h ) / ppi
		};
		face = null;
		updateUI();
		draw();
	}

	/* ---------- print file with cut line ---------- */
	/*
	 * For the shop's "Print PDF" download (class-cut-pdf.php): the sticker
	 * at print resolution with 1/16" bleed, and the cut path, in inches
	 * from the page's top-left corner. Rectangles, rounded corners,
	 * circles and ovals are their exact shapes; a contour (custom) cut is
	 * traced from the sticker's own outline, the same one the preview's
	 * cut line follows. Saved as the sticker design's 'cut'.
	 */
	var PRINT_PPI = 300, BLEED_IN = 1 / 16, KISS_MARGIN_IN = 0.18, PRINT_MAX_PX = 24e6;

	function printPpi( pageW, pageH ) { return Math.min( PRINT_PPI, Math.sqrt( PRINT_MAX_PX / Math.max( 0.01, pageW * pageH ) ) ); }

	function shapePath( x, b, W, H ) {
		x.beginPath();
		if ( 'circle' === b.shape || 'oval' === b.shape ) { x.ellipse( W / 2, H / 2, W / 2, H / 2, 0, 0, Math.PI * 2 ); }
		else if ( x.roundRect ) { x.roundRect( 0, 0, W, H, 'rounded_square' === b.shape ? Math.min( W, H ) * b.radiusPct / 100 : 0 ); }
		else { x.rect( 0, 0, W, H ); }
	}

	/** The sticker face (white body + art) at `ppi`, transparent outside the cut. */
	function printFace( b, hi, ppi ) {
		var W = Math.max( 1, Math.round( b.inW * ppi ) ), H = Math.max( 1, Math.round( b.inH * ppi ) ), kx = W / b.w, ky = H / b.h;
		var m = mk( W, H ), mx = m.getContext( '2d' );
		if ( 'custom' === b.shape ) { mx.imageSmoothingQuality = 'high'; mx.drawImage( b.body, 0, 0, W, H ); }
		else { shapePath( mx, b, W, H ); mx.fillStyle = '#000'; mx.fill(); }
		var c = mk( W, H ), x = c.getContext( '2d' );
		x.drawImage( m, 0, 0 );
		x.globalCompositeOperation = 'source-in';
		x.fillStyle = '#fff';
		x.fillRect( 0, 0, W, H );
		x.globalCompositeOperation = 'source-over';
		x.imageSmoothingQuality = 'high';
		x.drawImage( hi || b.art.img, b.art.x * kx, b.art.y * ky, b.art.w * kx, b.art.h * ky );
		x.globalCompositeOperation = 'destination-in';
		x.drawImage( m, 0, 0 );
		return c;
	}

	/**
	 * Draws the face with its edge colors grown outward by the bleed: in
	 * doubling steps, each filling only what's still empty from the band
	 * already grown (same as class-cut-pdf.php does for food labels).
	 */
	function drawWithBleed( x, f, X, Y, bpx ) {
		var b = Math.max( 1, Math.round( bpx ) ), c = mk( f.width + 2 * b, f.height + 2 * b ), cx = c.getContext( '2d' ), t = mk( c.width, c.height ), tx = t.getContext( '2d' );
		cx.drawImage( f, b, b );
		for ( var grown = 0; grown < b; ) {
			var step = Math.max( 1, Math.min( grown || 1, b - grown ) );
			tx.clearRect( 0, 0, t.width, t.height );
			tx.drawImage( c, 0, 0 );
			cx.globalCompositeOperation = 'destination-over';
			[ [ 1, 0 ], [ -1, 0 ], [ 0, 1 ], [ 0, -1 ], [ 1, 1 ], [ 1, -1 ], [ -1, 1 ], [ -1, -1 ] ].forEach( function ( d ) { cx.drawImage( t, d[ 0 ] * step, d[ 1 ] * step ); } );
			cx.globalCompositeOperation = 'source-over';
			grown += step;
		}
		x.drawImage( c, X - b, Y - b );
	}

	/**
	 * Outlines of a mask's opaque area (marching squares, alpha 128),
	 * in the mask's px. Holes were filled by solidify(), so these are
	 * the outer edges only, one loop per separate piece.
	 */
	function traceMask( c ) {
		var W = c.width, H = c.height, d = c.getContext( '2d' ).getImageData( 0, 0, W, H ).data;
		var GW = W + 2, GH = H + 2, v = new Uint8Array( GW * GH ), ISO = 128, gx, gy;
		for ( gy = 0; gy < H; gy++ ) { for ( gx = 0; gx < W; gx++ ) { v[ ( gy + 1 ) * GW + gx + 1 ] = d[ ( gy * W + gx ) * 4 + 3 ]; } }
		// The mask is hard-edged (solidify()), so soften it a little ([1 2 1] each way, twice):
		// the edge then falls between pixels and the cut runs smooth instead of in 1 px steps.
		var tmp = new Uint8Array( GW * GH );
		for ( var pass = 0; pass < 4; pass++ ) {
			var step = pass % 2 ? GW : 1, from = pass % 2 ? tmp : v, to = pass % 2 ? v : tmp;
			for ( var q0 = step; q0 < GW * GH - step; q0++ ) { to[ q0 ] = ( from[ q0 - step ] + 2 * from[ q0 ] + from[ q0 + step ] + 2 ) >> 2; }
		}
		var n1 = new Int32Array( GW * GH * 2 ).fill( -1 ), n2 = new Int32Array( GW * GH * 2 ).fill( -1 );
		function link( a, b ) { if ( n1[ a ] < 0 ) { n1[ a ] = b; } else { n2[ a ] = b; } if ( n1[ b ] < 0 ) { n1[ b ] = a; } else { n2[ b ] = a; } }
		for ( gy = 0; gy < GH - 1; gy++ ) {
			for ( gx = 0; gx < GW - 1; gx++ ) {
				var i = gy * GW + gx;
				var k = ( v[ i ] >= ISO ? 8 : 0 ) | ( v[ i + 1 ] >= ISO ? 4 : 0 ) | ( v[ i + GW + 1 ] >= ISO ? 2 : 0 ) | ( v[ i + GW ] >= ISO ? 1 : 0 );
				if ( ! k || 15 === k ) { continue; }
				var T = i * 2, B = ( i + GW ) * 2, L = i * 2 + 1, Rr = ( i + 1 ) * 2 + 1;
				switch ( k ) {
					case 1: case 14: link( L, B ); break;
					case 2: case 13: link( B, Rr ); break;
					case 3: case 12: link( L, Rr ); break;
					case 4: case 11: link( T, Rr ); break;
					case 6: case 9: link( T, B ); break;
					case 7: case 8: link( L, T ); break;
					case 5: link( T, Rr ); link( L, B ); break;
					case 10: link( L, T ); link( B, Rr ); break;
				}
			}
		}
		function pt( id ) {
			var cell = id >> 1, x0 = cell % GW, y0 = ( cell / GW ) | 0, a = v[ cell ], b2, t;
			if ( id & 1 ) { b2 = v[ cell + GW ]; t = a === b2 ? 0.5 : ( ISO - a ) / ( b2 - a ); return [ x0 - 0.5, y0 - 0.5 + t ]; }
			b2 = v[ cell + 1 ]; t = a === b2 ? 0.5 : ( ISO - a ) / ( b2 - a ); return [ x0 - 0.5 + t, y0 - 0.5 ];
		}
		var seen = new Uint8Array( GW * GH * 2 ), loops = [];
		for ( var s0 = 0; s0 < n1.length; s0++ ) {
			if ( n1[ s0 ] < 0 || seen[ s0 ] ) { continue; }
			var loop = [], prev = -1, cur = s0;
			while ( cur >= 0 && ! seen[ cur ] ) {
				seen[ cur ] = 1;
				loop.push( pt( cur ) );
				var nx = n1[ cur ] !== prev ? n1[ cur ] : n2[ cur ];
				prev = cur;
				cur = nx;
			}
			var area = 0;
			for ( var q = 0; q < loop.length; q++ ) { var p0 = loop[ q ], p1 = loop[ ( q + 1 ) % loop.length ]; area += p0[ 0 ] * p1[ 1 ] - p1[ 0 ] * p0[ 1 ]; }
			if ( loop.length > 3 && Math.abs( area ) / 2 > 6 ) { loops.push( simplify( loop, 0.25 ) ); }
		}
		return loops;
	}
	/** Douglas–Peucker on a closed loop. */
	function simplify( pts, eps ) {
		if ( pts.length < 8 ) { return pts; }
		var far = 0, fd = -1;
		pts.forEach( function ( p, i ) { var dd = Math.pow( p[ 0 ] - pts[ 0 ][ 0 ], 2 ) + Math.pow( p[ 1 ] - pts[ 0 ][ 1 ], 2 ); if ( dd > fd ) { fd = dd; far = i; } } );
		function dp( a, b, out ) {
			var A = pts[ a ], Bp = pts[ b ], dx = Bp[ 0 ] - A[ 0 ], dy = Bp[ 1 ] - A[ 1 ], len = Math.sqrt( dx * dx + dy * dy ) || 1e-9, md = 0, mi = -1;
			for ( var i = a + 1; i < b; i++ ) { var dist = Math.abs( dy * ( pts[ i ][ 0 ] - A[ 0 ] ) - dx * ( pts[ i ][ 1 ] - A[ 1 ] ) ) / len; if ( dist > md ) { md = dist; mi = i; } }
			if ( md > eps ) { dp( a, mi, out ); dp( mi, b, out ); } else { out.push( Bp ); }
		}
		var out = [ pts[ 0 ] ], closed = pts.concat( [ pts[ 0 ] ] );
		var keep = pts; pts = closed;
		dp( 0, far, out ); dp( far, closed.length - 1, out );
		pts = keep;
		out.pop();
		return out;
	}
	/** The cut as path text (inches, 3 decimals), with the sticker's corner at (ox, oy). */
	function cutPathText( b, ox, oy ) {
		var n = function ( v ) { return ( Math.round( v * 1000 ) / 1000 ).toString(); };
		var W = b.inW, H = b.inH, K = 0.5522847498;
		if ( 'custom' === b.shape ) {
			var s = 1 / b.ppi, loops = b.cutLoops || ( b.cutLoops = traceMask( b.body ) );
			return loops.map( function ( loop ) {
				return 'M ' + loop.map( function ( p ) { return n( ox + p[ 0 ] * s ) + ' ' + n( oy + p[ 1 ] * s ); } ).join( ' L ' ) + ' Z';
			} ).join( ' ' );
		}
		if ( 'circle' === b.shape || 'oval' === b.shape ) {
			var cx = ox + W / 2, cy = oy + H / 2, rx = W / 2, ry = H / 2, kx = rx * K, ky = ry * K;
			return [ 'M', n( cx + rx ), n( cy ),
				'C', n( cx + rx ), n( cy + ky ), n( cx + kx ), n( cy + ry ), n( cx ), n( cy + ry ),
				'C', n( cx - kx ), n( cy + ry ), n( cx - rx ), n( cy + ky ), n( cx - rx ), n( cy ),
				'C', n( cx - rx ), n( cy - ky ), n( cx - kx ), n( cy - ry ), n( cx ), n( cy - ry ),
				'C', n( cx + kx ), n( cy - ry ), n( cx + rx ), n( cy - ky ), n( cx + rx ), n( cy ), 'Z' ].join( ' ' );
		}
		var r = 'rounded_square' === b.shape ? Math.min( W, H ) * b.radiusPct / 100 : 0, o = r * ( 1 - K ), Rx = ox + W, By = oy + H;
		if ( r <= 0 ) { return [ 'M', n( ox ), n( oy ), 'L', n( Rx ), n( oy ), 'L', n( Rx ), n( By ), 'L', n( ox ), n( By ), 'Z' ].join( ' ' ); }
		return [ 'M', n( ox + r ), n( oy ), 'L', n( Rx - r ), n( oy ),
			'C', n( Rx - o ), n( oy ), n( Rx ), n( oy + o ), n( Rx ), n( oy + r ), 'L', n( Rx ), n( By - r ),
			'C', n( Rx ), n( By - o ), n( Rx - o ), n( By ), n( Rx - r ), n( By ), 'L', n( ox + r ), n( By ),
			'C', n( ox + o ), n( By ), n( ox ), n( By - o ), n( ox ), n( By - r ), 'L', n( ox ), n( oy + r ),
			'C', n( ox ), n( oy + o ), n( ox + o ), n( oy ), n( ox + r ), n( oy ), 'Z' ].join( ' ' );
	}
	/** One sticker's print page: die-cut gets the bleed around it, kiss-cut its backing margin. */
	function cutPage( b, hi, kiss ) {
		var m = kiss ? KISS_MARGIN_IN : BLEED_IN, pw = b.inW + 2 * m, ph = b.inH + 2 * m, ppi = printPpi( pw, ph );
		var c = mk( pw * ppi, ph * ppi ), x = c.getContext( '2d' );
		x.fillStyle = '#fff';
		x.fillRect( 0, 0, c.width, c.height );
		drawWithBleed( x, printFace( b, hi, ppi ), m * ppi, m * ppi, BLEED_IN * ppi );
		return { canvas: c, meta: { page_w: pw, page_h: ph, trim: [ m, m, b.inW, b.inH ], paths: cutPathText( b, m, m ) } };
	}
	/** The whole sheet: every sticker with its bleed, and every sticker's cut. */
	function cutSheet( places, sz ) {
		var ppi = printPpi( sz.width_in, sz.height_in ), c = mk( sz.width_in * ppi, sz.height_in * ppi ), x = c.getContext( '2d' ), paths = [];
		x.fillStyle = '#fff';
		x.fillRect( 0, 0, c.width, c.height );
		places.forEach( function ( p ) {
			var e = p.e;
			if ( ! e.printFace || e.printPpi !== ppi ) { e.printFace = printFace( e.b, e.hi, ppi ); e.printPpi = ppi; }
			drawWithBleed( x, e.printFace, p.x * ppi, p.y * ppi, BLEED_IN * ppi );
			paths.push( cutPathText( e.b, p.x, p.y ) );
		} );
		return { canvas: c, meta: { page_w: sz.width_in, page_h: sz.height_in, trim: [ 0, 0, sz.width_in, sz.height_in ], paths: paths.join( ' ' ) } };
	}
	/** Uploads a cut page; resolves to the design's 'cut' value, or null if anything fails (never blocks the order). */
	function uploadCut( page ) {
		return new Promise( function ( resolve ) {
			if ( ! page || ! page.canvas.toBlob ) { resolve( null ); return; }
			page.canvas.toBlob( resolve, 'image/jpeg', 0.92 );
		} ).then( function ( blob ) {
			return blob ? postUpload( blob, 'sticker-print-cut.jpg' ) : 0;
		} ).then( function ( id ) {
			return id ? Object.assign( { file_id: id }, page.meta ) : null;
		} ).catch( function () { return null; } );
	}
	function safely( fn ) { try { return fn(); } catch ( e ) { return null; } }

	/* ---------- materials ---------- */
	function composeFace() { face = composeFaceFor( built ); }
	function composeFaceFor( b ) {
		var c = mk( b.w, b.h ), x = c.getContext( '2d' ), fin = finish();
		x.drawImage( b.body, 0, 0 );
		x.globalCompositeOperation = 'source-in';
		x.fillStyle = 'clear' === fin ? 'rgba(255,255,255,0.22)' : ( 'matte' === fin ? '#fbfaf8' : '#ffffff' );
		x.fillRect( 0, 0, b.w, b.h );
		x.globalCompositeOperation = 'source-over';
		x.save();
		if ( 'clear' === fin && ! S.underlay ) { x.globalCompositeOperation = 'multiply'; }
		if ( 'matte' === fin ) { x.filter = 'saturate(0.92) contrast(0.96)'; }
		x.drawImage( b.art.img, b.art.x, b.art.y, b.art.w, b.art.h );
		x.restore();
		x.globalCompositeOperation = 'destination-in';
		x.drawImage( b.body, 0, 0 );
		return c;
	}
	function materialLayer( tilt, b ) {
		b = b || built;
		var fin = finish();
		if ( 'holographic' !== fin && 'prism' !== fin && 'metallic' !== fin ) { return null; }
		var W = b.w, H = b.h, c = mk( W, H ), x = c.getContext( '2d' ), g;
		if ( 'holographic' === fin ) {
			var off = ( tilt - 0.5 ) * W * 1.6;
			g = x.createLinearGradient( -W + off, 0, W * 2 + off, H * 0.6 );
			var cols = [ '#9fdcff', '#ffb3e4', '#fff0a6', '#b0ffd7', '#c8bcff', '#ffb3e4', '#fff0a6', '#9fdcff', '#ffb3e4', '#b0ffd7' ];
			cols.forEach( function ( col, i ) { g.addColorStop( i / ( cols.length - 1 ), col ); } );
			x.fillStyle = g;
			x.fillRect( 0, 0, W, H );
			x.globalCompositeOperation = 'multiply';
			var g2 = x.createLinearGradient( 0, 0, W, H );
			g2.addColorStop( 0, '#d6dadf' ); g2.addColorStop( 0.35, '#fafafa' ); g2.addColorStop( 0.6, '#dde0e3' ); g2.addColorStop( 1, '#f4f5f6' );
			x.fillStyle = g2;
			x.fillRect( 0, 0, W, H );
		} else if ( 'prism' === fin ) {
			// A faint veil of shards, so the art and its colors stay clear.
			x.fillStyle = '#fff';
			x.fillRect( 0, 0, W, H );
			if ( prismImg.complete && prismImg.naturalWidth ) {
				x.globalAlpha = 0.13;
				x.filter = 'hue-rotate(' + Math.round( tilt * 300 ) + 'deg) saturate(1.1) brightness(1.3)';
				var tile = W * 0.32, pat = mk( tile, tile );
				pat.getContext( '2d' ).drawImage( prismImg, 0, 0, tile, tile );
				x.fillStyle = x.createPattern( pat, 'repeat' );
				x.fillRect( 0, 0, W, H );
				x.filter = 'none';
				x.globalAlpha = 1;
			}
		} else {
			g = x.createLinearGradient( 0, 0, W, H * 0.5 );
			g.addColorStop( 0, '#c3c7cd' ); g.addColorStop( 0.35, '#f2f3f5' ); g.addColorStop( 0.55, '#a9aeb5' ); g.addColorStop( 0.75, '#eceef0' ); g.addColorStop( 1, '#b4b9bf' );
			x.fillStyle = g;
			x.fillRect( 0, 0, W, H );
		}
		x.globalCompositeOperation = 'destination-in';
		x.drawImage( b.body, 0, 0 );
		return c;
	}
	function sheenLayer( tilt, b ) {
		b = b || built;
		var fin = finish();
		if ( 'matte' === fin ) { return null; }
		var W = b.w, H = b.h, c = mk( W, H ), x = c.getContext( '2d' ), cx = ( 1.2 - tilt * 1.4 ) * W;
		var g = x.createLinearGradient( cx - W * 0.35, 0, cx + W * 0.35, H * 0.55 );
		g.addColorStop( 0, 'rgba(255,255,255,0)' );
		g.addColorStop( 0.45, 'rgba(255,255,255,' + ( 'clear' === fin ? 0.35 : 0.28 ) + ')' );
		g.addColorStop( 0.55, 'rgba(255,255,255,.06)' );
		g.addColorStop( 1, 'rgba(255,255,255,0)' );
		x.fillStyle = g;
		x.fillRect( 0, 0, W, H );
		x.globalCompositeOperation = 'destination-in';
		x.drawImage( b.body, 0, 0 );
		return c;
	}

	/* ---------- drawing ---------- */
	function drawSticker( x, X, Y, s, opts ) {
		var b = opts.b || built, fc = opts.face || face, W = b.w * s, H = b.h * s, fin = finish();
		x.save();
		x.shadowColor = 'rgba(0,0,0,' + ( opts.shadow || 0.22 ) + ')';
		x.shadowBlur = 28 * s;
		x.shadowOffsetY = 10 * s;
		x.drawImage( b.body, X, Y, W, H );
		x.restore();
		if ( 'clear' === fin ) {
			x.save(); x.globalCompositeOperation = 'destination-out'; x.drawImage( b.body, X, Y, W, H ); x.restore();
			if ( opts.under ) { opts.under(); }
		}
		x.drawImage( fc, X, Y, W, H );
		var ml = materialLayer( S.tilt, b );
		if ( ml ) { x.save(); x.globalCompositeOperation = 'multiply'; x.drawImage( ml, X, Y, W, H ); x.restore(); }
		var sh = opts.noSheen ? null : sheenLayer( S.tilt, b );
		if ( sh ) { x.save(); x.globalCompositeOperation = 'screen'; x.drawImage( sh, X, Y, W, H ); x.restore(); }
		if ( 'clear' === fin ) { x.save(); x.globalAlpha = 0.55; x.filter = 'grayscale(1) brightness(1.6)'; x.drawImage( b.ring, X - 4 * s, Y - 4 * s, b.ring.width * s, b.ring.height * s ); x.restore(); }
		if ( opts.cut ) { x.drawImage( b.ring, X - 4 * s, Y - 4 * s, b.ring.width * s, b.ring.height * s ); }
	}
	function dimLabel( x, text, X, Y, dark ) {
		x.font = '500 ' + Math.round( 12 * dpr() ) + 'px "IBM Plex Mono", monospace';
		x.textAlign = 'center';
		x.textBaseline = 'middle';
		var tw = x.measureText( text ).width + 12 * dpr(), th = 20 * dpr();
		x.fillStyle = dark ? 'rgba(20,20,20,.85)' : 'rgba(255,255,255,.95)';
		rr( x, X - tw / 2, Y - th / 2, tw, th, th / 2 );
		x.fill();
		x.fillStyle = dark ? '#fff' : '#3A3A3C';
		x.fillText( text, X, Y );
	}
	/* ---------- mixed-design sticker sheets (designer idea C) ---------- */
	/*
	 * "Sticker sheet" holds several designs. The design being edited is
	 * the last row; "+ Add another design" keeps it on the sheet and
	 * clears the editor for the next upload. Designs are packed in rows
	 * (tallest first) and, until the customer changes a count, each
	 * count goes up in turn until the sheet is full. Priced per sheet
	 * (YeffoPrint_Sticker_Pricing::calculate_sheet()).
	 */
	var SHEET_PRESETS = [ 1, 5, 10, 25, 50, 100 ];
	var sheetDesigns = []; // saved: { b, face, faceKey, count, name, thumb, meta, files, hi (full-size art for the print file) }
	function isSheet() { return 'sheet' === S.type; }
	function sheetSizes() { return ( OPT.pricing && OPT.pricing.sheet_sizes ) || []; }
	function sheetSize() {
		var list = sheetSizes();
		return list.filter( function ( z ) { return z.key === S.sheet.key; } )[ 0 ] || list[ 0 ] || { key: '', width_in: 5.5, height_in: 8.5, price: 0 };
	}
	function faceKey() { return finish() + ( S.underlay ? '1' : '0' ); }
	function designName( n ) {
		if ( art && art.name ) { return String( art.name ).replace( /\.[a-z0-9]+$/i, '' ).slice( 0, 40 ); }
		if ( hasText() ) { return '“' + textLines()[ 0 ].slice( 0, 30 ) + '”'; }
		return 'Design ' + n;
	}
	/** Every design on the sheet: the saved ones, then the one being edited. */
	function sheetEntries() {
		var key = faceKey();
		var list = sheetDesigns.map( function ( d ) {
			if ( d.faceKey !== key ) { d.face = composeFaceFor( d.b ); d.faceKey = key; }
			return d;
		} );
		if ( built && ! customSizeProblem() ) {
			if ( ! face ) { composeFace(); }
			list = list.concat( [ { b: built, face: face, count: S.sheet.curCount, name: designName( sheetDesigns.length + 1 ), current: true } ] );
		}
		return list;
	}
	/** Rows, tallest designs first. Returns where each sticker goes (inches from the sheet's corner). */
	function packSheet( entries, sz ) {
		var M = P( 'sheet_margin_in', 0.25 ), G = P( 'sheet_gap_in', 0.15 ), W = sz.width_in, H = sz.height_in;
		var order = entries.map( function ( e, i ) { return { e: e, i: i }; } ).sort( function ( a, b ) { return ( b.e.b.inH - a.e.b.inH ) || ( a.i - b.i ); } );
		var x = M, y = M, rowH = 0, places = [], over = 0, used = 0, tooBig = false;
		order.forEach( function ( o ) {
			var w = o.e.b.inW, h = o.e.b.inH;
			if ( w > W - 2 * M + 1e-6 || h > H - 2 * M + 1e-6 ) { tooBig = true; over += o.e.count; return; }
			for ( var k = 0; k < o.e.count; k++ ) {
				if ( x > M && x + w > W - M + 1e-6 ) { x = M; y += rowH + G; rowH = 0; }
				if ( y + h > H - M + 1e-6 ) { over++; continue; }
				places.push( { e: o.e, x: x, y: y } );
				used += w * h;
				x += w + G;
				rowH = Math.max( rowH, h );
			}
		} );
		// Center the stickers on the sheet (the shop perf cuts the sheet edge at this size).
		if ( places.length ) {
			var x1 = 0, y1 = 0;
			places.forEach( function ( p ) { x1 = Math.max( x1, p.x + p.e.b.inW ); y1 = Math.max( y1, p.y + p.e.b.inH ); } );
			var sx = ( W - ( x1 - M ) ) / 2 - M, sy = ( H - ( y1 - M ) ) / 2 - M;
			places.forEach( function ( p ) { p.x += sx; p.y += sy; } );
		}
		return { places: places, over: over, tooBig: tooBig, ok: ! over && ! tooBig, free: Math.max( 0, 1 - used / ( W * H ) ) };
	}
	/** Raise each design's count in turn until nothing else fits. */
	function fillSheet( entries, sz ) {
		entries.forEach( function ( e ) { e.count = 1; } );
		if ( ! packSheet( entries, sz ).ok ) { return; }
		for ( var guard = 0, grew = true; grew && guard < 600; guard++ ) {
			grew = false;
			entries.forEach( function ( e ) {
				e.count++;
				if ( packSheet( entries, sz ).ok ) { grew = true; } else { e.count--; }
			} );
		}
	}
	/** Keeps the counts in step (auto-fill) and writes the edited design's count back. */
	function syncSheet() {
		var E = sheetEntries(), sz = sheetSize();
		E.forEach( function ( e ) { if ( ! e.count ) { e.count = 1; } } );
		if ( S.sheet.auto && E.length ) { fillSheet( E, sz ); }
		E.forEach( function ( e ) { if ( e.current ) { S.sheet.curCount = e.count; } } );
		return { E: E, L: packSheet( E, sz ), sz: sz };
	}
	function perSheet() { return sheetEntries().reduce( function ( n, e ) { return n + ( e.count || 0 ); }, 0 ); }
	function sheetUnit( q ) {
		var base = sheetSize().price || 0, m = material(), p = OPT.pricing || {};
		var adj = ( m ? m.price_adjustment || 0 : 0 ) + ( ( p.type_adjustments || {} ).sheet || 0 );
		var tier = null, n = q * Math.max( 1, perSheet() );
		( p.tiers || [] ).forEach( function ( t ) { if ( n >= t.threshold ) { tier = t; } } );
		var disc = tier && 'percent' === tier.type ? base * tier.value / 100 : 0;
		var before = Math.max( 0, base + adj ), after = Math.max( 0, Math.max( 0, base - disc ) + adj );
		return { before: before, unit: after, tier: disc ? tier : null, pct: before ? Math.round( ( 1 - after / before ) * 100 ) : 0 };
	}
	function thumbOf( b, f ) {
		var c = mk( 88, 88 ), x = c.getContext( '2d' ), k = Math.min( 80 / b.w, 80 / b.h );
		x.drawImage( b.body, ( 88 - b.w * k ) / 2, ( 88 - b.h * k ) / 2, b.w * k, b.h * k );
		x.globalCompositeOperation = 'source-in'; x.fillStyle = '#d6d2ca'; x.fillRect( 0, 0, 88, 88 ); x.globalCompositeOperation = 'source-over';
		x.drawImage( f, ( 88 - b.w * k ) / 2 + 1, ( 88 - b.h * k ) / 2 + 1, b.w * k - 2, b.h * k - 2 );
		return c.toDataURL( 'image/png' );
	}
	/** The edited design's files: its print art (with text), the upload, the original if enhanced, and a preview. */
	function designFiles() {
		var a = art, b = built, f = face || composeFaceFor( built );
		var printP = printBlob(), prevP = previewBlobFor( b, f, false );
		return Promise.all( [
			a ? waitForUploadOf( a ) : Promise.resolve( 0 ),
			printP.then( function ( blob ) { return blob ? postUpload( blob, 'sticker-print-art.png' ) : 0; } ),
			prevP.then( function ( blob ) { return blob ? postUpload( blob, 'sticker-design-preview.png' ).catch( function () { return 0; } ) : 0; } )
		] ).then( function ( r ) {
			return { uploads: [ r[ 1 ], r[ 0 ], a && a.enhanced && a.original ? a.original.uploadId : 0 ].filter( Boolean ), preview_id: r[ 2 ] || 0 };
		} );
	}
	function designMeta( b ) {
		return {
			width_in: Math.round( b.inW * 100 ) / 100, height_in: Math.round( b.inH * 100 ) / 100,
			shape: S.shape, border_in: BORDERS[ S.border ],
			text: hasText() ? textLines().join( ' / ' ) : ''
		};
	}
	function addSheetDesign() {
		if ( ! built ) { return; }
		if ( customSizeProblem() ) { return; }
		if ( sheetDesigns.length + 1 >= P( 'sheet_max_designs', 12 ) ) { showNote( 'That\'s the most designs one sheet can hold.', true ); return; }
		if ( ! face ) { composeFace(); }
		var d = { b: built, face: face, faceKey: faceKey(), count: S.sheet.curCount || 1, name: designName( sheetDesigns.length + 1 ), meta: designMeta( built ), hi: safely( function () { return hiResArt( art ); } ) };
		d.thumb = thumbOf( d.b, d.face );
		d.files = designFiles();
		d.files.catch( function () {} );
		sheetDesigns.push( d );
		// Clear the editor for the next design.
		art = null; built = null; face = null;
		S.text.lines = '';
		var ti = document.getElementById( 'yp-sd-text' );
		if ( ti ) { ti.value = ''; }
		openTextPanel( false );
		$( '[data-sd-thumb]' ).hidden = true;
		$( '[data-sd-file-name]' ).textContent = 'Upload your next design';
		$( '[data-sd-file-sub]' ).textContent = 'Design ' + ( sheetDesigns.length + 1 ) + ' for this sheet';
		$( '[data-sd-file-btn]' ).textContent = 'Choose file';
		S.sheet.curCount = 0;
		rebuild();
		var drop = $( '[data-sd-drop]' );
		if ( drop && drop.scrollIntoView ) { drop.scrollIntoView( { block: 'center', behavior: 'smooth' } ); }
	}
	function renderSheetPanel() {
		var el = $( '[data-sd-sheet]' );
		if ( ! el ) { return; }
		el.hidden = ! isSheet();
		if ( ! isSheet() ) { return; }
		var st = syncSheet(), E = st.E, L = st.L, sz = st.sz;
		$( '[data-sd-sheet-sizes]' ).innerHTML = sheetSizes().map( function ( z ) {
			return '<button type="button" class="yp-sd__chip" data-sd-sheet-size="' + esc( z.key ) + '" aria-pressed="' + ( z.key === sz.key ) + '"><span class="yp-sd__chip-t">' + fmtIn( z.width_in ) + ' × ' + fmtIn( z.height_in ) + '</span><span class="yp-sd__chip-s">' + money( z.price ) + ' / sheet</span></button>';
		} ).join( '' );
		$( '[data-sd-sheet-count]' ).textContent = E.length ? perSheet() + ' stickers per sheet' : '';
		var rows = E.map( function ( e, i ) {
			var canAdd = ( function () { e.count++; var ok = packSheet( E, sz ).ok; e.count--; return ok; } )();
			var thumb = e.current ? thumbOf( e.b, e.face ) : e.thumb;
			return '<div class="yp-sd__srow' + ( e.current ? ' is-current' : '' ) + '">' +
				'<img class="yp-sd__sthumb" src="' + thumb + '" alt="" />' +
				'<span class="yp-sd__sname"><b>' + esc( e.name ) + '</b><small>' + fmtIn( e.b.inW ) + ' × ' + fmtIn( e.b.inH ) + ( e.current ? ' · editing now' : '' ) + '</small></span>' +
				'<span class="yp-sd__step-n" role="group" aria-label="Copies of ' + esc( e.name ) + ' per sheet">' +
					'<button type="button" data-sd-sheet-dec="' + i + '" aria-label="One fewer"' + ( e.count <= 1 ? ' disabled' : '' ) + '>−</button>' +
					'<output>' + e.count + '</output>' +
					'<button type="button" data-sd-sheet-inc="' + i + '" aria-label="One more"' + ( canAdd ? '' : ' disabled' ) + '>+</button>' +
				'</span>' +
				( e.current ? '<span class="yp-sd__sx"></span>' : '<button type="button" class="yp-sd__sx" data-sd-sheet-del="' + i + '" aria-label="Remove ' + esc( e.name ) + '">×</button>' ) +
			'</div>';
		} ).join( '' );
		$( '[data-sd-sheet-list]' ).innerHTML = rows || '<p class="yp-sd__hint-text">Upload your first design above. Then add as many as you like to the same sheet.</p>';
		$( '[data-sd-sheet-add]' ).disabled = ! built || !! customSizeProblem();
		$( '[data-sd-sheet-fill]' ).hidden = ! E.length || S.sheet.auto;
		var fit = $( '[data-sd-sheet-fit]' );
		if ( ! E.length ) { fit.textContent = ''; fit.className = 'yp-sd__fit'; }
		else if ( L.tooBig ) { fit.textContent = 'A design is bigger than this sheet. Pick a smaller size or a bigger sheet.'; fit.className = 'yp-sd__fit is-bad'; }
		else if ( L.over ) { fit.textContent = L.over + ' won’t fit. Take some off or pick a bigger sheet.'; fit.className = 'yp-sd__fit is-bad'; }
		else {
			var room = E.some( function ( e ) { e.count++; var ok = packSheet( E, sz ).ok; e.count--; return ok; } );
			fit.textContent = room ? 'All fit · room for more' : 'All fit · the sheet is full';
			fit.className = 'yp-sd__fit';
		}
		// The row list's own entries are the counts' home: write them back.
		E.forEach( function ( e ) { if ( e.current ) { S.sheet.curCount = e.count; } } );
	}
	function bindSheet() {
		var el = $( '[data-sd-sheet]' );
		if ( ! el ) { return; }
		var first = sheetSizes();
		S.sheet.key = ( first.filter( function ( z ) { return '5.5x8.5' === z.key; } )[ 0 ] || first[ 0 ] || {} ).key || '';
		el.addEventListener( 'click', function ( e ) {
			var b = e.target.closest( 'button' );
			if ( ! b || b.disabled ) { return; }
			var E = sheetEntries();
			if ( b.hasAttribute( 'data-sd-sheet-size' ) ) { S.sheet.key = b.getAttribute( 'data-sd-sheet-size' ); }
			else if ( b.hasAttribute( 'data-sd-sheet-add' ) ) { addSheetDesign(); return; }
			else if ( b.hasAttribute( 'data-sd-sheet-fill' ) ) { S.sheet.auto = true; }
			else if ( b.hasAttribute( 'data-sd-sheet-inc' ) || b.hasAttribute( 'data-sd-sheet-dec' ) ) {
				var i = +( b.getAttribute( 'data-sd-sheet-inc' ) || b.getAttribute( 'data-sd-sheet-dec' ) ), ent = E[ i ];
				if ( ! ent ) { return; }
				ent.count = Math.max( 1, ent.count + ( b.hasAttribute( 'data-sd-sheet-inc' ) ? 1 : -1 ) );
				if ( ent.current ) { S.sheet.curCount = ent.count; }
				S.sheet.auto = false;
			} else if ( b.hasAttribute( 'data-sd-sheet-del' ) ) {
				var j = +b.getAttribute( 'data-sd-sheet-del' );
				sheetDesigns.splice( j, 1 );
			} else { return; }
			updateUI();
			draw();
		} );
	}
	function drawSheet( x, Wc, Hc, dark ) {
		var st = syncSheet(), L = st.L, sz = st.sz, D = dpr();
		var scale = Math.min( Wc * 0.8 / sz.width_in, Hc * 0.8 / sz.height_in ), sw = sz.width_in * scale, shh = sz.height_in * scale, sx = ( Wc - sw ) / 2, sy = ( Hc - shh ) / 2 - 8 * D;
		x.save(); x.shadowColor = 'rgba(0,0,0,.18)'; x.shadowBlur = 18 * D; x.shadowOffsetY = 6 * D; x.fillStyle = '#fbfaf7'; x.fillRect( sx, sy, sw, shh ); x.restore();
		if ( S.cutline ) {
			x.save(); x.strokeStyle = '#EC008C'; x.lineWidth = 1.2 * D; x.setLineDash( [ 5 * D, 4 * D ] ); x.strokeRect( sx + 0.5 * D, sy + 0.5 * D, sw - D, shh - D ); x.restore();
		}
		L.places.forEach( function ( p ) {
			drawSticker( x, sx + p.x * scale, sy + p.y * scale, scale / p.e.b.ppi, { b: p.e.b, face: p.e.face, shadow: 0.06, cut: S.cutline, noSheen: true } );
		} );
		var n = L.places.length;
		dimLabel( x, fmtIn( sz.width_in ) + ' × ' + fmtIn( sz.height_in ) + ' sheet · ' + n + ' sticker' + ( 1 === n ? '' : 's' ) + ( L.over ? ' · ' + L.over + ' don’t fit' : '' ), Wc / 2, sy + shh + 16 * D, dark );
	}
	/** The whole sheet as a PNG: print=true is the art at up to 300 ppi with no cut lines; false is a preview with them. */
	function sheetBlob( print ) {
		return new Promise( function ( resolve ) {
			var st = syncSheet(), sz = st.sz;
			var ppi = print ? Math.min( 300, 6000 / Math.max( sz.width_in, sz.height_in ) ) : 1100 / Math.max( sz.width_in, sz.height_in );
			var c = mk( sz.width_in * ppi, sz.height_in * ppi ), x = c.getContext( '2d' ), saved = S.tilt;
			S.tilt = 0.5;
			if ( ! print ) { x.fillStyle = '#fbfaf7'; x.fillRect( 0, 0, c.width, c.height ); x.strokeStyle = '#EC008C'; x.lineWidth = 2; x.setLineDash( [ 8, 6 ] ); x.strokeRect( 1, 1, c.width - 2, c.height - 2 ); x.setLineDash( [] ); }
			st.L.places.forEach( function ( p ) {
				var b = p.e.b, k = ppi / b.ppi, X = p.x * ppi, Y = p.y * ppi;
				if ( print ) { x.drawImage( p.e.face, X, Y, b.w * k, b.h * k ); }
				else { drawSticker( x, X, Y, k, { b: b, face: p.e.face, shadow: 0.0001, cut: true, noSheen: true } ); }
			} );
			S.tilt = saved;
			if ( c.toBlob ) { c.toBlob( resolve, 'image/png' ); } else { resolve( null ); }
		} );
	}

	function sizeCanvas() {
		var r = stage.getBoundingClientRect();
		cv.width = Math.max( 1, Math.round( r.width * dpr() ) );
		cv.height = Math.max( 1, Math.round( r.height * dpr() ) );
	}

	/* ---------- "On laptop" / "On bottle" in 3D (vial-3d.js, same as the label Vial View) ---------- */
	/*
	 * A real-looking open laptop or insulated water bottle the customer
	 * can turn by dragging, with the finished sticker (border, finish) on
	 * it at true size. Falls back to the flat drawing without WebGL.
	 */
	var OBJ_COLORS = {
		bottle: [ [ '#1f8f84', 'Teal' ], [ '#232427', 'Black' ], [ '#efeee9', 'White' ], [ '#d9c6a5', 'Sand' ], [ '#e7a8bb', 'Pink' ], [ '#2f4f8f', 'Navy' ] ],
		laptop: [ [ '#7d8087', 'Space gray' ], [ '#d5d7da', 'Silver' ], [ '#2e3440', 'Midnight' ], [ '#e3d9c6', 'Starlight' ], [ '#9fb6c9', 'Sky blue' ] ]
	};
	var OBJ_NAMES = { bottle: 'a 24 oz bottle', laptop: 'a 13″ laptop' };
	var obj3d = null, objHost = null, objFed = null, objFailed = false;
	function is3dView() { return 'bottle' === S.view || 'laptop' === S.view; }
	function obj3dOk() { return ! objFailed && !! cfg.threeUrl && !! window.YPVial3D && window.YPVial3D.supported(); }
	function obj3dOn() { return !! ( objHost && ! objHost.hidden ); }
	function objColor() { return S.objColor[ S.view ] || OBJ_COLORS[ S.view ][ 0 ][ 0 ]; }
	function showObj3d( on ) {
		var colors = $( '[data-sd-bottle-colors]' );
		if ( colors ) { colors.hidden = ! on; }
		stage.classList.toggle( 'is-3d', !! on );
		if ( ! on ) {
			if ( objHost ) { objHost.hidden = true; }
			return;
		}
		if ( ! objHost ) {
			objHost = document.createElement( 'div' );
			objHost.className = 'yp-vial3d yp-sd__bottle3d';
			objHost.innerHTML = '<span class="yp-vial3d__loading">Loading 3D preview…</span><span class="yp-vial3d__hint" aria-hidden="true">⟲ Drag to turn</span>';
			stage.appendChild( objHost );
			objFed = null;
			obj3d = window.YPVial3D.mount( objHost, { threeUrl: cfg.threeUrl, container: S.view, finish: finish(), tint: objColor() } );
			var mounted = obj3d;
			obj3d.ready.catch( function () {
				if ( mounted !== obj3d ) { return; }
				objFailed = true;
				if ( objHost && objHost.parentNode ) { objHost.parentNode.removeChild( objHost ); }
				objHost = null;
				obj3d = null;
				showObj3d( false );
				draw();
			} );
		}
		objHost.hidden = false;
		feedObj();
	}
	function feedObj() {
		if ( ! obj3d || ! built ) { return; }
		if ( ! face ) { composeFace(); }
		var view = S.view;
		if ( ! objFed || objFed.b !== built || objFed.view !== view ) {
			obj3d.setTint( objColor() );
			obj3d.setContainer( view, { w: built.inW * 25.4, h: built.inH * 25.4 } );
			renderObjColors();
		}
		if ( ! objFed || objFed.f !== face || objFed.fin !== finish() ) {
			// The finished sticker as printed: art, border and the vinyl's own look (holo, prism...).
			var tex = mk( built.w, built.h ), saved = S.tilt;
			S.tilt = 0.5;
			drawSticker( tex.getContext( '2d' ), 0, 0, 1, { shadow: 0.0001, noSheen: true } );
			S.tilt = saved;
			obj3d.setFinish( finish() );
			obj3d.setLabel( tex );
		}
		objFed = { b: built, f: face, fin: finish(), view: view };
	}
	function renderObjColors() {
		var el = $( '[data-sd-bottle-colors]' );
		if ( ! el || ! OBJ_COLORS[ S.view ] ) { return; }
		el.setAttribute( 'aria-label', 'laptop' === S.view ? 'Laptop color' : 'Bottle color' );
		el.innerHTML = OBJ_COLORS[ S.view ].map( function ( c ) {
			return '<button type="button" data-sd-bottle-color="' + c[ 0 ] + '" aria-pressed="' + ( c[ 0 ] === objColor() ) + '" aria-label="' + c[ 1 ] + '" title="' + c[ 1 ] + '" style="background:' + c[ 0 ] + '"></button>';
		} ).join( '' );
	}

	function draw() {
		var x = ctx, Wc = cv.width, Hc = cv.height;
		var want3d = is3dView() && !! built && obj3dOk();
		showObj3d( want3d );
		if ( want3d ) {
			x.setTransform( 1, 0, 0, 1, 0, 0 );
			x.clearRect( 0, 0, Wc, Hc );
			$( '[data-sd-legend-size]' ).textContent = 'Sticker: ' + fmtIn( built.inW ) + ' × ' + fmtIn( built.inH ) + ' on ' + OBJ_NAMES[ S.view ] + ', actual size';
			return;
		}
		x.setTransform( 1, 0, 0, 1, 0, 0 );
		x.clearRect( 0, 0, Wc, Hc );
		var legend = $( '[data-sd-legend-size]' );
		if ( isSheet() && 'close' === S.view && ( built || sheetDesigns.length ) ) {
			drawSheet( x, Wc, Hc, S.dark );
			legend.textContent = built ? 'This design: ' + fmtIn( built.inW ) + ' × ' + fmtIn( built.inH ) : '';
			return;
		}
		if ( DECAL && CAR_VIEWS[ S.view ] && window.YPCarScene ) {
			drawOnCar( x, Wc, Hc, legend );
			return;
		}
		if ( ! built ) { legend.textContent = ''; return; }
		if ( ! face ) { composeFace(); }
		var b = built, dark = S.dark && 'close' === S.view, D = dpr();

		if ( 'close' === S.view ) {
			var margin = 'kiss_cut' === S.type ? 0.18 : 0, totW = b.inW + 2 * margin, totH = b.inH + 2 * margin;
			var sc = Math.min( Wc * 0.66 / totW, Hc * 0.66 / totH ), s = sc / b.ppi;
			var X = ( Wc - b.w * s ) / 2, Y = ( Hc - b.h * s ) / 2 - 6 * D;
			if ( 'kiss_cut' === S.type ) {
				var kx = X - margin * sc, ky = Y - margin * sc, kw = totW * sc, kh = totH * sc;
				x.save(); x.shadowColor = 'rgba(0,0,0,.2)'; x.shadowBlur = 18 * D; x.shadowOffsetY = 6 * D; x.fillStyle = '#f4f2ed'; rr( x, kx, ky, kw, kh, 0.08 * sc ); x.fill(); x.restore();
				x.strokeStyle = '#d6d2ca'; x.lineWidth = D; rr( x, kx, ky, kw, kh, 0.08 * sc ); x.stroke();
				drawSticker( x, X, Y, s, { shadow: 0.08, cut: S.cutline } );
				dimLabel( x, fmtIn( totW ) + ' × ' + fmtIn( totH ) + ' backing', Wc / 2, ky + kh + 18 * D, dark );
			} else {
				drawSticker( x, X, Y, s, { cut: S.cutline } );
				x.strokeStyle = dark ? 'rgba(255,255,255,.5)' : 'rgba(20,20,20,.35)';
				x.lineWidth = D;
				var yy = Y + b.h * s + 18 * D, xx = X + b.w * s + 18 * D;
				x.beginPath();
				x.moveTo( X, yy ); x.lineTo( X + b.w * s, yy );
				x.moveTo( X, yy - 5 * D ); x.lineTo( X, yy + 5 * D );
				x.moveTo( X + b.w * s, yy - 5 * D ); x.lineTo( X + b.w * s, yy + 5 * D );
				x.moveTo( xx, Y ); x.lineTo( xx, Y + b.h * s );
				x.moveTo( xx - 5 * D, Y ); x.lineTo( xx + 5 * D, Y );
				x.moveTo( xx - 5 * D, Y + b.h * s ); x.lineTo( xx + 5 * D, Y + b.h * s );
				x.stroke();
				dimLabel( x, fmtIn( b.inW ), X + b.w * s / 2, yy, dark );
				dimLabel( x, fmtIn( b.inH ), xx, Y + b.h * s / 2, dark );
			}
		} else if ( 'laptop' === S.view ) {
			// 13″ laptop lid ≈ 11.9″ × 8.4″, sticker at true scale.
			var lw = 11.9, lh = 8.4, s2 = Math.min( Wc * 0.92 / lw, Hc * 0.92 / lh ), LW = lw * s2, LH = lh * s2, LX = ( Wc - LW ) / 2, LY = ( Hc - LH ) / 2;
			var lg = x.createLinearGradient( LX, LY, LX + LW, LY + LH );
			lg.addColorStop( 0, '#6d7178' ); lg.addColorStop( 0.5, '#8a8e95' ); lg.addColorStop( 1, '#5d6168' );
			x.save(); x.shadowColor = 'rgba(0,0,0,.25)'; x.shadowBlur = 20 * D; x.fillStyle = lg; rr( x, LX, LY, LW, LH, 0.35 * s2 ); x.fill(); x.restore();
			x.fillStyle = 'rgba(255,255,255,.12)'; x.beginPath(); x.arc( LX + LW / 2, LY + LH / 2, 0.45 * s2, 0, Math.PI * 2 ); x.fill();
			var s3 = s2 / b.ppi, X3 = LX + LW * 0.64 - b.w * s3 / 2, Y3 = LY + LH * 0.32 - b.h * s3 / 2;
			X3 = Math.max( LX + 4 * D, Math.min( X3, LX + LW - b.w * s3 - 4 * D ) ); Y3 = Math.max( LY + 4 * D, Y3 );
			drawSticker( x, X3, Y3, s3, { shadow: 0.18, under: function () { x.save(); x.beginPath(); x.rect( X3, Y3, b.w * s3, b.h * s3 ); x.clip(); x.fillStyle = lg; x.fillRect( X3, Y3, b.w * s3, b.h * s3 ); x.restore(); } } );
			dimLabel( x, 'Actual scale on a 13″ laptop', Wc / 2, LY + LH - 18 * D, true );
		} else {
			// 24 oz bottle, 3.4″ wide face.
			var bh2 = 9.5, s4 = Math.min( Wc * 0.9 / 7, Hc * 0.9 / bh2 ), BW = 3.4 * s4, BH = bh2 * s4, BX = ( Wc - BW ) / 2, BY = ( Hc - BH ) / 2 + 0.3 * s4;
			var gb = x.createLinearGradient( BX, 0, BX + BW, 0 );
			gb.addColorStop( 0, '#0d5c56' ); gb.addColorStop( 0.3, '#1d8a80' ); gb.addColorStop( 0.55, '#25a194' ); gb.addColorStop( 1, '#0b4a45' );
			x.save(); x.shadowColor = 'rgba(0,0,0,.25)'; x.shadowBlur = 20 * D; x.fillStyle = gb; rr( x, BX, BY, BW, BH, 0.6 * s4 ); x.fill(); x.restore();
			x.fillStyle = '#2a2b2f'; rr( x, BX + BW * 0.2, BY - 0.9 * s4, BW * 0.6, 1.0 * s4, 0.2 * s4 ); x.fill();
			// The sticker wraps the bottle: draw it flat, then lay it on the
			// cylinder one pixel column at a time. Arc length u from the
			// front sits at angle u / R, seen at x = R·sin(u / R), so it
			// squeezes toward the edges and anything past the sides goes
			// round the back, out of view.
			var s5 = s4 / b.ppi, SW5 = b.w * s5, SH5 = b.h * s5, pad5 = Math.ceil( 30 * s5 + 4 * D );
			var off = mk( SW5 + 2 * pad5, SH5 + 2 * pad5 ), ox5 = off.getContext( '2d' );
			drawSticker( ox5, pad5, pad5, s5, { shadow: 0.15, under: function () { ox5.save(); ox5.beginPath(); ox5.rect( pad5, pad5, SW5, SH5 ); ox5.clip(); ox5.fillStyle = '#1f8f84'; ox5.fillRect( pad5, pad5, SW5, SH5 ); ox5.restore(); } } );
			var R5 = BW / 2, CX5 = BX + BW / 2, Y5 = BY + BH * 0.38 - SH5 / 2 - pad5, half = Math.PI / 2;
			var wrapX = function ( u ) { return CX5 + R5 * Math.sin( Math.max( -half, Math.min( half, u / R5 ) ) ); };
			x.save();
			rr( x, BX, BY, BW, BH, 0.6 * s4 ); x.clip();
			for ( var col = 0; col < off.width; col++ ) {
				var u0 = col - off.width / 2, u1 = u0 + 1;
				if ( u1 / R5 <= -half || u0 / R5 >= half ) { continue; }
				var x0 = wrapX( u0 ), x1 = wrapX( u1 );
				if ( x1 - x0 < 0.02 ) { continue; }
				x.drawImage( off, col, 0, 1, off.height, x0, Y5, x1 - x0 + 0.4, off.height );
			}
			x.restore();
			var hl = x.createLinearGradient( BX, 0, BX + BW, 0 );
			hl.addColorStop( 0, 'rgba(0,0,0,.25)' ); hl.addColorStop( 0.25, 'rgba(255,255,255,.12)' ); hl.addColorStop( 0.32, 'rgba(255,255,255,0)' ); hl.addColorStop( 0.85, 'rgba(0,0,0,0)' ); hl.addColorStop( 1, 'rgba(0,0,0,.3)' );
			x.fillStyle = hl; rr( x, BX, BY, BW, BH, 0.6 * s4 ); x.fill();
			dimLabel( x, 'Actual scale on a 24 oz bottle', Wc / 2, BY + BH - 18 * D, true );
		}
		legend.textContent = 'Sticker: ' + fmtIn( b.inW ) + ' × ' + fmtIn( b.inH );
	}

	/** Decal mode: the decal at true scale on the rear window, door or bumper. */
	function drawOnCar( x, Wc, Hc, legend ) {
		var D = dpr(), zone = window.YPCarScene.draw( x, Wc, Hc, { placement: S.view, body: S.carBody, D: D } );
		if ( ! built ) {
			legend.textContent = '';
			dimLabel( x, 'Upload your art to see it on the ' + zone.name, zone.x + zone.w / 2, zone.y + zone.h / 2, true );
			return;
		}
		if ( ! face ) { composeFace(); }
		var b = built, sc = zone.ppi / b.ppi, w = b.w * sc, h = b.h * sc;
		var X = zone.x + ( zone.w - w ) / 2, Y = zone.y + ( zone.h - h ) / 2;
		drawSticker( x, X, Y, sc, { shadow: 0.04 } );
		dimLabel( x, fmtIn( b.inW ) + ' × ' + fmtIn( b.inH ), X + w / 2, Math.max( 12 * D, Y - 14 * D ), false );
		var fits = b.inW * zone.ppi <= zone.w + 1 && b.inH * zone.ppi <= zone.h + 1;
		legend.textContent = 'Decal: ' + fmtIn( b.inW ) + ' × ' + fmtIn( b.inH ) + ' on a typical SUV ' + zone.name + ', to scale' + ( fits ? '' : ' (bigger than this spot)' );
	}
	function renderCarColors() {
		var el = $( '[data-sd-car-colors]' );
		if ( ! el || ! window.YPCarScene ) { return; }
		el.hidden = ! CAR_VIEWS[ S.view ];
		el.innerHTML = window.YPCarScene.BODIES.map( function ( c ) {
			return '<button type="button" data-sd-car-color="' + c[ 0 ] + '" aria-pressed="' + ( c[ 0 ] === S.carBody ) + '" aria-label="' + c[ 1 ] + '" title="' + c[ 1 ] + '" style="background:' + c[ 0 ] + '"></button>';
		} ).join( '' );
	}

	/** A PNG of the finished sticker with its cut line, saved with the order for production. */
	function previewBlob() {
		if ( built && ! face ) { composeFace(); }
		return previewBlobFor( built, face, 'kiss_cut' === S.type );
	}
	function previewBlobFor( b, f, backing ) {
		return new Promise( function ( resolve ) {
			if ( ! b ) { resolve( null ); return; }
			var pad = 24, c = mk( b.w + pad * 2, b.h + pad * 2 ), x = c.getContext( '2d' ), saved = S.tilt;
			S.tilt = 0.5;
			if ( backing ) {
				var m = 0.18 * b.ppi;
				x.fillStyle = '#f4f2ed';
				rr( x, pad - m, pad - m, b.w + 2 * m, b.h + 2 * m, 0.08 * b.ppi );
				x.fill();
			}
			drawSticker( x, pad, pad, 1, { b: b, face: f, shadow: 0.0001, cut: true, noSheen: true } );
			S.tilt = saved;
			if ( c.toBlob ) { c.toBlob( resolve, 'image/png' ); } else { resolve( null ); }
		} );
	}

	/* ---------- UI ---------- */
	function press( sel, attr, val ) { $$( sel ).forEach( function ( el ) { el.setAttribute( 'aria-pressed', String( el.getAttribute( attr ) === String( val ) ) ); } ); }

	function renderStatic() {
		$( '[data-sd-types]' ).innerHTML = TYPE_ORDER.filter( function ( k ) { return OPT.types[ k ]; } ).map( function ( k ) {
			var i = TYPE_INFO[ k ];
			return '<button type="button" class="yp-sd__card" data-sd-type="' + k + '" aria-pressed="false"><svg viewBox="0 0 120 52" aria-hidden="true">' + i.svg + '</svg><span class="yp-sd__card-t">' + esc( i.t ) + '</span><span class="yp-sd__card-d">' + esc( i.d ) + '</span></button>';
		} ).join( '' );
		$( '[data-sd-shapes]' ).innerHTML = SHAPE_ORDER.filter( function ( k ) { return OPT.shapes[ k ]; } ).map( function ( k ) {
			var i = SHAPE_INFO[ k ];
			return '<button type="button" class="yp-sd__shape" data-sd-shape="' + k + '" aria-pressed="false"><svg viewBox="0 0 34 34" aria-hidden="true">' + i.svg + '</svg><span class="yp-sd__shape-t">' + esc( i.t ) + '</span></button>';
		} ).join( '' );
		if ( DECAL ) {
			// Decals: always a custom size; quick picks for the longest side.
			$( '[data-sd-sizes]' ).innerHTML = DECAL_LONG.filter( function ( L ) { return L <= P( 'custom_max_long_in', 48 ); } ).map( function ( L ) {
				return '<button type="button" class="yp-sd__chip" data-sd-long="' + L + '" aria-pressed="false"><span class="yp-sd__chip-t">' + L + '″</span><span class="yp-sd__chip-s">' + ( { 6: 'bumper', 10: 'window', 24: 'door' }[ L ] || 'long side' ) + '</span></button>';
			} ).join( '' );
		} else
		$( '[data-sd-sizes]' ).innerHTML = OPT.sizes.map( function ( sz ) {
			var label = sz.is_custom ? 'Custom' : ( sz.width_in && sz.height_in && sz.width_in !== sz.height_in ? fmtIn( sz.width_in ) + ' × ' + fmtIn( sz.height_in ) : fmtIn( Math.max( sz.width_in, sz.height_in ) || 0 ) );
			var sub = sz.is_custom ? 'from ' + money( customPrice( 0, 0 ) ) : money( sz.price || 0 );
			if ( ! sz.is_custom && ! sz.width_in ) { label = sz.name; }
			// A size named in words ("Vial Box") shows its name, with the measurements under it.
			else if ( ! sz.is_custom && /[a-z]{2,}/i.test( sz.name || '' ) ) { sub = label + ' · ' + sub; label = sz.name; }
			return '<button type="button" class="yp-sd__chip" data-sd-size="' + sz.id + '" aria-pressed="false"><span class="yp-sd__chip-t">' + esc( label ) + '</span><span class="yp-sd__chip-s">' + esc( sub ) + '</span></button>';
		} ).join( '' );
		$( '[data-sd-materials]' ).innerHTML = OPT.materials.map( function ( m ) {
			var out = false === m.in_stock, adj = m.price_adjustment || 0;
			return '<button type="button" class="yp-sd__sw" data-sd-material="' + m.id + '" aria-pressed="false"' + ( out ? ' disabled' : '' ) + '><span class="yp-sd__sw-c" style="background:' + ( FINISH_SWATCH[ m.finish ] || '#fff' ) + '"></span>' + esc( m.name ) + '<span class="yp-sd__sw-p">' + ( out ? 'back soon' : ( adj ? '+' + money( adj ) : 'included' ) ) + '</span></button>';
		} ).join( '' );

		$$( '[data-sd-type]' ).forEach( function ( el ) { el.addEventListener( 'click', function () { setType( el.getAttribute( 'data-sd-type' ) ); updateUI(); draw(); } ); } );
		$$( '[data-sd-shape]' ).forEach( function ( el ) { el.addEventListener( 'click', function () { S.shape = el.getAttribute( 'data-sd-shape' ); rebuild(); } ); } );
		$$( '[data-sd-size]' ).forEach( function ( el ) { el.addEventListener( 'click', function () { S.sizeId = +el.getAttribute( 'data-sd-size' ); rebuild(); } ); } );
		$$( '[data-sd-long]' ).forEach( function ( el ) { el.addEventListener( 'click', function () { S.customLong = +el.getAttribute( 'data-sd-long' ); document.getElementById( 'yp-sd-custom' ).value = S.customLong; rebuild(); } ); } );
		$$( '[data-sd-material]' ).forEach( function ( el ) { el.addEventListener( 'click', function () { if ( el.disabled ) { return; } S.materialId = +el.getAttribute( 'data-sd-material' ); face = null; updateUI(); draw(); } ); } );
	}

	/** Sheets count sheets, other types count stickers: each keeps its own quantity pick. */
	function setType( t ) {
		if ( ( 'sheet' === t ) !== ( 'sheet' === S.type ) ) {
			var keep = { qty: S.qty, otherQty: S.otherQty, isOther: S.isOther };
			S.qty = S.altQ.qty; S.otherQty = S.altQ.otherQty; S.isOther = S.altQ.isOther;
			S.altQ = keep;
		}
		S.type = t;
	}

	/**
	 * Starting setup from the link, e.g. the /stickers/ page's "Make one
	 * like this": ?type=die_cut&shape=custom&size=2x2&finish=glossy&view=bottle.
	 * Anything unknown or out of stock is ignored and the default stays.
	 */
	function applyUrlPreset() {
		var qp = new URLSearchParams( window.location.search );
		var t = qp.get( 'type' ), sh = qp.get( 'shape' ), sz = ( qp.get( 'size' ) || '' ).toLowerCase().replace( /\s/g, '' ), fin = qp.get( 'finish' ), v = qp.get( 'view' );
		if ( t && OPT.types[ t ] ) { setType( t ); }
		if ( sh && OPT.shapes[ sh ] ) { S.shape = sh; }
		if ( sz ) {
			var hit = OPT.sizes.filter( function ( s ) {
				if ( s.is_custom ) { return false; }
				var n = String( s.name || '' ).toLowerCase().replace( /[\s"″]/g, '' ).replace( /×/g, 'x' );
				return n === sz || ( s.width_in + 'x' + s.height_in ) === sz;
			} )[ 0 ];
			if ( hit ) { S.sizeId = hit.id; }
		}
		if ( fin ) {
			var m = OPT.materials.filter( function ( x ) { return x.finish === fin && false !== x.in_stock; } )[ 0 ];
			if ( m ) { S.materialId = m.id; }
		}
		if ( DECAL ? ( 'close' === v || CAR_VIEWS[ v ] ) : ( 'close' === v || 'laptop' === v || 'bottle' === v ) ) { S.view = v; }
	}

	var SHAPE_NAMES = { custom: 'Contour', circle: 'Circle', square: 'Square', rounded_square: 'Rounded', oval: 'Oval' };

	function updateUI() {
		var b = built, fin = finish(), sz = size();
		press( '[data-sd-type]', 'data-sd-type', S.type );
		press( '[data-sd-shape]', 'data-sd-shape', S.shape );
		press( '[data-sd-size]', 'data-sd-size', S.sizeId );
		press( '[data-sd-material]', 'data-sd-material', S.materialId );
		press( '[data-sd-view]', 'data-sd-view', S.view );
		press( '[data-sd-long]', 'data-sd-long', DECAL ? S.customLong : '' );
		if ( DECAL ) { renderCarColors(); }
		$( '[data-sd-border-val]' ).textContent = BORDER_LABEL[ S.border ];
		$( '[data-sd-radius-row]' ).hidden = 'rounded_square' !== S.shape;
		$( '[data-sd-radius-val]' ).textContent = S.radius + '%';
		$( '[data-sd-custom-size]' ).hidden = ! ( sz && sz.is_custom );
		$( '[data-sd-holo]' ).hidden = 'holographic' !== fin;
		$( '[data-sd-underlay-row]' ).hidden = 'clear' !== fin || ! OPT.whiteInk;
		var clearNote = $( '[data-sd-clear-note]' );
		if ( clearNote ) { clearNote.hidden = 'clear' !== fin || OPT.whiteInk; }
		$( '[data-sd-empty]' ).hidden = !! art || hasText() || ( isSheet() && sheetDesigns.length > 0 );
		$( '[data-sd-hint]' ).hidden = ! built || 'matte' === fin || ( isSheet() && 'close' === S.view ) || ( is3dView() && obj3dOk() ) || ( DECAL && CAR_VIEWS[ S.view ] );
		root.classList.toggle( 'is-sheet', isSheet() );
		stage.classList.toggle( 'is-clear', 'clear' === fin && 'close' === S.view && ! S.dark );
		stage.classList.toggle( 'is-dark', S.dark && 'close' === S.view );

		var borderWord = 'holographic' === fin ? 'holographic' : ( 'clear' === fin ? 'clear' : 'white' );
		var hints = {
			custom: S.border ? 'The cut follows your art with a ' + BORDER_LABEL[ S.border ] + ' ' + borderWord + ' border around it.' : 'The cut follows the edge of your art, with no border.',
			circle: 'Your art is centered in a circle with a safe margin from the cut.',
			square: 'Square corners. Your art is centered with a safe margin.',
			rounded_square: 'Drag Corners to round them more or less.',
			oval: 'Your art is centered in an oval.'
		};
		$( '[data-sd-cut-hint]' ).textContent = hints[ S.shape ] || '';
		var typeHint = $( '[data-sd-type-hint]' );
		if ( typeHint ) { typeHint.innerHTML = TYPE_HINT[ S.type ] || ''; }
		var sizeProblem = customSizeProblem();
		$( '[data-sd-size-out]' ).innerHTML = sizeProblem ? '<span class="yp-sd__size-err">' + esc( sizeProblem ) + '</span>' : b ? 'Your ' + NOUN + ': <b>' + fmtIn( b.inW ) + ' × ' + fmtIn( b.inH ) + '</b>' + ( 'kiss_cut' === S.type ? ' on a ' + fmtIn( b.inW + 0.36 ) + ' × ' + fmtIn( b.inH + 0.36 ) + ' backing' : '' ) : 'Upload your art to see its exact size.';

		// Artwork checks
		var html = '';
		if ( art ) {
			if ( art.error ) { html += chk( 'bad', '<b>Upload failed.</b> ' + esc( art.error ) ); }
			else if ( art.uploading ) { html += chk( 'busy', '<b>Uploading your file…</b>' ); }
			if ( b && art.img ) {
				if ( art.isPdf ) { html += chk( 'ok', '<b>PDF file.</b> Our designer checks its print quality before printing.' ); }
				else if ( art.vector ) { html += chk( 'ok', '<b>Vector file.</b> Sharp at any size.' ); }
				else {
					var dpi = Math.round( b.artPxLong / b.artInLong );
					var canEnhance = OPT.enhance && ! art.enhanced && ! art.enhancing && Math.max( art.pxW, art.pxH ) <= 1500;
					var enhanceRow = canEnhance ? '<br><span class="yp-sd__enhance-row"><button type="button" class="yp-sd__enhance" data-sd-enhance>✨ Enhance my art</button><span>Redraws it sharper at full size, free.</span></span>' : '';
					if ( dpi >= 300 ) { html += chk( 'ok', '<b>' + dpi + ' DPI at this size.</b> Prints sharp.' ); }
					else if ( dpi >= 150 ) { html += chk( 'warn', '<b>' + dpi + ' DPI at this size.</b> OK, may look a little soft up close.' + enhanceRow ); }
					else { html += chk( 'bad', '<b>' + dpi + ' DPI at this size: this will print blurry.</b> ' + ( canEnhance ? 'Your file is ' + Math.max( art.pxW, art.pxH ) + ' px; a ' + fmtIn( b.artInLong ) + ' sticker needs about ' + Math.ceil( b.artInLong * 300 ) + ' px to look sharp.' : 'Upload a larger file or pick a smaller size.' ) + enhanceRow ); }
					if ( art.enhancing ) { html += chk( 'busy', '<b>Enhancing your art…</b> This takes about 10 to 30 seconds.' ); }
					if ( art.enhanceError ) { html += chk( 'warn', esc( art.enhanceError ) ); }
					if ( art.enhanced ) { html += chk( 'ok', '<b>Enhanced to ' + art.pxW + ' × ' + art.pxH + ' px.</b> We print the enhanced copy and keep your original on the order. <button type="button" class="yp-sd__linkbtn" data-sd-enhance-undo>Undo</button>' ); }
				}
			}
			if ( ! art.img ) {
				if ( art.previewError ) { html += chk( 'warn', esc( art.previewError ) ); }
			} else if ( ! art.hadBg ) { html += chk( 'ok', '<b>Transparent background found.</b> We cut around your art.' ); }
			else {
				html += chk( S.removeBg ? 'ok' : 'warn', '<b>White background ' + ( S.removeBg ? 'removed' : 'kept' ) + '.</b><br><label class="yp-sd__inline-toggle"><input type="checkbox" data-sd-rmbg' + ( S.removeBg ? ' checked' : '' ) + '> Remove white background</label>' );
			}
		}
		$( '[data-sd-checks]' ).innerHTML = html;
		var rm = $( '[data-sd-rmbg]' );
		if ( rm ) { rm.addEventListener( 'change', function () { S.removeBg = rm.checked; rebuild(); } ); }
		var en = $( '[data-sd-enhance]' );
		if ( en ) { en.addEventListener( 'click', enhanceArt ); }
		var undo = $( '[data-sd-enhance-undo]' );
		if ( undo ) { undo.addEventListener( 'click', undoEnhance ); }

		renderSheetPanel();
		var qt = $( '[data-sd-qty-title]' ), qa = $( '[data-sd-qty-aside]' );
		if ( qt ) { qt.textContent = isSheet() ? 'How many sheets' : 'Quantity'; }
		if ( qa ) { qa.textContent = isSheet() ? 'price per sheet' : 'price per ' + NOUN; }
		renderQty();
		renderSummary();
	}
	function chk( kind, msg ) { return '<div class="yp-sd__check"><span class="yp-sd__dot is-' + kind + '">' + ( 'ok' === kind ? '✓' : ( 'busy' === kind ? '…' : '!' ) ) + '</span><span>' + msg + '</span></div>'; }

	function renderQty() {
		var el = $( '[data-sd-qty]' ), h = '';
		var per = isSheet() ? ' / sheet' : ' ea', m3 = isSheet() || DECAL ? money : money3;
		presets().filter( function ( q ) { return q >= minQty(); } ).forEach( function ( q ) {
			var p = unitPrice( q );
			h += '<button type="button" class="yp-sd__q" data-sd-q="' + q + '" aria-pressed="' + ( ! S.isOther && S.qty === q ) + '"><span class="yp-sd__q-n">' + q + '</span><span class="yp-sd__q-p">' + m3( p.unit ) + per + '</span>' + ( p.tier && p.pct ? '<span class="yp-sd__q-save">save ' + p.pct + '%</span>' : '' ) + '</button>';
		} );
		var po = unitPrice( S.otherQty );
		h += '<div class="yp-sd__q" aria-pressed="' + S.isOther + '"><input type="number" min="' + minQty() + '" inputmode="numeric" id="yp-cs-quantity-input" value="' + S.otherQty + '" aria-label="Other quantity"><span class="yp-sd__q-p">' + m3( po.unit ) + per + '</span></div>';
		el.innerHTML = h;
		$$( '[data-sd-q]' ).forEach( function ( b ) { b.addEventListener( 'click', function () { S.qty = +b.getAttribute( 'data-sd-q' ); S.isOther = false; renderQty(); renderSummary(); } ); } );
		var oq = document.getElementById( 'yp-cs-quantity-input' );
		oq.addEventListener( 'focus', function () { if ( ! S.isOther ) { S.isOther = true; el.lastChild.setAttribute( 'aria-pressed', 'true' ); $$( '[data-sd-q]' ).forEach( function ( b ) { b.setAttribute( 'aria-pressed', 'false' ); } ); renderSummary(); } } );
		oq.addEventListener( 'input', function () { S.otherQty = Math.max( minQty(), parseInt( oq.value, 10 ) || 0 ); S.isOther = true; renderSummary(); } );
		oq.addEventListener( 'change', function () { renderQty(); } );
	}

	function renderSummary() {
		if ( isSheet() ) { renderSheetSummary(); return; }
		var q = qty(), p = unitPrice( q ), total = Math.round( p.unit * q * 100 ) / 100, m = material(), b = built;
		var typeName = DECAL ? 'Decal' : ( ( TYPE_INFO[ S.type ] || {} ).t || '' );
		$( '[data-sd-sum-what]' ).textContent = typeName + ' · ' + ( SHAPE_NAMES[ S.shape ] || '' ) + ( b ? ' · ' + fmtIn( b.inW ) + ' × ' + fmtIn( b.inH ) : '' );
		$( '[data-sd-sum-unit]' ).textContent = ( DECAL ? money : money3 )( p.unit ) + ' each';
		$( '[data-sd-sum-mat]' ).textContent = ( m ? m.name : '' ) + ( 'holographic' === finish() ? ' · +1 day to cure' : '' );
		$( '[data-sd-sum-qty]' ).textContent = '× ' + q;
		$( '[data-sd-sum-save-row]' ).hidden = ! ( p.tier && p.before > p.unit );
		$( '[data-sd-sum-save]' ).textContent = '−' + money( Math.round( ( p.before - p.unit ) * q * 100 ) / 100 );
		$( '[data-sd-total]' ).textContent = money( total );
		$( '[data-sd-m-total]' ).textContent = money( total );
		$( '[data-sd-m-sub]' ).textContent = q + ' ' + NOUN + ( 1 === q ? '' : 's' ) + ' · ' + ( DECAL ? money : money3 )( p.unit ) + ' each';
	}

	function renderSheetSummary() {
		var q = qty(), p = unitPrice( q ), total = Math.round( p.unit * q * 100 ) / 100, m = material(), sz = sheetSize(), n = perSheet(), designs = sheetEntries().length;
		$( '[data-sd-sum-what]' ).textContent = 'Sticker sheet · ' + fmtIn( sz.width_in ) + ' × ' + fmtIn( sz.height_in ) + ( designs ? ' · ' + designs + ' design' + ( 1 === designs ? '' : 's' ) : '' );
		$( '[data-sd-sum-unit]' ).textContent = money( p.unit ) + ' per sheet';
		$( '[data-sd-sum-mat]' ).textContent = ( m ? m.name : '' ) + ( 'holographic' === finish() ? ' · +1 day to cure' : '' );
		$( '[data-sd-sum-qty]' ).textContent = '× ' + q + ' sheet' + ( 1 === q ? '' : 's' );
		$( '[data-sd-sum-save-row]' ).hidden = ! ( p.tier && p.before > p.unit );
		$( '[data-sd-sum-save]' ).textContent = '−' + money( Math.round( ( p.before - p.unit ) * q * 100 ) / 100 );
		$( '[data-sd-total]' ).textContent = money( total );
		$( '[data-sd-m-total]' ).textContent = money( total );
		$( '[data-sd-m-sub]' ).textContent = q + ' sheet' + ( 1 === q ? '' : 's' ) + ( n ? ' · ' + ( q * n ) + ' stickers' : '' );
	}

	/* ---------- artwork in ---------- */
	function loadPdfJs() {
		if ( window.pdfjsLib ) { return Promise.resolve( window.pdfjsLib ); }
		return new Promise( function ( resolve, reject ) {
			var s = document.createElement( 'script' );
			s.src = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
			s.onload = function () {
				window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
				resolve( window.pdfjsLib );
			};
			s.onerror = reject;
			document.head.appendChild( s );
		} );
	}
	// First page of a PDF, rendered big enough to judge, as an image.
	function pdfToImage( buffer ) {
		return loadPdfJs().then( function ( lib ) { return lib.getDocument( { data: buffer } ).promise; } ).then( function ( pdf ) { return pdf.getPage( 1 ); } ).then( function ( page ) {
			var vp0 = page.getViewport( { scale: 1 } ), scale = 2400 / Math.max( vp0.width, vp0.height ), vp = page.getViewport( { scale: scale } );
			var c = mk( vp.width, vp.height );
			return page.render( { canvasContext: c.getContext( '2d' ), viewport: vp, background: 'rgba(0,0,0,0)' } ).promise.then( function () { return c.toDataURL( 'image/png' ); } );
		} );
	}
	function cornerIsOpaque( img ) {
		var p = mk( Math.min( 200, img.naturalWidth || 200 ), Math.min( 200, img.naturalHeight || 200 ) ), x = p.getContext( '2d' );
		x.drawImage( img, 0, 0, p.width, p.height );
		var d = x.getImageData( 0, 0, p.width, p.height ).data, W = p.width, H = p.height;
		var corners = [ 0, ( W - 1 ) * 4, ( ( H - 1 ) * W ) * 4, ( ( H - 1 ) * W + W - 1 ) * 4 ];
		return corners.filter( function ( i ) { return d[ i + 3 ] > 200 && d[ i ] > 235 && d[ i + 1 ] > 235 && d[ i + 2 ] > 235; } ).length >= 3;
	}
	function showArt( src, name, kind, uploadId, extra ) {
		var img = new Image();
		img.onload = function () {
			var w = img.naturalWidth || 1000, h = img.naturalHeight || 1000;
			var prev = art || {};
			art = { img: img, src: src, kind: kind, name: name, pxW: w, pxH: h, hadBg: cornerIsOpaque( img ), vector: 'svg' === kind, isPdf: 'pdf' === kind, uploadId: uploadId || prev.uploadId || 0, uploading: !! prev.uploading && ! uploadId, error: prev.error || null };
			if ( extra ) { Object.keys( extra ).forEach( function ( k ) { art[ k ] = extra[ k ]; } ); }
			S.removeBg = true;
			$( '[data-sd-file-name]' ).textContent = name;
			$( '[data-sd-file-sub]' ).textContent = ( 'svg' === kind ? 'SVG · vector' : ( 'pdf' === kind ? 'PDF · page 1' : w + ' × ' + h + ' px' ) ) + ( art.enhanced ? ' · enhanced' : '' ) + ( art.hadBg ? ' · white background' : ' · transparent background' );
			var th = $( '[data-sd-thumb]' ); th.src = src; th.hidden = false;
			$( '[data-sd-file-btn]' ).textContent = 'Replace';
			if ( ! $( '[data-sd-text-panel]' ).hidden ) { renderTextControls(); }
			rebuild();
		};
		img.onerror = function () { showLoadError( "We couldn't preview that file. You can still add it, and our designer will check it." ); };
		img.src = src;
	}
	/*
	 * "Enhance my art" (designer idea A): a blurry raster upload is
	 * redrawn at print size on the server (YeffoPrint_Art_Enhancer,
	 * shown only when it's set up). The enhanced copy is printed; the
	 * original goes on the order too, and Undo brings it back.
	 */
	function enhanceArt() {
		var b = built;
		if ( ! art || ! b || art.enhancing ) { return; }
		var mine = art;
		art.enhancing = true; art.enhanceError = null; updateUI();
		waitForUpload().then( function ( id ) {
			return fetch( cfg.restUrl + 'custom-stickers/enhance', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json', 'X-WP-Nonce': cfg.nonce },
				body: JSON.stringify( { upload_id: id, target_px: Math.ceil( b.artInLong * 300 ) } )
			} ).then( function ( r ) { return r.json().then( function ( d ) { return { ok: r.ok, data: d }; } ); } );
		} ).then( function ( res ) {
			if ( art !== mine ) { return; } // Replaced meanwhile.
			if ( ! res.ok || ! res.data || ! res.data.url ) { throw new Error( ( res.data && res.data.message ) || 'We couldn’t enhance this file right now.' ); }
			var original = { src: mine.src, name: mine.name, kind: mine.kind, uploadId: mine.uploadId };
			showArt( res.data.url, mine.name, 'raster', res.data.id, { enhanced: true, original: original } );
		} ).catch( function ( e ) {
			if ( art !== mine ) { return; }
			art.enhancing = false; art.enhanceError = ( e && e.message ) || 'We couldn’t enhance this file right now.'; updateUI();
		} );
	}
	function undoEnhance() {
		if ( ! art || ! art.original ) { return; }
		var o = art.original;
		showArt( o.src, o.name, o.kind, o.uploadId );
	}

	function showLoadError( msg ) {
		if ( art ) { art.previewError = msg; }
		$( '[data-sd-file-sub]' ).textContent = 'No preview';
		updateUI();
	}

	function takeFile( file ) {
		if ( ! file ) { return; }
		var ext = ( file.name.split( '.' ).pop() || '' ).toLowerCase();
		var kind = 'pdf' === ext || 'application/pdf' === file.type ? 'pdf' : ( 'svg' === ext || 'image/svg+xml' === file.type ? 'svg' : 'raster' );
		art = { img: null, name: file.name, uploadId: 0, uploading: true, error: null };
		built = null;
		uploadArt( file );
		var rd = new FileReader();
		if ( 'pdf' === kind ) {
			rd.onload = function () {
				pdfToImage( rd.result ).then( function ( url ) { showArt( url, file.name, 'pdf' ); } ).catch( function () { showLoadError( "We couldn't preview this PDF here. You can still add it, and our designer will check it." ); } );
			};
			rd.readAsArrayBuffer( file );
		} else {
			rd.onload = function () { showArt( rd.result, file.name, kind ); };
			rd.readAsDataURL( file );
		}
		$( '[data-sd-file-name]' ).textContent = file.name;
		$( '[data-sd-file-sub]' ).textContent = 'Loading preview…';
	}

	function postUpload( blobOrFile, name ) {
		var fd = new FormData();
		fd.append( 'files[]', blobOrFile, name );
		return fetch( cfg.restUrl + 'custom-orders/uploads', { method: 'POST', headers: { 'X-WP-Nonce': cfg.nonce }, body: fd } )
			.then( function ( r ) { return r.json().then( function ( d ) { return { ok: r.ok, data: d }; } ); } )
			.then( function ( res ) {
				var result = res.data && res.data.files ? res.data.files[ 0 ] : null;
				if ( ! res.ok || ! result || ! result.success ) { throw new Error( ( result && result.message ) || ( res.data && res.data.message ) || 'Upload failed.' ); }
				return result.id;
			} );
	}
	function uploadArt( file ) {
		var mine = art;
		postUpload( file, file.name ).then( function ( id ) {
			if ( art !== mine && ( ! art || art.name !== file.name ) ) { return; }
			art.uploadId = id; art.uploading = false; art.error = null; updateUI();
		} ).catch( function ( e ) {
			if ( ! art ) { return; }
			art.uploading = false; art.error = e.message; updateUI();
		} );
	}

	/* ---------- events ---------- */
	fileInput.addEventListener( 'change', function () { takeFile( fileInput.files[ 0 ] ); fileInput.value = ''; } );
	[ stage, $( '[data-sd-drop]' ) ].forEach( function ( zone ) {
		[ 'dragenter', 'dragover' ].forEach( function ( t ) { zone.addEventListener( t, function ( e ) { e.preventDefault(); zone.classList.add( 'is-drag' ); } ); } );
		[ 'dragleave', 'drop' ].forEach( function ( t ) { zone.addEventListener( t, function ( e ) { e.preventDefault(); zone.classList.remove( 'is-drag' ); } ); } );
		zone.addEventListener( 'drop', function ( e ) { if ( e.dataTransfer && e.dataTransfer.files[ 0 ] ) { takeFile( e.dataTransfer.files[ 0 ] ); } } );
	} );
	$$( '[data-sd-view]' ).forEach( function ( el ) { el.addEventListener( 'click', function () { S.view = el.getAttribute( 'data-sd-view' ); updateUI(); draw(); } ); } );
	var carColors = $( '[data-sd-car-colors]' );
	if ( carColors ) {
		carColors.addEventListener( 'click', function ( e ) {
			var b = e.target.closest( '[data-sd-car-color]' );
			if ( ! b ) { return; }
			S.carBody = b.getAttribute( 'data-sd-car-color' );
			renderCarColors();
			draw();
		} );
	}
	document.getElementById( 'yp-sd-border' ).addEventListener( 'input', function ( e ) { S.border = +e.target.value; rebuild(); } );
	document.getElementById( 'yp-sd-radius' ).addEventListener( 'input', function ( e ) { S.radius = +e.target.value; rebuild(); } );
	document.getElementById( 'yp-sd-custom' ).addEventListener( 'input', function ( e ) { S.customLong = +e.target.value; rebuild(); } );
	document.getElementById( 'yp-sd-cutline' ).addEventListener( 'change', function ( e ) { S.cutline = e.target.checked; draw(); } );
	document.getElementById( 'yp-sd-dark' ).addEventListener( 'change', function ( e ) { S.dark = e.target.checked; updateUI(); draw(); } );
	document.getElementById( 'yp-sd-underlay' ).addEventListener( 'change', function ( e ) { S.underlay = e.target.checked; face = null; draw(); } );

	stage.addEventListener( 'pointermove', function ( e ) { var r = stage.getBoundingClientRect(); S.tilt = ( e.clientX - r.left ) / r.width; S.hover = true; draw(); } );
	stage.addEventListener( 'pointerleave', function () { S.hover = false; } );
	var reduce = window.matchMedia && window.matchMedia( '(prefers-reduced-motion: reduce)' ).matches;
	var visible = true;
	if ( 'IntersectionObserver' in window ) { new IntersectionObserver( function ( en ) { visible = en[ 0 ].isIntersecting; } ).observe( stage ); }
	if ( ! reduce ) {
		var t0 = performance.now(), last = 0;
		( function tick( t ) {
			if ( ! S.hover && built && visible && 'matte' !== finish() && ! ( isSheet() && 'close' === S.view ) && ! obj3dOn() && t - last > 40 ) { last = t; S.tilt = 0.5 + 0.35 * Math.sin( ( t - t0 ) / 2600 ); draw(); }
			requestAnimationFrame( tick );
		} )( t0 );
	}
	var resizeT;
	window.addEventListener( 'resize', function () { clearTimeout( resizeT ); resizeT = setTimeout( function () { sizeCanvas(); draw(); }, 80 ); } );

	/* ---------- submit ---------- */
	var noteEl = null;
	function showNote( html, isError ) {
		if ( ! noteEl ) {
			noteEl = document.createElement( 'p' );
			noteEl.setAttribute( 'role', 'status' );
			submitButton.insertAdjacentElement( 'afterend', noteEl );
		}
		noteEl.className = 'yp-configurator__cart-status' + ( isError ? ' is-error' : '' );
		noteEl.innerHTML = html;
		if ( isError && window.matchMedia( '(max-width: 900px)' ).matches ) { noteEl.scrollIntoView( { block: 'center', behavior: 'smooth' } ); }
	}
	function setBusy( busy, label ) {
		$$( '.yp-sd__cta' ).forEach( function ( b ) { b.disabled = busy; } );
		submitButton.textContent = label || 'Add to cart';
	}
	function waitForUpload() { return waitForUploadOf( art ); }
	function waitForUploadOf( a ) {
		return new Promise( function ( resolve, reject ) {
			( function check() {
				if ( ! a ) { reject( new Error( 'Please upload your artwork.' ) ); return; }
				if ( a.error ) { reject( new Error( a.error ) ); return; }
				if ( a.uploadId ) { resolve( a.uploadId ); return; }
				setTimeout( check, 250 );
			} )();
		} );
	}

	form.addEventListener( 'submit', function ( e ) {
		e.preventDefault();
		if ( isSheet() ) { submitSheet(); return; }
		if ( ! art && ! hasText() ) { showNote( 'Please upload your artwork or add some text first.', true ); return; }
		var sz = size(), m = material();
		if ( ! sz || ! m ) { showNote( 'Please pick a size and material.', true ); return; }
		if ( customSizeProblem() ) { showNote( esc( customSizeProblem() ), true ); return; }
		if ( qty() < minQty() ) { showNote( 'Stickers start at ' + minQty() + ' per design.', true ); return; }
		if ( DECAL && ! S.decal.canOrder ) { showNote( 'Car decals aren’t open for orders yet. Check back soon!', true ); return; }
		setBusy( true, 'Adding…' );
		var uploadId, printId = 0;
		( art ? waitForUpload() : Promise.resolve( 0 ) ).then( function ( id ) {
			uploadId = id;
			// With text: the full-size art + text is the file we print.
			return printBlob().then( function ( blob ) {
				if ( ! blob ) { return 0; }
				return postUpload( blob, 'sticker-print-art.png' ).catch( function () { if ( ! uploadId ) { throw new Error( 'Couldn’t save your sticker text. Please try again.' ); } return 0; } );
			} );
		} ).then( function ( id ) {
			printId = id;
			return Promise.all( [
				previewBlob().then( function ( blob ) {
					return blob ? postUpload( blob, 'sticker-preview.png' ).catch( function () { return 0; } ) : 0;
				} ),
				uploadCut( safely( function () { return cutPage( built, hiResArt( art ), 'kiss_cut' === S.type ); } ) )
			] );
		} ).then( function ( got ) {
			var previewId = got[ 0 ], cut = got[ 1 ];
			var b = built;
			var payload = {
				size_id: sz.id,
				material_id: m.id,
				sticker_type: S.type,
				shape: S.shape,
				custom_width_in: sz.is_custom && b ? Math.round( b.inW * 100 ) / 100 : 0,
				custom_height_in: sz.is_custom && b ? Math.round( b.inH * 100 ) / 100 : 0,
				quantity: qty(),
				decal: DECAL,
				placement: DECAL && CAR_VIEWS[ S.view ] ? S.view : 'other',
				instructions: instructionsEl ? instructionsEl.value : '',
				proof_requested: !! ( proofEl && proofEl.checked ),
				// Enhanced: print the enhanced copy, keep the customer's original too.
				uploads: [ printId, uploadId, art && art.enhanced && art.original ? art.original.uploadId : 0 ].filter( Boolean ),
				design: {
					border_in: BORDERS[ S.border ],
					corner_pct: 'rounded_square' === S.shape ? S.radius : 0,
					remove_bg: !! ( art && art.hadBg && S.removeBg ),
					white_underlay: 'clear' === finish() ? !! S.underlay : false,
					width_in: b ? Math.round( b.inW * 100 ) / 100 : 0,
					height_in: b ? Math.round( b.inH * 100 ) / 100 : 0,
					preview_id: previewId || 0,
					enhanced: !! ( art && art.enhanced ),
					text: hasText() ? { lines: textLines().join( '\n' ), font: S.text.font, color: S.text.color, style: S.text.style, outline: !! S.text.outline, place: art ? S.text.place : 'over', size: S.text.size } : null,
					cut: cut
				}
			};
			return fetch( cfg.restUrl + 'custom-stickers', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json', 'X-WP-Nonce': cfg.nonce },
				body: JSON.stringify( payload )
			} ).then( function ( r ) { return r.json().then( function ( d ) { return { ok: r.ok, data: d }; } ); } );
		} ).then( function ( res ) {
			setBusy( false );
			if ( ! res.ok ) { showNote( esc( ( res.data && res.data.message ) || "Couldn't add your " + NOUN + 's. Please try again.' ), true ); return; }
			if ( ! document.getElementById( 'yp-cart-drawer' ) ) { window.location.href = res.data.checkout_url; return; }
			showNote( 'Added to your cart. Upload your next design above, or <a href="' + esc( res.data.checkout_url ) + '">go to checkout</a>.' );
			if ( instructionsEl ) { instructionsEl.value = ''; }
			if ( proofEl ) { proofEl.checked = false; }
			document.dispatchEvent( new CustomEvent( 'yp:cart-updated', { detail: { count: res.data.cart_count, drawerHtml: res.data.drawer_html } } ) );
		} ).catch( function ( err ) {
			setBusy( false );
			showNote( esc( ( err && err.message ) || "Couldn't reach the server. Please try again." ), true );
		} );
	} );

	function addedToCart( res ) {
		setBusy( false );
		if ( ! res.ok ) { showNote( esc( ( res.data && res.data.message ) || "Couldn't add your stickers. Please try again." ), true ); return false; }
		if ( ! document.getElementById( 'yp-cart-drawer' ) ) { window.location.href = res.data.checkout_url; return false; }
		document.dispatchEvent( new CustomEvent( 'yp:cart-updated', { detail: { count: res.data.cart_count, drawerHtml: res.data.drawer_html } } ) );
		return true;
	}
	/** Add a sticker sheet: every design's files, the sheet layout + preview, priced per sheet. */
	function submitSheet() {
		var st = syncSheet(), E = st.E, sz = st.sz, m = material();
		if ( ! E.length ) { showNote( 'Please upload a design for your sheet first.', true ); return; }
		if ( ! m ) { showNote( 'Please pick a material.', true ); return; }
		if ( customSizeProblem() ) { showNote( esc( customSizeProblem() ), true ); return; }
		if ( ! st.L.ok ) { showNote( 'Some stickers don’t fit on this sheet. Take a few off or pick a bigger sheet.', true ); return; }
		if ( qty() < 1 ) { showNote( 'Please choose how many sheets.', true ); return; }
		setBusy( true, 'Adding…' );
		var current = E.filter( function ( e ) { return e.current; } )[ 0 ];
		if ( current ) { current.hi = safely( function () { return hiResArt( art ); } ); }
		var curFiles = current ? designFiles() : null, curMeta = current ? designMeta( current.b ) : null;
		var saved = sheetDesigns.slice();
		Promise.all( saved.map( function ( d ) { return d.files; } ).concat( curFiles ? [ curFiles ] : [] ) ).then( function ( files ) {
			return Promise.all( [
				sheetBlob( true ).then( function ( blob ) { return blob ? postUpload( blob, 'sticker-sheet-layout.png' ) : 0; } ),
				sheetBlob( false ).then( function ( blob ) { return blob ? postUpload( blob, 'sticker-sheet-preview.png' ).catch( function () { return 0; } ) : 0; } ),
				uploadCut( safely( function () { return cutSheet( st.L.places, sz ); } ) )
			] ).then( function ( ids ) { return { files: files, layoutId: ids[ 0 ], previewId: ids[ 1 ], cut: ids[ 2 ] }; } );
		} ).then( function ( r ) {
			var designs = saved.map( function ( d, i ) {
				return Object.assign( { name: d.name, count: d.count }, d.meta, r.files[ i ] );
			} );
			if ( current ) { designs.push( Object.assign( { name: current.name, count: current.count }, curMeta, r.files[ saved.length ] ) ); }
			var uploads = [ r.layoutId ];
			designs.forEach( function ( d ) { uploads = uploads.concat( d.uploads || [] ); } );
			var sz0 = size();
			var payload = {
				size_id: sz0 ? sz0.id : 0,
				material_id: m.id,
				sticker_type: 'sheet',
				shape: designs[ designs.length - 1 ].shape,
				custom_width_in: 0,
				custom_height_in: 0,
				quantity: qty(),
				instructions: instructionsEl ? instructionsEl.value : '',
				proof_requested: !! ( proofEl && proofEl.checked ),
				uploads: uploads.filter( Boolean ),
				design: {
					border_in: designs[ 0 ].border_in,
					white_underlay: 'clear' === finish() ? !! S.underlay : false,
					width_in: sz.width_in,
					height_in: sz.height_in,
					preview_id: r.previewId || 0,
					cut: r.cut,
					sheet: { key: sz.key, layout_id: r.layoutId || 0, designs: designs }
				}
			};
			if ( ! payload.size_id ) { throw new Error( 'Please pick a size.' ); }
			return fetch( cfg.restUrl + 'custom-stickers', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json', 'X-WP-Nonce': cfg.nonce },
				body: JSON.stringify( payload )
			} ).then( function ( r2 ) { return r2.json().then( function ( d ) { return { ok: r2.ok, data: d }; } ); } );
		} ).then( function ( res ) {
			if ( ! addedToCart( res ) ) { return; }
			showNote( 'Sheet added to your cart. Start another sheet above, or <a href="' + esc( res.data.checkout_url ) + '">go to checkout</a>.' );
			sheetDesigns = [];
			S.sheet.auto = true;
			if ( instructionsEl ) { instructionsEl.value = ''; }
			if ( proofEl ) { proofEl.checked = false; }
			updateUI();
			draw();
		} ).catch( function ( err ) {
			setBusy( false );
			showNote( esc( ( err && err.message ) || "Couldn't reach the server. Please try again." ), true );
		} );
	}

	/* ---------- reorder: ?reorder=<custom order id> ---------- */
	function prefill( id ) {
		return fetch( cfg.restUrl + 'custom-orders/' + encodeURIComponent( id ), { headers: { 'X-WP-Nonce': cfg.nonce } } )
			.then( function ( r ) { return r.json().then( function ( d ) { return { ok: r.ok, data: d }; } ); } )
			.then( function ( res ) {
				var d = res.data || {};
				if ( ! res.ok || ( d.order_type && 'sticker' !== d.order_type ) ) { showNote( esc( d.message || "Couldn't load that past sticker order." ), true ); return; }
				if ( d.sticker_type && OPT.types[ d.sticker_type ] ) { setType( d.sticker_type ); }
				if ( d.shape && OPT.shapes[ d.shape ] ) { S.shape = d.shape; }
				if ( d.size_id && OPT.sizes.some( function ( s ) { return s.id === d.size_id; } ) ) { S.sizeId = d.size_id; }
				if ( d.material_id && OPT.materials.some( function ( m ) { return m.id === d.material_id && false !== m.in_stock; } ) ) { S.materialId = d.material_id; }
				if ( d.quantity ) { var q = parseInt( d.quantity, 10 ); if ( OPT.presets.indexOf( q ) !== -1 ) { S.qty = q; S.isOther = false; } else { S.otherQty = Math.max( q, minQty() ); S.isOther = true; } }
				if ( d.custom_width_in ) { S.customLong = Math.max( d.custom_width_in, d.custom_height_in || 0 ); document.getElementById( 'yp-sd-custom' ).value = S.customLong; }
				var sd = d.sticker_design || {};
				if ( sd.border_in != null ) { var bi = BORDERS.reduce( function ( best, v, i ) { return Math.abs( v - sd.border_in ) < Math.abs( BORDERS[ best ] - sd.border_in ) ? i : best; }, 0 ); S.border = bi; document.getElementById( 'yp-sd-border' ).value = bi; }
				if ( sd.corner_pct ) { S.radius = sd.corner_pct; document.getElementById( 'yp-sd-radius' ).value = sd.corner_pct; }
				if ( false === sd.white_underlay ) { S.underlay = false; document.getElementById( 'yp-sd-underlay' ).checked = false; }
				if ( d.instructions && instructionsEl ) { instructionsEl.value = d.instructions; }
				if ( sd.text && sd.text.lines ) {
					Object.keys( S.text ).forEach( function ( k ) { if ( null != sd.text[ k ] ) { S.text[ k ] = sd.text[ k ]; } } );
					document.getElementById( 'yp-sd-text' ).value = S.text.lines;
					document.getElementById( 'yp-sd-text-size' ).value = S.text.size;
					openTextPanel( true );
				}
				var a = ( d.artwork || [] )[ 0 ];
				if ( a && a.url ) {
					var kind = /pdf/.test( a.mime || '' ) ? 'pdf' : ( /svg/.test( a.mime || '' ) ? 'svg' : 'raster' );
					art = { img: null, name: a.name, uploadId: a.id, uploading: false, error: null };
					if ( 'pdf' === kind ) {
						fetch( a.url ).then( function ( r ) { return r.arrayBuffer(); } ).then( pdfToImage ).then( function ( url ) { showArt( url, a.name, 'pdf', a.id ); } ).catch( function () { showLoadError( "We couldn't preview your past file, but it's attached." ); updateUI(); } );
					} else {
						showArt( a.url, a.name, kind, a.id );
					}
				}
				updateUI();
			} )
			.catch( function () { showNote( "Couldn't load that past sticker order.", true ); } );
	}

	/* ---------- start ---------- */
	fetch( cfg.restUrl + ( DECAL ? 'car-decals/options' : 'custom-stickers/options' ) )
		.then( function ( r ) { return r.ok ? r.json() : Promise.reject( new Error( 'options' ) ); } )
		.then( function ( d ) {
			OPT.sizes = d.sizes || [];
			OPT.materials = ( d.materials || [] ).map( function ( m ) { m.finish = m.finish || 'glossy'; return m; } );
			OPT.types = d.sticker_types || {};
			OPT.shapes = d.shapes || {};
			OPT.presets = ( d.quantity_presets && d.quantity_presets.length ? d.quantity_presets : [ 10, 25, 50, 100 ] ).slice( 0, 7 );
			OPT.pricing = d.pricing || {};
			OPT.enhance = !! d.enhance;
			OPT.whiteInk = !! d.white_ink;
			if ( ! OPT.whiteInk ) { S.underlay = false; }
			if ( DECAL ) {
				S.decal = { open: !! d.open, canOrder: !! d.can_order && ! d.paused, paused: !! d.paused };
				S.customLong = 10;
				var gate = $( '[data-sd-decal-gate]' );
				if ( gate ) {
					gate.hidden = !! d.open && ! d.paused;
					gate.textContent = d.paused ? 'Orders are paused right now. Check back soon!' : ( d.can_order ? 'Only you can see Add to cart: car decals aren’t open to shoppers yet (Pricing › Car Decals).' : 'Car decals are coming soon. Have a look around, and check back shortly to order!' );
				}
				if ( ! OPT.materials.length || ! OPT.sizes.length ) { throw new Error( 'decal options' ); }
			}
			if ( ! OPT.types[ S.type ] ) { S.type = Object.keys( OPT.types )[ 0 ]; }
			if ( ! OPT.shapes[ S.shape ] ) { S.shape = Object.keys( OPT.shapes )[ 0 ]; }
			var mid = OPT.sizes.filter( function ( s ) { return ! s.is_custom; } );
			S.sizeId = ( mid[ Math.min( 1, mid.length - 1 ) ] || OPT.sizes[ 0 ] || {} ).id || 0;
			S.materialId = ( OPT.materials.filter( function ( m ) { return false !== m.in_stock; } )[ 0 ] || {} ).id || 0;
			OPT.presets = OPT.presets.filter( function ( q ) { return q >= minQty(); } );
			if ( ! OPT.presets.length ) { OPT.presets = [ minQty() ]; }
			S.otherQty = Math.max( S.otherQty, minQty() );
			S.qty = DECAL ? OPT.presets[ 0 ] : ( OPT.presets.indexOf( 50 ) !== -1 ? 50 : OPT.presets[ Math.min( 2, OPT.presets.length - 1 ) ] );
			if ( DECAL ) { S.otherQty = 4; document.getElementById( 'yp-sd-custom' ).value = S.customLong; }
			applyUrlPreset();
			renderStatic();
			bindText();
			bindSheet();
			var bc = $( '[data-sd-bottle-colors]' );
			if ( bc ) {
				bc.addEventListener( 'click', function ( e ) {
					var b = e.target.closest( '[data-sd-bottle-color]' );
					if ( ! b || ! is3dView() ) { return; }
					S.objColor[ S.view ] = b.getAttribute( 'data-sd-bottle-color' );
					renderObjColors();
					if ( obj3d ) { obj3d.setTint( objColor() ); }
				} );
			}
			statusEl.hidden = true;
			form.hidden = false;
			sizeCanvas();
			updateUI();
			draw();
			var reorder = new URLSearchParams( window.location.search ).get( 'reorder' );
			if ( reorder ) { return prefill( reorder ); }
		} )
		.catch( function () {
			statusEl.textContent = "This page couldn't be loaded. Please refresh, or contact us directly.";
			statusEl.setAttribute( 'data-state', 'error' );
		} );
} )();
