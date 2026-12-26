/**
 * Keeps a label readable in a brand's colors (Brand Studio).
 *
 * A brand sets only a template's background, text and first accent. The
 * template's other colors stay, so brand white text could land on a white
 * band, or a burgundy strength on a navy background. fit() reads from the
 * drawing which color sits on which, and where text would be hard to read
 * it changes as few colors as it can: the template's own extra colors
 * first, the brand's text or accent only when nothing else helps, the
 * background never.
 *
 *   YPLabelColors.fit( schema, colors, brandParts ) -> { part: hex }
 *
 * schema     = templates/{id}/configurator payload
 * colors     = { part: hex } for every color part, brand already put in
 * brandParts = the parts the brand set, e.g. [ 'bg', 'text', 'accent' ]
 *
 * Used by brand-set-art.js and the theme's configurator.js. A color
 * nothing is wrong with is returned as it came.
 */
( function () {
	'use strict';

	var INK = '#161B2C';
	var WHITE = '#FFFFFF';
	var SHAPES = 'rect,path,circle,ellipse,polygon';
	var known = window.WeakMap ? new WeakMap() : null;

	/* ---------- Colors ---------- */

	function rgb( hex ) {
		return [ 1, 3, 5 ].map( function ( i ) { return parseInt( hex.slice( i, i + 2 ), 16 ); } );
	}

	function hexOf( list ) {
		return '#' + list.map( function ( n ) { return ( '0' + Math.round( n ).toString( 16 ) ).slice( -2 ); } ).join( '' ).toUpperCase();
	}

	function mix( a, b, share ) {
		var x = rgb( a ), y = rgb( b );
		return hexOf( x.map( function ( n, i ) { return n + ( y[ i ] - n ) * share; } ) );
	}

	/** WCAG relative luminance. */
	function light( hex ) {
		var c = rgb( hex ).map( function ( n ) {
			n /= 255;
			return n <= 0.03928 ? n / 12.92 : Math.pow( ( n + 0.055 ) / 1.055, 2.4 );
		} );
		return 0.2126 * c[ 0 ] + 0.7152 * c[ 1 ] + 0.0722 * c[ 2 ];
	}

	/** WCAG contrast, 1 (same) to 21 (black on white). */
	function contrast( a, b ) {
		var x = light( a ), y = light( b );
		return ( Math.max( x, y ) + 0.05 ) / ( Math.min( x, y ) + 0.05 );
	}

	/* ---------- Which color sits on which ---------- */

	/*
	 * What lies under a piece of text is written bottom to top as
	 * "color@opacity" layers, e.g. "bg@1 #FFFFFF@0.55" for a white sheen
	 * over the background. A color is a part key or a fixed hex.
	 */

	/** "rgb(…)" as a part key (its marker color) or a hex; '' for none. */
	function paint( value, parts ) {
		var m = /^rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?/.exec( value || '' );
		if ( ! m || '0' === m[ 4 ] ) { return ''; }
		if ( '2' === m[ 2 ] && '253' === m[ 3 ] && parts[ m[ 1 ] - 1 ] ) { return parts[ m[ 1 ] - 1 ]; }
		return hexOf( [ +m[ 1 ], +m[ 2 ], +m[ 3 ] ] );
	}

	/** A gradient's [ color, opacity ] at a point (`at` runs 0 to 1 across the shape's box). */
	function gradientAt( def, point, at, parts ) {
		var stops = Array.prototype.map.call( def.querySelectorAll( 'stop' ), function ( stop ) {
			var s = window.getComputedStyle( stop );
			return { at: stop.offset.baseVal, color: paint( s.stopColor, parts ), alpha: parseFloat( s.stopOpacity ) };
		} ).filter( function ( s ) { return s.color; } );
		if ( ! stops.length ) { return null; }
		var p = 'userSpaceOnUse' === def.getAttribute( 'gradientUnits' ) ? point : at;
		var n = function ( name, usual ) {
			var v = def.getAttribute( name );
			return null === v ? usual : parseFloat( v ) / ( /%$/.test( v ) ? 100 : 1 );
		};
		var t;
		if ( 'radialgradient' === def.tagName.toLowerCase() ) {
			t = Math.sqrt( Math.pow( p.x - n( 'cx', 0.5 ), 2 ) + Math.pow( p.y - n( 'cy', 0.5 ), 2 ) ) / ( n( 'r', 0.5 ) || 1 );
		} else {
			var x1 = n( 'x1', 0 ), y1 = n( 'y1', 0 ), dx = n( 'x2', 1 ) - x1, dy = n( 'y2', 0 ) - y1;
			t = ( ( p.x - x1 ) * dx + ( p.y - y1 ) * dy ) / ( dx * dx + dy * dy || 1 );
		}
		var from = stops[ 0 ], to = stops[ stops.length - 1 ];
		stops.forEach( function ( s ) {
			if ( s.at <= t && s.at >= from.at ) { from = s; }
		} );
		stops.slice().reverse().forEach( function ( s ) {
			if ( s.at >= t && s.at <= to.at ) { to = s; }
		} );
		var share = to.at > from.at ? Math.min( 1, Math.max( 0, ( t - from.at ) / ( to.at - from.at ) ) ) : 0;
		var fixed = '#' === from.color.charAt( 0 ) && '#' === to.color.charAt( 0 );
		return [ fixed ? mix( from.color, to.color, share ) : ( share < 0.5 ? from : to ).color, from.alpha + ( to.alpha - from.alpha ) * share ];
	}

	/** Reads one drawing. Adds an "ink|layers under it" entry to `found` for each, true when the ink is words. */
	function readDrawing( host, payload, parts, values, found ) {
		var markers = {};
		parts.forEach( function ( key, i ) { markers[ key ] = 'rgb(' + ( i + 1 ) + ', 2, 253)'; } );
		var label = window.YPLabelSvg.mount( host, payload, { colors: markers, values: values } );
		if ( ! label ) { return; }
		var svg = label.svg;
		var frame = svg.getBoundingClientRect();
		var under = []; // Filled shapes so far, in drawing order.

		Array.prototype.forEach.call( svg.querySelectorAll( SHAPES + ',text,use,line' ), function ( el ) {
			if ( el.closest( 'defs,clipPath,mask,symbol,pattern,marker' ) || el.hasAttribute( 'data-yp-box' ) || el.hasAttribute( 'data-flow' ) ) { return; }
			var box = el.getBoundingClientRect();
			var css = window.getComputedStyle( el );
			if ( ( ! box.width && ! box.height ) || 'none' === css.display ) { return; }
			var tag = el.tagName.toLowerCase();
			var veil = parseFloat( css.fillOpacity );
			for ( var up = el; up && up !== svg; up = up.parentNode ) {
				if ( ! up.hasAttribute( 'data-yp-slot' ) ) { veil *= parseFloat( window.getComputedStyle( up ).opacity ); }
				if ( up.hasAttribute( 'mask' ) ) { veil = 0; }
			}
			var gradient = /url\("?#([^")]+)/.exec( css.fill );
			var def = gradient ? svg.querySelector( '[id="' + gradient[ 1 ] + '"]' ) : null;
			var fill = 'line' === tag || def ? '' : paint( css.fill, parts );
			var stroke = parseFloat( css.strokeOpacity ) >= 0.5 ? paint( css.stroke, parts ) : '';

			// Words drawn as outlines are painted with a text color too.
			var words = 'text' === tag || /^(text|.+-text)$/.test( fill );
			var ink = words ? [ fill ] : [ veil < 0.5 ? '' : fill, stroke ].filter( function ( c ) { return 'bg' !== c && -1 !== parts.indexOf( c ); } );
			ink.filter( Boolean ).forEach( function ( color ) {
				( words ? [ 0.04, 0.27, 0.5, 0.73, 0.96 ] : [ 0.5 ] ).forEach( function ( across ) {
					var x = box.left + box.width * across, y = box.top + box.height / 2;
					if ( x < frame.left || x > frame.right || y < frame.top || y > frame.bottom ) { return; }
					var layers = layersAt( x, y );
					if ( layers && layers !== color + '@1' && ( -1 !== parts.indexOf( color ) || parts.some( function ( p ) { return -1 !== layers.indexOf( p + '@' ); } ) ) ) {
						found[ color + '|' + layers ] = found[ color + '|' + layers ] || words;
					}
				} );
			} );
			if ( ! words && 'use' !== tag && veil > 0.03 && ( fill || def ) ) {
				under.push( { el: el, box: box, fill: fill, def: def, alpha: veil } );
			}
		} );

		/** What shows at a point of the screen so far, down to the first solid layer. */
		function layersAt( x, y ) {
			var out = [];
			for ( var i = under.length - 1; i >= 0; i-- ) {
				var s = under[ i ];
				if ( x < s.box.left || x > s.box.right || y < s.box.top || y > s.box.bottom ) { continue; }
				var point = svg.createSVGPoint();
				point.x = x;
				point.y = y;
				point = point.matrixTransform( s.el.getScreenCTM().inverse() );
				if ( ! s.el.isPointInFill( point ) ) { continue; }
				var got = s.def ? gradientAt( s.def, point, { x: ( x - s.box.left ) / s.box.width, y: ( y - s.box.top ) / s.box.height }, parts ) : [ s.fill, 1 ];
				var alpha = got ? Math.round( got[ 1 ] * s.alpha * 20 ) / 20 : 0;
				if ( alpha ) { out.unshift( got[ 0 ] + '@' + alpha ); }
				if ( alpha >= 0.95 ) { return out.join( ' ' ); }
			}
			return ''; // Nothing solid under it.
		}
	}

	/** Every pair of colors in the template's drawings: [ { ink, layers, under, uses, words } ]. Kept per payload. */
	function pairsOf( schema, parts ) {
		if ( known && known.has( schema ) ) { return known.get( schema ); }
		var found = {};
		var host = document.createElement( 'div' );
		host.setAttribute( 'aria-hidden', 'true' );
		host.style.cssText = 'position:fixed;left:-2000px;top:0;width:600px;height:600px;visibility:hidden;pointer-events:none;contain:strict';
		document.body.appendChild( host );
		var values = {};
		schema.field_schema.forEach( function ( f ) {
			values[ f.id ] = 'research_use_only' === f.id ? 'yes' : ( 'text' === f.type ? ( /strength/i.test( f.id ) ? '10 mg' : 'BPC-157' ) : '' );
		} );
		try {
			[ schema.svg, schema.svg_box, schema.svg_tall ].concat( Object.keys( schema.svg_sizes || {} ).map( function ( id ) { return schema.svg_sizes[ id ]; } ) )
				.filter( Boolean ).forEach( function ( payload ) { readDrawing( host, payload, parts, values, found ); } );
		} catch ( e ) {} // A drawing that can't be read keeps the colors it was given.
		host.remove();
		var list = Object.keys( found ).map( function ( k ) {
			var two = k.split( '|' );
			var layers = two[ 1 ].split( ' ' ).map( function ( l ) { return l.split( '@' ); } );
			return { ink: two[ 0 ], layers: layers, under: layers[ 0 ][ 0 ], uses: [ two[ 0 ] ].concat( layers.map( function ( l ) { return l[ 0 ]; } ) ), words: found[ k ] };
		} );
		if ( known ) { known.set( schema, list ); }
		return list;
	}

	/* ---------- Picking colors ---------- */

	/** How a pair reads when the parts have these colors. */
	function ratio( pair, set ) {
		var hex = function ( c ) { return '#' === c.charAt( 0 ) ? c : set[ c ]; };
		var under = pair.layers.reduce( function ( below, l ) {
			return below ? mix( below, hex( l[ 0 ] ), parseFloat( l[ 1 ] ) ) : hex( l[ 0 ] );
		}, '' );
		return contrast( hex( pair.ink ), under );
	}

	function fit( schema, colors, brandParts ) {
		var defaults = {};
		schema.field_schema.forEach( function ( f ) {
			if ( 'color_choice' === f.type && f.part && /^#[0-9a-f]{6}$/i.test( f.default || '' ) ) { defaults[ f.part ] = f.default.toUpperCase(); }
		} );
		var parts = Object.keys( defaults ).filter( function ( p ) { return /^#[0-9A-F]{6}$/.test( colors[ p ] || '' ); } );
		if ( ! schema.svg || ! window.YPLabelSvg || ! parts.length ) { return colors; }

		// What each pair has to reach. A template that was softer than that by design may stay so.
		var pairs = pairsOf( schema, parts ).map( function ( p ) {
			var own = ratio( p, defaults ) * 0.95;
			return p.words
				? { ink: p.ink, layers: p.layers, under: p.under, uses: p.uses, words: true, must: Math.min( 3, own ), should: Math.min( 4.5, own ) }
				: { ink: p.ink, layers: p.layers, under: p.under, uses: p.uses, words: false, must: own > 1.5 ? 1.4 : 0, should: 0 };
		} );
		var ours = function ( c ) { return '#' !== c.charAt( 0 ) && 'bg' !== c && -1 === brandParts.indexOf( c ); };
		var cost = function ( p, set ) {
			var c = ratio( p, set );
			if ( ! p.words ) { return c < p.must ? 3 : 0; }
			if ( c >= p.should ) { return 0; }
			// Good enough to read, but small print deserves better: worth changing the template's own color for, not the brand's.
			return c < p.must ? 500 + 500 * ( p.must - c ) : ( p.uses.some( ours ) ? 5 : 0.1 * ( p.should - c ) );
		};
		if ( ! pairs.some( function ( p ) { return cost( p, colors ) > 0; } ) ) { return colors; }

		var bg = colors.bg || WHITE;
		var text = colors.text || INK;
		var accent = colors.accent || text;
		var shade = light( bg ) > 0.4 ? '#000000' : WHITE;
		var choices = {};
		var movable = parts.filter( function ( part ) {
			return 'bg' !== part && pairs.some( function ( p ) { return -1 !== p.uses.indexOf( part ); } );
		} );
		movable.forEach( function ( part ) {
			var isWords = 'text' === part || /-text$/.test( part ) || ! pairs.some( function ( p ) { return p.under === part; } );
			var own = colors[ part ];
			var keep = -1 === brandParts.indexOf( part ) ? 1 : ( 'text' === part ? 10 : 12 );
			var list = isWords ? [ text, accent, bg, INK, WHITE ] : [ mix( bg, shade, 0.14 ), accent, mix( bg, shade, 0.3 ), text, WHITE, INK ];
			if ( keep > 1 ) {
				// A brand color first tries a darker or lighter version of itself.
				list = ( 'text' === part ? [] : [ mix( own, '#000000', 0.2 ), mix( own, WHITE, 0.25 ), mix( own, '#000000', 0.32 ), mix( own, WHITE, 0.5 ), mix( own, '#000000', 0.5 ) ] ).concat( list );
			}
			choices[ part ] = [ { hex: own, cost: 0 } ].concat( list.map( function ( h, i ) { return { hex: h, cost: keep + i * 0.1 }; } ) );
		} );

		// The cheapest set of changes. Few parts and few choices, so trying them all (and dropping dear ones early) is quick.
		var best = { cost: Infinity, set: colors };
		var place = function ( n, set, spent ) {
			if ( spent >= best.cost ) { return; }
			if ( n === movable.length ) {
				best = { cost: spent, set: Object.assign( {}, set ) };
				return;
			}
			var left = movable.slice( n + 1 );
			var ready = pairs.filter( function ( p ) {
				return -1 !== p.uses.indexOf( movable[ n ] ) && ! p.uses.some( function ( c ) { return -1 !== left.indexOf( c ); } );
			} );
			choices[ movable[ n ] ].forEach( function ( c ) {
				set[ movable[ n ] ] = c.hex;
				place( n + 1, set, ready.reduce( function ( sum, p ) { return sum + cost( p, set ); }, spent + c.cost ) );
			} );
			set[ movable[ n ] ] = colors[ movable[ n ] ];
		};
		place( 0, Object.assign( {}, colors ), 0 );
		return best.set;
	}

	window.YPLabelColors = { fit: fit, ratio: ratio, pairs: pairsOf };
}() );
