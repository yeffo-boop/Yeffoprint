/**
 * "Paste a list": turn rows copied from Excel, Google Sheets, Numbers
 * or a plain notes list into label rows, instead of typing every label
 * by hand (direct request, designer idea E).
 *
 * Shared by the Template page's configurator (theme configurator.js)
 * and the admin app's Create Order screen (views/manual-order.js), so
 * it carries its own markup and styles and knows nothing about either
 * page: the caller passes the label fields and gets plain
 * { quantity, values } rows back.
 *
 *   YPPasteList.open( {
 *     fields: [ { id, label, type, max_chars, required } ],  // text, textarea, qr_code
 *     defaultQuantity: 10,
 *     existingCount: 2,               // labels already typed (offers Add / Replace)
 *     check: YPLabelProofing.check,   // optional Compound List "Did you mean"
 *     onApply: function ( rows, mode ) {}  // mode 'add' | 'replace'
 *   } );
 *
 * Columns are matched by their header ("Compound", "Strength", "Qty",
 * "Lot", "Exp"...), or guessed from their contents when there's no
 * header, and every column has a picker to change it. Strengths are
 * tidied ("10mg" → "10 mg"), compound names are spell-checked against
 * the Compound List, and missing required details can be typed right
 * in the preview. Nothing is added until every row is ready.
 */
( function () {
	'use strict';

	var MAX_ROWS = 300;
	var QTY = '__quantity';

	var ROLE_PATTERNS = {
		compound: /compound|peptide|product|name/i,
		strength: /strength|dose|potency|\bmg\b/i,
		batch: /batch|lot/i,
		exp: /exp/i,
		extra: /extra text/i,
		notes: /note|instruction/i
	};

	var HEADER_WORDS = {
		compound: [ 'compound', 'compoundname', 'peptide', 'peptidename', 'product', 'productname', 'name', 'item' ],
		strength: [ 'strength', 'dose', 'dosage', 'mg', 'potency', 'concentration', 'amount' ],
		batch: [ 'batch', 'batchnumber', 'batchno', 'lot', 'lotnumber', 'lotno' ],
		exp: [ 'exp', 'expdate', 'expiry', 'expirydate', 'expiration', 'expirationdate', 'expires', 'bestby', 'useby' ],
		extra: [ 'extratext', 'extratextonlabel', 'labeltext', 'directions' ],
		notes: [ 'notes', 'note', 'designnotes', 'comments', 'comment', 'instructions' ],
		qr: [ 'qr', 'qrcode', 'url', 'link', 'website' ]
	};

	var QTY_WORDS = [ 'qty', 'quantity', 'quantities', 'count', 'units', 'labels', 'pcs', 'pieces', 'howmany', 'numberoflabels', 'labelqty' ];

	var SAMPLE = {
		compound: [ 'BPC-157', 'TB-500', 'Tirzepatide' ],
		strength: [ '10 mg', '5 mg', '20 mg' ],
		batch: [ 'A-001', 'A-002', 'A-003' ],
		exp: [ '12/2028', '12/2028', '12/2028' ]
	};

	var UNITS = { mg: 'mg', mcg: 'mcg', 'µg': 'mcg', ug: 'mcg', iu: 'IU', ml: 'mL', g: 'g' };

	/* ---------- Helpers ---------- */

	function norm( value ) {
		return String( value || '' ).toLowerCase().replace( /[^a-z0-9]/g, '' );
	}

	function esc( value ) {
		return String( value == null ? '' : value ).replace( /[&<>"']/g, function ( c ) {
			return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ c ];
		} );
	}

	function roleOf( field ) {
		if ( 'qr_code' === field.type ) {
			return 'qr';
		}
		// Order matters: "Compound Name" is a compound, not a "name".
		var roles = [ 'batch', 'exp', 'strength', 'notes', 'compound' ];
		for ( var i = 0; i < roles.length; i++ ) {
			if ( ROLE_PATTERNS[ roles[ i ] ].test( field.label || '' ) ) {
				return roles[ i ];
			}
		}
		return '';
	}

	function tidyStrength( value ) {
		var match = /^(\d[\d,]*(?:\.\d+)?)\s*(mg|mcg|µg|ug|iu|ml|g)$/i.exec( value.trim() );
		return match ? match[ 1 ] + ' ' + UNITS[ match[ 2 ].toLowerCase() ] : value;
	}

	function looksLikeStrength( value ) {
		return /^\d[\d,]*(?:\.\d+)?\s*(mg|mcg|µg|ug|iu|ml|g)\b/i.test( value.trim() );
	}

	function looksLikeDate( value ) {
		var v = value.trim();
		return /^\d{1,4}[\/\-.]\d{1,2}([\/\-.]\d{2,4})?$/.test( v ) || /^[a-z]{3,9}\.?\s+\d{2,4}$/i.test( v );
	}

	function looksLikeQuantity( value ) {
		return /^\d[\d,]*$/.test( value.trim() );
	}

	function looksLikeUrl( value ) {
		return /^(https?:\/\/|www\.)\S+$/i.test( value.trim() );
	}

	/* ---------- Parsing ---------- */

	/** Quote-aware split for tab- and comma-separated text (Excel quotes cells holding the delimiter or a line break). */
	function parseDelimited( text, delim ) {
		var rows = [];
		var row = [];
		var cell = '';
		var quoted = false;
		for ( var i = 0; i < text.length; i++ ) {
			var c = text[ i ];
			if ( quoted ) {
				if ( '"' === c && '"' === text[ i + 1 ] ) {
					cell += '"';
					i++;
				} else if ( '"' === c ) {
					quoted = false;
				} else {
					cell += c;
				}
			} else if ( '"' === c && '' === cell.trim() ) {
				quoted = true;
				cell = '';
			} else if ( c === delim ) {
				row.push( cell );
				cell = '';
			} else if ( '\n' === c ) {
				row.push( cell );
				rows.push( row );
				row = [];
				cell = '';
			} else {
				cell += c;
			}
		}
		row.push( cell );
		rows.push( row );
		return rows;
	}

	function parse( text ) {
		text = String( text || '' ).replace( /\r\n?/g, '\n' ).replace( /^\n+|\n+$/g, '' );
		if ( ! text.trim() ) {
			return [];
		}
		var lines = text.split( '\n' ).filter( function ( line ) { return line.trim(); } );
		var share = function ( re ) {
			return lines.filter( function ( line ) { return re.test( line ); } ).length / lines.length;
		};
		var rows;
		if ( text.indexOf( '\t' ) !== -1 ) {
			rows = parseDelimited( text, '\t' );
		} else if ( share( /,/ ) >= 0.6 && ! lines.every( function ( line ) { return /^[^,]*\d,\d{3}\b[^,]*$/.test( line ); } ) ) {
			rows = parseDelimited( text, ',' );
		} else if ( share( /;/ ) >= 0.6 ) {
			rows = parseDelimited( text, ';' );
		} else if ( share( /\|/ ) >= 0.6 ) {
			rows = lines.map( function ( line ) { return line.replace( /^\s*\||\|\s*$/g, '' ).split( '|' ); } );
		} else if ( share( /\S {2,}\S/ ) >= 0.6 ) {
			rows = lines.map( function ( line ) { return line.trim().split( / {2,}/ ); } );
		} else {
			// A notes-style list ("BPC-157 10mg 20"): split off a trailing
			// strength and quantity when most lines have one.
			var loose = /^(.*?\S)\s+(\d[\d,]*(?:\.\d+)?\s*(?:mg|mcg|µg|ug|iu|ml|g))(?:\s*[x×]?\s*(\d[\d,]*))?$/i;
			rows = share( loose ) >= 0.6
				? lines.map( function ( line ) {
					var m = loose.exec( line.trim() );
					return m ? [ m[ 1 ], m[ 2 ], m[ 3 ] || '' ] : [ line, '', '' ];
				} )
				: lines.map( function ( line ) { return [ line ]; } );
		}
		rows = rows.map( function ( cells ) {
			return cells.map( function ( cell ) { return cell.replace( /\s+/g, ' ' ).trim(); } );
		} ).filter( function ( cells ) {
			return cells.some( Boolean );
		} );
		var width = rows.reduce( function ( max, cells ) { return Math.max( max, cells.length ); }, 0 );
		return rows.map( function ( cells ) {
			while ( cells.length < width ) {
				cells.push( '' );
			}
			return cells;
		} );
	}

	function headerTarget( cell, fields ) {
		var n = norm( cell );
		if ( ! n ) {
			return null;
		}
		if ( QTY_WORDS.indexOf( n ) !== -1 || /^(qty|quant)/.test( n ) ) {
			return QTY;
		}
		var i;
		for ( i = 0; i < fields.length; i++ ) {
			if ( norm( fields[ i ].label ) === n ) {
				return fields[ i ].id;
			}
		}
		for ( i = 0; i < fields.length; i++ ) {
			var words = HEADER_WORDS[ roleOf( fields[ i ] ) ] || [];
			if ( words.indexOf( n ) !== -1 || words.some( function ( word ) { return word.length >= 3 && 0 === n.indexOf( word ); } ) ) {
				return fields[ i ].id;
			}
		}
		for ( i = 0; i < fields.length; i++ ) {
			var label = norm( fields[ i ].label );
			if ( n.length >= 3 && 0 === label.indexOf( n ) ) {
				return fields[ i ].id;
			}
		}
		return null;
	}

	/** Header row → mapping, or null when the first row is data. */
	function mapFromHeader( cells, fields ) {
		var filled = cells.filter( Boolean ).length;
		var used = {};
		var mapping = cells.map( function ( cell ) {
			var target = headerTarget( cell, fields );
			if ( ! target || used[ target ] ) {
				return '';
			}
			used[ target ] = true;
			return target;
		} );
		var hits = mapping.filter( Boolean ).length;
		return hits && hits >= Math.ceil( filled / 2 ) ? mapping : null;
	}

	/** No header: guess each column from what's in it. */
	function mapFromContent( rows, fields ) {
		var width = rows[ 0 ] ? rows[ 0 ].length : 0;
		var mapping = [];
		var used = {};
		var byRole = {};
		fields.forEach( function ( field ) {
			var role = roleOf( field );
			if ( role && ! byRole[ role ] ) {
				byRole[ role ] = field.id;
			}
		} );

		function share( col, test ) {
			var values = rows.map( function ( cells ) { return cells[ col ]; } ).filter( Boolean );
			return values.length ? values.filter( test ).length / values.length : 0;
		}

		function take( col, target ) {
			if ( target && ! used[ target ] ) {
				mapping[ col ] = target;
				used[ target ] = true;
			}
		}

		for ( var col = 0; col < width; col++ ) {
			mapping[ col ] = '';
			if ( share( col, looksLikeStrength ) >= 0.6 ) {
				take( col, byRole.strength );
			} else if ( share( col, looksLikeUrl ) >= 0.6 ) {
				take( col, byRole.qr );
			} else if ( share( col, looksLikeDate ) >= 0.6 ) {
				take( col, byRole.exp );
			} else if ( share( col, looksLikeQuantity ) >= 0.8 ) {
				take( col, QTY );
			}
		}

		// Whatever's left, in field order (compound first, as typed on a label).
		var rest = fields.filter( function ( field ) {
			return ! used[ field.id ] && 'qr_code' !== field.type;
		} ).sort( function ( a, b ) {
			return ( 'compound' === roleOf( b ) ) - ( 'compound' === roleOf( a ) );
		} );
		for ( col = 0; col < width; col++ ) {
			if ( ! mapping[ col ] && rest.length ) {
				take( col, rest.shift().id );
			}
		}
		return mapping;
	}

	/* ---------- Styles ---------- */

	var CSS = [
		'.yp-paste{border:0;padding:0;width:min(880px,calc(100vw - 24px));max-height:calc(100dvh - 24px);border-radius:14px;box-shadow:0 24px 64px rgba(20,20,20,.28);color:#141414;background:#fff;font:inherit}',
		'.yp-paste::backdrop{background:rgba(20,20,20,.45)}',
		'.yp-paste[open]{display:flex;flex-direction:column}',
		'.yp-paste__head{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:16px 20px;border-bottom:1px solid #E7E5E1}',
		'.yp-paste__head h2{margin:0;font-size:1.2rem;line-height:1.3}',
		'.yp-paste__x{border:0;background:none;font-size:26px;line-height:1;cursor:pointer;color:#3A3A3C;padding:4px 8px}',
		'.yp-paste__body{padding:16px 20px;overflow:auto;flex:1}',
		'.yp-paste__foot{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:14px 20px;border-top:1px solid #E7E5E1;background:#FAF9F6;border-radius:0 0 14px 14px}',
		'.yp-paste__step{display:flex;align-items:baseline;gap:8px;margin:0 0 8px;font-weight:700}',
		'.yp-paste__n{display:inline-grid;place-items:center;width:22px;height:22px;border-radius:50%;background:#141414;color:#fff;font-size:12px;flex-shrink:0}',
		'.yp-paste__aside{margin-left:auto;font-weight:500;font-size:13px}',
		'.yp-paste__aside button{border:0;background:none;padding:0;color:#0078A4;text-decoration:underline;cursor:pointer;font:inherit}',
		'.yp-paste textarea.yp-paste__input{display:block;width:100%;box-sizing:border-box;min-height:150px;padding:10px 12px;border:1.5px solid #c9c6c0;border-radius:8px;font:13px/1.6 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;resize:vertical;white-space:pre;overflow-wrap:normal;overflow-x:auto;tab-size:14;background:#fff;color:#141414}',
		'.yp-paste textarea.yp-paste__input:focus{outline:2px solid #00AEEF;outline-offset:1px;border-color:#00AEEF}',
		'.yp-paste__note{margin:6px 0 0;font-size:13px;color:#3A3A3C}',
		'.yp-paste__check{margin-top:18px}',
		'.yp-paste__cols{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 12px}',
		'.yp-paste__col{display:flex;flex-direction:column;gap:3px;font-size:12px;color:#3A3A3C;min-width:120px;flex:1 1 120px;max-width:200px}',
		'.yp-paste__col span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
		'.yp-paste.yp-paste .yp-paste__col select{margin:0;height:auto;box-shadow:none;width:100%;padding:5px 6px;border:1.5px solid #c9c6c0;border-radius:6px;font:inherit;font-size:13px;color:#141414;background:#fff}',
		'.yp-paste__col.is-skip select{color:#8a8780}',
		'.yp-paste__pills{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 10px}',
		'.yp-paste__pill{padding:3px 10px;border-radius:999px;font-size:12px;font-weight:600;background:#eef6ec;color:#2f6b2a}',
		'.yp-paste__pill--warn{background:#fff4d6;color:#7a5200}',
		'.yp-paste__pill--bad{background:#fde7ec;color:#a3123a}',
		'.yp-paste__tablewrap{overflow-x:auto;border:1px solid #E7E5E1;border-radius:8px}',
		'.yp-paste table{width:100%;border-collapse:collapse;font-size:13px;margin:0}',
		'.yp-paste th,.yp-paste td{padding:7px 10px;border-bottom:1px solid #EFEDEA;text-align:left;vertical-align:top}',
		'.yp-paste th{background:#FAF9F6;font-size:12px;font-weight:700;color:#3A3A3C;white-space:nowrap;position:sticky;top:0}',
		'.yp-paste tr:last-child td{border-bottom:0}',
		'.yp-paste td.is-num,.yp-paste th.is-num{text-align:right}',
		'.yp-paste td.is-rownum{color:#8a8780;width:1%;white-space:nowrap}',
		'.yp-paste tr.is-warn td{background:#fffaeb}',
		'.yp-paste tr.is-bad td{background:#fff5f7}',
		'.yp-paste.yp-paste td input[type]{display:block;width:100%;min-width:90px;height:auto;margin:0;box-sizing:border-box;padding:4px 7px;border:1.5px solid #f2b8c3;border-radius:6px;box-shadow:none;font:inherit;font-size:13px;line-height:1.4;text-align:left;background:#fff;color:#141414}',
		'.yp-paste.yp-paste td input[type]:focus{outline:2px solid #00AEEF;outline-offset:0;border-color:#00AEEF}',
		'.yp-paste.yp-paste td.is-num input[type]{width:70px;min-width:0;text-align:right}',
		'.yp-paste__why{display:block;font-size:11.5px;color:#a3123a;margin-top:2px}',
		'.yp-paste__tidy{display:inline-block;margin-left:5px;padding:0 6px;border-radius:999px;background:#eef6fb;color:#0a6d96;font-size:11px;font-weight:600;cursor:help}',
		'.yp-paste__dym{display:block;margin-top:3px;font-size:12px;color:#7a5200;white-space:normal}',
		'.yp-paste__dym button{border:0;background:none;padding:0 0 0 6px;color:#0078A4;text-decoration:underline;cursor:pointer;font:inherit;font-weight:600}',
		'.yp-paste__more{padding:8px 10px;font-size:12px;color:#3A3A3C;text-align:center}',
		'.yp-paste__mode{display:flex;gap:14px;flex-wrap:wrap;font-size:13px}',
		'.yp-paste__mode label{display:flex;gap:5px;align-items:center;cursor:pointer;margin:0;font-weight:500}',
		'.yp-paste__status{font-size:13px;color:#3A3A3C;margin-right:auto}',
		'.yp-paste__btns{display:flex;gap:8px}',
		'.yp-paste__btn{padding:10px 18px;border-radius:999px;border:1.5px solid #141414;background:#fff;color:#141414;font:inherit;font-weight:700;font-size:14px;cursor:pointer}',
		'.yp-paste__btn--go{background:#EC008C;border-color:#EC008C;color:#fff}',
		'.yp-paste__btn--go:hover{background:#C2007A;border-color:#C2007A}',
		'.yp-paste__btn[disabled]{opacity:.45;cursor:not-allowed}',
		'.yp-paste__empty{padding:22px;text-align:center;color:#8a8780;font-size:13px;border:1.5px dashed #E7E5E1;border-radius:8px}',
		'@media (max-width:600px){.yp-paste__body{padding:14px}.yp-paste__head,.yp-paste__foot{padding:12px 14px}.yp-paste__foot{flex-direction:column;align-items:stretch}.yp-paste__btns{justify-content:flex-end}.yp-paste__col{max-width:none}}'
	].join( '\n' );

	var styled = false;
	function injectStyles() {
		if ( styled ) {
			return;
		}
		styled = true;
		var style = document.createElement( 'style' );
		style.id = 'yp-paste-list-css';
		style.textContent = CSS;
		document.head.appendChild( style );
	}

	/* ---------- Dialog ---------- */

	function open( options ) {
		injectStyles();

		var fields = ( options.fields || [] ).filter( function ( field ) {
			return 'text' === field.type || 'textarea' === field.type || 'qr_code' === field.type;
		} );
		var check = 'function' === typeof options.check ? options.check : null;
		var compoundId = ( fields.filter( function ( f ) { return 'compound' === roleOf( f ); } )[ 0 ] || {} ).id;
		var strengthId = ( fields.filter( function ( f ) { return 'strength' === roleOf( f ); } )[ 0 ] || {} ).id;
		var defaultQuantity = Math.max( 1, parseInt( options.defaultQuantity, 10 ) || 10 );

		var state = {
			table: [],       // parsed cells, header row included
			hasHeader: false,
			mapping: [],     // per column: field id, QTY or ''
			overrides: {},   // 'row:field' → typed fix
			kept: {},        // compound spellings the customer chose to keep
			rows: [],
			mode: 'add'
		};

		var dialog = document.createElement( 'dialog' );
		dialog.className = 'yp-paste';
		dialog.setAttribute( 'aria-labelledby', 'yp-paste-title' );
		dialog.innerHTML =
			'<div class="yp-paste__head"><h2 id="yp-paste-title">Paste a list of labels</h2><button type="button" class="yp-paste__x" data-close aria-label="Close">&times;</button></div>' +
			'<div class="yp-paste__body">' +
				'<p class="yp-paste__step"><span class="yp-paste__n">1</span>Paste your list<span class="yp-paste__aside"><button type="button" data-sample>Download a sample sheet</button></span></p>' +
				'<textarea class="yp-paste__input" data-input spellcheck="false" placeholder="' + esc( sampleText( '\t' ) ) + '"></textarea>' +
				'<p class="yp-paste__note">Copy the rows from Excel, Google Sheets or Numbers (or type one label per line) and paste them here. Columns can be in any order: we match them by their header, and you can change any of them below.</p>' +
				'<div class="yp-paste__check" data-check></div>' +
			'</div>' +
			'<div class="yp-paste__foot">' +
				'<span class="yp-paste__status" data-status></span>' +
				'<span class="yp-paste__btns"><button type="button" class="yp-paste__btn" data-close>Cancel</button><button type="button" class="yp-paste__btn yp-paste__btn--go" data-apply disabled>Add labels</button></span>' +
			'</div>';
		document.body.appendChild( dialog );

		var input = dialog.querySelector( '[data-input]' );
		var checkEl = dialog.querySelector( '[data-check]' );
		var statusEl = dialog.querySelector( '[data-status]' );
		var applyButton = dialog.querySelector( '[data-apply]' );

		function sampleText( delim ) {
			var header = fields.map( function ( f ) { return f.label; } ).concat( 'Quantity' );
			var lines = [ header ];
			for ( var i = 0; i < 3; i++ ) {
				lines.push( fields.map( function ( f ) {
					var role = roleOf( f );
					return SAMPLE[ role ] ? SAMPLE[ role ][ i ] : '';
				} ).concat( String( [ 20, 50, 30 ][ i ] ) ) );
			}
			return lines.map( function ( cells ) {
				return cells.map( function ( cell ) {
					return ',' === delim && /[",\n]/.test( cell ) ? '"' + cell.replace( /"/g, '""' ) + '"' : cell;
				} ).join( delim );
			} ).join( '\n' );
		}

		function close() {
			if ( dialog.close ) {
				try {
					dialog.close();
				} catch ( e ) {}
			}
			dialog.remove();
			document.removeEventListener( 'keydown', onKey );
		}

		function onKey( event ) {
			if ( 'Escape' === event.key && ! dialog.showModal ) {
				close();
			}
		}

		function value( rowIndex, fieldId, raw ) {
			var key = rowIndex + ':' + fieldId;
			return Object.prototype.hasOwnProperty.call( state.overrides, key ) ? state.overrides[ key ] : raw;
		}

		/* ----- Rows ----- */

		function build() {
			var data = state.hasHeader ? state.table.slice( 1 ) : state.table;
			var qtyCol = state.mapping.indexOf( QTY );

			state.rows = data.slice( 0, MAX_ROWS ).map( function ( cells, index ) {
				var row = { index: index, values: {}, tidied: {}, issues: [], quantity: defaultQuantity, qtyText: '' };

				fields.forEach( function ( field ) {
					var col = state.mapping.indexOf( field.id );
					if ( -1 === col ) {
						return;
					}
					var typed = value( index, field.id, cells[ col ] || '' ).trim();
					var clean = typed;
					if ( field.id === strengthId && clean ) {
						clean = tidyStrength( clean );
					}
					if ( 'qr_code' === field.type && clean && /^www\./i.test( clean ) ) {
						clean = 'https://' + clean;
					}
					if ( clean !== typed ) {
						row.tidied[ field.id ] = typed;
					}
					row.values[ field.id ] = clean;

					if ( ! clean && field.required ) {
						row.issues.push( { kind: 'missing', field: field.id, text: field.label + ' needed' } );
					} else if ( field.max_chars && clean.length > field.max_chars ) {
						row.issues.push( { kind: 'long', field: field.id, text: 'Too long: ' + field.max_chars + ' characters max' } );
					} else if ( 'qr_code' === field.type && clean && ! /^https?:\/\/[^\s.]+\.\S+$/i.test( clean ) ) {
						row.issues.push( { kind: 'url', field: field.id, text: 'Needs a web address starting with https://' } );
					} else if ( field.id === compoundId && clean && check ) {
						( check( clean ).issues || [] ).forEach( function ( issue ) {
							if ( ! state.kept[ issue.typed.toLowerCase() ] ) {
								row.issues.push( { kind: 'spell', field: field.id, typed: issue.typed, suggestion: issue.suggestion, start: issue.start, end: issue.end } );
							}
						} );
					}
				} );

				if ( -1 !== qtyCol ) {
					var qtyText = value( index, QTY, cells[ qtyCol ] || '' ).trim();
					row.qtyText = qtyText;
					if ( qtyText ) {
						var qty = /^\d[\d,]*$/.test( qtyText ) ? parseInt( qtyText.replace( /,/g, '' ), 10 ) : NaN;
						if ( qty >= 1 ) {
							row.quantity = qty;
						} else {
							row.issues.push( { kind: 'qty', field: QTY, text: 'Quantity must be a whole number' } );
						}
					}
				}
				return row;
			} );
		}

		function blocking( row ) {
			return row.issues.filter( function ( issue ) { return 'spell' !== issue.kind; } ).length;
		}

		function spelling( row ) {
			return row.issues.filter( function ( issue ) { return 'spell' === issue.kind; } ).length;
		}

		/* ----- Rendering ----- */

		function columnPickerHtml() {
			var choices = [ { id: '', label: 'Skip this column' } ].concat( fields.map( function ( f ) {
				return { id: f.id, label: f.label };
			} ) ).concat( { id: QTY, label: 'Quantity' } );
			var header = state.hasHeader ? state.table[ 0 ] : null;
			var first = state.table[ state.hasHeader ? 1 : 0 ] || [];

			return state.mapping.map( function ( target, col ) {
				var name = header ? header[ col ] || 'Column ' + ( col + 1 ) : 'Column ' + ( col + 1 ) + ( first[ col ] ? ': ' + first[ col ] : '' );
				return '<label class="yp-paste__col' + ( target ? '' : ' is-skip' ) + '"><span title="' + esc( name ) + '">' + esc( name ) + '</span>' +
					'<select data-col="' + col + '">' + choices.map( function ( choice ) {
						return '<option value="' + esc( choice.id ) + '"' + ( choice.id === target ? ' selected' : '' ) + '>' + esc( choice.label ) + '</option>';
					} ).join( '' ) + '</select></label>';
			} ).join( '' );
		}

		function cellHtml( row, field ) {
			var v = row.values[ field.id ] || '';
			var issue = row.issues.filter( function ( i ) { return i.field === field.id; } )[ 0 ];
			if ( issue && 'spell' !== issue.kind ) {
				return '<td><input type="text" data-fix="' + row.index + ':' + esc( field.id ) + '" value="' + esc( v ) + '" placeholder="' + esc( field.label ) + '" aria-label="' + esc( field.label + ', row ' + ( row.index + 1 ) ) + '" />' +
					'<span class="yp-paste__why">' + esc( issue.text ) + '</span></td>';
			}
			var html = esc( v ) || '<span style="color:#b5b2ab">&ndash;</span>';
			if ( row.tidied[ field.id ] ) {
				html += '<span class="yp-paste__tidy" title="You pasted &quot;' + esc( row.tidied[ field.id ] ) + '&quot;">tidied</span>';
			}
			row.issues.filter( function ( i ) { return i.field === field.id && 'spell' === i.kind; } ).forEach( function ( i, n ) {
				html += '<span class="yp-paste__dym">Did you mean <b>' + esc( i.suggestion ) + '</b>?' +
					'<button type="button" data-use="' + row.index + ':' + n + '">Use it</button>' +
					'<button type="button" data-keep="' + esc( i.typed ) + '">Keep mine</button></span>';
			} );
			return '<td>' + html + '</td>';
		}

		function render() {
			if ( ! state.table.length ) {
				checkEl.innerHTML = '';
				syncFooter();
				return;
			}

			var shown = fields.filter( function ( f ) { return -1 !== state.mapping.indexOf( f.id ); } );
			var html = '<p class="yp-paste__step"><span class="yp-paste__n">2</span>Check it<span class="yp-paste__aside" data-totals></span></p>' +
				'<div class="yp-paste__cols">' + columnPickerHtml() + '</div>';

			if ( ! state.rows.length ) {
				html += '<div class="yp-paste__empty">Only a header row so far. Paste the rows under it too.</div>';
			} else if ( ! shown.length ) {
				html += '<div class="yp-paste__empty">Pick which label detail each column holds above.</div>';
			} else {
				html += '<div class="yp-paste__pills" data-pills></div><div class="yp-paste__tablewrap"><table><thead><tr><th>#</th>' +
					shown.map( function ( f ) { return '<th>' + esc( f.label ) + '</th>'; } ).join( '' ) +
					'<th class="is-num">Qty</th></tr></thead><tbody>' +
					state.rows.map( function ( row ) {
						var qtyIssue = row.issues.filter( function ( i ) { return QTY === i.field; } )[ 0 ];
						return '<tr class="' + ( blocking( row ) ? 'is-bad' : spelling( row ) ? 'is-warn' : '' ) + '"><td class="is-rownum">' + ( row.index + 1 ) + '</td>' +
							shown.map( function ( f ) { return cellHtml( row, f ); } ).join( '' ) +
							( qtyIssue
								? '<td class="is-num"><input type="text" inputmode="numeric" data-fix="' + row.index + ':' + QTY + '" value="' + esc( row.qtyText ) + '" aria-label="Quantity, row ' + ( row.index + 1 ) + '" /><span class="yp-paste__why">Whole number</span></td>'
								: '<td class="is-num">' + row.quantity + '</td>' ) +
							'</tr>';
					} ).join( '' ) +
					'</tbody></table>' +
					( state.table.length - ( state.hasHeader ? 1 : 0 ) > MAX_ROWS ? '<div class="yp-paste__more">Only the first ' + MAX_ROWS + ' rows are used. Paste the rest in a second batch.</div>' : '' ) +
					'</div>';
				if ( -1 === state.mapping.indexOf( QTY ) ) {
					html += '<p class="yp-paste__note">No quantity column, so every label gets <label style="display:inline;font-weight:600">' +
						'<input type="number" min="1" step="1" data-default-qty value="' + defaultQuantity + '" style="width:72px;padding:2px 6px;border:1.5px solid #c9c6c0;border-radius:6px;font:inherit" aria-label="Quantity for each label" /></label> labels.</p>';
				}
			}
			html += '<p class="yp-paste__note">Colors, corners and anything not in your list are copied from the label you’re editing now.</p>';

			if ( options.existingCount > 0 ) {
				html += '<div class="yp-paste__mode" role="radiogroup" aria-label="What to do with the labels you already have" style="margin-top:10px">' +
					'<label><input type="radio" name="yp-paste-mode" value="add"' + ( 'add' === state.mode ? ' checked' : '' ) + ' /> Add after my ' + options.existingCount + ' label' + ( 1 === options.existingCount ? '' : 's' ) + '</label>' +
					'<label><input type="radio" name="yp-paste-mode" value="replace"' + ( 'replace' === state.mode ? ' checked' : '' ) + ' /> Replace them with this list</label></div>';
			}

			checkEl.innerHTML = html;
			syncFooter();
		}

		function syncFooter() {
			var rows = state.rows;
			var mapped = fields.some( function ( f ) { return -1 !== state.mapping.indexOf( f.id ); } );
			var bad = rows.filter( blocking ).length;
			var warn = rows.filter( function ( r ) { return ! blocking( r ) && spelling( r ); } ).length;
			var ready = rows.length - bad - warn;
			var total = rows.reduce( function ( sum, r ) { return sum + r.quantity; }, 0 );

			var pills = checkEl.querySelector( '[data-pills]' );
			if ( pills ) {
				pills.innerHTML = ( ready ? '<span class="yp-paste__pill">' + ready + ' ready</span>' : '' ) +
					( warn ? '<span class="yp-paste__pill yp-paste__pill--warn">' + warn + ' spelling check' + ( 1 === warn ? '' : 's' ) + '</span>' : '' ) +
					( bad ? '<span class="yp-paste__pill yp-paste__pill--bad">' + bad + ' to fix</span>' : '' );
			}
			var totals = checkEl.querySelector( '[data-totals]' );
			if ( totals ) {
				totals.textContent = rows.length + ' label' + ( 1 === rows.length ? '' : 's' ) + ' · ' + total.toLocaleString() + ' total';
			}

			var open = bad + warn;
			applyButton.disabled = ! rows.length || ! mapped || open > 0;
			applyButton.textContent = rows.length ? 'Add ' + rows.length + ' label' + ( 1 === rows.length ? '' : 's' ) : 'Add labels';
			statusEl.textContent = ! state.table.length ? '' : ! mapped ? 'Pick a column for at least one label detail' : open ? 'Check ' + open + ' row' + ( 1 === open ? '' : 's' ) + ' to continue' : rows.length ? 'Everything looks good' : '';
		}

		/* ----- Events ----- */

		function reparse() {
			state.table = parse( input.value );
			state.overrides = {};
			var header = state.table.length ? mapFromHeader( state.table[ 0 ], fields ) : null;
			state.hasHeader = !! header;
			state.mapping = header || mapFromContent( state.table, fields );
			build();
			render();
		}

		var parseTimer = null;
		input.addEventListener( 'input', function () {
			clearTimeout( parseTimer );
			parseTimer = setTimeout( reparse, 250 );
		} );
		input.addEventListener( 'paste', function () {
			clearTimeout( parseTimer );
			setTimeout( reparse, 0 );
		} );

		checkEl.addEventListener( 'change', function ( event ) {
			var t = event.target;
			if ( t.matches( '[data-col]' ) ) {
				var col = parseInt( t.getAttribute( 'data-col' ), 10 );
				var other = state.mapping.indexOf( t.value );
				if ( t.value && other !== -1 && other !== col ) {
					state.mapping[ other ] = ''; // One column per detail.
				}
				state.mapping[ col ] = t.value;
				build();
				render();
			} else if ( t.matches( '[data-fix]' ) ) {
				build();
				render();
			} else if ( t.matches( '[data-default-qty]' ) ) {
				defaultQuantity = Math.max( 1, parseInt( t.value, 10 ) || 1 );
				build();
				render();
			} else if ( 'yp-paste-mode' === t.name ) {
				state.mode = t.value;
			}
		} );

		checkEl.addEventListener( 'input', function ( event ) {
			var t = event.target;
			if ( t.matches( '[data-fix]' ) ) {
				state.overrides[ t.getAttribute( 'data-fix' ) ] = t.value;
				build();
				syncFooter(); // Full redraw on change, so typing keeps focus.
			} else if ( t.matches( '[data-default-qty]' ) && parseInt( t.value, 10 ) >= 1 ) {
				defaultQuantity = parseInt( t.value, 10 );
				build();
				syncFooter();
			}
		} );

		checkEl.addEventListener( 'keydown', function ( event ) {
			if ( 'Enter' === event.key && event.target.matches( '[data-fix], [data-default-qty]' ) ) {
				event.preventDefault();
				event.target.blur();
			}
		} );

		checkEl.addEventListener( 'click', function ( event ) {
			var use = event.target.closest( '[data-use]' );
			var keep = event.target.closest( '[data-keep]' );
			if ( use ) {
				var parts = use.getAttribute( 'data-use' ).split( ':' );
				var row = state.rows[ parseInt( parts[ 0 ], 10 ) ];
				var issue = row.issues.filter( function ( i ) { return 'spell' === i.kind; } )[ parseInt( parts[ 1 ], 10 ) ];
				var current = row.values[ issue.field ];
				state.overrides[ row.index + ':' + issue.field ] = current.slice( 0, issue.start ) + issue.suggestion + current.slice( issue.end );
				build();
				render();
			} else if ( keep ) {
				state.kept[ keep.getAttribute( 'data-keep' ).toLowerCase() ] = true;
				build();
				render();
			}
		} );

		dialog.addEventListener( 'click', function ( event ) {
			if ( event.target.closest( '[data-close]' ) ) {
				close();
			} else if ( event.target.closest( '[data-sample]' ) ) {
				var blob = new Blob( [ sampleText( ',' ) + '\n' ], { type: 'text/csv' } );
				var link = document.createElement( 'a' );
				link.href = URL.createObjectURL( blob );
				link.download = 'label-list-sample.csv';
				document.body.appendChild( link );
				link.click();
				setTimeout( function () {
					URL.revokeObjectURL( link.href );
					link.remove();
				}, 0 );
			}
		} );
		dialog.addEventListener( 'cancel', function ( event ) {
			event.preventDefault();
			close();
		} );

		applyButton.addEventListener( 'click', function () {
			build();
			if ( applyButton.disabled || ! state.rows.length ) {
				return;
			}
			var mappedIds = fields.filter( function ( f ) { return -1 !== state.mapping.indexOf( f.id ); } ).map( function ( f ) { return f.id; } );
			var rows = state.rows.map( function ( row ) {
				var values = {};
				mappedIds.forEach( function ( id ) {
					values[ id ] = row.values[ id ] || '';
				} );
				return { quantity: row.quantity, values: values };
			} );
			var mode = options.existingCount > 0 ? state.mode : 'replace';
			close();
			options.onApply( rows, mode );
		} );

		if ( dialog.showModal ) {
			dialog.showModal();
		} else {
			dialog.setAttribute( 'open', '' );
			dialog.style.cssText += ';position:fixed;inset:12px;margin:auto;z-index:100000';
			document.addEventListener( 'keydown', onKey );
		}
		input.focus();

		return { close: close };
	}

	window.YPPasteList = {
		open: open,
		parse: parse,
		tidyStrength: tidyStrength,
		_mapFromHeader: mapFromHeader,
		_mapFromContent: mapFromContent
	};
} )();
