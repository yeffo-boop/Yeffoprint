<?php
/**
 * "Ship this with your open order?" on the cart and checkout pages.
 *
 * Direct report (2026-12-07): a customer added a missed label by
 * shopping normally instead of through the "Add to this order" link, so
 * checkout charged shipping again. The add-on flow itself worked
 * (class-order-addon-checkout.php); he just never entered it. Jeff
 * agreed to a note at normal checkout offering to ship the cart with
 * an order that hasn't shipped yet.
 *
 * Who sees it: a signed-in customer with an order that can still take
 * an add-on, or a guest whose browser placed one (a cookie written on
 * the order-received page holds that order's id and key, so ownership
 * is still checked with the order key like /add-to-order/). Pressing
 * the button starts the same add-on session the email link starts, and
 * checkout then offers only "Ships with Order N". While that session is
 * on, the note says so and offers "Ship separately instead".
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Order_Addon_Nudge {

	/** Guest cookie: "order_id:order_key" of the last order this browser placed. */
	public const COOKIE = 'yp_last_order';

	private const COOKIE_DAYS = 30;

	private const ACTION_JOIN     = 'yp_ship_with';
	private const ACTION_SEPARATE = 'yp_ship_separately';
	private const NONCE_FIELD     = 'yp_sw_nonce';

	public function __construct() {
		add_action( 'template_redirect', [ $this, 'remember_guest_order' ] );
		add_action( 'template_redirect', [ $this, 'handle_action' ] );
		add_filter( 'render_block_woocommerce/checkout', [ $this, 'prepend_notice' ] );
		add_filter( 'render_block_woocommerce/cart', [ $this, 'prepend_notice' ] );
	}

	/** On the order-received page, remember the order for a guest so a later visit can still offer the add-on. */
	public function remember_guest_order(): void {
		if ( is_user_logged_in() || ! function_exists( 'is_order_received_page' ) || ! is_order_received_page() ) {
			return;
		}

		global $wp;
		$order_id = absint( $wp->query_vars['order-received'] ?? 0 );
		// phpcs:ignore WordPress.Security.NonceVerification.Recommended -- the order key is the access check.
		$key   = isset( $_GET['key'] ) ? sanitize_text_field( wp_unslash( $_GET['key'] ) ) : '';
		$order = $order_id ? wc_get_order( $order_id ) : false;
		if ( ! $order instanceof \WC_Order || '' === $key || ! hash_equals( $order->get_order_key(), $key ) ) {
			return;
		}

		// An add-on remembers its root, so the note offers the box the whole group ships in.
		$root = wc_get_order( YeffoPrint_Order_Addon::root_id_for( $order ) );
		if ( ! $root instanceof \WC_Order ) {
			return;
		}

		self::set_cookie( $root->get_id() . ':' . $root->get_order_key(), time() + self::COOKIE_DAYS * DAY_IN_SECONDS );
	}

	private static function set_cookie( string $value, int $expires ): void {
		if ( headers_sent() ) {
			return;
		}
		setcookie( self::COOKIE, $value, [
			'expires'  => $expires,
			'path'     => COOKIEPATH ?: '/',
			'domain'   => COOKIE_DOMAIN,
			'secure'   => is_ssl(),
			'httponly' => true,
			'samesite' => 'Lax',
		] );
	}

	/** The order this cart could ship with, or null. */
	public static function candidate(): ?\WC_Order {
		if ( ! function_exists( 'wc_get_orders' ) ) {
			return null;
		}

		$orders = [];

		if ( is_user_logged_in() ) {
			$orders = wc_get_orders( [
				'customer_id' => get_current_user_id(),
				'status'      => array_map( static fn( $s ) => 'wc-' . $s, YeffoPrint_Order_Addon::active_statuses() ),
				'limit'       => 10,
				'orderby'     => 'date',
				'order'       => 'DESC',
			] );
		} elseif ( ! empty( $_COOKIE[ self::COOKIE ] ) ) {
			$parts = explode( ':', sanitize_text_field( wp_unslash( $_COOKIE[ self::COOKIE ] ) ), 2 );
			$order = count( $parts ) === 2 ? wc_get_order( absint( $parts[0] ) ) : false;
			if ( $order instanceof \WC_Order && hash_equals( $order->get_order_key(), $parts[1] ) ) {
				$orders = [ $order ];
			}
		}

		foreach ( $orders as $order ) {
			if ( ! $order instanceof \WC_Order ) {
				continue;
			}
			$eligibility = YeffoPrint_Order_Addon::eligibility( $order );
			if ( $eligibility['eligible'] ) {
				return $eligibility['root'];
			}
		}

		return null;
	}

	/** Whether the current visitor may attach their cart to $root. */
	private static function may_use( \WC_Order $root ): bool {
		$candidate = self::candidate();
		if ( $candidate && $candidate->get_id() === $root->get_id() ) {
			return true;
		}
		// A signed-in customer's own order that candidate() didn't pick first.
		return is_user_logged_in() && YeffoPrint_Order_Addon::owns_order( $root, '' );
	}

	public function handle_action(): void {
		// phpcs:disable WordPress.Security.NonceVerification.Recommended -- verified just below.
		$join     = isset( $_GET[ self::ACTION_JOIN ] ) ? absint( $_GET[ self::ACTION_JOIN ] ) : 0;
		$separate = ! empty( $_GET[ self::ACTION_SEPARATE ] );
		$nonce    = isset( $_GET[ self::NONCE_FIELD ] ) ? sanitize_text_field( wp_unslash( $_GET[ self::NONCE_FIELD ] ) ) : '';
		// phpcs:enable

		if ( ! $join && ! $separate ) {
			return;
		}

		$back = remove_query_arg( [ self::ACTION_JOIN, self::ACTION_SEPARATE, self::NONCE_FIELD ] );

		if ( ! wp_verify_nonce( $nonce, self::ACTION_JOIN ) ) {
			wp_safe_redirect( $back );
			exit;
		}

		if ( $separate ) {
			YeffoPrint_Order_Addon::clear_session();
			// Don't offer it again right away on the next page load.
			if ( function_exists( 'WC' ) && WC()->session ) {
				WC()->session->set( 'yp_addon_nudge_dismissed', 1 );
			}
		} else {
			$order = wc_get_order( $join );
			if ( $order instanceof \WC_Order && self::may_use( $order ) ) {
				$eligibility = YeffoPrint_Order_Addon::eligibility( $order );
				if ( $eligibility['eligible'] ) {
					YeffoPrint_Order_Addon::start_session( $eligibility['root']->get_id() );
					if ( function_exists( 'WC' ) && WC()->session ) {
						WC()->session->set( 'yp_addon_nudge_dismissed', null );
					}
				}
			}
		}

		wp_safe_redirect( $back );
		exit;
	}

	private static function action_url( array $args ): string {
		$args[ self::NONCE_FIELD ] = wp_create_nonce( self::ACTION_JOIN );
		return add_query_arg( $args );
	}

	public function prepend_notice( $content ) {
		if ( ! function_exists( 'WC' ) || ! WC()->cart || WC()->cart->is_empty() || ! WC()->cart->needs_shipping() ) {
			return $content;
		}

		$active_root_id = YeffoPrint_Order_Addon::pending_root_id();
		$active_root    = $active_root_id ? wc_get_order( $active_root_id ) : false;

		if ( $active_root instanceof \WC_Order && YeffoPrint_Order_Addon::eligibility( $active_root )['eligible'] ) {
			return self::notice_html(
				'on',
				sprintf(
					/* translators: %s: order number */
					__( 'Shipping with your Order %s', 'yeffoprint-core' ),
					$active_root->get_order_number()
				),
				__( "These items go in the same box as your order that hasn't shipped yet, so there's no extra shipping charge. 3D prints that cost more to ship just pay the difference.", 'yeffoprint-core' ),
				self::action_url( [ self::ACTION_SEPARATE => 1 ] ),
				__( 'Ship separately instead', 'yeffoprint-core' )
			) . $content;
		}

		if ( WC()->session && WC()->session->get( 'yp_addon_nudge_dismissed' ) ) {
			return $content;
		}

		$root = self::candidate();
		if ( ! $root ) {
			return $content;
		}

		return self::notice_html(
			'offer',
			sprintf(
				/* translators: %s: order number */
				__( "Your Order %s hasn't shipped yet", 'yeffoprint-core' ),
				$root->get_order_number()
			),
			__( "Add these items to it and we'll ship everything in one box, with no extra shipping charge. 3D prints that cost more to ship just pay the difference.", 'yeffoprint-core' ),
			self::action_url( [ self::ACTION_JOIN => $root->get_id() ] ),
			sprintf(
				/* translators: %s: order number */
				__( 'Ship with Order %s', 'yeffoprint-core' ),
				$root->get_order_number()
			)
		) . $content;
	}

	private static function notice_html( string $state, string $title, string $body, string $url, string $button ): string {
		static $styled = false;
		$css = '';
		if ( ! $styled ) {
			$styled = true;
			$css    = '<style>'
				. '.yp-shipwith{display:flex;align-items:center;justify-content:space-between;gap:1rem 1.5rem;flex-wrap:wrap;margin:0 0 1.5rem;padding:1.1rem 1.35rem;border-radius:var(--wp--custom--radius--card,14px);border:1.5px solid color-mix(in srgb,var(--wp--preset--color--cyan,#00aeef) 55%,transparent);background:color-mix(in srgb,var(--wp--preset--color--cyan,#00aeef) 9%,#fff)}'
				. '.yp-shipwith__text{flex:1 1 320px;min-width:0}'
				. '.yp-shipwith__title{display:block;font-weight:700;font-size:1.05rem;margin-bottom:.2rem}'
				. '.yp-shipwith__body{margin:0;font-size:.92rem;line-height:1.45;color:var(--wp--preset--color--charcoal,#333)}'
				. '.yp-shipwith__btn{display:inline-block;white-space:nowrap;text-decoration:none;font-size:.95rem;font-weight:600;padding:.7rem 1.2rem;border-radius:var(--wp--custom--radius--control,999px);background:var(--wp--preset--color--cyan,#00aeef);color:#fff}'
				. '.yp-shipwith__btn:hover{filter:brightness(.95);color:#fff}'
				. '.yp-shipwith--on .yp-shipwith__btn{background:transparent;color:inherit;border:1.5px solid currentColor;opacity:.75;font-weight:500}'
				. '@media (max-width:600px){.yp-shipwith__btn{width:100%;text-align:center}}'
				. '</style>';
		}

		return $css . sprintf(
			'<div class="yp-shipwith yp-shipwith--%1$s" role="note"><div class="yp-shipwith__text"><strong class="yp-shipwith__title">%2$s</strong><p class="yp-shipwith__body">%3$s</p></div><a class="yp-shipwith__btn" href="%4$s" rel="nofollow">%5$s</a></div>',
			esc_attr( $state ),
			esc_html( $title ),
			esc_html( $body ),
			esc_url( $url ),
			esc_html( $button )
		);
	}
}
