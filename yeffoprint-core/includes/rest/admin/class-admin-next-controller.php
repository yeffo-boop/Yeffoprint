<?php
/**
 * Data for the new admin app ("YeffoDesign (new)", direct request: "Can
 * this live as a separate app in the backend until I confirm all
 * functionality. Then we will remove the old."). Everything else the new
 * app shows comes from the same endpoints the current app already uses;
 * these three only back its new pieces:
 *
 * - `/admin/next/board` — the Production board. Every open order
 *   (unpaid, paid, in design, in production, plus anything shipped in the last
 *   SHIPPED_DAYS days), each placed in one board column. Paid orders are
 *   split by their custom design proof, read from the linked
 *   yp_custom_order the same way the Custom Orders screen does
 *   (`_yp_custom_order_id` item meta → `_yp_status`).
 * - `/admin/next/stats` — the Today screen's revenue and order counts.
 * - `/admin/next/switches` — the Settings hub's quick switches. Writes
 *   only the one option it is sent, unlike `/admin/settings`, which
 *   saves the whole Settings form at once.
 * - `/admin/next/push` — this device's phone alerts on/off, plus a test
 *   alert (class-admin-push.php).
 * - `/admin/next/catalog` — the Catalog hub's counts per tile ("23 live")
 *   and its best sellers table.
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Admin_Next_Controller {

	private const NAMESPACE = 'yeffoprint-core/v1';

	/** How far back the board's Shipped column reaches. */
	private const SHIPPED_DAYS = 14;

	/** How far back the Catalog hub's best sellers table reaches. */
	private const BEST_SELLER_DAYS = 30;

	/** Statuses that mean the customer has paid. Revenue on Today only counts these. */
	private const PAID_STATUSES = [ 'processing', 'in-design', 'in-production', 'curing', 'preparing', 'shipped', 'completed' ];

	public function __construct() {
		add_action( 'rest_api_init', [ $this, 'register_routes' ] );
	}

	public function register_routes(): void {
		register_rest_route( self::NAMESPACE, '/admin/next/board', [
			'methods'             => \WP_REST_Server::READABLE,
			'callback'            => [ $this, 'get_board' ],
			'permission_callback' => [ 'YeffoPrint_Rest_Security', 'admin_write' ],
		] );

		register_rest_route( self::NAMESPACE, '/admin/next/stats', [
			'methods'             => \WP_REST_Server::READABLE,
			'callback'            => [ $this, 'get_stats' ],
			'permission_callback' => [ 'YeffoPrint_Rest_Security', 'admin_write' ],
		] );

		register_rest_route( self::NAMESPACE, '/admin/next/switches', [
			[
				'methods'             => \WP_REST_Server::READABLE,
				'callback'            => [ $this, 'get_switches' ],
				'permission_callback' => [ 'YeffoPrint_Rest_Security', 'admin_write' ],
			],
			[
				'methods'             => \WP_REST_Server::CREATABLE,
				'callback'            => [ $this, 'save_switch' ],
				'permission_callback' => [ 'YeffoPrint_Rest_Security', 'admin_write' ],
			],
		] );
		register_rest_route( self::NAMESPACE, '/admin/next/push', [
			[
				'methods'             => \WP_REST_Server::READABLE,
				'callback'            => [ $this, 'get_push' ],
				'permission_callback' => [ 'YeffoPrint_Rest_Security', 'admin_write' ],
			],
			[
				'methods'             => \WP_REST_Server::CREATABLE,
				'callback'            => [ $this, 'save_push' ],
				'permission_callback' => [ 'YeffoPrint_Rest_Security', 'admin_write' ],
			],
		] );

		register_rest_route( self::NAMESPACE, '/admin/next/catalog', [
			'methods'             => \WP_REST_Server::READABLE,
			'callback'            => [ $this, 'get_catalog' ],
			'permission_callback' => [ 'YeffoPrint_Rest_Security', 'admin_write' ],
		] );

		register_rest_route( self::NAMESPACE, '/admin/next/push/test', [
			'methods'             => \WP_REST_Server::CREATABLE,
			'callback'            => [ $this, 'test_push' ],
			'permission_callback' => [ 'YeffoPrint_Rest_Security', 'admin_write' ],
		] );
	}

	/** @return \WP_REST_Response|\WP_Error */
	public function get_board() {
		if ( ! function_exists( 'wc_get_orders' ) ) {
			return new \WP_Error( 'yeffoprint_woocommerce_inactive', __( 'WooCommerce is not active.', 'yeffoprint-core' ), [ 'status' => 500 ] );
		}

		$open = wc_get_orders( [
			'type' => 'shop_order',
			'status'  => [ 'pending', 'on-hold', 'processing', YeffoPrint_Order_Design_Status::STATUS, YeffoPrint_Order_Production_Status::STATUS, YeffoPrint_Order_Curing_Status::STATUS, YeffoPrint_Order_Preparing_Status::STATUS ],
			'limit'   => 200,
			'orderby' => 'date',
			'order'   => 'ASC',
		] );

		$shipped = wc_get_orders( [
			'type' => 'shop_order',
			'status'        => YeffoPrint_Order_Shipment_Status::STATUS,
			'limit'         => 100,
			'orderby'       => 'modified',
			'order'         => 'DESC',
			'date_modified' => '>' . ( time() - self::SHIPPED_DAYS * DAY_IN_SECONDS ),
		] );

		$cards = array_map( [ $this, 'card_payload' ], array_merge( $open, $shipped ) );
		$cards = self::link_addon_groups( $cards );

		// Express orders first in every column, oldest first after that.
		// An add-on sorts by its original order (same box), so it sits
		// right under it instead of further down the column.
		usort( $cards, static function ( array $a, array $b ): int {
			if ( $a['sort_express'] !== $b['sort_express'] ) {
				return $a['sort_express'] ? -1 : 1;
			}
			return strcmp( (string) $a['sort_date'], (string) $b['sort_date'] )
				?: strcmp( (string) $a['queue_date'], (string) $b['queue_date'] );
		} );

		return rest_ensure_response( [
			'orders'       => $cards,
			'shipped_days' => self::SHIPPED_DAYS,
			'remakes'      => self::open_remakes(),
		] );
	}

	/**
	 * Direct request (2026-12-16, "They need to show up in the queue on the
	 * today screen"): remakes waiting to print or ship live on shipped
	 * orders, so the open-order cards never showed them. Today's queue
	 * lists these alongside the orders.
	 *
	 * @return array<int, array<string, mixed>>
	 */
	private static function open_remakes(): array {
		$orders = wc_get_orders( [
			'limit'        => 100,
			'type'         => 'shop_order',
			'meta_key'     => YeffoPrint_Order_Remakes::META_REMAKES, // phpcs:ignore WordPress.DB.SlowDBQuery
			'meta_compare' => 'EXISTS',
			'orderby'      => 'date',
			'order'        => 'ASC',
		] );
		$out = [];
		foreach ( $orders as $order ) {
			// Labels bought before buy_label() marked remakes shipped
			// (0.9.48): a live label newer than the remake shipped it.
			$last_label = YeffoPrint_Order_Remakes::last_label_time( $order );
			if ( $last_label > 0 && YeffoPrint_Order_Remakes::ship_open( $order, '', $last_label ) ) {
				$order->save();
			}
			foreach ( YeffoPrint_Order_Remakes::remakes( $order ) as $remake ) {
				$status = (string) ( $remake['status'] ?? '' );
				if ( ! in_array( $status, [ 'print', 'ready' ], true ) ) {
					continue;
				}
				$out[] = [
					'order_id' => $order->get_id(),
					'id'       => (string) $remake['id'],
					'number'   => YeffoPrint_Order_Remakes::number( $order, $remake ),
					'status'   => $status,
					'ship'     => (string) ( $remake['ship'] ?? 'new' ),
					'pieces'   => (int) ( $remake['pieces'] ?? 0 ),
					'noun'     => YeffoPrint_Order_Remakes::noun( (array) $remake['items'] ),
					// false: only things made by hand are left (3D prints).
					'runs'     => YeffoPrint_Order_Remakes::in_print_runs( $remake ),
					'customer' => trim( $order->get_formatted_shipping_full_name() ) ?: ( trim( $order->get_formatted_billing_full_name() ) ?: $order->get_billing_email() ),
					'created'  => gmdate( 'c', (int) ( $remake['created'] ?? time() ) ),
					'note'     => (string) ( $remake['note'] ?? '' ),
					'packed'   => ! empty( $remake['pack']['done'] ),
				];
			}
		}
		return $out;
	}

	/**
	 * Direct report: an add-on order (YeffoPrint_Order_Addon) sat lower on
	 * the board as a separate card with nothing tying it to the original,
	 * so its labels were never made before the original's label was
	 * bought. Gives every card in a group 'linked' (the other cards in it)
	 * and the original's sort position. Grouped among the fetched cards
	 * only: a group's orders are all open or recently shipped together.
	 *
	 * @param array<int, array<string, mixed>> $cards
	 * @return array<int, array<string, mixed>>
	 */
	private static function link_addon_groups( array $cards ): array {
		$by_id  = [];
		$groups = [];
		foreach ( $cards as $card ) {
			$by_id[ $card['id'] ]         = $card;
			$groups[ $card['root_id'] ][] = $card['id'];
		}

		foreach ( $cards as $i => $card ) {
			$root = $by_id[ $card['root_id'] ] ?? $card;

			$cards[ $i ]['sort_express'] = $card['express'] || $root['express'];
			$cards[ $i ]['sort_date']    = $root['queue_date'];
			$cards[ $i ]['linked']       = [];
			foreach ( $groups[ $card['root_id'] ] as $id ) {
				if ( $id === $card['id'] ) {
					continue;
				}
				$other = $by_id[ $id ];
				$cards[ $i ]['linked'][] = [
					'id'            => $other['id'],
					'number'        => $other['number'],
					'role'          => $other['id'] === $card['root_id'] ? 'original' : 'add-on',
					'column'        => $other['column'],
					'status_label'  => $other['status_label'],
					'label_summary' => $other['label_summary'],
				];
			}
		}

		return array_map( static function ( array $card ): array {
			unset( $card['root_id'] );
			return $card;
		}, $cards );
	}

	private function card_payload( \WC_Order $order ): array {
		$status     = $order->get_status();
		$proof      = $this->proof_stage( $order );
		$items      = array_values( $order->get_items() );
		$first_name = $items ? $items[0]->get_name() : '';
		$more       = max( 0, count( $items ) - 1 );
		$date       = $order->get_date_created();

		if ( in_array( $status, [ 'pending', 'on-hold' ], true ) ) {
			$column = 'unpaid';
		} elseif ( YeffoPrint_Order_Design_Status::STATUS === $status
			|| ( 'processing' === $status && YeffoPrint_Web_Design_Project_Meta::is_web_design_order( $order ) ) ) {
			// Websites are built, never printed or shipped.
			$column = 'design';
		} elseif ( 'processing' === $status ) {
			$column = 'needs_proof' === $proof ? 'proof' : ( 'proof_sent' === $proof ? 'approval' : 'ready' );
		} elseif ( YeffoPrint_Order_Production_Status::STATUS === $status ) {
			$column = 'printing';
		} elseif ( YeffoPrint_Order_Curing_Status::STATUS === $status ) {
			$column = 'curing';
		} elseif ( YeffoPrint_Order_Preparing_Status::STATUS === $status ) {
			$column = 'preparing';
		} else {
			$column = 'shipped';
		}

		return [
			'id'             => $order->get_id(),
			'number'         => $order->get_order_number(),
			// Add-on group (link_addon_groups()); removed before it's sent.
			'root_id'        => class_exists( 'YeffoPrint_Order_Addon' ) ? YeffoPrint_Order_Addon::root_id_for( $order ) : $order->get_id(),
			'status'         => $status,
			'status_label'   => wc_get_order_status_name( $status ),
			'column'         => $column,
			'proof'          => $proof,
			'date'           => $date ? $date->format( 'c' ) : null,
			'date_paid'      => $order->get_date_paid() ? $order->get_date_paid()->format( 'c' ) : null,
			// Queue age, Late tag and column order count from payment (class-order-queue-date.php).
			'queue_date'     => YeffoPrint_Order_Queue_Date::iso( $order ),
			'customer'       => trim( $order->get_formatted_billing_full_name() ) ?: $order->get_billing_email(),
			'items'          => $first_name . ( $more ? sprintf( ' + %d more', $more ) : '' ),
			// "120 labels · 20 stickers" (class-order-label-count.php); '' for orders with no labels.
			'label_summary'  => YeffoPrint_Order_Label_Count::summary( $order ),
			// {labels, stickers}: orders with labels (or sticker_files) print from Print runs, the rest are marked by hand.
			'label_totals'   => YeffoPrint_Order_Label_Count::totals( $order ),
			// Stickers with a site-made print file: they print from Print runs too.
			'sticker_files'  => count( YeffoPrint_Order_Print_Progress::sticker_lines( $order ) ),
			'total'          => (float) $order->get_total(),
			'express'        => YeffoPrint_Express_Order::is_express( $order ),
			// Holographic, not Express: ships a day later (24h cure), so it's due a day later too.
			'holo_cure'      => YeffoPrint_Holographic_Vinyl::needs_cure_day( $order ),
			'curing_ready_at' => YeffoPrint_Order_Curing_Status::ready_at( $order ),
			// Ship date shown at checkout (production time) and whether it's at risk.
			'promise' => YeffoPrint_Production_Time::promise( $order ),
			'express_waiting' => YeffoPrint_Telegram_Express_Alerts::is_waiting( $order ),
			'change_requested' => null !== YeffoPrint_Order_Label_Changes::get_request( $order ),
			'payment_method' => $order->get_payment_method_title(),
			'shipping'       => $order->get_shipping_method(),
		];
	}

	/**
	 * 'needs_proof' while any linked custom design still owes a proof,
	 * 'proof_sent' while one waits on the customer, '' otherwise (no
	 * custom design on the order, or every proof is approved).
	 */
	private function proof_stage( \WC_Order $order ): string {
		$stage = '';
		foreach ( $order->get_items() as $item ) {
			$custom_order_id = (int) $item->get_meta( '_yp_custom_order_id' );
			if ( ! $custom_order_id ) {
				continue;
			}
			$status = (string) get_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::STATUS, true );
			if ( in_array( $status, [ 'design_in_progress', 'proof_ready' ], true ) ) {
				return 'needs_proof';
			}
			if ( 'awaiting_approval' === $status ) {
				$stage = 'proof_sent';
			}
		}
		return $stage;
	}

	/** @return \WP_REST_Response|\WP_Error */
	public function get_stats() {
		if ( ! function_exists( 'wc_get_orders' ) ) {
			return new \WP_Error( 'yeffoprint_woocommerce_inactive', __( 'WooCommerce is not active.', 'yeffoprint-core' ), [ 'status' => 500 ] );
		}

		$timezone    = wp_timezone();
		$today_start = new \DateTimeImmutable( 'today', $timezone );
		$range_start = $today_start->modify( '-13 days' );

		$orders = wc_get_orders( [
			'type' => 'shop_order',
			'status'       => array_merge( self::PAID_STATUSES, [ 'pending', 'on-hold' ] ),
			'limit'        => -1,
			'date_created' => '>=' . $range_start->getTimestamp(),
		] );

		$days = [];
		for ( $i = 0; $i < 14; $i++ ) {
			$days[ $range_start->modify( "+{$i} days" )->format( 'Y-m-d' ) ] = [ 'revenue' => 0.0, 'orders' => 0 ];
		}

		foreach ( $orders as $order ) {
			$created = $order->get_date_created();
			if ( ! $created ) {
				continue;
			}
			$key = $created->setTimezone( $timezone )->format( 'Y-m-d' );
			if ( ! isset( $days[ $key ] ) ) {
				continue;
			}
			$days[ $key ]['orders']++;
			if ( in_array( $order->get_status(), self::PAID_STATUSES, true ) ) {
				$days[ $key ]['revenue'] += (float) $order->get_total();
			}
		}

		$series = [];
		foreach ( $days as $date => $day ) {
			$series[] = [ 'date' => $date, 'revenue' => round( $day['revenue'], 2 ), 'orders' => $day['orders'] ];
		}

		$today     = $series[13];
		$last_week = $series[6];
		$week      = array_slice( $series, 7 );

		return rest_ensure_response( [
			'revenue_today'      => $today['revenue'],
			'revenue_last_week'  => $last_week['revenue'],
			'orders_today'       => $today['orders'],
			'revenue_7_days'     => round( array_sum( array_column( $week, 'revenue' ) ), 2 ),
			'days'               => $week,
			'in_production'      => count( wc_get_orders( [ 'type' => 'shop_order', 'status' => YeffoPrint_Order_Production_Status::STATUS, 'limit' => -1, 'return' => 'ids' ] ) ),
			'currency_symbol'    => html_entity_decode( get_woocommerce_currency_symbol() ),
		] );
	}

	/** Option name for each quick switch, plus what an unset option means. */
	private function switches(): array {
		return [
			'sales_paused' => [ YeffoPrint_Sales_Pause::ENABLED_OPTION, false ],
			'order_minimum' => [ YeffoPrint_Order_Minimum::ENABLED_OPTION, true ],
			'away_mode'    => [ YeffoPrint_Admin_Menu::AWAY_MODE_ENABLED_OPTION, false ],
			'express'      => [ YeffoPrint_Admin_Menu::EXPRESS_ENABLED_OPTION, true ],
			'local_pickup' => [ YeffoPrint_Local_Pickup::ENABLED_OPTION, false ],
			'live_rates'   => [ YeffoPrint_Live_Shipping_Rates::ENABLED_OPTION, false ],
			'production_time' => [ YeffoPrint_Production_Time::ENABLED_OPTION, false ],
			'promo'        => [ YeffoPrint_Admin_Menu::PROMO_ENABLED_OPTION, false ],
		];
	}

	public function get_switches(): \WP_REST_Response {
		$values = [];
		foreach ( $this->switches() as $key => [ $option, $default ] ) {
			$values[ $key ] = (bool) get_option( $option, $default );
		}
		return rest_ensure_response( $values );
	}

	/** @return \WP_REST_Response|\WP_Error */
	public function save_switch( \WP_REST_Request $request ) {
		$params   = $request->get_json_params() ?: [];
		$key      = sanitize_key( (string) ( $params['key'] ?? '' ) );
		$switches = $this->switches();

		if ( ! isset( $switches[ $key ] ) ) {
			return new \WP_Error( 'yeffoprint_invalid_switch', __( 'Unknown switch.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}

		// Int, not bool: update_option( key, false ) never creates a missing row, so
		// Express (on when unset) could never be switched off.
		update_option( $switches[ $key ][0], (int) ! empty( $params['value'] ) );

		return $this->get_switches();
	}

	public function get_push(): \WP_REST_Response {
		$subs = YeffoPrint_Admin_Push::subscriptions( get_current_user_id() );
		return rest_ensure_response( [
			'available'  => YeffoPrint_Admin_Push::available(),
			'public_key' => YeffoPrint_Admin_Push::available() ? YeffoPrint_Tracker_Push::public_key() : '',
			'devices'    => array_values( array_map( static function ( array $sub ): array {
				return [ 'endpoint' => $sub['endpoint'], 'device' => $sub['device'], 'created' => $sub['created'] ];
			}, $subs ) ),
		] );
	}

	/** Body: `{ subscription, device }` to turn this device on, `{ endpoint, off: true }` to turn it off. */
	public function save_push( \WP_REST_Request $request ) {
		$params = $request->get_json_params() ?: [];
		$user   = get_current_user_id();

		if ( ! empty( $params['off'] ) ) {
			YeffoPrint_Admin_Push::unsubscribe( $user, (string) ( $params['endpoint'] ?? '' ) );
			return $this->get_push();
		}

		if ( ! YeffoPrint_Admin_Push::subscribe( $user, (array) ( $params['subscription'] ?? [] ), (string) ( $params['device'] ?? '' ) ) ) {
			return new \WP_Error( 'yeffoprint_invalid_subscription', __( 'This device could not be signed up for alerts.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}

		return $this->get_push();
	}

	public function test_push(): \WP_REST_Response {
		$delivered = YeffoPrint_Admin_Push::send_to_admins( [
			'title' => __( 'Alerts are on', 'yeffoprint-core' ),
			'body'  => __( 'New orders, reviews and messages will show up here.', 'yeffoprint-core' ),
			'url'   => admin_url( 'admin.php?page=' . YeffoPrint_Admin_Push::APP_SLUG ),
			'tag'   => 'test',
		], get_current_user_id() );

		return rest_ensure_response( [ 'delivered' => $delivered ] );
	}

	public function get_catalog(): \WP_REST_Response {
		$count = static function ( string $post_type ): array {
			$counts = wp_count_posts( $post_type );
			return [
				'live'  => (int) ( $counts->publish ?? 0 ),
				'draft' => (int) ( $counts->draft ?? 0 ) + (int) ( $counts->pending ?? 0 ),
			];
		};

		return rest_ensure_response( [
			'counts'       => [
				'templates'       => $count( 'yp_template' ),
				'sizes'           => $count( 'yp_size' ),
				'sticker-sizes'   => $count( 'yp_sticker_size' ),
				'materials'       => $count( 'yp_material' ),
				'label-colors'    => $count( 'yp_label_color' ),
				'compound-list'   => [ 'live' => count( YeffoPrint_Compound_List::get_compounds() ), 'draft' => 0 ],
				'prints'          => $count( 'yp_print' ),
				'filament-colors' => $count( 'yp_filament' ),
				'pricing'         => $count( 'yp_pricing_rule' ),
			],
			'best_sellers' => $this->best_sellers(),
			'days'         => self::BEST_SELLER_DAYS,
		] );
	}

	/**
	 * Paid order lines from the last BEST_SELLER_DAYS days, grouped by
	 * product. Every Template and 3D print has its own hidden linked
	 * product (class-linked-product.php, class-print-product.php), so a
	 * product is one design; custom labels and stickers share a generic
	 * product and show up as one row each.
	 */
	private function best_sellers(): array {
		if ( ! function_exists( 'wc_get_orders' ) ) {
			return [];
		}

		$orders = wc_get_orders( [
			'type' => 'shop_order',
			'status'       => self::PAID_STATUSES,
			'limit'        => -1,
			'date_created' => '>=' . ( time() - self::BEST_SELLER_DAYS * DAY_IN_SECONDS ),
		] );

		$rows = [];
		foreach ( $orders as $order ) {
			foreach ( $order->get_items() as $item ) {
				if ( ! $item instanceof \WC_Order_Item_Product ) {
					continue;
				}
				$product_id = (int) $item->get_product_id();
				$key        = $product_id ?: 'name:' . $item->get_name();
				if ( ! isset( $rows[ $key ] ) ) {
					$rows[ $key ] = self::best_seller_row( $product_id, $item->get_name() );
				}
				$rows[ $key ]['orders'][ $order->get_id() ] = true;
				$rows[ $key ]['units']                    += (int) $item->get_quantity();
				$rows[ $key ]['revenue']                  += (float) $item->get_total();
			}
		}

		$rows = array_map( static function ( array $row ): array {
			$row['orders']  = count( $row['orders'] );
			$row['revenue'] = round( $row['revenue'], 2 );
			return $row;
		}, array_values( $rows ) );

		usort( $rows, static function ( array $a, array $b ): int {
			return $b['revenue'] <=> $a['revenue'];
		} );

		return array_slice( $rows, 0, 8 );
	}

	/** Also used by the Sales screen (class-admin-sales-controller.php). */
	public static function best_seller_row( int $product_id, string $fallback_name ): array {
		$template_id = $product_id ? (int) get_post_meta( $product_id, YeffoPrint_Linked_Product::META_TEMPLATE_ID, true ) : 0;
		$print_id    = $product_id ? (int) get_post_meta( $product_id, YeffoPrint_Print_Product::META_PRINT_ID, true ) : 0;

		if ( $template_id ) {
			$name    = html_entity_decode( get_the_title( $template_id ), ENT_QUOTES, 'UTF-8' );
			$kind    = 'Template';
			$section = 'templates';
		} elseif ( $print_id ) {
			$name    = html_entity_decode( get_the_title( $print_id ), ENT_QUOTES, 'UTF-8' );
			$kind    = '3D print';
			$section = 'prints';
		} else {
			$name    = $product_id ? html_entity_decode( get_the_title( $product_id ), ENT_QUOTES, 'UTF-8' ) : $fallback_name;
			$kind    = 'Custom';
			$section = 'orders';
		}

		return [
			'name'    => html_entity_decode( $name ?: $fallback_name ),
			'kind'    => $kind,
			'section' => $section,
			'image'   => $product_id ? ( wp_get_attachment_image_url( (int) get_post_thumbnail_id( $product_id ), 'thumbnail' ) ?: null ) : null,
			'orders'  => [],
			'units'   => 0,
			'revenue' => 0.0,
		];
	}
}
