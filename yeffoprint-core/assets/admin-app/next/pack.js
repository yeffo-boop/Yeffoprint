/**
 * Scan-to-pack (`#/pack` under Orders; direct request 2026-12-16,
 * mockups/brand-studio-profit/ 4a-4b).
 *
 * Scan a print run sheet's header barcode ("P<order id>:<MATERIAL>",
 * drawn by label-print.js) with a USB scanner (it types into the box and
 * presses Enter) or the phone camera where the browser can read
 * barcodes, or type an order number. The order's box opens: every label
 * design, other item and the packing slip, for it and the add-ons that
 * ship with it. Scanning a header ticks that order's labels on that
 * material; everything else is a tap. A header from another order shows
 * a warning instead. When it's all ticked: Ship. Or pack short with a
 * note. Data: rest/admin/class-admin-pack-controller.php.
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

	/** "P1188:HOLOGR" | "P1188R1:HOLOGR" (a remake) | "YP-1188" | "1188-R1" -> { id, remake, tag }. */
	function parse( raw ) {
		var text = String( raw || '' ).trim().toUpperCase();
		var m = /^P(\d+)(R\d+)?(?::([A-Z0-9]+))?$/.exec( text );
		if ( m ) {
			return { id: parseInt( m[ 1 ], 10 ), remake: m[ 2 ] || '', tag: m[ 3 ] || '', sheet: true };
		}
		m = /^(?:YP-?)?#?(\d+)(?:-?(R\d+))?$/.exec( text );
		return m ? { id: parseInt( m[ 1 ], 10 ), remake: m[ 2 ] || '', tag: '', sheet: false } : null;
	}

	/** API path of a box: "1188" or "1188-R1". */
	function boxPath( id, remake ) {
		return String( id ) + ( remake ? '-' + remake : '' );
	}

	function beep( ok ) {
		try {
			var ctx = new ( window.AudioContext || window.webkitAudioContext )();
			var o = ctx.createOscillator();
			o.frequency.value = ok ? 880 : 220;
			o.connect( ctx.destination );
			o.start();
			o.stop( ctx.currentTime + ( ok ? 0.08 : 0.3 ) );
		} catch ( e ) {}
	}

	YP.views.pack = function ( viewEl, subId ) {
		var box = null;      // the open box from GET admin/next/pack/{id}
		var checked = {};    // line id -> true
		var warn = '';
		var stream = null;
		var detector = null;
		var saveTimer = null;

		viewEl.innerHTML =
			'<div class="ypn-pk">' +
				'<aside class="ypn-pk__side">' +
					'<section class="ypn-card ypn-pk__scan">' +
						'<h3 class="ypn-card__title">Scan</h3>' +
						'<form data-ypn-pk-form><input type="text" autocomplete="off" inputmode="text" placeholder="Scan a sheet header or type an order number" data-ypn-pk-input aria-label="Scan or type an order number"></form>' +
						'<div class="ypn-pk__cam" data-ypn-pk-cam hidden><video playsinline muted></video></div>' +
						'<button type="button" class="ypn-btn" data-ypn-pk-camera hidden>Use the camera</button>' +
						'<p class="ypn-muted ypn-pk__hint">A USB scanner types into this box. Print runs put a barcode at the right end of each order’s header line.</p>' +
					'</section>' +
					'<section class="ypn-card"><h3 class="ypn-card__title">Packed today</h3><div data-ypn-pk-today><p class="ypn-muted">Loading&hellip;</p></div></section>' +
				'</aside>' +
				'<div class="ypn-pk__main" data-ypn-pk-main></div>' +
			'</div>';

		var input = viewEl.querySelector( '[data-ypn-pk-input]' );
		var main = viewEl.querySelector( '[data-ypn-pk-main]' );
		var camBtn = viewEl.querySelector( '[data-ypn-pk-camera]' );

		if ( 'BarcodeDetector' in window && navigator.mediaDevices && navigator.mediaDevices.getUserMedia ) {
			window.BarcodeDetector.getSupportedFormats().then( function ( formats ) {
				if ( formats.indexOf( 'code_128' ) !== -1 ) {
					camBtn.hidden = false;
				}
			} ).catch( function () {} );
		}

		function loadToday() {
			YP.request( api( 'admin/next/pack' ) ).then( function ( d ) {
				var el = viewEl.querySelector( '[data-ypn-pk-today]' );
				if ( ! el ) {
					return;
				}
				el.innerHTML = d.packed.length ? d.packed.map( function ( p ) {
					return '<a class="ypn-pk__today" href="#/pack/' + p.id + '"><b>' + esc( p.number ) + ' · ' + esc( p.customer ) + '</b><span class="' + ( p.done && ! p.short ? 'ypn-good' : ( p.short ? 'ypn-bad' : 'ypn-muted' ) ) + '">' +
						( p.done ? ( p.short ? 'Packed short' : 'Packed ✓' ) : p.checked + ' checked' ) + '</span></a>';
				} ).join( '' ) : '<p class="ypn-muted">Nothing packed yet today.</p>';
			} ).catch( function () {} );
		}

		function open( id, tag, remake ) {
			return YP.request( api( 'admin/next/pack/' + boxPath( id, remake ) ) ).then( function ( d ) {
				box = d;
				box.path = d.path || String( d.id );
				checked = {};
				d.checked.forEach( function ( k ) { checked[ k ] = true; } );
				warn = '';
				if ( tag ) {
					tick( d.asked, tag, d.remake || '' );
				}
				if ( window.location.hash !== '#/pack/' + box.path ) {
					window.history.replaceState( null, '', '#/pack/' + box.path );
				}
				draw();
			} );
		}

		/** Tick that order's (or remake's) labels on that material. Returns how many. */
		function tick( orderId, tag, remake ) {
			var n = 0;
			box.lines.forEach( function ( l ) {
				if ( 'label' === l.kind && l.order_id === orderId && ( l.remake || '' ) === ( remake || '' ) && ( ! tag || l.tag === tag ) && ! checked[ l.id ] ) {
					checked[ l.id ] = true;
					n++;
				}
			} );
			if ( n ) {
				save( false );
			}
			return n;
		}

		function onScan( raw ) {
			var code = parse( raw );
			if ( ! code ) {
				warn = 'That code isn’t an order. Scan a print run header or type an order number.';
				beep( false );
				draw();
				return;
			}
			var inBox = box && box.orders.some( function ( o ) { return o.id === code.id && ( o.remake || '' ) === code.remake; } );
			if ( box && inBox ) {
				if ( code.sheet ) {
					var n = tick( code.id, code.tag, code.remake );
					warn = n ? '' : 'Already checked.';
				}
				beep( true );
				draw();
				return;
			}
			var left = box ? box.lines.filter( function ( l ) { return ! checked[ l.id ]; } ).length : 0;
			if ( box && code.sheet && left && ! box.done ) {
				// A sheet from another order while this box is half packed.
				YP.request( api( 'admin/next/pack/' + boxPath( code.id, code.remake ) ) ).then( function ( other ) {
					warn = 'That panel is <b>' + esc( other.number ) + '</b> (' + esc( other.customer ) + '), not this box. Put it back on the ' + esc( other.number ) + ' pile. <button type="button" class="ypn-more" data-ypn-pk-switch="' + escAttr( boxPath( code.id, code.remake ) ) + '">Pack ' + esc( other.number ) + ' instead</button>';
					beep( false );
					draw();
				} ).catch( function () {
					warn = 'No order ' + esc( String( code.id ) ) + '.';
					beep( false );
					draw();
				} );
				return;
			}
			open( code.id, code.sheet ? code.tag : '', code.remake ).then( function () { beep( true ); } ).catch( function ( error ) {
				warn = esc( error.message );
				beep( false );
				draw();
			} );
		}

		function save( done, short ) {
			if ( ! box ) {
				return Promise.resolve();
			}
			window.clearTimeout( saveTimer );
			var body = { checked: Object.keys( checked ), done: !! done, short: short || '' };
			var run = function () {
				return YP.request( api( 'admin/next/pack/' + box.path ), {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify( body )
				} ).then( function ( d ) {
					if ( done ) {
						box = d;
						box.path = d.path || String( d.id );
					}
					loadToday();
					return d;
				} );
			};
			if ( done ) {
				return run();
			}
			saveTimer = window.setTimeout( run, 600 );
			return Promise.resolve();
		}

		function draw() {
			if ( ! document.body.contains( viewEl ) ) {
				return;
			}
			if ( ! box ) {
				main.innerHTML = '<section class="ypn-card ypn-pk__empty"><h2>Scan to start packing</h2><p class="ypn-muted">Scan the barcode on any sheet header, or type an order number. Every design, item and add-on for that box shows up here to check off.</p>' + ( warn ? '<div class="ypn-pk__warn">' + warn + '</div>' : '' ) + '</section>';
				return;
			}
			var total = box.lines.length;
			var done = box.lines.filter( function ( l ) { return checked[ l.id ]; } ).length;
			var addons = box.orders.filter( function ( o ) { return o.addon && ! o.remake; } );
			var riding = box.orders.filter( function ( o ) { return o.addon && o.remake; } );
			var sub = [
				box.remake ? 'Remake' : '',
				addons.length ? 'Ships with add-on ' + addons.map( function ( o ) { return esc( o.number ); } ).join( ', ' ) : '',
				riding.length ? 'Remake ' + riding.map( function ( o ) { return esc( o.number ); } ).join( ', ' ) + ' goes in this box' : '',
				esc( box.shipping_method || '' ),
				esc( box.status_label )
			].filter( Boolean ).join( ' · ' );
			main.innerHTML =
				'<section class="ypn-card ypn-pk__box">' +
					'<p class="ypn-pk__kicker">Now packing</p>' +
					'<h2><a href="#/order/' + box.id + '">' + esc( box.number ) + '</a> · ' + esc( box.customer ) + '</h2>' +
					( box.tracking ? '<p class="ypn-good">Shipped · tracking ' + esc( box.tracking ) + '</p>' : '' ) +
					'<p class="ypn-muted">' + sub + '</p>' +
					'<div class="ypn-pk__prog"><i style="width:' + ( total ? done / total * 100 : 0 ) + '%"></i></div>' +
					'<p class="ypn-pk__count"><b>' + done + ' of ' + total + '</b> checked</p>' +
					( warn ? '<div class="ypn-pk__warn">' + warn + '</div>' : '' ) +
					'<div class="ypn-pk__lines">' + box.lines.map( function ( l ) {
						var on = !! checked[ l.id ];
						var order = box.orders.filter( function ( o ) { return o.id === l.order_id; } )[ 0 ];
						return '<button type="button" class="ypn-pk__line' + ( on ? ' is-on' : '' ) + '" data-ypn-pk-line="' + escAttr( l.id ) + '">' +
							'<span class="ypn-pk__ok">' + ( on ? '✓' : '' ) + '</span>' +
							'<span class="ypn-pk__what"><b>' + esc( l.title ) + '</b><small>' + esc( [ order && order.addon && ! l.remake ? 'Add-on ' + order.number : '', l.detail ].filter( Boolean ).join( ' · ' ) ) + '</small></span>' +
							'<span class="ypn-pk__qty">' + ( 'slip' === l.kind || 'note' === l.kind ? '' : l.quantity.toLocaleString() ) + '</span>' +
							'<span class="ypn-pk__how ypn-muted">' + ( on ? ( 'label' === l.kind ? 'Checked' : 'Tapped' ) : ( 'label' === l.kind ? 'Scan or tap' : 'Tap to check' ) ) + '</span>' +
						'</button>';
					} ).join( '' ) + '</div>' +
					( box.done
						? '<p class="' + ( box.short ? 'ypn-bad' : 'ypn-good' ) + ' ypn-pk__state">' + ( box.short ? 'Packed short: ' + esc( box.short ) : 'Packed. Every item checked.' ) + '</p>'
						: '' ) +
					'<div class="ypn-pk__acts">' +
						( done === total
							? '<button type="button" class="ypn-btn ypn-btn--primary" data-ypn-pk-done>' + ( box.shippable ? 'All checked: buy label + ship' : 'All checked' ) + '</button>'
							: '<button type="button" class="ypn-btn" disabled>' + ( total - done ) + ' to go</button>' ) +
						( done < total ? '<button type="button" class="ypn-btn" data-ypn-pk-short>Pack short…</button>' : '' ) +
						'<button type="button" class="ypn-btn" data-ypn-pk-close>Next box</button>' +
					'</div>' +
				'</section>';
		}

		viewEl.addEventListener( 'submit', function ( e ) {
			if ( e.target.hasAttribute( 'data-ypn-pk-form' ) ) {
				e.preventDefault();
				var value = input.value;
				input.value = '';
				if ( value.trim() ) {
					onScan( value );
				}
			}
		} );

		viewEl.addEventListener( 'click', function ( e ) {
			var line = e.target.closest( '[data-ypn-pk-line]' );
			if ( line ) {
				var id = line.getAttribute( 'data-ypn-pk-line' );
				if ( checked[ id ] ) {
					delete checked[ id ];
				} else {
					checked[ id ] = true;
				}
				warn = '';
				draw();
				save( false );
				input.focus();
				return;
			}
			var t = e.target.closest( 'button' );
			if ( ! t ) {
				return;
			}
			if ( t.getAttribute( 'data-ypn-pk-switch' ) ) {
				var sw = parse( t.getAttribute( 'data-ypn-pk-switch' ) );
				if ( sw ) {
					open( sw.id, '', sw.remake );
				}
			} else if ( t.hasAttribute( 'data-ypn-pk-done' ) ) {
				t.disabled = true;
				save( true, '' ).then( function () {
					if ( box.shippable ) {
						window.location.hash = '#/ship/' + box.path;
					} else {
						draw();
					}
				} );
			} else if ( t.hasAttribute( 'data-ypn-pk-short' ) ) {
				var missing = box.lines.filter( function ( l ) { return ! checked[ l.id ]; } ).map( function ( l ) { return l.title; } ).join( ', ' );
				var note = window.prompt( 'What’s missing or left out? This goes in the order notes.', missing ? 'Missing: ' + missing : '' );
				if ( null !== note && note.trim() ) {
					save( true, note.trim() ).then( draw );
				}
			} else if ( t.hasAttribute( 'data-ypn-pk-close' ) ) {
				box = null;
				warn = '';
				window.history.replaceState( null, '', '#/pack' );
				draw();
				input.focus();
			} else if ( t.hasAttribute( 'data-ypn-pk-camera' ) ) {
				startCamera();
			}
		} );

		function startCamera() {
			var wrap = viewEl.querySelector( '[data-ypn-pk-cam]' );
			var video = wrap.querySelector( 'video' );
			if ( stream ) {
				stopCamera();
				return;
			}
			detector = detector || new window.BarcodeDetector( { formats: [ 'code_128' ] } );
			navigator.mediaDevices.getUserMedia( { video: { facingMode: 'environment' } } ).then( function ( s ) {
				stream = s;
				video.srcObject = s;
				video.play();
				wrap.hidden = false;
				camBtn.textContent = 'Stop the camera';
				var last = '';
				var lastAt = 0;
				( function scan() {
					if ( ! stream || ! document.body.contains( viewEl ) ) {
						stopCamera();
						return;
					}
					detector.detect( video ).then( function ( codes ) {
						var value = codes.length ? codes[ 0 ].rawValue : '';
						// The same code stays in view: read it once every 2 s.
						if ( value && ( value !== last || Date.now() - lastAt > 2000 ) ) {
							last = value;
							lastAt = Date.now();
							onScan( value );
						}
					} ).catch( function () {} ).then( function () {
						window.setTimeout( scan, 250 );
					} );
				}() );
			} ).catch( function ( error ) {
				window.alert( 'Couldn’t open the camera: ' + error.message );
			} );
		}

		function stopCamera() {
			if ( stream ) {
				stream.getTracks().forEach( function ( track ) { track.stop(); } );
			}
			stream = null;
			var wrap = viewEl.querySelector( '[data-ypn-pk-cam]' );
			if ( wrap ) {
				wrap.hidden = true;
			}
			camBtn.textContent = 'Use the camera';
		}

		window.addEventListener( 'hashchange', function stop() {
			if ( ! /^#\/pack/.test( window.location.hash ) ) {
				stopCamera();
				window.removeEventListener( 'hashchange', stop );
			}
		} );

		loadToday();
		var start = subId ? parse( subId ) : null;
		if ( start && ! start.sheet ) {
			open( start.id, '', start.remake ).catch( function ( error ) {
				warn = esc( error.message );
				draw();
			} );
		} else {
			draw();
		}
		input.focus();
	};
}() );
