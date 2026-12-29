<?php
/**
 * Live production time. Direct request: "Can we also mockup a 'live'
 * order wait time based on how many pending orders I have? A production
 * time estimate?" Then: "I don't want customers to see how many orders
 * ahead of them there are" and "I don't need the pill on the product
 * page".
 *
 * The wait is the paid orders still being made (Processing, In
 * Production, Curing) plus the customer's own, divided by how many orders
 * the shop finishes per business day, rounded up and never under the
 * minimum. Business days run Monday to Saturday. Sundays, the major
 * holidays ticked in Settings and any extra closed dates don't count
 * ("add all the major holidays as closed days. Include Saturday as a
 * business day but not Sundays"). Express
 * ships the next business day, and a holographic cart adds its cure day
 * (class-holographic-vinyl.php). Customers only ever see the resulting
 * ship date, never the order count.
 *
 * At checkout this shows as a card above Place Order, and each shipping
 * option's delivery line (class-live-shipping-rates.php) turns into real
 * arrival dates that include production. Nothing shows while Away Mode
 * is on, since that has its own notice.
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Production_Time {

	public const ENABLED_OPTION       = 'yeffoprint_production_time_enabled';
	public const PER_DAY_OPTION       = 'yeffoprint_production_time_per_day';
	public const MIN_DAYS_OPTION      = 'yeffoprint_production_time_min_days';
	public const BUSY_DAYS_OPTION     = 'yeffoprint_production_time_busy_days';
	public const CLOSED_DATES_OPTION  = 'yeffoprint_production_time_closed_dates';
	public const HOLIDAYS_OPTION      = 'yeffoprint_production_time_holidays';

	/** Holidays that can close the shop, with whether each is closed until changed in Settings. */
	public const HOLIDAYS = [
		'new_years_day'   => [ 'label' => "New Year's Day (Jan 1)", 'default' => true ],
		'mlk_day'         => [ 'label' => 'Martin Luther King Jr. Day (3rd Monday of Jan)', 'default' => false ],
		'presidents_day'  => [ 'label' => "Presidents' Day (3rd Monday of Feb)", 'default' => false ],
		'memorial_day'    => [ 'label' => 'Memorial Day (last Monday of May)', 'default' => true ],
		'juneteenth'      => [ 'label' => 'Juneteenth (Jun 19)', 'default' => false ],
		'independence'    => [ 'label' => 'Independence Day (Jul 4)', 'default' => true ],
		'labor_day'       => [ 'label' => 'Labor Day (1st Monday of Sep)', 'default' => true ],
		'veterans_day'    => [ 'label' => 'Veterans Day (Nov 11)', 'default' => false ],
		'thanksgiving'    => [ 'label' => 'Thanksgiving (4th Thursday of Nov)', 'default' => true ],
		'black_friday'    => [ 'label' => 'Day after Thanksgiving', 'default' => false ],
		'christmas_eve'   => [ 'label' => 'Christmas Eve (Dec 24)', 'default' => true ],
		'christmas'       => [ 'label' => 'Christmas Day (Dec 25)', 'default' => true ],
		'new_years_eve'   => [ 'label' => "New Year's Eve (Dec 31)", 'default' => true ],
	];

	/** Ship date (Y-m-d) and arrival line the customer saw at checkout, saved on the order. */
	public const META_SHIP_DATE = '_yp_promised_ship_date';
	public const META_ARRIVAL   = '_yp_promised_arrival';

	/** Custom label orders waiting on a proof: business days promised after approval, turned into a ship date on approval. */
	public const META_AFTER_PROOF_DAYS = '_yp_promised_after_proof_days';

	/** Set once the ship date has been moved to count from payment (shift_for_payment()). */
	public const META_FROM_PAID = '_yp_promise_from_paid';

	/** "risk|ship date" last pushed to the admin app, so each warning goes out once. */
	public const META_ALERTED = '_yp_promise_alerted';

	private const ALERT_HOOK = 'yeffoprint_production_time_alerts';

	/** Package key carrying the ship date, so WooCommerce's per-package rate cache picks up a new day, Express or holographic. */
	public const PACKAGE_KEY = 'yp_ship_date';

	private const DEFAULT_PER_DAY   = 4;
	private const DEFAULT_MIN_DAYS  = 1;
	private const DEFAULT_BUSY_DAYS = 4;

	private const COUNT_TRANSIENT = 'yp_production_open_orders';

	public function __construct() {
		add_filter( 'woocommerce_cart_shipping_packages', [ $this, 'tag_packages' ] );
		add_action( 'wp_enqueue_scripts', [ $this, 'enqueue_checkout_card' ] );

		// Direct request: show the date "promised" to the customer on the
		// dashboard and flag orders at risk of missing it.
		add_action( 'woocommerce_checkout_create_order', [ __CLASS__, 'save_promise' ] );
		add_action( 'woocommerce_store_api_checkout_update_order_from_request', [ __CLASS__, 'save_promise' ] );

		// Custom labels: "productions times depend on proof creation/approval
		// time", so their date is only set once the customer approves.
		add_action( 'yeffoprint_proof_approved', [ __CLASS__, 'proof_approved' ] );

		// Direct request: "a push notification in my web app if an order is
		// at risk of missing the date".
		add_action( self::ALERT_HOOK, [ __CLASS__, 'send_alerts' ] );
		add_action( 'init', [ __CLASS__, 'ensure_scheduled' ] );

		// Direct request: the queue and overdue "need to go by the date the
		// order is paid". A Venmo/Zelle or pay-link order paid days after
		// checkout gets its promised ship date moved by those days.
		add_action( 'woocommerce_order_status_changed', [ __CLASS__, 'shift_for_payment' ], 5, 4 );

		// A new paid order or a status change moves the queue.
		add_action( 'woocommerce_order_status_changed', [ __CLASS__, 'forget_count' ] );
		add_action( 'woocommerce_new_order', [ __CLASS__, 'forget_count' ] );
	}

	public static function is_enabled(): bool {
		return (bool) get_option( self::ENABLED_OPTION, false ) && ! YeffoPrint_Admin_Menu::away_mode();
	}

	public static function per_day(): int {
		return max( 1, (int) get_option( self::PER_DAY_OPTION, self::DEFAULT_PER_DAY ) );
	}

	public static function min_days(): int {
		return max( 1, (int) get_option( self::MIN_DAYS_OPTION, self::DEFAULT_MIN_DAYS ) );
	}

	public static function busy_days(): int {
		return max( 1, (int) get_option( self::BUSY_DAYS_OPTION, self::DEFAULT_BUSY_DAYS ) );
	}

	/** @return string[] Extra Y-m-d dates with no production, besides Sundays and holidays. */
	public static function closed_dates(): array {
		$saved = get_option( self::CLOSED_DATES_OPTION, [] );
		return is_array( $saved ) ? array_values( $saved ) : [];
	}

	/** @return string[] Keys of HOLIDAYS the shop is closed on. */
	public static function closed_holidays(): array {
		$saved = get_option( self::HOLIDAYS_OPTION, null );
		if ( ! is_array( $saved ) ) {
			return array_keys( array_filter( self::HOLIDAYS, static fn( array $holiday ): bool => $holiday['default'] ) );
		}
		return array_values( array_intersect( array_keys( self::HOLIDAYS ), $saved ) );
	}

	/** @return array<string, string> Y-m-d => holiday key for one year. */
	public static function holiday_dates( int $year ): array {
		$nth_weekday = static function ( string $nth, string $day, string $month ) use ( $year ): string {
			return ( new \DateTimeImmutable( "$nth $day of $month $year" ) )->format( 'Y-m-d' );
		};
		$thanksgiving = new \DateTimeImmutable( "fourth thursday of november $year" );

		$all = [
			'new_years_day'  => "$year-01-01",
			'mlk_day'        => $nth_weekday( 'third', 'monday', 'january' ),
			'presidents_day' => $nth_weekday( 'third', 'monday', 'february' ),
			'memorial_day'   => $nth_weekday( 'last', 'monday', 'may' ),
			'juneteenth'     => "$year-06-19",
			'independence'   => "$year-07-04",
			'labor_day'      => $nth_weekday( 'first', 'monday', 'september' ),
			'veterans_day'   => "$year-11-11",
			'thanksgiving'   => $thanksgiving->format( 'Y-m-d' ),
			'black_friday'   => $thanksgiving->modify( '+1 day' )->format( 'Y-m-d' ),
			'christmas_eve'  => "$year-12-24",
			'christmas'      => "$year-12-25",
			'new_years_eve'  => "$year-12-31",
		];

		$dates = [];
		foreach ( self::closed_holidays() as $key ) {
			$dates[ $all[ $key ] ] = $key;
		}
		return $dates;
	}

	/** @return string[] The next few closed holidays, like "Thu, Nov 26", for the Settings hint. */
	public static function upcoming_holidays( int $limit = 4 ): array {
		$today = new \DateTimeImmutable( 'today', wp_timezone() );
		$year  = (int) $today->format( 'Y' );
		$dates = array_keys( self::holiday_dates( $year ) + self::holiday_dates( $year + 1 ) );
		sort( $dates );

		$upcoming = [];
		foreach ( $dates as $ymd ) {
			if ( $ymd >= $today->format( 'Y-m-d' ) && count( $upcoming ) < $limit ) {
				$upcoming[] = self::format_date( new \DateTimeImmutable( $ymd, wp_timezone() ) );
			}
		}
		return $upcoming;
	}

	/** Whether the shop makes orders on this day: Monday to Saturday, not a closed holiday or date. */
	public static function is_business_day( \DateTimeImmutable $date ): bool {
		if ( '7' === $date->format( 'N' ) ) {
			return false;
		}
		$ymd = $date->format( 'Y-m-d' );
		return ! isset( self::holiday_dates( (int) $date->format( 'Y' ) )[ $ymd ] ) && ! in_array( $ymd, self::closed_dates(), true );
	}

	/** @return array<string, int> Paid orders still being made, per status. */
	public static function open_orders(): array {
		$cached = get_transient( self::COUNT_TRANSIENT );
		if ( is_array( $cached ) ) {
			return $cached;
		}

		$counts = [];
		foreach ( [ 'processing', YeffoPrint_Order_Production_Status::STATUS, YeffoPrint_Order_Curing_Status::STATUS, YeffoPrint_Order_Preparing_Status::STATUS ] as $status ) {
			$counts[ $status ] = count( wc_get_orders( [ 'type' => 'shop_order', 'status' => $status, 'limit' => -1, 'return' => 'ids' ] ) );
		}

		set_transient( self::COUNT_TRANSIENT, $counts, 10 * MINUTE_IN_SECONDS );
		return $counts;
	}

	public static function forget_count(): void {
		delete_transient( self::COUNT_TRANSIENT );
	}

	/** Business days until a new standard order ships: the queue plus this order, at per_day() a day. */
	public static function production_days(): int {
		$open = array_sum( self::open_orders() );
		return max( self::min_days(), (int) ceil( ( $open + 1 ) / self::per_day() ) );
	}

	/** Business days until a new order ships, for this cart's Express and holographic choices. */
	public static function days_for( bool $express, bool $holographic ): int {
		if ( $express ) {
			return 1;
		}
		return self::production_days() + ( $holographic ? 1 : 0 );
	}

	/** The date $days business days after $from (today when null), skipping Sundays, holidays and closed dates. */
	public static function add_business_days( int $days, ?\DateTimeImmutable $from = null ): \DateTimeImmutable {
		$date = ( $from ?? new \DateTimeImmutable( 'today', wp_timezone() ) )->setTime( 0, 0 );

		while ( $days > 0 ) {
			$date = $date->modify( '+1 day' );
			if ( self::is_business_day( $date ) ) {
				$days--;
			}
		}

		return $date;
	}

	public static function format_date( \DateTimeImmutable $date ): string {
		return wp_date( 'D, M j', $date->getTimestamp(), $date->getTimezone() );
	}

	/** Business days until the current cart ships (or ships after proof approval). */
	public static function cart_days(): int {
		$express     = class_exists( 'YeffoPrint_Express_Order' ) && YeffoPrint_Express_Order::is_enabled() && YeffoPrint_Express_Order::is_chosen();
		$holographic = YeffoPrint_Holographic_Vinyl::cart_has_holographic();
		// A 3D print color that's running low adds its wait, Express too: the filament isn't here.
		return self::days_for( $express, $holographic ) + YeffoPrint_Filament_Orders::cart_days();
	}

	/** Ship date for the current cart, or null when the estimate isn't shown or waits on a proof. */
	public static function cart_ship_date(): ?\DateTimeImmutable {
		if ( ! self::is_enabled() || self::cart_needs_proof() ) {
			return null;
		}
		return self::add_business_days( self::cart_days() );
	}

	/** Whether the cart has a custom design that still needs a proof made and approved. */
	public static function cart_needs_proof(): bool {
		if ( ! function_exists( 'WC' ) || ! WC()->cart ) {
			return false;
		}
		foreach ( WC()->cart->get_cart() as $values ) {
			$custom_order_id = (int) ( $values[ YeffoPrint_Cart_Item_Keys::CUSTOM_ORDER_ID ] ?? 0 );
			if ( $custom_order_id && self::custom_order_needs_proof( $custom_order_id ) ) {
				return true;
			}
		}
		return false;
	}

	/** Print-ready uploads and reorders skip the proof (YeffoPrint_Custom_Order_Meta::skips_proof()). */
	private static function custom_order_needs_proof( int $custom_order_id ): bool {
		$status = (string) get_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::STATUS, true );
		return ! in_array( $status, [ 'approved', 'printing', 'shipped' ], true ) && ! YeffoPrint_Custom_Order_Meta::skips_proof( $custom_order_id );
	}

	/** Once every proof on the order is approved, the promised days start counting from today. */
	public static function proof_approved( int $custom_order_id ): void {
		$order = wc_get_order( (int) get_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::WC_ORDER_ID, true ) );
		if ( ! $order ) {
			return;
		}

		$days = (int) $order->get_meta( self::META_AFTER_PROOF_DAYS );
		if ( $days < 1 || $order->get_meta( self::META_SHIP_DATE ) ) {
			return;
		}

		foreach ( $order->get_items() as $item ) {
			$linked = (int) $item->get_meta( '_yp_custom_order_id' );
			if ( $linked && self::custom_order_needs_proof( $linked ) ) {
				return;
			}
		}

		$order->update_meta_data( self::META_SHIP_DATE, self::add_business_days( $days )->format( 'Y-m-d' ) );
		$order->save();
	}

	/**
	 * When an unpaid order (Pending payment / On hold) turns paid on a later
	 * day than it was placed, push its promised ship date out by the
	 * business days in between, so production time counts from payment.
	 * Runs once per order. Custom label orders still waiting on a proof
	 * have no ship date yet and get theirs on approval as before.
	 *
	 * @param int|string $order_id
	 */
	public static function shift_for_payment( $order_id, string $from, string $to, $order = null ): void {
		if ( ! in_array( $from, [ 'pending', 'on-hold', 'failed' ], true ) || ! in_array( $to, wc_get_is_paid_statuses(), true ) ) {
			return;
		}
		$order = $order instanceof \WC_Order ? $order : wc_get_order( $order_id );
		if ( ! $order || $order->get_meta( self::META_FROM_PAID ) ) {
			return;
		}
		$saved = (string) $order->get_meta( self::META_SHIP_DATE );
		$placed = $order->get_date_created();
		if ( ! preg_match( '/^\d{4}-\d{2}-\d{2}$/', $saved ) || ! $placed ) {
			return;
		}

		$tz   = wp_timezone();
		$paid = $order->get_date_paid();
		$day  = ( new \DateTimeImmutable( '@' . $placed->getTimestamp() ) )->setTimezone( $tz )->setTime( 0, 0 );
		$end  = ( new \DateTimeImmutable( '@' . ( $paid ? $paid->getTimestamp() : time() ) ) )->setTimezone( $tz )->setTime( 0, 0 );

		$waited = 0;
		while ( $day < $end && $waited < 60 ) {
			$day = $day->modify( '+1 day' );
			if ( self::is_business_day( $day ) ) {
				++$waited;
			}
		}

		$order->update_meta_data( self::META_FROM_PAID, '1' );
		if ( $waited > 0 ) {
			$ship = self::add_business_days( $waited, new \DateTimeImmutable( $saved, $tz ) );
			$order->update_meta_data( self::META_SHIP_DATE, $ship->format( 'Y-m-d' ) );
			$order->add_order_note( sprintf(
				/* translators: 1: business days, 2: new ship date */
				__( 'Paid %1$d business day(s) after it was placed, so the promised ship date moved to %2$s.', 'yeffoprint-core' ),
				$waited,
				self::format_date( $ship )
			) );
		}
		$order->save();
	}

	/** Saves the ship date and the chosen option's arrival line shown at checkout. */
	public static function save_promise( \WC_Order $order ): void {
		$order->delete_meta_data( self::META_SHIP_DATE );
		$order->delete_meta_data( self::META_ARRIVAL );
		$order->delete_meta_data( self::META_AFTER_PROOF_DAYS );
		if ( ! self::is_enabled() ) {
			return;
		}

		if ( self::cart_needs_proof() ) {
			$order->update_meta_data( self::META_AFTER_PROOF_DAYS, self::cart_days() );
			return;
		}

		$order->update_meta_data( self::META_SHIP_DATE, self::add_business_days( self::cart_days() )->format( 'Y-m-d' ) );

		$arrival = '';
		$chosen  = WC()->session ? (array) WC()->session->get( 'chosen_shipping_methods', [] ) : [];
		foreach ( WC()->shipping()->get_packages() as $i => $package ) {
			$rate = $package['rates'][ $chosen[ $i ] ?? '' ] ?? null;
			if ( $rate instanceof \WC_Shipping_Rate && '' !== (string) $rate->get_delivery_time() ) {
				$arrival = (string) $rate->get_delivery_time();
				break;
			}
		}
		$order->update_meta_data( self::META_ARRIVAL, $arrival );
	}

	/**
	 * The promise saved at checkout, for the admin app. risk is 'late' once
	 * the ship date has passed without the order shipping, 'at_risk' when
	 * it's due today, or due next business day and still not started after
	 * sitting since an earlier day, '' otherwise. A just-paid order is never
	 * at risk until its ship date, even with a next-day promise.
	 *
	 * A custom label order still waiting on its proof has no ship date yet,
	 * only after_proof_days.
	 *
	 * @return array{ship_date: string, ship_label: string, arrival: string, risk: string, days_late: int, after_proof_days: int}|null
	 */
	public static function promise( \WC_Order $order ): ?array {
		$saved      = (string) $order->get_meta( self::META_SHIP_DATE );
		$after_days = (int) $order->get_meta( self::META_AFTER_PROOF_DAYS );
		if ( ! preg_match( '/^\d{4}-\d{2}-\d{2}$/', $saved ) ) {
			return $after_days > 0
				? [ 'ship_date' => '', 'ship_label' => '', 'arrival' => '', 'risk' => '', 'days_late' => 0, 'after_proof_days' => $after_days ]
				: null;
		}

		$ship  = new \DateTimeImmutable( $saved, wp_timezone() );
		$today = new \DateTimeImmutable( 'today', wp_timezone() );
		$open  = in_array( $order->get_status(), [ 'processing', YeffoPrint_Order_Production_Status::STATUS, YeffoPrint_Order_Curing_Status::STATUS, YeffoPrint_Order_Preparing_Status::STATUS ], true );

		$risk      = '';
		$days_late = 0;
		if ( $open ) {
			if ( $today > $ship ) {
				$risk      = 'late';
				$days_late = (int) $today->diff( $ship )->days;
			} elseif ( $today == $ship ) { // phpcs:ignore Universal.Operators.StrictComparisons -- DateTime values.
				$risk = 'at_risk';
			} elseif ( 'processing' === $order->get_status() && self::add_business_days( 1, $today ) >= $ship && self::paid_before( $order, $today ) ) {
				// Due next business day and still not started. Only once it
				// has sat a day: a new order with a next-day promise (short
				// queue, Express) isn't at risk the moment it's paid.
				$risk = 'at_risk';
			}
		}

		return [
			'ship_date'  => $saved,
			'ship_label' => self::format_date( $ship ),
			'arrival'    => (string) $order->get_meta( self::META_ARRIVAL ),
			'risk'       => $risk,
			'days_late'  => $days_late,
			'after_proof_days' => $after_days,
		];
	}

	/** Whether the order was paid (or, unpaid, placed) before $today, per YeffoPrint_Order_Queue_Date. */
	private static function paid_before( \WC_Order $order, \DateTimeImmutable $today ): bool {
		$since = YeffoPrint_Order_Queue_Date::get( $order );
		if ( ! $since ) {
			return false;
		}
		$day = ( new \DateTimeImmutable( '@' . $since->getTimestamp() ) )->setTimezone( wp_timezone() )->setTime( 0, 0 );
		return $day < $today;
	}

	public static function ensure_scheduled(): void {
		if ( ! wp_next_scheduled( self::ALERT_HOOK ) ) {
			wp_schedule_event( time(), 'hourly', self::ALERT_HOOK );
		}
	}

	public static function unschedule(): void {
		$timestamp = wp_next_scheduled( self::ALERT_HOOK );
		if ( $timestamp ) {
			wp_unschedule_event( $timestamp, self::ALERT_HOOK );
		}
	}

	/**
	 * Hourly: one admin app push when an open order turns At risk, and
	 * another if it goes Late. Quiet overnight (9pm–7am); anything that
	 * turned overnight goes out at 7.
	 */
	public static function send_alerts(): void {
		if ( ! get_option( self::ENABLED_OPTION ) || ! class_exists( 'YeffoPrint_Admin_Push' ) ) {
			return;
		}
		$hour = (int) wp_date( 'G' );
		if ( $hour < 7 || $hour >= 21 ) {
			return;
		}

		$orders = wc_get_orders( [
			'type'       => 'shop_order',
			'status'     => [ 'processing', YeffoPrint_Order_Production_Status::STATUS, YeffoPrint_Order_Curing_Status::STATUS, YeffoPrint_Order_Preparing_Status::STATUS ],
			'limit'      => -1,
			'meta_query' => [ [ 'key' => self::META_SHIP_DATE, 'compare' => 'EXISTS' ] ], // phpcs:ignore WordPress.DB.SlowDBQuery.slow_db_query_meta_query -- open orders only.
		] );

		foreach ( $orders as $order ) {
			$promise = self::promise( $order );
			if ( ! $promise || '' === $promise['risk'] ) {
				continue;
			}
			$key = $promise['risk'] . '|' . $promise['ship_date'];
			if ( $order->get_meta( self::META_ALERTED ) === $key ) {
				continue;
			}

			$number   = $order->get_order_number();
			$customer = trim( $order->get_formatted_billing_full_name() ) ?: $order->get_billing_email();
			if ( 'late' === $promise['risk'] ) {
				/* translators: %s: order number */
				$title = sprintf( __( 'Order #%s missed its promised ship date', 'yeffoprint-core' ), $number );
				/* translators: 1: ship date, 2: customer, 3: order status */
				$body = sprintf( __( 'Promised to ship %1$s · %2$s · %3$s', 'yeffoprint-core' ), $promise['ship_label'], $customer, wc_get_order_status_name( $order->get_status() ) );
			} else {
				/* translators: %s: order number */
				$title = sprintf( __( 'Order #%s is at risk of missing its ship date', 'yeffoprint-core' ), $number );
				/* translators: 1: ship date, 2: customer, 3: order status */
				$body = sprintf( __( 'Promised to ship %1$s · %2$s · still %3$s', 'yeffoprint-core' ), $promise['ship_label'], $customer, wc_get_order_status_name( $order->get_status() ) );
			}

			YeffoPrint_Admin_Push::send_to_admins( [
				'title' => $title,
				'body'  => mb_strimwidth( $body, 0, 200, '…' ),
				'url'   => admin_url( 'admin.php?page=' . YeffoPrint_Admin_Push::APP_SLUG ) . '#/order/' . $order->get_id(),
				'tag'   => 'promise-' . $order->get_id(),
			] );

			$order->update_meta_data( self::META_ALERTED, $key );
			$order->save();
		}
	}

	public function tag_packages( array $packages ): array {
		$ship_date = self::cart_ship_date();
		if ( ! $ship_date ) {
			return $packages;
		}

		foreach ( $packages as $i => $package ) {
			$packages[ $i ][ self::PACKAGE_KEY ] = $ship_date->format( 'Y-m-d' );
		}
		return $packages;
	}

	/**
	 * Delivery line for a shipping option whose transit time is $days
	 * business days ("2" or "2–5"), counted from the package's ship date.
	 * Null when there's no ship date, so the caller falls back to "after
	 * your order is made and shipped".
	 */
	public static function arrival_text( array $package, string $days ): ?string {
		$ship = (string) ( $package[ self::PACKAGE_KEY ] ?? '' );
		if ( '' === $ship ) {
			return null;
		}

		$range = array_map( 'intval', preg_split( '/[^0-9]+/', $days, -1, PREG_SPLIT_NO_EMPTY ) );
		if ( ! $range ) {
			return null;
		}

		$from  = new \DateTimeImmutable( $ship, wp_timezone() );
		$first = self::add_business_days( min( $range ), $from );
		$last  = self::add_business_days( max( $range ), $from );

		return $first == $last
			/* translators: %s: arrival date, e.g. Wed, Oct 28 */
			? sprintf( __( 'Arrives %s', 'yeffoprint-core' ), self::format_date( $first ) )
			/* translators: 1: earliest arrival date, 2: latest arrival date */
			: sprintf( __( 'Arrives %1$s – %2$s', 'yeffoprint-core' ), self::format_date( $first ), self::format_date( $last ) );
	}

	/** Settings screen payload, including the "Right now" numbers only Jeff sees. */
	public static function settings(): array {
		$open  = self::open_orders();
		$days  = self::production_days();
		return [
			'enabled'      => (bool) get_option( self::ENABLED_OPTION, false ),
			'per_day'      => self::per_day(),
			'min_days'     => self::min_days(),
			'busy_days'    => self::busy_days(),
			'closed_dates' => self::closed_dates(),
			'holidays'     => array_map(
				static function ( string $key, array $holiday ): array {
					return [ 'key' => $key, 'label' => $holiday['label'] ];
				},
				array_keys( self::HOLIDAYS ),
				self::HOLIDAYS
			),
			'closed_holidays'   => self::closed_holidays(),
			'upcoming_holidays' => self::upcoming_holidays(),
			'now'          => [
				'open'         => array_sum( $open ),
				'processing'   => $open['processing'] ?? 0,
				'production'   => $open[ YeffoPrint_Order_Production_Status::STATUS ] ?? 0,
				'curing'       => $open[ YeffoPrint_Order_Curing_Status::STATUS ] ?? 0,
				'preparing'    => $open[ YeffoPrint_Order_Preparing_Status::STATUS ] ?? 0,
				'days'         => $days,
				'ship_date'    => self::format_date( self::add_business_days( $days ) ),
				'express_date' => self::format_date( self::add_business_days( 1 ) ),
			],
		];
	}

	public static function save( array $params ): void {
		update_option( self::ENABLED_OPTION, (int) ! empty( $params['enabled'] ) );
		update_option( self::PER_DAY_OPTION, max( 1, (int) ( $params['per_day'] ?? self::DEFAULT_PER_DAY ) ) );
		update_option( self::MIN_DAYS_OPTION, max( 1, (int) ( $params['min_days'] ?? self::DEFAULT_MIN_DAYS ) ) );
		update_option( self::BUSY_DAYS_OPTION, max( 1, (int) ( $params['busy_days'] ?? self::DEFAULT_BUSY_DAYS ) ) );

		$dates = [];
		foreach ( (array) ( $params['closed_dates'] ?? [] ) as $date ) {
			$date = trim( (string) $date );
			if ( preg_match( '/^\d{4}-\d{2}-\d{2}$/', $date ) && ! in_array( $date, $dates, true ) ) {
				$dates[] = $date;
			}
		}
		sort( $dates );
		update_option( self::CLOSED_DATES_OPTION, $dates );

		if ( isset( $params['closed_holidays'] ) && is_array( $params['closed_holidays'] ) ) {
			update_option( self::HOLIDAYS_OPTION, array_values( array_intersect( array_keys( self::HOLIDAYS ), array_map( 'strval', $params['closed_holidays'] ) ) ) );
		}

		YeffoPrint_Local_Pickup::bust_rate_cache();
	}

	/** The card above Place Order (same insertion approach as class-holographic-vinyl.php). */
	public function enqueue_checkout_card(): void {
		if ( ! function_exists( 'is_checkout' ) || ! is_checkout() || is_wc_endpoint_url( 'order-received' ) || ! self::is_enabled() ) {
			return;
		}

		$wait     = YeffoPrint_Filament_Orders::cart_days();
		$days     = self::production_days() + $wait;
		$ship     = self::add_business_days( $days );
		$busy     = $days - $wait >= self::busy_days();
		$express  = class_exists( 'YeffoPrint_Express_Order' ) && YeffoPrint_Express_Order::is_enabled();
		$proof    = self::cart_needs_proof();

		if ( $proof ) {
			// No date: it depends on how long the proof takes to make and approve.
			$title = 1 === $days
				? __( 'Ships about 1 business day after you approve your proof', 'yeffoprint-core' )
				/* translators: %d: number of business days */
				: sprintf( __( 'Ships about %d business days after you approve your proof', 'yeffoprint-core' ), $days );
			$body = esc_html__( "We'll email your proof first. Your ship date is set once you approve it, so a quick approval gets your labels to you sooner.", 'yeffoprint-core' );
			if ( $express ) {
				$body .= ' ' . esc_html__( 'Express ships the next business day after approval.', 'yeffoprint-core' );
			}
		} else {
			$title = 1 === $days
				? __( 'Ships in about 1 business day', 'yeffoprint-core' )
				/* translators: %d: number of business days */
				: sprintf( __( 'Ships in about %d business days', 'yeffoprint-core' ), $days );

			/* translators: %s: ship date, e.g. Mon, Oct 26 */
			$body = sprintf( __( 'Estimated ship date: %s.', 'yeffoprint-core' ), '<strong>' . esc_html( self::format_date( $ship ) ) . '</strong>' );
		}
		if ( $express && ! $proof ) {
			/* translators: %s: Express ship date, e.g. Fri, Oct 23 */
			$body .= ' ' . sprintf( esc_html__( 'Need it sooner? Express ships %s.', 'yeffoprint-core' ), '<strong>' . esc_html( self::format_date( self::add_business_days( 1 + $wait ) ) ) . '</strong>' );
		}

		if ( $wait ) {
			/* translators: %d: business days */
			$body .= ' ' . esc_html( sprintf( _n( 'This includes about %d extra day because a color you picked is running low.', 'This includes about %d extra days because a color you picked is running low.', $wait, 'yeffoprint-core' ), $wait ) );
		}

		$path = 'assets/blocks/production-time-checkout.js';
		wp_enqueue_script(
			'yeffoprint-production-time-checkout',
			YEFFOPRINT_CORE_URL . $path,
			[ 'wc-blocks-checkout' ],
			yeffoprint_core_asset_version( $path ),
			true
		);

		wp_localize_script( 'yeffoprint-production-time-checkout', 'yeffoprintProductionTime', [
			'html' => sprintf(
				'<div class="yp-production-time%1$s"><span class="yp-production-time__dot" aria-hidden="true"></span><div><p class="yp-production-time__title">%2$s <span class="yp-production-time__live">%3$s</span></p><p class="yp-production-time__body">%4$s</p><p class="yp-production-time__small">%5$s</p></div></div>',
				$busy ? ' is-busy' : '',
				esc_html( $title ),
				esc_html( $busy ? __( 'Busy', 'yeffoprint-core' ) : __( 'Live', 'yeffoprint-core' ) ),
				$body,
				$proof
					? esc_html__( 'Shipping times under each option count from the day your order ships. They are estimates, not guarantees.', 'yeffoprint-core' )
					: esc_html__( 'Arrival dates under each shipping option include production time. They are estimates, not guarantees.', 'yeffoprint-core' )
			),
		] );

		wp_register_style( 'yeffoprint-production-time', false, [], YEFFOPRINT_CORE_VERSION );
		wp_enqueue_style( 'yeffoprint-production-time' );
		wp_add_inline_style( 'yeffoprint-production-time', '
.yp-production-time{display:flex;gap:12px;align-items:flex-start;margin:0 0 16px;padding:14px 16px;border-radius:14px;border:1px solid #d6eadf;background:linear-gradient(135deg,#f3fbf6,#f6f4ff)}
.yp-production-time.is-busy{border-color:#f1dcb7;background:linear-gradient(135deg,#fff8ec,#fdf3f9)}
.yp-production-time__dot{flex:none;width:10px;height:10px;margin-top:7px;border-radius:50%;background:#1f9d57;box-shadow:0 0 0 4px rgba(31,157,87,.15)}
.yp-production-time.is-busy .yp-production-time__dot{background:#d98a00;box-shadow:0 0 0 4px rgba(217,138,0,.15)}
.yp-production-time p{margin:0}
.yp-production-time__title{font-weight:600;font-size:1.02em}
.yp-production-time__live{margin-left:6px;font-size:.68em;letter-spacing:.12em;text-transform:uppercase;font-weight:700;color:#1f7a4d}
.yp-production-time.is-busy .yp-production-time__live{color:#a86a00}
.yp-production-time__body{margin-top:3px!important;font-size:.92em;color:#444}
.yp-production-time__small{margin-top:4px!important;font-size:.82em;color:#767676}
' );
	}
}
