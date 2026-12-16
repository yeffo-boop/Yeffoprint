<?php
/**
 * Profitability screens (direct request 2026-12-16; see
 * woocommerce/class-order-costs.php for how each cost is worked out).
 *
 * - GET  /admin/next/profit?range=      Today › Profitability
 * - GET  /admin/next/costs              Settings › Costs (rates, materials, purchases)
 * - POST /admin/next/costs              save rates
 * - POST /admin/next/costs/expenses     log a purchase
 * - DELETE /admin/next/costs/expenses/{id}
 * - GET  /admin/order/{id}/profit       the order page's Profit card
 * - POST /admin/order/{id}/profit       log a reprint/waste cost, remove one, or set labor minutes
 *
 * Paid orders are the same as Sales (YeffoPrint_Admin_Sales_Controller):
 * counted on the day they were paid, net of refunds.
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Admin_Profit_Controller {

	private const NAMESPACE = 'yeffoprint-core/v1';

	private const LINES = [
		'template' => 'Template labels',
		'custom'   => 'Custom labels',
		'stickers' => 'Stickers',
		'3d'       => '3D prints',
		'web'      => 'Web design',
		'other'    => 'Other',
	];

	public function __construct() {
		add_action( 'rest_api_init', [ $this, 'register_routes' ] );
	}

	public function register_routes(): void {
		$admin = [ 'YeffoPrint_Rest_Security', 'admin_write' ];

		register_rest_route( self::NAMESPACE, '/admin/next/profit', [
			'methods'             => \WP_REST_Server::READABLE,
			'callback'            => [ $this, 'get_profit' ],
			'permission_callback' => $admin,
		] );
		register_rest_route( self::NAMESPACE, '/admin/next/costs', [
			[
				'methods'             => \WP_REST_Server::READABLE,
				'callback'            => [ $this, 'get_costs' ],
				'permission_callback' => $admin,
			],
			[
				'methods'             => \WP_REST_Server::CREATABLE,
				'callback'            => [ $this, 'save_costs' ],
				'permission_callback' => $admin,
			],
		] );
		register_rest_route( self::NAMESPACE, '/admin/next/costs/expenses', [
			'methods'             => \WP_REST_Server::CREATABLE,
			'callback'            => [ $this, 'add_expense' ],
			'permission_callback' => $admin,
		] );
		register_rest_route( self::NAMESPACE, '/admin/next/costs/expenses/(?P<expense>[A-Za-z0-9]+)', [
			'methods'             => \WP_REST_Server::DELETABLE,
			'callback'            => [ $this, 'remove_expense' ],
			'permission_callback' => $admin,
		] );
		register_rest_route( self::NAMESPACE, '/admin/order/(?P<id>\d+)/profit', [
			[
				'methods'             => \WP_REST_Server::READABLE,
				'callback'            => [ $this, 'get_order_profit' ],
				'permission_callback' => $admin,
			],
			[
				'methods'             => \WP_REST_Server::CREATABLE,
				'callback'            => [ $this, 'update_order_profit' ],
				'permission_callback' => $admin,
			],
		] );
	}

	/* ---------- Dashboard ---------- */

	/** @return \WP_REST_Response|\WP_Error */
	public function get_profit( \WP_REST_Request $request ) {
		if ( ! function_exists( 'wc_get_orders' ) ) {
			return new \WP_Error( 'yeffoprint_woocommerce_inactive', __( 'WooCommerce is not active.', 'yeffoprint-core' ), [ 'status' => 500 ] );
		}
		$range = (string) $request->get_param( 'range' );
		if ( ! isset( YeffoPrint_Admin_Sales_Controller::RANGES[ $range ] ) ) {
			$range = '30d';
		}
		[ $start, $end ] = YeffoPrint_Admin_Sales_Controller::bounds( $range );

		$cats = [];
		foreach ( YeffoPrint_Order_Costs::CATEGORIES as $key => $label ) {
			$cats[ $key ] = [ 'key' => $key, 'label' => $label, 'amount' => 0.0, 'recorded' => 0.0 ];
		}
		$lines    = [];
		$orders   = [];
		$revenue  = 0.0;
		$cost     = 0.0;
		$recorded = 0.0;
		$area     = 0.0;
		$labels   = 0;
		$material = 0.0;

		foreach ( YeffoPrint_Admin_Sales_Controller::orders( $start, $end ) as $order ) {
			$net = (float) $order->get_total() - (float) $order->get_total_refunded();
			if ( $net <= 0 && (float) $order->get_total_refunded() > 0 ) {
				continue;
			}
			$b         = YeffoPrint_Order_Costs::breakdown( $order );
			$revenue  += $b['revenue'];
			$cost     += $b['cost'];
			$recorded += $b['recorded'];
			$area     += $b['area_sq_in'];
			$labels   += $b['labels'];

			foreach ( $b['lines'] as $line ) {
				$cats[ $line['category'] ]['amount'] += $line['amount'];
				if ( $line['recorded'] ) {
					$cats[ $line['category'] ]['recorded'] += $line['amount'];
				}
				if ( in_array( $line['category'], [ 'vinyl', 'ink', 'laminate', 'packaging', 'prints3d' ], true ) ) {
					$material += $line['amount'];
				}
			}

			// Order cost split across its product lines by their share of the items.
			$items_total = array_sum( $b['line_revenue'] );
			foreach ( $b['line_revenue'] as $line_key => $line_amount ) {
				$share = $items_total > 0 ? $line_amount / $items_total : 1 / max( 1, count( $b['line_revenue'] ) );
				$lines[ $line_key ] = $lines[ $line_key ] ?? [ 'key' => $line_key, 'label' => self::LINES[ $line_key ] ?? $line_key, 'revenue' => 0.0, 'cost' => 0.0, 'orders' => 0 ];
				$lines[ $line_key ]['revenue'] += $b['revenue'] * $share;
				$lines[ $line_key ]['cost']    += $b['cost'] * $share;
				$lines[ $line_key ]['orders']++;
			}

			$orders[] = [
				'id'         => $order->get_id(),
				'number'     => $order->get_order_number(),
				'customer'   => trim( $order->get_formatted_billing_full_name() ) ?: $order->get_billing_email(),
				'what'       => class_exists( 'YeffoPrint_Order_Label_Count' ) ? YeffoPrint_Order_Label_Count::summary( $order ) : '',
				'revenue'    => $b['revenue'],
				'cost'       => $b['cost'],
				'margin'     => $b['margin'],
				'margin_pct' => $b['margin_pct'],
				'notes'      => self::order_notes( $b ),
			];
		}

		usort( $orders, static fn( array $a, array $b ): int => ( $a['margin_pct'] ?? 0 ) <=> ( $b['margin_pct'] ?? 0 ) );

		$round = static function ( array $row ): array {
			foreach ( [ 'amount', 'recorded', 'revenue', 'cost' ] as $k ) {
				if ( isset( $row[ $k ] ) ) {
					$row[ $k ] = round( $row[ $k ], 2 );
				}
			}
			return $row;
		};
		$cats  = array_values( array_filter( array_map( $round, $cats ), static fn( array $c ): bool => $c['amount'] > 0 ) );
		usort( $cats, static fn( array $a, array $b ): int => $b['amount'] <=> $a['amount'] );
		$lines = array_values( array_map( static function ( array $l ) use ( $round ): array {
			$l = $round( $l );
			$l['margin_pct'] = $l['revenue'] > 0 ? round( ( $l['revenue'] - $l['cost'] ) / $l['revenue'] * 100, 1 ) : null;
			return $l;
		}, $lines ) );
		usort( $lines, static fn( array $a, array $b ): int => $b['revenue'] <=> $a['revenue'] );

		// What was bought in the same days, to compare with estimated use.
		$bought = 0.0;
		foreach ( YeffoPrint_Order_Costs::expenses() as $expense ) {
			$d = \DateTimeImmutable::createFromFormat( 'Y-m-d H:i', $expense['date'] . ' 12:00', wp_timezone() );
			if ( $d && $d >= $start && $d < $end && 'postage' !== $expense['type'] ) {
				$bought += (float) $expense['amount'];
			}
		}

		$count = count( $orders );
		return rest_ensure_response( [
			'range'           => $range,
			'ranges'          => YeffoPrint_Admin_Sales_Controller::RANGES,
			'label'           => YeffoPrint_Admin_Sales_Controller::RANGES[ $range ],
			'totals'          => [
				'revenue'      => round( $revenue, 2 ),
				'cost'         => round( $cost, 2 ),
				'margin'       => round( $revenue - $cost, 2 ),
				'margin_pct'   => $revenue > 0 ? round( ( $revenue - $cost ) / $revenue * 100, 1 ) : null,
				'recorded'     => round( $recorded, 2 ),
				'recorded_pct' => $cost > 0 ? round( $recorded / $cost * 100 ) : 0,
				'orders'       => $count,
				'per_order'    => $count ? round( $cost / $count, 2 ) : 0.0,
				'area_sq_in'   => round( $area ),
				'labels'       => $labels,
			],
			'categories'      => $cats,
			'lines'           => $lines,
			'orders'          => array_slice( $orders, 0, 25 ),
			'materials_used'  => round( $material, 2 ),
			'materials_bought' => round( $bought, 2 ),
			'configured'      => false !== get_option( YeffoPrint_Order_Costs::OPTION, false ),
			'currency_symbol' => html_entity_decode( get_woocommerce_currency_symbol() ),
		] );
	}

	private static function order_notes( array $b ): array {
		$notes = [];
		foreach ( $b['lines'] as $line ) {
			if ( 'reprints' === $line['category'] ) {
				$notes[] = [ 'tone' => 'bad', 'text' => $line['label'] . ( '' !== $line['detail'] ? ': ' . $line['detail'] : '' ) ];
			}
			if ( 'postage' === $line['category'] && ! $line['recorded'] ) {
				$notes[] = [ 'tone' => 'est', 'text' => __( 'Postage estimated', 'yeffoprint-core' ) ];
			}
		}
		return array_slice( $notes, 0, 2 );
	}

	/* ---------- Settings › Costs ---------- */

	public function get_costs(): \WP_REST_Response {
		return rest_ensure_response( $this->costs_payload() );
	}

	private function costs_payload(): array {
		$settings = YeffoPrint_Order_Costs::settings();
		$materials = array_map( static function ( array $m ) use ( $settings ): array {
			$row = $settings['materials'][ (string) $m['id'] ] ?? null;
			return array_merge( $m, [
				'roll'     => $row,
				'per_sq_in' => round( YeffoPrint_Order_Costs::material_sq_in( $settings, (int) $m['id'] ), 5 ),
			] );
		}, YeffoPrint_Order_Costs::materials() );

		return [
			'settings'      => $settings,
			'materials'     => $materials,
			'expenses'      => array_slice( YeffoPrint_Order_Costs::expenses(), 0, 100 ),
			'expense_types' => YeffoPrint_Order_Costs::EXPENSE_TYPES,
		];
	}

	public function save_costs( \WP_REST_Request $request ): \WP_REST_Response {
		YeffoPrint_Order_Costs::save_settings( (array) ( $request->get_json_params() ?: [] ) );
		return rest_ensure_response( $this->costs_payload() );
	}

	/** @return \WP_REST_Response|\WP_Error */
	public function add_expense( \WP_REST_Request $request ) {
		$p      = (array) ( $request->get_json_params() ?: [] );
		$amount = (float) ( $p['amount'] ?? 0 );
		$what   = trim( (string) ( $p['what'] ?? '' ) );
		if ( $amount <= 0 || '' === $what ) {
			return new \WP_Error( 'yeffoprint_expense_invalid', __( 'Add what you bought and what it cost.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}
		YeffoPrint_Order_Costs::add_expense( (string) ( $p['date'] ?? '' ), $what, (string) ( $p['type'] ?? 'other' ), $amount );
		return rest_ensure_response( $this->costs_payload() );
	}

	/** @return \WP_REST_Response|\WP_Error */
	public function remove_expense( \WP_REST_Request $request ) {
		if ( ! YeffoPrint_Order_Costs::remove_expense( (string) $request['expense'] ) ) {
			return new \WP_Error( 'yeffoprint_expense_missing', __( 'That purchase is already gone.', 'yeffoprint-core' ), [ 'status' => 404 ] );
		}
		return rest_ensure_response( $this->costs_payload() );
	}

	/* ---------- One order ---------- */

	/** @return \WC_Order|\WP_Error */
	private function order( \WP_REST_Request $request ) {
		$order = wc_get_order( (int) $request['id'] );
		if ( ! $order instanceof \WC_Order || $order instanceof \WC_Order_Refund ) {
			return new \WP_Error( 'yeffoprint_order_missing', __( 'Order not found.', 'yeffoprint-core' ), [ 'status' => 404 ] );
		}
		return $order;
	}

	/** @return \WP_REST_Response|\WP_Error */
	public function get_order_profit( \WP_REST_Request $request ) {
		$order = $this->order( $request );
		if ( is_wp_error( $order ) ) {
			return $order;
		}
		return rest_ensure_response( YeffoPrint_Order_Costs::breakdown( $order ) );
	}

	/** @return \WP_REST_Response|\WP_Error */
	public function update_order_profit( \WP_REST_Request $request ) {
		$order = $this->order( $request );
		if ( is_wp_error( $order ) ) {
			return $order;
		}
		$p = (array) ( $request->get_json_params() ?: [] );

		if ( array_key_exists( 'labor_minutes', $p ) ) {
			$minutes = $p['labor_minutes'];
			if ( null === $minutes || '' === $minutes ) {
				$order->delete_meta_data( YeffoPrint_Order_Costs::META_LABOR_MINUTES );
			} elseif ( is_numeric( $minutes ) ) {
				$order->update_meta_data( YeffoPrint_Order_Costs::META_LABOR_MINUTES, min( 10000, max( 0, round( (float) $minutes, 1 ) ) ) );
			}
		}
		if ( ! empty( $p['add'] ) && is_array( $p['add'] ) ) {
			$amount = (float) ( $p['add']['amount'] ?? 0 );
			if ( $amount <= 0 ) {
				return new \WP_Error( 'yeffoprint_cost_invalid', __( 'Enter what it cost.', 'yeffoprint-core' ), [ 'status' => 400 ] );
			}
			YeffoPrint_Order_Costs::add_extra( $order, (string) ( $p['add']['type'] ?? 'other' ), $amount, (string) ( $p['add']['note'] ?? '' ) );
		}
		if ( ! empty( $p['remove'] ) ) {
			YeffoPrint_Order_Costs::remove_extra( $order, (string) $p['remove'] );
		}
		$order->save();

		return rest_ensure_response( YeffoPrint_Order_Costs::breakdown( $order ) );
	}
}
