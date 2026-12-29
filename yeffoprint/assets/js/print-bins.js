/**
 * The stacking bins' page (yeffoprint-core's class-print-bins.php). Runs
 * before print-product.js and hands it the size text, price and color rules as
 * root.ypBins; print-product.js still runs the total, the summary and Add to
 * Cart. The second half draws the live bins: the same model the print file is
 * built from, in the same worker and room as the YeffoVault's (print-vault.js).
 */

( function () {
	'use strict';

	/* price() and text() repeat between() and size_text() in class-print-bins.php; tools/stacking-bins-test.php compares them. */
	var YPBins = {
		grams: function ( info, w, d, h ) {
			var g = info.grams;
			w *= 25.4; d *= 25.4; h *= 25.4;
			return g[ 0 ] + g[ 1 ] * w * d + g[ 2 ] * h * ( 2 * d + w ) + g[ 3 ] * ( w + d );
		},
		price: function ( info, bin ) {
			var prices = bin.count > 1 ? info.prices.set : info.prices.one;
			var marks = [ 's', 'm', 'l' ].map( function ( key ) { return YPBins.grams( info, info.presets[ key ][ 1 ], info.presets[ key ][ 2 ], info.presets[ key ][ 3 ] ); } );
			var grams = YPBins.grams( info, bin.w, bin.d, bin.h );
			var from = grams > marks[ 1 ] ? 1 : 0;
			var price = prices[ from ] + ( prices[ from + 1 ] - prices[ from ] ) * ( grams - marks[ from ] ) / ( marks[ from + 1 ] - marks[ from ] );
			return Math.max( prices[ 0 ], Math.ceil( price - 0.001 ) ) + ( 'swap' === bin.look ? info.two_color * bin.count : 0 );
		},
		text: function ( bin ) {
			var two = 'swap' === bin.look;
			return ( bin.count > 1 ? 'Set of ' + bin.count + ( two ? ' two-color bins' : ' bins' ) : two ? 'Two-color bin' : 'Bin' ) +
				', ' + bin.w + ' W x ' + bin.d + ' D x ' + bin.h + ' H in, ' + ( 'solid' === bin.pattern ? 'solid sides' : bin.pattern + ' pattern' );
		}
	};
	window.YPBins = YPBins;

	var root = document.getElementById( 'yp-print' );
	var box = root && root.querySelector( '[data-yp-bins]' );
	if ( ! box ) {
		return;
	}

	var info = JSON.parse( box.getAttribute( 'data-yp-bins' ) );
	var form = root.querySelector( '[data-yp-print-form]' );
	var noteEl = box.querySelector( '[data-yp-bins-note]' );
	var sides = {};
	box.querySelectorAll( '[data-yp-bin-side]' ).forEach( function ( input ) { sides[ input.getAttribute( 'data-yp-bin-side' ) ] = input; } );

	function money( amount ) {
		return '$' + amount.toFixed( 2 );
	}

	function checked( name ) {
		return box.querySelector( 'input[name="' + name + '"]:checked' ).value;
	}

	/** To the nearest quarter inch the bin can be made in. */
	function fit( side, value ) {
		var limits = info.limits[ side ];
		var steps = Math.round( ( parseFloat( value ) || limits[ 0 ] ) / info.step );
		return Math.min( limits[ 1 ], Math.max( limits[ 0 ], steps * info.step ) );
	}

	function picked() {
		return { look: checked( 'bin_look' ), pattern: checked( 'bin_pattern' ), count: parseInt( checked( 'bin_count' ), 10 ), w: fit( 'w', sides.w.value ), d: fit( 'd', sides.d.value ), h: fit( 'h', sides.h.value ) };
	}

	function isTwo() {
		return 'swap' === checked( 'bin_look' );
	}

	root.ypBins = {
		size: function () { return YPBins.text( picked() ); },
		price: function () { return YPBins.price( info, picked() ); },
		canName: isTwo,
		unused: function ( part, named ) { return 'bin' !== part && ( ! isTwo() || ( 'panelname' === part && ! named ) ); }
	};

	/** Keeps the form's own words, prices and choices in step with what's picked. */
	function sync( changed ) {
		var note = '';
		Object.keys( sides ).forEach( function ( side ) {
			var typed = parseFloat( sides[ side ].value );
			var made = fit( side, sides[ side ].value );
			if ( changed === sides[ side ] && typed !== made ) {
				var limits = info.limits[ side ];
				note = ! typed || typed < limits[ 0 ] || typed > limits[ 1 ] ?
					sides[ side ].getAttribute( 'data-label' ) + ' goes from ' + limits[ 0 ] + ' to ' + limits[ 1 ] + ' in, so we set it to ' + made + ' in.' :
					'We make bins in quarter inch steps, so we set it to ' + made + ' in.';
			}
			sides[ side ].value = made;
		} );
		noteEl.textContent = note;
		noteEl.classList.toggle( 'is-warning', !! note );

		// Patterns that only print on flat panels.
		box.querySelectorAll( 'input[name="bin_pattern"]' ).forEach( function ( input ) {
			var needs = input.getAttribute( 'data-needs' );
			input.disabled = !! needs && needs !== checked( 'bin_look' );
			input.parentNode.classList.toggle( 'is-off', input.disabled );
			if ( input.disabled && input.checked ) {
				box.querySelector( 'input[name="bin_pattern"]' ).checked = true;
			}
		} );

		var bin = picked();
		box.querySelectorAll( '[data-yp-bin-preset]' ).forEach( function ( button ) {
			var on = button.getAttribute( 'data-yp-bin-preset' ) === [ bin.w, bin.d, bin.h ].join();
			button.classList.toggle( 'is-on', on );
			button.setAttribute( 'aria-pressed', on ? 'true' : 'false' );
		} );
		var one = YPBins.price( info, Object.assign( {}, bin, { count: 1 } ) );
		var set = YPBins.price( info, Object.assign( {}, bin, { count: info.set } ) );
		box.querySelector( '[data-yp-bin-one]' ).textContent = money( one );
		box.querySelector( '[data-yp-bin-set]' ).textContent = money( set ) + ( one * info.set > set ? ', saves ' + money( one * info.set - set ) : '' );

		var addon = root.querySelector( '[data-yp-addon="front"]' );
		if ( addon ) {
			var price = info.name * bin.count;
			addon.closest( '[data-yp-addons]' ).hidden = ! isTwo();
			addon.querySelector( '[data-yp-addon-toggle]' ).setAttribute( 'data-price', price );
			addon.querySelector( 'em' ).textContent = '+' + money( price );
		}
	}

	// On the box itself, so this runs before print-product.js works out the total.
	box.addEventListener( 'change', function ( event ) { sync( event.target ); } );
	box.addEventListener( 'click', function ( event ) {
		var step = event.target.closest( '[data-yp-bin-step]' );
		var preset = event.target.closest( '[data-yp-bin-preset]' );
		if ( step ) {
			var input = step.parentNode.querySelector( 'input' );
			var side = input.getAttribute( 'data-yp-bin-side' );
			input.value = fit( side, fit( side, input.value ) + info.step * parseInt( step.getAttribute( 'data-yp-bin-step' ), 10 ) );
			input.dispatchEvent( new Event( 'change', { bubbles: true } ) );
		} else if ( preset ) {
			preset.getAttribute( 'data-yp-bin-preset' ).split( ',' ).forEach( function ( value, i ) { sides[ [ 'w', 'd', 'h' ][ i ] ].value = value; } );
			sides.w.dispatchEvent( new Event( 'change', { bubbles: true } ) );
		}
	} );
	sync();

	/* ---------- The live 3D bins ---------- */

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
	var preview = null, tools = null, builder = null, starting = null;
	var view = 'front', built = '', wanted = '', token = 0, timer = null;

	function nameText() {
		var toggle = root.querySelector( '[data-yp-addon="front"] [data-yp-addon-toggle]' );
		return isTwo() && toggle && toggle.checked ? root.querySelector( '[data-yp-front]' ).value.trim() : '';
	}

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

	function build() {
		var bin = picked(), name = nameText();
		var shape = JSON.stringify( [ bin, name ] );
		if ( ! preview || shape === wanted ) {
			return;
		}
		if ( shape === built ) {
			token++; // Back to what's showing: drop anything on its way.
			wanted = '';
			stageEl.classList.remove( 'is-loading' );
			paint();
			return;
		}
		wanted = shape;
		var mine = ++token;
		stageEl.classList.add( 'is-loading' );
		var outlines = ! name ? Promise.resolve( null ) : builder.ask( 'binArea', { bin: bin } ).then( function ( room ) {
			return tools.art( { text: name, area: room.area, font: cfg.font } );
		} ).then( function ( art ) { return art && art.text; } );
		outlines.then( function ( loops ) {
			return mine === token ? builder.ask( 'bin', { bin: bin, name: loops, count: bin.count } ) : null;
		} ).then( function ( model ) {
			if ( mine !== token ) {
				return; // The customer has changed something since.
			}
			stageEl.classList.remove( 'is-loading' );
			wanted = '';
			if ( model && model.ok ) {
				built = shape;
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
		starting = starting || Promise.all( [ import( cfg.art ), window.YPVaultPreview( stageEl.querySelector( '[data-yp-3d-canvas]' ), cfg ) ] ).then( function ( both ) {
			tools = both[ 0 ];
			builder = tools.builder( cfg.worker );
			preview = both[ 1 ];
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
		if ( event.target.closest( '[data-yp-addon="front"]' ) && ! stageEl.hidden && 'side' !== view ) {
			show( 'side' );
		}
		buildSoon( event.target.hasAttribute( 'data-yp-bin-side' ) ? 250 : 30 );
	} );
	form.addEventListener( 'input', function ( event ) {
		if ( event.target.matches( '[data-yp-front]' ) ) {
			buildSoon( 450 );
		}
	} );

	viewsEl.hidden = false;
	show( 'front' );
}() );
