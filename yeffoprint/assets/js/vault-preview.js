/**
 * The realistic YeffoVault preview (Jeff, 2026-12-22: "super realistic with
 * the texture that prints and all"). Draws the pieces yeffovault-worker.js
 * builds: printed layer lines worked out in the shader, light from a window
 * and a room that settles into soft shadows once the case stands still, and
 * sample vials (or pens, batteries, memory cards, small parts) in the slots.
 *
 * window.YPVaultPreview( wrap, { threeUrl, photo } ) resolves with
 * { model, colors, plate, view, vials, pause, resume, snapshot }.
 */

( function () {
	'use strict';

	window.YPVaultPreview = function ( canvasWrap, cfg ) {
		return import( cfg.threeUrl ).then( function ( mod ) {
			return create( mod, canvasWrap, cfg );
		} );
	};

	function create( THREE, canvasWrap, cfg ) {
	var UPS = [ new THREE.Vector3( 1, 0, 0 ), new THREE.Vector3( 0, 1, 0 ), new THREE.Vector3( 0, 0, 1 ) ];
	var renderer, scene, camera, rootGroup, bodyGroup, lidPivot, vialGroup;
	var key, dome, RM = null, acc = null, dims = null, dirty = 0;
	var sparkle, sparkleRough, carbonBump, carbonRough, carbonMap, prismNormal, prismMap;
	// Fewer light samples on phones: it settles just as fast there.
	var frames = window.matchMedia( '(pointer: coarse)' ).matches ? 56 : 96;
	var OPEN = -1.5;
	var state = { view: 'open', running: false, vials: true };
	var az = -0.5, el = 0.5, dist = 400, lidAngle = OPEN, lidTarget = OPEN, flip = 0, flipTarget = 0;
	var target = new THREE.Vector3();
	var picks = {}, plate = 'standard';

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

	/* ---------- Printed-plastic surface ----------
	 * Worked out in the shader from the part's own millimeters, so it needs
	 * no texture coordinates and fits any model: 0.2 mm layers around the
	 * sides, 0.42 mm lines across top faces, plate grain underneath. */
	var PRINT_HEAD = [
		'varying vec3 vOP; varying vec3 vON; varying vec3 vVX; varying vec3 vVY; varying vec3 vVZ;',
		'uniform vec3 uUp; uniform float uGrain; uniform float uAmp;',
		'float h1(float n){ return fract(sin(n*127.1)*43758.5453); }',
		'float h3(vec3 p){ p=fract(p*0.3183099+vec3(.71,.113,.419)); p*=17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }',
		'float n1(float x){ float i=floor(x),f=fract(x); f=f*f*(3.-2.*f); return mix(h1(i),h1(i+1.),f)*2.-1.; }',
		'float n3(vec3 x){ vec3 i=floor(x),f=fract(x); f=f*f*(3.-2.*f); return mix(mix(mix(h3(i),h3(i+vec3(1,0,0)),f.x),mix(h3(i+vec3(0,1,0)),h3(i+vec3(1,1,0)),f.x),f.y),mix(mix(h3(i+vec3(0,0,1)),h3(i+vec3(1,0,1)),f.x),mix(h3(i+vec3(0,1,1)),h3(i+vec3(1,1,1)),f.x),f.y),f.z)*2.-1.; }',
		// slope of rounded beads side by side; fades out once they are finer than a pixel
		'float bead(float x){ float p=fract(x)*2.-1.; return p*p*p*0.9+p*0.25; }',
		'float fade(float x){ return 1.-smoothstep(.35,1.1,fwidth(x)); }',
		// swaps the layer axis with y; its own inverse
		'vec3 turn(vec3 v){ return uUp.x>.5?v.yxz:(uUp.z>.5?v.xzy:v); }',
		'vec3 gTilt; float gShade; float gRough;',
		'void printSurface(){',
		'  vec3 P=vOP, N=normalize(vON); vec3 up=uUp;',
		'  float L=dot(P,up); vec3 Q=turn(P); float u=abs(dot(N,up));',
		'  float side=1.-smoothstep(.75,.97,u);',
		'  float lay=floor(L/.2); float wob=n3(vec3(Q.x*.035,lay*.77,Q.z*.035)); float around=n3(vec3(Q.x*.05,lay*3.1,Q.z*.05));',
		// layers: bead + layer-to-layer scatter at several scales (real prints band)
		'  float l=L/.2; float t=bead(l)*fade(l)*1.05 + n1(L/.21+3.)*fade(L/.21)*.24 + n1(L/.55)*.15 + n1(L/1.7+9.)*.05 + around*.05*fade(l*.8);',
		'  vec3 sideTilt=up*t*uAmp;',
		'  float sideShade=(n1(L/.42+5.)*.05+n1(L/2.3)*.02+wob*.03*fade(l*.6)) - (1.-smoothstep(.0,.25,abs(fract(l)-.5)*-2.+1.))*.16*fade(l);',
		// top skin: diagonal lines
		'  vec2 d=normalize(vec2(1.,-1.)); float w=dot(Q.xz,d)/.42; float along=dot(Q.xz,vec2(d.y,-d.x));',
		'  float tt=bead(w)*fade(w)*.55 + n1(w*1.)*fade(w)*.14 + n1(w*.31+2.)*.07 + n3(vec3(along*.06,w*.4,1.))*.05;',
		'  vec3 dir=turn(vec3(d.x,0.,d.y)); vec3 topTilt=dir*tt*uAmp;',
		'  float topShade=n1(w*.7)*.03+n3(vec3(along*.04,w*.12,4.))*.03 - (1.-smoothstep(.0,.22,abs(fract(w)-.5)*-2.+1.))*.1*fade(w);',
		'  gTilt=mix(topTilt,sideTilt,side); gShade=mix(topShade,sideShade,side); gRough=n3(Q*vec3(.35,2.2,.35))*.06;',
		'  if(uGrain>.5){ vec3 g=P*vec3(2.1,2.1,2.1); float f=1.-smoothstep(.4,1.4,fwidth(g.x)+fwidth(g.z)); vec3 r=vec3(n3(g),0.,n3(g+31.))*.5+vec3(n3(g*2.3+7.),0.,n3(g*2.3+19.))*.4; gTilt=r*mix(.25,1.,f)*.55; gShade=n3(g*1.3+3.)*.07*f+n3(g*.12)*.025; gRough=.05; }',
		'}'
	].join( '\n' );

	function printed( m, o ) {
		o = o || {};
		var u = { uUp: { value: o.up || new THREE.Vector3( 0, 1, 0 ) }, uGrain: { value: o.grain ? 1 : 0 }, uAmp: { value: undefined === o.amp ? 0.34 : o.amp } };
		m.onBeforeCompile = function ( sh ) {
			Object.assign( sh.uniforms, u );
			sh.vertexShader = sh.vertexShader.replace( '#include <common>', '#include <common>\nvarying vec3 vOP; varying vec3 vON; varying vec3 vVX; varying vec3 vVY; varying vec3 vVZ;' )
				.replace( '#include <begin_vertex>', '#include <begin_vertex>\nvOP=position; vON=normal; vVX=normalMatrix*vec3(1,0,0); vVY=normalMatrix*vec3(0,1,0); vVZ=normalMatrix*vec3(0,0,1);' );
			sh.fragmentShader = sh.fragmentShader.replace( '#include <common>', '#include <common>\n' + PRINT_HEAD )
				.replace( '#include <color_fragment>', '#include <color_fragment>\nprintSurface(); diffuseColor.rgb*=1.+gShade;' )
				.replace( '#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor=clamp(roughnessFactor+gRough,.05,1.);' )
				.replace( '#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal=normalize(normal+(vVX*gTilt.x+vVY*gTilt.y+vVZ*gTilt.z)*faceDirection);' )
				// The room's soft light is traced (dome light + shadows), so the map only feeds reflections and a little fill.
				.replace( '#include <lights_fragment_maps>', '#include <lights_fragment_maps>\niblIrradiance*=.13; radiance*=.8;' );
		};
		m.customProgramCacheKey = function () { return 'printed'; };
		return m;
	}

	function rnd( i, b ) { var f = 1, r = 0; i++; while ( i > 0 ) { f /= b; r += f * ( i % b ); i = Math.floor( i / b ); } return r; }

	function initAcc() {
		var opt = { type: renderer.extensions.has( 'EXT_color_buffer_float' ) ? THREE.FloatType : THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false };
		var size = renderer.getDrawingBufferSize( new THREE.Vector2() );
		if ( acc ) { [ acc.f, acc.a, acc.b ].forEach( function ( t ) { t.dispose(); } ); }
		acc = { w: size.x, h: size.y, n: 0, sig: '', f: new THREE.WebGLRenderTarget( size.x, size.y, { type: THREE.HalfFloatType } ), a: new THREE.WebGLRenderTarget( size.x, size.y, opt ), b: new THREE.WebGLRenderTarget( size.x, size.y, opt ) };
		if ( ! RM ) {
			var vs = 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }';
			RM = { cam: new THREE.OrthographicCamera( -1, 1, 1, -1, 0, 1 ), quad: new THREE.Mesh( new THREE.PlaneGeometry( 2, 2 ) ), sc: new THREE.Scene(),
				mix: new THREE.ShaderMaterial( { uniforms: { a: { value: null }, b: { value: null }, k: { value: 1 } }, vertexShader: vs, fragmentShader: 'varying vec2 vUv; uniform sampler2D a,b; uniform float k; void main(){ vec4 n=min(texture2D(b,vUv),vec4(12.)); gl_FragColor=mix(texture2D(a,vUv),n,k); }', depthTest: false, blending: THREE.NoBlending } ),
				out: new THREE.ShaderMaterial( { uniforms: { a: { value: null } }, vertexShader: vs, fragmentShader: [ 'varying vec2 vUv; uniform sampler2D a;',
					'float hh(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }',
					'vec3 film(vec3 x){ x*=.98; x=mix(vec3(dot(x,vec3(.2126,.7152,.0722))),x,.84); return clamp((x*(2.43*x+.05))/(x*(2.35*x+.62)+.13),0.,1.); }',
					'void main(){ vec4 c=texture2D(a,vUv); vec3 k=c.a>.001?c.rgb/c.a:vec3(0.); k=film(k); k=mix(k*12.92,1.055*pow(max(k,vec3(.0031308)),vec3(1./2.4))-.055,step(.0031308,k)); k+=(hh(gl_FragCoord.xy)-.5)*.018; gl_FragColor=vec4(clamp(k,0.,1.)*c.a,c.a); }' ].join( '\n' ), depthTest: false, blending: THREE.NoBlending } ) };
			RM.sc.add( RM.quad ); RM.quad.frustumCulled = false;
		}
	}

	function aim( l, x, y, z ) {
		var R = Math.max( dims.W, dims.D * 1.6, dims.H + dims.D ) * 0.95 + 25, n = Math.hypot( x, y, z );
		l.target.position.set( 0, R * 0.42, -dims.D * 0.25 ); l.target.updateMatrixWorld();
		l.position.set( x / n * R * 2.4, R * 0.42 + y / n * R * 2.4, z / n * R * 2.4 - dims.D * 0.25 );
		var c = l.shadow.camera; if ( c.right !== R ) { c.left = c.bottom = -R; c.right = c.top = R; c.near = 1; c.far = R * 5; c.updateProjectionMatrix(); }
	}

	function sample() {
		var i = acc.n, a = rnd( i, 2 ), b = rnd( i, 3 ), c = rnd( i, 5 ), d = rnd( i, 7 ), e = rnd( i, 11 ), f = rnd( i, 13 );
		// window on the left, about as wide as in the photo
		aim( key, -1 + 0.12 * ( a - .5 ), 0.62 + 0.5 * b, 0.42 + 0.75 * ( c - .5 ) );
		key.intensity = 2.1;
		// anywhere on the ceiling half, even brightness (cosine is applied by the surface)
		var ph = d * 6.28318, y = 0.06 + 0.94 * e, r = Math.sqrt( 1 - y * y );
		aim( dome, r * Math.cos( ph ), y, r * Math.sin( ph ) );
		var back = Math.max( 0, -r * Math.sin( ph ) ), left = Math.max( 0, -r * Math.cos( ph ) );
		var k = ( 1 - .72 * back ) * ( 1 + .7 * left ) * 1.05;
		dome.color.setRGB( 1 - .12 * back, 1 - .06 * back, 1 + .06 * back ); dome.intensity = k;
		// Sub-pixel shift for clean edges.
		var W = acc.w, H = acc.h, off = -H * ( 0.13 - 0.06 * lidAngle / OPEN );
		camera.setViewOffset( W, H, a - .5, off + f - .5, W, H );
		renderer.setRenderTarget( acc.f ); renderer.setClearColor( 0, 0 ); renderer.clear(); renderer.render( scene, camera );
		RM.mix.uniforms.a.value = acc.a.texture; RM.mix.uniforms.b.value = acc.f.texture; RM.mix.uniforms.k.value = 1 / ( acc.n + 1 );
		RM.quad.material = RM.mix; renderer.setRenderTarget( acc.b ); renderer.render( RM.sc, RM.cam );
		var t = acc.a; acc.a = acc.b; acc.b = t; acc.n++;
	}

	function draw3d() {
		if ( ! dims ) { return; }
		var s = renderer.getDrawingBufferSize( new THREE.Vector2() );
		if ( ! acc || acc.w !== s.x || acc.h !== s.y ) { initAcc(); }
		var sig = [ az, el, dist, lidAngle, flip, target.x, target.y, target.z ].map( function ( v ) { return v.toFixed( 4 ); } ).join() + '|' + dirty;
		if ( sig !== acc.sig ) { acc.sig = sig; acc.n = 0; }
		if ( acc.n >= frames ) { return; }
		sample();
		RM.out.uniforms.a.value = acc.a.texture; RM.quad.material = RM.out; renderer.setRenderTarget( null ); renderer.render( RM.sc, RM.cam );
	}

	function makeTextures() {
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

	function isRainbow( f ) {
		return /rainbow|multi/i.test( f.name ) && 'specialty' === f.finish;
	}

	function filamentMaterial( f, up ) {
		var m = new THREE.MeshPhysicalMaterial( { color: new THREE.Color( f.hex ) } );
		if ( 'matte' === f.finish ) {
			m.roughness = 0.74; m.specularIntensity = 0.7;
		} else if ( 'silk' === f.finish ) {
			m.roughness = 0.27; m.metalness = 0.62; m.color.multiplyScalar( 1.15 );
		} else if ( isRainbow( f ) ) {
			m.color.set( 0xffffff ); m.vertexColors = true; m.roughness = 0.33; m.metalness = 0.35;
		} else if ( 'specialty' === f.finish ) {
			m.map = sparkle; m.roughnessMap = sparkleRough; m.roughness = 1; m.metalness = 0.35;
		} else {
			m.roughness = 0.4;
		}
		printed( m, { up: up, amp: 'silk' === f.finish ? 0.26 : 0.36 } );
		return m;
	}

	function plateMaterial( f, plate, up ) {
		var m = filamentMaterial( f, up );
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
			m.normalMap = prismNormal; m.normalScale = new THREE.Vector2( 1, 1 );
			m.roughness = 0.18; m.roughnessMap = null; m.metalness = 'silk' === f.finish ? 0.5 : 0.25;
			m.clearcoat = 0.6; m.clearcoatRoughness = 0.15;
			if ( ! m.map ) {
				m.map = prismMap;
			}
		} else {
			// Standard (textured PEI): fine sandy matte whose grains catch the light.
			printed( m, { up: up, grain: true } );
			m.roughness = 'specialty' === f.finish ? 1 : 0.72; m.metalness = 'silk' === f.finish ? 0.2 : 0;
		}
		m.needsUpdate = true;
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

	function glassMat() {
		var m = new THREE.MeshPhysicalMaterial( { color: 0xe9f1f2, roughness: 0.03, transparent: true, opacity: 1, depthWrite: false, side: THREE.DoubleSide, specularIntensity: 1, ior: 1.52 } );
		m.onBeforeCompile = function ( sh ) {
			sh.fragmentShader = sh.fragmentShader.replace( '#include <opaque_fragment>', 'float fr=pow(1.-abs(dot(normalize(vViewPosition),normal)),2.2); outgoingLight=mix(outgoingLight,outgoingLight*vec3(.8,.9,.88),fr); diffuseColor.a=clamp(.07+.62*fr+min(.5,dot(reflectedLight.directSpecular+reflectedLight.indirectSpecular,vec3(.33))*.6),0.,.95);\n#include <opaque_fragment>' );
		};
		return m;
	}

	function soft( m ) { m.onBeforeCompile = function ( sh ) { sh.fragmentShader = sh.fragmentShader.replace( '#include <lights_fragment_maps>', '#include <lights_fragment_maps>\niblIrradiance*=.15;' ); }; m.customProgramCacheKey = function () { return 'soft'; }; return m; }

	function lathe( pts, seg ) {
		return new THREE.LatheGeometry( pts.map( function ( p ) { return new THREE.Vector2( p[ 0 ], p[ 1 ] ); } ), seg || 36 );
	}

	function plastic( color, roughness ) {
		return soft( new THREE.MeshPhysicalMaterial( { color: new THREE.Color( color ).multiplyScalar( 0.7 ), roughness: roughness } ) );
	}

	/** A texture drawn on a small canvas. */
	function drawn( w, h, draw ) {
		var c = document.createElement( 'canvas' );
		c.width = w; c.height = h;
		draw( c.getContext( '2d' ) );
		var t = new THREE.CanvasTexture( c );
		t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
		return t;
	}

	/** Adds a mesh that casts and takes shadows. */
	function put( group, geo, mat, x, y, z ) {
		var o = new THREE.Mesh( geo, mat );
		o.position.set( x || 0, y || 0, z || 0 );
		o.castShadow = o.receiveShadow = true;
		group.add( o );
		return o;
	}

	var PEN_COLORS = [ 0xe9ebee, 0x1f6fb8, 0xec008c, 0x23272f ];

	/** An 18 mm pen lying in its slot: p.y is the bottom of the V it rests in. */
	function addPen( p, n, group ) {
		var R = 9;
		var color = PEN_COLORS[ n % PEN_COLORS.length ];
		var g = new THREE.Group();
		var steel = new THREE.MeshStandardMaterial( { color: 0xc9ccd0, metalness: 1, roughness: 0.28 } );
		var body = plastic( color, 0.32 );
		var dial = plastic( 0x23272f === color ? 0x3a404a : 0xb9bfc7, 0.4 );
		// Drawn standing on its cap, then laid down.
		put( g, lathe( [ [ 0, 0 ], [ R - 2, 0 ], [ R - 0.4, 1.2 ], [ R, 3 ], [ R, 64 ], [ 0, 64 ] ], 56 ), body );
		put( g, lathe( [ [ R + 0.05, 62.5 ], [ R + 0.35, 62.7 ], [ R + 0.35, 65 ], [ R + 0.05, 65.2 ] ], 56 ), steel );
		put( g, lathe( [ [ R - 1, 64 ], [ R - 0.5, 65 ], [ R - 0.5, 132 ], [ R - 1, 134 ], [ 0, 134 ] ], 56 ), body );
		put( g, lathe( [ [ R - 2.2, 133 ], [ R - 2.2, 137 ], [ 0, 137 ] ], 48 ), steel );
		put( g, lathe( [ [ R - 1.6, 136 ], [ R - 1, 137 ], [ R - 1, 153 ], [ R - 1.6, 154.5 ], [ R - 3, 155.5 ], [ 0, 155.8 ] ], 48 ), dial );
		for ( var i = 0; i < 24; i++ ) {
			var a = i / 24 * 6.2832;
			put( g, new THREE.BoxGeometry( 0.7, 13, 0.7 ), dial, Math.cos( a ) * ( R - 1 ), 145, Math.sin( a ) * ( R - 1 ) );
		}
		// The clip and the dose window face up.
		put( g, new THREE.BoxGeometry( 4, 38, 1.1 ), steel, 0, 24, R + 1.5 );
		put( g, new THREE.BoxGeometry( 4, 3, 3 ), steel, 0, 6, R );
		put( g, new THREE.BoxGeometry( 5.4, 11, 0.8 ), plastic( 0x0c0d10, 0.15 ), 0, 121, R - 0.75 );
		var dose = drawn( 128, 256, function ( c ) {
			c.fillStyle = '#f4f4f0'; c.fillRect( 0, 0, 128, 256 );
			c.fillStyle = '#14161f'; c.translate( 64, 128 ); c.rotate( -Math.PI / 2 );
			c.font = '800 92px Arial'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText( '0', 0, 0 );
		} );
		put( g, new THREE.PlaneGeometry( 3.6, 7 ), new THREE.MeshStandardMaterial( { map: dose, roughness: 0.4 } ), 0, 121, R - 0.3 );
		if ( 'up' === p.type ) {
			// The pen station holds them standing.
			g.position.set( p.x, p.y, p.z );
			group.add( g );
			return;
		}
		g.rotation.x = -Math.PI / 2;
		var laid = new THREE.Group();
		laid.add( g );
		laid.rotation.y = -Math.PI / 2;
		laid.position.set( p.x - 78 + n % 2, p.y + R * Math.SQRT2 + 0.05, p.z );
		group.add( laid );
	}

	/** Pen needles in their outer caps, seal up. */
	function addNeedles( slots, group ) {
		var cap = plastic( 0xf2f4f6, 0.35 );
		var foil = plastic( 0xffffff, 0.5 );
		var seal = soft( new THREE.MeshStandardMaterial( { color: 0xdcdcdc, roughness: 0.5, map: drawn( 256, 256, function ( c ) {
			c.fillStyle = '#fff'; c.fillRect( 0, 0, 256, 256 );
			c.fillStyle = '#2f8f5b'; c.fillRect( 0, 96, 256, 64 );
			c.fillStyle = '#fff'; c.font = '800 46px Arial'; c.textAlign = 'center'; c.fillText( '4mm', 128, 145 );
			c.fillStyle = '#14161f'; c.font = '700 34px Arial'; c.fillText( '32G', 128, 210 );
		} ) } ) );
		var g = new THREE.Group();
		put( g, lathe( [ [ 0, 0 ], [ 4.4, 0 ], [ 4.8, 1 ], [ 5, 19 ], [ 7.4, 21 ], [ 7.6, 29 ], [ 8, 29.2 ], [ 8, 30.4 ], [ 0, 30.4 ] ], 40 ), cap );
		put( g, lathe( [ [ 0, 30.5 ], [ 7.6, 30.5 ], [ 7.6, 30.7 ], [ 0, 30.7 ] ], 40 ), foil );
		put( g, new THREE.CircleGeometry( 7.4, 40 ), seal, 0, 30.8, 0 ).rotation.x = -Math.PI / 2;
		slots.forEach( function ( p ) {
			var one = g.clone();
			one.position.set( p.x, p.y + 0.6, p.z );
			one.rotation.y = Math.sin( p.x * 7 + p.z * 3 ) * 0.35;
			group.add( one );
		} );
	}

	/** A stack of alcohol pads in each pocket. */
	function addPads( slots, group ) {
		if ( ! slots.length ) {
			return;
		}
		var side = plastic( 0xe8ecf1, 0.45 );
		var top = soft( new THREE.MeshPhysicalMaterial( { color: 0xd8d8d8, roughness: 0.38, map: drawn( 512, 512, function ( c ) {
			c.fillStyle = '#f6f8fb'; c.fillRect( 0, 0, 512, 512 );
			c.fillStyle = '#1b5fa8'; c.fillRect( 0, 120, 512, 150 );
			c.fillStyle = '#fff'; c.textAlign = 'center'; c.font = '800 62px Arial'; c.fillText( 'ALCOHOL', 256, 186 ); c.fillText( 'PREP PAD', 256, 250 );
			c.fillStyle = '#1b5fa8'; c.font = '600 34px Arial'; c.fillText( '70% Isopropyl', 256, 340 );
			c.strokeStyle = '#d3dae3'; c.lineWidth = 3; c.strokeRect( 26, 26, 460, 460 );
		} ) } ) );
		var geo = new THREE.BoxGeometry( 50, 1.15, 50 );
		slots.forEach( function ( p ) {
			for ( var i = 0; i < 14; i++ ) {
				put( group, geo, [ side, side, top, side, side, side ], p.x + Math.sin( i * 5 ) * 0.6, p.y + 0.8 + i * 1.5, p.z + Math.cos( i * 3 ) * 0.6 ).rotation.y = Math.sin( i * 9 ) * 0.02;
			}
		} );
	}

	/** Standing batteries, a few slots left empty. */
	function addBatteries( slots, r, h, color, group ) {
		var steel = new THREE.MeshStandardMaterial( { color: 0xc9ccd0, metalness: 1, roughness: 0.3 } );
		var wrap = new THREE.MeshStandardMaterial( { color: color, metalness: 0.75, roughness: 0.32 } );
		var g = new THREE.Group();
		put( g, lathe( [ [ 0, 0 ], [ r - 1, 0 ], [ r - 0.2, 0.4 ], [ r, 1 ], [ r, h * 0.7 ] ], 40 ), plastic( 0x17191d, 0.32 ) );
		put( g, lathe( [ [ r, h * 0.7 ], [ r, h - 2.2 ], [ r - 0.7, h - 1.3 ], [ r - 1, h - 1.3 ] ], 40 ), wrap );
		put( g, lathe( [ [ r - 0.9, h - 1.5 ], [ r * 0.42, h - 1.5 ], [ r * 0.38, h - 0.2 ], [ r * 0.3, h ], [ 0, h ] ], 32 ), steel );
		slots.forEach( function ( p, i ) {
			if ( i % 11 !== 7 ) {
				var one = g.clone();
				one.position.set( p.x, p.y + 0.1, p.z );
				group.add( one );
			}
		} );
	}

	/** Memory cards on edge. looks: [ color, words ] each. */
	function addCards( slots, w, h, t, looks, group ) {
		if ( ! slots.length ) {
			return;
		}
		var side = plastic( 0x17191d, 0.35 );
		var geo = new THREE.BoxGeometry( w, h, t );
		var faces = looks.map( function ( look ) {
			return soft( new THREE.MeshStandardMaterial( { color: 0xdddddd, roughness: 0.45, map: drawn( 256, 340, function ( c ) {
				c.fillStyle = look[ 0 ]; c.fillRect( 0, 0, 256, 340 );
				c.fillStyle = '#fff'; c.font = '800 58px Arial'; c.textAlign = 'center'; c.fillText( look[ 1 ], 128, 80 );
			} ) } ) );
		} );
		slots.forEach( function ( p, i ) {
			if ( i % 11 !== 7 ) {
				var face = faces[ Math.floor( Math.abs( Math.sin( i * 7.3 ) ) * faces.length ) % faces.length ];
				put( group, geo, [ side, side, side, side, face, face ], p.x, p.y + 0.1 + h / 2, p.z ).rotation.x = -0.025;
			}
		} );
	}

	/** USB sticks lying in the memory card insert's pocket. */
	function addSticks( p, group ) {
		var steel = new THREE.MeshStandardMaterial( { color: 0xc9ccd0, metalness: 1, roughness: 0.3 } );
		var colors = [ plastic( 0x17191d, 0.35 ), plastic( 0xb4232b, 0.35 ), plastic( 0xe9ebee, 0.35 ) ];
		var body = new THREE.BoxGeometry( 17, 8, 34 ), plug = new THREE.BoxGeometry( 12, 4.5, 12 );
		var n = Math.max( 1, Math.floor( ( p.d - 4 ) / 48 ) );
		for ( var i = 0; i < n * 3; i++ ) {
			var one = new THREE.Group();
			put( one, body, colors[ i % 3 ], 0, 0, -6 );
			put( one, plug, steel, 0, 0, 17 );
			one.position.set( p.x, p.y + 4.2 + Math.floor( i / n ) * 8.1, p.z - p.d / 2 + ( i % n + 0.5 ) * p.d / n );
			one.rotation.y = Math.sin( i * 5 ) * 0.03;
			group.add( one );
		}
	}

	/** Screws, nuts and beads lying loose in the open compartments. */
	function addSmallParts( slots, group ) {
		if ( ! slots.length ) {
			return;
		}
		var metal = function ( color, rough ) { return new THREE.MeshStandardMaterial( { color: color, metalness: 1, roughness: rough } ); };
		var steel = metal( 0xc9ccd0, 0.3 ), brass = metal( 0xd8b45a, 0.32 ), dark = metal( 0x6b7078, 0.42 );
		// lies along x, centered
		var screw = function ( l ) {
			var pts = [ [ 0, 0 ], [ 1.4, 3 ] ];
			for ( var z = 3; z < l - 2; z += 1.4 ) { pts.push( [ 1.4, z ], [ 2, z + 0.5 ], [ 1.4, z + 1 ] ); }
			var geo = lathe( pts.concat( [ [ 1.6, l ], [ 3.4, l + 1.8 ], [ 3.2, l + 2.2 ], [ 0, l + 2.2 ] ] ), 14 );
			geo.translate( 0, -l / 2, 0 );
			geo.rotateZ( Math.PI / 2 );
			return geo;
		};
		var hex = new THREE.Shape();
		for ( var q = 0; q < 6; q++ ) { hex[ q ? 'lineTo' : 'moveTo' ]( 4.6 * Math.cos( q * Math.PI / 3 ), 4.6 * Math.sin( q * Math.PI / 3 ) ); }
		hex.holes.push( new THREE.Path().absarc( 0, 0, 2.5, 0, 6.2832, true ) );
		var nut = new THREE.ExtrudeGeometry( hex, { depth: 3, bevelSize: 0.3, bevelThickness: 0.3, bevelSegments: 2, curveSegments: 12 } );
		nut.rotateX( -Math.PI / 2 );
		var bead = new THREE.TorusGeometry( 2.6, 1.7, 10, 20 );
		bead.rotateX( Math.PI / 2 );
		// [ shape, materials, half length, height off the floor ]
		var kinds = [
			[ screw( 22 ), [ brass ], 13, 2.6 ],
			[ nut, [ steel ], 5, 0.4 ],
			[ bead, [ plastic( 0xec008c, 0.28 ), plastic( 0x00aeef, 0.28 ), plastic( 0xf2c300, 0.28 ) ], 5, 1.8 ],
			[ screw( 14 ), [ steel ], 9, 2.6 ],
			[ bead, [ plastic( 0x2f8f5b, 0.28 ), plastic( 0xf2f2ee, 0.28 ) ], 5, 1.8 ],
			[ screw( 30 ), [ dark ], 17, 2.6 ]
		];
		var seed = 5, rnd01 = function () { seed = ( seed * 16807 ) % 2147483647; return seed / 2147483647; };
		var spot = new THREE.Object3D();
		slots.forEach( function ( p, i ) {
			var kind = kinds[ i % kinds.length ], long = kind[ 2 ] > 5;
			var n = Math.min( 120, Math.round( p.w * p.d / ( long ? 46 : 32 ) ) ), each = Math.ceil( n / kind[ 1 ].length ), k = 0;
			kind[ 1 ].forEach( function ( material ) {
				var pile = new THREE.InstancedMesh( kind[ 0 ], material, each );
				for ( var j = 0; j < each; j++, k++ ) {
					var turn = long ? ( rnd01() - 0.5 ) * 0.9 + ( rnd01() > 0.5 ? Math.PI : 0 ) : rnd01() * 3;
					spot.rotation.set( long ? 0 : ( rnd01() - 0.5 ) * 0.5, turn, ( rnd01() - 0.5 ) * ( long ? 0.12 : 0.5 ) );
					var ex = Math.max( 0, p.w / 2 - 2 - ( long ? kind[ 2 ] : 5 ) ), ez = Math.max( 0, p.d / 2 - 2 - ( long ? kind[ 2 ] * 0.44 + 3 : 5 ) );
					spot.position.set( p.x + ( rnd01() * 2 - 1 ) * ex, p.y + kind[ 3 ] + Math.floor( k / n * 3 ) * 2.9, p.z + ( rnd01() * 2 - 1 ) * ez );
					spot.updateMatrix();
					pile.setMatrixAt( j, spot.matrix );
				}
				pile.castShadow = pile.receiveShadow = true;
				pile.frustumCulled = false;
				group.add( pile );
			} );
		} );
	}

	/** A 3 mL pen cartridge standing on its plunger end. */
	function addCartridge( p, group ) {
		var g = new THREE.Group();
		put( g, lathe( [ [ 0, 0 ], [ 4.6, 0 ], [ 5.7, 1 ], [ 5.7, 54 ], [ 3.6, 58 ], [ 3.6, 60 ] ], 40 ), glassMat() ).castShadow = false;
		put( g, lathe( [ [ 0, 2 ], [ 5.2, 2 ], [ 5.2, 10 ], [ 0, 10 ] ], 32 ), plastic( 0x3a404a, 0.6 ) );
		put( g, lathe( [ [ 0, 10 ], [ 5.1, 10 ], [ 5.1, 50 ], [ 0, 50 ] ], 32 ), soft( new THREE.MeshPhysicalMaterial( { color: 0xd9eef5, transparent: true, opacity: 0.35, roughness: 0.1 } ) ) );
		put( g, lathe( [ [ 0, 58 ], [ 4.1, 58 ], [ 4.1, 63.4 ], [ 0, 63.4 ] ], 32 ), new THREE.MeshStandardMaterial( { color: 0xc9ccd0, metalness: 1, roughness: 0.3 } ) );
		g.position.set( p.x, p.y, p.z );
		group.add( g );
	}

	/** Alcohol pads standing in the pen station's slot. */
	function addSwabs( p, group ) {
		var side = plastic( 0xe8ecf1, 0.45 );
		var face = soft( new THREE.MeshPhysicalMaterial( { color: 0xd8d8d8, roughness: 0.38, map: drawn( 512, 512, function ( c ) {
			c.fillStyle = '#f6f8fb'; c.fillRect( 0, 0, 512, 512 );
			c.fillStyle = '#1b5fa8'; c.fillRect( 0, 50, 512, 150 );
			c.fillStyle = '#fff'; c.textAlign = 'center'; c.font = '800 62px Arial';
			c.fillText( 'ALCOHOL', 256, 116 ); c.fillText( 'PREP PAD', 256, 180 );
		} ) } ) );
		var geo = new THREE.BoxGeometry( 50, 50, 1.1 );
		for ( var i = 0; i < 8; i++ ) {
			put( group, geo, [ side, side, side, side, face, side ], p.x + Math.sin( i * 5 ) * 0.5, p.y + 25.2 + Math.sin( i * 3 ) * 0.8, p.z - 4.6 + i * 1.32 ).rotation.x = -0.03;
		}
	}

	/** Shows what the case is for: a sample of everything it holds. */
	function addContents( slots, group ) {
		var of = function ( type ) { return slots.filter( function ( s ) { return s.type === type; } ); };
		addVials( of( 's' ).concat( of( 'l' ), of( 'x' ) ), group );
		of( 'pen' ).concat( of( 'up' ) ).forEach( function ( p, i ) { addPen( p, i, group ); } );
		of( 'cart' ).forEach( function ( p ) { addCartridge( p, group ); } );
		of( 'swab' ).forEach( function ( p ) { addSwabs( p, group ); } );
		addNeedles( of( 'ndl' ), group );
		addPads( of( 'pad' ), group );
		addBatteries( of( 'aa' ), 7.05, 50.5, 0xb87333, group );
		addBatteries( of( 'aaa' ), 5.1, 44.5, 0x1f6fb8, group );
		addCards( of( 'sd' ), 24, 32, 2.1, [ [ '#1d2a44', '128GB' ], [ '#a32222', '64GB' ], [ '#22252b', '256GB' ] ], group );
		addCards( of( 'msd' ), 11, 15, 1, [ [ '#22252b', '64' ], [ '#a32222', '32' ] ], group );
		of( 'wide' ).forEach( function ( p ) { addPouches( p, true, group ); } );
		of( 'narrow' ).forEach( function ( p ) { addPouches( p, false, group ); } );
		of( 'tray' ).forEach( function ( p ) { addTray( p, group ); } );
		of( 'pocket' ).forEach( function ( p ) { addSticks( p, group ); } );
		addSmallParts( of( 'bin' ), group );
	}

	/** Wrapped syringes or needles standing in a cup. */
	function addPouches( p, big, group ) {
		var film = new THREE.MeshPhysicalMaterial( { color: 0xf4f6f8, transparent: true, opacity: 0.13, roughness: 0.2, side: THREE.DoubleSide, depthWrite: false } );
		var paper = soft( new THREE.MeshStandardMaterial( { color: 0xe6e8ea, roughness: 0.75 } ) );
		var w = big ? 30 : 21, h = big ? 128 : 92, n = big ? 6 : 5;
		var ticks = drawn( 64, 512, function ( c ) { c.fillStyle = '#f7f8f9'; c.fillRect( 0, 0, 64, 512 ); c.fillStyle = '#1a1d22'; for ( var i = 0; i < 21; i++ ) { c.fillRect( 14, 20 + i * 23, i % 5 ? 18 : 34, 5 ); } } );
		for ( var i = 0; i < n; i++ ) {
			var g = new THREE.Group();
			put( g, new THREE.BoxGeometry( w, h, 0.5 ), paper, 0, h / 2, -4.4 );
			var f = new THREE.Mesh( new THREE.BoxGeometry( w - 4, h - 12, 7.5 ), film ); f.position.set( 0, h / 2, 0 ); f.renderOrder = 3; g.add( f );
			if ( big ) {
				put( g, lathe( [ [ 0, 26 ], [ 3.4, 26 ], [ 3.4, 84 ], [ 0, 84 ] ], 24 ), new THREE.MeshStandardMaterial( { map: ticks, roughness: 0.3 } ) );
				put( g, lathe( [ [ 0, 84 ], [ 2.6, 84 ], [ 3.6, 86 ], [ 3.2, 114 ], [ 0, 115 ] ], 24 ), plastic( 0xf07a1c, 0.35 ) );
				put( g, lathe( [ [ 0, 8 ], [ 4.6, 8 ], [ 4.6, 10 ], [ 1.6, 10 ], [ 1.6, 26 ], [ 5.6, 26 ], [ 5.6, 28 ], [ 0, 28 ] ], 24 ), plastic( 0xf07a1c, 0.35 ) );
			} else {
				put( g, lathe( [ [ 0, 20 ], [ 2.6, 20 ], [ 2.2, 66 ], [ 0, 67 ] ], 24 ), plastic( 0xe9ebee, 0.25 ) );
				put( g, lathe( [ [ 0, 64 ], [ 3, 64 ], [ 3.6, 80 ], [ 0, 80 ] ], 24 ), plastic( 0x7a55c0, 0.35 ) );
			}
			var a = ( i + 0.5 ) / n - 0.5;
			g.position.set( p.x + Math.sin( i * 4.1 ) * ( p.w - w - 3 ) * 0.42, p.y + 0.4, p.z + a * ( p.d - 14 ) );
			g.rotation.set( -0.05, 0, Math.sin( i * 4.1 ) * -0.03 );
			group.add( g );
		}
	}

	/** Alcohol pads standing in the front tray, and a wrapped needle lying beside them when there's room. */
	function addTray( p, group ) {
		var side = plastic( 0xe8ecf1, 0.45 );
		var top = soft( new THREE.MeshPhysicalMaterial( { color: 0xd8d8d8, roughness: 0.38, map: drawn( 512, 512, function ( c ) {
			c.fillStyle = '#f6f8fb'; c.fillRect( 0, 0, 512, 512 ); c.fillStyle = '#1b5fa8'; c.fillRect( 0, 120, 512, 150 );
			c.fillStyle = '#fff'; c.textAlign = 'center'; c.font = '800 62px Arial'; c.fillText( 'ALCOHOL', 256, 186 ); c.fillText( 'PREP PAD', 256, 250 );
			c.fillStyle = '#1b5fa8'; c.font = '600 34px Arial'; c.fillText( '70% Isopropyl', 256, 340 );
		} ) } ) );
		var geo = new THREE.BoxGeometry( 50, 50, 1.1 ), x = p.w > 80 ? p.x + p.w / 2 - 31 : p.x;
		for ( var i = 0; i < 7; i++ ) { var o = put( group, geo, [ side, side, side, side, top, side ], x + Math.sin( i * 5 ) * 0.8, p.y + 24.4, p.z - 5 + i * 1.7 ); o.rotation.x = -0.26; }
		if ( p.w > 118 ) {
			var g = new THREE.Group();
			put( g, new THREE.BoxGeometry( 60, 0.5, 20 ), soft( new THREE.MeshStandardMaterial( { color: 0xe6e8ea, roughness: 0.75 } ) ), 0, 0.4, 0 );
			var b = put( g, lathe( [ [ 0, -22 ], [ 2.4, -22 ], [ 2.4, 8 ], [ 3.6, 9 ], [ 3.6, 22 ], [ 0, 22 ] ], 24 ), plastic( 0x7a55c0, 0.35 ), 0, 4.4, 0 ); b.rotation.z = Math.PI / 2;
			g.position.set( p.x - p.w / 2 + 38, p.y, p.z ); group.add( g );
		}
	}

	function addVials( slots, group ) {
		var glass = glassMat();
		var alu = new THREE.MeshStandardMaterial( { color: 0xc9ccd0, metalness: 1, roughness: 0.32 } );
		var paper = new THREE.MeshStandardMaterial( { color: 0xffffff, roughness: 0.7 } );
		var kinds = {
			s: { r: 7.9, h: 28, neck: 4.6, top: 36.5, cap: 6.6, color: 0xec008c, fill: 0xffffff, fh: 7, lab: [ 7, 25 ] },
			l: { r: 11.3, h: 37, neck: 6, top: 48.5, cap: 10, color: 0x00aeef, fill: 0xdff1f7, fh: 26, lab: [ 9, 33 ] },
			x: { r: 18.2, h: 50, neck: 9, top: 64, cap: 14.5, color: 0x1f9d55, fill: 0xdff1f7, fh: 40, lab: [ 9, 41 ] }
		};
		Object.keys( kinds ).forEach( function ( k ) {
			var v = kinds[ k ], g = new THREE.Group();
			g.add( new THREE.Mesh( lathe( [ [ 0, 0.2 ], [ v.r - 1, 0.2 ], [ v.r, 1.2 ], [ v.r, v.h - 3 ], [ v.r - 1.4, v.h - 0.6 ], [ v.neck, v.h + 1.6 ], [ v.neck, v.top - 5 ] ] ), glass ) );
			g.add( new THREE.Mesh( lathe( [ [ 0, 0.8 ], [ v.r - 1, 0.8 ], [ v.r - 1, v.fh ], [ 0, v.fh + 0.5 ] ] ), soft( new THREE.MeshStandardMaterial( { color: v.fill, roughness: 0.6 } ) ) ) );
			var c = new THREE.CanvasTexture( labelArt( k ) ); c.colorSpace = THREE.SRGBColorSpace; c.anisotropy = 8;
			var lab = new THREE.Mesh( new THREE.CylinderGeometry( v.r + 0.12, v.r + 0.12, v.lab[ 1 ] - v.lab[ 0 ], 40, 1, true ), soft( new THREE.MeshStandardMaterial( { map: c, color: 0xe4e2de, roughness: 0.5, side: THREE.DoubleSide } ) ) );
			lab.position.y = ( v.lab[ 0 ] + v.lab[ 1 ] ) / 2; lab.rotation.y = Math.PI; g.add( lab );
			g.add( new THREE.Mesh( lathe( [ [ v.neck, v.top - 6 ], [ v.cap, v.top - 6 ], [ v.cap, v.top - 1.6 ], [ 0, v.top - 1.6 ] ] ), alu ) );
			g.add( new THREE.Mesh( lathe( [ [ v.cap - 0.2, v.top - 1.8 ], [ v.cap + 0.2, v.top - 1.4 ], [ v.cap + 0.2, v.top - 0.4 ], [ v.cap - 0.6, v.top ], [ 0, v.top ] ] ), soft( new THREE.MeshPhysicalMaterial( { color: new THREE.Color( v.color ).multiplyScalar( 0.62 ), roughness: 0.36 } ) ) ) );
			g.traverse( function ( o ) { if ( o.isMesh ) { o.castShadow = o.material !== glass; o.receiveShadow = true; } } );
			slots.filter( function ( p ) { return p.type === k; } ).forEach( function ( p ) { var i = g.clone(); i.position.set( p.x, p.y, p.z ); i.rotation.y = Math.sin( p.x * 12.9 + p.z * 7.7 ) * 0.5; i.position.x += Math.sin( p.x * 3 + p.z ) * 0.25; group.add( i ); } );
		} );
	}

	function labelArt( k ) {
		var c = document.createElement( 'canvas' ); c.width = 1024; c.height = 420; var g = c.getContext( '2d' );
		g.fillStyle = '#fff'; g.fillRect( 0, 0, 1024, 420 );
		var name = { s: '3 mL', l: '10 mL', x: '30 mL' }[ k ];
		g.fillStyle = { s: '#ec008c', l: '#00aeef', x: '#1f9d55' }[ k ]; g.fillRect( 0, 0, 1024, 60 ); g.fillRect( 0, 390, 1024, 30 );
		g.fillStyle = '#14161f'; g.textAlign = 'center'; g.font = '800 92px Arial'; g.fillText( name, 512, 200 ); g.fillText( name, 40, 200 );
		g.font = '600 44px Arial'; g.fillText( 'SAMPLE', 512, 280 ); return c;
	}

	function build3d() {
		renderer = new THREE.WebGLRenderer( { antialias: false, alpha: true, premultipliedAlpha: true, preserveDrawingBuffer: true } );
		renderer.setPixelRatio( Math.min( window.devicePixelRatio || 1, 2 ) );
		renderer.toneMapping = THREE.NoToneMapping;
		renderer.outputColorSpace = THREE.SRGBColorSpace;
		renderer.shadowMap.enabled = true;
		renderer.shadowMap.type = THREE.PCFShadowMap;
		renderer.domElement.className = 'yp-print-3d__canvas';
		canvasWrap.appendChild( renderer.domElement );

		scene = new THREE.Scene();
		// The desk photo sits behind a see-through canvas; the floor only draws the case's shadow on it.
		canvasWrap.style.background = 'center / cover url("' + String( cfg.photo ).replace( /"/g, '%22' ) + '")';

		// A room like the photo: window on the left, white ceiling, navy wall, oak desk. Values above 1 are light sources.
		var rs = new THREE.Scene();
		var glow = function ( w, h, x, y, z, r, g, b ) { var c = new THREE.Color(); c.setRGB( r, g, b ); var m = new THREE.Mesh( new THREE.PlaneGeometry( w, h ), new THREE.MeshBasicMaterial( { color: c, side: THREE.DoubleSide } ) ); m.position.set( x, y, z ); m.lookAt( 0, 0, 0 ); rs.add( m ); };
		var wall = function ( r, g, b ) { var c = new THREE.Color(); c.setRGB( r, g, b ); return new THREE.MeshBasicMaterial( { color: c, side: THREE.BackSide } ); };
		rs.add( new THREE.Mesh( new THREE.BoxGeometry( 100, 60, 100 ), [ wall( 0.35, 0.35, 0.37 ), wall( 0.3, 0.32, 0.36 ), wall( 0.75, 0.74, 0.72 ), wall( 0.34, 0.24, 0.15 ), wall( 0.42, 0.41, 0.4 ), wall( 0.03, 0.045, 0.09 ) ] ) );
		for ( var wy = 0; wy < 3; wy++ ) { for ( var wx = 0; wx < 3; wx++ ) { glow( 9, 9, -47, 2 + wy * 10, -22 + wx * 14, 9, 9.4, 10 ); } }
		glow( 34, 10, 6, 28, 20, 4.2, 4, 3.7 );
		glow( 14, 30, 47, 6, 24, 1.5, 1.45, 1.4 );
		var pm = new THREE.PMREMGenerator( renderer );
		scene.environment = pm.fromScene( rs, 0.008 ).texture;
		key = new THREE.DirectionalLight( 0xfff4e6, 1 );
		dome = new THREE.DirectionalLight( 0xffffff, 1 );
		[ key, dome ].forEach( function ( l ) {
			l.castShadow = true; l.shadow.mapSize.set( 2048, 2048 ); l.shadow.bias = -0.0003; l.shadow.normalBias = 0.12; l.shadow.radius = 1;
			scene.add( l ); scene.add( l.target );
		} );
		scene.add( new THREE.HemisphereLight( 0xdfe6f2, 0xb98a5c, 0.16 ) );


		var floor = new THREE.Mesh( new THREE.PlaneGeometry( 3000, 3000 ), new THREE.ShadowMaterial( { color: 0x1a0d04, opacity: 0.7 } ) );
		floor.rotation.x = -Math.PI / 2;
		floor.receiveShadow = true;
		scene.add( floor );

		camera = new THREE.PerspectiveCamera( 28, 1, 5, 5000 );
		rootGroup = new THREE.Group();
		bodyGroup = new THREE.Group();
		lidPivot = new THREE.Group();
		vialGroup = new THREE.Group();
		rootGroup.add( bodyGroup, lidPivot, vialGroup );
		scene.add( rootGroup );
		makeTextures();
		bindDrag();
		new ResizeObserver( resize ).observe( canvasWrap );
		resize();
	}

	/* ---------- The case ---------- */

	var STEEL = null;
	var meshes = [];

	/** Which color choice a piece takes. The nameplate's back is the base's color, a photo's back the lid's. */
	function colorOf( part ) {
		return picks[ { nameplate: 'base', photoback: 'lid' }[ part ] || part ] || { name: '', hex: '#cccccc', finish: 'solid' };
	}

	function materials( p ) {
		if ( 'screw' === p.part ) {
			STEEL = STEEL || new THREE.MeshStandardMaterial( { color: 0x9a9da2, metalness: 1, roughness: 0.3 } );
			return STEEL;
		}
		var f = colorOf( p.part );
		return [ filamentMaterial( f, UPS[ p.up ] ), plateMaterial( f, plate, UPS[ p.up ] ) ];
	}

	function dispose( material ) {
		( Array.isArray( material ) ? material : [ material ] ).forEach( function ( m ) {
			if ( m !== STEEL ) {
				m.dispose();
			}
		} );
	}

	/* The photo tile in the lid's frame, with real height steps so the light catches its layers. */
	var photoTile = null;

	function dropTile() {
		if ( photoTile ) {
			photoTile.parent.remove( photoTile );
			photoTile.geometry.dispose();
			photoTile.material.map.dispose();
			photoTile.material.dispose();
			photoTile = null;
		}
	}

	/** t = { picture, heights, nx, ny } from yeffovault-photo.js plus where it goes: { w, h, top } in mm. */
	function tile( t ) {
		dropTile();
		var step = Math.max( 0.3, Math.max( t.w, t.h ) / 350 );
		var nx = Math.round( t.w / step ), nz = Math.round( t.h / step );
		var pos = [], uv = [], index = [];
		for ( var j = 0; j <= nz; j++ ) {
			for ( var i = 0; i <= nx; i++ ) {
				var u = i / nx, v = j / nz;
				var level = t.heights[ Math.min( t.ny - 1, Math.floor( v * t.ny ) ) * t.nx + Math.min( t.nx - 1, Math.floor( u * t.nx ) ) ];
				pos.push( ( u - 0.5 ) * t.w, t.top - ( 21 - level ) * 0.08, ( v - 0.5 ) * t.h );
				uv.push( u, 1 - v );
				if ( i && j ) {
					var a = j * ( nx + 1 ) + i;
					index.push( a - nx - 2, a - 1, a - nx - 1, a - 1, a, a - nx - 1 );
				}
			}
		}
		var g = new THREE.BufferGeometry();
		g.setAttribute( 'position', new THREE.BufferAttribute( new Float32Array( pos ), 3 ) );
		g.setAttribute( 'uv', new THREE.BufferAttribute( new Float32Array( uv ), 2 ) );
		g.setIndex( index );
		g.computeVertexNormals();
		var map = new THREE.CanvasTexture( t.picture );
		map.colorSpace = THREE.SRGBColorSpace;
		map.anisotropy = 8;
		photoTile = new THREE.Mesh( g, new THREE.MeshPhysicalMaterial( { map: map, roughness: 0.45 } ) );
		photoTile.receiveShadow = true;
		photoTile.position.set( 0, -lidPivot.position.y, -lidPivot.position.z );
		lidPivot.add( photoTile );
		dirty++;
	}

	function model( m ) {
		dropTile();
		meshes.forEach( function ( mesh ) {
			mesh.parent.remove( mesh );
			mesh.geometry.dispose();
			dispose( mesh.material );
		} );
		vialGroup.traverse( function ( o ) {
			if ( o.geometry ) {
				o.geometry.dispose();
			}
		} );
		vialGroup.clear();
		lidPivot.position.set( 0, m.hinge.y, m.hinge.z );
		meshes = m.parts.map( function ( p ) {
			var g = new THREE.BufferGeometry();
			g.setAttribute( 'position', new THREE.BufferAttribute( p.pos, 3 ) );
			g.setAttribute( 'normal', new THREE.BufferAttribute( p.nrm, 3 ) );
			g.setIndex( new THREE.BufferAttribute( p.index, 1 ) );
			// Flat mapping in mm for the plate patterns and sparkle.
			var uv = new Float32Array( p.pos.length / 3 * 2 );
			for ( var i = 0; i < uv.length / 2; i++ ) {
				var nx = Math.abs( p.nrm[ i * 3 ] ), ny = Math.abs( p.nrm[ i * 3 + 1 ] ), nz = Math.abs( p.nrm[ i * 3 + 2 ] );
				var up = ny >= nx && ny >= nz;
				uv[ i * 2 ] = up || nz > nx ? p.pos[ i * 3 ] : p.pos[ i * 3 + 2 ];
				uv[ i * 2 + 1 ] = up ? p.pos[ i * 3 + 2 ] : p.pos[ i * 3 + 1 ];
			}
			g.setAttribute( 'uv', new THREE.BufferAttribute( uv, 2 ) );
			addRainbow( g );
			if ( 'screw' !== p.part ) {
				g.addGroup( 0, p.plate, 1 );
				g.addGroup( p.plate, p.index.length - p.plate, 0 );
			}
			var mesh = new THREE.Mesh( g, materials( p ) );
			mesh.castShadow = mesh.receiveShadow = true;
			mesh.userData = { part: p.part, up: p.up };
			if ( p.lid ) {
				mesh.position.set( 0, -m.hinge.y, -m.hinge.z );
				lidPivot.add( mesh );
			} else {
				bodyGroup.add( mesh );
			}
			return mesh;
		} );
		addContents( m.slots, vialGroup );
		dims = { W: m.size.w, D: m.size.d, H: m.hinge.y, T: m.size.h - m.hinge.y, stand: !! m.stand, sign: !! m.sign, open: !! m.open }; // open: nothing covers what's inside
		frame();
		dirty++;
	}

	function recolor() {
		meshes.forEach( function ( mesh ) {
			dispose( mesh.material );
			mesh.material = materials( mesh.userData );
		} );
		dirty++;
	}

	/* ---------- Camera, drag, open / close ---------- */

	// Where a stacking bin or a YeffoScan stand is looked at from: [ around, up ].
	var BIN_VIEWS = { front: [ -0.55, 0.42 ], side: [ -1.2, 0.26 ], back: [ 2.6, 0.42 ], sign: [ -0.36, 0.2 ], turned: [ -1.05, 0.26 ], behind: [ 2.7, 0.3 ], over: [ -0.3, 0.86 ] };

	function frame() {
		if ( ! dims ) {
			return;
		}
		if ( dims.stand ) {
			// The pen station: no lid, but full pens stand well above it.
			dist = Math.max( Math.hypot( dims.W, dims.D ) * 1.3 / ( camera.aspect || 1.16 ), 235 ) / ( 2 * Math.tan( 14 * Math.PI / 180 ) ) + dims.D * 0.4;
			target.set( 0, 68, 0 );
			return;
		}
		if ( dims.sign ) {
			dist = Math.max( Math.hypot( dims.W, dims.D ) * 1.3 / ( camera.aspect || 1.16 ), dims.H * 1.62 ) / ( 2 * Math.tan( 14 * Math.PI / 180 ) ) + dims.D * 0.3;
			target.set( 0, dims.H * 0.46, 0 );
			return;
		}
		var open = 'open' === state.view;
		// Fit the case's round-about size into the shorter side of the picture.
		var across = Math.hypot( dims.W, dims.D * ( open ? 1.2 : 1 ) );
		var tall = open ? dims.H + dims.D * 0.95 : dims.H + dims.T + dims.D * 0.55;
		var aspect = camera.aspect || 1.16;
		dist = Math.max( across * 1.32 / aspect, tall * 1.55 ) * ( open ? 1.1 : dims.open ? 0.88 : 1 ) / ( 2 * Math.tan( 14 * Math.PI / 180 ) ) + dims.D * 0.4;
		target.set( 0, open ? dims.H * 0.75 + dims.D * 0.16 : ( dims.H + dims.T ) * 0.5, open ? -dims.D * 0.2 : 0 );
	}

	function view( name ) {
		state.view = name;
		lidTarget = 'open' === name ? OPEN : 0;
		flipTarget = 'bottom' === name ? Math.PI : 0;
		el = 'open' === name ? 0.62 : 'top' === name ? 0.95 : 0.5;
		if ( 'top' === name ) {
			az = -0.12;
		} else if ( BIN_VIEWS[ name ] ) {
			az = BIN_VIEWS[ name ][ 0 ];
			el = BIN_VIEWS[ name ][ 1 ];
		}
		frame();
	}

	function resize() {
		var w = canvasWrap.clientWidth, h = canvasWrap.clientHeight;
		if ( w && h ) {
			renderer.setSize( w, h, false );
			camera.aspect = w / h;
			camera.updateProjectionMatrix();
			frame();
		}
	}

	function bindDrag() {
		var c = renderer.domElement, drag = null;
		c.addEventListener( 'pointerdown', function ( e ) {
			drag = { x: e.clientX, y: e.clientY, az: az, el: el };
			c.setPointerCapture( e.pointerId );
		} );
		c.addEventListener( 'pointermove', function ( e ) {
			if ( drag ) {
				az = drag.az - ( e.clientX - drag.x ) * 0.008;
				el = Math.min( 1.45, Math.max( 0.12, drag.el + ( e.clientY - drag.y ) * 0.006 ) );
			}
		} );
		[ 'pointerup', 'pointercancel' ].forEach( function ( type ) {
			c.addEventListener( type, function () { drag = null; } );
		} );
	}

	function pose() {
		lidPivot.rotation.x = lidAngle;
		// Turned over around its middle, resting on its lid.
		var h = dims ? ( dims.H + dims.T ) / 2 : 0;
		rootGroup.rotation.x = flip;
		rootGroup.position.set( 0, h * ( 1 - Math.cos( flip ) ), -h * Math.sin( flip ) );
		// Loose vials would fall out of an upturned case, and a shut lid hides them.
		vialGroup.visible = state.vials && ( lidAngle < -0.35 || dims && dims.open );
		camera.position.set( target.x + dist * Math.cos( el ) * Math.sin( az ), target.y + dist * Math.sin( el ), target.z + dist * Math.cos( el ) * Math.cos( az ) );
		camera.lookAt( target );
	}

	var last = 0;
	function tick( now ) {
		if ( ! state.running ) {
			return;
		}
		var dt = Math.min( 0.05, ( now - ( last || now ) ) / 1000 );
		last = now;
		// Open only once upright; turn over only once shut.
		var lidGoal = flip > 0.02 ? 0 : lidTarget;
		lidAngle += ( lidGoal - lidAngle ) * Math.min( 1, dt * 6 );
		if ( Math.abs( lidGoal - lidAngle ) < 0.002 ) {
			lidAngle = lidGoal;
		}
		if ( ! flipTarget || lidAngle > -0.05 ) {
			flip += ( flipTarget - flip ) * Math.min( 1, dt * 5 );
			if ( Math.abs( flipTarget - flip ) < 0.002 ) {
				flip = flipTarget;
			}
		}
		pose();
		draw3d();
		window.requestAnimationFrame( tick );
	}

	build3d();

	return {
		model: model,
		tile: tile,
		/** { part: { name, hex, finish } } */
		colors: function ( next ) {
			picks = next;
			recolor();
		},
		plate: function ( name ) {
			plate = name || 'standard';
			recolor();
		},
		view: view,
		vials: function ( on ) {
			state.vials = on;
			dirty++;
		},
		resume: function () {
			resize();
			if ( ! state.running ) {
				state.running = true;
				last = 0;
				window.requestAnimationFrame( tick );
			}
		},
		pause: function () { state.running = false; },
		/** Every light sample at once, at a set angle: for still pictures. */
		snapshot: function ( o ) {
			state.running = false;
			view( o.view || 'open' );
			lidAngle = lidTarget;
			flip = flipTarget;
			az = undefined === o.az ? az : o.az;
			el = undefined === o.el ? el : o.el;
			dist *= o.zoom || 1;
			pose();
			frames = o.frames || frames;
			for ( var i = 0; i < frames; i++ ) {
				draw3d();
			}
		}
	};
	}
}() );
