<?php
/**
 * Data model for the Fully Custom Design flow (PROJECT_SPEC §13).
 *
 * Separate from Template/Batch/Variant entirely — a CustomOrder is a
 * one-off request, not a premade design (Architecture §2). Payment
 * and production tracking are deliberately split, same pattern as
 * Material/Size's post_status reuse: `post_status` is draft while the
 * $25 design fee is unpaid, publish once it's paid (see
 * class-custom-order-payment.php), and the customer-facing 6-state
 * `_yp_status` value only starts meaning anything at that point —
 * "WooCommerce order status drives payment/fulfillment; CustomOrder.
 * status drives the production workflow" (Architecture §6).
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Custom_Order_Meta {

	/**
	 * Which flow created this request — 'label' (Fully Custom Design,
	 * PROJECT_SPEC §13, the only value that existed before Custom
	 * Stickers), 'sticker' (Custom Stickers), or 'template' (a real
	 * Template order manually created via the admin app's "Create Order"
	 * screen with proof approval requested — see class-manual-order-
	 * creator.php's own docblock for why this is the one case that needs
	 * its own ORDER_TYPE: unlike 'label'/'sticker', which are both
	 * freeform Custom Design/Sticker submissions, a 'template' shell
	 * wraps a real, existing yp_template + its own field_schema/variants,
	 * something the customer-facing flow never routes through the proof-
	 * approval pipeline at all — only staff manually opting in to it can).
	 * Defaults to 'label' via get_order_type() below so every pre-existing
	 * CustomOrder, which has no meta row for this at all, keeps behaving
	 * exactly as before without a migration. SIZE_ID/MATERIAL_ID/QUANTITY
	 * are reused as-is across all three flows — a size/material/quantity
	 * is a size/material/quantity regardless of which product it's for;
	 * SIZE_ID just points at a yp_size post for a label or template order
	 * and a yp_sticker_size post for a sticker one, which every reader of
	 * this record already has to branch on ORDER_TYPE for anyway.
	 */
	public const ORDER_TYPE = '_yp_order_type';

	public const ORDER_TYPES = [
		'label'    => 'Custom Label',
		'sticker'  => 'Custom Sticker',
		'template' => 'Template Label',
	];

	public const SIZE_ID             = '_yp_size_id';
	public const MATERIAL_ID         = '_yp_material_id';
	public const QUANTITY            = '_yp_quantity';
	public const COMPOUND_STRENGTH   = '_yp_compound_strength';
	public const BRAND_NAME          = '_yp_brand_name';
	public const STYLE_NOTES         = '_yp_style_notes';
	public const INSTRUCTIONS        = '_yp_instructions';
	public const INSPIRATION_UPLOADS = '_yp_inspiration_uploads';
	/**
	 * The actual print-ready artwork file(s), a distinct field from
	 * INSPIRATION_UPLOADS (a label order's visual reference images,
	 * never printed as-is). Originally sticker-only; also used by the
	 * label flow's "I have my own print-ready design" path (CUSTOMER_
	 * PROVIDED_DESIGN below) — same real meaning both times, so this
	 * one field covers both rather than adding a near-duplicate key.
	 */
	public const ARTWORK_UPLOADS     = '_yp_artwork_uploads';
	/** Sticker orders only — 'sheet' or one of YeffoPrint_Sticker_Pricing::TYPES. */
	public const STICKER_TYPE        = '_yp_sticker_type';
	/** Sticker orders only — one of YeffoPrint_Sticker_Pricing::SHAPES. 'custom' means contour-cut to the artwork's own outline, not a separately uploaded cut path (direct decision). */
	public const SHAPE               = '_yp_shape';
	/** Sticker orders only, and only meaningful when SIZE_ID points at the Sticker Size marked is_custom — the customer's own entered dimensions. */
	public const CUSTOM_WIDTH_IN     = '_yp_custom_width_in';
	public const CUSTOM_HEIGHT_IN    = '_yp_custom_height_in';
	/** Sticker orders from the Sticker Designer only — JSON of YeffoPrint_Sticker_Design::sanitize() (border, corners, background, cut size, preview_id). */
	public const STICKER_DESIGN      = '_yp_sticker_design';

	/** Sticker orders only: the customer ticked "Send me a proof to approve before printing" on /custom-stickers/. Without it, stickers print as uploaded. */
	public const PROOF_REQUESTED     = '_yp_proof_requested';
	/** Template orders only — the yp_template this shell wraps. */
	public const TEMPLATE_ID         = '_yp_co_template_id';
	/**
	 * Template orders only — a JSON-encoded array of
	 * { quantity, values: { field_id: value } }, same shape as a cart
	 * item's own VARIANTS (YeffoPrint_Cart_Item_Keys) — one entry per
	 * distinct customization in the batch, exactly what
	 * YeffoPrint_Field_Schema::sanitize_variants() already validates for
	 * every other entry point into this data shape.
	 */
	public const TEMPLATE_VARIANTS   = '_yp_co_template_variants';
	/**
	 * Template orders only — the yp_template's field schema, frozen at
	 * the moment this shell was created (same shape and same reasoning
	 * as the WC order item's own `_yp_template_snapshot.field_schema` —
	 * class-order-item-meta.php). Without this, rendering a shell's
	 * variants always meant re-reading the *current* live template
	 * schema (YeffoPrint_Field_Schema::get()) — direct report: "I can't
	 * see all of the customizations I entered in" — any field later
	 * renamed, removed, or given a new id on that template silently
	 * dropped its stored value from every past order's summary, since
	 * the lookup only ever walked the schema as it exists *today*.
	 */
	public const TEMPLATE_FIELD_SCHEMA = '_yp_co_template_field_schema';
	public const DESIGN_FEE          = '_yp_design_fee';
	public const STATUS              = '_yp_status';
	public const WC_ORDER_ID         = '_yp_wc_order_id';
	public const CUSTOMER_EMAIL      = '_yp_customer_email';
	public const CUSTOMER_NAME       = '_yp_customer_name';
	/** 0 for a guest order — set from $order->get_customer_id() at payment time. Lets the My Account "Proofs" tab (class-account-endpoints.php) query directly by meta instead of cross-referencing every order. */
	public const CUSTOMER_ID         = '_yp_customer_id';
	/**
	 * A long random secret, generated once at submission (class-custom-
	 * order-controller.php) and never rotated — the sole guest-access
	 * credential for the public proof-approval page (V2: "not everyone
	 * has an account... accessible with a link"). Anyone holding the
	 * exact link can view/respond to that one request's proofs, same
	 * trust model as an unguessable share link generally; it never
	 * grants access to anything else the customer has.
	 */
	public const ACCESS_TOKEN         = '_yp_access_token';
	/** The customer's own free-text feedback from the last "Request changes" response — staff-visible on the CustomOrder admin screen. */
	public const CHANGE_REQUEST_NOTES = '_yp_change_request_notes';

	/**
	 * Direct request: automated nudges for a customer who hasn't
	 * responded to a proof yet. `AWAITING_APPROVAL_AT` is set the moment
	 * status enters 'awaiting_approval' (class-proof-meta.php's
	 * advance_status_to_awaiting_approval()) — the real timestamp a
	 * reminder job needs, since `post_modified` isn't touched by a plain
	 * update_post_meta() call and status has no other "changed at" of
	 * its own. Reset every time status re-enters 'awaiting_approval' (a
	 * "Request changes" round trip followed by a new proof upload), so
	 * the 24h/48h clock restarts against the *new* proof, not the first
	 * one. `PROOF_REMINDER_STAGE` (0 = none sent, 1 = 24h sent, 2 = 48h
	 * sent — see class-proof-reminder-scheduler.php) resets alongside it
	 * for the same reason, and needs no explicit "cancel" anywhere else:
	 * the reminder sweep only ever queries STATUS === 'awaiting_approval',
	 * so approving/requesting changes stops reminders for free by moving
	 * status away from it.
	 */
	public const AWAITING_APPROVAL_AT  = '_yp_awaiting_approval_at';
	public const PROOF_REMINDER_STAGE  = '_yp_proof_reminder_stage';

	/**
	 * Direct request: two ways to skip the $25 design fee. Points back to
	 * the source yp_custom_order this one was reordered from — absent
	 * means this order was either a normal new-design submission or a
	 * CUSTOMER_PROVIDED_DESIGN one, never both at once with this.
	 */
	public const SOURCE_CUSTOM_ORDER_ID = '_yp_source_custom_order_id';

	/**
	 * '1' when the customer already had their own completed, print-ready
	 * design and just wants it printed — no design work needed, so the
	 * fee is skipped. ARTWORK_UPLOADS holds the actual file(s) in this
	 * case, not INSPIRATION_UPLOADS.
	 */
	public const CUSTOMER_PROVIDED_DESIGN = '_yp_customer_provided_design';

	/**
	 * '1' when staff waived the $25 design fee on a manually-created order
	 * (VIP customer, goodwill, etc.) — direct request. Deliberately its own
	 * flag rather than reusing CUSTOMER_PROVIDED_DESIGN: that one means
	 * "no design work needed, print exactly what's attached," which isn't
	 * true here — the design still needs to be made, staff have just chosen
	 * not to charge for it. Only ever set by
	 * YeffoPrint_Manual_Order_Creator (the customer-facing submission flow
	 * has no equivalent — a customer can't waive their own fee).
	 */
	public const FEE_WAIVED = '_yp_fee_waived';

	/**
	 * Batching: a JSON-encoded array of
	 * { size_id, material_id, quantity, compound_strength }, one entry
	 * per label in the order — direct request, so a customer needing more
	 * than one compound/strength/size doesn't have to submit (and pay
	 * the fee) separately for each. A repeating structured unit, the one
	 * case PROJECT_SPEC's "never one opaque blob" rule already carves out
	 * for _yp_variants on the Template side (class-order-item-meta.php) —
	 * same reasoning applies here. SIZE_ID/MATERIAL_ID/QUANTITY/
	 * COMPOUND_STRENGTH above stay populated from this array's first row
	 * on every order (including pre-batching ones, which only ever had
	 * one row), so anything reading only those single-row fields keeps
	 * working unchanged.
	 */
	public const BATCH = '_yp_batch';

	/**
	 * The per-label fields on the Custom Labels form: the same shared
	 * Label Fields set every Template uses (admin app Catalog > Label
	 * Fields) — direct request: "The experience/fields for custom labels
	 * should be very similar to template labels." A Template's own color
	 * choices aren't part of that set, so they don't show here; a
	 * custom design's colors go in Style / colors. Each BATCH row keeps
	 * its answers under `values` { field_id: value }, the same shape as
	 * a Template variant's.
	 */
	public static function label_fields(): array {
		$preset_id = YeffoPrint_Field_Schema::get_default_preset_id();
		$fields    = $preset_id && get_post( $preset_id ) ? YeffoPrint_Field_Schema::get( $preset_id ) : [];
		// Supplement bags say how many are inside (Jeff, 2026-12-26). Bag
		// templates ask for it themselves, from their own label file.
		if ( $fields && ! in_array( 'count', array_column( $fields, 'id' ), true ) ) {
			$strength = array_keys( preg_grep( '/strength/i', array_column( $fields, 'label' ) ) );
			$at       = $strength ? $strength[0] + 1 : count( $fields );
			array_splice( $fields, $at, 0, [ array_merge( YeffoPrint_Field_Schema::default_field(), [
				'id'                => 'count',
				'label'             => __( 'Tablet or capsule count', 'yeffoprint-core' ),
				'type'              => 'text',
				'max_chars'         => 30,
				'admin_description' => __( 'How many are in the bag, typed the way it should print.', 'yeffoprint-core' ),
				'example'           => __( '60 Capsules', 'yeffoprint-core' ),
				'for_size'          => 'bag',
			] ) ] );
		}
		return $fields;
	}

	/**
	 * The older single-text compound_strength and qr_url a row still
	 * carries, worked out from its Label Fields answers — so everything
	 * that already reads those two (order lines, label changes, the
	 * admin tables, abandoned carts) keeps working. The Compound and
	 * Strength fields are found by label, like configurator.js's own
	 * compoundField().
	 *
	 * @return array{compound_strength:string, qr_url:string}
	 */
	public static function legacy_row_text( array $values, array $fields ): array {
		$compound = [];
		$qr_url   = '';
		foreach ( $fields as $field ) {
			$value = trim( (string) ( $values[ $field['id'] ] ?? '' ) );
			if ( '' === $value ) {
				continue;
			}
			if ( 'text' === ( $field['type'] ?? '' ) && preg_match( '/compound|strength/i', (string) $field['label'] ) ) {
				$compound[] = $value;
			} elseif ( 'qr_code' === ( $field['type'] ?? '' ) && '' === $qr_url ) {
				$qr_url = $value;
			}
		}

		return [ 'compound_strength' => implode( ' ', $compound ), 'qr_url' => $qr_url ];
	}

	/** One BATCH row's details as one line: its Label Fields answers, or the older free-text compound_strength. */
	public static function row_summary( array $row ): string {
		$values = is_array( $row['values'] ?? null ) ? $row['values'] : [];
		$fields = array_filter( self::label_fields(), static function ( $field ) {
			return 'qr_code' !== ( $field['type'] ?? '' );
		} );
		$summary = $values ? YeffoPrint_Field_Schema::format_variant_summary( [ 'values' => $values ], $fields ) : '';

		return '' !== $summary ? $summary : (string) ( $row['compound_strength'] ?? '' );
	}

	/**
	 * Label Designer (direct request: "a full live product label
	 * customizer... input a size, add text, easy graphics, shapes/lines,
	 * change the font, colors, etc"). Unlike every other flow, this one
	 * has no preset `yp_size` post behind it — the customer types their
	 * own width/height, so it's stored directly here rather than as a
	 * SIZE_ID reference. Present only on a submission made through the
	 * Label Designer (detected by presence of these two fields, not by
	 * $mode — see class-custom-order-controller.php's own comment); absent
	 * on every existing peptide/Template order, which keeps using SIZE_ID
	 * as always. A Designer submission is always 'new_design' in practice
	 * — direct clarification: the exported canvas is a template staff
	 * still build the real print file from, not a print-ready file
	 * itself, so it's never fee-free the way a true own_design upload is.
	 */
	public const CANVAS_WIDTH_MM  = '_yp_canvas_width_mm';
	public const CANVAS_HEIGHT_MM = '_yp_canvas_height_mm';

	/**
	 * The Fabric.js canvas's own `toJSON()` output — the editable source
	 * behind the exported PNG in ARTWORK_UPLOADS, kept so a design can be
	 * reopened later (a reorder, or a future "edit before it's approved"
	 * feature) instead of starting from a blank canvas. Optional even on
	 * a Label Designer submission (nothing downstream depends on it —
	 * the PNG in ARTWORK_UPLOADS is what actually gets printed).
	 */
	public const CANVAS_DESIGN_JSON = '_yp_canvas_design_json';

	/**
	 * Every image the customer uploaded via the Label Designer's "+ Image"
	 * button (in practice, usually their logo) — the *original* file(s),
	 * distinct from ARTWORK_UPLOADS' flattened print-ready PNG export.
	 * The export is a re-rasterized composite of the whole label at print
	 * resolution, not the original asset, so staff need this list on hand
	 * to pull the source file (often better quality, sometimes originally
	 * vector) when prepping for print. Kept even if the customer later
	 * removes that image from the canvas — see label-designer.js's own
	 * doc comment on logoUploadIds for why.
	 */
	public const CANVAS_SOURCE_IMAGE_UPLOADS = '_yp_canvas_source_image_uploads';

	/** In pipeline order — PROJECT_SPEC §13. */
	public const STATUSES = [
		'design_in_progress' => 'Design in progress',
		'proof_ready'        => 'Proof ready',
		'awaiting_approval'  => 'Awaiting Proof Approval',
		'approved'           => 'Approved',
		'printing'           => 'Printing',
		'shipped'            => 'Shipped',
	];

	/**
	 * Which statuses mean a past order's design is actually finished and
	 * reusable enough to reorder without paying the fee again — anything
	 * still design_in_progress/proof_ready/awaiting_approval hasn't
	 * produced a real, finished design yet, so a "reorder" of one of
	 * those would just be asking for fresh (unpaid) design work.
	 */
	public const FEE_FREE_REORDER_STATUSES = [ 'approved', 'printing', 'shipped' ];

	public function __construct() {
		add_filter( 'manage_yp_custom_order_posts_columns', [ $this, 'columns' ] );
		add_action( 'manage_yp_custom_order_posts_custom_column', [ $this, 'render_column' ], 10, 2 );
	}

	public static function get_status_label( string $status ): string {
		return self::STATUSES[ $status ] ?? '';
	}

	/**
	 * Creates a fresh, unpublished yp_custom_order shell with a real
	 * ACCESS_TOKEN already set — the one thing every creation path needs
	 * before it can add its own mode-specific meta (batch rows, sticker
	 * fields, whatever). Extracted from class-custom-order-controller.php's
	 * submit() so the admin app's manual-order creator (which never runs
	 * through that customer-facing endpoint) can mint the same kind of
	 * record. Stays 'draft' until class-custom-order-payment.php's
	 * link_paid_custom_orders() publishes it once a linked WC order line
	 * item actually reaches 'processing' — same rule regardless of origin.
	 *
	 * $customer_id/$customer_email/$customer_name are passed through as
	 * given rather than looked up here — the customer submission path
	 * still leaves them empty at this point (filled in later from the WC
	 * order's billing details, unchanged), while the admin manual-order
	 * path already has a real customer to record immediately.
	 *
	 * @return int 0 on failure.
	 */
	public static function create_shell( string $order_type, string $title, int $customer_id, string $customer_email, string $customer_name ): int {
		$id = wp_insert_post( [
			'post_type'   => 'yp_custom_order',
			'post_status' => 'draft',
			'post_title'  => $title,
		], true );

		if ( is_wp_error( $id ) ) {
			return 0;
		}

		update_post_meta( $id, self::ORDER_TYPE, $order_type );
		update_post_meta( $id, self::ACCESS_TOKEN, wp_generate_password( 40, false ) );
		update_post_meta( $id, self::CUSTOMER_ID, $customer_id );
		update_post_meta( $id, self::CUSTOMER_EMAIL, $customer_email );
		update_post_meta( $id, self::CUSTOMER_NAME, $customer_name );

		return $id;
	}

	/** Defaults to 'label' — every CustomOrder created before Custom Stickers existed has no ORDER_TYPE meta row at all. */
	public static function get_order_type( int $post_id ): string {
		$type = get_post_meta( $post_id, self::ORDER_TYPE, true );
		return array_key_exists( $type, self::ORDER_TYPES ) ? $type : 'label';
	}

	/**
	 * Whether $customer_id may reorder $custom_order_id without paying
	 * the design fee again — published, a label order (stickers have no
	 * flat fee to skip in the first place — see class-custom-order-
	 * payment.php's find_design_fee()), owned by this customer, and far
	 * enough along the pipeline that a finished design actually exists.
	 */
	public static function is_eligible_for_fee_free_reorder( int $custom_order_id, int $customer_id ): bool {
		if ( ! $customer_id || 'publish' !== get_post_status( $custom_order_id ) ) {
			return false;
		}

		if ( 'label' !== self::get_order_type( $custom_order_id ) ) {
			return false;
		}

		$owner_id = (int) get_post_meta( $custom_order_id, self::CUSTOMER_ID, true );
		if ( $owner_id !== $customer_id ) {
			return false;
		}

		$status = (string) get_post_meta( $custom_order_id, self::STATUS, true );
		return in_array( $status, self::FEE_FREE_REORDER_STATUSES, true );
	}

	/**
	 * Which option the customer picked on the Create a Custom Label form,
	 * worded the way the admin app shows it. Nothing new is stored for
	 * this: the form's choice already leaves its own mark on every
	 * request (SOURCE_CUSTOM_ORDER_ID for a reorder, CUSTOMER_PROVIDED_
	 * DESIGN for their own file, the canvas size for a Label Designer
	 * submission), so older orders show it too.
	 *
	 * A Create Order (staff-made) request never went through the form,
	 * which only the WooCommerce order can tell — pass it when known.
	 *
	 * @return array{key:string, label:string, detail:string}|null Null for stickers/templates.
	 */
	public static function get_design_choice( int $custom_order_id, ?\WC_Order $order = null ): ?array {
		if ( 'label' !== self::get_order_type( $custom_order_id ) ) {
			return null;
		}

		$meta = static function ( string $key ) use ( $custom_order_id ) {
			return get_post_meta( $custom_order_id, $key, true );
		};

		$detail    = '';
		$source_id = (int) $meta( self::SOURCE_CUSTOM_ORDER_ID );

		if ( $source_id ) {
			$key         = 'reorder';
			$source_wc   = (int) get_post_meta( $source_id, self::WC_ORDER_ID, true );
			$source_wc_o = $source_wc && function_exists( 'wc_get_order' ) ? wc_get_order( $source_wc ) : null;
			$detail      = $source_wc_o ? sprintf( 'Same design as order #%s', $source_wc_o->get_order_number() ) : '';
		} elseif ( $meta( self::CUSTOMER_PROVIDED_DESIGN ) ) {
			$key    = 'own_design';
			$detail = 'Print their uploaded file as-is';
		} elseif ( (float) $meta( self::CANVAS_WIDTH_MM ) > 0 ) {
			$key    = 'designer';
			$detail = 'Build the print file from their canvas';
		} elseif ( $order && $order->get_meta( '_yp_manually_created' ) ) {
			$key    = 'staff';
			$detail = $meta( self::FEE_WAIVED ) ? 'Design fee waived' : '';
		} else {
			$key    = 'new_design';
			$detail = 'Design it from their notes';
		}

		return [
			'key'    => $key,
			'label'  => self::DESIGN_CHOICES[ $key ],
			'detail' => $detail,
		];
	}

	/** Labels for get_design_choice(), matching the form's own choice cards. */
	public const DESIGN_CHOICES = [
		'new_design' => 'Design something new',
		'own_design' => 'Own print-ready design',
		'reorder'    => 'Reorder a past design',
		'designer'   => 'Made in the Label Designer',
		'staff'      => 'Created in Create Order',
	];

	/**
	 * Whether a custom label request goes straight to Approved once paid,
	 * with no proof round — direct request: a customer who uploads their
	 * own print-ready file already supplied the final design. A reorder
	 * prints an already-approved design with no changes, so it skips the
	 * proof too. Custom Stickers skip it unless the customer asked for
	 * one (PROOF_REQUESTED).
	 */
	public static function skips_proof( int $custom_order_id ): bool {
		$type = self::get_order_type( $custom_order_id );
		// Stickers are always the customer's own uploaded art, so they
		// print as uploaded unless the customer asked for a proof on the
		// sticker page (direct request, defaults to no proof).
		if ( 'sticker' === $type ) {
			return ! get_post_meta( $custom_order_id, self::PROOF_REQUESTED, true );
		}
		return 'label' === $type
			&& ( (bool) get_post_meta( $custom_order_id, self::CUSTOMER_PROVIDED_DESIGN, true )
				|| (bool) get_post_meta( $custom_order_id, self::SOURCE_CUSTOM_ORDER_ID, true ) );
	}

	/**
	 * Whether this order's $25 fee was intentionally never charged (a
	 * customer-provided design, a fee-free reorder, or staff waiving it on
	 * a manually-created order) — so "no fee line item on the WooCommerce
	 * order" is never mistaken for "the fee just hasn't been paid yet"
	 * anywhere that checks for one (find_design_fee(), the admin editor,
	 * class-reorder.php's own reorder-link rendering).
	 */
	public static function is_fee_skipped( int $custom_order_id ): bool {
		return (bool) get_post_meta( $custom_order_id, self::CUSTOMER_PROVIDED_DESIGN, true )
			|| (bool) get_post_meta( $custom_order_id, self::SOURCE_CUSTOM_ORDER_ID, true )
			|| (bool) get_post_meta( $custom_order_id, self::FEE_WAIVED, true );
	}

	/**
	 * The batch rows for this order, decoded from BATCH — falling back to
	 * a single row built from the legacy SIZE_ID/MATERIAL_ID/QUANTITY/
	 * COMPOUND_STRENGTH fields for any order submitted before batching
	 * existed (which never wrote BATCH at all).
	 *
	 * @return array<int, array{size_id:int, material_id:int, quantity:int, compound_strength:string}>
	 */
	public static function get_batch_rows( int $custom_order_id ): array {
		$raw  = (string) get_post_meta( $custom_order_id, self::BATCH, true );
		$rows = $raw ? json_decode( $raw, true ) : null;

		if ( is_array( $rows ) && $rows ) {
			return $rows;
		}

		return [ [
			'size_id'           => (int) get_post_meta( $custom_order_id, self::SIZE_ID, true ),
			'material_id'       => (int) get_post_meta( $custom_order_id, self::MATERIAL_ID, true ),
			'quantity'          => (int) get_post_meta( $custom_order_id, self::QUANTITY, true ),
			'compound_strength' => (string) get_post_meta( $custom_order_id, self::COMPOUND_STRENGTH, true ),
		] ];
	}

	/**
	 * What the Custom Labels form's file check found for a row's
	 * print-ready file (print-file.js summary()), cleaned: flags and
	 * numbers only. `anyway` = the customer saw a problem and chose
	 * "Print it anyway".
	 */
	public static function sanitize_file_check( $raw ): array {
		$raw = is_array( $raw ) ? $raw : [];
		return [
			'vector'   => ! empty( $raw['vector'] ),
			'ppi'      => min( 100000, absint( $raw['ppi'] ?? 0 ) ),
			'shape_ok' => ! isset( $raw['shape_ok'] ) || ! empty( $raw['shape_ok'] ),
			'trimmed'  => ! empty( $raw['trimmed'] ),
			'marks'    => ! empty( $raw['marks'] ),
			'die_line' => ! empty( $raw['die_line'] ),
			'blank'    => ! empty( $raw['blank'] ),
			'anyway'   => ! empty( $raw['anyway'] ),
		];
	}

	/** One attachment as { id, name, url, mime }, or null when it's gone. */
	public static function file_info( int $attachment_id ): ?array {
		$url = $attachment_id ? wp_get_attachment_url( $attachment_id ) : '';
		if ( ! $url ) {
			return null;
		}
		return [
			'id'   => $attachment_id,
			'name' => wp_basename( (string) get_attached_file( $attachment_id ) ) ?: basename( $url ),
			'url'  => $url,
			'mime' => (string) get_post_mime_type( $attachment_id ),
		];
	}

	/** get_batch_rows() plus each row's print-ready file name/url (reorders bring it back). */
	public static function batch_rows_with_files( int $custom_order_id ): array {
		return array_map( static function ( $row ) {
			if ( is_array( $row ) && ! empty( $row['file_id'] ) ) {
				$file = self::file_info( (int) $row['file_id'] );
				if ( $file ) {
					$row['file'] = $file;
				} else {
					unset( $row['file_id'], $row['file_check'] );
				}
			}
			return $row;
		}, self::get_batch_rows( $custom_order_id ) );
	}

	/**
	 * The print-ready file for one Custom Labels row: the row's own file
	 * (form since 2026-12-09), else, on an older "I have my own design"
	 * order with exactly one file, that file. Null when there's no file
	 * to print from (designer-made labels, several order-wide files).
	 *
	 * @return array{id:int, name:string, url:string, mime:string, check:?array, guessed:bool}|null
	 */
	public static function row_print_file( int $custom_order_id, int $row_index ): ?array {
		if ( ! $custom_order_id ) {
			return null;
		}
		$rows = self::get_batch_rows( $custom_order_id );
		$row  = $rows[ $row_index ] ?? null;
		if ( is_array( $row ) && ! empty( $row['file_id'] ) ) {
			$file = self::file_info( (int) $row['file_id'] );
			if ( $file ) {
				return $file + [ 'check' => isset( $row['file_check'] ) ? self::sanitize_file_check( $row['file_check'] ) : null, 'guessed' => false ];
			}
		}
		if ( '1' !== (string) get_post_meta( $custom_order_id, self::CUSTOMER_PROVIDED_DESIGN, true ) ) {
			return null;
		}
		$ids = array_values( array_filter( array_map( 'absint', (array) get_post_meta( $custom_order_id, self::ARTWORK_UPLOADS, true ) ) ) );
		if ( 1 !== count( $ids ) ) {
			return null;
		}
		$file = self::file_info( $ids[0] );
		return $file ? $file + [ 'check' => null, 'guessed' => true ] : null;
	}

	public function columns( array $columns ): array {
		$result = [];

		foreach ( $columns as $key => $label ) {
			$result[ $key ] = $label;
			if ( 'title' === $key ) {
				$result['yp_order_type'] = __( 'Type', 'yeffoprint-core' );
				$result['yp_status']     = __( 'Status', 'yeffoprint-core' );
				$result['yp_customer']   = __( 'Customer', 'yeffoprint-core' );
				$result['yp_paid']       = __( 'Paid', 'yeffoprint-core' );
			}
		}

		return $result;
	}

	public function render_column( string $column, int $post_id ): void {
		switch ( $column ) {
			case 'yp_order_type':
				echo esc_html( self::ORDER_TYPES[ self::get_order_type( $post_id ) ] );
				break;

			case 'yp_status':
				$status = (string) get_post_meta( $post_id, self::STATUS, true );
				echo $status ? esc_html( self::get_status_label( $status ) ) : esc_html__( '—', 'yeffoprint-core' );

				// A change request is only "live" for the design_in_progress
				// cycle it caused — once staff upload a new proof, status
				// moves on and this note is stale, so it's never shown after
				// that even though the meta itself isn't cleared.
				if ( 'design_in_progress' === $status && get_post_meta( $post_id, self::CHANGE_REQUEST_NOTES, true ) ) {
					echo ' <strong style="color:#b32d2e;">' . esc_html__( '(changes requested)', 'yeffoprint-core' ) . '</strong>';
				}
				break;

			case 'yp_customer':
				echo esc_html( get_post_meta( $post_id, self::CUSTOMER_NAME, true ) ?: get_post_meta( $post_id, self::CUSTOMER_EMAIL, true ) );
				break;

			case 'yp_paid':
				echo 'publish' === get_post_status( $post_id ) ? '✓' : '—';
				break;
		}
	}
}
