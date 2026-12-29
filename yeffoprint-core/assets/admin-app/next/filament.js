/**
 * Print floor › Filament (#/filament): every spool, how many grams it has
 * left, what the printers have loaded, what to reorder and which shop colors
 * show a longer wait. Data: rest/admin/class-admin-filament-controller.php,
 * which answers every action with the whole tracker again.
 *
 * The part after #/filament/ picks the screen: spool-12, add, add-CODE (a new
 * sticker), load-12, slot-P1S-1, tap-CODE (a sticker was tapped), start,
 * reorder, shop (the shop's colors), alerts, grams, stickers, printers.
 *
 * YP.filamentHtml( item, orderId ) is the block under a 3D print on the order
 * page, with its Printed button.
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
	function photo( f ) {
		return YP.filamentSwatch( f.hex, f.finish, 40, f.image_url, f.focus );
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
		return '<p class="ypn-fl-back">' + link( path || '', '← ' + ( label || 'All spools' ), 'ypn-more' ) + '</p>';
	}

	function options( list, picked ) {
		return list.map( function ( o ) {
			return '<option value="' + escAttr( String( o[ 0 ] ) ) + '"' + ( String( o[ 0 ] ) === String( picked ) ? ' selected' : '' ) + '>' + esc( o[ 1 ] ) + '</option>';
		} ).join( '' );
	}

	function filamentOptions( picked ) {
		return options( data.filaments.filter( function ( f ) { return f.active || f.id === picked; } ).map( function ( f ) {
			return [ f.id, [ f.name, f.line ].filter( Boolean ).join( ', ' ) + ( f.brand ? ' (' + f.brand + ')' : '' ) ];
		} ), picked ) + '<option value="new">+ A new color…</option>';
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
			html += '<a class="ypn-fl-slot" href="#/filament/' + ( s ? 'spool-' + s.id : 'slot-' + key ) + '">' + ( s ? spoolDisc( s, 40 ) : disc( '#000', 0, 40 ) ) +
				'<span><small>Slot ' + n + '</small><b>' + ( s ? esc( filament( s.filament_id ).name ) : 'Empty' ) + '</b><small>' + ( s ? g( s.grams ) : 'Load a spool' ) + '</small></span></a>';
		}
		return '<div class="ypn-fl-printer"><div><h3>' + esc( p.name ) + '</h3><small>' + ( p.busy ? state.replace( p.job, esc( p.job ) ) : state ) + '</small></div><div class="ypn-fl-slots">' + html + '</div></div>';
	}

	function shown( s ) {
		if ( 'empty' === filter ) {
			return 'empty' === s.status;
		}
		if ( 'empty' === s.status ) {
			return false;
		}
		var f = filament( s.filament_id );
		return 'all' === filter || ( 'low' === filter ? f.low || f.wait_days > 0 : f.finish === filter );
	}

	function spoolCard( s ) {
		var f = filament( s.filament_id );
		return '<a class="ypn-card ypn-fl-spool" href="#/filament/spool-' + s.id + '">' + spoolDisc( s, 56 ) +
			'<b>' + esc( f.name ) + '</b><small>' + esc( [ f.brand, where( s ) ].filter( Boolean ).join( ' · ' ) ) + '</small>' +
			'<span class="ypn-fl-spool__g">' + g( s.grams ) + ( 'empty' === s.status ? '' : f.low ? ' <span class="ypn-pill ypn-pill--red">Low</span>' : f.wait_days ? ' <span class="ypn-pill ypn-pill--yel">Wait</span>' : '' ) + '</span></a>';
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
		var colors = {};
		active.forEach( function ( s ) { colors[ s.filament_id ] = 1; } );
		var soon = needsOrder();
		var list = data.spools.filter( shown );
		var head = '<div class="ypn-fl-head"><p class="ypn-muted">' + ( total / 1000 ).toFixed( 2 ) + ' kg across ' + plural( Object.keys( colors ).length, 'color', 'colors' ) + '</p><div class="ypn-fl-acts">' +
			link( 'shop', 'Shop colors' ) + link( 'reorder', 'Reorder list' + ( soon.length ? ' (' + soon.length + ')' : '' ) ) + link( 'alerts', 'Alerts' ) + link( 'grams', 'Grams per print' ) + link( 'stickers', 'Stickers' ) + link( 'printers', 'Printers' ) + link( 'add', 'Add spool', 'ypn-btn ypn-btn--primary' ) + '</div></div>';
		if ( ! data.spools.length ) {
			return head + '<section class="ypn-card ypn-fl-start"><h3 class="ypn-card__title">Add your first spool</h3><p>The shop sells only the colors that have a spool here. <b>Right now there are none, so 3D prints can’t be ordered.</b></p>' +
				( data.filaments.some( function ( f ) { return f.active; } ) ? '<p>Type how many grams of each color you have. A guess is fine, you can weigh a spool any time.</p>' + link( 'start', 'Add my spools', 'ypn-btn ypn-btn--primary' )
					: '<p>Pick its brand, type, color and photo first, then say how much is on the spool.</p>' + act( 'new-color', 'Add a color', '', 'ypn-btn ypn-btn--primary' ) ) + '</section>' +
				'<section class="ypn-card"><h3 class="ypn-card__title">To print</h3>' + toPrintHtml() + '</section>';
		}
		return head +
			data.filaments.filter( function ( f ) { return f.short > 0; } ).map( function ( f ) {
				return '<div class="ypn-card ypn-fl-alert"><div><b>Not enough ' + esc( f.name ) + ' for paid orders</b><small>They need ' + g( f.held ) + '. You have ' + g( f.grams ) + ( f.on_order.qty ? ', and ' + plural( f.on_order.qty, 'spool', 'spools' ) + ' on the way' : '' ) + '.</small></div>' + ( f.on_order.qty ? '' : link( 'reorder', 'Reorder' ) ) + '</div>';
			} ).join( '' ) + unknownHtml() +
			'<section class="ypn-card ypn-fl-printers">' + data.printers.map( printerRow ).join( '' ) + '</section>' +
			'<div class="ypn-fl-cols"><div><div class="ypn-fl-head"><h3 class="ypn-card__title">All spools</h3><div class="ypn-fl-chips">' + FILTERS.map( function ( f ) {
				return act( 'filter', f[ 1 ], ' data-filter="' + f[ 0 ] + '" aria-pressed="' + ( filter === f[ 0 ] ) + '"', 'ypn-chip' + ( filter === f[ 0 ] ? ' is-on' : '' ) );
			} ).join( '' ) + '</div></div>' +
			( list.length ? '<div class="ypn-fl-grid">' + list.map( spoolCard ).join( '' ) + '</div>' : '<p class="ypn-muted">No spools here.</p>' ) + '</div>' +
			'<div class="ypn-fl-side"><section class="ypn-card"><h3 class="ypn-card__title">To print</h3>' + toPrintHtml() + '</section>' +
				'<section class="ypn-card"><h3 class="ypn-card__title">Order soon</h3>' + ( soon.length ? soon.map( function ( f ) {
					return '<div class="ypn-fl-row"><div><b>' + esc( f.name ) + '</b><small>' + ( f.grams > 0 ? g( f.grams ) + ' left' : 'Out' ) + ( f.short ? ', short for a paid order' : '' ) + '</small></div></div>';
				} ).join( '' ) : '<p class="ypn-muted">Nothing to order.</p>' ) + '</section>' +
				'<section class="ypn-card"><h3 class="ypn-card__title">Recent use</h3>' + data.log.slice( 0, 8 ).map( function ( l ) { return useRow( l, true ); } ).join( '' ) + '</section></div></div>';
	};

	function startRow( f ) {
		return '<div class="ypn-fl-row ypn-fl-row--form" data-filament="' + f.id + '">' + photo( f ) + '<div><b>' + title( f ) + '</b></div><input type="number" inputmode="numeric" min="0" step="1" placeholder="grams" aria-label="Grams of ' + escAttr( f.name ) + '" data-start-grams><select aria-label="Where ' + escAttr( f.name ) + ' is" data-start-place>' +
			options( [ [ '', 'Where?' ] ].concat( data.settings.places.map( function ( p ) { return [ p, p ]; } ), slots().map( function ( s ) { return [ '@' + s, slotName( s ) ]; } ) ), '' ) + '</select></div>';
	}

	screens.start = function () {
		var have = {};
		data.spools.forEach( function ( s ) { have[ s.filament_id ] = 1; } );
		var list = data.filaments.filter( function ( f ) { return f.active && ! have[ f.id ]; } );
		return back() + '<form class="ypn-card" data-fl-form="start"><h3 class="ypn-card__title">Add my spools</h3><p class="ypn-muted">Grams of filament left on each, without the plastic spool. A new spool is usually 1,000 g. Leave out what you don’t have: the shop stops selling a color with no spool on the list. Add second spools of a color afterwards.</p><p>' + act( 'new-color', '+ A color that isn’t here' ) + '</p>' +
			( list.length ? '<div data-start-rows>' + list.map( startRow ).join( '' ) + '</div><p class="ypn-fl-acts"><button type="submit" class="ypn-btn ypn-btn--primary">Add them</button></p>' : '<p>Every color already has a spool.</p>' ) + '</form>';
	};

	var picked = 0; // The color just made, for the Add spool form.
	screens.add = function ( code ) {
		var last = data.spools[ data.spools.length - 1 ] || { filament_id: 0, full: 1000, tare: 200, price: 0, place: '' };
		return back() + ( code ? '<form class="ypn-card ypn-fl-form" data-fl-form="retag" data-code="' + escAttr( code ) + '"><h3 class="ypn-card__title">New sticker</h3><p class="ypn-muted">Is it on a spool you already added?</p>' +
				select( 'Spool', 'id', options( data.spools.filter( function ( s ) { return 'active' === s.status; } ).sort( function ( a, b ) { return a.tag ? 1 : b.tag ? -1 : 0; } ).map( function ( s ) {
					return [ s.id, filament( s.filament_id ).name + ', ' + where( s ) + ', ' + g( s.grams ) + ( s.tag ? ' (has a sticker)' : '' ) ];
				} ), '' ) ) + '<p class="ypn-fl-acts"><button type="submit" class="ypn-btn ypn-btn--primary">It’s on this one</button></p></form>' : '' ) +
			( ! data.filaments.length ? '<section class="ypn-card"><h3 class="ypn-card__title">Add a spool</h3><p>What color is it? You have none yet.</p>' + act( 'new-color', 'Add a color', '', 'ypn-btn ypn-btn--primary' ) + '</section>' :
			'<form class="ypn-card ypn-fl-form" data-fl-form="add"' + ( code ? ' data-code="' + escAttr( code ) + '"' : '' ) + '><h3 class="ypn-card__title">Add a spool</h3>' +
			select( 'Filament', 'filament_id', filamentOptions( picked || last.filament_id ) ) +
			'<div class="ypn-fl-two">' + field( 'Filament on a full spool (g)', 'full', last.full ) + field( 'Left on it now (g)', 'grams', last.full ) + '</div>' +
			'<div class="ypn-fl-two">' + field( 'Empty spool weighs (g)', 'tare', last.tare ) + field( 'Price paid ($)', 'price', last.price || '' ) + '</div>' +
			'<div class="ypn-fl-two">' + select( 'Where it is', 'place', placeOptions( last.place ) ) + ( code ? '' : field( 'How many the same', 'count', 1, ' max="20"' ) ) + '</div>' +
			'<p class="ypn-muted">The empty spool’s weight is only for weighing on a scale. Most are 150 to 250 g.</p>' +
			'<p class="ypn-fl-acts"><button type="submit" class="ypn-btn ypn-btn--primary">Add spool</button></p></form>' );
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
		return back() + '<section class="ypn-card ypn-fl-hero">' + spoolDisc( s, 84 ) + '<div><h3>' + title( f ) + '</h3><p class="ypn-fl-big">' + g( s.grams ) + '</p><p class="ypn-muted">' + esc( where( s ) ) +
				( s.opened ? ' · opened ' + day( s.opened ) : '' ) + ( s.dried ? ' · dried ' + day( s.dried ) : '' ) + ( s.price ? ' · $' + s.price.toFixed( 2 ) : '' ) + '</p>' +
				( f.held ? '<p class="ypn-muted">Paid orders need ' + g( f.held ) + ' of this color.</p>' : '' ) + '</div></section>' +
			( gone ? '' : '<section class="ypn-card"><h3 class="ypn-card__title">Move it</h3><p class="ypn-fl-acts">' + link( 'load-' + s.id, 'Load in a printer', 'ypn-btn ypn-btn--primary' ) +
				data.settings.places.map( function ( p ) { return act( 'place', esc( p ), ' data-id="' + s.id + '" data-place="' + escAttr( p ) + '" aria-pressed="' + ( ! s.slot && s.place === p ) + '"', 'ypn-chip' + ( ! s.slot && s.place === p ? ' is-on' : '' ) ); } ).join( '' ) + '</p></section>' ) +
			'<form class="ypn-card ypn-fl-form" data-fl-form="weigh" data-id="' + s.id + '"><h3 class="ypn-card__title">' + ( gone ? 'Not empty after all?' : 'Weigh it' ) + '</h3><div class="ypn-fl-two">' + field( 'On the scale, spool and all (g)', 'gross', '', ' placeholder="' + ( null === s.grams ? '' : Math.round( s.grams + s.tare ) ) + '"' ) + field( 'Empty spool weighs (g)', 'tare', s.tare ) + '</div>' +
				'<p class="ypn-muted">Or type the filament left yourself:</p>' + field( 'Filament left (g)', 'grams', '' ) + '<p class="ypn-fl-acts"><button type="submit" class="ypn-btn ypn-btn--primary">Save weight</button></p></form>' +
			'<form class="ypn-card ypn-fl-form" data-fl-form="details" data-id="' + s.id + '"><h3 class="ypn-card__title">Details</h3>' + select( 'Filament', 'filament_id', filamentOptions( s.filament_id ) ) +
				'<div class="ypn-fl-two">' + field( 'Filament on a full spool (g)', 'full', s.full ) + field( 'Price paid ($)', 'price', s.price || '' ) + '</div>' +
				'<label class="ypn-fl-f"><span>Sticker code</span><input type="text" name="tag" maxlength="12" value="' + escAttr( s.tag ) + '" placeholder="None" autocapitalize="characters"></label>' +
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
				'<details><summary>Colors with their own</summary>' + data.filaments.filter( function ( f ) { return f.active; } ).map( function ( f ) {
					return '<label class="ypn-fl-row ypn-fl-row--form">' + dot( f.hex ) + '<div><b>' + title( f ) + '</b></div><input type="number" min="0" inputmode="numeric" data-own="' + f.id + '" data-was="' + ( f.own_reorder ? f.reorder_at : '' ) + '" value="' + ( f.own_reorder ? f.reorder_at : '' ) + '" placeholder="' + data.settings.reorder_at + '"></label>';
				} ).join( '' ) + '</details><p class="ypn-fl-acts"><button type="submit" class="ypn-btn">Save</button></p></form>';
	};

	/** The shop's colors: the ones with a spool on the list. Nothing else decides it. */
	screens.shop = function () {
		var selling = data.filaments.filter( function ( f ) { return f.for_sale; } );
		var none = data.filaments.filter( function ( f ) { return ! f.for_sale && f.active && ! f.tracked; } );
		var off = data.filaments.filter( function ( f ) { return ! f.for_sale && ( ! f.active || f.tracked ); } );
		var normal = selling.filter( function ( f ) { return ! f.wait_days; } ).length;
		function row( f, end ) {
			var text = [ f.brand, f.line ].filter( Boolean ).join( ' ' );
			var left = ! f.tracked ? '' : f.unknown ? plural( f.unknown, 'spool', 'spools' ) + ' not weighed' : g( Math.max( 0, f.free ) ) + ' free' + ( f.held ? ', ' + g( f.held ) + ' held for orders' : '' );
			return '<div class="ypn-fl-row ypn-fl-color">' + photo( f ) + '<div><b>' + esc( f.name ) + '</b><small>' + esc( text ) + ( f.extra_charge ? ( text ? ' · ' : '' ) + '+$' + f.extra_charge.toFixed( 2 ) : '' ) + '</small>' + ( left ? '<small>' + left + '</small>' : '' ) + '</div>' + end + act( 'edit-color', 'Edit', ' data-id="' + f.id + '" aria-label="Edit ' + escAttr( f.name ) + '"' ) + '</div>';
		}
		return back() + '<section class="ypn-card"><div class="ypn-fl-head"><h3 class="ypn-card__title">Shop colors</h3>' + act( 'new-color', 'Add a color', '', 'ypn-btn ypn-btn--primary' ) + '</div>' +
			( data.spools.length ? '<p class="ypn-muted">Shoppers can pick a color once it has a spool here. ' + normal + ' of ' + selling.length + ' ship at normal speed. A color that runs low, or out, can still be ordered with a longer wait. Free is what’s on your spools less what paid orders still need.</p>'
				: '<p class="ypn-fl-warn">No spools yet, so 3D prints can’t be ordered. A color goes on sale with its first spool.</p>' ) +
			'<form class="ypn-fl-form" data-fl-form="shop"><div class="ypn-fl-two">' + field( 'Longer wait below this much free (g)', 'cutoff', data.settings.cutoff ) + field( 'Extra business days', 'wait_days', data.settings.wait_days, ' max="30"' ) + '</div><p class="ypn-fl-acts"><button type="submit" class="ypn-btn">Save</button></p></form></section>' +
			'<section class="ypn-card"><h3 class="ypn-card__title">In the shop (' + selling.length + ')</h3>' + ( selling.map( function ( f ) {
				return row( f, waitPill( f ) + '<select data-fl-mode="' + f.id + '" aria-label="Wait for ' + escAttr( f.name ) + '">' + options( [ [ 'auto', 'Automatic' ], [ 'on', 'Always longer' ], [ 'off', 'Always normal' ] ], f.mode ) + '</select>' );
			} ).join( '' ) || '<p class="ypn-muted">Nothing. Shoppers can’t pick any color.</p>' ) + '</section>' +
			( none.length ? '<section class="ypn-card"><h3 class="ypn-card__title">Not in the shop: no spool (' + none.length + ')</h3>' + none.map( function ( f ) {
				return row( f, act( 'add-spool', 'Add spool', ' data-id="' + f.id + '"' ) );
			} ).join( '' ) + '</section>' : '' ) +
			( off.length ? '<section class="ypn-card"><h3 class="ypn-card__title">Not in the shop: switched off (' + off.length + ')</h3>' + off.map( function ( f ) { return row( f, '' ); } ).join( '' ) + '</section>' : '' );
	};

	screens.alerts = function () {
		return back() + '<form class="ypn-card" data-fl-form="alerts"><h3 class="ypn-card__title">Alerts</h3><p class="ypn-muted">These come to your phone like the store’s other alerts, between 7am and 9pm.</p>' +
			Object.keys( data.alerts ).map( function ( key ) {
				return '<label class="ypn-switch ypn-fl-switch"><input type="checkbox" name="' + key + '"' + ( data.settings.alerts[ key ] ? ' checked' : '' ) + '><i></i><span>' + esc( data.alerts[ key ] ) + '</span></label>';
			} ).join( '' ) +
			'<div class="ypn-fl-two">' + field( 'Reorder point for every color (g)', 'reorder_at', data.settings.reorder_at ) + field( 'Dry an open spool after (days)', 'dry_days', data.settings.dry_days ) + '</div>' +
			'<label class="ypn-fl-f"><span>Places you keep spools, one per line</span><textarea name="places" rows="4">' + esc( data.settings.places.join( '\n' ) ) + '</textarea></label>' +
			'<p class="ypn-fl-acts"><button type="submit" class="ypn-btn ypn-btn--primary">Save</button></p></form>';
	};

	screens.grams = function () {
		return back() + '<section class="ypn-card"><h3 class="ypn-card__title">Grams per print</h3><p class="ypn-muted">What one print uses of each part’s color, so paid orders can set it aside. Grey numbers are worked out from the 3D model. Type your slicer’s number to use that instead. YeffoVaults aren’t here: theirs is worked out from the slots each customer picks.</p></section>' +
			data.prints.map( function ( p ) {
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
	function yaml() {
		return '# configuration.yaml\nrest_command:\n  yeffo_filament:\n    url: "' + data.endpoint + '"\n    method: post\n    headers:\n      X-YP-Filament-Key: !secret yeffo_filament_key\n    content_type: "application/json"\n    payload: "{{ report | to_json }}"\n\nautomation yeffo_filament:\n' +
			data.printers.map( function ( p ) {
				var input = document.querySelector( '[data-prefix="' + p.id + '"]' );
				var e = 'sensor.' + ( input && /^[a-z0-9_]+$/.test( input.value ) ? input.value : p.id );
				return '  - id: yeffo_filament_' + p.id + '\n    alias: "Filament report: ' + p.name + '"\n    mode: queued\n    triggers:\n      - trigger: state\n        entity_id: ' + e + '_print_status\n      - trigger: time_pattern\n        minutes: "/5"\n    actions:\n      - action: rest_command.yeffo_filament\n        data:\n          report:\n            printer: ' + p.id +
					'\n            status: "{{ states(\'' + e + '_print_status\') }}"\n            name: "{{ states(\'' + e + '_task_name\') }}"\n            progress: "{{ states(\'' + e + '_print_progress\') }}"\n            weight: "{{ states(\'' + e + '_print_weight\') }}"\n            slots: "{{ dict(states.' + e + '_print_weight.attributes) | to_json if states.' + e + '_print_weight else \'{}\' }}"\n';
			} ).join( '' );
	}

	screens.printers = function () {
		return back() + '<section class="ypn-card"><h3 class="ypn-card__title">Printers</h3>' + data.printers.map( function ( p ) {
				return '<div class="ypn-fl-row"><div><b>' + esc( p.name ) + '</b><small>' + ( p.seen ? 'Last heard from ' + when( p.seen ) + ( p.status ? ', ' + esc( p.status ) : '' ) : 'Hasn’t reported yet' ) + '</small></div></div>';
			} ).join( '' ) + '<p class="ypn-muted">' + ( data.connected ? 'Grams come off your spools as prints finish.' : 'Until a printer reports, pressing Printed on an order takes its grams off your spools.' ) + '</p></section>' +
			'<section class="ypn-card"><h3 class="ypn-card__title">Connect your home server</h3><p>Home Assistant, with its Bambu Lab integration, tells this page what each print used. Your printers stay on Bambu’s cloud.</p>' +
			'<h4>1. Key</h4>' + ( newKey ? '<p>Put this in Home Assistant’s <code>secrets.yaml</code>. It’s shown once.</p><pre class="ypn-fl-code">yeffo_filament_key: "' + esc( newKey ) + '"</pre>' + act( 'copy', 'Copy', ' data-text="' + escAttr( 'yeffo_filament_key: "' + newKey + '"' ) + '"' )
				: '<p class="ypn-muted">' + ( data.has_key ? 'A key is set. Making a new one stops the old one.' : 'It can only report prints, nothing else.' ) + '</p>' + act( 'key', data.has_key ? 'Make a new key' : 'Make a key' ) ) +
			'<h4>2. Settings</h4><p class="ypn-muted">The name each printer’s sensors start with in Home Assistant:</p><div class="ypn-fl-two">' + data.printers.map( function ( p ) {
				return '<label class="ypn-fl-f"><span>' + esc( p.name ) + '</span><input type="text" data-prefix="' + p.id + '" value="' + p.id + '" autocapitalize="off" spellcheck="false"></label>';
			} ).join( '' ) + '</div><p class="ypn-muted">Paste this in <code>configuration.yaml</code> and restart Home Assistant.</p><pre class="ypn-fl-code" data-fl-yaml></pre>' + act( 'copy-yaml', 'Copy' ) + '</section>';
	};

	/* ---------- One view for all of them ---------- */

	YP.views.filament = function ( view, sub ) {
		var undo = null;
		var typed = false;
		var last = null; // The load just made, redrawn after "where did it go".
		var parts = /^([a-z]*)(?:-(.+))?$/.exec( sub ) || [ '', '', '' ];
		var name = screens[ parts[ 1 ] ] || 'tap' === parts[ 1 ] ? parts[ 1 ] : '';

		function draw() {
			if ( document.body.contains( view ) ) {
				view.innerHTML = '<div class="ypn-fl">' + ( last ? loadedHtml( last ) : screens[ name ]( parts[ 2 ], view ) ) + '</div>';
				drawYaml();
			}
		}

		function drawYaml() {
			var pre = view.querySelector( '[data-fl-yaml]' );
			if ( pre ) {
				pre.textContent = yaml();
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

		function copy( button, text ) {
			( navigator.clipboard ? navigator.clipboard.writeText( text ) : Promise.reject() ).then( function () {
				var label = button.textContent;
				button.textContent = 'Copied';
				setTimeout( function () { button.textContent = label; }, 1500 );
			} ).catch( function () { window.prompt( 'Copy this:', text ); } );
		}

		/** Opens the color editor (views/filament-colors.js), then gets the tracker again. */
		function editColor( button, id, then ) {
			run( button, YP.editFilament( id, function ( saved ) {
				run( null, YP.request( base ).then( function ( d ) { data = d; } ), function () {
					if ( then ) {
						then( saved.id );
					} else {
						var at = window.scrollY;
						draw();
						window.scrollTo( 0, at );
					}
				} );
			} ), function () {
				if ( button ) {
					button.disabled = false;
				}
			} );
		}

		/** Under the others, so grams already typed stay. */
		function addStartRow( id ) {
			var rows = view.querySelector( '[data-start-rows]' );
			if ( rows ) {
				rows.insertAdjacentHTML( 'beforeend', startRow( filament( id ) ) );
				rows.lastElementChild.querySelector( 'input' ).focus();
			} else {
				draw();
			}
		}

		function addSpool( id ) {
			picked = id;
			if ( 'add' === name ) {
				var list = view.querySelector( '[data-fl-form="add"] [name="filament_id"]' );
				if ( list ) {
					list.innerHTML = filamentOptions( id );
				} else {
					draw();
				}
			} else {
				go( 'add' );
			}
		}

		var clicks = {
			// A color with no spool isn't sold, so its spool comes next. The start form lists it itself.
			'new-color': function ( b ) { editColor( b, 0, 'start' === name ? addStartRow : addSpool ); },
			'edit-color': function ( b ) { editColor( b, +b.getAttribute( 'data-id' ) ); },
			'add-spool': function ( b ) { addSpool( +b.getAttribute( 'data-id' ) ); },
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
			'undo-load': function ( b ) { run( b, post( 'undo-load', undo ), function () { last = null; go( '' ); } ); },
			ordered: function ( b ) { run( b, post( 'ordered', { id: +b.getAttribute( 'data-id' ), qty: +b.parentNode.querySelector( '[data-qty]' ).value || 1 } ) ); },
			'not-ordered': function ( b ) { run( b, post( 'ordered', { id: +b.getAttribute( 'data-id' ), qty: 0 } ) ); },
			codes: function ( b ) { run( b, post( 'codes', { count: 10 } ), function ( made ) { codes = codes.concat( made ); draw(); } ); },
			key: function ( b ) {
				if ( ! data.has_key || window.confirm( 'The old key stops working right away. Make a new one?' ) ) {
					run( b, post( 'key' ), function ( key ) { newKey = key; draw(); } );
				}
			},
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
			if ( 'filament_id' === e.target.name && 'new' === e.target.value ) {
				var list = e.target;
				var was = list.getAttribute( 'data-was' ) || ( list.querySelector( '[selected]' ) || list.options[ 0 ] ).value;
				list.value = was;
				editColor( null, 0, function ( id ) {
					list.innerHTML = filamentOptions( id );
					list.setAttribute( 'data-was', id );
				} );
			} else if ( 'filament_id' === e.target.name ) {
				e.target.setAttribute( 'data-was', e.target.value );
			}
			if ( e.target.hasAttribute( 'data-fl-mode' ) ) {
				run( e.target, post( 'filament', { id: +e.target.getAttribute( 'data-fl-mode' ), mode: e.target.value } ) );
			}
		} );

		view.addEventListener( 'input', function ( e ) {
			typed = true;
			if ( e.target.hasAttribute( 'data-prefix' ) ) {
				drawYaml();
			}
		} );

		/** One request after another: each answer has to be the newest. */
		function each( list, step ) {
			return list.reduce( function ( chain, one ) { return chain.then( function () { return step( one ); } ); }, Promise.resolve() );
		}

		var forms = {
			add: function ( f, v ) {
				var count = Math.max( 1, Math.min( 20, parseInt( v.count, 10 ) || 1 ) );
				var id = 0;
				v.tag = f.getAttribute( 'data-code' ) || '';
				picked = 0;
				return each( new Array( count ).fill( v ), function ( one ) { return post( 'save', one ).then( function ( made ) { id = made; } ); } )
					.then( function () { go( 1 === count ? 'spool-' + id : '' ); } );
			},
			start: function ( f ) {
				var rows = Array.prototype.filter.call( f.querySelectorAll( '[data-filament]' ), function ( row ) { return '' !== row.querySelector( '[data-start-grams]' ).value; } );
				return each( rows, function ( row ) {
					var grams = +row.querySelector( '[data-start-grams]' ).value;
					var place = row.querySelector( '[data-start-place]' ).value;
					return post( 'save', { filament_id: +row.getAttribute( 'data-filament' ), grams: grams, full: Math.max( 1000, grams ), tare: 200, place: '@' === place.charAt( 0 ) ? '' : place } ).then( function ( id ) {
						return '@' === place.charAt( 0 ) ? post( 'load', { id: id, slot: place.slice( 1 ) } ) : null;
					} );
				} ).then( function () { go( '' ); } );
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
			shop: function ( f, v ) { return post( 'settings', v ).then( draw ); },
			alerts: function ( f, v ) {
				var alerts = {};
				Object.keys( data.alerts ).forEach( function ( key ) { alerts[ key ] = f.elements[ key ].checked; } );
				return post( 'settings', { alerts: alerts, reorder_at: v.reorder_at, dry_days: v.dry_days, places: v.places.split( '\n' ) } ).then( draw );
			},
			'reorder-at': function ( f, v ) {
				var own = Array.prototype.filter.call( f.querySelectorAll( '[data-own]' ), function ( input ) { return input.value !== input.getAttribute( 'data-was' ); } )
					.map( function ( input ) { return { id: +input.getAttribute( 'data-own' ), reorder_at: input.value }; } );
				return post( 'settings', { reorder_at: v.reorder_at } ).then( function () { return each( own, function ( one ) { return post( 'filament', one ); } ); } ).then( draw );
			},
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
			view.innerHTML = '<div class="ypn-card"><p>' + esc( error.message ) + '</p>' + link( '', 'All spools' ) + '</div>';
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
