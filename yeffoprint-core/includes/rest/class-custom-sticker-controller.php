<?php
/**
 * Custom Stickers' own submission endpoint (docs/ARCHITECTURE.md,
 * "Custom Stickers" section) — same shape as class-custom-order-
 * controller.php's Fully Custom Design flow, kept as its own dedicated
 * controller rather than folded in (the two flows validate genuinely
 * different fields: size tiers vs. a fixed size + material, a sticker
 * type + shape neither label flow has, an optional custom-dimensions
 * pair). File uploads reuse that controller's existing
 * `/custom-orders/uploads` endpoint as-is — YeffoPrint_Secure_Upload
 * doesn't care what a file is *for*, so there's nothing sticker-
 * specific to duplicate there.
 *
 * Unlike Custom Design (a flat $25 design fee, separate from the
 * customer's own print run), Custom Stickers has no separate fee item
 * at all — a direct pricing decision (preset size tiers only, no
 * separate proofing charge) — so this adds exactly one cart line item,
 * not two.
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Custom_Sticker_Controller {

	private const NAMESPACE = 'yeffoprint-core/v1';

	public function __construct() {
		add_action( 'rest_api_init', [ $this, 'register_routes' ] );
	}

	public function register_routes(): void {
		register_rest_route( self::NAMESPACE, '/custom-stickers', [
			'methods'             => \WP_REST_Server::CREATABLE,
			'callback'            => [ $this, 'submit' ],
			'permission_callback' => [ 'YeffoPrint_Rest_Security', 'guest_or_nonced_write' ],
		] );

		register_rest_route( self::NAMESPACE, '/custom-stickers/options', [
			'methods'             => \WP_REST_Server::READABLE,
			'callback'            => [ $this, 'options' ],
			'permission_callback' => '__return_true',
		] );
	}

	public function options() {
		$sizes = get_posts( [
			'post_type'      => 'yp_sticker_size',
			'post_status'    => 'publish',
			'posts_per_page' => -1,
			'orderby'        => 'menu_order title',
			'order'          => 'ASC',
		] );

		$size_data = array_map( static function ( \WP_Post $post ) {
			return [
				'id'        => $post->ID,
				// Raw post_title, not get_the_title() — this feeds
				// custom-sticker-form.js's <option> text via a
				// textContent/innerHTML escape round-trip, a plain-data
				// context. get_the_title() runs the 'the_title' filter
				// (wptexturize), which turns a title like "2x2" into
				// "2&#215;2" — appropriate for direct HTML output, but
				// that HTML-entity substring then gets escaped a second
				// time by the JS and shows up on the page literally as
				// "2&#215;2" instead of "2×2".
				'name'      => $post->post_title,
				'price'     => (float) get_post_meta( $post->ID, YeffoPrint_Sticker_Size_Meta::PRICE, true ),
				'width_in'  => (float) get_post_meta( $post->ID, YeffoPrint_Sticker_Size_Meta::WIDTH_IN, true ),
				'height_in' => (float) get_post_meta( $post->ID, YeffoPrint_Sticker_Size_Meta::HEIGHT_IN, true ),
				'is_custom' => (bool) get_post_meta( $post->ID, YeffoPrint_Sticker_Size_Meta::IS_CUSTOM, true ),
			];
		}, $sizes );

		$material_format = static function ( \WP_Post $post ) {
			return [
				'id'       => $post->ID,
				'name'     => $post->post_title,
				'in_stock' => (bool) get_post_meta( $post->ID, YeffoPrint_Commerce_Record_Meta::IN_STOCK, true ),
				// The Sticker Designer prices every option live and draws
				// the material's finish (glossy, holographic, prism...).
				'price_adjustment' => (float) get_post_meta( $post->ID, YeffoPrint_Commerce_Record_Meta::PRICE_ADJUSTMENT, true ),
				'finish'           => YeffoPrint_Commerce_Record_Meta::swatch_finish( $post ),
			];
		};

		return rest_ensure_response( [
			'sizes'            => $size_data,
			'materials'        => array_map( $material_format, YeffoPrint_Commerce_Record_Meta::get_materials_for( 'sticker' ) ),
			'sticker_types'    => YeffoPrint_Sticker_Pricing::TYPES,
			'shapes'           => YeffoPrint_Sticker_Pricing::SHAPES,
			// "Enhance my art" for blurry uploads (YeffoPrint_Art_Enhancer).
			'enhance'          => class_exists( 'YeffoPrint_Art_Enhancer' ) && YeffoPrint_Art_Enhancer::is_enabled(),
			// Off: clear vinyl prints with no white under the art (YeffoPrint_Sticker_Design::white_ink()).
			'white_ink'        => YeffoPrint_Sticker_Design::white_ink(),
			'quantity_presets' => function_exists( 'yeffoprint_core_quantity_presets' ) ? yeffoprint_core_quantity_presets() : [],
			// Same numbers YeffoPrint_Sticker_Pricing::calculate() uses, so
			// the designer can show a price on every quantity button
			// without a request per button. The cart still prices
			// server-side; this is display only.
			'pricing'          => array_merge( [
				'type_adjustments'  => YeffoPrint_Sticker_Pricing::get_type_adjustments(),
				'shape_adjustments' => YeffoPrint_Sticker_Pricing::get_shape_adjustments(),
				'tiers'             => YeffoPrint_Sticker_Pricing::get_tiers(),
			], YeffoPrint_Sticker_Pricing::custom_size_settings() ),
		] );
	}

	public function submit( \WP_REST_Request $request ) {
		if ( ! function_exists( 'WC' ) ) {
			return new \WP_Error( 'yeffoprint_cart_unavailable', __( 'The cart is not available right now.', 'yeffoprint-core' ), [ 'status' => 503 ] );
		}

		// Each request makes a design request post (and, for guests, starts
		// abandoned-cart emails), so a bot looping this would flood Drafts.
		// 30 an hour is far past any real shopper.
		if ( YeffoPrint_Spam_Guard::over_limit( 'custom-stickers', 30, HOUR_IN_SECONDS ) ) {
			YeffoPrint_Spam_Guard::record( 'custom-stickers', 'Too many requests from one connection', (string) $request->get_param( 'email' ) );
			return new \WP_Error( 'yeffoprint_rate_limited', __( 'Too many requests sent recently. Please wait a few minutes and try again.', 'yeffoprint-core' ), [ 'status' => 429 ] );
		}

		if ( function_exists( 'wc_load_cart' ) ) {
			wc_load_cart();
		}

		// Load the saved cart before adding, or the add is lost (see
		// YeffoPrint_Cart_Controller::ensure_cart_loaded()).
		if ( function_exists( 'WC' ) && WC()->cart ) {
			WC()->cart->get_cart();
		}

		$size_id = absint( $request->get_param( 'size_id' ) );
		if ( ! $size_id || ! $this->is_published( 'yp_sticker_size', $size_id ) ) {
			return new \WP_Error( 'yeffoprint_invalid_size', __( 'Please choose a valid size.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}

		$material_id = absint( $request->get_param( 'material_id' ) );
		if ( ! $material_id || ! $this->is_published( 'yp_material', $material_id ) ) {
			return new \WP_Error( 'yeffoprint_invalid_material', __( 'Please choose a valid material.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}

		if ( ! (bool) get_post_meta( $material_id, YeffoPrint_Commerce_Record_Meta::IN_STOCK, true ) ) {
			return new \WP_Error( 'yeffoprint_material_out_of_stock', __( 'That material is currently out of stock. Please choose a different one.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}

		$sticker_type = sanitize_key( (string) $request->get_param( 'sticker_type' ) );
		if ( ! array_key_exists( $sticker_type, YeffoPrint_Sticker_Pricing::TYPES ) ) {
			return new \WP_Error( 'yeffoprint_invalid_sticker_type', __( 'Please choose a valid sticker type.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}

		$shape = sanitize_key( (string) $request->get_param( 'shape' ) );
		if ( ! array_key_exists( $shape, YeffoPrint_Sticker_Pricing::SHAPES ) ) {
			return new \WP_Error( 'yeffoprint_invalid_shape', __( 'Please choose a valid shape.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}

		$quantity     = absint( $request->get_param( 'quantity' ) );

		// Car decal from /car-decals/ (the designer's decal mode): its own
		// materials, sizes, minimum of 1 and prices (class-car-decals.php).
		$decal = null;
		if ( rest_sanitize_boolean( $request->get_param( 'decal' ) ) && class_exists( 'YeffoPrint_Car_Decals' ) ) {
			$decal = YeffoPrint_Car_Decals::check_printed( $request, $material_id, $sticker_type, (float) $request->get_param( 'custom_width_in' ), (float) $request->get_param( 'custom_height_in' ), $quantity );
			if ( is_wp_error( $decal ) ) {
				return $decal;
			}
		} elseif ( class_exists( 'YeffoPrint_Car_Decals' ) && YeffoPrint_Car_Decals::is_printed_material( $material_id ) ) {
			return new \WP_Error( 'yeffoprint_invalid_material', __( 'Please choose a valid material.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}

		$is_sheet     = 'sheet' === $sticker_type;
		// Sheets: quantity is sheets, and there's no minimum (Jeff, 2026-11-30).
		$min_quantity = $is_sheet ? 1 : YeffoPrint_Sticker_Pricing::get_min_quantity();
		if ( $is_sheet && $quantity < 1 ) {
			return new \WP_Error( 'yeffoprint_invalid_quantity', __( 'Please choose how many sheets.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}
		if ( ! $decal && $quantity < $min_quantity ) {
			/* translators: %d: minimum stickers per design */
			return new \WP_Error( 'yeffoprint_invalid_quantity', sprintf( __( 'Stickers start at %d per design.', 'yeffoprint-core' ), $min_quantity ), [ 'status' => 400 ] );
		}

		$custom_width_in  = (float) $request->get_param( 'custom_width_in' );
		$custom_height_in = (float) $request->get_param( 'custom_height_in' );

		// Validated here, up front, rather than left to apply_price() to
		// silently skip on the cart's next recalculation — that hook has
		// no request to report an error back on, so an invalid size/
		// dimensions there would otherwise just leave the item priced at
		// whatever WooCommerce's own product-record default is (effectively
		// $0, since the anchor product's own price is a placeholder — see
		// class-custom-sticker-product.php).
		$instructions = sanitize_textarea_field( (string) $request->get_param( 'instructions' ) );
		$uploads      = $this->sanitize_upload_ids( $request->get_param( 'uploads' ) );
		$design       = YeffoPrint_Sticker_Design::sanitize( $request->get_param( 'design' ) );

		if ( $is_sheet ) {
			$sheet_error = $this->check_sheet( $design );
			if ( is_wp_error( $sheet_error ) ) {
				return $sheet_error;
			}
			$pricing_check = YeffoPrint_Sticker_Pricing::calculate_sheet( $design['sheet']['key'], $material_id, $quantity, $quantity * $design['sheet']['per_sheet'] );
		} else {
			unset( $design['sheet'] );
			$pricing_check = $decal ? true : YeffoPrint_Sticker_Pricing::calculate( $size_id, $custom_width_in, $custom_height_in, $material_id, $sticker_type, $shape, $quantity );
		}
		if ( is_wp_error( $pricing_check ) ) {
			return $pricing_check;
		}

		if ( ! $uploads ) {
			return new \WP_Error( 'yeffoprint_missing_artwork', __( 'Please upload your print-ready artwork.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}

		$custom_order_id = wp_insert_post( [
			'post_type'   => 'yp_custom_order',
			'post_status' => 'draft', // Publishes once payment completes — see class-custom-order-payment.php.
			'post_title'  => $decal
				? sprintf( /* translators: %s: submission date/time */ __( 'Car Decal — %s', 'yeffoprint-core' ), current_time( 'Y-m-d H:i' ) )
				: sprintf( /* translators: %s: submission date/time */ __( 'Custom Stickers — %s', 'yeffoprint-core' ), current_time( 'Y-m-d H:i' ) ),
		], true );

		if ( is_wp_error( $custom_order_id ) ) {
			return new \WP_Error( 'yeffoprint_custom_order_failed', __( "Couldn't submit your request. Please try again.", 'yeffoprint-core' ), [ 'status' => 500 ] );
		}

		update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::ORDER_TYPE, 'sticker' );
		update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::SIZE_ID, $size_id );
		update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::MATERIAL_ID, $material_id );
		update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::QUANTITY, $quantity );
		update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::STICKER_TYPE, $sticker_type );
		update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::SHAPE, $shape );
		update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::CUSTOM_WIDTH_IN, $custom_width_in );
		update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::CUSTOM_HEIGHT_IN, $custom_height_in );
		update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::INSTRUCTIONS, $instructions );
		update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::ARTWORK_UPLOADS, $uploads );
		if ( $design ) {
			update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::STICKER_DESIGN, wp_json_encode( $design ) );
		}
		// "Send me a proof to approve before printing" (default off):
		// without it the stickers skip the proof and print as uploaded.
		if ( rest_sanitize_boolean( $request->get_param( 'proof_requested' ) ) ) {
			update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::PROOF_REQUESTED, 1 );
		}

		// Same reasoning as the label flow's own access token — generated
		// up front so the one link (grabbed from the admin screen and
		// sent to the customer) keeps working for this request's entire
		// lifetime, guest or not.
		update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::ACCESS_TOKEN, wp_generate_password( 40, false ) );

		$product_id = YeffoPrint_Custom_Sticker_Product::get_product_id();
		if ( ! $product_id ) {
			wp_delete_post( $custom_order_id, true );
			return new \WP_Error( 'yeffoprint_no_sticker_product', __( 'Custom Stickers orders are not available right now.', 'yeffoprint-core' ), [ 'status' => 503 ] );
		}

		$cart_item_data = [
			YeffoPrint_Cart_Item_Keys::CUSTOM_ORDER_ID    => $custom_order_id,
			YeffoPrint_Cart_Item_Keys::SIZE_ID            => $size_id,
			YeffoPrint_Cart_Item_Keys::MATERIAL_ID        => $material_id,
			YeffoPrint_Cart_Item_Keys::STICKER_TYPE       => $sticker_type,
			YeffoPrint_Cart_Item_Keys::SHAPE              => $shape,
			YeffoPrint_Cart_Item_Keys::CUSTOM_WIDTH_IN    => $custom_width_in,
			YeffoPrint_Cart_Item_Keys::CUSTOM_HEIGHT_IN   => $custom_height_in,
			YeffoPrint_Cart_Item_Keys::TOTAL_QTY          => $quantity,
		];
		if ( $decal ) {
			$cart_item_data[ YeffoPrint_Cart_Item_Keys::CAR_DECAL ] = $decal;
		}
		if ( $design ) {
			// The cut path for the print PDF stays on the custom order only (it can be long).
			$cart_item_data[ YeffoPrint_Cart_Item_Keys::STICKER_DESIGN ] = array_diff_key( $design, [ 'cut' => true ] );
			// Holographic: the designer's border is the bare holo vinyl
			// the border question asks about, so answer it from that.
			if ( class_exists( 'YeffoPrint_Holographic_Vinyl' ) && YeffoPrint_Holographic_Vinyl::is_holographic( $material_id ) ) {
				$cart_item_data[ YeffoPrint_Cart_Item_Keys::HOLO_BORDER ] = $design['border_in'] > 0 ? 'yes' : 'no';
			}
		}

		YeffoPrint_Cart_Pricing::allow_next_add( true );
		$cart_item_key = WC()->cart->add_to_cart( $product_id, $quantity, 0, [], $cart_item_data );
		YeffoPrint_Cart_Pricing::allow_next_add( false );

		if ( ! $cart_item_key ) {
			wp_delete_post( $custom_order_id, true );
			return new \WP_Error( 'yeffoprint_add_to_cart_failed', __( "Couldn't add your stickers to your cart.", 'yeffoprint-core' ), [ 'status' => 400 ] );
		}

		// drawer_html lets the form open the cart drawer and stay put, so
		// a customer can add another sticker design before checking out
		// (direct report: customers couldn't add more than one).
		return rest_ensure_response( [
			'success'      => true,
			'checkout_url' => wc_get_checkout_url(),
			'cart_count'   => WC()->cart->get_cart_contents_count(),
			'drawer_html'  => class_exists( 'YeffoPrint_Cart_Controller' ) ? YeffoPrint_Cart_Controller::drawer_html() : '',
		] );
	}

	/**
	 * A sticker sheet needs a known sheet size and designs that can fit
	 * on it. Fills in the sheet's real width/height from Pricing.
	 *
	 * @return true|\WP_Error
	 */
	private function check_sheet( array &$design ) {
		$sheet = $design['sheet'] ?? [];
		if ( empty( $sheet['designs'] ) ) {
			return new \WP_Error( 'yeffoprint_sheet_empty', __( 'Please add at least one design to your sheet.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}
		$size = YeffoPrint_Sticker_Pricing::find_sheet_size( (string) $sheet['key'] );
		if ( ! $size ) {
			return new \WP_Error( 'yeffoprint_invalid_sheet_size', __( 'Please choose a sheet size.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}
		$margin = YeffoPrint_Sticker_Pricing::SHEET_MARGIN_IN;
		$inner_w = $size['width_in'] - 2 * $margin;
		$inner_h = $size['height_in'] - 2 * $margin;
		$area    = 0.0;
		foreach ( $sheet['designs'] as $d ) {
			$w = (float) $d['width_in'];
			$h = (float) $d['height_in'];
			if ( $w <= 0 || $h <= 0 || ( ( $w > $inner_w + 0.01 || $h > $inner_h + 0.01 ) && ( $h > $inner_w + 0.01 || $w > $inner_h + 0.01 ) ) ) {
				return new \WP_Error( 'yeffoprint_sheet_too_small', __( 'One of your designs is too big for this sheet. Pick a smaller size or a bigger sheet.', 'yeffoprint-core' ), [ 'status' => 400 ] );
			}
			$area += $w * $h * (int) $d['count'];
		}
		// The designer packs them exactly; this only catches a tampered count.
		if ( $area > $inner_w * $inner_h + 0.01 ) {
			return new \WP_Error( 'yeffoprint_sheet_too_full', __( "Those stickers don't all fit on one sheet. Take a few off or pick a bigger sheet.", 'yeffoprint-core' ), [ 'status' => 400 ] );
		}
		$design['sheet']['key']       = $size['key'];
		$design['sheet']['width_in']  = $size['width_in'];
		$design['sheet']['height_in'] = $size['height_in'];

		return true;
	}

	/** @return int[] */
	private function sanitize_upload_ids( $raw ): array {
		$ids = array_map( 'absint', is_array( $raw ) ? $raw : [] );
		$ids = array_filter( $ids, static function ( $id ) {
			return $id && 'attachment' === get_post_type( $id );
		} );

		return array_values( $ids );
	}

	private function is_published( string $post_type, int $post_id ): bool {
		$post = get_post( $post_id );
		return $post && $post_type === $post->post_type && 'publish' === $post->post_status;
	}
}
