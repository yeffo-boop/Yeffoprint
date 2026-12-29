<?php
/**
 * Cart-side WooCommerce integration: live pricing, item display, and a
 * defensive validation net.
 *
 * PROJECT_SPEC §12: "Server always recalculates/validates authoritative
 * price." Every cart calculation re-derives the price from
 * YeffoPrint_Pricing_Rule with the item's *current* size/material
 * adjustments and the batch's combined quantity — never a price cached
 * at add-to-cart time — so it stays correct even if pricing changes
 * while something sits in a cart.
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Cart_Pricing {

	private static bool $bypass_validation = false;

	/**
	 * Set immediately before, and cleared immediately after, the one
	 * internal WC()->cart->add_to_cart() call our own REST controller
	 * makes (class-cart-controller.php) — that's the only legitimate
	 * caller for a linked product, so it's the only one allowed past
	 * require_batch_data() below.
	 */
	public static function allow_next_add( bool $allow = true ): void {
		self::$bypass_validation = $allow;
	}

	public function __construct() {
		add_action( 'woocommerce_before_calculate_totals', [ $this, 'apply_price' ], 20, 1 );
		add_filter( 'woocommerce_get_item_data', [ $this, 'display_item_data' ], 10, 2 );
		add_filter( 'woocommerce_store_api_cart_item_images', [ $this, 'label_item_images' ], 10, 2 );
		add_filter( 'woocommerce_add_to_cart_validation', [ $this, 'require_batch_data' ], 10, 3 );
		// Cart and Checkout pages: a template batch links back to its
		// designer, not the bare hidden WooCommerce product page.
		add_filter( 'woocommerce_cart_item_permalink', [ $this, 'edit_permalink' ], 10, 3 );
		add_filter( 'woocommerce_get_item_data', [ $this, 'edit_link_row' ], 99, 2 );
	}

	/**
	 * The template page with ?edit=<cart item key>, which reopens that
	 * batch (every label in it) in the designer; Add to Cart there
	 * replaces the line. '' for lines that aren't a template batch.
	 *
	 * Direct report (2026-12-17): a customer couldn't get back to his
	 * grouped design from the cart page. The Cart/Checkout blocks linked
	 * the line to the template's hidden product page, and only the header
	 * cart drawer had "Edit customization".
	 */
	public static function edit_url( string $cart_item_key, array $cart_item ): string {
		$template_id = (int) ( $cart_item[ YeffoPrint_Cart_Item_Keys::TEMPLATE_ID ] ?? 0 );
		if ( ! $template_id || '' === $cart_item_key
			|| empty( $cart_item[ YeffoPrint_Cart_Item_Keys::TOTAL_QTY ] )
			|| ! empty( $cart_item[ YeffoPrint_Cart_Item_Keys::STICKER_TYPE ] )
			|| 'yp_template' !== get_post_type( $template_id ) ) {
			return '';
		}
		$permalink = get_permalink( $template_id );
		return $permalink ? add_query_arg( 'edit', rawurlencode( $cart_item_key ), $permalink ) : '';
	}

	/** @param mixed $permalink */
	public function edit_permalink( $permalink, $cart_item = [], $cart_item_key = '' ) {
		$url = is_array( $cart_item ) ? self::edit_url( (string) $cart_item_key, $cart_item ) : '';
		return '' !== $url ? $url : $permalink;
	}

	/** An "Edit customization" link as the line's last row (Cart and Checkout blocks render links in item data). */
	public function edit_link_row( array $item_data, array $cart_item ): array {
		$url = self::edit_url( (string) ( $cart_item['key'] ?? '' ), $cart_item );
		if ( '' === $url ) {
			return $item_data;
		}
		// No key: the blocks show the link alone ('name' keeps WooCommerce's
		// classic formatter from reading a missing index).
		$item_data[] = [
			'key'   => '',
			'name'  => '',
			'value' => '<a class="yp-cart-edit-link" href="' . esc_url( $url ) . '">' . esc_html__( 'Edit customization', 'yeffoprint-core' ) . '</a>',
		];
		return $item_data;
	}

	public function apply_price( \WC_Cart $cart ): void {
		if ( is_admin() && ! defined( 'DOING_AJAX' ) ) {
			return;
		}

		// Computed once per recalculation, not per item — every label
		// line item shares the same combined total (see
		// combined_label_quantity() below), so there's no reason to
		// re-sum the whole cart on every iteration of the loop. Stickers
		// get their own separate pool (docs/ARCHITECTURE.md: "a sticker
		// order never counts toward the label discount threshold or vice
		// versa").
		$label_tier_quantity   = self::combined_label_quantity( $cart );
		$sticker_tier_quantity = self::combined_sticker_quantity( $cart );

		foreach ( $cart->get_cart() as $cart_item ) {
			$unit_price = self::unit_price_for_cart_item( $cart_item, $label_tier_quantity, $sticker_tier_quantity );
			if ( null !== $unit_price ) {
				$cart_item['data']->set_price( $unit_price );
			}
		}
	}

	/**
	 * The price one unit of a cart line sells at, or null when it has no
	 * pricing of its own (left at the product's own price). Shared by
	 * apply_price() and the Meta pixel's AddToCart value
	 * (class-meta-pixel.php), so both always agree.
	 */
	public static function unit_price_for_cart_item( array $cart_item, int $label_tier_quantity, int $sticker_tier_quantity ): ?float {
		// 3D print: the size's price plus the picked colors' extra
		// charges and any lid text/image charge, per item —
		// WooCommerce's own line quantity does the rest.
		if ( ! empty( $cart_item[ YeffoPrint_Cart_Item_Keys::PRINT_ID ] ) ) {
			return YeffoPrint_Print_Meta::unit_price(
				(int) $cart_item[ YeffoPrint_Cart_Item_Keys::PRINT_ID ],
				(array) ( $cart_item[ YeffoPrint_Cart_Item_Keys::PRINT_COLORS ] ?? [] ),
				(string) ( $cart_item[ YeffoPrint_Cart_Item_Keys::PRINT_SIZE ] ?? '' ),
				(string) ( $cart_item[ YeffoPrint_Cart_Item_Keys::PRINT_TEXT ] ?? '' ),
				(int) ( $cart_item[ YeffoPrint_Cart_Item_Keys::PRINT_IMAGE ] ?? 0 ),
				(string) ( $cart_item[ YeffoPrint_Cart_Item_Keys::PRINT_PLATE ] ?? '' ),
				(string) ( $cart_item[ YeffoPrint_Cart_Item_Keys::PRINT_IMAGE_STYLE ]['mode'] ?? 'single' ),
				(string) ( $cart_item[ YeffoPrint_Cart_Item_Keys::PRINT_FRONT_TEXT ] ?? '' ),
				$cart_item[ YeffoPrint_Cart_Item_Keys::PRINT_DESIGN ] ?? null,
				$cart_item[ YeffoPrint_Cart_Item_Keys::PRINT_PHOTO ] ?? null
			);
		}

		// Checked first: a Custom Stickers line item also carries
		// CUSTOM_ORDER_ID and TOTAL_QTY, same as a Custom Design
		// labels item, but needs YeffoPrint_Sticker_Pricing's own
		// formula, not the label one below — STICKER_TYPE only ever
		// gets set on a sticker item (class-custom-sticker-
		// controller.php), so its presence is what tells the two
		// apart.
		// Thank-you / packaging sticker pack: a flat price per pack
		// (class-sticker-packs.php), checked before the sticker formula.
		if ( ! empty( $cart_item[ YeffoPrint_Cart_Item_Keys::STICKER_PACK ] ) ) {
			return YeffoPrint_Sticker_Packs::unit_price_for_cart_item( $cart_item );
		}

		if ( ! empty( $cart_item[ YeffoPrint_Cart_Item_Keys::STICKER_TYPE ] ) ) {
			$breakdown = self::calculate_sticker_for_cart_item( $cart_item, $sticker_tier_quantity );
			return null !== $breakdown ? (float) $breakdown['unit_price_after_discount'] : null;
		}

		if ( ! empty( $cart_item[ YeffoPrint_Cart_Item_Keys::CUSTOM_ORDER_ID ] ) && empty( $cart_item[ YeffoPrint_Cart_Item_Keys::TOTAL_QTY ] ) ) {
			// The flat $25 design fee line item — no batch/quantity
			// data, always priced as the fee. A Custom Order's *labels*
			// line item also carries CUSTOM_ORDER_ID (to link it back
			// to the same record) but has TOTAL_QTY too, so it falls
			// through to the normal per-unit calculation below instead.
			return (float) YeffoPrint_Pricing_Rule::get_custom_design_fee();
		}

		// Pen wrap (YeffoWraps): flat price per wrap with its own pack
		// tiers, counted on the wraps in the cart (class-pen-wraps.php).
		if ( class_exists( 'YeffoPrint_Pen_Wraps' ) && YeffoPrint_Pen_Wraps::is_wrap_item( $cart_item ) ) {
			return (float) YeffoPrint_Pen_Wraps::calculate_for_cart_item( $cart_item )['unit_price_after_discount'];
		}

		// Both a normal Template batch and a Custom Order's own labels
		// line item reach here and price identically — the formula
		// only needs size/material/quantity, never a template_id.
		$breakdown = self::calculate_for_cart_item( $cart_item, $label_tier_quantity );
		return null !== $breakdown ? (float) $breakdown['unit_price_after_discount'] : null;
	}

	/**
	 * The bulk-discount threshold a customer's whole order is measured
	 * against — direct request: "they can mix and match to meet that
	 * minimum to get a discount," so every label-bearing line item
	 * (a Template batch or a Custom Order's own labels item — both
	 * share TOTAL_QTY, regardless of which design/size/material each
	 * one is) counts toward one shared total, not just whichever single
	 * line happens to be large enough alone. The flat design-fee line
	 * item has no TOTAL_QTY and is correctly excluded by the same check
	 * calculate_for_cart_item() already uses.
	 *
	 * Takes an explicit `$cart` when the live `woocommerce_before_
	 * calculate_totals` hook already has one in hand (apply_price());
	 * falls back to `WC()->cart` for every other caller (the order-item
	 * snapshot at checkout, the pricing-preview REST endpoint before
	 * anything's even been added yet) — both are the *same* cart object
	 * within one request, this just avoids requiring every caller to
	 * thread it through by hand.
	 */
	public static function combined_label_quantity( ?\WC_Cart $cart = null, ?string $exclude_cart_item_key = null ): int {
		$cart = $cart ?? ( function_exists( 'WC' ) ? WC()->cart : null );
		if ( ! $cart ) {
			return 0;
		}

		$total = 0;
		foreach ( $cart->get_cart() as $key => $cart_item ) {
			if ( $exclude_cart_item_key && $key === $exclude_cart_item_key ) {
				continue; // The item currently being edited — its own (possibly stale) quantity would double-count against the new one a caller is about to preview.
			}

			// Stickers also carry TOTAL_QTY but have their own discount tiers.
			if ( ! empty( $cart_item[ YeffoPrint_Cart_Item_Keys::STICKER_TYPE ] ) ) {
				continue;
			}

			// Pen wraps have their own tiers and never push labels into a bigger one.
			if ( class_exists( 'YeffoPrint_Pen_Wraps' ) && YeffoPrint_Pen_Wraps::is_wrap_item( $cart_item ) ) {
				continue;
			}

			$total += (int) ( $cart_item[ YeffoPrint_Cart_Item_Keys::TOTAL_QTY ] ?? 0 );
		}

		return $total;
	}

	/** Sticker-only counterpart to combined_label_quantity() above — same reasoning, kept as a separate pool per docs/ARCHITECTURE.md. */
	public static function combined_sticker_quantity( ?\WC_Cart $cart = null, ?string $exclude_cart_item_key = null ): int {
		$cart = $cart ?? ( function_exists( 'WC' ) ? WC()->cart : null );
		if ( ! $cart ) {
			return 0;
		}

		$total = 0;
		foreach ( $cart->get_cart() as $key => $cart_item ) {
			if ( $exclude_cart_item_key && $key === $exclude_cart_item_key ) {
				continue;
			}

			if ( empty( $cart_item[ YeffoPrint_Cart_Item_Keys::STICKER_TYPE ] ) ) {
				continue;
			}

			// Sticker packs are already priced per pack, and car decals,
			// phone skins, card skins and window decals have their own prices; none count toward custom sticker tiers.
			if ( ! empty( $cart_item[ YeffoPrint_Cart_Item_Keys::STICKER_PACK ] ) || ! empty( $cart_item[ YeffoPrint_Cart_Item_Keys::CAR_DECAL ] ) || ! empty( $cart_item[ YeffoPrint_Cart_Item_Keys::PHONE_SKIN ] ) || ! empty( $cart_item[ YeffoPrint_Cart_Item_Keys::CARD_SKIN ] ) || ! empty( $cart_item[ YeffoPrint_Cart_Item_Keys::WINDOW_DECAL ] ) ) {
				continue;
			}

			// A food label's statement sticker rides along with its labels; it doesn't push them into a bigger tier.
			if ( class_exists( 'YeffoPrint_Food_Labels' ) && YeffoPrint_Food_Labels::is_statement( (array) ( $cart_item[ YeffoPrint_Cart_Item_Keys::FOOD_LABEL ] ?? [] ) ) ) {
				continue;
			}

			$total += self::sticker_count( $cart_item );
		}

		return $total;
	}

	/** Stickers on a sticker line: its quantity, or sheets × stickers per sheet for a sticker sheet. */
	public static function sticker_count( array $cart_item ): int {
		$quantity  = (int) ( $cart_item[ YeffoPrint_Cart_Item_Keys::TOTAL_QTY ] ?? 0 );
		$per_sheet = YeffoPrint_Sticker_Design::per_sheet( (array) ( $cart_item[ YeffoPrint_Cart_Item_Keys::STICKER_DESIGN ] ?? [] ) );

		return $per_sheet ? $quantity * $per_sheet : $quantity;
	}

	/**
	 * Static and stateless on purpose: callers like the order-item
	 * snapshot (class-order-item-meta.php) need this exact calculation
	 * without instantiating a second YeffoPrint_Cart_Pricing, which
	 * would re-register this class's hooks a second time (duplicating,
	 * e.g., the cart's displayed Size/Material rows).
	 *
	 * @param int|null $tier_quantity Combined cart-wide quantity to resolve
	 *   the bulk discount against; defaults to a fresh combined_label_quantity()
	 *   read (correct for a one-off caller like the checkout snapshot — see
	 *   combined_label_quantity()'s own doc for why that's safe there).
	 * @return array|null The pricing breakdown, or null if this isn't a YeffoPrint batch item.
	 */
	public static function calculate_for_cart_item( array $cart_item, ?int $tier_quantity = null ): ?array {
		if ( empty( $cart_item[ YeffoPrint_Cart_Item_Keys::TOTAL_QTY ] ) ) {
			return null;
		}

		$material_adjustment = self::adjustment( 'yp_material', (int) ( $cart_item[ YeffoPrint_Cart_Item_Keys::MATERIAL_ID ] ?? 0 ) );
		$quantity             = (int) $cart_item[ YeffoPrint_Cart_Item_Keys::TOTAL_QTY ];

		// Label Designer item: customer-entered dimensions instead of a
		// preset Size post — no size_adjustment to look up (the size cost
		// is already fully embodied in the dynamic base price below), and
		// the base itself comes from dynamic_base_price() instead of the
		// site-wide constant. Everything else (material adjustment,
		// discount tiers, quantity) is the exact same shared logic every
		// other label-bearing line item already goes through.
		$width_mm  = (float) ( $cart_item[ YeffoPrint_Cart_Item_Keys::CANVAS_WIDTH_MM ] ?? 0 );
		$height_mm = (float) ( $cart_item[ YeffoPrint_Cart_Item_Keys::CANVAS_HEIGHT_MM ] ?? 0 );

		if ( $width_mm > 0 && $height_mm > 0 ) {
			$base_price_override = YeffoPrint_Pricing_Rule::dynamic_base_price( $width_mm, $height_mm );
			return YeffoPrint_Pricing_Rule::calculate( $material_adjustment, 0.0, $quantity, $tier_quantity ?? self::combined_label_quantity(), $base_price_override );
		}

		// Pen wraps: their own price and tiers (the label tier quantity passed in doesn't apply).
		if ( class_exists( 'YeffoPrint_Pen_Wraps' ) && YeffoPrint_Pen_Wraps::is_wrap_item( $cart_item ) ) {
			return YeffoPrint_Pen_Wraps::calculate_for_cart_item( $cart_item );
		}

		$size_adjustment = self::adjustment( 'yp_size', (int) ( $cart_item[ YeffoPrint_Cart_Item_Keys::SIZE_ID ] ?? 0 ) );

		return YeffoPrint_Pricing_Rule::calculate( $material_adjustment, $size_adjustment, $quantity, $tier_quantity ?? self::combined_label_quantity() );
	}

	/** "Custom: 2.5" × 1.25"" for a cart item (or order item values) carrying the customer's own label size. */
	public static function custom_inches_label( array $values ): string {
		return sprintf(
			/* translators: 1: width in inches, 2: height in inches */
			__( 'Custom: %1$s" × %2$s"', 'yeffoprint-core' ),
			(string) (float) ( $values[ YeffoPrint_Cart_Item_Keys::CUSTOM_WIDTH_IN ] ?? 0 ),
			(string) (float) ( $values[ YeffoPrint_Cart_Item_Keys::CUSTOM_HEIGHT_IN ] ?? 0 )
		);
	}

	/**
	 * Sticker counterpart to calculate_for_cart_item() above — same
	 * "static, stateless, reusable from the order-item snapshot" reason.
	 * Returns null rather than propagating YeffoPrint_Sticker_Pricing's
	 * WP_Error on an invalid size/dimensions: apply_price() runs on
	 * every cart recalculation, including ones a customer can't see
	 * (a stale item left mid-edit), so silently leaving WC's existing
	 * price in place here is safer than surfacing an error from a hook
	 * that has no request to attach one to — the REST submission
	 * endpoint (class-custom-sticker-controller.php) is what actually
	 * validates these same inputs and reports a real error to the
	 * customer, before anything ever reaches the cart.
	 */
	public static function calculate_sticker_for_cart_item( array $cart_item, ?int $tier_quantity = null ): ?array {
		if ( empty( $cart_item[ YeffoPrint_Cart_Item_Keys::TOTAL_QTY ] ) ) {
			return null;
		}

		// Car decal: the decal formula and tiers, counted on the decals in
		// the cart (the sticker tier quantity passed in doesn't apply).
		if ( ! empty( $cart_item[ YeffoPrint_Cart_Item_Keys::CAR_DECAL ] ) && class_exists( 'YeffoPrint_Car_Decals' ) ) {
			return YeffoPrint_Car_Decals::calculate_for_cart_item( $cart_item );
		}

		// Window decal: its own size formula, no tiers.
		if ( ! empty( $cart_item[ YeffoPrint_Cart_Item_Keys::WINDOW_DECAL ] ) && class_exists( 'YeffoPrint_Window_Decals' ) ) {
			return YeffoPrint_Window_Decals::calculate_for_cart_item( $cart_item );
		}

		// Phone skin: flat price per skin by coverage, skin tiers.
		if ( ! empty( $cart_item[ YeffoPrint_Cart_Item_Keys::PHONE_SKIN ] ) && class_exists( 'YeffoPrint_Phone_Skins' ) ) {
			return YeffoPrint_Phone_Skins::calculate_for_cart_item( $cart_item );
		}

		// Card skin: flat price per skin by coverage, card skin tiers.
		if ( ! empty( $cart_item[ YeffoPrint_Cart_Item_Keys::CARD_SKIN ] ) && class_exists( 'YeffoPrint_Card_Skins' ) ) {
			return YeffoPrint_Card_Skins::calculate_for_cart_item( $cart_item );
		}

		// Sticker sheet: priced per sheet (YeffoPrint_Sticker_Pricing::calculate_sheet()).
		$design = (array) ( $cart_item[ YeffoPrint_Cart_Item_Keys::STICKER_DESIGN ] ?? [] );
		if ( 'sheet' === ( $cart_item[ YeffoPrint_Cart_Item_Keys::STICKER_TYPE ] ?? '' ) && ! empty( $design['sheet']['key'] ) ) {
			$breakdown = YeffoPrint_Sticker_Pricing::calculate_sheet(
				(string) $design['sheet']['key'],
				(int) ( $cart_item[ YeffoPrint_Cart_Item_Keys::MATERIAL_ID ] ?? 0 ),
				(int) $cart_item[ YeffoPrint_Cart_Item_Keys::TOTAL_QTY ],
				$tier_quantity ?? self::combined_sticker_quantity()
			);
			return is_wp_error( $breakdown ) ? null : $breakdown;
		}

		$breakdown = YeffoPrint_Sticker_Pricing::calculate(
			(int) ( $cart_item[ YeffoPrint_Cart_Item_Keys::SIZE_ID ] ?? 0 ),
			(float) ( $cart_item[ YeffoPrint_Cart_Item_Keys::CUSTOM_WIDTH_IN ] ?? 0 ),
			(float) ( $cart_item[ YeffoPrint_Cart_Item_Keys::CUSTOM_HEIGHT_IN ] ?? 0 ),
			(int) ( $cart_item[ YeffoPrint_Cart_Item_Keys::MATERIAL_ID ] ?? 0 ),
			(string) ( $cart_item[ YeffoPrint_Cart_Item_Keys::STICKER_TYPE ] ?? '' ),
			(string) ( $cart_item[ YeffoPrint_Cart_Item_Keys::SHAPE ] ?? '' ),
			(int) $cart_item[ YeffoPrint_Cart_Item_Keys::TOTAL_QTY ],
			$tier_quantity ?? self::combined_sticker_quantity(),
			// Food labels: their own, deeper bulk tiers (class-food-labels.php).
			! empty( $cart_item[ YeffoPrint_Cart_Item_Keys::FOOD_LABEL ] ) && class_exists( 'YeffoPrint_Food_Labels' ) ? YeffoPrint_Food_Labels::TIERS : null
		);
		if ( is_wp_error( $breakdown ) ) {
			return null;
		}

		// Food label statement sticker: the custom sticker price less its
		// own discount (Pricing screen), on top of any bulk tier.
		if ( class_exists( 'YeffoPrint_Food_Labels' ) && YeffoPrint_Food_Labels::is_statement( (array) ( $cart_item[ YeffoPrint_Cart_Item_Keys::FOOD_LABEL ] ?? [] ) ) ) {
			$pct  = YeffoPrint_Food_Labels::statement_discount();
			$unit = round( $breakdown['unit_price_after_discount'] * ( 1 - $pct / 100 ), 4 );
			$breakdown['statement_discount_pct']    = $pct;
			$breakdown['discount_per_unit']         = round( $breakdown['unit_price_before_discount'] - $unit, 4 );
			$breakdown['unit_price_after_discount'] = $unit;
			$breakdown['total']                     = round( $unit * $breakdown['quantity'], 2 );
		}

		return $breakdown;
	}

	private static function adjustment( string $post_type, int $post_id ): float {
		if ( ! $post_id ) {
			return 0.0;
		}

		$post = get_post( $post_id );
		if ( ! $post || $post_type !== $post->post_type ) {
			return 0.0;
		}

		return (float) get_post_meta( $post_id, YeffoPrint_Commerce_Record_Meta::PRICE_ADJUSTMENT, true );
	}

	/**
	 * The Cart and Checkout blocks' line-item photo for a label: the
	 * template's vial mockup, else its artwork — the same picture the
	 * cart drawer shows (class-cart-controller.php). The linked product
	 * only copies the template's featured image when the template is
	 * saved, so without this a template with just a vial mockup shows
	 * WooCommerce's gray placeholder at checkout.
	 */
	public function label_item_images( $images, array $cart_item ) {
		// Sticker Designer lines show the customer's own sticker preview.
		$design     = (array) ( $cart_item[ YeffoPrint_Cart_Item_Keys::STICKER_DESIGN ] ?? [] );
		$preview_id = (int) ( $design['preview_id'] ?? 0 );
		if ( $preview_id && ( $preview_src = wp_get_attachment_image_url( $preview_id, 'medium_large' ) ) ) {
			return [
				(object) [
					'id'        => $preview_id,
					'src'       => $preview_src,
					'thumbnail' => wp_get_attachment_image_url( $preview_id, 'woocommerce_thumbnail' ) ?: $preview_src,
					'srcset'    => (string) wp_get_attachment_image_srcset( $preview_id, 'full' ),
					'sizes'     => (string) wp_get_attachment_image_sizes( $preview_id, 'full' ),
					'name'      => get_the_title( $preview_id ),
					'alt'       => __( 'Your sticker', 'yeffoprint-core' ),
				],
			];
		}

		$template_id = (int) ( $cart_item[ YeffoPrint_Cart_Item_Keys::TEMPLATE_ID ] ?? 0 );
		if ( ! $template_id ) {
			return $images;
		}

		$attachment_id = (int) get_post_meta( $template_id, YeffoPrint_Template_Meta::VIAL_MOCKUP, true )
			?: (int) get_post_thumbnail_id( $template_id );
		$src           = $attachment_id ? wp_get_attachment_image_url( $attachment_id, 'medium_large' ) : '';
		if ( ! $src ) {
			return $images;
		}

		return [
			(object) [
				'id'        => $attachment_id,
				'src'       => $src,
				'thumbnail' => wp_get_attachment_image_url( $attachment_id, 'woocommerce_thumbnail' ) ?: $src,
				'srcset'    => (string) wp_get_attachment_image_srcset( $attachment_id, 'full' ),
				'sizes'     => (string) wp_get_attachment_image_sizes( $attachment_id, 'full' ),
				'name'      => get_the_title( $attachment_id ),
				'alt'       => get_the_title( $template_id ),
			],
		];
	}

	/**
	 * The extra rows WooCommerce shows under a cart/checkout/order line
	 * item (classic cart & checkout templates; PROJECT_SPEC §14 "key
	 * customization details"). See docs/ARCHITECTURE.md §9 for the
	 * Blocks-based Cart/Checkout caveat — this filter doesn't reach
	 * those without an additional Store API schema extension.
	 */
	public function display_item_data( array $item_data, array $cart_item ): array {
		if ( ! empty( $cart_item[ YeffoPrint_Cart_Item_Keys::PRINT_ID ] ) ) {
			// One "Base: Matte Black" row per color choice, so the
			// customer can check every pick before paying.
			if ( '' !== (string) ( $cart_item[ YeffoPrint_Cart_Item_Keys::PRINT_SIZE ] ?? '' ) ) {
				$item_data[] = [ 'key' => __( 'Size', 'yeffoprint-core' ), 'value' => (string) $cart_item[ YeffoPrint_Cart_Item_Keys::PRINT_SIZE ] ];
			}
			foreach ( (array) ( $cart_item[ YeffoPrint_Cart_Item_Keys::PRINT_COLORS ] ?? [] ) as $pick ) {
				$item_data[] = [ 'key' => (string) ( $pick['slot'] ?? '' ), 'value' => (string) ( $pick['name'] ?? '' ) ];
			}
			foreach ( YeffoPrint_Print_Meta::addon_rows( (int) $cart_item[ YeffoPrint_Cart_Item_Keys::PRINT_ID ], $cart_item ) as $row ) {
				$item_data[] = [ 'key' => $row['label'], 'value' => $row['value'] ];
			}
			$wait = YeffoPrint_Filament_Orders::cart_item_days( $cart_item );
			if ( $wait ) {
				$item_data[] = [ 'key' => __( 'Extra time', 'yeffoprint-core' ), 'value' => YeffoPrint_Filament_Orders::wait_text( $wait ) ];
			}
			return $item_data;
		}

		if ( ! empty( $cart_item[ YeffoPrint_Cart_Item_Keys::STICKER_TYPE ] ) ) {
			return $this->sticker_item_data( $item_data, $cart_item );
		}

		$custom_order_id = (int) ( $cart_item[ YeffoPrint_Cart_Item_Keys::CUSTOM_ORDER_ID ] ?? 0 );
		$is_labels_item  = $custom_order_id && ! empty( $cart_item[ YeffoPrint_Cart_Item_Keys::TOTAL_QTY ] );

		if ( $custom_order_id && ! $is_labels_item ) {
			// The flat $25 design fee line item.
			$custom_order = get_post( $custom_order_id );
			if ( $custom_order ) {
				$brand = get_post_meta( $custom_order->ID, YeffoPrint_Custom_Order_Meta::BRAND_NAME, true );
				$item_data[] = [ 'key' => __( 'Brand', 'yeffoprint-core' ), 'value' => $brand ?: '—' ];
			}
			return $item_data;
		}

		if ( empty( $cart_item[ YeffoPrint_Cart_Item_Keys::TOTAL_QTY ] ) ) {
			return $item_data;
		}

		$width_mm  = (float) ( $cart_item[ YeffoPrint_Cart_Item_Keys::CANVAS_WIDTH_MM ] ?? 0 );
		$height_mm = (float) ( $cart_item[ YeffoPrint_Cart_Item_Keys::CANVAS_HEIGHT_MM ] ?? 0 );

		if ( $width_mm > 0 && $height_mm > 0 ) {
			// Label Designer item — no preset Size post to read a title
			// from, so show the customer's own entered dimensions instead.
			$item_data[] = [
				'key'   => __( 'Size', 'yeffoprint-core' ),
				/* translators: 1: width in millimeters, 2: height in millimeters */
				'value' => sprintf( __( '%1$smm × %2$smm', 'yeffoprint-core' ), rtrim( rtrim( number_format( $width_mm, 1 ), '0' ), '.' ), rtrim( rtrim( number_format( $height_mm, 1 ), '0' ), '.' ) ),
			];
		} elseif ( ! empty( $cart_item[ YeffoPrint_Cart_Item_Keys::CUSTOM_WIDTH_IN ] ) ) {
			// Template item on a no-dimensions Size ("Custom") — show the
			// size the customer typed in (cart-controller add()).
			$item_data[] = [
				'key'   => __( 'Size', 'yeffoprint-core' ),
				'value' => self::custom_inches_label( $cart_item ),
			];
		} else {
			$size = get_post( $cart_item[ YeffoPrint_Cart_Item_Keys::SIZE_ID ] ?? 0 );
			if ( $size ) {
				$item_data[] = [ 'key' => __( 'Size', 'yeffoprint-core' ), 'value' => $size->post_title ];
			}
		}

		$material = get_post( $cart_item[ YeffoPrint_Cart_Item_Keys::MATERIAL_ID ] ?? 0 );
		if ( $material ) {
			$item_data[] = [ 'key' => __( 'Material', 'yeffoprint-core' ), 'value' => $material->post_title ];
		}

		if ( $is_labels_item ) {
			// A Custom Order's own labels: a single print run, not a
			// batch of per-variant customizations — there's no
			// field_schema/variants to render here (Architecture §2).
			$item_data[] = [
				'key'   => __( 'Quantity', 'yeffoprint-core' ),
				'value' => number_format_i18n( (int) $cart_item[ YeffoPrint_Cart_Item_Keys::TOTAL_QTY ] ),
			];
			// The row's Label Fields answers, one line each like a Template
			// label's (QR code keeps its own line just below).
			foreach ( YeffoPrint_Order_Item_Meta::custom_row_field_pairs( (array) ( $cart_item[ YeffoPrint_Cart_Item_Keys::ROW_VALUES ] ?? [] ), YeffoPrint_Custom_Order_Meta::label_fields() ) as $pair ) {
				$item_data[] = [ 'key' => $pair['label'], 'value' => esc_html( $pair['value'] ) ];
			}
			if ( ! empty( $cart_item[ YeffoPrint_Cart_Item_Keys::QR_URL ] ) ) {
				$item_data[] = [ 'key' => __( 'QR code', 'yeffoprint-core' ), 'value' => esc_html( (string) $cart_item[ YeffoPrint_Cart_Item_Keys::QR_URL ] ) ];
			}
			return $item_data;
		}

		$variants = $cart_item[ YeffoPrint_Cart_Item_Keys::VARIANTS ] ?? [];
		$item_data[] = [
			'key'   => __( 'Batch', 'yeffoprint-core' ),
			'value' => sprintf(
				/* translators: 1: number of variants, 2: total quantity */
				_n( '%1$d label variant, %2$d total', '%1$d label variants, %2$d total', count( $variants ), 'yeffoprint-core' ),
				count( $variants ),
				(int) $cart_item[ YeffoPrint_Cart_Item_Keys::TOTAL_QTY ]
			),
		];

		// The actual customization (compound, strength, brand name —
		// whatever the Template's field_schema defines) so the customer
		// can verify it on the cart/checkout review before paying, not
		// just after — matches the rows added to the order line item
		// once it's placed (class-order-item-meta.php).
		$template_id  = (int) ( $cart_item[ YeffoPrint_Cart_Item_Keys::TEMPLATE_ID ] ?? 0 );
		$field_schema = $template_id ? YeffoPrint_Field_Schema::get_with_colors( $template_id ) : [];
		$multiple     = count( $variants ) > 1;

		foreach ( $variants as $index => $variant ) {
			$summary = YeffoPrint_Field_Schema::format_variant_summary( $variant, $field_schema );
			if ( '' === $summary ) {
				continue;
			}

			$item_data[] = [
				'key'   => $multiple
					? sprintf( /* translators: %d: label number within the batch */ __( 'Label %d', 'yeffoprint-core' ), $index + 1 )
					: __( 'Customization', 'yeffoprint-core' ),
				'value' => $summary,
			];
		}

		return $item_data;
	}

	/** Cart/checkout display rows for a Custom Stickers line item — same role as the labels-item branch above, just this flow's own fields. */
	private function sticker_item_data( array $item_data, array $cart_item ): array {
		// Phone or card skin: its own rows (phone/chip, coverage, design, text); then finish and quantity.
		$phone_skin = (array) ( $cart_item[ YeffoPrint_Cart_Item_Keys::PHONE_SKIN ] ?? [] );
		$card_skin  = (array) ( $cart_item[ YeffoPrint_Cart_Item_Keys::CARD_SKIN ] ?? [] );
		if ( $phone_skin || $card_skin ) {
			$rows     = $phone_skin ? YeffoPrint_Phone_Skins::display_rows( $phone_skin ) : YeffoPrint_Card_Skins::display_rows( $card_skin );
			$material = get_post( $cart_item[ YeffoPrint_Cart_Item_Keys::MATERIAL_ID ] ?? 0 );
			if ( $material ) {
				$rows[] = [ 'key' => __( 'Finish', 'yeffoprint-core' ), 'value' => $material->post_title ];
			}
			$rows[] = [ 'key' => __( 'Quantity', 'yeffoprint-core' ), 'value' => number_format_i18n( (int) ( $cart_item[ YeffoPrint_Cart_Item_Keys::TOTAL_QTY ] ?? 0 ) ) ];
			$request_id = (int) ( $cart_item[ YeffoPrint_Cart_Item_Keys::CUSTOM_ORDER_ID ] ?? 0 );
			if ( $request_id && get_post_meta( $request_id, YeffoPrint_Custom_Order_Meta::PROOF_REQUESTED, true ) ) {
				$rows[] = [ 'key' => __( 'Proof before printing', 'yeffoprint-core' ), 'value' => __( 'Yes', 'yeffoprint-core' ) ];
			}
			return array_merge( $item_data, $rows );
		}

		// Car decal: kind, size, where it goes, lettering lines; then material and quantity.
		$decal = (array) ( $cart_item[ YeffoPrint_Cart_Item_Keys::CAR_DECAL ] ?? [] );
		if ( $decal && class_exists( 'YeffoPrint_Car_Decals' ) ) {
			$rows = YeffoPrint_Car_Decals::display_rows( $decal );
			if ( 'lettering' !== ( $decal['kind'] ?? '' ) ) {
				$material = get_post( $cart_item[ YeffoPrint_Cart_Item_Keys::MATERIAL_ID ] ?? 0 );
				if ( $material ) {
					$rows[] = [ 'key' => __( 'Material', 'yeffoprint-core' ), 'value' => $material->post_title ];
				}
				$rows[] = [ 'key' => __( 'Shape', 'yeffoprint-core' ), 'value' => YeffoPrint_Sticker_Pricing::SHAPES[ $cart_item[ YeffoPrint_Cart_Item_Keys::SHAPE ] ?? '' ] ?? '' ];
			}
			$rows[] = [ 'key' => __( 'Quantity', 'yeffoprint-core' ), 'value' => number_format_i18n( (int) ( $cart_item[ YeffoPrint_Cart_Item_Keys::TOTAL_QTY ] ?? 0 ) ) ];
			$request_id = (int) ( $cart_item[ YeffoPrint_Cart_Item_Keys::CUSTOM_ORDER_ID ] ?? 0 );
			if ( $request_id && get_post_meta( $request_id, YeffoPrint_Custom_Order_Meta::PROOF_REQUESTED, true ) ) {
				$rows[] = [ 'key' => __( 'Proof before printing', 'yeffoprint-core' ), 'value' => __( 'Yes', 'yeffoprint-core' ) ];
			}
			return array_merge( $item_data, $rows );
		}

		// Window decal: what it says, how it's made; then quantity.
		$window_decal = (array) ( $cart_item[ YeffoPrint_Cart_Item_Keys::WINDOW_DECAL ] ?? [] );
		if ( $window_decal && class_exists( 'YeffoPrint_Window_Decals' ) ) {
			$rows   = YeffoPrint_Window_Decals::display_rows( $window_decal );
			$rows[] = [ 'key' => __( 'Quantity', 'yeffoprint-core' ), 'value' => number_format_i18n( (int) ( $cart_item[ YeffoPrint_Cart_Item_Keys::TOTAL_QTY ] ?? 0 ) ) ];
			$request_id = (int) ( $cart_item[ YeffoPrint_Cart_Item_Keys::CUSTOM_ORDER_ID ] ?? 0 );
			if ( $request_id && get_post_meta( $request_id, YeffoPrint_Custom_Order_Meta::PROOF_REQUESTED, true ) ) {
				$rows[] = [ 'key' => __( 'Proof before printing', 'yeffoprint-core' ), 'value' => __( 'Yes', 'yeffoprint-core' ) ];
			}
			return array_merge( $item_data, $rows );
		}

		// Food & pantry label: what's on the label, then material, quantity and proof.
		$food = (array) ( $cart_item[ YeffoPrint_Cart_Item_Keys::FOOD_LABEL ] ?? [] );
		if ( $food ) {
			$rows     = YeffoPrint_Food_Labels::display_rows( $food );
			$material = get_post( $cart_item[ YeffoPrint_Cart_Item_Keys::MATERIAL_ID ] ?? 0 );
			if ( $material ) {
				array_splice( $rows, 1, 0, [ [ 'key' => __( 'Material', 'yeffoprint-core' ), 'value' => $material->post_title ] ] );
			}
			$rows[] = [ 'key' => __( 'Quantity', 'yeffoprint-core' ), 'value' => number_format_i18n( (int) ( $cart_item[ YeffoPrint_Cart_Item_Keys::TOTAL_QTY ] ?? 0 ) ) ];
			$request_id = (int) ( $cart_item[ YeffoPrint_Cart_Item_Keys::CUSTOM_ORDER_ID ] ?? 0 );
			if ( $request_id && get_post_meta( $request_id, YeffoPrint_Custom_Order_Meta::PROOF_REQUESTED, true ) ) {
				$rows[] = [ 'key' => __( 'Proof before printing', 'yeffoprint-core' ), 'value' => __( 'Yes', 'yeffoprint-core' ) ];
			}
			return array_merge( $item_data, $rows );
		}

		$pack = (array) ( $cart_item[ YeffoPrint_Cart_Item_Keys::STICKER_PACK ] ?? [] );
		if ( $pack ) {
			$rows     = YeffoPrint_Sticker_Packs::display_rows( $pack );
			$material = get_post( $cart_item[ YeffoPrint_Cart_Item_Keys::MATERIAL_ID ] ?? 0 );
			if ( $material ) {
				array_splice( $rows, 1, 0, [ [ 'key' => __( 'Material', 'yeffoprint-core' ), 'value' => $material->post_title ] ] );
			}
			return array_merge( $item_data, $rows );
		}

		$design = (array) ( $cart_item[ YeffoPrint_Cart_Item_Keys::STICKER_DESIGN ] ?? [] );
		if ( YeffoPrint_Sticker_Design::per_sheet( $design ) ) {
			return $this->sticker_sheet_item_data( $item_data, $cart_item, $design );
		}

		$size_id        = (int) ( $cart_item[ YeffoPrint_Cart_Item_Keys::SIZE_ID ] ?? 0 );
		$is_custom_size = $size_id && (bool) get_post_meta( $size_id, YeffoPrint_Sticker_Size_Meta::IS_CUSTOM, true );

		$item_data[] = [
			'key'   => __( 'Type', 'yeffoprint-core' ),
			'value' => YeffoPrint_Sticker_Pricing::TYPES[ $cart_item[ YeffoPrint_Cart_Item_Keys::STICKER_TYPE ] ?? '' ] ?? '—',
		];

		$item_data[] = [
			'key'   => __( 'Shape', 'yeffoprint-core' ),
			'value' => YeffoPrint_Sticker_Pricing::SHAPES[ $cart_item[ YeffoPrint_Cart_Item_Keys::SHAPE ] ?? '' ] ?? '—',
		];

		if ( $is_custom_size ) {
			$item_data[] = [
				'key'   => __( 'Size', 'yeffoprint-core' ),
				'value' => sprintf(
					/* translators: 1: width in inches, 2: height in inches */
					__( 'Custom: %1$s" × %2$s"', 'yeffoprint-core' ),
					(string) ( $cart_item[ YeffoPrint_Cart_Item_Keys::CUSTOM_WIDTH_IN ] ?? '' ),
					(string) ( $cart_item[ YeffoPrint_Cart_Item_Keys::CUSTOM_HEIGHT_IN ] ?? '' )
				),
			];
		} else {
			$size = get_post( $size_id );
			if ( $size ) {
				$item_data[] = [ 'key' => __( 'Size', 'yeffoprint-core' ), 'value' => $size->post_title ];
			}
		}

		$material = get_post( $cart_item[ YeffoPrint_Cart_Item_Keys::MATERIAL_ID ] ?? 0 );
		if ( $material ) {
			$item_data[] = [ 'key' => __( 'Material', 'yeffoprint-core' ), 'value' => $material->post_title ];
		}

		$item_data[] = [
			'key'   => __( 'Quantity', 'yeffoprint-core' ),
			'value' => number_format_i18n( (int) ( $cart_item[ YeffoPrint_Cart_Item_Keys::TOTAL_QTY ] ?? 0 ) ),
		];

		$design = (array) ( $cart_item[ YeffoPrint_Cart_Item_Keys::STICKER_DESIGN ] ?? [] );
		foreach ( YeffoPrint_Sticker_Design::display_rows( $design, (string) ( $cart_item[ YeffoPrint_Cart_Item_Keys::SHAPE ] ?? '' ), (int) ( $cart_item[ YeffoPrint_Cart_Item_Keys::MATERIAL_ID ] ?? 0 ) ) as $row ) {
			$item_data[] = $row;
		}

		$sticker_request_id = (int) ( $cart_item[ YeffoPrint_Cart_Item_Keys::CUSTOM_ORDER_ID ] ?? 0 );
		if ( $sticker_request_id && get_post_meta( $sticker_request_id, YeffoPrint_Custom_Order_Meta::PROOF_REQUESTED, true ) ) {
			$item_data[] = [ 'key' => __( 'Proof before printing', 'yeffoprint-core' ), 'value' => __( 'Yes', 'yeffoprint-core' ) ];
		}

		return $item_data;
	}

	/** Cart rows for a mixed-design sticker sheet line. */
	private function sticker_sheet_item_data( array $item_data, array $cart_item, array $design ): array {
		$sheets  = (int) ( $cart_item[ YeffoPrint_Cart_Item_Keys::TOTAL_QTY ] ?? 0 );
		$item_data[] = [ 'key' => __( 'Type', 'yeffoprint-core' ), 'value' => YeffoPrint_Sticker_Pricing::TYPES['sheet'] ];
		$material = get_post( $cart_item[ YeffoPrint_Cart_Item_Keys::MATERIAL_ID ] ?? 0 );
		if ( $material ) {
			$item_data[] = [ 'key' => __( 'Material', 'yeffoprint-core' ), 'value' => $material->post_title ];
		}
		$item_data[] = [
			'key'   => __( 'Sheets', 'yeffoprint-core' ),
			/* translators: 1: number of sheets, 2: total stickers */
			'value' => sprintf( __( '%1$s (%2$s stickers)', 'yeffoprint-core' ), number_format_i18n( $sheets ), number_format_i18n( self::sticker_count( $cart_item ) ) ),
		];
		foreach ( YeffoPrint_Sticker_Design::display_rows( $design, '', (int) ( $cart_item[ YeffoPrint_Cart_Item_Keys::MATERIAL_ID ] ?? 0 ) ) as $row ) {
			$item_data[] = $row;
		}
		$sticker_request_id = (int) ( $cart_item[ YeffoPrint_Cart_Item_Keys::CUSTOM_ORDER_ID ] ?? 0 );
		if ( $sticker_request_id && get_post_meta( $sticker_request_id, YeffoPrint_Custom_Order_Meta::PROOF_REQUESTED, true ) ) {
			$item_data[] = [ 'key' => __( 'Proof before printing', 'yeffoprint-core' ), 'value' => __( 'Yes', 'yeffoprint-core' ) ];
		}

		return $item_data;
	}

	/**
	 * Defensive net: our own REST controllers (class-cart-controller.php,
	 * class-custom-order-controller.php) are the only intended entry
	 * points for adding a linked Template product or the custom design
	 * fee product to the cart. This rejects anyone who reaches
	 * WooCommerce's native add-to-cart directly for one of these hidden
	 * products without the required batch/custom-order data —
	 * including, for the fee product, a bare add that would otherwise
	 * check out at whatever price is on the product record itself
	 * rather than the live PricingRule fee.
	 */
	public function require_batch_data( bool $passed, int $product_id, int $quantity ): bool {
		$is_linked_product = YeffoPrint_Linked_Product::get_template_id( $product_id )
			|| $product_id === YeffoPrint_Custom_Design_Fee_Product::get_existing_product_id()
			|| $product_id === YeffoPrint_Custom_Order_Labels_Product::get_existing_product_id()
			|| $product_id === YeffoPrint_Custom_Sticker_Product::get_existing_product_id()
			|| YeffoPrint_Print_Product::get_print_id( $product_id );

		if ( ! $is_linked_product || self::$bypass_validation ) {
			return $passed;
		}

		wc_add_notice( __( 'This item can only be added from its design page.', 'yeffoprint-core' ), 'error' );
		return false;
	}
}
