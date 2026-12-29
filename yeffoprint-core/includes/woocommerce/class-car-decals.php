<?php
/**
 * Car decals (/car-decals/): outdoor decals for cars, trucks, boats and
 * trailers, in two kinds on one page (Jeff picked "printed + lettering
 * together", 2026-12-10).
 *
 *  - Printed decal: full-color art printed on outdoor vinyl with a UV
 *    laminate, contour or shape cut. The page is the Sticker Designer
 *    (custom-sticker-form.js) in its 'decal' mode, so upload, cut line,
 *    bleed and the cut-line print PDF all work the same; it posts to the
 *    same custom-stickers endpoint with `decal: true`, which checks it
 *    against the rules here.
 *  - Vinyl lettering: text in one of a few fonts, no background. Jeff
 *    prints the solid colors on white outdoor vinyl (Roland BN2-20,
 *    eco-solvent; he has a laminator and transfer tape but doesn't stock
 *    colored cut vinyl), laminates, cuts around each letter, weeds and
 *    sends it on transfer tape. The page (car-decal-lettering.js)
 *    outlines the text with opentype.js and sends the letter shapes in
 *    inches, one layer per color; the print PDF (YeffoPrint_Cut_Pdf::
 *    lettering_pdf) is the filled letters plus their cut lines.
 *
 * Both become ordinary Custom Stickers lines (same anchor product,
 * yp_custom_order record, production screens), marked with the
 * CAR_DECAL cart key so they're priced as decals, not stickers:
 * each = max(minimum, base + rate x width x height), rounded up to a
 * whole dollar if that's on (Jeff, 2026-12-21), + material + extra
 * colors, less a bulk tier on the size part, counted on the decals in
 * the cart (stickers don't count toward decal tiers, nor decals toward
 * sticker tiers). Every number is editable in the admin app's Pricing
 * screen.
 *
 * Until Jeff turns "Car decals open" on (Pricing > Car Decals), shoppers
 * see a "Coming soon" page (Jeff, 2026-12-10); shop managers see the
 * full page and can order to test.
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Car_Decals {

	private const NAMESPACE = 'yeffoprint-core/v1';

	public const OPTION = 'yeffoprint_car_decals';

	/** Set once the default decal materials and the draft page exist. */
	public const SEEDED_OPTION = 'yeffoprint_car_decals_seeded';

	/** Order line item meta: the decal details, JSON. */
	public const ITEM_META = '_yp_car_decal';

	public const KINDS = [
		'printed'   => 'Printed decal',
		'lettering' => 'Vinyl lettering',
	];

	/** Where the shopper previewed it (for production, and the drawer). */
	public const PLACEMENTS = [
		'rear'    => 'Rear window',
		'door'    => 'Side door',
		'bumper'  => 'Bumper',
		'other'   => 'Somewhere else',
	];

	/** Lettering fonts (assets/fonts/decal/, OFL). Keys match car-decal-lettering.js. */
	public const FONTS = [
		'bold'   => 'Bold Sans (Inter)',
		'block'  => 'Block (Bebas Neue)',
		'tall'   => 'Tall (Anton)',
		'serif'  => 'Classic Serif (Fraunces)',
		'script' => 'Script (Pacifico)',
		'type'   => 'Typewriter (Courier Prime)',
	];

	public const MAX_LINES = 4;

	public const MAX_LINE_CHARS = 40;

	/** Letters shorter than this can't be weeded or applied reliably. */
	public const MIN_LETTER_IN = 0.3;

	public const DEFAULTS = [
		'enabled'     => false,
		// Same as window decals, so a shop can't get its lettering cheaper here (Jeff, 2026-12-21).
		'base'        => 10.00,
		'rate'        => 0.09,
		'min_price'   => 10.00,
		'whole_dollars' => true,
		'min_side'    => 1.0,
		// 17" plus margins is Jeff's 17.75" print width; longer ones run down the roll.
		'max_short'   => 17.0,
		'max_long'    => 48.0,
		'extra_color' => 0.00,
		'tiers'       => [
			[ 'threshold' => 3, 'type' => 'percent', 'value' => 10 ],
			[ 'threshold' => 5, 'type' => 'percent', 'value' => 15 ],
			[ 'threshold' => 10, 'type' => 'percent', 'value' => 25 ],
		],
		// Lettering colors, printed solid on white vinyl (name + hex). White = bare vinyl.
		'colors'      => [
			[ 'name' => 'White', 'hex' => '#FFFFFF' ],
			[ 'name' => 'Black', 'hex' => '#141414' ],
			[ 'name' => 'Gray', 'hex' => '#8A8F96' ],
			[ 'name' => 'Yellow', 'hex' => '#F5C400' ],
			[ 'name' => 'Red', 'hex' => '#C8202C' ],
			[ 'name' => 'Blue', 'hex' => '#1F4FB8' ],
			[ 'name' => 'Green', 'hex' => '#127A45' ],
			[ 'name' => 'Orange', 'hex' => '#F26A1B' ],
			[ 'name' => 'Pink', 'hex' => '#EC008C' ],
		],
		'lettering_material_id' => 0,
	];

	public function __construct() {
		add_action( 'rest_api_init', [ $this, 'register_routes' ] );
		add_action( 'init', [ $this, 'maybe_seed' ], 30 );
		add_action( 'init', [ $this, 'maybe_reprice' ], 31 );
		add_filter( 'body_class', [ $this, 'body_class' ] );
	}

	/** "Coming soon" on the Car Decals page for shoppers while decals are closed (car-decals.css). */
	public function body_class( array $classes ): array {
		if ( is_page() && in_array( get_page_template_slug(), [ 'car-decals', 'car-decals.html' ], true ) && ! self::can_order() ) {
			$classes[] = 'yp-decals-soon';
		}
		return $classes;
	}

	/* ------------------------------------------------------------------
	 * Settings
	 * ---------------------------------------------------------------- */

	public static function settings(): array {
		$saved = get_option( self::OPTION, [] );
		$s     = array_merge( self::DEFAULTS, is_array( $saved ) ? $saved : [] );
		$s['enabled'] = (bool) $s['enabled'];
		$s['whole_dollars'] = (bool) $s['whole_dollars'];
		foreach ( [ 'base', 'rate', 'min_price', 'min_side', 'max_short', 'max_long', 'extra_color' ] as $k ) {
			$s[ $k ] = (float) $s[ $k ];
		}
		$s['lettering_material_id'] = (int) $s['lettering_material_id'];
		$s['tiers']  = self::clean_tiers( $s['tiers'] );
		$s['colors'] = self::clean_colors( $s['colors'] ) ?: self::DEFAULTS['colors'];
		return $s;
	}

	/** Saves what the admin app's Pricing screen sends; anything missing keeps its value. */
	public static function save_settings( array $raw ): void {
		$s = self::settings();
		if ( array_key_exists( 'enabled', $raw ) ) {
			$s['enabled'] = rest_sanitize_boolean( $raw['enabled'] );
		}
		if ( array_key_exists( 'whole_dollars', $raw ) ) {
			$s['whole_dollars'] = rest_sanitize_boolean( $raw['whole_dollars'] );
		}
		$bounds = [
			'base'        => [ 0, 500 ],
			'rate'        => [ 0, 10 ],
			'min_price'   => [ 0, 500 ],
			'min_side'    => [ 0.25, 12 ],
			'max_short'   => [ 1, 60 ],
			'max_long'    => [ 1, 240 ],
			'extra_color' => [ 0, 100 ],
		];
		foreach ( $bounds as $k => $b ) {
			if ( isset( $raw[ $k ] ) && is_numeric( $raw[ $k ] ) ) {
				$s[ $k ] = round( min( $b[1], max( $b[0], (float) $raw[ $k ] ) ), 4 );
			}
		}
		if ( isset( $raw['tiers'] ) && is_array( $raw['tiers'] ) ) {
			$s['tiers'] = self::clean_tiers( $raw['tiers'] );
		}
		if ( isset( $raw['colors'] ) && is_array( $raw['colors'] ) ) {
			$colors = self::clean_colors( $raw['colors'] );
			if ( $colors ) {
				$s['colors'] = $colors;
			}
		}
		$s['max_long'] = max( $s['max_long'], $s['max_short'] );
		update_option( self::OPTION, $s, false );
	}

	private static function clean_tiers( $tiers ): array {
		$out = [];
		foreach ( is_array( $tiers ) ? $tiers : [] as $t ) {
			if ( ! is_array( $t ) ) {
				continue;
			}
			$threshold = absint( $t['threshold'] ?? 0 );
			$value     = (float) ( $t['value'] ?? 0 );
			if ( $threshold < 2 || $value <= 0 ) {
				continue;
			}
			$out[ $threshold ] = [ 'threshold' => $threshold, 'type' => 'percent', 'value' => min( 90, $value ) ];
		}
		ksort( $out );
		return array_values( $out );
	}

	private static function clean_colors( $colors ): array {
		$out = [];
		foreach ( is_array( $colors ) ? $colors : [] as $c ) {
			if ( ! is_array( $c ) ) {
				continue;
			}
			$name = mb_substr( trim( sanitize_text_field( (string) ( $c['name'] ?? '' ) ) ), 0, 30 );
			$hex  = sanitize_hex_color( (string) ( $c['hex'] ?? '' ) );
			if ( '' !== $name && $hex ) {
				$out[] = [ 'name' => $name, 'hex' => strtoupper( $hex ) ];
			}
		}
		return array_slice( $out, 0, 24 );
	}

	/** Shoppers can order once Jeff opens it; shop managers can always test. */
	public static function is_open(): bool {
		return self::settings()['enabled'];
	}

	public static function can_order(): bool {
		return self::is_open() || current_user_can( 'manage_woocommerce' );
	}

	/* ------------------------------------------------------------------
	 * Materials
	 * ---------------------------------------------------------------- */

	/**
	 * Printed-decal materials: Material scope "Car decals", minus the
	 * lettering one. Not "Labels & Stickers" ones, which get_materials_for()
	 * adds: the page promises outdoor vinyl with a laminate.
	 */
	public static function printed_materials(): array {
		if ( ! class_exists( 'YeffoPrint_Commerce_Record_Meta' ) ) {
			return [];
		}
		$lettering = self::settings()['lettering_material_id'];
		return array_values( array_filter( YeffoPrint_Commerce_Record_Meta::get_materials_for( 'decal' ), static function ( \WP_Post $p ) use ( $lettering ) {
			return $p->ID !== $lettering && 'decal' === get_post_meta( $p->ID, YeffoPrint_Commerce_Record_Meta::SCOPE, true );
		} ) );
	}

	public static function is_printed_material( int $material_id ): bool {
		foreach ( self::printed_materials() as $p ) {
			if ( $p->ID === $material_id ) {
				return true;
			}
		}
		return false;
	}

	/** The material lettering lines are recorded under, or 0. */
	public static function lettering_material_id(): int {
		$id   = self::settings()['lettering_material_id'];
		$post = $id ? get_post( $id ) : null;
		return $post && 'yp_material' === $post->post_type && 'publish' === $post->post_status ? $id : 0;
	}

	/**
	 * Once: the default decal materials (Material scope "Car decals",
	 * editable in Catalog > Materials) and the "Car Decals" page, which
	 * shows "Coming soon" to shoppers until car decals are opened.
	 */
	public function maybe_seed(): void {
		if ( get_option( self::SEEDED_OPTION ) || ! post_type_exists( 'yp_material' ) || ! class_exists( 'YeffoPrint_Commerce_Record_Meta' ) ) {
			return;
		}
		update_option( self::SEEDED_OPTION, 1, false );

		$materials = [
			[ 'Gloss Outdoor Vinyl', 'glossy', 0.0, 'Outdoor-rated printable vinyl with a gloss UV laminate on top.' ],
			[ 'Matte Outdoor Vinyl', 'matte', 0.0, 'Outdoor-rated printable vinyl with a matte UV laminate. No glare, great on glass.' ],
			[ 'Clear Outdoor Vinyl', 'clear', 1.00, 'Clear outdoor vinyl: the window or paint shows through anything not printed.' ],
			[ 'Lettering Vinyl', 'glossy', 0.0, 'White outdoor vinyl printed in solid colors and laminated, cut around each letter (vinyl lettering). Not shown as a printed decal material.' ],
		];
		$order        = 50;
		$lettering_id = 0;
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
			update_post_meta( $id, YeffoPrint_Commerce_Record_Meta::SCOPE, 'decal' );
			update_post_meta( $id, YeffoPrint_Commerce_Record_Meta::SWATCH_FINISH, $m[1] );
			update_post_meta( $id, YeffoPrint_Commerce_Record_Meta::PRICE_ADJUSTMENT, $m[2] );
			update_post_meta( $id, YeffoPrint_Commerce_Record_Meta::IN_STOCK, 1 );
			if ( false !== strpos( $m[0], 'Lettering' ) ) {
				$lettering_id = (int) $id;
			}
		}
		if ( $lettering_id ) {
			$s = self::settings();
			$s['lettering_material_id'] = $lettering_id;
			update_option( self::OPTION, $s, false );
		}

		if ( ! get_page_by_path( 'car-decals' ) ) {
			$page_id = wp_insert_post( [
				'post_type'   => 'page',
				'post_status' => 'publish',
				'post_title'  => __( 'Car Decals', 'yeffoprint-core' ),
				'post_name'   => 'car-decals',
			], true );
			if ( ! is_wp_error( $page_id ) && $page_id ) {
				update_post_meta( $page_id, '_wp_page_template', 'car-decals' );
			}
		}
	}

	/** Once: saved launch prices ($3.50 + $0.05/sq in, $6 minimum) become the 2026-12-21 ones. Prices Jeff changed himself stay. */
	public function maybe_reprice(): void {
		if ( get_option( 'yeffoprint_car_decals_repriced' ) ) {
			return;
		}
		update_option( 'yeffoprint_car_decals_repriced', 1 );
		$saved = get_option( self::OPTION, [] );
		if ( ! is_array( $saved ) || ! isset( $saved['base'], $saved['rate'], $saved['min_price'] ) ) {
			return; // Nothing saved: the defaults already apply.
		}
		if ( 3.5 === (float) $saved['base'] && 0.05 === (float) $saved['rate'] && 6.0 === (float) $saved['min_price'] ) {
			foreach ( [ 'base', 'rate', 'min_price', 'whole_dollars' ] as $k ) {
				$saved[ $k ] = self::DEFAULTS[ $k ];
			}
			update_option( self::OPTION, $saved, false );
		} elseif ( ! isset( $saved['whole_dollars'] ) ) {
			$saved['whole_dollars'] = false;
			update_option( self::OPTION, $saved, false );
		}
	}

	/* ------------------------------------------------------------------
	 * Sizes and prices
	 * ---------------------------------------------------------------- */

	/** Why a decal of this size can't be made, or ''. */
	public static function size_problem( float $w, float $h ): string {
		$s     = self::settings();
		$short = min( $w, $h );
		$long  = max( $w, $h );
		if ( $short < $s['min_side'] - 0.005 ) {
			/* translators: %s: inches */
			return sprintf( __( 'Decals need to be at least %s″ on each side.', 'yeffoprint-core' ), self::num( $s['min_side'] ) );
		}
		if ( $short > $s['max_short'] + 0.005 || $long > $s['max_long'] + 0.005 ) {
			/* translators: 1: short side inches, 2: long side inches */
			return sprintf( __( 'Decals can be up to %1$s″ on the short side and %2$s″ on the long side. Contact us for bigger ones.', 'yeffoprint-core' ), self::num( $s['max_short'] ), self::num( $s['max_long'] ) );
		}
		return '';
	}

	/** The size part of one decal: max(minimum, base + rate x area), to the cent or up to the whole dollar. */
	public static function size_price( float $w, float $h ): float {
		$s = self::settings();
		$price = max( $s['min_price'], $s['base'] + $s['rate'] * max( 0, $w ) * max( 0, $h ) );
		return $s['whole_dollars'] ? (float) ceil( round( $price, 4 ) ) : round( $price + 1e-9, 2 );
	}

	/**
	 * Same keys as YeffoPrint_Sticker_Pricing::calculate(), so the cart,
	 * order snapshot and admin read it like any sticker line.
	 */
	public static function breakdown( float $w, float $h, int $material_id, int $colors, int $quantity, ?int $tier_quantity = null ): array {
		$s             = self::settings();
		$quantity      = max( 1, $quantity );
		$tier_quantity = max( $quantity, (int) $tier_quantity );
		$size_base     = self::size_price( $w, $h );
		$material      = $material_id ? (float) get_post_meta( $material_id, YeffoPrint_Commerce_Record_Meta::PRICE_ADJUSTMENT, true ) : 0.0;
		$extra_colors  = max( 0, $colors - 1 ) * $s['extra_color'];

		$applied = null;
		foreach ( $s['tiers'] as $tier ) {
			if ( $tier_quantity >= $tier['threshold'] ) {
				$applied = $tier;
			}
		}
		$discount = $applied ? round( $size_base * $applied['value'] ) / 100 : 0.0; // whole cents, as the page shows
		$before   = max( 0, $size_base + $material + $extra_colors );
		$after    = max( 0, $size_base - $discount + $material + $extra_colors );

		return [
			'size_base_price'            => $size_base,
			'material_adjustment'        => $material,
			'type_adjustment'            => 0.0,
			'shape_adjustment'           => 0.0,
			'extra_color_adjustment'     => $extra_colors,
			'unit_price_before_discount' => round( $before, 4 ),
			'discount_per_unit'          => round( $discount, 4 ),
			'applied_tier'               => $applied,
			'unit_price_after_discount'  => round( $after, 4 ),
			'quantity'                   => $quantity,
			'tier_quantity'              => $tier_quantity,
			'total'                      => round( $after * $quantity, 2 ),
		];
	}

	/** Decals in the cart, for the decal bulk tiers. */
	public static function combined_quantity( ?\WC_Cart $cart = null ): int {
		$cart = $cart ?? ( function_exists( 'WC' ) ? WC()->cart : null );
		if ( ! $cart ) {
			return 0;
		}
		$total = 0;
		foreach ( $cart->get_cart() as $item ) {
			if ( ! empty( $item[ YeffoPrint_Cart_Item_Keys::CAR_DECAL ] ) ) {
				$total += (int) ( $item[ YeffoPrint_Cart_Item_Keys::TOTAL_QTY ] ?? 0 );
			}
		}
		return $total;
	}

	/** A decal cart line's (or order line values') breakdown. */
	public static function calculate_for_cart_item( array $cart_item, ?int $tier_quantity = null ): ?array {
		$decal = (array) ( $cart_item[ YeffoPrint_Cart_Item_Keys::CAR_DECAL ] ?? [] );
		$qty   = (int) ( $cart_item[ YeffoPrint_Cart_Item_Keys::TOTAL_QTY ] ?? 0 );
		$w     = (float) ( $cart_item[ YeffoPrint_Cart_Item_Keys::CUSTOM_WIDTH_IN ] ?? 0 );
		$h     = (float) ( $cart_item[ YeffoPrint_Cart_Item_Keys::CUSTOM_HEIGHT_IN ] ?? 0 );
		if ( ! $decal || $qty < 1 || $w <= 0 || $h <= 0 ) {
			return null;
		}
		return self::breakdown( $w, $h, (int) ( $cart_item[ YeffoPrint_Cart_Item_Keys::MATERIAL_ID ] ?? 0 ), max( 1, count( (array) ( $decal['colors'] ?? [] ) ) ), $qty, $tier_quantity ?? max( $qty, self::combined_quantity() ) );
	}

	/* ------------------------------------------------------------------
	 * Display
	 * ---------------------------------------------------------------- */

	private static function num( float $v ): string {
		return rtrim( rtrim( number_format( $v, 2, '.', '' ), '0' ), '.' );
	}

	public static function title( array $decal ): string {
		return 'lettering' === ( $decal['kind'] ?? '' ) ? __( 'Vinyl Lettering', 'yeffoprint-core' ) : __( 'Car Decal', 'yeffoprint-core' );
	}

	/** @return array<int,array{key:string,value:string}> */
	public static function display_rows( array $decal ): array {
		$rows   = [];
		$rows[] = [ 'key' => __( 'Decal', 'yeffoprint-core' ), 'value' => self::KINDS[ $decal['kind'] ?? 'printed' ] ?? self::KINDS['printed'] ];
		if ( ! empty( $decal['width_in'] ) && ! empty( $decal['height_in'] ) ) {
			$rows[] = [ 'key' => __( 'Decal size', 'yeffoprint-core' ), 'value' => self::num( (float) $decal['width_in'] ) . '″ × ' . self::num( (float) $decal['height_in'] ) . '″' ];
		}
		if ( ! empty( $decal['placement'] ) && isset( self::PLACEMENTS[ $decal['placement'] ] ) ) {
			$rows[] = [ 'key' => __( 'Goes on', 'yeffoprint-core' ), 'value' => self::PLACEMENTS[ $decal['placement'] ] ];
		}
		if ( 'lettering' === ( $decal['kind'] ?? '' ) ) {
			foreach ( (array) ( $decal['lines'] ?? [] ) as $i => $line ) {
				$rows[] = [
					/* translators: %d: line number */
					'key'   => sprintf( __( 'Line %d', 'yeffoprint-core' ), $i + 1 ),
					'value' => '“' . $line['text'] . '” · ' . $line['color'] . ( 'small' === ( $line['size'] ?? '' ) ? ' · small' : '' ),
				];
			}
			$rows[] = [ 'key' => __( 'Font', 'yeffoprint-core' ), 'value' => self::FONTS[ $decal['font'] ?? '' ] ?? '' ];
			$rows[] = [ 'key' => __( 'Colors', 'yeffoprint-core' ), 'value' => implode( ', ', (array) ( $decal['colors'] ?? [] ) ) ];
			if ( ! empty( $decal['min_letter_in'] ) ) {
				$rows[] = [ 'key' => __( 'Smallest letters', 'yeffoprint-core' ), 'value' => self::num( (float) $decal['min_letter_in'] ) . '″ tall' ];
			}
		}
		return $rows;
	}

	/* ------------------------------------------------------------------
	 * REST
	 * ---------------------------------------------------------------- */

	public function register_routes(): void {
		register_rest_route( self::NAMESPACE, '/car-decals/options', [
			'methods'             => \WP_REST_Server::READABLE,
			'callback'            => [ $this, 'options' ],
			'permission_callback' => '__return_true',
		] );
		register_rest_route( self::NAMESPACE, '/car-decals/lettering', [
			'methods'             => \WP_REST_Server::CREATABLE,
			'callback'            => [ $this, 'submit_lettering' ],
			'permission_callback' => '__return_true',
		] );
	}

	public function options() {
		$s         = self::settings();
		$materials = array_map( static function ( \WP_Post $post ) {
			return [
				'id'               => $post->ID,
				'name'             => $post->post_title,
				'in_stock'         => (bool) get_post_meta( $post->ID, YeffoPrint_Commerce_Record_Meta::IN_STOCK, true ),
				'price_adjustment' => (float) get_post_meta( $post->ID, YeffoPrint_Commerce_Record_Meta::PRICE_ADJUSTMENT, true ),
				'finish'           => YeffoPrint_Commerce_Record_Meta::swatch_finish( $post ),
				'description'      => wp_strip_all_tags( $post->post_content ),
			];
		}, self::printed_materials() );

		$size_id = class_exists( 'YeffoPrint_Sticker_Packs' ) ? YeffoPrint_Sticker_Packs::custom_size_id() : 0;

		return rest_ensure_response( [
			'open'      => $s['enabled'],
			'can_order' => self::can_order(),
			'paused'    => class_exists( 'YeffoPrint_Sales_Pause' ) && YeffoPrint_Sales_Pause::is_paused(),
			// The Sticker Designer reads these in its own shape (custom-stickers/options).
			'sizes'            => $size_id ? [ [ 'id' => $size_id, 'name' => 'Custom', 'price' => 0, 'width_in' => 0, 'height_in' => 0, 'is_custom' => true ] ] : [],
			'materials'        => $materials,
			'sticker_types'    => [ 'die_cut' => __( 'Die-cut', 'yeffoprint-core' ) ],
			'shapes'           => YeffoPrint_Sticker_Pricing::SHAPES,
			'white_ink'        => YeffoPrint_Sticker_Design::white_ink(),
			'enhance'          => class_exists( 'YeffoPrint_Art_Enhancer' ) && YeffoPrint_Art_Enhancer::is_enabled(),
			'quantity_presets' => [ 1, 2, 3, 5, 10, 25 ],
			'pricing'          => [
				'type_adjustments'        => [ 'die_cut' => 0 ],
				'shape_adjustments'       => (object) [],
				'tiers'                   => $s['tiers'],
				'custom_base_per_sticker' => $s['base'],
				'custom_rate_per_sq_in'   => $s['rate'],
				'custom_min_area_sq_in'   => 0,
				'min_unit_price'          => $s['min_price'],
				'whole_dollars'           => $s['whole_dollars'],
				'min_quantity'            => 1,
				'custom_min_side_in'      => $s['min_side'],
				'custom_max_short_in'     => $s['max_short'],
				'custom_max_long_in'      => $s['max_long'],
				'extra_color'             => $s['extra_color'],
			],
			'lettering' => [
				'available'     => (bool) self::lettering_material_id(),
				'colors'        => $s['colors'],
				'fonts'         => self::FONTS,
				'max_lines'     => self::MAX_LINES,
				'max_chars'     => self::MAX_LINE_CHARS,
				'min_letter_in' => self::MIN_LETTER_IN,
			],
			'placements' => self::PLACEMENTS,
		] );
	}

	private static function error( string $code, string $message, int $status = 400 ): \WP_Error {
		return new \WP_Error( 'yeffoprint_decal_' . $code, $message, [ 'status' => $status ] );
	}

	/** Shared gate for both kinds: open (or a manager testing) and sales not paused. */
	public static function gate() {
		if ( class_exists( 'YeffoPrint_Sales_Pause' ) && YeffoPrint_Sales_Pause::is_paused() ) {
			return new \WP_Error( 'yeffoprint_sales_paused', YeffoPrint_Sales_Pause::message(), [ 'status' => 403 ] );
		}
		if ( ! self::can_order() ) {
			return self::error( 'closed', __( 'Car decals aren’t open for orders yet. Check back soon!', 'yeffoprint-core' ), 403 );
		}
		return true;
	}

	/**
	 * Checks a printed decal from the Sticker Designer's decal mode
	 * (YeffoPrint_Custom_Sticker_Controller::submit()) and returns the
	 * CAR_DECAL cart data for it.
	 *
	 * @return array|\WP_Error
	 */
	public static function check_printed( \WP_REST_Request $request, int $material_id, string $sticker_type, float $w, float $h, int $quantity ) {
		$gate = self::gate();
		if ( is_wp_error( $gate ) ) {
			return $gate;
		}
		if ( ! self::is_printed_material( $material_id ) ) {
			return self::error( 'material', __( 'Please choose a decal material.', 'yeffoprint-core' ) );
		}
		if ( 'die_cut' !== $sticker_type ) {
			return self::error( 'type', __( 'Decals are cut to shape (die-cut).', 'yeffoprint-core' ) );
		}
		if ( $quantity < 1 || $quantity > 1000 ) {
			return self::error( 'quantity', __( 'Please choose how many decals (1 to 1,000).', 'yeffoprint-core' ) );
		}
		$problem = self::size_problem( $w, $h );
		if ( '' !== $problem ) {
			return self::error( 'size', $problem );
		}
		$placement = sanitize_key( (string) $request->get_param( 'placement' ) );
		return [
			'kind'      => 'printed',
			'width_in'  => round( $w, 2 ),
			'height_in' => round( $h, 2 ),
			'placement' => isset( self::PLACEMENTS[ $placement ] ) ? $placement : 'other',
			'colors'    => [],
		];
	}

	/**
	 * Vinyl lettering: the letter shapes the page outlined, one layer per
	 * vinyl color, plus a preview picture. Adds one Custom Stickers line.
	 */
	public function submit_lettering( \WP_REST_Request $request ) {
		if ( ! function_exists( 'WC' ) ) {
			return self::error( 'cart_unavailable', __( 'The cart is not available right now.', 'yeffoprint-core' ), 503 );
		}
		$gate = self::gate();
		if ( is_wp_error( $gate ) ) {
			return $gate;
		}
		if ( YeffoPrint_Spam_Guard::over_limit( 'custom-stickers', 30, HOUR_IN_SECONDS ) ) {
			YeffoPrint_Spam_Guard::record( 'custom-stickers', 'Too many requests from one connection', '' );
			return self::error( 'rate_limited', __( 'Too many requests sent recently. Please wait a few minutes and try again.', 'yeffoprint-core' ), 429 );
		}

		$s           = self::settings();
		$material_id = self::lettering_material_id();
		if ( ! $material_id || ! get_post_meta( $material_id, YeffoPrint_Commerce_Record_Meta::IN_STOCK, true ) ) {
			return self::error( 'no_vinyl', __( 'Vinyl lettering isn’t available right now.', 'yeffoprint-core' ), 503 );
		}

		$palette = [];
		foreach ( $s['colors'] as $c ) {
			$palette[ $c['hex'] ] = $c['name'];
		}

		$lines = [];
		foreach ( array_slice( (array) $request->get_param( 'lines' ), 0, self::MAX_LINES ) as $row ) {
			$row  = (array) $row;
			$text = mb_substr( trim( sanitize_text_field( (string) ( $row['text'] ?? '' ) ) ), 0, self::MAX_LINE_CHARS );
			$hex  = strtoupper( (string) sanitize_hex_color( (string) ( $row['color'] ?? '' ) ) );
			if ( '' === $text ) {
				continue;
			}
			if ( ! isset( $palette[ $hex ] ) ) {
				return self::error( 'color', __( 'Please pick a vinyl color for each line.', 'yeffoprint-core' ) );
			}
			$lines[] = [ 'text' => $text, 'color' => $palette[ $hex ], 'hex' => $hex, 'size' => 'small' === ( $row['size'] ?? '' ) ? 'small' : 'large' ];
		}
		if ( ! $lines ) {
			return self::error( 'text', __( 'Please type your lettering.', 'yeffoprint-core' ) );
		}

		$font = sanitize_key( (string) $request->get_param( 'font' ) );
		if ( ! isset( self::FONTS[ $font ] ) ) {
			return self::error( 'font', __( 'Please pick a font.', 'yeffoprint-core' ) );
		}
		$align = in_array( $request->get_param( 'align' ), [ 'left', 'center', 'right' ], true ) ? (string) $request->get_param( 'align' ) : 'center';

		$w = round( (float) $request->get_param( 'width_in' ), 2 );
		$h = round( (float) $request->get_param( 'height_in' ), 2 );
		$problem = self::size_problem( $w, $h );
		if ( '' !== $problem ) {
			return self::error( 'size', $problem );
		}
		$min_letter = round( (float) $request->get_param( 'min_letter_in' ), 2 );
		if ( $min_letter > 0 && $min_letter < self::MIN_LETTER_IN ) {
			/* translators: %s: inches */
			return self::error( 'small', sprintf( __( 'Some letters are only %s″ tall, too small to cut and apply. Make the lettering wider or that line large.', 'yeffoprint-core' ), self::num( $min_letter ) ) );
		}

		$quantity = absint( $request->get_param( 'quantity' ) );
		if ( $quantity < 1 || $quantity > 1000 ) {
			return self::error( 'quantity', __( 'Please choose how many decals (1 to 1,000).', 'yeffoprint-core' ) );
		}

		// The cut file: one layer per vinyl color used, letters in inches.
		$used   = array_values( array_unique( array_column( $lines, 'hex' ) ) );
		$layers = [];
		foreach ( (array) $request->get_param( 'layers' ) as $layer ) {
			$layer = (array) $layer;
			$hex   = strtoupper( (string) sanitize_hex_color( (string) ( $layer['color'] ?? '' ) ) );
			$paths = (string) ( $layer['paths'] ?? '' );
			if ( ! in_array( $hex, $used, true ) || isset( $layers[ $hex ] ) ) {
				continue;
			}
			$parsed = YeffoPrint_Cut_Pdf::parse_paths( $paths );
			if ( ! $parsed || ! self::paths_fit( $parsed, $w, $h ) ) {
				return self::error( 'paths', __( 'Couldn’t prepare your lettering file. Please refresh the page and try again.', 'yeffoprint-core' ) );
			}
			$layers[ $hex ] = [ 'color' => $palette[ $hex ], 'hex' => $hex, 'paths' => $paths ];
		}
		if ( count( $layers ) !== count( $used ) ) {
			return self::error( 'paths', __( 'Couldn’t prepare your lettering file. Please refresh the page and try again.', 'yeffoprint-core' ) );
		}

		$preview_id = absint( $request->get_param( 'preview_id' ) );
		if ( ! $preview_id || ! wp_attachment_is_image( $preview_id ) ) {
			return self::error( 'preview', __( 'Couldn’t save your lettering preview. Please try again.', 'yeffoprint-core' ) );
		}

		$size_id    = class_exists( 'YeffoPrint_Sticker_Packs' ) ? YeffoPrint_Sticker_Packs::custom_size_id() : 0;
		$product_id = YeffoPrint_Custom_Sticker_Product::get_product_id();
		if ( ! $size_id || ! $product_id ) {
			return self::error( 'unavailable', __( 'Vinyl lettering isn’t available right now.', 'yeffoprint-core' ), 503 );
		}

		$placement = sanitize_key( (string) $request->get_param( 'placement' ) );
		$decal     = [
			'kind'          => 'lettering',
			'width_in'      => $w,
			'height_in'     => $h,
			'placement'     => isset( self::PLACEMENTS[ $placement ] ) ? $placement : 'other',
			'lines'         => array_map( static function ( $l ) {
				return [ 'text' => $l['text'], 'color' => $l['color'], 'size' => $l['size'] ];
			}, $lines ),
			'font'          => $font,
			'align'         => $align,
			'colors'        => array_values( array_map( static function ( $l ) { return $l['color']; }, $layers ) ),
			'min_letter_in' => $min_letter,
		];

		$instructions = implode( "\n", array_map( static function ( $row ) {
			return $row['key'] . ': ' . $row['value'];
		}, self::display_rows( $decal ) ) );
		$note = sanitize_textarea_field( (string) $request->get_param( 'instructions' ) );
		if ( '' !== $note ) {
			$instructions .= "\n" . __( 'Customer note', 'yeffoprint-core' ) . ': ' . $note;
		}

		$custom_order_id = wp_insert_post( [
			'post_type'   => 'yp_custom_order',
			'post_status' => 'draft', // Publishes once payment completes (class-custom-order-payment.php).
			/* translators: 1: first line of lettering, 2: date/time */
			'post_title'  => sprintf( __( 'Vinyl Lettering: %1$s — %2$s', 'yeffoprint-core' ), mb_substr( $lines[0]['text'], 0, 30 ), current_time( 'Y-m-d H:i' ) ),
		], true );
		if ( is_wp_error( $custom_order_id ) ) {
			return self::error( 'record', __( 'Couldn’t add your lettering. Please try again.', 'yeffoprint-core' ), 500 );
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
		// The lettering file stays on the request (it can be long); the cart gets the rest.
		$saved_design = $design + [
			'lettering' => [
				'page_w' => round( $w + 1, 4 ),
				'page_h' => round( $h + 1, 4 ),
				'layers' => array_values( $layers ),
			],
		];

		update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::ORDER_TYPE, 'sticker' );
		update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::SIZE_ID, $size_id );
		update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::MATERIAL_ID, $material_id );
		update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::QUANTITY, $quantity );
		update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::STICKER_TYPE, 'die_cut' );
		update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::SHAPE, 'custom' );
		update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::CUSTOM_WIDTH_IN, $w );
		update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::CUSTOM_HEIGHT_IN, $h );
		update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::INSTRUCTIONS, $instructions );
		update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::ARTWORK_UPLOADS, [ $preview_id ] );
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
			YeffoPrint_Cart_Item_Keys::CUSTOM_WIDTH_IN  => $w,
			YeffoPrint_Cart_Item_Keys::CUSTOM_HEIGHT_IN => $h,
			YeffoPrint_Cart_Item_Keys::TOTAL_QTY        => $quantity,
			YeffoPrint_Cart_Item_Keys::STICKER_DESIGN   => $design,
			YeffoPrint_Cart_Item_Keys::CAR_DECAL        => $decal,
		];

		YeffoPrint_Cart_Pricing::allow_next_add( true );
		$cart_item_key = WC()->cart->add_to_cart( $product_id, $quantity, 0, [], $cart_item_data );
		YeffoPrint_Cart_Pricing::allow_next_add( false );

		if ( ! $cart_item_key ) {
			wp_delete_post( $custom_order_id, true );
			return self::error( 'add_failed', __( 'Couldn’t add your lettering to your cart.', 'yeffoprint-core' ) );
		}

		return rest_ensure_response( [
			'success'      => true,
			'checkout_url' => wc_get_checkout_url(),
			'cart_count'   => WC()->cart->get_cart_contents_count(),
			'drawer_html'  => class_exists( 'YeffoPrint_Cart_Controller' ) ? YeffoPrint_Cart_Controller::drawer_html() : '',
		] );
	}

	/**
	 * Every point of the letter shapes sits on the page (the decal plus a
	 * half inch all round for the weeding box), so the price, which goes
	 * by width x height, matches what gets cut.
	 */
	private static function paths_fit( array $paths, float $w, float $h ): bool {
		$max_x = $w + 1.02;
		$max_y = $h + 1.02;
		foreach ( $paths as $path ) {
			foreach ( $path as $op ) {
				for ( $i = 1, $n = count( $op ); $i < $n; $i += 2 ) {
					if ( $op[ $i ] < -0.02 || $op[ $i ] > $max_x || $op[ $i + 1 ] < -0.02 || $op[ $i + 1 ] > $max_y ) {
						return false;
					}
				}
			}
		}
		return true;
	}
}
