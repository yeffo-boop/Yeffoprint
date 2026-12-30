/**
 * A YeffoScan stand's page (yeffoprint-core's class-print-scan.php). Runs
 * before print-product.js and hands it the size text, price, color rules and
 * the customer's words as root.ypScan. The second half draws the live stand:
 * the same model the print file is built from, in the same worker and room as
 * the YeffoVault's.
 */

( function () {
	'use strict';

	/* text() repeats size_text() and contrast() repeats contrast() in class-print-scan.php; tools/scan-stand-test.php compares them. */
	var SHAPES = { card: 'Card', arch: 'Arch', round: 'Round' };
	var YPScan = {
		text: function ( kind, shape, tap, code ) {
			if ( 'tap' === kind ) {
				return code ? 'Tap puck with scan code' : 'Tap puck';
			}
			return ( 'menu' === kind ? 'Table tower' : SHAPES[ shape ] + ' stand' ) + ( tap ? ', tap chip inside' : '' );
		},
		contrast: function ( front, ink ) {
			var light = function ( hex ) {
				return [ 0.2126, 0.7152, 0.0722 ].reduce( function ( sum, weight, i ) {
					var c = parseInt( hex.replace( '#', '' ).substr( i * 2, 2 ), 16 ) / 255;
					return sum + weight * ( c <= 0.03928 ? c / 12.92 : Math.pow( ( c + 0.055 ) / 1.055, 2.4 ) );
				}, 0 );
			};
			var a = light( front ), b = light( ink );
			return a > b ? ( a + 0.05 ) / ( b + 0.05 ) : 0;
		}
	};
	window.YPScan = YPScan;

	var root = document.getElementById( 'yp-print' );
	var box = root && root.querySelector( '[data-yp-scan]' );
	if ( ! box ) {
		return;
	}

	var info = JSON.parse( box.getAttribute( 'data-yp-scan' ) );
	var kind = info.kind;
	var form = root.querySelector( '[data-yp-print-form]' );
	var noteEl = box.querySelector( '[data-yp-scan-note]' );
	var served = { key: '', codes: [ info.sample ], sides: null, problem: '' }; // The server's last answer for the typed link or network.

	function radio( name ) {
		var input = box.querySelector( 'input[name="' + name + '"]:checked' );
		return input ? input.value : '';
	}

	function ticked( key ) {
		var input = box.querySelector( '[data-yp-scan-tick="' + key + '"]' );
		return !! input && input.checked;
	}

	function field( key ) {
		var input = box.querySelector( '[data-yp-scan-field="' + key + '"]' );
		return input ? input.value : '';
	}

	function shape() {
		return radio( 'scan_shape' ) || kind;
	}

	function hasTap() {
		return 'tap' === kind || ticked( 'tap' );
	}

	function hasCode() {
		return 'tap' !== kind || 'code' === radio( 'scan_top' );
	}

	function size() {
		return YPScan.text( kind, shape(), hasTap(), hasCode() );
	}

	/** What the cart gets: the raw fields clean() in class-print-scan.php reads. */
	function fields() {
		var out = {};
		[ 'link', 'head', 'sub', 'foot', 'name', 'top', 'number', 'ssid', 'pass' ].forEach( function ( key ) { out[ key ] = field( key ); } );
		out.icon = radio( 'scan_icon' );
		out.change = ticked( 'change' );
		out.show = ticked( 'show' );
		if ( 'menu' === kind ) {
			out.sides = [ 0, 1, 2, 3 ].map( function ( i ) {
				return { link: field( 'side' + i + 'link' ), head: field( 'side' + i + 'head' ), sub: field( 'side' + i + 'sub' ) };
			} );
		}
		return out;
	}

	function color( part ) {
		var slot = root.querySelector( '[data-yp-part="' + part + '"]' );
		return slot ? slot.querySelector( 'input[type="radio"]:checked' ) : null;
	}

	function partName( part ) {
		return root.querySelector( '[data-yp-part="' + part + '"] .yp-print-slot__label strong' ).textContent;
	}

	/** The same checks as colors_error() in class-print-scan.php, while they pick. */
	function colorProblem() {
		var front = color( 'front' ), ink = color( 'ink' );
		if ( hasCode() && front && ink && YPScan.contrast( front.getAttribute( 'data-hex' ), ink.getAttribute( 'data-hex' ) ) < info.contrast ) {
			return 'Phones may not read a code in those colors. Pick a lighter ' + partName( 'front' ) + ' or a darker ' + partName( 'ink' ) + '.';
		}
		var clash = ( -1 !== [ 'pay', 'menu', 'tap' ].indexOf( kind ) ? [ [ 'front', 'frame' ], [ 'accent', 'frame' ] ] : [ [ 'accent', 'front' ] ] ).filter( function ( pair ) {
			return color( pair[ 0 ] ) && color( pair[ 1 ] ) && color( pair[ 0 ] ).value === color( pair[ 1 ] ).value;
		} )[ 0 ];
		return clash ? partName( clash[ 0 ] ) + ' and ' + partName( clash[ 1 ] ) + ' are the same color, so part of your stand wouldn’t show. Pick another color for one of them.' : '';
	}

	root.ypScan = {
		size: size,
		price: function () { return info.price + ( 'tap' !== kind && hasTap() ? info.tap : 0 ); },
		canName: function () { return false; },
		unused: function ( part ) { return 'ink' === part && ! hasCode(); },
		problem: colorProblem,
		fields: fields
	};

	/** Notes under the form: the colors first, then a link that needs fixing once they've typed one. */
	function note() {
		var typed = 'wifi' === kind ? field( 'ssid' ) && field( 'pass' ) : Array.prototype.some.call( box.querySelectorAll( '[data-yp-scan-field$="link"]' ), function ( input ) { return input.value.trim(); } );
		var text = colorProblem() || ( typed && served.key === asked() ? served.problem : '' );
		noteEl.textContent = text;
		noteEl.classList.toggle( 'is-warning', !! text );
		if ( 'wifi' === kind ) {
			// The network takes that line's place.
			box.querySelector( '[data-yp-scan-field="foot"]' ).parentNode.hidden = ticked( 'show' );
		}
		box.querySelectorAll( '[data-yp-scan-side]' ).forEach( function ( el ) {
			var i = el.getAttribute( 'data-yp-scan-side' );
			el.textContent = field( 'side' + i + 'head' ) || ( field( 'side' + i + 'link' ) ? field( 'side' + i + 'link' ) : 'Repeats the others' );
		} );
	}

	/** Everything the codes depend on. */
	function asked() {
		var f = fields();
		return JSON.stringify( [ size(), f.change, f.link, f.ssid, f.pass, f.sides ] );
	}

	var asking = null;

	/** The real codes for the typed links, from the server: it draws the printed ones too. */
	function codes() {
		var key = asked();
		if ( served.key === key ) {
			return Promise.resolve( served );
		}
		if ( asking && asking.key === key ) {
			return asking.done;
		}
		var done = fetch( window.yeffoprintPrint.restUrl + 'prints/scan-code', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json', 'X-WP-Nonce': window.yeffoprintPrint.nonce },
			body: JSON.stringify( { kind: kind, size: size(), scan: fields() } )
		} ).then( function ( response ) {
			return response.ok ? response.json() : Promise.reject( new Error( 'no codes' ) );
		} ).then( function ( data ) {
			served = { key: key, codes: data.codes, sides: data.sides, problem: data.problem };
			note();
			return served;
		} ).catch( function () {
			// The picture keeps a sample code; Add to Cart checks the link anyway.
			return { key: '', codes: [ info.sample ], sides: null, problem: '' };
		} );
		asking = { key: key, done: done };
		return done;
	}

	form.addEventListener( 'change', note );
	form.addEventListener( 'input', note );
	note();

	/* ---------- The live 3D stand ---------- */

	var cfg = window.yeffoprintVault;
	var stageEl = root.querySelector( '[data-yp-3d]' );
	try {
		if ( ! cfg || ! stageEl || ! document.createElement( 'canvas' ).getContext( 'webgl2' ) ) {
			return;
		}
	} catch ( e ) {
		return;
	}

	var mediaEl = root.querySelector( '.yp-print__media' );
	var viewsEl = root.querySelector( '[data-yp-3d-views]' );
	var viewButtons = Array.prototype.slice.call( root.querySelectorAll( '[data-yp-3d-view]' ) );
	var badgeEl = stageEl.querySelector( '[data-yp-3d-badge]' );
	var preview = null, tools = null, stand = null, builder = null, starting = null;
	var view = viewButtons[ 0 ].getAttribute( 'data-yp-3d-view' ), built = '', wanted = '', token = 0, timer = null;

	function paint() {
		var colors = {};
		root.querySelectorAll( '[data-yp-part]' ).forEach( function ( slot ) {
			var input = slot.querySelector( 'input[type="radio"]:checked' );
			if ( input ) {
				colors[ slot.getAttribute( 'data-yp-part' ) ] = { name: input.getAttribute( 'data-name' ), hex: input.getAttribute( 'data-hex' ), finish: input.getAttribute( 'data-finish' ) };
			}
		} );
		preview.colors( colors );
	}

	/** The stand the way scan-stand.js takes it. */
	function spec( made ) {
		var f = fields();
		var trim = function ( text ) { return ( text || '' ).trim(); };
		return {
			kind: kind, shape: shape(), tap: hasTap(), code: hasCode(), count: 1,
			head: trim( f.head ), sub: trim( f.sub ), foot: trim( f.foot ), name: trim( f.name ), icon: f.icon,
			net: f.show ? [ trim( f.ssid ) || 'Your network', f.pass ] : [ '', '' ],
			sides: made.sides && made.sides.length ? made.sides : [ { head: trim( field( 'side0head' ) ), sub: trim( field( 'side0sub' ) ), code: 0 } ],
			top: trim( f.top ), number: trim( f.number ), codes: made.codes
		};
	}

	function build() {
		var want = JSON.stringify( [ size(), fields() ] );
		if ( ! preview || want === wanted ) {
			return;
		}
		if ( want === built ) {
			token++; // Back to what's showing: drop anything on its way.
			wanted = '';
			stageEl.classList.remove( 'is-loading' );
			paint();
			return;
		}
		wanted = want;
		var mine = ++token;
		stageEl.classList.add( 'is-loading' );
		codes().then( function ( made ) {
			var order = { scan: spec( made ) };
			return mine === token ? tools.words( stand.texts( order.scan ), cfg.font ).then( function ( words ) {
				order.words = words;
				return mine === token ? builder.ask( 'scan', order ) : null;
			} ) : null;
		} ).then( function ( model ) {
			if ( mine !== token ) {
				return; // The customer has changed something since.
			}
			stageEl.classList.remove( 'is-loading' );
			wanted = '';
			if ( model && model.ok ) {
				built = want;
				preview.model( model );
				paint();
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

	function start() {
		starting = starting || Promise.all( [ import( cfg.art ), import( cfg.scan ), window.YPVaultPreview( stageEl.querySelector( '[data-yp-3d-canvas]' ), cfg ) ] ).then( function ( all ) {
			tools = all[ 0 ];
			stand = all[ 1 ];
			builder = tools.builder( cfg.worker );
			preview = all[ 2 ];
		} );
		return starting;
	}

	function show( next ) {
		var is3d = 'photo' !== next;
		mediaEl.classList.toggle( 'is-3d', is3d );
		stageEl.hidden = ! is3d;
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
		view = next;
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
		badgeEl.textContent = text;
		clearTimeout( flash.t );
		flash.t = setTimeout( function () { badgeEl.textContent = badgeEl.getAttribute( 'data-default' ); }, 1800 );
	}

	form.addEventListener( 'change', function ( event ) {
		var slot = event.target.closest( '[data-yp-part]' );
		if ( slot ) {
			flash( slot.querySelector( '.yp-print-slot__label strong' ).textContent + ': ' + ( event.target.getAttribute( 'data-name' ) || '' ) );
		}
		buildSoon( 30 );
	} );
	form.addEventListener( 'input', function ( event ) {
		if ( event.target.hasAttribute( 'data-yp-scan-field' ) ) {
			buildSoon( 500 );
		}
	} );

	viewsEl.hidden = false;
	show( view );
}() );
