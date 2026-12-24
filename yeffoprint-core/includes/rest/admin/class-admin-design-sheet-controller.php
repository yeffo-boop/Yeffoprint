<?php
/**
 * Admin app endpoints for the production screen (`#/design-sheet/{id}`,
 * class-order-design-sheet.php): the order's labels, and saving which
 * ones are designed.
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Admin_Design_Sheet_Controller {

	private const NAMESPACE = 'yeffoprint-core/v1';

	private const MAX_RUN_ORDERS = 40;

	public function __construct() {
		add_action( 'rest_api_init', [ $this, 'register_routes' ] );
	}

	public function register_routes(): void {
		register_rest_route( self::NAMESPACE, '/admin/order/(?P<id>\d+)/design-sheet', [
			'methods'             => \WP_REST_Server::READABLE,
			'callback'            => [ $this, 'get_sheet' ],
			'permission_callback' => [ 'YeffoPrint_Rest_Security', 'admin_write' ],
		] );

		register_rest_route( self::NAMESPACE, '/admin/order/(?P<id>\d+)/designed', [
			'methods'             => \WP_REST_Server::CREATABLE,
			'callback'            => [ $this, 'save_designed' ],
			'permission_callback' => [ 'YeffoPrint_Rest_Security', 'admin_write' ],
		] );

		// Print runs (#/print-runs): several orders' sheets at once, so their
		// labels can go on one sheet per vinyl (direct request: "group orders
		// together for printing if they're on the same material").
		register_rest_route( self::NAMESPACE, '/admin/print-runs', [
			'methods'             => \WP_REST_Server::READABLE,
			'callback'            => [ $this, 'get_runs' ],
			'permission_callback' => [ 'YeffoPrint_Rest_Security', 'admin_write' ],
		] );

		register_rest_route( self::NAMESPACE, '/admin/order/(?P<id>\d+)/print-note', [
			'methods'             => \WP_REST_Server::CREATABLE,
			'callback'            => [ $this, 'save_print_note' ],
			'permission_callback' => [ 'YeffoPrint_Rest_Security', 'admin_write' ],
		] );
	}

	/** Body: { print: true|false, skip: ["itemId:index", …] }. */
	public function save_print_note( \WP_REST_Request $request ) {
		$order = $this->validate_order( (int) $request['id'] );
		if ( is_wp_error( $order ) ) {
			return $order;
		}
		$note = YeffoPrint_Order_Design_Sheet::set_print_note( $order, (bool) $request->get_param( 'print' ), (array) ( $request->get_param( 'skip' ) ?: [] ) );
		return rest_ensure_response( [ 'print_note' => $note ] );
	}

	/** @return \WP_REST_Response|\WP_Error */
	public function get_sheet( \WP_REST_Request $request ) {
		$order = $this->validate_order( (int) $request['id'] );
		if ( is_wp_error( $order ) ) {
			return $order;
		}

		$sheet           = YeffoPrint_Order_Design_Sheet::sheet( $order );
		$sheet['labels'] = YeffoPrint_Order_Design_Sheet::shorten_qrs( $order, $sheet['labels'] );

		return rest_ensure_response( array_merge(
			$sheet,
			[
				'designed' => (object) YeffoPrint_Order_Design_Sheet::designed( $order ),
				'qr_svgs'  => (object) YeffoPrint_Order_Design_Sheet::qr_svgs( $sheet['labels'] ),
				// SVG template files, once each, for the live label previews + print PDFs.
				'label_svgs' => (object) YeffoPrint_Order_Design_Sheet::label_svgs( $sheet['labels'] ),
			]
		) );
	}

	/**
	 * `?ids=1,2,3` (at most MAX_RUN_ORDERS): each order's labels, design
	 * notes setting and who it's for, plus every QR code and template
	 * file once for all of them.
	 */
	public function get_runs( \WP_REST_Request $request ) {
		$ids    = array_slice( array_unique( array_filter( array_map( 'absint', explode( ',', (string) $request->get_param( 'ids' ) ) ) ) ), 0, self::MAX_RUN_ORDERS );
		$orders = [];
		$all    = [];
		foreach ( $ids as $id ) {
			$order = function_exists( 'wc_get_order' ) ? wc_get_order( $id ) : null;
			if ( ! $order instanceof \WC_Order ) {
				continue;
			}
			$sheet = YeffoPrint_Order_Design_Sheet::sheet( $order );
			$sheet['labels'] = YeffoPrint_Order_Design_Sheet::shorten_qrs( $order, $sheet['labels'] );
			$all      = array_merge( $all, $sheet['labels'] );
			$orders[] = [
				'id'         => $order->get_id(),
				'number'     => (string) $order->get_order_number(),
				'customer'   => trim( $order->get_formatted_shipping_full_name() ) ?: ( trim( $order->get_formatted_billing_full_name() ) ?: $order->get_billing_email() ),
				'express'    => class_exists( 'YeffoPrint_Express_Order' ) && YeffoPrint_Express_Order::is_express( $order ),
				// Stickers with a site-made print file join their vinyl's lane.
				'labels'     => array_merge( $sheet['labels'], YeffoPrint_Order_Design_Sheet::run_stickers( $order ) ),
				'print_note' => $sheet['print_note'],
				// Labels already sent to VersaWorks (class-order-print-progress.php): the run leaves them off.
				'sent'       => (object) YeffoPrint_Order_Print_Progress::sent( $order ),
			];
		}
		// Remakes waiting to print ride along as their own rows (#1188-R1).
		if ( $request->get_param( 'remakes' ) && class_exists( 'YeffoPrint_Order_Remakes' ) ) {
			foreach ( YeffoPrint_Order_Remakes::print_run_orders() as $remake ) {
				$all      = array_merge( $all, $remake['labels'] );
				$orders[] = $remake;
			}
		}
		return rest_ensure_response( [
			'orders'     => $orders,
			'qr_svgs'    => (object) YeffoPrint_Order_Design_Sheet::qr_svgs( $all ),
			'label_svgs' => (object) YeffoPrint_Order_Design_Sheet::label_svgs( $all ),
		] );
	}

	/** Body: { keys: ["itemId:index", …], done: true|false }. */
	public function save_designed( \WP_REST_Request $request ) {
		$order = $this->validate_order( (int) $request['id'] );
		if ( is_wp_error( $order ) ) {
			return $order;
		}

		$keys = $request->get_param( 'keys' );
		if ( ! is_array( $keys ) || ! $keys ) {
			return new \WP_Error( 'yeffoprint_bad_keys', __( 'Choose at least one label.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}

		$designed = YeffoPrint_Order_Design_Sheet::set_designed( $order, array_map( 'strval', $keys ), (bool) $request->get_param( 'done' ) );

		return rest_ensure_response( [ 'designed' => (object) $designed ] );
	}

	private function validate_order( int $order_id ) {
		$order = function_exists( 'wc_get_order' ) ? wc_get_order( $order_id ) : null;
		if ( ! $order instanceof \WC_Order ) {
			return new \WP_Error( 'yeffoprint_order_not_found', __( 'That order could not be found.', 'yeffoprint-core' ), [ 'status' => 404 ] );
		}
		return $order;
	}
}
