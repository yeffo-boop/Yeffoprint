/**
 * Window Decals (/window-decals/): store hours for a shop door, a logo or
 * lettering for the shop window, or both as a set.
 *
 * Everything is laid out in inches from opentype.js outlines of the fonts
 * the page shows (assets/fonts/decal/), so the preview, the picture saved
 * with the order and the cut file are the same shapes. A layout is
 * { w, h, cmds, image, minCap }: letters, rules and a one-color logo as
 * path commands, plus a printed full-color logo if there is one. Add to
 * cart posts those to window-decals/add (class-window-decals.php), which
 * checks and prices them; prices here are a preview.
 *
 * Inside-the-glass decals are white lettering only (no white ink to print
 * a backing with) and are mirrored in the print file, never here.
 */
( function () {
	'use strict';

	var cfg = window.yeffoprintWindowDecals;
	var root = document.getElementById( 'yp-window-decals' );
	if ( ! cfg || ! root ) {
		return;
	}
	var $ = function ( sel ) { return root.querySelector( sel ); };

	var FONTS = {
		serif: { t: 'Classic', file: 'fraunces-800.woff', css: 'YP Decal Serif' },
		bold: { t: 'Bold', file: 'inter-800.woff', css: 'YP Decal Bold' },
		block: { t: 'BLOCK', file: 'bebas-neue.woff', css: 'YP Decal Block' },
		tall: { t: 'TALL', file: 'anton.woff', css: 'YP Decal Tall' },
		script: { t: 'Script', file: 'pacifico.woff', css: 'YP Decal Script' }
	};
	var DAYS = [ 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun' ];
	var DAYS_FULL = [ 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday' ];
	var ALL_DAY = 'all';
	var MARGIN = 0.35, WEED = 0.25;   // match YeffoPrint_Window_Decals::MARGIN_IN, WEED_IN
	var LOGO_BLEED = 0.0625;
	var SMALL = 0.5, GAP = 0.24;      // window lettering: small line vs large, space between lines
	var STORE = 'ypWindowDecals';

	var OPT = null;
	var S = {
		tab: 'hours',       // hours | window | set
		part: 'hours',      // which one of the set is being edited
		view: 'scene', night: false,
		hours: {
			name: 'Your Shop', foot: '', showClosed: true,
			groups: [ { days: [ 0, 1, 2, 3, 4 ], from: 540, to: 1020 }, { days: [ 5 ], from: 600, to: 900 } ],
			style: 'letter', font: 'serif', color: '#FFFFFF', panel: '#141414', side: 'out', w: 12, h: 15, own: false, qty: 1, logo: null, logoMode: 'mono'
		},
		window: {
			lines: [ { text: 'Your Shop', small: false }, { text: 'What you do best', small: true } ], renamed: false, logoAt: 'top',
			style: 'letter', font: 'serif', color: '#FFFFFF', panel: '', side: 'out', w: 36, own: false, qty: 1, logo: null, logoMode: 'mono'
		}
	};
	var layouts = { hours: null, window: null };
	var fonts = {};
	var unions = {};

	var cv = $( '[data-wd-canvas]' ), ctx = cv.getContext( '2d' ), stage = $( '[data-wd-stage]' );

	function active() { return 'set' === S.tab ? S.part : S.tab; }
	function D() { return S[ active() ]; }
	function esc( v ) { var d = document.createElement( 'div' ); d.textContent = v == null ? '' : String( v ); return d.innerHTML.replace( /"/g, '&quot;' ); }
	function round2( v ) { return Math.round( v * 100 ) / 100; }
	function inches( v ) { return round2( v ) + '″'; }
	function dims( L ) { return inches( L.w ) + ' × ' + inches( L.h ); }
	function money( n ) { return '$' + n.toFixed( 2 ); }
	function dpr() { return Math.min( 2, window.devicePixelRatio || 1 ); }
	function colorName( hex ) { var c = OPT.colors.filter( function ( x ) { return x.hex === hex; } )[ 0 ]; return c ? c.name : hex; }
	function price( L ) { return L ? Math.ceil( Math.round( ( OPT.base + OPT.rate * round2( L.w ) * round2( L.h ) ) * 1e4 ) / 1e4 ) : 0; }

	/* ---------- hours as text ---------- */
	function clock( m ) {
		var h = Math.floor( m / 60 ) % 24, min = m % 60;
		return ( h % 12 || 12 ) + ( min ? ':' + ( min < 10 ? '0' : '' ) + min : '' ) + ( h < 12 ? 'am' : 'pm' );
	}
	function range( a, b ) { return a === ALL_DAY ? 'Open 24 hours' : clock( a ) + ' – ' + clock( b ); }
	/** [0,1,2,4] -> "Mon – Wed, Fri"; one day on its own is spelled out. */
	function dayText( days ) {
		var runs = [];
		days.slice().sort().forEach( function ( d ) {
			var last = runs[ runs.length - 1 ];
			if ( last && last[ 1 ] === d - 1 ) { last[ 1 ] = d; } else { runs.push( [ d, d ] ); }
		} );
		if ( 1 === days.length ) { return DAYS_FULL[ days[ 0 ] ]; }
		if ( 7 === days.length ) { return 'Every day'; }
		return runs.map( function ( r ) { return r[ 0 ] === r[ 1 ] ? DAYS[ r[ 0 ] ] : DAYS[ r[ 0 ] ] + ( r[ 1 ] - r[ 0 ] > 1 ? ' – ' : ', ' ) + DAYS[ r[ 1 ] ]; } ).join( ', ' );
	}
	function closedDays() {
		return [ 0, 1, 2, 3, 4, 5, 6 ].filter( function ( d ) { return ! S.hours.groups.some( function ( g ) { return g.days.indexOf( d ) > -1; } ); } );
	}
	function hourRows() {
		var groups = S.hours.groups.filter( function ( g ) { return g.days.length; } ).map( function ( g ) {
			var rows = [ { day: dayText( g.days ), time: range( g.from, g.to ) } ];
			if ( g.split && ALL_DAY !== g.from ) { rows.push( { day: '', time: range( g.split[ 0 ], g.split[ 1 ] ) } ); }
			return { first: Math.min.apply( null, g.days ), rows: rows };
		} );
		var closed = closedDays();
		if ( groups.length && closed.length && S.hours.showClosed ) { groups.push( { first: closed[ 0 ], rows: [ { day: dayText( closed ), time: 'Closed' } ] } ); }
		groups.sort( function ( a, b ) { return a.first - b.first; } );
		return groups.reduce( function ( all, g ) { return all.concat( g.rows ); }, [] );
	}

	/* ---------- fonts and shapes ---------- */
	function loadFont( key ) {
		if ( ! fonts[ key ] ) {
			fonts[ key ] = new Promise( function ( resolve, reject ) {
				window.opentype.load( cfg.fontsUrl + FONTS[ key ].file, function ( err, font ) {
					if ( err ) { delete fonts[ key ]; reject( err ); return; }
					font.ypKey = key;
					font.ypCap = font.charToGlyph( 'H' ).getMetrics().yMax / font.unitsPerEm;
					resolve( font );
				} );
			} );
		}
		return fonts[ key ];
	}
	/** One line of text at 1 em = 1 unit: { cmds, bb, w, h }, or null when it draws nothing. */
	function outline( font, text ) {
		text = text.trim();
		if ( ! text ) { return null; }
		var path = font.getPath( text, 0, 0, 1, { kerning: true } ), bb = path.getBoundingBox();
		if ( ! isFinite( bb.x1 ) || bb.x2 - bb.x1 <= 0 ) { return null; }
		var cmds = path.commands;
		// Script letters overlap where they join: cut them as one outline.
		if ( 'script' === font.ypKey ) { cmds = unions[ text ] || ( unions[ text ] = window.YPDecalTrace.union( cmds, bb ) ); }
		return { cmds: cmds, bb: bb, w: bb.x2 - bb.x1, h: bb.y2 - bb.y1 };
	}
	/** Characters this font can't draw. */
	function missing( font, text ) {
		return text.split( '' ).filter( function ( ch, i, all ) { return ch.trim() && font.charToGlyphIndex( ch ) < 1 && all.indexOf( ch ) === i; } );
	}
	function rect( x, y, w, h, back ) {
		var p = [ [ x, y ], [ x + w, y ], [ x + w, y + h ], [ x, y + h ] ];
		if ( back ) { p.reverse(); }
		return p.map( function ( q, i ) { return { type: i ? 'L' : 'M', x: q[ 0 ], y: q[ 1 ] }; } ).concat( { type: 'Z' } );
	}
	function roundRect( x, y, w, h, r, back ) {
		var o = r * 0.4477, X = x + w, Y = y + h;
		if ( back ) {
			return [ { type: 'M', x: x + r, y: y }, { type: 'C', x1: x + o, y1: y, x2: x, y2: y + o, x: x, y: y + r }, { type: 'L', x: x, y: Y - r }, { type: 'C', x1: x, y1: Y - o, x2: x + o, y2: Y, x: x + r, y: Y }, { type: 'L', x: X - r, y: Y }, { type: 'C', x1: X - o, y1: Y, x2: X, y2: Y - o, x: X, y: Y - r }, { type: 'L', x: X, y: y + r }, { type: 'C', x1: X, y1: y + o, x2: X - o, y2: y, x: X - r, y: y }, { type: 'Z' } ];
		}
		return [ { type: 'M', x: x + r, y: y }, { type: 'L', x: X - r, y: y }, { type: 'C', x1: X - o, y1: y, x2: X, y2: y + o, x: X, y: y + r }, { type: 'L', x: X, y: Y - r }, { type: 'C', x1: X, y1: Y - o, x2: X - o, y2: Y, x: X - r, y: Y }, { type: 'L', x: x + r, y: Y }, { type: 'C', x1: x + o, y1: Y, x2: x, y2: Y - o, x: x, y: Y - r }, { type: 'L', x: x, y: y + r }, { type: 'C', x1: x, y1: y + o, x2: x + o, y2: y, x: x + r, y: y }, { type: 'Z' } ];
	}
	/** Commands scaled by k, then moved by (dx, dy). */
	function place( cmds, k, dx, dy ) {
		return cmds.map( function ( c ) {
			var o = { type: c.type };
			if ( 'Z' === c.type ) { return o; }
			o.x = c.x * k + dx; o.y = c.y * k + dy;
			if ( null != c.x1 ) { o.x1 = c.x1 * k + dx; o.y1 = c.y1 * k + dy; }
			if ( null != c.x2 ) { o.x2 = c.x2 * k + dx; o.y2 = c.y2 * k + dy; }
			return o;
		} );
	}

	/* ---------- layouts (inches from the decal's top-left corner) ---------- */
	/** The logo in a box, as cut shapes ('mono') or a picture with its outline ('full'). */
	function addLogo( L, d, x, y, w ) {
		var k = w / d.logo.w;
		if ( 'full' === d.logoMode ) {
			L.image = { x: x, y: y, w: w, h: d.logo.h * k, cut: place( d.logo.outline, k, x, y ) };
		} else {
			L.cmds = L.cmds.concat( place( d.logo.shape, k, x, y ) );
		}
	}

	/** The hours are the point: the logo and name give up room until each row has enough. */
	function layoutHours( d, font, body ) {
		for ( var t = 1; t > 0.45; t -= 0.1 ) {
			var L = hoursAt( d, font, body, t );
			if ( L.pitch >= L.wantPitch ) { break; }
		}
		return L;
	}
	/** @param {number} t How much of their full size the logo and name get. */
	function hoursAt( d, font, body, t ) {
		var rows = hourRows();
		var u = Math.min( d.w / 120, d.h / 150 ), W = d.w / u, H = d.h / u;
		var pad = 'letter' === d.style ? 0 : 'frame' === d.style ? 11 : 10, side = Math.max( pad, ( W - 1.25 * H ) / 2 ), x1 = W - side, wide = W - 2 * side; // on a wide decal, days and times stay close enough to read across
		var L = { w: d.w, h: d.h, cmds: [], image: null, minCap: Infinity };
		var put = function ( f, o, z, x, y ) { // text in units, top-left at (x, y)
			L.cmds = L.cmds.concat( place( o.cmds, z * u, ( x - o.bb.x1 * z ) * u, ( y - o.bb.y1 * z ) * u ) );
			L.minCap = Math.min( L.minCap, f.ypCap * z * u );
		};
		var parts = [], used = 0, avail = H - 2 * pad;
		var part = function ( h, gap, draw ) { if ( parts.length ) { used += gap; } parts.push( { h: h, gap: parts.length ? gap : 0, draw: draw } ); used += h; };

		if ( d.logo ) {
			var ls = Math.min( 26 * t / d.logo.h, wide * 0.72 * t / d.logo.w ), lw = d.logo.w * ls;
			part( d.logo.h * ls, 0, function ( y ) { addLogo( L, d, ( W - lw ) / 2 * u, y * u, lw * u ); } );
		}
		// The name on one line, or two when one would come out small.
		var one = outline( font, d.name );
		if ( one ) {
			var names = [ one ], z = Math.min( 19 * t / font.ypCap * 0.7, wide / one.w ), words = d.name.trim().split( /\s+/ );
			if ( words.length > 1 && z * font.ypCap < 9.5 * t ) {
				var best = null;
				for ( var i = 1; i < words.length; i++ ) {
					var a = outline( font, words.slice( 0, i ).join( ' ' ) ), b = outline( font, words.slice( i ).join( ' ' ) );
					if ( a && b && ( ! best || Math.max( a.w, b.w ) < Math.max( best[ 0 ].w, best[ 1 ].w ) ) ) { best = [ a, b ]; }
				}
				if ( best ) { names = best; z = Math.min( 15 * t / font.ypCap * 0.7, wide / Math.max( best[ 0 ].w, best[ 1 ].w ) ); }
			}
			names.forEach( function ( n, i ) { part( n.h * z, i ? 3.5 : 6, function ( y ) { put( font, n, z, ( W - n.w * z ) / 2, y ); } ); } );
		}
		var head = outline( body, 'HOURS' ), hz = 7;
		part( head.h * hz, 7, function ( y ) {
			var hw = head.w * hz, rule = ( wide - hw ) / 2 - 5, my = y + head.h * hz / 2 - 0.55;
			put( body, head, hz, ( W - hw ) / 2, y );
			L.cmds = L.cmds.concat( place( rect( side, my, rule, 1.1 ), u, 0, 0 ), place( rect( x1 - rule, my, rule, 1.1 ), u, 0, 0 ) );
		} );
		var foot = outline( body, d.foot ), fz = foot ? Math.min( 8.5, wide / foot.w ) : 0, footH = foot ? foot.h * fz + 9 : 0;
		var texts = rows.map( function ( r ) { return [ outline( body, r.day ), outline( body, r.time ) ]; } );
		var rz = 13, cap = body.ypCap;
		texts.forEach( function ( t ) { rz = Math.min( rz, ( wide - 8 ) / ( ( t[ 0 ] ? t[ 0 ].w : 0 ) + t[ 1 ].w ) ); } );
		var room = avail - used - footH - 8, pitch = Math.min( rz * 1.9, room / Math.max( 1, rows.length ) );
		L.pitch = pitch; L.wantPitch = Math.min( 15, rz * 1.5 );
		rz = Math.max( 0.5, Math.min( rz, pitch / 1.45 ) );
		rows.forEach( function ( r, i ) {
			part( rz * cap, i ? Math.max( 0, pitch - rz * cap ) : 8, function ( y ) {
				var base = y + rz * cap; // on the baseline, so commas and "y" hang below
				[ texts[ i ][ 0 ], texts[ i ][ 1 ] ].forEach( function ( o, right ) {
					if ( o ) { put( body, o, rz, right ? x1 - o.w * rz : side, base + o.bb.y1 * rz ); }
				} );
			} );
		} );
		if ( foot ) { part( foot.h * fz, 9, function ( y ) { put( body, foot, fz, ( W - foot.w * fz ) / 2, y ); } ); }

		// Any room left opens up the gaps, so the decal fills the size it's sold at.
		var spare = Math.max( 0, avail - used ), gaps = parts.length > 1 ? parts.length - 1 : 1, y = pad;
		parts.forEach( function ( p, i ) { y += p.gap + ( i ? spare / gaps : 0 ); p.draw( y ); y += p.h; } );
		if ( 'frame' === d.style ) {
			L.cmds = L.cmds.concat( place( roundRect( 0, 0, W, H, 6 ), u, 0, 0 ), place( roundRect( 2, 2, W - 4, H - 4, 4.4, true ), u, 0, 0 ) );
		}
		L.tooFull = used > avail + 0.5 || room < 1;
		return L;
	}

	function layoutWindow( d, font ) {
		var y = 0, w = 0, rows = [], last = 0;
		d.lines.forEach( function ( l ) {
			var o = outline( font, l.text ), em = l.small ? SMALL : 1;
			if ( ! o ) { return; }
			if ( rows.length ) { y += GAP * Math.max( em, last ); }
			rows.push( { o: o, em: em, y: y } );
			y += o.h * em; w = Math.max( w, o.w * em ); last = em;
		} );
		if ( ! rows.length && ! d.logo ) { return null; }
		// Logo above the text (as tall as 1.6 large lines) or left of it (as tall as the text).
		var tx = 0, ty = 0, W = w, H = y, box = null;
		if ( d.logo ) {
			if ( ! rows.length ) { box = { x: 0, y: 0, w: d.logo.w }; W = d.logo.w; H = d.logo.h; }
			else if ( 'left' === d.logoAt ) {
				var lh = Math.max( y, 0.8 ), lw = d.logo.w * lh / d.logo.h;
				box = { x: 0, y: ( Math.max( lh, y ) - lh ) / 2, w: lw }; tx = lw + 0.35; ty = ( lh - y ) / 2; W = tx + w; H = lh;
			} else {
				var s = Math.min( 1.6 / d.logo.h, w / d.logo.w );
				box = { x: ( w - d.logo.w * s ) / 2, y: 0, w: d.logo.w * s }; ty = d.logo.h * s + 0.3; H = ty + y;
			}
		}
		var k = d.w / W, L = { w: d.w, h: H * k, cmds: [], image: null, minCap: Infinity };
		if ( box ) { addLogo( L, d, box.x * k, box.y * k, box.w * k ); }
		rows.forEach( function ( r ) {
			L.cmds = L.cmds.concat( place( r.o.cmds, r.em * k, ( tx + ( w - r.o.w * r.em ) / 2 - r.o.bb.x1 * r.em ) * k, ( ty + r.y - r.o.bb.y1 * r.em ) * k ) );
			L.minCap = Math.min( L.minCap, font.ypCap * r.em * k );
		} );
		return L;
	}

	/** Why this decal can't be ordered yet, or ''. */
	function problem( kind ) {
		var d = S[ kind ], L = layouts[ kind ];
		if ( 'hours' === kind && ! hourRows().length ) { return 'Pick at least one day you’re open.'; }
		if ( ! L ) { return 'Add your text or a logo.'; }
		if ( d.badChars ) { return 'This font can’t make ' + d.badChars + '. Try another font or take it out.'; }
		var a = Math.min( L.w, L.h ), b = Math.max( L.w, L.h );
		if ( a > OPT.max_short + 0.005 || b > OPT.max_long + 0.005 ) { return 'That comes out ' + dims( L ) + '. One piece can be up to ' + OPT.max_short + '″ × ' + OPT.max_long + '″, so make it smaller' + ( 'window' === kind ? ' or put more on each line' : '' ) + ', or contact us for bigger.'; }
		if ( a < OPT.min_side - 0.005 ) { return 'That comes out ' + dims( L ) + '. Each side needs to be at least ' + OPT.min_side + '″.'; }
		if ( L.tooFull || L.minCap < ( 'panel' === d.style ? OPT.min_printed_letter : OPT.min_letter ) ) { return 'The smallest letters are too small to make well. Pick a bigger size or use less text.'; }
		return '';
	}

	/* ---------- logo ---------- */
	function canvas( w, h ) { var c = document.createElement( 'canvas' ); c.width = Math.max( 1, Math.round( w ) ); c.height = Math.max( 1, Math.round( h ) ); return c; }
	/**
	 * Reads a logo file: clears a plain background, trims it, and traces it
	 * twice. 'shape' is everything that isn't background, holes included
	 * (one color); 'outline' is the picture's own edge (full color).
	 */
	function readLogo( file ) {
		return new Promise( function ( resolve, reject ) {
			var img = new Image(), url = URL.createObjectURL( file );
			img.onerror = function () { URL.revokeObjectURL( url ); reject( new Error( 'We couldn’t open that file. Please use a PNG, JPG or SVG.' ) ); };
			img.onload = function () {
				var iw = img.naturalWidth || 800, ih = img.naturalHeight || 800, k = Math.min( 1600 / Math.max( iw, ih ), /svg/.test( file.type ) ? 99 : 1 );
				var c = canvas( iw * k, ih * k ), x = c.getContext( '2d', { willReadFrequently: true } ), W = c.width, H = c.height;
				x.drawImage( img, 0, 0, W, H );
				URL.revokeObjectURL( url );
				var id = x.getImageData( 0, 0, W, H ), p = id.data, shape = canvas( W, H ), sx = shape.getContext( '2d' );
				var corners = [ 0, W - 1, ( H - 1 ) * W, H * W - 1 ].map( function ( i ) { return [ p[ i * 4 ], p[ i * 4 + 1 ], p[ i * 4 + 2 ], p[ i * 4 + 3 ] ]; } ), bg = corners[ 0 ];
				var near = function ( i, q ) { return Math.abs( p[ i * 4 ] - q[ 0 ] ) + Math.abs( p[ i * 4 + 1 ] - q[ 1 ] ) + Math.abs( p[ i * 4 + 2 ] - q[ 2 ] ) < 60; };
				var plain = corners.every( function ( q ) { return q[ 3 ] > 250 && Math.abs( q[ 0 ] - bg[ 0 ] ) + Math.abs( q[ 1 ] - bg[ 1 ] ) + Math.abs( q[ 2 ] - bg[ 2 ] ) < 40; } );
				var i, all = new Uint8ClampedArray( p );
				if ( plain ) {
					// One color: every background-colored pixel goes, so letters keep their holes.
					for ( i = 0; i < W * H; i++ ) { if ( near( i, bg ) ) { all[ i * 4 + 3 ] = 0; } }
					// Full color: only the background that touches the edge goes.
					var seen = new Uint8Array( W * H ), queue = [];
					var visit = function ( q ) { if ( ! seen[ q ] && near( q, bg ) ) { seen[ q ] = 1; queue.push( q ); } };
					for ( i = 0; i < W; i++ ) { visit( i ); visit( ( H - 1 ) * W + i ); }
					for ( i = 0; i < H; i++ ) { visit( i * W ); visit( i * W + W - 1 ); }
					while ( queue.length ) {
						var q = queue.pop(), qx = q % W;
						p[ q * 4 + 3 ] = 0;
						if ( qx ) { visit( q - 1 ); }
						if ( qx < W - 1 ) { visit( q + 1 ); }
						if ( q >= W ) { visit( q - W ); }
						if ( q < W * ( H - 1 ) ) { visit( q + W ); }
					}
					x.putImageData( id, 0, 0 );
				}
				if ( ! plain ) {
					// White parts of a colored logo become holes too; an all-light logo stays whole.
					var solid = 0, white = [];
					for ( i = 0; i < W * H; i++ ) { if ( p[ i * 4 + 3 ] > 127 ) { solid++; if ( near( i, [ 255, 255, 255 ] ) ) { white.push( i ); } } }
					if ( white.length < solid * 0.6 ) { white.forEach( function ( q ) { all[ q * 4 + 3 ] = 0; } ); }
				}
				sx.putImageData( new ImageData( all, W, H ), 0, 0 );
				var x0 = W, y0 = H, x1 = -1, y1 = -1;
				for ( i = 0; i < W * H; i++ ) { if ( p[ i * 4 + 3 ] > 127 ) { var px = i % W, py = ( i / W ) | 0; x0 = Math.min( x0, px ); x1 = Math.max( x1, px ); y0 = Math.min( y0, py ); y1 = Math.max( y1, py ); } }
				if ( x1 - x0 < 8 || y1 - y0 < 8 ) { reject( new Error( 'That file looks empty. Please try another one.' ) ); return; }
				var w = x1 - x0 + 1, h = y1 - y0 + 1, trim = function ( src ) { var t = canvas( w, h ); t.getContext( '2d' ).drawImage( src, -x0, -y0 ); return t; };
				var art = trim( c ), speck = w * h * 0.0002; // specks this small can't be weeded
				var sh = window.YPDecalTrace.mask( trim( shape ), speck ), ol = window.YPDecalTrace.mask( art, speck );
				if ( ! sh.length || ! ol.length ) { reject( new Error( 'We couldn’t find a clear shape in that file. A logo on a transparent or plain background works best.' ) ); return; }
				resolve( {
					name: file.name, file: file, art: art, w: w, h: h, lowRes: ! /svg/.test( file.type ) && Math.max( iw, ih ) < 600, busy: sh.length > 150,
					// A traced edge can sit half a pixel out; keep it inside the logo's box.
					shape: clampTo( window.YPDecalTrace.toCommands( sh, 1, 0.5, 0.5 ), w, h ), outline: clampTo( window.YPDecalTrace.toCommands( ol, 1, 0.5, 0.5 ), w, h )
				} );
			};
			img.src = url;
		} );
	}
	function clampTo( cmds, w, h ) {
		return cmds.map( function ( c ) { return 'Z' === c.type ? c : { type: c.type, x: Math.max( 0, Math.min( w, c.x ) ), y: Math.max( 0, Math.min( h, c.y ) ) }; } );
	}
	/** The full-color logo to print: its edge colors smeared outward for bleed, on the panel color (or bare white vinyl). */
	function logoPrint( d, L ) {
		var ppi = d.logo.w / L.image.w, s = Math.min( 1, 400 / ppi ), b = Math.ceil( LOGO_BLEED * ppi * s ), w = Math.round( d.logo.w * s ), h = Math.round( d.logo.h * s );
		var c = canvas( w + 2 * b, h + 2 * b ), x = c.getContext( '2d' );
		x.fillStyle = 'panel' === d.style ? d.panel : '#ffffff';
		x.fillRect( 0, 0, c.width, c.height );
		if ( 'panel' !== d.style ) {
			for ( var r = b; r > 0; r -= Math.max( 1, b / 6 ) ) {
				for ( var a = 0; a < 16; a++ ) { x.drawImage( d.logo.art, b + r * Math.cos( a * Math.PI / 8 ), b + r * Math.sin( a * Math.PI / 8 ), w, h ); }
			}
		}
		x.drawImage( d.logo.art, b, b, w, h );
		var k = L.image.w / w;
		return { canvas: c, box: [ MARGIN + L.image.x - b * k, MARGIN + L.image.y - b * k, c.width * k, c.height * k ] };
	}

	/* ---------- drawing ---------- */
	function toPath( cmds, X, Y, s ) {
		var p = new Path2D();
		cmds.forEach( function ( c ) {
			if ( 'M' === c.type ) { p.moveTo( X + c.x * s, Y + c.y * s ); }
			else if ( 'L' === c.type ) { p.lineTo( X + c.x * s, Y + c.y * s ); }
			else if ( 'C' === c.type ) { p.bezierCurveTo( X + c.x1 * s, Y + c.y1 * s, X + c.x2 * s, Y + c.y2 * s, X + c.x * s, Y + c.y * s ); }
			else if ( 'Q' === c.type ) { p.quadraticCurveTo( X + c.x1 * s, Y + c.y1 * s, X + c.x * s, Y + c.y * s ); }
			else { p.closePath(); }
		} );
		return p;
	}
	/** The decal, top-left at (X, Y), s px per inch, as it reads from the street. */
	function drawDecal( x, d, L, X, Y, s ) {
		if ( 'panel' === d.style ) {
			x.fillStyle = d.panel;
			x.fill( toPath( roundRect( 0, 0, L.w, L.h, 0.03 * Math.min( L.w, L.h ) ), X, Y, s ) );
		}
		if ( L.image ) { x.drawImage( d.logo.art, X + L.image.x * s, Y + L.image.y * s, L.image.w * s, L.image.h * s ); }
		x.fillStyle = d.color;
		x.fill( toPath( L.cmds, X, Y, s ) );
	}
	function box( x, X, Y, W, H, fill ) { x.fillStyle = fill; x.fillRect( X, Y, W, H ); }

	/** A shop seen through glass: drawn tiny, then scaled up, which blurs it. */
	function interior( x, X, Y, W, H, night, seed ) {
		var c = canvas( 64, Math.max( 24, 64 * H / W ) ), q = c.getContext( '2d' ), w = c.width, h = c.height, n = seed;
		var rnd = function () { n = n * 16807 % 2147483647; return n / 2147483647; };
		var items = [ '#e3c08c', '#c98d4d', '#f0e2c5', '#7d9b76', '#a45c3a' ];
		box( q, 0, 0, w, h, '#8a6a4e' );
		box( q, 0, h * 0.72, w, h * 0.28, '#5a4332' );
		for ( var r = 0; r < 3; r++ ) {
			var sy = h * ( 0.32 + r * 0.13 );
			for ( var ix = w * 0.06; ix < w * 0.92; ix += 3 + rnd() * 3 ) { var ih = 2 + rnd() * h * 0.06; if ( rnd() > 0.25 ) { box( q, ix, sy - ih, 1.5 + rnd() * 2.5, ih, items[ Math.floor( rnd() * 5 ) ] ); } }
			box( q, w * 0.05, sy, w * 0.9, 1, '#c08a55' );
		}
		box( q, w * 0.1, h * 0.7, w * 0.75, h * 0.3, '#6b4a33' );
		box( q, w * 0.08, h * 0.68, w * 0.79, 1.4, '#c08a55' );
		for ( var i = 0; i < 3; i++ ) {
			var lx = w * ( 0.2 + i * 0.3 ), g = q.createRadialGradient( lx, h * 0.13, 0, lx, h * 0.13, h * 0.16 );
			g.addColorStop( 0, 'rgba(255,233,189,1)' ); g.addColorStop( 0.3, 'rgba(255,202,117,.55)' ); g.addColorStop( 1, 'rgba(255,202,117,0)' );
			box( q, 0, 0, w, h * 0.4, g );
		}
		x.save();
		x.beginPath(); x.rect( X, Y, W, H ); x.clip();
		x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high';
		var m = canvas( w * 4, h * 4 ), mx = m.getContext( '2d' );
		mx.imageSmoothingQuality = 'high';
		mx.drawImage( c, 0, 0, m.width, m.height );
		x.drawImage( m, X - W * 0.02, Y - H * 0.02, W * 1.04, H * 1.04 );
		box( x, X, Y, W, H, night ? 'rgba(12,8,4,.22)' : 'rgba(14,18,22,.42)' );
		x.restore();
	}
	function glare( x, X, Y, W, H, night ) {
		x.save();
		x.beginPath(); x.rect( X, Y, W, H ); x.clip();
		var g = x.createLinearGradient( 0, Y, 0, Y + H ), a = night ? 0.3 : 1;
		g.addColorStop( 0, 'rgba(188,211,230,' + 0.22 * a + ')' ); g.addColorStop( 0.5, 'rgba(188,211,230,.03)' );
		box( x, X, Y, W, H, g );
		[ [ 0.1, 0.17, 0.1 ], [ 0.36, 0.06, 0.06 ] ].forEach( function ( b ) {
			x.fillStyle = 'rgba(255,255,255,' + b[ 2 ] * a + ')';
			x.beginPath(); x.moveTo( X + W * ( b[ 0 ] + 0.25 ), Y ); x.lineTo( X + W * ( b[ 0 ] + b[ 1 ] + 0.25 ), Y ); x.lineTo( X + W * ( b[ 0 ] + b[ 1 ] ), Y + H ); x.lineTo( X + W * b[ 0 ], Y + H ); x.fill();
		} );
		x.restore();
	}
	function pane( x, X, Y, W, H, fw, frame, night, seed, inner ) {
		box( x, X, Y, W, H, frame );
		x.strokeStyle = 'rgba(255,255,255,.12)'; x.lineWidth = dpr(); x.strokeRect( X + 0.5, Y + 0.5, W - 1, H - 1 );
		var gx = X + fw, gy = Y + fw, gw = W - 2 * fw, gh = H - 2 * fw;
		interior( x, gx, gy, gw, gh, night, seed );
		if ( inner && inner.behind ) { inner.draw(); }
		glare( x, gx, gy, gw, gh, night );
		if ( inner && ! inner.behind ) { inner.draw(); }
	}
	function pill( x, text, X, Y ) {
		var k = dpr();
		x.font = '600 ' + 12.5 * k + 'px "Geist", "Inter", sans-serif';
		x.textAlign = 'center'; x.textBaseline = 'middle';
		var w = x.measureText( text ).width + 18 * k, h = 22 * k;
		x.fillStyle = 'rgba(255,255,255,.96)';
		x.fill( toPath( roundRect( 0, 0, w, h, h / 2 ), X - w / 2, Y - h / 2, 1 ) );
		x.fillStyle = '#C2007A';
		x.fillText( text, X, Y + k );
	}

	function draw() {
		var x = ctx, W = cv.width, H = cv.height, kind = active(), d = S[ kind ], L = layouts[ kind ], k = dpr(), night = S.night, s, X, Y;
		x.clearRect( 0, 0, W, H );
		if ( 'close' === S.view ) {
			box( x, 0, 0, W, H, '#EFEDE8' );
			if ( ! L ) { return; }
			s = Math.min( W * 0.86 / ( L.w + 2 ), ( H - 60 * k ) / ( L.h + 1.6 ) ); X = ( W - L.w * s ) / 2; Y = ( H - 26 * k - L.h * s ) / 2;
			var light = 'panel' !== d.style && /^#(F|E)/.test( d.color );
			x.shadowColor = 'rgba(0,0,0,.18)'; x.shadowBlur = 14 * k;
			box( x, X - 0.6 * s, Y - 0.6 * s, ( L.w + 1.2 ) * s, ( L.h + 1.2 ) * s, light ? '#2f363b' : '#ffffff' );
			x.shadowColor = 'transparent';
			drawDecal( x, d, L, X, Y, s );
			pill( x, dims( L ), W / 2, Y + ( L.h + 0.6 ) * s + 20 * k );
			return;
		}
		var place2 = { behind: 'in' === d.side, draw: function () {
			if ( ! L ) { return; }
			x.save();
			if ( ! place2.behind ) { x.shadowColor = 'rgba(0,0,0,.4)'; x.shadowBlur = 3 * k; x.shadowOffsetY = k; }
			drawDecal( x, d, L, X, Y, s );
			x.restore();
		} };
		var dw = L ? L.w : 12, dh = L ? L.h : 15, frame = night ? '#14181a' : '#262c2c';
		if ( 'hours' === kind ) {
			// A 36″ door between two windows, decal at eye level.
			s = Math.min( W / 44, ( H - 40 * k ) / ( dh + 6 ), ( H - 40 * k ) / 20 );
			X = ( W - dw * s ) / 2; Y = ( H - 34 * k - dh * s ) / 2;
			box( x, 0, 0, W, H, night ? '#1b2222' : '#33403f' );
			var door = ( W - 36 * s ) / 2;
			pane( x, door - 61 * s, -20 * s, 60 * s, H + 40 * s, 2.2 * s, '#1d2222', night, 11 );
			pane( x, door + 37 * s, -20 * s, 60 * s, H + 40 * s, 2.2 * s, '#1d2222', night, 77 );
			pane( x, door, -3.5 * s - 40 * s, 36 * s, H + 80 * s, 3.5 * s, frame, night, 19, place2 );
			var hx = door + 33.6 * s, hg = x.createLinearGradient( hx, 0, hx + 1.3 * s, 0 );
			hg.addColorStop( 0, '#8d9494' ); hg.addColorStop( 0.4, '#eef1f1' ); hg.addColorStop( 1, '#6f7676' );
			x.fillStyle = hg;
			x.fill( toPath( roundRect( 0, 0, 1.3, 14, 0.64 ), hx, H * 0.55, s ) );
			x.strokeStyle = 'rgba(0,0,0,.35)'; x.lineWidth = k; x.stroke( toPath( roundRect( 0, 0, 1.3, 14, 0.64 ), hx, H * 0.55, s ) );
		} else {
			// One shop window, about 5 feet across.
			var ww = Math.max( 60, dw + 12 );
			s = Math.min( W / ( ww + 8 ), ( H - 40 * k ) / ( dh + 14 ) );
			X = ( W - dw * s ) / 2; Y = ( H - 30 * k - dh * s ) / 2;
			box( x, 0, 0, W, H, night ? '#1f1d1c' : '#5b5550' );
			box( x, 0, H - 5 * s, W, 5 * s, night ? '#121110' : '#3d3935' );
			pane( x, ( W - ww * s ) / 2, 4 * s, ww * s, H - 9 * s, 2 * s, frame, night, 23, place2 );
		}
		if ( L ) { pill( x, dims( L ), W / 2, Math.min( H - 16 * k, Y + dh * s + 24 * k ) ); }
	}
	function sizeCanvas() {
		var r = stage.getBoundingClientRect(), k = dpr();
		cv.width = Math.max( 1, Math.round( r.width * k ) );
		cv.height = Math.max( 1, Math.round( r.height * k ) );
	}

	/** Small pictures of the hours decal in each style, for the style cards. */
	function drawStyleCards() {
		root.querySelectorAll( '[data-wd-style-pic]' ).forEach( function ( c ) {
			var style = c.getAttribute( 'data-wd-style-pic' ), d = Object.assign( {}, S.hours, { style: style, w: 12, h: 15 } );
			if ( 'panel' === style && 'in' === d.side ) { d.color = '#FFFFFF'; }
			Promise.all( [ loadFont( d.font ), loadFont( 'bold' ) ] ).then( function ( f ) {
				var L = layoutHours( d, f[ 0 ], f[ 1 ] ), x = c.getContext( '2d' ), s = c.height * 0.84 / 15;
				var g = x.createLinearGradient( 0, 0, c.width, c.height );
				g.addColorStop( 0, '#4c5b60' ); g.addColorStop( 1, '#263034' );
				box( x, 0, 0, c.width, c.height, g );
				drawDecal( x, d, L, ( c.width - 12 * s ) / 2, c.height * 0.08, s );
			} );
		} );
	}

	/* ---------- layout run ---------- */
	var run = 0;
	function relayout() {
		var mine = ++run;
		save();
		return Promise.all( [ loadFont( S.hours.font ), loadFont( 'bold' ), loadFont( S.window.font ) ] ).then( function ( f ) {
			if ( mine !== run ) { return; }
			var bad = missing( f[ 0 ], S.hours.name ).concat( missing( f[ 1 ], S.hours.foot ) );
			S.hours.badChars = bad.join( ' ' );
			S.window.badChars = missing( f[ 2 ], S.window.lines.map( function ( l ) { return l.text; } ).join( '' ) ).join( ' ' );
			layouts.hours = hourRows().length ? layoutHours( S.hours, f[ 0 ], f[ 1 ] ) : null;
			layouts.window = layoutWindow( S.window, f[ 2 ] );
			draw();
			renderNumbers();
			if ( 'hours' === active() ) { drawStyleCards(); }
		} ).catch( function () { note( 'That font couldn’t load. Please pick another or refresh the page.', true ); } );
	}

	/* ---------- the form ---------- */
	function pressed( on ) { return ' aria-pressed="' + ( on ? 'true' : 'false' ) + '"'; }
	function timeOptions( value, allDay ) {
		var h = allDay ? '<option value="' + ALL_DAY + '"' + ( ALL_DAY === value ? ' selected' : '' ) + '>Open 24 hours</option>' : '';
		for ( var m = 0; m < 1440; m += 30 ) { h += '<option value="' + m + '"' + ( m === value ? ' selected' : '' ) + '>' + clock( m ) + '</option>'; }
		return h;
	}
	function step( n, title, aside, body ) {
		return '<div class="yp-sd__step"><div class="yp-sd__step-h"><span class="yp-sd__n">' + n + '</span><span class="yp-sd__step-t">' + title + '</span>' + ( aside ? '<span class="yp-sd__aside">' + aside + '</span>' : '' ) + '</div>' + body + '</div>';
	}
	function hoursHtml() {
		var closed = closedDays();
		return S.hours.groups.map( function ( g, i ) {
			return '<div class="yp-wd__group"><div class="yp-wd__days" role="group" aria-label="Days">' + DAYS.map( function ( n, di ) {
				return '<button type="button" data-wd-day="' + i + ',' + di + '" aria-label="' + DAYS_FULL[ di ] + '"' + pressed( g.days.indexOf( di ) > -1 ) + '>' + n.charAt( 0 ) + '</button>';
			} ).join( '' ) + '</div><div class="yp-wd__times"><select data-wd-time="' + i + ',from" aria-label="Opens">' + timeOptions( g.from, true ) + '</select>' +
				( ALL_DAY === g.from ? '' : '<span>to</span><select data-wd-time="' + i + ',to" aria-label="Closes">' + timeOptions( g.to ) + '</select>' ) + '</div>' +
				( g.split && ALL_DAY !== g.from ? '<div class="yp-wd__times"><select data-wd-time="' + i + ',s0" aria-label="Opens again">' + timeOptions( g.split[ 0 ] ) + '</select><span>to</span><select data-wd-time="' + i + ',s1" aria-label="Closes again">' + timeOptions( g.split[ 1 ] ) + '</select></div>' : '' ) +
				'<div class="yp-wd__links">' + ( ALL_DAY === g.from ? '' : '<button type="button" class="yp-sd__linkbtn" data-wd-split="' + i + '">' + ( g.split ? 'Take out the break' : 'We close for a break' ) + '</button>' ) +
				( S.hours.groups.length > 1 ? '<button type="button" class="yp-sd__linkbtn" data-wd-ungroup="' + i + '">Remove</button>' : '' ) + '</div></div>';
		} ).join( '' ) +
			( S.hours.groups.length < 7 && ( closed.length || S.hours.groups.some( function ( g ) { return g.days.length > 1; } ) ) ? '<button type="button" class="yp-sd__btn-ghost yp-wd__wide" data-wd-group>+ Add different hours</button>' : '' ) +
			( closed.length ? '<label class="yp-sd__inline-toggle"><input type="checkbox" data-wd-closed' + ( S.hours.showClosed ? ' checked' : '' ) + ' /> Print ' + esc( dayText( closed ) ) + ' as Closed</label>' : '' );
	}
	function logoHtml( d ) {
		var h = '<label class="yp-sd__drop yp-wd__drop"><span class="yp-sd__thumb">' + ( d.logo ? '<img alt="" src="' + d.logo.thumb + '" />' : '<b aria-hidden="true">+</b>' ) + '</span><span class="yp-sd__drop-meta"><span class="yp-sd__drop-name">' + ( d.logo ? esc( d.logo.name ) : 'Add your logo' ) + '</span><span class="yp-sd__drop-sub">' +
			( d.logo ? ( d.logo.lowRes ? 'This picture is small and may look soft. Bigger is better.' : 'Tap to swap it' ) : 'Optional. PNG, JPG or SVG, plain background is best' ) + '</span></span><input type="file" data-wd-logo accept="image/png,image/jpeg,image/svg+xml,.svg" /></label>';
		if ( d.logo ) {
			h += '<div class="yp-sd__chips" role="group" aria-label="Logo color"><button type="button" class="yp-sd__chip" data-wd-set="logoMode:mono"' + pressed( 'mono' === d.logoMode ) + '><span class="yp-sd__chip-t">One color</span><span class="yp-wd__chip-s">matches your letters</span></button>' +
				'<button type="button" class="yp-sd__chip" data-wd-set="logoMode:full"' + pressed( 'full' === d.logoMode ) + ( 'in' === d.side ? ' disabled' : '' ) + '><span class="yp-sd__chip-t">Full color</span><span class="yp-wd__chip-s">' + ( 'in' === d.side ? 'outside glass only' : 'printed as is' ) + '</span></button></div>' +
				( d.logo.busy && 'mono' === d.logoMode ? '<p class="yp-sd__hint-text">This logo has a lot of tiny pieces. ' + ( 'in' === d.side ? 'A simpler version will hold up better.' : 'Full color may look better.' ) + '</p>' : '' ) +
				'<button type="button" class="yp-sd__linkbtn yp-wd__self" data-wd-nologo>Remove logo</button>';
		}
		return h;
	}
	function swatches( key, value, skip ) {
		return '<div class="yp-sd__tdots" role="group">' + OPT.colors.filter( function ( c ) { return c.hex !== skip; } ).map( function ( c ) {
			return '<button type="button" class="yp-sd__tdot yp-wd__dot" style="background:' + esc( c.hex ) + '" data-wd-set="' + key + ':' + esc( c.hex ) + '" aria-label="' + esc( c.name ) + '" title="' + esc( c.name ) + '"' + pressed( c.hex === value ) + '></button>';
		} ).join( '' ) + '</div>';
	}
	function sidePic( inside ) {
		var x = inside ? 104 : 91;
		return '<svg viewBox="0 0 200 78" aria-hidden="true"><rect width="96" height="78" fill="#E9EEF0"/><rect x="104" width="96" height="78" fill="#F4E7D3"/><rect x="96" width="8" height="78" fill="#8FC3D8"/><rect x="' + x + '" y="12" width="5" height="50" fill="#EC008C"/><text x="46" y="70" font-size="12" text-anchor="middle" fill="#4b5559">street</text><text x="152" y="70" font-size="12" text-anchor="middle" fill="#6b5636">shop</text><circle cx="38" cy="22" r="6.5" fill="#4b5559"/><path d="M27 55c0-17 4-23 11-23s11 6 11 23z" fill="#4b5559"/></svg>';
	}
	function lookHtml( d ) {
		var fontsH = '<div class="yp-sd__chips" role="group" aria-label="Font">' + OPT.fonts.map( function ( k ) {
			return '<button type="button" class="yp-sd__chip yp-dl__font" data-wd-set="font:' + k + '"' + pressed( d.font === k ) + ' style="font-family:\'' + FONTS[ k ].css + '\',sans-serif"><span class="yp-sd__chip-t">' + FONTS[ k ].t + '</span></button>';
		} ).join( '' ) + '</div>';
		var styles = 'hours' !== active() ? '' : '<div class="yp-wd__cards" role="group" aria-label="Style">' + [ [ 'letter', 'Lettering' ], [ 'frame', 'Framed' ], [ 'panel', 'Solid panel' ] ].map( function ( s ) {
			var off = 'in' === d.side && 'panel' === s[ 0 ];
			return '<button type="button" class="yp-sd__card" data-wd-set="style:' + s[ 0 ] + '"' + pressed( d.style === s[ 0 ] ) + ( off ? ' disabled' : '' ) + '><canvas width="220" height="240" data-wd-style-pic="' + s[ 0 ] + '" aria-hidden="true"></canvas><span class="yp-sd__card-t">' + s[ 1 ] + '</span>' + ( off ? '<small>outside only</small>' : '' ) + '</button>';
		} ).join( '' ) + '</div>';
		var colors = 'in' === d.side ? '<p class="yp-sd__hint-text">Inside decals are white. <button type="button" class="yp-sd__linkbtn" data-wd-set="side:out">Put it outside</button> to pick a color.</p>' :
			( 'panel' === d.style ? '<div class="yp-sd__sub">Panel color: ' + esc( colorName( d.panel ) ) + '</div>' + swatches( 'panel', d.panel, d.color ) : '' ) +
			'<div class="yp-sd__sub">' + ( 'panel' === d.style ? 'Letter color: ' : 'Color: ' ) + esc( colorName( d.color ) ) + '</div>' + swatches( 'color', d.color, 'panel' === d.style ? d.panel : '' ) +
			( 'panel' !== d.style && dark( d.color ) ? '<p class="yp-sd__hint-text">Dark letters can be hard to read on glass. White, yellow or a solid panel stand out more.</p>' : '' );
		return styles + '<div class="yp-sd__sub">' + ( 'hours' === active() ? 'Name font' : 'Font' ) + '</div>' + fontsH + colors;
	}
	function dark( hex ) { var n = parseInt( hex.slice( 1 ), 16 ); return ( ( n >> 16 ) * 0.3 + ( ( n >> 8 ) & 255 ) * 0.59 + ( n & 255 ) * 0.11 ) < 110; }
	function sizeHtml( kind, d ) {
		var h;
		if ( 'hours' === kind ) {
			h = '<div class="yp-wd__sizes" role="group" aria-label="Size">' + OPT.hours_sizes.map( function ( z ) {
				return '<button type="button" class="yp-sd__chip" data-wd-size="' + z.w + ',' + z.h + '"' + pressed( ! d.own && d.w === z.w && d.h === z.h ) + '><span class="yp-sd__chip-t">' + esc( z.name ) + '</span><span class="yp-wd__chip-s">' + z.w + ' × ' + z.h + '″</span><b>$' + price( z ) + '</b></button>';
			} ).join( '' ) + '</div>';
			h += d.own ? '<div class="yp-sd__custom-size"><label for="yp-wd-w">Width</label><input type="number" id="yp-wd-w" data-wd-num="w" min="' + OPT.min_side + '" max="' + OPT.max_long + '" step="0.5" value="' + d.w + '" inputmode="decimal" /><label for="yp-wd-h">Height</label><input type="number" id="yp-wd-h" data-wd-num="h" min="' + OPT.min_side + '" max="' + OPT.max_long + '" step="0.5" value="' + d.h + '" inputmode="decimal" /> inches</div>' :
				'<p class="yp-sd__hint-text">Medium suits most shop doors. <button type="button" class="yp-sd__linkbtn" data-wd-own>Enter my own size</button></p>';
		} else {
			h = '<div class="yp-sd__chips" role="group" aria-label="Width">' + OPT.window_widths.filter( function ( w ) { return w <= OPT.max_long; } ).map( function ( w ) {
				return '<button type="button" class="yp-sd__chip" data-wd-size="' + w + '"' + pressed( ! d.own && d.w === w ) + '><span class="yp-sd__chip-t">' + w + '″</span></button>';
			} ).join( '' ) + '</div><div class="yp-sd__custom-size"><label for="yp-wd-w">Width</label><input type="number" id="yp-wd-w" data-wd-num="w" min="' + OPT.min_side + '" max="' + OPT.max_long + '" step="0.5" value="' + d.w + '" inputmode="decimal" /> inches</div>';
		}
		return h + '<p class="yp-sd__size-out" data-wd-size-out aria-live="polite"></p>';
	}
	function renderForm() {
		var kind = active(), d = S[ kind ], h = '', n = 1;
		if ( 'set' === S.tab ) {
			h += '<div class="yp-wd__parts" role="group" aria-label="Which decal"><button type="button" data-wd-part="hours"' + pressed( 'hours' === kind ) + '>1. Door hours</button><button type="button" data-wd-part="window"' + pressed( 'window' === kind ) + '>2. Window</button></div>';
		}
		if ( 'hours' === kind ) {
			h += step( n++, 'Your hours', 'tap the days that match', '<div class="yp-wd__groups">' + hoursHtml() + '</div>' );
			h += step( n++, 'Name and logo', '', '<input type="text" class="yp-wd__input" data-wd-text="name" maxlength="40" value="' + esc( d.name ) + '" placeholder="Business name" aria-label="Business name" autocomplete="organization" />' + logoHtml( d ) +
				'<div class="yp-sd__sub">Bottom line <span class="yp-sd__sub-note">optional</span></div><input type="text" class="yp-wd__input" data-wd-text="foot" maxlength="40" value="' + esc( d.foot ) + '" placeholder="Phone or website" aria-label="Bottom line" autocomplete="off" />' );
		} else {
			h += step( n++, 'Your text', 'up to ' + OPT.max_lines + ' lines', '<div class="yp-dl__lines">' + d.lines.map( function ( l, i ) {
				return '<div class="yp-wd__line"><input type="text" class="yp-wd__input" data-wd-line="' + i + '" maxlength="40" value="' + esc( l.text ) + '" placeholder="Line ' + ( i + 1 ) + '" aria-label="Line ' + ( i + 1 ) + '" autocomplete="off" /><button type="button" class="yp-dl__size" data-wd-small="' + i + '"' + pressed( l.small ) + '>' + ( l.small ? 'Small' : 'Large' ) + '</button>' + ( d.lines.length > 1 ? '<button type="button" class="yp-dl__rm" data-wd-rm="' + i + '" aria-label="Remove line ' + ( i + 1 ) + '">&times;</button>' : '' ) + '</div>';
			} ).join( '' ) + '</div>' + ( d.lines.length < OPT.max_lines ? '<button type="button" class="yp-sd__btn-ghost yp-wd__self" data-wd-addline>+ Add a line</button>' : '' ) );
			h += step( n++, 'Logo', 'optional', logoHtml( d ) + ( d.logo ? '<div class="yp-sd__sub">Where</div><div class="yp-sd__chips" role="group" aria-label="Logo position"><button type="button" class="yp-sd__chip" data-wd-set="logoAt:top"' + pressed( 'top' === d.logoAt ) + '><span class="yp-sd__chip-t">Above the text</span></button><button type="button" class="yp-sd__chip" data-wd-set="logoAt:left"' + pressed( 'left' === d.logoAt ) + '><span class="yp-sd__chip-t">Left of the text</span></button></div>' : '' ) );
		}
		h += step( n++, 'hours' === kind ? 'Style' : 'Font and color', '', lookHtml( d ) );
		h += step( n++, 'Which side of the glass?', '', '<div class="yp-wd__sides" role="group"><button type="button" class="yp-sd__card" data-wd-set="side:out"' + pressed( 'out' === d.side ) + '>' + sidePic( false ) + '<span class="yp-sd__card-t">Outside</span><span class="yp-wd__chip-s">Brightest. Laminated for sun and rain.</span></button><button type="button" class="yp-sd__card" data-wd-set="side:in"' + pressed( 'in' === d.side ) + '>' + sidePic( true ) + '<span class="yp-sd__card-t">Inside, white only</span><span class="yp-wd__chip-s">Safe from weather. Cut in reverse so it reads right from the street.</span></button></div><p class="yp-sd__hint-text">Tinted or mirrored glass? Pick outside. Inside decals look dim through tint.</p>' );
		h += step( n++, 'Size', 'hours' === kind ? 'width × height' : 'height follows your design', sizeHtml( kind, d ) );
		h += '<div class="yp-sd__step"><div class="yp-wd__qty"><span class="yp-sd__step-t">How many?</span><span class="yp-sd__step-n"><button type="button" data-wd-q="-1" aria-label="One fewer">−</button><output data-wd-qty></output><button type="button" data-wd-q="1" aria-label="One more">+</button></span></div></div>';
		$( '[data-wd-form-steps]' ).innerHTML = h;
		$( '[data-wd-scene-name]' ).textContent = 'hours' === kind ? 'On a door' : 'On a window';
		root.querySelectorAll( '[role="tab"]' ).forEach( function ( t ) { var on = t.getAttribute( 'data-wd-tab' ) === S.tab; t.setAttribute( 'aria-selected', String( on ) ); t.tabIndex = on ? 0 : -1; } );
		renderNumbers();
		if ( 'hours' === kind ) { drawStyleCards(); }
	}

	function kinds() { return 'set' === S.tab ? [ 'hours', 'window' ] : [ S.tab ]; }
	function onSecondStep() { return 'set' !== S.tab || 'window' === S.part; }
	function renderNumbers() {
		var rows = '', total = 0, set = 'set' === S.tab, d = D(), L = layouts[ active() ], out = $( '[data-wd-size-out]' ), prob = problem( active() );
		kinds().forEach( function ( k ) {
			var q = S[ k ].qty, sub = price( layouts[ k ] ) * q;
			total += sub;
			rows += '<div class="yp-sd__sum-row"><span>' + ( 'hours' === k ? 'Store hours decal' : 'Window decal' ) + ( layouts[ k ] ? ', ' + dims( layouts[ k ] ) : '' ) + ( q > 1 ? ' × ' + q : '' ) + '</span><span>' + money( sub ) + '</span></div>';
		} );
		if ( set && OPT.set_discount > 0 && layouts.hours && layouts.window ) {
			var off = OPT.set_discount * Math.min( S.hours.qty, S.window.qty );
			total -= off;
			rows += '<div class="yp-sd__sum-row yp-wd__save"><span>Door + window set savings</span><span>−' + money( off ) + '</span></div>';
		}
		$( '[data-wd-sum]' ).innerHTML = rows;
		root.querySelectorAll( '[data-wd-total]' ).forEach( function ( el ) { el.textContent = money( total ); } );
		$( '[data-wd-m-sub]' ).textContent = set ? 'door + window' : ( L ? dims( L ) + ', ' + ( 'in' === d.side ? 'inside' : 'outside' ) : '' );
		root.querySelectorAll( '[data-wd-submit]' ).forEach( function ( b ) { if ( ! busy ) { b.textContent = ! onSecondStep() ? 'Next: the window' : set ? 'Add both to cart' : 'Add to cart'; } } );
		var qty = $( '[data-wd-qty]' );
		if ( qty ) { qty.textContent = d.qty; $( '[data-wd-q="-1"]' ).disabled = d.qty < 2; }
		if ( out ) {
			out.innerHTML = prob ? '<span class="yp-sd__size-err">' + esc( prob ) + '</span>' : L ? 'Your decal: <b>' + dims( L ) + '</b>, $' + price( L ) + '. Smallest letters ' + ( isFinite( L.minCap ) ? inches( L.minCap ) + ' tall.' : 'none.' ) : '';
		}
		$( '[data-wd-set-hint]' ).hidden = set || ! ( OPT.set_discount > 0 );
	}

	/* ---------- form events (one listener each; the steps are redrawn) ---------- */
	function applyRules( d ) {
		if ( 'in' === d.side ) {
			d.color = '#FFFFFF'; d.logoMode = 'mono';
			if ( 'panel' === d.style ) { d.style = 'letter'; }
		}
		if ( 'panel' === d.style && d.panel === d.color ) { d.color = '#FFFFFF' === d.panel ? '#141414' : '#FFFFFF'; }
	}
	function refresh() { applyRules( D() ); renderForm(); relayout(); }
	function attr( e, name ) { var el = e.target.closest( '[' + name + ']' ); return el ? el.getAttribute( name ) : null; }

	root.addEventListener( 'click', function ( e ) {
		if ( ! OPT ) { return; }
		var v, d = D(), H = S.hours, g;
		if ( ( v = attr( e, 'data-wd-tab' ) ) ) { showTab( v ); }
		else if ( ( v = attr( e, 'data-wd-part' ) ) ) { S.part = v; refresh(); }
		else if ( ( v = attr( e, 'data-wd-view' ) ) ) { S.view = v; pressAll( 'data-wd-view', v ); draw(); }
		else if ( ( v = attr( e, 'data-wd-light' ) ) ) { S.night = 'night' === v; pressAll( 'data-wd-light', v ); draw(); }
		else if ( ( v = attr( e, 'data-wd-day' ) ) ) {
			var p = v.split( ',' ), gi = +p[ 0 ], day = +p[ 1 ], had = H.groups[ gi ].days.indexOf( day ) > -1;
			H.groups.forEach( function ( x ) { x.days = x.days.filter( function ( q ) { return q !== day; } ); } ); // a day belongs to one set of hours
			if ( ! had ) { H.groups[ gi ].days.push( day ); }
			H.groups[ gi ].days.sort();
			refresh();
		}
		else if ( null !== ( v = attr( e, 'data-wd-split' ) ) ) {
			g = H.groups[ +v ];
			if ( g.split ) { g.to = g.split[ 1 ]; g.split = null; } else { g.split = [ 1020, Math.max( 1260, g.to ) % 1440 ]; g.to = 840; }
			refresh();
		}
		else if ( null !== ( v = attr( e, 'data-wd-ungroup' ) ) ) { H.groups.splice( +v, 1 ); refresh(); }
		else if ( null !== attr( e, 'data-wd-group' ) ) {
			var free = closedDays(), take = free[ 0 ];
			if ( null == take ) { g = H.groups.filter( function ( x ) { return x.days.length > 1; } ).pop(); take = g.days.pop(); }
			H.groups.push( { days: [ take ], from: 600, to: 960 } );
			refresh();
		}
		else if ( ( v = attr( e, 'data-wd-set' ) ) ) {
			var i = v.indexOf( ':' );
			d[ v.slice( 0, i ) ] = v.slice( i + 1 );
			refresh();
		}
		else if ( ( v = attr( e, 'data-wd-size' ) ) ) { v = v.split( ',' ); d.w = +v[ 0 ]; if ( v[ 1 ] ) { d.h = +v[ 1 ]; } d.own = false; refresh(); }
		else if ( null !== attr( e, 'data-wd-own' ) ) { d.own = true; refresh(); $( '#yp-wd-w' ).focus(); }
		else if ( ( v = attr( e, 'data-wd-q' ) ) ) { d.qty = Math.max( 1, Math.min( 100, d.qty + ( +v ) ) ); renderNumbers(); save(); }
		else if ( null !== attr( e, 'data-wd-nologo' ) ) { d.logo = null; refresh(); }
		else if ( null !== ( v = attr( e, 'data-wd-small' ) ) ) { d.lines[ +v ].small = ! d.lines[ +v ].small; refresh(); }
		else if ( null !== ( v = attr( e, 'data-wd-rm' ) ) ) { d.lines.splice( +v, 1 ); refresh(); }
		else if ( null !== attr( e, 'data-wd-addline' ) ) { d.lines.push( { text: '', small: true } ); refresh(); $( '[data-wd-line="' + ( d.lines.length - 1 ) + '"]' ).focus(); }
	} );
	root.addEventListener( 'input', function ( e ) {
		var v, d = OPT && D();
		if ( ( v = attr( e, 'data-wd-text' ) ) ) {
			d[ v ] = e.target.value;
			// The window decal starts with the same name until it's given its own.
			if ( 'name' === v && ! S.window.renamed && S.window.lines.length ) { S.window.lines[ 0 ].text = d.name; }
			relayout();
		}
		else if ( null !== ( v = attr( e, 'data-wd-line' ) ) ) { d.lines[ +v ].text = e.target.value; S.window.renamed = S.window.renamed || 0 === +v; relayout(); }
		else if ( ( v = attr( e, 'data-wd-num' ) ) ) {
			d[ v ] = Math.max( 1, Math.min( 200, round2( parseFloat( e.target.value ) || 0 ) ) ); d.own = true;
			root.querySelectorAll( '[data-wd-size]' ).forEach( function ( b ) { b.setAttribute( 'aria-pressed', 'false' ); } );
			relayout();
		}
	} );
	root.addEventListener( 'change', function ( e ) {
		var v;
		if ( ( v = attr( e, 'data-wd-time' ) ) ) {
			var p = v.split( ',' ), g = S.hours.groups[ +p[ 0 ] ], val = ALL_DAY === e.target.value ? ALL_DAY : +e.target.value;
			if ( 's0' === p[ 1 ] ) { g.split[ 0 ] = val; } else if ( 's1' === p[ 1 ] ) { g.split[ 1 ] = val; } else { g[ p[ 1 ] ] = val; }
			refresh();
		}
		else if ( null !== attr( e, 'data-wd-closed' ) ) { S.hours.showClosed = e.target.checked; relayout(); }
		else if ( null !== attr( e, 'data-wd-logo' ) && e.target.files[ 0 ] ) {
			var d = D(), file = e.target.files[ 0 ];
			if ( file.size > 10 * 1024 * 1024 ) { note( 'That file is over 10 MB. Please use a smaller one.', true ); return; }
			readLogo( file ).then( function ( logo ) {
				var t = canvas( 112 * Math.min( 1, logo.w / logo.h ), 112 * Math.min( 1, logo.h / logo.w ) );
				t.getContext( '2d' ).drawImage( logo.art, 0, 0, t.width, t.height );
				logo.thumb = t.toDataURL();
				d.logo = logo;
				clearNote();
				refresh();
			} ).catch( function ( err ) { note( err.message, true ); } );
		}
	} );
	function pressAll( name, value ) { root.querySelectorAll( '[' + name + ']' ).forEach( function ( b ) { b.setAttribute( 'aria-pressed', String( b.getAttribute( name ) === value ) ); } ); }
	function showTab( t ) {
		S.tab = t;
		if ( 'set' === t ) { S.part = 'hours'; }
		clearNote();
		refresh();
	}
	$( '[role="tablist"]' ).addEventListener( 'keydown', function ( e ) {
		if ( 'ArrowRight' !== e.key && 'ArrowLeft' !== e.key ) { return; }
		var all = [ 'hours', 'window', 'set' ];
		showTab( all[ ( all.indexOf( S.tab ) + ( 'ArrowRight' === e.key ? 1 : 2 ) ) % 3 ] );
		$( '[role="tab"][data-wd-tab="' + S.tab + '"]' ).focus();
	} );

	/* ---------- remember the design on this device (not the logo file) ---------- */
	function save() {
		try { window.localStorage.setItem( STORE, JSON.stringify( { hours: S.hours, window: S.window }, function ( k, v ) { return 'logo' === k ? null : v; } ) ); } catch ( err ) { /* private mode */ }
	}
	function restore() {
		try {
			var old = JSON.parse( window.localStorage.getItem( STORE ) || 'null' );
			if ( ! old || ! Array.isArray( old.hours.groups ) || ! Array.isArray( old.window.lines ) ) { return; }
			[ 'hours', 'window' ].forEach( function ( k ) { Object.keys( S[ k ] ).forEach( function ( f ) { if ( null != old[ k ][ f ] ) { S[ k ][ f ] = old[ k ][ f ]; } } ); } );
		} catch ( err ) { /* start fresh */ }
	}
	/** A saved design can name a color or font that's since been taken out. */
	function checkChoices( d ) {
		var has = function ( hex ) { return OPT.colors.some( function ( c ) { return c.hex === hex; } ); }, first = OPT.colors[ 0 ].hex;
		if ( ! has( d.color ) ) { d.color = has( '#FFFFFF' ) ? '#FFFFFF' : first; }
		if ( d.panel && ! has( d.panel ) ) { d.panel = OPT.colors[ OPT.colors.length - 1 ].hex; }
		if ( OPT.fonts.indexOf( d.font ) < 0 ) { d.font = OPT.fonts[ 0 ]; }
		applyRules( d );
	}

	/* ---------- add to cart ---------- */
	var busy = false, noteEl = $( '[data-wd-note]' );
	function note( html, isError ) { noteEl.hidden = false; noteEl.className = 'yp-configurator__cart-status' + ( isError ? ' is-error' : '' ); noteEl.innerHTML = isError ? esc( html ) : html; if ( isError && window.matchMedia( '(max-width: 900px)' ).matches ) { noteEl.scrollIntoView( { block: 'center' } ); } }
	function clearNote() { noteEl.hidden = true; }

	/** Commands as cut path text, inches on the print page. Quadratics become cubics. */
	function pathText( cmds ) {
		var out = [], cx = 0, cy = 0, f = function ( v ) { return String( Math.round( ( v + MARGIN ) * 1e4 ) / 1e4 ); };
		cmds.forEach( function ( c ) {
			if ( 'Z' === c.type ) { out.push( 'Z' ); return; }
			if ( 'M' === c.type || 'L' === c.type ) { out.push( c.type, f( c.x ), f( c.y ) ); }
			else if ( 'C' === c.type ) { out.push( 'C', f( c.x1 ), f( c.y1 ), f( c.x2 ), f( c.y2 ), f( c.x ), f( c.y ) ); }
			else { out.push( 'C', f( cx + 2 / 3 * ( c.x1 - cx ) ), f( cy + 2 / 3 * ( c.y1 - cy ) ), f( c.x + 2 / 3 * ( c.x1 - c.x ) ), f( c.y + 2 / 3 * ( c.y1 - c.y ) ), f( c.x ), f( c.y ) ); }
			cx = c.x; cy = c.y;
		} );
		return out.join( ' ' );
	}
	function previewCanvas( d, L ) {
		var s = Math.min( 100, 1800 / Math.max( L.w, L.h ) ), c = canvas( ( L.w + 1 ) * s, ( L.h + 1 ) * s ), x = c.getContext( '2d' );
		box( x, 0, 0, c.width, c.height, 'panel' !== d.style && ! dark( d.color ) ? '#2f363b' : '#ffffff' );
		drawDecal( x, d, L, s / 2, s / 2, s );
		return c;
	}
	function upload( blob, name ) {
		var fd = new FormData();
		fd.append( 'files[]', blob, name );
		return fetch( cfg.restUrl + 'custom-orders/uploads', { method: 'POST', headers: { 'X-WP-Nonce': cfg.nonce }, body: fd } )
			.then( function ( r ) { return r.json(); } )
			.then( function ( res ) {
				var one = res && res.files ? res.files[ 0 ] : null;
				if ( ! one || ! one.success ) { throw new Error( ( one && one.message ) || ( res && res.message ) || 'Couldn’t upload your file. Please try again.' ); }
				return one.id;
			} );
	}
	function uploadCanvas( c, name ) { return new Promise( function ( resolve ) { c.toBlob( resolve, 'image/png' ); } ).then( function ( b ) { return upload( b, name ); } ); }
	function addOne( kind ) {
		var d = S[ kind ], L = layouts[ kind ], full = L.image ? logoPrint( d, L ) : null;
		return Promise.all( [
			uploadCanvas( previewCanvas( d, L ), 'window-decal-preview.png' ),
			full ? uploadCanvas( full.canvas, 'window-decal-logo-print.png' ) : 0,
			d.logo ? upload( d.logo.file, d.logo.file.name ) : 0
		] ).then( function ( ids ) {
			return fetch( cfg.restUrl + 'window-decals/add', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json', 'X-WP-Nonce': cfg.nonce },
				body: JSON.stringify( {
					kind: kind, style: d.style, side: d.side, font: d.font, color: d.color, panel: d.panel, quantity: d.qty,
					width_in: round2( L.w ), height_in: round2( L.h ), min_letter_in: isFinite( L.minCap ) ? round2( L.minCap ) : 0,
					lines: 'hours' === kind ? [ d.name ] : d.lines.map( function ( l ) { return l.text; } ),
					rows: 'hours' === kind ? hourRows() : [], foot: d.foot || '',
					paths: pathText( L.cmds ), logo_mode: d.logo ? d.logoMode : '', logo_cut: L.image ? pathText( L.image.cut ) : '', logo_box: full ? full.box : [],
					preview_id: ids[ 0 ], logo_print_id: ids[ 1 ], logo_original_id: ids[ 2 ],
					instructions: $( '#yp-wd-notes' ).value, proof_requested: $( '#yp-wd-proof' ).checked
				} )
			} );
		} ).then( function ( r ) { return r.json().then( function ( res ) { if ( ! r.ok ) { throw new Error( res.message || 'Couldn’t add your decal. Please try again.' ); } return res; } ); } );
	}
	$( 'form' ).addEventListener( 'submit', function ( e ) {
		e.preventDefault();
		if ( busy || ! OPT ) { return; }
		if ( ! onSecondStep() ) {
			var first = problem( 'hours' );
			if ( first ) { note( first, true ); return; }
			S.part = 'window'; clearNote(); refresh(); root.scrollIntoView(); return;
		}
		if ( ! OPT.can_order || OPT.paused ) { note( OPT.paused ? 'Orders are paused right now. Check back soon!' : 'Window decals aren’t open for orders yet. Check back soon!', true ); return; }
		var list = kinds(), bad = list.filter( problem )[ 0 ], did = 0;
		if ( bad ) {
			if ( 'set' === S.tab && S.part !== bad ) { S.part = bad; refresh(); }
			note( problem( bad ), true ); return;
		}
		busy = true;
		clearNote();
		root.querySelectorAll( '[data-wd-submit]' ).forEach( function ( b ) { b.disabled = true; b.textContent = 'Adding…'; } );
		var done = function () { busy = false; root.querySelectorAll( '[data-wd-submit]' ).forEach( function ( b ) { b.disabled = false; } ); renderNumbers(); };
		list.reduce( function ( chain, k ) { return chain.then( function () { return addOne( k ); } ).then( function ( res ) { did++; return res; } ); }, Promise.resolve() ).then( function ( res ) {
			done();
			if ( ! document.getElementById( 'yp-cart-drawer' ) ) { window.location.href = res.checkout_url; return; }
			note( 'Added to your cart. Make another above, or <a href="' + esc( res.checkout_url ) + '">go to checkout</a>.' );
			document.dispatchEvent( new CustomEvent( 'yp:cart-updated', { detail: { count: res.cart_count, drawerHtml: res.drawer_html } } ) );
		} ).catch( function ( err ) {
			done();
			note( ( did ? 'Your hours decal is in the cart, but the window decal didn’t go in. Add it from the Logo or lettering tab and the set savings still apply. ' : '' ) + ( err.message || 'Couldn’t reach the server. Please try again.' ), true );
		} );
	} );

	/* ---------- start ---------- */
	fetch( cfg.restUrl + 'window-decals/options', { headers: { 'X-WP-Nonce': cfg.nonce } } )
		.then( function ( r ) { return r.ok ? r.json() : Promise.reject( new Error( 'options' ) ); } )
		.then( function ( o ) {
			if ( ! o.available ) { throw new Error( 'material' ); }
			OPT = o;
			restore();
			checkChoices( S.hours );
			checkChoices( S.window );
			var tab = new URLSearchParams( window.location.search ).get( 'tab' ), gate = $( '[data-wd-gate]' );
			if ( 'window' === tab || 'set' === tab ) { S.tab = tab; }
			gate.hidden = o.open && ! o.paused;
			gate.textContent = o.paused ? 'Orders are paused right now. Check back soon!' : o.can_order ? 'Only you can see this page: window decals aren’t open to shoppers yet (Pricing › Window Decals).' : 'Window decals are coming soon.';
			root.querySelectorAll( '[data-wd-set-save]' ).forEach( function ( el ) { el.textContent = o.set_discount > 0 ? 'save $' + o.set_discount : 'in one go'; } );
			$( '.yp-configurator__status' ).hidden = true;
			$( 'form' ).hidden = false;
			sizeCanvas();
			renderForm();
			return relayout();
		} )
		.catch( function () {
			var st = $( '.yp-configurator__status' );
			st.textContent = 'The window decal designer couldn’t be loaded. Please refresh, or contact us directly.';
			st.setAttribute( 'data-state', 'error' );
		} );
	var timer;
	window.addEventListener( 'resize', function () { clearTimeout( timer ); timer = setTimeout( function () { if ( OPT ) { sizeCanvas(); draw(); } }, 80 ); } );
} )();
