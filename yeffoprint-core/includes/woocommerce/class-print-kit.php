<?php
/**
 * Customizable 3D prints that are described by a list instead of having a class
 * each. First line: YeffoMarket, table displays for makers and vendors (Jeff,
 * 2026-12-29: "A collection for small business, farmers market, and craft
 * vendors", "All would need to be customizable on the site").
 *
 * A normal 3D Print (yp_print) with one extra setting, META, that says which
 * piece it is and what its options add to the price. KINDS says what customers
 * pick and type. The picks that change its shape travel through the cart and
 * the order as the size text ("Oval sign, 9 in wide"); the words, lettering and
 * picture are their own cart value, PRINT_KIT, frozen in the snapshot as `kit`.
 * The page (theme blocks/print-product/kit.php, assets/js/print-kit.js) draws
 * its form from KINDS too, and assets/vault/market-kit.js draws the piece for
 * the live preview and the order's Bambu Studio file.
 *
 * Adding a piece: an entry in KINDS, its drawing, then tools/print-kit-weights.mjs
 * for its grams (includes/data/print-kit-weights.php).
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Print_Kit {

	/** yp_print meta: [ 'kind' => a key of KINDS, 'adds' => [ 'option.choice' => dollars ] ]. Empty = not one of these. */
	public const META = '_yp_print_kit';

	/** Lettering for a name. Files: script_config()['fonts']. */
	public const FONTS = [ 'script' => 'Script', 'bold' => 'Bold', 'slab' => 'Slab', 'round' => 'Round' ];

	public const ICONS = [ 'sprig' => 'Leaves', 'heart' => 'Heart', 'star' => 'Star', 'flower' => 'Flower', 'sun' => 'Sun', 'paw' => 'Paw', '' => 'None' ];

	/**
	 * line     its model file, assets/vault/{line}-kit.js
	 * options  key => [ title, choices: [ value, name on the button, words in the size text, dollars it adds ], note ]
	 * words    key => [ label, starts as, longest, hint, example ]
	 * need     what to say when the first of them is empty, '' = that's fine; blank = there's a box to leave it off
	 * rows     one line of boxes per thing in a set: [ title, heading of one, [ key => [ label, longest, examples ] ], note ]
	 * font     the lettering it starts in, '' = no choice; icon the same, null = none
	 * parts    part key => [ name, hint, default filament ]
	 * clash    pairs that must not be the same color
	 */
	public const KINDS = [
		'sign'    => [
			'line'    => 'market',
			'options' => [
				'shape' => [ 'Shape', [ [ 'oval', 'Oval', 'Oval sign', 0 ], [ 'rect', 'Rectangle', 'Rectangle sign', 0 ], [ 'arch', 'Arch', 'Arch sign', 0 ] ], '' ],
				'width' => [ 'Size', [ [ '7', '7 in wide', '7 in wide', 0 ], [ '9', '9 in wide', '9 in wide', 10 ] ], 'About 4 to 6 inches tall, depending on the shape.' ],
			],
			'words'   => [
				'name' => [ 'Shop name', '', 30, '', 'e.g. Juniper & Fern' ],
				'line' => [ 'Line below', 'HANDMADE WITH LOVE', 36, 'Leave it empty for no line.', 'e.g. HANDMADE SOAP + CANDLES' ],
			],
			'need'    => 'Type the name for your sign.',
			'font'    => 'script',
			'icon'    => 'sprig',
			'parts'   => [ 'frame' => [ 'Frame and base', '', 'Green' ], 'front' => [ 'Sign face', '', 'White' ], 'ink' => [ 'Shop name', 'And the picture above it', 'Green' ], 'accent' => [ 'Line below', 'And the thin line around the edge', 'Orange' ] ],
			'clash'   => [ [ 'ink', 'front' ], [ 'accent', 'front' ] ],
		],
		'price'   => [
			'line'    => 'market',
			'options' => [
				'count' => [ 'How many', [ [ '3', 'Set of 3', 'Set of 3 price stands', 0 ], [ '5', 'Set of 5', 'Set of 5 price stands', 13 ], [ '10', 'Set of 10', 'Set of 10 price stands', 41 ] ], '' ],
			],
			'words'   => [],
			'rows'    => [ 'What are you selling?', 'Stand %d', [ 'name' => [ 'Product', 18, [ 'SOAP BARS', 'CANDLES', 'BUNDLES' ] ], 'price' => [ 'Starting price', 5, [ '8', '18', '25' ] ] ], 'Every stand comes with its own set of number tiles, 0 to 9 with a dollar sign and a dot, so you can change the price any time.' ],
			'need'    => '',
			'font'    => '',
			'icon'    => null,
			'parts'   => [ 'frame' => [ 'Base and name strip', '', 'Green' ], 'front' => [ 'Card, words and numbers', '', 'White' ], 'ink' => [ 'Number tiles', '', 'Black' ] ],
			'clash'   => [ [ 'front', 'frame' ], [ 'front', 'ink' ] ],
		],
		'card'    => [
			'line'    => 'market',
			'options' => [
				'way' => [ 'Your cards', [ [ 'wide', 'Lying wide', 'Holds cards lying wide', 0 ], [ 'tall', 'Standing tall', 'Holds cards standing tall', 0 ] ], 'For US business cards, 3.5 x 2 inches. Holds about 60.' ],
			],
			'words'   => [ 'name' => [ 'Name on the front', '', 26, '', 'e.g. Juniper & Fern' ] ],
			'need'    => 'Type your name, or tick “Leave the name off”.',
			'blank'   => true,
			'font'    => 'script',
			'icon'    => 'sprig',
			'parts'   => [ 'frame' => [ 'Holder', '', 'Green' ], 'front' => [ 'Name and badge', '', 'White' ] ],
			'clash'   => [ [ 'front', 'frame' ] ],
		],
		'riser'   => [
			'line'    => 'market',
			'options' => [
				'steps' => [ 'Steps', [ [ '2', '2 steps', '2 steps', 0 ], [ '3', '3 steps', '3 steps', 13 ], [ '4', '4 steps', '4 steps', 28 ] ], 'Each step is 1.5 inches higher than the one in front.' ],
				'width' => [ 'Width', [ [ '8', '8 in', '8 in wide', 0 ], [ '9.5', '9.5 in', '9.5 in wide', 5 ] ], '' ],
				'depth' => [ 'Depth of each step', [ [ '2.5', '2.5 in', '2.5 in deep each', 0 ], [ '3', '3 in', '3 in deep each', 4 ] ], '' ],
			],
			'words'   => [ 'name' => [ 'Name on the front', '', 30, '', 'e.g. Juniper & Fern' ] ],
			'need'    => 'Type your name, or tick “Leave the name off”.',
			'blank'   => true,
			'font'    => 'script',
			'icon'    => 'sprig',
			'parts'   => [ 'frame' => [ 'Steps', '', 'Black' ], 'front' => [ 'Name', '', 'White' ] ],
			'clash'   => [ [ 'front', 'frame' ] ],
		],
		'earring' => [
			'line'    => 'market',
			'options' => [
				'bars'   => [ 'Bars', [ [ '2', '2 bars', '2 bars', 0 ], [ '3', '3 bars', '3 bars', 0 ], [ '4', '4 bars', '4 bars', 0 ] ], 'Each bar holds 6 pairs. Fewer bars leave more room for long earrings.' ],
				'height' => [ 'Height', [ [ '8', '8 in', '8 in tall', 0 ], [ '9.5', '9.5 in', '9.5 in tall', 3 ] ], '' ],
			],
			'words'   => [ 'name' => [ 'Name on the base', '', 28, '', 'e.g. Juniper & Fern' ] ],
			'need'    => 'Type your name, or tick “Leave the name off”.',
			'blank'   => true,
			'font'    => 'script',
			'icon'    => 'sprig',
			'parts'   => [ 'frame' => [ 'Stand', '', 'Orange' ], 'front' => [ 'Name', '', 'White' ] ],
			'clash'   => [ [ 'front', 'frame' ] ],
		],
		'clip'    => [
			'line'    => 'market',
			'options' => [
				'count' => [ 'How many', [ [ '3', 'Set of 3', 'Set of 3 tags', 0 ], [ '6', 'Set of 6', 'Set of 6 tags', 13 ], [ '12', 'Set of 12', 'Set of 12 tags', 35 ] ], '' ],
				'crate' => [ 'How thick is the edge they hang on?', [ [ 'half', 'Up to 1/2 in', 'edges up to 1/2 in', 0 ], [ 'threequarter', 'Up to 3/4 in', 'edges up to 3/4 in', 0 ], [ 'inch', 'Up to 1 in', 'edges up to 1 in', 0 ] ], '' ],
			],
			'words'   => [],
			'rows'    => [ 'What goes on them?', 'Tag %d', [ 'name' => [ 'Item', 24, [ 'HEIRLOOM TOMATOES', 'SWEET CORN', 'FRESH EGGS' ] ], 'price' => [ 'Price', 12, [ '$4 / LB', '5 FOR $4', '$6 / DOZEN' ] ] ], 'Prices are printed in. Leave a price empty for a tag with only the item on it.' ],
			'need'    => '',
			'font'    => '',
			'icon'    => null,
			'parts'   => [ 'frame' => [ 'Border, item and hooks', '', 'Green' ], 'front' => [ 'Tag', '', 'White' ], 'ink' => [ 'Price', '', 'Black' ] ],
			'clash'   => [ [ 'frame', 'front' ], [ 'ink', 'front' ] ],
		],
	];

	/** kind => [ name in the shop, slug, price, first sentence (the card on the 3D Prints page), the rest, photo description ]. */
	public const ITEMS = [
		'sign'    => [ 'YeffoMarket Name Sign', 'market-sign', 28, 'A table sign with your shop’s name on it.', "Pick the shape, the lettering, a small picture and every color, and watch it change as you type. The words are printed flush into the face, so nothing peels or fades.\n\nThe sign slides into its base, so it packs flat between markets.\n\nSizes, about: 7 or 9 in wide, 4 to 6 in tall, 2.4 in deep.", 'An oval table sign with a shop name, leaves and a line of text' ],
		'price'   => [ 'YeffoMarket Price Stands', 'market-price-stands', 24, 'Little price stands with numbers you can change.', "Type what you’re selling on each one and pick your colors. The number tiles slide in from the side and stay put, so you can change a price any time.\n\nEvery stand comes with 14 tiles: 0 to 9, a second 0 and 5, a dollar sign and a dot.\n\nSize, about: 3.2 in wide x 2.8 in tall x 1.8 in deep.", 'Three price stands for soap, candles and bundles with number tiles' ],
		'card'    => [ 'YeffoMarket Card Holder', 'market-card-holder', 14, 'A business card holder with your name on the front.', "Pick the lettering, a small picture and your colors. It comes in two shapes, for cards lying wide or standing tall.\n\nSizes, about: 4.1 in wide x 2 in tall for wide cards, 2.6 x 3 in for tall ones. Both are 1.5 in deep. Cards aren’t included.", 'A business card holder with a name and a leaf badge' ],
		'riser'   => [ 'YeffoMarket Step Riser', 'market-step-riser', 32, 'Display steps that lift the back rows so people see everything.', "Pick how many steps, how wide and how deep, and put your name across the front. Each step stands on its own and clips to the next, so it comes apart for the drive home.\n\nEach step is 1.5 in higher than the one in front. What you see on it isn’t included.", 'A three step table riser with a shop name on the front' ],
		'earring' => [ 'YeffoMarket Earring Stand', 'market-earring-stand', 28, 'An earring stand for hooks, hoops and studs, with your name on the base.', "Every bar has notches that keep hooks and hoops in place, and small holes for studs. Pick 2, 3 or 4 bars, the height and your colors.\n\nThe rack slides out of its base for packing.\n\nSize, about: 7.6 in wide x 3 in deep, 8 or 9.5 in tall. Earrings aren’t included.", 'An arched earring stand with three bars and a name on the base' ],
		'clip'    => [ 'YeffoMarket Crate Tags', 'market-crate-tags', 15, 'Price tags that hang on the edge of a crate or basket.', "Type the item and the price for each one and pick your colors. Two hooks on the back go over the edge, so there are no pins or string.\n\nMeasure the edge they’ll hang on and pick the size that fits it.\n\nSize, about: 4.7 in wide x 2.4 in tall. The crate isn’t included.", 'A price tag for tomatoes hanging on a wooden crate' ],
	];

	private const GROUP = 'For your business';

	public function __construct() {
		add_action( 'init', [ $this, 'register_meta' ] );
		add_action( 'init', [ $this, 'maybe_setup' ], 43 );
	}

	public function register_meta(): void {
		register_post_meta( 'yp_print', self::META, [
			'type'              => 'object',
			'single'            => true,
			'default'           => [],
			'sanitize_callback' => [ __CLASS__, 'sanitize' ],
			'auth_callback'     => static function (): bool {
				return current_user_can( 'edit_posts' );
			},
			'show_in_rest'      => [
				'schema' => [
					'type'                 => 'object',
					'additionalProperties' => false,
					'properties'           => [ 'kind' => [ 'type' => 'string' ], 'adds' => [ 'type' => 'object', 'additionalProperties' => [ 'type' => 'number' ] ] ],
				],
			],
		] );
	}

	/** Every choice's price, saved or from KINDS. */
	public static function sanitize( $value ): array {
		$kind = is_array( $value ) ? (string) ( $value['kind'] ?? '' ) : '';
		if ( ! isset( self::KINDS[ $kind ] ) ) {
			return [];
		}
		$saved = is_array( $value['adds'] ?? null ) ? $value['adds'] : [];
		$adds  = [];
		foreach ( self::KINDS[ $kind ]['options'] as $key => [ , $choices ] ) {
			foreach ( $choices as [ $pick, , , $add ] ) {
				$adds[ $key . '.' . $pick ] = max( 0.0, round( (float) ( $saved[ $key . '.' . $pick ] ?? $add ), 2 ) );
			}
		}
		return [ 'kind' => $kind, 'adds' => $adds ];
	}

	/** Which piece this item is and its prices, or null for any other 3D print. */
	public static function settings( int $print_id ): ?array {
		$value = self::sanitize( get_post_meta( $print_id, self::META, true ) );
		return $value ? $value : null;
	}

	/* ---------- The picks that make its shape ---------- */

	/** "Oval sign, 9 in wide". $made = option => value. */
	public static function size_text( string $kind, array $made ): string {
		$words = [];
		foreach ( self::KINDS[ $kind ]['options'] as $key => [ , $choices ] ) {
			foreach ( $choices as [ $pick, , $text ] ) {
				if ( $pick === ( $made[ $key ] ?? '' ) ) {
					$words[] = $text;
				}
			}
		}
		return implode( ', ', $words );
	}

	/** What a size text says, option => value, or null when this piece doesn't come that way. */
	public static function parse( string $kind, string $size ): ?array {
		if ( ! isset( self::KINDS[ $kind ] ) ) {
			return null;
		}
		$words   = explode( ', ', $size );
		$options = self::KINDS[ $kind ]['options'];
		$made    = [];
		if ( count( $words ) !== count( $options ) ) {
			return null;
		}
		foreach ( $options as $key => [ , $choices ] ) {
			$at = array_search( array_shift( $words ), array_column( $choices, 2 ), true );
			if ( false === $at ) {
				return null;
			}
			$made[ $key ] = $choices[ $at ][0];
		}
		return $made;
	}

	/** @return string|\WP_Error */
	public static function resolve_size( int $print_id, $size ) {
		$size = is_scalar( $size ) ? sanitize_text_field( (string) $size ) : '';
		if ( ! self::parse( self::settings( $print_id )['kind'] ?? '', $size ) ) {
			return new \WP_Error( 'yeffoprint_print_size_missing', __( 'Pick your size first.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}
		return $size;
	}

	/* ---------- What the customer typed ---------- */

	/**
	 * Their words, lettering and picture, checked: { words, rows, font, icon }.
	 *
	 * @return array|\WP_Error
	 */
	public static function clean( string $kind, string $size, $raw ) {
		$raw  = is_array( $raw ) ? $raw : [];
		$made = self::parse( $kind, $size );
		if ( ! $made ) {
			return new \WP_Error( 'yeffoprint_print_kit', __( 'Pick your size first.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}
		$piece = self::KINDS[ $kind ];
		$text  = static fn( $value, int $most ): string => mb_substr( trim( sanitize_text_field( is_scalar( $value ) ? (string) $value : '' ) ), 0, $most );
		$out   = [ 'words' => [], 'rows' => [], 'font' => '', 'icon' => '' ];
		foreach ( $piece['words'] as $key => [ , , $most ] ) {
			$out['words'][ $key ] = $text( $raw['words'][ $key ] ?? '', $most );
		}
		if ( ! empty( $piece['blank'] ) && ! empty( $raw['blank'] ) ) {
			$out['words']['name'] = '';
		} elseif ( '' !== $piece['need'] && '' === reset( $out['words'] ) ) {
			return new \WP_Error( 'yeffoprint_print_kit', $piece['need'], [ 'status' => 400 ] );
		}
		if ( isset( $piece['rows'] ) ) {
			$typed = array_values( (array) ( $raw['rows'] ?? [] ) );
			for ( $i = 0; $i < (int) $made['count']; $i++ ) {
				$row = [];
				foreach ( $piece['rows'][2] as $key => [ , $most ] ) {
					$value       = is_array( $typed[ $i ] ?? null ) ? ( $typed[ $i ][ $key ] ?? '' ) : '';
					$row[ $key ] = $text( 'price' === $kind && 'price' === $key && is_scalar( $value ) ? str_replace( [ '$', ' ' ], '', (string) $value ) : $value, $most );
				}
				if ( 'price' === $kind ) {
					if ( ! preg_match( '/^[0-9.]*$/', $row['price'] ) ) {
						/* translators: %d: which price stand in the set */
						return new \WP_Error( 'yeffoprint_print_kit', sprintf( __( 'The price on stand %d can only be numbers and a dot, like 18 or 4.50.', 'yeffoprint-core' ), $i + 1 ), [ 'status' => 400 ] );
					}
				}
				$out['rows'][] = $row;
			}
			if ( ! array_filter( array_merge( ...array_map( 'array_values', $out['rows'] ) ), 'strlen' ) ) {
				return new \WP_Error( 'yeffoprint_print_kit', __( 'Type what goes on at least one of them.', 'yeffoprint-core' ), [ 'status' => 400 ] );
			}
		}
		if ( '' !== $piece['font'] ) {
			$out['font'] = isset( self::FONTS[ (string) ( $raw['font'] ?? '' ) ] ) ? (string) $raw['font'] : $piece['font'];
		}
		if ( null !== $piece['icon'] ) {
			$out['icon'] = isset( self::ICONS[ (string) ( $raw['icon'] ?? '' ) ] ) ? (string) ( $raw['icon'] ?? '' ) : '';
		}
		return $out;
	}

	/** Null when every word shows, else what to change. $picks = resolve_picks() result. */
	public static function colors_error( int $print_id, array $picks ): ?\WP_Error {
		$ids   = array_column( $picks, 'filament_id', 'part' );
		$piece = self::KINDS[ self::settings( $print_id )['kind'] ?? '' ] ?? null;
		foreach ( $piece['clash'] ?? [] as [ $words, $on ] ) {
			if ( isset( $ids[ $words ], $ids[ $on ] ) && (int) $ids[ $words ] === (int) $ids[ $on ] ) {
				/* translators: 1: a color choice, e.g. "Name", 2: the one it sits on */
				return new \WP_Error( 'yeffoprint_print_kit', sprintf( __( '“%1$s” and “%2$s” are the same color, so your words wouldn’t show. Pick another color for one of them.', 'yeffoprint-core' ), $piece['parts'][ $words ][0], $piece['parts'][ $on ][0] ), [ 'status' => 400 ] );
			}
		}
		return null;
	}

	/* ---------- Weight, size and price ---------- */

	/** This size's line in the data file: [ part => grams ], [ w, d, h packed in mm ]. */
	private static function weights( string $kind, string $size ): ?array {
		static $all = null;
		$all = $all ?? require YEFFOPRINT_CORE_PATH . 'includes/data/print-kit-weights.php';
		return $all[ $kind ][ $size ] ?? null;
	}

	/** Part key => grams, for the filament tracker (class-filament-orders.php). */
	public static function part_grams( int $print_id, string $size ): array {
		$row = self::weights( self::settings( $print_id )['kind'] ?? '', $size );
		return $row ? array_map( 'floatval', $row[0] ) : [];
	}

	/** What it weighs and measures packed, for shipping (class-print-parcel.php). @return array{grams:float,w:float,d:float,h:float}|null millimeters */
	public static function measure( int $print_id, string $size ): ?array {
		$row = self::weights( self::settings( $print_id )['kind'] ?? '', $size );
		return $row ? [ 'grams' => (float) array_sum( $row[0] ), 'w' => (float) $row[1][0], 'd' => (float) $row[1][1], 'h' => (float) $row[1][2] ] : null;
	}

	/** What this one sells at, before filament charges. 0 for one that can't be ordered. */
	public static function price( int $print_id, string $size ): float {
		$settings = self::settings( $print_id );
		$made     = $settings ? self::parse( $settings['kind'], $size ) : null;
		if ( ! $made ) {
			return 0.0;
		}
		$sum = (float) get_post_meta( $print_id, YeffoPrint_Print_Meta::PRICE, true );
		foreach ( $made as $key => $pick ) {
			$sum += $settings['adds'][ $key . '.' . $pick ];
		}
		return (float) ceil( $sum - 0.001 );
	}

	/** The cheapest way to buy it. */
	public static function from_price( int $print_id ): float {
		$settings = self::settings( $print_id );
		$sum      = (float) get_post_meta( $print_id, YeffoPrint_Print_Meta::PRICE, true );
		foreach ( $settings ? self::KINDS[ $settings['kind'] ]['options'] : [] as $key => [ , $choices ] ) {
			$sum += min( array_map( static fn( array $choice ): float => $settings['adds'][ $key . '.' . $choice[0] ], $choices ) );
		}
		return (float) ceil( $sum - 0.001 );
	}

	/* ---------- The product page ---------- */

	/** Everything the page needs (theme blocks/print-product/kit.php and assets/js/print-kit.js). */
	public static function page_payload( int $print_id, array $settings ): array {
		$piece = self::KINDS[ $settings['kind'] ];
		return [
			'kind'    => $settings['kind'],
			'line'    => $piece['line'],
			'base'    => (float) get_post_meta( $print_id, YeffoPrint_Print_Meta::PRICE, true ),
			'adds'    => $settings['adds'],
			'options' => $piece['options'],
			'words'   => $piece['words'],
			'rows'    => $piece['rows'] ?? null,
			'need'    => $piece['need'],
			'blank'   => ! empty( $piece['blank'] ),
			'font'    => $piece['font'],
			'fonts'   => '' === $piece['font'] ? [] : self::FONTS,
			'icon'    => $piece['icon'],
			'icons'   => null === $piece['icon'] ? [] : self::ICONS,
			'clash'   => $piece['clash'],
		];
	}

	/** What staff can price: [ [ key, label, dollars ] ] (assets/admin-app/views/prints.js). */
	public static function price_rows( string $kind ): array {
		$rows = [];
		foreach ( self::KINDS[ $kind ]['options'] ?? [] as $key => [ $title, $choices ] ) {
			foreach ( $choices as [ $pick, $name, , $add ] ) {
				$rows[] = [ $key . '.' . $pick, $title . ': ' . $name, $add ];
			}
		}
		return $rows;
	}

	/* ---------- Cart and order ---------- */

	/** The cart, checkout and order rows for clean()'s answer plus its kind. */
	public static function rows( array $kit ): array {
		$rows  = [];
		$piece = self::KINDS[ $kit['kind'] ?? '' ] ?? null;
		if ( ! $piece ) {
			return $rows;
		}
		$add = static function ( string $label, string $value ) use ( &$rows ): void {
			if ( '' !== $value ) {
				$rows[] = [ 'label' => $label, 'value' => $value, 'url' => '' ];
			}
		};
		foreach ( $piece['words'] as $key => [ $label ] ) {
			$add( $label, $kit['words'][ $key ] ?? '' );
		}
		foreach ( $kit['rows'] as $i => $row ) {
			if ( 'price' === $kit['kind'] && '' !== $row['price'] ) {
				$row['price'] = '$' . $row['price'];
			}
			$add( sprintf( $piece['rows'][1], $i + 1 ), implode( ', ', array_filter( $row, 'strlen' ) ) );
		}
		if ( '' !== $kit['font'] && '' !== ( $kit['words']['name'] ?? '' ) ) {
			$add( __( 'Lettering', 'yeffoprint-core' ), self::FONTS[ $kit['font'] ] ?? '' );
		}
		if ( null !== $piece['icon'] ) {
			$add( __( 'Picture', 'yeffoprint-core' ), self::ICONS[ $kit['icon'] ] ?? '' );
		}
		return $rows;
	}

	/** What the dashboard needs to build this line's Bambu Studio file (next/vault.js), or null for any other line. */
	public static function order_payload( \WC_Order_Item_Product $item ): ?array {
		$snapshot = json_decode( (string) $item->get_meta( '_yp_print_snapshot', true ), true );
		$kit      = is_array( $snapshot ) ? ( $snapshot['kit'] ?? null ) : null;
		$kind     = is_array( $kit ) ? (string) ( $kit['kind'] ?? '' ) : '';
		$made     = self::parse( $kind, (string) ( $snapshot['size'] ?? '' ) );
		if ( ! $made ) {
			return null;
		}
		$colors = [];
		foreach ( (array) ( $snapshot['colors'] ?? [] ) as $pick ) {
			if ( ! empty( $pick['part'] ) && ! empty( $pick['filament_id'] ) ) {
				$colors[ (string) $pick['part'] ] = [
					'id'       => (int) $pick['filament_id'],
					'name'     => (string) ( $pick['name'] ?? '' ),
					'hex'      => YeffoPrint_Print_Meta::sanitize_hex( $pick['hex'] ?? '' ),
					'material' => (string) ( $pick['material'] ?? 'PLA' ),
				];
			}
		}
		return [
			'size'   => (string) $snapshot['size'],
			'line'   => self::KINDS[ $kind ]['line'],
			'slug'   => self::ITEMS[ $kind ][1],
			'kit'    => [ 'kind' => $kind, 'made' => $made, 'words' => $kit['words'], 'rows' => $kit['rows'], 'font' => $kit['font'], 'icon' => $kit['icon'] ],
			'titles' => array_map( static fn( array $part ): string => $part[0], self::KINDS[ $kind ]['parts'] ),
			'colors' => $colors,
		];
	}

	/* ---------- One-time setup ---------- */

	/** Every piece, made once as a draft: Jeff sets the prices and puts them on sale in Catalog > 3D Prints. */
	public function maybe_setup(): void {
		foreach ( self::ITEMS as $kind => [ $title, $slug, $price, $first, $more, $alt ] ) {
			YeffoPrint_Print_Vault::create_once( 'yeffoprint_kit_' . $kind . '_setup_done', [
				'title'       => $title,
				'slug'        => $slug,
				'status'      => 'draft',
				'price'       => $price,
				'meta'        => [ self::META => self::sanitize( [ 'kind' => $kind ] ), YeffoPrint_Print_Meta::GROUP => self::GROUP ],
				'addons'      => false,
				'parts'       => self::KINDS[ $kind ]['parts'],
				'photo_alt'   => $alt,
				'description' => $first . "\n\n" . $more,
			] );
		}
	}
}
