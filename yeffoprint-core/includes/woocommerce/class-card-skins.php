<?php
/**
 * Card skins (/card-skins/): printed vinyl skins for the front of a
 * credit, debit or gift card (Jeff, 2026-12-22: "add credit/debit card
 * skins as an item for purchase").
 *
 * The template is drawn here from the published standards every bank
 * card follows, not from a bought cut file (those can't be used inside a
 * website designer):
 *  - ISO/IEC 7810 ID-1: the card is 85.60 x 53.98 mm, corners about 3.18 mm.
 *  - ISO/IEC 7816-2: the chip contacts sit 10.25-19.87 mm from the left
 *    edge, and 19.23-28.55 mm (8 contacts) or 19.23-26.01 mm (6
 *    contacts) from the top. The chip plate is centered on them: 13.0 x
 *    11.8 mm for the 8-contact plate ("large"), about 11.0 x 8.3 mm for
 *    the 6-contact one ("small").
 * The skin stops INSET_MM inside the card edge so it doesn't catch, and
 * the chip opening is CHIP_GAP_MM bigger than the plate on every side.
 * Every shape is a test fit until Jeff has cut it for a real card.
 *
 * Front only: the magnetic stripe, signature and security code on the
 * back are never covered. "Top half" stops above the number line.
 *
 * Works like phone skins (class-phone-skins.php): the same designer
 * script, the same vinyls (materials used for "Phone & card skins"), and
 * each skin is an ordinary Custom Stickers line marked with the CARD_SKIN
 * cart key. The browser uploads the print art; the cut line is made here.
 * Saved as a kiss-cut sticker, so YeffoPrint_Cut_Pdf cuts the skin and
 * perfs the backing into one piece per card.
 *
 * Until Jeff turns "Card skins open" on (admin app, Pricing), shoppers
 * see "Coming soon"; shop managers see the designer and can order.
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Card_Skins {

	private const NAMESPACE = 'yeffoprint-core/v1';

	public const OPTION = 'yeffoprint_card_skins';

	/** Set once the page exists. */
	public const SEEDED_OPTION = 'yeffoprint_card_skins_seeded';

	public const PAGE_SLUG = 'card-skins';

	/** Order line item meta: the skin details, JSON. */
	public const ITEM_META = '_yp_card_skin';

	/** Card size, mm (ISO/IEC 7810 ID-1). */
	public const CARD_W_MM = 85.6;
	public const CARD_H_MM = 53.98;
	public const CARD_R_MM = 3.18;

	public const INSET_MM    = 0.4;
	public const CHIP_GAP_MM = 0.5;

	/** Bottom of the "Top half" skin, mm from the top. Raised card numbers start about 30.4 mm down (ISO/IEC 7811-1). */
	public const HALF_MM = 29.6;

	/** Chip plates, mm from the card's top-left corner: x, y, w, h. */
	public const CHIPS = [
		'large' => [ 'name' => 'Large chip', 'hint' => 'Nearly square, about 12 mm tall', 'box' => [ 8.56, 17.99, 13.0, 11.8 ] ],
		'small' => [ 'name' => 'Small chip', 'hint' => 'Wider than tall, about 8 mm tall', 'box' => [ 9.56, 18.47, 11.0, 8.3 ] ],
		'none'  => [ 'name' => 'No chip', 'hint' => 'Gift, transit and older cards', 'box' => null ],
	];

	public const COVERAGE = [
		'full' => 'Whole front',
		'half' => 'Top half',
	];

	public const DIRECTIONS = [
		'landscape' => 'Horizontal',
		'portrait'  => 'Vertical',
	];

	/** Bleed around the card on the print file, inches. */
	public const MARGIN_IN = 0.125;

	public const MAX_TEXT = 24;

	public const MAX_QTY = 100;

	public const DEFAULTS = [
		'enabled'    => false,
		'price_full' => 10.00,
		'price_half' => 10.00,
		// "$off each once the cart has threshold+ card skins": 2 for $18, 3 for $24, 5 for $35.
		'tiers'      => [
			[ 'threshold' => 2, 'type' => 'fixed', 'value' => 1.00 ],
			[ 'threshold' => 3, 'type' => 'fixed', 'value' => 2.00 ],
			[ 'threshold' => 5, 'type' => 'fixed', 'value' => 3.00 ],
		],
		// Prism film may weaken tap to pay: managers only until Jeff has tried it.
		'prism'      => false,
	];

	public function __construct() {
		add_action( 'rest_api_init', [ $this, 'register_routes' ] );
		add_action( 'init', [ $this, 'maybe_seed' ], 31 ); // After phone skins, which adds the vinyls.
		add_filter( 'body_class', [ $this, 'body_class' ] );
		add_action( 'woocommerce_before_calculate_totals', [ $this, 'name_cart_lines' ], 5 );
	}

	/** Skin lines ride on the Custom Stickers product: name each one so the cart, checkout and order say what it is. */
	public function name_cart_lines( $cart ): void {
		if ( ! $cart instanceof \WC_Cart ) {
			return;
		}
		foreach ( $cart->get_cart() as $item ) {
			$skin = $item[ YeffoPrint_Cart_Item_Keys::CARD_SKIN ] ?? null;
			if ( is_array( $skin ) && $skin && isset( $item['data'] ) && $item['data'] instanceof \WC_Product ) {
				$item['data']->set_name( self::title( $skin ) );
			}
		}
	}

	/** "Coming soon" for shoppers while card skins are closed (phone-skins.css). */
	public function body_class( array $classes ): array {
		if ( is_page() && in_array( get_page_template_slug(), [ 'card-skins', 'card-skins.html' ], true ) && ! self::can_order() ) {
			$classes[] = 'yp-skins-soon';
		}
		return $classes;
	}

	/** The "Card Skins" page, created once. A failed run tries again. */
	public function maybe_seed(): void {
		if ( get_option( self::SEEDED_OPTION ) ) {
			return;
		}
		if ( ! get_page_by_path( self::PAGE_SLUG ) ) {
			$page_id = wp_insert_post( [
				'post_type'   => 'page',
				'post_status' => 'publish',
				'post_title'  => __( 'Card Skins', 'yeffoprint-core' ),
				'post_name'   => self::PAGE_SLUG,
			], true );
			if ( is_wp_error( $page_id ) || ! $page_id ) {
				return;
			}
			update_post_meta( $page_id, '_wp_page_template', 'card-skins' );
		}
		update_option( self::SEEDED_OPTION, 1, false );
	}

	/* ------------------------------------------------------------------
	 * Settings
	 * ---------------------------------------------------------------- */

	public static function settings(): array {
		$saved = get_option( self::OPTION, [] );
		$s     = array_merge( self::DEFAULTS, is_array( $saved ) ? $saved : [] );
		$s['enabled']    = (bool) $s['enabled'];
		$s['prism']      = (bool) $s['prism'];
		$s['price_full'] = (float) $s['price_full'];
		$s['price_half'] = (float) $s['price_half'];
		$s['tiers']      = self::clean_tiers( $s['tiers'] );
		return $s;
	}

	/** Saves what the admin app's Pricing screen sends; anything missing keeps its value. */
	public static function save_settings( array $raw ): void {
		$s = self::settings();
		foreach ( [ 'enabled', 'prism' ] as $k ) {
			if ( array_key_exists( $k, $raw ) ) {
				$s[ $k ] = rest_sanitize_boolean( $raw[ $k ] );
			}
		}
		foreach ( [ 'price_full', 'price_half' ] as $k ) {
			if ( isset( $raw[ $k ] ) && is_numeric( $raw[ $k ] ) ) {
				$s[ $k ] = round( min( 500, max( 0, (float) $raw[ $k ] ) ), 2 );
			}
		}
		if ( isset( $raw['tiers'] ) && is_array( $raw['tiers'] ) ) {
			$s['tiers'] = self::clean_tiers( $raw['tiers'] );
		}
		update_option( self::OPTION, $s, false );
	}

	private static function clean_tiers( $tiers ): array {
		$out = [];
		foreach ( is_array( $tiers ) ? $tiers : [] as $t ) {
			$threshold = is_array( $t ) ? absint( $t['threshold'] ?? 0 ) : 0;
			$value     = is_array( $t ) ? round( (float) ( $t['value'] ?? 0 ), 2 ) : 0;
			if ( $threshold >= 2 && $value > 0 ) {
				$out[ $threshold ] = [ 'threshold' => $threshold, 'type' => 'fixed', 'value' => min( 500, $value ) ];
			}
		}
		ksort( $out );
		return array_values( $out );
	}

	public static function can_order(): bool {
		return self::settings()['enabled'] || current_user_can( 'manage_woocommerce' );
	}

	/** The skin vinyls this visitor can pick (Prism waits for its setting). @return \WP_Post[] */
	public static function materials(): array {
		$all = YeffoPrint_Phone_Skins::materials();
		if ( self::settings()['prism'] || current_user_can( 'manage_woocommerce' ) ) {
			return $all;
		}
		return array_values( array_filter( $all, static function ( \WP_Post $p ) {
			return 'prism' !== YeffoPrint_Commerce_Record_Meta::swatch_finish( $p );
		} ) );
	}

	/* ------------------------------------------------------------------
	 * Shape
	 * ---------------------------------------------------------------- */

	/** The piece of card a coverage takes up, mm: [ width, height ]. */
	public static function area( string $coverage ): array {
		return [ self::CARD_W_MM, 'half' === $coverage ? self::HALF_MM : self::CARD_H_MM ];
	}

	private static function n( float $v ): string {
		return rtrim( rtrim( number_format( $v, 4, '.', '' ), '0' ), '.' );
	}

	/** Path text from [ command, numbers... ] steps, each number scaled then offset. */
	private static function path_text( array $steps, float $scale, float $offset ): string {
		$out = [];
		foreach ( $steps as $step ) {
			$out[] = $step[0];
			foreach ( array_slice( $step, 1 ) as $v ) {
				$out[] = self::n( $v * $scale + $offset );
			}
		}
		return implode( ' ', $out );
	}

	/**
	 * The skin's outline and chip opening for a chip and coverage, in mm
	 * from the card's top-left corner (or scaled/offset, for the print
	 * page). On a top-half skin the large chip reaches the bottom edge,
	 * so its opening becomes a notch in the outline.
	 */
	public static function path( string $chip, string $coverage, float $scale = 1.0, float $offset = 0.0 ): string {
		$i   = self::INSET_MM;
		$r   = self::CARD_R_MM - $i;
		$w   = self::CARD_W_MM - 2 * $i;
		$box = self::CHIPS[ $chip ]['box'] ?? null;
		$g   = self::CHIP_GAP_MM;
		$cr  = 1.5; // Corner of the chip opening.

		if ( 'half' !== $coverage ) {
			$steps = YeffoPrint_Cut_Pdf::shape_path( 'rounded', $i, $i, $w, self::CARD_H_MM - 2 * $i, $r );
		} else {
			// Card corners on top, small rounded ones at the bottom so they don't lift.
			$k = 0.5522847498;
			$b = self::HALF_MM;
			$x = $i + $w;
			$s = 1.0;
			$steps = [
				[ 'M', $i + $r, $i ],
				[ 'L', $x - $r, $i ],
				[ 'C', $x - $r * ( 1 - $k ), $i, $x, $i + $r * ( 1 - $k ), $x, $i + $r ],
				[ 'L', $x, $b - $s ],
				[ 'C', $x, $b - $s * ( 1 - $k ), $x - $s * ( 1 - $k ), $b, $x - $s, $b ],
			];
			if ( $box && $box[1] + $box[3] + $g > $b - 1 ) {
				$l     = $box[0] - $g;
				$rt    = $box[0] + $box[2] + $g;
				$t     = $box[1] - $g;
				$o     = $cr * ( 1 - $k );
				$steps = array_merge( $steps, [
					[ 'L', $rt, $b ],
					[ 'L', $rt, $t + $cr ],
					[ 'C', $rt, $t + $o, $rt - $o, $t, $rt - $cr, $t ],
					[ 'L', $l + $cr, $t ],
					[ 'C', $l + $o, $t, $l, $t + $o, $l, $t + $cr ],
					[ 'L', $l, $b ],
				] );
				$box = null; // Already in the outline.
			}
			$steps = array_merge( $steps, [
				[ 'L', $i + $s, $b ],
				[ 'C', $i + $s * ( 1 - $k ), $b, $i, $b - $s * ( 1 - $k ), $i, $b - $s ],
				[ 'L', $i, $i + $r ],
				[ 'C', $i, $i + $r * ( 1 - $k ), $i + $r * ( 1 - $k ), $i, $i + $r, $i ],
				[ 'Z' ],
			] );
		}
		if ( $box ) {
			$steps = array_merge( $steps, YeffoPrint_Cut_Pdf::shape_path( 'rounded', $box[0] - $g, $box[1] - $g, $box[2] + 2 * $g, $box[3] + 2 * $g, $cr ) );
		}
		return self::path_text( $steps, $scale, $offset );
	}

	/** The plain card under the skin, for the designer: [ below the skin, above it ]. */
	private static function drawing( string $chip ): array {
		$card = '<rect width="' . self::CARD_W_MM . '" height="' . self::CARD_H_MM . '" rx="' . self::CARD_R_MM . '" fill="#C9CCD3" stroke="#9A9DA5" stroke-width=".25"/>';
		for ( $g = 0; $g < 4; $g++ ) {
			$card .= '<rect x="' . ( 8.5 + $g * 17.5 ) . '" y="31.2" width="14" height="3.4" rx=".8" fill="#A5A9B3"/>';
		}
		$card .= '<rect x="8.5" y="41" width="30" height="2.6" rx=".8" fill="#A5A9B3"/><rect x="8.5" y="46" width="14" height="2.6" rx=".8" fill="#A5A9B3"/>';

		$box = self::CHIPS[ $chip ]['box'];
		if ( ! $box ) {
			return [ $card, '' ];
		}
		[ $x, $y, $w, $h ] = $box;
		$lines = 'large' === $chip ? 4 : 3;
		$top   = '<rect x="' . $x . '" y="' . $y . '" width="' . $w . '" height="' . $h . '" rx="1.4" fill="#D9B65C" stroke="#8F7330" stroke-width=".2"/><g stroke="#8F7330" stroke-width=".25" fill="none">';
		for ( $l = 1; $l < $lines; $l++ ) {
			$ly   = $y + $h * $l / $lines;
			$top .= '<path d="M' . $x . ' ' . self::n( $ly ) . 'h' . self::n( $w * 0.32 ) . 'M' . self::n( $x + $w * 0.68 ) . ' ' . self::n( $ly ) . 'h' . self::n( $w * 0.32 ) . '"/>';
		}
		$top .= '<rect x="' . self::n( $x + $w * 0.32 ) . '" y="' . self::n( $y + $h * 0.2 ) . '" width="' . self::n( $w * 0.36 ) . '" height="' . self::n( $h * 0.6 ) . '" rx="1"/></g>';
		return [ $card, $top ];
	}

	/* ------------------------------------------------------------------
	 * Prices
	 * ---------------------------------------------------------------- */

	/** Same keys as YeffoPrint_Sticker_Pricing::calculate(), so the cart, order snapshot and admin read it like any sticker line. */
	public static function breakdown( string $coverage, int $material_id, int $quantity, ?int $tier_quantity = null ): array {
		$s             = self::settings();
		$quantity      = max( 1, $quantity );
		$tier_quantity = max( $quantity, (int) $tier_quantity );
		$base          = 'half' === $coverage ? $s['price_half'] : $s['price_full'];
		$material      = $material_id ? (float) get_post_meta( $material_id, YeffoPrint_Commerce_Record_Meta::PRICE_ADJUSTMENT, true ) : 0.0;

		$applied = null;
		foreach ( $s['tiers'] as $tier ) {
			if ( $tier_quantity >= $tier['threshold'] ) {
				$applied = $tier;
			}
		}
		$discount = $applied ? min( $base, (float) $applied['value'] ) : 0.0;
		$after    = max( 0, $base - $discount + $material );

		return [
			'size_base_price'            => $base,
			'material_adjustment'        => $material,
			'type_adjustment'            => 0.0,
			'shape_adjustment'           => 0.0,
			'unit_price_before_discount' => round( max( 0, $base + $material ), 4 ),
			'discount_per_unit'          => round( $discount, 4 ),
			'applied_tier'               => $applied,
			'unit_price_after_discount'  => round( $after, 4 ),
			'quantity'                   => $quantity,
			'tier_quantity'              => $tier_quantity,
			'total'                      => round( $after * $quantity, 2 ),
		];
	}

	/** Card skins in the cart, for their own tiers. */
	public static function combined_quantity(): int {
		$cart  = function_exists( 'WC' ) ? WC()->cart : null;
		$total = 0;
		foreach ( $cart ? $cart->get_cart() : [] as $item ) {
			if ( ! empty( $item[ YeffoPrint_Cart_Item_Keys::CARD_SKIN ] ) ) {
				$total += (int) ( $item[ YeffoPrint_Cart_Item_Keys::TOTAL_QTY ] ?? 0 );
			}
		}
		return $total;
	}

	/** A card skin cart line's (or order line values') breakdown. */
	public static function calculate_for_cart_item( array $cart_item ): ?array {
		$skin = (array) ( $cart_item[ YeffoPrint_Cart_Item_Keys::CARD_SKIN ] ?? [] );
		$qty  = (int) ( $cart_item[ YeffoPrint_Cart_Item_Keys::TOTAL_QTY ] ?? 0 );
		if ( ! $skin || $qty < 1 ) {
			return null;
		}
		return self::breakdown( (string) ( $skin['coverage'] ?? 'full' ), (int) ( $cart_item[ YeffoPrint_Cart_Item_Keys::MATERIAL_ID ] ?? 0 ), $qty, max( $qty, self::combined_quantity() ) );
	}

	/* ------------------------------------------------------------------
	 * Display
	 * ---------------------------------------------------------------- */

	public static function title( array $skin ): string {
		/* translators: %s: which chip the card has */
		return sprintf( __( 'Card Skin (%s)', 'yeffoprint-core' ), strtolower( self::CHIPS[ $skin['model'] ?? '' ]['name'] ?? self::CHIPS['none']['name'] ) );
	}

	/** @return array<int,array{key:string,value:string}> */
	public static function display_rows( array $skin ): array {
		$rows = [
			[ 'key' => __( 'Card', 'yeffoprint-core' ), 'value' => self::CHIPS[ $skin['model'] ?? '' ]['name'] ?? '' ],
			[ 'key' => __( 'Coverage', 'yeffoprint-core' ), 'value' => self::COVERAGE[ $skin['coverage'] ?? 'full' ] ?? self::COVERAGE['full'] ],
			[ 'key' => __( 'Direction', 'yeffoprint-core' ), 'value' => self::DIRECTIONS[ $skin['direction'] ?? 'landscape' ] ?? self::DIRECTIONS['landscape'] ],
			[ 'key' => __( 'Design', 'yeffoprint-core' ), 'value' => 'photo' === ( $skin['design'] ?? '' ) ? __( 'Customer photo/art', 'yeffoprint-core' ) : __( 'Pattern', 'yeffoprint-core' ) . ( ! empty( $skin['pattern'] ) ? ' · ' . $skin['pattern'] : '' ) ],
		];
		if ( ! empty( $skin['text'] ) ) {
			$rows[] = [ 'key' => __( 'Text', 'yeffoprint-core' ), 'value' => '“' . $skin['text'] . '”' ];
		}
		return $rows;
	}

	/* ------------------------------------------------------------------
	 * REST
	 * ---------------------------------------------------------------- */

	public function register_routes(): void {
		register_rest_route( self::NAMESPACE, '/card-skins/options', [
			'methods'             => \WP_REST_Server::READABLE,
			'callback'            => [ $this, 'options' ],
			'permission_callback' => '__return_true',
		] );
		register_rest_route( self::NAMESPACE, '/card-skins', [
			'methods'             => \WP_REST_Server::CREATABLE,
			'callback'            => [ $this, 'submit' ],
			'permission_callback' => '__return_true',
		] );
	}

	/** Same shape as phone-skins/options (one script reads both), with each piece keyed by coverage. */
	public function options() {
		$s      = self::settings();
		$models = [];
		foreach ( self::CHIPS as $key => $chip ) {
			$pieces = [];
			foreach ( array_keys( self::COVERAGE ) as $coverage ) {
				[ $w, $h ]           = self::area( $coverage );
				$pieces[ $coverage ] = [ 'd' => self::path( $key, $coverage ), 'w' => $w, 'h' => $h ];
			}
			[ $art, $top ] = self::drawing( $key );
			$models[]      = [
				'key'    => $key,
				'name'   => $chip['name'],
				'hint'   => $chip['hint'],
				'w'      => self::CARD_W_MM,
				'h'      => self::CARD_H_MM,
				'pieces' => $pieces,
				'art'    => $art,
				'top'    => $top,
				'live'   => true,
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

		if ( function_exists( 'wc_load_cart' ) ) {
			wc_load_cart(); // So in_cart counts for the deal prices.
		}

		return rest_ensure_response( [
			'open'       => $s['enabled'],
			'can_order'  => self::can_order(),
			'paused'     => class_exists( 'YeffoPrint_Sales_Pause' ) && YeffoPrint_Sales_Pause::is_paused(),
			'models'     => $models,
			'materials'  => $materials,
			'coverage'   => self::COVERAGE,
			'directions' => self::DIRECTIONS,
			'pricing'    => [
				'full'  => $s['price_full'],
				'half'  => $s['price_half'],
				'tiers' => $s['tiers'],
			],
			'margin_in'  => self::MARGIN_IN,
			'max_text'   => self::MAX_TEXT,
			'max_qty'    => self::MAX_QTY,
			'in_cart'    => self::combined_quantity(),
		] );
	}

	private static function error( string $code, string $message, int $status = 400 ): \WP_Error {
		return new \WP_Error( 'yeffoprint_card_skin_' . $code, $message, [ 'status' => $status ] );
	}

	private static function image_id( $raw ): int {
		$id = absint( $raw );
		return $id && 'attachment' === get_post_type( $id ) && wp_attachment_is_image( $id ) ? $id : 0;
	}

	/** One card skin: chip, coverage, direction, vinyl, quantity and the uploaded print art + preview. Adds one Custom Stickers line. */
	public function submit( \WP_REST_Request $request ) {
		if ( ! function_exists( 'WC' ) ) {
			return self::error( 'cart_unavailable', __( 'The cart is not available right now.', 'yeffoprint-core' ), 503 );
		}
		if ( class_exists( 'YeffoPrint_Sales_Pause' ) && YeffoPrint_Sales_Pause::is_paused() ) {
			return new \WP_Error( 'yeffoprint_sales_paused', YeffoPrint_Sales_Pause::message(), [ 'status' => 403 ] );
		}
		if ( ! self::can_order() ) {
			return self::error( 'closed', __( 'Card skins aren’t open for orders yet. Check back soon!', 'yeffoprint-core' ), 403 );
		}
		if ( YeffoPrint_Spam_Guard::over_limit( 'custom-stickers', 30, HOUR_IN_SECONDS ) ) {
			YeffoPrint_Spam_Guard::record( 'custom-stickers', 'Too many requests from one connection', '' );
			return self::error( 'rate_limited', __( 'Too many requests sent recently. Please wait a few minutes and try again.', 'yeffoprint-core' ), 429 );
		}

		$chip = sanitize_key( (string) $request->get_param( 'model' ) );
		if ( ! isset( self::CHIPS[ $chip ] ) ) {
			return self::error( 'model', __( 'Please pick which chip your card has.', 'yeffoprint-core' ) );
		}
		$coverage = (string) $request->get_param( 'coverage' );
		if ( ! isset( self::COVERAGE[ $coverage ] ) ) {
			return self::error( 'coverage', __( 'Please pick how much of the card to cover.', 'yeffoprint-core' ) );
		}
		$direction = 'portrait' === $request->get_param( 'direction' ) ? 'portrait' : 'landscape';
		if ( 'portrait' === $direction ) {
			$coverage = 'full'; // "Top half" only makes sense along the number line of a horizontal card.
		}

		$material_id = absint( $request->get_param( 'material_id' ) );
		if ( ! in_array( $material_id, wp_list_pluck( self::materials(), 'ID' ), true ) || ! get_post_meta( $material_id, YeffoPrint_Commerce_Record_Meta::IN_STOCK, true ) ) {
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

		$size_id    = class_exists( 'YeffoPrint_Sticker_Packs' ) ? YeffoPrint_Sticker_Packs::custom_size_id() : 0;
		$product_id = YeffoPrint_Custom_Sticker_Product::get_product_id();
		if ( ! $size_id || ! $product_id ) {
			return self::error( 'unavailable', __( 'Card skins aren’t available right now.', 'yeffoprint-core' ), 503 );
		}

		$skin = [
			'model'     => $chip,
			'coverage'  => $coverage,
			'direction' => $direction,
			'design'    => 'photo' === $request->get_param( 'design' ) ? 'photo' : 'pattern',
			'pattern'   => mb_substr( sanitize_text_field( (string) $request->get_param( 'pattern' ) ), 0, 30 ),
			'text'      => mb_substr( trim( sanitize_text_field( (string) $request->get_param( 'text' ) ) ), 0, self::MAX_TEXT ),
		];

		[ $w_mm, $h_mm ] = self::area( $coverage );
		$w_in            = round( $w_mm / 25.4, 4 );
		$h_in            = round( $h_mm / 25.4, 4 );
		$m               = self::MARGIN_IN;

		$instructions = implode( "\n", array_map( static function ( $row ) {
			return $row['key'] . ': ' . $row['value'];
		}, self::display_rows( $skin ) ) );

		$custom_order_id = wp_insert_post( [
			'post_type'   => 'yp_custom_order',
			'post_status' => 'draft', // Publishes once payment completes (class-custom-order-payment.php).
			/* translators: 1: chip and coverage, 2: date/time */
			'post_title'  => sprintf( __( 'Card Skin: %1$s — %2$s', 'yeffoprint-core' ), self::CHIPS[ $chip ]['name'] . ', ' . strtolower( self::COVERAGE[ $coverage ] ), current_time( 'Y-m-d H:i' ) ),
		], true );
		if ( is_wp_error( $custom_order_id ) ) {
			return self::error( 'record', __( 'Couldn’t add your skin. Please try again.', 'yeffoprint-core' ), 500 );
		}

		$design       = [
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
				'paths'   => self::path( $chip, $coverage, 1 / 25.4, $m ),
			],
		];

		foreach ( [
			YeffoPrint_Custom_Order_Meta::ORDER_TYPE       => 'sticker',
			YeffoPrint_Custom_Order_Meta::SIZE_ID          => $size_id,
			YeffoPrint_Custom_Order_Meta::MATERIAL_ID      => $material_id,
			YeffoPrint_Custom_Order_Meta::QUANTITY         => $quantity,
			YeffoPrint_Custom_Order_Meta::STICKER_TYPE     => 'kiss_cut',
			YeffoPrint_Custom_Order_Meta::SHAPE            => 'custom',
			YeffoPrint_Custom_Order_Meta::CUSTOM_WIDTH_IN  => $w_in,
			YeffoPrint_Custom_Order_Meta::CUSTOM_HEIGHT_IN => $h_in,
			YeffoPrint_Custom_Order_Meta::INSTRUCTIONS     => $instructions,
			YeffoPrint_Custom_Order_Meta::ARTWORK_UPLOADS  => array_values( array_filter( [ $preview_id, $art_id, $print_id ] ) ),
			YeffoPrint_Custom_Order_Meta::STICKER_DESIGN   => wp_json_encode( $saved_design ),
			YeffoPrint_Custom_Order_Meta::ACCESS_TOKEN     => wp_generate_password( 40, false ),
		] as $key => $value ) {
			update_post_meta( $custom_order_id, $key, $value );
		}
		if ( rest_sanitize_boolean( $request->get_param( 'proof_requested' ) ) ) {
			update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::PROOF_REQUESTED, 1 );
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
			YeffoPrint_Cart_Item_Keys::STICKER_TYPE     => 'kiss_cut',
			YeffoPrint_Cart_Item_Keys::SHAPE            => 'custom',
			YeffoPrint_Cart_Item_Keys::CUSTOM_WIDTH_IN  => $w_in,
			YeffoPrint_Cart_Item_Keys::CUSTOM_HEIGHT_IN => $h_in,
			YeffoPrint_Cart_Item_Keys::TOTAL_QTY        => $quantity,
			YeffoPrint_Cart_Item_Keys::STICKER_DESIGN   => $design,
			YeffoPrint_Cart_Item_Keys::CARD_SKIN        => $skin,
		] );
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
