/**
 * Thank-you & packaging sticker packs (/sticker-packs/).
 *
 * Every design is drawn here on a canvas, in "design units" where 100
 * units = 1 inch, so the same drawing makes the card thumbnails, the
 * live preview and the print file (600 dpi PNG, transparent outside the
 * cut shape). On "Add to cart" the print file and a smaller preview are
 * uploaded through custom-orders/uploads, then sticker-packs adds the
 * line (class-sticker-packs.php). QR codes come from the site's own
 * /qr endpoint (black on white, the same encoder as label QR codes).
 *
 * Design keys and their fields match YeffoPrint_Sticker_Packs::DESIGNS.
 */
( function () {
	'use strict';

	var cfg = window.yeffoprintStickerPacks || {};
	var root = document.getElementById( 'yp-sticker-packs' );
	if ( ! root || ! cfg.restUrl ) {
		return;
	}

	var $ = function ( sel ) { return root.querySelector( sel ); };
	var PRINT_DPI = 600;
	var SAMPLE_QR = 'https://yeffodesign.com/';
	var SANS = "'Geist', 'Inter', 'Helvetica Neue', Arial, sans-serif";
	var SCRIPT = "'Pacifico', 'Brush Script MT', cursive";
	var SERIF = "'Playfair Display', Georgia, serif";

	var opts = null;
	var state = { design: null, material: 0, pack: 50, line: '', handle: '', qr: '', logoId: 0, logoImg: null, busy: false };
	// What the shopper typed, kept per design so text meant for one design never lands on another.
	var typed = {};
	var qrCache = {};

	/* ---------------------------------------------------------------
	 * Drawing helpers (all sizes in design units)
	 * ------------------------------------------------------------- */

	/**
	 * Centered (or aligned) text that shrinks to fit maxW. Letter spacing
	 * is drawn one character at a time, so it measures the same on every
	 * browser and at every scale.
	 */
	function fitText( ctx, str, x, y, o ) {
		if ( ! str ) { return; }
		var size = o.size;
		var spacing = o.spacing || 0;
		var font = function ( s ) { return ( o.style || '' ) + ' ' + ( o.weight || 400 ) + ' ' + s + 'px ' + ( o.family || SANS ); };
		var chars = Array.from( str );
		var width = function () {
			if ( ! spacing ) { return ctx.measureText( str ).width; }
			return chars.reduce( function ( sum, ch ) { return sum + ctx.measureText( ch ).width; }, 0 ) + spacing * ( chars.length - 1 );
		};
		ctx.font = font( size );
		while ( o.maxW && width() > o.maxW && size > 6 ) {
			size -= 0.5;
			spacing = ( o.spacing || 0 ) * size / o.size;
			ctx.font = font( size );
		}
		ctx.fillStyle = o.color || '#161B2C';
		ctx.textBaseline = 'alphabetic';
		if ( ! spacing ) {
			ctx.textAlign = o.align || 'center';
			ctx.fillText( str, x, y );
			return;
		}
		ctx.textAlign = 'left';
		var cx = x - width() / 2;
		chars.forEach( function ( ch ) {
			ctx.fillText( ch, cx, y );
			cx += ctx.measureText( ch ).width + spacing;
		} );
	}

	function circle( ctx, cx, cy, r ) {
		ctx.beginPath();
		ctx.arc( cx, cy, r, 0, Math.PI * 2 );
	}

	function roundRect( ctx, x, y, w, h, r ) {
		ctx.beginPath();
		ctx.moveTo( x + r, y );
		ctx.arcTo( x + w, y, x + w, y + h, r );
		ctx.arcTo( x + w, y + h, x, y + h, r );
		ctx.arcTo( x, y + h, x, y, r );
		ctx.arcTo( x, y, x + w, y, r );
		ctx.closePath();
	}

	function heart( ctx, cx, cy, s, color ) {
		ctx.save();
		ctx.translate( cx, cy );
		ctx.scale( s, s );
		ctx.beginPath();
		ctx.moveTo( 0, -12 );
		ctx.bezierCurveTo( -12, -28, -38, -22, -34, 0 );
		ctx.bezierCurveTo( -30, 18, 0, 30, 0, 30 );
		ctx.bezierCurveTo( 0, 30, 30, 18, 34, 0 );
		ctx.bezierCurveTo( 38, -22, 12, -28, 0, -12 );
		ctx.closePath();
		ctx.fillStyle = color;
		ctx.fill();
		ctx.restore();
	}

	/** A QR code on a white tile, crisp at any scale. */
	function qrTile( ctx, img, x, y, size, radius ) {
		ctx.fillStyle = '#FFFFFF';
		roundRect( ctx, x, y, size, size, radius || 6 );
		ctx.fill();
		if ( img ) {
			var smooth = ctx.imageSmoothingEnabled;
			ctx.imageSmoothingEnabled = false;
			ctx.drawImage( img, x + 2, y + 2, size - 4, size - 4 );
			ctx.imageSmoothingEnabled = smooth;
		}
	}

	function containImage( ctx, img, x, y, w, h ) {
		var r = Math.min( w / img.width, h / img.height );
		var dw = img.width * r, dh = img.height * r;
		ctx.drawImage( img, x + ( w - dw ) / 2, y + ( h - dh ) / 2, dw, dh );
	}

	/* ---------------------------------------------------------------
	 * The designs. f = { line, handle, qrImg, logoImg }.
	 * ------------------------------------------------------------- */

	var DRAW = {
		'thank-you': function ( ctx, f ) {
			ctx.fillStyle = '#F9E6EC'; circle( ctx, 100, 100, 100 ); ctx.fill();
			ctx.setLineDash( [ 2, 6 ] ); ctx.lineCap = 'round'; ctx.lineWidth = 2; ctx.strokeStyle = '#C2456B';
			circle( ctx, 100, 100, 86 ); ctx.stroke(); ctx.setLineDash( [] );
			fitText( ctx, 'Thank you', 100, 100, { family: SCRIPT, size: 36, color: '#C2456B', maxW: 150 } );
			fitText( ctx, ( f.line || 'For your order' ).toUpperCase(), 100, 130, { weight: 700, size: 12, spacing: 2.5, color: '#7A2E46', maxW: 132 } );
		},
		'handmade': function ( ctx, f ) {
			ctx.fillStyle = '#161B2C'; circle( ctx, 100, 100, 100 ); ctx.fill();
			heart( ctx, 100, 82, 0.9, '#E6007E' );
			fitText( ctx, 'HANDMADE', 100, 140, { weight: 800, size: 18, spacing: 1, color: '#FFFFFF', maxW: 140 } );
			fitText( ctx, f.line || 'with love', 100, 161, { size: 13, color: '#9FB3D9', maxW: 120 } );
		},
		'small-biz': function ( ctx, f ) {
			var g = ctx.createLinearGradient( 0, 0, 200, 200 );
			g.addColorStop( 0, '#A6F1FF' ); g.addColorStop( 0.35, '#E7B7FF' ); g.addColorStop( 0.65, '#FFE29A' ); g.addColorStop( 1, '#9DFFC9' );
			ctx.fillStyle = g; circle( ctx, 100, 100, 100 ); ctx.fill();
			fitText( ctx, 'SMALL', 100, 86, { weight: 800, size: 24, color: '#161B2C' } );
			fitText( ctx, 'BUSINESS', 100, 111, { weight: 800, size: 24, color: '#161B2C', maxW: 150 } );
			fitText( ctx, f.line || 'big thanks', 100, 138, { size: 14, color: '#161B2C', maxW: 130 } );
		},
		'appreciated': function ( ctx, f ) {
			ctx.fillStyle = '#F3EEE4'; circle( ctx, 100, 100, 100 ); ctx.fill();
			ctx.lineWidth = 3; ctx.strokeStyle = '#2F4A3A'; circle( ctx, 100, 100, 82 ); ctx.stroke();
			fitText( ctx, "You're", 100, 88, { family: SERIF, style: 'italic', weight: 700, size: 26, color: '#2F4A3A' } );
			fitText( ctx, 'appreciated', 100, 118, { family: SERIF, style: 'italic', weight: 700, size: 26, color: '#2F4A3A', maxW: 140 } );
			if ( f.line ) {
				fitText( ctx, f.line.toUpperCase(), 100, 146, { weight: 700, size: 10, spacing: 1.5, color: '#2F4A3A', maxW: 110 } );
			} else {
				ctx.beginPath(); ctx.moveTo( 82, 136 ); ctx.quadraticCurveTo( 100, 146, 118, 136 );
				ctx.lineWidth = 2; ctx.stroke();
			}
		},
		'review': function ( ctx, f ) {
			ctx.fillStyle = '#FFFFFF'; circle( ctx, 100, 100, 100 ); ctx.fill();
			ctx.lineWidth = 3; ctx.strokeStyle = '#2E5BD8'; circle( ctx, 100, 100, 92 ); ctx.stroke();
			fitText( ctx, 'LOVE IT?', 100, 52, { weight: 800, size: 14, spacing: 2, color: '#2E5BD8' } );
			qrTile( ctx, f.qrImg, 60, 60, 80, 4 );
			fitText( ctx, f.line || 'Scan to leave a review', 100, 160, { weight: 500, size: 13, color: '#161B2C', maxW: 120 } );
		},
		'your-shop': function ( ctx, f ) {
			ctx.fillStyle = '#0E2A47'; circle( ctx, 100, 100, 100 ); ctx.fill();
			if ( f.qrImg ) {
				qrTile( ctx, f.qrImg, 70, 34, 60, 5 );
			} else if ( f.logoImg ) {
				ctx.fillStyle = '#FFFFFF'; circle( ctx, 100, 66, 32 ); ctx.fill();
				ctx.save(); circle( ctx, 100, 66, 30 ); ctx.clip();
				containImage( ctx, f.logoImg, 76, 42, 48, 48 );
				ctx.restore();
			} else {
				heart( ctx, 100, 66, 0.75, '#7FD1FF' );
			}
			fitText( ctx, ( f.line || 'Your Shop' ).toUpperCase(), 100, 128, { weight: 800, size: 20, color: '#FFFFFF', maxW: 150 } );
			fitText( ctx, f.handle ? f.handle + ' \u00b7 thank you!' : 'thank you!', 100, 152, { size: 13, color: '#9FB3D9', maxW: 130 } );
		},
		'follow': function ( ctx, f ) {
			ctx.fillStyle = '#E6007E'; circle( ctx, 100, 100, 100 ); ctx.fill();
			fitText( ctx, 'FOLLOW US', 100, 48, { weight: 800, size: 16, spacing: 2, color: '#FFFFFF' } );
			if ( f.qrImg ) {
				qrTile( ctx, f.qrImg, 63, 58, 74, 5 );
			} else {
				fitText( ctx, '@', 100, 128, { weight: 800, size: 78, color: '#FFFFFF' } );
			}
			fitText( ctx, f.handle || '@yourshop', 100, 158, { weight: 700, size: 16, color: '#FFFFFF', maxW: 132 } );
		},
		'seal': function ( ctx, f ) {
			ctx.fillStyle = '#E6007E'; roundRect( ctx, 0, 0, 100, 300, 14 ); ctx.fill();
			ctx.save(); ctx.translate( 50, 150 ); ctx.rotate( -Math.PI / 2 );
			fitText( ctx, ( f.line || 'Open with joy' ).toUpperCase(), 0, 8, { weight: 800, size: 24, spacing: 3, color: '#FFFFFF', maxW: 250 } );
			ctx.restore();
		},
		'fragile': function ( ctx, f ) {
			ctx.fillStyle = '#FFD23F'; roundRect( ctx, 0, 0, 300, 200, 16 ); ctx.fill();
			ctx.lineWidth = 4; ctx.strokeStyle = '#161B2C'; roundRect( ctx, 12, 12, 276, 176, 10 ); ctx.stroke();
			fitText( ctx, 'FRAGILE', 150, 84, { weight: 800, size: 46, spacing: 2, color: '#161B2C', maxW: 240 } );
			fitText( ctx, 'handle with care', 150, 120, { weight: 700, size: 20, color: '#161B2C' } );
			fitText( ctx, f.line || "(there's something good inside)", 150, 152, { size: 15, color: '#161B2C', maxW: 240 } );
		}
	};

	/** Draws a design onto a canvas sized to `pxPerInch`. Outside the cut shape stays transparent. */
	function render( canvas, design, f, pxPerInch ) {
		var w = design.w * 100, h = design.h * 100, s = pxPerInch / 100;
		canvas.width = Math.round( w * s );
		canvas.height = Math.round( h * s );
		var ctx = canvas.getContext( '2d' );
		ctx.setTransform( s, 0, 0, s, 0, 0 );
		ctx.clearRect( 0, 0, w, h );
		ctx.save();
		if ( 'circle' === design.shape ) {
			circle( ctx, w / 2, h / 2, Math.min( w, h ) / 2 );
		} else {
			roundRect( ctx, 0, 0, w, h, 14 );
		}
		ctx.clip();
		( DRAW[ design.key ] || function () {} )( ctx, f );
		ctx.restore();
	}

	/* ---------------------------------------------------------------
	 * QR codes and logo
	 * ------------------------------------------------------------- */

	function cleanUrl( raw ) {
		raw = ( raw || '' ).trim();
		if ( ! raw ) { return ''; }
		if ( ! /^https?:\/\//i.test( raw ) ) { raw = 'https://' + raw; }
		try {
			var u = new URL( raw );
			return /\./.test( u.hostname ) ? u.href : '';
		} catch ( e ) {
			return '';
		}
	}

	function loadQr( url ) {
		if ( ! url ) { return Promise.resolve( null ); }
		if ( qrCache[ url ] ) { return qrCache[ url ]; }
		qrCache[ url ] = fetch( cfg.restUrl + 'qr?format=svg&text=' + encodeURIComponent( url ) )
			.then( function ( r ) { if ( ! r.ok ) { throw new Error( 'qr' ); } return r.text(); } )
			.then( function ( svg ) {
				return new Promise( function ( resolve ) {
					var img = new Image();
					img.onload = function () { resolve( img ); };
					img.onerror = function () { resolve( null ); };
					img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent( svg );
				} );
			} )
			.catch( function () { delete qrCache[ url ]; return null; } );
		return qrCache[ url ];
	}

	function postUpload( blob, name ) {
		var fd = new FormData();
		fd.append( 'files[]', blob, name );
		return fetch( cfg.restUrl + 'custom-orders/uploads', { method: 'POST', headers: { 'X-WP-Nonce': cfg.nonce }, body: fd } )
			.then( function ( r ) { return r.json().then( function ( d ) { return { ok: r.ok, data: d }; } ); } )
			.then( function ( res ) {
				var file = res.data && res.data.files ? res.data.files[ 0 ] : null;
				if ( ! res.ok || ! file || ! file.success ) { throw new Error( ( file && file.message ) || ( res.data && res.data.message ) || 'Upload failed.' ); }
				return file.id;
			} );
	}

	function canvasBlob( canvas ) {
		return new Promise( function ( resolve ) {
			if ( canvas.toBlob ) { canvas.toBlob( resolve, 'image/png' ); } else { resolve( null ); }
		} );
	}

	/* ---------------------------------------------------------------
	 * Page
	 * ------------------------------------------------------------- */

	function esc( s ) {
		return String( s ).replace( /[&<>"']/g, function ( c ) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ c ]; } );
	}
	function money( n ) { return '$' + Number( n ).toFixed( 2 ); }
	function sizeText( d ) { return 'circle' === d.shape ? d.w + '" round' : d.w + '" \u00d7 ' + d.h + '"'; }

	function designByKey( key ) {
		for ( var i = 0; i < opts.designs.length; i++ ) { if ( opts.designs[ i ].key === key ) { return opts.designs[ i ]; } }
		return null;
	}
	function material() {
		for ( var i = 0; i < opts.materials.length; i++ ) { if ( opts.materials[ i ].id === state.material ) { return opts.materials[ i ]; } }
		return null;
	}
	function fields() { return state.design ? state.design.fields || {} : {}; }
	function has( field ) { return !! fields()[ field ]; }

	function isPersonal() {
		var d = state.design;
		if ( ! d ) { return false; }
		return !! d.personal ||
			( has( 'line' ) && !! state.line.trim() ) ||
			( has( 'handle' ) && !! state.handle.trim() ) ||
			( has( 'qr' ) && !! cleanUrl( state.qr ) ) ||
			( has( 'logo' ) && !! state.logoId );
	}

	function packPrice( pack, personal, specialty ) {
		var p = opts.prices;
		var price = ( personal ? p.personal : p.premade )[ pack ] || 0;
		if ( specialty ) { price += p.finish[ pack ] || 0; }
		return Math.round( price * 100 ) / 100;
	}

	function fieldValues( forThumb, design ) {
		var f = { line: '', handle: '', qrImg: null, logoImg: null };
		if ( ! forThumb ) {
			f.line = has( 'line' ) ? state.line.trim() : '';
			f.handle = has( 'handle' ) ? state.handle.trim() : '';
			f.logoImg = has( 'logo' ) ? state.logoImg : null;
		} else if ( design && 'your-shop' === design.key ) {
			f.handle = '@yourshop';
		}
		return f;
	}

	/** Card thumbnails: the designs with sample details (and a sample QR where one is required). */
	function drawThumbs() {
		opts.designs.forEach( function ( d ) {
			var c = root.querySelector( '[data-sp-thumb="' + d.key + '"]' );
			if ( ! c ) { return; }
			var f = fieldValues( true, d );
			var needsQr = d.fields && 'required' === d.fields.qr;
			( needsQr ? loadQr( SAMPLE_QR ) : Promise.resolve( null ) ).then( function ( img ) {
				f.qrImg = img;
				render( c, d, f, 140 / Math.max( d.w, d.h ) * 1.6 );
			} );
		} );
	}

	var previewSeq = 0;
	function drawPreview() {
		var d = state.design;
		if ( ! d ) { return; }
		var seq = ++previewSeq;
		var f = fieldValues( false );
		var url = has( 'qr' ) ? cleanUrl( state.qr ) : '';
		var needsQr = 'required' === fields().qr;
		( url ? loadQr( url ) : ( needsQr ? loadQr( SAMPLE_QR ) : Promise.resolve( null ) ) ).then( function ( img ) {
			if ( seq !== previewSeq ) { return; }
			f.qrImg = img;
			var canvas = $( '[data-sp-preview]' );
			var cssMax = 320;
			var ppi = cssMax / Math.max( d.w, d.h );
			render( canvas, d, f, ppi * ( window.devicePixelRatio || 1 ) );
			canvas.style.width = ( d.w * ppi ) + 'px';
			canvas.style.height = ( d.h * ppi ) + 'px';
			canvas.classList.toggle( 'is-circle', 'circle' === d.shape );
			$( '[data-sp-size]' ).textContent = sizeText( d ) + ( needsQr && ! url ? ' \u00b7 sample QR shown until you add your link' : '' );
		} );
	}

	function updatePrice() {
		var m = material();
		var personal = isPersonal();
		root.querySelectorAll( '[data-sp-pack]' ).forEach( function ( btn ) {
			var n = parseInt( btn.getAttribute( 'data-sp-pack' ), 10 );
			btn.querySelector( 'b' ).textContent = money( packPrice( n, personal, m && m.specialty ) );
			btn.setAttribute( 'aria-checked', n === state.pack ? 'true' : 'false' );
		} );
		var total = packPrice( state.pack, personal, m && m.specialty );
		$( '[data-sp-total]' ).textContent = money( total );
		$( '[data-sp-each]' ).textContent = state.pack + ' stickers \u00b7 ' + money( total / state.pack ) + ' each' + ( personal ? ' \u00b7 personalized' : '' );
		root.querySelectorAll( '[data-sp-card]' ).forEach( function ( card ) {
			var d = designByKey( card.getAttribute( 'data-sp-card' ) );
			card.querySelector( '[data-sp-from]' ).textContent = 'from ' + money( packPrice( opts.packs[ 0 ], !! d.personal, false ) );
		} );
	}

	function showFields() {
		var f = fields();
		root.querySelectorAll( '[data-sp-field]' ).forEach( function ( el ) {
			var name = el.getAttribute( 'data-sp-field' );
			el.hidden = ! f[ name ];
		} );
		var lineLabel = { 'your-shop': 'Shop name', 'seal': 'Seal text', 'review': 'Text under the QR code' }[ state.design.key ] || 'Your text';
		$( '[data-sp-line-label]' ).textContent = lineLabel + ( 'required' === f.line ? '' : ' (optional)' );
		var hints = {
			'thank-you': 'Replaces "FOR YOUR ORDER", like your shop name.',
			'handmade': 'Replaces "with love".',
			'small-biz': 'Replaces "big thanks", like your shop name.',
			'appreciated': 'Shown under "appreciated", like your shop name.',
			'review': 'Replaces "Scan to leave a review".',
			'seal': 'Replaces "OPEN WITH JOY".',
			'fragile': 'Replaces the bottom line.'
		};
		$( '[data-sp-line-hint]' ).textContent = hints[ state.design.key ] || '';
		$( '[data-sp-qr-label]' ).textContent = 'QR code link' + ( 'required' === f.qr ? '' : ' (optional)' );
	}

	function selectDesign( key ) {
		if ( state.design ) {
			typed[ state.design.key ] = { line: state.line, handle: state.handle, qr: state.qr };
		}
		state.design = designByKey( key );
		var saved = typed[ key ] || { line: '', handle: '', qr: '' };
		state.line = saved.line;
		state.handle = saved.handle;
		state.qr = saved.qr;
		$( '#yp-sp-line' ).value = saved.line;
		$( '#yp-sp-handle' ).value = saved.handle;
		$( '#yp-sp-qr' ).value = saved.qr;
		root.querySelectorAll( '[data-sp-card]' ).forEach( function ( card ) {
			var on = card.getAttribute( 'data-sp-card' ) === key;
			card.setAttribute( 'aria-checked', on ? 'true' : 'false' );
			card.tabIndex = on ? 0 : -1;
		} );
		showFields();
		updatePrice();
		drawPreview();
		note( '' );
	}

	function note( html, isError ) {
		var el = $( '[data-sp-note]' );
		el.innerHTML = html;
		el.classList.toggle( 'is-error', !! isError );
	}

	function build() {
		var grid = $( '[data-sp-grid]' );
		grid.innerHTML = opts.designs.map( function ( d ) {
			return '<button type="button" class="yp-sp__card" role="radio" aria-checked="false" data-sp-card="' + esc( d.key ) + '">' +
				'<canvas data-sp-thumb="' + esc( d.key ) + '" aria-hidden="true"></canvas>' +
				'<span class="yp-sp__card-name">' + esc( d.name ) + '</span>' +
				'<span class="yp-sp__card-meta">' + esc( sizeText( d ) ) + ' \u00b7 <span data-sp-from></span></span>' +
				'</button>';
		} ).join( '' );
		grid.addEventListener( 'click', function ( e ) {
			var card = e.target.closest( '[data-sp-card]' );
			if ( card ) { selectDesign( card.getAttribute( 'data-sp-card' ) ); }
		} );
		grid.addEventListener( 'keydown', function ( e ) {
			if ( [ 'ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp' ].indexOf( e.key ) < 0 ) { return; }
			e.preventDefault();
			var keys = opts.designs.map( function ( d ) { return d.key; } );
			var i = keys.indexOf( state.design.key ) + ( 'ArrowRight' === e.key || 'ArrowDown' === e.key ? 1 : -1 );
			var next = keys[ ( i + keys.length ) % keys.length ];
			selectDesign( next );
			root.querySelector( '[data-sp-card="' + next + '"]' ).focus();
		} );

		var mats = opts.materials.filter( function ( m ) { return m.in_stock; } );
		var start = mats.filter( function ( m ) { return ! m.specialty; } )[ 0 ] || mats[ 0 ];
		state.material = start ? start.id : 0;
		$( '[data-sp-materials]' ).innerHTML = mats.map( function ( m ) {
			return '<button type="button" class="yp-sp__chip" role="radio" aria-checked="' + ( m.id === state.material ? 'true' : 'false' ) + '" data-sp-material="' + m.id + '">' + esc( m.name ) +
				( m.specialty ? '<small>+ extra</small>' : '' ) + '</button>';
		} ).join( '' );
		$( '[data-sp-materials]' ).addEventListener( 'click', function ( e ) {
			var b = e.target.closest( '[data-sp-material]' );
			if ( ! b ) { return; }
			state.material = parseInt( b.getAttribute( 'data-sp-material' ), 10 );
			root.querySelectorAll( '[data-sp-material]' ).forEach( function ( x ) { x.setAttribute( 'aria-checked', x === b ? 'true' : 'false' ); } );
			updatePrice();
		} );

		state.pack = opts.packs.indexOf( 50 ) >= 0 ? 50 : opts.packs[ 0 ];
		$( '[data-sp-packs]' ).innerHTML = opts.packs.map( function ( n ) {
			return '<button type="button" class="yp-sp__chip yp-sp__chip--pack" role="radio" aria-checked="false" data-sp-pack="' + n + '">' + n + ' pack<b></b></button>';
		} ).join( '' );
		$( '[data-sp-packs]' ).addEventListener( 'click', function ( e ) {
			var b = e.target.closest( '[data-sp-pack]' );
			if ( ! b ) { return; }
			state.pack = parseInt( b.getAttribute( 'data-sp-pack' ), 10 );
			updatePrice();
		} );

		var timer = 0;
		var onInput = function () {
			state.line = $( '#yp-sp-line' ).value;
			state.handle = $( '#yp-sp-handle' ).value;
			state.qr = $( '#yp-sp-qr' ).value;
			updatePrice();
			clearTimeout( timer );
			timer = setTimeout( drawPreview, 250 );
		};
		[ '#yp-sp-line', '#yp-sp-handle', '#yp-sp-qr' ].forEach( function ( sel ) { $( sel ).addEventListener( 'input', onInput ); } );
		$( '#yp-sp-line' ).maxLength = opts.max_line || 28;
		$( '#yp-sp-handle' ).maxLength = opts.max_handle || 30;

		$( '#yp-sp-logo' ).addEventListener( 'change', function () {
			var file = this.files && this.files[ 0 ];
			state.logoId = 0;
			state.logoImg = null;
			if ( ! file ) { drawPreview(); updatePrice(); return; }
			var img = new Image();
			img.onload = function () { state.logoImg = img; drawPreview(); };
			img.src = URL.createObjectURL( file );
			note( 'Uploading your logo…' );
			postUpload( file, file.name ).then( function ( id ) {
				state.logoId = id;
				note( '' );
				updatePrice();
			} ).catch( function ( err ) {
				note( esc( err.message || 'Logo upload failed.' ), true );
			} );
		} );

		$( '[data-sp-form]' ).addEventListener( 'submit', function ( e ) {
			e.preventDefault();
			submit();
		} );

		var preset = ( new URLSearchParams( window.location.search ) ).get( 'design' );
		selectDesign( preset && designByKey( preset ) ? preset : opts.designs[ 0 ].key );
		drawThumbs();
	}

	function submit() {
		if ( state.busy ) { return; }
		var d = state.design, f = fields();
		var line = has( 'line' ) ? state.line.trim() : '';
		var handle = has( 'handle' ) ? state.handle.trim() : '';
		var qrUrl = has( 'qr' ) ? cleanUrl( state.qr ) : '';
		if ( 'required' === f.line && ! line ) { note( 'Please add your shop name.', true ); $( '#yp-sp-line' ).focus(); return; }
		if ( 'required' === f.handle && ! handle ) { note( 'Please add your @handle or website.', true ); $( '#yp-sp-handle' ).focus(); return; }
		if ( has( 'qr' ) && state.qr.trim() && ! qrUrl ) { note( 'That QR code link doesn’t look right. Use a full link like https://g.page/r/yourshop/review', true ); $( '#yp-sp-qr' ).focus(); return; }
		if ( 'required' === f.qr && ! qrUrl ) { note( 'Please add the link for your QR code.', true ); $( '#yp-sp-qr' ).focus(); return; }
		if ( has( 'logo' ) && $( '#yp-sp-logo' ).files.length && ! state.logoId ) { note( 'Your logo is still uploading. Try again in a moment.', true ); return; }
		if ( ! state.material ) { note( 'Please pick a material.', true ); return; }

		state.busy = true;
		var btn = $( '[data-sp-add]' );
		btn.disabled = true;
		btn.textContent = 'Adding…';
		note( '' );

		var fv = fieldValues( false );
		( qrUrl ? loadQr( qrUrl ) : Promise.resolve( null ) ).then( function ( img ) {
			if ( qrUrl && ! img ) { throw new Error( 'Couldn’t make your QR code. Please check the link and try again.' ); }
			fv.qrImg = img;
			var printCanvas = document.createElement( 'canvas' );
			var previewCanvas = document.createElement( 'canvas' );
			render( printCanvas, d, fv, PRINT_DPI );
			render( previewCanvas, d, fv, 300 );
			return Promise.all( [ canvasBlob( printCanvas ), canvasBlob( previewCanvas ) ] );
		} ).then( function ( blobs ) {
			if ( ! blobs[ 0 ] ) { throw new Error( 'Your browser couldn’t create the sticker file.' ); }
			var base = 'sticker-pack-' + d.key;
			return Promise.all( [ postUpload( blobs[ 0 ], base + '-print.png' ), blobs[ 1 ] ? postUpload( blobs[ 1 ], base + '-preview.png' ) : 0 ] );
		} ).then( function ( ids ) {
			return fetch( cfg.restUrl + 'sticker-packs', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json', 'X-WP-Nonce': cfg.nonce },
				body: JSON.stringify( {
					design: d.key,
					pack: state.pack,
					material_id: state.material,
					line: line,
					handle: handle,
					qr_url: qrUrl,
					logo_id: state.logoId || 0,
					print_id: ids[ 0 ],
					preview_id: ids[ 1 ] || 0
				} )
			} ).then( function ( r ) { return r.json().then( function ( data ) { return { ok: r.ok, data: data }; } ); } );
		} ).then( function ( res ) {
			done();
			if ( ! res.ok ) { note( esc( ( res.data && res.data.message ) || 'Couldn’t add your stickers. Please try again.' ), true ); return; }
			if ( ! document.getElementById( 'yp-cart-drawer' ) ) { window.location.href = res.data.checkout_url; return; }
			note( 'Added to your cart. Pick another design, or <a href="' + esc( res.data.checkout_url ) + '">go to checkout</a>.' );
			document.dispatchEvent( new CustomEvent( 'yp:cart-updated', { detail: { count: res.data.cart_count, drawerHtml: res.data.drawer_html } } ) );
		} ).catch( function ( err ) {
			done();
			note( esc( ( err && err.message ) || 'Couldn’t reach the server. Please try again.' ), true );
		} );

		function done() {
			state.busy = false;
			btn.disabled = false;
			btn.textContent = 'Add to cart';
		}
	}

	function loadFonts() {
		if ( ! document.fonts || ! document.fonts.load ) { return Promise.resolve(); }
		return Promise.all( [
			document.fonts.load( '36px Pacifico' ),
			document.fonts.load( 'italic 700 26px "Playfair Display"' ),
			document.fonts.load( '800 20px Geist' ),
			document.fonts.load( '700 20px Geist' ),
			document.fonts.load( '500 13px Geist' ),
			document.fonts.load( '400 13px Geist' )
		] ).catch( function () {} );
	}

	Promise.all( [
		fetch( cfg.restUrl + 'sticker-packs/options' ).then( function ( r ) { return r.json(); } ),
		loadFonts()
	] ).then( function ( r ) {
		opts = r[ 0 ];
		var status = $( '[data-sp-status]' );
		if ( ! opts || ! opts.designs || ! opts.designs.length ) { status.textContent = 'Sticker packs aren’t available right now.'; return; }
		if ( opts.paused ) { status.textContent = 'Sticker orders are paused for a few days. Please check back soon.'; return; }
		status.hidden = true;
		$( '[data-sp-layout]' ).hidden = false;
		build();
	} ).catch( function () {
		$( '[data-sp-status]' ).textContent = 'Couldn’t load sticker packs. Please refresh the page.';
	} );
} )();
