<?php
/**
 * Cart endpoints: add a batch, fetch the drawer's contents, and fetch
 * one cart item's batch data back out for "Edit customization"
 * (PROJECT_SPEC §14).
 *
 * Every field submitted here is re-validated against the Template's
 * actual field_schema/compatible sizes & materials — the same rule
 * that governs pricing (PROJECT_SPEC §12) applies to the customization
 * data itself: the client's copy is never trusted as-is.
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Cart_Controller {

	private const NAMESPACE = 'yeffoprint-core/v1';

	public function __construct() {
		add_action( 'rest_api_init', [ $this, 'register_routes' ] );
	}

	public function register_routes(): void {
		register_rest_route( self::NAMESPACE, '/cart/add', [
			'methods'             => \WP_REST_Server::CREATABLE,
			'callback'            => [ $this, 'add' ],
			'permission_callback' => [ 'YeffoPrint_Rest_Security', 'guest_or_nonced_write' ],
		] );

		// Cart drawer "Boxing these up?" offer: adds matching Vial Box
		// stickers for a label line already in the cart.
		register_rest_route( self::NAMESPACE, '/cart/add-box', [
			'methods'             => \WP_REST_Server::CREATABLE,
			'callback'            => [ $this, 'add_box' ],
			'permission_callback' => [ 'YeffoPrint_Rest_Security', 'guest_or_nonced_write' ],
		] );

		register_rest_route( self::NAMESPACE, '/cart/box-preview/(?P<key>[a-zA-Z0-9]+)', [
			'methods'             => \WP_REST_Server::READABLE,
			'callback'            => [ $this, 'box_preview' ],
			'permission_callback' => '__return_true',
		] );

		register_rest_route( self::NAMESPACE, '/cart/drawer', [
			'methods'             => \WP_REST_Server::READABLE,
			'callback'            => [ $this, 'drawer' ],
			'permission_callback' => '__return_true',
		] );

		register_rest_route( self::NAMESPACE, '/cart/item/(?P<key>[a-zA-Z0-9]+)', [
			'methods'             => \WP_REST_Server::READABLE,
			'callback'            => [ $this, 'get_item' ],
			'permission_callback' => '__return_true',
		] );
	}

	/**
	 * REST requests don't run WooCommerce's normal frontend bootstrap,
	 * so the session/cart need to be initialized explicitly. Standard
	 * WooCommerce technique for cart manipulation outside a full page
	 * load (wc_load_cart() has been available since WC 3.6).
	 */
	private function ensure_cart_loaded(): void {
		if ( function_exists( 'wc_load_cart' ) ) {
			wc_load_cart();
		}

		// wc_load_cart() only creates an empty cart object on a REST
		// request; the saved cart is read from the session lazily, on the
		// first get_cart(). add_to_cart() never calls get_cart(), so an
		// add made first was later overwritten when calculate_totals()
		// loaded the saved cart: every item after the first vanished.
		// Loading it here, before anything reads or changes the cart,
		// keeps what's already in it.
		if ( function_exists( 'WC' ) && WC()->cart ) {
			WC()->cart->get_cart();
		}
	}

	/**
	 * Explicit rather than relying on exactly when WC internally
	 * recalculates — cheap and idempotent, and it's what actually runs
	 * our price-override hook (class-cart-pricing.php), so calling it
	 * right before reading any price/total guarantees they're current.
	 */
	private function recalculate(): void {
		if ( function_exists( 'WC' ) && WC()->cart ) {
			WC()->cart->calculate_totals();
		}
	}

	public function add( \WP_REST_Request $request ) {
		$this->ensure_cart_loaded();

		if ( ! function_exists( 'WC' ) || ! WC()->cart ) {
			return new \WP_Error( 'yeffoprint_cart_unavailable', __( 'The cart is not available right now.', 'yeffoprint-core' ), [ 'status' => 503 ] );
		}

		$template_id = absint( $request->get_param( 'template_id' ) );
		$template    = get_post( $template_id );

		if ( ! $template || 'yp_template' !== $template->post_type || 'publish' !== $template->post_status || ! YeffoPrint_Customer_Template::can_access( $template->ID ) ) {
			return new \WP_Error( 'yeffoprint_invalid_template', __( 'This design is not available.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}

		// YeffoWraps is Coming soon until Jeff opens it (class-pen-wraps.php).
		if ( class_exists( 'YeffoPrint_Pen_Wraps' ) && ! YeffoPrint_Pen_Wraps::can_order() && YeffoPrint_Pen_Wraps::is_wrap_template( $template_id ) ) {
			return new \WP_Error( 'yeffoprint_wraps_soon', __( 'Pen wraps are coming soon.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}

		$product_id = YeffoPrint_Linked_Product::get_linked_product_id( $template_id );
		if ( ! $product_id ) {
			return new \WP_Error( 'yeffoprint_no_product', __( 'This design is not orderable yet.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}

		$compatible_sizes     = array_map( 'absint', (array) get_post_meta( $template_id, YeffoPrint_Template_Meta::COMPATIBLE_SIZES, true ) );
		$compatible_materials = array_map( 'absint', (array) get_post_meta( $template_id, YeffoPrint_Template_Meta::COMPATIBLE_MATERIALS, true ) );

		$size_id = absint( $request->get_param( 'size_id' ) );
		if ( $compatible_sizes && ! in_array( $size_id, $compatible_sizes, true ) ) {
			return new \WP_Error( 'yeffoprint_invalid_size', __( 'Please choose a valid size.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}

		// A Size with no print dimensions (e.g. "Custom") means the
		// customer types their own label size (configurator.js). Kept in
		// inches on the same keys Custom Stickers use; for a Template
		// item they're display-only (pricing still uses the Size's flat
		// adjustment — the inch keys only feed sticker pricing).
		$custom_width_in  = 0.0;
		$custom_height_in = 0.0;
		if ( $size_id && ! YeffoPrint_Commerce_Record_Meta::size_has_dimensions( $size_id ) ) {
			$custom_width_in  = round( (float) $request->get_param( 'custom_width_in' ), 2 );
			$custom_height_in = round( (float) $request->get_param( 'custom_height_in' ), 2 );
			if ( $custom_width_in < 0.25 || $custom_width_in > 24 || $custom_height_in < 0.25 || $custom_height_in > 24 ) {
				return new \WP_Error( 'yeffoprint_custom_size_required', __( 'Enter your label’s width and height in inches (between 0.25 and 24).', 'yeffoprint-core' ), [ 'status' => 400 ] );
			}
		}

		$material_id = absint( $request->get_param( 'material_id' ) );
		if ( $compatible_materials && ! in_array( $material_id, $compatible_materials, true ) ) {
			return new \WP_Error( 'yeffoprint_invalid_material', __( 'Please choose a valid material.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}

		if ( $material_id && ! (bool) get_post_meta( $material_id, YeffoPrint_Commerce_Record_Meta::IN_STOCK, true ) ) {
			return new \WP_Error( 'yeffoprint_material_out_of_stock', __( 'That material is currently out of stock. Please choose a different one.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}

		$raw_variants = $request->get_param( 'variants' );
		$variants     = YeffoPrint_Field_Schema::sanitize_variants( $raw_variants, YeffoPrint_Field_Schema::for_size( YeffoPrint_Field_Schema::get_with_colors( $template_id ), $size_id ) );
		if ( is_wp_error( $variants ) ) {
			return $variants;
		}

		$total_quantity = array_sum( array_column( $variants, 'quantity' ) );

		// Root cause found (diagnostic logging below confirmed the server
		// always received/summed every batch row correctly — the loss
		// happened after that): WC_Cart::generate_cart_id() hashes
		// product + size + material + variants to decide whether an add
		// is "the same line item" as something already in the cart. When
		// a customer adds a second batch for the same template/size/
		// material, WC_Cart::add_to_cart() (class-wc-cart.php) treats a
		// hash match as "already in cart" and *only* bumps its own
		// internal quantity counter — it never touches the VARIANTS/
		// TOTAL_QTY meta this site actually displays and prices from. The
		// result: every new batch after the first silently vanished into
		// an invisible counter nobody reads, while the cart kept showing
		// whatever the very first add's data was. Same mechanism, same
		// fix already in place for Custom Design's own batch rows —
		// CUSTOM_ORDER_ROW_INDEX's own docblock (class-cart-item-keys.php)
		// — this class's docblock claimed the Template flow didn't need
		// it since a batch is "one call, never split," which is true but
		// beside the point: two *separate* Add to Cart clicks for the
		// same template/size/material are still two separate calls that
		// can hash identically. A `uniqid()` per add guarantees every
		// fresh submission gets its own line item; editing an existing
		// batch still goes through the explicit edit_key remove-then-add
		// path below, untouched by this.
		$cart_item_data = [
			YeffoPrint_Cart_Item_Keys::TEMPLATE_ID => $template_id,
			YeffoPrint_Cart_Item_Keys::SIZE_ID     => $size_id,
			YeffoPrint_Cart_Item_Keys::MATERIAL_ID => $material_id,
			YeffoPrint_Cart_Item_Keys::VARIANTS    => $variants,
			YeffoPrint_Cart_Item_Keys::TOTAL_QTY   => $total_quantity,
			'yp_unique_add'                        => uniqid( '', true ),
		];

		$holo_border = YeffoPrint_Holographic_Vinyl::border_choice( $request->get_param( 'holo_border' ), $material_id );
		if ( '' !== $holo_border ) {
			$cart_item_data[ YeffoPrint_Cart_Item_Keys::HOLO_BORDER ] = $holo_border;
		}

		// Brand Studio: "Showing as <brand>" on the template page.
		$brand_name = class_exists( 'YeffoPrint_Brand_Studio' ) ? YeffoPrint_Brand_Studio::name_for_request( sanitize_key( (string) $request->get_param( 'brand_id' ) ) ) : '';
		if ( '' !== $brand_name ) {
			$cart_item_data[ YeffoPrint_Cart_Item_Keys::BRAND_NAME ] = $brand_name;
		}

		if ( $custom_width_in > 0 ) {
			$cart_item_data[ YeffoPrint_Cart_Item_Keys::CUSTOM_WIDTH_IN ]  = $custom_width_in;
			$cart_item_data[ YeffoPrint_Cart_Item_Keys::CUSTOM_HEIGHT_IN ] = $custom_height_in;
		}

		// Direct report: submitting 3 batch rows (30 total) landed in the
		// cart as a single 10-label line item — every step of this
		// function reads correctly on paper (sanitize_variants() doesn't
		// truncate, array_sum() doesn't dedupe), so rather than guess
		// further blind, log exactly what this request received and
		// computed. WooCommerce -> Status -> Logs, source
		// "yeffoprint-cart-batches", is where the next occurrence shows
		// up with the actual counts.
		wc_get_logger()->info(
			sprintf(
				'cart/add for template #%d — raw variants: %d, sanitized variants: %d, total_quantity: %d',
				$template_id,
				is_array( $raw_variants ) ? count( $raw_variants ) : -1,
				count( $variants ),
				$total_quantity
			),
			[ 'source' => 'yeffoprint-cart-batches' ]
		);

		$edit_key = (string) $request->get_param( 'edit_key' );
		$cart     = WC()->cart;
		if ( '' !== $edit_key ) {
			$original = $cart->get_cart_item( $edit_key );
			if ( (int) ( $original[ YeffoPrint_Cart_Item_Keys::TEMPLATE_ID ] ?? 0 ) !== $template_id || ! $cart->remove_cart_item( $edit_key ) ) {
				return new \WP_Error( 'yeffoprint_stale_edit', __( 'This batch has changed. Reopen your cart and select the batch to edit.', 'yeffoprint-core' ), [ 'status' => 409 ] );
			}
			// Editing a branded batch keeps its brand.
			if ( '' === $brand_name && ! empty( $original[ YeffoPrint_Cart_Item_Keys::BRAND_NAME ] ) ) {
				$cart_item_data[ YeffoPrint_Cart_Item_Keys::BRAND_NAME ] = (string) $original[ YeffoPrint_Cart_Item_Keys::BRAND_NAME ];
			}
			// ...and stays in its brand bundle, so the set keeps its discount.
			if ( ! empty( $original[ YeffoPrint_Cart_Item_Keys::BRAND_SET ] ) ) {
				$cart_item_data[ YeffoPrint_Cart_Item_Keys::BRAND_SET ] = $original[ YeffoPrint_Cart_Item_Keys::BRAND_SET ];
			}
		}

		// Keep the old quantity out of stock and tier checks, but roll back
		// the complete WooCommerce line if validation rejects the replacement.
		$cart_item_key = false;
		YeffoPrint_Cart_Pricing::allow_next_add( true );
		try {
			$cart_item_key = $cart->add_to_cart( $product_id, $total_quantity, 0, [], $cart_item_data );
		} finally {
			YeffoPrint_Cart_Pricing::allow_next_add( false );
			if ( ! $cart_item_key && '' !== $edit_key ) {
				$cart->restore_cart_item( $edit_key );
				$this->recalculate();
			}
		}

		if ( ! $cart_item_key ) {
			$notices = wc_get_notices( 'error' );
			wc_clear_notices();
			$message = ! empty( $notices ) ? wp_strip_all_tags( $notices[0]['notice'] ) : __( 'Could not add this design to your cart.', 'yeffoprint-core' );
			return new \WP_Error( 'yeffoprint_add_to_cart_failed', $message, [ 'status' => 400 ] );
		}

		// "Match your boxes" switch on the product page: the same labels
		// again in the Vial Box size, as their own cart line.
		$box_quantity = absint( $request->get_param( 'box_quantity' ) );
		$box_key      = '';
		if ( $box_quantity > 0 && ! $edit_key ) {
			$box_key = self::add_box_copy( $template_id, $material_id, $variants, $box_quantity, $holo_border );
		}

		// "Match the caps" card on the label page / the YeffoHealth label
		// reorder: cap stickers for each label row (class-cap-stickers.php).
		$caps      = (string) $request->get_param( 'caps' );
		$caps_note = '';
		if ( in_array( $caps, YeffoPrint_Cap_Stickers::MODES, true ) && ! $edit_key ) {
			$supply = [];
			foreach ( (array) $request->get_param( 'caps_supply' ) as $index => $record_id ) {
				$supply[ (int) $index ] = sanitize_text_field( (string) $record_id );
			}
			$added = YeffoPrint_Cap_Stickers::add(
				YeffoPrint_Cap_Stickers::matches( YeffoPrint_Field_Schema::get_with_colors( $template_id ), $variants, $size_id ),
				$caps,
				0,
				$supply
			);
			// The labels are in; a cap problem shouldn't undo them, so it's reported instead.
			$caps_note = is_wp_error( $added ) ? $added->get_error_message() : '';
		}

		$this->recalculate();

		return rest_ensure_response( [
			'success'       => true,
			'cart_item_key' => $cart_item_key,
			'caps_error'    => $caps_note,
			'box_item_key'  => $box_key,
			'cart_count'    => WC()->cart->get_cart_contents_count(),
			'cart_total'    => wp_strip_all_tags( WC()->cart->get_cart_total() ),
			'drawer_html'   => self::drawer_html(),
		] );
	}

	public function add_box( \WP_REST_Request $request ) {
		$this->ensure_cart_loaded();

		if ( ! function_exists( 'WC' ) || ! WC()->cart ) {
			return new \WP_Error( 'yeffoprint_cart_unavailable', __( 'The cart is not available right now.', 'yeffoprint-core' ), [ 'status' => 503 ] );
		}

		$item = WC()->cart->get_cart_item( (string) $request->get_param( 'key' ) );
		if ( ! $item || empty( $item[ YeffoPrint_Cart_Item_Keys::TEMPLATE_ID ] ) || empty( $item[ YeffoPrint_Cart_Item_Keys::TOTAL_QTY ] ) ) {
			return new \WP_Error( 'yeffoprint_cart_item_not_found', __( 'That cart item was not found.', 'yeffoprint-core' ), [ 'status' => 404 ] );
		}

		$key = self::add_box_copy(
			(int) $item[ YeffoPrint_Cart_Item_Keys::TEMPLATE_ID ],
			(int) ( $item[ YeffoPrint_Cart_Item_Keys::MATERIAL_ID ] ?? 0 ),
			(array) $item[ YeffoPrint_Cart_Item_Keys::VARIANTS ],
			(int) $item[ YeffoPrint_Cart_Item_Keys::TOTAL_QTY ],
			(string) ( $item[ YeffoPrint_Cart_Item_Keys::HOLO_BORDER ] ?? '' )
		);
		if ( ! $key ) {
			return new \WP_Error( 'yeffoprint_add_to_cart_failed', __( 'Could not add box stickers for this design.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}

		$this->recalculate();

		return rest_ensure_response( [
			'success'     => true,
			'cart_count'  => WC()->cart->get_cart_contents_count(),
			'drawer_html' => self::drawer_html(),
		] );
	}

	/** The offer's picture: that cart line's first label, drawn on the Vial Box layout. */
	public function box_preview( \WP_REST_Request $request ) {
		$this->ensure_cart_loaded();
		$item = function_exists( 'WC' ) && WC()->cart ? WC()->cart->get_cart_item( (string) $request->get_param( 'key' ) ) : null;
		if ( ! $item || empty( $item[ YeffoPrint_Cart_Item_Keys::TEMPLATE_ID ] ) ) {
			return new \WP_Error( 'yeffoprint_cart_item_not_found', __( 'That cart item was not found.', 'yeffoprint-core' ), [ 'status' => 404 ] );
		}
		$values = (array) ( ( (array) $item[ YeffoPrint_Cart_Item_Keys::VARIANTS ] )[0]['values'] ?? [] );
		$svg    = YeffoPrint_Label_Svg::filled_markup( (int) $item[ YeffoPrint_Cart_Item_Keys::TEMPLATE_ID ], $values, 'box' );
		if ( ! $svg ) {
			return new \WP_Error( 'yeffoprint_no_box_layout', __( 'No box layout for this design.', 'yeffoprint-core' ), [ 'status' => 404 ] );
		}

		header( 'Content-Type: image/svg+xml; charset=utf-8' );
		header( 'Cache-Control: private, max-age=300' );
		header( 'X-Content-Type-Options: nosniff' );
		echo $svg; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- sanitized by YeffoPrint_Label_Svg::analyze() on save; text is escaped above.
		exit;
	}

	/**
	 * The template's Vial Box size (layout 'box'), when it's offered on
	 * that template and the template has its box file. 0 otherwise.
	 */
	public static function box_size_for( int $template_id ): int {
		if ( ! YeffoPrint_Label_Svg::has( $template_id, 'box' ) ) {
			return 0;
		}
		foreach ( array_map( 'absint', (array) get_post_meta( $template_id, YeffoPrint_Template_Meta::COMPATIBLE_SIZES, true ) ) as $size_id ) {
			if ( 'publish' === get_post_status( $size_id ) && 'box' === YeffoPrint_Commerce_Record_Meta::size_layout( $size_id ) ) {
				return $size_id;
			}
		}
		return 0;
	}

	/** Same quantities split over the batch rows, scaled to $total (each row keeps at least 1). */
	private static function scale_variants( array $variants, int $total ): array {
		$current = array_sum( array_map( static function ( $v ) { return (int) ( $v['quantity'] ?? 0 ); }, $variants ) );
		if ( ! $variants || $current <= 0 || $current === $total ) {
			return $variants;
		}
		$total = max( $total, count( $variants ) );
		$left  = $total;
		$last  = count( $variants ) - 1;
		foreach ( $variants as $i => &$variant ) {
			$qty = $i === $last ? $left : max( 1, (int) round( $total * (int) $variant['quantity'] / $current ) );
			$qty = min( $qty, $left - ( $last - $i ) );
			$variant['quantity'] = $qty;
			$left -= $qty;
		}
		unset( $variant );
		return $variants;
	}

	/** Adds the Vial Box copy of a label batch. Returns its cart key, or ''. */
	private static function add_box_copy( int $template_id, int $material_id, array $variants, int $quantity, string $holo_border ): string {
		$size_id    = self::box_size_for( $template_id );
		$product_id = YeffoPrint_Linked_Product::get_linked_product_id( $template_id );
		if ( ! $size_id || ! $product_id || ! $variants ) {
			return '';
		}

		// No Vial Box drawing has room for extra text, so the box line doesn't list any.
		if ( ! YeffoPrint_Label_Svg::has_note_spot( $template_id, 'box' ) ) {
			foreach ( $variants as &$variant ) {
				unset( $variant['values'][ YeffoPrint_Field_Schema::EXTRA_TEXT_ID ] );
			}
			unset( $variant );
		}

		$variants = self::scale_variants( array_values( $variants ), min( 10000, $quantity ) );
		$total    = array_sum( array_column( $variants, 'quantity' ) );
		$data     = [
			YeffoPrint_Cart_Item_Keys::TEMPLATE_ID => $template_id,
			YeffoPrint_Cart_Item_Keys::SIZE_ID     => $size_id,
			YeffoPrint_Cart_Item_Keys::MATERIAL_ID => $material_id,
			YeffoPrint_Cart_Item_Keys::VARIANTS    => $variants,
			YeffoPrint_Cart_Item_Keys::TOTAL_QTY   => $total,
			'yp_unique_add'                        => uniqid( '', true ),
		];
		if ( '' !== $holo_border ) {
			$data[ YeffoPrint_Cart_Item_Keys::HOLO_BORDER ] = $holo_border;
		}

		YeffoPrint_Cart_Pricing::allow_next_add( true );
		$key = WC()->cart->add_to_cart( $product_id, $total, 0, [], $data );
		YeffoPrint_Cart_Pricing::allow_next_add( false );
		wc_clear_notices();

		return $key ? (string) $key : '';
	}

	public function drawer() {
		$this->ensure_cart_loaded();
		$this->recalculate();

		return rest_ensure_response( [
			'cart_count'  => function_exists( 'WC' ) && WC()->cart ? WC()->cart->get_cart_contents_count() : 0,
			'drawer_html' => self::drawer_html(),
		] );
	}

	public function get_item( \WP_REST_Request $request ) {
		$this->ensure_cart_loaded();

		$key  = (string) $request->get_param( 'key' );
		$item = function_exists( 'WC' ) && WC()->cart ? WC()->cart->get_cart_item( $key ) : null;

		if ( ! $item || empty( $item[ YeffoPrint_Cart_Item_Keys::TOTAL_QTY ] ) ) {
			return new \WP_Error( 'yeffoprint_cart_item_not_found', __( 'That cart item was not found.', 'yeffoprint-core' ), [ 'status' => 404 ] );
		}

		return rest_ensure_response( [
			'template_id' => $item[ YeffoPrint_Cart_Item_Keys::TEMPLATE_ID ],
			'size_id'     => $item[ YeffoPrint_Cart_Item_Keys::SIZE_ID ],
			'material_id' => $item[ YeffoPrint_Cart_Item_Keys::MATERIAL_ID ],
			'variants'    => $item[ YeffoPrint_Cart_Item_Keys::VARIANTS ],
			'custom_width_in'  => (float) ( $item[ YeffoPrint_Cart_Item_Keys::CUSTOM_WIDTH_IN ] ?? 0 ),
			'custom_height_in' => (float) ( $item[ YeffoPrint_Cart_Item_Keys::CUSTOM_HEIGHT_IN ] ?? 0 ),
			'holo_border'      => (string) ( $item[ YeffoPrint_Cart_Item_Keys::HOLO_BORDER ] ?? '' ),
		] );
	}

	/** Public so other add-to-cart endpoints (class-print-controller.php) can answer with the same drawer payload. */
	public static function drawer_html(): string {
		if ( ! function_exists( 'WC' ) || ! WC()->cart || WC()->cart->is_empty() ) {
			return '<p>' . esc_html__( 'Your cart is empty.', 'yeffoprint-core' ) . '</p>';
		}

		ob_start();
		foreach ( WC()->cart->get_cart() as $cart_item_key => $cart_item ) {
			if ( ! empty( $cart_item[ YeffoPrint_Cart_Item_Keys::PRINT_ID ] ) ) {
				self::render_print_drawer_item( $cart_item );
				continue;
			}

			if ( empty( $cart_item[ YeffoPrint_Cart_Item_Keys::TOTAL_QTY ] ) ) {
				continue;
			}

			self::render_drawer_item( $cart_item_key, $cart_item );
		}
		YeffoPrint_Tier_Nudge::render_drawer_offer();
		self::render_box_offer();
		YeffoPrint_Cap_Stickers::render_drawer_offer();
		?>
		<?php echo YeffoPrint_Free_Shipping_Bar::html(); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- escaped inside. ?>
		<p class="yp-cart-drawer__total">
			<?php esc_html_e( 'Subtotal', 'yeffoprint-core' ); ?>
			<strong><?php echo wp_kses_post( WC()->cart->get_cart_subtotal() ); ?></strong>
		</p>
		<?php foreach ( WC()->cart->get_fees() as $fee ) : // Set discounts come off after the subtotal; show them so the totals add up. ?>
			<?php if ( $fee->total < 0 ) : ?>
				<p class="yp-cart-drawer__saving"><?php echo esc_html( $fee->name ); ?> <span><?php echo wp_kses_post( wc_price( $fee->total ) ); ?></span></p>
			<?php endif; ?>
		<?php endforeach; ?>
		<div class="yp-cart-drawer__actions">
			<a class="wp-block-button__link" href="<?php echo esc_url( wc_get_checkout_url() ); ?>"><?php esc_html_e( 'Checkout', 'yeffoprint-core' ); ?></a>
			<a class="wp-block-button__link is-style-outline" href="<?php echo esc_url( wc_get_cart_url() ); ?>"><?php esc_html_e( 'View Cart', 'yeffoprint-core' ); ?></a>
		</div>
		<?php
		return ob_get_clean();
	}

	private static function render_drawer_item( string $cart_item_key, array $cart_item ): void {
		$template_id = (int) $cart_item[ YeffoPrint_Cart_Item_Keys::TEMPLATE_ID ];
		$size        = get_post( $cart_item[ YeffoPrint_Cart_Item_Keys::SIZE_ID ] ?? 0 );
		$material    = get_post( $cart_item[ YeffoPrint_Cart_Item_Keys::MATERIAL_ID ] ?? 0 );
		$variants    = (array) $cart_item[ YeffoPrint_Cart_Item_Keys::VARIANTS ];
		$line_total  = $cart_item['data']->get_price() * (int) $cart_item[ YeffoPrint_Cart_Item_Keys::TOTAL_QTY ];
		$thumbnail = '';
		if ( $template_id && function_exists( 'yeffoprint_core_get_template_card_data' ) ) {
			$card      = yeffoprint_core_get_template_card_data( $template_id );
			$thumbnail = $card ? (string) ( $card['vial_mockup_url'] ?: $card['artwork_url'] ?: '' ) : '';
		}
		if ( ! $thumbnail && $template_id ) {
			$thumbnail = (string) get_the_post_thumbnail_url( $template_id, 'medium' );
		}
		// Custom Stickers: the Sticker Designer's own preview, and a
		// "Custom Stickers" title instead of a blank one.
		$is_sticker = ! empty( $cart_item[ YeffoPrint_Cart_Item_Keys::STICKER_TYPE ] );
		if ( $is_sticker ) {
			$thumbnail = YeffoPrint_Sticker_Design::preview_url( (array) ( $cart_item[ YeffoPrint_Cart_Item_Keys::STICKER_DESIGN ] ?? [] ), 'medium' );
		}
		$title    = $template_id ? get_the_title( $template_id ) : ( $is_sticker ? __( 'Custom Stickers', 'yeffoprint-core' ) : '' );
		$pack     = (array) ( $cart_item[ YeffoPrint_Cart_Item_Keys::STICKER_PACK ] ?? [] );
		if ( $pack && isset( YeffoPrint_Sticker_Packs::DESIGNS[ $pack['design'] ?? '' ] ) ) {
			/* translators: %s: sticker pack design name */
			$title = sprintf( __( '%s Stickers', 'yeffoprint-core' ), YeffoPrint_Sticker_Packs::DESIGNS[ $pack['design'] ]['name'] );
		}
		$food = (array) ( $cart_item[ YeffoPrint_Cart_Item_Keys::FOOD_LABEL ] ?? [] );
		if ( $food ) {
			$title = YeffoPrint_Food_Labels::title( $food );
		}
		$decal = (array) ( $cart_item[ YeffoPrint_Cart_Item_Keys::CAR_DECAL ] ?? [] );
		if ( $decal && class_exists( 'YeffoPrint_Car_Decals' ) ) {
			$title = YeffoPrint_Car_Decals::title( $decal );
		}
		$window_decal = (array) ( $cart_item[ YeffoPrint_Cart_Item_Keys::WINDOW_DECAL ] ?? [] );
		if ( $window_decal && class_exists( 'YeffoPrint_Window_Decals' ) ) {
			$title = YeffoPrint_Window_Decals::title( $window_decal );
			$decal = [ 'kind' => 'lettering', 'colors' => [ $window_decal['color'] ?? '' ] ] + $window_decal; // Size, color and "decals" read the same in the line below.
		}
		$skin = (array) ( $cart_item[ YeffoPrint_Cart_Item_Keys::PHONE_SKIN ] ?? [] );
		if ( $skin && class_exists( 'YeffoPrint_Phone_Skins' ) ) {
			$title = YeffoPrint_Phone_Skins::title( $skin );
		}
		$card_skin = (array) ( $cart_item[ YeffoPrint_Cart_Item_Keys::CARD_SKIN ] ?? [] );
		if ( $card_skin && class_exists( 'YeffoPrint_Card_Skins' ) ) {
			$title = YeffoPrint_Card_Skins::title( $card_skin );
		}
		$edit_url = YeffoPrint_Cart_Pricing::edit_url( $cart_item_key, $cart_item );
		?>
		<div class="yp-cart-drawer__item">
			<?php if ( $thumbnail ) : ?>
				<img class="yp-cart-drawer__thumb" src="<?php echo esc_url( $thumbnail ); ?>" alt="" />
			<?php endif; ?>
			<div class="yp-cart-drawer__details">
				<strong><?php echo esc_html( $title ); ?></strong>
				<span>
					<?php
					echo esc_html( implode( ' · ', array_filter( [
						$decal ? ( (float) ( $decal['width_in'] ?? 0 ) . '″ × ' . (float) ( $decal['height_in'] ?? 0 ) . '″' ) : ( $size ? $size->post_title : '' ),
						$decal && 'lettering' === ( $decal['kind'] ?? '' ) ? implode( ', ', (array) ( $decal['colors'] ?? [] ) ) . ' ' . __( 'vinyl', 'yeffoprint-core' ) : ( $material ? $material->post_title : '' ),
						'no' === ( $cart_item[ YeffoPrint_Cart_Item_Keys::HOLO_BORDER ] ?? '' ) ? __( 'No border', 'yeffoprint-core' ) : ( ! empty( $cart_item[ YeffoPrint_Cart_Item_Keys::HOLO_BORDER ] ) ? __( 'Holo border', 'yeffoprint-core' ) : '' ),
						$decal
							? sprintf(
								/* translators: %d: quantity */
								_n( '%d decal', '%d decals', (int) $cart_item[ YeffoPrint_Cart_Item_Keys::TOTAL_QTY ], 'yeffoprint-core' ),
								(int) $cart_item[ YeffoPrint_Cart_Item_Keys::TOTAL_QTY ]
							)
							: ( $is_sticker
							? sprintf(
								/* translators: %d: quantity */
								_n( '%d sticker', '%d stickers', (int) $cart_item[ YeffoPrint_Cart_Item_Keys::TOTAL_QTY ], 'yeffoprint-core' ),
								(int) $cart_item[ YeffoPrint_Cart_Item_Keys::TOTAL_QTY ]
							)
							: sprintf(
								/* translators: %d: quantity */
								_n( '%d label', '%d labels', (int) $cart_item[ YeffoPrint_Cart_Item_Keys::TOTAL_QTY ], 'yeffoprint-core' ),
								(int) $cart_item[ YeffoPrint_Cart_Item_Keys::TOTAL_QTY ]
							) ),
					] ) ) );
					?>
				</span>
				<?php if ( count( $variants ) > 1 ) : ?>
					<span><?php printf( esc_html__( '%d variants in this batch', 'yeffoprint-core' ), count( $variants ) ); ?></span>
				<?php endif; ?>
				<span class="yp-cart-drawer__price"><?php echo wp_kses_post( wc_price( $line_total ) ); ?></span>
				<?php if ( $edit_url ) : ?>
					<a href="<?php echo esc_url( $edit_url ); ?>"><?php esc_html_e( 'Edit customization', 'yeffoprint-core' ); ?></a>
				<?php endif; ?>
			</div>
		</div>
		<?php
	}

	/**
	 * "Boxing these up?" (direct request: cross-sell Vial Box stickers
	 * with labels). Offered once, for the first label line whose
	 * template has a Vial Box layout and has no box line in the cart yet.
	 */
	private static function render_box_offer(): void {
		$boxed  = [];
		$labels = [];
		foreach ( WC()->cart->get_cart() as $key => $item ) {
			$template_id = (int) ( $item[ YeffoPrint_Cart_Item_Keys::TEMPLATE_ID ] ?? 0 );
			if ( ! $template_id || empty( $item[ YeffoPrint_Cart_Item_Keys::TOTAL_QTY ] ) || ! empty( $item[ YeffoPrint_Cart_Item_Keys::STICKER_TYPE ] ) ) {
				continue;
			}
			if ( 'box' === YeffoPrint_Commerce_Record_Meta::size_layout( (int) ( $item[ YeffoPrint_Cart_Item_Keys::SIZE_ID ] ?? 0 ) ) ) {
				$boxed[ $template_id ] = true;
			} else {
				$labels[ $key ] = $item;
			}
		}

		foreach ( $labels as $key => $item ) {
			$template_id = (int) $item[ YeffoPrint_Cart_Item_Keys::TEMPLATE_ID ];
			$size_id     = isset( $boxed[ $template_id ] ) ? 0 : self::box_size_for( $template_id );
			if ( ! $size_id ) {
				continue;
			}

			$qty      = (int) $item[ YeffoPrint_Cart_Item_Keys::TOTAL_QTY ];
			$material = (int) ( $item[ YeffoPrint_Cart_Item_Keys::MATERIAL_ID ] ?? 0 );
			$unit     = YeffoPrint_Pricing_Rule::get_base_unit_price()
				+ (float) get_post_meta( $size_id, YeffoPrint_Commerce_Record_Meta::PRICE_ADJUSTMENT, true )
				+ ( $material ? (float) get_post_meta( $material, YeffoPrint_Commerce_Record_Meta::PRICE_ADJUSTMENT, true ) : 0 );
			$first    = (array) ( ( (array) $item[ YeffoPrint_Cart_Item_Keys::VARIANTS ] )[0]['values'] ?? [] );
			$schema   = YeffoPrint_Field_Schema::get( $template_id );
			$text     = implode( ' · ', array_filter( array_map( static function ( $slot ) use ( $schema, $first ) {
				$field = YeffoPrint_Label_Svg::resolve_slot( $slot, $schema );
				return $field && is_scalar( $first[ $field ] ?? null ) ? trim( (string) $first[ $field ] ) : '';
			}, [ 'compound', 'strength' ] ) ) );
			// The nonce keeps a signed-in shopper's own cart (REST ignores
			// the login cookie without one).
			$thumb    = add_query_arg( '_wpnonce', wp_create_nonce( 'wp_rest' ), rest_url( self::NAMESPACE . '/cart/box-preview/' . $key ) );
			$title    = get_the_title( $template_id );
			?>
			<div class="yp-box-offer" data-yp-box-offer>
				<div class="yp-box-offer__box" aria-hidden="true">
					<?php if ( $thumb ) : ?>
						<img src="<?php echo esc_url( $thumb ); ?>" alt="" />
					<?php endif; ?>
				</div>
				<div class="yp-box-offer__body">
					<span class="yp-box-offer__eyebrow"><?php esc_html_e( 'Boxing these up?', 'yeffoprint-core' ); ?></span>
					<strong>
						<?php
						/* translators: %s: template name */
						printf( esc_html__( 'Matching %s box stickers', 'yeffoprint-core' ), esc_html( $title ) );
						?>
					</strong>
					<span>
						<?php
						echo esc_html( '' !== $text
							/* translators: %s: the customer's label text */
							? sprintf( __( 'Your %s design, sized for single vial boxes. Prints with your labels.', 'yeffoprint-core' ), $text )
							: __( 'Same design, sized for single vial boxes. Prints with your labels.', 'yeffoprint-core' ) );
						?>
					</span>
				</div>
				<div class="yp-box-offer__foot">
					<span class="yp-box-offer__math"><?php echo esc_html( sprintf( '%d × %s = %s', $qty, wp_strip_all_tags( wc_price( $unit ) ), wp_strip_all_tags( wc_price( $unit * $qty ) ) ) ); ?></span>
					<button type="button" class="yp-box-offer__add" data-yp-box-offer-add="<?php echo esc_attr( $key ); ?>">+ <?php esc_html_e( 'Add', 'yeffoprint-core' ); ?></button>
				</div>
			</div>
			<?php
			return;
		}
	}

	/** A 3D print line: photo, name, size, one "Part: Color" line per color choice, any lid text/image, quantity and price. */
	private static function render_print_drawer_item( array $cart_item ): void {
		$print_id  = (int) $cart_item[ YeffoPrint_Cart_Item_Keys::PRINT_ID ];
		$picks     = (array) ( $cart_item[ YeffoPrint_Cart_Item_Keys::PRINT_COLORS ] ?? [] );
		$quantity  = (int) $cart_item['quantity'];
		// The picked size's own photo when it has one, so a 100-vial box
		// doesn't show in the drawer as the 4-vial one.
		$thumbnail = YeffoPrint_Print_Meta::size_image_url( $print_id, (string) ( $cart_item[ YeffoPrint_Cart_Item_Keys::PRINT_SIZE ] ?? '' ), 'medium' )
			?: (string) get_the_post_thumbnail_url( $print_id, 'medium' );
		?>
		<div class="yp-cart-drawer__item">
			<?php if ( $thumbnail ) : ?>
				<img class="yp-cart-drawer__thumb" src="<?php echo esc_url( $thumbnail ); ?>" alt="" />
			<?php endif; ?>
			<div class="yp-cart-drawer__details">
				<strong><?php echo esc_html( get_the_title( $print_id ) ); ?></strong>
				<?php if ( '' !== (string) ( $cart_item[ YeffoPrint_Cart_Item_Keys::PRINT_SIZE ] ?? '' ) ) : ?>
					<span><?php echo esc_html( __( 'Size', 'yeffoprint-core' ) . ': ' . $cart_item[ YeffoPrint_Cart_Item_Keys::PRINT_SIZE ] ); ?></span>
				<?php endif; ?>
				<?php foreach ( $picks as $pick ) : ?>
					<span><?php echo esc_html( ( $pick['slot'] ?? '' ) . ': ' . ( $pick['name'] ?? '' ) ); ?></span>
				<?php endforeach; ?>
				<?php foreach ( YeffoPrint_Print_Meta::addon_rows( $print_id, $cart_item ) as $row ) : ?>
					<span><?php echo esc_html( $row['label'] . ': ' . $row['value'] ); ?></span>
				<?php endforeach; ?>
				<?php $wait = YeffoPrint_Filament_Orders::cart_item_days( $cart_item ); ?>
				<?php if ( $wait ) : ?>
					<span><?php echo esc_html( YeffoPrint_Filament_Orders::wait_text( $wait ) ); ?></span>
				<?php endif; ?>
				<span>
					<?php
					/* translators: %d: quantity */
					echo esc_html( sprintf( __( 'Qty %d', 'yeffoprint-core' ), $quantity ) );
					?>
				</span>
				<span class="yp-cart-drawer__price"><?php echo wp_kses_post( wc_price( $cart_item['data']->get_price() * $quantity ) ); ?></span>
			</div>
		</div>
		<?php
	}
}
