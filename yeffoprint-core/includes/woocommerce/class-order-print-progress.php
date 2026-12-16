<?php
/**
 * Moves an order along as its labels go to VersaWorks (direct request
 * 2026-12-16: "When I send an order to versaworks can the status of the
 * order move to in production? Then when all parts are sent to
 * versaworks change status to 'preparing for shipment' then when the
 * shipping label is printed it will change to shipped?").
 *
 * Every sheet sent to the print station (Production view, Print runs,
 * Print-ready art card; class-admin-print-queue-controller.php) names
 * the labels on it by their sheet key ("itemId:index" or "art:a1", the
 * keys YeffoPrint_Order_Design_Sheet::sheet() gives). Once the upload is
 * complete, record() saves them on the order (META, key => unix time)
 * and advance() moves the order:
 *
 * - Processing → In Production on the first sheet sent.
 * - In Production → Preparing for Shipment when every label on the
 *   order's sheet has been sent. A holographic order that needs its
 *   24-hour cure goes to Curing instead, which starts its timer.
 *   Stickers, 3D prints and other items that never go through these
 *   sheets can't be tracked here, so an order with any of them stays In
 *   Production until staff move it (Jeff's call, ONLY_WHEN_NOTHING_ELSE).
 * - Shipped still comes from buying the label (class-order-shipment-status.php).
 *
 * Only ever moves forward: an order in any other status (on hold, curing,
 * shipped, a remake on a shipped order...) is left alone.
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Order_Print_Progress {

	/** Order meta: { "itemId:index": unix time it was sent to VersaWorks }. */
	public const META = '_yp_sent_labels';

	/** true: stickers/3D prints/other items keep the order In Production. */
	public const ONLY_WHEN_NOTHING_ELSE = true;

	/** @return array<string,int> */
	public static function sent( \WC_Order $order ): array {
		$sent = json_decode( (string) $order->get_meta( self::META ), true );
		return is_array( $sent ) ? array_map( 'intval', $sent ) : [];
	}

	/** Keys the sheet accepts: "123:0" or "art:a1". */
	public static function clean_keys( $keys ): array {
		$out = [];
		foreach ( (array) $keys as $key ) {
			$key = (string) $key;
			if ( preg_match( '/^(\d+:\d+|art:[a-z0-9]{1,12})$/', $key ) ) {
				$out[ $key ] = true;
			}
		}
		return array_slice( array_keys( $out ), 0, 500 );
	}

	/**
	 * A sheet for this order reached the print station. keys: the labels
	 * on it; empty (an older page) means every label on that material.
	 */
	public static function record( \WC_Order $order, array $keys, string $material ): void {
		$labels = YeffoPrint_Order_Design_Sheet::sheet( $order )['labels'];
		if ( ! $keys ) {
			foreach ( $labels as $label ) {
				if ( strcasecmp( trim( (string) $label['material'] ), trim( $material ) ) === 0 ) {
					$keys[] = (string) $label['key'];
				}
			}
		}

		$sent = self::sent( $order );
		$now  = time();
		foreach ( $keys as $key ) {
			$sent[ $key ] = $now;
		}
		if ( $keys ) {
			$order->update_meta_data( self::META, wp_json_encode( $sent ) );
			$order->save_meta_data();
		}

		self::advance( $order, $material, $labels, $sent );
	}

	/** Labels on the order's sheet not sent yet (keys). */
	public static function unsent( \WC_Order $order ): array {
		$sent = self::sent( $order );
		$left = [];
		foreach ( YeffoPrint_Order_Design_Sheet::sheet( $order )['labels'] as $label ) {
			if ( ! isset( $sent[ $label['key'] ] ) ) {
				$left[] = (string) $label['key'];
			}
		}
		return $left;
	}

	private static function advance( \WC_Order $order, string $material, array $labels, array $sent ): void {
		$status = $order->get_status();
		if ( ! in_array( $status, [ 'processing', YeffoPrint_Order_Production_Status::STATUS ], true ) ) {
			return;
		}

		$what = '' !== trim( $material )
			/* translators: %s: vinyl/material name */
			? sprintf( __( 'the %s sheet', 'yeffoprint-core' ), trim( $material ) )
			: __( 'a print sheet', 'yeffoprint-core' );

		if ( 'processing' === $status ) {
			$order->set_status(
				YeffoPrint_Order_Production_Status::STATUS,
				/* translators: %s: "the Clear Gloss sheet" */
				sprintf( __( 'Sent %s to VersaWorks: moved to In Production.', 'yeffoprint-core' ), $what )
			);
			$order->save();
		}

		if ( ! $labels ) {
			return;
		}
		foreach ( $labels as $label ) {
			if ( ! isset( $sent[ $label['key'] ] ) ) {
				return;
			}
		}
		if ( self::ONLY_WHEN_NOTHING_ELSE && YeffoPrint_Order_Design_Sheet::sheet( $order )['other_items'] ) {
			$order->add_order_note( __( 'Every label is at VersaWorks. The order also has stickers, 3D prints or other items, so it stays In Production until you move it.', 'yeffoprint-core' ) );
			return;
		}

		$cure = class_exists( 'YeffoPrint_Holographic_Vinyl' ) && YeffoPrint_Holographic_Vinyl::needs_cure_day( $order );
		$order->set_status(
			$cure ? YeffoPrint_Order_Curing_Status::STATUS : YeffoPrint_Order_Preparing_Status::STATUS,
			$cure
				? __( 'Every label is at VersaWorks: moved to Curing (holographic, 24 hours before it ships).', 'yeffoprint-core' )
				: __( 'Every label is at VersaWorks: moved to Preparing for Shipment.', 'yeffoprint-core' )
		);
		$order->save();
	}
}
