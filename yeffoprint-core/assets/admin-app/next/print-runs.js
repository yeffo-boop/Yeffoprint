/**
 * Print runs (`#/print-runs`): every order that's ready to print, its
 * labels grouped by vinyl, so one roll is loaded once and several orders
 * print on one sheet (direct request: "group orders together for printing
 * if they're on the same material to save time from changing material
 * back and forth"; Jeff picked mockup A, mockups/production-batching/).
 *
 * - One lane per material, Holographic last (it cures overnight), the
 *   rest biggest first. Each lane lists the orders with labels on it;
 *   untick an order to leave it out of that run.
 * - "Send run to VersaWorks" / "Download PDF" build ONE sheet PDF for the
 *   lane with label-print.js (same packing, gaps, cut lines and settings
 *   as the Production view, design-sheet.js): each order's labels stay
 *   together under a printed "Order #N · name · N labels" header line.
 *   Never mixes materials.
 * - Stickers, food labels, packs, decals and skins the site has a print
 *   file for sit in the same lanes (direct request 2026-12-23). Ones cut
 *   as a plain rectangle or circle go on the sheet with the labels
 *   (`print`); the rest (`own_file`: die-cut outlines, sheets, decals,
 *   skins, too big for a panel) go to VersaWorks as their own file.
 * - Orders still waiting on a proof are shown greyed out, not printable.
 *
 * Data: /admin/next/board (which orders, in board order: Express first)
 * and /admin/print-runs?ids= (their labels, QR codes and template files).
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

	function isHolo( material ) {
		return /holo/i.test( material || '' );
	}

	function swatchClass( material ) {
		var m = String( material || '' ).toLowerCase();
		if ( /holo|prism/.test( m ) ) {
			return 'holo';
		}
		if ( /clear|transparent/.test( m ) ) {
			return 'clear';
		}
		if ( /silver|chrome|metal/.test( m ) ) {
			return 'silver';
		}
		if ( /gold/.test( m ) ) {
			return 'gold';
		}
		return 'white';
	}

	// Ship-size perf panels on by default (direct request 2026-12-16); the
	// switch in the Print plan box is remembered on this computer.
	var PANELS_KEY = 'ypPrintRunPanels';
	function panelsOn() {
		try { return '0' !== window.localStorage.getItem( PANELS_KEY ); } catch ( e ) { return true; }
	}

	function plural( n, one, many ) {
		return n.toLocaleString() + ' ' + ( 1 === n ? one : ( many || one + 's' ) );
	}

	/** "120 labels · 50 stickers" for a list of labels or sheet items. */
	function countText( list ) {
		var n = { label: 0, sticker: 0 };
		list.forEach( function ( l ) { n[ 'sticker' === l.kind ? 'sticker' : 'label' ] += l.quantity || 0; } );
		return ( n.label || ! n.sticker ? plural( n.label, 'label' ) : '' ) + ( n.label && n.sticker ? ' · ' : '' ) + ( n.sticker ? plural( n.sticker, 'sticker' ) : '' );
	}

	YP.views[ 'print-runs' ] = function ( viewEl ) {
		var tools = YP.sheetTools;
		var printer = window.YPLabelPrint && window.YPLabelSvg ? window.YPLabelPrint : null;
		var state = { cards: [], all: [], orders: {}, qrSvgs: {}, labelSvgs: {}, off: {}, busy: false, pending: null };
		var toastTimer;

		document.title = 'Print runs';
		viewEl.innerHTML = '<div class="ypn-pr"><p class="yp-field__hint" style="padding:20px">Loading ready orders&hellip;</p></div>';

		function printable( label ) {
			return !! label.own_file || !! ( printer && label.print && label.print.width_in && ( label.print.file || state.labelSvgs[ label.print.svg ] ) );
		}

		function noteSpot( label ) {
			var svg = label.print ? state.labelSvgs[ label.print.svg ] : null;
			return !! ( svg && /data-yp-box="note"|data-flow-note=/.test( svg.markup || '' ) );
		}

		function printNote( order, label ) {
			var note = order.print_note || {};
			if ( ! note.print || ( note.skip || [] ).indexOf( label.key ) !== -1 ) {
				return '';
			}
			return tools.notesOf( label ).map( function ( f ) { return String( f.display ).trim(); } ).join( '\n' );
		}

		function printItem( order, label, group ) {
			var p = label.print;
			return {
				kind: label.kind,
				svgData: state.labelSvgs[ p.svg ] || null,
				file: tools.fileOf( label ),
				values: p.values,
				width_in: p.width_in,
				height_in: p.height_in,
				shape: p.shape,
				corner: p.corner,
				cornerIn: null != p.corner_in ? p.corner_in : null,
				quantity: label.quantity,
				copies: p.file ? null : tools.copiesFor( label ),
				note: noteSpot( label ) ? printNote( order, label ) : '',
				holoBorderIn: tools.holoIn( label ),
				group: group
			};
		}

		function load() {
			return YP.request( api( 'admin/next/board' ) ).then( function ( board ) {
				state.all = board.orders || [];
				state.cards = ( board.orders || [] ).filter( function ( c ) {
					// In production: an order with some materials sent still has the rest to print.
					return 'ready' === c.column || 'printing' === c.column || 'approval' === c.column || 'proof' === c.column;
				} );
				// Ready orders first so they always fit in the 40 asked for.
				state.cards = state.cards.filter( function ( c ) { return 'printing' !== c.column; } ).concat( state.cards.filter( function ( c ) { return 'printing' === c.column; } ) );
				var ids = state.cards.map( function ( c ) { return c.id; } );
				// remakes=1: remakes waiting to print come back as their own rows.
				return YP.request( api( 'admin/print-runs?remakes=1&ids=' + ids.slice( 0, 40 ).join( ',' ) ) );
			} ).then( function ( runs ) {
				state.orders = {};
				( runs.orders || [] ).forEach( function ( o ) {
					// Labels already sent to VersaWorks stay off the runs (class-order-print-progress.php).
					var sent = o.sent || {};
					o.labels = ( o.labels || [] ).filter( function ( l ) { return ! sent[ l.key ]; } );
					state.orders[ o.id ] = o;
					if ( o.remake ) {
						state.cards.push( { id: o.id, column: 'ready', express: false, remake: true } );
					}
				} );
				// An In Production order only rides along once part of it went
				// out from here: older ones were printed by hand and are done.
				state.cards = state.cards.filter( function ( c ) {
					var o = state.orders[ c.id ];
					return 'printing' !== c.column || ( o && Object.keys( o.sent || {} ).length && o.labels.length );
				} );
				state.qrSvgs = runs.qr_svgs || {};
				state.labelSvgs = runs.label_svgs || {};
			} );
		}

		/** Lanes: [{ material, rows: [{ card, order, labels, pieces, ready, others }], pieces, ready }]. */
		function lanes() {
			var byMaterial = {};
			var list = [];
			state.cards.forEach( function ( card ) {
				var order = state.orders[ card.id ];
				if ( ! order ) {
					return;
				}
				var mats = {};
				order.labels.forEach( function ( l ) {
					var m = l.material || 'Other';
					( mats[ m ] = mats[ m ] || [] ).push( l );
				} );
				var names = Object.keys( mats );
				names.forEach( function ( m ) {
					if ( ! byMaterial[ m ] ) {
						byMaterial[ m ] = { material: m, rows: [], pieces: 0, ready: 0 };
						list.push( byMaterial[ m ] );
					}
					var labels = mats[ m ];
					var pieces = labels.reduce( function ( a, l ) { return a + ( l.quantity || 0 ); }, 0 );
					var ready = 'ready' === card.column || 'printing' === card.column;
					var row = {
						card: card,
						order: order,
						labels: labels,
						pieces: pieces,
						ready: ready,
						others: names.filter( function ( n ) { return n !== m; } )
					};
					byMaterial[ m ].rows.push( row );
					if ( ready ) {
						byMaterial[ m ].pieces += pieces;
						byMaterial[ m ].ready++;
					}
				} );
			} );
			list.sort( function ( a, b ) {
				return ( isHolo( a.material ) - isHolo( b.material ) ) || ( b.pieces - a.pieces );
			} );
			return list;
		}

		function picked( lane, row ) {
			return row.ready && ! state.off[ lane.material + '|' + row.card.id ];
		}

		function tagHtml( row ) {
			if ( ! row.ready ) {
				return '<span class="ypn-pr__tag is-wait">Proof waiting</span>';
			}
			if ( row.card.express ) {
				return '<span class="ypn-pr__tag is-express">Express</span>';
			}
			if ( row.card.remake ) {
				return '<span class="ypn-pr__tag is-remake">Remake</span>';
			}
			var p = row.card.promise;
			if ( p && p.ship_label ) {
				return '<span class="ypn-pr__tag' + ( 'late' === p.risk ? ' is-late' : '' ) + '">Ships ' + esc( p.ship_label ) + '</span>';
			}
			return '';
		}

		function chipsHtml( row ) {
			return row.labels.slice( 0, 3 ).map( function ( l ) {
				var name = ( l.fields || [] ).filter( function ( f ) { return f.display && 'color_choice' !== f.type; } )[ 0 ];
				return '<span class="ypn-pr__chip">' + esc( name ? String( name.display ).slice( 0, 18 ) : ( 'sticker' === l.kind ? String( l.name ).slice( 0, 32 ) : l.name ) ) + '</span>';
			} ).join( '' ) + ( row.labels.length > 3 ? '<span class="ypn-pr__chip">+' + ( row.labels.length - 3 ) + '</span>' : '' );
		}

		function laneTotals( lane ) {
			var rows = lane.rows.filter( function ( r ) { return picked( lane, r ); } );
			return {
				rows: rows,
				text: countText( rows.reduce( function ( a, r ) { return a.concat( r.labels ); }, [] ) ),
				pieces: rows.reduce( function ( a, r ) { return a + r.pieces; }, 0 )
			};
		}

		function draw() {
			var list = lanes();
			// An In Production order counts while it still has labels to send.
			var readyCards = state.cards.filter( function ( c ) {
				return 'ready' === c.column || ( 'printing' === c.column && state.orders[ c.id ] && state.orders[ c.id ].labels.length );
			} );
			var waiting = state.cards.filter( function ( c ) { return 'approval' === c.column || 'proof' === c.column; } ).length;
			var changesBefore = 0;
			readyCards.forEach( function ( c ) {
				var o = state.orders[ c.id ];
				var seen = {};
				( o ? o.labels : [] ).forEach( function ( l ) { seen[ l.material || 'Other' ] = 1; } );
				changesBefore += Object.keys( seen ).length;
			} );
			var activeLanes = list.filter( function ( l ) { return l.ready; } );
			var anyStickers = activeLanes.some( function ( l ) { return l.rows.some( function ( r ) { return r.ready && r.labels.some( function ( x ) { return 'sticker' === x.kind; } ); } ); } );
			var totalPieces = activeLanes.reduce( function ( a, l ) { return a + l.pieces; }, 0 );

			viewEl.innerHTML = '<div class="ypn-pr">' +
				floorHtml( readyCards.length ) +
				'<header class="ypn-pr__hero">' +
					'<p class="ypn-pr__eyebrow">Print runs</p>' +
					'<h2 class="ypn-pr__title">Load the vinyl once. <em>Print it all.</em></h2>' +
					'<p class="ypn-pr__lede">Every paid order that’s ready to print, grouped by material. Untick an order to leave it out, send the run, then move to the next roll.</p>' +
					'<div class="ypn-pr__stats">' +
						'<div class="ypn-pr__stat"><b>' + activeLanes.length + ( changesBefore > activeLanes.length ? ' <s>was ' + changesBefore + '</s>' : '' ) + '</b><span>vinyl changes</span></div>' +
						'<div class="ypn-pr__stat"><b>' + totalPieces.toLocaleString() + '</b><span>labels' + ( anyStickers ? ' + stickers' : '' ) + ' ready</span></div>' +
						'<div class="ypn-pr__stat"><b>' + readyCards.length + '</b><span>orders ready' + ( waiting ? ' · ' + waiting + ' waiting on proof' : '' ) + '</span></div>' +
					'</div>' +
				'</header>' +
				( list.length ? '<div class="ypn-pr__grid"><div class="ypn-pr__lanes">' + list.map( laneHtml ).join( '' ) + '</div>' + planHtml( activeLanes ) + '</div>'
					: '<div class="ypn-pr__empty">Nothing is ready to print right now. Orders show up here once they’re paid and every proof is approved.</div>' ) +
				'<div class="ypn-ds__toast" data-ypn-pr-toast hidden></div>' +
			'</div>';
		}

		/**
		 * Admin rebuild step 5 (owner 2026-12-18): the whole floor on one
		 * strip, Design → Print → Cure → Pack → Ship, with how many orders
		 * sit at each step and where to go for it. Counts from the board.
		 */
		function floorHtml( readyCount ) {
			var now = Date.now();
			var count = function ( fn ) { return state.all.filter( fn ).length; };
			var steps = [
				[ 'Design', count( function ( c ) { return 'proof' === c.column; } ), 'proofs to make', '#/production' ],
				[ 'Print', readyCount, 'ready to print', '' ],
				[ 'Cure', count( function ( c ) { return 'curing' === c.column && ! ( c.curing_ready_at && new Date( c.curing_ready_at ).getTime() <= now ); } ), 'holo curing 24h', '#/production' ],
				// In Production = on the printer / being packed; Preparing (every label
				// sent) and cured holo orders are waiting on their shipping label.
				[ 'Pack', count( function ( c ) { return 'printing' === c.column; } ), 'printing, to pack', '#/pack' ],
				[ 'Ship', count( function ( c ) { return 'preparing' === c.column || ( 'curing' === c.column && c.curing_ready_at && new Date( c.curing_ready_at ).getTime() <= now ); } ), 'ready for a label', '#/dashboard' ]
			];
			return '<nav class="ypn-floor" aria-label="Print floor steps">' + steps.map( function ( st, i ) {
				var inner = '<span class="ypn-floor__n">' + ( i + 1 ) + '</span><b>' + esc( st[ 0 ] ) + '</b><span class="ypn-floor__c">' + st[ 1 ] + '</span><span class="ypn-floor__s">' + esc( st[ 2 ] ) + '</span>';
				return st[ 3 ]
					? '<a class="ypn-floor__step" href="' + escAttr( st[ 3 ] ) + '">' + inner + '</a>'
					: '<span class="ypn-floor__step is-here">' + inner + '</span>';
			} ).join( '' ) + '</nav>';
		}

		function laneHtml( lane, i ) {
			var t = laneTotals( lane );
			var key = escAttr( lane.material );
			return '<section class="ypn-pr__lane' + ( 0 === i ? ' is-first' : '' ) + '">' +
				'<div class="ypn-pr__lanehead">' +
					'<span class="ypn-pr__num">' + ( i + 1 ) + '</span>' +
					'<span class="ypn-pr__sw ypn-pr__sw--' + swatchClass( lane.material ) + '"></span>' +
					'<div class="ypn-pr__lanename"><h3>' + esc( lane.material ) + '</h3>' +
						'<p>' + plural( t.rows.length, 'order' ) + ' · ' + t.text + '</p></div>' +
					'<div class="ypn-pr__actions">' +
						'<button type="button" class="ypn-btn ypn-btn--primary" data-ypn-pr-send="' + key + '"' + ( t.rows.length ? '' : ' disabled' ) + '>Send run to VersaWorks</button>' +
						'<button type="button" class="ypn-btn" data-ypn-pr-pdf="' + key + '"' + ( t.rows.length ? '' : ' disabled' ) + '>Download PDF</button>' +
					'</div>' +
				'</div>' +
				lane.rows.map( function ( row ) {
					var own = row.labels.filter( function ( l ) { return l.own_file; } ).length;
					var on = picked( lane, row );
					return '<label class="ypn-pr__row' + ( row.ready ? '' : ' is-off' ) + '">' +
						'<input type="checkbox" data-ypn-pr-pick="' + escAttr( lane.material + '|' + row.card.id ) + '"' + ( on ? ' checked' : '' ) + ( row.ready ? '' : ' disabled' ) + '>' +
						'<span class="ypn-pr__who"><b>#' + esc( row.order.number ) + ' · ' + esc( row.order.customer || '' ) + '</b>' +
							'<small>' + plural( row.labels.length, 'design' ) + ( own ? ' · ' + ( own === row.labels.length ? '' : own + ' ' ) + 'sent as ' + ( 1 === own ? 'its own file' : 'their own files' ) : '' ) + ( row.others.length ? ' · also on ' + esc( row.others.join( ', ' ) ) : '' ) + '</small></span>' +
						'<span class="ypn-pr__chips">' + chipsHtml( row ) + '</span>' +
						'<span class="ypn-pr__count">' + row.pieces.toLocaleString() + '</span>' +
						tagHtml( row ) +
					'</label>';
				} ).join( '' ) +
			'</section>';
		}

		function planHtml( active ) {
			return '<aside class="ypn-pr__plan">' +
				'<p class="ypn-pr__eyebrow">Tonight’s order</p><h3>Print plan</h3>' +
				'<ol>' + active.map( function ( lane ) {
					var t = laneTotals( lane );
					return '<li><span class="ypn-pr__sw ypn-pr__sw--' + swatchClass( lane.material ) + '"></span><span><b>' + esc( lane.material ) + '</b><small>' + plural( t.rows.length, 'order' ) + ' · ' + t.text + '</small></span></li>';
				} ).join( '' ) + '</ol>' +
				'<p class="ypn-pr__note">Holographic goes <b>last</b> so it can cure overnight. Express orders sit at the top of each run.</p>' +
				'<label class="ypn-pr__panels"><input type="checkbox" data-ypn-pr-panels' + ( panelsOn() ? ' checked' : '' ) + '> <span><b>Ship-size perf panels</b><small>Each order gets its own panel, up to 5.5 × 8.5" to fit the 6×10 mailers, with a perf box around the sheet and perf lines between panels so it tears apart by order.</small></span></label>' +
				'<p class="yp-field__hint">Each order’s labels stay together on the sheet under a printed order line, so you can split the sheet and bag by order. Sheet setup (width, gap, corners) is the same as the Production view’s.</p>' +
			'</aside>';
		}

		function toast( html, ms ) {
			var el = viewEl.querySelector( '[data-ypn-pr-toast]' );
			if ( ! el ) {
				return;
			}
			el.innerHTML = html;
			el.hidden = false;
			clearTimeout( toastTimer );
			toastTimer = setTimeout( function () { el.hidden = true; }, ms || 2500 );
		}

		function saveBlob( blob, name ) {
			var url = URL.createObjectURL( blob );
			var a = document.createElement( 'a' );
			a.href = url;
			a.download = name;
			document.body.appendChild( a );
			a.click();
			a.remove();
			setTimeout( function () { URL.revokeObjectURL( url ); }, 60000 );
		}

		function run( material, send, notesChecked ) {
			if ( state.busy ) {
				toast( 'Still making the last run…' );
				return;
			}
			if ( ! printer || ! tools ) {
				toast( 'The label printer code didn’t load. Reload the page.', 6000 );
				return;
			}
			var lane = lanes().filter( function ( l ) { return l.material === material; } )[ 0 ];
			var rows = lane ? laneTotals( lane ).rows : [];
			// Express first, then board order (oldest first).
			rows.sort( function ( a, b ) { return ( b.card.express - a.card.express ) || ( state.cards.indexOf( a.card ) - state.cards.indexOf( b.card ) ); } );
			var items = [];
			var ownFiles = []; // Stickers with their own print file: [ { row, label } ].
			var skipped = 0;
			var noted = [];
			rows.forEach( function ( row ) {
				var ok = row.labels.filter( printable );
				skipped += row.labels.length - ok.length;
				ok = ok.filter( function ( l ) {
					if ( l.own_file ) {
						ownFiles.push( { row: row, label: l } );
					}
					return ! l.own_file;
				} );
				var group = {
					key: String( row.order.id ),
					label: ( row.order.remake ? 'Remake #' : 'Order #' ) + row.order.number + ' · ' + ( row.order.customer || 'Guest' ) + ( row.card.express ? ' · EXPRESS' : '' ) + ' · ' + countText( ok ),
					// Scan-to-pack reads this code off the header (next/pack.js).
					// A remake's reads "P1188R1:MATERI", which opens its own box.
					code: ! printer.packCode ? '' : ( row.order.remake ? printer.packCode( row.order.order_id + row.order.remake, material ) : printer.packCode( row.order.id, material ) )
				};
				ok.forEach( function ( l ) {
					if ( tools.notesOf( l ).length ) {
						noted.push( { row: row, label: l } );
					}
					items.push( Object.assign( printItem( row.order, l, group ), { labelKey: l.key, sentOrder: row.order.order_id || row.order.id, sentRemake: row.order.remake || '' } ) );
				} );
			} );
			if ( ! items.length && ! ownFiles.length ) {
				toast( 'None of these labels has an SVG template file and a measured size, so there’s nothing to lay out.', 6000 );
				return;
			}
			if ( noted.length && ! notesChecked ) {
				state.pending = function () { run( material, send, true ); };
				toast( '<b>⚠ ' + plural( noted.length, 'label' ) + ' in this run ' + ( 1 === noted.length ? 'has' : 'have' ) + ' design notes:</b><ul class="ypn-ds__toastnotes">' +
					noted.map( function ( n ) {
						return '<li>#' + esc( n.row.order.number ) + ': ' + tools.notesOf( n.label ).map( function ( f ) { return esc( f.display ); } ).join( ' · ' ) + '</li>';
					} ).join( '' ) + '</ul><button type="button" class="ypn-ds__undo" data-ypn-pr-anyway>Checked, print run</button>', 60000 );
				return;
			}
			var s = tools.printSettings();
			var baseName = 'run-' + rows.map( function ( r ) { return tools.slug( r.order.number ); } ).slice( 0, 6 ).join( '-' ) + ( rows.length > 6 ? '-and-more' : '' ) + '-' + tools.slug( material );
			var everything = countText( items.concat( ownFiles.map( function ( f ) { return f.label; } ) ) );
			// About 200 labels a file (direct request 2026-12-17; Sheet setup
			// "Labels per file"), none longer than "Max sheet length"; an order
			// stays in one file when it fits.
			var sizes = { sheetWidthIn: s.width, marginIn: s.margin, gapIn: s.gapMm / 25.4, maxLengthIn: s.maxLen, panels: panelsOn(), jobName: 'x' };
			var parts = items.length ? printer.splitSheets( items, s.perFile, sizes ) : [];
			// Each order's sheets numbered across every file (Scan-to-pack needs them all).
			var numbers = parts.length > 1 && printer.sheetNumbers ? printer.sheetNumbers( parts, sizes ) : [];
			state.busy = true;
			toast( 'Making the ' + esc( material ) + ' run…', 600000 );
			var lines = [];
			var stationUp = false;
			var chain = Promise.resolve();
			parts.forEach( function ( part, j ) {
				var partName = parts.length > 1 ? ' · file ' + ( j + 1 ) + ' of ' + parts.length : '';
				// The orders on this file, and which of their labels it finishes,
				// so each order's status can follow. A remake row prints for its
				// original order, and its labels count toward the remake (it
				// becomes ready to pack once they're all sent).
				var orderIds = [];
				var sentKeys = {};
				var sentRemakes = {};
				var groups = [];
				part.forEach( function ( it ) {
					var id = it.sentOrder;
					if ( orderIds.indexOf( id ) < 0 ) {
						orderIds.push( id );
					}
					if ( groups.indexOf( it.group.key + it.sentRemake ) < 0 ) {
						groups.push( it.group.key + it.sentRemake );
					}
					if ( false === it.lastPart ) {
						return;
					}
					if ( it.sentRemake ) {
						sentRemakes[ id ] = sentRemakes[ id ] || {};
						sentRemakes[ id ][ it.sentRemake ] = ( sentRemakes[ id ][ it.sentRemake ] || [] ).concat( [ it.labelKey ] );
					} else {
						sentKeys[ id ] = ( sentKeys[ id ] || [] ).concat( [ it.labelKey ] );
					}
				} );
				var filename = baseName + ( parts.length > 1 ? '-part-' + ( j + 1 ) + '-of-' + parts.length : '' ) + '-sheet.pdf';
				chain = chain.then( function () {
					return printer.sheetPdf( part, {
						sheetWidthIn: s.width,
						marginIn: s.margin,
						gapIn: s.gapMm / 25.4,
						maxLengthIn: s.maxLen,
						cornerIn: tools.cornerIn( s ),
						qrSvgs: state.qrSvgs,
						panels: panelsOn(),
						sheetNumbers: numbers[ j ] || null,
						jobName: 'Print run · ' + plural( groups.length, 'order' ) + ' · ' + material + partName,
						onProgress: function ( done, total ) {
							toast( 'Drawing ' + esc( material ) + esc( partName ) + '… ' + done + ' of ' + total, 600000 );
						}
					} ).then( function ( result ) {
						var line = countText( part ) + ' from ' + plural( groups.length, 'order' ) + ' on ' + result.length.toFixed( 1 ) + '" of ' + esc( material ) + ( result.pages > 1 ? ' (' + result.pages + ' pages)' : '' ) +
							( result.panels ? ', ' + plural( result.panels.count, 'perf panel' ) + ' ' + result.panels.width + '" wide, ' + result.panels.across + ' across' : '' ) +
							( result.panelMiss ? ' as a plain sheet (' + esc( result.panelMiss ) + ')' : '' );
						if ( ! send ) {
							saveBlob( result.blob, filename );
							lines.push( line );
							// A moment between downloads so the browser keeps them all.
							return new Promise( function ( r ) { setTimeout( r, 400 ); } );
						}
						return tools.upload( { order_ids: orderIds, sent_keys: sentKeys, sent_remakes: sentRemakes, material: material, filename: filename }, result.blob, result, function ( sent, size ) {
							toast( 'Sending' + esc( partName ) + ' to the print station… ' + Math.round( sent / size * 100 ) + '%', 600000 );
						} ).then( function ( res ) {
							lines.push( line );
							stationUp = !! ( res && res.script_online );
						} );
					} );
				} );
			} );
			// Then the stickers that print as their own file, one at a time.
			ownFiles.forEach( function ( f, j ) {
				var line = countText( [ f.label ] ) + ' (' + esc( f.label.name ) + ', #' + esc( f.row.order.number ) + ') as ' + ( 1 === ownFiles.length ? 'its' : 'their' ) + ' own file';
				chain = chain.then( function () {
					toast( ( send ? 'Sending' : 'Making' ) + ' sticker file ' + ( j + 1 ) + ' of ' + ownFiles.length + '…', 600000 );
					if ( send ) {
						return tools.sendSticker( f.label.custom_order_id, f.row.order.remake ).then( function ( res ) {
							lines.push( line );
							stationUp = !! ( res && res.script_online );
						} );
					}
					return fetch( f.label.pdf_url, { credentials: 'same-origin' } ).then( function ( r ) {
						if ( ! r.ok ) {
							throw new Error( 'The print file for ' + f.label.name + ' couldn’t be made.' );
						}
						return r.blob();
					} ).then( function ( blob ) {
						saveBlob( blob, f.label.filename );
						lines.push( line );
						return new Promise( function ( r ) { setTimeout( r, 400 ); } );
					} );
				} );
			} );
			var files = parts.length + ownFiles.length;
			chain.then( function () {
				var left = skipped ? ' ' + plural( skipped, 'design' ) + ' left off (no SVG file or no size); print ' + ( 1 === skipped ? 'it' : 'them' ) + ' from the order’s Production view.' : '';
				var what = files > 1 ? everything + ' in ' + files + ' files: ' + lines.join( '; ' ) : lines[ 0 ];
				if ( ! send ) {
					return what + '.' + left;
				}
				return what + ( files > 1 ? '. Sent to VersaWorks.' : ' sent to VersaWorks.' ) + ( stationUp ? ' The print station is dropping ' + ( files > 1 ? 'them' : 'it' ) + ' in the hot folder now.' : ' <b>The print station on the print computer isn’t on</b>, so ' + ( files > 1 ? 'they’ll' : 'it’ll' ) + ' go in when it starts.' ) + left;
			} ).then( function ( msg ) {
				if ( ! send ) {
					toast( msg, 10000 );
					return;
				}
				// Sent labels drop off the lanes; their orders are In Production now.
				return load().then( draw ).catch( function () {} ).then( function () {
					toast( msg, 10000 );
				} );
			} ).catch( function ( error ) {
				// Files sent before it failed drop off the lanes, so they aren't sent twice.
				return ( send && lines.length ? load().then( draw ).catch( function () {} ) : Promise.resolve() ).then( function () {
					toast( ( send && lines.length ? 'Sent ' + lines.length + ' of ' + files + ' files, then stopped: ' : 'Couldn’t make the run: ' ) + esc( error.message ), 8000 );
				} );
			} ).then( function () {
				state.busy = false;
			} );
		}

		viewEl.addEventListener( 'change', function ( e ) {
			if ( e.target.closest( '[data-ypn-pr-panels]' ) ) {
				try { window.localStorage.setItem( PANELS_KEY, e.target.checked ? '1' : '0' ); } catch ( err ) {}
				return;
			}
			var box = e.target.closest( '[data-ypn-pr-pick]' );
			if ( ! box ) {
				return;
			}
			var key = box.getAttribute( 'data-ypn-pr-pick' );
			if ( box.checked ) {
				delete state.off[ key ];
			} else {
				state.off[ key ] = true;
			}
			draw();
		} );

		viewEl.addEventListener( 'click', function ( e ) {
			var send = e.target.closest( '[data-ypn-pr-send]' );
			var pdf = e.target.closest( '[data-ypn-pr-pdf]' );
			if ( send ) {
				run( send.getAttribute( 'data-ypn-pr-send' ), true, false );
			} else if ( pdf ) {
				run( pdf.getAttribute( 'data-ypn-pr-pdf' ), false, false );
			} else if ( e.target.closest( '[data-ypn-pr-anyway]' ) && state.pending ) {
				var next = state.pending;
				state.pending = null;
				next();
			}
		} );

		load().then( draw ).catch( function ( error ) {
			viewEl.innerHTML = '<div class="ypn-pr"><p class="yp-field__hint" style="padding:20px">Couldn’t load the ready orders: ' + esc( error.message ) + '</p></div>';
		} );
	};
}() );
