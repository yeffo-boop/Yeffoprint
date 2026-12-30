/**
 * The page of a customizable piece: a YeffoMarket name sign, price stands and
 * so on (yeffoprint-core's class-print-kit.php). Runs before print-product.js
 * and hands it the size text, price, color rules and the customer's words as
 * root.ypKit. The second half draws the live piece with the same model the
 * print file is built from.
 */

( function () {
	'use strict';

	/* text() repeats size_text() and price() repeats price() in class-print-kit.php; tools/print-kit-test.php compares them. */
	var YPKit = {
		text: function ( options, made ) {
			return Object.keys( options ).map( function ( key ) {
				return options[ key ][ 1 ].filter( function ( choice ) { return choice[ 0 ] === made[ key ]; } )[ 0 ][ 2 ];
			} ).join( ', ' );
		},
		price: function ( base, adds, made ) {
			return Math.ceil( Object.keys( made ).reduce( function ( sum, key ) { return sum + adds[ key + '.' + made[ key ] ]; }, base ) - 0.001 );
		}
	};
	window.YPKit = YPKit;

	var root = document.getElementById( 'yp-print' );
	var box = root && root.querySelector( '[data-yp-kit]' );
	if ( ! box ) {
		return;
	}

	var info = JSON.parse( box.getAttribute( 'data-yp-kit' ) );
	var form = root.querySelector( '[data-yp-print-form]' );
	var noteEl = box.querySelector( '[data-yp-kit-note]' );
	var blankEl = box.querySelector( '[data-yp-kit-blank]' );

	function radio( name ) {
		var input = box.querySelector( 'input[name="kit_' + name + '"]:checked' );
		return input ? input.value : '';
	}

	function field( key ) {
		var input = box.querySelector( '[data-yp-kit-field="' + key + '"]' );
		return input ? input.value.trim() : '';
	}

	function made() {
		var out = {};
		Object.keys( info.options ).forEach( function ( key ) {
			var choices = info.options[ key ][ 1 ];
			// How many letters they typed, or an option with nothing to choose, has no buttons.
			out[ key ] = key === info.counted ? String( Math.min( choices.length, Math.max( 1, squeezed().length ) ) ) : ( 1 === choices.length ? choices[ 0 ][ 0 ] : radio( key ) );
		} );
		return out;
	}

	/** The letters of the first word, for a piece that is priced by them. */
	function squeezed() {
		return field( Object.keys( info.words )[ 0 ] ).replace( /\s+/g, '' ).toUpperCase();
	}

	/** Is this color part or word there with the options picked? The same as used() in class-print-kit.php. */
	function used( key, picks ) {
		var only = info.only[ key ];
		return ! only || only[ 1 ].indexOf( ( picks || made() )[ only[ 0 ] ] ) >= 0;
	}

	function size() {
		return YPKit.text( info.options, made() );
	}

	/** What the cart gets: the raw fields clean() in class-print-kit.php reads. */
	function fields() {
		var out = { words: {}, rows: [], font: radio( 'font' ), icon: radio( 'icon' ), blank: !! blankEl && blankEl.checked };
		Object.keys( info.words ).forEach( function ( key ) { out.words[ key ] = field( key ); } );
		if ( info.rows ) {
			for ( var i = 0; i < parseInt( made().count, 10 ); i++ ) {
				var row = {};
				Object.keys( info.rows[ 2 ] ).forEach( function ( key ) { row[ key ] = field( 'row' + i + key ); } );
				if ( 'price' === info.kind ) {
					row.price = row.price.replace( /[$ ]/g, '' ).slice( 0, info.rows[ 2 ].price[ 1 ] );
				}
				out.rows.push( row );
			}
		}
		return out;
	}

	function typedRows( rows ) {
		return rows.some( function ( row ) { return Object.keys( row ).some( function ( key ) { return row[ key ]; } ); } );
	}

	/** The piece the way market-kit.js takes it. A sample stands in until they type: the cart asks for the real words. */
	function shown() {
		var f = fields();
		var words = f.words, rows = f.rows, picks = made();
		if ( f.blank ) {
			words.name = '';
		} else if ( 'name' in words && ! words.name ) {
			words.name = { clicker: 'YEFFO', spinner: 'YOUR NAME', egg: 'NAME' }[ info.kind ] || 'Your Shop';
			if ( info.counted ) {
				picks[ info.counted ] = String( words.name.length );
			}
		}
		if ( info.rows && ! typedRows( rows ) ) {
			rows = rows.map( function ( row, i ) {
				var out = {};
				Object.keys( info.rows[ 2 ] ).forEach( function ( key ) {
					var examples = info.rows[ 2 ][ key ][ 2 ];
					out[ key ] = examples[ i % examples.length ];
				} );
				return out;
			} );
		}
		return { kind: info.kind, made: picks, words: words, rows: rows, font: f.font, icon: f.icon };
	}

	function color( part ) {
		var slot = root.querySelector( '[data-yp-part="' + part + '"]' );
		return slot ? slot.querySelector( 'input[type="radio"]:checked' ) : null;
	}

	function partName( part ) {
		return '“' + root.querySelector( '[data-yp-part="' + part + '"] .yp-print-slot__label strong' ).textContent + '”';
	}

	/** The same check as colors_error() in class-print-kit.php, while they pick. */
	function colorProblem() {
		var clash = info.clash.filter( function ( pair ) {
			return used( pair[ 0 ] ) && used( pair[ 1 ] ) && color( pair[ 0 ] ) && color( pair[ 1 ] ) && color( pair[ 0 ] ).value === color( pair[ 1 ] ).value;
		} )[ 0 ];
		return clash ? partName( clash[ 0 ] ) + ' and ' + partName( clash[ 1 ] ) + ' are the same color, so one wouldn’t show. Pick another color for one of them.' : '';
	}

	/** What still has to be typed before it can go in the cart. */
	function wordProblem() {
		var f = fields();
		if ( info.need && ! f.blank && ! f.words[ Object.keys( info.words )[ 0 ] ] ) {
			return info.need;
		}
		if ( info.rows && ! typedRows( f.rows ) ) {
			return 'Type what goes on at least one of them.';
		}
		var odd = 'price' === info.kind ? f.rows.findIndex( function ( row ) { return ! /^[0-9.]*$/.test( row.price ); } ) : -1;
		return -1 === odd ? '' : 'The price on stand ' + ( odd + 1 ) + ' can only be numbers and a dot, like 18 or 4.50.';
	}

	root.ypKit = {
		size: size,
		price: function () { return YPKit.price( info.base, info.adds, made() ); },
		canName: function () { return false; },
		unused: function ( part ) { return ! used( part ); },
		problem: function () { return colorProblem() || wordProblem(); },
		fields: fields
	};

	function note() {
		var f = fields();
		var sample = ( info.need && ! f.blank && ! f.words.name ) || ( info.rows && ! typedRows( f.rows ) );
		var warning = colorProblem() || ( info.rows && typedRows( f.rows ) ? wordProblem() : '' );
		var more = info.rows && f.rows.length > 3 && 'price' === info.kind ? 'The picture shows the first three.' : ( 'clip' === info.kind ? 'The picture shows the first one.' : '' );
		noteEl.textContent = warning || ( sample ? 'The picture shows sample words until you type yours. ' : '' ) + more;
		noteEl.classList.toggle( 'is-warning', !! warning );
		box.querySelectorAll( '[data-yp-kit-row]' ).forEach( function ( el ) {
			el.hidden = parseInt( el.getAttribute( 'data-yp-kit-row' ), 10 ) >= f.rows.length;
		} );
		Object.keys( info.words ).forEach( function ( key ) { box.querySelector( '[data-yp-kit-box="' + key + '"]' ).hidden = ! used( key ); } );
		if ( blankEl ) {
			box.querySelector( '[data-yp-kit-box="name"]' ).hidden = blankEl.checked;
		}
	}

	form.addEventListener( 'change', note );
	form.addEventListener( 'input', note );
	note();

	/* ---------- The live 3D picture ---------- */

	var cfg = window.yeffoprintVault;
	var stageEl = root.querySelector( '[data-yp-3d]' );
	try {
		if ( ! cfg || ! stageEl || ! document.createElement( 'canvas' ).getContext( 'webgl2' ) ) {
			return;
		}
	} catch ( e ) {
		return;
	}

	var mediaEl = root.querySelector( '.yp-print__media' );
	var viewsEl = root.querySelector( '[data-yp-3d-views]' );
	var viewButtons = Array.prototype.slice.call( root.querySelectorAll( '[data-yp-3d-view]' ) );
	var badgeEl = stageEl.querySelector( '[data-yp-3d-badge]' );
	var preview = null, tools = null, model = null, builder = null, starting = null;
	var view = viewButtons[ 0 ].getAttribute( 'data-yp-3d-view' ), built = '', wanted = '', token = 0, timer = null;

	function paint() {
		// What it's shown with, not for sale.
		var colors = { paper: { name: '', hex: '#ffffff', finish: 'matte' }, wood: { name: '', hex: '#b98a55', finish: 'matte' }, dark: { name: '', hex: '#2b2d31', finish: 'matte' }, metal: { name: '', hex: '#c3c8ce', finish: 'silk' } };
		root.querySelectorAll( '[data-yp-part]' ).forEach( function ( slot ) {
			var input = slot.querySelector( 'input[type="radio"]:checked' );
			if ( input ) {
				colors[ slot.getAttribute( 'data-yp-part' ) ] = { name: input.getAttribute( 'data-name' ), hex: input.getAttribute( 'data-hex' ), finish: input.getAttribute( 'data-finish' ) };
			}
		} );
		preview.colors( colors );
	}

	function build() {
		var want = JSON.stringify( [ size(), shown() ] );
		if ( ! preview || want === wanted ) {
			return;
		}
		if ( want === built ) {
			token++; // Back to what's showing: drop anything on its way.
			wanted = '';
			stageEl.classList.remove( 'is-loading' );
			paint();
			return;
		}
		wanted = want;
		var mine = ++token;
		var piece = shown();
		stageEl.classList.add( 'is-loading' );
		tools.kitWords( model.texts( piece ), cfg.fonts ).then( function ( words ) {
			return mine === token ? builder.ask( 'kit', { line: info.line, kit: piece, words: words } ) : null;
		} ).then( function ( made ) {
			if ( mine !== token ) {
				return; // The customer has changed something since.
			}
			stageEl.classList.remove( 'is-loading' );
			wanted = '';
			if ( made && made.ok ) {
				built = want;
				preview.model( made );
				paint();
			}
		} ).catch( function () {
			if ( mine === token ) {
				stageEl.classList.remove( 'is-loading' );
				wanted = '';
				if ( ! built ) {
					show( 'photo' ); // Never drew anything: keep the photo.
					viewsEl.hidden = true;
				}
			}
		} );
	}

	function buildSoon( wait ) {
		clearTimeout( timer );
		timer = setTimeout( build, wait );
	}

	function start() {
		starting = starting || Promise.all( [ import( cfg.art ), import( cfg[ info.line ] ), window.YPVaultPreview( stageEl.querySelector( '[data-yp-3d-canvas]' ), cfg ) ] ).then( function ( all ) {
			tools = all[ 0 ];
			model = all[ 1 ];
			builder = tools.builder( cfg.worker );
			// So each lettering button shows its own style. No harm if one doesn't load.
			tools.kitWords( Object.keys( info.fonts ).map( function ( font ) { return { key: font, text: 'a', w: 5, h: 5, font: font }; } ), cfg.fonts ).catch( function () {} );
			preview = all[ 2 ];
		} );
		return starting;
	}

	function show( next ) {
		var is3d = 'photo' !== next;
		mediaEl.classList.toggle( 'is-3d', is3d );
		stageEl.hidden = ! is3d;
		viewButtons.forEach( function ( b ) {
			var on = b.getAttribute( 'data-yp-3d-view' ) === next;
			b.classList.toggle( 'is-on', on );
			b.setAttribute( 'aria-pressed', on ? 'true' : 'false' );
		} );
		if ( ! is3d ) {
			if ( preview ) {
				preview.pause();
			}
			return;
		}
		view = next;
		start().then( function () {
			preview.view( view );
			preview.resume();
			build();
		} ).catch( function () {
			stageEl.hidden = true;
			mediaEl.classList.remove( 'is-3d' );
			viewsEl.hidden = true;
		} );
	}

	viewButtons.forEach( function ( b ) {
		b.addEventListener( 'click', function () { show( b.getAttribute( 'data-yp-3d-view' ) ); } );
	} );

	function flash( text ) {
		badgeEl.textContent = text;
		clearTimeout( flash.t );
		flash.t = setTimeout( function () { badgeEl.textContent = badgeEl.getAttribute( 'data-default' ); }, 1800 );
	}

	form.addEventListener( 'change', function ( event ) {
		var slot = event.target.closest( '[data-yp-part]' );
		if ( slot ) {
			flash( slot.querySelector( '.yp-print-slot__label strong' ).textContent + ': ' + ( event.target.getAttribute( 'data-name' ) || '' ) );
		}
		buildSoon( 30 );
	} );
	form.addEventListener( 'input', function ( event ) {
		if ( event.target.hasAttribute( 'data-yp-kit-field' ) ) {
			buildSoon( 500 );
		}
	} );

	viewsEl.hidden = false;
	show( view );
}() );
