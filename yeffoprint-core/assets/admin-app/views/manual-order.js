/**
 * Manual order creation (docs/ARCHITECTURE.md) — staff key in a real
 * order for a customer directly from the admin app, direct request:
 * "am I able to make a custom order manually that also is with a proof
 * to be approved by the customer?", broadened to "manually create any
 * orders, not just custom orders."
 *
 * Phase A shipped Custom Design orders. Phase B added Custom Stickers —
 * no fee item, and its own artwork upload per sticker; "+ Add another
 * sticker" puts several on one order (direct report: "I can only add
 * one custom sticker to an order"). Phase C (this revision) adds Template Label orders —
 * a real, existing yp_template, picked the same way the Customer field
 * picks an existing customer (search-as-you-type, WP core's own
 * `/wp/v2/yp_template?search=` route — same route views/templates.js
 * already uses), then its own Size/Material + a variant batch table with
 * one column per the Template's own field_schema (fetched from the
 * public `GET /templates/{id}/configurator` endpoint, the exact same
 * data the customer-facing configurator itself loads).
 *
 * Reuses the exact same public endpoints each customer-facing form uses
 * for its own picker options (`GET /custom-orders/options`,
 * `GET /custom-stickers/options`, `GET /templates/{id}/configurator`)
 * and file uploads (`POST /custom-orders/uploads`, shared by both
 * upload-taking flows — see class-custom-sticker-controller.php's own
 * docblock for why). Custom Design's live price preview reuses its
 * public `POST /custom-orders/pricing-preview` endpoint; Custom Stickers
 * and Template Label both have no such public endpoint (a real cart
 * prices them live, which this admin screen doesn't have), so each gets
 * its own small preview wrapper (`POST /admin/manual-orders/sticker-
 * pricing-preview`, `POST /admin/manual-orders/template-pricing-preview`).
 * Order creation itself (`POST /admin/manual-orders`) is new for all three.
 *
 * Mixed orders (this revision) — direct request: "customers order
 * custom design items mixed with template items... I need the
 * ability... to order them at the same time." The three "Item types"
 * buttons above toggle independently now instead of switching between
 * mutually-exclusive tabs, so any combination's own fields panel (and
 * own price preview) can be visible and filled in at once; submit()
 * sends whichever are active as their own nested key in the request
 * body instead of one order_type picking a single shape.
 *
 * Web Design Package (this revision) — direct request: "Can we build
 * the add new order for web design customers to my yeffodesign
 * dashboard" — a fourth, much simpler item type: pick a package
 * (fetched from `/wp/v2/yp_web_design_pkg`, same REST route
 * views/web-design-packages.js itself edits), no proof approval, no
 * shipping address/method — see class-manual-order-creator.php's own
 * docblock for why a package purchase skips both. When it's the only
 * active type, the Shipping & billing panel is left out of render()
 * entirely rather than asking for a delivery address nothing will
 * ever ship to.
 *
 * Add to an existing order (#/manual-order/{id}) — direct request: "edit
 * an order I made from my dashboard before it's been paid? Like if a
 * customer wants to add something." Opened from the order window's Add
 * items button. Same item pickers and pricing, but the Customer and
 * Shipping panels are left out (the order already has both) and submit
 * posts to /admin/manual-orders/{id}/items instead of creating an order.
 *
 * Layout (0.9.54, Jeff 2026-12-17 "very clunky"): the Item types
 * buttons are gone. Items are added with "+" chips under the Items card,
 * a summary column holds shipping, the switches, the total and Create,
 * and a paste box fills the form from a customer's message. See render().
 */

( function () {
	'use strict';

	var YP = window.YPAdminApp;
	if ( ! YP ) {
		return;
	}

	function coreEndpoint( path ) {
		return yeffoprintAdminApp.restUrl + path;
	}

	// "Fill all" link under each field in the first label row — direct
	// request: "if I create 10 items for an order, and they're all
	// holographic, I should be able to put that in the top one then auto
	// fill the rest." records.css only shows it on the first row, and only
	// once there's more than one row; wireFillAll() does the copying.
	var FILL_ALL_HTML = '<button type="button" class="yp-fill-all" data-yp-fill-all>&darr; Fill all</button>';

	function batchRowHtml( row, options ) {
		row = row || { size_id: '', material_id: '', quantity: 100, compound_strength: '', brand_name: '' };
		return (
			'<tr>' +
				'<td data-label="Size"><select data-row-size aria-label="Size">' +
					'<option value="">Choose a size…</option>' +
					options.sizes.map( function ( size ) {
						return '<option value="' + size.id + '"' + ( String( row.size_id ) === String( size.id ) ? ' selected' : '' ) + '>' + YP.escapeHtml( size.name ) + '</option>';
					} ).join( '' ) +
				'</select>' + FILL_ALL_HTML + '</td>' +
				'<td data-label="Material"><select data-row-material aria-label="Material">' +
					'<option value="">Choose a material…</option>' +
					options.materials.map( function ( material ) {
						return '<option value="' + material.id + '"' + ( String( row.material_id ) === String( material.id ) ? ' selected' : '' ) + ( material.in_stock ? '' : ' disabled' ) + '>' + YP.escapeHtml( material.name ) + ( material.in_stock ? '' : ' (out of stock)' ) + '</option>';
					} ).join( '' ) +
				'</select>' + FILL_ALL_HTML + '</td>' +
				'<td data-label="Quantity" class="yp-tier-table__qty yp-stack-half"><input type="number" min="1" step="1" inputmode="numeric" data-row-quantity aria-label="Quantity" value="' + YP.escapeAttr( row.quantity ) + '" />' + FILL_ALL_HTML + '</td>' +
				'<td data-label="Compound/Strength" class="yp-stack-half"><input type="text" data-row-compound aria-label="Compound/Strength" placeholder="e.g. 10mg/mL" value="' + YP.escapeAttr( row.compound_strength ) + '" />' + FILL_ALL_HTML + '</td>' +
				// Blank uses the order's Brand name above; only a label for a different brand needs one typed.
				'<td data-label="Brand"><input type="text" data-row-brand aria-label="Brand" placeholder="Same as Brand name" value="' + YP.escapeAttr( row.brand_name || '' ) + '" />' + FILL_ALL_HTML + '</td>' +
				'<td class="yp-stack-remove"><button type="button" class="yp-row-action" data-yp-remove-row aria-label="Remove label">&times;</button></td>' +
			'</tr>'
		);
	}

	// Copies the first row's value in the clicked column into every other
	// row. One delegated listener per <tbody> (render() builds a fresh one
	// each time), so rows added later are covered too.
	function wireFillAll( tbody, onChange ) {
		if ( ! tbody || tbody._fillAllWired ) {
			return;
		}
		tbody._fillAllWired = true;
		tbody.addEventListener( 'click', function ( event ) {
			var button = event.target.closest( '[data-yp-fill-all]' );
			if ( ! button || ! tbody.contains( button ) ) {
				return;
			}
			var cell   = button.closest( 'td' );
			var column = Array.prototype.indexOf.call( cell.parentNode.children, cell );
			var source = cell.querySelector( 'input, select, textarea' );
			if ( ! source ) {
				return;
			}
			Array.prototype.forEach.call( tbody.querySelectorAll( 'tr' ), function ( row ) {
				var target = row.children[ column ] && row.children[ column ].querySelector( 'input, select, textarea' );
				if ( target && target !== source ) {
					target.value = source.value;
				}
			} );
			window.YPColorPicker.sync( tbody );
			var label = button.innerHTML;
			button.classList.add( 'is-done' );
			button.textContent = '\u2713 Filled';
			setTimeout( function () {
				button.classList.remove( 'is-done' );
				button.innerHTML = label;
			}, 1400 );
			onChange();
		} );
	}

	// A new row starts as a copy of the last one's picks (size, material,
	// quantity), so a run of identical labels only needs the text typed.
	function lastBatchRow( tbody ) {
		var rows = readBatchRows( tbody );
		var last = rows[ rows.length - 1 ];
		return last ? { size_id: last.size_id || '', material_id: last.material_id || '', quantity: last.quantity || 100, compound_strength: '', brand_name: last.brand_name || '' } : null;
	}

	function wireRemoveButtons( tbody, onChange ) {
		tbody.querySelectorAll( '[data-yp-remove-row]' ).forEach( function ( button ) {
			if ( button._wired ) {
				return;
			}
			button._wired = true;
			button.addEventListener( 'click', function () {
				// Always leave at least one row — an empty batch has
				// nothing for the price preview/submit to work with.
				if ( tbody.querySelectorAll( 'tr' ).length > 1 ) {
					button.closest( 'tr' ).remove();
					onChange();
				}
			} );
		} );
	}

	function readBatchRows( tbody ) {
		return Array.prototype.map.call( tbody.querySelectorAll( 'tr' ), function ( row ) {
			return {
				size_id: parseInt( row.querySelector( '[data-row-size]' ).value, 10 ) || 0,
				material_id: parseInt( row.querySelector( '[data-row-material]' ).value, 10 ) || 0,
				quantity: parseInt( row.querySelector( '[data-row-quantity]' ).value, 10 ) || 0,
				compound_strength: row.querySelector( '[data-row-compound]' ).value,
				brand_name: row.querySelector( '[data-row-brand]' ).value
			};
		} );
	}

	// Direct request: "customers order custom design items mixed with
	// template items... I need the ability... to order them at the same
	// time." Every button here used to be a radio — exactly one active,
	// switching state.orderType — now each toggles independently in
	// state.activeTypes, and render() stacks every active type's own
	// fields panel instead of picking just one.
	var ORDER_TYPE_LABELS = {
		custom_design: 'Custom Design',
		sticker: 'Custom Sticker',
		template: 'Template Label',
		web_design: 'Web Design Package'
	};

	YP.views[ 'manual-order' ] = function ( viewEl, subId ) {
		var addToOrderId = parseInt( subId, 10 ) || 0;
		// #/manual-order/email-{id}: filled in from a forwarded order email (views/email-orders.js).
		var emailMatch   = /^email-(\d+)$/.exec( subId || '' );
		var emailOrderId = emailMatch ? parseInt( emailMatch[ 1 ], 10 ) : 0;

		var emptyAddress = function () {
			return { first_name: '', last_name: '', address_1: '', address_2: '', city: '', state: '', postcode: '', country: 'US', phone: '' };
		};

		var state = {
			// Nothing to start with: the "+" chips (or a pasted message) add items.
			activeTypes: { custom_design: false, sticker: false, template: false, web_design: false },
			// Latest price of each item type, from its own preview, for the summary.
			totals: { custom_design: null, sticker: null, template: null },
			options: null, // custom-orders/options — Custom Design's own sizes/materials.
			stickerOptions: null, // custom-stickers/options — Custom Stickers' own sizes/materials/types/shapes.
			webDesignPackages: null, // /wp/v2/yp_web_design_pkg — every published package, priced or not (see webDesignFieldsHtml()).
			addToOrder: null, // GET /admin/order/{id} — only in "add to an existing order" mode (addToOrderId).
			emailOrder: null, // GET /admin/email-orders/{id} — only when filled in from an email (emailOrderId).
			emailChecks: [], // Lines from that email to point out above the form (flags, lines not added).
			emailTemplate: null, // { id, title } to load once the form is drawn.
			stickers: null, // Custom Sticker cards — see newSticker(); filled in once the options load.
			// Direct report: switching item types "makes me start all the way
			// over" — render() rebuilds every panel. saveDraft() copies what's
			// typed here first and render() puts it back, so turning a type
			// on/off (even off and on again) keeps every other panel as is.
			draft: { fields: {}, batch: null, templateVariants: null },
			selectedCustomer: null, // { id, display_name, email }
			newCustomerMode: false,
			// The picked customer's own private designs (YeffoPrint_Customer_Template),
			// shown as one-tap picks above the Template Label search. null until loaded.
			customerDesigns: null,
			customerDesignsFor: 0,
			selectedTemplate: null, // { id, title } — picked from search, before its configurator data has loaded.
			templateData: null, // GET /templates/{id}/configurator response — { field_schema, sizes, materials } — null until selectedTemplate's data has loaded.
			// Finished Template batches set aside with "+ Add another batch"
			// (Jeff 2026-12-17: one design in 10mL and 10mL Shorty on one
			// order). Each is { template_id, template_title, size_id,
			// size_name, material_id, material_name, variants, instructions };
			// the editor below them is the batch being filled in now.
			templateBatches: [],
			// Shared by every order type (like the Customer picker above), so
			// this lives in its own top-level state slice rather than reset
			// by render()'s order-type switch the way batch/sticker/template
			// fields are — a customer's address doesn't change based on what
			// they're ordering. Every field write goes straight into this
			// object (see bindShippingPanel()) so it survives render()
			// rebuilding the panel's HTML from scratch on every order-type click.
			shipping: {
				address: emptyAddress(),
				customerProvidesAddress: false,
				billingDiffers: false,
				billingAddress: emptyAddress(),
				verifying: false,
				verifyResult: null, // { is_valid, messages } from the last /verify-address call.
				editing: false, // The address fields are open (the summary shows one line otherwise).
				selectedOptionIndex: '' // Index into yeffoprintAdminApp.shippo.manualOrderShippingOptions, as a string (matches a <select>'s own value type) — '' means the customer picks on their payment page, 'none' means no shipping charge.
			}
		};

		viewEl.innerHTML = '<p class="yp-app__intro">Loading&hellip;</p>';

		Promise.all( [
			YP.request( coreEndpoint( 'custom-orders/options' ) ),
			YP.request( coreEndpoint( 'custom-stickers/options' ) ),
			YP.request( yeffoprintAdminApp.wpApiUrl + 'yp_web_design_pkg?context=edit&status=publish&per_page=100&orderby=menu_order&order=asc' ),
			addToOrderId ? YP.request( coreEndpoint( 'admin/order/' + addToOrderId ) ) : Promise.resolve( null ),
			emailOrderId ? YP.request( coreEndpoint( 'admin/email-orders/' + emailOrderId ) ) : Promise.resolve( null )
		] )
			.then( function ( results ) {
				state.options = results[ 0 ];
				state.stickerOptions = results[ 1 ];
				state.stickers = [ newSticker() ];
				state.webDesignPackages = results[ 2 ];
				state.addToOrder = results[ 3 ];
				if ( state.addToOrder && ! state.addToOrder.editable && ! state.addToOrder.can_add_items ) {
					viewEl.innerHTML = '<p class="yp-form__error">Order #' + YP.escapeHtml( String( state.addToOrder.number ) ) + ' has already shipped or closed, so items can’t be added to it.</p>';
					return;
				}
				if ( results[ 4 ] ) {
					applyEmailOrder( results[ 4 ] );
				}
				render();
				loadCustomerDesigns();
				if ( state.emailTemplate ) {
					pickTemplate( state.emailTemplate.id, state.emailTemplate.title );
				}
				if ( state.emailOrder && state.selectedCustomer && ! state.emailHasAddress ) {
					prefillAddressFromCustomer( state.selectedCustomer.id );
				}
			} )
			.catch( function ( error ) {
				viewEl.innerHTML = '<p class="yp-form__error">Couldn’t load this screen: ' + YP.escapeHtml( error.message ) + '</p>';
			} );

		/* ---------- Layout (Jeff 2026-12-17: "very clunky, not user friendly") ----------
		 * Mockup A + C's paste box (mockups/create-order/): one page, the
		 * customer and items on the left (each item type is a card, added
		 * with the "+" chips under them), and a summary on the right with
		 * the ship-to address, shipping, the proof / design fee / email
		 * switches, the running total and Create. Every field keeps its id,
		 * so saveDraft(), the price previews and submit() read it as before. */

		var ITEM_TITLES = {
			custom_design: 'Custom design',
			sticker: 'Stickers',
			template: 'Template labels',
			web_design: 'Web design package'
		};

		function itemOpen( type ) {
			return '<div class="yp-mo-item" data-yp-item="' + type + '">' +
				'<div class="yp-mo-item__head"><h3>' + ITEM_TITLES[ type ] + '</h3>' +
				'<span class="yp-mo-item__price" data-yp-item-price="' + type + '"></span>' +
				'<button type="button" class="yp-row-action" data-yp-remove-type="' + type + '" aria-label="Remove ' + ITEM_TITLES[ type ] + '">&times;</button></div>';
		}

		function addChipsHtml() {
			var designs = state.customerDesigns && state.customerDesigns.length ? state.customerDesigns.length : 0;
			return '<div class="yp-mo-add"><span class="yp-mo-add__label">Add</span>' +
				( designs ? '<button type="button" class="yp-mo-chip" data-yp-add-type="template">+ Their design' + ( designs > 1 ? 's' : '' ) + '</button>' : '' ) +
				'<button type="button" class="yp-mo-chip" data-yp-add-type="template">+ Template label</button>' +
				'<button type="button" class="yp-mo-chip" data-yp-add-type="custom_design">+ Custom design</button>' +
				'<button type="button" class="yp-mo-chip" data-yp-add-type="sticker">+ Sticker</button>' +
				'<button type="button" class="yp-mo-chip" data-yp-add-type="web_design">+ Web design</button>' +
			'</div>';
		}

		function anyItemActive() {
			return Object.keys( state.activeTypes ).some( function ( type ) { return state.activeTypes[ type ]; } );
		}

		function pastePanelHtml() {
			if ( state.emailOrder && 'paste' !== state.emailOrder.source ) {
				return ''; // Already filled in from Email Orders.
			}
			return (
				'<div class="yp-panel yp-mo-paste">' +
					'<div class="yp-mo-paste__intro"><strong>Paste their message</strong>' +
					'<span class="yp-field__hint">An email, Telegram chat or list. Claude fills in the customer, address and labels below.</span></div>' +
					'<textarea id="yp-mo-paste" rows="2" placeholder="e.g. need 75 each BPC 10mg and TB 10mg on our 10mL labels, white gloss, ship to…"></textarea>' +
					'<button type="button" class="wp-block-button__link is-style-accent" data-yp-paste-fill>Fill in</button>' +
					'<div class="yp-mo-paste__status" data-yp-paste-status></div>' +
				'</div>'
			);
		}

		function render() {
			// A Web Design Package is a virtual, one-time service — nothing
			// ships, so the ship-to part of the summary only shows with a
			// physical item on the order.
			var hasPhysicalItem = state.activeTypes.custom_design || state.activeTypes.sticker || state.activeTypes.template;
			var adding          = state.addToOrder;

			viewEl.innerHTML =
				'<div class="yp-mo yp-mo--v2">' +
				( adding
					? '<p class="yp-app__intro">Adding items to <strong>Order #' + YP.escapeHtml( String( adding.number ) ) + '</strong>' + ( adding.customer_name ? ' for ' + YP.escapeHtml( adding.customer_name ) : '' ) +
						( adding.editable
							? ' (currently $' + adding.total.toFixed( 2 ) + '). Its payment link stays the same and charges the new total.'
							: '. It’s already paid, so these items go on a linked add-on order with its own payment link and no shipping charge. Both orders ship together in one box.' ) +
						' <a href="#/manual-order">Start a new order instead</a></p>'
					: '' ) +
				emailOrderPanelHtml() +
				'<div class="yp-mo__grid">' +
					'<div class="yp-mo__main">' +
						( adding ? '' :
							'<div class="yp-panel yp-mo-customer">' +
								'<div class="yp-panel__head"><h2>Customer</h2></div>' +
								'<div data-yp-customer-picker></div>' +
							'</div>' ) +
						pastePanelHtml() +
						'<div class="yp-panel yp-mo-items">' +
							'<div class="yp-panel__head"><h2>Items</h2></div>' +
							( anyItemActive() ? '' : '<p class="yp-field__hint yp-mo-items__empty">Nothing on this order yet. Add an item, or paste the customer’s message above.</p>' ) +
							( state.activeTypes.template ? templateFieldsHtml() : '' ) +
							( state.activeTypes.custom_design ? customDesignFieldsHtml() : '' ) +
							( state.activeTypes.sticker ? stickerFieldsHtml() : '' ) +
							( state.activeTypes.web_design ? webDesignFieldsHtml() : '' ) +
							'<div data-yp-add-chips>' + addChipsHtml() + '</div>' +
						'</div>' +
					'</div>' +
					'<aside class="yp-mo__side">' +
						'<div class="yp-panel yp-mo-summary">' +
							'<div class="yp-panel__head"><h2>Order summary</h2></div>' +
							'<div data-yp-summary-lines></div>' +
							( hasPhysicalItem && ! adding ? shippingPanelHtml() : '' ) +
							'<div class="yp-mo-summary__total"><span data-yp-summary-total-label>Total</span><strong data-yp-summary-total>$0.00</strong></div>' +
							'<p class="yp-field__hint" data-yp-summary-note></p>' +
							'<div class="yp-mo-switches">' +
								'<div class="yp-field yp-field--checkbox yp-mo-switch">' +
									'<input type="checkbox" id="yp-mo-requires-proof" checked />' +
									'<label for="yp-mo-requires-proof">Send a proof first<small>They approve each item before it prints.</small></label>' +
								'</div>' +
								( state.activeTypes.custom_design ?
									'<div class="yp-field yp-field--checkbox yp-mo-switch">' +
										'<input type="checkbox" id="yp-mo-waive-fee" />' +
										'<label for="yp-mo-waive-fee">Waive the ' + ( state.options && state.options.design_fee ? '$' + YP.escapeHtml( String( state.options.design_fee ).replace( /^\$/, '' ) ) + ' ' : '' ) + 'design fee<small>For a VIP or a reorder. They still pay for the labels.</small></label>' +
									'</div>'
									: '' ) +
								'<div class="yp-field yp-field--checkbox yp-mo-switch">' +
									'<input type="checkbox" id="yp-mo-send-invoice"' + ( adding ? '' : ' checked' ) + ' />' +
									'<label for="yp-mo-send-invoice">' + ( adding ? ( adding.editable ? 'Email the updated order + pay link' : 'Email the add-on order + pay link' ) : 'Email order + pay link' ) + '<small>Turn off if they’re paying another way.</small></label>' +
								'</div>' +
							'</div>' +
							'<div data-yp-submit-status></div>' +
							// Wrapped so phones can keep it pinned to the bottom of the screen (records.css .yp-mo__submit).
							'<div class="yp-mo__submit"><button type="button" class="wp-block-button__link is-style-accent" data-yp-submit>' + submitLabel() + '</button></div>' +
						'</div>' +
					'</aside>' +
				'</div>' +
				'</div>';

			if ( ! adding ) {
				renderCustomerPicker();
			}
			// Both are no-ops (via their own null-guards) when
			// hasPhysicalItem left the shipping part out of the markup
			// above. state.shipping itself survives every rebuild.
			bindShippingPanel();
			renderVerifyResult();
			bindLayout();

			if ( state.activeTypes.custom_design ) {
				var batchBody = viewEl.querySelector( '[data-yp-batch]' );
				wireRemoveButtons( batchBody, refreshPricePreview );
				wireFillAll( batchBody, refreshPricePreview );

				viewEl.querySelector( '[data-yp-add-row]' ).addEventListener( 'click', function () {
					batchBody.insertAdjacentHTML( 'beforeend', batchRowHtml( lastBatchRow( batchBody ), state.options ) );
					wireRemoveButtons( batchBody, refreshPricePreview );
					bindBatchChangeListeners();
					refreshPricePreview();
				} );

				bindBatchChangeListeners();
				refreshPricePreview();

				var waiveFeeToggle = viewEl.querySelector( '#yp-mo-waive-fee' );
				if ( waiveFeeToggle && ! waiveFeeToggle._wired ) {
					waiveFeeToggle._wired = true;
					waiveFeeToggle.addEventListener( 'change', refreshPricePreview );
				}
				var requiresProofToggle = viewEl.querySelector( '#yp-mo-requires-proof' );
				if ( requiresProofToggle && ! requiresProofToggle._wired ) {
					requiresProofToggle._wired = true;
					requiresProofToggle.addEventListener( 'change', refreshPricePreview );
				}
			}

			if ( state.activeTypes.sticker ) {
				bindStickerPanel();
			}

			if ( state.activeTypes.template ) {
				renderTemplatePanel();
				if ( state.templateData ) {
					bindTemplateVariantListeners();
					refreshTemplatePricePreview();
				}
			}

			restoreDraftFields();
			syncTemplateChips();
			renderSummary();

			viewEl.querySelector( '[data-yp-submit]' ).addEventListener( 'click', submit );
		}

		/** The "+" chips, each card's remove button, the paste box and the web design package. */
		function bindLayout() {
			viewEl.querySelectorAll( '[data-yp-add-type]' ).forEach( function ( button ) {
				button.addEventListener( 'click', function () {
					addItem( button.getAttribute( 'data-yp-add-type' ) );
				} );
			} );
			viewEl.querySelectorAll( '[data-yp-remove-type]' ).forEach( function ( button ) {
				button.addEventListener( 'click', function () {
					saveDraft();
					state.activeTypes[ button.getAttribute( 'data-yp-remove-type' ) ] = false;
					render();
				} );
			} );
			var pasteButton = viewEl.querySelector( '[data-yp-paste-fill]' );
			if ( pasteButton ) {
				pasteButton.addEventListener( 'click', fillFromPaste );
			}
			var hidePaste = viewEl.querySelector( '[data-yp-paste-done]' );
			if ( hidePaste ) {
				hidePaste.addEventListener( 'click', function () {
					saveDraft();
					state.emailOrder = null;
					state.emailChecks = [];
					render();
				} );
			}
			var packageSelect = viewEl.querySelector( '#yp-mo-web-design-package' );
			if ( packageSelect ) {
				packageSelect.addEventListener( 'change', renderSummary );
			}
		}

		/**
		 * "+" chip: turns the item type on, or when it's already on adds
		 * another of it (a new template batch, another sticker), then
		 * scrolls to it.
		 */
		function addItem( type ) {
			if ( ! state.activeTypes[ type ] ) {
				saveDraft();
				state.activeTypes[ type ] = true;
				render();
			} else if ( 'sticker' === type ) {
				var addSticker = viewEl.querySelector( '[data-yp-add-sticker]' );
				if ( addSticker ) {
					addSticker.click();
					return;
				}
			} else if ( 'template' === type ) {
				startNewTemplateBatch();
			}
			var section = viewEl.querySelector( '[data-yp-item="' + type + '"]' );
			if ( section && section.scrollIntoView ) {
				section.scrollIntoView( { behavior: 'smooth', block: 'start' } );
			}
		}

		/** Keeps a finished batch in the editor and opens the design picker for the next one. */
		function startNewTemplateBatch() {
			if ( ! state.selectedTemplate ) {
				return; // The picker is already showing.
			}
			var current = readEditorBatch();
			if ( ! current && ! editorIsUnusedNextBatch() ) {
				return; // Half-filled: finish it first.
			}
			if ( current ) {
				state.templateBatches.push( current );
			}
			state.selectedTemplate = null;
			state.templateData = null;
			state.draft.templateVariants = null;
			delete state.draft.fields[ 'yp-mo-template-size' ];
			delete state.draft.fields[ 'yp-mo-template-material' ];
			renderTemplatePanel();
			refreshTemplatePricePreview();
		}

		/** A design picked from the customer card's "Start from" chips. */
		function startFromDesign( design ) {
			if ( ! state.activeTypes.template ) {
				saveDraft();
				state.activeTypes.template = true;
				render();
			} else {
				startNewTemplateBatch();
				if ( state.selectedTemplate ) {
					return; // The editor has a half-filled batch.
				}
			}
			pickTemplate( design.id, design.title );
			var section = viewEl.querySelector( '[data-yp-item="template"]' );
			if ( section && section.scrollIntoView ) {
				section.scrollIntoView( { behavior: 'smooth', block: 'start' } );
			}
		}

		/* ---------- Summary: lines, total ---------- */

		var money = function ( amount ) { return '$' + amount.toFixed( 2 ); };

		function stickerQuantity() {
			return ( state.stickers || [] ).reduce( function ( sum, sticker ) { return sum + ( parseInt( sticker.quantity, 10 ) || 0 ); }, 0 );
		}

		function webDesignPrice() {
			var select = viewEl.querySelector( '#yp-mo-web-design-package' );
			var id     = select ? parseInt( select.value, 10 ) || 0 : 0;
			var pkg    = ( state.webDesignPackages || [] ).filter( function ( p ) { return p.id === id; } )[ 0 ];
			return pkg ? { title: pkg.title.raw || pkg.title.rendered, price: parseFloat( pkg.meta._yp_checkout_price ) || 0 } : null;
		}

		function renderSummary() {
			var linesEl = viewEl.querySelector( '[data-yp-summary-lines]' );
			if ( ! linesEl ) {
				return;
			}
			var lines   = [];
			var missing = false;
			var add     = function ( type, label, total ) {
				lines.push( '<div class="yp-mo-summary__line"><span>' + label + '</span><span>' + ( null === total || undefined === total ? '&mdash;' : money( total ) ) + '</span></div>' );
				var priceEl = viewEl.querySelector( '[data-yp-item-price="' + type + '"]' );
				if ( priceEl ) {
					priceEl.textContent = null === total || undefined === total ? '' : money( total );
				}
				if ( null === total || undefined === total ) {
					missing = true;
				}
			};
			var plural = function ( n, one, many ) { return n + ' ' + ( 1 === n ? one : many ); };

			if ( state.activeTypes.template ) {
				add( 'template', 'Template labels · ' + plural( templateLabelQuantity(), 'label', 'labels' ), state.totals.template );
			}
			if ( state.activeTypes.custom_design ) {
				add( 'custom_design', 'Custom design · ' + plural( customLabelQuantity(), 'label', 'labels' ), state.totals.custom_design );
			}
			if ( state.activeTypes.sticker ) {
				add( 'sticker', plural( stickerQuantity(), 'sticker', 'stickers' ), state.totals.sticker );
			}
			if ( state.activeTypes.web_design ) {
				var pkg = webDesignPrice();
				add( 'web_design', pkg ? YP.escapeHtml( pkg.title ) : 'Web design package', pkg ? pkg.price : null );
			}

			var labels = ( state.activeTypes.template ? templateLabelQuantity() : 0 ) + ( state.activeTypes.custom_design ? customLabelQuantity() : 0 );
			if ( state.activeTypes.template && state.activeTypes.custom_design && labels ) {
				lines.push( '<p class="yp-field__hint">' + labels + ' labels share one bulk tier.</p>' );
			}

			linesEl.innerHTML = lines.length ? lines.join( '' ) : '<p class="yp-field__hint">Items you add show up here with their prices.</p>';

			var total = 0;
			[ 'template', 'custom_design', 'sticker' ].forEach( function ( type ) {
				if ( state.activeTypes[ type ] && state.totals[ type ] ) {
					total += state.totals[ type ];
				}
			} );
			if ( state.activeTypes.web_design && webDesignPrice() ) {
				total += webDesignPrice().price;
			}

			var hasPhysicalItem = state.activeTypes.custom_design || state.activeTypes.sticker || state.activeTypes.template;
			// The free shipping choice comes and goes with the total.
			var methodSelect = viewEl.querySelector( '#yp-mo-shipping-method' );
			if ( methodSelect && document.activeElement !== methodSelect ) {
				methodSelect.innerHTML = shippingMethodOptionsHtml();
			}
			var shipping        = hasPhysicalItem && ! state.addToOrder ? selectedShippingPayload() : null;
			var freeOffer       = hasPhysicalItem ? freeShippingOption() : null;
			var note            = '';
			if ( shipping && 'free' === state.shipping.selectedOptionIndex ) {
				note = 'Free shipping (over ' + money( yeffoprintAdminApp.shippo.freeShipping.min ) + ').';
			} else if ( shipping ) {
				total += shipping.amount;
				note = 'Includes ' + YP.escapeHtml( shipping.service ) + ' shipping (' + money( shipping.amount ) + ').' + ( freeOffer ? ' This order qualifies for free shipping.' : '' );
			} else if ( hasPhysicalItem && ! state.addToOrder && '' === state.shipping.selectedOptionIndex ) {
				note = freeOffer ? 'Free shipping is one of their choices when they pay (over ' + money( yeffoprintAdminApp.shippo.freeShipping.min ) + ').' : 'Plus shipping, which they pick when they pay.';
			}
			if ( missing && lines.length ) {
				note = ( note ? note + ' ' : '' ) + 'Lines with a dash aren’t priced yet.';
			}

			viewEl.querySelector( '[data-yp-summary-total]' ).textContent = money( total );
			viewEl.querySelector( '[data-yp-summary-total-label]' ).textContent = missing && lines.length ? 'Total so far' : 'Total';
			viewEl.querySelector( '[data-yp-summary-note]' ).innerHTML = note;
		}

		/* ---------- Paste box ---------- */

		function fillFromPaste() {
			var textarea = viewEl.querySelector( '#yp-mo-paste' );
			var statusEl = viewEl.querySelector( '[data-yp-paste-status]' );
			var button   = viewEl.querySelector( '[data-yp-paste-fill]' );
			var text     = textarea ? textarea.value.trim() : '';
			if ( ! text ) {
				statusEl.innerHTML = '<p class="yp-form__error">Paste the customer’s message first.</p>';
				return;
			}
			button.disabled = true;
			button.textContent = 'Reading…';
			statusEl.innerHTML = '<p class="yp-field__hint">Claude is reading it. This takes about 20 seconds.</p>';

			YP.request( coreEndpoint( 'admin/manual-orders/read-text' ), {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify( { text: text, customer_id: designCustomerId() } )
			} )
				.then( function ( record ) {
					saveDraft();
					delete state.draft.fields[ 'yp-mo-paste' ];
					// A finished batch in the editor stays as a batch.
					var current = readEditorBatch();
					if ( current ) {
						state.templateBatches.push( current );
					}
					state.emailChecks = [];
					var hadTemplate = state.selectedTemplate;
					applyEmailOrder( record );
					var newTemplate = state.selectedTemplate !== hadTemplate ? state.emailTemplate : null;
					if ( newTemplate ) {
						state.templateData = null;
					}
					render();
					loadCustomerDesigns();
					if ( newTemplate ) {
						pickTemplate( newTemplate.id, newTemplate.title );
					}
					state.emailTemplate = null;
					if ( state.selectedCustomer && ! state.emailHasAddress && ! state.shipping.address.address_1 ) {
						prefillAddressFromCustomer( state.selectedCustomer.id );
					}
				} )
				.catch( function ( error ) {
					button.disabled = false;
					button.textContent = 'Fill in';
					statusEl.innerHTML = '<p class="yp-form__error">' + YP.escapeHtml( error.message ) + '</p>';
				} );
		}

		// Every plain field with an id (brand name, notes, checkboxes, the
		// web design package, the template's size/material, new-customer
		// name/email...) plus the two row tables. Merged into the draft
		// rather than replacing it, so a panel that's switched off keeps
		// its values for when it's switched back on. Stickers and the
		// shipping panel already live in state; search boxes are skipped.
		function saveDraft() {
			viewEl.querySelectorAll( 'input[id], select[id], textarea[id]' ).forEach( function ( field ) {
				if ( 'file' === field.type || /^yp-mo-sticker-|-search$|^yp-mo-(billing-differs|customer-provides-address|shipping-method|payment-link)$/.test( field.id ) || field.hasAttribute( 'data-yp-address-field' ) ) {
					return;
				}
				state.draft.fields[ field.id ] = 'checkbox' === field.type ? { checked: field.checked } : { value: field.value };
			} );

			var batchBody = viewEl.querySelector( '[data-yp-batch]' );
			if ( batchBody ) {
				state.draft.batch = Array.prototype.map.call( batchBody.querySelectorAll( 'tr' ), function ( row ) {
					return {
						size_id: row.querySelector( '[data-row-size]' ).value,
						material_id: row.querySelector( '[data-row-material]' ).value,
						quantity: row.querySelector( '[data-row-quantity]' ).value,
						compound_strength: row.querySelector( '[data-row-compound]' ).value,
						brand_name: row.querySelector( '[data-row-brand]' ).value
					};
				} );
			}

			var variantsBody = viewEl.querySelector( '[data-yp-template-variants]' );
			if ( variantsBody && state.templateData ) {
				state.draft.templateVariants = readTemplateVariants( variantsBody, state.templateData.field_schema ).map( function ( variant ) {
					variant.quantity = variant.quantity || '';
					return variant;
				} );
			}
		}

		function restoreDraftFields() {
			Object.keys( state.draft.fields ).forEach( function ( id ) {
				var field = document.getElementById( id );
				if ( ! field || ! viewEl.contains( field ) ) {
					return;
				}
				var saved = state.draft.fields[ id ];
				if ( 'checked' in saved ) {
					field.checked = saved.checked;
				} else if ( 'SELECT' !== field.tagName || field.querySelector( 'option[value="' + CSS.escape( saved.value ) + '"]' ) ) {
					field.value = saved.value;
				}
			} );
		}

		/* ---------- Filled in from an emailed order ----------
		 * Direct request: forward a customer's order email and have the
		 * site make the order from its list. Claude's reading of the email
		 * (includes/email-orders/class-email-order-reader.php) goes into the
		 * same draft state the item-type toggles already keep, so render()
		 * draws it like anything typed by hand. Create Order handles one
		 * design per order, so lines for a second design are listed above
		 * the form to add afterwards with Add items. */

		function applyEmailOrder( record ) {
			state.emailOrder = record;
			var result = record.result;
			if ( ! result ) {
				return;
			}

			var checks = state.emailChecks;
			if ( result.notes_for_owner ) {
				checks.push( result.notes_for_owner );
			}

			// Direct request: a returning customer's last custom design is the default.
			var previous      = result.previous_design;
			var previousLabel = previous ? 'order ' + ( previous.order_number || 'from ' + previous.date ) : '';
			if ( result.reorder ) {
				state.draft.fields[ 'yp-mo-waive-fee' ] = { checked: true };
				state.draft.fields[ 'yp-mo-instructions' ] = { value: 'Reorder: reuse the design from ' + previousLabel + ' (custom order #' + previous.custom_order_id + ').' };
				checks.push( 'Reorder of their custom design from ' + previousLabel + ', so the design fee is waived. Untick it if this needs new design work.' );
			} else if ( previous ) {
				checks.push( 'Returning customer: anything the email left out was filled from their last custom design (' + previousLabel + ').' );
			}

			var custom    = result.items.filter( function ( item ) { return 'custom_design' === item.kind; } );
			var templated = result.items.filter( function ( item ) { return 'template' === item.kind; } );

			// Template lines grouped by design + size + material: one batch
			// each. The editor gets the group still missing a size or
			// material (or the first one); the rest become saved batches.
			var groups = [];
			templated.forEach( function ( item ) {
				var key   = item.template_id + '|' + item.size_id + '|' + item.material_id;
				var group = groups.filter( function ( g ) { return g.key === key; } )[ 0 ];
				if ( ! group ) {
					group = { key: key, first: item, items: [] };
					groups.push( group );
				}
				group.items.push( item );
			} );
			var incomplete  = groups.filter( function ( g ) { return ! g.first.size_id || ! g.first.material_id; } );
			var editorGroup = incomplete[ 0 ] || groups[ 0 ];

			result.items.forEach( function ( item ) {
				var label = 'template' === item.kind
					? item.template_title + ( Object.keys( item.fields ).length ? ' (' + Object.keys( item.fields ).map( function ( key ) { return item.fields[ key ]; } ).join( ', ' ) + ')' : '' )
					: item.compound_strength || item.source_text;
				var group = 'template' === item.kind ? groups.filter( function ( g ) { return g.items.indexOf( item ) !== -1; } )[ 0 ] : null;
				if ( 'unclear' === item.kind ) {
					checks.push( 'Not added: “' + item.source_text + '”' + ( item.note ? '. ' + item.note : '' ) );
				} else if ( group && group !== editorGroup && incomplete.indexOf( group ) !== -1 ) {
					checks.push( 'Not added (no size or material, so add it as another batch): ' + label + ', ' + ( item.quantity || '?' ) + ' labels' );
				} else if ( item.flags.length || item.note || ( item.from_previous || [] ).length ) {
					checks.push( label + ': ' + item.flags.concat( item.note ? [ item.note ] : [], ( item.from_previous || [] ).length ? [ 'used their last order’s ' + item.from_previous.join( ', ' ) ] : [] ).join( '. ' ) );
				}
			} );

			// Adds to what's already on the form (a paste can come after typing).
			if ( custom.length ) {
				state.activeTypes.custom_design = true;
			}
			if ( groups.length ) {
				state.activeTypes.template = true;
			}

			if ( custom.length ) {
				if ( result.brand_name || ! state.draft.fields[ 'yp-mo-brand' ] ) {
					state.draft.fields[ 'yp-mo-brand' ] = { value: result.brand_name || '' };
				}
				var typed = ( state.draft.batch || [] ).filter( function ( row ) { return row && String( row.compound_strength || '' ).trim(); } );
				state.draft.batch = typed.concat( custom.map( function ( item ) {
					return {
						size_id: item.size_id || '',
						material_id: item.material_id || '',
						quantity: item.quantity || '',
						compound_strength: item.compound_strength,
						brand_name: item.brand_name && item.brand_name !== result.brand_name ? item.brand_name : ''
					};
				} ) );
			}

			groups.forEach( function ( group ) {
				if ( group === editorGroup || incomplete.indexOf( group ) !== -1 ) {
					return;
				}
				state.templateBatches.push( {
					template_id: group.first.template_id,
					template_title: group.first.template_title,
					size_id: group.first.size_id,
					size_name: group.first.size_name || '',
					material_id: group.first.material_id,
					material_name: group.first.material_name || '',
					variants: group.items.map( function ( item ) { return { quantity: item.quantity || 0, values: item.fields }; } ),
					instructions: ''
				} );
			} );

			if ( editorGroup ) {
				var first = editorGroup.first;
				state.emailTemplate = { id: first.template_id, title: first.template_title };
				state.selectedTemplate = state.emailTemplate;
				state.draft.templateVariants = editorGroup.items.map( function ( item ) {
					return { quantity: item.quantity || '', values: item.fields };
				} );
				delete state.draft.fields[ 'yp-mo-template-size' ];
				delete state.draft.fields[ 'yp-mo-template-material' ];
				if ( first.size_id ) {
					state.draft.fields[ 'yp-mo-template-size' ] = { value: String( first.size_id ) };
				}
				if ( first.material_id ) {
					state.draft.fields[ 'yp-mo-template-material' ] = { value: String( first.material_id ) };
				}
			}

			var customer = result.customer || {};
			// A customer already picked on the form stays picked.
			var hasCustomer = state.selectedCustomer || state.addToOrder;
			if ( hasCustomer ) {
				// Nothing to do.
			} else if ( record.customer_user ) {
				state.selectedCustomer = record.customer_user;
			} else if ( customer.name || customer.email ) {
				state.newCustomerMode = true;
				state.draft.fields[ 'yp-mo-new-name' ] = { value: customer.name || '' };
				state.draft.fields[ 'yp-mo-new-email' ] = { value: customer.email || '' };
			}
			if ( ! hasCustomer && ! customer.email && ! record.customer_user ) {
				checks.push( 'No customer email found. Add one so the payment link can be sent.' );
			}

			var address = result.shipping_address || {};
			state.emailHasAddress = !! address.address_1;
			if ( state.emailHasAddress ) {
				var nameParts = ( customer.name || '' ).split( ' ' );
				var filled    = emptyAddress();
				Object.keys( filled ).forEach( function ( key ) {
					if ( address[ key ] ) {
						filled[ key ] = address[ key ];
					}
				} );
				filled.first_name = filled.first_name || nameParts[ 0 ] || '';
				filled.last_name  = filled.last_name || nameParts.slice( 1 ).join( ' ' );
				filled.phone      = customer.phone || '';
				filled.country    = filled.country || 'US';
				state.shipping.address = filled;
			}
		}

		function emailOrderPanelHtml() {
			var record = state.emailOrder;
			if ( ! record ) {
				return '';
			}
			if ( ! record.result ) {
				return '<div class="yp-panel"><p class="yp-form__error">This email hasn’t been read yet, so nothing was filled in. <a href="#/email-orders">Back to Email Orders</a></p></div>';
			}
			return (
				'<div class="yp-panel yp-mo-filled">' +
					( 'paste' === record.source
						? '<div class="yp-panel__head"><h2>Filled in from your pasted message</h2><button type="button" class="yp-row-action" data-yp-paste-done>Hide</button></div>' +
							'<p class="yp-panel__hint">Check every line against the message before you create the order.</p>'
						: 'telegram' === record.source
						? '<div class="yp-panel__head"><h2>Filled in from a Telegram chat</h2></div>' +
							'<p class="yp-panel__hint">' + YP.escapeHtml( record.subject ) + '. Check every field against the chat. Creating the order sends its pay link to the customer in that chat. <a href="#/email-orders">Back to Email Orders</a></p>'
						: '<div class="yp-panel__head"><h2>Filled in from an email</h2></div>' +
							'<p class="yp-panel__hint">“' + YP.escapeHtml( record.subject ) + '”, from ' + YP.escapeHtml( record.forwarded_by ) + '. Check every field against the email before you create the order. <a href="#/email-orders">Back to Email Orders</a></p>' ) +
					( 'created' === record.state ? '<p class="yp-form__error">An order was already created from this email' + ( record.order_number ? ' (' + YP.escapeHtml( String( record.order_number ) ) + ')' : '' ) + '. Creating another makes a second order.</p>' : '' ) +
					( state.emailChecks.length
						? '<p class="yp-panel__hint"><strong>To check:</strong></p><ul>' + state.emailChecks.map( function ( line ) { return '<li>' + YP.escapeHtml( line ) + '</li>'; } ).join( '' ) + '</ul>'
						: '' ) +
					'<details><summary class="yp-field__hint">' + ( 'telegram' === record.source ? 'Show the chat' : ( 'paste' === record.source ? 'Show the message' : 'Show the email' ) ) + '</summary><p style="white-space:pre-line">' + YP.escapeHtml( record.text ) + '</p></details>' +
				'</div>'
			);
		}

		/* ---------- Custom Design (Phase A) ---------- */

		function customDesignFieldsHtml() {
			return (
				itemOpen( 'custom_design' ) +
					'<div class="yp-field"><label for="yp-mo-brand">Brand name</label><input type="text" id="yp-mo-brand" /></div>' +
					'<table class="yp-tier-table yp-tier-table--items yp-stack-rows"><thead><tr><th>Size</th><th>Material</th><th>Quantity</th><th>Compound/Strength</th><th>Brand</th><th></th></tr></thead>' +
						'<tbody data-yp-batch>' + ( state.draft.batch || [ null ] ).map( function ( row ) { return batchRowHtml( row, state.options ); } ).join( '' ) + '</tbody>' +
					'</table>' +
					'<button type="button" class="yp-row-action yp-mo-more" data-yp-add-row>+ Another label</button>' +
					'<div class="yp-form__row">' +
						'<div class="yp-field"><label for="yp-mo-style-notes">Style notes</label><textarea id="yp-mo-style-notes" rows="2"></textarea></div>' +
						'<div class="yp-field"><label for="yp-mo-instructions">Instructions</label><textarea id="yp-mo-instructions" rows="2"></textarea></div>' +
					'</div>' +
					'<div data-yp-price-preview="custom_design"><p class="yp-field__hint">Add a label to see pricing.</p></div>' +
				'</div>'
			);
		}

		function bindBatchChangeListeners() {
			viewEl.querySelectorAll( '[data-yp-batch] input, [data-yp-batch] select' ).forEach( function ( field ) {
				if ( field._wired ) {
					return;
				}
				field._wired = true;
				field.addEventListener( 'change', refreshPricePreview );
			} );
		}

		// Custom Design and Template labels share a tier independent of stickers.
		var previewTimer = null;
		function refreshPricePreview() {
			clearTimeout( previewTimer );
			previewTimer = setTimeout( function () {
				doRefreshPricePreview();
				doRefreshTemplatePricePreview();
			}, 300 );
		}

		function customLabelQuantity() {
			var batchBody = state.activeTypes.custom_design ? viewEl.querySelector( '[data-yp-batch]' ) : null;
			if ( ! batchBody ) {
				return 0;
			}
			return readBatchRows( batchBody ).reduce( function ( sum, row ) {
				return sum + ( row.size_id && row.material_id && row.quantity > 0 ? row.quantity : 0 );
			}, 0 );
		}

		function templateLabelQuantity() {
			if ( ! state.activeTypes.template ) {
				return 0;
			}
			return savedTemplateQuantity() + editorTemplateQuantity();
		}

		/** Labels in the Template batch being filled in now (not the saved ones). */
		function editorTemplateQuantity() {
			var tbody = state.templateData ? viewEl.querySelector( '[data-yp-template-variants]' ) : null;
			if ( ! tbody || editorIsUnusedNextBatch() ) {
				return 0;
			}
			return readTemplateVariants( tbody, state.templateData.field_schema ).reduce( function ( sum, v ) { return sum + v.quantity; }, 0 );
		}

		function savedTemplateQuantity() {
			return state.templateBatches.reduce( function ( sum, batch ) { return sum + batchQuantity( batch ); }, 0 );
		}

		function batchQuantity( batch ) {
			return batch.variants.reduce( function ( sum, v ) { return sum + ( parseInt( v.quantity, 10 ) || 0 ); }, 0 );
		}

		// Adding items to an unpaid order: the server also counts what's
		// already on it toward the tier.
		function previewOrderId() {
			return state.addToOrder ? state.addToOrder.id : 0;
		}

		function doRefreshPricePreview() {
			var previewEl = viewEl.querySelector( '[data-yp-price-preview="custom_design"]' );
			if ( ! previewEl ) {
				return; // Navigated away.
			}

			var batchBody = viewEl.querySelector( '[data-yp-batch]' );
			var batch = readBatchRows( batchBody ).filter( function ( row ) {
				return row.size_id && row.material_id && row.quantity > 0;
			} );

			if ( ! batch.length ) {
				previewEl.innerHTML = '<p class="yp-field__hint">Add a label to see pricing.</p>';
				setTotal( 'custom_design', null );
				return;
			}

			// 'own_design' is the existing mode this same endpoint already
			// uses for a customer-provided design — no design-fee product,
			// so it's the exact shape needed for "staff waived it" too:
			// the preview shouldn't show a fee that's about to be left off
			// the actual order.
			var waiveFeeEl = viewEl.querySelector( '#yp-mo-waive-fee' );
			// The order only adds the fee alongside a proof (class-manual-order-creator.php
			// add_custom_design_rows), so no proof approval means no fee here either.
			var requiresProofEl = viewEl.querySelector( '#yp-mo-requires-proof' );
			var mode = ( waiveFeeEl && waiveFeeEl.checked ) || ( requiresProofEl && ! requiresProofEl.checked ) ? 'own_design' : 'new_design';

			YP.request( coreEndpoint( 'custom-orders/pricing-preview' ), {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify( { mode: mode, batch: batch, manual_order: 1, other_labels: templateLabelQuantity(), order_id: previewOrderId() } )
			} )
				.then( function ( pricing ) {
					previewEl.innerHTML =
						'<p class="yp-field__hint">Labels $' + pricing.labels_subtotal.toFixed( 2 ) + ( pricing.design_fee ? ' + design fee $' + pricing.design_fee.toFixed( 2 ) : ' · no design fee' ) + '</p>';
					setTotal( 'custom_design', pricing.total );
				} )
				.catch( function ( error ) {
					previewEl.innerHTML = '<p class="yp-form__error">' + YP.escapeHtml( error.message ) + '</p>';
					setTotal( 'custom_design', null );
				} );
		}

		/* ---------- Custom Stickers (Phase B) ---------- */

		// Direct report: "I can only add one custom sticker to an order."
		// Each sticker is its own card (own size/type/shape/quantity,
		// instructions and artwork) kept in state.stickers, so a re-render
		// (e.g. toggling another item type) keeps every card as typed.
		function newSticker( copyFrom ) {
			return {
				size_id: copyFrom ? copyFrom.size_id : '',
				material_id: copyFrom ? copyFrom.material_id : '',
				sticker_type: copyFrom ? copyFrom.sticker_type : '',
				shape: copyFrom ? copyFrom.shape : '',
				quantity: copyFrom ? copyFrom.quantity : 100,
				custom_width_in: copyFrom ? copyFrom.custom_width_in : '',
				custom_height_in: copyFrom ? copyFrom.custom_height_in : '',
				instructions: '',
				uploads: [] // [{ name, id, error }] — same shape as the customer-facing form's own uploadedFiles.
			};
		}

		function stickerSizeById( id ) {
			return state.stickerOptions.sizes.filter( function ( size ) {
				return String( size.id ) === String( id );
			} )[ 0 ] || null;
		}

		function stickerFieldsHtml() {
			return (
				itemOpen( 'sticker' ) +
					'<div data-yp-sticker-list></div>' +
					'<button type="button" class="yp-row-action yp-mo-more" data-yp-add-sticker>+ Another sticker</button>' +
					'<div data-yp-price-preview="sticker"><p class="yp-field__hint">Choose a size, material, type, and shape to see pricing.</p></div>' +
				'</div>'
			);
		}

		function stickerOptionsHtml( placeholder, entries, selected ) {
			return '<option value="">' + placeholder + '</option>' + entries.map( function ( entry ) {
				return '<option value="' + YP.escapeAttr( entry.value ) + '"' + ( String( entry.value ) === String( selected ) ? ' selected' : '' ) + ( entry.disabled ? ' disabled' : '' ) + '>' + YP.escapeHtml( entry.label ) + '</option>';
			} ).join( '' );
		}

		function stickerCardHtml( sticker, index ) {
			var o    = state.stickerOptions;
			var id   = function ( name ) { return 'yp-mo-sticker-' + name + '-' + index; };
			var size = stickerSizeById( sticker.size_id );
			var many = state.stickers.length > 1;
			return (
				'<div class="yp-mo-sticker" data-yp-sticker="' + index + '">' +
					( many
						? '<div class="yp-mo-sticker__head"><h3>Sticker ' + ( index + 1 ) + '</h3>' +
							'<button type="button" class="yp-row-action" data-yp-remove-sticker aria-label="Remove sticker ' + ( index + 1 ) + '">Remove</button>' +
							'<span class="yp-mo-sticker__price" data-yp-sticker-price></span></div>'
						: '' ) +
					'<div class="yp-form__row">' +
						'<div class="yp-field"><label for="' + id( 'size' ) + '">Size</label><select id="' + id( 'size' ) + '" data-sk="size_id">' +
							stickerOptionsHtml( 'Choose a size…', o.sizes.map( function ( s ) { return { value: s.id, label: s.name }; } ), sticker.size_id ) +
						'</select></div>' +
						'<div class="yp-field"><label for="' + id( 'material' ) + '">Material</label><select id="' + id( 'material' ) + '" data-sk="material_id">' +
							stickerOptionsHtml( 'Choose a material…', o.materials.map( function ( m ) {
								return { value: m.id, label: m.name + ( m.in_stock ? '' : ' (out of stock)' ), disabled: ! m.in_stock };
							} ), sticker.material_id ) +
						'</select></div>' +
					'</div>' +
					'<div class="yp-form__row" data-yp-sticker-custom-dims' + ( size && size.is_custom ? '' : ' style="display:none;"' ) + '>' +
						'<div class="yp-field"><label for="' + id( 'width' ) + '">Width (in)</label><input type="number" min="0.1" step="0.01" id="' + id( 'width' ) + '" data-sk="custom_width_in" value="' + YP.escapeAttr( sticker.custom_width_in ) + '" /></div>' +
						'<div class="yp-field"><label for="' + id( 'height' ) + '">Height (in)</label><input type="number" min="0.1" step="0.01" id="' + id( 'height' ) + '" data-sk="custom_height_in" value="' + YP.escapeAttr( sticker.custom_height_in ) + '" /></div>' +
					'</div>' +
					'<div class="yp-form__row--three">' +
						'<div class="yp-field"><label for="' + id( 'type' ) + '">Type</label><select id="' + id( 'type' ) + '" data-sk="sticker_type">' +
							stickerOptionsHtml( 'Choose a type…', Object.keys( o.sticker_types ).map( function ( key ) { return { value: key, label: o.sticker_types[ key ] }; } ), sticker.sticker_type ) +
						'</select></div>' +
						'<div class="yp-field"><label for="' + id( 'shape' ) + '">Shape</label><select id="' + id( 'shape' ) + '" data-sk="shape">' +
							stickerOptionsHtml( 'Choose a shape…', Object.keys( o.shapes ).map( function ( key ) { return { value: key, label: o.shapes[ key ] }; } ), sticker.shape ) +
						'</select></div>' +
						'<div class="yp-field"><label for="' + id( 'quantity' ) + '">Quantity</label><input type="number" min="1" step="1" inputmode="numeric" id="' + id( 'quantity' ) + '" data-sk="quantity" value="' + YP.escapeAttr( sticker.quantity ) + '" /></div>' +
					'</div>' +
					'<div class="yp-field"><label for="' + id( 'instructions' ) + '">Instructions</label><textarea id="' + id( 'instructions' ) + '" data-sk="instructions" rows="2">' + YP.escapeHtml( sticker.instructions ) + '</textarea></div>' +
					'<div class="yp-field">' +
						'<label for="' + id( 'files' ) + '">Artwork (optional — can be sent separately and attached later)</label>' +
						'<input type="file" id="' + id( 'files' ) + '" multiple data-yp-sticker-files />' +
						'<ul data-yp-sticker-file-list></ul>' +
					'</div>' +
				'</div>'
			);
		}

		function renderStickerCards() {
			var listEl = viewEl.querySelector( '[data-yp-sticker-list]' );
			if ( ! listEl ) {
				return;
			}
			listEl.innerHTML = state.stickers.map( stickerCardHtml ).join( '' );

			Array.prototype.forEach.call( listEl.querySelectorAll( '[data-yp-sticker]' ), function ( card ) {
				var index   = parseInt( card.getAttribute( 'data-yp-sticker' ), 10 );
				var sticker = state.stickers[ index ];

				card.querySelectorAll( '[data-sk]' ).forEach( function ( field ) {
					var key = field.getAttribute( 'data-sk' );
					field.addEventListener( 'input', function () {
						sticker[ key ] = field.value;
					} );
					field.addEventListener( 'change', function () {
						sticker[ key ] = field.value;
						if ( 'size_id' === key ) {
							var size = stickerSizeById( field.value );
							card.querySelector( '[data-yp-sticker-custom-dims]' ).style.display = ( size && size.is_custom ) ? '' : 'none';
						}
						if ( 'instructions' !== key ) {
							refreshStickerPricePreview();
						}
					} );
				} );

				var removeButton = card.querySelector( '[data-yp-remove-sticker]' );
				if ( removeButton ) {
					removeButton.addEventListener( 'click', function () {
						state.stickers.splice( index, 1 );
						renderStickerCards();
						refreshStickerPricePreview();
					} );
				}

				wireStickerUploads( card, sticker );
				renderStickerFileList( card, sticker );
			} );
		}

		function bindStickerPanel() {
			var addButton = viewEl.querySelector( '[data-yp-add-sticker]' );
			addButton.addEventListener( 'click', function () {
				// Starts as a copy of the last sticker's picks, same as
				// "Add another label" — only the artwork usually differs.
				state.stickers.push( newSticker( state.stickers[ state.stickers.length - 1 ] ) );
				renderStickerCards();
				refreshStickerPricePreview();
				var cards = viewEl.querySelectorAll( '[data-yp-sticker]' );
				if ( cards.length && cards[ cards.length - 1 ].scrollIntoView ) {
					cards[ cards.length - 1 ].scrollIntoView( { behavior: 'smooth', block: 'start' } );
				}
			} );
			renderStickerCards();
			refreshStickerPricePreview();
		}

		var stickerPreviewTimer = null;
		function refreshStickerPricePreview() {
			clearTimeout( stickerPreviewTimer );
			stickerPreviewTimer = setTimeout( doRefreshStickerPricePreview, 300 );
		}

		function stickerPayload( sticker ) {
			return {
				size_id: parseInt( sticker.size_id, 10 ) || 0,
				material_id: parseInt( sticker.material_id, 10 ) || 0,
				sticker_type: sticker.sticker_type || '',
				shape: sticker.shape || '',
				quantity: parseInt( sticker.quantity, 10 ) || 0,
				custom_width_in: parseFloat( sticker.custom_width_in ) || 0,
				custom_height_in: parseFloat( sticker.custom_height_in ) || 0
			};
		}

		function stickerIsComplete( fields ) {
			var size   = stickerSizeById( fields.size_id );
			var dimsOk = ! size || ! size.is_custom || ( fields.custom_width_in > 0 && fields.custom_height_in > 0 );
			return fields.size_id && fields.material_id && fields.sticker_type && fields.shape && fields.quantity >= 1 && dimsOk;
		}

		function doRefreshStickerPricePreview() {
			var previewEl = viewEl.querySelector( '[data-yp-price-preview="sticker"]' );
			if ( ! previewEl ) {
				return; // Navigated away.
			}

			var priceEls = viewEl.querySelectorAll( '[data-yp-sticker-price]' );
			priceEls.forEach( function ( el ) { el.textContent = ''; } );

			var stickers = state.stickers.map( stickerPayload );
			var ready    = stickers.filter( stickerIsComplete );
			if ( ! ready.length ) {
				previewEl.innerHTML = '<p class="yp-field__hint">Choose a size, material, type, and shape to see pricing.</p>';
				setTotal( 'sticker', null );
				return;
			}

			// Only finished stickers are priced (and count toward the
			// bulk tier), so a half-filled new card doesn't error out.
			YP.request( coreEndpoint( 'admin/manual-orders/sticker-pricing-preview' ), {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify( { stickers: ready, order_id: previewOrderId() } )
			} )
				.then( function ( pricing ) {
					var errors = [];
					var next   = 0;
					stickers.forEach( function ( fields, index ) {
						if ( ! stickerIsComplete( fields ) ) {
							return;
						}
						var item = pricing.items[ next++ ] || {};
						if ( item.error ) {
							errors.push( ( stickers.length > 1 ? 'Sticker ' + ( index + 1 ) + ': ' : '' ) + item.error );
						} else if ( priceEls[ index ] ) {
							priceEls[ index ].textContent = '$' + item.total.toFixed( 2 );
						}
					} );
					var waiting = stickers.length - ready.length;
					previewEl.innerHTML =
						errors.map( function ( message ) { return '<p class="yp-form__error">' + YP.escapeHtml( message ) + '</p>'; } ).join( '' ) +
						( stickers.length > 1 ? '<p class="yp-field__hint">Stickers total $' + pricing.total.toFixed( 2 ) + '</p>' : '' ) +
						( waiting ? '<p class="yp-field__hint">' + waiting + ' sticker' + ( waiting > 1 ? 's' : '' ) + ' not priced yet. Choose a size, material, type, and shape.</p>' : '' );
					setTotal( 'sticker', waiting ? null : pricing.total );
				} )
				.catch( function ( error ) {
					previewEl.innerHTML = '<p class="yp-form__error">' + YP.escapeHtml( error.message ) + '</p>';
					setTotal( 'sticker', null );
				} );
		}

		function renderStickerFileList( card, sticker ) {
			var listEl = card.querySelector( '[data-yp-sticker-file-list]' );
			if ( ! listEl ) {
				return;
			}
			listEl.innerHTML = sticker.uploads.map( function ( file, index ) {
				var status = file.error
					? '<span class="yp-form__error">' + YP.escapeHtml( file.error ) + '</span>'
					: ( file.id ? '<span>Uploaded</span>' : '<span>Uploading&hellip;</span>' );
				return '<li>' + YP.escapeHtml( file.name ) + ' — ' + status +
					' <button type="button" class="yp-row-action" data-yp-remove-sticker-file="' + index + '">Remove</button></li>';
			} ).join( '' );

			listEl.querySelectorAll( '[data-yp-remove-sticker-file]' ).forEach( function ( button ) {
				button.addEventListener( 'click', function () {
					sticker.uploads.splice( parseInt( button.getAttribute( 'data-yp-remove-sticker-file' ), 10 ), 1 );
					renderStickerFileList( card, sticker );
				} );
			} );
		}

		// An upload finishing after its card was re-rendered (or moved by
		// removing an earlier sticker) still lands on the right sticker:
		// results go into the sticker object, then whichever card shows
		// that sticker now is redrawn.
		function redrawStickerFiles( sticker ) {
			var index = state.stickers.indexOf( sticker );
			var card  = index === -1 ? null : viewEl.querySelector( '[data-yp-sticker="' + index + '"]' );
			if ( card ) {
				renderStickerFileList( card, sticker );
			}
		}

		function wireStickerUploads( card, sticker ) {
			var filesInput = card.querySelector( '[data-yp-sticker-files]' );
			if ( ! filesInput ) {
				return;
			}

			filesInput.addEventListener( 'change', function () {
				var selected = Array.prototype.slice.call( filesInput.files );
				filesInput.value = '';
				if ( ! selected.length ) {
					return;
				}

				var formData = new FormData();
				selected.forEach( function ( file ) {
					formData.append( 'files[]', file );
				} );

				var placeholders = selected.map( function ( file ) {
					return { name: file.name, id: null, error: null };
				} );
				sticker.uploads = sticker.uploads.concat( placeholders );
				redrawStickerFiles( sticker );

				YP.request( coreEndpoint( 'custom-orders/uploads' ), {
					method: 'POST',
					body: formData
				} )
					.then( function ( data ) {
						( data.files || [] ).forEach( function ( result, i ) {
							var entry = sticker.uploads.indexOf( placeholders[ i ] );
							if ( entry === -1 ) {
								return;
							}
							if ( result.success ) {
								sticker.uploads[ entry ].id = result.id;
							} else {
								sticker.uploads[ entry ].error = result.message;
							}
						} );
						redrawStickerFiles( sticker );
					} )
					.catch( function () {
						placeholders.forEach( function ( placeholder ) {
							var entry = sticker.uploads.indexOf( placeholder );
							if ( entry !== -1 ) {
								sticker.uploads[ entry ].error = 'Upload failed.';
							}
						} );
						redrawStickerFiles( sticker );
					} );
			} );
		}

		/* ---------- Template Label (Phase C) ---------- */

		function templateFieldsHtml() {
			return (
				itemOpen( 'template' ) +
					'<div data-yp-template-batches></div>' +
					'<div data-yp-template-panel></div>' +
					'<div data-yp-price-preview="template"><p class="yp-field__hint">Choose a design to see pricing.</p></div>' +
				'</div>'
			);
		}

		function templateFieldInputHtml( field, value ) {
			value = value || '';
			var attr = ' data-field-id="' + YP.escapeAttr( field.id ) + '"';

			if ( 'color_choice' === field.type || 'color' === field.type ) {
				return window.YPColorPicker.html( {
					attrs: attr,
					label: field.label,
					value: value || ( 'color' === field.type ? '#000000' : '' ),
					options: field.options || [],
					original: 'color_choice' === field.type ? field.default : ''
				} );
			}
			if ( 'qr_code' === field.type ) {
				return '<input type="url" placeholder="https://"' + attr + ' maxlength="' + field.max_chars + '" value="' + YP.escapeAttr( value ) + '" />';
			}
			if ( 'textarea' === field.type ) {
				return '<textarea' + attr + ' maxlength="' + field.max_chars + '">' + YP.escapeHtml( value ) + '</textarea>';
			}
			if ( 'yes_no' === field.type ) {
				var yn = value || field.default || 'no';
				return '<select' + attr + '><option value="no"' + ( 'no' === yn ? ' selected' : '' ) + '>No</option><option value="yes"' + ( 'yes' === yn ? ' selected' : '' ) + '>Yes</option></select>';
			}
			if ( 'choice' === field.type ) {
				return '<select' + attr + '><option value="">None</option>' + ( field.options || [] ).map( function ( option ) {
					return '<option' + ( option === value ? ' selected' : '' ) + ' value="' + YP.escapeAttr( option ) + '">' + YP.escapeHtml( option ) + '</option>';
				} ).join( '' ) + '</select>';
			}
			if ( 'corner_style' === field.type ) {
				var options = yeffoprintAdminApp.fieldSchema.cornerStyleOptions || {};
				return '<select' + attr + '>' + Object.keys( options ).map( function ( key ) {
					return '<option value="' + YP.escapeAttr( key ) + '"' + ( key === value ? ' selected' : '' ) + '>' + YP.escapeHtml( options[ key ] ) + '</option>';
				} ).join( '' ) + '</select>';
			}
			return '<input type="text"' + attr + ' maxlength="' + field.max_chars + '" value="' + YP.escapeAttr( value ) + '" />';
		}

		function templateVariantRowHtml( variant, fieldSchema ) {
			variant = variant || { quantity: 100, values: {} };
			return (
				'<tr>' +
					'<td data-label="Quantity" class="yp-tier-table__qty yp-stack-half"><input type="number" min="1" step="1" inputmode="numeric" data-row-quantity aria-label="Quantity" value="' + YP.escapeAttr( variant.quantity ) + '" />' + FILL_ALL_HTML + '</td>' +
					fieldSchema.map( function ( field ) {
						return '<td data-label="' + YP.escapeAttr( field.label ) + '"' + ( 'textarea' === field.type ? '' : ' class="yp-stack-half"' ) + '>' + templateFieldInputHtml( field, field.own && undefined === variant.values[ field.id ] ? field.default : variant.values[ field.id ] ) + FILL_ALL_HTML + '</td>';
					} ).join( '' ) +
					'<td class="yp-stack-remove"><button type="button" class="yp-row-action" data-yp-remove-row aria-label="Remove label">&times;</button></td>' +
				'</tr>'
			);
		}

		function readTemplateVariants( tbody, fieldSchema ) {
			return Array.prototype.map.call( tbody.querySelectorAll( 'tr' ), function ( row ) {
				var values = {};
				fieldSchema.forEach( function ( field ) {
					var input = row.querySelector( '[data-field-id="' + field.id + '"]' );
					values[ field.id ] = input ? input.value : '';
				} );
				return {
					quantity: parseInt( row.querySelector( '[data-row-quantity]' ).value, 10 ) || 0,
					values: values
				};
			} );
		}

		/**
		 * A 10mL label's strength is typed per mL, in either strength box;
		 * the whole vial's strength is filled in beside it.
		 */
		function fillVialStrength( input ) {
			var schema = state.templateData.field_schema;
			var pair   = window.YPVialStrength && window.YPVialStrength.fields( schema );
			var id     = input.getAttribute( 'data-field-id' );
			if ( ! pair || ( id !== pair.per.id && id !== pair.total.id ) ) {
				return;
			}
			var row = input.closest( 'tr' );
			var box = function ( field ) { return row.querySelector( '[data-field-id="' + field.id + '"]' ); };
			// A total typed over one already worked out is staff's own number.
			if ( id === pair.total.id && box( pair.per ).value.trim() ) {
				return;
			}
			var values = {};
			schema.forEach( function ( field ) { values[ field.id ] = box( field ) ? box( field ).value : ''; } );
			window.YPVialStrength.apply( schema, values, input.value );
			schema.forEach( function ( field ) {
				if ( box( field ) && box( field ).value !== values[ field.id ] ) {
					box( field ).value = values[ field.id ];
				}
			} );
		}

		function bindTemplateVariantListeners() {
			var tbody = viewEl.querySelector( '[data-yp-template-variants]' );
			if ( tbody ) {
				tbody.querySelectorAll( 'input, select, textarea' ).forEach( function ( field ) {
					if ( field._wired ) {
						return;
					}
					field._wired = true;
					field.addEventListener( 'change', function () { fillVialStrength( field ); } );
					field.addEventListener( 'change', refreshTemplatePricePreview );
				} );
			}

			[ viewEl.querySelector( '#yp-mo-template-size' ), viewEl.querySelector( '#yp-mo-template-material' ) ].forEach( function ( field ) {
				if ( ! field || field._wired ) {
					return;
				}
				field._wired = true;
				field.addEventListener( 'change', refreshTemplatePricePreview );
				field.addEventListener( 'change', syncTemplateChips );
			} );
			wireTemplateChips();
			syncTemplateChips();
		}

		// Size and material chips: each sets its hidden <select>, which
		// stays the one source the rest of this file reads.
		function wireTemplateChips() {
			viewEl.querySelectorAll( '[data-yp-chips-for]' ).forEach( function ( group ) {
				if ( group._wired ) {
					return;
				}
				group._wired = true;
				group.addEventListener( 'click', function ( event ) {
					var chip   = event.target.closest( '.yp-mo-chip' );
					var select = document.getElementById( group.getAttribute( 'data-yp-chips-for' ) );
					if ( ! chip || chip.disabled || ! select ) {
						return;
					}
					select.value = chip.getAttribute( 'data-value' );
					select.dispatchEvent( new Event( 'change' ) );
				} );
			} );
		}

		function syncTemplateChips() {
			viewEl.querySelectorAll( '[data-yp-chips-for]' ).forEach( function ( group ) {
				var select = document.getElementById( group.getAttribute( 'data-yp-chips-for' ) );
				group.querySelectorAll( '.yp-mo-chip' ).forEach( function ( chip ) {
					var on = !! select && chip.getAttribute( 'data-value' ) === select.value;
					chip.classList.toggle( 'is-on', on );
					chip.setAttribute( 'aria-pressed', on ? 'true' : 'false' );
				} );
			} );
		}

		function pickTemplate( id, title ) {
			state.selectedTemplate = { id: id, title: title };
			state.templateData = null;
			renderTemplatePanel();
			refreshTemplatePricePreview();

			YP.request( coreEndpoint( 'templates/' + id + '/configurator' ) )
				.then( function ( data ) {
					// A customer logo is picked on the template page (logo-upload.js), not typed here.
					data.field_schema = ( data.field_schema || [] ).filter( function ( field ) { return 'logo' !== field.type; } );
					state.templateData = data;
					renderTemplatePanel();
					applyTemplateSelects();
					bindTemplateVariantListeners();
					refreshTemplatePricePreview();
				} )
				.catch( function ( error ) {
					var el = viewEl.querySelector( '[data-yp-template-panel]' );
					if ( el ) {
						el.innerHTML = '<p class="yp-form__error">Couldn’t load this design: ' + YP.escapeHtml( error.message ) + '</p>';
					}
				} );
		}

		/** A size/material filled in ahead of time (an email, the next batch, Edit) only has options to match once the design has loaded. */
		function applyTemplateSelects() {
			[ 'yp-mo-template-size', 'yp-mo-template-material' ].forEach( function ( fieldId ) {
				var field = document.getElementById( fieldId );
				var saved = state.draft.fields[ fieldId ];
				if ( field && saved && field.querySelector( 'option[value="' + CSS.escape( saved.value ) + '"]:not([disabled])' ) ) {
					field.value = saved.value;
				}
			} );
			syncTemplateChips();
			var instructions = document.getElementById( 'yp-mo-template-instructions' );
			if ( instructions && state.draft.templateInstructions ) {
				instructions.value = state.draft.templateInstructions;
			}
			delete state.draft.templateInstructions;
		}

		/** The Template batch being filled in now, or null when it has no design, size, material or labels yet. */
		function readEditorBatch() {
			if ( ! state.templateData || ! state.selectedTemplate ) {
				return null;
			}
			var sizeSelect     = viewEl.querySelector( '#yp-mo-template-size' );
			var materialSelect = viewEl.querySelector( '#yp-mo-template-material' );
			var tbody          = viewEl.querySelector( '[data-yp-template-variants]' );
			var sizeId         = sizeSelect ? parseInt( sizeSelect.value, 10 ) || 0 : 0;
			var materialId     = materialSelect ? parseInt( materialSelect.value, 10 ) || 0 : 0;
			var variants       = tbody ? readTemplateVariants( tbody, state.templateData.field_schema ).filter( function ( v ) { return v.quantity > 0 && variantFilledIn( v ); } ) : [];
			if ( ! sizeId || ! materialId || ! variants.length ) {
				return null;
			}
			var nameOf = function ( list, id ) {
				var match = ( list || [] ).filter( function ( item ) { return item.id === id; } )[ 0 ];
				return match ? match.name : '';
			};
			return {
				template_id: state.selectedTemplate.id,
				template_title: state.templateData.title || state.selectedTemplate.title,
				size_id: sizeId,
				size_name: nameOf( state.templateData.sizes, sizeId ),
				material_id: materialId,
				material_name: nameOf( state.templateData.materials, materialId ),
				variants: variants,
				instructions: ( viewEl.querySelector( '#yp-mo-template-instructions' ) || {} ).value || ''
			};
		}

		/** A row with something typed in it, not just its quantity and the fields' defaults. */
		function variantFilledIn( variant ) {
			return state.templateData.field_schema.some( function ( field ) {
				var value = String( variant.values[ field.id ] || '' ).trim();
				return '' !== value && value !== String( field.default || '' );
			} );
		}

		/** After "+ Add another batch", a blank editor is the unused next batch: it isn't priced or sent. */
		function editorIsUnusedNextBatch() {
			if ( ! state.templateBatches.length ) {
				return false;
			}
			var tbody = state.templateData ? viewEl.querySelector( '[data-yp-template-variants]' ) : null;
			return ! tbody || ! readTemplateVariants( tbody, state.templateData.field_schema ).some( variantFilledIn );
		}

		function batchPayload( batch ) {
			return { template_id: batch.template_id, size_id: batch.size_id, material_id: batch.material_id, variants: batch.variants, instructions: batch.instructions };
		}

		function renderTemplateBatches() {
			var el = viewEl.querySelector( '[data-yp-template-batches]' );
			if ( ! el ) {
				return;
			}
			if ( ! state.templateBatches.length ) {
				el.innerHTML = '';
				return;
			}
			el.innerHTML =
				'<ul class="yp-mo-batches">' +
				state.templateBatches.map( function ( batch, index ) {
					var qty   = batchQuantity( batch );
					var texts = batch.variants.map( function ( v ) {
						return Object.keys( v.values || {} ).map( function ( key ) { return v.values[ key ]; } ).filter( function ( value ) {
							return value && ! /^(yes|no|#[0-9a-f]{6})$/i.test( String( value ) );
						} ).slice( 0, 2 ).join( ' ' );
					} ).filter( Boolean );
					return '<li class="yp-mo-line">' +
						'<div class="yp-mo-line__text"><strong>' + YP.escapeHtml( batch.template_title ) + ' · ' + YP.escapeHtml( batch.size_name || 'Size?' ) + ' · ' + YP.escapeHtml( batch.material_name || 'Material?' ) + '</strong>' +
						'<span>' + batch.variants.length + ( 1 === batch.variants.length ? ' label' : ' labels' ) + ' · ' + qty + ' printed' + ( texts.length ? ' · ' + YP.escapeHtml( texts.slice( 0, 4 ).join( ', ' ) ) + ( texts.length > 4 ? '…' : '' ) : '' ) + '</span></div>' +
						'<span class="yp-mo-line__price" data-yp-batch-price="' + index + '"></span>' +
						'<button type="button" class="yp-row-action" data-yp-edit-batch="' + index + '">Edit</button>' +
						'<button type="button" class="yp-row-action" data-yp-remove-batch="' + index + '" aria-label="Remove batch">&times;</button></li>';
				} ).join( '' ) +
				'</ul><p class="yp-field__hint">Next batch below. Leave it blank if you’re done.</p>';

			el.querySelectorAll( '[data-yp-remove-batch]' ).forEach( function ( button ) {
				button.addEventListener( 'click', function () {
					state.templateBatches.splice( parseInt( button.getAttribute( 'data-yp-remove-batch' ), 10 ), 1 );
					renderTemplateBatches();
					refreshTemplatePricePreview();
				} );
			} );
			el.querySelectorAll( '[data-yp-edit-batch]' ).forEach( function ( button ) {
				button.addEventListener( 'click', function () {
					var index = parseInt( button.getAttribute( 'data-yp-edit-batch' ), 10 );
					var batch = state.templateBatches.splice( index, 1 )[ 0 ];
					// Whatever is in the editor now is kept as a batch, not lost.
					var current = readEditorBatch();
					if ( current ) {
						state.templateBatches.splice( index, 0, current );
					}
					state.draft.templateVariants = batch.variants;
					state.draft.templateInstructions = batch.instructions;
					state.draft.fields[ 'yp-mo-template-size' ] = { value: String( batch.size_id ) };
					state.draft.fields[ 'yp-mo-template-material' ] = { value: String( batch.material_id ) };
					if ( state.templateData && state.selectedTemplate && state.selectedTemplate.id === batch.template_id ) {
						renderTemplatePanel();
						applyTemplateSelects();
						refreshTemplatePricePreview();
					} else {
						pickTemplate( batch.template_id, batch.template_title );
					}
				} );
			} );
		}

		function renderTemplatePanel() {
			renderTemplateBatches();
			var el = viewEl.querySelector( '[data-yp-template-panel]' );
			if ( ! el ) {
				return; // Navigated away.
			}

			if ( state.templateData ) {
				renderTemplateDetails( el );
				return;
			}

			if ( state.selectedTemplate ) {
				el.innerHTML = '<p class="yp-field__hint">Loading design details&hellip;</p>';
				return;
			}

			el.innerHTML =
				customerDesignsHtml() +
				'<div class="yp-field"><label for="yp-mo-template-search">' + ( state.customerDesigns && state.customerDesigns.length ? 'Or search all designs' : 'Search by design name' ) + '</label><input type="text" id="yp-mo-template-search" autocomplete="off" /></div>' +
				'<ul data-yp-template-results></ul>';

			el.querySelectorAll( '[data-yp-pick-own-design]' ).forEach( function ( button ) {
				button.addEventListener( 'click', function () {
					var id = parseInt( button.getAttribute( 'data-yp-pick-own-design' ), 10 );
					var design = state.customerDesigns.filter( function ( d ) { return d.id === id; } )[ 0 ];
					if ( design ) {
						pickTemplate( design.id, design.title );
					}
				} );
			} );

			var searchInput = el.querySelector( '#yp-mo-template-search' );
			var resultsEl   = el.querySelector( '[data-yp-template-results]' );
			var searchTimer = null;

			searchInput.addEventListener( 'input', function () {
				clearTimeout( searchTimer );
				var term = searchInput.value.trim();
				if ( ! term ) {
					resultsEl.innerHTML = '';
					return;
				}
				searchTimer = setTimeout( function () {
					YP.request( yeffoprintAdminApp.wpApiUrl + 'yp_template?search=' + encodeURIComponent( term ) + '&status=publish&per_page=20&orderby=title&order=asc&context=edit' )
						.then( function ( results ) { renderTemplateResults( results, resultsEl ); } )
						.catch( function () { resultsEl.innerHTML = ''; } );
				}, 300 );
			} );

			function renderTemplateResults( results, resultsEl ) {
				if ( ! results.length ) {
					resultsEl.innerHTML = '<li class="yp-field__hint">No matches.</li>';
					return;
				}
				var forId = designCustomerId();
				resultsEl.innerHTML = results.map( function ( post ) {
					// A private customer design: say whose it is, and flag it when it isn't this customer's.
					var owner = post.yp_customer;
					var theirs = owner && forId && ( owner.id === forId || ( owner.shared_ids || [] ).indexOf( forId ) !== -1 );
					var tag = owner
						? ' <span class="yp-field__hint">· ' + ( theirs ? 'their design' : 'For ' + YP.escapeHtml( owner.name ) ) + '</span>' +
							( forId && ! theirs ? ' <span class="yp-pill yp-pill--warn">Another customer’s design</span>' : '' )
						: '';
					return '<li><button type="button" class="yp-row-action" data-yp-pick-template="' + post.id + '">' + YP.escapeHtml( post.title.raw || post.title.rendered ) + '</button>' + tag + '</li>';
				} ).join( '' );

				resultsEl.querySelectorAll( '[data-yp-pick-template]' ).forEach( function ( button, index ) {
					button.addEventListener( 'click', function () {
						pickTemplate( results[ index ].id, results[ index ].title.raw || results[ index ].title.rendered );
					} );
				} );
			}
		}

		function renderTemplateDetails( el ) {
			var data = state.templateData;

			el.innerHTML =
				'<p class="yp-mo-picked"><span class="yp-chip">' + YP.escapeHtml( data.title ) + '</span> ' +
				'<button type="button" class="yp-row-action" data-yp-change-template>Change design</button></p>' +
				'<div class="yp-mo-pick"><span class="yp-mo-pick__label">Size</span><div class="yp-mo-chips" data-yp-chips-for="yp-mo-template-size">' +
					data.sizes.map( function ( size ) {
						return '<button type="button" class="yp-mo-chip" data-value="' + size.id + '">' + YP.escapeHtml( size.name ) + '</button>';
					} ).join( '' ) + '</div></div>' +
				'<div class="yp-mo-pick"><span class="yp-mo-pick__label">Material</span><div class="yp-mo-chips" data-yp-chips-for="yp-mo-template-material">' +
					data.materials.map( function ( material ) {
						return '<button type="button" class="yp-mo-chip"' + ( material.in_stock ? '' : ' disabled title="Out of stock"' ) + ' data-value="' + material.id + '">' + YP.escapeHtml( material.name ) + '</button>';
					} ).join( '' ) + '</div></div>' +
				'<div class="yp-form__row" style="display:none;">' +
					'<div class="yp-field"><label for="yp-mo-template-size">Size</label><select id="yp-mo-template-size">' +
						'<option value="">Choose a size…</option>' +
						data.sizes.map( function ( size ) {
							return '<option value="' + size.id + '">' + YP.escapeHtml( size.name ) + '</option>';
						} ).join( '' ) +
					'</select></div>' +
					'<div class="yp-field"><label for="yp-mo-template-material">Material</label><select id="yp-mo-template-material">' +
						'<option value="">Choose a material…</option>' +
						data.materials.map( function ( material ) {
							return '<option value="' + material.id + '"' + ( material.in_stock ? '' : ' disabled' ) + '>' + YP.escapeHtml( material.name ) + ( material.in_stock ? '' : ' (out of stock)' ) + '</option>';
						} ).join( '' ) +
					'</select></div>' +
				'</div>' +
				'<table class="yp-tier-table yp-tier-table--items yp-stack-rows"><thead><tr><th>Quantity</th>' +
					data.field_schema.map( function ( field ) { return '<th>' + YP.escapeHtml( field.label ) + '</th>'; } ).join( '' ) +
					'<th></th></tr></thead>' +
					'<tbody data-yp-template-variants>' + ( state.draft.templateVariants || [ null ] ).map( function ( variant ) { return templateVariantRowHtml( variant, data.field_schema ); } ).join( '' ) + '</tbody>' +
				'</table>' +
				'<p class="yp-mo-rowacts"><button type="button" class="yp-row-action yp-mo-more" data-yp-add-template-row>+ Another label</button>' +
				( window.YPPasteList ? ' <button type="button" class="yp-row-action yp-mo-more" data-yp-paste-template-rows>Paste a list</button>' : '' ) + '</p>' +
				'<div class="yp-field"><label for="yp-mo-template-instructions">Instructions</label><textarea id="yp-mo-template-instructions" rows="2"></textarea></div>' +
				'<p class="yp-mo-rowacts"><button type="button" class="wp-block-button__link is-style-outline yp-add-row-button" data-yp-add-template-batch>+ Same design, another size or material</button></p>' +
				'<div data-yp-template-batch-error></div>';

			el.querySelector( '[data-yp-add-template-batch]' ).addEventListener( 'click', function () {
				var errorEl = el.querySelector( '[data-yp-template-batch-error]' );
				var batch   = readEditorBatch();
				if ( ! batch ) {
					errorEl.innerHTML = '<p class="yp-form__error">Choose a size and a material and fill in at least one label for this batch first.</p>';
					return;
				}
				state.templateBatches.push( batch );
				// Next batch: same design and material, a new size and fresh rows.
				state.draft.templateVariants = null;
				state.draft.fields[ 'yp-mo-template-material' ] = { value: String( batch.material_id ) };
				delete state.draft.fields[ 'yp-mo-template-size' ];
				renderTemplatePanel();
				applyTemplateSelects();
				refreshTemplatePricePreview();
			} );

			el.querySelector( '[data-yp-change-template]' ).addEventListener( 'click', function () {
				state.selectedTemplate = null;
				state.templateData = null;
				state.draft.templateVariants = null;
				delete state.draft.fields[ 'yp-mo-template-size' ];
				delete state.draft.fields[ 'yp-mo-template-material' ];
				renderTemplatePanel();
				refreshTemplatePricePreview();
			} );

			var tbody = el.querySelector( '[data-yp-template-variants]' );
			wireRemoveButtons( tbody, refreshTemplatePricePreview );
			wireFillAll( tbody, refreshTemplatePricePreview );

			el.querySelector( '[data-yp-add-template-row]' ).addEventListener( 'click', function () {
				// Same as Custom Design's rows: carry the last row's quantity
				// over; the label text itself starts blank.
				var rows = readTemplateVariants( tbody, data.field_schema );
				var last = rows[ rows.length - 1 ];
				tbody.insertAdjacentHTML( 'beforeend', templateVariantRowHtml( { quantity: last && last.quantity ? last.quantity : 100, values: {} }, data.field_schema ) );
				wireRemoveButtons( tbody, refreshTemplatePricePreview );
				bindTemplateVariantListeners();
				refreshTemplatePricePreview();
			} );

			// "Paste a list" (shared with the storefront, label-paste-list.js):
			// rows copied from a customer's spreadsheet or email become label
			// rows. Fields not in the list are copied from the last row.
			var pasteButton = el.querySelector( '[data-yp-paste-template-rows]' );
			if ( pasteButton ) {
				pasteButton.addEventListener( 'click', function () {
					var rows = readTemplateVariants( tbody, data.field_schema );
					var isBlank = function ( row ) {
						return data.field_schema.every( function ( field ) {
							return ( 'text' !== field.type && 'textarea' !== field.type && 'qr_code' !== field.type ) || ! String( row.values[ field.id ] || '' ).trim() || ( field.own && row.values[ field.id ] === field.default );
						} );
					};
					var last = rows[ rows.length - 1 ];
					window.YPPasteList.open( {
						fields: data.field_schema.filter( function ( field ) { return ! field.more && ! field.times; } ),
						defaultQuantity: last && last.quantity ? last.quantity : 100,
						existingCount: rows.filter( function ( row ) { return ! isBlank( row ); } ).length,
						check: window.YPLabelProofing && window.YPLabelProofing.check,
						onApply: function ( pasted, mode ) {
							var base = last ? last.values : {};
							var pair = window.YPVialStrength && window.YPVialStrength.fields( data.field_schema );
							var html = pasted.map( function ( row ) {
								var values = Object.assign( {}, base, row.values );
								if ( pair && row.values[ pair.total.id ] ) {
									window.YPVialStrength.apply( data.field_schema, values, row.values[ pair.total.id ] );
								}
								return templateVariantRowHtml( { quantity: row.quantity, values: values }, data.field_schema );
							} ).join( '' );
							if ( 'replace' === mode ) {
								tbody.innerHTML = html;
							} else {
								tbody.insertAdjacentHTML( 'beforeend', html );
							}
							wireRemoveButtons( tbody, refreshTemplatePricePreview );
							bindTemplateVariantListeners();
							refreshTemplatePricePreview();
						}
					} );
				} );
			}

			bindTemplateVariantListeners();
		}

		function refreshTemplatePricePreview() {
			refreshPricePreview(); // Shared tier: refreshes both label previews.
		}

		function setTotal( type, total ) {
			state.totals[ type ] = total;
			renderSummary();
		}

		function doRefreshTemplatePricePreview() {
			var previewEl = viewEl.querySelector( '[data-yp-price-preview="template"]' );
			if ( ! previewEl ) {
				return; // Navigated away.
			}

			// Every batch shares one label tier with the rest of the order
			// (Custom Design labels, labels already on it), so each is priced
			// with all the others as other_labels.
			var customQty  = customLabelQuantity();
			var editorQty  = editorTemplateQuantity();
			var savedQty   = savedTemplateQuantity();
			var priceBatch = function ( sizeId, materialId, quantity ) {
				return YP.request( coreEndpoint( 'admin/manual-orders/template-pricing-preview' ), {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify( { size_id: sizeId, material_id: materialId, quantity: quantity, other_labels: customQty + savedQty + editorQty - quantity, order_id: previewOrderId() } )
				} ).then( function ( pricing ) { return pricing.total; } );
			};
			var savedPrices = state.templateBatches.map( function ( batch, index ) {
				return priceBatch( batch.size_id, batch.material_id, batchQuantity( batch ) ).then( function ( total ) {
					var priceEl = viewEl.querySelector( '[data-yp-batch-price="' + index + '"]' );
					if ( priceEl ) {
						priceEl.textContent = '$' + total.toFixed( 2 );
					}
					return total;
				} );
			} );
			var savedTotal = function ( editorLine ) {
				Promise.all( savedPrices ).then( function ( totals ) {
					var sum = totals.reduce( function ( a, b ) { return a + b; }, 0 );
					previewEl.innerHTML = editorLine;
					setTotal( 'template', sum + ( previewEl._editorTotal || 0 ) );
				} ).catch( function ( error ) {
					previewEl.innerHTML = '<p class="yp-form__error">' + YP.escapeHtml( error.message ) + '</p>';
					setTotal( 'template', null );
				} );
			};
			previewEl._editorTotal = 0;

			if ( ! state.templateData ) {
				if ( state.templateBatches.length ) {
					savedTotal( '' );
					return;
				}
				previewEl.innerHTML = '';
				setTotal( 'template', null );
				return;
			}

			var sizeSelect     = viewEl.querySelector( '#yp-mo-template-size' );
			var materialSelect = viewEl.querySelector( '#yp-mo-template-material' );
			var sizeId         = sizeSelect ? parseInt( sizeSelect.value, 10 ) || 0 : 0;
			var materialId     = materialSelect ? parseInt( materialSelect.value, 10 ) || 0 : 0;

			if ( state.templateBatches.length && ( editorIsUnusedNextBatch() || ! sizeId || ! materialId || editorQty < 1 ) ) {
				savedTotal( '' );
				return;
			}

			if ( ! sizeId || ! materialId || editorQty < 1 ) {
				previewEl.innerHTML = '<p class="yp-field__hint">Pick a size and material and fill in a label to see the price.</p>';
				setTotal( 'template', null );
				return;
			}

			priceBatch( sizeId, materialId, editorQty )
				.then( function ( total ) {
					if ( ! state.templateBatches.length ) {
						previewEl.innerHTML = '';
						setTotal( 'template', total );
						return;
					}
					previewEl._editorTotal = total;
					savedTotal( '<p class="yp-field__hint">This batch $' + total.toFixed( 2 ) + '</p>' );
				} )
				.catch( function ( error ) {
					previewEl.innerHTML = '<p class="yp-form__error">' + YP.escapeHtml( error.message ) + '</p>';
					setTotal( 'template', null );
				} );
		}

		/* ---------- Web Design Package (this revision) ---------- */

		function webDesignFieldsHtml() {
			// Same "priced or not" filter class-manual-order-creator.php's
			// own add_web_design_row() enforces server-side — only a
			// published package with a real Checkout Price is chargeable,
			// so an unpriced one is left out of the picker entirely rather
			// than offered and then rejected on submit.
			var pricedPackages = ( state.webDesignPackages || [] ).filter( function ( pkg ) {
				return pkg.meta && parseFloat( pkg.meta._yp_checkout_price ) > 0;
			} );

			if ( ! pricedPackages.length ) {
				return (
					itemOpen( 'web_design' ) +
						'<p class="yp-form__error">No packages have a Checkout Price set yet — set one on a package record (Web Design Packages) before charging for it.</p>' +
					'</div>'
				);
			}

			return (
				itemOpen( 'web_design' ) +
					'<div class="yp-field"><label for="yp-mo-web-design-package">Package</label><select id="yp-mo-web-design-package">' +
						'<option value="">Choose a package…</option>' +
						pricedPackages.map( function ( pkg ) {
							var price = parseFloat( pkg.meta._yp_checkout_price );
							return '<option value="' + pkg.id + '">' + YP.escapeHtml( pkg.title.raw || pkg.title.rendered ) + ' — $' + price.toFixed( 2 ) + '</option>';
						} ).join( '' ) +
					'</select></div>' +
					'<p class="yp-field__hint">No proof and no shipping for a package.</p>' +
				'</div>'
			);
		}

		/* ---------- Customer picker (shared by every order type) ---------- */

		function renderCustomerPicker() {
			var el = viewEl.querySelector( '[data-yp-customer-picker]' );

			if ( state.selectedCustomer ) {
				var designCount = state.customerDesigns ? state.customerDesigns.length : 0;
				var who = state.selectedCustomer.display_name || state.selectedCustomer.email || '';
				el.innerHTML =
					'<div class="yp-mo-who"><span class="yp-mo-who__av">' + YP.escapeHtml( who.charAt( 0 ).toUpperCase() ) + '</span>' +
					'<div class="yp-mo-who__text"><strong>' + YP.escapeHtml( who ) + '</strong><span>' + YP.escapeHtml( state.selectedCustomer.email || '' ) + '</span></div>' +
					'<button type="button" class="yp-row-action" data-yp-change-customer>Change</button></div>' +
					( designCount
						? '<div class="yp-mo-start"><span class="yp-mo-add__label">Their designs</span>' + state.customerDesigns.map( function ( d ) {
							return '<button type="button" class="yp-mo-chip" data-yp-start-design="' + d.id + '">★ ' + YP.escapeHtml( d.title ) + '</button>';
						} ).join( '' ) + '</div>'
						: '' );
				el.querySelector( '[data-yp-change-customer]' ).addEventListener( 'click', function () {
					state.selectedCustomer = null;
					renderCustomerPicker();
					loadCustomerDesigns();
				} );
				el.querySelectorAll( '[data-yp-start-design]' ).forEach( function ( button ) {
					button.addEventListener( 'click', function () {
						var id     = parseInt( button.getAttribute( 'data-yp-start-design' ), 10 );
						var design = state.customerDesigns.filter( function ( d ) { return d.id === id; } )[ 0 ];
						if ( design ) {
							startFromDesign( design );
						}
					} );
				} );
				return;
			}

			if ( state.newCustomerMode ) {
				el.innerHTML =
					'<div class="yp-form__row">' +
						'<div class="yp-field"><label for="yp-mo-new-name">Name</label><input type="text" id="yp-mo-new-name" /></div>' +
						'<div class="yp-field"><label for="yp-mo-new-email">Email</label><input type="email" id="yp-mo-new-email" /></div>' +
					'</div>' +
					'<button type="button" class="yp-row-action" data-yp-search-instead>Search for an existing customer instead</button>';
				el.querySelector( '[data-yp-search-instead]' ).addEventListener( 'click', function () {
					state.newCustomerMode = false;
					renderCustomerPicker();
				} );
				return;
			}

			el.innerHTML =
				'<div class="yp-field"><label for="yp-mo-customer-search">Search by name or email</label><input type="text" id="yp-mo-customer-search" autocomplete="off" /></div>' +
				'<ul data-yp-customer-results></ul>' +
				'<button type="button" class="yp-row-action" data-yp-new-customer>+ New customer instead</button>';

			el.querySelector( '[data-yp-new-customer]' ).addEventListener( 'click', function () {
				state.newCustomerMode = true;
				renderCustomerPicker();
			} );

			var searchInput = el.querySelector( '#yp-mo-customer-search' );
			var resultsEl   = el.querySelector( '[data-yp-customer-results]' );
			var searchTimer = null;

			searchInput.addEventListener( 'input', function () {
				clearTimeout( searchTimer );
				var term = searchInput.value.trim();
				if ( ! term ) {
					resultsEl.innerHTML = '';
					return;
				}
				searchTimer = setTimeout( function () {
					YP.request( coreEndpoint( 'admin/manual-orders/customer-search' ) + '?q=' + encodeURIComponent( term ) )
						.then( function ( results ) { renderCustomerResults( results, resultsEl ); } )
						.catch( function () { resultsEl.innerHTML = ''; } );
				}, 300 );
			} );

			function renderCustomerResults( results, resultsEl ) {
				if ( ! results.length ) {
					resultsEl.innerHTML = '<li class="yp-field__hint">No matches.</li>';
					return;
				}
				resultsEl.innerHTML = results.map( function ( user ) {
					return '<li><button type="button" class="yp-row-action" data-yp-pick-customer="' + user.id + '">' + YP.escapeHtml( user.display_name ) + ' (' + YP.escapeHtml( user.email ) + ')</button></li>';
				} ).join( '' );

				resultsEl.querySelectorAll( '[data-yp-pick-customer]' ).forEach( function ( button, index ) {
					button.addEventListener( 'click', function () {
						state.selectedCustomer = results[ index ];
						renderCustomerPicker();
						prefillAddressFromCustomer( results[ index ].id );
						loadCustomerDesigns();
					} );
				} );
			}
		}

		/* ---------- The customer's own saved designs ---------- */

		/** The customer this order is for: the one picked, or the order's own when adding items. */
		function designCustomerId() {
			if ( state.selectedCustomer ) {
				return parseInt( state.selectedCustomer.id, 10 ) || 0;
			}
			return state.addToOrder ? ( parseInt( state.addToOrder.customer_id, 10 ) || 0 ) : 0;
		}

		function loadCustomerDesigns() {
			var id = designCustomerId();
			if ( id === state.customerDesignsFor ) {
				return;
			}
			state.customerDesignsFor = id;
			state.customerDesigns = null;
			var redraw = function () {
				if ( state.activeTypes.template && ! state.selectedTemplate ) {
					renderTemplatePanel();
				}
				if ( state.selectedCustomer && viewEl.querySelector( '[data-yp-customer-picker]' ) ) {
					renderCustomerPicker();
				}
				var chipsEl = viewEl.querySelector( '[data-yp-add-chips]' );
				if ( chipsEl ) {
					chipsEl.innerHTML = addChipsHtml();
					chipsEl.querySelectorAll( '[data-yp-add-type]' ).forEach( function ( button ) {
						button.addEventListener( 'click', function () {
							addItem( button.getAttribute( 'data-yp-add-type' ) );
						} );
					} );
				}
			};
			if ( ! id ) {
				redraw();
				return;
			}
			YP.request( coreEndpoint( 'admin/customer/' + id ) )
				.then( function ( customer ) {
					if ( id !== state.customerDesignsFor ) {
						return; // Customer changed meanwhile.
					}
					state.customerDesigns = ( customer.designs || [] ).filter( function ( d ) { return 'publish' === d.status; } );
					redraw();
				} )
				.catch( function () {
					state.customerDesigns = null;
				} );
		}

		function customerDesignsHtml() {
			var designs = state.customerDesigns;
			if ( ! designs || ! designs.length ) {
				return '';
			}
			return '<div class="yp-field"><label>Their designs</label>' +
				'<div class="yp-customer-designs__grid yp-mo-own-designs">' + designs.map( function ( d ) {
					return '<button type="button" class="yp-customer-designs__card yp-mo-own-design" data-yp-pick-own-design="' + d.id + '">' +
						'<span class="yp-customer-designs__art">' + ( d.preview || '' ) + '</span>' +
						'<strong>' + YP.escapeHtml( d.title ) + '</strong>' +
					'</button>';
				} ).join( '' ) + '</div>' +
				'<p class="yp-field__hint">Priced like template labels (no design fee). Print files come from the design in the Production view.</p></div>';
		}

		function customerPayload() {
			if ( state.selectedCustomer ) {
				return { id: state.selectedCustomer.id };
			}
			return {
				name: viewEl.querySelector( '#yp-mo-new-name' ) ? viewEl.querySelector( '#yp-mo-new-name' ).value : '',
				email: viewEl.querySelector( '#yp-mo-new-email' ) ? viewEl.querySelector( '#yp-mo-new-email' ).value : ''
			};
		}

		/* ---------- Shipping & Billing address, shipping method ----------
		 * Direct request: "I need the ability to verify the shipping/billing
		 * address for the customer before finalizing, also need to be able
		 * to select a shipping method so shipping can be added to the
		 * invoice." Address verification goes through class-admin-manual-
		 * order-controller.php's own /verify-address route — no order
		 * exists yet at this point, unlike the order-detail screen's own
		 * Shippo panel (app.js's shippoPanelHtml()), which reads an
		 * already-saved order address.
		 *
		 * The shipping-method half originally rate-shopped live through
		 * Shippo here too, mirroring that same order-detail panel — direct
		 * follow-up request to simplify it: "I don't need to rate shop to
		 * add shipping, just use my default shipping options." It's now a
		 * plain <select> built from yeffoprintAdminApp.shippo.
		 * manualOrderShippingOptions (Settings → Shipping → "Manual order
		 * shipping options" — a flat {label, amount} list, edited there,
		 * not a live API call), so it works whether or not Shippo itself is
		 * configured. Selecting one still only adds its cost to the invoice
		 * as a real shipping line item — purchasing an actual label still
		 * happens from the order-detail Shippo panel once the order exists,
		 * same as any other order.
		 */

		function addressFieldsHtml( prefix, address ) {
			// Direct report: these field labels "look like they belong to
			// the field above" — wrapped in .yp-address-fields (records.css)
			// so consecutive rows/fields get real spacing between them; see
			// that rule's own comment for why the gap wasn't there before.
			return (
				'<div class="yp-address-fields">' +
					'<div class="yp-form__row">' +
						'<div class="yp-field"><label for="yp-mo-' + prefix + '-first-name">First name</label><input type="text" id="yp-mo-' + prefix + '-first-name" data-yp-address-field="first_name" autocomplete="given-name" value="' + YP.escapeAttr( address.first_name ) + '" /></div>' +
						'<div class="yp-field"><label for="yp-mo-' + prefix + '-last-name">Last name</label><input type="text" id="yp-mo-' + prefix + '-last-name" data-yp-address-field="last_name" autocomplete="family-name" value="' + YP.escapeAttr( address.last_name ) + '" /></div>' +
					'</div>' +
					'<div class="yp-field"><label for="yp-mo-' + prefix + '-address-1">Address line 1</label><input type="text" id="yp-mo-' + prefix + '-address-1" data-yp-address-field="address_1" autocomplete="address-line1" value="' + YP.escapeAttr( address.address_1 ) + '" /></div>' +
					'<div class="yp-field"><label for="yp-mo-' + prefix + '-address-2">Address line 2</label><input type="text" id="yp-mo-' + prefix + '-address-2" data-yp-address-field="address_2" autocomplete="address-line2" value="' + YP.escapeAttr( address.address_2 ) + '" /></div>' +
					'<div class="yp-form__row--three">' +
						'<div class="yp-field"><label for="yp-mo-' + prefix + '-city">City</label><input type="text" id="yp-mo-' + prefix + '-city" data-yp-address-field="city" autocomplete="address-level2" value="' + YP.escapeAttr( address.city ) + '" /></div>' +
						'<div class="yp-field"><label for="yp-mo-' + prefix + '-state">State</label><input type="text" id="yp-mo-' + prefix + '-state" data-yp-address-field="state" autocomplete="address-level1" value="' + YP.escapeAttr( address.state ) + '" /></div>' +
						'<div class="yp-field"><label for="yp-mo-' + prefix + '-postcode">ZIP / postal code</label><input type="text" id="yp-mo-' + prefix + '-postcode" data-yp-address-field="postcode" autocomplete="postal-code" value="' + YP.escapeAttr( address.postcode ) + '" /></div>' +
					'</div>' +
					'<div class="yp-form__row">' +
						'<div class="yp-field"><label for="yp-mo-' + prefix + '-country">Country</label><input type="text" id="yp-mo-' + prefix + '-country" data-yp-address-field="country" autocomplete="country" autocapitalize="characters" maxlength="2" placeholder="US" value="' + YP.escapeAttr( address.country ) + '" /></div>' +
						'<div class="yp-field"><label for="yp-mo-' + prefix + '-phone">Phone</label><input type="tel" id="yp-mo-' + prefix + '-phone" data-yp-address-field="phone" autocomplete="tel" value="' + YP.escapeAttr( address.phone ) + '" /></div>' +
					'</div>' +
				'</div>'
			);
		}

		function shippingPanelHtml() {
			var s       = state.shipping;
			var options = ( yeffoprintAdminApp.shippo && yeffoprintAdminApp.shippo.manualOrderShippingOptions ) || [];
			var a       = s.address;
			var hasAddress = !! ( a.address_1 || a.city || a.postcode );
			var verified   = s.verifyResult && s.verifyResult.is_valid;
			var summary;
			if ( s.customerProvidesAddress ) {
				summary = 'They add it on the payment page.';
			} else if ( hasAddress ) {
				summary = YP.escapeHtml( [ ( a.first_name + ' ' + a.last_name ).trim(), a.address_1, a.address_2 ].filter( Boolean ).join( ', ' ) ) + '<br>' +
					YP.escapeHtml( [ a.city, [ a.state, a.postcode ].filter( Boolean ).join( ' ' ), 'US' === a.country ? '' : a.country ].filter( Boolean ).join( ', ' ) ) +
					( verified ? ' <span class="yp-pill yp-pill--good">Verified</span>' : '' );
			} else {
				summary = '<span class="yp-field__hint">No address yet. You can add it later on the order.</span>';
			}

			return (
				'<div class="yp-mo-ship" data-yp-shipping-panel>' +
					'<div class="yp-mo-ship__head"><span>Ship to</span>' +
						'<button type="button" class="yp-row-action" data-yp-ship-toggle>' + ( s.editing ? 'Done' : ( hasAddress || s.customerProvidesAddress ? 'Change' : 'Add address' ) ) + '</button></div>' +
					( s.editing ? '' : '<div class="yp-mo-ship__summary">' + summary + '</div>' ) +
					'<div class="yp-mo-ship__edit"' + ( s.editing ? '' : ' hidden' ) + '>' +
						'<div class="yp-field yp-field--checkbox">' +
							'<input type="checkbox" id="yp-mo-customer-provides-address"' + ( s.customerProvidesAddress ? ' checked' : '' ) + ' />' +
							'<label for="yp-mo-customer-provides-address">Customer adds their address when they pay</label>' +
						'</div>' +
						'<div data-yp-ship-address-fields' + ( s.customerProvidesAddress ? ' style="display:none;"' : '' ) + '>' +
							addressFieldsHtml( 'ship', s.address ) +
							'<button type="button" class="wp-block-button__link is-style-outline yp-mo__verify" data-yp-verify-address>Verify address</button>' +
							'<div data-yp-verify-result></div>' +
						'</div>' +
						'<div class="yp-field yp-field--checkbox">' +
							'<input type="checkbox" id="yp-mo-billing-differs"' + ( s.billingDiffers ? ' checked' : '' ) + ' />' +
							'<label for="yp-mo-billing-differs">Billing address is different</label>' +
						'</div>' +
						'<div data-yp-billing-fields' + ( s.billingDiffers ? '' : ' style="display:none;"' ) + '>' +
							addressFieldsHtml( 'bill', s.billingAddress ) +
						'</div>' +
					'</div>' +
					( options.length ?
						'<div class="yp-field"><label for="yp-mo-shipping-method">Shipping</label><select id="yp-mo-shipping-method">' +
							shippingMethodOptionsHtml() +
						'</select></div>'
						: '<p class="yp-field__hint">No shipping options set up yet. Add some under Settings &rarr; Shipping.</p>' ) +
				'</div>'
			);
		}

		/**
		 * Direct request: "restrict international shipping to just
		 * international customers and the other 2 to domestic customers."
		 * Only options whose "Ships to" (Settings → Shipping) fits the
		 * typed-in country are listed; all of them while the customer is
		 * providing the address themselves, since it isn't known yet (the
		 * payment page checks it then).
		 */
		function shippingOptionFits( option ) {
			var s       = state.shipping;
			var country = s.customerProvidesAddress ? '' : String( s.address.country || '' ).trim().toUpperCase();
			var home    = ( yeffoprintAdminApp.shippo && yeffoprintAdminApp.shippo.domesticCountry ) || 'US';

			if ( ! country || ! option.region || 'any' === option.region ) {
				return true;
			}
			return ( country === home ) === ( 'domestic' === option.region );
		}

		/**
		 * Free US shipping over the minimum, like checkout (Jeff 2026-12-17:
		 * "Is shipping not free over $200?"). Offered once the items reach it
		 * and the address is domestic or not known yet; the pay link offers
		 * it too (class-order-pay-address.php shipping_options()).
		 */
		function freeShippingOption() {
			var free = yeffoprintAdminApp.shippo && yeffoprintAdminApp.shippo.freeShipping;
			if ( ! free || state.addToOrder || itemsTotal() < free.min || ! shippingOptionFits( free.option ) ) {
				return null;
			}
			return free.option;
		}

		/** Items on the order, before shipping (what free shipping is measured against). */
		function itemsTotal() {
			var total = 0;
			[ 'template', 'custom_design', 'sticker' ].forEach( function ( type ) {
				if ( state.activeTypes[ type ] && state.totals[ type ] ) {
					total += state.totals[ type ];
				}
			} );
			return total;
		}

		function shippingMethodOptionsHtml() {
			var s       = state.shipping;
			var options = ( yeffoprintAdminApp.shippo && yeffoprintAdminApp.shippo.manualOrderShippingOptions ) || [];
			var free    = freeShippingOption();

			var picked = options[ parseInt( s.selectedOptionIndex, 10 ) ];
			if ( ( picked && ! shippingOptionFits( picked ) ) || ( 'free' === s.selectedOptionIndex && ! free ) ) {
				s.selectedOptionIndex = '';
			}

			return (
				'<option value=""' + ( '' === s.selectedOptionIndex ? ' selected' : '' ) + '>Customer picks when they pay</option>' +
				( free ? '<option value="free"' + ( 'free' === s.selectedOptionIndex ? ' selected' : '' ) + '>' + YP.escapeHtml( free.label ) + ' — $0.00</option>' : '' ) +
				'<option value="none"' + ( 'none' === s.selectedOptionIndex ? ' selected' : '' ) + '>No shipping charge</option>' +
				options.map( function ( option, index ) {
					if ( ! shippingOptionFits( option ) ) {
						return '';
					}
					return '<option value="' + index + '"' + ( String( index ) === s.selectedOptionIndex ? ' selected' : '' ) + '>' + YP.escapeHtml( option.label ) + ' — $' + option.amount.toFixed( 2 ) + '</option>';
				} ).join( '' )
			);
		}

		function refreshShippingMethodSelect() {
			var methodSelect = viewEl.querySelector( '#yp-mo-shipping-method' );
			if ( methodSelect ) {
				methodSelect.innerHTML = shippingMethodOptionsHtml();
			}
		}

		function readAddressState( prefix ) {
			var target = 'ship' === prefix ? state.shipping.address : state.shipping.billingAddress;
			viewEl.querySelectorAll( '#yp-mo-' + prefix + '-first-name, #yp-mo-' + prefix + '-last-name, #yp-mo-' + prefix + '-address-1, #yp-mo-' + prefix + '-address-2, #yp-mo-' + prefix + '-city, #yp-mo-' + prefix + '-state, #yp-mo-' + prefix + '-postcode, #yp-mo-' + prefix + '-country, #yp-mo-' + prefix + '-phone' )
				.forEach( function ( field ) {
					target[ field.getAttribute( 'data-yp-address-field' ) ] = field.value;
				} );
		}

		/** Rebuilds just the Shipping & billing panel's own markup in place — used after prefillAddressFromCustomer() below updates state.shipping, without touching (or losing typed-in progress in) the order-type-specific panel above the fold. */
		function refreshShippingPanel() {
			var panel = viewEl.querySelector( '[data-yp-shipping-panel]' );
			if ( ! panel ) {
				return;
			}
			panel.outerHTML = shippingPanelHtml();
			bindShippingPanel();
			renderVerifyResult();
		}

		/**
		 * Direct request: "can it pull their existing address from their
		 * profile if it has it filled out? I'd still like the opportunity
		 * to edit it if necessary, but if it's there it should pull it."
		 * Fired the moment staff pick an existing customer (not folded into
		 * the search-as-you-type results themselves, which would mean
		 * fetching an address for every result on every keystroke instead
		 * of the one customer actually chosen).
		 *
		 * The Shipping field prefers the account's saved shipping address,
		 * falling back to its billing address when only that's on file —
		 * the common case for a customer who's only ever entered one
		 * address at checkout, and this business cares about where the
		 * label/sticker order actually ships. The separate Billing section
		 * only switches on when the account has *both* halves saved *and*
		 * they're actually different; a customer with just one address (or
		 * two identical ones) stays on the simpler single-address view,
		 * same as this screen's own default for an address typed fresh.
		 */
		function prefillAddressFromCustomer( customerId ) {
			YP.request( coreEndpoint( 'admin/manual-orders/customer/' + customerId + '/address' ) )
				.then( function ( result ) {
					var shipping = result.shipping || result.billing;

					if ( shipping ) {
						state.shipping.address = shipping;
					}

					if ( result.shipping && result.billing && addressesDiffer( result.shipping, result.billing ) ) {
						state.shipping.billingAddress = result.billing;
						state.shipping.billingDiffers = true;
					}

					refreshShippingPanel();
				} )
				.catch( function () {
					// No saved address, or the lookup failed — leave the
					// fields exactly as they were (blank, ready to type
					// into), same as picking a customer with none on file.
				} );
		}

		function addressesDiffer( a, b ) {
			return Object.keys( a ).some( function ( key ) { return ( a[ key ] || '' ) !== ( b[ key ] || '' ); } );
		}

		function bindShippingPanel() {
			var panel = viewEl.querySelector( '[data-yp-shipping-panel]' );
			if ( ! panel ) {
				return; // Shippo not configured and no fields rendered — shouldn't happen, defensive only.
			}

			panel.querySelector( '[data-yp-ship-toggle]' ).addEventListener( 'click', function () {
				readAddressState( 'ship' );
				if ( state.shipping.billingDiffers ) {
					readAddressState( 'bill' );
				}
				state.shipping.editing = ! state.shipping.editing;
				refreshShippingPanel();
				renderSummary();
			} );

			[ 'ship', 'bill' ].forEach( function ( prefix ) {
				panel.querySelectorAll( '[id^="yp-mo-' + prefix + '-"]' ).forEach( function ( field ) {
					field.addEventListener( 'input', function () {
						readAddressState( prefix );
						if ( 'ship' === prefix && state.shipping.verifyResult ) {
							state.shipping.verifyResult = null; // The address changed since it was checked.
							renderVerifyResult();
						}
						if ( 'ship' === prefix && 'country' === field.getAttribute( 'data-yp-address-field' ) ) {
							refreshShippingMethodSelect();
						}
					} );
				} );
			} );

			var customerProvidesToggle = panel.querySelector( '#yp-mo-customer-provides-address' );
			customerProvidesToggle.addEventListener( 'change', function () {
				state.shipping.customerProvidesAddress = customerProvidesToggle.checked;
				panel.querySelector( '[data-yp-ship-address-fields]' ).style.display = customerProvidesToggle.checked ? 'none' : '';
				refreshShippingMethodSelect();
			} );

			var billingDiffersToggle = panel.querySelector( '#yp-mo-billing-differs' );
			billingDiffersToggle.addEventListener( 'change', function () {
				state.shipping.billingDiffers = billingDiffersToggle.checked;
				panel.querySelector( '[data-yp-billing-fields]' ).style.display = billingDiffersToggle.checked ? '' : 'none';
			} );

			panel.querySelector( '[data-yp-verify-address]' ).addEventListener( 'click', verifyShippingAddress );

			var methodSelect = panel.querySelector( '#yp-mo-shipping-method' );
			if ( methodSelect ) {
				methodSelect.addEventListener( 'change', function () {
					state.shipping.selectedOptionIndex = methodSelect.value;
					renderSummary();
				} );
			}
		}

		function verifyShippingAddress() {
			var panel     = viewEl.querySelector( '[data-yp-shipping-panel]' );
			var resultEl  = panel.querySelector( '[data-yp-verify-result]' );
			var button    = panel.querySelector( '[data-yp-verify-address]' );

			readAddressState( 'ship' );

			button.disabled = true;
			button.textContent = 'Verifying…';
			resultEl.innerHTML = '';

			YP.request( coreEndpoint( 'admin/manual-orders/verify-address' ), {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify( { address: state.shipping.address } )
			} )
				.then( function ( result ) {
					button.disabled = false;
					button.textContent = 'Verify address';
					state.shipping.verifyResult = result;
					renderVerifyResult();
				} )
				.catch( function ( error ) {
					button.disabled = false;
					button.textContent = 'Verify address';
					state.shipping.verifyResult = { error: error.message };
					renderVerifyResult();
				} );
		}

		function renderVerifyResult() {
			var panel = viewEl.querySelector( '[data-yp-shipping-panel]' );
			if ( ! panel ) {
				return; // No physical item type active — see hasPhysicalItem in render().
			}
			var resultEl = panel.querySelector( '[data-yp-verify-result]' );
			var result   = state.shipping.verifyResult;

			if ( ! result ) {
				resultEl.innerHTML = '';
				return;
			}

			if ( result.error ) {
				resultEl.innerHTML = '<p class="yp-form__error">' + YP.escapeHtml( result.error ) + '</p>';
				return;
			}

			var messages = ( result.messages || [] ).map( function ( message ) {
				return '<li>' + YP.escapeHtml( message ) + '</li>';
			} ).join( '' );

			resultEl.innerHTML = result.is_valid
				? '<p class="yp-panel__hint">Address verified.</p>' + ( messages ? '<ul>' + messages + '</ul>' : '' )
				: '<p class="yp-form__error">This address didn’t verify — double-check it before finalizing.</p>' + ( messages ? '<ul>' + messages + '</ul>' : '' );
		}

		function selectedShippingPayload() {
			var options = ( yeffoprintAdminApp.shippo && yeffoprintAdminApp.shippo.manualOrderShippingOptions ) || [];
			var index   = parseInt( state.shipping.selectedOptionIndex, 10 );
			var option  = isNaN( index ) ? null : options[ index ];
			if ( 'free' === state.shipping.selectedOptionIndex && freeShippingOption() ) {
				option = freeShippingOption();
			}

			return option ? { carrier_label: '', service: option.label, amount: option.amount } : null;
		}

		function shippingAddressPayload( address ) {
			// Every field blank is a valid "no address yet" — the backend's
			// own sanitize_address() treats that as null rather than an
			// incomplete-address error, same reasoning as leaving it blank
			// in the form in the first place.
			var hasAny = Object.keys( address ).some( function ( key ) { return '' !== address[ key ] && 'country' !== key; } );
			return hasAny ? address : null;
		}

		/* ---------- Submit ---------- */

		function submitLabel() {
			return state.addToOrder ? 'Add to Order #' + YP.escapeHtml( String( state.addToOrder.number ) ) : 'Create Order';
		}

		function submit() {
			var statusEl     = viewEl.querySelector( '[data-yp-submit-status]' );
			var submitButton = viewEl.querySelector( '[data-yp-submit]' );

			if ( ! anyItemActive() ) {
				statusEl.innerHTML = '<p class="yp-form__error">Add at least one item first.</p>';
				return;
			}

			// Direct request: "customers order custom design items mixed
			// with template items... order them at the same time." Every
			// active type below contributes its own nested key rather than
			// this body being shaped around exactly one order_type.
			var body = {
				customer: state.addToOrder ? null : customerPayload(),
				requires_proof: viewEl.querySelector( '#yp-mo-requires-proof' ).checked,
				send_invoice_email: viewEl.querySelector( '#yp-mo-send-invoice' ).checked
			};

			if ( state.activeTypes.custom_design ) {
				var batchBody = viewEl.querySelector( '[data-yp-batch]' );
				body.custom_design = {
					brand_name: viewEl.querySelector( '#yp-mo-brand' ).value,
					batch: readBatchRows( batchBody ),
					style_notes: viewEl.querySelector( '#yp-mo-style-notes' ).value,
					instructions: viewEl.querySelector( '#yp-mo-instructions' ).value,
					waive_design_fee: viewEl.querySelector( '#yp-mo-waive-fee' ).checked
				};
			}

			if ( state.activeTypes.sticker ) {
				body.stickers = state.stickers.map( function ( sticker ) {
					var fields = stickerPayload( sticker );
					fields.instructions = sticker.instructions;
					fields.uploads = sticker.uploads.filter( function ( file ) { return file.id; } ).map( function ( file ) { return file.id; } );
					return fields;
				} );
			}

			if ( state.activeTypes.template ) {
				// Saved batches first, then the one in the editor (unless it's
				// the blank "next batch" left after + Add another batch).
				body.templates = state.templateBatches.map( batchPayload );
				if ( ! editorIsUnusedNextBatch() ) {
					var templateVariantsBody = viewEl.querySelector( '[data-yp-template-variants]' );
					body.templates.push( {
						template_id: state.selectedTemplate ? state.selectedTemplate.id : 0,
						size_id: parseInt( ( viewEl.querySelector( '#yp-mo-template-size' ) || {} ).value, 10 ) || 0,
						material_id: parseInt( ( viewEl.querySelector( '#yp-mo-template-material' ) || {} ).value, 10 ) || 0,
						variants: templateVariantsBody && state.templateData ? readTemplateVariants( templateVariantsBody, state.templateData.field_schema ) : [],
						instructions: ( viewEl.querySelector( '#yp-mo-template-instructions' ) || {} ).value || ''
					} );
				}
			}

			if ( state.activeTypes.web_design ) {
				body.web_design = {
					package_id: parseInt( ( viewEl.querySelector( '#yp-mo-web-design-package' ) || {} ).value, 10 ) || 0
				};
			}

			// Mirrors render()'s own hasPhysicalItem — the shipping panel
			// (and its fields) simply isn't in the DOM when nothing physical
			// is active, so there's nothing here to read.
			var hasPhysicalItem = state.activeTypes.custom_design || state.activeTypes.sticker || state.activeTypes.template;
			if ( hasPhysicalItem && ! state.addToOrder ) {
				body.customer_provides_address = state.shipping.customerProvidesAddress;
				readAddressState( 'ship' );
				body.shipping_address = shippingAddressPayload( state.shipping.address );
				if ( state.shipping.billingDiffers ) {
					readAddressState( 'bill' );
					body.billing_address = shippingAddressPayload( state.shipping.billingAddress );
				}
				var selectedShipping = selectedShippingPayload();
				if ( selectedShipping ) {
					body.shipping = selectedShipping;
				}
				body.customer_picks_shipping = '' === state.shipping.selectedOptionIndex;
			}

			submitButton.disabled = true;
			submitButton.textContent = state.addToOrder ? 'Adding…' : 'Creating…';
			statusEl.innerHTML = '';

			YP.request( coreEndpoint( state.addToOrder ? 'admin/manual-orders/' + state.addToOrder.id + '/items' : 'admin/manual-orders' ), {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify( body )
			} )
				.then( function ( result ) {
					// Add-to-order mode: straight back to the updated order.
					if ( state.addToOrder ) {
						submitButton.disabled = false;
						submitButton.innerHTML = submitLabel();
						window.location.hash = '#/order-history';
						if ( YP.openWcOrderDrawer ) {
							YP.openWcOrderDrawer( result.order_id );
						}
						return;
					}

					// Opens this same app's own order drawer, not the classic
					// WooCommerce edit screen (result.order_edit_url) — direct
					// report: after creating a Web Design order there was
					// "nowhere in the admin panel to add details," because
					// the Agreement/Staging Site/Go-Live panel only exists in
					// this drawer (app.js's renderWebDesignPanel()), and the
					// classic screen this used to link to has no idea it
					// exists. Same "never leave the app's own order view"
					// reasoning YP.openWcOrderDrawer's own docblock already
					// established elsewhere — this one spot just still linked
					// out. The drawer's own footer still links to the classic
					// screen for anyone who wants it.
					// The form stays filled in, so a second click would create a
					// duplicate order (and a second invoice email). Lock it and
					// offer a clean form instead.
					submitButton.disabled = true;
					submitButton.textContent = 'Order created';

					if ( state.emailOrder && state.emailOrder.id ) {
						YP.request( coreEndpoint( 'admin/email-orders/' + state.emailOrder.id + '/created' ), {
							method: 'POST',
							headers: { 'Content-Type': 'application/json' },
							body: JSON.stringify( { order_id: result.order_id } )
						} ).catch( function () {} );
					}

					var links = '<a href="#" data-yp-view-order="' + result.order_id + '">View order</a>';
					// One "Add a proof" link per shell — an order can now
					// carry more than one (see the class docblock in
					// class-manual-order-creator.php).
					var typeCounts = {};
					( result.custom_orders || [] ).forEach( function ( customOrder ) {
						typeCounts[ customOrder.order_type ] = ( typeCounts[ customOrder.order_type ] || 0 ) + 1;
					} );
					var typeSeen = {};
					( result.custom_orders || [] ).forEach( function ( customOrder ) {
						var label = ORDER_TYPE_LABELS[ customOrder.order_type ] || customOrder.order_type;
						typeSeen[ customOrder.order_type ] = ( typeSeen[ customOrder.order_type ] || 0 ) + 1;
						if ( typeCounts[ customOrder.order_type ] > 1 ) {
							label += ' ' + typeSeen[ customOrder.order_type ];
						}
						links += ' &middot; <a href="#/orders/' + customOrder.id + '">Add a proof (' + YP.escapeHtml( label ) + ')</a>';
					} );

					// A Web Design Package order has no proof, no shipping —
					// the payment link is the one thing staff need to hand
					// the customer, same "readonly, click-to-select" pattern
					// as views/orders.js's own copy-link field.
					var paymentLinkHtml = result.payment_url
						? '<div class="yp-field"><label for="yp-mo-payment-link">Payment link</label>' +
							'<input type="text" id="yp-mo-payment-link" readonly onclick="this.select();" value="' + YP.escapeAttr( result.payment_url ) + '" style="width:100%;margin-top:0.35rem;padding:0.4rem 0.6rem;font-family:var(--wp--preset--font-family--mono);font-size:0.78rem;border:1.5px solid var(--wp--preset--color--light-gray);border-radius:var(--wp--custom--radius--control);" />' +
						'</div>'
						: '';

					links += ' &middot; <a href="#" data-yp-new-order>Start another order</a>';

					statusEl.innerHTML = '<p class="yp-panel__hint">Order created. ' + links + '</p>' + paymentLinkHtml;
					statusEl.querySelector( '[data-yp-new-order]' ).addEventListener( 'click', function ( event ) {
						event.preventDefault();
						// A different hash so the router builds a fresh, empty form.
						window.location.hash = '#/manual-order/new' === window.location.hash ? '#/manual-order' : '#/manual-order/new';
					} );

					var viewOrderLink = statusEl.querySelector( '[data-yp-view-order]' );
					if ( viewOrderLink && YP.openWcOrderDrawer ) {
						viewOrderLink.addEventListener( 'click', function ( event ) {
							event.preventDefault();
							YP.openWcOrderDrawer( result.order_id );
						} );
					}
				} )
				.catch( function ( error ) {
					submitButton.disabled = false;
					submitButton.innerHTML = submitLabel();
					statusEl.innerHTML = '<p class="yp-form__error">' + YP.escapeHtml( error.message ) + '</p>';
				} );
		}
	};
} )();
