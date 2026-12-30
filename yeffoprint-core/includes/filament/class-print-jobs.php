<?php
/**
 * Print floor › 3D prints: every 3D print to make, order by order, with what
 * each needs to be printed right there (next/print-3d.js, and the station
 * app's 3D Print tab, which opens that screen).
 *
 * An order is listed while it's paid and not shipped. It moves from "to
 * print" to "printed" once Printed was pressed on each of its 3D prints
 * (YeffoPrint_Filament_Orders::PRINTED). A remake is listed until it's
 * marked printed. STARTED only says "it's on a printer now", so nobody
 * starts it twice.
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Print_Jobs {

	/** Order line: unix time staff pressed Started. */
	public const STARTED = '_yp_print_started';

	/** @return array[] oldest order first, express ones before the rest, remakes in between by date. */
	public static function all(): array {
		$jobs   = [];
		$orders = wc_get_orders( [ 'type' => 'shop_order', 'status' => YeffoPrint_Filament_Orders::open_statuses(), 'limit' => -1, 'orderby' => 'date', 'order' => 'ASC' ] );
		foreach ( $orders as $order ) {
			$items  = [];
			$others = 0;
			foreach ( $order->get_items() as $item ) {
				$row = $item instanceof \WC_Order_Item_Product ? self::item( $item ) : null;
				if ( $row && $row['quantity'] ) {
					$items[] = $row;
				} elseif ( ! $row ) {
					++$others;
				}
			}
			if ( $items ) {
				$jobs[] = self::job( $order, $items ) + [ 'others' => $others ];
			}
		}
		$jobs = array_merge( $jobs, self::remakes() );
		usort( $jobs, static fn( array $a, array $b ): int => [ ! $a['express'], $a['at'] ] <=> [ ! $b['express'], $b['at'] ] );
		return $jobs;
	}

	private static function job( \WC_Order $order, array $items ): array {
		$paid = $order->get_date_paid() ?: $order->get_date_created();
		return [
			'order_id' => $order->get_id(),
			'remake'   => '',
			'number'   => (string) $order->get_order_number(),
			'customer' => trim( $order->get_formatted_shipping_full_name() ) ?: ( trim( $order->get_formatted_billing_full_name() ) ?: $order->get_billing_email() ),
			'express'  => YeffoPrint_Express_Order::is_express( $order ),
			'promise'  => YeffoPrint_Production_Time::promise( $order ),
			'status'   => wc_get_order_status_name( $order->get_status() ),
			'note'     => $order->get_customer_note(),
			'at'       => $paid ? $paid->getTimestamp() : 0,
			'items'    => $items,
			'done'     => ! array_filter( $items, static fn( array $i ): bool => '' === $i['printed'] ),
		];
	}

	/** Remakes with a 3D print in them that still have to be made. */
	private static function remakes(): array {
		$jobs   = [];
		$orders = wc_get_orders( [
			'type'         => 'shop_order',
			'limit'        => 100,
			'orderby'      => 'date',
			'order'        => 'DESC',
			'meta_key'     => YeffoPrint_Order_Remakes::META_REMAKES, // phpcs:ignore WordPress.DB.SlowDBQuery
			'meta_compare' => 'EXISTS',
		] );
		foreach ( $orders as $order ) {
			foreach ( YeffoPrint_Order_Remakes::remakes( $order ) as $remake ) {
				if ( 'print' !== ( $remake['status'] ?? '' ) ) {
					continue;
				}
				$items  = [];
				$others = 0;
				foreach ( (array) $remake['items'] as $picked ) {
					$item = preg_match( '/^item:(\d+)$/', (string) $picked['key'], $m ) ? $order->get_item( (int) $m[1] ) : null;
					$row  = $item instanceof \WC_Order_Item_Product ? self::item( $item, (int) $picked['qty'] ) : null;
					if ( $row ) {
						$items[] = $row;
					} else {
						++$others;
					}
				}
				if ( $items ) {
					$jobs[] = array_merge( self::job( $order, $items ), [
						'remake'  => (string) $remake['id'],
						'number'  => YeffoPrint_Order_Remakes::number( $order, $remake ),
						'express' => false,
						'promise' => null,
						'status'  => __( 'Remake', 'yeffoprint-core' ),
						'note'    => (string) ( $remake['note'] ?? '' ),
						'at'      => (int) ( $remake['created'] ?? 0 ),
						'others'  => $others,
						'done'    => false,
					] );
				}
			}
		}
		return $jobs;
	}

	/** One 3D print. $quantity: a remake's own count. Null when the line isn't a 3D print. */
	private static function item( \WC_Order_Item_Product $item, int $quantity = 0 ): ?array {
		$filament = YeffoPrint_Filament_Orders::order_payload( $item );
		$print    = $filament ? json_decode( (string) $item->get_meta( '_yp_print_snapshot', true ), true ) : null;
		if ( ! $filament || ! $print ) {
			return null;
		}
		$ordered = (int) YeffoPrint_Filament_Orders::item_needs( $item )['qty'];
		if ( $quantity ) {
			foreach ( $filament['needs'] as $i => $need ) {
				$filament['needs'][ $i ]['grams'] = $ordered ? round( $need['grams'] * $quantity / $ordered, 1 ) : 0;
			}
		}
		$product = $item->get_product();
		$colors  = [];
		foreach ( (array) ( $print['colors'] ?? [] ) as $pick ) {
			$colors[] = [ 'part' => (string) ( $pick['slot'] ?? '' ), 'name' => (string) ( $pick['name'] ?? '' ) ];
		}
		$color = static fn( string $key ): string => (string) ( $print[ $key ]['name'] ?? '' );
		return [
			'id'         => $item->get_id(),
			'name'       => $item->get_name(),
			'size'       => (string) ( $print['size'] ?? '' ),
			'quantity'   => $quantity ?: $ordered,
			'thumb'      => $product ? ( wp_get_attachment_image_url( $product->get_image_id(), 'medium' ) ?: '' ) : '',
			'colors'     => $colors,
			'plate'      => YeffoPrint_Print_Meta::plate_name( (string) ( $print['plate'] ?? '' ) ),
			'text'       => (string) ( $print['text'] ?? '' ),
			'text_color' => $color( 'text_color' ),
			'image_url'  => (string) ( $print['image_url'] ?? '' ),
			'image_color' => $color( 'image_color' ),
			// These come with a print file (next/vault.js).
			'vault'      => YeffoPrint_Print_Vault::order_payload( $item ),
			'bins'       => YeffoPrint_Print_Bins::order_payload( $item ),
			'scan'       => YeffoPrint_Print_Scan::order_payload( $item ),
			'kit'        => YeffoPrint_Print_Kit::order_payload( $item ),
			'cover'      => YeffoPrint_Print_Covers::order_payload( $item ),
			'needs'      => $filament['needs'],
			'missing'    => $filament['missing'],
			'printed'    => $quantity ? '' : $filament['printed'],
			'started'    => $quantity || ! $item->get_meta( self::STARTED ) ? '' : gmdate( 'c', (int) $item->get_meta( self::STARTED ) ),
		];
	}

	/**
	 * It's on a printer now ($on), or it isn't after all.
	 *
	 * @return true|\WP_Error
	 */
	public static function start( int $order_id, int $item_id, bool $on ) {
		$order = wc_get_order( $order_id );
		$item  = $order instanceof \WC_Order ? $order->get_item( $item_id ) : null;
		if ( ! $item instanceof \WC_Order_Item_Product || $item->get_order_id() !== $order_id || ! $item->get_meta( '_yp_print_snapshot', true ) ) {
			return new \WP_Error( 'yeffoprint_filament', __( 'That 3D print was not found on the order.', 'yeffoprint-core' ), [ 'status' => 404 ] );
		}
		if ( $on ) {
			$item->update_meta_data( self::STARTED, time() );
		} else {
			$item->delete_meta_data( self::STARTED );
		}
		$item->save();
		if ( $on ) {
			YeffoPrint_Order_Print_Progress::print_started( $order, $item->get_name() );
		}
		return true;
	}
}
