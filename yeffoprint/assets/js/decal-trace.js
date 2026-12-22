/**
 * Decal tracing, shared by window decals (window-decals.js) and car
 * decal lettering (car-decal-lettering.js).
 *
 * YPDecalTrace.mask( canvas ) outlines a canvas's opaque area (marching
 * squares, alpha 128) as closed loops of [x, y] points in its pixels.
 * Outer edges and holes wind opposite ways, so a nonzero fill (canvas and
 * PDF default) leaves the holes open.
 *
 * YPDecalTrace.union( cmds ) redraws a line of opentype.js commands as one
 * outline. Script letters overlap where they join; cutting each letter's
 * own outline would slice through every join.
 */
( function () {
	'use strict';

	var ISO = 128;

	function area( loop ) {
		var a = 0;
		for ( var i = 0; i < loop.length; i++ ) {
			var p = loop[ i ], q = loop[ ( i + 1 ) % loop.length ];
			a += p[ 0 ] * q[ 1 ] - q[ 0 ] * p[ 1 ];
		}
		return a / 2;
	}

	/** Douglas–Peucker on a closed loop. */
	function simplify( loop, eps ) {
		if ( loop.length < 8 ) { return loop; }
		var far = 0, fd = -1, pts = loop.concat( [ loop[ 0 ] ] ), out = [ loop[ 0 ] ];
		loop.forEach( function ( p, i ) {
			var d = Math.pow( p[ 0 ] - loop[ 0 ][ 0 ], 2 ) + Math.pow( p[ 1 ] - loop[ 0 ][ 1 ], 2 );
			if ( d > fd ) { fd = d; far = i; }
		} );
		function walk( a, b ) {
			var A = pts[ a ], B = pts[ b ], dx = B[ 0 ] - A[ 0 ], dy = B[ 1 ] - A[ 1 ], len = Math.sqrt( dx * dx + dy * dy ) || 1e-9, md = 0, mi = -1;
			for ( var i = a + 1; i < b; i++ ) {
				var dist = Math.abs( dy * ( pts[ i ][ 0 ] - A[ 0 ] ) - dx * ( pts[ i ][ 1 ] - A[ 1 ] ) ) / len;
				if ( dist > md ) { md = dist; mi = i; }
			}
			if ( md > eps ) { walk( a, mi ); walk( mi, b ); } else { out.push( B ); }
		}
		walk( 0, far );
		walk( far, pts.length - 1 );
		out.pop();
		return out;
	}

	function inside( p, loop ) {
		var hit = false;
		for ( var i = 0, j = loop.length - 1; i < loop.length; j = i++ ) {
			var a = loop[ i ], b = loop[ j ];
			if ( ( a[ 1 ] > p[ 1 ] ) !== ( b[ 1 ] > p[ 1 ] ) && p[ 0 ] < ( b[ 0 ] - a[ 0 ] ) * ( p[ 1 ] - a[ 1 ] ) / ( b[ 1 ] - a[ 1 ] ) + a[ 0 ] ) { hit = ! hit; }
		}
		return hit;
	}

	/** @param {number} minArea Drop loops smaller than this many square px (specks). */
	function mask( c, minArea ) {
		var W = c.width, H = c.height, d = c.getContext( '2d' ).getImageData( 0, 0, W, H ).data;
		var GW = W + 2, GH = H + 2, v = new Uint8Array( GW * GH ), gx, gy;
		for ( gy = 0; gy < H; gy++ ) { for ( gx = 0; gx < W; gx++ ) { v[ ( gy + 1 ) * GW + gx + 1 ] = d[ ( gy * W + gx ) * 4 + 3 ]; } }
		var n1 = new Int32Array( GW * GH * 2 ).fill( -1 ), n2 = new Int32Array( GW * GH * 2 ).fill( -1 );
		function link( a, b ) {
			if ( n1[ a ] < 0 ) { n1[ a ] = b; } else { n2[ a ] = b; }
			if ( n1[ b ] < 0 ) { n1[ b ] = a; } else { n2[ b ] = a; }
		}
		for ( gy = 0; gy < GH - 1; gy++ ) {
			for ( gx = 0; gx < GW - 1; gx++ ) {
				var i = gy * GW + gx;
				var k = ( v[ i ] >= ISO ? 8 : 0 ) | ( v[ i + 1 ] >= ISO ? 4 : 0 ) | ( v[ i + GW + 1 ] >= ISO ? 2 : 0 ) | ( v[ i + GW ] >= ISO ? 1 : 0 );
				if ( ! k || 15 === k ) { continue; }
				var T = i * 2, B = ( i + GW ) * 2, L = i * 2 + 1, R = ( i + 1 ) * 2 + 1;
				switch ( k ) {
					case 1: case 14: link( L, B ); break;
					case 2: case 13: link( B, R ); break;
					case 3: case 12: link( L, R ); break;
					case 4: case 11: link( T, R ); break;
					case 6: case 9: link( T, B ); break;
					case 7: case 8: link( L, T ); break;
					case 5: link( T, R ); link( L, B ); break;
					case 10: link( L, T ); link( B, R ); break;
				}
			}
		}
		function pt( id ) {
			var cell = id >> 1, x0 = cell % GW, y0 = ( cell / GW ) | 0, a = v[ cell ], b = v[ cell + ( id & 1 ? GW : 1 ) ];
			var t = a === b ? 0.5 : ( ISO - a ) / ( b - a );
			return id & 1 ? [ x0 - 0.5, y0 - 0.5 + t ] : [ x0 - 0.5 + t, y0 - 0.5 ];
		}
		var seen = new Uint8Array( GW * GH * 2 ), loops = [];
		for ( var s = 0; s < n1.length; s++ ) {
			if ( n1[ s ] < 0 || seen[ s ] ) { continue; }
			var loop = [], prev = -1, cur = s;
			while ( cur >= 0 && ! seen[ cur ] ) {
				seen[ cur ] = 1;
				loop.push( pt( cur ) );
				var next = n1[ cur ] !== prev ? n1[ cur ] : n2[ cur ];
				prev = cur;
				cur = next;
			}
			if ( loop.length > 3 && Math.abs( area( loop ) ) > ( minArea || 6 ) ) { loops.push( simplify( loop, 0.25 ) ); }
		}
		loops.forEach( function ( l, n ) {
			var depth = 0;
			loops.forEach( function ( o, m ) { if ( m !== n && inside( l[ 0 ], o ) ) { depth++; } } );
			if ( ( area( l ) > 0 ) === ( depth % 2 === 1 ) ) { l.reverse(); }
		} );
		return loops;
	}

	/** Loops as opentype-style commands, scaled by k then moved by (dx, dy). */
	function toCommands( loops, k, dx, dy ) {
		var out = [];
		loops.forEach( function ( l ) {
			l.forEach( function ( p, i ) { out.push( { type: i ? 'L' : 'M', x: p[ 0 ] * k + dx, y: p[ 1 ] * k + dy } ); } );
			out.push( { type: 'Z' } );
		} );
		return out;
	}

	function union( cmds, bb ) {
		var w = bb.x2 - bb.x1, h = bb.y2 - bb.y1;
		if ( ! ( w > 0 && h > 0 ) ) { return cmds; }
		var s = Math.min( 2400 / w, 600 / h ), pad = 3, c = document.createElement( 'canvas' );
		c.width = Math.ceil( w * s ) + 2 * pad;
		c.height = Math.ceil( h * s ) + 2 * pad;
		var x = c.getContext( '2d' ), X = function ( v ) { return ( v - bb.x1 ) * s + pad; }, Y = function ( v ) { return ( v - bb.y1 ) * s + pad; };
		x.beginPath();
		cmds.forEach( function ( m ) {
			if ( 'M' === m.type ) { x.moveTo( X( m.x ), Y( m.y ) ); }
			else if ( 'L' === m.type ) { x.lineTo( X( m.x ), Y( m.y ) ); }
			else if ( 'C' === m.type ) { x.bezierCurveTo( X( m.x1 ), Y( m.y1 ), X( m.x2 ), Y( m.y2 ), X( m.x ), Y( m.y ) ); }
			else if ( 'Q' === m.type ) { x.quadraticCurveTo( X( m.x1 ), Y( m.y1 ), X( m.x ), Y( m.y ) ); }
			else { x.closePath(); }
		} );
		x.fill();
		return toCommands( mask( c ), 1 / s, bb.x1 - pad / s, bb.y1 - pad / s );
	}

	window.YPDecalTrace = { mask: mask, union: union, toCommands: toCommands };
} )();
