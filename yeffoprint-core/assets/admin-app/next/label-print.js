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
 * An item is { svg, values, width_in, height_in, shape, copies, quantity }.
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
	var PPI = 600;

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
	function bake( svgData, values, opts ) {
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
			font: svgData.preview_font || '',
			qrUrl: function ( text ) {
				return qrSvgs[ text ] ? svgDataUrl( qrSvgs[ text ] ) : '';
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
	 */
	function image( svgData, values, opts ) {
		opts = opts || {};
		return bake( svgData, values, opts ).then( function ( baked ) {
			var w, h, dw, dh;
			if ( opts.trimW && opts.trimH ) {
				w = opts.trimW;
				h = opts.trimH;
				dw = Math.max( w, h / baked.ratio );
				dh = dw * baked.ratio;
			} else {
				w = dw = opts.widthPx || 600;
				h = dh = Math.round( w * baked.ratio );
			}
			baked.clone.setAttribute( 'width', Math.round( dw ) );
			baked.clone.setAttribute( 'height', Math.round( dh ) );
			baked.clone.setAttribute( 'preserveAspectRatio', 'none' );
			var markup = new XMLSerializer().serializeToString( baked.clone );
			return loadImage( 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent( markup ) ).then( function ( img ) {
				var c = document.createElement( 'canvas' );
				c.width = w;
				c.height = h;
				var ctx = c.getContext( '2d' );
				if ( opts.background ) {
					ctx.fillStyle = opts.background;
					ctx.fillRect( 0, 0, w, h );
				}
				ctx.drawImage( img, ( w - dw ) / 2, ( h - dh ) / 2, dw, dh );
				c.yeffoRatioOff = Math.abs( baked.ratio - h / w ) / ( h / w ) > 0.04;
				return c;
			} );
		} );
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
		var bg = ( svgData.parts || [] ).filter( function ( p ) { return 'bg' === p.key; } )[ 0 ];
		var hex = bg ? ( values[ bg.field_id ] || bg.default ) : '';
		return /^#[0-9a-f]{3,8}$/i.test( hex || '' ) ? hex : '#ffffff';
	}

	/** One copy's art, 600 ppi, with bleed, as JPEG bytes. */
	function printArt( item, opts ) {
		var tw = Math.max( 1, Math.round( item.width_in * PPI ) );
		var th = Math.max( 1, Math.round( item.height_in * PPI ) );
		return image( item.svgData, item.values, { trimW: tw, trimH: th, qrSvgs: opts.qrSvgs, background: bgOf( item.svgData, item.values ) } ).then( function ( trim ) {
			return jpeg( withBleed( trim, Math.round( BLEED_IN * PPI ) ) );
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
	 * pages: [ { w, h (inches), trim: [x,y,w,h] | null, draws: [ { img, x, y, w, h, clip: [x,y,w,h], turn } ], cuts: [ path… ] } ]
 * A draw with turn: true is the same art turned 90° clockwise: x/y/w/h
 * still describe the art as drawn unturned, and it fills a box h wide, w tall.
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
		// then images, then a page + contents pair per page.
		var imgBase = 5;
		var pageBase = imgBase + images.length;
		var total = pageBase + pages.length * 2;
		var objects = [];

		var xobjects = images.map( function ( img, i ) { return '/Im' + i + ' ' + ( imgBase + i ) + ' 0 R'; } ).join( ' ' );
		var resources = '<< /XObject << ' + xobjects + ' >> /ColorSpace << /CS0 3 0 R >> /ExtGState << /GS0 4 0 R >> >>';

		objects[ 1 ] = '<< /Type /Catalog /Pages 2 0 R >>';
		objects[ 2 ] = '<< /Type /Pages /Kids [' + pages.map( function ( p, i ) { return ( pageBase + i * 2 ) + ' 0 R'; } ).join( ' ' ) + '] /Count ' + pages.length + ' >>';
		objects[ 3 ] = '[/Separation /CutContour /DeviceCMYK << /FunctionType 2 /Domain [0 1] /C0 [0 0 0 0] /C1 [0 1 0 0] /N 1 >>]';
		objects[ 4 ] = '<< /Type /ExtGState /OP true /op true /OPM 1 >>';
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
				if ( d.turn ) {
					// Image bottom-left -> box top-left, image width runs down the page.
					content += '0 ' + num( -d.w * 72 ) + ' ' + num( d.h * 72 ) + ' 0 ' + X( d.x ) + ' ' + Y( d.y ) + ' cm /Im' + d.img + ' Do Q\n';
				} else {
					content += num( d.w * 72 ) + ' 0 0 ' + num( d.h * 72 ) + ' ' + X( d.x ) + ' ' + Y( d.y + d.h ) + ' cm /Im' + d.img + ' Do Q\n';
				}
			} );
			var cut = '';
			page.cuts.forEach( function ( path ) {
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
			} );
			if ( cut ) {
				content += 'q /GS0 gs /CS0 CS 1 SCN ' + STROKE_PT + ' w 1 J 1 j\n' + cut + 'S Q\n';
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

	/**
	 * Every label repeated its quantity, in ONE PDF.
	 * opts: { sheetWidthIn, marginIn, gapIn, maxLengthIn (0 = one long page), cornerIn,
	 *         turnToFit (turn a size sideways when more fit per inch of media), qrSvgs, onProgress(done, total) }
	 * items[].copies: optional list of value sets, one per printed copy
	 * (a batch number counting up on every printed label).
	 * items[].section: labels with different sections (materials) never
	 * share a page; each section starts a new page, in first-seen order.
	 * Resolves { blob, pages, length (inches of media), sections: [ { name, first, last, length } ] }.
	 *
	 * Packing, to save vinyl ("to save time and vinyl"): within a section
	 * labels go tallest first into the lowest spot they fit (skyline), so
	 * short labels fill in beside tall ones; with turnToFit a size is
	 * turned 90° when that puts more on each inch of media and its copies
	 * fill at least one row sideways.
	 */
	function sheetPdf( items, opts ) {
		opts = opts || {};
		var W = opts.sheetWidthIn || 12;
		var margin = Math.max( 0, opts.marginIn || 0 );
		var gap = Math.max( 0, opts.gapIn || 0 );
		var maxLen = opts.maxLengthIn > 0 ? Math.min( 200, opts.maxLengthIn ) : 200;
		var b = BLEED_IN;
		var usable = W - 2 * margin;

		function fitsAcross( w ) {
			return w <= usable + 1e-6 ? Math.floor( ( usable + gap + 1e-6 ) / ( w + gap ) ) : 0;
		}
		// Labels per inch of media length for a w × h cell.
		function density( w, h ) {
			return fitsAcross( w ) / ( h + gap );
		}
		function turned( it ) {
			if ( ! opts.turnToFit || Math.abs( it.width_in - it.height_in ) < 1e-6 ) {
				return false;
			}
			// A few copies fit in beside other labels anyway; only turn a
			// size when it fills at least one whole row sideways.
			var copies = it.copies && it.copies.length ? it.copies.length : it.quantity;
			if ( copies < fitsAcross( it.height_in ) ) {
				return false;
			}
			var flat = density( it.width_in, it.height_in );
			var side = density( it.height_in, it.width_in );
			return side > flat * 1.02;
		}

		var tooWide = items.filter( function ( it ) {
			return it.width_in > usable + 1e-6 && ( ! opts.turnToFit || it.height_in > usable + 1e-6 );
		} );
		if ( tooWide.length ) {
			return Promise.reject( new Error( 'A ' + tooWide[ 0 ].width_in + '" label is wider than the ' + W + '" sheet (less margins).' ) );
		}

		// One art per different label (or per copy when its values differ).
		var jobs = [];
		items.forEach( function ( it, i ) {
			var turn = turned( it ) || it.width_in > usable + 1e-6;
			var base = { item: it, order: i, section: String( it.section || '' ), turn: turn,
				w: turn ? it.height_in : it.width_in, h: turn ? it.width_in : it.height_in };
			if ( it.copies && it.copies.length ) {
				it.copies.forEach( function ( values ) { jobs.push( Object.assign( {}, base, { values: values, count: 1 } ) ); } );
			} else {
				jobs.push( Object.assign( {}, base, { values: it.values, count: it.quantity } ) );
			}
		} );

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
			var sectionOrder = [];
			jobs.forEach( function ( job ) {
				if ( sectionOrder.indexOf( job.section ) < 0 ) {
					sectionOrder.push( job.section );
				}
			} );
			var pages = [];
			var sections = [];
			var page = null;
			var sky = null, bottom = 0;
			var U = usable + gap; // every label takes its size + one gap
			function closePage() {
				if ( page ) {
					page.h = page.draws.length ? bottom + margin : 2 * margin;
				}
			}
			function newPage() {
				closePage();
				page = { w: W, h: 0, trim: null, draws: [], cuts: [] };
				pages.push( page );
				sky = [ { x: 0, w: U, y: 0 } ];
				bottom = 0;
			}
			// Skyline packing: each label goes in the lowest spot it fits
			// (leftmost on a tie), so short labels fill in beside tall ones.
			function spot( cw ) {
				var best = null;
				sky.forEach( function ( seg ) {
					var x0 = seg.x;
					if ( x0 + cw > U + 1e-6 ) {
						return;
					}
					var top = 0;
					sky.forEach( function ( o ) {
						if ( o.x < x0 + cw - 1e-6 && o.x + o.w > x0 + 1e-6 ) {
							top = Math.max( top, o.y );
						}
					} );
					if ( ! best || top < best.y - 1e-6 ) {
						best = { x: x0, y: top };
					}
				} );
				return best;
			}
			function fill( x0, cw, y1 ) {
				var next = [];
				sky.forEach( function ( o ) {
					var end = o.x + o.w;
					if ( end <= x0 + 1e-6 || o.x >= x0 + cw - 1e-6 ) {
						next.push( o );
						return;
					}
					if ( o.x < x0 - 1e-6 ) {
						next.push( { x: o.x, w: x0 - o.x, y: o.y } );
					}
					if ( end > x0 + cw + 1e-6 ) {
						next.push( { x: x0 + cw, w: end - x0 - cw, y: o.y } );
					}
				} );
				next.push( { x: x0, w: cw, y: y1 } );
				next.sort( function ( p, q ) { return p.x - q.x; } );
				sky = [];
				next.forEach( function ( o ) {
					var last = sky[ sky.length - 1 ];
					if ( last && Math.abs( last.y - o.y ) < 1e-6 && Math.abs( last.x + last.w - o.x ) < 1e-6 ) {
						last.w += o.w;
					} else {
						sky.push( o );
					}
				} );
			}
			// Bleed past the cut, but never into the next label's cut.
			var spill = Math.min( b, gap / 2 );
			sectionOrder.forEach( function ( name ) {
				newPage();
				var first = pages.length;
				var list = jobs.filter( function ( j ) { return j.section === name; } );
				// Tallest first, same sizes together, otherwise keep the order.
				list.sort( function ( p, q ) {
					return ( q.h - p.h ) || ( q.w - p.w ) || ( p.order - q.order );
				} );
				list.forEach( function ( job ) {
					var it = job.item, w = job.w, h = job.h;
					for ( var n = 0; n < job.count; n++ ) {
						var at = spot( w + gap );
						if ( page.draws.length && margin + at.y + h > maxLen - margin + 1e-6 ) {
							newPage();
							at = spot( w + gap );
						}
						var x = margin + at.x, y = margin + at.y;
						fill( at.x, w + gap, at.y + h + gap );
						page.draws.push( {
							img: job.img,
							turn: job.turn,
							// Art box as drawn unturned (see pdf()).
							x: x - b, y: y - b, w: ( job.turn ? h : w ) + 2 * b, h: ( job.turn ? w : h ) + 2 * b,
							clip: [ x - spill, y - spill, w + 2 * spill, h + 2 * spill ]
						} );
						page.cuts.push( cutPath( it.shape, x, y, w, h, cornerOf( it, opts ) ) );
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
			} );
			var total = sections.reduce( function ( a, s ) { return a + s.length; }, 0 );
			return { blob: pdf( pages, images ), pages: pages.length, length: total, sections: sections };
		} );
	}

	window.YPLabelPrint = {
		BLEED_IN: BLEED_IN,
		image: image,
		labelPdf: labelPdf,
		sheetPdf: sheetPdf,
		_pdf: pdf,
		_cutPath: cutPath
	};
}() );
