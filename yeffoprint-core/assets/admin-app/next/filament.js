/**
 * Print floor › Filament (#/filament): every spool, how many grams it has
 * left, what the printers have loaded, what to reorder and which shop colors
 * show a longer wait. Data: rest/admin/class-admin-filament-controller.php,
 * which answers every action with the whole tracker again.
 *
 * The part after #/filament/ picks the screen: spool-12, add, add-CODE (a new
 * sticker), color-34, load-12, slot-P1S-1, tap-CODE (a sticker was tapped),
 * reorder, alerts (the settings), grams, stickers, printers.
 *
 * There is one list. A color is in the shop because it has a spool here, and
 * the Add a spool form makes the color itself when it's a new one.
 *
 * YP.filamentHtml( item, orderId ) is the block under a 3D print on the order
 * page, with its Printed button. YP.filamentKit is what the 3D prints screen
 * (print-3d.js) shares with this one: the tracker, its rows and its actions.
 */
( function () {
	'use strict';

	var YP = window.YPAdminApp;
	if ( ! YP || typeof yeffoprintAdminApp === 'undefined' || 'next' !== yeffoprintAdminApp.shell ) {
		return;
	}

	var esc = YP.escapeHtml;
	var escAttr = YP.escapeAttr;
	var base = yeffoprintAdminApp.restUrl + 'admin/filament';
	var data = null; // The last tracker the server sent.
	var tapping = null;

	function post( action, body ) {
		return YP.request( base + '/' + action, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify( body || {} )
		} ).then( function ( d ) {
			data = d;
			return d.result;
		} );
	}

	function g( grams ) {
		return null === grams ? 'Not weighed' : Math.round( grams ).toLocaleString() + ' g';
	}

	function plural( n, one, many ) {
		return Number( n ).toLocaleString() + ' ' + ( 1 === n ? one : many );
	}

	function when( iso ) {
		return iso ? new Date( iso ).toLocaleString( 'en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' } ) : '';
	}

	function day( iso ) {
		return iso ? new Date( iso ).toLocaleDateString( 'en-US', { month: 'short', day: 'numeric' } ) : '';
	}

	function slotName( key ) {
		return key.replace( '-', ' slot ' );
	}

	function filament( id ) {
		return data.filaments.filter( function ( f ) { return f.id === id; } )[ 0 ] || { id: id, name: 'Removed filament', brand: '', line: '', hex: '#888888', finish: 'solid', wait_days: 0, reorder_at: 0, on_order: { qty: 0 } };
	}

	function spool( id ) {
		return data.spools.filter( function ( s ) { return s.id === id; } )[ 0 ] || null;
	}

	function inSlot( slot ) {
		return data.spools.filter( function ( s ) { return s.slot === slot; } )[ 0 ] || null;
	}

	function where( s ) {
		return 'empty' === s.status ? 'Empty' : s.slot ? slotName( s.slot ) : s.place ? s.place + ( s.opened ? '' : ', sealed' ) : 'No place set';
	}

	/** Every slot key, printer by printer. */
	function slots() {
		var out = [];
		data.printers.forEach( function ( p ) {
			for ( var n = 1; n <= p.slots; n++ ) {
				out.push( p.name + '-' + n );
			}
		} );
		return out;
	}

	/** A spool seen from the side: the ring gets thinner as it runs out. */
	function disc( hex, share, size ) {
		var r = 8 + 13 * Math.sqrt( Math.max( 0, Math.min( 1, share ) ) );
		return '<svg class="ypn-fl-disc" width="' + size + '" height="' + size + '" viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="23" fill="rgba(255,255,255,.16)"/>' +
			( share > 0 ? '<circle cx="24" cy="24" r="' + r.toFixed( 1 ) + '" fill="' + escAttr( hex ) + '" stroke="rgba(255,255,255,.35)" stroke-width=".7"/>' : '' ) +
			'<circle cx="24" cy="24" r="7" fill="#12152a" stroke="rgba(255,255,255,.35)" stroke-width=".7"/></svg>';
	}

	function spoolDisc( s, size ) {
		return disc( filament( s.filament_id ).hex, null === s.grams ? 0.5 : s.grams / ( s.full || 1000 ), size );
	}

	function dot( hex ) {
		return '<span class="ypn-fl-dot" style="background:' + escAttr( hex ) + '"></span>';
	}

	/** What shoppers see of a color: its photo, or the dot. */
	function photo( f, size ) {
		return YP.filamentSwatch( f.hex, f.finish, size || 40, f.image_url, f.focus );
	}

	function title( f ) {
		return esc( f.name ) + ( f.brand ? ' <small class="ypn-muted">' + esc( f.brand ) + '</small>' : '' );
	}

	function act( name, label, attrs, cls ) {
		return '<button type="button" class="' + ( cls || 'ypn-btn' ) + '" data-fl="' + name + '"' + ( attrs || '' ) + '>' + label + '</button>';
	}

	function link( path, label, cls ) {
		return '<a class="' + ( cls || 'ypn-btn' ) + '" href="#/filament' + ( path ? '/' + path : '' ) + '">' + label + '</a>';
	}

	function back( label, path ) {
		return '<p class="ypn-fl-back">' + link( path || '', '← ' + ( label || 'All filament' ), 'ypn-more' ) + '</p>';
	}

	function options( list, picked ) {
		return list.map( function ( o ) {
			return '<option value="' + escAttr( String( o[ 0 ] ) ) + '"' + ( String( o[ 0 ] ) === String( picked ) ? ' selected' : '' ) + '>' + esc( o[ 1 ] ) + '</option>';
		} ).join( '' );
	}

	/** The colors that have a spool. One whose only spool was a mistake is kept, but shows nowhere. */
	function colors() {
		return data.filaments.filter( function ( f ) { return f.tracked; } );
	}

	function filamentOptions( picked ) {
		return options( colors().map( function ( f ) {
			return [ f.id, [ f.name, f.line ].filter( Boolean ).join( ', ' ) + ( f.brand ? ' (' + f.brand + ')' : '' ) ];
		} ), picked );
	}

	/** The color with this brand, type and name, however it's typed. */
	function sameColor( brand, line, name ) {
		function key( list ) {
			return list.map( function ( t ) { return t.toLowerCase().replace( /[^a-z0-9+]/g, '' ); } ).join( '|' );
		}
		var typed = key( [ brand, line, name ] );
		return data.filaments.filter( function ( f ) { return key( [ f.brand, f.line, f.name ] ) === typed; } )
			.sort( function ( a, b ) { return b.tracked - a.tracked; } )[ 0 ] || null;
	}

	function placeOptions( picked ) {
		var places = data.settings.places.slice();
		if ( picked && places.indexOf( picked ) === -1 ) {
			places.push( picked );
		}
		return options( [ [ '', 'No place set' ] ].concat( places.map( function ( p ) { return [ p, p ]; } ) ), picked );
	}

	function field( label, name, value, extra ) {
		return '<label class="ypn-fl-f"><span>' + label + '</span><input type="number" inputmode="decimal" min="0" step="any" name="' + name + '" value="' + escAttr( String( value ) ) + '"' + ( extra || '' ) + '></label>';
	}

	function select( label, name, inner ) {
		return '<label class="ypn-fl-f"><span>' + label + '</span><select name="' + name + '">' + inner + '</select></label>';
	}

	function waitPill( f ) {
		return f.wait_days ? '<span class="ypn-pill ypn-pill--yel">' + plural( f.wait_days, 'extra day', 'extra days' ) + '</span>' : '<span class="ypn-pill ypn-pill--grn">Normal</span>';
	}

	/** Longest first: what a spool page and the to-print list say an item uses. */
	function needsText( needs ) {
		return Object.keys( needs ).map( function ( id ) { return [ filament( +id ).name, needs[ id ] ]; } )
			.filter( function ( n ) { return n[ 1 ] > 0; } )
			.sort( function ( a, b ) { return b[ 1 ] - a[ 1 ]; } )
			.map( function ( n ) { return esc( n[ 0 ] ) + ' ' + g( n[ 1 ] ); } ).join( ' · ' );
	}

	/* ---------- Screens ---------- */

	var screens = {};
	var filter = 'all';
	var FILTERS = [ [ 'all', 'All' ], [ 'solid', 'Solid' ], [ 'matte', 'Matte' ], [ 'silk', 'Silk' ], [ 'specialty', 'Specialty' ], [ 'low', 'Low' ], [ 'empty', 'Empty' ] ];

	function printerRow( p ) {
		var state = p.busy ? 'Printing ' + ( p.job || 'something' ) + ( p.grams ? '<br>' + Math.round( p.grams * p.progress / 100 ) + ' of ' + g( p.grams ) + ' used' : '' )
			: p.seen ? 'Idle<br>Last heard from ' + when( p.seen ) : 'Not connected yet';
		var html = '';
		for ( var n = 1; n <= p.slots; n++ ) {
			var key = p.name + '-' + n;
			var s = inSlot( key );
			var asked = ( data.asks || [] ).some( function ( a ) { return a.slot === key; } );
			html += '<a class="ypn-fl-slot" href="#/filament/' + ( s ? 'spool-' + s.id : 'slot-' + key ) + '">' + ( s ? spoolDisc( s, 40 ) : disc( '#000', 0, 40 ) ) +
				'<span><small>Slot ' + n + '</small><b>' + ( asked ? 'Which spool?' : s ? esc( filament( s.filament_id ).name ) : 'Empty' ) + '</b><small>' + ( asked ? 'Loaded, not named' : s ? g( s.grams ) : 'Load a spool' ) + '</small></span></a>';
		}
		return '<div class="ypn-fl-printer"><div><h3>' + esc( p.name ) + '</h3><small>' + ( p.busy ? state.replace( p.job, esc( p.job ) ) : state ) + '</small></div><div class="ypn-fl-slots">' + html + '</div></div>';
	}

	function spoolsOf( f, status ) {
		return data.spools.filter( function ( s ) { return s.filament_id === f.id && ( ! status || s.status === status ); } );
	}

	function shown( f ) {
		return 'all' === filter || ( 'low' === filter ? f.low || f.wait_days > 0 : 'empty' === filter ? spoolsOf( f, 'empty' ).length > 0 : f.finish === filter );
	}

	function gramsOf( f ) {
		return f.unknown ? ( f.grams ? g( f.grams ) + ' + not weighed' : 'Not weighed' ) : f.grams > 0 ? g( f.grams ) : 'Out';
	}

	/** One color, with every spool of it underneath. */
	function colorCard( f ) {
		var list = spoolsOf( f, 'empty' === filter ? 'empty' : 'active' );
		return '<div class="ypn-card ypn-fl-colorcard"><a class="ypn-fl-spool" href="#/filament/color-' + f.id + '">' + photo( f, 56 ) + '<span><b>' + esc( f.name ) + '</b><small>' + esc( [ f.brand, f.line ].filter( Boolean ).join( ' ' ) ) + '</small></span></a>' +
			'<div class="ypn-fl-spool__g">' + gramsOf( f ) + ( ! f.for_sale ? ' <span class="ypn-pill">Not sold</span>' : f.wait_days ? ' <span class="ypn-pill ypn-pill--yel">Longer wait</span>' : f.low ? ' <span class="ypn-pill ypn-pill--red">Low</span>' : '' ) + '</div>' +
			list.map( function ( s ) {
				return '<a class="ypn-fl-line" href="#/filament/spool-' + s.id + '">' + spoolDisc( s, 26 ) + '<span>' + esc( where( s ) ) + '</span><b>' + g( s.grams ) + '</b></a>';
			} ).join( '' ) + '</div>';
	}

	function toPrintHtml() {
		if ( ! data.to_print.length ) {
			return '<p class="ypn-muted">No paid 3D prints waiting.</p>';
		}
		return data.to_print.map( function ( r ) {
			return '<div class="ypn-fl-row"><div><b>' + esc( r.title ) + ( r.qty > 1 ? ' × ' + r.qty : '' ) + '</b>' +
				'<small><a href="#/order/' + r.order_id + '">' + esc( r.number ) + '</a>' + ( r.size ? ' · ' + esc( r.size ) : '' ) + '</small>' +
				'<small>' + needsText( r.needs ) + '</small>' +
				( r.missing.length ? '<small class="ypn-fl-warn">No grams set for ' + esc( r.missing.join( ', ' ) ) + '. ' + link( 'grams', 'Set them', 'ypn-more' ) + '</small>' : '' ) +
				'</div>' + act( 'printed', 'Printed', ' data-order="' + r.order_id + '" data-item="' + r.item_id + '"' ) + '</div>';
		} ).join( '' );
	}

	function unknownHtml() {
		return data.unknown.map( function ( u ) {
			var from = u.source.split( '|' );
			var place = from[ 1 ] ? from[ 0 ].toUpperCase() + ( 'whole print' === from[ 1 ] ? '' : ' “' + from[ 1 ] + '”' ) : slotName( u.source );
			return '<form class="ypn-card ypn-fl-alert" data-fl-form="assign" data-id="' + u.id + '"><div><b>Which spool did this print use?</b><small>' + esc( u.note ) + ' · ' + ( u.grams ? g( -u.grams ) : 'grams not reported' ) + ' · ' + esc( place ) + ' · ' + when( u.at ) + '</small></div>' +
				'<select name="spool" aria-label="Spool">' + options( [ [ '', 'Pick a spool' ] ].concat( data.spools.filter( function ( s ) { return 'active' === s.status; } ).map( function ( s ) {
					return [ s.id, filament( s.filament_id ).name + ', ' + where( s ) + ', ' + g( s.grams ) ];
				} ) ), '' ) + '</select>' +
				( from[ 1 ] && 'whole print' !== from[ 1 ] ? '<label class="ypn-fl-check"><input type="checkbox" name="remember" checked> That slot is always this one</label>' : '' ) +
				'<span class="ypn-fl-acts"><button type="submit" class="ypn-btn ypn-btn--primary">Save</button>' + act( 'skip', 'Ignore', ' data-id="' + u.id + '"' ) + '</span></form>';
		} ).join( '' );
	}

	/** The AMS says something went in, but not which of our spools it is. */
	function asksHtml() {
		return ( data.asks || [] ).map( function ( a ) {
			var now = inSlot( a.slot );
			var rest = data.spools.filter( function ( s ) { return 'active' === s.status && a.likely.indexOf( s.id ) < 0 && ( ! now || s.id !== now.id ); } );
			function pick( id, label ) {
				return act( 'ask-load', label, ' data-id="' + id + '" data-slot="' + escAttr( a.slot ) + '"' );
			}
			return '<form class="ypn-card ypn-fl-alert ypn-fl-ask" data-fl-form="ask" data-slot="' + escAttr( a.slot ) + '"><div><b>Which spool is in ' + esc( slotName( a.slot ) ) + '?</b><small>The printer says ' + ( a.type ? esc( a.type ) : 'no type set' ) + ( a.color ? ', ' + esc( a.color ) : '' ) + ( a.hex ? ' ' + dot( a.hex ) : '' ) + '</small></div>' +
				'<div class="ypn-fl-acts">' + ( now ? pick( now.id, 'Still ' + esc( filament( now.filament_id ).name ) ) : '' ) + a.likely.filter( function ( id ) { return spool( id ) && ( ! now || id !== now.id ); } ).map( function ( id ) {
					var f = filament( spool( id ).filament_id );
					return pick( id, dot( f.hex ) + ' ' + esc( f.name ) + ' <small>' + esc( [ f.brand, null === spool( id ).grams ? '' : g( spool( id ).grams ) ].filter( Boolean ).join( ', ' ) ) + '</small>' );
				} ).join( '' ) + '</div>' +
				'<div class="ypn-fl-acts">' + ( rest.length ? '<select name="spool" aria-label="Another spool">' + options( [ [ '', 'Another spool' ] ].concat( rest.map( function ( s ) {
					return [ s.id, filament( s.filament_id ).name + ( filament( s.filament_id ).brand ? ' (' + filament( s.filament_id ).brand + ')' : '' ) + ', ' + where( s ) + ', ' + g( s.grams ) ];
				} ) ), '' ) + '</select><button type="submit" class="ypn-btn ypn-btn--primary">Load it</button>' : '' ) + link( 'add', 'It’s a new spool' ) + act( 'slot-skip', 'Ignore', ' data-slot="' + escAttr( a.slot ) + '"' ) + '</div></form>';
		} ).join( '' );
	}

	/** A printer has no scale: it can call a part-used spool full. */
	function fullAskHtml( id ) {
		var s = spool( id );
		if ( ! s || ( data.full_asks || [] ).indexOf( id ) < 0 ) {
			return '';
		}
		var tare = s.tare || 250; // It has Bambu's chip, and their empty spools weigh that.
		return '<form class="ypn-card ypn-fl-alert ypn-fl-ask" data-fl-form="weigh" data-id="' + id + '"><div><b>Is this ' + esc( filament( s.filament_id ).name ) + ' spool new?</b><small>' + esc( where( s ) ) + '. The printer calls it full, but it has no scale and can say that about a part-used spool too. If it’s not new, weigh it, spool and all. The ' + g( tare ) + ' for the empty spool is taken off for you.</small></div>' +
			'<div class="ypn-fl-acts"><input type="hidden" name="tare" value="' + tare + '">' + act( 'is-new', 'It’s new, ' + g( s.full ), ' data-id="' + id + '"' ) + '<input type="number" name="gross" min="0" step="any" inputmode="decimal" placeholder="Grams on the scale" aria-label="Grams on the scale, spool and all"><button type="submit" class="ypn-btn ypn-btn--primary">Save weight</button></div></form>';
	}

	function useRow( l, withSpool ) {
		var kinds = { print: 'Printer', order: 'Order', weighed: '', added: '', empty: '', unknown: 'Unknown spool', skipped: 'Ignored' };
		var sub = [ withSpool && l.filament_id ? filament( l.filament_id ).name : '', kinds[ l.kind ], when( l.at ) ].filter( Boolean ).join( ' · ' );
		return '<div class="ypn-fl-row"><div><b>' + esc( l.note ) + '</b><small>' + esc( sub ) + '</small></div><b class="ypn-fl-num">' + ( l.grams > 0 ? '+' : l.grams < 0 ? '−' : '' ) + g( Math.abs( l.grams ) ) + '</b></div>';
	}

	function needsOrder() {
		return data.filaments.filter( function ( f ) { return f.active && f.tracked && ( f.low || f.short > 0 ) && ! f.on_order.qty; } );
	}

	screens[ '' ] = function () {
		var active = data.spools.filter( function ( s ) { return 'active' === s.status; } );
		var total = active.reduce( function ( sum, s ) { return sum + ( s.grams || 0 ); }, 0 );
		var soon = needsOrder();
		var list = colors().filter( shown );
		var head = '<div class="ypn-fl-head"><p class="ypn-muted">' + ( total / 1000 ).toFixed( 2 ) + ' kg on ' + plural( active.length, 'spool', 'spools' ) + ', ' + plural( colors().length, 'color', 'colors' ) + '</p><div class="ypn-fl-acts">' +
			link( 'reorder', 'Reorder list' + ( soon.length ? ' (' + soon.length + ')' : '' ) ) + link( 'alerts', 'Settings' ) + link( 'grams', 'Grams per print' ) + link( 'stickers', 'Stickers' ) + link( 'printers', 'Printers' ) + link( 'add', 'Add a spool', 'ypn-btn ypn-btn--primary' ) + '</div></div>';
		if ( ! data.spools.length ) {
			return head + '<section class="ypn-card ypn-fl-start"><h3 class="ypn-card__title">Add your first spool</h3><p>The shop sells the colors you have a spool of. <b>Right now there are none, so 3D prints can’t be ordered.</b></p>' +
				'<p>Add a spool and its color goes in the shop by itself. A second spool of the same color joins the first.</p>' + link( 'add', 'Add a spool', 'ypn-btn ypn-btn--primary' ) + '</section>' +
				'<section class="ypn-card"><h3 class="ypn-card__title">To print</h3>' + toPrintHtml() + '</section>';
		}
		return head +
			shortHtml() + asksHtml() + ( data.full_asks || [] ).map( fullAskHtml ).join( '' ) + unknownHtml() +
			'<section class="ypn-card ypn-fl-printers">' + data.printers.map( printerRow ).join( '' ) + '</section>' +
			'<div class="ypn-fl-cols"><div><div class="ypn-fl-head"><h3 class="ypn-card__title">Your filament</h3><div class="ypn-fl-chips">' + FILTERS.map( function ( f ) {
				return act( 'filter', f[ 1 ], ' data-filter="' + f[ 0 ] + '" aria-pressed="' + ( filter === f[ 0 ] ) + '"', 'ypn-chip' + ( filter === f[ 0 ] ? ' is-on' : '' ) );
			} ).join( '' ) + '</div></div>' +
			( list.length ? '<div class="ypn-fl-grid">' + list.map( colorCard ).join( '' ) + '</div>' : '<p class="ypn-muted">Nothing here.</p>' ) + '</div>' +
			'<div class="ypn-fl-side"><section class="ypn-card"><h3 class="ypn-card__title">To print <a class="ypn-more" href="#/print-3d">Open 3D prints</a></h3>' + toPrintHtml() + '</section>' +
				'<section class="ypn-card"><h3 class="ypn-card__title">Order soon</h3>' + ( soon.length ? soon.map( function ( f ) {
					return '<div class="ypn-fl-row"><div><b>' + esc( f.name ) + '</b><small>' + ( f.grams > 0 ? g( f.grams ) + ' left' : 'Out' ) + ( f.short ? ', short for a paid order' : '' ) + '</small></div></div>';
				} ).join( '' ) : '<p class="ypn-muted">Nothing to order.</p>' ) + '</section>' +
				'<section class="ypn-card"><h3 class="ypn-card__title">Recent use</h3>' + data.log.slice( 0, 8 ).map( function ( l ) { return useRow( l, true ); } ).join( '' ) + '</section></div></div>';
	};

	var picked = 0; // The color to add another spool of.
	screens.add = function ( code ) {
		var last = data.spools[ data.spools.length - 1 ] || { filament_id: 0, full: 1000, tare: 200, price: 0, place: '' };
		var have = colors();
		return back() + ( code ? '<form class="ypn-card ypn-fl-form" data-fl-form="retag" data-code="' + escAttr( code ) + '"><h3 class="ypn-card__title">New sticker</h3><p class="ypn-muted">Is it on a spool you already added?</p>' +
				select( 'Spool', 'id', options( data.spools.filter( function ( s ) { return 'active' === s.status; } ).sort( function ( a, b ) { return a.tag ? 1 : b.tag ? -1 : 0; } ).map( function ( s ) {
					return [ s.id, filament( s.filament_id ).name + ', ' + where( s ) + ', ' + g( s.grams ) + ( s.tag ? ' (has a sticker)' : '' ) ];
				} ), '' ) ) + '<p class="ypn-fl-acts"><button type="submit" class="ypn-btn ypn-btn--primary">It’s on this one</button></p></form>' : '' ) +
			'<form class="ypn-card ypn-fl-form yp-form" data-fl-form="add"' + ( code ? ' data-code="' + escAttr( code ) + '"' : '' ) + '><h3 class="ypn-card__title">Add a spool</h3>' +
			( have.length ? select( 'Color', 'filament_id', '<option value="0">A new color</option>' + filamentOptions( picked ) ) : '' ) +
			'<fieldset data-new-color' + ( picked ? ' hidden disabled' : '' ) + '>' + YP.filamentFields.html() + known( 'yp-fc-brands', 'brand' ) + known( 'yp-fc-lines', 'line' ) + '</fieldset>' +
			'<h4>The spool</h4><div class="ypn-fl-two">' + field( 'Filament left on it (g)', 'grams', last.full ) + field( 'How many like this', 'count', 1, ' max="20"' + ( code ? ' disabled' : '' ) ) + '</div>' +
			select( 'Where it is', 'place', placeOptions( last.place ) + options( slots().map( function ( s ) { return [ '@' + s, slotName( s ) + ( inSlot( s ) ? ' (replaces ' + filament( inSlot( s ).filament_id ).name + ')' : '' ) ]; } ), '' ) ) +
			'<details><summary>Price and spool weight</summary><div class="ypn-fl-two">' + field( 'Price paid ($)', 'price', last.price || '' ) + field( 'Filament on a full spool (g)', 'full', last.full ) + '</div>' + field( 'Empty spool weighs (g)', 'tare', last.tare ) +
			'<p class="ypn-muted">The empty spool’s weight is only for weighing on a scale. Most are 150 to 250 g.</p></details>' +
			'<p class="ypn-fl-acts"><button type="submit" class="ypn-btn ypn-btn--primary">Add to my list and the shop</button></p></form>';
	};

	/** Brands and types used before, offered while typing. */
	function known( id, key ) {
		var list = data.filaments.map( function ( f ) { return f[ key ]; } ).filter( function ( v, i, all ) { return v && all.indexOf( v ) === i; } );
		return '<datalist id="' + id + '">' + list.map( function ( v ) { return '<option value="' + escAttr( v ) + '">'; } ).join( '' ) + '</datalist>';
	}

	/** One color: its spools, how the shop shows it, and its wait. */
	screens.color = function ( id ) {
		var f = filament( +id );
		var list = spoolsOf( f );
		if ( ! list.length ) {
			return back() + '<p>That color isn’t on the list any more.</p>';
		}
		return back() + '<section class="ypn-card ypn-fl-hero">' + photo( f, 84 ) + '<div><h3>' + esc( f.name ) + '</h3><p class="ypn-muted">' + esc( [ f.brand, f.line ].filter( Boolean ).join( ' ' ) ) + '</p><p class="ypn-fl-big">' + gramsOf( f ) + '</p>' +
				( f.held ? '<p class="ypn-muted">Paid orders need ' + g( f.held ) + ' of it.</p>' : '' ) + '</div></section>' +
			'<section class="ypn-card"><div class="ypn-fl-head"><h3 class="ypn-card__title">Spools</h3>' + act( 'another', 'Add another spool', ' data-id="' + f.id + '"', 'ypn-btn ypn-btn--primary' ) + '</div>' + list.map( function ( s ) {
				return '<a class="ypn-fl-line" href="#/filament/spool-' + s.id + '">' + spoolDisc( s, 32 ) + '<span>' + esc( where( s ) ) + '</span><b>' + ( 'empty' === s.status ? '' : g( s.grams ) ) + '</b></a>';
			} ).join( '' ) + '</section>' +
			'<section class="ypn-card"><div class="ypn-fl-head"><h3 class="ypn-card__title">In the shop</h3>' + act( 'edit-color', 'Edit photo and name', ' data-id="' + f.id + '"' ) + '</div>' +
				( f.for_sale ? '<div class="ypn-fl-row"><div><b>Wait</b><small>Automatic gives it ' + plural( data.settings.wait_days, 'extra day', 'extra days' ) + ' when less than ' + g( data.settings.cutoff ) + ' is free. It can still be ordered when it runs out.</small></div>' + waitPill( f ) +
					'<select data-fl-mode="' + f.id + '" aria-label="Wait">' + options( [ [ 'auto', 'Automatic' ], [ 'on', 'Always longer' ], [ 'off', 'Always normal' ] ], f.mode ) + '</select></div>' + ( f.extra_charge ? '<p class="ypn-muted">+$' + f.extra_charge.toFixed( 2 ) + ' per item</p>' : '' )
					: '<p class="ypn-muted">Switched off, so shoppers don’t see it. Edit it to sell it again.</p>' ) + '</section>';
	};

	screens.spool = function ( id, view ) {
		var s = spool( +id );
		if ( ! s ) {
			return back() + '<p>That spool isn’t on the list any more.</p>';
		}
		var f = filament( s.filament_id );
		YP.request( base + '/spool/' + s.id ).then( function ( r ) {
			var el = view.querySelector( '[data-fl-log]' );
			if ( el ) {
				el.innerHTML = r.log.map( function ( l ) { return useRow( l ); } ).join( '' ) || '<p class="ypn-muted">Nothing yet.</p>';
			}
		} ).catch( function () {} );
		var since = s.dried || s.opened;
		var gone = 'empty' === s.status;
		return back( f.name, 'color-' + f.id ) + fullAskHtml( s.id ) + '<section class="ypn-card ypn-fl-hero">' + spoolDisc( s, 84 ) + '<div><h3>' + title( f ) + '</h3><p class="ypn-fl-big">' + g( s.grams ) + '</p><p class="ypn-muted">' + esc( where( s ) ) +
				( s.opened ? ' · opened ' + day( s.opened ) : '' ) + ( s.dried ? ' · dried ' + day( s.dried ) : '' ) + ( s.price ? ' · $' + s.price.toFixed( 2 ) : '' ) + '</p>' +
				( f.held ? '<p class="ypn-muted">Paid orders need ' + g( f.held ) + ' of this color.</p>' : '' ) + '</div></section>' +
			( gone ? '' : '<section class="ypn-card"><h3 class="ypn-card__title">Move it</h3><p class="ypn-fl-acts">' + link( 'load-' + s.id, 'Load in a printer', 'ypn-btn ypn-btn--primary' ) +
				data.settings.places.map( function ( p ) { return act( 'place', esc( p ), ' data-id="' + s.id + '" data-place="' + escAttr( p ) + '" aria-pressed="' + ( ! s.slot && s.place === p ) + '"', 'ypn-chip' + ( ! s.slot && s.place === p ? ' is-on' : '' ) ); } ).join( '' ) + '</p></section>' ) +
			'<form class="ypn-card ypn-fl-form" data-fl-form="weigh" data-id="' + s.id + '"><h3 class="ypn-card__title">' + ( gone ? 'Not empty after all?' : 'Weigh it' ) + '</h3><div class="ypn-fl-two">' + field( 'On the scale, spool and all (g)', 'gross', '', ' placeholder="' + ( null === s.grams ? '' : Math.round( s.grams + s.tare ) ) + '"' ) + field( 'Empty spool weighs (g)', 'tare', s.tare ) + '</div>' +
				'<p class="ypn-muted">Or type the filament left yourself:</p>' + field( 'Filament left (g)', 'grams', '' ) + '<p class="ypn-fl-acts"><button type="submit" class="ypn-btn ypn-btn--primary">Save weight</button></p></form>' +
			'<form class="ypn-card ypn-fl-form" data-fl-form="details" data-id="' + s.id + '"><h3 class="ypn-card__title">Details</h3>' + select( 'Filament', 'filament_id', filamentOptions( s.filament_id ) ) +
				'<div class="ypn-fl-two">' + field( 'Filament on a full spool (g)', 'full', s.full ) + field( 'Price paid ($)', 'price', s.price || '' ) + '</div>' +
				'<label class="ypn-fl-f"><span>Sticker code</span><input type="text" name="tag" maxlength="12" value="' + escAttr( s.tag ) + '" placeholder="None" autocapitalize="characters"></label>' +
				( s.chip ? '<p class="ypn-muted">The AMS knows this spool by its chip and loads it here by itself. ' + act( 'forget-chip', 'Wrong spool? Forget the chip', ' data-id="' + s.id + '"', 'ypn-more' ) + '</p>' : '' ) +
				'<p class="ypn-fl-acts"><button type="submit" class="ypn-btn">Save details</button>' + ( gone ? '' : act( 'dried', 'I dried it today', ' data-id="' + s.id + '"' ) + act( 'empty', 'It’s empty', ' data-id="' + s.id + '"' ) ) + act( 'remove', 'Added by mistake', ' data-id="' + s.id + '"', 'ypn-more' ) + '</p>' +
				( ! gone && since && Date.now() - new Date( since ) > data.settings.dry_days * 864e5 ? '<p class="ypn-fl-warn">Open for more than ' + plural( data.settings.dry_days, 'day', 'days' ) + ' since it was last dry.</p>' : '' ) + '</form>' +
			'<section class="ypn-card"><h3 class="ypn-card__title">History</h3><div data-fl-log><p class="ypn-muted">Loading…</p></div></section>';
	};

	/** Waiting for a slot: tap its sticker, or pick it here. */
	screens.load = function ( id ) {
		var s = spool( +id );
		if ( ! s ) {
			return back() + '<p>That spool isn’t on the list any more.</p>';
		}
		var f = filament( s.filament_id );
		return back( f.name, 'spool-' + s.id ) + '<section class="ypn-card ypn-fl-hero">' + spoolDisc( s, 64 ) + '<div><h3>' + title( f ) + '</h3><p class="ypn-muted">' + g( s.grams ) + ', ' + esc( where( s ) ) + '</p></div></section>' +
			'<section class="ypn-card ypn-fl-tap"><svg width="72" height="72" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="5" cy="12" r="1.4" fill="currentColor"/><path d="M9 9a4.5 4.5 0 0 1 0 6M12.5 6.5a8 8 0 0 1 0 11M16 4a11.5 11.5 0 0 1 0 16"/></svg><h3>Now tap the slot</h3><p class="ypn-muted">Hold your phone to the sticker on the slot you’re loading, within 2 minutes. Or pick it here.</p></section>' +
			'<section class="ypn-card">' + data.printers.map( function ( p ) {
				var html = '';
				for ( var n = 1; n <= p.slots; n++ ) {
					var now = inSlot( p.name + '-' + n );
					html += act( 'load', n + '<small>' + ( now ? esc( filament( now.filament_id ).name ) : 'Empty' ) + '</small>', ' data-id="' + s.id + '" data-slot="' + p.name + '-' + n + '" aria-label="' + p.name + ' slot ' + n + '"', 'ypn-btn ypn-fl-pick' );
				}
				return '<h3 class="ypn-card__title">' + esc( p.name ) + '</h3><div class="ypn-fl-picks">' + html + '</div>';
			} ).join( '' ) + '</section>';
	};

	/** After load(): what to set on the printer, where the old spool went, undo. */
	function loadedHtml( r ) {
		var s = spool( r.spool );
		var f = filament( s.filament_id );
		var old = r.previous ? spool( r.previous ) : null;
		return back() + '<section class="ypn-card ypn-fl-hero">' + spoolDisc( s, 64 ) + '<div><h3>' + esc( f.name ) + ' is in ' + slotName( r.slot ) + '</h3><p class="ypn-muted">' + g( s.grams ) + '</p></div></section>' +
			'<section class="ypn-card"><h3 class="ypn-card__title">Set this on the printer</h3><p>On the printer or in Bambu Studio, set ' + slotName( r.slot ) + ' to <b>' + esc( [ 'Bambu Lab' === f.brand ? 'Bambu' : 'Generic', f.material ].join( ' ' ) ) + '</b>, color <b>' + esc( f.hex.toUpperCase() ) + '</b> ' + dot( f.hex ) + '. Bambu’s own spools set themselves.</p></section>' +
			( old && ! old.slot && 'active' === old.status ? '<section class="ypn-card"><h3 class="ypn-card__title">Where did the ' + esc( filament( old.filament_id ).name ) + ' go?</h3><p class="ypn-fl-acts">' + data.settings.places.map( function ( p ) {
				return act( 'old-place', esc( p ), ' data-id="' + old.id + '" data-place="' + escAttr( p ) + '"', 'ypn-chip' + ( old.place === p ? ' is-on' : '' ) );
			} ).join( '' ) + act( 'old-empty', 'It’s empty', ' data-id="' + old.id + '"', 'ypn-chip' ) + '</p></section>' : '' ) +
			'<p class="ypn-fl-acts">' + link( '', 'Done', 'ypn-btn ypn-btn--primary' ) + act( 'undo-load', 'Undo' ) + '</p>';
	}

	screens.slot = function ( slot ) {
		var now = inSlot( slot );
		return back() + '<section class="ypn-card"><h3 class="ypn-card__title">' + esc( slotName( slot ) ) + '</h3><p>' + ( now ? link( 'spool-' + now.id, esc( filament( now.filament_id ).name ) + ', ' + g( now.grams ), 'ypn-more' ) : 'Nothing loaded.' ) + '</p><p class="ypn-muted">To load a spool, tap its sticker first and then this slot. Or pick it here:</p>' +
			data.spools.filter( function ( s ) { return 'active' === s.status && s.slot !== slot; } ).map( function ( s ) {
				return '<div class="ypn-fl-row">' + dot( filament( s.filament_id ).hex ) + '<div><b>' + title( filament( s.filament_id ) ) + '</b><small>' + g( s.grams ) + ' · ' + esc( where( s ) ) + '</small></div>' + act( 'load', 'Load', ' data-id="' + s.id + '" data-slot="' + escAttr( slot ) + '"' ) + '</div>';
			} ).join( '' ) + '</section>';
	};

	screens.reorder = function () {
		var list = needsOrder();
		var coming = data.filaments.filter( function ( f ) { return f.on_order.qty; } );
		return back() + '<section class="ypn-card"><h3 class="ypn-card__title">Reorder list' + ( list.length ? ' ' + act( 'copy-list', 'Copy', '', 'ypn-more' ) : '' ) + '</h3>' +
			( list.length ? list.map( function ( f ) {
				var qty = Math.max( 1, Math.ceil( f.short / 1000 ) );
				return '<div class="ypn-fl-row" data-reorder="' + f.id + '">' + dot( f.hex ) + '<div><b>' + title( f ) + '</b><small>' + ( f.grams > 0 ? g( f.grams ) + ' left' : 'Out' ) + ( f.held ? ', orders need ' + g( f.held ) : '' ) + '</small></div>' +
					'<input type="number" min="1" max="99" value="' + qty + '" aria-label="Spools of ' + escAttr( f.name ) + '" data-qty>' + act( 'ordered', 'Ordered', ' data-id="' + f.id + '"' ) + '</div>';
			} ).join( '' ) : '<p class="ypn-muted">Every color you track is above its reorder point.</p>' ) + '</section>' +
			( coming.length ? '<section class="ypn-card"><h3 class="ypn-card__title">On the way</h3>' + coming.map( function ( f ) {
				return '<div class="ypn-fl-row">' + dot( f.hex ) + '<div><b>' + title( f ) + '</b><small>' + plural( f.on_order.qty, 'spool', 'spools' ) + ', ordered ' + day( f.on_order.at ) + '</small></div>' + act( 'not-ordered', 'Take off', ' data-id="' + f.id + '"', 'ypn-more' ) + '</div>';
			} ).join( '' ) + '<p class="ypn-muted">Adding the spool when it arrives takes it off this list.</p></section>' : '' ) +
			'<form class="ypn-card" data-fl-form="reorder-at"><h3 class="ypn-card__title">Reorder points</h3>' + field( 'Every color, unless it has its own (g)', 'reorder_at', data.settings.reorder_at ) +
				'<details><summary>Colors with their own</summary>' + colors().map( function ( f ) {
					return '<label class="ypn-fl-row ypn-fl-row--form">' + dot( f.hex ) + '<div><b>' + title( f ) + '</b></div><input type="number" min="0" inputmode="numeric" data-own="' + f.id + '" data-was="' + ( f.own_reorder ? f.reorder_at : '' ) + '" value="' + ( f.own_reorder ? f.reorder_at : '' ) + '" placeholder="' + data.settings.reorder_at + '"></label>';
				} ).join( '' ) + '</details><p class="ypn-fl-acts"><button type="submit" class="ypn-btn">Save</button></p></form>';
	};

	screens.alerts = function () {
		return back() + '<form class="ypn-card" data-fl-form="alerts"><h3 class="ypn-card__title">Longer waits</h3><p class="ypn-muted">A color that runs low, or out, can still be ordered with a longer wait. Free is what’s on your spools less what paid orders still need.</p>' +
			'<div class="ypn-fl-two">' + field( 'Longer wait below this much free (g)', 'cutoff', data.settings.cutoff ) + field( 'Extra business days', 'wait_days', data.settings.wait_days, ' max="30"' ) + '</div><h3 class="ypn-card__title">Alerts</h3><p class="ypn-muted">These come to your phone like the store’s other alerts, between 7am and 9pm.</p>' +
			Object.keys( data.alerts ).map( function ( key ) {
				return '<label class="ypn-switch ypn-fl-switch"><input type="checkbox" name="' + key + '"' + ( data.settings.alerts[ key ] ? ' checked' : '' ) + '><i></i><span>' + esc( data.alerts[ key ] ) + '</span></label>';
			} ).join( '' ) +
			'<div class="ypn-fl-two">' + field( 'Reorder point for every color (g)', 'reorder_at', data.settings.reorder_at ) + field( 'Dry an open spool after (days)', 'dry_days', data.settings.dry_days ) + '</div>' +
			'<label class="ypn-fl-f"><span>Places you keep spools, one per line</span><textarea name="places" rows="4">' + esc( data.settings.places.join( '\n' ) ) + '</textarea></label>' +
			'<p class="ypn-fl-acts"><button type="submit" class="ypn-btn ypn-btn--primary">Save</button></p></form>';
	};

	/** What one customizable print uses with the picks in its form. */
	function estimateHtml( e ) {
		return e.message ? '<p class="ypn-fl-warn">' + esc( e.message ) + '</p>' :
			'<p class="ypn-fl-big">' + g( e.total ) + '</p>' + e.parts.map( function ( part ) {
				return '<div class="ypn-fl-line"><span>' + esc( part.name ) + '</span><b>' + ( part.grams < 10 ? part.grams + ' g' : g( part.grams ) ) + '</b></div>';
			} ).join( '' );
	}

	function tryHtml( p ) {
		var off = Math.round( ( p.estimate.scale - 1 ) * 1000 ) / 10;
		return '<form class="ypn-card ypn-fl-form" data-fl-form="scale" data-fl-try="' + p.id + '" data-id="' + p.id + '"><h3 class="ypn-card__title">' + esc( p.title ) + ( p.active ? '' : ' <span class="ypn-pill">Hidden</span>' ) + '</h3><div class="ypn-fl-picks">' +
			p.fields.map( function ( f ) {
				return '<label class="ypn-fl-f"><span>' + esc( f.label ) + '</span>' + ( f.options ?
					'<select data-pick="' + f.key + '">' + options( f.options, f.value ) + '</select>' :
					'<input type="number" inputmode="decimal" data-pick="' + f.key + '" value="' + f.value + '" min="' + f.min + '" max="' + f.max + '" step="' + f.step + '">' ) + '</label>';
			} ).join( '' ) + '</div><div data-fl-estimate aria-live="polite">' + estimateHtml( p.estimate ) + '</div>' +
			'<details class="ypn-fl-fix"' + ( off ? ' open' : '' ) + '><summary>Bambu Studio says something else?</summary><p class="ypn-muted">Slice a file with the options above, add up every plate and type the total. Every other size of this item moves by the same percent.' +
			( off ? ' <b>Now ' + Math.abs( off ) + '% ' + ( off > 0 ? 'above' : 'below' ) + ' the formula.</b>' : '' ) + '</p><div class="ypn-fl-two">' + field( 'Total in Bambu Studio (g)', 'total', '' ) +
			'<p class="ypn-fl-acts"><button type="submit" class="ypn-btn">Save</button>' + ( off ? act( 'scale-off', 'Back to the formula', ' data-id="' + p.id + '"' ) : '' ) + '</p></div></details></form>';
	}

	screens.grams = function () {
		var custom = data.prints.filter( function ( p ) { return p.fields; } );
		var fixed = data.prints.filter( function ( p ) { return ! p.fields; } );
		return back() + '<section class="ypn-card"><h3 class="ypn-card__title">Grams per print</h3><p class="ypn-muted">Every order works out its own grams from what the customer picked, so there’s nothing to set for the customizable ones. Try any options here to see the numbers. A name, lid text or a logo adds a few grams more.</p></section>' +
			custom.map( tryHtml ).join( '' ) +
			( fixed.length ? '<h4>Prints with set sizes</h4><p class="ypn-muted">Grey numbers are worked out from the 3D model. Type your slicer’s number to use that instead.</p>' : '' ) +
			fixed.map( function ( p ) {
				return '<section class="ypn-card"><h3 class="ypn-card__title">' + esc( p.title ) + ( p.active ? '' : ' <span class="ypn-pill">Hidden</span>' ) + '</h3>' + p.sizes.map( function ( size ) {
					return '<form class="ypn-fl-sizes" data-fl-form="grams" data-id="' + p.id + '" data-size="' + escAttr( size.name ) + '"><b>' + esc( '*' === size.name ? 'One size' : size.name ) + '</b>' + size.parts.map( function ( part ) {
						return '<label><span>' + esc( part.name ) + '</span><input type="number" min="0" step="any" inputmode="decimal" data-part="' + escAttr( part.name ) + '" value="' + ( part.typed ? part.grams : '' ) + '" placeholder="' + ( null === part.grams ? 'not set' : part.typed ? '' : part.grams ) + '"' + ( null === part.grams ? ' class="is-missing"' : '' ) + '></label>';
					} ).join( '' ) + '<button type="submit" class="ypn-btn">Save</button></form>';
				} ).join( '' ) + '</section>';
			} ).join( '' );
	};

	var codes = [];
	screens.stickers = function () {
		function row( label, url ) {
			return '<div class="ypn-fl-row"><div><b>' + esc( label ) + '</b><small>' + esc( url ) + '</small></div>' + act( 'copy', 'Copy link', ' data-text="' + escAttr( url ) + '"' ) + '</div>';
		}
		return back() + '<section class="ypn-card"><h3 class="ypn-card__title">Stickers</h3><p>Each NFC sticker holds one link. Put one on every slot and one on every spool. To load a spool, tap its sticker, then the slot’s.</p>' +
			'<ol class="ypn-fl-steps"><li>Get a free NFC writing app, such as NFC Tools.</li><li>Copy a link below on your phone.</li><li>In the app, choose Write, add a URL record, paste the link and hold the phone to a blank sticker.</li></ol><p class="ypn-muted">The first tap asks you to sign in once in the browser your phone opens.</p></section>' +
			'<section class="ypn-card"><h3 class="ypn-card__title">Spools</h3><p class="ypn-muted">Any new code works on any spool. The first tap asks which spool it’s on.</p>' + codes.map( function ( c ) { return row( c, data.sticker + c ); } ).join( '' ) + '<p class="ypn-fl-acts">' + act( 'codes', codes.length ? 'Make 10 more' : 'Make 10 new codes' ) + '</p></section>' +
			'<section class="ypn-card"><h3 class="ypn-card__title">Printer slots</h3>' + slots().map( function ( s ) { return row( slotName( s ), data.sticker + s ); } ).join( '' ) + '</section>';
	};

	var newKey = '';
	/** What Home Assistant calls each AMS slot. */
	function trayNames( p, e ) {
		return Array.apply( null, new Array( p.slots ) ).map( function ( x, i ) { return e + '_' + p.ams + '_tray_' + ( i + 1 ); } );
	}

	/** Only printers Home Assistant has: sensors that aren't there would just report nothing. */
	function yaml() {
		var ready = data.printers.filter( function ( p ) { return p.sensor; } );
		return ! ready.length ? '' : '# configuration.yaml\nrest_command:\n  yeffo_filament:\n    url: "' + data.endpoint + '"\n    method: post\n    headers:\n      X-YP-Filament-Key: !secret yeffo_filament_key\n    content_type: "application/json"\n    payload: "{{ report | to_json }}"\n\nautomation yeffo_filament:\n' +
			ready.map( function ( p ) {
				var e = 'sensor.' + p.sensor;
				return '  - id: yeffo_filament_' + p.id + '\n    alias: "Filament report: ' + p.name + '"\n    mode: queued\n    triggers:\n      - trigger: state\n        entity_id: ' + e + '_print_status\n      - trigger: state\n        entity_id:\n' + trayNames( p, e ).map( function ( t ) { return '          - ' + t; } ).join( '\n' ) + '\n      - trigger: time_pattern\n        minutes: "/5"\n    actions:\n      - action: rest_command.yeffo_filament\n        data:\n          report:\n            printer: ' + p.id +
					'\n            status: "{{ states(\'' + e + '_print_status\') }}"\n            name: "{{ states(\'' + e + '_task_name\') }}"\n            progress: "{{ states(\'' + e + '_print_progress\') }}"\n            weight: "{{ states(\'' + e + '_print_weight\') }}"\n            slots: "{{ dict(states.' + e + '_print_weight.attributes) | to_json if states.' + e + '_print_weight else \'{}\' }}"\n            trays: >-\n              {% set ns = namespace(all=[]) %}\n              {% for n in range(1, ' + ( p.slots + 1 ) + ') %}\n              {% set t = \'' + e + '_' + p.ams + '_tray_\' ~ n %}\n              {% if states(t) not in [\'unknown\', \'unavailable\'] %}\n              {% set ns.all = ns.all + [{\'slot\': n, \'empty\': state_attr(t, \'empty\'), \'uuid\': state_attr(t, \'tray_uuid\'), \'type\': state_attr(t, \'type\'), \'name\': state_attr(t, \'name\'), \'color\': state_attr(t, \'color\'), \'cols\': state_attr(t, \'cols\'), \'color_name\': state_attr(t, \'color_name\'), \'weight\': state_attr(t, \'tray_weight\'), \'remain\': state_attr(t, \'remain\'), \'left\': state_attr(t, \'remaining_weight_g\'), \'remain_enabled\': state_attr(t, \'remain_enabled\')}] %}\n              {% endif %}\n              {% endfor %}\n              {{ ns.all | to_json }}\n';
			} ).join( '' );
	}

	screens.printers = function () {
		return back() + '<section class="ypn-card"><h3 class="ypn-card__title">Printers</h3>' + data.printers.map( function ( p ) {
				return '<div class="ypn-fl-row"><div><b>' + esc( p.name ) + '</b><small>' + ( p.seen ? 'Last heard from ' + when( p.seen ) + ( p.status ? ', ' + esc( p.status ) : '' ) + ( p.trays ? '' : '. What’s in its AMS isn’t coming through yet: paste the newest settings below.' ) : 'Hasn’t reported yet' ) + '</small></div></div>';
			} ).join( '' ) + '<p class="ypn-muted">' + ( data.connected ? 'Grams come off your spools as prints finish.' : 'Until a printer reports, pressing Printed on an order takes its grams off your spools.' ) + '</p></section>' +
			'<section class="ypn-card"><h3 class="ypn-card__title">Connect your home server</h3><p>Home Assistant, with its Bambu Lab integration, tells this page what each print used and what’s in the AMS. Bambu’s own spools load themselves here, and a new one is added to your list and the shop. For other brands this page asks which spool went in. Your printers stay on Bambu’s cloud.</p>' +
			'<h4>1. Key</h4>' + ( newKey ? '<p>Put this in Home Assistant’s <code>secrets.yaml</code>. It’s shown once.</p><pre class="ypn-fl-code">yeffo_filament_key: "' + esc( newKey ) + '"</pre>' + act( 'copy', 'Copy', ' data-text="' + escAttr( 'yeffo_filament_key: "' + newKey + '"' ) + '"' )
				: '<p class="ypn-muted">' + ( data.has_key ? 'A key is set. Making a new one stops the old one.' : 'It can only report prints, nothing else.' ) + '</p>' + act( 'key', data.has_key ? 'Make a new key' : 'Make a key' ) ) +
			'<h4>2. Your printers</h4><p class="ypn-muted">Add each printer to Home Assistant’s Bambu Lab integration (3.0 or newer for the H3C). Then type its serial number here, or paste the name of any of its sensors.</p><form data-fl-form="sensors"><div class="ypn-fl-two">' + data.printers.map( function ( p ) {
				return '<label class="ypn-fl-f"><span>' + esc( p.name ) + '</span><input type="text" name="' + p.id + '" value="' + escAttr( p.sensor ) + '" placeholder="' + p.id + '_serial number" autocapitalize="off" autocomplete="off" spellcheck="false"></label>';
			} ).join( '' ) + '</div><button type="submit" class="ypn-btn">Save printers</button></form>' +
			'<h4>3. Settings</h4>' + ( yaml() ? '<p class="ypn-muted">Paste this in <code>configuration.yaml</code> in place of the older copy, then restart Home Assistant.' + data.printers.filter( function ( p ) { return ! p.sensor; } ).map( function ( p ) { return ' The ' + esc( p.name ) + ' isn’t in it until its box above is filled in.'; } ).join( '' ) + '</p><pre class="ypn-fl-code">' + esc( yaml() ) + '</pre>' + act( 'copy-yaml', 'Copy' ) : '<p class="ypn-muted">Save a printer above and its settings show here.</p>' ) + '</section>';
	};

	/** Spools running short for paid orders. */
	function shortHtml() {
		return data.filaments.filter( function ( f ) { return f.short > 0; } ).map( function ( f ) {
			return '<div class="ypn-card ypn-fl-alert"><div><b>Not enough ' + esc( f.name ) + ' for paid orders</b><small>They need ' + g( f.held ) + '. You have ' + g( f.grams ) + ( f.on_order.qty ? ', and ' + plural( f.on_order.qty, 'spool', 'spools' ) + ' on the way' : '' ) + '.</small></div>' + ( f.on_order.qty ? '' : link( 'reorder', 'Reorder' ) ) + '</div>';
		} ).join( '' );
	}

	YP.filamentKit = {
		load: function () { return YP.request( base + '?jobs=1' ).then( function ( d ) { data = d; return d; } ); },
		post: function ( action, body ) { return post( action, Object.assign( { jobs: 1 }, body ) ).then( function () { return data; } ); },
		printers: function () { return '<section class="ypn-card ypn-fl-printers">' + data.printers.map( printerRow ).join( '' ) + '</section>'; },
		shorts: shortHtml,
		spoolsOf: function ( id ) { return data.spools.filter( function ( s ) { return s.filament_id === id && 'active' === s.status; } ); },
		needsOrder: needsOrder,
		where: where,
		grams: g,
		dot: dot,
		link: link
	};

	/* ---------- One view for all of them ---------- */

	YP.views.filament = function ( view, sub ) {
		var undo = null;
		var typed = false;
		var look = null; // The new color's fields in the Add a spool form.
		var last = null; // The load just made, redrawn after "where did it go".
		var parts = /^([a-z]*)(?:-(.+))?$/.exec( sub ) || [ '', '', '' ];
		var name = screens[ parts[ 1 ] ] || 'tap' === parts[ 1 ] ? parts[ 1 ] : '';

		function draw() {
			if ( document.body.contains( view ) ) {
				view.innerHTML = '<div class="ypn-fl">' + ( last ? loadedHtml( last ) : screens[ name ]( parts[ 2 ], view ) ) + '</div>';
				var add = view.querySelector( '[data-fl-form="add"]' );
				look = add ? YP.filamentFields.bind( add ) : null;
			}
		}

		function go( path ) {
			var hash = '#/filament' + ( path ? '/' + path : '' );
			if ( window.location.hash === hash ) {
				draw();
			} else {
				window.location.hash = hash;
			}
		}

		function fail( error ) {
			window.alert( error.message );
		}

		/** Runs one action with its button off, then redraws. */
		function run( button, promise, then ) {
			if ( button ) {
				button.disabled = true;
			}
			return promise.then( function ( result ) {
				return then ? then( result ) : draw();
			} ).catch( function ( error ) {
				if ( button ) {
					button.disabled = false;
				}
				fail( error );
			} );
		}

		function loaded( result ) {
			last = result;
			undo = result.undo;
			draw();
			window.scrollTo( 0, 0 );
		}

		/** Which spool is in a slot. When another one came out, ask where that went. */
		function answer( button, id, slot ) {
			return run( button, post( 'load', { id: id, slot: slot } ), function ( r ) { return r.previous ? loaded( r ) : draw(); } );
		}

		function copy( button, text ) {
			( navigator.clipboard ? navigator.clipboard.writeText( text ) : Promise.reject() ).then( function () {
				var label = button.textContent;
				button.textContent = 'Copied';
				setTimeout( function () { button.textContent = label; }, 1500 );
			} ).catch( function () { window.prompt( 'Copy this:', text ); } );
		}

		var clicks = {
			another: function ( b ) { picked = +b.getAttribute( 'data-id' ); go( 'add' ); },
			// views/filament-colors.js, then the tracker again.
			'edit-color': function ( b ) {
				run( b, YP.editFilament( +b.getAttribute( 'data-id' ), function () {
					run( null, YP.request( base ).then( function ( d ) { data = d; } ) );
				} ), function () { b.disabled = false; } );
			},
			filter: function ( b ) { filter = b.getAttribute( 'data-filter' ); draw(); },
			printed: function ( b ) { run( b, post( 'printed', { order: +b.getAttribute( 'data-order' ), item: +b.getAttribute( 'data-item' ), take: ! data.connected } ) ); },
			skip: function ( b ) { run( b, post( 'assign', { id: +b.getAttribute( 'data-id' ), spool: 0 } ) ); },
			place: function ( b ) { run( b, post( 'place', { id: +b.getAttribute( 'data-id' ), place: b.getAttribute( 'data-place' ) } ) ); },
			'old-place': function ( b ) { clicks.place( b ); },
			'old-empty': function ( b ) { run( b, post( 'empty', { id: +b.getAttribute( 'data-id' ) } ) ); },
			dried: function ( b ) { run( b, post( 'dried', { id: +b.getAttribute( 'data-id' ) } ) ); },
			empty: function ( b ) {
				if ( window.confirm( 'Mark this spool empty? Its sticker can go on another spool.' ) ) {
					run( b, post( 'empty', { id: +b.getAttribute( 'data-id' ) } ) );
				}
			},
			remove: function ( b ) {
				if ( window.confirm( 'Take this spool off the list?' ) ) {
					run( b, post( 'remove', { id: +b.getAttribute( 'data-id' ) } ), function () { go( '' ); } );
				}
			},
			load: function ( b ) { run( b, post( 'load', { id: +b.getAttribute( 'data-id' ), slot: b.getAttribute( 'data-slot' ) } ), loaded ); },
			'ask-load': function ( b ) { answer( b, +b.getAttribute( 'data-id' ), b.getAttribute( 'data-slot' ) ); },
			'is-new': function ( b ) { run( b, post( 'is-new', { id: +b.getAttribute( 'data-id' ) } ) ); },
			'slot-skip': function ( b ) { run( b, post( 'slot-skip', { slot: b.getAttribute( 'data-slot' ) } ) ); },
			'forget-chip': function ( b ) { run( b, post( 'forget-chip', { id: +b.getAttribute( 'data-id' ) } ) ); },
			'undo-load': function ( b ) { run( b, post( 'undo-load', undo ), function () { last = null; go( '' ); } ); },
			ordered: function ( b ) { run( b, post( 'ordered', { id: +b.getAttribute( 'data-id' ), qty: +b.parentNode.querySelector( '[data-qty]' ).value || 1 } ) ); },
			'not-ordered': function ( b ) { run( b, post( 'ordered', { id: +b.getAttribute( 'data-id' ), qty: 0 } ) ); },
			codes: function ( b ) { run( b, post( 'codes', { count: 10 } ), function ( made ) { codes = codes.concat( made ); draw(); } ); },
			key: function ( b ) {
				if ( ! data.has_key || window.confirm( 'The old key stops working right away. Make a new one?' ) ) {
					run( b, post( 'key' ), function ( key ) { newKey = key; draw(); } );
				}
			},
			'scale-off': function ( b ) { run( b, saveScale( b.closest( 'form' ), '' ), function () {} ); },
			copy: function ( b ) { copy( b, b.getAttribute( 'data-text' ) ); },
			'copy-yaml': function ( b ) { copy( b, yaml() ); },
			'copy-list': function ( b ) {
				copy( b, Array.prototype.map.call( view.querySelectorAll( '[data-reorder]' ), function ( row ) {
					var f = filament( +row.getAttribute( 'data-reorder' ) );
					return ( +row.querySelector( '[data-qty]' ).value || 1 ) + ' x ' + [ f.brand, f.line, f.name ].filter( Boolean ).join( ' ' );
				} ).join( '\n' ) );
			}
		};

		view.addEventListener( 'click', function ( e ) {
			var button = e.target.closest( '[data-fl]' );
			if ( button ) {
				clicks[ button.getAttribute( 'data-fl' ) ]( button );
			}
		} );

		view.addEventListener( 'change', function ( e ) {
			var made = 'filament_id' === e.target.name && e.target.form.querySelector( '[data-new-color]' );
			if ( made ) {
				picked = +e.target.value;
				made.hidden = made.disabled = picked > 0;
			}
			if ( e.target.hasAttribute( 'data-fl-mode' ) ) {
				run( e.target, post( 'filament', { id: +e.target.getAttribute( 'data-fl-mode' ), mode: e.target.value } ) );
			}
		} );

		function picks( form ) {
			var out = {};
			form.querySelectorAll( '[data-pick]' ).forEach( function ( input ) { out[ input.getAttribute( 'data-pick' ) ] = input.value; } );
			return out;
		}

		/** Works the grams out again once they stop changing the options. */
		function estimate( form ) {
			clearTimeout( form.ypWait );
			form.ypWait = setTimeout( function () {
				var chosen = picks( form );
				var asked = form.ypAsked = Object.keys( chosen ).map( function ( key ) { return 'picks[' + key + ']=' + encodeURIComponent( chosen[ key ] ); } ).join( '&' );
				var url = base + '/estimate/' + form.getAttribute( 'data-id' );
				YP.request( url + ( url.indexOf( '?' ) < 0 ? '?' : '&' ) + asked ).catch( function ( error ) { return { message: error.message }; } ).then( function ( e ) {
					if ( form.ypAsked === asked ) {
						form.querySelector( '[data-fl-estimate]' ).innerHTML = estimateHtml( e );
					}
				} );
			}, 250 );
		}

		/** Saves a correction, and keeps the options and the place on the page. */
		function saveScale( form, total ) {
			var chosen = picks( form );
			var id = form.getAttribute( 'data-id' );
			return post( 'grams-scale', { id: +id, picks: chosen, total: total } ).then( function () {
				var at = window.scrollY;
				draw();
				var again = view.querySelector( '[data-fl-try="' + id + '"]' );
				again.querySelectorAll( '[data-pick]' ).forEach( function ( input ) { input.value = chosen[ input.getAttribute( 'data-pick' ) ]; } );
				estimate( again );
				window.scrollTo( 0, at );
			} );
		}

		view.addEventListener( 'input', function ( e ) {
			typed = true;
			if ( e.target.hasAttribute( 'data-pick' ) ) {
				estimate( e.target.form );
			}
		} );

		/** One request after another: each answer has to be the newest. */
		function each( list, step ) {
			return list.reduce( function ( chain, one ) { return chain.then( function () { return step( one ); } ); }, Promise.resolve() );
		}

		var forms = {
			add: function ( f, v ) {
				var id = 0;
				var color = +v.filament_id || +f.getAttribute( 'data-made' );
				var there = color ? null : sameColor( v.brand, v.line, v.name );
				var slot = '@' === v.place.charAt( 0 ) ? v.place.slice( 1 ) : '';
				var body = { grams: v.grams, full: Math.max( +v.full || 0, +v.grams || 0 ), tare: v.tare, price: v.price, place: slot ? '' : v.place, tag: f.getAttribute( 'data-code' ) || '' };
				// Already on the list: one more spool of it, its photo and name stay.
				return ( color ? Promise.resolve( color ) : there && there.tracked ? Promise.resolve( there.id ) : look.save( there ? there.id : 0 ).then( function ( saved ) { return saved.id; } ) ).then( function ( filamentId ) {
					f.setAttribute( 'data-made', filamentId ); // Trying again after an error doesn't make it twice.
					body.filament_id = filamentId;
					return each( new Array( Math.max( 1, Math.min( 20, parseInt( v.count, 10 ) || 1 ) ) ).fill( body ), function ( one ) {
						return post( 'save', one ).then( function ( made ) { id = id || made; } );
					} );
				} ).then( function () {
					return slot ? post( 'load', { id: id, slot: slot } ) : null;
				} ).then( function () {
					picked = 0;
					go( body.tag ? 'spool-' + id : '' );
				} );
			},
			retag: function ( f, v ) { return post( 'save', { id: +v.id, tag: f.getAttribute( 'data-code' ) } ).then( function () { go( 'spool-' + v.id ); } ); },
			details: function ( f, v ) { v.id = +f.getAttribute( 'data-id' ); return post( 'save', v ).then( draw ); },
			weigh: function ( f, v ) {
				var body = { id: +f.getAttribute( 'data-id' ), tare: v.tare };
				body[ '' !== v.gross ? 'gross' : 'grams' ] = '' !== v.gross ? v.gross : v.grams;
				return post( 'weigh', body ).then( draw );
			},
			assign: function ( f, v ) {
				if ( ! v.spool ) {
					return Promise.reject( new Error( 'Pick which spool it was.' ) );
				}
				return post( 'assign', { id: +f.getAttribute( 'data-id' ), spool: +v.spool, remember: !! v.remember } ).then( draw );
			},
			ask: function ( f, v ) {
				return v.spool ? answer( null, +v.spool, f.getAttribute( 'data-slot' ) ) : Promise.reject( new Error( 'Pick which spool it is.' ) );
			},
			alerts: function ( f, v ) {
				var alerts = {};
				Object.keys( data.alerts ).forEach( function ( key ) { alerts[ key ] = f.elements[ key ].checked; } );
				return post( 'settings', { alerts: alerts, cutoff: v.cutoff, wait_days: v.wait_days, reorder_at: v.reorder_at, dry_days: v.dry_days, places: v.places.split( '\n' ) } ).then( draw );
			},
			'reorder-at': function ( f, v ) {
				var own = Array.prototype.filter.call( f.querySelectorAll( '[data-own]' ), function ( input ) { return input.value !== input.getAttribute( 'data-was' ); } )
					.map( function ( input ) { return { id: +input.getAttribute( 'data-own' ), reorder_at: input.value }; } );
				return post( 'settings', { reorder_at: v.reorder_at } ).then( function () { return each( own, function ( one ) { return post( 'filament', one ); } ); } ).then( draw );
			},
			sensors: function ( f, v ) {
				return post( 'settings', { sensors: v } ).then( function () {
					var bad = data.printers.filter( function ( p ) { return ( v[ p.id ] || '' ).trim() && ! p.sensor; } );
					if ( bad.length ) {
						throw new Error( 'That isn’t a serial number or a sensor name: ' + bad.map( function ( p ) { return p.name; } ).join( ', ' ) );
					}
				} ).then( draw );
			},
			scale: function ( f, v ) { return saveScale( f, v.total ); },
			grams: function ( f ) {
				var grams = {};
				f.querySelectorAll( '[data-part]' ).forEach( function ( input ) { grams[ input.getAttribute( 'data-part' ) ] = input.value; } );
				return post( 'part-grams', { id: +f.getAttribute( 'data-id' ), size: f.getAttribute( 'data-size' ), parts: grams } ).then( function () {
					var at = window.scrollY;
					draw();
					window.scrollTo( 0, at );
				} );
			}
		};

		view.addEventListener( 'submit', function ( e ) {
			var kind = e.target.getAttribute( 'data-fl-form' );
			if ( ! forms[ kind ] ) {
				return;
			}
			e.preventDefault();
			var values = {};
			new FormData( e.target ).forEach( function ( value, key ) { values[ key ] = value; } );
			var button = e.target.querySelector( '[type="submit"]' );
			button.disabled = true;
			forms[ kind ]( e.target, values ).catch( fail ).then( function () { button.disabled = false; } );
		} );

		if ( data && 'tap' !== name ) {
			draw();
		} else {
			view.innerHTML = '<p class="ypn-muted">Loading…</p>';
		}

		function broken( error ) {
			view.innerHTML = '<div class="ypn-card"><p>' + esc( error.message ) + '</p>' + link( '', 'All filament' ) + '</div>';
		}

		if ( 'tap' === name ) {
			// The app can open this screen twice while it starts. One tap is one tap.
			if ( ! tapping || tapping.code !== parts[ 2 ] || Date.now() - tapping.at > 5000 ) {
				tapping = { code: parts[ 2 ], at: Date.now(), answer: post( 'tap', { code: parts[ 2 ] } ) };
			}
			tapping.answer.then( function ( r ) {
				if ( 'loaded' === r.type ) {
					name = '';
					loaded( r );
					return;
				}
				name = { spool: 'load', slot: 'slot', 'new': 'add' }[ r.type ];
				parts[ 2 ] = 'spool' === r.type ? String( r.spool ) : 'slot' === r.type ? r.slot : r.code;
				draw();
			} ).catch( broken );
			return;
		}

		var start = 'load' === name ? post( 'wait-slot', { id: +parts[ 2 ] } ) : YP.request( base ).then( function ( d ) { data = d; } );
		start.then( function () {
			// Leave a form alone once someone is typing in it.
			if ( ! last && ! typed && ! view.contains( document.activeElement ) ) {
				draw();
			}
		} ).catch( broken );
	};

	/* ---------- A sticker opened the dashboard: ?yp_tap=CODE ---------- */

	var tapped = /[?&]yp_tap=([A-Za-z0-9-]+)/.exec( window.location.search );
	if ( tapped ) {
		window.history.replaceState( null, '', window.location.pathname + window.location.search.replace( /([?&])yp_tap=[^&]*&?/, '$1' ).replace( /[?&]$/, '' ) + window.location.hash );
		window.location.hash = '#/filament/tap-' + tapped[ 1 ];
	}

	/* ---------- Order page ---------- */

	YP.filamentHtml = function ( item, orderId ) {
		var f = item.filament;
		if ( ! f ) {
			return '';
		}
		return '<div class="ypn-fl-order" data-order="' + orderId + '" data-item="' + item.id + '"><div><strong>Filament' + ( f.wait ? ' <span class="ypn-pill ypn-pill--yel">Customer saw ' + plural( f.wait, 'extra day', 'extra days' ) + '</span>' : '' ) + '</strong>' +
			'<p>' + f.needs.map( function ( n ) { return '<span>' + dot( n.hex ) + esc( n.name ) + ( n.grams ? ' ' + g( n.grams ) : '' ) + '</span>'; } ).join( '' ) + '</p>' +
			( f.missing.length ? '<p class="ypn-fl-warn">No grams set for ' + esc( f.missing.join( ', ' ) ) + '. <a href="#/filament/grams">Set them</a></p>' : '' ) + '</div>' +
			( f.printed ? '<div class="ypn-fl-acts"><span class="ypn-pill ypn-pill--grn">Printed ' + day( f.printed ) + '</span>' + ( f.open ? '<button type="button" class="ypn-more" data-fl-order="undo-printed">Undo</button>' : '' ) + '</div>'
				: f.open && f.tracking ? '<button type="button" class="ypn-btn" data-fl-order="printed"' + ( f.connected ? '' : ' data-take' ) + '>Printed</button>' : '' ) + '</div>';
	};

	document.addEventListener( 'click', function ( e ) {
		var button = e.target.closest( '[data-fl-order]' );
		if ( ! button ) {
			return;
		}
		var box = button.closest( '[data-item]' );
		var orderId = +box.getAttribute( 'data-order' );
		button.disabled = true;
		post( button.getAttribute( 'data-fl-order' ), { order: orderId, item: +box.getAttribute( 'data-item' ), take: button.hasAttribute( 'data-take' ) } )
			.then( function () { return YP.request( yeffoprintAdminApp.restUrl + 'admin/order/' + orderId ); } )
			.then( function ( order ) {
				var item = ( order.items || [] ).filter( function ( i ) { return i.id === +box.getAttribute( 'data-item' ); } )[ 0 ];
				box.outerHTML = YP.filamentHtml( item, orderId );
			} )
			.catch( function ( error ) {
				button.disabled = false;
				window.alert( error.message );
			} );
	} );
} )();
