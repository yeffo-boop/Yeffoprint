<?php
/**
 * Live "12,400+ labels printed · 85+ customers" counter.
 *
 * Direct request (2026-12-09, after a look at a competitor that shows
 * "100,000+ labels printed · 170+ clients"): "I like ... the live
 * counter." The numbers come from real orders, so they grow on their
 * own:
 *
 * - labels printed: every label and sticker (YeffoPrint_Order_Label_
 *   Count) on orders that have shipped or completed,
 * - orders shipped: those same orders,
 * - customers: different customers (account, or billing email for a
 *   guest) with a paid order in any status from Processing on.
 *
 * Totals are rounded down to a "+" figure (4,321 → 4,300+) so a
 * small change doesn't look like a ticker, and cached for a few hours;
 * any order status change clears the cache.
 *
 * Shown on the homepage grid (patterns/home-grid.php) and under the
 * price on template label pages (blocks/label-configurator/render.php).
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Store_Stats {

	private const CACHE_KEY = 'yeffoprint_store_stats';
	private const CACHE_TTL = 6 * HOUR_IN_SECONDS;
	private const BATCH     = 200;

	/** Paid order statuses (no wc- prefix). */
	private const PAID_STATUSES = [ 'processing', 'in-design', 'in-production', 'curing', 'preparing', 'shipped', 'completed' ];

	/** Statuses whose labels have been printed and sent. */
	private const DONE_STATUSES = [ 'shipped', 'completed' ];

	public function __construct() {
		add_action( 'woocommerce_order_status_changed', [ __CLASS__, 'flush' ] );
	}

	public static function flush(): void {
		delete_transient( self::CACHE_KEY );
	}

	/** @return array{labels:int, orders:int, customers:int} Exact totals. */
	public static function totals(): array {
		$cached = get_transient( self::CACHE_KEY );
		if ( is_array( $cached ) && isset( $cached['labels'], $cached['orders'], $cached['customers'] ) ) {
			return $cached;
		}

		$totals    = [ 'labels' => 0, 'orders' => 0, 'customers' => 0 ];
		$customers = [];

		if ( function_exists( 'wc_get_orders' ) ) {
			$page = 1;
			do {
				$orders = wc_get_orders( [
					'status'   => array_map( static fn( string $s ): string => 'wc-' . $s, self::PAID_STATUSES ),
					'type'     => 'shop_order',
					'limit'    => self::BATCH,
					'page'     => $page,
					'orderby'  => 'ID',
					'order'    => 'ASC',
				] );

				foreach ( $orders as $order ) {
					if ( ! $order instanceof \WC_Order ) {
						continue;
					}

					$who = $order->get_customer_id() ? 'u' . $order->get_customer_id() : strtolower( trim( (string) $order->get_billing_email() ) );
					if ( '' !== $who ) {
						$customers[ $who ] = true;
					}

					if ( in_array( $order->get_status(), self::DONE_STATUSES, true ) ) {
						++$totals['orders'];
						if ( class_exists( 'YeffoPrint_Order_Label_Count' ) ) {
							$count             = YeffoPrint_Order_Label_Count::totals( $order );
							$totals['labels'] += (int) $count['labels'] + (int) $count['stickers'];
						}
					}
				}
				++$page;
			} while ( count( $orders ) === self::BATCH );
		}

		$totals['customers'] = count( $customers );
		set_transient( self::CACHE_KEY, $totals, self::CACHE_TTL );

		return $totals;
	}

	/** 12,437 → 12,000; 4,321 → 4,300; 873 → 850; 89 → 85; under 20 stays as is. */
	public static function round_down( int $n ): int {
		if ( $n < 20 ) {
			return $n;
		}
		if ( $n < 100 ) {
			$step = 5;
		} elseif ( $n < 1000 ) {
			$step = 50;
		} elseif ( $n < 10000 ) {
			$step = 100;
		} else {
			$step = 1000;
		}
		return (int) ( floor( $n / $step ) * $step );
	}

	/** "12,400+" (or the exact number when it's small). */
	public static function figure( int $n ): string {
		$rounded = self::round_down( $n );
		return number_format_i18n( $rounded ) . ( $rounded < $n ? '+' : '' );
	}

	/**
	 * Counter items worth showing, each [ figure, label ]. A number too
	 * small to impress (under 10) is left out.
	 *
	 * @return array<int, array{0:string, 1:string}>
	 */
	public static function items(): array {
		$totals = self::totals();
		$items  = [];

		if ( $totals['labels'] >= 10 ) {
			$items[] = [ self::figure( $totals['labels'] ), __( 'labels & stickers printed', 'yeffoprint-core' ) ];
		}
		if ( $totals['orders'] >= 10 ) {
			$items[] = [ self::figure( $totals['orders'] ), __( 'orders shipped', 'yeffoprint-core' ) ];
		}
		if ( $totals['customers'] >= 10 ) {
			$items[] = [ self::figure( $totals['customers'] ), __( 'happy customers', 'yeffoprint-core' ) ];
		}

		return $items;
	}

	/** One line for an order page: "12,400+ labels & stickers printed for 85+ customers", or ''. */
	public static function line(): string {
		$totals = self::totals();
		if ( $totals['labels'] < 10 ) {
			return '';
		}
		if ( $totals['customers'] < 10 ) {
			/* translators: %s: e.g. "12,400+" */
			return sprintf( __( '%s labels & stickers printed so far', 'yeffoprint-core' ), self::figure( $totals['labels'] ) );
		}
		/* translators: 1: e.g. "12,400+", 2: e.g. "85+" */
		return sprintf( __( '%1$s labels & stickers printed for %2$s customers', 'yeffoprint-core' ), self::figure( $totals['labels'] ), self::figure( $totals['customers'] ) );
	}
}
