/**
 * Food & pantry labels (/food-labels/, class-food-labels.php).
 *
 * The shopper picks what they're labeling (jar, pouch or bag, box, or a
 * lid / seal on its own), a label set and one of six styles, then fills
 * in one form: product, net quantity, ingredients (heaviest first),
 * allergens (the 9 major US allergens, with a scan of the ingredients for
 * likely ones), maker name and address, dates, an optional logo, QR code
 * and Nutrition Facts panel.
 *
 * Every label of the set is drawn here on a canvas in "design units"
 * (100 units = 1 inch), so the same drawing makes the live preview, the
 * 3D jar / pouch / box (vial-3d.js) and the 600 dpi print files. Long
 * ingredient lists shrink to fit; below a readable size the page asks for
 * a bigger label set instead of printing tiny text. On Add to cart every
 * label is uploaded through custom-orders/uploads and food-labels adds
 * one Custom Stickers line per label.
 */
( function () {
	'use strict';

	var cfg = window.yeffoprintFoodLabels || {};
	var root = document.getElementById( 'yp-food-labels' );
	if ( ! root || ! cfg.restUrl ) {
		return;
	}

	var $ = function ( sel ) { return root.querySelector( sel ); };
	var $$ = function ( sel ) { return Array.prototype.slice.call( root.querySelectorAll( sel ) ); };

	var PRINT_DPI = 600;
	var SANS = "'Geist', 'Inter', 'Helvetica Neue', Arial, sans-serif";
	var SERIF = "'Fraunces', 'Playfair Display', Georgia, serif";
	// Smallest text a label may print, in design units (100 = 1 inch): about 4.7 pt.
	var MIN_TEXT = 6.6;
	var MAX_TEXT = 11;
	// 10-point type in design units (100 = 1 inch). The home kitchen statement never prints smaller: many states require it.
	var PT10 = 1000 / 72;

	/* ---------------------------------------------------------------
	 * Styles
	 * ------------------------------------------------------------- */

	var THEMES = {
		farmhouse: { bg: '#F7F0E1', panel: '#EFE3CC', ink: '#3A2A22', title: '#8E1B2B', brand: '#355238', accent: '#8E1B2B', box: '#8E1B2B', boxInk: '#FFFFFF', titleFont: SERIF, titleWeight: 600, orn: 'sprig', frame: 'double' },
		trailhead: { bg: '#1E2A25', panel: '#1E2A25', ink: '#F3EAD8', sub: '#B9C2B9', title: '#E8843A', brand: '#F3EAD8', accent: '#E8843A', box: '#E8843A', boxInk: '#FFFFFF', infoBg: '#F3EAD8', infoInk: '#1E2A25', titleFont: SERIF, titleWeight: 700, orn: 'ridge', dark: true },
		bakery: { bg: '#FFF8F3', panel: '#FFF8F3', edge: '#F6DCD5', ink: '#4A2A1E', sub: '#7B5B4E', title: '#4A2A1E', brand: '#4F7A52', accent: '#4F7A52', box: '#4A2A1E', boxInk: '#FFFFFF', titleFont: SERIF, titleWeight: 700, orn: 'fern', frame: 'edge' },
		modern: { bg: '#FFFFFF', panel: '#FFFFFF', ink: '#141414', sub: '#5B5B60', title: '#141414', brand: '#E6007E', accent: '#E6007E', box: '#141414', boxInk: '#FFFFFF', titleFont: SANS, titleWeight: 800, orn: 'rule', frame: 'line' },
		botanical: { bg: '#E9EFE3', panel: '#E9EFE3', ink: '#2D3B2C', sub: '#56664F', title: '#355238', brand: '#6B7F4A', accent: '#355238', box: '#355238', boxInk: '#FFFFFF', titleFont: SERIF, titleWeight: 600, titleStyle: 'italic', orn: 'leaf', frame: 'line' },
		bold: { bg: '#141414', panel: '#141414', ink: '#FFFFFF', sub: '#BDBDBD', title: '#FFD166', brand: '#FF5A36', accent: '#FF5A36', box: '#FF5A36', boxInk: '#FFFFFF', infoBg: '#FFFFFF', infoInk: '#141414', titleFont: SANS, titleWeight: 900, orn: 'stripes', dark: true }
	};

	/** Allergen hints: words in an ingredient that usually mean that allergen. */
	var SPOT = {
		milk: /\b(milk|butter|buttermilk|cream|cheese|whey|casein|caseinate|yogh?urt|ghee|lactose|half[- ]and[- ]half)\b/i,
		eggs: /\b(eggs?|egg whites?|egg yolks?|mayonnaise|meringue|albumen)\b/i,
		fish: /\b(fish|anchov(y|ies)|salmon|tuna|cod|tilapia|halibut|trout|sardines?|pollock|bass|catfish|fish sauce)\b/i,
		shellfish: /\b(shrimp|prawns?|crabs?|lobsters?|crawfish|crayfish)\b/i,
		tree_nuts: /\b(almonds?|pecans?|walnuts?|cashews?|pistachios?|hazelnuts?|filberts?|macadamias?|brazil nuts?|pine nuts?|chestnuts?|praline|marzipan|almond (flour|meal|butter|extract))\b/i,
		peanuts: /\b(peanuts?|peanut butter|groundnuts?)\b/i,
		wheat: /\b(wheat|semolina|spelt|durum|farro|couscous|bulgur|einkorn|graham|bread crumbs|breadcrumbs|panko|seitan|malt)\b|(^|[^a-z])((all[- ]purpose|enriched|bread|pastry|cake|self[- ]rising|unbleached|white|whole wheat) )?flour\b/i,
		soy: /\b(soy|soya|soybeans?|tofu|edamame|tamari|miso|tempeh|shoyu)\b/i,
		sesame: /\b(sesame|tahini|benne)\b/i
	};
	// Flours that aren't wheat.
	var NOT_WHEAT_FLOUR = /\b(almond|rice|coconut|oat|tapioca|cassava|corn|chickpea|garbanzo|buckwheat|potato|sorghum|millet|quinoa|teff|arrowroot|banana|hemp|flax|sunflower)\s+(flour|meal)\b/i;
	var NUT_NAMES = [ 'almonds', 'pecans', 'walnuts', 'cashews', 'pistachios', 'hazelnuts', 'macadamias', 'brazil nuts', 'pine nuts', 'chestnuts' ];

	/* ---------------------------------------------------------------
	 * State
	 * ------------------------------------------------------------- */

	var opts = null;
	var state = {
		container: 'jar', set: 'wrap-lid', style: 'farmhouse',
		brand: '', product: '', tagline: '', count: '', netAmount: '', netUnit: 'oz',
		ingredients: [], allergens: {}, details: { tree_nuts: '', fish: '', shellfish: '' }, noneConfirmed: false,
		shared: '', business: '', address: '', website: '', qr: false, statement: '', storage: '',
		batch: '', made: '', bestBy: '', bestByBlank: false,
		logoId: 0, logoImg: null, nutritionId: 0, nutritionImg: null,
		material: 0, quantity: 100, proof: false, confirm: false, busy: false, view: '3d', flatPiece: '',
		// The home kitchen statement on its own small sticker, offered only when it won't fit on the label at 10-point.
		statementSticker: false
	};
	var statementOffer = false;
	var statementNote = '';
	var dismissed = {};
	var qrCache = {};

	/* ---------------------------------------------------------------
	 * Text and drawing helpers (design units)
	 * ------------------------------------------------------------- */

	function font( weight, size, family, style ) {
		return ( style ? style + ' ' : '' ) + weight + ' ' + size + 'px ' + ( family || SANS );
	}

	/** Measures a string with letter spacing, the same on every browser. */
	function spacedWidth( ctx, str, spacing ) {
		if ( ! spacing ) { return ctx.measureText( str ).width; }
		var chars = Array.from( str );
		return chars.reduce( function ( s, ch ) { return s + ctx.measureText( ch ).width; }, 0 ) + spacing * ( chars.length - 1 );
	}

	/** One line of text, centered (or left/right), shrunk to fit maxW. Returns the size used. */
	function fit( ctx, str, x, y, o ) {
		if ( ! str ) { return 0; }
		var size = o.size, spacing = o.spacing || 0;
		ctx.font = font( o.weight || 400, size, o.family, o.style );
		while ( o.maxW && spacedWidth( ctx, str, spacing ) > o.maxW && size > 4 ) {
			size -= 0.25;
			spacing = ( o.spacing || 0 ) * size / o.size;
			ctx.font = font( o.weight || 400, size, o.family, o.style );
		}
		ctx.fillStyle = o.color || '#141414';
		ctx.textBaseline = 'alphabetic';
		var w = spacedWidth( ctx, str, spacing );
		var start = 'left' === o.align ? x : ( 'right' === o.align ? x - w : x - w / 2 );
		if ( ! spacing ) {
			ctx.textAlign = 'left';
			ctx.fillText( str, start, y );
			return size;
		}
		ctx.textAlign = 'left';
		Array.from( str ).forEach( function ( ch ) {
			ctx.fillText( ch, start, y );
			start += ctx.measureText( ch ).width + spacing;
		} );
		return size;
	}

	/** Splits a title onto two lines if it's long. */
	function twoLines( str, max ) {
		str = ( str || '' ).trim();
		if ( str.length <= max || str.indexOf( ' ' ) < 0 ) { return [ str ]; }
		var mid = str.length / 2, best = -1;
		for ( var i = 0; i < str.length; i++ ) {
			if ( ' ' === str[ i ] && ( best < 0 || Math.abs( i - mid ) < Math.abs( best - mid ) ) ) { best = i; }
		}
		return [ str.slice( 0, best ), str.slice( best + 1 ) ];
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

	function circle( ctx, cx, cy, r ) {
		ctx.beginPath();
		ctx.arc( cx, cy, r, 0, Math.PI * 2 );
	}

	function containImage( ctx, img, x, y, w, h ) {
		var s = Math.min( w / img.width, h / img.height );
		var dw = img.width * s, dh = img.height * s;
		ctx.drawImage( img, x + ( w - dw ) / 2, y + ( h - dh ) / 2, dw, dh );
	}

	/**
	 * Flowing text: blocks of rich segments [[text, bold]], wrapped to
	 * width w at a given size. Returns the lines (for drawing) and height.
	 */
	function layoutFlow( ctx, blocks, w, size ) {
		var out = [], y = 0;
		var base = size;
		blocks.forEach( function ( b, bi ) {
			var size = b.minSize ? Math.max( base, b.minSize ) : base;
			var lh = size * 1.25;
			if ( bi && ! b.tight ) { y += size * 0.45; }
			var pad = b.box ? size * 0.45 : 0;
			var inner = w - pad * 2;
			var words = [];
			b.segs.forEach( function ( s ) {
				String( s[ 0 ] ).split( /(\s+)/ ).forEach( function ( p ) { if ( p ) { words.push( [ p, !! s[ 1 ] ] ); } } );
			} );
			var lines = [], line = [], lw = 0;
			words.forEach( function ( wd ) {
				ctx.font = font( wd[ 1 ] ? 800 : 450, size, SANS );
				var ww = ctx.measureText( wd[ 0 ] ).width;
				var space = /^\s+$/.test( wd[ 0 ] );
				if ( ! space && line.length && lw + ww > inner ) {
					lines.push( line ); line = []; lw = 0;
				}
				if ( space && ! line.length ) { return; }
				// A single word wider than the line: break it.
				if ( ! space && ww > inner ) {
					var chars = Array.from( wd[ 0 ] ), part = '';
					chars.forEach( function ( ch ) {
						if ( ctx.measureText( part + ch ).width > inner && part ) {
							line.push( [ part, wd[ 1 ], ctx.measureText( part ).width ] );
							lines.push( line ); line = []; lw = 0; part = '';
						}
						part += ch;
					} );
					wd = [ part, wd[ 1 ] ];
					ww = ctx.measureText( part ).width;
				}
				line.push( [ wd[ 0 ], wd[ 1 ], ww ] );
				lw += ww;
			} );
			if ( line.length ) { lines.push( line ); }
			var h = lines.length * lh + pad * 2 - ( size * 0.25 );
			out.push( { block: b, lines: lines, y: y, h: h, pad: pad, size: size, lh: lh } );
			y += h;
		} );
		return { items: out, height: y, size: base, lh: base * 1.25 };
	}

	/** Finds the biggest text size (up to max) whose flow fits in h. */
	function fitFlow( ctx, blocks, w, h, max ) {
		var size = max || MAX_TEXT, flow = layoutFlow( ctx, blocks, w, size );
		while ( flow.height > h && size > MIN_TEXT ) {
			size = Math.max( MIN_TEXT, size - 0.25 );
			flow = layoutFlow( ctx, blocks, w, size );
		}
		flow.overflow = flow.height > h + 0.5;
		return flow;
	}

	/** Draws a laid-out flow at (x, y). Marks record where each named block starts. */
	function drawFlow( ctx, flow, x, y, w, th, marks ) {
		flow.items.forEach( function ( it ) {
			var b = it.block, top = y + it.y;
			var fs = it.size || flow.size, flh = it.lh || flow.lh;
			if ( b.mark && marks ) { marks[ b.mark ] = [ x, top + fs * 0.4 ]; }
			if ( b.box ) {
				ctx.fillStyle = b.boxBg;
				roundRect( ctx, x, top, w, it.h, Math.min( 6, fs * 0.5 ) );
				ctx.fill();
			}
			it.lines.forEach( function ( ln, i ) {
				var cx = x + it.pad;
				var by = top + it.pad + ( i + 1 ) * flh - fs * 0.3;
				ln.forEach( function ( p ) {
					ctx.font = font( p[ 1 ] ? 800 : 450, fs, SANS );
					ctx.fillStyle = b.color || th.ink;
					ctx.textAlign = 'left';
					ctx.fillText( p[ 0 ], cx, by );
					cx += p[ 2 ];
				} );
				if ( b.blankLine && i === ln.length - 1 ) { /* drawn below */ }
			} );
			if ( b.blankLine ) {
				// "BEST BY ______": a line to write on.
				var last = it.lines[ it.lines.length - 1 ] || [];
				var used = last.reduce( function ( s, p ) { return s + p[ 2 ]; }, 0 );
				var ly = top + it.lines.length * flh - fs * 0.2;
				ctx.strokeStyle = b.color || th.ink;
				ctx.lineWidth = Math.max( 0.6, fs * 0.08 );
				ctx.beginPath();
				ctx.moveTo( x + used + fs * 0.3, ly );
				ctx.lineTo( x + Math.min( w, used + fs * 9 ), ly );
				ctx.stroke();
			}
		} );
	}

	/* ---------------------------------------------------------------
	 * Ornaments
	 * ------------------------------------------------------------- */

	function sprig( ctx, x, y, s, col, flip ) {
		ctx.save();
		ctx.translate( x, y );
		ctx.scale( flip ? -s : s, s );
		ctx.strokeStyle = col;
		ctx.fillStyle = col;
		ctx.lineWidth = 0.6;
		ctx.beginPath(); ctx.moveTo( -10, 0 ); ctx.quadraticCurveTo( 0, -2, 10, 0 ); ctx.stroke();
		for ( var i = -7; i <= 7; i += 3.5 ) {
			[ -1, 1 ].forEach( function ( d ) {
				ctx.save();
				ctx.translate( i, -0.5 * ( 1 - Math.abs( i ) / 10 ) );
				ctx.rotate( d * 0.7 + 0.25 );
				ctx.beginPath(); ctx.ellipse( 0, d * 1.9, 0.9, 2.1, 0, 0, Math.PI * 2 ); ctx.fill();
				ctx.restore();
			} );
		}
		ctx.restore();
	}

	function ridge( ctx, cx, base, w, th ) {
		var x = cx - w / 2;
		ctx.fillStyle = th.accent;
		circle( ctx, cx, base - w * 0.2, w * 0.2 ); ctx.fill();
		var peaks = function ( col, dx, scale ) {
			ctx.fillStyle = col;
			ctx.beginPath();
			ctx.moveTo( x + dx, base );
			ctx.lineTo( x + dx + w * 0.22 * scale, base - w * 0.14 * scale );
			ctx.lineTo( x + dx + w * 0.34 * scale, base - w * 0.07 * scale );
			ctx.lineTo( x + dx + w * 0.52 * scale, base - w * 0.25 * scale );
			ctx.lineTo( x + dx + w * 0.74 * scale, base - w * 0.05 * scale );
			ctx.lineTo( x + dx + w * 0.86 * scale, base - w * 0.1 * scale );
			ctx.lineTo( x + dx + w * scale, base );
			ctx.closePath();
			ctx.fill();
		};
		peaks( th.dark ? '#2F4A3F' : '#7E9A8B', 0, 1 );
		peaks( th.dark ? '#3D5D4F' : '#5E7D6E', w * 0.08, 0.86 );
	}

	function fern( ctx, cx, cy, s, col ) {
		ctx.save();
		ctx.translate( cx, cy );
		ctx.fillStyle = col;
		for ( var i = 0; i < 7; i++ ) {
			ctx.save();
			ctx.rotate( -1.2 + i * 0.4 );
			ctx.beginPath(); ctx.ellipse( 0, -s * 0.55, s * 0.09, s * 0.42, 0, 0, Math.PI * 2 ); ctx.fill();
			ctx.restore();
		}
		ctx.restore();
	}

	function leaf( ctx, cx, cy, s, col ) {
		ctx.save();
		ctx.translate( cx, cy );
		ctx.strokeStyle = col;
		ctx.fillStyle = col;
		ctx.lineWidth = s * 0.04;
		ctx.beginPath(); ctx.moveTo( -s * 0.5, s * 0.15 ); ctx.quadraticCurveTo( 0, -s * 0.05, s * 0.5, -s * 0.12 ); ctx.stroke();
		for ( var i = 0; i < 5; i++ ) {
			var t = -0.38 + i * 0.2;
			[ -1, 1 ].forEach( function ( d ) {
				ctx.save();
				ctx.translate( t * s, s * ( 0.06 - t * 0.25 ) );
				ctx.rotate( d * 0.9 - 0.2 );
				ctx.beginPath(); ctx.ellipse( 0, -d * s * 0.11, s * 0.05, s * 0.12, 0, 0, Math.PI * 2 ); ctx.fill();
				ctx.restore();
			} );
		}
		ctx.restore();
	}

	/** The style's ornament, centered at (cx, cy), about s units tall. */
	function ornament( ctx, th, cx, cy, s ) {
		switch ( th.orn ) {
			case 'ridge': ridge( ctx, cx, cy + s * 0.45, s * 2.6, th ); break;
			case 'fern': fern( ctx, cx, cy + s * 0.4, s, th.brand ); break;
			case 'leaf': leaf( ctx, cx, cy, s * 1.6, th.brand ); break;
			case 'rule':
				ctx.fillStyle = th.accent;
				ctx.fillRect( cx - s * 0.5, cy - s * 0.06, s, s * 0.12 );
				break;
			case 'stripes':
				ctx.save();
				ctx.translate( cx, cy );
				[ th.title, th.accent, th.title ].forEach( function ( col, i ) {
					ctx.fillStyle = col;
					ctx.beginPath();
					var x0 = -s * 0.6 + i * s * 0.42;
					ctx.moveTo( x0, s * 0.3 ); ctx.lineTo( x0 + s * 0.2, s * 0.3 ); ctx.lineTo( x0 + s * 0.5, -s * 0.3 ); ctx.lineTo( x0 + s * 0.3, -s * 0.3 );
					ctx.closePath(); ctx.fill();
				} );
				ctx.restore();
				break;
			default:
				sprig( ctx, cx - s * 0.55, cy, s * 0.06, th.brand, false );
				sprig( ctx, cx + s * 0.55, cy, s * 0.06, th.brand, true );
		}
	}

	/* ---------------------------------------------------------------
	 * Label content
	 * ------------------------------------------------------------- */

	function num( n ) {
		return String( Math.round( n * 100 ) / 100 );
	}

	/** Same as YeffoPrint_Food_Labels::net_text(). */
	function netText( amount, unit ) {
		amount = parseFloat( amount );
		if ( ! ( amount > 0 ) ) { return ''; }
		var grams = function ( g ) { return g >= 1000 ? num( Math.round( g / 10 ) / 100 ) + ' kg' : Math.round( g ) + ' g'; };
		var ml = function ( m ) { return m >= 1000 ? num( Math.round( m / 10 ) / 100 ) + ' L' : Math.round( m ) + ' mL'; };
		if ( 'oz' === unit || 'lb' === unit ) {
			var oz = 'lb' === unit ? amount * 16 : amount, g = oz * 28.349523125;
			if ( oz >= 16 && oz < 64 ) {
				var lb = Math.floor( oz / 16 ), rest = oz - lb * 16;
				return 'NET WT ' + num( oz ) + ' OZ (' + lb + ' LB' + ( rest > 0 ? ' ' + num( rest ) + ' OZ' : '' ) + ') ' + grams( g );
			}
			if ( oz >= 64 ) { return 'NET WT ' + num( oz / 16 ) + ' LB (' + grams( g ) + ')'; }
			return 'NET WT ' + num( oz ) + ' OZ (' + grams( g ) + ')';
		}
		if ( 'fl oz' === unit ) {
			var m = amount * 29.5735295625;
			if ( amount >= 16 && amount < 128 ) {
				var pt = Math.floor( amount / 16 ), r = amount - pt * 16;
				var both = ( 0 === pt % 2 && 0 === r ) ? ( pt / 2 ) + ' QT' : pt + ' PT' + ( r > 0 ? ' ' + num( r ) + ' FL OZ' : '' );
				return 'NET ' + num( amount ) + ' FL OZ (' + both + ') ' + ml( m );
			}
			return 'NET ' + num( amount ) + ' FL OZ (' + ml( m ) + ')';
		}
		if ( 'g' === unit ) { return 'NET WT ' + grams( amount ) + ' (' + num( Math.round( amount / 28.349523125 * 10 ) / 10 ) + ' OZ)'; }
		if ( 'kg' === unit ) { return 'NET WT ' + num( amount ) + ' kg (' + num( amount * 1000 / 453.59237 ) + ' LB)'; }
		if ( 'mL' === unit ) { return 'NET ' + ml( amount ) + ' (' + num( Math.round( amount / 29.5735295625 * 10 ) / 10 ) + ' FL OZ)'; }
		if ( 'L' === unit ) { return 'NET ' + num( amount ) + ' L (' + num( Math.round( amount * 1000 / 29.5735295625 * 10 ) / 10 ) + ' FL OZ)'; }
		return '';
	}

	function ingredientsText( list ) {
		var parts = list.filter( function ( r ) { return r.name.trim(); } ).map( function ( r ) {
			return r.sub.trim() ? r.name.trim() + ' (' + r.sub.trim() + ')' : r.name.trim();
		} );
		return parts.length ? parts.join( ', ' ) + '.' : '';
	}

	function containsText( allergens, details ) {
		var out = [];
		Object.keys( opts.allergens ).forEach( function ( key ) {
			if ( ! allergens[ key ] ) { return; }
			var label = ( 'tree_nuts' === key ? 'Tree nuts' : opts.allergens[ key ] ).toUpperCase();
			var d = ( details[ key ] || '' ).trim();
			out.push( d ? label + ' (' + d.toUpperCase() + ')' : label );
		} );
		return out.length ? 'CONTAINS: ' + out.join( ', ' ) + '.' : '';
	}

	/** Everything the drawings need, from the form (or sample values for empty required fields). */
	function values( forSample ) {
		var s = forSample || state;
		var hasExtra = setPieces().some( function ( k ) { return 'lid' === k || 'seal' === k; } );
		return {
			brand: s.brand.trim(), product: s.product.trim(), tagline: s.tagline.trim(), count: s.count.trim(),
			net: netText( s.netAmount, s.netUnit ),
			ingredients: ingredientsText( s.ingredients ),
			contains: containsText( s.allergens, s.details ),
			shared: s.shared.trim(), business: s.business.trim(), address: s.address.trim(), website: s.website.trim(),
			statement: s.statement.trim(), storage: s.storage.trim(),
			batch: s.batch.trim(), made: s.made.trim(), bestBy: s.bestBy.trim(), bestByBlank: s.bestByBlank,
			datesOnExtra: hasExtra && 'lid' !== state.container,
			logoImg: s.logoImg, nutritionImg: s.nutritionImg, qrImg: null
		};
	}

	/** The flowing info blocks: ingredients, allergens, maker, dates. */
	function infoBlocks( f, th, o ) {
		o = o || {};
		var ink = th.infoInk || th.ink, blocks = [];
		if ( f.ingredients ) { blocks.push( { segs: [ [ 'INGREDIENTS: ', true ], [ f.ingredients ] ], color: ink, mark: 'ingredients' } ); }
		if ( f.contains ) { blocks.push( { segs: [ [ f.contains, true ] ], box: true, boxBg: th.box, color: th.boxInk, mark: 'contains' } ); }
		if ( f.shared ) { blocks.push( { segs: [ [ f.shared ] ], color: ink, tight: !! f.contains ? false : true } ); }
		if ( f.storage && ! o.noStorage ) { blocks.push( { segs: [ [ f.storage ] ], color: ink } ); }
		if ( o.maker !== false && ( f.business || f.address ) ) {
			blocks.push( { segs: [ [ 'MADE BY: ', true ], [ [ f.business, f.address ].filter( Boolean ).join( ', ' ) ] ], color: ink, mark: 'maker' } );
		}
		if ( f.website && ! o.noWebsite ) { blocks.push( { segs: [ [ f.website, true ] ], color: ink, tight: true } ); }
		if ( f.statement && ! o.noStatement && ! f.statementOnSticker ) { blocks.push( { segs: [ [ f.statement, true ] ], color: ink, mark: 'statement', minSize: PT10 } ); }
		if ( ! f.datesOnExtra && o.dates !== false ) {
			var bits = [];
			if ( f.batch ) { bits.push( 'BATCH ' + f.batch ); }
			if ( f.made ) { bits.push( 'MADE ' + f.made ); }
			if ( f.bestByBlank ) {
				blocks.push( { segs: [ [ ( bits.length ? bits.join( ' · ' ) + ' · ' : '' ) + 'BEST BY', true ] ], color: ink, blankLine: true, mark: 'dates' } );
			} else {
				if ( f.bestBy ) { bits.push( 'BEST BY ' + f.bestBy ); }
				if ( bits.length ) { blocks.push( { segs: [ [ bits.join( ' · ' ), true ] ], color: ink, mark: 'dates' } ); }
			}
		}
		return blocks;
	}

	/** Brand line, product name, tagline (and count) stacked in a box. */
	function brandBlock( ctx, f, th, x, y, w, h, big, marks ) {
		var cx = x + w / 2;
		var ornH = h * ( big ? 0.34 : 0.2 );
		var cursor = y;
		if ( f.logoImg ) {
			containImage( ctx, f.logoImg, x + w * 0.15, cursor, w * 0.7, ornH );
		} else if ( big || 'sprig' !== th.orn ) {
			ornament( ctx, th, cx, cursor + ornH * 0.55, ornH * ( big ? 0.75 : 0.62 ) );
		}
		cursor += ornH + h * 0.04;
		var brandSize = h * ( big ? 0.075 : 0.085 );
		if ( f.brand ) {
			cursor += brandSize;
			var bw = fit( ctx, f.brand.toUpperCase(), cx, cursor, { weight: big ? 900 : 700, size: brandSize, spacing: brandSize * 0.25, color: th.brand, maxW: w * 0.82 } );
			if ( 'sprig' === th.orn && ! f.logoImg && ! big ) {
				ctx.font = font( 700, bw, SANS );
				var half = spacedWidth( ctx, f.brand.toUpperCase(), bw * 0.25 ) / 2;
				sprig( ctx, cx - half - 10, cursor - bw * 0.35, bw * 0.06, th.brand, false );
				sprig( ctx, cx + half + 10, cursor - bw * 0.35, bw * 0.06, th.brand, true );
			}
			cursor += h * 0.05;
		}
		var lines = twoLines( f.product || 'Your Product', 16 );
		var tSize = h * ( lines.length > 1 ? ( big ? 0.13 : 0.15 ) : ( big ? 0.16 : 0.19 ) );
		if ( marks ) { marks.product = [ x + w * 0.08, cursor + tSize * 0.4 ]; }
		lines.forEach( function ( ln ) {
			cursor += tSize;
			fit( ctx, ln, cx, cursor, { family: th.titleFont, weight: th.titleWeight, style: th.titleStyle, size: tSize, color: th.title, maxW: w * 0.94 } );
			cursor += tSize * 0.12;
		} );
		if ( f.tagline ) {
			cursor += h * 0.08;
			fit( ctx, f.tagline, cx, cursor, { family: SERIF, style: 'italic', weight: 500, size: h * 0.065, color: th.sub || th.ink, maxW: w * 0.9 } );
		}
		if ( f.count ) {
			cursor += h * 0.075;
			fit( ctx, f.count, cx, cursor, { weight: 500, size: h * 0.06, color: th.sub || th.ink, maxW: w * 0.9 } );
		}
		return cursor;
	}

	function netLine( ctx, f, th, cx, y, size, maxW, marks ) {
		if ( ! f.net ) { return; }
		if ( marks ) { marks.net = [ cx - maxW / 2, y - size * 0.4 ]; }
		fit( ctx, f.net, cx, y, { weight: 800, size: size, spacing: size * 0.06, color: th.dark ? th.ink : th.ink, maxW: maxW } );
	}

	function background( ctx, th, w, h, shape ) {
		ctx.fillStyle = th.bg;
		ctx.fillRect( 0, 0, w, h );
		if ( 'circle' === shape ) { return; }
		if ( 'double' === th.frame ) {
			ctx.strokeStyle = th.accent;
			ctx.lineWidth = 1.6;
			roundRect( ctx, 6, 6, w - 12, h - 12, 7 ); ctx.stroke();
			ctx.lineWidth = 0.6;
			roundRect( ctx, 9.5, 9.5, w - 19, h - 19, 5 ); ctx.stroke();
		} else if ( 'edge' === th.frame ) {
			ctx.fillStyle = th.edge;
			ctx.fillRect( 0, 0, w, h );
			ctx.fillStyle = th.bg;
			roundRect( ctx, 7, 7, w - 14, h - 14, 9 ); ctx.fill();
		} else if ( 'line' === th.frame ) {
			ctx.strokeStyle = th.accent;
			ctx.lineWidth = 0.8;
			roundRect( ctx, 7, 7, w - 14, h - 14, 7 ); ctx.stroke();
		}
	}

	/** A light panel behind info text on dark styles. */
	function infoPanel( ctx, th, x, y, w, h ) {
		if ( ! th.infoBg ) { return; }
		ctx.fillStyle = th.infoBg;
		roundRect( ctx, x, y, w, h, 8 );
		ctx.fill();
	}

	function qrTile( ctx, img, x, y, size ) {
		ctx.fillStyle = '#FFFFFF';
		roundRect( ctx, x, y, size, size, 4 );
		ctx.fill();
		if ( img ) {
			var smooth = ctx.imageSmoothingEnabled;
			ctx.imageSmoothingEnabled = false;
			ctx.drawImage( img, x + 2, y + 2, size - 4, size - 4 );
			ctx.imageSmoothingEnabled = smooth;
		}
	}

	/* ---------------------------------------------------------------
	 * Layouts: each draws one label and returns { overflow, marks }
	 * ------------------------------------------------------------- */

	var LAYOUTS = {
		/* 6 x 2" jar wrap: ingredients left, brand center, maker right. */
		wrap: function ( ctx, f, th ) {
			var marks = {}, over = false;
			background( ctx, th, 600, 200 );
			ctx.fillStyle = th.panel || th.bg;
			if ( th.panel && th.panel !== th.bg ) { ctx.fillRect( 196, 10, 208, 180 ); }
			ctx.strokeStyle = th.accent;
			ctx.lineWidth = 0.6;
			ctx.beginPath(); ctx.moveTo( 196, 16 ); ctx.lineTo( 196, 184 ); ctx.moveTo( 404, 16 ); ctx.lineTo( 404, 184 ); ctx.stroke();
			brandBlock( ctx, f, th, 206, 16, 188, 150, false, marks );
			netLine( ctx, f, th, 300, 182, 12.5, 180, marks );

			// The home kitchen statement (10-point) goes on the right with the maker and dates,
			// or on the left under the ingredients when that's the side with room.
			var ink = th.infoInk || th.ink;
			var statement = infoBlocks( f, th, {} ).filter( function ( b ) { return 'statement' === b.mark; } );
			var dates = infoBlocks( f, th, {} ).filter( function ( b ) { return 'dates' === b.mark; } );
			var leftBase = infoBlocks( f, th, { maker: false, noWebsite: true, dates: false, noStatement: true } );
			var rightBase = [];
			if ( f.business || f.address ) { rightBase.push( { segs: [ [ 'MADE BY: ', true ], [ [ f.business, f.address ].filter( Boolean ).join( ', ' ) ] ], color: ink, mark: 'maker' } ); }
			if ( f.website ) { rightBase.push( { segs: [ [ f.website, true ] ], color: ink, tight: true } ); }
			var qh = f.qrImg ? 58 : 0;
			var options = [
				{ left: leftBase, right: rightBase.concat( statement, dates ) },
				{ left: leftBase.concat( statement ), right: rightBase.concat( dates ) }
			].map( function ( o ) {
				o.lf = fitFlow( ctx, o.left, 156, 160 );
				o.rf = fitFlow( ctx, o.right, 156, 160 - qh );
				o.over = o.lf.overflow || o.rf.overflow;
				return o;
			} );
			var pick = options[ 0 ].over && statement.length && ! options[ 1 ].over ? options[ 1 ] : options[ 0 ];
			infoPanel( ctx, th, 12, 12, 178, 176 );
			drawFlow( ctx, pick.lf, 22, 20, 156, th, marks );
			infoPanel( ctx, th, 410, 12, 178, 176 );
			drawFlow( ctx, pick.rf, 420, 20, 156, th, marks );
			if ( f.qrImg ) { qrTile( ctx, f.qrImg, 420, 124, 54 ); }
			over = pick.over;
			return { overflow: over, marks: marks };
		},

		/* 3.5 x 4.5" all-in-one: brand on top, everything else below, net at the bottom. */
		all: function ( ctx, f, th ) {
			var marks = {};
			background( ctx, th, 350, 450 );
			brandBlock( ctx, f, th, 22, 18, 306, 175, false, marks );
			infoPanel( ctx, th, 14, 204, 322, 206 );
			var qh = f.qrImg ? 62 : 0;
			var flow = fitFlow( ctx, infoBlocks( f, th ), 296 - qh, 190 );
			drawFlow( ctx, flow, 27, 214, 296 - qh, th, marks );
			if ( f.qrImg ) { qrTile( ctx, f.qrImg, 271, 214, 54 ); }
			netLine( ctx, f, th, 175, 436, 15, 300, marks );
			return { overflow: flow.overflow, marks: marks };
		},

		/* 3.5 x 4.5" front: brand big, net weight at the bottom. */
		front: function ( ctx, f, th ) {
			var marks = {};
			background( ctx, th, 350, 450 );
			brandBlock( ctx, f, th, 22, 34, 306, 350, true, marks );
			ctx.strokeStyle = th.dark ? 'rgba(255,255,255,.25)' : th.accent;
			ctx.lineWidth = 0.6;
			ctx.beginPath(); ctx.moveTo( 45, 400 ); ctx.lineTo( 305, 400 ); ctx.stroke();
			netLine( ctx, f, th, 175, 430, 16, 290, marks );
			return { overflow: false, marks: marks };
		},

		/* 3.5 x 4.5" back: details, Nutrition Facts on the right if uploaded. */
		back: function ( ctx, f, th ) {
			var marks = {};
			var bg = th.infoBg || th.bg, ink = th.infoInk || th.ink;
			ctx.fillStyle = bg;
			ctx.fillRect( 0, 0, 350, 450 );
			ctx.fillStyle = th.dark ? th.bg : th.accent;
			ctx.fillRect( 0, 0, 350, 40 );
			fit( ctx, [ f.brand, f.product ].filter( Boolean ).join( ' · ' ).toUpperCase() || 'YOUR PRODUCT', 175, 26, { weight: 800, size: 11, spacing: 2, color: th.dark ? th.ink : '#FFFFFF', maxW: 320 } );
			var lt = th.infoBg ? th : th;
			var nut = f.nutritionImg;
			var w = nut ? 160 : 314;
			var qh = f.qrImg ? 66 : 0;
			var flow = fitFlow( ctx, infoBlocks( f, { ink: ink, infoInk: ink, box: th.box, boxInk: th.boxInk } ), w, 384 - qh );
			drawFlow( ctx, flow, 18, 54, w, { ink: ink }, marks );
			if ( nut ) {
				containImage( ctx, nut, 186, 52, 150, 380 );
				marks.nutrition = [ 186, 60 ];
			}
			if ( f.qrImg ) { qrTile( ctx, f.qrImg, 18, 380, 56 ); }
			return { overflow: flow.overflow, marks: marks, lt: lt };
		},

		/* 4 x 2.5" box: brand left, details right. */
		box: function ( ctx, f, th ) {
			var marks = {};
			background( ctx, th, 400, 250 );
			brandBlock( ctx, f, th, 16, 16, 176, 190, false, marks );
			netLine( ctx, f, th, 104, 230, 11.5, 170, marks );
			ctx.strokeStyle = th.accent;
			ctx.lineWidth = 0.6;
			ctx.beginPath(); ctx.moveTo( 200, 18 ); ctx.lineTo( 200, 232 ); ctx.stroke();
			infoPanel( ctx, th, 206, 12, 182, 226 );
			var qh = f.qrImg ? 52 : 0;
			var flow = fitFlow( ctx, infoBlocks( f, th ), 166, 210 - qh );
			drawFlow( ctx, flow, 214, 20, 166, th, marks );
			if ( f.qrImg ) { qrTile( ctx, f.qrImg, 214, 186, 48 ); }
			return { overflow: flow.overflow, marks: marks };
		},

		/* 2.5" lid: brand, batch or product, dates. */
		lid: function ( ctx, f, th ) {
			var r = 125;
			ctx.fillStyle = th.accent;
			circle( ctx, r, r, r ); ctx.fill();
			ctx.fillStyle = th.dark ? ( th.infoBg || '#FFFFFF' ) : th.bg;
			circle( ctx, r, r, r - 12 ); ctx.fill();
			var ink = th.dark ? ( th.infoInk || '#141414' ) : th.ink;
			var title = th.dark ? th.bg : th.title;
			ctx.strokeStyle = th.accent;
			ctx.lineWidth = 0.8;
			circle( ctx, r, r, r - 18 ); ctx.stroke();
			if ( f.brand ) { fit( ctx, f.brand.toUpperCase(), r, 66, { weight: 700, size: 12, spacing: 3, color: th.dark ? th.bg : th.brand, maxW: 150 } ); }
			if ( f.logoImg ) { containImage( ctx, f.logoImg, r - 40, 74, 80, 34 ); } else { ornament( ctx, th.dark ? THEMES.farmhouse === th ? th : Object.assign( {}, th, { brand: th.accent } ) : th, r, 92, 22 ); }
			var big = f.batch ? 'Batch ' + f.batch : ( f.product || 'Your Product' );
			fit( ctx, big, r, 146, { family: th.titleFont, weight: th.titleWeight, style: th.titleStyle, size: 30, color: title, maxW: 176 } );
			var lines = [];
			if ( f.made ) { lines.push( 'MADE ' + f.made ); }
			if ( f.bestByBlank ) { lines.push( 'BEST BY ________' ); } else if ( f.bestBy ) { lines.push( 'BEST BY ' + f.bestBy ); }
			if ( ! lines.length && f.batch && f.product ) { lines.push( f.product.toUpperCase() ); }
			if ( ! lines.length && f.tagline ) { lines.push( f.tagline ); }
			lines.slice( 0, 2 ).forEach( function ( l, i ) { fit( ctx, l, r, 174 + i * 18, { weight: 700, size: 12, spacing: 1.2, color: ink, maxW: 160 } ); } );
			return { overflow: false, marks: {} };
		},

		/* 1.75" seal: scalloped, the made date (or product) big. */
		seal: function ( ctx, f, th ) {
			var r = 87.5;
			ctx.fillStyle = th.accent;
			ctx.beginPath();
			for ( var i = 0; i < 48; i++ ) {
				var a = i / 48 * Math.PI * 2, rad = i % 2 ? r : r - 6;
				ctx.lineTo( r + Math.cos( a ) * rad, r + Math.sin( a ) * rad );
			}
			ctx.closePath();
			ctx.fill();
			ctx.fillStyle = th.dark ? ( th.infoBg || '#FFFFFF' ) : th.bg;
			circle( ctx, r, r, r - 15 ); ctx.fill();
			var ink = th.dark ? ( th.infoInk || '#141414' ) : th.ink;
			var top = f.made ? 'BAKED FRESH' : ( f.brand || '' ).toUpperCase();
			if ( f.made && 'bakery' !== state.style && f.brand ) { top = f.brand.toUpperCase(); }
			fit( ctx, top, r, 56, { weight: 800, size: 10, spacing: 2, color: th.dark ? th.bg : th.brand, maxW: 110 } );
			var big = f.made || f.product || 'Your Product';
			fit( ctx, big, r, 102, { family: th.titleFont, weight: th.titleWeight, style: th.titleStyle, size: f.made ? 34 : 24, color: th.dark ? th.bg : th.title, maxW: 120 } );
			ctx.fillStyle = ink;
			ctx.fillRect( r - 28, 114, 56, 0.9 );
			var bottom = f.bestByBlank ? 'BEST BY ______' : ( f.bestBy ? 'ENJOY BY ' + f.bestBy : ( f.batch ? 'BATCH ' + f.batch : ( f.made ? '' : f.tagline ) ) );
			fit( ctx, bottom, r, 132, { weight: 700, size: 9.5, spacing: 1, color: ink, maxW: 110 } );
			return { overflow: false, marks: {} };
		}
	};

	/* ---------------------------------------------------------------
	 * Statement sticker: the home kitchen statement alone, at 10-point,
	 * in the label's colors, when it won't fit on the label itself.
	 * ------------------------------------------------------------- */

	var STATEMENT_PAD = 11; // Text inset from the cut line, design units.
	var measureCanvas = null;

	function statementLines( ctx, text, w ) {
		ctx.font = font( 600, PT10, SANS );
		var lines = [], line = '';
		String( text ).split( /\s+/ ).filter( Boolean ).forEach( function ( word ) {
			var next = line ? line + ' ' + word : word;
			if ( line && ctx.measureText( next ).width > w ) { lines.push( line ); line = word; } else { line = next; }
			// A word wider than the line: break it.
			while ( ctx.measureText( line ).width > w && line.length > 1 ) {
				var cut = line.length - 1;
				while ( cut > 1 && ctx.measureText( line.slice( 0, cut ) ).width > w ) { cut--; }
				lines.push( line.slice( 0, cut ) );
				line = line.slice( cut );
			}
		} );
		if ( line ) { lines.push( line ); }
		return lines;
	}

	/** The smallest sticker size ([w, h] inches) that holds the statement at 10-point, or null. */
	function statementSize( text ) {
		if ( ! text || ! opts.statement_sizes ) { return null; }
		measureCanvas = measureCanvas || document.createElement( 'canvas' );
		var ctx = measureCanvas.getContext( '2d' );
		for ( var i = 0; i < opts.statement_sizes.length; i++ ) {
			var sz = opts.statement_sizes[ i ];
			var lines = statementLines( ctx, text, sz[ 0 ] * 100 - STATEMENT_PAD * 2 );
			if ( lines.length * PT10 * 1.2 <= sz[ 1 ] * 100 - STATEMENT_PAD * 2 + 0.5 ) { return sz; }
		}
		return null;
	}

	/** Puts the statement sticker's size into opts.pieces so render() can draw it. */
	function statementPiece( text ) {
		var sz = statementSize( text );
		if ( ! sz ) { return null; }
		opts.pieces.statement = { key: 'statement', name: 'Statement sticker', w: sz[ 0 ], h: sz[ 1 ], shape: 'rounded_square' };
		return opts.pieces.statement;
	}

	LAYOUTS.statement = function ( ctx, f, th ) {
		var p = opts.pieces.statement, w = p.w * 100, h = p.h * 100;
		ctx.fillStyle = th.bg;
		ctx.fillRect( 0, 0, w, h );
		ctx.strokeStyle = th.accent;
		ctx.lineWidth = 0.8;
		roundRect( ctx, 5, 5, w - 10, h - 10, 4 );
		ctx.stroke();
		var lines = statementLines( ctx, f.statement, w - STATEMENT_PAD * 2 );
		var lh = PT10 * 1.2;
		var y = ( h - lines.length * lh ) / 2 + PT10 * 0.95;
		ctx.font = font( 600, PT10, SANS );
		ctx.fillStyle = th.ink;
		ctx.textAlign = 'center';
		ctx.textBaseline = 'alphabetic';
		lines.forEach( function ( ln, i ) { ctx.fillText( ln, w / 2, y + i * lh ); } );
		ctx.textAlign = 'left';
		return { overflow: lines.length * lh > h - STATEMENT_PAD * 2 + 0.5, marks: {} };
	};

	/** Draws one label of the set. Returns { canvas, overflow, marks }. */
	function render( canvas, pieceKey, f, th, pxPerInch ) {
		var p = opts.pieces[ pieceKey ];
		var w = p.w * 100, h = p.h * 100, s = pxPerInch / 100;
		canvas.width = Math.max( 1, Math.round( w * s ) );
		canvas.height = Math.max( 1, Math.round( h * s ) );
		var ctx = canvas.getContext( '2d' );
		ctx.setTransform( s, 0, 0, s, 0, 0 );
		ctx.clearRect( 0, 0, w, h );
		ctx.save();
		if ( 'circle' === p.shape ) { circle( ctx, w / 2, h / 2, Math.min( w, h ) / 2 ); } else { roundRect( ctx, 0, 0, w, h, 6 ); }
		ctx.clip();
		var res = ( LAYOUTS[ pieceKey ] || LAYOUTS.all )( ctx, f, th );
		ctx.restore();
		return res;
	}

	/* ---------------------------------------------------------------
	 * Network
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

	function loadQr( url ) {
		if ( ! url ) { return Promise.resolve( null ); }
		if ( qrCache[ url ] ) { return qrCache[ url ]; }
		qrCache[ url ] = fetch( cfg.restUrl + 'qr?format=svg&text=' + encodeURIComponent( url ) )
			.then( function ( r ) { if ( ! r.ok ) { throw new Error( 'qr' ); } return r.text(); } )
			.then( function ( svg ) {
				return new Promise( function ( resolve ) {
					var img = new Image();
					img.onload = function () { resolve( img ); };
					img.onerror = function () { resolve( null ); };
					img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent( svg );
				} );
			} )
			.catch( function () { delete qrCache[ url ]; return null; } );
		return qrCache[ url ];
	}

	function postUpload( blob, name ) {
		var fd = new FormData();
		fd.append( 'files[]', blob, name );
		return fetch( cfg.restUrl + 'custom-orders/uploads', { method: 'POST', credentials: 'same-origin', headers: { 'X-WP-Nonce': cfg.nonce }, body: fd } )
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
	 * Page helpers
	 * ------------------------------------------------------------- */

	function esc( s ) {
		return String( s ).replace( /[&<>"']/g, function ( c ) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ c ]; } );
	}
	function money( n ) { return '$' + Number( n ).toFixed( 2 ); }
	function container() { return opts.containers[ state.container ]; }
	function setPieces() { var c = opts && opts.containers[ state.container ]; return c ? c.sets[ state.set ] || [] : []; }
	/** The set plus the statement sticker, when it's on. */
	function orderPieces() { return setPieces().concat( state.statementSticker && opts.pieces.statement ? [ 'statement' ] : [] ); }
	function needsInfo() { return !! container().info; }
	function material() {
		for ( var i = 0; i < opts.materials.length; i++ ) { if ( opts.materials[ i ].id === state.material ) { return opts.materials[ i ]; } }
		return null;
	}
	function sizeText( p ) { return 'circle' === p.shape ? p.w + '" round' : p.w + '" × ' + p.h + '"'; }

	/** Same as YeffoPrint_Sticker_Pricing::calculate() for a custom size, per label. */
	function unitPrice( p, tierQty, m ) {
		var F = opts.formula;
		if ( ! F ) { return 0; }
		var area = Math.max( p.w * p.h, F.min_area || 0 );
		var base = Math.round( ( F.base + F.rate * area + 1e-9 ) * 100 ) / 100;
		var tier = null;
		( F.tiers || [] ).forEach( function ( t ) { if ( tierQty >= t.threshold ) { tier = t; } } );
		var off = tier ? ( 'percent' === tier.type ? base * tier.value / 100 : Math.max( 0, base - tier.value ) ) : 0;
		return Math.max( 0, base - off + ( m && m.adjust ? +m.adjust : 0 ) + ( F.type || 0 ) + ( ( F.shapes || {} )[ p.shape ] || 0 ) );
	}

	function statementDiscount() { return ( opts.formula && +opts.formula.statement_discount ) || 0; }
	function containerWord() { return { jar: 'jar', pouch: 'pouch', box: 'box', lid: 'lid' }[ state.container ] || 'item'; }

	/** The statement sticker's price each: custom sticker formula at the labels' tier, less its discount. */
	function statementUnit() {
		var p = opts.pieces.statement;
		if ( ! p ) { return 0; }
		var u = unitPrice( p, state.quantity * setPieces().length, material() );
		return Math.round( u * ( 1 - statementDiscount() / 100 ) * 10000 ) / 10000;
	}

	function tierFor( qty ) {
		var tier = null;
		( ( opts.formula && opts.formula.tiers ) || [] ).forEach( function ( t ) { if ( qty >= t.threshold ) { tier = t; } } );
		return tier;
	}

	/* ---------------------------------------------------------------
	 * Allergen scan
	 * ------------------------------------------------------------- */

	/** { allergen: [ingredient words that suggest it] } from the ingredient list. */
	function spotted() {
		var found = {};
		state.ingredients.forEach( function ( row ) {
			var text = ( row.name + ' ' + row.sub ).toLowerCase();
			Object.keys( SPOT ).forEach( function ( key ) {
				var m = text.match( SPOT[ key ] );
				if ( ! m ) { return; }
				if ( 'wheat' === key && /flour/.test( m[ 0 ] ) && NOT_WHEAT_FLOUR.test( text ) && ! /wheat|all[- ]purpose|enriched|bread|pastry|cake|self[- ]rising/.test( text ) ) { return; }
				if ( 'milk' === key && /\b(peanut|almond|cashew|apple|cocoa|shea|nut|sun ?flower|coconut|oat|soy|rice)\s+(butter|milk|cream)\b/.test( text ) && ! /\b(butter|milk|cream)\b(?!\s)/.test( text.replace( /\b(peanut|almond|cashew|apple|cocoa|shea|nut|sun ?flower|coconut|oat|soy|rice)\s+(butter|milk|cream)\b/g, '' ) ) ) { return; }
				found[ key ] = found[ key ] || [];
				found[ key ].push( row.name.trim() );
			} );
		} );
		return found;
	}

	function nutsIn() {
		var names = [];
		state.ingredients.forEach( function ( row ) {
			var text = ( row.name + ' ' + row.sub ).toLowerCase();
			NUT_NAMES.forEach( function ( n ) {
				var stem = n.replace( /s$/, '' );
				if ( new RegExp( '\\b' + stem + 's?\\b' ).test( text ) && names.indexOf( n ) < 0 ) { names.push( n ); }
			} );
		} );
		return names.join( ', ' );
	}

	/* ---------------------------------------------------------------
	 * Drawing the page
	 * ------------------------------------------------------------- */

	var renderSeq = 0;
	var lastOverflow = [];

	function currentQr() {
		return state.qr ? cleanUrl( state.website ) : '';
	}

	/** The on-screen preview fills empty fields with sample words so a new label isn't blank. Print files use values() as typed. */
	var PLACEHOLDER = {
		brand: 'Your Kitchen', product: 'Product Name', net: 'NET WT 8 OZ (227 g)',
		ingredients: 'Your ingredients, listed heaviest first, show here.',
		business: 'Your business name', address: 'City, State ZIP'
	};
	function previewValues() {
		var f = values();
		var info = needsInfo();
		if ( ! f.brand && ! f.logoImg ) { f.brand = PLACEHOLDER.brand; }
		if ( ! f.product ) { f.product = PLACEHOLDER.product; }
		if ( info ) {
			[ 'net', 'ingredients', 'business', 'address' ].forEach( function ( k ) { if ( ! f[ k ] ) { f[ k ] = PLACEHOLDER[ k ]; } } );
		}
		return f;
	}

	function drawAll() {
		if ( ! opts ) { return; }
		var seq = ++renderSeq;
		var f = previewValues();
		var th = THEMES[ state.style ];
		loadQr( currentQr() ).then( function ( img ) {
			if ( seq !== renderSeq ) { return; }
			f.qrImg = img;
			var setList = setPieces();

			// Statement sticker: offered only when the 10-point statement is what
			// makes the label overflow, and dropped again once it fits.
			var canSticker = needsInfo() && !! f.statement && !! statementPiece( f.statement );
			var scratch = document.createElement( 'canvas' );
			var overflows = function ( onSticker ) {
				var g = Object.assign( {}, f, { statementOnSticker: onSticker } );
				return setList.some( function ( k ) { return render( scratch, k, g, th, 4 ).overflow; } );
			};
			var fitsOnLabel = ! overflows( false );
			statementOffer = false;
			if ( state.statementSticker && ( ! canSticker || fitsOnLabel ) ) {
				state.statementSticker = false;
				statementNote = canSticker ? 'Your home kitchen statement fits on the label now, so it’s back on the label and the statement sticker was taken off your order.' : '';
			}
			if ( state.statementSticker ) {
				statementNote = '';
			} else if ( canSticker && ! fitsOnLabel && ! overflows( true ) ) {
				statementOffer = true;
				statementNote = '';
			}
			f.statementOnSticker = state.statementSticker;

			var pieces = setList.concat( state.statementSticker ? [ 'statement' ] : [] );
			if ( setList.indexOf( state.flatPiece ) < 0 ) { state.flatPiece = setList[ 0 ]; }
			var flat = $( '[data-fl-flat]' );
			// One canvas per label, kept in order.
			var have = flat.querySelectorAll( 'canvas' );
			if ( have.length !== pieces.length ) {
				flat.innerHTML = pieces.map( function ( k ) {
					return '<figure class="yp-fl__piece' + ( 'statement' === k ? ' is-statement' : '' ) + '"><canvas data-fl-canvas="' + k + '" role="img" aria-label="' + esc( opts.pieces[ k ].name ) + ' preview"></canvas><figcaption>' + esc( opts.pieces[ k ].name ) + ' · ' + esc( sizeText( opts.pieces[ k ] ) ) + '</figcaption></figure>';
				} ).join( '' );
			} else {
				pieces.forEach( function ( k, i ) {
					have[ i ].setAttribute( 'data-fl-canvas', k );
					have[ i ].parentNode.classList.toggle( 'is-statement', 'statement' === k );
					have[ i ].nextElementSibling.textContent = opts.pieces[ k ].name + ' · ' + sizeText( opts.pieces[ k ] );
				} );
			}
			var dpr = window.devicePixelRatio || 1;
			var widest = pieces.reduce( function ( s, k ) { return s + opts.pieces[ k ].w; }, 0 );
			var boxW = flat.clientWidth || 360;
			var ppi = Math.min( 120, ( boxW - 16 * ( pieces.length - 1 ) ) / widest );
			lastOverflow = [];
			var textures = {};
			pieces.forEach( function ( k ) {
				var c = flat.querySelector( '[data-fl-canvas="' + k + '"]' );
				var res = render( c, k, f, th, ppi * dpr );
				var p = opts.pieces[ k ];
				c.style.width = ( p.w * ppi ) + 'px';
				c.style.height = ( p.h * ppi ) + 'px';
				c.classList.toggle( 'is-circle', 'circle' === p.shape );
				if ( res.overflow ) { lastOverflow.push( p.name ); }
				if ( 'statement' === k ) { return; }
				var tex = document.createElement( 'canvas' );
				render( tex, k, f, th, Math.min( 300, 2400 / Math.max( p.w, p.h ) ) );
				textures[ k ] = tex;
			} );
			update3d( setList, textures );
			var warn = $( '[data-fl-overflow]' );
			warn.hidden = ! lastOverflow.length;
			if ( lastOverflow.length && statementOffer ) {
				var sp = opts.pieces.statement;
				warn.innerHTML = '<strong>Your home kitchen statement doesn’t fit on the ' + esc( lastOverflow.join( ' and ' ).toLowerCase() ) + ' at 10-point</strong>, the size many states require. Shorten the other details, or print the statement on its own small sticker:' +
					'<span class="yp-fl__stmt-offer">' +
						'<span class="yp-fl__stmt-text"><b>Statement sticker, ' + esc( sizeText( sp ) ) + '</b> Just your statement at 10-point, in your label’s colors, one for each ' + esc( containerWord() ) + '. ' +
						'<b>' + money( statementUnit() ) + ' each</b>' + ( statementDiscount() > 0 ? ' (' + num( statementDiscount() ) + '% off)' : '' ) + '</span>' +
						'<button type="button" class="yp-fl-btn yp-fl-btn--accent" data-fl-statement-sticker="on">Add statement sticker</button>' +
					'</span>';
			} else if ( lastOverflow.length ) {
				warn.innerHTML = '<strong>Too much text for the ' + esc( lastOverflow.join( ' and ' ).toLowerCase() ) + '.</strong> ' + ( 'pouch' === state.container && 'all' === state.set ? 'Pick <button type="button" class="yp-fl__link" data-fl-goto-set="front-back">Front + back</button> to give the details their own label, or shorten the text.' : 'Shorten the ingredients or other details so the text stays readable.' ) +
					( state.statement.trim() ? ' Your home kitchen statement always prints at 10-point, the size many states require, so it needs more room than the other details.' : '' );
			} else {
				warn.innerHTML = '';
			}
			var info = $( '[data-fl-statement]' );
			if ( info ) {
				info.hidden = ! state.statementSticker && ! statementNote;
				if ( state.statementSticker ) {
					info.innerHTML = '<strong>Your statement prints on its own ' + esc( sizeText( opts.pieces.statement ) ) + ' sticker</strong> because it doesn’t fit on the label at 10-point. Same colors and quantity as your labels, ' + money( statementUnit() ) + ' each' + ( statementDiscount() > 0 ? ' (' + num( statementDiscount() ) + '% off)' : '' ) + '. ' +
						'<button type="button" class="yp-fl__link" data-fl-statement-sticker="off">Remove it</button>';
				} else if ( statementNote ) {
					info.textContent = statementNote;
				}
			}
			updatePrice();
		} );
	}

	/* 3D: the set on a jar, pouch or box (vial-3d.js). */
	var view3d = { failed: false, api: null, host: null, key: '' };
	var ON_3D = {
		jar: { key: 'foodJar', main: 'wrap', extra: { lid: 'lid' } },
		pouch: { key: 'pouch', main: null, extra: { back: 'back' } },
		box: { key: 'bakeryBox', main: 'box', extra: { seal: 'seal' } },
		lid: { key: 'masonLid', main: null, extra: {} }
	};
	function can3d() { return ! view3d.failed && !! cfg.threeUrl && !! window.YPVial3D && window.YPVial3D.supported(); }
	function finish3d() {
		var m = material();
		var f = m && m.finish ? m.finish : 'glossy';
		return 'holo' === f ? 'holographic' : f;
	}

	function update3d( pieces, textures ) {
		var stage = $( '[data-fl-stage]' );
		var ok = can3d();
		$( '[data-fl-views]' ).hidden = ! ok;
		var show = ok && '3d' === state.view;
		stage.hidden = ! show;
		$( '[data-fl-flat]' ).classList.toggle( 'is-under-3d', show );
		$( '[data-fl-view="3d"]' ).textContent = { jar: 'On a jar', pouch: 'On a pouch', box: 'On a box', lid: 'seal' === state.set ? 'On a box' : 'On a jar lid' }[ state.container ];
		if ( ! show ) { return; }
		var spec = ON_3D[ state.container ];
		var key = spec.key, main = spec.main || pieces[ 0 ];
		if ( 'lid' === state.container && 'seal' === state.set ) { key = 'bakerySeal'; }
		var p = opts.pieces[ main ];
		var mm = { w: p.w * 25.4, h: p.h * 25.4 };
		if ( ! view3d.api ) {
			view3d.host = document.createElement( 'div' );
			view3d.host.className = 'yp-vial3d yp-fl__3d';
			view3d.host.innerHTML = '<span class="yp-vial3d__loading">Loading 3D preview…</span><span class="yp-vial3d__hint" aria-hidden="true">⟲ Drag to turn</span>';
			stage.appendChild( view3d.host );
			view3d.api = window.YPVial3D.mount( view3d.host, { threeUrl: cfg.threeUrl, container: key, labelMm: mm, finish: finish3d() } );
			view3d.key = key + main;
			var mounted = view3d.api;
			view3d.api.ready.catch( function () {
				if ( mounted !== view3d.api ) { return; }
				view3d.failed = true;
				if ( view3d.host && view3d.host.parentNode ) { view3d.host.parentNode.removeChild( view3d.host ); }
				view3d.api = null;
				state.view = 'flat';
				update3d( pieces, textures );
			} );
		} else if ( view3d.key !== key + main ) {
			view3d.api.setContainer( key, mm );
			view3d.key = key + main;
		}
		view3d.api.setFinish( finish3d() );
		view3d.api.setLabel( textures[ main ] );
		Object.keys( spec.extra ).forEach( function ( name ) {
			var piece = spec.extra[ name ];
			if ( view3d.api.setExtra ) { view3d.api.setExtra( name, pieces.indexOf( piece ) >= 0 && piece !== main ? textures[ piece ] : null ); }
		} );
		$$( '[data-fl-view]' ).forEach( function ( b ) { b.setAttribute( 'aria-pressed', b.getAttribute( 'data-fl-view' ) === state.view ? 'true' : 'false' ); } );
		var label = { jar: 'On a jar', pouch: 'On a pouch', box: 'On a box', lid: 'seal' === state.set ? 'On a box' : 'On a jar lid' }[ state.container ];
		$( '[data-fl-view="3d"]' ).textContent = label;
		$( '[data-fl-turn-hint]' ).hidden = 'pouch' !== state.container || pieces.indexOf( 'back' ) < 0;
	}

	function updatePrice() {
		var pieces = orderPieces();
		var m = material();
		var qty = state.quantity;
		var all = qty * setPieces().length; // The statement sticker doesn't count toward bulk tiers.
		var rows = '', total = 0;
		pieces.forEach( function ( k ) {
			var p = opts.pieces[ k ];
			var each = 'statement' === k ? statementUnit() : unitPrice( p, all, m );
			var line = Math.round( each * qty * 100 ) / 100;
			total += line;
			rows += '<div class="yp-fl__sum-row"><span>' + qty + ' × ' + esc( p.name ) + ' ' + esc( sizeText( p ) ) + '</span><b>' + money( line ) + '</b></div>';
		} );
		var tier = tierFor( all );
		if ( tier ) {
			rows += '<div class="yp-fl__sum-row is-note"><span>' + ( 'percent' === tier.type ? tier.value + '% bulk discount included' : 'Bulk price included' ) + '</span></div>';
		}
		$( '[data-fl-sum-rows]' ).innerHTML = rows;
		$( '[data-fl-total]' ).textContent = money( total );
		$( '[data-fl-each]' ).textContent = qty > 0 ? money( total / qty ) + ' per ' + containerWord() : '';
		$$( '[data-fl-container]' ).forEach( function ( b ) {
			var c = opts.containers[ b.getAttribute( 'data-fl-container' ) ];
			var first = opts.pieces[ Object.values( c.sets )[ 0 ][ 0 ] ];
			var el = b.querySelector( '[data-fl-from]' );
			if ( el ) { el.textContent = 'from ' + money( unitPrice( first, 100, m ) ) + ' ea'; }
		} );
	}

	/* ---------------------------------------------------------------
	 * Form
	 * ------------------------------------------------------------- */

	function drawContainers() {
		var icons = {
			jar: '<svg viewBox="0 0 60 60" aria-hidden="true"><rect x="17" y="7" width="26" height="7" rx="2" fill="#C8A25A"/><rect x="14" y="14" width="32" height="40" rx="7" fill="#8E1B2B"/><rect x="14" y="26" width="32" height="15" fill="#F7F0E1"/></svg>',
			pouch: '<svg viewBox="0 0 60 60" aria-hidden="true"><path d="M15 7h30v8c2 10 3 27 2 38H13c-1-11 0-28 2-38z" fill="#C4986A"/><rect x="21" y="22" width="18" height="23" rx="3" fill="#1E2A25"/></svg>',
			box: '<svg viewBox="0 0 60 60" aria-hidden="true"><path d="M8 24l22-10 22 10v22L30 56 8 46z" fill="#D9B88D"/><path d="M8 24l22 10 22-10" fill="none" stroke="#A7834F"/><path d="M20 21l13-6 9 4-13 6z" fill="#FFF8F3"/></svg>',
			lid: '<svg viewBox="0 0 60 60" aria-hidden="true"><circle cx="30" cy="30" r="21" fill="#4F7A52"/><circle cx="30" cy="30" r="15" fill="#FFF8F3"/><rect x="21" y="28" width="18" height="3" rx="1.5" fill="#4A2A1E"/></svg>'
		};
		var sub = { jar: 'Wrap label 6×2″ · 8–16 oz jars', pouch: '3.5×4.5″ · stand-up pouches, bags', box: '4×2.5″ · bakery and gift boxes', lid: '2.5″ lid or 1.75″ seal' };
		$( '[data-fl-containers]' ).innerHTML = Object.keys( opts.containers ).map( function ( k ) {
			return '<button type="button" class="yp-fl__card" role="radio" aria-checked="' + ( k === state.container ) + '" data-fl-container="' + k + '">' + icons[ k ] + '<b>' + esc( opts.containers[ k ].name ) + '</b><span>' + sub[ k ] + '</span><span class="yp-fl__from" data-fl-from></span></button>';
		} ).join( '' );
	}

	var SET_TEXT = {
		'wrap': [ 'Wrap label', 'Everything on one 6×2″ wrap' ],
		'wrap-lid': [ 'Wrap + lid sticker', 'Adds a 2.5″ lid with batch and dates' ],
		'all': [ 'One label', 'Everything on one 3.5×4.5″ label' ],
		'front-back': [ 'Front + back', 'Name on the front, details on the back' ],
		'box': [ 'Box label', 'Everything on one 4×2.5″ label' ],
		'box-seal': [ 'Box label + date seal', 'Adds a 1.75″ seal for dates' ],
		'lid': [ 'Lid sticker', '2.5″ round, for regular-mouth lids' ],
		'seal': [ 'Date seal', '1.75″ round, for boxes and bags' ]
	};

	function drawSets() {
		var sets = Object.keys( container().sets );
		if ( sets.indexOf( state.set ) < 0 ) { state.set = sets[ sets.length > 1 && 'lid' !== state.container ? 1 : 0 ]; }
		$( '[data-fl-sets]' ).innerHTML = sets.map( function ( k ) {
			var t = SET_TEXT[ k ] || [ k, '' ];
			return '<button type="button" class="yp-fl__option" role="radio" aria-checked="' + ( k === state.set ) + '" data-fl-set="' + k + '"><i aria-hidden="true"></i><span><b>' + esc( t[ 0 ] ) + '</b><small>' + esc( t[ 1 ] ) + '</small></span></button>';
		} ).join( '' );
	}

	function drawStyles() {
		var sample = { brand: 'Hilltop', product: 'Jam', tagline: '', count: '', net: '', logoImg: null };
		$( '[data-fl-styles]' ).innerHTML = Object.keys( opts.styles ).map( function ( k ) {
			return '<button type="button" class="yp-fl__style" role="radio" aria-checked="' + ( k === state.style ) + '" data-fl-style="' + k + '"><canvas data-fl-style-thumb="' + k + '" aria-hidden="true"></canvas><span>' + esc( opts.styles[ k ] ) + '</span></button>';
		} ).join( '' );
		Object.keys( opts.styles ).forEach( function ( k ) {
			var c = $( '[data-fl-style-thumb="' + k + '"]' );
			var dpr = window.devicePixelRatio || 1;
			var th = THEMES[ k ];
			c.width = 96 * dpr; c.height = 64 * dpr;
			c.style.width = '100%';
			var ctx = c.getContext( '2d' );
			ctx.scale( c.width / 160, c.height / 100 );
			ctx.fillStyle = th.bg;
			ctx.fillRect( 0, 0, 160, 100 );
			if ( th.edge ) { ctx.fillStyle = th.edge; ctx.fillRect( 0, 0, 160, 100 ); ctx.fillStyle = th.bg; roundRect( ctx, 6, 6, 148, 88, 8 ); ctx.fill(); }
			brandBlock( ctx, sample, th, 10, 6, 140, 92, false );
		} );
	}

	function drawMaterials() {
		var mats = opts.materials.filter( function ( m ) { return m.in_stock; } );
		$( '[data-fl-materials]' ).innerHTML = mats.map( function ( m ) {
			return '<button type="button" class="yp-fl__chip" role="radio" aria-checked="' + ( m.id === state.material ) + '" data-fl-material="' + m.id + '">' + esc( m.name ) + ( m.adjust > 0 ? ' <small>+' + money( m.adjust ) + '</small>' : '' ) + '</button>';
		} ).join( '' );
	}

	function drawIngredients() {
		var list = $( '[data-fl-ingr-list]' );
		list.innerHTML = state.ingredients.map( function ( row, i ) {
			return '<li class="yp-fl__ingr" data-fl-ingr="' + i + '">' +
				'<span class="yp-fl__ingr-num">' + ( i + 1 ) + '</span>' +
				'<div class="yp-fl__ingr-main"><input type="text" value="' + esc( row.name ) + '" maxlength="' + opts.max.ingredient + '" aria-label="Ingredient ' + ( i + 1 ) + '" data-fl-ingr-name>' +
				( row.open || row.sub ? '<input type="text" class="yp-fl__ingr-sub" value="' + esc( row.sub ) + '" maxlength="' + opts.max.sub + '" placeholder="What’s in it, e.g. sugar, cocoa butter, soy lecithin" aria-label="What’s in ' + esc( row.name || 'this ingredient' ) + '" data-fl-ingr-sub>' : '<button type="button" class="yp-fl__link" data-fl-ingr-open>+ add what’s in it</button>' ) + '</div>' +
				'<span class="yp-fl__ingr-move"><button type="button" data-fl-ingr-up aria-label="Move up"' + ( i ? '' : ' disabled' ) + '>↑</button><button type="button" data-fl-ingr-down aria-label="Move down"' + ( i < state.ingredients.length - 1 ? '' : ' disabled' ) + '>↓</button></span>' +
				'<button type="button" class="yp-fl__ingr-x" data-fl-ingr-remove aria-label="Remove ' + esc( row.name ) + '">✕</button></li>';
		} ).join( '' );
		list.hidden = ! state.ingredients.length;
		updateIngredientsPreview();
	}

	function updateIngredientsPreview() {
		var txt = ingredientsText( state.ingredients );
		$( '[data-fl-ingr-preview]' ).innerHTML = txt ? '<b>INGREDIENTS:</b> ' + esc( txt ) : '<span class="yp-fl__muted">Your ingredient list shows here as it will print.</span>';
		drawSpotted();
	}

	function addIngredients( raw ) {
		// A pasted list: split on commas and new lines, but not on commas inside brackets.
		var parts = [], depth = 0, cur = '';
		Array.from( raw ).forEach( function ( ch ) {
			if ( '(' === ch || '[' === ch ) { depth++; }
			if ( ')' === ch || ']' === ch ) { depth = Math.max( 0, depth - 1 ); }
			if ( ( ',' === ch || '\n' === ch || ';' === ch ) && ! depth ) { parts.push( cur ); cur = ''; return; }
			cur += ch;
		} );
		parts.push( cur );
		parts.map( function ( p ) { return p.replace( /^\s*ingredients\s*:\s*/i, '' ).replace( /\.\s*$/, '' ).trim(); } ).filter( Boolean ).forEach( function ( p ) {
			var m = p.match( /^(.*?)\s*[([]\s*(.*)\s*[)\]]$/ );
			state.ingredients.push( m ? { name: m[ 1 ].trim(), sub: m[ 2 ].trim(), open: true } : { name: p, sub: '' } );
		} );
		state.ingredients = state.ingredients.slice( 0, 60 );
		drawIngredients();
		drawAll();
	}

	function drawAllergens() {
		$( '[data-fl-allergens]' ).innerHTML = Object.keys( opts.allergens ).map( function ( k ) {
			return '<button type="button" class="yp-fl__allergen" aria-pressed="' + ( !! state.allergens[ k ] ) + '" data-fl-allergen="' + k + '">' + esc( opts.allergens[ k ] ) + '</button>';
		} ).join( '' );
		[ 'tree_nuts', 'fish', 'shellfish' ].forEach( function ( k ) {
			var row = $( '[data-fl-detail="' + k + '"]' );
			row.hidden = ! state.allergens[ k ];
		} );
		var c = containsText( state.allergens, state.details );
		$( '[data-fl-contains-preview]' ).innerHTML = c ? '<b>' + esc( c ) + '</b>' : '<span class="yp-fl__muted">No allergens ticked, so no “Contains” line will print.</span>';
	}

	function drawSpotted() {
		var found = spotted();
		var missing = Object.keys( found ).filter( function ( k ) { return ! state.allergens[ k ] && ! dismissed[ k ]; } );
		var box = $( '[data-fl-spotted]' );
		if ( ! state.ingredients.length ) { box.hidden = true; return; }
		box.hidden = false;
		if ( ! missing.length ) {
			var any = Object.keys( state.allergens ).some( function ( k ) { return state.allergens[ k ]; } );
			box.className = 'yp-fl__spot is-ok';
			box.innerHTML = any || Object.keys( found ).length
				? '<b>Allergens checked against your ingredients.</b> Still tick anything else your product has.'
				: '<b>We didn’t spot any of the 9 major allergens in your ingredients.</b> We look for words like butter (milk), flour (wheat) or almonds (tree nuts), so please still check: tick any your product has.';
			return;
		}
		box.className = 'yp-fl__spot';
		box.innerHTML = '<b>These ingredients usually mean an allergen:</b><ul>' + missing.map( function ( k ) {
			return '<li>' + esc( found[ k ].join( ', ' ) ) + ' → <strong>' + esc( opts.allergens[ k ] ) + '</strong> <button type="button" class="yp-fl__link" data-fl-spot-add="' + k + '">Add</button> <button type="button" class="yp-fl__link is-muted" data-fl-spot-skip="' + k + '">Not in mine</button></li>';
		} ).join( '' ) + '</ul>';
	}

	function syncInfoFields() {
		var info = needsInfo();
		$$( '[data-fl-info-only]' ).forEach( function ( el ) { el.hidden = ! info; } );
		$$( '[data-fl-req-info]' ).forEach( function ( el ) { el.hidden = ! info; } );
		$$( '[data-fl-no-info]' ).forEach( function ( el ) { el.hidden = info; } );
		var pieces = setPieces();
		$( '[data-fl-nutrition]' ).hidden = pieces.indexOf( 'back' ) < 0;
		$( '[data-fl-nutrition-off]' ).hidden = pieces.indexOf( 'back' ) >= 0 || ! info;
		var onExtra = pieces.some( function ( k ) { return 'lid' === k || 'seal' === k; } ) && 'lid' !== state.container;
		$( '[data-fl-dates-where]' ).textContent = onExtra ? 'Dates print on the ' + ( pieces.indexOf( 'lid' ) >= 0 ? 'lid sticker' : 'date seal' ) + '.' : ( 'lid' === state.container ? 'Dates print on the sticker.' : 'Dates print with the details on your label.' );
		$( '[data-fl-confirm-wrap]' ).hidden = ! info;
	}

	function setContainer( k ) {
		state.container = k;
		$$( '[data-fl-container]' ).forEach( function ( b ) { b.setAttribute( 'aria-checked', b.getAttribute( 'data-fl-container' ) === k ? 'true' : 'false' ); } );
		drawSets();
		syncInfoFields();
		drawAll();
	}

	function setSet( k ) {
		state.set = k;
		$$( '[data-fl-set]' ).forEach( function ( b ) { b.setAttribute( 'aria-checked', b.getAttribute( 'data-fl-set' ) === k ? 'true' : 'false' ); } );
		syncInfoFields();
		drawAll();
	}

	function note( html, isError ) {
		var el = $( '[data-fl-note]' );
		el.innerHTML = html;
		el.classList.toggle( 'is-error', !! isError );
		el.hidden = ! html;
	}

	var TEXT_INPUTS = {
		brand: '#yp-fl-brand', product: '#yp-fl-product', tagline: '#yp-fl-tagline', count: '#yp-fl-count',
		netAmount: '#yp-fl-net', shared: '#yp-fl-shared', business: '#yp-fl-business', address: '#yp-fl-address',
		website: '#yp-fl-website', statement: '#yp-fl-statement', storage: '#yp-fl-storage',
		batch: '#yp-fl-batch', made: '#yp-fl-made', bestBy: '#yp-fl-best'
	};

	function uploadImage( input, idKey, imgKey, label ) {
		var file = input.files && input.files[ 0 ];
		var status = input.parentNode.querySelector( '[data-fl-upload-status]' );
		state[ idKey ] = 0;
		state[ imgKey ] = null;
		if ( ! file ) { status.textContent = ''; drawAll(); return; }
		if ( ! /^image\/(png|jpe?g|webp)$/i.test( file.type ) ) { status.textContent = 'Please use a PNG, JPG or WebP image.'; input.value = ''; return; }
		var url = URL.createObjectURL( file );
		var img = new Image();
		img.onload = function () { state[ imgKey ] = img; drawAll(); };
		img.src = url;
		status.textContent = 'Uploading…';
		postUpload( file, file.name ).then( function ( id ) {
			state[ idKey ] = id;
			status.textContent = label + ' added.';
		} ).catch( function ( err ) {
			status.textContent = ( err && err.message ) || 'Upload failed. Please try again.';
			input.value = '';
			state[ imgKey ] = null;
			drawAll();
		} );
	}

	/* Home kitchen statement: suggest the wording for the maker's state (food-labels-states.js). */
	var STATES = window.yeffoprintFoodLabelStates || {};
	var stateTouched = false;

	function drawStatePicker() {
		var sel = $( '[data-fl-state]' );
		if ( ! sel ) { return; }
		Object.keys( STATES ).sort( function ( a, b ) { return STATES[ a ].name.localeCompare( STATES[ b ].name ); } ).forEach( function ( k ) {
			var o = document.createElement( 'option' );
			o.value = k;
			o.textContent = STATES[ k ].name;
			sel.appendChild( o );
		} );
	}

	/** "Springfield, OR 97477" → "OR". */
	function stateFromAddress( addr ) {
		var m = String( addr || '' ).toUpperCase().match( /\b([A-Z]{2})\.?,?\s+\d{5}(?:-\d{4})?\s*$/ );
		return m && STATES[ m[ 1 ] ] ? m[ 1 ] : '';
	}

	function setStateFromAddress() {
		var sel = $( '[data-fl-state]' );
		if ( ! sel || stateTouched ) { return; }
		var k = stateFromAddress( $( '#yp-fl-address' ).value );
		if ( k && sel.value !== k ) { sel.value = k; drawStateSuggest(); }
	}

	function drawStateSuggest() {
		var sel = $( '[data-fl-state]' );
		var box = $( '[data-fl-state-suggest]' );
		if ( ! sel || ! box ) { return; }
		var st = STATES[ sel.value ];
		if ( ! st ) { box.hidden = true; box.innerHTML = ''; return; }
		var check = '<p class="yp-fl__suggest-check">Rules change and can depend on your county or what you make, so please double-check with your state or local health department before you print.</p>';
		var html;
		if ( st.text ) {
			var same = state.statement.trim() === st.text;
			html = '<p class="yp-fl__suggest-h">Suggested for ' + esc( st.name ) + '</p>' +
				'<blockquote>' + esc( st.text ) + '</blockquote>' +
				( st.note ? '<p class="yp-fl__suggest-note">' + esc( st.note ) + '</p>' : '' ) +
				( same ? '<p class="yp-fl__suggest-used">✓ Using this wording</p>' : '<button type="button" class="yp-fl-btn yp-fl-btn--outline" data-fl-use-statement>Use this wording</button>' );
		} else {
			html = '<p class="yp-fl__suggest-h">' + esc( st.name ) + ' doesn’t require a set statement</p>' +
				'<p class="yp-fl__suggest-note">As far as we know, ' + esc( st.name ) + ' doesn’t ask for a set home kitchen sentence on the label, so you can leave this blank.' + ( st.note ? ' ' + esc( st.note ) : '' ) + '</p>';
		}
		box.innerHTML = html + check;
		box.hidden = false;
	}

	function bind() {
		var onText = function () {
			Object.keys( TEXT_INPUTS ).forEach( function ( k ) { state[ k ] = $( TEXT_INPUTS[ k ] ).value; } );
			state.netUnit = $( '#yp-fl-unit' ).value;
			var net = netText( state.netAmount, state.netUnit );
			$( '[data-fl-net-preview]' ).innerHTML = net ? 'Prints as <b>' + esc( net ) + '</b>. We add the metric for you.' : 'Weight for solids, fluid ounces for liquids. We add the metric for you.';
			drawAll();
		};
		Object.keys( TEXT_INPUTS ).forEach( function ( k ) { $( TEXT_INPUTS[ k ] ).addEventListener( 'input', onText ); } );
		$( '#yp-fl-unit' ).addEventListener( 'change', onText );
		$( '#yp-fl-best-blank' ).addEventListener( 'change', function () { state.bestByBlank = this.checked; $( '#yp-fl-best' ).disabled = this.checked; drawAll(); } );
		$( '#yp-fl-qr' ).addEventListener( 'change', function () { state.qr = this.checked; drawAll(); } );
		$( '#yp-fl-proof' ).addEventListener( 'change', function () { state.proof = this.checked; } );
		$( '#yp-fl-confirm' ).addEventListener( 'change', function () { state.confirm = this.checked; } );
		$( '#yp-fl-logo' ).addEventListener( 'change', function () { uploadImage( this, 'logoId', 'logoImg', 'Logo' ); } );
		$( '#yp-fl-nutrition-file' ).addEventListener( 'change', function () { uploadImage( this, 'nutritionId', 'nutritionImg', 'Nutrition Facts panel' ); } );

		root.addEventListener( 'click', function ( e ) {
			var t = e.target.closest( 'button' );
			if ( ! t || ! root.contains( t ) ) { return; }
			var v;
			if ( ( v = t.getAttribute( 'data-fl-container' ) ) ) { setContainer( v ); return; }
			if ( ( v = t.getAttribute( 'data-fl-set' ) ) ) { setSet( v ); return; }
			if ( ( v = t.getAttribute( 'data-fl-statement-sticker' ) ) ) {
				state.statementSticker = 'on' === v;
				statementNote = '';
				drawAll(); return;
			}
			if ( ( v = t.getAttribute( 'data-fl-goto-set' ) ) ) { setSet( v ); $( '[data-fl-sets]' ).scrollIntoView( { block: 'center', behavior: 'smooth' } ); return; }
			if ( ( v = t.getAttribute( 'data-fl-style' ) ) ) {
				state.style = v;
				$$( '[data-fl-style]' ).forEach( function ( b ) { b.setAttribute( 'aria-checked', b === t ? 'true' : 'false' ); } );
				drawAll(); return;
			}
			if ( ( v = t.getAttribute( 'data-fl-material' ) ) ) {
				state.material = parseInt( v, 10 );
				$$( '[data-fl-material]' ).forEach( function ( b ) { b.setAttribute( 'aria-checked', b === t ? 'true' : 'false' ); } );
				drawAll(); return;
			}
			if ( ( v = t.getAttribute( 'data-fl-qty' ) ) ) {
				state.quantity = parseInt( v, 10 );
				$( '#yp-fl-qty' ).value = state.quantity;
				$$( '[data-fl-qty]' ).forEach( function ( b ) { b.setAttribute( 'aria-pressed', b === t ? 'true' : 'false' ); } );
				updatePrice(); return;
			}
			if ( ( v = t.getAttribute( 'data-fl-allergen' ) ) ) {
				state.allergens[ v ] = ! state.allergens[ v ];
				if ( 'tree_nuts' === v && state.allergens[ v ] && ! state.details.tree_nuts ) {
					state.details.tree_nuts = nutsIn();
					$( '#yp-fl-detail-tree_nuts' ).value = state.details.tree_nuts;
				}
				drawAllergens(); drawSpotted(); drawAll(); return;
			}
			if ( ( v = t.getAttribute( 'data-fl-spot-add' ) ) ) {
				state.allergens[ v ] = true;
				if ( 'tree_nuts' === v && ! state.details.tree_nuts ) {
					state.details.tree_nuts = nutsIn();
					$( '#yp-fl-detail-tree_nuts' ).value = state.details.tree_nuts;
				}
				drawAllergens(); drawSpotted(); drawAll(); return;
			}
			if ( ( v = t.getAttribute( 'data-fl-spot-skip' ) ) ) { dismissed[ v ] = true; drawSpotted(); return; }
			if ( ( v = t.getAttribute( 'data-fl-view' ) ) ) { state.view = v; drawAll(); return; }
			var li = t.closest( '[data-fl-ingr]' );
			if ( li ) {
				var i = parseInt( li.getAttribute( 'data-fl-ingr' ), 10 );
				if ( t.hasAttribute( 'data-fl-ingr-remove' ) ) { state.ingredients.splice( i, 1 ); }
				if ( t.hasAttribute( 'data-fl-ingr-open' ) ) { state.ingredients[ i ].open = true; }
				if ( t.hasAttribute( 'data-fl-ingr-up' ) && i > 0 ) { state.ingredients.splice( i - 1, 0, state.ingredients.splice( i, 1 )[ 0 ] ); }
				if ( t.hasAttribute( 'data-fl-ingr-down' ) && i < state.ingredients.length - 1 ) { state.ingredients.splice( i + 1, 0, state.ingredients.splice( i, 1 )[ 0 ] ); }
				drawIngredients();
				if ( t.hasAttribute( 'data-fl-ingr-open' ) ) { var sub = $( '[data-fl-ingr="' + i + '"] [data-fl-ingr-sub]' ); if ( sub ) { sub.focus(); } }
				drawAll();
			}
		} );

		$( '[data-fl-ingr-list]' ).addEventListener( 'input', function ( e ) {
			var li = e.target.closest( '[data-fl-ingr]' );
			if ( ! li ) { return; }
			var row = state.ingredients[ parseInt( li.getAttribute( 'data-fl-ingr' ), 10 ) ];
			if ( e.target.hasAttribute( 'data-fl-ingr-name' ) ) { row.name = e.target.value; }
			if ( e.target.hasAttribute( 'data-fl-ingr-sub' ) ) { row.sub = e.target.value; }
			updateIngredientsPreview();
			drawAll();
		} );

		var addInput = $( '#yp-fl-ingr-add' );
		var addNow = function () {
			if ( ! addInput.value.trim() ) { return; }
			addIngredients( addInput.value );
			addInput.value = '';
			addInput.focus();
		};
		$( '[data-fl-ingr-add]' ).addEventListener( 'click', addNow );
		addInput.addEventListener( 'keydown', function ( e ) { if ( 'Enter' === e.key ) { e.preventDefault(); addNow(); } } );
		addInput.addEventListener( 'paste', function ( e ) {
			var text = ( e.clipboardData || window.clipboardData ).getData( 'text' );
			if ( /[,\n;]/.test( text ) ) { e.preventDefault(); addIngredients( text ); }
		} );

		[ 'tree_nuts', 'fish', 'shellfish' ].forEach( function ( k ) {
			$( '#yp-fl-detail-' + k ).addEventListener( 'input', function () { state.details[ k ] = this.value; drawAllergens(); drawAll(); } );
		} );

		$( '#yp-fl-qty' ).addEventListener( 'input', function () {
			state.quantity = Math.max( 0, parseInt( this.value, 10 ) || 0 );
			$$( '[data-fl-qty]' ).forEach( function ( b ) { b.setAttribute( 'aria-pressed', parseInt( b.getAttribute( 'data-fl-qty' ), 10 ) === state.quantity ? 'true' : 'false' ); } );
			updatePrice();
		} );

		$( '[data-fl-use-account]' ).addEventListener( 'click', function () {
			if ( ! opts.maker ) { return; }
			if ( opts.maker.business ) { $( '#yp-fl-business' ).value = opts.maker.business; }
			if ( opts.maker.address ) { $( '#yp-fl-address' ).value = opts.maker.address; }
			setStateFromAddress();
			onText();
		} );

		$( '[data-fl-form]' ).addEventListener( 'submit', function ( e ) { e.preventDefault(); submit(); } );
		var stateSel = $( '[data-fl-state]' );
		if ( stateSel ) {
			stateSel.addEventListener( 'change', function () { stateTouched = true; drawStateSuggest(); } );
			$( '#yp-fl-address' ).addEventListener( 'input', setStateFromAddress );
			$( '#yp-fl-statement' ).addEventListener( 'input', drawStateSuggest );
			$( '[data-fl-state-suggest]' ).addEventListener( 'click', function ( e ) {
				if ( ! e.target.closest( '[data-fl-use-statement]' ) ) { return; }
				var st = STATES[ stateSel.value ];
				if ( ! st || ! st.text ) { return; }
				var input = $( '#yp-fl-statement' );
				input.value = st.text;
				input.dispatchEvent( new Event( 'input', { bubbles: true } ) );
			} );
		}
		window.addEventListener( 'resize', function () { clearTimeout( bind.t ); bind.t = setTimeout( drawAll, 150 ); } );
	}

	/* ---------------------------------------------------------------
	 * Add to cart
	 * ------------------------------------------------------------- */

	function fail( msg, focus ) {
		note( esc( msg ), true );
		if ( focus ) { var el = $( focus ); if ( el ) { el.focus(); } }
		return false;
	}

	function check() {
		var info = needsInfo();
		if ( ! state.product.trim() ) { return fail( 'Please add the product name.', '#yp-fl-product' ); }
		if ( info && ! netText( state.netAmount, state.netUnit ) ) { return fail( 'Please add the net weight or volume.', '#yp-fl-net' ); }
		if ( info && ! ingredientsText( state.ingredients ) ) { return fail( 'Please add your ingredients.', '#yp-fl-ingr-add' ); }
		if ( info && ( ! state.business.trim() || ! state.address.trim() ) ) { return fail( 'Please add your business name and address (city, state and ZIP at least).', state.business.trim() ? '#yp-fl-address' : '#yp-fl-business' ); }
		if ( state.qr && ! cleanUrl( state.website ) ) { return fail( 'Add your website to print it as a QR code, or untick the QR code box.', '#yp-fl-website' ); }
		if ( lastOverflow.length ) { return fail( 'There’s too much text for the ' + lastOverflow.join( ' and ' ).toLowerCase() + '. Shorten it, or pick a bigger label set.' ); }
		if ( ( $( '#yp-fl-logo' ).files.length && ! state.logoId ) || ( $( '#yp-fl-nutrition-file' ).files.length && ! state.nutritionId ) ) { return fail( 'Your image is still uploading. Try again in a moment.' ); }
		if ( ! state.material ) { return fail( 'Please pick a material.' ); }
		var min = ( opts.formula && opts.formula.min_qty ) || 10;
		if ( state.quantity < min ) { return fail( 'Label orders start at ' + min + ' labels.', '#yp-fl-qty' ); }
		if ( info && ! state.confirm ) { return fail( 'Please tick the box to say you checked your ingredients, allergens and address.', '#yp-fl-confirm' ); }
		return true;
	}

	function submit() {
		if ( state.busy || ! check() ) { return; }
		state.busy = true;
		var btn = $( '[data-fl-add]' );
		btn.disabled = true;
		btn.textContent = 'Adding…';
		note( '' );
		var f = values();
		var th = THEMES[ state.style ];
		var pieces = setPieces();
		var withStatement = state.statementSticker && !! f.statement && !! statementPiece( f.statement );
		f.statementOnSticker = withStatement;
		var statementIds = null;
		loadQr( currentQr() ).then( function ( img ) {
			if ( currentQr() && ! img ) { throw new Error( 'Couldn’t make your QR code. Please check the website and try again.' ); }
			f.qrImg = img;
			// Print file (600 dpi) and a smaller preview for each label, uploaded one label at a time.
			var ids = [];
			return pieces.reduce( function ( chain, k ) {
				return chain.then( function () {
					var print = document.createElement( 'canvas' );
					var preview = document.createElement( 'canvas' );
					render( print, k, f, th, PRINT_DPI );
					render( preview, k, f, th, 200 );
					return Promise.all( [ canvasBlob( print ), canvasBlob( preview ) ] ).then( function ( blobs ) {
						if ( ! blobs[ 0 ] ) { throw new Error( 'Your browser couldn’t create the label file.' ); }
						return Promise.all( [ postUpload( blobs[ 0 ], 'food-label-' + k + '-print.png' ), blobs[ 1 ] ? postUpload( blobs[ 1 ], 'food-label-' + k + '-preview.png' ) : 0 ] );
					} ).then( function ( r ) { ids.push( { piece: k, print_id: r[ 0 ], preview_id: r[ 1 ] || 0 } ); } );
				} );
			}, Promise.resolve() ).then( function () {
				if ( ! withStatement ) { return ids; }
				var print = document.createElement( 'canvas' );
				var preview = document.createElement( 'canvas' );
				render( print, 'statement', f, th, PRINT_DPI );
				render( preview, 'statement', f, th, 200 );
				return Promise.all( [ canvasBlob( print ), canvasBlob( preview ) ] ).then( function ( blobs ) {
					if ( ! blobs[ 0 ] ) { throw new Error( 'Your browser couldn’t create the label file.' ); }
					return Promise.all( [ postUpload( blobs[ 0 ], 'food-label-statement-print.png' ), blobs[ 1 ] ? postUpload( blobs[ 1 ], 'food-label-statement-preview.png' ) : 0 ] );
				} ).then( function ( r ) {
					statementIds = { w: opts.pieces.statement.w, h: opts.pieces.statement.h, print_id: r[ 0 ], preview_id: r[ 1 ] || 0 };
					return ids;
				} );
			} );
		} ).then( function ( ids ) {
			var allergens = Object.keys( state.allergens ).filter( function ( k ) { return state.allergens[ k ]; } );
			return fetch( cfg.restUrl + 'food-labels', {
				method: 'POST',
				credentials: 'same-origin',
				headers: { 'Content-Type': 'application/json', 'X-WP-Nonce': cfg.nonce },
				body: JSON.stringify( {
					container: state.container, set: state.set, style: state.style,
					brand: state.brand, product: state.product, tagline: state.tagline, count: state.count,
					net_amount: state.netAmount, net_unit: state.netUnit,
					ingredients: state.ingredients.map( function ( r ) { return { name: r.name, sub: r.sub }; } ),
					allergens: allergens, allergen_details: state.details,
					shared: state.shared, business: state.business, address: state.address, website: state.website,
					qr_url: currentQr(), statement: state.statement, storage: state.storage,
					batch: state.batch, made: state.made, best_by: state.bestByBlank ? '' : state.bestBy, best_by_blank: state.bestByBlank,
					logo_id: state.logoId, nutrition_id: pieces.indexOf( 'back' ) >= 0 ? state.nutritionId : 0,
					material_id: state.material, quantity: state.quantity, proof: state.proof, confirm: state.confirm,
					pieces: ids,
					statement_sticker: statementIds
				} )
			} ).then( function ( r ) { return r.json().then( function ( d ) { return { ok: r.ok, data: d }; } ); } );
		} ).then( function ( res ) {
			if ( ! res.ok ) { throw new Error( ( res.data && res.data.message ) || 'Couldn’t add your labels. Please try again.' ); }
			done();
			if ( ! document.getElementById( 'yp-cart-drawer' ) ) { window.location.href = res.data.checkout_url; return; }
			note( ( res.data.added > 1 ? 'Added your ' + res.data.added + ' labels to your cart.' : 'Added to your cart.' ) + ' Make another, or <a href="' + esc( res.data.checkout_url ) + '">go to checkout</a>.' );
			document.dispatchEvent( new CustomEvent( 'yp:cart-updated', { detail: { count: res.data.cart_count, drawerHtml: res.data.drawer_html } } ) );
		} ).catch( function ( err ) {
			done();
			note( esc( ( err && err.message ) || 'Couldn’t reach the server. Please try again.' ), true );
		} );

		function done() {
			state.busy = false;
			btn.disabled = false;
			btn.textContent = 'Add to cart';
		}
	}

	/* ---------------------------------------------------------------
	 * "What goes on a food label": a sample front and back, numbered
	 * ------------------------------------------------------------- */

	function drawGuide() {
		var box = $( '[data-fl-guide]' );
		if ( ! box ) { return; }
		var sample = {
			brand: 'Ridgeline', product: 'Maple Pecan Granola', tagline: 'Slow-baked clusters', count: '', net: netText( 12, 'oz' ),
			ingredients: 'Rolled oats, pecans, pure maple syrup, almonds, sunflower oil, brown sugar, pumpkin seeds, cinnamon, vanilla extract, sea salt.',
			contains: 'CONTAINS: TREE NUTS (PECANS, ALMONDS).', shared: 'Made in a kitchen that also handles peanuts, wheat and milk.',
			business: 'Ridgeline Provisions', address: 'Bend, OR 97703', website: '', statement: 'Made in a home kitchen.', storage: 'Store sealed in a cool, dry place.',
			batch: '', made: '', bestBy: '03/15/27', bestByBlank: false, datesOnExtra: false, logoImg: null, nutritionImg: null, qrImg: null
		};
		var th = THEMES.trailhead;
		var pins = { front: { product: 1, net: 2 }, back: { ingredients: 3, contains: 4, maker: 5, statement: 6, dates: 7 } };
		[ 'front', 'back' ].forEach( function ( k ) {
			var fig = box.querySelector( '[data-fl-guide-piece="' + k + '"]' );
			var c = fig.querySelector( 'canvas' );
			var w = fig.clientWidth || 200;
			var ppi = w / 3.5;
			var res = render( c, k, sample, th, ppi * ( window.devicePixelRatio || 1 ) );
			c.style.width = '100%';
			c.style.height = 'auto';
			fig.querySelectorAll( '.yp-fl__pin' ).forEach( function ( p ) { p.remove(); } );
			// Pins sit on the label's left edge beside the line they point at, nudged apart so none overlap.
			var h = c.clientHeight || w * 450 / 350;
			var gap = window.innerWidth < 760 ? 22 : 28;
			var last = -Infinity;
			Object.keys( pins[ k ] ).map( function ( m ) { return { m: m, at: res.marks[ m ] }; } )
				.filter( function ( x ) { return !! x.at; } )
				.sort( function ( a, b ) { return a.at[ 1 ] - b.at[ 1 ]; } )
				.forEach( function ( x ) {
					var y = Math.max( x.at[ 1 ] / 450 * h, last + gap );
					last = y;
					var pin = document.createElement( 'span' );
					pin.className = 'yp-fl__pin';
					pin.textContent = pins[ k ][ x.m ];
					pin.style.left = '0';
					pin.style.top = y + 'px';
					fig.appendChild( pin );
				} );
		} );
	}

	function fillPriceTable() {
		var m = opts.materials.filter( function ( x ) { return x.in_stock && ! ( x.adjust > 0 ); } )[ 0 ] || null;
		$$( '[data-fl-price]' ).forEach( function ( el ) {
			var p = opts.pieces[ el.getAttribute( 'data-fl-price' ) ];
			if ( p ) { el.textContent = money( unitPrice( p, 100, m ) ); }
		} );
	}

	/* ---------------------------------------------------------------
	 * Start
	 * ------------------------------------------------------------- */

	function build() {
		var params = new URLSearchParams( window.location.search );
		if ( opts.containers[ params.get( 'type' ) ] ) { state.container = params.get( 'type' ); }
		if ( THEMES[ params.get( 'style' ) ] ) { state.style = params.get( 'style' ); }
		var mats = opts.materials.filter( function ( m ) { return m.in_stock; } );
		var start = mats.filter( function ( m ) { return ! ( m.adjust > 0 ); } )[ 0 ] || mats[ 0 ];
		state.material = start ? start.id : 0;
		if ( opts.maker && ( opts.maker.business || opts.maker.address ) ) {
			$( '[data-fl-use-account]' ).hidden = false;
		}
		drawContainers();
		drawSets();
		drawStyles();
		drawMaterials();
		drawStatePicker();
		drawIngredients();
		drawAllergens();
		syncInfoFields();
		bind();
		$$( '[data-fl-qty]' ).forEach( function ( b ) { b.setAttribute( 'aria-pressed', parseInt( b.getAttribute( 'data-fl-qty' ), 10 ) === state.quantity ? 'true' : 'false' ); } );
		$( '#yp-fl-qty' ).value = state.quantity;
		$( '#yp-fl-qty' ).min = ( opts.formula && opts.formula.min_qty ) || 10;
		drawAll();
		drawGuide();
		fillPriceTable();
		var guideTimer = 0;
		window.addEventListener( 'resize', function () { clearTimeout( guideTimer ); guideTimer = setTimeout( function () { drawGuide(); drawAll(); }, 200 ); } );
	}

	function loadFonts() {
		if ( ! document.fonts || ! document.fonts.load ) { return Promise.resolve(); }
		return Promise.all( [
			'600 20px Fraunces', '700 20px Fraunces', 'italic 500 20px Fraunces', 'italic 600 20px Fraunces',
			'450 13px Geist', '500 13px Geist', '700 13px Geist', '800 13px Geist', '900 13px Geist'
		].map( function ( f ) { return document.fonts.load( f ); } ) ).catch( function () {} );
	}

	Promise.all( [
		fetch( cfg.restUrl + 'food-labels/options', { credentials: 'same-origin', headers: cfg.nonce ? { 'X-WP-Nonce': cfg.nonce } : {} } ).then( function ( r ) { return r.json(); } ),
		loadFonts()
	] ).then( function ( r ) {
		opts = r[ 0 ];
		var status = $( '[data-fl-status]' );
		if ( ! opts || ! opts.pieces ) { status.textContent = 'Food labels aren’t available right now.'; return; }
		if ( opts.paused ) { status.textContent = 'Label orders are paused for a few days. Please check back soon.'; return; }
		status.hidden = true;
		$( '[data-fl-layout]' ).hidden = false;
		build();
	} ).catch( function () {
		$( '[data-fl-status]' ).textContent = 'Couldn’t load the label builder. Please refresh the page.';
	} );
} )();
