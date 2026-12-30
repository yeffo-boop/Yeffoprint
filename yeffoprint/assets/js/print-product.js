/**
 * 3D print product page (blocks/print-product/render.php). The page is
 * complete without this — every filament is a real radio button inside a
 * <details> — so this only adds the live parts: each part's picked
 * filament row, the pickers' search / group chips / bigger photo on
 * hover or press-and-hold, the badge on that part's photo dot, the
 * running total, the "Your print" summary, the optional lid text / lid image add-ons (the image goes
 * up through the same /custom-orders/uploads endpoint the custom label
 * form uses), and Add to Cart through yeffoprint-core's /prints/cart
 * endpoint, which opens the cart drawer the same way the label
 * configurator does (site.js listens for `yp:cart-updated`).
 */

( function () {
	'use strict';

	var root = document.getElementById( 'yp-print' );
	if ( ! root || typeof yeffoprintPrint === 'undefined' ) {
		return;
	}

	var form = root.querySelector( '[data-yp-print-form]' );
	var slots = Array.prototype.slice.call( root.querySelectorAll( '[data-yp-slot]' ) );
	var qtyInput = root.querySelector( '[data-yp-qty-input]' );
	var totalEl = root.querySelector( '[data-yp-total]' );
	var summaryEl = root.querySelector( '[data-yp-summary]' );
	var statusEl = root.querySelector( '[data-yp-status]' );
	var addButton = root.querySelector( '[data-yp-add]' );
	var sizesEl = root.querySelector( '[data-yp-sizes]' );
	var sizeErrorEl = root.querySelector( '[data-yp-size-error]' );
	var basePrice = parseFloat( root.getAttribute( 'data-yp-base-price' ) ) || 0;
	var fromPrice = parseFloat( root.getAttribute( 'data-yp-from-price' ) ) || basePrice;
	var textAddon = root.querySelector( '[data-yp-addon="text"]' );
	var frontAddon = root.querySelector( '[data-yp-addon="front"]' ); // YeffoVault only
	var frontInput = root.querySelector( '[data-yp-front]' );
	var frontCount = root.querySelector( '[data-yp-front-count]' );
	var imageAddon = root.querySelector( '[data-yp-addon="image"]' );
	var textInput = root.querySelector( '[data-yp-text]' );
	var textCount = root.querySelector( '[data-yp-text-count]' );
	var imageFile = root.querySelector( '[data-yp-image-file]' );
	var imageLabel = root.querySelector( '[data-yp-image-label]' );
	var imageId = 0;
	var photoEl = root.querySelector( '[data-yp-photo]' );
	var photoImg = root.querySelector( '[data-yp-photo-img]' );
	var photoEmpty = root.querySelector( '[data-yp-photo-empty]' );
	var mainImage = photoEl ? photoEl.getAttribute( 'data-yp-main-image' ) : '';
	var imageUploading = null;
	var scaleInput = root.querySelector( '[data-yp-image-scale]' );
	var rotateInput = root.querySelector( '[data-yp-image-rotate]' );
	var scaleOut = root.querySelector( '[data-yp-image-scale-out]' );
	var rotateOut = root.querySelector( '[data-yp-image-rotate-out]' );
	var placeReset = root.querySelector( '[data-yp-image-reset]' );
	var matchBox = root.querySelector( '[data-yp-image-match]' );
	var singleBox = root.querySelector( '[data-yp-image-single]' );
	var paletteEl = root.querySelector( '[data-yp-image-palette]' );
	var imagePalette = [];

	function money( amount ) {
		return '$' + amount.toFixed( 2 );
	}

	/* ---------- Filament pickers ---------- */

	var pickers = Array.prototype.slice.call( root.querySelectorAll( '[data-yp-fil-picker]' ) );

	// The picked filament's row: same tile as its card, name, then type, brand
	// and any extra charge.
	/** Extra days a filament takes while it runs low; it can still be ordered. */
	function waitOf( input ) {
		return input ? parseInt( input.getAttribute( 'data-wait' ), 10 ) || 0 : 0;
	}

	function waitText( days ) {
		return 'Ships in about ' + days + ( 1 === days ? ' extra day' : ' extra days' );
	}

	function renderChosen( pickerEl ) {
		var chosen = pickerEl.querySelector( '[data-yp-fil-chosen]' );
		var input = pickerEl.querySelector( 'input[type="radio"]:checked' );
		var toggle = chosen.querySelector( '.yp-fil-picker__toggle' );

		Array.prototype.slice.call( chosen.children ).forEach( function ( child ) {
			if ( child !== toggle ) {
				chosen.removeChild( child );
			}
		} );

		var tile;
		var text = document.createElement( 'span' );
		var name = document.createElement( 'b' );
		text.className = 'yp-fil__text';

		if ( input ) {
			tile = input.parentNode.querySelector( '.yp-fil__tile' ).cloneNode( true );
			var extra = parseFloat( input.getAttribute( 'data-extra' ) ) || 0;
			var small = document.createElement( 'small' );
			name.textContent = input.getAttribute( 'data-name' );
			small.textContent = [ input.getAttribute( 'data-brand' ), extra > 0 ? '+' + money( extra ) : '' ].filter( Boolean ).join( ' · ' );
			var sub = document.createElement( 'span' );
			sub.className = 'yp-fil__sub';
			sub.appendChild( input.parentNode.querySelector( '.yp-fil__type' ).cloneNode( true ) );
			sub.appendChild( small );
			text.appendChild( name );
			text.appendChild( sub );
			if ( waitOf( input ) ) {
				var wait = document.createElement( 'small' );
				wait.className = 'yp-fil__wait';
				wait.textContent = waitText( waitOf( input ) );
				text.appendChild( wait );
			}
		} else {
			tile = document.createElement( 'span' );
			tile.className = 'yp-fil__tile is-empty';
			name.className = 'is-missing';
			name.textContent = 'Pick a filament';
			text.appendChild( name );
		}

		chosen.insertBefore( tile, toggle );
		chosen.insertBefore( text, toggle );
	}

	function filterPicker( pickerEl ) {
		var search = pickerEl.querySelector( '[data-yp-fil-search]' );
		var chip = pickerEl.querySelector( '[data-yp-fil-chip].is-on' );
		var words = search ? search.value.trim().toLowerCase().split( /\s+/ ).filter( Boolean ) : [];
		var group = chip ? chip.getAttribute( 'data-yp-fil-chip' ) : '';
		var shown = 0;

		pickerEl.querySelectorAll( '[data-yp-fil-group]' ).forEach( function ( groupEl ) {
			var inGroup = ! group || groupEl.getAttribute( 'data-yp-fil-group' ) === group;
			var groupShown = 0;
			groupEl.querySelectorAll( '[data-yp-fil]' ).forEach( function ( card ) {
				var haystack = card.getAttribute( 'data-search' ) || '';
				var match = inGroup && words.every( function ( word ) { return haystack.indexOf( word ) !== -1; } );
				card.hidden = ! match;
				if ( match ) {
					groupShown++;
				}
			} );
			groupEl.hidden = ! groupShown;
			shown += groupShown;
		} );

		pickerEl.querySelector( '[data-yp-fil-empty]' ).hidden = shown > 0;
	}

	// One floating bigger photo, shared by every picker. It lives on
	// <body> so the scrolling list can't clip it.
	var zoomEl = document.createElement( 'div' );
	zoomEl.className = 'yp-fil-zoom';
	zoomEl.hidden = true;
	document.body.appendChild( zoomEl );
	var zoomTimer = null;
	var suppressClick = false;

	function showZoom( card ) {
		var input = card.querySelector( 'input' );
		var image = input.getAttribute( 'data-image' );
		if ( ! image ) {
			return;
		}
		var line = [ input.getAttribute( 'data-brand' ), input.getAttribute( 'data-line' ) ].filter( Boolean ).join( ' · ' );
		zoomEl.innerHTML = '';
		var img = document.createElement( 'img' );
		img.src = image;
		img.alt = '';
		var name = document.createElement( 'b' );
		name.textContent = input.getAttribute( 'data-name' );
		var small = document.createElement( 'small' );
		small.textContent = line;
		zoomEl.appendChild( img );
		zoomEl.appendChild( name );
		zoomEl.appendChild( small );
		zoomEl.hidden = false;

		// Beside the picker on wide screens, above the card otherwise.
		var rect = card.getBoundingClientRect();
		var panel = card.closest( '[data-yp-fil-picker]' ).getBoundingClientRect();
		var width = zoomEl.offsetWidth;
		var height = zoomEl.offsetHeight;
		var left = panel.left - width - 12;
		var top = Math.max( 8, Math.min( window.innerHeight - height - 8, rect.top + rect.height / 2 - height / 2 ) );
		if ( left < 8 ) {
			left = Math.max( 8, Math.min( window.innerWidth - width - 8, rect.left + rect.width / 2 - width / 2 ) );
			top = rect.top - height - 8 < 8 ? rect.bottom + 8 : rect.top - height - 8;
		}
		zoomEl.style.left = left + 'px';
		zoomEl.style.top = top + 'px';
	}

	function hideZoom() {
		clearTimeout( zoomTimer );
		zoomEl.hidden = true;
	}

	pickers.forEach( function ( pickerEl ) {
		var tools = pickerEl.querySelector( '[data-yp-fil-tools]' );
		var search = pickerEl.querySelector( '[data-yp-fil-search]' );

		if ( tools ) {
			tools.hidden = false;
		}
		if ( search ) {
			search.addEventListener( 'input', function () { filterPicker( pickerEl ); } );
			// Enter in the search box shouldn't submit the whole form.
			search.addEventListener( 'keydown', function ( event ) {
				if ( 'Enter' === event.key ) {
					event.preventDefault();
				}
			} );
		}

		pickerEl.querySelectorAll( '[data-yp-fil-chip]' ).forEach( function ( chip ) {
			chip.addEventListener( 'click', function () {
				pickerEl.querySelectorAll( '[data-yp-fil-chip]' ).forEach( function ( other ) {
					other.classList.toggle( 'is-on', other === chip );
					other.setAttribute( 'aria-pressed', other === chip ? 'true' : 'false' );
				} );
				filterPicker( pickerEl );
			} );
		} );

		pickerEl.querySelectorAll( '[data-yp-fil]' ).forEach( function ( card ) {
			// A tap or click picks and folds the picker back to one row;
			// arrow keys move through filaments without closing it.
			card.addEventListener( 'click', function ( event ) {
				if ( suppressClick ) {
					event.preventDefault();
					suppressClick = false;
					return;
				}
				if ( event.target.tagName === 'INPUT' && ! event.detail ) {
					return;
				}
				var input = card.querySelector( 'input' );
				if ( input.disabled ) {
					return;
				}
				setTimeout( function () {
					pickerEl.open = false;
					hideZoom();
					pickerEl.querySelector( 'summary' ).focus( { preventScroll: true } );
				}, 120 );
			} );

			card.addEventListener( 'mouseenter', function () {
				if ( window.matchMedia( '(hover: hover)' ).matches ) {
					showZoom( card );
				}
			} );
			card.addEventListener( 'mouseleave', hideZoom );

			card.addEventListener( 'touchstart', function () {
				clearTimeout( zoomTimer );
				zoomTimer = setTimeout( function () {
					suppressClick = true;
					showZoom( card );
				}, 450 );
			}, { passive: true } );
			card.addEventListener( 'touchmove', hideZoom, { passive: true } );
			card.addEventListener( 'touchend', function () {
				clearTimeout( zoomTimer );
				if ( ! zoomEl.hidden ) {
					setTimeout( hideZoom, 900 );
				}
			} );
			card.addEventListener( 'contextmenu', function ( event ) {
				if ( ! zoomEl.hidden ) {
					event.preventDefault(); // Long-press shows the photo, not the browser menu.
				}
			} );
		} );

		pickerEl.addEventListener( 'toggle', hideZoom );
		pickerEl.querySelector( '[data-yp-fil-list]' ).addEventListener( 'scroll', hideZoom, { passive: true } );
	} );

	/* ---------- YeffoVault slot counts (class-print-vault.php) ---------- */

	var vaultEl = root.querySelector( '[data-yp-vault]' );
	// 3 mL, 10 mL and 30 mL slots (then the YeffoCaddy's wide and narrow cups), or pens, needles and alcohol pad pockets on the pen case.
	var vaultInputs = vaultEl ? Array.prototype.slice.call( vaultEl.querySelectorAll( '[data-yp-vault-count]' ) ) : [];
	var holdsPens = !! vaultEl && 'pens' === vaultEl.getAttribute( 'data-holds' );
	// The storage box: a size and an insert, both radio buttons.
	var holdsGear = !! vaultEl && 'gear' === vaultEl.getAttribute( 'data-holds' );
	// The YeffoCaddy: vial slots and cups, always with a tray, rounded up to a whole dollar.
	var holdsCaddy = !! vaultEl && 'caddy' === vaultEl.getAttribute( 'data-holds' );
	var holdsVials = !! vaultEl && ! holdsPens && ! holdsGear && ! holdsCaddy && 'station' !== vaultEl.getAttribute( 'data-holds' );
	// The pen station: plan() in yeffovault-station.js says what fits, once it has loaded. The server checks too.
	var holdsStation = !! vaultEl && 'station' === vaultEl.getAttribute( 'data-holds' );
	var stationPlan = null;
	if ( holdsStation && window.yeffoprintVault ) {
		import( window.yeffoprintVault.station ).then( function ( mod ) { stationPlan = mod.plan; } ).catch( function () {} );
	}
	var vaultNote = root.querySelector( '[data-yp-vault-note]' );
	// Slots and cups stand in columns: { columns: [ { wide, rows } ], gap between sizes, cups, room }, all in mm.
	// Pen case: [ pens - 1 ][ pad pockets ] = the most needles, -1 when that many pockets don't fit.
	var vaultLimits = vaultEl ? JSON.parse( vaultEl.getAttribute( 'data-limits' ) ) : [];

	function vaultCounts() {
		return vaultInputs.map( function ( input ) { return Math.max( 0, parseInt( input.value, 10 ) || 0 ); } );
	}

	/** What's picked on the storage box: name is 'vault_box' or 'vault_insert'. */
	function gearPick( name ) {
		return vaultEl.querySelector( 'input[name="' + name + '"]:checked' );
	}

	function insertPrice( input ) {
		return parseFloat( JSON.parse( input.getAttribute( 'data-prices' ) )[ gearPick( 'vault_box' ).value ] ) || 0;
	}

	/** Each insert's price and what it holds, for the picked size. */
	function renderInserts() {
		vaultEl.querySelectorAll( 'input[name="vault_insert"]' ).forEach( function ( input ) {
			var card = input.parentNode;
			card.querySelector( '[data-yp-insert-fits]' ).textContent = JSON.parse( input.getAttribute( 'data-fits' ) )[ gearPick( 'vault_box' ).value ];
			if ( input.value ) {
				card.querySelector( '[data-yp-insert-price]' ).textContent = '+' + money( insertPrice( input ) );
			}
		} );
	}

	/** "8 x 3 mL + 4 x 10 mL", "Medium box with compartments" or "2 pens + 18 needles + 1 alcohol pad pocket": how the cart and the order name the size. */
	function vaultSize() {
		if ( holdsGear ) {
			return gearPick( 'vault_box' ).getAttribute( 'data-name' ) + ' box' + gearPick( 'vault_insert' ).getAttribute( 'data-text' );
		}
		var n = vaultCounts();
		if ( holdsStation ) {
			return ! n[ 0 ] ? '' : 'Holds ' + [
				n[ 0 ] + ( 1 === n[ 0 ] ? ' pen' : ' pens' ),
				n[ 1 ] ? n[ 1 ] + ' x 3 mL' : '',
				n[ 2 ] ? n[ 2 ] + ' x 10 mL' : '',
				n[ 3 ] ? n[ 3 ] + ( 1 === n[ 3 ] ? ' needle' : ' needles' ) : '',
				n[ 4 ] ? n[ 4 ] + ( 1 === n[ 4 ] ? ' cartridge' : ' cartridges' ) : '',
				n[ 5 ] ? 'alcohol pads' : ''
			].filter( Boolean ).join( ' + ' );
		}
		if ( holdsPens ) {
			return ! n[ 0 ] ? '' : [
				n[ 0 ] + ( 1 === n[ 0 ] ? ' pen' : ' pens' ),
				n[ 1 ] ? n[ 1 ] + ( 1 === n[ 1 ] ? ' needle' : ' needles' ) : '',
				n[ 2 ] ? n[ 2 ] + ' alcohol pad ' + ( 1 === n[ 2 ] ? 'pocket' : 'pockets' ) : ''
			].filter( Boolean ).join( ' + ' );
		}
		var parts = [ '3 mL', '10 mL', '30 mL' ].map( function ( vial, i ) { return n[ i ] ? n[ i ] + ' x ' + vial : ''; } );
		if ( holdsCaddy ) {
			parts.push( n[ 3 ] ? n[ 3 ] + ( 1 === n[ 3 ] ? ' wide cup' : ' wide cups' ) : '', n[ 4 ] ? n[ 4 ] + ( 1 === n[ 4 ] ? ' narrow cup' : ' narrow cups' ) : '' );
			parts.push( parts.some( Boolean ) ? 'tray' : '' );
		}
		return parts.filter( Boolean ).join( ' + ' );
	}

	/** The pen case: pens come first, then pad pockets, and the needles take the room that's left. */
	function limitPens( n ) {
		n[ 0 ] = Math.max( 1, Math.min( n[ 0 ], vaultLimits.length ) );
		var most = vaultLimits[ n[ 0 ] - 1 ];
		n[ 2 ] = Math.min( n[ 2 ], most.length - 1 );
		while ( most[ n[ 2 ] ] < 0 ) {
			n[ 2 ]--;
		}
		n[ 1 ] = Math.min( n[ 1 ], most[ n[ 2 ] ] );
	}

	/** Whether these slots and cups print in one piece. fits() and caddy_fits() in class-print-vault.php. */
	function vialsFit( n ) {
		var cups = vaultLimits.cups, slots = 0, tower = 0;
		vaultLimits.columns.forEach( function ( column, i ) {
			if ( n[ i ] ) {
				var wide = Math.ceil( n[ i ] / column.rows ) * column.wide;
				if ( cups && i >= cups.from ) {
					tower += wide;
				} else {
					slots += wide + ( slots ? vaultLimits.gap : 0 );
				}
			}
		} );
		return slots + ( tower ? tower + cups.wall + ( slots ? cups.beside : 0 ) : 0 ) <= vaultLimits.room;
	}

	/** Lowers the count being changed until it fits beside the others. */
	function limitVials( n, changed ) {
		var at = Math.max( 0, vaultInputs.indexOf( changed ) );
		n[ at ] = Math.min( n[ at ], parseInt( vaultInputs[ at ].max, 10 ) );
		while ( n[ at ] > 0 && ! vialsFit( n ) ) {
			n[ at ]--;
		}
	}

	/** The pen station's counts by name, the way plan() takes them. */
	function stationPick( n ) {
		return { pens: n[ 0 ], v3: n[ 1 ], v10: n[ 2 ], needles: n[ 3 ], carts: n[ 4 ], pads: n[ 5 ] };
	}

	/** Too much for one station: the count being changed gives way, so nothing else they picked moves. */
	function limitStation( n, changed ) {
		vaultInputs.forEach( function ( input, i ) {
			n[ i ] = Math.max( parseInt( input.min, 10 ), Math.min( n[ i ], parseInt( input.max, 10 ) ) );
		} );
		var at = Math.max( 0, vaultInputs.indexOf( changed ) );
		while ( stationPlan && ! stationPlan( stationPick( n ) ) && n[ at ] > parseInt( vaultInputs[ at ].min, 10 ) ) {
			n[ at ]--;
		}
	}

	function limitVault( changed ) {
		var n = vaultCounts();
		var before = n.slice();
		if ( holdsStation ) {
			limitStation( n, changed );
		} else if ( holdsPens ) {
			limitPens( n );
		} else {
			limitVials( n, changed );
		}
		vaultInputs.forEach( function ( input, i ) {
			if ( String( n[ i ] ) !== input.value ) {
				input.value = n[ i ];
			}
		} );
		var note = '';
		if ( ! vaultSize() ) {
			note = holdsCaddy ? 'Add at least one slot or cup.' : 'Add at least one slot.';
		} else if ( ! before[ 0 ] && holdsPens ) {
			note = 'This case holds at least one pen.';
		} else if ( ! before[ 0 ] && holdsStation ) {
			note = 'A station holds at least one pen.';
		} else if ( n.join() !== before.join() && holdsStation ) {
			note = 'That’s as many as fit with the rest of your picks. Take something else out, or add a second station.';
		} else if ( n.join() !== before.join() ) {
			note = 'That’s as many as one ' + ( holdsCaddy ? 'caddy' : 'case' ) + ' holds, so we set it to ' + vaultSize() + '. Need more? Add a second one.';
		}
		vaultNote.textContent = note;
		vaultNote.classList.toggle( 'is-warning', !! note );
	}

	/* Stacking bins: size, price and color rules come from print-bins.js. */
	var bins = root.ypBins || root.ypScan || root.ypKit || null; // Each settles the size, the price and which colors count.

	/* A special design settles every color, the lid picture and the lid text (class-vault-designs.php). */
	var designsEl = root.querySelector( '[data-yp-vault-designs]' );
	var designs = designsEl ? JSON.parse( designsEl.getAttribute( 'data-designs' ) ) : [];

	/** The picked special design, or null for the customer's own colors. */
	function vaultDesign() {
		var input = designsEl ? designsEl.querySelector( 'input:checked' ) : null;
		return input && input.value ? designs.filter( function ( d ) { return d.id === input.value; } )[ 0 ] || null : null;
	}

	if ( designsEl ) {
		// A link straight to a design: ?design=d3
		var linked = /[?&]design=(d\d+)/.exec( window.location.search );
		var linkedInput = linked ? designsEl.querySelector( 'input[value="' + linked[ 1 ] + '"]' ) : null;
		if ( linkedInput ) {
			linkedInput.checked = true;
		}
	}
	root.ypVaultDesign = vaultDesign; // For print-vault.js.

	/** The photo for the lid (print-photo.js), or null when they didn't ask for one. */
	function vaultPhoto() {
		return root.ypVaultPhoto && ! vaultDesign() ? root.ypVaultPhoto() : null;
	}

	if ( vaultEl ) {
		/** What the case holds, the way the model takes it. For print-photo.js. */
		root.ypVaultCase = function () {
			if ( holdsGear ) {
				return { box: { box: gearPick( 'vault_box' ).value, set: gearPick( 'vault_insert' ).value } };
			}
			var n = vaultCounts();
			if ( holdsStation ) {
				return { station: stationPick( n ) };
			}
			return holdsPens ? { pens: { pens: n[ 0 ], needles: n[ 1 ], pads: n[ 2 ] } } : { n3: n[ 0 ], n10: n[ 1 ], n30: n[ 2 ] };
		};
		root.addEventListener( 'yp:vault-photo', function () { update(); } );
	}

	/** Rings only matter for slots the case has, the front text's color only with a front text. */
	function slotUnused( slotEl ) {
		var part = slotEl.getAttribute( 'data-yp-part' );
		if ( bins ) {
			return bins.unused( part, addonOn( frontAddon ) );
		}
		if ( vaultDesign() ) {
			return true;
		}
		if ( holdsGear && ( ( 'insert' === part && ! gearPick( 'vault_insert' ).value ) || ( 'ring3' === part && /^(bins)?$/.test( gearPick( 'vault_insert' ).value ) ) ) ) {
			return true;
		}
		if ( holdsStation ) {
			return /^(plate|ink)$/.test( part ) && ! addonOn( frontAddon );
		}
		return !! vaultEl && ( ( holdsVials && ( ( 'ring3' === part && ! vaultCounts()[ 0 ] ) || ( 'ring10' === part && ! vaultCounts()[ 1 ] ) || ( 'ring30' === part && ! vaultCounts()[ 2 ] ) ) ) || ( 'name' === part && ! addonOn( frontAddon ) ) );
	}

	/** Everything on the lid prints together, so it can use only as many colors as the printer loads. */
	function tooManyLidColors() {
		var max = vaultEl ? parseInt( vaultEl.getAttribute( 'data-max-colors' ), 10 ) || 3 : 0;
		if ( ! max || vaultDesign() ) {
			return '';
		}
		var ids = {};
		slots.forEach( function ( slotEl ) {
			if ( /^(lid|lettering)$/.test( slotEl.getAttribute( 'data-yp-part' ) ) && picked( slotEl ) ) {
				ids[ picked( slotEl ).value ] = true;
			}
		} );
		if ( lidText() && addonColor( textAddon ) ) {
			ids[ addonColor( textAddon ).value ] = true;
		}
		if ( addonOn( imageAddon ) && 'match' === imageMode() ) {
			logoColors.forEach( function ( c ) {
				if ( c.id ) {
					ids[ c.id ] = true;
				}
			} );
		} else if ( addonOn( imageAddon ) && addonColor( imageAddon ) ) {
			ids[ addonColor( imageAddon ).value ] = true;
		}
		return Object.keys( ids ).length > max ? 'The lid can use up to ' + max + ' colors. Use the same color for two of these: lid, lid lines, your text, your image.' : '';
	}

	/* PLA and PETG don't stick to each other, so everything printed into one
	   piece (the lid with its lines, text and logo) has to be one material.
	   The piece's first part decides; the others grey out what won't stick.
	   The same rule on the server: YeffoPrint_Print_Meta::material_error(). */

	var pieces = {}; // piece => its color pickers' boxes, the deciding one first
	root.querySelectorAll( '[data-yp-slot]' ).forEach( addToPiece );
	root.querySelectorAll( '[data-yp-addon-colors]' ).forEach( addToPiece );

	function addToPiece( box ) {
		var piece = box.getAttribute( 'data-yp-piece' );
		// Lid text on an item whose lid has no color choice has nothing to match.
		if ( pieces[ piece ] || box.hasAttribute( 'data-yp-slot' ) ) {
			( pieces[ piece ] = pieces[ piece ] || [] ).push( box );
		}
	}

	function materialOf( input ) {
		return input ? input.getAttribute( 'data-material' ) : '';
	}

	/** Its material in words: ASA bonds like ABS, but its tag says ASA. */
	function materialName( input ) {
		return 'ABS' === materialOf( input ) ? input.getAttribute( 'data-type' ).split( '-' )[ 0 ] : materialOf( input );
	}

	/** This piece's in-stock filaments in the deciding part's material. */
	function sameMaterial( lead ) {
		var material = materialOf( picked( lead ) );
		return Array.prototype.slice.call( lead.querySelectorAll( 'input[type="radio"]' ) ).filter( function ( input ) {
			return ! input.disabled && materialOf( input ) === material;
		} );
	}

	/** Under a part that isn't PLA: what that means for the rest of its piece. */
	function pieceNote( piece ) {
		var lead = piece[ 0 ];
		var note = lead.querySelector( '[data-yp-piece-note]' );
		var input = picked( lead );
		if ( ! note ) {
			note = document.createElement( 'p' );
			note.className = 'yp-print-slot__note';
			note.setAttribute( 'data-yp-piece-note', '' );
			note.setAttribute( 'role', 'status' );
			lead.appendChild( note );
		}
		var names = piece.slice( 1 ).filter( function ( box ) { return box.hasAttribute( 'data-yp-slot' ) ? ! slotUnused( box ) : ! vaultPhoto(); } ).map( function ( box ) {
			return box.hasAttribute( 'data-yp-slot' ) ? 'the ' + slotName( box ).toLowerCase().replace( / color$/, '' ) : textAddon && textAddon.contains( box ) ? 'your text' : 'your image';
		} );
		var material = input ? materialName( input ) : '';
		var show = !! names.length && !! material && 'PLA' !== material;
		note.hidden = ! show;
		if ( show ) {
			var list = names.length > 1 ? names.slice( 0, -1 ).join( ', ' ) + ' and ' + names[ names.length - 1 ] : names[ 0 ];
			note.textContent = input.getAttribute( 'data-name' ) + ' is ' + material + '. It prints in one piece with ' + list + ', and only ' + material + ' sticks to ' + material + '. ' +
				( sameMaterial( lead ).length > 1 ? 'Those can use any ' + material + ' color.' : 'It’s our only ' + material + ' color, so nothing would stand out on it.' );
		}
	}

	function syncMaterials() {
		Object.keys( pieces ).forEach( function ( piece ) {
			var lead = pieces[ piece ][ 0 ];
			var others = pieces[ piece ].slice( 1 );
			var material = materialOf( picked( lead ) );
			others.forEach( function ( box ) {
				var was = picked( box );
				box.querySelectorAll( '[data-yp-fil]' ).forEach( function ( card ) {
					var input = card.querySelector( 'input' );
					var small = card.querySelector( 'small' );
					var apart = !! material && materialOf( input ) !== material;
					if ( card.classList.contains( 'is-out' ) && ! card.hasAttribute( 'data-yp-apart' ) ) {
						return; // Out of stock whatever it's made of.
					}
					if ( apart !== card.hasAttribute( 'data-yp-apart' ) ) {
						if ( apart ) {
							card.setAttribute( 'data-yp-apart', small.textContent );
						} else {
							small.textContent = card.getAttribute( 'data-yp-apart' );
							card.removeAttribute( 'data-yp-apart' );
						}
						card.classList.toggle( 'is-out', apart );
						input.disabled = apart;
					}
					if ( apart ) {
						small.textContent = 'Won’t stick to ' + materialName( picked( lead ) );
					}
				} );
				// Their earlier pick comes back once it sticks again.
				var before = box.ypBefore;
				if ( before && ! before.disabled ) {
					before.checked = true;
					box.ypBefore = null;
				} else if ( was && was.disabled ) {
					box.ypBefore = before || was;
					was.checked = false;
					var same = box.hasAttribute( 'data-yp-slot' ) ? box.querySelector( 'input[type="radio"][value="' + picked( lead ).value + '"]' ) : null;
					if ( same ) {
						same.checked = true; // Lid text and images start unpicked instead: in the lid's color they wouldn't show.
					}
				}
			} );
		} );
	}

	/** Lid text or an image on a lid whose material comes in no other color. */
	function nothingShows() {
		var lead = ( pieces.lid || [] )[ 0 ];
		if ( ! lead || vaultDesign() || ! ( addonOn( textAddon ) || addonOn( imageAddon ) ) || ! picked( lead ) || sameMaterial( lead ).length > 1 ) {
			return '';
		}
		return picked( lead ).getAttribute( 'data-name' ) + ' is our only ' + materialName( picked( lead ) ) + ' color, so text or an image wouldn’t show on it. Pick another ' + slotName( lead ).toLowerCase() + ' color, or untick them.';
	}

	// Before every other listener on the form, so they all see picks that go together.
	form.addEventListener( 'change', function ( event ) {
		var box = event.target.closest( '[data-yp-piece]' );
		if ( box && 'radio' === event.target.type ) {
			box.ypBefore = null; // Their own new pick.
			syncMaterials();
		}
	}, true );

	/* A YeffoVault logo in its own colors: each one gets the closest filament,
	   and together with the rest of the lid they never need more spools than
	   the printer loads. The matching itself is in yeffoprint-core's
	   assets/vault/yeffovault-art.js, which the print file uses too. */

	var logoColors = []; // { hex, share, id: filament id or '' for left out, own: the customer picked it }
	var logoTools = null;
	var logoRead = 0;
	var logoBase = '';

	function filamentOptions() {
		return Array.prototype.slice.call( root.querySelectorAll( 'input[name="image_color"]' ) ).filter( function ( input ) { return ! input.disabled; } );
	}

	/** What the lid prints in before the logo: lid, lettering, text. */
	function lidBase() {
		var ids = [];
		slots.forEach( function ( slotEl ) {
			if ( /^(lid|lettering)$/.test( slotEl.getAttribute( 'data-yp-part' ) ) && picked( slotEl ) ) {
				ids.push( picked( slotEl ).value );
			}
		} );
		if ( lidText() && addonColor( textAddon ) ) {
			ids.push( addonColor( textAddon ).value );
		}
		return ids;
	}

	function matchLogo() {
		if ( ! logoTools || ! logoColors.length ) {
			return;
		}
		var fixed = {};
		var stocked = logoOptions();
		logoColors.forEach( function ( c, i ) {
			if ( c.own && c.id && ! stocked.some( function ( o ) { return o.id === c.id; } ) ) {
				c.own = false; // Doesn't stick to the lid they picked since.
			}
			if ( c.own ) {
				fixed[ i ] = c.id;
			}
		} );
		logoBase = lidBase().join();
		logoTools.matchFilaments( {
			colors: logoColors,
			options: logoOptions(),
			used: lidBase(),
			max: parseInt( vaultEl.getAttribute( 'data-max-colors' ), 10 ) || 3,
			fixed: fixed
		} ).forEach( function ( id, i ) { logoColors[ i ].id = id; } );
	}

	/** How many spools the lid would take if every logo color got its closest filament. */
	function distinctNeeded() {
		var ids = lidBase();
		logoTools.matchFilaments( { colors: logoColors, options: logoOptions(), used: [], max: 99 } ).forEach( function ( id ) { ids.push( id ); } );
		return ids.filter( function ( id, i ) { return ids.indexOf( id ) === i; } ).length;
	}

	function logoOptions() {
		return filamentOptions().map( function ( input ) {
			return { id: input.value, hex: input.getAttribute( 'data-hex' ), finish: input.getAttribute( 'data-finish' ) };
		} );
	}

	function renderLogoColors() {
		if ( ! matchBox || ! paletteEl ) {
			return;
		}
		var lid = lidBase()[ 0 ];
		var options = filamentOptions();
		var max = parseInt( vaultEl.getAttribute( 'data-max-colors' ), 10 ) || 3;
		paletteEl.className = 'yp-print-logo-colors';
		paletteEl.innerHTML = '';
		paletteEl.hidden = ! logoColors.length;
		logoColors.forEach( function ( color, i ) {
			var row = document.createElement( 'div' );
			var from = document.createElement( 'span' );
			var to = document.createElement( 'span' );
			var select = document.createElement( 'select' );
			row.className = 'yp-print-logo-colors__row';
			from.className = to.className = 'yp-print-image-mode__chip';
			from.style.backgroundColor = color.hex;
			from.title = 'In your logo';
			select.setAttribute( 'aria-label', 'Filament for logo color ' + ( i + 1 ) );
			select.add( new Option( 'Leave out (lid shows)', '' ) );
			options.forEach( function ( input ) { select.add( new Option( filamentLabel( input ), input.value ) ); } );
			select.value = color.id;
			var input = options.filter( function ( o ) { return o.value === color.id; } )[ 0 ];
			to.style.backgroundColor = input ? input.getAttribute( 'data-hex' ) : 'transparent';
			select.addEventListener( 'change', function ( event ) {
				event.stopPropagation();
				color.id = select.value;
				color.own = true;
				matchLogo();
				logoChanged();
			} );
			row.appendChild( from );
			row.appendChild( document.createTextNode( '→' ) );
			row.appendChild( to );
			row.appendChild( select );
			if ( color.id && color.id === lid ) {
				var note = document.createElement( 'small' );
				note.textContent = 'Same as your lid, so it won’t stand out.';
				row.appendChild( note );
			}
			paletteEl.appendChild( row );
		} );
		var hint = matchBox.querySelector( '[data-yp-logo-note]' );
		if ( hint ) {
			hint.textContent = logoColors.length
				? 'We found ' + logoColors.length + ( 1 === logoColors.length ? ' color' : ' colors' ) + ' in your logo and picked the closest filaments. The whole lid prints in up to ' + max + ' colors, counting the lid itself.' +
					( lid !== lidBase()[ 1 ] && distinctNeeded() > max ? ' To fit one more logo color, make the lid lines the same color as the lid.' : '' ) + ' Change any of them here.'
				: 'Choose a PNG, JPG or SVG above and we’ll pick the closest filament for each of its colors.';
		}
	}

	function logoChanged() {
		renderLogoColors();
		setStatus( tooManyLidColors(), true );
		update();
		root.dispatchEvent( new Event( 'yp:vault-match' ) );
	}

	function readLogo( file ) {
		var mine = ++logoRead;
		logoColors = [];
		renderLogoColors();
		if ( ! file || ! /^image\/(png|jpeg|svg\+xml)$/.test( file.type ) || ! matchBox || ! window.yeffoprintVault ) {
			return;
		}
		var url = URL.createObjectURL( file );
		import( window.yeffoprintVault.art ).then( function ( tools ) {
			logoTools = tools;
			return tools.loadImage( url, file.type );
		} ).then( function ( img ) {
			if ( mine !== logoRead ) {
				return;
			}
			logoColors = logoTools.palette( img ).map( function ( c ) { return { hex: c.hex, share: c.share, id: '' }; } );
			// A logo with more than one color is matched on its own, unless that costs extra.
			var match = form.querySelector( 'input[name="image_mode"][value="match"]' );
			if ( match && logoColors.length > 1 && ! ( parseFloat( match.getAttribute( 'data-price' ) ) > 0 ) ) {
				match.checked = true;
			}
			matchLogo();
			logoChanged();
		} ).catch( function () {} ).then( function () { URL.revokeObjectURL( url ); } );
	}

	if ( vaultEl ) {
		/** For print-vault.js: [ { from: logo color, key: filament id or '' } ], or null when the logo is one color. */
		root.ypVaultMatch = function () {
			var lid = lidBase()[ 0 ];
			return addonOn( imageAddon ) && 'match' === imageMode() && logoColors.length ? logoColors.map( function ( c ) {
				return { from: c.hex, key: c.id === lid ? '' : c.id };
			} ) : null;
		};
		vaultInputs.forEach( function ( input ) {
			input.addEventListener( 'change', function () { limitVault( input ); } );
			input.addEventListener( 'focus', function () { input.select(); } );
		} );
		vaultEl.addEventListener( 'click', function ( event ) {
			var step = event.target.closest( '[data-yp-vault-step]' );
			var quick = event.target.closest( '[data-yp-vault-quick]' );
			if ( step ) {
				var input = step.parentNode.querySelector( 'input' );
				input.value = Math.max( 0, ( parseInt( input.value, 10 ) || 0 ) + parseInt( step.getAttribute( 'data-yp-vault-step' ), 10 ) );
				input.dispatchEvent( new Event( 'change', { bubbles: true } ) );
			} else if ( quick ) {
				quick.getAttribute( 'data-yp-vault-quick' ).split( ',' ).forEach( function ( n, i ) { vaultInputs[ i ].value = n; } );
				vaultInputs[ 0 ].dispatchEvent( new Event( 'change', { bubbles: true } ) );
			}
		} );
	}

	function picked( slotEl ) {
		return slotEl.querySelector( 'input[type="radio"]:checked' );
	}

	function pickedSize() {
		if ( bins ) {
			return bins.size();
		}
		if ( vaultEl ) {
			return vaultSize();
		}
		var input = sizesEl ? sizesEl.querySelector( 'input[type="radio"]:checked' ) : null;
		return input ? input.value : '';
	}

	// Until a size is picked, the total shows the cheapest size (the
	// "From" price) rather than a base price no size actually sells at.
	function sizePrice() {
		if ( bins ) {
			return bins.price();
		}
		if ( holdsGear ) {
			return ( parseFloat( gearPick( 'vault_box' ).getAttribute( 'data-price' ) ) || 0 ) + insertPrice( gearPick( 'vault_insert' ) );
		}
		if ( vaultEl ) {
			var slots = vaultCounts().reduce( function ( sum, n, i ) { return sum + n * ( parseFloat( vaultInputs[ i ].getAttribute( 'data-each' ) ) || 0 ); }, basePrice );
			return Math.ceil( Math.round( slots * 100 ) / 100 ); // Whole dollars, as YeffoPrint_Print_Vault::price() does.
		}
		if ( ! sizesEl ) {
			return basePrice;
		}
		var input = sizesEl.querySelector( 'input[type="radio"]:checked' );
		return input ? parseFloat( input.getAttribute( 'data-price' ) ) || basePrice : fromPrice;
	}

	// The picked size's own photo, or the main photo for a size without
	// one. Dots belong to the main photo, so they hide on a size photo.
	function showSizePhoto() {
		if ( ! photoImg || ! sizesEl ) {
			return;
		}
		var input = sizesEl.querySelector( 'input[type="radio"]:checked' );
		var sizeImage = input ? input.getAttribute( 'data-image' ) : '';
		var src = sizeImage || mainImage;

		if ( src && photoImg.getAttribute( 'src' ) !== src ) {
			photoImg.setAttribute( 'src', src );
		}
		photoImg.hidden = ! src;
		if ( photoEmpty ) {
			photoEmpty.hidden = !! src;
		}
		photoEl.classList.toggle( 'is-size-photo', !! sizeImage && sizeImage !== mainImage );
	}

	// Build plate finish: a radio group, or one hidden input when the
	// item offers a single plate (nothing to choose, still priced/sent).
	function pickedPlate() {
		return form.querySelector( 'input[name="plate"]:checked, input[type="hidden"][name="plate"]' );
	}

	function platePrice() {
		var input = pickedPlate();
		return input ? parseFloat( input.getAttribute( 'data-price' ) ) || 0 : 0;
	}

	function addonOn( addonEl ) {
		var toggle = addonEl ? addonEl.querySelector( '[data-yp-addon-toggle]' ) : null;
		return !! toggle && toggle.checked && ( ! bins || bins.canName() ) && ( addonEl === frontAddon || ! ( vaultDesign() || vaultPhoto() ) );
	}

	function addonPrice( addonEl ) {
		return addonOn( addonEl ) ? parseFloat( addonEl.querySelector( '[data-yp-addon-toggle]' ).getAttribute( 'data-price' ) ) || 0 : 0;
	}

	function addonColor( addonEl ) {
		var input = addonEl ? addonEl.querySelector( '[data-yp-addon-colors] input:checked' ) : null;
		return input;
	}

	// 'single' (one filament) or 'match' (match the logo's colors).
	function imageMode() {
		var input = form.querySelector( 'input[name="image_mode"]:checked' );
		return input ? input.value : 'single';
	}

	function imageModePrice() {
		var input = form.querySelector( 'input[name="image_mode"]:checked' );
		return addonOn( imageAddon ) && input && 'match' === input.value ? parseFloat( input.getAttribute( 'data-price' ) ) || 0 : 0;
	}

	function imageStyle() {
		return {
			scale: scaleInput ? parseInt( scaleInput.value, 10 ) : 100,
			rotate: rotateInput ? parseInt( rotateInput.value, 10 ) : 0,
			mode: imageMode(),
			palette: 'match' !== imageMode() ? [] : vaultEl ? logoColors.map( function ( c ) { return c.hex; } ) : imagePalette,
			matches: vaultEl && 'match' === imageMode() ? logoColors.map( function ( c ) { return { from: c.hex, filament_id: parseInt( c.id, 10 ) || 0 }; } ) : []
		};
	}

	// The logo's main colors (up to 6), so the customer sees what we'll
	// match and the order lists them. A picture without transparency
	// loses its white background first.
	function readPalette( file ) {
		if ( vaultEl ) {
			readLogo( file );
			return;
		}
		imagePalette = [];
		if ( ! file || ! /^image\/(png|jpeg|svg\+xml)$/.test( file.type ) ) {
			renderPalette();
			return;
		}
		var url = URL.createObjectURL( file );
		var img = new Image();
		img.onload = function () {
			var size = 64;
			var c = document.createElement( 'canvas' );
			c.width = c.height = size;
			var g = c.getContext( '2d' );
			var sc = Math.min( size / ( img.naturalWidth || size ), size / ( img.naturalHeight || size ) );
			g.drawImage( img, 0, 0, ( img.naturalWidth || size ) * sc, ( img.naturalHeight || size ) * sc );
			var px = g.getImageData( 0, 0, size, size ).data;
			var clear = 0, i;
			for ( i = 3; i < px.length; i += 4 ) {
				if ( px[ i ] < 200 ) {
					clear++;
				}
			}
			var hasAlpha = clear > size * size * 0.05;
			var buckets = {}, total = 0;
			for ( i = 0; i < px.length; i += 4 ) {
				if ( px[ i + 3 ] < 128 ) {
					continue;
				}
				var r = px[ i ], gg = px[ i + 1 ], b = px[ i + 2 ];
				if ( ! hasAlpha && r > 235 && gg > 235 && b > 235 ) {
					continue; // white background
				}
				var key = ( r >> 5 ) + ',' + ( gg >> 5 ) + ',' + ( b >> 5 );
				var bk = buckets[ key ] || ( buckets[ key ] = { n: 0, r: 0, g: 0, b: 0 } );
				bk.n++; bk.r += r; bk.g += gg; bk.b += b; total++;
			}
			var list = Object.keys( buckets ).map( function ( k ) { return buckets[ k ]; } ).sort( function ( a, b2 ) { return b2.n - a.n; } );
			var picked = [];
			list.forEach( function ( bk ) {
				if ( picked.length >= 6 || bk.n < total * 0.03 ) {
					return;
				}
				var col = [ bk.r / bk.n, bk.g / bk.n, bk.b / bk.n ];
				var near = picked.some( function ( p ) {
					return Math.abs( p[ 0 ] - col[ 0 ] ) + Math.abs( p[ 1 ] - col[ 1 ] ) + Math.abs( p[ 2 ] - col[ 2 ] ) < 60;
				} );
				if ( ! near ) {
					picked.push( col );
				}
			} );
			imagePalette = picked.map( function ( col ) {
				return '#' + col.map( function ( v ) { return ( '0' + Math.round( v ).toString( 16 ) ).slice( -2 ); } ).join( '' );
			} );
			URL.revokeObjectURL( url );
			renderPalette();
		};
		img.src = url;
	}

	function renderPalette() {
		if ( ! paletteEl ) {
			return;
		}
		paletteEl.innerHTML = '';
		imagePalette.forEach( function ( hex ) {
			var chip = document.createElement( 'span' );
			chip.className = 'yp-print-image-mode__chip';
			chip.style.backgroundColor = hex;
			chip.title = hex;
			paletteEl.appendChild( chip );
		} );
		paletteEl.hidden = ! imagePalette.length;
	}

	function lidText() {
		return textInput && addonOn( textAddon ) ? textInput.value.trim() : '';
	}

	function frontText() {
		return frontInput && addonOn( frontAddon ) ? frontInput.value.trim() : '';
	}

	function filamentLabel( input ) {
		var brand = input.getAttribute( 'data-brand' );
		return input.getAttribute( 'data-name' ) + ( brand ? ' (' + brand + ')' : '' );
	}

	function slotName( slotEl ) {
		var strong = slotEl.querySelector( '.yp-print-slot__label strong' );
		return strong ? strong.textContent : '';
	}

	function quantity() {
		var q = parseInt( qtyInput.value, 10 );
		return isNaN( q ) ? 1 : Math.max( 1, Math.min( 100, q ) );
	}

	function update() {
		var unit = sizePrice() + platePrice() + addonPrice( textAddon ) + addonPrice( frontAddon ) + addonPrice( imageAddon ) + imageModePrice();
		var matching = 'match' === imageMode();
		if ( matchBox ) {
			matchBox.hidden = ! matching;
		}
		if ( singleBox ) {
			singleBox.hidden = matching;
		}
		if ( scaleOut && scaleInput ) {
			scaleOut.textContent = scaleInput.value + '%';
		}
		if ( rotateOut && rotateInput ) {
			rotateOut.textContent = rotateInput.value + '°';
		}
		var parts = bins ? [ bins.size() ] : vaultEl ? [ vaultSize() || ( holdsCaddy ? 'Nothing picked yet' : 'No slots yet' ) ] : sizesEl ? [ 'Size ' + ( pickedSize() || '(not picked)' ) ] : [];

		if ( holdsGear ) {
			renderInserts();
		}
		var design = vaultDesign();
		if ( designsEl ) {
			root.querySelectorAll( '[data-yp-vault-own], [data-yp-addon="photo"]' ).forEach( function ( el ) { el.hidden = !! design; } );
		}
		var photo = vaultPhoto();
		if ( vaultEl ) {
			// A design or a photo takes the whole lid.
			root.querySelectorAll( '[data-yp-addon="text"], [data-yp-addon="image"]' ).forEach( function ( el ) { el.hidden = !! ( design || photo ); } );
		}
		if ( photo ) {
			unit += photo.price;
			parts.push( photo.small ? 'Photo lid (this size is too small)' : photo.id ? 'Your photo on the lid' : 'Photo lid (no photo yet)' );
		}
		if ( design ) {
			unit += design.price;
			parts.push( design.name + ' design' );
		}

		pickers.forEach( renderChosen );
		// The longest wait of everything picked, never the sum.
		var wait = design ? design.wait || 0 : 0;
		Object.keys( pieces ).forEach( function ( piece ) { pieceNote( pieces[ piece ] ); } );

		var number = 0;
		slots.forEach( function ( slotEl ) {
			var index = slotEl.getAttribute( 'data-yp-slot' );
			slotEl.hidden = slotUnused( slotEl );
			if ( slotEl.hidden ) {
				return;
			}
			if ( bins ) {
				slotEl.querySelector( '.yp-print-slot__num' ).textContent = ++number; // No gaps where a color isn't used.
			}
			var input = picked( slotEl );
			var dotColor = root.querySelector( '[data-yp-dot="' + index + '"] .yp-print__dot-color' );
			var extra = input ? parseFloat( input.getAttribute( 'data-extra' ) ) || 0 : 0;

			unit += extra;
			wait = Math.max( wait, waitOf( input ) );
			parts.push( slotName( slotEl ) + ' ' + ( input ? filamentLabel( input ) : '(not picked)' ) );

			if ( dotColor ) {
				var image = input ? input.getAttribute( 'data-image' ) : '';
				var tileImg = input && image ? input.parentNode.querySelector( '.yp-fil__tile img' ) : null;
				dotColor.style.backgroundColor = input ? input.getAttribute( 'data-hex' ) : 'transparent';
				dotColor.style.backgroundImage = image ? 'url("' + image.replace( /"/g, '%22' ) + '")' : '';
				dotColor.style.backgroundSize = tileImg ? ( parseFloat( tileImg.style.transform.replace( /[^0-9.]/g, '' ) ) || 1 ) * 100 + '%' : '';
				dotColor.style.backgroundPosition = tileImg ? tileImg.style.objectPosition : '';
				dotColor.classList.toggle( 'is-silk', !! input && ! image && 'silk' === input.getAttribute( 'data-finish' ) );
			}
		} );
		if ( pickedPlate() && form.querySelector( '[data-yp-plates]' ) ) {
			parts.push( pickedPlate().getAttribute( 'data-name' ) + ' finish' );
		}
		if ( lidText() ) {
			parts.push( 'Text “' + lidText() + '” in ' + ( addonColor( textAddon ) ? filamentLabel( addonColor( textAddon ) ) : '(filament not picked)' ) );
		}
		if ( lidText() ) {
			wait = Math.max( wait, waitOf( addonColor( textAddon ) ) );
		}
		if ( frontText() ) {
			parts.push( ( bins ? 'Name' : 'Front text' ) + ' “' + frontText() + '”' );
		}
		if ( frontCount ) {
			frontCount.textContent = frontInput.value.length;
		}
		if ( addonOn( imageAddon ) ) {
			( matching ? logoColors.map( function ( c ) { return c.id ? root.querySelector( '[data-yp-fil-picker] input[value="' + c.id + '"]' ) : null; } ) : [ addonColor( imageAddon ) ] ).forEach( function ( input ) {
				wait = Math.max( wait, waitOf( input ) );
			} );
			parts.push( ( imageId ? 'Your image' : 'Image (not uploaded yet)' ) + ( matching ? ' in your logo’s colors' : ' in ' + ( addonColor( imageAddon ) ? filamentLabel( addonColor( imageAddon ) ) : '(filament not picked)' ) ) );
		}
		if ( textCount && textInput ) {
			textCount.textContent = textInput.value.length;
		}

		totalEl.textContent = money( unit * quantity() );

		if ( summaryEl ) {
			summaryEl.innerHTML = '';
			var strong = document.createElement( 'strong' );
			strong.textContent = 'Your print: ';
			summaryEl.appendChild( strong );
			summaryEl.appendChild( document.createTextNode( parts.join( ' · ' ) ) );
			if ( wait ) {
				var waitEl = document.createElement( 'span' );
				waitEl.className = 'yp-print__wait';
				waitEl.textContent = waitText( wait ) + ', because a color you picked is running low.';
				summaryEl.appendChild( waitEl );
			}
		}
	}

	function openPicker( containerEl ) {
		var pickerEl = containerEl.querySelector( '[data-yp-fil-picker]' );
		if ( pickerEl ) {
			pickerEl.open = true;
		}
		containerEl.scrollIntoView( { block: 'center', behavior: 'smooth' } );
	}

	function setStatus( message, isError ) {
		statusEl.textContent = message || '';
		statusEl.classList.toggle( 'is-error', !! isError );
	}

	// Hovering a part's picker lights up its dot on the photo.
	slots.forEach( function ( slotEl ) {
		var dot = root.querySelector( '[data-yp-dot="' + slotEl.getAttribute( 'data-yp-slot' ) + '"]' );
		if ( ! dot ) {
			return;
		}
		[ 'mouseenter', 'focusin' ].forEach( function ( type ) {
			slotEl.addEventListener( type, function () { dot.classList.add( 'is-active' ); } );
		} );
		[ 'mouseleave', 'focusout' ].forEach( function ( type ) {
			slotEl.addEventListener( type, function () { dot.classList.remove( 'is-active' ); } );
		} );
	} );

	root.querySelectorAll( '[data-yp-qty]' ).forEach( function ( button ) {
		button.addEventListener( 'click', function () {
			qtyInput.value = Math.max( 1, Math.min( 100, quantity() + parseInt( button.getAttribute( 'data-yp-qty' ), 10 ) ) );
			update();
		} );
	} );

	form.addEventListener( 'change', function () {
		if ( logoColors.length && lidBase().join() !== logoBase ) {
			matchLogo(); // The lid's own colors changed, so there may be room for more or fewer.
			renderLogoColors();
		}
		// A fresh pick clears an old "Pick a size." message.
		setStatus( nothingShows() || tooManyLidColors(), true );
		showSizePhoto();
		if ( sizesEl && pickedSize() ) {
			sizesEl.classList.remove( 'is-missing' );
			sizeErrorEl.hidden = true;
		}
		update();
	} );
	qtyInput.addEventListener( 'input', update );
	form.addEventListener( 'input', function ( event ) {
		if ( event.target.hasAttribute( 'data-yp-kit-field' ) ) {
			update(); // A name clicker's price and colors go by the letters typed.
		}
	} );
	if ( textInput ) {
		textInput.addEventListener( 'input', update );
	}
	if ( frontInput ) {
		frontInput.addEventListener( 'input', update );
	}

	// Ticking an add-on opens its box; unticking hides it and drops it
	// from the price (the typed text / uploaded image stay, in case the
	// customer ticks it again).
	[ textAddon, frontAddon, imageAddon ].forEach( function ( addonEl ) {
		if ( ! addonEl ) {
			return;
		}
		var toggle = addonEl.querySelector( '[data-yp-addon-toggle]' );
		var body = addonEl.querySelector( '[data-yp-addon-body]' );
		toggle.addEventListener( 'change', function () {
			body.hidden = ! toggle.checked;
			addonEl.classList.toggle( 'is-on', toggle.checked );
			if ( toggle.checked && addonEl === textAddon && textInput ) {
				textInput.focus();
			} else if ( toggle.checked && addonEl === frontAddon ) {
				frontInput.focus();
			}
		} );
	} );

	// The image uploads as soon as it's chosen, so Add to Cart only has
	// to send its ID.
	if ( imageFile ) {
		imageFile.addEventListener( 'change', function () {
			var file = imageFile.files && imageFile.files[ 0 ];
			imageId = 0;
			readPalette( file );
			if ( ! file ) {
				imageLabel.textContent = 'Choose a logo or image';
				update();
				return;
			}

			var data = new FormData();
			data.append( 'files[]', file );
			imageLabel.textContent = 'Uploading ' + file.name + '…';
			imageAddon.classList.remove( 'is-error' );

			imageUploading = fetch( yeffoprintPrint.restUrl + 'custom-orders/uploads', {
				method: 'POST',
				headers: { 'X-WP-Nonce': yeffoprintPrint.nonce },
				body: data
			} )
				.then( function ( response ) {
					return response.json().then( function ( json ) {
						return { ok: response.ok, data: json };
					} );
				} )
				.then( function ( result ) {
					var uploaded = result.ok && result.data && result.data.files && result.data.files[ 0 ];
					if ( uploaded && uploaded.success ) {
						imageId = uploaded.id;
						imageLabel.textContent = '✓ ' + file.name;
					} else {
						imageLabel.textContent = ( uploaded && uploaded.message ) || ( result.data && result.data.message ) || 'That file didn’t upload. Try another.';
						imageAddon.classList.add( 'is-error' );
					}
				} )
				.catch( function () {
					imageLabel.textContent = 'Couldn’t upload. Please try again.';
					imageAddon.classList.add( 'is-error' );
				} )
				.then( function () {
					imageUploading = null;
					update();
				} );
		} );
	}

	[ scaleInput, rotateInput ].forEach( function ( input ) {
		if ( input ) {
			input.addEventListener( 'input', update );
		}
	} );
	if ( placeReset ) {
		placeReset.addEventListener( 'click', function () {
			scaleInput.value = 100;
			rotateInput.value = 0;
			// Tell the 3D preview too.
			scaleInput.dispatchEvent( new Event( 'input', { bubbles: true } ) );
			rotateInput.dispatchEvent( new Event( 'input', { bubbles: true } ) );
		} );
	}

	form.addEventListener( 'submit', function ( event ) {
		event.preventDefault();

		var colors = {};
		var missing = '';

		// The message sits right at the size picker, not only under the
		// button: on a phone the scroll up to the sizes would otherwise
		// hide it, and Add to Cart looks like it did nothing.
		if ( sizesEl && ! pickedSize() ) {
			setStatus( 'Pick a size.', true );
			sizesEl.classList.add( 'is-missing' );
			sizeErrorEl.hidden = false;
			sizesEl.scrollIntoView( { block: 'center', behavior: 'smooth' } );
			return;
		}

		if ( vaultEl && ! vaultSize() ) {
			setStatus( holdsStation ? 'Pick how many pens your station should hold.' : holdsPens ? 'Pick how many pens your case should hold.' : holdsCaddy ? 'Pick at least one vial slot or cup.' : 'Pick how many vial slots you need.', true );
			vaultEl.scrollIntoView( { block: 'center', behavior: 'smooth' } );
			return;
		}

		slots.forEach( function ( slotEl ) {
			if ( slotUnused( slotEl ) ) {
				return;
			}
			var input = picked( slotEl );
			if ( input ) {
				colors[ slotEl.getAttribute( 'data-yp-slot' ) ] = parseInt( input.value, 10 );
			} else if ( ! missing ) {
				missing = { name: slotName( slotEl ), el: slotEl };
			}
		} );

		if ( missing ) {
			setStatus( 'Pick a filament for ' + missing.name + '.', true );
			openPicker( missing.el );
			return;
		}

		if ( addonOn( textAddon ) && ! lidText() ) {
			setStatus( 'Type your text, or untick "Add text".', true );
			textInput.focus();
			return;
		}

		if ( addonOn( frontAddon ) && ! frontText() ) {
			setStatus( bins ? 'Type the name, or untick “Add a name to the sides”.' : 'Type your front text, or untick "Add text to the front".', true );
			frontInput.focus();
			return;
		}

		if ( nothingShows() ) {
			setStatus( nothingShows(), true );
			return;
		}

		if ( lidText() && ! addonColor( textAddon ) ) {
			setStatus( 'Pick a filament for your text.', true );
			openPicker( textAddon.querySelector( '[data-yp-addon-colors]' ) );
			return;
		}

		if ( addonOn( imageAddon ) && 'match' !== imageMode() && ! addonColor( imageAddon ) ) {
			setStatus( 'Pick a filament for your image.', true );
			openPicker( imageAddon.querySelector( '[data-yp-addon-colors]' ) );
			return;
		}

		if ( addonOn( imageAddon ) && imageUploading ) {
			setStatus( 'Your image is still uploading. One moment…', false );
			return;
		}

		if ( addonOn( imageAddon ) && ! imageId ) {
			setStatus( 'Choose your image, or untick "Add an image".', true );
			return;
		}

		if ( vaultEl && addonOn( imageAddon ) && 'match' === imageMode() && ! logoColors.some( function ( c ) { return c.id; } ) ) {
			setStatus( logoColors.length ? 'Every color of your logo is left out. Pick a filament for at least one.' : 'We can’t read colors from that file. Upload a PNG, JPG or SVG, or pick one filament color for it.', true );
			return;
		}

		if ( tooManyLidColors() ) {
			setStatus( tooManyLidColors(), true );
			return;
		}

		var photo = vaultPhoto();
		var photoProblem = ! photo ? '' : photo.small ? 'This case is too small for a photo lid. Add more slots, or untick the photo.' :
			photo.uploading ? 'Your photo is still uploading. One moment…' : ! photo.id ? 'Choose your photo, or untick “Put your photo on the lid”.' : '';
		if ( photoProblem ) {
			setStatus( photoProblem, ! photo.uploading );
			return;
		}

		var own = root.ypScan || root.ypKit;
		var stand = own ? own.problem() : '';
		if ( stand ) {
			setStatus( stand, true );
			return;
		}

		addButton.disabled = true;
		setStatus( 'Adding to your cart…', false );

		fetch( yeffoprintPrint.restUrl + 'prints/cart', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json', 'X-WP-Nonce': yeffoprintPrint.nonce },
			body: JSON.stringify( {
				print_id: parseInt( root.getAttribute( 'data-yp-print-id' ), 10 ),
				size: pickedSize(),
				plate: pickedPlate() ? pickedPlate().value : '',
				colors: colors,
				design: vaultDesign() ? vaultDesign().id : '',
				text: lidText(),
				front_text: frontText(),
				scan: root.ypScan ? root.ypScan.fields() : null,
				kit: root.ypKit ? root.ypKit.fields() : null,
				text_color: lidText() && addonColor( textAddon ) ? parseInt( addonColor( textAddon ).value, 10 ) : 0,
				image_id: addonOn( imageAddon ) ? imageId : 0,
				image_color: addonOn( imageAddon ) && 'match' !== imageMode() && addonColor( imageAddon ) ? parseInt( addonColor( imageAddon ).value, 10 ) : 0,
				image_style: addonOn( imageAddon ) ? imageStyle() : null,
				photo: photo ? Object.assign( { image_id: photo.id, url: photo.url }, photo.view ) : null,
				quantity: quantity()
			} )
		} )
			.then( function ( response ) {
				return response.json().then( function ( data ) {
					return { ok: response.ok, data: data };
				} );
			} )
			.then( function ( result ) {
				addButton.disabled = false;

				if ( ! result.ok ) {
					setStatus( ( result.data && result.data.message ) || 'Couldn’t add this to your cart.', true );
					return;
				}

				setStatus( 'Added to your cart.', false );
				document.dispatchEvent( new CustomEvent( 'yp:cart-updated', {
					detail: {
						count: result.data.cart_count,
						drawerHtml: result.data.drawer_html
					}
				} ) );
			} )
			.catch( function () {
				addButton.disabled = false;
				setStatus( 'Couldn’t reach the server. Please try again.', true );
			} );
	} );

	syncMaterials();
	update();
} )();
