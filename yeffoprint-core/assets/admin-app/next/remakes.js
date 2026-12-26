/**
 * Remakes (direct request 2026-12-16, mockups/brand-studio-profit/ 3a-3c):
 *
 * - YP.mountRemakesCard(): the order page's Remakes card. "Remake items"
 *   picks labels, stickers or anything else on the order and how many, what went wrong, who pays and how it
 *   ships, with the cost of the mistake. Customer requests from
 *   My Account show at the top with "Make remake" / "Decline".
 * - `#/remakes` under Orders: open jobs, requests to review, labels
 *   remade and the cost of mistakes by reason.
 *
 * A remake waiting to print shows up in Print runs as "#1188-R1"; things
 * made by hand (3D prints) move on with its Printed button.
 * `#/order/1188-remake` opens the order with the form ready.
 * Data: rest/admin/class-admin-remakes-controller.php.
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
	var range = '30d';
	try {
		range = window.localStorage.getItem( 'ypRemakesRange' ) || range;
	} catch ( e ) {}

	function money( value ) {
		var n = Number( value || 0 );
		return '$' + n.toLocaleString( 'en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 } );
	}

	function post( path, body ) {
		return YP.request( api( path ), {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify( body || {} )
		} );
	}

	function when( ts ) {
		return new Date( ts * 1000 ).toLocaleDateString( 'en-US', { month: 'short', day: 'numeric' } );
	}

	function statusPill( r ) {
		var cls = { print: 'mag', ready: 'yel', shipped: 'grn', cancelled: '' }[ r.status ] || '';
		return '<span class="ypn-pill' + ( cls ? ' ypn-pill--' + cls : '' ) + '">' + esc( r.status_label ) + '</span>';
	}

	/** The next step button for a remake. */
	function nextStep( r, orderId ) {
		if ( 'print' === r.status ) {
			// Sending it from Print runs moves it on by itself; this is for a reprint done by hand.
			return '<button type="button" class="ypn-btn" data-ypn-rm-status="ready" data-ypn-rm="' + escAttr( r.id ) + '">Printed</button>';
		}
		if ( 'ready' === r.status && 'new' === r.ship && orderId ) {
			var box = orderId + '-' + r.id;
			return ( r.pack && r.pack.done
				? '<a class="ypn-btn ypn-btn--primary" href="#/ship/' + escAttr( box ) + '">Buy label</a>'
				: '<a class="ypn-btn ypn-btn--primary" href="#/pack/' + escAttr( box ) + '">Pack</a><a class="ypn-btn" href="#/ship/' + escAttr( box ) + '">Buy label</a>' ) +
				'<button type="button" class="ypn-more" data-ypn-rm-status="shipped" data-ypn-rm="' + escAttr( r.id ) + '" title="Shipped some other way">Mark shipped</button>';
		}
		if ( 'ready' === r.status ) {
			return '<button type="button" class="ypn-btn" data-ypn-rm-status="shipped" data-ypn-rm="' + escAttr( r.id ) + '">' + ( 'new' === r.ship ? 'Shipped' : 'Handed over' ) + '</button>';
		}
		return '';
	}

	/** Its packing slip prints by itself when it's made; this prints another. */
	function slipButton( r, orderId ) {
		if ( 'next' === r.ship || ( 'print' !== r.status && 'ready' !== r.status ) ) {
			return '';
		}
		return '<button type="button" class="ypn-more" data-ypn-rm-slip="' + escAttr( r.id ) + '" data-ypn-rm-slip-order="' + escAttr( orderId ) + '" title="Print this remake’s packing slip at the print station">Print slip</button>';
	}

	function sendSlip( button ) {
		button.disabled = true;
		post( 'admin/next/print-queue', { order_id: Number( button.getAttribute( 'data-ypn-rm-slip-order' ) ), kind: 'slip', remake: button.getAttribute( 'data-ypn-rm-slip' ) } ).then( function ( r ) {
			button.textContent = r.script_online ? 'Slip sent ✓' : 'Slip queued, prints when the station is on';
		} ).catch( function ( error ) {
			button.disabled = false;
			window.alert( 'Couldn’t send the slip: ' + error.message );
		} );
	}

	function itemsText( items ) {
		return items.map( function ( i ) { return i.qty + ' × ' + ( i.title || 'label' ) + ( i.material ? ' · ' + i.material : '' ); } ).join( ', ' );
	}

	/** "1 sticker", "3 stickers". */
	function count( n, noun ) {
		return Number( n ).toLocaleString() + ' ' + ( 1 === n ? noun.replace( /s$/, '' ) : noun );
	}

	/* ---------- Order page card ---------- */

	/** startOpen: with the form ready to fill in. Returns { open } for the page's Remake buttons. */
	YP.mountRemakesCard = function ( host, orderId, startOpen ) {
		if ( ! host ) {
			return null;
		}
		var data = null;
		var form = null; // { request, qty: { key: n } }

		host.innerHTML = '<h3 class="ypn-card__title">Remakes</h3><p class="yp-field__hint">Loading&hellip;</p>';

		function load() {
			YP.request( api( 'admin/order/' + orderId + '/remakes' ) ).then( function ( d ) {
				data = d;
				if ( startOpen ) {
					startOpen = false;
					openAndShow();
				} else {
					draw();
				}
			} ).catch( function ( error ) {
				host.innerHTML = '<h3 class="ypn-card__title">Remakes</h3><p class="yp-form__error">' + esc( error.message ) + '</p>';
			} );
		}

		function estimate() {
			var pieces = 0;
			var make = 0;
			data.labels.forEach( function ( l ) {
				var n = form.qty[ l.key ] || 0;
				pieces += n;
				make += n * ( l.unit_cost + l.unit_labor );
			} );
			var ship = host.querySelector( '[name="ypn-rm-ship"]:checked' );
			var pack = ship && 'new' === ship.value ? data.package_cost : 0;
			return { pieces: pieces, make: make, pack: pack, total: make + pack };
		}

		function radios( name, options, on ) {
			return '<div class="ypn-rm__chips">' + Object.keys( options ).map( function ( k ) {
				return '<label class="ypn-chip' + ( k === on ? ' is-on' : '' ) + '"><input type="radio" name="' + name + '" value="' + escAttr( k ) + '"' + ( k === on ? ' checked' : '' ) + '>' + esc( options[ k ] ) + '</label>';
			} ).join( '' ) + '</div>';
		}

		function footText() {
			var prints = data.labels.some( function ( l ) { return 'item' !== l.kind; } );
			var byHand = data.labels.some( function ( l ) { return 'item' === l.kind; } );
			return ( prints ? 'Labels and stickers reprint the same frozen design and show up in Print runs. ' : '' ) +
				( byHand ? 'Items made by hand don’t: make them, then tap Printed on the remake. ' : '' ) +
				( 'customer' === form.payer ? 'Customer pays: nothing goes on Profitability; bill them with Add items.' : 'Its cost is logged on this order as a Reprint for Profitability.' );
		}

		function formHtml() {
			var req = form.request;
			return '<div class="ypn-rm__form">' +
				'<div class="ypn-rm__labels">' + data.labels.map( function ( l ) {
					var n = form.qty[ l.key ] || 0;
					var asked = req ? req.items.filter( function ( i ) { return i.key === l.key; } )[ 0 ] : null;
					return '<label class="ypn-rm__lab' + ( n ? ' is-on' : '' ) + '">' +
						'<input type="checkbox" data-ypn-rm-pick="' + escAttr( l.key ) + '"' + ( n ? ' checked' : '' ) + '>' +
						'<span><b>' + esc( l.title ) + '</b><small>' + esc( [ l.material, l.quantity + ' ordered', 'item' === l.kind ? 'made by hand' : '', asked ? 'customer says ' + asked.qty + ' bad' : '' ].filter( Boolean ).join( ' · ' ) ) + '</small></span>' +
						'<span class="ypn-rm__qty"><input type="number" min="0" max="' + ( l.quantity * 2 ) + '" value="' + ( n || '' ) + '" placeholder="0" data-ypn-rm-qty="' + escAttr( l.key ) + '"> <small>of ' + l.quantity + '</small></span>' +
					'</label>';
				} ).join( '' ) + '</div>' +
				'<p class="ypn-rm__h">What went wrong</p>' + radios( 'ypn-rm-reason', data.reasons, form.reason ) +
				'<p class="ypn-rm__h">Who pays</p>' + radios( 'ypn-rm-payer', data.payers, form.payer ) +
				'<p class="ypn-rm__h">How it ships</p>' + radios( 'ypn-rm-ship', data.ships, form.ship ) +
				'<input type="text" class="ypn-rm__note" placeholder="Note (optional)" data-ypn-rm-note value="' + escAttr( form.note || '' ) + '">' +
				'<div class="ypn-rm__sum" data-ypn-rm-sum></div>' +
				( data.can_email ? '<label class="ypn-rm__notify"><input type="checkbox" data-ypn-rm-notify' + ( form.notify ? ' checked' : '' ) + '> Email the customer that replacements are on the way</label>' : '' ) +
				'<div class="ypn-rm__acts"><button type="button" class="ypn-btn ypn-btn--primary" data-ypn-rm-create>Create remake</button><button type="button" class="ypn-btn" data-ypn-rm-cancel>Cancel</button></div>' +
				'<p class="ypn-muted ypn-rm__foot">' + footText() + '</p>' +
			'</div>';
		}

		function drawSum() {
			var box = host.querySelector( '[data-ypn-rm-sum]' );
			if ( ! box ) {
				return;
			}
			var e = estimate();
			var payer = host.querySelector( '[name="ypn-rm-payer"]:checked' );
			var ours = ! payer || 'customer' !== payer.value;
			box.innerHTML =
				'<span>Remake (' + count( e.pieces, 'pieces' ) + ': material and labor)</span><b>' + money( e.make ) + '</b>' +
				( e.pack ? '<span>Packing + postage (estimate)</span><b>' + money( e.pack ) + '</b>' : '' ) +
				'<span><b>' + ( ours ? 'Cost of this mistake' : 'What it costs to make' ) + '</b></span><b class="' + ( ours ? 'ypn-bad' : '' ) + '">' + money( e.total ) + '</b>';
			var create = host.querySelector( '[data-ypn-rm-create]' );
			create.disabled = ! e.pieces;
			create.textContent = 'Create remake ' + data.number + '-R' + ( data.remakes.length + 1 );
		}

		function draw() {
			if ( ! document.body.contains( host ) ) {
				return;
			}
			var newReqs = data.requests.filter( function ( q ) { return 'new' === q.status; } );
			host.innerHTML =
				'<h3 class="ypn-card__title">Remakes' + ( newReqs.length ? ' <span class="ypn-pill ypn-pill--mag">Customer request</span>' : '' ) + '</h3>' +
				newReqs.map( function ( q ) {
					return '<div class="ypn-rm__req">' +
						'<p><b>' + esc( q.reason_label ) + '</b> · ' + esc( when( q.at ) ) + '</p>' +
						'<p>' + esc( itemsText( q.items ) ) + '</p>' +
						( q.note ? '<p class="ypn-rm__quote">“' + esc( q.note ) + '”</p>' : '' ) +
						( q.photos && q.photos.length ? '<p class="ypn-rm__photos">' + q.photos.map( function ( u ) {
							return '<a href="' + escAttr( u ) + '" target="_blank" rel="noopener"><img src="' + escAttr( u ) + '" alt="Customer photo"></a>';
						} ).join( '' ) + '</p>' : '' ) +
						( form ? '' : '<div class="ypn-rm__acts"><button type="button" class="ypn-btn ypn-btn--primary" data-ypn-rq-make="' + escAttr( q.id ) + '">Make remake</button><button type="button" class="ypn-btn" data-ypn-rq-decline="' + escAttr( q.id ) + '">Decline</button></div>' ) +
					'</div>';
				} ).join( '' ) +
				( data.remakes.length ? '<div class="ypn-rm__list">' + data.remakes.slice().reverse().map( function ( r ) {
					return '<div class="ypn-rm__job"><div><b>' + esc( r.number ) + '</b> ' + statusPill( r ) +
						'<small>' + esc( itemsText( r.items ) ) + '</small>' +
						'<small>' + esc( r.reason_label + ' · ' + r.payer_label + ' · ' + r.ship_label ) + ( 'customer' !== r.payer && 'cancelled' !== r.status ? ' · ' + esc( money( r.cost ) ) : '' ) + '</small></div>' +
						'<div class="ypn-rm__jobacts">' + nextStep( r, orderId ) + slipButton( r, orderId ) +
						( 'print' === r.status || 'ready' === r.status ? '<button type="button" class="ypn-more" data-ypn-rm-status="cancelled" data-ypn-rm="' + escAttr( r.id ) + '">Cancel</button>' : '' ) + '</div></div>';
				} ).join( '' ) + '</div>' : '' ) +
				( form ? formHtml() : ( data.labels.length
					? '<button type="button" class="ypn-btn" data-ypn-rm-open>+ Remake items</button>'
					: '<p class="ypn-muted">Nothing on this order can be remade.</p>' ) );
			drawSum();
		}

		function openForm( request ) {
			form = { request: request || null, qty: {}, reason: 'streak', payer: 'us', ship: 'new', notify: true, note: '' };
			if ( request ) {
				request.items.forEach( function ( i ) { form.qty[ i.key ] = i.qty; } );
				form.reason = { shipping: 'shipping', text: 'our_typo', cut: 'cut', print: 'streak' }[ request.reason ] || 'other';
			}
			draw();
		}

		function openAndShow() {
			if ( data.labels.length && ! form ) {
				openForm( null );
			} else {
				draw();
			}
			host.scrollIntoView( { block: 'start' } );
		}

		function readForm() {
			[ 'reason', 'payer', 'ship' ].forEach( function ( k ) {
				var on = host.querySelector( '[name="ypn-rm-' + k + '"]:checked' );
				if ( on ) {
					form[ k ] = on.value;
				}
			} );
			var note = host.querySelector( '[data-ypn-rm-note]' );
			form.note = note ? note.value : '';
			var notify = host.querySelector( '[data-ypn-rm-notify]' );
			form.notify = !! ( notify && notify.checked );
		}

		function refreshProfit() {
			var card = document.querySelector( '[data-ypn-profit]' );
			if ( card && YP.mountProfitCard ) {
				YP.mountProfitCard( card, orderId );
			}
		}

		host.addEventListener( 'input', function ( e ) {
			var key = e.target.getAttribute( 'data-ypn-rm-qty' );
			if ( key ) {
				form.qty[ key ] = Math.max( 0, parseInt( e.target.value, 10 ) || 0 );
				var box = host.querySelector( '[data-ypn-rm-pick="' + key + '"]' );
				box.checked = form.qty[ key ] > 0;
				box.closest( 'label' ).classList.toggle( 'is-on', box.checked );
				drawSum();
			}
		} );

		host.addEventListener( 'change', function ( e ) {
			var pick = e.target.getAttribute( 'data-ypn-rm-pick' );
			if ( pick ) {
				var label = data.labels.filter( function ( l ) { return l.key === pick; } )[ 0 ];
				form.qty[ pick ] = e.target.checked ? ( form.qty[ pick ] || label.quantity ) : 0;
				var qty = host.querySelector( '[data-ypn-rm-qty="' + pick + '"]' );
				qty.value = form.qty[ pick ] || '';
				e.target.closest( 'label' ).classList.toggle( 'is-on', e.target.checked );
				drawSum();
			}
			if ( 'radio' === e.target.type ) {
				readForm();
				host.querySelectorAll( '[name="' + e.target.name + '"]' ).forEach( function ( r ) {
					r.closest( 'label' ).classList.toggle( 'is-on', r.checked );
				} );
				var foot = host.querySelector( '.ypn-rm__foot' );
				if ( foot && 'ypn-rm-payer' === e.target.name ) {
					foot.textContent = footText();
				}
				drawSum();
			}
		} );

		host.addEventListener( 'click', function ( e ) {
			var t = e.target.closest( 'button' );
			if ( ! t ) {
				return;
			}
			if ( t.hasAttribute( 'data-ypn-rm-slip' ) ) {
				sendSlip( t );
			} else if ( t.hasAttribute( 'data-ypn-rm-open' ) ) {
				openForm( null );
			} else if ( t.hasAttribute( 'data-ypn-rm-cancel' ) ) {
				form = null;
				draw();
			} else if ( t.getAttribute( 'data-ypn-rq-make' ) ) {
				openForm( data.requests.filter( function ( q ) { return q.id === t.getAttribute( 'data-ypn-rq-make' ); } )[ 0 ] );
			} else if ( t.getAttribute( 'data-ypn-rq-decline' ) ) {
				YP.confirmModal( {
					title: 'Decline this request?',
					message: 'It leaves the Remakes list. The customer isn’t emailed, so let them know why.',
					confirmLabel: 'Decline',
					danger: true,
					onConfirm: function () {
						post( 'admin/order/' + orderId + '/remake-requests/' + t.getAttribute( 'data-ypn-rq-decline' ), { status: 'declined' } ).then( function ( d ) { data = d; draw(); } );
					}
				} );
			} else if ( t.hasAttribute( 'data-ypn-rm-create' ) ) {
				readForm();
				var items = Object.keys( form.qty ).filter( function ( k ) { return form.qty[ k ] > 0; } ).map( function ( k ) { return { key: k, qty: form.qty[ k ] }; } );
				t.disabled = true;
				t.textContent = 'Creating…';
				post( 'admin/order/' + orderId + '/remakes', {
					items: items,
					reason: form.reason,
					payer: form.payer,
					ship: form.ship,
					note: form.note,
					request: form.request ? form.request.id : '',
					notify: form.notify
				} ).then( function ( d ) {
					data = d;
					form = null;
					draw();
					refreshProfit();
				} ).catch( function ( error ) {
					t.disabled = false;
					window.alert( 'Couldn’t create the remake: ' + error.message );
					drawSum();
				} );
			} else if ( t.getAttribute( 'data-ypn-rm-status' ) ) {
				var status = t.getAttribute( 'data-ypn-rm-status' );
				var go = function () {
					t.disabled = true;
					post( 'admin/order/' + orderId + '/remakes/' + t.getAttribute( 'data-ypn-rm' ), { status: status } ).then( function ( d ) {
						data = d;
						draw();
						if ( 'cancelled' === status ) {
							refreshProfit();
						}
					} ).catch( function ( error ) {
						t.disabled = false;
						window.alert( error.message );
					} );
				};
				if ( 'cancelled' === status ) {
					YP.confirmModal( { title: 'Cancel this remake?', message: 'It leaves Print runs and its cost comes off Profitability.', confirmLabel: 'Cancel remake', danger: true, onConfirm: go } );
				} else {
					go();
				}
			}
		} );

		load();
		return {
			open: function () {
				if ( data ) {
					openAndShow();
				} else {
					startOpen = true;
				}
			}
		};
	};

	/* ---------- Orders › Remakes ---------- */

	YP.views.remakes = function ( viewEl ) {
		var show = 'open';

		function load() {
			viewEl.innerHTML = '<p class="yp-field__hint">Loading&hellip;</p>';
			YP.request( api( 'admin/next/remakes?range=' + encodeURIComponent( range ) ) ).then( draw ).catch( function ( error ) {
				viewEl.innerHTML = '<p class="yp-form__error">Couldn’t load remakes: ' + esc( error.message ) + '</p>';
			} );
		}

		function draw( data ) {
			if ( ! document.body.contains( viewEl ) ) {
				return;
			}
			var t = data.totals;
			var max = data.reasons.reduce( function ( m, r ) { return Math.max( m, r.cost ); }, 0 ) || 1;
			var jobs = data.jobs.filter( function ( j ) {
				return 'all' === show || ( 'open' === show ? j.open : ! j.open );
			} );
			viewEl.innerHTML =
				'<div class="ypn-sales__ranges ypn-profit__top" role="tablist">' + Object.keys( data.ranges ).map( function ( key ) {
					return '<button type="button" class="ypn-chip' + ( key === data.range ? ' is-on' : '' ) + '" data-ypn-range="' + escAttr( key ) + '">' + esc( data.ranges[ key ] ) + '</button>';
				} ).join( '' ) + '</div>' +
				'<form class="ypn-card ypn-rm-start" data-ypn-rm-start><label for="ypn-rm-order"><b>Start a remake</b></label>' +
					'<input type="text" id="ypn-rm-order" inputmode="numeric" autocomplete="off" placeholder="Order number">' +
					'<button type="submit" class="ypn-btn ypn-btn--primary">Pick items</button></form>' +
				'<div class="ypn-kpis">' +
					'<div class="ypn-card ypn-kpi"><span class="ypn-kpi__label">Remakes</span><span class="ypn-kpi__value">' + t.remakes + '</span><span class="ypn-kpi__note">on ' + t.orders + ' order' + ( 1 === t.orders ? '' : 's' ) + ( t.paid_orders ? ' · ' + ( t.orders / t.paid_orders * 100 ).toFixed( 1 ) + '% of orders' : '' ) + '</span></div>' +
					'<div class="ypn-card ypn-kpi"><span class="ypn-kpi__label">Pieces remade</span><span class="ypn-kpi__value">' + t.pieces.toLocaleString() + '</span><span class="ypn-kpi__note">' + ( t.printed ? ( t.pieces / t.printed * 100 ).toFixed( 1 ) + '% of ' + t.printed.toLocaleString() + ' sold' : 'no labels or stickers sold yet' ) + '</span></div>' +
					'<div class="ypn-card ypn-kpi"><span class="ypn-kpi__label">Cost of mistakes</span><span class="ypn-kpi__value ' + ( t.cost ? 'ypn-bad' : '' ) + '">' + money( t.cost ) + '</span><span class="ypn-kpi__note">material, labor and postage</span></div>' +
					'<div class="ypn-card ypn-kpi"><span class="ypn-kpi__label">Not on us</span><span class="ypn-kpi__value">' + ( t.billed + t.claims ) + '</span><span class="ypn-kpi__note">' + t.billed + ' billed to the customer · ' + t.claims + ' carrier claim' + ( 1 === t.claims ? '' : 's' ) + '</span></div>' +
				'</div>' +
				( data.requests.length ? '<section class="ypn-card ypn-rm-view"><h3 class="ypn-card__title">Customer requests <span class="ypn-pill ypn-pill--mag">' + data.requests.length + ' new</span></h3>' +
					'<table class="ypn-table"><thead><tr><th>Order</th><th>What they said</th><th>Items</th><th></th></tr></thead><tbody>' +
					data.requests.map( function ( q ) {
						return '<tr><td><a href="#/order/' + q.order_id + '"><b>' + esc( q.number ) + '</b></a><br><small class="ypn-muted">' + esc( q.customer ) + ' · ' + esc( when( q.at ) ) + '</small></td>' +
							'<td>' + esc( q.reason_label ) + ( q.note ? '<br><small class="ypn-muted">“' + esc( q.note.slice( 0, 140 ) ) + '”</small>' : '' ) + ( q.photos && q.photos.length ? '<br><small class="ypn-muted">' + q.photos.length + ' photo' + ( 1 === q.photos.length ? '' : 's' ) + '</small>' : '' ) + '</td>' +
							'<td>' + esc( itemsText( q.items ) ) + '</td>' +
							'<td><a class="ypn-btn" href="#/order/' + q.order_id + '">Review</a></td></tr>';
					} ).join( '' ) + '</tbody></table></section>' : '' ) +
				'<div class="ypn-rm__grid ypn-rm-view">' +
					'<section class="ypn-card"><h3 class="ypn-card__title">Why it happened</h3>' +
						( data.reasons.length ? data.reasons.map( function ( r ) {
							return '<div class="ypn-rm__bar"><span>' + esc( r.label ) + '</span><b>' + money( r.cost ) + '</b><i style="width:' + Math.max( 2, r.cost / max * 100 ) + '%"></i></div>';
						} ).join( '' ) : '<p class="ypn-muted">No remakes on us in this period.</p>' ) +
						'<p class="ypn-muted">Customer typos billed to them don’t count here.</p></section>' +
					'<section class="ypn-card"><h3 class="ypn-card__title">Remake jobs <span class="ypn-rm__show">' +
						[ [ 'open', 'Open' ], [ 'done', 'Done' ], [ 'all', 'All' ] ].map( function ( s ) {
							return '<button type="button" class="ypn-chip' + ( s[ 0 ] === show ? ' is-on' : '' ) + '" data-ypn-show="' + s[ 0 ] + '">' + s[ 1 ] + '</button>';
						} ).join( '' ) + '</span></h3>' +
						( jobs.length ? '<table class="ypn-table"><thead><tr><th>Remake</th><th>Items</th><th class="ypn-hide-phone">Reason</th><th>Qty</th><th class="ypn-hide-phone">Who pays</th><th>Cost</th><th>Status</th><th></th></tr></thead><tbody>' +
							jobs.map( function ( j ) {
								return '<tr><td><a href="#/order/' + j.order_id + '"><b>' + esc( j.number ) + '</b></a><br><small class="ypn-muted">' + esc( j.customer || '' ) + '</small></td>' +
									'<td>' + esc( itemsText( j.items ) ) + '</td>' +
									'<td class="ypn-hide-phone">' + esc( j.reason_label ) + '</td>' +
									'<td>' + j.pieces + '</td>' +
									'<td class="ypn-hide-phone">' + esc( j.payer_label ) + '</td>' +
									'<td>' + ( 'customer' === j.payer || 'cancelled' === j.status ? '—' : money( j.cost ) ) + '</td>' +
									'<td>' + statusPill( j ) + '</td>' +
									'<td>' + nextStep( j, j.order_id ).replace( 'data-ypn-rm=', 'data-ypn-order="' + j.order_id + '" data-ypn-rm=' ) + slipButton( j, j.order_id ) + '</td></tr>';
							} ).join( '' ) + '</tbody></table>'
							: '<p class="ypn-muted">' + ( 'open' === show ? 'No remakes waiting.' : 'Nothing here for this period.' ) + '</p>' ) +
						'<p class="ypn-muted">Labels and stickers waiting to print are in <a href="#/print-runs">Print runs</a> as their own rows.</p>' +
					'</section>' +
				'</div>';

			viewEl.querySelector( '[data-ypn-rm-start]' ).addEventListener( 'submit', function ( e ) {
				e.preventDefault();
				// "YP-1188", "#1188" or "1188"; a remake's "1188-R1" is its order.
				var m = /\d+/.exec( viewEl.querySelector( '#ypn-rm-order' ).value );
				if ( m ) {
					window.location.hash = '#/order/' + m[ 0 ] + '-remake';
				}
			} );
			viewEl.querySelectorAll( '[data-ypn-range]' ).forEach( function ( b ) {
				b.addEventListener( 'click', function () {
					range = b.getAttribute( 'data-ypn-range' );
					try {
						window.localStorage.setItem( 'ypRemakesRange', range );
					} catch ( e ) {}
					load();
				} );
			} );
			viewEl.querySelectorAll( '[data-ypn-show]' ).forEach( function ( b ) {
				b.addEventListener( 'click', function () {
					show = b.getAttribute( 'data-ypn-show' );
					draw( data );
				} );
			} );
			viewEl.querySelectorAll( '[data-ypn-rm-slip]' ).forEach( function ( b ) {
				b.addEventListener( 'click', function () { sendSlip( b ); } );
			} );
			viewEl.querySelectorAll( '[data-ypn-rm-status]' ).forEach( function ( b ) {
				b.addEventListener( 'click', function () {
					b.disabled = true;
					post( 'admin/order/' + b.getAttribute( 'data-ypn-order' ) + '/remakes/' + b.getAttribute( 'data-ypn-rm' ), { status: b.getAttribute( 'data-ypn-rm-status' ) } ).then( load ).catch( function ( error ) {
						b.disabled = false;
						window.alert( error.message );
					} );
				} );
			} );
		}

		load();
	};
}() );
