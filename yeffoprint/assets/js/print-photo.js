/**
 * A YeffoVault's photo lid (yeffoprint-core's class-vault-photo.php): choose a
 * photo, move and zoom it inside the window its lid will have, and hand it to
 * print-product.js (price, Add to Cart) and print-vault.js (the live case)
 * through root.ypVaultPhoto(). Says 'yp:vault-photo' whenever it changes.
 */

( function () {
	'use strict';

	var root = document.getElementById( 'yp-print' );
	var box = root && root.querySelector( '[data-yp-addon="photo"]' );
	var cfg = window.yeffoprintVault;
	if ( ! box || ! cfg || ! root.ypVaultCase ) {
		return;
	}

	var form = root.querySelector( '[data-yp-print-form]' );
	var toggle = box.querySelector( '[data-yp-addon-toggle]' );
	var body = box.querySelector( '[data-yp-addon-body]' );
	var fileInput = box.querySelector( '[data-yp-photo-file]' );
	var label = box.querySelector( '[data-yp-photo-label]' );
	var place = box.querySelector( '[data-yp-photo-place]' );
	var canvas = box.querySelector( '[data-yp-photo-crop]' );
	var zoomInput = box.querySelector( '[data-yp-photo-zoom]' );
	var zoomOut = box.querySelector( '[data-yp-photo-zoom-out]' );
	var hint = box.querySelector( '[data-yp-photo-hint]' );
	var MAX_SIDE = 4000;
	var MAX_BYTES = 9 * 1024 * 1024;

	var tools = null;
	var area = null;       // The window for the picked size, null when there is none.
	var areaFor = '';      // The size it was worked out for.
	var photo = null;      // { img, id, url }
	var view = { zoom: 100, x: 50, y: 50 };
	var uploading = false;
	var chosen = 0;

	/** Null while the box isn't ticked. */
	root.ypVaultPhoto = function () {
		if ( ! toggle.checked || box.hidden ) {
			return null;
		}
		return {
			price: parseFloat( toggle.getAttribute( 'data-price' ) ) || 0,
			small: !! areaFor && ! area,
			area: area,
			img: photo ? photo.img : null,
			id: photo ? photo.id : 0,
			url: photo ? photo.url : '',
			uploading: uploading,
			view: { zoom: view.zoom, x: Math.round( view.x * 10 ) / 10, y: Math.round( view.y * 10 ) / 10 }
		};
	};

	function changed() {
		render();
		root.dispatchEvent( new Event( 'yp:vault-photo' ) );
	}

	function render() {
		var ready = !! ( photo && area && tools );
		place.hidden = ! ready;
		hint.textContent = '';
		if ( areaFor && ! area ) {
			hint.textContent = 'This case is too small for a photo lid. Add more slots and it will fit.';
		} else if ( ready ) {
			var w = canvas.clientWidth || 320;
			var h = Math.round( w * area.h / area.w );
			var dpr = Math.min( 2, window.devicePixelRatio || 1 );
			canvas.style.aspectRatio = area.w + ' / ' + area.h;
			canvas.width = Math.round( w * dpr );
			canvas.height = Math.round( h * dpr );
			tools.draw( canvas, photo.img, area, view );
			if ( tools.crop( photo.img, area, view ).perMm < 5 ) {
				hint.textContent = 'This part of the photo is small, so it may print soft. Zoom out or use a bigger photo for more detail.';
			}
		}
		hint.classList.toggle( 'is-warning', !! hint.textContent );
		zoomOut.textContent = view.zoom + '%';
	}

	/** Works out the window for the picked size, then tells the others. */
	function measure() {
		if ( ! toggle.checked ) {
			changed();
			return;
		}
		var pick = root.ypVaultCase();
		var key = JSON.stringify( pick );
		import( cfg.photoTools ).then( function ( mod ) {
			tools = mod;
			return tools.area( cfg.style, pick );
		} ).then( function ( a ) {
			if ( key === JSON.stringify( root.ypVaultCase() ) ) {
				area = a;
				areaFor = key;
				changed();
			}
		} ).catch( function () {
			hint.textContent = 'The photo tool didn’t load. Please refresh the page and try again.';
			hint.classList.add( 'is-warning' );
		} );
	}

	/* ---------- The photo ---------- */

	function open( blob ) {
		return new Promise( function ( resolve, reject ) {
			var img = new Image();
			img.onload = function () { resolve( img ); };
			img.onerror = function () { reject( new Error( 'We can’t open that file. Use a JPG or PNG photo.' ) ); };
			img.src = URL.createObjectURL( blob );
		} );
	}

	/** Phone photos can be bigger than an upload may be; past this size the print doesn't gain anything. */
	function fit( file, img ) {
		var side = Math.max( img.naturalWidth, img.naturalHeight );
		if ( file.size <= MAX_BYTES && side <= MAX_SIDE && /^image\/(jpeg|png)$/.test( file.type ) ) {
			return Promise.resolve( file );
		}
		var k = Math.min( 1, MAX_SIDE / side );
		var c = document.createElement( 'canvas' );
		c.width = Math.round( img.naturalWidth * k );
		c.height = Math.round( img.naturalHeight * k );
		var g = c.getContext( '2d' );
		g.fillStyle = '#fff';
		g.fillRect( 0, 0, c.width, c.height );
		g.drawImage( img, 0, 0, c.width, c.height );
		return new Promise( function ( resolve, reject ) {
			c.toBlob( function ( blob ) {
				if ( blob ) {
					resolve( new File( [ blob ], file.name.replace( /\.[^.]*$/, '' ) + '.jpg', { type: 'image/jpeg' } ) );
				} else {
					reject( new Error( 'That photo is too big for this browser. Try a smaller one.' ) );
				}
			}, 'image/jpeg', 0.92 );
		} );
	}

	function send( file ) {
		var data = new FormData();
		data.append( 'files[]', file );
		return fetch( window.yeffoprintPrint.restUrl + 'custom-orders/uploads', {
			method: 'POST',
			headers: { 'X-WP-Nonce': window.yeffoprintPrint.nonce },
			body: data
		} ).then( function ( response ) {
			return response.json();
		} ).then( function ( json ) {
			var up = json && json.files && json.files[ 0 ];
			if ( ! up || ! up.success ) {
				throw new Error( ( up && up.message ) || ( json && json.message ) || 'That photo didn’t upload. Please try again.' );
			}
			return up;
		} );
	}

	fileInput.addEventListener( 'change', function () {
		var file = fileInput.files && fileInput.files[ 0 ];
		var mine = ++chosen;
		if ( ! file ) {
			return; // They closed the file window: keep the photo they had.
		}
		if ( photo ) {
			URL.revokeObjectURL( photo.img.src );
		}
		photo = null;
		uploading = true;
		view = { zoom: 100, x: 50, y: 50 };
		zoomInput.value = 100;
		box.classList.remove( 'is-error' );
		label.textContent = 'Uploading ' + file.name + '…';
		changed();
		open( file ).then( function ( img ) {
			if ( mine !== chosen ) {
				return null;
			}
			photo = { img: img, id: 0, url: '' };
			changed();
			return fit( file, img ).then( send );
		} ).then( function ( up ) {
			if ( up && mine === chosen ) {
				photo.id = up.id;
				photo.url = up.url;
				label.textContent = '✓ ' + file.name + ' (tap to change)';
			}
		} ).catch( function ( error ) {
			if ( mine === chosen ) {
				photo = null;
				label.textContent = error instanceof TypeError ? 'Couldn’t upload. Please try again.' : error.message;
				box.classList.add( 'is-error' );
			}
		} ).then( function () {
			if ( mine === chosen ) {
				uploading = false;
				fileInput.value = ''; // So the same file can be chosen again.
				changed();
			}
		} );
	} );

	/* ---------- Move and zoom ---------- */

	/** Moves the picture by this much of the window's width and height. */
	function move( dx, dy ) {
		var c = tools.crop( photo.img, area, view );
		var spareX = photo.img.naturalWidth - c.w;
		var spareY = photo.img.naturalHeight - c.h;
		var clamp = function ( n ) { return Math.max( 0, Math.min( 100, n ) ); };
		view.x = spareX > 0.5 ? clamp( view.x - dx * area.w * c.perMm / spareX * 100 ) : 50;
		view.y = spareY > 0.5 ? clamp( view.y - dy * area.h * c.perMm / spareY * 100 ) : 50;
		changed();
	}

	var drag = null;
	canvas.addEventListener( 'pointerdown', function ( e ) {
		drag = { x: e.clientX, y: e.clientY };
		canvas.setPointerCapture( e.pointerId );
	} );
	canvas.addEventListener( 'pointermove', function ( e ) {
		if ( drag ) {
			move( ( e.clientX - drag.x ) / canvas.clientWidth, ( e.clientY - drag.y ) / canvas.clientHeight );
			drag = { x: e.clientX, y: e.clientY };
		}
	} );
	[ 'pointerup', 'pointercancel' ].forEach( function ( type ) {
		canvas.addEventListener( type, function () { drag = null; } );
	} );
	canvas.addEventListener( 'keydown', function ( e ) {
		var step = { ArrowLeft: [ -0.04, 0 ], ArrowRight: [ 0.04, 0 ], ArrowUp: [ 0, -0.04 ], ArrowDown: [ 0, 0.04 ] }[ e.key ];
		if ( step ) {
			e.preventDefault();
			move( step[ 0 ], step[ 1 ] );
		}
	} );
	zoomInput.addEventListener( 'input', function () {
		view.zoom = parseInt( zoomInput.value, 10 ) || 100;
		changed();
	} );

	toggle.addEventListener( 'change', function () {
		body.hidden = ! toggle.checked;
		box.classList.toggle( 'is-on', toggle.checked );
	} );
	form.addEventListener( 'change', function ( e ) {
		if ( e.target !== fileInput && e.target !== zoomInput ) {
			measure();
		}
	} );
	window.addEventListener( 'resize', function () {
		if ( ! place.hidden ) {
			render();
		}
	} );
}() );
