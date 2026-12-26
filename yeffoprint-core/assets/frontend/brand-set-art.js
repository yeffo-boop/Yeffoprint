/**
 * Draws the pieces of a brand bundle: the vial and box labels (through
 * YPLabelSvg), the cap sticker and the thank-you sticker (canvas).
 * Shared by the Brand Bundles page (brand-bundles.js in the theme) and
 * My Account › Brand Studio › Sets (brand-studio.js).
 *
 *   var art = YPBrandSet.create( { restUrl, nonce } );
 *   art.schema( templateId )                       Promise of the configurator payload (kept)
 *   art.schema( templateId, sizeId )               The same with only that size's drawing, for small pictures
 *   art.values( schema, look, label )              { fieldId: value } for one compound
 *   art.mount( el, schema, 'vial'|'box', sizeId, values )
 *   art.cap( canvas, look, label, large, dpi )
 *   art.thanks( canvas, look, dpi )                Promise, once its logo and QR code are drawn
 *
 * look  = { own, colors: { fieldId: hex }, logo, qr, ruo, name, bg, text, accent, cap } from art.look()
 * label = { compound, strength, batch, exp }
 */
( function () {
	'use strict';

	var FONT = "Geist, 'Helvetica Neue', Arial, sans-serif";
	var INK = '#161B2C';
	/** YeffoPrint_Cap_Stickers::DEFAULT_COLOR. */
	var CAP_DEFAULT = '#E6007E';

	function hex6( hex ) {
		hex = String( hex || '' ).toUpperCase();
		return /^#[0-9A-F]{6}$/.test( hex ) ? hex : '';
	}

	function luminance( hex ) {
		return ( 0.2126 * parseInt( hex.slice( 1, 3 ), 16 ) + 0.7152 * parseInt( hex.slice( 3, 5 ), 16 ) + 0.0722 * parseInt( hex.slice( 5, 7 ), 16 ) ) / 255;
	}

	/** Same rule as YeffoPrint_Cap_Stickers::cap_color(): white text has to read on it. */
	function capColor( hex ) {
		hex = hex6( hex );
		if ( ! hex ) {
			return CAP_DEFAULT;
		}
		return luminance( hex ) > 0.8 ? INK : hex;
	}

	/** Same rule as YeffoPrint_Cap_Stickers::short_name(). */
	function shortName( compound ) {
		var parts = String( compound || '' ).trim().toUpperCase().split( /[\s\-_\/]+/ ).map( function ( p ) { return p.replace( /[^A-Z0-9+]/g, '' ); } ).filter( Boolean );
		if ( ! parts.length ) {
			return '';
		}
		if ( parts[ 0 ].length <= 2 && parts[ 1 ] ) {
			return ( parts[ 0 ] + parts[ 1 ] ).slice( 0, 5 );
		}
		return parts[ 0 ].length <= 5 ? parts[ 0 ] : parts[ 0 ].slice( 0, 4 );
	}

	/** Which of the template's fields hold each detail. */
	function fieldIds( schema ) {
		var caps = schema.caps ? schema.caps.fields : {};
		var exp = ( schema.svg && schema.svg.slot_fields && schema.svg.slot_fields.exp ) || '';
		if ( ! exp ) {
			var found = schema.field_schema.filter( function ( f ) { return 'text' === f.type && /exp/i.test( f.id ); } )[ 0 ];
			exp = found ? found.id : '';
		}
		return { compound: caps.compound || '', strength: caps.strength || '', batch: caps.batch || '', exp: exp };
	}

	function colorFields( schema ) {
		return schema.field_schema.filter( function ( f ) { return 'color_choice' === f.type; } );
	}

	/** The drawing a size prints: its own, the box layout, the tall one, or the main one (same picks as configurator.js activeSvg()). */
	function svgFor( schema, size ) {
		if ( schema.svg_sizes && schema.svg_sizes[ size.id ] ) {
			return schema.svg_sizes[ size.id ];
		}
		if ( 'box' === size.layout && schema.svg_box ) {
			return schema.svg_box;
		}
		if ( schema.svg_tall && size.print_height_mm > 0 && size.print_width_mm / size.print_height_mm <= 1.3 ) {
			return schema.svg_tall;
		}
		return schema.svg;
	}

	function sizeOf( schema, piece, sizeId ) {
		return schema.sizes.filter( function ( s ) {
			return 'box' === piece ? 'box' === s.layout : s.id === Number( sizeId );
		} )[ 0 ] || null;
	}

	function circle( ctx, r, color ) {
		ctx.beginPath();
		ctx.arc( 50, 50, r, 0, Math.PI * 2 );
		ctx.fillStyle = color;
		ctx.fill();
	}

	/** Centered text that shrinks to fit. Returns the size it was drawn at. */
	function text( ctx, str, y, size, weight, color, maxW ) {
		var font = function () { ctx.font = weight + ' ' + size + 'px ' + FONT; };
		font();
		while ( ctx.measureText( str ).width > maxW && size > 3 ) {
			size -= 0.25;
			font();
		}
		ctx.fillStyle = color;
		ctx.textAlign = 'center';
		ctx.textBaseline = 'alphabetic';
		ctx.fillText( str, 50, y );
		return size;
	}

	/** Clears the canvas and sets it up as a 100 x 100 square covering `inches`. */
	function start( canvas, inches, dpi ) {
		var px = Math.round( inches * dpi );
		canvas.width = px;
		canvas.height = px;
		var ctx = canvas.getContext( '2d' );
		ctx.setTransform( px / 100, 0, 0, px / 100, 0, 0 );
		return ctx;
	}

	function create( cfg ) {
		var schemas = {};
		var images = {};

		function image( key, load ) {
			images[ key ] = images[ key ] || load().then( function ( src ) {
				return new Promise( function ( resolve ) {
					var img = new Image();
					img.onload = function () { resolve( img ); };
					img.onerror = function () { delete images[ key ]; resolve( null ); };
					img.src = src;
				} );
			} ).catch( function () { delete images[ key ]; return null; } );
			return images[ key ];
		}

		function qrImage( url ) {
			return image( 'qr:' + url, function () {
				return fetch( cfg.restUrl + 'qr?format=svg&text=' + encodeURIComponent( url ) ).then( function ( r ) {
					if ( ! r.ok ) {
						throw new Error( 'qr' );
					}
					return r.text();
				} ).then( function ( svg ) { return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent( svg ); } );
			} );
		}

		function logoUrl( code ) {
			return cfg.restUrl + 'logo-files/' + code;
		}

		/** The brand's logo picture; a one-color logo comes back in that color. */
		function logoImage( value, color ) {
			var logo = window.YPLogoUpload ? window.YPLogoUpload.parse( value ) : null;
			if ( ! logo ) {
				return Promise.resolve( null );
			}
			return image( 'logo:' + logo.code, function () { return Promise.resolve( logoUrl( logo.code ) ); } ).then( function ( img ) {
				if ( ! img || 'text' !== logo.color ) {
					return img;
				}
				var tinted = document.createElement( 'canvas' );
				tinted.width = img.width;
				tinted.height = img.height;
				var ctx = tinted.getContext( '2d' );
				ctx.drawImage( img, 0, 0, img.width, img.height );
				ctx.globalCompositeOperation = 'source-in';
				ctx.fillStyle = color;
				ctx.fillRect( 0, 0, img.width, img.height );
				return tinted;
			} );
		}

		return {
			schema: function ( id, onlySize ) {
				// The whole payload, when it's here already, serves both.
				var key = onlySize && ! schemas[ id ] ? id + ':' + onlySize : id;
				var path = 'templates/' + id + '/configurator';
				if ( key !== id ) {
					path += ( -1 === cfg.restUrl.indexOf( '?' ) ? '?' : '&' ) + 'drawing_size=' + onlySize;
				}
				schemas[ key ] = schemas[ key ] || fetch( cfg.restUrl + path, {
					credentials: 'same-origin',
					headers: cfg.nonce ? { 'X-WP-Nonce': cfg.nonce } : {}
				} ).then( function ( r ) {
					if ( ! r.ok ) {
						throw new Error( 'That design couldn\u2019t be loaded. Please try again.' );
					}
					return r.json();
				} ).catch( function ( e ) {
					delete schemas[ key ];
					throw e;
				} );
				return schemas[ key ];
			},

			/**
			 * What a brand turns this template into: the same picks the
			 * template page makes for a brand (configurator.js applyBrand()).
			 * `own` = a design made for this customer, which keeps its artwork.
			 */
			look: function ( schema, brand, opts ) {
				var b = brand && ! opts.own ? brand : {};
				var colors = {};
				var by = { bg: '', text: '', accent: '' };
				colorFields( schema ).forEach( function ( f ) {
					var key = 'background' === f.target ? 'bg' : ( 'text' === f.target ? 'text' : ( by.accent ? '' : 'accent' ) );
					colors[ f.id ] = hex6( key ? b[ key ] : '' ) || hex6( f.default ) || f.default;
					if ( key && ! by[ key ] ) {
						by[ key ] = colors[ f.id ];
						by[ key + 'Id' ] = f.id;
					}
				} );
				// Colors that would hide this template's text are swapped for ones that read (label-colors.js).
				if ( window.YPLabelColors && ( b.bg || b.text || b.accent ) ) {
					var parts = {};
					var brandParts = [];
					colorFields( schema ).forEach( function ( f ) {
						if ( ! f.part ) { return; }
						parts[ f.part ] = colors[ f.id ];
						var hex = hex6( 'background' === f.target ? b.bg : ( 'text' === f.target ? b.text : ( by.accentId === f.id ? b.accent : '' ) ) );
						if ( hex ) { brandParts.push( f.part ); }
					} );
					var fitted = window.YPLabelColors.fit( schema, parts, brandParts );
					colorFields( schema ).forEach( function ( f ) {
						if ( f.part && fitted[ f.part ] ) { colors[ f.id ] = fitted[ f.part ]; }
					} );
				}
				// The stickers wear the brand's own colors, also beside a design that keeps its artwork.
				var worn = brand || {};
				var bg = hex6( worn.bg ) || hex6( by.bg );
				var accent = hex6( worn.accent ) || hex6( by.accent ) || hex6( worn.text ) || hex6( by.text ) || INK;
				return {
					own: !! opts.own,
					colors: colors,
					logo: ( b && b.logo ) || '',
					thanksLogo: ( brand && brand.logo ) || '',
					qr: opts.qr || '',
					ruo: !! opts.ruo,
					name: opts.name || '',
					bg: bg || '#FFFFFF',
					text: hex6( worn.text ) || hex6( by.text ) || INK,
					accent: accent,
					// Caps are printed with white text, so a light accent gives way to a darker color of the design.
					cap: [ accent, bg, hex6( by.text ), INK ].filter( function ( c ) { return c && luminance( c ) <= 0.6; } )[ 0 ]
				};
			},

			values: function ( schema, look, label ) {
				var ids = fieldIds( schema );
				var out = {};
				schema.field_schema.forEach( function ( f ) {
					var value = f.default || '';
					if ( 'color_choice' === f.type ) {
						value = look.colors[ f.id ];
					} else if ( 'qr_code' === f.type ) {
						value = look.qr.length <= ( f.max_chars || 500 ) ? look.qr : '';
					} else if ( 'research_use_only' === f.id ) {
						value = look.ruo ? 'yes' : 'no';
					} else if ( 'logo' === f.type ) {
						value = '';
						var logo = window.YPLogoUpload ? window.YPLogoUpload.parse( look.logo ) : null;
						var spots = ( schema.svg && schema.svg.logos ) || [];
						if ( logo && spots.length ) {
							var spot = spots.filter( function ( s ) { return s.key === logo.spot; } )[ 0 ] || spots[ 0 ];
							value = [ logo.code, spot.key, logo.size, logo.color ].join( '|' ) + ( logo.anyway ? '|anyway' : '' );
						}
					}
					out[ f.id ] = value;
				} );
				[ 'compound', 'strength', 'batch', 'exp' ].forEach( function ( k ) {
					if ( ids[ k ] ) {
						out[ ids[ k ] ] = label[ k ] || '';
					}
				} );
				return out;
			},

			fieldIds: fieldIds,
			sizeOf: sizeOf,

			/** Draws a label in `el` at the drawing's own shape. Returns the YPLabelSvg handle, or null. */
			mount: function ( el, schema, piece, sizeId, values, hideEmpty ) {
				var size = sizeOf( schema, piece, sizeId );
				var svg = size && svgFor( schema, size );
				if ( ! svg || ! window.YPLabelSvg ) {
					return null;
				}
				el.style.aspectRatio = size.print_width_mm + ' / ' + size.print_height_mm;
				var colors = {};
				var placeholders = {};
				schema.field_schema.forEach( function ( f ) {
					if ( 'color_choice' === f.type && f.part ) {
						colors[ f.part ] = values[ f.id ];
					}
					placeholders[ f.id ] = f.label;
				} );
				return window.YPLabelSvg.mount( el, svg, {
					colors: colors,
					values: values,
					placeholders: placeholders,
					font: schema.preview_font || '',
					hideEmpty: !! hideEmpty,
					qrUrl: function ( t ) { return cfg.restUrl + 'qr?format=png&text=' + encodeURIComponent( t ); },
					logoUrl: logoUrl
				} );
			},

			/** The color dot, laid out like YeffoPrint_Cap_Stickers::png(), which makes the print file. */
			cap: function ( canvas, look, label, large, dpi ) {
				var ctx = start( canvas, large ? 0.75 : 0.5, dpi );
				var color = capColor( look.cap );
				circle( ctx, 50, color );
				circle( ctx, 44, 'rgba(255,255,255,.45)' );
				circle( ctx, 42, color );
				var second = String( label.strength || '' ).slice( 0, large ? 12 : 10 );
				ctx.fillStyle = '#FFFFFF';
				ctx.textAlign = 'center';
				ctx.font = '800 30px ' + FONT;
				ctx.fillText( shortName( label.compound ), 50, second ? 52 : 60, 74 );
				ctx.font = '600 13px ' + FONT;
				ctx.fillText( second, 50, 74, 66 );
			},

			/**
			 * The 2" thank-you sticker: the brand's logo (or name), "Thank
			 * you", and its QR code. This drawing is also the print file, so
			 * it covers the whole circle and stays clear outside it.
			 */
			thanks: function ( canvas, look, dpi ) {
				// A picked text color that can't be read on the background gives way to black or white.
				var ink = Math.abs( luminance( look.text ) - luminance( look.bg ) ) < 0.25 ? ( luminance( look.bg ) > 0.5 ? INK : '#FFFFFF' ) : look.text;
				return Promise.all( [
					look.qr ? qrImage( look.qr ) : null,
					look.thanksLogo ? logoImage( look.thanksLogo, ink ) : null,
					document.fonts && document.fonts.load ? Promise.all( [ document.fonts.load( '800 30px Geist' ), document.fonts.load( '600 30px Geist' ) ] ).catch( function () {} ) : null
				] ).then( function ( got ) {
					var qr = got[ 0 ], logo = got[ 1 ];
					if ( look.qr && ! qr ) {
						return Promise.reject( new Error( 'The QR code for your thank-you sticker couldn\u2019t be made. Check the link and try again.' ) );
					}
					if ( look.thanksLogo && ! logo ) {
						return Promise.reject( new Error( 'Your logo couldn\u2019t be loaded. Please try again.' ) );
					}
					var ctx = start( canvas, 2, dpi );
					circle( ctx, 50, look.bg );
					circle( ctx, 46, look.accent );
					circle( ctx, 44.6, look.bg );
					var top = qr ? 25 : 42; // Middle of the logo or name.
					if ( logo ) {
						var w = qr ? 46 : 62, h = qr ? 15 : 26;
						var k = Math.min( w / logo.width, h / logo.height );
						ctx.drawImage( logo, 50 - logo.width * k / 2, top - logo.height * k / 2, logo.width * k, logo.height * k );
					} else {
						text( ctx, look.name || 'Your brand', top + ( qr ? 3 : 4 ), qr ? 10 : 14, 800, ink, qr ? 56 : 74 );
					}
					text( ctx, qr ? 'Thank you!' : 'Thank you for your order!', qr ? 42 : 67, qr ? 7 : 6.5, 600, ink, 70 );
					if ( qr ) {
						ctx.fillStyle = '#FFFFFF';
						ctx.fillRect( 33, 47, 34, 34 );
						ctx.imageSmoothingEnabled = false;
						ctx.drawImage( qr, 33, 47, 34, 34 );
						ctx.imageSmoothingEnabled = true;
					}
				} );
			}
		};
	}

	window.YPBrandSet = { create: create };
}() );
