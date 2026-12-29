/**
 * The YeffoVault page's live case. print-product.js runs the form (counts,
 * price, Add to Cart); this rebuilds the case in a worker whenever the slots,
 * the lid art or a detail's own-color choice changes, and only recolors it
 * for any other color pick. Without WebGL or module workers the page still
 * sells the case, just with the photo.
 */

( function () {
	'use strict';

	var root = document.getElementById( 'yp-print' );
	var cfg = window.yeffoprintVault;
	var stageEl = root && root.querySelector( '[data-yp-3d]' );
	if ( ! cfg || ! stageEl || ! window.YPVaultPreview ) {
		return;
	}
	try {
		if ( ! document.createElement( 'canvas' ).getContext( 'webgl2' ) ) {
			return;
		}
	} catch ( e ) {
		return;
	}

	var mediaEl = root.querySelector( '.yp-print__media' );
	var form = root.querySelector( '[data-yp-print-form]' );
	var viewsEl = root.querySelector( '[data-yp-3d-views]' );
	var viewButtons = Array.prototype.slice.call( root.querySelectorAll( '[data-yp-3d-view]' ) );
	var badgeEl = stageEl.querySelector( '[data-yp-3d-badge]' );
	var noteEl = root.querySelector( '[data-yp-vault-note]' );
	var fileInput = root.querySelector( '[data-yp-image-file]' );
	var preview = null, tools = null, builder = null;
	var pictures = {}, picture = null, view = 'open', built = '', wanted = '', token = 0, timer = null;

	/** How many the customer picked: '3', '10' and '30' mL vials, 'wide' and 'narrow' cups on the YeffoCaddy, 'pens', 'needles' and 'pads' on the pen case, and all of those and 'carts' on the pen station. */
	function count( what ) {
		var input = root.querySelector( '[data-yp-vault-count="' + what + '"]' );
		return input ? Math.max( 0, parseInt( input.value, 10 ) || 0 ) : 0;
	}

	function value( selector ) {
		var input = root.querySelector( selector );
		return input ? input.value : '';
	}

	function addonOn( kind ) {
		var box = root.querySelector( '[data-yp-addon="' + kind + '"] [data-yp-addon-toggle]' );
		return !! ( box && box.checked );
	}

	/** Part => the picked filament's radio button. */
	function picks() {
		var out = {};
		root.querySelectorAll( '[data-yp-part]' ).forEach( function ( slot ) {
			out[ slot.getAttribute( 'data-yp-part' ) ] = slot.querySelector( 'input[type="radio"]:checked' );
		} );
		var spare = out.lettering;
		out.text = root.querySelector( 'input[name="text_color"]:checked' ) || spare;
		out.image = root.querySelector( 'input[name="image_color"]:checked' ) || spare;
		return out;
	}

	/** The special design they picked (class-vault-designs.php), or null for their own colors. */
	function design() {
		return root.ypVaultDesign ? root.ypVaultDesign() : null; // print-product.js
	}

	/** Their photo for the lid (print-photo.js), or null. */
	function photo() {
		return root.ypVaultPhoto && ! design() ? root.ypVaultPhoto() : null;
	}

	/** A design's picture, loaded once. */
	function load( place ) {
		if ( ! place ) {
			return null;
		}
		pictures[ place.url ] = pictures[ place.url ] || tools.loadImage( place.url );
		return pictures[ place.url ];
	}

	function order() {
		var d = design();
		var case_ = {
			style: cfg.style,
			n3: count( '3' ),
			n10: count( '10' ),
			n30: count( '30' ),
			caddy: 'caddy' === cfg.holds ? { n3: count( '3' ), n10: count( '10' ), n30: count( '30' ), wide: count( 'wide' ), narrow: count( 'narrow' ) } : null,
			pens: 'pens' === cfg.holds ? { pens: count( 'pens' ), needles: count( 'needles' ), pads: count( 'pads' ) } : null,
			box: 'gear' === cfg.holds ? { box: value( 'input[name="vault_box"]:checked' ), set: value( 'input[name="vault_insert"]:checked' ) } : null,
			station: 'station' === cfg.holds ? { pens: count( 'pens' ), v3: count( '3' ), v10: count( '10' ), needles: count( 'needles' ), carts: count( 'carts' ), pads: count( 'pads' ) } : null,
			front: addonOn( 'front' ) ? value( '[data-yp-front]' ).trim() : ''
		};
		return Object.assign( case_, d ? { design: d, colors: d.parts } : ownLook() );
	}

	/** Their own colors, lid text and logo. */
	function ownLook() {
		var chosen = picks();
		var framed = photo();
		var colors = {};
		Object.keys( chosen ).forEach( function ( part ) {
			if ( chosen[ part ] ) {
				colors[ part ] = chosen[ part ].value;
			}
		} );
		return {
			colors: colors,
			photo: !! ( framed && framed.area && framed.img ),
			text: ! framed && addonOn( 'text' ) ? value( '[data-yp-text]' ).trim() : '',
			picture: ! framed && addonOn( 'image' ) ? picture : null,
			match: root.ypVaultMatch ? root.ypVaultMatch() : null, // print-product.js
			scale: parseInt( value( '[data-yp-image-scale]' ), 10 ) || 100,
			rotate: parseInt( value( '[data-yp-image-rotate]' ), 10 ) || 0
		};
	}

	/** Two orders with the same answer here are the same shape. */
	function shapeOf( o ) {
		var c = o.colors;
		return JSON.stringify( [ o.design && o.design.id, !! o.photo, o.n3, o.n10, o.n30, o.pens, o.box, o.caddy, o.station, c.ring !== c.base, c.ink !== c.plate, c.lettering !== c.lid, o.front && c.name !== c.base, o.front, c.ring3 !== c.insert, c.ring10 !== c.insert, c.ring30 !== c.insert, o.text, o.picture ? [ o.picture.src, o.scale, o.rotate, o.match ] : 0 ] );
	}

	function paint() {
		var d = design();
		if ( d ) {
			var look = {};
			Object.keys( d.parts ).forEach( function ( part ) { look[ part ] = d.filaments[ d.parts[ part ] ]; } );
			Object.keys( d.filaments ).forEach( function ( id ) { look[ 'image:' + id ] = look[ 'tray:' + id ] = d.filaments[ id ]; } );
			preview.colors( look );
			return;
		}
		var chosen = picks();
		var colors = {};
		Object.keys( chosen ).forEach( function ( part ) {
			var input = chosen[ part ];
			if ( input ) {
				colors[ part ] = { name: input.getAttribute( 'data-name' ), hex: input.getAttribute( 'data-hex' ), finish: input.getAttribute( 'data-finish' ) };
			}
		} );
		root.querySelectorAll( '[data-yp-part="lid"] input[type="radio"], input[name="image_color"]' ).forEach( function ( input ) {
			colors[ 'image:' + input.value ] = { name: input.getAttribute( 'data-name' ), hex: input.getAttribute( 'data-hex' ), finish: input.getAttribute( 'data-finish' ) };
		} );
		preview.colors( colors );
	}

	/** The photo in the lid's frame. Redrawn when it's moved; the case itself doesn't change. */
	var frame = null, tileTimer = null;
	function tile() {
		clearTimeout( tileTimer );
		tileTimer = setTimeout( function () {
			var p = photo();
			if ( ! preview || ! frame || ! p || ! p.img || ! p.area ) {
				return;
			}
			import( cfg.photoTools ).then( function ( photoTools ) {
				if ( frame ) {
					preview.tile( Object.assign( photoTools.likeness( p.img, p.area, p.view ), frame ) );
				}
			} ).catch( function () {} );
		}, 60 );
	}

	function inches( mm ) {
		return ( Math.round( mm / 25.4 * 10 ) / 10 ).toFixed( 1 );
	}

	function build() {
		var o = order();
		var shape = shapeOf( o );
		if ( ! preview || ! ( o.box || ( o.station || o.pens ? ( o.station || o.pens ).pens : o.n3 + o.n10 + o.n30 + ( o.caddy ? o.caddy.wide + o.caddy.narrow : 0 ) ) ) ) {
			return;
		}
		if ( shape === built ) {
			paint();
			tile();
			return;
		}
		if ( shape === wanted ) {
			return; // Already on its way.
		}
		wanted = shape;
		var mine = ++token;
		stageEl.classList.add( 'is-loading' );
		var base = { style: o.style, n3: o.n3, n10: o.n10, n30: o.n30, pens: o.pens, box: o.box, caddy: o.caddy, station: o.station, colors: o.colors, photo: !! o.photo };
		var art = ! o.text && ! o.front && ! o.picture && ! o.design ? Promise.resolve( null ) : builder.ask( 'area', base ).then( function ( a ) {
			if ( a.ok && o.design ) {
				return Promise.all( [ load( o.design.lid ), load( o.design.tray ) ] ).then( function ( p ) {
					return tools.art( Object.assign( tools.designArt( o.design, { lid: p[ 0 ], tray: p[ 1 ] }, a ), { front: o.front, frontArea: a.front, font: cfg.font } ) );
				} );
			}
			return a.ok ? tools.art( { text: o.text, image: o.picture, match: o.match, scale: o.scale, rotate: o.rotate, area: a.area, front: o.front, frontArea: a.front, font: cfg.font } ) : null;
		} );
		art.then( function ( outlines ) {
			if ( mine !== token ) {
				return null;
			}
			base.art = outlines;
			return builder.ask( 'preview', base );
		} ).then( function ( model ) {
			if ( mine !== token ) {
				return; // The customer has changed something since.
			}
			stageEl.classList.remove( 'is-loading' );
			wanted = '';
			if ( ! model || ! model.ok ) {
				return;
			}
			built = shape;
			preview.model( model );
			frame = model.photo;
			paint();
			tile();
			if ( ! noteEl.classList.contains( 'is-warning' ) ) {
				noteEl.textContent = 'Outside size: ' + [ model.size.w, model.size.d, model.size.h ].map( inches ).join( ' x ' ) + ' in (wide, deep, tall).';
			}
		} ).catch( function () {
			if ( mine === token ) {
				stageEl.classList.remove( 'is-loading' );
				wanted = '';
				if ( ! built ) {
					show( 'photo' ); // Never drew anything: keep the photo.
					viewsEl.hidden = true;
				}
			}
		} );
	}

	function buildSoon( wait ) {
		clearTimeout( timer );
		timer = setTimeout( build, wait );
	}

	var starting = null;
	function start() {
		if ( ! starting ) {
			starting = Promise.all( [ import( cfg.art ), window.YPVaultPreview( stageEl.querySelector( '[data-yp-3d-canvas]' ), cfg ) ] ).then( function ( both ) {
				tools = both[ 0 ];
				builder = tools.builder( cfg.worker );
				preview = both[ 1 ];
				preview.plate( plate() );
			} );
		}
		return starting;
	}

	function plate() {
		return value( 'input[name="plate"]:checked, input[type="hidden"][name="plate"]' );
	}

	function show( next ) {
		var is3d = 'photo' !== next;
		mediaEl.classList.toggle( 'is-3d', is3d );
		stageEl.hidden = ! is3d;
		if ( is3d ) {
			view = next;
		}
		viewButtons.forEach( function ( b ) {
			var on = b.getAttribute( 'data-yp-3d-view' ) === next;
			b.classList.toggle( 'is-on', on );
			b.setAttribute( 'aria-pressed', on ? 'true' : 'false' );
		} );
		if ( ! is3d ) {
			if ( preview ) {
				preview.pause();
			}
			return;
		}
		start().then( function () {
			preview.view( view );
			preview.resume();
			build();
		} ).catch( function () {
			stageEl.hidden = true;
			mediaEl.classList.remove( 'is-3d' );
			viewsEl.hidden = true;
		} );
	}

	viewButtons.forEach( function ( b ) {
		b.addEventListener( 'click', function () { show( b.getAttribute( 'data-yp-3d-view' ) ); } );
	} );

	function flash( text ) {
		if ( badgeEl ) {
			badgeEl.textContent = text;
			clearTimeout( flash.t );
			flash.t = setTimeout( function () { badgeEl.textContent = badgeEl.getAttribute( 'data-default' ); }, 1800 );
		}
	}

	// The side of the case a choice shows on.
	var SEEN_FROM = { lid: 'top', lettering: 'top', insert: 'open', ring3: 'open', ring10: 'open', ring30: 'open', name: 'closed' };

	function look( next ) {
		if ( ! stageEl.hidden && view !== next && 'station' !== cfg.holds ) { // The pen station shows everything at once.
			show( next );
		}
	}

	form.addEventListener( 'change', function ( event ) {
		var t = event.target;
		var slot = t.closest( '[data-yp-part]' );
		if ( 'vault_design' === t.name ) {
			flash( t.value ? t.getAttribute( 'data-name' ) : 'Your own colors' );
			look( 'top' );
		} else if ( slot ) {
			flash( slot.querySelector( '.yp-print-slot__label strong' ).textContent + ': ' + ( t.getAttribute( 'data-name' ) || '' ) );
			var from = SEEN_FROM[ slot.getAttribute( 'data-yp-part' ) ];
			if ( from ) {
				look( from );
			}
		} else if ( t.closest( '[data-yp-addons]' ) ) {
			look( t.closest( '[data-yp-addon="front"]' ) ? 'closed' : 'top' );
		} else if ( t.hasAttribute( 'data-yp-vault-count' ) || /^vault_(box|insert)$/.test( t.name ) ) {
			look( 'open' );
		} else if ( 'plate' === t.name && preview ) {
			preview.plate( plate() );
			look( 'top' );
		}
		buildSoon( t.hasAttribute( 'data-yp-vault-count' ) ? 250 : 30 );
	} );
	form.addEventListener( 'input', function ( event ) {
		if ( event.target.matches( '[data-yp-text], [data-yp-image-scale], [data-yp-image-rotate]' ) ) {
			look( 'top' );
			buildSoon( 450 );
		} else if ( event.target.matches( '[data-yp-front]' ) ) {
			look( 'closed' );
			buildSoon( 450 );
		}
	} );

	if ( fileInput ) {
		fileInput.addEventListener( 'change', function () {
			var file = fileInput.files && fileInput.files[ 0 ];
			picture = null;
			// A PDF can't be drawn here; the order still has the file.
			if ( file && /^image\/(png|jpeg|svg\+xml)$/.test( file.type ) ) {
				start().then( function () { return tools.loadImage( URL.createObjectURL( file ), file.type ); } ).then( function ( img ) {
					picture = img;
					look( 'top' );
					build();
				} ).catch( function () {} );
			}
		} );
	}

	// The logo's filaments were matched, or the customer changed one.
	root.addEventListener( 'yp:vault-match', function () { buildSoon( 30 ); } );

	// Their photo was chosen, moved or taken off.
	root.addEventListener( 'yp:vault-photo', function () {
		if ( photo() && photo().img ) {
			look( 'top' );
		}
		buildSoon( 30 );
	} );

	viewsEl.hidden = false;
	show( 'open' );
}() );
