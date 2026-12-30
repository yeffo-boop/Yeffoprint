<?php
/**
 * Freezes a batch's structured data onto the order line item at
 * checkout — Architecture §5: order metadata must be able to
 * re-render the exact configurator state (future "Edit"/"Reorder")
 * and preserve which PricingRule version priced the order, even after
 * Templates/Sizes/Materials/pricing change later. Also handles the
 * custom design fee line item (PROJECT_SPEC §13), which just needs a
 * back-reference to its yp_custom_order record — the actual linking/
 * status-advancing happens on payment, see class-custom-order-payment.php.
 *
 * Deliberately separate, named meta keys per fact (template snapshot,
 * size snapshot, material snapshot, pricing snapshot, variants) rather
 * than one blob — PROJECT_SPEC §14: "never one opaque serialized
 * blob." `_yp_variants` is itself one JSON array because a batch's
 * variant list is inherently one repeating structured unit — same
 * reasoning already applied to field_schema in Phase 4.
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Order_Item_Meta {

	/**
	 * True only while WC is actually building the HTML variant of a
	 * transactional email (set on woocommerce_email_header, cleared on
	 * woocommerce_email_footer — WC's plain-text templates never call
	 * either, so this stays false for the whole of a plain-text send).
	 * format_customization_display() below reads this because, unlike
	 * render_customization_email_fields()'s woocommerce_email_after_
	 * order_table hook, the woocommerce_order_item_get_formatted_meta_data
	 * filter it runs on isn't handed any html-vs-plain-text context of
	 * its own.
	 */
	private bool $rendering_html_email = false;

	/**
	 * True only while WC is building the "Details for your order" email
	 * (WC_Email_Customer_Invoice) specifically — direct report: the
	 * "Labels in this batch" line (added in apply() below, meant for the
	 * order screen and other customer emails, where the per-label detail
	 * beneath it makes the count meaningful) reads as a bare, confusing
	 * line on just that one email and should be dropped there only.
	 * Set/cleared around the same `woocommerce_email_order_details`
	 * action WC's own item-table renderer is hooked to (priority 10),
	 * at priorities 5/100 so it brackets that renderer regardless of
	 * HTML vs. plain-text — unlike $rendering_html_email above,
	 * WC's plain-text templates DO fire this action.
	 */
	private bool $hiding_batch_count_line = false;

	/**
	 * True only while YeffoPrint_Admin_Order_Controller is building the
	 * admin app's own WC order drawer payload (class-admin-order-
	 * controller.php's item_payload()) — direct report, with a
	 * screenshot: that drawer's Items table showed the raw " — "-joined
	 * summary string ("Corner Finish: Rounded — Compound Name:
	 * Tesamorelin — Strength (mg or iu): 10mg — …"), the exact wall-of-
	 * text problem format_customization_display() below already solves
	 * for the classic order-edit screen and HTML emails. That method
	 * never fired here because its own is_order_edit_screen() check
	 * looks for a classic wp-admin screen id, which a REST API request
	 * never has. Static, unlike $rendering_html_email/$hiding_batch_
	 * count_line above, because the controller calling
	 * get_formatted_meta_data() has no reference to this filter's own
	 * `$this` (registered once, at bootstrap, with nothing keeping the
	 * instance around) — a class-level toggle needs no such reference.
	 */
	private static bool $rendering_admin_app_context = false;

	public static function mark_admin_app_context(): void {
		self::$rendering_admin_app_context = true;
	}

	public static function unmark_admin_app_context(): void {
		self::$rendering_admin_app_context = false;
	}

	public function __construct() {
		add_action( 'woocommerce_checkout_create_order_line_item', [ $this, 'snapshot' ], 10, 4 );
		add_filter( 'woocommerce_hidden_order_itemmeta', [ $this, 'hide_internal_keys' ] );
		add_filter( 'woocommerce_order_item_get_formatted_meta_data', [ $this, 'add_qr_download_links' ], 10, 2 );
		add_filter( 'woocommerce_order_item_get_formatted_meta_data', [ $this, 'format_customization_display' ], 10, 2 );
		add_filter( 'woocommerce_order_item_get_formatted_meta_data', [ $this, 'hide_batch_count_line_for_invoice' ], 10, 2 );
		add_action( 'admin_enqueue_scripts', [ $this, 'enqueue_order_screen_assets' ] );
		add_action( 'woocommerce_email_header', [ $this, 'mark_html_email' ] );
		add_action( 'woocommerce_email_footer', [ $this, 'unmark_html_email' ] );
		add_action( 'woocommerce_email_after_order_table', [ $this, 'render_customization_email_fields' ], 10, 4 );
		add_action( 'woocommerce_email_order_details', [ $this, 'mark_customer_invoice_email' ], 5, 4 );
		add_action( 'woocommerce_email_order_details', [ $this, 'unmark_customer_invoice_email' ], 100 );
	}

	public function mark_html_email(): void {
		$this->rendering_html_email = true;
	}

	public function unmark_html_email(): void {
		$this->rendering_html_email = false;
	}

	public function mark_customer_invoice_email( \WC_Order $order, bool $sent_to_admin, bool $plain_text, \WC_Email $email ): void {
		$this->hiding_batch_count_line = ( 'customer_invoice' === $email->id );
	}

	public function unmark_customer_invoice_email(): void {
		$this->hiding_batch_count_line = false;
	}

	/** @see $hiding_batch_count_line's own docblock above. */
	public function hide_batch_count_line_for_invoice( array $formatted_meta, \WC_Order_Item $item ): array {
		if ( ! $this->hiding_batch_count_line ) {
			return $formatted_meta;
		}

		foreach ( $formatted_meta as $key => $entry ) {
			if ( __( 'Labels in this batch', 'yeffoprint-core' ) === $entry->key ) {
				unset( $formatted_meta[ $key ] );
			}
		}

		return $formatted_meta;
	}

	public function snapshot( \WC_Order_Item_Product $item, string $cart_item_key, array $values, \WC_Order $order ): void {
		self::apply( $item, $values );
	}

	/**
	 * The actual snapshot logic — split out from snapshot() above so it's
	 * callable outside the `woocommerce_checkout_create_order_line_item`
	 * hook, which only ever fires inside `WC_Checkout::create_order()`.
	 * Never read `$cart_item_key`/`$order` to begin with, so this is a
	 * pure extraction: same behavior, just usable by code building an
	 * order directly (e.g. class-manual-order-creator.php) instead of
	 * through checkout.
	 *
	 * $tier_quantity: left null for the checkout hook (unchanged
	 * behavior — YeffoPrint_Cart_Pricing::calculate_for_cart_item()
	 * defaults it to the live cart's own combined quantity, correct
	 * there since checkout always runs against a real, fully-populated
	 * cart). A caller with no cart at all — the manual-order creator,
	 * which never touches WC()->cart — passes the combined quantity of
	 * its own batch explicitly instead, so the price snapshotted here
	 * matches the price it actually charged rather than silently
	 * defaulting to an empty/irrelevant admin session cart.
	 */
	public static function apply( \WC_Order_Item_Product $item, array $values, ?int $tier_quantity = null ): void {
		if ( ! empty( $values[ YeffoPrint_Cart_Item_Keys::PRINT_ID ] ) ) {
			self::snapshot_print( $item, $values );
			return;
		}

		$custom_order_id = (int) ( $values[ YeffoPrint_Cart_Item_Keys::CUSTOM_ORDER_ID ] ?? 0 );

		// Checked first, same reason as class-cart-pricing.php's
		// apply_price(): a sticker item also carries CUSTOM_ORDER_ID and
		// TOTAL_QTY, same shape as a Custom Design labels item, but
		// needs its own snapshot fields (type/shape/custom dimensions).
		if ( $custom_order_id && ! empty( $values[ YeffoPrint_Cart_Item_Keys::STICKER_TYPE ] ) ) {
			self::snapshot_custom_sticker( $item, $custom_order_id, $values, $tier_quantity );
			return;
		}

		if ( $custom_order_id && empty( $values[ YeffoPrint_Cart_Item_Keys::TOTAL_QTY ] ) ) {
			self::snapshot_custom_order_fee( $item, $custom_order_id );
			return;
		}

		if ( empty( $values[ YeffoPrint_Cart_Item_Keys::TOTAL_QTY ] ) ) {
			return;
		}

		$size_id     = (int) ( $values[ YeffoPrint_Cart_Item_Keys::SIZE_ID ] ?? 0 );
		$material_id = (int) ( $values[ YeffoPrint_Cart_Item_Keys::MATERIAL_ID ] ?? 0 );
		$quantity    = (int) $values[ YeffoPrint_Cart_Item_Keys::TOTAL_QTY ];
		$pricing     = YeffoPrint_Cart_Pricing::calculate_for_cart_item( $values, $tier_quantity );
		$template_id = (int) ( $values[ YeffoPrint_Cart_Item_Keys::TEMPLATE_ID ] ?? 0 );

		// Branches on TEMPLATE_ID alone, not "has a custom_order_id" —
		// direct report, with a screenshot: a manually-created Custom
		// Design order with "Requires proof approval" left unchecked
		// (class-manual-order-creator.php, custom_order_id stays 0 for
		// that group) fell through to the Template/variants branch below
		// instead, which has no field_schema for a Custom Design row —
		// count(variants) is 0, and the Compound/Strength the staff typed
		// in never made it onto the order at all. TEMPLATE_ID is only
		// ever set by an actual Template flow (class-cart-controller.php's
		// customer-facing add-to-cart, or class-manual-order-creator.php's
		// own add_template_row()), both of which always pass a real,
		// validated, nonzero template_id — so its mere absence already
		// fully identifies "this is a Custom Order's own labels row,"
		// with or without a linked proof-approval shell.
		if ( ! $template_id ) {
			// A Custom Order's own labels: same Size/Material/pricing
			// snapshot shape as a Template batch, but there's no
			// template/field_schema/variants behind it (Architecture §2).
			// row_index/compound_strength are only ever present for a
			// batched Custom Design order (one cart item per row) — see
			// class-cart-item-keys.php's own doc comment for why a batch
			// splits across multiple line items here specifically.
			$row_index         = (int) ( $values[ YeffoPrint_Cart_Item_Keys::CUSTOM_ORDER_ROW_INDEX ] ?? 0 );
			$compound_strength = (string) ( $values[ YeffoPrint_Cart_Item_Keys::COMPOUND_STRENGTH ] ?? '' );
			$canvas_width_mm   = (float) ( $values[ YeffoPrint_Cart_Item_Keys::CANVAS_WIDTH_MM ] ?? 0 );
			$canvas_height_mm  = (float) ( $values[ YeffoPrint_Cart_Item_Keys::CANVAS_HEIGHT_MM ] ?? 0 );
			self::snapshot_custom_order_labels( $item, $custom_order_id, $size_id, $material_id, $quantity, $pricing, $row_index, $compound_strength, $canvas_width_mm, $canvas_height_mm );
			$row_values = (array) ( $values[ YeffoPrint_Cart_Item_Keys::ROW_VALUES ] ?? [] );
			if ( $row_values ) {
				self::write_custom_row_fields( $item, $row_values, YeffoPrint_Field_Schema::for_size( YeffoPrint_Custom_Order_Meta::label_fields(), $size_id ) );
			}
			$qr_url = (string) ( $values[ YeffoPrint_Cart_Item_Keys::QR_URL ] ?? '' );
			if ( '' !== $qr_url ) {
				$item->add_meta_data( '_yp_qr_url_snapshot', $qr_url, true );
				$item->add_meta_data( __( 'QR code', 'yeffoprint-core' ), $qr_url, true );
			}
			// Custom Design row on a no-dimensions Size ("Custom"): show
			// the size the customer typed instead of just "Custom"
			// (unique add_meta_data replaces the Size row just written).
			if ( ! empty( $values[ YeffoPrint_Cart_Item_Keys::CUSTOM_WIDTH_IN ] ) ) {
				$item->add_meta_data( '_yp_custom_width_in', (float) $values[ YeffoPrint_Cart_Item_Keys::CUSTOM_WIDTH_IN ], true );
				$item->add_meta_data( '_yp_custom_height_in', (float) ( $values[ YeffoPrint_Cart_Item_Keys::CUSTOM_HEIGHT_IN ] ?? 0 ), true );
				$item->add_meta_data( __( 'Size', 'yeffoprint-core' ), YeffoPrint_Cart_Pricing::custom_inches_label( $values ), true );
			}
			return;
		}

		$variants     = (array) ( $values[ YeffoPrint_Cart_Item_Keys::VARIANTS ] ?? [] );
		$field_schema = $template_id ? YeffoPrint_Field_Schema::get_with_colors( $template_id ) : [];

		if ( $custom_order_id ) {
			// Only ever set here for a manually-created Template order
			// with proof approval requested — an ordinary checkout-driven
			// Template batch never has one. Same _yp_custom_order_id key
			// link_paid_custom_orders() already scans every line item for,
			// generically, regardless of product — no new linking code
			// needed for this to work.
			$item->add_meta_data( '_yp_custom_order_id', $custom_order_id, true );
		}

		$item->add_meta_data( '_yp_template_snapshot', wp_json_encode( [
			'id'           => $template_id,
			'title'        => $template_id ? get_the_title( $template_id ) : '',
			'field_schema' => $field_schema,
		] ), true );

		$item->add_meta_data( '_yp_size_snapshot', wp_json_encode( self::record_snapshot( $size_id ) ), true );
		$item->add_meta_data( '_yp_material_snapshot', wp_json_encode( self::record_snapshot( $material_id ) ), true );
		$item->add_meta_data( '_yp_variants', wp_json_encode( $variants ), true );
		$item->add_meta_data( '_yp_batch_quantity', $quantity, true );
		$item->add_meta_data( '_yp_pricing_snapshot', wp_json_encode( $pricing ), true );

		// Human-readable rows for the admin order screen / customer
		// emails, alongside the machine-readable snapshots above.
		$has_custom_size = ! empty( $values[ YeffoPrint_Cart_Item_Keys::CUSTOM_WIDTH_IN ] );
		if ( $has_custom_size ) {
			$item->add_meta_data( '_yp_custom_width_in', (float) $values[ YeffoPrint_Cart_Item_Keys::CUSTOM_WIDTH_IN ], true );
			$item->add_meta_data( '_yp_custom_height_in', (float) ( $values[ YeffoPrint_Cart_Item_Keys::CUSTOM_HEIGHT_IN ] ?? 0 ), true );
		}
		$item->add_meta_data(
			__( 'Size', 'yeffoprint-core' ),
			$has_custom_size ? YeffoPrint_Cart_Pricing::custom_inches_label( $values ) : ( $size_id ? get_the_title( $size_id ) : '—' ),
			true
		);
		$item->add_meta_data( __( 'Material', 'yeffoprint-core' ), $material_id ? get_the_title( $material_id ) : '—', true );
		$item->add_meta_data( __( 'Labels in this batch', 'yeffoprint-core' ), count( $variants ), true );

		self::add_variant_rows( $item, $variants, $field_schema );
	}

	private static function snapshot_custom_order_labels( \WC_Order_Item_Product $item, int $custom_order_id, int $size_id, int $material_id, int $quantity, ?array $pricing, int $row_index = 0, string $compound_strength = '', float $canvas_width_mm = 0, float $canvas_height_mm = 0 ): void {
		$item->add_meta_data( '_yp_custom_order_id', $custom_order_id, true );
		$item->add_meta_data( '_yp_size_snapshot', wp_json_encode( self::record_snapshot( $size_id ) ), true );
		$item->add_meta_data( '_yp_material_snapshot', wp_json_encode( self::record_snapshot( $material_id ) ), true );
		$item->add_meta_data( '_yp_batch_quantity', $quantity, true );
		$item->add_meta_data( '_yp_pricing_snapshot', wp_json_encode( $pricing ), true );
		// Batching-only fields — a pre-batching order's single labels item
		// still gets row_index 0 and an empty compound_strength, harmlessly.
		$item->add_meta_data( '_yp_batch_row_index', $row_index, true );
		$item->add_meta_data( '_yp_compound_strength_snapshot', $compound_strength, true );

		// Label Designer only — no SIZE_ID at all (see class-cart-item-
		// keys.php's own doc on CANVAS_WIDTH_MM/CANVAS_HEIGHT_MM), so the
		// "Size" row shows the customer's own entered dimensions instead
		// of "—".
		$has_canvas_dimensions = $canvas_width_mm > 0 && $canvas_height_mm > 0;
		if ( $has_canvas_dimensions ) {
			$item->add_meta_data( '_yp_canvas_width_mm', $canvas_width_mm, true );
			$item->add_meta_data( '_yp_canvas_height_mm', $canvas_height_mm, true );
		}

		$item->add_meta_data(
			__( 'Size', 'yeffoprint-core' ),
			$has_canvas_dimensions
				/* translators: 1: width in millimeters, 2: height in millimeters */
				? sprintf( __( '%1$smm × %2$smm', 'yeffoprint-core' ), rtrim( rtrim( number_format( $canvas_width_mm, 1 ), '0' ), '.' ), rtrim( rtrim( number_format( $canvas_height_mm, 1 ), '0' ), '.' ) )
				: ( $size_id ? get_the_title( $size_id ) : '—' ),
			true
		);
		$item->add_meta_data( __( 'Material', 'yeffoprint-core' ), $material_id ? get_the_title( $material_id ) : '—', true );
		$item->add_meta_data( __( 'Quantity', 'yeffoprint-core' ), $quantity, true );
		if ( '' !== $compound_strength ) {
			$item->add_meta_data( __( 'Compound/Strength', 'yeffoprint-core' ), $compound_strength, true );
		}
	}

	/**
	 * A Custom Labels row's Label Fields answers, as readable pairs —
	 * every filled-in field except QR code, which keeps its own "QR code"
	 * row (with download links on the order screen).
	 *
	 * @return array<int, array{label:string, value:string}>
	 */
	public static function custom_row_field_pairs( array $values, array $fields ): array {
		$pairs = [];
		foreach ( $fields as $field ) {
			$value = trim( (string) ( $values[ $field['id'] ] ?? '' ) );
			if ( '' === $value || 'qr_code' === ( $field['type'] ?? '' ) || 'color_choice' === ( $field['type'] ?? '' ) ) {
				continue;
			}
			$pairs[] = [ 'label' => (string) $field['label'], 'value' => YeffoPrint_Field_Schema::display_value( $field, $value ) ];
		}
		return $pairs;
	}

	/**
	 * Freezes a Custom Labels row's Label Fields answers onto its order
	 * line: the answers and the fields as they were at checkout (hidden),
	 * plus one readable row per answer (Compound Name, Strength, Batch
	 * Number, Expiration Date, …) in place of the single Compound/
	 * Strength row. Also used after a label change request, which may
	 * have changed any of them.
	 */
	public static function write_custom_row_fields( \WC_Order_Item_Product $item, array $values, array $fields ): void {
		$old_fields = json_decode( (string) $item->get_meta( '_yp_row_fields' ), true );
		foreach ( is_array( $old_fields ) ? $old_fields : [] as $field ) {
			$item->delete_meta_data( (string) ( $field['label'] ?? '' ) );
		}
		$item->delete_meta_data( __( 'Compound/Strength', 'yeffoprint-core' ) );

		$item->update_meta_data( '_yp_row_values', wp_json_encode( $values ) );
		$item->update_meta_data( '_yp_row_fields', wp_json_encode( $fields ) );

		foreach ( self::custom_row_field_pairs( $values, $fields ) as $pair ) {
			$item->add_meta_data( $pair['label'], $pair['value'], true );
		}
	}

	/**
	 * Takes a Custom Labels row's own details off a line that "Change
	 * template" is moving onto a design, before the batch's details are
	 * written. Size, material, price, quantity and brand stay, and so
	 * does a link to a proof request.
	 */
	public static function clear_custom_row( \WC_Order_Item_Product $item ): void {
		$fields = json_decode( (string) $item->get_meta( '_yp_row_fields' ), true );
		foreach ( is_array( $fields ) ? $fields : [] as $field ) {
			$item->delete_meta_data( (string) ( $field['label'] ?? '' ) );
		}
		foreach ( [
			'_yp_row_fields',
			'_yp_row_values',
			'_yp_batch_row_index',
			'_yp_compound_strength_snapshot',
			'_yp_qr_url_snapshot',
			__( 'Compound/Strength', 'yeffoprint-core' ),
			__( 'Quantity', 'yeffoprint-core' ),
			__( 'QR code', 'yeffoprint-core' ),
		] as $key ) {
			$item->delete_meta_data( $key );
		}
		if ( ! (int) $item->get_meta( '_yp_custom_order_id' ) ) {
			$item->delete_meta_data( '_yp_custom_order_id' );
		}
		$item->update_meta_data( __( 'Labels in this batch', 'yeffoprint-core' ), 1 );
	}

	/**
	 * A 3D print line: the item and every color pick frozen as JSON (so
	 * a later rename or price change never rewrites a past order), plus
	 * one readable "Part: Color" row each (plus any lid text/image) for
	 * the order screen and emails — the exact list production prints from.
	 */
	private static function snapshot_print( \WC_Order_Item_Product $item, array $values ): void {
		$print_id = (int) $values[ YeffoPrint_Cart_Item_Keys::PRINT_ID ];
		$picks    = (array) ( $values[ YeffoPrint_Cart_Item_Keys::PRINT_COLORS ] ?? [] );
		$size     = (string) ( $values[ YeffoPrint_Cart_Item_Keys::PRINT_SIZE ] ?? '' );

		// Extra charges as priced right now (same live read as the cart's
		// own price), not whatever they were when it was added.
		foreach ( $picks as &$pick ) {
			$pick['extra'] = ! empty( $values[ YeffoPrint_Cart_Item_Keys::PRINT_DESIGN ] ) ? 0.0 : (float) get_post_meta( (int) ( $pick['filament_id'] ?? 0 ), YeffoPrint_Print_Meta::EXTRA_CHARGE, true );
		}
		unset( $pick );

		$text     = (string) ( $values[ YeffoPrint_Cart_Item_Keys::PRINT_TEXT ] ?? '' );
		$front    = (string) ( $values[ YeffoPrint_Cart_Item_Keys::PRINT_FRONT_TEXT ] ?? '' );
		$image_id = (int) ( $values[ YeffoPrint_Cart_Item_Keys::PRINT_IMAGE ] ?? 0 );
		$addons   = YeffoPrint_Print_Meta::get_addons( $print_id );
		$plate    = (string) ( $values[ YeffoPrint_Cart_Item_Keys::PRINT_PLATE ] ?? '' );
		$style    = $image_id && isset( $values[ YeffoPrint_Cart_Item_Keys::PRINT_IMAGE_STYLE ] ) ? YeffoPrint_Print_Meta::sanitize_image_style( $values[ YeffoPrint_Cart_Item_Keys::PRINT_IMAGE_STYLE ] ) : null;
		$vault    = YeffoPrint_Print_Vault::settings( $print_id );
		$bins     = (bool) YeffoPrint_Print_Bins::settings( $print_id );
		$scan     = $values[ YeffoPrint_Cart_Item_Keys::PRINT_SCAN ] ?? null;
		$kit      = $values[ YeffoPrint_Cart_Item_Keys::PRINT_KIT ] ?? null;
		$design   = $values[ YeffoPrint_Cart_Item_Keys::PRINT_DESIGN ] ?? null;
		$photo    = $values[ YeffoPrint_Cart_Item_Keys::PRINT_PHOTO ] ?? null;

		$text_color  = $values[ YeffoPrint_Cart_Item_Keys::PRINT_TEXT_COLOR ] ?? null;
		$image_color = $values[ YeffoPrint_Cart_Item_Keys::PRINT_IMAGE_COLOR ] ?? null;
		$print_file = YeffoPrint_Print_Covers::file_key( $print_id, $size );
		if ( $vault || $bins || $scan || $kit || '' !== $print_file ) {
			// The order's print file is colored from these.
			$with_hex = static function ( $pick ) {
				if ( is_array( $pick ) ) {
					$filament = get_post( (int) ( $pick['filament_id'] ?? 0 ) );
					if ( $filament ) {
						$filament         = YeffoPrint_Print_Meta::filament_data( $filament );
						$pick['hex']      = $filament['hex'];
						$pick['material'] = $filament['material'];
					}
				}
				return $pick;
			};
			$picks       = array_map( $with_hex, $picks );
			$text_color  = $with_hex( $text_color );
			$image_color = $with_hex( $image_color );
		}

		$item->add_meta_data( '_yp_print_snapshot', wp_json_encode( [
			'id'          => $print_id,
			'title'       => get_the_title( $print_id ),
			'base_price'  => YeffoPrint_Print_Meta::price_for_size( $print_id, $size ),
			'unit_price'  => YeffoPrint_Print_Meta::unit_price( $print_id, $picks, $size, $text, $image_id, $plate, $style['mode'] ?? 'single', $front, $design, $photo ),
			'size'        => $size,
			'vault'       => $vault['style'] ?? '',
			'bins'        => $bins,
			// A YeffoScan stand's words and links (class-print-scan.php).
			'scan'        => $scan,
			// A customizable piece's words and picture (class-print-kit.php).
			'kit'         => $kit,
			// A fixed print file (class-print-covers.php), '' for any other item.
			'print_file'  => $print_file,
			'plate'       => $plate,
			'plate_price' => YeffoPrint_Print_Meta::plate_price( $print_id, $plate ),
			'shipping'    => YeffoPrint_Print_Meta::get_shipping( $print_id ),
			'colors'      => array_values( $picks ),
			'text'        => $text,
			'text_price'  => '' !== $text ? $addons['text_price'] : 0,
			'text_color'  => $text_color,
			'front_text'  => $front,
			// A special design (class-vault-designs.php) with today's price; null for the customer's own colors.
			'design'      => $design ? array_merge( $design, [ 'price' => YeffoPrint_Vault_Designs::price( $design ) ] ) : null,
			// A photo lid (class-vault-photo.php) with today's price.
			'photo'       => YeffoPrint_Vault_Photo::snapshot( $photo ),
			'image_id'    => $image_id,
			'image_url'   => $image_id ? (string) wp_get_attachment_url( $image_id ) : '',
			'image_price' => $image_id && ! $design ? $addons['image_price'] : 0,
			'image_color' => $image_color,
			'image_style' => $style,
			'image_multi_price' => ! $design && $style && 'match' === $style['mode'] ? $addons['image_multi_price'] : 0,
		] ), true );

		if ( '' !== $size ) {
			$item->add_meta_data( __( 'Size', 'yeffoprint-core' ), $size, true );
		}

		foreach ( $picks as $pick ) {
			$label = (string) ( $pick['name'] ?? '' );
			if ( ! empty( $pick['extra'] ) && (float) $pick['extra'] > 0 ) {
				$label .= ' (+' . html_entity_decode( wp_strip_all_tags( wc_price( (float) $pick['extra'] ) ) ) . ')';
			}
			$item->add_meta_data( (string) ( $pick['slot'] ?? __( 'Color', 'yeffoprint-core' ) ), $label, true );
		}

		// "Lid text" / "Lid image" rows. The image row holds the upload's
		// full URL so production can open it from the order screen.
		foreach ( YeffoPrint_Print_Meta::addon_rows( $print_id, $values ) as $row ) {
			$item->add_meta_data( $row['label'], '' !== $row['url'] ? $row['url'] : $row['value'], true );
		}

		YeffoPrint_Filament_Orders::freeze( $item, $values );
	}

	/** Custom Stickers' own line item — same shape as snapshot_custom_order_labels() above, this flow's own fields (type/shape/size, including the custom-dimensions tier) instead. */
	private static function snapshot_custom_sticker( \WC_Order_Item_Product $item, int $custom_order_id, array $values, ?int $tier_quantity = null ): void {
		$size_id           = (int) ( $values[ YeffoPrint_Cart_Item_Keys::SIZE_ID ] ?? 0 );
		$material_id       = (int) ( $values[ YeffoPrint_Cart_Item_Keys::MATERIAL_ID ] ?? 0 );
		$sticker_type      = (string) ( $values[ YeffoPrint_Cart_Item_Keys::STICKER_TYPE ] ?? '' );
		$shape             = (string) ( $values[ YeffoPrint_Cart_Item_Keys::SHAPE ] ?? '' );
		$custom_width_in   = (float) ( $values[ YeffoPrint_Cart_Item_Keys::CUSTOM_WIDTH_IN ] ?? 0 );
		$custom_height_in  = (float) ( $values[ YeffoPrint_Cart_Item_Keys::CUSTOM_HEIGHT_IN ] ?? 0 );
		$quantity          = (int) ( $values[ YeffoPrint_Cart_Item_Keys::TOTAL_QTY ] ?? 0 );
		$is_custom_size    = $size_id && (bool) get_post_meta( $size_id, YeffoPrint_Sticker_Size_Meta::IS_CUSTOM, true );
		$pack              = (array) ( $values[ YeffoPrint_Cart_Item_Keys::STICKER_PACK ] ?? [] );
		$pricing           = $pack
			? YeffoPrint_Sticker_Packs::pricing_snapshot( $values )
			: YeffoPrint_Cart_Pricing::calculate_sticker_for_cart_item( $values, $tier_quantity );

		$item->add_meta_data( '_yp_custom_order_id', $custom_order_id, true );
		$item->add_meta_data( '_yp_size_snapshot', wp_json_encode( self::record_snapshot( $size_id ) ), true );
		$item->add_meta_data( '_yp_material_snapshot', wp_json_encode( self::record_snapshot( $material_id ) ), true );
		$item->add_meta_data( '_yp_sticker_type', $sticker_type, true );
		$item->add_meta_data( '_yp_shape', $shape, true );
		$sheet_design      = (array) ( $values[ YeffoPrint_Cart_Item_Keys::STICKER_DESIGN ] ?? [] );
		$per_sheet         = YeffoPrint_Sticker_Design::per_sheet( $sheet_design );
		// Sticker sheet: the batch count is every sticker (for "120 labels · 225 stickers"); sheets are kept too.
		$item->add_meta_data( '_yp_batch_quantity', $per_sheet ? $quantity * $per_sheet : $quantity, true );
		$item->add_meta_data( '_yp_pricing_snapshot', wp_json_encode( $pricing ), true );

		if ( $per_sheet ) {
			$item->add_meta_data( '_yp_sheet_count', $quantity, true );
			$item->add_meta_data( __( 'Type', 'yeffoprint-core' ), YeffoPrint_Sticker_Pricing::TYPES['sheet'], true );
			$item->add_meta_data( __( 'Material', 'yeffoprint-core' ), $material_id ? get_the_title( $material_id ) : '—', true );
			/* translators: 1: number of sheets, 2: total stickers */
			$item->add_meta_data( __( 'Sheets', 'yeffoprint-core' ), sprintf( __( '%1$s (%2$s stickers)', 'yeffoprint-core' ), $quantity, $quantity * $per_sheet ), true );
			$item->add_meta_data( YeffoPrint_Sticker_Design::ITEM_META, wp_json_encode( $sheet_design ), true );
			foreach ( YeffoPrint_Sticker_Design::display_rows( $sheet_design, '', $material_id ) as $row ) {
				$item->add_meta_data( $row['key'], $row['value'], true );
			}
			if ( ! empty( $sheet_design['preview_id'] ) ) {
				$item->add_meta_data( YeffoPrint_Sticker_Design::ITEM_PREVIEW_META, (int) $sheet_design['preview_id'], true );
				$url = YeffoPrint_Sticker_Design::preview_url( $sheet_design );
				if ( $url ) {
					$item->add_meta_data( __( 'Sticker preview', 'yeffoprint-core' ), $url, true );
				}
			}
			if ( get_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::PROOF_REQUESTED, true ) ) {
				$item->add_meta_data( __( 'Proof before printing', 'yeffoprint-core' ), __( 'Yes', 'yeffoprint-core' ), true );
			}
			return;
		}

		// Food & pantry label: what's on the label (product, net, ingredients, allergens, maker, dates).
		$food = (array) ( $values[ YeffoPrint_Cart_Item_Keys::FOOD_LABEL ] ?? [] );
		if ( $food ) {
			$item->add_meta_data( YeffoPrint_Food_Labels::ITEM_META, wp_json_encode( $food ), true );
			foreach ( YeffoPrint_Food_Labels::display_rows( $food ) as $row ) {
				$item->add_meta_data( $row['key'], $row['value'], true );
			}
		}

		// Car decal: printed or vinyl lettering, size, where it goes, the lettering lines.
		$decal = (array) ( $values[ YeffoPrint_Cart_Item_Keys::CAR_DECAL ] ?? [] );
		if ( $decal && class_exists( 'YeffoPrint_Car_Decals' ) ) {
			$item->add_meta_data( YeffoPrint_Car_Decals::ITEM_META, wp_json_encode( $decal ), true );
			foreach ( YeffoPrint_Car_Decals::display_rows( $decal ) as $row ) {
				$item->add_meta_data( $row['key'], $row['value'], true );
			}
		}
		$is_lettering = 'lettering' === ( $decal['kind'] ?? '' );

		// Window decal: store hours or lettering, size, side of the glass, text, colors.
		$window_decal = (array) ( $values[ YeffoPrint_Cart_Item_Keys::WINDOW_DECAL ] ?? [] );
		if ( $window_decal && class_exists( 'YeffoPrint_Window_Decals' ) ) {
			$item->add_meta_data( YeffoPrint_Window_Decals::ITEM_META, wp_json_encode( $window_decal ), true );
			foreach ( YeffoPrint_Window_Decals::display_rows( $window_decal ) as $row ) {
				$item->add_meta_data( $row['key'], $row['value'], true );
			}
			$is_lettering = true;
		}

		// Phone skin: phone, coverage, design, text.
		$skin = (array) ( $values[ YeffoPrint_Cart_Item_Keys::PHONE_SKIN ] ?? [] );
		if ( $skin && class_exists( 'YeffoPrint_Phone_Skins' ) ) {
			$item->add_meta_data( YeffoPrint_Phone_Skins::ITEM_META, wp_json_encode( $skin ), true );
			foreach ( YeffoPrint_Phone_Skins::display_rows( $skin ) as $row ) {
				$item->add_meta_data( $row['key'], $row['value'], true );
			}
		}

		// Card skin: chip, coverage, direction, design, text.
		$card_skin = (array) ( $values[ YeffoPrint_Cart_Item_Keys::CARD_SKIN ] ?? [] );
		if ( $card_skin && class_exists( 'YeffoPrint_Card_Skins' ) ) {
			$item->add_meta_data( YeffoPrint_Card_Skins::ITEM_META, wp_json_encode( $card_skin ), true );
			foreach ( YeffoPrint_Card_Skins::display_rows( $card_skin ) as $row ) {
				$item->add_meta_data( $row['key'], $row['value'], true );
			}
		}

		// Thank-you / packaging sticker pack: its own readable rows (design, pack, text, QR link).
		if ( $pack ) {
			$item->add_meta_data( YeffoPrint_Sticker_Packs::ITEM_META, wp_json_encode( $pack ), true );
			foreach ( YeffoPrint_Sticker_Packs::display_rows( $pack ) as $row ) {
				$item->add_meta_data( $row['key'], $row['value'], true );
			}
		}

		// Lettering is cut from solid vinyl, and skins are cut to the phone: no die-cut type or shape to show.
		if ( ! $is_lettering && ! $skin ) {
			$item->add_meta_data( __( 'Type', 'yeffoprint-core' ), YeffoPrint_Sticker_Pricing::TYPES[ $sticker_type ] ?? '—', true );
			$item->add_meta_data( __( 'Shape', 'yeffoprint-core' ), YeffoPrint_Sticker_Pricing::SHAPES[ $shape ] ?? '—', true );
		}
		$item->add_meta_data(
			__( 'Size', 'yeffoprint-core' ),
			$is_custom_size
				? sprintf( /* translators: 1: width in inches, 2: height in inches */ __( 'Custom: %1$s" × %2$s"', 'yeffoprint-core' ), $custom_width_in, $custom_height_in )
				: ( $size_id ? get_the_title( $size_id ) : '—' ),
			true
		);
		$item->add_meta_data( __( 'Material', 'yeffoprint-core' ), $material_id ? get_the_title( $material_id ) : '—', true );
		$item->add_meta_data( __( 'Quantity', 'yeffoprint-core' ), $quantity, true );

		// Sticker Designer choices + its preview picture (with cut line).
		$design = (array) ( $values[ YeffoPrint_Cart_Item_Keys::STICKER_DESIGN ] ?? [] );
		if ( $design ) {
			$item->add_meta_data( YeffoPrint_Sticker_Design::ITEM_META, wp_json_encode( $design ), true );
			foreach ( $is_lettering || $skin ? [] : YeffoPrint_Sticker_Design::display_rows( $design, $shape, $material_id ) as $row ) {
				$item->add_meta_data( $row['key'], $row['value'], true );
			}
			if ( ! empty( $design['preview_id'] ) ) {
				$item->add_meta_data( YeffoPrint_Sticker_Design::ITEM_PREVIEW_META, (int) $design['preview_id'], true );
				$url = YeffoPrint_Sticker_Design::preview_url( $design );
				if ( $url ) {
					$item->add_meta_data( __( 'Sticker preview', 'yeffoprint-core' ), $url, true );
				}
			}
		}

		// Only shown when the customer asked for one; stickers otherwise print as uploaded.
		$sticker_request_id = (int) ( $values[ YeffoPrint_Cart_Item_Keys::CUSTOM_ORDER_ID ] ?? 0 );
		if ( $sticker_request_id && get_post_meta( $sticker_request_id, YeffoPrint_Custom_Order_Meta::PROOF_REQUESTED, true ) ) {
			$item->add_meta_data( __( 'Proof before printing', 'yeffoprint-core' ), __( 'Yes', 'yeffoprint-core' ), true );
		}
	}

	/**
	 * The actual per-label customization (compound, strength, brand
	 * name — whatever the Template's field_schema defines) was
	 * previously only stored in the hidden _yp_variants JSON, invisible
	 * on the order screen and in customer emails even though it's the
	 * one thing staff actually need to know what to print.
	 */
	/**
	 * Rewrites the readable "Customization"/"Label N (qty M)" rows after
	 * a batch's _yp_variants changed on a placed order (label change
	 * requests, class-order-label-changes.php). Quantities never change
	 * there, so the row names stay the same and are simply replaced.
	 */
	public static function rewrite_variant_rows( \WC_Order_Item_Product $item, array $variants, array $field_schema ): void {
		$item->delete_meta_data( __( 'Customization', 'yeffoprint-core' ) );
		foreach ( $variants as $index => $variant ) {
			$item->delete_meta_data( sprintf(
				/* translators: 1: label number within the batch, 2: that label's own quantity */
				__( 'Label %1$d (qty %2$d)', 'yeffoprint-core' ),
				$index + 1,
				(int) ( $variant['quantity'] ?? 0 )
			) );
		}
		self::add_variant_rows( $item, $variants, $field_schema );
	}

	private static function add_variant_rows( \WC_Order_Item_Product $item, array $variants, array $field_schema ): void {
		$multiple = count( $variants ) > 1;

		foreach ( $variants as $index => $variant ) {
			$summary = YeffoPrint_Field_Schema::format_variant_summary( $variant, $field_schema );
			if ( '' === $summary ) {
				continue;
			}

			$row_label = $multiple
				? sprintf(
					/* translators: 1: label number within the batch, 2: that label's own quantity */
					__( 'Label %1$d (qty %2$d)', 'yeffoprint-core' ),
					$index + 1,
					(int) ( $variant['quantity'] ?? 0 )
				)
				: __( 'Customization', 'yeffoprint-core' );

			$item->add_meta_data( $row_label, $summary, true );
		}
	}

	private static function snapshot_custom_order_fee( \WC_Order_Item_Product $item, int $custom_order_id ): void {
		$item->add_meta_data( '_yp_custom_order_id', $custom_order_id, true );
		$item->add_meta_data( __( 'Custom Design Request', 'yeffoprint-core' ), $custom_order_id ? get_the_title( $custom_order_id ) : '—', true );
	}

	public static function record_snapshot( int $post_id ): array {
		if ( ! $post_id ) {
			return [];
		}

		return [
			'id'               => $post_id,
			'name'             => get_the_title( $post_id ),
			'price_adjustment' => (float) get_post_meta( $post_id, YeffoPrint_Commerce_Record_Meta::PRICE_ADJUSTMENT, true ),
		];
	}

	/**
	 * Admin-only: appends a "Download PNG / PDF" row per qr_code field
	 * that has a value on this order item, so staff producing the order
	 * can pull a print-ready file straight from the order screen
	 * (direct request: "so I don't need to use a 3rd party site")
	 * instead of retyping the URL into some other QR generator.
	 *
	 * Reuses the same public /qr REST endpoint the configurator's live
	 * preview already calls (class-qr-controller.php) — QR rendering is
	 * a pure function of the text, so there's no order-specific
	 * generation logic to duplicate here, just a link built from data
	 * already on the item. Reads field types from the order's own
	 * frozen `_yp_template_snapshot.field_schema`, not the Template's
	 * current (possibly since-edited) schema — same "what was actually
	 * purchased" snapshot principle as pricing/size/material above.
	 */
	public function add_qr_download_links( array $formatted_meta, \WC_Order_Item $item ): array {
		// Direct report: the new admin app's order page showed the QR
		// URL as a plain link to the customer's site, with no download —
		// its REST request never matches is_order_edit_screen().
		if ( ! $this->is_order_edit_screen() && ! self::$rendering_admin_app_context ) {
			return $formatted_meta;
		}

		// Custom Labels form row: one optional QR URL, already shown as
		// its own "QR code" row — add the download links to that row.
		$custom_qr_url = (string) $item->get_meta( '_yp_qr_url_snapshot' );
		if ( '' !== $custom_qr_url ) {
			foreach ( $formatted_meta as $entry ) {
				if ( __( 'QR code', 'yeffoprint-core' ) === $entry->key ) {
					$entry->display_value = self::qr_download_html( $custom_qr_url, $item );
				}
			}
			return $formatted_meta;
		}

		$batch = $this->get_batch_data( $item );
		if ( ! $batch ) {
			return $formatted_meta;
		}

		$qr_fields = array_filter( $batch['field_schema'], static function ( $field ) {
			return 'qr_code' === ( $field['type'] ?? '' );
		} );

		if ( ! $qr_fields ) {
			return $formatted_meta;
		}

		$multiple = count( $batch['variants'] ) > 1;
		$suffix   = 0;

		foreach ( $batch['variants'] as $index => $variant ) {
			foreach ( $qr_fields as $field ) {
				$url = trim( (string) ( $variant['values'][ $field['id'] ] ?? '' ) );
				if ( '' === $url ) {
					continue;
				}

				$label = $multiple
					? sprintf(
						/* translators: 1: field label, 2: label number within the batch */
						__( '%1$s (Label %2$d)', 'yeffoprint-core' ),
						$field['label'],
						$index + 1
					)
					: $field['label'];

				$suffix++;
				$entry               = new \stdClass();
				$entry->key          = '_yp_qr_download_' . $suffix;
				$entry->value        = $url;
				$entry->display_key  = $label;
				$entry->display_value = self::qr_download_html( $url, $item );

				$formatted_meta[ 'yp_qr_' . $suffix ] = $entry;
			}
		}

		return $formatted_meta;
	}

	/** "<url> — Download PNG / Download PDF" for the order screen. */
	private static function qr_download_html( string $url, \WC_Order_Item $item ): string {
		// Long links download as our short one, the same code Production view
		// and Print runs print. Finished orders only reuse one already made.
		$order = $item->get_order();
		$print = $order instanceof \WC_Order && class_exists( 'YeffoPrint_Short_Links' )
			? YeffoPrint_Short_Links::for_print( $order, $url, sprintf( /* translators: 1: item name, 2: order number */ __( '%1$s · Order %2$s', 'yeffoprint-core' ), mb_substr( $item->get_name(), 0, 35 ), $order->get_order_number() ), $order->has_status( [ 'processing', 'in-production' ] ) )
			: $url;
		$png_url = add_query_arg( [ 'text' => rawurlencode( $print ), 'format' => 'png', 'download' => 1 ], rest_url( 'yeffoprint-core/v1/qr' ) );
		$pdf_url = add_query_arg( [ 'text' => rawurlencode( $print ), 'format' => 'pdf', 'download' => 1 ], rest_url( 'yeffoprint-core/v1/qr' ) );

		// A COA the customer uploaded (class-coa-links.php): link the file itself too.
		$coa = class_exists( 'YeffoPrint_Coa_Links' ) ? YeffoPrint_Coa_Links::for_qr_url( $url ) : null;

		return sprintf(
			'%s &mdash; <a href="%s">%s</a> / <a href="%s">%s</a>%s',
			esc_html( $url ) . ( $print !== $url && ! $coa ? ' <small>' . esc_html( sprintf( /* translators: %s: short link */ __( '(prints as %s)', 'yeffoprint-core' ), $print ) ) . '</small>' : '' ),
			esc_url( $png_url ),
			esc_html__( 'Download PNG', 'yeffoprint-core' ),
			esc_url( $pdf_url ),
			esc_html__( 'Download PDF', 'yeffoprint-core' ),
			$coa ? ' &mdash; <a href="' . esc_url( $coa['url'] ) . '" target="_blank" rel="noopener">' . esc_html( sprintf( /* translators: %s: file name */ __( 'COA: %s', 'yeffoprint-core' ), $coa['name'] ) ) . '</a>' : ''
		);
	}

	/**
	 * Reformats the "Customization"/"Label N (qty M)" row(s) add_variant_
	 * rows() adds — direct report: crammed into one meta value ("Compound
	 * Name: X — Strength: Y — Color: Z — …"), that row is unreadable on
	 * the order screen, exactly the field-by-field detail staff most need
	 * clear when producing labels.
	 *
	 * Deliberately doesn't touch the *stored* meta value (still the
	 * plain " — "-joined string add_variant_rows() wrote) — only
	 * display_value, only on this one screen. That value is also what
	 * plain-text customer emails and the migration plugin's export both
	 * read verbatim; reformatting it as HTML would leave literal markup
	 * showing in both. Rebuilding the list from the item's own
	 * `_yp_variants`/`_yp_template_snapshot` (the same source
	 * add_qr_download_links() above already reads) instead of parsing
	 * the joined string back apart also sidesteps a real ambiguity a
	 * regex split would hit: nothing stops a field's own value from
	 * containing " — " or ": " itself.
	 *
	 * In an HTML email, the row is dropped instead of reformatted — WC
	 * core's own email-order-items.php runs display_value through
	 * wp_kses() with a whitelist of only <br>/<span>(no attrs)/<a>, so
	 * nothing built here would survive it anyway. The real replacement
	 * is rendered separately, unconstrained, by
	 * render_customization_email_fields() below.
	 */
	public function format_customization_display( array $formatted_meta, \WC_Order_Item $item ): array {
		$is_order_screen = $this->is_order_edit_screen();
		$is_html_email   = $this->rendering_html_email;
		$is_admin_app    = self::$rendering_admin_app_context;

		if ( ! $is_order_screen && ! $is_html_email && ! $is_admin_app ) {
			return $formatted_meta;
		}

		$batch = $this->get_batch_data( $item );
		if ( ! $batch ) {
			return $formatted_meta;
		}

		$multiple = count( $batch['variants'] ) > 1;

		foreach ( $batch['variants'] as $index => $variant ) {
			// Same label add_variant_rows() computed when it originally
			// wrote this meta row — matching on it (rather than a new,
			// separately-tracked key) finds the right entry without
			// needing to change what gets stored.
			$row_label = $multiple
				? sprintf(
					/* translators: 1: label number within the batch, 2: that label's own quantity */
					__( 'Label %1$d (qty %2$d)', 'yeffoprint-core' ),
					$index + 1,
					(int) ( $variant['quantity'] ?? 0 )
				)
				: __( 'Customization', 'yeffoprint-core' );

			foreach ( $formatted_meta as $key => $entry ) {
				if ( $entry->key !== $row_label ) {
					continue;
				}

				if ( $is_html_email ) {
					unset( $formatted_meta[ $key ] );
				} else {
					$html = $this->variant_fields_html( $variant, $batch['field_schema'] );
					if ( '' !== $html ) {
						$entry->display_value = $html;
					}
				}
				break;
			}
		}

		return $formatted_meta;
	}

	/**
	 * The HTML-email counterpart of format_customization_display() above
	 * — same "Customization"/"Label N (qty M)" field-by-field detail, but
	 * printed as fresh, richly-styled markup straight into the email
	 * template rather than through WC's wp_kses()-constrained meta-row
	 * pipeline. Uses the same woocommerce_email_after_order_table hook
	 * class-order-tracking.php's "Track your order" button already relies
	 * on for exactly this reason. Skipped for plain-text (the joined-
	 * string meta row format_customization_display() leaves untouched
	 * there is still what shows, unchanged on purpose).
	 */
	public function render_customization_email_fields( \WC_Order $order, bool $sent_to_admin, bool $plain_text, \WC_Email $email ): void {
		if ( $plain_text ) {
			return;
		}

		foreach ( $order->get_items() as $item ) {
			if ( ! $item instanceof \WC_Order_Item_Product ) {
				continue;
			}

			$html = $this->variant_fields_email_html( $item );
			if ( '' !== $html ) {
				echo $html; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- built entirely from esc_html()'d pieces, see variant_field_pairs().
			}
		}
	}

	/** email-styles.php's .yp-email-fields* rules — same visual language as its .yp-email-callout, table-based for Outlook. */
	private function variant_fields_email_html( \WC_Order_Item_Product $item ): string {
		$batch = $this->get_batch_data( $item );
		if ( ! $batch ) {
			return '';
		}

		$multiple = count( $batch['variants'] ) > 1;
		$sections = '';

		foreach ( $batch['variants'] as $index => $variant ) {
			$rows = $this->variant_fields_email_rows( $variant, $batch['field_schema'] );
			if ( '' === $rows ) {
				continue;
			}

			$heading = $multiple
				? sprintf(
					/* translators: 1: label number within the batch, 2: that label's own quantity */
					__( 'Label %1$d (qty %2$d)', 'yeffoprint-core' ),
					$index + 1,
					(int) ( $variant['quantity'] ?? 0 )
				)
				: __( 'Customization', 'yeffoprint-core' );

			$sections .= sprintf(
				'<tr><td class="yp-email-fields-box"><span class="yp-email-fields-heading">%s</span><table class="yp-email-fields-rows" cellspacing="0" cellpadding="0" width="100%%">%s</table></td></tr>',
				esc_html( $heading ),
				$rows
			);
		}

		if ( '' === $sections ) {
			return '';
		}

		return '<table class="yp-email-fields" cellspacing="0" cellpadding="0" width="100%">' . $sections . '</table>';
	}

	private function variant_fields_email_rows( array $variant, array $field_schema ): string {
		$rows = array_map(
			static function ( array $pair ): string {
				return sprintf(
					'<tr><td class="yp-email-field-label">%s</td><td class="yp-email-field-value">%s%s</td></tr>',
					esc_html( $pair['label'] ),
					self::color_swatch_html( $pair, 'yp-email-color-swatch' ),
					esc_html( $pair['value'] )
				);
			},
			$this->variant_field_pairs( $variant, $field_schema )
		);

		return implode( '', $rows );
	}

	/** One row per field, label above value — see format_customization_display() above for why this is built from the variant/field_schema directly rather than reformatting the joined summary string. */
	private function variant_fields_html( array $variant, array $field_schema ): string {
		$rows = array_map(
			static function ( array $pair ): string {
				return sprintf(
					'<div class="yp-order-field"><span class="yp-order-field__label">%s</span><span class="yp-order-field__value">%s%s</span></div>',
					esc_html( $pair['label'] ),
					self::color_swatch_html( $pair, 'yp-order-field__swatch' ),
					esc_html( $pair['value'] )
				);
			},
			$this->variant_field_pairs( $variant, $field_schema )
		);

		return $rows ? '<div class="yp-order-fields">' . implode( '', $rows ) . '</div>' : '';
	}

	/**
	 * A small colored square before a `color`-type field's own hex value
	 * — direct report: staff/customers could read "#2F6FED" but not see
	 * what it actually looks like without pasting it somewhere else.
	 * Same class-plus-inline-background-color technique email-header.php's
	 * own wordmark dots (`.yp-dot`) already use for exactly this reason:
	 * a per-value color can't live in a static stylesheet rule, only the
	 * swatch's static size/shape can.
	 *
	 * Re-validates the hex format here (class-field-schema.php's own
	 * `sanitize_hex_color()` already guarantees this at save time) since
	 * this value is about to go straight into a `style` attribute.
	 */
	private static function color_swatch_html( array $pair, string $class ): string {
		$hex = (string) ( $pair['hex'] ?? '' );
		if ( ! in_array( $pair['type'], [ 'color', 'color_choice' ], true ) || ! preg_match( '/^#([0-9a-f]{3}|[0-9a-f]{6})$/i', $hex ) ) {
			return '';
		}

		return sprintf(
			'<span class="%s" style="background-color:%s;"></span>',
			esc_attr( $class ),
			esc_attr( $hex )
		);
	}

	/** @return array<int, array{label:string, value:string, type:string}> Non-empty fields only, in field_schema order — shared by variant_fields_html() (admin div markup) and variant_fields_email_rows() (email table markup) above. */
	private function variant_field_pairs( array $variant, array $field_schema ): array {
		$values = (array) ( $variant['values'] ?? [] );
		$pairs  = [];

		foreach ( $field_schema as $field ) {
			$value = trim( (string) ( $values[ $field['id'] ] ?? '' ) );
			if ( '' === $value ) {
				continue;
			}

			$pairs[] = [
				'label' => (string) ( $field['label'] ?? '' ),
				'value' => YeffoPrint_Field_Schema::display_value( $field, $value ),
				'type'  => (string) ( $field['type'] ?? '' ),
				// The raw stored value — a color_choice shows its color
				// name as the value, but the swatch still needs the hex.
				'hex'   => $value,
			];
		}

		return $pairs;
	}

	/**
	 * Decodes the _yp_variants/_yp_template_snapshot pair a Template-flow
	 * batch line item carries — shared by add_qr_download_links(),
	 * format_customization_display(), and variant_fields_email_html()
	 * above, all three of which need the same "is this a batch item, and
	 * if so what are its variants/field_schema" answer.
	 *
	 * @return array{variants: array, field_schema: array}|null Null if
	 *   this item isn't a Template-flow batch item at all, or its data
	 *   doesn't decode.
	 */
	private function get_batch_data( \WC_Order_Item $item ): ?array {
		$variants_json = $item->get_meta( '_yp_variants' );
		$snapshot_json = $item->get_meta( '_yp_template_snapshot' );
		if ( ! $variants_json || ! $snapshot_json ) {
			return null;
		}

		$variants     = json_decode( $variants_json, true );
		$snapshot     = json_decode( $snapshot_json, true );
		$field_schema = is_array( $snapshot['field_schema'] ?? null ) ? $snapshot['field_schema'] : [];

		if ( ! is_array( $variants ) || ! $field_schema ) {
			return null;
		}

		return [
			'variants'     => $variants,
			'field_schema' => $field_schema,
		];
	}

	/** admin.css's .yp-order-field* rules above — order-edit screen only, same screen-id check as is_order_edit_screen(). */
	public function enqueue_order_screen_assets( string $hook ): void {
		if ( ! in_array( $hook, [ 'post.php', 'woocommerce_page_wc-orders' ], true ) ) {
			return;
		}

		$screen = function_exists( 'get_current_screen' ) ? get_current_screen() : null;
		if ( ! $screen || ! in_array( $screen->id, [ 'shop_order', 'woocommerce_page_wc-orders' ], true ) ) {
			return;
		}

		wp_enqueue_style(
			'yeffoprint-core-admin',
			YEFFOPRINT_CORE_URL . 'assets/admin/admin.css',
			[],
			yeffoprint_core_asset_version( 'assets/admin/admin.css' )
		);
	}

	/**
	 * `is_admin()` alone isn't "staff looking at the order screen" — it's
	 * also true for admin-post.php/admin-ajax.php requests, which is
	 * exactly how a manual order-status change (the "Update" button on
	 * this same Edit Order screen) or the "Resend order emails" bulk
	 * action actually fire WooCommerce's transactional emails. Gating on
	 * plain `is_admin()` meant those staff-only download links — meant
	 * only for the order screen's own meta box — were leaking straight
	 * into the customer's real order email whenever the email happened
	 * to be triggered from inside wp-admin, while staying correctly
	 * hidden for the same status change made from checkout or the
	 * Venmo/Zelle payment webhook. Scoping to the actual order-edit
	 * screen id (classic `shop_order`, HPOS `woocommerce_page_wc-orders`)
	 * closes that gap: the orders *list* screen (where the resend bulk
	 * action runs) has a different screen id, so it no longer matches.
	 */
	private function is_order_edit_screen(): bool {
		if ( ! is_admin() || ! function_exists( 'get_current_screen' ) ) {
			return false;
		}

		$screen = get_current_screen();

		return $screen && in_array( $screen->id, [ 'shop_order', 'woocommerce_page_wc-orders' ], true );
	}

	public function hide_internal_keys( array $hidden ): array {
		return array_merge( $hidden, [
			'_yp_template_snapshot',
			'_yp_size_snapshot',
			'_yp_material_snapshot',
			'_yp_variants',
			'_yp_batch_quantity',
			'_yp_pricing_snapshot',
			'_yp_custom_order_id',
			'_yp_sticker_type',
			'_yp_shape',
			'_yp_sticker_design',
			'_yp_sticker_preview_id',
			'_yp_sticker_pack',
			'_yp_food_label',
			'_yp_batch_row_index',
			'_yp_compound_strength_snapshot',
			'_yp_qr_url_snapshot',
			'_yp_row_values',
			'_yp_row_fields',
			'_yp_print_snapshot',
			YeffoPrint_Filament_Orders::WAIT,
			YeffoPrint_Filament_Orders::PRINTED,
			YeffoPrint_Filament_Orders::PRINTED . '_round',
			YeffoPrint_Print_Jobs::STARTED,
			YeffoPrint_Vault_Photo::PROOF_META,
		] );
	}
}
