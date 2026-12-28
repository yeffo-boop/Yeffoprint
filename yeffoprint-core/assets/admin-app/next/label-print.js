/**
 * Label pictures and print-ready PDFs for the production view
 * (design-sheet.js), drawn from the same SVG template files and the
 * same renderer (label-svg.js) as the site's live preview, so what
 * Jeff sees and prints is what the customer saw.
 *
 * Direct request (2026-12-07): "a view of what each label should look
 * like using the same preview as the site" and "the final label file
 * with their customizations and the cutline added so I can just print
 * it", then "a print ready file with the correct label quantity of each
 * already done".
 *
 *   YPLabelPrint.image( svgData, values, { widthPx, qrSvgs } )   -> Promise<canvas>
 *   YPLabelPrint.labelPdf( item, opts )                         -> Promise<Blob>  one label, cut line
 *   YPLabelPrint.sheetPdf( items, opts )                        -> Promise<{ blob, pages, length, sections }>  every label × its quantity, one file
 *
 * An item is { svg, values, width_in, height_in, shape, corner, cornerIn, copies, quantity, holoBorderIn, file }.
 * cornerIn (inches) overrides corner for art whose cut line had its own radius.
 * file ({ url, mime, exact }): a customer's own print-ready file is the art
 * instead of a template (Custom Labels rows, print-file.js).
 * holoBorderIn > 0 (holographic labels whose customer wanted the border)
 * shrinks the printed art inside the cut by that much on every side and
 * leaves the strip unprinted, so bare holo vinyl frames the label; the
 * cut line and finished size don't change.
 *
 * The PDF matches the server's YeffoPrint_Cut_Pdf (stickers, food
 * labels): art at its exact size with 1/16" bleed (edge pixels grown
 * outward), cut path stroked 0.25 pt in the spot color "CutContour",
 * overprint, which Roland VersaWorks reads as the cut line. Art is a
 * 600 ppi JPEG; on a sheet each different label is embedded once and
 * placed as many times as it's ordered, so a 1,000-label sheet stays
 * small.
 */
( function () {
	'use strict';

	var BLEED_IN = 0.0625;
	var CORNER_IN = 2 / 25.4; // Jeff's usual 2mm rounded corner.
	var STROKE_PT = 0.25;
	// Job name line on sheets: text size and the strip it sits in (inches).
	var JOB_PT = 7;
	var JOB_STRIP_IN = 0.25;
	var PPI = 600;

	/* ---------- QR codes for print run headers (Scan-to-pack) ---------- */

	var ALNUM = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:';
	// Version 1 and 2 codes, strongest error correction first:
	// [ data bytes, error correction bytes, level bits ].
	var QR_LEVELS = {
		1: [ [ 9, 17, 2 ], [ 13, 13, 3 ], [ 16, 10, 0 ] ],
		2: [ [ 16, 28, 2 ], [ 22, 22, 3 ], [ 28, 16, 0 ] ]
	};

	function gfMul( a, b ) {
		var z = 0;
		for ( var i = 7; i >= 0; i-- ) {
			z = ( z << 1 ) ^ ( ( z >> 7 ) * 0x11D );
			z ^= ( ( b >> i ) & 1 ) * a;
		}
		return z;
	}

	/** Reed-Solomon error correction bytes for one block. */
	function qrEcc( data, count ) {
		var gen = [];
		for ( var g = 0; g < count; g++ ) {
			gen.push( g === count - 1 ? 1 : 0 );
		}
		var root = 1;
		for ( var i = 0; i < count; i++ ) {
			for ( var j = 0; j < count; j++ ) {
				gen[ j ] = gfMul( gen[ j ], root ) ^ ( j + 1 < count ? gen[ j + 1 ] : 0 );
			}
			root = gfMul( root, 2 );
		}
		var out = gen.map( function () { return 0; } );
		data.forEach( function ( byte ) {
			var factor = byte ^ out.shift();
			out.push( 0 );
			gen.forEach( function ( c, k ) { out[ k ] ^= gfMul( c, factor ); } );
		} );
		return out;
	}

	var QR_MASKS = [
		function ( x, y ) { return 0 === ( x + y ) % 2; },
		function ( x, y ) { return 0 === y % 2; },
		function ( x ) { return 0 === x % 3; },
		function ( x, y ) { return 0 === ( x + y ) % 3; },
		function ( x, y ) { return 0 === ( Math.floor( x / 3 ) + Math.floor( y / 2 ) ) % 2; },
		function ( x, y ) { return 0 === x * y % 2 + x * y % 3; },
		function ( x, y ) { return 0 === ( x * y % 2 + x * y % 3 ) % 2; },
		function ( x, y ) { return 0 === ( ( x + y ) % 2 + x * y % 3 ) % 2; }
	];

	/** The standard's score for how hard a masked code is to read; lowest wins. */
	function qrPenalty( grid ) {
		var n = grid.length, score = 0, dark = 0;
		var lines = grid.map( function ( row ) { return row.join( '' ); } );
		for ( var x = 0; x < n; x++ ) {
			lines.push( grid.map( function ( row ) { return row[ x ]; } ).join( '' ) );
		}
		lines.forEach( function ( line ) {
			( line.match( /0{5,}|1{5,}/g ) || [] ).forEach( function ( run ) { score += run.length - 2; } );
			for ( var i = 0; i + 11 <= n; i++ ) {
				var part = line.substr( i, 11 );
				if ( '10111010000' === part || '00001011101' === part ) {
					score += 40;
				}
			}
		} );
		for ( var r = 0; r < n; r++ ) {
			for ( var c = 0; c < n; c++ ) {
				dark += grid[ r ][ c ];
				if ( r && c && grid[ r ][ c ] === grid[ r - 1 ][ c ] && grid[ r ][ c ] === grid[ r ][ c - 1 ] && grid[ r ][ c ] === grid[ r - 1 ][ c - 1 ] ) {
					score += 3;
				}
			}
		}
		return score + 10 * Math.floor( Math.abs( dark * 20 - n * n * 10 ) / ( n * n ) );
	}

	/**
	 * Rows of 1 (black) and 0 for a pack code. Only what pack codes need:
	 * capital letters, digits and $%*+-./: up to 38 characters (21 squares
	 * a side up to 20, else 25). Null for anything else.
	 */
	function qrGrid( text ) {
		text = String( text );
		if ( ! text || text.length > 38 || /[^0-9A-Z $%*+\-.\/:]/.test( text ) ) {
			return null;
		}
		var bits = '';
		function put( value, len ) {
			bits += ( '00000000000' + value.toString( 2 ) ).slice( -len );
		}
		put( 2, 4 );
		put( text.length, 9 );
		for ( var i = 0; i < text.length; i += 2 ) {
			var hi = ALNUM.indexOf( text[ i ] );
			if ( i + 1 < text.length ) {
				put( hi * 45 + ALNUM.indexOf( text[ i + 1 ] ), 11 );
			} else {
				put( hi, 6 );
			}
		}
		var version = bits.length <= 16 * 8 ? 1 : 2;
		var level = QR_LEVELS[ version ].filter( function ( l ) { return bits.length <= l[ 0 ] * 8; } )[ 0 ];
		bits += '0000'.slice( 0, level[ 0 ] * 8 - bits.length );
		while ( bits.length % 8 ) {
			bits += '0';
		}
		var data = bits.match( /.{8}/g ).map( function ( b ) { return parseInt( b, 2 ); } );
		for ( var pad = 0xEC; data.length < level[ 0 ]; pad ^= 0xEC ^ 0x11 ) {
			data.push( pad );
		}
		var stream = data.concat( qrEcc( data, level[ 1 ] ) ).map( function ( b ) { return ( '0000000' + b.toString( 2 ) ).slice( -8 ); } ).join( '' );

		var n = 17 + 4 * version;
		var grid = [], fixed = [];
		for ( var r = 0; r < n; r++ ) {
			grid.push( [] );
			fixed.push( [] );
			for ( var c = 0; c < n; c++ ) {
				grid[ r ].push( 0 );
				fixed[ r ].push( false );
			}
		}
		function set( x, y, on ) {
			if ( x >= 0 && y >= 0 && x < n && y < n ) {
				grid[ y ][ x ] = on ? 1 : 0;
				fixed[ y ][ x ] = true;
			}
		}
		function square( cx, cy, reach, light ) {
			for ( var dy = -reach; dy <= reach; dy++ ) {
				for ( var dx = -reach; dx <= reach; dx++ ) {
					set( cx + dx, cy + dy, light.indexOf( Math.max( Math.abs( dx ), Math.abs( dy ) ) ) < 0 );
				}
			}
		}
		function format( mask ) {
			var head = level[ 2 ] << 3 | mask, rem = head;
			for ( var k = 0; k < 10; k++ ) {
				rem = ( rem << 1 ) ^ ( ( rem >> 9 ) * 0x537 );
			}
			var word = ( head << 10 | rem ) ^ 0x5412;
			for ( var b = 0; b < 15; b++ ) {
				var on = ( word >> b ) & 1;
				set( 8, b < 6 ? b : ( b < 8 ? b + 1 : n - 15 + b ), on );
				set( b < 8 ? n - 1 - b : ( 8 === b ? 7 : 14 - b ), 8, on );
			}
			set( 8, n - 8, 1 );
		}
		for ( var t = 0; t < n; t++ ) {
			set( 6, t, 0 === t % 2 );
			set( t, 6, 0 === t % 2 );
		}
		square( 3, 3, 4, [ 2, 4 ] );
		square( n - 4, 3, 4, [ 2, 4 ] );
		square( 3, n - 4, 4, [ 2, 4 ] );
		if ( 2 === version ) {
			square( 18, 18, 2, [ 1 ] );
		}
		format( 0 );

		// The data zigzags up and down in columns two wide, from the right.
		var at = 0, up = true;
		for ( var right = n - 1; right >= 1; right -= 2 ) {
			if ( 6 === right ) {
				right = 5;
			}
			for ( var v = 0; v < n; v++ ) {
				for ( var side = 0; side < 2; side++ ) {
					var px = right - side, py = up ? n - 1 - v : v;
					if ( ! fixed[ py ][ px ] ) {
						grid[ py ][ px ] = '1' === stream[ at++ ] ? 1 : 0;
					}
				}
			}
			up = ! up;
		}

		var plain = grid, best = null, bestScore = Infinity;
		QR_MASKS.forEach( function ( flip, mask ) {
			grid = plain.map( function ( row, y ) {
				return row.map( function ( on, x ) { return ! fixed[ y ][ x ] && flip( x, y ) ? 1 - on : on; } );
			} );
			format( mask );
			var score = qrPenalty( grid );
			if ( score < bestScore ) {
				best = grid;
				bestScore = score;
			}
		} );
		return best;
	}

	/** "P<order id>:<MATERIAL>" on print run headers; same rule as the Pack screen's material tag. */
	function packCode( orderId, material ) {
		var tag = String( material || '' ).normalize( 'NFD' ).replace( /[\u0300-\u036f]/g, '' ).toUpperCase().replace( /[^A-Z0-9]/g, '' ).slice( 0, 6 );
		return 'P' + orderId + ( tag ? ':' + tag : '' );
	}

	/** One sheet of several: "P1188:WHITEG:2/3". A lone sheet keeps the plain code. */
	function sheetCode( base, k, total ) {
		return base && total > 1 ? base + ':' + k + '/' + total : base;
	}

	// Header codes are this big whatever they say, about 0.0105" a square.
	// class-cut-pdf.php prints the same size in the same spot.
	var QR_IN = 0.22;
	// On a panel the code reaches up into the empty edge above the order
	// line, so it takes no extra vinyl and has white space all around.
	var QR_RISE_IN = 0.08;
	// A plain sheet has no such edge: its order headers are this tall.
	var GROUP_STRIP_IN = 0.34;

	/** Black boxes of a pack code's QR code, right edge at right, top at top (inches). */
	function qrRects( code, right, top ) {
		var grid = qrGrid( code );
		var rects = [];
		if ( ! grid ) {
			return rects;
		}
		var m = QR_IN / grid.length;
		grid.forEach( function ( row, y ) {
			row.join( '' ).replace( /1+/g, function ( run, x ) {
				rects.push( { x: right - QR_IN + x * m, y: top + y * m, w: run.length * m, h: m } );
			} );
		} );
		return rects;
	}

	/* ---------- Fonts (an SVG drawn as an image can't load them itself) ---------- */

	var fontCssCache = {};

	function toDataUrl( url ) {
		return fetch( url ).then( function ( r ) { return r.blob(); } ).then( function ( blob ) {
			return new Promise( function ( resolve ) {
				var reader = new FileReader();
				reader.onload = function () { resolve( reader.result ); };
				reader.onerror = function () { resolve( url ); };
				reader.readAsDataURL( blob );
			} );
		} );
	}

	/** @font-face rules for the families the label uses, font files inlined. */
	function fontCss( families ) {
		var key = families.slice().sort().join( '|' );
		if ( ! key ) {
			return Promise.resolve( '' );
		}
		if ( fontCssCache[ key ] ) {
			return fontCssCache[ key ];
		}
		var sources = [];
		Array.prototype.forEach.call( document.styleSheets, function ( sheet ) {
			var rules = null;
			try {
				rules = sheet.cssRules;
			} catch ( e ) {
				if ( sheet.href && /fonts\.googleapis\.com/.test( sheet.href ) ) {
					sources.push( fetch( sheet.href ).then( function ( r ) { return r.text(); } ).catch( function () { return ''; } ) );
				}
				return;
			}
			var css = '';
			Array.prototype.forEach.call( rules || [], function ( rule ) {
				if ( window.CSSFontFaceRule && rule instanceof window.CSSFontFaceRule ) {
					css += rule.cssText.replace( /url\((['"]?)([^'")]+)\1\)/g, function ( m, q, u ) {
						try {
							return 'url("' + new URL( u, sheet.href || location.href ).href + '")';
						} catch ( err ) {
							return m;
						}
					} ) + '\n';
				}
			} );
			sources.push( Promise.resolve( css ) );
		} );

		fontCssCache[ key ] = Promise.all( sources ).then( function ( parts ) {
			var wanted = families.map( function ( f ) { return f.toLowerCase(); } );
			var faces = ( parts.join( '\n' ).match( /@font-face\s*{[^}]*}/g ) || [] ).filter( function ( face ) {
				var m = face.match( /font-family:\s*['"]?([^;'"]+)/i );
				return m && wanted.indexOf( m[ 1 ].trim().toLowerCase() ) !== -1;
			} ).filter( function ( face ) {
				var range = face.match( /unicode-range:\s*([^;]+)/i );
				return ! range || /U\+0000-00FF/i.test( range[ 1 ] );
			} );
			return Promise.all( faces.map( function ( face ) {
				var m = face.match( /url\((['"]?)([^'")]+)\1\)/ );
				if ( ! m || /^data:/.test( m[ 2 ] ) ) {
					return face;
				}
				return toDataUrl( m[ 2 ] ).then( function ( data ) {
					return face.replace( m[ 0 ], 'url("' + data + '")' );
				} ).catch( function () { return ''; } );
			} ) ).then( function ( list ) { return list.join( '\n' ); } );
		} ).catch( function () { return ''; } );

		return fontCssCache[ key ];
	}

	/** The template's preview font (set per Template), loaded once like the product page does. */
	var loadedFonts = {};
	function loadPreviewFont( name ) {
		if ( ! name || loadedFonts[ name ] ) {
			return;
		}
		loadedFonts[ name ] = true;
		var link = document.createElement( 'link' );
		link.rel = 'stylesheet';
		link.crossOrigin = 'anonymous';
		link.href = 'https://fonts.googleapis.com/css2?family=' + encodeURIComponent( name ).replace( /%20/g, '+' ) + ':wght@400;500;600;700&display=swap';
		document.head.appendChild( link );
	}

	function svgDataUrl( markup ) {
		return 'data:image/svg+xml;base64,' + window.btoa( unescape( encodeURIComponent( markup ) ) );
	}

	/* ---------- One label as a canvas ---------- */

	var host = null;
	function offscreenHost() {
		if ( ! host ) {
			host = document.createElement( 'div' );
			host.setAttribute( 'aria-hidden', 'true' );
			host.style.cssText = 'position:fixed;left:-10000px;top:0;width:480px;pointer-events:none;opacity:0;';
			document.body.appendChild( host );
		}
		return host;
	}

	/** Each color part's pick from the label's saved values, as { part: hex }. */
	function colorsFor( svgData, values ) {
		var colors = {};
		( svgData.parts || [] ).forEach( function ( part ) {
			var hex = values[ part.field_id ];
			if ( /^#[0-9a-f]{3,8}$/i.test( hex || '' ) ) {
				colors[ part.key ] = hex;
			}
		} );
		return colors;
	}

	/**
	 * Draws the label with the site's renderer (text fitted to its boxes,
	 * colors applied), then bakes it into a self-contained SVG string
	 * (fonts and QR codes inlined) and returns its size.
	 */
	/*
	 * A customer logo (logo-upload.js) is a picture on the site; an SVG
	 * drawn as an image can't load outside pictures, so each logo is
	 * fetched once and inlined as a data URL before the label is drawn.
	 */
	var logoDataCache = {};

	function logoBase() {
		var root = window.yeffoprintAdminApp && window.yeffoprintAdminApp.restUrl ? window.yeffoprintAdminApp.restUrl : '/wp-json/yeffoprint-core/v1/';
		return root + 'logo-files/';
	}

	function logoCodes( values ) {
		var codes = [];
		Object.keys( values || {} ).forEach( function ( key ) {
			var m = /^([A-Z0-9]{12})\|[a-z0-9-]+\|(s|m|l)\|(orig|text)/.exec( String( values[ key ] || '' ) );
			if ( m ) {
				codes.push( m[ 1 ] );
			}
		} );
		return codes;
	}

	function loadLogos( values ) {
		return Promise.all( logoCodes( values ).map( function ( code ) {
			if ( ! logoDataCache[ code ] ) {
				logoDataCache[ code ] = toDataUrl( logoBase() + code ).catch( function () { return ''; } );
			}
			return logoDataCache[ code ].then( function ( data ) { return [ code, data ]; } );
		} ) ).then( function ( pairs ) {
			var out = {};
			pairs.forEach( function ( p ) { out[ p[ 0 ] ] = p[ 1 ]; } );
			return out;
		} );
	}

	function bake( svgData, values, opts ) {
		return loadLogos( values ).then( function ( logos ) {
			return bakeWithLogos( svgData, values, opts, logos );
		} );
	}

	function bakeWithLogos( svgData, values, opts, logos ) {
		loadPreviewFont( svgData.preview_font );
		var box = document.createElement( 'div' );
		box.style.width = '480px';
		box.style.aspectRatio = ( svgData.width || 2 ) + ' / ' + ( svgData.height || 1 );
		offscreenHost().appendChild( box );

		var qrSvgs = opts.qrSvgs || {};
		var label = window.YPLabelSvg.mount( box, svgData, {
			colors: colorsFor( svgData, values ),
			values: values,
			placeholders: {},
			hideEmpty: true,
			note: opts.note || '',
			font: svgData.preview_font || '',
			qrUrl: function ( text ) {
				return qrSvgs[ text ] ? svgDataUrl( qrSvgs[ text ] ) : '';
			},
			logoUrl: function ( code ) {
				return logos[ code ] || '';
			}
		} );
		if ( ! label ) {
			box.remove();
			return Promise.reject( new Error( 'This template’s SVG file could not be drawn.' ) );
		}

		var ready = document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve();
		return ready.then( function () {
			label.refit();
			var svgEl = label.svg;
			var clone = svgEl.cloneNode( true );
			var families = {};
			var live = svgEl.querySelectorAll( 'text, tspan' );
			var copies = clone.querySelectorAll( 'text, tspan' );
			Array.prototype.forEach.call( live, function ( el, i ) {
				var cs = window.getComputedStyle( el );
				var copy = copies[ i ];
				if ( ! copy ) {
					return;
				}
				copy.style.fontSize = cs.fontSize;
				copy.style.fontFamily = cs.fontFamily;
				copy.style.fontWeight = cs.fontWeight;
				copy.style.fontStyle = cs.fontStyle;
				copy.style.letterSpacing = cs.letterSpacing;
				cs.fontFamily.split( ',' ).forEach( function ( f ) {
					f = f.replace( /['"]/g, '' ).trim();
					if ( f && ! /^(serif|sans-serif|monospace|system-ui|cursive)$/i.test( f ) ) {
						families[ f ] = 1;
					}
				} );
			} );
			Array.prototype.forEach.call( clone.querySelectorAll( '.yp-svg-hl' ), function ( el ) { el.classList.remove( 'yp-svg-hl' ); } );
			clone.setAttribute( 'xmlns', 'http://www.w3.org/2000/svg' );
			clone.setAttribute( 'xmlns:xlink', 'http://www.w3.org/1999/xlink' );
			clone.style.removeProperty( 'width' );
			clone.style.removeProperty( 'height' );
			clone.style.removeProperty( 'display' );

			var vb = ( svgEl.getAttribute( 'viewBox' ) || '' ).split( /[\s,]+/ ).map( Number );
			var vw = vb.length === 4 && vb[ 2 ] ? vb[ 2 ] : ( svgData.width || 2 );
			var vh = vb.length === 4 && vb[ 3 ] ? vb[ 3 ] : ( svgData.height || 1 );
			box.remove();

			return fontCss( Object.keys( families ) ).then( function ( css ) {
				if ( css ) {
					var style = document.createElementNS( 'http://www.w3.org/2000/svg', 'style' );
					style.textContent = css;
					clone.insertBefore( style, clone.firstChild );
				}
				return { clone: clone, ratio: vh / vw };
			} );
		} );
	}

	function loadImage( src ) {
		return new Promise( function ( resolve, reject ) {
			var img = new Image();
			img.onload = function () { resolve( img ); };
			img.onerror = function () { reject( new Error( 'The label picture could not be drawn.' ) ); };
			img.src = src;
		} );
	}

	/**
	 * The label as a canvas: widthPx wide at the file's own shape, or,
	 * with trimW/trimH (px), exactly that size with the art covering it
	 * (centered; a file a little off the size's shape loses a sliver at
	 * the edges rather than leaving white). bg paints behind first.
	 *
	 * Holographic border (opts.border = { in, widthIn, shape, cornerIn,
	 * edge }): the customer asked for a bare strip of holo vinyl around
	 * the label, so the art (and its background) shrinks to fit inside
	 * the cut by `in` inches on every side and the strip stays unprinted
	 * (white = no ink). The canvas, and so the cut line, keep the label's
	 * full size. `edge` paints the strip instead (a silver hint for the
	 * on-screen preview; never set for print files).
	 */
	/**
	 * A customer's own print-ready file as the art (Custom Labels rows,
	 * print-file.js): drawn, trimmed to the art (crop marks and white
	 * margins off), in the same { clone, ratio } shape bake() gives, so
	 * image() covers the label with it exactly like a template.
	 */
	function fileArt( file ) {
		if ( ! window.YPPrintFile ) {
			return Promise.reject( new Error( 'The file reader didn’t load. Reload the page.' ) );
		}
		return window.YPPrintFile.render( file.url, file.mime ).then( function ( rendered ) {
			// Already cut to the label's edge (uploaded art, print-art.js):
			// no trimming, white margins included.
			if ( file.exact ) {
				return { canvas: rendered.canvas, ratio: rendered.canvas.height / rendered.canvas.width };
			}
			var check = window.YPPrintFile.analyze( rendered, file.widthMm || 0, file.heightMm || 0 );
			var art = window.YPPrintFile.crop( rendered, check.box );
			return { canvas: art, ratio: art.height / art.width };
		} );
	}

	function image( svgData, values, opts ) {
		opts = opts || {};
		var source = opts.file ? fileArt( opts.file ) : bake( svgData, values, opts );
		return source.then( function ( baked ) {
			var w, h, dw, dh;
			if ( opts.trimW && opts.trimH ) {
				w = opts.trimW;
				h = opts.trimH;
			} else {
				w = opts.widthPx || 600;
				h = Math.round( w * baked.ratio );
			}
			var inset = borderInset( opts.border, w );
			var iw = Math.max( 1, w - 2 * inset );
			var ih = Math.max( 1, h - 2 * inset );
			dw = Math.max( iw, ih / baked.ratio );
			dh = dw * baked.ratio;
			var drawable;
			if ( baked.canvas ) {
				drawable = Promise.resolve( baked.canvas );
			} else {
				baked.clone.setAttribute( 'width', Math.round( dw ) );
				baked.clone.setAttribute( 'height', Math.round( dh ) );
				baked.clone.setAttribute( 'preserveAspectRatio', 'none' );
				var markup = new XMLSerializer().serializeToString( baked.clone );
				drawable = loadImage( 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent( markup ) );
			}
			return drawable.then( function ( img ) {
				var c = document.createElement( 'canvas' );
				c.width = w;
				c.height = h;
				var ctx = c.getContext( '2d' );
				if ( inset > 0 ) {
					ctx.fillStyle = '#ffffff';
					ctx.fillRect( 0, 0, w, h );
					if ( opts.border.edge ) {
						var g = ctx.createLinearGradient( 0, 0, w, h );
						g.addColorStop( 0, '#e8edf3' );
						g.addColorStop( 0.35, '#c9d3df' );
						g.addColorStop( 0.5, '#f4e9f7' );
						g.addColorStop( 0.65, '#d3e9ef' );
						g.addColorStop( 1, '#dfe3ea' );
						ctx.save();
						shapePath( ctx, opts.border.shape, 0, 0, w, h, cornerPx( opts.border, w, 0 ) );
						ctx.fillStyle = g;
						ctx.fill();
						ctx.restore();
					}
					ctx.save();
					shapePath( ctx, opts.border.shape, inset, inset, iw, ih, cornerPx( opts.border, w, inset ) );
					ctx.clip();
				}
				if ( opts.background ) {
					ctx.fillStyle = opts.background;
					ctx.fillRect( inset, inset, iw, ih );
				}
				ctx.drawImage( img, ( w - dw ) / 2, ( h - dh ) / 2, dw, dh );
				if ( inset > 0 ) {
					ctx.restore();
				}
				c.yeffoRatioOff = Math.abs( baked.ratio - h / w ) / ( h / w ) > 0.04;
				return c;
			} );
		} );
	}

	/** The holographic border in canvas px (0 when none). */
	function borderInset( border, canvasW ) {
		if ( ! border || ! ( border.in > 0 ) || ! ( border.widthIn > 0 ) ) {
			return 0;
		}
		return Math.round( border.in / border.widthIn * canvasW );
	}

	/** The printed area's corner radius, px: the cut's radius less the border, so the strip is even all round. */
	function cornerPx( border, canvasW, inset ) {
		var r = ( border.cornerIn || 0 ) / border.widthIn * canvasW;
		return Math.max( 0, r - inset );
	}

	function shapePath( ctx, shape, x, y, w, h, r ) {
		ctx.beginPath();
		if ( 'circle' === shape ) {
			var d = Math.min( w, h );
			ctx.arc( x + w / 2, y + h / 2, d / 2, 0, Math.PI * 2 );
			return;
		}
		r = Math.min( r || 0, w / 2, h / 2 );
		ctx.moveTo( x + r, y );
		ctx.lineTo( x + w - r, y );
		ctx.arcTo( x + w, y, x + w, y + r, r );
		ctx.lineTo( x + w, y + h - r );
		ctx.arcTo( x + w, y + h, x + w - r, y + h, r );
		ctx.lineTo( x + r, y + h );
		ctx.arcTo( x, y + h, x, y + h - r, r );
		ctx.lineTo( x, y + r );
		ctx.arcTo( x, y, x + r, y, r );
		ctx.closePath();
	}

	/** The trim-size art on white with its edge pixels stretched out into the bleed. */
	function withBleed( trim, bleedPx ) {
		var tw = trim.width;
		var th = trim.height;
		var b = bleedPx;
		var c = document.createElement( 'canvas' );
		c.width = tw + 2 * b;
		c.height = th + 2 * b;
		var ctx = c.getContext( '2d' );
		ctx.fillStyle = '#fff';
		ctx.fillRect( 0, 0, c.width, c.height );
		ctx.imageSmoothingEnabled = false;
		ctx.drawImage( trim, 0, 0, tw, 1, b, 0, tw, b );
		ctx.drawImage( trim, 0, th - 1, tw, 1, b, b + th, tw, b );
		ctx.drawImage( trim, 0, 0, 1, th, 0, b, b, th );
		ctx.drawImage( trim, tw - 1, 0, 1, th, b + tw, b, b, th );
		ctx.drawImage( trim, 0, 0, 1, 1, 0, 0, b, b );
		ctx.drawImage( trim, tw - 1, 0, 1, 1, b + tw, 0, b, b );
		ctx.drawImage( trim, 0, th - 1, 1, 1, 0, b + th, b, b );
		ctx.drawImage( trim, tw - 1, th - 1, 1, 1, b + tw, b + th, b, b );
		ctx.drawImage( trim, b, b );
		return c;
	}

	/**
	 * Stickers (file.grow): the art's own edge grown outward under it, see-through
	 * corners included, so a round sticker's cut never shows a white sliver
	 * (the same bleed class-cut-pdf.php jpeg_with_bleed() makes).
	 */
	function grownBleed( trim, b ) {
		var W = trim.width + 2 * b, H = trim.height + 2 * b;
		function blank() {
			var c = document.createElement( 'canvas' );
			c.width = W;
			c.height = H;
			return c;
		}
		var acc = blank();
		// Drawn a few times so the round edge's half-clear pixels turn solid;
		// grown as they are, they leave light streaks in the bleed.
		for ( var i = 0; i < 8; i++ ) {
			acc.getContext( '2d' ).drawImage( trim, b, b );
		}
		for ( var grown = 0; grown < b; ) {
			var step = Math.max( 1, Math.min( grown || 1, b - grown ) );
			var next = blank();
			var ctx = next.getContext( '2d' );
			[ [ 1, 0 ], [ -1, 0 ], [ 0, 1 ], [ 0, -1 ], [ 1, 1 ], [ 1, -1 ], [ -1, 1 ], [ -1, -1 ] ].forEach( function ( d ) {
				ctx.drawImage( acc, d[ 0 ] * step, d[ 1 ] * step );
			} );
			ctx.drawImage( acc, 0, 0 );
			acc = next;
			grown += step;
		}
		var out = blank();
		var octx = out.getContext( '2d' );
		octx.fillStyle = '#fff';
		octx.fillRect( 0, 0, W, H );
		octx.drawImage( acc, 0, 0 );
		return out;
	}

	function jpeg( canvas ) {
		return new Promise( function ( resolve, reject ) {
			canvas.toBlob( function ( blob ) {
				if ( ! blob ) {
					reject( new Error( 'The label is too big to draw at print size.' ) );
					return;
				}
				blob.arrayBuffer().then( function ( buf ) {
					resolve( { data: new Uint8Array( buf ), w: canvas.width, h: canvas.height } );
				}, reject );
			}, 'image/jpeg', 0.95 );
		} );
	}

	/** The background part's pick, painted behind see-through art so the bleed isn't white. */
	function bgOf( svgData, values ) {
		if ( ! svgData ) {
			return '#ffffff';
		}
		var bg = ( svgData.parts || [] ).filter( function ( p ) { return 'bg' === p.key; } )[ 0 ];
		var hex = bg ? ( values[ bg.field_id ] || bg.default ) : '';
		return /^#[0-9a-f]{3,8}$/i.test( hex || '' ) ? hex : '#ffffff';
	}

	/** The item's holographic border for image(), or null. */
	function holoBorder( item, opts ) {
		if ( ! ( item.holoBorderIn > 0 ) || ! item.width_in ) {
			return null;
		}
		return { in: item.holoBorderIn, widthIn: item.width_in, shape: item.shape, cornerIn: cornerOf( item, opts ) };
	}

	/** One copy's art, 600 ppi, with bleed, as JPEG bytes. */
	function printArt( item, opts ) {
		var tw = Math.max( 1, Math.round( item.width_in * PPI ) );
		var th = Math.max( 1, Math.round( item.height_in * PPI ) );
		return image( item.svgData, item.values, { trimW: tw, trimH: th, qrSvgs: opts.qrSvgs, note: null != item.note ? item.note : opts.note, background: item.file && item.file.grow ? '' : bgOf( item.svgData, item.values ), border: holoBorder( item, opts ), file: item.file || null } ).then( function ( trim ) {
			var bleed = Math.round( BLEED_IN * PPI );
			return jpeg( item.file && item.file.grow ? grownBleed( trim, bleed ) : withBleed( trim, bleed ) );
		} );
	}

	/* ---------- Cut shapes (inches, page top-left origin) ---------- */

	function cutPath( shape, x, y, w, h, r ) {
		var k = 0.5522847498;
		if ( 'circle' === shape ) {
			var d = Math.min( w, h ), cx = x + w / 2, cy = y + h / 2, rr = d / 2, o = rr * k;
			return [
				[ 'M', cx + rr, cy ],
				[ 'C', cx + rr, cy + o, cx + o, cy + rr, cx, cy + rr ],
				[ 'C', cx - o, cy + rr, cx - rr, cy + o, cx - rr, cy ],
				[ 'C', cx - rr, cy - o, cx - o, cy - rr, cx, cy - rr ],
				[ 'C', cx + o, cy - rr, cx + rr, cy - o, cx + rr, cy ],
				[ 'Z' ]
			];
		}
		r = Math.min( r || 0, w / 2, h / 2 );
		if ( r <= 0 ) {
			return [ [ 'M', x, y ], [ 'L', x + w, y ], [ 'L', x + w, y + h ], [ 'L', x, y + h ], [ 'Z' ] ];
		}
		var q = r * ( 1 - k ), R = x + w, B = y + h;
		return [
			[ 'M', x + r, y ], [ 'L', R - r, y ], [ 'C', R - q, y, R, y + q, R, y + r ],
			[ 'L', R, B - r ], [ 'C', R, B - q, R - q, B, R - r, B ],
			[ 'L', x + r, B ], [ 'C', x + q, B, x, B - q, x, B - r ],
			[ 'L', x, y + r ], [ 'C', x, y + q, x + q, y, x + r, y ], [ 'Z' ]
		];
	}

	/* ---------- PDF writer ---------- */

	function num( v ) {
		var s = ( Math.round( v * 1000 ) / 1000 ).toFixed( 3 ).replace( /\.?0+$/, '' );
		return '' === s || '-0' === s ? '0' : s;
	}

	/**
	 * A PDF string for the built-in Helvetica (WinAnsi): Latin letters with
	 * accents keep them, anything else becomes "?".
	 */
	function pdfText( str ) {
		var out = '';
		String( str ).replace( /[\u2018\u2019]/g, "'" ).replace( /[\u201C\u201D]/g, '"' ).replace( /[\u2013\u2014]/g, '-' ).split( '' ).forEach( function ( ch ) {
			var c = ch.charCodeAt( 0 );
			if ( 0x28 === c || 0x29 === c || 0x5C === c ) {
				out += '\\' + ch;
			} else if ( c >= 0x20 && c < 0x7F ) {
				out += ch;
			} else if ( c >= 0xA0 && c <= 0xFF ) {
				out += '\\' + c.toString( 8 );
			} else {
				out += '?';
			}
		} );
		return '(' + out + ')';
	}

	/**
	 * pages: [ { w, h (inches), trim: [x,y,w,h] | null, draws: [ { img, x, y, w, h, clip: [x,y,w,h] } ], cuts: [ path… ],
 *            perfs: [ path… ] (optional; stroked in the PerfCutContour spot color),
	 *            texts: [ { x, y (baseline, inches), size (pt), text } ] (optional; printed black, never cut) } ]
	 * images: [ { data: Uint8Array (JPEG), w, h } ]
	 */
	function pdf( pages, images ) {
		var enc = new TextEncoder();
		var chunks = [];
		var length = 0;
		var offsets = [];
		function push( part ) {
			var bytes = 'string' === typeof part ? enc.encode( part ) : part;
			chunks.push( bytes );
			length += bytes.length;
		}

		// Object numbers: 1 catalog, 2 pages, 3 color space, 4 ext gstate,
		// 5 font, 6 perf color space, then images, then a page + contents
		// pair per page.
		var imgBase = 7;
		var pageBase = imgBase + images.length;
		var total = pageBase + pages.length * 2;
		var objects = [];

		var xobjects = images.map( function ( img, i ) { return '/Im' + i + ' ' + ( imgBase + i ) + ' 0 R'; } ).join( ' ' );
		var resources = '<< /XObject << ' + xobjects + ' >> /ColorSpace << /CS0 3 0 R /CS1 6 0 R >> /ExtGState << /GS0 4 0 R >> /Font << /F1 5 0 R >> >>';

		objects[ 1 ] = '<< /Type /Catalog /Pages 2 0 R >>';
		objects[ 2 ] = '<< /Type /Pages /Kids [' + pages.map( function ( p, i ) { return ( pageBase + i * 2 ) + ' 0 R'; } ).join( ' ' ) + '] /Count ' + pages.length + ' >>';
		objects[ 3 ] = '[/Separation /CutContour /DeviceCMYK << /FunctionType 2 /Domain [0 1] /C0 [0 0 0 0] /C1 [0 1 0 0] /N 1 >>]';
		objects[ 4 ] = '<< /Type /ExtGState /OP true /op true /OPM 1 >>';
		objects[ 5 ] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
		// VersaWorks perf cuts any path in this spot color (Roland's
		// "PerfCutContour"); Jeff's test strip on 2026-12-16 cut fine.
		objects[ 6 ] = '[/Separation /PerfCutContour /DeviceCMYK << /FunctionType 2 /Domain [0 1] /C0 [0 0 0 0] /C1 [1 0 0 0] /N 1 >>]';
		images.forEach( function ( img, i ) {
			objects[ imgBase + i ] = [ '<< /Type /XObject /Subtype /Image /Width ' + img.w + ' /Height ' + img.h + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + img.data.length + ' >>\nstream\n', img.data, '\nendstream' ];
		} );

		pages.forEach( function ( page, i ) {
			var H = page.h;
			var X = function ( v ) { return num( v * 72 ); };
			var Y = function ( v ) { return num( ( H - v ) * 72 ); };
			var content = '';
			page.draws.forEach( function ( d ) {
				content += 'q ';
				if ( d.clip ) {
					content += X( d.clip[ 0 ] ) + ' ' + Y( d.clip[ 1 ] + d.clip[ 3 ] ) + ' ' + num( d.clip[ 2 ] * 72 ) + ' ' + num( d.clip[ 3 ] * 72 ) + ' re W n ';
				}
				content += num( d.w * 72 ) + ' 0 0 ' + num( d.h * 72 ) + ' ' + X( d.x ) + ' ' + Y( d.y + d.h ) + ' cm /Im' + d.img + ' Do Q\n';
			} );
			if ( page.rects && page.rects.length ) {
				content += 'q 0 0 0 1 k\n' + page.rects.map( function ( r ) {
					return X( r.x ) + ' ' + Y( r.y + r.h ) + ' ' + num( r.w * 72 ) + ' ' + num( r.h * 72 ) + ' re';
				} ).join( '\n' ) + '\nf Q\n';
			}
			( page.texts || [] ).forEach( function ( t ) {
				content += 'q 0 0 0 1 k BT /F1 ' + num( t.size ) + ' Tf ' + X( t.x ) + ' ' + Y( t.y ) + ' Td ' + pdfText( t.text ) + ' Tj ET Q\n';
			} );
			function pathOps( path ) {
				var cut = '';
				path.forEach( function ( op ) {
					if ( 'M' === op[ 0 ] ) {
						cut += X( op[ 1 ] ) + ' ' + Y( op[ 2 ] ) + ' m\n';
					} else if ( 'L' === op[ 0 ] ) {
						cut += X( op[ 1 ] ) + ' ' + Y( op[ 2 ] ) + ' l\n';
					} else if ( 'C' === op[ 0 ] ) {
						cut += X( op[ 1 ] ) + ' ' + Y( op[ 2 ] ) + ' ' + X( op[ 3 ] ) + ' ' + Y( op[ 4 ] ) + ' ' + X( op[ 5 ] ) + ' ' + Y( op[ 6 ] ) + ' c\n';
					} else {
						cut += 'h\n';
					}
				} );
				return cut;
			}
			var cut = page.cuts.map( pathOps ).join( '' );
			if ( cut ) {
				content += 'q /GS0 gs /CS0 CS 1 SCN ' + STROKE_PT + ' w 1 J 1 j\n' + cut + 'S Q\n';
			}
			var perf = ( page.perfs || [] ).map( pathOps ).join( '' );
			if ( perf ) {
				content += 'q /GS0 gs /CS1 CS 1 SCN ' + STROKE_PT + ' w 0 J 0 j\n' + perf + 'S Q\n';
			}
			var media = '0 0 ' + num( page.w * 72 ) + ' ' + num( page.h * 72 );
			var trim = page.trim ? X( page.trim[ 0 ] ) + ' ' + Y( page.trim[ 1 ] + page.trim[ 3 ] ) + ' ' + X( page.trim[ 0 ] + page.trim[ 2 ] ) + ' ' + Y( page.trim[ 1 ] ) : media;
			objects[ pageBase + i * 2 ] = '<< /Type /Page /Parent 2 0 R /MediaBox [' + media + '] /BleedBox [' + media + '] /TrimBox [' + trim + '] /Resources ' + resources + ' /Contents ' + ( pageBase + i * 2 + 1 ) + ' 0 R >>';
			var contentBytes = enc.encode( content );
			objects[ pageBase + i * 2 + 1 ] = [ '<< /Length ' + contentBytes.length + ' >>\nstream\n', contentBytes, 'endstream' ];
		} );

		push( '%PDF-1.4\n' );
		push( new Uint8Array( [ 37, 0xE2, 0xE3, 0xCF, 0xD3, 10 ] ) );
		for ( var n = 1; n < total; n++ ) {
			offsets[ n ] = length;
			push( n + ' 0 obj\n' );
			[].concat( objects[ n ] ).forEach( push );
			push( '\nendobj\n' );
		}
		var xref = length;
		var out = 'xref\n0 ' + total + '\n0000000000 65535 f \n';
		for ( var m = 1; m < total; m++ ) {
			out += ( '0000000000' + offsets[ m ] ).slice( -10 ) + ' 00000 n \n';
		}
		out += 'trailer\n<< /Size ' + total + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF';
		push( out );
		return new Blob( chunks, { type: 'application/pdf' } );
	}

	/* ---------- Public: one label, and a whole sheet ---------- */

	function cornerOf( item, opts ) {
		// Uploaded print-ready art (print-art.js) carries the corner its cut line had.
		if ( null != item.cornerIn && '' !== item.cornerIn ) {
			return Math.max( 0, Number( item.cornerIn ) || 0 );
		}
		return 'rounded' === item.corner ? ( opts.cornerIn || CORNER_IN ) : 0;
	}

	/** One copy of one label: page = label + bleed, TrimBox = finished size. */
	function labelPdf( item, opts ) {
		opts = opts || {};
		return printArt( item, opts ).then( function ( art ) {
			var b = BLEED_IN, w = item.width_in, h = item.height_in;
			return pdf( [ {
				w: w + 2 * b,
				h: h + 2 * b,
				trim: [ b, b, w, h ],
				draws: [ { img: 0, x: 0, y: 0, w: w + 2 * b, h: h + 2 * b } ],
				cuts: [ cutPath( item.shape, b, b, w, h, cornerOf( item, opts ) ) ]
			} ], [ art ] );
		} );
	}

	function sheetCtx( opts ) {
		var W = opts.sheetWidthIn || 12;
		var margin = Math.max( 0, opts.marginIn || 0 );
		var jobName = String( opts.jobName || '' ).replace( /\s+/g, ' ' ).trim();
		return {
			W: W,
			margin: margin,
			gap: Math.max( 0, opts.gapIn || 0 ),
			maxLen: opts.maxLengthIn > 0 ? Math.min( 200, opts.maxLengthIn ) : 200,
			usable: W - 2 * margin,
			jobName: jobName,
			// Room for the job line: 7pt text, then clear space before the
			// first row's bleed, so the cutter never comes near it.
			strip: jobName ? JOB_STRIP_IN : 0,
			cornerOpts: opts,
			panels: opts.panels
		};
	}

	/** One art per different label (or per copy when its values differ). */
	function buildJobs( items ) {
		var jobs = [];
		items.forEach( function ( it, i ) {
			var base = { item: it, order: i, section: String( it.section || '' ), group: it.group ? String( it.group.key ) : '', groupLabel: it.group ? String( it.group.label || '' ) : '', groupCode: it.group && it.group.code ? String( it.group.code ) : '', w: it.width_in, h: it.height_in };
			if ( it.copies && it.copies.length ) {
				it.copies.forEach( function ( values ) { jobs.push( Object.assign( {}, base, { values: values, count: 1 } ) ); } );
			} else {
				jobs.push( Object.assign( {}, base, { values: it.values, count: it.quantity } ) );
			}
		} );
		return jobs;
	}

	/**
	 * Numbers every sheet header of an order's material (direct request
	 * 2026-12-20: one scan ticked every sheet, so a missed sheet went
	 * unnoticed). Each panel (or plain-sheet header) gets its own QR code,
	 * "P1188:WHITEG:2/3", and Scan-to-pack needs every one of them. numbers
	 * { base code: { start, total } } carries the count across files when
	 * a big order is split; without it this file is the whole set.
	 */
	function sheetCoder( numbers ) {
		var seen = {};
		return {
			counts: seen,
			next: function ( base ) {
				if ( ! base ) {
					return { code: '', k: 0, total: 0 };
				}
				seen[ base ] = ( seen[ base ] || 0 ) + 1;
				var num = numbers[ base ] || { start: 0, total: 0 };
				var k = num.start + seen[ base ];
				var total = Math.max( num.total, k );
				return { code: sheetCode( base, k, total ), k: k, total: total };
			}
		};
	}

	function totalsOf( counts ) {
		var out = {};
		Object.keys( counts ).forEach( function ( base ) { out[ base ] = { start: 0, total: counts[ base ] }; } );
		return out;
	}

	/** Lays the jobs out (no drawing yet): panels when asked, else the plain sheet. */
	function layoutOnce( jobs, ctx, numbers ) {
		var coder = sheetCoder( numbers );
		var W = ctx.W, margin = ctx.margin, gap = ctx.gap, maxLen = ctx.maxLen, usable = ctx.usable, strip = ctx.strip, jobName = ctx.jobName;
		var b = BLEED_IN;
		var opts = ctx.cornerOpts;
		var sectionOrder = [];
		jobs.forEach( function ( job ) {
			if ( sectionOrder.indexOf( job.section ) < 0 ) {
				sectionOrder.push( job.section );
			}
		} );
		var panelMiss = '';
		if ( ctx.panels ) {
			var paneled = panelPages( jobs, sectionOrder, Object.assign( {}, ctx, { coder: coder } ) );
			if ( paneled.pages ) {
				return { pages: paneled.pages, length: paneled.length, sections: paneled.sections, panels: paneled.panels, panelMiss: '', counts: coder.counts };
			}
			panelMiss = paneled.reason;
			coder = sheetCoder( numbers );
		}
		var pages = [];
		var sections = [];
		var page = null;
		var x = 0, y = 0, rowH = 0, bottom = 0;
		function closePage() {
			if ( page ) {
				page.h = page.draws.length ? bottom + margin : 2 * margin + strip;
			}
		}
		function newPage() {
			closePage();
			page = { w: W, h: 0, trim: null, draws: [], cuts: [], texts: [] };
			pages.push( page );
			x = margin;
			y = margin + strip;
			rowH = 0;
			bottom = 0;
		}
		// Bleed past the cut, but never into the next label's cut.
		var spill = Math.min( b, gap / 2 );
		sectionOrder.forEach( function ( name ) {
			newPage();
			var first = pages.length;
			var list = jobs.filter( function ( j ) { return j.section === name; } );
			// Print runs: each order's labels stay together in their own
			// block under a printed header line, orders in the order given.
			var groupOrder = [];
			list.forEach( function ( j ) {
				if ( j.group && groupOrder.indexOf( j.group ) < 0 ) {
					groupOrder.push( j.group );
				}
			} );
			// Tallest first, same sizes together, otherwise keep the order.
			list.sort( function ( p, q ) {
				return ( groupOrder.indexOf( p.group ) - groupOrder.indexOf( q.group ) ) || ( q.h - p.h ) || ( q.w - p.w ) || ( p.order - q.order );
			} );
			var curGroup = null;
			function groupHeader( job, cont ) {
				// Scan-to-pack QR code at the right end of the header line,
				// its own number on every header (each one must be scanned).
				var sheet = coder.next( job.groupCode );
				var text = job.groupLabel + ( sheet.total > 1 ? ' · sheet ' + sheet.k + ' of ' + sheet.total : ( cont ? ' (continued)' : '' ) );
				page.texts.push( { x: margin, y: y + 0.1, size: JOB_PT, text: text } );
				if ( sheet.code ) {
					page.rects = ( page.rects || [] ).concat( qrRects( sheet.code, W - margin - 0.05, y + 0.02 ) );
				}
				y += GROUP_STRIP_IN;
			}
			list.forEach( function ( job ) {
				var it = job.item, w = job.w, h = job.h;
				if ( job.group && job.group !== curGroup ) {
					if ( x > margin ) {
						x = margin;
						y += rowH + gap;
						rowH = 0;
					}
					if ( page.draws.length && y + GROUP_STRIP_IN + h > maxLen - margin + 1e-6 ) {
						newPage();
					}
					curGroup = job.group;
					groupHeader( job, false );
				}
				for ( var n = 0; n < job.count; n++ ) {
					if ( x > margin && x + w > W - margin + 1e-6 ) {
						x = margin;
						y += rowH + gap;
						rowH = 0;
					}
					if ( page.draws.length && y + h > maxLen - margin + 1e-6 ) {
						newPage();
						if ( job.group ) {
							groupHeader( job, true );
						}
					}
					page.draws.push( {
						img: job.img,
						order: job.order,
						x: x - b, y: y - b, w: w + 2 * b, h: h + 2 * b,
						clip: [ x - spill, y - spill, w + 2 * spill, h + 2 * spill ]
					} );
					page.cuts.push( cutPath( it.shape, x, y, w, h, cornerOf( it, opts ) ) );
					x += w + gap;
					rowH = Math.max( rowH, h );
					bottom = Math.max( bottom, y + h );
				}
			} );
			closePage();
			var last = pages.length;
			var len = 0;
			for ( var k = first - 1; k < last; k++ ) {
				len += pages[ k ].h;
			}
			sections.push( { name: name, first: first, last: last, length: len } );
			if ( jobName ) {
				var maxChars = Math.max( 10, Math.floor( usable / ( JOB_PT / 72 * 0.56 ) ) );
				for ( var pg = first; pg <= last; pg++ ) {
					var line = jobName + ( name ? ' · ' + name : '' ) + ( last > first ? ' · page ' + ( pg - first + 1 ) + ' of ' + ( last - first + 1 ) : '' );
					if ( line.length > maxChars ) {
						line = line.slice( 0, maxChars - 3 ) + '...';
					}
					pages[ pg - 1 ].texts.push( { x: margin, y: margin + 0.1, size: JOB_PT, text: line } );
				}
			}
		} );
		var total = sections.reduce( function ( a, s ) { return a + s.length; }, 0 );
		return { pages: pages, length: total, sections: sections, panels: null, panelMiss: panelMiss, counts: coder.counts };
	}

	/** Lays out twice when needed: once to count each order's sheets, then numbered. */
	function layoutSheet( jobs, ctx, numbers ) {
		return layoutOnce( jobs, ctx, numbers || totalsOf( layoutOnce( jobs, ctx, {} ).counts ) );
	}

	/**
	 * Sheet numbers for a send split into files (splitItems), so an order
	 * spread over two files reads 1/5 ... 5/5 instead of starting again in
	 * each file. Cheap: lays out sizes only, draws nothing. Pass entry j as
	 * opts.sheetNumbers for parts[ j ].
	 */
	function sheetNumbers( parts, opts ) {
		var ctx = sheetCtx( opts || {} );
		var counts = parts.map( function ( part ) {
			return layoutOnce( buildJobs( part ), ctx, {} ).counts;
		} );
		var totals = {};
		counts.forEach( function ( c ) {
			Object.keys( c ).forEach( function ( base ) { totals[ base ] = ( totals[ base ] || 0 ) + c[ base ]; } );
		} );
		var run = {};
		return counts.map( function ( c ) {
			var out = {};
			Object.keys( c ).forEach( function ( base ) {
				out[ base ] = { start: run[ base ] || 0, total: totals[ base ] };
				run[ base ] = ( run[ base ] || 0 ) + c[ base ];
			} );
			return out;
		} );
	}

	/**
	 * Every label repeated its quantity, in ONE PDF.
	 * opts: { sheetWidthIn, marginIn, gapIn, maxLengthIn (longest page; 0 = one long page), cornerIn,
	 *         qrSvgs, onProgress(done, total), jobName, panels, sheetNumbers }
	 * opts.panels: true or { heightIn, minWidthIn, maxWidthIn, innerIn } lays
	 * grouped labels out on ship-size perf panels (see panelPages); falls
	 * back to the plain sheet, with result.panelMiss saying why.
	 * opts.sheetNumbers: from sheetNumbers() when one send is split into
	 * files; otherwise each order's sheets are numbered within this file.
	 * opts.jobName: printed small along the top of every page (with the
	 * section and page number), above the labels and outside every cut line,
	 * so sheets from different orders don't get mixed up (direct request,
	 * 2026-12-13).
	 * items[].copies: optional list of value sets, one per printed copy
	 * (a batch number counting up on every printed label).
	 * items[].section: labels with different sections (materials) never
	 * share a page; each section starts a new page, in first-seen order.
	 * items[].group: { key, label, code } (print runs): one order's labels
	 * stay together, starting a new row under its label printed as a header
	 * line, groups in first-seen order. code is the Scan-to-pack base code
	 * (packCode); every header gets it with its own sheet number when the
	 * order needs more than one. Same gaps, never rotated.
	 * Resolves { blob, pages, length (inches of media), sections: [ { name, first, last, length } ] }.
	 *
	 * Packing, to save vinyl ("to save time and vinyl"): every label faces
	 * the same way (Jeff cuts sheets down to ship) and sits in straight
	 * rows; within a section the tallest sizes go first and same sizes stay
	 * together, so rows stay full and easy to cut apart.
	 */
	function sheetPdf( items, opts ) {
		opts = opts || {};
		var ctx = sheetCtx( opts );

		var tooWide = items.filter( function ( it ) { return it.width_in > ctx.usable + 1e-6; } );
		if ( tooWide.length ) {
			return Promise.reject( new Error( 'A ' + tooWide[ 0 ].width_in + '" label is wider than the ' + ctx.W + '" sheet (less margins).' ) );
		}

		var jobs = buildJobs( items );
		var images = [];
		var done = 0;
		var chain = Promise.resolve();
		jobs.forEach( function ( job ) {
			chain = chain.then( function () {
				var copy = Object.assign( {}, job.item, { values: job.values } );
				return printArt( copy, opts ).then( function ( art ) {
					job.img = images.length;
					images.push( art );
					done++;
					if ( opts.onProgress ) {
						opts.onProgress( done, jobs.length );
					}
				} );
			} );
		} );

		return chain.then( function () {
			var out = layoutSheet( jobs, ctx, opts.sheetNumbers || null );
			return { blob: pdf( out.pages, images ), pages: out.pages.length, length: out.length, sections: out.sections, panels: out.panels, panelMiss: out.panelMiss };
		} );
	}

	/* ---------- Ship-size perf panels (print runs) ---------- */

	var PANEL_DEFAULTS = { heightIn: 8.5, minWidthIn: 3.5, maxWidthIn: 5.5, innerIn: 0.125 };
	var HEIGHT_STEP_IN = 0.25;
	var PANEL_COST_IN = 0.5;

	/**
	 * Fill one order's labels into panels pw wide and up to ph tall: header
	 * line at the top, labels in rows below it (same gaps, never rotated),
	 * a new panel when the next row won't fit. Returns null when a label
	 * can't fit in a panel at all.
	 */
	function fillPanels( list, pw, ph, inner, gap ) {
		var panels = [];
		var cur = null, x = 0, y = 0, rowH = 0;
		var left = inner, right = pw - inner, top = inner + JOB_STRIP_IN, floor = ph - inner;
		function open( job ) {
			cur = { group: job.group, label: job.groupLabel, code: job.groupCode, items: [], used: top };
			panels.push( cur );
			x = left;
			y = top;
			rowH = 0;
		}
		for ( var i = 0; i < list.length; i++ ) {
			var job = list[ i ];
			if ( job.w > right - left + 1e-6 || job.h > floor - top + 1e-6 ) {
				return null;
			}
			if ( ! cur || cur.group !== job.group ) {
				open( job );
			}
			for ( var n = 0; n < job.count; n++ ) {
				if ( x > left && x + job.w > right + 1e-6 ) {
					x = left;
					y += rowH + gap;
					rowH = 0;
				}
				if ( y + job.h > floor + 1e-6 ) {
					open( job );
				}
				cur.items.push( { job: job, x: x, y: y } );
				x += job.w + gap;
				rowH = Math.max( rowH, job.h );
				cur.used = Math.max( cur.used, y + job.h + inner );
			}
		}
		return panels;
	}

	/**
	 * Print runs on ship-size panels (direct request 2026-12-16, after the
	 * perf test strip): every order gets its own panel(s) sized to fit Jeff's
	 * 6x10 bubble mailers, each with its order line and QR code. Panels sit
	 * in a grid; the grid's lines and a box around the whole block are
	 * PerfCutContour, so a sheet tears out of the roll and apart by order.
	 * Each line is one straight stroke from box edge to box edge (never a
	 * box per panel), so nothing is cut twice. One panel width per run so
	 * the lines run straight; rows are only as tall as their fullest panel.
	 * Resolves { pages, sections, length, panels: { across, width, count } }
	 * or { reason } when the labels don't fit panels (caller falls back to
	 * the plain sheet).
	 */
	function panelPages( jobs, sectionOrder, ctx ) {
		var P = Object.assign( {}, PANEL_DEFAULTS, 'object' === typeof ctx.panels ? ctx.panels : {} );
		var W = ctx.W, margin = ctx.margin, gap = ctx.gap, b = BLEED_IN;
		var usable = W - 2 * margin;
		var spill = Math.min( b, gap / 2 );
		if ( jobs.some( function ( j ) { return ! j.group; } ) ) {
			return { reason: 'Some labels have no order.' };
		}
		var pages = [];
		var sections = [];
		var summary = null;
		var miss = '';
		sectionOrder.forEach( function ( name ) {
			if ( miss ) {
				return;
			}
			var list = jobs.filter( function ( j ) { return j.section === name; } );
			var groupOrder = [];
			list.forEach( function ( j ) {
				if ( groupOrder.indexOf( j.group ) < 0 ) {
					groupOrder.push( j.group );
				}
			} );
			list.sort( function ( p, q ) {
				return ( groupOrder.indexOf( p.group ) - groupOrder.indexOf( q.group ) ) || ( q.h - p.h ) || ( q.w - p.w ) || ( p.order - q.order );
			} );
			// Try every count across and every panel height up to the
			// mailer's; keep the layout that uses the least roll. A shorter
			// height spreads an order over more panels side by side, so a
			// small run or a lone order uses the roll's width instead of its
			// length (direct request 2026-12-17: less vinyl waste, panels
			// still fit the envelope). Each extra panel counts as PANEL_COST
			// inches, so an order isn't split for a sliver of vinyl (each
			// split is more perf to cut and more pieces to pack).
			var best = null;
			// The panel rows' room on one page. A layout that fits one page
			// beats any that doesn't, so a file splitSheets() cut to the max
			// length can't come out longer when it's laid out by itself.
			var room = ctx.maxLen - 2 * margin - ctx.strip;
			// Panels can also turn sideways (direct request 2026-12-17): up to
			// 8.5" wide and 5.5" tall still fits the mailer, so a small order
			// can sit across the roll instead of down it.
			var shapes = [];
			for ( var n = Math.max( 1, Math.floor( ( usable + 1e-6 ) / P.minWidthIn ) ); n >= 1; n-- ) {
				var each = usable / n;
				if ( n > 1 && each < P.minWidthIn - 1e-6 ) {
					continue;
				}
				shapes.push( { n: n, pw: Math.min( P.maxWidthIn, each ), cap: P.heightIn } );
				if ( each > P.maxWidthIn + 1e-6 ) {
					shapes.push( { n: n, pw: Math.min( P.heightIn, each ), cap: P.maxWidthIn } );
				}
			}
			shapes.forEach( function ( shape ) {
				var n = shape.n, pw = shape.pw;
				for ( var ph = shape.cap; ph > 0.75; ph -= HEIGHT_STEP_IN ) {
					var panels = fillPanels( list, pw, ph, P.innerIn, gap );
					if ( ! panels ) {
						break; // A label no longer fits; shorter won't either.
					}
					// Never lay out more columns than there are panels: one
					// order on one panel gets a box around that panel only.
					var cols = Math.min( n, panels.length );
					var len = 0;
					for ( var r = 0; r < panels.length; r += cols ) {
						len += Math.max.apply( null, panels.slice( r, r + cols ).map( function ( p ) { return p.used; } ) );
					}
					var score = len + PANEL_COST_IN * panels.length + ( len > room + 1e-6 ? 1000 : 0 );
					if ( ! best || score < best.score - 1e-6 ) {
						best = { n: cols, pw: pw, panels: panels, len: len, score: score, sideways: pw > P.maxWidthIn + 1e-6 };
					}
				}
			} );
			if ( ! best ) {
				miss = 'A label is too big for a ' + P.maxWidthIn + ' x ' + P.heightIn + '" ship panel.';
				return;
			}
			var n2 = best.n, pw2 = best.pw;
			var x0 = margin, x1 = margin + n2 * pw2;
			var first = pages.length + 1;
			var page = null, y = 0, rowsOnPage = [];
			function closePage() {
				if ( ! page ) {
					return;
				}
				var top = margin + ctx.strip, bottom = y;
				// The outline hugs the panels actually used: when the last
				// row is short (say 2 of 3 across) it steps in, so empty
				// columns get no perf. Then one line per inside edge, each
				// running only as far as the panels on both sides of it.
				var last = rowsOnPage[ rowsOnPage.length - 1 ];
				var xs = x0 + last.count * pw2;
				if ( last.count < n2 ) {
					page.perfs.push( [ [ 'M', x0, top ], [ 'L', x1, top ], [ 'L', x1, last.top ], [ 'L', xs, last.top ], [ 'L', xs, bottom ], [ 'L', x0, bottom ], [ 'Z' ] ] );
				} else {
					page.perfs.push( [ [ 'M', x0, top ], [ 'L', x1, top ], [ 'L', x1, bottom ], [ 'L', x0, bottom ], [ 'Z' ] ] );
				}
				for ( var k = 1; k < n2; k++ ) {
					page.perfs.push( [ [ 'M', x0 + k * pw2, top ], [ 'L', x0 + k * pw2, k < last.count ? bottom : last.top ] ] );
				}
				rowsOnPage.slice( 1 ).forEach( function ( row ) {
					page.perfs.push( [ [ 'M', x0, row.top ], [ 'L', x0 + row.count * pw2, row.top ] ] );
				} );
				page.h = bottom + margin;
			}
			function newPage() {
				closePage();
				page = { w: W, h: 0, trim: null, draws: [], cuts: [], texts: [], rects: [], perfs: [] };
				pages.push( page );
				y = margin + ctx.strip;
				rowsOnPage = [];
			}
			newPage();
			for ( var r2 = 0; r2 < best.panels.length; r2 += n2 ) {
				var row = best.panels.slice( r2, r2 + n2 );
				var rowH = Math.max.apply( null, row.map( function ( p ) { return p.used; } ) );
				if ( rowsOnPage.length && y + rowH > ctx.maxLen - margin + 1e-6 ) {
					newPage();
				}
				rowsOnPage.push( { top: y, count: row.length } );
				row.forEach( function ( p, c ) {
					var px = x0 + c * pw2, py = y;
					// Every panel has its own QR code ("P1188:WHITEG:2/3") and
					// "2/3" up front, so a missed panel shows at the pack table.
					var sheet = ctx.coder ? ctx.coder.next( p.code ) : { code: p.code, k: 1, total: 1 };
					var text = sheet.total > 1 ? sheet.k + '/' + sheet.total + ' · ' + p.label.replace( /^Order /, '' ) : p.label;
					var room = pw2 - 2 * P.innerIn;
					if ( sheet.code ) {
						page.rects = page.rects.concat( qrRects( sheet.code, px + pw2 - P.innerIn, py + P.innerIn - QR_RISE_IN ) );
						room -= QR_IN + 0.06;
					}
					var maxChars = Math.max( 8, Math.floor( room / ( JOB_PT / 72 * 0.56 ) ) );
					page.texts.push( { x: px + P.innerIn, y: py + P.innerIn + 0.1, size: JOB_PT, text: text.length > maxChars ? text.slice( 0, maxChars - 3 ) + '...' : text } );
					p.items.forEach( function ( it ) {
						var lx = px + it.x, ly = py + it.y, w = it.job.w, h = it.job.h;
						page.draws.push( {
							img: it.job.img,
							order: it.job.order,
							x: lx - b, y: ly - b, w: w + 2 * b, h: h + 2 * b,
							clip: [ lx - spill, ly - spill, w + 2 * spill, h + 2 * spill ]
						} );
						page.cuts.push( cutPath( it.job.item.shape, lx, ly, w, h, cornerOf( it.job.item, ctx.cornerOpts ) ) );
					} );
				} );
				y += rowH;
			}
			closePage();
			var last = pages.length;
			var length = 0;
			for ( var k2 = first - 1; k2 < last; k2++ ) {
				length += pages[ k2 ].h;
			}
			sections.push( { name: name, first: first, last: last, length: length } );
			summary = summary || { across: n2, width: Math.round( pw2 * 100 ) / 100, height: best.sideways ? P.maxWidthIn : P.heightIn, sideways: best.sideways, count: 0 };
			summary.count += best.panels.length;
			if ( ctx.jobName ) {
				var maxLine = Math.max( 10, Math.floor( usable / ( JOB_PT / 72 * 0.56 ) ) );
				for ( var pg = first; pg <= last; pg++ ) {
					var line = ctx.jobName + ( name ? ' · ' + name : '' ) + ( last > first ? ' · page ' + ( pg - first + 1 ) + ' of ' + ( last - first + 1 ) : '' );
					pages[ pg - 1 ].texts.push( { x: margin, y: margin + 0.1, size: JOB_PT, text: line.length > maxLine ? line.slice( 0, maxLine - 3 ) + '...' : line } );
				}
			}
		} );
		if ( miss ) {
			return { reason: miss };
		}
		return {
			pages: pages,
			sections: sections,
			length: sections.reduce( function ( a, s ) { return a + s.length; }, 0 ),
			panels: summary
		};
	}

	/**
	 * Split a sheet's items into files of about max labels each (direct
	 * request 2026-12-17: big orders made very long sheets; "separate files
	 * sent to versaworks every 200 labels or so"). An order (item.group)
	 * stays in one file when it fits; one bigger than max is split into even
	 * parts in files of its own. A split item's last piece has lastPart
	 * true and the others false, so a caller can mark a label sent only
	 * with the file that finishes it. max 0 = one file.
	 */
	function splitItems( items, max ) {
		max = Math.floor( Number( max ) || 0 );
		if ( max <= 0 ) {
			return [ items ];
		}
		var groups = [];
		items.forEach( function ( it ) {
			var k = it.group ? String( it.group.key ) : '';
			var g = groups[ groups.length - 1 ];
			if ( g && k && g.key === k ) {
				g.items.push( it );
			} else {
				groups.push( { key: k, items: [ it ] } );
			}
		} );
		var chunks = [], cur = [], n = 0;
		function flush() {
			if ( cur.length ) {
				chunks.push( cur );
			}
			cur = [];
			n = 0;
		}
		groups.forEach( function ( g ) {
			var size = g.items.reduce( function ( a, it ) { return a + ( it.quantity || 0 ); }, 0 );
			if ( size <= max ) {
				if ( n && n + size > max ) {
					flush();
				}
				cur = cur.concat( g.items );
				n += size;
				return;
			}
			// Bigger than a file: even parts (450 = 150 x 3, not 200 + 200 + 50).
			var cap = Math.ceil( size / Math.ceil( size / max ) );
			flush();
			g.items.forEach( function ( it ) {
				var left = it.quantity, from = 0;
				while ( left > 0 ) {
					if ( n >= cap ) {
						flush();
					}
					var take = Math.min( left, cap - n );
					cur.push( Object.assign( {}, it, {
						quantity: take,
						copies: it.copies ? it.copies.slice( from, from + take ) : it.copies,
						lastPart: take === left && false !== it.lastPart
					} ) );
					n += take;
					left -= take;
					from += take;
				}
			} );
			flush();
		} );
		flush();
		return chunks;
	}

	/**
	 * splitItems, then no file longer than opts.maxLengthIn (direct request
	 * 2026-12-28: YP-1323's 150 labels at 3.5 x 1.5" ran 69" and the vinyl
	 * skewed when the printer pulled it back to cut; Roland's BN2-20 manual
	 * says to keep print-and-cut pages short). Each file is laid out (sizes
	 * only) and, where it runs past the max, split evenly or cut between
	 * rows into files of their own, so every file is printed and cut before the next starts. opts as for sheetNumbers();
	 * maxLengthIn 0 = split by count only.
	 */
	function splitSheets( items, perFile, opts ) {
		var parts = splitItems( items, perFile );
		if ( ! ( opts && opts.maxLengthIn > 0 ) ) {
			return parts;
		}
		var ctx = sheetCtx( opts );
		var out = [];
		function pagesOf( part ) {
			return layoutOnce( buildJobs( part ), ctx, {} ).pages;
		}
		function fit( part ) {
			var pages = pagesOf( part );
			if ( pages.length < 2 ) {
				out.push( part );
				return;
			}
			// Even files first (75 + 75), when that takes no more of them
			// than cutting at the max would (70 + 70 + 10).
			var count = part.reduce( function ( a, it ) { return a + it.quantity; }, 0 );
			for ( var k = 2; k <= pages.length; k++ ) {
				var even = splitItems( part, Math.ceil( count / k ) );
				if ( even.length <= pages.length && even.every( function ( p ) { return pagesOf( p ).length < 2; } ) ) {
					out = out.concat( even );
					return;
				}
			}
			var used = part.map( function () { return 0; } );
			pages.forEach( function ( page ) {
				var counts = {};
				page.draws.forEach( function ( d ) { counts[ d.order ] = ( counts[ d.order ] || 0 ) + 1; } );
				var piece = [];
				part.forEach( function ( it, i ) {
					var n = counts[ i ];
					if ( ! n ) {
						return;
					}
					var from = used[ i ];
					var total = it.copies && it.copies.length ? it.copies.length : it.quantity;
					used[ i ] += n;
					piece.push( Object.assign( {}, it, {
						quantity: n,
						copies: it.copies && it.copies.length ? it.copies.slice( from, from + n ) : it.copies,
						// Only the file that finishes the label counts it as sent.
						lastPart: false !== it.lastPart && used[ i ] === total
					} ) );
				} );
				fit( piece );
			} );
		}
		parts.forEach( fit );
		return out;
	}

	window.YPLabelPrint = {
		splitItems: splitItems,
		splitSheets: splitSheets,
		BLEED_IN: BLEED_IN,
		image: image,
		holoBorder: holoBorder,
		labelPdf: labelPdf,
		sheetPdf: sheetPdf,
		PANEL_DEFAULTS: PANEL_DEFAULTS,
		packCode: packCode,
		sheetCode: sheetCode,
		sheetNumbers: sheetNumbers,
		_layout: function ( items, opts ) { return layoutSheet( buildJobs( items ), sheetCtx( opts || {} ), ( opts || {} ).sheetNumbers || null ); },
		_qrGrid: qrGrid,
		_pdf: pdf,
		_cutPath: cutPath
	};
}() );
