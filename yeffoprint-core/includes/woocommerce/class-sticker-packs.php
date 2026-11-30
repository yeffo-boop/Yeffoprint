<?php
/**
 * Thank-you and packaging sticker packs (/sticker-packs/): ready-made
 * designs sold in packs of 25, 50 or 100 at a flat pack price. A shopper
 * picks a design, optionally adds their own text, @handle, logo or a QR
 * code link (on the designs that have one), picks a material and a pack
 * size, and the page draws the print file in the browser.
 *
 * Each pack becomes an ordinary Custom Stickers line (same anchor
 * product, same yp_custom_order record, same production screens), plus
 * one extra cart key (YeffoPrint_Cart_Item_Keys::STICKER_PACK) that
 * class-cart-pricing.php checks first so the line sells at the pack
 * price instead of the per-sticker formula. Packs don't count toward
 * the custom sticker bulk tiers (they're already discounted).
 *
 * Pack prices are set in the admin app's Pricing screen.
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Sticker_Packs {

	private const NAMESPACE = 'yeffoprint-core/v1';

	public const PRICES_OPTION = 'yeffoprint_sticker_pack_prices';

	public const PACK_SIZES = [ 25, 50, 100 ];

	/** Order line item meta: the pack choices, JSON. */
	public const ITEM_META = '_yp_sticker_pack';

	/**
	 * The designs. Sizes in inches. Fields a shopper can fill in:
	 *  - line:   one line of their own text (shop name, a short message)
	 *  - handle: an @handle or website
	 *  - qr:     a link printed as a QR code ('required' or 'optional')
	 *  - logo:   their logo image (optional)
	 * 'personal' => true always charges the personalized price (the
	 * design only makes sense with the shopper's own details).
	 * The drawing itself lives in assets/js/sticker-packs.js under the same key.
	 */
	public const DESIGNS = [
		'thank-you'   => [ 'name' => 'Thank You (script)',         'w' => 2, 'h' => 2, 'shape' => 'circle',         'fields' => [ 'line' => 'optional' ] ],
		'handmade'    => [ 'name' => 'Handmade With Love',         'w' => 2, 'h' => 2, 'shape' => 'circle',         'fields' => [ 'line' => 'optional' ] ],
		'small-biz'   => [ 'name' => 'Small Business, Big Thanks', 'w' => 2, 'h' => 2, 'shape' => 'circle',         'fields' => [ 'line' => 'optional' ] ],
		'appreciated' => [ 'name' => "You're Appreciated",         'w' => 2, 'h' => 2, 'shape' => 'circle',         'fields' => [ 'line' => 'optional' ] ],
		'review'      => [ 'name' => 'Leave a Review (QR)',        'w' => 2, 'h' => 2, 'shape' => 'circle',         'fields' => [ 'qr' => 'required', 'line' => 'optional' ], 'personal' => true ],
		'your-shop'   => [ 'name' => 'Your Shop (logo or QR)',     'w' => 2, 'h' => 2, 'shape' => 'circle',         'fields' => [ 'line' => 'required', 'handle' => 'optional', 'logo' => 'optional', 'qr' => 'optional' ], 'personal' => true ],
		'follow'      => [ 'name' => 'Follow Us (QR)',             'w' => 2, 'h' => 2, 'shape' => 'circle',         'fields' => [ 'handle' => 'required', 'qr' => 'optional' ], 'personal' => true ],
		'seal'        => [ 'name' => 'Box Seal',                   'w' => 1, 'h' => 3, 'shape' => 'rounded_square', 'fields' => [ 'line' => 'optional' ] ],
		'fragile'     => [ 'name' => 'Fragile',                    'w' => 3, 'h' => 2, 'shape' => 'rounded_square', 'fields' => [ 'line' => 'optional' ] ],
	];

	public const MAX_LINE   = 28;
	public const MAX_HANDLE = 30;

	public function __construct() {
		add_action( 'rest_api_init', [ $this, 'register_routes' ] );
	}

	public function register_routes(): void {
		register_rest_route( self::NAMESPACE, '/sticker-packs/options', [
			'methods'             => \WP_REST_Server::READABLE,
			'callback'            => [ $this, 'options' ],
			'permission_callback' => '__return_true',
		] );

		register_rest_route( self::NAMESPACE, '/sticker-packs', [
			'methods'             => \WP_REST_Server::CREATABLE,
			'callback'            => [ $this, 'submit' ],
			'permission_callback' => [ 'YeffoPrint_Rest_Security', 'guest_or_nonced_write' ],
		] );
	}

	/* ------------------------------------------------------------------
	 * Prices
	 * ---------------------------------------------------------------- */

	/** @return array{premade: array<int,float>, personal: array<int,float>, finish: array<int,float>} */
	public static function default_prices(): array {
		return [
			'premade'  => [ 25 => 7.0, 50 => 12.0, 100 => 20.0 ],
			'personal' => [ 25 => 10.0, 50 => 16.0, 100 => 26.0 ],
			// Extra for a specialty material (holographic, prism, metallic...).
			'finish'   => [ 25 => 2.0, 50 => 3.0, 100 => 5.0 ],
		];
	}

	/** @return array{premade: array<int,float>, personal: array<int,float>, finish: array<int,float>} */
	public static function get_prices(): array {
		$saved  = get_option( self::PRICES_OPTION, [] );
		$prices = self::default_prices();
		foreach ( $prices as $group => $by_pack ) {
			foreach ( $by_pack as $pack => $default ) {
				if ( isset( $saved[ $group ][ $pack ] ) && is_numeric( $saved[ $group ][ $pack ] ) ) {
					$prices[ $group ][ $pack ] = max( 0.0, round( (float) $saved[ $group ][ $pack ], 2 ) );
				}
			}
		}
		return $prices;
	}

	/** @param mixed $raw The admin app's { premade: {25: 7, ...}, personal: {...}, finish: {...} }. */
	public static function save_prices( $raw ): void {
		if ( ! is_array( $raw ) ) {
			return;
		}
		$prices = self::get_prices();
		foreach ( $prices as $group => $by_pack ) {
			foreach ( $by_pack as $pack => $current ) {
				$value = $raw[ $group ][ $pack ] ?? ( $raw[ $group ][ (string) $pack ] ?? null );
				if ( is_numeric( $value ) ) {
					$prices[ $group ][ $pack ] = max( 0.0, round( (float) $value, 2 ) );
				}
			}
		}
		update_option( self::PRICES_OPTION, $prices, false );
	}

	/** True for a material with an extra charge (holographic, prism, metallic...), which adds the pack's "finish" price. */
	public static function is_specialty_material( int $material_id ): bool {
		return $material_id && (float) get_post_meta( $material_id, YeffoPrint_Commerce_Record_Meta::PRICE_ADJUSTMENT, true ) > 0;
	}

	/** Price of one whole pack. */
	public static function pack_price( int $pack, bool $personal, int $material_id ): float {
		$prices = self::get_prices();
		if ( ! isset( $prices['premade'][ $pack ] ) ) {
			return 0.0;
		}
		$price = $personal ? $prices['personal'][ $pack ] : $prices['premade'][ $pack ];
		if ( self::is_specialty_material( $material_id ) ) {
			$price += $prices['finish'][ $pack ];
		}
		return round( $price, 2 );
	}

	/**
	 * The cart line's per-sticker price (WooCommerce's line quantity is
	 * the pack size, so price × quantity is the pack price), or null if
	 * the line isn't a valid pack.
	 */
	public static function unit_price_for_cart_item( array $cart_item ): ?float {
		$pack = (array) ( $cart_item[ YeffoPrint_Cart_Item_Keys::STICKER_PACK ] ?? [] );
		$size = (int) ( $pack['pack'] ?? 0 );
		if ( ! in_array( $size, self::PACK_SIZES, true ) ) {
			return null;
		}
		$price = self::pack_price( $size, ! empty( $pack['personal'] ), (int) ( $cart_item[ YeffoPrint_Cart_Item_Keys::MATERIAL_ID ] ?? 0 ) );
		return round( $price / $size, 4 );
	}

	/** Same shape as YeffoPrint_Sticker_Pricing::calculate()'s breakdown, for the order line's pricing snapshot. */
	public static function pricing_snapshot( array $cart_item ): ?array {
		$unit = self::unit_price_for_cart_item( $cart_item );
		if ( null === $unit ) {
			return null;
		}
		$pack = (array) $cart_item[ YeffoPrint_Cart_Item_Keys::STICKER_PACK ];
		$size = (int) $pack['pack'];

		return [
			'pack'                       => $size,
			'pack_price'                 => round( $unit * $size, 2 ),
			'unit_price_before_discount' => $unit,
			'discount_per_unit'          => 0.0,
			'applied_tier'               => null,
			'unit_price_after_discount'  => $unit,
			'quantity'                   => $size,
			'total'                      => round( $unit * $size, 2 ),
		];
	}

	/* ------------------------------------------------------------------
	 * Readable rows (cart, checkout, order)
	 * ---------------------------------------------------------------- */

	/** @return array<int, array{key: string, value: string}> */
	public static function display_rows( array $pack ): array {
		$design = self::DESIGNS[ $pack['design'] ?? '' ] ?? null;
		if ( ! $design ) {
			return [];
		}
		$rows = [
			[ 'key' => __( 'Sticker pack', 'yeffoprint-core' ), 'value' => sprintf( /* translators: 1: design name, 2: pack size */ __( '%1$s, pack of %2$d', 'yeffoprint-core' ), $design['name'], (int) $pack['pack'] ) ],
		];
		if ( ! empty( $pack['line'] ) ) {
			$rows[] = [ 'key' => __( 'Sticker text', 'yeffoprint-core' ), 'value' => (string) $pack['line'] ];
		}
		if ( ! empty( $pack['handle'] ) ) {
			$rows[] = [ 'key' => __( 'Handle / website', 'yeffoprint-core' ), 'value' => (string) $pack['handle'] ];
		}
		if ( ! empty( $pack['qr_url'] ) ) {
			$rows[] = [ 'key' => __( 'QR code link', 'yeffoprint-core' ), 'value' => (string) $pack['qr_url'] ];
		}
		if ( ! empty( $pack['logo_id'] ) ) {
			$rows[] = [ 'key' => __( 'Logo', 'yeffoprint-core' ), 'value' => __( 'Uploaded', 'yeffoprint-core' ) ];
		}
		return $rows;
	}

	/* ------------------------------------------------------------------
	 * REST
	 * ---------------------------------------------------------------- */

	public function options() {
		$materials = [];
		if ( class_exists( 'YeffoPrint_Commerce_Record_Meta' ) ) {
			foreach ( YeffoPrint_Commerce_Record_Meta::get_materials_for( 'sticker' ) as $post ) {
				$materials[] = [
					'id'        => $post->ID,
					'name'      => $post->post_title,
					'in_stock'  => (bool) get_post_meta( $post->ID, YeffoPrint_Commerce_Record_Meta::IN_STOCK, true ),
					'finish'    => YeffoPrint_Commerce_Record_Meta::swatch_finish( $post ),
					'specialty' => self::is_specialty_material( $post->ID ),
				];
			}
		}

		$designs = [];
		foreach ( self::DESIGNS as $key => $design ) {
			$designs[] = array_merge( [ 'key' => $key, 'personal' => false ], $design );
		}

		return rest_ensure_response( [
			'designs'    => $designs,
			'packs'      => self::PACK_SIZES,
			'prices'     => self::get_prices(),
			'materials'  => $materials,
			'max_line'   => self::MAX_LINE,
			'max_handle' => self::MAX_HANDLE,
			'paused'     => class_exists( 'YeffoPrint_Sales_Pause' ) && YeffoPrint_Sales_Pause::is_paused(),
		] );
	}

	public function submit( \WP_REST_Request $request ) {
		if ( ! function_exists( 'WC' ) ) {
			return new \WP_Error( 'yeffoprint_cart_unavailable', __( 'The cart is not available right now.', 'yeffoprint-core' ), [ 'status' => 503 ] );
		}

		if ( class_exists( 'YeffoPrint_Sales_Pause' ) && YeffoPrint_Sales_Pause::is_paused() ) {
			return new \WP_Error( 'yeffoprint_sales_paused', YeffoPrint_Sales_Pause::message(), [ 'status' => 403 ] );
		}

		// Same limit as the Sticker Designer: each add makes a request record.
		if ( YeffoPrint_Spam_Guard::over_limit( 'custom-stickers', 30, HOUR_IN_SECONDS ) ) {
			YeffoPrint_Spam_Guard::record( 'custom-stickers', 'Too many requests from one connection', '' );
			return new \WP_Error( 'yeffoprint_rate_limited', __( 'Too many requests sent recently. Please wait a few minutes and try again.', 'yeffoprint-core' ), [ 'status' => 429 ] );
		}

		$key    = sanitize_key( (string) $request->get_param( 'design' ) );
		$design = self::DESIGNS[ $key ] ?? null;
		if ( ! $design ) {
			return new \WP_Error( 'yeffoprint_invalid_pack_design', __( 'Please choose a sticker design.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}

		$pack = absint( $request->get_param( 'pack' ) );
		if ( ! in_array( $pack, self::PACK_SIZES, true ) ) {
			return new \WP_Error( 'yeffoprint_invalid_pack', __( 'Please choose a pack size.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}

		$material_id = absint( $request->get_param( 'material_id' ) );
		$material    = $material_id ? get_post( $material_id ) : null;
		if ( ! $material || 'yp_material' !== $material->post_type || 'publish' !== $material->post_status ) {
			return new \WP_Error( 'yeffoprint_invalid_material', __( 'Please choose a valid material.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}
		if ( ! (bool) get_post_meta( $material_id, YeffoPrint_Commerce_Record_Meta::IN_STOCK, true ) ) {
			return new \WP_Error( 'yeffoprint_material_out_of_stock', __( 'That material is currently out of stock. Please choose a different one.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}

		$fields = $design['fields'];
		$line   = isset( $fields['line'] ) ? mb_substr( sanitize_text_field( (string) $request->get_param( 'line' ) ), 0, self::MAX_LINE ) : '';
		$handle = isset( $fields['handle'] ) ? mb_substr( sanitize_text_field( (string) $request->get_param( 'handle' ) ), 0, self::MAX_HANDLE ) : '';
		$qr_url = isset( $fields['qr'] ) ? self::clean_url( (string) $request->get_param( 'qr_url' ) ) : '';
		$logo   = isset( $fields['logo'] ) ? absint( $request->get_param( 'logo_id' ) ) : 0;
		if ( $logo && 'attachment' !== get_post_type( $logo ) ) {
			$logo = 0;
		}

		$missing = [
			'line'   => [ $line, __( 'Please add your text.', 'yeffoprint-core' ) ],
			'handle' => [ $handle, __( 'Please add your @handle or website.', 'yeffoprint-core' ) ],
			'qr'     => [ $qr_url, __( 'Please add the link for your QR code (starting with https://).', 'yeffoprint-core' ) ],
		];
		foreach ( $missing as $field => [ $value, $message ] ) {
			if ( 'required' === ( $fields[ $field ] ?? '' ) && '' === $value ) {
				return new \WP_Error( 'yeffoprint_pack_missing_' . $field, $message, [ 'status' => 400 ] );
			}
		}
		if ( '' !== (string) $request->get_param( 'qr_url' ) && isset( $fields['qr'] ) && '' === $qr_url ) {
			return new \WP_Error( 'yeffoprint_pack_bad_qr', __( 'That QR code link doesn’t look right. Please use a full link starting with https://.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}

		// The print file and its preview, drawn by the page and uploaded
		// through /custom-orders/uploads first.
		$print_id   = absint( $request->get_param( 'print_id' ) );
		$preview_id = absint( $request->get_param( 'preview_id' ) );
		if ( ! $print_id || ! wp_attachment_is_image( $print_id ) ) {
			return new \WP_Error( 'yeffoprint_missing_artwork', __( 'Couldn’t create your sticker file. Please try again.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}
		if ( ! $preview_id || ! wp_attachment_is_image( $preview_id ) ) {
			$preview_id = $print_id;
		}

		$personal = ! empty( $design['personal'] ) || '' !== $line || '' !== $handle || '' !== $qr_url || $logo > 0;

		$size_id = self::custom_size_id();
		if ( ! $size_id ) {
			return new \WP_Error( 'yeffoprint_no_sticker_size', __( 'Sticker packs are not available right now.', 'yeffoprint-core' ), [ 'status' => 503 ] );
		}

		$pack_data = [
			'design'   => $key,
			'pack'     => $pack,
			'personal' => $personal,
			'line'     => $line,
			'handle'   => $handle,
			'qr_url'   => $qr_url,
			'logo_id'  => $logo,
		];

		if ( function_exists( 'wc_load_cart' ) ) {
			wc_load_cart();
		}
		if ( WC()->cart ) {
			WC()->cart->get_cart(); // Load the saved cart first, or the add is lost.
		}

		$instructions = implode( "\n", array_map( static function ( $row ) {
			return $row['key'] . ': ' . $row['value'];
		}, self::display_rows( $pack_data ) ) );

		$custom_order_id = wp_insert_post( [
			'post_type'   => 'yp_custom_order',
			'post_status' => 'draft', // Publishes once payment completes (class-custom-order-payment.php).
			'post_title'  => sprintf( /* translators: 1: design name, 2: date/time */ __( 'Sticker Pack (%1$s) — %2$s', 'yeffoprint-core' ), $design['name'], current_time( 'Y-m-d H:i' ) ),
		], true );
		if ( is_wp_error( $custom_order_id ) ) {
			return new \WP_Error( 'yeffoprint_custom_order_failed', __( "Couldn't add your stickers. Please try again.", 'yeffoprint-core' ), [ 'status' => 500 ] );
		}

		$sticker_design = [
			'border_in'      => 0,
			'corner_pct'     => 'circle' === $design['shape'] ? 0 : 12,
			'remove_bg'      => false,
			'white_underlay' => false,
			'width_in'       => (float) $design['w'],
			'height_in'      => (float) $design['h'],
			'preview_id'     => $preview_id,
			'enhanced'       => false,
		];

		$uploads = array_values( array_filter( [ $print_id, $logo ] ) );

		update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::ORDER_TYPE, 'sticker' );
		update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::SIZE_ID, $size_id );
		update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::MATERIAL_ID, $material_id );
		update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::QUANTITY, $pack );
		update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::STICKER_TYPE, 'die_cut' );
		update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::SHAPE, $design['shape'] );
		update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::CUSTOM_WIDTH_IN, (float) $design['w'] );
		update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::CUSTOM_HEIGHT_IN, (float) $design['h'] );
		update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::INSTRUCTIONS, $instructions );
		update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::ARTWORK_UPLOADS, $uploads );
		update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::STICKER_DESIGN, wp_json_encode( $sticker_design ) );
		update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::ACCESS_TOKEN, wp_generate_password( 40, false ) );

		$product_id = YeffoPrint_Custom_Sticker_Product::get_product_id();
		if ( ! $product_id ) {
			wp_delete_post( $custom_order_id, true );
			return new \WP_Error( 'yeffoprint_no_sticker_product', __( 'Sticker packs are not available right now.', 'yeffoprint-core' ), [ 'status' => 503 ] );
		}

		$cart_item_data = [
			YeffoPrint_Cart_Item_Keys::CUSTOM_ORDER_ID  => $custom_order_id,
			YeffoPrint_Cart_Item_Keys::SIZE_ID          => $size_id,
			YeffoPrint_Cart_Item_Keys::MATERIAL_ID      => $material_id,
			YeffoPrint_Cart_Item_Keys::STICKER_TYPE     => 'die_cut',
			YeffoPrint_Cart_Item_Keys::SHAPE            => $design['shape'],
			YeffoPrint_Cart_Item_Keys::CUSTOM_WIDTH_IN  => (float) $design['w'],
			YeffoPrint_Cart_Item_Keys::CUSTOM_HEIGHT_IN => (float) $design['h'],
			YeffoPrint_Cart_Item_Keys::TOTAL_QTY        => $pack,
			YeffoPrint_Cart_Item_Keys::STICKER_DESIGN   => $sticker_design,
			YeffoPrint_Cart_Item_Keys::STICKER_PACK     => $pack_data,
		];
		// Holographic: the art covers the whole sticker, so no bare holo border.
		if ( class_exists( 'YeffoPrint_Holographic_Vinyl' ) && YeffoPrint_Holographic_Vinyl::is_holographic( $material_id ) ) {
			$cart_item_data[ YeffoPrint_Cart_Item_Keys::HOLO_BORDER ] = 'no';
		}

		YeffoPrint_Cart_Pricing::allow_next_add( true );
		$cart_item_key = WC()->cart->add_to_cart( $product_id, $pack, 0, [], $cart_item_data );
		YeffoPrint_Cart_Pricing::allow_next_add( false );

		if ( ! $cart_item_key ) {
			wp_delete_post( $custom_order_id, true );
			return new \WP_Error( 'yeffoprint_add_to_cart_failed', __( "Couldn't add your stickers to your cart.", 'yeffoprint-core' ), [ 'status' => 400 ] );
		}

		return rest_ensure_response( [
			'success'      => true,
			'checkout_url' => wc_get_checkout_url(),
			'cart_count'   => WC()->cart->get_cart_contents_count(),
			'drawer_html'  => class_exists( 'YeffoPrint_Cart_Controller' ) ? YeffoPrint_Cart_Controller::drawer_html() : '',
		] );
	}

	/** A full http(s) link, or '' (a bare "mysite.com" gets https:// added). */
	public static function clean_url( string $raw ): string {
		$raw = trim( $raw );
		if ( '' === $raw ) {
			return '';
		}
		if ( ! preg_match( '#^https?://#i', $raw ) ) {
			$raw = 'https://' . $raw;
		}
		$url = esc_url_raw( $raw, [ 'http', 'https' ] );
		if ( '' === $url || ! wp_http_validate_url( $url ) || strlen( $url ) > 300 ) {
			return '';
		}
		return $url;
	}

	/** The published "Custom" sticker size (customer-entered inches), which every pack line uses with the design's own width and height. */
	public static function custom_size_id(): int {
		$ids = get_posts( [
			'post_type'      => 'yp_sticker_size',
			'post_status'    => 'publish',
			'posts_per_page' => 1,
			'fields'         => 'ids',
			'meta_key'       => YeffoPrint_Sticker_Size_Meta::IS_CUSTOM, // phpcs:ignore WordPress.DB.SlowDBQuery.slow_query_meta_key
			'meta_value'     => '1', // phpcs:ignore WordPress.DB.SlowDBQuery.slow_query_meta_value
		] );
		return $ids ? (int) $ids[0] : 0;
	}
}
