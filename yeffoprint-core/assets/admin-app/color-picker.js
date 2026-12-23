/**
 * The dashboard's color picker for a label's colors, used wherever staff
 * set them: Create Order's template labels, and Edit labels, Change
 * template and Production view on an order.
 *
 * Direct request: "I need a better color chooser in my admin screen when
 * im picking colors for people's orders. I just have a dropdown with a
 * few choices". Offers what the customer's own designer does (every Label
 * Color plus any color) and a typed code, a screen color dropper,
 * colors used lately and "use on every label".
 *
 * html() returns a hidden input carrying the hex, which the form reads
 * like any other field, and the button that opens the one shared panel.
 * Picks fire `input` as they happen and `change` once settled. Code that
 * sets the hidden input itself calls sync() to redraw the button.
 */
( function () {
	'use strict';

	var RECENT_KEY = 'ypRecentColors';
	var RECENT_MAX = 8;

	var pop    = null; // The open panel.
	var holder = null; // The picker it belongs to.
	var hsv    = { h: 0, s: 0, v: 0 };
	var dirty  = false; // Changed since the last `change` event.

	function esc( value ) {
		return String( null === value || undefined === value ? '' : value )
			.replace( /&/g, '&amp;' ).replace( /</g, '&lt;' ).replace( />/g, '&gt;' ).replace( /"/g, '&quot;' ).replace( /'/g, '&#39;' );
	}

	/* ---------- Colors ---------- */

	/** "#1b2a4a", "1B2A4A", "#abc" or "rgb(27, 42, 74)" as "#1B2A4A"; '' when it isn't a color. */
	function parse( text ) {
		var value = String( text || '' ).trim();
		var hex   = value.match( /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i );
		if ( hex ) {
			var digits = 3 === hex[ 1 ].length ? hex[ 1 ].replace( /./g, '$&$&' ) : hex[ 1 ];
			return '#' + digits.toUpperCase();
		}
		var rgb = value.match( /^(?:rgb)?\s*\(?\s*(\d{1,3})\s*[, ]\s*(\d{1,3})\s*[, ]\s*(\d{1,3})\s*\)?$/i );
		if ( rgb && rgb.slice( 1 ).every( function ( n ) { return Number( n ) <= 255; } ) ) {
			return toHex( rgb.slice( 1 ).map( Number ) );
		}
		return '';
	}

	function toHex( rgb ) {
		return '#' + rgb.map( function ( n ) { return ( '0' + Math.round( n ).toString( 16 ) ).slice( -2 ); } ).join( '' ).toUpperCase();
	}

	function hexToHsv( hex ) {
		var n   = parseInt( hex.slice( 1 ), 16 );
		var r   = ( n >> 16 ) / 255;
		var g   = ( ( n >> 8 ) & 255 ) / 255;
		var b   = ( n & 255 ) / 255;
		var max = Math.max( r, g, b );
		var d   = max - Math.min( r, g, b );
		var h   = 0;
		if ( d ) {
			h = max === r ? ( ( g - b ) / d + 6 ) % 6 : ( max === g ? ( b - r ) / d + 2 : ( r - g ) / d + 4 );
		}
		return { h: h * 60, s: max ? d / max : 0, v: max };
	}

	function hsvToHex( color ) {
		return toHex( [ 5, 3, 1 ].map( function ( offset ) {
			var k = ( offset + color.h / 60 ) % 6;
			return 255 * ( color.v - color.v * color.s * Math.max( 0, Math.min( k, 4 - k, 1 ) ) );
		} ) );
	}

	function same( a, b ) {
		return String( a || '' ).toUpperCase() === String( b || '' ).toUpperCase();
	}

	/* ---------- The field ---------- */

	/**
	 * @param {Object} o attrs (raw attributes for the hidden input), label,
	 *   value, options [ { hex, name } ], original (the design's own color,
	 *   which a blank value prints as), group (pickers sharing it can all be
	 *   set at once).
	 */
	function html( o ) {
		return '<div class="yp-cp" data-yp-cp data-cp-label="' + esc( o.label ) + '" data-cp-original="' + esc( parse( o.original ) ) + '"' +
				( o.group ? ' data-cp-group="' + esc( o.group ) + '"' : '' ) +
				' data-cp-options="' + esc( JSON.stringify( ( o.options || [] ).map( function ( c ) { return [ c.hex, c.name ]; } ) ) ) + '">' +
			'<input type="hidden" ' + ( o.attrs || '' ) + ' value="' + esc( o.value ) + '">' +
			'<button type="button" class="yp-cp__btn" aria-haspopup="dialog" aria-expanded="false">' + faceHtml( o.value, o.original, o.options || [], o.label ) + '</button>' +
		'</div>';
	}

	function nameOf( hex, options ) {
		var match = options.filter( function ( c ) { return same( c.hex, hex ); } )[ 0 ];
		return match ? match.name : '';
	}

	function faceHtml( value, original, options, label ) {
		var hex  = parse( value ) || parse( original );
		var name = nameOf( hex, options ) || ( hex && same( hex, original ) ? 'Design’s own' : '' );
		return '<i class="yp-cp__dot"' + ( hex ? ' style="background:' + hex + '"' : '' ) + '></i>' +
			'<span class="screen-reader-text">' + esc( label ) + ': </span>' +
			'<span class="yp-cp__name">' + esc( name || hex || 'Choose' ) + '</span>';
	}

	function optionsOf( el ) {
		return JSON.parse( el.getAttribute( 'data-cp-options' ) || '[]' ).map( function ( c ) { return { hex: c[ 0 ], name: c[ 1 ] }; } );
	}

	function inputOf( el ) {
		return el.querySelector( 'input[type="hidden"]' );
	}

	function originalOf( el ) {
		return el.getAttribute( 'data-cp-original' ) || '';
	}

	function hexOf( el ) {
		return parse( inputOf( el ).value ) || originalOf( el );
	}

	function redraw( el ) {
		el.querySelector( '.yp-cp__btn' ).innerHTML = faceHtml( inputOf( el ).value, originalOf( el ), optionsOf( el ), el.getAttribute( 'data-cp-label' ) );
	}

	/** Redraws every picker button inside root from its hidden input. */
	function sync( root ) {
		root.querySelectorAll( '[data-yp-cp]' ).forEach( redraw );
	}

	function fire( el, type ) {
		inputOf( el ).dispatchEvent( new Event( type, { bubbles: true } ) );
	}

	/* ---------- Colors used lately ---------- */

	function recent() {
		try {
			var list = JSON.parse( window.localStorage.getItem( RECENT_KEY ) || '[]' );
			return Array.isArray( list ) ? list.map( parse ).filter( Boolean ) : [];
		} catch ( e ) {
			return [];
		}
	}

	function remember( hex ) {
		try {
			window.localStorage.setItem( RECENT_KEY, JSON.stringify( [ hex ].concat( recent().filter( function ( c ) { return ! same( c, hex ); } ) ).slice( 0, RECENT_MAX ) ) );
		} catch ( e ) {
			// Storage is off: only the "used lately" row is lost.
		}
	}

	/** Colors already on this form, then ones used on earlier orders; the standard ones have their own row. */
	function otherColors( el, options ) {
		var onForm = Array.prototype.map.call( document.querySelectorAll( '[data-yp-cp]' ), hexOf );
		return onForm.concat( recent() ).filter( function ( hex, i, all ) {
			return hex && all.indexOf( hex ) === i && ! nameOf( hex, options ) && ! same( hex, originalOf( el ) );
		} ).slice( 0, 12 );
	}

	/* ---------- The panel ---------- */

	function swatchHtml( hex, name ) {
		return '<button type="button" class="yp-cp-sw" data-cp-hex="' + esc( hex ) + '" title="' + esc( name === hex ? hex : name + ' ' + hex ) + '" aria-label="' + esc( name ) + '" style="background:' + esc( hex ) + '"></button>';
	}

	function rowHtml( title, swatches ) {
		return swatches ? '<div class="yp-cp-pop__row"><span class="yp-cp-pop__h">' + esc( title ) + '</span><div class="yp-cp-pop__sws">' + swatches + '</div></div>' : '';
	}

	function peers( el ) {
		var group = el.getAttribute( 'data-cp-group' );
		return group ? Array.prototype.filter.call( document.querySelectorAll( '[data-yp-cp]' ), function ( other ) {
			return other !== el && other.getAttribute( 'data-cp-group' ) === group;
		} ) : [];
	}

	function open( el ) {
		close();
		holder = el;
		dirty  = false;

		var options  = optionsOf( el );
		var original = originalOf( el );
		var label    = el.getAttribute( 'data-cp-label' );

		pop = document.createElement( 'div' );
		pop.className = 'yp-cp-pop';
		pop.setAttribute( 'role', 'dialog' );
		pop.setAttribute( 'aria-label', label + ' color' );
		pop.innerHTML =
			'<div class="yp-cp-pop__top"><b>' + esc( label ) + '</b><button type="button" class="yp-cp-pop__x" data-cp-close aria-label="Close">&times;</button></div>' +
			rowHtml( 'Standard colors', options.map( function ( c ) { return swatchHtml( c.hex, c.name ); } ).join( '' ) ) +
			rowHtml( 'Design’s own color', original && ! nameOf( original, options ) ? swatchHtml( original, 'Design’s own' ) : '' ) +
			rowHtml( 'On this form and used lately', otherColors( el, options ).map( function ( hex ) { return swatchHtml( hex, hex ); } ).join( '' ) ) +
			'<div class="yp-cp-pop__row"><span class="yp-cp-pop__h">Any color</span>' +
				'<div class="yp-cp-sv" data-cp-sv tabindex="0" role="slider" aria-label="Shade: left and right for how strong, up and down for how light"><i></i></div>' +
				'<input type="range" class="yp-cp-hue" data-cp-hue min="0" max="359" step="1" aria-label="Hue">' +
				'<div class="yp-cp-pop__code"><i class="yp-cp__dot" data-cp-now></i>' +
					'<input type="text" data-cp-code autocomplete="off" autocapitalize="characters" spellcheck="false" aria-label="Color code" placeholder="#1B2A4A">' +
					( window.EyeDropper ? '<button type="button" class="yp-cp-pop__btn" data-cp-drop title="Click any spot on your screen, like the customer’s logo, to use its color">Pick from screen</button>' : '' ) +
				'</div>' +
				'<p class="yp-cp-pop__bad" data-cp-bad role="alert" hidden>That isn’t a color code. Try one like #1B2A4A.</p>' +
			'</div>' +
			'<div class="yp-cp-pop__acts">' +
				( peers( el ).length ? '<button type="button" class="yp-cp-pop__btn" data-cp-all>Use on every label</button>' : '' ) +
				'<button type="button" class="yp-cp-pop__btn yp-cp-pop__btn--done" data-cp-close>Done</button>' +
			'</div>';
		document.body.appendChild( pop );
		el.querySelector( '.yp-cp__btn' ).setAttribute( 'aria-expanded', 'true' );

		hsv = hexToHsv( hexOf( el ) || '#000000' );
		show();
		place();
		wire();
		( pop.querySelector( '.yp-cp-sw.is-on' ) || pop.querySelector( '.yp-cp-sw' ) || pop.querySelector( '[data-cp-sv]' ) ).focus( { preventScroll: true } );
	}

	function close( returnFocus ) {
		if ( ! pop ) {
			return;
		}
		settle();
		var button = holder.querySelector( '.yp-cp__btn' );
		button.setAttribute( 'aria-expanded', 'false' );
		pop.remove();
		pop    = null;
		holder = null;
		if ( returnFocus && button.isConnected ) {
			button.focus( { preventScroll: true } );
		}
	}

	/** Below the button, above it when there's no room, always on screen. Phones get a sheet along the bottom (CSS). */
	function place() {
		var at     = holder.querySelector( '.yp-cp__btn' ).getBoundingClientRect();
		var height = pop.offsetHeight;
		var top    = at.bottom + 6;
		if ( top + height > window.innerHeight - 8 ) {
			top = at.top - height - 6 >= 8 ? at.top - height - 6 : window.innerHeight - height - 8;
		}
		pop.style.top  = Math.max( 8, top ) + 'px';
		pop.style.left = Math.max( 8, Math.min( at.left, document.documentElement.clientWidth - pop.offsetWidth - 8 ) ) + 'px';
	}

	/** Draws the panel's controls from the current color. */
	function show( skipCode ) {
		var hex  = hexOf( holder );
		var sv   = pop.querySelector( '[data-cp-sv]' );
		var knob = sv.querySelector( 'i' );
		var code = pop.querySelector( '[data-cp-code]' );
		sv.style.backgroundColor = hsvToHex( { h: hsv.h, s: 1, v: 1 } );
		knob.style.left       = hsv.s * 100 + '%';
		knob.style.top        = ( 1 - hsv.v ) * 100 + '%';
		knob.style.background = hex;
		sv.setAttribute( 'aria-valuenow', Math.round( hsv.v * 100 ) );
		sv.setAttribute( 'aria-valuetext', hex );
		pop.querySelector( '[data-cp-hue]' ).value = Math.round( hsv.h ) % 360;
		pop.querySelector( '[data-cp-now]' ).style.background = hex;
		if ( ! skipCode ) {
			code.value = hex;
		}
		pop.querySelector( '[data-cp-bad]' ).hidden = true;
		pop.querySelectorAll( '[data-cp-hex]' ).forEach( function ( swatch ) {
			var on = same( swatch.getAttribute( 'data-cp-hex' ), hex );
			swatch.classList.toggle( 'is-on', on );
			swatch.setAttribute( 'aria-pressed', on ? 'true' : 'false' );
		} );
	}

	/** Puts a color on the field. keepHsv: it came from the square or hue bar, whose own spot must not jump. */
	function pick( hex, keepHsv, skipCode ) {
		if ( ! holder.isConnected ) {
			close();
			return;
		}
		if ( ! keepHsv ) {
			hsv = hexToHsv( hex );
		}
		if ( ! same( inputOf( holder ).value, hex ) ) {
			inputOf( holder ).value = hex;
			dirty = true;
			redraw( holder );
			fire( holder, 'input' );
		}
		show( skipCode );
	}

	/** The pick is final: tell the form, and keep a custom color for next time. */
	function settle() {
		if ( ! dirty ) {
			return;
		}
		dirty = false;
		var hex = hexOf( holder );
		if ( hex && ! nameOf( hex, optionsOf( holder ) ) && ! same( hex, originalOf( holder ) ) ) {
			remember( hex );
		}
		fire( holder, 'change' );
	}

	function useOnAll( button ) {
		var hex = hexOf( holder );
		peers( holder ).forEach( function ( other ) {
			if ( ! same( inputOf( other ).value, hex ) ) {
				inputOf( other ).value = hex;
				redraw( other );
				fire( other, 'input' );
				fire( other, 'change' );
			}
		} );
		button.textContent = '\u2713 On every label';
	}

	function wire() {
		var sv   = pop.querySelector( '[data-cp-sv]' );
		var hue  = pop.querySelector( '[data-cp-hue]' );
		var code = pop.querySelector( '[data-cp-code]' );

		pop.addEventListener( 'click', function ( event ) {
			var swatch = event.target.closest( '[data-cp-hex]' );
			if ( swatch ) {
				pick( parse( swatch.getAttribute( 'data-cp-hex' ) ) );
				return;
			}
			if ( event.target.closest( '[data-cp-close]' ) ) {
				close( true );
				return;
			}
			var all = event.target.closest( '[data-cp-all]' );
			if ( all ) {
				useOnAll( all );
				return;
			}
			if ( event.target.closest( '[data-cp-drop]' ) ) {
				var forHolder = holder;
				new window.EyeDropper().open().then( function ( result ) {
					var hex = parse( result.sRGBHex );
					if ( hex && holder === forHolder ) {
						pick( hex );
					}
				} ).catch( function () {} ); // Esc: nothing picked.
			}
		} );

		function fromPointer( event ) {
			var box = sv.getBoundingClientRect();
			hsv.s = Math.max( 0, Math.min( 1, ( event.clientX - box.left ) / box.width ) );
			hsv.v = 1 - Math.max( 0, Math.min( 1, ( event.clientY - box.top ) / box.height ) );
			pick( hsvToHex( hsv ), true );
		}
		sv.addEventListener( 'pointerdown', function ( event ) {
			sv.setPointerCapture( event.pointerId );
			fromPointer( event );
		} );
		sv.addEventListener( 'pointermove', function ( event ) {
			if ( sv.hasPointerCapture( event.pointerId ) ) {
				fromPointer( event );
			}
		} );
		sv.addEventListener( 'keydown', function ( event ) {
			var step = { ArrowLeft: [ -1, 0 ], ArrowRight: [ 1, 0 ], ArrowUp: [ 0, 1 ], ArrowDown: [ 0, -1 ] }[ event.key ];
			if ( ! step ) {
				return;
			}
			event.preventDefault();
			hsv.s = Math.max( 0, Math.min( 1, hsv.s + step[ 0 ] * 0.02 ) );
			hsv.v = Math.max( 0, Math.min( 1, hsv.v + step[ 1 ] * 0.02 ) );
			pick( hsvToHex( hsv ), true );
		} );
		hue.addEventListener( 'input', function () {
			hsv.h = Number( hue.value );
			pick( hsvToHex( hsv ), true );
		} );

		code.addEventListener( 'focus', function () { code.select(); } );
		code.addEventListener( 'input', function () {
			// Six digits (or rgb) apply as typed or pasted; "abc" waits for Enter, it may be the start of six.
			var hex = parse( code.value );
			if ( hex && ! /^#?[0-9a-f]{3}$/i.test( code.value.trim() ) ) {
				pick( hex, false, true );
			}
		} );
		code.addEventListener( 'change', function () {
			if ( ! pop ) {
				return;
			}
			var hex = parse( code.value );
			if ( hex ) {
				pick( hex );
			} else {
				pop.querySelector( '[data-cp-bad]' ).hidden = false;
			}
		} );
	}

	/* ---------- Page-wide: one set of listeners for every picker, however often a screen redraws ---------- */

	document.addEventListener( 'click', function ( event ) {
		var button = event.target.closest && event.target.closest( '.yp-cp__btn' );
		if ( ! button ) {
			return;
		}
		var el = button.closest( '[data-yp-cp]' );
		if ( el === holder ) {
			close( true );
		} else {
			open( el );
		}
	} );

	document.addEventListener( 'pointerdown', function ( event ) {
		if ( pop && ! pop.contains( event.target ) && ! holder.contains( event.target ) ) {
			close();
		}
	}, true );

	document.addEventListener( 'keydown', function ( event ) {
		if ( ! pop ) {
			return;
		}
		if ( 'Escape' === event.key ) {
			// Only the panel closes, not the window under it.
			event.preventDefault();
			event.stopPropagation();
			close( true );
		} else if ( 'Enter' === event.key && event.target.matches && event.target.matches( '[data-cp-code]' ) ) {
			event.preventDefault();
			var hex = parse( event.target.value );
			if ( hex ) {
				pick( hex );
				close( true );
			} else {
				pop.querySelector( '[data-cp-bad]' ).hidden = false;
			}
		} else if ( 'Tab' === event.key && pop.contains( event.target ) ) {
			// The panel sits at the end of the page, so Tab stays inside it until it's closed.
			var stops = pop.querySelectorAll( 'button, input, [tabindex]' );
			var edge  = event.shiftKey ? stops[ 0 ] : stops[ stops.length - 1 ];
			if ( event.target === edge ) {
				event.preventDefault();
				stops[ event.shiftKey ? stops.length - 1 : 0 ].focus();
			}
		}
	}, true );

	// The page under the panel moved: follow the button, or go when it's gone.
	function follow( event ) {
		if ( ! pop || ( event && event.target instanceof Node && pop.contains( event.target ) ) ) {
			return;
		}
		if ( holder.isConnected ) {
			place();
		} else {
			close();
		}
	}
	window.addEventListener( 'scroll', follow, true );
	window.addEventListener( 'resize', follow );
	window.addEventListener( 'hashchange', function () { close(); } );

	window.YPColorPicker = { html: html, sync: sync };
}() );
