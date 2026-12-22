<?php
/**
 * Window decals (/window-decals/): store hours for a shop door, and a
 * logo or lettering for the shop window (Jeff approved the mockups and
 * prices 2026-12-21).
 *
 * The page (window-decals.js) lays everything out in inches and sends
 * the shapes; this class checks them, prices the decal and saves a
 * Custom Stickers line (same anchor product and yp_custom_order record
 * as car decal lettering), marked with the WINDOW_DECAL cart key.
 *
 *  - Styles: 'letter' (just the letters), 'frame' (letters + a border),
 *    'panel' (letters printed on a solid color, cut as one piece).
 *  - Side of the glass: 'out', or 'in' = cut in reverse and stuck to the
 *    inside. Jeff has no white ink (2026-12-21), so inside decals are
 *    bare white vinyl only: no color, full-color logo or panel.
 *  - Logo: 'mono' (traced, same color as the letters) or 'full' (printed,
 *    then cut around).
 *
 * Price: base + rate x width x height, up to the next whole dollar, no
 * bulk tiers. An hours decal and a window decal in the same cart take
 * the set discount off, once per pair, as a cart fee. The colors and the
 * vinyl are car decal lettering's (class-car-decals.php).
 *
 * Closed ("Coming soon") to shoppers until Jeff turns it on in
 * Pricing > Window Decals; shop managers can order to test.
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Window_Decals {

	private const NAMESPACE = 'yeffoprint-core/v1';

	public const OPTION = 'yeffoprint_window_decals';

	public const SEEDED_OPTION = 'yeffoprint_window_decals_seeded';

	public const PAGE_SLUG = 'window-decals';

	/** Order line item meta: the decal details, JSON. */
	public const ITEM_META = '_yp_window_decal';

	public const KINDS = [
		'hours'  => 'Store hours',
		'window' => 'Logo or lettering',
	];

	public const STYLES = [
		'letter' => 'Lettering, no background',
		'frame'  => 'Lettering in a frame',
		'panel'  => 'Solid panel',
	];

	public const SIDES = [
		'out' => 'Outside of the glass',
		'in'  => 'Inside of the glass (cut in reverse)',
	];

	/** Name fonts, by YeffoPrint_Car_Decals::FONTS key. */
	public const FONTS = [ 'serif', 'bold', 'block', 'tall', 'script' ];

	public const HOURS_SIZES = [
		[ 'name' => 'Small', 'w' => 8, 'h' => 10 ],
		[ 'name' => 'Medium', 'w' => 12, 'h' => 15 ],
		[ 'name' => 'Large', 'w' => 17, 'h' => 21 ],
	];

	public const WINDOW_WIDTHS = [ 24, 36, 48 ];

	/** Clear page around the decal; the weeding box sits WEED_IN outside the letters. Matches window-decals.js. */
	public const MARGIN_IN = 0.35;
	public const WEED_IN   = 0.25;

	public const MIN_SIDE_IN = 3.0;

	/** Letters shorter than this can't be weeded or put on cleanly. */
	public const MIN_LETTER_IN = 0.3;

	/** Panel letters are printed, not cut, so they only have to be readable. */
	public const MIN_PRINTED_LETTER_IN = 0.15;

	public const MAX_LINES      = 4;
	public const MAX_TEXT_CHARS = 60;
	public const MAX_ROWS       = 14;

	public const DEFAULTS = [
		'enabled'      => false,
		'base'         => 10.00,
		'rate'         => 0.09,
		'set_discount' => 10.00,
		// 17" plus the page margin just fits Jeff's 17.75" print width.
		'max_short'    => 17.0,
		'max_long'     => 48.0,
	];

	public function __construct() {
		add_action( 'rest_api_init', [ $this, 'register_routes' ] );
		add_action( 'init', [ $this, 'maybe_seed' ], 30 );
		add_action( 'woocommerce_cart_calculate_fees', [ $this, 'apply_set_discount' ], 5 );
		add_filter( 'body_class', [ $this, 'body_class' ] );
	}

	/** "Coming soon" for shoppers while closed (same styles as car decals, car-decals.css). */
	public function body_class( array $classes ): array {
		if ( is_page() && in_array( get_page_template_slug(), [ 'window-decals', 'window-decals.html' ], true ) && ! self::can_order() ) {
			$classes[] = 'yp-decals-soon';
		}
		return $classes;
	}

	/** Once: the page, showing "Coming soon" until opened. */
	public function maybe_seed(): void {
		if ( get_option( self::SEEDED_OPTION ) ) {
			return;
		}
		update_option( self::SEEDED_OPTION, 1 );
		if ( get_page_by_path( self::PAGE_SLUG ) ) {
			return;
		}
		$page_id = wp_insert_post( [
			'post_type'   => 'page',
			'post_status' => 'publish',
			'post_title'  => __( 'Window Decals', 'yeffoprint-core' ),
			'post_name'   => self::PAGE_SLUG,
		], true );
		if ( ! is_wp_error( $page_id ) && $page_id ) {
			update_post_meta( $page_id, '_wp_page_template', 'window-decals' );
		}
	}

	/* ------------------------------------------------------------------
	 * Settings
	 * ---------------------------------------------------------------- */

	public static function settings(): array {
		$saved = get_option( self::OPTION, [] );
		$s     = array_merge( self::DEFAULTS, is_array( $saved ) ? array_intersect_key( $saved, self::DEFAULTS ) : [] );
		$s['enabled'] = (bool) $s['enabled'];
		foreach ( [ 'base', 'rate', 'set_discount', 'max_short', 'max_long' ] as $k ) {
			$s[ $k ] = (float) $s[ $k ];
		}
		return $s;
	}

	/** Saves what the admin app's Pricing screen sends; anything missing keeps its value. */
	public static function save_settings( array $raw ): void {
		$s = self::settings();
		if ( array_key_exists( 'enabled', $raw ) ) {
			$s['enabled'] = rest_sanitize_boolean( $raw['enabled'] );
		}
		$bounds = [
			'base'         => [ 0, 500 ],
			'rate'         => [ 0, 10 ],
			'set_discount' => [ 0, 100 ],
			'max_short'    => [ self::MIN_SIDE_IN, floor( YeffoPrint_Cut_Pdf::print_width() - 2 * self::MARGIN_IN ) ],
			'max_long'     => [ self::MIN_SIDE_IN, 120 ],
		];
		foreach ( $bounds as $k => $b ) {
			if ( isset( $raw[ $k ] ) && is_numeric( $raw[ $k ] ) ) {
				$s[ $k ] = round( min( $b[1], max( $b[0], (float) $raw[ $k ] ) ), 4 );
			}
		}
		$s['max_long'] = max( $s['max_long'], $s['max_short'] );
		update_option( self::OPTION, $s, false );
	}

	public static function can_order(): bool {
		return self::settings()['enabled'] || current_user_can( 'manage_woocommerce' );
	}

	/* ------------------------------------------------------------------
	 * Prices
	 * ---------------------------------------------------------------- */

	/** Why a decal of this size can't be made, or ''. */
	public static function size_problem( float $w, float $h ): string {
		$s     = self::settings();
		$short = min( $w, $h );
		if ( $short < self::MIN_SIDE_IN - 0.005 ) {
			/* translators: %s: inches */
			return sprintf( __( 'Window decals need to be at least %s″ on each side.', 'yeffoprint-core' ), self::num( self::MIN_SIDE_IN ) );
		}
		if ( $short > $s['max_short'] + 0.005 || max( $w, $h ) > $s['max_long'] + 0.005 ) {
			/* translators: 1: short side inches, 2: long side inches */
			return sprintf( __( 'Window decals can be up to %1$s″ × %2$s″ in one piece. Contact us for bigger ones.', 'yeffoprint-core' ), self::num( $s['max_short'] ), self::num( $s['max_long'] ) );
		}
		return '';
	}

	public static function size_price( float $w, float $h ): float {
		$s = self::settings();
		return (float) ceil( round( $s['base'] + $s['rate'] * max( 0, $w ) * max( 0, $h ), 4 ) );
	}

	/** Same keys as YeffoPrint_Sticker_Pricing::calculate(), so the cart, order snapshot and admin read it like any sticker line. */
	public static function calculate_for_cart_item( array $cart_item ): ?array {
		$qty = (int) ( $cart_item[ YeffoPrint_Cart_Item_Keys::TOTAL_QTY ] ?? 0 );
		$w   = (float) ( $cart_item[ YeffoPrint_Cart_Item_Keys::CUSTOM_WIDTH_IN ] ?? 0 );
		$h   = (float) ( $cart_item[ YeffoPrint_Cart_Item_Keys::CUSTOM_HEIGHT_IN ] ?? 0 );
		if ( $qty < 1 || $w <= 0 || $h <= 0 ) {
			return null;
		}
		$each = self::size_price( $w, $h );
		return [
			'size_base_price'            => $each,
			'material_adjustment'        => 0.0,
			'type_adjustment'            => 0.0,
			'shape_adjustment'           => 0.0,
			'unit_price_before_discount' => $each,
			'discount_per_unit'          => 0.0,
			'applied_tier'               => null,
			'unit_price_after_discount'  => $each,
			'quantity'                   => $qty,
			'tier_quantity'              => $qty,
			'total'                      => round( $each * $qty, 2 ),
		];
	}

	/** The door + window set price: the discount once for each hours decal that has a window decal to go with it. */
	public function apply_set_discount( \WC_Cart $cart ): void {
		$discount = self::settings()['set_discount'];
		if ( $discount <= 0 || ( is_admin() && ! defined( 'DOING_AJAX' ) ) ) {
			return;
		}
		$count = [ 'hours' => 0, 'window' => 0 ];
		foreach ( $cart->get_cart() as $item ) {
			$kind = $item[ YeffoPrint_Cart_Item_Keys::WINDOW_DECAL ]['kind'] ?? '';
			if ( isset( $count[ $kind ] ) ) {
				$count[ $kind ] += (int) ( $item[ YeffoPrint_Cart_Item_Keys::TOTAL_QTY ] ?? 0 );
			}
		}
		$sets = min( $count );
		if ( $sets > 0 ) {
			$cart->add_fee( __( 'Door + window set savings', 'yeffoprint-core' ), -round( $discount * $sets, 2 ), false );
		}
	}

	/* ------------------------------------------------------------------
	 * Display
	 * ---------------------------------------------------------------- */

	private static function num( float $v ): string {
		return rtrim( rtrim( number_format( $v, 2, '.', '' ), '0' ), '.' );
	}

	public static function title( array $decal ): string {
		return 'hours' === ( $decal['kind'] ?? '' ) ? __( 'Store Hours Decal', 'yeffoprint-core' ) : __( 'Window Decal', 'yeffoprint-core' );
	}

	/** @return array<int,array{key:string,value:string}> */
	public static function display_rows( array $decal ): array {
		$rows = [
			[ 'key' => __( 'Decal', 'yeffoprint-core' ), 'value' => self::KINDS[ $decal['kind'] ?? '' ] ?? '' ],
			[ 'key' => __( 'Decal size', 'yeffoprint-core' ), 'value' => self::num( (float) ( $decal['width_in'] ?? 0 ) ) . '″ × ' . self::num( (float) ( $decal['height_in'] ?? 0 ) ) . '″' ],
			[ 'key' => __( 'Goes on', 'yeffoprint-core' ), 'value' => self::SIDES[ $decal['side'] ?? '' ] ?? '' ],
			[ 'key' => __( 'Style', 'yeffoprint-core' ), 'value' => self::STYLES[ $decal['style'] ?? '' ] ?? '' ],
		];
		foreach ( (array) ( $decal['lines'] ?? [] ) as $i => $line ) {
			/* translators: %d: line number */
			$rows[] = [ 'key' => 'hours' === ( $decal['kind'] ?? '' ) ? __( 'Name', 'yeffoprint-core' ) : sprintf( __( 'Line %d', 'yeffoprint-core' ), $i + 1 ), 'value' => (string) $line ];
		}
		$hours = [];
		foreach ( (array) ( $decal['rows'] ?? [] ) as $row ) {
			$day = (string) ( $row['day'] ?? '' );
			// A split day's second row has no day of its own: "Mon – Fri 11am – 2pm and 5pm – 9pm".
			if ( '' === $day && $hours ) {
				$hours[ count( $hours ) - 1 ] .= ' and ' . ( $row['time'] ?? '' );
			} else {
				$hours[] = trim( $day . ' ' . ( $row['time'] ?? '' ) );
			}
		}
		if ( $hours ) {
			$rows[] = [ 'key' => __( 'Hours', 'yeffoprint-core' ), 'value' => implode( '; ', $hours ) ];
		}
		if ( ! empty( $decal['foot'] ) ) {
			$rows[] = [ 'key' => __( 'Bottom line', 'yeffoprint-core' ), 'value' => (string) $decal['foot'] ];
		}
		if ( ! empty( $decal['logo'] ) ) {
			$rows[] = [ 'key' => __( 'Logo', 'yeffoprint-core' ), 'value' => 'full' === $decal['logo'] ? __( 'Full color', 'yeffoprint-core' ) : __( 'One color', 'yeffoprint-core' ) ];
		}
		if ( ! empty( $decal['lines'] ) ) {
			$rows[] = [ 'key' => __( 'Font', 'yeffoprint-core' ), 'value' => YeffoPrint_Car_Decals::FONTS[ $decal['font'] ?? '' ] ?? '' ];
		}
		$rows[] = [ 'key' => __( 'Color', 'yeffoprint-core' ), 'value' => ( $decal['color'] ?? '' ) . ( ! empty( $decal['panel'] ) ? ' ' . __( 'on a panel in', 'yeffoprint-core' ) . ' ' . $decal['panel'] : '' ) ];
		return array_values( array_filter( $rows, static function ( $r ) { return '' !== $r['value']; } ) );
	}

	/* ------------------------------------------------------------------
	 * REST
	 * ---------------------------------------------------------------- */

	public function register_routes(): void {
		register_rest_route( self::NAMESPACE, '/window-decals/options', [
			'methods'             => \WP_REST_Server::READABLE,
			'callback'            => [ $this, 'options' ],
			'permission_callback' => '__return_true',
		] );
		register_rest_route( self::NAMESPACE, '/window-decals/add', [
			'methods'             => \WP_REST_Server::CREATABLE,
			'callback'            => [ $this, 'add' ],
			'permission_callback' => '__return_true',
		] );
	}

	public function options() {
		$s = self::settings();
		return rest_ensure_response( [
			'open'               => $s['enabled'],
			'can_order'          => self::can_order(),
			'paused'             => class_exists( 'YeffoPrint_Sales_Pause' ) && YeffoPrint_Sales_Pause::is_paused(),
			'available'          => (bool) YeffoPrint_Car_Decals::lettering_material_id(),
			'colors'             => YeffoPrint_Car_Decals::settings()['colors'],
			'fonts'              => self::FONTS,
			'base'               => $s['base'],
			'rate'               => $s['rate'],
			'set_discount'       => $s['set_discount'],
			'min_side'           => self::MIN_SIDE_IN,
			'max_short'          => $s['max_short'],
			'max_long'           => $s['max_long'],
			'min_letter'         => self::MIN_LETTER_IN,
			'min_printed_letter' => self::MIN_PRINTED_LETTER_IN,
			'max_lines'          => self::MAX_LINES,
			'max_chars'          => self::MAX_TEXT_CHARS,
			'hours_sizes'        => self::HOURS_SIZES,
			'window_widths'      => self::WINDOW_WIDTHS,
		] );
	}

	private static function error( string $code, string $message, int $status = 400 ): \WP_Error {
		return new \WP_Error( 'yeffoprint_window_decal_' . $code, $message, [ 'status' => $status ] );
	}

	private static function text( $raw ): string {
		return mb_substr( trim( sanitize_text_field( (string) $raw ) ), 0, self::MAX_TEXT_CHARS );
	}

	/** Checks one decal from the page and adds it to the cart. */
	public function add( \WP_REST_Request $request ) {
		if ( ! function_exists( 'WC' ) ) {
			return self::error( 'cart_unavailable', __( 'The cart is not available right now.', 'yeffoprint-core' ), 503 );
		}
		if ( class_exists( 'YeffoPrint_Sales_Pause' ) && YeffoPrint_Sales_Pause::is_paused() ) {
			return new \WP_Error( 'yeffoprint_sales_paused', YeffoPrint_Sales_Pause::message(), [ 'status' => 403 ] );
		}
		if ( ! self::can_order() ) {
			return self::error( 'closed', __( 'Window decals aren’t open for orders yet. Check back soon!', 'yeffoprint-core' ), 403 );
		}
		if ( YeffoPrint_Spam_Guard::over_limit( 'custom-stickers', 30, HOUR_IN_SECONDS ) ) {
			YeffoPrint_Spam_Guard::record( 'custom-stickers', 'Too many requests from one connection', '' );
			return self::error( 'rate_limited', __( 'Too many requests sent recently. Please wait a few minutes and try again.', 'yeffoprint-core' ), 429 );
		}
		$material_id = YeffoPrint_Car_Decals::lettering_material_id();
		$size_id     = class_exists( 'YeffoPrint_Sticker_Packs' ) ? YeffoPrint_Sticker_Packs::custom_size_id() : 0;
		$product_id  = YeffoPrint_Custom_Sticker_Product::get_product_id();
		if ( ! $material_id || ! $size_id || ! $product_id || ! get_post_meta( $material_id, YeffoPrint_Commerce_Record_Meta::IN_STOCK, true ) ) {
			return self::error( 'unavailable', __( 'Window decals aren’t available right now.', 'yeffoprint-core' ), 503 );
		}

		$pick = static function ( string $key, array $allowed ) use ( $request ): string {
			$v = sanitize_key( (string) $request->get_param( $key ) );
			return in_array( $v, $allowed, true ) ? $v : '';
		};
		$kind  = $pick( 'kind', array_keys( self::KINDS ) );
		$style = $pick( 'style', array_keys( self::STYLES ) );
		$side  = $pick( 'side', array_keys( self::SIDES ) );
		$font  = $pick( 'font', self::FONTS );
		$logo  = $pick( 'logo_mode', [ 'mono', 'full' ] );
		if ( '' === $kind || '' === $style || '' === $side || '' === $font ) {
			return self::error( 'choices', __( 'Some choices are missing. Please refresh the page and try again.', 'yeffoprint-core' ) );
		}

		$palette = [];
		foreach ( YeffoPrint_Car_Decals::settings()['colors'] as $c ) {
			$palette[ $c['hex'] ] = $c['name'];
		}
		$hex   = strtoupper( (string) sanitize_hex_color( (string) $request->get_param( 'color' ) ) );
		$panel = 'panel' === $style ? strtoupper( (string) sanitize_hex_color( (string) $request->get_param( 'panel' ) ) ) : '';
		if ( ! isset( $palette[ $hex ] ) || ( 'panel' === $style && ( ! isset( $palette[ $panel ] ) || $panel === $hex ) ) ) {
			return self::error( 'color', __( 'Please pick your colors.', 'yeffoprint-core' ) );
		}
		if ( 'in' === $side && ( '#FFFFFF' !== $hex || 'panel' === $style || 'full' === $logo ) ) {
			return self::error( 'inside', __( 'Decals for the inside of the glass come in white lettering only. Pick outside for color.', 'yeffoprint-core' ) );
		}

		$w       = round( (float) $request->get_param( 'width_in' ), 2 );
		$h       = round( (float) $request->get_param( 'height_in' ), 2 );
		$problem = self::size_problem( $w, $h );
		if ( '' !== $problem ) {
			return self::error( 'size', $problem );
		}
		$min_letter = round( (float) $request->get_param( 'min_letter_in' ), 2 );
		if ( $min_letter > 0 && $min_letter < ( 'panel' === $style ? self::MIN_PRINTED_LETTER_IN : self::MIN_LETTER_IN ) ) {
			return self::error( 'small', __( 'Some letters are too small to make at this size. Pick a bigger size or use less text.', 'yeffoprint-core' ) );
		}
		$quantity = absint( $request->get_param( 'quantity' ) );
		if ( $quantity < 1 || $quantity > 100 ) {
			return self::error( 'quantity', __( 'Please choose how many decals (1 to 100).', 'yeffoprint-core' ) );
		}

		$lines = array_values( array_filter( array_map( [ __CLASS__, 'text' ], array_slice( (array) $request->get_param( 'lines' ), 0, self::MAX_LINES ) ), 'strlen' ) );
		$rows  = [];
		foreach ( 'hours' === $kind ? array_slice( (array) $request->get_param( 'rows' ), 0, self::MAX_ROWS ) : [] as $row ) {
			$row = (array) $row;
			if ( '' !== self::text( $row['time'] ?? '' ) ) {
				$rows[] = [ 'day' => self::text( $row['day'] ?? '' ), 'time' => self::text( $row['time'] ) ];
			}
		}
		if ( 'hours' === $kind ? ! $rows : ( ! $lines && '' === $logo ) ) {
			return self::error( 'text', 'hours' === $kind ? __( 'Please add your hours.', 'yeffoprint-core' ) : __( 'Please add your text or a logo.', 'yeffoprint-core' ) );
		}

		// The shapes, in inches on a page MARGIN_IN bigger than the decal all round.
		$paths     = (string) $request->get_param( 'paths' );
		$logo_cut  = (string) $request->get_param( 'logo_cut' );
		$bad_file  = self::error( 'paths', __( 'Couldn’t prepare your print file. Please refresh the page and try again.', 'yeffoprint-core' ) );
		$has_paths = '' !== trim( $paths );
		if ( ( ! $has_paths && 'full' !== $logo ) || ( $has_paths && ! self::paths_fit( $paths, $w, $h ) ) ) {
			return $bad_file;
		}
		$image = null;
		if ( 'full' === $logo ) {
			$box      = array_map( 'floatval', array_values( (array) $request->get_param( 'logo_box' ) ) );
			$print_id = absint( $request->get_param( 'logo_print_id' ) );
			$page     = 2 * self::MARGIN_IN + 0.02;
			if ( 4 !== count( $box ) || min( $box ) < -0.02 || $box[2] <= 0 || $box[3] <= 0 || $box[0] + $box[2] > $w + $page || $box[1] + $box[3] > $h + $page || ! $print_id || ! wp_attachment_is_image( $print_id ) ) {
				return $bad_file;
			}
			if ( 'panel' !== $style && ! self::paths_fit( $logo_cut, $w, $h ) ) {
				return $bad_file;
			}
			$image = [ 'file_id' => $print_id, 'box' => array_map( static function ( $v ) { return round( $v, 4 ); }, $box ) ];
		}

		$preview_id = absint( $request->get_param( 'preview_id' ) );
		if ( ! $preview_id || ! wp_attachment_is_image( $preview_id ) ) {
			return self::error( 'preview', __( 'Couldn’t save your preview. Please try again.', 'yeffoprint-core' ) );
		}
		$original_id = $logo ? absint( $request->get_param( 'logo_original_id' ) ) : 0;
		if ( $original_id && 'attachment' !== get_post_type( $original_id ) ) {
			$original_id = 0;
		}

		$decal = [
			'kind'          => $kind,
			'width_in'      => $w,
			'height_in'     => $h,
			'side'          => $side,
			'style'         => $style,
			'font'          => $font,
			'lines'         => $lines,
			'rows'          => $rows,
			'foot'          => 'hours' === $kind ? self::text( $request->get_param( 'foot' ) ) : '',
			'color'         => $palette[ $hex ],
			'panel'         => $panel ? $palette[ $panel ] : '',
			'logo'          => $logo,
			'min_letter_in' => $min_letter,
		];

		$instructions = implode( "\n", array_map( static function ( $row ) {
			return $row['key'] . ': ' . $row['value'];
		}, self::display_rows( $decal ) ) );
		$note = sanitize_textarea_field( (string) $request->get_param( 'instructions' ) );
		if ( '' !== $note ) {
			$instructions .= "\n" . __( 'Customer note', 'yeffoprint-core' ) . ': ' . mb_substr( $note, 0, 1000 );
		}

		$custom_order_id = wp_insert_post( [
			'post_type'   => 'yp_custom_order',
			'post_status' => 'draft', // Publishes once payment completes (class-custom-order-payment.php).
			'post_title'  => sprintf( '%s: %s — %s', self::title( $decal ), mb_substr( $lines[0] ?? __( 'Logo', 'yeffoprint-core' ), 0, 30 ), current_time( 'Y-m-d H:i' ) ),
		], true );
		if ( is_wp_error( $custom_order_id ) ) {
			return self::error( 'record', __( 'Couldn’t add your decal. Please try again.', 'yeffoprint-core' ), 500 );
		}

		$design = [
			'border_in'      => 0,
			'corner_pct'     => 0,
			'remove_bg'      => false,
			'white_underlay' => false,
			'width_in'       => $w,
			'height_in'      => $h,
			'preview_id'     => $preview_id,
			'enhanced'       => false,
		];
		// The print file stays on the request (it can be long); the cart gets the rest.
		$file = [
			'width_in'  => $w,
			'height_in' => $h,
			'mirror'    => 'in' === $side,
			'hex'       => $hex,
			'panel'     => $panel,
			'paths'     => $has_paths ? $paths : '',
			'image'     => $image,
			'image_cut' => $image && 'panel' !== $style ? $logo_cut : '',
		];

		$meta = [
			YeffoPrint_Custom_Order_Meta::ORDER_TYPE       => 'sticker',
			YeffoPrint_Custom_Order_Meta::SIZE_ID          => $size_id,
			YeffoPrint_Custom_Order_Meta::MATERIAL_ID      => $material_id,
			YeffoPrint_Custom_Order_Meta::QUANTITY         => $quantity,
			YeffoPrint_Custom_Order_Meta::STICKER_TYPE     => 'die_cut',
			YeffoPrint_Custom_Order_Meta::SHAPE            => 'custom',
			YeffoPrint_Custom_Order_Meta::CUSTOM_WIDTH_IN  => $w,
			YeffoPrint_Custom_Order_Meta::CUSTOM_HEIGHT_IN => $h,
			YeffoPrint_Custom_Order_Meta::INSTRUCTIONS     => $instructions,
			YeffoPrint_Custom_Order_Meta::ARTWORK_UPLOADS  => array_values( array_filter( [ $preview_id, $original_id ] ) ),
			YeffoPrint_Custom_Order_Meta::STICKER_DESIGN   => wp_slash( wp_json_encode( $design + [ 'window' => $file ] ) ),
			YeffoPrint_Custom_Order_Meta::ACCESS_TOKEN     => wp_generate_password( 40, false ),
		];
		if ( rest_sanitize_boolean( $request->get_param( 'proof_requested' ) ) ) {
			$meta[ YeffoPrint_Custom_Order_Meta::PROOF_REQUESTED ] = 1;
		}
		foreach ( $meta as $key => $value ) {
			update_post_meta( $custom_order_id, $key, $value );
		}

		if ( function_exists( 'wc_load_cart' ) ) {
			wc_load_cart();
		}
		if ( WC()->cart ) {
			WC()->cart->get_cart(); // Load the saved cart first, or the add is lost.
		}

		YeffoPrint_Cart_Pricing::allow_next_add( true );
		$cart_item_key = WC()->cart->add_to_cart( $product_id, $quantity, 0, [], [
			YeffoPrint_Cart_Item_Keys::CUSTOM_ORDER_ID  => $custom_order_id,
			YeffoPrint_Cart_Item_Keys::SIZE_ID          => $size_id,
			YeffoPrint_Cart_Item_Keys::MATERIAL_ID      => $material_id,
			YeffoPrint_Cart_Item_Keys::STICKER_TYPE     => 'die_cut',
			YeffoPrint_Cart_Item_Keys::SHAPE            => 'custom',
			YeffoPrint_Cart_Item_Keys::CUSTOM_WIDTH_IN  => $w,
			YeffoPrint_Cart_Item_Keys::CUSTOM_HEIGHT_IN => $h,
			YeffoPrint_Cart_Item_Keys::TOTAL_QTY        => $quantity,
			YeffoPrint_Cart_Item_Keys::STICKER_DESIGN   => $design,
			YeffoPrint_Cart_Item_Keys::WINDOW_DECAL     => $decal,
		] );
		YeffoPrint_Cart_Pricing::allow_next_add( false );

		if ( ! $cart_item_key ) {
			wp_delete_post( $custom_order_id, true );
			return self::error( 'add_failed', __( 'Couldn’t add your decal to your cart.', 'yeffoprint-core' ) );
		}

		return rest_ensure_response( [
			'success'      => true,
			'checkout_url' => wc_get_checkout_url(),
			'cart_count'   => WC()->cart->get_cart_contents_count(),
			'drawer_html'  => class_exists( 'YeffoPrint_Cart_Controller' ) ? YeffoPrint_Cart_Controller::drawer_html() : '',
		] );
	}

	/** Every point sits within the decal (hair's breadth allowed), so the price, by width x height, matches what gets cut. */
	private static function paths_fit( string $text, float $w, float $h ): bool {
		$paths = YeffoPrint_Cut_Pdf::parse_paths( $text );
		$lo    = self::MARGIN_IN - 0.05;
		foreach ( $paths as $path ) {
			foreach ( $path as $op ) {
				for ( $i = 1, $n = count( $op ); $i < $n; $i += 2 ) {
					if ( $op[ $i ] < $lo || $op[ $i ] > self::MARGIN_IN + $w + 0.05 || $op[ $i + 1 ] < $lo || $op[ $i + 1 ] > self::MARGIN_IN + $h + 0.05 ) {
						return false;
					}
				}
			}
		}
		return (bool) $paths;
	}
}
