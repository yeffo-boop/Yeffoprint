/**
 * Profitability (direct request 2026-12-16, mockups/brand-studio-profit/ 2a-2d):
 *
 * - `#/profit` under Today: revenue, what it cost, contribution margin
 *   before overhead, where the money goes (recorded vs estimated), by
 *   product line, and orders lowest margin first.
 * - `#/costs` under Settings: the rates estimates use (vinyl rolls, ink,
 *   lamination, labor, packaging, payment fees) and a purchases log.
 * - YP.mountProfitCard(): the "Profit on this order" card on an order page,
 *   with "Log reprint or waste" and "Change labor time".
 *
 * Numbers come from woocommerce/class-order-costs.php via
 * rest/admin/class-admin-profit-controller.php.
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
		range = window.localStorage.getItem( 'ypProfitRange' ) || range;
	} catch ( e ) {}

	function money( value, symbol, cents ) {
		var n = Number( value || 0 );
		var opts = cents || Math.abs( n ) < 100 ? { minimumFractionDigits: 2, maximumFractionDigits: 2 } : { maximumFractionDigits: 0 };
		return ( n < 0 ? '−' : '' ) + ( symbol || '$' ) + Math.abs( n ).toLocaleString( 'en-US', opts );
	}

	function pct( value ) {
		return null === value || undefined === value ? '—' : Math.round( value ) + '%';
	}

	function post( path, body, method ) {
		return YP.request( api( path ), {
			method: method || 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: body ? JSON.stringify( body ) : undefined
		} );
	}

	function sourceTag( amount, recorded ) {
		if ( recorded >= amount - 0.005 ) {
			return '<span class="ypn-src ypn-src--rec">Recorded</span>';
		}
		if ( recorded > 0 ) {
			return '<span class="ypn-src ypn-src--mix">Partly recorded</span>';
		}
		return '<span class="ypn-src ypn-src--est">Estimate</span>';
	}

	/* ---------- Today › Profitability ---------- */

	YP.views.profit = function ( viewEl ) {
		function load() {
			viewEl.innerHTML = '<p class="yp-field__hint">Loading&hellip;</p>';
			YP.request( api( 'admin/next/profit?range=' + encodeURIComponent( range ) ) ).then( draw ).catch( function ( error ) {
				viewEl.innerHTML = '<p class="yp-form__error">Couldn’t load profitability: ' + esc( error.message ) + '</p>';
			} );
		}

		function draw( data ) {
			if ( ! document.body.contains( viewEl ) ) {
				return;
			}
			var t = data.totals;
			var sym = data.currency_symbol;
			var max = data.categories.reduce( function ( m, c ) { return Math.max( m, c.amount ); }, 0 ) || 1;

			viewEl.innerHTML =
				'<div class="ypn-sales__ranges ypn-profit__top" role="tablist">' + Object.keys( data.ranges ).map( function ( key ) {
					return '<button type="button" class="ypn-chip' + ( key === data.range ? ' is-on' : '' ) + '" data-ypn-range="' + escAttr( key ) + '" role="tab" aria-selected="' + ( key === data.range ? 'true' : 'false' ) + '">' + esc( data.ranges[ key ] ) + '</button>';
				} ).join( '' ) + '<a class="ypn-btn ypn-profit__settings" href="#/costs">Cost settings</a></div>' +
				( data.configured ? '' : '<div class="ypn-card ypn-profit__setup"><div><b>These use starter rates</b><span>Your roll and ink prices are filled in from supplier list prices. Check them, add labor and packaging, then Save.</span></div><a class="ypn-btn ypn-btn--primary" href="#/costs">Set your costs</a></div>' ) +
				'<div class="ypn-kpis">' +
					'<div class="ypn-card ypn-kpi"><span class="ypn-kpi__label">Revenue</span><span class="ypn-kpi__value">' + esc( money( t.revenue, sym ) ) + '</span><span class="ypn-kpi__note">' + t.orders + ( 1 === t.orders ? ' paid order' : ' paid orders' ) + ', after refunds</span></div>' +
					'<div class="ypn-card ypn-kpi"><span class="ypn-kpi__label">What it cost you</span><span class="ypn-kpi__value">' + esc( money( t.cost, sym ) ) + '</span><span class="ypn-kpi__note">' + esc( money( t.per_order, sym, true ) ) + ' per order</span></div>' +
					'<div class="ypn-card ypn-kpi ypn-kpi--good"><span class="ypn-kpi__label">Contribution margin</span><span class="ypn-kpi__value ' + ( t.margin >= 0 ? 'ypn-good' : 'ypn-bad' ) + '">' + esc( money( t.margin, sym ) ) + '</span><span class="ypn-kpi__note">' + pct( t.margin_pct ) + ' of revenue, before overhead</span></div>' +
					'<div class="ypn-card ypn-kpi"><span class="ypn-kpi__label">How sure these costs are</span><span class="ypn-kpi__value">' + t.recorded_pct + '% <small>recorded</small></span>' +
						'<span class="ypn-profit__cov" aria-hidden="true"><i style="width:' + t.recorded_pct + '%"></i><i class="is-est" style="width:' + ( 100 - t.recorded_pct ) + '%"></i></span>' +
						'<span class="ypn-kpi__note">Rest estimated from your cost settings</span></div>' +
				'</div>' +
				'<div class="ypn-profit__grid">' +
					'<section class="ypn-card"><h3 class="ypn-card__title">Where the money goes <span>' + esc( data.label ) + '</span></h3>' +
						'<p class="ypn-profit__legend"><span><i class="is-rec"></i>Recorded (Shippo labels, WooPayments fees, costs you logged)</span><span><i class="is-est"></i>Estimated</span></p>' +
						( data.categories.length ? '<div class="ypn-profit__bars">' + data.categories.map( function ( c ) {
							var rec = c.recorded / ( c.amount || 1 ) * 100;
							return '<div class="ypn-profit__bar" title="' + escAttr( c.label + ': ' + money( c.amount, sym, true ) + ( c.recorded ? ' (' + money( c.recorded, sym, true ) + ' recorded)' : '' ) ) + '">' +
								'<span class="ypn-profit__name">' + esc( c.label ) + '</span>' +
								'<span class="ypn-profit__track" style="width:' + ( c.amount / max * 100 ).toFixed( 1 ) + '%">' +
									( rec > 0 ? '<i class="is-rec" style="flex:' + rec.toFixed( 1 ) + '"></i>' : '' ) +
									( rec < 100 ? '<i class="is-est" style="flex:' + ( 100 - rec ).toFixed( 1 ) + '"></i>' : '' ) +
								'</span>' +
								'<b>' + esc( money( c.amount, sym ) ) + '</b>' + sourceTag( c.amount, c.recorded ) +
							'</div>';
						} ).join( '' ) + '</div>' : '<p class="yp-field__hint">No paid orders in this range.</p>' ) +
						( data.materials_bought > 0 ? '<p class="ypn-muted ypn-profit__foot">Materials you logged buying in these days: <b>' + esc( money( data.materials_bought, sym ) ) + '</b>. Estimated use: <b>' + esc( money( data.materials_used, sym ) ) + '</b>. If these drift far apart, tweak your cost settings.</p>' : '' ) +
					'</section>' +
					'<section class="ypn-card"><h3 class="ypn-card__title">By product line</h3>' +
						( data.lines.length ? '<table class="ypn-table"><thead><tr><th>Line</th><th class="ypn-hide-phone">Revenue</th><th>Cost</th><th>Margin</th></tr></thead><tbody>' + data.lines.map( function ( l ) {
							var m = l.margin_pct;
							return '<tr><td><b>' + esc( l.label ) + '</b></td><td class="ypn-hide-phone">' + esc( money( l.revenue, sym ) ) + '</td><td>' + esc( money( l.cost, sym ) ) + '</td>' +
								'<td class="ypn-profit__m"><i class="' + ( null !== m && m < 35 ? 'is-low' : '' ) + '" style="width:' + Math.max( 4, Math.min( 100, m || 0 ) * 0.8 ) + 'px"></i>' + pct( m ) + '</td></tr>';
						} ).join( '' ) + '</tbody></table>' : '<p class="yp-field__hint">Nothing sold in this range.</p>' ) +
					'</section>' +
				'</div>' +
				'<section class="ypn-card"><h3 class="ypn-card__title">Orders, lowest margin first <span>' + ( data.orders.length < t.orders ? 'lowest ' + data.orders.length + ' of ' + t.orders : t.orders + ' orders' ) + '</span></h3>' +
					( data.orders.length ? '<table class="ypn-table ypn-profit__orders"><thead><tr><th>Order</th><th class="ypn-hide-phone">Customer</th><th>Paid</th><th class="ypn-hide-phone">Cost</th><th>Margin</th><th class="ypn-hide-phone">Notes</th></tr></thead><tbody>' + data.orders.map( function ( o ) {
						return '<tr><td><a href="#/order/' + o.id + '"><b>#' + esc( o.number ) + '</b></a></td>' +
							'<td class="ypn-hide-phone">' + esc( o.customer || '—' ) + ( o.what ? '<br><span class="ypn-muted">' + esc( o.what ) + '</span>' : '' ) + '</td>' +
							'<td>' + esc( money( o.revenue, sym, true ) ) + '</td><td class="ypn-hide-phone">' + esc( money( o.cost, sym, true ) ) + '</td>' +
							'<td class="' + ( o.margin < 0 || ( null !== o.margin_pct && o.margin_pct < 20 ) ? 'ypn-bad' : 'ypn-good' ) + '"><b>' + esc( money( o.margin, sym, true ) ) + '</b> <span class="ypn-muted">' + pct( o.margin_pct ) + '</span></td>' +
							'<td class="ypn-hide-phone">' + o.notes.map( function ( n ) { return '<span class="ypn-src ypn-src--' + escAttr( n.tone ) + '">' + esc( n.text ) + '</span>'; } ).join( ' ' ) + '</td></tr>';
					} ).join( '' ) + '</tbody></table>' : '<p class="yp-field__hint">No paid orders in this range.</p>' ) +
				'</section>';

			viewEl.querySelectorAll( '[data-ypn-range]' ).forEach( function ( button ) {
				button.addEventListener( 'click', function () {
					range = button.getAttribute( 'data-ypn-range' );
					try {
						window.localStorage.setItem( 'ypProfitRange', range );
					} catch ( e ) {}
					load();
				} );
			} );
		}

		load();
	};

	/* ---------- Settings › Costs ---------- */

	var RATE_FIELDS = [
		[ 'Ink, lamination, finishes', [
			[ 'ink_sq_in', 'Ink', '$ per sq in printed', 4 ],
			[ 'laminate_sq_in', 'Laminate', '$ per sq in, on laminated vinyls', 4 ],
			[ 'default_sq_in', 'Vinyl with no roll entered', '$ per sq in', 4 ],
			[ 'waste_pct', 'Waste allowance', '% extra vinyl + ink for test cuts and misprints', 1 ]
		] ],
		[ 'Labor and packaging', [
			[ 'labor_rate', 'Your hourly rate', '$ per hour', 2 ],
			[ 'minutes_per_order', 'Per order', 'minutes to pick, pack and label', 1 ],
			[ 'minutes_per_100', 'Per 100 labels or stickers', 'minutes to print, cut and weed', 1 ],
			[ 'minutes_per_3d', 'Per 3D print', 'minutes to set up and clean', 1 ],
			[ 'packaging_order', 'Packaging per box', '$ mailer, bag, insert', 2 ],
			[ 'print3d_item', '3D print material', '$ filament + power per item', 2 ]
		] ],
		[ 'Payment fees and postage', [
			[ 'card_pct', 'Card %', 'used only when WooPayments didn’t save the real fee', 2 ],
			[ 'card_fixed', 'Card fixed fee', '$ per payment', 2 ],
			[ 'crypto_pct', 'Crypto (NOWPayments) %', '', 2 ],
			[ 'venmo_pct', 'Venmo %', '', 2 ],
			[ 'zelle_pct', 'Zelle %', '', 2 ],
			[ 'postage_markup', 'Shipping markup', '$ taken off shipping charged when the label price wasn’t saved', 2 ]
		] ]
	];

	YP.views.costs = function ( viewEl ) {
		var state = null;

		function load() {
			viewEl.innerHTML = '<p class="yp-field__hint">Loading&hellip;</p>';
			YP.request( api( 'admin/next/costs' ) ).then( draw ).catch( function ( error ) {
				viewEl.innerHTML = '<p class="yp-form__error">Couldn’t load costs: ' + esc( error.message ) + '</p>';
			} );
		}

		function num( value, digits ) {
			return null === value || undefined === value ? '' : String( Math.round( Number( value ) * Math.pow( 10, digits ) ) / Math.pow( 10, digits ) );
		}

		function draw( data ) {
			state = data;
			if ( ! document.body.contains( viewEl ) ) {
				return;
			}
			var s = data.settings;
			var types = data.expense_types;
			var today = new Date().toISOString().slice( 0, 10 );

			viewEl.innerHTML =
				'<p class="ypn-muted ypn-costs__intro">Rough numbers are fine. Profitability uses these to estimate, and swaps in real numbers wherever the site has them (Shippo label prices, WooPayments fees, reprints you log). Orders keep the rates from the day they shipped.</p>' +
				'<section class="ypn-card"><h3 class="ypn-card__title">Vinyl rolls <span>per material in Catalog</span></h3>' +
					'<div class="ypn-costs__scroll"><table class="ypn-table ypn-costs__rolls"><thead><tr><th>Material</th><th>Width (in)</th><th>Length (yd)</th><th>Usable %</th><th>Roll price</th><th>Laminated</th><th>Extra finish $/sq in</th><th>= per sq in</th></tr></thead><tbody>' +
					data.materials.map( function ( m ) {
						var r = m.roll || {};
						return '<tr data-ypn-roll="' + m.id + '"><td><b>' + esc( m.name ) + '</b></td>' +
							'<td><input type="number" step="0.1" min="0" data-k="width_in" value="' + escAttr( num( r.width_in, 2 ) ) + '" placeholder="20"></td>' +
							'<td><input type="number" step="1" min="0" data-k="length_yd" value="' + escAttr( num( r.length_yd, 1 ) ) + '" placeholder="50"></td>' +
							'<td><input type="number" step="1" min="0" max="100" data-k="usable_pct" value="' + escAttr( num( m.roll ? r.usable_pct : 90, 0 ) ) + '"></td>' +
							'<td><input type="number" step="0.01" min="0" data-k="price" value="' + escAttr( num( r.price, 2 ) ) + '" placeholder="0.00"></td>' +
							'<td><input type="checkbox" data-k="laminated"' + ( ! m.roll || r.laminated ? ' checked' : '' ) + '></td>' +
							'<td><input type="number" step="0.001" min="0" data-k="finish_sq_in" value="' + escAttr( num( r.finish_sq_in, 4 ) ) + '" placeholder="0"></td>' +
							'<td class="ypn-muted">$' + Number( m.per_sq_in ).toFixed( 4 ) + ( m.roll && m.roll.price ? '' : ' <small>(default)</small>' ) + '</td></tr>';
					} ).join( '' ) +
					'</tbody></table></div>' +
					'<p class="ypn-muted">Area comes from each label’s print size plus a little room for gaps, times how many were ordered.</p>' +
				'</section>' +
				'<div class="ypn-costs__grid">' + RATE_FIELDS.map( function ( group ) {
					return '<section class="ypn-card"><h3 class="ypn-card__title">' + esc( group[ 0 ] ) + '</h3>' + group[ 1 ].map( function ( f ) {
						return '<label class="ypn-costs__rate"><span><b>' + esc( f[ 1 ] ) + '</b>' + ( f[ 2 ] ? '<small>' + esc( f[ 2 ] ) + '</small>' : '' ) + '</span>' +
							'<input type="number" step="any" min="0" data-ypn-rate="' + f[ 0 ] + '" value="' + escAttr( num( s[ f[ 0 ] ], f[ 3 ] ) ) + '"></label>';
					} ).join( '' ) + '</section>';
				} ).join( '' ) + '</div>' +
				'<div class="ypn-costs__save"><button type="button" class="ypn-btn ypn-btn--primary" data-ypn-save>Save costs</button><span data-ypn-saved class="ypn-muted"></span></div>' +
				'<section class="ypn-card"><h3 class="ypn-card__title">Recorded expenses <span>what you actually bought</span></h3>' +
					'<div class="ypn-costs__add">' +
						'<input type="date" data-ypn-exp="date" value="' + today + '">' +
						'<input type="text" data-ypn-exp="what" placeholder="White Gloss 20&quot; × 50 yd, 2 rolls">' +
						'<select data-ypn-exp="type">' + Object.keys( types ).map( function ( k ) { return '<option value="' + escAttr( k ) + '">' + esc( types[ k ] ) + '</option>'; } ).join( '' ) + '</select>' +
						'<input type="number" step="0.01" min="0" data-ypn-exp="amount" placeholder="Amount">' +
						'<button type="button" class="ypn-btn" data-ypn-exp-add>Add expense</button>' +
					'</div>' +
					( data.expenses.length ? '<table class="ypn-table"><thead><tr><th>Date</th><th>What</th><th class="ypn-hide-phone">Type</th><th>Amount</th><th></th></tr></thead><tbody>' + data.expenses.map( function ( e ) {
						return '<tr><td>' + esc( e.date ) + '</td><td>' + esc( e.what ) + '</td><td class="ypn-hide-phone">' + esc( types[ e.type ] || e.type ) + '</td><td>' + esc( money( e.amount, '$', true ) ) + '</td>' +
							'<td><button type="button" class="ypn-more" data-ypn-exp-del="' + escAttr( e.id ) + '">Remove</button></td></tr>';
					} ).join( '' ) + '</tbody></table>' : '<p class="yp-field__hint">Nothing logged yet. Purchases are only compared with the estimates on Profitability; they don’t change any order’s cost.</p>' ) +
				'</section>';

			viewEl.querySelector( '[data-ypn-save]' ).addEventListener( 'click', save );
			viewEl.querySelector( '[data-ypn-exp-add]' ).addEventListener( 'click', addExpense );
			viewEl.querySelectorAll( '[data-ypn-exp-del]' ).forEach( function ( b ) {
				b.addEventListener( 'click', function () {
					b.disabled = true;
					post( 'admin/next/costs/expenses/' + encodeURIComponent( b.getAttribute( 'data-ypn-exp-del' ) ), null, 'DELETE' ).then( draw ).catch( function ( error ) {
						b.disabled = false;
						window.alert( error.message );
					} );
				} );
			} );
		}

		function save() {
			var button = viewEl.querySelector( '[data-ypn-save]' );
			var body = { materials: {} };
			viewEl.querySelectorAll( '[data-ypn-rate]' ).forEach( function ( input ) {
				if ( '' !== input.value ) {
					body[ input.getAttribute( 'data-ypn-rate' ) ] = parseFloat( input.value );
				}
			} );
			viewEl.querySelectorAll( '[data-ypn-roll]' ).forEach( function ( row ) {
				var r = { id: parseInt( row.getAttribute( 'data-ypn-roll' ), 10 ) };
				var any = false;
				row.querySelectorAll( '[data-k]' ).forEach( function ( input ) {
					var k = input.getAttribute( 'data-k' );
					if ( 'checkbox' === input.type ) {
						r[ k ] = input.checked;
					} else {
						r[ k ] = parseFloat( input.value ) || 0;
						if ( 'usable_pct' !== k && r[ k ] > 0 ) {
							any = true;
						}
					}
				} );
				// A row only counts once something besides "usable" is filled in,
				// or the laminated box is unticked.
				if ( any || ! r.laminated ) {
					body.materials[ r.id ] = r;
				}
			} );
			button.disabled = true;
			post( 'admin/next/costs', body ).then( function ( data ) {
				draw( data );
				var saved = viewEl.querySelector( '[data-ypn-saved]' );
				if ( saved ) {
					saved.textContent = 'Saved. Profitability uses these now.';
				}
			} ).catch( function ( error ) {
				button.disabled = false;
				window.alert( 'Couldn’t save: ' + error.message );
			} );
		}

		function addExpense() {
			var get = function ( k ) { return viewEl.querySelector( '[data-ypn-exp="' + k + '"]' ).value; };
			var button = viewEl.querySelector( '[data-ypn-exp-add]' );
			button.disabled = true;
			post( 'admin/next/costs/expenses', { date: get( 'date' ), what: get( 'what' ), type: get( 'type' ), amount: parseFloat( get( 'amount' ) ) || 0 } ).then( draw ).catch( function ( error ) {
				button.disabled = false;
				window.alert( error.message );
			} );
		}

		load();
	};

	/* ---------- Order page card ---------- */

	YP.mountProfitCard = function ( host, orderId ) {
		if ( ! host ) {
			return;
		}
		host.innerHTML = '<h3 class="ypn-card__title">Profit on this order</h3><p class="yp-field__hint">Working it out&hellip;</p>';

		function draw( b ) {
			if ( ! document.body.contains( host ) ) {
				return;
			}
			var low = null !== b.margin_pct && b.margin_pct < 20;
			host.innerHTML =
				'<h3 class="ypn-card__title">Profit on this order' + ( null !== b.margin_pct ? ' <span class="ypn-pill ypn-pill--' + ( low ? 'mag' : 'grn' ) + '">' + pct( b.margin_pct ) + ' margin</span>' : '' ) + '</h3>' +
				'<div class="ypn-profit__lines">' +
					'<div><span>Customer paid</span><b>' + esc( money( b.revenue, '$', true ) ) + '</b><i></i></div>' +
					b.lines.map( function ( l ) {
						return '<div><span>' + esc( l.label ) + ( l.detail ? '<small>' + esc( l.detail ) + '</small>' : '' ) + '</span><b>−' + esc( money( l.amount, '$', true ) ) + '</b>' +
							'<i class="ypn-src ypn-src--' + ( l.recorded ? 'rec">Rec.' : 'est">Est.' ) + '</i></div>';
					} ).join( '' ) +
					'<div class="ypn-profit__total"><span>Cost</span><b>' + esc( money( b.cost, '$', true ) ) + '</b><i></i></div>' +
					'<div class="ypn-profit__total"><span><b>Contribution margin</b></span><b class="' + ( b.margin < 0 || low ? 'ypn-bad' : 'ypn-good' ) + '">' + esc( money( b.margin, '$', true ) ) + '</b><i></i></div>' +
				'</div>' +
				( b.extras.length ? '<p class="ypn-muted ypn-profit__extras">' + b.extras.map( function ( x ) {
					return esc( x.note || x.type ) + ' · ' + esc( money( x.amount, '$', true ) ) + ' <button type="button" class="ypn-more" data-ypn-x-del="' + escAttr( x.id ) + '">Remove</button>';
				} ).join( '<br>' ) + '</p>' : '' ) +
				'<div class="ypn-profit__acts"><button type="button" class="ypn-btn" data-ypn-x-add>+ Log reprint or waste</button><button type="button" class="ypn-btn" data-ypn-labor>Change labor time</button></div>' +
				'<div data-ypn-x-form hidden class="ypn-profit__form">' +
					'<select data-ypn-x="type"><option value="reprint">Reprint</option><option value="waste">Waste</option><option value="other">Other</option></select>' +
					'<input type="number" step="0.01" min="0" placeholder="Cost $" data-ypn-x="amount">' +
					'<input type="text" placeholder="What happened (12 labels, bad cut)" data-ypn-x="note">' +
					'<button type="button" class="ypn-btn ypn-btn--primary" data-ypn-x-save>Save</button>' +
				'</div>' +
				'<p class="ypn-muted ypn-profit__foot">' + ( b.frozen ? 'Estimates use the cost settings from the day it shipped.' : 'Estimates use your current cost settings until it ships.' ) + '</p>';

			host.querySelector( '[data-ypn-x-add]' ).addEventListener( 'click', function () {
				var form = host.querySelector( '[data-ypn-x-form]' );
				form.hidden = ! form.hidden;
			} );
			host.querySelector( '[data-ypn-x-save]' ).addEventListener( 'click', function ( e ) {
				var get = function ( k ) { return host.querySelector( '[data-ypn-x="' + k + '"]' ).value; };
				e.target.disabled = true;
				send( { add: { type: get( 'type' ), amount: parseFloat( get( 'amount' ) ) || 0, note: get( 'note' ) } }, e.target );
			} );
			host.querySelector( '[data-ypn-labor]' ).addEventListener( 'click', function ( e ) {
				var answer = window.prompt( 'Minutes you spent on this order (leave blank to go back to the estimate):', null !== b.labor_minutes ? String( b.labor_minutes ) : '' );
				if ( null === answer ) {
					return;
				}
				send( { labor_minutes: '' === answer.trim() ? null : parseFloat( answer ) }, e.target );
			} );
			host.querySelectorAll( '[data-ypn-x-del]' ).forEach( function ( button ) {
				button.addEventListener( 'click', function () {
					send( { remove: button.getAttribute( 'data-ypn-x-del' ) }, button );
				} );
			} );
		}

		function send( body, button ) {
			if ( button ) {
				button.disabled = true;
			}
			post( 'admin/order/' + orderId + '/profit', body ).then( draw ).catch( function ( error ) {
				if ( button ) {
					button.disabled = false;
				}
				window.alert( error.message );
			} );
		}

		YP.request( api( 'admin/order/' + orderId + '/profit' ) ).then( draw ).catch( function ( error ) {
			host.innerHTML = '<h3 class="ypn-card__title">Profit on this order</h3><p class="yp-form__error">' + esc( error.message ) + '</p>';
		} );
	};
} )();
