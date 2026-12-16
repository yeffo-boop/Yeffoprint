<?php
/**
 * "Preparing for Shipment" order status between In Production / Curing
 * and Shipped (direct request 2026-12-16: "when all parts are sent to
 * versaworks change status to 'preparing for shipment' then when the
 * shipping label is printed it will change to shipped").
 *
 * class-order-print-progress.php moves an order here once every label
 * on it has gone to VersaWorks; staff can also pick it on the order
 * page. Buying a shipping label still moves it on to Shipped
 * (class-order-shipment-status.php). The slug stays short because
 * WooCommerce keeps post statuses in a 20-character column ("wc-" + slug).
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Order_Preparing_Status {

	public const STATUS = 'preparing';

	public function __construct() {
		add_action( 'init', [ $this, 'register_status' ] );
		// After Curing (9), before Shipped (10) so Shipped lands after this.
		add_filter( 'wc_order_statuses', [ $this, 'add_to_status_list' ], 9 );
	}

	public static function label(): string {
		return _x( 'Preparing for Shipment', 'Order status', 'yeffoprint-core' );
	}

	public function register_status(): void {
		register_post_status( 'wc-' . self::STATUS, [
			'label'                     => self::label(),
			'public'                    => true,
			'exclude_from_search'       => false,
			'show_in_admin_all_list'    => true,
			'show_in_admin_status_list' => true,
			/* translators: %s: number of orders */
			'label_count'               => _n_noop( 'Preparing for Shipment <span class="count">(%s)</span>', 'Preparing for Shipment <span class="count">(%s)</span>', 'yeffoprint-core' ),
		] );
	}

	/** Processing → In Production → Curing → Preparing for Shipment → Shipped → Completed. */
	public function add_to_status_list( array $order_statuses ): array {
		$anchor_key = isset( $order_statuses['wc-curing'] ) ? 'wc-curing' : ( isset( $order_statuses['wc-in-production'] ) ? 'wc-in-production' : 'wc-processing' );

		$new_statuses = [];
		foreach ( $order_statuses as $key => $label ) {
			$new_statuses[ $key ] = $label;
			if ( $anchor_key === $key ) {
				$new_statuses[ 'wc-' . self::STATUS ] = self::label();
			}
		}

		return $new_statuses;
	}
}
