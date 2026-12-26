<?php
/**
 * Scan-to-pack (direct request 2026-12-16, "Scan an order at the packing
 * station to verify that every expected item is accounted for before
 * shipping"; mockups/brand-studio-profit/4a-4b).
 *
 * Orders › Pack (next/pack.js). Every print run sheet block starts with a
 * QR code in its header line (label-print.js) that reads
 * "P<order id>:<MATERIAL>" (material upper-case letters and digits, first
 * 6). Scanning one, with a USB scanner or the phone camera, opens that
 * order's checklist and ticks its labels on that material. Typing an
 * order number ("YP-1188" or "1188") opens it too. Linked add-on orders
 * that ship in the same box are packed together.
 *
 * - GET  /admin/next/pack                  packed today
 * - GET  /admin/next/pack/(?P<id>\d+)      the box: every order in its add-on group and what goes in
 * - POST /admin/next/pack/(?P<id>\d+)      { checked: [line ids], scanned: [sheets], done: bool, short: "note" }
 *
 * Saved on the root order as META ({ checked, scanned, at, done, short }),
 * with an order note when it's packed or packed short.
 *
 * Numbered sheets (direct request 2026-12-20, "each sheet has to be
 * scanned"): when an order's material takes more than one panel or sheet,
 * each header reads "P1188:WHITEG:2/3" and the scanner (dashboard or
 * station) ticks that material's labels only once sheets 1 to 3 are all
 * in. scanned keeps the sheets seen so far ("1188:WHITEG:2/3",
 * "1188R1:WHITEG:1/2") so a reload or the other screen carries on.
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
		// A remake's own box: /admin/next/pack/1188-R1 (and /ship).
		register_rest_route( self::NAMESPACE, '/admin/next/pack/(?P<id>\d+)-(?P<remake>[Rr]\d{1,3})', [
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
		register_rest_route( self::NAMESPACE, '/admin/next/pack/(?P<id>\d+)-(?P<remake>[Rr]\d{1,3})/ship', [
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

	/**
	 * The remake a /pack/1188-R1 route names.
	 *
	 * @return array{0:\WC_Order,1:array}|\WP_Error|null null when the route names none.
	 */
	private static function remake_for( \WP_REST_Request $request ) {
		$id = strtoupper( (string) ( $request['remake'] ?? '' ) );
		if ( '' === $id ) {
			return null;
		}
		$order  = function_exists( 'wc_get_order' ) ? wc_get_order( (int) $request['id'] ) : null;
		$remake = $order instanceof \WC_Order ? YeffoPrint_Order_Remakes::find( $order, $id ) : null;
		if ( ! $remake ) {
			return new \WP_Error( 'yeffoprint_remake_missing', __( 'That remake could not be found.', 'yeffoprint-core' ), [ 'status' => 404 ] );
		}
		return [ $order, $remake ];
	}

	/** @return \WP_REST_Response|\WP_Error */
	public function ship_quote( \WP_REST_Request $request ) {
		$rm = self::remake_for( $request );
		if ( is_wp_error( $rm ) ) {
			return $rm;
		}
		if ( $rm ) {
			return rest_ensure_response( array_merge( [ 'id' => $rm[0]->get_id(), 'remake' => $rm[1]['id'] ], YeffoPrint_Station_Auto_Ship::quote( $rm[0], (array) ( $rm[1]['pack'] ?? [] ), $rm[1] ) ) );
		}
		$root = self::root_for( (int) $request['id'] );
		if ( is_wp_error( $root ) ) {
			return $root;
		}
		return rest_ensure_response( array_merge( [ 'id' => $root->get_id() ], YeffoPrint_Station_Auto_Ship::quote( $root, self::order_box( $root ) ) ) );
	}

	/** @return \WP_REST_Response|\WP_Error */
	public function ship_buy( \WP_REST_Request $request ) {
		$rm = self::remake_for( $request );
		if ( is_wp_error( $rm ) ) {
			return $rm;
		}
		if ( $rm ) {
			[ $order, $remake ] = $rm;
			if ( $request->get_param( 'reprint' ) ) {
				$tracking = (string) ( $remake['tracking'] ?? '' );
				$queue    = YeffoPrint_Admin_Print_Queue_Controller::instance();
				if ( '' === $tracking || ! $queue ) {
					return new \WP_Error( 'yeffoprint_label_not_found', __( 'This remake has no shipping label to print.', 'yeffoprint-core' ), [ 'status' => 404 ] );
				}
				$job = $queue->queue_label( $order, $tracking );
				if ( is_wp_error( $job ) ) {
					return $job;
				}
				return rest_ensure_response( [ 'id' => $order->get_id(), 'remake' => $remake['id'], 'job' => $job, 'label' => [ 'tracking_number' => $tracking ] ] );
			}
			$result = YeffoPrint_Station_Auto_Ship::buy(
				$order,
				(array) ( $remake['pack'] ?? [] ),
				sanitize_text_field( (string) $request->get_param( 'rate_id' ) ),
				(bool) $request->get_param( 'confirm' ),
				$remake
			);
			if ( is_wp_error( $result ) ) {
				return $result;
			}
			return rest_ensure_response( array_merge( [ 'id' => $order->get_id(), 'remake' => $remake['id'] ], $result ) );
		}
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
			self::order_box( $root ),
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

	/** @return int[] the box: root first, then the linked orders that ship with it. */
	private static function box_ids( \WC_Order $order ): array {
		return class_exists( 'YeffoPrint_Order_Addon_Shipping' ) ? YeffoPrint_Order_Addon_Shipping::box_ids( $order ) : [ $order->get_id() ];
	}

	/**
	 * Stickers printed on ship panels, whose header code ticks them like
	 * labels: item id => [ material, tag ]. One sent to VersaWorks on its
	 * own has its own code (YeffoPrint_Cut_Pdf::solo_tag()). Die-cut
	 * outlines, sheets, decals and skins print without a code, so they
	 * stay a tap.
	 *
	 * @return array<int, array{material:string, tag:string}>
	 */
	private static function sticker_tags( \WC_Order $order ): array {
		$solo = YeffoPrint_Order_Print_Progress::sent_alone( $order );
		$tags = [];
		foreach ( YeffoPrint_Order_Design_Sheet::run_stickers( $order ) as $sticker ) {
			if ( ! empty( $sticker['own_file'] ) ) {
				continue;
			}
			$item_id          = (int) substr( (string) $sticker['key'], strlen( 'sticker:' ) );
			$tags[ $item_id ] = [
				'material' => (string) $sticker['material'],
				'tag'      => in_array( $sticker['key'], $solo, true ) ? YeffoPrint_Cut_Pdf::solo_tag( $item_id ) : self::material_tag( (string) $sticker['material'] ),
			];
		}
		return $tags;
	}

	/** @return \WP_REST_Response|\WP_Error */
	public function get_box( \WP_REST_Request $request ) {
		$rm = self::remake_for( $request );
		if ( is_wp_error( $rm ) ) {
			return $rm;
		}
		if ( $rm ) {
			return rest_ensure_response( self::remake_box( $rm[0], $rm[1] ) );
		}
		$order = function_exists( 'wc_get_order' ) ? wc_get_order( (int) $request['id'] ) : null;
		if ( ! $order instanceof \WC_Order ) {
			return new \WP_Error( 'yeffoprint_order_not_found', __( 'No order with that number.', 'yeffoprint-core' ), [ 'status' => 404 ] );
		}
		return rest_ensure_response( self::order_box( $order ) );
	}

	/** An order's box: every order that ships with it and what goes in. */
	private static function order_box( \WC_Order $order ): array {
		$ids    = self::box_ids( $order );
		$root   = wc_get_order( $ids[0] ) ?: $order;
		$saved  = self::pack_state( $root );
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
			if ( $o->get_id() !== $root->get_id() ) {
				// Checked before it joined this box (save_box() moves it to the root).
				$own              = self::pack_state( $o );
				$saved['checked'] = array_merge( (array) ( $saved['checked'] ?? [] ), (array) ( $own['checked'] ?? [] ) );
				$saved['scanned'] = array_merge( (array) ( $saved['scanned'] ?? [] ), (array) ( $own['scanned'] ?? [] ) );
			}
			$stickers = self::sticker_tags( $o );
			foreach ( $sheet['other_items'] as $i => $item ) {
				$panel   = $stickers[ (int) $item['item_id'] ] ?? null;
				$lines[] = [
					'id'       => 'O:' . $o->get_id() . ':' . $i,
					'order_id' => $o->get_id(),
					'kind'     => $panel ? 'label' : 'other',
					'title'    => (string) $item['name'],
					'detail'   => implode( ' · ', array_slice( array_map( static fn( array $d ): string => $d['value'], (array) $item['details'] ), 0, 3 ) ),
					'material' => $panel['material'] ?? '',
					'tag'      => $panel['tag'] ?? '',
					'quantity' => (int) $item['quantity'],
				];
			}
		}
		// Remakes from the customer's other orders set to "With their next
		// order" go in this box (buy_label() ships them with it).
		foreach ( YeffoPrint_Order_Remakes::riding_with( $root ) as $ride ) {
			$number   = YeffoPrint_Order_Remakes::number( $ride['order'], $ride['remake'] );
			$orders[] = [
				'id'       => $ride['order']->get_id(),
				'remake'   => (string) $ride['remake']['id'],
				'number'   => $number,
				'customer' => self::customer( $ride['order'] ),
				'status'   => (string) $ride['remake']['status'],
				'addon'    => true,
			];
			foreach ( self::remake_lines( $ride['order'], $ride['remake'] ) as $line ) {
				$line['detail'] = trim( 'Remake ' . $number . ' · ' . $line['detail'], ' ·' );
				$lines[]        = $line;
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

		$checked   = array_values( array_unique( array_intersect( (array) ( $saved['checked'] ?? [] ), array_column( $lines, 'id' ) ) ) );
		$shippable = in_array( $root->get_status(), [ 'processing', 'in-production', 'curing', 'preparing', 'on-hold' ], true );
		$short     = (string) ( $saved['short'] ?? '' );
		return [
			'id'              => $root->get_id(),
			'path'            => (string) $root->get_id(),
			'remake'          => '',
			'asked'           => $order->get_id(),
			'number'          => (string) $root->get_order_number(),
			'customer'        => self::customer( $root ),
			'status'          => $root->get_status(),
			'status_label'    => wc_get_order_status_name( $root->get_status() ),
			'shipping_method' => $root->get_shipping_method(),
			'orders'          => $orders,
			'lines'           => $lines,
			'checked'         => $checked,
			'scanned'         => self::clean_scanned( $saved['scanned'] ?? [] ),
			// Packed before a linked order joined the box: there's more to check.
			'done'            => ! empty( $saved['done'] ) && ( ! $shippable || '' !== $short || count( $checked ) === count( $lines ) ),
			'short'           => $short,
			'shippable'       => $shippable,
		];
	}

	/** @return \WP_REST_Response|\WP_Error */
	public function save_box( \WP_REST_Request $request ) {
		$rm = self::remake_for( $request );
		if ( is_wp_error( $rm ) ) {
			return $rm;
		}
		$order = function_exists( 'wc_get_order' ) ? wc_get_order( (int) $request['id'] ) : null;
		if ( ! $order instanceof \WC_Order ) {
			return new \WP_Error( 'yeffoprint_order_not_found', __( 'No order with that number.', 'yeffoprint-core' ), [ 'status' => 404 ] );
		}
		if ( $rm ) {
			$root = $rm[0];
			$prev = (array) ( $rm[1]['pack'] ?? [] );
		} else {
			$ids  = self::box_ids( $order );
			$root = wc_get_order( $ids[0] ) ?: $order;
			$prev = self::pack_state( $root );
		}

		$checked = array_values( array_unique( array_filter( array_map( static fn( $v ): string => preg_replace( '/[^A-Za-z0-9:]/', '', (string) $v ), (array) $request->get_param( 'checked' ) ) ) ) );
		$done    = (bool) $request->get_param( 'done' );
		$short   = mb_substr( sanitize_text_field( (string) $request->get_param( 'short' ) ), 0, 300 );
		$scanned = (array) $request->get_param( 'scanned' );
		if ( ! $rm ) {
			$box = self::order_box( $order );
			if ( $order->get_id() !== $root->get_id() ) {
				// A screen opened before this order joined the root's box only knows its own lines.
				$checked = array_values( array_unique( array_merge( $box['checked'], $checked ) ) );
				$scanned = array_merge( $box['scanned'], $scanned );
			}
			$done = $done && ( '' !== $short || ! array_diff( array_column( $box['lines'], 'id' ), $checked ) );
		}
		$row     = [
			'checked' => array_slice( $checked, 0, 500 ),
			'scanned' => self::clean_scanned( $scanned ),
			'at'      => time(),
			'done'    => $done,
			'short'   => $short,
		];
		$what = '';
		if ( $rm ) {
			YeffoPrint_Order_Remakes::save_pack( $root, (string) $rm[1]['id'], $row );
			$what = 'Remake ' . YeffoPrint_Order_Remakes::number( $root, $rm[1] ) . ' ';
		} else {
			$root->update_meta_data( self::META, $row );
			foreach ( array_slice( $ids, 1 ) as $id ) {
				$linked = wc_get_order( $id );
				if ( $linked instanceof \WC_Order && self::pack_state( $linked ) ) {
					$linked->delete_meta_data( self::META );
					$linked->save_meta_data();
				}
			}
		}
		if ( $done && empty( $prev['done'] ) ) {
			$root->add_order_note( $what . ( '' !== $short
				/* translators: %s: what's missing */
				? sprintf( __( 'Packed short (scan-to-pack): %s', 'yeffoprint-core' ), $short )
				: __( 'Packed: every item checked (scan-to-pack).', 'yeffoprint-core' ) ) );
		}
		$root->save();
		$again = new \WP_REST_Request( 'GET' );
		$again->set_url_params( $rm ? [ 'id' => $root->get_id(), 'remake' => (string) $rm[1]['id'] ] : [ 'id' => $root->get_id() ] );
		return $this->get_box( $again );
	}

	/**
	 * Numbered sheets seen so far: "1188:WHITEG:2/3", "1188R1:WHITEG:1/2",
	 * "1188::2/3" (labels with no material). Anything else is dropped.
	 *
	 * @param mixed $list
	 * @return string[]
	 */
	public static function clean_scanned( $list ): array {
		$out = [];
		foreach ( (array) $list as $code ) {
			$code = strtoupper( trim( (string) $code ) );
			if ( preg_match( '/^(\d+)(R\d{1,3})?:([A-Z0-9]{0,6}):(\d{1,4})\/(\d{1,4})$/', $code, $m ) && (int) $m[4] >= 1 && (int) $m[4] <= (int) $m[5] ) {
				$out[ $code ] = true;
			}
		}
		return array_slice( array_keys( $out ), 0, 500 );
	}

	/** A remake's items as box lines (the order's frozen designs, the remake's quantities). */
	private static function remake_lines( \WC_Order $order, array $remake ): array {
		$by = [];
		foreach ( YeffoPrint_Order_Design_Sheet::sheet( $order )['labels'] as $label ) {
			$by[ $label['key'] ] = $label;
		}
		// Stickers printed on ship panels scan like labels; the rest is a tap.
		$panels = [];
		foreach ( YeffoPrint_Order_Design_Sheet::run_stickers( $order ) as $sticker ) {
			if ( empty( $sticker['own_file'] ) ) {
				$panels[ $sticker['key'] ] = true;
			}
		}
		$lines = [];
		foreach ( (array) $remake['items'] as $item ) {
			$label    = $by[ $item['key'] ] ?? null;
			$material = (string) ( $item['material'] ?? ( $label['material'] ?? '' ) );
			$scans    = isset( $panels[ $item['key'] ] ) || ! preg_match( '/^(sticker|item):/', (string) $item['key'] );
			$lines[]  = [
				'id'       => 'R:' . $order->get_id() . ':' . $remake['id'] . ':' . $item['key'],
				'order_id' => $order->get_id(),
				'remake'   => (string) $remake['id'],
				'kind'     => $scans ? 'label' : 'other',
				'title'    => (string) ( $item['title'] ?? '' ),
				'detail'   => $label ? trim( implode( ' · ', array_filter( [ $label['name'], $label['size'], $material ] ) ) ) : $material,
				'material' => $material,
				'tag'      => $scans ? self::material_tag( $material ) : '',
				'quantity' => (int) $item['qty'],
			];
		}
		if ( '' !== trim( (string) ( $remake['note'] ?? '' ) ) ) {
			$lines[] = [
				'id'       => 'N:' . $order->get_id() . ':' . $remake['id'],
				'order_id' => $order->get_id(),
				'remake'   => (string) $remake['id'],
				'kind'     => 'note',
				'title'    => __( 'Remake note', 'yeffoprint-core' ),
				'detail'   => (string) $remake['note'],
				'material' => '',
				'tag'      => '',
				'quantity' => 1,
			];
		}
		return $lines;
	}

	/** A remake's own box: its labels, note and packing slip, shipped on its own label. */
	private static function remake_box( \WC_Order $order, array $remake ): array {
		$number = YeffoPrint_Order_Remakes::number( $order, $remake );
		$lines  = self::remake_lines( $order, $remake );
		if ( 'next' !== ( $remake['ship'] ?? 'new' ) ) {
			$lines[] = [
				'id'       => 'S:' . $order->get_id() . ':' . $remake['id'],
				'order_id' => $order->get_id(),
				'remake'   => (string) $remake['id'],
				'kind'     => 'slip',
				'title'    => __( 'Packing slip', 'yeffoprint-core' ),
				'detail'   => __( 'this remake’s own slip', 'yeffoprint-core' ),
				'material' => '',
				'tag'      => '',
				'quantity' => 1,
			];
		}
		$saved  = (array) ( $remake['pack'] ?? [] );
		$status = (string) $remake['status'];
		return [
			'id'              => $order->get_id(),
			'path'            => $order->get_id() . '-' . $remake['id'],
			'remake'          => (string) $remake['id'],
			'remake_ship'     => (string) ( $remake['ship'] ?? 'new' ),
			'asked'           => $order->get_id(),
			'number'          => $number,
			'customer'        => self::customer( $order ),
			'status'          => $status,
			'status_label'    => YeffoPrint_Order_Remakes::STATUSES[ $status ] ?? $status,
			'shipping_method' => YeffoPrint_Order_Remakes::SHIPS[ $remake['ship'] ?? 'new' ] ?? '',
			'orders'          => [ [
				'id'       => $order->get_id(),
				'remake'   => (string) $remake['id'],
				'number'   => $number,
				'customer' => self::customer( $order ),
				'status'   => $status,
				'addon'    => false,
			] ],
			'lines'           => $lines,
			'checked'         => array_values( array_intersect( (array) ( $saved['checked'] ?? [] ), array_column( $lines, 'id' ) ) ),
			'scanned'         => self::clean_scanned( $saved['scanned'] ?? [] ),
			'done'            => ! empty( $saved['done'] ),
			'short'           => (string) ( $saved['short'] ?? '' ),
			'shippable'       => 'new' === ( $remake['ship'] ?? 'new' ) && in_array( $status, [ 'print', 'ready' ], true ),
			'tracking'        => (string) ( $remake['tracking'] ?? '' ),
		];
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
