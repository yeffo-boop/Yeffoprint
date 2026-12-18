<?php
/**
 * "You're $45.00 away from free shipping" progress bar.
 *
 * Direct request (2026-12-09, after a look at a competitor): "Over $200
 * is free shipping. So build that progress bar." Free shipping itself
 * already exists: the US zone's WooCommerce Free shipping method, set to
 * a minimum order amount. This only shows how close the cart is, so the
 * amount always comes from that method's own setting (change the
 * minimum in WooCommerce and the bar follows) and is measured the same
 * way WC_Shipping_Free_Shipping measures it.
 *
 * Where: the cart drawer (class-cart-controller.php), and the top of the
 * cart and checkout blocks. On those two pages assets/frontend/free-
 * shipping-bar.js keeps it in step as the cart or address changes.
 *
 * Not shown when the cart is empty or needs no shipping, when the
 * shipping country is known and isn't one the free method covers, while
 * the cart is shipping with an open order (no shipping charge anyway),
 * or when live rates are set to drop free shipping.
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Free_Shipping_Bar {

	/** @var array|null|false Cached rule for this request; false = not looked up yet. */
	private static $rule = false;

	public function __construct() {
		add_filter( 'render_block_woocommerce/cart', [ $this, 'prepend_bar' ], 5 );
		add_filter( 'render_block_woocommerce/checkout', [ $this, 'prepend_bar' ], 5 );
		add_action( 'wp_enqueue_scripts', [ $this, 'enqueue' ] );
	}

	/**
	 * The free shipping method's minimum and where it applies, or null
	 * when no zone offers free shipping over an amount.
	 *
	 * @return array{min:float, countries:string[], ignore_discounts:bool}|null
	 */
	public static function rule(): ?array {
		if ( false !== self::$rule ) {
			return self::$rule;
		}
		self::$rule = null;

		if ( ! class_exists( 'WC_Shipping_Zones' ) ) {
			return null;
		}

		if ( class_exists( 'YeffoPrint_Live_Shipping_Rates' ) && YeffoPrint_Live_Shipping_Rates::is_enabled() && ! YeffoPrint_Live_Shipping_Rates::keep_free_shipping() ) {
			return null;
		}

		foreach ( \WC_Shipping_Zones::get_zones() as $zone_data ) {
			$zone = \WC_Shipping_Zones::get_zone( (int) $zone_data['id'] );
			if ( ! $zone ) {
				continue;
			}
			foreach ( $zone->get_shipping_methods( true ) as $method ) {
				if ( 'free_shipping' !== $method->id ) {
					continue;
				}
				$requires = (string) $method->get_option( 'requires' );
				$min      = (float) $method->get_option( 'min_amount' );
				if ( ! in_array( $requires, [ 'min_amount', 'either' ], true ) || $min <= 0 ) {
					continue;
				}

				$countries = [];
				foreach ( $zone->get_zone_locations() as $location ) {
					if ( 'country' === $location->type ) {
						$countries[] = strtoupper( (string) $location->code );
					} elseif ( 'state' === $location->type ) {
						$countries[] = strtoupper( strtok( (string) $location->code, ':' ) );
					}
				}

				self::$rule = [
					'min'              => $min,
					'countries'        => array_values( array_unique( $countries ) ),
					'ignore_discounts' => 'yes' === $method->get_option( 'ignore_discounts' ),
				];
				return self::$rule;
			}
		}

		return null;
	}

	/**
	 * Free shipping as a manual order shipping option ({label, amount,
	 * region}), for pay links and Create Order: shown when the order's
	 * items reach the free shipping minimum. Null when there's no rule or
	 * it doesn't cover the home country.
	 */
	public static function manual_option(): ?array {
		$rule = self::rule();
		$home = class_exists( 'YeffoPrint_Shippo_Settings' ) ? YeffoPrint_Shippo_Settings::domestic_country() : 'US';
		if ( ! $rule || ! in_array( $home, $rule['countries'], true ) ) {
			return null;
		}
		return [
			'label'  => sprintf( 'Free shipping (orders over %s)', html_entity_decode( wp_strip_all_tags( wc_price( $rule['min'], [ 'decimals' => 0 ] ) ) ) ),
			'amount' => 0.0,
			'region' => 'domestic',
		];
	}

	/** Whether an order's items reach the free shipping minimum, measured like the cart (items after coupons, unless the method ignores them). */
	public static function order_qualifies( \WC_Order $order ): bool {
		$rule = self::rule();
		if ( ! $rule ) {
			return false;
		}
		$amount = (float) $order->get_subtotal();
		if ( ! $rule['ignore_discounts'] ) {
			$amount -= (float) $order->get_discount_total();
		}
		return $amount >= $rule['min'];
	}

	/** The cart amount measured the way WC_Shipping_Free_Shipping::is_available() measures it. */
	public static function cart_amount( \WC_Cart $cart, bool $ignore_discounts ): float {
		$total = (float) $cart->get_displayed_subtotal();
		if ( $cart->display_prices_including_tax() ) {
			$total -= (float) $cart->get_discount_tax();
		}
		if ( ! $ignore_discounts ) {
			$total -= (float) $cart->get_discount_total();
		}
		return round( max( 0.0, $total ), wc_get_price_decimals() );
	}

	/**
	 * Bar state for the current cart, or null when it shouldn't show.
	 *
	 * @return array{min:float, amount:float, remaining:float, qualified:bool, percent:int}|null
	 */
	public static function status(): ?array {
		if ( ! function_exists( 'WC' ) || ! WC()->cart || WC()->cart->is_empty() || ! WC()->cart->needs_shipping() ) {
			return null;
		}

		$rule = self::rule();
		if ( ! $rule ) {
			return null;
		}

		// Shipping with an open order: no shipping charge to save.
		if ( class_exists( 'YeffoPrint_Order_Addon' ) && YeffoPrint_Order_Addon::pending_root_id() ) {
			return null;
		}

		$country = WC()->customer ? strtoupper( (string) WC()->customer->get_shipping_country() ) : '';
		if ( '' !== $country && $rule['countries'] && ! in_array( $country, $rule['countries'], true ) ) {
			return null;
		}

		$amount    = self::cart_amount( WC()->cart, $rule['ignore_discounts'] );
		$remaining = max( 0.0, round( $rule['min'] - $amount, 2 ) );

		return [
			'min'       => (float) $rule['min'],
			'amount'    => $amount,
			'remaining' => $remaining,
			'qualified' => $remaining <= 0,
			'percent'   => (int) min( 100, floor( $amount / $rule['min'] * 100 ) ),
		];
	}

	/** The bar's HTML for the current cart, or '' when it shouldn't show. */
	public static function html(): string {
		$status = self::status();
		if ( ! $status ) {
			return '';
		}

		$rule = (array) self::rule();

		ob_start();
		?>
		<div class="yp-ship-bar<?php echo $status['qualified'] ? ' is-qualified' : ''; ?>" role="status" aria-live="polite"
			data-yp-ship-bar
			data-min="<?php echo esc_attr( (string) $status['min'] ); ?>"
			data-countries="<?php echo esc_attr( implode( ',', (array) $rule['countries'] ) ); ?>"
			data-ignore-discounts="<?php echo ! empty( $rule['ignore_discounts'] ) ? '1' : '0'; ?>">
			<p class="yp-ship-bar__text" data-yp-ship-bar-text><?php echo wp_kses_post( self::message( $status ) ); ?></p>
			<div class="yp-ship-bar__track" aria-hidden="true">
				<span class="yp-ship-bar__fill" data-yp-ship-bar-fill style="width: <?php echo esc_attr( (string) $status['percent'] ); ?>%"></span>
			</div>
		</div>
		<?php
		return (string) ob_get_clean();
	}

	/** "You're <b>$45.00</b> away from free shipping" / "You've got free shipping". */
	public static function message( array $status ): string {
		if ( $status['qualified'] ) {
			return '<strong>' . esc_html__( "You've got free shipping!", 'yeffoprint-core' ) . '</strong>';
		}

		return sprintf(
			/* translators: 1: amount still to add, 2: free shipping minimum */
			esc_html__( "You're %1\$s away from free shipping (orders over %2\$s).", 'yeffoprint-core' ),
			'<strong>' . wp_strip_all_tags( wc_price( $status['remaining'] ) ) . '</strong>',
			wp_strip_all_tags( wc_price( $status['min'], [ 'decimals' => floor( $status['min'] ) == $status['min'] ? 0 : 2 ] ) ) // phpcs:ignore Universal.Operators.StrictComparisons.LooseEqual
		);
	}

	/** Cart and checkout blocks: the bar above them. */
	public function prepend_bar( $content ) {
		return self::html() . $content;
	}

	public function enqueue(): void {
		if ( ! function_exists( 'is_cart' ) || ! ( is_cart() || is_checkout() ) || is_wc_endpoint_url( 'order-received' ) ) {
			return;
		}

		wp_enqueue_script(
			'yeffoprint-free-shipping-bar',
			YEFFOPRINT_CORE_URL . 'assets/frontend/free-shipping-bar.js',
			array_values( array_filter( [ 'wp-data', 'wc-blocks-data-store' ], static fn( string $handle ): bool => wp_script_is( $handle, 'registered' ) ) ),
			(string) filemtime( YEFFOPRINT_CORE_PATH . 'assets/frontend/free-shipping-bar.js' ),
			true
		);
	}
}
