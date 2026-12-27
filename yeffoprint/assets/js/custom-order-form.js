/**
 * Create a Custom Label form (PROJECT_SPEC §13, extended by the batching +
 * fee-skip plan) — a separate flow from the Template configurator, not a
 * preview/live-pricing experience: loads Size/Material options and the
 * current design fee, handles multi-file upload (each file goes to the
 * server immediately on selection so the customer sees per-file success/
 * failure before submitting), then posts the full request and hands off to
 * WooCommerce checkout to actually pay whatever's due.
 *
 * Three submission modes (mirrors class-custom-order-controller.php's
 * parse_mode()): 'new_design' (default, $25 design fee), 'own_design' (the
 * customer already has a print-ready file — fee skipped, upload required),
 * and 'reorder' (a past, already-finished design of this customer's own —
 * fee skipped, picked from GET /custom-orders/eligible-reorders).
 *
 * The single Size/Material/Quantity/Compound fields became a batch: one or
 * more always-expanded rows (add/duplicate/remove), each its own size +
 * material + quantity + compound/strength, submitted as `batch[]`. Rows are
 * only ever rebuilt wholesale on structural changes (add/duplicate/remove/
 * prefill) — a field-level edit (a select's change, typing in an input)
 * mutates that row's state in place and re-requests the price preview,
 * without touching the DOM the customer is currently interacting with.
 *
 * Under 'new_design' only, an admin-only sibling block (blocks/label-
 * designer-choice — see its own docblock) adds a second choice: describe
 * it here in this form, or use the Label Designer canvas instead (a
 * separate, self-contained app — see label-designer.js — with its own
 * `<form>` and its own submission). This file owns the mode radiogroup
 * (now a sibling of both forms, not nested inside this one, so switching
 * to the canvas doesn't hide it) and the design-method radiogroup that
 * toggles between them; the elements below are simply absent for a
 * non-admin, since that block renders nothing for them — every reference
 * to them below stays a no-op in that case, and the page behaves exactly
 * as it always has.
 */
( function () {
	'use strict';

	if ( typeof yeffoprintCustomOrder === 'undefined' ) {
		return;
	}

	var root = document.getElementById( 'yp-custom-order' );
	if ( ! root ) {
		return;
	}

	var statusEl = root.querySelector( '.yp-configurator__status' );
	var form = document.getElementById( 'yp-custom-order-form' );
	// Root-scoped, not form-scoped: the mode radiogroup is now a sibling
	// of <form>, not nested inside it (see this file's own docblock).
	var modeGroupEl = root.querySelector( '[data-yp-co-mode-group]' );
	var modeRadios = Array.prototype.slice.call( root.querySelectorAll( 'input[name="mode"]' ) );
	var reorderPickerEl = root.querySelector( '[data-yp-co-reorder-picker]' );
	var reorderSelectEl = document.getElementById( 'yp-co-reorder-select' );
	var reorderEmptyEl = root.querySelector( '[data-yp-co-reorder-empty]' );
	var batchContainerEl = root.querySelector( '[data-yp-co-batch]' );
	var addRowButton = root.querySelector( '[data-yp-co-add-row]' );
	var filesLabelTextEl = root.querySelector( '[data-yp-co-files-label-text]' );
	var filesHintEl = root.querySelector( '[data-yp-co-files-hint]' );
	var filesInput = document.getElementById( 'yp-co-files' );
	var fileListEl = root.querySelector( '[data-yp-co-file-list]' );
	var submitButton = root.querySelector( '[data-yp-co-submit]' );
	var feeEl = root.querySelector( '[data-yp-co-fee]' );
	var labelsTotalEl = root.querySelector( '[data-yp-co-labels-total]' );
	var totalEl = root.querySelector( '[data-yp-co-total]' );
	var aiPanelEl = root.querySelector( '[data-yp-ai-panel]' );
	var summaryListEl = root.querySelector( '[data-yp-co-summary]' );
	var barEl = root.querySelector( '[data-yp-co-bar]' );
	var barTotalEl = root.querySelector( '[data-yp-co-bar-total]' );

	// Present only for an admin viewer — blocks/label-designer-choice
	// renders nothing at all for everyone else, so these are simply null
	// there and every reference to them below is a guarded no-op.
	var designMethodGroupEl = root.querySelector( '[data-yp-co-design-method-group]' );
	var designMethodRadios = designMethodGroupEl ? Array.prototype.slice.call( designMethodGroupEl.querySelectorAll( 'input[name="design_method"]' ) ) : [];
	var labelDesignerContainerEl = root.querySelector( '[data-yp-ld-container]' );
	var ldChoiceBackButton = root.querySelector( '[data-yp-ld-choice-back]' );

	var state = { mode: 'new_design', designMethod: 'form' };
	var formLoaded = false;

	var sizesData = [];
	var materialsData = [];
	var quantityPresets = [];
	// The shared Label Fields every Template uses (Compound Name, Strength,
	// Batch Number, Expiration Date, …) — /custom-orders/options. Empty
	// only if none are set up, which brings back the older two boxes.
	var labelFields = [];
	var batchRows = [];
	var nextRowId = 0;
	var uploadedFiles = []; // { name, id, error }
	var formErrorEl = null;
	var pricingRequestId = 0;
	var eligibleReorders = [];
	var eligibleReordersLoaded = false;

	function formatCurrency( amount ) {
		return '$' + Number( amount ).toFixed( 2 );
	}

	function escapeHtml( value ) {
		var div = document.createElement( 'div' );
		div.textContent = value == null ? '' : String( value );
		return div.innerHTML;
	}

	/** First in-stock material, so a new/duplicated row never defaults to an unselectable option — falls back to the first material regardless of stock only if every single one is out. */
	function firstAvailableMaterialId() {
		if ( ! materialsData.length ) {
			return 0;
		}
		var available = materialsData.filter( function ( m ) { return false !== m.in_stock; } );
		return ( available.length ? available[ 0 ] : materialsData[ 0 ] ).id;
	}

	/* ---------- Batch rows ---------- */

	// YeffoPrint_Field_Schema::QR_MAX_CHARS (the server trims to it too).
	var QR_MAX_CHARS = 500;

	/** A field for some sizes only (a bag's tablet count): is it asked for on this row? YeffoPrint_Field_Schema::for_size(). */
	function fieldFitsSize( field, row ) {
		var size = sizesData.filter( function ( s ) { return s.id === row.size_id; } )[ 0 ];
		return ! field.for_size || ( !! size && String( size.name ).toLowerCase().indexOf( field.for_size ) !== -1 );
	}

	function syncRowFieldsToSize( row, rowEl ) {
		labelFields.forEach( function ( field ) {
			var input = field.for_size ? rowEl.querySelector( '[data-row-value="' + field.id + '"]' ) : null;
			if ( input ) {
				input.closest( '.yp-field' ).hidden = ! fieldFitsSize( field, row );
			}
		} );
	}

	function defaultValues() {
		var values = {};
		labelFields.forEach( function ( field ) {
			values[ field.id ] = field.default || '';
		} );
		return values;
	}

	function compoundField() {
		return labelFields.filter( function ( field ) {
			return 'text' === field.type && /compound/i.test( field.label );
		} )[ 0 ] || null;
	}

	/** "KLOW 80mg" — a row's Compound and Strength answers (or its older single text). */
	function rowDetails( row ) {
		if ( ! labelFields.length ) {
			return String( row.compound_strength || '' ).trim();
		}
		return labelFields.filter( function ( field ) {
			return 'text' === field.type && /compound|strength/i.test( field.label );
		} ).map( function ( field ) {
			return String( row.values[ field.id ] || '' ).trim();
		} ).filter( Boolean ).join( ' ' );
	}

	/** Everything the row will print, for the "We'll print" recap (same as the product page's). */
	function rowPrintedText( row ) {
		if ( ! labelFields.length ) {
			return String( row.compound_strength || '' ).trim();
		}
		return labelFields.filter( function ( field ) {
			return ( 'text' === field.type || 'textarea' === field.type ) && fieldFitsSize( field, row );
		} ).map( function ( field ) {
			return String( row.values[ field.id ] || '' ).trim();
		} ).filter( Boolean ).join( ' · ' );
	}

	function rowQr( row ) {
		var qrField = labelFields.filter( function ( field ) { return 'qr_code' === field.type; } )[ 0 ];
		return String( ( qrField ? row.values[ qrField.id ] : row.qr_url ) || '' ).trim();
	}

	/** A row saved before Label Fields (one compound/strength text, a QR address) as field answers. */
	function valuesFromLegacyText( compoundStrength, qrUrl ) {
		var values = defaultValues();
		var compound = compoundField();
		var qrField = labelFields.filter( function ( field ) { return 'qr_code' === field.type; } )[ 0 ];
		if ( compound && compoundStrength ) {
			values[ compound.id ] = String( compoundStrength ).slice( 0, compound.max_chars );
		}
		if ( qrField && qrUrl ) {
			values[ qrField.id ] = qrUrl;
		}
		return values;
	}

	function createRow( overrides ) {
		return Object.assign( {
			values: defaultValues(),
			id: nextRowId++,
			size_id: sizesData.length ? sizesData[ 0 ].id : 0,
			material_id: firstAvailableMaterialId(),
			quantity: quantityPresets[ 0 ] || 10,
			compound_strength: '',
			qr_url: '',
			custom_width_in: '',
			custom_height_in: '',
			holo_border: 'yes'
		}, overrides || {} );
	}

	function findRowIndex( rowId ) {
		for ( var i = 0; i < batchRows.length; i++ ) {
			if ( batchRows[ i ].id === rowId ) {
				return i;
			}
		}
		return -1;
	}

	function currentBatchPayload() {
		return batchRows.map( function ( row ) {
			return Object.assign( {
				size_id: row.size_id,
				material_id: row.material_id,
				quantity: row.quantity,
				compound_strength: row.compound_strength,
				qr_url: String( row.qr_url || '' ).trim(),
				values: labelFields.length ? row.values : undefined,
				custom_width_in: rowNeedsCustomSize( row ) ? parseFloat( row.custom_width_in ) || 0 : 0,
				custom_height_in: rowNeedsCustomSize( row ) ? parseFloat( row.custom_height_in ) || 0 : 0,
				holo_border: rowIsHolographic( row ) ? row.holo_border : ''
			}, rowFilePayload( row ) );
		} );
	}

	function rowIsHolographic( row ) {
		return window.YPLabelPickers.isHolographic( materialsData.filter( function ( m ) { return m.id === row.material_id; } )[ 0 ] );
	}

	/** The short "Worth the extra day" note and border pills under a row's materials, only while Holographic is picked. */
	function renderRowHolo( row, rowEl ) {
		var holoEl = rowEl.querySelector( '[data-row-holo]' );
		var pickers = window.YPLabelPickers;
		if ( ! rowIsHolographic( row ) ) {
			holoEl.hidden = true;
			holoEl.innerHTML = '';
			return;
		}
		holoEl.hidden = false;
		holoEl.innerHTML = pickers.holoNoticeHtml( true ) +
			pickers.holoBorderHtml( 'no' !== row.holo_border, { compact: true, labelId: 'yp-co-row-' + row.id + '-holo-label' } );
		holoEl.querySelectorAll( '[data-holo-border]' ).forEach( function ( button ) {
			button.addEventListener( 'click', function () {
				row.holo_border = button.getAttribute( 'data-holo-border' );
				renderRowFile( row, rowEl );
				renderRowHolo( row, rowEl );
				renderSummary();
			} );
		} );
	}

	/* ---------- Print-ready file per label row ---------- */

	// Direct request (2026-12-09): "How can we handle processing of print
	// ready files customers upload?" — under "I have my own print-ready
	// design" every label row gets its own file, checked the moment it
	// lands (print-file.js): sharp enough at the label's size, same shape,
	// crop marks / white margins trimmed, a pink die line flagged. The
	// preview shows it at the label's size with the cut line, the safe
	// line and the bleed, so the customer sees what will print. The
	// production view prints the same file with the cut line.
	var BLEED_MM = 1.6;   // 1/16"
	var SAFE_MM = 1.5;
	var CORNER_MM = 2;
	var HOLO_BORDER_MM = 1.5;

	function rowFileMode() {
		return 'own_design' === state.mode || 'reorder' === state.mode;
	}

	/** A row's print size in mm, or null while a Custom size is blank. */
	function rowTarget( row ) {
		var size = sizesData.filter( function ( s ) { return s.id === row.size_id; } )[ 0 ];
		if ( ! size ) {
			return null;
		}
		if ( pickers.hasDimensions( size ) ) {
			return { widthMm: size.print_width_mm, heightMm: size.print_height_mm, circle: pickers.isCircle( size ) };
		}
		if ( ! rowCustomSizeValid( row ) ) {
			return null;
		}
		return { widthMm: parseFloat( row.custom_width_in ) * 25.4, heightMm: parseFloat( row.custom_height_in ) * 25.4, circle: false };
	}

	function rowRounded( row ) {
		var corner = labelFields.filter( function ( f ) { return 'corner_style' === f.type; } )[ 0 ];
		return !! ( corner && 'rounded' === row.values[ corner.id ] );
	}

	/** The row file's problems: { bad: [], warn: [], ok: [] } of short HTML lines. */
	function rowFileVerdict( row, target ) {
		var c = row.file && row.file.check;
		var out = { bad: [], warn: [], ok: [] };
		if ( ! c ) {
			return out;
		}
		if ( c.blank ) {
			out.bad.push( '<b>Looks blank.</b> We couldn’t find any artwork in this file.' );
		}
		if ( c.vector ) {
			out.ok.push( '<b>Sharp:</b> vector file, prints crisp at any size' );
		} else if ( c.ppi && target ) {
			var min = window.YPPrintFile.minPixels( target.widthMm, target.heightMm );
			if ( c.ppi >= 300 ) {
				out.ok.push( '<b>Sharp:</b> ' + c.ppi + ' ppi at this size' );
			} else if ( c.ppi >= 200 ) {
				out.warn.push( '<b>A little soft:</b> ' + c.ppi + ' ppi at this size (300 is ideal). A ' + min.w + ' × ' + min.h + ' px image or a PDF/SVG prints sharper.' );
			} else {
				out.bad.push( '<b>Blurry when printed:</b> only ' + c.ppi + ' ppi at this size (we need 300). Upload an image at least <b>' + min.w + ' × ' + min.h + ' px</b>, or a PDF/SVG.' );
			}
		}
		if ( target ) {
			if ( false === c.shapeOk ) {
				out.bad.push( '<b>Different shape:</b> your file is ' + aiRatioText( c.fileRatio ).replace( ' : ', ':' ) + ', the label is ' + aiRatioText( c.labelRatio ).replace( ' : ', ':' ) + '. The edges get cut off (see the preview).' );
			} else {
				out.ok.push( '<b>Fits:</b> same shape as the label' );
			}
		}
		if ( c.marks ) {
			out.warn.push( '<b>Crop marks found.</b> We add our own cut line, so we print only the art inside your marks.' );
		} else if ( c.trimmed ) {
			out.warn.push( '<b>White border trimmed.</b> We print only the artwork inside it.' );
		}
		if ( c.dieLine ) {
			out.bad.push( '<b>A pink cut line is drawn in your art.</b> It would print on the label. Upload the file without it.' );
		}
		return out;
	}

	function rowFileNeedsChoice( row ) {
		if ( ! row.file || ! row.file.check || row.file.anyway ) {
			return false;
		}
		return rowFileVerdict( row, rowTarget( row ) ).bad.length > 0;
	}

	/** The label at its size: art (trimmed, covering), bleed, cut line, safe line, holo strip. */
	function drawRowPreview( row, target, canvasEl ) {
		var f = row.file;
		var art = window.YPPrintFile.crop( f.rendered, f.check.box );
		var px = Math.min( 340, canvasEl.parentNode.clientWidth - 24 || 300 );
		var totalW = target.widthMm + 2 * BLEED_MM;
		var totalH = target.heightMm + 2 * BLEED_MM;
		var k = px / totalW;
		var dpr = window.devicePixelRatio || 1;
		canvasEl.width = Math.round( totalW * k * dpr );
		canvasEl.height = Math.round( totalH * k * dpr );
		canvasEl.style.width = Math.round( totalW * k ) + 'px';
		canvasEl.style.height = Math.round( totalH * k ) + 'px';
		var ctx = canvasEl.getContext( '2d' );
		ctx.scale( k * dpr, k * dpr );

		var holo = rowIsHolographic( row ) && 'no' !== row.holo_border ? HOLO_BORDER_MM : 0;
		var r = target.circle ? 0 : ( rowRounded( row ) ? CORNER_MM : 0 );
		var cover = function ( x, y, w, h ) {
			var s = Math.max( w / art.width, h / art.height );
			var dw = art.width * s, dh = art.height * s;
			ctx.drawImage( art, x + ( w - dw ) / 2, y + ( h - dh ) / 2, dw, dh );
		};
		var shape = function ( x, y, w, h, rad ) {
			ctx.beginPath();
			if ( target.circle ) {
				ctx.arc( x + w / 2, y + h / 2, Math.min( w, h ) / 2, 0, Math.PI * 2 );
				return;
			}
			rad = Math.max( 0, Math.min( rad, w / 2, h / 2 ) );
			ctx.moveTo( x + rad, y );
			ctx.arcTo( x + w, y, x + w, y + h, rad );
			ctx.arcTo( x + w, y + h, x, y + h, rad );
			ctx.arcTo( x, y + h, x, y, rad );
			ctx.arcTo( x, y, x + w, y, rad );
			ctx.closePath();
		};
		var b = BLEED_MM, w = target.widthMm, h = target.heightMm;

		if ( holo ) {
			var g = ctx.createLinearGradient( 0, 0, totalW, totalH );
			g.addColorStop( 0, '#c9eefc' );
			g.addColorStop( 0.5, '#f1cdfb' );
			g.addColorStop( 1, '#fff1b8' );
			ctx.fillStyle = g;
			ctx.fillRect( 0, 0, totalW, totalH );
			ctx.save();
			shape( b + holo, b + holo, w - 2 * holo, h - 2 * holo, Math.max( 0, r - holo ) );
			ctx.clip();
			cover( b + holo, b + holo, w - 2 * holo, h - 2 * holo );
			ctx.restore();
		} else {
			// Bleed: the art carries on past the cut, shown faded.
			ctx.globalAlpha = 0.45;
			cover( 0, 0, totalW, totalH );
			ctx.globalAlpha = 1;
			ctx.save();
			shape( b, b, w, h, r );
			ctx.clip();
			cover( b, b, w, h );
			ctx.restore();
		}
		ctx.lineWidth = 0.35;
		ctx.strokeStyle = '#e91e8c';
		shape( b, b, w, h, r );
		ctx.stroke();
		ctx.setLineDash( [ 0.8, 0.6 ] );
		ctx.lineWidth = 0.25;
		ctx.strokeStyle = '#29b6f6';
		shape( b + SAFE_MM, b + SAFE_MM, w - 2 * SAFE_MM, h - 2 * SAFE_MM, Math.max( 0, r - SAFE_MM ) );
		ctx.stroke();
		ctx.setLineDash( [] );
	}

	function rowFileHtml( row, target ) {
		var f = row.file;
		var id = 'yp-co-row-' + row.id + '-file';
		var picker = '<input type="file" id="' + id + '" accept=".pdf,.svg,.png,.jpg,.jpeg,application/pdf,image/svg+xml,image/png,image/jpeg" hidden data-row-file-input />';
		var head = '<span class="yp-field__label">Your print-ready file <span class="description">(required)</span></span>';
		if ( ! f ) {
			return head + picker +
				'<label class="yp-row-file__drop" for="' + id + '"><strong>Upload the file for this label</strong>' +
				'<span>PDF, SVG, PNG or JPG' + ( target ? ', made at ' + Math.round( target.widthMm * 10 ) / 10 + ' × ' + Math.round( target.heightMm * 10 ) / 10 + ' mm (300 ppi or vector)' : '' ) + '</span></label>';
		}
		var kind = window.YPPrintFile ? window.YPPrintFile.kindOf( f.mime, f.name ) : '';
		var tag = { pdf: 'PDF', svg: 'SVG', raster: /\.jpe?g$/i.test( f.name ) ? 'JPG' : 'PNG' }[ kind ] || 'FILE';
		var status = f.error ? '<span class="is-error">' + escapeHtml( f.error ) + '</span>' : ( f.id ? '' : '<span class="yp-row-file__busy">Uploading…</span>' );
		var verdict = rowFileVerdict( row, target );
		var line = function ( cls, sign ) {
			return function ( text ) { return '<li class="' + cls + '"><span aria-hidden="true">' + sign + '</span><span>' + text + '</span></li>'; };
		};
		var checks = verdict.bad.map( line( 'is-bad', '✕' ) ).concat( verdict.warn.map( line( 'is-warn', '!' ) ), verdict.ok.map( line( 'is-ok', '✓' ) ) ).join( '' );
		var preview = '';
		if ( f.rendered && f.check && target ) {
			preview = '<div class="yp-row-file__preview"><div class="yp-row-file__stage"><canvas data-row-file-canvas></canvas></div>' +
				'<div class="yp-row-file__legend"><span class="is-cut">Cut line</span><span class="is-safe">Safe line</span><span class="is-bleed">Bleed</span></div></div>';
		} else if ( f.rendered && ! target ) {
			preview = '<p class="yp-row-file__note">Enter the label size above to see how your file fits.</p>';
		} else if ( f.drawError ) {
			preview = '<p class="yp-row-file__note">We couldn’t preview this file here. It’s attached, and our designer will check it before printing.</p>';
		} else if ( ! f.check ) {
			preview = '<p class="yp-row-file__note">Checking your file…</p>';
		}
		var choice = '';
		if ( verdict.bad.length && f.id ) {
			choice = f.anyway
				? '<p class="yp-row-file__anyway">You chose to print it as-is. <button type="button" class="button-link" data-row-file-undo>Undo</button></p>'
				: '<div class="yp-row-file__actions"><label class="yp-row-file__btn" for="' + id + '">Upload a better file</label><button type="button" class="yp-row-file__plain" data-row-file-anyway>Print it anyway</button></div>';
		}
		return head + picker +
			'<div class="yp-row-file__body">' + preview +
				'<div class="yp-row-file__info">' +
					'<div class="yp-row-file__name"><span class="yp-row-file__tag">' + tag + '</span><b>' + escapeHtml( f.name ) + '</b> ' + status +
					' <label class="button-link" for="' + id + '">Replace</label></div>' +
					( checks ? '<ul class="yp-row-file__checks">' + checks + '</ul>' : '' ) + choice +
					( verdict.warn.length || verdict.bad.length ? '<p class="yp-row-file__note">Not sure? Our designer checks every flagged file and messages you before anything prints.</p>' : '' ) +
				'</div>' +
			'</div>';
	}

	function renderRowFile( row, rowEl ) {
		rowEl = rowEl || batchContainerEl.querySelector( '[data-row-id="' + row.id + '"]' );
		var holder = rowEl && rowEl.querySelector( '[data-row-file]' );
		if ( ! holder ) {
			return;
		}
		// A reorder shows the past row's file when it had one (a designer-
		// made label has none to show).
		if ( ! rowFileMode() || ! window.YPPrintFile || ( 'reorder' === state.mode && ! row.file ) ) {
			holder.hidden = true;
			holder.innerHTML = '';
			return;
		}
		var target = rowTarget( row );
		if ( row.file && row.file.rendered && target ) {
			row.file.check = window.YPPrintFile.analyze( row.file.rendered, target.widthMm, target.heightMm );
		} else if ( row.file && row.file.rendered && ! row.file.check ) {
			row.file.check = window.YPPrintFile.analyze( row.file.rendered, 0, 0 );
		}
		holder.hidden = false;
		holder.innerHTML = rowFileHtml( row, target );
		var canvasEl = holder.querySelector( '[data-row-file-canvas]' );
		if ( canvasEl ) {
			try {
				drawRowPreview( row, target, canvasEl );
			} catch ( e ) {}
		}
		holder.querySelector( '[data-row-file-input]' ).addEventListener( 'change', function ( event ) {
			var file = event.target.files && event.target.files[ 0 ];
			event.target.value = '';
			if ( file ) {
				pickRowFile( row, file );
			}
		} );
		var anyway = holder.querySelector( '[data-row-file-anyway]' );
		if ( anyway ) {
			anyway.addEventListener( 'click', function () {
				row.file.anyway = true;
				renderRowFile( row );
			} );
		}
		var undo = holder.querySelector( '[data-row-file-undo]' );
		if ( undo ) {
			undo.addEventListener( 'click', function () {
				row.file.anyway = false;
				renderRowFile( row );
			} );
		}
	}

	var rowFileTimers = {};
	function renderRowFileSoon( row, rowEl ) {
		window.clearTimeout( rowFileTimers[ row.id ] );
		rowFileTimers[ row.id ] = window.setTimeout( function () { renderRowFile( row, rowEl ); }, 400 );
	}

	function drawRowFile( row, entry, source, mime ) {
		window.YPPrintFile.render( source, mime ).then( function ( rendered ) {
			if ( row.file !== entry ) {
				return;
			}
			entry.rendered = rendered;
			renderRowFile( row );
		} ).catch( function () {
			if ( row.file === entry ) {
				entry.drawError = true;
				renderRowFile( row );
			}
		} );
	}

	/** Uploads one row's file right away (same endpoint as the order's other files) and checks it. */
	function pickRowFile( row, file ) {
		var entry = { name: file.name, mime: file.type, id: null, error: null, rendered: null, check: null, anyway: false };
		row.file = entry;
		renderRowFile( row );
		drawRowFile( row, entry, file, file.type );

		var formData = new FormData();
		formData.append( 'files[]', file );
		fetch( yeffoprintCustomOrder.restUrl + 'custom-orders/uploads', {
			method: 'POST',
			headers: { 'X-WP-Nonce': yeffoprintCustomOrder.nonce },
			body: formData
		} )
			.then( function ( response ) { return response.json(); } )
			.then( function ( data ) {
				var result = ( data.files || [] )[ 0 ];
				if ( result && result.success ) {
					entry.id = result.id;
				} else {
					entry.error = ( result && result.message ) || ( data && data.message ) || 'Upload failed.';
				}
			} )
			.catch( function () {
				entry.error = 'Upload failed.';
			} )
			.then( function () {
				if ( row.file === entry ) {
					renderRowFile( row );
				}
			} );
	}

	/** A reordered row's past file: already uploaded, drawn again from its link. */
	function rowFileFromPast( row, past ) {
		if ( ! past || ! past.id || ! past.url ) {
			return;
		}
		var entry = { name: past.name || 'Your file', mime: past.mime || '', id: past.id, error: null, rendered: null, check: null, anyway: !! ( row.file_check_anyway ) };
		row.file = entry;
		if ( window.YPPrintFile ) {
			drawRowFile( row, entry, past.url, past.mime );
		}
	}

	/** What the server keeps about a row's file. */
	function rowFilePayload( row ) {
		if ( ! rowFileMode() || ! row.file || ! row.file.id ) {
			return {};
		}
		var check = row.file.check && window.YPPrintFile ? window.YPPrintFile.summary( row.file.check ) : {};
		check.anyway = !! row.file.anyway;
		return { file_id: row.file.id, file_check: check };
	}

	/** A row on a Size with no print dimensions ("Custom") needs the customer's own width/height. */
	function rowNeedsCustomSize( row ) {
		var size = sizesData.filter( function ( s ) { return s.id === row.size_id; } )[ 0 ];
		return !! size && ! window.YPLabelPickers.hasDimensions( size );
	}

	function rowCustomSizeValid( row ) {
		var w = parseFloat( row.custom_width_in );
		var h = parseFloat( row.custom_height_in );
		return w >= 0.25 && w <= 24 && h >= 0.25 && h <= 24;
	}

	/**
	 * Direct request: the same to-scale size drawings and material
	 * swatches as the product page, in place of this form's two
	 * dropdowns (label-pickers.js). Every size in the strip shares one
	 * scale, computed once per render.
	 */
	var pickers = window.YPLabelPickers;
	var stripScale = 0;

	function sizeCaption( row ) {
		var size = sizesData.filter( function ( s ) { return s.id === row.size_id; } )[ 0 ];
		if ( ! size ) {
			return '';
		}
		if ( ! pickers.hasDimensions( size ) ) {
			return escapeHtml( size.fit_note || '' );
		}
		if ( pickers.isCircle( size ) ) {
			return pickers.mmLabel( size ) + ' · ' + pickers.inches( size.print_width_mm ) + ' across' +
				( size.fit_note ? ' · ' + escapeHtml( size.fit_note ) : '' );
		}
		return Math.round( size.print_width_mm * 10 ) / 10 + ' × ' + Math.round( size.print_height_mm * 10 ) / 10 + ' mm · ' +
			pickers.inches( size.print_width_mm ) + ' × ' + pickers.inches( size.print_height_mm ) +
			( size.fit_note ? ' · ' + escapeHtml( size.fit_note ) : '' );
	}

	function rowMarkup( row, index ) {
		return (
			'<div class="yp-batch-row" data-row-id="' + row.id + '">' +
				'<div class="yp-batch-row__header">' +
					'<span class="yp-batch-row__title"><span class="yp-batch-row__index">' + ( index + 1 ) + '</span> Label ' + ( index + 1 ) + '</span>' +
					'<span class="yp-batch-row__actions">' +
						'<button type="button" class="button-link" data-duplicate-row="' + row.id + '">Duplicate</button>' +
						( batchRows.length > 1 ? '<button type="button" class="button-link" data-remove-row="' + row.id + '">Remove</button>' : '' ) +
					'</span>' +
				'</div>' +
				'<div class="yp-field">' +
					'<div class="yp-field__label-row"><span class="yp-field__label" id="yp-co-row-' + row.id + '-size-label">Size</span><span class="yp-size-strip__caption" data-row-size-caption>' + sizeCaption( row ) + '</span></div>' +
					'<div class="yp-size-strip" role="radiogroup" aria-labelledby="yp-co-row-' + row.id + '-size-label">' +
						sizesData.map( function ( size ) {
							return pickers.sizeTileHtml( size, { scale: stripScale, selected: size.id === row.size_id, attrs: ' data-row-size="' + size.id + '"' } );
						} ).join( '' ) +
					'</div>' +
					// Same width/height entry as the product page's Custom size (configurator.js).
					'<div class="yp-custom-size" data-row-custom-size' + ( rowNeedsCustomSize( row ) ? '' : ' hidden' ) + '>' +
						'<p class="yp-custom-size__title">Enter your label size</p>' +
						'<div class="yp-custom-size__row">' +
							'<label class="yp-custom-size__field"><span>Width</span><span class="yp-custom-size__input"><input type="number" inputmode="decimal" min="0.25" max="24" step="0.05" placeholder="2.00" data-row-custom-width /><em>in</em></span></label>' +
							'<span class="yp-custom-size__x" aria-hidden="true">×</span>' +
							'<label class="yp-custom-size__field"><span>Height</span><span class="yp-custom-size__input"><input type="number" inputmode="decimal" min="0.25" max="24" step="0.05" placeholder="1.00" data-row-custom-height /><em>in</em></span></label>' +
						'</div>' +
						'<p class="yp-custom-size__hint">Measure the area you want the label to cover. We’ll confirm the fit before printing.</p>' +
					'</div>' +
				'</div>' +
				'<div class="yp-field">' +
					'<div class="yp-field__label-row"><span class="yp-field__label" id="yp-co-row-' + row.id + '-material-label">Material</span></div>' +
					'<div class="yp-material-dots" role="radiogroup" aria-labelledby="yp-co-row-' + row.id + '-material-label">' +
						materialsData.map( function ( material ) {
							return pickers.materialDotHtml( material, { selected: material.id === row.material_id, attrs: ' data-row-material="' + material.id + '"' } );
						} ).join( '' ) +
					'</div>' +
					'<div class="yp-holo" data-row-holo hidden></div>' +
				'</div>' +
				'<div class="yp-field">' +
					'<span class="yp-field__label">Quantity</span>' +
					'<div class="yp-quantity-control" data-row-quantity></div>' +
				'</div>' +
				'<div class="yp-field yp-row-file" data-row-file hidden></div>' +
				( labelFields.length ? rowFieldsHtml( row ) :
				'<div class="yp-custom-order__pair">' +
				'<div class="yp-field">' +
					'<label for="yp-co-row-' + row.id + '-compound">Product details <span class="description">(e.g. compound &amp; strength) (optional)</span></label>' +
					'<input type="text" id="yp-co-row-' + row.id + '-compound" data-row-field="compound_strength" maxlength="120" class="widefat" />' +
				'</div>' +
				'<div class="yp-field">' +
					'<label for="yp-co-row-' + row.id + '-qr">QR code <span class="description">(a web address to link to) (optional)</span></label>' +
					'<input type="url" id="yp-co-row-' + row.id + '-qr" data-row-field="qr_url" placeholder="https://" maxlength="' + QR_MAX_CHARS + '" class="widefat" />' +
				'</div>' +
				'</div>' ) +
			'</div>'
		);
	}

	/* ---------- Label Fields (same as the product page's, configurator.js) ---------- */

	var CORNER_STYLE_OPTIONS = { squared: 'Squared', rounded: 'Rounded' };
	var CORNER_STYLE_HINTS = { squared: 'Sharp 90° corners', rounded: 'Soft, peel-friendly' };

	function rowFieldHtml( row, field ) {
		var id = 'yp-co-row-' + row.id + '-f-' + field.id;
		var attrs = ' id="' + id + '" data-row-value="' + escapeHtml( field.id ) + '" maxlength="' + field.max_chars + '" class="widefat"';
		var labelText = escapeHtml( field.label ) + ( field.required ? ' *' : '' );
		var isWide = true;
		var control;

		if ( 'yes_no' === field.type ) {
			var yn = row.values[ field.id ] || field.default || 'no';
			return (
				'<div class="yp-field">' +
					'<div class="yp-field__label-row"><span class="yp-field__label" id="' + id + '-label">' + labelText + '</span></div>' +
					'<div class="yp-corner-cards yp-corner-style-options yp-yesno-options" role="radiogroup" aria-labelledby="' + id + '-label">' +
						[ 'yes', 'no' ].map( function ( key ) {
							var chosen = key === yn;
							return '<button type="button" role="radio" aria-checked="' + ( chosen ? 'true' : 'false' ) + '" class="yp-corner-card yp-yesno-card' + ( chosen ? ' is-selected' : '' ) + '" data-row-corner="' + escapeHtml( field.id ) + '" data-corner-value="' + key + '"><span><strong>' + ( 'yes' === key ? 'Yes' : 'No' ) + '</strong></span></button>';
						} ).join( '' ) +
					'</div>' +
				'</div>'
			);
		}

		if ( 'corner_style' === field.type ) {
			var value = row.values[ field.id ] || '';
			return (
				'<div class="yp-field yp-field--wide">' +
					'<div class="yp-field__label-row"><span class="yp-field__label" id="' + id + '-label">' + labelText + '</span></div>' +
					'<div class="yp-corner-cards yp-corner-style-options" role="radiogroup" aria-labelledby="' + id + '-label">' +
						Object.keys( CORNER_STYLE_OPTIONS ).map( function ( key ) {
							var on = key === value;
							return '<button type="button" role="radio" aria-checked="' + ( on ? 'true' : 'false' ) + '" class="yp-corner-card' + ( on ? ' is-selected' : '' ) + '" data-row-corner="' + escapeHtml( field.id ) + '" data-corner-value="' + key + '">' +
								'<svg width="40" height="28" viewBox="0 0 40 28" aria-hidden="true" focusable="false"><rect x="1" y="1" width="38" height="26" rx="' + ( 'rounded' === key ? 6 : 0 ) + '"/></svg>' +
								'<span><strong>' + CORNER_STYLE_OPTIONS[ key ] + '</strong><small>' + CORNER_STYLE_HINTS[ key ] + '</small></span>' +
							'</button>';
						} ).join( '' ) +
					'</div>' +
				'</div>'
			);
		}

		if ( 'qr_code' === field.type ) {
			control = '<input type="url" placeholder="https://"' + attrs + ' />';
		} else if ( 'textarea' === field.type ) {
			control = '<textarea rows="2"' + attrs + '></textarea>';
		} else {
			control = '<input type="text"' + attrs + ( field.example ? ' placeholder="e.g. ' + escapeHtml( field.example ).replace( /"/g, '&quot;' ) + '"' : '' ) + ' />';
			// Short single-line text sits two to a row, like the product page.
			isWide = field.max_chars > 60;
		}

		return (
			'<div class="yp-field' + ( isWide ? ' yp-field--wide' : '' ) + '">' +
				'<div class="yp-field__label-row"><label for="' + id + '">' + labelText + '</label></div>' +
				( field.admin_description ? '<p class="description">' + escapeHtml( field.admin_description ) + '</p>' : '' ) +
				control +
			'</div>'
		);
	}

	/** Required fields under "On the label", the rest under "Optional details" — the product page's layout. */
	function rowFieldsHtml( row ) {
		// Only plain fields the form can take; a Template's own color picks aren't part of a custom design.
		var fields = labelFields.filter( function ( field ) {
			return [ 'text', 'textarea', 'qr_code', 'corner_style', 'yes_no' ].indexOf( field.type ) !== -1;
		} );
		var required = fields.filter( function ( field ) { return field.required; } );
		var optional = fields.filter( function ( field ) { return ! field.required; } );
		var showTitles = required.length > 0 && optional.length > 0;

		function groupHtml( title, group ) {
			if ( ! group.length ) {
				return '';
			}
			return ( showTitles ? '<p class="yp-field-group__title">' + title + '</p>' : '' ) +
				'<div class="yp-field-grid">' + group.map( function ( field ) { return rowFieldHtml( row, field ); } ).join( '' ) + '</div>';
		}

		return '<div class="yp-batch-row__fields">' + groupHtml( 'On the label', required ) + groupHtml( 'Optional details', optional ) + '</div>';
	}

	function bindRowFields( row, rowEl ) {
		rowEl.querySelectorAll( '[data-row-value]' ).forEach( function ( input ) {
			var fieldId = input.getAttribute( 'data-row-value' );
			// Property, not an HTML attribute — see the compound input's note below.
			input.value = row.values[ fieldId ] || '';
			input.addEventListener( 'input', function () {
				row.values[ fieldId ] = input.value;
				input.classList.remove( 'is-invalid' );
				renderSummary();
			} );
		} );

		rowEl.querySelectorAll( '[data-row-corner]' ).forEach( function ( button ) {
			button.addEventListener( 'click', function () {
				var fieldId = button.getAttribute( 'data-row-corner' );
				row.values[ fieldId ] = button.getAttribute( 'data-corner-value' );
				rowEl.querySelectorAll( '[data-row-corner="' + fieldId + '"]' ).forEach( function ( other ) {
					var on = other === button;
					other.classList.toggle( 'is-selected', on );
					other.setAttribute( 'aria-checked', on ? 'true' : 'false' );
				} );
				renderRowFile( row, rowEl );
			} );
		} );

		var compound = compoundField();
		var compoundInput = compound ? rowEl.querySelector( '[data-row-value="' + compound.id + '"]' ) : null;
		if ( compoundInput && window.YPLabelProofing ) {
			window.YPLabelProofing.attachSpellCheck( compoundInput, { anchor: compoundInput.closest( '.yp-field' ) } );
		}

		var strength = strengthField();
		var strengthInput = strength ? rowEl.querySelector( '[data-row-value="' + strength.id + '"]' ) : null;
		if ( strengthInput && window.YPLabelProofing && window.YPLabelProofing.attachUnitCheck ) {
			window.YPLabelProofing.attachUnitCheck( strengthInput, { anchor: strengthInput.closest( '.yp-field' ) } );
		}
	}

	/** The shared field set's "Strength (mg or iu)", found by its label. */
	function strengthField() {
		return labelFields.filter( function ( field ) {
			return 'text' === field.type && /strength/i.test( field.label );
		} )[ 0 ] || null;
	}

	/**
	 * Direct request: a new design's strength needs a unit (10 mg, not
	 * 10). The first row missing one, as { index, row, field }, or null.
	 */
	function firstStrengthWithoutUnit() {
		var field = strengthField();
		if ( 'new_design' !== state.mode || ! field || ! window.YPLabelProofing || ! window.YPLabelProofing.strengthNeedsUnit ) {
			return null;
		}
		for ( var i = 0; i < batchRows.length; i++ ) {
			if ( window.YPLabelProofing.strengthNeedsUnit( batchRows[ i ].values[ field.id ] ) ) {
				return { index: i, row: batchRows[ i ], field: field };
			}
		}
		return null;
	}

	/** The first required Label Field left blank, as { row, field }, for a new design. */
	function firstMissingField() {
		if ( 'new_design' !== state.mode ) {
			return null;
		}
		for ( var i = 0; i < batchRows.length; i++ ) {
			for ( var j = 0; j < labelFields.length; j++ ) {
				var field = labelFields[ j ];
				if ( field.required && [ 'text', 'textarea', 'qr_code', 'corner_style' ].indexOf( field.type ) !== -1 && ! String( batchRows[ i ].values[ field.id ] || '' ).trim() ) {
					return { index: i, row: batchRows[ i ], field: field };
				}
			}
		}
		return null;
	}

	function renderRowQuantity( row, container ) {
		container.innerHTML = pickers.quantityHtml( quantityPresets, row.quantity, 'yp-co-row-' + row.id + '-qty-input' );
		pickers.bindQuantity( container, quantityPresets, function ( quantity ) {
			row.quantity = quantity;
			updatePricePreview();
		} );
	}

	function syncRowChoice( rowEl, selector, attr, selectedId ) {
		rowEl.querySelectorAll( selector ).forEach( function ( button ) {
			var on = parseInt( button.getAttribute( attr ), 10 ) === selectedId;
			button.classList.toggle( 'is-selected', on );
			button.setAttribute( 'aria-checked', on ? 'true' : 'false' );
		} );
	}

	function renderBatch() {
		stripScale = pickers.groupScale( sizesData, 62, 48 );
		batchContainerEl.innerHTML = batchRows.map( rowMarkup ).join( '' );

		batchContainerEl.querySelectorAll( '.yp-batch-row' ).forEach( function ( rowEl ) {
			var rowId = parseInt( rowEl.getAttribute( 'data-row-id' ), 10 );
			var row = batchRows[ findRowIndex( rowId ) ];
			if ( ! row ) {
				return;
			}

			rowEl.querySelectorAll( '[data-row-size]' ).forEach( function ( button ) {
				button.addEventListener( 'click', function () {
					row.size_id = parseInt( button.getAttribute( 'data-row-size' ), 10 );
					syncRowChoice( rowEl, '[data-row-size]', 'data-row-size', row.size_id );
					rowEl.querySelector( '[data-row-size-caption]' ).innerHTML = sizeCaption( row );
					rowEl.querySelector( '[data-row-custom-size]' ).hidden = ! rowNeedsCustomSize( row );
					syncRowFieldsToSize( row, rowEl );
					updatePricePreview();
					renderRowFile( row, rowEl );
				} );
			} );

			var customSizeEl = rowEl.querySelector( '[data-row-custom-size]' );
			var customWidthInput = customSizeEl.querySelector( '[data-row-custom-width]' );
			var customHeightInput = customSizeEl.querySelector( '[data-row-custom-height]' );
			customWidthInput.value = row.custom_width_in;
			customHeightInput.value = row.custom_height_in;
			customWidthInput.addEventListener( 'input', function () {
				row.custom_width_in = customWidthInput.value;
				renderSummary();
				renderRowFileSoon( row, rowEl );
				customSizeEl.classList.remove( 'is-invalid' );
			} );
			customHeightInput.addEventListener( 'input', function () {
				row.custom_height_in = customHeightInput.value;
				renderSummary();
				renderRowFileSoon( row, rowEl );
				customSizeEl.classList.remove( 'is-invalid' );
			} );

			rowEl.querySelectorAll( '[data-row-material]' ).forEach( function ( button ) {
				button.addEventListener( 'click', function () {
					row.material_id = parseInt( button.getAttribute( 'data-row-material' ), 10 );
					syncRowChoice( rowEl, '[data-row-material]', 'data-row-material', row.material_id );
					renderRowHolo( row, rowEl );
					updatePricePreview();
					renderRowFile( row, rowEl );
				} );
			} );
			renderRowHolo( row, rowEl );
			renderRowFile( row, rowEl );

			// Property assignment, not an HTML `value="…"` attribute — this
			// is customer-authored free text (round-tripped from a reorder
			// prefill, in particular), and setting it as a DOM property is
			// what keeps a stray `"` in it from breaking out of the
			// attribute the way string-concatenating it into rowMarkup's
			// HTML would.
			if ( labelFields.length ) {
				bindRowFields( row, rowEl );
				syncRowFieldsToSize( row, rowEl );
			} else {
				var compoundInput = rowEl.querySelector( '[data-row-field="compound_strength"]' );
				compoundInput.value = row.compound_strength;
				compoundInput.addEventListener( 'input', function () {
					row.compound_strength = compoundInput.value;
					renderSummary();
				} );
				if ( window.YPLabelProofing ) {
					window.YPLabelProofing.attachSpellCheck( compoundInput, { anchor: compoundInput.closest( '.yp-field' ) } );
				}

				var qrInput = rowEl.querySelector( '[data-row-field="qr_url"]' );
				qrInput.value = row.qr_url || '';
				qrInput.addEventListener( 'input', function () {
					row.qr_url = qrInput.value;
				} );
			}

			renderRowQuantity( row, rowEl.querySelector( '[data-row-quantity]' ) );
		} );

		batchContainerEl.querySelectorAll( '[data-duplicate-row]' ).forEach( function ( button ) {
			button.addEventListener( 'click', function () {
				duplicateRow( parseInt( button.getAttribute( 'data-duplicate-row' ), 10 ) );
			} );
		} );

		batchContainerEl.querySelectorAll( '[data-remove-row]' ).forEach( function ( button ) {
			button.addEventListener( 'click', function () {
				removeRow( parseInt( button.getAttribute( 'data-remove-row' ), 10 ) );
			} );
		} );
	}

	function duplicateRow( rowId ) {
		var index = findRowIndex( rowId );
		if ( index === -1 ) {
			return;
		}
		var source = batchRows[ index ];
		batchRows.splice( index + 1, 0, createRow( {
			size_id: source.size_id,
			material_id: source.material_id,
			quantity: source.quantity,
			compound_strength: source.compound_strength,
			qr_url: source.qr_url,
			values: Object.assign( {}, source.values ),
			custom_width_in: source.custom_width_in,
			custom_height_in: source.custom_height_in,
			holo_border: source.holo_border
		} ) );
		renderBatch();
		updatePricePreview();
	}

	function removeRow( rowId ) {
		if ( batchRows.length <= 1 ) {
			return;
		}
		var index = findRowIndex( rowId );
		if ( index === -1 ) {
			return;
		}
		batchRows.splice( index, 1 );
		renderBatch();
		updatePricePreview();
	}

	addRowButton.addEventListener( 'click', function () {
		batchRows.push( createRow() );
		renderBatch();
		updatePricePreview();
	} );

	/**
	 * ---------- Bulk import from CSV ----------
	 * Direct request: "we would need to offer a template the customer
	 * can use to fill out and upload" — a reseller placing a large batch
	 * order (many different compound/strength/size/material
	 * combinations) adding each one through "+ Add another label"
	 * doesn't scale. Size/Material are matched by name, not id — a
	 * customer has no way to know an internal post id — case-
	 * insensitively against the same sizesData/materialsData already
	 * loaded for the row dropdowns; any row that doesn't resolve
	 * cleanly is reported and skipped rather than guessed at, the same
	 * "never silently guess" principle the server's own
	 * validate_batch_rows() already follows for this endpoint.
	 */

	var importCsvButton = root.querySelector( '[data-yp-co-import-csv]' );
	var downloadTemplateButton = root.querySelector( '[data-yp-co-download-template]' );
	var csvInput = root.querySelector( '[data-yp-co-csv-input]' );
	var importErrorEl = null;

	function showImportErrors( lines ) {
		if ( ! importErrorEl ) {
			importErrorEl = document.createElement( 'p' );
			importErrorEl.className = 'yp-configurator__cart-status is-error';
			root.querySelector( '.yp-batch-actions' ).insertAdjacentElement( 'afterend', importErrorEl );
		}
		importErrorEl.innerHTML = lines.map( escapeHtml ).join( '<br>' );
	}

	function clearImportErrors() {
		if ( importErrorEl ) {
			importErrorEl.remove();
			importErrorEl = null;
		}
	}

	function csvCell( value ) {
		var str = String( value == null ? '' : value );
		return /[",\r\n]/.test( str ) ? '"' + str.replace( /"/g, '""' ) + '"' : str;
	}

	/** One quoted-field-aware CSV parse, good enough for the small, simple sheet this template produces — not a general RFC 4180 parser (no multi-line quoted fields), matching this codebase's "no build step, no external library for a small job" convention elsewhere. */
	function parseCsv( text ) {
		var rows = [];

		text.split( /\r\n|\r|\n/ ).forEach( function ( line ) {
			if ( '' === line.trim() ) {
				return;
			}

			var cells = [];
			var current = '';
			var inQuotes = false;

			for ( var i = 0; i < line.length; i++ ) {
				var char = line.charAt( i );

				if ( inQuotes ) {
					if ( '"' === char && '"' === line.charAt( i + 1 ) ) {
						current += '"';
						i++;
					} else if ( '"' === char ) {
						inQuotes = false;
					} else {
						current += char;
					}
				} else if ( '"' === char ) {
					inQuotes = true;
				} else if ( ',' === char ) {
					cells.push( current );
					current = '';
				} else {
					current += char;
				}
			}
			cells.push( current );

			rows.push( cells.map( function ( cell ) { return cell.trim(); } ) );
		} );

		return rows;
	}

	function findRecordByName( records, name ) {
		var lower = name.trim().toLowerCase();
		for ( var i = 0; i < records.length; i++ ) {
			if ( records[ i ].name.trim().toLowerCase() === lower ) {
				return records[ i ];
			}
		}
		return null;
	}

	function importCsvRows( rows ) {
		// The template's own header row is the first line a customer sees
		// when they open the file — skip it if present so it's never
		// treated as a real row. Detected by name rather than always
		// dropping row 1, so a customer who deletes the header (or pastes
		// rows from elsewhere without one) doesn't silently lose their
		// first real row.
		if ( rows.length && rows[ 0 ][ 0 ] && 'size' === rows[ 0 ][ 0 ].trim().toLowerCase() ) {
			rows = rows.slice( 1 );
		}

		var imported = [];
		var errors = [];

		rows.forEach( function ( cells, index ) {
			var rowNumber = index + 1;
			var sizeName = cells[ 0 ] || '';
			var materialName = cells[ 1 ] || '';
			var quantityRaw = cells[ 2 ] || '';
			var compoundStrength = cells[ 3 ] || '';

			if ( ! sizeName && ! materialName && ! quantityRaw ) {
				return; // A fully blank row (trailing spreadsheet rows) — nothing to report, nothing to import.
			}

			var size = findRecordByName( sizesData, sizeName );
			if ( ! size ) {
				errors.push( 'Row ' + rowNumber + ': “' + sizeName + '” isn’t a size we offer.' );
				return;
			}

			var material = findRecordByName( materialsData, materialName );
			if ( ! material ) {
				errors.push( 'Row ' + rowNumber + ': “' + materialName + '” isn’t a material we offer.' );
				return;
			}
			if ( false === material.in_stock ) {
				errors.push( 'Row ' + rowNumber + ': “' + materialName + '” is currently out of stock.' );
				return;
			}

			var quantity = parseInt( quantityRaw, 10 );
			if ( ! quantity || quantity < 1 ) {
				errors.push( 'Row ' + rowNumber + ': quantity must be a whole number of 1 or more.' );
				return;
			}

			imported.push( createRow( {
				size_id: size.id,
				material_id: material.id,
				quantity: quantity,
				compound_strength: compoundStrength,
				values: valuesFromLegacyText( compoundStrength, '' )
			} ) );
		} );

		if ( imported.length ) {
			batchRows = batchRows.concat( imported );
			renderBatch();
			updatePricePreview();
		}

		if ( errors.length ) {
			showImportErrors(
				( imported.length
					? [ 'Imported ' + imported.length + ' label' + ( 1 === imported.length ? '' : 's' ) + '. The rows below need fixing — add them manually if you’d rather not re-upload:' ]
					: [] ).concat( errors )
			);
		} else if ( imported.length ) {
			clearImportErrors();
		}
	}

	importCsvButton.addEventListener( 'click', function () {
		csvInput.click();
	} );

	csvInput.addEventListener( 'change', function () {
		var file = csvInput.files[ 0 ];
		csvInput.value = ''; // Lets re-selecting the same file (after fixing it) fire change again.
		if ( ! file ) {
			return;
		}

		clearImportErrors();

		var reader = new FileReader();
		reader.onload = function () {
			importCsvRows( parseCsv( String( reader.result ) ) );
		};
		reader.onerror = function () {
			showImportErrors( [ 'Couldn’t read that file — try again or add labels manually.' ] );
		};
		reader.readAsText( file );
	} );

	/**
	 * A ready-to-fill CSV built from this store's own live sizes/
	 * materials/quantity presets — a client-side Blob download, no
	 * server round trip needed for a small file already fully in memory
	 * on the page.
	 */
	downloadTemplateButton.addEventListener( 'click', function () {
		var availableMaterials = materialsData.filter( function ( m ) { return false !== m.in_stock; } );
		var exampleMaterial = ( availableMaterials.length ? availableMaterials[ 0 ] : materialsData[ 0 ] ) || { name: 'White Glossy' };
		var exampleSize = sizesData.length ? sizesData[ 0 ] : { name: '3mL' };
		var exampleQuantity = quantityPresets[ 0 ] || 50;

		var csv = 'Size,Material,Quantity,Product Details\r\n' +
			csvCell( exampleSize.name ) + ',' + csvCell( exampleMaterial.name ) + ',' + exampleQuantity + ',' + csvCell( 'Lavender & Chamomile' ) + '\r\n';

		var blob = new Blob( [ csv ], { type: 'text/csv;charset=utf-8;' } );
		var url = URL.createObjectURL( blob );
		var link = document.createElement( 'a' );
		link.href = url;
		link.download = 'yeffoprint-label-batch-template.csv';
		document.body.appendChild( link );
		link.click();
		document.body.removeChild( link );
		URL.revokeObjectURL( url );
	} );

	/* ---------- Pricing preview ---------- */

	/**
	 * A provisional preview only — same as the Template configurator, the
	 * server recalculates the authoritative price at add-to-cart time
	 * (class-cart-pricing.php's apply_price()), so nothing here needs to be
	 * trusted, just kept close enough to avoid surprises before checkout.
	 * Uses the batch-aware /custom-orders/pricing-preview endpoint rather
	 * than /pricing/calculate, since a not-yet-submitted batch's rows need
	 * to share one bulk-discount tier with each other, not just with
	 * whatever's already in the cart.
	 */
	var pricingEl = totalEl ? totalEl.closest( '.yp-custom-order__pricing' ) : null;
	var pricingTimer = null;

	/**
	 * Re-prices the batch after any change. Debounced so typing a
	 * quantity sends one request, and the totals dim while it's out so a
	 * slow response never looks like the old price is the new one. A
	 * failed request is retried once, then shows dashes rather than a
	 * stale total.
	 */
	/** One line per label in the "Your order" box (two-column layout's right side). */
	function renderSummary() {
		if ( ! summaryListEl ) {
			return;
		}
		summaryListEl.innerHTML = batchRows.map( function ( row, index ) {
			var size = sizesData.filter( function ( s ) { return s.id === row.size_id; } )[ 0 ];
			var material = materialsData.filter( function ( m ) { return m.id === row.material_id; } )[ 0 ];
			var sizeText = size ? size.name : '';
			if ( rowNeedsCustomSize( row ) && rowCustomSizeValid( row ) ) {
				sizeText += ': ' + parseFloat( row.custom_width_in ) + '" × ' + parseFloat( row.custom_height_in ) + '"';
			}
			var details = rowDetails( row );
			return '<li>' +
				'<span>Label ' + ( index + 1 ) + ( details ? ' · ' + escapeHtml( details ) : '' ) +
					'<small>' + escapeHtml( [ sizeText, material ? material.name : '', rowIsHolographic( row ) ? ( 'no' === row.holo_border ? 'No border' : 'Holo border' ) : '' ].filter( Boolean ).join( ' · ' ) ) + '</small></span>' +
				'<span class="yp-custom-order__summary-qty">× ' + escapeHtml( row.quantity ) + '</span>' +
			'</li>';
		} ).join( '' );
	}

	/**
	 * "Add 150 more labels and every label drops to $0.20." Direct
	 * request (2026-12-09). The server works out the next tier from these
	 * rows plus the cart (class-tier-nudge.php); this only words it, right
	 * under the totals. Hidden on the top tier.
	 */
	var tierNudgeEl = null;

	function renderTierNudge( offer ) {
		if ( ! pricingEl ) {
			return;
		}
		if ( ! offer || ! offer.labels_needed ) {
			if ( tierNudgeEl ) {
				tierNudgeEl.hidden = true;
			}
			return;
		}
		if ( ! tierNudgeEl ) {
			tierNudgeEl = document.createElement( 'div' );
			tierNudgeEl.className = 'yp-tier-nudge';
			tierNudgeEl.setAttribute( 'role', 'note' );
			pricingEl.insertAdjacentElement( 'afterend', tierNudgeEl );
		}
		var needed = parseInt( offer.labels_needed, 10 );
		var add = 'Add ' + needed.toLocaleString() + ' more label' + ( 1 === needed ? '' : 's' );
		var headline = null !== offer.unit_price
			? add + ' and every label drops to ' + formatCurrency( offer.unit_price ) + '.'
			: add + ' and every label drops another ' + formatCurrency( offer.drop_per_label ) + '.';
		var detail = 'That takes ' + formatCurrency( offer.savings ) + ' off the labels you have now. Add a row, or more of any label, to get there.';
		tierNudgeEl.innerHTML =
			'<span class="yp-tier-nudge__eyebrow">Bulk discount</span>' +
			'<strong>' + escapeHtml( headline ) + '</strong>' +
			'<span>' + escapeHtml( detail ) + '</span>';
		tierNudgeEl.hidden = false;
	}

	/** Mirrors the total into the phone's bottom bar. */
	function syncBarTotal() {
		if ( barTotalEl ) {
			barTotalEl.textContent = totalEl.textContent;
		}
	}

	function updatePricePreview() {
		updateAiPanel();
		renderSummary();
		var batch = currentBatchPayload();
		if ( ! batch.length || batch.some( function ( row ) { return ! row.size_id || ! row.material_id || ! row.quantity; } ) ) {
			return;
		}

		var requestId = ++pricingRequestId;
		if ( pricingEl ) {
			pricingEl.classList.add( 'is-updating' );
		}
		window.clearTimeout( pricingTimer );
		pricingTimer = window.setTimeout( function () {
			fetchPricing( batch, requestId, 1 );
		}, 250 );
	}

	function fetchPricing( batch, requestId, retriesLeft ) {
		var headers = { 'Content-Type': 'application/json' };
		// Signed in: send the nonce, or REST treats the request as signed
		// out and WooCommerce drops the shopper's cart session (and the
		// preview leaves their cart out of the bulk tier).
		if ( yeffoprintCustomOrder.isLoggedIn && yeffoprintCustomOrder.nonce ) {
			headers[ 'X-WP-Nonce' ] = yeffoprintCustomOrder.nonce;
		}
		fetch( yeffoprintCustomOrder.restUrl + 'custom-orders/pricing-preview', {
			method: 'POST',
			headers: headers,
			body: JSON.stringify( { mode: state.mode, batch: batch } )
		} )
			.then( function ( response ) {
				return response.ok ? response.json() : Promise.reject( new Error( 'pricing-failed' ) );
			} )
			.then( function ( data ) {
				if ( requestId !== pricingRequestId ) {
					return; // A newer request has since superseded this one.
				}

				if ( 'own_design' === state.mode ) {
					feeEl.textContent = '$0.00 — no design work needed';
				} else if ( 'reorder' === state.mode ) {
					feeEl.textContent = '$0.00 — fee skipped (reorder)';
				} else {
					feeEl.textContent = formatCurrency( data.design_fee );
				}

				labelsTotalEl.textContent = formatCurrency( data.labels_subtotal );
				totalEl.textContent = formatCurrency( data.total );
				renderTierNudge( data.next_tier );
				syncBarTotal();
				if ( pricingEl ) {
					pricingEl.classList.remove( 'is-updating' );
				}
			} )
			.catch( function () {
				if ( requestId !== pricingRequestId ) {
					return;
				}
				if ( retriesLeft > 0 ) {
					window.setTimeout( function () {
						if ( requestId === pricingRequestId ) {
							fetchPricing( batch, requestId, retriesLeft - 1 );
						}
					}, 1500 );
					return;
				}
				labelsTotalEl.innerHTML = '&mdash;';
				totalEl.innerHTML = '&mdash;';
				syncBarTotal();
				if ( pricingEl ) {
					pricingEl.classList.remove( 'is-updating' );
				}
			} );
	}

	/**
	 * ---------- AI artwork panel ----------
	 *
	 * Direct request: "Now accepting AI work" on the own-design path, with
	 * prompt tips built from the size the customer picked. Shows the specs
	 * for whichever label row the customer last touched (the first row
	 * until then), and a copyable starter prompt that also pulls in the
	 * brand name, product details and style notes already on the form.
	 * Purely advisory: nothing here changes what's submitted.
	 */
	var AI_BEST_DPI = 600;
	var AI_MIN_DPI = 300;
	var aiRowId = null;

	function aiRow() {
		var index = null === aiRowId ? -1 : findRowIndex( aiRowId );
		return batchRows[ index === -1 ? 0 : index ] || null;
	}

	/** The target row's print size in mm, or null while a Custom size is still blank. */
	function aiTarget() {
		var row = aiRow();
		if ( ! row ) {
			return null;
		}
		var size = sizesData.filter( function ( s ) { return s.id === row.size_id; } )[ 0 ];
		if ( ! size ) {
			return null;
		}
		if ( pickers.hasDimensions( size ) ) {
			return { widthMm: size.print_width_mm, heightMm: size.print_height_mm, name: size.name || '', row: row, circle: pickers.isCircle( size ) };
		}
		if ( ! rowCustomSizeValid( row ) ) {
			return null;
		}
		return {
			widthMm: parseFloat( row.custom_width_in ) * 25.4,
			heightMm: parseFloat( row.custom_height_in ) * 25.4,
			name: 'Custom',
			row: row
		};
	}

	function aiPixels( mm, dpi ) {
		return Math.ceil( mm / 25.4 * dpi );
	}

	function aiRatioText( ratio ) {
		return ( Math.round( ratio * 100 ) / 100 ) + ' : 1';
	}

	function aiShapeWords( ratio ) {
		if ( ratio > 1.08 ) {
			return 'wide landscape';
		}
		if ( ratio < 0.93 ) {
			return 'tall portrait';
		}
		return 'square';
	}

	function aiField( value, placeholder ) {
		value = ( value || '' ).trim();
		return '<em>' + escapeHtml( value || placeholder ) + '</em>';
	}

	function updateAiPanel() {
		if ( ! aiPanelEl ) {
			return;
		}
		aiPanelEl.hidden = ! formLoaded || 'own_design' !== state.mode;
		// File checks compare against the same target size, and only show in own-design mode.
		renderFileList();
		if ( aiPanelEl.hidden ) {
			return;
		}

		var target = aiTarget();
		var set = function ( selector, html ) {
			aiPanelEl.querySelector( selector ).innerHTML = html;
		};

		var rowNoteEl = aiPanelEl.querySelector( '[data-yp-ai-row-note]' );
		var row = aiRow();
		rowNoteEl.hidden = batchRows.length < 2 || ! row;
		if ( ! rowNoteEl.hidden ) {
			rowNoteEl.textContent = 'Showing specs for Label ' + ( batchRows.indexOf( row ) + 1 ) + '. Click another label above to switch.';
		}

		var sizeMark, ratioMark, pxMark, shape;
		if ( target ) {
			var ratio = target.widthMm / target.heightMm;
			var w = Math.round( target.widthMm * 10 ) / 10;
			var h = Math.round( target.heightMm * 10 ) / 10;
			var bestPx = aiPixels( target.widthMm, AI_BEST_DPI ) + ' × ' + aiPixels( target.heightMm, AI_BEST_DPI ) + ' px';
			shape = target.circle ? 'round (circular)' : aiShapeWords( ratio );
			set( '[data-yp-ai-size]', escapeHtml( target.circle ? w + ' mm circle' : w + ' × ' + h + ' mm' ) );
			set( '[data-yp-ai-size-sub]', escapeHtml( pickers.inches( target.widthMm ) + ' × ' + pickers.inches( target.heightMm ) + ( target.name ? ' · ' + target.name : '' ) ) );
			set( '[data-yp-ai-ratio]', escapeHtml( aiRatioText( ratio ) ) );
			set( '[data-yp-ai-ratio-sub]', escapeHtml( shape ) );
			set( '[data-yp-ai-px]', escapeHtml( bestPx ) );
			set( '[data-yp-ai-px-sub]', escapeHtml( 'sharpest (600 DPI) · at least ' + aiPixels( target.widthMm, AI_MIN_DPI ) + ' × ' + aiPixels( target.heightMm, AI_MIN_DPI ) ) );
			sizeMark = '<mark>' + escapeHtml( w + ' × ' + h + ' mm' ) + '</mark>';
			ratioMark = '<mark>' + escapeHtml( ( Math.round( ratio * 100 ) / 100 ) + ':1' ) + '</mark>';
			pxMark = '<mark>high resolution, at least ' + escapeHtml( bestPx ) + '</mark>';
		} else {
			set( '[data-yp-ai-size]', 'Enter your size' );
			set( '[data-yp-ai-size-sub]', 'width &amp; height above' );
			set( '[data-yp-ai-ratio]', '&mdash;' );
			set( '[data-yp-ai-ratio-sub]', '' );
			set( '[data-yp-ai-px]', '&mdash;' );
			set( '[data-yp-ai-px-sub]', '' );
			shape = '';
			sizeMark = '<mark>[your label size]</mark>';
			ratioMark = '<mark>[width:height]</mark>';
			pxMark = '<mark>high resolution</mark>';
		}

		var brand = document.getElementById( 'yp-co-brand' ).value;
		var style = document.getElementById( 'yp-co-style' ).value;
		var details = row ? rowDetails( row ) : '';

		set( '[data-yp-ai-prompt]',
			'Design a flat, print-ready product label for ' + aiField( brand, '[your brand name]' ) + '. ' +
			( shape ? shape.charAt( 0 ).toUpperCase() + shape.slice( 1 ) + ' layout, exact' : 'Exact' ) + ' aspect ratio ' + ratioMark + ' (' + sizeMark + '). ' +
			'<mark>Transparent background</mark>, PNG, ' + pxMark + '. ' +
			'Flat front-facing artwork only: no vial, bottle, mockup, shadow or 3D perspective. ' +
			( target && target.circle ? 'The label is a circle ' + escapeHtml( Math.round( target.widthMm * 10 ) / 10 + ' mm' ) + ' across: fit everything inside the circle, nothing in the corners. ' : '' ) +
			'Keep all text at least 2 mm from every edge. ' +
			'Large, crisp, correctly spelled text: ' + aiField( details, '[product name and strength]' ) + '. ' +
			'Style: ' + aiField( style, '[your colors and style]' ) + '.'
		);
	}

	if ( aiPanelEl ) {
		// Whichever label row the customer last interacted with drives the specs.
		batchContainerEl.addEventListener( 'click', function ( event ) {
			var rowEl = event.target.closest( '.yp-batch-row' );
			if ( rowEl ) {
				aiRowId = parseInt( rowEl.getAttribute( 'data-row-id' ), 10 );
				updateAiPanel();
			}
		} );
		form.addEventListener( 'input', function ( event ) {
			var rowEl = event.target.closest( '.yp-batch-row' );
			if ( rowEl ) {
				aiRowId = parseInt( rowEl.getAttribute( 'data-row-id' ), 10 );
			}
			updateAiPanel();
		} );

		var copyButton = aiPanelEl.querySelector( '[data-yp-ai-copy]' );
		copyButton.addEventListener( 'click', function () {
			var text = aiPanelEl.querySelector( '[data-yp-ai-prompt]' ).textContent;
			var done = function () {
				copyButton.textContent = 'Copied!';
				setTimeout( function () {
					copyButton.textContent = 'Copy prompt';
				}, 2000 );
			};
			if ( navigator.clipboard && navigator.clipboard.writeText ) {
				navigator.clipboard.writeText( text ).then( done, function () {} );
			} else {
				var area = document.createElement( 'textarea' );
				area.value = text;
				document.body.appendChild( area );
				area.select();
				try {
					document.execCommand( 'copy' );
					done();
				} catch ( e ) {}
				document.body.removeChild( area );
			}
		} );
	}

	/**
	 * Reads a picked image's pixel size (and, for PNGs, whether any pixel
	 * is see-through) in the browser, so the file list can flag a file
	 * that's too small or the wrong shape before checkout. Advisory only.
	 */
	function inspectImage( file, entry ) {
		if ( ! /^image\/(png|jpeg)$/.test( file.type ) || ! window.URL || ! URL.createObjectURL ) {
			if ( 'image/svg+xml' === file.type ) {
				entry.check = { vector: true };
			}
			return;
		}
		var url = URL.createObjectURL( file );
		var img = new Image();
		img.onload = function () {
			var check = { width: img.naturalWidth, height: img.naturalHeight, transparent: false, png: 'image/png' === file.type };
			if ( check.png ) {
				try {
					var scale = Math.min( 1, 256 / Math.max( check.width, check.height ) );
					var canvas = document.createElement( 'canvas' );
					canvas.width = Math.max( 1, Math.round( check.width * scale ) );
					canvas.height = Math.max( 1, Math.round( check.height * scale ) );
					var ctx = canvas.getContext( '2d' );
					ctx.drawImage( img, 0, 0, canvas.width, canvas.height );
					var data = ctx.getImageData( 0, 0, canvas.width, canvas.height ).data;
					for ( var i = 3; i < data.length; i += 4 ) {
						if ( data[ i ] < 250 ) {
							check.transparent = true;
							break;
						}
					}
				} catch ( e ) {}
			}
			URL.revokeObjectURL( url );
			entry.check = check;
			renderFileList();
		};
		img.onerror = function () {
			URL.revokeObjectURL( url );
		};
		img.src = url;
	}

	function fileCheckChips( check ) {
		if ( ! check || 'own_design' !== state.mode ) {
			return '';
		}
		var chips = [];
		var chip = function ( ok, text ) {
			chips.push( '<span class="yp-file-check__chip' + ( ok ? '' : ' is-warn' ) + '">' + ( ok ? '✓ ' : '⚠ ' ) + escapeHtml( text ) + '</span>' );
		};
		if ( check.vector ) {
			chip( true, 'Vector file, prints sharp at any size' );
			return '<span class="yp-file-check">' + chips.join( '' ) + '</span>';
		}
		var target = aiTarget();
		var px = check.width + ' × ' + check.height + ' px';
		if ( target ) {
			var minW = aiPixels( target.widthMm, AI_MIN_DPI );
			var minH = aiPixels( target.heightMm, AI_MIN_DPI );
			var fileRatio = check.width / check.height;
			var labelRatio = target.widthMm / target.heightMm;
			var fits = Math.abs( fileRatio / labelRatio - 1 ) <= 0.06;
			if ( check.width >= minW * 0.98 && check.height >= minH * 0.98 ) {
				chip( true, px );
			} else if ( check.width >= minW / 2 && check.height >= minH / 2 ) {
				chip( false, px + ', may print slightly soft' );
			} else {
				chip( false, px + ', too small to print sharp' );
			}
			if ( fits ) {
				chip( true, 'Fits your label shape (' + aiRatioText( labelRatio ).replace( ' : ', ':' ) + ')' );
			} else {
				chip( false, 'Different shape (' + aiRatioText( fileRatio ).replace( ' : ', ':' ) + '), will be cropped to ' + aiRatioText( labelRatio ).replace( ' : ', ':' ) );
			}
		} else {
			chip( true, px );
		}
		if ( check.png ) {
			chip( check.transparent, check.transparent ? 'Transparent background' : 'No transparent background' );
		}
		return '<span class="yp-file-check">' + chips.join( '' ) + '</span>';
	}

	/* ---------- Mode switching ---------- */

	var designerLoadPromise = null;

	function loadScript( src ) {
		return new Promise( function ( resolve, reject ) {
			var existing = document.querySelector( 'script[src="' + src + '"]' );
			if ( existing ) {
				if ( existing.dataset.loaded === 'true' ) {
					resolve();
					return;
				}
				existing.addEventListener( 'load', function () { resolve(); } );
				existing.addEventListener( 'error', reject );
				return;
			}
			var script = document.createElement( 'script' );
			script.src = src;
			script.async = false;
			script.addEventListener( 'load', function () {
				script.dataset.loaded = 'true';
				resolve();
			} );
			script.addEventListener( 'error', reject );
			document.head.appendChild( script );
		} );
	}

	function loadStylesheet( href, id ) {
		if ( document.getElementById( id ) ) {
			return;
		}
		var link = document.createElement( 'link' );
		link.id = id;
		link.rel = 'stylesheet';
		link.href = href;
		document.head.appendChild( link );
	}

	/**
	 * Defers Fabric + designer fonts/CSS/JS (~300KB) until the customer
	 * actually picks "Use our online Designer" (or lands with ?edit_canvas=).
	 */
	function ensureDesignerLoaded() {
		if ( typeof fabric !== 'undefined' && window.yeffoprintLabelDesignerIcons ) {
			return Promise.resolve();
		}

		if ( designerLoadPromise ) {
			return designerLoadPromise;
		}

		var assets = yeffoprintCustomOrder.designerAssets;
		if ( ! assets ) {
			return Promise.reject( new Error( 'designer-assets-missing' ) );
		}

		window.yeffoprintLabelDesigner = {
			restUrl: assets.restUrl,
			nonce: assets.nonce,
			designFee: assets.designFee,
			isLoggedIn: !! yeffoprintCustomOrder.isLoggedIn
		};

		loadStylesheet( assets.fontsCss, 'yeffoprint-label-designer-fonts' );
		loadStylesheet( assets.css + ( assets.cssVer ? '?ver=' + encodeURIComponent( assets.cssVer ) : '' ), 'yeffoprint-label-designer-css' );

		var fabricSrc = assets.fabric + ( assets.fabricVer ? '?ver=' + encodeURIComponent( assets.fabricVer ) : '' );
		var iconsSrc  = assets.icons + ( assets.iconsVer ? '?ver=' + encodeURIComponent( assets.iconsVer ) : '' );
		var jsSrc     = assets.js + ( assets.jsVer ? '?ver=' + encodeURIComponent( assets.jsVer ) : '' );

		designerLoadPromise = loadScript( fabricSrc )
			.then( function () { return loadScript( iconsSrc ); } )
			.then( function () { return loadScript( jsSrc ); } );

		return designerLoadPromise;
	}

	/**
	 * Shows the design-method choice only under 'new_design' (own_design/
	 * reorder customers already have their artwork — there's nothing to
	 * design), and swaps between this form and the Designer's own canvas
	 * container based on it. Folds in the form's own "don't show any of
	 * this until initial data has loaded" gate (formerly a one-shot
	 * `form.hidden = false` in init()), since that gate and the design-
	 * method choice both now decide the same element's visibility.
	 */
	function updateDesignMethodUi() {
		var showChoice = formLoaded && 'new_design' === state.mode && !! designMethodGroupEl;

		if ( designMethodGroupEl ) {
			designMethodGroupEl.hidden = ! showChoice;
		}

		var useDesigner = showChoice && 'designer' === state.designMethod;

		if ( useDesigner ) {
			if ( labelDesignerContainerEl ) {
				labelDesignerContainerEl.hidden = false;
				var statusNode = labelDesignerContainerEl.querySelector( '.yp-configurator__status' );
				if ( statusNode && typeof fabric === 'undefined' ) {
					statusNode.hidden = false;
					statusNode.textContent = 'Loading designer…';
					statusNode.removeAttribute( 'data-state' );
				}
			}
			form.hidden = true;
			ensureDesignerLoaded().catch( function () {
				if ( labelDesignerContainerEl ) {
					var statusNode = labelDesignerContainerEl.querySelector( '.yp-configurator__status' );
					if ( statusNode ) {
						statusNode.hidden = false;
						statusNode.textContent = "Couldn't load the designer. Please refresh and try again.";
						statusNode.setAttribute( 'data-state', 'error' );
					}
				}
			} );
			return;
		}

		if ( labelDesignerContainerEl ) {
			labelDesignerContainerEl.hidden = true;
		}

		form.hidden = ! formLoaded;
	}

	function applyModeUi() {
		var mode = state.mode;

		reorderPickerEl.hidden = 'reorder' !== mode;
		if ( 'reorder' === mode && ! eligibleReordersLoaded ) {
			eligibleReordersLoaded = true;
			loadEligibleReorders();
		}

		if ( 'own_design' === mode && window.YPPrintFile ) {
			// Each label row takes its own print-ready file now; this box
			// is for anything else (fonts, a logo, a reference).
			filesLabelTextEl.textContent = 'Other files';
			filesHintEl.textContent = '(optional — fonts, logos or anything else we should see, up to 5 files)';
		} else if ( 'own_design' === mode ) {
			filesLabelTextEl.textContent = 'Your print-ready design file(s)';
			filesHintEl.textContent = '(required — PDF, SVG, PNG, or JPG, up to 5 files)';
		} else {
			filesLabelTextEl.textContent = 'Inspiration files';
			filesHintEl.textContent = '(optional — PDF, SVG, PNG, or JPG, up to 5 files)';
		}
		// Not the native `required` attribute: it validates the <input>
		// element's own value, but a customer can arrive at own_design
		// mode already holding uploads from a reorder prefill without the
		// <input> itself ever holding a file — the submit handler's own
		// uploadedFiles check below enforces this instead.

		// Only 'new_design' offers the Designer — leaving it resets the
		// choice back to 'form' so returning to 'new_design' later never
		// strands the customer mid-canvas with the form still hidden.
		if ( 'new_design' !== mode ) {
			state.designMethod = 'form';
			designMethodRadios.forEach( function ( radio ) {
				radio.checked = 'form' === radio.value;
			} );
		}

		updateDesignMethodUi();
		updateAiPanel();
		batchRows.forEach( function ( row ) { renderRowFile( row ); } );
	}

	function setMode( mode ) {
		state.mode = mode;
		modeRadios.forEach( function ( radio ) {
			radio.checked = radio.value === mode;
		} );
		applyModeUi();
	}

	designMethodRadios.forEach( function ( radio ) {
		radio.addEventListener( 'change', function () {
			if ( ! radio.checked ) {
				return;
			}
			state.designMethod = radio.value;
			updateDesignMethodUi();
		} );
	} );

	if ( ldChoiceBackButton ) {
		ldChoiceBackButton.addEventListener( 'click', function () {
			state.designMethod = 'form';
			designMethodRadios.forEach( function ( radio ) {
				radio.checked = 'form' === radio.value;
			} );
			updateDesignMethodUi();
		} );
	}

	modeRadios.forEach( function ( radio ) {
		radio.addEventListener( 'change', function () {
			if ( ! radio.checked ) {
				return;
			}
			state.mode = radio.value;
			applyModeUi();
			updatePricePreview();
		} );
	} );

	// Reorder mode has no guest path (class-custom-order-controller.php's
	// /custom-orders/eligible-reorders is logged-in only) — disabled up
	// front rather than letting a guest pick it and only then discovering
	// the picker has nothing to show. The reason is shown as an always-
	// visible note (data-yp-co-reorder-login-note), not a `title`
	// attribute — `title` only ever surfaces on hover, which doesn't
	// exist on a touch device, so a phone would show no explanation at
	// all for why the option won't select.
	// Signed-out shoppers give an email up front, so a cart left at
	// checkout can still get the abandoned cart reminders, and checkout
	// opens with it filled in. Remembered in this browser only — the page
	// can be cached for guests, so it's never printed into the HTML.
	var EMAIL_STORAGE_KEY = 'yp_guest_email';
	var emailFieldEl = root.querySelector( '[data-yp-co-email-field]' );
	var emailInputEl = document.getElementById( 'yp-co-email' );
	var askForEmail = !! ( emailFieldEl && emailInputEl && ! yeffoprintCustomOrder.isLoggedIn );
	if ( askForEmail ) {
		emailFieldEl.hidden = false;
		emailInputEl.required = true;
		try {
			emailInputEl.value = window.localStorage.getItem( EMAIL_STORAGE_KEY ) || '';
		} catch ( e ) {}
		emailInputEl.addEventListener( 'input', function () {
			emailInputEl.classList.remove( 'is-invalid' );
		} );
	}

	var reorderModeRadio = root.querySelector( 'input[name="mode"][value="reorder"]' );
	if ( reorderModeRadio && ! yeffoprintCustomOrder.isLoggedIn ) {
		reorderModeRadio.disabled = true;
		var reorderOption = reorderModeRadio.closest( '.yp-choice-card' );
		if ( reorderOption ) {
			reorderOption.classList.add( 'is-disabled' );
			var loginNote = reorderOption.querySelector( '[data-yp-co-reorder-login-note]' );
			if ( loginNote ) {
				loginNote.hidden = false;
			}
		}
	}

	/* ---------- Reorder picker ---------- */

	function renderReorderOptions() {
		if ( ! eligibleReorders.length ) {
			reorderSelectEl.innerHTML = '';
			reorderSelectEl.hidden = true;
			reorderEmptyEl.hidden = false;
			return;
		}

		reorderSelectEl.hidden = false;
		reorderEmptyEl.hidden = true;
		reorderSelectEl.innerHTML = '<option value="">Choose a past design&hellip;</option>' +
			eligibleReorders.map( function ( item ) {
				var label = ( item.brand_name || ( 'Order #' + item.id ) ) + ' — ' + item.status_label + ' (' + item.date + ')';
				return '<option value="' + item.id + '">' + escapeHtml( label ) + '</option>';
			} ).join( '' );
	}

	function loadEligibleReorders( callback ) {
		fetch( yeffoprintCustomOrder.restUrl + 'custom-orders/eligible-reorders', {
			headers: { 'X-WP-Nonce': yeffoprintCustomOrder.nonce }
		} )
			.then( function ( response ) {
				return response.ok ? response.json() : [];
			} )
			.then( function ( list ) {
				eligibleReorders = list || [];
				renderReorderOptions();
				if ( callback ) {
					callback();
				}
			} )
			.catch( function () {
				eligibleReorders = [];
				renderReorderOptions();
				if ( callback ) {
					callback();
				}
			} );
	}

	reorderSelectEl.addEventListener( 'change', function () {
		if ( reorderSelectEl.value ) {
			prefillFromPastOrder( reorderSelectEl.value, false );
		}
	} );

	/* ---------- Prefill from a past Custom Order ---------- */

	function applyPastOrderFields( data ) {
		document.getElementById( 'yp-co-brand' ).value = data.brand_name || '';
		document.getElementById( 'yp-co-style' ).value = data.style_notes || '';
		document.getElementById( 'yp-co-instructions' ).value = data.instructions || '';

		uploadedFiles = ( data.uploads || [] ).map( function ( file ) {
			return { name: file.name, id: file.id, error: null };
		} );
		renderFileList();
	}

	/**
	 * Pre-fills a fresh request from a past Custom Order's own details
	 * (class-custom-order-controller.php, ownership-checked there) —
	 * "reorder" for a one-off custom design means resubmitting with the
	 * same brief, not restoring into a configurator that doesn't exist for
	 * this flow. Previously-uploaded reference files carry over as
	 * already-uploaded (same attachment, no re-upload needed) unless the
	 * customer removes them.
	 *
	 * `checkEligibility` is only true for the `?reorder=` URL entry point
	 * (the "Reorder this custom design" link on a past order) — that link
	 * doesn't know or care whether the fee is skippable, so this checks
	 * eligible-reorders itself and only switches to fee-free 'reorder' mode
	 * if the order is actually on that list; otherwise the fields still
	 * prefill, just under the normal fee-charging 'new_design' mode. A pick
	 * from the in-form reorder picker (`checkEligibility: false`) is
	 * already known-eligible — it only ever lists eligible orders.
	 */
	function prefillFromPastOrder( id, checkEligibility ) {
		fetch( yeffoprintCustomOrder.restUrl + 'custom-orders/' + encodeURIComponent( id ), {
			headers: { 'X-WP-Nonce': yeffoprintCustomOrder.nonce }
		} )
			.then( function ( response ) {
				return response.ok ? response.json() : null;
			} )
			.then( function ( data ) {
				if ( ! data ) {
					return;
				}

				applyPastOrderFields( data );

				// Direct report: reordering a past design with more than
				// one label row (different compound/strength combos) used
				// to only bring back the first row — `data.batch` is now
				// the past order's complete row list (server falls back to
				// a single row for any order that predates batching), so
				// every row it actually had comes back, not just one.
				var rows = data.batch && data.batch.length ? data.batch : [ {} ];
				batchRows = rows.map( function ( row ) {
					var overrides = {
						compound_strength: row.compound_strength || '',
						qr_url: row.qr_url || '',
						values: row.values ? Object.assign( defaultValues(), row.values ) : valuesFromLegacyText( row.compound_strength || '', row.qr_url || '' )
					};
					if ( row.size_id ) {
						overrides.size_id = row.size_id;
					}
					if ( row.material_id ) {
						overrides.material_id = row.material_id;
					}
					if ( row.quantity ) {
						overrides.quantity = row.quantity;
					}
					if ( row.custom_width_in && row.custom_height_in ) {
						overrides.custom_width_in = String( row.custom_width_in );
						overrides.custom_height_in = String( row.custom_height_in );
					}
					var made = createRow( overrides );
					// The past row's own print-ready file comes back with it.
					if ( row.file ) {
						made.file_check_anyway = !! ( row.file_check && row.file_check.anyway );
						rowFileFromPast( made, row.file );
					}
					return made;
				} );
				// A row file isn't also an "other file".
				var rowFileIds = rows.map( function ( row ) { return row.file ? row.file.id : 0; } );
				uploadedFiles = uploadedFiles.filter( function ( file ) { return rowFileIds.indexOf( file.id ) === -1; } );
				renderFileList();
				renderBatch();

				if ( checkEligibility ) {
					loadEligibleReorders( function () {
						var isEligible = eligibleReorders.some( function ( item ) {
							return item.id === parseInt( id, 10 );
						} );
						if ( isEligible ) {
							setMode( 'reorder' );
							reorderSelectEl.value = String( id );
						}
						updatePricePreview();
					} );
				} else {
					updatePricePreview();
				}
			} )
			.catch( function () {} );
	}

	/* ---------- Init ---------- */

	function init() {
		var params = new URLSearchParams( window.location.search );
		var reorderId = params.get( 'reorder' );
		var editCanvasId = params.get( 'edit_canvas' );

		// Proofs → "Reopen in Label Designer" lands here with ?edit_canvas=
		// — jump straight into the Designer (label-designer.js hydrates the
		// canvas itself) instead of stranding the customer on the describe-
		// it form with a blank choice.
		if ( editCanvasId ) {
			state.mode = 'new_design';
			state.designMethod = 'designer';
			modeRadios.forEach( function ( radio ) {
				radio.checked = 'new_design' === radio.value;
			} );
			designMethodRadios.forEach( function ( radio ) {
				radio.checked = 'designer' === radio.value;
			} );
		}

		fetch( yeffoprintCustomOrder.restUrl + 'custom-orders/options' )
			.then( function ( response ) {
				return response.ok ? response.json() : Promise.reject( new Error( 'options-failed' ) );
			} )
			.then( function ( data ) {
				sizesData = data.sizes || [];
				materialsData = data.materials || [];
				feeEl.textContent = data.design_fee || '$25.00';

				quantityPresets = data.quantity_presets && data.quantity_presets.length ? data.quantity_presets : [ 10 ];
				labelFields = data.label_fields || [];

				batchRows = [ createRow() ];
				renderBatch();

				statusEl.hidden = true;
				formLoaded = true;
				if ( modeGroupEl ) {
					modeGroupEl.hidden = false;
				}
				updateDesignMethodUi();

				if ( reorderId ) {
					prefillFromPastOrder( reorderId, true );
				} else {
					updatePricePreview();
				}
			} )
			.catch( function () {
				statusEl.textContent = "This form couldn't be loaded. Please refresh, or contact us directly.";
				statusEl.setAttribute( 'data-state', 'error' );
			} );
	}

	/* ---------- File uploads ---------- */

	function renderFileList() {
		fileListEl.innerHTML = uploadedFiles.map( function ( file, index ) {
			var status = file.error
				? '<span class="is-error">' + escapeHtml( file.error ) + '</span>'
				: ( file.id ? '<span>Uploaded</span>' : '<span>Uploading&hellip;</span>' );

			return '<li>' + escapeHtml( file.name ) + ' — ' + status +
				' <button type="button" class="button-link" data-remove-file="' + index + '">Remove</button>' +
				fileCheckChips( file.check ) + '</li>';
		} ).join( '' );

		fileListEl.querySelectorAll( '[data-remove-file]' ).forEach( function ( button ) {
			button.addEventListener( 'click', function () {
				uploadedFiles.splice( parseInt( button.getAttribute( 'data-remove-file' ), 10 ), 1 );
				renderFileList();
			} );
		} );
	}

	filesInput.addEventListener( 'change', function () {
		var selected = Array.prototype.slice.call( filesInput.files );
		filesInput.value = '';

		if ( ! selected.length ) {
			return;
		}

		var formData = new FormData();
		selected.forEach( function ( file ) {
			formData.append( 'files[]', file );
		} );

		var placeholders = selected.map( function ( file ) {
			var entry = { name: file.name, id: null, error: null, check: null };
			inspectImage( file, entry );
			return entry;
		} );
		uploadedFiles = uploadedFiles.concat( placeholders );
		renderFileList();

		fetch( yeffoprintCustomOrder.restUrl + 'custom-orders/uploads', {
			method: 'POST',
			headers: { 'X-WP-Nonce': yeffoprintCustomOrder.nonce },
			body: formData
		} )
			.then( function ( response ) {
				return response.json();
			} )
			.then( function ( data ) {
				( data.files || [] ).forEach( function ( result, i ) {
					var placeholder = placeholders[ i ];
					var entry = uploadedFiles.indexOf( placeholder );
					if ( entry === -1 ) {
						return;
					}
					if ( result.success ) {
						uploadedFiles[ entry ].id = result.id;
					} else {
						uploadedFiles[ entry ].error = result.message;
					}
				} );
				renderFileList();
			} )
			.catch( function () {
				placeholders.forEach( function ( placeholder ) {
					var entry = uploadedFiles.indexOf( placeholder );
					if ( entry !== -1 ) {
						uploadedFiles[ entry ].error = 'Upload failed.';
					}
				} );
				renderFileList();
			} );
	} );

	/* ---------- Submit ---------- */

	function showFormError( message ) {
		if ( ! formErrorEl ) {
			formErrorEl = document.createElement( 'p' );
			formErrorEl.className = 'yp-configurator__cart-status is-error';
			submitButton.insertAdjacentElement( 'afterend', formErrorEl );
		}
		formErrorEl.textContent = message;
	}

	function clearFormError() {
		if ( formErrorEl ) {
			formErrorEl.remove();
			formErrorEl = null;
		}
	}

	// Required "I've double-checked my label details" box, just above
	// Continue to Payment (assets/js/label-proofing.js).
	var proofConfirm = null;
	if ( window.YPLabelProofing ) {
		var proofConfirmEl = document.createElement( 'div' );
		submitButton.parentNode.insertAdjacentElement( 'beforebegin', proofConfirmEl );
		proofConfirm = window.YPLabelProofing.mountConfirm( proofConfirmEl, {
			text: window.YPLabelProofing.CUSTOM_TEXT,
			getRecap: function () {
				var brand = document.getElementById( 'yp-co-brand' ).value.trim();
				var details = batchRows.map( function ( row ) {
					var qr = rowQr( row );
					return [ rowPrintedText( row ), qr ? 'QR: ' + qr : '' ].filter( Boolean ).join( ' · ' );
				} ).filter( Boolean );
				return [ brand ].concat( details );
			},
			watch: form,
			buttons: [ submitButton ],
			actionLabel: 'continuing to payment'
		} );
	}

	// Phone-only bottom bar (CSS shows it under 900px): keeps the total and
	// Continue to Payment in reach while the "Your order" box is off screen.
	// Its button clicks the real submit button, so the same checks run.
	if ( barEl ) {
		root.querySelector( '[data-yp-co-bar-go]' ).addEventListener( 'click', function () {
			submitButton.click();
		} );
		// Same body class as the product page's sticky bar (configurator.css),
		// which lifts the chat bubble above the bar and pads the footer.
		var phoneQuery = window.matchMedia( '(max-width: 899px)' );
		var summaryInView = false;
		var syncBar = function () {
			barEl.classList.toggle( 'is-tucked', summaryInView );
			document.body.classList.toggle( 'yp-has-sticky-bar', phoneQuery.matches && ! form.hidden && ! summaryInView );
		};
		var summaryEl = root.querySelector( '.yp-custom-order__summary' );
		if ( summaryEl && 'IntersectionObserver' in window ) {
			new IntersectionObserver( function ( entries ) {
				summaryInView = entries[ 0 ].isIntersecting;
				syncBar();
			} ).observe( summaryEl );
		}
		if ( phoneQuery.addEventListener ) {
			phoneQuery.addEventListener( 'change', syncBar );
		}
		// The form starts hidden and hides again for the Designer.
		new MutationObserver( syncBar ).observe( form, { attributes: true, attributeFilter: [ 'hidden' ] } );
	}

	form.addEventListener( 'submit', function ( event ) {
		event.preventDefault();
		clearFormError();

		if ( uploadedFiles.some( function ( file ) { return ! file.id && ! file.error; } ) ) {
			showFormError( 'Please wait for your files to finish uploading.' );
			return;
		}

		var rowFiles = rowFileMode() && window.YPPrintFile;
		if ( rowFiles ) {
			var goToRow = function ( row, message ) {
				showFormError( message );
				var el = batchContainerEl.querySelector( '[data-row-id="' + row.id + '"] [data-row-file]' );
				if ( el ) {
					el.classList.add( 'is-invalid' );
					el.scrollIntoView( { behavior: 'smooth', block: 'center' } );
				}
			};
			for ( var fi = 0; fi < batchRows.length; fi++ ) {
				var fileRow = batchRows[ fi ];
				if ( fileRow.file && ! fileRow.file.id && ! fileRow.file.error ) {
					goToRow( fileRow, 'Please wait for Label ' + ( fi + 1 ) + '’s file to finish uploading.' );
					return;
				}
				if ( 'own_design' === state.mode && ( ! fileRow.file || ! fileRow.file.id ) ) {
					goToRow( fileRow, 'Please add the print-ready file for Label ' + ( fi + 1 ) + '.' );
					return;
				}
				if ( rowFileNeedsChoice( fileRow ) ) {
					goToRow( fileRow, 'Label ' + ( fi + 1 ) + '’s file needs a look: upload a better file, or tap Print it anyway.' );
					return;
				}
			}
		} else if ( 'own_design' === state.mode && ! uploadedFiles.some( function ( file ) { return file.id; } ) ) {
			showFormError( 'Please attach your print-ready design file(s).' );
			return;
		}

		var missingSizeRow = batchRows.filter( function ( row ) { return rowNeedsCustomSize( row ) && ! rowCustomSizeValid( row ); } )[ 0 ];
		if ( missingSizeRow ) {
			var missingEl = batchContainerEl.querySelector( '[data-row-id="' + missingSizeRow.id + '"] [data-row-custom-size]' );
			showFormError( 'Enter a width and height (0.25 to 24 inches) for every label with a Custom size.' );
			if ( missingEl ) {
				missingEl.classList.add( 'is-invalid' );
				missingEl.scrollIntoView( { behavior: 'smooth', block: 'center' } );
			}
			return;
		}

		var missingField = firstMissingField();
		if ( missingField ) {
			var fieldEl = batchContainerEl.querySelector( '[data-row-id="' + missingField.row.id + '"] [data-row-value="' + missingField.field.id + '"]' );
			showFormError( 'Label ' + ( missingField.index + 1 ) + ': ' + missingField.field.label + ' is required.' );
			if ( fieldEl ) {
				fieldEl.classList.add( 'is-invalid' );
				fieldEl.scrollIntoView( { behavior: 'smooth', block: 'center' } );
				fieldEl.focus( { preventScroll: true } );
			}
			return;
		}

		var unitless = firstStrengthWithoutUnit();
		if ( unitless ) {
			var unitEl = batchContainerEl.querySelector( '[data-row-id="' + unitless.row.id + '"] [data-row-value="' + unitless.field.id + '"]' );
			showFormError( 'Label ' + ( unitless.index + 1 ) + ': ' + window.YPLabelProofing.STRENGTH_UNIT_MESSAGE );
			if ( unitEl ) {
				unitEl.classList.add( 'is-invalid' );
				unitEl.scrollIntoView( { behavior: 'smooth', block: 'center' } );
				unitEl.focus( { preventScroll: true } );
			}
			return;
		}

		var guestEmail = askForEmail ? emailInputEl.value.trim() : '';
		if ( askForEmail && ( ! guestEmail || ! emailInputEl.checkValidity() ) ) {
			showFormError( 'Please enter a valid email address.' );
			emailInputEl.classList.add( 'is-invalid' );
			emailInputEl.scrollIntoView( { behavior: 'smooth', block: 'center' } );
			emailInputEl.focus( { preventScroll: true } );
			return;
		}

		var sourceCustomOrderId = 0;
		if ( 'reorder' === state.mode ) {
			sourceCustomOrderId = parseInt( reorderSelectEl.value, 10 ) || 0;
			if ( ! sourceCustomOrderId ) {
				showFormError( 'Please choose which past design to reorder.' );
				return;
			}
		}

		if ( proofConfirm && ! proofConfirm.require() ) {
			return;
		}

		submitButton.disabled = true;

		var payload = {
			mode: state.mode,
			batch: currentBatchPayload(),
			brand_name: document.getElementById( 'yp-co-brand' ).value,
			style_notes: document.getElementById( 'yp-co-style' ).value,
			instructions: document.getElementById( 'yp-co-instructions' ).value,
			uploads: uploadedFiles.filter( function ( file ) { return file.id; } ).map( function ( file ) { return file.id; } )
		};
		// Each row's own print-ready file belongs to the request too.
		batchRows.forEach( function ( row ) {
			var rowFile = rowFilePayload( row );
			if ( rowFile.file_id && payload.uploads.indexOf( rowFile.file_id ) === -1 ) {
				payload.uploads.push( rowFile.file_id );
			}
		} );

		if ( sourceCustomOrderId ) {
			payload.source_custom_order_id = sourceCustomOrderId;
		}

		if ( guestEmail ) {
			payload.email = guestEmail;
			try {
				window.localStorage.setItem( EMAIL_STORAGE_KEY, guestEmail );
			} catch ( e ) {}
		}

		fetch( yeffoprintCustomOrder.restUrl + 'custom-orders', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json', 'X-WP-Nonce': yeffoprintCustomOrder.nonce },
			body: JSON.stringify( payload )
		} )
			.then( function ( response ) {
				return response.json().then( function ( data ) {
					return { ok: response.ok, data: data };
				} );
			} )
			.then( function ( result ) {
				if ( ! result.ok ) {
					submitButton.disabled = false;
					showFormError( ( result.data && result.data.message ) || "Couldn't submit your request. Please try again." );
					return;
				}

				window.location.href = result.data.checkout_url;
			} )
			.catch( function () {
				submitButton.disabled = false;
				showFormError( "Couldn't reach the server — please try again." );
			} );
	} );

	// Syncs state.mode (and the UI it drives) to whichever radio the
	// browser actually shows checked at load, rather than assuming
	// 'new_design' — a bfcache/back-navigation restore can leave a
	// different radio checked than a freshly-parsed document would.
	var checkedModeRadio = root.querySelector( 'input[name="mode"]:checked' );
	state.mode = checkedModeRadio ? checkedModeRadio.value : 'new_design';
	applyModeUi();

	init();
} )();
