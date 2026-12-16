<?php
defined( 'ABSPATH' ) || exit;

/** Rebuild from WooCommerce snapshots so refunds, corrected artwork and account links take effect. */
final class YeffoPrint_Restock_History {
	public static function interval( array $purchases ): int {
		// Newest first. A few recent cycles beat a lifetime average when usage changes.
		$purchases = array_slice( $purchases, 0, 6 );
		$gaps = [];
		for ( $i = 1; $i < count( $purchases ); $i++ ) {
			$gap = ( $purchases[ $i - 1 ]['time'] - $purchases[ $i ]['time'] ) / DAY_IN_SECONDS;
			if ( $gap < 7 || $gap > 180 ) {
				break;
			}
			$gaps[] = $gap;
		}
		if ( count( $gaps ) < 2 ) {
			return 0;
		}
		sort( $gaps );
		$n = count( $gaps );
		$median = ( $gaps[ intdiv( $n, 2 ) ] + $gaps[ intdiv( $n - 1, 2 ) ] ) / 2;
		$consistent = array_filter( $gaps, static fn( $gap ) => abs( $gap - $median ) <= $median * .35 );
		if ( count( $consistent ) < ceil( $n * .66 ) ) {
			return 0;
		}
		$usual = array_column( array_slice( $purchases, 1, $n ), 'qty' );
		sort( $usual );
		$base = ( $usual[ intdiv( $n, 2 ) ] + $usual[ intdiv( $n - 1, 2 ) ] ) / 2;
		return max( 7, (int) round( $median * max( .5, min( 3, $purchases[0]['qty'] / max( 1, $base ) ) ) ) );
	}

	private static function canonical( array $data ): array {
		ksort( $data );
		foreach ( $data as $key => $value ) {
			if ( is_array( $value ) ) {
				$data[ $key ] = self::canonical( $value );
			}
		}
		return $data;
	}

	public static function design( $item, int $uid ): ?array {
		$snapshot = static fn( $name ) => json_decode( (string) $item->get_meta( '_yp_' . $name ), true );
		$id = (int) ( $snapshot( 'template_snapshot' )['id'] ?? 0 );
		$qty = (int) $item->get_meta( '_yp_batch_quantity' );
		$rows = $snapshot( 'variants' );
		if ( ! $uid || ! $id || $qty < 1 || ! is_array( $rows ) || ! $rows ||
			'yp_template' !== get_post_type( $id ) || 'publish' !== get_post_status( $id ) ||
			! YeffoPrint_Customer_Template::can_access( $id, $uid ) ) {
			return null;
		}
		$art = [];
		foreach ( $rows as $row ) {
			if ( ! is_array( $row ) || ! is_array( $row['values'] ?? null ) ) {
				return null;
			}
			unset( $row['quantity'] );
			$art[] = wp_json_encode( self::canonical( $row ) );
		}
		sort( $art );
		$size = $snapshot( 'size_snapshot' );
		$material = $snapshot( 'material_snapshot' );
		$dimensions = [ $item->get_meta( '_yp_custom_width_in' ), $item->get_meta( '_yp_custom_height_in' ) ];
		$finish = $material['name'] ?? $item->get_meta( 'Material' );
		$label = $size['name'] ?? $item->get_meta( 'Size' );
		$key = hash( 'sha256', wp_json_encode( [
			$id, $art, $size['id'] ?? $label, $material['id'] ?? $finish, $dimensions,
		] ) );
		return [
			'key' => $key, 'template' => $id, 'qty' => $qty, 'item' => $item->get_id(),
			'name' => get_the_title( $id ), 'spec' => implode( ' · ', array_filter( [ $label, $finish ] ) ),
			'holo' => false !== stripos( (string) $finish, 'holo' ),
		];
	}

	public static function groups( int $uid ): array {
		if ( ! $uid ) {
			return [];
		}
		$orders = wc_get_orders( [
			'customer_id' => $uid, 'type' => 'shop_order', 'limit' => 100,
			'orderby' => 'date', 'order' => 'DESC',
			'status' => [ 'completed', 'processing', 'shipped', 'in-production', 'curing', 'preparing', 'on-hold', 'pending' ],
		] );
		$groups = [];
		foreach ( $orders as $order ) {
			if ( $uid !== (int) $order->get_customer_id() || $order->get_total_refunded() > 0 || ! $order->get_date_created() ) {
				continue;
			}
			$time = $order->get_date_created()->getTimestamp();
			$oid = $order->get_id();
			foreach ( $order->get_items() as $item ) {
				$d = self::design( $item, $uid );
				if ( ! $d ) {
					continue;
				}
				$key = $d['key'];
				if ( ! $order->has_status( 'completed' ) ) {
					// A newer order in progress suppresses an older reminder without teaching a new interval.
					$groups[ $key ]['pending'] ??= $time;
					continue;
				}
				$groups[ $key ]['design'] ??= $d + [
					'order' => $oid, 'number' => $order->get_order_number(), 'time' => $time,
					'delivered' => ( $order->get_date_completed() ?: $order->get_date_created() )->getTimestamp(),
				];
				$groups[ $key ]['history'][ $oid ] ??= [ 'time' => $time, 'qty' => 0, 'total' => 0, 'currency' => $order->get_currency() ];
				$groups[ $key ]['history'][ $oid ]['qty'] += $d['qty'];
				$groups[ $key ]['history'][ $oid ]['total'] += (float) $item->get_total();
			}
		}
		$result = [];
		foreach ( $groups as $key => $group ) {
			if ( empty( $group['design'] ) ) {
				continue;
			}
			$d = $group['design'];
			$d['qty'] = $group['history'][ $d['order'] ]['qty'];
			$d['history'] = $group['history'];
			$d['interval'] = self::interval( array_values( $group['history'] ) );
			$d['pending'] = ( $group['pending'] ?? 0 ) >= $d['time'];
			$result[ $key ] = $d;
		}
		return $result;
	}
}
