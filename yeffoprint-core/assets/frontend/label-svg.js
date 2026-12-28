/**
 * Draws an SVG label template (YeffoPrint_Label_Svg) live: customer
 * colors set CSS variables, customer text fills the {slots} and shrinks
 * to its fit box. Shared by the product page (configurator.js) and the
 * admin app's Template drawer.
 *
 *   var label = YPLabelSvg.mount( containerEl, svgPayload, {
 *     colors: { bg: '#0D1B4C', 'stripe-1': '#EC008C' },
 *     values: { 'compound-name': 'BPC-157' },
 *     placeholders: { 'compound-name': 'Compound Name' },
 *     font: 'Inter',            // Template's preview font, used as a fallback
 *     qrUrl: function ( text ) { return '...png'; },
 *     hideEmpty: true,          // Blank spots print nothing (production view)
 *     note: 'Inject 0.25 mL daily', // The label's extra text in the file's box-note spot (production view)
 *     noteField: 'design-notes', // Or: take that text from this field's value (customer preview)
 *     logoUrl: function ( code ) { return '...png'; } // Customer logo picture (logo-<spot> rectangles)
 *   } );
 *   label.logoSpots() -> [ { key, label, blocked } ]  (blocked: the QR code is using that room)
 *   label.setColors( {...} ); label.setValues( {...} ); label.setNote( '...' ); label.highlight( 'stripe-1' );
 *
 * The file itself was cleaned on upload (no scripts, no outside URLs);
 * every mount gets its own id suffix so several copies of one file
 * (colorway tiles) never share gradients or clip paths.
 */
( function () {
	'use strict';

	var counter = 0;

	/** Gives every id in the file (and every reference to it) a per-copy suffix. */
	function uniqueIds( markup ) {
		var suffix = '-yp' + ( ++counter );
		var ids = [];
		markup.replace( /\sid="([^"]+)"/g, function ( m, id ) {
			ids.push( id );
			return m;
		} );
		if ( ! ids.length ) {
			return markup;
		}
		var escaped = ids.map( function ( id ) {
			return id.replace( /[.*+?^${}()|[\]\\]/g, '\\$&' );
		} );
		var refRe = new RegExp( '(url\\(\\s*[\'"]?#|href="#)(' + escaped.join( '|' ) + ')(?=[\'")\\s]|")', 'g' );
		return markup
			.replace( /\sid="([^"]+)"/g, function ( m, id ) { return ' id="' + id + suffix + '"'; } )
			.replace( refRe, function ( m, prefix, id ) { return prefix + id + suffix; } );
	}

	/**
	 * Splits a slot's text into pieces at its separators ("LOT {batch} · EXP {exp}"
	 * -> "LOT {batch}", "EXP {exp}"), so a piece the customer left blank can
	 * drop off with its fixed words while the rest still prints.
	 */
	var PIECE_SPLIT = /(\s+[\u00b7\u2022|\/]\s+|\s{2,})/;

	/**
	 * [piece, separator, piece, ...]. Also splits after a {field} that is
	 * followed by another one with only a space between ("LOT: {batch} EXP: {exp}").
	 */
	function splitPieces( template ) {
		var out = [];
		template.split( PIECE_SPLIT ).forEach( function ( bit, n ) {
			if ( n % 2 ) {
				out.push( bit );
				return;
			}
			var re = /\}(\s+)(?=[^{}]*\{)/g;
			var start = 0;
			var m;
			while ( ( m = re.exec( bit ) ) ) {
				out.push( bit.slice( start, m.index + 1 ), m[ 1 ] );
				start = m.index + m[ 0 ].length;
			}
			out.push( bit.slice( start ) );
		} );
		return out;
	}

	function fillPiece( piece, slotFields, values, placeholders ) {
		var hasSlot = false;
		var anyValue = false;
		var text = piece.replace( /\{([a-z0-9_-]+)\}/g, function ( m, slot ) {
			hasSlot = true;
			var fieldId = slotFields[ slot ];
			var value = fieldId && values[ fieldId ] ? String( values[ fieldId ] ).trim() : '';
			if ( value ) {
				anyValue = true;
				return value;
			}
			return fieldId && placeholders[ fieldId ] ? placeholders[ fieldId ] : '';
		} );
		return { text: text, hasSlot: hasSlot, anyValue: anyValue };
	}

	function fillSlot( template, slotFields, values, placeholders ) {
		var bits = splitPieces( template );
		var pieces = [];
		for ( var i = 0; i < bits.length; i += 2 ) {
			var filled = fillPiece( bits[ i ], slotFields, values, placeholders );
			filled.sep = i > 0 ? bits[ i - 1 ] : '';
			pieces.push( filled );
		}
		var anyValue = pieces.some( function ( p ) { return p.anyValue; } );
		// Once something is filled in, a piece whose fields are all blank
		// drops off (no lone "LOT" beside a real EXP date).
		if ( anyValue ) {
			pieces = pieces.filter( function ( p ) { return ! p.hasSlot || p.anyValue; } );
		}
		var text = pieces.map( function ( p, n ) {
			return ( n > 0 ? p.sep : '' ) + p.text;
		} ).join( '' );
		return { text: text.replace( /\s{2,}/g, ' ' ).trim(), anyValue: anyValue };
	}

	/** A wrap box only breaks the line when one line would shrink below this. */
	var WRAP_BELOW = 0.8;

	function mount( container, payload, options ) {
		options = options || {};
		container.innerHTML = uniqueIds( payload.markup );
		var svg = container.querySelector( 'svg' );
		if ( ! svg ) {
			return null;
		}
		svg.setAttribute( 'role', 'img' );
		svg.setAttribute( 'preserveAspectRatio', 'xMidYMid meet' );
		svg.style.display = 'block';
		svg.style.width = '100%';
		svg.style.height = '100%';

		var slotFields = payload.slot_fields || {};
		var state = { colors: {}, values: {}, placeholders: options.placeholders || {}, note: options.note || '' };

		var slotEls = Array.prototype.slice.call( svg.querySelectorAll( '[data-yp-slot]' ) ).map( function ( el ) {
			var family = window.getComputedStyle( el ).fontFamily || '';
			if ( options.font ) {
				el.style.fontFamily = ( family ? family + ', ' : '' ) + '"' + options.font + '", sans-serif';
			}
			// The design's own size, read before anything is shrunk.
			return { el: el, template: el.getAttribute( 'data-yp-slot' ), baseSize: parseFloat( window.getComputedStyle( el ).fontSize ) || 0, box: null };
		} );

		// A fit box placed right before a slot's own text belongs to that
		// text (2026-12-11: one label can show the name twice, big in a
		// panel and small in a side column, each with its own box).
		var ownedBoxes = [];
		slotEls.forEach( function ( slot ) {
			var prev = slot.el.previousElementSibling;
			if ( ! prev || ! prev.hasAttribute( 'data-yp-box' ) ) {
				return;
			}
			var name = prev.getAttribute( 'data-yp-box' );
			var wrap = /-wrap$/.test( name );
			if ( slot.template.indexOf( '{' + name.replace( /-wrap$/, '' ) + '}' ) !== -1 ) {
				slot.box = prev;
				slot.wrap = wrap;
				ownedBoxes.push( prev );
			}
		} );

		// Otherwise a fit box belongs to the slot whose template uses that {name}.
		Array.prototype.forEach.call( svg.querySelectorAll( '[data-yp-box]' ), function ( box ) {
			if ( ownedBoxes.indexOf( box ) !== -1 ) {
				return;
			}
			var name = box.getAttribute( 'data-yp-box' );
			// `box-compound-wrap`: the same fit box, but a long value may
			// break onto a second line instead of shrinking all the way.
			var wrap = /-wrap$/.test( name );
			if ( wrap ) {
				name = name.replace( /-wrap$/, '' );
			}
			slotEls.forEach( function ( slot ) {
				if ( ! slot.box && slot.template.indexOf( '{' + name + '}' ) !== -1 ) {
					slot.box = box;
					slot.wrap = wrap;
				}
			} );
		} );

		var qrRect = svg.querySelector( '[data-yp-qr]' );
		var qrImage = null;
		if ( qrRect ) {
			qrImage = document.createElementNS( 'http://www.w3.org/2000/svg', 'image' );
			[ 'x', 'y', 'width', 'height', 'transform' ].forEach( function ( attr ) {
				if ( qrRect.hasAttribute( attr ) ) {
					qrImage.setAttribute( attr, qrRect.getAttribute( attr ) );
				}
			} );
			qrImage.setAttribute( 'preserveAspectRatio', 'xMidYMid meet' );
			qrImage.style.display = 'none';
			qrRect.parentNode.insertBefore( qrImage, qrRect.nextSibling );
		}

		/*
		 * Customer logo (direct request 2026-12-10): each `logo-<spot>`
		 * rectangle is a place the logo can go. The `logo` field's value
		 * is CODE|spot|size|color; the logo fits the rectangle (S/M/L =
		 * 70/85/100%), centered. "text" color paints it one color, the
		 * label's Text pick. A spot that overlaps the QR spot can't be
		 * used while a QR code prints.
		 */
		var LOGO_SCALE = { s: 0.7, m: 0.85, l: 1 };
		var logoSpots = [];
		var logoFilterId = '';
		Array.prototype.forEach.call( svg.querySelectorAll( '[data-yp-logo]' ), function ( rect ) {
			var image = document.createElementNS( 'http://www.w3.org/2000/svg', 'image' );
			if ( rect.hasAttribute( 'transform' ) ) {
				image.setAttribute( 'transform', rect.getAttribute( 'transform' ) );
			}
			image.setAttribute( 'preserveAspectRatio', 'xMidYMid meet' );
			image.setAttribute( 'data-yp-logo-image', '' );
			image.style.display = 'none';
			rect.parentNode.insertBefore( image, rect.nextSibling );
			var key = rect.getAttribute( 'data-yp-logo' );
			var named = ( payload.logos || [] ).filter( function ( l ) { return l.key === key; } )[ 0 ];
			logoSpots.push( { key: key, label: named ? named.label : key, rect: rect, image: image } );
		} );
		if ( logoSpots.length ) {
			logoFilterId = 'yp-logo-mono-' + ( ++counter );
			var defs = svg.querySelector( 'defs' ) || svg.insertBefore( document.createElementNS( 'http://www.w3.org/2000/svg', 'defs' ), svg.firstChild );
			var filter = document.createElementNS( 'http://www.w3.org/2000/svg', 'filter' );
			filter.setAttribute( 'id', logoFilterId );
			filter.setAttribute( 'color-interpolation-filters', 'sRGB' );
			// Falls back to the file's own text color when no pick is set.
			var textDefault = /var\(--yp-text,\s*(#[0-9a-fA-F]{3,8})\)/.exec( payload.markup || '' );
			filter.innerHTML = '<feFlood style="flood-color: var(--yp-text, ' + ( textDefault ? textDefault[ 1 ] : '#000000' ) + ')" result="ink"/><feComposite in="ink" in2="SourceAlpha" operator="in"/>';
			defs.appendChild( filter );
		}

		function rectBox( el ) {
			var n = function ( a ) { return parseFloat( el.getAttribute( a ) ) || 0; };
			return { x: n( 'x' ), y: n( 'y' ), w: n( 'width' ), h: n( 'height' ) };
		}

		function overlapsQr( spot ) {
			if ( ! qrRect ) {
				return false;
			}
			var a = rectBox( spot.rect );
			var b = rectBox( qrRect );
			return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
		}

		/** { code, spot, size, color } from the logo field, or null. */
		function logoValue() {
			var field = slotFields.logo;
			var m = field ? /^([A-Z0-9]{12})\|([a-z0-9-]+)\|(s|m|l)\|(orig|text)/.exec( String( state.values[ field ] || '' ) ) : null;
			return m ? { code: m[ 1 ], spot: m[ 2 ], size: m[ 3 ], color: m[ 4 ] } : null;
		}

		function renderLogo( qrOn ) {
			var logo = logoValue();
			var shownIn = '';
			logoSpots.forEach( function ( spot ) {
				var on = !! logo && logo.spot === spot.key && !! options.logoUrl && ! ( qrOn && overlapsQr( spot ) );
				spot.blocked = qrOn && overlapsQr( spot );
				if ( ! on ) {
					spot.image.style.display = 'none';
					return;
				}
				var box = rectBox( spot.rect );
				var k = LOGO_SCALE[ logo.size ] || 1;
				spot.image.setAttribute( 'x', box.x + box.w * ( 1 - k ) / 2 );
				spot.image.setAttribute( 'y', box.y + box.h * ( 1 - k ) / 2 );
				spot.image.setAttribute( 'width', box.w * k );
				spot.image.setAttribute( 'height', box.h * k );
				spot.image.setAttribute( 'href', options.logoUrl( logo.code ) );
				if ( 'text' === logo.color ) {
					spot.image.setAttribute( 'filter', 'url(#' + logoFilterId + ')' );
				} else {
					spot.image.removeAttribute( 'filter' );
				}
				spot.image.style.display = '';
				shownIn = spot.key;
			} );
			Array.prototype.forEach.call( svg.querySelectorAll( '[data-yp-logostate]' ), function ( el ) {
				var here = el.getAttribute( 'data-yp-logostate' ) === shownIn;
				// logo-<spot>-off groups hide while the logo is there; -on groups show.
				el.style.display = ( el.hasAttribute( 'data-yp-logooff' ) ? ! here : here ) ? '' : 'none';
			} );
		}

		/*
		 * Design note (2026-12-09, Jeff): each label's own Design Notes
		 * (dosing instructions) print on it when ticked in the production view.
		 * The file's `box-note` rectangle is the spot; the note wraps
		 * onto as many lines as it needs and shrinks until it fits.
		 * Groups marked note-off hide and note-on show while it prints.
		 * `box-note-room` (optional) is all the space a note may ever use:
		 * it then takes whatever the QR code, logo and Yes / No wording
		 * printing on this label leave free there, so it prints as big as
		 * it can (owner report 2026-12-27, Labs).
		 */
		var noteBox = svg.querySelector( '[data-yp-box="note"]' );
		var noteRoom = svg.querySelector( '[data-yp-box="note-room"]' );
		var noteEl = null;
		var NOTE_LEAD = 1.15;

		/** The empty rectangles left in `box-note-room`, each as large as it can be. */
		function freeNoteBoxes() {
			var room = noteRoom.getBBox();
			var matrix = noteRoom.getScreenCTM();
			if ( ! room.width || ! room.height || ! matrix ) {
				return [];
			}
			var toRoom = matrix.inverse();
			var gap = room.width * 0.025;
			var free = [ { x: room.x, y: room.y, width: room.width, height: room.height } ];
			Array.prototype.forEach.call( svg.querySelectorAll( '[data-yp-qr] + image, [data-yp-logo-image], [data-yp-show]' ), function ( el ) {
				var seen = el.getBoundingClientRect();
				if ( ! seen.width || ! seen.height ) {
					return; // Not printing on this label.
				}
				var a = new DOMPoint( seen.left, seen.top ).matrixTransform( toRoom );
				var b = new DOMPoint( seen.right, seen.bottom ).matrixTransform( toRoom );
				var left = Math.min( a.x, b.x ) - gap;
				var right = Math.max( a.x, b.x ) + gap;
				var top = Math.min( a.y, b.y ) - gap;
				var bottom = Math.max( a.y, b.y ) + gap;
				var next = [];
				free.forEach( function ( f ) {
					var endX = f.x + f.width;
					var endY = f.y + f.height;
					if ( left >= endX || right <= f.x || top >= endY || bottom <= f.y ) {
						next.push( f );
						return;
					}
					next.push(
						{ x: f.x, y: f.y, width: left - f.x, height: f.height },
						{ x: right, y: f.y, width: endX - right, height: f.height },
						{ x: f.x, y: f.y, width: f.width, height: top - f.y },
						{ x: f.x, y: bottom, width: f.width, height: endY - bottom }
					);
				} );
				free = next.filter( function ( f ) { return f.width > 0 && f.height > 0; } );
			} );
			return free;
		}

		function renderNote() {
			var text = String( state.note || '' ).trim();
			var on = !! ( text && noteBox );
			Array.prototype.forEach.call( svg.querySelectorAll( '[data-yp-note]' ), function ( el ) {
				var showWhen = 'on' === el.getAttribute( 'data-yp-note' );
				el.style.display = showWhen === on ? '' : 'none';
			} );
			if ( noteEl ) {
				noteEl.remove();
				noteEl = null;
			}
			if ( ! on ) {
				return;
			}
			var box = noteBox.getBBox();
			if ( ! box.width || ! box.height ) {
				return; // Not on screen yet; refit() draws it once it is.
			}
			var sample = svg.querySelector( '[data-yp-slot]' );
			var textPart = ( payload.parts || [] ).filter( function ( p ) { return 'text' === p.key; } )[ 0 ];
			noteEl = document.createElementNS( 'http://www.w3.org/2000/svg', 'text' );
			noteEl.setAttribute( 'data-yp-note-text', '1' );
			if ( noteBox.hasAttribute( 'transform' ) ) {
				noteEl.setAttribute( 'transform', noteBox.getAttribute( 'transform' ) );
			}
			// data-note-part="color-band-text" paints the note with that color part instead (text on a dark band);
			// a #HEX paints it that one color, for a spot on art customers can't recolor.
			// The customer payload carries no part defaults, so read the file's own
			// var(--yp-text,#HEX) fallback. The first slot can sit on a pill in a
			// different color (Pure: purple strength on a white pill) and would
			// paint the note the same color as the background.
			var fileDefault = function ( key ) {
				var m = new RegExp( 'var\\(--yp-' + key + ',\\s*(#[0-9a-fA-F]{3,8})\\)' ).exec( payload.markup || '' );
				return m ? m[ 1 ] : '';
			};
			var notePartKey = noteBox.getAttribute( 'data-note-part' );
			var notePart = notePartKey ? ( payload.parts || [] ).filter( function ( p ) { return p.key === notePartKey; } )[ 0 ] : null;
			noteEl.style.fill = /^#[0-9a-f]{6}$/i.test( notePartKey || '' ) ? notePartKey : notePart
				? 'var(--yp-' + notePart.key + ', ' + ( notePart.default || fileDefault( notePart.key ) || '#fff' ) + ')'
				: 'var(--yp-text, ' + ( ( textPart && textPart.default ) || fileDefault( 'text' ) || ( sample ? window.getComputedStyle( sample ).fill : '' ) || '#000' ) + ')';
			noteEl.style.fontFamily = sample ? window.getComputedStyle( sample ).fontFamily : 'Arial, Helvetica, sans-serif';
			noteEl.style.fontWeight = '700';
			// text-anchor="middle" / "end" on the note rect centers / right-aligns the note.
			var noteAnchor = noteBox.getAttribute( 'text-anchor' ) || 'start';
			noteEl.setAttribute( 'text-anchor', noteAnchor );
			noteBox.parentNode.insertBefore( noteEl, noteBox.nextSibling );

			// Biggest size: the box's own font-size if the file sets one, else half its height.
			var maxSize = parseFloat( noteBox.getAttribute( 'font-size' ) ) || box.height / 2;
			var measure = function ( line ) {
				noteEl.textContent = line;
				return noteEl.getComputedTextLength();
			};
			var paragraphs = text.split( /\n+/ );
			// The biggest text that fits a spot: { size, lines, fits }.
			var noteLayout = function ( spot ) {
				var size = maxSize;
				var lines = [];
				var fits = false;
				for ( var step = 0; step < 80; step++ ) {
					noteEl.style.fontSize = size + 'px';
					lines = [];
					paragraphs.forEach( function ( para ) {
						var cur = '';
						para.split( /\s+/ ).filter( Boolean ).forEach( function ( word ) {
							var next = cur ? cur + ' ' + word : word;
							if ( ! cur || measure( next ) <= spot.width ) {
								cur = next;
							} else {
								lines.push( cur );
								cur = word;
							}
						} );
						if ( cur ) {
							lines.push( cur );
						}
					} );
					var widest = lines.reduce( function ( m, l ) { return Math.max( m, measure( l ) ); }, 0 );
					var tall = lines.length * NOTE_LEAD * size - ( NOTE_LEAD - 1 ) * size;
					if ( widest <= spot.width && tall <= spot.height ) {
						fits = true;
						break;
					}
					size *= 0.96;
				}
				return { size: size, lines: lines, fits: fits };
			};
			var layout = noteLayout( box );
			if ( noteRoom ) {
				maxSize = parseFloat( noteRoom.getAttribute( 'font-size' ) ) || maxSize;
				freeNoteBoxes().forEach( function ( spot ) {
					var tried = noteLayout( spot );
					// A thin side column reads badly, so it has to be clearly bigger to win.
					tried.score = tried.size * ( spot.width < noteRoom.getBBox().width / 2 ? 0.75 : 1 );
					if ( tried.fits && ( ! layout.fits || tried.score > ( layout.score || layout.size ) ) ) {
						layout = tried;
						box = spot;
					}
				} );
			}
			var size = layout.size;
			var lines = layout.lines;
			noteEl.style.fontSize = size + 'px';
			noteEl.textContent = '';
			var total = lines.length * NOTE_LEAD * size - ( NOTE_LEAD - 1 ) * size;
			// Centered on the box; ~0.8em puts the first baseline under the cap height.
			var y = box.y + ( box.height - total ) / 2 + size * 0.8;
			lines.forEach( function ( line, i ) {
				var span = document.createElementNS( 'http://www.w3.org/2000/svg', 'tspan' );
				span.setAttribute( 'x', noteAnchor === 'middle' ? box.x + box.width / 2 : ( noteAnchor === 'end' ? box.x + box.width : box.x ) );
				span.setAttribute( 'y', y + i * NOTE_LEAD * size );
				span.textContent = line;
				noteEl.appendChild( span );
			} );
		}

		/*
		 * Text flows (2026-12-21): a `data-flow` rectangle holds several
		 * lines or paragraphs that wrap and shrink together, so a long
		 * ingredient list makes room for itself instead of running into
		 * the storage line under it. Rules: class-label-svg.php.
		 */
		var FLOW_LEAD = 1.12;
		var FLOW_GAP = 0.22; // Between paragraphs, in ems.
		var MARK_PAD = 0.14; // Highlight around a marked paragraph, in ems.
		var flows = Array.prototype.slice.call( svg.querySelectorAll( '[data-flow]' ) ).map( function ( rect ) {
			var lines = [];
			try {
				lines = JSON.parse( rect.getAttribute( 'data-flow' ) ) || [];
			} catch ( e ) {} // Not a list we can read: draws nothing.
			var text = document.createElementNS( 'http://www.w3.org/2000/svg', 'text' );
			if ( rect.hasAttribute( 'transform' ) ) {
				text.setAttribute( 'transform', rect.getAttribute( 'transform' ) );
			}
			var family = rect.getAttribute( 'font-family' );
			if ( family || options.font ) {
				text.style.fontFamily = ( family ? family + ', ' : '' ) + ( options.font ? '"' + options.font + '", ' : '' ) + 'sans-serif';
			}
			rect.parentNode.insertBefore( text, rect.nextSibling );
			return { rect: rect, lines: lines, text: text, marks: Array.prototype.filter.call( ( rect.closest( '[data-yp-qrstate]' ) || svg ).querySelectorAll( '[data-flow-mark]' ), function ( mark ) {
				return lines.some( function ( line ) { return line.mark === mark.getAttribute( 'data-flow-mark' ); } );
			} ) };
		} );

		/** The lines that print now: [ { runs: [ [ word, bold ] ], size, faded, mark } ]. */
		function flowParagraphs( flow ) {
			var out = [];
			flow.lines.forEach( function ( line ) {
				var valueOf = function ( id ) { return String( state.values[ slotFields[ id ] ] || '' ).trim(); };
				if ( line.when && 'yes' !== valueOf( line.when ).toLowerCase() ) {
					return;
				}
				// Still blank: the preview shows the field's example in its place.
				var values = state.values;
				var example = line.needs && ! options.hideEmpty && '' === valueOf( line.needs ) ? state.placeholders[ slotFields[ line.needs ] ] : '';
				if ( example ) {
					values = Object.assign( {}, values );
					values[ slotFields[ line.needs ] ] = example;
				}
				var filled = line.note
					? { text: String( state.note || '' ).replace( /\s+/g, ' ' ).trim(), anyValue: true }
					: fillSlot( line.text || '', slotFields, values, state.placeholders );
				var hasSlot = /\{/.test( line.text || '' );
				var printed = line.needs ? '' !== valueOf( line.needs ) : ( ! hasSlot || filled.anyValue );
				if ( ! filled.text || ( ! printed && ( options.hideEmpty || ( line.needs && ! example ) ) ) ) {
					return;
				}
				var words = [];
				var add = function ( text, weight ) {
					text.split( /\s+/ ).filter( Boolean ).forEach( function ( word ) { words.push( [ word, weight ] ); } );
				};
				add( line.lead || '', 700 );
				add( filled.text, line.note ? 700 : ( line.weight || 400 ) );
				out.push( { words: words, size: line.size || 1, faded: ! printed, mark: line.mark || '' } );
			} );
			return out;
		}

		function renderFlow( flow ) {
			var box = rectBox( flow.rect );
			var paragraphs = flowParagraphs( flow );
			flow.text.textContent = '';
			flow.marks.forEach( function ( mark ) { mark.style.display = 'none'; } );
			if ( ! paragraphs.length || ! box.w || ! box.h ) {
				return;
			}

			// Every word once at 100 units; everything after that is arithmetic.
			var probe = document.createElementNS( 'http://www.w3.org/2000/svg', 'tspan' );
			flow.text.appendChild( probe );
			flow.text.style.fontSize = '100px';
			var widths = {};
			var width = function ( word, weight ) {
				var key = weight + '|' + word;
				if ( null == widths[ key ] ) {
					probe.style.fontWeight = weight;
					probe.textContent = word;
					widths[ key ] = probe.getComputedTextLength() / 100;
				}
				return widths[ key ];
			};
			var space = width( 'n\u00a0n', 400 ) - width( 'nn', 400 );
			if ( ! space ) {
				flow.text.textContent = '';
				return; // Not on screen yet; refit() draws it once it is.
			}

			var centered = 'middle' === flow.rect.getAttribute( 'text-anchor' );

			/** Lines a paragraph takes in this much room (ems); 0 when a word alone is too wide. */
			function lineCount( p, room ) {
				var count = 1;
				var used = 0;
				for ( var i = 0; i < p.words.length; i++ ) {
					var ww = width( p.words[ i ][ 0 ], p.words[ i ][ 1 ] );
					if ( ww > room ) {
						return 0;
					}
					if ( used && used + space + ww > room ) {
						count++;
						used = ww;
					} else {
						used += ( used ? space : 0 ) + ww;
					}
				}
				return count;
			}

			function layout( size ) {
				var y = 0;
				var fits = true;
				var lines = [];
				var blocks = [];
				paragraphs.forEach( function ( p, n ) {
					var em = size * p.size;
					var pad = p.mark ? MARK_PAD * em : 0;
					var room = ( box.w - 2 * pad ) / em;
					if ( n ) {
						y += FLOW_GAP * size;
					}
					var top = y;
					y += pad;
					// Centered lines break evenly ("... as a / Preservative" reads badly).
					if ( centered ) {
						var count = lineCount( p, room );
						for ( var tighter = room * 0.97; count > 1 && lineCount( p, tighter ) === count; tighter *= 0.97 ) {
							room = tighter;
						}
					}
					var cur = null;
					var push = function () {
						lines.push( { words: cur.words, width: cur.width * em, y: y, em: em, pad: pad, faded: p.faded } );
						y += FLOW_LEAD * em;
					};
					p.words.forEach( function ( w ) {
						var ww = width( w[ 0 ], w[ 1 ] );
						if ( ww > room ) {
							fits = false;
						}
						if ( cur && cur.width + space + ww <= room ) {
							cur.words.push( w );
							cur.width += space + ww;
							return;
						}
						if ( cur ) {
							push();
						}
						cur = { words: [ w ], width: ww };
					} );
					push();
					y += pad;
					if ( p.mark ) {
						blocks.push( { mark: p.mark, top: top, height: y - top, faded: p.faded } );
					}
				} );
				return { fits: fits && y <= box.h, height: y, lines: lines, blocks: blocks };
			}

			var size = parseFloat( flow.rect.getAttribute( 'font-size' ) ) || box.h / 2;
			var laid = layout( size );
			for ( var step = 0; step < 150 && ! laid.fits; step++ ) {
				size *= 0.98;
				laid = layout( size );
			}

			flow.text.textContent = '';
			var top = box.y + ( 'middle' === flow.rect.getAttribute( 'data-flow-align' ) ? Math.max( 0, ( box.h - laid.height ) / 2 ) : 0 );
			laid.lines.forEach( function ( line ) {
				var x = centered ? box.x + ( box.w - line.width ) / 2 : box.x + line.pad;
				line.words.forEach( function ( w, i ) {
					// One tspan per run of the same weight, each placed by hand.
					var ww = width( w[ 0 ], w[ 1 ] ) * line.em;
					var prev = i ? flow.text.lastChild : null;
					if ( prev && line.words[ i - 1 ][ 1 ] === w[ 1 ] ) {
						prev.textContent += ' ' + w[ 0 ];
					} else {
						var span = document.createElementNS( 'http://www.w3.org/2000/svg', 'tspan' );
						span.setAttribute( 'x', x );
						span.setAttribute( 'y', top + line.y + line.em * 0.84 );
						span.style.fontSize = line.em + 'px';
						span.style.fontWeight = w[ 1 ];
						if ( line.faded ) {
							span.style.fillOpacity = '0.45';
						}
						span.textContent = w[ 0 ];
						flow.text.appendChild( span );
					}
					x += ww + space * line.em;
				} );
			} );
			laid.blocks.forEach( function ( block ) {
				flow.marks.forEach( function ( mark ) {
					if ( mark.getAttribute( 'data-flow-mark' ) !== block.mark ) {
						return;
					}
					mark.setAttribute( 'x', box.x );
					mark.setAttribute( 'y', top + block.top );
					mark.setAttribute( 'width', box.w );
					mark.setAttribute( 'height', block.height );
					if ( flow.rect.hasAttribute( 'transform' ) ) {
						mark.setAttribute( 'transform', flow.rect.getAttribute( 'transform' ) );
					}
					mark.style.opacity = block.faded ? '0.45' : '';
					mark.style.display = '';
				} );
			} );
		}

		function renderFlows() {
			flows.forEach( renderFlow );
		}

		function fit( slot ) {
			if ( ! slot.box ) {
				return;
			}
			var el = slot.el;
			if ( ! slot.baseSize ) {
				return;
			}
			if ( slot.wrap && null != slot.text && el.firstElementChild ) {
				el.textContent = slot.text; // Undo an earlier two-line break before measuring again.
			}
			el.style.dominantBaseline = '';
			el.style.fontSize = slot.baseSize + 'px';
			if ( slot.wrap && purityTail( el.textContent ) && nameAndTail( slot, purityTail( el.textContent ) ) ) {
				return;
			}
			var t = el.getBoundingClientRect();
			var b = slot.box.getBoundingClientRect();
			if ( ! t.width || ! b.width ) {
				return; // Not on screen yet; refit() runs again once it is.
			}
			var ratio = Math.min( 1, b.width / t.width, b.height && t.height ? b.height / t.height : 1 );
			if ( ratio < 1 ) {
				el.style.fontSize = Math.max( slot.baseSize * 0.2, slot.baseSize * ratio * 0.98 ) + 'px';
			}
			if ( slot.wrap && ratio < WRAP_BELOW ) {
				wrapTwoLines( slot, ratio );
			}
		}

		/*
		 * Long names (2026-12-08, Jeff): rather than shrinking a long
		 * compound to a sliver, shrink it a little and break it onto a
		 * second line at the space (or / or -) nearest the middle. The
		 * two lines are centered in the fit box; only kept when they
		 * come out bigger than the one shrunk line.
		 */
		function wrapTwoLines( slot, oneLineRatio ) {
			var el = slot.el;
			var text = el.textContent;
			var cut = breakPoint( text );
			if ( cut < 0 ) {
				return;
			}
			var lines = [ text.slice( 0, cut ).trim(), text.slice( cut ).trim() ];
			var oneLineSize = parseFloat( el.style.fontSize ) || slot.baseSize;
			var x = el.getAttribute( 'x' ) || '0';
			var box = slot.box.getBBox();
			var cy = box.y + box.height / 2;
			var lead = 1.08;

			el.textContent = '';
			// The two lines are placed by their baselines, so a slot drawn
			// with dominant-baseline="central" (Spectra) would sit half a
			// line too low and run into the text under it.
			el.style.dominantBaseline = 'alphabetic';
			var spans = lines.map( function ( line ) {
				var span = document.createElementNS( 'http://www.w3.org/2000/svg', 'tspan' );
				span.setAttribute( 'x', x );
				span.textContent = line;
				el.appendChild( span );
				return span;
			} );
			var place = function ( size ) {
				el.style.fontSize = size + 'px';
				// Cap height ~0.72em: center both lines' ink on the box.
				var first = cy - ( lead * size + 0.72 * size ) / 2 + 0.72 * size;
				spans[ 0 ].setAttribute( 'y', first );
				spans[ 1 ].setAttribute( 'y', first + lead * size );
			};

			var size = Math.min( slot.baseSize, box.height / ( lead + 0.95 ) );
			place( size );
			var t = el.getBoundingClientRect();
			var b = slot.box.getBoundingClientRect();
			var ratio = Math.min( 1, b.width / t.width );
			if ( ratio < 1 ) {
				size = size * ratio * 0.98;
				place( size );
			}
			if ( size <= oneLineSize * 1.05 ) {
				// Two lines don't help: back to the single shrunk line.
				el.textContent = text;
				el.style.dominantBaseline = '';
				el.style.fontSize = oneLineSize + 'px';
			}
		}

		/*
		 * Customers often type the purity into the name ("Tesamorelin+
		 * Ipamorelin >99% Purity", YP-982). Printed the same size it reads
		 * as part of the compound (Jeff, 2026-12-09), so on a wrap box the
		 * purity goes on its own line under the name at half the size.
		 */
		var PURITY_TAIL = /^(.*\S)\s+((?:[>≥]\s*)?\d+(?:\.\d+)?\s*%\s*pur(?:e|ity)|pur(?:e|ity)\s*:?\s*(?:[>≥]\s*)?\d+(?:\.\d+)?\s*%)$/i;
		var TAIL_SCALE = 0.5;

		function purityTail( text ) {
			var m = PURITY_TAIL.exec( String( text || '' ).trim() );
			return m ? [ m[ 1 ], m[ 2 ] ] : null;
		}

		function nameAndTail( slot, parts ) {
			var el = slot.el;
			var x = el.getAttribute( 'x' ) || '0';
			var box = slot.box.getBBox();
			if ( ! box.width || ! box.height ) {
				return false;
			}
			var cy = box.y + box.height / 2;
			// Name cap height ~0.72em, then the half-size purity line.
			var step = 0.36 + 0.42; // gap from name baseline to purity baseline, in name ems
			var block = 0.72 + step;
			el.textContent = '';
			el.style.dominantBaseline = 'alphabetic';
			var spans = parts.map( function ( line, i ) {
				var span = document.createElementNS( 'http://www.w3.org/2000/svg', 'tspan' );
				span.setAttribute( 'x', x );
				if ( i ) {
					span.style.fontSize = TAIL_SCALE + 'em';
				}
				span.textContent = line;
				el.appendChild( span );
				return span;
			} );
			var place = function ( size ) {
				el.style.fontSize = size + 'px';
				var first = cy - block * size / 2 + 0.72 * size;
				spans[ 0 ].setAttribute( 'y', first );
				spans[ 1 ].setAttribute( 'y', first + step * size );
			};
			var size = Math.min( slot.baseSize, box.height / ( block + 0.25 ) );
			place( size );
			var t = el.getBoundingClientRect();
			var b = slot.box.getBoundingClientRect();
			if ( ! t.width || ! b.width ) {
				el.textContent = slot.text != null ? slot.text : parts.join( ' ' );
				el.style.dominantBaseline = '';
				return false;
			}
			var ratio = Math.min( 1, b.width / t.width );
			if ( ratio < 1 ) {
				place( size * ratio * 0.98 );
			}
			return true;
		}

		function breakPoint( text ) {
			// Nearest the middle; a space beats a / or - a few letters closer.
			var best = -1;
			var bestScore = Infinity;
			var mid = text.length / 2;
			for ( var i = 1; i < text.length - 1; i++ ) {
				var ch = text.charAt( i );
				var at = -1;
				if ( ' ' === ch && ! /[\/+&-]/.test( text.charAt( i + 1 ) ) ) {
					at = i; // "CJC-1295 / | Ipamorelin": a joiner stays on line one.
				} else if ( /[\/-]/.test( ch ) && ' ' !== text.charAt( i + 1 ) && ' ' !== text.charAt( i - 1 ) ) {
					at = i + 1; // "Tesamorelin/|Ipamorelin" with no spaces.
				}
				var score = at > 0 ? Math.abs( at - mid ) + ( ' ' === ch ? 0 : 3 ) : Infinity;
				if ( score < bestScore ) {
					best = at;
					bestScore = score;
				}
			}
			return best;
		}

		function renderSlots() {
			// QR first: a swap layout (qr-on / qr-off groups) must be on
			// screen before the text inside it is measured.
			var qrOn = false;
			if ( qrImage ) {
				var qrField = slotFields.qr || null;
				var qrText = qrField ? String( state.values[ qrField ] || '' ).trim() : '';
				qrOn = qrText.length >= 4 && !! options.qrUrl;
				if ( qrOn ) {
					qrImage.setAttribute( 'href', options.qrUrl( qrText ) );
					qrImage.style.display = '';
				} else {
					qrImage.style.display = 'none';
				}
			}
			Array.prototype.forEach.call( svg.querySelectorAll( '[data-yp-qrstate]' ), function ( el ) {
				el.style.display = ( 'on' === el.getAttribute( 'data-yp-qrstate' ) ) === qrOn ? '' : 'none';
			} );
			renderLogo( qrOn );

			// Yes / No layers ("show-research-use-only"): hidden only on an
			// explicit No; a blank answer (older orders) still shows. Layers
			// added later ("show-...-new", data-yp-show-blank="hide") also
			// stay hidden on a blank answer, so older orders print unchanged.
			Array.prototype.forEach.call( svg.querySelectorAll( '[data-yp-show]' ), function ( el ) {
				var fieldId = slotFields[ 'show:' + el.getAttribute( 'data-yp-show' ) ];
				var answer = fieldId ? String( state.values[ fieldId ] || '' ).trim().toLowerCase() : '';
				var hideBlank = 'hide' === el.getAttribute( 'data-yp-show-blank' );
				el.style.display = ( 'no' === answer || ( '' === answer && hideBlank ) ) ? 'none' : '';
			} );

			slotEls.forEach( function ( slot ) {
				var filled = fillSlot( slot.template, slotFields, state.values, state.placeholders );
				slot.el.textContent = filled.text;
				slot.text = filled.text;
				// hideEmpty (production view + print files): a spot the
				// customer left blank prints nothing, not even its fixed
				// words ("LOT", "EXP"), so optional lines simply drop off.
				slot.el.style.opacity = filled.anyValue ? '' : ( filled.text && ! options.hideEmpty ? '0.45' : '0' );
				fit( slot );
			} );
			renderFlows();
		}

		var api = {
			svg: svg,
			setColors: function ( colors ) {
				Object.keys( colors || {} ).forEach( function ( key ) {
					state.colors[ key ] = colors[ key ];
					if ( colors[ key ] ) {
						svg.style.setProperty( '--yp-' + key, colors[ key ] );
					} else {
						svg.style.removeProperty( '--yp-' + key );
					}
				} );
			},
			setValues: function ( values ) {
				state.values = values || {};
				if ( options.noteField ) {
					var typed = String( state.values[ options.noteField ] || '' );
					if ( typed !== state.note ) {
						state.note = typed;
						renderNote(); // First: its note-off / note-on groups hold text that is measured next.
					}
				}
				renderSlots();
				if ( noteRoom ) {
					renderNote(); // A QR code, logo or line of wording may have come or gone.
				}
			},
			logoSpots: function () {
				return logoSpots.map( function ( spot ) {
					return { key: spot.key, label: spot.label, blocked: !! spot.blocked };
				} );
			},
			setPlaceholders: function ( placeholders ) {
				state.placeholders = placeholders || {};
				renderSlots();
			},
			setNote: function ( note ) {
				state.note = note || '';
				renderNote();
				renderFlows();
			},
			/** Re-measures fit boxes, e.g. after the stage becomes visible or resizes. */
			refit: function () {
				slotEls.forEach( fit );
				renderNote();
				renderFlows();
			},
			/** Briefly pulses one part (or a list) so a customer sees what a color row changes. */
			highlight: function ( keys ) {
				Array.prototype.forEach.call( svg.querySelectorAll( '.yp-svg-hl' ), function ( el ) {
					el.classList.remove( 'yp-svg-hl' );
				} );
				( keys ? [].concat( keys ) : [] ).forEach( function ( key ) {
					Array.prototype.forEach.call( svg.querySelectorAll( '[style*="--yp-' + key + ',"]' ), function ( el ) {
						el.classList.add( 'yp-svg-hl' );
					} );
				} );
			}
		};

		api.setColors( options.colors || {} );
		api.setValues( options.values || {} );
		renderNote();

		if ( window.ResizeObserver ) {
			new ResizeObserver( function () { api.refit(); } ).observe( container );
		}
		if ( document.fonts && document.fonts.ready ) {
			document.fonts.ready.then( function () { api.refit(); } );
		}

		return api;
	}

	/** Every part's starting color from the payload, as { key: hex }. */
	function defaults( fieldSchema ) {
		var out = {};
		( fieldSchema || [] ).forEach( function ( field ) {
			if ( 'color_choice' === field.type && field.part ) {
				out[ field.part ] = field.default;
			}
		} );
		return out;
	}

	// One shared stylesheet for the highlight pulse.
	if ( ! document.getElementById( 'yp-label-svg-style' ) ) {
		var style = document.createElement( 'style' );
		style.id = 'yp-label-svg-style';
		style.textContent = '@keyframes yp-svg-pulse{0%,100%{opacity:1}50%{opacity:.35}}' +
			'.yp-svg-hl{animation:yp-svg-pulse 1s ease-in-out 2}' +
			'@media (prefers-reduced-motion:reduce){.yp-svg-hl{animation:none}}';
		( document.head || document.documentElement ).appendChild( style );
	}

	/** The drawing has a spot for the label's extra text (class-label-svg.php `box-note`, or a flow line). */
	function hasNoteSpot( payload ) {
		return /data-yp-box="note"|data-flow-note=/.test( ( payload && payload.markup ) || '' );
	}

	window.YPLabelSvg = { mount: mount, defaults: defaults, hasNoteSpot: hasNoteSpot };
} )();
