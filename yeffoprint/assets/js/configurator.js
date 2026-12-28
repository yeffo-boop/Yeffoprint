/**
 * Live Label Configurator (PROJECT_SPEC §10) — the signature feature.
 *
 * Vanilla JS, no framework/build step, per the spec's "richer JS is
 * justified [only in] the configurator" stance (this is that one
 * area). Single state object drives two preview renderers: Label View
 * is the live, per-keystroke WYSIWYG proof (field DOM built from
 * field_schema, updated on every input event); Vial View is a plain
 * reference photo of the vial with no field overlays at all — direct
 * request that live-as-you-type only ever show up on the label, not
 * the vial mockup. Both still read from the same state object and the
 * same controls pane (Architecture §4: "never a separate data
 * source") — Vial View just renders none of it as on-image text.
 *
 * Rendering strategy: structural panels (size/material options, field
 * inputs, variant cards) render once per data change that actually
 * changes their shape; per-keystroke updates only touch the specific
 * DOM nodes involved (preview text, counters, pricing) so focus is
 * never lost while typing — a full re-render on every keystroke would
 * reset cursor position in the field inputs.
 *
 * Pricing (Architecture §3): renderSummary() first shows an instant
 * client-side estimate (base + material/size adjustments already in
 * the REST payload, no discount tiers — the client doesn't know
 * those), then a debounced call to /pricing/calculate replaces it
 * with the authoritative, discount-aware breakdown. That server value
 * — never the client estimate — is what a future Add to Cart (Phase
 * 7) would submit. See docs/ARCHITECTURE.md §9.
 *
 * Bulk pricing table (direct request: "so customers can see the
 * savings if they order more... dynamic and show whatever tiered
 * pricing is assigned"): renderBulkPricingTable() reuses that same
 * "instant client estimate" precedent — it builds a per-tier price
 * preview straight from the schema's own base_unit_price/tiers plus
 * whichever size/material is currently selected, no extra request,
 * same as renderEstimatedSummary() above. It's purely informational;
 * the price a customer actually pays is still only ever the
 * authoritative /pricing/calculate result. See docs/ARCHITECTURE.md §9.
 */
( function () {
	'use strict';

	if ( typeof yeffoprintConfigurator === 'undefined' || ! yeffoprintConfigurator.templateId ) {
		return;
	}

	// Mirrors YeffoPrint_Field_Schema::CORNER_STYLE_OPTIONS (PHP) — a
	// fixed, non-admin-editable two-choice set, so no REST round trip is
	// needed to know these labels client-side (same reasoning ALIGNMENTS/
	// FORMATTING_RULES etc. never get sent to this page at all: they're
	// admin-editor-only concepts, this is the one closed-set choice a
	// customer actually picks from).
	var CORNER_STYLE_OPTIONS = { squared: 'Squared', rounded: 'Rounded' };

	var root = document.getElementById( 'yp-configurator' );
	if ( ! root ) {
		return;
	}

	var statusEl = root.querySelector( '.yp-configurator__status' );
	var skeletonEl = root.querySelector( '[data-yp-skeleton]' );
	var layoutEl = root.querySelector( '.yp-configurator__layout' );
	var stageEl = root.querySelector( '[data-yp-stage]' );
	var livePreviewNoteEl = root.querySelector( '[data-yp-live-preview-note]' );
	var descriptionEl = root.querySelector( '[data-yp-description]' );
	var titleEl = root.querySelector( '[data-yp-title]' );
	var sizeOptionsEl = root.querySelector( '[data-yp-size-options]' );
	var materialOptionsEl = root.querySelector( '[data-yp-material-options]' );
	var holoEl = root.querySelector( '[data-yp-holo]' );
	var fieldInputsEl = root.querySelector( '[data-yp-field-inputs]' );
	var colorSectionEl = root.querySelector( '[data-yp-section="colors"]' );
	var colorChoicesEl = root.querySelector( '[data-yp-color-choices]' );
	var doseTipEl = root.querySelector( '[data-yp-dose-tip]' );
	var quantityEl = root.querySelector( '[data-yp-quantity]' );
	var variantCardsEl = root.querySelector( '[data-yp-variant-cards]' );
	var addVariantButton = root.querySelector( '[data-yp-add-variant]' );
	var summaryEl = root.querySelector( '[data-yp-summary]' );
	var stickyBar = document.querySelector( '[data-yp-sticky-bar]' );
	var stickyTotalEl = stickyBar ? stickyBar.querySelector( '[data-yp-sticky-total]' ) : null;
	var addToCartButtons = document.querySelectorAll( '[data-yp-add-to-cart]' );
	// Includes the sticky bar's Save button (outside root) as well as the
	// desktop CTA pair inside the configurator.
	var saveDesignButtons = document.querySelectorAll( '[data-yp-save-design]' );

	var schema = null;
	// SVG template (YPLabelSvg, yeffoprint-core/assets/frontend/label-svg.js):
	// the live label in Label View when the Template has an SVG file.
	var svgLabel = null;
	// "Your logo" box (logo-upload.js), shown when the template's SVG has logo spots.
	var logoPanel = null;
	var svgQrTimer = null;
	// Vial View in 3D (vial-3d.js): the live label wrapped on a real-looking
	// vial / pen / nasal bottle. vial3d is the mounted scene, vialSource the
	// hidden live SVG label it's textured from.
	var vial3d = null;
	var vialSource = null;
	var vialTextureTimer = null;
	var state = {
		view: 'label',
		sizeId: null,
		materialId: null,
		activeVariantIndex: 0,
		variants: [],
		editKey: null,
		// Only used on a Size with no print dimensions ("Custom"): the
		// label size the customer types in, in inches.
		customWidthIn: '',
		customHeightIn: '',
		// Holographic only: print with a thin unprinted holo border.
		holoBorder: true,
		// Brand Studio: the brand this design started in ('none' = Original colors).
		brandId: ''
	};
	var nextVariantId = 1;

	function escapeHtml( value ) {
		var div = document.createElement( 'div' );
		div.textContent = value == null ? '' : String( value );
		return div.innerHTML;
	}

	function formatCurrency( amount ) {
		return '$' + amount.toFixed( 2 );
	}

	/* ---------- Load ---------- */

	/*
	 * A signed-in shopper's REST calls carry the nonce. Without it REST
	 * treats the request as signed out, and WooCommerce throws away the
	 * shopper's cart session (their cookie belongs to a signed-in user),
	 * so "Edit customization" found no cart item and opened a blank
	 * designer, and the price preview left the cart out of the bulk tier.
	 */
	function signedInFetchOptions() {
		return ( yeffoprintConfigurator.privateDesign || yeffoprintConfigurator.isLoggedIn ) && yeffoprintConfigurator.nonce
			? { headers: { 'X-WP-Nonce': yeffoprintConfigurator.nonce } }
			: undefined;
	}

	function init() {
		var url = yeffoprintConfigurator.restUrl + 'templates/' + yeffoprintConfigurator.templateId + '/configurator';

		// Private customer designs are only served to their signed-in owner, and
		// YeffoWraps designs to shop managers while wraps are Coming soon: a
		// signed-in visitor sends the nonce so REST knows who they are.
		fetch( url, signedInFetchOptions() )
			.then( function ( response ) {
				if ( ! response.ok ) {
					throw new Error( 'not-ok' );
				}
				return response.json();
			} )
			.then( onSchemaLoaded )
			.catch( onLoadError );
	}

	function onLoadError() {
		statusEl.textContent = "This design couldn't be loaded. Please refresh, or browse the full gallery instead.";
		statusEl.setAttribute( 'data-state', 'error' );
		if ( skeletonEl ) {
			skeletonEl.hidden = true;
		}
		root.removeAttribute( 'data-loading' );
	}

	function onSchemaLoaded( data ) {
		schema = data;

		if ( ! schema.field_schema ) {
			schema.field_schema = [];
		}

		statusEl.hidden = true;
		if ( skeletonEl ) {
			skeletonEl.hidden = true;
		}
		layoutEl.hidden = false;
		root.removeAttribute( 'data-loading' );

		titleEl.textContent = schema.title || '';
		// YeffoWraps: "+ Add another wrap" (one row per compound, each its own wrap).
		if ( 'label' !== unitNoun() ) {
			root.classList.add( 'yp-configurator--' + unitNoun() );
			if ( addVariantButton ) {
				addVariantButton.textContent = '+ Add another ' + unitNoun();
			}
			var variantsBlurb = root.querySelector( '.yp-variants-blurb' );
			if ( variantsBlurb ) {
				variantsBlurb.textContent = 'Add another ' + unitNoun() + ' for a different compound or strength. Same design, pen and material; every ' + unitNoun() + ' in your cart counts toward the pack price.';
			}
			// Wraps open on the 3D pen; the flat view is the print layout.
			var flatTab = root.querySelector( '[data-yp-view="label"]' );
			var penTab = root.querySelector( '[data-yp-view="vial"]' );
			if ( flatTab ) {
				flatTab.textContent = 'Flat ' + unitNoun();
			}
			if ( penTab && uses3dVial() ) {
				window.setTimeout( function () { activateViewTab( penTab, false ); }, 0 );
			}
		}
		document.title = schema.title ? schema.title + ' — YeffoDesign' : document.title;

		if ( descriptionEl ) {
			descriptionEl.textContent = schema.description || '';
			descriptionEl.hidden = ! schema.description;
		}

		var params = new URLSearchParams( window.location.search );
		var editKey = params.get( 'edit' );
		var reorderRef = params.get( 'reorder' ); // "<order_id>:<item_id>"
		var savedId = params.get( 'saved' );
		var pendingToken = params.get( 'pending' );

		if ( editKey ) {
			// "Edit customization" (PROJECT_SPEC §14): rehydrates from a
			// live cart item; Add to Cart becomes an in-place update (see
			// submitAddToCart) rather than adding a second line item.
			loadExternalBatch(
				yeffoprintConfigurator.restUrl + 'cart/item/' + encodeURIComponent( editKey ),
				signedInFetchOptions() || {},
				function ( item ) {
					state.editKey = editKey;
					hydrateFromBatch( item );
				}
			);
		} else if ( reorderRef && reorderRef.indexOf( ':' ) !== -1 ) {
			// Reorder (PROJECT_SPEC §16): "restore batch into configurator,
			// then edit before purchase" — rehydrates from a past order's
			// frozen line-item snapshot, but always as a fresh Add to Cart,
			// never a one-click re-cart. Needs a logged-in request (order
			// data isn't public the way a cart session is).
			var parts = reorderRef.split( ':' );
			loadExternalBatch(
				yeffoprintConfigurator.restUrl + 'orders/' + encodeURIComponent( parts[ 0 ] ) + '/items/' + encodeURIComponent( parts[ 1 ] ),
				{ headers: { 'X-WP-Nonce': yeffoprintConfigurator.nonce } },
				hydrateFromBatch
			);
		} else if ( savedId ) {
			// Saved Designs: same rehydration path as Edit/Reorder above,
			// just sourced from a design the customer previously saved to
			// their account instead of a cart item or order.
			loadExternalBatch(
				yeffoprintConfigurator.restUrl + 'saved-designs/' + encodeURIComponent( savedId ),
				{ headers: { 'X-WP-Nonce': yeffoprintConfigurator.nonce } },
				hydrateFromBatch
			);
		} else if ( pendingToken ) {
			// Guest email-resume link (?pending={token}): durable transient
			// from class-guest-saved-design.php — works after the session
			// cookie expires.
			loadExternalBatch(
				yeffoprintConfigurator.restUrl + 'saved-designs/pending/' + encodeURIComponent( pendingToken ),
				{},
				function ( item ) {
					hydrateFromBatch( item );
					showCartStatus( 'Draft restored — keep editing, then add to cart or log in to save it under Saved Designs.', false );
				}
			);
		} else {
			applyDefaultState();
			applyBrand( pickBrand( params ) );
			finishInit();
			renderBrandBar();
		}
	}

	/* ---------- Brand Studio (My Account › Brand Studio) ---------- */

	/*
	 * window.ypBrands comes from class-brand-studio.php for signed-in
	 * customers. A fresh design starts in the active brand: ?brand=<id>
	 * (from "Shop with this brand"), else the last one picked, else the
	 * default brand. ?brand=none (Original colors) shows the template
	 * as drawn. Edit / reorder / saved designs keep their own values.
	 */
	var BRAND_KEY = 'ypActiveBrand';

	function customerBrands() {
		return window.ypBrands && Array.isArray( window.ypBrands.brands ) ? window.ypBrands.brands : [];
	}

	function pickBrand( params ) {
		var list = customerBrands();
		if ( ! list.length ) {
			return null;
		}
		var wanted = params.get( 'brand' );
		try {
			if ( wanted ) {
				window.localStorage.setItem( BRAND_KEY, wanted );
			} else {
				wanted = window.localStorage.getItem( BRAND_KEY ) || '';
			}
		} catch ( e ) {}
		if ( 'none' === wanted ) {
			state.brandId = 'none';
			return null;
		}
		var found = list.filter( function ( b ) { return b.id === wanted; } )[ 0 ];
		return found || list.filter( function ( b ) { return b.default; } )[ 0 ] || list[ 0 ];
	}

	function applyBrand( brand ) {
		if ( ! brand ) {
			return;
		}
		state.brandId = brand.id;
		var layerDone = false;
		var sets = {};
		colorChoiceFields().forEach( function ( field ) {
			var hex = '';
			if ( 'background' === field.target ) {
				hex = brand.bg;
			} else if ( 'text' === field.target ) {
				hex = brand.text;
			} else if ( ( 'layer' === field.target || 'part' === field.target ) && ! layerDone ) {
				hex = brand.accent;
				layerDone = !! hex;
			}
			if ( hex ) {
				sets[ field.id ] = String( hex ).toUpperCase();
			}
		} );
		// Colors that would hide this template's text are swapped for ones that read (label-colors.js).
		if ( window.YPLabelColors && Object.keys( sets ).length ) {
			var parts = {};
			var brandParts = [];
			colorChoiceFields().forEach( function ( field ) {
				if ( field.part ) {
					parts[ field.part ] = sets[ field.id ] || String( field.default || '' ).toUpperCase();
					if ( sets[ field.id ] ) {
						brandParts.push( field.part );
					}
				}
			} );
			var fitted = window.YPLabelColors.fit( schema, parts, brandParts );
			colorChoiceFields().forEach( function ( field ) {
				if ( field.part && fitted[ field.part ] !== parts[ field.part ] ) {
					sets[ field.id ] = fitted[ field.part ];
				}
			} );
		}
		var logo = logoField();
		var spots = logo && schema.svg && schema.svg.logos ? schema.svg.logos : [];
		var parsed = brand.logo && window.YPLogoUpload ? window.YPLogoUpload.parse( brand.logo ) : null;
		if ( logo && spots.length && parsed ) {
			var spot = spots.filter( function ( s ) { return s.key === parsed.spot; } )[ 0 ] || spots[ 0 ];
			sets[ logo.id ] = [ parsed.code, spot.key, parsed.size, parsed.color ].join( '|' ) + ( parsed.anyway ? '|anyway' : '' );
		}
		schema.field_schema.forEach( function ( field ) {
			if ( 'qr_code' === field.type && brand.qr_url && ! field.default ) {
				sets[ field.id ] = String( brand.qr_url ).slice( 0, field.max_chars || 500 );
			}
		} );
		var batch = autofillField( 'batch' );
		if ( batch && brand.lot_prefix && ! batch.default ) {
			sets[ batch.id ] = String( brand.lot_prefix ).slice( 0, batch.max_chars || 40 );
		}
		state.variants.forEach( function ( v ) {
			Object.keys( sets ).forEach( function ( id ) { v.values[ id ] = sets[ id ]; } );
		} );
		var material = ( schema.materials || [] ).filter( function ( m ) { return m.id === Number( brand.material_id ) && false !== m.in_stock; } )[ 0 ];
		if ( material ) {
			state.materialId = material.id;
		}
	}

	function renderBrandBar() {
		var list = customerBrands();
		if ( ! list.length || ! layoutEl || ! layoutEl.parentNode || state.editKey ) {
			return;
		}
		var bar = document.createElement( 'div' );
		bar.className = 'yp-brand-bar';
		var current = state.brandId || '';
		bar.innerHTML = '<label>Showing as <select data-yp-brand-pick>' +
			list.map( function ( b ) {
				return '<option value="' + escapeHtml( b.id ) + '"' + ( b.id === current ? ' selected' : '' ) + '>' + escapeHtml( b.name ) + '</option>';
			} ).join( '' ) +
			'<option value="none"' + ( 'none' === current || ! current ? ' selected' : '' ) + '>Original colors</option></select></label>' +
			( current && 'none' !== current ? '<small>Your brand colors and logo are filled in. Change anything per label.</small>' : '' ) +
			( window.ypBrands.studioUrl ? '<a href="' + escapeHtml( window.ypBrands.studioUrl ) + '">Brand Studio</a>' : '' );
		layoutEl.parentNode.insertBefore( bar, layoutEl );
		bar.querySelector( '[data-yp-brand-pick]' ).addEventListener( 'change', function ( e ) {
			var url = new URL( window.location.href );
			url.searchParams.delete( 'edit' );
			url.searchParams.delete( 'reorder' );
			url.searchParams.delete( 'saved' );
			url.searchParams.delete( 'pending' );
			url.searchParams.set( 'brand', e.target.value );
			window.location.href = url.toString();
		} );
	}

	function applyDefaultState() {
		state.sizeId = schema.sizes && schema.sizes.length ? schema.sizes[ 0 ].id : null;
		state.materialId = firstAvailableMaterialId();
		state.variants = [ createVariant() ];
	}

	/**
	 * The first in-stock material, so a fresh page load never lands on
	 * an unselectable default (direct request: out-of-stock materials
	 * stay visible but can't be chosen). Falls back to the first
	 * material regardless of stock only if every single one is out —
	 * better than leaving nothing selected at all.
	 */
	function firstAvailableMaterialId() {
		if ( ! schema.materials || ! schema.materials.length ) {
			return null;
		}
		var available = schema.materials.filter( function ( m ) { return false !== m.in_stock; } );
		return ( available.length ? available[ 0 ] : schema.materials[ 0 ] ).id;
	}

	function hydrateFromBatch( item ) {
		state.sizeId = item.size_id ? parseInt( item.size_id, 10 ) : null;
		state.customWidthIn = item.custom_width_in ? String( item.custom_width_in ) : '';
		state.customHeightIn = item.custom_height_in ? String( item.custom_height_in ) : '';
		state.materialId = item.material_id ? parseInt( item.material_id, 10 ) : null;
		state.holoBorder = 'no' !== item.holo_border;
		state.variants = item.variants.map( function ( variant ) {
			var values = variant.values || {};
			// A design saved before this template had color choices (or
			// before one was added) starts on each choice's own color.
			colorChoiceFields().forEach( function ( field ) {
				if ( ! values[ field.id ] ) {
					values[ field.id ] = field.default;
				}
			} );
			return {
				id: nextVariantId++,
				quantity: variant.quantity || 1,
				values: values
			};
		} );
	}

	function loadExternalBatch( url, fetchOptions, onSuccess ) {
		fetch( url, fetchOptions )
			.then( function ( response ) {
				return response.ok ? response.json() : null;
			} )
			.then( function ( item ) {
				if ( item && parseInt( item.template_id, 10 ) === schema.id && Array.isArray( item.variants ) && item.variants.length ) {
					onSuccess( item );
				} else {
					applyDefaultState();
				}
				finishInit();
			} )
			.catch( function () {
				applyDefaultState();
				finishInit();
			} );
	}

	function finishInit() {
		renderSizeOptions();
		renderMaterialOptions();
		renderDoseTip();
		renderFieldInputStructure();
		renderColorChoices();
		renderQuantityControl();
		renderVariantCards();
		renderStage();
		renameVialTab();
		renderSummary();
		mountProofConfirm();

		setupStickyBar();

		if ( state.editKey ) {
			addToCartButtons.forEach( function ( button ) {
				button.textContent = 'Update Cart';
			} );
		}
	}

	/**
	 * Mobile only: pin the sticky Save/Add to Cart bar once the
	 * configurator is ready, since the in-panel buttons are hidden there
	 * (configurator.css). Desktop never shows it — direct report: it
	 * showed up as a second Save/Add to Cart row at the bottom of the
	 * page, duplicating the buttons already in the form.
	 */
	function setupStickyBar() {
		if ( ! stickyBar ) {
			return;
		}

		var desktopMq = window.matchMedia( '(min-width: 961px)' );

		function sync() {
			stickyBar.hidden = desktopMq.matches;
			document.body.classList.toggle( 'yp-has-sticky-bar', ! stickyBar.hidden );
		}

		sync();

		if ( typeof desktopMq.addEventListener === 'function' ) {
			desktopMq.addEventListener( 'change', sync );
		} else if ( typeof desktopMq.addListener === 'function' ) {
			desktopMq.addListener( sync );
		}
	}

	/* "label", or "wrap" on YeffoWraps pen wrap designs (schema.unit_noun). */
	function unitNoun() {
		return ( schema && schema.unit_noun ) || 'label';
	}

	function unitTitle() {
		var n = unitNoun();
		return n.charAt( 0 ).toUpperCase() + n.slice( 1 );
	}

	function createVariant() {
		var values = {};

		schema.field_schema.forEach( function ( field ) {
			values[ field.id ] = ( field.default || '' ).slice( 0, field.max_chars );
		} );
		// The batch's logo goes on every label, new ones too.
		var logo = logoField();
		if ( logo && state.variants && state.variants[ 0 ] ) {
			values[ logo.id ] = state.variants[ 0 ].values[ logo.id ] || '';
		}

		return {
			id: nextVariantId++,
			quantity: schema.quantity_presets && schema.quantity_presets.length ? schema.quantity_presets[ 0 ] : 10,
			values: values
		};
	}

	function activeVariant() {
		return state.variants[ state.activeVariantIndex ];
	}

	/* ---------- Reconstitution / dose tip ---------- */

	/*
	 * Direct request: recommend customers print their reconstitution
	 * volume and dose on the label, "especially on the pen labels". Shown
	 * on peptide templates (Product Type "Peptide & Vial Labels" or "Pen
	 * Labels", or any template offering the Pen size); the Pen size itself gets a louder
	 * version, since a pen is dialed by units every time it's used.
	 * Points at the template's own notes-style field when it has one —
	 * that's the free-text field that prints on the label.
	 */
	var DOSE_TIP_EXAMPLE = '2 mL BAC \u00b7 250 mcg = 10 units';

	function isPenSize( size ) {
		return !! size && 'pen' === size.slug;
	}

	function showsDoseTip() {
		var types = schema.product_types || [];
		return types.indexOf( 'peptide-vial-labels' ) !== -1
			|| types.indexOf( 'pen-labels' ) !== -1
			|| ( schema.sizes || [] ).some( isPenSize );
	}

	// "Extra Text on Label" (YeffoPrint_Field_Schema::EXTRA_TEXT_ID): prints in the design's note spot.
	var EXTRA_TEXT_ID = 'extra-text';

	function extraTextField() {
		return schema.field_schema.filter( function ( field ) { return EXTRA_TEXT_ID === field.id; } )[ 0 ] || null;
	}

	function doseNotesField() {
		return extraTextField() || schema.field_schema.filter( function ( field ) {
			return ( 'text' === field.type || 'textarea' === field.type ) && /note/i.test( field.label );
		} )[ 0 ] || null;
	}

	function renderDoseTip() {
		if ( ! doseTipEl ) {
			return;
		}
		if ( ! showsDoseTip() ) {
			doseTipEl.hidden = true;
			return;
		}

		var size = ( schema.sizes || [] ).filter( function ( s ) { return s.id === state.sizeId; } )[ 0 ];
		var isPen = isPenSize( size );
		var notesField = doseNotesField();

		var heading = isPen
			? 'Pen labels: print your mixing and dose info.'
			: 'Tip: add your reconstitution volume and dose.';
		var body = isPen
			? ' A pen gets dialed by units every time, so put how much BAC water went in and what a dose measures right on the label.'
			: ' Printing how the vial was mixed and what a dose measures saves guesswork later.';
		var where = notesField && fieldFitsSize( notesField )
			? ' Add it in the <strong>' + escapeHtml( notesField.label ) + '</strong> field, like <em>' + escapeHtml( DOSE_TIP_EXAMPLE ) + '</em>.'
			: ' For example: <em>' + escapeHtml( DOSE_TIP_EXAMPLE ) + '</em>.';
		var calculatorLink = yeffoprintConfigurator.calculatorUrl
			? '<a class="yp-form-redirect-notice__cta" href="' + escapeHtml( yeffoprintConfigurator.calculatorUrl ) + '" target="_blank" rel="noopener">Work it out with our Reconstitution Calculator &rarr;</a>'
			: '';

		doseTipEl.className = 'yp-form-redirect-notice yp-dose-tip' + ( isPen ? ' is-pen' : '' );
		doseTipEl.setAttribute( 'role', 'note' );
		doseTipEl.innerHTML =
			'<span class="yp-form-redirect-notice__icon" aria-hidden="true">' + ( isPen ? '!' : 'i' ) + '</span>' +
			'<div class="yp-form-redirect-notice__body">' +
				'<p><strong>' + heading + '</strong>' + body + where + '</p>' +
				calculatorLink +
			'</div>';
		doseTipEl.hidden = false;
	}

	/* ---------- Size / Material selectors ---------- */

	/**
	 * Direct request: size cards "in an image" — each label drawn to
	 * scale with its dimensions, all on one shared scale so the sizes
	 * compare honestly — and materials shown as the material itself
	 * with a shimmer on the foil finishes. Markup lives in
	 * label-pickers.js, shared with the custom label form.
	 */
	var SIZE_BOX_W = 96;
	var SIZE_BOX_H = 54;
	var sizeCaptionEl = null;

	function cornerIsRounded() {
		var cornerField = schema.field_schema.filter( function ( field ) { return 'corner_style' === field.type; } )[ 0 ];
		return !! cornerField && state.variants.length > 0 && 'rounded' === activeVariant().values[ cornerField.id ];
	}

	function renderSizeOptions() {
		var pickers = window.YPLabelPickers;
		var scale = pickers.groupScale( schema.sizes, SIZE_BOX_W, SIZE_BOX_H );
		var rounded = cornerIsRounded();

		sizeOptionsEl.classList.remove( 'yp-option-group' );
		sizeOptionsEl.classList.add( 'yp-size-cards' );
		sizeOptionsEl.innerHTML = schema.sizes.map( function ( size ) {
			return pickers.sizeCardHtml( size, { scale: scale, boxW: SIZE_BOX_W, boxH: SIZE_BOX_H, selected: size.id === state.sizeId, rounded: rounded } );
		} ).join( '' ) || '<p class="description">No compatible sizes configured yet.</p>';

		sizeOptionsEl.querySelectorAll( '[data-option-id]' ).forEach( function ( button ) {
			button.addEventListener( 'click', function () {
				var svgBefore = usesSvg() ? activeSvg() : null;
				state.sizeId = parseInt( button.getAttribute( 'data-option-id' ), 10 );
				updateSelectedPill( sizeOptionsEl, state.sizeId );
				if ( svgBefore && svgBefore !== activeSvg() ) {
					// Switched between the label and the Vial Box layout.
					renderStage();
				}
				applyStageShape();
				syncFieldsToSize();
				renderSizeCaption();
				renderDoseTip();
				syncVial3d();
				renderSummary();
			} );
		} );

		renderSizeCaption();
	}

	function selectedSize() {
		return ( schema.sizes || [] ).filter( function ( s ) { return s.id === state.sizeId; } )[ 0 ];
	}

	/** True when the picked Size has no print dimensions ("Custom"), so the customer types their own. */
	function needsCustomSize() {
		var size = selectedSize();
		return !! size && ! window.YPLabelPickers.hasDimensions( size );
	}

	function customSizeValid() {
		var w = parseFloat( state.customWidthIn );
		var h = parseFloat( state.customHeightIn );
		return w >= 0.25 && w <= 24 && h >= 0.25 && h <= 24;
	}

	var customSizeEl = null;

	/**
	 * Width/height boxes under the size cards when a no-dimensions Size
	 * ("Custom") is picked. Direct report: "there's a custom size option
	 * for the templates, but nowhere for them to enter the size they
	 * need." Sent with Add to Cart (cart/add validates and stores it).
	 */
	function renderCustomSize() {
		if ( ! customSizeEl ) {
			customSizeEl = document.createElement( 'div' );
			customSizeEl.className = 'yp-custom-size';
			customSizeEl.innerHTML =
				'<p class="yp-custom-size__title">Enter your label size</p>' +
				'<div class="yp-custom-size__row">' +
					'<label class="yp-custom-size__field"><span>Width</span><span class="yp-custom-size__input"><input type="number" inputmode="decimal" min="0.25" max="24" step="0.05" placeholder="2.00" data-yp-custom-width /><em>in</em></span></label>' +
					'<span class="yp-custom-size__x" aria-hidden="true">×</span>' +
					'<label class="yp-custom-size__field"><span>Height</span><span class="yp-custom-size__input"><input type="number" inputmode="decimal" min="0.25" max="24" step="0.05" placeholder="1.00" data-yp-custom-height /><em>in</em></span></label>' +
				'</div>' +
				'<p class="yp-custom-size__hint">Measure the area you want the label to cover. We’ll confirm the fit before printing.</p>';
			( sizeCaptionEl || sizeOptionsEl ).insertAdjacentElement( 'afterend', customSizeEl );

			var widthInput = customSizeEl.querySelector( '[data-yp-custom-width]' );
			var heightInput = customSizeEl.querySelector( '[data-yp-custom-height]' );
			widthInput.addEventListener( 'input', function () {
				state.customWidthIn = widthInput.value;
				customSizeEl.classList.remove( 'is-invalid' );
				syncVial3d();
			} );
			heightInput.addEventListener( 'input', function () {
				state.customHeightIn = heightInput.value;
				customSizeEl.classList.remove( 'is-invalid' );
				syncVial3d();
			} );
		}

		customSizeEl.hidden = ! needsCustomSize();
		customSizeEl.querySelector( '[data-yp-custom-width]' ).value = state.customWidthIn;
		customSizeEl.querySelector( '[data-yp-custom-height]' ).value = state.customHeightIn;
	}

	/** "Label size: 1.77″ × 0.83″ · 45 × 21 mm · rounded corners" under the cards. */
	function renderSizeCaption() {
		if ( ! sizeCaptionEl ) {
			sizeCaptionEl = document.createElement( 'p' );
			sizeCaptionEl.className = 'yp-size-caption';
			sizeOptionsEl.parentNode.insertBefore( sizeCaptionEl, sizeOptionsEl.nextSibling );
		}

		renderCustomSize();

		var pickers = window.YPLabelPickers;
		var size = selectedSize();
		if ( ! size || ! pickers.hasDimensions( size ) ) {
			sizeCaptionEl.hidden = true;
			return;
		}

		sizeCaptionEl.hidden = false;
		if ( pickers.isCircle( size ) ) {
			sizeCaptionEl.innerHTML =
				'Label size: <strong>' + pickers.inches( size.print_width_mm ) + ' circle</strong>' +
				' · ' + Math.round( size.print_width_mm * 10 ) / 10 + ' mm across · shown to scale';
			return;
		}

		var hasCornerField = schema.field_schema.some( function ( field ) { return 'corner_style' === field.type; } );
		sizeCaptionEl.innerHTML =
			'Label size: <strong>' + pickers.inches( size.print_width_mm ) + ' × ' + pickers.inches( size.print_height_mm ) + '</strong>' +
			' · ' + Math.round( size.print_width_mm * 10 ) / 10 + ' × ' + Math.round( size.print_height_mm * 10 ) / 10 + ' mm' +
			( hasCornerField ? ' · ' + ( cornerIsRounded() ? 'rounded' : 'squared' ) + ' corners' : '' ) +
			' · shown to scale';
	}

	function renderMaterialOptions() {
		var pickers = window.YPLabelPickers;

		materialOptionsEl.classList.remove( 'yp-option-group' );
		materialOptionsEl.classList.add( 'yp-material-cards' );
		materialOptionsEl.innerHTML = schema.materials.map( function ( material ) {
			return pickers.materialCardHtml( material, { selected: material.id === state.materialId } );
		} ).join( '' ) || '<p class="description">No compatible materials configured yet.</p>';

		materialOptionsEl.querySelectorAll( '[data-option-id]' ).forEach( function ( button ) {
			button.addEventListener( 'click', function () {
				state.materialId = parseInt( button.getAttribute( 'data-option-id' ), 10 );
				updateSelectedPill( materialOptionsEl, state.materialId );
				renderHolo();
				if ( usesSvg() ) {
					applyStageFinish();
				}
				syncVial3d();
				renderSummary();
			} );
		} );
		renderHolo();
	}

	function selectedMaterial() {
		return ( schema.materials || [] ).filter( function ( m ) { return m.id === state.materialId; } )[ 0 ] || null;
	}

	function holoSelected() {
		return window.YPLabelPickers.isHolographic( selectedMaterial() );
	}

	/** The "Worth the extra day" note and the border question, only while Holographic is picked. */
	function renderHolo() {
		if ( ! holoEl ) {
			return;
		}
		var pickers = window.YPLabelPickers;
		if ( ! holoSelected() ) {
			holoEl.hidden = true;
			holoEl.innerHTML = '';
			return;
		}
		holoEl.hidden = false;
		holoEl.innerHTML = pickers.holoNoticeHtml() + pickers.holoBorderHtml( state.holoBorder );
		holoEl.querySelectorAll( '[data-holo-border]' ).forEach( function ( button ) {
			button.addEventListener( 'click', function () {
				state.holoBorder = 'yes' === button.getAttribute( 'data-holo-border' );
				renderHolo();
			} );
		} );
	}

	function updateSelectedPill( container, selectedId ) {
		container.querySelectorAll( '[data-option-id]' ).forEach( function ( button ) {
			var isSelected = parseInt( button.getAttribute( 'data-option-id' ), 10 ) === selectedId;
			button.classList.toggle( 'is-selected', isSelected );
			button.setAttribute( 'aria-checked', isSelected ? 'true' : 'false' );
		} );
	}

	/* ---------- Customization fields ---------- */

	/**
	 * Corner Finish as two picture cards (squared / rounded outline)
	 * instead of text pills plus a "?" diagram — the drawing *is* the
	 * explanation, so no tooltip is needed for this type any more.
	 */
	var CORNER_STYLE_HINTS = { squared: 'Sharp 90° corners', rounded: 'Soft, peel-friendly' };

	function cornerStyleOptionsHtml( field, value ) {
		return (
			'<div class="yp-corner-cards yp-corner-style-options" role="radiogroup" aria-labelledby="yp-field-label-' + field.id + '" data-field-id="' + field.id + '">' +
				Object.keys( CORNER_STYLE_OPTIONS ).map( function ( key ) {
					var isSelected = key === value;
					return (
						'<button type="button" role="radio" aria-checked="' + ( isSelected ? 'true' : 'false' ) + '" class="yp-corner-card' + ( isSelected ? ' is-selected' : '' ) + '" data-corner-value="' + key + '">' +
							'<svg width="40" height="28" viewBox="0 0 40 28" aria-hidden="true" focusable="false"><rect x="1" y="1" width="38" height="26" rx="' + ( 'rounded' === key ? 6 : 0 ) + '"/></svg>' +
							'<span><strong>' + CORNER_STYLE_OPTIONS[ key ] + '</strong><small>' + ( CORNER_STYLE_HINTS[ key ] || '' ) + '</small></span>' +
						'</button>'
					);
				} ).join( '' ) +
			'</div>'
		);
	}

	/**
	 * Yes / No field (e.g. Research Use Only) as two pills. Reuses the
	 * corner cards' classes and data-corner-value hook, so the same click
	 * and sync code drives it.
	 */
	var YES_NO_LABELS = { yes: 'Yes', no: 'No' };

	function yesNoOptionsHtml( field, value ) {
		return (
			'<div class="yp-corner-cards yp-corner-style-options yp-yesno-options" role="radiogroup" aria-labelledby="yp-field-label-' + field.id + '" data-field-id="' + field.id + '">' +
				[ 'yes', 'no' ].map( function ( key ) {
					var isSelected = key === value;
					return '<button type="button" role="radio" aria-checked="' + ( isSelected ? 'true' : 'false' ) + '" class="yp-corner-card yp-yesno-card' + ( isSelected ? ' is-selected' : '' ) + '" data-corner-value="' + key + '"><span><strong>' + YES_NO_LABELS[ key ] + '</strong></span></button>';
				} ).join( '' ) +
			'</div>'
		);
	}

	/**
	 * Color as a row of preset dots plus a "pick any color" wheel. The
	 * real value still lives on the native color input (inside the
	 * wheel), so every existing read/sync path is unchanged — a dot just
	 * sets that input and fires its `input` event.
	 */
	var COLOR_PRESETS = [ '#141414', '#FFFFFF', '#0D1B4C', '#00AEEF', '#EC008C', '#1F7A4D', '#B8862B', '#7A1F2B' ];

	function colorOptionsHtml( field ) {
		return (
			'<div class="yp-color-options" data-color-group="' + field.id + '">' +
				COLOR_PRESETS.map( function ( hex ) {
					return '<button type="button" class="yp-color-dot" style="background:' + hex + '" data-color-value="' + hex + '" aria-label="' + hex + '" aria-pressed="false"></button>';
				} ).join( '' ) +
				'<label class="yp-color-any" title="Pick any color"><span class="screen-reader-text">Pick any color</span>' +
					'<input type="color" data-field-id="' + field.id + '" class="yp-field__color-input" />' +
				'</label>' +
				'<span class="yp-color-hex" data-color-hex="' + field.id + '"></span>' +
			'</div>'
		);
	}

	function syncColorGroup( fieldId ) {
		var group = fieldInputsEl.querySelector( '[data-color-group="' + fieldId + '"]' );
		if ( ! group ) {
			return;
		}
		var value = ( activeVariant().values[ fieldId ] || '' ).toUpperCase();
		var matchedPreset = false;
		group.querySelectorAll( '[data-color-value]' ).forEach( function ( dot ) {
			var on = dot.getAttribute( 'data-color-value' ) === value;
			matchedPreset = matchedPreset || on;
			dot.classList.toggle( 'is-selected', on );
			dot.setAttribute( 'aria-pressed', on ? 'true' : 'false' );
		} );
		group.querySelector( '.yp-color-any' ).classList.toggle( 'is-selected', !! value && ! matchedPreset );
		group.querySelector( '[data-color-hex]' ).textContent = value;
	}

	/** One field's markup (label row, optional tooltip, control). */
	function fieldHtml( field ) {
		var control;
		var value = ( activeVariant().values[ field.id ] ) || '';
		var isWide = true;
		if ( 'color' === field.type ) {
			control = colorOptionsHtml( field );
		} else if ( 'qr_code' === field.type ) {
			control = '<input type="url" placeholder="https://" data-field-id="' + field.id + '" maxlength="' + field.max_chars + '" class="widefat" />';
		} else if ( 'textarea' === field.type || field.multiline ) {
			control = '<textarea data-field-id="' + field.id + '" maxlength="' + field.max_chars + '" rows="' + ( field.max_chars > 200 ? 4 : 2 ) + '" class="widefat"' +
				( field.example || ( showsDoseTip() && field === doseNotesField() )
					? ' placeholder="e.g. ' + escapeHtml( field.example || DOSE_TIP_EXAMPLE ).replace( /"/g, '&quot;' ) + '"'
					: '' ) + '></textarea>';
		} else if ( 'choice' === field.type ) {
			control = '<select id="yp-field-' + field.id + '" data-field-id="' + field.id + '" class="widefat"><option value="">None</option>' +
				( field.options || [] ).map( function ( option ) {
					return '<option value="' + escapeHtml( option ).replace( /"/g, '&quot;' ) + '">' + escapeHtml( option ) + '</option>';
				} ).join( '' ) + '</select>';
		} else if ( 'corner_style' === field.type ) {
			control = cornerStyleOptionsHtml( field, value );
		} else if ( 'yes_no' === field.type ) {
			control = yesNoOptionsHtml( field, value || field.default || 'no' );
			isWide = false;
		} else {
			var placeholder = showsDoseTip() && field === doseNotesField()
				? ' placeholder="e.g. ' + escapeHtml( DOSE_TIP_EXAMPLE ) + '"'
				: ( field.example ? ' placeholder="e.g. ' + escapeHtml( field.example ).replace( /"/g, '&quot;' ) + '"' : '' );
			control = '<input type="text" data-field-id="' + field.id + '" maxlength="' + field.max_chars + '" class="widefat"' + placeholder + ' />';
			// Short single-line text sits two to a row; a long one (a
			// notes-style field) keeps the full width.
			isWide = field.max_chars > 60;
		}

		// Extra text prints and Design Notes don't, so they say so up front, not behind a "?".
		var showsHelp = 'textarea' === field.type && !! field.admin_description;
		var hasTooltip = !! field.admin_description && ! showsHelp;
		var tooltip = hasTooltip
			? ' <button type="button" class="yp-field__tooltip-trigger" data-tooltip-trigger="' + field.id + '" aria-expanded="false" aria-controls="yp-field-tooltip-' + field.id + '" aria-label="More info about ' + escapeHtml( field.label ) + '">?</button>'
			: '';
		// Groups of buttons aren't labelable by <label for>, so they get a
		// plain labelled heading (radiogroup aria-labelledby) instead.
		var isGroup = 'color' === field.type || 'corner_style' === field.type || 'yes_no' === field.type;
		var labelText = escapeHtml( field.label ) + ( field.required ? ' *' : '' );

		return (
			'<div class="yp-field' + ( isWide ? ' yp-field--wide' : '' ) + '">' +
				'<div class="yp-field__label-row">' +
					( isGroup
						? '<span class="yp-field__label" id="yp-field-label-' + field.id + '">' + labelText + tooltip + '</span>'
						: '<label for="yp-field-' + field.id + '">' + labelText + tooltip + '</label>' ) +
					( isGroup || 'choice' === field.type ? '' : '<span class="yp-field__counter" data-counter-for="' + field.id + '"></span>' ) +
				'</div>' +
				( hasTooltip
					? '<div class="yp-field__tooltip" id="yp-field-tooltip-' + field.id + '" hidden><p>' + escapeHtml( field.admin_description ) + '</p></div>'
					: '' ) +
				( showsHelp || EXTRA_TEXT_ID === field.id ? '<p class="yp-field__help" id="yp-field-help-' + field.id + '">' + escapeHtml( field.admin_description ) + '</p>' : '' ) +
				control.replace( '<textarea', '<textarea id="yp-field-' + field.id + '"' + ( showsHelp ? ' aria-describedby="yp-field-help-' + field.id + '"' : '' ) ).replace( '<input', '<input id="yp-field-' + field.id + '"' ) +
				( field.times ? '<p class="yp-field__vial-total" data-yp-vial-total aria-live="polite"></p>' : '' ) +
				autofillToggleHtml( field ) +
				autofillPanelHtml( field ) +
			'</div>'
		);
	}

	/* ---------- Customer logo (direct request 2026-12-10) ---------- */

	function logoField() {
		return schema.field_schema.filter( function ( field ) { return 'logo' === field.type; } )[ 0 ] || null;
	}

	function logoUrl( code ) {
		return window.YPLogoUpload ? window.YPLogoUpload.url( code ) : yeffoprintConfigurator.restUrl + 'logo-files/' + code;
	}

	/**
	 * One logo for the whole batch: the box sits under the label fields
	 * and its value goes on every label. Spots come from the template's
	 * SVG (logo-<spot> rectangles); one the QR code is using is greyed.
	 */
	function mountLogoPanel() {
		var field = logoField();
		var spots = field && schema.svg && schema.svg.logos ? schema.svg.logos : [];
		logoPanel = null;
		if ( ! field || ! spots.length || ! window.YPLogoUpload ) {
			return;
		}
		var host = document.createElement( 'div' );
		host.className = 'yp-field yp-field--wide yp-logo-host';
		fieldInputsEl.appendChild( host );
		window.YPLogoUpload.setRestUrl( yeffoprintConfigurator.restUrl );
		logoPanel = window.YPLogoUpload.panel( host, {
			restUrl: yeffoprintConfigurator.restUrl,
			nonce: yeffoprintConfigurator.nonce,
			loggedIn: !! yeffoprintConfigurator.isLoggedIn,
			spots: spots,
			value: activeVariant() ? activeVariant().values[ field.id ] || '' : '',
			blocked: function () {
				var out = {};
				var live = svgLabel && svgLabel.logoSpots ? svgLabel.logoSpots() : [];
				live.forEach( function ( spot ) { out[ spot.key ] = spot.blocked; } );
				return out;
			},
			dpi: logoDpi,
			onChange: function ( value ) {
				state.variants.forEach( function ( v ) { v.values[ field.id ] = value; } );
				updateStageField( field.id );
				updateActiveVariantCardSummary();
			}
		} );
	}

	/** Print resolution of a pxW × pxH logo in a spot at a size, or null when the label size isn't known. */
	function logoDpi( spotKey, size, pxW, pxH ) {
		var label = selectedSize();
		var widthMm = label && label.print_width_mm > 0 ? label.print_width_mm : ( needsCustomSize() && parseFloat( state.customWidthIn ) > 0 ? parseFloat( state.customWidthIn ) * 25.4 : 0 );
		var svg = svgLabel && svgLabel.svg;
		var rect = svg ? svg.querySelector( '[data-yp-logo="' + spotKey + '"]' ) : null;
		var vb = svg ? ( svg.getAttribute( 'viewBox' ) || '' ).split( /[\s,]+/ ).map( Number ) : [];
		if ( ! widthMm || ! rect || vb.length !== 4 || ! vb[ 2 ] || ! pxW || ! pxH ) {
			return null;
		}
		var k = { s: 0.7, m: 0.85, l: 1 }[ size ] || 1;
		var boxW = ( parseFloat( rect.getAttribute( 'width' ) ) || 0 ) * k;
		var boxH = ( parseFloat( rect.getAttribute( 'height' ) ) || 0 ) * k;
		var drawnW = Math.min( boxW, boxH * pxW / pxH );
		var inches = drawnW / vb[ 2 ] * widthMm / 25.4;
		return inches > 0 ? pxW / inches : null;
	}

	/**
	 * Every Template shares one global field set now (admin → Label
	 * Fields), so the section is laid out once for all of them:
	 * required fields first under "On the label", the rest under
	 * "Optional details", each keeping the admin's own order.
	 */
	function renderFieldInputStructure() {
		var vial = vialStrength();
		var labelFields = schema.field_schema.filter( function ( field ) {
			return 'color_choice' !== field.type && 'logo' !== field.type && ! ( vial && field === vial.per );
		} ).map( function ( field ) {
			// The strength of each mL is typed where Strength was; the total is worked out.
			return vial && field === vial.total ? Object.assign( {}, vial.per, { required: true } ) : field;
		} );
		var required = labelFields.filter( function ( field ) { return field.required; } );
		var optional = labelFields.filter( function ( field ) { return ! field.required && ! field.own; } );
		// Wording only this template has (ingredients, storage…).
		var own = labelFields.filter( function ( field ) { return ! field.required && field.own && ! field.more; } );
		// Already filled in, and long: closed until someone wants to change it.
		var more = labelFields.filter( function ( field ) { return ! field.required && field.more; } );
		var showTitles = required.length > 0 && optional.length > 0;

		function groupHtml( title, fields ) {
			if ( ! fields.length ) {
				return '';
			}
			return ( showTitles ? '<p class="yp-field-group__title">' + title + '</p>' : '' ) +
				'<div class="yp-field-grid">' + fields.map( fieldHtml ).join( '' ) + '</div>';
		}

		function wordingHtml( fields ) {
			return fields.length
				? '<details class="yp-wording"><summary><span class="yp-wording__title">Edit the label wording</span>' +
					'<span class="yp-wording__hint">Already filled in: ' + escapeHtml( fields.filter( function ( field ) { return field.default; } ).map( function ( field ) { return field.label.charAt( 0 ).toLowerCase() + field.label.slice( 1 ); } ).join( ', ' ) ) + '. Check it matches your product.</span></summary>' +
					'<div class="yp-field-grid">' + fields.map( fieldHtml ).join( '' ) + '</div></details>'
				: '';
		}

		fieldInputsEl.innerHTML = ( groupHtml( 'On the label', required ) + groupHtml( 'More on this label', own ) + wordingHtml( more ) + groupHtml( 'Optional details', optional ) ) ||
			'<p class="description">This design has no customization fields.</p>';
		mountLogoPanel();

		fieldInputsEl.querySelectorAll( '[data-tooltip-trigger]' ).forEach( function ( button ) {
			button.addEventListener( 'click', function () {
				var tooltipEl = document.getElementById( 'yp-field-tooltip-' + button.getAttribute( 'data-tooltip-trigger' ) );
				if ( ! tooltipEl ) {
					return;
				}
				var isOpen = ! tooltipEl.hidden;
				tooltipEl.hidden = isOpen;
				button.setAttribute( 'aria-expanded', isOpen ? 'false' : 'true' );
			} );
		} );

		fieldInputsEl.querySelectorAll( '[data-field-id]' ).forEach( function ( input ) {
			input.addEventListener( 'input', function () {
				var fieldId = input.getAttribute( 'data-field-id' );
				if ( vial && fieldId === vial.per.id ) {
					typeVialStrength( input.value );
				} else {
					activeVariant().values[ fieldId ] = input.value;
				}
				autofillTyped( fieldId, input.value );
				updateCounter( fieldId );
				syncColorGroup( fieldId );
				updateStageField( fieldId );
				updateActiveVariantCardSummary();
			} );
		} );

		fieldInputsEl.querySelectorAll( '[data-color-value]' ).forEach( function ( dot ) {
			dot.addEventListener( 'click', function () {
				var input = dot.closest( '[data-color-group]' ).querySelector( 'input[type="color"]' );
				input.value = dot.getAttribute( 'data-color-value' ).toLowerCase();
				input.dispatchEvent( new Event( 'input', { bubbles: true } ) );
			} );
		} );

		fieldInputsEl.querySelectorAll( '.yp-corner-style-options' ).forEach( function ( group ) {
			var fieldId = group.getAttribute( 'data-field-id' );
			group.querySelectorAll( '[data-corner-value]' ).forEach( function ( button ) {
				button.addEventListener( 'click', function () {
					activeVariant().values[ fieldId ] = button.getAttribute( 'data-corner-value' );
					syncCornerStyleGroup( group, fieldId );
					if ( group.classList.contains( 'yp-yesno-options' ) ) {
						updateStageField( fieldId );
					}
					renderSizeOptions();
					updateActiveVariantCardSummary();
				} );
			} );
		} );

		attachCompoundCheck();
		bindAutofill();
		syncFieldValuesToActiveVariant();
		syncFieldsToSize();
	}

	/* ---------- Strength per mL (vial-strength.js) ---------- */

	/** { per, total } on a label that works out the whole vial's strength, else null. */
	function vialStrength() {
		return window.YPVialStrength ? window.YPVialStrength.fields( schema.field_schema ) : null;
	}

	function typeVialStrength( text ) {
		var values = activeVariant().values;
		window.YPVialStrength.apply( schema.field_schema, values, text );
		// The ingredients line opens with the same amount.
		schema.field_schema.forEach( function ( field ) {
			var input = field.amount ? fieldInputsEl.querySelector( '[data-field-id="' + field.id + '"]' ) : null;
			if ( input ) {
				input.value = values[ field.id ] || '';
				updateCounter( field.id );
			}
		} );
		syncVialStrengthHint();
	}

	function syncVialStrengthHint() {
		var vial = vialStrength();
		var hint = vial && fieldInputsEl.querySelector( '[data-yp-vial-total]' );
		if ( ! hint ) {
			return;
		}
		var values = activeVariant().values;
		var per = values[ vial.per.id ];
		var total = values[ vial.total.id ];
		hint.textContent = per
			? 'Prints as ' + total + ' (' + per + ')'
			: ( total ? 'Prints as typed: ' + total : 'Type the strength in each mL. We work out the total for the ' + vial.per.times + ' mL vial.' );
	}

	/* ---------- Batch numbers + expiration dates, filled for you ---------- */

	/*
	 * Designer idea F (direct request): beside Batch Number and
	 * Expiration Date, "Fill for me" sets a rule once and every batch
	 * label gets its value: the same on all, counting up (per label
	 * design, or per printed label as a range like "A-001 to A-020"),
	 * or an expiration N months from today. The rule writes plain
	 * values into each label, so cart, order and production are
	 * unchanged; it re-runs whenever labels are added, removed,
	 * pasted or change quantity.
	 */
	var autofill = {
		batch: { mode: 'each', value: '', start: 'A-001', step: 1, per: 'design' },
		exp: { mode: 'each', value: '', months: 24, format: 'MM/YYYY' }
	};
	var AUTOFILL_MODES = {
		batch: [ [ 'each', 'Type each' ], [ 'same', 'Same on all' ], [ 'count', 'Count up' ] ],
		exp: [ [ 'each', 'Type each' ], [ 'same', 'Same on all' ], [ 'months', 'From today' ] ]
	};
	var EXP_FORMATS = [ 'MM/YYYY', 'MM/YY', 'Mon YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD' ];
	var MONTH_NAMES = [ 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec' ];

	/** 'batch' / 'exp' for the shared field set's Batch Number and Expiration Date. */
	function autofillKind( field ) {
		if ( ! field || 'text' !== field.type ) {
			return '';
		}
		if ( /batch|lot/i.test( field.label ) ) {
			return 'batch';
		}
		return /exp/i.test( field.label ) ? 'exp' : '';
	}

	function autofillField( kind ) {
		return schema.field_schema.filter( function ( field ) { return autofillKind( field ) === kind; } )[ 0 ] || null;
	}

	function pad( n, width ) {
		var s = String( n );
		while ( s.length < width ) {
			s = '0' + s;
		}
		return s;
	}

	/** "A-001" → { prefix: 'A-', number: 1, width: 3, suffix: '' }, or null without a number. */
	function splitBatch( start ) {
		var m = /^(.*?)(\d+)(\D*)$/.exec( String( start || '' ).trim() );
		return m ? { prefix: m[ 1 ], number: parseInt( m[ 2 ], 10 ), width: m[ 2 ].length, suffix: m[ 3 ] } : null;
	}

	function batchAt( parts, n ) {
		return parts.prefix + pad( n, parts.width ) + parts.suffix;
	}

	function expirationDate( months, format ) {
		var now = new Date();
		var d = new Date( now.getFullYear(), now.getMonth() + months, 1 );
		var lastDay = new Date( d.getFullYear(), d.getMonth() + 1, 0 ).getDate();
		d.setDate( Math.min( now.getDate(), lastDay ) );
		var mm = pad( d.getMonth() + 1, 2 );
		var dd = pad( d.getDate(), 2 );
		var yyyy = String( d.getFullYear() );
		switch ( format ) {
			case 'MM/YY': return mm + '/' + yyyy.slice( 2 );
			case 'Mon YYYY': return MONTH_NAMES[ d.getMonth() ] + ' ' + yyyy;
			case 'MM/DD/YYYY': return mm + '/' + dd + '/' + yyyy;
			case 'YYYY-MM-DD': return yyyy + '-' + mm + '-' + dd;
			default: return mm + '/' + yyyy;
		}
	}

	/** Writes each rule's values into every batch label. */
	function applyAutofill() {
		var batchField = autofillField( 'batch' );
		var expField = autofillField( 'exp' );
		var rule = autofill.batch;

		if ( batchField && 'same' === rule.mode ) {
			state.variants.forEach( function ( v ) { v.values[ batchField.id ] = rule.value; } );
		} else if ( batchField && 'count' === rule.mode ) {
			var parts = splitBatch( rule.start );
			var step = Math.max( 1, parseInt( rule.step, 10 ) || 1 );
			if ( parts ) {
				var n = parts.number;
				state.variants.forEach( function ( v ) {
					if ( 'printed' === rule.per && v.quantity > 1 ) {
						var last = n + ( v.quantity - 1 ) * step;
						v.values[ batchField.id ] = batchAt( parts, n ) + ' to ' + batchAt( parts, last );
						n = last + step;
					} else {
						v.values[ batchField.id ] = batchAt( parts, n );
						n += step;
					}
				} );
			}
		}

		rule = autofill.exp;
		if ( expField && 'same' === rule.mode ) {
			state.variants.forEach( function ( v ) { v.values[ expField.id ] = rule.value; } );
		} else if ( expField && 'months' === rule.mode ) {
			var date = expirationDate( rule.months, rule.format );
			state.variants.forEach( function ( v ) { v.values[ expField.id ] = date; } );
		}

		[ batchField, expField ].forEach( function ( field ) {
			if ( ! field || 'each' === autofill[ autofillKind( field ) ].mode ) {
				return;
			}
			var input = fieldInputsEl.querySelector( '[data-field-id="' + field.id + '"]' );
			if ( input && input.value !== ( activeVariant().values[ field.id ] || '' ) && document.activeElement !== input ) {
				input.value = activeVariant().values[ field.id ] || '';
				updateCounter( field.id );
				updateStageField( field.id );
			}
		} );
		syncAutofillUi();
	}

	/** "Same on all": typing on any label sets it for every label. */
	function autofillTyped( fieldId, value ) {
		var kind = autofillKind( schema.field_schema.filter( function ( f ) { return f.id === fieldId; } )[ 0 ] );
		if ( kind && 'same' === autofill[ kind ].mode ) {
			autofill[ kind ].value = value;
			applyAutofill();
		}
	}

	/** The live preview shows one printed label: the first number of a per-label range. */
	function stageValues( variant ) {
		var values = ( variant || activeVariant() ).values;
		var batchField = autofillField( 'batch' );
		if ( ! batchField || 'count' !== autofill.batch.mode || 'printed' !== autofill.batch.per ) {
			return values;
		}
		var m = /^(.+?) to .+$/.exec( values[ batchField.id ] || '' );
		if ( ! m ) {
			return values;
		}
		var copy = Object.assign( {}, values );
		copy[ batchField.id ] = m[ 1 ];
		return copy;
	}

	function autofillToggleHtml( field ) {
		var kind = autofillKind( field );
		return kind
			? '<button type="button" class="yp-autofill__toggle" data-autofill-toggle="' + kind + '" aria-expanded="false" aria-controls="yp-autofill-' + kind + '">Fill for me</button>'
			: '';
	}

	function autofillPanelHtml( field ) {
		var kind = autofillKind( field );
		return kind ? '<div class="yp-autofill" id="yp-autofill-' + kind + '" data-autofill="' + kind + '" hidden></div><p class="yp-autofill__status" data-autofill-status="' + kind + '" hidden></p>' : '';
	}

	function autofillPanelInner( kind ) {
		var rule = autofill[ kind ];
		var html = '<div class="yp-autofill__seg" role="radiogroup" aria-label="How to fill it">' +
			AUTOFILL_MODES[ kind ].map( function ( mode ) {
				var on = mode[ 0 ] === rule.mode;
				return '<button type="button" role="radio" aria-checked="' + on + '" class="' + ( on ? 'is-on' : '' ) + '" data-autofill-mode="' + mode[ 0 ] + '">' + mode[ 1 ] + '</button>';
			} ).join( '' ) + '</div>';

		if ( 'batch' === kind && 'count' === rule.mode ) {
			html += '<div class="yp-autofill__grid">' +
				'<label>Starts at<input type="text" maxlength="30" data-autofill-input="start" value="' + escapeHtml( rule.start ) + '" /></label>' +
				'<label>Goes up by<input type="number" min="1" step="1" inputmode="numeric" data-autofill-input="step" value="' + escapeHtml( rule.step ) + '" /></label>' +
				'<label>Counts per<select data-autofill-input="per">' +
					'<option value="design"' + ( 'design' === rule.per ? ' selected' : '' ) + '>Label design</option>' +
					'<option value="printed"' + ( 'printed' === rule.per ? ' selected' : '' ) + '>Printed label</option>' +
				'</select></label></div>';
		} else if ( 'exp' === kind && 'months' === rule.mode ) {
			html += '<div class="yp-autofill__grid yp-autofill__grid--2">' +
				'<label>Expires after<select data-autofill-input="months">' +
					[ 6, 12, 18, 24, 30, 36, 48, 60 ].map( function ( m ) {
						return '<option value="' + m + '"' + ( m === rule.months ? ' selected' : '' ) + '>' + m + ' months</option>';
					} ).join( '' ) +
				'</select></label>' +
				'<label>Shown as<select data-autofill-input="format">' +
					EXP_FORMATS.map( function ( f ) {
						return '<option value="' + f + '"' + ( f === rule.format ? ' selected' : '' ) + '>' + escapeHtml( expirationDate( rule.months, f ) ) + '</option>';
					} ).join( '' ) +
				'</select></label></div>';
		}
		return html;
	}

	/** One line under the field saying what the rule does. */
	function autofillStatusText( kind ) {
		var rule = autofill[ kind ];
		var count = state.variants.length;
		if ( 'same' === rule.mode ) {
			return count > 1 ? 'Type it once: all ' + count + ' labels get the same ' + ( 'batch' === kind ? 'batch number' : 'date' ) + '.' : 'Every label you add gets the same ' + ( 'batch' === kind ? 'batch number' : 'date' ) + '.';
		}
		if ( 'months' === rule.mode ) {
			return rule.months + ' months from today on every label.';
		}
		if ( 'count' === rule.mode ) {
			var parts = splitBatch( rule.start );
			if ( ! parts ) {
				return 'Starts at needs a number in it, like A-001.';
			}
			var batchField = autofillField( 'batch' );
			var first = state.variants[ 0 ].values[ batchField.id ];
			var last = state.variants[ count - 1 ].values[ batchField.id ];
			if ( 'printed' === rule.per ) {
				return 'Every printed label gets its own number: ' + String( first ).split( ' to ' )[ 0 ] + ' to ' + String( last ).split( ' to ' ).pop() + '. The preview shows the first one.';
			}
			return count > 1 ? 'One number per label design: ' + first + ' to ' + last + '.' : 'Each label design you add gets the next number.';
		}
		return '';
	}

	function syncAutofillUi() {
		[ 'batch', 'exp' ].forEach( function ( kind ) {
			var field = autofillField( kind );
			if ( ! field ) {
				return;
			}
			var rule = autofill[ kind ];
			var input = fieldInputsEl.querySelector( '[data-field-id="' + field.id + '"]' );
			var toggle = fieldInputsEl.querySelector( '[data-autofill-toggle="' + kind + '"]' );
			var status = fieldInputsEl.querySelector( '[data-autofill-status="' + kind + '"]' );
			var locked = 'count' === rule.mode || 'months' === rule.mode;
			if ( input ) {
				input.readOnly = locked;
				input.classList.toggle( 'is-autofilled', 'each' !== rule.mode );
			}
			if ( toggle ) {
				toggle.textContent = 'each' === rule.mode ? 'Fill for me' : 'Filled for you';
				toggle.classList.toggle( 'is-on', 'each' !== rule.mode );
			}
			if ( status ) {
				var text = 'each' === rule.mode ? '' : autofillStatusText( kind );
				status.textContent = text;
				status.hidden = ! text;
			}
		} );
	}

	function bindAutofill() {
		fieldInputsEl.querySelectorAll( '[data-autofill-toggle]' ).forEach( function ( toggle ) {
			var kind = toggle.getAttribute( 'data-autofill-toggle' );
			var panel = fieldInputsEl.querySelector( '[data-autofill="' + kind + '"]' );

			function draw() {
				panel.innerHTML = autofillPanelInner( kind );
			}

			toggle.addEventListener( 'click', function () {
				var open = panel.hidden;
				panel.hidden = ! open;
				toggle.setAttribute( 'aria-expanded', open ? 'true' : 'false' );
				if ( open ) {
					draw();
				}
			} );

			panel.addEventListener( 'click', function ( event ) {
				var modeButton = event.target.closest( '[data-autofill-mode]' );
				if ( ! modeButton ) {
					return;
				}
				var rule = autofill[ kind ];
				rule.mode = modeButton.getAttribute( 'data-autofill-mode' );
				if ( 'same' === rule.mode ) {
					// Start from what's on the label being edited.
					rule.value = activeVariant().values[ autofillField( kind ).id ] || '';
				}
				draw();
				applyAutofill();
				renderVariantCards();
				renderSummary();
			} );

			function onRuleInput( event ) {
				var input = event.target.closest( '[data-autofill-input]' );
				if ( ! input ) {
					return;
				}
				var key = input.getAttribute( 'data-autofill-input' );
				var rule = autofill[ kind ];
				rule[ key ] = 'months' === key || 'step' === key ? Math.max( 1, parseInt( input.value, 10 ) || 1 ) : input.value;
				if ( 'months' === key ) {
					draw(); // Format examples follow the new date.
				}
				applyAutofill();
				renderVariantCards();
			}
			panel.addEventListener( 'input', onRuleInput );
			panel.addEventListener( 'change', onRuleInput );
		} );
		syncAutofillUi();
	}

	/* ---------- Proofing (assets/js/label-proofing.js) ---------- */

	var compoundCheck = null;
	var proofConfirm = null;

	/** The shared field set's Compound Name (found by its label, like doseNotesField()). */
	function compoundField() {
		return schema.field_schema.filter( function ( field ) {
			return 'text' === field.type && /compound/i.test( field.label );
		} )[ 0 ];
	}

	function attachCompoundCheck() {
		var field = compoundField();
		var input = field && window.YPLabelProofing ? fieldInputsEl.querySelector( '[data-field-id="' + field.id + '"]' ) : null;
		compoundCheck = input ? window.YPLabelProofing.attachSpellCheck( input, { anchor: input.closest( '.yp-field' ) } ) : null;

		var strength = strengthField();
		var strengthInput = strength && window.YPLabelProofing ? strengthInputEl( strength ) : null;
		if ( strengthInput ) {
			window.YPLabelProofing.attachUnitCheck( strengthInput, { anchor: strengthInput.closest( '.yp-field' ) } );
		}
	}

	/** The box the strength is typed in: the per-mL one on a label that works out the total. */
	function strengthInputEl( field ) {
		var vial = vialStrength();
		return fieldInputsEl.querySelector( '[data-field-id="' + ( vial && vial.total === field ? vial.per : field ).id + '"]' );
	}

	/** The shared field set's "Strength (mg or iu)", found by its label. */
	function strengthField() {
		return schema.field_schema.filter( function ( field ) {
			return 'text' === field.type && /strength/i.test( field.label );
		} )[ 0 ];
	}

	/**
	 * Direct request: every strength needs a unit (10 mg, not 10). Shows
	 * the first batch label that's missing one and returns false.
	 */
	function strengthUnitsOk() {
		var field = strengthField();
		if ( ! field || ! window.YPLabelProofing || ! window.YPLabelProofing.strengthNeedsUnit ) {
			return true;
		}
		for ( var i = 0; i < state.variants.length; i++ ) {
			if ( ! window.YPLabelProofing.strengthNeedsUnit( state.variants[ i ].values[ field.id ] ) ) {
				continue;
			}
			if ( i !== state.activeVariantIndex ) {
				switchActiveVariant( i );
			}
			showCartStatus( ( state.variants.length > 1 ? 'Label ' + ( i + 1 ) + ': ' : '' ) + window.YPLabelProofing.STRENGTH_UNIT_MESSAGE, true );
			var input = strengthInputEl( field );
			if ( input ) {
				input.classList.add( 'is-invalid' );
				input.dispatchEvent( new Event( 'yp-sync' ) );
				input.scrollIntoView( { behavior: 'smooth', block: 'center' } );
				input.focus( { preventScroll: true } );
			}
			return false;
		}
		return true;
	}

	/** One "We'll print" line per batch label: its text fields, in order. */
	function proofRecapLines() {
		var textFields = schema.field_schema.filter( function ( field ) {
			return ( 'text' === field.type || 'textarea' === field.type || 'choice' === field.type ) && fieldFitsSize( field );
		} );
		var lines = state.variants.map( function ( variant ) {
			return textFields.map( function ( field ) {
				return String( variant.values[ field.id ] || '' ).trim();
			} ).filter( Boolean ).join( ' · ' );
		} );

		return lines.length > 1
			? lines.map( function ( line, index ) { return 'Label ' + ( index + 1 ) + ': ' + ( line || '(blank)' ); } )
			: lines;
	}

	function mountProofConfirm() {
		if ( ! window.YPLabelProofing || proofConfirm ) {
			return;
		}
		var el = document.createElement( 'div' );
		summaryEl.insertAdjacentElement( 'beforebegin', el );
		proofConfirm = window.YPLabelProofing.mountConfirm( el, {
			text: window.YPLabelProofing.TEMPLATE_TEXT,
			getRecap: proofRecapLines,
			watch: root,
			buttons: addToCartButtons,
			actionLabel: 'adding to cart'
		} );
	}

	function syncCornerStyleGroup( group, fieldId ) {
		var value = activeVariant().values[ fieldId ] || '';
		group.querySelectorAll( '[data-corner-value]' ).forEach( function ( button ) {
			var isSelected = button.getAttribute( 'data-corner-value' ) === value;
			button.classList.toggle( 'is-selected', isSelected );
			button.setAttribute( 'aria-checked', isSelected ? 'true' : 'false' );
		} );
	}

	function updateCounter( fieldId ) {
		var field = schema.field_schema.filter( function ( f ) { return f.id === fieldId; } )[ 0 ];
		var counter = fieldInputsEl.querySelector( '[data-counter-for="' + fieldId + '"]' );
		if ( ! field || ! counter ) {
			return;
		}

		var length = ( activeVariant().values[ fieldId ] || '' ).length;
		counter.textContent = length + ' / ' + field.max_chars;
		counter.classList.toggle( 'is-over', length >= field.max_chars );
	}

	function syncFieldValuesToActiveVariant() {
		syncColorChoices();

		schema.field_schema.forEach( function ( field ) {
			if ( 'color_choice' === field.type ) {
				return;
			}

			if ( 'corner_style' === field.type || 'yes_no' === field.type ) {
				var group = fieldInputsEl.querySelector( '.yp-corner-style-options[data-field-id="' + field.id + '"]' );
				if ( group ) {
					syncCornerStyleGroup( group, field.id );
				}
				return;
			}

			var input = fieldInputsEl.querySelector( '[data-field-id="' + field.id + '"]' );
			if ( input ) {
				input.value = ( field.times ? window.YPVialStrength.typed( schema.field_schema, activeVariant().values ) : activeVariant().values[ field.id ] ) || '';
				// Lets helpers on the box follow along (coa-upload.js's "COA attached" card).
				input.dispatchEvent( new Event( 'yp-sync' ) );
			}
			updateCounter( field.id );
			if ( 'color' === field.type ) {
				syncColorGroup( field.id );
			}
		} );
		syncVialStrengthHint();

		// Switching to a batch label with a different Corner Finish
		// redraws the size cards' corners to match.
		if ( sizeOptionsEl.childElementCount ) {
			renderSizeOptions();
		}

		if ( compoundCheck ) {
			compoundCheck.refresh();
		}
		syncAutofillUi();
	}


	/* ---------- Color choices ---------- */

	/*
	 * Direct request: the 3D prints' numbered color dots on label
	 * templates, so customers can pick e.g. a background and a text
	 * color. Each choice arrives as a `color_choice` field
	 * (YeffoPrint_Label_Color_Meta::virtual_fields()): its pick is one
	 * more value on the batch label, and the stage repaints to match —
	 * a fill behind the artwork (background), every text field (text),
	 * or a tinted shape layer over the artwork (layer).
	 */
	function colorChoiceFields() {
		return ( schema && schema.field_schema ? schema.field_schema : [] ).filter( function ( field ) {
			return 'color_choice' === field.type;
		} );
	}

	function colorChoiceValue( field ) {
		return ( activeVariant() && activeVariant().values[ field.id ] ) || field.default || '';
	}

	function colorOptionName( field, hex ) {
		var match = ( field.options || [] ).filter( function ( option ) {
			return option.hex.toUpperCase() === ( hex || '' ).toUpperCase();
		} )[ 0 ];
		return match ? match.name : ( hex ? 'Custom ' + hex.toUpperCase() : '' );
	}

	function hasColorDot( field ) {
		return field.position && null !== field.position.x && undefined !== field.position.x && null !== field.position.y && undefined !== field.position.y;
	}

	function relativeLuminance( hex ) {
		var n = parseInt( ( hex || '#000000' ).replace( '#', '' ), 16 );
		return [ n >> 16, ( n >> 8 ) & 255, n & 255 ].map( function ( v ) {
			v /= 255;
			return v <= 0.03928 ? v / 12.92 : Math.pow( ( v + 0.055 ) / 1.055, 2.4 );
		} ).reduce( function ( sum, v, i ) {
			return sum + v * [ 0.2126, 0.7152, 0.0722 ][ i ];
		}, 0 );
	}

	/** Background vs text readability, only when the template offers both. */
	function colorContrastOk() {
		var fields = colorChoiceFields();
		var bg = fields.filter( function ( f ) { return 'background' === f.target; } )[ 0 ];
		var tx = fields.filter( function ( f ) { return 'text' === f.target; } )[ 0 ];
		if ( ! bg || ! tx ) {
			return null;
		}
		var a = relativeLuminance( colorChoiceValue( bg ) );
		var b = relativeLuminance( colorChoiceValue( tx ) );
		return ( Math.max( a, b ) + 0.05 ) / ( Math.min( a, b ) + 0.05 ) >= 3;
	}

	function renderColorChoices() {
		if ( ! colorSectionEl || ! colorChoicesEl ) {
			return;
		}

		var fields = colorChoiceFields();
		colorSectionEl.hidden = ! fields.length;
		if ( ! fields.length ) {
			colorChoicesEl.innerHTML = '';
			return;
		}

		if ( usesSvg() ) {
			renderSvgColorChoices( fields );
			return;
		}

		colorChoicesEl.innerHTML = fields.map( function ( field, index ) {
			return (
				'<div class="yp-color-choice" data-color-choice="' + escapeHtml( field.id ) + '" data-choice-index="' + index + '">' +
					'<div class="yp-color-choice__head">' +
						'<span class="yp-color-choice__num" aria-hidden="true">' + ( index + 1 ) + '</span>' +
						'<div class="yp-color-choice__text">' +
							'<span class="yp-color-choice__name" id="yp-color-choice-' + escapeHtml( field.id ) + '">' + escapeHtml( field.label ) + '</span>' +
							( field.hint ? '<span class="yp-color-choice__hint">' + escapeHtml( field.hint ) + '</span>' : '' ) +
						'</div>' +
						'<span class="yp-color-choice__picked" data-color-picked><i></i><span></span></span>' +
					'</div>' +
					'<div class="yp-color-choice__swatches" role="radiogroup" aria-labelledby="yp-color-choice-' + escapeHtml( field.id ) + '">' +
						( field.options || [] ).map( function ( option ) {
							return '<button type="button" role="radio" aria-checked="false" class="yp-color-swatch" style="background:' + escapeHtml( option.hex ) + '" data-color-hex="' + escapeHtml( option.hex ) + '" title="' + escapeHtml( option.name ) + '" aria-label="' + escapeHtml( option.name ) + '"></button>';
						} ).join( '' ) +
						( field.any_color
							? '<label class="yp-color-swatch yp-color-swatch--any" title="Any color"><span class="screen-reader-text">Any color</span><input type="color" data-color-any /></label><span class="yp-color-choice__any-label">Any color</span>'
							: '' ) +
					'</div>' +
					( 'text' === field.target ? '<p class="yp-color-choice__contrast" data-color-contrast hidden></p>' : '' ) +
				'</div>'
			);
		} ).join( '' ) +
		'<p class="yp-color-choices__note">We send a proof before anything prints, so colors can still be tweaked after you see it.</p>';

		colorChoicesEl.querySelectorAll( '[data-color-choice]' ).forEach( function ( card ) {
			var field = fields[ parseInt( card.getAttribute( 'data-choice-index' ), 10 ) ];

			function pick( hex ) {
				activeVariant().values[ field.id ] = hex;
				syncColorChoices();
				applyStageColors();
				updateActiveVariantCardSummary();
			}

			card.querySelectorAll( '[data-color-hex]' ).forEach( function ( button ) {
				button.addEventListener( 'click', function () {
					pick( button.getAttribute( 'data-color-hex' ) );
				} );
			} );

			var anyInput = card.querySelector( '[data-color-any]' );
			if ( anyInput ) {
				anyInput.addEventListener( 'input', function () {
					pick( anyInput.value.toUpperCase() );
				} );
			}

			// Hovering or focusing a step lights up its dot on the preview.
			[ 'mouseenter', 'focusin' ].forEach( function ( type ) {
				card.addEventListener( type, function () {
					setActiveColorDot( field.id );
				} );
			} );
		} );

		syncColorChoices();
	}

	function syncColorChoices() {
		if ( ! colorChoicesEl ) {
			return;
		}
		if ( usesSvg() ) {
			syncSvgColorChoices();
			return;
		}

		colorChoiceFields().forEach( function ( field ) {
			var card = colorChoicesEl.querySelector( '[data-color-choice="' + field.id + '"]' );
			if ( ! card ) {
				return;
			}
			var value = colorChoiceValue( field ).toUpperCase();
			var matched = false;

			card.querySelectorAll( '[data-color-hex]' ).forEach( function ( button ) {
				var on = button.getAttribute( 'data-color-hex' ).toUpperCase() === value;
				matched = matched || on;
				button.classList.toggle( 'is-selected', on );
				button.setAttribute( 'aria-checked', on ? 'true' : 'false' );
			} );

			var any = card.querySelector( '.yp-color-swatch--any' );
			if ( any ) {
				any.classList.toggle( 'is-selected', ! matched && !! value );
				any.style.setProperty( '--yp-any-color', ! matched && value ? value : 'transparent' );
				if ( /^#[0-9A-F]{6}$/.test( value ) ) {
					any.querySelector( 'input' ).value = value.toLowerCase();
				}
			}

			var picked = card.querySelector( '[data-color-picked]' );
			picked.querySelector( 'i' ).style.background = value;
			picked.querySelector( 'span' ).textContent = colorOptionName( field, value );

			var contrastEl = card.querySelector( '[data-color-contrast]' );
			if ( contrastEl ) {
				var ok = colorContrastOk();
				contrastEl.hidden = null === ok;
				contrastEl.classList.toggle( 'is-low', false === ok );
				contrastEl.textContent = false === ok ? 'These two colors are hard to read together.' : '✓ Easy to read';
			}
		} );
	}

	function setActiveColorDot( fieldId ) {
		stageEl.querySelectorAll( '[data-color-dot]' ).forEach( function ( dot ) {
			dot.classList.toggle( 'is-active', dot.getAttribute( 'data-color-dot' ) === fieldId );
		} );
		if ( colorChoicesEl ) {
			colorChoicesEl.querySelectorAll( '[data-color-choice]' ).forEach( function ( card ) {
				card.classList.toggle( 'is-active', card.getAttribute( 'data-color-choice' ) === fieldId );
			} );
		}
	}

	/**
	 * Repaints the stage for the active label's picks. Label View only —
	 * Vial View is a reference photo. Safe to call repeatedly: it clears
	 * its own elements first.
	 */
	function applyStageColors() {
		stageEl.querySelectorAll( '[data-color-el]' ).forEach( function ( el ) {
			el.parentNode.removeChild( el );
		} );

		if ( usesSvg() ) {
			// Vial View is a reference photo; Label View's SVG takes the picks directly.
			if ( svgLabel ) {
				svgLabel.setColors( svgColors() );
			}
			syncBoxMatchArt();
			return;
		}

		var fields = colorChoiceFields();
		var isLabel = 'label' === state.view;
		var backgroundImg = stageEl.querySelector( '.yp-stage__background' );

		fields.forEach( function ( field, index ) {
			var value = colorChoiceValue( field );

			if ( ! isLabel ) {
				return;
			}

			if ( 'background' === field.target ) {
				var fill = document.createElement( 'div' );
				fill.className = 'yp-stage__color-fill';
				fill.setAttribute( 'data-color-el', '' );
				fill.style.background = value;
				stageEl.insertBefore( fill, stageEl.firstChild );
			} else if ( 'layer' === field.target && field.layer_url ) {
				var layer = document.createElement( 'div' );
				var mask = 'url("' + field.layer_url.replace( /"/g, '%22' ) + '")';
				layer.className = 'yp-stage__color-layer';
				layer.setAttribute( 'data-color-el', '' );
				layer.style.background = value;
				layer.style.webkitMaskImage = mask;
				layer.style.maskImage = mask;
				if ( backgroundImg && backgroundImg.nextSibling ) {
					stageEl.insertBefore( layer, backgroundImg.nextSibling );
				} else {
					stageEl.appendChild( layer );
				}
			}

			if ( hasColorDot( field ) ) {
				var dot = document.createElement( 'span' );
				dot.className = 'yp-stage__color-dot';
				dot.setAttribute( 'data-color-el', '' );
				dot.setAttribute( 'data-color-dot', field.id );
				dot.setAttribute( 'aria-hidden', 'true' );
				dot.style.left = field.position.x + '%';
				dot.style.top = field.position.y + '%';
				dot.innerHTML = ( index + 1 ) + '<i style="background:' + escapeHtml( value ) + '"></i>';
				stageEl.appendChild( dot );
			}
		} );

	}

	/* ---------- Color choices: SVG templates ---------- */

	/*
	 * An SVG Template can have many parts (background, text, accent,
	 * four stripes…), so instead of one big swatch card per part:
	 * ready-made Colorways (saved by the admin) as tappable mini labels,
	 * then one compact row per group ("Stripes" holds stripe-1…4). Tap a
	 * row's color dot to open the swatches for that one part.
	 */
	var svgOpenPart = null;
	var svgColorwayLabels = [];

	function svgGroups( fields ) {
		var groups = [];
		var byKey = {};
		fields.forEach( function ( field ) {
			var key = field.group || field.part || field.id;
			if ( ! byKey[ key ] ) {
				byKey[ key ] = { key: key, fields: [] };
				groups.push( byKey[ key ] );
			}
			byKey[ key ].fields.push( field );
		} );
		return groups;
	}

	function groupTitle( group ) {
		if ( 1 === group.fields.length ) {
			return group.fields[ 0 ].label;
		}
		return group.key.charAt( 0 ).toUpperCase() + group.key.slice( 1 );
	}

	function renderSvgColorChoices( fields ) {
		var colorways = ( schema.svg.colorways || [] );
		var groups = svgGroups( fields );

		colorChoicesEl.innerHTML =
			( colorways.length
				? '<div class="yp-colorways" role="list">' + colorways.map( function ( way, index ) {
					return '<button type="button" class="yp-colorway" role="listitem" data-colorway="' + index + '" aria-pressed="false">' +
						'<span class="yp-colorway__art" data-colorway-art></span>' +
						'<span class="yp-colorway__name">' + escapeHtml( way.name ) + '</span>' +
					'</button>';
				} ).join( '' ) + '</div>'
				: '' ) +
			'<div class="yp-color-rows">' + groups.map( function ( group ) {
				var hint = 1 === group.fields.length ? group.fields[ 0 ].hint : group.fields.length + ' colors';
				return '<div class="yp-color-row" data-color-row="' + escapeHtml( group.key ) + '">' +
					'<div class="yp-color-row__head">' +
						'<span class="yp-color-row__name">' + escapeHtml( groupTitle( group ) ) + ( hint ? '<small>' + escapeHtml( hint ) + '</small>' : '' ) + '</span>' +
						'<span class="yp-color-row__dots">' + group.fields.map( function ( field ) {
							return '<button type="button" class="yp-color-row__dot" data-color-part="' + escapeHtml( field.id ) + '" aria-expanded="false" title="' + escapeHtml( field.label ) + '"><span class="screen-reader-text">' + escapeHtml( field.label ) + '</span></button>';
						} ).join( '' ) + '</span>' +
					'</div>' +
					'<div class="yp-color-row__swatches" data-color-swatches hidden></div>' +
					( 'text' === group.key ? '<p class="yp-color-choice__contrast" data-color-contrast hidden></p>' : '' ) +
				'</div>';
			} ).join( '' ) + '</div>' +
			'<p class="yp-color-choices__note">We send a proof before anything prints, so colors can still be tweaked after you see it.</p>';

		// Colorway tiles: each is a tiny live copy of the label in that set's colors.
		svgColorwayLabels = [];
		colorChoicesEl.querySelectorAll( '[data-colorway]' ).forEach( function ( button ) {
			var way = colorways[ parseInt( button.getAttribute( 'data-colorway' ), 10 ) ];
			var label = window.YPLabelSvg.mount( button.querySelector( '[data-colorway-art]' ), schema.svg, {
				colors: Object.assign( {}, window.YPLabelSvg.defaults( schema.field_schema ), way.colors ),
				values: stageValues(),
				placeholders: svgPlaceholders(),
				font: schema.preview_font || ''
			} );
			if ( label ) {
				label.svg.setAttribute( 'aria-hidden', 'true' );
				svgColorwayLabels.push( label );
			}
			button.addEventListener( 'click', function () {
				fields.forEach( function ( field ) {
					if ( field.part && way.colors[ field.part ] ) {
						activeVariant().values[ field.id ] = way.colors[ field.part ];
					}
				} );
				syncColorChoices();
				applyStageColors();
				updateActiveVariantCardSummary();
			} );
		} );

		colorChoicesEl.querySelectorAll( '[data-color-part]' ).forEach( function ( dot ) {
			dot.addEventListener( 'click', function () {
				var id = dot.getAttribute( 'data-color-part' );
				svgOpenPart = svgOpenPart === id ? null : id;
				syncColorChoices();
				var field = fields.filter( function ( f ) { return f.id === id; } )[ 0 ];
				if ( svgLabel && field && svgOpenPart ) {
					svgLabel.highlight( field.part );
				}
			} );
		} );

		colorChoicesEl.querySelectorAll( '[data-color-row]' ).forEach( function ( row ) {
			var group = groups.filter( function ( g ) { return g.key === row.getAttribute( 'data-color-row' ); } )[ 0 ];
			row.addEventListener( 'mouseenter', function () {
				if ( svgLabel ) {
					svgLabel.highlight( group.fields.map( function ( f ) { return f.part; } ) );
				}
			} );
		} );

		syncColorChoices();
	}

	function syncSvgColorChoices() {
		var fields = colorChoiceFields();
		var open = fields.filter( function ( f ) { return f.id === svgOpenPart; } )[ 0 ] || null;

		colorChoicesEl.querySelectorAll( '[data-color-part]' ).forEach( function ( dot ) {
			var field = fields.filter( function ( f ) { return f.id === dot.getAttribute( 'data-color-part' ); } )[ 0 ];
			if ( ! field ) {
				return;
			}
			var value = colorChoiceValue( field );
			dot.style.background = value;
			dot.title = field.label + ': ' + colorOptionName( field, value );
			dot.classList.toggle( 'is-open', field === open );
			dot.setAttribute( 'aria-expanded', field === open ? 'true' : 'false' );
		} );

		colorChoicesEl.querySelectorAll( '[data-color-row]' ).forEach( function ( row ) {
			var swatchesEl = row.querySelector( '[data-color-swatches]' );
			var inRow = open && row.querySelector( '[data-color-part="' + open.id + '"]' );
			row.classList.toggle( 'is-open', !! inRow );
			swatchesEl.hidden = ! inRow;
			if ( ! inRow ) {
				swatchesEl.innerHTML = '';
				return;
			}

			var value = colorChoiceValue( open ).toUpperCase();
			var matched = ( open.options || [] ).some( function ( o ) { return o.hex.toUpperCase() === value; } );
			swatchesEl.innerHTML =
				'<div class="yp-color-choice__swatches" role="radiogroup" aria-label="' + escapeHtml( open.label ) + '">' +
					( open.options || [] ).map( function ( option ) {
						var on = option.hex.toUpperCase() === value;
						return '<button type="button" role="radio" aria-checked="' + ( on ? 'true' : 'false' ) + '" class="yp-color-swatch' + ( on ? ' is-selected' : '' ) + '" style="background:' + escapeHtml( option.hex ) + '" data-color-hex="' + escapeHtml( option.hex ) + '" title="' + escapeHtml( option.name ) + '" aria-label="' + escapeHtml( option.name ) + '"></button>';
					} ).join( '' ) +
					'<label class="yp-color-swatch yp-color-swatch--any' + ( matched ? '' : ' is-selected' ) + '" title="Any color" style="--yp-any-color:' + ( matched ? 'transparent' : escapeHtml( value ) ) + '"><span class="screen-reader-text">Any color</span><input type="color" data-color-any value="' + ( /^#[0-9A-F]{6}$/.test( value ) ? value.toLowerCase() : '#000000' ) + '" /></label>' +
					'<span class="yp-color-choice__any-label">' + escapeHtml( open.label + ' · ' + colorOptionName( open, value ) ) + '</span>' +
				'</div>';

			function pick( hex ) {
				activeVariant().values[ open.id ] = hex;
				syncColorChoices();
				applyStageColors();
				updateActiveVariantCardSummary();
			}
			swatchesEl.querySelectorAll( '[data-color-hex]' ).forEach( function ( button ) {
				button.addEventListener( 'click', function () {
					pick( button.getAttribute( 'data-color-hex' ) );
				} );
			} );
			var anyInput = swatchesEl.querySelector( '[data-color-any]' );
			anyInput.addEventListener( 'input', function () {
				activeVariant().values[ open.id ] = anyInput.value.toUpperCase();
				applyStageColors();
				// Refresh the dots only, so the native picker stays open while dragging.
				colorChoicesEl.querySelectorAll( '[data-color-part="' + open.id + '"]' ).forEach( function ( dot ) {
					dot.style.background = anyInput.value;
				} );
				updateActiveVariantCardSummary();
			} );
			anyInput.addEventListener( 'change', function () {
				syncColorChoices();
			} );
		} );

		// Which colorway (if any) the active label matches exactly.
		var colorways = schema.svg.colorways || [];
		colorChoicesEl.querySelectorAll( '[data-colorway]' ).forEach( function ( button ) {
			var way = colorways[ parseInt( button.getAttribute( 'data-colorway' ), 10 ) ];
			var on = fields.every( function ( field ) {
				return ! field.part || ! way.colors[ field.part ] || way.colors[ field.part ].toUpperCase() === colorChoiceValue( field ).toUpperCase();
			} );
			button.classList.toggle( 'is-selected', on );
			button.setAttribute( 'aria-pressed', on ? 'true' : 'false' );
		} );

		var contrastEl = colorChoicesEl.querySelector( '[data-color-contrast]' );
		if ( contrastEl ) {
			var ok = colorContrastOk();
			contrastEl.hidden = null === ok;
			contrastEl.classList.toggle( 'is-low', false === ok );
			contrastEl.textContent = false === ok ? 'Background and text are hard to read together.' : '✓ Easy to read';
		}
	}

	/** Colorway tiles show the customer's own text too. */
	function refreshColorwayText() {
		svgColorwayLabels.forEach( function ( label ) {
			label.setValues( stageValues() );
		} );
	}

	/* ---------- Quantity ---------- */

	/**
	 * Presets plus an "Other" option that reveals a number box (direct
	 * request: "there needs to be an 'other' option where users can
	 * type in a quantity"). Markup/wiring in label-pickers.js.
	 */
	function renderQuantityControl() {
		var presets = schema.quantity_presets || [];
		quantityEl.innerHTML = window.YPLabelPickers.quantityHtml( presets, activeVariant().quantity, 'yp-quantity-input' );
		window.YPLabelPickers.bindQuantity( quantityEl, presets, setActiveVariantQuantity );
	}

	function setActiveVariantQuantity( quantity ) {
		activeVariant().quantity = quantity;
		renderVariantCards();
		renderSummary();
	}

	/* ---------- Variants (batch) ---------- */

	function variantCardSummaryHtml( variant, index ) {
		return '<span class="yp-variant-card__index">' + ( index + 1 ) + '</span>' +
			'<span class="yp-variant-card__text"><strong>' + unitTitle() + ' ' + ( index + 1 ) + '</strong>' + escapeHtml( variantSummaryLabel( variant ) ) + ' &middot; ' + variant.quantity + ' units</span>';
	}

	// The full rebuild below only runs on switch/add/duplicate/remove/
	// quantity change — not on every keystroke in a field input, which
	// would tear down and re-attach every card's click listeners on
	// each character typed. That left a stale-looking bug: the active
	// batch's own card kept showing whatever text was on it when one of
	// those actions last ran, not what's actually been typed since —
	// invisible with a single batch (nothing to compare it to), obvious
	// with two or more. Called from the field-input handler alongside
	// updateStageField() so just this one card's label stays live
	// without rebuilding the whole list.
	function updateActiveVariantCardSummary() {
		var button = variantCardsEl.querySelector( '[data-switch-variant="' + state.activeVariantIndex + '"]' );
		if ( button ) {
			button.innerHTML = variantCardSummaryHtml( activeVariant(), state.activeVariantIndex );
		}
	}

	function renderVariantCards() {
		applyAutofill();
		variantCardsEl.innerHTML = state.variants.map( function ( variant, index ) {
			return (
				'<div class="yp-variant-card' + ( index === state.activeVariantIndex ? ' is-active' : '' ) + '">' +
					'<button type="button" class="yp-variant-card__summary" data-switch-variant="' + index + '">' +
						variantCardSummaryHtml( variant, index ) +
					'</button>' +
					'<span class="yp-variant-card__actions">' +
						'<button type="button" class="button-link" data-duplicate-variant="' + index + '">Duplicate</button>' +
						( state.variants.length > 1 ? '<button type="button" class="button-link" data-remove-variant="' + index + '">Remove</button>' : '' ) +
					'</span>' +
				'</div>'
			);
		} ).join( '' );

		variantCardsEl.querySelectorAll( '[data-switch-variant]' ).forEach( function ( button ) {
			button.addEventListener( 'click', function () {
				switchActiveVariant( parseInt( button.getAttribute( 'data-switch-variant' ), 10 ) );
			} );
		} );

		variantCardsEl.querySelectorAll( '[data-duplicate-variant]' ).forEach( function ( button ) {
			button.addEventListener( 'click', function () {
				duplicateVariant( parseInt( button.getAttribute( 'data-duplicate-variant' ), 10 ) );
			} );
		} );

		variantCardsEl.querySelectorAll( '[data-remove-variant]' ).forEach( function ( button ) {
			button.addEventListener( 'click', function () {
				removeVariant( parseInt( button.getAttribute( 'data-remove-variant' ), 10 ) );
			} );
		} );
	}

	/**
	 * A field for some sizes only (a bag's tablet count): is it asked for on
	 * the picked one? YeffoPrint_Field_Schema::for_size(). Extra text needs
	 * a drawing with a spot for it (the Vial Box ones have none).
	 */
	function fieldFitsSize( field ) {
		if ( EXTRA_TEXT_ID === field.id && usesSvg() && ! window.YPLabelSvg.hasNoteSpot( activeSvg() ) ) {
			return false;
		}
		var size = selectedSize();
		return ! field.for_size || ( !! size && String( size.name ).toLowerCase().indexOf( field.for_size ) !== -1 );
	}

	/** A label's answers without the ones the picked size doesn't ask for. */
	function sizeValues( variant ) {
		var values = Object.assign( {}, variant.values );
		schema.field_schema.forEach( function ( field ) {
			if ( ! fieldFitsSize( field ) ) {
				delete values[ field.id ];
			}
		} );
		return values;
	}

	/** Says whether the extra text prints on the picked size; where it can't, the box is locked but keeps its words. */
	function syncExtraText() {
		var field = extraTextField();
		var help = field && document.getElementById( 'yp-field-help-' + EXTRA_TEXT_ID );
		if ( ! help ) {
			return;
		}
		var fits = fieldFitsSize( field );
		help.textContent = fits
			? field.admin_description
			: 'This design has no room for extra text in this size, so it won\u2019t print here.';
		help.classList.toggle( 'is-off', ! fits );
		fieldInputsEl.querySelector( '[data-field-id="' + field.id + '"]' ).disabled = ! fits;
	}

	function syncFieldsToSize() {
		syncExtraText();
		schema.field_schema.forEach( function ( field ) {
			var input = field.for_size ? fieldInputsEl.querySelector( '[data-field-id="' + field.id + '"]' ) : null;
			if ( input ) {
				input.closest( '.yp-field' ).hidden = ! fieldFitsSize( field );
			}
		} );
		// "More on this label" with nothing left in it.
		fieldInputsEl.querySelectorAll( '.yp-field-grid' ).forEach( function ( grid ) {
			var title = grid.previousElementSibling;
			grid.hidden = ! grid.querySelector( '.yp-field:not([hidden])' );
			if ( title && title.classList.contains( 'yp-field-group__title' ) ) {
				title.hidden = grid.hidden;
			}
		} );
	}

	function variantSummaryLabel( variant ) {
		// The first typed text (the compound, usually) tells labels apart
		// in a long pasted batch; a corner pick is only the fallback.
		var textField = schema.field_schema.filter( function ( field ) {
			return ! field.own && ( 'text' === field.type || 'textarea' === field.type ) && String( variant.values[ field.id ] || '' ).trim();
		} )[ 0 ];
		if ( textField ) {
			return ' — "' + variant.values[ textField.id ] + '"';
		}
		var firstField = schema.field_schema.filter( function ( field ) { return 'color_choice' !== field.type; } )[ 0 ];
		if ( ! firstField ) {
			return '';
		}
		var value = variant.values[ firstField.id ];
		if ( ! value ) {
			return '';
		}
		if ( 'corner_style' === firstField.type ) {
			value = CORNER_STYLE_OPTIONS[ value ] || value;
		}
		if ( 'yes_no' === firstField.type ) {
			value = YES_NO_LABELS[ value ] || value;
		}
		return ' — "' + value + '"';
	}

	function switchActiveVariant( index ) {
		state.activeVariantIndex = index;
		syncFieldValuesToActiveVariant();
		renderQuantityControl();
		renderVariantCards();
		renderStage();
	}

	function duplicateVariant( index ) {
		var source = state.variants[ index ];
		var copy = {
			id: nextVariantId++,
			quantity: source.quantity,
			values: Object.assign( {}, source.values )
		};
		state.variants.splice( index + 1, 0, copy );
		switchActiveVariant( index + 1 );
		renderSummary();
	}

	function removeVariant( index ) {
		if ( state.variants.length <= 1 ) {
			return;
		}
		state.variants.splice( index, 1 );
		state.activeVariantIndex = Math.min( state.activeVariantIndex, state.variants.length - 1 );
		switchActiveVariant( state.activeVariantIndex );
		renderSummary();
	}

	addVariantButton.addEventListener( 'click', function () {
		state.variants.push( createVariant() );
		switchActiveVariant( state.variants.length - 1 );
		renderSummary();
	} );

	/*
	 * "Paste a list" (designer idea E): rows copied from a spreadsheet
	 * become batch labels. The dialog lives in the plugin
	 * (label-paste-list.js, shared with the admin's Create Order); it
	 * hands back { quantity, values } rows for the text fields, and
	 * everything else (colors, corners, any detail not in the list) is
	 * copied from the label being edited.
	 */
	var pasteListButton = root.querySelector( '[data-yp-paste-list]' );

	function pasteableFields() {
		return schema.field_schema.filter( function ( field ) {
			return ( 'text' === field.type || 'textarea' === field.type || 'qr_code' === field.type ) && ! field.more && ! field.times && fieldFitsSize( field );
		} );
	}

	function variantIsBlank( variant ) {
		return pasteableFields().every( function ( field ) {
			return ! String( variant.values[ field.id ] || '' ).trim() || variant.values[ field.id ] === ( field.default || '' );
		} );
	}

	function applyPastedRows( rows, mode ) {
		var base = Object.assign( {}, activeVariant().values );
		var vial = vialStrength();
		var added = rows.map( function ( row ) {
			var values = Object.assign( {}, base, row.values );
			if ( vial && row.values[ vial.total.id ] ) {
				window.YPVialStrength.apply( schema.field_schema, values, row.values[ vial.total.id ] );
			}
			return {
				id: nextVariantId++,
				quantity: row.quantity,
				values: values
			};
		} );
		var start = 0;
		if ( 'replace' === mode ) {
			state.variants = added;
		} else {
			start = state.variants.length;
			state.variants = state.variants.concat( added );
		}
		switchActiveVariant( start );
		renderSummary();
		variantCardsEl.scrollIntoView( { behavior: 'smooth', block: 'nearest' } );
	}

	if ( pasteListButton && window.YPPasteList ) {
		pasteListButton.hidden = false;
		pasteListButton.addEventListener( 'click', function () {
			var typed = state.variants.filter( function ( variant ) { return ! variantIsBlank( variant ); } ).length;
			window.YPPasteList.open( {
				fields: pasteableFields(),
				defaultQuantity: activeVariant().quantity,
				existingCount: typed,
				check: window.YPLabelProofing && window.YPLabelProofing.check,
				onApply: applyPastedRows
			} );
		} );
	}

	/* ---------- Preview (Label View / Vial View) ---------- */

	/**
	 * A round Size (vial-lid stickers) masks Label View to a circle so
	 * the customer sees what the round sticker keeps: the stage's own
	 * ::after draws the circle and fades everything outside it
	 * (configurator.css). A class rather than a child node, so
	 * renderStage()'s innerHTML rebuilds never drop it.
	 */
	function applyStageShape() {
		var size = selectedSize();
		stageEl.classList.toggle( 'is-round', !! size && window.YPLabelPickers.isCircle( size ) );
	}

	// Rebuilds every field element — view toggle, variant switch, and
	// initial load, where every field's position/value can change at
	// once. Typing in one field only needs updateStageField() below.
	/** True when Label View draws the Template's SVG file instead of text over the artwork. */
	function usesSvg() {
		return !! ( schema && schema.svg && schema.svg.markup && window.YPLabelSvg );
	}

	/**
	 * The SVG to draw: the picked size's own file when it has one, the
	 * tall box copy when a Vial Box size is picked,
	 * the square/tall copy on a size that isn't wide (jar, dropper, bag;
	 * same 1.3 cutoff as YeffoPrint_Label_Svg::is_tall_size()), else the label file.
	 */
	function activeSvg() {
		var size = selectedSize();
		// A file made for this exact size (e.g. the 10mL layout of a 3mL design).
		if ( size && schema.svg_sizes && schema.svg_sizes[ size.id ] && schema.svg_sizes[ size.id ].markup ) {
			return schema.svg_sizes[ size.id ];
		}
		if ( size && 'box' === size.layout ) {
			return schema.svg_box && schema.svg_box.markup ? schema.svg_box : schema.svg;
		}
		if ( schema.svg_tall && schema.svg_tall.markup ) {
			var mm = vialLabelMm();
			if ( mm && mm.w / mm.h <= 1.3 ) {
				return schema.svg_tall;
			}
		}
		return schema.svg;
	}

	/** What the preview draws in the design's note spot. */
	function extraTextId() {
		var field = extraTextField();
		return field ? field.id : '';
	}

	/** Each part's current pick on the active label, as { part: hex }. */
	function svgColors() {
		var colors = {};
		colorChoiceFields().forEach( function ( field ) {
			if ( field.part ) {
				colors[ field.part ] = colorChoiceValue( field );
			}
		} );
		return colors;
	}

	function svgPlaceholders() {
		var out = {};
		schema.field_schema.forEach( function ( field ) {
			// A template's own fields show their example, or nothing until typed.
			out[ field.id ] = field.own ? ( field.example || '' ) : field.label;
		} );
		var vial = vialStrength();
		if ( vial && vial.per.example ) {
			var sample = {};
			window.YPVialStrength.apply( schema.field_schema, sample, vial.per.example );
			out[ vial.per.id ] = sample[ vial.per.id ];
			out[ vial.total.id ] = sample[ vial.total.id ];
		}
		return out;
	}

	/**
	 * Direct request (2026-11-23): templates never previewed right with
	 * text laid over a flat image. An SVG Template draws the real label:
	 * picks recolor each named part, typed text fills the design's own
	 * {slots}. Always live — the "live preview off" switch was only for
	 * the old overlay.
	 */
	function renderSvgStage() {
		stageEl.innerHTML = '<div class="yp-stage__svg" data-yp-stage-svg></div>';
		stageEl.setAttribute( 'data-view', 'label' );
		stageEl.classList.add( 'is-svg' );
		var svgData = activeSvg();
		stageEl.style.aspectRatio = svgData.width && svgData.height ? svgData.width + ' / ' + svgData.height : '';
		// A tall Vial Box sticker would otherwise fill the column and run
		// far down the page.
		if ( svgData.height > svgData.width * 1.6 ) {
			stageEl.classList.add( 'is-tall' );
			stageEl.style.aspectRatio = '1 / 1';
		}
		applyStageShape();
		if ( livePreviewNoteEl ) {
			livePreviewNoteEl.hidden = true;
		}

		var mountOptions = {
			colors: svgColors(),
			values: stageValues(),
			placeholders: svgPlaceholders(),
			font: schema.preview_font || '',
			noteField: extraTextId(),
			qrUrl: function ( text ) {
				return yeffoprintConfigurator.restUrl + 'qr?format=png&text=' + encodeURIComponent( text );
			},
			logoUrl: logoUrl
		};
		var main = window.YPLabelSvg.mount( stageEl.querySelector( '[data-yp-stage-svg]' ), svgData, mountOptions );
		if ( ! main ) {
			return;
		}
		main.svg.setAttribute( 'aria-label', ( schema.title || 'Label' ) + ' preview' );

		// Phones: the stage scrolls away above the form, so a small copy
		// pins to the top of the screen while the customer types below.
		var mini = mountMiniPreview( mountOptions );
		var labels = mini ? [ main, mini ] : [ main ];
		svgLabel = {
			svg: main.svg,
			setColors: function ( c ) { labels.forEach( function ( l ) { l.setColors( c ); } ); },
			setValues: function ( v ) { labels.forEach( function ( l ) { l.setValues( v ); } ); },
			highlight: function ( k ) { labels.forEach( function ( l ) { l.highlight( k ); } ); },
			refit: function () { labels.forEach( function ( l ) { l.refit(); } ); },
			logoSpots: main.logoSpots
		};
		refreshColorwayText();
		if ( logoPanel ) {
			logoPanel.refresh();
		}
		applyStageFinish();
		syncBoxMatchArt();
	}

	/* ---------- Material finish on the SVG label preview ---------- */

	var FOIL_FINISHES = { holographic: 1, prism: 1, metallic: 1 };
	var finishLight = { x: 50, target: null, raf: 0, started: 0, bound: false };

	/**
	 * Direct request: the label preview should show the material (holo
	 * sheen, prism, clear, glossy/matte). The look itself is CSS keyed
	 * on data-finish; this sets it and moves the light (--yp-tilt-x):
	 * toward the pointer while it's over the label, and a slow sweep on
	 * its own for the foils so the effect reads without hovering.
	 */
	function applyStageFinish() {
		var material = selectedMaterial();
		var finish = material && material.swatch_finish ? material.swatch_finish : 'glossy';
		stageEl.setAttribute( 'data-finish', finish );

		if ( ! finishLight.bound ) {
			finishLight.bound = true;
			stageEl.addEventListener( 'pointermove', function ( event ) {
				var rect = stageEl.getBoundingClientRect();
				finishLight.target = rect.width ? ( ( event.clientX - rect.left ) / rect.width ) * 100 : null;
				startFinishLight();
			} );
			stageEl.addEventListener( 'pointerleave', function () {
				finishLight.target = null;
				startFinishLight();
			} );
		}
		startFinishLight();
	}

	function startFinishLight() {
		if ( finishLight.raf ) {
			return;
		}
		finishLight.started = finishLight.started || performance.now();
		finishLight.raf = requestAnimationFrame( stepFinishLight );
	}

	function stepFinishLight( now ) {
		finishLight.raf = 0;
		var wrap = stageEl.querySelector( '.yp-stage__svg' );
		if ( ! wrap ) {
			return;
		}
		var reduced = window.matchMedia && window.matchMedia( '(prefers-reduced-motion: reduce)' ).matches;
		var foil = !! FOIL_FINISHES[ stageEl.getAttribute( 'data-finish' ) ];
		var goal = finishLight.target;
		if ( null === goal ) {
			// Idle: foils drift slowly back and forth; others rest.
			goal = foil && ! reduced ? 50 + 45 * Math.sin( ( now - finishLight.started ) / 2600 ) : 50;
		}
		finishLight.x += ( goal - finishLight.x ) * 0.12;
		wrap.style.setProperty( '--yp-tilt-x', finishLight.x.toFixed( 2 ) + '%' );
		wrap.style.setProperty( '--yp-tilt-deg', ( ( finishLight.x - 50 ) * 1.2 ).toFixed( 1 ) + 'deg' );

		var settled = Math.abs( goal - finishLight.x ) < 0.1;
		var keepGoing = null !== finishLight.target ? ! settled : ( foil && ! reduced ) || ! settled;
		if ( keepGoing && document.body.contains( wrap ) && stageEl.classList.contains( 'is-svg' ) ) {
			finishLight.raf = requestAnimationFrame( stepFinishLight );
		}
	}

	var miniObserver = null;

	function mountMiniPreview( options ) {
		var bar = document.querySelector( '[data-yp-mini-preview]' );
		if ( ! bar ) {
			bar = document.createElement( 'div' );
			bar.className = 'yp-mini-preview';
			bar.setAttribute( 'data-yp-mini-preview', '' );
			bar.setAttribute( 'aria-hidden', 'true' );
			bar.innerHTML = '<div class="yp-mini-preview__art" data-yp-mini-art></div>';
			document.body.appendChild( bar );
		}
		var art = bar.querySelector( '[data-yp-mini-art]' );
		var svgData = activeSvg();
		art.style.aspectRatio = svgData.width + ' / ' + svgData.height;
		bar.classList.toggle( 'is-tall', svgData.height > svgData.width * 1.6 );
		var mini = window.YPLabelSvg.mount( art, svgData, options );

		if ( window.IntersectionObserver ) {
			if ( miniObserver ) {
				miniObserver.disconnect();
			}
			miniObserver = new IntersectionObserver( function ( entries ) {
				var hidden = entries[ 0 ] && ! entries[ 0 ].isIntersecting && entries[ 0 ].boundingClientRect.top < 0;
				bar.classList.toggle( 'is-visible', !! hidden && 'label' === state.view );
				if ( hidden && mini ) {
					mini.refit();
				}
			}, { threshold: 0 } );
			miniObserver.observe( stageEl );
		}
		return mini;
	}

	/* ---------- Vial View in 3D ---------- */

	function uses3dVial() {
		return !! ( window.YPVial3D && window.YPVial3D.supported() && yeffoprintConfigurator.threeUrl );
	}

	/** The picked Size's label in mm (a Custom size uses the typed inches). */
	function vialLabelMm() {
		var size = selectedSize();
		if ( size && size.print_width_mm && size.print_height_mm ) {
			return { w: size.print_width_mm, h: size.print_height_mm };
		}
		var w = parseFloat( state.customWidthIn ), h = parseFloat( state.customHeightIn );
		return w > 0 && h > 0 ? { w: w * 25.4, h: h * 25.4 } : null;
	}

	var VIAL_TAB_NAMES = { pen: 'On pen', penV2: 'On pen', penV3: 'On pen', penSavvio: 'On pen', nasal: 'On bottle', box: 'On box' };

	/** "Vial View" says pen/bottle when the picked Size is for one. */
	function renameVialTab() {
		if ( ! window.YPVial3D ) {
			return;
		}
		var kind = window.YPVial3D.containerFor( selectedSize() );
		viewTabs.forEach( function ( tab ) {
			if ( 'vial' === tab.getAttribute( 'data-yp-view' ) ) {
				if ( ! tab.hasAttribute( 'data-yp-default-text' ) ) {
					tab.setAttribute( 'data-yp-default-text', tab.textContent );
				}
				tab.textContent = VIAL_TAB_NAMES[ kind ] || 'On vial';
			}
		} );
	}

	function teardownVial3d() {
		window.clearTimeout( vialTextureTimer );
		if ( vial3d ) {
			vial3d.destroy();
			vial3d = null;
		}
		if ( vialSource && vialSource.host && vialSource.host.parentNode ) {
			vialSource.host.parentNode.removeChild( vialSource.host );
		}
		vialSource = null;
	}

	function currentFinish() {
		var material = selectedMaterial();
		return material && material.swatch_finish ? material.swatch_finish : 'glossy';
	}

	function renderVial3dStage() {
		stageEl.setAttribute( 'data-view', 'vial' );
		stageEl.classList.add( 'is-3d' );
		if ( livePreviewNoteEl ) {
			livePreviewNoteEl.hidden = true;
		}
		stageEl.innerHTML =
			'<div class="yp-vial3d" data-yp-vial3d>' +
				'<span class="yp-vial3d__loading">Loading 3D preview…</span>' +
				'<span class="yp-vial3d__hint" aria-hidden="true">⟲ Drag to turn</span>' +
			'</div>';
		var host = stageEl.querySelector( '[data-yp-vial3d]' );

		vial3d = window.YPVial3D.mount( host, {
			threeUrl: yeffoprintConfigurator.threeUrl,
			container: window.YPVial3D.containerFor( selectedSize() ),
			labelMm: vialLabelMm(),
			finish: currentFinish()
		} );
		var mounted = vial3d;
		vial3d.ready.catch( function () {
			// No WebGL or the 3D file didn't load: the old vial photo.
			if ( mounted === vial3d ) {
				teardownVial3d();
				stageEl.classList.remove( 'is-3d' );
				stageEl.innerHTML = schema.vial_mockup_url ? '<img class="yp-stage__background" src="' + escapeHtml( schema.vial_mockup_url ) + '" alt="" />' : '';
			}
		} );

		if ( usesSvg() ) {
			// A hidden copy of the live label, kept in step by the same
			// calls Label View uses, then drawn onto the vial.
			var offscreen = document.createElement( 'div' );
			offscreen.className = 'yp-vial3d__source';
			offscreen.setAttribute( 'aria-hidden', 'true' );
			var liveSvg = activeSvg();
			offscreen.style.aspectRatio = liveSvg.width + ' / ' + liveSvg.height;
			document.body.appendChild( offscreen );
			var live = window.YPLabelSvg.mount( offscreen, liveSvg, {
				colors: svgColors(),
				values: stageValues(),
				placeholders: svgPlaceholders(),
				font: schema.preview_font || '',
				noteField: extraTextId(),
				qrUrl: function ( text ) {
					return yeffoprintConfigurator.restUrl + 'qr?format=png&text=' + encodeURIComponent( text );
				},
				logoUrl: logoUrl
			} );
			if ( ! live ) {
				offscreen.parentNode.removeChild( offscreen );
				return;
			}
			vialSource = { host: offscreen, label: live };
			svgLabel = {
				svg: live.svg,
				setColors: function ( c ) { live.setColors( c ); queueVialTexture(); },
				setValues: function ( v ) { live.setValues( v ); queueVialTexture(); },
				highlight: function () {},
				refit: function () { live.refit(); queueVialTexture(); },
				logoSpots: live.logoSpots
			};
			if ( document.fonts && document.fonts.ready ) {
				document.fonts.ready.then( function () { live.refit(); queueVialTexture(); } );
			}
			queueVialTexture( 0 );
		} else if ( schema.artwork_url ) {
			var img = new Image();
			img.onload = function () {
				if ( mounted === vial3d ) {
					vial3d.setLabel( img );
				}
			};
			img.src = schema.artwork_url;
		}
	}

	/** Redraws the vial's label texture shortly after the last change (typing stays smooth). */
	function queueVialTexture( delay ) {
		if ( ! vial3d || ! vialSource ) {
			return;
		}
		window.clearTimeout( vialTextureTimer );
		var mounted = vial3d;
		vialTextureTimer = window.setTimeout( function () {
			if ( mounted !== vial3d || ! vialSource ) {
				return;
			}
			window.YPVial3D.svgToCanvas( vialSource.label.svg, 2048 ).then( function ( canvas ) {
				if ( mounted === vial3d ) {
					vial3d.setLabel( canvas );
				}
			} ).catch( function () {} );
		}, undefined === delay ? 160 : delay );
	}

	/** Size/material changed while the vial is showing. */
	function syncVial3d() {
		renameVialTab();
		if ( ! vial3d ) {
			return;
		}
		vial3d.setContainer( window.YPVial3D.containerFor( selectedSize() ), vialLabelMm() );
		vial3d.setFinish( currentFinish() );
	}

	function renderStage() {
		svgLabel = null;
		teardownVial3d();
		var miniBar = document.querySelector( '[data-yp-mini-preview]' );
		if ( miniBar && 'label' !== state.view ) {
			miniBar.classList.remove( 'is-visible' );
		}
		stageEl.classList.remove( 'is-svg' );
		stageEl.classList.remove( 'is-3d' );
		stageEl.classList.remove( 'is-tall' );
		stageEl.style.aspectRatio = '';
		if ( usesSvg() && 'label' === state.view ) {
			renderSvgStage();
			return;
		}
		if ( 'vial' === state.view && uses3dVial() ) {
			renderVial3dStage();
			return;
		}

		var backgroundUrl = 'vial' === state.view ? schema.vial_mockup_url : schema.artwork_url;

		stageEl.innerHTML = backgroundUrl
			? '<img class="yp-stage__background" src="' + escapeHtml( backgroundUrl ) + '" alt="" />'
			: '';
		stageEl.setAttribute( 'data-view', state.view );
		applyStageShape();

		// A template without an SVG file shows its flat picture only, with
		// a note that the sample text on it isn't the customer's. (The old
		// per-keystroke text overlay on PNG art was retired 2026-12-16: one
		// shared field layout couldn't line up with every picture.)
		if ( livePreviewNoteEl ) {
			livePreviewNoteEl.hidden = 'label' !== state.view;
		}
		applyStageColors();
	}

	// Typing on the hot path: updates only the SVG label (QR fields wait
	// 400ms so a QR image isn't fetched per keystroke). PNG-only
	// templates show their flat picture, so typing doesn't redraw them.
	function updateStageField( fieldId ) {
		if ( svgLabel ) {
			var typed = schema.field_schema.filter( function ( f ) { return f.id === fieldId; } )[ 0 ];
			window.clearTimeout( svgQrTimer );
			if ( typed && 'qr_code' === typed.type ) {
				// Don't fetch a QR image per keystroke.
				svgQrTimer = window.setTimeout( function () {
					if ( svgLabel ) {
						svgLabel.setValues( stageValues() );
					}
					if ( logoPanel ) {
						logoPanel.refresh();
					}
				}, 400 );
			} else {
				svgLabel.setValues( stageValues() );
				refreshColorwayText();
				syncBoxMatchArt();
			}
		}
	}

	var viewTabs = Array.prototype.slice.call( root.querySelectorAll( '[data-yp-view]' ) );

	function activateViewTab( tab, focusTab ) {
		state.view = tab.getAttribute( 'data-yp-view' );

		viewTabs.forEach( function ( t ) {
			var isActive = t === tab;
			t.classList.toggle( 'is-active', isActive );
			t.setAttribute( 'aria-selected', isActive ? 'true' : 'false' );
			t.setAttribute( 'tabindex', isActive ? '0' : '-1' );
		} );

		stageEl.setAttribute( 'aria-labelledby', tab.id );

		if ( focusTab ) {
			tab.focus();
		}

		renderStage();
	}

	viewTabs.forEach( function ( tab, index ) {
		tab.addEventListener( 'click', function () {
			activateViewTab( tab, false );
		} );

		// ARIA APG "tabs" pattern: arrow keys move focus between tabs
		// and activate the newly-focused one (roving tabindex above).
		tab.addEventListener( 'keydown', function ( event ) {
			var targetIndex = null;

			if ( 'ArrowRight' === event.key || 'ArrowDown' === event.key ) {
				targetIndex = ( index + 1 ) % viewTabs.length;
			} else if ( 'ArrowLeft' === event.key || 'ArrowUp' === event.key ) {
				targetIndex = ( index - 1 + viewTabs.length ) % viewTabs.length;
			} else if ( 'Home' === event.key ) {
				targetIndex = 0;
			} else if ( 'End' === event.key ) {
				targetIndex = viewTabs.length - 1;
			}

			if ( null !== targetIndex ) {
				event.preventDefault();
				activateViewTab( viewTabs[ targetIndex ], true );
			}
		} );
	} );

	/* ---------- Pricing ---------- */

	var pricingRequestId = 0;
	var pricingDebounceTimer = null;

	function unitAdjustments() {
		var material = ( schema.materials || [] ).filter( function ( m ) { return m.id === state.materialId; } )[ 0 ];
		var size = ( schema.sizes || [] ).filter( function ( s ) { return s.id === state.sizeId; } )[ 0 ];

		return {
			material: material ? material.price_adjustment : 0,
			size: size ? size.price_adjustment : 0
		};
	}

	function totalQuantity() {
		return state.variants.reduce( function ( sum, variant ) { return sum + variant.quantity; }, 0 );
	}

	function signedCurrency( amount ) {
		return ( amount > 0 ? '+' : '' ) + formatCurrency( amount );
	}

	/* ---------- "Match your boxes" (Vial Box cross-sell) ---------- */

	var boxMatch = { on: false, mode: 'match', qty: 0, label: null, built: false };

	function boxSize() {
		return ( schema.sizes || [] ).filter( function ( s ) { return 'box' === s.layout; } )[ 0 ] || null;
	}

	/** Offered on label sizes of templates that have a Vial Box layout. */
	function boxMatchAvailable() {
		var size = selectedSize();
		return !! ( usesSvg() && schema.svg_box && schema.svg_box.markup && boxSize() && size && 'box' !== size.layout && ! state.editKey );
	}

	function boxMatchQuantity() {
		if ( ! boxMatch.on || ! boxMatchAvailable() ) {
			return 0;
		}
		return 'match' === boxMatch.mode ? totalQuantity() : Math.max( 0, parseInt( boxMatch.qty, 10 ) || 0 );
	}

	function syncBoxMatchArt() {
		if ( boxMatch.label ) {
			boxMatch.label.setColors( svgColors() );
			boxMatch.label.setValues( stageValues() );
		}
	}

	function renderBoxMatch() {
		var el = document.querySelector( '[data-yp-box-match]' );
		if ( ! el ) {
			return;
		}
		if ( ! boxMatchAvailable() ) {
			el.hidden = true;
			return;
		}
		el.hidden = false;

		if ( ! boxMatch.built ) {
			boxMatch.built = true;
			var title = escapeHtml( schema.title || 'this' );
			el.innerHTML =
				'<div class="yp-box-match__art" aria-hidden="true"><div data-yp-box-match-art></div></div>' +
				'<div class="yp-box-match__body" data-off>' +
					'<label class="yp-box-match__head"><input type="checkbox" role="switch" class="yp-box-match__switch" data-yp-box-match-switch /><strong>Add matching vial box stickers</strong></label>' +
					'<p class="yp-box-match__text">Same ' + title + ' design with your text, sized for single 3 mL vial boxes (0.88&Prime; &times; 2.25&Prime;). Printed with your labels, shipped together.</p>' +
					'<div class="yp-box-match__qty">' +
						'<button type="button" data-yp-box-mode="match" aria-pressed="true"></button>' +
						'<button type="button" data-yp-box-mode="other" aria-pressed="false">Other</button>' +
						'<input type="number" min="1" step="1" inputmode="numeric" aria-label="Box stickers" data-yp-box-qty hidden />' +
					'</div>' +
					'<div class="yp-box-match__price" data-yp-box-price></div>' +
				'</div>';

			var art = el.querySelector( '[data-yp-box-match-art]' );
			boxMatch.label = window.YPLabelSvg.mount( art, schema.svg_box, {
				colors: svgColors(),
				values: stageValues(),
				placeholders: svgPlaceholders(),
				font: schema.preview_font || '',
				logoUrl: logoUrl
			} );

			el.querySelector( '[data-yp-box-match-switch]' ).addEventListener( 'change', function ( event ) {
				boxMatch.on = event.target.checked;
				renderBoxMatch();
			} );
			el.querySelectorAll( '[data-yp-box-mode]' ).forEach( function ( button ) {
				button.addEventListener( 'click', function () {
					boxMatch.mode = button.getAttribute( 'data-yp-box-mode' );
					if ( 'other' === boxMatch.mode && ! boxMatch.qty ) {
						boxMatch.qty = totalQuantity();
					}
					renderBoxMatch();
					if ( 'other' === boxMatch.mode ) {
						el.querySelector( '[data-yp-box-qty]' ).focus();
					}
				} );
			} );
			el.querySelector( '[data-yp-box-qty]' ).addEventListener( 'input', function ( event ) {
				boxMatch.qty = parseInt( event.target.value, 10 ) || 0;
				renderBoxMatch();
			} );
		}

		var body = el.querySelector( '.yp-box-match__body' );
		if ( boxMatch.on ) {
			body.removeAttribute( 'data-off' );
		} else {
			body.setAttribute( 'data-off', '' );
		}
		el.querySelector( '[data-yp-box-mode="match"]' ).textContent = 'Match labels (' + totalQuantity() + ')';
		el.querySelectorAll( '[data-yp-box-mode]' ).forEach( function ( button ) {
			button.setAttribute( 'aria-pressed', button.getAttribute( 'data-yp-box-mode' ) === boxMatch.mode ? 'true' : 'false' );
		} );
		var qtyInput = el.querySelector( '[data-yp-box-qty]' );
		qtyInput.hidden = 'other' !== boxMatch.mode;
		if ( document.activeElement !== qtyInput ) {
			qtyInput.value = boxMatch.qty || '';
		}

		var qty = boxMatchQuantity();
		var unit = schema.base_unit_price + unitAdjustments().material + ( boxSize().price_adjustment || 0 );
		el.querySelector( '[data-yp-box-price]' ).textContent = qty ? '+' + formatCurrency( unit * qty ) + ' (' + qty + ' × ' + formatCurrency( unit ) + ')' : '';
		syncBoxMatchArt();
	}

	/* ---------- "Match the caps" (vial-cap stickers, class-cap-stickers.php) ---------- */

	var capMatch = { mode: '', built: false };

	function capLarge() {
		var size = selectedSize();
		return /\b([1-9]\d)\s*m\s*l\b/i.test( ( size && size.fit_note ) || '' );
	}

	/** Same rule as YeffoPrint_Cap_Stickers::short_name(): "BPC-157" → "BPC", "TB-500" → "TB500". */
	function capShortName( compound ) {
		var parts = String( compound || '' ).toUpperCase().trim().split( /[\s\-_\/]+/ ).map( function ( p ) {
			return p.replace( /[^A-Z0-9+]/g, '' );
		} ).filter( Boolean );
		if ( ! parts.length ) {
			return '';
		}
		if ( parts[ 0 ].length <= 2 && parts[ 1 ] ) {
			return ( parts[ 0 ] + parts[ 1 ] ).slice( 0, 5 );
		}
		return parts[ 0 ].length <= 5 ? parts[ 0 ] : parts[ 0 ].slice( 0, 4 );
	}

	/** The label's color, or ink when it's white/very light (white text has to read on it). */
	function capColor( hex ) {
		var m = /^#?([0-9a-f]{6})$/i.exec( hex || '' );
		if ( ! m ) {
			return '#E6007E';
		}
		var n = parseInt( m[ 1 ], 16 );
		var lum = ( 0.2126 * ( n >> 16 & 255 ) + 0.7152 * ( n >> 8 & 255 ) + 0.0722 * ( n & 255 ) ) / 255;
		return lum > 0.8 ? '#161B2C' : '#' + m[ 1 ].toUpperCase();
	}

	/** One cap row per label row that has a peptide name. */
	function capRows() {
		var f = schema.caps ? schema.caps.fields : null;
		if ( ! f ) {
			return [];
		}
		var colorField = ( schema.field_schema || [] ).filter( function ( x ) { return x.id === f.color; } )[ 0 ];
		return state.variants.map( function ( v ) {
			return {
				compound: String( v.values[ f.compound ] || '' ).trim(),
				strength: f.strength ? String( v.values[ f.strength ] || '' ).trim() : '',
				qty: v.quantity,
				color: capColor( colorField ? v.values[ f.color ] || colorField.default : '' )
			};
		} ).filter( function ( r ) {
			return r.compound && r.qty > 0;
		} );
	}

	function capAvailable() {
		var size = selectedSize();
		return !! ( schema.caps && size && 'box' !== size.layout && 'circle' !== size.shape && ! state.editKey );
	}

	/** Same as the sticker formula for vial caps: size price less the bulk tier, plus the default material's extras. */
	function capPrice( rows ) {
		var c = schema.caps;
		var p = capLarge() ? c.large : c.small;
		return rows.reduce( function ( sum, r ) {
			var qty = Math.max( c.min_qty || 10, r.qty );
			var tier = null;
			( c.tiers || [] ).forEach( function ( t ) { if ( qty >= t.threshold ) { tier = t; } } );
			var off = tier ? ( 'percent' === tier.type ? p.base * tier.value / 100 : Math.max( 0, p.base - tier.value ) ) : 0;
			return sum + Math.round( ( Math.max( 0, p.base - off ) + p.extra ) * qty * 100 ) / 100;
		}, 0 );
	}

	function capSvg( mode, row, size ) {
		var color = row ? row.color : '#E6007E';
		var svg = '<svg viewBox="0 0 100 100" width="' + size + '" height="' + size + '" aria-hidden="true">';
		if ( 'qr' === mode ) {
			var qr = yeffoprintConfigurator.restUrl + 'qr?format=svg&text=' + encodeURIComponent( schema.caps.sample || 'HTTPS://YEFFODESIGN.COM/V/SAMPLE' );
			return svg + '<circle cx="50" cy="50" r="50" fill="' + color + '"/><rect x="13" y="13" width="74" height="74" rx="18" fill="#fff"/>' +
				'<svg x="20.4" y="20.4" width="59.2" height="59.2" viewBox="4 4 21 21"><image href="' + escapeHtml( qr ) + '" x="0" y="0" width="29" height="29"/></svg></svg>';
		}
		var name = escapeHtml( capShortName( row ? row.compound : 'BPC' ) );
		var second = escapeHtml( row ? row.strength : '10 mg' );
		return svg + '<circle cx="50" cy="50" r="50" fill="' + color + '"/><circle cx="50" cy="50" r="43" fill="none" stroke="rgba(255,255,255,.45)" stroke-width="2"/>' +
			'<text x="50" y="' + ( second ? 52 : 60 ) + '" text-anchor="middle" font-weight="800" font-size="30" fill="#fff"' + ( name.length > 4 ? ' textLength="74" lengthAdjust="spacingAndGlyphs"' : '' ) + '>' + name + '</text>' +
			( second ? '<text x="50" y="74" text-anchor="middle" font-weight="600" font-size="13" fill="#fff">' + second + '</text>' : '' ) + '</svg>';
	}

	function renderCapMatch() {
		var el = document.querySelector( '[data-yp-cap-match]' );
		if ( ! el ) {
			return;
		}
		var rows = capAvailable() ? capRows() : [];
		if ( ! capAvailable() ) {
			el.hidden = true;
			return;
		}
		el.hidden = false;

		if ( ! capMatch.built ) {
			capMatch.built = true;
			el.innerHTML =
				'<div class="yp-cap-match__head"><strong>Match the caps</strong><span class="yp-cap-match__new">New</span></div>' +
				'<p class="yp-cap-match__text">Same name and color on top of each vial, so you can find it from above in a fridge tray.</p>' +
				'<div class="yp-cap-match__opts" role="radiogroup" aria-label="Cap stickers">' +
					'<button type="button" role="radio" data-yp-cap-mode=""><span class="yp-cap-match__none" aria-hidden="true"></span>No thanks</button>' +
					'<button type="button" role="radio" data-yp-cap-mode="dot"><span data-yp-cap-art="dot"></span>Color dot<small data-yp-cap-sub="dot"></small></button>' +
					'<button type="button" role="radio" data-yp-cap-mode="qr"><span data-yp-cap-art="qr"></span>QR + vial page<small>test report, vials left</small></button>' +
				'</div>' +
				'<div class="yp-cap-match__info" data-yp-cap-info></div>';
			el.querySelectorAll( '[data-yp-cap-mode]' ).forEach( function ( button ) {
				button.addEventListener( 'click', function () {
					capMatch.mode = button.getAttribute( 'data-yp-cap-mode' );
					renderCapMatch();
				} );
			} );
		}

		var first = rows[ 0 ] || null;
		el.querySelector( '[data-yp-cap-art="dot"]' ).innerHTML = capSvg( 'dot', first, 56 );
		el.querySelector( '[data-yp-cap-art="qr"]' ).innerHTML = capSvg( 'qr', first, 56 );
		el.querySelector( '[data-yp-cap-sub="dot"]' ).textContent = first ? [ capShortName( first.compound ), first.strength ].filter( Boolean ).join( ' · ' ) : 'name + strength';
		el.querySelectorAll( '[data-yp-cap-mode]' ).forEach( function ( button ) {
			button.setAttribute( 'aria-checked', button.getAttribute( 'data-yp-cap-mode' ) === capMatch.mode ? 'true' : 'false' );
		} );

		var count = rows.reduce( function ( n, r ) { return n + Math.max( schema.caps.min_qty || 10, r.qty ); }, 0 );
		var size = capLarge() ? '0.75&Prime; round &middot; fits 10 mL caps' : '0.5&Prime; round &middot; fits 2 &amp; 3 mL caps';
		el.querySelector( '[data-yp-cap-info]' ).innerHTML = ! rows.length
			? '<p>Type your peptide name above and the cap stickers fill in from it.</p>'
			: '<p><b>' + size + '</b> <span>from your label size</span></p>' +
				'<p><b>' + count + ' cap stickers</b> <span>one per label' + ( rows.length > 1 ? ', ' + rows.length + ' names' : '' ) + '</span></p>' +
				( capMatch.mode ? '<p class="yp-cap-match__price"><span>Caps</span><b>+' + formatCurrency( capPrice( rows ) ) + '</b></p>' : '' ) +
				( 'qr' === capMatch.mode ? '<p class="yp-cap-match__note">Each name gets its own QR link and vial page. Fill in the batch, test report and vials left later in My Account &rsaquo; QR Links.</p>' : '' );
	}

	function capMatchMode() {
		return capAvailable() && capRows().length ? capMatch.mode : '';
	}

	function renderSummary() {
		renderBoxMatch();
		renderCapMatch();
		renderEstimatedSummary();
		renderBulkPricingTable();
		window.clearTimeout( pricingDebounceTimer );
		pricingDebounceTimer = window.setTimeout( fetchAuthoritativePricing, 300 );
	}

	/**
	 * Direct request: "a bulk pricing table on the template order page
	 * so customers can see the savings if they order more... dynamic
	 * and show whatever tiered pricing is assigned." Same "instant
	 * client-side estimate" precedent renderEstimatedSummary() above
	 * already established — this table is purely informational (never
	 * what Add to Cart actually submits, that's still always the
	 * server-validated /pricing/calculate result via
	 * fetchAuthoritativePricing()), so computing it here from schema's
	 * own base_unit_price/tiers plus the currently selected size/
	 * material's adjustments — the exact same inputs
	 * YeffoPrint_Pricing_Rule::calculate() itself takes — needs no
	 * extra round trip and can update instantly as the customer changes
	 * size/material/quantity, same as the estimate above.
	 *
	 * V2 (direct follow-up report: "the ? doesn't work... I also always
	 * want it visible"): originally a small info-button next to Quantity
	 * that opened this table in a drawer modal. Dropped the modal
	 * entirely — this now renders straight into its own always-on
	 * section of the page (right below Quantity), so there's no click
	 * required and nothing that can silently fail to open. The section
	 * always shows once the page finishes loading; if the active Pricing
	 * Rule genuinely has no discount tiers configured yet, it shows a
	 * plain "not available yet" note instead of an empty table rather
	 * than disappearing.
	 */
	function renderBulkPricingTable() {
		var sectionEl = document.querySelector( '[data-yp-bulk-pricing-section]' );
		var el = document.querySelector( '[data-yp-bulk-pricing-table]' );
		var tiers = ( schema && schema.tiers ) || [];

		if ( sectionEl ) {
			sectionEl.hidden = false;
		}

		if ( ! el ) {
			return;
		}

		if ( ! tiers.length ) {
			el.innerHTML = '<p class="yp-bulk-pricing__empty">Bulk pricing isn\'t available for this design yet — check back soon.</p>';
			return;
		}

		var adjustments = unitAdjustments();
		var base = schema.base_unit_price;
		var fullPricePerUnit = base + adjustments.material + adjustments.size;
		var currentQty = totalQuantity();

		// One row for "no discount yet" (threshold 1) plus one per
		// configured tier — mirrors exactly how YeffoPrint_Pricing_Rule::calculate()
		// itself resolves a tier: highest threshold at or below the
		// quantity in question wins.
		var rows = [ { threshold: 1, discountPerUnit: 0 } ].concat( tiers.map( function ( tier ) {
			var discountPerUnit = 'percent' === tier.type
				? base * ( tier.value / 100 )
				: Math.max( 0, base - tier.value );
			return { threshold: tier.threshold, discountPerUnit: discountPerUnit };
		} ) );

		var activeIndex = 0;
		rows.forEach( function ( row, index ) {
			if ( currentQty >= row.threshold ) {
				activeIndex = index;
			}
		} );

		el.innerHTML =
			'<table class="yp-bulk-pricing-table">' +
				'<thead><tr><th>Quantity</th><th>Price per ' + unitNoun() + '</th><th>You save</th></tr></thead>' +
				'<tbody>' +
					rows.map( function ( row, index ) {
						var discountedBase = Math.max( 0, base - row.discountPerUnit );
						var perUnit = discountedBase + adjustments.material + adjustments.size;
						var savingsPct = fullPricePerUnit > 0 ? Math.round( ( row.discountPerUnit / fullPricePerUnit ) * 100 ) : 0;

						return (
							'<tr' + ( index === activeIndex ? ' class="is-active"' : '' ) + '>' +
								'<td>' + row.threshold + '+</td>' +
								'<td>' + formatCurrency( perUnit ) + '</td>' +
								'<td>' + ( savingsPct > 0 ? savingsPct + '%' : '—' ) + '</td>' +
							'</tr>'
						);
					} ).join( '' ) +
				'</tbody>' +
			'</table>';
	}

	function renderEstimatedSummary() {
		var adjustments = unitAdjustments();
		var perUnit = schema.base_unit_price + adjustments.material + adjustments.size;
		var qty = totalQuantity();

		renderBreakdown( {
			label: 'Estimated total',
			total: perUnit * qty,
			lines: [
				'Base: ' + formatCurrency( schema.base_unit_price ) + '/' + unitNoun(),
				adjustments.material ? 'Material: ' + signedCurrency( adjustments.material ) + '/' + unitNoun() : null,
				adjustments.size ? 'Size: ' + signedCurrency( adjustments.size ) + '/' + unitNoun() : null,
				'Quantity: ' + qty
			],
			note: 'Confirming final price…'
		} );
	}

	function fetchAuthoritativePricing() {
		var qty = totalQuantity();
		var requestId = ++pricingRequestId;
		var url = yeffoprintConfigurator.restUrl + 'pricing/calculate?quantity=' + qty +
			( state.sizeId ? '&size_id=' + state.sizeId : '' ) +
			( state.materialId ? '&material_id=' + state.materialId : '' ) +
			// Editing a batch already in the cart: exclude its own (pre-edit)
			// quantity from the bulk-discount count, or it'd double-count
			// against the new quantity being previewed here.
			( state.editKey ? '&exclude_cart_item_key=' + encodeURIComponent( state.editKey ) : '' );

		fetch( url, signedInFetchOptions() )
			.then( function ( response ) {
				return response.ok ? response.json() : Promise.reject( new Error( 'pricing-request-failed' ) );
			} )
			.then( function ( data ) {
				if ( requestId === pricingRequestId ) {
					renderAuthoritativeSummary( data );
				}
			} )
			.catch( function () {
				if ( requestId === pricingRequestId ) {
					var note = summaryEl.querySelector( '.yp-configurator__summary-note' );
					if ( note ) {
						note.textContent = "Couldn't confirm final pricing — showing an estimate.";
					}
				}
			} );
	}

	function renderAuthoritativeSummary( data ) {
		renderBreakdown( {
			label: 'Total',
			total: data.total,
			lines: [
				'Base: ' + formatCurrency( data.base_unit_price ) + '/' + unitNoun(),
				data.material_adjustment ? 'Material: ' + signedCurrency( data.material_adjustment ) + '/' + unitNoun() : null,
				data.size_adjustment ? 'Size: ' + signedCurrency( data.size_adjustment ) + '/' + unitNoun() : null,
				'Quantity: ' + data.quantity,
				data.applied_tier ? 'Bulk discount: −' + formatCurrency( data.discount_per_unit ) + '/' + unitNoun() : null
			],
			note: 'Before shipping — confirmed at checkout.',
			nudge: tierNudgeHtml( data.next_tier )
		} );
	}

	/**
	 * "Add 150 more labels and every label drops to $0.20." Direct
	 * request (2026-12-09). The server works out the next tier from the
	 * whole cart plus this batch (class-tier-nudge.php), so this only
	 * words it. Empty when they're already on the top tier.
	 */
	function tierNudgeHtml( offer ) {
		if ( ! offer || ! offer.labels_needed ) {
			return '';
		}
		var needed = parseInt( offer.labels_needed, 10 );
		var add = 'Add ' + needed.toLocaleString() + ' more label' + ( 1 === needed ? '' : 's' );
		var headline = null !== offer.unit_price
			? add + ' and every label drops to ' + formatCurrency( offer.unit_price ) + '.'
			: add + ' and every label drops another ' + formatCurrency( offer.drop_per_label ) + '.';
		var detail = ( null !== offer.current_unit_price ? 'You\'re at ' + formatCurrency( offer.current_unit_price ) + ' a label now. ' : '' ) +
			'Labels from any design in your cart count toward it.';
		return '<div class="yp-tier-nudge" role="note">' +
			'<span class="yp-tier-nudge__eyebrow">Bulk discount</span>' +
			'<strong>' + escapeHtml( headline ) + '</strong>' +
			'<span>' + escapeHtml( detail ) + '</span>' +
		'</div>';
	}

	function renderBreakdown( summary ) {
		var lines = summary.lines.filter( function ( line ) { return line; } );

		summaryEl.innerHTML =
			'<div class="yp-configurator__summary-row">' +
				'<span>' + escapeHtml( summary.label ) + '</span>' +
				'<strong>' + formatCurrency( summary.total ) + '</strong>' +
			'</div>' +
			'<ul class="yp-configurator__summary-lines">' +
				lines.map( function ( line ) { return '<li>' + escapeHtml( line ) + '</li>'; } ).join( '' ) +
			'</ul>' +
			'<small class="yp-configurator__summary-note">' + escapeHtml( summary.note ) + '</small>' +
			( summary.nudge || '' );

		if ( stickyTotalEl ) {
			stickyTotalEl.textContent = formatCurrency( summary.total ) + ' (' + totalQuantity() + ' ' + unitNoun() + 's)';
		}
	}

	/* ---------- Add to Cart ---------- */

	var cartStatusEl = null;

	function showCartStatus( message, isError ) {
		var el = ensureCartStatusEl();
		el.textContent = message;
		el.classList.toggle( 'is-error', !! isError );
	}

	function clearCartStatus() {
		if ( cartStatusEl ) {
			cartStatusEl.remove();
			cartStatusEl = null;
		}
	}

	function ensureCartStatusEl() {
		if ( ! cartStatusEl ) {
			cartStatusEl = document.createElement( 'div' );
			cartStatusEl.className = 'yp-configurator__cart-status';
			summaryEl.insertAdjacentElement( 'afterend', cartStatusEl );
		}
		return cartStatusEl;
	}

	// Both this endpoint's own explicit nonce check (class-rest-
	// security.php) and WordPress core's own cookie/nonce check (which
	// runs even earlier, before any endpoint code) reject the same
	// underlying problem — a stale nonce that no longer matches the
	// visitor's actual session — under two different error codes.
	var NONCE_ERROR_CODES = [ 'rest_cookie_invalid_nonce', 'yeffoprint_invalid_nonce' ];

	function submitAddToCart( isRetry ) {
		clearCartStatus();

		if ( needsCustomSize() && ! customSizeValid() ) {
			showCartStatus( 'Enter your label’s width and height (0.25 to 24 inches) under Size.', true );
			if ( customSizeEl ) {
				customSizeEl.classList.add( 'is-invalid' );
				customSizeEl.scrollIntoView( { behavior: 'smooth', block: 'center' } );
				customSizeEl.querySelector( parseFloat( state.customWidthIn ) >= 0.25 ? '[data-yp-custom-height]' : '[data-yp-custom-width]' ).focus( { preventScroll: true } );
			}
			return;
		}

		if ( ! strengthUnitsOk() ) {
			return;
		}

		if ( proofConfirm && ! proofConfirm.require() ) {
			return;
		}

		addToCartButtons.forEach( function ( button ) {
			button.disabled = true;
		} );

		var payload = {
			template_id: schema.id,
			size_id: state.sizeId,
			material_id: state.materialId,
			variants: state.variants.map( function ( variant ) {
				return { quantity: variant.quantity, values: sizeValues( variant ) };
			} )
		};

		if ( holoSelected() ) {
			payload.holo_border = state.holoBorder ? 'yes' : 'no';
		}

		if ( state.brandId && 'none' !== state.brandId ) {
			payload.brand_id = state.brandId;
		}

		if ( needsCustomSize() ) {
			payload.custom_width_in = parseFloat( state.customWidthIn );
			payload.custom_height_in = parseFloat( state.customHeightIn );
		}

		if ( state.editKey ) {
			payload.edit_key = state.editKey;
		}

		if ( boxMatchQuantity() > 0 ) {
			payload.box_quantity = boxMatchQuantity();
		}

		if ( capMatchMode() ) {
			payload.caps = capMatchMode();
		}

		fetch( yeffoprintConfigurator.restUrl + 'cart/add', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json', 'X-WP-Nonce': yeffoprintConfigurator.nonce },
			body: JSON.stringify( payload )
		} )
			.then( function ( response ) {
				return response.json().then( function ( data ) {
					return { ok: response.ok, data: data };
				} );
			} )
			.then( function ( result ) {
				if ( ! result.ok && ! isRetry && result.data && NONCE_ERROR_CODES.indexOf( result.data.code ) !== -1 ) {
					// The nonce baked into this page at load time no
					// longer matches the visitor's session — most often
					// because the page itself was served from a cache
					// that predates it (functions.php has the full
					// reasoning). Fetching a fresh one only needs the
					// *current*, still-valid session cookie, so this
					// recovers silently instead of surfacing an error a
					// visitor would have no way to understand or act on.
					fetchFreshNonceAndRetry();
					return;
				}

				addToCartButtons.forEach( function ( button ) {
					button.disabled = false;
				} );

				if ( ! result.ok ) {
					showCartStatus( ( result.data && result.data.message ) || "Couldn't add this to your cart.", true );
					return;
				}

				document.dispatchEvent( new CustomEvent( 'yp:cart-updated', {
					detail: {
						count: result.data.cart_count,
						drawerHtml: result.data.drawer_html
					}
				} ) );

				if ( state.editKey ) {
					showCartStatus( 'Cart updated.', false );
				} else if ( result.data.caps_error ) {
					showCartStatus( 'Your labels are in the cart, but the cap stickers weren’t added: ' + result.data.caps_error, true );
				}
			} )
			.catch( function () {
				addToCartButtons.forEach( function ( button ) {
					button.disabled = false;
				} );
				showCartStatus( "Couldn't reach the server — please try again.", true );
			} );
	}

	function fetchFreshNonceAndRetry() {
		fetch( yeffoprintConfigurator.restUrl + 'session/nonce' )
			.then( function ( response ) {
				return response.ok ? response.json() : Promise.reject( new Error( 'nonce-refresh-failed' ) );
			} )
			.then( function ( data ) {
				yeffoprintConfigurator.nonce = data.nonce;
				submitAddToCart( /* isRetry */ true );
			} )
			.catch( function () {
				addToCartButtons.forEach( function ( button ) {
					button.disabled = false;
				} );
				showCartStatus( 'Your session has expired — please refresh the page and try again.', true );
			} );
	}

	addToCartButtons.forEach( function ( button ) {
		// Not `addEventListener( 'click', submitAddToCart )` directly —
		// that would pass the click Event itself as submitAddToCart's
		// first argument (isRetry), which is truthy, making every fresh
		// click look like a retry and skip the one-time nonce-refresh
		// path above entirely.
		button.addEventListener( 'click', function () {
			submitAddToCart( false );
		} );
	} );

	/* ---------- Save this design ---------- */
	// Logged-in customers POST /saved-designs immediately. Guests POST
	// /saved-designs/pending (class-guest-saved-design.php), which stashes
	// the batch in the WooCommerce session + a durable token. Guests can
	// email themselves a resume link (?pending=) or log in so the batch
	// is claimed into a real yp_saved_design. Buttons stay visible either
	// way (templates/*.html can't conditionally omit them).

	var pendingSaveToken = null;

	function showGuestSavePanel( resultData ) {
		pendingSaveToken = resultData.token || null;
		var el = ensureCartStatusEl();
		el.classList.remove( 'is-error' );
		el.innerHTML =
			'<p class="yp-configurator__save-msg">' + escapeHtml( resultData.message || 'Design saved for this browser.' ) + '</p>' +
			'<form class="yp-configurator__email-save" data-yp-email-save>' +
				'<label class="screen-reader-text" for="yp-pending-email">Email</label>' +
				'<input id="yp-pending-email" type="email" name="email" required placeholder="Email yourself a link" autocomplete="email" />' +
				'<button type="submit" class="wp-block-button__link is-style-outline">Email link</button>' +
			'</form>' +
			( resultData.login_url
				? '<p class="yp-configurator__save-login"><a href="' + escapeHtml( resultData.login_url ) + '">Log in to keep it under Saved Designs</a></p>'
				: '' );

		var form = el.querySelector( '[data-yp-email-save]' );
		if ( form ) {
			form.addEventListener( 'submit', function ( event ) {
				event.preventDefault();
				submitPendingEmail( form );
			} );
		}
	}

	function submitPendingEmail( form ) {
		var emailInput = form.querySelector( 'input[type="email"]' );
		var email = emailInput ? emailInput.value.trim() : '';
		var submitBtn = form.querySelector( 'button[type="submit"]' );

		if ( ! email || ! pendingSaveToken ) {
			showCartStatus( 'Enter an email address to get your resume link.', true );
			return;
		}

		if ( submitBtn ) {
			submitBtn.disabled = true;
		}

		fetch( yeffoprintConfigurator.restUrl + 'saved-designs/pending/email', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json', 'X-WP-Nonce': yeffoprintConfigurator.nonce },
			body: JSON.stringify( { token: pendingSaveToken, email: email } )
		} )
			.then( function ( response ) {
				return response.json().then( function ( data ) {
					return { ok: response.ok, data: data };
				} );
			} )
			.then( function ( result ) {
				if ( submitBtn ) {
					submitBtn.disabled = false;
				}
				if ( ! result.ok ) {
					showCartStatus( ( result.data && result.data.message ) || "Couldn't send that email.", true );
					return;
				}
				showCartStatus( result.data.message || 'Check your email for a link to finish this design anytime.', false );
			} )
			.catch( function () {
				if ( submitBtn ) {
					submitBtn.disabled = false;
				}
				showCartStatus( "Couldn't reach the server — please try again.", true );
			} );
	}

	if ( saveDesignButtons.length ) {
		if ( ! yeffoprintConfigurator.isLoggedIn ) {
			saveDesignButtons.forEach( function ( button ) {
				button.textContent = button.closest( '[data-yp-sticky-bar]' ) ? 'Save' : 'Save this design';
			} );
		}

		saveDesignButtons.forEach( function ( saveDesignButton ) {
			saveDesignButton.addEventListener( 'click', function () {
				clearCartStatus();
				saveDesignButtons.forEach( function ( button ) {
					button.disabled = true;
				} );

				var payload = {
					template_id: schema.id,
					size_id: state.sizeId,
					material_id: state.materialId,
					variants: state.variants.map( function ( variant ) {
						return { quantity: variant.quantity, values: sizeValues( variant ) };
					} )
				};

				var endpoint = yeffoprintConfigurator.isLoggedIn
					? 'saved-designs'
					: 'saved-designs/pending';

				fetch( yeffoprintConfigurator.restUrl + endpoint, {
					method: 'POST',
					headers: { 'Content-Type': 'application/json', 'X-WP-Nonce': yeffoprintConfigurator.nonce },
					body: JSON.stringify( payload )
				} )
					.then( function ( response ) {
						return response.json().then( function ( data ) {
							return { ok: response.ok, data: data };
						} );
					} )
					.then( function ( result ) {
						saveDesignButtons.forEach( function ( button ) {
							button.disabled = false;
						} );

						if ( ! result.ok ) {
							showCartStatus( ( result.data && result.data.message ) || "Couldn't save this design.", true );
							return;
						}

						if ( result.data && result.data.pending ) {
							if ( result.data.emailed ) {
								showCartStatus( result.data.message || 'Check your email for a link to finish this design anytime.', false );
								return;
							}
							showGuestSavePanel( result.data );
							return;
						}

						showCartStatus( 'Design saved — find it under Saved Designs in My Account.', false );
					} )
					.catch( function () {
						saveDesignButtons.forEach( function ( button ) {
							button.disabled = false;
						} );
						showCartStatus( "Couldn't reach the server — please try again.", true );
					} );
			} );
		} );
	}

	init();
} )();
