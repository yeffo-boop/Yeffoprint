<?php
/**
 * One-time setup for the Vial Box label size (direct request,
 * 2026-11-30: "make that single vial size orderable on the label
 * template page as well").
 *
 * On the first request after deploy it:
 *  - creates a "Vial Box" label Size (0.875" x 2.25", layout 'box'),
 *    priced to match the Vial Box sticker ($0.37 each before tiers);
 *  - saves the bundled tall box SVGs (assets/vial-box-svgs/) as each
 *    template's Vial Box file, unless one is already set;
 *  - adds the size to those templates' compatible sizes.
 *
 * Runs once (option flag). Anything changed afterwards in the admin app
 * (Catalog > Sizes, a template's Vial Box file) is left alone.
 *
 * @package YeffoPrint_Core
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class YeffoPrint_Vial_Box_Setup {

	public const SETUP_OPTION = 'yeffoprint_vial_box_setup_done';

	/** Matches the Vial Box sticker size (yp_sticker_size 920). */
	private const UNIT_PRICE = 0.37;

	/** Bundled file name prefix => live template id. */
	private const TEMPLATES = [
		'apothecary'    => 267,
		'blueprint'     => 265,
		'bold'          => 105,
		'botanica'      => 279,
		'clarity'       => 686,
		'core'          => 684,
		'dark'          => 109,
		'deep-blue'     => 95,
		'evergreen'     => 390,
		'helix'         => 263,
		'labs'          => 87,
		'midnight'      => 375,
		'mineral'       => 261,
		'modern'        => 97,
		'molecular'     => 93,
		'noir'          => 371,
		'prism-glass'   => 373,
		'professional'  => 89,
		'pure'          => 32,
		'rainbow'       => 83,
		'research'      => 91,
		'scientific'    => 85,
		'spectra'       => 688,
		'spectrum-vial' => 259,
	];

	public function __construct() {
		add_action( 'init', [ $this, 'maybe_setup' ], 30 );
	}

	public function maybe_setup(): void {
		if ( get_option( self::SETUP_OPTION ) ) {
			return;
		}
		update_option( self::SETUP_OPTION, 1, true );

		$size_id = self::ensure_size();
		if ( ! $size_id ) {
			return;
		}

		foreach ( self::TEMPLATES as $name => $template_id ) {
			if ( 'yp_template' !== get_post_type( $template_id ) ) {
				continue;
			}

			if ( ! YeffoPrint_Label_Svg::has( $template_id, 'box' ) ) {
				$file = YEFFOPRINT_CORE_PATH . 'assets/vial-box-svgs/' . $name . '-vial-box.svg';
				$raw  = is_readable( $file ) ? (string) file_get_contents( $file ) : ''; // phpcs:ignore WordPress.WP.AlternativeFunctions.file_get_contents_file_get_contents
				if ( '' === $raw || is_wp_error( YeffoPrint_Label_Svg::save( $template_id, $raw, 'box' ) ) ) {
					continue;
				}
			}

			$sizes = array_map( 'absint', (array) get_post_meta( $template_id, YeffoPrint_Template_Meta::COMPATIBLE_SIZES, true ) );
			if ( ! in_array( $size_id, $sizes, true ) ) {
				$sizes[] = $size_id;
				update_post_meta( $template_id, YeffoPrint_Template_Meta::COMPATIBLE_SIZES, array_values( array_filter( $sizes ) ) );
			}
		}
	}

	/** The existing box Size, or a new one. 0 on failure. */
	public static function ensure_size(): int {
		$existing = get_posts( [
			'post_type'      => 'yp_size',
			'post_status'    => [ 'publish', 'draft' ],
			'posts_per_page' => 1,
			'fields'         => 'ids',
			'meta_key'       => YeffoPrint_Commerce_Record_Meta::LAYOUT, // phpcs:ignore WordPress.DB.SlowDBQuery.slow_db_query_meta_key
			'meta_value'     => 'box', // phpcs:ignore WordPress.DB.SlowDBQuery.slow_db_query_meta_value
		] );
		if ( $existing ) {
			return (int) $existing[0];
		}

		$last = get_posts( [
			'post_type'      => 'yp_size',
			'post_status'    => [ 'publish', 'draft' ],
			'posts_per_page' => 1,
			'orderby'        => 'menu_order',
			'order'          => 'DESC',
		] );

		$id = wp_insert_post( [
			'post_type'   => 'yp_size',
			'post_status' => 'publish',
			'post_title'  => 'Vial Box',
			'post_name'   => 'vial-box',
			'menu_order'  => $last ? (int) $last[0]->menu_order + 1 : 99,
		] );
		if ( ! $id || is_wp_error( $id ) ) {
			return 0;
		}

		$base = function_exists( 'yeffoprint_core_base_unit_price' ) ? (float) yeffoprint_core_base_unit_price() : 0.35;
		update_post_meta( $id, YeffoPrint_Commerce_Record_Meta::LAYOUT, 'box' );
		update_post_meta( $id, YeffoPrint_Commerce_Record_Meta::SHAPE, 'rectangle' );
		update_post_meta( $id, YeffoPrint_Commerce_Record_Meta::PRINT_WIDTH_MM, 22.2 );
		update_post_meta( $id, YeffoPrint_Commerce_Record_Meta::PRINT_HEIGHT_MM, 57.2 );
		update_post_meta( $id, YeffoPrint_Commerce_Record_Meta::PRICE_ADJUSTMENT, round( max( 0, self::UNIT_PRICE - $base ), 2 ) );
		update_post_meta( $id, YeffoPrint_Commerce_Record_Meta::FIT_NOTE, 'Fits single 3 mL vial boxes' );

		return (int) $id;
	}
}
