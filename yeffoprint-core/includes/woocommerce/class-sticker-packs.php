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
 * Three collections share the page (tabs, ?collection=):
 *  - thank-you: thank-you and packaging stickers (the original set)
 *  - vial:      vial-top stickers for 2mL/3mL (0.5") and 10mL (0.75")
 *               caps. Their QR codes always use one of our short links
 *               (class-short-links.php), so the customer can change what
 *               the printed code opens any time.
 *  - home:      candle and jar stickers.
 *
 * Pack prices are set per collection in the admin app's Pricing screen.
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Sticker_Packs {

	private const NAMESPACE = 'yeffoprint-core/v1';

	public const PRICES_OPTION = 'yeffoprint_sticker_pack_prices';

	public const PACK_SIZES = [ 25, 50, 100 ];

	/**
	 * name, packs, personal_only (every design needs the shopper's own
	 * details, so only the personalized price applies), formula (priced by
	 * the custom sticker formula at the design's own size, see
	 * formula_total(), instead of the flat pack prices in Pricing).
	 */
	public const COLLECTIONS = [
		'thank-you' => [
			'name'          => 'Thank-you & packaging',
			'packs'         => [ 25, 50, 100 ],
			'personal_only' => false,
			'formula'       => true,
			// Ready-made designs (nothing typed or uploaded) take this % off the sticker's size price (Jeff, 2026-12-01).
			'premade_discount' => 20,
		],
		'vial'      => [
			'name'          => 'Vial-top QR',
			'packs'         => [ 50, 100, 250 ],
			'personal_only' => true,
			'formula'       => true,
			// Cap stickers are tiny: charged as 1 sq in instead of the usual 4 sq in minimum (Jeff: "a bit cheaper, they're so small").
			'min_area'      => 1.0,
			// Cap stickers matched to a label order come in the labels' own count, not a pack size.
			'any_quantity'  => true,
		],
		'home'      => [
			'name'          => 'Candle & jar',
			'packs'         => [ 25, 50, 100 ],
			'personal_only' => true,
			'formula'       => true,
		],
	];

	/** Color choices on designs with a 'color' field. The first is the default. */
	public const COLORS = [ '#E6007E', '#2E5BD8', '#14A37F', '#F5A623', '#7B3FE4', '#E64545', '#0EA5B7', '#161B2C' ];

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

		// Brand bundles only (class-brand-bundles.php): 'hidden' keeps it off /sticker-packs/, 'any_quantity' sells one per kit.
		'brand-thanks' => [ 'name' => 'Brand Thank-You',           'w' => 2, 'h' => 2, 'shape' => 'circle',         'fields' => [ 'line' => 'required', 'qr' => 'optional' ], 'personal' => true, 'hidden' => true, 'any_quantity' => true ],

		// Vial tops. 'qr' => 'short' = a short link QR (yeffodesign.com/v/CODE), required.
		'vial-qr'     => [ 'collection' => 'vial', 'name' => 'QR Only',            'w' => 0.5,  'h' => 0.5,  'shape' => 'circle', 'fits' => '2mL & 3mL caps', 'fields' => [ 'qr' => 'short', 'color' => 'optional' ] ],
		'vial-qr-lg'  => [ 'collection' => 'vial', 'name' => 'QR Only (large)',    'w' => 0.75, 'h' => 0.75, 'shape' => 'circle', 'fits' => '10mL caps',      'fields' => [ 'qr' => 'short', 'color' => 'optional' ] ],
		'vial-ring'   => [ 'collection' => 'vial', 'name' => 'QR + Name Ring',     'w' => 0.75, 'h' => 0.75, 'shape' => 'circle', 'fits' => '10mL caps',      'fields' => [ 'qr' => 'short', 'line' => 'required', 'handle' => 'optional', 'color' => 'optional' ],
			'max' => [ 'line' => 16, 'handle' => 12 ], 'labels' => [ 'line' => 'Name and strength', 'handle' => 'Lot or batch' ], 'placeholders' => [ 'line' => 'TB-500 5 MG', 'handle' => 'LOT 2411-B' ] ],
		'vial-seal'   => [ 'collection' => 'vial', 'name' => 'Test Report Seal',   'w' => 0.75, 'h' => 0.75, 'shape' => 'circle', 'fits' => '10mL caps',      'fields' => [ 'qr' => 'short', 'line' => 'optional', 'color' => 'optional' ],
			'max' => [ 'line' => 20 ], 'labels' => [ 'line' => 'Ring text' ], 'hints' => [ 'line' => 'Replaces "SCAN FOR TEST REPORT".' ] ],
		'vial-dot'    => [ 'collection' => 'vial', 'name' => 'Color Dot',          'w' => 0.5,  'h' => 0.5,  'shape' => 'circle', 'fits' => '2mL & 3mL caps', 'fields' => [ 'line' => 'required', 'handle' => 'optional', 'color' => 'optional' ],
			'max' => [ 'line' => 5, 'handle' => 10 ], 'labels' => [ 'line' => 'Short name', 'handle' => 'Second line' ], 'placeholders' => [ 'line' => 'BPC', 'handle' => '10 mg' ], 'hints' => [ 'line' => 'Up to 5 letters, big enough to read from above.' ] ],
		'vial-dot-lg' => [ 'collection' => 'vial', 'name' => 'Color Dot (large)',  'w' => 0.75, 'h' => 0.75, 'shape' => 'circle', 'fits' => '10mL caps',      'fields' => [ 'line' => 'required', 'handle' => 'optional', 'color' => 'optional' ],
			'max' => [ 'line' => 6, 'handle' => 12 ], 'labels' => [ 'line' => 'Short name', 'handle' => 'Second line' ], 'placeholders' => [ 'line' => 'GHK', 'handle' => '50 mg · #3' ] ],

		// Candle and jar.
		'candle-front'  => [ 'collection' => 'home', 'name' => 'Candle Front',      'w' => 3.5, 'h' => 2,   'shape' => 'rounded_square', 'fits' => '8 oz tins & jars', 'fields' => [ 'line' => 'required', 'shop' => 'optional', 'details' => 'optional', 'size_text' => 'optional' ],
			'max' => [ 'line' => 22 ], 'labels' => [ 'line' => 'Scent' ], 'placeholders' => [ 'line' => 'Cedar & Smoke', 'shop' => 'EMBER & OAK', 'details' => 'SOY WAX · COTTON WICK', 'size_text' => '8 OZ · 227 G' ] ],
		'candle-bottom' => [ 'collection' => 'home', 'name' => 'Candle Safety + QR', 'w' => 2,  'h' => 2,   'shape' => 'circle', 'fits' => 'Candle bottoms', 'fields' => [ 'shop' => 'optional', 'qr' => 'optional', 'handle' => 'optional' ],
			'labels' => [ 'handle' => 'Website under the QR' ], 'placeholders' => [ 'shop' => 'EMBER & OAK', 'handle' => 'emberandoak.shop' ] ],
		'jar-lid'       => [ 'collection' => 'home', 'name' => 'Jam & Honey Lid',   'w' => 2.5, 'h' => 2.5, 'shape' => 'circle', 'fits' => 'Regular mouth lids', 'fields' => [ 'line' => 'required', 'shop' => 'optional', 'details' => 'optional' ],
			'max' => [ 'line' => 16 ], 'labels' => [ 'line' => 'Product', 'shop' => 'Name in script' ], 'placeholders' => [ 'line' => 'PEACH JAM', 'shop' => "Nana's", 'details' => 'Small batch · Aug 2026' ] ],
		'cosmetic-lid'  => [ 'collection' => 'home', 'name' => 'Cosmetic Jar Lid',  'w' => 2.5, 'h' => 2.5, 'shape' => 'circle', 'fits' => '4 oz & 8 oz jars', 'fields' => [ 'line' => 'required', 'shop' => 'optional', 'details' => 'optional' ],
			'max' => [ 'line' => 24 ], 'labels' => [ 'line' => 'Product' ], 'placeholders' => [ 'line' => 'Whipped Body Butter', 'shop' => 'GLOW SKIN CO.', 'details' => 'VANILLA · 4 OZ' ], 'hints' => [ 'line' => 'Two words wrap onto two lines.' ] ],
		'jar-front'     => [ 'collection' => 'home', 'name' => 'Jar Front (kraft)', 'w' => 3,   'h' => 2,   'shape' => 'rounded_square', 'fits' => 'Mason & pantry jars', 'fields' => [ 'line' => 'required', 'shop' => 'optional', 'details' => 'optional', 'size_text' => 'optional' ],
			'max' => [ 'line' => 18 ], 'labels' => [ 'line' => 'Product' ], 'placeholders' => [ 'line' => 'Wildflower Honey', 'shop' => 'HAPPY HIVE FARM', 'details' => 'Raw · Unfiltered', 'size_text' => '12 OZ' ] ],
		// Pantry set: one sticker per word the shopper lists, 'copies' of each, all on one line.
		'pantry'        => [ 'collection' => 'home', 'name' => 'Pantry Set', 'w' => 3, 'h' => 1.5, 'shape' => 'rounded_square', 'fits' => 'canisters & pantry jars', 'list' => true, 'default_color' => '#161B2C',
			'fields' => [ 'words' => 'required', 'color' => 'optional' ], 'placeholders' => [ 'words' => "FLOUR\nSUGAR\nBROWN SUGAR\nOATS\nRICE\nPASTA\nCOFFEE\nTEA" ] ],
	];

	/** Pantry set limits: words per set, letters per word, copies of each. */
	public const MAX_WORDS     = 30;
	public const MAX_WORD_LEN  = 18;
	public const COPIES        = [ 1, 2, 3, 4 ];

	/** The smallest sticker line (same minimum as Custom Stickers). */
	public static function min_quantity(): int {
		return class_exists( 'YeffoPrint_Sticker_Pricing' ) ? max( 1, YeffoPrint_Sticker_Pricing::get_min_quantity() ) : 10;
	}

	/** One word per line, trimmed, capped, blank lines dropped. */
	public static function clean_words( $raw ): array {
		$lines = is_array( $raw ) ? $raw : preg_split( '/\r\n|\r|\n/', (string) $raw );
		$words = [];
		foreach ( $lines as $line ) {
			$word = mb_substr( trim( sanitize_text_field( (string) $line ) ), 0, self::MAX_WORD_LEN );
			if ( '' !== $word ) {
				$words[] = $word;
			}
		}
		return array_slice( $words, 0, self::MAX_WORDS );
	}

	public static function is_formula( string $collection ): bool {
		return ! empty( self::COLLECTIONS[ $collection ]['formula'] );
	}

	public const MAX_LINE   = 28;
	public const MAX_HANDLE = 30;
	public const MAX_SHOP   = 24;
	public const MAX_DETAILS = 36;
	public const MAX_SIZE_TEXT = 16;

	public static function collection_of( string $design_key ): string {
		$c = self::DESIGNS[ $design_key ]['collection'] ?? 'thank-you';
		return isset( self::COLLECTIONS[ $c ] ) ? $c : 'thank-you';
	}

	public static function pack_sizes( string $collection ): array {
		return self::COLLECTIONS[ $collection ]['packs'] ?? self::PACK_SIZES;
	}

	/** A design's max length for a text field. */
	public static function max_len( array $design, string $field ): int {
		$defaults = [ 'line' => self::MAX_LINE, 'handle' => self::MAX_HANDLE, 'shop' => self::MAX_SHOP, 'details' => self::MAX_DETAILS, 'size_text' => self::MAX_SIZE_TEXT ];
		return (int) ( $design['max'][ $field ] ?? ( $defaults[ $field ] ?? 28 ) );
	}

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
	public static function default_prices( string $collection = 'thank-you' ): array {
		switch ( $collection ) {
			case 'vial':
				return [
					'premade'  => [ 50 => 10.0, 100 => 18.0, 250 => 40.0 ],
					'personal' => [ 50 => 10.0, 100 => 18.0, 250 => 40.0 ],
					'finish'   => [ 50 => 2.0, 100 => 3.0, 250 => 6.0 ],
				];
			case 'home':
				return [
					'premade'  => [ 25 => 14.0, 50 => 24.0, 100 => 42.0 ],
					'personal' => [ 25 => 14.0, 50 => 24.0, 100 => 42.0 ],
					'finish'   => [ 25 => 3.0, 50 => 5.0, 100 => 8.0 ],
				];
			default:
				return [
					'premade'  => [ 25 => 7.0, 50 => 12.0, 100 => 20.0 ],
					'personal' => [ 25 => 10.0, 50 => 16.0, 100 => 26.0 ],
					// Extra for a specialty material (holographic, prism, metallic...).
					'finish'   => [ 25 => 2.0, 50 => 3.0, 100 => 5.0 ],
				];
		}
	}

	/** The saved option, always as { collection: { group: { pack: price } } } (older saves held thank-you prices only, flat). */
	private static function saved_prices(): array {
		$saved = get_option( self::PRICES_OPTION, [] );
		$saved = is_array( $saved ) ? $saved : [];
		if ( isset( $saved['premade'] ) || isset( $saved['personal'] ) || isset( $saved['finish'] ) ) {
			$saved = [ 'thank-you' => $saved ];
		}
		return $saved;
	}

	/** @return array{premade: array<int,float>, personal: array<int,float>, finish: array<int,float>} */
	public static function get_prices( string $collection = 'thank-you' ): array {
		$saved  = self::saved_prices()[ $collection ] ?? [];
		$prices = self::default_prices( $collection );
		foreach ( $prices as $group => $by_pack ) {
			foreach ( $by_pack as $pack => $default ) {
				if ( isset( $saved[ $group ][ $pack ] ) && is_numeric( $saved[ $group ][ $pack ] ) ) {
					$prices[ $group ][ $pack ] = max( 0.0, round( (float) $saved[ $group ][ $pack ], 2 ) );
				}
			}
		}
		if ( ! empty( self::COLLECTIONS[ $collection ]['personal_only'] ) ) {
			$prices['premade'] = $prices['personal'];
		}
		return $prices;
	}

	/** Every collection's prices for the admin app's Pricing screen. */
	public static function admin_prices(): array {
		$out = [];
		foreach ( self::COLLECTIONS as $key => $collection ) {
			if ( self::is_formula( $key ) ) {
				continue; // Priced by the custom sticker formula (Pricing › Stickers), nothing to set here.
			}
			$out[] = [
				'key'           => $key,
				'name'          => $collection['name'],
				'packs'         => $collection['packs'],
				'personal_only' => ! empty( $collection['personal_only'] ),
				'prices'        => self::get_prices( $key ),
			];
		}
		return $out;
	}

	/**
	 * @param mixed $raw The admin app's { collection: { premade: {25: 7, ...}, personal: {...}, finish: {...} } },
	 *                   or the older flat { premade, personal, finish } for thank-you packs.
	 */
	public static function save_prices( $raw ): void {
		if ( ! is_array( $raw ) ) {
			return;
		}
		if ( isset( $raw['premade'] ) || isset( $raw['personal'] ) || isset( $raw['finish'] ) ) {
			$raw = [ 'thank-you' => $raw ];
		}
		$all = [];
		foreach ( array_keys( self::COLLECTIONS ) as $collection ) {
			$prices = self::get_prices( $collection );
			$in     = isset( $raw[ $collection ] ) && is_array( $raw[ $collection ] ) ? $raw[ $collection ] : [];
			foreach ( $prices as $group => $by_pack ) {
				foreach ( $by_pack as $pack => $current ) {
					$value = $in[ $group ][ $pack ] ?? ( $in[ $group ][ (string) $pack ] ?? null );
					if ( is_numeric( $value ) ) {
						$prices[ $group ][ $pack ] = max( 0.0, round( (float) $value, 2 ) );
					}
				}
			}
			$all[ $collection ] = $prices;
		}
		update_option( self::PRICES_OPTION, $all, false );
	}

	/** True for a material with an extra charge (holographic, prism, metallic...), which adds the pack's "finish" price. */
	public static function is_specialty_material( int $material_id ): bool {
		return $material_id && (float) get_post_meta( $material_id, YeffoPrint_Commerce_Record_Meta::PRICE_ADJUSTMENT, true ) > 0;
	}

	/**
	 * The custom sticker formula for a design at its own size: what the
	 * same stickers cost on /custom-stickers/ (base + area rate, the
	 * quantity tier, material and shape add-ons). Returns the breakdown, or
	 * null when it can't be priced (no published Custom size).
	 */
	public static function formula_breakdown( string $design_key, int $quantity, int $material_id, bool $personal = true ): ?array {
		$breakdown = self::formula_base_breakdown( $design_key, $quantity, $material_id );
		$off       = (float) ( self::COLLECTIONS[ self::collection_of( $design_key ) ]['premade_discount'] ?? 0 );
		if ( ! $breakdown || $personal || $off <= 0 ) {
			return $breakdown;
		}
		// Ready-made: the discount comes off the size price only; material and shape extras stay full price, like the bulk tiers.
		$cut = max( 0.0, (float) $breakdown['size_base_price'] - (float) $breakdown['discount_per_unit'] ) * $off / 100;
		$breakdown['premade_discount']          = round( $cut, 4 );
		$breakdown['unit_price_after_discount'] = round( max( 0.0, (float) $breakdown['unit_price_after_discount'] - $cut ), 4 );
		$breakdown['total']                     = round( $breakdown['unit_price_after_discount'] * $breakdown['quantity'], 2 );
		return $breakdown;
	}

	private static function formula_base_breakdown( string $design_key, int $quantity, int $material_id ): ?array {
		$design  = self::DESIGNS[ $design_key ] ?? null;
		$size_id = $design ? self::custom_size_id() : 0;
		if ( ! $size_id || $quantity < 1 || ! class_exists( 'YeffoPrint_Sticker_Pricing' ) ) {
			return null;
		}
		$min_area = self::COLLECTIONS[ self::collection_of( $design_key ) ]['min_area'] ?? null;
		if ( null !== $min_area ) {
			return YeffoPrint_Sticker_Pricing::calculate_small( (float) $design['w'], (float) $design['h'], (float) $min_area, $material_id, 'die_cut', (string) $design['shape'], $quantity, $quantity );
		}
		$breakdown = YeffoPrint_Sticker_Pricing::calculate( $size_id, (float) $design['w'], (float) $design['h'], $material_id, 'die_cut', (string) $design['shape'], $quantity, $quantity );
		return is_wp_error( $breakdown ) ? null : $breakdown;
	}

	/** Price of one whole pack. Formula collections pass the design. */
	public static function pack_price( int $pack, bool $personal, int $material_id, string $collection = 'thank-you', string $design_key = '' ): float {
		if ( self::is_formula( $collection ) ) {
			$breakdown = self::formula_breakdown( $design_key, $pack, $material_id, $personal );
			return $breakdown ? (float) $breakdown['total'] : 0.0;
		}
		$prices = self::get_prices( $collection );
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
		$pack       = (array) ( $cart_item[ YeffoPrint_Cart_Item_Keys::STICKER_PACK ] ?? [] );
		$size       = (int) ( $pack['pack'] ?? 0 );
		$design_key = (string) ( $pack['design'] ?? '' );
		$collection = self::collection_of( $design_key );
		if ( ! self::valid_quantity( $design_key, $size ) ) {
			return null;
		}
		$material_id = (int) ( $cart_item[ YeffoPrint_Cart_Item_Keys::MATERIAL_ID ] ?? 0 );
		if ( self::is_formula( $collection ) ) {
			$breakdown = self::formula_breakdown( $design_key, $size, $material_id, ! empty( $pack['personal'] ) );
			return $breakdown ? (float) $breakdown['unit_price_after_discount'] : null;
		}
		$price = self::pack_price( $size, ! empty( $pack['personal'] ), $material_id, $collection );
		return round( $price / $size, 4 );
	}

	/** A pack size the design sells in (a pantry set: its words × copies, at least the sticker minimum). */
	public static function valid_quantity( string $design_key, int $quantity ): bool {
		if ( ! isset( self::DESIGNS[ $design_key ] ) ) {
			return false;
		}
		if ( ! empty( self::DESIGNS[ $design_key ]['list'] ) ) {
			return $quantity >= self::min_quantity() && $quantity <= self::MAX_WORDS * max( self::COPIES );
		}
		$collection = self::collection_of( $design_key );
		$any        = ! empty( self::COLLECTIONS[ $collection ]['any_quantity'] ) || ! empty( self::DESIGNS[ $design_key ]['any_quantity'] );
		if ( $any && $quantity >= self::min_quantity() && $quantity <= 10000 ) {
			return true;
		}
		return in_array( $quantity, self::pack_sizes( $collection ), true );
	}

	/** Same shape as YeffoPrint_Sticker_Pricing::calculate()'s breakdown, for the order line's pricing snapshot. */
	public static function pricing_snapshot( array $cart_item ): ?array {
		$unit = self::unit_price_for_cart_item( $cart_item );
		if ( null === $unit ) {
			return null;
		}
		$pack = (array) $cart_item[ YeffoPrint_Cart_Item_Keys::STICKER_PACK ];
		$size = (int) $pack['pack'];

		if ( self::is_formula( self::collection_of( (string) ( $pack['design'] ?? '' ) ) ) ) {
			$breakdown = self::formula_breakdown( (string) $pack['design'], $size, (int) ( $cart_item[ YeffoPrint_Cart_Item_Keys::MATERIAL_ID ] ?? 0 ), ! empty( $pack['personal'] ) );
			if ( $breakdown ) {
				return array_merge( [ 'pack' => $size, 'pack_price' => (float) $breakdown['total'] ], $breakdown );
			}
		}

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
		$words = isset( $pack['words'] ) && is_array( $pack['words'] ) ? $pack['words'] : [];
		$rows  = [
			[
				'key'   => __( 'Sticker pack', 'yeffoprint-core' ),
				'value' => $words
					? sprintf( /* translators: 1: design name, 2: words, 3: copies, 4: total */ __( '%1$s, %2$d words × %3$d each (%4$d stickers)', 'yeffoprint-core' ), $design['name'], count( $words ), (int) ( $pack['copies'] ?? 1 ), (int) $pack['pack'] )
					: sprintf( /* translators: 1: design name, 2: pack size */ __( '%1$s, pack of %2$d', 'yeffoprint-core' ), $design['name'], (int) $pack['pack'] ),
				// (A label-matched line says "pack of 120" too: the count is the labels' count.)
			],
		];
		if ( $words ) {
			$rows[] = [ 'key' => __( 'Words', 'yeffoprint-core' ), 'value' => implode( ', ', $words ) ];
		}
		if ( ! empty( $pack['match'] ) ) {
			$rows[] = [ 'key' => __( 'Matches labels', 'yeffoprint-core' ), 'value' => (string) $pack['match'] ];
		}
		$labels = $design['labels'] ?? [];
		$text   = [
			'shop'      => __( 'Shop name', 'yeffoprint-core' ),
			'line'      => __( 'Sticker text', 'yeffoprint-core' ),
			'handle'    => __( 'Handle / website', 'yeffoprint-core' ),
			'details'   => __( 'Details', 'yeffoprint-core' ),
			'size_text' => __( 'Size / weight', 'yeffoprint-core' ),
		];
		foreach ( $text as $field => $label ) {
			if ( ! empty( $pack[ $field ] ) ) {
				$rows[] = [ 'key' => isset( $labels[ $field ] ) ? $labels[ $field ] : $label, 'value' => (string) $pack[ $field ] ];
			}
		}
		if ( ! empty( $pack['color'] ) ) {
			$rows[] = [ 'key' => __( 'Color', 'yeffoprint-core' ), 'value' => (string) $pack['color'] ];
		}
		if ( ! empty( $pack['short_code'] ) && class_exists( 'YeffoPrint_Short_Links' ) ) {
			$link   = YeffoPrint_Short_Links::find( (string) $pack['short_code'] );
			$target = $link && 'link' === get_post_meta( $link->ID, YeffoPrint_Short_Links::META_MODE, true ) ? (string) get_post_meta( $link->ID, YeffoPrint_Short_Links::META_TARGET, true ) : '';
			$rows[] = [
				'key'   => __( 'QR short link', 'yeffoprint-core' ),
				'value' => YeffoPrint_Short_Links::display_url( (string) $pack['short_code'] ) . ' → ' . ( '' !== $target ? $target : __( 'vial page', 'yeffoprint-core' ) ),
			];
		} elseif ( ! empty( $pack['qr_url'] ) ) {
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
					'adjust'    => (float) get_post_meta( $post->ID, YeffoPrint_Commerce_Record_Meta::PRICE_ADJUSTMENT, true ),
				];
			}
		}

		$designs = [];
		foreach ( self::DESIGNS as $key => $design ) {
			if ( ! empty( $design['hidden'] ) ) {
				continue;
			}
			$collection = self::collection_of( $key );
			$designs[]  = array_merge( [ 'key' => $key, 'personal' => ! empty( self::COLLECTIONS[ $collection ]['personal_only'] ) ], $design, [ 'collection' => $collection, 'formula' => self::is_formula( $collection ), 'min_area' => self::COLLECTIONS[ $collection ]['min_area'] ?? null ] );
		}

		// The custom sticker formula, so the page prices formula packs the same way the server does.
		$formula = null;
		if ( class_exists( 'YeffoPrint_Sticker_Pricing' ) ) {
			$formula = [
				'base'     => YeffoPrint_Sticker_Pricing::get_custom_base(),
				'rate'     => YeffoPrint_Sticker_Pricing::get_custom_rate_per_sq_in(),
				'min_area' => YeffoPrint_Sticker_Pricing::get_custom_min_area(),
				'tiers'    => YeffoPrint_Sticker_Pricing::get_tiers(),
				'type'     => (float) ( YeffoPrint_Sticker_Pricing::get_type_adjustments()['die_cut'] ?? 0 ),
				'shapes'   => YeffoPrint_Sticker_Pricing::get_shape_adjustments(),
				'min_qty'  => self::min_quantity(),
			];
		}

		$collections = [];
		foreach ( self::COLLECTIONS as $key => $collection ) {
			$collections[] = [
				'key'           => $key,
				'name'          => $collection['name'],
				'packs'         => $collection['packs'],
				'personal_only' => ! empty( $collection['personal_only'] ),
				'formula'       => self::is_formula( $key ),
				'premade_discount' => (float) ( $collection['premade_discount'] ?? 0 ),
				'prices'        => self::get_prices( $key ),
			];
		}

		$links = [];
		if ( is_user_logged_in() && class_exists( 'YeffoPrint_Short_Links' ) ) {
			foreach ( YeffoPrint_Short_Links::links_for_user( get_current_user_id() ) as $link ) {
				if ( ! $link['disabled'] ) {
					$links[] = array_intersect_key( $link, array_flip( [ 'code', 'label', 'display', 'qr_text', 'mode', 'target', 'vial' ] ) );
				}
			}
		}

		return rest_ensure_response( [
			'designs'     => $designs,
			'collections' => $collections,
			'colors'      => self::COLORS,
			'formula'     => $formula,
			'pantry'      => [ 'max_words' => self::MAX_WORDS, 'max_len' => self::MAX_WORD_LEN, 'copies' => self::COPIES ],
			'signed_in'   => is_user_logged_in(),
			'short_links' => $links,
			'short_sample' => class_exists( 'YeffoPrint_Short_Links' ) ? YeffoPrint_Short_Links::qr_url( 'SAMPLE' ) : '',
			'account_links_url' => function_exists( 'wc_get_account_endpoint_url' ) ? wc_get_account_endpoint_url( 'qr-links' ) : '',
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

		$collection = self::collection_of( $key );
		$pack       = absint( $request->get_param( 'pack' ) );
		$words      = [];
		$copies     = 0;
		if ( ! empty( $design['list'] ) ) {
			$words  = self::clean_words( $request->get_param( 'words' ) );
			$copies = absint( $request->get_param( 'copies' ) );
			if ( ! $words ) {
				return new \WP_Error( 'yeffoprint_pack_missing_words', __( 'Please add at least one word, one per line.', 'yeffoprint-core' ), [ 'status' => 400 ] );
			}
			if ( ! in_array( $copies, self::COPIES, true ) ) {
				return new \WP_Error( 'yeffoprint_pack_bad_copies', __( 'Please choose how many of each word.', 'yeffoprint-core' ), [ 'status' => 400 ] );
			}
			$pack = count( $words ) * $copies;
			if ( $pack < self::min_quantity() ) {
				/* translators: %d: minimum stickers */
				return new \WP_Error( 'yeffoprint_pack_too_few', sprintf( __( 'Sticker orders start at %d stickers. Add more words or pick more of each.', 'yeffoprint-core' ), self::min_quantity() ), [ 'status' => 400 ] );
			}
		}
		if ( ! self::valid_quantity( $key, $pack ) ) {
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
		$text   = static function ( string $field ) use ( $fields, $design, $request ): string {
			return isset( $fields[ $field ] ) ? mb_substr( sanitize_text_field( (string) $request->get_param( $field ) ), 0, self::max_len( $design, $field ) ) : '';
		};
		$line      = $text( 'line' );
		$handle    = $text( 'handle' );
		$shop      = $text( 'shop' );
		$details   = $text( 'details' );
		$size_text = $text( 'size_text' );
		$color     = '';
		if ( isset( $fields['color'] ) ) {
			$color = strtoupper( (string) $request->get_param( 'color' ) );
			$color = in_array( $color, self::COLORS, true ) ? $color : ( $design['default_color'] ?? self::COLORS[0] );
		}
		$short_qr = 'short' === ( $fields['qr'] ?? '' );
		$qr_url   = isset( $fields['qr'] ) && ! $short_qr ? self::clean_url( (string) $request->get_param( 'qr_url' ) ) : '';

		// Vial stickers: the QR is always one of our short links.
		$short_code = '';
		if ( $short_qr ) {
			$link = class_exists( 'YeffoPrint_Short_Links' ) ? YeffoPrint_Short_Links::find( (string) $request->get_param( 'short_code' ) ) : null;
			$ok   = $link && ( is_user_logged_in()
				? YeffoPrint_Short_Links::can_edit( $link, get_current_user_id() )
				: ( 0 === (int) $link->post_author && ! (int) get_post_meta( $link->ID, YeffoPrint_Short_Links::META_ORDER, true ) ) );
			if ( ! $ok ) {
				return new \WP_Error( 'yeffoprint_pack_bad_short_link', __( 'Please pick or make the QR link for these stickers.', 'yeffoprint-core' ), [ 'status' => 400 ] );
			}
			$short_code = (string) get_post_meta( $link->ID, YeffoPrint_Short_Links::META_CODE, true );
			$qr_url     = YeffoPrint_Short_Links::qr_url( $short_code );
		}
		$logo   = isset( $fields['logo'] ) ? absint( $request->get_param( 'logo_id' ) ) : 0;
		if ( $logo && 'attachment' !== get_post_type( $logo ) ) {
			$logo = 0;
		}

		$missing = [
			'line'   => [ $line, sprintf( /* translators: %s: field name */ __( 'Please add the %s.', 'yeffoprint-core' ), mb_strtolower( $design['labels']['line'] ?? __( 'text', 'yeffoprint-core' ) ) ) ],
			'handle' => [ $handle, __( 'Please add your @handle or website.', 'yeffoprint-core' ) ],
			'qr'     => [ $qr_url, __( 'Please add the link for your QR code (starting with https://).', 'yeffoprint-core' ) ],
		];
		foreach ( $missing as $field => [ $value, $message ] ) {
			if ( 'required' === ( $fields[ $field ] ?? '' ) && '' === $value ) {
				return new \WP_Error( 'yeffoprint_pack_missing_' . $field, $message, [ 'status' => 400 ] );
			}
		}
		if ( ! $short_qr && '' !== (string) $request->get_param( 'qr_url' ) && isset( $fields['qr'] ) && '' === $qr_url ) {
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

		$personal = ! empty( $design['personal'] ) || ! empty( self::COLLECTIONS[ $collection ]['personal_only'] )
			|| '' !== $line || '' !== $handle || '' !== $qr_url || $logo > 0 || '' !== $shop || '' !== $details || '' !== $size_text || $words;

		$pack_data = [
			'design'     => $key,
			'collection' => $collection,
			'pack'       => $pack,
			'personal'   => $personal,
			'shop'       => $shop,
			'line'       => $line,
			'handle'     => $handle,
			'details'    => $details,
			'size_text'  => $size_text,
			'color'      => $color,
			'qr_url'     => $qr_url,
			'short_code' => $short_code,
			'logo_id'    => $logo,
		];
		if ( $words ) {
			$pack_data['words']  = $words;
			$pack_data['copies'] = $copies;
		}

		$cart_item_key = self::add_line( $key, $pack, $material_id, $pack_data, $print_id, $preview_id );
		if ( is_wp_error( $cart_item_key ) ) {
			return $cart_item_key;
		}

		return rest_ensure_response( [
			'success'      => true,
			'checkout_url' => wc_get_checkout_url(),
			'cart_count'   => WC()->cart->get_cart_contents_count(),
			'drawer_html'  => class_exists( 'YeffoPrint_Cart_Controller' ) ? YeffoPrint_Cart_Controller::drawer_html() : '',
		] );
	}

	/**
	 * Adds one sticker pack line to the cart: its custom order record,
	 * the print file, the cart line. Shared by the page's Add to cart and
	 * the label → cap stickers cross-sell (class-cap-stickers.php), which
	 * validate their own input first. Returns the cart key.
	 *
	 * @return string|\WP_Error
	 */
	public static function add_line( string $key, int $pack, int $material_id, array $pack_data, int $print_id, int $preview_id ) {
		$design     = self::DESIGNS[ $key ];
		$collection = self::collection_of( $key );
		$logo       = (int) ( $pack_data['logo_id'] ?? 0 );

		$size_id = self::custom_size_id();
		if ( ! $size_id ) {
			return new \WP_Error( 'yeffoprint_no_sticker_size', __( 'Sticker packs are not available right now.', 'yeffoprint-core' ), [ 'status' => 503 ] );
		}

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
			'post_title'  => sprintf( /* translators: 1: collection, 2: design name, 3: date/time */ __( '%1$s Sticker Pack (%2$s) — %3$s', 'yeffoprint-core' ), self::COLLECTIONS[ $collection ]['name'], $design['name'], current_time( 'Y-m-d H:i' ) ),
		], true );
		if ( is_wp_error( $custom_order_id ) ) {
			return new \WP_Error( 'yeffoprint_custom_order_failed', __( "Couldn't add your stickers. Please try again.", 'yeffoprint-core' ), [ 'status' => 500 ] );
		}

		$sticker_design = [
			'border_in'      => 0,
			'corner_pct'     => 'circle' === $design['shape'] ? 0 : 12,
			'corner_in'      => 'circle' === $design['shape'] ? 0 : 0.14, // Cut-line PDF (class-cut-pdf.php); matches sticker-packs.js.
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

		return $cart_item_key;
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
