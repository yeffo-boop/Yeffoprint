/**
 * The YeffoVault line on an order: builds its Bambu Studio file right here
 * in the browser (assets/vault, the same model the customer saw), with every
 * piece laid out on plates in its own color. No AI, nothing to draw.
 *
 * YP.vaultHtml( item ) is the block under the line on the order page; the
 * Download button is handled for every page here. A photo lid adds the picture
 * to open in HueForge, the tile's size and the customer's proof.
 * Stacking bins (class-print-bins.php, item.bins) get the same block. A
 * YeffoScan stand (class-print-scan.php, item.scan) too, with the address to
 * write on its tap chip, and so does a YeffoMarket piece (class-print-kit.php,
 * item.kit). A speaker cover (class-print-covers.php, item.cover) has a ready-made file.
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

	/** Inside the station app (3.5.0 on) a downloaded .3mf opens in Bambu Studio by itself. */
	var opens = /YeffoStation\//.test( navigator.userAgent );
	var FILE_LABEL = opens ? 'Open in Bambu Studio' : 'Download print file';

	function mm( n ) {
		return String( Math.round( n * 10 ) / 10 );
	}

	/** The printer staff picked for print files, remembered in this browser: '' = whichever the plates fit. */
	function printer() {
		try {
			return localStorage.getItem( 'ypVaultPrinter' ) || '';
		} catch ( e ) {
			return '';
		}
	}

	function fileHtml() {
		var picked = printer();
		return '<div class="ypn-vault__acts"><button type="button" class="ypn-btn ypn-btn--primary" data-ypn-vault-file>' + FILE_LABEL + '</button>' +
			'<label class="ypn-vault__printer">Print on <select data-ypn-vault-printer>' + [ [ '', 'Whichever fits' ], [ 'P1S', 'P1S' ], [ 'H3C', 'H3C' ] ].map( function ( p ) {
				return '<option value="' + p[ 0 ] + '"' + ( p[ 0 ] === picked ? ' selected' : '' ) + '>' + p[ 1 ] + '</option>';
			} ).join( '' ) + '</select></label></div>';
	}

	/** The photo lid's tile and proof (class-vault-photo.php). */
	function photoHtml( p, orderId, itemId ) {
		var on = p.proof.at ? ' ' + new Date( p.proof.at ).toLocaleDateString( undefined, { month: 'short', day: 'numeric' } ) : '';
		var status = { sent: 'Proof emailed' + on + '. Waiting for their reply.', approved: 'Proof approved' + on + '. Ready to print.' }[ p.proof.status ] || 'No proof sent yet. Send one before you print.';
		return '<div class="ypn-vault__photo" data-ypn-photo="' + escAttr( JSON.stringify( p ) ) + '" data-order-id="' + escAttr( String( orderId ) ) + '" data-item-id="' + escAttr( String( itemId ) ) + '">' +
			'<canvas data-ypn-photo-crop role="img" aria-label="Their photo as it shows in the lid"></canvas>' +
			'<div><strong>Photo lid</strong>' +
				'<p>Make the tile <b>' + mm( p.area.w + 4 ) + ' x ' + mm( p.area.h + 4 ) + ' mm</b> in HueForge, 2.4 mm thick or less. The white edge hides under the frame.</p>' +
				'<p class="ypn-vault__status' + ( 'approved' === p.proof.status ? ' is-ok' : '' ) + '">' + esc( status ) + ( p.proof.url ? ' <a href="' + escAttr( p.proof.url ) + '" target="_blank" rel="noopener">See it</a>' : '' ) + '</p>' +
				'<div class="ypn-vault__acts"><button type="button" class="ypn-btn" data-ypn-photo-file>Download picture for HueForge</button>' +
					'<label class="ypn-btn">' + ( p.proof.status ? 'Send a new proof' : 'Send a proof' ) + '<input type="file" accept="image/png,image/jpeg" data-ypn-photo-proof hidden></label>' +
					( 'sent' === p.proof.status ? '<button type="button" class="ypn-btn ypn-btn--primary" data-ypn-photo-ok>They approved it</button>' : '' ) +
					'<a class="ypn-more" href="' + escAttr( p.url ) + '" target="_blank" rel="noopener">Original photo</a></div>' +
				'<p class="ypn-vault__hint">Send a proof emails them the HueForge preview picture you choose.</p>' +
				'<p class="ypn-vault__warn" data-ypn-photo-note role="status" hidden></p>' +
			'</div></div>';
	}

	/** Fills in the cropped photos once they're on the page. */
	function drawPhotos() {
		document.querySelectorAll( '[data-ypn-photo]:not([data-drawn])' ).forEach( function ( box ) {
			box.setAttribute( 'data-drawn', '' );
			tile( box, 3 ).then( function ( picture ) {
				var c = box.querySelector( 'canvas' );
				c.width = picture.width;
				c.height = picture.height;
				c.getContext( '2d' ).drawImage( picture, 0, 0 );
			} ).catch( function () { note( box, 'Their photo didn’t load. Open the original photo to check it.' ); } );
		} );
	}
	new MutationObserver( drawPhotos ).observe( document.body, { childList: true, subtree: true } );

	/** The whole tile as a canvas, this many pixels per mm. */
	function tile( box, perMm ) {
		var p = JSON.parse( box.getAttribute( 'data-ypn-photo' ) );
		return import( cfg.photoTools ).then( function ( photoTools ) {
			return new Promise( function ( resolve, reject ) {
				var img = new Image();
				img.onload = function () { resolve( photoTools.tilePicture( img, p.area, p, perMm ) ); };
				img.onerror = reject;
				img.src = p.url;
			} );
		} );
	}

	function note( box, text ) {
		var el = box.querySelector( '[data-ypn-photo-note]' );
		el.textContent = text;
		el.hidden = ! text;
	}

	function save( blob, name ) {
		var link = Object.assign( document.createElement( 'a' ), { href: URL.createObjectURL( blob ), download: name } );
		document.body.appendChild( link );
		link.click();
		link.remove();
		setTimeout( function () { URL.revokeObjectURL( link.href ); }, 60000 );
	}

	/** Sends a proof or marks it approved, then shows the new state. */
	function proof( box, fields ) {
		var data = new FormData();
		data.append( 'item_id', box.getAttribute( 'data-item-id' ) );
		Object.keys( fields ).forEach( function ( key ) { data.append( key, fields[ key ] ); } );
		note( box, '' );
		box.classList.add( 'is-busy' );
		YP.request( yeffoprintAdminApp.restUrl + 'admin/order/' + box.getAttribute( 'data-order-id' ) + '/photo-proof', { method: 'POST', body: data } ).then( function ( vault ) {
			box.outerHTML = photoHtml( vault.photo, box.getAttribute( 'data-order-id' ), box.getAttribute( 'data-item-id' ) );
		} ).catch( function ( error ) {
			box.classList.remove( 'is-busy' );
			note( box, error.message );
		} );
	}

	document.addEventListener( 'change', function ( event ) {
		var input = event.target.closest( '[data-ypn-photo-proof]' );
		var file = input && input.files[ 0 ];
		if ( ! file ) {
			return;
		}
		input.value = '';
		YP.confirmModal( {
			title: 'Email this proof?',
			message: 'The customer gets “' + file.name + '” with a note asking them to approve it or tell you what to change.',
			confirmLabel: 'Send it',
			onConfirm: function () { proof( input.closest( '[data-ypn-photo]' ), { file: file } ); }
		} );
	} );

	document.addEventListener( 'click', function ( event ) {
		var box = event.target.closest( '[data-ypn-photo]' );
		if ( box && event.target.closest( '[data-ypn-photo-ok]' ) ) {
			proof( box, { approved: 1 } );
		} else if ( box && event.target.closest( '[data-ypn-photo-file]' ) ) {
			var number = box.closest( '[data-ypn-vault]' ).getAttribute( 'data-order' );
			tile( box, 16 ).then( function ( picture ) {
				picture.toBlob( function ( blob ) {
					var p = JSON.parse( box.getAttribute( 'data-ypn-photo' ) );
					save( blob, ( number ? number + '-' : '' ) + 'photo-tile-' + mm( p.area.w + 4 ) + 'x' + mm( p.area.h + 4 ) + 'mm.png' );
				}, 'image/png' );
			} ).catch( function () { note( box, 'Their photo didn’t load. Open the original photo to check it.' ); } );
		}
	} );

	/** A cover's file never changes, so this only links it and says which color goes in which slot. */
	function coverHtml( item, orderNumber ) {
		var c = item.cover;
		var other = c.slots.filter( function ( s ) { return 'PLA' !== s.material; } );
		return '<div class="ypn-vault">' +
			'<div class="ypn-vault__head"><strong>' + esc( item.name ) + '</strong> <span>' + esc( c.size ) + '</span></div>' +
			'<a class="ypn-btn ypn-btn--primary" href="' + escAttr( c.url ) + '" download="' + escAttr( ( orderNumber ? orderNumber + '-' : '' ) + c.file ) + '">' + FILE_LABEL + '</a>' +
			'<div class="ypn-vault__out"><p>Set up for the <strong>P1S</strong>. The file opens in our usual colors, so load these spools instead:</p><ul>' +
				c.slots.map( function ( s ) { return '<li><strong>Slot ' + s.slot + '</strong> <span class="ypn-vault__color"><i style="background:' + escAttr( s.hex ) + '"></i>' + esc( s.name ) + '</span> ' + esc( s.part ) + '</li>'; } ).join( '' ) + '</ul>' +
				( other.length ? '<p class="ypn-vault__warn">This one is ' + esc( other[ 0 ].material ) + '. In Bambu Studio, set each slot to the spool’s own preset.</p>' : '' ) +
				( item.quantity > 1 ? '<p><strong>Print every plate ' + esc( String( item.quantity ) ) + ' times.</strong></p>' : '' ) +
			'</div></div>';
	}

	YP.vaultHtml = function ( item, orderNumber, orderId ) {
		if ( item.cover ) {
			return coverHtml( item, orderNumber );
		}
		if ( item.bins ) {
			return '<div class="ypn-vault" data-ypn-vault="' + escAttr( JSON.stringify( item.bins ) ) + '" data-order="' + escAttr( String( orderNumber || '' ) ) + '" data-quantity="' + escAttr( String( item.quantity ) ) + '">' +
				'<div class="ypn-vault__head"><strong>' + esc( item.name ) + '</strong> <span>' + esc( item.bins.size + ( item.bins.name ? ', “' + item.bins.name + '” on the sides' : '' ) ) + '</span></div>' +
				fileHtml() +
				'<div class="ypn-vault__out" data-ypn-vault-out role="status"></div>' +
			'</div>';
		}
		if ( item.scan ) {
			return '<div class="ypn-vault" data-ypn-vault="' + escAttr( JSON.stringify( item.scan ) ) + '" data-order="' + escAttr( String( orderNumber || '' ) ) + '" data-quantity="' + escAttr( String( item.quantity ) ) + '">' +
				'<div class="ypn-vault__head"><strong>' + esc( item.name ) + '</strong> <span>' + esc( item.scan.size ) + '</span></div>' +
				( item.scan.waiting ? '<p class="ypn-vault__warn">They asked for a link they can change later. We make it once the order is paid, so the print file is ready then.</p>' :
					( item.scan.opens.length ? '<p class="ypn-vault__hint">The code opens ' + item.scan.opens.map( linkHtml ).join( ', ' ) + '</p>' : '' ) +
					( item.scan.tag ? '<p class="ypn-vault__hint">Write this on the tap chip: ' + linkHtml( item.scan.tag ) + ' <button type="button" class="ypn-more" data-ypn-scan-copy="' + escAttr( item.scan.tag ) + '">Copy</button></p>' : '' ) +
					fileHtml() ) +
				'<div class="ypn-vault__out" data-ypn-vault-out role="status"></div>' +
			'</div>';
		}
		if ( item.kit ) {
			return '<div class="ypn-vault" data-ypn-vault="' + escAttr( JSON.stringify( item.kit ) ) + '" data-order="' + escAttr( String( orderNumber || '' ) ) + '" data-quantity="' + escAttr( String( item.quantity ) ) + '">' +
				'<div class="ypn-vault__head"><strong>' + esc( item.name ) + '</strong> <span>' + esc( item.kit.size + ( item.kit.kit.words.name ? ', “' + item.kit.kit.words.name + '”' : '' ) ) + '</span></div>' +
				fileHtml() +
				'<div class="ypn-vault__out" data-ypn-vault-out role="status"></div>' +
			'</div>';
		}
		if ( ! item.vault ) {
			return '';
		}
		var pdf = item.vault.image_url && ! /\.(png|jpe?g|svg|webp)(\?|$)/i.test( item.vault.image_url );
		return '<div class="ypn-vault" data-ypn-vault="' + escAttr( JSON.stringify( item.vault ) ) + '" data-order="' + escAttr( String( orderNumber || '' ) ) + '" data-quantity="' + escAttr( String( item.quantity ) ) + '">' +
			'<div class="ypn-vault__head"><strong>' + esc( item.name ) + '</strong> <span>' + esc( ( item.vault.design ? item.vault.design + ' design, ' : '' ) + item.vault.size ) + '</span></div>' +
			( item.vault.photo ? photoHtml( item.vault.photo, orderId, item.id ) : '' ) +
			fileHtml() +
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

	/** Resolves with { blob, plates, slots, screws, tower, printer, palette }. */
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

		var order = { style: v.style, n3: v.n3, n10: v.n10, n30: v.n30, pens: v.pens, box: v.box, caddy: v.caddy, station: v.station, colors: colors, palette: palette, title: title, photo: !! v.photo };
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
				return builder.ask( 'print', order, { maxColors: v.max_colors, printer: printer() } );
			} ).then( function ( out ) {
				out.palette = palette;
				return out;
			} );
			made.then( done, done );
			return made;
		} );
	}

	/** A stacking bin: resolves with { blob, plates, slots, palette }. The file is one bin. */
	function buildBin( v, title ) {
		var colors = {}, palette = {};
		Object.keys( v.colors ).forEach( function ( part ) {
			colors[ part ] = String( v.colors[ part ].id );
			palette[ v.colors[ part ].id ] = v.colors[ part ];
		} );
		return import( cfg.art ).then( function ( mod ) {
			tools = mod;
			var builder = tools.builder( cfg.worker );
			var done = function () { builder.stop(); };
			var bin = { w: v.w, d: v.d, h: v.h, look: v.look, pattern: v.pattern };
			var made = ( ! v.name ? Promise.resolve( null ) : builder.ask( 'binArea', { bin: bin } ).then( function ( room ) {
				return tools.art( { text: v.name, area: room.area, font: cfg.font } );
			} ) ).then( function ( outlines ) {
				return builder.ask( 'binPrint', { bin: bin, name: outlines && outlines.text, colors: colors, palette: palette, title: title }, { printer: printer() } );
			} ).then( function ( out ) {
				if ( ! out.ok ) {
					throw new Error( 'this size no longer fits the plate' );
				}
				out.palette = palette;
				return out;
			} );
			made.then( done, done );
			return made;
		} );
	}

	function linkHtml( url ) {
		return '<a href="' + escAttr( url ) + '" target="_blank" rel="noopener">' + esc( url ) + '</a>';
	}

	document.addEventListener( 'click', function ( event ) {
		var button = event.target.closest( '[data-ypn-scan-copy]' );
		if ( button ) {
			navigator.clipboard.writeText( button.getAttribute( 'data-ypn-scan-copy' ) ).then( function () { button.textContent = 'Copied'; }, function () { button.textContent = 'Couldn’t copy'; } );
		}
	} );

	/** A YeffoScan stand: resolves with { blob, plates, slots, palette }. The file is one stand, with every table number the order needs. */
	function buildScan( v, title ) {
		var colors = {}, palette = {};
		Object.keys( v.colors ).forEach( function ( part ) {
			colors[ part ] = String( v.colors[ part ].id );
			palette[ v.colors[ part ].id ] = v.colors[ part ];
		} );
		// A puck without a code has no code color; nothing is drawn in it.
		colors.ink = colors.ink || colors.frame;
		return Promise.all( [ import( cfg.art ), import( cfg.scan ) ] ).then( function ( mods ) {
			var builder = mods[ 0 ].builder( cfg.worker );
			var done = function () { builder.stop(); };
			var made = mods[ 0 ].words( mods[ 1 ].texts( v.stand ), cfg.font ).then( function ( words ) {
				return builder.ask( 'scanPrint', { scan: v.stand, words: words, colors: colors, palette: palette, title: title }, { printer: printer() } );
			} ).then( function ( out ) {
				out.palette = palette;
				return out;
			} );
			made.then( done, done );
			return made;
		} );
	}

	function scanFinish( v, quantity ) {
		var s = v.stand;
		var chip = s.tap ? ' Write the address on the chip, check it with your phone, ' + ( 'tap' === s.kind ? 'and stick it inside the puck, under the top, before you glue the bottom on.' : 'menu' === s.kind ? 'and stick it in the round pocket behind side 1 before you slide that side in.' : 'and stick it in the round pocket on the back.' ) : '';
		if ( 'tap' === s.kind ) {
			return '<p>Glue the bottom into the puck.' + chip + '</p>';
		}
		if ( 'menu' === s.kind ) {
			return '<p>Slide the four sides into the tower, then the cap goes on top with the number in its slot, and the foot goes underneath.' + chip +
				( quantity > 1 && /^\d+$/.test( s.number ) ? ' <strong>The numbers for all ' + quantity + ' towers are on one plate, so print that plate once.</strong>' : '' ) + '</p>';
		}
		return '<p>The sign slides into the base.' + ( s.name ? ' Glue the name plate into the front, letters out.' : '' ) + chip + '</p>';
	}

	/** A piece from a customizable line: resolves with { blob, plates, slots, palette }. The file is one order line's piece or set. */
	function buildKit( v, title ) {
		var colors = {}, palette = {};
		Object.keys( v.colors ).forEach( function ( part ) {
			colors[ part ] = String( v.colors[ part ].id );
			palette[ v.colors[ part ].id ] = v.colors[ part ];
		} );
		return Promise.all( [ import( cfg.art ), import( cfg[ v.line ] ) ] ).then( function ( mods ) {
			var builder = mods[ 0 ].builder( cfg.worker );
			var done = function () { builder.stop(); };
			var made = mods[ 0 ].kitWords( mods[ 1 ].texts( v.kit ), cfg.fonts ).then( function ( words ) {
				return builder.ask( 'kitPrint', { line: v.line, kit: v.kit, words: words, colors: colors, titles: v.titles, palette: palette, title: title }, { printer: printer() } );
			} ).then( function ( out ) {
				out.palette = palette;
				return out;
			} );
			made.then( done, done );
			return made;
		} );
	}

	function kitFinish( v ) {
		var k = v.kit;
		var plate = k.words.name || k.icon ? ' Glue the name plate into the front, letters out.' : '';
		return '<p>' + ( {
			sign: 'The sign slides into the base. No glue.',
			price: 'Each card slides into its base. Slide the tiles for the starting prices in from the side' + ( k.rows.some( function ( r ) { return r.price; } ) ? ': ' + esc( k.rows.map( function ( r ) { return r.name + ( r.price ? ' $' + r.price : '' ); } ).join( ', ' ) ) : '' ) + '. The rest of the tiles go in a bag.',
			card: 'One piece.' + plate,
			riser: 'The steps print upside down.' + plate + ' Push the clips over the edges underneath to hold the steps together.',
			earring: 'The rack slides into the base.' + plate,
			clip: 'Glue two hooks into the pockets on the back of each tag.',
			clicker: 'Press an MX-style keyboard switch into every hole until it clicks, push the keys on in order (' + esc( k.words.name || '' ) + '), then add a 25 mm split ring.',
			spinner: 'Lay the ring down, set the middle gear in it and drop the six small gears around it, switching colors as you go. Glue on the name ring and the knob. Keep glue off the teeth.',
			flexi: 'It prints in one piece with moving joints. Bend each joint gently to free it. Press in the gills and eyes with a drop of glue.',
			buddy: 'Glue in the eyes, mouth and antenna tip. The sign stands in its holder. No glue.',
			cable: 'Glue in the snout and eyes, then put a sticky dot underneath.',
			egg: 'Glue the ring into the bottom half, and the name plate, spots and eyes into their pockets. The top presses over the ring.'
		}[ k.kind ] || '' ) + '</p>';
	}

	/** What it takes to finish a printed one: a case's screws, or the pen station's name plate. */
	function finishHtml( out, v, screws ) {
		if ( v.caddy ) {
			return '<p>One piece, nothing to put together.</p>';
		}
		if ( v.station ) {
			return v.front_text ? '<p>Glue the name plate into the front, letters out. Nothing else to put together.</p>' : '<p>Nothing to put together.</p>';
		}
		return '<p>' + Object.keys( screws ).map( function ( len ) { return screws[ len ] + ' M3x' + len + ' screws'; } ).join( ', ' ) + ' for each case.' +
				( v.plate && 'Standard' !== v.plate ? ' Print the lid and base on the ' + esc( v.plate ) + ' plate.' : '' ) +
				( v.front_text && v.colors.name && v.colors.base && v.colors.name.id !== v.colors.base.id ? ' Glue the small text plate into the front.' : '' ) +
				( v.photo ? ' The photo tile isn’t in this file: print it from HueForge, lay it in the lid face down, and click the photo back in behind it.' : '' ) +
				( out.tower ? '' : ' This case leaves no room for the color change tower, so it’s off.' ) + '</p>';
	}

	function resultHtml( out, v, quantity ) {
		var screws = {};
		( out.screws || [] ).forEach( function ( len ) { screws[ len ] = ( screws[ len ] || 0 ) + 1; } );
		var lines = out.plates.map( function ( plate ) {
			return '<li><strong>' + esc( plate.name ) + '</strong> ' + plate.colors.map( function ( id ) {
				var c = out.palette[ id ];
				return '<span class="ypn-vault__color"><i style="background:' + escAttr( c.hex ) + '"></i>' + esc( out.slots.indexOf( id ) + 1 + ' ' + c.name ) + '</span>';
			} ).join( ' ' ) + '</li>';
		} ).join( '' );
		// Anything but PLA needs the spool's own preset.
		var other = out.slots.filter( function ( id ) { return 'PLA' !== ( out.palette[ id ].material || 'PLA' ); } ).map( function ( id ) { return out.slots.indexOf( id ) + 1 + ' ' + out.palette[ id ].name + ' is ' + out.palette[ id ].material; } );
		var bins = v.look ? quantity * v.count : 0;
		var after = bins ?
			'<p>' + ( bins > 1 ? 'The file is one bin. <strong>Print every plate ' + bins + ' times.</strong> ' : '' ) + ( 'swap' === v.look ? 'Slide the panels into the frame from the top' + ( v.name ? ', name facing out' : '' ) + '. No glue.' : 'Nothing to put together.' ) + '</p>' :
			v.kit ? kitFinish( v ) : v.stand ? scanFinish( v, quantity ) : finishHtml( out, v, screws );
		return '<p>' + ( opens ? 'Opening in Bambu Studio' : 'Downloaded' ) + ', set up for the <strong>' + esc( out.printer ) + '</strong>' + ( 'H3C' === out.printer && ! printer() ? ' because it needs the bigger plate or more colors than the P1S loads' : '' ) + '. ' + ( opens ? 'There, match' : 'Open it in Bambu Studio, match' ) + ' each numbered color to its spool, and slice every plate.' + ( quantity > 1 && ! bins ? ' <strong>Print it ' + quantity + ' times.</strong>' : '' ) + '</p>' +
			'<ul>' + lines + '</ul>' +
			( other.length ? '<p class="ypn-vault__warn">' + esc( other.join( ', ' ) ) + '. In Bambu Studio, set that slot to your spool’s own preset. It never shares a plate with PLA.</p>' : '' ) +
			after;
	}

	function vaultFile( v ) {
		return ( v.caddy ? 'YeffoCaddy-' : 'YeffoVault-' ) + ( v.box || v.caddy || v.station ? v.size.replace( /[^a-z0-9]+/gi, '-' ) : v.pens ? 'quiver-pens-' + v.pens.pens + '-needles-' + v.pens.needles + '-pads-' + v.pens.pads : v.style + '-' + v.size.replace( / x (\d+) mL/g, 'x$1mL' ).replace( / \+ /g, '-' ) ) + ( v.design ? '-' + v.design.replace( /[^a-z0-9]+/gi, '-' ) : '' ) + '.3mf';
	}

	document.addEventListener( 'change', function ( event ) {
		if ( ! event.target.matches( '[data-ypn-vault-printer]' ) ) {
			return;
		}
		try {
			localStorage.setItem( 'ypVaultPrinter', event.target.value );
		} catch ( e ) {}
		// One pick for every print file on the page.
		document.querySelectorAll( '[data-ypn-vault-printer]' ).forEach( function ( select ) { select.value = event.target.value; } );
	} );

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
		var file = v.look ? 'bin-' + [ v.w, v.d, v.h ].join( 'x' ) + 'in-' + v.pattern + ( v.name ? '-' + v.name.replace( /[^a-z0-9]+/gi, '-' ) : '' ) + '.3mf' : v.stand || v.kit ? '' : vaultFile( v );
		if ( v.kit ) {
			file = ( v.slug + '-' + v.size ).replace( /[^a-z0-9]+/gi, '-' ) + '.3mf';
		}
		if ( v.stand ) {
			file = 'YeffoScan-' + v.stand.kind + ( v.stand.shape === v.stand.kind ? '' : '-' + v.stand.shape ) + '.3mf';
		}
		( v.kit ? buildKit( v, v.slug + ' ' + number + ' ' + v.size ) : v.stand ? buildScan( v, 'YeffoScan ' + number + ' ' + v.size ) : v.look ? buildBin( v, 'Stacking bin ' + number + ' ' + v.size ) : build( v, ( v.caddy ? 'YeffoCaddy ' : 'YeffoVault ' ) + number + ' ' + v.size ) ).then( function ( out ) {
			save( out.blob, ( number ? number + '-' : '' ) + file );
			outEl.innerHTML = resultHtml( out, v, parseInt( box.getAttribute( 'data-quantity' ), 10 ) || 1 );
		} ).catch( function ( error ) {
			outEl.innerHTML = '<p class="ypn-vault__warn">Couldn’t build the file: ' + esc( error.message ) + '</p>';
		} ).then( function () {
			button.disabled = false;
			button.textContent = FILE_LABEL;
		} );
	} );
}() );
