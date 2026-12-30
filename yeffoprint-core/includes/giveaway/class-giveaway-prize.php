<?php
/**
 * Sending a giveaway winner their case. Direct request 2026-12-29: "When
 * the winner is selected can they get an email to confirm their shipping
 * details and I can print a label through the site? Basically a free order
 * would be input?"
 *
 * The winner's email has a private link to /giveaway/. The form there makes
 * one $0 order in Preparing for Shipment (the case is printed before its
 * week opens), so the label, packing slip and tracking email work like any
 * other order's.
 *
 *  - The link's key is worked out from the draw, not stored. It stops
 *    working when someone else is drawn or the reply days run out. Staff can
 *    use it after that, for a winner who replied with an address instead.
 *  - Opening the link moves the key into a cookie and out of the address
 *    bar, so the ad pixel never sees it.
 *  - The order line has no product and no print snapshot, so the prize isn't
 *    listed as something to print and holds no filament. PACKED on the line
 *    gives the box its weight (class-print-parcel.php).
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Giveaway_Prize {

	public const CREATED_VIA = 'giveaway';

	/** Order line: the case's own weight and closed size, as in YeffoPrint_Print_Parcel::META. */
	public const PACKED = '_yp_prize_packed';

	/** All three hold 24 or 25 vials: 315 to 325 g sliced, plus the screws. */
	private const CASE_PACKED = [ 'oz' => 12.0, 'l' => 5.6, 'w' => 4.9, 'h' => 2.4 ];

	private const COOKIE      = 'yp_giveaway_prize';
	private const LOCK_OPTION = 'yeffoprint_giveaway_claim_lock_';

	public function __construct() {
		add_action( 'rest_api_init', [ $this, 'register_routes' ] );
	}

	/* ---------- The link ---------- */

	private static function key( int $week, array $draw ): string {
		return substr( hash_hmac( 'sha256', implode( '|', [ 'giveaway-prize', $week, $draw['entry'], $draw['drawn_at'], strtolower( $draw['email'] ) ] ), wp_salt( 'auth' ) ), 0, 40 );
	}

	public static function url( int $week, array $draw ): string {
		return add_query_arg( [ 'prize' => $week, 'key' => self::key( $week, $draw ) ], YeffoPrint_Giveaway::page_url() );
	}

	/** Midnight Pacific after the last day to reply. */
	public static function deadline( int $emailed_at ): int {
		$day = ( new \DateTimeImmutable( '@' . $emailed_at ) )->setTimezone( YeffoPrint_Giveaway::timezone() );
		return $day->modify( '+' . ( YeffoPrint_Giveaway::REPLY_DAYS + 1 ) . ' days' )->setTime( 0, 0 )->getTimestamp();
	}

	public static function reply_by( int $emailed_at ): string {
		return wp_date( 'l, F j', self::deadline( $emailed_at ) - HOUR_IN_SECONDS, YeffoPrint_Giveaway::timezone() );
	}

	/** Called before the giveaway page decides who may see it. True when this visit is about a prize. */
	public static function on_page(): bool {
		// phpcs:disable WordPress.Security.NonceVerification.Recommended -- A link from our email; the key is the check.
		if ( isset( $_GET['prize'], $_GET['key'] ) ) {
			setcookie( self::COOKIE, absint( $_GET['prize'] ) . '.' . sanitize_key( wp_unslash( $_GET['key'] ) ), [
				'path'     => COOKIEPATH ?: '/',
				'secure'   => is_ssl(),
				'httponly' => true,
				'samesite' => 'Lax',
			] );
			wp_safe_redirect( add_query_arg( 'claim', '1', get_permalink() ) );
			exit;
		}
		return isset( $_GET['claim'] );
		// phpcs:enable
	}

	/** @return array{week:int,draw:array,round:array}|null The draw this visitor's link is for, whatever its state. */
	private static function visitor(): ?array {
		[ $week, $key ] = array_pad( explode( '.', sanitize_text_field( wp_unslash( $_COOKIE[ self::COOKIE ] ?? '' ) ), 2 ), 2, '' );
		$week           = (int) $week;
		$round          = YeffoPrint_Giveaway::round( $week );
		$draw           = $round ? YeffoPrint_Giveaway::standing( YeffoPrint_Giveaway::draws(), $week ) : null;
		if ( ! $draw || ! $draw['emailed_at'] && ! current_user_can( 'manage_woocommerce' ) || ! hash_equals( self::key( $week, $draw ), $key ) ) {
			return null;
		}
		return [ 'week' => $week, 'draw' => $draw, 'round' => $round ];
	}

	private static function is_late( array $draw ): bool {
		return $draw['emailed_at'] && YeffoPrint_Giveaway::now() >= self::deadline( (int) $draw['emailed_at'] ) && ! current_user_can( 'manage_woocommerce' );
	}

	/** What the giveaway block shows someone who followed a prize link, or null on any other visit. */
	public static function page_data(): ?array {
		if ( ! isset( $_GET['claim'] ) ) { // phpcs:ignore WordPress.Security.NonceVerification.Recommended -- Display only.
			return null;
		}
		$visitor = self::visitor();
		if ( ! $visitor ) {
			return [ 'state' => 'invalid', 'contact' => YeffoPrint_Giveaway::contact_email() ];
		}
		[ 'draw' => $draw, 'round' => $round ] = $visitor;
		return [
			'state'    => 'claimed' === $draw['status'] ? 'claimed' : ( self::is_late( $draw ) ? 'late' : 'form' ),
			'staff'    => current_user_can( 'manage_woocommerce' ),
			'contact'  => YeffoPrint_Giveaway::contact_email(),
			'case'     => $round['name'],
			'photo'    => $round['photo'],
			'first'    => $draw['name'],
			'email'    => $draw['email'],
			'reply_by' => $draw['emailed_at'] ? self::reply_by( (int) $draw['emailed_at'] ) : '',
			'states'   => WC()->countries->get_states( 'US' ) ?: [],
		];
	}

	/* ---------- The form ---------- */

	public function register_routes(): void {
		register_rest_route( 'yeffoprint-core/v1', '/giveaway/claim', [
			'methods'             => \WP_REST_Server::CREATABLE,
			'callback'            => [ $this, 'claim' ],
			'permission_callback' => [ 'YeffoPrint_Rest_Security', 'guest_or_nonced_write' ],
		] );
	}

	private static function error( string $message, string $field = '', int $status = 400 ): \WP_Error {
		return new \WP_Error( 'yeffoprint_giveaway', $message, [ 'status' => $status, 'field' => $field ] );
	}

	/** @return \WP_REST_Response|\WP_Error */
	public function claim( \WP_REST_Request $request ) {
		$visitor = self::visitor();
		if ( ! $visitor ) {
			return self::error( __( 'That link has stopped working. Please open the one in your email again.', 'yeffoprint-core' ), '', 403 );
		}
		$address = self::read_address( $request );
		if ( is_wp_error( $address ) ) {
			return $address;
		}
		if ( ! rest_sanitize_boolean( $request->get_param( 'agree' ) ) ) {
			return self::error( __( 'Please confirm you’re 18 or older and live in the US.', 'yeffoprint-core' ), 'agree' );
		}

		// One order per week, even when the button is tapped twice: add_option() is a single INSERT.
		$week = $visitor['week'];
		$lock = self::LOCK_OPTION . $week;
		if ( ! add_option( $lock, time(), '', false ) ) {
			if ( time() - (int) get_option( $lock, 0 ) < MINUTE_IN_SECONDS ) {
				return self::error( __( 'We’re already saving that. Please wait a moment.', 'yeffoprint-core' ), '', 409 );
			}
			update_option( $lock, time(), false );
		}
		try {
			wp_cache_delete( YeffoPrint_Giveaway::DRAWS_OPTION, 'options' );
			$visitor = self::visitor(); // Fresh: they may have been passed over, or claimed it in another tab.
			if ( ! $visitor || self::is_late( $visitor['draw'] ) ) {
				return self::error( __( 'The time to claim this prize has passed. Reply to our email if you think that’s wrong.', 'yeffoprint-core' ), '', 409 );
			}
			if ( 'claimed' !== $visitor['draw']['status'] ) {
				$order = self::create_order( $visitor, $address );
				YeffoPrint_Giveaway::mark_claimed( $week, $order->get_id() );
				self::send_confirmation( $visitor, $order );
				YeffoPrint_Admin_Push::send_to_admins( [
					/* translators: %s: case name */
					'title' => sprintf( __( 'Ship the YeffoVault %s prize', 'yeffoprint-core' ), $visitor['round']['name'] ),
					/* translators: 1: winner's name, 2: order number */
					'body'  => sprintf( __( '%1$s sent a shipping address. Order %2$s is ready for its label.', 'yeffoprint-core' ), $address['first_name'], $order->get_order_number() ),
					'url'   => admin_url( 'admin.php?page=' . YeffoPrint_Admin_Push::APP_SLUG ) . '#/order/' . $order->get_id(),
					'tag'   => 'order-' . $order->get_id(),
				] );
			}
		} catch ( \Throwable $e ) {
			wc_get_logger()->error( 'Giveaway prize order: ' . $e->getMessage(), [ 'source' => 'yeffoprint-giveaway' ] );
			return self::error( __( 'We couldn’t save that just now. Please try again in a few minutes.', 'yeffoprint-core' ), '', 500 );
		} finally {
			delete_option( $lock );
		}
		return rest_ensure_response( [ 'success' => true ] );
	}

	/** @return array<string,string>|\WP_Error */
	private static function read_address( \WP_REST_Request $request ) {
		$address = [ 'country' => 'US' ];
		foreach ( [ 'first_name' => 60, 'last_name' => 60, 'address_1' => 100, 'address_2' => 100, 'city' => 60, 'state' => 2, 'postcode' => 10, 'phone' => 30 ] as $field => $max ) {
			$address[ $field ] = mb_substr( trim( sanitize_text_field( (string) $request->get_param( $field ) ) ), 0, $max );
		}
		foreach ( [
			'first_name' => __( 'Please enter your first name.', 'yeffoprint-core' ),
			'last_name'  => __( 'Please enter your last name.', 'yeffoprint-core' ),
			'address_1'  => __( 'Please enter your street address.', 'yeffoprint-core' ),
			'city'       => __( 'Please enter your city.', 'yeffoprint-core' ),
		] as $field => $message ) {
			if ( '' === $address[ $field ] ) {
				return self::error( $message, $field );
			}
		}
		$address['state'] = strtoupper( $address['state'] );
		if ( ! isset( ( WC()->countries->get_states( 'US' ) ?: [] )[ $address['state'] ] ) ) {
			return self::error( __( 'Please choose your state.', 'yeffoprint-core' ), 'state' );
		}
		$address['postcode'] = wc_format_postcode( $address['postcode'], 'US' );
		if ( '' === $address['postcode'] || ! \WC_Validation::is_postcode( $address['postcode'], 'US' ) ) {
			return self::error( __( 'Please enter a 5-digit ZIP code.', 'yeffoprint-core' ), 'postcode' );
		}
		$phone = YeffoPrint_Phone_Number::format( $address['phone'], 'US' );
		if ( null === $phone ) {
			return self::error( __( 'Please enter a phone number the carrier can reach you on, like 503-555-0123.', 'yeffoprint-core' ), 'phone' );
		}
		$address['phone'] = $phone;
		return $address;
	}

	/* ---------- The order ---------- */

	/** @throws \Exception When WooCommerce can't save it. */
	private static function create_order( array $visitor, array $address ): \WC_Order {
		[ 'week' => $week, 'draw' => $draw, 'round' => $round ] = $visitor;

		$order = wc_create_order( [ 'status' => 'pending', 'created_via' => self::CREATED_VIA ] );
		if ( is_wp_error( $order ) ) {
			throw new \Exception( $order->get_error_message() );
		}
		$order->set_address( $address, 'shipping' );
		$order->set_address( $address + [ 'email' => $draw['email'] ], 'billing' );

		$item = new \WC_Order_Item_Product();
		/* translators: %s: case name */
		$item->set_name( sprintf( __( 'YeffoVault %s (giveaway prize)', 'yeffoprint-core' ), $round['name'] ) );
		$item->set_quantity( 1 );
		$item->add_meta_data( self::PACKED, self::CASE_PACKED, true );
		$order->add_item( $item );

		$shipping = new \WC_Order_Item_Shipping();
		$shipping->set_method_title( __( 'Free shipping', 'yeffoprint-core' ) );
		$shipping->set_method_id( 'free_shipping' );
		$order->add_item( $shipping );

		// They didn't buy it, so no "How was your order?" email.
		$order->update_meta_data( YeffoPrint_Review_Request::ORDER_META, 'giveaway' );
		$order->set_date_paid( time() ); // Nothing to pay, and an order with no paid date reads as unpaid.
		$order->calculate_totals( false );
		$order->save();

		// No "Thanks for your order" or "New order" emails: the winner gets ours, staff get an alert.
		$off    = static fn(): bool => false;
		$emails = [ 'customer_processing_order', 'new_order' ];
		foreach ( $emails as $email ) {
			add_filter( 'woocommerce_email_enabled_' . $email, $off, 999 );
		}
		// Through Processing, which is what queues the packing slip.
		$order->update_status( 'processing', current_user_can( 'manage_woocommerce' )
			/* translators: %d: week number */
			? sprintf( __( 'Giveaway prize, week %d. Shipping details entered by staff.', 'yeffoprint-core' ), $week )
			/* translators: %d: week number */
			: sprintf( __( 'Giveaway prize, week %d. The winner entered these details and confirmed they’re 18 or older and live in the US.', 'yeffoprint-core' ), $week ) );
		$order->update_status( YeffoPrint_Order_Preparing_Status::STATUS );
		foreach ( $emails as $email ) {
			remove_filter( 'woocommerce_email_enabled_' . $email, $off, 999 );
		}
		return $order;
	}

	private static function send_confirmation( array $visitor, \WC_Order $order ): void {
		YeffoPrint_Giveaway::send(
			$visitor['draw']['email'],
			__( 'We have your shipping details', 'yeffoprint-core' ),
			__( 'Your prize is next', 'yeffoprint-core' ),
			YeffoPrint_Giveaway::p( sprintf( /* translators: %s: first name */ __( 'Hi %s,', 'yeffoprint-core' ), $order->get_shipping_first_name() ) ) .
			YeffoPrint_Giveaway::p( sprintf( /* translators: %s: case name */ __( 'Thank you. We’ll send your YeffoVault %s here:', 'yeffoprint-core' ), $visitor['round']['name'] ) ) .
			'<p>' . wp_kses_post( $order->get_formatted_shipping_address() ) . '</p>' .
			YeffoPrint_Giveaway::p( __( 'If something is wrong, reply to this email soon and we’ll fix it. We’ll email you the tracking number when it ships.', 'yeffoprint-core' ) ) .
			YeffoPrint_Giveaway::p( 'Yeffo' )
		);
	}

	/* ---------- Dashboard ---------- */

	/** What Customers › Giveaway shows with a draw that still stands. */
	public static function admin_data( int $week, array $draw ): array {
		$order = ! empty( $draw['order_id'] ) ? wc_get_order( $draw['order_id'] ) : null;
		return [
			'reply_by'  => $draw['emailed_at'] ? self::reply_by( (int) $draw['emailed_at'] ) : '',
			'late'      => $draw['emailed_at'] && YeffoPrint_Giveaway::now() >= self::deadline( (int) $draw['emailed_at'] ),
			'claim_url' => in_array( $draw['status'], [ 'drawn', 'emailed' ], true ) ? self::url( $week, $draw ) : '',
			'order'     => $order instanceof \WC_Order ? [
				'id'     => $order->get_id(),
				'number' => $order->get_order_number(),
				'status' => wc_get_order_status_name( $order->get_status() ),
				'ship'   => $order->has_status( [ 'processing', YeffoPrint_Order_Preparing_Status::STATUS ] ),
			] : null,
		];
	}
}
