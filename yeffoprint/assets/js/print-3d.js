/**
 * Live 3D preview on 3D print product pages (direct request: "3d renderings
 * of my peptide boxes that change colors when users customize their item in
 * the order form, like the labeler").
 *
 * Each size can point at one of Jeff's own case models (admin: Catalog >
 * 3D Prints > Sizes > 3D model; files in assets/models/cases/, converted
 * from his Bambu Studio projects). The page stays complete without this:
 * it only adds a 3D view beside the photos and follows the form — the
 * picked size swaps the model, each color choice recolors its part (by
 * name: Lid, Insert, Base/Bottom/Box, Latch/Hinges), filament finish sets the look
 * (matte, silk, sparkle, rainbow), and lid text / lid image show on the
 * lid in their picked color. Hinges are part of the lid and base models,
 * so each knuckle takes the color of the part it's attached to (Jeff).
 * The TPU seal is always grey. The build plate finish (Standard textured,
 * Carbon fiber, Prism facets) shows on the faces printed against the plate: the
 * bottom of the base and the outside of the lid ("Bottom" flips the case).
 *
 * three.js (assets/vendor/three) loads only when a model is shown.
 */

( function () {
	'use strict';

	var root = document.getElementById( 'yp-print' );
	var cfg = window.yeffoprintPrint3d;
	var stageEl = root && root.querySelector( '[data-yp-3d]' );
	if ( ! root || ! cfg || ! stageEl ) {
		return;
	}

	var mediaEl = root.querySelector( '.yp-print__media' );
	var form = root.querySelector( '[data-yp-print-form]' );
	var canvasWrap = stageEl.querySelector( '[data-yp-3d-canvas]' );
	var badgeEl = stageEl.querySelector( '[data-yp-3d-badge]' );
	var viewButtons = Array.prototype.slice.call( root.querySelectorAll( '[data-yp-3d-view]' ) );
	var sizeInputs = Array.prototype.slice.call( root.querySelectorAll( 'input[name="size"]' ) );
	var slotEls = Array.prototype.slice.call( root.querySelectorAll( '[data-yp-slot]' ) );

	var SEAL_GREY = '#8d9094';
	// The customer's own speaker inside a cover: fabric, buttons and its light.
	var SPEAKER = { Speaker: '#2b2d30', Button: '#6d7176', Glow: '#19b8ff' };
	var ROLE_WORDS = [
		[ 'Lid', /lid|top|cover/i ],
		[ 'Insert', /insert|tray|foam/i ],
		// The 10 mL listing calls its latches "Hinges"; the real hinge knuckles
		// are part of the lid and base models.
		[ 'Latch', /latch|clasp|clip|hinge/i ],
		[ 'Base', /base|bottom|box|body/i ]
	];

	function webglOk() {
		try {
			var c = document.createElement( 'canvas' );
			return !! ( window.WebGLRenderingContext && ( c.getContext( 'webgl2' ) || c.getContext( 'webgl' ) ) );
		} catch ( e ) {
			return false;
		}
	}

	if ( ! webglOk() ) {
		return; // Photos only; the 3D buttons stay hidden.
	}

	/* ---------- What the form says ---------- */

	function slotRole( slotEl ) {
		// A speaker cover's colors say which one they are (class-print-covers.php).
		var cover = /^cover(\d)$/.exec( slotEl.getAttribute( 'data-yp-part' ) || '' );
		if ( cover ) {
			return 'Cover' + cover[ 1 ];
		}
		var label = slotEl.querySelector( '.yp-print-slot__label strong' );
		var name = label ? label.textContent : '';
		for ( var i = 0; i < ROLE_WORDS.length; i++ ) {
			if ( ROLE_WORDS[ i ][ 1 ].test( name ) ) {
				return ROLE_WORDS[ i ][ 0 ];
			}
		}
		return '';
	}

	function filamentOf( input ) {
		return input ? { name: input.getAttribute( 'data-name' ) || '', hex: input.getAttribute( 'data-hex' ) || '#cccccc', finish: input.getAttribute( 'data-finish' ) || 'solid' } : null;
	}

	// Role => picked filament. A role nobody picked yet shows the first
	// color offered for it, so the case is never blank.
	function pickedColors() {
		var out = {};
		var spare = null;
		slotEls.forEach( function ( slotEl ) {
			var role = slotRole( slotEl );
			var pick = filamentOf( slotEl.querySelector( 'input[type="radio"]:checked' ) || slotEl.querySelector( 'input[type="radio"]:not([disabled])' ) );
			if ( ! role ) {
				// A slot with another name ("Product", "Color") colors the
				// body when no slot is called Base/Box/Body.
				spare = spare || pick;
				return;
			}
			if ( ! out[ role ] ) {
				out[ role ] = pick;
			}
		} );
		if ( ! out.Base && spare ) {
			out.Base = spare;
		}
		return out;
	}

	function pickedModel() {
		var checked = sizeInputs.filter( function ( i ) { return i.checked; } )[ 0 ];
		if ( checked ) {
			return checked.getAttribute( 'data-model' ) || '';
		}
		// Nothing picked yet: preview the first size that has a model.
		var first = sizeInputs.filter( function ( i ) { return i.getAttribute( 'data-model' ); } )[ 0 ];
		return first ? first.getAttribute( 'data-model' ) : ( stageEl.getAttribute( 'data-yp-3d-model' ) || '' );
	}

	function pickedPlate() {
		var input = form.querySelector( 'input[name="plate"]:checked, input[type="hidden"][name="plate"]' );
		return input ? input.value : '';
	}

	function addonOn( kind ) {
		var box = root.querySelector( '[data-yp-addon="' + kind + '"] [data-yp-addon-toggle]' );
		return !! ( box && box.checked );
	}

	function addonColor( name ) {
		return filamentOf( root.querySelector( 'input[name="' + name + '"]:checked' ) );
	}

	/* ---------- Scene ---------- */

	var THREE = null;
	var renderer, scene, camera, rootGroup, lidPivot = null, lidMesh = null, lidBox = null;
	var mats = {};
	var modelCache = {};
	var dims = null;
	var state = { open: true, model: '', running: false, view: 'open' };
	var flip = 0, flipTarget = 0;
	var az = -0.45, el = 0.66, dist = 400, lidAngle = 1.38, lidTarget = 1.38, idle = 0;
	var target = null;
	var layerBump, sparkle, sparkleRough, peiBump, carbonBump, carbonRough, carbonMap, prismNormal, prismMap;
	var lidImage = null; // tinted later; the uploaded picture as an <img>

	function canvasTex( w, h, draw, repeat ) {
		var c = document.createElement( 'canvas' );
		c.width = w; c.height = h;
		draw( c.getContext( '2d' ), w, h );
		var t = new THREE.CanvasTexture( c );
		t.wrapS = t.wrapT = THREE.RepeatWrapping;
		if ( repeat ) {
			t.repeat.set( repeat[ 0 ], repeat[ 1 ] );
		}
		t.anisotropy = 8;
		return t;
	}

	function makeTextures() {
		// 0.2 mm layer lines (UVs are in mm).
		layerBump = canvasTex( 4, 32, function ( g, w, h ) {
			for ( var y = 0; y < h; y++ ) {
				var v = Math.round( 128 + 90 * Math.sin( ( y / 4 ) * Math.PI * 2 ) );
				g.fillStyle = 'rgb(' + v + ',' + v + ',' + v + ')';
				g.fillRect( 0, y, w, 1 );
			}
		}, [ 1, 1 / 1.6 ] );
		var dots = function ( light ) {
			return function ( g, w, h ) {
				g.fillStyle = light ? '#fff' : '#c8c8c8';
				g.fillRect( 0, 0, w, h );
				for ( var i = 0; i < 900; i++ ) {
					g.fillStyle = light ? ( Math.random() > 0.6 ? '#fff' : 'rgba(170,170,190,0.6)' ) : '#101010';
					g.fillRect( Math.random() * w, Math.random() * h, 2.6, 2.6 );
				}
			};
		};
		sparkle = canvasTex( 256, 256, dots( true ), [ 1 / 110, 1 / 110 ] );
		sparkle.colorSpace = THREE.SRGBColorSpace;
		sparkleRough = canvasTex( 256, 256, dots( false ), [ 1 / 110, 1 / 110 ] );

		// Textured PEI: fine sandy grain, ~0.5 mm (texture covers 40 mm).
		peiBump = canvasTex( 256, 256, function ( g, w, h ) {
			g.fillStyle = '#808080';
			g.fillRect( 0, 0, w, h );
			for ( var i = 0; i < 9000; i++ ) {
				var v = Math.round( 40 + Math.random() * 180 );
				g.fillStyle = 'rgba(' + v + ',' + v + ',' + v + ',0.7)';
				g.beginPath();
				g.arc( Math.random() * w, Math.random() * h, 1 + Math.random() * 1.6, 0, Math.PI * 2 );
				g.fill();
			}
		}, [ 1 / 40, 1 / 40 ] );

		// Carbon fiber: 2x2 twill, 2 mm tows (texture covers 16 mm, 8x8 cells).
		var twill = function ( kind ) {
			return function ( g, w, h ) {
				var n = 8, cell = w / n;
				for ( var cy = 0; cy < n; cy++ ) {
					for ( var cx = 0; cx < n; cx++ ) {
						var across = ( cx + cy ) % 4 < 2;
						for ( var k = 0; k < cell; k++ ) {
							// Each tow is rounded across its width, with fine fibers along it.
							var t = k / cell;
							var round = Math.sin( t * Math.PI );
							var v;
							if ( 'bump' === kind ) {
								v = Math.round( 60 + 170 * round );
							} else if ( 'rough' === kind ) {
								v = across ? 55 : 190;
							} else {
								v = Math.round( ( across ? 225 : 175 ) * ( 0.82 + 0.18 * round ) );
							}
							g.fillStyle = 'rgb(' + v + ',' + v + ',' + v + ')';
							if ( across ) {
								g.fillRect( cx * cell, cy * cell + k, cell, 1 );
							} else {
								g.fillRect( cx * cell + k, cy * cell, 1, cell );
							}
						}
						if ( 'bump' === kind ) {
							g.fillStyle = 'rgba(0,0,0,0.25)';
							for ( var f = 2; f < cell; f += 4 ) {
								if ( across ) {
									g.fillRect( cx * cell, cy * cell + f, cell, 1 );
								} else {
									g.fillRect( cx * cell + f, cy * cell, 1, cell );
								}
							}
						}
					}
				}
			};
		};
		carbonBump = canvasTex( 256, 256, twill( 'bump' ), [ 1 / 12, 1 / 12 ] );
		carbonRough = canvasTex( 256, 256, twill( 'rough' ), [ 1 / 12, 1 / 12 ] );
		carbonMap = canvasTex( 256, 256, twill( 'map' ), [ 1 / 12, 1 / 12 ] );
		carbonMap.colorSpace = THREE.SRGBColorSpace;

		// Prism: a faceted, low-poly pattern (like cut crystal). A tiling
		// mesh of random triangles, ~10 mm each, each tilted its own way so
		// the gloss catches the light facet by facet (texture covers 60 mm).
		var facets = ( function () {
			var n = 6, pts = [];
			for ( var j = 0; j <= n; j++ ) {
				pts[ j ] = [];
				for ( var i = 0; i <= n; i++ ) {
					// Edge points repeat the opposite edge so the texture tiles.
					var src = pts[ j % n ] && pts[ j % n ][ i % n ] && ( i === n || j === n ) ? pts[ j % n ][ i % n ] : null;
					var jx = src ? src.jx : ( Math.random() - 0.5 ) * 0.7, jy = src ? src.jy : ( Math.random() - 0.5 ) * 0.7;
					pts[ j ][ i ] = { jx: jx, jy: jy, x: ( i + 0.5 + jx ) / n, y: ( j + 0.5 + jy ) / n };
				}
			}
			var tris = [];
			for ( var b = -1; b < n; b++ ) {
				for ( var a = -1; a < n; a++ ) {
					var P = function ( i, k ) {
						var q = pts[ ( k + n ) % n ][ ( i + n ) % n ];
						return [ q.x + Math.floor( i / n ) + ( i < 0 ? 0 : 0 ), q.y + Math.floor( k / n ) ];
					};
					var p00 = P( a, b ), p10 = P( a + 1, b ), p01 = P( a, b + 1 ), p11 = P( a + 1, b + 1 );
					var flipT = Math.random() > 0.5;
					var t1 = flipT ? [ p00, p10, p11 ] : [ p00, p10, p01 ];
					var t2 = flipT ? [ p00, p11, p01 ] : [ p10, p11, p01 ];
					[ t1, t2 ].forEach( function ( t ) {
						var ang = Math.random() * Math.PI * 2, tilt = 0.25 + Math.random() * 0.45;
						tris.push( { p: t, n: [ Math.cos( ang ) * tilt, Math.sin( ang ) * tilt ], shade: Math.random() } );
					} );
				}
			}
			return tris;
		}() );
		var drawFacets = function ( kind ) {
			return function ( g, w, h ) {
				g.fillStyle = 'normal' === kind ? 'rgb(128,128,255)' : '#fff';
				g.fillRect( 0, 0, w, h );
				[ -1, 0, 1 ].forEach( function ( ox ) {
					[ -1, 0, 1 ].forEach( function ( oy ) {
						facets.forEach( function ( f ) {
							g.beginPath();
							f.p.forEach( function ( pt, k ) {
								var x = ( pt[ 0 ] + ox ) * w, y = ( pt[ 1 ] + oy ) * h;
								if ( k ) {
									g.lineTo( x, y );
								} else {
									g.moveTo( x, y );
								}
							} );
							g.closePath();
							if ( 'normal' === kind ) {
								var nz = Math.sqrt( Math.max( 0, 1 - f.n[ 0 ] * f.n[ 0 ] - f.n[ 1 ] * f.n[ 1 ] ) );
								g.fillStyle = 'rgb(' + Math.round( ( f.n[ 0 ] * 0.5 + 0.5 ) * 255 ) + ',' + Math.round( ( f.n[ 1 ] * 0.5 + 0.5 ) * 255 ) + ',' + Math.round( ( nz * 0.5 + 0.5 ) * 255 ) + ')';
							} else {
								var v = Math.round( 200 + f.shade * 55 );
								g.fillStyle = 'rgb(' + v + ',' + v + ',' + v + ')';
							}
							g.fill();
							g.strokeStyle = g.fillStyle;
							g.lineWidth = 1;
							g.stroke();
						} );
					} );
				} );
			};
		};
		prismNormal = canvasTex( 512, 512, drawFacets( 'normal' ), [ 1 / 60, 1 / 60 ] );
		prismMap = canvasTex( 512, 512, drawFacets( 'map' ), [ 1 / 60, 1 / 60 ] );
		prismMap.colorSpace = THREE.SRGBColorSpace;
	}

	// The face printed against the build plate takes the plate's surface
	// instead of layer lines; the filament color and finish stay.
	function plateMaterial( f, plate ) {
		f = f || { name: '', hex: '#cccccc', finish: 'solid' };
		var m = filamentMaterial( f );
		m.clearcoat = 0;
		m.sheen = 0;
		if ( 'carbon' === plate ) {
			m.bumpMap = carbonBump; m.bumpScale = 0.6;
			m.roughnessMap = carbonRough; m.roughness = 1; m.metalness = 'silk' === f.finish ? 0.45 : 0.15;
			if ( ! m.map ) {
				m.map = carbonMap;
			}
		} else if ( 'prism' === plate ) {
			// Glossy facets: the pattern shows through how each one reflects.
			m.bumpMap = null;
			m.normalMap = prismNormal; m.normalScale = new THREE.Vector2( 1, 1 );
			m.roughness = 0.18; m.roughnessMap = null; m.metalness = 'silk' === f.finish ? 0.5 : 0.25;
			m.clearcoat = 0.6; m.clearcoatRoughness = 0.15;
			if ( ! m.map ) {
				m.map = prismMap;
			}
		} else {
			// Standard (textured PEI): fine sandy matte whose grains catch the light.
			m.bumpMap = peiBump; m.bumpScale = 1.1;
			m.roughness = 'specialty' === f.finish ? 1 : 0.72; m.metalness = 'silk' === f.finish ? 0.2 : 0;
		}
		m.needsUpdate = true;
		return m;
	}

	// Puts the triangles printed against the plate first, as group 1 (the
	// rest is group 0): the biggest flat downward face of a part as it lies
	// in the file, which is the base's bottom and the lid's outside.
	function splitPlateFaces( g ) {
		var pos = g.attributes.position, idx = g.index.array, tri = idx.length / 3;
		var a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
		var down = [], buckets = {};
		for ( var t = 0; t < tri; t++ ) {
			a.fromBufferAttribute( pos, idx[ t * 3 ] );
			b.fromBufferAttribute( pos, idx[ t * 3 + 1 ] );
			c.fromBufferAttribute( pos, idx[ t * 3 + 2 ] );
			n.crossVectors( b.clone().sub( a ), c.clone().sub( a ) );
			var area = n.length() / 2;
			if ( area > 0 && n.y / ( area * 2 ) < -0.98 ) {
				var y = ( a.y + b.y + c.y ) / 3;
				var key = Math.round( y / 0.2 );
				buckets[ key ] = ( buckets[ key ] || 0 ) + area;
				down.push( [ t, y ] );
			}
		}
		var best = null;
		Object.keys( buckets ).forEach( function ( k ) {
			if ( null === best || buckets[ k ] > buckets[ best ] ) {
				best = k;
			}
		} );
		if ( null === best ) {
			return;
		}
		var plateY = best * 0.2, isPlate = new Uint8Array( tri ), count = 0;
		down.forEach( function ( d ) {
			if ( Math.abs( d[ 1 ] - plateY ) < 0.3 ) {
				isPlate[ d[ 0 ] ] = 1;
				count++;
			}
		} );
		var out = new idx.constructor( idx.length ), o = 0;
		[ 1, 0 ].forEach( function ( want ) {
			for ( var t2 = 0; t2 < tri; t2++ ) {
				if ( isPlate[ t2 ] === want ) {
					out[ o++ ] = idx[ t2 * 3 ]; out[ o++ ] = idx[ t2 * 3 + 1 ]; out[ o++ ] = idx[ t2 * 3 + 2 ];
				}
			}
		} );
		g.setIndex( new THREE.BufferAttribute( out, 1 ) );
		g.clearGroups();
		g.addGroup( 0, count * 3, 1 );
		g.addGroup( count * 3, ( tri - count ) * 3, 0 );
	}

	function isRainbow( f ) {
		return /rainbow|multi/i.test( f.name ) && 'specialty' === f.finish;
	}

	function filamentMaterial( f ) {
		f = f || { name: '', hex: '#cccccc', finish: 'solid' };
		var m = new THREE.MeshPhysicalMaterial( { color: new THREE.Color( f.hex ), bumpMap: layerBump, bumpScale: 0.35 } );
		if ( 'matte' === f.finish ) {
			m.roughness = 0.88;
		} else if ( 'silk' === f.finish ) {
			m.roughness = 0.2; m.metalness = 0.65; m.sheen = 1;
			m.sheenColor = new THREE.Color( f.hex ).lerp( new THREE.Color( 0xffffff ), 0.5 );
			m.bumpScale = 0.2;
		} else if ( isRainbow( f ) ) {
			m.color.set( 0xffffff ); m.vertexColors = true; m.roughness = 0.4; m.metalness = 0.25;
		} else if ( 'specialty' === f.finish ) {
			m.map = sparkle; m.roughnessMap = sparkleRough; m.roughness = 1; m.metalness = 0.35;
		} else {
			m.roughness = 0.5; m.clearcoat = 0.25; m.clearcoatRoughness = 0.5;
		}
		return m;
	}

	function addRainbow( geo ) {
		var p = geo.attributes.position;
		var col = new Float32Array( p.count * 3 );
		var c = new THREE.Color();
		for ( var i = 0; i < p.count; i++ ) {
			c.setHSL( ( ( p.getX( i ) + p.getY( i ) * 0.6 ) / 260 + 2 ) % 1, 0.75, 0.55 );
			c.toArray( col, i * 3 );
		}
		geo.setAttribute( 'color', new THREE.BufferAttribute( col, 3 ) );
	}

	function build3d() {
		var backdrop = cfg.backdrop && cfg.backdrop.photo ? cfg.backdrop : null;
		renderer = new THREE.WebGLRenderer( { antialias: true, alpha: !! backdrop } );
		renderer.setPixelRatio( Math.min( window.devicePixelRatio || 1, 2 ) );
		renderer.toneMapping = THREE.ACESFilmicToneMapping;
		renderer.outputColorSpace = THREE.SRGBColorSpace;
		renderer.shadowMap.enabled = true;
		renderer.shadowMap.type = THREE.PCFSoftShadowMap;
		renderer.domElement.className = 'yp-print-3d__canvas';
		canvasWrap.appendChild( renderer.domElement );

		scene = new THREE.Scene();
		if ( backdrop ) {
			// The case sits on a desk (Jeff's photo: navy wall, oak desk).
			// The photo sits behind a see-through canvas and stays put while
			// the case turns; the floor only draws the case's shadow on it.
			canvasWrap.style.backgroundImage = 'url("' + String( backdrop.photo ).replace( /"/g, '%22' ) + '")';
			canvasWrap.style.backgroundSize = 'cover';
			canvasWrap.style.backgroundPosition = 'center';
		} else {
			scene.background = new THREE.Color( 0xf4f4f6 );
		}

		// Soft studio boxes baked into an environment map: silk gets real highlights.
		var s = new THREE.Scene();
		s.add( new THREE.Mesh( new THREE.BoxGeometry( 100, 100, 100 ), new THREE.MeshBasicMaterial( { color: 0x8a8a90, side: THREE.BackSide } ) ) );
		[ [ 60, 20, 0, 48, 0, 0xffffff ], [ 30, 40, -48, 10, 10, 0xe8eeff ], [ 30, 40, 48, 10, -10, 0xffffff ], [ 40, 20, 0, 10, 48, 0xd0d0d6 ] ].forEach( function ( p ) {
			var m = new THREE.Mesh( new THREE.PlaneGeometry( p[ 0 ], p[ 1 ] ), new THREE.MeshBasicMaterial( { color: p[ 5 ], side: THREE.DoubleSide } ) );
			m.position.set( p[ 2 ], p[ 3 ], p[ 4 ] );
			m.lookAt( 0, 0, 0 );
			s.add( m );
		} );
		var pm = new THREE.PMREMGenerator( renderer );
		scene.environment = pm.fromScene( s, 0.04 ).texture;

		var key = new THREE.DirectionalLight( 0xffffff, 1.5 );
		key.position.set( -120, 260, 160 );
		key.castShadow = true;
		key.shadow.mapSize.set( 2048, 2048 );
		key.shadow.camera.left = -320; key.shadow.camera.right = 320; key.shadow.camera.top = 320; key.shadow.camera.bottom = -320;
		key.shadow.camera.far = 900;
		key.shadow.radius = 5;
		key.shadow.bias = -0.0004;
		scene.add( key );
		var fill = new THREE.DirectionalLight( 0xdfe8ff, 0.45 );
		fill.position.set( 200, 80, 60 );
		scene.add( fill );
		scene.add( new THREE.HemisphereLight( 0xffffff, 0xd8d8dc, 0.35 ) );

		var floor = new THREE.Mesh( new THREE.PlaneGeometry( 3000, 3000 ), new THREE.ShadowMaterial( { opacity: backdrop ? 0.3 : 0.16 } ) );
		floor.rotation.x = -Math.PI / 2;
		floor.receiveShadow = true;
		scene.add( floor );
		if ( backdrop ) {
			el = 0.3; // Low enough to see the wall behind the desk.
		}

		camera = new THREE.PerspectiveCamera( 28, 1, 5, 5000 );
		target = new THREE.Vector3();
		rootGroup = new THREE.Group();
		scene.add( rootGroup );
		makeTextures();
		bindDrag();
		new ResizeObserver( resize ).observe( canvasWrap );
		resize();
	}

	/* ---------- Case models (.ypb, see assets/models/cases/README.md) ---------- */

	function loadModel( key ) {
		if ( ! modelCache[ key ] ) {
			var url = cfg.models[ key ];
			modelCache[ key ] = fetch( url ).then( function ( r ) {
				if ( ! r.ok ) {
					throw new Error( 'model ' + r.status );
				}
				return r.arrayBuffer();
			} ).then( function ( buf ) {
				var view = new DataView( buf );
				if ( 'YPB1' !== String.fromCharCode( view.getUint8( 0 ), view.getUint8( 1 ), view.getUint8( 2 ), view.getUint8( 3 ) ) ) {
					throw new Error( 'not a case model' );
				}
				var hlen = view.getUint32( 4, true );
				var head = JSON.parse( new TextDecoder().decode( new Uint8Array( buf, 8, hlen ) ) );
				var base = 8 + hlen;
				head.parts.forEach( function ( p ) {
					var q = new Int16Array( buf, base + p.pos, p.verts * 3 );
					var pos = new Float32Array( q.length );
					for ( var i = 0; i < q.length; i++ ) {
						pos[ i ] = q[ i ] * head.scale;
					}
					var nrm = new Int8Array( buf, base + p.nrm, p.verts * 3 );
					var idx = p.u32 ? new Uint32Array( buf, base + p.idx, p.count ) : new Uint16Array( buf, base + p.idx, p.count );
					var g = new THREE.BufferGeometry();
					g.setAttribute( 'position', new THREE.BufferAttribute( pos, 3 ) );
					g.setAttribute( 'normal', new THREE.BufferAttribute( nrm, 3, true ) );
					g.setIndex( new THREE.BufferAttribute( idx, 1 ) );
					// Box-projected UVs in mm so the layer lines run around the sides.
					var uv = new Float32Array( p.verts * 2 );
					for ( var v = 0; v < p.verts; v++ ) {
						var ax = Math.abs( nrm[ v * 3 ] ), ay = Math.abs( nrm[ v * 3 + 1 ] ), az2 = Math.abs( nrm[ v * 3 + 2 ] );
						var x = pos[ v * 3 ], y = pos[ v * 3 + 1 ], z = pos[ v * 3 + 2 ];
						if ( ay >= ax && ay >= az2 ) {
							uv[ v * 2 ] = x; uv[ v * 2 + 1 ] = z;
						} else if ( ax >= az2 ) {
							uv[ v * 2 ] = z; uv[ v * 2 + 1 ] = y;
						} else {
							uv[ v * 2 ] = x; uv[ v * 2 + 1 ] = y;
						}
					}
					g.setAttribute( 'uv', new THREE.BufferAttribute( uv, 2 ) );
					addRainbow( g );
					if ( 'Base' === p.role || 'Lid' === p.role ) {
						splitPlateFaces( g );
					}
					g.computeBoundingBox();
					p.geometry = g;
				} );
				return head;
			} );
			modelCache[ key ].catch( function () {
				delete modelCache[ key ];
			} );
		}
		return modelCache[ key ];
	}

	var buildToken = 0;
	function showModel( key ) {
		var token = ++buildToken;
		state.model = key;
		stageEl.classList.add( 'is-loading' );
		return loadModel( key ).then( function ( head ) {
			if ( token !== buildToken ) {
				return;
			}
			stageEl.classList.remove( 'is-loading' );
			rootGroup.clear();
			lidPivot = new THREE.Group();
			lidPivot.position.set( head.hinge[ 0 ], head.hinge[ 1 ], head.hinge[ 2 ] );
			rootGroup.add( lidPivot );
			// The lid's parts hang off lidBody, which sits in the file's
			// place at angle 0; the pivot itself moves to the real hinge axis.
			var lidBody = new THREE.Group();
			lidPivot.add( lidBody );
			lidBox = new THREE.Box3();
			var all = new THREE.Box3();
			head.parts.forEach( function ( p ) {
				var m = new THREE.Mesh( p.geometry, materialFor( p.role, p.geometry ) );
				m.castShadow = true;
				m.receiveShadow = true;
				m.userData.role = p.role;
				var onLid = 'Lid' === p.role || 'Latch' === p.role;
				( onLid ? lidBody : rootGroup ).add( m );
				if ( 'Lid' === p.role ) {
					lidBox.union( p.geometry.boundingBox );
				} else if ( ! onLid ) {
					all.union( p.geometry.boundingBox );
				}
			} );
			// One-piece prints (pen stations, stands) have no lid: no lid
			// overlay, no open/closed, framed around the whole piece.
			state.noLid = lidBox.isEmpty();
			lidButtons();
			if ( state.noLid ) {
				lidMesh = null;
				dims = { W: all.max.x - all.min.x, D: all.max.z - all.min.z, H: all.max.y, T: 0 };
				state.open = true;
				frame();
				return;
			}
			// Lid text / image: on the lid's outside face, which lies face
			// down in the file and turns up when the lid closes.
			var lw = lidBox.max.x - lidBox.min.x, ld = lidBox.max.z - lidBox.min.z;
			var tw = Math.min( lw * 0.8, ld * 1.6, 170 ), th = Math.min( tw / 2, ld * 0.8 );
			lidMesh = new THREE.Mesh( new THREE.PlaneGeometry( tw, th ), new THREE.MeshStandardMaterial( { transparent: true, roughness: 0.6 } ) );
			lidMesh.rotation.x = Math.PI / 2;
			lidMesh.position.set( ( lidBox.min.x + lidBox.max.x ) / 2, lidBox.min.y - 0.35, ( lidBox.min.z + lidBox.max.z ) / 2 );
			lidMesh.userData.aspect = tw / th;
			lidBody.add( lidMesh );
			refreshLid();
			// The models' hinge sits at the top of the knuckles, so a lid
			// swung around it stopped a few mm above the base (Jeff). The
			// real axis is the knuckles' center (the pin holes), one knuckle
			// radius lower; without knuckles, drop it until the rims meet:
			// (h - d) - (lidRim + d) = baseRim.
			var rims = rimHeights( head );
			var d = knuckleRadius( head );
			if ( ! d ) {
				d = rims ? Math.max( 0, Math.min( 15, ( head.hinge[ 1 ] - rims.lid - rims.base ) / 2 ) ) : 0;
			}
			lidPivot.position.y = head.hinge[ 1 ] - d;
			lidBody.position.y = d;
			dims = { W: all.max.x - all.min.x, D: all.max.z - all.min.z, H: rims ? rims.base : head.hinge[ 1 ], T: ( rims ? rims.lid : lidBox.max.y ) - lidBox.min.y };
			frame();
			lidAngle = lidTarget;
		} ).catch( function () {
			stageEl.classList.remove( 'is-loading' );
			setView( 'photo' );
			viewButtons.forEach( function ( b ) { b.hidden = true; } );
		} );
	}

	// A Base or Lid mesh with plate faces gets [ part, plate ] materials.
	// Height of the base's rim and of the lid's rim (in the lid's own
	// coordinates, around the file's hinge), measured away from the hinge
	// so the knuckles don't count. Null when a part is missing.
	function rimHeights( head ) {
		var base = -Infinity, lid = -Infinity;
		head.parts.forEach( function ( p ) {
			if ( 'Base' !== p.role && 'Lid' !== p.role ) {
				return;
			}
			var pos = p.geometry.attributes.position;
			for ( var i = 0; i < pos.count; i++ ) {
				var y = pos.getY( i ), z = pos.getZ( i );
				if ( 'Base' === p.role && z > head.hinge[ 2 ] + 10 && y > base ) {
					base = y;
				} else if ( 'Lid' === p.role && z < -10 && y > lid ) {
					lid = y;
				}
			}
		} );
		return isFinite( base ) && isFinite( lid ) ? { base: base, lid: lid } : null;
	}

	// The base's hinge knuckles are cylinders whose top is the file's hinge
	// height and whose back is one radius behind the hinge line: that
	// reach is the radius. 0 when the base has no knuckles there.
	function knuckleRadius( head ) {
		var reach = 0;
		head.parts.forEach( function ( p ) {
			if ( 'Base' !== p.role ) {
				return;
			}
			var pos = p.geometry.attributes.position;
			for ( var i = 0; i < pos.count; i++ ) {
				var dy = head.hinge[ 1 ] - pos.getY( i ), dz = head.hinge[ 2 ] - pos.getZ( i );
				if ( dy >= 0 && dy < 9 && dz > reach && dz < 7 ) {
					reach = dz;
				}
			}
		} );
		return reach > 1 && reach < 7 ? reach : 0;
	}

	function materialFor( role, geometry ) {
		if ( geometry && geometry.groups.length ) {
			return [ partMaterial( role ), platePartMaterial( role ) ];
		}
		return partMaterial( role );
	}

	function roleFilament( role ) {
		var picks = pickedColors();
		// A case with no Latch choice prints its latches in the lid color.
		return picks[ role ] || ( 'Latch' === role ? picks.Lid : null ) || picks.Base;
	}

	function platePartMaterial( role ) {
		var k = role + '|plate';
		if ( ! mats[ k ] ) {
			mats[ k ] = plateMaterial( roleFilament( role ), pickedPlate() || 'standard' );
		}
		return mats[ k ];
	}

	function partMaterial( role ) {
		if ( 'Seal' === role ) {
			if ( ! mats.Seal ) {
				mats.Seal = filamentMaterial( { name: 'TPU', hex: SEAL_GREY, finish: 'matte' } );
			}
			return mats.Seal;
		}
		if ( SPEAKER[ role ] ) {
			if ( ! mats[ role ] ) {
				mats[ role ] = new THREE.MeshStandardMaterial( { color: new THREE.Color( SPEAKER[ role ] ), roughness: 'Speaker' === role ? 0.95 : 0.5 } );
				if ( 'Glow' === role ) {
					mats[ role ].emissive = new THREE.Color( SPEAKER.Glow );
				}
			}
			return mats[ role ];
		}
		if ( ! mats[ role ] ) {
			mats[ role ] = filamentMaterial( roleFilament( role ) );
		}
		return mats[ role ];
	}

	function recolor() {
		[ 'Lid', 'Insert', 'Base', 'Latch', 'Cover1', 'Cover2', 'Cover3', 'Lid|plate', 'Base|plate' ].forEach( function ( role ) {
			if ( mats[ role ] ) {
				mats[ role ].dispose();
				delete mats[ role ];
			}
		} );
		rootGroup.traverse( function ( o ) {
			if ( o.isMesh && o.userData.role && 'Seal' !== o.userData.role && ! SPEAKER[ o.userData.role ] ) {
				o.material = materialFor( o.userData.role, o.geometry );
			}
		} );
	}

	/* ---------- Lid text + image ---------- */

	// A single-color print: dark parts of a flat picture (or the shape of a
	// transparent PNG/SVG) become the picked filament color.
	function tinted( img, hex, w, h ) {
		var c = document.createElement( 'canvas' );
		c.width = w; c.height = h;
		var g = c.getContext( '2d' );
		var s = Math.min( w / img.naturalWidth, h / img.naturalHeight );
		var dw = img.naturalWidth * s, dh = img.naturalHeight * s;
		g.drawImage( img, ( w - dw ) / 2, ( h - dh ) / 2, dw, dh );
		var data = g.getImageData( 0, 0, w, h );
		var px = data.data, clear = 0, i;
		for ( i = 3; i < px.length; i += 4 ) {
			if ( px[ i ] < 200 ) {
				clear++;
			}
		}
		var useAlpha = clear > px.length / 4 * 0.05;
		// hex null = "match my logo's colors": keep each pixel's color and
		// only drop the background (transparent, or white on a flat image).
		var col = hex ? new THREE.Color( hex ) : null;
		var r = col ? Math.round( col.r * 255 ) : 0, gg = col ? Math.round( col.g * 255 ) : 0, b = col ? Math.round( col.b * 255 ) : 0;
		for ( i = 0; i < px.length; i += 4 ) {
			var lum = ( px[ i ] * 0.299 + px[ i + 1 ] * 0.587 + px[ i + 2 ] * 0.114 ) / 255;
			var on;
			if ( col ) {
				on = useAlpha ? px[ i + 3 ] > 110 : lum < 0.55 && px[ i + 3 ] > 110;
				px[ i ] = r; px[ i + 1 ] = gg; px[ i + 2 ] = b;
			} else {
				on = useAlpha ? px[ i + 3 ] > 110 : px[ i + 3 ] > 110 && ! ( px[ i ] > 235 && px[ i + 1 ] > 235 && px[ i + 2 ] > 235 );
			}
			px[ i + 3 ] = on ? 255 : 0;
		}
		g.putImageData( data, 0, 0 );
		return c;
	}

	function refreshLid() {
		if ( ! lidMesh ) {
			return;
		}
		var W = 1024, H = Math.round( 1024 / lidMesh.userData.aspect );
		var c = document.createElement( 'canvas' );
		c.width = W; c.height = H;
		var g = c.getContext( '2d' );
		var textInput = root.querySelector( '[data-yp-text]' );
		var text = addonOn( 'text' ) && textInput ? textInput.value.trim() : '';
		var textColor = addonColor( 'text_color' );
		var imageColor = addonColor( 'image_color' );
		var showImage = addonOn( 'image' ) && lidImage;
		var textH = text ? ( showImage ? H * 0.32 : H * 0.6 ) : 0;
		if ( showImage ) {
			var ih = H - textH - ( text ? H * 0.06 : 0 );
			var modeInput = root.querySelector( 'input[name="image_mode"]:checked' );
			var matching = modeInput && 'match' === modeInput.value;
			var scaleIn = root.querySelector( '[data-yp-image-scale]' ), rotIn = root.querySelector( '[data-yp-image-rotate]' );
			var sc = scaleIn ? ( parseInt( scaleIn.value, 10 ) || 100 ) / 100 : 1;
			var rot = rotIn ? ( parseInt( rotIn.value, 10 ) || 0 ) * Math.PI / 180 : 0;
			var iw = Math.round( W * 0.9 ), ihh = Math.max( 1, Math.round( ih * 0.95 ) );
			var art = tinted( lidImage, matching ? null : ( imageColor || textColor || { hex: '#1d1d1f' } ).hex, iw, ihh );
			// The customer's size and rotation, around the image's center.
			g.save();
			g.translate( W / 2, ihh / 2 );
			g.rotate( rot );
			g.scale( sc, sc );
			g.drawImage( art, -iw / 2, -ihh / 2 );
			g.restore();
		}
		if ( text ) {
			var size = textH * 0.8;
			var font = function () { return '800 ' + size + 'px -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif'; };
			g.font = font();
			while ( g.measureText( text ).width > W * 0.94 && size > 20 ) {
				size -= 4;
				g.font = font();
			}
			g.textAlign = 'center';
			g.textBaseline = 'middle';
			var y = showImage ? H - textH / 2 : H / 2;
			g.fillStyle = 'rgba(0,0,0,0.3)';
			g.fillText( text, W / 2 + 2, y + 3 );
			g.fillStyle = ( textColor || { hex: '#1d1d1f' } ).hex;
			g.fillText( text, W / 2, y );
		}
		var t = new THREE.CanvasTexture( c );
		t.colorSpace = THREE.SRGBColorSpace;
		t.anisotropy = 8;
		if ( lidMesh.material.map ) {
			lidMesh.material.map.dispose();
		}
		lidMesh.material.map = t;
		lidMesh.material.needsUpdate = true;
	}

	/* ---------- Camera, drag, open / close ---------- */

	function frame() {
		if ( ! dims ) {
			return;
		}
		if ( state.noLid ) {
			dist = Math.max( dims.W, dims.D * 1.1, dims.H * 1.2, 60 ) * 2.6 * ( cfg.backdrop && cfg.backdrop.photo ? 1.45 : 1 );
			target.set( 0, dims.H * 0.5, 0 );
			return;
		}
		var span = state.open ? Math.max( dims.W * 1.05, dims.H + dims.D, 90 ) : Math.max( dims.W, dims.D * 1.1, 90 );
		dist = span * ( state.open ? 3.0 : 2.6 ) * ( cfg.backdrop && cfg.backdrop.photo ? 1.45 : 1 );
		target.set( 0, state.open ? dims.H + dims.D * 0.25 : dims.H * 0.85, state.open ? -dims.D * 0.15 : 0 );
	}

	// 'open', 'closed' or 'bottom' (closed and turned upside down).
	function setOpen( open, bottom ) {
		state.open = open;
		state.view = open ? 'open' : ( bottom ? 'bottom' : 'closed' );
		lidTarget = open ? 1.38 : Math.PI;
		flipTarget = bottom ? Math.PI : 0;
		if ( bottom && el < 0.5 ) {
			el = 0.75;
		}
		frame();
	}

	// Turns the case over around its middle so the bottom faces up,
	// resting on its lid.
	function placeFlip() {
		var h = dims ? ( dims.H + dims.T ) / 2 : 0;
		rootGroup.rotation.x = flip;
		rootGroup.position.set( 0, h * ( 1 - Math.cos( flip ) ), -h * Math.sin( flip ) );
	}

	function resize() {
		var w = canvasWrap.clientWidth, h = canvasWrap.clientHeight;
		if ( w && h ) {
			renderer.setSize( w, h, false );
			camera.aspect = w / h;
			// On a desk photo the case sits low, on the desktop, not in
			// front of the wall.
			if ( cfg.backdrop && cfg.backdrop.photo ) {
				camera.setViewOffset( w, h, 0, -h * 0.16, w, h );
			}
			camera.updateProjectionMatrix();
		}
	}

	var drag = null;
	function bindDrag() {
		var c = renderer.domElement;
		c.addEventListener( 'pointerdown', function ( e ) {
			drag = { x: e.clientX, y: e.clientY, az: az, el: el };
			c.setPointerCapture( e.pointerId );
		} );
		c.addEventListener( 'pointermove', function ( e ) {
			if ( ! drag ) {
				return;
			}
			az = drag.az - ( e.clientX - drag.x ) * 0.008;
			el = Math.min( 1.35, Math.max( 0.12, drag.el + ( e.clientY - drag.y ) * 0.006 ) );
			idle = 0;
		} );
		[ 'pointerup', 'pointercancel' ].forEach( function ( type ) {
			c.addEventListener( type, function () { drag = null; } );
		} );
	}

	var reduceMotion = window.matchMedia && window.matchMedia( '(prefers-reduced-motion: reduce)' ).matches;
	var last = 0;
	function tick( now ) {
		if ( ! state.running ) {
			return;
		}
		var dt = Math.min( 0.05, ( now - ( last || now ) ) / 1000 );
		last = now;
		idle += dt;
		if ( ! drag && ! reduceMotion && idle > 2.5 ) {
			az += dt * 0.18;
		}
		lidAngle += ( lidTarget - lidAngle ) * Math.min( 1, dt * 6 );
		if ( lidPivot ) {
			lidPivot.rotation.x = lidAngle;
		}
		// The lid shuts before the case turns over, and opens after it's upright.
		var lidShut = Math.abs( lidAngle - Math.PI ) < 0.05;
		if ( flipTarget > flip ? lidShut : true ) {
			flip += ( flipTarget - flip ) * Math.min( 1, dt * 5 );
		}
		if ( flip > 0.01 && 0 === flipTarget && state.open ) {
			lidPivot.rotation.x = lidAngle = Math.PI; // Stay shut until upright.
		}
		placeFlip();
		camera.position.set( target.x + dist * Math.cos( el ) * Math.sin( az ), target.y + dist * Math.sin( el ), target.z + dist * Math.cos( el ) * Math.cos( az ) );
		camera.lookAt( target );
		renderer.render( scene, camera );
		window.requestAnimationFrame( tick );
	}

	/* ---------- Views + form wiring ---------- */

	var started = null;
	function start() {
		if ( ! started ) {
			started = import( cfg.threeUrl ).then( function ( mod ) {
				THREE = mod;
				build3d();
			} );
		}
		return started;
	}

	function setView( view ) {
		var is3d = '3d' === view || 'open' === view || 'closed' === view || 'bottom' === view;
		mediaEl.classList.toggle( 'is-3d', is3d );
		stageEl.hidden = ! is3d;
		viewButtons.forEach( function ( b ) {
			var v = b.getAttribute( 'data-yp-3d-view' );
			var on = is3d ? v === state.view : 'photo' === v;
			b.classList.toggle( 'is-on', on );
			b.setAttribute( 'aria-pressed', on ? 'true' : 'false' );
		} );
		if ( is3d ) {
			start().then( function () {
				resize();
				if ( ! state.running ) {
					state.running = true;
					last = 0;
					window.requestAnimationFrame( tick );
				}
				var key = pickedModel();
				if ( key && key !== state.model ) {
					showModel( key );
				}
			} );
		} else {
			state.running = false;
		}
	}

	viewButtons.forEach( function ( b ) {
		b.addEventListener( 'click', function () {
			var v = b.getAttribute( 'data-yp-3d-view' );
			if ( 'open' === v || 'closed' === v || 'bottom' === v ) {
				setOpen( 'open' === v, 'bottom' === v );
			}
			setView( v );
		} );
	} );

	function flash( msg ) {
		if ( ! badgeEl ) {
			return;
		}
		badgeEl.textContent = msg;
		window.clearTimeout( flash.t );
		flash.t = window.setTimeout( function () { badgeEl.textContent = badgeEl.getAttribute( 'data-default' ); }, 1600 );
	}

	function onFormChange( event ) {
		if ( ! THREE || ! rootGroup ) {
			return;
		}
		var t = event.target;
		if ( 'size' === t.name ) {
			var key = pickedModel();
			if ( key ) {
				if ( stageEl.hidden ) {
					setView( state.view );
				} else if ( key !== state.model ) {
					showModel( key );
				}
			} else if ( ! stageEl.hidden ) {
				setView( 'photo' ); // This size has no 3D model.
			}
			syncButtons();
			return;
		}
		if ( /^color_\d+$/.test( t.name ) ) {
			recolor();
			var slot = t.closest( '[data-yp-slot]' );
			var label = slot && slot.querySelector( '.yp-print-slot__label strong' );
			flash( ( label ? label.textContent + ': ' : '' ) + ( t.getAttribute( 'data-name' ) || '' ) );
			return;
		}
		if ( 'plate' === t.name ) {
			[ 'Lid|plate', 'Base|plate' ].forEach( function ( k ) {
				if ( mats[ k ] ) {
					mats[ k ].dispose();
					delete mats[ k ];
				}
			} );
			recolor();
			flash( 'Finish: ' + ( t.getAttribute( 'data-name' ) || '' ) );
			// Show the patterned lid top.
			if ( state.open && ! stageEl.hidden ) {
				setOpen( false );
				setView( 'closed' );
			}
			return;
		}
		if ( t.matches( '[data-yp-text], [data-yp-addon-toggle], input[name="text_color"], input[name="image_color"], input[name="image_mode"], [data-yp-image-scale], [data-yp-image-rotate]' ) ) {
			refreshLid();
			// Show the lid when the customer is working on it.
			if ( ( t.matches( '[data-yp-text], [data-yp-image-scale], [data-yp-image-rotate]' ) || t.checked ) && state.open && ! stageEl.hidden ) {
				setOpen( false );
				setView( 'closed' );
			}
		}
	}
	form.addEventListener( 'change', onFormChange );
	form.addEventListener( 'input', function ( event ) {
		if ( event.target.matches( '[data-yp-text], [data-yp-image-scale], [data-yp-image-rotate]' ) ) {
			onFormChange( event );
		}
	} );

	var fileInput = root.querySelector( '[data-yp-image-file]' );
	if ( fileInput ) {
		fileInput.addEventListener( 'change', function () {
			var file = fileInput.files && fileInput.files[ 0 ];
			lidImage = null;
			if ( ! file || ! /^image\/(png|jpeg|svg\+xml)$/.test( file.type ) ) {
				refreshLid(); // PDFs can't be drawn here; the order still has the file.
				return;
			}
			var url = URL.createObjectURL( file );
			var img = new Image();
			img.onload = function () {
				lidImage = img;
				if ( THREE ) {
					refreshLid();
					if ( state.open && ! stageEl.hidden ) {
						setOpen( false );
						setView( 'closed' );
					}
				}
			};
			img.src = url;
		} );
	}

	// The 3D buttons only show while the picked (or first) size has a model.
	function syncButtons() {
		var has = !! pickedModel();
		viewButtons.forEach( function ( b ) { b.hidden = ! has; } );
		root.querySelector( '[data-yp-3d-views]' ).hidden = ! has;
		lidButtons();
	}

	// Without a lid there's nothing to open or close: "Open" becomes the
	// plain 3D view and "Closed" goes away.
	function lidButtons() {
		viewButtons.forEach( function ( b ) {
			var v = b.getAttribute( 'data-yp-3d-view' );
			if ( 'open' === v ) {
				if ( ! b.hasAttribute( 'data-label' ) ) {
					b.setAttribute( 'data-label', b.textContent );
				}
				b.textContent = state.noLid ? '3D view' : b.getAttribute( 'data-label' );
			} else if ( 'closed' === v ) {
				b.hidden = !! state.noLid || ! pickedModel();
			}
		} );
	}

	syncButtons();
	if ( pickedModel() ) {
		// Start in 3D once the page is idle so the photo paints first.
		( window.requestIdleCallback || window.setTimeout )( function () { setView( 'open' ); } );
	}
}() );
