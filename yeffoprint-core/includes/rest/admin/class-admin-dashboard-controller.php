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


	/**
	 * Shipped Packages is the only list on the Today screen with no full
	 * screen behind it, so it has no 25-row cap: Jeff reported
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
			'shipped_packages'          => $shipped['rows'],
			'shipped_orders_total'      => $shipped['total'],
			'shipped_orders_loaded'     => $shipped['loaded'],
			// Direct request: "add upcoming/overdue milestones onto my main
			// dashboard so I can see those at a glance" — see
			// YeffoPrint_Web_Design_Project_Meta::get_milestone_alerts()'s
			// own docblock for how "upcoming" is defined.
			'web_design_milestones'    => class_exists( 'YeffoPrint_Web_Design_Project_Meta' ) ? YeffoPrint_Web_Design_Project_Meta::get_milestone_alerts() : [],
			// Direct request: Dose Tracker usage at a glance. Totals only —
			// YeffoPrint_Tracker_Usage never returns anyone's own entries.
			'tracker_usage'            => class_exists( 'YeffoPrint_Tracker_Usage' ) ? YeffoPrint_Tracker_Usage::summary() : null,
		] );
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




}
