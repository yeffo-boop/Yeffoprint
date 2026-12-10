/**
 * Customer logo on a template label (direct request 2026-12-10, Jeff
 * picked preset spots): the "Your logo" box on the template page.
 *
 * The file is cleaned in the browser before upload, the same way the
 * Sticker Designer does it (custom-sticker-form.js): an SVG is drawn to
 * a big PNG, a white background touching the edges is knocked out (the
 * customer can turn that off) and the art is trimmed to its edges. The
 * cleaned PNG and the untouched original go to POST logo-files
 * (class-logo-files.php), which answers with a 12-character code.
 *
 * The label's `logo` field then carries CODE|spot|size|color[|anyway]
 * and label-svg.js draws it in the template's logo-<spot> rectangle.
 *
 *   var panel = YPLogoUpload.panel( container, {
 *     restUrl, nonce, loggedIn,
 *     spots: [ { key, label } ],
 *     value: 'CODE|top-right|m|orig',          // starting value ('' for none)
 *     blocked: function () { return { key: true } },   // spots the QR code is using
 *     dpi: function ( spotKey, size, pxW, pxH ) { return 600 },  // or null when unknown
 *     onChange: function ( value ) {}
 *   } );
 *   panel.refresh();      // re-check blocked spots / DPI (QR or size changed)
 *   YPLogoUpload.url( code )   // picture for the live preview
 */
( function () {
	'use strict';

	var MAX_SIDE = 3000;
	var SVG_SIDE = 2400;
	var localUrls = {};
	var restRoot = '';

	function esc( s ) {
		return String( s == null ? '' : s ).replace( /[&<>"']/g, function ( c ) {
			return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ c ];
		} );
	}

	/** Where the live preview reads a logo: the local copy right after upload, else the site. */
	function url( code ) {
		return localUrls[ code ] || ( restRoot + 'logo-files/' + code );
	}

	/* ---------- Reading and cleaning a file ---------- */

	function readText( file ) {
		return new Promise( function ( resolve, reject ) {
			var r = new FileReader();
			r.onload = function () { resolve( String( r.result || '' ) ); };
			r.onerror = reject;
			r.readAsText( file );
		} );
	}

	function loadImage( src ) {
		return new Promise( function ( resolve, reject ) {
			var img = new Image();
			img.onload = function () { resolve( img ); };
			img.onerror = function () { reject( new Error( 'That file could not be opened as a picture. Try a PNG, JPG or SVG.' ) ); };
			img.src = src;
		} );
	}

	function isSvg( file ) {
		return /svg/i.test( file.type ) || /\.svg$/i.test( file.name );
	}

	/** The file drawn on a canvas at a size good for print. */
	function decode( file ) {
		if ( /pdf/i.test( file.type ) || /\.pdf$/i.test( file.name ) ) {
			return Promise.reject( new Error( 'PDF logos aren’t supported here yet. Please save your logo as PNG or SVG.' ) );
		}
		if ( isSvg( file ) ) {
			return readText( file ).then( function ( text ) {
				var doc = new DOMParser().parseFromString( text, 'image/svg+xml' );
				var root = doc.documentElement;
				if ( ! root || 'svg' !== root.nodeName.toLowerCase() ) {
					throw new Error( 'That SVG could not be read. Try exporting it again, or use a PNG.' );
				}
				var vb = ( root.getAttribute( 'viewBox' ) || '' ).split( /[\s,]+/ ).map( Number );
				var w = parseFloat( root.getAttribute( 'width' ) ) || ( vb.length === 4 ? vb[ 2 ] : 0 ) || 300;
				var h = parseFloat( root.getAttribute( 'height' ) ) || ( vb.length === 4 ? vb[ 3 ] : 0 ) || 150;
				var k = SVG_SIDE / Math.max( w, h );
				root.setAttribute( 'width', Math.round( w * k ) );
				root.setAttribute( 'height', Math.round( h * k ) );
				if ( vb.length !== 4 ) {
					root.setAttribute( 'viewBox', '0 0 ' + w + ' ' + h );
				}
				var markup = new XMLSerializer().serializeToString( root );
				return loadImage( 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent( markup ) ).then( function ( img ) {
					return { img: img, w: Math.round( w * k ), h: Math.round( h * k ), vector: true };
				} );
			} );
		}
		var src = URL.createObjectURL( file );
		return loadImage( src ).then( function ( img ) {
			URL.revokeObjectURL( src );
			var k = Math.min( 1, MAX_SIDE / Math.max( img.naturalWidth, img.naturalHeight ) );
			return { img: img, w: Math.max( 1, Math.round( img.naturalWidth * k ) ), h: Math.max( 1, Math.round( img.naturalHeight * k ) ), vector: false };
		} );
	}

	function canvasOf( w, h ) {
		var c = document.createElement( 'canvas' );
		c.width = w;
		c.height = h;
		return c;
	}

	/** True when the picture's edges are (nearly all) solid white: a background to knock out. */
	function hasWhiteEdge( data, w, h ) {
		var white = 0;
		var total = 0;
		function at( x, y ) {
			var i = ( y * w + x ) * 4;
			total++;
			if ( data[ i + 3 ] > 200 && data[ i ] > 235 && data[ i + 1 ] > 235 && data[ i + 2 ] > 235 ) {
				white++;
			}
		}
		var step = Math.max( 1, Math.floor( Math.max( w, h ) / 400 ) );
		for ( var x = 0; x < w; x += step ) { at( x, 0 ); at( x, h - 1 ); }
		for ( var y = 0; y < h; y += step ) { at( 0, y ); at( w - 1, y ); }
		return total > 0 && white / total > 0.85;
	}

	/** Near-white pixels joined to the edge become clear; their soft rim fades out. */
	function knockOut( ctx, w, h ) {
		var image = ctx.getImageData( 0, 0, w, h );
		var d = image.data;
		var seen = new Uint8Array( w * h );
		var stack = [];
		function light( p ) {
			var i = p * 4;
			return d[ i + 3 ] < 20 || ( d[ i ] > 225 && d[ i + 1 ] > 225 && d[ i + 2 ] > 225 );
		}
		function push( p ) {
			if ( ! seen[ p ] && light( p ) ) {
				seen[ p ] = 1;
				stack.push( p );
			}
		}
		var x, y;
		for ( x = 0; x < w; x++ ) { push( x ); push( ( h - 1 ) * w + x ); }
		for ( y = 0; y < h; y++ ) { push( y * w ); push( y * w + w - 1 ); }
		while ( stack.length ) {
			var p = stack.pop();
			d[ p * 4 + 3 ] = 0;
			x = p % w;
			y = ( p - x ) / w;
			if ( x > 0 ) { push( p - 1 ); }
			if ( x < w - 1 ) { push( p + 1 ); }
			if ( y > 0 ) { push( p - w ); }
			if ( y < h - 1 ) { push( p + w ); }
		}
		// Anti-aliased rim: pale pixels next to a cleared one keep only their ink.
		for ( y = 1; y < h - 1; y++ ) {
			for ( x = 1; x < w - 1; x++ ) {
				var q = y * w + x;
				if ( seen[ q ] || ! ( seen[ q - 1 ] || seen[ q + 1 ] || seen[ q - w ] || seen[ q + w ] ) ) {
					continue;
				}
				var i = q * 4;
				var lo = Math.min( d[ i ], d[ i + 1 ], d[ i + 2 ] );
				if ( lo > 150 ) {
					d[ i + 3 ] = Math.round( d[ i + 3 ] * Math.min( 1, ( 255 - lo ) / 105 ) );
				}
			}
		}
		ctx.putImageData( image, 0, 0 );
	}

	/** Box around everything not clear, or null for an empty picture. */
	function inkBox( ctx, w, h ) {
		var d = ctx.getImageData( 0, 0, w, h ).data;
		var x0 = w, y0 = h, x1 = -1, y1 = -1;
		for ( var y = 0; y < h; y++ ) {
			for ( var x = 0; x < w; x++ ) {
				if ( d[ ( y * w + x ) * 4 + 3 ] > 8 ) {
					if ( x < x0 ) { x0 = x; }
					if ( x > x1 ) { x1 = x; }
					if ( y < y0 ) { y0 = y; }
					if ( y > y1 ) { y1 = y; }
				}
			}
		}
		return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
	}

	/**
	 * The cleaned logo: { canvas, w, h, hadBg, removed, vector }.
	 * removeBg false keeps a white background exactly as uploaded.
	 */
	function clean( decoded, removeBg ) {
		var c = canvasOf( decoded.w, decoded.h );
		var ctx = c.getContext( '2d', { willReadFrequently: true } );
		ctx.drawImage( decoded.img, 0, 0, decoded.w, decoded.h );
		var hadBg = hasWhiteEdge( ctx.getImageData( 0, 0, decoded.w, decoded.h ).data, decoded.w, decoded.h );
		if ( hadBg && removeBg ) {
			knockOut( ctx, decoded.w, decoded.h );
		}
		var box = inkBox( ctx, decoded.w, decoded.h );
		if ( ! box ) {
			throw new Error( 'That file looks empty. Please check it and try again.' );
		}
		var out = canvasOf( box.w, box.h );
		out.getContext( '2d' ).drawImage( c, box.x, box.y, box.w, box.h, 0, 0, box.w, box.h );
		return { canvas: out, w: box.w, h: box.h, hadBg: hadBg, removed: hadBg && removeBg, vector: decoded.vector };
	}

	function toBlob( canvas ) {
		return new Promise( function ( resolve, reject ) {
			canvas.toBlob( function ( blob ) {
				if ( blob ) {
					resolve( blob );
				} else {
					reject( new Error( 'Your logo could not be prepared. Try a smaller file.' ) );
				}
			}, 'image/png' );
		} );
	}

	function upload( cleaned, original, opts ) {
		return toBlob( cleaned.canvas ).then( function ( blob ) {
			var body = new FormData();
			body.append( 'file', blob, ( original.name || 'logo' ).replace( /\.[a-z0-9]+$/i, '' ) + '.png' );
			body.append( 'original', original, original.name || 'logo' );
			body.append( 'save', opts.save ? '1' : '0' );
			var headers = {};
			if ( opts.nonce ) {
				headers[ 'X-WP-Nonce' ] = opts.nonce;
			}
			return fetch( opts.restUrl + 'logo-files', { method: 'POST', body: body, headers: headers, credentials: 'same-origin' } )
				.then( function ( r ) {
					return r.json().catch( function () { return {}; } ).then( function ( json ) {
						if ( ! r.ok || ! json.logo ) {
							throw new Error( json.message || 'Your logo could not be uploaded. Please try again.' );
						}
						localUrls[ json.logo.code ] = URL.createObjectURL( blob );
						return json.logo;
					} );
				} );
		} );
	}

	/* ---------- The box on the template page ---------- */

	var SIZES = [ [ 's', 'S' ], [ 'm', 'M' ], [ 'l', 'L' ] ];

	function parse( value ) {
		var m = /^([A-Z0-9]{12})\|([a-z0-9-]+)\|(s|m|l)\|(orig|text)(\|anyway)?$/.exec( String( value || '' ) );
		return m ? { code: m[ 1 ], spot: m[ 2 ], size: m[ 3 ], color: m[ 4 ], anyway: !! m[ 5 ] } : null;
	}

	function panel( container, opts ) {
		restRoot = opts.restUrl || restRoot;
		var start = parse( opts.value );
		var S = {
			logo: start ? { code: start.code, url: url( start.code ), name: 'Your logo', w: 0, h: 0 } : null,
			spot: start ? start.spot : ( opts.spots[ 0 ] ? opts.spots[ 0 ].key : '' ),
			size: start ? start.size : 'm',
			color: start ? start.color : 'orig',
			anyway: start ? start.anyway : false,
			removeBg: true,
			save: true,
			busy: false,
			error: '',
			decoded: null,
			file: null,
			cleaned: null,
			saved: []
		};

		function value() {
			if ( ! S.logo || ! S.spot ) {
				return '';
			}
			return [ S.logo.code, S.spot, S.size, S.color ].join( '|' ) + ( S.anyway && 'bad' === dpiLevel() ? '|anyway' : '' );
		}

		function emit() {
			opts.onChange( value() );
		}

		function dpiNow() {
			if ( ! S.logo || ! S.logo.w || ! opts.dpi ) {
				return null;
			}
			return opts.dpi( S.spot, S.size, S.logo.w, S.logo.h );
		}

		function dpiLevel() {
			var dpi = dpiNow();
			if ( null == dpi ) {
				return '';
			}
			return dpi >= 300 ? 'ok' : ( dpi >= 150 ? 'warn' : 'bad' );
		}

		function chk( kind, html ) {
			return '<div class="yp-logo__chk is-' + kind + '">' + html + '</div>';
		}

		function render() {
			var blocked = opts.blocked ? opts.blocked() : {};
			var html = '';
			if ( S.logo ) {
				html += '<div class="yp-logo__file">' +
					'<span class="yp-logo__thumb"><img src="' + esc( S.logo.url ) + '" alt=""></span>' +
					'<span class="yp-logo__meta"><b>' + esc( S.logo.name ) + '</b>' +
					( S.logo.w ? '<small>' + S.logo.w + ' × ' + S.logo.h + ' px' + ( S.cleaned && S.cleaned.vector ? ' · from SVG' : '' ) + '</small>' : '' ) +
					'<span class="yp-logo__links"><button type="button" class="yp-logo__link" data-logo-pick>Replace</button> · <button type="button" class="yp-logo__link" data-logo-remove>Remove</button></span></span>' +
				'</div>';
				var dpi = dpiNow();
				var level = dpiLevel();
				if ( 'ok' === level ) {
					html += chk( 'ok', '<b>Sharp enough.</b> About ' + Math.round( dpi ).toLocaleString() + ' DPI at this spot.' );
				} else if ( 'warn' === level ) {
					html += chk( 'warn', '<b>' + Math.round( dpi ) + ' DPI at this spot.</b> OK, may look a little soft up close.' );
				} else if ( 'bad' === level ) {
					html += chk( 'bad', '<b>' + Math.round( dpi ) + ' DPI: this may print blurry.</b> Upload a bigger file (or an SVG), or pick a smaller size.' +
						'<br><label class="yp-logo__inline"><input type="checkbox" data-logo-anyway' + ( S.anyway ? ' checked' : '' ) + '> Use it anyway</label>' );
				}
				if ( S.cleaned && S.cleaned.hadBg ) {
					html += chk( S.removeBg ? 'ok' : 'warn', '<b>White background ' + ( S.removeBg ? 'removed' : 'kept' ) + '.</b>' +
						'<br><label class="yp-logo__inline"><input type="checkbox" data-logo-rmbg' + ( S.removeBg ? ' checked' : '' ) + '> Remove white background</label>' );
				} else if ( S.cleaned ) {
					html += chk( 'ok', '<b>Transparent background.</b> Only your logo prints.' );
				}

				html += '<p class="yp-logo__h">Where should it go?</p><div class="yp-logo__spots" role="radiogroup" aria-label="Logo spot">' +
					opts.spots.map( function ( spot ) {
						var off = !! blocked[ spot.key ];
						return '<button type="button" role="radio" class="yp-logo__chip' + ( spot.key === S.spot ? ' is-on' : '' ) + '" data-logo-spot="' + esc( spot.key ) + '" aria-checked="' + ( spot.key === S.spot ? 'true' : 'false' ) + '"' + ( off ? ' disabled title="Used by your QR code"' : '' ) + '>' +
							esc( spot.label ) + ( off ? '<small>Used by your QR code</small>' : '' ) + '</button>';
					} ).join( '' ) +
				'</div>';
				html += '<div class="yp-logo__row"><div><p class="yp-logo__h">Size</p><div class="yp-logo__seg">' +
					SIZES.map( function ( s ) {
						return '<button type="button" data-logo-size="' + s[ 0 ] + '" class="' + ( S.size === s[ 0 ] ? 'is-on' : '' ) + '" aria-pressed="' + ( S.size === s[ 0 ] ) + '">' + s[ 1 ] + '</button>';
					} ).join( '' ) + '</div></div>' +
					'<div><p class="yp-logo__h">Colors</p><div class="yp-logo__seg">' +
						'<button type="button" data-logo-color="orig" class="' + ( 'orig' === S.color ? 'is-on' : '' ) + '" aria-pressed="' + ( 'orig' === S.color ) + '">Original</button>' +
						'<button type="button" data-logo-color="text" class="' + ( 'text' === S.color ? 'is-on' : '' ) + '" aria-pressed="' + ( 'text' === S.color ) + '">Match label text</button>' +
					'</div></div></div>';
				if ( blocked[ S.spot ] ) {
					html += chk( 'warn', 'Your QR code is using that spot, so the logo won’t print there. Pick another spot.' );
				}
			} else {
				html += '<button type="button" class="yp-logo__drop" data-logo-pick' + ( S.busy ? ' disabled' : '' ) + '>' +
					( S.busy ? 'Preparing your logo…' : '<b>Upload your logo</b><small>PNG, JPG or SVG. We remove a white background for you.</small>' ) +
				'</button>';
				if ( S.saved.length ) {
					html += '<p class="yp-logo__h">Or use a saved logo</p><div class="yp-logo__saved">' + S.saved.map( function ( l ) {
						return '<button type="button" class="yp-logo__savedbtn" data-logo-saved="' + esc( l.code ) + '" title="' + esc( l.name ) + '"><img src="' + esc( l.url ) + '" alt="' + esc( l.name ) + '"></button>';
					} ).join( '' ) + '</div>';
				}
			}
			if ( S.busy && S.logo ) {
				html += chk( 'warn', 'Preparing your logo…' );
			}
			if ( S.error ) {
				html += chk( 'bad', esc( S.error ) );
			}
			if ( opts.loggedIn && ! S.logo ) {
				html += '<label class="yp-logo__inline yp-logo__save"><input type="checkbox" data-logo-save' + ( S.save ? ' checked' : '' ) + '> Save my logo to my account for next time</label>';
			}
			html += '<input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml,.svg" data-logo-input hidden>';
			body.innerHTML = html;
		}

		function useFile( file ) {
			S.busy = true;
			S.error = '';
			render();
			decode( file ).then( function ( decoded ) {
				S.decoded = decoded;
				S.file = file;
				return prepare();
			} ).catch( function ( err ) {
				S.busy = false;
				S.error = err && err.message ? err.message : 'That logo could not be used.';
				render();
			} );
		}

		/** Cleans (again, after the background toggle) and uploads. */
		function prepare() {
			S.busy = true;
			render();
			var cleaned = clean( S.decoded, S.removeBg );
			return upload( cleaned, S.file, { restUrl: opts.restUrl, nonce: opts.nonce, save: opts.loggedIn && S.save } ).then( function ( logo ) {
				S.cleaned = cleaned;
				S.logo = { code: logo.code, url: url( logo.code ), name: S.file.name || logo.name, w: logo.w, h: logo.h };
				S.anyway = false;
				S.busy = false;
				pickOpenSpot();
				render();
				emit();
			} ).catch( function ( err ) {
				S.busy = false;
				S.error = err && err.message ? err.message : 'Your logo could not be uploaded.';
				render();
			} );
		}

		function pickOpenSpot() {
			var blocked = opts.blocked ? opts.blocked() : {};
			if ( ! S.spot || blocked[ S.spot ] ) {
				var open = opts.spots.filter( function ( s ) { return ! blocked[ s.key ]; } )[ 0 ];
				S.spot = open ? open.key : S.spot;
			}
		}

		container.innerHTML = '<div class="yp-logo">' +
			'<div class="yp-logo__head"><span class="yp-field__label">Your logo</span> <span class="yp-logo__opt">(optional)</span></div>' +
			'<div data-logo-body></div></div>';
		var body = container.querySelector( '[data-logo-body]' );

		body.addEventListener( 'click', function ( event ) {
			var t = event.target.closest( 'button' );
			if ( ! t || t.disabled ) {
				return;
			}
			if ( t.hasAttribute( 'data-logo-pick' ) ) {
				body.querySelector( '[data-logo-input]' ).click();
			} else if ( t.hasAttribute( 'data-logo-remove' ) ) {
				S.logo = null;
				S.cleaned = null;
				S.decoded = null;
				S.error = '';
				render();
				emit();
			} else if ( t.hasAttribute( 'data-logo-spot' ) ) {
				S.spot = t.getAttribute( 'data-logo-spot' );
				render();
				emit();
			} else if ( t.hasAttribute( 'data-logo-size' ) ) {
				S.size = t.getAttribute( 'data-logo-size' );
				render();
				emit();
			} else if ( t.hasAttribute( 'data-logo-color' ) ) {
				S.color = t.getAttribute( 'data-logo-color' );
				render();
				emit();
			} else if ( t.hasAttribute( 'data-logo-saved' ) ) {
				var code = t.getAttribute( 'data-logo-saved' );
				var saved = S.saved.filter( function ( l ) { return l.code === code; } )[ 0 ];
				if ( saved ) {
					S.logo = { code: saved.code, url: saved.url, name: saved.name, w: saved.w, h: saved.h };
					S.cleaned = null;
					pickOpenSpot();
					render();
					emit();
				}
			}
		} );

		body.addEventListener( 'change', function ( event ) {
			var t = event.target;
			if ( t.hasAttribute( 'data-logo-input' ) ) {
				if ( t.files && t.files[ 0 ] ) {
					useFile( t.files[ 0 ] );
				}
			} else if ( t.hasAttribute( 'data-logo-rmbg' ) ) {
				S.removeBg = t.checked;
				if ( S.decoded ) {
					prepare();
				}
			} else if ( t.hasAttribute( 'data-logo-anyway' ) ) {
				S.anyway = t.checked;
				emit();
			} else if ( t.hasAttribute( 'data-logo-save' ) ) {
				S.save = t.checked;
			}
		} );

		// A starting value (cart edit, reorder): fill in the picture's size for the DPI check.
		if ( S.logo ) {
			var probe = new Image();
			probe.onload = function () {
				if ( S.logo && ! S.logo.w ) {
					S.logo.w = probe.naturalWidth;
					S.logo.h = probe.naturalHeight;
					render();
				}
			};
			probe.src = S.logo.url;
		}

		if ( opts.loggedIn ) {
			fetch( opts.restUrl + 'logo-files', { headers: opts.nonce ? { 'X-WP-Nonce': opts.nonce } : {}, credentials: 'same-origin' } )
				.then( function ( r ) { return r.ok ? r.json() : { logos: [] }; } )
				.then( function ( json ) {
					S.saved = ( json && json.logos ) || [];
					if ( ! S.logo ) {
						render();
					}
				} ).catch( function () {} );
		}

		render();

		return {
			refresh: render,
			value: value,
			setValue: function ( v ) {
				var p = parse( v );
				if ( ! p ) {
					S.logo = null;
				} else {
					S.logo = { code: p.code, url: url( p.code ), name: ( S.logo && S.logo.code === p.code ) ? S.logo.name : 'Your logo', w: S.logo && S.logo.code === p.code ? S.logo.w : 0, h: S.logo && S.logo.code === p.code ? S.logo.h : 0 };
					S.spot = p.spot;
					S.size = p.size;
					S.color = p.color;
					S.anyway = p.anyway;
				}
				render();
			}
		};
	}

	window.YPLogoUpload = {
		panel: panel,
		url: url,
		parse: parse,
		decode: decode,
		clean: clean,
		setRestUrl: function ( u ) { restRoot = u; }
	};
}() );
