<?php
/**
 * Phone skins (/phone-skins/): printed, laminated vinyl skins for the
 * back of a phone, designed by the shopper (photo or pattern + text) on
 * a drawing of their phone (Jeff, 2026-12-13: "offer phone skins,
 * starting with iPhone ... let users make their own").
 *
 * Phone outlines come from Apple's published accessory dimensional
 * drawings (measurements only; the drawings themselves are never
 * shown). The geometry lives in phone-skin-models.json, made by
 * tools/phone-skins/export_data.py from tools/phone-skins/models.json:
 * per model the body size in mm, each cut piece ('back', 'camera') as a
 * path in mm from the body's top-left corner, and the phone drawing the
 * page shows. Every piece is a test fit until Jeff has cut it on a real
 * phone.
 *
 * Each skin becomes an ordinary Custom Stickers line (same anchor
 * product, yp_custom_order record, production screens), marked with the
 * PHONE_SKIN cart key. The browser uploads the print art (the whole
 * phone back plus 1/8" bleed, 300 ppi JPEG); the cut lines are made
 * here from the model's pieces, never taken from the browser, and saved
 * as the sticker design's 'cut' so the admin app's "Print PDF (cut
 * line)" button (YeffoPrint_Cut_Pdf) works with no extra code.
 *
 * Price: a flat price per skin by coverage (back + camera, or back
 * only), plus the skin material's price adjustment (Prism), less "$X off
 * each" once the cart has N or more skins. Phone skins have their own
 * pool: they never count toward sticker or label tiers. Every number is
 * in the admin app's Pricing screen.
 *
 * Until Jeff turns "Phone skins open" on, shoppers see "Coming soon"
 * (Jeff, 2026-12-13); shop managers see the designer and can order.
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Phone_Skins {

	private const NAMESPACE = 'yeffoprint-core/v1';

	public const OPTION = 'yeffoprint_phone_skins';

	/** Set only once the skin materials and the page both exist. */
	public const SEEDED_OPTION = 'yeffoprint_phone_skins_seeded';

	public const PAGE_SLUG = 'phone-skins';

	/** Order line item meta: the skin details, JSON. */
	public const ITEM_META = '_yp_phone_skin';

	/** Material scope for skin vinyl (Catalog > Materials "Used for"). */
	public const SCOPE = 'skin';

	/** Bleed around the phone back on the print file, inches. */
	public const MARGIN_IN = 0.125;

	public const COVERAGE = [
		'full' => 'Back + camera',
		'back' => 'Back only',
	];

	public const MAX_TEXT = 24;

	public const MAX_QTY = 50;

	public const DEFAULTS = [
		'enabled'    => false,
		'price_full' => 15.00,
		'price_back' => 12.00,
		// "$off each once the cart has threshold+ skins": 2 for $25, 3 for $33.
		'tiers'      => [
			[ 'threshold' => 2, 'type' => 'fixed', 'value' => 2.50 ],
			[ 'threshold' => 3, 'type' => 'fixed', 'value' => 4.00 ],
		],
		// Models shoppers can pick (keys of phone-skin-models.json). Managers see all.
		'models'     => [ 'iphone-duo', 'iphone-17-pro' ],
	];

	private static ?array $models = null;

	public function __construct() {
		add_action( 'rest_api_init', [ $this, 'register_routes' ] );
		add_action( 'init', [ $this, 'maybe_seed' ], 30 );
		add_filter( 'body_class', [ $this, 'body_class' ] );
		add_action( 'woocommerce_before_calculate_totals', [ $this, 'name_cart_lines' ], 5 );
	}

	/**
	 * Skin lines ride on the Custom Stickers product: name each line's
	 * product copy "Phone Skin for iPhone Duo" so the cart, checkout and
	 * the order line say what it is.
	 */
	public function name_cart_lines( $cart ): void {
		if ( ! $cart instanceof \WC_Cart ) {
			return;
		}
		foreach ( $cart->get_cart() as $item ) {
			$skin = $item[ YeffoPrint_Cart_Item_Keys::PHONE_SKIN ] ?? null;
			if ( is_array( $skin ) && isset( $item['data'] ) && $item['data'] instanceof \WC_Product ) {
				$item['data']->set_name( self::title( $skin ) );
			}
		}
	}

	/** "Coming soon" on the Phone Skins page for shoppers while skins are closed (phone-skins.css). */
	public function body_class( array $classes ): array {
		if ( is_page() && in_array( get_page_template_slug(), [ 'phone-skins', 'phone-skins.html' ], true ) && ! self::can_order() ) {
			$classes[] = 'yp-skins-soon';
		}
		return $classes;
	}

	/* ------------------------------------------------------------------
	 * Settings
	 * ---------------------------------------------------------------- */

	public static function settings(): array {
		$saved = get_option( self::OPTION, [] );
		$s     = array_merge( self::DEFAULTS, is_array( $saved ) ? $saved : [] );
		$s['enabled']    = (bool) $s['enabled'];
		$s['price_full'] = (float) $s['price_full'];
		$s['price_back'] = (float) $s['price_back'];
		$s['tiers']      = self::clean_tiers( $s['tiers'] );
		$s['models']     = array_values( array_intersect( array_map( 'strval', (array) $s['models'] ), array_keys( self::all_models() ) ) );
		return $s;
	}

	/** Saves what the admin app's Pricing screen sends; anything missing keeps its value. */
	public static function save_settings( array $raw ): void {
		$s = self::settings();
		if ( array_key_exists( 'enabled', $raw ) ) {
			$s['enabled'] = rest_sanitize_boolean( $raw['enabled'] );
		}
		foreach ( [ 'price_full', 'price_back' ] as $k ) {
			if ( isset( $raw[ $k ] ) && is_numeric( $raw[ $k ] ) ) {
				$s[ $k ] = round( min( 500, max( 0, (float) $raw[ $k ] ) ), 2 );
			}
		}
		if ( isset( $raw['tiers'] ) && is_array( $raw['tiers'] ) ) {
			$s['tiers'] = self::clean_tiers( $raw['tiers'] );
		}
		if ( isset( $raw['models'] ) && is_array( $raw['models'] ) ) {
			$s['models'] = array_values( array_intersect( array_map( 'strval', $raw['models'] ), array_keys( self::all_models() ) ) );
		}
		update_option( self::OPTION, $s, false );
	}

	private static function clean_tiers( $tiers ): array {
		$out = [];
		foreach ( is_array( $tiers ) ? $tiers : [] as $t ) {
			if ( ! is_array( $t ) ) {
				continue;
			}
			$threshold = absint( $t['threshold'] ?? 0 );
			$value     = round( (float) ( $t['value'] ?? 0 ), 2 );
			if ( $threshold < 2 || $value <= 0 ) {
				continue;
			}
			$out[ $threshold ] = [ 'threshold' => $threshold, 'type' => 'fixed', 'value' => min( 500, $value ) ];
		}
		ksort( $out );
		return array_values( $out );
	}

	/** Shoppers can order once Jeff opens it; shop managers can always test. */
	public static function is_open(): bool {
		return self::settings()['enabled'];
	}

	public static function can_order(): bool {
		return self::is_open() || current_user_can( 'manage_woocommerce' );
	}

	/* ------------------------------------------------------------------
	 * Phone models
	 * ---------------------------------------------------------------- */

	/** Every model in phone-skin-models.json, keyed by slug. */
	public static function all_models(): array {
		if ( null === self::$models ) {
			$raw          = file_get_contents( __DIR__ . '/phone-skin-models.json' ); // phpcs:ignore WordPress.WP.AlternativeFunctions.file_get_contents_file_get_contents -- bundled data file.
			$data         = json_decode( (string) $raw, true );
			self::$models = is_array( $data ) ? $data : [];
		}
		return self::$models;
	}

	/** Models this visitor can order: the ones Jeff turned on (managers see every model). */
	public static function models(): array {
		$all = self::all_models();
		if ( current_user_can( 'manage_woocommerce' ) ) {
			return $all;
		}
		return array_intersect_key( $all, array_flip( self::settings()['models'] ) );
	}

	public static function model( string $key ): ?array {
		$all = self::all_models();
		return $all[ $key ] ?? null;
	}

	/**
	 * The model's cut pieces for a coverage, as YeffoPrint_Cut_Pdf path
	 * text in inches on the print page (the phone back offset by the bleed).
	 */
	public static function cut_paths( array $model, string $coverage ): string {
		$keys = 'back' === $coverage ? [ 'back' ] : array_keys( (array) $model['pieces'] );
		$out  = [];
		foreach ( $keys as $k ) {
			$d = (string) ( $model['pieces'][ $k ]['d'] ?? '' );
			if ( '' === $d ) {
				continue;
			}
			$out[] = preg_replace_callback( '/(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/', static function ( $m ) {
				return self::in( (float) $m[1] / 25.4 + self::MARGIN_IN ) . ' ' . self::in( (float) $m[2] / 25.4 + self::MARGIN_IN );
			}, preg_replace( '/([MLZ])/', ' $1 ', $d ) );
		}
		return trim( preg_replace( '/\s+/', ' ', implode( ' ', $out ) ) );
	}

	private static function in( float $v ): string {
		return rtrim( rtrim( number_format( $v, 4, '.', '' ), '0' ), '.' );
	}

	/* ------------------------------------------------------------------
	 * Materials
	 * ---------------------------------------------------------------- */

	/** Skin vinyls: materials whose "Used for" is exactly Phone skins. @return \WP_Post[] */
	public static function materials(): array {
		if ( ! class_exists( 'YeffoPrint_Commerce_Record_Meta' ) ) {
			return [];
		}
		return get_posts( [
			'post_type'      => 'yp_material',
			'post_status'    => 'publish',
			'posts_per_page' => -1,
			'orderby'        => 'menu_order title',
			'order'          => 'ASC',
			'meta_key'       => YeffoPrint_Commerce_Record_Meta::SCOPE, // phpcs:ignore WordPress.DB.SlowDBQuery.slow_db_query_meta_key -- small admin table.
			'meta_value'     => self::SCOPE, // phpcs:ignore WordPress.DB.SlowDBQuery.slow_db_query_meta_value
		] );
	}

	public static function is_material( int $material_id ): bool {
		foreach ( self::materials() as $p ) {
			if ( $p->ID === $material_id ) {
				return true;
			}
		}
		return false;
	}

	/**
	 * The skin materials (Catalog > Materials, Used for "Phone skins") and
	 * the "Phone Skins" page, which shows "Coming soon" to shoppers until
	 * skins are opened. Each step checks before creating, and the done
	 * flag is set only when both exist, so a failed run simply tries again.
	 */
	public function maybe_seed(): void {
		if ( get_option( self::SEEDED_OPTION ) || ! post_type_exists( 'yp_material' ) || ! class_exists( 'YeffoPrint_Commerce_Record_Meta' ) ) {
			return;
		}

		if ( ! self::materials() ) {
			$materials = [
				[ 'Skin Vinyl Gloss', 'glossy', 0.0, 'Removable, bubble-free skin vinyl with a gloss laminate.' ],
				[ 'Skin Vinyl Matte', 'matte', 0.0, 'Removable, bubble-free skin vinyl with a matte laminate. No glare, hides fingerprints.' ],
				[ 'Skin Vinyl Prism', 'prism', 3.0, 'Skin vinyl with a holographic prism laminate that flashes rainbow colors in the light.' ],
			];
			$order = 70;
			foreach ( $materials as $m ) {
				$id = wp_insert_post( [
					'post_type'    => 'yp_material',
					'post_status'  => 'publish',
					'post_title'   => $m[0],
					'post_content' => $m[3],
					'menu_order'   => $order++,
				], true );
				if ( is_wp_error( $id ) || ! $id ) {
					continue;
				}
				update_post_meta( $id, YeffoPrint_Commerce_Record_Meta::SCOPE, self::SCOPE );
				update_post_meta( $id, YeffoPrint_Commerce_Record_Meta::SWATCH_FINISH, $m[1] );
				update_post_meta( $id, YeffoPrint_Commerce_Record_Meta::PRICE_ADJUSTMENT, $m[2] );
				update_post_meta( $id, YeffoPrint_Commerce_Record_Meta::IN_STOCK, 1 );
			}
		}

		if ( ! get_page_by_path( self::PAGE_SLUG ) ) {
			$page_id = wp_insert_post( [
				'post_type'   => 'page',
				'post_status' => 'publish',
				'post_title'  => __( 'Phone Skins', 'yeffoprint-core' ),
				'post_name'   => self::PAGE_SLUG,
			], true );
			if ( ! is_wp_error( $page_id ) && $page_id ) {
				update_post_meta( $page_id, '_wp_page_template', 'phone-skins' );
			}
		}

		if ( self::materials() && get_page_by_path( self::PAGE_SLUG ) ) {
			update_option( self::SEEDED_OPTION, 1, false );
		}
	}

	/* ------------------------------------------------------------------
	 * Prices
	 * ---------------------------------------------------------------- */

	/** Same keys as YeffoPrint_Sticker_Pricing::calculate(), so the cart, order snapshot and admin read it like any sticker line. */
	public static function breakdown( string $coverage, int $material_id, int $quantity, ?int $tier_quantity = null ): array {
		$s             = self::settings();
		$quantity      = max( 1, $quantity );
		$tier_quantity = max( $quantity, (int) $tier_quantity );
		$base          = 'back' === $coverage ? $s['price_back'] : $s['price_full'];
		$material      = $material_id ? (float) get_post_meta( $material_id, YeffoPrint_Commerce_Record_Meta::PRICE_ADJUSTMENT, true ) : 0.0;

		$applied = null;
		foreach ( $s['tiers'] as $tier ) {
			if ( $tier_quantity >= $tier['threshold'] ) {
				$applied = $tier;
			}
		}
		$discount = $applied ? min( $base, (float) $applied['value'] ) : 0.0;
		$before   = max( 0, $base + $material );
		$after    = max( 0, $base - $discount + $material );

		return [
			'size_base_price'            => $base,
			'material_adjustment'        => $material,
			'type_adjustment'            => 0.0,
			'shape_adjustment'           => 0.0,
			'unit_price_before_discount' => round( $before, 4 ),
			'discount_per_unit'          => round( $discount, 4 ),
			'applied_tier'               => $applied,
			'unit_price_after_discount'  => round( $after, 4 ),
			'quantity'                   => $quantity,
			'tier_quantity'              => $tier_quantity,
			'total'                      => round( $after * $quantity, 2 ),
		];
	}

	/** Skins in the cart, for the skin tiers. */
	public static function combined_quantity( ?\WC_Cart $cart = null ): int {
		$cart = $cart ?? ( function_exists( 'WC' ) ? WC()->cart : null );
		if ( ! $cart ) {
			return 0;
		}
		$total = 0;
		foreach ( $cart->get_cart() as $item ) {
			if ( ! empty( $item[ YeffoPrint_Cart_Item_Keys::PHONE_SKIN ] ) ) {
				$total += (int) ( $item[ YeffoPrint_Cart_Item_Keys::TOTAL_QTY ] ?? 0 );
			}
		}
		return $total;
	}

	/** A skin cart line's (or order line values') breakdown. */
	public static function calculate_for_cart_item( array $cart_item, ?int $tier_quantity = null ): ?array {
		$skin = (array) ( $cart_item[ YeffoPrint_Cart_Item_Keys::PHONE_SKIN ] ?? [] );
		$qty  = (int) ( $cart_item[ YeffoPrint_Cart_Item_Keys::TOTAL_QTY ] ?? 0 );
		if ( ! $skin || $qty < 1 ) {
			return null;
		}
		return self::breakdown( (string) ( $skin['coverage'] ?? 'full' ), (int) ( $cart_item[ YeffoPrint_Cart_Item_Keys::MATERIAL_ID ] ?? 0 ), $qty, $tier_quantity ?? max( $qty, self::combined_quantity() ) );
	}

	/* ------------------------------------------------------------------
	 * Display
	 * ---------------------------------------------------------------- */

	public static function title( array $skin ): string {
		/* translators: %s: phone model */
		return sprintf( __( 'Phone Skin for %s', 'yeffoprint-core' ), (string) ( $skin['model_name'] ?? __( 'phone', 'yeffoprint-core' ) ) );
	}

	/** @return array<int,array{key:string,value:string}> */
	public static function display_rows( array $skin ): array {
		$rows   = [];
		$rows[] = [ 'key' => __( 'Phone', 'yeffoprint-core' ), 'value' => (string) ( $skin['model_name'] ?? '' ) ];
		$rows[] = [ 'key' => __( 'Coverage', 'yeffoprint-core' ), 'value' => self::COVERAGE[ $skin['coverage'] ?? 'full' ] ?? self::COVERAGE['full'] ];
		$rows[] = [ 'key' => __( 'Design', 'yeffoprint-core' ), 'value' => 'photo' === ( $skin['design'] ?? '' ) ? __( 'Customer photo/art', 'yeffoprint-core' ) : __( 'Pattern', 'yeffoprint-core' ) . ( ! empty( $skin['pattern'] ) ? ' · ' . $skin['pattern'] : '' ) ];
		if ( ! empty( $skin['text'] ) ) {
			$rows[] = [ 'key' => __( 'Text', 'yeffoprint-core' ), 'value' => '“' . $skin['text'] . '”' ];
		}
		return $rows;
	}

	/* ------------------------------------------------------------------
	 * REST
	 * ---------------------------------------------------------------- */

	public function register_routes(): void {
		register_rest_route( self::NAMESPACE, '/phone-skins/options', [
			'methods'             => \WP_REST_Server::READABLE,
			'callback'            => [ $this, 'options' ],
			'permission_callback' => '__return_true',
		] );
		register_rest_route( self::NAMESPACE, '/phone-skins', [
			'methods'             => \WP_REST_Server::CREATABLE,
			'callback'            => [ $this, 'submit' ],
			'permission_callback' => '__return_true',
		] );
	}

	public function options() {
		$s      = self::settings();
		$models = [];
		foreach ( self::models() as $key => $m ) {
			$models[] = [
				'key'    => $key,
				'name'   => $m['name'],
				'w'      => (float) $m['w'],
				'h'      => (float) $m['h'],
				'pieces' => $m['pieces'],
				'art'    => $m['art'],
				'top'    => $m['top'],
				'live'   => in_array( $key, $s['models'], true ),
			];
		}
		$materials = array_map( static function ( \WP_Post $post ) {
			return [
				'id'               => $post->ID,
				'name'             => $post->post_title,
				'in_stock'         => (bool) get_post_meta( $post->ID, YeffoPrint_Commerce_Record_Meta::IN_STOCK, true ),
				'price_adjustment' => (float) get_post_meta( $post->ID, YeffoPrint_Commerce_Record_Meta::PRICE_ADJUSTMENT, true ),
				'finish'           => YeffoPrint_Commerce_Record_Meta::swatch_finish( $post ),
				'description'      => wp_strip_all_tags( $post->post_content ),
			];
		}, self::materials() );

		return rest_ensure_response( [
			'open'       => $s['enabled'],
			'can_order'  => self::can_order(),
			'paused'     => class_exists( 'YeffoPrint_Sales_Pause' ) && YeffoPrint_Sales_Pause::is_paused(),
			'models'     => $models,
			'materials'  => $materials,
			'coverage'   => self::COVERAGE,
			'pricing'    => [
				'full'  => $s['price_full'],
				'back'  => $s['price_back'],
				'tiers' => $s['tiers'],
			],
			'margin_in'  => self::MARGIN_IN,
			'max_text'   => self::MAX_TEXT,
			'max_qty'    => self::MAX_QTY,
			'in_cart'    => function_exists( 'WC' ) && WC()->cart ? self::combined_quantity() : 0,
		] );
	}

	private static function error( string $code, string $message, int $status = 400 ): \WP_Error {
		return new \WP_Error( 'yeffoprint_skin_' . $code, $message, [ 'status' => $status ] );
	}

	private static function image_id( $raw ): int {
		$id = absint( $raw );
		return $id && 'attachment' === get_post_type( $id ) && wp_attachment_is_image( $id ) ? $id : 0;
	}

	/**
	 * One skin: the model, coverage, vinyl, quantity and the uploaded
	 * print art + preview. Adds one Custom Stickers line.
	 */
	public function submit( \WP_REST_Request $request ) {
		if ( ! function_exists( 'WC' ) ) {
			return self::error( 'cart_unavailable', __( 'The cart is not available right now.', 'yeffoprint-core' ), 503 );
		}
		if ( class_exists( 'YeffoPrint_Sales_Pause' ) && YeffoPrint_Sales_Pause::is_paused() ) {
			return new \WP_Error( 'yeffoprint_sales_paused', YeffoPrint_Sales_Pause::message(), [ 'status' => 403 ] );
		}
		if ( ! self::can_order() ) {
			return self::error( 'closed', __( 'Phone skins aren’t open for orders yet. Check back soon!', 'yeffoprint-core' ), 403 );
		}
		if ( YeffoPrint_Spam_Guard::over_limit( 'custom-stickers', 30, HOUR_IN_SECONDS ) ) {
			YeffoPrint_Spam_Guard::record( 'custom-stickers', 'Too many requests from one connection', '' );
			return self::error( 'rate_limited', __( 'Too many requests sent recently. Please wait a few minutes and try again.', 'yeffoprint-core' ), 429 );
		}

		$key    = sanitize_key( (string) $request->get_param( 'model' ) );
		$models = self::models();
		$model  = $models[ $key ] ?? null;
		if ( ! $model ) {
			return self::error( 'model', __( 'Please pick your phone.', 'yeffoprint-core' ) );
		}
		$coverage = (string) $request->get_param( 'coverage' );
		if ( ! isset( self::COVERAGE[ $coverage ] ) ) {
			$coverage = 'full';
		}
		$material_id = absint( $request->get_param( 'material_id' ) );
		if ( ! self::is_material( $material_id ) || ! get_post_meta( $material_id, YeffoPrint_Commerce_Record_Meta::IN_STOCK, true ) ) {
			return self::error( 'material', __( 'Please choose a finish.', 'yeffoprint-core' ) );
		}
		$quantity = absint( $request->get_param( 'quantity' ) );
		if ( $quantity < 1 || $quantity > self::MAX_QTY ) {
			/* translators: %d: max skins */
			return self::error( 'quantity', sprintf( __( 'Please choose how many skins (1 to %d).', 'yeffoprint-core' ), self::MAX_QTY ) );
		}
		$print_id   = self::image_id( $request->get_param( 'print_id' ) );
		$preview_id = self::image_id( $request->get_param( 'preview_id' ) );
		if ( ! $print_id || ! $preview_id ) {
			return self::error( 'files', __( 'Couldn’t save your skin design. Please try again.', 'yeffoprint-core' ) );
		}
		$art_id = self::image_id( $request->get_param( 'art_id' ) );

		$design_kind = 'photo' === $request->get_param( 'design' ) ? 'photo' : 'pattern';
		$skin        = [
			'model'      => $key,
			'model_name' => (string) $model['name'],
			'coverage'   => $coverage,
			'design'     => $design_kind,
			'pattern'    => mb_substr( sanitize_text_field( (string) $request->get_param( 'pattern' ) ), 0, 30 ),
			'text'       => mb_substr( trim( sanitize_text_field( (string) $request->get_param( 'text' ) ) ), 0, self::MAX_TEXT ),
		];

		$w_in   = round( (float) $model['w'] / 25.4, 4 );
		$h_in   = round( (float) $model['h'] / 25.4, 4 );
		$m      = self::MARGIN_IN;
		$paths  = self::cut_paths( $model, $coverage );
		if ( ! YeffoPrint_Cut_Pdf::parse_paths( $paths ) ) {
			return self::error( 'cut', __( 'This phone isn’t ready for orders yet.', 'yeffoprint-core' ), 503 );
		}

		$size_id    = class_exists( 'YeffoPrint_Sticker_Packs' ) ? YeffoPrint_Sticker_Packs::custom_size_id() : 0;
		$product_id = YeffoPrint_Custom_Sticker_Product::get_product_id();
		if ( ! $size_id || ! $product_id ) {
			return self::error( 'unavailable', __( 'Phone skins aren’t available right now.', 'yeffoprint-core' ), 503 );
		}

		$instructions = implode( "\n", array_map( static function ( $row ) {
			return $row['key'] . ': ' . $row['value'];
		}, self::display_rows( $skin ) ) );
		$note = sanitize_textarea_field( (string) $request->get_param( 'instructions' ) );
		if ( '' !== $note ) {
			$instructions .= "\n" . __( 'Customer note', 'yeffoprint-core' ) . ': ' . $note;
		}

		$custom_order_id = wp_insert_post( [
			'post_type'   => 'yp_custom_order',
			'post_status' => 'draft', // Publishes once payment completes (class-custom-order-payment.php).
			/* translators: 1: phone model, 2: date/time */
			'post_title'  => sprintf( __( 'Phone Skin: %1$s — %2$s', 'yeffoprint-core' ), $model['name'], current_time( 'Y-m-d H:i' ) ),
		], true );
		if ( is_wp_error( $custom_order_id ) ) {
			return self::error( 'record', __( 'Couldn’t add your skin. Please try again.', 'yeffoprint-core' ), 500 );
		}

		$design = [
			'border_in'      => 0,
			'corner_pct'     => 0,
			'remove_bg'      => false,
			'white_underlay' => false,
			'width_in'       => $w_in,
			'height_in'      => $h_in,
			'preview_id'     => $preview_id,
			'enhanced'       => false,
		];
		$saved_design = $design + [
			'cut' => [
				'file_id' => $print_id,
				'page_w'  => round( $w_in + 2 * $m, 4 ),
				'page_h'  => round( $h_in + 2 * $m, 4 ),
				'trim'    => [ $m, $m, $w_in, $h_in ],
				'paths'   => $paths,
			],
		];

		update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::ORDER_TYPE, 'sticker' );
		update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::SIZE_ID, $size_id );
		update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::MATERIAL_ID, $material_id );
		update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::QUANTITY, $quantity );
		update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::STICKER_TYPE, 'die_cut' );
		update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::SHAPE, 'custom' );
		update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::CUSTOM_WIDTH_IN, $w_in );
		update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::CUSTOM_HEIGHT_IN, $h_in );
		update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::INSTRUCTIONS, $instructions );
		update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::ARTWORK_UPLOADS, array_values( array_filter( [ $preview_id, $art_id, $print_id ] ) ) );
		update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::STICKER_DESIGN, wp_json_encode( $saved_design ) );
		update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::ACCESS_TOKEN, wp_generate_password( 40, false ) );
		if ( rest_sanitize_boolean( $request->get_param( 'proof_requested' ) ) ) {
			update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::PROOF_REQUESTED, 1 );
		}

		if ( function_exists( 'wc_load_cart' ) ) {
			wc_load_cart();
		}
		if ( WC()->cart ) {
			WC()->cart->get_cart(); // Load the saved cart first, or the add is lost.
		}

		$cart_item_data = [
			YeffoPrint_Cart_Item_Keys::CUSTOM_ORDER_ID  => $custom_order_id,
			YeffoPrint_Cart_Item_Keys::SIZE_ID          => $size_id,
			YeffoPrint_Cart_Item_Keys::MATERIAL_ID      => $material_id,
			YeffoPrint_Cart_Item_Keys::STICKER_TYPE     => 'die_cut',
			YeffoPrint_Cart_Item_Keys::SHAPE            => 'custom',
			YeffoPrint_Cart_Item_Keys::CUSTOM_WIDTH_IN  => $w_in,
			YeffoPrint_Cart_Item_Keys::CUSTOM_HEIGHT_IN => $h_in,
			YeffoPrint_Cart_Item_Keys::TOTAL_QTY        => $quantity,
			YeffoPrint_Cart_Item_Keys::STICKER_DESIGN   => $design,
			YeffoPrint_Cart_Item_Keys::PHONE_SKIN       => $skin,
		];

		YeffoPrint_Cart_Pricing::allow_next_add( true );
		$cart_item_key = WC()->cart->add_to_cart( $product_id, $quantity, 0, [], $cart_item_data );
		YeffoPrint_Cart_Pricing::allow_next_add( false );

		if ( ! $cart_item_key ) {
			wp_delete_post( $custom_order_id, true );
			return self::error( 'add_failed', __( 'Couldn’t add your skin to your cart.', 'yeffoprint-core' ) );
		}

		return rest_ensure_response( [
			'success'      => true,
			'checkout_url' => wc_get_checkout_url(),
			'cart_count'   => WC()->cart->get_cart_contents_count(),
			'drawer_html'  => class_exists( 'YeffoPrint_Cart_Controller' ) ? YeffoPrint_Cart_Controller::drawer_html() : '',
		] );
	}
}
