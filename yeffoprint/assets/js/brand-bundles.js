/**
 * Brand Bundles (/brand-bundles/, YeffoPrint_Brand_Bundles): one design,
 * one brand and one list of compounds turned into matching vial labels,
 * Vial Box labels, cap stickers and thank-you stickers.
 *
 * The drawing is brand-set-art.js (YPBrandSet). Prices come from
 * brand-bundles/quote, so the page never has its own copy of a price
 * rule. ?template=ID starts on a template, ?set=s1 opens a saved set,
 * &lots=new opens it with LOT and EXP blank. A new set in progress is
 * kept in this browser (DRAFT_KEY).
 */
( function () {
	'use strict';

	var cfg = window.yeffoprintBrandBundles;
	var root = document.getElementById( 'yp-brand-bundles' );
	if ( ! cfg || ! root || ! window.YPBrandSet || document.body.classList.contains( 'yp-decals-soon' ) ) {
		return;
	}

	var DRAFT_KEY = 'ypBrandBundle';
	var PRINT_DPI = 600;
	var SHOWN = 3; // Compounds drawn on the stage.
	var PIECES = [
		{ key: 'vial', name: 'Vial labels', one: 'label' },
		{ key: 'box', name: 'Vial Box labels', one: 'label' },
		{ key: 'cap', name: 'Cap stickers', one: 'sticker' },
		{ key: 'thanks', name: 'Thank-you stickers', one: 'sticker' }
	];
	var SAMPLE = { compound: 'BPC-157', strength: '10 mg', batch: 'A-0412', exp: '12/2027' };

	var $ = function ( sel ) { return root.querySelector( sel ); };
	var dialog = document.querySelector( '[data-bb-all]' );
	var form = $( '[data-bb-form]' );
	var art = window.YPBrandSet.create( cfg );
	var opts = null;
	var schema = null;
	var confirmBox = null;
	var quote = null;
	var quoteTimer = 0;
	var quoteRun = 0;
	var drawTimer = 0;
	var loadRun = 0;
	var busy = false;

	var state = {
		templateId: 0,
		sizeId: 0,
		materialId: 0,
		brandId: '',
		brandName: '',
		qr: '',
		ruo: false,
		kits: 50,
		pieces: [ 'vial', 'box', 'cap', 'thanks' ],
		labels: [],
		look: 0,
		tab: 'templates',
		setId: '',
		setName: ''
	};

	function esc( s ) {
		return String( s == null ? '' : s ).replace( /[&<>"']/g, function ( c ) {
			return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ c ];
		} );
	}
	function money( n ) { return '$' + Number( n ).toFixed( 2 ).replace( /\B(?=(\d{3})+(?!\d)\.)/g, ',' ); }
	function plural( n, word ) { return Number( n ).toLocaleString( 'en-US' ) + ' ' + word + ( 1 === n ? '' : 's' ); }
	function blankLabel() { return { compound: '', strength: '', batch: ( brand() && brand().lot_prefix ) || '', exp: '' }; }
	function isBlank( l ) { return ! l.compound.trim() && ! l.strength.trim(); }
	function filled() { return state.labels.filter( function ( l ) { return ! isBlank( l ); } ); }
	function has( piece ) { return -1 !== state.pieces.indexOf( piece ); }
	function allDesigns() { return opts.my_designs.concat( opts.templates ); }
	function isOwn( id ) { return opts.my_designs.some( function ( t ) { return t.id === id; } ); }
	function brand() {
		return ( opts && opts.brands.filter( function ( b ) { return b.id === state.brandId; } )[ 0 ] ) || null;
	}
	function brandName() { return brand() ? brand().name : state.brandName.trim(); }
	function milliliters( s ) {
		var m = /(\d+(?:\.\d+)?)\s*m\s*l\b/i.exec( s.name + ' ' + s.fit_note );
		return m ? parseFloat( m[ 1 ] ) : 0;
	}
	/** Smallest vial first. */
	function vialSizes() {
		return schema.sizes.filter( function ( s ) {
			return 'box' !== s.layout && 'wrap' !== s.layout && s.print_width_mm > 0 && milliliters( s );
		} ).sort( function ( a, b ) { return milliliters( a ) - milliliters( b ); } );
	}
	function size() { return art.sizeOf( schema, 'vial', state.sizeId ); }
	function boxSize() { return schema.svg_box ? art.sizeOf( schema, 'box' ) : null; }
	function largeCap() {
		return !! size() && milliliters( size() ) >= 10;
	}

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

	function lookFor( s, own ) {
		return art.look( s, brand(), { own: own, qr: cleanUrl( state.qr ), ruo: state.ruo, name: brandName() } );
	}

	function request( path, method, body ) {
		var headers = { 'Content-Type': 'application/json' };
		if ( cfg.nonce ) { headers[ 'X-WP-Nonce' ] = cfg.nonce; }
		return fetch( cfg.restUrl + path, {
			method: method || 'GET',
			credentials: 'same-origin',
			headers: headers,
			body: body ? JSON.stringify( body ) : undefined
		} ).then( function ( r ) {
			return r.json().then( function ( j ) {
				if ( ! r.ok ) { throw new Error( j.message || 'Something went wrong. Please try again.' ); }
				return j;
			} );
		} );
	}

	/* ---------- Draft ---------- */

	function setData() {
		return {
			template_id: state.templateId,
			size_id: state.sizeId,
			material_id: state.materialId,
			brand_id: state.brandId,
			brand_name: state.brandName.trim(),
			qr_url: cleanUrl( state.qr ),
			ruo: state.ruo,
			kits: state.kits,
			pieces: state.pieces,
			labels: filled()
		};
	}

	function restore( d ) {
		state.templateId = Number( d.template_id ) || 0;
		state.sizeId = Number( d.size_id ) || 0;
		state.materialId = Number( d.material_id ) || 0;
		state.brandId = d.brand_id || '';
		state.brandName = d.brand_name || '';
		state.qr = d.qr_url || '';
		state.ruo = !! d.ruo;
		state.kits = Number( d.kits ) || 50;
		state.pieces = Array.isArray( d.pieces ) ? d.pieces.slice() : state.pieces;
		state.labels = ( Array.isArray( d.labels ) ? d.labels : [] ).map( function ( l ) {
			return { compound: l.compound || '', strength: l.strength || '', batch: l.batch || '', exp: l.exp || '' };
		} );
	}

	function saveDraft() {
		if ( state.setId ) { return; }
		try { window.localStorage.setItem( DRAFT_KEY, JSON.stringify( setData() ) ); } catch ( e ) {}
	}

	/* ---------- Step 1: design and brand ---------- */

	function tileHtml( t ) {
		return '<button type="button" class="yp-bb__tpl' + ( t.id === state.templateId ? ' is-on' : '' ) + '" data-bb-template="' + t.id + '" aria-pressed="' + ( t.id === state.templateId ) + '">' +
			'<span class="yp-bb__tplart is-loading" data-bb-tile="' + t.id + '"></span>' + esc( t.title ) + '</button>';
	}

	/** Loads a few drawings at a time, so a long list of tiles doesn't flood the server. */
	var waiting = [];
	var loading = 0;
	function nextTile() {
		while ( loading < 4 && waiting.length ) {
			loading++;
			drawTile( waiting.shift() ).then( function () {
				loading--;
				nextTile();
			} );
		}
	}

	/** A template as its whole vial label, drawn live with this brand and first compound like the rest of the page. */
	function drawTile( el ) {
		if ( ! el.isConnected ) { return Promise.resolve(); }
		var id = Number( el.getAttribute( 'data-bb-tile' ) );
		return art.schema( id, state.sizeId ).then( function ( s ) {
			var sized = art.sizeOf( s, 'vial', state.sizeId ) || s.sizes.filter( function ( x ) { return 'box' !== x.layout && x.print_width_mm > 0; } )[ 0 ];
			var label = document.createElement( 'span' );
			el.innerHTML = '';
			el.appendChild( label );
			if ( ! sized || ! art.mount( label, s, 'vial', sized.id, art.values( s, lookFor( s, isOwn( id ) ), shownLabels()[ 0 ] ), true ) ) {
				throw new Error( 'drawing' );
			}
			// Some drawings are a little narrower than the label; the tile takes the drawing's shape, so no blank strips show beside it.
			var view = label.querySelector( 'svg' ).viewBox.baseVal;
			if ( view && view.width && view.height ) {
				label.style.aspectRatio = view.width + ' / ' + view.height;
				label.classList.toggle( 'is-narrow', view.width / view.height < 45 / 21 );
			}
		} ).catch( function () {
			var t = allDesigns().filter( function ( x ) { return x.id === id; } )[ 0 ];
			el.innerHTML = t && t.image ? '<img src="' + esc( t.image ) + '" alt="">' : '';
		} ).then( function () { el.classList.remove( 'is-loading' ); } );
	}

	/** Draws the tiles in `box`, each once it's near the screen. `scroller` = the dialog they scroll in. */
	function drawTiles( box, scroller ) {
		if ( box.ypWatch ) { box.ypWatch.disconnect(); }
		var tiles = box.querySelectorAll( '[data-bb-tile]' );
		var start = function ( el ) {
			if ( -1 === waiting.indexOf( el ) ) { waiting.push( el ); }
			nextTile();
		};
		if ( ! window.IntersectionObserver ) {
			tiles.forEach( start );
			return;
		}
		box.ypWatch = new IntersectionObserver( function ( entries, watch ) {
			entries.forEach( function ( x ) {
				if ( x.isIntersecting ) {
					watch.unobserve( x.target );
					start( x.target );
				}
			} );
		}, { root: scroller || null, rootMargin: '250px' } );
		tiles.forEach( function ( el ) { box.ypWatch.observe( el ); } );
	}

	function seeAll() {
		var grid = dialog.querySelector( '[data-bb-all-grid]' );
		var b = brand();
		grid.innerHTML = opts.templates.map( tileHtml ).join( '' );
		var note = dialog.querySelector( '[data-bb-all-note]' );
		if ( note ) { note.textContent = b ? 'Shown in ' + b.name + '\u2019s colors' : ''; } // Missing on a page cached before it was added.
		dialog.showModal();
		dialog.scrollTop = 0;
		drawTiles( grid, dialog );
	}

	function renderTemplates() {
		$( '[data-bb-tabs]' ).hidden = ! opts.my_designs.length;
		root.querySelectorAll( '[data-bb-tab]' ).forEach( function ( b ) {
			b.setAttribute( 'aria-pressed', b.getAttribute( 'data-bb-tab' ) === state.tab ? 'true' : 'false' );
		} );
		var mine = 'mine' === state.tab;
		var list = mine ? opts.my_designs : opts.templates;
		var picks = mine ? list : list.slice( 0, 3 );
		if ( ! mine && ! picks.some( function ( t ) { return t.id === state.templateId; } ) ) {
			// The picked template always shows, first.
			var on = list.filter( function ( t ) { return t.id === state.templateId; } );
			picks = on.concat( picks ).slice( 0, 3 );
		}
		$( '[data-bb-templates]' ).innerHTML = picks.map( tileHtml ).join( '' ) +
			( ! mine && list.length > 3 ? '<button type="button" class="yp-bb__tpl yp-bb__tpl--all" data-bb-see-all>See all ' + list.length + ' templates</button>' : '' );
	}

	function renderBrand() {
		var el = $( '[data-bb-brand]' );
		var b = brand();
		var html;
		if ( opts.brands.length ) {
			html = '<div class="yp-bb__brand"><label class="yp-bb__field">Brand <select data-bb-brand-pick>' +
				opts.brands.map( function ( x ) { return '<option value="' + esc( x.id ) + '"' + ( x.id === state.brandId ? ' selected' : '' ) + '>' + esc( x.name ) + '</option>'; } ).join( '' ) +
				'<option value="none"' + ( b ? '' : ' selected' ) + '>Template\u2019s own colors</option></select></label>' +
				( b ? '<div class="yp-bb__brandlook">' + ( b.logo_url ? '<img src="' + esc( b.logo_url ) + '" alt="' + esc( b.name ) + ' logo" style="background:' + esc( b.bg || '#F7F6F3' ) + '">' : '' ) +
					[ b.bg, b.text, b.accent ].filter( Boolean ).map( function ( c ) { return '<i style="background:' + esc( c ) + '"></i>'; } ).join( '' ) +
					'<a href="' + esc( opts.studio_url ) + '">Edit</a></div>' : '' ) + '</div>' +
				( isOwn( state.templateId ) ? '<p class="yp-bb__mu">Your own design keeps its artwork. The brand is used on the stickers.</p>' : ( b ? '<p class="yp-bb__mu">Logo and colors from your Brand Studio.</p>' : '' ) );
		} else if ( opts.signed_in ) {
			html = '<p class="yp-bb__tip"><a href="' + esc( opts.studio_url ) + '">Set up your brand</a> and every piece comes out in your colors with your logo.</p>';
		} else {
			html = '<p class="yp-bb__tip"><a href="' + esc( opts.login_url ) + '">Sign in</a> to use your own logo and colors and to save this set. What you\u2019ve typed stays here.</p>';
		}
		el.innerHTML = html;

		$( '[data-bb-material]' ).innerHTML = schema.materials.map( function ( m ) {
			var out = false === m.in_stock;
			return '<option value="' + m.id + '"' + ( m.id === state.materialId ? ' selected' : '' ) + ( out ? ' disabled' : '' ) + '>' + esc( m.name ) + ( out ? ' (out of stock)' : m.price_adjustment > 0 ? ' (+' + money( m.price_adjustment ) + ' a label)' : '' ) + '</option>';
		} ).join( '' );
		$( '[data-bb-ruo-row]' ).hidden = ! schema.field_schema.some( function ( f ) { return 'research_use_only' === f.id; } );
		$( '[data-bb-ruo]' ).checked = state.ruo;
	}

	/* ---------- Step 2: compounds ---------- */

	function maxLength( key ) {
		var id = art.fieldIds( schema )[ key ];
		var f = schema.field_schema.filter( function ( x ) { return x.id === id; } )[ 0 ];
		return ( f && f.max_chars ) || 40;
	}

	function renderRows() {
		var el = $( '[data-bb-rows]' );
		if ( ! state.labels.length ) { state.labels = [ blankLabel() ]; }
		var names = { compound: 'Compound', strength: 'Strength', batch: 'LOT', exp: 'EXP' };
		el.innerHTML = state.labels.map( function ( l, i ) {
			return '<div class="yp-bb__row" data-bb-row="' + i + '"><div class="yp-bb__cells">' + Object.keys( names ).map( function ( k ) {
				return '<label><span>' + names[ k ] + '</span><input type="text" data-bb-cell="' + k + '" maxlength="' + maxLength( k ) + '" value="' + esc( l[ k ] ) + '" placeholder="' + esc( SAMPLE[ k ] ) + '" aria-label="' + names[ k ] + ', compound ' + ( i + 1 ) + '" autocomplete="off"></label>';
			} ).join( '' ) + '<button type="button" class="yp-bb__rm" data-bb-remove-row aria-label="Remove compound ' + ( i + 1 ) + '"' + ( state.labels.length < 2 ? ' disabled' : '' ) + '>&times;</button></div><div data-bb-checks></div></div>';
		} ).join( '' );
		if ( window.YPLabelProofing ) {
			el.querySelectorAll( '[data-bb-row]' ).forEach( function ( row ) {
				var anchor = row.querySelector( '[data-bb-checks]' );
				window.YPLabelProofing.attachSpellCheck( row.querySelector( '[data-bb-cell="compound"]' ), { anchor: anchor } );
				window.YPLabelProofing.attachUnitCheck( row.querySelector( '[data-bb-cell="strength"]' ), { anchor: anchor } );
			} );
		}
		$( '[data-bb-add-row]' ).disabled = state.labels.length >= opts.max_rows;
		$( '[data-bb-kits]' ).value = state.kits;
	}

	function pasteList() {
		var ids = art.fieldIds( schema );
		window.YPPasteList.open( {
			fields: schema.field_schema.filter( function ( f ) { return -1 !== [ ids.compound, ids.strength, ids.batch, ids.exp ].indexOf( f.id ); } ),
			defaultQuantity: state.kits,
			existingCount: filled().length,
			check: window.YPLabelProofing && window.YPLabelProofing.check,
			onApply: function ( rows, mode ) {
				var added = rows.map( function ( r ) {
					return { compound: r.values[ ids.compound ] || '', strength: r.values[ ids.strength ] || '', batch: r.values[ ids.batch ] || '', exp: r.values[ ids.exp ] || '' };
				} );
				var all = 'add' === mode ? filled().concat( added ) : added;
				state.labels = all.slice( 0, opts.max_rows );
				state.look = 0;
				renderRows();
				changed();
				message( all.length > opts.max_rows ? 'A set holds up to ' + opts.max_rows + ' compounds, so the last ' + ( all.length - opts.max_rows ) + ' were left out.' : '' );
			}
		} );
	}

	/* ---------- Step 3: pieces and prices ---------- */

	function renderPieces() {
		var sizes = vialSizes();
		$( '[data-bb-deal]' ).textContent = opts.percent > 0 ? 'Take ' + opts.min_pieces + ' or more and the set is ' + opts.percent + '% off.' : '';
		$( '[data-bb-pieces]' ).innerHTML = PIECES.filter( function ( p ) { return 'box' !== p.key || boxSize(); } ).map( function ( p ) {
			var extra = '';
			if ( 'vial' === p.key && sizes.length > 1 ) {
				extra = '<div class="yp-bb__seg yp-bb__seg--s" role="group" aria-label="Vial size">' + sizes.map( function ( s ) {
					return '<button type="button" data-bb-size="' + s.id + '" aria-pressed="' + ( s.id === state.sizeId ) + '">' + esc( s.name ) + '</button>';
				} ).join( '' ) + '</div>';
			}
			if ( 'thanks' === p.key ) {
				extra = '<div class="yp-bb__thanks" data-bb-thanks' + ( has( 'thanks' ) ? '' : ' hidden' ) + '>' +
					( brand() ? '' : '<label>Your brand name <input type="text" maxlength="60" data-bb-name value="' + esc( state.brandName ) + '"></label>' ) +
					'<label>QR code link (optional) <input type="url" inputmode="url" maxlength="300" placeholder="https://yourbrand.com" data-bb-qr value="' + esc( state.qr ) + '"></label>' +
					'<small>Also goes on labels that have a spot for a QR code.</small></div>';
			}
			return '<div class="yp-bb__piece" data-bb-piece="' + p.key + '"><input type="checkbox" id="yp-bb-p-' + p.key + '"' + ( has( p.key ) ? ' checked' : '' ) + '>' +
				'<label class="yp-bb__thumb" for="yp-bb-p-' + p.key + '" data-bb-art="' + p.key + '" aria-hidden="true"></label>' +
				'<div class="yp-bb__pbody"><label for="yp-bb-p-' + p.key + '"><b>' + p.name + '</b><small data-bb-qty></small></label>' + extra + '</div>' +
				'<div class="yp-bb__price"><b data-bb-price></b><small data-bb-each></small></div></div>';
		} ).join( '' );
	}

	function renderPrices() {
		var rows = Math.max( 1, filled().length );
		PIECES.forEach( function ( p ) {
			var el = $( '[data-bb-piece="' + p.key + '"]' );
			var price = quote && quote.pieces[ p.key ];
			if ( ! el ) { return; }
			el.classList.toggle( 'is-off', ! has( p.key ) );
			var note = '';
			if ( price ) {
				var wanted = 'thanks' === p.key ? state.kits : rows * state.kits;
				note = plural( price.qty, p.one );
				if ( 'cap' === p.key ) { note += ', ' + ( largeCap() ? '0.75' : '0.5' ) + '\u2033'; }
				if ( 'thanks' === p.key ) { note += ', 2\u2033, one per kit'; }
				if ( price.qty > wanted ) { note += ' (' + opts.min_qty + ( 'cap' === p.key ? ' of each' : '' ) + ' minimum)'; }
			}
			el.querySelector( '[data-bb-qty]' ).textContent = note;
			el.querySelector( '[data-bb-price]' ).textContent = price ? ( has( p.key ) ? '' : '+' ) + money( price.total ) : '';
			el.querySelector( '[data-bb-each]' ).textContent = price ? money( price.each ) + ' each' : '';
		} );

		var count = quote ? state.pieces.filter( function ( k ) { return quote.pieces[ k ]; } ).length : 0;
		var of = root.querySelectorAll( '[data-bb-piece]' ).length;
		$( '[data-bb-count]' ).textContent = count + ' of ' + of + ' pieces';
		var sum = $( '[data-bb-sum]' );
		$( '[data-bb-bar-total]' ).textContent = quote ? money( quote.total ) : '\u2014';
		$( '[data-bb-bar-note]' ).textContent = quote && quote.discount > 0 ? 'You save ' + money( quote.discount ) : '';
		if ( ! quote || ! count ) {
			sum.innerHTML = '<p class="yp-bb__mu">' + ( quote ? 'Pick at least one piece.' : 'Working out your price\u2026' ) + '</p>';
			return;
		}
		var missing = opts.min_pieces - count;
		sum.innerHTML = '<div><span>' + plural( count, 'piece' ) + '</span><span>' + money( quote.subtotal ) + '</span></div>' +
			( quote.discount > 0 ? '<div class="is-good"><span>Set discount, ' + opts.percent + '%</span><span>-' + money( quote.discount ) + '</span></div>'
				: ( opts.percent > 0 && missing > 0 && of >= opts.min_pieces ? '<div class="yp-bb__mu"><span>Add ' + plural( missing, 'more piece' ) + ' for ' + opts.percent + '% off</span></div>' : '' ) ) +
			( null === quote.ship_more ? '' : ( quote.ship_more > 0 ? '<div class="yp-bb__mu"><span>Add ' + money( quote.ship_more ) + ' more for free US shipping</span></div>' : '<div class="is-good"><span>US shipping</span><span>Free</span></div>' ) ) +
			'<div class="yp-bb__total"><span>Total</span><span>' + money( quote.total ) + '</span></div>' +
			'<div class="yp-bb__mu"><span>' + money( quote.total / state.kits ) + ' per finished kit</span></div>';
	}

	function askPrice() {
		clearTimeout( quoteTimer );
		quoteTimer = setTimeout( function () {
			var run = ++quoteRun;
			request( 'brand-bundles/quote', 'POST', {
				template_id: state.templateId,
				size_id: state.sizeId,
				material_id: state.materialId,
				rows: Math.max( 1, filled().length ),
				kits: state.kits,
				pieces: state.pieces
			} ).then( function ( q ) {
				if ( run !== quoteRun ) { return; }
				quote = q;
				renderPrices();
			} ).catch( function ( e ) {
				if ( run === quoteRun ) { message( e.message ); }
			} );
		}, 250 );
	}

	/* ---------- Preview ---------- */

	/** The compounds to draw; an empty list shows a sample. */
	function shownLabels() {
		var list = filled();
		return list.length ? list : [ SAMPLE ];
	}

	/**
	 * One picture of a piece, `inches` wide at `scale` px per inch (or as
	 * wide as its box when scale is 0).
	 */
	function pieceEl( s, look, piece, label, scale ) {
		var el = document.createElement( 'div' );
		el.className = 'yp-bb__item yp-bb__item--' + piece;
		var dims;
		if ( 'cap' === piece || 'thanks' === piece ) {
			var canvas = document.createElement( 'canvas' );
			var inches = 'thanks' === piece ? 2 : ( largeCap() ? 0.75 : 0.5 );
			var dpi = Math.min( 600, Math.ceil( ( scale || 260 / inches ) * Math.min( 3, window.devicePixelRatio || 1 ) ) );
			el.appendChild( canvas );
			if ( 'cap' === piece ) {
				art.cap( canvas, look, label, largeCap(), dpi );
			} else {
				art.thanks( canvas, look, dpi ).catch( function () {} );
			}
			dims = inches;
		} else {
			var sz = art.sizeOf( s, piece, state.sizeId );
			if ( ! sz ) { return null; }
			el.ypMount = function () { return art.mount( el, s, piece, state.sizeId, art.values( s, look, label ), true ); };
			dims = sz.print_width_mm / 25.4;
		}
		if ( scale ) { el.style.width = ( dims * scale ).toFixed( 1 ) + 'px'; }
		el.setAttribute( 'role', 'img' );
		el.setAttribute( 'aria-label', PIECES.filter( function ( p ) { return p.key === piece; } )[ 0 ].name + ( 'thanks' === piece ? '' : ', ' + label.compound ) );
		return el;
	}

	/** Label text is measured to fit, so labels are drawn once they're on the page. */
	function put( parent, el ) {
		if ( ! el ) { return; }
		parent.appendChild( el );
		if ( el.ypMount ) { el.ypMount(); }
	}

	function drawStage( look, labels ) {
		var stage = $( '[data-bb-stage]' );
		var narrow = stage.clientWidth < 560;
		var shown = labels.slice( 0, SHOWN );
		var groups = [ 'box', 'thanks', 'cap', 'vial' ].filter( function ( k ) { return has( k ) && ( 'box' !== k || boxSize() ); } );
		var vial = size();
		var wide = vial ? vial.print_width_mm / 25.4 : 1.8;
		// The widest row is the labels: three across on a desktop, two on a phone.
		var across = narrow ? Math.min( 2, shown.length ) : Math.max( 2.6, shown.length );
		var scale = Math.min( narrow ? 86 : 104, ( stage.clientWidth - 32 ) / ( across * ( wide + 0.2 ) ) );
		stage.innerHTML = '';
		groups.forEach( function ( key ) {
			var group = document.createElement( 'div' );
			group.className = 'yp-bb__group yp-bb__group--' + key;
			stage.appendChild( group );
			( 'thanks' === key ? [ shown[ 0 ] ] : shown ).forEach( function ( label ) {
				put( group, pieceEl( schema, look, key, label, scale ) );
			} );
		} );
		if ( ! groups.length ) {
			stage.innerHTML = '<p class="yp-bb__mu">Pick a piece to see it here.</p>';
		}
		$( '[data-bb-more]' ).textContent = labels.length > SHOWN ? 'Showing ' + SHOWN + ' of your ' + labels.length + ' compounds. See the rest under Look closer.' : ( filled().length ? 'Every piece updates as you type.' : 'A sample for now. Type your compounds and every piece updates.' );
	}

	function drawClose( look, labels ) {
		state.look = Math.min( state.look, labels.length - 1 );
		var tabs = $( '[data-bb-look]' );
		tabs.innerHTML = labels.map( function ( l, i ) {
			return '<button type="button" data-bb-look-at="' + i + '" aria-pressed="' + ( i === state.look ) + '">' + esc( l.compound || 'Compound ' + ( i + 1 ) ) + '</button>';
		} ).join( '' );
		tabs.hidden = labels.length < 2;
		var zoom = $( '[data-bb-zoom]' );
		zoom.innerHTML = '';
		[ 'vial', 'box', 'cap', 'thanks' ].forEach( function ( key ) {
			if ( 'box' !== key || boxSize() ) { put( zoom, pieceEl( schema, look, key, labels[ state.look ], 0 ) ); }
		} );
	}

	function drawThumbs( look, labels ) {
		root.querySelectorAll( '[data-bb-art]' ).forEach( function ( el ) {
			el.innerHTML = '';
			put( el, pieceEl( schema, look, el.getAttribute( 'data-bb-art' ), labels[ 0 ], 0 ) );
		} );
	}

	/** Four more templates with this brand and first compound, loaded when they scroll into view. */
	var altsSeen = false;
	function drawAlts() {
		var card = $( '[data-bb-alts-card]' );
		var others = opts.templates.filter( function ( t ) { return t.id !== state.templateId; } ).slice( 0, 4 );
		card.hidden = ! others.length;
		if ( ! others.length || ! altsSeen ) { return; }
		var grid = $( '[data-bb-alts]' );
		var label = shownLabels()[ 0 ];
		Promise.all( others.map( function ( t ) { return art.schema( t.id ); } ) ).then( function ( list ) {
			grid.innerHTML = '';
			list.forEach( function ( s, i ) {
				var b = document.createElement( 'button' );
				b.type = 'button';
				b.className = 'yp-bb__alt';
				b.setAttribute( 'data-bb-template', others[ i ].id );
				b.innerHTML = '<span class="yp-bb__altart"></span><b>' + esc( others[ i ].title ) + '</b>';
				grid.appendChild( b );
				var box = b.firstChild;
				var look = lookFor( s, false );
				var sameSize = s.sizes.some( function ( x ) { return x.id === state.sizeId; } );
				put( box, sameSize ? pieceEl( s, look, 'vial', label, 0 ) : null );
				put( box, s.svg_box ? pieceEl( s, look, 'box', label, 0 ) : null );
			} );
		} ).catch( function () { card.hidden = true; } );
	}

	function draw() {
		if ( ! schema ) { return; }
		var look = lookFor( schema, isOwn( state.templateId ) );
		var labels = shownLabels();
		drawStage( look, labels );
		drawClose( look, labels );
		drawThumbs( look, labels );
		drawTiles( $( '[data-bb-templates]' ) );
		drawAlts();
	}

	/** Something changed: redraw, reprice, and the details need checking again. */
	function changed( soon ) {
		clearTimeout( drawTimer );
		drawTimer = setTimeout( draw, soon ? 180 : 0 );
		askPrice();
		saveDraft();
		if ( confirmBox ) { confirmBox.refresh(); }
	}

	function message( text, good ) {
		var el = $( '[data-bb-msg]' );
		el.hidden = ! text;
		el.textContent = text || '';
		el.classList.toggle( 'is-good', !! good );
	}

	/* ---------- Loading a design ---------- */

	function useTemplate( id ) {
		var run = ++loadRun;
		return art.schema( id ).then( function ( s ) {
			if ( run !== loadRun ) { return; }
			schema = s;
			state.templateId = id;
			state.tab = isOwn( id ) ? 'mine' : 'templates';
			var sizes = vialSizes();
			if ( ! sizes.some( function ( x ) { return x.id === state.sizeId; } ) ) {
				state.sizeId = sizes.length ? sizes[ 0 ].id : 0;
			}
			var open = s.materials.filter( function ( m ) { return false !== m.in_stock; } );
			if ( ! open.some( function ( m ) { return m.id === state.materialId; } ) ) {
				var usual = brand() ? open.filter( function ( m ) { return m.id === Number( brand().material_id ); } )[ 0 ] : null;
				state.materialId = ( usual || open[ 0 ] || { id: 0 } ).id;
			}
			if ( ! boxSize() ) {
				state.pieces = state.pieces.filter( function ( k ) { return 'box' !== k; } );
			}
			$( '[data-bb-status]' ).hidden = true;
			form.hidden = false;
			renderTemplates();
			renderBrand();
			renderRows();
			renderPieces();
			renderPrices();
			renderSave();
			changed();
		} );
	}

	/* ---------- Saved sets ---------- */

	function renderSave() {
		var el = $( '[data-bb-save]' );
		if ( ! opts.signed_in ) {
			el.innerHTML = '';
			return;
		}
		el.innerHTML = '<div class="yp-bb__save"><label>Set name <input type="text" maxlength="60" data-bb-set-name placeholder="Recovery kit" value="' + esc( state.setName ) + '"></label>' +
			'<button type="button" class="yp-bb__ghost" data-bb-save-set>' + ( state.setId ? 'Save changes' : 'Save set to Brand Studio' ) + '</button>' +
			( state.setId ? '<button type="button" class="yp-bb__link" data-bb-save-new>Save as a new set</button>' : '' ) +
			'<p class="yp-bb__mu" role="status" data-bb-save-msg></p></div>';
	}

	function saveSet( asNew ) {
		var say = function ( t, bad ) {
			var m = $( '[data-bb-save-msg]' );
			m.textContent = t;
			m.classList.toggle( 'is-bad', !! bad );
		};
		var id = asNew ? '' : state.setId;
		if ( ! state.setName.trim() ) {
			say( 'Give this set a name first.', true );
			$( '[data-bb-set-name]' ).focus();
			return;
		}
		say( 'Saving\u2026' );
		request( id ? 'brand-sets/' + id : 'brand-sets', 'POST', Object.assign( setData(), { name: state.setName.trim() } ) ).then( function ( d ) {
			state.setId = d.saved;
			try { window.localStorage.removeItem( DRAFT_KEY ); } catch ( e ) {}
			window.history.replaceState( null, '', '?set=' + d.saved );
			renderSave();
			say( 'Saved. Find it in Brand Studio under Sets.' );
		} ).catch( function ( e ) { say( e.message, true ); } );
	}

	/* ---------- Add to cart ---------- */

	function problem() {
		var rows = filled();
		if ( ! rows.length ) { return 'Add at least one compound.'; }
		for ( var i = 0; i < rows.length; i++ ) {
			if ( ! rows[ i ].compound.trim() ) { return 'Add the compound name for ' + rows[ i ].strength + '.'; }
			if ( ! rows[ i ].strength.trim() ) { return 'Add the strength for ' + rows[ i ].compound + '.'; }
			if ( window.YPLabelProofing && window.YPLabelProofing.strengthNeedsUnit( rows[ i ].strength ) ) { return rows[ i ].compound + ': ' + window.YPLabelProofing.STRENGTH_UNIT_MESSAGE; }
		}
		if ( ! ( state.kits >= 1 && state.kits <= opts.max_kits ) ) { return 'Choose how many kits, from 1 to ' + opts.max_kits.toLocaleString( 'en-US' ) + '.'; }
		if ( ! state.pieces.length ) { return 'Pick at least one piece.'; }
		if ( has( 'thanks' ) && ! brandName() ) { return 'Add your brand name for the thank-you sticker, or untick it.'; }
		if ( state.qr.trim() && ! cleanUrl( state.qr ) ) { return 'That QR code link doesn\u2019t look right. Use a full link like https://yourbrand.com.'; }
		return '';
	}

	function uploadThanks( look ) {
		var canvas = document.createElement( 'canvas' );
		return art.thanks( canvas, look, PRINT_DPI ).then( function () {
			return new Promise( function ( resolve ) { canvas.toBlob( resolve, 'image/png' ); } );
		} ).then( function ( blob ) {
			if ( ! blob ) { throw new Error( 'Your browser couldn\u2019t create the thank-you sticker file.' ); }
			var fd = new FormData();
			fd.append( 'files[]', blob, 'thank-you-sticker.png' );
			return fetch( cfg.restUrl + 'custom-orders/uploads', { method: 'POST', credentials: 'same-origin', headers: cfg.nonce ? { 'X-WP-Nonce': cfg.nonce } : {}, body: fd } );
		} ).then( function ( r ) {
			return r.json().then( function ( d ) {
				var file = d && d.files ? d.files[ 0 ] : null;
				if ( ! r.ok || ! file || ! file.success ) { throw new Error( ( file && file.message ) || ( d && d.message ) || 'Your thank-you sticker couldn\u2019t be uploaded. Please try again.' ); }
				return file.id;
			} );
		} );
	}

	function submit() {
		if ( busy ) { return; }
		if ( opts.paused ) {
			message( 'We aren\u2019t taking label and sticker orders right now. Please check back soon.' );
			return;
		}
		var bad = problem();
		message( bad );
		if ( bad ) {
			$( '[data-bb-msg]' ).scrollIntoView( { behavior: 'smooth', block: 'center' } );
			return;
		}
		if ( confirmBox && ! confirmBox.require() ) { return; }

		busy = true;
		var buttons = root.querySelectorAll( '[data-bb-submit]' );
		var label = function ( t ) { buttons.forEach( function ( b ) { b.disabled = busy; b.textContent = t; } ); };
		label( 'Adding your set\u2026' );
		var look = lookFor( schema, isOwn( state.templateId ) );
		Promise.resolve( has( 'thanks' ) ? uploadThanks( look ) : 0 ).then( function ( thanksId ) {
			return request( 'brand-bundles/add', 'POST', {
				template_id: state.templateId,
				size_id: state.sizeId,
				material_id: state.materialId,
				kits: state.kits,
				pieces: state.pieces,
				labels: filled().map( function ( l ) { return art.values( schema, look, l ); } ),
				brand_id: state.brandId,
				brand_name: brandName(),
				qr_url: cleanUrl( state.qr ),
				cap_color: look.cap,
				thanks_id: thanksId,
				set_id: state.setId,
				set_name: state.setName.trim()
			} );
		} ).then( function ( d ) {
			busy = false;
			label( 'Add set to cart' );
			confirmBox && confirmBox.reset();
			message( 'Your set is in the cart.', true );
			document.dispatchEvent( new CustomEvent( 'yp:cart-updated', { detail: { count: d.cart_count, drawerHtml: d.drawer_html } } ) );
			askPrice();
		} ).catch( function ( e ) {
			busy = false;
			label( 'Add set to cart' );
			message( e.message );
		} );
	}

	/* ---------- Events ---------- */

	form.addEventListener( 'submit', function ( e ) {
		e.preventDefault();
		submit();
	} );

	form.addEventListener( 'keydown', function ( e ) {
		// Enter in a text box moves on instead of ordering.
		if ( 'Enter' === e.key && 'INPUT' === e.target.tagName ) { e.preventDefault(); }
	} );

	form.addEventListener( 'input', function ( e ) {
		var t = e.target;
		if ( t.hasAttribute( 'data-bb-cell' ) ) {
			state.labels[ Number( t.closest( '[data-bb-row]' ).getAttribute( 'data-bb-row' ) ) ][ t.getAttribute( 'data-bb-cell' ) ] = t.value;
			changed( true );
		} else if ( t.hasAttribute( 'data-bb-kits' ) ) {
			var n = parseInt( t.value, 10 );
			if ( n >= 1 && n <= opts.max_kits ) {
				state.kits = n;
				changed( true );
			}
		} else if ( t.hasAttribute( 'data-bb-name' ) ) {
			state.brandName = t.value;
			changed( true );
		} else if ( t.hasAttribute( 'data-bb-set-name' ) ) {
			state.setName = t.value;
		}
	} );

	form.addEventListener( 'change', function ( e ) {
		var t = e.target;
		if ( t.hasAttribute( 'data-bb-kits' ) ) {
			t.value = state.kits; // An impossible number goes back to the last good one.
		} else if ( t.hasAttribute( 'data-bb-qr' ) ) {
			state.qr = t.value;
			message( t.value.trim() && ! cleanUrl( t.value ) ? problem() : '' );
			changed();
		} else if ( t.hasAttribute( 'data-bb-material' ) ) {
			state.materialId = Number( t.value );
			changed();
		} else if ( t.hasAttribute( 'data-bb-ruo' ) ) {
			state.ruo = t.checked;
			changed();
		} else if ( t.hasAttribute( 'data-bb-brand-pick' ) ) {
			useBrand( t.value );
			renderBrand();
			renderRows();
			renderPieces();
			renderPrices();
			changed();
		} else if ( 'checkbox' === t.type && t.closest( '[data-bb-piece]' ) ) {
			var key = t.closest( '[data-bb-piece]' ).getAttribute( 'data-bb-piece' );
			state.pieces = PIECES.map( function ( p ) { return p.key; } ).filter( function ( k ) { return k === key ? t.checked : has( k ); } );
			if ( 'thanks' === key ) { $( '[data-bb-thanks]' ).hidden = ! t.checked; }
			renderPrices();
			changed();
		}
	} );

	function pickTemplate( e ) {
		var b = e.target.closest( '[data-bb-template]' );
		if ( ! b ) { return false; }
		if ( dialog.open ) { dialog.close(); }
		useTemplate( Number( b.getAttribute( 'data-bb-template' ) ) ).catch( function ( err ) { message( err.message ); } );
		return true;
	}

	root.addEventListener( 'click', function ( e ) {
		var t = e.target.closest( 'button' );
		if ( ! t || pickTemplate( e ) ) { return; }
		if ( t.hasAttribute( 'data-bb-tab' ) ) {
			state.tab = t.getAttribute( 'data-bb-tab' );
			renderTemplates();
			drawTiles( $( '[data-bb-templates]' ) );
		} else if ( t.hasAttribute( 'data-bb-see-all' ) ) {
			seeAll();
		} else if ( t.hasAttribute( 'data-bb-add-row' ) ) {
			state.labels.push( blankLabel() );
			renderRows();
			var cells = root.querySelectorAll( '[data-bb-cell="compound"]' );
			cells[ cells.length - 1 ].focus();
		} else if ( t.hasAttribute( 'data-bb-remove-row' ) ) {
			state.labels.splice( Number( t.closest( '[data-bb-row]' ).getAttribute( 'data-bb-row' ) ), 1 );
			renderRows();
			changed();
		} else if ( t.hasAttribute( 'data-bb-paste' ) ) {
			pasteList();
		} else if ( t.hasAttribute( 'data-bb-size' ) ) {
			state.sizeId = Number( t.getAttribute( 'data-bb-size' ) );
			t.parentNode.querySelectorAll( '[data-bb-size]' ).forEach( function ( b ) { b.setAttribute( 'aria-pressed', b === t ? 'true' : 'false' ); } );
			changed();
		} else if ( t.hasAttribute( 'data-bb-look-at' ) ) {
			state.look = Number( t.getAttribute( 'data-bb-look-at' ) );
			drawClose( lookFor( schema, isOwn( state.templateId ) ), shownLabels() );
		} else if ( t.hasAttribute( 'data-bb-save-set' ) ) {
			saveSet( false );
		} else if ( t.hasAttribute( 'data-bb-save-new' ) ) {
			saveSet( true );
		}
	} );

	dialog.addEventListener( 'click', function ( e ) {
		if ( ! pickTemplate( e ) && ( e.target === dialog || e.target.closest( '[data-bb-all-close]' ) ) ) { dialog.close(); }
	} );

	/** Switches brand: its QR link and LOT prefix replace the last brand's, not what was typed. */
	function useBrand( id ) {
		var old = brand();
		state.brandId = id;
		var now = brand();
		if ( ! state.qr || ( old && state.qr === old.qr_url ) ) { state.qr = now ? now.qr_url : ''; }
		state.labels.forEach( function ( l ) {
			if ( ! l.batch || ( old && l.batch === old.lot_prefix ) ) { l.batch = now ? now.lot_prefix : ''; }
		} );
	}

	var lastWidth = 0;
	window.addEventListener( 'resize', function () {
		// Phones fire this when the address bar slides away; only a new width moves anything.
		if ( window.innerWidth !== lastWidth ) {
			lastWidth = window.innerWidth;
			clearTimeout( drawTimer );
			drawTimer = setTimeout( draw, 200 );
		}
	} );

	/* ---------- Start ---------- */

	request( 'brand-bundles/options' ).then( function ( o ) {
		opts = o;
		lastWidth = window.innerWidth;
		if ( ! allDesigns().length ) {
			throw new Error( 'No designs are ready for bundles yet. Please check back soon.' );
		}
		var url = new URLSearchParams( window.location.search );
		var saved = opts.sets.filter( function ( s ) { return s.id === url.get( 'set' ); } )[ 0 ];
		var known = function ( id ) { return allDesigns().some( function ( t ) { return t.id === id; } ); };
		var note = '';
		if ( saved ) {
			restore( saved );
			state.setId = saved.id;
			state.setName = saved.name;
			if ( 'new' === url.get( 'lots' ) ) {
				var prefix = ( brand() && brand().lot_prefix ) || '';
				state.labels.forEach( function ( l ) { l.batch = prefix; l.exp = ''; } );
				note = 'LOT and EXP are blank. Type the new ones, then add the set to your cart.';
			}
			if ( ! known( state.templateId ) ) { note = 'The design this set used isn\u2019t available anymore, so we picked another one.'; }
		} else {
			try { restore( JSON.parse( window.localStorage.getItem( DRAFT_KEY ) ) || {} ); } catch ( e ) {}
			if ( url.get( 'set' ) && opts.signed_in ) { note = 'That set could not be found.'; }
		}
		if ( ! brand() && 'none' !== state.brandId ) {
			var first = opts.brands.filter( function ( b ) { return b.default; } )[ 0 ] || opts.brands[ 0 ];
			useBrand( first ? first.id : '' );
		}
		var wanted = Number( url.get( 'template' ) );
		if ( ! saved && known( wanted ) ) { state.templateId = wanted; }
		if ( ! known( state.templateId ) ) { state.templateId = ( opts.templates[ 0 ] || opts.my_designs[ 0 ] ).id; }

		return useTemplate( state.templateId ).then( function () {
			message( note, true );
			if ( window.YPLabelProofing ) {
				confirmBox = window.YPLabelProofing.mountConfirm( $( '[data-bb-confirm]' ), {
					text: window.YPLabelProofing.TEMPLATE_TEXT,
					actionLabel: 'adding this set to your cart',
					buttons: root.querySelectorAll( '[data-bb-submit]' ),
					getRecap: function () {
						return filled().map( function ( l ) {
							return [ l.compound, l.strength, l.batch && 'LOT ' + l.batch, l.exp && 'EXP ' + l.exp ].filter( Boolean ).join( ' \u00b7 ' );
						} );
					}
				} );
			}
			// Fonts that arrive late change what fits, so draw once more when they're in.
			if ( document.fonts && document.fonts.ready ) { document.fonts.ready.then( draw ); }
			if ( window.IntersectionObserver ) {
				var watch = new IntersectionObserver( function ( entries ) {
					if ( entries.some( function ( x ) { return x.isIntersecting; } ) ) {
						watch.disconnect();
						altsSeen = true;
						drawAlts();
					}
				}, { rootMargin: '300px' } );
				watch.observe( $( '[data-bb-alts-card]' ) );
			}
		} );
	} ).catch( function ( e ) {
		var el = $( '[data-bb-status]' );
		el.hidden = false;
		el.textContent = e.message;
	} );
}() );
