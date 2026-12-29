/**
 * Pricing Rules — the first screen backed by a genuinely new admin
 * REST endpoint (`/admin/pricing-rule`, includes/rest/admin/class-admin-pricing-controller.php)
 * rather than WP core's own `/wp/v2/{type}` routes: `yp_pricing_rule`
 * has no REST-registered meta at all, so there was nothing core could
 * expose. Unlike every earlier screen, this edits "the one active
 * record" directly in the page (no list, no drawer, no id in the
 * URL) — there's only ever one thing to edit.
 *
 * Two independent bulk-discount tier repeaters (label + sticker) are
 * built the same way: tier rows are read straight from their table's
 * live DOM inputs at save time, not mirrored into a parallel JS array
 * — add/remove only ever appends or removes a `<tr>`, so there's
 * nothing to keep in sync between "what's on screen" and "what gets
 * saved."
 */

( function () {
	'use strict';

	var YP = window.YPAdminApp;
	if ( ! YP ) {
		return;
	}

	function endpoint() {
		return yeffoprintAdminApp.restUrl + 'admin/pricing-rule';
	}

	function tierRowHtml( tier, tierTypes ) {
		tier = tier || { threshold: '', type: Object.keys( tierTypes )[ 0 ], value: '' };
		return (
			'<tr>' +
				'<td data-label="Min. quantity" class="yp-stack-half"><input type="number" min="1" step="1" inputmode="numeric" data-tier-threshold aria-label="Min. quantity" value="' + YP.escapeAttr( tier.threshold ) + '" /></td>' +
				'<td data-label="Discount type" class="yp-stack-half"><select data-tier-type aria-label="Discount type">' +
					Object.keys( tierTypes ).map( function ( key ) {
						return '<option value="' + key + '"' + ( tier.type === key ? ' selected' : '' ) + '>' + YP.escapeHtml( tierTypes[ key ] ) + '</option>';
					} ).join( '' ) +
				'</select></td>' +
				'<td data-label="Value" class="yp-stack-half"><input type="number" min="0" step="0.01" inputmode="decimal" data-tier-value aria-label="Value" value="' + YP.escapeAttr( tier.value ) + '" /></td>' +
				'<td class="yp-stack-remove yp-stack-half"><button type="button" class="yp-row-action" data-yp-remove-row aria-label="Remove tier">&times;</button></td>' +
			'</tr>'
		);
	}

	function wireRemoveButtons( tbody ) {
		tbody.querySelectorAll( '[data-yp-remove-row]' ).forEach( function ( button ) {
			if ( button._wired ) {
				return;
			}
			button._wired = true;
			button.addEventListener( 'click', function () {
				button.closest( 'tr' ).remove();
			} );
		} );
	}

	function readTierRows( tbody ) {
		return Array.prototype.map.call( tbody.querySelectorAll( 'tr' ), function ( row ) {
			return {
				threshold: parseInt( row.querySelector( '[data-tier-threshold]' ).value, 10 ) || 0,
				type: row.querySelector( '[data-tier-type]' ).value,
				value: parseFloat( row.querySelector( '[data-tier-value]' ).value ) || 0
			};
		} ).filter( function ( tier ) { return tier.threshold > 0; } );
	}

	function adjustmentFieldsHtml( idPrefix, map, labels ) {
		return Object.keys( labels ).map( function ( key ) {
			return (
				'<div class="yp-field">' +
					'<label for="' + idPrefix + '-' + key + '">' + YP.escapeHtml( labels[ key ] ) + '</label>' +
					'<input type="number" step="0.01" id="' + idPrefix + '-' + key + '" data-adjustment="' + key + '" value="' + YP.escapeAttr( map[ key ] || 0 ) + '" />' +
				'</div>'
			);
		} ).join( '' );
	}

	function readAdjustments( containerEl ) {
		var result = {};
		containerEl.querySelectorAll( '[data-adjustment]' ).forEach( function ( input ) {
			result[ input.getAttribute( 'data-adjustment' ) ] = parseFloat( input.value ) || 0;
		} );
		return result;
	}

	YP.views.pricing = function ( viewEl ) {
		viewEl.innerHTML = '<p class="yp-app__intro">Loading pricing&hellip;</p>';

		YP.request( endpoint() )
			.then( function ( schema ) {
				render( schema );
			} )
			.catch( function ( error ) {
				viewEl.innerHTML = '<p class="yp-app__intro">Couldn’t load pricing: ' + YP.escapeHtml( error.message ) + '</p>';
			} );

		function render( schema ) {
			viewEl.innerHTML =
				'<p class="yp-app__intro">Base pricing, bulk-discount tiers, and Custom Sticker rates. Changes apply to the storefront immediately.</p>' +
				'<div data-yp-save-status></div>' +

				'<div class="yp-panel">' +
					'<div class="yp-panel__head"><h2>Base Pricing</h2></div>' +
					'<div class="yp-form__row">' +
						'<div class="yp-field"><label for="yp-base-price">Base price per label ($)</label><input type="number" step="0.01" min="0" id="yp-base-price" value="' + YP.escapeAttr( schema.base_unit_price ) + '" /></div>' +
						'<div class="yp-field"><label for="yp-design-fee">Custom design fee ($)</label><input type="number" step="0.01" min="0" id="yp-design-fee" value="' + YP.escapeAttr( schema.custom_design_fee ) + '" /></div>' +
					'</div>' +
					'<p class="yp-panel__hint">Material and size price adjustments are set on each Material/Size record (Materials, Sizes).</p>' +
				'</div>' +

				'<div class="yp-panel">' +
					'<div class="yp-panel__head"><h2>Bulk Discount Tiers</h2><button type="button" class="wp-block-button__link is-style-outline" data-yp-add-tier>+ Add tier</button></div>' +
					'<table class="yp-tier-table yp-stack-rows"><thead><tr><th>Min. quantity</th><th>Discount type</th><th>Value</th><th></th></tr></thead>' +
						'<tbody data-yp-label-tiers>' + schema.tiers.map( function ( t ) { return tierRowHtml( t, schema.tier_types ); } ).join( '' ) + '</tbody>' +
					'</table>' +
					'<p class="yp-panel__hint">The highest threshold at or below the customer’s combined label count applies to their whole order. The discount only ever applies to the base price — material/size upcharges are always added on top afterward, at full price.</p>' +
				'</div>' +

				'<div class="yp-panel">' +
					'<div class="yp-panel__head"><h2>Sticker Pricing</h2></div>' +
					'<div class="yp-form__row">' +
						'<div class="yp-field"><label for="yp-sticker-base">Custom size base ($ per sticker)</label><input type="number" step="0.01" min="0" id="yp-sticker-base" value="' + YP.escapeAttr( schema.sticker.custom_base_per_sticker ) + '" /></div>' +
						'<div class="yp-field"><label for="yp-sticker-rate">Custom size rate ($ per sq. inch)</label><input type="number" step="0.001" min="0" id="yp-sticker-rate" value="' + YP.escapeAttr( schema.sticker.custom_rate_per_sq_in ) + '" /></div>' +
						'<div class="yp-field"><label for="yp-sticker-min-area">Smallest billed area (sq. in)</label><input type="number" step="0.25" min="0" id="yp-sticker-min-area" value="' + YP.escapeAttr( schema.sticker.custom_min_area_sq_in ) + '" /></div>' +
						'<div class="yp-field"><label for="yp-sticker-min-qty">Minimum stickers per design</label><input type="number" step="1" min="1" id="yp-sticker-min-qty" value="' + YP.escapeAttr( schema.sticker.min_quantity ) + '" /></div>' +
					'</div>' +
					'<p class="yp-panel__hint">Custom size price = base + rate &times; width &times; height, never billed below the smallest area (4 sq. in = 2″ &times; 2″). Custom sizes go up to ' + YP.escapeHtml( String( schema.sticker.custom_max_short_in ) ) + '″ on the short side and ' + YP.escapeHtml( String( schema.sticker.custom_max_long_in ) ) + '″ on the long side. Preset sizes use their own fixed price (Sticker Sizes screen).</p>' +
					'<div class="yp-field--checkbox yp-field"><input type="checkbox" id="yp-white-ink"' + ( schema.sticker.white_ink ? ' checked' : '' ) + ' /><label for="yp-white-ink">White ink is loaded in the printer</label></div>' +
					'<p class="yp-panel__hint">While this is off, Clear stickers and decals don’t offer “Print white under my art”, and the page tells shoppers their colors will be see-through.</p>' +
					'<p><strong>Sticker sheets (several designs on one sheet, priced per sheet)</strong></p>' +
					'<div class="yp-form__row">' +
						'<div class="yp-field"><label for="yp-sheet-mult">Sheet multiplier</label><input type="number" step="0.05" min="0" id="yp-sheet-mult" value="' + YP.escapeAttr( schema.sticker.sheet_multiplier ) + '" /></div>' +
						'<div class="yp-field"><label for="yp-sheet-sizes">Sheet sizes (inches, comma separated)</label><input type="text" id="yp-sheet-sizes" value="' + YP.escapeAttr( ( schema.sticker.sheet_sizes || [] ).map( function ( z ) { return z.width_in + 'x' + z.height_in; } ).join( ', ' ) ) + '" placeholder="4x6, 5.5x8.5, 8.5x11" /></div>' +
					'</div>' +
					'<p class="yp-panel__hint">Price per sheet = (custom size base + rate &times; sheet width &times; height) &times; multiplier. Right now: <span data-yp-sheet-prices>' + YP.escapeHtml( ( schema.sticker.sheet_sizes || [] ).map( function ( z ) { return z.width_in + '″ × ' + z.height_in + '″ $' + Number( z.price ).toFixed( 2 ); } ).join( ' · ' ) ) + '</span>. No minimum. Percent bulk tiers apply, counting every sticker on the sheets; the material add-on and the Sticker Sheet type adjustment are charged once per sheet.</p>' +
					'<p><strong>Sticker type adjustment ($, added to size price)</strong></p>' +
					'<div class="yp-form__row" data-yp-type-adjustments>' + adjustmentFieldsHtml( 'yp-sticker-type', schema.sticker.type_adjustments, schema.sticker.types ) + '</div>' +
					'<p><strong>Shape adjustment ($, added to size price)</strong></p>' +
					'<div class="yp-form__row" data-yp-shape-adjustments>' + adjustmentFieldsHtml( 'yp-sticker-shape', schema.sticker.shape_adjustments, schema.sticker.shapes ) + '</div>' +
				'</div>' +

				'<div class="yp-panel">' +
					'<div class="yp-panel__head"><h2>Sticker Bulk Discount Tiers</h2><button type="button" class="wp-block-button__link is-style-outline" data-yp-add-sticker-tier>+ Add tier</button></div>' +
					'<table class="yp-tier-table yp-stack-rows"><thead><tr><th>Min. quantity</th><th>Discount type</th><th>Value</th><th></th></tr></thead>' +
						'<tbody data-yp-sticker-tiers>' + schema.sticker.tiers.map( function ( t ) { return tierRowHtml( t, schema.tier_types ); } ).join( '' ) + '</tbody>' +
					'</table>' +
					'<p class="yp-panel__hint">Same rules as the label tiers above, evaluated separately against the customer’s combined sticker quantity — never mixed with label orders.</p>' +
				'</div>' +

				packPanelHtml( schema.sticker_packs ) +
				foodPanelHtml( schema.food_labels ) +
				decalPanelHtml( schema.car_decals ) +
				windowPanelHtml( schema.window_decals ) +
				bundlePanelHtml( schema.brand_bundles ) +
				wrapPanelHtml( schema.pen_wraps ) +
				skinPanelHtml( schema.phone_skins ) +
				cardSkinPanelHtml( schema.card_skins ) +

				'<button type="button" class="wp-block-button__link is-style-accent" data-yp-save>Save Pricing</button>';

			var decalTierBody = viewEl.querySelector( '[data-yp-decal-tiers]' );
			if ( decalTierBody ) {
				wireRemoveButtons( decalTierBody );
				viewEl.querySelector( '[data-yp-add-decal-tier]' ).addEventListener( 'click', function () {
					decalTierBody.insertAdjacentHTML( 'beforeend', decalTierRowHtml( null ) );
					wireRemoveButtons( decalTierBody );
				} );
			}

			var wrapTierBody = viewEl.querySelector( '[data-yp-wrap-tiers]' );
			if ( wrapTierBody ) {
				wireRemoveButtons( wrapTierBody );
				viewEl.querySelector( '[data-yp-add-wrap-tier]' ).addEventListener( 'click', function () {
					wrapTierBody.insertAdjacentHTML( 'beforeend', wrapTierRowHtml( null ) );
					wireRemoveButtons( wrapTierBody );
				} );
			}

			var cardTierBody = viewEl.querySelector( '[data-yp-card-tiers]' );
			if ( cardTierBody ) {
				wireRemoveButtons( cardTierBody );
				viewEl.querySelector( '[data-yp-add-card-tier]' ).addEventListener( 'click', function () {
					cardTierBody.insertAdjacentHTML( 'beforeend', skinTierRowHtml( null ) );
					wireRemoveButtons( cardTierBody );
				} );
			}
			var skinTierBody = viewEl.querySelector( '[data-yp-skin-tiers]' );
			if ( skinTierBody ) {
				wireRemoveButtons( skinTierBody );
				viewEl.querySelector( '[data-yp-add-skin-tier]' ).addEventListener( 'click', function () {
					skinTierBody.insertAdjacentHTML( 'beforeend', skinTierRowHtml( null ) );
					wireRemoveButtons( skinTierBody );
				} );
			}

			var labelTierBody = viewEl.querySelector( '[data-yp-label-tiers]' );
			var stickerTierBody = viewEl.querySelector( '[data-yp-sticker-tiers]' );
			var typeAdjustmentsEl = viewEl.querySelector( '[data-yp-type-adjustments]' );
			var shapeAdjustmentsEl = viewEl.querySelector( '[data-yp-shape-adjustments]' );
			var statusEl = viewEl.querySelector( '[data-yp-save-status]' );

			wireRemoveButtons( labelTierBody );
			wireRemoveButtons( stickerTierBody );

			viewEl.querySelector( '[data-yp-add-tier]' ).addEventListener( 'click', function () {
				labelTierBody.insertAdjacentHTML( 'beforeend', tierRowHtml( null, schema.tier_types ) );
				wireRemoveButtons( labelTierBody );
			} );
			viewEl.querySelector( '[data-yp-add-sticker-tier]' ).addEventListener( 'click', function () {
				stickerTierBody.insertAdjacentHTML( 'beforeend', tierRowHtml( null, schema.tier_types ) );
				wireRemoveButtons( stickerTierBody );
			} );

			viewEl.querySelector( '[data-yp-save]' ).addEventListener( 'click', function () {
				save( {
					saveButton: viewEl.querySelector( '[data-yp-save]' ),
					statusEl: statusEl,
					labelTierBody: labelTierBody,
					stickerTierBody: stickerTierBody,
					typeAdjustmentsEl: typeAdjustmentsEl,
					shapeAdjustmentsEl: shapeAdjustmentsEl
				} );
			} );
		}

		// Sticker packs (/sticker-packs/): one flat price per pack, per collection
		// (thank-you, vial tops, candle & jar). `collections` comes from
		// YeffoPrint_Sticker_Packs::admin_prices().
		var PACK_GROUPS = [
			[ 'premade', 'Ready-made design' ],
			[ 'personal', 'With their own text, logo or QR code' ],
			[ 'finish', 'Extra for holographic / prism / metallic' ]
		];

		function packPanelHtml( collections ) {
			if ( ! collections || ! collections.length ) {
				return '';
			}
			return '<div class="yp-panel">' +
				'<div class="yp-panel__head"><h2>Sticker Packs</h2></div>' +
				collections.map( function ( c ) {
					var groups = PACK_GROUPS.filter( function ( g ) { return ! ( c.personal_only && 'premade' === g[ 0 ] ); } );
					return '<h3 class="yp-panel__sub">' + YP.escapeHtml( c.name ) + '</h3>' +
						'<table class="yp-tier-table yp-stack-rows"><thead><tr><th>Price per pack</th>' + c.packs.map( function ( n ) { return '<th>' + n + ' pack</th>'; } ).join( '' ) + '</tr></thead><tbody>' +
						groups.map( function ( g ) {
							var label = c.personal_only && 'personal' === g[ 0 ] ? 'Price' : g[ 1 ];
							return '<tr><td>' + YP.escapeHtml( label ) + '</td>' + c.packs.map( function ( n ) {
								var v = c.prices[ g[ 0 ] ] && null != c.prices[ g[ 0 ] ][ n ] ? c.prices[ g[ 0 ] ][ n ] : '';
								return '<td><input type="number" step="0.01" min="0" aria-label="' + YP.escapeAttr( c.name + ', ' + label + ', ' + n + ' pack' ) + '" data-yp-pack="' + YP.escapeAttr( c.key + ':' + g[ 0 ] + ':' + n ) + '" value="' + YP.escapeAttr( v ) + '" /></td>';
							} ).join( '' ) + '</tr>';
						} ).join( '' ) +
						'</tbody></table>';
				} ).join( '' ) +
				'<p class="yp-panel__hint">Thank-you &amp; packaging packs on /sticker-packs/. Vial-top and candle &amp; jar stickers (and the pantry set) are priced by the custom sticker formula above at each design’s size, with the bulk tiers by pack size (vial caps count as 1 sq in instead of the minimum). Packs don’t count toward other stickers’ tiers.</p>' +
			'</div>';
		}

		// Food labels (/food-labels/): the statement sticker's discount.
		function foodPanelHtml( food ) {
			if ( ! food ) {
				return '';
			}
			return '<div class="yp-panel">' +
				'<div class="yp-panel__head"><h2>Food Labels</h2></div>' +
				'<div class="yp-form__row">' +
					'<div class="yp-field"><label for="yp-food-statement-off">Statement sticker discount (%)</label><input type="number" step="1" min="0" max="90" id="yp-food-statement-off" value="' + YP.escapeAttr( food.statement_discount ) + '" /></div>' +
				'</div>' +
				'<p class="yp-panel__hint">When a customer’s home kitchen statement won’t fit on their food label at 10-point, the page offers it on its own small sticker (matching colors and quantity). It’s priced by the custom sticker formula above, then this much off. It can’t be ordered on its own. Food labels use their own bulk tiers: ' +
					YP.escapeHtml( ( food.tiers || [] ).map( function ( t ) { return t.threshold + '+ ' + t.value + '% off'; } ).join( ', ' ) ) + ' (the statement sticker doesn’t count toward them).</p>' +
			'</div>';
		}

		// Car decals (/car-decals/): open switch, the decal formula, decal
		// tiers and the lettering vinyl colors (class-car-decals.php).
		function decalTierRowHtml( t ) {
			return '<tr data-yp-decal-tier>' +
				'<td><input type="number" min="2" step="1" aria-label="Min. decals" data-yp-decal-th value="' + YP.escapeAttr( t ? t.threshold : '' ) + '" /></td>' +
				'<td><input type="number" min="0" max="90" step="1" aria-label="Percent off" data-yp-decal-val value="' + YP.escapeAttr( t ? t.value : '' ) + '" /></td>' +
				'<td class="yp-stack-remove yp-stack-half"><button type="button" class="yp-row-action" data-yp-remove-row aria-label="Remove tier">&times;</button></td>' +
			'</tr>';
		}

		function decalPanelHtml( d ) {
			if ( ! d ) {
				return '';
			}
			var field = function ( id, label, value, step ) {
				return '<div class="yp-field"><label for="' + id + '">' + label + '</label><input type="number" step="' + ( step || '0.01' ) + '" min="0" id="' + id + '" value="' + YP.escapeAttr( value ) + '" /></div>';
			};
			var example = function ( w, h ) {
				var p = Math.max( d.min_price, d.base + d.rate * w * h );
				if ( d.whole_dollars ) { p = Math.ceil( Math.round( p * 1e4 ) / 1e4 ); }
				return w + '″ × ' + h + '″ $' + p.toFixed( 2 );
			};
			var page = d.page_url
				? '<a href="' + YP.escapeAttr( d.page_url ) + '" target="_blank" rel="noopener">' + ( 'publish' === d.page_status ? 'Open the Car Decals page' : 'Preview the Car Decals page (' + YP.escapeHtml( d.page_status || 'draft' ) + ')' ) + '</a>'
				: 'The Car Decals page hasn’t been created yet.';
			return '<div class="yp-panel">' +
				'<div class="yp-panel__head"><h2>Car Decals</h2></div>' +
				'<div class="yp-field--checkbox yp-field"><input type="checkbox" id="yp-decal-open"' + ( d.enabled ? ' checked' : '' ) + ' /><label for="yp-decal-open">Car decals open for orders</label></div>' +
				'<p class="yp-panel__hint">While this is off, shoppers see a “Coming soon” page; you (signed in as an admin) see the full page and can order to test. ' + page + '. Add it to the menu when you open it.</p>' +
				'<div class="yp-form__row">' +
					field( 'yp-decal-base', 'Base per decal ($)', d.base ) +
					field( 'yp-decal-rate', 'Per square inch ($)', d.rate, '0.001' ) +
					field( 'yp-decal-min', 'Minimum per decal ($)', d.min_price ) +
					field( 'yp-decal-color', 'Each extra lettering color ($, usually 0)', d.extra_color ) +
				'</div>' +
				'<div class="yp-field--checkbox yp-field"><input type="checkbox" id="yp-decal-whole"' + ( d.whole_dollars ? ' checked' : '' ) + ' /><label for="yp-decal-whole">Round each decal up to a whole dollar</label></div>' +
				'<div class="yp-form__row">' +
					field( 'yp-decal-min-side', 'Smallest side (in)', d.min_side, '0.25' ) +
					field( 'yp-decal-max-short', 'Largest short side (in, 17 fits your printer)', d.max_short, '0.5' ) +
					field( 'yp-decal-max-long', 'Largest long side (in)', d.max_long, '0.5' ) +
				'</div>' +
				'<p class="yp-panel__hint">Each decal = the larger of the minimum and base + rate × width × height, plus the material’s price adjustment (Catalog › Materials, scope “Car decals”) and, for lettering, the extra color charge. Examples now: ' +
					YP.escapeHtml( [ example( 6, 3 ), example( 10, 6 ), example( 12, 12 ), example( 24, 8 ), example( 36, 12 ) ].join( ' · ' ) ) + '.</p>' +
				'<h3 class="yp-panel__sub">Decal bulk discounts</h3>' +
				'<table class="yp-tier-table yp-stack-rows"><thead><tr><th>Min. decals in cart</th><th>% off the size price</th><th></th></tr></thead>' +
					'<tbody data-yp-decal-tiers>' + ( d.tiers || [] ).map( decalTierRowHtml ).join( '' ) + '</tbody></table>' +
				'<button type="button" class="wp-block-button__link is-style-outline" data-yp-add-decal-tier>+ Add tier</button>' +
				'<h3 class="yp-panel__sub">Lettering colors</h3>' +
				'<div class="yp-field"><label for="yp-decal-colors">One per line: name, then the hex color to print (White = bare vinyl, not printed)</label><textarea id="yp-decal-colors" rows="6">' + YP.escapeHtml( ( d.colors || [] ).map( function ( c ) { return c.name + ' ' + c.hex; } ).join( '\n' ) ) + '</textarea></div>' +
				( d.lettering_ready ? '' : '<p class="yp-form__error">Vinyl lettering needs its “Lettering Vinyl” material (Catalog › Materials).</p>' ) +
				( d.printed_materials ? '' : '<p class="yp-form__error">Printed decals need at least one material with scope “Car decals”.</p>' ) +
			'</div>';
		}

		// Window decals (/window-decals/): open switch, size formula, set savings (class-window-decals.php).
		function windowPanelHtml( d ) {
			if ( ! d ) {
				return '';
			}
			var field = function ( id, label, value, step ) {
				return '<div class="yp-field"><label for="' + id + '">' + label + '</label><input type="number" step="' + ( step || '0.01' ) + '" min="0" id="' + id + '" value="' + YP.escapeAttr( value ) + '" /></div>';
			};
			var example = function ( w, h ) {
				return w + '″ × ' + h + '″ $' + Math.ceil( Math.round( ( d.base + d.rate * w * h ) * 1e4 ) / 1e4 );
			};
			return '<div class="yp-panel">' +
				'<div class="yp-panel__head"><h2>Window Decals</h2></div>' +
				'<div class="yp-field--checkbox yp-field"><input type="checkbox" id="yp-window-open"' + ( d.enabled ? ' checked' : '' ) + ' /><label for="yp-window-open">Window decals open for orders</label></div>' +
				'<p class="yp-panel__hint">Store hours, logos and lettering for shop doors and windows. While this is off, shoppers see a “Coming soon” page; you (signed in as an admin) see the full page and can order to test. ' +
					( d.page_url ? '<a href="' + YP.escapeAttr( d.page_url ) + '" target="_blank" rel="noopener">Open the Window Decals page</a>' : 'The Window Decals page hasn’t been created yet' ) + '. Add it to the menu when you open it.</p>' +
				'<div class="yp-form__row">' +
					field( 'yp-window-base', 'Base per decal ($)', d.base ) +
					field( 'yp-window-rate', 'Per square inch ($)', d.rate, '0.001' ) +
					field( 'yp-window-set', 'Off a door + window set ($)', d.set_discount ) +
				'</div>' +
				'<div class="yp-form__row">' +
					field( 'yp-window-max-short', 'Largest short side (in, 17 fits your printer)', d.max_short, '0.5' ) +
					field( 'yp-window-max-long', 'Largest long side (in)', d.max_long, '0.5' ) +
				'</div>' +
				'<p class="yp-panel__hint">Each decal = base + rate × width × height, rounded up to a whole dollar. Examples now: ' +
					YP.escapeHtml( [ example( 8, 10 ), example( 12, 15 ), example( 17, 21 ), example( 36, 12 ) ].join( ' · ' ) ) + '. Colors come from Car Decals › Lettering colors.</p>' +
			'</div>';
		}

		function readWindowDecals() {
			var open = viewEl.querySelector( '#yp-window-open' );
			if ( ! open ) {
				return null;
			}
			var num = function ( id ) { return parseFloat( viewEl.querySelector( id ).value ) || 0; };
			return {
				enabled: open.checked,
				base: num( '#yp-window-base' ),
				rate: num( '#yp-window-rate' ),
				set_discount: num( '#yp-window-set' ),
				max_short: num( '#yp-window-max-short' ),
				max_long: num( '#yp-window-max-long' )
			};
		}

		// Brand bundles (/brand-bundles/): open switch and the set discount (class-brand-bundles.php).
		function bundlePanelHtml( d ) {
			if ( ! d ) {
				return '';
			}
			return '<div class="yp-panel">' +
				'<div class="yp-panel__head"><h2>Brand Bundles</h2></div>' +
				'<div class="yp-field--checkbox yp-field"><input type="checkbox" id="yp-bundle-open"' + ( d.enabled ? ' checked' : '' ) + ' /><label for="yp-bundle-open">Brand bundles open for orders</label></div>' +
				'<p class="yp-panel__hint">Matching vial labels, box labels, cap stickers and thank-you stickers from one list of compounds. While this is off, shoppers see a “Coming soon” page; you (signed in as an admin) see the full page and can order to test. ' +
					( d.page_url ? '<a href="' + YP.escapeAttr( d.page_url ) + '" target="_blank" rel="noopener">Open the Brand Bundles page</a>' : 'The Brand Bundles page hasn’t been created yet' ) + '. Add it to the menu when you open it.</p>' +
				'<div class="yp-form__row">' +
					'<div class="yp-field"><label for="yp-bundle-percent">Set discount (%)</label><input type="number" step="1" min="0" max="50" id="yp-bundle-percent" value="' + YP.escapeAttr( d.percent ) + '" /></div>' +
					'<div class="yp-field"><label for="yp-bundle-min">Pieces needed for the discount</label><input type="number" step="1" min="2" max="' + YP.escapeAttr( d.pieces ) + '" id="yp-bundle-min" value="' + YP.escapeAttr( d.min_pieces ) + '" /></div>' +
				'</div>' +
				'<p class="yp-panel__hint">Each piece costs what it costs on its own page, bulk discounts included. The set discount comes off after that. Set it to 0 to turn it off.</p>' +
			'</div>';
		}

		function readBrandBundles() {
			var open = viewEl.querySelector( '#yp-bundle-open' );
			if ( ! open ) {
				return null;
			}
			return {
				enabled: open.checked,
				percent: parseFloat( viewEl.querySelector( '#yp-bundle-percent' ).value ) || 0,
				min_pieces: parseInt( viewEl.querySelector( '#yp-bundle-min' ).value, 10 ) || 3
			};
		}

		// YeffoWraps pen wraps (/yeffowraps/): open switch, price per wrap and
		// "N or more wraps = $X each" pack tiers (class-pen-wraps.php).
		function wrapTierRowHtml( t ) {
			return '<tr data-yp-wrap-tier>' +
				'<td><input type="number" min="2" step="1" aria-label="Min. wraps" data-yp-wrap-th value="' + YP.escapeAttr( t ? t.threshold : '' ) + '" /></td>' +
				'<td><input type="number" min="0" step="0.01" aria-label="Price per wrap" data-yp-wrap-val value="' + YP.escapeAttr( t ? t.value : '' ) + '" /></td>' +
				'<td class="yp-stack-remove yp-stack-half"><button type="button" class="yp-row-action" data-yp-remove-row aria-label="Remove tier">&times;</button></td>' +
			'</tr>';
		}

		function wrapPanelHtml( w ) {
			if ( ! w ) {
				return '';
			}
			var example = function ( n ) {
				var each = w.price;
				( w.tiers || [] ).forEach( function ( t ) { if ( n >= t.threshold ) { each = t.value; } } );
				return n + ' for $' + ( Math.round( each * n * 100 ) / 100 ).toFixed( 2 ).replace( /\.00$/, '' );
			};
			var page = w.page_url
				? '<a href="' + YP.escapeAttr( w.page_url ) + '" target="_blank" rel="noopener">Open the YeffoWraps page</a>'
				: 'The YeffoWraps page hasn’t been created yet.';
			return '<div class="yp-panel">' +
				'<div class="yp-panel__head"><h2>Pen Wraps (YeffoWraps)</h2></div>' +
				'<div class="yp-field--checkbox yp-field"><input type="checkbox" id="yp-wrap-open"' + ( w.enabled ? ' checked' : '' ) + ' /><label for="yp-wrap-open">Pen wraps open for orders</label></div>' +
				'<p class="yp-panel__hint">While closed, only you see the wrap designs; shoppers get “Coming soon”. ' + page + '. ' + ( w.templates || 0 ) + ' wrap design' + ( 1 === w.templates ? '' : 's' ) + ', ' + ( w.sizes || 0 ) + ' pen size' + ( 1 === w.sizes ? '' : 's' ) + '.</p>' +
				'<div class="yp-form__row">' +
					'<div class="yp-field"><label for="yp-wrap-price">Price for 1 wrap ($)</label><input type="number" step="0.01" min="0" id="yp-wrap-price" value="' + YP.escapeAttr( w.price ) + '" /></div>' +
				'</div>' +
				'<h3 class="yp-panel__sub">Pack prices</h3>' +
				'<table class="yp-tier-table yp-stack-rows"><thead><tr><th>Wraps in cart (at least)</th><th>Price per wrap ($)</th><th></th></tr></thead>' +
					'<tbody data-yp-wrap-tiers>' + ( w.tiers || [] ).map( wrapTierRowHtml ).join( '' ) + '</tbody></table>' +
				'<button type="button" class="wp-block-button__link is-style-outline" data-yp-add-wrap-tier>+ Add tier</button>' +
				'<p class="yp-panel__hint">Now: ' + [ 1, 3, 5, 10 ].map( example ).join( ' · ' ) + '. All wraps in the cart count together (any pen, any design); they never count toward label tiers. Material and size price adjustments don’t apply to wraps. Wrap sizes are Catalog › Sizes with “Used for: Pen wrap”; wrap designs are templates with the Pen Wraps product type.</p>' +
			'</div>';
		}

		// Phone skins (/phone-skins/): open switch, price per skin by coverage,
		// "$X off each with N+ skins" tiers, which phones shoppers see (class-phone-skins.php).
		function skinTierRowHtml( t ) {
			return '<tr data-yp-skin-tier>' +
				'<td><input type="number" min="2" step="1" aria-label="Min. skins" data-yp-skin-th value="' + YP.escapeAttr( t ? t.threshold : '' ) + '" /></td>' +
				'<td><input type="number" min="0" step="0.01" aria-label="Dollars off each" data-yp-skin-val value="' + YP.escapeAttr( t ? t.value : '' ) + '" /></td>' +
				'<td class="yp-stack-remove yp-stack-half"><button type="button" class="yp-row-action" data-yp-remove-row aria-label="Remove tier">&times;</button></td>' +
			'</tr>';
		}

		function skinPanelHtml( k ) {
			if ( ! k ) {
				return '';
			}
			var money = function ( v ) { var r = Math.round( v * 100 ) / 100; return '$' + ( r % 1 ? r.toFixed( 2 ) : r ); };
			var example = function ( n ) {
				var off = 0;
				( k.tiers || [] ).forEach( function ( t ) { if ( n >= t.threshold ) { off = t.value; } } );
				return n + ' for ' + money( Math.max( 0, k.price_full - off ) * n );
			};
			var page = k.page_url
				? '<a href="' + YP.escapeAttr( k.page_url ) + '" target="_blank" rel="noopener">Open the Phone Skins page</a>'
				: 'The Phone Skins page hasn’t been created yet.';
			var models = Object.keys( k.all_models || {} ).map( function ( key ) {
				var on = ( k.models || [] ).indexOf( key ) !== -1;
				return '<label class="yp-field--checkbox yp-field"><input type="checkbox" data-yp-skin-model value="' + YP.escapeAttr( key ) + '"' + ( on ? ' checked' : '' ) + ' /> ' + YP.escapeHtml( k.all_models[ key ] ) + '</label>';
			} ).join( '' );
			return '<div class="yp-panel">' +
				'<div class="yp-panel__head"><h2>Phone Skins</h2></div>' +
				'<div class="yp-field--checkbox yp-field"><input type="checkbox" id="yp-skin-open"' + ( k.enabled ? ' checked' : '' ) + ' /><label for="yp-skin-open">Phone skins open for orders</label></div>' +
				'<p class="yp-panel__hint">While closed, only you see the designer; shoppers get “Coming soon”. ' + page + '. ' + ( k.materials || 0 ) + ' skin finish' + ( 1 === k.materials ? '' : 'es' ) + ' (Catalog › Materials, Used for “Phone &amp; card skins”; Prism’s extra is its price adjustment).</p>' +
				'<div class="yp-form__row">' +
					'<div class="yp-field"><label for="yp-skin-full">Back + camera, 1 skin ($)</label><input type="number" step="0.01" min="0" id="yp-skin-full" value="' + YP.escapeAttr( k.price_full ) + '" /></div>' +
					'<div class="yp-field"><label for="yp-skin-back">Back only, 1 skin ($)</label><input type="number" step="0.01" min="0" id="yp-skin-back" value="' + YP.escapeAttr( k.price_back ) + '" /></div>' +
				'</div>' +
				'<h3 class="yp-panel__sub">Multi-skin deals</h3>' +
				'<table class="yp-tier-table yp-stack-rows"><thead><tr><th>Skins in cart (at least)</th><th>$ off each skin</th><th></th></tr></thead>' +
					'<tbody data-yp-skin-tiers>' + ( k.tiers || [] ).map( skinTierRowHtml ).join( '' ) + '</tbody></table>' +
				'<button type="button" class="wp-block-button__link is-style-outline" data-yp-add-skin-tier>+ Add tier</button>' +
				'<p class="yp-panel__hint">Now (back + camera): ' + [ 1, 2, 3, 5 ].map( example ).join( ' · ' ) + '. All skins in the cart count together; they never count toward sticker or label tiers.</p>' +
				'<h3 class="yp-panel__sub">Phones shoppers can pick</h3>' + models +
				'<p class="yp-panel__hint">You always see every phone so you can test-cut new ones first.</p>' +
			'</div>';
		}

		function readSkinTier( row ) {
			return { threshold: parseInt( row.querySelector( '[data-yp-skin-th]' ).value, 10 ) || 0, type: 'fixed', value: parseFloat( row.querySelector( '[data-yp-skin-val]' ).value ) || 0 };
		}

		// Card skins (/card-skins/): open switch, price by coverage, multi-skin deals, Prism (class-card-skins.php).
		function cardSkinPanelHtml( k ) {
			if ( ! k ) {
				return '';
			}
			var money = function ( v ) { var r = Math.round( v * 100 ) / 100; return '$' + ( r % 1 ? r.toFixed( 2 ) : r ); };
			var example = function ( n ) {
				var off = 0;
				( k.tiers || [] ).forEach( function ( t ) { if ( n >= t.threshold ) { off = t.value; } } );
				return n + ' for ' + money( Math.max( 0, k.price_full - off ) * n );
			};
			var page = k.page_url
				? '<a href="' + YP.escapeAttr( k.page_url ) + '" target="_blank" rel="noopener">Open the Card Skins page</a>'
				: 'The Card Skins page hasn’t been created yet.';
			return '<div class="yp-panel">' +
				'<div class="yp-panel__head"><h2>Card Skins</h2></div>' +
				'<div class="yp-field--checkbox yp-field"><input type="checkbox" id="yp-card-open"' + ( k.enabled ? ' checked' : '' ) + ' /><label for="yp-card-open">Card skins open for orders</label></div>' +
				'<p class="yp-panel__hint">While closed, only you see the designer; shoppers get “Coming soon”. ' + page + '. Uses the same finishes as phone skins.</p>' +
				'<div class="yp-field--checkbox yp-field"><input type="checkbox" id="yp-card-prism"' + ( k.prism ? ' checked' : '' ) + ' /><label for="yp-card-prism">Offer the Prism finish on card skins</label></div>' +
				'<p class="yp-panel__hint">Try tap to pay through a Prism skin first; you always see Prism on the page so you can order a test.</p>' +
				'<div class="yp-form__row">' +
					'<div class="yp-field"><label for="yp-card-full">Whole front, 1 skin ($)</label><input type="number" step="0.01" min="0" id="yp-card-full" value="' + YP.escapeAttr( k.price_full ) + '" /></div>' +
					'<div class="yp-field"><label for="yp-card-half">Top half, 1 skin ($)</label><input type="number" step="0.01" min="0" id="yp-card-half" value="' + YP.escapeAttr( k.price_half ) + '" /></div>' +
				'</div>' +
				'<h3 class="yp-panel__sub">Multi-skin deals</h3>' +
				'<table class="yp-tier-table yp-stack-rows"><thead><tr><th>Card skins in cart (at least)</th><th>$ off each skin</th><th></th></tr></thead>' +
					'<tbody data-yp-card-tiers>' + ( k.tiers || [] ).map( skinTierRowHtml ).join( '' ) + '</tbody></table>' +
				'<button type="button" class="wp-block-button__link is-style-outline" data-yp-add-card-tier>+ Add tier</button>' +
				'<p class="yp-panel__hint">Now (whole front): ' + [ 1, 2, 3, 5 ].map( example ).join( ' · ' ) + '. All card skins in the cart count together; they never count toward phone skin, sticker or label tiers.</p>' +
			'</div>';
		}

		function readCardSkins() {
			var open = viewEl.querySelector( '#yp-card-open' );
			if ( ! open ) {
				return null;
			}
			return {
				enabled: open.checked,
				prism: viewEl.querySelector( '#yp-card-prism' ).checked,
				price_full: parseFloat( viewEl.querySelector( '#yp-card-full' ).value ) || 0,
				price_half: parseFloat( viewEl.querySelector( '#yp-card-half' ).value ) || 0,
				tiers: Array.prototype.map.call( viewEl.querySelectorAll( '[data-yp-card-tiers] [data-yp-skin-tier]' ), readSkinTier )
			};
		}

		function readSkins() {
			var open = viewEl.querySelector( '#yp-skin-open' );
			if ( ! open ) {
				return null;
			}
			return {
				enabled: open.checked,
				price_full: parseFloat( viewEl.querySelector( '#yp-skin-full' ).value ) || 0,
				price_back: parseFloat( viewEl.querySelector( '#yp-skin-back' ).value ) || 0,
				tiers: Array.prototype.map.call( viewEl.querySelectorAll( '[data-yp-skin-tiers] [data-yp-skin-tier]' ), readSkinTier ),
				models: Array.prototype.filter.call( viewEl.querySelectorAll( '[data-yp-skin-model]' ), function ( c ) { return c.checked; } ).map( function ( c ) { return c.value; } )
			};
		}

		function readWraps() {
			var open = viewEl.querySelector( '#yp-wrap-open' );
			if ( ! open ) {
				return null;
			}
			return {
				enabled: open.checked,
				price: parseFloat( viewEl.querySelector( '#yp-wrap-price' ).value ) || 0,
				tiers: Array.prototype.map.call( viewEl.querySelectorAll( '[data-yp-wrap-tier]' ), function ( row ) {
					return { threshold: parseInt( row.querySelector( '[data-yp-wrap-th]' ).value, 10 ) || 0, type: 'fixed', value: parseFloat( row.querySelector( '[data-yp-wrap-val]' ).value ) || 0 };
				} )
			};
		}

		function readDecals() {
			var open = viewEl.querySelector( '#yp-decal-open' );
			if ( ! open ) {
				return null;
			}
			var num = function ( id ) { return parseFloat( viewEl.querySelector( id ).value ) || 0; };
			return {
				enabled: open.checked,
				whole_dollars: viewEl.querySelector( '#yp-decal-whole' ).checked,
				base: num( '#yp-decal-base' ),
				rate: num( '#yp-decal-rate' ),
				min_price: num( '#yp-decal-min' ),
				extra_color: num( '#yp-decal-color' ),
				min_side: num( '#yp-decal-min-side' ),
				max_short: num( '#yp-decal-max-short' ),
				max_long: num( '#yp-decal-max-long' ),
				tiers: Array.prototype.map.call( viewEl.querySelectorAll( '[data-yp-decal-tier]' ), function ( row ) {
					return { threshold: parseInt( row.querySelector( '[data-yp-decal-th]' ).value, 10 ) || 0, type: 'percent', value: parseFloat( row.querySelector( '[data-yp-decal-val]' ).value ) || 0 };
				} ),
				colors: viewEl.querySelector( '#yp-decal-colors' ).value.split( '\n' ).map( function ( line ) {
					var m = line.trim().match( /^(.+?)\s+(#[0-9a-f]{6})$/i );
					return m ? { name: m[ 1 ].trim(), hex: m[ 2 ] } : null;
				} ).filter( Boolean )
			};
		}

		function readPackPrices() {
			var out = {};
			viewEl.querySelectorAll( '[data-yp-pack]' ).forEach( function ( input ) {
				var parts = input.getAttribute( 'data-yp-pack' ).split( ':' );
				out[ parts[ 0 ] ] = out[ parts[ 0 ] ] || {};
				out[ parts[ 0 ] ][ parts[ 1 ] ] = out[ parts[ 0 ] ][ parts[ 1 ] ] || {};
				out[ parts[ 0 ] ][ parts[ 1 ] ][ parts[ 2 ] ] = parseFloat( input.value ) || 0;
			} );
			return out;
		}

		function save( refs ) {
			var body = {
				base_unit_price: parseFloat( viewEl.querySelector( '#yp-base-price' ).value ) || 0,
				custom_design_fee: parseFloat( viewEl.querySelector( '#yp-design-fee' ).value ) || 0,
				tiers: readTierRows( refs.labelTierBody ),
				sticker: {
					custom_base_per_sticker: parseFloat( viewEl.querySelector( '#yp-sticker-base' ).value ) || 0,
					custom_rate_per_sq_in: parseFloat( viewEl.querySelector( '#yp-sticker-rate' ).value ) || 0,
					custom_min_area_sq_in: parseFloat( viewEl.querySelector( '#yp-sticker-min-area' ).value ) || 0,
					min_quantity: parseInt( viewEl.querySelector( '#yp-sticker-min-qty' ).value, 10 ) || 1,
					white_ink: viewEl.querySelector( '#yp-white-ink' ).checked,
					sheet_multiplier: parseFloat( viewEl.querySelector( '#yp-sheet-mult' ).value ) || 0,
					sheet_sizes: viewEl.querySelector( '#yp-sheet-sizes' ).value.split( ',' ).map( function ( part ) {
						var m = part.replace( /["″\s]/g, '' ).match( /^(\d+(?:\.\d+)?)[x×*](\d+(?:\.\d+)?)$/i );
						return m ? [ parseFloat( m[ 1 ] ), parseFloat( m[ 2 ] ) ] : null;
					} ).filter( Boolean ),
					type_adjustments: readAdjustments( refs.typeAdjustmentsEl ),
					shape_adjustments: readAdjustments( refs.shapeAdjustmentsEl ),
					tiers: readTierRows( refs.stickerTierBody )
				},
				sticker_packs: readPackPrices()
			};
			var decals = readDecals();
			if ( decals ) {
				body.car_decals = decals;
			}
			var brandBundles = readBrandBundles();
			if ( brandBundles ) {
				body.brand_bundles = brandBundles;
			}
			var windowDecals = readWindowDecals();
			if ( windowDecals ) {
				body.window_decals = windowDecals;
			}
			var skins = readSkins();
			if ( skins ) {
				body.phone_skins = skins;
			}
			var cardSkins = readCardSkins();
			if ( cardSkins ) {
				body.card_skins = cardSkins;
			}
			var wraps = readWraps();
			if ( wraps ) {
				body.pen_wraps = wraps;
			}
			var foodOff = viewEl.querySelector( '#yp-food-statement-off' );
			if ( foodOff ) {
				body.food_labels = { statement_discount: Math.max( 0, Math.min( 90, parseFloat( foodOff.value ) || 0 ) ) };
			}

			refs.saveButton.disabled = true;
			refs.saveButton.textContent = 'Saving…';
			refs.statusEl.innerHTML = '';

			YP.request( endpoint(), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify( body ) } )
				.then( function ( schema ) {
					refs.saveButton.disabled = false;
					refs.saveButton.textContent = 'Save Pricing';
					refs.statusEl.innerHTML = '<p class="yp-panel__hint">Saved — live on the storefront now (rule version ' + schema.rule_version + ').</p>';
					var sp = viewEl.querySelector( '[data-yp-sheet-prices]' );
					if ( sp && schema.sticker && schema.sticker.sheet_sizes ) {
						sp.textContent = schema.sticker.sheet_sizes.map( function ( z ) { return z.width_in + '″ × ' + z.height_in + '″ $' + Number( z.price ).toFixed( 2 ); } ).join( ' · ' );
						viewEl.querySelector( '#yp-sheet-sizes' ).value = schema.sticker.sheet_sizes.map( function ( z ) { return z.width_in + 'x' + z.height_in; } ).join( ', ' );
					}
				} )
				.catch( function ( error ) {
					refs.saveButton.disabled = false;
					refs.saveButton.textContent = 'Save Pricing';
					refs.statusEl.innerHTML = '<p class="yp-form__error">Couldn’t save: ' + YP.escapeHtml( error.message ) + '</p>';
				} );
		}
	};
} )();
