<?php
/**
 * Order minimum: direct request (2026-12-16) "What kind of item minimum
 * do I need to set to remain profitable always". Jeff picked a $10
 * minimum on items.
 *
 * Why $10: every order carries about $3.65 of fixed cost (labor estimate,
 * box, the card fee's 30 cents, less the $1 shipping markup) and each
 * label earns about 30 cents after vinyl, ink and fees, so an order turns
 * profitable at about 13 labels. $10 of items leaves room for a 10% coupon.
 *
 * The check uses the cart's item subtotal before coupons and shipping,
 * so the shopper sees the same number the cart shows next to "Subtotal".
 * Checkout (block and classic) refuses to place a smaller order and the
 * cart says how much more to add. Add to Order carts are exempt: they ride
 * in an order that already paid for its box and shipping. Orders made in
 * the dashboard (Create Order, Telegram, email orders) and pay links never
 * pass through the cart, so they're unaffected.
 *
 * Settings › Storefront › Order minimum (on by default, $10).
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Order_Minimum {

	const ENABLED_OPTION = 'yeffoprint_order_minimum_enabled';
	const AMOUNT_OPTION  = 'yeffoprint_order_minimum_amount';
	const DEFAULT_AMOUNT = 10.0;

	public function __construct() {
		add_action( 'woocommerce_store_api_checkout_update_order_from_request', [ $this, 'block_store_api_checkout' ], 2 );
		add_action( 'woocommerce_store_api_cart_errors', [ $this, 'cart_errors' ], 2 );
		add_action( 'woocommerce_checkout_process', [ $this, 'block_classic_checkout' ], 2 );
		add_action( 'woocommerce_before_cart', [ $this, 'classic_cart_notice' ] );
	}

	public static function is_enabled(): bool {
		// Int option so a missing row (fresh install) still reads as on.
		return (bool) get_option( self::ENABLED_OPTION, 1 );
	}

	public static function amount(): float {
		return max( 0.0, round( (float) get_option( self::AMOUNT_OPTION, self::DEFAULT_AMOUNT ), 2 ) );
	}

	public static function save( bool $enabled, $amount ): void {
		update_option( self::ENABLED_OPTION, $enabled ? 1 : 0 );
		if ( is_numeric( $amount ) ) {
			update_option( self::AMOUNT_OPTION, min( 1000.0, max( 0.0, round( (float) $amount, 2 ) ) ) );
		}
	}

	/** Add to Order carts ship inside an existing paid order, so they're exempt. */
	private static function is_addon_cart(): bool {
		if ( ! class_exists( 'YeffoPrint_Order_Addon' ) || ! function_exists( 'wc_get_order' ) ) {
			return false;
		}
		$root_id = YeffoPrint_Order_Addon::pending_root_id();
		if ( ! $root_id ) {
			return false;
		}
		$root = wc_get_order( $root_id );
		return $root instanceof \WC_Order && ! empty( YeffoPrint_Order_Addon::eligibility( $root )['eligible'] );
	}

	/** How much more the cart needs, or 0 when it's fine (or the rule is off). */
	public static function shortfall(): float {
		if ( ! self::is_enabled() || ! function_exists( 'WC' ) || ! WC()->cart || WC()->cart->is_empty() ) {
			return 0.0;
		}
		$minimum = self::amount();
		if ( $minimum <= 0 ) {
			return 0.0;
		}
		$subtotal = (float) WC()->cart->get_subtotal();
		if ( $subtotal + 0.001 >= $minimum || self::is_addon_cart() ) {
			return 0.0;
		}
		return round( $minimum - $subtotal, 2 );
	}

	private static function message( float $short ): string {
		$plain = static fn( float $n ): string => html_entity_decode( wp_strip_all_tags( wc_price( $n ) ) );
		/* translators: 1: minimum order amount, 2: amount still needed */
		return sprintf( __( 'Orders start at %1$s in items (before shipping). Add %2$s more to check out.', 'yeffoprint-core' ), $plain( self::amount() ), $plain( $short ) );
	}

	public function block_store_api_checkout(): void {
		$short = self::shortfall();
		if ( $short > 0 && class_exists( '\Automattic\WooCommerce\StoreApi\Exceptions\RouteException' ) ) {
			throw new \Automattic\WooCommerce\StoreApi\Exceptions\RouteException( 'yeffoprint_order_minimum', self::message( $short ), 400 );
		}
	}

	public function cart_errors( $errors ): void {
		if ( ! $errors instanceof \WP_Error ) {
			return;
		}
		$short = self::shortfall();
		if ( $short > 0 ) {
			$errors->add( 'yeffoprint_order_minimum', self::message( $short ) );
		}
	}

	public function block_classic_checkout(): void {
		$short = self::shortfall();
		if ( $short > 0 ) {
			wc_add_notice( self::message( $short ), 'error' );
		}
	}

	public function classic_cart_notice(): void {
		$short = self::shortfall();
		if ( $short > 0 ) {
			wc_print_notice( self::message( $short ), 'notice' );
		}
	}
}
