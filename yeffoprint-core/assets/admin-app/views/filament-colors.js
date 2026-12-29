/**
 * A filament color's details: brand, type, color name, photo, swatch, extra
 * charge. Print floor › Filament (next/filament.js) puts these fields in its
 * Add a spool form (YP.filamentFields) and opens them on their own for a color
 * already there (YP.editFilament). Writes go to WP core's own
 * `/wp/v2/yp_filament` route.
 *
 * Each filament can carry a photo (usually the brand's own product shot:
 * "Find photo" looks in the brand's store, or paste a link) and a focus point
 * + zoom, so the product page's small picker tile shows the filament itself
 * rather than a whole spool with its label.
 */

( function () {
	'use strict';

	var YP = window.YPAdminApp;
	if ( ! YP ) {
		return;
	}

	var META = {
		hex: '_yp_filament_hex',
		finish: '_yp_filament_finish',
		extra: '_yp_filament_extra_charge',
		inStock: '_yp_filament_in_stock',
		brand: '_yp_filament_brand',
		line: '_yp_filament_line',
		image: '_yp_filament_image',
		focus: '_yp_filament_focus'
	};

	/** Same keys and labels as YeffoPrint_Print_Meta::FINISHES. */
	var GROUPS = [
		[ 'solid', 'Solid' ],
		[ 'matte', 'Matte' ],
		[ 'silk', 'Silk' ],
		[ 'specialty', 'Specialty' ]
	];

	function focusOf( focus ) {
		focus = focus || {};
		return {
			x: isFinite( parseFloat( focus.x ) ) ? parseFloat( focus.x ) : 50,
			y: isFinite( parseFloat( focus.y ) ) ? parseFloat( focus.y ) : 50,
			zoom: Math.max( 100, Math.min( 800, parseFloat( focus.zoom ) || 100 ) )
		};
	}

	function endpoint( path ) {
		return yeffoprintAdminApp.wpApiUrl + 'yp_filament' + ( path || '' );
	}

	/**
	 * Shared with views/prints.js so a filament looks the same in both
	 * screens: its photo zoomed into the focus point (same math as the
	 * product page's tile), or the hex dot when it has no photo.
	 */
	YP.filamentSwatch = function ( hex, finish, size, imageUrl, focus ) {
		var sizeStyle = size ? 'width:' + size + 'px;height:' + size + 'px;' : '';
		if ( imageUrl ) {
			return '<span class="yp-filament-tile" style="' + sizeStyle + 'background-color:' + YP.escapeAttr( hex || '#888888' ) + '">' + YP.filamentPhoto( imageUrl, focus ) + '</span>';
		}
		return '<span class="yp-filament-dot' + ( 'silk' === finish ? ' is-silk' : '' ) + '" style="' + sizeStyle + 'background-color:' + YP.escapeAttr( hex || '#888888' ) + '"></span>';
	};

	YP.filamentPhoto = function ( imageUrl, focus ) {
		var f = focusOf( focus );
		var origin = f.x + '% ' + f.y + '%';
		return '<img src="' + YP.escapeAttr( imageUrl ) + '" alt="" style="object-position:' + origin + ';transform-origin:' + origin + ';transform:scale(' + ( f.zoom / 100 ) + ')" />';
	};

	function post( id, body ) {
		return YP.request( endpoint( id ? '/' + id : '' ), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify( body ) } );
	}

	/** Opens a color's details, then calls saved( filament ) with what the server stored. */
	YP.editFilament = function ( id, saved ) {
		return YP.request( endpoint( '/' + id + '?context=edit' ) ).then( function ( color ) {
			openForm( color, saved );
		} );
	};

	/** The Add a spool form's part: .html(), then .bind( form ) once drawn, which answers with { save( id ) }. */
	YP.filamentFields = {
		html: function () { return fieldsHtml( null ); },
		bind: function ( form ) { return bindFields( form, null ); }
	};

	function fieldsHtml( color ) {
		var isEdit = !! color;
		var meta = ( color && color.meta ) || {};
		var hex = meta[ META.hex ] || '#1d1d1f';
		var finish = meta[ META.finish ] || 'solid';
		return '<div data-yp-form-error></div>' +
			'<div class="yp-form__row">' +
				'<div class="yp-field"><label for="yp-fc-brand">Brand</label><input type="text" id="yp-fc-brand" name="brand" list="yp-fc-brands" placeholder="Bambu Lab" value="' + YP.escapeAttr( meta[ META.brand ] || '' ) + '" /></div>' +
				'<div class="yp-field"><label for="yp-fc-line">Type</label><input type="text" id="yp-fc-line" name="line" list="yp-fc-lines" placeholder="PLA Basic" value="' + YP.escapeAttr( meta[ META.line ] || '' ) + '" /></div>' +
			'</div>' +
			'<p class="yp-field__hint">Say the material in the type, like PETG Basic. Anything else counts as PLA, and the site never lets a customer mix PLA and PETG in one printed piece.</p>' +
			'<div class="yp-field"><label for="yp-fc-name">Color name</label><input type="text" id="yp-fc-name" name="name" required placeholder="Rose Gold" value="' + ( isEdit ? YP.escapeAttr( color.title.raw ) : '' ) + '" /></div>' +
			'<div class="yp-field yp-filament-photo">' +
				'<p class="yp-filament-photo__find"><button type="button" class="wp-block-button__link is-style-outline" data-yp-photo-find>Find photo</button> <span class="yp-field__hint">Looks in the brand\'s own store for this type and color.</span></p>' +
				'<div data-yp-photo-found aria-live="polite"></div>' +
				'<div class="yp-filament-photo__row">' +
					'<div class="yp-filament-photo__full" data-yp-photo-full title="Click the spot that shows the filament best"></div>' +
					'<div class="yp-filament-photo__side">' +
						'<div class="yp-filament-photo__preview-label">Customers see</div>' +
						'<div class="yp-filament-photo__preview" data-yp-photo-preview></div>' +
						'<label class="yp-filament-photo__zoom">Zoom <input type="range" min="100" max="800" step="10" data-yp-zoom value="' + focusOf( meta[ META.focus ] ).zoom + '" /></label>' +
					'</div>' +
				'</div>' +
				'<p class="yp-field__hint" data-yp-photo-hint></p>' +
				'<div class="yp-filament-photo__link">' +
					'<input type="url" placeholder="Paste image link" data-yp-photo-url aria-label="Image link" />' +
					'<button type="button" class="wp-block-button__link is-style-outline" data-yp-photo-import>Get image</button>' +
				'</div>' +
				'<p class="yp-field__hint">Or paste a link: on any product page, right-click the photo and pick "Copy image address". Or <button type="button" class="yp-link-button" data-yp-photo-pick>upload one</button><span data-yp-photo-remove-wrap> &middot; <button type="button" class="yp-link-button" data-yp-photo-remove>remove photo</button></span>.</p>' +
			'</div>' +
			'<details class="yp-filament-more"' + ( isEdit ? ' open' : '' ) + '><summary>Swatch, group and extra charge</summary>' +
				'<div class="yp-form__row">' +
					'<div class="yp-field"><label for="yp-fc-finish">Group</label><select id="yp-fc-finish" name="finish">' +
						GROUPS.map( function ( g ) {
							return '<option value="' + g[ 0 ] + '"' + ( g[ 0 ] === finish ? ' selected' : '' ) + '>' + g[ 1 ] + '</option>';
						} ).join( '' ) +
					'</select><p class="yp-field__hint">Where it sits in the customer\'s picker. Specialty is for galaxy, carbon fiber, rainbow and the like.</p></div>' +
					'<div class="yp-field"><label for="yp-fc-hex">Swatch color</label>' +
						'<div class="yp-filament-hex"><input type="color" id="yp-fc-hex" name="hex" value="' + YP.escapeAttr( hex ) + '" /><input type="text" name="hex_text" value="' + YP.escapeAttr( hex ) + '" maxlength="7" aria-label="Hex code" /></div>' +
						'<p class="yp-field__hint">Read from the photo when you pick one. The live 3D preview uses it.</p>' +
					'</div>' +
				'</div>' +
				'<div class="yp-field"><label for="yp-fc-extra">Extra charge ($ per item)</label><input type="number" step="0.01" min="0" id="yp-fc-extra" name="extra" value="' + ( parseFloat( meta[ META.extra ] ) || 0 ) + '" />' +
					'<p class="yp-field__hint">Added to the item price each time a customer picks this filament for a part. Leave 0 for no charge.</p></div>' +
			'</details>';
	}

	function openForm( color, saved ) {
		var drawer = document.createElement( 'div' );
		drawer.className = 'yp-drawer yp-drawer--center';
		drawer.setAttribute( 'aria-hidden', 'true' );
		drawer.innerHTML =
			'<div class="yp-drawer__backdrop"></div>' +
			'<div class="yp-drawer__panel" role="dialog" aria-modal="true" aria-label="Edit color">' +
				'<div class="yp-drawer__header"><span>Edit color</span>' +
					'<button type="button" class="yp-icon-button" data-yp-drawer-close aria-label="Close">&times;</button>' +
				'</div>' +
				'<div class="yp-drawer__body">' +
					'<form class="yp-form" data-yp-form>' + fieldsHtml( color ) +
						'<div class="yp-field--checkbox yp-field"><input type="checkbox" id="yp-fc-active" name="active"' + ( 'publish' === color.status && false !== color.meta[ META.inStock ] ? ' checked' : '' ) + ' /><label for="yp-fc-active">Sell this color in the shop</label></div>' +
						'<p class="yp-field__hint">Turn this off to stop selling it while you still have spools. Past orders keep it.</p>' +
						'<div class="yp-form__actions">' +
							'<button type="submit" class="wp-block-button__link is-style-accent" data-yp-save>Save changes</button>' +
							'<button type="button" class="wp-block-button__link is-style-outline" data-yp-drawer-close>Cancel</button>' +
						'</div>' +
					'</form>' +
				'</div>' +
			'</div>';

		document.body.appendChild( drawer );
		YP.initDrawer( drawer );
		YP.openDrawer( drawer );

		var form = drawer.querySelector( '[data-yp-form]' );
		var fields = bindFields( form, color );
		form.addEventListener( 'submit', function ( event ) {
			event.preventDefault();
			var saveButton = drawer.querySelector( '[data-yp-save]' );
			saveButton.disabled = true;
			saveButton.textContent = 'Saving…';
			fields.save( color.id ).then( function ( result ) {
				YP.closeDrawer( drawer );
				saved( result );
			} ).catch( function ( error ) {
				saveButton.disabled = false;
				saveButton.textContent = 'Save changes';
				drawer.querySelector( '[data-yp-form-error]' ).innerHTML = '<p class="yp-form__error">Couldn’t save: ' + YP.escapeHtml( error.message ) + '</p>';
			} );
		} );
	}

	/** A new color's group, read from its type and name until someone picks one. */
	function groupOf( text ) {
		return /silk/i.test( text ) ? 'silk' : /matte/i.test( text ) ? 'matte' : /galaxy|sparkle|marble|rainbow|gradient|glow|wood|metal|carbon|\bcf\b|-cf\b|dual|tri-?color/i.test( text ) ? 'specialty' : 'solid';
	}

	function bindFields( form, color ) {
		var isEdit = !! color;
		var meta = ( color && color.meta ) || {};
		var photo = { id: parseInt( meta[ META.image ], 10 ) || 0, url: ( color && color.filament_image_url ) || '' };
		var focus = focusOf( meta[ META.focus ] );
		var fullEl = form.querySelector( '[data-yp-photo-full]' );
		var previewEl = form.querySelector( '[data-yp-photo-preview]' );
		var zoomEl = form.querySelector( '[data-yp-zoom]' );
		var hintEl = form.querySelector( '[data-yp-photo-hint]' );
		var urlEl = form.querySelector( '[data-yp-photo-url]' );
		var importButton = form.querySelector( '[data-yp-photo-import]' );
		var errorEl = form.querySelector( '[data-yp-form-error]' );

		function renderPhoto() {
			var swatchHex = form.hex.value;
			if ( photo.url ) {
				fullEl.innerHTML = '<img src="' + YP.escapeAttr( photo.url ) + '" alt="" />' +
					'<span class="yp-filament-photo__marker" style="left:' + focus.x + '%;top:' + focus.y + '%"></span>';
				fullEl.classList.remove( 'is-empty' );
				hintEl.textContent = 'Click the photo on the spot that shows the filament best, then zoom in until the preview is mostly filament.';
			} else {
				fullEl.innerHTML = '<span>No photo yet</span>';
				fullEl.classList.add( 'is-empty' );
				hintEl.textContent = 'No photo: customers see the swatch color instead.';
			}
			previewEl.innerHTML = YP.filamentSwatch( swatchHex, form.finish.value, 0, photo.url, focus );
			zoomEl.disabled = ! photo.url;
			form.querySelector( '[data-yp-photo-remove-wrap]' ).hidden = ! photo.url;
		}

		// The marker sits on the whole photo, where the click landed.
		fullEl.addEventListener( 'click', function ( event ) {
			var img = fullEl.querySelector( 'img' );
			if ( ! img ) {
				return;
			}
			var rect = img.getBoundingClientRect();
			focus.x = Math.round( Math.max( 0, Math.min( 1, ( event.clientX - rect.left ) / rect.width ) ) * 1000 ) / 10;
			focus.y = Math.round( Math.max( 0, Math.min( 1, ( event.clientY - rect.top ) / rect.height ) ) * 1000 ) / 10;
			// A first click on a fresh photo usually wants a close-up.
			if ( focus.zoom <= 100 ) {
				focus.zoom = 300;
				zoomEl.value = 300;
			}
			renderPhoto();
			if ( ! ownHex ) {
				readHex();
			}
		} );

		zoomEl.addEventListener( 'input', function () {
			focus.zoom = parseInt( zoomEl.value, 10 ) || 100;
			renderPhoto();
		} );

		// A new filament's swatch follows its photo until someone sets it by hand: the live 3D preview and the printer setting use it.
		var ownHex = isEdit;
		function readHex() {
			var img = new Image();
			img.onload = function () {
				var side = 100;
				var canvas = document.createElement( 'canvas' );
				canvas.width = canvas.height = side;
				var ctx = canvas.getContext( '2d' );
				ctx.drawImage( img, 0, 0, side, side );
				// What shows in the small tile, darkest and lightest left out (shine and gaps).
				var half = Math.max( 4, 25 / ( focus.zoom / 100 ) );
				var left = Math.max( 0, Math.min( side - 2 * half, focus.x - half ) );
				var top = Math.max( 0, Math.min( side - 2 * half, focus.y - half ) );
				var px;
				try {
					px = ctx.getImageData( left, top, 2 * half, 2 * half ).data;
				} catch ( e ) {
					return; // A picture from another address can't be read.
				}
				var list = [];
				for ( var i = 0; i < px.length; i += 4 ) {
					if ( px[ i + 3 ] > 200 ) {
						list.push( [ px[ i ], px[ i + 1 ], px[ i + 2 ] ] );
					}
				}
				if ( ! list.length || ownHex ) {
					return;
				}
				list.sort( function ( a, b ) { return a[ 0 ] + a[ 1 ] + a[ 2 ] - b[ 0 ] - b[ 1 ] - b[ 2 ]; } );
				var mid = list.slice( Math.floor( list.length * 0.4 ), Math.ceil( list.length * 0.7 ) );
				form.hex.value = '#' + [ 0, 1, 2 ].map( function ( c ) {
					var sum = mid.reduce( function ( t, p ) { return t + p[ c ]; }, 0 );
					return ( '0' + Math.round( sum / mid.length ).toString( 16 ) ).slice( -2 );
				} ).join( '' );
				form.hex_text.value = form.hex.value;
			};
			img.src = photo.url;
		}

		function usePhoto( id, url ) {
			photo = { id: id, url: url };
			focus = { x: 50, y: 50, zoom: 100 };
			zoomEl.value = 100;
			renderPhoto();
		}

		/** Copies a picture into the site's library and uses it. $at: where the filament is in that brand's photos. */
		function importPhoto( link, at ) {
			errorEl.innerHTML = '';
			return YP.request( yeffoprintAdminApp.restUrl + 'admin/filament-image', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify( { url: link, name: [ form.brand.value, form.name.value ].filter( Boolean ).join( ' ' ) } )
			} ).then( function ( result ) {
				usePhoto( result.id, result.url );
				if ( at ) {
					focus = focusOf( at );
					zoomEl.value = focus.zoom;
					renderPhoto();
				}
				if ( ! ownHex ) {
					readHex();
				}
				return true;
			} ).catch( function ( error ) {
				errorEl.innerHTML = '<p class="yp-form__error">' + YP.escapeHtml( error.message ) + '</p>';
				errorEl.scrollIntoView( { block: 'center' } );
			} );
		}

		importButton.addEventListener( 'click', function () {
			var link = urlEl.value.trim();
			if ( ! link ) {
				urlEl.focus();
				return;
			}
			importButton.disabled = true;
			importButton.textContent = 'Getting…';
			importPhoto( link ).then( function ( ok ) {
				if ( ok ) {
					urlEl.value = '';
				}
				importButton.disabled = false;
				importButton.textContent = 'Get image';
			} );
		} );

		var findButton = form.querySelector( '[data-yp-photo-find]' );
		var foundEl = form.querySelector( '[data-yp-photo-found]' );
		var found = null;

		findButton.addEventListener( 'click', function () {
			var query = [ 'brand', 'line', 'name' ].map( function ( key ) { return key + '=' + encodeURIComponent( form[ key ].value.trim() ); } ).join( '&' );
			findButton.disabled = true;
			findButton.textContent = 'Looking…';
			foundEl.innerHTML = '';
			YP.request( yeffoprintAdminApp.restUrl + 'admin/filament-photos?' + query ).then( function ( result ) {
				found = result;
				foundEl.innerHTML = result.photos.length
					? '<p class="yp-field__hint">' + ( result.exact ? 'Tap the right one.' : 'No photo is named exactly that. These are the closest, so check the color.' ) + '</p><div class="yp-filament-found">' + result.photos.map( function ( p, i ) {
						return '<button type="button" data-yp-found="' + i + '"><img src="' + YP.escapeAttr( p.thumb ) + '" alt="" referrerpolicy="no-referrer" /><span>' + YP.escapeHtml( p.label ) + '</span></button>';
					} ).join( '' ) + '</div>'
					: '<p class="yp-field__hint">No photos of it in that store. Paste a link or upload one below.</p>';
			} ).catch( function ( error ) {
				foundEl.innerHTML = '<p class="yp-form__error">' + YP.escapeHtml( error.message ) + '</p>';
			} ).then( function () {
				findButton.disabled = false;
				findButton.textContent = 'Find photo';
			} );
		} );

		foundEl.addEventListener( 'click', function ( event ) {
			var button = event.target.closest( '[data-yp-found]' );
			if ( ! button || foundEl.classList.contains( 'is-busy' ) ) {
				return;
			}
			foundEl.classList.add( 'is-busy' );
			button.classList.add( 'is-picked' );
			importPhoto( found.photos[ button.getAttribute( 'data-yp-found' ) ].url, found.focus ).then( function ( ok ) {
				foundEl.classList.remove( 'is-busy' );
				button.classList.remove( 'is-picked' );
				if ( ok ) {
					foundEl.innerHTML = '';
				}
			} );
		} );

		urlEl.addEventListener( 'keydown', function ( event ) {
			if ( 'Enter' === event.key ) {
				event.preventDefault();
				importButton.click();
			}
		} );

		form.querySelector( '[data-yp-photo-pick]' ).addEventListener( 'click', function () {
			if ( typeof wp === 'undefined' || ! wp.media ) {
				return;
			}
			var frame = wp.media( { title: 'Filament photo', multiple: false, library: { type: 'image' }, button: { text: 'Use this photo' } } );
			frame.on( 'select', function () {
				var attachment = frame.state().get( 'selection' ).first().toJSON();
				var sized = attachment.sizes && ( attachment.sizes.medium_large || attachment.sizes.large || attachment.sizes.medium );
				usePhoto( attachment.id, ( sized && sized.url ) || attachment.url );
			} );
			frame.open();
		} );

		form.querySelector( '[data-yp-photo-remove]' ).addEventListener( 'click', function () {
			usePhoto( 0, '' );
		} );

		form.hex.addEventListener( 'input', function () {
			ownHex = true;
			form.hex_text.value = form.hex.value;
			renderPhoto();
		} );
		form.hex_text.addEventListener( 'input', function () {
			ownHex = true;
			if ( /^#[0-9a-f]{6}$/i.test( form.hex_text.value ) ) {
				form.hex.value = form.hex_text.value;
				renderPhoto();
			}
		} );
		var ownGroup = isEdit;
		form.finish.addEventListener( 'change', function () {
			ownGroup = true;
			renderPhoto();
		} );
		[ 'line', 'name' ].forEach( function ( key ) {
			form[ key ].addEventListener( 'input', function () {
				if ( ! ownGroup ) {
					form.finish.value = groupOf( form.line.value + ' ' + form.name.value );
				}
			} );
		} );
		renderPhoto();

		return {
			/** Saves what the form says: id 0 = a new color, which is in the shop as soon as it has a spool. */
			save: function ( id ) {
				var body = { title: form.name.value.trim(), status: ! form.active || form.active.checked ? 'publish' : 'draft', meta: {} };
				if ( ! body.title ) {
					return Promise.reject( new Error( 'Type the color’s name.' ) );
				}
				if ( ! photo.url && ! ownHex ) {
					form.querySelector( '.yp-filament-more' ).open = true;
					return Promise.reject( new Error( 'Find a photo, or set the swatch color, so shoppers see the right color.' ) );
				}
				body.meta[ META.hex ] = form.hex.value;
				body.meta[ META.finish ] = form.finish.value;
				body.meta[ META.extra ] = Math.max( 0, parseFloat( form.extra.value ) || 0 );
				body.meta[ META.inStock ] = true; // One switch now: active or not.
				body.meta[ META.brand ] = form.brand.value.trim();
				body.meta[ META.line ] = form.line.value.trim();
				body.meta[ META.image ] = photo.id;
				body.meta[ META.focus ] = focus;
				if ( ! id ) {
					body.menu_order = 999; // After the ones already there.
				}
				return post( id, body );
			}
		};
	}
} )();
