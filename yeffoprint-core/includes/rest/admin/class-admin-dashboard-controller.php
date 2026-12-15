<?php
/**
 * Admin REST endpoint backing the app's real Dashboard home view
 * (docs/ARCHITECTURE.md, Phase 6) — the four sections
 * `YeffoPrint_Dashboard_Widgets` already renders server-side for the
 * classic reskin's Dashboard page (`includes/admin/class-dashboard-widgets.php`),
 * reached here over REST instead so the new app's client-side router
 * can render them without a page reload, plus one section that class
 * never had: Shipped Packages (package tracking, direct request).
 * Deliberately the same queries as that class, not a rewrite:
 * `wc_get_orders( status: 'processing' )` for Pending Orders, a
 * `_yp_status` meta query for the two CustomOrder pipeline sections,
 * `YeffoPrint_Maintenance_Sub_Meta::get_active()` for subscribers —
 * and `YeffoPrint_Dashboard_Widgets::due_date_days()` itself, reused
 * as-is, so the "N days overdue" threshold can never drift between the
 * old dashboard and this one.
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Admin_Dashboard_Controller {

	private const NAMESPACE = 'yeffoprint-core/v1';

	/** Same cap as YeffoPrint_Dashboard_Widgets::ROW_LIMIT — this is a glanceable summary, not a full list (each section's "View all" link goes to the full screen). */
	private const ROW_LIMIT = 25;

	/**
	 * Shipped Packages is the only list on the Today screen with no full
	 * screen behind it, so it isn't held to ROW_LIMIT: Jeff reported
	 * (2026-12-14) that busy weeks cut it off with no way to see the rest.
	 * The app shows the newest few and a "Show all" button; this cap only
	 * guards against a runaway list if delivery checks stop working.
	 */
	private const SHIPPED_LIMIT = 300;

	public function __construct() {
		add_action( 'rest_api_init', [ $this, 'register_routes' ] );
	}

	public function register_routes(): void {
		register_rest_route( self::NAMESPACE, '/admin/dashboard-summary', [
			'methods'             => \WP_REST_Server::READABLE,
			'callback'            => [ $this, 'get_summary' ],
			'permission_callback' => [ 'YeffoPrint_Rest_Security', 'admin_write' ],
		] );

		// Direct request, testing the just-shipped live-tracking feature:
		// staff don't want to wait for the next hourly
		// YeffoPrint_Order_Delivery_Status sweep — this runs the exact same
		// sweep synchronously and hands back the refreshed summary, so the
		// Shipped Packages panel's "Check tracking now" button can show
		// results immediately.
		register_rest_route( self::NAMESPACE, '/admin/dashboard/refresh-tracking', [
			'methods'             => \WP_REST_Server::CREATABLE,
			'callback'            => [ $this, 'refresh_tracking' ],
			'permission_callback' => [ 'YeffoPrint_Rest_Security', 'admin_write' ],
		] );
	}

	public function refresh_tracking(): \WP_REST_Response {
		( new YeffoPrint_Order_Delivery_Status() )->sweep();

		return $this->get_summary();
	}

	public function get_summary(): \WP_REST_Response {
		$shipped = $this->shipped_packages();

		return rest_ensure_response( [
			'due_date_days'             => YeffoPrint_Dashboard_Widgets::due_date_days(),
			'pending_orders'            => $this->pending_wc_orders(),
			'pending_orders_url'        => $this->orders_list_url(),
			'shipped_packages'          => $shipped['rows'],
			'shipped_orders_total'      => $shipped['total'],
			'shipped_orders_loaded'     => $shipped['loaded'],
			'pending_proofs'            => $this->custom_orders_by_status( 'design_in_progress' ),
			'awaiting_approval'         => $this->custom_orders_by_status( 'awaiting_approval' ),
			'maintenance_subscribers'   => $this->maintenance_subscribers(),
			// Direct request: "add upcoming/overdue milestones onto my main
			// dashboard so I can see those at a glance" — see
			// YeffoPrint_Web_Design_Project_Meta::get_milestone_alerts()'s
			// own docblock for how "upcoming" is defined.
			'web_design_milestones'    => class_exists( 'YeffoPrint_Web_Design_Project_Meta' ) ? YeffoPrint_Web_Design_Project_Meta::get_milestone_alerts() : [],
			// Site-wide (not per-row) — direct request: an In Production row's action
			// column offers "Print Shipping Label" (opening straight into the same
			// embedded WooCommerce Shipping form the drawer's own Shipping Label panel
			// uses, class-admin-order-controller.php's detail_payload()) instead of a
			// plain status pill, but only when that plugin is actually active.
			'shipping_label_available' => $this->is_shipping_plugin_active(),
			// Direct request: Dose Tracker usage at a glance. Totals only —
			// YeffoPrint_Tracker_Usage never returns anyone's own entries.
			'tracker_usage'            => class_exists( 'YeffoPrint_Tracker_Usage' ) ? YeffoPrint_Tracker_Usage::summary() : null,
		] );
	}

	/** Same is_plugin_active() check as class-admin-order-controller.php's own is_shipping_plugin_active() — duplicated rather than shared, matching orders_list_url() above already duplicating YeffoPrint_Dashboard_Widgets' own HPOS check; this is a site-wide flag here (one value for the whole summary), not per-order like that controller's own use of it. */
	private function is_shipping_plugin_active(): bool {
		if ( ! function_exists( 'is_plugin_active' ) ) {
			require_once ABSPATH . 'wp-admin/includes/plugin.php';
		}
		return is_plugin_active( 'woocommerce-shipping/woocommerce-shipping.php' );
	}

	/** Same HPOS-aware link YeffoPrint_Dashboard_Widgets::orders_list_url() builds — WooCommerce orders aren't part of this app's own rewrite, so this always points back out to classic wp-admin. */
	private function orders_list_url(): string {
		if ( class_exists( '\Automattic\WooCommerce\Utilities\OrderUtil' )
			&& \Automattic\WooCommerce\Utilities\OrderUtil::custom_orders_table_usage_is_enabled()
		) {
			return admin_url( 'admin.php?page=wc-orders' );
		}

		return admin_url( 'edit.php?post_type=shop_order' );
	}

	/**
	 * Direct report: the "Send to Printer" button used to make a row
	 * vanish from this panel entirely, since it only ever queried
	 * "processing" — once an order moved to "In Production"
	 * (class-order-production-status.php), staff lost track of it here.
	 * Now queries both pipeline stages before Shipped, and returns each
	 * row's own status so the frontend can show which is which and only
	 * offer "Send to Printer" on the ones still actually in Processing.
	 */
	/**
	 * "Ship it together" (direct request): flag Processing/In Production
	 * orders that share a root (YeffoPrint_Order_Addon::root_id_for())
	 * so the frontend can bracket them for packing. Grouping is computed
	 * only among orders already in this fetched page — if a root order
	 * has already shipped and dropped out of this list, its still-
	 * processing add-on just renders as a normal standalone row here.
	 * Documented scope limit (docs/ARCHITECTURE.md), not a bug: the
	 * order note class-order-addon-checkout.php writes on both orders at
	 * placement time is the durable record of the pairing either way.
	 */
	private function pending_wc_orders(): array {
		if ( ! function_exists( 'wc_get_orders' ) ) {
			return [];
		}

		$orders = wc_get_orders( [
			'type' => 'shop_order',
			'status'  => [ 'processing', YeffoPrint_Order_Production_Status::STATUS, YeffoPrint_Order_Curing_Status::STATUS ],
			'limit'   => self::ROW_LIMIT,
			'orderby' => 'date',
			'order'   => 'ASC',
		] );

		// Websites are never printed or shipped (class-order-design-status.php).
		$orders = array_values( array_filter( $orders, static function ( \WC_Order $order ): bool {
			return ! YeffoPrint_Web_Design_Project_Meta::is_web_design_order( $order );
		} ) );

		// Express orders (class-express-order.php) paid to skip the line,
		// so they go to the top — still oldest first within each group.
		$express = [];
		foreach ( $orders as $order ) {
			$express[ $order->get_id() ] = YeffoPrint_Express_Order::is_express( $order );
		}
		usort( $orders, static function ( \WC_Order $a, \WC_Order $b ) use ( $express ) {
			return (int) $express[ $b->get_id() ] <=> (int) $express[ $a->get_id() ];
		} );

		$root_ids      = [];
		$numbers_by_id = [];
		foreach ( $orders as $order ) {
			$root_ids[ $order->get_id() ]      = class_exists( 'YeffoPrint_Order_Addon' )
				? YeffoPrint_Order_Addon::root_id_for( $order )
				: $order->get_id();
			$numbers_by_id[ $order->get_id() ] = $order->get_order_number();
		}

		$groups = [];
		foreach ( $root_ids as $order_id => $root_id ) {
			$groups[ $root_id ][] = $order_id;
		}

		return array_map( function ( \WC_Order $order ) use ( $root_ids, $groups, $numbers_by_id, $express ) {
			// Overdue counts from payment, not creation (class-order-queue-date.php).
			$date     = YeffoPrint_Order_Queue_Date::get( $order );
			$order_id = $order->get_id();
			$group    = $groups[ $root_ids[ $order_id ] ] ?? [ $order_id ];

			$ship_group_key = count( $group ) > 1 ? $root_ids[ $order_id ] : null;

			return [
				'id'                 => $order_id,
				/* translators: %s: order number */
				'label'              => sprintf( __( 'Order %s', 'yeffoprint-core' ), $order->get_order_number() ),
				'customer'           => $order->get_formatted_billing_full_name() ?: $order->get_billing_email(),
				'edit_url'           => $order->get_edit_order_url(),
				'date'               => $date ? $date->date( 'c' ) : null,
				'status'             => $order->get_status(),
				'status_label'       => wc_get_order_status_name( $order->get_status() ),
				'express'            => $express[ $order_id ],
				'ship_group_key'     => $ship_group_key,
				'ship_group_numbers' => $ship_group_key
					? array_values( array_map( function ( $id ) use ( $numbers_by_id ) {
						return $numbers_by_id[ $id ];
					}, array_diff( $group, [ $order_id ] ) ) )
					: [],
			];
		}, $orders );
	}

	/**
	 * One row per shipment, not per order — a single order can carry more
	 * than one label (YeffoPrint_Order_Tracking::get_shipments() already
	 * returns every trackable one), and "all of my packages that have
	 * not been delivered yet" (direct request) means every physical
	 * package, not every order. No overdue-days flagging here unlike the
	 * other sections — that needs a real "label purchased" timestamp
	 * this store doesn't reliably have yet (WooCommerce Shipping's own
	 * label data only guarantees a tracking number, not a verified date
	 * field — see class-order-tracking.php's own docblock on staying
	 * conservative about that plugin's exact data shape), so the order
	 * date would just be a misleading proxy for "how long has this been
	 * in transit."
	 *
	 * `tracking_status`/`tracking_status_description`/`tracking_checked_at`
	 * — direct request: "I want live tracking to show for any orders that
	 * haven't been delivered." Reads YeffoPrint_Order_Delivery_Status's own
	 * stored last-known-good status rather than calling a carrier/Shippo
	 * live on every dashboard load — that class's hourly sweep (or the
	 * panel's own "Check tracking now" button, refresh_tracking() above)
	 * is what actually keeps this current.
	 */
	private function shipped_packages(): array {
		if ( ! function_exists( 'wc_get_orders' ) ) {
			return [ 'rows' => [], 'total' => 0, 'loaded' => 0 ];
		}

		// Newest first: the old oldest-first order plus the 25-row cap hid
		// the packages that had just gone out.
		$result = wc_get_orders( [
			'type'     => 'shop_order',
			'status'   => YeffoPrint_Order_Shipment_Status::STATUS,
			'limit'    => self::SHIPPED_LIMIT,
			'orderby'  => 'date',
			'order'    => 'DESC',
			'paginate' => true,
		] );
		$orders = $result->orders;

		$rows = [];
		foreach ( $orders as $order ) {
			foreach ( YeffoPrint_Order_Tracking::get_shipments( $order ) as $shipment ) {
				$status = YeffoPrint_Order_Delivery_Status::get_status( $order, $shipment['tracking_number'] );

				$rows[] = [
					// Direct report: clicking an order here landed on the classic WooCommerce
					// edit screen instead of this dashboard's own order-detail drawer — 'id'
					// (same field pending_wc_orders() rows already carry) is what the frontend's
					// existing [data-yp-wc-order] click handler needs to open that drawer instead.
					'id'                          => $order->get_id(),
					/* translators: %s: order number */
					'order_label'                 => sprintf( __( 'Order %s', 'yeffoprint-core' ), $order->get_order_number() ),
					'customer'                    => $order->get_formatted_billing_full_name() ?: $order->get_billing_email(),
					'edit_url'                    => $order->get_edit_order_url(),
					'carrier_label'               => $shipment['carrier_label'],
					'tracking_number'             => $shipment['tracking_number'],
					'tracking_url'                => $shipment['carrier_url'],
					'tracking_status'             => $status['status'] ?? null,
					'tracking_status_description' => $status['description'] ?? '',
					'tracking_checked_at'         => $status['checked_at'] ?? null,
					// Direct request: "can we add estimated delivery date". Shippo's
					// own estimate, stored by YeffoPrint_Order_Delivery_Status.
					'estimated_delivery'          => ( $status['eta'] ?? '' ) ?: null,
				];
			}
		}

		return [ 'rows' => $rows, 'total' => (int) $result->total, 'loaded' => count( $orders ) ];
	}

	private function custom_orders_by_status( string $status ): array {
		$query = new \WP_Query( [
			'post_type'      => 'yp_custom_order',
			'post_status'    => 'publish',
			'posts_per_page' => self::ROW_LIMIT,
			'orderby'        => 'date',
			'order'          => 'ASC',
			'meta_query'     => [
				[
					'key'   => YeffoPrint_Custom_Order_Meta::STATUS,
					'value' => $status,
				],
			],
		] );

		return array_map( function ( \WP_Post $post ) {
			$customer = get_post_meta( $post->ID, YeffoPrint_Custom_Order_Meta::CUSTOMER_NAME, true )
				?: get_post_meta( $post->ID, YeffoPrint_Custom_Order_Meta::CUSTOMER_EMAIL, true );
			$date = get_post_datetime( $post );

			return [
				'id'       => $post->ID,
				'label'    => html_entity_decode( get_the_title( $post ), ENT_QUOTES, 'UTF-8' ),
				'customer' => (string) $customer,
				'date'     => $date ? $date->format( 'c' ) : null,
			];
		}, $query->posts );
	}

	private function maintenance_subscribers(): array {
		if ( ! class_exists( 'YeffoPrint_Maintenance_Sub_Meta' ) ) {
			return [];
		}

		return array_map( function ( \WP_Post $post ) {
			return [
				'id'     => $post->ID,
				'name'   => html_entity_decode( get_the_title( $post ), ENT_QUOTES, 'UTF-8' ),
				'plan'   => (string) get_post_meta( $post->ID, YeffoPrint_Maintenance_Sub_Meta::PLAN_LABEL, true ),
				'renews' => (int) get_post_meta( $post->ID, YeffoPrint_Maintenance_Sub_Meta::CURRENT_PERIOD_END, true ) ?: null,
			];
		}, YeffoPrint_Maintenance_Sub_Meta::get_active() );
	}
}
