<?php
/**
 * Print floor > Filament > Grams per print: what a customizable 3D print
 * (every YeffoVault, the YeffoCaddy, the Outpost, stacking bins) uses with any
 * options, worked out the way an order's own grams are
 * (YeffoPrint_Filament_Orders::part_grams()).
 *
 * The formulas are fits to sliced files. When Bambu Studio says another total,
 * staff type it for one example and SCALE corrects every size of that item.
 * It never changes the shipping weight.
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Print_Estimate {

	/** yp_print meta: worked-out grams times this, 0 or missing = as they are. */
	public const SCALE = '_yp_print_grams_scale';

	/** A correction past these is a mistyped number or another case's file. */
	private const LEAST = 0.6;
	private const MOST  = 1.7;

	public static function scale( int $print_id ): float {
		$scale = (float) get_post_meta( $print_id, self::SCALE, true );
		return $scale >= self::LEAST && $scale <= self::MOST ? $scale : 1.0;
	}

	/** vials | pens | gear | caddy | station | bins | scan | kit, '' for a print with fixed sizes. */
	private static function kind( int $print_id ): string {
		$vault = YeffoPrint_Print_Vault::settings( $print_id );
		return $vault ? $vault['holds'] : ( YeffoPrint_Print_Bins::settings( $print_id ) ? 'bins' : ( YeffoPrint_Print_Scan::settings( $print_id ) ? 'scan' : ( YeffoPrint_Print_Kit::settings( $print_id ) ? 'kit' : '' ) ) );
	}

	/**
	 * What staff can pick for one item, starting at an ordinary example.
	 *
	 * @return array<int,array{key:string,label:string,value:int|float|string,min?:float,max?:float,step?:float,options?:array}>
	 */
	public static function fields( int $print_id ): array {
		$count  = static fn( string $key, string $label, int $value, int $max, int $min = 0 ): array => [ 'key' => $key, 'label' => $label, 'value' => $value, 'min' => $min, 'max' => $max, 'step' => 1 ];
		$choose = static fn( string $key, string $label, array $options ): array => [ 'key' => $key, 'label' => $label, 'value' => $options[0][0], 'options' => $options ];
		$most   = YeffoPrint_Print_Vault::STATION_MOST;
		switch ( self::kind( $print_id ) ) {
			case 'vials':
				return [ $count( 'n3', '3 mL slots', 8, 195 ), $count( 'n10', '10 mL slots', 4, 110 ), $count( 'n30', '30 mL slots', 0, 42 ) ];
			case 'caddy':
				return [ $count( 'n3', '3 mL slots', 6, 99 ), $count( 'n10', '10 mL slots', 2, 99 ), $count( 'n30', '30 mL slots', 0, 99 ), $count( 'wide', 'Wide cups', 1, 9 ), $count( 'narrow', 'Narrow cups', 0, 9 ) ];
			case 'pens':
				return [ $count( 'pens', 'Pens', 2, YeffoPrint_Print_Vault::MAX_PENS, 1 ), $count( 'needles', 'Needles', 18, 27 ), $count( 'pads', 'Alcohol pad pockets', 1, YeffoPrint_Print_Vault::MAX_PADS ) ];
			case 'station':
				return [ $count( 'pens', 'Pens', 4, $most['pens'], 1 ), $count( 'v3', '3 mL vials', 8, $most['v3'] ), $count( 'v10', '10 mL vials', 2, $most['v10'] ), $count( 'needles', 'Needles', 9, $most['needles'] ), $count( 'carts', 'Cartridges', 3, $most['carts'] ), $count( 'pads', 'Alcohol pad slot', 1, $most['pads'] ) ];
			case 'gear':
				$list = static fn( array $of ): array => array_map( static fn( string $key, array $one ): array => [ $key, ucfirst( $one[0] ) ], array_keys( $of ), array_values( $of ) );
				return [ $choose( 'box', 'Box', $list( YeffoPrint_Print_Vault::BOXES ) ), $choose( 'insert', 'Insert', $list( YeffoPrint_Print_Vault::INSERTS ) ) ];
			case 'bins':
				$side = static fn( string $key, string $label, float $value ): array => [ 'key' => $key, 'label' => $label, 'value' => $value, 'min' => YeffoPrint_Print_Bins::LIMITS[ $key ][0], 'max' => YeffoPrint_Print_Bins::LIMITS[ $key ][1], 'step' => YeffoPrint_Print_Bins::STEP ];
				$looks = [];
				foreach ( YeffoPrint_Print_Bins::PATTERNS as $key => $pattern ) {
					$looks[] = [ $key, $pattern[0] ];
				}
				return [
					$choose( 'look', 'Look', [ [ 'swell', 'One color' ], [ 'swap', 'Two colors' ] ] ),
					$choose( 'count', 'How many', [ [ '1', 'One bin' ], [ (string) YeffoPrint_Print_Bins::SET, 'Set of ' . YeffoPrint_Print_Bins::SET ] ] ),
					$side( 'w', 'Wide (in)', 6 ), $side( 'd', 'Deep (in)', 7 ), $side( 'h', 'Tall (in)', 4 ),
					$choose( 'pattern', 'Pattern', $looks ),
				];
			case 'kit':
				$fields = [];
				foreach ( YeffoPrint_Print_Kit::KINDS[ YeffoPrint_Print_Kit::settings( $print_id )['kind'] ]['options'] as $key => [ $title, $choices ] ) {
					$fields[] = $choose( $key, $title, array_map( static fn( array $choice ): array => [ $choice[0], $choice[1] ], $choices ) );
				}
				return $fields;
			case 'scan':
				$kind = YeffoPrint_Print_Scan::settings( $print_id )['kind'];
				if ( 'tap' === $kind ) {
					return [ $choose( 'code', 'On top', [ [ '0', 'Tap only' ], [ '1', 'Tap and scan code' ] ] ) ];
				}
				return [ $choose( 'shape', 'Shape', 'menu' === $kind ? [ [ 'menu', 'Tower' ] ] : array_map( null, array_keys( YeffoPrint_Print_Scan::SHAPES ), array_values( YeffoPrint_Print_Scan::SHAPES ) ) ) ];
		}
		return [];
	}

	/** The size text an order with these picks would carry. */
	private static function size( int $print_id, array $picks ): string {
		$in = [];
		foreach ( self::fields( $print_id ) as $field ) {
			$value = $picks[ $field['key'] ] ?? '';
			$value = is_scalar( $value ) ? sanitize_text_field( (string) $value ) : '';
			if ( isset( $field['options'] ) ) {
				$in[ $field['key'] ] = in_array( $value, array_column( $field['options'], 0 ), true ) ? $value : $field['value'];
			} else {
				$value               = max( 0.0, min( 999.0, (float) $value ) );
				$in[ $field['key'] ] = 1 === $field['step'] ? (int) $value : $value;
			}
		}
		switch ( self::kind( $print_id ) ) {
			case 'vials':
				return YeffoPrint_Print_Vault::size_text( ...array_values( $in ) );
			case 'caddy':
				return YeffoPrint_Print_Vault::caddy_text( ...array_values( $in ) );
			case 'pens':
				return YeffoPrint_Print_Vault::pens_text( ...array_values( $in ) );
			case 'station':
				return YeffoPrint_Print_Vault::station_text( ...array_values( $in ) );
			case 'gear':
				return YeffoPrint_Print_Vault::box_text( $in['box'], $in['insert'] );
			case 'bins':
				return YeffoPrint_Print_Bins::size_text( [ 'count' => (int) $in['count'] ] + $in );
			case 'kit':
				return YeffoPrint_Print_Kit::size_text( YeffoPrint_Print_Kit::settings( $print_id )['kind'], $in );
			case 'scan':
				return YeffoPrint_Print_Scan::size_text( YeffoPrint_Print_Scan::settings( $print_id )['kind'], $in['shape'] ?? '', false, '1' === ( $in['code'] ?? '' ) );
		}
		return '';
	}

	/**
	 * Grams of each color for these picks, without a name or lid art.
	 *
	 * @return array{size:string,parts:array<int,array{name:string,grams:float}>,total:float,scale:float}|\WP_Error
	 */
	public static function estimate( int $print_id, array $picks ) {
		$bins = 'bins' === self::kind( $print_id );
		$size = self::size( $print_id, $picks );
		if ( '' === $size && ! self::kind( $print_id ) ) {
			return new \WP_Error( 'yeffoprint_filament', __( 'That 3D print was not found.', 'yeffoprint-core' ), [ 'status' => 404 ] );
		}
		// An insert that isn't on sale yet still has a weight.
		$gear = YeffoPrint_Print_Vault::parse_box( $size );
		$scan = 'scan' === self::kind( $print_id );
		$size = $bins ? YeffoPrint_Print_Bins::resolve_size( $size ) : ( $gear || $scan || 'kit' === self::kind( $print_id ) ? $size : YeffoPrint_Print_Vault::resolve_size( $print_id, $size ) );
		if ( is_wp_error( $size ) ) {
			return $size;
		}
		$unused = $bins ? YeffoPrint_Print_Bins::unused_parts( $size, '' ) : YeffoPrint_Print_Vault::unused_parts( $size, '' );
		$unused = $scan ? YeffoPrint_Print_Scan::unused_parts( $print_id, $size ) : $unused;
		$slots  = array_values( array_filter( YeffoPrint_Print_Meta::get_slots( $print_id ), static fn( array $slot ): bool => ! in_array( $slot['part'] ?? '', $unused, true ) ) );
		$grams  = YeffoPrint_Filament_Orders::part_grams( $print_id, $size, $slots );
		return [
			'size'  => $size,
			'parts' => array_map( static fn( string $name ): array => [ 'name' => $name, 'grams' => (float) $grams[ $name ] ], array_keys( $grams ) ),
			'total' => round( array_sum( $grams ), 1 ),
			'scale' => self::scale( $print_id ),
		];
	}

	/** Bambu Studio's total for these picks: corrects every size of this item. Blank goes back to the formula. @return true|\WP_Error */
	public static function save_scale( int $print_id, array $picks, $total ) {
		$now = self::estimate( $print_id, $picks );
		if ( is_wp_error( $now ) ) {
			return $now;
		}
		if ( ! is_numeric( $total ) || $total <= 0 ) {
			delete_post_meta( $print_id, self::SCALE );
		} else {
			$scale = (float) $total / ( $now['total'] / $now['scale'] );
			if ( $scale < self::LEAST || $scale > self::MOST ) {
				/* translators: 1: grams typed in, 2: grams worked out */
				return new \WP_Error( 'yeffoprint_filament', sprintf( __( '%1$s g is too far from the %2$s g worked out for these options. Check that the file has the same options and add up every plate.', 'yeffoprint-core' ), round( (float) $total ), round( $now['total'] / $now['scale'] ) ), [ 'status' => 400 ] );
			}
			update_post_meta( $print_id, self::SCALE, round( $scale, 4 ) );
		}
		YeffoPrint_Filament_Orders::changed();
		return true;
	}
}
