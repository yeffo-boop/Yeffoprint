<?php
/**
 * Shared cart-item / order-item data keys.
 *
 * Batches: one batch = one WooCommerce line item, quantity = the
 * combined quantity across all its variants (PROJECT_SPEC §10, §11) —
 * a batch never splits across multiple line items. Custom design fee
 * items use only CUSTOM_ORDER_ID, linking that one line item back to
 * its yp_custom_order record (PROJECT_SPEC §13). Used by the cart/
 * custom-order REST controllers (write these into $cart_item_data),
 * the pricing/display hooks, and the order-item snapshot on checkout.
 *
 * One deliberate exception to "a batch never splits across multiple
 * line items": Custom Design's own batching (direct request — more
 * than one compound/strength/size under one custom design order) adds
 * one "labels" line item per batch row instead, since each row can have
 * its own size/material and this store's line-item model has no way to
 * represent that within a single item. All of a custom order's rows
 * (plus its fee item, when one exists) share the same CUSTOM_ORDER_ID.
 * See CUSTOM_ORDER_ROW_INDEX below.
 *
 * The Template flow (class-cart-controller.php) still never splits a
 * single batch across line items, but it needs the *same* per-add
 * uniqueness CUSTOM_ORDER_ROW_INDEX exists for below, for a different
 * reason: WC_Cart::generate_cart_id() hashes product + this data to
 * decide whether an add_to_cart() call is "the same line item" as one
 * already in the cart, and two *separate* Add to Cart submissions for
 * the same template/size/material hash identically. Found live —
 * direct report: "When I add several 'batches' of a label, it only
 * sends the first batch to the cart" — a second batch's add_to_cart()
 * call matched an already-in-cart item's hash, so WC only bumped its
 * internal quantity counter and never touched that item's VARIANTS/
 * TOTAL_QTY, silently discarding the new batch's actual data. Fixed by
 * writing a fresh `uniqid()` into $cart_item_data on every Template add
 * (inline in class-cart-controller.php, not worth its own named
 * constant here the way CUSTOM_ORDER_ROW_INDEX's value is actually
 * read back elsewhere).
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Cart_Item_Keys {

	public const TEMPLATE_ID     = 'yp_template_id';
	public const SIZE_ID         = 'yp_size_id';
	public const MATERIAL_ID     = 'yp_material_id';
	public const VARIANTS        = 'yp_variants';
	public const TOTAL_QTY       = 'yp_total_quantity';
	public const CUSTOM_ORDER_ID = 'yp_custom_order_id';

	/**
	 * Custom Stickers only. SIZE_ID above is reused as-is (it points at
	 * a yp_sticker_size post here instead of yp_size — same "every
	 * reader already branches on order type anyway" reasoning as
	 * YeffoPrint_Custom_Order_Meta::SIZE_ID); STICKER_TYPE's mere
	 * presence on a cart item is what class-cart-pricing.php uses to
	 * tell a sticker line item apart from a Template batch or a Custom
	 * Design labels item, both of which also carry TOTAL_QTY.
	 */
	public const STICKER_TYPE     = 'yp_sticker_type';
	public const SHAPE            = 'yp_shape';
	public const CUSTOM_WIDTH_IN  = 'yp_custom_width_in';
	public const CUSTOM_HEIGHT_IN = 'yp_custom_height_in';

	/** Custom Stickers from the Sticker Designer: border, corners, background, preview (YeffoPrint_Sticker_Design::sanitize()). */
	public const STICKER_DESIGN   = 'yp_sticker_design';

	/** Thank-you / packaging sticker pack: { design, pack, personal, line, handle, qr_url, logo_id } (class-sticker-packs.php). Priced per pack, not per sticker. */
	public const STICKER_PACK     = 'yp_sticker_pack';

	/** Food & pantry label: the label's food details (product, net, ingredients, allergens, maker...) (class-food-labels.php). Priced by the sticker formula like any custom-size sticker. */
	public const FOOD_LABEL       = 'yp_food_label';

	/** Car decal (printed or vinyl lettering): { kind, width_in, height_in, placement, colors, lines, font... } (class-car-decals.php). Priced by the decal formula and decal tiers, not the sticker ones. */
	public const CAR_DECAL        = 'yp_car_decal';

	/** Window decal (store hours, or a logo/lettering): { kind, width_in, height_in, side, style, lines, rows, color... } (class-window-decals.php). Priced by its own formula, no tiers. */
	public const WINDOW_DECAL     = 'yp_window_decal';

	/** Brand bundle: { uid (one per Add set to cart), piece, name, id (saved set), qty } on every line of the set (class-brand-bundles.php). The set discount counts these. */
	public const BRAND_SET        = 'yp_brand_set';

	/** Phone skin: { model, model_name, coverage, design, pattern, text } (class-phone-skins.php). Priced per skin with its own tiers, not the sticker ones. */
	public const PHONE_SKIN       = 'yp_phone_skin';

	/** Card skin: { model (chip), coverage, direction, design, pattern, text } (class-card-skins.php). Priced per skin with its own tiers, not the sticker ones. */
	public const CARD_SKIN        = 'yp_card_skin';

	/** Holographic material only: 'yes' or 'no' to a thin unprinted holo border (class-holographic-vinyl.php). */
	public const HOLO_BORDER = 'yp_holo_border';

	/** Brand Studio: the brand the customer shopped as (class-brand-studio.php); becomes _yp_brand_name on the order line. */
	public const BRAND_NAME = 'yp_brand_name';

	/**
	 * Custom Design batching only — this row's 0-based index within its
	 * order's batch. Required on every one of a batch's add_to_cart()
	 * calls, not just informational: WooCommerce's own cart-item-key
	 * hashing (WC_Cart::generate_cart_id()) treats two add_to_cart() calls
	 * with byte-identical $cart_item_data as the same line item and
	 * silently merges them (bumping only its internal quantity, never
	 * touching our own TOTAL_QTY already baked into that item's data) —
	 * a real case here, since two rows can easily share the same size/
	 * material/quantity/compound. Including the row index guarantees
	 * every row's $cart_item_data is unique.
	 */
	public const CUSTOM_ORDER_ROW_INDEX = 'yp_custom_order_row_index';

	/** Custom Design batching only — this row's compound/strength text. Display-only, carried through to the order-item snapshot; never affects pricing. */
	public const COMPOUND_STRENGTH = 'yp_compound_strength';

	/** Custom Design batching only — the web address this row's QR code points to (optional). Display-only, like COMPOUND_STRENGTH. */
	public const QR_URL = 'yp_qr_url';

	/** Custom Design batching only — this row's shared Label Fields answers, { field_id: value } (YeffoPrint_Custom_Order_Meta::label_fields()). Display-only, like COMPOUND_STRENGTH. */
	public const ROW_VALUES = 'yp_row_values';

	/**
	 * Label Designer only (own_design-mode Custom Design submission, no
	 * SIZE_ID — the customer picked their own dimensions instead of a
	 * preset yp_size post). Deliberately its own pair of constants rather
	 * than reusing Custom Stickers' CUSTOM_WIDTH_IN/CUSTOM_HEIGHT_IN
	 * above: those are inches and feed YeffoPrint_Sticker_Pricing's own
	 * separate $/sq-in engine; these are millimeters and feed
	 * YeffoPrint_Pricing_Rule::dynamic_base_price() instead — reusing the
	 * inch-named constants to hold millimeter values would be a real trap
	 * for the next reader. Presence of these two (and absence of SIZE_ID)
	 * is what class-cart-pricing.php's apply_price() uses to tell a
	 * Label Designer labels item apart from a normal Template/Custom
	 * Design one.
	 */
	public const CANVAS_WIDTH_MM  = 'yp_canvas_width_mm';
	public const CANVAS_HEIGHT_MM = 'yp_canvas_height_mm';

	/**
	 * 3D Prints only (class-print-controller.php). PRINT_ID is the
	 * yp_print record; PRINT_COLORS is the customer's pick per color
	 * choice, in slot order: [ { slot, filament_id, name, extra }, … ].
	 * PRINT_SIZE is the picked size name ('' for an item without sizes).
	 * Deliberately no TOTAL_QTY on a print item — that key is what the
	 * label bulk-discount pool sums (combined_label_quantity()), and a
	 * print's quantity is WooCommerce's own line quantity instead.
	 */
	public const PRINT_ID     = 'yp_print_id';
	public const PRINT_SIZE   = 'yp_print_size';
	public const PRINT_COLORS = 'yp_print_colors';
	// Paid lid personalization: the customer's text ('' when not added)
	// and their uploaded image's attachment ID (0 when not added).
	public const PRINT_TEXT   = 'yp_print_text';
	public const PRINT_IMAGE  = 'yp_print_image';
	// A YeffoVault's text on the front; its color is the 'name' part's pick.
	public const PRINT_FRONT_TEXT = 'yp_print_front_text';
	// The filament color each prints in: [ 'filament_id', 'name' ], or
	// null when that add-on wasn't added.
	public const PRINT_TEXT_COLOR  = 'yp_print_text_color';
	public const PRINT_IMAGE_COLOR = 'yp_print_image_color';
	// Build plate finish key (YeffoPrint_Print_Meta::PLATE_TYPES), ''
	// when the item offers no choice.
	public const PRINT_PLATE       = 'yp_print_plate';
	// The image's placement and color mode (sanitize_image_style()), or
	// null when no image was added.
	public const PRINT_IMAGE_STYLE = 'yp_print_image_style';
	// The special design picked for a YeffoVault (YeffoPrint_Vault_Designs::resolve()), or null.
	public const PRINT_DESIGN      = 'yp_print_design';
	// The photo for a YeffoVault's lid (YeffoPrint_Vault_Photo::resolve()), or null.
	public const PRINT_PHOTO       = 'yp_print_photo';
	/** What the customer typed for a YeffoScan stand: YeffoPrint_Print_Scan::clean() plus its 'kind'. */
	public const PRINT_SCAN        = 'yp_print_scan';
	/** The words, lettering and picture for a customizable line: YeffoPrint_Print_Kit::clean() plus its 'kind'. */
	public const PRINT_KIT         = 'yp_print_kit';
}
