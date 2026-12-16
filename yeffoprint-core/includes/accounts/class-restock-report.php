<?php
defined( 'ABSPATH' ) || exit;

final class YeffoPrint_Restock_Report {
	public static function menu(): void {
		add_submenu_page( 'yeffoprint', 'Customer retention', 'Customer retention', 'manage_options', 'yp-retention', [ self::class, 'render' ] );
	}

	public static function render(): void {
		if ( ! current_user_can( 'manage_options' ) ) {
			return;
		}
		// Read on demand in small pages. No separate store of names or artwork.
		$page = max( 1, absint( $_GET['paged'] ?? 1 ) );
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
		echo '<div class="wrap"><h1>Customer retention</h1><p>Page totals · ' . count( $query->get_results() ) . ' accounts · up to 100 recent orders per account</p>';
		foreach ( $buckets as $name => $count ) {
			echo '<strong>' . esc_html( "$name · $count" ) . '</strong> &nbsp; ';
		}
		echo '<h2>Last 90 days</h2><p>' . $sent . ' messages sent · ' . $converted . ' matching reorders · ' .
			( $sent ? round( 100 * $converted / $sent, 1 ) . '%' : '—' ) . ' conversion · ' . wp_kses_post( wc_price( $amount ) ) . ' matching sales</p>';
		echo '<p>Completed matching lines within 14 days of a reminder, excluding tax, shipping and refunded orders. Association does not prove the reminder caused the sale.</p>';
		echo '<table class="widefat striped"><thead><tr><th>Customer</th><th>Design</th><th>Estimated reorder</th><th>Timing</th><th>Channel</th></tr></thead><tbody>';
		foreach ( $rows as $row ) {
			echo '<tr><td>' . implode( '</td><td>', array_map( 'esc_html', $row ) ) . '</td></tr>';
		}
		echo '</tbody></table>';
		echo wp_kses_post( paginate_links( [ 'base' => admin_url( 'admin.php?page=yp-retention&paged=%#%' ), 'total' => ceil( $query->get_total() / 15 ), 'current' => $page ] ) );
		echo '</div>';
	}
}
