<?php
/**
 * Refer a friend (Jeff picked option A, 2026-12-12): "Give 10%, get $10".
 *
 * Every customer has a code (e.g. RICK10) with a short link
 * yeffodesign.com/r/RICK10 and a QR code in My Account › Rewards.
 *  - The friend gets a percentage off their FIRST order (default 10%,
 *    capped at $25). Opening the link remembers the code for 30 days
 *    and puts it on the cart by itself, signed in or as a guest; it can
 *    also be typed in the coupon box. It is a virtual WooCommerce coupon
 *    (no coupon post), discount type yp_referral, so it shows and is
 *    stored on the order like any other coupon.
 *  - The referrer earns store credit (rewards points, default 1,000 =
 *    $10) once the friend's order SHIPS, so a refund or chargeback
 *    before shipping never pays out.
 *
 * Rules: the friend must be new (no earlier paid order under that email
 * or account), can't be the referrer (same account, email or address),
 * and each friend only ever pays out once.
 *
 * Older ?ref=CODE links and accounts attributed by the first version of
 * this class (_yp_referred_by on the user) keep working: they now get
 * the friend discount too, and pay the referrer the same way.
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Referrals {

	public const CODE_META        = '_yp_referral_code';
	public const REFERRED_BY_META = '_yp_referred_by';
	public const REWARDED_META    = '_yp_referral_rewarded';
	private const FRIENDS_META    = '_yp_referral_friends'; // On the referrer: lower-case emails already paid out.

	// Order meta.
	public const ORDER_REFERRER_META = '_yp_referrer_id';
	public const ORDER_CODE_META     = '_yp_referral_code';
	public const ORDER_STATUS_META   = '_yp_referral_status'; // '' waiting, 'credited', 'blocked'.
	public const ORDER_NOTE_META     = '_yp_referral_note';
	public const ORDER_POINTS_META   = '_yp_referral_points';

	public const COUPON_TYPE = 'yp_referral';

	public const PERCENT_OPTION  = 'yeffoprint_referral_friend_percent';
	public const CAP_OPTION      = 'yeffoprint_referral_friend_cap';
	public const PERCENT_DEFAULT = 10;
	public const CAP_DEFAULT     = 25;
	private const MIGRATED_OPTION = 'yeffoprint_referral_v2';

	private const COOKIE_NAME = 'yp_ref';
	private const COOKIE_DAYS = 30;
	private const SESSION_REMOVED = 'yp_ref_removed';

	private const PAID_STATUSES = [ 'processing', 'on-hold', 'completed', 'in-design', 'in-production', 'curing', 'preparing', 'shipped', 'delivered' ];

	/** @var array<string,int> Per-request cache of code → user id. */
	private static $code_cache = [];
	/** @var array<string,bool> Per-request cache of "has ordered before". */
	private static $ordered_cache = [];

	public function __construct() {
		add_action( 'init', [ $this, 'maybe_migrate' ] );
		add_action( 'parse_request', [ $this, 'maybe_serve_short_link' ], 1 );
		add_action( 'template_redirect', [ $this, 'maybe_capture_referral' ] );
		add_action( 'user_register', [ $this, 'attribute_new_user' ] );

		// The friend discount: a virtual coupon per referral code.
		add_filter( 'woocommerce_get_shop_coupon_data', [ $this, 'virtual_coupon' ], 10, 2 );
		add_filter( 'woocommerce_coupon_discount_types', [ $this, 'discount_types' ] );
		add_filter( 'woocommerce_product_coupon_types', [ $this, 'product_coupon_types' ] );
		add_filter( 'woocommerce_coupon_get_discount_amount', [ $this, 'discount_amount' ], 10, 5 );
		add_filter( 'woocommerce_coupon_custom_discounts_array', [ $this, 'cap_discount' ], 10, 2 );
		add_filter( 'woocommerce_coupon_is_valid', [ $this, 'coupon_is_valid' ], 10, 2 );
		add_filter( 'woocommerce_cart_totals_coupon_label', [ $this, 'coupon_label' ], 10, 2 );
		add_action( 'woocommerce_before_calculate_totals', [ $this, 'auto_apply' ], 5 );
		add_action( 'woocommerce_removed_coupon', [ $this, 'remember_removed' ] );

		// Checkout: block the discount for returning customers and self-referrals once the email is known.
		add_action( 'woocommerce_store_api_checkout_update_order_from_request', [ $this, 'check_store_api_checkout' ], 20, 2 );
		add_action( 'woocommerce_after_checkout_validation', [ $this, 'check_classic_checkout' ], 20, 2 );
		add_action( 'woocommerce_checkout_order_processed', [ $this, 'tag_order_id' ] );
		add_action( 'woocommerce_store_api_checkout_order_processed', [ $this, 'tag_order' ] );

		// Pay the referrer when the friend's order ships.
		add_action( 'woocommerce_order_status_shipped', [ $this, 'maybe_reward_referrer' ] );
		add_action( 'woocommerce_order_status_completed', [ $this, 'maybe_reward_referrer' ] );
		add_action( 'woocommerce_order_status_delivered', [ $this, 'maybe_reward_referrer' ] );

		add_action( 'wp_footer', [ $this, 'friend_banner' ] );
	}

	/* ---------- Settings ---------- */

	/** Referrer credit in points (Rewards settings). 0 turns the whole program off. */
	public static function points_per_referral(): int {
		return (int) get_option(
			YeffoPrint_Admin_Menu::REFERRAL_POINTS_OPTION,
			YeffoPrint_Admin_Menu::REFERRAL_POINTS_DEFAULT
		);
	}

	public static function credit_dollars(): float {
		return YeffoPrint_Rewards::points_to_dollars( self::points_per_referral() );
	}

	public static function friend_percent(): float {
		return max( 0, min( 100, (float) get_option( self::PERCENT_OPTION, self::PERCENT_DEFAULT ) ) );
	}

	/** Most the friend discount can take off, in dollars. 0 = no cap. */
	public static function friend_cap(): float {
		return max( 0, (float) get_option( self::CAP_OPTION, self::CAP_DEFAULT ) );
	}

	public static function enabled(): bool {
		return self::points_per_referral() > 0 && self::friend_percent() > 0;
	}

	/** The first version paid 500 points ($5). Option A is $10, so move a still-default 500 up to 1,000 once. */
	public function maybe_migrate(): void {
		if ( get_option( self::MIGRATED_OPTION ) ) {
			return;
		}
		$current = get_option( YeffoPrint_Admin_Menu::REFERRAL_POINTS_OPTION, null );
		if ( null === $current || 500 === (int) $current ) {
			update_option( YeffoPrint_Admin_Menu::REFERRAL_POINTS_OPTION, YeffoPrint_Admin_Menu::REFERRAL_POINTS_DEFAULT );
		}
		update_option( self::MIGRATED_OPTION, 1 );
	}

	/** "$10" / "$7.50": clean numbers, no trailing .00. */
	public static function money( float $amount ): string {
		$rounded = round( $amount, 2 );
		return '$' . ( floor( $rounded ) == $rounded ? number_format( $rounded ) : number_format( $rounded, 2 ) ); // phpcs:ignore Universal.Operators.StrictComparisons.LooseEqual -- float compare of a rounded value.
	}

	/* ---------- Codes ---------- */

	/** @return string A short code, generated once per customer and reused after. */
	public static function get_or_create_code( int $user_id ): string {
		$existing = (string) get_user_meta( $user_id, self::CODE_META, true );
		if ( '' !== $existing ) {
			return $existing;
		}

		// RICK10: the first name makes it easy to say out loud; the digits keep it unique.
		$user = get_userdata( $user_id );
		$name = $user ? ( $user->first_name ?: $user->display_name ) : '';
		$base = strtoupper( preg_replace( '/[^A-Za-z]/', '', remove_accents( (string) $name ) ) );
		$base = substr( $base, 0, 8 );

		$code = '';
		for ( $i = 0; $i < 20; $i++ ) {
			$try = strlen( $base ) >= 2
				? $base . wp_rand( 10, 99 )
				: strtoupper( substr( wp_generate_password( 12, false, false ), 0, 7 ) );
			if ( self::code_is_free( $try ) ) {
				$code = $try;
				break;
			}
		}
		while ( '' === $code ) {
			$try = strtoupper( substr( wp_generate_password( 12, false, false ), 0, 7 ) );
			if ( self::code_is_free( $try ) ) {
				$code = $try;
			}
		}

		update_user_meta( $user_id, self::CODE_META, $code );
		return $code;
	}

	private static function code_is_free( string $code ): bool {
		return ! self::find_user_by_code( $code ) && ! wc_get_coupon_id_by_code( $code );
	}

	public static function short_url( string $code ): string {
		return home_url( '/r/' . rawurlencode( $code ) );
	}

	public static function referral_link( int $user_id ): string {
		return self::short_url( self::get_or_create_code( $user_id ) );
	}

	public static function referred_by( int $user_id ): int {
		return (int) get_user_meta( $user_id, self::REFERRED_BY_META, true );
	}

	public static function find_user_by_code( string $code ): int {
		$code = strtoupper( trim( $code ) );
		if ( '' === $code || ! preg_match( '/^[A-Z0-9]{3,20}$/', $code ) ) {
			return 0;
		}
		if ( isset( self::$code_cache[ $code ] ) ) {
			return self::$code_cache[ $code ];
		}

		$query = new \WP_User_Query( [
			'meta_key'    => self::CODE_META, // phpcs:ignore WordPress.DB.SlowDBQuery.slow_db_query_meta_key -- one-row lookup by code.
			'meta_value'  => $code, // phpcs:ignore WordPress.DB.SlowDBQuery.slow_db_query_meta_value
			'fields'      => 'ID',
			'number'      => 1,
			'count_total' => false,
		] );

		$results = $query->get_results();
		self::$code_cache[ $code ] = $results ? (int) $results[0] : 0;
		return self::$code_cache[ $code ];
	}

	/** "Rick H." for banners and coupon labels: never a full name or email. */
	public static function short_name( int $user_id ): string {
		$user = get_userdata( $user_id );
		if ( ! $user ) {
			return __( 'A friend', 'yeffoprint-core' );
		}
		$first = trim( (string) $user->first_name );
		$last  = trim( (string) $user->last_name );
		if ( '' === $first ) {
			$first = strtok( (string) $user->display_name, ' ' ) ?: __( 'A friend', 'yeffoprint-core' );
		}
		return $first . ( '' !== $last ? ' ' . mb_substr( $last, 0, 1 ) . '.' : '' );
	}

	/* ---------- Capturing the link ---------- */

	private static function remember_code( string $code ): void {
		if ( headers_sent() ) {
			return;
		}
		setcookie(
			self::COOKIE_NAME,
			$code,
			time() + self::COOKIE_DAYS * DAY_IN_SECONDS,
			COOKIEPATH ? COOKIEPATH : '/',
			COOKIE_DOMAIN,
			is_ssl(),
			true
		);
		$_COOKIE[ self::COOKIE_NAME ] = $code;
	}

	/** yeffodesign.com/r/RICK10 → remembers the code, then opens the homepage. */
	public function maybe_serve_short_link( \WP $wp ): void {
		if ( ! preg_match( '#^r/([A-Za-z0-9]{3,20})/?$#', (string) $wp->request, $m ) ) {
			return;
		}
		nocache_headers();
		header( 'X-Robots-Tag: noindex, nofollow' );

		$code = strtoupper( $m[1] );
		if ( self::find_user_by_code( $code ) ) {
			self::remember_code( $code );
		}
		wp_safe_redirect( home_url( '/' ), 302, 'YeffoDesign' );
		exit;
	}

	/** Older ?ref=CODE links. */
	public function maybe_capture_referral(): void {
		if ( is_admin() || headers_sent() ) {
			return;
		}

		$code = isset( $_GET['ref'] ) ? strtoupper( sanitize_text_field( wp_unslash( $_GET['ref'] ) ) ) : ''; // phpcs:ignore WordPress.Security.NonceVerification.Recommended -- a public share link.
		if ( '' === $code || ! self::find_user_by_code( $code ) ) {
			return;
		}

		self::remember_code( $code );
	}

	/** Keeps the old account attribution, so a friend who signs up first still gets the discount later on another device. */
	public function attribute_new_user( int $user_id ): void {
		$code = isset( $_COOKIE[ self::COOKIE_NAME ] ) ? sanitize_text_field( wp_unslash( $_COOKIE[ self::COOKIE_NAME ] ) ) : '';
		if ( '' === $code ) {
			return;
		}

		$referrer_id = self::find_user_by_code( $code );
		if ( ! $referrer_id || $referrer_id === $user_id ) {
			return;
		}

		update_user_meta( $user_id, self::REFERRED_BY_META, $referrer_id );
	}

	/**
	 * The code this visitor would get: the remembered link first, then
	 * the account's own "referred by". '' when none or not allowed.
	 */
	public static function visitor_code(): string {
		$user_id = get_current_user_id();
		$code    = isset( $_COOKIE[ self::COOKIE_NAME ] ) ? strtoupper( sanitize_text_field( wp_unslash( $_COOKIE[ self::COOKIE_NAME ] ) ) ) : '';
		$referrer_id = $code ? self::find_user_by_code( $code ) : 0;

		if ( ! $referrer_id && $user_id && self::referred_by( $user_id ) ) {
			$referrer_id = self::referred_by( $user_id );
			$code        = (string) get_user_meta( $referrer_id, self::CODE_META, true );
		}

		if ( ! $referrer_id || '' === $code || ( $user_id && $user_id === $referrer_id ) ) {
			return '';
		}
		if ( $user_id && self::has_ordered_before( '', $user_id ) ) {
			return '';
		}
		return $code;
	}

	/* ---------- New customer check ---------- */

	/**
	 * True when this email or account already has a paid order.
	 * $exclude_order_id leaves out the order being checked.
	 */
	public static function has_ordered_before( string $email, int $user_id = 0, int $exclude_order_id = 0 ): bool {
		$email = strtolower( trim( $email ) );
		$key   = $email . '|' . $user_id . '|' . $exclude_order_id;
		if ( isset( self::$ordered_cache[ $key ] ) ) {
			return self::$ordered_cache[ $key ];
		}

		// A giveaway prize isn't a first order. Nobody can win twice, so two is enough to look at.
		$bought = static fn( array $orders ): bool => (bool) array_filter( $orders, static fn( $order ): bool => YeffoPrint_Giveaway_Prize::CREATED_VIA !== $order->get_created_via() );
		$found  = false;
		$base   = [
			'status'  => self::PAID_STATUSES,
			'type'    => 'shop_order',
			'limit'   => 2,
			'exclude' => $exclude_order_id ? [ $exclude_order_id ] : [],
		];
		if ( $user_id ) {
			$found = $bought( wc_get_orders( $base + [ 'customer_id' => $user_id ] ) );
		}
		if ( ! $found && is_email( $email ) ) {
			$found = $bought( wc_get_orders( $base + [ 'billing_email' => $email ] ) );
		}

		self::$ordered_cache[ $key ] = $found;
		return $found;
	}

	private static function normalize_address( string $line, string $postcode ): string {
		$line = strtolower( preg_replace( '/[^a-z0-9]/i', '', $line ) );
		$zip  = strtolower( preg_replace( '/[^a-z0-9]/i', '', $postcode ) );
		return ( '' === $line || '' === $zip ) ? '' : $line . '|' . $zip;
	}

	/** Why this order can't use $referrer_id's code, or '' when it can. */
	private static function self_referral_reason( int $referrer_id, string $email, int $customer_id, string $address = '' ): string {
		$referrer = get_userdata( $referrer_id );
		if ( ! $referrer ) {
			return __( 'Referral code no longer exists.', 'yeffoprint-core' );
		}
		if ( ( $customer_id && $customer_id === $referrer_id ) || ( '' !== $email && strtolower( $email ) === strtolower( $referrer->user_email ) ) ) {
			return __( 'You can’t use your own referral code.', 'yeffoprint-core' );
		}
		if ( '' !== $address ) {
			foreach ( [ 'shipping', 'billing' ] as $type ) {
				$theirs = self::normalize_address( (string) get_user_meta( $referrer_id, $type . '_address_1', true ), (string) get_user_meta( $referrer_id, $type . '_postcode', true ) );
				if ( '' !== $theirs && $theirs === $address ) {
					return __( 'Ships to the same address as the person who referred them.', 'yeffoprint-core' );
				}
			}
		}
		return '';
	}

	/* ---------- The virtual coupon ---------- */

	public function virtual_coupon( $data, $code ) {
		if ( false !== $data || ! self::enabled() ) {
			return $data;
		}
		$code = strtoupper( (string) $code );
		if ( ! self::find_user_by_code( $code ) ) {
			return $data;
		}
		// A real coupon with the same code always wins.
		if ( wc_get_coupon_id_by_code( $code ) ) {
			return $data;
		}

		return [
			'code'           => $code,
			'discount_type'  => self::COUPON_TYPE,
			'amount'         => self::friend_percent(),
			'individual_use' => true,
		];
	}

	public function discount_types( array $types ): array {
		$types[ self::COUPON_TYPE ] = __( 'Referral (friend’s first order)', 'yeffoprint-core' );
		return $types;
	}

	public function product_coupon_types( array $types ): array {
		$types[] = self::COUPON_TYPE;
		return $types;
	}

	/** Per item: the percentage off that item's price. */
	public function discount_amount( $discount, $discounting_amount, $cart_item, $single, $coupon ) {
		if ( ! $coupon instanceof \WC_Coupon || ! $coupon->is_type( self::COUPON_TYPE ) ) {
			return $discount;
		}
		$qty    = ( $single || ! is_array( $cart_item ) ) ? 1 : max( 1, (int) ( $cart_item['quantity'] ?? 1 ) );
		$amount = (float) $coupon->get_amount() * ( (float) $discounting_amount / 100 ) * $qty;
		return min( $amount, (float) $discounting_amount * $qty );
	}

	/** Then the total is capped (default $25), shared across the items by size. Amounts here are in cents. */
	public function cap_discount( $discounts, $coupon ) {
		if ( ! $coupon instanceof \WC_Coupon || ! $coupon->is_type( self::COUPON_TYPE ) || ! is_array( $discounts ) ) {
			return $discounts;
		}
		$cap   = (int) round( self::friend_cap() * 100 );
		$total = array_sum( $discounts );
		if ( $cap <= 0 || $total <= $cap ) {
			return $discounts;
		}

		$scaled = [];
		$used   = 0;
		foreach ( $discounts as $key => $cents ) {
			$scaled[ $key ] = (int) floor( $cents * $cap / $total );
			$used          += $scaled[ $key ];
		}
		// Rounding leftovers go on the biggest item.
		if ( $used < $cap && $scaled ) {
			$biggest            = array_keys( $discounts, max( $discounts ), true )[0];
			$scaled[ $biggest ] += $cap - $used;
		}
		return $scaled;
	}

	public function coupon_is_valid( $valid, $coupon ) {
		if ( ! $valid || ! $coupon instanceof \WC_Coupon || ! $coupon->is_type( self::COUPON_TYPE ) ) {
			return $valid;
		}
		if ( ! self::enabled() ) {
			throw new Exception( esc_html__( 'Referral discounts are turned off right now.', 'yeffoprint-core' ) );
		}

		$referrer_id = self::find_user_by_code( $coupon->get_code() );
		$user_id     = get_current_user_id();
		$email       = ( function_exists( 'WC' ) && WC()->customer ) ? (string) WC()->customer->get_billing_email() : '';

		$reason = self::self_referral_reason( $referrer_id, $email, $user_id );
		if ( '' !== $reason ) {
			throw new Exception( esc_html( $reason ) );
		}
		if ( self::has_ordered_before( $email, $user_id ) ) {
			throw new Exception( esc_html__( 'This referral discount is for a first order only.', 'yeffoprint-core' ) );
		}
		return $valid;
	}

	public function coupon_label( $label, $coupon ) {
		if ( $coupon instanceof \WC_Coupon && $coupon->is_type( self::COUPON_TYPE ) ) {
			$referrer_id = self::find_user_by_code( $coupon->get_code() );
			/* translators: %s: referrer's first name and last initial */
			return sprintf( __( 'Referral from %s', 'yeffoprint-core' ), self::short_name( $referrer_id ) );
		}
		return $label;
	}

	/** Puts the remembered code on the cart, quietly, unless the shopper took it off. */
	public function auto_apply( $cart ): void {
		static $running = false;
		if ( $running || ! $cart instanceof \WC_Cart || ! self::enabled() || ( is_admin() && ! wp_doing_ajax() && ! WC()->is_rest_api_request() ) ) {
			return;
		}
		if ( $cart->is_empty() ) {
			return;
		}

		$code = self::visitor_code();
		if ( '' === $code ) {
			return;
		}
		$lower = wc_format_coupon_code( $code );
		if ( $cart->has_discount( $lower ) ) {
			return;
		}
		if ( WC()->session && WC()->session->get( self::SESSION_REMOVED ) === $lower ) {
			return;
		}
		// Another coupon is already on: leave it (the referral coupon is single-use with others).
		if ( $cart->get_applied_coupons() ) {
			return;
		}

		$running = true;
		$coupon  = new \WC_Coupon( $lower );
		$check   = ( new \WC_Discounts( $cart ) )->is_coupon_valid( $coupon );
		$running = false;
		if ( true !== $check ) {
			return;
		}

		$applied   = $cart->get_applied_coupons();
		$applied[] = $lower;
		$cart->set_applied_coupons( $applied );
	}

	public function remember_removed( $code ): void {
		if ( WC()->session && self::find_user_by_code( (string) $code ) ) {
			WC()->session->set( self::SESSION_REMOVED, wc_format_coupon_code( (string) $code ) );
		}
	}

	/* ---------- Checkout ---------- */

	/** @return array{0:string,1:int} The referral code on this order and its referrer. */
	private static function order_referral( \WC_Order $order ): array {
		foreach ( $order->get_items( 'coupon' ) as $item ) {
			$code        = strtoupper( (string) $item->get_code() );
			$referrer_id = self::find_user_by_code( $code );
			if ( $referrer_id ) {
				return [ $code, $referrer_id ];
			}
		}
		return [ '', 0 ];
	}

	private static function order_address( \WC_Order $order ): string {
		$line = $order->get_shipping_address_1() ?: $order->get_billing_address_1();
		$zip  = $order->get_shipping_postcode() ?: $order->get_billing_postcode();
		return self::normalize_address( (string) $line, (string) $zip );
	}

	/** '' when the order may keep its referral discount, else the message to show. */
	private static function checkout_problem( \WC_Order $order ): string {
		[ $code, $referrer_id ] = self::order_referral( $order );
		if ( ! $referrer_id ) {
			return '';
		}
		$reason = self::self_referral_reason( $referrer_id, (string) $order->get_billing_email(), (int) $order->get_customer_id(), self::order_address( $order ) );
		if ( '' !== $reason ) {
			return $reason . ' ' . __( 'Please remove the referral code to continue.', 'yeffoprint-core' );
		}
		if ( self::has_ordered_before( (string) $order->get_billing_email(), (int) $order->get_customer_id(), (int) $order->get_id() ) ) {
			return __( 'Welcome back! The referral discount is for a first order only. Please remove the referral code to continue.', 'yeffoprint-core' );
		}
		return '';
	}

	public function check_store_api_checkout( $order, $request = null ): void {
		if ( ! $order instanceof \WC_Order ) {
			return;
		}
		// Only when placing the order, not while the shopper is still filling in the form.
		if ( $request instanceof \WP_REST_Request && 'POST' !== $request->get_method() ) {
			return;
		}
		$problem = self::checkout_problem( $order );
		if ( '' !== $problem && class_exists( '\Automattic\WooCommerce\StoreApi\Exceptions\RouteException' ) ) {
			throw new \Automattic\WooCommerce\StoreApi\Exceptions\RouteException( 'yeffoprint_referral_not_allowed', esc_html( $problem ), 400 );
		}
	}

	public function check_classic_checkout( $data, $errors ): void {
		if ( ! $errors instanceof \WP_Error || ! WC()->cart ) {
			return;
		}
		foreach ( WC()->cart->get_applied_coupons() as $code ) {
			$referrer_id = self::find_user_by_code( $code );
			if ( ! $referrer_id ) {
				continue;
			}
			$email   = (string) ( $data['billing_email'] ?? '' );
			$address = self::normalize_address( (string) ( $data['shipping_address_1'] ?? $data['billing_address_1'] ?? '' ), (string) ( $data['shipping_postcode'] ?? $data['billing_postcode'] ?? '' ) );
			$reason  = self::self_referral_reason( $referrer_id, $email, get_current_user_id(), $address );
			if ( '' === $reason && self::has_ordered_before( $email, get_current_user_id() ) ) {
				$reason = __( 'Welcome back! The referral discount is for a first order only.', 'yeffoprint-core' );
			}
			if ( '' !== $reason ) {
				$errors->add( 'yeffoprint_referral_not_allowed', $reason . ' ' . __( 'Please remove the referral code to continue.', 'yeffoprint-core' ) );
			}
		}
	}

	public function tag_order_id( $order_id ): void {
		$order = wc_get_order( $order_id );
		if ( $order ) {
			$this->tag_order( $order );
		}
	}

	/** Saves who referred this order, for the admin list and the payout. */
	public function tag_order( $order ): void {
		if ( ! $order instanceof \WC_Order || $order->get_meta( self::ORDER_REFERRER_META ) ) {
			return;
		}
		[ $code, $referrer_id ] = self::order_referral( $order );
		if ( ! $referrer_id ) {
			return;
		}
		$order->update_meta_data( self::ORDER_REFERRER_META, $referrer_id );
		$order->update_meta_data( self::ORDER_CODE_META, $code );
		$order->save();
	}

	/* ---------- Paying the referrer ---------- */

	public function maybe_reward_referrer( $order_id ): void {
		$order = wc_get_order( $order_id );
		if ( ! $order || ! self::enabled() ) {
			return;
		}
		$this->tag_order( $order );

		$referrer_id = (int) $order->get_meta( self::ORDER_REFERRER_META );
		if ( ! $referrer_id || '' !== (string) $order->get_meta( self::ORDER_STATUS_META ) ) {
			return; // Not a referral, or already decided.
		}

		$email    = strtolower( (string) $order->get_billing_email() );
		$friends  = (array) get_user_meta( $referrer_id, self::FRIENDS_META, true );
		$friends  = array_filter( array_map( 'strval', $friends ) );
		$block    = self::self_referral_reason( $referrer_id, $email, (int) $order->get_customer_id(), self::order_address( $order ) );

		if ( '' === $block && in_array( $email, $friends, true ) ) {
			$block = __( 'This friend already earned a referral credit.', 'yeffoprint-core' );
		}
		if ( '' === $block && self::has_ordered_before( $email, (int) $order->get_customer_id(), (int) $order->get_id() ) ) {
			// Only orders placed before this one count.
			$earlier = wc_get_orders( [
				'status'       => self::PAID_STATUSES,
				'billing_email' => $email,
				'limit'        => 1,
				'return'       => 'ids',
				'exclude'      => [ $order->get_id() ],
				'date_created' => '<' . $order->get_date_created()->getTimestamp(),
			] );
			if ( $earlier ) {
				$block = __( 'Not the friend’s first order.', 'yeffoprint-core' );
			}
		}
		if ( '' === $block && (float) $order->get_total_refunded() >= (float) $order->get_total() && (float) $order->get_total() > 0 ) {
			$block = __( 'Order was refunded.', 'yeffoprint-core' );
		}

		if ( '' !== $block ) {
			$order->update_meta_data( self::ORDER_STATUS_META, 'blocked' );
			$order->update_meta_data( self::ORDER_NOTE_META, $block );
			$order->save();
			$order->add_order_note( sprintf( 'Referral credit not paid: %s', $block ) );
			return;
		}

		$points = self::points_per_referral();

		// Saved before paying, so the three status hooks can never pay twice.
		$order->update_meta_data( self::ORDER_STATUS_META, 'credited' );
		$order->update_meta_data( self::ORDER_POINTS_META, $points );
		$order->save();

		$friends[] = $email;
		update_user_meta( $referrer_id, self::FRIENDS_META, array_values( array_unique( $friends ) ) );
		if ( $order->get_customer_id() ) {
			update_user_meta( $order->get_customer_id(), self::REWARDED_META, 1 );
		}

		$friend_name = trim( $order->get_billing_first_name() . ' ' . mb_substr( (string) $order->get_billing_last_name(), 0, 1 ) );
		$friend_name = '' !== $friend_name ? $friend_name . ( $order->get_billing_last_name() ? '.' : '' ) : __( 'A friend', 'yeffoprint-core' );

		YeffoPrint_Rewards::adjust_balance(
			$referrer_id,
			$points,
			/* translators: 1: friend's first name + initial, 2: order number */
			sprintf( __( 'Referral credit: %1$s’s first order #%2$s', 'yeffoprint-core' ), $friend_name, $order->get_order_number() ),
			0
		);
		$order->add_order_note( sprintf( 'Referral credit paid: %s (%d points) to %s.', self::money( YeffoPrint_Rewards::points_to_dollars( $points ) ), $points, self::short_name( $referrer_id ) ) );

		self::email_referrer( $referrer_id, $friend_name, $points );
	}

	private static function email_referrer( int $referrer_id, string $friend_name, int $points ): void {
		$user = get_userdata( $referrer_id );
		if ( ! $user || ! function_exists( 'WC' ) ) {
			return;
		}
		$amount  = self::money( YeffoPrint_Rewards::points_to_dollars( $points ) );
		/* translators: %s: dollar amount */
		$heading = sprintf( __( 'You earned %s store credit', 'yeffoprint-core' ), $amount );
		$link    = wc_get_account_endpoint_url( 'rewards' );
		$body    = '<p>' . esc_html( sprintf(
			/* translators: 1: friend name, 2: dollar amount */
			__( '%1$s just got their first YeffoDesign order, thanks to you. We added %2$s of store credit to your account.', 'yeffoprint-core' ),
			$friend_name,
			$amount
		) ) . '</p>'
			. '<p>' . esc_html__( 'Use it on your next order from My Account › Rewards, and keep sharing your link. Every friend who orders earns you more.', 'yeffoprint-core' ) . '</p>'
			. '<p><a href="' . esc_url( $link ) . '" style="display:inline-block;padding:12px 20px;background:#00A3E0;color:#062033;border-radius:8px;text-decoration:none;font-weight:bold;">' . esc_html__( 'See my rewards', 'yeffoprint-core' ) . '</a></p>';

		$mailer = WC()->mailer();
		$mailer->send( $user->user_email, $heading, $mailer->wrap_message( $heading, $body ), [ 'Content-Type: text/html; charset=UTF-8' ] );
	}

	/* ---------- Stats (My Account + admin) ---------- */

	/** @return array{credited:int,waiting:int,earned_points:int} */
	public static function stats_for( int $referrer_id ): array {
		$orders = wc_get_orders( [
			'limit'      => 500,
			'return'     => 'objects',
			'status'     => array_merge( self::PAID_STATUSES, [ 'pending' ] ),
			'meta_query' => [ [ 'key' => self::ORDER_REFERRER_META, 'value' => (string) $referrer_id ] ], // phpcs:ignore WordPress.DB.SlowDBQuery.slow_db_query_meta_query -- the customer's own Rewards tab.
		] );
		$stats = [ 'credited' => 0, 'waiting' => 0, 'earned_points' => 0 ];
		foreach ( $orders as $order ) {
			$status = (string) $order->get_meta( self::ORDER_STATUS_META );
			if ( 'credited' === $status ) {
				$stats['credited']++;
				$stats['earned_points'] += (int) $order->get_meta( self::ORDER_POINTS_META );
			} elseif ( '' === $status && $order->is_paid() ) {
				$stats['waiting']++;
			}
		}
		return $stats;
	}

	/** Recent referral orders for the admin app. */
	public static function recent( int $limit = 100 ): array {
		$orders = wc_get_orders( [
			'limit'      => $limit,
			'orderby'    => 'date',
			'order'      => 'DESC',
			'return'     => 'objects',
			'meta_query' => [ [ 'key' => self::ORDER_REFERRER_META, 'compare' => 'EXISTS' ] ], // phpcs:ignore WordPress.DB.SlowDBQuery.slow_db_query_meta_query -- admin list, capped.
		] );
		$rows = [];
		foreach ( $orders as $order ) {
			$referrer_id = (int) $order->get_meta( self::ORDER_REFERRER_META );
			$status      = (string) $order->get_meta( self::ORDER_STATUS_META );
			$points      = (int) $order->get_meta( self::ORDER_POINTS_META );
			$discount    = 0.0;
			foreach ( $order->get_items( 'coupon' ) as $item ) {
				if ( self::find_user_by_code( (string) $item->get_code() ) ) {
					$discount += (float) $item->get_discount();
				}
			}
			if ( 'credited' === $status ) {
				$label = sprintf( 'Credited %s', self::money( YeffoPrint_Rewards::points_to_dollars( $points ) ) );
			} elseif ( 'blocked' === $status ) {
				$label = 'Not credited: ' . (string) $order->get_meta( self::ORDER_NOTE_META );
			} elseif ( $order->is_paid() ) {
				$label = 'Paid, credit when it ships';
			} else {
				$label = 'Not paid yet';
			}
			$rows[] = [
				'order_id'     => $order->get_id(),
				'order_number' => $order->get_order_number(),
				'date'         => $order->get_date_created() ? $order->get_date_created()->format( 'c' ) : '',
				'referrer'     => self::short_name( $referrer_id ),
				'referrer_email' => ( $u = get_userdata( $referrer_id ) ) ? $u->user_email : '',
				'friend'       => trim( $order->get_billing_first_name() . ' ' . $order->get_billing_last_name() ),
				'friend_email' => (string) $order->get_billing_email(),
				'code'         => (string) $order->get_meta( self::ORDER_CODE_META ),
				'total'        => (float) $order->get_total(),
				'discount'     => round( $discount, 2 ),
				'state'        => $status ?: ( $order->is_paid() ? 'waiting' : 'unpaid' ),
				'label'        => $label,
				'credit'       => 'credited' === $status ? YeffoPrint_Rewards::points_to_dollars( $points ) : 0,
			];
		}
		return $rows;
	}

	/* ---------- Friend banner ---------- */

	public function friend_banner(): void {
		if ( is_admin() || ! self::enabled() || ( function_exists( 'is_checkout' ) && is_checkout() ) ) {
			return;
		}
		$code = self::visitor_code();
		if ( '' === $code ) {
			return;
		}
		$name = self::short_name( self::find_user_by_code( $code ) );
		$pct  = rtrim( rtrim( number_format( self::friend_percent(), 2 ), '0' ), '.' );
		?>
		<div class="yp-ref-banner" data-yp-ref-banner style="position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:9990;max-width:calc(100% - 32px);display:none;align-items:center;gap:12px;padding:12px 12px 12px 18px;border-radius:14px;background:#d1007a;color:#fff;font-weight:600;font-size:15px;line-height:1.35;box-shadow:0 8px 24px rgba(20,24,38,.25);">
			<span>
				<?php
				/* translators: 1: referrer first name + initial, 2: percent */
				echo esc_html( sprintf( __( '%1$s sent you %2$s%% off your first order. It’s applied at checkout.', 'yeffoprint-core' ), $name, $pct ) );
				?>
			</span>
			<button type="button" data-yp-ref-banner-close aria-label="<?php esc_attr_e( 'Close', 'yeffoprint-core' ); ?>" style="flex:none;width:36px;height:36px;border:0;border-radius:10px;background:rgba(255,255,255,.18);color:#fff;font-size:20px;line-height:1;cursor:pointer;">&times;</button>
		</div>
		<script>
		( function () {
			var el = document.querySelector( '[data-yp-ref-banner]' );
			if ( ! el ) { return; }
			try { if ( sessionStorage.getItem( 'ypRefBanner' ) ) { return; } } catch ( e ) {}
			el.style.display = 'flex';
			el.querySelector( '[data-yp-ref-banner-close]' ).addEventListener( 'click', function () {
				el.style.display = 'none';
				try { sessionStorage.setItem( 'ypRefBanner', '1' ); } catch ( e ) {}
			} );
		} )();
		</script>
		<?php
	}
}
