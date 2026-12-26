/**
 * Sticker packs (/sticker-packs/): thank-you & packaging, vial-top QR,
 * and candle & jar stickers, as tabs (?collection=thank-you|vial|home).
 *
 * Every design is drawn here on a canvas, in "design units" where 100
 * units = 1 inch, so the same drawing makes the card thumbnails, the
 * live preview and the print file (600 dpi PNG, transparent outside the
 * cut shape). On "Add to cart" the print file and a smaller preview are
 * uploaded through custom-orders/uploads, then sticker-packs adds the
 * line (class-sticker-packs.php). QR codes come from the site's own
 * /qr endpoint (black on white, the same encoder as label QR codes).
 *
 * Design keys and their fields match YeffoPrint_Sticker_Packs::DESIGNS.
 *
 * Vial-top QR designs ('qr' => 'short') always print one of our short
 * links (yeffodesign.com/v/CODE, class-short-links.php): the shopper picks
 * one of theirs or a new one is made when they add to cart, so they can
 * change what the code opens later in My Account › QR Links.
 */
( function () {
	'use strict';

	var cfg = window.yeffoprintStickerPacks || {};
	var root = document.getElementById( 'yp-sticker-packs' );
	if ( ! root || ! cfg.restUrl ) {
		return;
	}

	var $ = function ( sel ) { return root.querySelector( sel ); };
	var PRINT_DPI = 600;
	var SAMPLE_QR = 'https://yeffodesign.com/';
	var SANS = "'Geist', 'Inter', 'Helvetica Neue', Arial, sans-serif";
	var SCRIPT = "'Pacifico', 'Brush Script MT', cursive";
	var SERIF = "'Playfair Display', Georgia, serif";

	var TEXT_FIELDS = [ 'line', 'handle', 'shop', 'details', 'size_text' ];
	var INPUTS = { line: '#yp-sp-line', handle: '#yp-sp-handle', shop: '#yp-sp-shop', details: '#yp-sp-details', size_text: '#yp-sp-size-text', qr: '#yp-sp-qr' };
	var COPY = {
		'thank-you': {
			title: 'Thank-you', em: 'stickers.',
			lede: 'Ready-made designs in packs of 25, 50 or 100. Add your shop name, @handle, logo or a QR code, and you\u2019ll see exactly what prints. No design fee and no waiting for a proof.'
		},
		'vial': {
			title: 'Vial-top', em: 'QR stickers.',
			lede: 'Round stickers sized for vial caps: 0.5" for 2mL and 3mL vials, 0.75" for 10mL. Each QR code gets its own short link, so you can change what it opens later (a test report, your inventory, any link) without reprinting.'
		},
		'home': {
			title: 'Candle & jar', em: 'stickers.',
			lede: 'Fill in your shop name, scent or product, and you\u2019ll see exactly what prints. Packs of 25, 50 or 100, or a pantry set with your own words. No design fee and no waiting for a proof.'
		}
	};

	var opts = null;
	var state = { collection: 'thank-you', design: null, material: 0, pack: 50, line: '', handle: '', shop: '', details: '', size_text: '', color: '', qr: '', shortCode: '', shortUrl: '', logoId: 0, logoImg: null, busy: false,
		words: '', copies: 1, bundle: false, bundleQr: '', bundleSite: '' };
	// Candle fronts can bring their matching bottom safety labels along (same pack size, same shop name).
	var BUNDLE = { 'candle-front': 'candle-bottom' };
	var SHEET_DPI = 300;
	// What the shopper typed, kept per design so text meant for one design never lands on another.
	var typed = {};
	var qrCache = {};

	/* ---------------------------------------------------------------
	 * Drawing helpers (all sizes in design units)
	 * ------------------------------------------------------------- */

	/**
	 * Centered (or aligned) text that shrinks to fit maxW. Letter spacing
	 * is drawn one character at a time, so it measures the same on every
	 * browser and at every scale.
	 */
	function fitText( ctx, str, x, y, o ) {
		if ( ! str ) { return; }
		var size = o.size;
		var spacing = o.spacing || 0;
		var font = function ( s ) { return ( o.style || '' ) + ' ' + ( o.weight || 400 ) + ' ' + s + 'px ' + ( o.family || SANS ); };
		var chars = Array.from( str );
		var width = function () {
			if ( ! spacing ) { return ctx.measureText( str ).width; }
			return chars.reduce( function ( sum, ch ) { return sum + ctx.measureText( ch ).width; }, 0 ) + spacing * ( chars.length - 1 );
		};
		ctx.font = font( size );
		while ( o.maxW && width() > o.maxW && size > 6 ) {
			size -= 0.5;
			spacing = ( o.spacing || 0 ) * size / o.size;
			ctx.font = font( size );
		}
		ctx.fillStyle = o.color || '#161B2C';
		ctx.textBaseline = 'alphabetic';
		if ( ! spacing ) {
			ctx.textAlign = o.align || 'center';
			ctx.fillText( str, x, y );
			return;
		}
		ctx.textAlign = 'left';
		var cx = x - width() / 2;
		chars.forEach( function ( ch ) {
			ctx.fillText( ch, cx, y );
			cx += ctx.measureText( ch ).width + spacing;
		} );
	}

	function circle( ctx, cx, cy, r ) {
		ctx.beginPath();
		ctx.arc( cx, cy, r, 0, Math.PI * 2 );
	}

	function roundRect( ctx, x, y, w, h, r ) {
		ctx.beginPath();
		ctx.moveTo( x + r, y );
		ctx.arcTo( x + w, y, x + w, y + h, r );
		ctx.arcTo( x + w, y + h, x, y + h, r );
		ctx.arcTo( x, y + h, x, y, r );
		ctx.arcTo( x, y, x + w, y, r );
		ctx.closePath();
	}

	function heart( ctx, cx, cy, s, color ) {
		ctx.save();
		ctx.translate( cx, cy );
		ctx.scale( s, s );
		ctx.beginPath();
		ctx.moveTo( 0, -12 );
		ctx.bezierCurveTo( -12, -28, -38, -22, -34, 0 );
		ctx.bezierCurveTo( -30, 18, 0, 30, 0, 30 );
		ctx.bezierCurveTo( 0, 30, 30, 18, 34, 0 );
		ctx.bezierCurveTo( 38, -22, 12, -28, 0, -12 );
		ctx.closePath();
		ctx.fillStyle = color;
		ctx.fill();
		ctx.restore();
	}

	/** A QR code on a white tile, crisp at any scale. */
	function qrTile( ctx, img, x, y, size, radius ) {
		ctx.fillStyle = '#FFFFFF';
		roundRect( ctx, x, y, size, size, radius || 6 );
		ctx.fill();
		if ( img ) {
			var smooth = ctx.imageSmoothingEnabled;
			ctx.imageSmoothingEnabled = false;
			ctx.drawImage( img, x + 2, y + 2, size - 4, size - 4 );
			ctx.imageSmoothingEnabled = smooth;
		}
	}

	function containImage( ctx, img, x, y, w, h ) {
		var r = Math.min( w / img.width, h / img.height );
		var dw = img.width * r, dh = img.height * r;
		ctx.drawImage( img, x + ( w - dw ) / 2, y + ( h - dh ) / 2, dw, dh );
	}

	/**
	 * Text around a circle, centered at the top (reads left to right) or
	 * the bottom (also left to right, letters upright). Shrinks to fit
	 * maxAngle (radians). r is the radius of the text's middle.
	 */
	function arcText( ctx, str, cx, cy, r, o ) {
		if ( ! str ) { return; }
		var size = o.size, spacing = o.spacing || 0;
		var chars = Array.from( str );
		var font = function ( s ) { return ( o.weight || 700 ) + ' ' + s + 'px ' + ( o.family || SANS ); };
		var total = function () {
			return chars.reduce( function ( sum, ch ) { return sum + ctx.measureText( ch ).width; }, 0 ) + spacing * ( chars.length - 1 );
		};
		ctx.font = font( size );
		while ( total() / r > ( o.maxAngle || Math.PI * 0.9 ) && size > 3 ) {
			size -= 0.25;
			spacing = ( o.spacing || 0 ) * size / o.size;
			ctx.font = font( size );
		}
		var bottom = 'bottom' === o.side;
		var angle = ( bottom ? Math.PI / 2 : -Math.PI / 2 ) + ( bottom ? 1 : -1 ) * total() / r / 2;
		ctx.fillStyle = o.color || '#FFFFFF';
		ctx.textAlign = 'center';
		ctx.textBaseline = 'middle';
		chars.forEach( function ( ch ) {
			var w = ctx.measureText( ch ).width;
			var step = ( w + spacing ) / r;
			var a = angle + ( bottom ? -1 : 1 ) * ( w / 2 ) / r;
			ctx.save();
			ctx.translate( cx + r * Math.cos( a ), cy + r * Math.sin( a ) );
			ctx.rotate( a + ( bottom ? -Math.PI / 2 : Math.PI / 2 ) );
			ctx.fillText( ch, 0, 0 );
			ctx.restore();
			angle += ( bottom ? -1 : 1 ) * step;
		} );
	}

	/** A QR code with no tile, for tiny stickers where the sticker itself is the white border. */
	function qrBare( ctx, img, x, y, size ) {
		if ( ! img ) {
			ctx.fillStyle = '#E3E6EE';
			ctx.fillRect( x, y, size, size );
			return;
		}
		var smooth = ctx.imageSmoothingEnabled;
		ctx.imageSmoothingEnabled = false;
		ctx.drawImage( img, x, y, size, size );
		ctx.imageSmoothingEnabled = smooth;
	}

	/** Splits "Whipped Body Butter" into two balanced lines. */
	function twoLines( str ) {
		var words = str.split( /\s+/ ).filter( Boolean );
		if ( words.length < 2 ) { return [ str ]; }
		var best = 1, bestDiff = Infinity;
		for ( var i = 1; i < words.length; i++ ) {
			var diff = Math.abs( words.slice( 0, i ).join( ' ' ).length - words.slice( i ).join( ' ' ).length );
			if ( diff < bestDiff ) { bestDiff = diff; best = i; }
		}
		return [ words.slice( 0, best ).join( ' ' ), words.slice( best ).join( ' ' ) ];
	}

	/* ---------------------------------------------------------------
	 * The designs. f = { line, handle, qrImg, logoImg }.
	 * ------------------------------------------------------------- */

	var DRAW = {
		'thank-you': function ( ctx, f ) {
			ctx.fillStyle = '#F9E6EC'; circle( ctx, 100, 100, 100 ); ctx.fill();
			ctx.setLineDash( [ 2, 6 ] ); ctx.lineCap = 'round'; ctx.lineWidth = 2; ctx.strokeStyle = '#C2456B';
			circle( ctx, 100, 100, 86 ); ctx.stroke(); ctx.setLineDash( [] );
			fitText( ctx, 'Thank you', 100, 100, { family: SCRIPT, size: 36, color: '#C2456B', maxW: 150 } );
			fitText( ctx, ( f.line || 'For your order' ).toUpperCase(), 100, 130, { weight: 700, size: 12, spacing: 2.5, color: '#7A2E46', maxW: 132 } );
		},
		'handmade': function ( ctx, f ) {
			ctx.fillStyle = '#161B2C'; circle( ctx, 100, 100, 100 ); ctx.fill();
			heart( ctx, 100, 82, 0.9, '#E6007E' );
			fitText( ctx, 'HANDMADE', 100, 140, { weight: 800, size: 18, spacing: 1, color: '#FFFFFF', maxW: 140 } );
			fitText( ctx, f.line || 'with love', 100, 161, { size: 13, color: '#9FB3D9', maxW: 120 } );
		},
		'small-biz': function ( ctx, f ) {
			var g = ctx.createLinearGradient( 0, 0, 200, 200 );
			g.addColorStop( 0, '#A6F1FF' ); g.addColorStop( 0.35, '#E7B7FF' ); g.addColorStop( 0.65, '#FFE29A' ); g.addColorStop( 1, '#9DFFC9' );
			ctx.fillStyle = g; circle( ctx, 100, 100, 100 ); ctx.fill();
			fitText( ctx, 'SMALL', 100, 86, { weight: 800, size: 24, color: '#161B2C' } );
			fitText( ctx, 'BUSINESS', 100, 111, { weight: 800, size: 24, color: '#161B2C', maxW: 150 } );
			fitText( ctx, f.line || 'big thanks', 100, 138, { size: 14, color: '#161B2C', maxW: 130 } );
		},
		'appreciated': function ( ctx, f ) {
			ctx.fillStyle = '#F3EEE4'; circle( ctx, 100, 100, 100 ); ctx.fill();
			ctx.lineWidth = 3; ctx.strokeStyle = '#2F4A3A'; circle( ctx, 100, 100, 82 ); ctx.stroke();
			fitText( ctx, "You're", 100, 88, { family: SERIF, style: 'italic', weight: 700, size: 26, color: '#2F4A3A' } );
			fitText( ctx, 'appreciated', 100, 118, { family: SERIF, style: 'italic', weight: 700, size: 26, color: '#2F4A3A', maxW: 140 } );
			if ( f.line ) {
				fitText( ctx, f.line.toUpperCase(), 100, 146, { weight: 700, size: 10, spacing: 1.5, color: '#2F4A3A', maxW: 110 } );
			} else {
				ctx.beginPath(); ctx.moveTo( 82, 136 ); ctx.quadraticCurveTo( 100, 146, 118, 136 );
				ctx.lineWidth = 2; ctx.stroke();
			}
		},
		'review': function ( ctx, f ) {
			ctx.fillStyle = '#FFFFFF'; circle( ctx, 100, 100, 100 ); ctx.fill();
			ctx.lineWidth = 3; ctx.strokeStyle = '#2E5BD8'; circle( ctx, 100, 100, 92 ); ctx.stroke();
			fitText( ctx, 'LOVE IT?', 100, 52, { weight: 800, size: 14, spacing: 2, color: '#2E5BD8' } );
			qrTile( ctx, f.qrImg, 60, 60, 80, 4 );
			fitText( ctx, f.line || 'Scan to leave a review', 100, 160, { weight: 500, size: 13, color: '#161B2C', maxW: 120 } );
		},
		'your-shop': function ( ctx, f ) {
			ctx.fillStyle = '#0E2A47'; circle( ctx, 100, 100, 100 ); ctx.fill();
			if ( f.qrImg ) {
				qrTile( ctx, f.qrImg, 70, 34, 60, 5 );
			} else if ( f.logoImg ) {
				ctx.fillStyle = '#FFFFFF'; circle( ctx, 100, 66, 32 ); ctx.fill();
				ctx.save(); circle( ctx, 100, 66, 30 ); ctx.clip();
				containImage( ctx, f.logoImg, 76, 42, 48, 48 );
				ctx.restore();
			} else {
				heart( ctx, 100, 66, 0.75, '#7FD1FF' );
			}
			fitText( ctx, ( f.line || 'Your Shop' ).toUpperCase(), 100, 128, { weight: 800, size: 20, color: '#FFFFFF', maxW: 150 } );
			fitText( ctx, f.handle ? f.handle + ' \u00b7 thank you!' : 'thank you!', 100, 152, { size: 13, color: '#9FB3D9', maxW: 130 } );
		},
		'follow': function ( ctx, f ) {
			ctx.fillStyle = '#E6007E'; circle( ctx, 100, 100, 100 ); ctx.fill();
			fitText( ctx, 'FOLLOW US', 100, 48, { weight: 800, size: 16, spacing: 2, color: '#FFFFFF' } );
			if ( f.qrImg ) {
				qrTile( ctx, f.qrImg, 63, 58, 74, 5 );
			} else {
				fitText( ctx, '@', 100, 128, { weight: 800, size: 78, color: '#FFFFFF' } );
			}
			fitText( ctx, f.handle || '@yourshop', 100, 158, { weight: 700, size: 16, color: '#FFFFFF', maxW: 132 } );
		},
		'seal': function ( ctx, f ) {
			ctx.fillStyle = '#E6007E'; roundRect( ctx, 0, 0, 100, 300, 14 ); ctx.fill();
			ctx.save(); ctx.translate( 50, 150 ); ctx.rotate( -Math.PI / 2 );
			fitText( ctx, ( f.line || 'Open with joy' ).toUpperCase(), 0, 8, { weight: 800, size: 24, spacing: 3, color: '#FFFFFF', maxW: 250 } );
			ctx.restore();
		},
		'fragile': function ( ctx, f ) {
			ctx.fillStyle = '#FFD23F'; roundRect( ctx, 0, 0, 300, 200, 16 ); ctx.fill();
			ctx.lineWidth = 4; ctx.strokeStyle = '#161B2C'; roundRect( ctx, 12, 12, 276, 176, 10 ); ctx.stroke();
			fitText( ctx, 'FRAGILE', 150, 84, { weight: 800, size: 46, spacing: 2, color: '#161B2C', maxW: 240 } );
			fitText( ctx, 'handle with care', 150, 120, { weight: 700, size: 20, color: '#161B2C' } );
			fitText( ctx, f.line || "(there's something good inside)", 150, 152, { size: 15, color: '#161B2C', maxW: 240 } );
		},

		/* Vial tops (100 units = 1 inch, so 0.5" = 50 units). */
		'vial-qr': function ( ctx, f ) { vialQr( ctx, f, 50 ); },
		'vial-qr-lg': function ( ctx, f ) { vialQr( ctx, f, 75 ); },
		'vial-ring': function ( ctx, f ) {
			var c = f.color || '#2E5BD8';
			ctx.fillStyle = c; circle( ctx, 37.5, 37.5, 37.5 ); ctx.fill();
			ctx.fillStyle = '#FFFFFF'; circle( ctx, 37.5, 37.5, 26 ); ctx.fill();
			qrBare( ctx, f.qrImg, 37.5 - 17.5, 37.5 - 17.5, 35 );
			arcText( ctx, ( f.line || '' ).toUpperCase(), 37.5, 37.5, 31.6, { size: 7, spacing: 0.6, weight: 800, maxAngle: Math.PI * 0.82 } );
			arcText( ctx, ( f.handle || '' ).toUpperCase(), 37.5, 37.5, 31.6, { size: 6, spacing: 0.5, weight: 700, side: 'bottom', maxAngle: Math.PI * 0.7 } );
		},
		'vial-seal': function ( ctx, f ) {
			ctx.fillStyle = '#161B2C'; circle( ctx, 37.5, 37.5, 37.5 ); ctx.fill();
			ctx.fillStyle = '#FFFFFF'; circle( ctx, 37.5, 37.5, 26 ); ctx.fill();
			qrBare( ctx, f.qrImg, 37.5 - 17.5, 37.5 - 17.5, 35 );
			var text = ( f.line || 'Scan for test report' ).toUpperCase();
			arcText( ctx, text, 37.5, 37.5, 31.6, { size: 6.5, spacing: 0.6, weight: 800, color: f.color || '#F5A623', maxAngle: Math.PI * 1.1 } );
			ctx.fillStyle = f.color || '#F5A623';
			[ -1, 1 ].forEach( function ( side ) { circle( ctx, 37.5 + side * 29, 37.5 + 16, 1.6 ); ctx.fill(); } );
		},
		'vial-dot': function ( ctx, f ) { vialDot( ctx, f, 50 ); },
		'vial-dot-lg': function ( ctx, f ) { vialDot( ctx, f, 75 ); },

		/* Candle and jar. */
		'candle-front': function ( ctx, f ) {
			ctx.fillStyle = '#F3EBDD'; ctx.fillRect( 0, 0, 350, 200 );
			ctx.lineWidth = 1.5; ctx.strokeStyle = '#1E2A22'; roundRect( ctx, 11, 11, 328, 178, 8 ); ctx.stroke();
			var top = f.shop ? 1 : 0;
			if ( f.shop ) {
				fitText( ctx, f.shop.toUpperCase(), 175, 48, { weight: 700, size: 12, spacing: 4.5, color: '#1E2A22', maxW: 280 } );
				ctx.fillStyle = '#B5894B'; ctx.fillRect( 135, 60, 80, 1.5 );
			}
			fitText( ctx, f.line, 175, top ? 108 : 96, { family: SERIF, style: 'italic', weight: 700, size: 36, color: '#1E2A22', maxW: 300 } );
			if ( f.details ) { fitText( ctx, f.details.toUpperCase(), 175, top ? 136 : 128, { weight: 500, size: 11.5, spacing: 2, color: '#4A5248', maxW: 290 } ); }
			if ( f.size_text ) { fitText( ctx, f.size_text.toUpperCase(), 175, 168, { weight: 700, size: 12.5, spacing: 3, color: '#B5894B', maxW: 240 } ); }
		},
		'candle-bottom': function ( ctx, f ) {
			ctx.fillStyle = '#FFFFFF'; circle( ctx, 100, 100, 100 ); ctx.fill();
			ctx.lineWidth = 1.5; ctx.strokeStyle = '#E3E6EE'; circle( ctx, 100, 100, 94 ); ctx.stroke();
			var y = f.shop ? 38 : 30;
			if ( f.shop ) { fitText( ctx, f.shop.toUpperCase(), 100, 28, { weight: 800, size: 10, spacing: 2, color: '#161B2C', maxW: 110 } ); }
			fitText( ctx, 'CANDLE SAFETY', 100, y + 12, { weight: 800, size: 11, spacing: 1.2, color: '#161B2C', maxW: 140 } );
			var lines = f.qrImg
				? [ 'Never leave a burning candle', 'unattended. Keep away from things', 'that catch fire, children and pets.', 'Trim wick to 1/4" before each burn.' ]
				: [ 'Never leave a burning candle', 'unattended. Burn on a heat-safe', 'surface, away from drafts and', 'things that catch fire. Keep away', 'from children and pets. Trim the', 'wick to 1/4" before each burn.', 'Stop burning with 1/2" wax left.' ];
			lines.forEach( function ( l, i ) { fitText( ctx, l, 100, y + 28 + i * 11, { size: 8.6, color: '#5B6275', maxW: 160 } ); } );
			if ( f.qrImg ) { qrTile( ctx, f.qrImg, 72, y + 72, 56, 3 ); }
			if ( f.handle ) { fitText( ctx, f.handle, 100, f.qrImg ? y + 142 : 176, { weight: 700, size: 9.5, color: '#161B2C', maxW: 120 } ); }
		},
		'jar-lid': function ( ctx, f ) {
			ctx.fillStyle = '#C79A5B'; circle( ctx, 125, 125, 125 ); ctx.fill();
			ctx.fillStyle = '#D9B27A'; circle( ctx, 125, 125, 116 ); ctx.fill();
			ctx.setLineDash( [ 3, 4 ] ); ctx.lineWidth = 1.5; ctx.strokeStyle = '#7A5226';
			circle( ctx, 125, 125, 109 ); ctx.stroke(); ctx.setLineDash( [] );
			var y = f.shop ? 0 : -22;
			if ( f.shop ) { fitText( ctx, f.shop, 125, 104, { family: SCRIPT, size: 34, color: '#5A3A17', maxW: 170 } ); }
			fitText( ctx, ( f.line || '' ).toUpperCase(), 125, 150 + y, { weight: 800, size: 25, spacing: 2, color: '#5A3A17', maxW: 186 } );
			if ( f.details ) { fitText( ctx, f.details, 125, 180 + y, { weight: 500, size: 14, color: '#5A3A17', maxW: 160 } ); }
		},
		'cosmetic-lid': function ( ctx, f ) {
			ctx.fillStyle = '#161B2C'; circle( ctx, 125, 125, 125 ); ctx.fill();
			ctx.lineWidth = 2; ctx.strokeStyle = '#E6007E'; circle( ctx, 125, 125, 110 ); ctx.stroke();
			if ( f.shop ) { fitText( ctx, f.shop.toUpperCase(), 125, 84, { weight: 600, size: 12, spacing: 3.5, color: '#C9CEDB', maxW: 150 } ); }
			var lines = twoLines( f.line || '' );
			var mid = 1 === lines.length ? 136 : 122;
			lines.forEach( function ( l, i ) { fitText( ctx, l, 125, mid + i * 34, { family: SERIF, weight: 700, size: 32, color: '#FFFFFF', maxW: 186 } ); } );
			if ( f.details ) { fitText( ctx, f.details.toUpperCase(), 125, 186, { weight: 600, size: 12, spacing: 2, color: '#F5A623', maxW: 150 } ); }
		},
		'jar-front': function ( ctx, f ) {
			ctx.fillStyle = '#D8B88A'; ctx.fillRect( 0, 0, 300, 200 );
			ctx.lineWidth = 2; ctx.strokeStyle = '#4A3017'; roundRect( ctx, 10, 10, 280, 180, 8 ); ctx.stroke();
			ctx.lineWidth = 0.8; roundRect( ctx, 15, 15, 270, 170, 5 ); ctx.stroke();
			if ( f.shop ) { fitText( ctx, f.shop.toUpperCase(), 150, 48, { weight: 700, size: 11.5, spacing: 3.5, color: '#4A3017', maxW: 240 } ); }
			fitText( ctx, f.line || '', 150, f.shop ? 104 : 96, { family: SERIF, style: 'italic', weight: 700, size: 34, color: '#2E1D0C', maxW: 250 } );
			if ( f.details ) { fitText( ctx, f.details, 150, f.shop ? 132 : 126, { weight: 500, size: 13, color: '#4A3017', maxW: 240 } ); }
			if ( f.size_text ) { fitText( ctx, f.size_text.toUpperCase(), 150, 168, { weight: 800, size: 12.5, spacing: 3, color: '#4A3017', maxW: 200 } ); }
		},
		'pantry': function ( ctx, f ) {
			var c = f.color || '#161B2C';
			ctx.fillStyle = c; roundRect( ctx, 0, 0, 300, 150, 18 ); ctx.fill();
			ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(255,255,255,0.55)'; roundRect( ctx, 10, 10, 280, 130, 11 ); ctx.stroke();
			fitText( ctx, ( f.line || '' ).toUpperCase(), 150, 92, { weight: 800, size: 46, spacing: 5, color: '#FFFFFF', maxW: 250 } );
		}
	};

	/** QR-only vial top: solid color with a white rounded square for the code, as class-cap-stickers.php (no thin ring: cut drift made it lopsided). d = diameter in units. */
	function vialQr( ctx, f, d ) {
		var r = d / 2;
		ctx.fillStyle = f.color || '#E6007E'; circle( ctx, r, r, r ); ctx.fill();
		ctx.fillStyle = '#FFFFFF'; roundRect( ctx, d * 0.13, d * 0.13, d * 0.74, d * 0.74, d * 0.18 ); ctx.fill();
		var side = d * 0.64771;
		ctx.save(); ctx.clip(); // The code image's white corners stay inside the panel.
		qrBare( ctx, f.qrImg, r - side / 2, r - side / 2, side );
		ctx.restore();
	}

	function vialDot( ctx, f, d ) {
		var r = d / 2;
		ctx.fillStyle = f.color || '#14A37F'; circle( ctx, r, r, r ); ctx.fill();
		ctx.lineWidth = d * 0.02; ctx.strokeStyle = 'rgba(255,255,255,0.45)'; circle( ctx, r, r, r - d * 0.07 ); ctx.stroke();
		var hasSecond = !! f.handle;
		fitText( ctx, ( f.line || '' ).toUpperCase(), r, r + ( hasSecond ? d * 0.02 : d * 0.1 ), { weight: 800, size: d * 0.3, color: '#FFFFFF', maxW: d * 0.74 } );
		if ( hasSecond ) { fitText( ctx, f.handle, r, r + d * 0.24, { weight: 600, size: d * 0.13, color: '#FFFFFF', maxW: d * 0.66 } ); }
	}

	/** Draws a design onto a canvas sized to `pxPerInch`. Outside the cut shape stays transparent. */
	function render( canvas, design, f, pxPerInch ) {
		var w = design.w * 100, h = design.h * 100, s = pxPerInch / 100;
		canvas.width = Math.round( w * s );
		canvas.height = Math.round( h * s );
		var ctx = canvas.getContext( '2d' );
		ctx.setTransform( s, 0, 0, s, 0, 0 );
		ctx.clearRect( 0, 0, w, h );
		ctx.save();
		if ( 'circle' === design.shape ) {
			circle( ctx, w / 2, h / 2, Math.min( w, h ) / 2 );
		} else {
			roundRect( ctx, 0, 0, w, h, 14 );
		}
		ctx.clip();
		( DRAW[ design.key ] || function () {} )( ctx, f );
		ctx.restore();
	}

	/* ---------------------------------------------------------------
	 * QR codes and logo
	 * ------------------------------------------------------------- */

	function cleanUrl( raw ) {
		raw = ( raw || '' ).trim();
		if ( ! raw ) { return ''; }
		if ( ! /^https?:\/\//i.test( raw ) ) { raw = 'https://' + raw; }
		try {
			var u = new URL( raw );
			return /\./.test( u.hostname ) ? u.href : '';
		} catch ( e ) {
			return '';
		}
	}

	/**
	 * QR image for a link. tight = trim the 4-module white border to 1
	 * module, for vial tops where the sticker itself is the border and
	 * every fraction of a millimeter goes to the code.
	 */
	function loadQr( url, tight ) {
		if ( ! url ) { return Promise.resolve( null ); }
		var key = ( tight ? 't:' : '' ) + url;
		if ( qrCache[ key ] ) { return qrCache[ key ]; }
		qrCache[ key ] = fetch( cfg.restUrl + 'qr?format=svg&text=' + encodeURIComponent( url ) )
			.then( function ( r ) { if ( ! r.ok ) { throw new Error( 'qr' ); } return r.text(); } )
			.then( function ( svg ) {
				if ( tight ) {
					svg = svg.replace( /viewBox="0 0 (\d+) (\d+)"/, function ( m, w ) {
						var n = parseInt( w, 10 );
						return 'viewBox="3 3 ' + ( n - 6 ) + ' ' + ( n - 6 ) + '"';
					} );
				}
				return new Promise( function ( resolve ) {
					var img = new Image();
					img.onload = function () { resolve( img ); };
					img.onerror = function () { resolve( null ); };
					img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent( svg );
				} );
			} )
			.catch( function () { delete qrCache[ key ]; return null; } );
		return qrCache[ key ];
	}

	function postUpload( blob, name ) {
		var fd = new FormData();
		fd.append( 'files[]', blob, name );
		return fetch( cfg.restUrl + 'custom-orders/uploads', { method: 'POST', headers: { 'X-WP-Nonce': cfg.nonce }, body: fd } )
			.then( function ( r ) { return r.json().then( function ( d ) { return { ok: r.ok, data: d }; } ); } )
			.then( function ( res ) {
				var file = res.data && res.data.files ? res.data.files[ 0 ] : null;
				if ( ! res.ok || ! file || ! file.success ) { throw new Error( ( file && file.message ) || ( res.data && res.data.message ) || 'Upload failed.' ); }
				return file.id;
			} );
	}

	function canvasBlob( canvas ) {
		return new Promise( function ( resolve ) {
			if ( canvas.toBlob ) { canvas.toBlob( resolve, 'image/png' ); } else { resolve( null ); }
		} );
	}

	/* ---------------------------------------------------------------
	 * Page
	 * ------------------------------------------------------------- */

	function esc( s ) {
		return String( s ).replace( /[&<>"']/g, function ( c ) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ c ]; } );
	}
	function money( n ) { return '$' + Number( n ).toFixed( 2 ); }
	function sizeText( d ) { return 'circle' === d.shape ? d.w + '" round' : d.w + '" \u00d7 ' + d.h + '"'; }

	function designByKey( key ) {
		for ( var i = 0; i < opts.designs.length; i++ ) { if ( opts.designs[ i ].key === key ) { return opts.designs[ i ]; } }
		return null;
	}
	function material() {
		for ( var i = 0; i < opts.materials.length; i++ ) { if ( opts.materials[ i ].id === state.material ) { return opts.materials[ i ]; } }
		return null;
	}
	function fields() { return state.design ? state.design.fields || {} : {}; }
	function has( field ) { return !! fields()[ field ]; }
	function isShort() { return 'short' === fields().qr; }
	function collection( key ) {
		key = key || state.collection;
		for ( var i = 0; i < opts.collections.length; i++ ) { if ( opts.collections[ i ].key === key ) { return opts.collections[ i ]; } }
		return opts.collections[ 0 ];
	}
	function designsIn( key ) { return opts.designs.filter( function ( d ) { return d.collection === key; } ); }
	function shortLink( code ) {
		for ( var i = 0; i < opts.short_links.length; i++ ) { if ( opts.short_links[ i ].code === code ) { return opts.short_links[ i ]; } }
		return null;
	}
	function placeholder( d, field ) { return d && d.placeholders && d.placeholders[ field ] ? d.placeholders[ field ] : ''; }

	function isPersonal() {
		var d = state.design;
		if ( ! d ) { return false; }
		return !! d.personal ||
			TEXT_FIELDS.some( function ( n ) { return has( n ) && !! state[ n ].trim(); } ) ||
			( has( 'qr' ) && ! isShort() && !! cleanUrl( state.qr ) ) ||
			( has( 'logo' ) && !! state.logoId );
	}

	/** The custom sticker formula, same as YeffoPrint_Sticker_Pricing::calculate() at the design's size. */
	function formulaTotal( d, qty, m, personal ) {
		var F = opts.formula;
		if ( ! F || ! d || qty < 1 ) { return 0; }
		var area = Math.max( d.w * d.h, null != d.min_area ? d.min_area : F.min_area || 0 );
		var base = Math.round( ( F.base + F.rate * area + 1e-9 ) * 100 ) / 100;
		var tier = null;
		( F.tiers || [] ).forEach( function ( t ) { if ( qty >= t.threshold ) { tier = t; } } );
		var off = tier ? ( 'percent' === tier.type ? base * tier.value / 100 : Math.max( 0, base - tier.value ) ) : 0;
		var sized = Math.max( 0, base - off );
		// Ready-made thank-you designs: the collection's discount off the size price only.
		var premade = personal ? 0 : ( collection( d.collection ).premade_discount || 0 );
		sized -= sized * premade / 100;
		var unit = Math.max( 0, sized + ( m && m.adjust ? +m.adjust : 0 ) + ( F.type || 0 ) + ( ( F.shapes || {} )[ d.shape ] || 0 ) );
		return Math.round( unit * qty * 100 ) / 100;
	}

	/** A line's price: formula designs by size and quantity, thank-you packs from their pack prices. */
	function linePrice( d, qty, personal, m ) {
		if ( d && d.formula ) { return formulaTotal( d, qty, m, personal ); }
		return packPrice( qty, personal, m && m.specialty, d ? d.collection : '' );
	}

	function isList( d ) { d = d || state.design; return !! ( d && d.list ); }
	function wordList() {
		var p = opts.pantry || { max_words: 30, max_len: 18 };
		return state.words.split( /\r?\n/ ).map( function ( w ) { return w.trim().slice( 0, p.max_len ); } ).filter( Boolean ).slice( 0, p.max_words );
	}
	/** How many stickers the line is: the pack, or a pantry set's words × copies. */
	function quantity() { return isList() ? wordList().length * state.copies : state.pack; }
	function bundleDesign() { return state.design && BUNDLE[ state.design.key ] ? designByKey( BUNDLE[ state.design.key ] ) : null; }

	function packPrice( pack, personal, specialty, collectionKey ) {
		var p = collection( collectionKey ).prices;
		var price = ( personal ? p.personal : p.premade )[ pack ] || 0;
		if ( specialty ) { price += p.finish[ pack ] || 0; }
		return Math.round( price * 100 ) / 100;
	}

	/**
	 * The values a design is drawn with. Thumbnails use the design's
	 * sample text. The preview uses what was typed, with the sample
	 * standing in only for a required field still empty (Add to cart
	 * asks for it), so the preview shows what will print.
	 */
	function fieldValues( forThumb, design ) {
		design = design || state.design;
		var df = ( design && design.fields ) || {};
		var f = { line: '', handle: '', shop: '', details: '', size_text: '', color: '', qrImg: null, logoImg: null };
		TEXT_FIELDS.forEach( function ( n ) {
			if ( ! df[ n ] ) { return; }
			var typedValue = forThumb ? '' : state[ n ].trim();
			f[ n ] = typedValue || ( forThumb || 'required' === df[ n ] ? placeholder( design, n ) : '' );
		} );
		if ( df.color ) { f.color = forThumb ? ( design.default_color || '' ) : state.color; }
		if ( df.words ) {
			var first = forThumb ? '' : wordList()[ 0 ];
			f.line = first || String( placeholder( design, 'words' ) ).split( '\n' )[ 0 ];
		}
		if ( ! forThumb ) {
			f.logoImg = df.logo ? state.logoImg : null;
		} else if ( design && 'your-shop' === design.key ) {
			f.handle = '@yourshop';
		}
		return f;
	}

	/** The QR the preview or thumbnail shows for a design, as [url, tight]. */
	function qrFor( design, forThumb ) {
		var q = design.fields && design.fields.qr;
		if ( ! q ) { return [ '', false ]; }
		if ( 'short' === q ) {
			var link = ! forThumb && state.shortCode ? shortLink( state.shortCode ) : null;
			return [ link ? link.qr_text : ( opts.short_sample || SAMPLE_QR ), true ];
		}
		if ( forThumb ) { return [ 'required' === q ? SAMPLE_QR : '', false ]; }
		var url = cleanUrl( state.qr );
		return [ url || ( 'required' === q ? SAMPLE_QR : '' ), false ];
	}

	/** Card thumbnails: the designs with sample details (and a sample QR where one is required). */
	function drawThumbs() {
		designsIn( state.collection ).forEach( function ( d ) {
			var c = root.querySelector( '[data-sp-thumb="' + d.key + '"]' );
			if ( ! c ) { return; }
			var f = fieldValues( true, d );
			var q = qrFor( d, true );
			// Small vial tops are drawn as big as the 2" designs on their cards.
			loadQr( q[ 0 ], q[ 1 ] ).then( function ( img ) {
				f.qrImg = img;
				render( c, d, f, 140 / Math.max( d.w, d.h ) * 1.6 );
			} );
		} );
	}

	/* ---------------------------------------------------------------
	 * Candle & jar designs in 3D: the sticker on a real-looking candle,
	 * mason jar, cosmetic jar or pantry canister (vial-3d.js, the same
	 * renderer as the label page's vial and the sticker designer's
	 * bottle). Direct request: "preview show on an actual candle and a
	 * jar, rendered realistically". Flat view stays one tap away.
	 * ------------------------------------------------------------- */

	var ON_3D = {
		'candle-front': { key: 'candle', label: 'On a candle' },
		'candle-bottom': { key: 'candleBottom', label: 'On the candle bottom' },
		'jar-lid': { key: 'masonLid', label: 'On a jam jar' },
		'cosmetic-lid': { key: 'cosmetic', label: 'On a cosmetic jar' },
		'jar-front': { key: 'mason', label: 'On a honey jar' },
		'pantry': { key: 'canister', label: 'On a pantry canister' }
	};
	var GLASS = [ [ '#6e3a12', 'Amber glass' ], [ '#f2f2f2', 'Clear glass' ], [ '#1a1a1c', 'Black glass' ], [ '#f1ede4', 'White glass' ] ];
	var view3d = { on: true, failed: false, api: null, host: null, key: '', glass: GLASS[ 0 ][ 0 ] };

	function can3d() { return ! view3d.failed && !! cfg.threeUrl && !! window.YPVial3D && window.YPVial3D.supported(); }
	function spec3d( d ) { return d && ON_3D[ d.key ] ? ON_3D[ d.key ] : null; }
	function finish3d() {
		var m = material();
		var f = m && m.finish ? m.finish : 'glossy';
		return 'holo' === f ? 'holographic' : f;
	}

	/** Shows or hides the 3D stage for the current design and feeds it the sticker. */
	function update3d( f ) {
		var d = state.design;
		var spec = spec3d( d );
		var views = $( '[data-sp-views]' );
		var stage = $( '[data-sp-stage]' );
		if ( ! views || ! stage ) { return; }
		var ok = !! spec && can3d();
		views.hidden = ! ok;
		if ( ok ) {
			views.querySelector( '[data-sp-view="3d"]' ).textContent = spec.label;
			views.querySelectorAll( '[data-sp-view]' ).forEach( function ( b ) {
				b.setAttribute( 'aria-pressed', ( 'flat' === b.getAttribute( 'data-sp-view' ) ) !== view3d.on ? 'true' : 'false' );
			} );
		}
		var show = ok && view3d.on;
		stage.hidden = ! show;
		$( '[data-sp-preview]' ).hidden = show;
		var glass = $( '[data-sp-glass]' );
		glass.hidden = ! show || 'candle' !== spec.key.slice( 0, 6 );
		if ( ! show ) { return; }
		if ( ! view3d.api ) {
			view3d.host = document.createElement( 'div' );
			view3d.host.className = 'yp-vial3d yp-sp__3d';
			view3d.host.innerHTML = '<span class="yp-vial3d__loading">Loading 3D preview…</span><span class="yp-vial3d__hint" aria-hidden="true">⟲ Drag to turn</span>';
			stage.insertBefore( view3d.host, glass );
			view3d.api = window.YPVial3D.mount( view3d.host, { threeUrl: cfg.threeUrl, container: spec.key, labelMm: { w: d.w * 25.4, h: d.h * 25.4 }, finish: finish3d(), tint: view3d.glass } );
			view3d.key = spec.key + d.w + 'x' + d.h;
			var mounted = view3d.api;
			view3d.api.ready.catch( function () {
				if ( mounted !== view3d.api ) { return; }
				view3d.failed = true;
				if ( view3d.host && view3d.host.parentNode ) { view3d.host.parentNode.removeChild( view3d.host ); }
				view3d.api = null;
				update3d( f );
			} );
			drawGlass();
		}
		var k = spec.key + d.w + 'x' + d.h;
		if ( view3d.key !== k ) {
			view3d.api.setContainer( spec.key, { w: d.w * 25.4, h: d.h * 25.4 } );
			view3d.key = k;
		}
		view3d.api.setFinish( finish3d() );
		// The sticker as printed, sharp enough to read up close (outside the cut stays clear).
		var tex = document.createElement( 'canvas' );
		render( tex, d, f, Math.min( 360, 1400 / Math.max( d.w, d.h ) ) );
		view3d.api.setLabel( tex );
	}

	function drawGlass() {
		var el = $( '[data-sp-glass]' );
		el.innerHTML = GLASS.map( function ( g ) {
			return '<button type="button" data-sp-glass-color="' + g[ 0 ] + '" aria-pressed="' + ( g[ 0 ] === view3d.glass ) + '" aria-label="' + g[ 1 ] + '" title="' + g[ 1 ] + '" style="background:' + g[ 0 ] + '"></button>';
		} ).join( '' );
	}

	function bind3d() {
		var views = $( '[data-sp-views]' );
		if ( ! views ) { return; }
		views.addEventListener( 'click', function ( e ) {
			var b = e.target.closest( '[data-sp-view]' );
			if ( ! b ) { return; }
			view3d.on = '3d' === b.getAttribute( 'data-sp-view' );
			drawPreview();
		} );
		$( '[data-sp-glass]' ).addEventListener( 'click', function ( e ) {
			var b = e.target.closest( '[data-sp-glass-color]' );
			if ( ! b || ! view3d.api ) { return; }
			view3d.glass = b.getAttribute( 'data-sp-glass-color' );
			view3d.api.setTint( view3d.glass );
			drawGlass();
		} );
	}

	var previewSeq = 0;
	function drawPreview() {
		var d = state.design;
		if ( ! d ) { return; }
		var seq = ++previewSeq;
		var f = fieldValues( false );
		var q = qrFor( d, false );
		var url = has( 'qr' ) && ! isShort() ? cleanUrl( state.qr ) : '';
		var needsQr = 'required' === fields().qr;
		loadQr( q[ 0 ], q[ 1 ] ).then( function ( img ) {
			if ( seq !== previewSeq ) { return; }
			f.qrImg = img;
			var canvas = $( '[data-sp-preview]' );
			// Vial tops are tiny: show them big, and say the real size underneath.
			var cssMax = d.w < 1 ? 240 : 320;
			var ppi = cssMax / Math.max( d.w, d.h );
			render( canvas, d, f, ppi * ( window.devicePixelRatio || 1 ) );
			canvas.style.width = ( d.w * ppi ) + 'px';
			canvas.style.height = ( d.h * ppi ) + 'px';
			canvas.classList.toggle( 'is-circle', 'circle' === d.shape );
			update3d( f );
			var sizeNote = sizeText( d ) + ( d.fits ? ' \u00b7 fits ' + d.fits : '' );
			if ( d.w < 1 ) { sizeNote += ' \u00b7 shown enlarged'; }
			if ( ! $( '[data-sp-stage]' ).hidden ) { sizeNote += ' \u00b7 drawn to scale on the jar'; }
			if ( needsQr && ! url ) { sizeNote += ' \u00b7 sample QR shown until you add your link'; }
			if ( isShort() && ! state.shortCode ) { sizeNote += ' \u00b7 your own code is made when you add to cart'; }
			if ( isList( d ) && wordList().length > 1 ) { sizeNote += ' \u00b7 showing your first word'; }
			$( '[data-sp-size]' ).textContent = sizeNote;
		} );
		drawBundlePreview();
	}

	/** The matching candle-bottom label, shown under the bundle checkbox. */
	var bundleSeq = 0;
	function drawBundlePreview() {
		var bd = bundleDesign();
		var canvas = $( '[data-sp-bundle-preview]' );
		if ( ! bd || ! canvas ) { return; }
		var seq = ++bundleSeq;
		loadQr( cleanUrl( state.bundleQr ), false ).then( function ( img ) {
			if ( seq !== bundleSeq ) { return; }
			var ppi = 110 / Math.max( bd.w, bd.h );
			render( canvas, bd, { shop: state.shop.trim(), handle: state.bundleSite.trim(), qrImg: img }, ppi * ( window.devicePixelRatio || 1 ) );
			canvas.style.width = canvas.style.height = '110px';
		} );
	}

	function updatePrice() {
		var m = material();
		var d = state.design;
		var personal = isPersonal();
		root.querySelectorAll( '[data-sp-pack]' ).forEach( function ( btn ) {
			var n = parseInt( btn.getAttribute( 'data-sp-pack' ), 10 );
			var qty = isList() ? wordList().length * n : n;
			var price = linePrice( d, qty, personal, m );
			btn.querySelector( 'b' ).textContent = isList() ? qty + ' stickers' : money( price );
			btn.querySelector( 'small' ).textContent = isList() ? ( qty ? money( price ) : 'add words' ) : money( price / n ) + ' each';
			btn.setAttribute( 'aria-checked', n === ( isList() ? state.copies : state.pack ) ? 'true' : 'false' );
		} );
		var qty = quantity();
		var total = linePrice( d, qty, personal, m );
		var bd = bundleDesign();
		var bundleTotal = bd && state.bundle ? linePrice( bd, qty, true, m ) : 0;
		$( '[data-sp-total]' ).textContent = money( total + bundleTotal );
		var each = qty + ' stickers \u00b7 ' + ( qty ? money( total / qty ) : money( 0 ) ) + ' each' + ( personal && ! collection().personal_only ? ' \u00b7 personalized' : '' );
		if ( bundleTotal ) { each += ' \u00b7 + ' + qty + ' bottom labels ' + money( bundleTotal ); }
		var min = opts.formula ? opts.formula.min_qty || 10 : 10;
		if ( isList() && qty < min ) { each = 'Sticker orders start at ' + min + ' stickers. Add more words or pick more of each.'; }
		$( '[data-sp-each]' ).textContent = each;
		var bundlePrice = $( '[data-sp-bundle-price]' );
		if ( bd && bundlePrice ) { bundlePrice.textContent = '+ ' + money( linePrice( bd, qty || state.pack, true, m ) ); }
		root.querySelectorAll( '[data-sp-card]' ).forEach( function ( card ) {
			var cd = designByKey( card.getAttribute( 'data-sp-card' ) );
			card.querySelector( '[data-sp-from]' ).textContent = cd.list
				? money( linePrice( cd, 10, true, null ) / 10 ) + ' each'
				: 'from ' + money( linePrice( cd, collection().packs[ 0 ], !! cd.personal, null ) );
		} );
	}

	var DEFAULT_LABELS = { shop: 'Shop name', handle: '@handle or website', details: 'Details', size_text: 'Size or weight' };
	var LINE_LABELS = { 'your-shop': 'Shop name', 'seal': 'Seal text', 'review': 'Text under the QR code' };
	var LINE_HINTS = {
		'thank-you': 'Replaces "FOR YOUR ORDER", like your shop name.',
		'handmade': 'Replaces "with love".',
		'small-biz': 'Replaces "big thanks", like your shop name.',
		'appreciated': 'Shown under "appreciated", like your shop name.',
		'review': 'Replaces "Scan to leave a review".',
		'seal': 'Replaces "OPEN WITH JOY".',
		'fragile': 'Replaces the bottom line.'
	};

	function showFields() {
		var d = state.design, f = fields();
		var labels = d.labels || {}, hints = d.hints || {};
		root.querySelectorAll( '[data-sp-field]' ).forEach( function ( el ) {
			var name = el.getAttribute( 'data-sp-field' );
			if ( 'short' === name ) { el.hidden = ! isShort(); return; }
			if ( 'qr' === name ) { el.hidden = ! f.qr || isShort(); return; }
			if ( 'bundle' === name ) { el.hidden = ! bundleDesign(); return; }
			el.hidden = ! f[ name ];
		} );
		var optional = function ( field ) { return 'required' === f[ field ] ? '' : ' (optional)'; };
		$( '[data-sp-line-label]' ).textContent = ( labels.line || LINE_LABELS[ d.key ] || 'Your text' ) + optional( 'line' );
		$( '[data-sp-line-hint]' ).textContent = hints.line || LINE_HINTS[ d.key ] || '';
		[ 'shop', 'handle', 'details', 'size_text' ].forEach( function ( n ) {
			var label = root.querySelector( '[data-sp-label="' + n + '"]' );
			if ( label ) { label.textContent = ( labels[ n ] || DEFAULT_LABELS[ n ] ) + optional( n ); }
			var hint = root.querySelector( '[data-sp-hint="' + n + '"]' );
			if ( hint ) { hint.textContent = hints[ n ] || ''; }
		} );
		TEXT_FIELDS.forEach( function ( n ) {
			var input = $( INPUTS[ n ] );
			input.placeholder = placeholder( d, n ) || ( 'handle' === n ? '@yourshop' : '' );
			input.maxLength = ( d.max && d.max[ n ] ) || { line: opts.max_line || 28, handle: opts.max_handle || 30, shop: 24, details: 36, size_text: 16 }[ n ];
		} );
		$( '[data-sp-qr-label]' ).textContent = 'QR code link' + ( 'required' === f.qr ? '' : ' (optional)' );
		if ( f.color ) { drawSwatches(); }
		if ( isShort() ) { syncShort(); }
		if ( f.words ) {
			var p = opts.pantry || { max_words: 30, max_len: 18 };
			$( '#yp-sp-words' ).placeholder = placeholder( d, 'words' );
			$( '[data-sp-words-hint]' ).textContent = 'Each line is its own sticker, up to ' + p.max_words + ' words of ' + p.max_len + ' letters. Need two of something? Pick how many of each below.';
		}
		$( '[data-sp-packs-h]' ).textContent = isList() ? '4. How many of each word' : '4. Pack size';
		$( '[data-sp-bundle-more]' ).hidden = ! state.bundle;
	}

	/* ---------------------------------------------------------------
	 * Color swatches and the short-link picker (vial tops)
	 * ------------------------------------------------------------- */

	function drawSwatches() {
		var box = $( '[data-sp-colors]' );
		box.innerHTML = ( opts.colors || [] ).map( function ( c, i ) {
			var on = state.color ? state.color === c : 0 === i;
			return '<button type="button" class="yp-sp__swatch" role="radio" aria-checked="' + ( on ? 'true' : 'false' ) + '" aria-label="Color ' + ( i + 1 ) + '" data-sp-color="' + esc( c ) + '" style="background:' + esc( c ) + '"></button>';
		} ).join( '' );
	}

	function shortLabel( l ) {
		var name = l.label || ( l.vial && l.vial.name ) || '';
		return l.display + ( name ? ' \u2014 ' + name : '' ) + ( 'link' === l.mode ? '' : 'file' === l.mode ? ' (your COA)' : ' (vial page)' );
	}

	/* Test reports picked while ordering. The file uploads on "Add to cart" (class-coa-links.php). */
	var REPORT_ACCEPT = '.pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg';
	var ownReport = null;

	/** Why a picked file can't be a test report, or ''. */
	function reportProblem( file ) {
		if ( ! /\.(pdf|png|jpe?g)$/i.test( file.name || '' ) ) { return 'Test reports can be a PDF, PNG or JPG file.'; }
		return file.size > 10 * 1024 * 1024 ? 'That file is over 10 MB. Please use a smaller PDF.' : '';
	}

	/** Uploads a test report. Resolves to its new link: a vial page with the report on it. */
	function uploadReport( file, label, name, batch ) {
		var fd = new FormData();
		fd.append( 'file', file );
		fd.append( 'page', 'vial' );
		fd.append( 'label', label || name );
		fd.append( 'vial_name', name );
		fd.append( 'vial_batch', batch );
		return fetch( cfg.restUrl + 'coa-files', { method: 'POST', credentials: 'same-origin', headers: { 'X-WP-Nonce': cfg.nonce }, body: fd } )
			.then( function ( r ) {
				return r.json().catch( function () { return {}; } ).then( function ( d ) {
					if ( ! r.ok || ! d.link ) { throw new Error( file.name + ': ' + ( ( d && d.message ) || 'Couldn\u2019t upload it. Please try again.' ) ); }
					return d.link;
				} );
			} );
	}

	function drawReport( error ) {
		var box = $( '[data-sp-report]' );
		$( '[data-sp-short-link]' ).hidden = !! ownReport;
		box.innerHTML = ( ownReport
			? '<p class="yp-sp__report"><b>Test report:</b> <span>' + esc( ownReport.name ) + '</span> <button type="button" data-sp-report-remove>Remove</button></p>'
			: '<button type="button" class="yp-coa__upload" data-sp-report-pick>Upload your test report</button>' ) +
			( error ? '<p class="yp-coa__error" role="alert">' + esc( error ) + '</p>' : '' ) +
			'<input type="file" accept="' + REPORT_ACCEPT + '" hidden>';
	}

	function bindReport() {
		var box = $( '[data-sp-report]' );
		box.addEventListener( 'click', function ( e ) {
			if ( e.target.closest( '[data-sp-report-pick]' ) ) { box.querySelector( 'input[type="file"]' ).click(); }
			if ( e.target.closest( '[data-sp-report-remove]' ) ) { ownReport = null; drawReport(); }
		} );
		box.addEventListener( 'change', function ( e ) {
			var file = e.target.files && e.target.files[ 0 ];
			if ( ! file ) { return; }
			var problem = reportProblem( file );
			ownReport = problem ? null : file;
			drawReport( problem );
		} );
		drawReport();
	}

	function syncShort() {
		var select = $( '[data-sp-short-select]' );
		var links = opts.short_links || [];
		select.innerHTML = '<option value="">New QR code</option>' + links.map( function ( l ) {
			return '<option value="' + esc( l.code ) + '"' + ( l.code === state.shortCode ? ' selected' : '' ) + '>' + esc( shortLabel( l ) ) + '</option>';
		} ).join( '' );
		select.hidden = ! links.length;
		$( '[data-sp-short-new]' ).hidden = !! state.shortCode;
		var hint = state.shortCode
			? 'Reprints the same code. Change what it opens any time in My Account \u203a QR Links.'
			: 'Gets its own short link like yeffodesign.com/v/8K2QX. Change what it opens any time in My Account \u203a QR Links, without reprinting.';
		if ( ! opts.signed_in ) {
			hint += ' Signed out? It\u2019s added to your account when you check out with your account\u2019s email.';
		}
		$( '[data-sp-short-hint]' ).textContent = hint;
	}

	/* ---------------------------------------------------------------
	 * "Match a label order" (vial tab): caps made from a past label order
	 * ------------------------------------------------------------- */

	var match = { orders: null, loading: false, order: 0, pick: {}, mode: 'qr', busy: false, reports: {} }; // reports: label index => { file, code }

	function matchParams() {
		var q = new URLSearchParams( window.location.search );
		return { order: q.get( 'match' ) || '', key: q.get( 'key' ) || '' };
	}

	function loadMatches() {
		if ( match.orders || match.loading ) { return; }
		var p = matchParams();
		if ( ! p.order && ! opts.signed_in ) { return; }
		match.loading = true;
		var url = cfg.restUrl + 'sticker-packs/label-orders' + ( p.order ? '?order=' + encodeURIComponent( p.order ) + '&key=' + encodeURIComponent( p.key ) : '' );
		fetch( url, { credentials: 'same-origin', headers: cfg.nonce ? { 'X-WP-Nonce': cfg.nonce } : {} } )
			.then( function ( r ) { return r.ok ? r.json() : { orders: [] }; } )
			.then( function ( d ) {
				match.orders = ( d && d.orders ) || [];
				match.loading = false;
				pickAll();
				drawMatch();
			} )
			.catch( function () { match.loading = false; match.orders = []; } );
	}

	function matchOrder() { return match.orders && match.orders[ match.order ] ? match.orders[ match.order ] : null; }

	function pickAll() {
		match.pick = {};
		match.reports = {};
		var o = matchOrder();
		if ( o ) { o.matches.forEach( function ( m ) { match.pick[ m.index ] = true; } ); }
	}

	function capDot( m, mode ) {
		var r = m.large ? 22 : 18;
		var inner = 'qr' === mode
			? '<rect x="' + ( 24 - r * 0.5 ) + '" y="' + ( 24 - r * 0.5 ) + '" width="' + r + '" height="' + r + '" rx="2" fill="#fff"/><path d="M' + ( 24 - r * 0.35 ) + ' ' + ( 24 - r * 0.35 ) + 'h4v4h-4zM' + ( 24 + r * 0.35 - 4 ) + ' ' + ( 24 - r * 0.35 ) + 'h4v4h-4zM' + ( 24 - r * 0.35 ) + ' ' + ( 24 + r * 0.35 - 4 ) + 'h4v4h-4z" fill="' + esc( m.color ) + '"/>'
			: '<text x="24" y="28" text-anchor="middle" font-size="' + ( m.short.length > 4 ? 8 : 10 ) + '" font-weight="800" fill="#fff">' + esc( m.short ) + '</text>';
		return '<svg width="40" height="40" viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="' + r + '" fill="' + esc( m.color ) + '"/>' + inner + '</svg>';
	}

	function drawMatch() {
		var box = $( '[data-sp-match]' );
		var o = matchOrder();
		if ( ! box ) { return; }
		if ( 'vial' !== state.collection || ! o ) { box.hidden = true; return; }
		var picked = o.matches.filter( function ( m ) { return match.pick[ m.index ]; } );
		var total = picked.reduce( function ( sum, m ) { return sum + ( m[ match.mode ] || 0 ); }, 0 );
		var count = picked.reduce( function ( sum, m ) { return sum + m.qty; }, 0 );
		var select = match.orders.length > 1
			? '<label class="yp-sp__match-order">Order <select data-sp-match-order>' + match.orders.map( function ( x, i ) {
				return '<option value="' + i + '"' + ( i === match.order ? ' selected' : '' ) + '>#' + esc( x.number ) + ( x.date ? ' · ' + esc( x.date ) : '' ) + '</option>';
			} ).join( '' ) + '</select></label>'
			: '<span class="yp-sp__match-order">Order #' + esc( o.number ) + '</span>';
		box.innerHTML =
			'<p class="yp-cap-match__head"><strong>Match a label order</strong><span class="yp-cap-match__new">Easy</span></p>' +
			'<p class="yp-cap-match__text">One cap sticker for every label, in the same color, with the peptide name or a QR code filled in from your order.</p>' +
			select +
			'<div class="yp-sp__match-rows" role="group" aria-label="Labels on this order">' + o.matches.map( function ( m ) {
				return '<div class="yp-sp__match-item"><label class="yp-sp__match-row"><input type="checkbox" data-sp-match-row="' + m.index + '"' + ( match.pick[ m.index ] ? ' checked' : '' ) + ' />' +
					capDot( m, match.mode ) + '<span><b>' + esc( m.label ) + '</b><small>' + m.qty + ' caps · ' + ( m.large ? '0.75"' : '0.5"' ) + ' · ' + money( m[ match.mode ] || 0 ) + '</small></span></label>' + matchReport( m ) + '</div>';
			} ).join( '' ) + '</div>' +
			( 'qr' === match.mode ? '<p class="yp-sp__hint yp-sp__match-hint">Add a test report to each one now (PDF, PNG or JPG up to 10 MB), or later in My Account \u203a QR Links. The printed code stays the same.</p><input type="file" data-sp-match-file accept="' + REPORT_ACCEPT + '" hidden>' : '' ) +
			'<div class="yp-cap-match__opts yp-sp__match-modes" role="radiogroup" aria-label="Cap style">' +
				'<button type="button" role="radio" data-sp-match-mode="qr" aria-checked="' + ( 'qr' === match.mode ) + '">QR code<small>Opens a vial page with batch, test report and vials left</small></button>' +
				'<button type="button" role="radio" data-sp-match-mode="dot" aria-checked="' + ( 'dot' === match.mode ) + '">Color dot<small>Peptide name on its label color</small></button>' +
			'</div>' +
			'<p class="yp-sp__match-total"><span>' + count + ' cap stickers</span><b>' + money( total ) + '</b></p>' +
			'<button type="button" class="wp-block-button__link is-style-accent" data-sp-match-add' + ( picked.length && ! match.busy ? '' : ' disabled' ) + '>' + ( match.busy ? 'Adding…' : 'Add matching caps' ) + '</button>' +
			'<p class="yp-sp__match-note" data-sp-match-note role="status" aria-live="polite"></p>';
		box.hidden = false;
	}

	/** "Add test report" under a label in the match list (QR caps only). */
	function matchReport( m ) {
		if ( 'qr' !== match.mode || ! match.pick[ m.index ] ) { return ''; }
		var r = match.reports[ m.index ];
		return r
			? '<p class="yp-sp__report"><span>' + esc( r.file.name ) + '</span> <button type="button" data-sp-match-unreport="' + m.index + '" aria-label="Remove the test report for ' + esc( m.label ) + '">Remove</button></p>'
			: '<button type="button" class="yp-sp__report-add" data-sp-match-report="' + m.index + '" aria-label="Add a test report for ' + esc( m.label ) + '">+ Add test report</button>';
	}

	/** Uploads the picked reports one by one. Resolves to { label index: code }. */
	function uploadMatchReports( matches ) {
		var codes = {};
		return matches.reduce( function ( wait, m ) {
			var r = match.reports[ m.index ];
			if ( ! r ) { return wait; }
			return wait.then( function () {
				return r.code || uploadReport( r.file, m.label, m.label, '' ).then( function ( link ) { r.code = link.code; return link.code; } );
			} ).then( function ( code ) { codes[ m.index ] = code; } );
		}, Promise.resolve() ).then( function () { return codes; } );
	}

	function matchNote( html, bad ) {
		var el = $( '[data-sp-match-note]' );
		if ( el ) { el.innerHTML = html; el.classList.toggle( 'is-error', !! bad ); }
	}

	function addMatches() {
		var o = matchOrder();
		if ( ! o || match.busy ) { return; }
		var p = matchParams();
		var indexes = o.matches.filter( function ( m ) { return match.pick[ m.index ]; } ).map( function ( m ) { return m.index; } );
		if ( ! indexes.length ) { return; }
		match.busy = true;
		drawMatch();
		var picked = 'qr' === match.mode ? o.matches.filter( function ( m ) { return match.pick[ m.index ]; } ) : [];
		uploadMatchReports( picked ).then( function ( reports ) {
			return fetch( cfg.restUrl + 'sticker-packs/match', {
				method: 'POST',
				credentials: 'same-origin',
				headers: { 'Content-Type': 'application/json', 'X-WP-Nonce': cfg.nonce },
				body: JSON.stringify( { order: o.id, key: String( o.id ) === p.order ? p.key : '', mode: match.mode, indexes: indexes, reports: reports } )
			} );
		} ).then( function ( r ) { return r.json().then( function ( d ) { return { ok: r.ok, data: d }; } ); } )
			.then( function ( res ) {
				match.busy = false;
				if ( res.ok ) { match.reports = {}; }
				// A report link the server can't use any more is uploaded again on the next try.
				if ( ! res.ok ) { Object.keys( match.reports ).forEach( function ( i ) { match.reports[ i ].code = ''; } ); }
				drawMatch();
				if ( ! res.ok ) { matchNote( esc( ( res.data && res.data.message ) || 'Couldn’t add your caps. Please try again.' ), true ); return; }
				var more = 'qr' === match.mode && opts.signed_in && opts.account_links_url ? ' Fill in each vial page anytime in <a href="' + esc( opts.account_links_url ) + '">My Account</a>.' : '';
				matchNote( 'Added ' + res.data.added + ' cap stickers to your cart.' + more + ' <a href="' + esc( res.data.checkout_url ) + '">Go to checkout</a>.' );
				document.dispatchEvent( new CustomEvent( 'yp:cart-updated', { detail: { count: res.data.cart_count, drawerHtml: res.data.drawer_html } } ) );
			} )
			.catch( function ( err ) {
				match.busy = false;
				drawMatch();
				matchNote( esc( err && err.message && ! ( err instanceof TypeError ) ? err.message : 'Couldn’t reach the server. Please try again.' ), true );
			} );
	}

	function bindMatch() {
		var box = $( '[data-sp-match]' );
		if ( ! box ) { return; }
		box.addEventListener( 'change', function ( e ) {
			if ( e.target.matches( '[data-sp-match-order]' ) ) {
				match.order = parseInt( e.target.value, 10 ) || 0;
				pickAll();
				drawMatch();
			} else if ( e.target.matches( '[data-sp-match-row]' ) ) {
				match.pick[ e.target.getAttribute( 'data-sp-match-row' ) ] = e.target.checked;
				drawMatch();
			} else if ( e.target.matches( '[data-sp-match-file]' ) && e.target.files[ 0 ] ) {
				var file = e.target.files[ 0 ];
				var problem = reportProblem( file );
				if ( ! problem ) { match.reports[ match.reportFor ] = { file: file, code: '' }; }
				drawMatch();
				if ( problem ) { matchNote( esc( problem ), true ); }
			}
		} );
		box.addEventListener( 'click', function ( e ) {
			var b = e.target.closest( '[data-sp-match-mode]' );
			if ( b ) { match.mode = b.getAttribute( 'data-sp-match-mode' ); drawMatch(); return; }
			if ( match.busy ) { return; }
			var add = e.target.closest( '[data-sp-match-report]' );
			if ( add ) { match.reportFor = add.getAttribute( 'data-sp-match-report' ); box.querySelector( '[data-sp-match-file]' ).click(); return; }
			var remove = e.target.closest( '[data-sp-match-unreport]' );
			if ( remove ) { delete match.reports[ remove.getAttribute( 'data-sp-match-unreport' ) ]; drawMatch(); return; }
			if ( e.target.closest( '[data-sp-match-add]' ) ) { addMatches(); }
		} );
	}

	/* ---------------------------------------------------------------
	 * Tabs (collections)
	 * ------------------------------------------------------------- */

	function drawTabs() {
		var tabs = $( '[data-sp-tabs]' );
		tabs.innerHTML = opts.collections.map( function ( c ) {
			var on = c.key === state.collection;
			return '<button type="button" class="yp-sp__tab" role="tab" aria-selected="' + ( on ? 'true' : 'false' ) + '" data-sp-tab="' + esc( c.key ) + '">' + esc( c.name ) + '</button>';
		} ).join( '' );
		tabs.hidden = opts.collections.length < 2;
	}

	function selectCollection( key, designKey ) {
		state.collection = collection( key ).key;
		var copy = COPY[ state.collection ] || COPY[ 'thank-you' ];
		// The title + lede live in the dark title strip (blocks/work-strip): "Vial-top <em>QR stickers.</em>"
		var title = $( '[data-sp-title]' );
		if ( title ) {
			var em = document.createElement( 'em' );
			em.textContent = copy.em;
			title.textContent = copy.title + ' ';
			title.appendChild( em );
		}
		var lede = $( '[data-sp-lede]' );
		if ( lede ) {
			lede.textContent = copy.lede;
		}
		drawTabs();
		drawGrid();
		drawPacks();
		var list = designsIn( state.collection );
		var pick = designKey && list.some( function ( d ) { return d.key === designKey; } ) ? designKey : list[ 0 ].key;
		state.design = null;
		selectDesign( pick );
		drawThumbs();
		if ( 'vial' === state.collection ) { loadMatches(); }
		drawMatch();
		if ( window.history && window.history.replaceState ) {
			var url = new URL( window.location.href );
			url.searchParams.set( 'collection', state.collection );
			url.searchParams.delete( 'design' );
			window.history.replaceState( null, '', url.toString() );
		}
	}

	function drawGrid() {
		$( '[data-sp-grid]' ).innerHTML = designsIn( state.collection ).map( function ( d ) {
			return '<button type="button" class="yp-sp__card" role="radio" aria-checked="false" data-sp-card="' + esc( d.key ) + '">' +
				'<canvas data-sp-thumb="' + esc( d.key ) + '" aria-hidden="true"></canvas>' +
				'<span class="yp-sp__card-name">' + esc( d.name ) + '</span>' +
				'<span class="yp-sp__card-meta">' + esc( sizeText( d ) ) + ' \u00b7 <span data-sp-from></span></span>' +
				( d.fits ? '<span class="yp-sp__card-fits">' + esc( d.fits ) + '</span>' : '' ) +
				'</button>';
		} ).join( '' );
	}

	function drawPacks() {
		if ( isList() ) {
			var copies = ( opts.pantry && opts.pantry.copies ) || [ 1, 2, 3, 4 ];
			if ( copies.indexOf( state.copies ) < 0 ) { state.copies = copies[ 0 ]; }
			$( '[data-sp-packs]' ).innerHTML = copies.map( function ( n ) {
				return '<button type="button" class="yp-sp__chip yp-sp__chip--pack" role="radio" aria-checked="false" data-sp-pack="' + n + '">' + n + ' of each<b></b><small></small></button>';
			} ).join( '' );
			return;
		}
		var packs = collection().packs;
		if ( packs.indexOf( state.pack ) < 0 ) { state.pack = packs[ Math.min( 1, packs.length - 1 ) ]; }
		$( '[data-sp-packs]' ).innerHTML = packs.map( function ( n ) {
			return '<button type="button" class="yp-sp__chip yp-sp__chip--pack" role="radio" aria-checked="false" data-sp-pack="' + n + '">' + n + ' pack<b></b><small></small></button>';
		} ).join( '' );
	}

	function selectDesign( key ) {
		if ( state.design ) {
			typed[ state.design.key ] = { line: state.line, handle: state.handle, shop: state.shop, details: state.details, size_text: state.size_text, qr: state.qr, color: state.color, words: state.words };
		}
		state.design = designByKey( key );
		var saved = typed[ key ] || {};
		[ 'line', 'handle', 'shop', 'details', 'size_text', 'qr' ].forEach( function ( n ) {
			state[ n ] = saved[ n ] || '';
			$( INPUTS[ n ] ).value = state[ n ];
		} );
		state.color = saved.color || state.design.default_color || ( opts.colors ? opts.colors[ 0 ] : '' );
		state.words = saved.words || '';
		$( '#yp-sp-words' ).value = state.words;
		drawPacks();
		root.querySelectorAll( '[data-sp-card]' ).forEach( function ( card ) {
			var on = card.getAttribute( 'data-sp-card' ) === key;
			card.setAttribute( 'aria-checked', on ? 'true' : 'false' );
			card.tabIndex = on ? 0 : -1;
		} );
		showFields();
		updatePrice();
		drawPreview();
		note( '' );
	}

	function note( html, isError ) {
		var el = $( '[data-sp-note]' );
		el.innerHTML = html;
		el.classList.toggle( 'is-error', !! isError );
	}

	function build() {
		var grid = $( '[data-sp-grid]' );
		opts.short_links = opts.short_links || [];
		bindMatch();
		bind3d();
		$( '[data-sp-tabs]' ).addEventListener( 'click', function ( e ) {
			var tab = e.target.closest( '[data-sp-tab]' );
			if ( tab && tab.getAttribute( 'data-sp-tab' ) !== state.collection ) { selectCollection( tab.getAttribute( 'data-sp-tab' ) ); }
		} );
		$( '[data-sp-colors]' ).addEventListener( 'click', function ( e ) {
			var b = e.target.closest( '[data-sp-color]' );
			if ( ! b ) { return; }
			state.color = b.getAttribute( 'data-sp-color' );
			root.querySelectorAll( '[data-sp-color]' ).forEach( function ( x ) { x.setAttribute( 'aria-checked', x === b ? 'true' : 'false' ); } );
			drawPreview();
		} );
		$( '[data-sp-short-select]' ).addEventListener( 'change', function () {
			state.shortCode = this.value;
			syncShort();
			drawPreview();
		} );
		$( '#yp-sp-short-url' ).addEventListener( 'input', function () { state.shortUrl = this.value; } );
		bindReport();
		var wordTimer = 0;
		$( '#yp-sp-words' ).addEventListener( 'input', function () {
			state.words = this.value;
			updatePrice();
			clearTimeout( wordTimer );
			wordTimer = setTimeout( drawPreview, 250 );
		} );
		$( '#yp-sp-bundle' ).addEventListener( 'change', function () {
			state.bundle = this.checked;
			$( '[data-sp-bundle-more]' ).hidden = ! state.bundle;
			updatePrice();
			drawBundlePreview();
		} );
		var bundleTimer = 0;
		[ [ '#yp-sp-bundle-qr', 'bundleQr' ], [ '#yp-sp-bundle-site', 'bundleSite' ] ].forEach( function ( pair ) {
			$( pair[ 0 ] ).addEventListener( 'input', function () {
				state[ pair[ 1 ] ] = this.value;
				clearTimeout( bundleTimer );
				bundleTimer = setTimeout( drawBundlePreview, 300 );
			} );
		} );
		grid.addEventListener( 'click', function ( e ) {
			var card = e.target.closest( '[data-sp-card]' );
			if ( card ) { selectDesign( card.getAttribute( 'data-sp-card' ) ); }
		} );
		grid.addEventListener( 'keydown', function ( e ) {
			if ( [ 'ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp' ].indexOf( e.key ) < 0 ) { return; }
			e.preventDefault();
			var keys = designsIn( state.collection ).map( function ( d ) { return d.key; } );
			var i = keys.indexOf( state.design.key ) + ( 'ArrowRight' === e.key || 'ArrowDown' === e.key ? 1 : -1 );
			var next = keys[ ( i + keys.length ) % keys.length ];
			selectDesign( next );
			root.querySelector( '[data-sp-card="' + next + '"]' ).focus();
		} );

		var mats = opts.materials.filter( function ( m ) { return m.in_stock; } );
		var start = mats.filter( function ( m ) { return ! m.specialty; } )[ 0 ] || mats[ 0 ];
		state.material = start ? start.id : 0;
		$( '[data-sp-materials]' ).innerHTML = mats.map( function ( m ) {
			return '<button type="button" class="yp-sp__chip" role="radio" aria-checked="' + ( m.id === state.material ? 'true' : 'false' ) + '" data-sp-material="' + m.id + '">' + esc( m.name ) +
				( m.specialty ? '<small>+ extra</small>' : '' ) + '</button>';
		} ).join( '' );
		$( '[data-sp-materials]' ).addEventListener( 'click', function ( e ) {
			var b = e.target.closest( '[data-sp-material]' );
			if ( ! b ) { return; }
			state.material = parseInt( b.getAttribute( 'data-sp-material' ), 10 );
			root.querySelectorAll( '[data-sp-material]' ).forEach( function ( x ) { x.setAttribute( 'aria-checked', x === b ? 'true' : 'false' ); } );
			updatePrice();
			if ( view3d.api ) { view3d.api.setFinish( finish3d() ); }
		} );

		state.pack = 50;
		$( '[data-sp-packs]' ).addEventListener( 'click', function ( e ) {
			var b = e.target.closest( '[data-sp-pack]' );
			if ( ! b ) { return; }
			if ( isList() ) {
				state.copies = parseInt( b.getAttribute( 'data-sp-pack' ), 10 );
			} else {
				state.pack = parseInt( b.getAttribute( 'data-sp-pack' ), 10 );
			}
			updatePrice();
		} );

		var timer = 0;
		var onInput = function () {
			Object.keys( INPUTS ).forEach( function ( n ) { state[ n ] = $( INPUTS[ n ] ).value; } );
			updatePrice();
			clearTimeout( timer );
			timer = setTimeout( drawPreview, 250 );
		};
		Object.keys( INPUTS ).forEach( function ( n ) { $( INPUTS[ n ] ).addEventListener( 'input', onInput ); } );

		$( '#yp-sp-logo' ).addEventListener( 'change', function () {
			var file = this.files && this.files[ 0 ];
			state.logoId = 0;
			state.logoImg = null;
			if ( ! file ) { drawPreview(); updatePrice(); return; }
			var img = new Image();
			img.onload = function () { state.logoImg = img; drawPreview(); };
			img.src = URL.createObjectURL( file );
			note( 'Uploading your logo…' );
			postUpload( file, file.name ).then( function ( id ) {
				state.logoId = id;
				note( '' );
				updatePrice();
			} ).catch( function ( err ) {
				note( esc( err.message || 'Logo upload failed.' ), true );
			} );
		} );

		$( '[data-sp-form]' ).addEventListener( 'submit', function ( e ) {
			e.preventDefault();
			submit();
		} );

		var params = new URLSearchParams( window.location.search );
		var preset = designByKey( params.get( 'design' ) || '' );
		selectCollection( preset ? preset.collection : ( params.get( 'collection' ) || 'thank-you' ), preset ? preset.key : '' );
	}

	function drawn( d, f, dpi ) {
		var c = document.createElement( 'canvas' );
		render( c, d, f, dpi );
		return c;
	}

	/**
	 * A pantry set's print file: every word once, in rows of three with
	 * 1/4" between them (the order says how many of each to print). Drawn
	 * at 300 dpi so 30 words stays inside phone canvas limits.
	 */
	function wordSheet( d, words, color, dpi ) {
		var cols = Math.min( 3, words.length ), gap = 0.25;
		var rows = Math.ceil( words.length / cols );
		var sheet = document.createElement( 'canvas' );
		sheet.width = Math.round( ( cols * d.w + ( cols - 1 ) * gap ) * dpi );
		sheet.height = Math.round( ( rows * d.h + ( rows - 1 ) * gap ) * dpi );
		var ctx = sheet.getContext( '2d' );
		words.forEach( function ( word, i ) {
			var one = drawn( d, { line: word, color: color }, dpi );
			ctx.drawImage( one, Math.round( ( i % cols ) * ( d.w + gap ) * dpi ), Math.round( Math.floor( i / cols ) * ( d.h + gap ) * dpi ) );
		} );
		return sheet;
	}

	/** Uploads [print canvas, preview canvas]; resolves to their attachment ids. */
	function uploadArt( d, canvases ) {
		return Promise.all( canvases.map( canvasBlob ) ).then( function ( blobs ) {
			if ( ! blobs[ 0 ] ) { throw new Error( 'Your browser couldn\u2019t create the sticker file.' ); }
			var base = 'sticker-pack-' + d.key;
			return Promise.all( [ postUpload( blobs[ 0 ], base + '-print.png' ), blobs[ 1 ] ? postUpload( blobs[ 1 ], base + '-preview.png' ) : 0 ] );
		} );
	}

	function postLine( body ) {
		return fetch( cfg.restUrl + 'sticker-packs', {
			method: 'POST',
			credentials: 'same-origin',
			headers: { 'Content-Type': 'application/json', 'X-WP-Nonce': cfg.nonce },
			body: JSON.stringify( body )
		} ).then( function ( r ) { return r.json().then( function ( data ) { return { ok: r.ok, data: data }; } ); } );
	}

	/** The short link for a vial sticker: the one picked, or a new one. Resolves to the link object. */
	function ensureShortLink() {
		if ( state.shortCode && shortLink( state.shortCode ) ) {
			return Promise.resolve( shortLink( state.shortCode ) );
		}
		var target = cleanUrl( state.shortUrl );
		var name = [ state.line.trim(), state.handle.trim() ].filter( Boolean ).join( ' \u00b7 ' );
		if ( ownReport ) {
			return uploadReport( ownReport, name, state.line.trim(), state.handle.trim() ).then( function ( link ) {
				opts.short_links.unshift( link );
				state.shortCode = link.code;
				ownReport = null;
				drawReport();
				return link;
			} );
		}
		return fetch( cfg.restUrl + 'short-links', {
			method: 'POST',
			credentials: 'same-origin',
			headers: { 'Content-Type': 'application/json', 'X-WP-Nonce': cfg.nonce },
			body: JSON.stringify( { target: target, label: name, vial: { name: state.line.trim(), batch: state.handle.trim() } } )
		} ).then( function ( r ) { return r.json().then( function ( d ) { return { ok: r.ok, data: d }; } ); } )
			.then( function ( res ) {
				if ( ! res.ok || ! res.data.link ) { throw new Error( ( res.data && res.data.message ) || 'Couldn\u2019t make your QR code. Please try again.' ); }
				opts.short_links.unshift( res.data.link );
				state.shortCode = res.data.link.code;
				return res.data.link;
			} );
	}

	function submit() {
		if ( state.busy ) { return; }
		var d = state.design, f = fields();
		var values = {};
		TEXT_FIELDS.forEach( function ( n ) { values[ n ] = has( n ) ? state[ n ].trim() : ''; } );
		var qrUrl = has( 'qr' ) && ! isShort() ? cleanUrl( state.qr ) : '';
		var labels = d.labels || {};
		for ( var i = 0; i < TEXT_FIELDS.length; i++ ) {
			var n = TEXT_FIELDS[ i ];
			if ( 'required' === f[ n ] && ! values[ n ] ) {
				var label = labels[ n ] || ( 'line' === n ? LINE_LABELS[ d.key ] || 'text' : DEFAULT_LABELS[ n ] );
				note( 'Please add the ' + esc( label.toLowerCase() ) + '.', true );
				$( INPUTS[ n ] ).focus();
				return;
			}
		}
		if ( has( 'qr' ) && ! isShort() && state.qr.trim() && ! qrUrl ) { note( 'That QR code link doesn\u2019t look right. Use a full link like https://g.page/r/yourshop/review', true ); $( '#yp-sp-qr' ).focus(); return; }
		if ( 'required' === f.qr && ! qrUrl ) { note( 'Please add the link for your QR code.', true ); $( '#yp-sp-qr' ).focus(); return; }
		if ( isShort() && ! state.shortCode && ! ownReport && state.shortUrl.trim() && ! cleanUrl( state.shortUrl ) ) { note( 'That link doesn\u2019t look right. Use a full link starting with https://, or leave it blank for a vial page.', true ); $( '#yp-sp-short-url' ).focus(); return; }
		if ( has( 'logo' ) && $( '#yp-sp-logo' ).files.length && ! state.logoId ) { note( 'Your logo is still uploading. Try again in a moment.', true ); return; }
		if ( ! state.material ) { note( 'Please pick a material.', true ); return; }
		var words = isList() ? wordList() : [];
		if ( isList() ) {
			var min = opts.formula ? opts.formula.min_qty || 10 : 10;
			if ( ! words.length ) { note( 'Please add your words, one per line.', true ); $( '#yp-sp-words' ).focus(); return; }
			if ( quantity() < min ) { note( 'Sticker orders start at ' + min + ' stickers. Add more words or pick more of each.', true ); return; }
		}
		var bd = state.bundle ? bundleDesign() : null;
		var bundleQrUrl = bd ? cleanUrl( state.bundleQr ) : '';
		if ( bd && state.bundleQr.trim() && ! bundleQrUrl ) { note( 'The QR code link for the bottom labels doesn\u2019t look right. Use a full link starting with https://.', true ); $( '#yp-sp-bundle-qr' ).focus(); return; }

		state.busy = true;
		var btn = $( '[data-sp-add]' );
		btn.disabled = true;
		btn.textContent = 'Adding\u2026';
		note( '' );

		var fv = fieldValues( false );
		var shortCode = '';
		var added = 0;
		( isShort() ? ensureShortLink() : Promise.resolve( null ) ).then( function ( link ) {
			if ( link ) {
				shortCode = link.code;
				syncShort();
				return loadQr( link.qr_text, true );
			}
			return qrUrl ? loadQr( qrUrl ) : null;
		} ).then( function ( img ) {
			if ( ( qrUrl || shortCode ) && ! img ) { throw new Error( 'Couldn\u2019t make your QR code. Please check the link and try again.' ); }
			fv.qrImg = img;
			var art = isList()
				? [ wordSheet( d, words, fv.color, SHEET_DPI ), wordSheet( d, words, fv.color, 100 ) ]
				: [ drawn( d, fv, PRINT_DPI ), drawn( d, fv, d.w < 1 ? 600 : 300 ) ];
			return uploadArt( d, art );
		} ).then( function ( ids ) {
			return postLine( {
				design: d.key,
				pack: state.pack,
				words: words,
				copies: state.copies,
				material_id: state.material,
				line: values.line,
				handle: values.handle,
				shop: values.shop,
				details: values.details,
				size_text: values.size_text,
				color: has( 'color' ) ? state.color : '',
				qr_url: qrUrl,
				short_code: shortCode,
				logo_id: state.logoId || 0,
				print_id: ids[ 0 ],
				preview_id: ids[ 1 ] || 0
			} );
		} ).then( function ( res ) {
			if ( ! res.ok ) { throw new Error( ( res.data && res.data.message ) || 'Couldn\u2019t add your stickers. Please try again.' ); }
			added = 1;
			if ( ! bd ) { return res; }
			// The matching bottom labels: same shop name, pack size and material.
			return loadQr( bundleQrUrl, false ).then( function ( img ) {
				if ( bundleQrUrl && ! img ) { throw new Error( 'Couldn\u2019t make the QR code for the bottom labels.' ); }
				var bf = { shop: values.shop, handle: state.bundleSite.trim(), qrImg: img };
				return uploadArt( bd, [ drawn( bd, bf, PRINT_DPI ), drawn( bd, bf, 300 ) ] );
			} ).then( function ( ids ) {
				return postLine( { design: bd.key, pack: state.pack, material_id: state.material, shop: values.shop, handle: state.bundleSite.trim(), qr_url: bundleQrUrl, print_id: ids[ 0 ], preview_id: ids[ 1 ] || 0 } );
			} ).then( function ( res2 ) {
				if ( ! res2.ok ) { throw new Error( ( res2.data && res2.data.message ) || 'The candle labels were added, but the bottom labels weren\u2019t. Please try adding them again.' ); }
				added = 2;
				return res2;
			} );
		} ).then( function ( res ) {
			done();
			if ( ! document.getElementById( 'yp-cart-drawer' ) ) { window.location.href = res.data.checkout_url; return; }
			var more = shortCode ? ' Your QR code is <strong>' + esc( ( shortLink( shortCode ) || {} ).display || '' ) + '</strong>' + ( opts.signed_in && opts.account_links_url ? ' (<a href="' + esc( opts.account_links_url ) + '">edit it in My Account</a>)' : '' ) + '.' : '';
			note( ( 2 === added ? 'Added your candle labels and matching bottom labels to your cart.' : 'Added to your cart.' ) + more + ' Pick another design, or <a href="' + esc( res.data.checkout_url ) + '">go to checkout</a>.' );
			document.dispatchEvent( new CustomEvent( 'yp:cart-updated', { detail: { count: res.data.cart_count, drawerHtml: res.data.drawer_html } } ) );
		} ).catch( function ( err ) {
			done();
			note( esc( ( err && err.message ) || 'Couldn\u2019t reach the server. Please try again.' ), true );
		} );

		function done() {
			state.busy = false;
			btn.disabled = false;
			btn.textContent = 'Add to cart';
		}
	}

	function loadFonts() {
		if ( ! document.fonts || ! document.fonts.load ) { return Promise.resolve(); }
		return Promise.all( [
			document.fonts.load( '36px Pacifico' ),
			document.fonts.load( 'italic 700 26px "Playfair Display"' ),
			document.fonts.load( '700 26px "Playfair Display"' ),
			document.fonts.load( '600 13px Geist' ),
			document.fonts.load( '800 20px Geist' ),
			document.fonts.load( '700 20px Geist' ),
			document.fonts.load( '500 13px Geist' ),
			document.fonts.load( '400 13px Geist' )
		] ).catch( function () {} );
	}

	Promise.all( [
		// With the nonce so a signed-in shopper gets their own QR links back.
		fetch( cfg.restUrl + 'sticker-packs/options', { credentials: 'same-origin', headers: cfg.nonce ? { 'X-WP-Nonce': cfg.nonce } : {} } ).then( function ( r ) { return r.json(); } ),
		loadFonts()
	] ).then( function ( r ) {
		opts = r[ 0 ];
		var status = $( '[data-sp-status]' );
		if ( ! opts || ! opts.designs || ! opts.designs.length ) { status.textContent = 'Sticker packs aren’t available right now.'; return; }
		if ( opts.paused ) { status.textContent = 'Sticker orders are paused for a few days. Please check back soon.'; return; }
		status.hidden = true;
		$( '[data-sp-layout]' ).hidden = false;
		build();
	} ).catch( function () {
		$( '[data-sp-status]' ).textContent = 'Couldn’t load sticker packs. Please refresh the page.';
	} );
} )();
