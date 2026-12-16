/**
 * My Account › Brand Studio (class-brand-studio.php; mockups
 * brand-studio-profit/ 1a-1c): the brand list and the brand editor
 * (name, logo via YPLogoUpload, colors, QR link, batch prefix, usual
 * material) with a small live label preview.
 */
( function () {
	'use strict';

	var root = document.querySelector( '[data-yp-brand-studio]' );
	var cfg = null;
	try {
		cfg = root ? JSON.parse( root.getAttribute( 'data-yp-brand-studio' ) ) : null;
	} catch ( e ) {}
	if ( ! cfg || ! root ) {
		return;
	}

	var brands = cfg.brands || [];
	var editing = null; // brand being edited (copy), or null for the list
	var logoPanel = null;

	function esc( s ) {
		return String( s == null ? '' : s ).replace( /[&<>"']/g, function ( c ) {
			return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ c ];
		} );
	}

	function colorName( hex ) {
		var m = ( cfg.colors || [] ).filter( function ( c ) { return c.hex.toUpperCase() === String( hex || '' ).toUpperCase(); } )[ 0 ];
		return m ? m.name : ( hex || '' );
	}

	function request( path, method, body ) {
		return fetch( cfg.restUrl + path, {
			method: method || 'GET',
			credentials: 'same-origin',
			headers: { 'Content-Type': 'application/json', 'X-WP-Nonce': cfg.nonce },
			body: body ? JSON.stringify( body ) : undefined
		} ).then( function ( r ) {
			return r.json().then( function ( j ) {
				if ( ! r.ok ) {
					throw new Error( j.message || 'Something went wrong.' );
				}
				return j;
			} );
		} );
	}

	function spotLabel( key ) {
		var s = ( cfg.spots || [] ).filter( function ( x ) { return x.key === key; } )[ 0 ];
		return s ? s.label : '';
	}

	function swatch( hex ) {
		return hex ? '<i class="yp-bs__dot" style="background:' + esc( hex ) + '"></i>' : '';
	}

	function shopUrl( b ) {
		return cfg.shopUrl + ( cfg.shopUrl.indexOf( '?' ) === -1 ? '?' : '&' ) + 'brand=' + encodeURIComponent( b.id );
	}

	function listHtml() {
		return '<p class="yp-bs__lede">Set up your brand once: logo, colors and the details you put on every label. Pick a brand while you shop and every template starts out in your colors with your logo.</p>' +
			'<div class="yp-bs__grid">' +
			brands.map( function ( b ) {
				var usage = b.usage && b.usage.orders ? 'Used on ' + b.usage.orders + ' order' + ( 1 === b.usage.orders ? '' : 's' ) + ( b.usage.last ? ' · last ' + esc( b.usage.last ) : '' ) : 'Not used on an order yet';
				return '<article class="yp-bs__card">' +
					'<div class="yp-bs__mini" style="background:' + esc( b.bg || '#0D1B4C' ) + ';color:' + esc( b.text || '#FFFFFF' ) + '">' +
						( b.logo_url ? '<img src="' + esc( b.logo_url ) + '" alt="">' : '' ) + '<b>' + esc( b.name ) + '</b>' + ( b.accent ? '<i style="background:' + esc( b.accent ) + '"></i>' : '' ) +
					'</div>' +
					'<h3>' + esc( b.name ) + ( b.default ? ' <span class="yp-bs__tag">Default</span>' : '' ) + '</h3>' +
					'<p class="yp-bs__meta">' + swatch( b.bg ) + swatch( b.text ) + swatch( b.accent ) + ' ' + esc( [ colorName( b.bg ), colorName( b.text ), colorName( b.accent ) ].filter( Boolean ).join( ' · ' ) ) + '</p>' +
					'<p class="yp-bs__meta">' + ( b.logo_url ? 'Logo ' + esc( spotLabel( b.logo_spot ).toLowerCase() ) : 'No logo yet' ) + ( b.material_name ? ' · ' + esc( b.material_name ) : '' ) + '</p>' +
					'<p class="yp-bs__meta">' + usage + '</p>' +
					'<div class="yp-bs__acts"><a class="button" href="' + esc( shopUrl( b ) ) + '">Shop with this brand</a><button type="button" class="button yp-bs__ghost" data-yp-bs-edit="' + esc( b.id ) + '">Edit</button></div>' +
				'</article>';
			} ).join( '' ) +
			'<button type="button" class="yp-bs__add" data-yp-bs-new><span>+</span><b>Add a brand</b><small>Running more than one line? Each brand keeps its own logo and colors.</small></button>' +
			'</div>' +
			'<p class="yp-bs__safe"><b>Safe:</b> your past orders and the designs we made for you stay exactly as they were. Editing a brand only changes new labels you start after the edit.</p>';
	}

	function colorPicker( key, label ) {
		var value = editing[ key ] || '';
		return '<div class="yp-bs__color"><span>' + esc( label ) + '</span><div class="yp-bs__swatches">' +
			( cfg.colors || [] ).map( function ( c ) {
				return '<button type="button" class="yp-bs__sw' + ( c.hex.toUpperCase() === value.toUpperCase() ? ' is-on' : '' ) + '" style="background:' + esc( c.hex ) + '" title="' + esc( c.name ) + '" data-yp-bs-color="' + key + '" data-hex="' + esc( c.hex ) + '"></button>';
			} ).join( '' ) +
			'<label class="yp-bs__any" title="Any color"><input type="color" value="' + esc( value || '#000000' ) + '" data-yp-bs-any="' + key + '"></label>' +
			'</div><small>' + esc( value ? colorName( value ) : 'Template’s own' ) + ( value ? ' · <button type="button" class="yp-bs__link" data-yp-bs-clear="' + key + '">clear</button>' : '' ) + '</small></div>';
	}

	function previewHtml() {
		var logo = editing.logo ? window.YPLogoUpload.parse( editing.logo ) : null;
		var spot = logo ? logo.spot : '';
		return '<div class="yp-bs__label" style="background:' + esc( editing.bg || '#0D1B4C' ) + ';color:' + esc( editing.text || '#FFFFFF' ) + '">' +
			( logo ? '<img class="yp-bs__logo yp-bs__logo--' + esc( spot ) + ' yp-bs__logo--' + esc( logo.size ) + '" src="' + esc( window.YPLogoUpload.url( logo.code ) ) + '" alt="">' : '' ) +
			'<small>' + esc( editing.name || 'Your brand' ) + '</small>' +
			'<b>BPC-157</b><span>5 mg · 3 mL</span>' +
			( editing.accent ? '<i style="background:' + esc( editing.accent ) + '"></i>' : '' ) +
			( editing.lot_prefix ? '<em>LOT ' + esc( editing.lot_prefix ) + '0412</em>' : '' ) +
		'</div><p class="yp-bs__note">A rough preview. Each template places your logo in its own spot; templates without a logo spot get your colors only. Designs we made just for you keep their own artwork.</p>';
	}

	function editHtml() {
		return '<p><button type="button" class="yp-bs__link" data-yp-bs-back>‹ All brands</button></p>' +
			'<div class="yp-bs__edit">' +
				'<div class="yp-bs__form">' +
					'<h2>' + esc( editing.id ? editing.name : 'New brand' ) + '</h2>' +
					'<p class="yp-bs__note">Saving only affects labels you start from now on.</p>' +
					'<label class="yp-bs__field"><span>Brand name</span><input type="text" maxlength="60" data-yp-bs="name" value="' + esc( editing.name || '' ) + '"><small>Goes on your order as the brand, like it does when we make an order for you.</small></label>' +
					'<div class="yp-bs__field"><span>Logo</span><div data-yp-bs-logo></div><small>Each template puts it in its matching spot; you can still move it per label.</small></div>' +
					'<div class="yp-bs__field"><span>Brand colors</span>' + colorPicker( 'bg', 'Background' ) + colorPicker( 'text', 'Text' ) + colorPicker( 'accent', 'Accent' ) + '</div>' +
					'<div class="yp-bs__field"><span>Fill in for me every time</span>' +
						'<label class="yp-bs__sub">QR code link <input type="url" placeholder="https://yourbrand.com/coa" data-yp-bs="qr_url" value="' + esc( editing.qr_url || '' ) + '"></label>' +
						'<label class="yp-bs__sub">Batch / LOT prefix <input type="text" maxlength="12" placeholder="NSL-" data-yp-bs="lot_prefix" value="' + esc( editing.lot_prefix || '' ) + '"></label>' +
						'<label class="yp-bs__sub">Usual material <select data-yp-bs="material_id"><option value="0">No preference</option>' +
							( cfg.materials || [] ).map( function ( m ) { return '<option value="' + m.id + '"' + ( m.id === Number( editing.material_id ) ? ' selected' : '' ) + '>' + esc( m.name ) + '</option>'; } ).join( '' ) +
						'</select></label>' +
					'</div>' +
					'<p class="yp-bs__msg" role="status"></p>' +
					'<div class="yp-bs__acts">' +
						'<button type="button" class="button alt" data-yp-bs-save>Save brand</button>' +
						( editing.id && ! editing.default ? '<button type="button" class="button yp-bs__ghost" data-yp-bs-default>Make default</button>' : '' ) +
						( editing.id ? '<button type="button" class="yp-bs__link yp-bs__danger" data-yp-bs-delete>Remove brand</button>' : '' ) +
					'</div>' +
				'</div>' +
				'<aside class="yp-bs__side"><h3>Your brand on a label</h3><div data-yp-bs-preview>' + previewHtml() + '</div></aside>' +
			'</div>';
	}

	function draw() {
		root.innerHTML = editing ? editHtml() : listHtml();
		logoPanel = null;
		if ( editing ) {
			var box = root.querySelector( '[data-yp-bs-logo]' );
			if ( window.YPLogoUpload && box ) {
				logoPanel = window.YPLogoUpload.panel( box, {
					restUrl: cfg.restUrl,
					nonce: cfg.nonce,
					loggedIn: true,
					spots: cfg.spots,
					value: editing.logo || '',
					onChange: function ( v ) {
						editing.logo = v;
						drawPreview();
					}
				} );
			}
		}
	}

	function drawPreview() {
		var el = root.querySelector( '[data-yp-bs-preview]' );
		if ( el ) {
			el.innerHTML = previewHtml();
		}
	}

	function message( text, bad ) {
		var el = root.querySelector( '.yp-bs__msg' );
		if ( el ) {
			el.textContent = text;
			el.classList.toggle( 'is-bad', !! bad );
		}
	}

	root.addEventListener( 'input', function ( e ) {
		var k = e.target.getAttribute( 'data-yp-bs' );
		if ( k && editing ) {
			editing[ k ] = e.target.value;
			drawPreview();
		}
		var any = e.target.getAttribute( 'data-yp-bs-any' );
		if ( any && editing ) {
			editing[ any ] = e.target.value.toUpperCase();
			drawPreview();
		}
	} );

	root.addEventListener( 'change', function ( e ) {
		if ( e.target.getAttribute( 'data-yp-bs-any' ) ) {
			var keep = editing.logo;
			draw();
			editing.logo = keep;
		}
	} );

	root.addEventListener( 'click', function ( e ) {
		var t = e.target.closest( 'button' );
		if ( ! t ) {
			return;
		}
		if ( t.hasAttribute( 'data-yp-bs-new' ) ) {
			editing = { id: '', name: '', logo: '', bg: '', text: '', accent: '', qr_url: '', lot_prefix: '', material_id: 0 };
			draw();
		} else if ( t.getAttribute( 'data-yp-bs-edit' ) ) {
			var b = brands.filter( function ( x ) { return x.id === t.getAttribute( 'data-yp-bs-edit' ); } )[ 0 ];
			editing = JSON.parse( JSON.stringify( b ) );
			draw();
		} else if ( t.hasAttribute( 'data-yp-bs-back' ) ) {
			editing = null;
			draw();
		} else if ( t.getAttribute( 'data-yp-bs-color' ) ) {
			editing[ t.getAttribute( 'data-yp-bs-color' ) ] = t.getAttribute( 'data-hex' ).toUpperCase();
			draw();
		} else if ( t.getAttribute( 'data-yp-bs-clear' ) ) {
			editing[ t.getAttribute( 'data-yp-bs-clear' ) ] = '';
			draw();
		} else if ( t.hasAttribute( 'data-yp-bs-save' ) || t.hasAttribute( 'data-yp-bs-default' ) ) {
			t.disabled = true;
			message( 'Saving…' );
			var body = {
				name: editing.name,
				logo: logoPanel ? logoPanel.value() : editing.logo,
				bg: editing.bg,
				text: editing.text,
				accent: editing.accent,
				qr_url: editing.qr_url,
				lot_prefix: editing.lot_prefix,
				material_id: Number( editing.material_id ) || 0,
				make_default: t.hasAttribute( 'data-yp-bs-default' )
			};
			request( editing.id ? 'brands/' + editing.id : 'brands', 'POST', body ).then( function ( d ) {
				brands = d.brands;
				editing = null;
				draw();
			} ).catch( function ( err ) {
				t.disabled = false;
				message( err.message, true );
			} );
		} else if ( t.hasAttribute( 'data-yp-bs-delete' ) ) {
			if ( ! window.confirm( 'Remove ' + ( editing.name || 'this brand' ) + '? Past orders keep their brand.' ) ) {
				return;
			}
			request( 'brands/' + editing.id, 'DELETE' ).then( function ( d ) {
				brands = d.brands;
				editing = null;
				draw();
			} ).catch( function ( err ) {
				message( err.message, true );
			} );
		}
	} );

	draw();
}() );
