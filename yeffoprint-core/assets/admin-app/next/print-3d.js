/**
 * Print floor › 3D prints (#/print-3d): every paid 3D print still to make,
 * with everything it takes in one place: its print file, the filament it
 * uses and where those spools are, what the printers are doing, and Printed.
 * The station app's 3D Print tab opens this screen.
 *
 * Data: admin/filament?jobs=1 (YeffoPrint_Print_Jobs). The print file block is
 * YP.vaultHtml (vault.js), the filament parts are YP.filamentKit (filament.js).
 */
( function () {
	'use strict';

	var YP = window.YPAdminApp;
	if ( ! YP || ! YP.filamentKit ) {
		return;
	}

	var kit = YP.filamentKit;
	var esc = YP.escapeHtml;
	var escAttr = YP.escapeAttr;
	var REFRESH = 60000;

	function link( href, label, cls ) {
		return '<a class="' + ( cls || 'ypn-btn' ) + '" href="#/' + href + '">' + label + '</a>';
	}

	function day( iso ) {
		return new Date( iso ).toLocaleString( 'en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' } );
	}

	function act( name, label, job, item, cls ) {
		return '<button type="button" class="' + ( cls || 'ypn-btn' ) + '" data-p3="' + name + '" data-order="' + job.order_id + '" data-remake="' + escAttr( job.remake ) + '"' + ( item ? ' data-item="' + item.id + '"' : '' ) + '>' + label + '</button>';
	}

	function dueHtml( job ) {
		var p = job.promise;
		if ( ! p || ! p.ship_label ) {
			return '';
		}
		return '<span class="ypn-muted">Ships by ' + esc( p.ship_label ) + '</span>' + ( 'late' === p.risk ? ' <span class="ypn-pill ypn-pill--red">Late</span>' : 'at_risk' === p.risk ? ' <span class="ypn-pill ypn-pill--yel">At risk</span>' : '' );
	}

	/** One color: how much, and the spool to use. Loaded spools first. */
	function needHtml( need ) {
		var spools = kit.spoolsOf( need.id ).sort( function ( a, b ) { return ( b.slot ? 1 : 0 ) - ( a.slot ? 1 : 0 ); } );
		var known = spools.length && spools.every( function ( s ) { return null !== s.grams; } );
		var left = spools.reduce( function ( sum, s ) { return sum + ( s.grams || 0 ); }, 0 );
		var place = ! spools.length ? '<span class="ypn-fl-warn">No spool of it</span>'
			: spools.slice( 0, 2 ).map( function ( s ) { return ( s.slot ? '<b class="ypn-p3__in">' : '<span>' ) + esc( kit.where( s ) ) + ( s.slot ? '</b>' : '</span>' ); } ).join( ', ' );
		return '<li>' + kit.dot( need.hex ) + '<span><b>' + esc( need.name ) + '</b>' + ( need.grams ? ' ' + kit.grams( need.grams ) : '' ) + '<small>' + place +
			( known && need.grams > left ? ' <span class="ypn-fl-warn">Only ' + kit.grams( left ) + ' left</span>' : '' ) + '</small></span></li>';
	}

	/** What the customer picked, for a print the site has no file for. */
	function picksHtml( item ) {
		var rows = item.colors.map( function ( c ) { return [ c.part, esc( c.name ) ]; } );
		if ( item.plate ) {
			rows.push( [ 'Plate', esc( item.plate ) ] );
		}
		if ( item.text ) {
			rows.push( [ 'Text', '“' + esc( item.text ) + '”' + ( item.text_color ? ' in ' + esc( item.text_color ) : '' ) ] );
		}
		if ( item.image_url ) {
			rows.push( [ 'Image', '<a href="' + escAttr( item.image_url ) + '" target="_blank" rel="noopener">Open it</a>' + ( item.image_color ? ' in ' + esc( item.image_color ) : '' ) ] );
		}
		return ( rows.length ? '<dl class="ypn-p3__picks">' + rows.map( function ( r ) { return '<div><dt>' + esc( r[ 0 ] ) + '</dt><dd>' + r[ 1 ] + '</dd></div>'; } ).join( '' ) + '</dl>' : '' ) +
			'<p class="ypn-muted">The site doesn’t make a file for this one. Open your own in Bambu Studio.</p>';
	}

	function itemHtml( job, item ) {
		var title = '<h4>' + esc( item.name ) + ( item.quantity > 1 ? ' <span class="ypn-pill ypn-pill--mag">Make ' + item.quantity + '</span>' : '' ) + '</h4>' + ( item.size ? '<p class="ypn-muted">' + esc( item.size ) + '</p>' : '' );
		var thumb = '<div class="ypn-p3__thumb">' + ( item.thumb ? '<img src="' + escAttr( item.thumb ) + '" alt="" loading="lazy">' : '' ) + '</div>';
		if ( item.printed ) {
			return '<div class="ypn-p3__item is-done">' + thumb + '<div>' + title + '<p class="ypn-fl-acts"><span class="ypn-pill ypn-pill--grn">Printed ' + day( item.printed ) + '</span>' + act( 'undo', 'Undo', job, item, 'ypn-more' ) + '</p></div></div>';
		}
		return '<div class="ypn-p3__item">' + thumb + '<div class="ypn-p3__main">' + title +
				( item.vault || item.bins || item.scan || item.kit || item.cover ? YP.vaultHtml( item, job.number, job.order_id ) : picksHtml( item ) ) + '</div>' +
			'<div class="ypn-p3__side"><ul>' + item.needs.map( needHtml ).join( '' ) + '</ul>' +
				( item.missing.length ? '<p class="ypn-fl-warn">No grams set for ' + esc( item.missing.join( ', ' ) ) + '. ' + kit.link( 'grams', 'Set them', 'ypn-more' ) + '</p>' : '' ) +
				( job.remake ? '' : '<div class="ypn-fl-acts">' + ( item.started
					? '<span class="ypn-pill ypn-pill--yel">Printing since ' + day( item.started ) + '</span>' + act( 'stop', 'Not printing', job, item, 'ypn-more' )
					: act( 'start', 'I started it', job, item ) ) + act( 'printed', 'Printed', job, item, 'ypn-btn ypn-btn--primary' ) + '</div>' ) +
			'</div></div>';
	}

	function jobHtml( job ) {
		var others = job.others ? 'Also ' + ( job.remake ? 'in this remake' : 'on this order' ) + ': ' + job.others + ( 1 === job.others ? ' other item' : ' other items' ) : '';
		return '<section class="ypn-card ypn-p3__job"><div class="ypn-p3__head">' +
				'<div><h3><a href="#/order/' + job.order_id + '">' + esc( ( /^\d+$/.test( job.number ) ? '#' : '' ) + job.number ) + '</a> <span>' + esc( job.customer ) + '</span></h3>' +
				'<p>' + ( job.express ? '<span class="ypn-tag-express">EXPRESS</span> ' : '' ) + '<span class="ypn-pill">' + esc( job.status ) + '</span> ' + dueHtml( job ) + ( others ? ' <span class="ypn-muted">' + others + '</span>' : '' ) + '</p></div>' +
				( job.remake ? ( job.others ? link( 'order/' + job.order_id, 'Open remake' ) : act( 'remake-printed', 'Printed', job, null, 'ypn-btn ypn-btn--primary' ) ) : '' ) +
			'</div>' +
			( job.note ? '<p class="ypn-op__note">' + esc( job.note ) + '</p>' : '' ) +
			job.items.map( function ( item ) { return itemHtml( job, item ); } ).join( '' ) + '</section>';
	}

	function doneHtml( job ) {
		return '<div class="ypn-fl-row"><div><b><a href="#/order/' + job.order_id + '">' + esc( ( /^\d+$/.test( job.number ) ? '#' : '' ) + job.number ) + '</a> ' + esc( job.customer ) + '</b>' +
			'<small>' + job.items.map( function ( i ) { return ( i.quantity > 1 ? i.quantity + ' x ' : '' ) + esc( i.name ) + ' ' + act( 'undo', 'Undo', job, i, 'ypn-more' ); } ).join( ', ' ) + '</small></div>' +
			'<span class="ypn-pill">' + esc( job.status ) + '</span><span class="ypn-fl-acts">' + link( 'pack/' + job.order_id, 'Pack', 'ypn-btn ypn-btn--primary' ) + link( 'ship/' + job.order_id, 'Buy label' ) + '</span></div>';
	}

	YP.views[ 'print-3d' ] = function ( view ) {
		var data = null;
		var busy = false;

		function draw() {
			var open = data.jobs.filter( function ( j ) { return ! j.done; } );
			var done = data.jobs.filter( function ( j ) { return j.done; } );
			var pieces = 0;
			open.forEach( function ( j ) { j.items.forEach( function ( i ) { pieces += i.printed ? 0 : i.quantity; } ); } );
			var soon = kit.needsOrder().length;
			view.innerHTML = '<div class="ypn-fl ypn-p3">' +
				'<div class="ypn-fl-head"><p class="ypn-muted">' + ( open.length ? pieces + ( 1 === pieces ? ' print' : ' prints' ) + ' to make on ' + open.length + ( 1 === open.length ? ' order' : ' orders' ) : 'Nothing to print' ) + '</p>' +
					'<div class="ypn-fl-acts">' + kit.link( '', 'Filament' ) + kit.link( 'reorder', 'Reorder list' + ( soon ? ' (' + soon + ')' : '' ) ) + kit.link( 'add', 'Add a spool' ) + '</div></div>' +
				kit.shorts() +
				( data.unknown.length ? '<div class="ypn-card ypn-fl-alert"><div><b>' + ( 1 === data.unknown.length ? 'One print needs its spool picked' : data.unknown.length + ' prints need their spool picked' ) + '</b><small>The printer didn’t say which spool it used.</small></div>' + kit.link( '', 'Pick' ) + '</div>' : '' ) +
				kit.printers() +
				( open.length ? open.map( jobHtml ).join( '' ) : '<section class="ypn-card"><p class="ypn-muted">No 3D prints waiting. New ones show up here as soon as they’re paid.</p></section>' ) +
				( done.length ? '<section class="ypn-card"><h3 class="ypn-card__title">Printed, not shipped yet</h3>' + done.map( doneHtml ).join( '' ) + '</section>' : '' ) +
			'</div>';
		}

		function show( d ) {
			data = d;
			if ( document.body.contains( view ) ) {
				draw();
			}
		}

		view.addEventListener( 'click', function ( e ) {
			var b = e.target.closest( '[data-p3]' );
			if ( ! b || busy ) {
				return;
			}
			var kind = b.getAttribute( 'data-p3' );
			var body = { order: +b.getAttribute( 'data-order' ), item: +b.getAttribute( 'data-item' ), remake: b.getAttribute( 'data-remake' ) };
			var action = { start: 'start', stop: 'start', undo: 'undo-printed' }[ kind ] || kind;
			body.on = 'start' === kind;
			// No printer reports what it used yet: Printed takes the grams off the spools.
			body.take = ! data.connected;
			busy = b.disabled = true;
			kit.post( action, body ).then( show ).catch( function ( error ) {
				b.disabled = false;
				window.alert( error.message );
			} ).then( function () { busy = false; } );
		} );

		/** Leave the page alone while a file is being made, or its instructions are open. */
		function inUse() {
			return busy || document.hidden || view.contains( document.activeElement ) || !! view.querySelector( '[data-ypn-vault-file]:disabled, [data-ypn-vault-out]:not(:empty), .is-busy' );
		}
		var timer = setInterval( function () {
			if ( ! document.body.contains( view ) ) {
				clearInterval( timer );
			} else if ( data && ! inUse() ) {
				kit.load().then( function ( d ) {
					if ( ! inUse() ) {
						show( d );
					}
				} ).catch( function () {} );
			}
		}, REFRESH );

		view.innerHTML = '<p class="ypn-muted">Loading…</p>';
		kit.load().then( show ).catch( function ( error ) {
			view.innerHTML = '<div class="ypn-card"><p>' + esc( error.message ) + '</p></div>';
		} );
	};
}() );
