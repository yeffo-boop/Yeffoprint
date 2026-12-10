/**
 * "On vial" preview: the customer's live label wrapped around a real-looking
 * container (3 mL / 10 mL peptide vial, nasal spray bottle or pen) in 3D,
 * turned by dragging. Direct request (2026-11-30): the vial must look like a
 * real peptide vial, not drawn shapes, so it's modelled to scale in mm:
 * clear glass with real refraction, a rubber stopper in the neck, a crimped
 * aluminium seal with a flip-off cap and a freeze-dried peptide cake.
 *
 * three.js (assets/vendor/three) is loaded only when this view opens.
 *
 *   var v = YPVial3D.mount( el, { threeUrl, container: 'vial3', labelMm: { w: 45, h: 21 }, finish: 'glossy' } );
 *   v.setLabel( canvasOrImage );  v.setFinish( 'holographic' );  v.setContainer( 'vial10', { w: 60, h: 30 } );
 *   v.destroy();
 *
 * YPVial3D.containerFor( size ) picks the container for a configurator Size.
 * YPVial3D.svgToCanvas( svgEl, widthPx ) turns the live SVG label into a
 * texture canvas (with its web fonts embedded so the text matches).
 */
( function () {
	'use strict';

	var threePromise = null;

	function loadThree( url ) {
		if ( ! threePromise ) {
			threePromise = import( url ).catch( function ( error ) {
				threePromise = null;
				throw error;
			} );
		}
		return threePromise;
	}

	function webglOk() {
		try {
			var c = document.createElement( 'canvas' );
			return !! ( window.WebGLRenderingContext && ( c.getContext( 'webgl2' ) || c.getContext( 'webgl' ) ) );
		} catch ( e ) {
			return false;
		}
	}

	/* ---------- Containers, in millimetres ---------- */

	var CONTAINERS = {
		// 3 mL serum vial: 17 mm across, 38 mm tall, 13 mm crimp.
		vial3: { kind: 'vial', R: 8.5, bodyTop: 25.5, shoulder: 4.5, neckR: 5.4, lipR: 6.6, H: 36, capColor: 0x1d2440, powder: 3.2, label: { w: 45, h: 21 } },
		// 10 mL serum vial: 24 mm across, 50 mm tall, 20 mm crimp.
		vial10: { kind: 'vial', R: 12, bodyTop: 36, shoulder: 6, neckR: 8.2, lipR: 10, H: 50.5, capColor: 0x1d2440, powder: 4.2, label: { w: 60, h: 30 } },
		// 15 mL nasal spray bottle with a white metered pump.
		nasal: { kind: 'nasal', R: 11.5, bodyTop: 40, shoulder: 6, neckR: 6.8, H: 50, label: { w: 60, h: 30 } },
		// Reusable peptide pen, 16 mm across.
		pen: { kind: 'pen', R: 8, label: { w: 51, h: 45 } },
		// YeffoWraps pen wraps (class-pen-wraps.php): the wrap goes all the
		// way round the barrel, centred between the dose window and the
		// cartridge holder. Stand-in sizes until Jeff's measurements; the
		// wrap's own mm (the Size) always sets the wrap.
		penV2: { kind: 'pen', wrap: true, R: 8, bodyLen: 70, tint: 0xe9eaec, label: { w: 51, h: 45 } },
		penV3: { kind: 'pen', wrap: true, R: 8.25, bodyLen: 74, tint: 0x2b2e33, label: { w: 52, h: 48 } },
		penSavvio: { kind: 'pen', wrap: true, R: 8.5, bodyLen: 66, tint: 0xb9bec6, knobLen: 18, label: { w: 54, h: 42 } },
		// 24 oz insulated stainless water bottle (Sticker Designer "On
		// bottle"): 73 mm across, 26 cm tall with its loop cap. The sticker
		// is a die-cut decal, not a wrap-around label.
		bottle: { kind: 'bottle', R: 36.5, H: 228, tint: 0x1f8f84, decal: true, start: 0, label: { w: 76, h: 76 } },
		// Matte black single 3 mL vial carton (tuck ends), about 26 x 26 x
		// 64 mm, with the Vial Box sticker on its front face.
		box: { kind: 'box', W: 26, D: 26, H: 64, tint: 0x16171a, decal: true, start: 0.42, label: { w: 22.2, h: 57.2 } },
		// 13-inch aluminium laptop, open, seen from behind so the lid (and
		// the sticker on it) faces you: 304 x 212 mm lid, 11 mm base.
		laptop: { kind: 'laptop', W: 304, D: 215, lidH: 212, tint: 0x7d8087, decal: true, start: 0.32, label: { w: 76, h: 76 } },
		// Candle & jar stickers (Sticker Packs, direct request: "preview
		// show on an actual candle and a jar... rendered realistically").
		// 8 oz candle tumbler: 76 mm across, 95 mm tall, poured wax and a
		// cotton wick. The glass color is a tint (amber, clear, black, white).
		candle: { kind: 'candle', R: 38, H: 95, tint: 0x6e3a12, decal: true, start: 0, label: { w: 88.9, h: 50.8 } },
		// The same candle turned upside down, sticker on its bottom.
		candleBottom: { kind: 'candle', R: 38, H: 95, tint: 0x6e3a12, decal: true, bottom: true, start: 0, label: { w: 50.8, h: 50.8 } },
		// Regular mouth pint mason jar of jam: 76 mm across, gold band and
		// lid, sticker on the lid.
		masonLid: { kind: 'mason', R: 38, H: 118, fill: 'jam', top: true, decal: true, start: 0, label: { w: 63.5, h: 63.5 } },
		// The same jar with honey, sticker on the front.
		mason: { kind: 'mason', R: 38, H: 118, fill: 'honey', decal: true, start: 0, label: { w: 76.2, h: 50.8 } },
		// 4 oz white cosmetic jar with a black screw cap, sticker on the cap.
		cosmetic: { kind: 'cosmetic', R: 34, H: 40, top: true, decal: true, start: 0, label: { w: 63.5, h: 63.5 } },
		// Glass pantry canister with a bamboo lid, filled with flour.
		canister: { kind: 'canister', R: 52, H: 150, decal: true, start: 0, label: { w: 76.2, h: 38.1 } },
		// Food labels (/food-labels/): a jam jar with a 6 x 2" wrap label
		// and an optional lid sticker (extra 'lid'), a kraft stand-up pouch
		// with an optional back label (extra 'back'), and a kraft bakery box
		// with a top label and an optional date seal (extra 'seal').
		foodJar: { kind: 'mason', R: 38, H: 118, fill: 'jam', lidExtra: true, elev: 0.36, decal: true, start: 0, label: { w: 152.4, h: 50.8 } },
		pouch: { kind: 'pouch', W: 140, H: 215, decal: true, start: -0.22, label: { w: 88.9, h: 114.3 } },
		bakeryBox: { kind: 'bakerybox', W: 170, D: 170, Hb: 70, decal: true, start: -0.45, label: { w: 101.6, h: 63.5 } },
		// A date seal on its own, on the front of the same box.
		bakerySeal: { kind: 'bakerybox', W: 170, D: 170, Hb: 70, sealOnly: true, decal: true, start: -0.3, label: { w: 44.5, h: 44.5 } }
	};

	function containerFor( size ) {
		if ( ! size ) {
			return 'vial10';
		}
		if ( 'box' === size.layout ) {
			return 'box';
		}
		var key = ( ( size.slug || '' ) + ' ' + ( size.name || '' ) ).toLowerCase();
		if ( 'wrap' === size.layout ) {
			return /savvio/.test( key ) ? 'penSavvio' : ( /(^|[^a-z0-9])v3([^a-z0-9]|$)/.test( key ) ? 'penV3' : 'penV2' );
		}
		if ( /pen/.test( key ) ) {
			return 'pen';
		}
		if ( /nasal|spray/.test( key ) ) {
			return 'nasal';
		}
		if ( /(^|\D)(1|2|3|5)\s*ml/.test( key ) ) {
			return 'vial3';
		}
		if ( /10\s*ml|20\s*ml|30\s*ml/.test( key ) ) {
			return 'vial10';
		}
		// Unnamed sizes: pick by how wide the label is.
		return ( size.print_width_mm && size.print_width_mm <= 50 ) ? 'vial3' : 'vial10';
	}

	/* ---------- SVG label -> canvas, fonts embedded ---------- */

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

	/** @font-face rules for the families the label uses, with the font files inlined (an SVG drawn as an image can't load them itself). */
	function fontCss( families ) {
		var key = families.sort().join( '|' );
		if ( fontCssCache[ key ] ) {
			return fontCssCache[ key ];
		}
		var sources = [];
		Array.prototype.forEach.call( document.styleSheets, function ( sheet ) {
			var rules = null;
			try {
				rules = sheet.cssRules;
			} catch ( e ) {
				// Cross-origin (Google Fonts): fetched as text below.
				if ( sheet.href && /fonts\.googleapis\.com/.test( sheet.href ) ) {
					sources.push( fetch( sheet.href ).then( function ( r ) { return r.text(); } ).catch( function () { return ''; } ) );
				}
				return;
			}
			var css = '';
			Array.prototype.forEach.call( rules || [], function ( rule ) {
				if ( window.CSSFontFaceRule && rule instanceof window.CSSFontFaceRule ) {
					// Resolve relative font URLs against the stylesheet.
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
			var wanted = families.map( function ( f ) { return f.replace( /['"]/g, '' ).trim().toLowerCase(); } );
			var faces = parts.join( '\n' ).match( /@font-face\s*{[^}]*}/g ) || [];
			faces = faces.filter( function ( face ) {
				var m = face.match( /font-family:\s*['"]?([^;'"]+)/i );
				return m && wanted.indexOf( m[ 1 ].trim().toLowerCase() ) !== -1;
			} ).filter( function ( face ) {
				// Latin subsets only: the label is English, and it keeps this small.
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

	function svgToCanvas( svgEl, widthPx ) {
		var clone = svgEl.cloneNode( true );
		var families = {};
		// Bake the live sizes/fonts the fitter set on each text node.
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
			copy.style.visibility = cs.visibility;
			cs.fontFamily.split( ',' ).forEach( function ( f ) {
				f = f.replace( /['"]/g, '' ).trim();
				if ( f && ! /^(serif|sans-serif|monospace|system-ui|cursive)$/i.test( f ) ) {
					families[ f ] = 1;
				}
			} );
		} );
		// Highlight boxes and other on-screen helpers stay off the vial.
		Array.prototype.forEach.call( clone.querySelectorAll( '.is-highlighted' ), function ( el ) { el.classList.remove( 'is-highlighted' ); } );
		clone.setAttribute( 'xmlns', 'http://www.w3.org/2000/svg' );

		var vb = ( svgEl.getAttribute( 'viewBox' ) || '' ).split( /[\s,]+/ ).map( Number );
		var ratio = vb.length === 4 && vb[ 2 ] && vb[ 3 ] ? vb[ 3 ] / vb[ 2 ] : 0.5;
		var w = widthPx, h = Math.round( widthPx * ratio );
		clone.setAttribute( 'width', w );
		clone.setAttribute( 'height', h );

		return fontCss( Object.keys( families ) ).then( function ( css ) {
			if ( css ) {
				var style = document.createElementNS( 'http://www.w3.org/2000/svg', 'style' );
				style.textContent = css;
				clone.insertBefore( style, clone.firstChild );
			}
			var markup = new XMLSerializer().serializeToString( clone );
			return new Promise( function ( resolve, reject ) {
				var img = new Image();
				img.onload = function () {
					var c = document.createElement( 'canvas' );
					c.width = w;
					c.height = h;
					c.getContext( '2d' ).drawImage( img, 0, 0, w, h );
					resolve( c );
				};
				img.onerror = reject;
				img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent( markup );
			} );
		} );
	}

	/* ---------- Scene ---------- */

	function mount( el, options ) {
		var api = {
			ready: null,
			setLabel: function () {},
			setFinish: function () {},
			setContainer: function () {},
			destroy: function () {}
		};
		if ( ! webglOk() ) {
			api.ready = Promise.reject( new Error( 'webgl' ) );
			return api;
		}

		var destroyed = false;
		var pendingLabel = null;
		var pendingFinish = options.finish || 'glossy';
		var pendingContainer = { key: options.container || 'vial10', labelMm: options.labelMm || null };

		api.setLabel = function ( source ) { pendingLabel = source; };
		var pendingTint = options.tint || null;
		api.setTint = function ( hex ) { pendingTint = hex; };
		api.setFinish = function ( f ) { pendingFinish = f; };
		api.setContainer = function ( key, mm ) { pendingContainer = { key: key, labelMm: mm }; };
		// A second sticker on the same object (a jar's lid, a pouch's back, a box's seal): setExtra( name, canvas or null ).
		var pendingExtras = {};
		api.setExtra = function ( name, source ) { pendingExtras[ name ] = source || false; };
		api.destroy = function () { destroyed = true; };

		api.ready = loadThree( options.threeUrl ).then( function ( THREE ) {
			if ( destroyed ) {
				return;
			}
			build( THREE );
		} );
		return api;

		function build( THREE ) {
			var canvas = document.createElement( 'canvas' );
			canvas.className = 'yp-vial3d__canvas';
			el.appendChild( canvas );

			var renderer = new THREE.WebGLRenderer( { canvas: canvas, antialias: true, alpha: false, preserveDrawingBuffer: !! options.preserveDrawingBuffer } );
			renderer.setPixelRatio( Math.min( window.devicePixelRatio || 1, 2 ) );
			renderer.toneMapping = THREE.ACESFilmicToneMapping;
			renderer.toneMappingExposure = 1.05;
			renderer.outputColorSpace = THREE.SRGBColorSpace;
			renderer.shadowMap.enabled = true;
			renderer.shadowMap.type = THREE.PCFSoftShadowMap;

			var scene = new THREE.Scene();
			scene.background = backgroundTexture( THREE );

			// Studio lighting baked into an environment map: big soft
			// boxes left/right/top give glass and aluminium their highlights.
			var pmrem = new THREE.PMREMGenerator( renderer );
			var envScene = studio( THREE );
			var envTarget = pmrem.fromScene( envScene, 0.035 );
			scene.environment = envTarget.texture;

			var key = new THREE.DirectionalLight( 0xffffff, 1.6 );
			key.position.set( -30, 140, 60 );
			key.castShadow = true;
			key.shadow.mapSize.set( 1024, 1024 );
			key.shadow.camera.left = -60; key.shadow.camera.right = 60; key.shadow.camera.top = 60; key.shadow.camera.bottom = -60;
			key.shadow.radius = 6;
			key.shadow.bias = -0.0005;
			scene.add( key );
			var fill = new THREE.DirectionalLight( 0xdfe8ff, 0.5 );
			fill.position.set( 60, 30, 40 );
			scene.add( fill );
			// Low front light, only used for the laptop: the back of its lid
			// leans toward you and faces down, away from the key light.
			var front = new THREE.DirectionalLight( 0xffffff, 0 );
			front.position.set( 20, 40, 160 );
			scene.add( front );

			// Floor that only shows the shadow and a soft contact shade.
			var floor = new THREE.Mesh( new THREE.PlaneGeometry( 1200, 1200 ), new THREE.ShadowMaterial( { opacity: 0.1 } ) );
			floor.rotation.x = -Math.PI / 2;
			floor.receiveShadow = true;
			scene.add( floor );
			var contact = new THREE.Mesh( new THREE.PlaneGeometry( 1, 1 ), new THREE.MeshBasicMaterial( { map: radialTexture( THREE ), transparent: true, depthWrite: false } ) );
			contact.rotation.x = -Math.PI / 2;
			contact.position.y = 0.02;
			scene.add( contact );

			var camera = new THREE.PerspectiveCamera( 24, 1, 1, 2000 );

			var holder = new THREE.Group(); // positions/tilts the object
			var spinner = new THREE.Group(); // turns around the object's own axis
			holder.add( spinner );
			scene.add( holder );

			var labelTexture = new THREE.Texture();
			labelTexture.colorSpace = THREE.SRGBColorSpace;
			labelTexture.anisotropy = Math.min( 8, renderer.capabilities.getMaxAnisotropy() );
			var labelMaterial = new THREE.MeshPhysicalMaterial( { map: labelTexture, roughness: 0.4, clearcoat: 1, clearcoatRoughness: 0.08 } );
			var labelBackMaterial = new THREE.MeshBasicMaterial( { color: 0xd9d5cd, side: THREE.BackSide } ); // white label backing seen through the glass
			var labelReady = false;
			var bottleTintInit = pendingTint;

			var current = null;
			var disposables = [];

			/* Extra stickers: one texture per name, kept across container changes. */
			var extraTextures = {};
			function extraTexture( name ) {
				if ( ! extraTextures[ name ] ) {
					var t = new THREE.Texture();
					t.colorSpace = THREE.SRGBColorSpace;
					t.anisotropy = Math.min( 8, renderer.capabilities.getMaxAnisotropy() );
					extraTextures[ name ] = t;
				}
				return extraTextures[ name ];
			}
			function extraMesh( geometry, name ) {
				var t = extraTexture( name );
				var m = track( new THREE.MeshPhysicalMaterial( { map: t, roughness: 0.4, clearcoat: 1, clearcoatRoughness: 0.08, alphaTest: 0.5, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 0.3 } ) );
				var x = mesh( geometry, m, { noShadow: true } );
				x.renderOrder = 1;
				x.userData.extra = name;
				x.visible = !! t.image;
				return x;
			}
			function applyExtra( name, source ) {
				var t = extraTexture( name );
				if ( source && t.image && t.image.width && ( t.image.width !== source.width || t.image.height !== source.height ) ) {
					t.dispose();
				}
				t.image = source || null;
				if ( source ) {
					t.needsUpdate = true;
				}
				spinner.traverse( function ( child ) {
					if ( child.userData && child.userData.extra === name ) {
						child.visible = !! source;
					}
				} );
				dirty = true;
			}

			function track( thing ) {
				disposables.push( thing );
				return thing;
			}

			function clearObject() {
				while ( spinner.children.length ) {
					spinner.remove( spinner.children[ 0 ] );
				}
				disposables.forEach( function ( d ) { d.dispose(); } );
				disposables = [];
			}

			/* --- Materials --- */

			// Clear glass drawn as a thin transparent shell with studio
			// reflections. (Physical transmission rendered milky on many
			// phones and costs an extra render pass, so it isn't used.)
			function glass() {
				return track( new THREE.MeshPhysicalMaterial( {
					color: 0xffffff,
					metalness: 0,
					roughness: 0.02,
					transparent: true,
					opacity: 0.16,
					specularIntensity: 1,
					envMapIntensity: 1.6,
					clearcoat: 1,
					clearcoatRoughness: 0.02,
					depthWrite: false,
					side: THREE.DoubleSide
				} ) );
			}

			// The dark edge real glass shows against a studio backdrop.
			var rimMaterial = new THREE.ShaderMaterial( {
				transparent: true,
				depthWrite: false,
				uniforms: { strength: { value: 0.5 } },
				vertexShader: 'varying vec3 vN; varying vec3 vV; void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }',
				fragmentShader: 'uniform float strength; varying vec3 vN; varying vec3 vV; void main(){ float f = 1.0 - abs(dot(normalize(vN), normalize(vV))); gl_FragColor = vec4(0.16,0.17,0.19, pow(f, 2.6) * strength); }'
			} );

			function glassMesh( geometry ) {
				var m = mesh( geometry, glass(), { noShadow: true } );
				var rim = new THREE.Mesh( geometry, rimMaterial );
				rim.renderOrder = 2;
				spinner.add( rim );
				return m;
			}

			function lathe( points, segments ) {
				return track( new THREE.LatheGeometry( points.map( function ( p ) { return new THREE.Vector2( p[ 0 ], p[ 1 ] ); } ), segments || 96 ) );
			}

			function curve( from, ctrl, to, steps ) {
				var out = [];
				for ( var i = 1; i <= steps; i++ ) {
					var t = i / steps, u = 1 - t;
					out.push( [ u * u * from[ 0 ] + 2 * u * t * ctrl[ 0 ] + t * t * to[ 0 ], u * u * from[ 1 ] + 2 * u * t * ctrl[ 1 ] + t * t * to[ 1 ] ] );
				}
				return out;
			}

			function mesh( geometry, material, opts ) {
				var m = new THREE.Mesh( geometry, material );
				m.castShadow = ! ( opts && opts.noShadow );
				m.receiveShadow = !! ( opts && opts.receive );
				spinner.add( m );
				return m;
			}

			/* --- Label sleeve --- */

			function addLabel( radius, centerY, mm, decal ) {
				var theta = Math.min( Math.PI * 2 - 0.0001, mm.w / radius );
				var geo = track( new THREE.CylinderGeometry( radius, radius, mm.h, 160, 1, true, -theta / 2, theta ) );
				var front = mesh( geo, labelMaterial, { noShadow: !! decal } );
				front.position.y = centerY;
				front.visible = labelReady;
				if ( decal ) {
					front.renderOrder = 1;
					return [ front ];
				}
				var back = mesh( geo, labelBackMaterial, { noShadow: true } );
				back.position.y = centerY;
				back.visible = labelReady;
				return [ front, back ];
			}

			/* --- Vial --- */

			function buildVial( c, mm ) {
				var R = c.R, wall = 1.0, top = c.bodyTop, sh = c.shoulder, nR = c.neckR, lR = c.lipR, H = c.H;
				var neckTop = H - 3.2;
				var outer = [ [ 0, 0 ], [ R - 1.4, 0 ], [ R - 0.45, 0.25 ], [ R - 0.08, 0.9 ], [ R, 1.8 ], [ R, top ] ]
					.concat( curve( [ R, top ], [ R, top + sh * 0.95 ], [ nR, top + sh ], 14 ) )
					.concat( [ [ nR, neckTop - 0.6 ] ] )
					.concat( curve( [ nR, neckTop - 0.6 ], [ lR, neckTop - 0.4 ], [ lR, neckTop + 0.5 ], 6 ) )
					.concat( [ [ lR, H - 0.4 ], [ lR - 0.4, H ], [ nR - wall, H ] ] );
				var inner = [ [ nR - wall, H ], [ nR - wall, top + sh - 0.3 ] ]
					.concat( curve( [ nR - wall, top + sh - 0.3 ], [ R - wall, top + sh * 0.9 - 0.4 ], [ R - wall, top - 0.6 ], 14 ) )
					.concat( [ [ R - wall, 2.6 ], [ R - wall - 0.8, 1.9 ], [ 0, 1.7 ] ] );
				glassMesh( lathe( outer.concat( inner ) ) );

				// Freeze-dried peptide: a white cake with a slightly uneven top.
				if ( c.powder ) {
					var cake = track( new THREE.CylinderGeometry( R - wall - 0.15, R - wall - 0.15, c.powder, 72, 6 ) );
					var pos = cake.attributes.position;
					for ( var i = 0; i < pos.count; i++ ) {
						var y = pos.getY( i );
						if ( y > c.powder / 2 - 0.01 ) {
							var x = pos.getX( i ), z = pos.getZ( i );
							var r = Math.sqrt( x * x + z * z ) / ( R - wall );
							pos.setY( i, y + 0.35 * Math.sin( x * 1.7 ) * Math.cos( z * 1.3 ) - 0.5 * r * r + ( Math.random() - 0.5 ) * 0.18 );
						}
					}
					cake.computeVertexNormals();
					var cakeMesh = mesh( cake, track( new THREE.MeshStandardMaterial( { color: 0xf7f5f0, roughness: 1 } ) ), { receive: true } );
					cakeMesh.position.y = 1.75 + c.powder / 2;
				}

				// Grey rubber stopper seated in the neck.
				var stopper = mesh( track( new THREE.CylinderGeometry( nR - wall - 0.05, nR - wall - 0.25, 6, 48 ) ), track( new THREE.MeshStandardMaterial( { color: 0x7d838c, roughness: 0.85 } ) ) );
				stopper.position.y = H - 2.6;

				// Crimped aluminium seal: wraps the lip and rolls under it.
				var crimpR = lR + 0.35;
				var crimpBottom = neckTop - 0.9;
				var alu = track( new THREE.MeshPhysicalMaterial( { color: 0xd9dce0, metalness: 1, roughness: 0.28, clearcoat: 0.3 } ) );
				mesh( lathe( [ [ nR + 0.15, crimpBottom - 0.2 ], [ lR - 0.2, crimpBottom - 0.35 ], [ crimpR, crimpBottom + 0.3 ], [ crimpR, H + 0.25 ], [ crimpR - 0.35, H + 0.55 ], [ lR * 0.55, H + 0.55 ] ], 96 ), alu );

				// Flip-off plastic cap.
				var capR = crimpR + 0.25;
				var capH = R > 10 ? 3.4 : 2.7;
				var cap = track( new THREE.MeshPhysicalMaterial( { color: c.capColor, roughness: 0.38, clearcoat: 0.6, clearcoatRoughness: 0.25 } ) );
				var capPts = [ [ 0, H + 0.55 ], [ capR - 0.5, H + 0.55 ], [ capR, H + 1 ], [ capR, H + 0.55 + capH - 0.6 ], [ capR - 0.6, H + 0.55 + capH ], [ 0, H + 0.55 + capH ] ];
				mesh( lathe( capPts, 96 ), cap );

				var labelY = 2.2 + ( top - 2.2 ) / 2 + 0.4;
				addLabel( R + 0.06, Math.min( labelY, top - mm.h / 2 + 1.5 ), mm );
				return { height: H + 0.55 + capH, width: R * 2, horizontal: false };
			}

			/* --- Nasal spray --- */

			function buildNasal( c, mm ) {
				var R = c.R, wall = 1.1, top = c.bodyTop, sh = c.shoulder, nR = c.neckR, H = c.H;
				var outer = [ [ 0, 0 ], [ R - 1.6, 0 ], [ R - 0.5, 0.3 ], [ R, 1.9 ], [ R, top ] ]
					.concat( curve( [ R, top ], [ R, top + sh ], [ nR, top + sh ], 14 ) )
					.concat( [ [ nR, H ], [ nR - wall, H ], [ nR - wall, top + sh - 0.3 ] ] )
					.concat( curve( [ nR - wall, top + sh - 0.3 ], [ R - wall, top + sh - 0.4 ], [ R - wall, top - 0.6 ], 14 ) )
					.concat( [ [ R - wall, 2.6 ], [ 0, 1.8 ] ] );
				glassMesh( lathe( outer ) );

				// Liquid about three-quarters full.
				var liquidTop = top * 0.78;
				var liquid = track( new THREE.MeshPhysicalMaterial( { color: 0xd8e9f2, transparent: true, opacity: 0.28, roughness: 0.05, envMapIntensity: 0.6, depthWrite: false } ) );
				var liq = mesh( lathe( [ [ 0, 1.9 ], [ R - wall - 0.9, 1.95 ], [ R - wall - 0.08, 2.8 ], [ R - wall - 0.08, liquidTop ], [ 0, liquidTop ] ] ), liquid, { noShadow: true } );
				liq.renderOrder = -1;

				var white = track( new THREE.MeshPhysicalMaterial( { color: 0xf6f6f4, roughness: 0.35, clearcoat: 0.5 } ) );
				// Dip tube.
				var tube = mesh( track( new THREE.CylinderGeometry( 0.7, 0.7, H - 3, 16 ) ), track( new THREE.MeshPhysicalMaterial( { color: 0xffffff, transparent: true, opacity: 0.45, roughness: 0.2, depthWrite: false } ) ), { noShadow: true } );
				tube.position.y = ( H - 3 ) / 2 + 2.2;
				// Pump: collar, finger flange, nozzle.
				mesh( lathe( [ [ nR + 0.3, H - 6 ], [ nR + 1.6, H - 5.8 ], [ nR + 1.6, H + 1.5 ], [ 4.2, H + 2 ] ], 72 ), white );
				var flangeY = H + 2;
				mesh( lathe( [ [ 4, flangeY ], [ R - 0.5, flangeY + 0.3 ], [ R, flangeY + 1.2 ], [ R - 0.4, flangeY + 2.4 ], [ 4.4, flangeY + 2.6 ] ], 96 ), white );
				var noseBase = flangeY + 2.6;
				mesh( lathe( [ [ 4.4, noseBase ], [ 4.6, noseBase + 2 ], [ 3.6, noseBase + 13 ], [ 2.5, noseBase + 19 ], [ 1.6, noseBase + 21 ], [ 0.6, noseBase + 21.4 ], [ 0, noseBase + 21.4 ] ], 72 ), white );

				addLabel( R + 0.06, 2.4 + ( top - 2.4 ) / 2, mm );
				return { height: noseBase + 21.4, width: R * 2, horizontal: false };
			}

			/* --- Pen, standing: its label's width wraps around it, so the text reads across --- */

			function buildPen( c, mm ) {
				var R = c.R, knobLen = c.knobLen || 15;
				var knob = track( new THREE.MeshPhysicalMaterial( { color: 0x9ea3a9, metalness: 0.9, roughness: 0.32 } ) );
				var body = track( new THREE.MeshPhysicalMaterial( { color: c.tint || 0xeeeeec, roughness: 0.55, clearcoat: 0.2 } ) );
				var ribs = [];
				for ( var i = 0; i <= 18; i++ ) {
					ribs.push( [ R - 1.4 + ( i % 2 ? 0.35 : 0 ), i * ( knobLen - 0.6 ) / 18 ] );
				}
				var b0 = knobLen;
				mesh( lathe( [ [ 0, 0 ], [ R - 2.6, 0 ], [ R - 1.4, 0.6 ] ].concat( ribs ).concat( [ [ R - 0.8, b0 ] ] ), 72 ), knob );
				// A wrap needs the barrel to be at least as long as the wrap plus the dose window.
				var bodyLen = c.wrap ? Math.max( c.bodyLen || 66, mm.h + 16 ) : 66;
				mesh( lathe( [ [ R - 0.8, b0 ], [ R, b0 + 0.6 ], [ R, b0 + bodyLen ], [ R - 0.5, b0 + 0.4 + bodyLen ] ], 96 ), body );
				// Dose window: a dark inset near the knob end, opposite the label seam (wraps leave it clear).
				var windowMesh = mesh( track( new THREE.CylinderGeometry( R + 0.02, R + 0.02, 8, 24, 1, true, Math.PI - 0.32, 0.64 ) ), track( new THREE.MeshPhysicalMaterial( { color: 0x23272e, roughness: 0.15, clearcoat: 1 } ) ), { noShadow: true } );
				windowMesh.position.y = b0 + 6;
				// Clear cartridge holder with the cartridge inside.
				var holderStart = b0 + 0.4 + bodyLen;
				glassMesh( lathe( [ [ R - 0.5, holderStart ], [ R - 0.6, holderStart + 34 ], [ R - 2.4, holderStart + 38 ], [ 2.6, holderStart + 40 ], [ 2.6, holderStart + 44 ], [ 1.5, holderStart + 44.3 ] ], 72 ) );
				var cart = mesh( track( new THREE.CylinderGeometry( R - 2, R - 2, 30, 48 ) ), track( new THREE.MeshPhysicalMaterial( { color: 0xeee8d6, transparent: true, opacity: 0.3, roughness: 0.04, clearcoat: 1, depthWrite: false } ) ), { noShadow: true } );
				cart.position.y = holderStart + 18;
				var plunger = mesh( track( new THREE.CylinderGeometry( R - 2.05, R - 2.05, 4, 48 ) ), track( new THREE.MeshStandardMaterial( { color: 0x3b3f46, roughness: 0.7 } ) ) );
				plunger.position.y = holderStart + 5;

				if ( c.wrap ) {
					// Between the dose window (ends b0 + 10) and the holder.
					addLabel( R + 0.06, ( b0 + 11 + holderStart - 1 ) / 2, mm );
				} else {
					addLabel( R + 0.06, b0 + 0.6 + bodyLen - mm.h / 2 - 6, mm );
				}
				return { height: holderStart + 44.3, width: R * 2, horizontal: false };
			}

			/* --- Insulated water bottle with a die-cut sticker on it --- */

			var bottleTint = bottleTintInit;
			var tintCoat = null;

			function buildBottle( c, mm ) {
				var R = c.R, H = c.H;
				var shoulderY = H - 40, neckR = 27.5, neckY = H - 14;
				// Powder-coated steel: soft satin sheen with a fine texture.
				tintCoat = track( new THREE.MeshPhysicalMaterial( { color: bottleTint || c.tint, roughness: 0.62, metalness: 0.05, clearcoat: 0.35, clearcoatRoughness: 0.55, sheen: 0.3, sheenRoughness: 0.8, sheenColor: 0xffffff, envMapIntensity: 0.9 } ) );
				tintCoat.roughnessMap = grainTexture( THREE );
				var steel = track( new THREE.MeshPhysicalMaterial( { color: 0xe3e5e8, metalness: 1, roughness: 0.22, envMapIntensity: 1.2 } ) );
				var black = track( new THREE.MeshPhysicalMaterial( { color: 0x202124, roughness: 0.48, clearcoat: 0.25, clearcoatRoughness: 0.4 } ) );

				// Body: rounded foot, straight wall, a gentle shoulder into the neck.
				var body = [ [ 0, 0.4 ], [ R - 6, 0 ], [ R - 2.2, 0.6 ] ]
					.concat( curve( [ R - 2.2, 0.6 ], [ R, 1.2 ], [ R, 5 ], 8 ) )
					.concat( [ [ R, shoulderY ] ] )
					.concat( curve( [ R, shoulderY ], [ R, shoulderY + 20 ], [ neckR + 2, neckY - 3 ], 18 ) )
					.concat( [ [ neckR + 2, neckY ] ] );
				mesh( lathe( body, 128 ), tintCoat, { receive: true } );
				// Bare steel lip the cap screws onto.
				mesh( lathe( [ [ neckR + 2, neckY ], [ neckR + 0.6, neckY + 0.5 ], [ neckR + 0.6, H - 1 ], [ neckR - 0.5, H ], [ neckR - 3, H ] ], 96 ), steel );

				// Cap: ribbed grip skirt, flat top, and a carry loop.
				var capR = neckR + 1.4, capH = 22;
				var skirt = track( new THREE.CylinderGeometry( capR, capR + 0.4, capH, 240, 6, false ) );
				var pos = skirt.attributes.position;
				for ( var i = 0; i < pos.count; i++ ) {
					var x = pos.getX( i ), z = pos.getZ( i ), r = Math.sqrt( x * x + z * z );
					if ( r > capR - 1 ) {
						var a = Math.atan2( z, x ), k = 1 + 0.012 * ( Math.sin( a * 48 ) > 0 ? 1 : 0 );
						pos.setX( i, x * k );
						pos.setZ( i, z * k );
					}
				}
				skirt.computeVertexNormals();
				var capMesh = mesh( skirt, black );
				capMesh.position.y = H + capH / 2;
				mesh( lathe( [ [ 0, H + capH + 2.2 ], [ capR - 4, H + capH + 2 ], [ capR - 0.6, H + capH + 0.6 ], [ capR, H + capH - 0.2 ] ], 96 ), black );
				var loop = mesh( track( new THREE.TorusGeometry( 12.5, 3.6, 24, 64, Math.PI ) ), black );
				loop.position.y = H + capH + 1.5;
				[ -12.5, 12.5 ].forEach( function ( xOff ) {
					var foot = mesh( track( new THREE.CylinderGeometry( 4.6, 5.4, 4, 32 ) ), black );
					foot.position.set( xOff, H + capH + 2.5, 0 );
				} );

				var h = Math.min( mm.h, shoulderY - 12 );
				var centerY = Math.max( 8 + h / 2, Math.min( shoulderY * 0.56, shoulderY - 6 - h / 2 ) );
				addLabel( R + 0.12, centerY, { w: mm.w, h: h }, true );
				return { height: H + capH + 18, width: R * 2, horizontal: false, shadow: 150 };
			}

			/* --- Candle & jar stickers --- */

			// Thick glass in any color: clear stays see-through, amber is
			// smoky, black and white jars are nearly opaque.
			function tintedGlass( hex ) {
				var col = new THREE.Color( hex );
				var hsl = {};
				col.getHSL( hsl );
				var opacity = hsl.l > 0.9 ? 0.16 : ( hsl.l < 0.12 ? 0.95 : ( hsl.l > 0.8 ? 0.9 : 0.62 ) );
				var m = track( new THREE.MeshPhysicalMaterial( {
					color: col,
					metalness: 0,
					roughness: hsl.l > 0.8 && hsl.l <= 0.9 ? 0.45 : 0.04,
					transparent: true,
					opacity: opacity,
					specularIntensity: 1,
					envMapIntensity: 1.5,
					clearcoat: 1,
					clearcoatRoughness: 0.04,
					depthWrite: opacity > 0.85,
					side: THREE.DoubleSide
				} ) );
				return m;
			}

			/** A flat round (or square) sticker lying on a top or bottom face. */
			function flatSticker( mm, y, facingDown, maxR ) {
				var r = Math.min( mm.w, mm.h ) / 2;
				if ( maxR ) {
					r = Math.min( r, maxR );
				}
				var geo = track( new THREE.CircleGeometry( r, 128 ) );
				var m = mesh( geo, labelMaterial, { noShadow: true } );
				m.rotation.x = facingDown ? Math.PI / 2 : -Math.PI / 2;
				m.position.y = y;
				m.renderOrder = 1;
				m.visible = labelReady;
				return m;
			}

			/** Ribbed sides for caps and bands: pushes every other stripe out a little. */
			function ribbed( geo, r, count, depth ) {
				var pos = geo.attributes.position;
				for ( var i = 0; i < pos.count; i++ ) {
					var x = pos.getX( i ), z = pos.getZ( i ), d = Math.sqrt( x * x + z * z );
					if ( d > r - 0.6 ) {
						var a = Math.atan2( z, x ), k = 1 + depth * ( 0.5 + 0.5 * Math.cos( a * count ) );
						pos.setX( i, x * k );
						pos.setZ( i, z * k );
					}
				}
				geo.computeVertexNormals();
				return geo;
			}

			function buildCandle( c, mm ) {
				var R = c.R, H = c.H, wall = 3.2, base = 8;
				tintCoat = tintedGlass( bottleTint || c.tint );
				tintCoat.userData.rebuild = true;
				// Tumbler: heavy base, straight wall, softly rounded rim.
				var outer = [ [ 0, 0.4 ], [ R - 4, 0 ], [ R - 1, 0.8 ], [ R - 0.1, 3 ], [ R, 6 ], [ R, H - 1.6 ], [ R - 0.5, H - 0.2 ], [ R - 1.3, H ], [ R - wall + 0.6, H - 0.2 ], [ R - wall, H - 1.4 ] ];
				var inner = [ [ R - wall, base + 2.5 ], [ R - wall - 1.6, base + 0.4 ], [ R - wall - 4, base ], [ 0, base ] ];
				var glassGeo = lathe( outer.concat( inner ), 128 );
				var jar = mesh( glassGeo, tintCoat, { noShadow: false } );
				var rim = new THREE.Mesh( glassGeo, rimMaterial );
				rim.renderOrder = 2;
				spinner.add( rim );
				jar.renderOrder = 3;

				// Poured soy wax: creamy, a little translucent at the edge, a soft dip in the middle.
				var waxTop = H - 13;
				var wr = R - wall - 0.05;
				var waxPts = [ [ 0, base + 0.05 ], [ wr - 3, base + 0.05 ], [ wr, base + 2.4 ], [ wr, waxTop + 0.9 ] ]
					.concat( curve( [ wr, waxTop + 0.9 ], [ wr * 0.75, waxTop - 0.4 ], [ 0, waxTop - 1.3 ], 12 ) );
				var wax = track( new THREE.MeshPhysicalMaterial( { color: 0xf2e7d3, roughness: 0.55, sheen: 0.6, sheenRoughness: 0.5, sheenColor: 0xfff2dc, clearcoat: 0.15, clearcoatRoughness: 0.6, envMapIntensity: 0.7 } ) );
				mesh( lathe( waxPts, 96 ), wax, { receive: true } );
				// Cotton wick, trimmed, with a burnt tip.
				var wickMat = track( new THREE.MeshStandardMaterial( { color: 0x3a332c, roughness: 0.9 } ) );
				var wick = mesh( track( new THREE.CylinderGeometry( 0.75, 0.85, 9, 12 ) ), wickMat );
				wick.position.set( 0, waxTop - 1.3 + 4.2, 0 );
				wick.rotation.z = 0.1;
				var tip = mesh( track( new THREE.SphereGeometry( 0.95, 12, 8 ) ), track( new THREE.MeshStandardMaterial( { color: 0x141210, roughness: 1 } ) ) );
				tip.position.set( -0.42, waxTop - 1.3 + 8.6, 0 );

				if ( c.bottom ) {
					flatSticker( mm, -0.12, true, R - 4.5 );
					return { height: H, width: R * 2, horizontal: false, shadow: 90, flip: true, elev: 0.82 };
				}
				var h = Math.min( mm.h, H - 16 );
				addLabel( R + 0.15, Math.max( 8 + h / 2, H * 0.46 ), { w: mm.w, h: h }, true );
				return { height: H, width: R * 2, horizontal: false, shadow: 90, elev: 0.5 };
			}

			function buildMason( c, mm ) {
				var R = c.R, H = c.H, wall = 2.6, neckR = 33.8, shoulderY = H - 24, neckY = H - 15;
				var outer = [ [ 0, 0.5 ], [ R - 5, 0 ], [ R - 1.4, 0.9 ] ]
					.concat( curve( [ R - 1.4, 0.9 ], [ R, 1.6 ], [ R, 6 ], 8 ) )
					.concat( [ [ R, shoulderY ] ] )
					.concat( curve( [ R, shoulderY ], [ R, shoulderY + 8 ], [ neckR, neckY ], 12 ) )
					.concat( [ [ neckR, H ], [ neckR - wall, H ], [ neckR - wall, neckY ] ] )
					.concat( curve( [ neckR - wall, neckY ], [ R - wall, shoulderY + 7 ], [ R - wall, shoulderY ], 12 ) )
					.concat( [ [ R - wall, 6 ], [ R - wall - 3, 4.2 ], [ 0, 4 ] ] );
				glassMesh( lathe( outer, 128 ) );
				// Raised glass threads under the band.
				[ H - 4, H - 8.5 ].forEach( function ( y ) {
					var t = mesh( track( new THREE.TorusGeometry( neckR + 0.2, 0.55, 8, 96 ) ), glass(), { noShadow: true } );
					t.rotation.x = Math.PI / 2;
					t.position.y = y;
				} );

				// Jam (deep red) or honey (golden), a little glossy at the glass.
				var honey = 'honey' === c.fill;
				var fillTop = shoulderY - ( honey ? 2 : 6 );
				var fr = R - wall - 0.05;
				var fillPts = [ [ 0, 4.05 ], [ fr - 3, 4.05 ], [ fr, 6 ], [ fr, fillTop - 0.8 ] ]
					.concat( curve( [ fr, fillTop - 0.8 ], [ fr - 1, fillTop ], [ fr - 4, fillTop ], 4 ) )
					.concat( [ [ 0, fillTop + ( honey ? 0 : 0.6 ) ] ] );
				var fillMat = track( new THREE.MeshPhysicalMaterial( honey
					? { color: 0xb86a0c, roughness: 0.08, clearcoat: 1, clearcoatRoughness: 0.03, transparent: true, opacity: 0.9, emissive: 0x7a3a00, emissiveIntensity: 0.55 }
					: { color: 0x6a0d1c, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.12, emissive: 0x2a0007, emissiveIntensity: 0.4 } ) );
				mesh( lathe( fillPts, 96 ), fillMat, { receive: true } );

				// Two-piece lid: ribbed screw band and a flat lid inside it.
				var metal = track( new THREE.MeshPhysicalMaterial( { color: honey ? 0xd6d8dc : 0xc9a159, metalness: 1, roughness: 0.3, clearcoat: 0.4, clearcoatRoughness: 0.2 } ) );
				var bandR = neckR + 2.2, bandBottom = H - 12.5, bandTop = H + 1.6;
				var band = ribbed( track( new THREE.CylinderGeometry( bandR, bandR, bandTop - bandBottom, 192, 4, true ) ), bandR, 120, 0.008 );
				var bandMesh = mesh( band, metal );
				bandMesh.position.y = ( bandTop + bandBottom ) / 2;
				mesh( lathe( [ [ bandR, bandBottom ], [ bandR - 0.8, bandBottom - 0.4 ], [ bandR - 1.6, bandBottom ] ], 96 ), metal );
				mesh( lathe( [ [ bandR, bandTop ], [ bandR - 0.6, bandTop + 0.5 ], [ 33.2, bandTop + 0.5 ], [ 32.6, bandTop - 0.2 ] ], 128 ), metal );
				var lidMetal = track( new THREE.MeshPhysicalMaterial( { color: honey ? 0xcfd2d6 : 0xc39a52, metalness: 1, roughness: 0.38 } ) );
				mesh( lathe( [ [ 0, bandTop - 0.3 ], [ 30, bandTop - 0.3 ], [ 31.6, bandTop - 0.9 ], [ 32.6, bandTop - 0.2 ] ], 128 ), lidMetal, { receive: true } );

				if ( c.top ) {
					flatSticker( mm, bandTop - 0.18, false, 32.4 );
					return { height: bandTop + 0.5, width: R * 2, horizontal: false, shadow: 100, elev: 0.78 };
				}
				var h = Math.min( mm.h, shoulderY - 10 );
				addLabel( R + 0.12, Math.max( 8 + h / 2, shoulderY * 0.5 ), { w: mm.w, h: h }, true );
				if ( c.lidExtra ) {
					var lidSticker = extraMesh( track( new THREE.CircleGeometry( 31.75, 128 ) ), 'lid' );
					lidSticker.rotation.x = -Math.PI / 2;
					lidSticker.position.y = bandTop - 0.18;
				}
				return { height: bandTop + 0.5, width: R * 2, horizontal: false, shadow: 100, elev: c.elev || 0.2 };
			}

			/* --- Food packaging: kraft stand-up pouch and bakery box --- */

			function kraftCanvas( w, h, base ) {
				var cv = document.createElement( 'canvas' );
				cv.width = w;
				cv.height = h;
				var g = cv.getContext( '2d' );
				g.fillStyle = base;
				g.fillRect( 0, 0, w, h );
				var n = Math.round( w * h / 18 );
				for ( var i = 0; i < n; i++ ) {
					g.fillStyle = Math.random() > 0.5 ? 'rgba(255,240,220,' + ( Math.random() * 0.1 ) + ')' : 'rgba(80,50,20,' + ( Math.random() * 0.12 ) + ')';
					g.fillRect( Math.random() * w, Math.random() * h, 1 + Math.random() * 3, 1 + Math.random() * 1.5 );
				}
				return { canvas: cv, g: g };
			}

			function canvasTexture( cv ) {
				var t = track( new THREE.CanvasTexture( cv ) );
				t.colorSpace = THREE.SRGBColorSpace;
				t.anisotropy = 4;
				return t;
			}

			/** Kraft paper with the pouch's heat-sealed top, zipper line and bottom gusset fold. */
			function pouchTexture() {
				var k = kraftCanvas( 1024, 1536, '#c4986a' ), g = k.g, top = 1536 * 0.1;
				g.fillStyle = 'rgba(90,60,30,.10)';
				g.fillRect( 0, 0, 1024, top );
				g.strokeStyle = 'rgba(70,45,20,.18)';
				g.lineWidth = 2;
				for ( var x = 6; x < 1024; x += 9 ) {
					g.beginPath(); g.moveTo( x, 8 ); g.lineTo( x, top - 8 ); g.stroke();
				}
				var zy = 1536 * 0.165;
				g.fillStyle = 'rgba(70,45,20,.35)';
				g.fillRect( 0, zy, 1024, 5 );
				g.fillStyle = 'rgba(255,240,220,.25)';
				g.fillRect( 0, zy + 5, 1024, 3 );
				g.fillStyle = 'rgba(70,45,20,.22)';
				g.fillRect( 0, 1536 - 70, 1024, 70 );
				return canvasTexture( k.canvas );
			}

			/** How far the pouch bulges out at (u across -1..1, v up 0..1): full at the gusset, flat at the sealed top. */
			function pouchDepth( u, v, b0 ) {
				var s = Math.min( 1, Math.max( 0, ( v - 0.5 ) / 0.38 ) );
				s = s * s * ( 3 - 2 * s );
				var depth = b0 * ( 1 - s ) + 4 * ( 1 - s ) * Math.sin( Math.PI * Math.min( 1, v / 0.9 ) );
				return depth * Math.sqrt( Math.max( 0, 1 - u * u ) );
			}

			/** A patch of the pouch's front (side 1) or back (side -1) surface, lifted `off` mm. */
			function pouchSurface( W, H, b0, u0, u1, v0, v1, side, off, nu, nv ) {
				var pos = [], uv = [], idx = [];
				for ( var j = 0; j <= nv; j++ ) {
					for ( var i = 0; i <= nu; i++ ) {
						var u = u0 + ( u1 - u0 ) * i / nu, v = v0 + ( v1 - v0 ) * j / nv;
						var x = u * W / 2 * ( 1 + 0.03 * Math.max( 0, 0.4 - v ) );
						pos.push( side > 0 ? x : -x, v * H, side * ( pouchDepth( u, v, b0 ) + off ) );
						uv.push( i / nu, j / nv );
					}
				}
				for ( var b = 0; b < nv; b++ ) {
					for ( var a = 0; a < nu; a++ ) {
						var p = b * ( nu + 1 ) + a, q = p + nu + 1;
						idx.push( p, p + 1, q + 1, p, q + 1, q );
					}
				}
				var geo = new THREE.BufferGeometry();
				geo.setAttribute( 'position', new THREE.Float32BufferAttribute( pos, 3 ) );
				geo.setAttribute( 'uv', new THREE.Float32BufferAttribute( uv, 2 ) );
				geo.setIndex( idx );
				geo.computeVertexNormals();
				return track( geo );
			}

			function buildPouch( c, mm ) {
				var W = c.W, H = c.H, b0 = 30;
				var kraft = track( new THREE.MeshPhysicalMaterial( { map: pouchTexture(), roughness: 0.85, sheen: 0.3, sheenColor: 0xfff1dd, side: THREE.DoubleSide } ) );
				mesh( pouchSurface( W, H, b0, -1, 1, 0, 1, 1, 0, 80, 120 ), kraft, { receive: true } );
				mesh( pouchSurface( W, H, b0, -1, 1, 0, 1, -1, 0, 80, 120 ), kraft, { receive: true } );
				var bottom = mesh( track( new THREE.CircleGeometry( 1, 64 ) ), kraft );
				bottom.rotation.x = Math.PI / 2;
				bottom.scale.set( W / 2, b0, 1 );
				bottom.position.y = 0.3;
				var hu = Math.min( 0.92, mm.w / W ), v0 = 0.2, v1 = Math.min( 0.82, v0 + mm.h / H );
				var front = mesh( pouchSurface( W, H, b0, -hu, hu, v0, v1, 1, 0.45, 60, 60 ), labelMaterial, { noShadow: true } );
				front.renderOrder = 1;
				front.visible = labelReady;
				extraMesh( pouchSurface( W, H, b0, -hu, hu, v0, v1, -1, 0.45, 60, 60 ), 'back' );
				return { height: H, width: W * 1.05, horizontal: false, shadow: 160, contact: { w: W * 1.5, d: 90, z: 0 } };
			}

			function buildBakeryBox( c, mm ) {
				var W = c.W, D = c.D, Hb = c.Hb;
				var k = kraftCanvas( 1024, 1024, '#c89d6c' );
				for ( var j = 0; j < 40; j++ ) {
					k.g.fillStyle = 'rgba(110,70,35,.05)';
					k.g.fillRect( 0, Math.random() * 1024, 1024, 2 + Math.random() * 10 );
				}
				var kraft = track( new THREE.MeshPhysicalMaterial( { map: canvasTexture( k.canvas ), roughness: 0.9, sheen: 0.2, sheenColor: 0xfff1dd } ) );
				var base = mesh( track( new THREE.BoxGeometry( W, Hb - 2, D ) ), kraft, { receive: true } );
				base.position.y = ( Hb - 2 ) / 2;
				var lid = mesh( track( new THREE.BoxGeometry( W + 3, 24, D + 3 ) ), kraft, { receive: true } );
				lid.position.y = Hb - 11;
				var edge = mesh( track( new THREE.BoxGeometry( W + 3.2, 0.8, D + 3.2 ) ), track( new THREE.MeshBasicMaterial( { color: 0x7a5530 } ) ), { noShadow: true } );
				edge.position.y = Hb - 23.2;
				// Cotton twine tied around the lid.
				var twine = track( new THREE.MeshStandardMaterial( { color: 0xe9dfcc, roughness: 1 } ) );
				[ [ W + 3.6, D ? 2.2 : 0 ], [ 2.2, D + 3.6 ] ].forEach( function ( a ) {
					var t = mesh( track( new THREE.BoxGeometry( a[ 0 ], 1.6, a[ 1 ] ) ), twine, { noShadow: true } );
					t.position.y = Hb + 0.5;
				} );
				[ [ 0, D / 2 + 1.6, false ], [ 0, -D / 2 - 1.6, false ], [ W / 2 + 1.6, 0, true ], [ -W / 2 - 1.6, 0, true ] ].forEach( function ( a ) {
					var t = mesh( track( new THREE.BoxGeometry( a[ 2 ] ? 1.6 : 2.2, 24, a[ 2 ] ? 2.2 : 1.6 ) ), twine, { noShadow: true } );
					t.position.set( a[ 0 ], Hb - 11, a[ 1 ] );
				} );
				if ( c.sealOnly ) {
					// The seal is the main label here, on the lid's front edge.
					var only = mesh( track( new THREE.PlaneGeometry( mm.w, mm.h ) ), labelMaterial, { noShadow: true } );
					only.position.set( W * 0.28, Hb - 11, D / 2 + 1.7 );
					only.renderOrder = 1;
					only.visible = labelReady;
					return { height: Hb, width: Math.hypot( W, D ) * 0.7, horizontal: false, shadow: 200, elev: 0.5 };
				}
				var top = mesh( track( new THREE.PlaneGeometry( mm.w, mm.h ) ), labelMaterial, { noShadow: true } );
				top.rotation.x = -Math.PI / 2;
				top.position.set( 0, Hb + 1.7, D * 0.12 );
				top.renderOrder = 1;
				top.visible = labelReady;
				var seal = extraMesh( track( new THREE.PlaneGeometry( 44.45, 44.45 ) ), 'seal' );
				seal.position.set( W * 0.28, Hb - 11, D / 2 + 1.7 );
				return { height: Hb, width: Math.hypot( W, D ) * 0.7, horizontal: false, shadow: 200, elev: 0.75 };
			}

			function buildCosmetic( c, mm ) {
				var R = c.R, H = c.H, neckR = R - 2.2;
				var jarMat = track( new THREE.MeshPhysicalMaterial( { color: 0xf6f4f0, roughness: 0.32, clearcoat: 0.5, clearcoatRoughness: 0.2, sheen: 0.3, sheenColor: 0xffffff } ) );
				var body = [ [ 0, 0.4 ], [ R - 3, 0 ], [ R - 0.8, 0.6 ] ]
					.concat( curve( [ R - 0.8, 0.6 ], [ R, 1.2 ], [ R, 3.5 ], 6 ) )
					.concat( [ [ R, H - 3 ], [ R - 0.5, H - 1.5 ], [ neckR, H - 1.2 ], [ neckR, H ] ] );
				mesh( lathe( body, 128 ), jarMat, { receive: true } );
				var capH = 16, capR = R + 0.6, capBottom = H - 0.6;
				var capMat = track( new THREE.MeshPhysicalMaterial( { color: 0x17171a, roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.08 } ) );
				var cap = ribbed( track( new THREE.CylinderGeometry( capR, capR, capH - 2, 192, 4, true ) ), capR, 90, 0.01 );
				var capMesh = mesh( cap, capMat );
				capMesh.position.y = capBottom + ( capH - 2 ) / 2;
				var topY = capBottom + capH;
				mesh( lathe( [ [ capR, capBottom + capH - 2 ], [ capR - 0.4, topY - 0.4 ], [ capR - 1.4, topY ], [ 0, topY ] ], 128 ), capMat, { receive: true } );
				mesh( lathe( [ [ 0, capBottom ], [ capR, capBottom ] ], 64 ), capMat );
				if ( c.top ) {
					flatSticker( mm, topY + 0.1, false, capR - 1.6 );
				}
				return { height: topY, width: R * 2.2, horizontal: false, shadow: 80, elev: c.top ? 0.8 : 0.2 };
			}

			function woodTexture() {
				var cv = document.createElement( 'canvas' );
				cv.width = 512;
				cv.height = 64;
				var x = cv.getContext( '2d' );
				x.fillStyle = '#d7b48a';
				x.fillRect( 0, 0, 512, 64 );
				for ( var i = 0; i < 160; i++ ) {
					var px = Math.random() * 512;
					x.fillStyle = 'rgba(' + ( 120 + Math.random() * 40 | 0 ) + ',' + ( 80 + Math.random() * 30 | 0 ) + ',40,' + ( 0.08 + Math.random() * 0.18 ) + ')';
					x.fillRect( px, 0, 1 + Math.random() * 3, 64 );
				}
				var t = track( new THREE.CanvasTexture( cv ) );
				t.colorSpace = THREE.SRGBColorSpace;
				t.wrapS = THREE.RepeatWrapping;
				t.repeat.set( 2, 1 );
				return t;
			}

			function buildCanister( c, mm ) {
				var R = c.R, H = c.H, wall = 3;
				var outer = [ [ 0, 0.5 ], [ R - 5, 0 ], [ R - 1.2, 1 ] ]
					.concat( curve( [ R - 1.2, 1 ], [ R, 1.8 ], [ R, 6 ], 8 ) )
					.concat( [ [ R, H - 1 ], [ R - 0.6, H ], [ R - wall + 0.4, H ], [ R - wall, H - 1 ], [ R - wall, 9 ], [ R - wall - 3, 7 ], [ 0, 7 ] ] );
				glassMesh( lathe( outer, 128 ) );
				// Flour, heaped a little and uneven on top.
				var fillTop = H * 0.62;
				var fr = R - wall - 0.05;
				var flour = track( new THREE.CylinderGeometry( fr, fr, fillTop - 7, 96, 1 ) );
				var cap = track( new THREE.CircleGeometry( fr, 96, 0, Math.PI * 2 ) );
				var cpos = cap.attributes.position;
				for ( var i = 0; i < cpos.count; i++ ) {
					var x = cpos.getX( i ), y = cpos.getY( i ), r = Math.sqrt( x * x + y * y ) / fr;
					cpos.setZ( i, 3.2 * ( 1 - r * r ) + 0.6 * Math.sin( x * 0.21 ) * Math.cos( y * 0.17 ) + ( Math.random() - 0.5 ) * 0.25 );
				}
				cap.computeVertexNormals();
				var flourMat = track( new THREE.MeshStandardMaterial( { color: 0xf6f2ea, roughness: 1 } ) );
				var flourMesh = mesh( flour, flourMat, { receive: true } );
				flourMesh.position.y = 7 + ( fillTop - 7 ) / 2;
				var capMesh = mesh( cap, flourMat, { receive: true } );
				capMesh.rotation.x = -Math.PI / 2;
				capMesh.position.y = fillTop;
				// Bamboo lid with a silicone seal.
				var wood = track( new THREE.MeshPhysicalMaterial( { map: woodTexture(), roughness: 0.55, clearcoat: 0.25, clearcoatRoughness: 0.5 } ) );
				var lidH = 20, lidY = H - 6;
				var lid = mesh( track( new THREE.CylinderGeometry( R + 0.8, R + 0.8, lidH, 128 ) ), wood );
				lid.position.y = lidY + lidH / 2;
				mesh( lathe( [ [ R + 0.8, lidY + lidH ], [ R, lidY + lidH + 0.8 ], [ 0, lidY + lidH + 0.8 ] ], 128 ), wood );
				var seal = mesh( track( new THREE.TorusGeometry( R - wall + 0.4, 1.1, 8, 96 ) ), track( new THREE.MeshStandardMaterial( { color: 0xe9e6df, roughness: 0.7 } ) ) );
				seal.rotation.x = Math.PI / 2;
				seal.position.y = H - 7;
				var h = Math.min( mm.h, H - 30 );
				addLabel( R + 0.15, H * 0.5, { w: mm.w, h: h }, true );
				return { height: lidY + lidH + 1, width: R * 2, horizontal: false, shadow: 120, elev: 0.18 };
			}

			/* --- Single vial carton, sticker on the front face --- */

			function buildBox( c, mm ) {
				var W = c.W, D = c.D, H = c.H;
				var board = track( new THREE.MeshPhysicalMaterial( { color: c.tint, roughness: 0.82, metalness: 0, sheen: 0.25, sheenRoughness: 0.9, sheenColor: 0x9aa0aa } ) );
				board.roughnessMap = grainTexture( THREE );
				var carton = mesh( track( new THREE.BoxGeometry( W, H, D ) ), board, { receive: true } );
				carton.position.y = H / 2;
				// Tuck flap seams near the top and bottom of the front.
				var seam = track( new THREE.MeshBasicMaterial( { color: 0x050506 } ) );
				[ H - 2.2, 2.2 ].forEach( function ( y ) {
					var line = mesh( track( new THREE.PlaneGeometry( W - 0.4, 0.25 ) ), seam, { noShadow: true } );
					line.position.set( 0, y, D / 2 + 0.03 );
				} );
				var w = Math.min( mm.w, W - 1 ), h = Math.min( mm.h, H - 4 );
				var sticker = mesh( track( new THREE.PlaneGeometry( w, h ) ), labelMaterial, { noShadow: true } );
				sticker.position.set( 0, H / 2, D / 2 + 0.08 );
				sticker.renderOrder = 1;
				sticker.visible = labelReady;
				return { height: H + 4, width: W * 2.1, horizontal: false, shadow: 70 };
			}

			/* --- Open laptop, lid toward you, sticker on the lid --- */

			function roundedSlab( w, h, depth, r, bevel ) {
				var sh = new THREE.Shape();
				sh.moveTo( -w / 2 + r, 0 );
				sh.lineTo( w / 2 - r, 0 );
				sh.quadraticCurveTo( w / 2, 0, w / 2, r );
				sh.lineTo( w / 2, h - r );
				sh.quadraticCurveTo( w / 2, h, w / 2 - r, h );
				sh.lineTo( -w / 2 + r, h );
				sh.quadraticCurveTo( -w / 2, h, -w / 2, h - r );
				sh.lineTo( -w / 2, r );
				sh.quadraticCurveTo( -w / 2, 0, -w / 2 + r, 0 );
				var g = new THREE.ExtrudeGeometry( sh, { depth: depth - 2 * bevel, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 4, curveSegments: 16 } );
				g.translate( 0, 0, bevel );
				return track( g );
			}

			function keyboardTexture() {
				var c = document.createElement( 'canvas' );
				c.width = 1216;
				c.height = 860;
				var x = c.getContext( '2d' );
				x.fillStyle = '#9a9da3';
				x.fillRect( 0, 0, c.width, c.height );
				// Speaker grilles, keys, trackpad.
				x.fillStyle = 'rgba(0,0,0,.25)';
				for ( var gy = 40; gy < 380; gy += 9 ) {
					for ( var gx = 0; gx < 6; gx++ ) {
						x.beginPath(); x.arc( 40 + gx * 9, gy, 2, 0, Math.PI * 2 ); x.fill();
						x.beginPath(); x.arc( c.width - 40 - gx * 9, gy, 2, 0, Math.PI * 2 ); x.fill();
					}
				}
				var kx0 = 120, ky0 = 30, kw = 976, rows = [ 14, 14, 13, 12, 12 ], rowH = 66;
				x.fillStyle = '#17181b';
				x.fillRect( kx0 - 8, ky0 - 8, kw + 16, rowH * 6 + 10 );
				x.fillStyle = '#2a2c30';
				x.fillRect( kx0, ky0, kw, 34 );
				rows.forEach( function ( n, r ) {
					var y = ky0 + 44 + r * rowH, kWidth = ( kw - ( n - 1 ) * 8 ) / n;
					for ( var k = 0; k < n; k++ ) {
						if ( 4 === r && k > 2 && k < 8 ) {
							if ( 3 === k ) { x.fillStyle = '#2a2c30'; x.fillRect( kx0 + k * ( kWidth + 8 ), y, kWidth * 5 + 32, rowH - 10 ); }
							continue;
						}
						x.fillStyle = '#2a2c30';
						x.fillRect( kx0 + k * ( kWidth + 8 ), y, kWidth, rowH - 10 );
					}
				} );
				x.fillStyle = '#8d9096';
				x.strokeStyle = 'rgba(0,0,0,.18)';
				x.lineWidth = 3;
				x.beginPath();
				if ( x.roundRect ) { x.roundRect( 358, 470, 500, 330, 18 ); } else { x.rect( 358, 470, 500, 330 ); }
				x.fill(); x.stroke();
				var t = new THREE.CanvasTexture( c );
				t.colorSpace = THREE.SRGBColorSpace;
				t.anisotropy = 4;
				return track( t );
			}

			function screenTexture() {
				var c = document.createElement( 'canvas' );
				c.width = 600;
				c.height = 400;
				var x = c.getContext( '2d' );
				x.fillStyle = '#0b0c0f';
				x.fillRect( 0, 0, 600, 400 );
				var g = x.createLinearGradient( 0, 18, 600, 382 );
				g.addColorStop( 0, '#1c3f6e' ); g.addColorStop( 0.5, '#4b2a6b' ); g.addColorStop( 1, '#d0577c' );
				x.fillStyle = g;
				x.fillRect( 18, 18, 564, 364 );
				var t = new THREE.CanvasTexture( c );
				t.colorSpace = THREE.SRGBColorSpace;
				return track( t );
			}

			function buildLaptop( c, mm ) {
				var W = c.W, D = c.D, baseT = 11, lidT = 4.6, lidH = c.lidH, open = 0.3;
				// Anodized aluminium: a satin metal that keeps its own color (a
				// full mirror metal reflects the dark studio and reads as black).
				tintCoat = track( new THREE.MeshPhysicalMaterial( { color: bottleTint || c.tint, metalness: 0.12, roughness: 0.5, clearcoat: 0.2, clearcoatRoughness: 0.3, sheen: 0.2, sheenColor: 0xffffff, envMapIntensity: 1.3 } ) );
				tintCoat.roughnessMap = grainTexture( THREE );

				// Base: lies flat, hinge edge at z = 0, front edge away from you.
				var base = new THREE.Mesh( roundedSlab( W, D, baseT, 9, 1.6 ), tintCoat );
				base.rotation.x = -Math.PI / 2;
				base.castShadow = true;
				base.receiveShadow = true;
				spinner.add( base );
				var deck = new THREE.Mesh( track( new THREE.PlaneGeometry( W - 8, D - 8 ) ), track( new THREE.MeshPhysicalMaterial( { map: keyboardTexture(), roughness: 0.5, metalness: 0.4 } ) ) );
				deck.rotation.x = -Math.PI / 2;
				deck.position.set( 0, baseT + 0.05, -D / 2 );
				deck.receiveShadow = true;
				spinner.add( deck );
				var feet = track( new THREE.MeshStandardMaterial( { color: 0x1b1c1f, roughness: 0.9 } ) );
				[ [ -W / 2 + 22, -18 ], [ W / 2 - 22, -18 ], [ -W / 2 + 22, -D + 18 ], [ W / 2 - 22, -D + 18 ] ].forEach( function ( p ) {
					var f = new THREE.Mesh( track( new THREE.CylinderGeometry( 5, 5, 1.2, 24 ) ), feet );
					f.position.set( p[ 0 ], 0.6, p[ 1 ] );
					spinner.add( f );
				} );
				base.position.y = 1.2;
				deck.position.y += 1.2;

				// Hinge.
				var hinge = new THREE.Mesh( track( new THREE.CylinderGeometry( 3.6, 3.6, W - 70, 32 ) ), track( new THREE.MeshPhysicalMaterial( { color: 0x2b2d31, metalness: 0.6, roughness: 0.4 } ) ) );
				hinge.rotation.z = Math.PI / 2;
				hinge.position.set( 0, baseT + 1.2, 1.5 );
				spinner.add( hinge );

				// Lid on a pivot at the hinge, leaning back toward you.
				var pivot = new THREE.Group();
				pivot.position.set( 0, baseT + 1.2, 2.5 );
				pivot.rotation.x = open;
				spinner.add( pivot );
				var lid = new THREE.Mesh( roundedSlab( W, lidH, lidT, 9, 1.4 ), tintCoat );
				lid.position.z = -lidT;
				lid.castShadow = true;
				pivot.add( lid );
				// Screen and bezel on the inside.
				var screen = new THREE.Mesh( track( new THREE.PlaneGeometry( W - 10, lidH - 10 ) ), track( new THREE.MeshPhysicalMaterial( { map: screenTexture(), roughness: 0.08, clearcoat: 1, metalness: 0 } ) ) );
				screen.rotation.y = Math.PI;
				screen.position.set( 0, lidH / 2, -lidT - 0.05 );
				pivot.add( screen );

				// The sticker, upper right of the lid's back, the way most people place one.
				var w = Math.min( mm.w, W - 20 ), h = Math.min( mm.h, lidH - 20 );
				var sticker = new THREE.Mesh( track( new THREE.PlaneGeometry( w, h ) ), labelMaterial );
				var cx = Math.max( -W / 2 + 10 + w / 2, Math.min( W / 2 - 10 - w / 2, W * 0.14 ) );
				var cy = Math.max( 10 + h / 2, Math.min( lidH - 10 - h / 2, lidH * 0.64 ) );
				sticker.position.set( cx, cy, 0.25 );
				sticker.renderOrder = 1;
				sticker.visible = labelReady;
				pivot.add( sticker );

				// Turn around the middle of the laptop, not the hinge.
				var shiftZ = D / 2 - 20;
				spinner.children.forEach( function ( ch ) { ch.position.z += shiftZ; } );
				var lidTop = baseT + 1.2 + lidH * Math.cos( open );
				return { height: lidTop, width: W * 1.25, horizontal: false, contact: { w: W * 1.15, d: D * 1.2, z: -D / 2 + 10 + shiftZ }, shadow: 240 };
			}

			function applyContainer( spec ) {
				var c = CONTAINERS[ spec.key ] || CONTAINERS.vial10;
				var mm = spec.labelMm && spec.labelMm.w && spec.labelMm.h ? spec.labelMm : c.label;
				clearObject();
				spinner.rotation.set( 0, 0, 0 );
				holder.rotation.set( 0, 0, 0 );
				holder.position.set( 0, 0, 0 );
				decalMode = !! c.decal;
				tintCoat = null;
				var info = 'pouch' === c.kind ? buildPouch( c, mm ) : 'bakerybox' === c.kind ? buildBakeryBox( c, mm ) : 'candle' === c.kind ? buildCandle( c, mm ) : 'mason' === c.kind ? buildMason( c, mm ) : 'cosmetic' === c.kind ? buildCosmetic( c, mm ) : 'canister' === c.kind ? buildCanister( c, mm ) : 'box' === c.kind ? buildBox( c, mm ) : 'laptop' === c.kind ? buildLaptop( c, mm ) : 'bottle' === c.kind ? buildBottle( c, mm ) : ( 'pen' === c.kind ? buildPen( c, mm ) : ( 'nasal' === c.kind ? buildNasal( c, mm ) : buildVial( c, mm ) ) );
				applyFinish( lastFinish );
				front.intensity = 'laptop' === c.kind ? 1.5 : ( 'box' === c.kind ? 1.1 : ( 'bakerybox' === c.kind || 'pouch' === c.kind ? 0.5 : 0 ) );
				current = { key: spec.key, info: info, mm: spec.labelMm };
				var sr = info.shadow || 60;
				key.shadow.camera.left = -sr; key.shadow.camera.right = sr; key.shadow.camera.top = sr; key.shadow.camera.bottom = -sr;
				key.shadow.camera.far = Math.max( 500, sr * 4 );
				key.shadow.camera.updateProjectionMatrix();

				var span, extent;
				if ( info.horizontal ) {
					// Lay it down, label toward the camera, slight angle.
					holder.rotation.z = Math.PI / 2;
					holder.rotation.y = -0.22;
					holder.position.set( info.height / 2 * Math.cos( 0.22 ), info.width / 2, info.height / 2 * Math.sin( 0.22 ) );
					span = info.height * 1.02;
					extent = { w: info.height, h: info.width };
					contact.scale.set( info.height * 1.2, info.width * 2.6, 1 );
					contact.position.set( 0, 0.02, 0 );
				} else if ( info.elev ) {
					// Seen from a little or well above (lid and bottom stickers face up).
					if ( info.flip ) {
						holder.rotation.x = Math.PI;
						holder.position.y = info.height;
					}
					span = info.height;
					extent = { w: info.width, h: info.height * Math.cos( info.elev ) + info.width * Math.sin( info.elev ), elev: info.elev, target: info.height / 2 };
					contact.scale.set( info.width * 2.4, info.width * 2.4, 1 );
					contact.position.set( 0, 0.02, 0 );
				} else {
					span = info.height;
					extent = { w: info.width, h: info.height };
					contact.scale.set( info.width * 2.4, info.width * 2.4, 1 );
					contact.position.set( 0, 0.02, 0 );
					if ( info.contact ) {
						contact.scale.set( info.contact.w, info.contact.d, 1 );
						contact.position.set( 0, 0.02, info.contact.z );
					}
				}
				frame( extent, info.horizontal );
				// Start turned so the start of the label (the compound name) faces the camera.
				spin.angle = null != c.start ? c.start : -0.35;
				spin.velocity = 0;
				dirty = true;
			}

			var view = { w: 1, h: 1 };

			function frame( extent, horizontal ) {
				var aspect = view.w / view.h;
				var vFov = camera.fov * Math.PI / 180;
				var needH = extent.h * 1.28;
				var needW = extent.w * 1.28;
				var dist = Math.max( needH / 2 / Math.tan( vFov / 2 ), needW / 2 / Math.tan( vFov / 2 ) / aspect );
				var targetY = horizontal ? extent.h * 0.55 : extent.h * 0.48;
				if ( extent.elev ) {
					targetY = extent.target;
					camera.position.set( 0, targetY + dist * Math.sin( extent.elev ), dist * Math.cos( extent.elev ) );
					camera.lookAt( 0, targetY, 0 );
					camera.aspect = aspect;
					camera.updateProjectionMatrix();
					return;
				}
				camera.position.set( 0, targetY + dist * 0.16, dist );
				camera.lookAt( 0, targetY, 0 );
				camera.aspect = aspect;
				camera.updateProjectionMatrix();
			}

			function resize() {
				var rect = el.getBoundingClientRect();
				var w = Math.max( 1, Math.round( rect.width ) ), h = Math.max( 1, Math.round( rect.height ) );
				if ( w === view.w && h === view.h ) {
					return;
				}
				view.w = w;
				view.h = h;
				renderer.setSize( w, h, false );
				if ( current ) {
					var info = current.info;
					frame( info.horizontal ? { w: info.height, h: info.width } : ( info.elev ? { w: info.width, h: info.height * Math.cos( info.elev ) + info.width * Math.sin( info.elev ), elev: info.elev, target: info.height / 2 } : { w: info.width, h: info.height } ), info.horizontal );
				}
				dirty = true;
			}

			/* --- Label texture --- */

			function applyLabel( source ) {
				// A texture's GPU storage is sized on first upload: a label of a
				// different size needs it freed first or the old artwork stays.
				var prev = labelTexture.image;
				if ( prev && prev.width && ( prev.width !== source.width || prev.height !== source.height ) ) {
					labelTexture.dispose();
				}
				labelTexture.image = source;
				labelTexture.needsUpdate = true;
				labelReady = true;
				spinner.traverse( function ( child ) {
					if ( child.material === labelMaterial || child.material === labelBackMaterial ) {
						child.visible = true;
					}
				} );
				dirty = true;
			}

			var decalMode = false;
			var lastFinish = 'glossy';

			function applyFinish( finish ) {
				lastFinish = finish;
				var m = labelMaterial;
				m.metalness = 0;
				m.roughness = 0.4;
				m.clearcoat = 1;
				m.clearcoatRoughness = 0.08;
				m.iridescence = 0;
				m.transparent = false;
				m.opacity = 1;
				if ( 'matte' === finish ) {
					m.roughness = 0.9;
					m.clearcoat = 0;
				} else if ( 'metallic' === finish ) {
					m.metalness = 0.65;
					m.roughness = 0.3;
				} else if ( 'holographic' === finish || 'prism' === finish ) {
					m.metalness = 0.55;
					m.roughness = 0.22;
					m.iridescence = 1;
					m.iridescenceIOR = 1.6;
					m.iridescenceThicknessRange = 'prism' === finish ? [ 200, 600 ] : [ 300, 900 ];
				} else if ( 'clear' === finish ) {
					m.transparent = true;
					m.opacity = 0.93;
				}
				// A die-cut sticker: only its own shape shows, edges crisp.
				m.alphaTest = decalMode ? ( 'clear' === finish ? 0.01 : 0.5 ) : 0;
				// A sticker on a bottle sits in the open, not behind glass: a
				// little self-light keeps its printed colors true.
				m.emissive.set( decalMode ? 0xffffff : 0x000000 );
				m.emissiveMap = decalMode ? labelTexture : null;
				m.emissiveIntensity = decalMode ? 0.32 : 1;
				m.needsUpdate = true;
				dirty = true;
			}

			/* --- Turning --- */

			var spin = { angle: 0, velocity: 0, dragging: false, lastX: 0, lastT: 0, idle: 0 };
			var dirty = true;
			var reduced = window.matchMedia && window.matchMedia( '(prefers-reduced-motion: reduce)' ).matches;

			function onDown( e ) {
				spin.dragging = true;
				spin.lastX = e.clientX;
				spin.lastT = performance.now();
				spin.velocity = 0;
				el.classList.add( 'is-dragging' );
				el.classList.add( 'has-turned' );
				try { canvas.setPointerCapture( e.pointerId ); } catch ( err ) {}
			}
			function onMove( e ) {
				if ( ! spin.dragging ) {
					return;
				}
				var now = performance.now();
				var dx = e.clientX - spin.lastX;
				var delta = dx / Math.max( 200, view.w ) * Math.PI * 1.6;
				spin.angle += delta;
				spin.velocity = delta / Math.max( 8, now - spin.lastT ) * 16;
				spin.lastX = e.clientX;
				spin.lastT = now;
				dirty = true;
				kick();
			}
			function onUp() {
				spin.dragging = false;
				spin.idle = performance.now();
				el.classList.remove( 'is-dragging' );
				kick();
			}
			canvas.addEventListener( 'pointerdown', onDown );
			canvas.addEventListener( 'pointermove', onMove );
			canvas.addEventListener( 'pointerup', onUp );
			canvas.addEventListener( 'pointercancel', onUp );

			var raf = 0;
			var visible = true;

			function kick() {
				if ( ! raf && ! destroyed ) {
					raf = requestAnimationFrame( tick );
				}
			}

			function tick() {
				raf = 0;
				if ( destroyed ) {
					return;
				}
				if ( pendingContainer ) {
					applyContainer( pendingContainer );
					pendingContainer = null;
				}
				if ( pendingFinish ) {
					applyFinish( pendingFinish );
					pendingFinish = null;
				}
				if ( pendingLabel ) {
					applyLabel( pendingLabel );
					pendingLabel = null;
				}
				Object.keys( pendingExtras ).forEach( function ( name ) {
					applyExtra( name, pendingExtras[ name ] );
				} );
				pendingExtras = {};
				resize();

				var moving = false;
				if ( ! spin.dragging && Math.abs( spin.velocity ) > 0.0004 ) {
					spin.angle += spin.velocity;
					spin.velocity *= 0.94;
					moving = true;
				}
				var axisAngle = spin.angle;
				if ( current ) {
					spinner.rotation.y = axisAngle;
				}
				if ( dirty || moving ) {
					renderer.render( scene, camera );
					dirty = false;
				}
				if ( ( moving || spin.dragging ) && visible ) {
					raf = requestAnimationFrame( tick );
				}
			}

			var ro = window.ResizeObserver ? new ResizeObserver( function () { dirty = true; kick(); } ) : null;
			if ( ro ) {
				ro.observe( el );
			}
			var io = window.IntersectionObserver ? new IntersectionObserver( function ( entries ) {
				visible = !! ( entries[ 0 ] && entries[ 0 ].isIntersecting );
				if ( visible ) {
					dirty = true;
					kick();
				}
			} ) : null;
			if ( io ) {
				io.observe( el );
			}

			api.setLabel = function ( source ) { pendingLabel = source; kick(); };
			api.setExtra = function ( name, source ) { pendingExtras[ name ] = source || false; kick(); };
			api.setTint = function ( hex ) {
				bottleTint = hex;
				if ( tintCoat && tintCoat.userData.rebuild && current ) {
					pendingContainer = { key: current.key, labelMm: current.mm };
					kick();
					return;
				}
				if ( tintCoat ) {
					tintCoat.color.set( hex );
					dirty = true;
					kick();
				}
			};
			api.setFinish = function ( f ) { pendingFinish = f; kick(); };
			api.setContainer = function ( key, mm ) {
				if ( current && current.key === key && ! mm ) {
					return;
				}
				pendingContainer = { key: key, labelMm: mm };
				kick();
			};
			api.destroy = function () {
				destroyed = true;
				if ( raf ) {
					cancelAnimationFrame( raf );
				}
				if ( ro ) { ro.disconnect(); }
				if ( io ) { io.disconnect(); }
				clearObject();
				labelTexture.dispose();
				labelMaterial.dispose();
				labelBackMaterial.dispose();
				rimMaterial.dispose();
				envTarget.dispose();
				pmrem.dispose();
				renderer.dispose();
				if ( canvas.parentNode ) {
					canvas.parentNode.removeChild( canvas );
				}
			};
			api.render = function () { dirty = true; tick(); };
			api.renderer = renderer;

			el.classList.add( 'is-ready' );
			kick();
		}
	}

	/* ---------- Backdrop + environment ---------- */

	function backgroundTexture( THREE ) {
		var c = document.createElement( 'canvas' );
		c.width = 16;
		c.height = 512;
		var x = c.getContext( '2d' );
		var g = x.createLinearGradient( 0, 0, 0, 512 );
		g.addColorStop( 0, '#eeebe5' );
		g.addColorStop( 0.6, '#dcd8d0' );
		g.addColorStop( 1, '#c9c4ba' );
		x.fillStyle = g;
		x.fillRect( 0, 0, 16, 512 );
		var t = new THREE.CanvasTexture( c );
		t.colorSpace = THREE.SRGBColorSpace;
		return t;
	}

	/** Fine speckle for the powder coat's roughness. */
	function grainTexture( THREE ) {
		var c = document.createElement( 'canvas' );
		c.width = c.height = 256;
		var x = c.getContext( '2d' ), img = x.createImageData( 256, 256 );
		for ( var i = 0; i < img.data.length; i += 4 ) {
			var v = 150 + Math.random() * 70;
			img.data[ i ] = img.data[ i + 1 ] = img.data[ i + 2 ] = v;
			img.data[ i + 3 ] = 255;
		}
		x.putImageData( img, 0, 0 );
		var t = new THREE.CanvasTexture( c );
		t.wrapS = t.wrapT = THREE.RepeatWrapping;
		t.repeat.set( 6, 12 );
		return t;
	}

	function radialTexture( THREE ) {
		var c = document.createElement( 'canvas' );
		c.width = c.height = 128;
		var x = c.getContext( '2d' );
		var g = x.createRadialGradient( 64, 64, 0, 64, 64, 64 );
		g.addColorStop( 0, 'rgba(0,0,0,0.32)' );
		g.addColorStop( 0.35, 'rgba(0,0,0,0.12)' );
		g.addColorStop( 1, 'rgba(0,0,0,0)' );
		x.fillStyle = g;
		x.fillRect( 0, 0, 128, 128 );
		return new THREE.CanvasTexture( c );
	}

	/** A photo-studio room: warm grey walls with large soft boxes, used only to light/reflect. */
	function studio( THREE ) {
		var scene = new THREE.Scene();
		var room = new THREE.Mesh( new THREE.BoxGeometry( 20, 12, 20 ), new THREE.MeshBasicMaterial( { color: 0x2c2a28, side: THREE.BackSide } ) );
		room.position.y = 4;
		scene.add( room );
		function box( w, h, x, y, z, ry, intensity ) {
			var m = new THREE.Mesh( new THREE.PlaneGeometry( w, h ), new THREE.MeshBasicMaterial( { color: new THREE.Color( intensity, intensity, intensity ), side: THREE.DoubleSide } ) );
			m.position.set( x, y, z );
			m.lookAt( 0, 2, 0 );
			if ( ry ) {
				m.rotateZ( ry );
			}
			scene.add( m );
		}
		box( 3, 9, -8.5, 4, 2, 0, 5 ); // tall strip left
		box( 3, 9, 8.5, 4, -1, 0, 3.2 ); // tall strip right
		box( 10, 6, 0, 9.5, 0, 0, 3 ); // overhead
		box( 6, 4, 0, 3, 9.5, 0, 1.4 ); // soft front fill (behind camera)
		box( 18, 1.2, 0, -1.6, -9.5, 0, 0.6 ); // floor bounce at the back
		return scene;
	}

	window.YPVial3D = {
		mount: mount,
		containerFor: containerFor,
		svgToCanvas: svgToCanvas,
		supported: webglOk,
		CONTAINERS: CONTAINERS
	};
} )();
