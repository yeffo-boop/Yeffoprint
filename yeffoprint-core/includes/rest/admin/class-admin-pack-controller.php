<?php
/**
 * Scan-to-pack (direct request 2026-12-16, "Scan an order at the packing
 * station to verify that every expected item is accounted for before
 * shipping"; mockups/brand-studio-profit/4a-4b).
 *
 * Orders › Pack (next/pack.js). Every print run sheet block starts with a
 * Code 128 barcode in its header line (label-print.js) that reads
 * "P<order id>:<MATERIAL>" (material upper-case letters and digits, first
 * 6). Scanning one, with a USB scanner or the phone camera, opens that
 * order's checklist and ticks its labels on that material. Typing an
 * order number ("YP-1188" or "1188") opens it too. Linked add-on orders
 * that ship in the same box are packed together.
 *
 * - GET  /admin/next/pack                  packed today
 * - GET  /admin/next/pack/(?P<id>\d+)      the box: every order in its add-on group and what goes in
 * - POST /admin/next/pack/(?P<id>\d+)      { checked: [line ids], done: bool, short: "note" }
 *
 * Saved on the root order as META ({ checked, at, done, short }), with an
 * order note when it's packed or packed short.
 *
 * The Windows station app (station-app/) uses these routes with its
 * station key, reads the scanner itself and, once a box is done, buys the
 * label (class-station-auto-ship.php):
 * - GET  /admin/next/pack/(?P<id>\d+)/ship  the rate it would buy, or why it won't
 * - POST /admin/next/pack/(?P<id>\d+)/ship  { rate_id, confirm } buys it and queues
 *   the label for the label printer; { reprint: true } queues the
 *   order's current label again.
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Admin_Pack_Controller {

	private const NAMESPACE = 'yeffoprint-core/v1';

	public const META = '_yp_pack';

	public function __construct() {
		add_action( 'rest_api_init', [ $this, 'register_routes' ] );
	}

	public function register_routes(): void {
		// Staff in the dashboard, or the station app with its key.
		$admin = [ 'YeffoPrint_Admin_Print_Queue_Controller', 'station_or_staff' ];
		register_rest_route( self::NAMESPACE, '/admin/next/pack', [
			'methods'             => \WP_REST_Server::READABLE,
			'callback'            => [ $this, 'get_today' ],
			'permission_callback' => $admin,
		] );
		register_rest_route( self::NAMESPACE, '/admin/next/pack/(?P<id>\d+)', [
			[
				'methods'             => \WP_REST_Server::READABLE,
				'callback'            => [ $this, 'get_box' ],
				'permission_callback' => $admin,
			],
			[
				'methods'             => \WP_REST_Server::CREATABLE,
				'callback'            => [ $this, 'save_box' ],
				'permission_callback' => $admin,
			],
		] );
		register_rest_route( self::NAMESPACE, '/admin/next/pack/(?P<id>\d+)/ship', [
			[
				'methods'             => \WP_REST_Server::READABLE,
				'callback'            => [ $this, 'ship_quote' ],
				'permission_callback' => $admin,
			],
			[
				'methods'             => \WP_REST_Server::CREATABLE,
				'callback'            => [ $this, 'ship_buy' ],
				'permission_callback' => $admin,
			],
		] );
	}

	/** @return \WC_Order|\WP_Error the box's root order. */
	private static function root_for( int $id ) {
		$order = function_exists( 'wc_get_order' ) ? wc_get_order( $id ) : null;
		if ( ! $order instanceof \WC_Order ) {
			return new \WP_Error( 'yeffoprint_order_not_found', __( 'No order with that number.', 'yeffoprint-core' ), [ 'status' => 404 ] );
		}
		$ids = self::box_ids( $order );
		return wc_get_order( $ids[0] ) ?: $order;
	}

	private static function pack_state( \WC_Order $root ): array {
		$saved = $root->get_meta( self::META, true );
		return is_array( $saved ) ? $saved : [];
	}

	/** @return \WP_REST_Response|\WP_Error */
	public function ship_quote( \WP_REST_Request $request ) {
		$root = self::root_for( (int) $request['id'] );
		if ( is_wp_error( $root ) ) {
			return $root;
		}
		return rest_ensure_response( array_merge( [ 'id' => $root->get_id() ], YeffoPrint_Station_Auto_Ship::quote( $root, self::pack_state( $root ) ) ) );
	}

	/** @return \WP_REST_Response|\WP_Error */
	public function ship_buy( \WP_REST_Request $request ) {
		$root = self::root_for( (int) $request['id'] );
		if ( is_wp_error( $root ) ) {
			return $root;
		}
		if ( $request->get_param( 'reprint' ) ) {
			$tracking = YeffoPrint_Station_Auto_Ship::active_label( $root );
			$queue    = YeffoPrint_Admin_Print_Queue_Controller::instance();
			if ( '' === $tracking || ! $queue ) {
				return new \WP_Error( 'yeffoprint_label_not_found', __( 'This order has no shipping label to print.', 'yeffoprint-core' ), [ 'status' => 404 ] );
			}
			$job = $queue->queue_label( $root, $tracking );
			if ( is_wp_error( $job ) ) {
				return $job;
			}
			return rest_ensure_response( [ 'id' => $root->get_id(), 'job' => $job, 'label' => [ 'tracking_number' => $tracking ] ] );
		}
		$result = YeffoPrint_Station_Auto_Ship::buy(
			$root,
			self::pack_state( $root ),
			sanitize_text_field( (string) $request->get_param( 'rate_id' ) ),
			(bool) $request->get_param( 'confirm' )
		);
		if ( is_wp_error( $result ) ) {
			return $result;
		}
		return rest_ensure_response( array_merge( [ 'id' => $root->get_id() ], $result ) );
	}

	/** "Holographic" -> "HOLOGR"; the same rule as label-print.js packCode(). */
	public static function material_tag( string $material ): string {
		return substr( preg_replace( '/[^A-Z0-9]/', '', strtoupper( remove_accents( $material ) ) ), 0, 6 );
	}

	private static function customer( \WC_Order $order ): string {
		return trim( $order->get_formatted_shipping_full_name() ) ?: ( trim( $order->get_formatted_billing_full_name() ) ?: (string) $order->get_billing_email() );
	}

	/** @return int[] the box: root first, then live paid add-ons. */
	private static function box_ids( \WC_Order $order ): array {
		$ids = class_exists( 'YeffoPrint_Order_Addon_Shipping' ) ? YeffoPrint_Order_Addon_Shipping::group_ids( $order ) : [ $order->get_id() ];
		return array_values( array_filter( $ids, static function ( int $id ) use ( $order ): bool {
			if ( $id === $order->get_id() ) {
				return true;
			}
			$o = wc_get_order( $id );
			return $o instanceof \WC_Order && $o->is_paid() && ! in_array( $o->get_status(), [ 'cancelled', 'refunded', 'failed', 'trash', 'checkout-draft' ], true );
		} ) );
	}

	/** @return \WP_REST_Response|\WP_Error */
	public function get_box( \WP_REST_Request $request ) {
		$order = function_exists( 'wc_get_order' ) ? wc_get_order( (int) $request['id'] ) : null;
		if ( ! $order instanceof \WC_Order ) {
			return new \WP_Error( 'yeffoprint_order_not_found', __( 'No order with that number.', 'yeffoprint-core' ), [ 'status' => 404 ] );
		}
		$ids  = self::box_ids( $order );
		$root = wc_get_order( $ids[0] ) ?: $order;
		$lines  = [];
		$orders = [];
		foreach ( $ids as $id ) {
			$o = wc_get_order( $id );
			if ( ! $o instanceof \WC_Order ) {
				continue;
			}
			$orders[] = [
				'id'       => $o->get_id(),
				'number'   => (string) $o->get_order_number(),
				'customer' => self::customer( $o ),
				'status'   => $o->get_status(),
				'addon'    => $o->get_id() !== $root->get_id(),
			];
			$sheet = YeffoPrint_Order_Design_Sheet::sheet( $o );
			foreach ( $sheet['labels'] as $label ) {
				$lines[] = [
					'id'       => 'L:' . $o->get_id() . ':' . $label['key'],
					'order_id' => $o->get_id(),
					'kind'     => 'label',
					'title'    => YeffoPrint_Order_Remakes::label_title( $label ),
					'detail'   => trim( implode( ' · ', array_filter( [ $label['name'], $label['size'], $label['material'] ] ) ) ),
					'material' => (string) $label['material'],
					'tag'      => self::material_tag( (string) $label['material'] ),
					'quantity' => (int) $label['quantity'],
				];
			}
			foreach ( $sheet['other_items'] as $i => $item ) {
				$lines[] = [
					'id'       => 'O:' . $o->get_id() . ':' . $i,
					'order_id' => $o->get_id(),
					'kind'     => 'other',
					'title'    => (string) $item['name'],
					'detail'   => implode( ' · ', array_slice( array_map( static fn( array $d ): string => $d['value'], (array) $item['details'] ), 0, 3 ) ),
					'material' => '',
					'tag'      => '',
					'quantity' => (int) $item['quantity'],
				];
			}
		}
		$lines[] = [
			'id'       => 'S:' . $root->get_id(),
			'order_id' => $root->get_id(),
			'kind'     => 'slip',
			'title'    => __( 'Packing slip + insert', 'yeffoprint-core' ),
			'detail'   => __( 'every order', 'yeffoprint-core' ),
			'material' => '',
			'tag'      => '',
			'quantity' => 1,
		];

		$saved = $root->get_meta( self::META, true );
		$saved = is_array( $saved ) ? $saved : [];
		return rest_ensure_response( [
			'id'              => $root->get_id(),
			'asked'           => $order->get_id(),
			'number'          => (string) $root->get_order_number(),
			'customer'        => self::customer( $root ),
			'status'          => $root->get_status(),
			'status_label'    => wc_get_order_status_name( $root->get_status() ),
			'shipping_method' => $root->get_shipping_method(),
			'orders'          => $orders,
			'lines'           => $lines,
			'checked'         => array_values( array_intersect( (array) ( $saved['checked'] ?? [] ), array_column( $lines, 'id' ) ) ),
			'done'            => ! empty( $saved['done'] ),
			'short'           => (string) ( $saved['short'] ?? '' ),
			'shippable'       => in_array( $root->get_status(), [ 'processing', 'in-production', 'curing', 'preparing', 'on-hold' ], true ),
		] );
	}

	/** @return \WP_REST_Response|\WP_Error */
	public function save_box( \WP_REST_Request $request ) {
		$order = function_exists( 'wc_get_order' ) ? wc_get_order( (int) $request['id'] ) : null;
		if ( ! $order instanceof \WC_Order ) {
			return new \WP_Error( 'yeffoprint_order_not_found', __( 'No order with that number.', 'yeffoprint-core' ), [ 'status' => 404 ] );
		}
		$ids  = self::box_ids( $order );
		$root = wc_get_order( $ids[0] ) ?: $order;
		$prev = $root->get_meta( self::META, true );
		$prev = is_array( $prev ) ? $prev : [];

		$checked = array_values( array_unique( array_filter( array_map( static fn( $v ): string => preg_replace( '/[^A-Za-z0-9:]/', '', (string) $v ), (array) $request->get_param( 'checked' ) ) ) ) );
		$done    = (bool) $request->get_param( 'done' );
		$short   = mb_substr( sanitize_text_field( (string) $request->get_param( 'short' ) ), 0, 300 );
		$row     = [
			'checked' => array_slice( $checked, 0, 500 ),
			'at'      => time(),
			'done'    => $done,
			'short'   => $short,
		];
		$root->update_meta_data( self::META, $row );
		if ( $done && empty( $prev['done'] ) ) {
			$root->add_order_note( '' !== $short
				/* translators: %s: what's missing */
				? sprintf( __( 'Packed short (scan-to-pack): %s', 'yeffoprint-core' ), $short )
				: __( 'Packed: every item checked (scan-to-pack).', 'yeffoprint-core' ) );
		}
		$root->save();
		$again = new \WP_REST_Request( 'GET' );
		$again->set_url_params( [ 'id' => $root->get_id() ] );
		return $this->get_box( $again );
	}

	/** @return \WP_REST_Response|\WP_Error */
	public function get_today( \WP_REST_Request $request ) {
		$since  = ( new \DateTimeImmutable( 'today', wp_timezone() ) )->getTimestamp();
		$orders = wc_get_orders( [
			'limit'        => 60,
			'type'         => 'shop_order',
			'meta_key'     => self::META, // phpcs:ignore WordPress.DB.SlowDBQuery
			'meta_compare' => 'EXISTS',
			'date_modified' => '>=' . $since,
			'orderby'      => 'modified',
			'order'        => 'DESC',
		] );
		$rows = [];
		foreach ( $orders as $o ) {
			$saved = $o->get_meta( self::META, true );
			if ( ! is_array( $saved ) || (int) ( $saved['at'] ?? 0 ) < $since ) {
				continue;
			}
			$rows[] = [
				'id'       => $o->get_id(),
				'number'   => (string) $o->get_order_number(),
				'customer' => self::customer( $o ),
				'checked'  => count( (array) ( $saved['checked'] ?? [] ) ),
				'done'     => ! empty( $saved['done'] ),
				'short'    => (string) ( $saved['short'] ?? '' ),
				'at'       => (int) $saved['at'],
			];
		}
		return rest_ensure_response( [ 'packed' => $rows ] );
	}
}
