/**
 * Customers — direct request: "customer list/CRM... I want to be able
 * to add notes to customers so when I print their future orders I can
 * refer to them." Lists every non-administrator WordPress user
 * (`/admin/customers`, class-admin-customer-controller.php), searchable
 * and paginated server-side, same pattern as views/order-history.js.
 *
 * Clicking a row opens a drawer with that customer's stats, contact
 * details and saved addresses (Edit details, Send password reset email),
 * their notes
 * (add/delete right there), and their 10 most recent orders — each of
 * which opens the same familiar order drawer (YP.openWcOrderDrawer())
 * every other screen already uses. Adding/removing a note here and
 * adding one from an order drawer (app.js's own Customer Notes panel)
 * both write to the same email-keyed note history, so either place
 * always shows the same list.
 */

( function () {
	'use strict';

	var YP = window.YPAdminApp;
	if ( ! YP ) {
		return;
	}

	var PER_PAGE = 20;

	function endpoint( path, query ) {
		return yeffoprintAdminApp.restUrl + 'admin/' + path + ( query ? '?' + query : '' );
	}

	function formatMoney( amount ) {
		return '$' + ( parseFloat( amount ) || 0 ).toFixed( 2 );
	}

	// `customer.registered` (WP_User::user_registered) is a raw MySQL
	// "YYYY-MM-DD HH:MM:SS" string, not real ISO 8601 like every other
	// date this app's REST endpoints send (those already go through
	// WC_DateTime::date('c')) — the space-for-T swap is what makes
	// `new Date()` parse it reliably across browsers instead of
	// silently returning "Invalid Date" in stricter ones.
	function formatDate( value ) {
		return value ? new Date( value.replace( ' ', 'T' ) ).toLocaleDateString() : '—';
	}

	YP.views.customers = function ( viewEl ) {
		var page        = 1;
		var searchTimer = null;
		var requestToken = 0;

		viewEl.innerHTML =
			'<p class="yp-app__intro">Every registered customer account — order history, lifetime spend, and staff notes you can refer back to on their next order.</p>' +
			'<div class="yp-list-toolbar">' +
				'<input type="text" class="yp-list-toolbar__search" data-yp-search placeholder="Search by name, email, or username&hellip;" />' +
			'</div>' +
			'<div class="yp-record-card"><table class="yp-record-table"><thead><tr>' +
				'<th>Customer</th><th>Orders</th><th>Total Spent</th><th>Last Order</th><th>Notes</th>' +
			'</tr></thead><tbody data-yp-rows><tr class="yp-empty-row"><td colspan="5">Loading&hellip;</td></tr></tbody></table></div>' +
			'<div class="yp-pagination" data-yp-pagination></div>';

		var rowsEl       = viewEl.querySelector( '[data-yp-rows]' );
		var searchEl     = viewEl.querySelector( '[data-yp-search]' );
		var paginationEl = viewEl.querySelector( '[data-yp-pagination]' );

		function load() {
			var token = ++requestToken;
			rowsEl.innerHTML = '<tr class="yp-empty-row"><td colspan="5">Loading&hellip;</td></tr>';
			paginationEl.innerHTML = '';

			var query = 'page=' + page + '&per_page=' + PER_PAGE;
			if ( searchEl.value.trim() ) {
				query += '&search=' + encodeURIComponent( searchEl.value.trim() );
			}

			YP.request( endpoint( 'customers', query ) )
				.then( function ( response ) {
					if ( token !== requestToken ) {
						return;
					}
					renderRows( response.customers || [] );
					renderPagination( response.total || 0, response.max_num_pages || 0 );
				} )
				.catch( function ( error ) {
					if ( token !== requestToken ) {
						return;
					}
					rowsEl.innerHTML = '<tr class="yp-empty-row"><td colspan="5">Couldn’t load customers: ' + YP.escapeHtml( error.message ) + '</td></tr>';
				} );
		}

		function renderRows( customers ) {
			if ( ! customers.length ) {
				rowsEl.innerHTML = '<tr class="yp-empty-row"><td colspan="5">No customers match.</td></tr>';
				return;
			}

			rowsEl.innerHTML = customers.map( function ( customer ) {
				return (
					'<tr class="yp-row-clickable" data-yp-open-customer="' + customer.id + '">' +
						'<td>' +
							'<div>' + YP.escapeHtml( customer.name || '—' ) + '</div>' +
							'<div class="yp-field__hint" style="margin:0;">' + YP.escapeHtml( customer.email || '' ) + '</div>' +
						'</td>' +
						'<td>' + customer.order_count + '</td>' +
						'<td>' + formatMoney( customer.total_spent ) + '</td>' +
						'<td>' + formatDate( customer.last_order_date ) + '</td>' +
						'<td>' + ( customer.note_count ? '<span class="yp-pill yp-pill--neutral">' + customer.note_count + '</span>' : '—' ) + '</td>' +
					'</tr>'
				);
			} ).join( '' );

			rowsEl.querySelectorAll( '[data-yp-open-customer]' ).forEach( function ( row ) {
				row.addEventListener( 'click', function () {
					openCustomerDrawer( parseInt( row.getAttribute( 'data-yp-open-customer' ), 10 ) );
				} );
			} );
		}

		function renderPagination( total, maxPages ) {
			if ( maxPages <= 1 ) {
				return;
			}
			paginationEl.innerHTML =
				'<button type="button" class="wp-block-button__link is-style-outline" data-yp-prev-page' + ( 1 === page ? ' disabled' : '' ) + '>&larr; Previous</button>' +
				'<span class="yp-pagination__status">Page ' + page + ' of ' + maxPages + ' &middot; ' + total + ' customer' + ( 1 === total ? '' : 's' ) + '</span>' +
				'<button type="button" class="wp-block-button__link is-style-outline" data-yp-next-page' + ( page >= maxPages ? ' disabled' : '' ) + '>Next &rarr;</button>';

			var prevButton = paginationEl.querySelector( '[data-yp-prev-page]' );
			var nextButton = paginationEl.querySelector( '[data-yp-next-page]' );
			if ( prevButton ) {
				prevButton.addEventListener( 'click', function () { page -= 1; load(); } );
			}
			if ( nextButton ) {
				nextButton.addEventListener( 'click', function () { page += 1; load(); } );
			}
		}

		function notesListHtml( notes ) {
			if ( ! notes.length ) {
				return '<p class="yp-field__hint">No notes yet.</p>';
			}
			return '<div class="yp-customer-notes-list">' + notes.map( function ( note ) {
				return (
					'<div class="yp-customer-note">' +
						'<div class="yp-customer-note__meta">' +
							'<span>' + YP.escapeHtml( note.created_by_name ) + '</span>' +
							'<span>' + YP.escapeHtml( new Date( note.created_at.replace( ' ', 'T' ) ).toLocaleString() ) + '</span>' +
						'</div>' +
						'<div class="yp-customer-note__text">' + YP.escapeHtml( note.note ) + '</div>' +
						'<button type="button" class="yp-row-action" data-yp-delete-note="' + note.id + '">Delete</button>' +
					'</div>'
				);
			} ).join( '' ) + '</div>';
		}

		function openCustomerDrawer( id ) {
			var drawer = document.createElement( 'div' );
			drawer.className = 'yp-drawer yp-drawer--wide yp-drawer--center';
			drawer.setAttribute( 'aria-hidden', 'true' );
			drawer.innerHTML =
				'<div class="yp-drawer__backdrop"></div>' +
				'<div class="yp-drawer__panel" role="dialog" aria-modal="true" aria-label="Customer detail">' +
					'<div class="yp-drawer__header"><span class="yp-drawer__title-group" data-yp-drawer-title>Customer detail</span>' +
						'<button type="button" class="yp-icon-button" data-yp-drawer-close aria-label="Close">&times;</button>' +
					'</div>' +
					'<div class="yp-drawer__body" data-yp-body><p class="yp-field__hint">Loading&hellip;</p></div>' +
				'</div>';

			document.body.appendChild( drawer );
			YP.initDrawer( drawer );
			YP.openDrawer( drawer );

			loadCustomerDetail( id, drawer );
		}

		function loadCustomerDetail( id, drawer ) {
			var bodyEl = drawer.querySelector( '[data-yp-body]' );

			YP.request( endpoint( 'customer/' + id ) )
				.then( function ( customer ) {
					renderCustomerDetail( customer, drawer, bodyEl );
				} )
				.catch( function ( error ) {
					bodyEl.innerHTML = '<p class="yp-form__error">Couldn’t load this customer: ' + YP.escapeHtml( error.message ) + '</p>';
				} );
		}

		function renderCustomerDetail( customer, drawer, bodyEl ) {
			var titleEl = drawer.querySelector( '[data-yp-drawer-title]' );
			if ( titleEl ) {
				titleEl.textContent = customer.name || customer.email;
			}

			var ordersBody = customer.recent_orders.length
				? '<div class="yp-list-rows">' + customer.recent_orders.map( function ( order ) {
					return (
						'<div class="yp-list-row">' +
							'<div class="yp-list-row__text">' +
								'<button type="button" class="yp-row-action" style="padding:0;font-weight:700;" data-yp-open-order="' + order.id + '">#' + YP.escapeHtml( order.number ) + '</button>' +
								'<span class="s">' + formatDate( order.date ) + ' &middot; ' + formatMoney( order.total ) + '</span>' +
							'</div>' +
							'<div class="yp-list-row__meta"><span class="yp-pill yp-pill--neutral">' + YP.escapeHtml( order.status_label ) + '</span></div>' +
						'</div>'
					);
				} ).join( '' ) + '</div>'
				: '<p class="yp-field__hint">No orders yet.</p>';

			var addressLines = function ( a ) {
				return [ [ a.first_name, a.last_name ].join( ' ' ).trim(), a.company, a.address_1, a.address_2, [ a.city, a.state, a.postcode ].filter( Boolean ).join( ' ' ), a.country ].filter( Boolean ).map( YP.escapeHtml ).join( '<br>' ) || '—';
			};

			bodyEl.innerHTML =
				'<div class="yp-split__field"><span class="k">Name</span><span class="v">' + YP.escapeHtml( [ customer.first_name, customer.last_name ].join( ' ' ).trim() || customer.name || '—' ) + '</span></div>' +
				'<div class="yp-split__field"><span class="k">Email</span><span class="v"><a href="mailto:' + YP.escapeAttr( customer.email ) + '">' + YP.escapeHtml( customer.email ) + '</a></span></div>' +
				'<div class="yp-split__field"><span class="k">Customer since</span><span class="v">' + formatDate( customer.registered ) + '</span></div>' +
				'<div class="yp-split__field"><span class="k">Orders / Lifetime spend</span><span class="v">' + customer.order_count + ' / ' + formatMoney( customer.total_spent ) + '</span></div>' +
				'<div class="yp-split__field"><span class="k">Phone</span><span class="v">' + ( customer.billing.phone ? '<a href="tel:' + YP.escapeAttr( customer.billing.phone ) + '">' + YP.escapeHtml( customer.billing.phone ) + '</a>' : '—' ) + '</span></div>' +
				'<div class="yp-split__field"><span class="k">Billing address</span><span class="v">' + addressLines( customer.billing ) + '</span></div>' +
				'<div class="yp-split__field"><span class="k">Shipping address</span><span class="v">' + addressLines( customer.shipping ) + '</span></div>' +
				'<div class="ypn-form__acts">' +
					'<button type="button" class="ypn-btn" data-yp-edit-customer>Edit details</button>' +
					'<button type="button" class="ypn-btn" data-yp-reset-password>Send password reset email</button>' +
				'</div>' +
				'<div data-yp-customer-status></div>' +
				designsPanelHtml( customer ) +
				'<div class="yp-panel">' +
					'<div class="yp-panel__head"><h2>Recent Orders</h2></div>' +
					ordersBody +
				'</div>' +
				'<div class="yp-panel">' +
					'<div class="yp-panel__head"><h2>Notes</h2></div>' +
					'<p class="yp-panel__hint">Visible here and on every one of this customer’s orders — a handy place to jot anything worth remembering next time they order.</p>' +
					'<div data-yp-notes-list>' + notesListHtml( customer.notes ) + '</div>' +
					'<textarea class="yp-customer-note-input" data-yp-note-input placeholder="Add a note&hellip;" rows="2"></textarea>' +
					'<button type="button" class="wp-block-button__link is-style-accent" data-yp-add-note>Add Note</button>' +
					'<div data-yp-note-error></div>' +
				'</div>' +
				'<div class="yp-panel">' +
					'<div class="yp-panel__head"><h2>How to read their orders</h2></div>' +
					'<p class="yp-panel__hint">Followed whenever the order reader takes an order from them: Telegram chats and screenshots, Email Orders and Create Order’s paste box. Say what their headings mean, the sizes and materials they leave out, and which design goes with which brand. They never see this.</p>' +
					'<textarea class="yp-customer-note-input" data-yp-order-rules rows="6" maxlength="4000" aria-label="How to read their orders" placeholder="e.g. “Peptide Labels” are always 3mL. Material is Prism unless they say otherwise."></textarea>' +
					'<button type="button" class="wp-block-button__link is-style-accent" data-yp-save-rules>Save</button>' +
					'<div data-yp-rules-status role="status"></div>' +
				'</div>';

			bodyEl.querySelectorAll( '[data-yp-open-order]' ).forEach( function ( button ) {
				button.addEventListener( 'click', function () {
					YP.openOrder( parseInt( button.getAttribute( 'data-yp-open-order' ), 10 ) );
				} );
			} );

			bindNoteActions( customer, bodyEl );
			bindDesignActions( customer, drawer, bodyEl );
			bindOrderRules( customer, bodyEl );

			var statusEl = bodyEl.querySelector( '[data-yp-customer-status]' );

			bodyEl.querySelector( '[data-yp-reset-password]' ).addEventListener( 'click', function ( event ) {
				var button = event.currentTarget;
				YP.confirmModal( {
					title: 'Email a password reset link?',
					message: customer.email + ' gets a link to choose a new password. Their current password keeps working until they do.',
					confirmLabel: 'Send link',
					onConfirm: function () {
						button.disabled = true;
						YP.request( endpoint( 'customer/' + customer.id + '/password-reset' ), { method: 'POST' } ).then( function () {
							statusEl.innerHTML = '<p class="yp-field__hint">Password reset link sent to ' + YP.escapeHtml( customer.email ) + '.</p>';
						} ).catch( function ( error ) {
							statusEl.innerHTML = '<p class="yp-form__error">' + YP.escapeHtml( error.message ) + '</p>';
						} ).then( function () { button.disabled = false; } );
					}
				} );
			} );

			bodyEl.querySelector( '[data-yp-edit-customer]' ).addEventListener( 'click', function () {
				editCustomer( customer, drawer, bodyEl );
			} );
		}

		/* Name, account email and the saved billing/shipping addresses
		   checkout fills in for them. Past orders keep the address they
		   were placed with (edit those on the order page). */
		function editCustomer( customer, drawer, bodyEl ) {
			bodyEl.innerHTML =
				'<div class="ypn-form">' +
					'<label class="ypn-form__field"><span>First name</span><input type="text" data-yp-c="first_name" value="' + YP.escapeAttr( customer.first_name || '' ) + '"></label>' +
					'<label class="ypn-form__field"><span>Last name</span><input type="text" data-yp-c="last_name" value="' + YP.escapeAttr( customer.last_name || '' ) + '"></label>' +
					'<label class="ypn-form__field is-wide"><span>Account email (what they sign in with)</span><input type="email" data-yp-c="email" value="' + YP.escapeAttr( customer.email || '' ) + '"></label>' +
				'</div>' +
				'<h4 class="ypn-form__h">Billing</h4>' + YP.addressFieldsHtml( 'billing', customer.billing ) +
				'<h4 class="ypn-form__h">Shipping</h4>' + YP.addressFieldsHtml( 'shipping', customer.shipping ) +
				'<div data-yp-edit-error></div>' +
				'<div class="ypn-form__acts"><button type="button" class="ypn-btn ypn-btn--primary" data-yp-save-customer>Save</button><button type="button" class="ypn-btn" data-yp-cancel-edit>Cancel</button></div>' +
				'<p class="ypn-muted">Past orders keep the address they were placed with. Change those on the order page.</p>';

			bodyEl.querySelector( '[data-yp-cancel-edit]' ).addEventListener( 'click', function () {
				renderCustomerDetail( customer, drawer, bodyEl );
			} );
			bodyEl.querySelector( '[data-yp-save-customer]' ).addEventListener( 'click', function ( event ) {
				var button = event.currentTarget;
				var payload = { billing: YP.readAddressFields( bodyEl, 'billing' ), shipping: YP.readAddressFields( bodyEl, 'shipping' ) };
				bodyEl.querySelectorAll( '[data-yp-c]' ).forEach( function ( input ) {
					payload[ input.getAttribute( 'data-yp-c' ) ] = input.value.trim();
				} );
				button.disabled = true;
				button.textContent = 'Saving…';
				YP.request( endpoint( 'customer/' + customer.id ), {
					method: 'PUT',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify( payload )
				} ).then( function ( saved ) {
					renderCustomerDetail( saved, drawer, bodyEl );
					load();
				} ).catch( function ( error ) {
					button.disabled = false;
					button.textContent = 'Save';
					bodyEl.querySelector( '[data-yp-edit-error]' ).innerHTML = '<p class="yp-form__error">' + YP.escapeHtml( error.message ) + '</p>';
				} );
			} );
		}

		/**
		 * Custom designs: private templates that belong to this customer
		 * (YeffoPrint_Customer_Template). Direct request (2026-12-08):
		 * attach a customer's own design so they can reorder it easily.
		 */
		function designsPanelHtml( customer ) {
			var designs = customer.designs || [];
			var who = YP.escapeHtml( customer.first_name || customer.name || 'this customer' );
			return '<div class="yp-panel yp-customer-designs">' +
				'<div class="yp-panel__head"><h2>Custom designs</h2><span>' +
					( designs.some( function ( d ) { return 'publish' === d.status; } ) ? '<button type="button" class="ypn-btn" data-yp-email-designs>Email customer</button> ' : '' ) +
					'<button type="button" class="ypn-btn" data-yp-add-design>+ Add a design</button></span></div>' +
				'<p class="yp-panel__hint">Their own label designs as SVG templates. Only ' + who + ' sees these (My Account › My Designs) and can order them; the Production view makes the print PDFs. A new published design emails them automatically as soon as it’s saved (right after its picture is made).</p>' +
				'<div data-yp-design-email-status></div>' +
				( designs.length
					? '<div class="yp-customer-designs__grid">' + designs.map( function ( d ) {
						return '<div class="yp-customer-designs__card">' +
							'<div class="yp-customer-designs__art">' + ( d.preview || '<span class="yp-field__hint">No SVG yet</span>' ) + '</div>' +
							'<strong>' + YP.escapeHtml( d.title ) + '</strong>' +
							( 'publish' !== d.status ? ' <span class="yp-pill yp-pill--neutral">Draft</span>' : '' ) +
							( 'publish' === d.status && d.emailed ? ' <span class="yp-pill yp-pill--neutral" title="They got the “design is ready” email">Emailed</span>' : '' ) +
							( d.shared_from ? '<div class="yp-field__hint">Shared by ' + YP.escapeHtml( d.shared_from.name || d.shared_from.email ) + '</div>' : '' ) +
							( ! d.shared_from && d.shared_with && d.shared_with.length ? '<div class="yp-field__hint">Also shared with ' + d.shared_with.map( function ( p ) { return YP.escapeHtml( p.name || p.email ); } ).join( ', ' ) + '</div>' : '' ) +
							'<div class="yp-customer-designs__acts">' +
								( d.short_url && 'publish' === d.status ? '<button type="button" class="yp-row-action" data-yp-copy-design="' + YP.escapeAttr( d.short_url ) + '" title="' + YP.escapeAttr( d.short_url ) + '">Copy link</button>' : '' ) +
								'<button type="button" class="yp-row-action" data-yp-edit-design="' + d.id + '">Edit</button>' +
							'</div>' +
						'</div>';
					} ).join( '' ) + '</div>'
					: '<p class="yp-field__hint">No custom designs yet.</p>' ) +
			'</div>';
		}

		function bindDesignActions( customer, drawer, bodyEl ) {
			var reload = function () { loadCustomerDetail( customer.id, drawer ); };
			var owner = { id: customer.id, name: [ customer.first_name, customer.last_name ].join( ' ' ).trim() || customer.name, email: customer.email };
			var emailButton = bodyEl.querySelector( '[data-yp-email-designs]' );
			if ( emailButton ) {
				emailButton.addEventListener( 'click', function () {
					var statusEl = bodyEl.querySelector( '[data-yp-design-email-status]' );
					YP.confirmModal( {
						title: 'Email them about their designs?',
						message: customer.email + ' gets the “your design is ready” email with a link to order. If every design was already announced, it lists all of them again.',
						confirmLabel: 'Send email',
						onConfirm: function () {
							emailButton.disabled = true;
							YP.request( endpoint( 'customer/' + customer.id + '/design-email' ), { method: 'POST' } ).then( function ( res ) {
								statusEl.innerHTML = '<p class="yp-field__hint">Sent to ' + YP.escapeHtml( customer.email ) + ' (' + res.count + ' design' + ( 1 === res.count ? '' : 's' ) + ').</p>';
							} ).catch( function ( error ) {
								statusEl.innerHTML = '<p class="yp-form__error">' + YP.escapeHtml( error.message ) + '</p>';
							} ).then( function () { emailButton.disabled = false; } );
						}
					} );
				} );
			}
			var addButton = bodyEl.querySelector( '[data-yp-add-design]' );
			if ( addButton ) {
				addButton.addEventListener( 'click', function () {
					if ( ! YP.openTemplateForm ) {
						return;
					}
					YP.openTemplateForm( 0, { customer: owner, onSaved: reload } );
				} );
			}
			bodyEl.querySelectorAll( '[data-yp-edit-design]' ).forEach( function ( button ) {
				button.addEventListener( 'click', function () {
					YP.openTemplateForm( parseInt( button.getAttribute( 'data-yp-edit-design' ), 10 ), { onSaved: reload } ).catch( function ( error ) {
						window.alert( 'Couldn’t open that design: ' + error.message );
					} );
				} );
			} );
			bodyEl.querySelectorAll( '[data-yp-copy-design]' ).forEach( function ( button ) {
				button.addEventListener( 'click', function () {
					var text = button.getAttribute( 'data-yp-copy-design' );
					( navigator.clipboard ? navigator.clipboard.writeText( text ) : Promise.reject() ).then( function () {
						button.textContent = 'Copied';
					} ).catch( function () {
						window.prompt( 'Copy this link:', text );
					} );
				} );
			} );
		}

		function bindOrderRules( customer, bodyEl ) {
			var input    = bodyEl.querySelector( '[data-yp-order-rules]' );
			var button   = bodyEl.querySelector( '[data-yp-save-rules]' );
			var statusEl = bodyEl.querySelector( '[data-yp-rules-status]' );
			input.value = customer.order_rules || '';
			input.addEventListener( 'input', function () { statusEl.innerHTML = ''; } );
			button.addEventListener( 'click', function () {
				button.disabled = true;
				YP.request( endpoint( 'customer/' + customer.id ), {
					method: 'PUT',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify( { order_rules: input.value } )
				} ).then( function ( saved ) {
					customer.order_rules = saved.order_rules || '';
					statusEl.innerHTML = '<p class="yp-field__hint">Saved. It applies from their next order.</p>';
				} ).catch( function ( error ) {
					statusEl.innerHTML = '<p class="yp-form__error">' + YP.escapeHtml( error.message ) + '</p>';
				} ).then( function () { button.disabled = false; } );
			} );
		}

		function bindNoteActions( customer, bodyEl ) {
			var addButton = bodyEl.querySelector( '[data-yp-add-note]' );
			var input     = bodyEl.querySelector( '[data-yp-note-input]' );
			var errorEl   = bodyEl.querySelector( '[data-yp-note-error]' );
			var listEl    = bodyEl.querySelector( '[data-yp-notes-list]' );

			addButton.addEventListener( 'click', function () {
				var note = input.value.trim();
				if ( ! note ) {
					return;
				}
				addButton.disabled = true;
				errorEl.innerHTML = '';

				YP.request( endpoint( 'customer-notes' ), {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify( { email: customer.email, note: note } )
				} )
					.then( function ( notes ) {
						addButton.disabled = false;
						input.value = '';
						customer.notes = notes;
						listEl.innerHTML = notesListHtml( notes );
						bindDeleteButtons( listEl, bodyEl );
					} )
					.catch( function ( error ) {
						addButton.disabled = false;
						errorEl.innerHTML = '<p class="yp-form__error">' + YP.escapeHtml( error.message ) + '</p>';
					} );
			} );

			bindDeleteButtons( listEl, bodyEl );
		}

		function bindDeleteButtons( listEl, bodyEl ) {
			listEl.querySelectorAll( '[data-yp-delete-note]' ).forEach( function ( button ) {
				button.addEventListener( 'click', function () {
					var noteId = button.getAttribute( 'data-yp-delete-note' );
					YP.confirmModal( {
						title: 'Delete this note?',
						message: 'This can’t be undone.',
						confirmLabel: 'Delete Note',
						danger: true,
						onConfirm: function () {
							YP.request( endpoint( 'customer-notes/' + noteId ), { method: 'DELETE' } )
								.then( function () {
									button.closest( '.yp-customer-note' ).remove();
									if ( ! listEl.querySelector( '.yp-customer-note' ) ) {
										listEl.innerHTML = '<p class="yp-field__hint">No notes yet.</p>';
									}
								} )
								.catch( function ( error ) {
									window.alert( 'Couldn’t delete this note: ' + error.message );
								} );
						}
					} );
				} );
			} );
		}

		searchEl.addEventListener( 'input', function () {
			window.clearTimeout( searchTimer );
			searchTimer = window.setTimeout( function () {
				page = 1;
				load();
			}, 350 );
		} );

		load();
	};
} )();
