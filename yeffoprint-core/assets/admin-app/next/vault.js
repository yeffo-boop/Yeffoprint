/**
 * The YeffoVault line on an order: builds its Bambu Studio file right here
 * in the browser (assets/vault, the same model the customer saw), with every
 * piece laid out on plates in its own color. No AI, nothing to draw.
 *
 * YP.vaultHtml( item ) is the block under the line on the order page; the
 * Download button is handled for every page here.
 */
( function () {
	'use strict';

	var YP = window.YPAdminApp;
	if ( ! YP || typeof yeffoprintAdminApp === 'undefined' || ! yeffoprintAdminApp.vault ) {
		return;
	}

	var cfg = yeffoprintAdminApp.vault;
	var esc = YP.escapeHtml;
	var escAttr = YP.escapeAttr;
	var tools = null;

	YP.vaultHtml = function ( item, orderNumber ) {
		if ( ! item.vault ) {
			return '';
		}
		var pdf = item.vault.image_url && ! /\.(png|jpe?g|svg|webp)(\?|$)/i.test( item.vault.image_url );
		return '<div class="ypn-vault" data-ypn-vault="' + escAttr( JSON.stringify( item.vault ) ) + '" data-order="' + escAttr( String( orderNumber || '' ) ) + '" data-quantity="' + escAttr( String( item.quantity ) ) + '">' +
			'<div class="ypn-vault__head"><strong>' + esc( item.name ) + '</strong> <span>' + esc( ( item.vault.design ? item.vault.design + ' design, ' : '' ) + item.vault.size ) + '</span></div>' +
			'<button type="button" class="ypn-btn ypn-btn--primary" data-ypn-vault-file>Download print file</button>' +
			( pdf ? '<p class="ypn-vault__warn">Their lid image is a PDF, so it isn’t in the print file. Add it in Bambu Studio, or ask them for a PNG or SVG.</p>' : '' ) +
			'<div class="ypn-vault__out" data-ypn-vault-out role="status"></div>' +
		'</div>';
	};

	function art( v, room ) {
		var printable = v.image_url && /\.(png|jpe?g|svg|webp)(\?|$)/i.test( v.image_url );
		if ( ! v.text && ! v.front_text && ! printable && ! v.inside && ! v.tray ) {
			return Promise.resolve( null );
		}
		var style = v.image_style || {};
		// A color that matches the piece it sits on needs no piece of its own.
		var match = function ( matches, on ) {
			return ( matches || [] ).map( function ( m ) {
				var id = String( m.filament_id || '' );
				return { from: m.from, key: on && String( on.id ) === id ? '' : id };
			} );
		};
		return Promise.all( [ printable ? tools.loadImage( v.image_url ) : null, v.tray ? tools.loadImage( v.tray.url ) : null ] ).then( function ( pictures ) {
			return tools.art( {
				text: v.text, image: pictures[ 0 ], scale: style.scale, rotate: style.rotate, area: room.area, front: v.front_text, frontArea: room.front, font: cfg.font,
				match: 'match' === style.mode ? match( style.matches, v.colors.lid ) : null,
				inside: v.inside, insideArea: room.inside,
				tray: v.tray ? { image: pictures[ 1 ], match: match( v.tray.matches, v.colors.insert ), scale: v.tray.scale } : null, trayArea: room.tray
			} );
		} );
	}

	/** Resolves with { blob, plates, slots, screws, tower, palette }. */
	function build( v, title ) {
		var colors = {}, palette = {};
		var use = function ( part, pick ) {
			if ( pick ) {
				colors[ part ] = String( pick.id );
				palette[ pick.id ] = { hex: pick.hex, name: pick.name, material: pick.material };
			}
		};
		Object.keys( v.colors ).forEach( function ( part ) { use( part, v.colors[ part ] ); } );
		use( 'text', v.text_color );
		use( 'image', v.image_color );
		// A logo prints into the lid and a tray picture into the insert, so they're made of the same material.
		var add = function ( matches, on ) {
			( matches || [] ).forEach( function ( m ) {
				if ( m.filament_id ) {
					palette[ m.filament_id ] = { hex: m.hex, name: m.name, material: on ? on.material : 'PLA' };
				}
			} );
		};
		add( v.image_style && v.image_style.matches, v.colors.lid );
		add( v.tray && v.tray.matches, v.colors.insert );

		var order = { style: v.style, n3: v.n3, n10: v.n10, pens: v.pens, box: v.box, colors: colors, palette: palette, title: title };
		return import( cfg.art ).then( function ( mod ) {
			tools = mod;
			var builder = tools.builder( cfg.worker );
			var done = function () { builder.stop(); };
			var made = builder.ask( 'area', order ).then( function ( a ) {
				if ( ! a.ok ) {
					throw new Error( 'these slots no longer fit the plate' );
				}
				return art( v, a );
			} ).then( function ( outlines ) {
				order.art = outlines;
				return builder.ask( 'print', order, { maxColors: v.max_colors } );
			} ).then( function ( out ) {
				out.palette = palette;
				return out;
			} );
			made.then( done, done );
			return made;
		} );
	}

	function resultHtml( out, v, quantity ) {
		var screws = {};
		out.screws.forEach( function ( len ) { screws[ len ] = ( screws[ len ] || 0 ) + 1; } );
		var lines = out.plates.map( function ( plate ) {
			return '<li><strong>' + esc( plate.name ) + '</strong> ' + plate.colors.map( function ( id ) {
				var c = out.palette[ id ];
				return '<span class="ypn-vault__color"><i style="background:' + escAttr( c.hex ) + '"></i>' + esc( out.slots.indexOf( id ) + 1 + ' ' + c.name ) + '</span>';
			} ).join( ' ' ) + '</li>';
		} ).join( '' );
		// Anything but PLA needs the spool's own preset.
		var other = out.slots.filter( function ( id ) { return 'PLA' !== ( out.palette[ id ].material || 'PLA' ); } ).map( function ( id ) { return out.slots.indexOf( id ) + 1 + ' ' + out.palette[ id ].name + ' is ' + out.palette[ id ].material; } );
		return '<p>Downloaded. Open it in Bambu Studio, match each numbered color to its spool, and slice every plate.' + ( quantity > 1 ? ' <strong>Print it ' + quantity + ' times.</strong>' : '' ) + '</p>' +
			'<ul>' + lines + '</ul>' +
			( other.length ? '<p class="ypn-vault__warn">' + esc( other.join( ', ' ) ) + '. In Bambu Studio, set that slot to your spool’s own preset. It never shares a plate with PLA.</p>' : '' ) +
			'<p>' + Object.keys( screws ).map( function ( len ) { return screws[ len ] + ' M3x' + len + ' screws'; } ).join( ', ' ) + ' for each case.' +
				( v.plate && 'Standard' !== v.plate ? ' Print the lid and base on the ' + esc( v.plate ) + ' plate.' : '' ) +
				( v.front_text && v.colors.name && v.colors.base && v.colors.name.id !== v.colors.base.id ? ' Glue the small text plate into the front.' : '' ) +
				( out.tower ? '' : ' This case leaves no room for the color change tower, so it’s off.' ) + '</p>';
	}

	document.addEventListener( 'click', function ( event ) {
		var button = event.target.closest( '[data-ypn-vault-file]' );
		if ( ! button ) {
			return;
		}
		var box = button.closest( '[data-ypn-vault]' );
		var outEl = box.querySelector( '[data-ypn-vault-out]' );
		var v = JSON.parse( box.getAttribute( 'data-ypn-vault' ) );
		var number = box.getAttribute( 'data-order' );
		button.disabled = true;
		button.textContent = 'Building…';
		outEl.innerHTML = '';
		build( v, 'YeffoVault ' + number + ' ' + v.size ).then( function ( out ) {
			var link = document.createElement( 'a' );
			link.href = URL.createObjectURL( out.blob );
			link.download = ( number ? number + '-' : '' ) + 'YeffoVault-' + ( v.box ? v.size.replace( /[^a-z0-9]+/gi, '-' ) : v.pens ? 'quiver-pens-' + v.pens.pens + '-needles-' + v.pens.needles + '-pads-' + v.pens.pads : v.style + '-' + v.n3 + 'x3mL-' + v.n10 + 'x10mL' ) + ( v.design ? '-' + v.design.replace( /[^a-z0-9]+/gi, '-' ) : '' ) + '.3mf';
			document.body.appendChild( link );
			link.click();
			link.remove();
			setTimeout( function () { URL.revokeObjectURL( link.href ); }, 60000 );
			outEl.innerHTML = resultHtml( out, v, parseInt( box.getAttribute( 'data-quantity' ), 10 ) || 1 );
		} ).catch( function ( error ) {
			outEl.innerHTML = '<p class="ypn-vault__warn">Couldn’t build the file: ' + esc( error.message ) + '</p>';
		} ).then( function () {
			button.disabled = false;
			button.textContent = 'Download print file';
		} );
	} );
}() );
