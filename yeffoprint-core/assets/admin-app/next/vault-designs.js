/**
 * Catalog › Special designs (#/vault-designs): ready-made looks customers can
 * pick on any YeffoVault for a set price. A design is saved once; the art is
 * fitted to each case as it is drawn, so the live preview here has a tab for
 * every case. Data: rest/admin/class-admin-vault-designs-controller.php.
 */
( function () {
	'use strict';

	var YP = window.YPAdminApp;
	if ( ! YP || typeof yeffoprintAdminApp === 'undefined' || 'next' !== yeffoprintAdminApp.shell || ! yeffoprintAdminApp.vault ) {
		return;
	}

	var cfg = yeffoprintAdminApp.vault;
	var esc = YP.escapeHtml;
	var escAttr = YP.escapeAttr;
	var base = yeffoprintAdminApp.restUrl + 'admin/vault-designs';
	var mediaUrl = yeffoprintAdminApp.restUrl.replace( /yeffoprint-core\/v1\/?$/, '' ) + 'wp/v2/media';

	// Styles the case builder can already draw but the store doesn't sell yet.
	var COMING = [ { style: 'carry', title: 'YeffoVault Carry' }, { style: 'stack', title: 'YeffoVault Stack' } ];
	var PLACES = {
		lid: { title: 'Picture on the lid', on: 'lid', parts: [ 'lid', 'lettering', 'inside' ] },
		tray: { title: 'Picture across the tray', on: 'insert', parts: [ 'insert', 'ring3', 'ring10', 'ring30' ] }
	};
	var HINTS = {
		name: 'Used only when a customer adds front text',
		ring3: 'Slot outlines on the pen case and storage box',
		latch: 'Also the handle and feet on Carry and Stack',
		rim: 'A stripe around the top of the base'
	};
	var TYPES = { 'image/png': 1, 'image/jpeg': 1, 'image/svg+xml': 1 };

	function post( path, body ) {
		return YP.request( base + path, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify( body || {} )
		} );
	}

	function money( n ) {
		return '$' + ( n % 1 ? Number( n ).toFixed( 2 ) : Number( n ) );
	}

	/** '2027-01-03' => 'Jan 3' */
	function day( ymd ) {
		return new Date( ymd + 'T12:00:00' ).toLocaleDateString( 'en-US', { month: 'short', day: 'numeric' } );
	}

	function script( src ) {
		return new Promise( function ( resolve, reject ) {
			if ( window.YPVaultPreview ) {
				resolve();
				return;
			}
			var el = document.createElement( 'script' );
			el.src = src;
			el.onload = resolve;
			el.onerror = function () { reject( new Error( 'The 3D preview didn’t load.' ) ); };
			document.head.appendChild( el );
		} );
	}

	YP.views[ 'vault-designs' ] = function ( viewEl ) {
		var data = null;
		var filaments = {}; // id => filament
		var draft = null;   // The design being edited, or null on the list.
		var stage = null;   // The editor's live case.

		function load( d ) {
			data = d;
			filaments = {};
			d.filaments.forEach( function ( f ) { filaments[ f.id ] = f; } );
		}

		/* ---------- The list ---------- */

		function cards() {
			return data.designs.map( function ( d, i ) {
				var bad = data.items.filter( function ( item ) { return d.problems[ item.id ]; } );
				var where = data.items.filter( function ( item ) { return ! d.problems[ item.id ]; } ).map( function ( item ) {
					return esc( item.title.replace( 'YeffoVault ', '' ) ) + ( item.live ? '' : ' (when it’s live)' );
				} );
				var page = data.items.filter( function ( item ) { return item.live && ! d.problems[ item.id ]; } )[ 0 ];
				return '<section class="ypn-card ypn-vd__card">' +
					( d.thumb_url ? '<img src="' + escAttr( d.thumb_url ) + '" alt="">' : '<span class="ypn-vd__none">No picture yet</span>' ) +
					'<div class="ypn-vd__info"><h3 class="ypn-card__title">' + esc( d.name ) + ' <span class="ypn-pill' + ( d.live ? ' ypn-pill--grn' : '' ) + '">' + ( d.live ? 'On sale' : d.starts ? 'On sale ' + day( d.starts ) : 'Hidden' ) + '</span></h3>' +
					'<p>' + ( d.price ? '+' + money( d.price ) : 'No extra charge' ) + ( d.note ? ' · ' + esc( d.note ) : '' ) + '</p>' +
					( where.length ? '<p class="ypn-muted">Fits: ' + where.join( ', ' ) + '</p>' : '' ) +
					bad.map( function ( item ) { return '<p class="ypn-vd__bad">' + esc( item.title ) + ': ' + esc( d.problems[ item.id ] ) + '</p>'; } ).join( '' ) +
					'<div class="ypn-gw__acts"><button type="button" class="ypn-btn ypn-btn--primary" data-vd-edit="' + d.id + '">Edit</button>' +
						( d.live && page ? '<a class="ypn-btn" href="' + escAttr( page.url + ( page.url.indexOf( '?' ) < 0 ? '?' : '&' ) + 'design=' + d.id ) + '" target="_blank" rel="noopener">View</a>' : '' ) +
						( i ? '<button type="button" class="ypn-btn" data-vd-up="' + d.id + '">Move up</button>' : '' ) +
						'<button type="button" class="ypn-btn" data-vd-delete="' + d.id + '">Delete</button></div></div></section>';
			} ).join( '' );
		}

		/** Photo lids: one switch and price for every YeffoVault (class-vault-photo.php). */
		function photoCard() {
			return '<form class="ypn-card ypn-vd__photo" data-vd-photo><div><h3 class="ypn-card__title">Photo lids <span class="ypn-pill' + ( data.photo.on ? ' ypn-pill--grn' : '' ) + '">' + ( data.photo.on ? 'On sale' : 'Hidden' ) + '</span></h3>' +
				'<p class="ypn-muted">Customers put their own photo on the lid of any YeffoVault big enough for one. You make the tile in HueForge from the picture on the order page. While it’s off, only you see it on the product pages.</p></div>' +
				'<label class="ypn-gw__f"><span>Added to the case price ($)</span><input type="number" min="0" max="500" step="0.5" name="price" value="' + escAttr( data.photo.price ) + '"></label>' +
				'<label class="ypn-switch"><input type="checkbox" name="on"' + ( data.photo.on ? ' checked' : '' ) + '><i></i><span>On sale</span></label>' +
				'<button type="submit" class="ypn-btn">Save</button></form>';
		}

		function list() {
			if ( ! document.body.contains( viewEl ) ) {
				return;
			}
			leave();
			viewEl.innerHTML =
				'<section class="ypn-card ypn-gw__top"><div><h3 class="ypn-card__title">Special designs</h3>' +
					'<p class="ypn-muted">Add a look once and customers can pick it on every YeffoVault, in any size. New cases get it too when they go on sale.</p></div>' +
					'<button type="button" class="ypn-btn ypn-btn--primary" data-vd-edit="">Add a design</button></section>' +
				photoCard() +
				( data.designs.length ? '<div class="ypn-vd__list">' + cards() + '</div>' : '<p class="ypn-muted">No designs yet. Customers only see “Pick a look” once one is on sale.</p>' );
		}

		/* ---------- The editor ---------- */

		function blank() {
			var stocked = data.filaments.filter( function ( f ) { return f.in_stock; } );
			var like = function ( word, spare ) {
				var hit = stocked.filter( function ( f ) { return f.name.toLowerCase().indexOf( word ) >= 0; } )[ 0 ] || stocked[ spare ] || stocked[ 0 ];
				return hit ? hit.id : 0;
			};
			var dark = like( 'black', 0 ), light = like( 'white', 1 );
			return {
				id: '', name: '', note: '', price: 10, live: false, starts: '', inside: '', thumb: 0, skip: [], lid: null, tray: null,
				parts: { lid: dark, lettering: light, base: dark, name: light, insert: light, ring3: light, ring10: light, ring30: light, latch: dark, rim: 0, inside: light }
			};
		}

		function options( picked, none ) {
			return ( none ? '<option value="0">' + none + '</option>' : '' ) + data.filaments.map( function ( f ) {
				return '<option value="' + f.id + '"' + ( f.id === picked ? ' selected' : '' ) + '>' + esc( f.name ) + ( f.in_stock ? '' : ' (out of stock)' ) + '</option>';
			} ).join( '' );
		}

		function swatch( id ) {
			return '<i class="ypn-vd__dot" style="background:' + escAttr( filaments[ id ] ? filaments[ id ].hex : 'transparent' ) + '"></i>';
		}

		function partRow( part, label, none ) {
			return '<label class="ypn-gw__f"><span>' + esc( label ) + '</span><span class="ypn-vd__pick">' + swatch( draft.parts[ part ] ) +
				'<select data-vd-part="' + part + '">' + options( draft.parts[ part ], none ) + '</select></span>' +
				( HINTS[ part ] ? '<small class="ypn-muted">' + HINTS[ part ] + '</small>' : '' ) + '</label>';
		}

		function pictureHtml( place ) {
			var p = draft[ place ];
			var upload = '<label class="ypn-btn">' + ( p ? 'Change picture' : 'Upload a picture' ) + '<input type="file" accept="image/svg+xml,image/png,image/jpeg" data-vd-upload="' + place + '" hidden></label>';
			if ( ! p ) {
				return '<div class="ypn-gw__acts">' + upload + '</div>';
			}
			return '<div class="ypn-vd__art"><img src="' + escAttr( p.url ) + '" alt=""><div class="ypn-gw__acts">' + upload + '<button type="button" class="ypn-btn" data-vd-clear="' + place + '">Remove</button></div></div>' +
				'<div class="ypn-vd__parts">' +
					'<label class="ypn-gw__f"><span>Size <b data-vd-out="' + place + '.scale">' + p.scale + '%</b></span><input type="range" min="25" max="200" step="5" value="' + p.scale + '" data-vd-pic="' + place + '.scale"></label>' +
					( 'lid' === place ? '<label class="ypn-gw__f"><span>Turn <b data-vd-out="lid.rotate">' + p.rotate + '°</b></span><input type="range" min="-180" max="180" step="5" value="' + p.rotate + '" data-vd-pic="lid.rotate"></label>' : '' ) +
				'</div>' +
				'<div class="ypn-vd__matches">' + p.matches.map( function ( m, i ) {
					return '<label class="ypn-vd__pick"><i class="ypn-vd__dot" style="background:' + escAttr( m.from ) + '"></i><span class="ypn-muted">prints in</span>' + swatch( m.filament_id ) +
						'<select data-vd-match="' + place + '.' + i + '" aria-label="Filament for ' + escAttr( m.from ) + '">' + options( m.filament_id, 'Leave out' ) + '</select></label>';
				} ).join( '' ) + '</div>';
		}

		/** Filaments on one printed piece, which share the printer's spools. */
		function spools( place ) {
			var ids = ( draft[ place ] ? draft[ place ].matches.map( function ( m ) { return m.filament_id; } ) : [] );
			PLACES[ place ].parts.forEach( function ( part ) {
				if ( 'inside' !== part || draft.inside.trim() ) {
					ids.push( draft.parts[ part ] );
				}
			} );
			return ids.filter( function ( id, i ) { return id && ids.indexOf( id ) === i; } );
		}

		function maxColors() {
			return data.items.length ? Math.min.apply( null, data.items.map( function ( i ) { return i.max_colors; } ) ) : 3;
		}

		function countHtml( place ) {
			var n = spools( place ).length, max = maxColors();
			return '<p class="' + ( n > max ? 'ypn-vd__bad' : 'ypn-muted' ) + '">The ' + ( 'lid' === place ? 'lid' : 'tray' ) + ' uses ' + n + ' of ' + max + ' colors.' + ( n > max ? ( 'lid' === place ? ' Give the lid lines or the message one of the picture’s colors so it can print.' : ' Give the slot rings one of the other colors so it can print.' ) : '' ) + '</p>';
		}

		/** What the preview's tabs show: every YeffoVault, then the styles still to come. */
		function cases() {
			var out = data.items.map( function ( item ) {
				return { id: item.id, title: item.title, style: item.style, pens: 'pens' === item.holds, box: 'gear' === item.holds, live: item.live };
			} ).sort( function ( a, b ) { return b.live - a.live; } ); // On sale first.
			COMING.forEach( function ( c ) {
				if ( ! out.some( function ( o ) { return o.style === c.style; } ) ) {
					out.push( { id: 0, title: c.title, style: c.style, pens: false, box: false, live: false } );
				}
			} );
			return out;
		}

		function pictureCard( place ) {
			return '<section class="ypn-card"><h3 class="ypn-card__title">' + PLACES[ place ].title + '</h3>' +
				'<p class="ypn-muted">' + ( 'lid' === place ? 'SVG or PNG with flat colors and a clear background works best. Each color prints in the filament you pick.' : 'Fills the tray behind the slots, so big simple shapes read best.' ) + '</p>' +
				'<div data-vd-picture="' + place + '">' + pictureHtml( place ) + '</div><div data-vd-count="' + place + '">' + countHtml( place ) + '</div></section>';
		}

		function editor() {
			var partList = Object.keys( data.parts );
			viewEl.innerHTML =
				'<div class="ypn-vd__edit"><div class="ypn-vd__stage"><section class="ypn-card">' +
					'<div class="ypn-vd__tabs" role="group" aria-label="Case">' + cases().map( function ( c, i ) {
						return '<button type="button" data-vd-case="' + i + '"' + ( i ? '' : ' class="is-on"' ) + '>' + esc( c.title.replace( 'YeffoVault ', '' ) ) + '</button>';
					} ).join( '' ) + '</div>' +
					'<div class="ypn-vd__canvas" data-vd-canvas></div>' +
					'<div class="ypn-vd__views"><button type="button" class="ypn-btn" data-vd-view="open">Open</button><button type="button" class="ypn-btn" data-vd-view="top">Lid</button><button type="button" class="ypn-btn" data-vd-view="closed">Closed</button></div>' +
					'<p class="ypn-muted" data-vd-status role="status">Drawing the case…</p></section></div>' +
				'<form class="ypn-vd__form" data-vd-form>' +
					'<section class="ypn-card"><h3 class="ypn-card__title">' + ( draft.id ? 'Edit design' : 'New design' ) + '</h3><div class="ypn-vd__parts">' +
						'<label class="ypn-gw__f"><span>Name</span><input type="text" maxlength="40" required data-vd-field="name" value="' + escAttr( draft.name ) + '"></label>' +
						'<label class="ypn-gw__f"><span>Added to the case price ($)</span><input type="number" min="0" max="500" step="0.5" data-vd-field="price" value="' + escAttr( draft.price ) + '"></label>' +
						'<label class="ypn-gw__f ypn-gw__f--wide"><span>Short description (optional)</span><input type="text" maxlength="80" data-vd-field="note" value="' + escAttr( draft.note ) + '"></label></div>' +
						'<label class="ypn-switch"><input type="checkbox" data-vd-live' + ( draft.live ? ' checked' : '' ) + '><i></i><span>On sale</span></label>' +
						'<label class="ypn-gw__f" data-vd-starts' + ( draft.live ? ' hidden' : '' ) + '><span>Goes on sale by itself on (optional)</span><input type="date" data-vd-field="starts" value="' + escAttr( draft.starts ) + '"><small class="ypn-muted">At midnight Pacific that day. Until then it stays hidden.</small></label></section>' +
					'<section class="ypn-card"><h3 class="ypn-card__title">Colors</h3><div class="ypn-vd__parts">' +
						partList.map( function ( part ) { return partRow( part, data.parts[ part ] ); } ).join( '' ) + partRow( 'rim', 'Band around the base', 'No band' ) + '</div></section>' +
					pictureCard( 'lid' ) + pictureCard( 'tray' ) +
					'<section class="ypn-card"><h3 class="ypn-card__title">Message inside the lid</h3><div class="ypn-vd__parts">' +
						'<label class="ypn-gw__f"><span>Message (optional)</span><input type="text" maxlength="' + data.inside_max + '" data-vd-field="inside" value="' + escAttr( draft.inside ) + '"></label>' + partRow( 'inside', 'Its color' ) + '</div></section>' +
					'<section class="ypn-card"><h3 class="ypn-card__title">Offer it on</h3><div class="ypn-switches__list">' + data.items.map( function ( item ) {
						return '<label class="ypn-switch"><input type="checkbox" data-vd-item="' + item.id + '"' + ( draft.skip.indexOf( item.id ) < 0 ? ' checked' : '' ) + '><i></i><span>' + esc( item.title ) + ( item.live ? '' : ' (not live yet)' ) + '</span></label>';
					} ).join( '' ) + '</div></section>' +
					'<div class="ypn-gw__acts ypn-vd__save"><button type="submit" class="ypn-btn ypn-btn--primary">Save</button><button type="button" class="ypn-btn" data-vd-back>Cancel</button></div>' +
				'</form></div>';
			window.scrollTo( 0, 0 );
			leave();
			stage = makeStage( viewEl.querySelector( '[data-vd-canvas]' ), viewEl.querySelector( '[data-vd-status]' ) );
		}

		/** Redraws one picture card after its picture or colors change. */
		function refresh( place ) {
			if ( place ) {
				viewEl.querySelector( '[data-vd-picture="' + place + '"]' ).innerHTML = pictureHtml( place );
			}
			Object.keys( PLACES ).forEach( function ( p ) {
				viewEl.querySelector( '[data-vd-count="' + p + '"]' ).innerHTML = countHtml( p );
			} );
			stage.soon();
		}

		/* ---------- The live case ---------- */

		function makeStage( wrap, statusEl ) {
			var tools = null, builder = null, preview = null, alive = true, timer = null, token = 0, at = 0, view = 'open', pictures = {};

			var ready = script( cfg.preview ).then( function () {
				return Promise.all( [ import( cfg.art ), window.YPVaultPreview( wrap, cfg ) ] );
			} ).then( function ( both ) {
				tools = both[ 0 ];
				preview = both[ 1 ];
				builder = tools.builder( cfg.worker );
				if ( alive ) {
					preview.view( view );
					preview.resume();
				} else {
					preview.pause();
				}
			} );

			function picture( place ) {
				if ( ! place ) {
					return null;
				}
				pictures[ place.url ] = pictures[ place.url ] || tools.loadImage( place.url );
				return pictures[ place.url ];
			}

			function paint() {
				var look = {};
				Object.keys( draft.parts ).forEach( function ( part ) { look[ part ] = filaments[ draft.parts[ part ] ]; } );
				Object.keys( filaments ).forEach( function ( id ) { look[ 'image:' + id ] = look[ 'tray:' + id ] = filaments[ id ]; } );
				look.Handle = look.Foot = look.latch; // Carry and Stack have these too.
				preview.colors( look );
			}

			/** Builds the case being looked at (or `which`) and resolves once it is on screen. */
			function build( which ) {
				var mine = ++token;
				var c = cases()[ undefined === which ? at : which ];
				var colors = {};
				Object.keys( draft.parts ).forEach( function ( part ) { colors[ part ] = String( draft.parts[ part ] || '' ); } );
				var order = { style: c.style, n3: c.pens ? 0 : 12, n10: c.pens ? 0 : 4, pens: c.pens ? { pens: 2, needles: 18, pads: 1 } : null, box: c.box ? { box: 'm', set: 'batteries' } : null, colors: colors };
				statusEl.textContent = 'Drawing the case…';
				return ready.then( function () {
					return Promise.all( [ builder.ask( 'area', order ), picture( draft.lid ), picture( draft.tray ) ] );
				} ).then( function ( got ) {
					return tools.art( Object.assign( tools.designArt( draft, { lid: got[ 1 ], tray: got[ 2 ] }, got[ 0 ] ), { font: cfg.font } ) );
				} ).then( function ( art ) {
					order.art = art;
					return mine === token ? builder.ask( 'preview', order ) : null;
				} ).then( function ( model ) {
					if ( ! model || mine !== token || ! alive ) {
						return;
					}
					if ( ! model.ok ) {
						throw new Error( 'That didn’t fit on this case.' );
					}
					preview.model( model );
					paint();
					statusEl.textContent = ( c.live ? '' : c.title + ' isn’t on sale yet. ' ) + 'Drag to turn it.';
				} ).catch( function ( error ) {
					if ( mine === token && alive ) {
						statusEl.textContent = 'This case couldn’t be drawn: ' + error.message;
					}
					throw error;
				} );
			}

			function soon() {
				clearTimeout( timer );
				timer = setTimeout( function () { build().catch( function () {} ); }, 250 );
			}
			soon();

			return {
				soon: soon,
				show: function ( i ) { at = i; soon(); },
				view: function ( next ) {
					view = next;
					if ( preview ) {
						preview.view( next );
					}
				},
				/** Finds a picture's colors and gives each the closest filament. The picture comes first: countHtml() says when the lines have to share a color. */
				match: function ( place ) {
					return ready.then( function () { return picture( draft[ place ] ); } ).then( function ( img ) {
						var colors = tools.palette( img );
						if ( ! colors.length ) {
							throw new Error( 'No colors were found in that picture. Try one with a clear background.' );
						}
						var ids = tools.matchFilaments( {
							colors: colors,
							options: data.filaments.filter( function ( f ) { return f.in_stock; } ),
							used: [ draft.parts[ PLACES[ place ].on ] ],
							max: maxColors()
						} );
						draft[ place ].matches = colors.map( function ( c, i ) { return { from: c.hex, filament_id: Number( ids[ i ] ) || 0 }; } );
					} );
				},
				/** The case with its lid shut as a JPG: the design's tile on the product page. */
				photo: function () {
					clearTimeout( timer );
					var first = cases().findIndex( function ( c ) { return ! c.pens && ! c.box; } );
					return build( Math.max( 0, first ) ).then( function () {
						var from = wrap.querySelector( 'canvas' );
						preview.snapshot( { view: 'top', az: -0.35, el: 0.8, frames: 48 } );
						var out = document.createElement( 'canvas' );
						out.width = 960;
						out.height = 720;
						var ctx = out.getContext( '2d' );
						var cover = function ( img ) {
							var k = Math.max( out.width / img.width, out.height / img.height );
							ctx.drawImage( img, ( out.width - img.width * k ) / 2, ( out.height - img.height * k ) / 2, img.width * k, img.height * k );
						};
						// The live case is see-through around the edges, over the desk photo.
						return tools.loadImage( cfg.photo ).then( function ( desk ) {
							cover( desk );
							cover( from );
							return new Promise( function ( resolve ) { out.toBlob( resolve, 'image/jpeg', 0.88 ); } );
						} );
					} );
				},
				stop: function () {
					alive = false;
					clearTimeout( timer );
					if ( preview ) {
						preview.pause();
					}
				}
			};
		}

		function leave() {
			if ( stage ) {
				stage.stop();
				stage = null;
			}
		}

		// Another screen took over: stop drawing.
		window.addEventListener( 'hashchange', function gone() {
			window.removeEventListener( 'hashchange', gone );
			leave();
		} );

		/* ---------- Actions ---------- */

		function upload( place, input ) {
			var file = input.files[ 0 ];
			var words = input.closest( 'label' ).firstChild;
			var before = words.textContent;
			if ( ! TYPES[ file.type ] ) {
				window.alert( 'Pictures have to be a PNG, JPG or SVG.' );
				return;
			}
			var body = new FormData();
			body.append( 'files[]', file );
			var was = draft[ place ];
			words.textContent = 'Uploading…';
			YP.request( yeffoprintAdminApp.restUrl + 'custom-orders/uploads', { method: 'POST', body: body } ).then( function ( answer ) {
				var got = answer.files[ 0 ];
				if ( ! got.success ) {
					throw new Error( got.message );
				}
				draft[ place ] = { image_id: got.id, url: got.url, scale: was ? was.scale : 100, rotate: was ? was.rotate : 0, matches: [] };
				return stage.match( place );
			} ).then( function () {
				refresh( place );
			} ).catch( function ( error ) {
				draft[ place ] = was;
				words.textContent = before;
				input.value = '';
				window.alert( error.message );
			} );
		}

		function save( button ) {
			button.disabled = true;
			button.textContent = 'Saving…';
			stage.photo().then( function ( blob ) {
				return YP.request( mediaUrl, {
					method: 'POST',
					headers: { 'Content-Type': 'image/jpeg', 'Content-Disposition': 'attachment; filename="yeffovault-design-' + Date.now() + '.jpg"' },
					body: blob
				} );
			} ).then( function ( media ) {
				draft.thumb = media.id;
			}, function () {} ).then( function () { // No picture is better than losing the design.
				return post( '', draft );
			} ).then( function ( d ) {
				load( d );
				draft = null;
				list();
			} ).catch( function ( error ) {
				button.disabled = false;
				button.textContent = 'Save';
				window.alert( error.message );
			} );
		}

		viewEl.addEventListener( 'submit', function ( e ) {
			if ( e.target.hasAttribute( 'data-vd-form' ) ) {
				e.preventDefault();
				save( e.target.querySelector( '[type="submit"]' ) );
			} else if ( e.target.hasAttribute( 'data-vd-photo' ) ) {
				e.preventDefault();
				run( e.target.querySelector( '[type="submit"]' ), post( '/photo', { on: e.target.elements.on.checked, price: Number( e.target.elements.price.value ) || 0 } ) );
			}
		} );

		viewEl.addEventListener( 'input', function ( e ) {
			var t = e.target;
			var field = t.getAttribute( 'data-vd-field' );
			var pic = t.getAttribute( 'data-vd-pic' );
			if ( field ) {
				draft[ field ] = 'price' === field ? Number( t.value ) || 0 : t.value;
				if ( 'inside' === field ) {
					refresh();
				}
			} else if ( pic ) {
				var at = pic.split( '.' );
				draft[ at[ 0 ] ][ at[ 1 ] ] = Number( t.value );
				viewEl.querySelector( '[data-vd-out="' + pic + '"]' ).textContent = t.value + ( 'scale' === at[ 1 ] ? '%' : '°' );
				stage.soon();
			}
		} );

		viewEl.addEventListener( 'change', function ( e ) {
			var t = e.target;
			var part = t.getAttribute( 'data-vd-part' );
			var match = t.getAttribute( 'data-vd-match' );
			var item = Number( t.getAttribute( 'data-vd-item' ) );
			if ( part || match ) {
				if ( part ) {
					draft.parts[ part ] = Number( t.value );
				} else {
					draft[ match.split( '.' )[ 0 ] ].matches[ match.split( '.' )[ 1 ] ].filament_id = Number( t.value );
				}
				t.previousElementSibling.style.background = filaments[ t.value ] ? filaments[ t.value ].hex : 'transparent';
				refresh();
			} else if ( t.hasAttribute( 'data-vd-live' ) ) {
				draft.live = t.checked;
				viewEl.querySelector( '[data-vd-starts]' ).hidden = t.checked;
			} else if ( item ) {
				draft.skip = draft.skip.filter( function ( id ) { return id !== item; } ).concat( t.checked ? [] : [ item ] );
			} else if ( t.hasAttribute( 'data-vd-upload' ) && t.files[ 0 ] ) {
				upload( t.getAttribute( 'data-vd-upload' ), t );
			}
		} );

		function run( button, promise ) {
			button.disabled = true;
			promise.then( function ( d ) {
				load( d );
				list();
			} ).catch( function ( error ) {
				button.disabled = false;
				window.alert( error.message );
			} );
		}

		viewEl.addEventListener( 'click', function ( e ) {
			var t = e.target.closest( 'button' );
			if ( ! t || ! data ) {
				return;
			}
			if ( t.hasAttribute( 'data-vd-edit' ) ) {
				var id = t.getAttribute( 'data-vd-edit' );
				draft = id ? JSON.parse( JSON.stringify( data.designs.filter( function ( d ) { return d.id === id; } )[ 0 ] ) ) : blank();
				editor();
			} else if ( t.hasAttribute( 'data-vd-back' ) ) {
				draft = null;
				list();
			} else if ( t.hasAttribute( 'data-vd-case' ) ) {
				viewEl.querySelectorAll( '[data-vd-case]' ).forEach( function ( b ) { b.classList.toggle( 'is-on', b === t ); } );
				stage.show( Number( t.getAttribute( 'data-vd-case' ) ) );
			} else if ( t.hasAttribute( 'data-vd-view' ) ) {
				stage.view( t.getAttribute( 'data-vd-view' ) );
			} else if ( t.hasAttribute( 'data-vd-clear' ) ) {
				draft[ t.getAttribute( 'data-vd-clear' ) ] = null;
				refresh( t.getAttribute( 'data-vd-clear' ) );
			} else if ( t.hasAttribute( 'data-vd-up' ) ) {
				run( t, post( '/' + t.getAttribute( 'data-vd-up' ) + '/up' ) );
			} else if ( t.hasAttribute( 'data-vd-delete' ) ) {
				YP.confirmModal( {
					title: 'Delete this design?',
					message: 'Customers can’t pick it anymore. Orders that already have it keep it and still print.',
					confirmLabel: 'Delete it',
					danger: true,
					onConfirm: function () { run( t, YP.request( base + '/' + t.getAttribute( 'data-vd-delete' ), { method: 'DELETE' } ) ); }
				} );
			}
		} );

		viewEl.innerHTML = '<p class="ypn-muted">Loading…</p>';
		YP.request( base ).then( function ( d ) {
			load( d );
			list();
		} ).catch( function ( error ) {
			viewEl.innerHTML = '<p class="ypn-vd__bad">' + esc( error.message ) + '</p>';
		} );
	};
}() );
