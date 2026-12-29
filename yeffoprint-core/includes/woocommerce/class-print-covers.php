<?php
/**
 * Speaker covers: stands and costumes for a smart speaker (Crystal Ball, The
 * Butler and Polly, for the Echo Dot and the Dot Max).
 *
 * Ordinary 3D Prints items: each speaker is a size, prices, weights and photos
 * are edited in Catalog > 3D Prints. What's special is that every size comes in
 * a fixed shape, so its print file ships with the plugin:
 * assets/print-files/{the size's 3D model}.3mf, whose filament slots 1, 2 and 3
 * are the color choices with the part cover1, cover2 and cover3. The live
 * preview's model has the same three colors (theme assets/models/cases/cover-*,
 * made by docs/speaker-covers/make-ypb.mjs).
 *
 * The order page offers that file with the customer's color for each slot
 * (admin-app/next/vault.js). Any item with such a file and those parts works.
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Print_Covers {

	/**
	 * The printed piece each color belongs to. One for all three: a cover's
	 * signs, faces and wings carry two of its colors in one piece, and the rest
	 * is glued together, so the whole cover is one material.
	 */
	public const PIECES = [ 'cover1' => 'cover', 'cover2' => 'cover', 'cover3' => 'cover' ];

	private const DIR = 'assets/print-files/';

	/** The model key of a size whose print file ships with the plugin, or ''. */
	public static function file_key( int $print_id, string $size ): string {
		$models = YeffoPrint_Print_Meta::sanitize_size_models( get_post_meta( $print_id, YeffoPrint_Print_Meta::SIZE_MODELS, true ) );
		$key    = $models[ '' !== $size ? $size : '*' ] ?? '';
		return '' !== $key && file_exists( YEFFOPRINT_CORE_PATH . self::DIR . $key . '.3mf' ) ? $key : '';
	}

	/** What the order page needs to hand staff this line's print file, or null for any other line. */
	public static function order_payload( \WC_Order_Item_Product $item ): ?array {
		$snapshot = json_decode( (string) $item->get_meta( '_yp_print_snapshot', true ), true );
		$key      = is_array( $snapshot ) ? sanitize_key( (string) ( $snapshot['print_file'] ?? '' ) ) : '';
		$path     = self::DIR . $key . '.3mf';
		if ( '' === $key || ! file_exists( YEFFOPRINT_CORE_PATH . $path ) ) {
			return null;
		}
		$slots = [];
		foreach ( (array) ( $snapshot['colors'] ?? [] ) as $pick ) {
			if ( preg_match( '/^cover(\d)$/', (string) ( $pick['part'] ?? '' ), $m ) ) {
				$slots[] = [
					'slot'     => (int) $m[1],
					'part'     => (string) ( $pick['slot'] ?? '' ),
					'name'     => (string) ( $pick['name'] ?? '' ),
					'hex'      => YeffoPrint_Print_Meta::sanitize_hex( $pick['hex'] ?? '' ),
					'material' => (string) ( $pick['material'] ?? 'PLA' ),
				];
			}
		}
		usort( $slots, static fn( array $a, array $b ): int => $a['slot'] <=> $b['slot'] );
		return [
			'size'  => (string) ( $snapshot['size'] ?? '' ),
			'file'  => $key . '.3mf',
			'url'   => add_query_arg( 'ver', (string) filemtime( YEFFOPRINT_CORE_PATH . $path ), YEFFOPRINT_CORE_URL . $path ),
			'slots' => $slots,
		];
	}
}
