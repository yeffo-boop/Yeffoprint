/**
 * 3D Prints — one record per printed item (WP core's own `/wp/v2/
 * yp_print` route), direct request: "I will need some way to designate
 * how many color choices a customer can have per item and where on the
 * print that color will go."
 *
 * The editor's Color choices section is that answer: a +/− count, then
 * one card per choice (part name, hint, the filament it starts on).
 * Every part offers the whole Filaments list, so there is nothing to tick
 * here; a part's old `colors` list is sent back untouched. "Where it
 * goes" is a numbered dot placed by clicking the item's main photo while
 * that choice is selected; the product page shows the same dots in the
 * same spots (x/y stored as percentages of
 * the photo, so they hold at any image size). Saved as the one
 * `_yp_print_color_slots` array — see YeffoPrint_Print_Meta.
 */

( function () {
	'use strict';

	var YP = window.YPAdminApp;
	if ( ! YP ) {
		return;
	}

	var META = {
		vault: '_yp_print_vault',
		bins: '_yp_print_bins',
		scan: '_yp_print_scan',
		kit: '_yp_print_kit',
		price: '_yp_print_price',
		shipsIn: '_yp_print_ships_in',
		group: '_yp_print_group',
		slots: '_yp_print_color_slots',
		sizes: '_yp_print_sizes',
		sizePrices: '_yp_print_size_prices',
		sizeImages: '_yp_print_size_images',
		sizeModels: '_yp_print_size_models',
		shipping: '_yp_print_shipping',
		packed: '_yp_print_packed',
		addons: '_yp_print_addons',
		plates: '_yp_print_plates'
	};

	// Build plates (YeffoPrint_Print_Meta::PLATE_TYPES).
	var PLATES = [
		[ 'standard', 'Standard (textured)' ],
		[ 'carbon', 'Carbon fiber' ],
		[ 'prism', 'Prism' ]
	];

	// Weight and closed size of each size, for shipping (class-print-parcel.php).
	var PACKED = [ [ 'oz', 'Weight', 'oz' ], [ 'l', 'Length', 'in' ], [ 'w', 'Width', 'in' ], [ 'h', 'Height', 'in' ] ];

	function packedInputs( values, attribute, label ) {
		return '<span class="yp-print-packed">' + PACKED.map( function ( f ) {
			return '<label><span>' + f[ 1 ] + '</span><input type="number" step="0.1" min="0" ' + attribute + '="' + f[ 0 ] + '" value="' + YP.escapeAttr( values[ f[ 0 ] ] || '' ) + '" aria-label="' + YP.escapeAttr( f[ 1 ] + ' of ' + label ) + '" /> ' + f[ 2 ] + '</label>';
		} ).join( '' ) + '</span>';
	}

	/** { oz, l, w, h } as numbers, or null unless all four are filled in. */
	function packedValue( values ) {
		var out = {};
		return PACKED.every( function ( f ) {
			out[ f[ 0 ] ] = Math.round( ( parseFloat( values[ f[ 0 ] ] ) || 0 ) * 100 ) / 100;
			return out[ f[ 0 ] ] > 0;
		} ) ? out : null;
	}

	var MAX_SLOTS = 8;

	function endpoint( path ) {
		return yeffoprintAdminApp.wpApiUrl + 'yp_print' + ( path || '' );
	}

	function post( id, body ) {
		return YP.request( endpoint( id ? '/' + id : '' ), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify( body ) } );
	}

	function swatch( color, size ) {
		var meta = color.meta || {};
		return YP.filamentSwatch
			? YP.filamentSwatch( meta._yp_filament_hex, meta._yp_filament_finish, size, color.filament_image_url, meta._yp_filament_focus )
			: '';
	}

	YP.views.prints = function ( viewEl ) {
		var allPrints = [];
		var filaments = [];

		viewEl.innerHTML =
			'<p class="yp-app__intro">Items in the 3D Prints section of the shop. Each one sets how many colors the customer picks and where each color goes on the print. Every part offers every color in the shop: <a href="#/filament">Print floor › Filament</a>.</p>' +
			'<div class="yp-list-toolbar">' +
				'<input type="text" class="yp-list-toolbar__search" data-yp-search placeholder="Search 3D prints&hellip;" />' +
				'<button type="button" class="wp-block-button__link is-style-accent" data-yp-add>+ Add 3D Print</button>' +
			'</div>' +
			'<div class="yp-record-card"><table class="yp-record-table"><thead><tr>' +
				'<th>Item</th><th>Price</th><th>Color choices</th><th>Status</th><th></th>' +
			'</tr></thead><tbody data-yp-rows><tr class="yp-empty-row"><td colspan="5">Loading&hellip;</td></tr></tbody></table></div>';

		var rowsEl = viewEl.querySelector( '[data-yp-rows]' );
		var searchEl = viewEl.querySelector( '[data-yp-search]' );

		// Paid shipping options from the live zones (Settings > Shipping
		// Zones), for each item's shipping prices. Free shipping and local
		// pickup always stay free, so they get no box.
		var shippingOptions = [];

		function loadShippingOptions() {
			var wc = yeffoprintAdminApp.wcApiUrl || '';
			if ( ! wc ) {
				return;
			}
			YP.request( wc + 'shipping/zones' )
				.then( function ( zones ) {
					return Promise.all( ( zones || [] ).map( function ( zone ) {
						return YP.request( wc + 'shipping/zones/' + zone.id + '/methods' ).then( function ( methods ) {
							return ( methods || [] ).filter( function ( m ) {
								return m.enabled && 'free_shipping' !== m.method_id && 'local_pickup' !== m.method_id && 'pickup_location' !== m.method_id;
							} ).map( function ( m ) {
								return { id: String( m.instance_id ), label: m.title || m.method_title, zone: zone.name };
							} );
						} );
					} ) );
				} )
				.then( function ( lists ) {
					shippingOptions = [].concat.apply( [], lists );
				} )
				.catch( function () {} );
		}

		function load() {
			if ( ! shippingOptions.length ) {
				loadShippingOptions();
			}
			Promise.all( [
				YP.request( endpoint( '?context=edit&status=publish,draft&per_page=100&orderby=menu_order&order=asc&_embed=wp:featuredmedia' ) ),
				YP.request( yeffoprintAdminApp.wpApiUrl + 'yp_filament?context=edit&status=publish&per_page=100&orderby=menu_order&order=asc' )
			] )
				.then( function ( results ) {
					allPrints = results[ 0 ] || [];
					filaments = ( results[ 1 ] || [] ).filter( function ( f ) { return false !== f.filament_for_sale; } );
					renderRows();
				} )
				.catch( function ( error ) {
					rowsEl.innerHTML = '<tr class="yp-empty-row"><td colspan="5">Couldn’t load 3D prints: ' + YP.escapeHtml( error.message ) + '</td></tr>';
				} );
		}

		function imageUrl( print ) {
			var media = print._embedded && print._embedded[ 'wp:featuredmedia' ] && print._embedded[ 'wp:featuredmedia' ][ 0 ];
			if ( ! media || ! media.source_url ) {
				return '';
			}
			var sizes = media.media_details && media.media_details.sizes;
			return ( sizes && sizes.large && sizes.large.source_url ) || media.source_url;
		}

		function renderRows() {
			var query = ( searchEl.value || '' ).trim().toLowerCase();
			var filtered = query
				? allPrints.filter( function ( p ) { return p.title.raw.toLowerCase().indexOf( query ) !== -1; } )
				: allPrints;

			if ( ! filtered.length ) {
				rowsEl.innerHTML = '<tr class="yp-empty-row"><td colspan="5">' + ( allPrints.length ? 'No items match your search.' : 'No 3D prints yet. Add the first one above.' ) + '</td></tr>';
				return;
			}

			rowsEl.innerHTML = filtered.map( function ( print ) {
				var meta = print.meta || {};
				var slots = meta[ META.slots ] || [];
				var price = parseFloat( meta[ META.price ] ) || 0;
				var sizePriceList = ( meta[ META.sizes ] || [] ).map( function ( name ) {
					return parseFloat( ( meta[ META.sizePrices ] || {} )[ name ] ) || price;
				} ).filter( function ( p ) { return p > 0; } );
				var priceLabel = sizePriceList.length && Math.min.apply( null, sizePriceList ) !== Math.max.apply( null, sizePriceList )
					? '$' + Math.min.apply( null, sizePriceList ).toFixed( 2 ) + '–$' + Math.max.apply( null, sizePriceList ).toFixed( 2 )
					: '$' + ( sizePriceList.length ? sizePriceList[ 0 ] : price ).toFixed( 2 );
				var isPublished = 'publish' === print.status;
				var img = imageUrl( print );

				return (
					'<tr data-id="' + print.id + '">' +
						'<td><div class="yp-filament-name">' +
							( img ? '<img class="yp-swatch" src="' + YP.escapeAttr( img ) + '" alt="" />' : '<span class="yp-swatch"></span>' ) +
							'<div><div class="yp-record-name">' + YP.escapeHtml( print.title.raw || '(untitled)' ) + '</div>' + ( meta[ META.group ] ? '<small>' + YP.escapeHtml( meta[ META.group ] ) + '</small>' : '' ) + '</div></div></td>' +
						'<td><span class="yp-chip">' + priceLabel + '</span></td>' +
						'<td>' + ( slots.length ? slots.map( function ( s, i ) { return '<span class="yp-chip">' + ( i + 1 ) + ' · ' + YP.escapeHtml( s.name || 'Unnamed' ) + '</span>'; } ).join( ' ' ) : 'One color, no choice' ) + '</td>' +
						'<td><span class="yp-pill ' + ( isPublished ? 'yp-pill--good' : 'yp-pill--neutral' ) + '">' + ( isPublished ? 'Published' : 'Draft' ) + '</span></td>' +
						'<td class="yp-row-actions">' +
							( isPublished && print.link ? '<a class="yp-row-action" href="' + YP.escapeAttr( print.link ) + '" target="_blank" rel="noopener">View</a>' : '' ) +
							'<button type="button" class="yp-row-action" data-yp-edit="' + print.id + '">Edit</button>' +
							'<button type="button" class="yp-row-action" data-yp-delete="' + print.id + '">Delete</button>' +
						'</td>' +
					'</tr>'
				);
			} ).join( '' );
		}

		function findById( id ) {
			id = parseInt( id, 10 );
			for ( var i = 0; i < allPrints.length; i++ ) {
				if ( allPrints[ i ].id === id ) {
					return allPrints[ i ];
				}
			}
			return null;
		}

		function deletePrint( print ) {
			if ( ! print || ! window.confirm( 'Delete "' + print.title.raw + '"? This moves it to Trash and takes it off the site.' ) ) {
				return;
			}
			YP.request( endpoint( '/' + print.id ), { method: 'DELETE' } )
				.then( load )
				.catch( function ( error ) {
					window.alert( 'Couldn’t delete: ' + error.message );
				} );
		}

		/* ---------- Editor ---------- */

		function openForm( print ) {
			var isEdit = !! print;
			var meta = ( print && print.meta ) || {};
			var slots = ( meta[ META.slots ] || [] ).map( function ( s ) {
				return { name: s.name || '', hint: s.hint || '', x: s.x, y: s.y, colors: ( s.colors || [] ).slice(), default_id: s.default_id || 0, part: s.part || '' };
			} );
			var sizePrices = meta[ META.sizePrices ] || {};
			var sizeImages = meta[ META.sizeImages ] || {};
			var sizeModels = meta[ META.sizeModels ] || {};
			var packed = meta[ META.packed ] || {};
			var sizes = ( meta[ META.sizes ] || [] ).map( function ( name ) {
				return Object.assign( {}, packed[ name ], { name: name, price: sizePrices[ name ] ? String( sizePrices[ name ] ) : '', imageId: parseInt( sizeImages[ name ], 10 ) || 0, imageUrl: '', model: sizeModels[ name ] || '' } );
			} );
			// Theme case models for the live 3D preview (assets/models/cases).
			var printModels = ( window.yeffoprintAdminApp && window.yeffoprintAdminApp.printModels ) || {};
			function modelSelect( current ) {
				var keys = Object.keys( printModels );
				if ( ! keys.length ) {
					return '';
				}
				return '<select data-yp-size-field="model" aria-label="3D model for this size" title="Live 3D preview on the product page">' +
					'<option value="">No 3D model</option>' +
					keys.map( function ( key ) {
						return '<option value="' + YP.escapeAttr( key ) + '"' + ( key === current ? ' selected' : '' ) + '>' + YP.escapeHtml( printModels[ key ] ) + '</option>';
					} ).join( '' ) +
				'</select>';
			}
			// A YeffoVault: customers pick slot counts instead of a size (class-print-vault.php).
			var vault = meta[ META.vault ] && meta[ META.vault ].style ? meta[ META.vault ] : null;
			var holdsPens = !! vault && 'pens' === vault.holds;
			var holdsGear = !! vault && 'gear' === vault.holds;
			var holdsCaddy = !! vault && 'caddy' === vault.holds;
			var slotPrice = function ( key, amount, label ) {
				return '<div class="yp-field"><label for="yp-pr-vault-' + key + '">' + label + '</label><input type="number" step="0.01" min="0" id="yp-pr-vault-' + key + '" name="vault_' + key + '" value="' + ( parseFloat( amount ) || 0 ) + '" /></div>';
			};
			var holdsStation = !! vault && 'station' === vault.holds;
			// The storage box's inserts, in the page's order (INSERTS in class-print-vault.php).
			var GEAR = [ [ 'bins', 'Compartments' ], [ 'batteries', 'Batteries' ], [ 'cards', 'Memory cards' ] ];
			var gearPrice = function ( key, size, amount, label ) {
				return '<div class="yp-field"><label for="yp-pr-gear-' + key + size + '">' + label + '</label><input type="number" step="0.01" min="0" id="yp-pr-gear-' + key + size + '" name="gear_' + key + '_' + size + '" value="' + ( parseFloat( amount ) || 0 ) + '" /></div>';
			};
			var gearHtml = function () {
				var boxes = vault.boxes || {};
				return '<div class="yp-field"><label>Empty box prices</label><p class="yp-field__hint">The small box is the base price above.</p><div class="yp-form__row">' + gearPrice( 'box', 'm', boxes.m, 'Medium ($)' ) + gearPrice( 'box', 'l', boxes.l, 'Large ($)' ) + '</div></div>' +
					GEAR.map( function ( g ) {
						var insert = ( vault.inserts || {} )[ g[ 0 ] ] || {};
						return '<div class="yp-field"><label><input type="checkbox" name="gear_' + g[ 0 ] + '_on"' + ( insert.on ? ' checked' : '' ) + ' /> Offer the ' + g[ 1 ].toLowerCase() + ' insert</label>' +
							'<div class="yp-form__row yp-form__row--three">' + gearPrice( g[ 0 ], 's', insert.s, 'Small adds ($)' ) + gearPrice( g[ 0 ], 'm', insert.m, 'Medium adds ($)' ) + gearPrice( g[ 0 ], 'l', insert.l, 'Large adds ($)' ) + '</div></div>';
					} ).join( '' );
			};
			// Stacking bins: customers set the size and pattern (class-print-bins.php). Same keys as its META.
			var bins = meta[ META.bins ] && meta[ META.bins ].m ? meta[ META.bins ] : null;
			var BINS = [
				[ [ 'm', 'One medium, 6 x 7 x 4 in ($)' ], [ 'l', 'One large, 8 x 9 x 5 in ($)' ] ],
				[ [ 'set_s', 'Set of 3 small ($)' ], [ 'set_m', 'Set of 3 medium ($)' ], [ 'set_l', 'Set of 3 large ($)' ] ],
				[ [ 'two_color', 'Two colors adds, each bin ($)' ], [ 'name', 'A name adds, each bin ($)' ] ]
			];
			var binsHtml = function () {
				return '<div class="yp-field"><label>Bin prices</label><p class="yp-field__hint">The base price above is one small bin, 4 x 5 x 3 in. Any other size is priced between these by how much filament it takes, rounded up to a whole dollar.</p>' +
					BINS.map( function ( row ) {
						return '<div class="yp-form__row' + ( 3 === row.length ? ' yp-form__row--three' : '' ) + '">' + row.map( function ( f ) {
							return '<div class="yp-field"><label for="yp-pr-bins-' + f[ 0 ] + '">' + f[ 1 ] + '</label><input type="number" step="0.01" min="0" id="yp-pr-bins-' + f[ 0 ] + '" name="bins_' + f[ 0 ] + '" value="' + ( parseFloat( bins[ f[ 0 ] ] ) || 0 ) + '" /></div>';
						} ).join( '' ) + '</div>';
					} ).join( '' ) + '</div>';
			};
			// A YeffoScan stand: customers pick the shape, words and link (class-print-scan.php).
			var scan = meta[ META.scan ] && meta[ META.scan ].kind ? meta[ META.scan ] : null;
			// A YeffoMarket piece and the like: customers pick the options and words (class-print-kit.php).
			var kit = meta[ META.kit ] && meta[ META.kit ].kind ? meta[ META.kit ] : null;
			var kitPrices = kit ? ( ( yeffoprintAdminApp.vault || {} ).kits || {} )[ kit.kind ] || [] : [];
			var kitHtml = function () {
				return '<div class="yp-field"><label>What each choice adds</label><p class="yp-field__hint">Added to the base price above. The total is rounded up to a whole dollar.</p><div class="yp-form__row yp-form__row--three">' +
					kitPrices.map( function ( row ) {
						var now = ( kit.adds || {} )[ row[ 0 ] ];
						return '<div class="yp-field"><label for="yp-pr-kit-' + YP.escapeAttr( row[ 0 ] ) + '">' + YP.escapeHtml( row[ 1 ] ) + ' ($)</label><input type="number" step="0.01" min="0" id="yp-pr-kit-' + YP.escapeAttr( row[ 0 ] ) + '" data-yp-kit-add="' + YP.escapeAttr( row[ 0 ] ) + '" value="' + ( parseFloat( undefined === now ? row[ 2 ] : now ) || 0 ) + '" /></div>';
					} ).join( '' ) + '</div></div>';
			};
			var addons = meta[ META.addons ] || {};
			var plates = meta[ META.plates ] || {};
			var activeSlot = slots.length ? 0 : -1;
			var photoUrl = isEdit ? imageUrl( print ) : '';

			var drawer = document.createElement( 'div' );
			drawer.className = 'yp-drawer yp-drawer--center yp-drawer--wide';
			drawer.setAttribute( 'aria-hidden', 'true' );
			drawer.innerHTML =
				'<div class="yp-drawer__backdrop"></div>' +
				'<div class="yp-drawer__panel" role="dialog" aria-modal="true" aria-label="' + ( isEdit ? 'Edit 3D Print' : 'Add 3D Print' ) + '">' +
					'<div class="yp-drawer__header"><span>' + ( isEdit ? 'Edit 3D Print' : 'Add 3D Print' ) + '</span>' +
						'<button type="button" class="yp-icon-button" data-yp-drawer-close aria-label="Close">&times;</button>' +
					'</div>' +
					'<div class="yp-drawer__body">' +
						'<form class="yp-form" data-yp-form>' +
							'<div data-yp-form-error></div>' +
							'<div class="yp-form__row yp-form__row--three">' +
								'<div class="yp-field"><label for="yp-pr-name">Name</label><input type="text" id="yp-pr-name" name="name" required value="' + ( isEdit ? YP.escapeAttr( print.title.raw ) : '' ) + '" /></div>' +
								'<div class="yp-field"><label for="yp-pr-price">Base price ($)</label><input type="number" step="0.01" min="0" id="yp-pr-price" name="price" value="' + ( parseFloat( meta[ META.price ] ) || '' ) + '" /></div>' +
								'<div class="yp-field"><label for="yp-pr-ships">Ships in</label><input type="text" id="yp-pr-ships" name="ships_in" placeholder="3 to 5 days" value="' + YP.escapeAttr( meta[ META.shipsIn ] || '' ) + '" /></div>' +
							'</div>' +
							'<div class="yp-field"><label for="yp-pr-group">Category</label><input type="text" id="yp-pr-group" name="print_group" list="yp-pr-groups" autocomplete="off" value="' + YP.escapeAttr( meta[ META.group ] || '' ) + '" />' +
								'<datalist id="yp-pr-groups">' + allPrints.map( function ( p ) { return ( p.meta || {} )[ META.group ] || ''; } ).filter( function ( g, i, all ) { return g && all.indexOf( g ) === i; } ).map( function ( g ) { return '<option value="' + YP.escapeAttr( g ) + '"></option>'; } ).join( '' ) + '</datalist>' +
								'<p class="yp-field__hint">The heading it’s listed under on the 3D Prints page. Pick one you already use, or type a new one.</p></div>' +
							'<div class="yp-field"><label>Shipping prices</label>' +
								'<p class="yp-field__hint">For items that cost more to ship. When this item is in the cart, each shipping option costs at least the price set here. An order only ever pays its highest shipping price, never two added together, and an add-on order pays just the difference. Free shipping and local pickup stay free. Leave a box empty to use that option\u2019s normal rate.' + ( vault || bins || scan || kit ? ' Shipping weight and size are worked out from the ' + ( kit ? 'options' : scan ? 'shape' : bins ? 'size' : 'slots or box' ) + ' the customer picks.' : '' ) + '</p>' +
								'<div class="yp-print-shipping-editor">' +
									( shippingOptions.length ? shippingOptions.map( function ( option ) {
										var value = parseFloat( ( meta[ META.shipping ] || {} )[ option.id ] ) || '';
										return '<div class="yp-field"><label for="yp-pr-ship-' + YP.escapeAttr( option.id ) + '">' + YP.escapeHtml( option.label ) + ' <small>(' + YP.escapeHtml( option.zone ) + ')</small></label>' +
											'<input type="number" step="0.01" min="0" id="yp-pr-ship-' + YP.escapeAttr( option.id ) + '" data-yp-ship="' + YP.escapeAttr( option.id ) + '" placeholder="Normal rate" value="' + value + '" /></div>';
									} ).join( '' ) : '<p class="yp-field__hint">Couldn\u2019t load shipping options. Close and reopen to try again.</p>' ) +
								'</div>' +
							'</div>' +
							'<div class="yp-field"><label for="yp-pr-desc">Description</label><textarea id="yp-pr-desc" name="description" rows="3">' + YP.escapeHtml( isEdit ? ( print.content.raw || '' ).replace( /<[^>]+>/g, '' ).trim() : '' ) + '</textarea><p class="yp-field__hint">The first sentence also shows under the item on the 3D Prints page, so keep it short.</p></div>' +
							( bins ? binsHtml() : '' ) +
							( kit ? kitHtml() : '' ) +
							( scan && 'tap' !== scan.kind && 'wifi' !== scan.kind ? '<div class="yp-form__row yp-form__row--three"><div class="yp-field"><label for="yp-pr-scan-tap">Tap chip adds ($)</label><input type="number" step="0.01" min="0" id="yp-pr-scan-tap" name="scan_tap" value="' + ( parseFloat( scan.tap ) || 0 ) + '" /></div></div>' : '' ) +
							( vault ?
								( holdsGear ? gearHtml() : '' ) +
								'<div class="yp-field"><label>' + ( holdsGear ? 'Printing' : holdsCaddy ? 'YeffoCaddy slots' : 'YeffoVault slots' ) + '</label>' +
									( holdsGear ? '' : '<p class="yp-field__hint">' + ( holdsPens ? 'Customers pick how many pens, needles and alcohol pad pockets they need. The price is the base price plus this for every pen, the first one too.' : holdsStation ? 'Customers pick how many pens, vials, needles and cartridges they need. The price is the base price plus these, rounded up to a whole dollar. Needles, cartridges and alcohol pads are included.' : holdsCaddy ? 'Customers pick vial slots and cups. The price is the base price plus these, rounded up to a whole dollar. The tray is always included.' : 'Customers pick how many 3 mL, 10 mL and 30 mL slots they need. The price is the base price plus these, rounded up to a whole dollar.' ) + '</p>' ) +
									'<div class="yp-form__row yp-form__row--three">' +
										( holdsGear ? '' : holdsPens ?
											slotPrice( 'pen', vault.per_pen, 'Each pen ($)' ) :
											( holdsStation ? slotPrice( 'pen', vault.per_pen, 'Each pen ($)' ) : '' ) + slotPrice( '3', vault.per_3ml, 'Each 3 mL slot ($)' ) + slotPrice( '10', vault.per_10ml, 'Each 10 mL slot ($)' ) + ( holdsStation ? '' : slotPrice( '30', undefined === vault.per_30ml ? 1.5 : vault.per_30ml, 'Each 30 mL slot ($)' ) ) +
											( holdsCaddy ? slotPrice( 'cup', vault.per_cup, 'Each cup ($)' ) : '' ) ) +
										( holdsCaddy ? '' : '<div class="yp-field"><label for="yp-pr-vault-colors">Spools your printer loads at once</label><input type="number" step="1" min="1" max="16" id="yp-pr-vault-colors" name="vault_colors" value="' + ( parseInt( vault.max_colors, 10 ) || 8 ) + '" /></div>' +
										'<div class="yp-field"><label for="yp-pr-vault-front">Front text charge ($)</label><input type="number" step="0.01" min="0" id="yp-pr-vault-front" name="vault_front" value="' + ( undefined === vault.front_price ? 3 : parseFloat( vault.front_price ) || 0 ) + '" /></div>' ) +
									'</div>' +
								'</div>' : '' ) +
							'<div class="yp-field"' + ( vault || bins || scan || kit ? ' hidden' : '' ) + '><label>Sizes</label>' +
								'<p class="yp-field__hint">The customer picks one. Give a size its own price, or leave the price empty to use the base price. A size\u2019s photo replaces the main photo while it\u2019s picked. No sizes means the item comes in one size. Weight and measurements are for the finished item, closed, without a box: checkout adds the box and quotes shipping from it. Fill in all four, or it\u2019s quoted as your usual label mailer.</p>' +
								'<div class="yp-print-sizes-editor" data-yp-sizes></div>' +
								'<button type="button" class="yp-row-action" data-yp-size-add>+ Add size</button>' +
								'<div class="yp-field__hint">Sold in one size? Its weight and measurements: ' + packedInputs( packed[ '*' ] || {}, 'data-yp-packed', 'the item' ) + '</div>' +
								( Object.keys( printModels ).length ?
									'<p class="yp-field__hint" data-yp-item-model>Sold in one size? Its 3D model: ' +
										'<select name="item_model" aria-label="3D model when there are no sizes" title="Live 3D preview on the product page">' +
											'<option value="">No 3D model</option>' +
											Object.keys( printModels ).map( function ( key ) {
												return '<option value="' + YP.escapeAttr( key ) + '"' + ( key === ( sizeModels[ '*' ] || '' ) ? ' selected' : '' ) + '>' + YP.escapeHtml( printModels[ key ] ) + '</option>';
											} ).join( '' ) +
										'</select></p>' : '' ) +
							'</div>' +
							'<div class="yp-field"' + ( bins || scan || kit ? ' hidden' : '' ) + '><label>Personalization</label>' +
								'<p class="yp-field__hint">Paid extras the customer can tick on the product page. Both start unticked.</p>' +
								'<div class="yp-print-addons-editor">' +
									'<div class="yp-field"><label for="yp-pr-area">Where it goes</label><input type="text" id="yp-pr-area" name="addon_area" placeholder="lid" value="' + YP.escapeAttr( addons.area || 'lid' ) + '" /></div>' +
									'<div class="yp-field yp-field--checkbox"><input type="checkbox" id="yp-pr-text" name="addon_text"' + ( addons.text ? ' checked' : '' ) + ' /><label for="yp-pr-text">Offer custom text</label></div>' +
									'<div class="yp-field"><label for="yp-pr-text-price">Text charge ($)</label><input type="number" step="0.01" min="0" id="yp-pr-text-price" name="addon_text_price" value="' + ( parseFloat( addons.text_price ) || '' ) + '" /></div>' +
									'<div class="yp-field"><label for="yp-pr-text-max">Max characters</label><input type="number" step="1" min="1" max="200" id="yp-pr-text-max" name="addon_text_max" value="' + ( parseInt( addons.text_max, 10 ) || 30 ) + '" /></div>' +
									'<div class="yp-field yp-field--checkbox"><input type="checkbox" id="yp-pr-image" name="addon_image"' + ( addons.image ? ' checked' : '' ) + ' /><label for="yp-pr-image">Offer custom image</label></div>' +
									'<div class="yp-field"><label for="yp-pr-image-price">Image charge ($)</label><input type="number" step="0.01" min="0" id="yp-pr-image-price" name="addon_image_price" value="' + ( parseFloat( addons.image_price ) || '' ) + '" /></div>' +
									'<div class="yp-field yp-field--checkbox"><input type="checkbox" id="yp-pr-image-multi" name="addon_image_multi"' + ( addons.image_multi ? ' checked' : '' ) + ' /><label for="yp-pr-image-multi">Offer \u201cMatch my logo\u2019s colors\u201d</label></div>' +
									'<div class="yp-field"><label for="yp-pr-image-multi-price">Logo colors charge ($)</label><input type="number" step="0.01" min="0" id="yp-pr-image-multi-price" name="addon_image_multi_price" value="' + ( parseFloat( addons.image_multi_price ) || '' ) + '" /></div>' +
								'</div>' +
							'</div>' +
							'<div class="yp-field"><label>Top & bottom finish</label>' +
								'<p class="yp-field__hint">Build plates the customer can pick for the pattern on the case bottom and lid top. Tick two or more to show the choice (Standard starts picked). One ticked is used without asking; none hides it.</p>' +
								'<div class="yp-print-addons-editor">' +
									PLATES.map( function ( plate ) {
										var on = Object.prototype.hasOwnProperty.call( plates, plate[ 0 ] );
										return '<div class="yp-field yp-field--checkbox"><input type="checkbox" id="yp-pr-plate-' + plate[ 0 ] + '" name="plate_' + plate[ 0 ] + '"' + ( on ? ' checked' : '' ) + ' /><label for="yp-pr-plate-' + plate[ 0 ] + '">' + plate[ 1 ] + '</label></div>' +
											'<div class="yp-field"><label for="yp-pr-plate-' + plate[ 0 ] + '-price">' + plate[ 1 ] + ' charge ($)</label><input type="number" step="0.01" min="0" id="yp-pr-plate-' + plate[ 0 ] + '-price" name="plate_' + plate[ 0 ] + '_price" value="' + ( on && parseFloat( plates[ plate[ 0 ] ] ) ? parseFloat( plates[ plate[ 0 ] ] ) : '' ) + '" /></div>';
									} ).join( '' ) +
								'</div>' +
							'</div>' +

							'<div class="yp-print-editor">' +
								'<div class="yp-print-editor__slots">' +
									'<h3 class="yp-print-editor__heading">Color choices</h3>' +
									'<p class="yp-field__hint">Each choice is one part of the print the customer picks a color for. Name the part, pick the color it starts on, then click the photo to show where it is. ' + 'Customers can pick any color that has a spool on your filament list, including ones you add later. Colors that print into one piece have to be the same material, so the page never lets PLA and PETG mix there.' + ' Extra charges are on each color in <a href="#/filament">Filament</a>.</p>' +
									'<div class="yp-print-count">' +
										'<div><strong>How many colors can the customer pick?</strong><span>Set 0 for a single-color item with no choice.</span></div>' +
										'<div class="yp-print-count__stepper">' +
											'<button type="button" data-yp-count="-1" aria-label="One fewer color choice">&minus;</button>' +
											'<output data-yp-count-value>0</output>' +
											'<button type="button" data-yp-count="1" aria-label="One more color choice">+</button>' +
										'</div>' +
									'</div>' +
									'<div data-yp-slots></div>' +
								'</div>' +
								'<div class="yp-print-editor__photo">' +
									'<h3 class="yp-print-editor__heading">Where each color goes</h3>' +
									'<p class="yp-print-editor__hint" data-yp-photo-hint></p>' +
									'<div class="yp-print-photo" data-yp-photo></div>' +
									'<div class="yp-media-field__buttons yp-print-photo__buttons">' +
										'<input type="hidden" data-yp-photo-id value="' + ( isEdit ? print.featured_media || '' : '' ) + '" />' +
										'<span hidden data-yp-photo-preview></span>' +
										'<button type="button" class="yp-row-action" data-yp-photo-select>' + ( photoUrl ? 'Change photo' : 'Select main photo' ) + '</button>' +
										'<button type="button" class="yp-row-action" data-yp-photo-remove ' + ( photoUrl ? '' : 'hidden' ) + '>Remove photo</button>' +
									'</div>' +
								'</div>' +
							'</div>' +

							'<div class="yp-field--checkbox yp-field"><input type="checkbox" id="yp-pr-active" name="active"' + ( isEdit && 'publish' === print.status ? ' checked' : '' ) + ' /><label for="yp-pr-active">Published (shows in the 3D Prints section)</label></div>' +
							'<div class="yp-form__actions">' +
								'<button type="submit" class="wp-block-button__link is-style-accent" data-yp-save>' + ( isEdit ? 'Save item' : 'Add item' ) + '</button>' +
								'<button type="button" class="wp-block-button__link is-style-outline" data-yp-drawer-close>Cancel</button>' +
							'</div>' +
						'</form>' +
					'</div>' +
				'</div>';

			document.body.appendChild( drawer );
			YP.initDrawer( drawer );
			YP.openDrawer( drawer );

			var form = drawer.querySelector( '[data-yp-form]' );
			var slotsEl = drawer.querySelector( '[data-yp-slots]' );
			var countEl = drawer.querySelector( '[data-yp-count-value]' );
			var photoEl = drawer.querySelector( '[data-yp-photo]' );
			var photoHintEl = drawer.querySelector( '[data-yp-photo-hint]' );
			var sizesEl = drawer.querySelector( '[data-yp-sizes]' );

			function renderSizes() {
				sizesEl.innerHTML = sizes.map( function ( size, i ) {
					return '<div class="yp-print-size-row" data-yp-size="' + i + '">' +
						'<input type="text" data-yp-size-field="name" placeholder="Size, e.g. 10 vials" value="' + YP.escapeAttr( size.name ) + '" aria-label="Size name" />' +
						'<input type="number" step="0.01" min="0" data-yp-size-field="price" placeholder="Base price" value="' + YP.escapeAttr( size.price ) + '" aria-label="Price for this size" />' +
						'<span class="yp-print-size-row__photo">' +
							( size.imageUrl ? '<img src="' + YP.escapeAttr( size.imageUrl ) + '" alt="" />' : '' ) +
							'<button type="button" class="yp-row-action" data-yp-size-photo>' + ( size.imageId ? 'Change photo' : 'Add photo' ) + '</button>' +
							( size.imageId ? '<button type="button" class="yp-row-action" data-yp-size-photo-remove aria-label="Remove this size\u2019s photo">&times;</button>' : '' ) +
						'</span>' +
						modelSelect( size.model ) +
						'<button type="button" class="yp-row-action" data-yp-size-up aria-label="Move up"' + ( i ? '' : ' disabled' ) + '>&uarr;</button>' +
						'<button type="button" class="yp-row-action" data-yp-size-remove>Remove</button>' +
						packedInputs( size, 'data-yp-size-field', size.name || 'this size' ) +
					'</div>';
				} ).join( '' );
			}

			sizesEl.addEventListener( 'change', function ( event ) {
				var row = event.target.closest( '[data-yp-size]' );
				if ( row && 'model' === event.target.getAttribute( 'data-yp-size-field' ) ) {
					sizes[ parseInt( row.getAttribute( 'data-yp-size' ), 10 ) ].model = event.target.value;
				}
			} );

			sizesEl.addEventListener( 'input', function ( event ) {
				var row = event.target.closest( '[data-yp-size]' );
				var field = event.target.getAttribute( 'data-yp-size-field' );
				if ( row && field ) {
					sizes[ parseInt( row.getAttribute( 'data-yp-size' ), 10 ) ][ field ] = event.target.value;
				}
			} );

			sizesEl.addEventListener( 'click', function ( event ) {
				var row = event.target.closest( '[data-yp-size]' );
				if ( ! row ) {
					return;
				}
				var i = parseInt( row.getAttribute( 'data-yp-size' ), 10 );
				if ( event.target.closest( '[data-yp-size-photo]' ) ) {
					pickSizePhoto( sizes[ i ] );
					return;
				}
				if ( event.target.closest( '[data-yp-size-photo-remove]' ) ) {
					sizes[ i ].imageId = 0;
					sizes[ i ].imageUrl = '';
					renderSizes();
					return;
				}
				if ( event.target.closest( '[data-yp-size-remove]' ) ) {
					sizes.splice( i, 1 );
					renderSizes();
				} else if ( event.target.closest( '[data-yp-size-up]' ) && i > 0 ) {
					sizes.splice( i - 1, 0, sizes.splice( i, 1 )[ 0 ] );
					renderSizes();
				}
			} );

			drawer.querySelector( '[data-yp-size-add]' ).addEventListener( 'click', function () {
				sizes.push( { name: '', price: '', imageId: 0, imageUrl: '', model: '' } );
				renderSizes();
				var inputs = sizesEl.querySelectorAll( '[data-yp-size-field="name"]' );
				inputs[ inputs.length - 1 ].focus();
			} );

			// One media frame per pick, so each size row gets its own photo.
			function pickSizePhoto( size ) {
				if ( typeof wp === 'undefined' || ! wp.media ) {
					return;
				}
				var frame = wp.media( {
					title: 'Photo for ' + ( size.name.trim() || 'this size' ),
					multiple: false,
					library: { type: 'image' },
					button: { text: 'Use this photo' }
				} );
				frame.on( 'select', function () {
					var attachment = frame.state().get( 'selection' ).first().toJSON();
					size.imageId = attachment.id;
					size.imageUrl = ( attachment.sizes && attachment.sizes.thumbnail && attachment.sizes.thumbnail.url ) || attachment.url;
					renderSizes();
				} );
				frame.open();
			}

			// Thumbnails for sizes that already have a photo.
			var savedIds = sizes.map( function ( size ) { return size.imageId; } ).filter( Boolean );
			if ( savedIds.length ) {
				YP.request( yeffoprintAdminApp.wpApiUrl + 'media?include=' + savedIds.join( ',' ) + '&per_page=100&_fields=id,source_url,media_details' )
					.then( function ( media ) {
						( media || [] ).forEach( function ( item ) {
							var thumb = ( item.media_details && item.media_details.sizes && item.media_details.sizes.thumbnail && item.media_details.sizes.thumbnail.source_url ) || item.source_url;
							sizes.forEach( function ( size ) {
								if ( size.imageId === item.id ) {
									size.imageUrl = thumb;
								}
							} );
						} );
						renderSizes();
					} )
					.catch( function () {} );
			}

			renderSizes();

			// What customers can pick on this item (YeffoPrint_Print_Meta::offered_filaments()).
			var offered = filaments;

			function setCount( n ) {
				n = Math.max( 0, Math.min( MAX_SLOTS, n ) );
				while ( slots.length < n ) {
					var colors = offered.map( function ( f ) { return f.id; } );
					slots.push( { name: '', hint: '', x: null, y: null, colors: colors, default_id: colors[ 0 ] || 0 } );
				}
				slots.length = n;
				if ( activeSlot >= n ) {
					activeSlot = n - 1;
				}
				if ( activeSlot < 0 && n ) {
					activeSlot = 0;
				}
				render();
			}

			function renderSlots() {
				countEl.textContent = slots.length;

				if ( ! offered.length ) {
					slotsEl.innerHTML = '<p class="yp-form__error">No colors yet. <a href="#/filament/add">Add a spool</a> first, then come back.</p>';
					return;
				}

				slotsEl.innerHTML = slots.map( function ( slot, i ) {
					var start = offered.filter( function ( f ) { return f.id === slot.default_id; } )[ 0 ];
					var placed = null !== slot.x && undefined !== slot.x && null !== slot.y && undefined !== slot.y;
					return (
						'<div class="yp-print-slot' + ( i === activeSlot ? ' is-active' : '' ) + '" data-yp-slot="' + i + '">' +
							'<div class="yp-print-slot__head">' +
								'<span class="yp-print-num">' + ( i + 1 ) + '</span>' +
								'<input type="text" data-yp-slot-field="name" placeholder="Part name, e.g. Base" value="' + YP.escapeAttr( slot.name ) + '" aria-label="Part name" />' +
								'<input type="text" data-yp-slot-field="hint" placeholder="Short hint, e.g. Bottom platform" value="' + YP.escapeAttr( slot.hint ) + '" aria-label="Hint" />' +
								'<button type="button" class="yp-print-where' + ( placed ? ' is-set' : '' ) + '" data-yp-slot-place>' + ( placed ? '&#10003; Dot placed' : 'Place dot' ) + '</button>' +
							'</div>' +
							'<div class="yp-print-slot__foot">' +
								'<label>Starts on ' + ( start ? swatch( start, 18 ) : '' ) + ' <select data-yp-slot-default aria-label="Default color">' +
									( start ? '' : '<option value="' + slot.default_id + '" selected>First available color</option>' ) +
									offered.map( function ( f ) {
										// The brand tells the two Greens apart.
										var brand = ( f.meta && f.meta._yp_filament_brand ) || '';
										return '<option value="' + f.id + '"' + ( start === f ? ' selected' : '' ) + '>' + YP.escapeHtml( f.title.raw + ( brand ? ' (' + brand + ')' : '' ) ) + '</option>';
									} ).join( '' ) +
								'</select></label>' +
								'<button type="button" class="yp-row-action" data-yp-slot-remove>Remove choice</button>' +
							'</div>' +
						'</div>'
					);
				} ).join( '' );
			}

			function renderPhoto() {
				if ( ! photoUrl ) {
					photoEl.innerHTML = '<div class="yp-print-photo__empty">Add the item’s main photo, then click it to place each color’s dot.</div>';
					photoHintEl.textContent = '';
					return;
				}

				photoEl.innerHTML = '<img src="' + YP.escapeAttr( photoUrl ) + '" alt="" draggable="false" />' +
					slots.map( function ( slot, i ) {
						if ( null === slot.x || undefined === slot.x || null === slot.y || undefined === slot.y ) {
							return '';
						}
						return '<span class="yp-print-dot' + ( i === activeSlot ? ' is-active' : '' ) + '" style="left:' + slot.x + '%;top:' + slot.y + '%">' + ( i + 1 ) + '</span>';
					} ).join( '' );

				photoHintEl.innerHTML = activeSlot >= 0
					? 'Placing dot <strong>' + ( activeSlot + 1 ) + ( slots[ activeSlot ].name ? ' · ' + YP.escapeHtml( slots[ activeSlot ].name ) : '' ) + '</strong>. Click that part on the photo.'
					: 'Add a color choice to place its dot.';
			}

			function render() {
				renderSlots();
				renderPhoto();
			}

			slotsEl.addEventListener( 'input', function ( event ) {
				var field = event.target.getAttribute( 'data-yp-slot-field' );
				var card = event.target.closest( '[data-yp-slot]' );
				if ( field && card ) {
					slots[ parseInt( card.getAttribute( 'data-yp-slot' ), 10 ) ][ field ] = event.target.value;
					if ( 'name' === field ) {
						renderPhoto();
					}
				}
			} );

			slotsEl.addEventListener( 'change', function ( event ) {
				var card = event.target.closest( '[data-yp-slot]' );
				if ( card && event.target.hasAttribute( 'data-yp-slot-default' ) ) {
					slots[ parseInt( card.getAttribute( 'data-yp-slot' ), 10 ) ].default_id = parseInt( event.target.value, 10 ) || 0;
					// The swatch follows the pick; keep the keyboard where it was.
					renderSlots();
					slotsEl.querySelectorAll( '[data-yp-slot-default]' )[ card.getAttribute( 'data-yp-slot' ) ].focus();
				}
			} );

			slotsEl.addEventListener( 'focusin', function ( event ) {
				var card = event.target.closest( '[data-yp-slot]' );
				var index = card ? parseInt( card.getAttribute( 'data-yp-slot' ), 10 ) : -1;
				if ( card && index !== activeSlot ) {
					activeSlot = index;
					slotsEl.querySelectorAll( '[data-yp-slot]' ).forEach( function ( el ) {
						el.classList.toggle( 'is-active', el === card );
					} );
					renderPhoto();
				}
			} );

			slotsEl.addEventListener( 'click', function ( event ) {
				var card = event.target.closest( '[data-yp-slot]' );
				if ( ! card ) {
					return;
				}
				var index = parseInt( card.getAttribute( 'data-yp-slot' ), 10 );
				activeSlot = index;

				if ( event.target.closest( '[data-yp-slot-remove]' ) ) {
					slots.splice( index, 1 );
					activeSlot = Math.min( index, slots.length - 1 );
					render();
					return;
				}

				if ( event.target.closest( 'select' ) ) {
					return;
				}

				if ( event.target.closest( '[data-yp-slot-place]' ) ) {
					render();
					photoEl.scrollIntoView( { block: 'nearest', behavior: 'smooth' } );
					return;
				}

				if ( ! event.target.closest( 'input' ) ) {
					render();
				}
			} );

			photoEl.addEventListener( 'click', function ( event ) {
				var img = photoEl.querySelector( 'img' );
				if ( ! img || activeSlot < 0 ) {
					return;
				}
				var rect = img.getBoundingClientRect();
				slots[ activeSlot ].x = Math.round( ( event.clientX - rect.left ) / rect.width * 1000 ) / 10;
				slots[ activeSlot ].y = Math.round( ( event.clientY - rect.top ) / rect.height * 1000 ) / 10;

				// Move on to the next choice still missing its dot, so placing
				// every dot is just clicking around the photo in order.
				for ( var i = 1; i <= slots.length; i++ ) {
					var next = ( activeSlot + i ) % slots.length;
					if ( null === slots[ next ].x || undefined === slots[ next ].x ) {
						activeSlot = next;
						break;
					}
				}
				render();
			} );

			drawer.querySelectorAll( '[data-yp-count]' ).forEach( function ( button ) {
				button.addEventListener( 'click', function () {
					setCount( slots.length + parseInt( button.getAttribute( 'data-yp-count' ), 10 ) );
				} );
			} );

			var photoIdInput = drawer.querySelector( '[data-yp-photo-id]' );
			var photoSelect = drawer.querySelector( '[data-yp-photo-select]' );
			YP.bindMediaPicker( {
				title: 'Select main photo',
				selectButton: photoSelect,
				removeButton: drawer.querySelector( '[data-yp-photo-remove]' ),
				idInput: photoIdInput,
				preview: drawer.querySelector( '[data-yp-photo-preview]' ),
				onSelect: function ( attachment ) {
					photoUrl = ( attachment.sizes && attachment.sizes.large && attachment.sizes.large.url ) || attachment.url;
					photoSelect.textContent = 'Change photo';
					renderPhoto();
				},
				onRemove: function () {
					photoUrl = '';
					photoSelect.textContent = 'Select main photo';
					renderPhoto();
				}
			} );

			form.addEventListener( 'submit', function ( event ) {
				event.preventDefault();
				var errorEl = drawer.querySelector( '[data-yp-form-error]' );
				var saveButton = drawer.querySelector( '[data-yp-save]' );
				var name = form.name.value.trim();
				var problem = '';

				if ( ! name ) {
					problem = 'Name is required.';
				} else {
					slots.forEach( function ( slot, i ) {
						if ( ! problem && ! slot.name.trim() ) {
							problem = 'Give color choice ' + ( i + 1 ) + ' a part name.';
						}
					} );
				}

				if ( problem ) {
					errorEl.innerHTML = '<p class="yp-form__error">' + YP.escapeHtml( problem ) + '</p>';
					errorEl.scrollIntoView( { block: 'nearest' } );
					return;
				}

				var body = {
					title: name,
					content: form.description.value.trim(),
					status: form.active.checked ? 'publish' : 'draft',
					featured_media: parseInt( photoIdInput.value, 10 ) || 0,
					meta: {}
				};
				body.meta[ META.price ] = Math.max( 0, parseFloat( form.price.value ) || 0 );
				body.meta[ META.shipsIn ] = form.ships_in.value.trim();
				body.meta[ META.group ] = form.print_group.value.trim();
				if ( shippingOptions.length ) {
					// Keep prices for options this list didn't show (a zone
					// method switched off for now) rather than wiping them.
					body.meta[ META.shipping ] = Object.assign( {}, meta[ META.shipping ] || {} );
					drawer.querySelectorAll( '[data-yp-ship]' ).forEach( function ( input ) {
						var id = input.getAttribute( 'data-yp-ship' );
						var price = parseFloat( input.value );
						if ( price > 0 ) {
							body.meta[ META.shipping ][ id ] = Math.round( price * 100 ) / 100;
						} else {
							delete body.meta[ META.shipping ][ id ];
						}
					} );
				}
				if ( vault ) {
					// A price that isn't on this item's form is 0.
					var each = function ( key ) { return form.elements[ 'vault_' + key ] ? Math.max( 0, parseFloat( form.elements[ 'vault_' + key ].value ) || 0 ) : 0; };
					body.meta[ META.vault ] = {
						style: vault.style,
						holds: vault.holds || 'vials',
						per_3ml: each( '3' ),
						per_10ml: each( '10' ),
						per_30ml: each( '30' ),
						per_cup: each( 'cup' ),
						per_pen: each( 'pen' ),
						front_price: each( 'front' ),
						max_colors: form.vault_colors ? Math.max( 1, parseInt( form.vault_colors.value, 10 ) || 8 ) : vault.max_colors || 8
					};
					if ( holdsGear ) {
						var amount = function ( key, size ) { return Math.max( 0, parseFloat( form.elements[ 'gear_' + key + '_' + size ].value ) || 0 ); };
						body.meta[ META.vault ].boxes = { m: amount( 'box', 'm' ), l: amount( 'box', 'l' ) };
						body.meta[ META.vault ].inserts = {};
						GEAR.forEach( function ( g ) {
							body.meta[ META.vault ].inserts[ g[ 0 ] ] = { on: form.elements[ 'gear_' + g[ 0 ] + '_on' ].checked, s: amount( g[ 0 ], 's' ), m: amount( g[ 0 ], 'm' ), l: amount( g[ 0 ], 'l' ) };
						} );
					}
				}
				if ( bins ) {
					body.meta[ META.bins ] = {};
					BINS.forEach( function ( row ) {
						row.forEach( function ( f ) { body.meta[ META.bins ][ f[ 0 ] ] = Math.max( 0, parseFloat( form.elements[ 'bins_' + f[ 0 ] ].value ) || 0 ); } );
					} );
				}
				if ( scan ) {
					body.meta[ META.scan ] = { kind: scan.kind, tap: form.elements.scan_tap ? Math.max( 0, parseFloat( form.elements.scan_tap.value ) || 0 ) : parseFloat( scan.tap ) || 0 };
				}
				if ( kit ) {
					body.meta[ META.kit ] = { kind: kit.kind, adds: Object.assign( {}, kit.adds ) };
					form.querySelectorAll( '[data-yp-kit-add]' ).forEach( function ( input ) {
						body.meta[ META.kit ].adds[ input.getAttribute( 'data-yp-kit-add' ) ] = Math.max( 0, parseFloat( input.value ) || 0 );
					} );
				}
				var seen = {};
				body.meta[ META.sizes ] = [];
				body.meta[ META.sizePrices ] = {};
				body.meta[ META.sizeImages ] = {};
				body.meta[ META.sizeModels ] = {};
				body.meta[ META.packed ] = {};
				sizes.forEach( function ( size ) {
					var name = size.name.trim();
					var price = parseFloat( size.price );
					if ( ! name || seen[ name ] ) {
						return;
					}
					seen[ name ] = true;
					body.meta[ META.sizes ].push( name );
					if ( price > 0 ) {
						body.meta[ META.sizePrices ][ name ] = Math.round( price * 100 ) / 100;
					}
					if ( size.imageId ) {
						body.meta[ META.sizeImages ][ name ] = size.imageId;
					}
					if ( packedValue( size ) ) {
						body.meta[ META.packed ][ name ] = packedValue( size );
					}
					if ( size.model ) {
						body.meta[ META.sizeModels ][ name ] = size.model;
					}
				} );
				var whole = {};
				drawer.querySelectorAll( '[data-yp-packed]' ).forEach( function ( input ) {
					whole[ input.getAttribute( 'data-yp-packed' ) ] = input.value;
				} );
				if ( packedValue( whole ) ) {
					body.meta[ META.packed ][ '*' ] = packedValue( whole );
				}
				// One-size items keep their 3D model under '*'.
				if ( form.item_model && form.item_model.value ) {
					body.meta[ META.sizeModels ][ '*' ] = form.item_model.value;
				}
				body.meta[ META.addons ] = {
					area: form.addon_area.value.trim() || 'lid',
					text: form.addon_text.checked,
					text_price: Math.max( 0, parseFloat( form.addon_text_price.value ) || 0 ),
					text_max: Math.max( 1, Math.min( 200, parseInt( form.addon_text_max.value, 10 ) || 30 ) ),
					image: form.addon_image.checked,
					image_price: Math.max( 0, parseFloat( form.addon_image_price.value ) || 0 ),
					image_multi: form.addon_image_multi.checked,
					image_multi_price: Math.max( 0, parseFloat( form.addon_image_multi_price.value ) || 0 )
				};
				body.meta[ META.plates ] = {};
				PLATES.forEach( function ( plate ) {
					if ( form[ 'plate_' + plate[ 0 ] ].checked ) {
						body.meta[ META.plates ][ plate[ 0 ] ] = Math.max( 0, Math.round( ( parseFloat( form[ 'plate_' + plate[ 0 ] + '_price' ].value ) || 0 ) * 100 ) / 100 );
					}
				} );
				body.meta[ META.slots ] = slots.map( function ( slot ) {
					return {
						name: slot.name.trim(),
						hint: slot.hint.trim(),
						x: null === slot.x || undefined === slot.x ? null : slot.x,
						y: null === slot.y || undefined === slot.y ? null : slot.y,
						colors: slot.colors,
						default_id: slot.default_id || 0,
						part: slot.part || ''
					};
				} );
				if ( ! isEdit ) {
					body.menu_order = allPrints.length;
				}

				errorEl.innerHTML = '';
				saveButton.disabled = true;
				saveButton.textContent = 'Saving…';

				post( isEdit ? print.id : 0, body )
					.then( function () {
						YP.closeDrawer( drawer );
						load();
					} )
					.catch( function ( error ) {
						saveButton.disabled = false;
						saveButton.textContent = isEdit ? 'Save item' : 'Add item';
						errorEl.innerHTML = '<p class="yp-form__error">Couldn’t save: ' + YP.escapeHtml( error.message ) + '</p>';
					} );
			} );

			render();
		}

		rowsEl.addEventListener( 'click', function ( event ) {
			var button = event.target.closest( 'button' );
			if ( ! button ) {
				return;
			}
			if ( button.hasAttribute( 'data-yp-edit' ) ) {
				openForm( findById( button.getAttribute( 'data-yp-edit' ) ) );
			} else if ( button.hasAttribute( 'data-yp-delete' ) ) {
				deletePrint( findById( button.getAttribute( 'data-yp-delete' ) ) );
			}
		} );

		viewEl.querySelector( '[data-yp-add]' ).addEventListener( 'click', function () { openForm( null ); } );
		searchEl.addEventListener( 'input', renderRows );

		load();
	};
} )();
