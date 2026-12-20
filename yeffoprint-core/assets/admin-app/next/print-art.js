/**
 * Print-ready art (direct request 2026-12-16: "upload an svg file of a
 * customers labels for their order and the site creates and sends the
 * print sheets for me"; plan in mockups/svg-print-art/).
 *
 * - YP.printArtSplit( svgText, { scale } ) finds the labels in one SVG:
 *   1. Cut lines: closed shapes stroked magenta (Illustrator's
 *      CutContour swatch exports as #EC008C) or on a layer/group whose
 *      name has "cut", "contour" or "die". Each one is a label; its size,
 *      corner and shape come from that line.
 *   2. No cut lines: each top-level group (Illustrator layer or group),
 *      when there are two or more and they don't overlap.
 *   3. Otherwise the whole artboard is one label.
 *   Each label comes back as its own SVG cut to its edge (cut lines
 *   removed, art from other labels left out), plus checks: size against
 *   the order, live text, text near the cut, linked or low-res pictures.
 * - YP.mountPrintArtCard( host, orderId ) is the order page card: upload,
 *   review (quantity, material, size, which order line it is), save,
 *   then one sheet per material to VersaWorks or as PDFs, laid out like
 *   Print runs (order line, Scan-to-pack barcode, perf panels).
 *
 * Saved labels come back from the server's design sheet as kind "art"
 * (class-order-print-art.php), so the Production view, Print runs and
 * Scan-to-pack use them too.
 */
( function () {
	'use strict';

	var YP = window.YPAdminApp;
	if ( ! YP || typeof yeffoprintAdminApp === 'undefined' || 'next' !== yeffoprintAdminApp.shell ) {
		return;
	}

	var api = function ( path ) { return yeffoprintAdminApp.restUrl + path; };
	var esc = YP.escapeHtml;
	var escAttr = YP.escapeAttr;

	var SVGNS = 'http://www.w3.org/2000/svg';
	var MIN_IN = 0.2;
	var SAFE_IN = 1 / 16;
	var EXACT_IN = 0.015;
	var NEAR = 0.08;
	var UNIT_IN = { in: 1, mm: 1 / 25.4, cm: 1 / 2.54, pt: 1 / 72, pc: 1 / 6, px: null, '': null };
	var PANELS_KEY = 'ypPrintRunPanels';

	function plural( n, one, many ) {
		return n.toLocaleString() + ' ' + ( 1 === n ? one : ( many || one + 's' ) );
	}

	function fmt( v ) {
		return String( Math.round( v * 1000 ) / 1000 );
	}

	function sizeText( l ) {
		return 'circle' === l.shape && Math.abs( l.width_in - l.height_in ) < 0.01 ? fmt( l.width_in ) + '" circle' : fmt( l.width_in ) + '" × ' + fmt( l.height_in ) + '"';
	}

	/* ---------- Finding the labels ---------- */

	/** Drops what could run or reach out (the server does it again). Returns the hrefs it dropped from pictures. */
	function sanitize( root ) {
		var linked = [];
		Array.prototype.slice.call( root.querySelectorAll( 'script, foreignObject, iframe, embed, object, audio, video, animate, animateMotion, animateTransform, set' ) ).forEach( function ( el ) {
			el.parentNode.removeChild( el );
		} );
		Array.prototype.slice.call( root.querySelectorAll( '*' ) ).concat( [ root ] ).forEach( function ( el ) {
			Array.prototype.slice.call( el.attributes ).forEach( function ( a ) {
				var name = a.localName.toLowerCase();
				var v = String( a.value || '' ).trim();
				if ( 0 === name.indexOf( 'on' ) ) {
					el.removeAttribute( a.name );
				} else if ( 'href' === name && v && '#' !== v.charAt( 0 ) && ! /^data:image\/(png|jpe?g|gif|webp);base64,/i.test( v ) ) {
					if ( 'image' === el.localName ) {
						linked.push( v.split( /[\\/]/ ).pop() );
					}
					el.removeAttributeNS( a.namespaceURI, a.localName );
				} else if ( /(javascript|vbscript):/i.test( v ) ) {
					el.removeAttribute( a.name );
				}
			} );
		} );
		return linked;
	}

	function lengthIn( value ) {
		var m = String( value || '' ).trim().match( /^([\d.]+)\s*([a-z%]*)$/i );
		if ( ! m ) {
			return null;
		}
		var unit = m[ 2 ].toLowerCase();
		if ( ! ( unit in UNIT_IN ) ) {
			return null;
		}
		return null === UNIT_IN[ unit ] ? { px: parseFloat( m[ 1 ] ) } : { in: parseFloat( m[ 1 ] ) * UNIT_IN[ unit ] };
	}

	function rgbOf( color ) {
		var m = String( color || '' ).match( /rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)(?:[,\s/]+([\d.]+))?/ );
		if ( ! m ) {
			return null;
		}
		return { r: +m[ 1 ], g: +m[ 2 ], b: +m[ 3 ], a: null == m[ 4 ] ? 1 : +m[ 4 ] };
	}

	function isMagenta( c ) {
		return c && c.a > 0 && c.r >= 190 && c.g <= 100 && c.b >= 90 && c.b <= 255 && c.r - c.g > 120;
	}

	function inCutLayer( el ) {
		for ( var n = el; n && n.getAttribute; n = n.parentNode ) {
			var name = ( n.getAttribute( 'data-name' ) || '' ) + ' ' + ( n.getAttribute( 'id' ) || '' ) + ' ' + ( n.getAttribute( 'inkscape:label' ) || '' );
			if ( /(^|[^a-z])(cut|cutcontour|contour|die|dieline|die[-_ ]?line|thru[-_ ]?cut)([^a-z]|$)/i.test( name.replace( /_x5F_/g, '_' ) ) ) {
				return true;
			}
			if ( 'svg' === n.localName ) {
				break;
			}
		}
		return false;
	}

	/** The element's box in the root's viewBox units. */
	function rootBox( svg, el ) {
		var b;
		try {
			b = el.getBBox();
		} catch ( e ) {
			return null;
		}
		var m = svg.getScreenCTM().inverse().multiply( el.getScreenCTM() );
		var xs = [], ys = [];
		[ [ b.x, b.y ], [ b.x + b.width, b.y ], [ b.x, b.y + b.height ], [ b.x + b.width, b.y + b.height ] ].forEach( function ( p ) {
			xs.push( m.a * p[ 0 ] + m.c * p[ 1 ] + m.e );
			ys.push( m.b * p[ 0 ] + m.d * p[ 1 ] + m.f );
		} );
		var x = Math.min.apply( null, xs ), y = Math.min.apply( null, ys );
		return { x: x, y: y, w: Math.max.apply( null, xs ) - x, h: Math.max.apply( null, ys ) - y, scale: Math.sqrt( Math.abs( m.a * m.d - m.b * m.c ) ) };
	}

	function overlaps( a, b, pad ) {
		pad = pad || 0;
		return a.x < b.x + b.w - pad && b.x < a.x + a.w - pad && a.y < b.y + b.h - pad && b.y < a.y + a.h - pad;
	}

	function contains( outer, inner ) {
		var t = 0.001 * Math.max( outer.w, outer.h );
		return inner.x >= outer.x - t && inner.y >= outer.y - t && inner.x + inner.w <= outer.x + outer.w + t && inner.y + inner.h <= outer.y + outer.h + t;
	}

	function isClosed( el ) {
		var tag = el.localName;
		if ( 'rect' === tag || 'circle' === tag || 'ellipse' === tag || 'polygon' === tag ) {
			return true;
		}
		if ( 'path' !== tag ) {
			return false;
		}
		if ( /z\s*$/i.test( el.getAttribute( 'd' ) || '' ) ) {
			return true;
		}
		try {
			var len = el.getTotalLength();
			var a = el.getPointAtLength( 0 ), b = el.getPointAtLength( len );
			return Math.hypot( a.x - b.x, a.y - b.y ) < len * 0.002;
		} catch ( e ) {
			return false;
		}
	}

	function inside( el, x, y ) {
		try {
			var p = el.ownerSVGElement.createSVGPoint();
			p.x = x;
			p.y = y;
			return el.isPointInFill( p );
		} catch ( e ) {
			return true;
		}
	}

	/**
	 * Cut shape from the line: { shape: rectangle|circle, cornerUnits, odd }.
	 * odd: a shape the cutter here can't follow (oval, star, custom die)
	 * and gets cut as its box.
	 */
	function cutShape( el ) {
		var tag = el.localName;
		var b = el.getBBox();
		var square = Math.abs( b.width - b.height ) <= 0.02 * Math.max( b.width, b.height );
		if ( 'circle' === tag ) {
			return { shape: 'circle', cornerUnits: 0 };
		}
		if ( 'ellipse' === tag ) {
			return square ? { shape: 'circle', cornerUnits: 0 } : { shape: 'rectangle', cornerUnits: 0, odd: true };
		}
		if ( 'rect' === tag ) {
			var rx = parseFloat( el.getAttribute( 'rx' ) || el.getAttribute( 'ry' ) || 0 ) || 0;
			if ( square && rx >= b.width * 0.49 ) {
				return { shape: 'circle', cornerUnits: 0 };
			}
			return { shape: 'rectangle', cornerUnits: Math.min( rx, b.width / 2, b.height / 2 ) };
		}
		var s = Math.min( b.width, b.height );
		// Every edge's middle is inside a rectangle or a circle; a star's isn't.
		var mids = [ [ b.x + b.width / 2, b.y + s * 0.01 ], [ b.x + b.width / 2, b.y + b.height - s * 0.01 ], [ b.x + s * 0.01, b.y + b.height / 2 ], [ b.x + b.width - s * 0.01, b.y + b.height / 2 ] ];
		if ( mids.some( function ( p ) { return ! inside( el, p[ 0 ], p[ 1 ] ); } ) ) {
			return { shape: 'rectangle', cornerUnits: 0, odd: true };
		}
		// Walk in from the top-left and bottom-right corners along the diagonal.
		function cornerU( cx, cy, dx, dy ) {
			for ( var t = 0.004; t <= 0.5; t += 0.004 ) {
				if ( inside( el, cx + dx * t * s, cy + dy * t * s ) ) {
					// Narrow down where the edge crosses the diagonal.
					var lo = t - 0.004, hi = t;
					for ( var k = 0; k < 12; k++ ) {
						var mid = ( lo + hi ) / 2;
						if ( inside( el, cx + dx * mid * s, cy + dy * mid * s ) ) {
							hi = mid;
						} else {
							lo = mid;
						}
					}
					return hi * s;
				}
			}
			return 0.5 * s;
		}
		var u = Math.max( cornerU( b.x, b.y, 1, 1 ), cornerU( b.x + b.width, b.y + b.height, -1, -1 ) );
		if ( u <= 0.006 * s ) {
			return { shape: 'rectangle', cornerUnits: 0 };
		}
		var r = u / ( 1 - Math.SQRT1_2 );
		if ( r >= 0.45 * s ) {
			return square ? { shape: 'circle', cornerUnits: 0 } : { shape: 'rectangle', cornerUnits: s / 2, odd: true };
		}
		return { shape: 'rectangle', cornerUnits: r };
	}

	var NONRENDER = /^(defs|clipPath|mask|pattern|symbol|marker|linearGradient|radialGradient|filter|style|title|desc|metadata|font|font-face)$/;

	function rendered( el ) {
		for ( var n = el; n && 'svg' !== n.localName; n = n.parentNode ) {
			if ( NONRENDER.test( n.localName ) ) {
				return false;
			}
		}
		return true;
	}

	function labelName( el, i ) {
		var raw = ( el && ( el.getAttribute( 'data-name' ) || el.getAttribute( 'inkscape:label' ) || el.getAttribute( 'id' ) ) ) || '';
		raw = raw.replace( /_x([0-9A-F]{2})_/gi, function ( m, h ) { return String.fromCharCode( parseInt( h, 16 ) ); } ).replace( /[_-]+/g, ' ' ).trim();
		return raw && ! /^(g|group|layer|path|rect)\s*\d*$/i.test( raw ) ? raw.slice( 0, 60 ) : 'Label ' + ( i + 1 );
	}

	/**
	 * @return Promise<{ labels: [ { name, box, width_in, height_in, shape, corner_in, svg, checks, url } ], mode, unitsPerIn, guessedScale, issues }>
	 * opts.scale: units per inch to use when the file doesn't say (72 Illustrator, 96 CSS/Inkscape px).
	 * opts.defaultCornerIn: corner for labels found without a cut line.
	 */
	function split( text, opts ) {
		opts = opts || {};
		var doc = new DOMParser().parseFromString( text, 'image/svg+xml' );
		var src = doc.documentElement;
		if ( ! src || 'svg' !== src.localName || doc.getElementsByTagName( 'parsererror' ).length ) {
			return Promise.reject( new Error( 'That file isn’t an SVG this page can read. In Illustrator use File › Export As › SVG.' ) );
		}
		var linked = sanitize( src );

		var vb = ( src.getAttribute( 'viewBox' ) || '' ).trim().split( /[\s,]+/ ).map( Number );
		var wAttr = lengthIn( src.getAttribute( 'width' ) );
		var hAttr = lengthIn( src.getAttribute( 'height' ) );
		if ( 4 !== vb.length || vb.some( isNaN ) || vb[ 2 ] <= 0 || vb[ 3 ] <= 0 ) {
			var w0 = wAttr ? ( wAttr.in ? wAttr.in * 72 : wAttr.px ) : 0;
			var h0 = hAttr ? ( hAttr.in ? hAttr.in * 72 : hAttr.px ) : 0;
			if ( ! w0 || ! h0 ) {
				return Promise.reject( new Error( 'The SVG has no size (no viewBox, width or height). Export it again from Illustrator.' ) );
			}
			vb = [ 0, 0, w0, h0 ];
			src.setAttribute( 'viewBox', vb.join( ' ' ) );
		}
		// Units per inch: from a real unit on width when there is one,
		// else Illustrator's 72 (or what Jeff picked).
		var unitsPerIn = null;
		if ( wAttr && wAttr.in ) {
			unitsPerIn = vb[ 2 ] / wAttr.in;
		}
		var guessedScale = ! unitsPerIn;
		if ( ! unitsPerIn ) {
			unitsPerIn = opts.scale || 72;
		}

		// Lay it out off screen so the browser can measure it.
		var host = document.createElement( 'div' );
		host.setAttribute( 'aria-hidden', 'true' );
		host.style.cssText = 'position:fixed;left:-20000px;top:0;width:2000px;height:2000px;overflow:hidden;visibility:hidden;pointer-events:none';
		var svg = document.importNode( src, true );
		svg.setAttribute( 'width', Math.min( 2000, vb[ 2 ] ) );
		svg.setAttribute( 'height', Math.min( 2000, vb[ 2 ] ) * vb[ 3 ] / vb[ 2 ] );
		svg.removeAttribute( 'style' );
		host.appendChild( svg );
		document.body.appendChild( host );

		try {
			var all = Array.prototype.slice.call( svg.querySelectorAll( '*' ) );
			var boxes = {};
			all.forEach( function ( el, i ) {
				el.setAttribute( 'data-ypi', i );
				if ( el instanceof window.SVGGraphicsElement && rendered( el ) ) {
					var b = rootBox( svg, el );
					if ( b && ( b.w > 0 || b.h > 0 ) ) {
						boxes[ i ] = b;
					}
				}
			} );
			var minUnits = MIN_IN * unitsPerIn;

			// 1. Cut lines.
			var cuts = [];
			all.forEach( function ( el ) {
				if ( ! /^(path|rect|circle|ellipse|polygon)$/.test( el.localName ) || ! rendered( el ) ) {
					return;
				}
				var cs = window.getComputedStyle( el );
				var stroke = 'none' !== cs.stroke ? rgbOf( cs.stroke ) : null;
				var fill = 'none' !== cs.fill ? rgbOf( cs.fill ) : null;
				var unfilled = ! fill || fill.a === 0 || '0' === cs.fillOpacity;
				var layer = inCutLayer( el );
				if ( ! ( ( isMagenta( stroke ) && unfilled ) || ( layer && ( stroke || unfilled ) ) ) ) {
					return;
				}
				var b = boxes[ el.getAttribute( 'data-ypi' ) ];
				if ( ! b || b.w < minUnits || b.h < minUnits || ! isClosed( el ) ) {
					return;
				}
				cuts.push( { el: el, box: b } );
			} );
			// A cut inside another cut (kiss-cut inside a die line) isn't its own label.
			var inner = 0;
			cuts = cuts.filter( function ( c ) {
				var nested = cuts.some( function ( o ) { return o !== c && ( o.box.w * o.box.h > c.box.w * c.box.h ) && contains( o.box, c.box ); } );
				inner += nested ? 1 : 0;
				return ! nested;
			} );
			// The same line twice (fill copy + stroke copy).
			cuts = cuts.filter( function ( c, i ) {
				return ! cuts.slice( 0, i ).some( function ( o ) {
					return Math.abs( o.box.x - c.box.x ) < 0.5 && Math.abs( o.box.y - c.box.y ) < 0.5 && Math.abs( o.box.w - c.box.w ) < 0.5 && Math.abs( o.box.h - c.box.h ) < 0.5;
				} );
			} );
			var cutIds = {};
			all.forEach( function ( el ) {
				if ( inCutLayer( el ) || ( /^(path|rect|circle|ellipse|polygon|line|polyline)$/.test( el.localName ) && isMagenta( rgbOf( window.getComputedStyle( el ).stroke ) ) && 'none' === window.getComputedStyle( el ).fill ) ) {
					cutIds[ el.getAttribute( 'data-ypi' ) ] = true;
				}
			} );

			var found = [];
			var mode;
			if ( cuts.length ) {
				mode = 'cut';
				cuts.forEach( function ( c ) {
					var shape = cutShape( c.el );
					found.push( { box: c.box, shape: shape.shape, corner_in: shape.cornerUnits * c.box.scale / unitsPerIn, odd: !! shape.odd, el: c.el } );
				} );
			} else {
				// 2. Top-level groups.
				var parent = svg;
				var kids;
				for ( var depth = 0; depth < 6; depth++ ) {
					kids = Array.prototype.filter.call( parent.children, function ( k ) {
						return boxes[ k.getAttribute( 'data-ypi' ) ];
					} );
					if ( 1 === kids.length && 'g' === kids[ 0 ].localName ) {
						parent = kids[ 0 ];
					} else {
						break;
					}
				}
				var groups = kids.filter( function ( k ) {
					var b = boxes[ k.getAttribute( 'data-ypi' ) ];
					return 'g' === k.localName && b.w >= minUnits && b.h >= minUnits;
				} );
				var apart = groups.length >= 2 && groups.length === kids.length && groups.every( function ( g, i ) {
					var a = boxes[ g.getAttribute( 'data-ypi' ) ];
					return groups.slice( i + 1 ).every( function ( o ) { return ! overlaps( a, boxes[ o.getAttribute( 'data-ypi' ) ], 0.5 ); } );
				} );
				if ( apart ) {
					mode = 'groups';
					groups.forEach( function ( g ) {
						found.push( { box: boxes[ g.getAttribute( 'data-ypi' ) ], shape: 'rectangle', corner_in: opts.defaultCornerIn || 0, group: g } );
					} );
				} else {
					// 3. The whole artboard.
					mode = 'artboard';
					var bw = vb[ 2 ], bh = vb[ 3 ];
					found.push( { box: { x: vb[ 0 ], y: vb[ 1 ], w: bw, h: bh, scale: 1 }, shape: 'rectangle', corner_in: opts.defaultCornerIn || 0 } );
				}
			}

			// Reading order: rows top to bottom, then left to right.
			found.sort( function ( a, b ) {
				var row = Math.min( a.box.h, b.box.h ) / 2;
				return Math.abs( a.box.y - b.box.y ) > row ? a.box.y - b.box.y : a.box.x - b.box.x;
			} );

			var texts = all.filter( function ( el ) { return 'text' === el.localName && rendered( el ) && boxes[ el.getAttribute( 'data-ypi' ) ]; } );
			var images = all.filter( function ( el ) { return 'image' === el.localName && rendered( el ) && boxes[ el.getAttribute( 'data-ypi' ) ]; } );

			var labels = found.map( function ( f, i ) {
				var box = f.box;
				var checks = [];
				var wIn = box.w / unitsPerIn;
				var hIn = box.h / unitsPerIn;

				// Its own file: the root cut to this box, cut lines and other labels' art left out.
				var out = svg.cloneNode( true );
				out.setAttribute( 'viewBox', [ box.x, box.y, box.w, box.h ].map( function ( v ) { return Math.round( v * 1000 ) / 1000; } ).join( ' ' ) );
				out.setAttribute( 'width', Math.round( wIn * 96 * 100 ) / 100 );
				out.setAttribute( 'height', Math.round( hIn * 96 * 100 ) / 100 );
				out.setAttribute( 'preserveAspectRatio', 'none' );
				out.removeAttribute( 'x' );
				out.removeAttribute( 'y' );
				Array.prototype.slice.call( out.querySelectorAll( '[data-ypi]' ) ).forEach( function ( el ) {
					if ( ! el.parentNode ) {
						return;
					}
					var idx = el.getAttribute( 'data-ypi' );
					var b = boxes[ idx ];
					if ( cutIds[ idx ] || ( b && rendered( el ) && ! overlaps( b, box, 0 ) ) ) {
						el.parentNode.removeChild( el );
					}
				} );
				Array.prototype.slice.call( out.querySelectorAll( '[data-ypi]' ) ).forEach( function ( el ) { el.removeAttribute( 'data-ypi' ); } );
				out.removeAttribute( 'data-ypi' );
				var markup = new XMLSerializer().serializeToString( out );
				if ( ! /^<svg[^>]*xmlns=/.test( markup ) ) {
					markup = markup.replace( /^<svg/, '<svg xmlns="' + SVGNS + '"' );
				}

				if ( f.odd ) {
					checks.push( { level: 'warn', text: 'Odd cut shape: it will be cut as its box' } );
				}
				if ( 'groups' === mode || 'artboard' === mode ) {
					checks.push( { level: 'warn', text: 'No cut line found: cut as a rectangle around the ' + ( 'artboard' === mode ? 'artboard' : 'art' ) } );
				}
				var fonts = {};
				var close = Infinity;
				texts.forEach( function ( t ) {
					var tb = boxes[ t.getAttribute( 'data-ypi' ) ];
					if ( ! overlaps( tb, box, 0 ) || ( '' === ( t.textContent || '' ).trim() ) ) {
						return;
					}
					fonts[ ( window.getComputedStyle( t ).fontFamily || 'a font' ).split( ',' )[ 0 ].replace( /["']/g, '' ).trim() ] = true;
					var d;
					if ( 'circle' === f.shape ) {
						var cx = box.x + box.w / 2, cy = box.y + box.h / 2, r = box.w / 2;
						d = r - Math.max.apply( null, [ [ tb.x, tb.y ], [ tb.x + tb.w, tb.y ], [ tb.x, tb.y + tb.h ], [ tb.x + tb.w, tb.y + tb.h ] ].map( function ( p ) { return Math.hypot( p[ 0 ] - cx, p[ 1 ] - cy ); } ) );
					} else {
						d = Math.min( tb.x - box.x, tb.y - box.y, box.x + box.w - ( tb.x + tb.w ), box.y + box.h - ( tb.y + tb.h ) );
					}
					close = Math.min( close, d / unitsPerIn );
				} );
				var fontList = Object.keys( fonts );
				if ( fontList.length ) {
					checks.push( { level: 'warn', text: 'Live text (' + fontList.slice( 0, 2 ).join( ', ' ) + '): outline it in Illustrator so it prints in the right font' } );
				}
				if ( close < SAFE_IN ) {
					checks.push( { level: close < 0 ? 'bad' : 'warn', text: close < 0 ? 'Text runs past the cut' : 'Text ' + fmt( Math.max( 0, close ) ) + '" from the cut (1/16" is safe)' } );
				}
				var pics = images.filter( function ( im ) { return overlaps( boxes[ im.getAttribute( 'data-ypi' ) ], box, 0 ); } );
				return {
					name: labelName( f.group || null, i ),
					box: box,
					width_in: Math.round( wIn * 1000 ) / 1000,
					height_in: Math.round( hIn * 1000 ) / 1000,
					shape: f.shape,
					corner_in: Math.round( ( f.corner_in || 0 ) * 1000 ) / 1000,
					svg: markup,
					checks: checks,
					pictures: pics.map( function ( im ) {
						var b = boxes[ im.getAttribute( 'data-ypi' ) ];
						return { href: im.getAttribute( 'href' ) || im.getAttributeNS( 'http://www.w3.org/1999/xlink', 'href' ) || '', wIn: b.w / unitsPerIn, hIn: b.h / unitsPerIn };
					} )
				};
			} );

			var issues = [];
			if ( linked.length ) {
				issues.push( { level: 'bad', text: plural( linked.length, 'linked picture' ) + ' (' + linked.slice( 0, 3 ).join( ', ' ) + ') aren’t inside the file, so they won’t print. Export with images embedded.' } );
			}
			if ( inner ) {
				issues.push( { level: 'warn', text: plural( inner, 'cut line' ) + ' inside other labels were left off (only the outer line is cut).' } );
			}

			return pictureChecks( labels ).then( function () {
				return { labels: labels, mode: mode, unitsPerIn: unitsPerIn, guessedScale: guessedScale, issues: issues, artboard: { w: vb[ 2 ] / unitsPerIn, h: vb[ 3 ] / unitsPerIn } };
			} );
		} finally {
			host.remove();
		}
	}

	/** Pictures under 300 ppi at their printed size. */
	function pictureChecks( labels ) {
		var jobs = [];
		labels.forEach( function ( l ) {
			var worst = Infinity;
			l.pictures.forEach( function ( p ) {
				if ( ! p.href || p.wIn <= 0 ) {
					return;
				}
				jobs.push( new Promise( function ( resolve ) {
					var img = new Image();
					img.onload = function () {
						worst = Math.min( worst, img.naturalWidth / p.wIn, img.naturalHeight / p.hIn );
						resolve();
					};
					img.onerror = function () { resolve(); };
					img.src = p.href;
				} ).then( function () {
					l.ppi = worst;
				} ) );
			} );
		} );
		return Promise.all( jobs ).then( function () {
			labels.forEach( function ( l ) {
				if ( l.ppi && l.ppi < 300 && isFinite( l.ppi ) ) {
					l.checks.push( { level: l.ppi < 150 ? 'bad' : 'warn', text: 'Picture ' + Math.round( l.ppi ) + ' ppi' + ( l.ppi < 150 ? ', will look blurry' : ' (300+ is best)' ) } );
				}
				delete l.pictures;
			} );
		} );
	}

	YP.printArtSplit = split;

	/* ---------- Matching to the order's lines ---------- */

	function sizeMatch( l, f ) {
		if ( ! f.width_in || ! f.height_in ) {
			return null;
		}
		var best = null;
		[ [ f.width_in, f.height_in ], [ f.height_in, f.width_in ] ].forEach( function ( s ) {
			var dw = l.width_in - s[ 0 ], dh = l.height_in - s[ 1 ];
			var off = Math.max( Math.abs( dw ) / s[ 0 ], Math.abs( dh ) / s[ 1 ] );
			if ( ! best || off < best.off ) {
				best = { off: off, exact: Math.abs( dw ) <= EXACT_IN && Math.abs( dh ) <= EXACT_IN, dw: dw, dh: dh };
			}
		} );
		return best;
	}

	function sizeCheck( l, form ) {
		var sized = form.filter( function ( f ) { return f.width_in && f.height_in; } );
		if ( ! sized.length ) {
			return null;
		}
		var best = null, bestF = null;
		sized.forEach( function ( f ) {
			var m = sizeMatch( l, f );
			if ( m && ( ! best || m.off < best.off ) ) {
				best = m;
				bestF = f;
			}
		} );
		if ( best.exact ) {
			return { ok: true, text: 'Matches ' + ( bestF.size || 'the order’s size' ) };
		}
		if ( best.off <= NEAR ) {
			var bits = [];
			if ( Math.abs( best.dw ) > EXACT_IN ) {
				bits.push( fmt( Math.abs( best.dw ) ) + '" ' + ( best.dw > 0 ? 'wider' : 'narrower' ) );
			}
			if ( Math.abs( best.dh ) > EXACT_IN ) {
				bits.push( fmt( Math.abs( best.dh ) ) + '" ' + ( best.dh > 0 ? 'taller' : 'shorter' ) );
			}
			return { ok: false, text: bits.join( ', ' ) + ' than ' + ( bestF.size || 'the order’s size' ) };
		}
		return { ok: false, text: 'No label on the order is this size' };
	}

	/** Fills each label's order line, quantity and material. */
	function match( labels, form ) {
		var used = {};
		var sameCount = labels.length === form.length;
		labels.forEach( function ( l, i ) {
			var pick = null;
			if ( sameCount ) {
				pick = form[ i ];
			} else {
				var cands = form.filter( function ( f ) {
					var m = sizeMatch( l, f );
					return ! used[ f.key ] && m && m.off <= NEAR;
				} );
				pick = cands[ 0 ] || null;
			}
			if ( pick ) {
				used[ pick.key ] = true;
				l.match = pick.key;
				l.quantity = pick.quantity;
				l.material = pick.material;
				if ( /^Label \d+$/.test( l.name ) && pick.title ) {
					l.name = pick.title;
				}
			} else {
				l.match = '';
				l.quantity = l.quantity || 0;
				l.material = l.material || ( form[ 0 ] ? form[ 0 ].material : '' );
			}
		} );
	}

	/* ---------- Order page card ---------- */

	function panelsOn() {
		try { return '0' !== window.localStorage.getItem( PANELS_KEY ); } catch ( e ) { return true; }
	}

	function saveBlob( blob, name ) {
		var url = URL.createObjectURL( blob );
		var a = document.createElement( 'a' );
		a.href = url;
		a.download = name;
		document.body.appendChild( a );
		a.click();
		a.remove();
		setTimeout( function () { URL.revokeObjectURL( url ); }, 60000 );
	}

	YP.mountPrintArtCard = function ( host, orderId ) {
		if ( ! host ) {
			return;
		}
		var data = null; // server: { art, form_labels, materials, order }
		var draft = null; // unsaved upload: { name, labels, mode, unitsPerIn, guessedScale, issues, text }
		var dirty = false;
		var busy = false;
		var status = '';
		var confirmRemove = false;

		var title = '<h3 class="ypn-card__title">Print-ready art <span>customer’s finished labels as an SVG</span></h3>';
		host.innerHTML = title + '<p class="yp-field__hint">Loading&hellip;</p>';

		function load() {
			return YP.request( api( 'admin/order/' + orderId + '/print-art' ) ).then( function ( d ) {
				data = d;
				dirty = false;
				draw();
			} ).catch( function ( error ) {
				host.innerHTML = title + '<p class="yp-form__error">' + esc( error.message ) + '</p>';
			} );
		}

		function rows() {
			return draft ? draft.labels : ( data.art ? data.art.labels : [] );
		}

		function setStatus( html ) {
			status = html;
			var el = host.querySelector( '[data-ypn-pa-status]' );
			if ( el ) {
				el.innerHTML = html;
			}
		}

		function materialOptions( current ) {
			var list = ( data.materials || [] ).slice();
			( data.form_labels || [] ).forEach( function ( f ) {
				if ( f.material && list.indexOf( f.material ) < 0 ) {
					list.push( f.material );
				}
			} );
			if ( current && list.indexOf( current ) < 0 ) {
				list.push( current );
			}
			return '<option value="">Pick…</option>' + list.map( function ( m ) {
				return '<option' + ( m === current ? ' selected' : '' ) + '>' + esc( m ) + '</option>';
			} ).join( '' );
		}

		function matchOptions( current ) {
			return '<option value="">Not on the order</option>' + ( data.form_labels || [] ).map( function ( f ) {
				var text = [ f.title || f.name, f.size, f.material, f.quantity ? f.quantity + ' pcs' : '' ].filter( Boolean ).join( ' · ' );
				return '<option value="' + escAttr( f.key ) + '"' + ( f.key === current ? ' selected' : '' ) + '>' + esc( text ) + '</option>';
			} ).join( '' );
		}

		function thumb( l ) {
			var url = l.preview || l.url;
			var ratio = l.height_in / l.width_in;
			var w = ratio > 1 ? Math.round( 70 / ratio ) : 110;
			var h = Math.max( 24, Math.round( w * ratio ) );
			var radius = 'circle' === l.shape ? '50%' : Math.round( ( l.corner_in || 0 ) / l.width_in * w ) + 'px';
			return '<span class="ypn-pa__thumb" style="width:' + w + 'px;height:' + h + 'px;border-radius:' + radius + '">' +
				( url ? '<img src="' + escAttr( url ) + '" alt="">' : '' ) + '</span>';
		}

		function checksHtml( l ) {
			var list = ( l.checks || [] ).slice();
			var size = sizeCheck( l, data.form_labels || [] );
			var out = '';
			if ( size ) {
				out += '<span class="ypn-ds__fflag is-' + ( size.ok ? 'ok' : 'warn' ) + '">' + esc( size.text ) + '</span>';
			}
			if ( ! list.length && ( ! size || size.ok ) ) {
				out += '<span class="ypn-ds__fflag is-ok">OK</span>';
			}
			return out + list.map( function ( c ) {
				return '<span class="ypn-ds__fflag is-' + ( 'bad' === c.level ? 'bad' : 'warn' ) + '">' + esc( c.text ) + '</span>';
			} ).join( '' );
		}

		function rowHtml( l, i ) {
			return '<tr data-ypn-pa-row="' + i + '">' +
				'<td>' + thumb( l ) + '</td>' +
				'<td><input class="ypn-pa__name" data-ypn-pa-f="name" value="' + escAttr( l.name ) + '" aria-label="Label name">' +
					( draft ? '<select data-ypn-pa-f="match" aria-label="Order line">' + matchOptions( l.match ) + '</select>' : '' ) + '</td>' +
				'<td class="ypn-pa__size"><input type="number" step="0.001" min="0.1" data-ypn-pa-f="width_in" value="' + escAttr( l.width_in ) + '" aria-label="Width (in)"> × ' +
					'<input type="number" step="0.001" min="0.1" data-ypn-pa-f="height_in" value="' + escAttr( l.height_in ) + '" aria-label="Height (in)">"' +
					'<small>' + ( 'circle' === l.shape ? 'Circle' : ( l.corner_in > 0 ? 'Rounded ' + Math.round( l.corner_in * 254 ) / 10 + ' mm' : 'Square corners' ) ) + '</small></td>' +
				'<td><select data-ypn-pa-f="material" aria-label="Material">' + materialOptions( l.material ) + '</select></td>' +
				'<td><input type="number" min="0" step="1" class="ypn-pa__qty' + ( l.quantity > 0 ? '' : ' is-missing' ) + '" data-ypn-pa-f="quantity" value="' + escAttr( l.quantity || '' ) + '" aria-label="Quantity"></td>' +
				'<td class="ypn-pa__checks">' + checksHtml( l ) + '</td>' +
			'</tr>';
		}

		function byMaterial() {
			var order = [], groups = {};
			rows().forEach( function ( l ) {
				if ( ! l.url || ! ( l.quantity > 0 ) ) {
					return;
				}
				var m = l.material || '';
				if ( ! groups[ m ] ) {
					groups[ m ] = [];
					order.push( m );
				}
				groups[ m ].push( l );
			} );
			return { order: order, groups: groups };
		}

		function draw() {
			var art = data.art;
			var list = rows();
			var html = title;
			if ( ! art && ! draft ) {
				html += '<label class="ypn-pa__drop" data-ypn-pa-drop>' +
					'<input type="file" accept=".svg,image/svg+xml" data-ypn-pa-file hidden>' +
					'<b>Upload the customer’s labels (SVG)</b>' +
					'<span>The site finds each label, makes one sheet per material with CutContour cut lines, and can send it straight to VersaWorks.</span>' +
					'<small>In Illustrator: labels at real size on one artboard, cut lines on a layer named “Cut” (or the CutContour swatch), text outlined, then File › Export As › SVG.</small>' +
				'</label>';
				host.innerHTML = html + '<p class="ypn-pa__status" data-ypn-pa-status>' + status + '</p>';
				return;
			}

			var how = draft
				? { cut: 'found by their cut lines', groups: 'one per layer/group (no cut lines)', artboard: 'the whole artboard (no cut lines or separate groups)' }[ draft.mode ]
				: '';
			html += '<div class="ypn-pa__file"><b>' + esc( draft ? draft.name : art.name ) + '</b>' +
				'<span>' + plural( list.length, 'label' ) + ( how ? ' · ' + esc( how ) : '' ) + ( draft ? ' · <em>not saved yet</em>' : '' ) + '</span>' +
				'<span class="ypn-pa__fileacts">' +
					'<label class="ypn-btn">' + ( draft || art ? 'Replace file' : 'Upload' ) + '<input type="file" accept=".svg,image/svg+xml" data-ypn-pa-file hidden></label>' +
					( draft ? '<button type="button" class="ypn-btn" data-ypn-pa-cancel>Cancel</button>' : ( confirmRemove ? '<button type="button" class="ypn-btn" data-ypn-pa-remove-yes>Yes, remove it</button><button type="button" class="ypn-btn" data-ypn-pa-remove-no>Keep</button>' : '<button type="button" class="ypn-btn" data-ypn-pa-remove>Remove</button>' ) ) +
				'</span></div>';

			if ( draft && draft.guessedScale ) {
				html += '<p class="yp-field__hint ypn-pa__scale">The file doesn’t say its units, so ' + ( 72 === draft.unitsPerIn ? '72 per inch (Illustrator)' : '96 per inch (Inkscape/web)' ) + ' was used. ' +
					'<button type="button" class="ypn-more" data-ypn-pa-scale="' + ( 72 === draft.unitsPerIn ? 96 : 72 ) + '">Sizes look wrong? Use ' + ( 72 === draft.unitsPerIn ? '96' : '72' ) + ' per inch</button></p>';
			}
			( draft ? draft.issues : [] ).forEach( function ( issue ) {
				html += '<p class="ypn-pa__issue is-' + issue.level + '">⚠ ' + esc( issue.text ) + '</p>';
			} );

			html += '<div class="ypn-pa__tablewrap"><table class="ypn-pa__table"><thead><tr><th>Label</th><th>Name' + ( draft ? ' · order line' : '' ) + '</th><th>Size</th><th>Material</th><th>Qty</th><th>Checks</th></tr></thead><tbody>' +
				list.map( rowHtml ).join( '' ) + '</tbody></table></div>';

			var replace = draft ? ( draft.replace_form !== false ) : !! art.replace_form;
			html += '<label class="ypn-pa__replace"><input type="checkbox" data-ypn-pa-replace' + ( replace ? ' checked' : '' ) + '> <span><b>Print these instead of the order’s form labels</b><small>' +
				( data.form_labels.length ? plural( data.form_labels.length, 'form label' ) + ' leave the Production view, Print runs and Scan-to-pack. They stay on this page as bought.' : 'This order has no form labels.' ) + '</small></span></label>';

			var missing = list.filter( function ( l ) { return ! ( l.quantity > 0 ) || ! l.material; } ).length;
			if ( draft ) {
				html += '<div class="ypn-pa__acts"><button type="button" class="ypn-btn ypn-btn--primary" data-ypn-pa-save' + ( busy ? ' disabled' : '' ) + '>Save ' + plural( list.length, 'label' ) + ' to the order</button>' +
					( missing ? '<span class="yp-field__hint">' + plural( missing, 'label' ) + ' still need' + ( 1 === missing ? 's' : '' ) + ' a quantity or material.</span>' : '' ) + '</div>';
			} else {
				var mats = byMaterial();
				html += '<div class="ypn-pa__acts">' +
					( dirty ? '<button type="button" class="ypn-btn ypn-btn--primary" data-ypn-pa-update>Save changes</button>' : '' ) +
					mats.order.map( function ( m ) {
						return '<button type="button" class="ypn-btn ypn-btn--primary" data-ypn-pa-send="' + escAttr( m ) + '"' + ( busy || ! m ? ' disabled' : '' ) + '>Send ' + esc( m || 'no material' ) + ' to VersaWorks</button>';
					} ).join( '' ) +
					( mats.order.length ? '<button type="button" class="ypn-btn" data-ypn-pa-pdf' + ( busy ? ' disabled' : '' ) + '>Download PDF' + ( mats.order.length > 1 ? 's' : '' ) + '</button>' : '' ) +
					'<a class="ypn-btn" href="#/design-sheet/' + orderId + '">Production view</a>' +
				'</div>' +
				'<p class="yp-field__hint">One file per material, named by order number and material, with your Production view sheet settings, the order line and Scan-to-pack barcode' + ( panelsOn() ? ', on ship-size perf panels' : '' ) + '. These labels also join Print runs.</p>';
			}
			html += '<p class="ypn-pa__status" data-ypn-pa-status>' + status + '</p>';
			host.innerHTML = html;
		}

		function defaultCornerIn() {
			var tools = YP.sheetTools;
			return tools && tools.cornerIn ? tools.cornerIn( tools.printSettings() ) : 2 / 25.4;
		}

		function readFile( file, scale ) {
			if ( ! file ) {
				return;
			}
			if ( ! /\.svg$/i.test( file.name ) && ! /svg/.test( file.type ) ) {
				setStatus( '<span class="yp-form__error">That’s not an SVG. In Illustrator use File › Export As › SVG.</span>' );
				return;
			}
			setStatus( 'Reading ' + esc( file.name ) + '…' );
			file.text().then( function ( text ) {
				return parse( file.name, text, scale );
			} ).catch( function ( error ) {
				setStatus( '<span class="yp-form__error">' + esc( error.message ) + '</span>' );
			} );
		}

		function parse( name, text, scale ) {
			return split( text, { scale: scale, defaultCornerIn: defaultCornerIn() } ).then( function ( result ) {
				// No units in the file: try the other scale when only it matches the order's sizes.
				if ( ! scale && result.guessedScale && data.form_labels.some( function ( f ) { return f.width_in; } ) ) {
					var fits = function ( r ) {
						return r.labels.filter( function ( l ) { var c = sizeCheck( l, data.form_labels ); return c && c.ok; } ).length;
					};
					if ( ! fits( result ) ) {
						return split( text, { scale: 96, defaultCornerIn: defaultCornerIn() } ).then( function ( alt ) {
							return fits( alt ) ? alt : result;
						} );
					}
				}
				return result;
			} ).then( function ( result ) {
				if ( result.labels.length > 60 ) {
					throw new Error( 'Found ' + result.labels.length + ' labels; 60 is the most for one upload. Put each label once (quantities go in the table).' );
				}
				match( result.labels, data.form_labels || [] );
				revokePreviews();
				result.labels.forEach( function ( l ) {
					l.preview = URL.createObjectURL( new Blob( [ l.svg ], { type: 'image/svg+xml' } ) );
				} );
				draft = Object.assign( result, { name: name, text: text, replace_form: true } );
				status = '';
				draw();
			} );
		}

		function revokePreviews() {
			( draft ? draft.labels : [] ).forEach( function ( l ) {
				if ( l.preview ) {
					URL.revokeObjectURL( l.preview );
				}
			} );
		}

		function payloadLabels() {
			return rows().map( function ( l ) {
				return { id: l.id, name: l.name, width_in: +l.width_in, height_in: +l.height_in, shape: l.shape, corner_in: l.corner_in, material: l.material, quantity: +l.quantity || 0, checks: l.checks };
			} );
		}

		function post( body ) {
			return YP.request( api( 'admin/order/' + orderId + '/print-art' ), {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify( body )
			} );
		}

		function saveDraft() {
			var list = draft.labels;
			busy = true;
			draw();
			setStatus( 'Saving…' );
			var saved;
			post( { name: draft.name, new_upload: true, replace_form: draft.replace_form !== false, labels: payloadLabels() } ).then( function ( d ) {
				saved = d;
				var chain = Promise.resolve();
				d.art.labels.forEach( function ( row, i ) {
					chain = chain.then( function () {
						setStatus( 'Uploading label ' + ( i + 1 ) + ' of ' + list.length + '…' );
						return YP.request( api( 'admin/order/' + orderId + '/print-art/' + row.id + '/file' ), {
							method: 'POST',
							headers: { 'Content-Type': 'image/svg+xml' },
							body: list[ i ].svg
						} );
					} );
				} );
				return chain;
			} ).then( function () {
				revokePreviews();
				draft = null;
				busy = false;
				status = 'Saved. Send each material to VersaWorks below, or print from the Production view or Print runs.';
				return load();
			} ).catch( function ( error ) {
				busy = false;
				if ( saved ) {
					// Some files made it: show what's on the server.
					draft = null;
					status = '<span class="yp-form__error">' + esc( error.message ) + ' Upload the file again to finish.</span>';
					return load();
				}
				draw();
				setStatus( '<span class="yp-form__error">' + esc( error.message ) + '</span>' );
			} );
		}

		function saveChanges( replace ) {
			busy = true;
			return post( { labels: payloadLabels(), replace_form: null == replace ? !! data.art.replace_form : replace } ).then( function ( d ) {
				data = d;
				dirty = false;
				busy = false;
				draw();
			} ).catch( function ( error ) {
				busy = false;
				setStatus( '<span class="yp-form__error">' + esc( error.message ) + '</span>' );
				throw error;
			} );
		}

		function slug( text ) {
			return YP.sheetTools && YP.sheetTools.slug ? YP.sheetTools.slug( text ) : String( text || '' ).toLowerCase().replace( /[^a-z0-9]+/g, '-' ).replace( /^-|-$/g, '' );
		}

		function sheets( materials, send ) {
			var printer = window.YPLabelPrint;
			var tools = YP.sheetTools;
			if ( ! printer || ! tools ) {
				setStatus( '<span class="yp-form__error">The print tools didn’t load. Reload the page.</span>' );
				return;
			}
			var ready = dirty ? saveChanges() : Promise.resolve();
			busy = true;
			ready.then( function () {
				busy = true;
				draw();
				var mats = byMaterial();
				var s = tools.printSettings();
				var o = data.order;
				var number = ( /^\d+$/.test( String( o.number ) ) ? '#' : '' ) + o.number;
				var made = [];
				var stationUp = false;
				var chain = Promise.resolve();
				materials.forEach( function ( m, i ) {
					var list = mats.groups[ m ] || [];
					if ( ! list.length ) {
						return;
					}
					var pieces = list.reduce( function ( a, l ) { return a + l.quantity; }, 0 );
					var group = {
						key: String( o.id ),
						label: 'Order ' + number + ' · ' + ( o.customer || 'Guest' ) + ' · ' + plural( pieces, 'label' ),
						code: printer.packCode ? printer.packCode( o.id, m ) : ''
					};
					var items = list.map( function ( l ) {
						return {
							svgData: null,
							file: { url: l.url, mime: 'image/svg+xml', exact: true },
							values: {},
							width_in: l.width_in,
							height_in: l.height_in,
							shape: l.shape,
							corner: '',
							cornerIn: l.corner_in,
							quantity: l.quantity,
							copies: null,
							note: '',
							holoBorderIn: 0,
							group: group,
							labelKey: 'art:' + l.id
						};
					} );
					// About 200 labels a file (Sheet setup "Labels per file").
					var parts = printer.splitItems ? printer.splitItems( items, s.perFile ) : [ items ];
					// Each order's sheets numbered across every file (Scan-to-pack needs them all).
					var numbers = parts.length > 1 && printer.sheetNumbers ? printer.sheetNumbers( parts, { sheetWidthIn: s.width, marginIn: s.margin, gapIn: s.gapMm / 25.4, maxLengthIn: s.length, panels: panelsOn(), jobName: 'x' } ) : [];
					parts.forEach( function ( part, j ) {
						var partName = parts.length > 1 ? ' · file ' + ( j + 1 ) + ' of ' + parts.length : '';
						var n = part.reduce( function ( a, it ) { return a + it.quantity; }, 0 );
						chain = chain.then( function () {
							var filename = 'order-' + slug( o.number ) + ( m ? '-' + slug( m ) : '' ) + ( parts.length > 1 ? '-part-' + ( j + 1 ) + '-of-' + parts.length : '' ) + '-sheet.pdf';
							return printer.sheetPdf( part, {
								sheetWidthIn: s.width,
								marginIn: s.margin,
								gapIn: s.gapMm / 25.4,
								maxLengthIn: s.length,
								cornerIn: tools.cornerIn( s ),
								qrSvgs: {},
								panels: panelsOn(),
								sheetNumbers: numbers[ j ] || null,
								jobName: 'Order ' + number + ' · ' + ( o.customer || 'Guest' ) + ( m ? ' · ' + m : '' ) + partName,
								onProgress: function ( done, total ) {
									setStatus( 'Drawing ' + esc( m ) + esc( partName ) + ( materials.length > 1 ? ' (material ' + ( i + 1 ) + ' of ' + materials.length + ')' : '' ) + '… ' + done + ' of ' + total );
								}
							} ).then( function ( result ) {
								var line = n.toLocaleString() + ' on ' + esc( m ) + esc( partName ) + ', ' + result.length.toFixed( 1 ) + '"' + ( result.pages > 1 ? ' (' + result.pages + ' pages)' : '' ) +
									( result.panelMiss ? ' as a plain sheet (' + esc( result.panelMiss ) + ')' : '' );
								if ( ! send ) {
									saveBlob( result.blob, filename );
									made.push( line );
									return new Promise( function ( r ) { setTimeout( r, 400 ); } );
								}
								var keys = part.filter( function ( it ) { return false !== it.lastPart; } ).map( function ( it ) { return it.labelKey; } );
								return tools.upload( { order_id: o.id, material: m, filename: filename, keys: keys }, result.blob, result, function ( sent, size ) {
									setStatus( 'Sending ' + esc( m ) + esc( partName ) + ' to the print station… ' + Math.round( sent / size * 100 ) + '%' );
								} ).then( function ( res ) {
									stationUp = !! ( res && res.script_online );
									made.push( line );
								} );
							} );
						} );
					} );
				} );
				return chain.then( function () {
					busy = false;
					draw();
					setStatus( send
						? 'Sent to VersaWorks: ' + made.join( '; ' ) + '.' + ( stationUp ? ' The print station is dropping it in the hot folder now.' : ' <b>The print station on the print computer isn’t on</b>, so it’ll go in when it starts.' )
						: 'Downloaded: ' + made.join( '; ' ) + '.' );
				} );
			} ).catch( function ( error ) {
				busy = false;
				draw();
				setStatus( '<span class="yp-form__error">Couldn’t make the sheet: ' + esc( error.message ) + '</span>' );
			} );
		}

		host.addEventListener( 'change', function ( e ) {
			var t = e.target;
			if ( t.matches( '[data-ypn-pa-file]' ) ) {
				readFile( t.files && t.files[ 0 ] );
				return;
			}
			if ( t.matches( '[data-ypn-pa-replace]' ) ) {
				if ( draft ) {
					draft.replace_form = t.checked;
				} else {
					saveChanges( t.checked ).catch( function () {} );
				}
				return;
			}
			var field = t.getAttribute( 'data-ypn-pa-f' );
			var tr = t.closest( '[data-ypn-pa-row]' );
			if ( ! field || ! tr ) {
				return;
			}
			var l = rows()[ +tr.getAttribute( 'data-ypn-pa-row' ) ];
			if ( 'match' === field ) {
				var f = ( data.form_labels || [] ).filter( function ( x ) { return x.key === t.value; } )[ 0 ];
				l.match = t.value;
				if ( f ) {
					l.quantity = f.quantity;
					l.material = f.material;
				}
			} else if ( 'quantity' === field ) {
				l.quantity = Math.max( 0, parseInt( t.value, 10 ) || 0 );
			} else if ( 'width_in' === field || 'height_in' === field ) {
				var v = parseFloat( t.value );
				if ( v >= 0.1 ) {
					l[ field ] = v;
				}
			} else {
				l[ field ] = t.value;
			}
			if ( ! draft ) {
				dirty = true;
			}
			draw();
		} );

		host.addEventListener( 'click', function ( e ) {
			var t = e.target.closest( 'button' );
			if ( ! t || busy ) {
				return;
			}
			if ( t.hasAttribute( 'data-ypn-pa-save' ) ) {
				var missing = draft.labels.filter( function ( l ) { return ! ( l.quantity > 0 ) || ! l.material; } );
				if ( missing.length ) {
					setStatus( '<span class="yp-form__error">Give every label a quantity and a material first (0 leaves a label off).</span>' );
					return;
				}
				saveDraft();
			} else if ( t.hasAttribute( 'data-ypn-pa-cancel' ) ) {
				revokePreviews();
				draft = null;
				status = '';
				draw();
			} else if ( t.hasAttribute( 'data-ypn-pa-scale' ) ) {
				parse( draft.name, draft.text, +t.getAttribute( 'data-ypn-pa-scale' ) ).catch( function ( error ) {
					setStatus( '<span class="yp-form__error">' + esc( error.message ) + '</span>' );
				} );
			} else if ( t.hasAttribute( 'data-ypn-pa-update' ) ) {
				saveChanges().then( function () { setStatus( 'Saved.' ); } ).catch( function () {} );
			} else if ( t.hasAttribute( 'data-ypn-pa-send' ) ) {
				sheets( [ t.getAttribute( 'data-ypn-pa-send' ) ], true );
			} else if ( t.hasAttribute( 'data-ypn-pa-pdf' ) ) {
				sheets( byMaterial().order, false );
			} else if ( t.hasAttribute( 'data-ypn-pa-remove' ) ) {
				confirmRemove = true;
				draw();
			} else if ( t.hasAttribute( 'data-ypn-pa-remove-no' ) ) {
				confirmRemove = false;
				draw();
			} else if ( t.hasAttribute( 'data-ypn-pa-remove-yes' ) ) {
				confirmRemove = false;
				YP.request( api( 'admin/order/' + orderId + '/print-art' ), { method: 'DELETE' } ).then( function ( d ) {
					data = d;
					status = 'Removed. The order’s form labels print again.';
					draw();
				} ).catch( function ( error ) {
					setStatus( '<span class="yp-form__error">' + esc( error.message ) + '</span>' );
				} );
			}
		} );

		// Drop a file on the card.
		host.addEventListener( 'dragover', function ( e ) {
			e.preventDefault();
			host.classList.add( 'is-dragging' );
		} );
		host.addEventListener( 'dragleave', function () {
			host.classList.remove( 'is-dragging' );
		} );
		host.addEventListener( 'drop', function ( e ) {
			e.preventDefault();
			host.classList.remove( 'is-dragging' );
			if ( busy ) {
				return;
			}
			readFile( e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[ 0 ] );
		} );

		load();
	};
}() );
