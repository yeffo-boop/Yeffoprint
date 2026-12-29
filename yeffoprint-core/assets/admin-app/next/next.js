/**
 * The redesigned admin app's own screens ("YeffoDesign (new)",
 * class-admin-app.php). app.js builds this page's shell (top tabs, phone
 * tab bar, sub-tabs) and still runs every existing screen and the order
 * window; this file adds what is new:
 *
 * - Today's revenue/order tiles above the existing dashboard panels.
 * - Orders → Production board (`#/production`, `#/production/{id}`
 *   opens that order): every open order in a column by stage. Dragging
 *   a paid card onto In production (or its Mark in production button, for orders with no labels)
 *   uses the same send-to-printer endpoint as the dashboard.
 * - Catalog, Customers and Settings overview hubs, with the Settings
 *   hub's quick switches and this phone's install + alerts setup.
 * - A progress tracker and quick actions at the top of the order window.
 *
 * Data: /admin/next/* (class-admin-next-controller.php) plus the
 * endpoints the existing screens already use.
 */

( function () {
	'use strict';

	var YP = window.YPAdminApp;
	if ( ! YP || typeof yeffoprintAdminApp === 'undefined' || 'next' !== yeffoprintAdminApp.shell ) {
		return;
	}

	var api = function ( path ) { return yeffoprintAdminApp.restUrl + path; };
	var esc = YP.escapeHtml;
	var escAttr = YP.escapeAttr;
	YP.next = YP.next || {};

	function money( value, symbol ) {
		return ( symbol || '$' ) + Number( value || 0 ).toLocaleString( 'en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 } );
	}

	function ago( iso ) {
		if ( ! iso ) {
			return '';
		}
		var minutes = Math.max( 0, Math.round( ( Date.now() - new Date( iso ).getTime() ) / 60000 ) );
		if ( minutes < 60 ) {
			return minutes + 'm';
		}
		var hours = Math.round( minutes / 60 );
		return hours < 48 ? hours + 'h' : Math.round( hours / 24 ) + 'd';
	}

	function isStandalone() {
		return window.navigator.standalone === true || ( window.matchMedia && window.matchMedia( '(display-mode: standalone)' ).matches );
	}

	function isIos() {
		return /iphone|ipad|ipod/i.test( window.navigator.userAgent ) || ( 'MacIntel' === window.navigator.platform && window.navigator.maxTouchPoints > 1 );
	}

	// Lets the board refresh after the order window closes (a status,
	// payment or label may have changed in it).
	var closeDrawer = YP.closeDrawer;
	// Confirm dialogs are skipped: closing one (OK or Cancel) used to reload
	// the order page mid-action, wiping a half-typed note and racing deletes.
	YP.closeDrawer = function ( drawerEl ) {
		closeDrawer( drawerEl );
		if ( drawerEl && drawerEl.classList && drawerEl.classList.contains( 'yp-drawer--confirm' ) ) {
			return;
		}
		document.dispatchEvent( new CustomEvent( 'ypn:drawer-closed' ) );
	};

	// The service worker only shows push alerts (next/sw.js); registering
	// it early means alerts keep working without reopening Settings.
	if ( 'serviceWorker' in navigator && yeffoprintAdminApp.swUrl ) {
		navigator.serviceWorker.register( yeffoprintAdminApp.swUrl, { scope: yeffoprintAdminApp.swScope } ).catch( function () {} );
	}

	/* ---------- Today ---------- */

	YP.next.today = function ( el ) {
		el.innerHTML = '<div class="ypn-kpis"><div class="ypn-card ypn-kpi ypn-kpi--main"><span class="ypn-kpi__label">Revenue today</span><span class="ypn-kpi__value">&hellip;</span></div></div>';

		if ( ! isStandalone() && isIos() ) {
			el.insertAdjacentHTML( 'afterbegin',
				'<a class="ypn-banner" href="#/store">' +
					'<b>Put YeffoDesign on your Home Screen</b>' +
					'<span>Get an alert on your phone for every new order. Set it up in Settings.</span>' +
				'</a>'
			);
		}

		el.insertAdjacentHTML( 'beforeend',
			'<div class="ypn-today">' +
				'<section class="ypn-card ypn-queue"><h3 class="ypn-card__title">Up next <span data-ypn-queue-count></span></h3><div data-ypn-queue><p class="yp-field__hint">Loading&hellip;</p></div></section>' +
				'<div class="ypn-today__side">' +
					'<section class="ypn-card ypn-ship"><h3 class="ypn-card__title">Ship today <span data-ypn-ship-count></span></h3><div data-ypn-ship><p class="yp-field__hint">Loading&hellip;</p></div></section>' +
					// Admin rebuild step 2 (owner 2026-12-18): things people sent
					// (disputes, label changes, emailed orders, messages) sit in
					// their own Inbox instead of mixed into the work list.
					'<section class="ypn-card ypn-inbox"><h3 class="ypn-card__title">Inbox <span data-ypn-inbox-count></span></h3><div data-ypn-inbox><p class="yp-field__hint">Loading&hellip;</p></div></section>' +
				'</div>' +
			'</div>' +
			'<section class="ypn-card ypn-payouts" data-ypn-payouts><h3 class="ypn-card__title">Payouts</h3><p class="yp-field__hint">Loading&hellip;</p></section>'
		);
		loadPayouts( el.querySelector( '[data-ypn-payouts]' ), false );
		todayEl = el;
		todayBoard = null;
		todayProblems = [];
		loadToday();

		YP.request( api( 'admin/next/stats' ) ).then( function ( stats ) {
			var symbol = stats.currency_symbol;
			var change = stats.revenue_last_week > 0
				? Math.round( ( stats.revenue_today - stats.revenue_last_week ) / stats.revenue_last_week * 100 )
				: null;
			var max = Math.max.apply( null, stats.days.map( function ( d ) { return d.revenue; } ).concat( [ 1 ] ) );
			var points = stats.days.map( function ( d, i ) {
				return ( i * ( 300 / ( stats.days.length - 1 ) ) ).toFixed( 1 ) + ',' + ( 56 - d.revenue / max * 48 ).toFixed( 1 );
			} ).join( ' ' );

			el.querySelector( '.ypn-kpis' ).innerHTML =
				'<div class="ypn-card ypn-kpi ypn-kpi--main">' +
					'<span class="ypn-kpi__label">Revenue today</span>' +
					'<span class="ypn-kpi__value">' + esc( money( stats.revenue_today, symbol ) ) + '</span>' +
					( null === change
						? '<span class="ypn-kpi__note">' + esc( money( stats.revenue_7_days, symbol ) ) + ' this week</span>'
						: '<span class="ypn-kpi__note ' + ( change >= 0 ? 'is-up' : 'is-down' ) + '">' + ( change >= 0 ? '▲ ' : '▼ ' ) + Math.abs( change ) + '% vs last ' + new Date().toLocaleDateString( undefined, { weekday: 'long' } ) + '</span>' ) +
					'<svg class="ypn-spark" viewBox="0 0 300 60" preserveAspectRatio="none" aria-hidden="true"><polygon points="0,60 ' + points + ' 300,60" /><polyline points="' + points + '" /></svg>' +
				'</div>' +
				'<div class="ypn-card ypn-kpi"><span class="ypn-kpi__label">Orders today</span><span class="ypn-kpi__value">' + esc( String( stats.orders_today ) ) + '</span><span class="ypn-kpi__note">paid or waiting</span></div>' +
				'<a class="ypn-card ypn-kpi" href="#/production"><span class="ypn-kpi__label">In production</span><span class="ypn-kpi__value">' + esc( String( stats.in_production ) ) + '</span><span class="ypn-kpi__note">open the board &rarr;</span></a>' +
				'<div class="ypn-card ypn-kpi"><span class="ypn-kpi__label">Last 7 days</span><span class="ypn-kpi__value">' + esc( money( stats.revenue_7_days, symbol ) ) + '</span><span class="ypn-kpi__note">paid orders</span></div>';
		} ).catch( function ( error ) {
			el.querySelector( '.ypn-kpis' ).innerHTML = '<p class="yp-form__error">Couldn’t load today’s numbers: ' + esc( error.message ) + '</p>';
		} );
	};

	/* ---------- Today: Payouts (WooPayments balance + payouts) ---------- */

	var PAYOUT_STATUS = {
		pending: [ 'Scheduled', 'ypn-pill--yel' ],
		in_transit: [ 'On the way', 'ypn-pill--cy' ],
		paid: [ 'Paid', 'ypn-pill--grn' ],
		failed: [ 'Failed', 'ypn-pill--red' ],
		canceled: [ 'Canceled', '' ]
	};

	function payoutDay( iso ) {
		var d = iso ? new Date( iso ) : null;
		return d && ! isNaN( d.getTime() ) ? d.toLocaleDateString( undefined, { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' } ) : '—';
	}

	function payoutTile( label, value, note, extra ) {
		return '<div class="ypn-payouts__tile' + ( extra || '' ) + '">' +
			'<span class="ypn-payouts__label">' + esc( label ) + '</span>' +
			'<span class="ypn-payouts__value">' + esc( value ) + '</span>' +
			'<span class="ypn-payouts__note">' + esc( note ) + '</span>' +
		'</div>';
	}

	// Money › Payouts (admin rebuild step 6): the same card as Home, on its own page.
	YP.views.payouts = function ( viewEl ) {
		viewEl.innerHTML = '<section class="ypn-card ypn-payouts" data-ypn-payouts><h3 class="ypn-card__title">Payouts</h3><p class="yp-field__hint">Loading&hellip;</p></section>';
		loadPayouts( viewEl.querySelector( '[data-ypn-payouts]' ), false );
	};

	function loadPayouts( card, refresh ) {
		YP.request( api( 'admin/next/payouts' + ( refresh ? '?refresh=1' : '' ) ) ).then( function ( data ) {
			if ( document.body.contains( card ) ) {
				drawPayouts( card, data );
			}
		} ).catch( function ( error ) {
			if ( document.body.contains( card ) ) {
				card.innerHTML = '<h3 class="ypn-card__title">Payouts</h3><p class="yp-form__error">Couldn’t load payouts: ' + esc( error.message ) + '</p>';
			}
		} );
	}

	function drawPayouts( card, data ) {
		var wc = data.woopayments || {};
		var symbol = data.currency_symbol;
		var head = '<h3 class="ypn-card__title">Payouts' +
			( wc.manage_url ? '<a class="ypn-more" href="' + escAttr( wc.manage_url ) + '">Open in WooPayments &rarr;</a>' : '' ) +
		'</h3>';
		var body;

		if ( ! wc.connected ) {
			body = '<div class="ypn-empty"><b>Payouts aren’t available</b>' + esc( wc.error || 'WooPayments didn’t answer.' ) + '</div>';
		} else {
			var next = wc.next;
			var last = wc.last_paid;
			var nextTile = next
				? payoutTile( 'Next payout', money( next.amount, symbol ), ( 'in_transit' === next.status ? 'On the way, ' : 'Scheduled for ' ) + payoutDay( next.date ) + ( wc.bank ? ' · ' + wc.bank : '' ), ' is-next' )
				: payoutTile( 'Next payout', money( wc.available, symbol ), wc.available > 0 ? 'Goes out on the next payout' + ( wc.bank ? ' · ' + wc.bank : '' ) : 'Nothing ready to pay out yet', ' is-next' );

			var rows = ( wc.payouts || [] ).map( function ( p ) {
				var st = PAYOUT_STATUS[ p.status ] || [ p.status, '' ];
				var label = 'withdrawal' === p.type ? ( 'paid' === p.status ? 'Deducted' : 'Withdrawal' ) : st[ 0 ];
				return '<tr>' +
					'<td>' + ( p.url ? '<a href="' + escAttr( p.url ) + '">' + esc( payoutDay( p.date ) ) + '</a>' : esc( payoutDay( p.date ) ) ) + '</td>' +
					'<td><span class="ypn-pill ' + st[ 1 ] + '">' + esc( label ) + '</span></td>' +
					'<td class="ypn-payouts__amt">' + ( 'withdrawal' === p.type ? '−' : '' ) + esc( money( p.amount, symbol ) ) + '</td>' +
				'</tr>';
			} ).join( '' );

			body =
				'<p class="ypn-payouts__sub">Card, Klarna, Afterpay and Affirm money from WooPayments' + ( wc.schedule ? ' · ' + esc( wc.schedule ) : '' ) + '. ' +
					'<button type="button" class="ypn-link" data-ypn-payouts-refresh>Refresh</button></p>' +
				'<div class="ypn-payouts__tiles">' +
					nextTile +
					payoutTile( 'Available', money( wc.available, symbol ), 'Ready for the next payout' ) +
					payoutTile( 'Pending', money( wc.pending, symbol ), 'Still clearing from recent sales' ) +
					payoutTile( 'Last payout', last ? money( last.amount, symbol ) : '—', last ? 'Paid ' + payoutDay( last.date ) : 'No payouts yet' ) +
				'</div>';
		}

		var other = ( data.other || [] );
		var otherRows = other.map( function ( o ) {
			return '<tr><td><span class="ypn-payouts__dot is-' + escAttr( o.id ) + '"></span>' + esc( o.label ) + ( o.orders ? ' <span class="ypn-muted">· ' + o.orders + ( 1 === o.orders ? ' order' : ' orders' ) + '</span>' : '' ) + '</td><td class="ypn-payouts__amt">' + esc( money( o.total, symbol ) ) + '</td></tr>';
		} ).join( '' );

		card.innerHTML = head + body +
			'<div class="ypn-payouts__grid">' +
				( wc.connected
					? '<div><h4 class="ypn-payouts__h">Recent payouts</h4>' +
						( rows ? '<table class="ypn-payouts__table">' + rows + '</table>' : '<p class="ypn-muted">No payouts yet.</p>' ) +
					'</div>'
					: '' ) +
				'<div><h4 class="ypn-payouts__h">Other money in, last ' + esc( String( data.other_days || 7 ) ) + ' days</h4>' +
					'<table class="ypn-payouts__table">' + otherRows + '</table>' +
					'<p class="ypn-payouts__foot">These go straight to you, so there’s no payout to track.</p>' +
				'</div>' +
			'</div>';

		var refresh = card.querySelector( '[data-ypn-payouts-refresh]' );
		if ( refresh ) {
			refresh.addEventListener( 'click', function () {
				refresh.disabled = true;
				refresh.textContent = 'Refreshing…';
				loadPayouts( card, true );
			} );
		}
	}

	/* ---------- Today: Your queue + Ship today ---------- */

	var todayEl = null;
	var todayBoard = null;
	var todayRemakes = []; // Remakes waiting to print or ship (board endpoint 'remakes').
	var todayProblems = [];

	// Bar color and order of each kind of queue item, most urgent first.
	var QUEUE_KINDS = {
		problem: { rank: 0, color: '#dc2626' },
		dispute: { rank: 0, color: '#dc2626' },
		express: { rank: 0, color: '#141414' },
		proof: { rank: 1, color: 'var(--ypn-mag)' },
		ready: { rank: 2, color: '#7c3aed' },
		cured: { rank: 2, color: '#5b3fb8' },
		remake: { rank: 2, color: '#b91c1c' },
		approval: { rank: 3, color: 'var(--ypn-yel)' },
		unpaid: { rank: 4, color: '#9a9aa0' },
		emailorder: { rank: 1, color: 'var(--ypn-cy, #00AEEF)' },
		change: { rank: 1, color: 'var(--ypn-mag)' },
		message: { rank: 5, color: 'var(--ypn-cy, #00AEEF)' }
	};

	// Queue kinds that show in the Inbox card instead of Up next.
	var INBOX_KINDS = [ 'dispute', 'change', 'emailorder', 'message' ];

	var todayDisputes = [];
	var todayMessages = 0;
	var todayEmailOrders = 0; // Forwarded order emails waiting to be checked (views/email-orders.js).
	var todayDueDays  = 0; // Settings › General "Order due date (days)": older open orders float up as late.

	// Disputes waiting on an answer and unread website messages join the
	// queue. Both are optional extras: a failure just leaves them out.
	function loadTodayExtras() {
		YP.request( api( 'admin/disputes' ) ).then( function ( data ) {
			todayDisputes = ( data.disputes || [] ).filter( function ( d ) { return d.needs_response; } );
			drawToday();
		} ).catch( function () {} );
		YP.request( api( 'admin/messages?filter=new' ) ).then( function ( data ) {
			todayMessages = data.new_count || 0;
			drawToday();
		} ).catch( function () {} );
		YP.request( api( 'admin/email-orders?filter=open' ) ).then( function ( data ) {
			todayEmailOrders = data.open_count || 0;
			drawToday();
		} ).catch( function () {} );
	}

	function loadToday() {
		loadTodayExtras();
		YP.request( api( 'admin/next/board' ) ).then( function ( data ) {
			todayBoard = data.orders;
			todayRemakes = data.remakes || [];
			drawToday();
		} ).catch( function ( error ) {
			if ( todayEl && document.body.contains( todayEl ) ) {
				todayEl.querySelector( '[data-ypn-queue]' ).innerHTML = '<p class="yp-form__error">Couldn’t load your queue: ' + esc( error.message ) + '</p>';
				todayEl.querySelector( '[data-ypn-ship]' ).innerHTML = '';
			}
		} );
	}

	// The dashboard summary app.js already loads; lost or returned packages join the queue.
	YP.next.onDashboard = function ( summary ) {
		todayDueDays = parseInt( summary.due_date_days, 10 ) || 0;
		todayProblems = ( summary.shipped_packages || [] ).filter( function ( pkg ) {
			return 'FAILURE' === pkg.tracking_status || 'RETURNED' === pkg.tracking_status;
		} );
		drawToday();
	};

	// The ship date the customer saw at checkout (production time), with an
	// amber "At risk" or red "Late" pill while the order hasn't shipped.
	function promiseHtml( promise, withArrival ) {
		if ( ! promise ) {
			return '';
		}
		// Custom labels: the date is set when the customer approves the proof.
		if ( ! promise.ship_date ) {
			return '<span class="ypn-muted">Ships ' + promise.after_proof_days + ' business day' + ( 1 === promise.after_proof_days ? '' : 's' ) + ' after proof approval</span>';
		}
		var pill = 'late' === promise.risk
			? ' <span class="ypn-pill ypn-pill--red">Late</span>'
			: ( 'at_risk' === promise.risk ? ' <span class="ypn-pill ypn-pill--yel">At risk</span>' : '' );
		return '<span class="ypn-muted">Promised to ship ' + esc( promise.ship_label ) + ( withArrival && promise.arrival ? ' · ' + esc( promise.arrival ) : '' ) + '</span>' + pill;
	}

	function orderLabel( o ) {
		return ( /^\d+$/.test( String( o.number ) ) ? '#' : '' ) + o.number;
	}

	/**
	 * Direct report: a customer's add-on order (same box, linked by
	 * class-order-addon-shipping.php) went unnoticed while the original
	 * was prepped and shipped. Banner naming the other orders in the box,
	 * with their label counts, for the order page ('order'), the Ship
	 * screen ('ship') and the production view ('sheet', design-sheet.js).
	 */
	function linkedOrdersHtml( order, where ) {
		var linked = order.linked_orders || [];
		if ( ! linked.length ) {
			return '';
		}
		var names = linked.map( orderLabel ).join( ' and ' );
		var toPrint = linked.filter( function ( l ) { return l.needs_printing && ! l.unpaid; } );
		var open = [ 'processing', 'in-production', 'curing', 'preparing' ].indexOf( order.status ) !== -1;
		var title = 'sheet' === where
			? names + ' goes in this box too'
			: ( 'ship' === where ? 'This box also holds ' + names : 'Ships in one box with ' + names );
		var hint;
		if ( toPrint.length && open ) {
			hint = 'ship' === where
				? 'Make ' + toPrint.map( orderLabel ).join( ' and ' ) + '’s labels before you buy this label. Buying it marks the linked orders Shipped too.'
				: 'Make its labels too before you ship. Buying a label on either order ships them all with the same tracking number.';
		} else if ( open ) {
			hint = 'Pack them together. Buying a label on either order ships them all with the same tracking number.';
		} else {
			hint = 'Shipped in the same box, with the same tracking number.';
		}

		var rows = linked.map( function ( l ) {
			var pills = [ '<span class="ypn-pill">' + ( 'original' === l.role ? 'Original order' : 'Add-on' ) + '</span>' ];
			if ( l.unpaid ) {
				pills.push( '<span class="ypn-pill ypn-pill--yel">Unpaid · stays behind until paid</span>' );
			} else if ( l.needs_printing && open ) {
				pills.push( '<span class="ypn-pill ypn-pill--red">Not printed yet</span>' );
			} else {
				pills.push( '<span class="ypn-pill ypn-pill--ink">' + esc( l.status_label ) + '</span>' );
			}
			if ( 'sheet' === where && l.designed ) {
				pills.push( '<span class="ypn-pill' + ( l.designed.done === l.designed.total ? ' ypn-pill--grn' : '' ) + '">' + l.designed.done + '/' + l.designed.total + ' designed</span>' );
			}
			var href = 'sheet' === where && l.designed ? '#/design-sheet/' + l.id : '#/order/' + l.id;
			return (
				'<a class="ypn-linked__row" href="' + escAttr( href ) + '"' + ( 'sheet' === where && ! l.designed ? ' data-ypn-ds-order="' + l.id + '"' : '' ) + '>' +
					'<b class="ypn-mono">' + esc( orderLabel( l ) ) + '</b>' +
					'<span class="ypn-linked__count">' + esc( l.label_summary || 'No labels' ) + '</span>' +
					pills.join( '' ) +
					'<span class="ypn-linked__go">' + ( 'sheet' === where && l.designed ? 'Production view' : 'Open' ) + ' &rarr;</span>' +
				'</a>'
			);
		} ).join( '' );

		return (
			'<div class="ypn-linked' + ( toPrint.length && open ? ' is-warn' : '' ) + '" role="note">' +
				'<div class="ypn-linked__head"><span class="ypn-linked__icon" aria-hidden="true">📦</span><div><b>' + esc( title ) + '</b><span>' + esc( hint ) + '</span></div></div>' +
				rows +
			'</div>'
		);
	}
	YP.next.linkedOrdersHtml = linkedOrdersHtml;
	// The production view edits one label's fields with the same boxes (design-sheet.js).
	YP.next.labelFieldHtml = function ( itemId, index, field ) { return labelFieldHtml( itemId, index, field ); };
	YP.next.mountLogoBoxes = function ( form, lines ) { mountLogoBoxes( form, lines ); };

	/** Today's Ready to ship row: the other orders going in the box, red while one still needs printing. */
	function todayLinkedHtml( o ) {
		var active = ( o.linked || [] ).filter( function ( l ) { return 'shipped' !== l.column; } );
		if ( ! active.length ) {
			return '';
		}
		var behind = active.filter( function ( l ) { return [ 'ready', 'proof', 'approval' ].indexOf( l.column ) !== -1; } );
		return '<span class="ypn-q__linked' + ( behind.length ? ' is-warn' : '' ) + '">📦 Same box: ' + esc( active.map( function ( l ) {
			return orderLabel( l ) + ( l.label_summary ? ' (' + l.label_summary + ')' : '' ) + ( -1 !== behind.indexOf( l ) ? ', not printed yet' : ( 'unpaid' === l.column ? ', unpaid' : '' ) );
		} ).join( ', ' ) ) + '</span>';
	}

	/** Board/Today: "+ #YP-904 · 12 labels" for the other orders in a card's box. */
	function linkedCardText( o ) {
		return ( o.linked || [] ).map( function ( l ) {
			return ( 'original' === l.role ? 'Add-on to ' : 'Has add-on ' ) + orderLabel( l ) + ( l.label_summary ? ' · ' + l.label_summary : '' );
		} ).join( ', ' );
	}

	/* Stops an express order's 30-minute reminders (phone push and Telegram), like "Got it" / /ack on Telegram. */
	function acknowledgeExpress( orderId ) {
		return YP.request( api( 'admin/order/' + parseInt( orderId, 10 ) + '/express-ack' ), { method: 'POST' } );
	}

	function queueItems() {
		var items = todayProblems.map( function ( pkg ) {
			return {
				kind: 'problem',
				id: pkg.id,
				title: pkg.order_label + ': ' + ( 'FAILURE' === pkg.tracking_status ? 'delivery failed' : 'returned to sender' ),
				meta: ( pkg.customer || '' ) + ' · ' + ( pkg.carrier_label || 'Carrier' ) + ' ' + pkg.tracking_number,
				action: 'Open'
			};
		} );

		todayDisputes.forEach( function ( d ) {
			items.push( {
				kind: 'dispute',
				href: '#/disputes/' + d.id,
				title: 'Answer the card dispute on ' + ( d.order_number ? 'order ' + d.order_number : money( d.amount ) ),
				meta: ( d.customer_name || 'Customer' ) + ' · ' + money( d.amount ) + ( d.due_by ? ' · respond by ' + new Date( d.due_by ).toLocaleDateString( undefined, { month: 'short', day: 'numeric' } ) : '' ),
				action: 'Respond',
				date: d.due_by
			} );
		} );

		if ( todayEmailOrders ) {
			items.push( {
				kind: 'emailorder',
				href: '#/email-orders',
				title: todayEmailOrders + ( 1 === todayEmailOrders ? ' emailed order' : ' emailed orders' ) + ' to check',
				meta: 'Forwarded order emails, filled in and waiting on you',
				action: 'Check'
			} );
		}

		if ( todayMessages ) {
			items.push( {
				kind: 'message',
				href: '#/messages',
				title: todayMessages + ( 1 === todayMessages ? ' new message' : ' new messages' ) + ' from the website',
				meta: 'Contact form and web design quote requests',
				action: 'Read'
			} );
		}

		var day = 86400000;
		( todayBoard || [] ).forEach( function ( o ) {
			// Paid orders count from when they were paid, unpaid ones from when they were placed.
			var since = o.queue_date || o.date;
			var age = since ? Date.now() - new Date( since ).getTime() : 0;
			// Same rule as the old dashboard's "Needs attention": open longer than the due date setting.
			// Holographic orders get one more day: the vinyl cures 24 hours before shipping.
			var lateBy = todayDueDays && 'unpaid' !== o.column ? Math.floor( age / day ) - todayDueDays - ( o.holo_cure ? 1 : 0 ) : 0;
			var late = lateBy > 0 ? lateBy : 0;
			// Orders placed with production time on go by the ship date the customer was promised instead.
			var risk = o.promise ? o.promise.risk : '';
			if ( o.promise ) {
				late = 'late' === risk ? Math.max( 1, o.promise.days_late ) : 0;
			}
			var promiseMeta = o.promise && risk
				? ( 'late' === risk ? late + ( 1 === late ? ' day' : ' days' ) + ' past the promised ship date' : 'Promised to ship ' + o.promise.ship_label )
				: ( late ? late + ( 1 === late ? ' day late' : ' days late' ) : '' );
			var base = { id: o.id, express: o.express, date: since, late: late, atRisk: 'at_risk' === risk, meta: ( promiseMeta ? promiseMeta + ' · ' : '' ) + ( o.customer || 'Guest' ) + ' · ' + ( o.label_summary || o.items ) + ( ( o.linked || [] ).length ? ' · ' + linkedCardText( o ) : '' ) + ' · ' + ago( since ) };
			// Express reminders keep going out every 30 minutes until acknowledged.
			if ( o.express_waiting ) {
				items.push( Object.assign( {}, base, { kind: 'express', title: 'Express order ' + orderLabel( o ) + ' is waiting on you', action: 'Acknowledge', ack: true } ) );
			}
			if ( o.change_requested ) {
				items.push( Object.assign( {}, base, { kind: 'change', title: 'Review the label change on ' + orderLabel( o ), action: 'Review' } ) );
			}
			if ( 'curing' === o.column && curingDone( o ) ) {
				items.push( Object.assign( base, { kind: 'cured', title: orderLabel( o ) + ' is done curing. Ship it', action: 'Label', href: '#/ship/' + o.id } ) );
			} else if ( 'proof' === o.column ) {
				items.push( Object.assign( base, { kind: 'proof', title: 'Make the proof for ' + orderLabel( o ), action: 'Open' } ) );
			} else if ( 'ready' === o.column ) {
				// Labels go out from Print runs, which moves the order on by
				// itself once the sheet reaches VersaWorks (0.9.45). Orders
				// with no labels (3D prints, web design) are marked by hand.
				items.push( Object.assign( base, hasLabels( o )
					? { kind: 'ready', title: 'Print ' + orderLabel( o ), action: 'Print runs', href: '#/print-runs' }
					: { kind: 'ready', title: 'Make ' + orderLabel( o ), action: 'Mark in production', print: true } ) );
			} else if ( 'approval' === o.column && ( o.express || age > 2 * day ) ) {
				items.push( Object.assign( base, { kind: 'approval', title: 'Nudge ' + ( o.customer || 'the customer' ) + ' about their proof', action: 'Open' } ) );
			} else if ( 'unpaid' === o.column && ( o.express || age > 2 * day ) ) {
				items.push( Object.assign( base, { kind: 'unpaid', title: 'Payment still due on ' + orderLabel( o ), action: 'Open' } ) );
			}
		} );

		// Remakes live on already-shipped orders, so they never show up as board cards.
		todayRemakes.forEach( function ( r ) {
			var label = ( /^\d/.test( String( r.number ) ) ? '#' : '' ) + r.number;
			var box = r.order_id + '-' + r.id;
			// Print → Pack → Ship (its own label), or into the next order's box, or pickup.
			var step = 'print' === r.status
				? ( false === r.runs
					? { href: '#/order/' + r.order_id + '-remake', title: 'Make remake ' + label, action: 'Open' }
					: { href: '#/print-runs', title: 'Print remake ' + label, action: 'Print runs' } )
				: 'next' === r.ship
					? { href: '#/order/' + r.order_id, title: 'Remake ' + label + ' goes in their next order’s box', action: 'Open' }
					: 'pickup' === r.ship
						? { href: '#/order/' + r.order_id, title: 'Hand over remake ' + label, action: 'Open' }
						: r.packed
							? { href: '#/ship/' + box, title: 'Ship remake ' + label, action: 'Label' }
							: { href: '#/pack/' + box, title: 'Pack remake ' + label, action: 'Pack' };
			items.push( {
				kind: 'remake',
				id: r.order_id,
				href: step.href,
				title: step.title,
				meta: ( r.customer || 'Customer' ) + ' · ' + r.pieces + ' ' + ( 1 === r.pieces ? String( r.noun || 'labels' ).replace( /s$/, '' ) : ( r.noun || 'labels' ) ) + ( r.note ? ' · ' + r.note : '' ) + ' · ' + ago( r.created ),
				action: step.action,
				date: r.created
			} );
		} );

		items.sort( function ( a, b ) {
			var aHot = 'problem' === a.kind || 'dispute' === a.kind || 'express' === a.kind;
			var bHot = 'problem' === b.kind || 'dispute' === b.kind || 'express' === b.kind;
			if ( aHot !== bHot ) {
				return aHot ? -1 : 1;
			}
			if ( !! a.express !== !! b.express ) {
				return a.express ? -1 : 1;
			}
			// Late work next, most overdue first, then work at risk of missing its promised ship date.
			if ( ( a.late || 0 ) !== ( b.late || 0 ) ) {
				return ( b.late || 0 ) - ( a.late || 0 );
			}
			if ( !! a.atRisk !== !! b.atRisk ) {
				return a.atRisk ? -1 : 1;
			}
			if ( QUEUE_KINDS[ a.kind ].rank !== QUEUE_KINDS[ b.kind ].rank ) {
				return QUEUE_KINDS[ a.kind ].rank - QUEUE_KINDS[ b.kind ].rank;
			}
			return String( a.date || '' ).localeCompare( String( b.date || '' ) );
		} );
		return items;
	}

	document.addEventListener( 'ypn:drawer-closed', function () {
		if ( todayEl && document.body.contains( todayEl ) ) {
			loadToday();
		}
	} );

	/** One Up next / Inbox row: colored bar, title + details, one action. */
	function queueRowHtml( item ) {
		var href = item.href || '#/order/' + item.id;
		return (
			'<div class="ypn-q' + ( item.express || 'problem' === item.kind || 'dispute' === item.kind ? ' is-hot' : '' ) + '">' +
				'<i style="background:' + QUEUE_KINDS[ item.kind ].color + '"></i>' +
				'<a class="ypn-q__text" href="' + escAttr( href ) + '"><b>' + esc( item.title ) + ( item.express ? ' <span class="ypn-tag-express">EXPRESS</span>' : '' ) + ( item.late ? ' <span class="ypn-pill ypn-pill--red">Late</span>' : ( item.atRisk ? ' <span class="ypn-pill ypn-pill--yel">At risk</span>' : '' ) ) + '</b><span>' + esc( item.meta ) + '</span></a>' +
				( item.ack
					? '<button type="button" class="ypn-btn ypn-btn--primary" data-ypn-q-ack="' + item.id + '">' + esc( item.action ) + '</button>'
					: ( item.print
						? '<button type="button" class="ypn-btn" data-ypn-q-print="' + item.id + '">' + esc( item.action ) + '</button>'
						: '<a class="ypn-btn" href="' + escAttr( href ) + '">' + esc( item.action ) + '</a>' ) ) +
			'</div>'
		);
	}

	function drawToday() {
		if ( ! todayEl || ! document.body.contains( todayEl ) || ! todayBoard ) {
			return;
		}

		var all = queueItems();
		var inbox = all.filter( function ( item ) { return INBOX_KINDS.indexOf( item.kind ) !== -1; } );
		var items = all.filter( function ( item ) { return INBOX_KINDS.indexOf( item.kind ) === -1; } );
		var shown = items.slice( 0, 7 );
		var queueEl = todayEl.querySelector( '[data-ypn-queue]' );
		todayEl.querySelector( '[data-ypn-queue-count]' ).textContent = items.length ? String( items.length ) : '';

		queueEl.innerHTML = items.length
			? shown.map( queueRowHtml ).join( '' ) + ( items.length > shown.length ? '<a class="ypn-more" href="#/production">' + ( items.length - shown.length ) + ' more on the board &rarr;</a>' : '' )
			: '<div class="ypn-empty"><b>All caught up</b><span>No proofs to make, nothing waiting to print.</span></div>';

		var inboxEl = todayEl.querySelector( '[data-ypn-inbox]' );
		todayEl.querySelector( '[data-ypn-inbox-count]' ).textContent = inbox.length ? String( inbox.length ) : '';
		inboxEl.innerHTML = inbox.length
			? inbox.map( queueRowHtml ).join( '' )
			: '<div class="ypn-empty"><span>Nothing new. Disputes, label changes, emailed orders and website messages land here.</span></div>';

		// Curing holographic orders join once their 24 hours are up.
		var ship = todayBoard.filter( function ( o ) { return 'printing' === o.column || 'preparing' === o.column || ( 'curing' === o.column && curingDone( o ) ); } );
		todayEl.querySelector( '[data-ypn-ship-count]' ).textContent = ship.length ? String( ship.length ) : '';
		todayEl.querySelector( '[data-ypn-ship]' ).innerHTML = ship.length
			? ship.map( function ( o ) {
				return (
					'<div class="ypn-q">' +
						'<a class="ypn-q__text" href="#/order/' + o.id + '"><b class="ypn-mono">' + esc( orderLabel( o ) ) + ( o.express ? ' <span class="ypn-tag-express">EXPRESS</span>' : '' ) + ( o.promise && 'late' === o.promise.risk ? ' <span class="ypn-pill ypn-pill--red">Late</span>' : ( o.promise && 'at_risk' === o.promise.risk ? ' <span class="ypn-pill ypn-pill--yel">Ship today</span>' : '' ) ) + '</b><span>' + esc( ( o.customer || 'Guest' ) + ( o.shipping ? ' · ' + o.shipping : '' ) + ( o.promise && o.promise.ship_date ? ' · promised ' + o.promise.ship_label : '' ) ) + '</span>' + todayLinkedHtml( o ) + '</a>' +
						'<button type="button" class="ypn-btn" data-ypn-q-label="' + o.id + '">Label</button>' +
					'</div>'
				);
			} ).join( '' )
			: '<div class="ypn-empty"><span>Nothing on the printer right now. Orders you send to the printer show up here.</span></div>';

		if ( ! todayEl.getAttribute( 'data-ypn-bound' ) ) {
			todayEl.setAttribute( 'data-ypn-bound', '1' );
			todayEl.addEventListener( 'click', function ( event ) {
				var ack = event.target.closest( '[data-ypn-q-ack]' );
				if ( ack ) {
					ack.disabled = true;
					ack.textContent = 'Acknowledging…';
					acknowledgeExpress( ack.getAttribute( 'data-ypn-q-ack' ) ).then( loadToday ).catch( function ( error ) {
						ack.disabled = false;
						ack.textContent = 'Acknowledge';
						window.alert( 'Couldn’t acknowledge: ' + error.message );
					} );
					return;
				}
				var print = event.target.closest( '[data-ypn-q-print]' );
				if ( print ) {
					print.disabled = true;
					print.textContent = 'Sending…';
					sendOrderToPrinter( print.getAttribute( 'data-ypn-q-print' ) ).then( loadToday ).catch( function ( error ) {
						print.disabled = false;
						print.textContent = 'Mark in production';
						window.alert( 'Couldn’t move it to In production: ' + error.message );
					} );
					return;
				}
				var label = event.target.closest( '[data-ypn-q-label]' );
				if ( label ) {
					window.location.hash = '#/ship/' + parseInt( label.getAttribute( 'data-ypn-q-label' ), 10 );
				}
			} );
		}
	}

	/* ---------- Production board ---------- */

	var COLUMNS = [
		{ id: 'unpaid', label: 'Unpaid', hint: 'Waiting for payment' },
		{ id: 'design', label: 'In design', hint: 'Websites being built' },
		{ id: 'proof', label: 'Needs proof', hint: 'Paid, proof not sent yet' },
		{ id: 'approval', label: 'Proof sent', hint: 'Waiting on the customer' },
		{ id: 'ready', label: 'Ready to print', hint: 'Paid and approved' },
		{ id: 'printing', label: 'In production', hint: 'On the printer' },
		{ id: 'curing', label: 'Curing', hint: 'Holographic, resting 24 hours' },
		{ id: 'preparing', label: 'Preparing for shipment', hint: 'Every label sent to VersaWorks' },
		{ id: 'shipped', label: 'Shipped', hint: 'Last 14 days' }
	];
	var PRINTABLE = [ 'proof', 'approval', 'ready' ];

	var boardState = { column: 'all', search: '', expressOnly: false };

	YP.views.production = function ( viewEl, subId ) {
		viewEl.innerHTML =
			'<div class="ypn-toolbar">' +
				'<input type="search" class="ypn-search" placeholder="Search name, order # or item" data-ypn-search value="' + escAttr( boardState.search ) + '">' +
				'<button type="button" class="ypn-chip' + ( boardState.expressOnly ? ' is-on' : '' ) + '" data-ypn-express>Express only</button>' +
				'<button type="button" class="ypn-chip" data-ypn-refresh>Refresh</button>' +
				'<a class="ypn-chip" href="#/order-history">List view</a>' +
			'</div>' +
			'<div class="ypn-seg" data-ypn-seg></div>' +
			'<div class="ypn-board" data-ypn-board><p class="yp-field__hint">Loading&hellip;</p></div>';

		var boardEl = viewEl.querySelector( '[data-ypn-board]' );
		var segEl   = viewEl.querySelector( '[data-ypn-seg]' );
		var orders  = [];

		function load() {
			YP.request( api( 'admin/next/board' ) ).then( function ( data ) {
				orders = data.orders;
				draw();
			} ).catch( function ( error ) {
				boardEl.innerHTML = '<p class="yp-form__error">Couldn’t load the board: ' + esc( error.message ) + '</p>';
			} );
		}

		function visible() {
			var q = boardState.search.trim().toLowerCase();
			return orders.filter( function ( o ) {
				if ( boardState.expressOnly && ! o.express ) {
					return false;
				}
				return ! q || ( o.number + ' ' + o.customer + ' ' + o.items + ' ' + ( o.label_summary || '' ) ).toLowerCase().indexOf( q ) !== -1;
			} );
		}

		function cardHtml( o ) {
			var canPrint = PRINTABLE.indexOf( o.column ) !== -1;
			return (
				'<div class="ypn-order' + ( o.express ? ' is-express' : '' ) + ( ( o.linked || [] ).length ? ' is-linked' : '' ) + '" data-ypn-order="' + o.id + '"' + ( canPrint ? ' draggable="true"' : '' ) + ' tabindex="0" role="button">' +
					'<div class="ypn-order__row"><span class="ypn-order__num">' + ( /^\d+$/.test( String( o.number ) ) ? '#' : '' ) + esc( String( o.number ) ) + '</span>' +
						( o.express ? '<span class="ypn-tag-express">EXPRESS</span>' : '<span class="ypn-order__age"' + ( o.date_paid ? ' title="Time since paid"' : '' ) + '>' + esc( ago( o.queue_date || o.date ) ) + '</span>' ) +
					'</div>' +
					'<div class="ypn-order__name">' + esc( o.customer || 'Guest' ) + ( o.holo_cure ? ' ' + HOLO_TAG : '' ) + ( o.change_requested ? ' <span class="ypn-pill ypn-pill--yel">Change requested</span>' : '' ) + '</div>' +
					'<div class="ypn-order__items">' + esc( o.items ) + '</div>' +
					( o.label_summary ? '<div class="ypn-order__count">' + esc( o.label_summary ) + '</div>' : '' ) +
					( ( o.linked || [] ).length ? '<div class="ypn-order__linked" title="Same box: shipping either order ships them all"><span aria-hidden="true">📦</span> ' + esc( linkedCardText( o ) ) + '</div>' : '' ) +
					( o.promise && 'shipped' !== o.column ? '<div class="ypn-order__items">' + promiseHtml( o.promise, false ) + '</div>' : '' ) +
					( 'curing' === o.column && o.curing_ready_at ? '<div class="ypn-order__cure' + ( curingDone( o ) ? ' is-done' : '' ) + '">' + esc( curingText( o ) ) + '</div>' : '' ) +
					'<div class="ypn-order__row"><span class="ypn-order__meta">' + esc( o.payment_method || o.status_label ) + '</span><b>' + esc( money( o.total ) ) + '</b></div>' +
					( 'ready' === o.column
						? ( hasLabels( o )
							? '<a class="ypn-order__action" href="#/print-runs" data-ypn-runs-link>Print runs</a>'
							: '<button type="button" class="ypn-order__action" data-ypn-print="' + o.id + '">Mark in production</button>' )
						: '' ) +
				'</div>'
			);
		}

		function draw() {
			var list = visible();
			var byCol = {};
			COLUMNS.forEach( function ( c ) { byCol[ c.id ] = []; } );
			list.forEach( function ( o ) { ( byCol[ o.column ] || byCol.ready ).push( o ); } );

			segEl.innerHTML =
				'<button type="button" class="' + ( 'all' === boardState.column ? 'is-on' : '' ) + '" data-ypn-col="all">All <i>' + list.length + '</i></button>' +
				COLUMNS.map( function ( c ) {
					return '<button type="button" class="' + ( c.id === boardState.column ? 'is-on' : '' ) + '" data-ypn-col="' + c.id + '">' + esc( c.label ) + ' <i>' + byCol[ c.id ].length + '</i></button>';
				} ).join( '' );

			boardEl.setAttribute( 'data-column', boardState.column );
			boardEl.innerHTML = COLUMNS.map( function ( c ) {
				return (
					'<section class="ypn-col ypn-col--' + c.id + ( c.id === boardState.column ? ' is-picked' : '' ) + '" data-ypn-drop="' + c.id + '">' +
						'<header class="ypn-col__head"><i></i><span>' + esc( c.label ) + '</span><b>' + byCol[ c.id ].length + '</b></header>' +
						'<p class="ypn-col__hint">' + esc( c.hint ) + '</p>' +
						( byCol[ c.id ].length ? byCol[ c.id ].map( cardHtml ).join( '' ) : '<p class="ypn-col__empty">Nothing here</p>' ) +
					'</section>'
				);
			} ).join( '' );
		}

		function sendToPrinter( id, button ) {
			if ( button ) {
				button.disabled = true;
				button.textContent = 'Sending…';
			}
			return YP.request( api( 'admin/order/' + id + '/send-to-printer' ), { method: 'POST' } )
				.then( load )
				.catch( function ( error ) {
					window.alert( 'Couldn’t move it to In production: ' + error.message );
					load();
				} );
		}

		viewEl.addEventListener( 'click', function ( event ) {
			var print = event.target.closest( '[data-ypn-print]' );
			if ( print ) {
				event.stopPropagation();
				sendToPrinter( print.getAttribute( 'data-ypn-print' ), print );
				return;
			}
			var col = event.target.closest( '[data-ypn-col]' );
			if ( col ) {
				boardState.column = col.getAttribute( 'data-ypn-col' );
				draw();
				return;
			}
			if ( event.target.closest( '[data-ypn-express]' ) ) {
				boardState.expressOnly = ! boardState.expressOnly;
				event.target.closest( '[data-ypn-express]' ).classList.toggle( 'is-on', boardState.expressOnly );
				draw();
				return;
			}
			if ( event.target.closest( '[data-ypn-refresh]' ) ) {
				load();
				return;
			}
			if ( event.target.closest( '[data-ypn-runs-link]' ) ) {
				return;
			}
			var card = event.target.closest( '[data-ypn-order]' );
			if ( card ) {
				window.location.hash = '#/order/' + card.getAttribute( 'data-ypn-order' );
			}
		} );

		viewEl.addEventListener( 'keydown', function ( event ) {
			var card = event.target.closest && event.target.closest( '[data-ypn-order]' );
			if ( card && ( 'Enter' === event.key || ' ' === event.key ) ) {
				event.preventDefault();
				window.location.hash = '#/order/' + card.getAttribute( 'data-ypn-order' );
			}
		} );

		viewEl.querySelector( '[data-ypn-search]' ).addEventListener( 'input', function ( event ) {
			boardState.search = event.target.value;
			draw();
		} );

		// Drag a paid card onto In production = Mark in production. Other
		// moves happen in the order window (payment, proof, shipping).
		viewEl.addEventListener( 'dragstart', function ( event ) {
			var card = event.target.closest( '[data-ypn-order]' );
			if ( card ) {
				event.dataTransfer.setData( 'text/plain', card.getAttribute( 'data-ypn-order' ) );
				boardEl.classList.add( 'is-dragging' );
			}
		} );
		viewEl.addEventListener( 'dragend', function () { boardEl.classList.remove( 'is-dragging' ); } );
		viewEl.addEventListener( 'dragover', function ( event ) {
			var drop = event.target.closest( '[data-ypn-drop="printing"]' );
			if ( drop ) {
				event.preventDefault();
				drop.classList.add( 'is-over' );
			}
		} );
		viewEl.addEventListener( 'dragleave', function ( event ) {
			var drop = event.target.closest( '[data-ypn-drop]' );
			if ( drop ) {
				drop.classList.remove( 'is-over' );
			}
		} );
		viewEl.addEventListener( 'drop', function ( event ) {
			var drop = event.target.closest( '[data-ypn-drop="printing"]' );
			if ( ! drop ) {
				return;
			}
			event.preventDefault();
			drop.classList.remove( 'is-over' );
			var id = event.dataTransfer.getData( 'text/plain' );
			if ( id ) {
				sendToPrinter( id );
			}
		} );

		function onDrawerClosed() {
			if ( ! document.body.contains( boardEl ) ) {
				document.removeEventListener( 'ypn:drawer-closed', onDrawerClosed );
				return;
			}
			load();
		}
		document.addEventListener( 'ypn:drawer-closed', onDrawerClosed );

		load();

		// Older phone alerts linked #/production/{id}; that order now has its own page.
		if ( subId && /^\d+$/.test( subId ) ) {
			window.location.replace( '#/order/' + subId );
		}
	};

	/* Resend one of the customer emails (class-admin-order-actions-controller.php). */
	function resendEmail( order, onSent ) {
		var options = yeffoprintAdminApp.orderEmails || {};
		YP.confirmModal( {
			title: 'Resend an email',
			message: 'Goes to ' + order.customer_email + '. A note is added to the order.',
			bodyHtml: '<div class="ypn-email-pick">' + Object.keys( options ).map( function ( key, i ) {
				return '<label class="ypn-check"><input type="radio" name="ypn-email" value="' + escAttr( key ) + '"' + ( 0 === i ? ' checked' : '' ) + '> ' + esc( options[ key ] ) + '</label>';
			} ).join( '' ) + '</div>',
			confirmLabel: 'Send',
			onConfirm: function ( dialog ) {
				var picked = dialog.querySelector( 'input[name="ypn-email"]:checked' );
				YP.request( api( 'admin/order/' + order.id + '/email' ), {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify( { email: picked ? picked.value : '' } )
				} ).then( function ( result ) {
					window.alert( 'Sent to ' + result.to + '.' );
					if ( onSent ) {
						onSent();
					}
				} ).catch( function ( error ) {
					window.alert( 'Couldn’t send: ' + error.message );
				} );
			}
		} );
	}

	/* ---------- Progress tracker (order page + order window) ---------- */

	var STEPS = [ 'Placed', 'Paid', 'Printing', 'Shipped', 'Delivered' ];
	var STEP_FOR_STATUS = { 'checkout-draft': 0, pending: 1, 'on-hold': 1, processing: 2, 'in-production': 2, curing: 2, preparing: 2, shipped: 3, completed: 5 };

	// Orders with a custom design go through the proof first.
	var PROOF_STEPS = [ 'Paid', 'Proof', 'Approved', 'Printing', 'Shipped' ];

	// Websites are built, then go live; nothing to print or ship.
	var WEB_STEPS = [ 'Placed', 'Paid', 'In design', 'Live' ];
	var WEB_STEP_FOR_STATUS = { 'checkout-draft': 0, pending: 1, 'on-hold': 1, processing: 2, 'in-design': 2, completed: 4 };

	/**
	 * `proof` is '' (no custom design on the order, or every proof
	 * approved), 'needs_proof' or 'proof_sent', same as the board's.
	 * `hasDesign` switches to the proof steps.
	 */
	function progressHtml( order, proof, hasDesign ) {
		var steps = order.web_design ? WEB_STEPS : ( hasDesign ? PROOF_STEPS : STEPS );
		var current;

		if ( order.web_design ) {
			current = WEB_STEP_FOR_STATUS[ order.status ];
		} else if ( hasDesign ) {
			current = {
				pending: 0, 'on-hold': 0, 'checkout-draft': 0,
				processing: 'needs_proof' === proof ? 1 : ( 'proof_sent' === proof ? 2 : 3 ),
				'in-production': 3, curing: 3, preparing: 3, shipped: 4, completed: 5
			}[ order.status ];
		} else {
			current = STEP_FOR_STATUS[ order.status ];
		}

		if ( undefined === current ) {
			return '<div class="ypn-progress ypn-progress--stopped">This order is ' + esc( order.status_label.toLowerCase() ) + '.</div>';
		}

		return '<ol class="ypn-progress">' + steps.map( function ( step, i ) {
			var state = i < current ? 'done' : ( i === current ? 'now' : '' );
			var label = step;
			if ( 'Printing' === step && 'processing' === order.status && i === current && ! order.web_design ) {
				label = 'Ready to print';
			}
			if ( 'Printing' === step && 'curing' === order.status && i === current ) {
				label = 'Curing';
			}
			if ( 'Printing' === step && 'preparing' === order.status && i === current ) {
				label = 'Preparing for shipment';
			}
			return '<li class="' + state + '"><i>' + ( 'done' === state ? '✓' : i + 1 ) + '</i><span>' + esc( label ) + '</span></li>';
		} ).join( '' ) + '</ol>';
	}

	function proofStageOf( customOrders ) {
		var stage = '';
		customOrders.forEach( function ( c ) {
			if ( 'design_in_progress' === c.status || 'proof_ready' === c.status ) {
				stage = 'needs_proof';
			} else if ( 'awaiting_approval' === c.status && 'needs_proof' !== stage ) {
				stage = 'proof_sent';
			}
		} );
		return stage;
	}

	function copyText( text, button ) {
		var done = function () { button.textContent = 'Copied'; };
		if ( navigator.clipboard ) {
			navigator.clipboard.writeText( text ).then( done, function () { window.prompt( 'Copy this', text ); } );
		} else {
			window.prompt( 'Copy this', text );
		}
	}

	// Orders with labels, or stickers the site makes a print file for, print from
	// Print runs (board and order payloads carry label_totals and sticker_files).
	function hasLabels( order ) {
		return !! ( order && ( ( order.label_totals && order.label_totals.labels > 0 ) || order.sticker_files > 0 ) );
	}

	// Moves a paid order to In production by hand (3D prints, web design:
	// nothing goes to VersaWorks, so it never moves on by itself).
	function sendOrderToPrinter( id ) {
		return YP.request( api( 'admin/order/' + id + '/send-to-printer' ), { method: 'POST' } );
	}

	// Holographic orders rest 24 hours after printing (class-order-curing-status.php).
	function moveToCuring( id ) {
		return YP.request( api( 'admin/order/' + parseInt( id, 10 ) ), {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify( { status: 'curing' } )
		} );
	}

	function curingDone( o ) {
		return !! o.curing_ready_at && new Date( o.curing_ready_at ).getTime() <= Date.now();
	}

	/** "Ready to ship" once the 24 hours are up, else "Ready in 5h". */
	function curingText( o ) {
		if ( curingDone( o ) ) {
			return 'Done curing, ready to ship';
		}
		var hours = Math.max( 1, Math.ceil( ( new Date( o.curing_ready_at ).getTime() - Date.now() ) / 3600000 ) );
		return 'Curing, ready to ship in ' + hours + 'h';
	}

	/**
	 * The order window (app.js) still holds everything the order page
	 * doesn't repeat: status, refunds, customer notes, Shippo, editing.
	 * `focus` jumps straight to one part of it once it has loaded:
	 * 'label' (the shipping label panel), 'edit' (Edit order), or a
	 * panel heading such as 'Status' or 'Record payment'.
	 */
	var pendingFocus = '';

	YP.next.openDetails = function ( id, focus ) {
		pendingFocus = focus || '';
		var host = document.querySelector( '[data-ypn-inline-host="' + parseInt( id, 10 ) + '"]' );
		if ( ! host ) {
			// Anywhere else, go to the order's page and open it there.
			window.location.hash = '#/order/' + parseInt( id, 10 );
			return;
		}
		var box = host.closest( 'details' );
		var body = host.querySelector( '[data-yp-body]' );
		var panel = host.closest( '[data-ypn-tab-panel]' );
		var tab = panel && panel.hidden ? document.querySelector( '[data-ypn-tab="' + panel.getAttribute( 'data-ypn-tab-panel' ) + '"]' ) : null;
		if ( tab ) {
			tab.click();
		}
		if ( box ) {
			box.open = true;
		}
		if ( body && body.querySelector( '.yp-panel' ) ) {
			applyFocus( null, body );
		} else if ( ! body ) {
			YP.embedWcOrderDetail( id, host );
		}
	};

	// The old pop-out order window is retired in this app: everything
	// that opened it opens the order's page instead (its "Status,
	// payments & editing" card holds the same panels).
	YP.openWcOrderDrawer = function ( id, autoPrintLabel ) {
		if ( autoPrintLabel ) {
			window.location.hash = '#/ship/' + parseInt( id, 10 );
			return;
		}
		YP.next.openDetails( id, '' );
	};

	function panelByHeading( bodyEl, text ) {
		var wanted = text.toLowerCase();
		var found = null;
		bodyEl.querySelectorAll( '.yp-panel' ).forEach( function ( panel ) {
			var h2 = panel.querySelector( '.yp-panel__head h2' );
			if ( ! found && h2 && h2.textContent.trim().toLowerCase().indexOf( wanted ) === 0 ) {
				found = panel;
			}
		} );
		return found;
	}

	function applyFocus( order, bodyEl ) {
		var focus = pendingFocus;
		pendingFocus = '';
		if ( ! focus ) {
			return;
		}

		var target = null;
		if ( 'edit' === focus ) {
			var edit = bodyEl.querySelector( '[data-yp-edit-order]' );
			if ( edit ) {
				edit.click();
			}
			target = bodyEl.querySelector( '[data-yp-items-panel]' );
		} else if ( 'label' === focus && order ) {
			if ( ! order.shippo_configured && order.shipping_label_available ) {
				var print = bodyEl.querySelector( '[data-yp-print-label]' );
				if ( print ) {
					print.click();
				}
				target = bodyEl.querySelector( '[data-yp-shipping-label-panel]' );
			} else {
				target = panelByHeading( bodyEl, 'Shippo' );
			}
		} else {
			target = panelByHeading( bodyEl, focus );
		}

		if ( target ) {
			target.classList.add( 'ypn-flash' );
			window.setTimeout( function () { target.scrollIntoView( { behavior: 'smooth', block: 'start' } ); }, 60 );
		}
	}

	/* ---------- Order window: progress + quick actions ---------- */

	YP.onOrderDetail = function ( order, drawer, bodyEl ) {
		if ( drawer.hasAttribute( 'data-ypn-inline' ) ) {
			// On the order page, which has its own actions and progress.
			applyFocus( order, bodyEl );
			return;
		}
		var onPage = /^#\/order\//.test( window.location.hash );
		var actions = [];
		if ( ! onPage ) {
			actions.push( '<a class="ypn-btn" href="#/order/' + order.id + '" data-ypn-full-page>Open full page</a>' );
		}
		if ( 'processing' === order.status && ! order.web_design ) {
			actions.push( hasLabels( order )
				? '<a class="ypn-btn ypn-btn--primary" href="#/print-runs" data-ypn-full-page>Print runs</a>'
				: '<button type="button" class="ypn-btn ypn-btn--primary" data-ypn-detail-print>Mark in production</button>' );
		}
		if ( order.payment_url ) {
			actions.push( '<button type="button" class="ypn-btn" data-ypn-copy-pay>Copy pay link</button>' );
		}
		if ( order.customer_email ) {
			actions.push( '<a class="ypn-btn" href="mailto:' + escAttr( order.customer_email ) + '">Email customer</a>' );
		}

		var hasDesign = order.items.some( function ( item ) { return item.custom_order_id; } );

		bodyEl.insertAdjacentHTML( 'afterbegin',
			'<div class="ypn-detail-top">' +
				( onPage ? '' : progressHtml( order, '', hasDesign && 'processing' !== order.status ) ) +
				( actions.length ? '<div class="ypn-detail-actions">' + actions.join( '' ) + '</div>' : '' ) +
			'</div>'
		);

		var fullPage = bodyEl.querySelector( '[data-ypn-full-page]' );
		if ( fullPage ) {
			fullPage.addEventListener( 'click', function () { YP.closeDrawer( drawer ); } );
		}

		var printButton = bodyEl.querySelector( '[data-ypn-detail-print]' );
		if ( printButton ) {
			printButton.addEventListener( 'click', function () {
				printButton.disabled = true;
				printButton.textContent = 'Sending…';
				sendOrderToPrinter( order.id )
					.then( function () {
						YP.closeDrawer( drawer );
						YP.openWcOrderDrawer( order.id );
					} )
					.catch( function ( error ) {
						printButton.disabled = false;
						printButton.textContent = 'Mark in production';
						window.alert( 'Couldn’t move it to In production: ' + error.message );
					} );
			} );
		}

		var copyButton = bodyEl.querySelector( '[data-ypn-copy-pay]' );
		if ( copyButton ) {
			copyButton.addEventListener( 'click', function () { copyText( order.payment_url, copyButton ); } );
		}

		applyFocus( order, bodyEl );
	};

	/* ---------- Order page (#/order/{id}) ---------- */

	var mediaUrl = yeffoprintAdminApp.restUrl.replace( /yeffoprint-core\/v1\/?$/, '' ) + 'wp/v2/media';

	/**
	 * Header values must be plain ASCII, or fetch() throws a TypeError
	 * before sending anything. Mac screenshots ("… at 4.05.12 PM.png"
	 * has a narrow space before PM) and accented names would otherwise
	 * fail, so swap anything outside printable ASCII for a dash.
	 */
	function headerFilename( name ) {
		var ascii = String( name || '' ).normalize( 'NFKD' ).replace( /[\u0300-\u036f]/g, '' )
			.replace( /[^\x20-\x7e]/g, '-' ).replace( /["\\]/g, '' ).trim();
		return /[A-Za-z0-9]/.test( ascii.replace( /\.[^.]*$/, '' ) ) ? ascii : 'proof' + ( ascii.match( /\.[A-Za-z0-9]+$/ ) || [ '' ] )[ 0 ];
	}

	function uploadProof( file, customOrderId ) {
		return YP.request( mediaUrl, {
			method: 'POST',
			headers: {
				'Content-Type': file.type || 'application/octet-stream',
				'Content-Disposition': 'attachment; filename="' + headerFilename( file.name ) + '"'
			},
			body: file
		} ).then( function ( media ) {
			return YP.request( api( 'admin/proofs' ), {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify( { custom_order_id: customOrderId, file_id: media.id } )
			} );
		} );
	}

	function addressText( html ) {
		var div = document.createElement( 'div' );
		div.innerHTML = String( html || '' ).replace( /<br\s*\/?>/gi, '\n' );
		return div.textContent;
	}

	function kv( rows ) {
		return '<dl class="ypn-kv">' + rows.filter( Boolean ).map( function ( r ) {
			return '<dt>' + esc( r[ 0 ] ) + '</dt><dd>' + r[ 1 ] + '</dd>';
		} ).join( '' ) + '</dl>';
	}

	function initials( name ) {
		return String( name || '?' ).replace( /[^A-Za-z0-9 ]/g, ' ' ).trim().split( /\s+/ ).slice( 0, 2 ).map( function ( w ) { return w.charAt( 0 ); } ).join( '' ).toUpperCase() || '?';
	}

	/* The Create a Custom Label option the customer picked, as a pill. */
	var CHOICE_PILL = { new_design: 'mag', own_design: 'grn', reorder: 'cy', designer: 'yel', staff: 'ink' };
	function designChoiceHtml( choice ) {
		if ( ! choice ) {
			return '';
		}
		return '<div class="ypn-choice"><span class="ypn-pill ypn-pill--' + ( CHOICE_PILL[ choice.key ] || 'ink' ) + '">' + esc( choice.label ) + '</span>' +
			( choice.detail ? '<span class="ypn-choice__detail">' + esc( choice.detail ) + '</span>' : '' ) + '</div>';
	}

	/* The customer's own files on a custom label request: the print-ready
	   file for "Own print-ready design", inspiration files otherwise. */
	function customerFilesHtml( c ) {
		var files = c.label && c.label.uploads ? c.label.uploads : [];
		if ( c.sticker ) {
			// The customer's sticker art, led by the designer's preview (cut line drawn on).
			// Led by the print-ready PDF (art + bleed + CutContour) where the site drew the art.
			files = ( c.sticker.print_pdf_url ? [ { url: c.sticker.print_pdf_url, name: 'Print PDF (cut line).pdf', pdf: true } ] : [] )
				.concat( c.sticker.preview_url ? [ { url: c.sticker.preview_url, name: 'Sticker preview (cut line).png' } ] : [] )
				.concat( c.sticker.artwork_uploads || [] );
		}
		if ( ! files.length ) {
			return '';
		}
		// Every copy ordered, laid out with cut/perf lines, to VersaWorks (design-sheet.js).
		var send = c.sticker && c.sticker.print_pdf_url && YP.sheetTools && YP.sheetTools.stickerSendHtml
			? YP.sheetTools.stickerSendHtml( c.id, c.sticker.print_layout, c.sticker.print_sent_at )
			: '';
		return send + '<div class="ypn-files"><div class="ypn-files__list">' +
			files.map( function ( f ) {
				var isImage = /\.(png|jpe?g|gif|webp)$/i.test( f.name );
				if ( f.pdf ) {
					return '<a class="ypn-files__item ypn-files__item--pdf" href="' + escAttr( f.url ) + '" download title="Every copy ordered at its printed size with 1/16″ bleed, CutContour and PerfCutContour lines for VersaWorks (print 1 copy)">' +
						'<b>PDF</b><span>' + esc( f.name ) + '</span></a>';
				}
				return '<a class="ypn-files__item" href="' + escAttr( f.url ) + '" target="_blank" rel="noopener noreferrer">' +
					( isImage ? '<img src="' + escAttr( f.url ) + '" alt="" loading="lazy">' : '' ) +
					'<span>' + esc( f.name ) + '</span></a>';
			} ).join( '' ) +
		'</div></div>';
	}

	/* What the customer typed in the request's Style / colors and
	   Instructions boxes (batch numbers, dates, wording). Loaded with the
	   request but only shown in Custom Orders until a customer's batch
	   numbers went unseen on the order page (direct report). */
	function customerNotesHtml( c ) {
		var source = c.label || c.sticker || c.template || {};
		var notes = [
			[ 'Style / colors', source.style_notes ],
			[ 'Instructions', source.instructions ]
		].filter( function ( n ) { return n[1] && String( n[1] ).trim(); } );
		if ( ! notes.length ) {
			return '';
		}
		return '<section class="ypn-card ypn-notes-from">' +
			'<h3 class="ypn-card__title">Customer’s notes</h3>' +
			notes.map( function ( n ) {
				return '<div class="ypn-notes-from__row"><b>' + esc( n[0] ) + '</b><p>' + esc( n[1] ) + '</p></div>';
			} ).join( '' ) +
		'</section>';
	}

	/**
	 * "Your logo" boxes in Edit labels: upload, move, resize or take
	 * off the customer's logo. A batch carries one logo for all its
	 * labels (like the template page), so a change on one label is
	 * copied to the line's other labels.
	 */
	function mountLogoBoxes( form, lines ) {
		var boxes = {};
		lines.forEach( function ( line ) {
			line.labels.forEach( function ( label ) {
				label.fields.forEach( function ( field ) {
					if ( 'logo' !== field.type ) {
						return;
					}
					var host = form.querySelector( '[data-ypn-logo-host="' + ( line.item_id + '|' + label.index ) + '"]' );
					if ( ! host ) {
						return;
					}
					var input = host.querySelector( '[data-ypn-lf]' );
					var spots = ( field.spots || [] ).filter( function ( s ) { return s.key; } );
					if ( ! spots.length ) {
						host.querySelector( '[data-ypn-logo-box]' ).innerHTML = '<p class="ypn-muted">This template has no logo spot.</p>';
						return;
					}
					var box = window.YPLogoUpload.panel( host.querySelector( '[data-ypn-logo-box]' ), {
						restUrl: yeffoprintAdminApp.restUrl,
						nonce: yeffoprintAdminApp.nonce,
						loggedIn: false, // the upload belongs to the customer's order, not to your account
						spots: spots,
						value: String( field.value || '' ),
						onChange: function ( value ) {
							input.value = value;
							( boxes[ line.item_id ] || [] ).forEach( function ( other ) {
								if ( other.input !== input && other.input.value !== value ) {
									other.input.value = value;
									other.box.setValue( value );
								}
							} );
						}
					} );
					( boxes[ line.item_id ] = boxes[ line.item_id ] || [] ).push( { input: input, box: box } );
				} );
			} );
		} );
	}

	function labelFieldHtml( itemId, index, field ) {
		var key = escAttr( itemId + '|' + index + '|' + field.id );
		var value = String( field.value || '' );
		var max = field.max_chars ? ' maxlength="' + field.max_chars + '"' : '';
		var control;
		if ( 'logo' === field.type && window.YPLogoUpload ) {
			// Upload box (logo-upload.js) drawn by mountLogoBoxes(); the hidden input carries CODE|spot|size|color.
			return '<div class="yp-field ypn-lfe__logo" data-ypn-logo-host="' + escAttr( itemId + '|' + index ) + '">' +
				'<input type="hidden" data-ypn-lf="' + key + '" value="' + escAttr( value ) + '">' +
				'<div data-ypn-logo-box></div></div>';
		}
		if ( 'color_choice' === field.type || 'color' === field.type ) {
			// Not a <label>: a click anywhere in one would press the picker's button again.
			return '<div class="yp-field"><span class="yp-field__label">' + esc( field.label ) + '</span>' + window.YPColorPicker.html( {
				attrs: 'data-ypn-lf="' + key + '"',
				label: field.label,
				value: value || ( 'color' === field.type ? '#000000' : '' ),
				options: ( field.options || [] ).map( function ( option ) { return { hex: option.value, name: option.label }; } ),
				original: 'color_choice' === field.type ? field[ 'default' ] : '',
				group: itemId + '|' + field.id
			} ) + '</div>';
		}
		if ( field.options && field.options.length ) {
			var found = false;
			control = '<select data-ypn-lf="' + key + '">' + ( field.required ? '' : '<option value="">—</option>' ) +
				field.options.map( function ( option ) {
					var on = String( option.value ).toLowerCase() === value.toLowerCase();
					found = found || on;
					return '<option value="' + escAttr( option.value ) + '"' + ( on ? ' selected' : '' ) + '>' + esc( option.label ) + '</option>';
				} ).join( '' ) +
				( ! found && value ? '<option value="' + escAttr( value ) + '" selected>' + esc( field.display || value ) + '</option>' : '' ) +
				'</select>';
		} else if ( 'textarea' === field.type ) {
			control = '<textarea rows="2" data-ypn-lf="' + key + '"' + max + '>' + esc( value ) + '</textarea>';
		} else {
			control = '<input type="' + ( 'qr_code' === field.type ? 'url' : 'text' ) + '" data-ypn-lf="' + key + '" value="' + escAttr( value ) + '"' + max + '>';
		}
		return '<label class="yp-field"><span class="yp-field__label">' + esc( field.label ) + '</span>' + control + '</label>';
	}

	function changeRequestHtml( request ) {
		if ( ! request ) {
			return '';
		}
		var lines = request.lines || [];
		return '<div class="ypn-card ypn-change" data-ypn-change>' +
			'<b>Customer asked for a label change</b>' +
			( request.at ? '<span class="ypn-muted"> · ' + esc( ago( request.at ) ) + ' ago</span>' : '' ) +
			( lines.length ? '<ul>' + lines.map( function ( line ) { return '<li>' + esc( line ) + '</li>'; } ).join( '' ) + '</ul>' : '' ) +
			( request.note ? '<p class="ypn-op__note">“' + esc( request.note ) + '”</p>' : '' ) +
			'<div class="ypn-form__acts">' +
				'<button type="button" class="ypn-btn ypn-btn--primary" data-ypn-change-approve>Approve and apply</button>' +
				'<button type="button" class="ypn-btn" data-ypn-change-decline>Decline</button>' +
			'</div>' +
			'<div data-ypn-change-why hidden>' +
				'<textarea rows="2" placeholder="Why? This goes in the email to the customer (optional)"></textarea>' +
				'<div class="ypn-form__acts"><button type="button" class="ypn-btn" data-ypn-change-send>Send</button></div>' +
			'</div>' +
			'<div data-ypn-change-error></div>' +
			'<p class="ypn-muted">Approving updates the labels on this order and emails the customer that it’s done.</p>' +
		'</div>';
	}

	// Holographic, not Express: ships a day later so the vinyl can cure (class-holographic-vinyl.php).
	var HOLO_TAG = '<span class="ypn-tag-holo" title="Holographic vinyl cures 24 hours after printing">HOLO +1 DAY</span>';

	function labelCardHtml( item ) {
		var preview = item.image_url
			? '<img src="' + escAttr( item.image_url ) + '" alt="" loading="lazy">'
			: '<span>' + esc( initials( item.name ) ) + '</span>';
		return (
			'<div class="ypn-lab">' +
				'<div class="ypn-lab__pv' + ( item.image_url ? ' has-img' : '' ) + '">' + preview + '</div>' +
				'<div class="ypn-lab__name">' + esc( item.name ) + '</div>' +
				designChoiceHtml( item.design_choice ) +
				( null !== item.holo_border && undefined !== item.holo_border
					? '<div><span class="ypn-pill' + ( item.holo_border ? ' ypn-pill--holo">Holographic border' : '">No holographic border' ) + '</span></div>'
					: '' ) +
				( item.brands && item.brands.length ? '<div class="ypn-lab__brand">Brand: ' + esc( item.brands.join( ', ' ) ) + '</div>' : '' ) +
				'<div class="ypn-lab__meta">' + ( item.label_count
					? esc( Number( item.label_count.quantity ).toLocaleString() + ' ' + ( 'stickers' === item.label_count.kind ? ( 1 === item.label_count.quantity ? 'sticker' : 'stickers' ) : ( 1 === item.label_count.quantity ? 'label' : 'labels' ) ) )
					: '× ' + esc( String( item.quantity ) ) ) + ' · ' + esc( money( item.total ) ) + '</div>' +
				( item.meta.length
					// display_value is WooCommerce's own kses-filtered HTML (batch tables, color swatches), rendered the same way the order window does.
					// Each label/value pair is its own grid cell so Details spreads across the card;
					// a batch label's field boxes (.yp-order-fields) or a table get a full row.
					? '<details class="ypn-lab__more"><summary>Details</summary><dl>' + item.meta.map( function ( m ) {
						var wide = /yp-order-fields|<table/.test( String( m.value ) );
						return '<div class="ypn-lab__f' + ( wide ? ' is-wide' : '' ) + '"><dt>' + esc( m.label ) + '</dt><dd>' + m.value + '</dd></div>';
					} ).join( '' ) + '</dl></details>'
					: '' ) +
			'</div>'
		);
	}

	/* The customer's own files as a card (print-ready file, inspiration or
	   sticker art). On the order page it sits in the Print-ready files tab
	   with the Print-ready art card (admin rebuild step 4). */
	function customerFilesCardHtml( c ) {
		var filesCard = customerFilesHtml( c );
		if ( ! filesCard ) {
			return '';
		}
		var fileCount = c.sticker ? ( c.sticker.artwork_uploads || [] ).length : c.label.uploads.length;
		return '<section class="ypn-card">' +
			'<h3 class="ypn-card__title">' + esc( c.sticker ? 'Sticker artwork' : c.label.uploads_label ) + ' <span>' + fileCount + ( 1 === fileCount ? ' file' : ' files' ) + '</span></h3>' +
			designChoiceHtml( c.design_choice ) +
			filesCard +
		'</section>';
	}

	function proofCardHtml( c, skipFiles ) {
		var latest = c.proofs && c.proofs.length ? c.proofs[ 0 ] : null;
		var needs = 'design_in_progress' === c.status || 'proof_ready' === c.status;
		// Own print-ready file or a reorder: the customer's design is final, no proof round.
		// Stickers: only when the customer asked for one on the sticker page.
		var noProof = ! latest && ( !! c.skips_proof || ( !! c.design_choice && ( 'own_design' === c.design_choice.key || 'reorder' === c.design_choice.key ) ) );
		var note = c.change_request_notes && 'design_in_progress' === c.status
			? '<div class="ypn-proof__changes"><b>Customer asked for changes</b>' + esc( c.change_request_notes ) + '</div>'
			: '';

		// The customer's own files get their own card, above and apart
		// from the proof upload box (direct request).
		var filesCard = customerFilesHtml( c );
		var notesCard = customerNotesHtml( c );
		// Order page: the files card is drawn in the Print-ready files tab instead.
		var filesShownElsewhere = !! skipFiles && !! filesCard;
		var dropZone = c.paid
			? '<label class="ypn-drop' + ( needs && ! noProof ? ' is-wanted' : '' ) + '" data-ypn-drop-proof="' + c.id + '">' +
				'<input type="file" accept="image/*,application/pdf" hidden data-ypn-proof-file="' + c.id + '">' +
				'<b>' + ( latest ? 'Drop a new proof here' : 'Drop the proof PDF or PNG here' ) + '</b>' +
				'<span>or tap to choose a file. The customer gets an approval link right away.</span>' +
			'</label>'
			: '<p class="yp-field__hint">The proof can be sent once this order is paid.</p>';

		if ( filesCard ) {
			filesCard = customerFilesCardHtml( c );
		}
		// designChoiceHtml shows once: with the files card when it's drawn here, else on the proof card.
		var choiceOnProof = ! filesCard || filesShownElsewhere;
		if ( filesShownElsewhere ) {
			filesCard = '';
		}

		if ( noProof ) {
			// Final design from the customer: no proof box, just a way to send one anyway.
			return notesCard + filesCard +
				'<section class="ypn-card ypn-proof" data-ypn-proof="' + c.id + '">' +
					'<h3 class="ypn-card__title">Proof <span><span class="ypn-pill ypn-pill--grn">No proof needed</span></span></h3>' +
					( choiceOnProof ? designChoiceHtml( c.design_choice ) : '' ) +
					'<details class="ypn-proof__anyway"><summary>Send a proof anyway</summary>' + dropZone + '</details>' +
					'<p class="ypn-proof__foot"><a href="#/orders/' + c.id + '">Open in Custom Orders &rsaquo;</a></p>' +
				'</section>';
		}

		return notesCard + filesCard + (
			'<section class="ypn-card ypn-proof" data-ypn-proof="' + c.id + '">' +
				'<h3 class="ypn-card__title">Proof <span><span class="ypn-pill ypn-pill--' + ( needs ? 'mag' : ( 'awaiting_approval' === c.status ? 'yel' : 'grn' ) ) + '">' + esc( c.status_label || 'Not paid yet' ) + '</span></span></h3>' +
				'<p class="ypn-proof__title">' + esc( c.title ) + ( c.order_type_label ? ' · ' + esc( c.order_type_label ) : '' ) + '</p>' +
				( choiceOnProof ? designChoiceHtml( c.design_choice ) : '' ) +
				( c.sticker && c.proof_requested ? '<p class="ypn-muted">The customer asked to approve a proof before printing.</p>' : '' ) +
				note +
				( latest
					? '<p class="ypn-proof__latest">Last proof sent ' + esc( new Date( latest.date ).toLocaleDateString( undefined, { month: 'short', day: 'numeric' } ) ) +
						( latest.file_url ? ' · <a href="' + escAttr( latest.file_url ) + '" target="_blank" rel="noopener noreferrer">View file</a>' : '' ) +
						( c.approval_url ? ' · <button type="button" class="ypn-link" data-ypn-copy="' + escAttr( c.approval_url ) + '">Copy approval link</button>' : '' ) +
					'</p>'
					: '' ) +
				// Every earlier proof for this design (the old Proofs list, folded in here).
				( c.proofs && c.proofs.length > 1
					? '<details class="ypn-proof__older"><summary>' + ( c.proofs.length - 1 ) + ' earlier ' + ( 2 === c.proofs.length ? 'proof' : 'proofs' ) + '</summary><ul>' +
						c.proofs.slice( 1 ).map( function ( p ) {
							return '<li>' + esc( new Date( p.date ).toLocaleDateString( undefined, { month: 'short', day: 'numeric', year: 'numeric' } ) ) +
								( p.file_url ? ' · <a href="' + escAttr( p.file_url ) + '" target="_blank" rel="noopener noreferrer">View file</a>' : '' ) + '</li>';
						} ).join( '' ) + '</ul></details>'
					: '' ) +
				dropZone +
				'<p class="ypn-proof__foot"><a href="#/orders/' + c.id + '">Open in Custom Orders &rsaquo;</a></p>' +
			'</section>'
		);
	}

	/* Order notes: WooCommerce's own notes (status changes, payments,
	   staff notes), newest first. A note can be private or sent to the
	   customer, who gets it by email. */
	function orderNotesHtml( notes ) {
		return '<div class="ypn-notes" data-ypn-notes-list>' + ( notes.length ? notes.map( function ( n ) {
			return '<div class="ypn-note' + ( n.customer ? ' is-customer' : ( n.by ? '' : ' is-system' ) ) + '">' +
				'<div class="ypn-note__text">' + n.content + '</div>' +
				'<div class="ypn-note__meta">' +
					( n.customer ? '<span class="ypn-pill ypn-pill--cy">Sent to customer</span>' : '' ) +
					'<span>' + esc( n.by || 'System' ) + ( n.date ? ' · ' + esc( new Date( n.date ).toLocaleString( undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' } ) ) : '' ) + '</span>' +
					'<button type="button" class="ypn-link" data-ypn-note-del="' + n.id + '">Delete</button>' +
				'</div>' +
			'</div>';
		} ).join( '' ) : '<p class="yp-field__hint">No notes yet.</p>' ) + '</div>';
	}

	YP.views.order = function ( viewEl, subId ) {
		var id = parseInt( subId, 10 );
		// "#/order/1188-remake" opens with the remake form ready (next/remakes.js).
		var startRemake = /-remake$/.test( String( subId || '' ) );
		var remakesCard = null;
		var titleEl = document.querySelector( '[data-yp-title]' );
		if ( ! id ) {
			window.location.hash = '#/production';
			return;
		}

		viewEl.innerHTML = '<p class="yp-field__hint">Loading&hellip;</p>';

		function load() {
			YP.request( api( 'admin/order/' + id ) ).then( function ( order ) {
				var ids = [];
				order.items.forEach( function ( item ) {
					if ( item.custom_order_id && ids.indexOf( item.custom_order_id ) === -1 ) {
						ids.push( item.custom_order_id );
					}
				} );
				return Promise.all( ids.map( function ( customId ) {
					return YP.request( api( 'admin/custom-order/' + customId ) ).catch( function () { return null; } );
				} ) ).then( function ( customOrders ) {
					draw( order, customOrders.filter( Boolean ) );
				} );
			} ).catch( function ( error ) {
				viewEl.innerHTML = '<p class="yp-form__error">Couldn’t load this order: ' + esc( error.message ) + '</p><a class="ypn-btn" href="#/production">Back to the board</a>';
			} );
		}

		function draw( order, customOrders ) {
			if ( ! document.body.contains( viewEl ) ) {
				return;
			}
			if ( titleEl ) {
				titleEl.textContent = 'Order ' + ( /^\d+$/.test( String( order.number ) ) ? '#' : '' ) + order.number;
			}

			var proof     = proofStageOf( customOrders );
			var paid      = !! order.date_paid;
			var unpaid    = [ 'pending', 'on-hold', 'checkout-draft', 'failed' ].indexOf( order.status ) !== -1;
			var website   = !! order.web_design;
			var printable = 'processing' === order.status && ! website;
			var shipStage = ! website && [ 'processing', 'in-production', 'curing', 'preparing', 'shipped', 'completed' ].indexOf( order.status ) !== -1;
			// Holographic, not Express: printed → Curing for 24 hours → ship.
			var canCure   = order.holo_cure && 'in-production' === order.status;
			var units     = order.items.reduce( function ( n, item ) { return n + Number( item.quantity || 0 ); }, 0 );
			var discount  = Number( order.discount_total || 0 );
			var tax       = Number( order.total_tax || 0 );
			var other     = Math.round( ( order.total - order.subtotal - order.shipping_total + discount - tax ) * 100 ) / 100;
			var needsProofFor = customOrders.filter( function ( c ) {
				return c.paid && ( 'design_in_progress' === c.status || 'proof_ready' === c.status );
			} )[ 0 ];

			var sub = [
				esc( order.customer_name || order.customer_email || 'Guest' ),
				esc( money( order.total ) ) + ( paid ? ' paid' : ' unpaid' ) + ( order.payment_method_title ? ( paid ? ' by ' : ' · ' ) + esc( order.payment_method_title ) : '' ),
				// Paid later than placed (Venmo/Zelle, pay links): show both, the queue runs from payment.
				order.date_paid && order.date && new Date( order.date_paid ) - new Date( order.date ) > 3600000
					? 'placed ' + esc( ago( order.date ) ) + ' ago, paid ' + esc( ago( order.date_paid ) ) + ' ago'
					: ( order.date ? esc( ago( order.date ) ) + ' ago' : '' )
			].filter( Boolean ).join( ' · ' );

			// Actions, most likely next step first. Admin rebuild step 4: the
			// next step is one big button, everyday ones follow, and the rest
			// fold under More (`moreActs`), nothing removed.
			var actions = [];
			var moreActs = [];
			if ( needsProofFor ) {
				actions.push( '<button type="button" class="ypn-act ypn-act--primary" data-ypn-act="proof">Upload proof <span>↑</span></button>' );
			} else if ( printable ) {
				actions.push( hasLabels( order )
					? '<a class="ypn-act ypn-act--primary" href="#/print-runs">Print it in Print runs <span>›</span></a>'
					: '<button type="button" class="ypn-act ypn-act--primary" data-ypn-act="print">Mark in production <span>›</span></button>' );
			} else if ( canCure ) {
				actions.push( '<button type="button" class="ypn-act ypn-act--primary" data-ypn-act="cure">Printed, move to Curing <span>›</span></button>' );
			}
			if ( shipStage ) {
				actions.push( '<button type="button" class="ypn-act' + ( ( 'in-production' === order.status && ! canCure ) || 'curing' === order.status || 'preparing' === order.status ? ' ypn-act--primary' : '' ) + '" data-ypn-act="label">' + ( ( order.shippo_labels || [] ).length ? 'Shipping label' : 'Buy shipping label' ) + ' <span>' + esc( order.shipping_method || '›' ) + '</span></button>' );
			}
			if ( order.payment_url ) {
				actions.push( '<button type="button" class="ypn-act" data-ypn-act="pay">Copy pay link <span>⧉</span></button>' );
			}
			if ( order.can_record_payment ) {
				actions.push( '<button type="button" class="ypn-act" data-ypn-act="record">Record a payment <span>›</span></button>' );
			}
			if ( order.editable ) {
				moreActs.push( '<button type="button" class="ypn-act" data-ypn-act="edit">Edit items <span>›</span></button>' );
			}
			if ( order.editable || order.can_add_items ) {
				moreActs.push( '<a class="ypn-act" href="#/manual-order/' + order.id + '">Add items <span>+</span></a>' );
			}
			if ( order.customer_email ) {
				actions.push( '<a class="ypn-act" href="mailto:' + escAttr( order.customer_email ) + '?subject=' + encodeURIComponent( 'Your YeffoDesign order #' + order.number ) + '">Message customer <span>›</span></a>' );
			}
			// Direct request 2026-12-25: remakes were only at the bottom of the page on a phone.
			var canRemake = paid && ! website && !! YP.mountRemakesCard;
			var isOut     = 'shipped' === order.status || 'completed' === order.status;
			if ( canRemake ) {
				( isOut ? actions : moreActs ).push( '<button type="button" class="ypn-act" data-ypn-act="remake">Remake items <span>↻</span></button>' );
			}
			moreActs.push( '<button type="button" class="ypn-act" data-ypn-act="status">Change status <span>' + esc( order.status_label ) + '</span></button>' );
			if ( order.customer_email && 'trash' !== order.status ) {
				moreActs.push( '<button type="button" class="ypn-act" data-ypn-act="email">Resend an email <span>✉</span></button>' );
				if ( [ 'processing', 'on-hold', 'in-production', 'curing', 'preparing' ].indexOf( order.status ) !== -1 ) {
					moreActs.push( '<button type="button" class="ypn-act" data-ypn-act="delay">Send delay email <span>⏳</span></button>' );
				}
			}
			moreActs.push( '<a class="ypn-act" href="' + escAttr( YP.printOrdersUrl( [ order.id ], 'slip' ) ) + '" target="_blank" rel="noopener">Print packing slip <span>⎙</span></a>' );
			moreActs.push( '<button type="button" class="ypn-act" data-ypn-act="slip">Send slip to print station <span>↗</span></button>' );
			moreActs.push( '<a class="ypn-act" href="' + escAttr( YP.printOrdersUrl( [ order.id ], 'invoice' ) ) + '" target="_blank" rel="noopener">Print invoice <span>⎙</span></a>' );
			moreActs.push( '<a class="ypn-act" href="' + escAttr( YP.printOrdersUrl( [ order.id ], 'value' ) ) + '" target="_blank" rel="noopener" title="Receipt for a UPS or carrier claim. No label details.">Print proof of value <span>⎙</span></a>' );
			moreActs.push( '<button type="button" class="ypn-act" data-ypn-act="details">Refunds &amp; all details <span>›</span></button>' );
			moreActs.push( 'trash' === order.status
				? '<button type="button" class="ypn-act" data-ypn-act="restore">Restore from trash <span>↺</span></button>'
				: '<button type="button" class="ypn-act ypn-act--quiet" data-ypn-act="trash">Move to trash <span>🗑</span></button>' );

			var shipTo = order.needs_customer_address
				? '<span class="ypn-pill ypn-pill--yel">Customer adds it when paying</span>'
				: ( order.shipping_address ? esc( addressText( order.shipping_address ) ) : '—' );

			var notes = order.customer_notes || [];
			var balance = Number( order.balance_due || 0 );
			var filesCards = customOrders.map( customerFilesCardHtml ).join( '' );
			var filesCount = customOrders.filter( function ( c ) { return !! customerFilesHtml( c ); } ).length;
			var notesCount = ( order.order_notes || [] ).length + notes.length + ( order.customer_note ? 1 : 0 );

			viewEl.innerHTML =
				'<div class="ypn-op">' +
					changeRequestHtml( order.change_request ) +
					linkedOrdersHtml( order, 'order' ) +
					( order.express_waiting
						? '<div class="ypn-banner ypn-ack">' +
							'<div><b>Express order waiting on you</b><span>Reminders go out every 30 minutes until you acknowledge it or move it to In Production.</span></div>' +
							'<button type="button" class="ypn-btn" data-ypn-express-ack>Acknowledge</button>' +
						'</div>'
						: '' ) +
					'<div class="ypn-op__sub">' +
						( order.express ? '<span class="ypn-tag-express">EXPRESS</span>' : '' ) +
						( order.holo_cure ? HOLO_TAG : '' ) +
						( order.curing_ready_at ? '<span class="ypn-muted">' + esc( curingText( order ) ) + '</span>' : '' ) +
						promiseHtml( order.promise, true ) +
						'<span class="ypn-pill ypn-pill--' + ( unpaid ? 'yel' : ( 'shipped' === order.status || 'completed' === order.status ? 'grn' : 'ink' ) ) + '">' + esc( order.status_label ) + '</span>' +
						'<span>' + sub + '</span>' +
					'</div>' +
					'<div class="ypn-card ypn-op__track">' + progressHtml( order, proof, customOrders.length > 0 ) + '</div>' +
					'<div class="ypn-op__grid">' +
						'<div class="ypn-op__main">' +
							// Admin rebuild step 4: the order's parts as tabs (all drawn, only one shown).
							'<div class="ypn-op__tabs" role="tablist">' +
								'<button type="button" class="ypn-chip is-on" role="tab" aria-selected="true" data-ypn-tab="labels">' + ( website ? 'Website' : 'Labels &amp; proof' ) + '</button>' +
								( website ? '' : '<button type="button" class="ypn-chip" role="tab" aria-selected="false" data-ypn-tab="files">Print-ready files' + ( filesCount ? ' <span>' + filesCount + '</span>' : '' ) + '</button>' ) +
								'<button type="button" class="ypn-chip" role="tab" aria-selected="false" data-ypn-tab="notes">Notes' + ( notesCount ? ' <span>' + notesCount + '</span>' : '' ) + '</button>' +
								'<button type="button" class="ypn-chip" role="tab" aria-selected="false" data-ypn-tab="details">History &amp; details</button>' +
							'</div>' +
							'<div data-ypn-tab-panel="labels">' +
							// Agreement, milestones, staging, go-live, showcase and progress reports (app.js).
							( website ? '<div class="ypn-wd" data-ypn-wd></div>' : '' ) +
							customOrders.map( function ( c ) { return proofCardHtml( c, true ); } ).join( '' ) +
							'<section class="ypn-card">' +
								'<h3 class="ypn-card__title">' + ( website ? 'Items' : 'Labels &amp; items' ) + ' <span>' + ( order.label_summary ? '<b class="ypn-count">' + esc( order.label_summary ) + '</b> · ' : '' ) + order.items.length + ( 1 === order.items.length ? ' line' : ' lines' ) + ( order.label_summary ? '' : ' · ' + units + ' total' ) + '</span>' +
									( order.designed ? '<a class="ypn-more ypn-more--sheet" href="#/design-sheet/' + order.id + '" data-ypn-design-sheet title="All labels at a glance, in a window beside your design app">Production view <span class="ypn-pill ypn-pill--' + ( order.designed.done === order.designed.total ? 'grn' : 'ink' ) + '">' + order.designed.done + '/' + order.designed.total + ' designed</span></a>' : '' ) +
									( ( order.label_lines || [] ).length ? '<button type="button" class="ypn-more" data-ypn-edit-labels>Edit labels</button>' : '' ) +
									( ( order.template_lines || [] ).length ? '<button type="button" class="ypn-more" data-ypn-change-template>Change template</button>' : '' ) +
								'</h3>' +
								'<div data-ypn-label-form hidden></div>' +
								( order.items.length ? '<div class="ypn-labs">' + order.items.map( labelCardHtml ).join( '' ) + '</div>' : '<p class="yp-field__hint">No items on this order.</p>' ) +
								// YeffoVault cases: their Bambu Studio file (vault.js).
								( YP.vaultHtml ? order.items.map( function ( item ) { return YP.vaultHtml( item, order.number || order.id, order.id ); } ).join( '' ) : '' ) +
								// 3D prints: filament in grams and the Printed button (filament.js).
								( YP.filamentHtml ? order.items.map( function ( item ) { return YP.filamentHtml( item, order.id ); } ).join( '' ) : '' ) +
							'</section>' +
							'</div>' +
							// One spot for print-ready files: what the customer uploaded, plus
							// their finished labels as one SVG -> print sheets (print-art.js).
							( website ? '' : '<div data-ypn-tab-panel="files" hidden>' +
								filesCards +
								( YP.mountPrintArtCard ? '<section class="ypn-card ypn-pa" data-ypn-print-art></section>' : '' ) +
								( filesCards || YP.mountPrintArtCard ? '' : '<p class="yp-field__hint">No print-ready files on this order.</p>' ) +
							'</div>' ) +
							'<div data-ypn-tab-panel="notes" hidden>' +
							( order.customer_note
								? '<section class="ypn-card"><h3 class="ypn-card__title">Note from the customer</h3><p class="ypn-op__note">' + esc( order.customer_note ) + '</p></section>'
								: '' ) +
							( notes.length
								? '<section class="ypn-card"><h3 class="ypn-card__title">Your notes on this customer <span>' + notes.length + '</span></h3>' +
									notes.slice( 0, 3 ).map( function ( n ) { return '<p class="ypn-op__note">' + esc( n.note ) + '</p>'; } ).join( '' ) +
								'</section>'
								: '' ) +
							'<section class="ypn-card ypn-ordernotes"><h3 class="ypn-card__title">Order notes <span>' + ( order.order_notes || [] ).length + '</span></h3>' +
								'<div class="ypn-note-add">' +
									'<textarea rows="2" placeholder="Add a note&hellip;" data-ypn-note-text></textarea>' +
									'<div class="ypn-note-add__row">' +
										'<label class="ypn-check"><input type="checkbox" data-ypn-note-customer> Email it to the customer</label>' +
										'<button type="button" class="ypn-btn" data-ypn-note-add>Add note</button>' +
									'</div>' +
									'<div data-ypn-note-error></div>' +
								'</div>' +
								orderNotesHtml( order.order_notes || [] ) +
							'</section>' +
							'</div>' +
							'<div data-ypn-tab-panel="details" hidden>' +
							// What the old pop-out order window held, opened on demand.
							'<details class="ypn-card ypn-op__more" data-ypn-more>' +
								'<summary class="ypn-card__title">Status, payments &amp; editing <span>status, record payment, refunds, Shippo, edit order</span></summary>' +
								'<div data-ypn-inline-host="' + order.id + '"></div>' +
							'</details>' +
							'</div>' +
						'</div>' +
						'<aside class="ypn-op__side">' +
							'<section class="ypn-card ypn-acts"><h3 class="ypn-card__title">' + ( /ypn-act--primary/.test( actions[ 0 ] || '' ) ? 'Next step' : 'Actions' ) + '</h3>' + actions.join( '' ) +
								'<details class="ypn-acts__more"><summary class="ypn-act">More <span>' + moreActs.length + '</span></summary>' + moreActs.join( '' ) + '</details>' +
							'</section>' +
							'<section class="ypn-card" data-ypn-shipto><h3 class="ypn-card__title">Ship to <button type="button" class="ypn-more" data-ypn-edit-details>Edit</button></h3>' + kv( [
								[ 'Name', esc( order.customer_name || '—' ) ],
								[ 'Address', '<span class="ypn-pre">' + shipTo + '</span>' ],
								[ 'Method', esc( order.shipping_method || ( order.customer_picks_shipping ? 'Customer picks when paying' : '—' ) ) ],
								order.customer_email ? [ 'Email', '<a href="mailto:' + escAttr( order.customer_email ) + '">' + esc( order.customer_email ) + '</a>' ] : null,
								order.customer_phone ? [ 'Phone', '<a href="tel:' + escAttr( order.customer_phone ) + '">' + esc( order.customer_phone ) + '</a>' ] : null
							] ) + '</section>' +
							'<section class="ypn-card"><h3 class="ypn-card__title">Payment</h3>' + kv( [
								[ 'Items', esc( money( order.subtotal ) ) ],
								[ 'Shipping', esc( money( order.shipping_total ) ) ],
								discount > 0 ? [ 'Discount', '−' + esc( money( discount ) ) ] : null,
								other > 0 ? [ 'Fees', esc( money( other ) ) ] : null,
								other < 0 ? [ 'Set discount', '−' + esc( money( -other ) ) ] : null,
								tax > 0 ? [ 'Tax', esc( money( tax ) ) ] : null,
								[ 'Total', '<b>' + esc( money( order.total ) ) + '</b>' ],
								paid
									? [ 'Paid', '<b class="ypn-good">' + esc( money( order.total ) ) + ( order.payment_method_title ? ' ' + esc( order.payment_method_title ) : '' ) + '</b>' ]
									: [ 'Paid', Number( order.amount_received || 0 ) > 0 ? esc( money( order.amount_received ) ) + ' so far' : 'Not yet' ],
								! paid && balance > 0 && Number( order.amount_received || 0 ) > 0 ? [ 'Still owed', '<b class="ypn-bad">' + esc( money( balance ) ) + '</b>' ] : null,
								Number( order.total_refunded || 0 ) > 0 ? [ 'Refunded', esc( money( order.total_refunded ) ) ] : null
							] ) + '</section>' +
							( canRemake ? '<section class="ypn-card ypn-rm-card" data-ypn-remakes></section>' : '' ) +
							( paid && YP.mountProfitCard ? '<section class="ypn-card ypn-profit-card" data-ypn-profit></section>' : '' ) +
							'<p class="ypn-op__woo"><a href="' + escAttr( order.edit_url ) + '" target="_blank" rel="noopener noreferrer">Open in WooCommerce &rarr;</a></p>' +
						'</aside>' +
					'</div>' +
					// Phone: the main step stays under your thumb.
					'<div class="ypn-op__sticky">' +
						( shipStage ? '<button type="button" class="ypn-btn" data-ypn-act="label">Label</button>' : '' ) +
						( canRemake && isOut ? '<button type="button" class="ypn-btn" data-ypn-act="remake">Remake</button>' : '' ) +
						( needsProofFor
							? '<button type="button" class="ypn-btn ypn-btn--primary" data-ypn-act="proof">Upload proof</button>'
							: ( printable
								? ( hasLabels( order ) ? '<a class="ypn-btn ypn-btn--primary" href="#/print-runs">Print runs</a>' : '<button type="button" class="ypn-btn ypn-btn--primary" data-ypn-act="print">Mark in production</button>' )
								: '<button type="button" class="ypn-btn ypn-btn--primary" data-ypn-act="details">All details</button>' ) ) +
					'</div>' +
				'</div>';

			bind( order, needsProofFor );
		}

		function bind( order, needsProofFor ) {
			bindNotes( order );
			viewEl.querySelectorAll( '[data-ypn-tab]' ).forEach( function ( tab ) {
				tab.addEventListener( 'click', function () {
					var name = tab.getAttribute( 'data-ypn-tab' );
					viewEl.querySelectorAll( '[data-ypn-tab]' ).forEach( function ( t ) {
						var on = t === tab;
						t.classList.toggle( 'is-on', on );
						t.setAttribute( 'aria-selected', on ? 'true' : 'false' );
					} );
					viewEl.querySelectorAll( '[data-ypn-tab-panel]' ).forEach( function ( panel ) {
						panel.hidden = panel.getAttribute( 'data-ypn-tab-panel' ) !== name;
					} );
					var box = 'details' === name ? viewEl.querySelector( '[data-ypn-more]' ) : null;
					if ( box && ! box.open ) {
						box.open = true;
					}
				} );
			} );
			if ( YP.mountRemakesCard ) {
				remakesCard = YP.mountRemakesCard( viewEl.querySelector( '[data-ypn-remakes]' ), order.id, startRemake );
				startRemake = false;
			}
			if ( YP.mountProfitCard ) {
				YP.mountProfitCard( viewEl.querySelector( '[data-ypn-profit]' ), order.id );
			}
			if ( YP.mountPrintArtCard ) {
				YP.mountPrintArtCard( viewEl.querySelector( '[data-ypn-print-art]' ), order.id );
			}
			var more = viewEl.querySelector( '[data-ypn-more]' );
			if ( more ) {
				more.addEventListener( 'toggle', function () {
					var host = more.querySelector( '[data-ypn-inline-host]' );
					if ( more.open && host && ! host.querySelector( '[data-yp-body]' ) ) {
						YP.embedWcOrderDetail( order.id, host );
					}
				} );
				if ( pendingFocus ) {
					YP.next.openDetails( order.id, pendingFocus );
				}
			}
			var wd = viewEl.querySelector( '[data-ypn-wd]' );
			if ( wd && YP.loadWebDesignPanel ) {
				YP.loadWebDesignPanel( order, wd );
			}
			viewEl.querySelector( '[data-ypn-edit-details]' ).addEventListener( 'click', function () { editDetails( order ); } );
			var sheetLink = viewEl.querySelector( '[data-ypn-design-sheet]' );
			if ( sheetLink && YP.openDesignSheet ) {
				sheetLink.addEventListener( 'click', function ( e ) {
					e.preventDefault();
					YP.openDesignSheet( order.id );
				} );
			}
			var editLabelsButton = viewEl.querySelector( '[data-ypn-edit-labels]' );
			if ( editLabelsButton ) {
				editLabelsButton.addEventListener( 'click', function () { editLabels( order ); } );
			}
			var changeTemplateButton = viewEl.querySelector( '[data-ypn-change-template]' );
			if ( changeTemplateButton ) {
				changeTemplateButton.addEventListener( 'click', function () { changeTemplate( order ); } );
			}
			bindChangeRequest( order );

			var ack = viewEl.querySelector( '[data-ypn-express-ack]' );
			if ( ack ) {
				ack.addEventListener( 'click', function () {
					ack.disabled = true;
					ack.textContent = 'Acknowledging…';
					acknowledgeExpress( order.id ).then( load ).catch( function ( error ) {
						ack.disabled = false;
						ack.textContent = 'Acknowledge';
						window.alert( 'Couldn’t acknowledge: ' + error.message );
					} );
				} );
			}

			viewEl.querySelectorAll( '[data-ypn-act]' ).forEach( function ( button ) {
				button.addEventListener( 'click', function () {
					var act = button.getAttribute( 'data-ypn-act' );
					if ( 'proof' === act && needsProofFor ) {
						var input = viewEl.querySelector( '[data-ypn-proof-file="' + needsProofFor.id + '"]' );
						if ( input ) {
							input.click();
						}
					} else if ( 'print' === act ) {
						button.disabled = true;
						button.textContent = 'Sending…';
						sendOrderToPrinter( order.id ).then( load ).catch( function ( error ) {
							button.disabled = false;
							button.textContent = 'Mark in production';
							window.alert( 'Couldn’t move it to In production: ' + error.message );
						} );
					} else if ( 'cure' === act ) {
						button.disabled = true;
						button.textContent = 'Moving…';
						moveToCuring( order.id ).then( load ).catch( function ( error ) {
							button.disabled = false;
							button.textContent = 'Printed, move to Curing';
							window.alert( 'Couldn’t move it to Curing: ' + error.message );
						} );
					} else if ( 'slip' === act ) {
						button.disabled = true;
						YP.request( api( 'admin/next/print-queue' ), {
							method: 'POST',
							headers: { 'Content-Type': 'application/json' },
							body: JSON.stringify( { order_id: order.id, kind: 'slip' } )
						} ).then( function ( r ) {
							button.innerHTML = ( r.script_online ? 'Slip sent to the print station ✓' : 'Slip queued, prints when the station is on' ) + ' <span>↗</span>';
						} ).catch( function ( error ) {
							button.disabled = false;
							window.alert( 'Couldn’t send the slip: ' + error.message );
						} );
					} else if ( 'pay' === act ) {
						copyText( order.payment_url, button );
					} else if ( 'remake' === act ) {
						if ( remakesCard ) {
							remakesCard.open();
						}
					} else if ( 'label' === act ) {
						window.location.hash = '#/ship/' + order.id;
					} else if ( 'record' === act ) {
						YP.next.openDetails( order.id, 'Payment received' );
					} else if ( 'edit' === act ) {
						YP.next.openDetails( order.id, 'edit' );
					} else if ( 'status' === act ) {
						YP.next.openDetails( order.id, 'Status' );
					} else if ( 'email' === act ) {
						resendEmail( order, load );
					} else if ( 'delay' === act ) {
						YP.delayEmailModal( [ order.id ], load );
					} else if ( 'trash' === act || 'restore' === act ) {
						var run = function () {
							button.disabled = true;
							YP.request( api( 'admin/orders/bulk' ), {
								method: 'POST',
								headers: { 'Content-Type': 'application/json' },
								body: JSON.stringify( { ids: [ order.id ], action: act } )
							} ).then( function ( result ) {
								if ( result.failed && result.failed.length ) {
									throw new Error( 'the order couldn’t be changed' );
								}
								if ( 'trash' === act ) {
									window.location.hash = '#/order-history';
								} else {
									load();
								}
							} ).catch( function ( error ) {
								button.disabled = false;
								window.alert( 'Couldn’t do that: ' + error.message );
							} );
						};
						if ( 'trash' === act ) {
							YP.confirmModal( { title: 'Move order ' + order.number + ' to the trash?', message: 'It leaves your order lists. You can restore it from All orders › Trash.', confirmLabel: 'Move to trash', danger: true, onConfirm: run } );
						} else {
							run();
						}
					} else {
						YP.next.openDetails( order.id );
					}
				} );
			} );

			viewEl.querySelectorAll( '[data-ypn-copy]' ).forEach( function ( button ) {
				button.addEventListener( 'click', function () { copyText( button.getAttribute( 'data-ypn-copy' ), button ); } );
			} );

			viewEl.querySelectorAll( '[data-ypn-drop-proof]' ).forEach( function ( zone ) {
				var customId = parseInt( zone.getAttribute( 'data-ypn-drop-proof' ), 10 );
				var input = zone.querySelector( 'input[type="file"]' );

				function send( file ) {
					input.value = ''; // So picking the same file again after an error still fires change.
					if ( ! file || zone.classList.contains( 'is-busy' ) ) {
						return;
					}
					zone.classList.add( 'is-busy' );
					zone.querySelector( 'b' ).textContent = 'Sending ' + file.name + '…';
					uploadProof( file, customId ).then( load ).catch( function ( error ) {
						zone.classList.remove( 'is-busy' );
						zone.querySelector( 'b' ).textContent = 'Couldn’t send the proof: ' + error.message;
					} );
				}

				input.addEventListener( 'change', function () { send( input.files[ 0 ] ); } );
				zone.addEventListener( 'dragover', function ( event ) {
					event.preventDefault();
					zone.classList.add( 'is-over' );
				} );
				zone.addEventListener( 'dragleave', function () { zone.classList.remove( 'is-over' ); } );
				zone.addEventListener( 'drop', function ( event ) {
					event.preventDefault();
					zone.classList.remove( 'is-over' );
					send( event.dataTransfer.files[ 0 ] );
				} );
			} );
		}

		function bindNotes( order ) {
			var card = viewEl.querySelector( '.ypn-ordernotes' );
			var text = card.querySelector( '[data-ypn-note-text]' );
			var add = card.querySelector( '[data-ypn-note-add]' );
			var errorEl = card.querySelector( '[data-ypn-note-error]' );

			function redraw( notes ) {
				order.order_notes = notes;
				card.querySelector( '[data-ypn-notes-list]' ).outerHTML = orderNotesHtml( notes );
				card.querySelector( '.ypn-card__title span' ).textContent = String( notes.length );
			}

			add.addEventListener( 'click', function () {
				var note = text.value.trim();
				var customerBox = card.querySelector( '[data-ypn-note-customer]' );
				if ( ! note ) {
					return;
				}
				add.disabled = true;
				errorEl.innerHTML = '';
				YP.request( api( 'admin/order/' + order.id + '/notes' ), {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify( { note: note, customer: customerBox.checked } )
				} ).then( function ( notes ) {
					text.value = '';
					customerBox.checked = false;
					redraw( notes );
				} ).catch( function ( error ) {
					errorEl.innerHTML = '<p class="yp-form__error">' + esc( error.message ) + '</p>';
				} ).then( function () { add.disabled = false; } );
			} );

			card.addEventListener( 'click', function ( event ) {
				var del = event.target.closest( '[data-ypn-note-del]' );
				if ( ! del ) {
					return;
				}
				YP.confirmModal( {
					title: 'Delete this note?',
					message: 'It’s removed from the order. A note already emailed to the customer stays in their inbox.',
					confirmLabel: 'Delete note',
					danger: true,
					onConfirm: function () {
						YP.request( api( 'admin/order/' + order.id + '/notes/' + del.getAttribute( 'data-ypn-note-del' ) ), { method: 'DELETE' } )
							.then( redraw )
							.catch( function ( error ) { window.alert( 'Couldn’t delete the note: ' + error.message ); } );
					}
				} );
			} );
		}

		/* Edit the customer's contact details and shipping address on any
		   order, paid or not, in place of the Ship to card. */
		// Customer's label change request: Approve applies it, Decline
		// emails them (with an optional reason) and leaves the order as is.
		function bindChangeRequest( order ) {
			var box = viewEl.querySelector( '[data-ypn-change]' );
			if ( ! box ) {
				return;
			}
			var error = box.querySelector( '[data-ypn-change-error]' );
			function answer( action, button, message ) {
				button.disabled = true;
				button.textContent = 'approve' === action ? 'Applying…' : 'Sending…';
				YP.request( api( 'admin/order/' + order.id + '/change-request' ), {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify( { action: action, message: message || '' } )
				} ).then( load ).catch( function ( e ) {
					button.disabled = false;
					button.textContent = 'approve' === action ? 'Approve and apply' : 'Send';
					error.innerHTML = '<p class="yp-form__error">' + esc( e.message ) + '</p>';
				} );
			}
			box.querySelector( '[data-ypn-change-approve]' ).addEventListener( 'click', function ( event ) {
				answer( 'approve', event.currentTarget );
			} );
			box.querySelector( '[data-ypn-change-decline]' ).addEventListener( 'click', function () {
				box.querySelector( '[data-ypn-change-why]' ).hidden = false;
			} );
			box.querySelector( '[data-ypn-change-send]' ).addEventListener( 'click', function ( event ) {
				answer( 'decline', event.currentTarget, box.querySelector( '[data-ypn-change-why] textarea' ).value );
			} );
		}

		// Labels card › Edit label details: each label's own fields
		// (compound, strength, colors…), until the order ships.
		function editLabels( order ) {
			var form = viewEl.querySelector( '[data-ypn-label-form]' );
			var list = form.nextElementSibling;
			form.hidden = false;
			if ( list ) {
				list.style.display = 'none'; // .ypn-labs sets its own display, which beats [hidden].
			}
			// Unpaid orders also change quantities here (repriced on save).
			var qtyEditable = !! order.label_qty_editable;
			form.innerHTML =
				order.label_lines.map( function ( line, lineIndex ) {
					return '<div class="ypn-lfe">' +
						'<h4 class="ypn-form__h">' + ( lineIndex + 1 ) + '. ' + esc( line.name ) +
							( line.details ? ' <span class="ypn-lfe__meta">' + esc( line.details ) + '</span>' : '' ) +
							( 'number' === typeof line.total ? ' <span class="ypn-lfe__meta">· ' + esc( money( line.total ) ) + '</span>' : '' ) +
						'</h4>' +
						line.labels.map( function ( label ) {
							var qty = qtyEditable
								? '<label class="yp-field ypn-lfe__qty"><span class="yp-field__label">Quantity</span><input type="number" min="1" step="1" inputmode="numeric" data-ypn-lq="' + escAttr( line.item_id + '|' + label.index ) + '" data-ypn-lq-was="' + escAttr( label.quantity ) + '" value="' + escAttr( label.quantity ) + '"></label>'
								: '';
							return ( line.labels.length > 1 ? '<div class="ypn-lfe__lab">Label ' + ( label.index + 1 ) + ( qtyEditable ? '' : ' · qty ' + label.quantity ) + '</div>' : ( qtyEditable ? '' : '<div class="ypn-lfe__lab">Qty ' + label.quantity + '</div>' ) ) +
								'<div class="ypn-lfe__grid">' + qty + label.fields.map( function ( field ) {
									return labelFieldHtml( line.item_id, label.index, field );
								} ).join( '' ) + '</div>';
						} ).join( '' ) +
					'</div>';
				} ).join( '' ) +
				'<div data-ypn-labels-error></div>' +
				'<div class="ypn-form__acts"><button type="button" class="ypn-btn ypn-btn--primary" data-ypn-labels-save>Save changes</button><button type="button" class="ypn-btn" data-ypn-labels-cancel>Cancel</button></div>' +
				'<p class="ypn-muted">' + ( qtyEditable
					? 'Saved as an order note. The customer isn’t emailed. Saving prices every label line at the bulk tier the whole order reaches (hand-set prices stay), and the pay link charges the new total. Size and material go through Add items.'
					: 'Saved as an order note. The customer isn’t emailed. The order is paid, so quantity, size and material changes go through Add items or a new order.' ) + '</p>';

			mountLogoBoxes( form, order.label_lines );
			form.querySelector( '[data-ypn-labels-cancel]' ).addEventListener( 'click', load );
			form.querySelector( '[data-ypn-labels-save]' ).addEventListener( 'click', function ( event ) {
				var button = event.currentTarget;
				var changes = {};
				form.querySelectorAll( '[data-ypn-lf]' ).forEach( function ( input ) {
					var parts = input.getAttribute( 'data-ypn-lf' ).split( '|' );
					changes[ parts[ 0 ] ] = changes[ parts[ 0 ] ] || {};
					changes[ parts[ 0 ] ][ parts[ 1 ] ] = changes[ parts[ 0 ] ][ parts[ 1 ] ] || {};
					changes[ parts[ 0 ] ][ parts[ 1 ] ][ parts.slice( 2 ).join( '|' ) ] = input.value;
				} );
				var quantities = {};
				var badQty = false;
				form.querySelectorAll( '[data-ypn-lq]' ).forEach( function ( input ) {
					var parts = input.getAttribute( 'data-ypn-lq' ).split( '|' );
					var value = String( input.value ).trim();
					if ( ! /^[1-9][0-9]*$/.test( value ) ) {
						badQty = true;
						return;
					}
					if ( value !== input.getAttribute( 'data-ypn-lq-was' ) ) {
						quantities[ parts[ 0 ] ] = quantities[ parts[ 0 ] ] || {};
						quantities[ parts[ 0 ] ][ parts[ 1 ] ] = parseInt( value, 10 );
					}
				} );
				if ( badQty ) {
					form.querySelector( '[data-ypn-labels-error]' ).innerHTML = '<p class="yp-form__error">Quantity must be a whole number, 1 or more, for every label.</p>';
					return;
				}
				button.disabled = true;
				button.textContent = 'Saving…';
				YP.request( api( 'admin/order/' + order.id + '/label-details' ), {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify( { changes: changes, quantities: quantities } )
				} ).then( load ).catch( function ( error ) {
					button.disabled = false;
					button.textContent = 'Save changes';
					form.querySelector( '[data-ypn-labels-error]' ).innerHTML = '<p class="yp-form__error">' + esc( error.message ) + '</p>';
				} );
			} );
		}

		// Labels card › Change template: move a label line to another
		// design (class-order-template-change.php). Pick the line, find
		// the design, check the carried-over details, save.
		function changeTemplate( order ) {
			var form = viewEl.querySelector( '[data-ypn-label-form]' );
			var list = form.nextElementSibling;
			var lines = order.template_lines;
			var state = { line: 1 === lines.length ? lines[ 0 ] : null, plan: null };
			var asked = 0; // Only the newest plan request may draw.
			form.hidden = false;
			if ( list ) {
				list.style.display = 'none';
			}

			function lineText( line ) {
				return line.name + ( line.details ? ' · ' + line.details : '' ) + ' · ' + line.quantity + ( 1 === line.quantity ? ' label' : ' labels' );
			}

			function send( body ) {
				return YP.request( api( 'admin/order/' + order.id + '/change-template' ), {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify( Object.assign( { item_ids: state.line.item_ids }, body ) )
				} );
			}

			function showError( error ) {
				form.querySelector( '[data-ypn-ct-error]' ).innerHTML = '<p class="yp-form__error">' + esc( error.message ) + '</p>';
			}

			/* What's typed in the form now, as { label index: { field id: value } }. */
			function readLabels() {
				var labels = {};
				form.querySelectorAll( '[data-ypn-lf]' ).forEach( function ( input ) {
					var parts = input.getAttribute( 'data-ypn-lf' ).split( '|' );
					labels[ parts[ 1 ] ] = labels[ parts[ 1 ] ] || {};
					labels[ parts[ 1 ] ][ parts.slice( 2 ).join( '|' ) ] = input.value;
				} );
				return labels;
			}

			function drawSearch() {
				form.innerHTML =
					'<div class="ypn-lfe">' +
						'<h4 class="ypn-form__h">Change template</h4>' +
						( lines.length > 1
							? '<label class="yp-field"><span class="yp-field__label">Which line?</span><select data-ypn-ct-line><option value="">Choose a line…</option>' +
								lines.map( function ( line, i ) {
									return '<option value="' + i + '"' + ( line === state.line ? ' selected' : '' ) + '>' + esc( ( i + 1 ) + '. ' + lineText( line ) ) + '</option>';
								} ).join( '' ) + '</select></label>'
							: '<p class="ypn-muted">Now: ' + esc( lineText( lines[ 0 ] ) ) + '</p>' ) +
						'<label class="yp-field"><span class="yp-field__label">Find the right design</span><input type="search" data-ypn-ct-search autocomplete="off" placeholder="Design name"></label>' +
						'<div class="ypn-ct__results" data-ypn-ct-results></div>' +
						'<div data-ypn-ct-error></div>' +
						'<div class="ypn-form__acts"><button type="button" class="ypn-btn" data-ypn-ct-cancel>Cancel</button></div>' +
					'</div>';
				form.querySelector( '[data-ypn-ct-cancel]' ).addEventListener( 'click', load );
				var lineSelect = form.querySelector( '[data-ypn-ct-line]' );
				if ( lineSelect ) {
					lineSelect.addEventListener( 'change', function () { state.line = lines[ lineSelect.value ] || null; } );
				}

				var search = form.querySelector( '[data-ypn-ct-search]' );
				var results = form.querySelector( '[data-ypn-ct-results]' );
				var timer = null;
				var searched = 0;
				function find() {
					var term = search.value.trim();
					var mine = ++searched;
					YP.request( yeffoprintAdminApp.wpApiUrl + 'yp_template?' + ( term ? 'search=' + encodeURIComponent( term ) + '&' : '' ) + 'status=publish&per_page=24&orderby=' + ( term ? 'relevance&order=desc' : 'date&order=desc' ) + '&context=edit&_embed=wp:featuredmedia' ).then( function ( posts ) {
						if ( mine !== searched ) {
							return;
						}
						results.innerHTML = posts.length ? posts.map( function ( post ) {
							var media = post._embedded && post._embedded[ 'wp:featuredmedia' ] ? post._embedded[ 'wp:featuredmedia' ][ 0 ] : null;
							var sizes = media && media.media_details && media.media_details.sizes ? media.media_details.sizes : {};
							var image = sizes.medium ? sizes.medium.source_url : ( media && media.source_url ) || '';
							return '<button type="button" class="ypn-ct__design" data-ypn-ct-pick="' + post.id + '">' +
								( image ? '<img src="' + escAttr( image ) + '" alt="" loading="lazy">' : '<span class="ypn-ct__noimg"></span>' ) +
								'<b>' + esc( post.title.raw || post.title.rendered ) + '</b>' +
								( post.yp_customer ? '<small>Private design for ' + esc( post.yp_customer.name ) + '</small>' : '' ) + '</button>';
						} ).join( '' ) : '<p class="ypn-muted">No designs match.</p>';
					} ).catch( function ( error ) {
						if ( mine === searched ) {
							showError( error );
						}
					} );
				}
				search.addEventListener( 'input', function () {
					clearTimeout( timer );
					timer = setTimeout( find, 300 );
				} );
				results.addEventListener( 'click', function ( event ) {
					var pick = event.target.closest( '[data-ypn-ct-pick]' );
					if ( ! pick ) {
						return;
					}
					if ( ! state.line ) {
						showError( { message: 'Choose which line to change first.' } );
						return;
					}
					loadPlan( { template_id: parseInt( pick.getAttribute( 'data-ypn-ct-pick' ), 10 ) } );
				} );
				find();
			}

			/* keep: what staff already typed, put back after a size or material change. */
			function loadPlan( body, keep ) {
				var mine = ++asked;
				form.querySelector( '[data-ypn-ct-error]' ).innerHTML = '<p class="ypn-muted">Loading…</p>';
				return send( body ).then( function ( plan ) {
					if ( mine !== asked ) {
						return;
					}
					if ( keep ) {
						plan.labels.forEach( function ( label ) {
							label.fields.forEach( function ( field ) {
								if ( keep[ label.index ] && undefined !== keep[ label.index ][ field.id ] ) {
									field.value = keep[ label.index ][ field.id ];
								}
							} );
						} );
					}
					state.plan = plan;
					drawPlan();
				} ).catch( function ( error ) {
					if ( mine === asked ) {
						showError( error );
					}
				} );
			}

			function selectHtml( attr, label, options, value ) {
				return '<label class="yp-field"><span class="yp-field__label">' + label + '</span><select ' + attr + '>' +
					( value ? '' : '<option value="">Choose…</option>' ) +
					options.map( function ( o ) {
						return '<option value="' + o.id + '"' + ( o.id === value ? ' selected' : '' ) + '>' + esc( o.name ) + '</option>';
					} ).join( '' ) + '</select></label>';
			}

			function drawPlan() {
				var plan = state.plan;
				var must = [];
				if ( ! plan.size_id ) { must.push( 'size' ); }
				if ( ! plan.material_id ) { must.push( 'material' ); }
				var notes = ( must.length ? [ 'The new design doesn’t come in this line’s ' + must.join( ' or ' ) + '. Choose another.' ] : [] ).concat( plan.warnings, plan.notes );
				var priced = plan.reprices
					? 'A new size or material updates the price, and the pay link charges the new total.'
					: 'The order is paid, so its price stays the same.';
				form.innerHTML =
					'<div class="ypn-lfe">' +
						'<h4 class="ypn-form__h">' + esc( plan.from ) + ' → ' + esc( plan.title ) + ' <button type="button" class="ypn-more" data-ypn-ct-back>Pick another design</button></h4>' +
						( notes.length ? '<ul class="ypn-ct__notes">' + notes.map( function ( n ) { return '<li>' + esc( n ) + '</li>'; } ).join( '' ) + '</ul>' : '' ) +
						'<div class="ypn-lfe__grid">' +
							selectHtml( 'data-ypn-ct-size', 'Size', plan.sizes, plan.size_id ) +
							selectHtml( 'data-ypn-ct-material', 'Material', plan.materials, plan.material_id ) +
						'</div>' +
						plan.labels.map( function ( label ) {
							return '<div class="ypn-lfe__lab">' + ( plan.labels.length > 1 ? 'Label ' + ( label.index + 1 ) + ' · qty ' : 'Qty ' ) + label.quantity + '</div>' +
								'<div class="ypn-ct__pv" data-ypn-ct-pv="' + label.index + '"></div>' +
								'<div class="ypn-lfe__grid">' + label.fields.map( function ( field ) {
									return labelFieldHtml( plan.item_id, label.index, field );
								} ).join( '' ) + '</div>';
						} ).join( '' ) +
					'</div>' +
					'<div data-ypn-ct-error></div>' +
					'<div class="ypn-form__acts"><button type="button" class="ypn-btn ypn-btn--primary" data-ypn-ct-save' + ( must.length ? ' disabled' : '' ) + '>Change template</button><button type="button" class="ypn-btn" data-ypn-ct-cancel>Cancel</button></div>' +
					'<p class="ypn-muted">' + priced + ' Quantities stay the same. Saved as an order note. The customer isn’t emailed.</p>';

				mountLogoBoxes( form, [ { item_id: plan.item_id, labels: plan.labels } ] );
				form.querySelector( '[data-ypn-ct-cancel]' ).addEventListener( 'click', load );
				form.querySelector( '[data-ypn-ct-back]' ).addEventListener( 'click', drawSearch );
				[ 'size', 'material' ].forEach( function ( what ) {
					form.querySelector( '[data-ypn-ct-' + what + ']' ).addEventListener( 'change', function () {
						loadPlan( {
							template_id: plan.template_id,
							size_id: parseInt( form.querySelector( '[data-ypn-ct-size]' ).value, 10 ) || 0,
							material_id: parseInt( form.querySelector( '[data-ypn-ct-material]' ).value, 10 ) || 0
						}, readLabels() );
					} );
				} );
				form.querySelector( '[data-ypn-ct-save]' ).addEventListener( 'click', function ( event ) {
					var button = event.currentTarget;
					button.disabled = true;
					button.textContent = 'Saving…';
					send( { save: true, template_id: plan.template_id, size_id: plan.size_id, material_id: plan.material_id, labels: readLabels() } ).then( load ).catch( function ( error ) {
						button.disabled = false;
						button.textContent = 'Change template';
						showError( error );
					} );
				} );

				var timer = null;
				form.querySelector( '.ypn-lfe' ).addEventListener( 'input', function () {
					clearTimeout( timer );
					timer = setTimeout( drawPictures, 350 );
				} );
				drawPictures();
			}

			/* Each label drawn by the print files' own renderer, so staff see what will print. */
			function drawPictures() {
				var plan = state.plan;
				var art = plan.preview;
				if ( ! art || ! window.YPLabelPrint ) {
					return;
				}
				var labels = readLabels();
				plan.labels.slice( 0, 12 ).forEach( function ( label ) {
					var spot = form.querySelector( '[data-ypn-ct-pv="' + label.index + '"]' );
					var stamp = String( Date.now() ) + Math.random();
					spot.setAttribute( 'data-stamp', stamp );
					window.YPLabelPrint.image( art.svg, labels[ label.index ] || {}, {
						qrSvgs: plan.qr_svgs || {},
						trimW: 640,
						trimH: art.width_in && art.height_in ? Math.round( 640 * art.height_in / art.width_in ) : Math.round( 640 * art.svg.height / art.svg.width )
					} ).then( function ( canvas ) {
						if ( stamp === spot.getAttribute( 'data-stamp' ) ) {
							spot.replaceChildren( canvas );
						}
					} ).catch( function () {
						if ( stamp === spot.getAttribute( 'data-stamp' ) ) {
							spot.textContent = 'Couldn’t draw the picture.';
						}
					} );
				} );
			}

			drawSearch();
		}

		function editDetails( order ) {
			var card = viewEl.querySelector( '[data-ypn-shipto]' );
			var hasShipping = !! ( order.shipping && order.shipping.address_1 );
			card.innerHTML =
				'<h3 class="ypn-card__title">Customer details</h3>' +
				'<h4 class="ypn-form__h">Contact &amp; billing</h4>' + YP.addressFieldsHtml( 'billing', order.billing ) +
				'<h4 class="ypn-form__h">Ship to</h4>' +
				'<label class="ypn-check"><input type="checkbox" data-ypn-same-address' + ( hasShipping ? '' : ' checked' ) + '> Same as billing</label>' +
				'<div data-ypn-ship-fields' + ( hasShipping ? '' : ' hidden' ) + '>' + YP.addressFieldsHtml( 'shipping', order.shipping ) + '</div>' +
				'<div data-ypn-details-error></div>' +
				'<div class="ypn-form__acts"><button type="button" class="ypn-btn ypn-btn--primary" data-ypn-details-save>Save</button><button type="button" class="ypn-btn" data-ypn-details-cancel>Cancel</button></div>' +
				'<p class="ypn-muted">Changes this order only. A shipping label already bought keeps the old address.</p>';

			var same = card.querySelector( '[data-ypn-same-address]' );
			same.addEventListener( 'change', function () {
				card.querySelector( '[data-ypn-ship-fields]' ).hidden = same.checked;
			} );
			card.querySelector( '[data-ypn-details-cancel]' ).addEventListener( 'click', load );
			card.querySelector( '[data-ypn-details-save]' ).addEventListener( 'click', function ( event ) {
				var button = event.currentTarget;
				var billing = YP.readAddressFields( card, 'billing' );
				var shipping = YP.readAddressFields( card, 'shipping' );
				if ( same.checked ) {
					shipping = {};
					[ 'first_name', 'last_name', 'company', 'address_1', 'address_2', 'city', 'state', 'postcode', 'country', 'phone' ].forEach( function ( key ) {
						shipping[ key ] = billing[ key ] || '';
					} );
				}
				button.disabled = true;
				button.textContent = 'Saving…';
				YP.request( api( 'admin/order/' + order.id + '/details' ), {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify( { billing: billing, shipping: shipping } )
				} ).then( load ).catch( function ( error ) {
					button.disabled = false;
					button.textContent = 'Save';
					card.querySelector( '[data-ypn-details-error]' ).innerHTML = '<p class="yp-form__error">' + esc( error.message ) + '</p>';
				} );
			} );
		}

		function onDrawerClosed() {
			if ( ! document.body.contains( viewEl ) || window.location.hash.indexOf( '#/order/' + id ) !== 0 ) {
				document.removeEventListener( 'ypn:drawer-closed', onDrawerClosed );
				return;
			}
			load();
		}
		document.addEventListener( 'ypn:drawer-closed', onDrawerClosed );

		load();
	};

	/* ---------- Shipping label (#/ship/{id}) ----------
	   Buy and print a Shippo label without the order window: labels
	   already bought (print here, send to the label printer, void), then
	   package size → rates → buy. Same endpoints the order window's
	   Shippo panel uses (class-admin-shippo-controller.php). */

	function queueLabel( orderId, tracking, kind ) {
		return YP.request( api( 'admin/next/print-queue' ), {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify( { order_id: orderId, tracking_number: tracking, kind: kind || 'label' } )
		} );
	}

	function stationStatus() {
		return YP.request( api( 'admin/next/print-queue' ) ).catch( function () { return { station_online: false, jobs: [] }; } );
	}

	YP.views.ship = function ( viewEl, subId ) {
		var id = parseInt( subId, 10 );
		// "#/ship/1188-R1": a remake's own package (direct request
		// 2026-12-17: print, then Pack, then its own label).
		var remakeId = ( ( /-(R\d+)$/i.exec( String( subId || '' ) ) || [] )[ 1 ] || '' ).toUpperCase();
		var remake = null;
		var titleEl = document.querySelector( '[data-yp-title]' );
		if ( ! id ) {
			window.location.hash = '#/production';
			return;
		}

		var order = null;
		var station = { station_online: false };
		var rates = [];
		var carrier = '';
		var picked = '';
		var bestMatch = null;
		// "Add insurance": null until the order loads (then prefilled with
		// the package value). ratedInsured is what the current rates were
		// asked with, since Shippo puts insurance on the shipment itself.
		var insure = null;
		var ratedInsured = 0;

		viewEl.innerHTML = '<p class="yp-field__hint">Loading&hellip;</p>';

		function load() {
			return Promise.all( [
				YP.request( api( 'admin/order/' + id ) ),
				stationStatus(),
				remakeId ? YP.request( api( 'admin/order/' + id + '/remakes' ) ) : Promise.resolve( null )
			] ).then( function ( results ) {
				order = results[ 0 ];
				station = results[ 1 ];
				remake = results[ 2 ] ? ( results[ 2 ].remakes || [] ).filter( function ( r ) { return r.id === remakeId; } )[ 0 ] || null : null;
				if ( remakeId && ! remake ) {
					throw new Error( 'Remake ' + remakeId + ' wasn’t found on this order.' );
				}
				if ( remake && remake.package ) {
					order.shippo_default_package = remake.package;
				}
				if ( ! insure ) {
					// A remake box isn't worth the order's value: insurance starts off.
					insure = { on: ! remake && !! order.shippo_auto_insure, amount: ( order.shippo_package_value || {} ).value || '' };
				}
				draw();
			} ).catch( function ( error ) {
				viewEl.innerHTML = '<p class="yp-form__error">Couldn’t load this order: ' + esc( error.message ) + '</p>';
			} );
		}

		function labelRowHtml( label ) {
			var invoice = label.customs && label.customs.commercial_invoice_url && ! label.customs.sent_electronically;
			return (
				'<div class="ypn-shiplabel' + ( label.voided ? ' is-voided' : '' ) + '">' +
					'<div class="ypn-shiplabel__text"><b>' + esc( label.carrier_label ) + '</b><span class="ypn-mono">' + esc( label.tracking_number ) + '</span>' +
						( label.voided ? '<span class="ypn-pill">Voided</span>' : '' ) +
						( label.customs && label.customs.sent_electronically ? '<span class="ypn-pill ypn-pill--grn">Customs sent electronically</span>' : '' ) +
						( label.insured > 0 ? '<span class="ypn-pill">Insured ' + esc( money( label.insured ) ) + '</span>' : '' ) +
					'</div>' +
					( label.voided ? '' :
						'<div class="ypn-shiplabel__acts">' +
							'<button type="button" class="ypn-btn' + ( station.station_online ? ' ypn-btn--primary' : '' ) + '" data-ypn-queue="' + escAttr( label.tracking_number ) + '">Send to label printer</button>' +
							'<button type="button" class="ypn-btn' + ( station.station_online ? '' : ' ypn-btn--primary' ) + '" data-ypn-print-here="' + escAttr( label.label_url ) + '">Print here</button>' +
							( invoice ? '<button type="button" class="ypn-btn" data-ypn-queue-invoice="' + escAttr( label.tracking_number ) + '">Send customs invoice</button>' : '' ) +
							'<button type="button" class="ypn-link ypn-bad" data-ypn-void="' + escAttr( label.tracking_number ) + '" data-carrier="' + escAttr( label.carrier_label ) + '">Void</button>' +
						'</div>' ) +
				'</div>'
			);
		}

		function stationLine() {
			return station.station_online
				? '<p class="ypn-station is-on"><i></i><span>Label printer is ready. <a href="#/print-station">Print station</a></span></p>'
				: '<p class="ypn-station"><i></i><span>Label printer isn’t connected. Start the Windows print station on the computer it’s plugged into (<a href="#/print-station">Print station</a>), or use Print here.</span></p>';
		}

		function draw() {
			if ( ! document.body.contains( viewEl ) ) {
				return;
			}
			if ( titleEl ) {
				titleEl.textContent = 'Ship ' + ( remake ? 'remake ' : '' ) + ( /^\d+$/.test( String( order.number ) ) ? '#' : '' ) + order.number + ( remake ? '-' + remake.id : '' );
			}
			var remakeCard = remake
				? '<section class="ypn-card"><h3 class="ypn-card__title">Remake ' + esc( remake.number ) + ' <span>' + esc( remake.status_label ) + '</span></h3>' +
					'<p>' + esc( ( remake.items || [] ).map( function ( i ) { return i.qty + ' × ' + ( i.title || 'label' ); } ).join( ', ' ) ) + '</p>' +
					( remake.note ? '<p class="ypn-muted">' + esc( remake.note ) + '</p>' : '' ) +
					( 'shipped' === remake.status
						? '<p class="ypn-good">Shipped' + ( remake.tracking ? ' · tracking ' + esc( remake.tracking ) : '' ) + '. The customer got the replacement email.</p>'
						: '<p class="ypn-muted">Buying a label ships just this remake in its own package and emails the customer tracking. ' + ( remake.pack && remake.pack.done ? 'Packed ✓' : '<a href="#/pack/' + id + '-' + esc( remake.id ) + '">Pack it first</a>' ) + '</p>' ) +
				'</section>'
				: '';

			var labels = order.shippo_labels || [];
			var active = labels.filter( function ( l ) { return ! l.voided; } );
			var pkg = order.shippo_default_package || {};
			var customs = order.shippo_customs || {};
			var addr = order.needs_customer_address
				? '<span class="ypn-pill ypn-pill--yel">Customer hasn’t added an address yet</span>'
				: '<span class="ypn-pre">' + esc( addressText( order.shipping_address ) ) + '</span>';

			var buy;
			if ( ! order.shippo_configured ) {
				buy = '<p class="yp-field__hint">Shippo isn’t set up yet. Add your API token under <a href="#/settings/shipping">Settings › Shipping</a> to buy labels here.</p>' +
					( order.shipping_label_available ? '<button type="button" class="ypn-btn" data-ypn-wcs>Use WooCommerce Shipping instead</button>' : '' );
			} else {
				buy =
					'<div class="ypn-dims">' +
						[ [ 'weight_oz', 'Weight', 'oz' ], [ 'length_in', 'Length', 'in' ], [ 'width_in', 'Width', 'in' ], [ 'height_in', 'Height', 'in' ] ].map( function ( f ) {
							return '<label><span>' + f[ 1 ] + '</span><span class="ypn-dims__in"><input type="number" inputmode="decimal" min="0.1" step="0.1" data-ypn-dim="' + f[ 0 ] + '" value="' + escAttr( pkg[ f[ 0 ] ] ) + '"><i>' + f[ 2 ] + '</i></span></label>';
						} ).join( '' ) +
					'</div>' +
					( customs.international
						? '<div class="ypn-dims ypn-dims--two">' +
							'<label><span>Customs contents</span><input type="text" data-ypn-customs-desc value="' + escAttr( customs.description ) + '"></label>' +
							'<label><span>Value (' + esc( customs.currency || 'USD' ) + ')</span><input type="number" inputmode="decimal" min="0.01" step="0.01" data-ypn-customs-value value="' + escAttr( customs.value ) + '"></label>' +
						'</div>'
						: '' ) +
					insuranceHtml() +
					'<button type="button" class="ypn-btn ypn-ship__rates-btn" data-ypn-rates>' + ( rates.length ? 'Refresh rates' : 'Get rates' ) + '</button>' +
					'<p class="ypn-ship__hint">Comparing rates is free. Buying a label charges your Shippo account.</p>' +
					'<div data-ypn-rate-list>' + ratesHtml() + '</div>' +
					'<div data-ypn-ship-error></div>';
			}

			viewEl.innerHTML =
				'<div class="ypn-ship">' +
					'<div class="ypn-op__sub">' +
						( order.express ? '<span class="ypn-tag-express">EXPRESS</span>' : '' ) +
						( order.holo_cure ? HOLO_TAG + '<span class="ypn-muted">' + ( order.curing_ready_at ? esc( curingText( order ) ) : 'Let it cure 24 hours after printing before you ship.' ) + '</span>' : '' ) +
						'<span>' + esc( order.customer_name || 'Guest' ) + ( order.shipping_method ? ' picked ' + esc( order.shipping_method ) : '' ) + '</span>' +
						'<a class="ypn-link" href="#/order/' + order.id + '">Open order</a>' +
					'</div>' +
					linkedOrdersHtml( order, 'ship' ) +
					'<div class="ypn-op__grid">' +
						'<div class="ypn-op__main">' +
							remakeCard +
							( labels.length
								? '<section class="ypn-card"><h3 class="ypn-card__title">Labels on this order <span>' + active.length + ' active</span></h3>' + stationLine() + labels.map( labelRowHtml ).join( '' ) + '</section>'
								: '' ) +
							( remake && 'shipped' === remake.status ? '' : '<section class="ypn-card"><h3 class="ypn-card__title">' + ( remake ? 'Buy the remake’s label' : ( active.length ? 'Buy another label' : 'Buy a label' ) ) + '</h3>' + buy + '</section>' ) +
						'</div>' +
						'<aside class="ypn-op__side">' +
							'<section class="ypn-card"><h3 class="ypn-card__title">Ship to</h3>' + kv( [
								[ 'Name', esc( order.customer_name || '—' ) ],
								[ 'Address', addr ],
								order.customer_phone ? [ 'Phone', esc( order.customer_phone ) ] : null,
								[ 'Picked', esc( order.shipping_method || '—' ) ]
							] ) + '</section>' +
							( labels.length ? '' : '<section class="ypn-card">' + stationLine() + '</section>' ) +
						'</aside>' +
					'</div>' +
					( rates.length ? '<div class="ypn-op__sticky ypn-ship__sticky"><button type="button" class="ypn-btn ypn-btn--primary" data-ypn-buy>' + buyLabel() + '</button></div>' : '' ) +
				'</div>';

			bind();
		}

		function insuranceHtml() {
			var value = order.shippo_package_value || {};
			return (
				'<div class="ypn-insure">' +
					'<p class="ypn-insure__value">Package value <b>' + esc( money( value.value ) ) + '</b> <span>items after discounts, same as the proof of value</span></p>' +
					'<label class="ypn-check"><input type="checkbox" data-ypn-insure' + ( insure.on ? ' checked' : '' ) + '> Add Shippo insurance</label>' +
					( insure.on
						? '<div class="ypn-dims ypn-dims--two"><label><span>Insure for (' + esc( value.currency || 'USD' ) + ')</span><input type="number" inputmode="decimal" min="0.01" step="0.01" data-ypn-insure-amount value="' + escAttr( insure.amount ) + '"></label></div>' +
							'<p class="ypn-ship__hint">Covers loss and damage with any carrier. Shippo adds the insurance cost when you buy the label.</p>'
						: '' ) +
				'</div>'
			);
		}

		/** Insurance changed after rates came back: those rates were for the old amount, so ask again. */
		function insuranceChanged() {
			if ( rates.length ) {
				rates = [];
				picked = '';
				draw();
				viewEl.querySelector( '[data-ypn-ship-error]' ).innerHTML = '<p class="yp-field__hint">Insurance changed. Get rates again.</p>';
			}
		}

		function visibleRates() {
			return carrier ? rates.filter( function ( r ) { return r.carrier_label === carrier; } ) : rates;
		}

		function pickedRate() {
			return rates.filter( function ( r ) { return r.id === picked; } )[ 0 ] || null;
		}

		function buyLabel() {
			var rate = pickedRate();
			return rate ? 'Buy ' + esc( rate.carrier_label ) + ' label · ' + esc( money( rate.amount ) ) : 'Pick a rate';
		}

		function ratesHtml() {
			if ( ! rates.length ) {
				return '';
			}
			var carriers = [];
			rates.forEach( function ( r ) {
				if ( carriers.indexOf( r.carrier_label ) === -1 ) {
					carriers.push( r.carrier_label );
				}
			} );
			var list = visibleRates();
			if ( ! list.some( function ( r ) { return r.id === picked; } ) ) {
				picked = list.length ? ( bestMatch && list.some( function ( r ) { return r.id === bestMatch; } ) ? bestMatch : list[ 0 ].id ) : '';
			}
			return (
				( carriers.length > 1
					? '<div class="ypn-seg ypn-seg--show">' +
						'<button type="button" class="' + ( carrier ? '' : 'is-on' ) + '" data-ypn-carrier="">All</button>' +
						carriers.map( function ( c ) {
							return '<button type="button" class="' + ( c === carrier ? 'is-on' : '' ) + '" data-ypn-carrier="' + escAttr( c ) + '">' + esc( c ) + '</button>';
						} ).join( '' ) +
					'</div>'
					: '' ) +
				'<div class="ypn-rates">' + list.map( function ( r ) {
					return (
						'<label class="ypn-rate' + ( r.id === picked ? ' is-on' : '' ) + '">' +
							'<input type="radio" name="ypn-rate" value="' + escAttr( r.id ) + '"' + ( r.id === picked ? ' checked' : '' ) + '>' +
							'<span class="ypn-rate__text"><b>' + esc( r.carrier_label ) + ' ' + esc( r.service ) + '</b>' +
								'<span>' + ( r.days ? r.days + ( 1 === r.days ? ' day' : ' days' ) : 'Delivery time not given' ) + ( r.id === bestMatch ? ' · <em>Customer’s choice</em>' : '' ) + '</span></span>' +
							'<span class="ypn-rate__price">' + esc( money( r.amount ) ) + '</span>' +
						'</label>'
					);
				} ).join( '' ) + '</div>' +
				'<button type="button" class="ypn-btn ypn-btn--primary ypn-ship__buy" data-ypn-buy>' + buyLabel() + '</button>'
			);
		}

		function redrawRates() {
			var el = viewEl.querySelector( '[data-ypn-rate-list]' );
			if ( el ) {
				el.innerHTML = ratesHtml();
			}
			var sticky = viewEl.querySelector( '.ypn-ship__sticky [data-ypn-buy]' );
			if ( sticky ) {
				sticky.innerHTML = buyLabel();
			}
		}

		function getRates( button ) {
			var defaults = order.shippo_default_package || {};
			var parcel = {};
			viewEl.querySelectorAll( '[data-ypn-dim]' ).forEach( function ( input ) {
				var key = input.getAttribute( 'data-ypn-dim' );
				parcel[ key ] = parseFloat( input.value ) || defaults[ key ];
			} );
			var desc = viewEl.querySelector( '[data-ypn-customs-desc]' );
			if ( desc ) {
				parcel.customs_description = desc.value;
				parcel.customs_value = viewEl.querySelector( '[data-ypn-customs-value]' ).value;
				// Kept so the redraw after rates (and Refresh rates) uses what was typed.
				order.shippo_customs = Object.assign( {}, order.shippo_customs, { description: parcel.customs_description, value: parcel.customs_value } );
			}
			order.shippo_default_package = parcel;
			var amountInput = viewEl.querySelector( '[data-ypn-insure-amount]' );
			if ( amountInput ) {
				insure.amount = amountInput.value;
			}
			parcel.insure = insure.on;
			parcel.insurance_amount = insure.on ? insure.amount : 0;

			button.disabled = true;
			button.textContent = 'Getting rates…';
			viewEl.querySelector( '[data-ypn-ship-error]' ).innerHTML = '';

			YP.request( api( 'admin/order/' + id + '/shippo/rates' ), {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify( parcel )
			} ).then( function ( response ) {
				rates = response.rates || [];
				ratedInsured = insure.on ? parseFloat( insure.amount ) || 0 : 0;
				carrier = '';
				picked = '';
				bestMatch = YP.findBestMatchingRateId ? YP.findBestMatchingRateId( rates, order.shipping_method, order.shipping_service ) : null;
				draw();
				if ( ! rates.length ) {
					viewEl.querySelector( '[data-ypn-ship-error]' ).innerHTML = '<p class="yp-field__hint">No rates came back for this address and package.</p>';
				}
			} ).catch( function ( error ) {
				button.disabled = false;
				button.textContent = 'Get rates';
				viewEl.querySelector( '[data-ypn-ship-error]' ).innerHTML = '<p class="yp-form__error">' + esc( error.message ) + '</p>';
			} );
		}

		function buy() {
			var rate = pickedRate();
			if ( ! rate ) {
				return;
			}
			YP.confirmModal( {
				title: 'Buy this label?',
				message: rate.carrier_label + ' ' + rate.service + ' for ' + money( rate.amount ) + '. This charges your Shippo account right away.' +
					( ratedInsured > 0 ? ' Insured for ' + money( ratedInsured ) + ' (Shippo adds the insurance cost).' : '' ) +
					( station.station_online ? ' It will print on your label printer.' : '' ),
				confirmLabel: 'Buy label',
				onConfirm: function () {
					// Opened now, inside the tap, so the browser allows it; filled in once the label exists.
					var printWindow = station.station_online ? null : window.open( '', '_blank' );
					viewEl.querySelectorAll( '[data-ypn-buy]' ).forEach( function ( b ) { b.disabled = true; b.textContent = 'Buying…'; } );

					YP.request( api( 'admin/order/' + id + '/shippo/purchase' ), {
						method: 'POST',
						headers: { 'Content-Type': 'application/json' },
						body: JSON.stringify( { rate_id: rate.id, carrier_id: rate.carrier_id, carrier_label: rate.carrier_label, insured_amount: ratedInsured, amount: rate.amount, remake: remakeId } )
					} ).then( function ( response ) {
						var label = response.label || {};
						rates = [];
						if ( station.station_online && label.tracking_number ) {
							return queueLabel( id, label.tracking_number ).then( load, function () {
								return load().then( function () {
									window.alert( 'The label was bought but couldn’t be sent to the label printer. Use Print here on the label below.' );
								} );
							} );
						}
						if ( printWindow && label.label_url ) {
							printWindow.location.href = label.label_url;
						} else if ( printWindow ) {
							printWindow.close();
						}
						load();
					} ).catch( function ( error ) {
						if ( printWindow ) {
							printWindow.close();
						}
						viewEl.querySelectorAll( '[data-ypn-buy]' ).forEach( function ( b ) { b.disabled = false; b.innerHTML = buyLabel(); } );
						viewEl.querySelector( '[data-ypn-ship-error]' ).innerHTML = '<p class="yp-form__error">Couldn’t buy the label: ' + esc( error.message ) + '</p>';
					} );
				}
			} );
		}

		function sendToPrinter( button, tracking, kind ) {
			button.disabled = true;
			button.textContent = 'Sending…';
			queueLabel( id, tracking, kind ).then( function ( r ) {
				button.textContent = r.station_online ? 'Sent to printer ✓' : 'Queued, prints when the station is open';
			} ).catch( function ( error ) {
				button.disabled = false;
				button.textContent = 'Send to label printer';
				window.alert( 'Couldn’t send it: ' + error.message );
			} );
		}

		function bind() {
			var ratesBtn = viewEl.querySelector( '[data-ypn-rates]' );
			if ( ratesBtn ) {
				ratesBtn.addEventListener( 'click', function () { getRates( ratesBtn ); } );
			}
			var wcs = viewEl.querySelector( '[data-ypn-wcs]' );
			if ( wcs ) {
				wcs.addEventListener( 'click', function () { YP.next.openDetails( id, 'label' ); } );
			}
			var insureBox = viewEl.querySelector( '[data-ypn-insure]' );
			if ( insureBox ) {
				insureBox.addEventListener( 'change', function () {
					insure.on = insureBox.checked;
					// Keep typed dimensions across the redraw.
					viewEl.querySelectorAll( '[data-ypn-dim]' ).forEach( function ( input ) {
						order.shippo_default_package[ input.getAttribute( 'data-ypn-dim' ) ] = input.value;
					} );
					rates = [];
					picked = '';
					draw();
				} );
			}
			var insureAmount = viewEl.querySelector( '[data-ypn-insure-amount]' );
			if ( insureAmount ) {
				insureAmount.addEventListener( 'change', function () {
					insure.amount = insureAmount.value;
					insuranceChanged();
				} );
			}
		}

		viewEl.addEventListener( 'click', function ( event ) {
			var t = event.target;
			var el;
			if ( ( el = t.closest( '[data-ypn-carrier]' ) ) ) {
				carrier = el.getAttribute( 'data-ypn-carrier' );
				redrawRates();
			} else if ( ( el = t.closest( '.ypn-rate' ) ) ) {
				var input = el.querySelector( 'input' );
				if ( input && input.value !== picked ) {
					picked = input.value;
					redrawRates();
				}
			} else if ( ( el = t.closest( '[data-ypn-buy]' ) ) ) {
				buy();
			} else if ( ( el = t.closest( '[data-ypn-print-here]' ) ) ) {
				YP.printLabelUrl( el.getAttribute( 'data-ypn-print-here' ) );
			} else if ( ( el = t.closest( '[data-ypn-queue]' ) ) ) {
				sendToPrinter( el, el.getAttribute( 'data-ypn-queue' ), 'label' );
			} else if ( ( el = t.closest( '[data-ypn-queue-invoice]' ) ) ) {
				sendToPrinter( el, el.getAttribute( 'data-ypn-queue-invoice' ), 'invoice' );
			} else if ( ( el = t.closest( '[data-ypn-void]' ) ) ) {
				var tracking = el.getAttribute( 'data-ypn-void' );
				YP.confirmModal( {
					title: 'Void this label?',
					message: 'Void the ' + el.getAttribute( 'data-carrier' ) + ' label ' + tracking + '? Shippo refunds unused labels, but the carrier decides.',
					confirmLabel: 'Void label',
					danger: true,
					onConfirm: function () {
						YP.request( api( 'admin/order/' + id + '/shippo/void' ), {
							method: 'POST',
							headers: { 'Content-Type': 'application/json' },
							body: JSON.stringify( { tracking_number: tracking } )
						} ).then( load ).catch( function ( error ) { window.alert( 'Couldn’t void it: ' + error.message ); } );
					}
				} );
			}
		} );

		load();
	};

	/* ---------- Print station (#/print-station) ----------
	   Setup for the Windows print station script (scriptCard below) and
	   the recent print jobs. The old Chrome browser station was removed
	   2026-12-16 (direct request: "The windows script is working, the
	   chrome print station can go"). */

	YP.views[ 'print-station' ] = function ( viewEl ) {
		viewEl.innerHTML =
			'<div class="ypn-op__main ypn-station-page">' +
				'<section class="ypn-card ypn-script-card" data-ypn-script><h3 class="ypn-card__title">Windows print station</h3><p class="yp-field__hint">Loading&hellip;</p></section>' +
				// Station app 3.0 shows these in its Print queue tab with Again (rebuild
				// step 7); kept here folded up for when the station computer is off.
				'<details class="ypn-card ypn-jobs-fold"><summary class="ypn-card__title">Recent print jobs <span>also in the station app’s Print queue tab</span></summary><div data-ypn-jobs><p class="yp-field__hint">Loading&hellip;</p></div></details>' +
			'</div>';

		var jobsEl = viewEl.querySelector( '[data-ypn-jobs]' );

		function setJob( job, status ) {
			return YP.request( api( 'admin/next/print-queue/' + job.id ), {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify( { status: status } )
			} ).catch( function () {} );
		}

		function jobsHtml( jobs ) {
			if ( ! jobs.length ) {
				return '<div class="ypn-empty"><span>Nothing sent yet. Tap “Send to label printer” on an order’s shipping label screen.</span></div>';
			}
			var LABELS = { pending: [ 'Waiting', 'yel' ], uploading: [ 'Uploading', 'yel' ], printed: [ 'Printed', 'grn' ], failed: [ 'Didn’t print', 'mag' ], cancelled: [ 'Cancelled', '' ] };
			return jobs.slice( 0, 15 ).map( function ( job ) {
				var s = LABELS[ job.status ] || [ job.status, '' ];
				var sheet = 'sheet' === job.kind;
				if ( sheet && 'printed' === job.status ) {
					s = [ 'In VersaWorks', 'grn' ];
				}
				var what = sheet ? 'VersaWorks sheet' + ( job.material ? ' · ' + job.material : '' ) : ( { invoice: 'Customs invoice', slip: 'Packing slip' }[ job.kind ] || 'Label' );
				var href = sheet ? '#/design-sheet/' + job.order_id : ( 'slip' === job.kind ? '#/order/' + job.order_id : '#/ship/' + job.order_id );
				var again = 'pending' !== job.status && 'uploading' !== job.status && ( ! sheet || job.has_file );
				return (
					'<div class="ypn-q">' +
						'<a class="ypn-q__text" href="' + href + '"><b>' + esc( what ) + ' for ' + esc( ( /^\d+$/.test( job.number ) ? '#' : '' ) + job.number ) + '</b><span>' + esc( [ job.customer, sheet && job.length_in ? job.length_in + '" of media' : '', ago( job.created ) + ' ago' ].filter( Boolean ).join( ' · ' ) ) + '</span>' +
							( 'failed' === job.status && job.note ? '<span class="ypn-q__note">' + esc( job.note ) + '</span>' : '' ) + '</a>' +
						'<span class="ypn-pill ypn-pill--' + s[ 1 ] + '">' + esc( s[ 0 ] ) + '</span>' +
						( again ? '<button type="button" class="ypn-btn" data-ypn-reprint="' + escAttr( job.id ) + '">Again</button>' : '' ) +
					'</div>'
				);
			} ).join( '' );
		}

		var lastJobs = [];

		function refreshList() {
			return YP.request( api( 'admin/next/print-queue' ) ).then( function ( data ) {
				lastJobs = data.jobs;
				jobsEl.innerHTML = jobsHtml( data.jobs );
			} ).catch( function ( error ) {
				jobsEl.innerHTML = '<p class="yp-form__error">' + esc( error.message ) + '</p>';
			} );
		}

		viewEl.addEventListener( 'click', function ( event ) {
			var again = event.target.closest( '[data-ypn-reprint]' );
			var job = again ? lastJobs.filter( function ( j ) { return j.id === again.getAttribute( 'data-ypn-reprint' ); } )[ 0 ] : null;
			if ( job ) {
				// "Again" puts the job back in the queue; the Windows station prints it.
				setJob( job, 'pending' ).then( refreshList );
			}
		} );

		refreshList();
		scriptCard( viewEl.querySelector( '[data-ypn-script]' ), refreshList );
	};

	/* Station 1.1.0 is the first that prints packing slips itself. */
	function slipsNeedUpdate( version ) {
		var a = String( version ).split( '.' ).map( Number );
		return ( a[0] || 0 ) < 1 || ( 1 === a[0] && ( a[1] || 0 ) < 1 );
	}

	/* Windows print station: key + install line, label printer, VersaWorks
	   hot folder per material, packing slips, auto-bought labels. The install
	   line puts the YeffoPrint Station app (station-app/, 2.x) on the print
	   computer; older computers may still run station/YeffoPrint-Station.ps1
	   (1.x). Everything is set here; the station reads it on every check. */

	/* True for the PowerShell script (1.x), which can't scan or buy labels. */
	function isScriptStation( version ) {
		return !! version && ( parseInt( String( version ).split( '.' )[ 0 ], 10 ) || 0 ) < 2;
	}
	function scriptCard( card, onSaved ) {
		var data = null;
		var newKey = '';

		function ago2( iso ) {
			return iso ? ago( iso ) + ' ago' : 'never';
		}

		function draw() {
			var st = data.setup;
			var info = data.script || {};
			var printers = info.printers || [];
			var folders = info.folders || {};
			var materials = data.materials.slice();
			Object.keys( st.hot_folders || {} ).forEach( function ( m ) {
				if ( materials.indexOf( m ) < 0 ) {
					materials.push( m );
				}
			} );
			var found = function ( path ) {
				if ( ! path ) {
					return '';
				}
				if ( ! ( path in folders ) ) {
					return '<em class="ypn-hf__state">not checked yet</em>';
				}
				return folders[ path ] ? '<em class="ypn-hf__state is-ok">✓ found</em>' : '<em class="ypn-hf__state is-bad">not on that computer</em>';
			};
			var folderRow = function ( name, key, path ) {
				return '<label class="ypn-hf"><span>' + esc( name ) + '</span><input type="text" placeholder="C:\\VersaWorks\\Hot Folders\\…" value="' + escAttr( path || '' ) + '" ' + key + '>' + found( path ) + '</label>';
			};
			var status = data.script_online
				? '<p class="ypn-station is-on"><i></i>On' + ( info.computer ? ' on <b>' + esc( info.computer ) + '</b>' : '' ) + ( info.version ? ' · v' + esc( info.version ) : '' ) + '. Checked in ' + ago2( data.script_seen ) + '.</p>'
				: '<p class="ypn-station"><i></i>' + ( data.script_seen ? 'Not running. Last seen ' + ago2( data.script_seen ) + ( info.computer ? ' on ' + esc( info.computer ) : '' ) + '.' : 'Not set up yet.' ) + '</p>';
			var cmd = newKey ? '$env:YP_STATION_KEY=\'' + newKey + '\'; irm \'' + data.install + '\' | iex' : '';

			card.innerHTML =
				'<h3 class="ypn-card__title">Windows print station</h3>' +
				'<p>The YeffoPrint Station app on your print computer. It starts with Windows, prints shipping labels and packing slips, drops <b>Send to VersaWorks</b> sheets into the right hot folder, reads the barcode scanner for packing, and can buy and print the label once a box is fully checked.</p>' +
				status +
				( info.version && isScriptStation( info.version )
					? '<p class="ypn-station-note"><b>That computer still runs the PowerShell script.</b> To switch to the app (scanner + auto-bought labels), make a new key below and run the line in PowerShell there. It replaces the script.</p>'
					: '' ) +
				( info.scanner ? '<p class="yp-field__hint">Scanner: ' + esc( info.scanner ) + '</p>' : '' ) +
				( cmd
					? '<div class="ypn-install"><p><b>On the print computer</b>, open PowerShell (Start › type <i>PowerShell</i>), paste this line and press Enter. It installs the YeffoPrint Station app ' + esc( data.app || '' ) + ' and stops the old script. The key is shown only once.</p>' +
						'<code data-ypn-install>' + esc( cmd ) + '</code>' +
						'<button type="button" class="ypn-btn ypn-btn--primary" data-ypn-copyinstall>Copy</button></div>'
					: '<p><button type="button" class="ypn-btn' + ( data.key_set ? '' : ' ypn-btn--primary' ) + '" data-ypn-newkey>' + ( data.key_set ? 'Install on another computer (new key)' : 'Set up the print computer' ) + '</button>' +
						( data.key_set ? ' <span class="yp-field__hint">A new key signs out the current one.</span>' : '' ) + '</p>' ) +
				'<div class="ypn-script-sets">' +
					'<h4>Shipping labels</h4>' +
					'<label class="ypn-check"><input type="checkbox" data-ypn-set-labels' + ( st.print_labels ? ' checked' : '' ) + '> Print shipping labels and customs invoices here</label>' +
					'<label class="ypn-hf"><span>Label printer</span><select data-ypn-set-printer>' +
						'<option value="">' + ( printers.length ? 'Pick the label printer' : 'Start the station to list its printers' ) + '</option>' +
						printers.concat( st.label_printer && printers.indexOf( st.label_printer ) < 0 ? [ st.label_printer ] : [] ).map( function ( p ) {
							return '<option' + ( p === st.label_printer ? ' selected' : '' ) + '>' + esc( p ) + '</option>';
						} ).join( '' ) +
					'</select>' + ( info.reported && ! info.pdf_printer ? '<em class="ypn-hf__state is-bad">SumatraPDF missing, run the install line again</em>' : '' ) + '</label>' +
					'<h4>VersaWorks hot folders</h4>' +
					'<p class="yp-field__hint">The folder each material’s sheet goes in, as it shows in File Explorer on the print computer. Tip: in File Explorer, click the folder, then Copy path.</p>' +
					materials.map( function ( m ) { return folderRow( m, 'data-ypn-hf="' + escAttr( m ) + '"', ( st.hot_folders || {} )[ m ] ); } ).join( '' ) +
					folderRow( 'Anything else', 'data-ypn-hf-default', st.default_hot_folder ) +
					'<h4>Packing slips</h4>' +
					'<label class="ypn-check"><input type="checkbox" data-ypn-set-slips' + ( st.print_slips ? ' checked' : '' ) + '> Print a 4×6 packing slip when an order is paid</label>' +
					'<label class="ypn-hf"><span>Slip printer</span><select data-ypn-set-slipprinter>' +
						'<option value="">Same as the label printer</option>' +
						printers.concat( st.slip_printer && printers.indexOf( st.slip_printer ) < 0 ? [ st.slip_printer ] : [] ).map( function ( p ) {
							return '<option' + ( p === st.slip_printer ? ' selected' : '' ) + '>' + esc( p ) + '</option>';
						} ).join( '' ) +
					'</select>' + ( info.version && slipsNeedUpdate( info.version ) ? '<em class="ypn-hf__state">The station updates itself within the hour to print slips</em>' : '' ) + '</label>' +
					'<p class="yp-field__hint">Built into the station: no separate script, key or folder. If you still run the old packing slip script some other way (a window or Task Scheduler), close it so slips don’t print twice. To print one again, use <b>Again</b> below or <b>Send slip to print station</b> on the order. The app prints a barcode at the top: scanning it opens that box on the Pack screen.</p>' +
					'<h4>Auto-buy labels after packing</h4>' +
					'<label class="ypn-check"><input type="checkbox" data-ypn-set-autoship' + ( st.auto_ship ? ' checked' : '' ) + '> When every item in a box is checked on the station app, buy the Shippo label and print it</label>' +
					'<label class="ypn-hf"><span>Ask first above</span><input type="number" min="1" max="500" step="1" value="' + escAttr( String( st.auto_ship_max ) ) + '" data-ypn-set-automax style="max-width:120px"><em class="ypn-hf__state">postage, in dollars</em></label>' +
					'<p class="yp-field__hint">It buys the service the customer picked at checkout (else the cheapest, like the Ship screen), with the default package and the usual insurance rule, after an 8-second countdown you can stop with Esc or any scan. International orders go too, with the usual customs form sent electronically (over $2,500 still asks). It always asks instead for local pickup, a US address that doesn’t verify, a box packed short, or an order that already has a label.</p>' +
					'<button type="button" class="ypn-btn ypn-btn--primary" data-ypn-savescript>Save</button> <span class="yp-field__hint" data-ypn-scriptmsg></span>' +
				'</div>';
		}

		function load() {
			return YP.request( api( 'admin/next/print-queue/setup' ) ).then( function ( res ) {
				data = res;
				draw();
			} ).catch( function ( error ) {
				card.innerHTML = '<h3 class="ypn-card__title">Windows print station</h3><p class="yp-form__error">' + esc( error.message ) + '</p>';
			} );
		}

		function save( body ) {
			return YP.request( api( 'admin/next/print-queue/setup' ), {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify( body )
			} ).then( function ( res ) {
				data = res;
				if ( res.key ) {
					newKey = res.key;
				}
				draw();
				return res;
			} );
		}

		card.addEventListener( 'click', function ( event ) {
			var t = event.target;
			if ( t.closest( '[data-ypn-newkey]' ) ) {
				save( { new_key: true } ).catch( function ( error ) { window.alert( error.message ); } );
				return;
			}
			if ( t.closest( '[data-ypn-copyinstall]' ) ) {
				var text = card.querySelector( '[data-ypn-install]' ).textContent;
				( navigator.clipboard ? navigator.clipboard.writeText( text ) : Promise.reject() ).then( function () {
					t.textContent = 'Copied ✓';
				}, function () {
					var range = document.createRange();
					range.selectNodeContents( card.querySelector( '[data-ypn-install]' ) );
					window.getSelection().removeAllRanges();
					window.getSelection().addRange( range );
				} );
				return;
			}
			if ( t.closest( '[data-ypn-savescript]' ) ) {
				var hot = {};
				Array.prototype.forEach.call( card.querySelectorAll( '[data-ypn-hf]' ), function ( input ) {
					if ( input.value.trim() ) {
						hot[ input.getAttribute( 'data-ypn-hf' ) ] = input.value.trim();
					}
				} );
				var msg = card.querySelector( '[data-ypn-scriptmsg]' );
				msg.textContent = 'Saving…';
				save( { setup: {
					print_labels: card.querySelector( '[data-ypn-set-labels]' ).checked,
					label_printer: card.querySelector( '[data-ypn-set-printer]' ).value,
					hot_folders: hot,
					default_hot_folder: card.querySelector( '[data-ypn-hf-default]' ).value.trim(),
					print_slips: card.querySelector( '[data-ypn-set-slips]' ).checked,
					slip_printer: card.querySelector( '[data-ypn-set-slipprinter]' ).value,
					auto_ship: card.querySelector( '[data-ypn-set-autoship]' ).checked,
					auto_ship_max: parseFloat( card.querySelector( '[data-ypn-set-automax]' ).value ) || 25
				} } ).then( function () {
					var m = card.querySelector( '[data-ypn-scriptmsg]' );
					if ( m ) {
						m.textContent = 'Saved. The station picks it up within a few seconds; folder checks update within 5 minutes.';
					}
					if ( onSaved ) {
						onSaved();
					}
				} ).catch( function ( error ) {
					msg.textContent = error.message;
				} );
			}
		} );

		load();
	}

	/* ---------- Hubs ---------- */

	function tilesHtml( tiles ) {
		return '<div class="ypn-tiles">' + tiles.map( function ( t ) {
			return (
				'<a class="ypn-tile" href="' + escAttr( '#/' + t[ 0 ] ) + '"' + ( t[ 4 ] ? ' data-ypn-words="' + escAttr( t[ 4 ] ) + '"' : '' ) + '>' +
					'<span class="ypn-tile__icon" style="--tile:' + t[ 3 ] + '">' + esc( t[ 1 ].charAt( 0 ) ) + '</span>' +
					'<b>' + esc( t[ 1 ] ) + '</b>' +
					'<span class="ypn-tile__text">' + esc( t[ 2 ] ) + '</span>' +
					'<span class="ypn-tile__go"><span data-ypn-count="' + escAttr( t[ 0 ] ) + '"></span><span>Open &rsaquo;</span></span>' +
				'</a>'
			);
		} ).join( '' ) + '</div>';
	}

	var MAG = '#EC008C', CY = '#00AEEF', YEL = '#d4a300', VIO = '#7c3aed', GRN = '#16a34a', ORA = '#ea580c', INK = '#3a3a3c';

	YP.views.catalog = function ( viewEl ) {
		viewEl.innerHTML = '<div data-ypn-tiles></div><section class="ypn-card ypn-best" data-ypn-best><h3 class="ypn-card__title">Best sellers <span>last 30 days</span></h3><p class="yp-field__hint">Loading&hellip;</p></section>';
		viewEl.querySelector( '[data-ypn-tiles]' ).innerHTML = tilesHtml( [
			[ 'templates', 'Templates', 'Label designs, categories, descriptions and photos.', MAG ],
			[ 'template-categories', 'Template Categories', 'Product types, styles, colors and materials the shop filters by.', MAG ],
			[ 'sizes', 'Sizes', 'Label sizes, what they fit, and round lid stickers.', CY ],
			[ 'sticker-sizes', 'Sticker Sizes', 'Custom sticker sizes and prices.', CY ],
			[ 'materials', 'Materials', 'Paper and finish choices with swatches.', YEL ],
			[ 'label-fields', 'Label Fields', 'The fields every template asks for.', VIO ],
			[ 'label-colors', 'Label Colors', 'Background and text color choices.', VIO ],
			[ 'compound-list', 'Compound List', '“Did you mean” spelling checks at checkout.', GRN ],
			[ 'prints', '3D Prints', 'Can holders, vial boxes, sizes and add-ons.', ORA ],
			[ 'vault-designs', 'Special designs', 'Premium looks customers can pick on any YeffoVault.', ORA ],
			[ 'filament-colors', 'Filaments', 'Brand colors for the 3D print picker.', ORA ],
			[ 'pricing', 'Pricing Rules', 'Quantity tiers and price rules.', INK ]
		] );

		var COUNT_WORDS = {
			templates: [ 'live', 'drafts' ], prints: [ 'live', 'drafts' ],
			sizes: [ 'sizes' ], 'sticker-sizes': [ 'sizes' ], materials: [ 'materials' ],
			'label-colors': [ 'colors' ], 'compound-list': [ 'names' ], 'filament-colors': [ 'filaments' ], pricing: [ 'rules' ]
		};

		YP.request( api( 'admin/next/catalog' ) ).then( function ( data ) {
			Object.keys( data.counts ).forEach( function ( key ) {
				var el = viewEl.querySelector( '[data-ypn-count="' + key + '"]' );
				var c = data.counts[ key ];
				var words = COUNT_WORDS[ key ] || [ '' ];
				if ( ! el ) {
					return;
				}
				el.className = 'ypn-tile__count';
				el.textContent = c.live + ' ' + words[ 0 ] + ( c.draft && words[ 1 ] ? ' · ' + c.draft + ' ' + words[ 1 ] : '' );
			} );
			var labelFields = viewEl.querySelector( '[data-ypn-count="label-fields"]' );
			if ( labelFields ) {
				labelFields.className = 'ypn-tile__count';
				labelFields.textContent = 'Shared set';
			}

			var best = data.best_sellers;
			var max = best.reduce( function ( m, r ) { return Math.max( m, r.revenue ); }, 0 ) || 1;
			viewEl.querySelector( '[data-ypn-best]' ).innerHTML =
				'<h3 class="ypn-card__title">Best sellers <span>last ' + data.days + ' days, paid orders</span></h3>' +
				( best.length
					? '<table class="ypn-table"><thead><tr><th>Item</th><th class="ypn-hide-phone">Kind</th><th class="ypn-hide-phone">Units</th><th>Orders</th><th>Revenue</th></tr></thead><tbody>' +
						best.map( function ( r ) {
							return (
								'<tr>' +
									'<td><a class="ypn-best__name" href="#/' + escAttr( r.section ) + '">' +
										( r.image ? '<img src="' + escAttr( r.image ) + '" alt="" loading="lazy">' : '<span class="ypn-best__ph">' + esc( initials( r.name ) ) + '</span>' ) +
										'<b>' + esc( r.name ) + '</b></a></td>' +
									'<td class="ypn-hide-phone ypn-muted">' + esc( r.kind ) + '</td>' +
									'<td class="ypn-hide-phone">' + esc( String( r.units ) ) + '</td>' +
									'<td>' + esc( String( r.orders ) ) + '</td>' +
									'<td class="ypn-best__rev"><i style="width:' + Math.max( 4, Math.round( r.revenue / max * 90 ) ) + 'px"></i>' + esc( money( r.revenue ) ) + '</td>' +
								'</tr>'
							);
						} ).join( '' ) + '</tbody></table>'
					: '<p class="yp-field__hint">No paid orders in the last ' + data.days + ' days yet.</p>' );
		} ).catch( function ( error ) {
			viewEl.querySelector( '[data-ypn-best]' ).innerHTML = '<p class="yp-form__error">Couldn’t load catalog numbers: ' + esc( error.message ) + '</p>';
		} );
	};

	YP.views.retention = function ( viewEl, subId ) {
		var page = Math.max( 1, parseInt( subId, 10 ) || 1 );
		viewEl.innerHTML = '<p role="status">Loading customer retention…</p>';
		YP.request( api( 'admin/next/retention?page=' + page ) ).then( function ( data ) {
			var metrics = [
				[ 'Matching sales', new Intl.NumberFormat( 'en-US', { style: 'currency', currency: data.currency } ).format( data.sales ) ],
				[ 'Messages sent', data.sent ],
				[ 'Matching reorders', data.converted ],
				[ 'Conversion', data.sent ? ( 100 * data.converted / data.sent ).toFixed( 1 ) + '%' : '—' ]
			];
			var rows = data.rows.map( function ( row ) {
				return '<tr>' + row.map( function ( cell ) { return '<td>' + esc( String( cell ) ) + '</td>'; } ).join( '' ) + '</tr>';
			} ).join( '' );
			viewEl.innerHTML =
				'<p class="ypn-muted">Last 90 days · This page covers ' + data.accounts + ' accounts and up to 100 recent orders per account.</p>' +
				'<div class="ypn-kpis">' + metrics.map( function ( metric ) {
					return '<div class="ypn-card ypn-kpi"><span class="ypn-kpi__label">' + metric[ 0 ] +
						'</span><span class="ypn-kpi__value">' + esc( String( metric[ 1 ] ) ) + '</span></div>';
				} ).join( '' ) + '</div>' +
				'<section class="ypn-card"><h3 class="ypn-card__title">Predicted restocks</h3><p>' +
				Object.keys( data.buckets ).map( function ( key ) { return esc( key ) + ' · ' + esc( String( data.buckets[ key ] ) ); } ).join( ' &nbsp; / &nbsp; ' ) +
				'</p><div class="ypn-retention-scroll"><table class="ypn-table"><thead><tr><th>Customer</th><th>Design</th><th>Estimated reorder</th><th>Timing</th><th>Channel</th></tr></thead><tbody>' +
				( rows || '<tr><td colspan="5">No predictions for these accounts yet.</td></tr>' ) +
				'</tbody></table></div><p class="ypn-muted">Matching sales count completed items within 14 days of a reminder, excluding refunded orders, tax and shipping. A match does not establish that the reminder caused the purchase.</p>' +
				( page > 1 ? '<a class="ypn-btn" href="#/retention/' + ( page - 1 ) + '">Previous</a> ' : '' ) +
				'Page ' + page + ' of ' + data.pages +
				( page < data.pages ? ' <a class="ypn-btn" href="#/retention/' + ( page + 1 ) + '">Next</a>' : '' ) + '</section>';
		} ).catch( function ( error ) {
			viewEl.innerHTML = '<p class="yp-form__error" role="alert">Could not load retention data. ' + esc( error.message ) + '</p>';
		} );
	};

	YP.views.people = function ( viewEl ) {
		viewEl.innerHTML = tilesHtml( [
			[ 'customers', 'Customers', 'Everyone who has ordered, with their history.', CY ],
			[ 'retention', 'Customer retention', 'Predicted restocks, reminders and repeat purchases.', GRN ],
			[ 'messages', 'Messages', 'Contact form messages, web design quotes and pen measurements.', ORA ],
			[ 'reviews', 'Reviews', 'Approve new reviews and photos.', YEL ],
			[ 'tracker-feedback', 'Tracker Feedback', 'Help requests and ideas from the Dose Tracker.', GRN ],
			[ 'rewards', 'Rewards', 'Points and reward settings.', MAG ],
			[ 'coupons', 'Coupons', 'Discount codes.', MAG ],
			[ 'giveaway', 'Giveaway', 'Entries, weekly draws and winners.', YEL ]
		] );
	};

	var SWITCHES = [
		[ 'sales_paused', 'Pause all sales', 'Stops new label and sticker orders (3D prints stay open) and shows a notice on the site. Set the message in Settings › Storefront.' ],
		[ 'order_minimum', 'Order minimum', 'Checkout needs a minimum in items (default $10). Set the amount in Settings › Storefront.' ],
		[ 'away_mode', 'Away mode', 'Shows a banner and pauses express orders.' ],
		[ 'express', 'Express orders', 'The rush checkbox at checkout.' ],
		[ 'local_pickup', 'Local pickup', 'Pickup option for ticked items.' ],
		[ 'live_rates', 'Live shipping rates', 'Real Shippo prices at checkout. Off shows your flat rates.' ],
		[ 'production_time', 'Production time', 'Live ship date at checkout from your open orders.' ],
		[ 'promo', 'Homepage promo', 'The rotating homepage banner.' ]
	];

	// Settings tiles by job. The 5th entry is extra search words.
	var SETTING_GROUPS = [
		[ 'Store & checkout', [
			[ 'settings/general', 'General', 'Away mode, express fee, dashboard and contact form.', INK, 'due date days express rush away contact' ],
			[ 'settings/storefront', 'Storefront', 'Announcement bar, homepage promo, splash and search.', MAG, 'order minimum pause sales banner promo homepage' ]
		] ],
		[ 'Shipping', [
			[ 'settings/shipping', 'Shipping', 'Production time, live rates, Shippo, shipping options and local pickup.', CY, 'shippo label insurance pickup production ship date rates free shipping' ],
			[ 'shipping-zones', 'Shipping Zones', 'Checkout shipping choices and prices by region.', CY, 'international flat rate zone' ]
		] ],
		[ 'Money in', [
			[ 'payments', 'Payments', 'Turn Venmo, Zelle, crypto and cards on or off.', GRN, 'venmo zelle crypto card woopayments nowpayments' ],
			[ 'surcharge', 'Card Surcharge', 'Extra fee on card payments.', YEL, 'fee pay later affirm klarna afterpay surcharge' ],
			[ 'costs', 'Costs', 'Vinyl rolls, ink, labor, packaging and fees for Profitability.', MAG, 'profit vinyl ink labor packaging' ]
		] ],
		[ 'Connections', [
			[ 'settings/integrations', 'Integrations', 'Telegram, social logins and payment keys.', VIO, 'telegram email orders gmail imap claude api key turnstile spam google login food search usda' ],
			[ 'print-station', 'Print station', 'The Windows station app, printers, VersaWorks hot folders and auto-buy labels.', ORA, 'station versaworks hot folder printer scanner auto ship' ]
		] ],
		[ 'Web design', [
			[ 'web-design-packages', 'Web Design Packages', 'Packages customers can pick.', GRN, 'website' ],
			[ 'web-design-addons', 'Web Design Add-ons', 'Extras for web design orders.', GRN, 'website extras' ]
		] ]
	];

	YP.views.store = function ( viewEl ) {
		viewEl.innerHTML =
			// Admin rebuild step 6: search first, then switches, then settings grouped by job.
			'<div class="ypn-setsearch"><input type="search" data-ypn-setsearch placeholder="Search settings (shipping, Telegram, fee, station&hellip;)" aria-label="Search settings"></div>' +
			'<div class="ypn-card ypn-switches">' +
				'<div class="ypn-switches__intro"><b>Quick switches</b><span>The things you flip most. Each one saves right away.</span></div>' +
				'<div class="ypn-switches__list" data-ypn-switches>' + SWITCHES.map( function ( s ) {
					return '<label class="ypn-switch" title="' + escAttr( s[ 2 ] ) + '"><span>' + esc( s[ 1 ] ) + '</span><input type="checkbox" role="switch" data-ypn-switch="' + s[ 0 ] + '" disabled><i></i></label>';
				} ).join( '' ) + '</div>' +
			'</div>' +
			'<div class="ypn-card ypn-phone" data-ypn-phone></div>' +
			// Admin rebuild step 6: grouped by job, with a search box.
			SETTING_GROUPS.map( function ( g ) {
				return '<section class="ypn-setgroup" data-ypn-setgroup><h3 class="ypn-setgroup__title">' + esc( g[ 0 ] ) + '</h3>' + tilesHtml( g[ 1 ] ) + '</section>';
			} ).join( '' ) +
			'<p class="yp-field__hint" data-ypn-setnone hidden>Nothing matches. Try another word, or open <a href="#/settings/general">All settings</a>.</p>';

		var searchInput = viewEl.querySelector( '[data-ypn-setsearch]' );
		searchInput.addEventListener( 'input', function () {
			var q = searchInput.value.trim().toLowerCase();
			var any = false;
			viewEl.querySelectorAll( '[data-ypn-setgroup]' ).forEach( function ( group ) {
				var shown = 0;
				group.querySelectorAll( '.ypn-tile' ).forEach( function ( tile ) {
					var hit = ! q || ( tile.textContent + ' ' + ( tile.getAttribute( 'data-ypn-words' ) || '' ) ).toLowerCase().indexOf( q ) !== -1;
					tile.hidden = ! hit;
					shown += hit ? 1 : 0;
				} );
				group.hidden = ! shown;
				any = any || shown > 0;
			} );
			viewEl.querySelector( '[data-ypn-setnone]' ).hidden = any;
		} );

		YP.request( api( 'admin/next/switches' ) ).then( function ( values ) {
			viewEl.querySelectorAll( '[data-ypn-switch]' ).forEach( function ( input ) {
				input.checked = !! values[ input.getAttribute( 'data-ypn-switch' ) ];
				input.disabled = false;
				input.addEventListener( 'change', function () {
					input.disabled = true;
					YP.request( api( 'admin/next/switches' ), {
						method: 'POST',
						headers: { 'Content-Type': 'application/json' },
						body: JSON.stringify( { key: input.getAttribute( 'data-ypn-switch' ), value: input.checked } )
					} ).then( function ( saved ) {
						input.checked = !! saved[ input.getAttribute( 'data-ypn-switch' ) ];
					} ).catch( function ( error ) {
						input.checked = ! input.checked;
						window.alert( 'Couldn’t save: ' + error.message );
					} ).then( function () { input.disabled = false; } );
				} );
			} );
		} ).catch( function () {} );

		renderPhoneCard( viewEl.querySelector( '[data-ypn-phone]' ) );
	};

	/* ---------- Phone app + alerts ---------- */

	function urlBase64ToUint8Array( base64 ) {
		var padding = '='.repeat( ( 4 - base64.length % 4 ) % 4 );
		var raw = window.atob( ( base64 + padding ).replace( /-/g, '+' ).replace( /_/g, '/' ) );
		var out = new Uint8Array( raw.length );
		for ( var i = 0; i < raw.length; i++ ) {
			out[ i ] = raw.charCodeAt( i );
		}
		return out;
	}

	function deviceName() {
		var ua = window.navigator.userAgent;
		if ( /iphone/i.test( ua ) ) { return 'iPhone'; }
		if ( isIos() ) { return 'iPad'; }
		if ( /android/i.test( ua ) ) { return 'Android phone'; }
		if ( /mac/i.test( ua ) ) { return 'Mac'; }
		if ( /windows/i.test( ua ) ) { return 'Windows PC'; }
		return 'This device';
	}

	function currentSubscription() {
		if ( ! ( 'serviceWorker' in navigator ) || ! ( 'PushManager' in window ) ) {
			return Promise.resolve( null );
		}
		return navigator.serviceWorker.getRegistration( yeffoprintAdminApp.swScope ).then( function ( reg ) {
			return reg ? reg.pushManager.getSubscription() : null;
		} ).catch( function () { return null; } );
	}

	function renderPhoneCard( el ) {
		var supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
		var steps =
			'<ol class="ypn-steps">' +
				'<li>Open this page in <b>Safari</b> on your iPhone.</li>' +
				'<li>Tap the <b>Share</b> button, then <b>Add to Home Screen</b>.</li>' +
				'<li>Open <b>YeffoDesign</b> from your Home Screen, come back here and tap <b>Turn on alerts</b>.</li>' +
			'</ol>';

		el.innerHTML =
			'<div class="ypn-phone__head"><b>Phone app &amp; alerts</b><span>Alerts for paid orders, new reviews, contact messages and Dose Tracker feedback.</span></div>' +
			'<div data-ypn-phone-body><p class="yp-field__hint">Checking this device&hellip;</p></div>';

		var body = el.querySelector( '[data-ypn-phone-body]' );

		if ( isIos() && ! isStandalone() ) {
			body.innerHTML = steps + '<p class="yp-field__hint">iPhone only allows alerts from apps added to the Home Screen (iOS 16.4 or newer).</p>';
			return;
		}
		if ( ! supported ) {
			body.innerHTML = '<p class="yp-field__hint">This browser can’t show alerts. On iPhone, add YeffoDesign to your Home Screen first:</p>' + steps;
			return;
		}

		Promise.all( [ YP.request( api( 'admin/next/push' ) ), currentSubscription() ] ).then( function ( results ) {
			var info = results[ 0 ];
			var sub  = results[ 1 ];
			var on   = !! sub && info.devices.some( function ( d ) { return d.endpoint === sub.endpoint; } );

			if ( ! info.available ) {
				body.innerHTML = '<p class="yp-form__error">Alerts aren’t available on this site yet (the push key couldn’t be created).</p>';
				return;
			}

			body.innerHTML =
				'<div class="ypn-phone__row">' +
					'<span class="ypn-phone__state' + ( on ? ' is-on' : '' ) + '">' + ( on ? 'Alerts are on for this ' : 'Alerts are off on this ' ) + esc( 'This device' === deviceName() ? 'device' : deviceName() ) + '</span>' +
					( on
						? '<button type="button" class="ypn-btn" data-ypn-push-test>Send a test</button><button type="button" class="ypn-btn" data-ypn-push-off>Turn off</button>'
						: '<button type="button" class="ypn-btn ypn-btn--primary" data-ypn-push-on>Turn on alerts</button>' ) +
				'</div>' +
				( info.devices.length ? '<p class="yp-field__hint">Devices getting alerts: ' + info.devices.map( function ( d ) { return esc( d.device || 'Device' ); } ).join( ', ' ) + '</p>' : '' ) +
				( 'denied' === Notification.permission ? '<p class="yp-form__error">Alerts are blocked for this app. Allow them in your phone’s Settings › Notifications › YeffoDesign.</p>' : '' );

			var onBtn = body.querySelector( '[data-ypn-push-on]' );
			if ( onBtn ) {
				onBtn.addEventListener( 'click', function () {
					onBtn.disabled = true;
					onBtn.textContent = 'Turning on…';
					Notification.requestPermission().then( function ( permission ) {
						if ( 'granted' !== permission ) {
							throw new Error( 'Alerts weren’t allowed.' );
						}
						return navigator.serviceWorker.register( yeffoprintAdminApp.swUrl, { scope: yeffoprintAdminApp.swScope } );
					} ).then( function () {
						return navigator.serviceWorker.ready;
					} ).then( function ( reg ) {
						return reg.pushManager.getSubscription().then( function ( existing ) {
							return existing || reg.pushManager.subscribe( { userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array( info.public_key ) } );
						} );
					} ).then( function ( subscription ) {
						return YP.request( api( 'admin/next/push' ), {
							method: 'POST',
							headers: { 'Content-Type': 'application/json' },
							body: JSON.stringify( { subscription: subscription.toJSON(), device: deviceName() } )
						} );
					} ).then( function () {
						return YP.request( api( 'admin/next/push/test' ), { method: 'POST' } );
					} ).then( function () {
						renderPhoneCard( el );
					} ).catch( function ( error ) {
						onBtn.disabled = false;
						onBtn.textContent = 'Turn on alerts';
						window.alert( 'Couldn’t turn on alerts: ' + error.message );
					} );
				} );
			}

			var testBtn = body.querySelector( '[data-ypn-push-test]' );
			if ( testBtn ) {
				testBtn.addEventListener( 'click', function () {
					testBtn.disabled = true;
					YP.request( api( 'admin/next/push/test' ), { method: 'POST' } ).then( function ( r ) {
						testBtn.textContent = r.delivered ? 'Sent' : 'Not delivered';
					} ).catch( function () { testBtn.textContent = 'Not delivered'; } );
				} );
			}

			var offBtn = body.querySelector( '[data-ypn-push-off]' );
			if ( offBtn ) {
				offBtn.addEventListener( 'click', function () {
					offBtn.disabled = true;
					YP.request( api( 'admin/next/push' ), {
						method: 'POST',
						headers: { 'Content-Type': 'application/json' },
						body: JSON.stringify( { off: true, endpoint: sub.endpoint } )
					} ).then( function () {
						return sub.unsubscribe();
					} ).then( function () { renderPhoneCard( el ); } ).catch( function () { renderPhoneCard( el ); } );
				} );
			}
		} ).catch( function ( error ) {
			body.innerHTML = '<p class="yp-form__error">Couldn’t check alerts: ' + esc( error.message ) + '</p>';
		} );
	}
}() );
