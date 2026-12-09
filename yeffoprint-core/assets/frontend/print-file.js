/**
 * Customer print-ready files (PDF / SVG / PNG / JPG): drawn in the
 * browser, checked against the label they're for, and trimmed to the
 * art, so the same file can be previewed on the Custom Labels form and
 * turned into a print PDF in the admin app's production view
 * (label-print.js) with the cut line, bleed and holographic border.
 *
 * Direct request (2026-12-09): "How can we handle processing of print
 * ready files customers upload? Can we apply any of this to those to
 * make it easy for me?" — one file per label row, checked the moment it
 * lands, printed with the same cut/bleed/naming as template labels.
 *
 *   YPPrintFile.render( source, mime )          -> Promise<{ canvas, kind, pxW, pxH }>
 *       source: File/Blob or URL. kind: 'pdf' | 'svg' | 'raster'.
 *       pxW/pxH: the file's own pixels (raster); the drawn size otherwise.
 *   YPPrintFile.analyze( rendered, widthMm, heightMm ) -> check
 *       { box: {x,y,w,h} (art area in canvas px), trimmed, marks, dieLine,
 *         vector, ppi (raster only), shapeOk, fileRatio, labelRatio, blank }
 *   YPPrintFile.crop( rendered, box )           -> canvas of just the art
 *   YPPrintFile.summary( check )                -> short check for the server
 *
 * Trimming is careful on purpose: only a file whose art sits on a solid
 * block with an (almost) empty white margin around it, AND either has
 * crop marks lined up with that block or only fits the label's shape
 * without the margin, gets cut down to the block. A design with its own
 * white frame stays whole. A
 * die line drawn inside the art can't be told apart from a design's own
 * pink line, so it's flagged, never removed.
 */
( function () {
	'use strict';

	var PDFJS = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/';
	var MAX_PX = 4800; // Long side for drawing a PDF/SVG: 600 ppi up to 8" labels.
	var MIN_PPI = 300;

	var pdfJsPromise = null;
	function loadPdfJs() {
		if ( window.pdfjsLib ) {
			return Promise.resolve( window.pdfjsLib );
		}
		if ( ! pdfJsPromise ) {
			pdfJsPromise = new Promise( function ( resolve, reject ) {
				var s = document.createElement( 'script' );
				s.src = PDFJS + 'pdf.min.js';
				s.onload = function () {
					window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS + 'pdf.worker.min.js';
					resolve( window.pdfjsLib );
				};
				s.onerror = function () {
					pdfJsPromise = null;
					reject( new Error( 'The PDF reader could not load.' ) );
				};
				document.head.appendChild( s );
			} );
		}
		return pdfJsPromise;
	}

	function canvas( w, h ) {
		var c = document.createElement( 'canvas' );
		c.width = Math.max( 1, Math.round( w ) );
		c.height = Math.max( 1, Math.round( h ) );
		return c;
	}

	function kindOf( mime, name ) {
		var ext = String( name || '' ).split( '?' )[ 0 ].split( '.' ).pop().toLowerCase();
		if ( /pdf/.test( mime || '' ) || 'pdf' === ext ) {
			return 'pdf';
		}
		if ( /svg/.test( mime || '' ) || 'svg' === ext ) {
			return 'svg';
		}
		return 'raster';
	}

	function bytes( source ) {
		if ( 'string' === typeof source ) {
			return fetch( source, { credentials: 'same-origin' } ).then( function ( r ) {
				if ( ! r.ok ) {
					throw new Error( 'The file could not be downloaded.' );
				}
				return r.arrayBuffer();
			} );
		}
		return source.arrayBuffer();
	}

	function loadImage( src ) {
		return new Promise( function ( resolve, reject ) {
			var img = new Image();
			img.onload = function () { resolve( img ); };
			img.onerror = function () { reject( new Error( 'The file could not be drawn.' ) ); };
			img.src = src;
		} );
	}

	function renderPdf( source ) {
		return Promise.all( [ loadPdfJs(), bytes( source ) ] ).then( function ( r ) {
			return r[ 0 ].getDocument( { data: new Uint8Array( r[ 1 ] ) } ).promise;
		} ).then( function ( pdf ) {
			return pdf.getPage( 1 );
		} ).then( function ( page ) {
			var vp0 = page.getViewport( { scale: 1 } );
			var scale = Math.min( MAX_PX / Math.max( vp0.width, vp0.height ), 600 / 72 );
			var vp = page.getViewport( { scale: scale } );
			var c = canvas( vp.width, vp.height );
			var ctx = c.getContext( '2d' );
			ctx.fillStyle = '#fff';
			ctx.fillRect( 0, 0, c.width, c.height );
			return page.render( { canvasContext: ctx, viewport: vp } ).promise.then( function () {
				return { canvas: c, kind: 'pdf', pxW: c.width, pxH: c.height };
			} );
		} );
	}

	function renderImage( source, kind ) {
		var url = 'string' === typeof source ? source : URL.createObjectURL( source );
		return loadImage( url ).then( function ( img ) {
			if ( 'string' !== typeof source ) {
				URL.revokeObjectURL( url );
			}
			var w = img.naturalWidth || 1000;
			var h = img.naturalHeight || 1000;
			var pxW = w;
			var pxH = h;
			if ( 'svg' === kind ) {
				var k = MAX_PX / Math.max( w, h );
				w *= k;
				h *= k;
			}
			var c = canvas( w, h );
			var ctx = c.getContext( '2d' );
			ctx.drawImage( img, 0, 0, c.width, c.height );
			return { canvas: c, kind: kind, pxW: 'svg' === kind ? c.width : pxW, pxH: 'svg' === kind ? c.height : pxH };
		} );
	}

	var cache = {};
	function render( source, mime ) {
		var kind = kindOf( mime || ( source && source.type ), 'string' === typeof source ? source : source && source.name );
		var key = 'string' === typeof source ? source : null;
		if ( key && cache[ key ] ) {
			return cache[ key ];
		}
		var p = 'pdf' === kind ? renderPdf( source ) : renderImage( source, kind );
		if ( key ) {
			cache[ key ] = p.catch( function ( e ) {
				delete cache[ key ];
				throw e;
			} );
		}
		return p;
	}

	/* ---------- Checks ---------- */

	function isInk( d, i ) {
		return d[ i + 3 ] > 40 && Math.min( d[ i ], d[ i + 1 ], d[ i + 2 ] ) < 232;
	}

	function isMagenta( d, i ) {
		return d[ i + 3 ] > 120 && d[ i ] > 170 && d[ i + 1 ] < 110 && d[ i + 2 ] > 130 && d[ i ] - d[ i + 1 ] > 110;
	}

	function analyze( rendered, widthMm, heightMm ) {
		var src = rendered.canvas;
		var k = Math.min( 1, 600 / Math.max( src.width, src.height ) );
		var c = canvas( src.width * k, src.height * k );
		var ctx = c.getContext( '2d' );
		ctx.drawImage( src, 0, 0, c.width, c.height );
		var W = c.width;
		var H = c.height;
		var d = ctx.getImageData( 0, 0, W, H ).data;

		var rows = new Array( H ).fill( 0 );
		var cols = new Array( W ).fill( 0 );
		var total = 0;
		for ( var y = 0; y < H; y++ ) {
			for ( var x = 0; x < W; x++ ) {
				if ( isInk( d, ( y * W + x ) * 4 ) ) {
					rows[ y ]++;
					cols[ x ]++;
					total++;
				}
			}
		}

		// A drawn PDF/SVG's last row/column is only partly covered
		// (the page size isn't whole pixels): leave it off, or the bleed
		// (edge pixels stretched outward) picks up a grey line.
		var edge = 'raster' === rendered.kind ? 0 : 2;
		var full = { x: edge, y: edge, w: src.width - 2 * edge, h: src.height - 2 * edge };
		var check = { box: full, trimmed: false, marks: false, dieLine: false, vector: 'raster' !== rendered.kind, blank: total < W * H * 0.002 };

		// The solid block: rows/columns mostly covered by ink.
		var y0 = -1, y1 = -1, x0 = -1, x1 = -1;
		for ( y = 0; y < H; y++ ) {
			if ( rows[ y ] >= W * 0.5 ) {
				if ( y0 < 0 ) {
					y0 = y;
				}
				y1 = y;
			}
		}
		for ( x = 0; x < W; x++ ) {
			if ( cols[ x ] >= H * 0.5 ) {
				if ( x0 < 0 ) {
					x0 = x;
				}
				x1 = x;
			}
		}
		if ( y0 >= 0 && x0 >= 0 ) {
			var bw = x1 - x0 + 1;
			var bh = y1 - y0 + 1;
			var insetX = Math.min( x0, W - 1 - x1 ) / W;
			var insetY = Math.min( y0, H - 1 - y1 ) / H;
			var inside = 0;
			for ( y = y0; y <= y1; y++ ) {
				for ( x = x0; x <= x1; x++ ) {
					if ( isInk( d, ( y * W + x ) * 4 ) ) {
						inside++;
					}
				}
			}
			var outside = total - inside;
			var outsideArea = W * H - bw * bh;
			var solid = inside / ( bw * bh ) > 0.85;
			var bigEnough = bw > W * 0.4 && bh > H * 0.4;
			var inset = insetX > 0.015 || insetY > 0.015;
			if ( solid && bigEnough && inset && outsideArea > 0 && outside / outsideArea < 0.06 ) {
				// One analysis pixel in from the block's edge, so no white
				// fringe from the smaller copy's rounding is kept.
				var shave = Math.ceil( 1 / k );
				var candidate = { x: x0 / k + shave, y: y0 / k + shave, w: bw / k - 2 * shave, h: bh / k - 2 * shave };
				// Crop marks: short lines in the margin that line up with
				// the block's edges (outside it, top/bottom/left/right).
				var hits = 0;
				var inkNear = function ( px, py ) {
					for ( var o = -1; o <= 1; o++ ) {
						var qx = px + ( 'v' === this ? o : 0 );
						var qy = py + ( 'h' === this ? o : 0 );
						if ( qx >= 0 && qy >= 0 && qx < W && qy < H && isInk( d, ( qy * W + qx ) * 4 ) ) {
							return true;
						}
					}
					return false;
				};
				[ x0, x1 ].forEach( function ( ex ) {
					var up = false, down = false;
					for ( var yy = 0; yy < y0 - 1; yy++ ) {
						up = up || inkNear.call( 'v', ex, yy );
					}
					for ( yy = y1 + 2; yy < H; yy++ ) {
						down = down || inkNear.call( 'v', ex, yy );
					}
					hits += ( up ? 1 : 0 ) + ( down ? 1 : 0 );
				} );
				[ y0, y1 ].forEach( function ( ey ) {
					var left = false, right = false;
					for ( var xx = 0; xx < x0 - 1; xx++ ) {
						left = left || inkNear.call( 'h', xx, ey );
					}
					for ( xx = x1 + 2; xx < W; xx++ ) {
						right = right || inkNear.call( 'h', xx, ey );
					}
					hits += ( left ? 1 : 0 ) + ( right ? 1 : 0 );
				} );
				check.marks = hits >= 3;
				// Trim only on a clear sign: crop marks, or a white edge
				// that makes the file the wrong shape while the block
				// inside is the label's shape. A design with its own
				// white frame stays whole.
				var fits = function ( w, h ) {
					return widthMm > 0 && heightMm > 0 && Math.abs( ( w / h ) / ( widthMm / heightMm ) - 1 ) <= 0.06;
				};
				if ( check.marks || ( ! fits( src.width, src.height ) && fits( candidate.w, candidate.h ) ) ) {
					check.box = candidate;
					check.trimmed = true;
				}
			}
		}

		// A die line: a thin pink/magenta outline just inside the art's edge.
		var b = check.box;
		var bx0 = Math.round( b.x * k ), by0 = Math.round( b.y * k ), bx1 = Math.round( ( b.x + b.w ) * k ) - 1, by1 = Math.round( ( b.y + b.h ) * k ) - 1;
		var band = Math.max( 2, Math.round( Math.min( bx1 - bx0, by1 - by0 ) * 0.08 ) );
		var sides = 0;
		[ 'top', 'bottom', 'left', 'right' ].forEach( function ( side ) {
			var count = 0;
			var length = 'top' === side || 'bottom' === side ? bx1 - bx0 : by1 - by0;
			for ( var t = 0; t <= length; t++ ) {
				for ( var s = 0; s < band; s++ ) {
					var px = 'left' === side ? bx0 + s : ( 'right' === side ? bx1 - s : bx0 + t );
					var py = 'top' === side ? by0 + s : ( 'bottom' === side ? by1 - s : by0 + t );
					if ( px >= 0 && py >= 0 && px < W && py < H && isMagenta( d, ( py * W + px ) * 4 ) ) {
						count++;
						break;
					}
				}
			}
			if ( count > length * 0.5 ) {
				sides++;
			}
		} );
		check.dieLine = sides >= 3;

		if ( 'raster' === rendered.kind && widthMm > 0 && heightMm > 0 ) {
			var sx = rendered.pxW / src.width;
			var sy = rendered.pxH / src.height;
			check.ppi = Math.round( Math.min( b.w * sx / ( widthMm / 25.4 ), b.h * sy / ( heightMm / 25.4 ) ) );
		}
		if ( widthMm > 0 && heightMm > 0 ) {
			check.fileRatio = b.w / b.h;
			check.labelRatio = widthMm / heightMm;
			check.shapeOk = Math.abs( check.fileRatio / check.labelRatio - 1 ) <= 0.06;
		}
		return check;
	}

	/** Just the art (the trimmed box) as its own canvas. */
	function crop( rendered, box ) {
		var src = rendered.canvas;
		if ( ! box || ( box.x <= 0 && box.y <= 0 && box.w >= src.width && box.h >= src.height ) ) {
			return src;
		}
		var c = canvas( box.w, box.h );
		c.getContext( '2d' ).drawImage( src, box.x, box.y, box.w, box.h, 0, 0, c.width, c.height );
		return c;
	}

	/** What the order keeps about a check (no pixels). */
	function summary( check ) {
		return {
			vector: !! check.vector,
			ppi: check.ppi || 0,
			shape_ok: false !== check.shapeOk,
			trimmed: !! check.trimmed,
			marks: !! check.marks,
			die_line: !! check.dieLine,
			blank: !! check.blank
		};
	}

	/** Smallest image (px) that prints sharp at this size. */
	function minPixels( widthMm, heightMm ) {
		return { w: Math.ceil( widthMm / 25.4 * MIN_PPI ), h: Math.ceil( heightMm / 25.4 * MIN_PPI ) };
	}

	window.YPPrintFile = {
		MIN_PPI: MIN_PPI,
		kindOf: kindOf,
		render: render,
		analyze: analyze,
		crop: crop,
		summary: summary,
		minPixels: minPixels
	};
}() );
