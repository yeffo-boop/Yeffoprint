/**
 * Car Decals (/car-decals/): the vehicle the decal preview sits on, drawn
 * on a canvas at true scale (inches), shared by the printed decal
 * designer (custom-sticker-form.js, decal mode) and vinyl lettering
 * (car-decal-lettering.js).
 *
 * YPCarScene.draw( ctx, W, H, { placement, body, D } ) paints the scene
 * and returns where the decal goes: { x, y, w, h } (canvas px, the area
 * it's centered in), ppi (canvas px per inch), glass (on a window or not)
 * and name. Sizes are typical for a mid-size SUV.
 */
( function () {
	'use strict';

	var BODIES = [ [ '#F2F3F5', 'White' ], [ '#B9BDC3', 'Silver' ], [ '#3A3D42', 'Gray' ], [ '#17181A', 'Black' ], [ '#9E1B22', 'Red' ], [ '#1E3D73', 'Blue' ] ];

	function shade( hex, f ) {
		var n = parseInt( hex.slice( 1 ), 16 ), c = [ n >> 16, ( n >> 8 ) & 255, n & 255 ].map( function ( v ) {
			return Math.max( 0, Math.min( 255, Math.round( f < 0 ? v * ( 1 + f ) : v + ( 255 - v ) * f ) ) );
		} );
		return 'rgb(' + c.join( ',' ) + ')';
	}
	function rr( x, X, Y, W, H, r ) {
		r = Math.max( 0, Math.min( r, W / 2, H / 2 ) );
		x.beginPath();
		x.moveTo( X + r, Y );
		x.arcTo( X + W, Y, X + W, Y + H, r );
		x.arcTo( X + W, Y + H, X, Y + H, r );
		x.arcTo( X, Y + H, X, Y, r );
		x.arcTo( X, Y, X + W, Y, r );
		x.closePath();
	}
	function glass( x, X, Y, W, H ) {
		var g = x.createLinearGradient( 0, Y, 0, Y + H );
		g.addColorStop( 0, '#3a4652' );
		g.addColorStop( 1, '#11161c' );
		return g;
	}
	function bodyFill( x, body, Y, H ) {
		var g = x.createLinearGradient( 0, Y, 0, Y + H );
		g.addColorStop( 0, shade( body, 0.18 ) );
		g.addColorStop( 0.55, body );
		g.addColorStop( 1, shade( body, -0.18 ) );
		return g;
	}

	/** Rear of an SUV, ~76″ wide: the decal goes on the rear window. */
	function rear( x, W, H, o ) {
		var vw = 92, vh = 78, s = Math.min( W / vw, H / vh ), ox = ( W - 76 * s ) / 2, gy = H - ( H - 72 * s ) / 2 + 2 * s;
		var X = function ( i ) { return ox + i * s; }, Y = function ( i ) { return gy - i * s; };
		var body = o.body, D = o.D;
		x.fillStyle = 'rgba(0,0,0,.16)';
		x.beginPath(); x.ellipse( X( 38 ), Y( 0 ), 44 * s, 3.2 * s, 0, 0, Math.PI * 2 ); x.fill();
		// tires
		x.fillStyle = '#1a1b1d';
		rr( x, X( 4 ), Y( 16 ), 11 * s, 16 * s, 2.5 * s ); x.fill();
		rr( x, X( 61 ), Y( 16 ), 11 * s, 16 * s, 2.5 * s ); x.fill();
		// body
		x.fillStyle = bodyFill( x, body, Y( 70 ), 56 * s );
		x.beginPath();
		x.moveTo( X( 9 ), Y( 44 ) );
		x.quadraticCurveTo( X( 9 ), Y( 66 ), X( 15 ), Y( 69 ) );
		x.lineTo( X( 61 ), Y( 69 ) );
		x.quadraticCurveTo( X( 67 ), Y( 66 ), X( 67 ), Y( 44 ) );
		x.lineTo( X( 74 ), Y( 42 ) ); x.lineTo( X( 75 ), Y( 16 ) ); x.lineTo( X( 1 ), Y( 16 ) ); x.lineTo( X( 2 ), Y( 42 ) );
		x.closePath(); x.fill();
		x.strokeStyle = shade( body, -0.3 ); x.lineWidth = D; x.stroke();
		// rear window 46 x 18
		var wx = X( 15 ), wy = Y( 65 ), ww = 46 * s, wh = 18 * s;
		x.fillStyle = glass( x, wx, wy, ww, wh );
		x.beginPath();
		x.moveTo( wx + 2 * s, wy ); x.lineTo( wx + ww - 2 * s, wy ); x.lineTo( wx + ww + 1.2 * s, wy + wh ); x.lineTo( wx - 1.2 * s, wy + wh ); x.closePath(); x.fill();
		x.fillStyle = 'rgba(255,255,255,.05)';
		x.beginPath(); x.moveTo( wx + 6 * s, wy + s ); x.lineTo( wx + 13 * s, wy + s ); x.lineTo( wx + 7 * s, wy + wh - s ); x.lineTo( wx, wy + wh - s ); x.closePath(); x.fill();
		// tail lights, plate, bumper
		x.fillStyle = '#a3161d';
		rr( x, X( 3 ), Y( 44 ), 9 * s, 6 * s, 1.2 * s ); x.fill();
		rr( x, X( 64 ), Y( 44 ), 9 * s, 6 * s, 1.2 * s ); x.fill();
		x.fillStyle = '#eceef1'; x.strokeStyle = '#9aa0a8';
		rr( x, X( 32 ), Y( 36 ), 12 * s, 6 * s, 0.6 * s ); x.fill(); x.stroke();
		x.fillStyle = '#2b2d31';
		rr( x, X( 0 ), Y( 24 ), 76 * s, 8 * s, 2 * s ); x.fill();
		x.fillStyle = shade( body, -0.12 );
		rr( x, X( 33 ), Y( 45.5 ), 10 * s, 1.2 * s, 0.5 * s ); x.fill();
		return { x: wx + 1 * s, y: wy + 1 * s, w: ww - 2 * s, h: wh - 2 * s, ppi: s, glass: true, name: 'rear window' };
	}

	/** Side close-up: front door of an SUV, ~44″ wide; the decal goes on the door panel. */
	function door( x, W, H, o ) {
		var vw = 84, vh = 56, s = Math.min( W / vw, H / vh ), ox = ( W - vw * s ) / 2, oy = ( H - vh * s ) / 2;
		var X = function ( i ) { return ox + i * s; }, Y = function ( i ) { return oy + ( vh - i ) * s; };
		var body = o.body, D = o.D;
		// body band
		x.fillStyle = bodyFill( x, body, Y( 34 ), 26 * s );
		x.fillRect( X( 0 ), Y( 34 ), vw * s, 26 * s );
		// glass above
		x.fillStyle = glass( x, X( 0 ), Y( 52 ), 0, 17 * s );
		x.beginPath(); x.moveTo( X( 24 ), Y( 51 ) ); x.lineTo( X( 66 ), Y( 51 ) ); x.lineTo( X( 66 ), Y( 35 ) ); x.lineTo( X( 16 ), Y( 35 ) ); x.closePath(); x.fill();
		x.fillStyle = shade( body, -0.5 );
		x.fillRect( X( 0 ), Y( 52 ), vw * s, 1.2 * s );
		x.fillRect( X( 66 ), Y( 52 ), 2 * s, 18 * s );
		// fenders, door gaps, handle, crease
		x.strokeStyle = shade( body, -0.45 ); x.lineWidth = Math.max( 1, 0.25 * s );
		x.beginPath(); x.moveTo( X( 14 ), Y( 35 ) ); x.lineTo( X( 14 ), Y( 9 ) ); x.moveTo( X( 66 ), Y( 35 ) ); x.lineTo( X( 66 ), Y( 9 ) ); x.stroke();
		x.strokeStyle = shade( body, 0.35 ); x.lineWidth = Math.max( 1, 0.2 * s );
		x.beginPath(); x.moveTo( X( 0 ), Y( 31 ) ); x.lineTo( X( vw ), Y( 31 ) ); x.stroke();
		x.fillStyle = shade( body, -0.3 );
		rr( x, X( 54 ), Y( 29.5 ), 7 * s, 1.3 * s, 0.6 * s ); x.fill();
		// rocker + wheel arches
		x.fillStyle = '#26282b';
		x.fillRect( X( 0 ), Y( 9 ), vw * s, 9 * s );
		x.fillStyle = '#1a1b1d';
		x.beginPath(); x.arc( X( 0 ), Y( 4 ), 16 * s, -Math.PI / 2, 0 ); x.lineTo( X( 0 ), Y( 4 ) ); x.closePath(); x.fill();
		x.beginPath(); x.arc( X( vw ), Y( 4 ), 16 * s, Math.PI, Math.PI * 1.5 ); x.lineTo( X( vw ), Y( 4 ) ); x.closePath(); x.fill();
		x.strokeStyle = 'rgba(0,0,0,.15)'; x.lineWidth = D;
		x.strokeRect( X( 0 ), Y( 34 ), vw * s, 25 * s );
		return { x: X( 17 ), y: Y( 28 ), w: 46 * s, h: 17 * s, ppi: s, glass: false, name: 'door' };
	}

	/** Rear bumper close-up, ~76″ wide; the decal goes on the bumper face. */
	function bumper( x, W, H, o ) {
		var vw = 80, vh = 34, s = Math.min( W / vw, H / vh ), ox = ( W - vw * s ) / 2, oy = ( H - vh * s ) / 2;
		var X = function ( i ) { return ox + i * s; }, Y = function ( i ) { return oy + ( vh - i ) * s; };
		var body = o.body;
		x.fillStyle = bodyFill( x, body, Y( 34 ), 18 * s );
		x.fillRect( X( 2 ), Y( 34 ), 76 * s, 18 * s );
		x.fillStyle = '#a3161d';
		rr( x, X( 3 ), Y( 32 ), 10 * s, 6 * s, 1.2 * s ); x.fill();
		rr( x, X( 67 ), Y( 32 ), 10 * s, 6 * s, 1.2 * s ); x.fill();
		x.fillStyle = '#eceef1'; x.strokeStyle = '#9aa0a8';
		rr( x, X( 34 ), Y( 26 ), 12 * s, 6 * s, 0.6 * s ); x.fill(); x.stroke();
		var g = x.createLinearGradient( 0, Y( 16 ), 0, Y( 4 ) );
		g.addColorStop( 0, '#3a3c40' ); g.addColorStop( 1, '#1f2023' );
		x.fillStyle = g;
		rr( x, X( 1 ), Y( 16 ), 78 * s, 12 * s, 2.5 * s ); x.fill();
		x.fillStyle = 'rgba(255,255,255,.06)';
		x.fillRect( X( 2 ), Y( 15.5 ), 76 * s, 0.8 * s );
		x.fillStyle = '#141416';
		x.fillRect( X( 6 ), Y( 4 ), 68 * s, 4 * s );
		return { x: X( 4 ), y: Y( 15 ), w: 72 * s, h: 10 * s, ppi: s, glass: false, name: 'bumper' };
	}

	var SCENES = { rear: rear, door: door, bumper: bumper };

	window.YPCarScene = {
		BODIES: BODIES,
		PLACEMENTS: [ [ 'rear', 'Rear window' ], [ 'door', 'Side door' ], [ 'bumper', 'Bumper' ] ],
		draw: function ( ctx, W, H, opts ) {
			opts = opts || {};
			var fn = SCENES[ opts.placement ] || rear;
			var bg = ctx.createLinearGradient( 0, 0, 0, H );
			bg.addColorStop( 0, '#e9eef3' );
			bg.addColorStop( 1, '#d5dbe2' );
			ctx.fillStyle = bg;
			ctx.fillRect( 0, 0, W, H );
			ctx.save();
			var zone = fn( ctx, W, H, { body: opts.body || BODIES[ 0 ][ 0 ], D: opts.D || 1 } );
			ctx.restore();
			return zone;
		}
	};
} )();
