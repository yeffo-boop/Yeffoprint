<?php
/**
 * YeffoVault: a 3D printed vial case with exactly the slots a customer
 * picks (Jeff, 2026-12-27: "Can you use the final version of the field
 * model to make it to live on the site for sale today!", "As customizable
 * as we can do would be great").
 *
 * It is a normal 3D Print (yp_print) with one extra setting, META: instead
 * of a size list, the customer types how many 3 mL and 10 mL slots they
 * want, and the price is the item's base price plus so much per slot. The
 * pick travels through the cart and the order as the size text ("8 x 3 mL +
 * 4 x 10 mL"), so everything that already shows a print's size shows it.
 *
 * Each color choice of the item names the part it colors (`part` on the
 * slot). assets/vault/yeffovault-model.js builds the case from the counts
 * and colors, for the page's live preview and for the Bambu Studio file
 * staff download on the order, so both are the same shape. fits() is a copy
 * of that file's layout() limits; tools/yeffovault-test.php keeps them equal.
 *
 * The pen case (Jeff, 2026-12-27: "holds an injection pen (or multiple if they
 * customize it) along with pen needles and alcohol pads") is the same thing
 * with `holds` set to 'pens': customers pick pens, needle holes and alcohol
 * pad pockets, only the pens change the price, and the size text reads
 * "2 pens + 18 needles + 1 alcohol pad pocket".
 *
 * YeffoVault Loadout, the storage box (Jeff, 2026-12-28: "just storage boxes
 * (non peptide)", "set inserts for things they could choose from or no insert
 * just for the box"), has `holds` set to 'gear': customers pick one of three
 * sizes and an insert or none, and the size text reads "Medium box with
 * compartments". Each insert can be taken off sale on its own.
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Print_Vault {

	/**
	 * yp_print meta: [ 'style' => 'field', 'per_3ml' => price, 'per_10ml' =>
	 * price, 'max_colors' => how many filaments the printer loads at once ],
	 * plus 'holds' => 'pens' and 'per_pen' => price of each pen on the pen case,
	 * or 'holds' => 'gear' on the storage box, with 'boxes' => prices of the empty
	 * medium and large (small is the item's base price) and 'inserts' => [ key =>
	 * [ 'on' => can be ordered, 's' | 'm' | 'l' => what it adds ] ].
	 * Empty = not a YeffoVault.
	 */
	public const META = '_yp_print_vault';

	private const SETUP_OPTION = 'yeffoprint_vault_setup_done';
	private const PENS_SETUP_OPTION = 'yeffoprint_vault_pens_setup_done';
	private const GEAR_SETUP_OPTION = 'yeffoprint_vault_gear_setup_done';
	private const UPDATE_OPTION = 'yeffoprint_vault_update_098';
	public const FRONT_MAX = 18;

	public const STYLES = [ 'field' ];

	/** The biggest counts tried in the model. */
	public const MAX_3ML  = 100;
	public const MAX_10ML = 40;

	/** The most the pen insert is drawn for. */
	public const MAX_PENS    = 6;
	public const MAX_PADS    = 2;

	/** The storage box's sizes: key => [ name, room inside ]. BOX in yeffovault-model.js. */
	public const BOXES = [
		's' => [ 'Small', 'Inside 4.3 x 2.8 x 2.1"' ],
		'm' => [ 'Medium', 'Inside 6.1 x 4.3 x 2.1"' ],
		'l' => [ 'Large', 'Inside 8.5 x 6.1 x 2.1"' ],
	];

	/**
	 * Its inserts: key => [ name, how the size text ends, what fits in each size ].
	 * '' is the empty box. tools/yeffovault-test.php checks the counts against the model.
	 */
	public const INSERTS = [
		''          => [ 'No insert', ', empty', [ 's' => 'One open space', 'm' => 'One open space', 'l' => 'One open space' ] ],
		'bins'      => [ 'Compartments', ' with compartments', [ 's' => '3 sections', 'm' => '6 sections', 'l' => '9 sections' ] ],
		'batteries' => [ 'Batteries', ' with battery insert', [ 's' => '9 AA + 12 AAA', 'm' => '25 AA + 28 AAA', 'l' => '56 AA + 60 AAA' ] ],
		'cards'     => [ 'Memory cards', ' with memory card insert', [ 's' => '7 SD + 16 microSD + USB pocket', 'm' => '24 SD + 42 microSD + USB pocket', 'l' => '51 SD + 80 microSD + USB pocket' ] ],
	];

	/** The build plate (mm), less a small edge. Same as C.bed in yeffovault-model.js. */
	public const BED = 250.0;

	/** How many filament colors one printed piece can use until the item says otherwise: Jeff's P1S has three working slots. */
	private const DEFAULT_MAX_COLORS = 3;

	/** Part key => [ name, hint, default filament ] in the order customers pick them. */
	public const PARTS = [
		'lid'       => [ 'Lid', '', 'Black' ],
		'lettering' => [ 'Lid lines', 'The outline and lines set into the lid', 'Cyan' ],
		'base'      => [ 'Base', '', 'Black' ],
		'name'      => [ 'Front text color', '', 'Cyan' ],
		'insert'    => [ 'Vial insert', 'The tray that holds your vials. It lifts out', 'Cyan' ],
		'ring3'     => [ '3 mL slot rings', 'The ring around each 3 mL slot', 'Black' ],
		'ring10'    => [ '10 mL slot rings', 'The ring around each 10 mL slot', 'Black' ],
		'latch'     => [ 'Latches', '', 'Cyan' ],
	];

	/**
	 * Part => the printed piece it's part of. Colors of one piece print into
	 * each other, so they have to be one material (YeffoPrint_Print_Meta::
	 * material_error()). 'name' is set into the small front plate, which
	 * prints in the base's color. A design's 'rim' and 'inside' are PLA only.
	 */
	public const PIECES = [
		'lid'       => 'lid',
		'lettering' => 'lid',
		'base'      => 'base',
		'name'      => 'base',
		'insert'    => 'insert',
		'ring3'     => 'insert',
		'ring10'    => 'insert',
		'latch'     => 'latch',
	];

	/** What the pen case calls its tray's parts, where that differs from PARTS. It has no second kind of ring. */
	private const PEN_PARTS = [
		'insert' => [ 'Pen insert', 'The tray that holds your pens. It lifts out', 'Cyan' ],
		'ring3'  => [ 'Slot outlines', 'The line around each slot', 'Black' ],
	];

	/** The same for the storage box. */
	private const GEAR_PARTS = [
		'insert' => [ 'Insert', 'The tray inside. It lifts out', 'Cyan' ],
		'ring3'  => [ 'Slot outlines', 'The line around each slot', 'Black' ],
	];

	public function __construct() {
		add_action( 'init', [ $this, 'register_meta' ] );
		add_action( 'init', [ $this, 'maybe_setup' ], 40 );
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
					'properties'           => [
						'style'    => [ 'type' => 'string' ],
						'per_3ml'  => [ 'type' => 'number' ],
						'per_10ml' => [ 'type' => 'number' ],
						'holds'    => [ 'type' => 'string' ],
						'per_pen'  => [ 'type' => 'number' ],
						'front_price' => [ 'type' => 'number' ],
						'max_colors' => [ 'type' => 'integer' ],
						'boxes'      => [ 'type' => 'object', 'additionalProperties' => [ 'type' => 'number' ] ],
						'inserts'    => [
							'type'                 => 'object',
							'additionalProperties' => [
								'type'                 => 'object',
								'additionalProperties' => false,
								'properties'           => [
									'on' => [ 'type' => 'boolean' ],
									's'  => [ 'type' => 'number' ],
									'm'  => [ 'type' => 'number' ],
									'l'  => [ 'type' => 'number' ],
								],
							],
						],
					],
				],
			],
		] );
	}

	public static function sanitize( $value ): array {
		$value = is_array( $value ) ? $value : [];
		if ( ! in_array( $value['style'] ?? '', self::STYLES, true ) ) {
			return [];
		}
		$price = static fn( $amount ): float => max( 0.0, round( (float) $amount, 2 ) );
		$holds = in_array( $value['holds'] ?? '', [ 'pens', 'gear' ], true ) ? $value['holds'] : 'vials';
		$gear  = [];
		if ( 'gear' === $holds ) {
			$gear = [ 'boxes' => [ 'm' => $price( $value['boxes']['m'] ?? 0 ), 'l' => $price( $value['boxes']['l'] ?? 0 ) ], 'inserts' => [] ];
			foreach ( array_filter( array_keys( self::INSERTS ) ) as $key ) {
				$insert                  = (array) ( $value['inserts'][ $key ] ?? [] );
				$gear['inserts'][ $key ] = [ 'on' => ! empty( $insert['on'] ), 's' => $price( $insert['s'] ?? 0 ), 'm' => $price( $insert['m'] ?? 0 ), 'l' => $price( $insert['l'] ?? 0 ) ];
			}
		}
		return array_merge( [
			'style'    => (string) $value['style'],
			'per_3ml'  => max( 0.0, round( (float) ( $value['per_3ml'] ?? 0 ), 2 ) ),
			'per_10ml' => max( 0.0, round( (float) ( $value['per_10ml'] ?? 0 ), 2 ) ),
			'holds'    => $holds,
			'per_pen'  => max( 0.0, round( (float) ( $value['per_pen'] ?? 0 ), 2 ) ),
			'front_price' => max( 0.0, round( (float) ( $value['front_price'] ?? 3 ), 2 ) ),
			'max_colors' => max( 1, min( 16, (int) ( $value['max_colors'] ?? self::DEFAULT_MAX_COLORS ) ) ),
		], $gear );
	}

	/** This item's YeffoVault settings, or null for any other 3D print. */
	public static function settings( int $print_id ): ?array {
		$value = self::sanitize( get_post_meta( $print_id, self::META, true ) );
		return $value ? $value : null;
	}

	/* ---------- Slot counts ---------- */

	/** "8 x 3 mL + 4 x 10 mL" ('' for no slots at all). */
	public static function size_text( int $n3, int $n10 ): string {
		return implode( ' + ', array_filter( [ $n3 ? $n3 . ' x 3 mL' : '', $n10 ? $n10 . ' x 10 mL' : '' ] ) );
	}

	/** The counts in a size text: [ 3 mL, 10 mL ], or null when it isn't one. */
	public static function parse_size( string $size ): ?array {
		if ( ! preg_match( '/^(?:(\d{1,3}) x 3 mL)?(?: \+ )?(?:(\d{1,3}) x 10 mL)?$/', $size, $m ) ) {
			return null;
		}
		$counts = [ (int) ( $m[1] ?? 0 ), (int) ( $m[2] ?? 0 ) ];
		return self::size_text( ...$counts ) === $size && array_sum( $counts ) ? $counts : null;
	}

	/** Whether a case with these slots prints in one piece per part. Mirrors layout() in yeffovault-model.js. */
	public static function fits( int $n3, int $n10 ): bool {
		if ( $n3 < 0 || $n10 < 0 || $n3 + $n10 < 1 || $n3 > self::MAX_3ML || $n10 > self::MAX_10ML ) {
			return false;
		}
		$max_w = self::BED - 5.2 - 5 - 1 - 10.8;
		$max_d = self::BED - 5.2 - 5 - 1 - 28.8;
		for ( $a = $n3 ? 1 : 0; $a <= min( $n3, 11 ); $a++ ) {
			for ( $b = $n10 ? 1 : 0; $b <= min( $n10, 8 ); $b++ ) {
				$w = max( 104, $a * 20 + $b * 26.5 + ( $a && $b ? 2 : 0 ) );
				$d = max( 50, $a ? ceil( $n3 / $a ) * 20 : 0, $b ? ceil( $n10 / $b ) * 26.5 : 0 );
				// The last rule keeps big cases off the printer's front left corner.
				if ( $w <= $max_w && $d <= $max_d && ( $w <= 213.5 || $d <= 185.5 ) ) {
					return true;
				}
			}
		}
		return false;
	}

	/** Index = 3 mL slots, value = the most 10 mL slots that still fit (-1 = none, not even zero). For the page. */
	public static function limits(): array {
		static $limits = null;
		if ( null === $limits ) {
			$limits = [];
			for ( $n3 = 0; $n3 <= self::MAX_3ML; $n3++ ) {
				$n10 = self::MAX_10ML;
				while ( $n10 > 0 && ! self::fits( $n3, $n10 ) ) {
					$n10--;
				}
				$limits[] = $n10 || $n3 ? $n10 : -1;
			}
		}
		return $limits;
	}

	/* ---------- The pen case's counts ---------- */

	/** "2 pens + 18 needles + 1 alcohol pad pocket". */
	public static function pens_text( int $pens, int $needles, int $pads ): string {
		return implode( ' + ', array_filter( [
			$pens ? $pens . ( 1 === $pens ? ' pen' : ' pens' ) : '',
			$needles ? $needles . ( 1 === $needles ? ' needle' : ' needles' ) : '',
			$pads ? $pads . ' alcohol pad ' . ( 1 === $pads ? 'pocket' : 'pockets' ) : '',
		] ) );
	}

	/** The counts in a pen case's size text: [ pens, needles, pad pockets ], or null when it isn't one. */
	public static function parse_pens( string $size ): ?array {
		if ( ! preg_match( '/^(\d) pens?(?: \+ (\d{1,2}) needles?)?(?: \+ (\d) alcohol pad pockets?)?$/', $size, $m ) ) {
			return null;
		}
		$counts = [ (int) $m[1], (int) ( $m[2] ?? 0 ), (int) ( $m[3] ?? 0 ) ];
		return $counts[0] && self::pens_text( ...$counts ) === $size ? $counts : null;
	}

	/** Whether the pen case prints with these counts. Mirrors penLayout() in yeffovault-model.js. */
	public static function pens_fit( int $pens, int $needles, int $pads ): bool {
		if ( $pens < 1 || $pens > self::MAX_PENS || $pads < 0 || $pads > self::MAX_PADS || $needles < 0 ) {
			return false;
		}
		$rows  = (int) ceil( $needles / floor( ( 178 - $pads * 56 - ( $pads ? 4 : 0 ) ) / 19 ) );
		$strip = $pads ? 57 : $rows * 19;
		return $rows <= 3 && $pens * 24 + ( $strip ? 9 + $strip : 0 ) + 6 <= self::BED - 5.2 - 5 - 1 - 28.8;
	}

	/** [ pens - 1 ][ pad pockets ] => the most needles that fit beside them (-1 = that many pockets don't fit). For the page. */
	public static function pen_limits(): array {
		$limits = [];
		for ( $pens = 1; $pens <= self::MAX_PENS; $pens++ ) {
			for ( $pads = 0; $pads <= self::MAX_PADS; $pads++ ) {
				$most = -1;
				while ( self::pens_fit( $pens, $most + 1, $pads ) ) {
					$most++;
				}
				$limits[ $pens - 1 ][ $pads ] = $most;
			}
		}
		return $limits;
	}

	/* ---------- The storage box's size and insert ---------- */

	/** "Medium box with compartments". */
	public static function box_text( string $box, string $insert ): string {
		return self::BOXES[ $box ][0] . ' box' . self::INSERTS[ $insert ][1];
	}

	/** What a storage box's size text says: [ size key, insert key ], or null when it isn't one. */
	public static function parse_box( string $size ): ?array {
		foreach ( array_keys( self::BOXES ) as $box ) {
			foreach ( array_keys( self::INSERTS ) as $insert ) {
				if ( self::box_text( $box, $insert ) === $size ) {
					return [ $box, $insert ];
				}
			}
		}
		return null;
	}

	/** For the page: the sizes with their empty price, and the inserts on sale. */
	private static function box_options( int $print_id, array $settings ): array {
		$boxes = [];
		foreach ( self::BOXES as $key => [ $name, $room ] ) {
			$boxes[ $key ] = [ 'name' => $name, 'room' => $room, 'price' => self::price( $print_id, self::box_text( $key, '' ) ) ];
		}
		$inserts = [];
		foreach ( self::INSERTS as $key => [ $name, $text, $fits ] ) {
			$price = $settings['inserts'][ $key ] ?? [ 'on' => true, 's' => 0.0, 'm' => 0.0, 'l' => 0.0 ];
			if ( $price['on'] ) {
				unset( $price['on'] );
				$inserts[ $key ] = [ 'name' => $name, 'text' => $text, 'fits' => $fits, 'prices' => $price ];
			}
		}
		return [ 'boxes' => $boxes, 'inserts' => $inserts ];
	}

	/* ---------- Weight and size, for shipping ---------- */

	/** What each storage box weighs in grams, in the order of INSERTS. */
	private const BOX_GRAMS = [ 's' => [ 161, 205, 233, 236 ], 'm' => [ 275, 367, 439, 450 ], 'l' => [ 453, 611, 782, 784 ] ];

	/** The insert's room in the storage box: BOX in yeffovault-model.js. */
	private const BOX_ROOM = [ 's' => [ 104, 64 ], 'm' => [ 150, 104 ], 'l' => [ 210, 150 ] ];

	/**
	 * The slot block's width and depth (mm) and whether it has 10 mL slots,
	 * as layout(), penLayout() and boxLayout() in yeffovault-model.js place
	 * them. Null when the size text isn't a case that can be made.
	 */
	public static function room( string $size ): ?array {
		$box = self::parse_box( $size );
		if ( $box ) {
			return self::BOX_ROOM[ $box[0] ];
		}
		$pens = self::parse_pens( $size );
		if ( $pens ) {
			[ $count, $needles, $pads ] = $pens;
			$strip = $pads ? 57 : ceil( $needles / 9 ) * 19;
			return [ 178, max( 50, $count * 24 + ( $strip ? 9 + $strip : 0 ) + 6 ) ];
		}
		$slots = self::parse_size( $size );
		if ( ! $slots || ! self::fits( ...$slots ) ) {
			return null;
		}
		[ $n3, $n10 ] = $slots;
		$best = null;
		for ( $a = $n3 ? 1 : 0; $a <= min( $n3, 11 ); $a++ ) {
			for ( $b = $n10 ? 1 : 0; $b <= min( $n10, 8 ); $b++ ) {
				$rows3  = $a ? (int) ceil( $n3 / $a ) : 0;
				$rows10 = $b ? (int) ceil( $n10 / $b ) : 0;
				$w      = max( 104, $a * 20 + $b * 26.5 + ( $a && $b ? 2 : 0 ) );
				$d      = max( 50, $rows3 * 20, $rows10 * 26.5 );
				if ( $w > self::BED - 22 || $d > self::BED - 40 || ( $w > 213.5 && $d > 185.5 ) ) {
					continue;
				}
				$waste = ( $rows3 * $a - $n3 ) * 20 ** 2 + ( $rows10 * $b - $n10 ) * 26.5 ** 2;
				$score = ( ( $w + 22 ) * ( $d + 22 ) + $waste * 0.5 ) * ( 1 + 0.55 * abs( log( $w / $d / 1.12 ) ) );
				if ( ! $best || $score < $best[0] - 1e-6 ) {
					$best = [ $score, $w, $d ];
				}
			}
		}
		return [ $best[1], $best[2] ];
	}

	/**
	 * What a finished case weighs and its closed size, hinges and latches
	 * included, for shipping (class-print-parcel.php).
	 *
	 * The weight is a fit to sliced files of the real model with the
	 * settings its print files carry (three walls, eight top and bottom
	 * layers, 15% infill, PLA). tools/yeffovault-test.php checks it against
	 * those slices and the size against the model.
	 *
	 * @return array{grams:float,w:float,d:float,h:float}|null millimeters
	 */
	public static function measure( string $size ): ?array {
		$room = self::room( $size );
		if ( ! $room ) {
			return null;
		}
		[ $w, $d ] = $room;
		$box   = self::parse_box( $size );
		$pens  = self::parse_pens( $size );
		$slots = self::parse_size( $size );
		$tall  = $box || ( $slots && $slots[1] );
		if ( $box ) {
			$grams = self::BOX_GRAMS[ $box[0] ][ array_search( $box[1], array_keys( self::INSERTS ), true ) ];
		} elseif ( $pens ) {
			$grams = 124 + 2.655 * $d + 0.8 * $pens[0] + 1.87 * $pens[1] + 3.3 * $pens[2];
		} else {
			$grams = -11.0 + 0.01260 * $w * $d + 0.772 * ( $w + $d ) + 0.940 * $slots[0] + 0.562 * $slots[1] + ( $slots[1] ? 18.4 : 0 );
		}
		return [
			'grams' => (float) round( $grams ),
			'w'     => $w + 18.0,
			'd'     => $d + 35.9,
			'h'     => $tall ? 62.0 : 57.0,
		];
	}

	/**
	 * measure()'s grams split between the parts a customer colors, for the
	 * filament tracker (class-filament-orders.php): part key => grams. The
	 * shell is a fit to the model's own lids and bases at three walls and 15%
	 * infill; the insert is what's left. Good to a few percent.
	 */
	public static function part_grams( string $size ): array {
		$made = self::measure( $size );
		if ( ! $made ) {
			return [];
		}
		[ $w, $d ] = array_map( static fn( $mm ): float => $mm + 11.0, self::room( $size ) );
		$box   = self::parse_box( $size );
		$slots = self::parse_size( $size );
		$tall  = $box || ( $slots && $slots[1] );
		$shell = $tall ? -0.2 + 0.00721 * $w * $d + 0.522 * ( $w + $d ) : -14.0 + 0.00665 * $w * $d + 0.5816 * ( $w + $d );
		$parts = [
			'lid'       => $shell * ( $tall ? 0.47 : 0.486 ),
			'base'      => $shell * ( $tall ? 0.53 : 0.514 ),
			'lettering' => $shell * 0.005,
			'latch'     => 6.0,
		];
		if ( ! $box || '' !== $box[1] ) {
			$parts['ring3']  = $box ? ( 'bins' === $box[1] ? 0.0 : 2.0 ) : ( $slots ? 0.065 * $slots[0] : 1.5 );
			$parts['ring10'] = $slots ? 0.09 * $slots[1] : 0.0;
			$parts['insert'] = max( 1.0, $made['grams'] - array_sum( $parts ) );
		}
		$scale = $made['grams'] / array_sum( $parts );
		return array_map( static fn( float $g ): float => round( $g * $scale, 1 ), array_filter( $parts ) );
	}

	/** This item's settings plus what its page needs to offer it. */
	public static function page_payload( int $print_id, array $settings ): array {
		$more = [ 'front_max' => self::FRONT_MAX, 'limits' => [], 'options' => null, 'others' => self::others( $print_id, $settings['holds'] ) ];
		if ( 'gear' === $settings['holds'] ) {
			$more['options'] = self::box_options( $print_id, $settings );
		} else {
			$more['limits'] = 'pens' === $settings['holds'] ? self::pen_limits() : self::limits();
		}
		return array_merge( $settings, $more );
	}

	/**
	 * The other YeffoVaults on sale, so someone on the wrong page finds theirs.
	 * The storage box only points to the vial case.
	 *
	 * @return array<int, array{question: string, title: string, url: string}>
	 */
	private static function others( int $print_id, string $holds ): array {
		$questions = [
			'vials' => __( 'Storing vials?', 'yeffoprint-core' ),
			'pens'  => __( 'Carrying injection pens?', 'yeffoprint-core' ),
			'gear'  => __( 'Storing something else?', 'yeffoprint-core' ),
		];
		$out = [];
		foreach ( get_posts( [ 'post_type' => 'yp_print', 'post_status' => 'publish', 'posts_per_page' => -1, 'orderby' => 'menu_order', 'order' => 'ASC', 'meta_key' => self::META ] ) as $post ) {
			$other = self::settings( $post->ID );
			if ( $other && $post->ID !== $print_id && $other['holds'] !== $holds && ( 'gear' !== $holds || 'vials' === $other['holds'] ) ) {
				$out[] = [ 'question' => $questions[ $other['holds'] ], 'title' => $post->post_title, 'url' => (string) get_permalink( $post ) ];
			}
		}
		return $out;
	}

	/* ---------- Size and price ---------- */

	/** The customer's size text checked, or a WP_Error that says what to change. */
	public static function resolve_size( int $print_id, $size ) {
		$size   = is_scalar( $size ) ? sanitize_text_field( (string) $size ) : '';
		$pens   = 'pens' === ( self::settings( $print_id )['holds'] ?? '' );
		if ( 'gear' === ( self::settings( $print_id )['holds'] ?? '' ) ) {
			$box = self::parse_box( $size );
			if ( ! $box ) {
				return new \WP_Error( 'yeffoprint_print_size_missing', __( 'Pick a size for your box.', 'yeffoprint-core' ), [ 'status' => 400 ] );
			}
			if ( '' !== $box[1] && ! self::settings( $print_id )['inserts'][ $box[1] ]['on'] ) {
				return new \WP_Error( 'yeffoprint_vault_insert_off', __( 'That insert isn’t available right now. Pick another one.', 'yeffoprint-core' ), [ 'status' => 400 ] );
			}
			return $size;
		}
		$counts = $pens ? self::parse_pens( $size ) : self::parse_size( $size );
		if ( ! $counts ) {
			return new \WP_Error( 'yeffoprint_print_size_missing', $pens ? __( 'Pick how many pens your case should hold.', 'yeffoprint-core' ) : __( 'Pick how many vial slots you need.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}
		if ( ! ( $pens ? self::pens_fit( ...$counts ) : self::fits( ...$counts ) ) ) {
			return new \WP_Error( 'yeffoprint_vault_too_big', __( 'That many slots won’t fit in one case. Take some out, or split them over two cases.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}
		return $size;
	}

	/** What a case with these slots sells at, before add-ons. 0 for a size that can't be ordered. */
	public static function price( int $print_id, string $size ): float {
		$settings = self::settings( $print_id );
		if ( 'gear' === ( $settings['holds'] ?? '' ) ) {
			$box = self::parse_box( $size );
			if ( ! $box ) {
				return 0.0;
			}
			$empty = $settings['boxes'][ $box[0] ] ?? (float) get_post_meta( $print_id, YeffoPrint_Print_Meta::PRICE, true );
			return round( $empty + ( $settings['inserts'][ $box[1] ][ $box[0] ] ?? 0 ), 2 );
		}
		$pens     = 'pens' === ( $settings['holds'] ?? '' );
		$counts   = $pens ? self::parse_pens( $size ) : self::parse_size( $size );
		if ( ! $settings || ! $counts ) {
			return 0.0;
		}
		$base  = (float) get_post_meta( $print_id, YeffoPrint_Print_Meta::PRICE, true );
		$slots = $pens ? $counts[0] * $settings['per_pen'] : $counts[0] * $settings['per_3ml'] + $counts[1] * $settings['per_10ml'];
		return round( $base + $slots, 2 );
	}

	/** The cheapest case: one slot, or the small box with nothing in it. */
	public static function from_price( int $print_id ): float {
		$holds = self::settings( $print_id )['holds'] ?? '';
		if ( 'gear' === $holds ) {
			return self::price( $print_id, self::box_text( 's', '' ) );
		}
		if ( 'pens' === $holds ) {
			return self::price( $print_id, '1 pen' );
		}
		return min( self::price( $print_id, '1 x 3 mL' ), self::price( $print_id, '1 x 10 mL' ) );
	}

	/* ---------- Colors ---------- */

	/** Color choices that do nothing on this case: rings for slots it doesn't have, an insert left out, the front text's color without one. */
	public static function unused_parts( string $size, string $front_text ): array {
		$box = self::parse_box( $size );
		if ( $box ) {
			return array_values( array_filter( [ '' === $box[1] ? 'insert' : '', in_array( $box[1], [ '', 'bins' ], true ) ? 'ring3' : '', 'ring10', '' !== $front_text ? '' : 'name' ] ) );
		}
		$counts = self::parse_size( $size ) ?? [ 1, 1 ]; // The pen case's outlines always show.
		return array_values( array_filter( [ $counts[0] ? '' : 'ring3', $counts[1] ? '' : 'ring10', '' !== $front_text ? '' : 'name' ] ) );
	}

	/** The customer's text for the front ('' for none or for any other print), or a WP_Error. */
	public static function resolve_front_text( int $print_id, $text ) {
		$text = is_scalar( $text ) && self::settings( $print_id ) ? trim( sanitize_text_field( (string) $text ) ) : '';
		if ( mb_strlen( $text ) > self::FRONT_MAX ) {
			/* translators: %d: max characters */
			return new \WP_Error( 'yeffoprint_print_text_long', sprintf( __( 'Keep your front text to %d characters or fewer.', 'yeffoprint-core' ), self::FRONT_MAX ), [ 'status' => 400 ] );
		}
		return $text;
	}

	public static function front_price( int $print_id, string $front_text ): float {
		return '' !== $front_text ? ( self::settings( $print_id )['front_price'] ?? 0.0 ) : 0.0;
	}

	/**
	 * Everything set into the lid prints with it, so together they can use
	 * only as many colors as the printer loads. Returns null when fine.
	 *
	 * @param array $picks  resolve_picks() result.
	 * @param array $addons resolve_addons() result.
	 */
	public static function lid_colors_error( int $print_id, array $picks, array $addons ): ?\WP_Error {
		$max = self::settings( $print_id )['max_colors'] ?? self::DEFAULT_MAX_COLORS;
		$ids = [];
		foreach ( $picks as $pick ) {
			if ( in_array( $pick['part'] ?? '', [ 'lid', 'lettering' ], true ) ) {
				$ids[] = (int) $pick['filament_id'];
			}
		}
		foreach ( [ 'text_color', 'image_color' ] as $key ) {
			if ( ! empty( $addons[ $key ]['filament_id'] ) ) {
				$ids[] = (int) $addons[ $key ]['filament_id'];
			}
		}
		foreach ( $addons['image_style']['matches'] ?? [] as $match ) {
			$ids[] = (int) $match['filament_id'];
		}
		if ( count( array_unique( array_filter( $ids ) ) ) <= $max ) {
			return null;
		}
		return new \WP_Error(
			'yeffoprint_vault_lid_colors',
			/* translators: %d: number of colors */
			sprintf( __( 'The lid can use up to %d colors. Use the same color for two of these: lid, lid lines, your text, your image.', 'yeffoprint-core' ), $max ),
			[ 'status' => 400 ]
		);
	}

	/** Special designs and a new item's starting colors stick to PLA. Customers can pick any material, one per piece (PIECES). */
	public static function is_pla( array $filament ): bool {
		return 'PLA' === YeffoPrint_Print_Meta::material( $filament );
	}

	/* ---------- The order page's print file ---------- */

	/** What the dashboard needs to build this line's Bambu Studio file, or null for any other line. */
	public static function order_payload( \WC_Order_Item_Product $item ): ?array {
		$snapshot = json_decode( (string) $item->get_meta( '_yp_print_snapshot', true ), true );
		$size     = is_array( $snapshot ) && ! empty( $snapshot['vault'] ) ? (string) ( $snapshot['size'] ?? '' ) : '';
		$counts   = self::parse_size( $size );
		$pens     = self::parse_pens( $size );
		$box      = self::parse_box( $size );
		if ( ! $counts && ! $pens && ! $box ) {
			return null;
		}

		$color = static function ( $pick ): ?array {
			$id = (int) ( $pick['filament_id'] ?? 0 );
			return $id ? [
				'id'   => $id,
				'name' => (string) ( $pick['name'] ?? '' ),
				// Frozen at checkout, so a filament removed later still has its color here.
				'hex'  => YeffoPrint_Print_Meta::sanitize_hex( $pick['hex'] ?? '' ),
				// Every YeffoVault was PLA before 0.9.106.
				'material' => (string) ( $pick['material'] ?? 'PLA' ),
			] : null;
		};

		$colors = [];
		foreach ( (array) ( $snapshot['colors'] ?? [] ) as $pick ) {
			if ( ! empty( $pick['part'] ) ) {
				$colors[ (string) $pick['part'] ] = $color( $pick );
			}
		}

		// What only a special design has (class-vault-designs.php).
		$design = is_array( $snapshot['design'] ?? null ) ? $snapshot['design'] : [];
		foreach ( [ 'rim' => 'rim', 'inside' => 'inside_color' ] as $part => $key ) {
			if ( ! empty( $design[ $key ] ) ) {
				$colors[ $part ] = $color( $design[ $key ] );
			}
		}

		return [
			'style'       => (string) $snapshot['vault'],
			'design'      => (string) ( $design['name'] ?? '' ),
			'inside'      => (string) ( $design['inside'] ?? '' ),
			'tray'        => $design['tray'] ?? null,
			'max_colors'  => self::settings( (int) ( $snapshot['id'] ?? 0 ) )['max_colors'] ?? self::DEFAULT_MAX_COLORS,
			'n3'          => $counts[0] ?? 0,
			'n10'         => $counts[1] ?? 0,
			// The pen case's counts, null on a vial case.
			'pens'        => $pens ? array_combine( [ 'pens', 'needles', 'pads' ], $pens ) : null,
			// The storage box's size and insert, null on any other.
			'box'         => $box ? array_combine( [ 'box', 'set' ], $box ) : null,
			'size'        => $size,
			'plate'       => YeffoPrint_Print_Meta::plate_name( (string) ( $snapshot['plate'] ?? '' ) ),
			'colors'      => array_filter( $colors ),
			'text'        => (string) ( $snapshot['text'] ?? '' ),
			'text_color'  => $color( $snapshot['text_color'] ?? [] ),
			'front_text'  => (string) ( $snapshot['front_text'] ?? '' ),
			'image_url'   => (string) ( $snapshot['image_url'] ?? '' ),
			'image_color' => $color( $snapshot['image_color'] ?? [] ),
			'image_style' => $snapshot['image_style'] ?? null,
			'photo'       => YeffoPrint_Vault_Photo::order_payload( $item, $snapshot ),
		];
	}

	/** Script URLs + versions for the builder, shared by the product page and the dashboard. */
	public static function script_config(): array {
		$dir  = 'assets/vault/';
		$hash = '';
		foreach ( (array) glob( YEFFOPRINT_CORE_PATH . $dir . '{,manifold/}*.{js,json,wasm}', GLOB_BRACE ) as $file ) {
			$hash .= filemtime( $file ) . filesize( $file );
		}
		$ver = substr( md5( $hash ), 0, 12 );
		return [
			'art'       => add_query_arg( 'ver', $ver, YEFFOPRINT_CORE_URL . $dir . 'yeffovault-art.js' ),
			'photoTools' => add_query_arg( 'ver', $ver, YEFFOPRINT_CORE_URL . $dir . 'yeffovault-photo.js' ),
			'worker'    => add_query_arg( 'ver', $ver, YEFFOPRINT_CORE_URL . $dir . 'yeffovault-worker.js' ),
			'font'      => add_query_arg( 'ver', $ver, YEFFOPRINT_CORE_URL . 'assets/fonts/geist-800.ttf' ),
		];
	}

	/* ---------- One-time setup ---------- */

	/**
	 * Creates the store's YeffoVault items the first time a version that has
	 * them runs. Runs once each: after that they are Jeff's to edit under
	 * Catalog > 3D Prints. Field goes on sale right away (prices approved
	 * 2026-12-22). The pen case starts as a draft: Jeff test prints the pen and
	 * needle fit before it is published. Loadout goes on sale empty or with
	 * compartments (prices approved 2026-12-28); its battery and memory card
	 * inserts start off until his fit test.
	 */
	public function maybe_setup(): void {
		$this->maybe_update_items();
		YeffoPrint_Vault_Designs::add_starters();
		self::create_once( self::SETUP_OPTION, [
			'title'       => 'YeffoVault Field',
			'slug'        => 'yeffovault-field',
			'status'      => 'publish',
			'price'       => 22,
			'vault'       => [ 'style' => 'field', 'per_3ml' => 0.5, 'per_10ml' => 1, 'front_price' => 3, 'max_colors' => self::DEFAULT_MAX_COLORS ],
			'parts'       => self::PARTS,
			'photo_alt'   => 'YeffoVault Field vial case, open, with 3 mL and 10 mL slots',
			'description' => "A rugged vial case built around what you keep in it. Tell us how many 3 mL and 10 mL vials you have and we print a case with exactly that many slots.\n\nEvery part gets its own color: lid, lid lines, base, insert, slot rings and latches. Add your own text to the lid and the front, or your logo to the lid. The insert lifts out, two latches click it shut, and the hinges and latches turn on steel screws. Vials aren't included.",
		] );
		self::create_once( self::PENS_SETUP_OPTION, [
			'title'       => 'YeffoVault Quiver',
			'slug'        => 'yeffovault-quiver',
			'status'      => 'draft',
			'price'       => 26,
			'vault'       => [ 'style' => 'field', 'holds' => 'pens', 'per_pen' => 6, 'front_price' => 3, 'max_colors' => self::DEFAULT_MAX_COLORS ],
			'parts'       => array_diff_key( array_merge( self::PARTS, self::PEN_PARTS ), [ 'ring10' => 1 ] ),
			'photo_alt'   => 'YeffoVault Quiver injection pen case, open, with two injection pens, pen needles and alcohol pads',
			'description' => "A rugged injection pen case, with pen needles and alcohol pads right behind them. Tell us how many pens you carry and we print a case that fits them.\n\nRibs inside the lid keep the pens and pads in their places when the case is turned over. Every part gets its own color, and you can add your own text or logo. The insert lifts out, two latches click it shut, and the hinges and latches turn on steel screws.\n\nFits pens up to 170 mm long and 21 mm thick, and alcohol pads up to 50 x 50 mm. Pens, needles and pads aren't included.",
		] );
		self::create_once( self::GEAR_SETUP_OPTION, [
			'title'       => 'YeffoVault Loadout',
			'slug'        => 'yeffovault-loadout',
			'status'      => 'publish',
			'price'       => 25,
			'vault'       => [
				'style'       => 'field',
				'holds'       => 'gear',
				'front_price' => 3,
				'max_colors'  => self::DEFAULT_MAX_COLORS,
				'boxes'       => [ 'm' => 35, 'l' => 50 ],
				'inserts'     => [
					'bins'      => [ 'on' => true, 's' => 8, 'm' => 10, 'l' => 15 ],
					'batteries' => [ 'on' => false, 's' => 8, 'm' => 10, 'l' => 15 ],
					'cards'     => [ 'on' => false, 's' => 12, 'm' => 18, 'l' => 25 ],
				],
			],
			'parts'       => array_diff_key( array_merge( self::PARTS, self::GEAR_PARTS ), [ 'ring10' => 1 ] ),
			'photo_alt'   => 'YeffoVault Loadout storage box, open, with a compartment insert full of small parts',
			'description' => "A rugged storage box for whatever you need to keep together. Pick a size, then add an insert or leave it empty.\n\nEvery part gets its own color, and you can add your own text or logo. The insert lifts out, two latches click the box shut, and the hinges and latches turn on steel screws.\n\nThe box isn't waterproof, and loose parts can mix if it's turned over. What you see inside isn't included.",
		] );
	}

	/**
	 * Adds one 3D print to the shop, once. Also used by class-print-bins.php.
	 *
	 * @param array $item title, slug, status, price, parts (see PARTS), photo_alt, description, and
	 *                    vault (META), or meta, addons and plates for a print that isn't a YeffoVault.
	 */
	public static function create_once( string $option, array $item ): void {
		if ( get_option( $option ) || ! function_exists( 'WC' ) || ! class_exists( 'WC_Product_Simple' ) ) {
			return;
		}
		// add_option() is false when another request got here first.
		if ( ! add_option( $option, 1 ) ) {
			return;
		}

		$filaments = array_values( array_filter( YeffoPrint_Print_Meta::get_filaments(), [ __CLASS__, 'is_pla' ] ) );
		if ( ! $filaments ) {
			delete_option( $option );
			return;
		}
		$ids  = array_column( $filaments, 'id' );
		$find = static function ( string $name ) use ( $filaments ): int {
			foreach ( $filaments as $filament ) {
				if ( 0 === strcasecmp( $filament['name'], $name ) ) {
					return $filament['id'];
				}
			}
			return $filaments[0]['id'];
		};

		$slots = [];
		foreach ( $item['parts'] as $part => $info ) {
			$slots[] = [ 'name' => $info[0], 'hint' => $info[1], 'x' => null, 'y' => null, 'colors' => $ids, 'default_id' => $find( $info[2] ), 'part' => $part ];
		}

		// Ships like the cases already sold: same prices per shipping option.
		$shipping = [];
		$order    = 0;
		foreach ( get_posts( [ 'post_type' => 'yp_print', 'post_status' => 'publish', 'posts_per_page' => -1 ] ) as $print ) {
			$prices = YeffoPrint_Print_Meta::get_shipping( $print->ID );
			$order  = min( $order, (int) $print->menu_order );
			if ( array_sum( $prices ) > array_sum( $shipping ) ) {
				$shipping = $prices;
			}
		}

		$print_id = wp_insert_post( [
			'post_type'    => 'yp_print',
			'post_status'  => 'draft',
			'post_title'   => $item['title'],
			'post_name'    => $item['slug'],
			'menu_order'   => $order - 1,
			'post_content' => $item['description'],
			'meta_input'   => [
				YeffoPrint_Print_Meta::PRICE       => $item['price'],
				YeffoPrint_Print_Meta::COLOR_SLOTS => $slots,
				YeffoPrint_Print_Meta::PLATES      => $item['plates'] ?? [ 'standard' => 0, 'carbon' => 0, 'prism' => 0 ],
				YeffoPrint_Print_Meta::SHIPPING    => $shipping,
				YeffoPrint_Print_Meta::ADDONS      => $item['addons'] ?? [ 'area' => 'lid', 'text' => true, 'text_price' => 3, 'text_max' => 30, 'image' => true, 'image_price' => 6, 'image_multi' => true ],
			] + ( $item['meta'] ?? [ self::META => $item['vault'] ] ),
		] );
		if ( ! $print_id || is_wp_error( $print_id ) ) {
			delete_option( $option );
			return;
		}

		$photo = self::attach_photo( $print_id, $item['slug'], $item['photo_alt'] );
		if ( $photo ) {
			set_post_thumbnail( $print_id, $photo );
		}
		// Saving again gives the hidden product the right price and picture.
		wp_update_post( [ 'ID' => $print_id, 'post_status' => $item['status'] ] );
	}

	/**
	 * Items made by 0.9.97 carried the YeffoVault name on the lid and front.
	 * Once: new names for those two colors, "Match my logo's colors" on, and
	 * a picture without the name.
	 */
	private function maybe_update_items(): void {
		if ( get_option( self::UPDATE_OPTION ) || ! add_option( self::UPDATE_OPTION, 1 ) ) {
			return;
		}
		foreach ( get_posts( [ 'post_type' => 'yp_print', 'post_status' => 'any', 'posts_per_page' => -1, 'meta_key' => self::META ] ) as $print ) {
			if ( ! self::settings( $print->ID ) ) {
				continue;
			}
			update_post_meta( $print->ID, YeffoPrint_Print_Meta::ADDONS, array_merge( YeffoPrint_Print_Meta::get_addons( $print->ID ), [ 'image_multi' => true ] ) );

			$slots = (array) get_post_meta( $print->ID, YeffoPrint_Print_Meta::COLOR_SLOTS, true );
			foreach ( $slots as $i => $slot ) {
				if ( in_array( $slot['part'] ?? '', [ 'lettering', 'name' ], true ) ) {
					[ $slots[ $i ]['name'], $slots[ $i ]['hint'] ] = self::PARTS[ $slot['part'] ];
				}
			}
			update_post_meta( $print->ID, YeffoPrint_Print_Meta::COLOR_SLOTS, $slots );

			$old_photo = get_post_thumbnail_id( $print->ID );
			$photo     = $old_photo && 0 !== strpos( basename( (string) get_attached_file( $old_photo ) ), 'yeffovault-field' ) ? 0 : self::attach_photo( $print->ID, 'yeffovault-field', 'YeffoVault Field vial case, open, with 3 mL and 10 mL slots' );
			if ( $photo ) {
				set_post_thumbnail( $print->ID, $photo );
			}
			// Saving also gives the hidden product the new picture.
			wp_update_post( [
				'ID'           => $print->ID,
				'post_content' => str_replace( 'lid, lettering, base, front name, insert, slot rings and latches.', 'lid, lid lines, base, insert, slot rings and latches. Add your own text to the lid and the front, or your logo to the lid.', $print->post_content ),
			] );
		}
	}

	/** Adds assets/vault/{name}.jpg to the media library. */
	private static function attach_photo( int $print_id, string $name, string $alt ): int {
		$source = YEFFOPRINT_CORE_PATH . 'assets/vault/' . $name . '.jpg';
		if ( ! file_exists( $source ) ) {
			return 0;
		}
		require_once ABSPATH . 'wp-admin/includes/file.php';
		require_once ABSPATH . 'wp-admin/includes/media.php';
		require_once ABSPATH . 'wp-admin/includes/image.php';
		$tmp = wp_tempnam( $name . '.jpg' );
		if ( ! $tmp || ! copy( $source, $tmp ) ) {
			return 0;
		}
		$id = media_handle_sideload( [ 'name' => $name . '.jpg', 'tmp_name' => $tmp ], $print_id, get_the_title( $print_id ) );
		if ( is_wp_error( $id ) ) {
			wp_delete_file( $tmp );
			return 0;
		}
		update_post_meta( $id, '_wp_attachment_image_alt', $alt );
		return (int) $id;
	}
}
