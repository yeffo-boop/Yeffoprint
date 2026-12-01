<?php
/**
 * The authoritative pricing formula for Custom Stickers.
 *
 * A deliberately separate engine from YeffoPrint_Pricing_Rule, not a
 * reuse of its calculate() — that formula's "base" is a single global
 * $0.35/label constant with material/size as small adjustments on top;
 * a sticker's Size *tier* price (YeffoPrint_Sticker_Size_Meta::PRICE)
 * is itself the base, an order of magnitude different economics.
 * Reusing the label formula literally would silently add $0.35 onto
 * every sticker or misapply the label bulk-discount thresholds to a
 * completely different product line. Same shape/principles as the
 * label formula on purpose (base − discount, then adjustments added on
 * top, × quantity; server-authoritative; admin-configurable tiers) —
 * see docs/ARCHITECTURE.md §9 for the full reasoning.
 *
 * All the admin-configurable knobs here live on the same "one active"
 * yp_pricing_rule post the label pricing already uses (one Pricing
 * Rules screen for the whole site, not a second CPT) rather than
 * duplicating YeffoPrint_Pricing_Rule::get_active_rule_id()'s
 * single-active-record logic.
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Sticker_Pricing {

	public const META_CUSTOM_RATE_PER_SQ_IN = '_yp_sticker_custom_rate_per_sq_in';
	public const META_TYPE_ADJUSTMENTS      = '_yp_sticker_type_adjustments';
	public const META_SHAPE_ADJUSTMENTS     = '_yp_sticker_shape_adjustments';
	public const META_TIERS                 = '_yp_sticker_bulk_discount_tiers';
	public const META_CUSTOM_BASE           = '_yp_sticker_custom_base_per_sticker';
	public const META_CUSTOM_MIN_AREA       = '_yp_sticker_custom_min_area_sq_in';
	public const META_MIN_QUANTITY          = '_yp_sticker_min_quantity';
	public const META_SHEET_SIZES           = '_yp_sticker_sheet_sizes';
	public const META_SHEET_MULTIPLIER      = '_yp_sticker_sheet_multiplier';

	/*
	 * Mixed-design sticker sheets (designer idea C, Jeff approved
	 * 2026-11-30): priced per sheet, not per sticker. One sheet costs
	 * what one custom sticker of the sheet's size would, × 1.25 for the
	 * kiss-cutting and weeding: 4x6 $1.84, 5.5x8.5 $3.40, 8.5x11 $6.61.
	 * Bulk tiers apply (counting every sticker on the sheets), the
	 * material add-on is charged once per sheet, and there is no
	 * minimum: one sheet is fine.
	 */
	private const DEFAULT_SHEET_SIZES      = [ [ 4.0, 6.0 ], [ 5.5, 8.5 ], [ 8.5, 11.0 ] ];
	private const DEFAULT_SHEET_MULTIPLIER = 1.25;
	public const SHEET_MARGIN_IN           = 0.25;
	public const SHEET_GAP_IN              = 0.15;
	public const SHEET_MAX_DESIGNS         = 12;

	/**
	 * Custom-size limits, in inches (Jeff, 2026-11-29): the roll is
	 * about 20" wide and the printer needs an inch each side, so the
	 * short side tops out at 18". The long side runs along the roll;
	 * 48" is a practical cap, not a printer limit.
	 */
	public const CUSTOM_MIN_SIDE_IN   = 0.5;
	public const CUSTOM_MAX_SHORT_IN  = 18.0;
	public const CUSTOM_MAX_LONG_IN   = 48.0;

	public const TYPES = [
		'sheet'    => 'Sticker Sheet',
		'die_cut'  => 'Die-Cut',
		// Cut through the vinyl only; the backing stays a rectangle
		// around each sticker (Sticker Designer, 2026-11-24).
		'kiss_cut' => 'Kiss-Cut',
	];

	public const SHAPES = [
		'square'         => 'Square',
		'rounded_square' => 'Square (rounded corners)',
		'circle'         => 'Circle',
		'custom'         => 'Custom shape (contour-cut to artwork)',
		'oval'           => 'Oval',
	];

	/*
	 * Custom size = base + rate × max(width × height, min area), the
	 * fixed-plus-area shape the big sticker shops use. $0.15 + $0.055
	 * reproduces the 2" ($0.37) and 3" ($0.65) presets exactly; billing
	 * at least 4 sq in keeps tiny stickers from undercutting vial labels
	 * ($0.35). Research doc 2026-11-30, Jeff approved 2026-11-29.
	 */
	private const DEFAULT_CUSTOM_BASE           = 0.15;
	private const DEFAULT_CUSTOM_RATE_PER_SQ_IN = 0.055;
	private const DEFAULT_CUSTOM_MIN_AREA       = 4.0;
	private const DEFAULT_MIN_QUANTITY          = 10;
	// The first version's default rate. It was never right for stickers
	// (a 3" × 3" came to $6.75) and no custom size was ever published,
	// so a stored 0.75 from before the base fee existed is read as unset.
	private const OLD_DEFAULT_RATE = 0.75;

	/** @return array<string,float> Keyed by TYPES, always fully populated even if never saved. */
	public static function get_type_adjustments(): array {
		return self::get_adjustment_map( self::META_TYPE_ADJUSTMENTS, self::TYPES );
	}

	/** @return array<string,float> Keyed by SHAPES, always fully populated even if never saved. */
	public static function get_shape_adjustments(): array {
		$defaults = array_fill_keys( array_keys( self::SHAPES ), 0.0 );
		// A sensible out-of-the-box default so "Custom" isn't accidentally
		// free the first time this ever prices an order — still just a
		// starting point, fully editable from the Pricing Rules screen.
		$defaults['custom'] = 0.75;

		return self::get_adjustment_map( self::META_SHAPE_ADJUSTMENTS, self::SHAPES, $defaults );
	}

	public static function get_custom_rate_per_sq_in(): float {
		$rule_id = YeffoPrint_Pricing_Rule::get_active_rule_id();
		$value   = $rule_id ? get_post_meta( $rule_id, self::META_CUSTOM_RATE_PER_SQ_IN, true ) : '';
		$base    = $rule_id ? get_post_meta( $rule_id, self::META_CUSTOM_BASE, true ) : '';

		if ( '' === $value || ( '' === $base && abs( (float) $value - self::OLD_DEFAULT_RATE ) < 0.0001 ) ) {
			return self::DEFAULT_CUSTOM_RATE_PER_SQ_IN;
		}

		return (float) $value;
	}

	/** Fixed part of a custom-size sticker's price, per sticker. */
	public static function get_custom_base(): float {
		return self::get_number_meta( self::META_CUSTOM_BASE, self::DEFAULT_CUSTOM_BASE );
	}

	/** Smallest area a custom size is billed at, in sq in (4 = 2" × 2"). */
	public static function get_custom_min_area(): float {
		return self::get_number_meta( self::META_CUSTOM_MIN_AREA, self::DEFAULT_CUSTOM_MIN_AREA );
	}

	/** Fewest stickers per design a customer can order. */
	public static function get_min_quantity(): int {
		return max( 1, (int) self::get_number_meta( self::META_MIN_QUANTITY, self::DEFAULT_MIN_QUANTITY ) );
	}

	public static function get_sheet_multiplier(): float {
		return max( 0, self::get_number_meta( self::META_SHEET_MULTIPLIER, self::DEFAULT_SHEET_MULTIPLIER ) );
	}

	/** @return array<int, array{key:string, width_in:float, height_in:float, price:float}> Smallest first. */
	public static function get_sheet_sizes(): array {
		$rule_id = YeffoPrint_Pricing_Rule::get_active_rule_id();
		$stored  = $rule_id ? get_post_meta( $rule_id, self::META_SHEET_SIZES, true ) : '';
		$decoded = is_string( $stored ) && '' !== $stored ? json_decode( $stored, true ) : null;
		$pairs   = is_array( $decoded ) && $decoded ? $decoded : self::DEFAULT_SHEET_SIZES;

		$sizes = [];
		foreach ( $pairs as $pair ) {
			$w = (float) ( $pair[0] ?? 0 );
			$h = (float) ( $pair[1] ?? 0 );
			if ( $w <= 0 || $h <= 0 ) {
				continue;
			}
			$sizes[] = [
				'key'       => self::sheet_key( $w, $h ),
				'width_in'  => $w,
				'height_in' => $h,
				'price'     => self::sheet_price( $w, $h ),
			];
		}
		usort( $sizes, static function ( $a, $b ) {
			return $a['width_in'] * $a['height_in'] <=> $b['width_in'] * $b['height_in'];
		} );

		return $sizes;
	}

	public static function sheet_key( float $width_in, float $height_in ): string {
		return ( 0 + round( $width_in, 2 ) ) . 'x' . ( 0 + round( $height_in, 2 ) );
	}

	public static function find_sheet_size( string $key ): ?array {
		foreach ( self::get_sheet_sizes() as $size ) {
			if ( $size['key'] === $key ) {
				return $size;
			}
		}
		return null;
	}

	/**
	 * One sheet's price before tiers and add-ons: a custom sticker the
	 * size of the sheet (base + rate × area, to the cent) × the sheet
	 * multiplier, to the cent. No smallest-area rule: sheets are big.
	 */
	public static function sheet_price( float $width_in, float $height_in ): float {
		$one = round( self::get_custom_base() + self::get_custom_rate_per_sq_in() * $width_in * $height_in + 1e-9, 2 );
		return round( $one * self::get_sheet_multiplier() + 1e-9, 2 );
	}

	/** Saves the sheet multiplier and sizes (admin app Pricing screen). @param array<int, array{0:float,1:float}> $sizes */
	public static function save_sheet_settings( int $rule_id, float $multiplier, array $sizes ): void {
		$clean = [];
		foreach ( $sizes as $pair ) {
			$w = round( (float) ( $pair[0] ?? $pair['width_in'] ?? 0 ), 2 );
			$h = round( (float) ( $pair[1] ?? $pair['height_in'] ?? 0 ), 2 );
			if ( $w >= 1 && $h >= 1 && max( $w, $h ) <= self::CUSTOM_MAX_LONG_IN && min( $w, $h ) <= self::CUSTOM_MAX_SHORT_IN ) {
				$clean[ self::sheet_key( $w, $h ) ] = [ $w, $h ];
			}
		}
		update_post_meta( $rule_id, self::META_SHEET_MULTIPLIER, max( 0, $multiplier ) );
		update_post_meta( $rule_id, self::META_SHEET_SIZES, wp_json_encode( array_values( $clean ) ) );
	}

	/**
	 * A sticker sheet line: $sheets sheets of the $sheet_key size.
	 * Same breakdown shape as calculate(), so the cart, the order
	 * snapshot and the admin app read it the same way.
	 *
	 * @param int $tier_quantity Stickers counted toward the bulk tiers (every sticker on every sheet).
	 * @return array|\WP_Error
	 */
	public static function calculate_sheet( string $sheet_key, int $material_id, int $sheets, int $tier_quantity ) {
		$size = self::find_sheet_size( $sheet_key );
		if ( ! $size ) {
			return new \WP_Error( 'yeffoprint_invalid_sheet_size', __( 'Please choose a sheet size.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}

		$sheets              = max( 1, $sheets );
		$base                = $size['price'];
		$material_adjustment = self::material_adjustment( $material_id );
		$type_adjustment     = self::get_type_adjustments()['sheet'] ?? 0.0;

		$applied_tier      = null;
		$discount_per_unit = 0.0;
		foreach ( self::get_tiers() as $tier ) {
			if ( $tier_quantity >= $tier['threshold'] ) {
				$applied_tier = $tier;
			}
		}
		if ( $applied_tier ) {
			$discount_per_unit = 'percent' === $applied_tier['type']
				? $base * ( $applied_tier['value'] / 100 )
				// A "fixed resulting price" tier is a price per sticker, which
				// has no meaning for a whole sheet, so only percent tiers
				// discount sheets.
				: 0.0;
		}

		$before = max( 0, $base + $material_adjustment + $type_adjustment );
		$after  = max( 0, max( 0, $base - $discount_per_unit ) + $material_adjustment + $type_adjustment );

		return [
			'size_base_price'            => $base,
			'material_adjustment'        => $material_adjustment,
			'type_adjustment'            => $type_adjustment,
			'shape_adjustment'           => 0.0,
			'unit_price_before_discount' => round( $before, 4 ),
			'discount_per_unit'          => round( $discount_per_unit, 4 ),
			'applied_tier'               => $applied_tier,
			'unit_price_after_discount'  => round( $after, 4 ),
			'quantity'                   => $sheets,
			'tier_quantity'              => $tier_quantity,
			'total'                      => round( $after * $sheets, 2 ),
			'sheet'                      => $size,
		];
	}

	/** Everything the Sticker Designer needs to price a custom size client-side. */
	public static function custom_size_settings(): array {
		return [
			'custom_base_per_sticker' => self::get_custom_base(),
			'custom_rate_per_sq_in'   => self::get_custom_rate_per_sq_in(),
			'custom_min_area_sq_in'   => self::get_custom_min_area(),
			'min_quantity'            => self::get_min_quantity(),
			'custom_min_side_in'      => self::CUSTOM_MIN_SIDE_IN,
			'custom_max_short_in'     => self::CUSTOM_MAX_SHORT_IN,
			'custom_max_long_in'      => self::CUSTOM_MAX_LONG_IN,
			'sheet_multiplier'        => self::get_sheet_multiplier(),
			'sheet_sizes'             => self::get_sheet_sizes(),
			'sheet_margin_in'         => self::SHEET_MARGIN_IN,
			'sheet_gap_in'            => self::SHEET_GAP_IN,
			'sheet_max_designs'       => self::SHEET_MAX_DESIGNS,
		];
	}

	/**
	 * The custom-size base price per sticker, before tiers and add-ons,
	 * rounded to the cent (half up — 0.645 is $0.65, not float's $0.64).
	 */
	public static function custom_size_price( float $width_in, float $height_in ): float {
		$area = max( $width_in * $height_in, self::get_custom_min_area() );
		$raw  = self::get_custom_base() + self::get_custom_rate_per_sq_in() * $area;

		return round( $raw + 1e-9, 2 );
	}

	/** @return true|\WP_Error */
	public static function validate_custom_dimensions( float $width_in, float $height_in ) {
		$short = min( $width_in, $height_in );
		$long  = max( $width_in, $height_in );

		if ( $short < self::CUSTOM_MIN_SIDE_IN ) {
			/* translators: %s: smallest side in inches */
			return new \WP_Error( 'yeffoprint_custom_size_too_small', sprintf( __( 'Custom stickers need to be at least %s" on each side.', 'yeffoprint-core' ), self::CUSTOM_MIN_SIDE_IN ), [ 'status' => 400 ] );
		}
		if ( $short > self::CUSTOM_MAX_SHORT_IN + 0.005 || $long > self::CUSTOM_MAX_LONG_IN + 0.005 ) {
			/* translators: 1: max short side, 2: max long side, in inches */
			return new \WP_Error( 'yeffoprint_custom_size_too_big', sprintf( __( 'Custom stickers can be up to %1$s" on the short side and %2$s" on the long side.', 'yeffoprint-core' ), self::CUSTOM_MAX_SHORT_IN, self::CUSTOM_MAX_LONG_IN ), [ 'status' => 400 ] );
		}

		return true;
	}

	/** Saves the custom-size and minimum settings (admin app Pricing screen). */
	public static function save_custom_size_settings( int $rule_id, float $base, float $rate, float $min_area, int $min_quantity ): void {
		update_post_meta( $rule_id, self::META_CUSTOM_BASE, max( 0, $base ) );
		update_post_meta( $rule_id, self::META_CUSTOM_RATE_PER_SQ_IN, max( 0, $rate ) );
		update_post_meta( $rule_id, self::META_CUSTOM_MIN_AREA, max( 0, $min_area ) );
		update_post_meta( $rule_id, self::META_MIN_QUANTITY, max( 1, $min_quantity ) );
	}

	private static function get_number_meta( string $key, float $default ): float {
		$rule_id = YeffoPrint_Pricing_Rule::get_active_rule_id();
		$value   = $rule_id ? get_post_meta( $rule_id, $key, true ) : '';

		return '' === $value ? $default : (float) $value;
	}

	/** @return array<int, array{threshold:int, type:string, value:float}> */
	public static function get_tiers(): array {
		$rule_id = YeffoPrint_Pricing_Rule::get_active_rule_id();
		$stored  = $rule_id ? get_post_meta( $rule_id, self::META_TIERS, true ) : '';
		$decoded = is_string( $stored ) && '' !== $stored ? json_decode( $stored, true ) : [];
		$tiers   = is_array( $decoded ) ? $decoded : [];

		usort( $tiers, static function ( $a, $b ) {
			return $a['threshold'] <=> $b['threshold'];
		} );

		return $tiers;
	}

	public static function save( int $rule_id, float $custom_rate_per_sq_in, array $type_adjustments, array $shape_adjustments, array $tiers ): void {
		update_post_meta( $rule_id, self::META_CUSTOM_RATE_PER_SQ_IN, max( 0, $custom_rate_per_sq_in ) );
		update_post_meta( $rule_id, self::META_TYPE_ADJUSTMENTS, wp_json_encode( self::sanitize_adjustment_map( $type_adjustments, self::TYPES ) ) );
		update_post_meta( $rule_id, self::META_SHAPE_ADJUSTMENTS, wp_json_encode( self::sanitize_adjustment_map( $shape_adjustments, self::SHAPES ) ) );
		update_post_meta( $rule_id, self::META_TIERS, wp_json_encode( YeffoPrint_Pricing_Rule::sanitize_tiers( $tiers ) ) );
	}

	/**
	 * @param int    $sticker_size_id 0 when pricing the custom tier (use $custom_width_in/$custom_height_in instead).
	 * @param float  $custom_width_in  Ignored unless $sticker_size_id is the custom tier.
	 * @param float  $custom_height_in Ignored unless $sticker_size_id is the custom tier.
	 * @return array{
	 *   size_base_price:float, material_adjustment:float, type_adjustment:float,
	 *   shape_adjustment:float, unit_price_before_discount:float, discount_per_unit:float,
	 *   applied_tier:?array, unit_price_after_discount:float, quantity:int,
	 *   tier_quantity:int, total:float
	 * }|\WP_Error
	 */
	public static function calculate(
		int $sticker_size_id,
		float $custom_width_in,
		float $custom_height_in,
		int $material_id,
		string $sticker_type,
		string $shape,
		int $quantity,
		?int $tier_quantity = null,
		?array $tiers = null
	) {
		$size_base = self::resolve_size_base_price( $sticker_size_id, $custom_width_in, $custom_height_in );
		if ( is_wp_error( $size_base ) ) {
			return $size_base;
		}

		return self::breakdown_from_base( (float) $size_base, $material_id, $sticker_type, $shape, $quantity, $tier_quantity, $tiers );
	}

	/**
	 * The custom-size formula with its own minimum area, for small stickers
	 * that shouldn't be charged as 4 sq in (vial-cap stickers on
	 * /sticker-packs/, see YeffoPrint_Sticker_Packs::COLLECTIONS 'min_area').
	 * Same breakdown shape as calculate().
	 */
	public static function calculate_small( float $width_in, float $height_in, float $min_area, int $material_id, string $sticker_type, string $shape, int $quantity, ?int $tier_quantity = null ): array {
		$area = max( $width_in * $height_in, max( 0.0, $min_area ) );
		$base = round( self::get_custom_base() + self::get_custom_rate_per_sq_in() * $area + 1e-9, 2 );
		return self::breakdown_from_base( $base, $material_id, $sticker_type, $shape, $quantity, $tier_quantity );
	}

	/** @param array|null $tiers Bulk tiers to use instead of the sticker ones (food labels have their own). */
	private static function breakdown_from_base( float $size_base, int $material_id, string $sticker_type, string $shape, int $quantity, ?int $tier_quantity, ?array $tiers = null ): array {
		$quantity      = max( 1, $quantity );
		$tier_quantity = max( $quantity, $tier_quantity ?? $quantity );

		$material_adjustment = self::material_adjustment( $material_id );
		$type_adjustments    = self::get_type_adjustments();
		$shape_adjustments   = self::get_shape_adjustments();
		$type_adjustment     = $type_adjustments[ $sticker_type ] ?? 0.0;
		$shape_adjustment    = $shape_adjustments[ $shape ] ?? 0.0;

		$unit_price_before_discount = max( 0, $size_base + $material_adjustment + $type_adjustment + $shape_adjustment );

		$applied_tier      = null;
		$discount_per_unit = 0.0;

		foreach ( $tiers ?? self::get_tiers() as $tier ) {
			if ( $tier_quantity >= $tier['threshold'] ) {
				$applied_tier = $tier;
			}
		}

		if ( $applied_tier ) {
			// Same rule as the label formula: the discount only ever
			// reduces the size tier's own base price — material/type/
			// shape upcharges are added back on afterward at full price,
			// never themselves discounted.
			if ( 'percent' === $applied_tier['type'] ) {
				$discount_per_unit = $size_base * ( $applied_tier['value'] / 100 );
			} else {
				$discount_per_unit = max( 0, $size_base - $applied_tier['value'] );
			}
		}

		$discounted_base           = max( 0, $size_base - $discount_per_unit );
		$unit_price_after_discount = max( 0, $discounted_base + $material_adjustment + $type_adjustment + $shape_adjustment );

		return [
			'size_base_price'            => $size_base,
			'material_adjustment'        => $material_adjustment,
			'type_adjustment'            => $type_adjustment,
			'shape_adjustment'           => $shape_adjustment,
			'unit_price_before_discount' => round( $unit_price_before_discount, 4 ),
			'discount_per_unit'          => round( $discount_per_unit, 4 ),
			'applied_tier'               => $applied_tier,
			'unit_price_after_discount'  => round( $unit_price_after_discount, 4 ),
			'quantity'                   => $quantity,
			'tier_quantity'              => $tier_quantity,
			'total'                      => round( $unit_price_after_discount * $quantity, 2 ),
		];
	}

	/** @return float|\WP_Error */
	public static function resolve_size_base_price( int $sticker_size_id, float $custom_width_in, float $custom_height_in ) {
		$post = get_post( $sticker_size_id );
		if ( ! $post || 'yp_sticker_size' !== $post->post_type || 'publish' !== $post->post_status ) {
			return new \WP_Error( 'yeffoprint_invalid_sticker_size', __( 'Please choose a valid sticker size.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}

		$is_custom = (bool) get_post_meta( $sticker_size_id, YeffoPrint_Sticker_Size_Meta::IS_CUSTOM, true );

		if ( ! $is_custom ) {
			return (float) get_post_meta( $sticker_size_id, YeffoPrint_Sticker_Size_Meta::PRICE, true );
		}

		if ( $custom_width_in <= 0 || $custom_height_in <= 0 ) {
			return new \WP_Error( 'yeffoprint_invalid_custom_dimensions', __( 'Please enter a width and height for a custom-size sticker.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}

		$valid = self::validate_custom_dimensions( $custom_width_in, $custom_height_in );
		if ( is_wp_error( $valid ) ) {
			return $valid;
		}

		return self::custom_size_price( $custom_width_in, $custom_height_in );
	}

	private static function material_adjustment( int $material_id ): float {
		if ( ! $material_id ) {
			return 0.0;
		}

		$post = get_post( $material_id );
		if ( ! $post || 'yp_material' !== $post->post_type ) {
			return 0.0;
		}

		return (float) get_post_meta( $material_id, YeffoPrint_Commerce_Record_Meta::PRICE_ADJUSTMENT, true );
	}

	/** @param array<string,string> $labels */
	private static function get_adjustment_map( string $meta_key, array $labels, ?array $defaults = null ): array {
		$rule_id = YeffoPrint_Pricing_Rule::get_active_rule_id();
		$stored  = $rule_id ? get_post_meta( $rule_id, $meta_key, true ) : '';
		$decoded = is_string( $stored ) && '' !== $stored ? json_decode( $stored, true ) : null;

		$defaults = $defaults ?? array_fill_keys( array_keys( $labels ), 0.0 );

		if ( ! is_array( $decoded ) ) {
			return $defaults;
		}

		$result = [];
		foreach ( array_keys( $labels ) as $key ) {
			$result[ $key ] = isset( $decoded[ $key ] ) ? (float) $decoded[ $key ] : $defaults[ $key ];
		}

		return $result;
	}

	/** @param array<string,string> $labels */
	private static function sanitize_adjustment_map( array $raw, array $labels ): array {
		$result = [];
		foreach ( array_keys( $labels ) as $key ) {
			$result[ $key ] = isset( $raw[ $key ] ) ? (float) $raw[ $key ] : 0.0;
		}

		return $result;
	}
}
