<?php
/**
 * Stacking bins (Jeff, 2026-12-28: "How about offering stacking bins like
 * these? Users could customize the pattern on the sides maybe", 2026-12-29:
 * "Make sure width [and] depth of the bins are customizable too!").
 *
 * A normal 3D Print (yp_print) with one extra setting, META: instead of a size
 * list the customer picks a look, types the width, depth and height, and picks
 * the side pattern and one bin or a set of three. Like a YeffoVault
 * (class-print-vault.php) the pick travels through the cart and the order as
 * the size text ("Bin, 6 W x 7.25 D x 4 H in, honeycomb pattern"), and
 * assets/vault/stacking-bin.js builds the same shape for the page's preview
 * and for the Bambu Studio file staff download on the order.
 *
 * Two looks (Jeff picked both, 2026-12-28): one piece in one color, and a
 * frame whose side and back panels drop in, in a second color, with a name on
 * the sides if they want one.
 *
 * Prices: Small, Medium and Large are typed in; any other size is priced
 * between them by how much filament it takes. assets/js/print-bins.js in the
 * theme repeats price() and size_text() for the page. tools/stacking-bins-test.php
 * keeps the copies and the model's limits equal.
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Print_Bins {

	/**
	 * yp_print meta: [ 'm' | 'l' => price of one medium or large (small is the
	 * item's base price), 'set_s' | 'set_m' | 'set_l' => price of three,
	 * 'two_color' => what the two-color look adds to each bin, 'name' => what a
	 * name adds to each bin ]. Empty = not a stacking bin.
	 */
	public const META = '_yp_print_bins';

	private const SETUP_OPTION = 'yeffoprint_bins_setup_done';

	/** Outside sizes in inches: LIMITS in stacking-bin.js. */
	public const LIMITS = [ 'w' => [ 3.0, 9.0 ], 'd' => [ 4.0, 9.5 ], 'h' => [ 3.0, 6.0 ] ];
	public const STEP   = 0.25;

	/** The sizes the typed-in prices are for: key => [ name, wide, deep, tall ]. */
	public const PRESETS = [
		's' => [ 'Small', 4.0, 5.0, 3.0 ],
		'm' => [ 'Medium', 6.0, 7.0, 4.0 ],
		'l' => [ 'Large', 8.0, 9.0, 5.0 ],
	];

	public const SET      = 3;
	public const NAME_MAX = 14;

	/** Pattern key => [ name, look it needs ('' = both) ]. Stars have flat tops that would print in mid-air on the one-piece bin. */
	public const PATTERNS = [
		'honeycomb' => [ 'Honeycomb', '' ],
		'shards'    => [ 'Shards', '' ],
		'waves'     => [ 'Waves', '' ],
		'bubbles'   => [ 'Bubbles', '' ],
		'leaves'    => [ 'Leaves', '' ],
		'triangles' => [ 'Triangles', '' ],
		'diamonds'  => [ 'Diamonds', '' ],
		'slats'     => [ 'Slats', '' ],
		'stars'     => [ 'Stars', 'swap' ],
		'solid'     => [ 'Solid', '' ],
	];

	/** Part key => [ name, hint, default filament ]. */
	public const PARTS = [
		'bin'       => [ 'Bin', 'On a two-color bin, this is the frame', 'Cyan' ],
		'panel'     => [ 'Side panels', 'The pattern on both sides and the back', 'Black' ],
		'panelname' => [ 'Name color', '', 'White' ],
	];

	/** Part => the printed piece it's part of (YeffoPrint_Print_Meta::material_error()). The name is set into the side panels. */
	public const PIECES = [ 'bin' => 'bin', 'panel' => 'panel', 'panelname' => 'panel' ];

	/**
	 * Grams of filament: a fit to 96 sliced files of the real model (three
	 * walls, PLA), as [ fixed, per floor area, per wall area, per mm around ].
	 * Within about 10% for a whole bin. tools/stacking-bins-test.php checks it.
	 */
	private const GRAMS = [
		'swell'       => [ 3.502, 0.003147, 0.001553, 0.1107 ],
		'swell_solid' => [ 0.985, 0.003443, 0.002929, 0.0213 ],
		'frame'       => [ 20.57, 0.003011, 0.001218, 0.0463 ],
		'panel'       => [ -1.238, -0.0000343, 0.0009792, 0.0178 ],
		'panel_solid' => [ -3.371, 0.0003455, 0.002175, -0.0869 ],
	];

	public function __construct() {
		add_action( 'init', [ $this, 'register_meta' ] );
		add_action( 'init', [ $this, 'maybe_setup' ], 41 );
	}

	public function register_meta(): void {
		$number = [ 'type' => 'number' ];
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
					'properties'           => [ 'm' => $number, 'l' => $number, 'set_s' => $number, 'set_m' => $number, 'set_l' => $number, 'two_color' => $number, 'name' => $number ],
				],
			],
		] );
	}

	public static function sanitize( $value ): array {
		$value = is_array( $value ) ? $value : [];
		if ( empty( $value['m'] ) || empty( $value['l'] ) ) {
			return [];
		}
		$out = [];
		foreach ( [ 'm', 'l', 'set_s', 'set_m', 'set_l', 'two_color', 'name' ] as $key ) {
			$out[ $key ] = max( 0.0, round( (float) ( $value[ $key ] ?? 0 ), 2 ) );
		}
		return $out;
	}

	/** This item's bin prices, or null for any other 3D print. */
	public static function settings( int $print_id ): ?array {
		$value = self::sanitize( get_post_meta( $print_id, self::META, true ) );
		return $value ? $value : null;
	}

	/* ---------- What was picked ---------- */

	/** "Set of 3 two-color bins, 6 W x 7.25 D x 4 H in, honeycomb pattern". */
	public static function size_text( array $bin ): string {
		$two  = 'swap' === $bin['look'];
		$what = $bin['count'] > 1 ? 'Set of ' . $bin['count'] . ( $two ? ' two-color bins' : ' bins' ) : ( $two ? 'Two-color bin' : 'Bin' );
		$end  = 'solid' === $bin['pattern'] ? 'solid sides' : $bin['pattern'] . ' pattern';
		return sprintf( '%s, %s W x %s D x %s H in, %s', $what, (float) $bin['w'], (float) $bin['d'], (float) $bin['h'], $end );
	}

	/** What a size text says: { look, count, w, d, h (inches), pattern }, or null when it isn't a bin that can be made. */
	public static function parse( string $size ): ?array {
		if ( ! preg_match( '/^(?:(Bin|Two-color bin)|Set of 3 (two-color )?bins), ([\d.]+) W x ([\d.]+) D x ([\d.]+) H in, (?:([a-z]+) pattern|solid sides)$/', $size, $m ) ) {
			return null;
		}
		$bin = [
			'look'    => 'Two-color bin' === $m[1] || '' !== $m[2] ? 'swap' : 'swell',
			'count'   => '' !== $m[1] ? 1 : self::SET,
			'w'       => (float) $m[3],
			'd'       => (float) $m[4],
			'h'       => (float) $m[5],
			'pattern' => $m[6] ?? 'solid',
		];
		return self::makeable( $bin ) && self::size_text( $bin ) === $size ? $bin : null;
	}

	private static function makeable( array $bin ): bool {
		foreach ( self::LIMITS as $side => [ $least, $most ] ) {
			$steps = $bin[ $side ] / self::STEP;
			if ( $bin[ $side ] < $least || $bin[ $side ] > $most || $steps !== floor( $steps ) ) {
				return false;
			}
		}
		$needs = self::PATTERNS[ $bin['pattern'] ][1] ?? null;
		return null !== $needs && ( '' === $needs || $needs === $bin['look'] );
	}

	/** The customer's size text checked, or a WP_Error that says what to change. */
	public static function resolve_size( $size ) {
		$size = is_scalar( $size ) ? sanitize_text_field( (string) $size ) : '';
		if ( ! self::parse( $size ) ) {
			return new \WP_Error( 'yeffoprint_print_size_missing', __( 'Pick a size and pattern for your bin.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}
		return $size;
	}

	/** The name for the sides, '' for none and on the one-piece bin, or a WP_Error. */
	public static function resolve_name( string $size, $text ) {
		$text = is_scalar( $text ) ? trim( sanitize_text_field( (string) $text ) ) : '';
		if ( 'swap' !== ( self::parse( $size )['look'] ?? '' ) ) {
			return '';
		}
		if ( mb_strlen( $text ) > self::NAME_MAX ) {
			/* translators: %d: max characters */
			return new \WP_Error( 'yeffoprint_print_text_long', sprintf( __( 'Keep the name to %d characters or fewer.', 'yeffoprint-core' ), self::NAME_MAX ), [ 'status' => 400 ] );
		}
		return $text;
	}

	/** Color choices that do nothing on this bin. */
	public static function unused_parts( string $size, string $name ): array {
		if ( 'swap' !== ( self::parse( $size )['look'] ?? '' ) ) {
			return [ 'panel', 'panelname' ];
		}
		return '' === $name ? [ 'panelname' ] : [];
	}

	/* ---------- Weight and size ---------- */

	/** Grams of one piece of a bin this size in inches: a key of GRAMS. 'panel' is all three panels. */
	public static function grams( string $piece, float $w, float $d, float $h ): float {
		[ $fixed, $floor, $wall, $around ] = self::GRAMS[ $piece ];
		[ $w, $d, $h ] = [ $w * 25.4, $d * 25.4, $h * 25.4 ];
		return $fixed + $floor * $w * $d + $wall * $h * ( 2 * $d + $w ) + $around * ( $w + $d );
	}

	/**
	 * What a finished bin or set weighs and measures, for shipping
	 * (class-print-parcel.php). A set ships stacked.
	 *
	 * @return array{grams:float,w:float,d:float,h:float}|null millimeters
	 */
	public static function measure( string $size ): ?array {
		$bin = self::parse( $size );
		if ( ! $bin ) {
			return null;
		}
		return [
			'grams' => (float) round( array_sum( self::part_grams( $size ) ) ),
			'w'     => $bin['w'] * 25.4,
			'd'     => $bin['d'] * 25.4,
			'h'     => $bin['h'] * 25.4 * $bin['count'] + 2.2,
		];
	}

	/** Part key => grams, for the filament tracker (class-filament-orders.php). */
	public static function part_grams( string $size ): array {
		$bin = self::parse( $size );
		if ( ! $bin ) {
			return [];
		}
		$one = static fn( string $piece ): float => round( self::grams( $piece, $bin['w'], $bin['d'], $bin['h'] ) * $bin['count'], 1 );
		$end = 'solid' === $bin['pattern'] ? '_solid' : '';
		return 'swap' === $bin['look'] ? [ 'bin' => $one( 'frame' ), 'panel' => $one( 'panel' . $end ) ] : [ 'bin' => $one( 'swell' . $end ) ];
	}

	/* ---------- Price ---------- */

	/** What this bin or set sells at, before a name and filament charges. 0 for a size that can't be ordered. */
	public static function price( int $print_id, string $size ): float {
		$settings = self::settings( $print_id );
		$bin      = self::parse( $size );
		if ( ! $settings || ! $bin ) {
			return 0.0;
		}
		$one    = (float) get_post_meta( $print_id, YeffoPrint_Print_Meta::PRICE, true );
		$prices = 1 === $bin['count'] ? [ $one, $settings['m'], $settings['l'] ] : [ $settings['set_s'], $settings['set_m'], $settings['set_l'] ];
		return self::between( $prices, $bin ) + ( 'swap' === $bin['look'] ? $settings['two_color'] * $bin['count'] : 0.0 );
	}

	/** The price between Small, Medium and Large by filament, in whole dollars. Never under Small; past Large it keeps climbing the same way. */
	private static function between( array $prices, array $bin ): float {
		$marks = array_values( array_map( static fn( array $p ): float => self::grams( 'swell', $p[1], $p[2], $p[3] ), self::PRESETS ) );
		$grams = self::grams( 'swell', $bin['w'], $bin['d'], $bin['h'] );
		$from  = $grams > $marks[1] ? 1 : 0;
		$price = $prices[ $from ] + ( $prices[ $from + 1 ] - $prices[ $from ] ) * ( $grams - $marks[ $from ] ) / ( $marks[ $from + 1 ] - $marks[ $from ] );
		// The hair under a whole dollar is rounding noise, not another dollar.
		return max( $prices[0], ceil( $price - 0.001 ) );
	}

	/** The cheapest bin: one small. */
	public static function from_price( int $print_id ): float {
		return (float) get_post_meta( $print_id, YeffoPrint_Print_Meta::PRICE, true );
	}

	public static function name_price( int $print_id, string $size, string $name ): float {
		$bin = '' !== $name ? self::parse( $size ) : null;
		return $bin && 'swap' === $bin['look'] ? ( self::settings( $print_id )['name'] ?? 0.0 ) * $bin['count'] : 0.0;
	}

	/** This item's prices plus everything its page needs (assets/js/print-bins.js in the theme). */
	public static function page_payload( int $print_id, array $settings ): array {
		return [
			'prices'    => [
				'one' => [ self::from_price( $print_id ), $settings['m'], $settings['l'] ],
				'set' => [ $settings['set_s'], $settings['set_m'], $settings['set_l'] ],
			],
			'two_color' => $settings['two_color'],
			'name'      => $settings['name'],
			'name_max'  => self::NAME_MAX,
			'limits'    => self::LIMITS,
			'step'      => self::STEP,
			'presets'   => self::PRESETS,
			'patterns'  => self::PATTERNS,
			'grams'     => self::GRAMS['swell'],
			'set'       => self::SET,
		];
	}

	/* ---------- The order page's print file ---------- */

	/** What the dashboard needs to build this line's Bambu Studio file (next/vault.js), or null for any other line. */
	public static function order_payload( \WC_Order_Item_Product $item ): ?array {
		$snapshot = json_decode( (string) $item->get_meta( '_yp_print_snapshot', true ), true );
		$size     = is_array( $snapshot ) && ! empty( $snapshot['bins'] ) ? (string) ( $snapshot['size'] ?? '' ) : '';
		$bin      = self::parse( $size );
		if ( ! $bin ) {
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
		return array_merge( $bin, [
			'size'   => $size,
			'name'   => (string) ( $snapshot['front_text'] ?? '' ),
			'colors' => $colors,
		] );
	}

	/* ---------- One-time setup ---------- */

	/**
	 * Puts the bins on sale the first time a version that has them runs (Jeff,
	 * 2026-12-29: "Launch the stacking bins too"). Runs once: after that the
	 * item is Jeff's to edit under Catalog > 3D Prints.
	 */
	public function maybe_setup(): void {
		YeffoPrint_Print_Vault::create_once( self::SETUP_OPTION, [
			'title'       => 'Custom Stacking Bins',
			'slug'        => 'stacking-bins',
			'status'      => 'publish',
			'price'       => 18,
			'meta'        => [ self::META => [ 'm' => 24, 'l' => 36, 'set_s' => 45, 'set_m' => 60, 'set_l' => 90, 'two_color' => 6, 'name' => 3 ] ],
			'addons'      => [ 'area' => 'lid', 'text' => false, 'image' => false ],
			'plates'      => [],
			'parts'       => self::PARTS,
			'photo_alt'   => 'Three 3D printed stacking bins with patterned sides, full of small parts',
			'description' => "Open-front bins that stack, made to the size of your shelf. Set the width, depth and height, then pick the pattern for the sides.\n\nGet them in one color, or as a two-color bin with side panels that drop into the frame, with a name on the sides if you like. A ridge on the rim sits in a groove under the bin above, so a stack doesn't slide apart. The front lip is flat for a label.\n\nBins stack on bins of the same look, width and depth. What you see inside isn't included.",
		] );
	}
}
