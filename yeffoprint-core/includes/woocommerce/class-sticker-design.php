<?php
/**
 * The Sticker Designer's own choices on a Custom Stickers line, beyond
 * the type/shape/size/material/quantity every sticker already has:
 * border width, rounded-corner amount, "remove white background",
 * "print white under my art" (clear vinyl), the finished cut size the
 * live preview measured, and the preview picture itself (a PNG of the
 * sticker with its cut line, uploaded through the same
 * /custom-orders/uploads endpoint as the artwork).
 *
 * Stored as one array on the cart item (YeffoPrint_Cart_Item_Keys::
 * STICKER_DESIGN), on the yp_custom_order (YeffoPrint_Custom_Order_Meta::
 * STICKER_DESIGN, JSON) and on the order line (_yp_sticker_design, JSON,
 * plus readable rows), so production sees exactly what the customer saw.
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Sticker_Design {

	/** Order line item meta: the sanitized design array, JSON. */
	public const ITEM_META = '_yp_sticker_design';

	/** Order line item meta: the preview PNG's attachment id. */
	public const ITEM_PREVIEW_META = '_yp_sticker_preview_id';

	public const MAX_BORDER_IN = 0.5;

	/** Option: white ink is loaded in the printer (Pricing > Sticker Pricing). Off by default: Jeff has none (2026-12-21). */
	public const WHITE_INK_OPTION = 'yeffoprint_white_ink';

	/** Whether "Print white under my art" can be offered on clear vinyl. */
	public static function white_ink(): bool {
		return (bool) get_option( self::WHITE_INK_OPTION, false );
	}

	/**
	 * Only known keys, clamped to sane ranges. Returns [] when nothing
	 * was sent (an older form, the admin's Create Order, a reorder link).
	 *
	 * @param mixed $raw
	 */
	public static function sanitize( $raw ): array {
		if ( ! is_array( $raw ) || ! $raw ) {
			return [];
		}

		$clamp = static function ( $value, float $min, float $max ): float {
			return round( min( $max, max( $min, (float) $value ) ), 4 );
		};

		$design = [
			'border_in'      => $clamp( $raw['border_in'] ?? 0, 0, self::MAX_BORDER_IN ),
			'corner_pct'     => (int) $clamp( $raw['corner_pct'] ?? 0, 0, 50 ),
			'remove_bg'      => ! empty( $raw['remove_bg'] ),
			'white_underlay' => ! empty( $raw['white_underlay'] ) && self::white_ink(),
			// Custom sizes and car decals go up to 48" on the long side.
			'width_in'       => $clamp( $raw['width_in'] ?? 0, 0, 48 ),
			'height_in'      => $clamp( $raw['height_in'] ?? 0, 0, 48 ),
			'preview_id'     => 0,
			// Printed from the Enhance copy; the customer's original is the second upload.
			'enhanced'       => ! empty( $raw['enhanced'] ),
		];

		// Text added in the designer; the printed art already includes it.
		$text = is_array( $raw['text'] ?? null ) ? $raw['text'] : [];
		$lines = trim( implode( "\n", array_slice( array_filter( array_map( 'trim', explode( "\n", sanitize_textarea_field( (string) ( $text['lines'] ?? '' ) ) ) ) ), 0, 3 ) ) );
		if ( '' !== $lines ) {
			$design['text'] = [
				'lines'   => mb_substr( $lines, 0, 120 ),
				'font'    => in_array( $text['font'] ?? '', array_keys( self::TEXT_FONTS ), true ) ? $text['font'] : 'serif',
				'color'   => sanitize_hex_color( (string) ( $text['color'] ?? '' ) ) ?: '#14131A',
				'style'   => 'curved' === ( $text['style'] ?? '' ) ? 'curved' : 'straight',
				'outline' => ! empty( $text['outline'] ),
				'place'   => in_array( $text['place'] ?? '', [ 'below', 'above', 'over' ], true ) ? $text['place'] : 'below',
				'size'    => (int) $clamp( $text['size'] ?? 22, 8, 60 ),
			];
		}

		$preview_id = absint( $raw['preview_id'] ?? 0 );
		if ( self::is_image_id( $preview_id ) ) {
			$design['preview_id'] = $preview_id;
		}

		$cut = self::sanitize_cut( $raw['cut'] ?? null );
		if ( $cut ) {
			$design['cut'] = $cut;
		}

		$sheet = self::sanitize_sheet( $raw['sheet'] ?? null, $clamp );
		if ( $sheet ) {
			$design['sheet'] = $sheet;
		}

		return $design;
	}

	/**
	 * A mixed-design sticker sheet (designer idea C): which sheet size,
	 * each design on it with how many copies, and the sheet layout
	 * picture the designer drew. The sheet's own width/height come from
	 * the Pricing settings (the controller fills them in), never the browser.
	 *
	 * @param mixed $raw
	 */
	private static function sanitize_sheet( $raw, callable $clamp ): array {
		if ( ! is_array( $raw ) ) {
			return [];
		}
		$designs = [];
		$max     = class_exists( 'YeffoPrint_Sticker_Pricing' ) ? YeffoPrint_Sticker_Pricing::SHEET_MAX_DESIGNS : 12;
		foreach ( array_slice( is_array( $raw['designs'] ?? null ) ? $raw['designs'] : [], 0, $max ) as $d ) {
			if ( ! is_array( $d ) ) {
				continue;
			}
			$count = (int) $clamp( $d['count'] ?? 0, 0, 400 );
			if ( ! $count ) {
				continue;
			}
			$uploads = array_values( array_filter( array_map( 'absint', array_slice( is_array( $d['uploads'] ?? null ) ? $d['uploads'] : [], 0, 3 ) ), static function ( $id ) {
				return $id && 'attachment' === get_post_type( $id );
			} ) );
			$preview = absint( $d['preview_id'] ?? 0 );
			$designs[] = [
				'name'       => mb_substr( sanitize_text_field( (string) ( $d['name'] ?? '' ) ), 0, 80 ),
				'count'      => $count,
				'width_in'   => $clamp( $d['width_in'] ?? 0, 0, 18 ),
				'height_in'  => $clamp( $d['height_in'] ?? 0, 0, 18 ),
				'shape'      => class_exists( 'YeffoPrint_Sticker_Pricing' ) && array_key_exists( (string) ( $d['shape'] ?? '' ), YeffoPrint_Sticker_Pricing::SHAPES ) ? (string) $d['shape'] : 'custom',
				'border_in'  => $clamp( $d['border_in'] ?? 0, 0, self::MAX_BORDER_IN ),
				'text'       => mb_substr( sanitize_text_field( str_replace( "\n", ' / ', (string) ( $d['text'] ?? '' ) ) ), 0, 120 ),
				'uploads'    => $uploads,
				'preview_id' => self::is_image_id( $preview ) ? $preview : 0,
			];
		}
		if ( ! $designs ) {
			return [];
		}
		$layout = absint( $raw['layout_id'] ?? 0 );

		return [
			'key'       => sanitize_text_field( (string) ( $raw['key'] ?? '' ) ),
			'width_in'  => 0.0,
			'height_in' => 0.0,
			'per_sheet' => array_sum( array_column( $designs, 'count' ) ),
			'designs'   => $designs,
			'layout_id' => self::is_image_id( $layout ) ? $layout : 0,
		];
	}

	/**
	 * The print file the designer drew for the cut-line PDF
	 * (YeffoPrint_Cut_Pdf): the art with its bleed, the page size, the
	 * finished (trim) box and the cut path traced from the sticker's own
	 * outline, all in inches from the page's top-left corner.
	 *
	 * @param mixed $raw
	 */
	private static function sanitize_cut( $raw ): array {
		if ( ! is_array( $raw ) ) {
			return [];
		}
		$file_id = absint( $raw['file_id'] ?? 0 );
		$page_w  = (float) ( $raw['page_w'] ?? 0 );
		$page_h  = (float) ( $raw['page_h'] ?? 0 );
		$trim    = array_map( 'floatval', array_slice( is_array( $raw['trim'] ?? null ) ? $raw['trim'] : [], 0, 4 ) );
		$paths   = (string) ( $raw['paths'] ?? '' );
		if ( ! self::is_image_id( $file_id ) || $page_w <= 0 || $page_h <= 0 || $page_w > 50 || $page_h > 50 || 4 !== count( $trim ) ) {
			return [];
		}
		if ( ! class_exists( 'YeffoPrint_Cut_Pdf' ) || ! YeffoPrint_Cut_Pdf::parse_paths( $paths ) ) {
			return [];
		}
		return [
			'file_id' => $file_id,
			'page_w'  => round( $page_w, 4 ),
			'page_h'  => round( $page_h, 4 ),
			'trim'    => array_map( static function ( $v ) { return round( $v, 4 ); }, $trim ),
			'paths'   => $paths,
		];
	}

	private static function is_image_id( int $id ): bool {
		return $id && 'attachment' === get_post_type( $id ) && wp_attachment_is_image( $id );
	}

	/** Stickers on one sheet, or 0 when the design isn't a sheet. */
	public static function per_sheet( array $design ): int {
		return (int) ( $design['sheet']['per_sheet'] ?? 0 );
	}

	/** The Sticker Designer's text fonts (custom-sticker-form.js FONTS). */
	public const TEXT_FONTS = [
		'serif'  => 'Serif bold (Fraunces)',
		'clean'  => 'Clean (Inter)',
		'script' => 'Script (Pacifico)',
		'block'  => 'Block (Anton)',
		'type'   => 'Type (Courier Prime)',
	];

	/** "1/8″" for the common steps, else "0.15″". */
	public static function inches_label( float $inches ): string {
		$fractions = [
			'0'      => __( 'None', 'yeffoprint-core' ),
			'0.0313' => '1/32″',
			'0.0625' => '1/16″',
			'0.125'  => '1/8″',
			'0.1875' => '3/16″',
			'0.25'   => '1/4″',
			'0.375'  => '3/8″',
			'0.5'    => '1/2″',
		];
		foreach ( $fractions as $value => $label ) {
			if ( abs( (float) $value - $inches ) < 0.004 ) {
				return $label;
			}
		}

		return rtrim( rtrim( number_format( $inches, 2 ), '0' ), '.' ) . '″';
	}

	public static function size_label( float $width, float $height ): string {
		$fmt = static function ( float $v ): string {
			return rtrim( rtrim( number_format( $v, 2 ), '0' ), '.' );
		};
		return $fmt( $width ) . '″ × ' . $fmt( $height ) . '″';
	}

	/**
	 * Readable rows for the cart, checkout, emails and the order screen.
	 *
	 * @return array<int,array{key:string,value:string}>
	 */
	public static function display_rows( array $design, string $shape, int $material_id ): array {
		if ( ! $design ) {
			return [];
		}

		$rows = [];
		if ( ! empty( $design['sheet']['designs'] ) ) {
			$sheet  = $design['sheet'];
			$rows[] = [
				'key'   => __( 'Sheet', 'yeffoprint-core' ),
				/* translators: 1: sheet size, 2: stickers per sheet, 3: number of designs */
				'value' => sprintf( __( '%1$s · %2$d stickers per sheet · %3$d designs', 'yeffoprint-core' ), self::size_label( (float) $sheet['width_in'], (float) $sheet['height_in'] ), (int) $sheet['per_sheet'], count( $sheet['designs'] ) ),
			];
			$shapes = class_exists( 'YeffoPrint_Sticker_Pricing' ) ? YeffoPrint_Sticker_Pricing::SHAPES : [];
			foreach ( $sheet['designs'] as $i => $d ) {
				$rows[] = [
					/* translators: %d: design number on the sheet */
					'key'   => sprintf( __( 'Sheet design %d', 'yeffoprint-core' ), $i + 1 ),
					'value' => trim( ( '' !== $d['name'] ? $d['name'] . ' · ' : '' ) . '×' . (int) $d['count'] . ' · ' . self::size_label( (float) $d['width_in'], (float) $d['height_in'] ) . ' · ' . ( $shapes[ $d['shape'] ] ?? $d['shape'] ) . ' · ' . __( 'border', 'yeffoprint-core' ) . ' ' . self::inches_label( (float) $d['border_in'] ) . ( '' !== $d['text'] ? ' · “' . $d['text'] . '”' : '' ) ),
				];
			}
			if ( $material_id && self::is_clear( $material_id ) ) {
				$rows[] = [
					'key'   => __( 'White under art', 'yeffoprint-core' ),
					'value' => ! empty( $design['white_underlay'] ) ? __( 'Yes', 'yeffoprint-core' ) : __( 'No (see-through)', 'yeffoprint-core' ),
				];
			}
			return $rows;
		}
		if ( ! empty( $design['width_in'] ) && ! empty( $design['height_in'] ) ) {
			$rows[] = [ 'key' => __( 'Cut size', 'yeffoprint-core' ), 'value' => self::size_label( (float) $design['width_in'], (float) $design['height_in'] ) ];
		}
		$rows[] = [ 'key' => __( 'Border', 'yeffoprint-core' ), 'value' => self::inches_label( (float) $design['border_in'] ) ];
		if ( 'rounded_square' === $shape ) {
			$rows[] = [ 'key' => __( 'Corners', 'yeffoprint-core' ), 'value' => (int) $design['corner_pct'] . '%' ];
		}
		if ( ! empty( $design['text']['lines'] ) ) {
			$t      = $design['text'];
			$rows[] = [
				'key'   => __( 'Text', 'yeffoprint-core' ),
				'value' => '“' . str_replace( "\n", ' / ', $t['lines'] ) . '” · ' . ( self::TEXT_FONTS[ $t['font'] ] ?? $t['font'] ) . ' · ' . $t['color'] . ( 'curved' === $t['style'] ? ' · curved' : '' ) . ( $t['outline'] ? ' · outline' : '' ),
			];
		}
		if ( ! empty( $design['enhanced'] ) ) {
			$rows[] = [ 'key' => __( 'Artwork', 'yeffoprint-core' ), 'value' => __( 'Enhanced for print (original also attached)', 'yeffoprint-core' ) ];
		}
		if ( ! empty( $design['remove_bg'] ) ) {
			$rows[] = [ 'key' => __( 'Background', 'yeffoprint-core' ), 'value' => __( 'White background removed', 'yeffoprint-core' ) ];
		}
		if ( $material_id && self::is_clear( $material_id ) ) {
			$rows[] = [
				'key'   => __( 'White under art', 'yeffoprint-core' ),
				'value' => ! empty( $design['white_underlay'] ) ? __( 'Yes', 'yeffoprint-core' ) : __( 'No (see-through)', 'yeffoprint-core' ),
			];
		}

		return $rows;
	}

	public static function preview_url( array $design, string $size = 'full' ): string {
		$id = (int) ( $design['preview_id'] ?? 0 );
		if ( ! $id ) {
			return '';
		}
		$url = 'full' === $size ? wp_get_attachment_url( $id ) : wp_get_attachment_image_url( $id, $size );
		return $url ? (string) $url : '';
	}

	/**
	 * The best picture of what to print for a Custom Stickers order line:
	 * the designer's preview (with cut line) saved on the line, else the
	 * one saved on its sticker request, else the customer's uploaded art
	 * itself (an image, or a PDF WordPress made a thumbnail for). Lines
	 * whose preview upload failed, or orders from before the designer,
	 * showed only a "CS" placeholder in the admin app (direct report).
	 * '' when the line isn't a sticker or nothing can be shown.
	 */
	public static function item_image_url( \WC_Order_Item $item, string $size = 'medium' ): string {
		$url = self::preview_url( self::from_item( $item ), $size );
		if ( $url ) {
			return $url;
		}

		$custom_order_id = (int) $item->get_meta( '_yp_custom_order_id' );
		if ( ! $custom_order_id || 'sticker' !== YeffoPrint_Custom_Order_Meta::get_order_type( $custom_order_id ) ) {
			return '';
		}

		$design = json_decode( (string) get_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::STICKER_DESIGN, true ), true );
		$url    = is_array( $design ) ? self::preview_url( $design, $size ) : '';
		if ( $url ) {
			return $url;
		}

		foreach ( (array) get_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::ARTWORK_UPLOADS, true ) as $upload_id ) {
			$upload_id = (int) $upload_id;
			if ( ! $upload_id ) {
				continue;
			}
			$image = wp_get_attachment_image_url( $upload_id, $size );
			if ( $image ) {
				return (string) $image;
			}
			if ( wp_attachment_is_image( $upload_id ) ) {
				$full = wp_get_attachment_url( $upload_id );
				if ( $full ) {
					return (string) $full;
				}
			}
		}

		return '';
	}

	/**
	 * The customer's uploaded sticker files for an order line, to open or
	 * download at full size from the production view.
	 *
	 * @return array<int, array{url:string, name:string}>
	 */
	public static function item_artwork_files( \WC_Order_Item $item ): array {
		$custom_order_id = (int) $item->get_meta( '_yp_custom_order_id' );
		if ( ! $custom_order_id || 'sticker' !== YeffoPrint_Custom_Order_Meta::get_order_type( $custom_order_id ) ) {
			return [];
		}
		$files = [];
		$pdf   = class_exists( 'YeffoPrint_Cut_Pdf' ) ? YeffoPrint_Cut_Pdf::admin_url( $custom_order_id ) : '';
		if ( $pdf ) {
			$files[] = [ 'url' => $pdf, 'name' => 'Print PDF (cut line).pdf' ];
		}
		foreach ( (array) get_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::ARTWORK_UPLOADS, true ) as $upload_id ) {
			$url = wp_get_attachment_url( (int) $upload_id );
			if ( $url ) {
				$files[] = [ 'url' => (string) $url, 'name' => wp_basename( $url ) ];
			}
		}
		return $files;
	}

	/** The design array saved on an order line, or []. */
	public static function from_item( \WC_Order_Item $item ): array {
		$decoded = json_decode( (string) $item->get_meta( self::ITEM_META, true ), true );
		return is_array( $decoded ) ? $decoded : [];
	}

	public static function is_clear( int $material_id ): bool {
		$material = get_post( $material_id );
		return $material
			&& 'yp_material' === $material->post_type
			&& class_exists( 'YeffoPrint_Commerce_Record_Meta' )
			&& 'clear' === YeffoPrint_Commerce_Record_Meta::swatch_finish( $material );
	}
}
