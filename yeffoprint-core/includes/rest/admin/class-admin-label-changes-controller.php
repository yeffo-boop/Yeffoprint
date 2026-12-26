<?php
/**
 * Admin app endpoints for label changes on an order that hasn't shipped
 * (class-order-label-changes.php): the Labels card's Edit form, and
 * Approve / Decline on a customer's change request. Also Change template
 * (class-order-template-change.php).
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Admin_Label_Changes_Controller {

	private const NAMESPACE = 'yeffoprint-core/v1';

	public function __construct() {
		add_action( 'rest_api_init', [ $this, 'register_routes' ] );
	}

	public function register_routes(): void {
		register_rest_route( self::NAMESPACE, '/admin/order/(?P<id>\d+)/label-details', [
			'methods'             => \WP_REST_Server::CREATABLE,
			'callback'            => [ $this, 'save_label_details' ],
			'permission_callback' => [ 'YeffoPrint_Rest_Security', 'admin_write' ],
		] );

		// Body: { item_id, template_id, size_id, material_id }, plus save: true and labels: { index: { field_id: value } } to apply it.
		register_rest_route( self::NAMESPACE, '/admin/order/(?P<id>\d+)/change-template', [
			'methods'             => \WP_REST_Server::CREATABLE,
			'callback'            => [ $this, 'change_template' ],
			'permission_callback' => [ 'YeffoPrint_Rest_Security', 'admin_write' ],
		] );

		register_rest_route( self::NAMESPACE, '/admin/order/(?P<id>\d+)/change-request', [
			'methods'             => \WP_REST_Server::CREATABLE,
			'callback'            => [ $this, 'answer_request' ],
			'permission_callback' => [ 'YeffoPrint_Rest_Security', 'admin_write' ],
		] );
	}

	/** @return \WP_REST_Response|\WP_Error */
	public function save_label_details( \WP_REST_Request $request ) {
		$order = $this->validate_order( (int) $request['id'] );
		if ( is_wp_error( $order ) ) {
			return $order;
		}
		if ( ! YeffoPrint_Order_Label_Changes::admin_can_edit( $order ) ) {
			return new \WP_Error( 'yeffoprint_order_locked', __( 'This order has shipped, so its label details can no longer be changed.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}

		$user = wp_get_current_user();
		$who  = $user->display_name ?: __( 'staff', 'yeffoprint-core' );

		// Unpaid orders: new quantities too. Checked before anything is
		// written, so a bad quantity doesn't leave half the edit saved.
		$quantities = $request->get_param( 'quantities' );
		if ( $quantities && ! YeffoPrint_Order_Label_Changes::can_edit_quantities( $order ) ) {
			return new \WP_Error( 'yeffoprint_order_not_editable', __( 'Quantities can only be changed before the order is paid.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}
		foreach ( is_array( $quantities ) ? $quantities : [] as $labels ) {
			foreach ( is_array( $labels ) ? $labels : [] as $value ) {
				if ( '' !== $value && null !== $value && ( ! is_numeric( $value ) || (int) $value < 1 || (float) $value !== (float) (int) $value ) ) {
					return new \WP_Error( 'yeffoprint_invalid_quantity', __( 'Quantity must be a whole number, 1 or more, for every label.', 'yeffoprint-core' ), [ 'status' => 400 ] );
				}
			}
		}

		$applied = YeffoPrint_Order_Label_Changes::apply( $order, $request->get_param( 'changes' ), $who );
		if ( is_wp_error( $applied ) ) {
			return $applied;
		}

		$resized = [];
		if ( $quantities ) {
			$order   = wc_get_order( $order->get_id() );
			$resized = YeffoPrint_Order_Label_Changes::apply_quantities( $order, $quantities, $who );
			if ( is_wp_error( $resized ) ) {
				return $resized;
			}
		}

		// Unpaid order, no quantity changed: Save still brings every label
		// line to the order's current bulk tier (fixes an order whose
		// older lines were priced before more labels were added).
		if ( ! $resized && YeffoPrint_Order_Label_Changes::can_edit_quantities( $order ) ) {
			$order    = wc_get_order( $order->get_id() );
			$repriced = YeffoPrint_Order_Label_Changes::reprice_unpaid_labels( $order );
			if ( $repriced ) {
				if ( $order->get_coupon_codes() ) {
					$order->recalculate_coupons();
				} else {
					$order->calculate_totals();
				}
				$order->add_order_note( sprintf(
					/* translators: 1: who made the change, 2: one line per repriced item, 3: new order total */
					__( "Labels repriced at the order's bulk tier (%1\$s):\n%2\$s\nNew total: %3\$s", 'yeffoprint-core' ),
					$who,
					implode( "\n", $repriced ),
					wp_strip_all_tags( wc_price( (float) $order->get_total() ) )
				) );
				$order->save();
				$resized = $repriced;
			}
		}

		return rest_ensure_response( [ 'changed' => array_merge( $applied, $resized ), 'total' => (float) $order->get_total() ] );
	}

	/** @return \WP_REST_Response|\WP_Error */
	public function change_template( \WP_REST_Request $request ) {
		$order = $this->validate_order( (int) $request['id'] );
		if ( is_wp_error( $order ) ) {
			return $order;
		}
		$ids = [];
		foreach ( [ 'template_id', 'size_id', 'material_id' ] as $key ) {
			$ids[ $key ] = absint( $request->get_param( $key ) );
		}
		// A page left open across an update still sends the one line's item_id.
		$item_ids = array_map( 'absint', (array) ( $request->get_param( 'item_ids' ) ?: $request->get_param( 'item_id' ) ) );

		if ( ! $request->get_param( 'save' ) ) {
			$plan = YeffoPrint_Order_Template_Change::plan( $order, $item_ids, $ids['template_id'], $ids['size_id'], $ids['material_id'] );
			return is_wp_error( $plan ) ? $plan : rest_ensure_response( $plan );
		}

		$user    = wp_get_current_user();
		$changed = YeffoPrint_Order_Template_Change::apply( $order, $item_ids, $ids['template_id'], $ids['size_id'], $ids['material_id'], $request->get_param( 'labels' ), $user->display_name ?: __( 'staff', 'yeffoprint-core' ) );
		return is_wp_error( $changed ) ? $changed : rest_ensure_response( [ 'changed' => $changed, 'total' => (float) $order->get_total() ] );
	}

	/** @return \WP_REST_Response|\WP_Error */
	public function answer_request( \WP_REST_Request $request ) {
		$order = $this->validate_order( (int) $request['id'] );
		if ( is_wp_error( $order ) ) {
			return $order;
		}

		$action = (string) $request->get_param( 'action' );
		if ( 'approve' === $action ) {
			$result = YeffoPrint_Order_Label_Changes::approve( $order );
		} elseif ( 'decline' === $action ) {
			$result = YeffoPrint_Order_Label_Changes::decline( $order, sanitize_textarea_field( (string) $request->get_param( 'message' ) ) );
		} else {
			return new \WP_Error( 'yeffoprint_bad_action', __( 'Choose approve or decline.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}

		if ( is_wp_error( $result ) ) {
			return $result;
		}

		return rest_ensure_response( [ 'ok' => true ] );
	}

	/** @return \WC_Order|\WP_Error */
	private function validate_order( int $order_id ) {
		$order = function_exists( 'wc_get_order' ) ? wc_get_order( $order_id ) : null;
		if ( ! $order instanceof \WC_Order ) {
			return new \WP_Error( 'yeffoprint_order_not_found', __( 'That order could not be found.', 'yeffoprint-core' ), [ 'status' => 404 ] );
		}
		return $order;
	}
}
