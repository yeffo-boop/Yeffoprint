<?php
/**
 * Remakes (see woocommerce/class-order-remakes.php).
 *
 * - GET  /admin/next/remakes?range=            Orders › Remakes
 * - GET  /admin/order/{id}/remakes             order page Remakes card: labels, remakes, requests
 * - POST /admin/order/{id}/remakes             create { items:[{key,qty}], reason, payer, ship, note, request, notify }
 * - POST /admin/order/{id}/remakes/{rid}       { status }
 * - POST /admin/order/{id}/remake-requests/{q} { status: declined }
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Admin_Remakes_Controller {

	private const NAMESPACE = 'yeffoprint-core/v1';

	public function __construct() {
		add_action( 'rest_api_init', [ $this, 'register_routes' ] );
	}

	public function register_routes(): void {
		$admin = [ 'YeffoPrint_Rest_Security', 'admin_write' ];

		register_rest_route( self::NAMESPACE, '/admin/next/remakes', [
			'methods'             => \WP_REST_Server::READABLE,
			'callback'            => [ $this, 'get_remakes' ],
			'permission_callback' => $admin,
		] );
		register_rest_route( self::NAMESPACE, '/admin/order/(?P<id>\d+)/remakes', [
			[
				'methods'             => \WP_REST_Server::READABLE,
				'callback'            => [ $this, 'get_order' ],
				'permission_callback' => $admin,
			],
			[
				'methods'             => \WP_REST_Server::CREATABLE,
				'callback'            => [ $this, 'create' ],
				'permission_callback' => $admin,
			],
		] );
		register_rest_route( self::NAMESPACE, '/admin/order/(?P<id>\d+)/remakes/(?P<remake>[Rr]\d+)', [
			'methods'             => \WP_REST_Server::CREATABLE,
			'callback'            => [ $this, 'update' ],
			'permission_callback' => $admin,
		] );
		register_rest_route( self::NAMESPACE, '/admin/order/(?P<id>\d+)/remake-requests/(?P<request>q\d+)', [
			'methods'             => \WP_REST_Server::CREATABLE,
			'callback'            => [ $this, 'update_request' ],
			'permission_callback' => $admin,
		] );
	}

	private function order( \WP_REST_Request $request ) {
		$order = function_exists( 'wc_get_order' ) ? wc_get_order( (int) $request['id'] ) : null;
		if ( ! $order instanceof \WC_Order ) {
			return new \WP_Error( 'yeffoprint_order_not_found', __( 'That order could not be found.', 'yeffoprint-core' ), [ 'status' => 404 ] );
		}
		return $order;
	}

	private function payload( \WC_Order $order ): array {
		$labels = YeffoPrint_Order_Remakes::labels( $order );
		return [
			'order_id'      => $order->get_id(),
			'number'        => (string) $order->get_order_number(),
			'labels'        => $labels,
			'remakes'       => array_map( static fn( array $r ): array => YeffoPrint_Order_Remakes::to_array( $order, $r ), YeffoPrint_Order_Remakes::remakes( $order ) ),
			'requests'      => array_map( static fn( array $r ): array => YeffoPrint_Order_Remakes::request_to_array( $order, $r, $labels ), YeffoPrint_Order_Remakes::requests( $order ) ),
			'reasons'       => YeffoPrint_Order_Remakes::REASONS,
			'payers'        => YeffoPrint_Order_Remakes::PAYERS,
			'ships'         => YeffoPrint_Order_Remakes::SHIPS,
			'statuses'      => YeffoPrint_Order_Remakes::STATUSES,
			'package_cost'  => YeffoPrint_Order_Remakes::package_cost( $order ),
			'labor_per_100' => YeffoPrint_Order_Remakes::labor_cost( 100 ),
			'can_email'     => '' !== (string) $order->get_billing_email(),
		];
	}

	/** @return \WP_REST_Response|\WP_Error */
	public function get_order( \WP_REST_Request $request ) {
		$order = $this->order( $request );
		return is_wp_error( $order ) ? $order : rest_ensure_response( $this->payload( $order ) );
	}

	/** @return \WP_REST_Response|\WP_Error */
	public function create( \WP_REST_Request $request ) {
		$order = $this->order( $request );
		if ( is_wp_error( $order ) ) {
			return $order;
		}
		$remake = YeffoPrint_Order_Remakes::create( $order, [
			'items'   => (array) $request->get_param( 'items' ),
			'reason'  => (string) $request->get_param( 'reason' ),
			'payer'   => (string) $request->get_param( 'payer' ),
			'ship'    => (string) $request->get_param( 'ship' ),
			'note'    => (string) $request->get_param( 'note' ),
			'request' => (string) $request->get_param( 'request' ),
		] );
		if ( is_wp_error( $remake ) ) {
			return $remake;
		}
		$emailed = $request->get_param( 'notify' ) ? YeffoPrint_Order_Remakes::email_customer( $order, $remake ) : false;
		return rest_ensure_response( $this->payload( $order ) + [ 'created' => $remake['id'], 'emailed' => $emailed ] );
	}

	/** @return \WP_REST_Response|\WP_Error */
	public function update( \WP_REST_Request $request ) {
		$order = $this->order( $request );
		if ( is_wp_error( $order ) ) {
			return $order;
		}
		$done = YeffoPrint_Order_Remakes::set_status( $order, strtoupper( (string) $request['remake'] ), (string) $request->get_param( 'status' ) );
		return is_wp_error( $done ) ? $done : rest_ensure_response( $this->payload( $order ) );
	}

	/** @return \WP_REST_Response|\WP_Error */
	public function update_request( \WP_REST_Request $request ) {
		$order = $this->order( $request );
		if ( is_wp_error( $order ) ) {
			return $order;
		}
		$status = 'declined' === $request->get_param( 'status' ) ? 'declined' : 'new';
		if ( ! YeffoPrint_Order_Remakes::set_request_status( $order, (string) $request['request'], $status ) ) {
			return new \WP_Error( 'yeffoprint_remake_missing', __( 'That request could not be found.', 'yeffoprint-core' ), [ 'status' => 404 ] );
		}
		return rest_ensure_response( $this->payload( $order ) );
	}

	/* ---------- Orders › Remakes ---------- */

	/** @return \WP_REST_Response|\WP_Error */
	public function get_remakes( \WP_REST_Request $request ) {
		if ( ! function_exists( 'wc_get_orders' ) ) {
			return new \WP_Error( 'yeffoprint_woocommerce_inactive', __( 'WooCommerce is not active.', 'yeffoprint-core' ), [ 'status' => 500 ] );
		}
		$range = (string) $request->get_param( 'range' );
		if ( ! isset( YeffoPrint_Admin_Sales_Controller::RANGES[ $range ] ) ) {
			$range = '30d';
		}
		[ $start, $end ] = YeffoPrint_Admin_Sales_Controller::bounds( $range );
		$from = $start->getTimestamp();
		$to   = $end->getTimestamp();

		$with = wc_get_orders( [
			'limit'        => 500,
			'type'         => 'shop_order',
			'meta_key'     => YeffoPrint_Order_Remakes::META_REMAKES, // phpcs:ignore WordPress.DB.SlowDBQuery
			'meta_compare' => 'EXISTS',
			'orderby'      => 'date',
			'order'        => 'DESC',
		] );
		$asked = wc_get_orders( [
			'limit'        => 200,
			'type'         => 'shop_order',
			'meta_key'     => YeffoPrint_Order_Remakes::META_REQUESTS, // phpcs:ignore WordPress.DB.SlowDBQuery
			'meta_compare' => 'EXISTS',
			'orderby'      => 'date',
			'order'        => 'DESC',
		] );

		$jobs      = [];
		$reasons   = [];
		$cost      = 0.0;
		$billed    = 0;
		$claims    = 0;
		$pieces    = 0;
		$order_ids = [];
		foreach ( $with as $order ) {
			foreach ( YeffoPrint_Order_Remakes::remakes( $order ) as $remake ) {
				$row  = YeffoPrint_Order_Remakes::to_array( $order, $remake );
				$open = in_array( $remake['status'], [ 'print', 'ready' ], true );
				$in   = $remake['created'] >= $from && $remake['created'] < $to;
				if ( $in && 'cancelled' !== $remake['status'] ) {
					$pieces += (int) $remake['pieces'];
					$order_ids[ $order->get_id() ] = true;
					if ( 'customer' === $remake['payer'] ) {
						$billed++;
					} else {
						$cost += (float) $remake['cost'];
						$reasons[ $remake['reason'] ] = ( $reasons[ $remake['reason'] ] ?? 0.0 ) + (float) $remake['cost'];
						if ( 'carrier' === $remake['payer'] ) {
							$claims++;
						}
					}
				}
				if ( $in || $open ) {
					$jobs[] = $row + [
						'order_id' => $order->get_id(),
						'customer' => trim( $order->get_formatted_billing_full_name() ) ?: $order->get_billing_email(),
						'open'     => $open,
					];
				}
			}
		}
		usort( $jobs, static fn( array $a, array $b ): int => ( $b['open'] <=> $a['open'] ) ?: ( $b['created'] <=> $a['created'] ) );
		arsort( $reasons );

		$requests = [];
		foreach ( $asked as $order ) {
			$labels = null;
			foreach ( YeffoPrint_Order_Remakes::requests( $order ) as $req ) {
				if ( 'new' !== ( $req['status'] ?? '' ) ) {
					continue;
				}
				$labels     = $labels ?? YeffoPrint_Order_Remakes::labels( $order );
				$requests[] = YeffoPrint_Order_Remakes::request_to_array( $order, $req, $labels ) + [
					'order_id' => $order->get_id(),
					'number'   => (string) $order->get_order_number(),
					'customer' => trim( $order->get_formatted_billing_full_name() ) ?: $order->get_billing_email(),
				];
			}
		}

		$paid    = YeffoPrint_Admin_Sales_Controller::orders( $start, $end );
		$printed = 0;
		foreach ( $paid as $order ) {
			foreach ( $order->get_items() as $item ) {
				if ( $item instanceof \WC_Order_Item_Product ) {
					$count    = YeffoPrint_Order_Label_Count::for_item( $item );
					$printed += $count ? (int) $count['quantity'] : 0;
				}
			}
		}

		return rest_ensure_response( [
			'range'           => $range,
			'ranges'          => YeffoPrint_Admin_Sales_Controller::RANGES,
			'label'           => YeffoPrint_Admin_Sales_Controller::RANGES[ $range ],
			'totals'          => [
				'remakes'      => count( array_filter( $jobs, static fn( array $j ): bool => $j['created'] >= $from && $j['created'] < $to && 'cancelled' !== $j['status'] ) ),
				'orders'       => count( $order_ids ),
				'paid_orders'  => count( $paid ),
				'pieces'       => $pieces,
				'printed'      => $printed,
				'cost'         => round( $cost, 2 ),
				'billed'       => $billed,
				'claims'       => $claims,
			],
			'reasons'         => array_map( static fn( string $k, float $v ): array => [ 'reason' => $k, 'label' => YeffoPrint_Order_Remakes::REASONS[ $k ] ?? $k, 'cost' => round( $v, 2 ) ], array_keys( $reasons ), array_values( $reasons ) ),
			'jobs'            => array_slice( $jobs, 0, 200 ),
			'requests'        => $requests,
			'statuses'        => YeffoPrint_Order_Remakes::STATUSES,
			'currency_symbol' => html_entity_decode( get_woocommerce_currency_symbol() ),
		] );
	}
}
