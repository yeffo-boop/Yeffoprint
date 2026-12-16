<?php
defined( 'ABSPATH' ) || exit;

final class YeffoPrint_Restock_Report {
	public static function register(): void {
		register_rest_route( 'yeffoprint-core/v1', '/admin/next/retention', [
			'methods'             => WP_REST_Server::READABLE,
			'permission_callback' => [ 'YeffoPrint_Rest_Security', 'admin_write' ],
			'callback'            => [ self::class, 'report' ],
			'args'                => [
				'page' => [ 'type' => 'integer', 'minimum' => 1, 'default' => 1 ],
			],
		] );
	}

	public static function report( WP_REST_Request $request ): array {
		$page = (int) $request['page'];
		$query = new WP_User_Query( [
			'number' => 15, 'paged' => $page, 'orderby' => 'ID', 'order' => 'DESC',
			'fields' => [ 'ID', 'display_name' ],
		] );
		$sent = $converted = 0;
		$amount = 0.0;
		$rows = [];
		$buckets = [ 'Next 7 days' => 0, 'Overdue' => 0, 'Lapsed 30+ days' => 0 ];
		foreach ( $query->get_results() as $user ) {
			$seen = [];
			foreach ( YeffoPrint_Restock::plans( (int) $user->ID ) as $d ) {
				$events = array_reverse( $d['p']['events'] ?? [] );
				$credited = [];
				foreach ( $events as $event ) {
					if ( $event < time() - 90 * DAY_IN_SECONDS ) {
						continue;
					}
					$sent++;
					foreach ( array_reverse( $d['history'], true ) as $id => $order ) {
						if ( $order['time'] > $event && $order['time'] <= $event + 14 * DAY_IN_SECONDS ) {
							if ( ! isset( $credited[ $id ] ) ) {
								$converted++;
								$credited[ $id ] = true;
								if ( get_woocommerce_currency() === $order['currency'] ) {
									$amount += $order['total'];
								}
							}
							break;
						}
					}
				}
				if ( ! $d['days'] || $d['pending'] || $d['off'] || $d['skip'] ) {
					continue;
				}
				$gap = ( $d['target'] - time() ) / DAY_IN_SECONDS;
				$bucket = $gap < -30 ? 'Lapsed 30+ days' : ( $gap < 0 ? 'Overdue' : ( $gap <= 7 ? 'Next 7 days' : 'Later' ) );
				if ( isset( $buckets[ $bucket ] ) && empty( $seen[ $bucket ] ) ) {
					$buckets[ $bucket ]++;
					$seen[ $bucket ] = true;
				}
				$rows[] = [ $user->display_name, $d['name'], wp_date( 'M j, Y', $d['target'] ), $bucket, $d['p']['channel'] ?? 'account' ];
			}
		}
		return [
			'page'      => $page,
			'pages'     => max( 1, (int) ceil( $query->get_total() / 15 ) ),
			'accounts'  => count( $query->get_results() ),
			'buckets'   => $buckets,
			'sent'      => $sent,
			'converted' => $converted,
			'sales'     => $amount,
			'currency'  => get_woocommerce_currency(),
			'rows'      => $rows,
		];
	}
}
