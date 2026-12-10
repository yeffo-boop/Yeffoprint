<?php
/**
 * "Add 150 more labels and every label drops to $0.20."
 *
 * Direct request (2026-12-09, from a look at a competitor): "I like the
 * nudge of adding more labels to reach the next discount." Bulk tiers
 * already pool every label in the cart (YeffoPrint_Cart_Pricing::
 * combined_label_quantity()), but nothing told a shopper how close the
 * next tier was. This works out that next tier and what it would do to
 * the labels they already have, for three places:
 *
 * - the template configurator, via /pricing/calculate's `next_tier`
 *   (class-pricing-controller.php),
 * - the Custom Labels form, via /custom-orders/pricing-preview's
 *   `next_tier` (class-custom-order-controller.php),
 * - the cart drawer, via render_drawer_offer() (class-cart-controller.php).
 *
 * It only reads the same YeffoPrint_Pricing_Rule::calculate() the real
 * charge uses, so the promised price is the price they'll pay. No nudge
 * when there's no higher tier. On the order pages the customer is
 * picking a quantity, so the next tier always shows; the cart drawer
 * only shows it while the next tier is at most DRAWER_MAX_JUMP times
 * what's in the cart (a 50-label cart isn't told to buy 1,000).
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Tier_Nudge {

	/** The drawer shows the next tier only while it's at most this many times the cart's count. */
	private const DRAWER_MAX_JUMP = 3.0;

	/** The first tier above `$tier_quantity`, or null when they're already on the top one. */
	public static function next_tier( int $tier_quantity ): ?array {
		foreach ( YeffoPrint_Pricing_Rule::get_tiers() as $tier ) {
			if ( (int) $tier['threshold'] > $tier_quantity ) {
				return $tier;
			}
		}
		return null;
	}

	/**
	 * The offer for a set of label rows that all share one pooled tier.
	 *
	 * `$max_jump`: skip the offer when the next tier is more than this
	 * many times `$tier_quantity`; null always shows it.
	 *
	 * @param array<int, array{material_adjustment:float, size_adjustment:float, quantity:int, base_price_override?:?float}> $rows
	 * @return array{threshold:int, labels_needed:int, unit_price:?float, current_unit_price:?float, drop_per_label:float, savings:float}|null
	 */
	public static function offer( array $rows, int $tier_quantity, ?float $max_jump = null ): ?array {
		if ( ! $rows || $tier_quantity < 1 ) {
			return null;
		}

		$tier = self::next_tier( $tier_quantity );
		if ( ! $tier ) {
			return null;
		}

		$threshold = (int) $tier['threshold'];
		if ( null !== $max_jump && $threshold > $tier_quantity * $max_jump ) {
			return null;
		}

		$now_prices  = [];
		$next_prices = [];
		$drops       = [];
		$savings     = 0.0;

		foreach ( $rows as $row ) {
			$quantity = max( 1, (int) $row['quantity'] );
			$override = $row['base_price_override'] ?? null;
			$now      = YeffoPrint_Pricing_Rule::calculate( (float) $row['material_adjustment'], (float) $row['size_adjustment'], $quantity, $tier_quantity, $override );
			$next     = YeffoPrint_Pricing_Rule::calculate( (float) $row['material_adjustment'], (float) $row['size_adjustment'], $quantity, $threshold, $override );

			$now_prices[]  = round( (float) $now['unit_price_after_discount'], 2 );
			$next_prices[] = round( (float) $next['unit_price_after_discount'], 2 );
			$drops[]       = (float) $now['unit_price_after_discount'] - (float) $next['unit_price_after_discount'];
			$savings      += ( (float) $now['unit_price_after_discount'] - (float) $next['unit_price_after_discount'] ) * $quantity;
		}

		$drop = min( $drops );
		if ( $drop <= 0.0001 ) {
			return null; // The next tier wouldn't change anything they have.
		}

		$uniform = 1 === count( array_unique( $next_prices ) ) && 1 === count( array_unique( $now_prices ) );

		return [
			'threshold'          => $threshold,
			'labels_needed'      => $threshold - $tier_quantity,
			'unit_price'         => $uniform ? $next_prices[0] : null,
			'current_unit_price' => $uniform ? $now_prices[0] : null,
			'drop_per_label'     => round( $drop, 4 ),
			'savings'            => round( $savings, 2 ),
		];
	}

	/** The offer for what's in the cart now (label lines only; stickers keep their own tiers). */
	public static function cart_offer(): ?array {
		if ( ! function_exists( 'WC' ) || ! WC()->cart ) {
			return null;
		}

		$tier_quantity = YeffoPrint_Cart_Pricing::combined_label_quantity();
		$rows          = [];

		foreach ( WC()->cart->get_cart() as $cart_item ) {
			if ( empty( $cart_item[ YeffoPrint_Cart_Item_Keys::TOTAL_QTY ] )
				|| ! empty( $cart_item[ YeffoPrint_Cart_Item_Keys::STICKER_TYPE ] )
				|| ! empty( $cart_item[ YeffoPrint_Cart_Item_Keys::STICKER_PACK ] )
				|| ! empty( $cart_item[ YeffoPrint_Cart_Item_Keys::PRINT_ID ] )
				|| ( class_exists( 'YeffoPrint_Pen_Wraps' ) && YeffoPrint_Pen_Wraps::is_wrap_item( $cart_item ) ) ) {
				continue;
			}

			$now  = YeffoPrint_Cart_Pricing::calculate_for_cart_item( $cart_item, $tier_quantity );
			if ( null === $now ) {
				continue;
			}
			$rows[] = [
				'material_adjustment' => (float) $now['material_adjustment'],
				'size_adjustment'     => (float) $now['size_adjustment'],
				'quantity'            => (int) $cart_item[ YeffoPrint_Cart_Item_Keys::TOTAL_QTY ],
				'base_price_override' => (float) $now['base_unit_price'],
			];
		}

		return self::offer( $rows, $tier_quantity, self::DRAWER_MAX_JUMP );
	}

	/** One line of copy for an offer, shared by the drawer (the two JS pages build the same sentence). */
	public static function sentence( array $offer ): string {
		$needed = (int) $offer['labels_needed'];
		/* translators: %s: number of labels */
		$add = sprintf( _n( 'Add %s more label', 'Add %s more labels', $needed, 'yeffoprint-core' ), number_format_i18n( $needed ) );

		if ( null !== $offer['unit_price'] ) {
			/* translators: 1: "Add 150 more labels", 2: new price per label */
			return sprintf( __( '%1$s and every label drops to %2$s.', 'yeffoprint-core' ), $add, wp_strip_all_tags( wc_price( (float) $offer['unit_price'] ) ) );
		}

		/* translators: 1: "Add 150 more labels", 2: amount saved per label */
		return sprintf( __( '%1$s and every label drops another %2$s.', 'yeffoprint-core' ), $add, wp_strip_all_tags( wc_price( (float) $offer['drop_per_label'] ) ) );
	}

	/** The cart drawer's nudge, or nothing. */
	public static function render_drawer_offer(): void {
		$offer = self::cart_offer();
		if ( ! $offer ) {
			return;
		}
		?>
		<div class="yp-tier-nudge" role="note">
			<span class="yp-tier-nudge__eyebrow"><?php esc_html_e( 'Bulk discount', 'yeffoprint-core' ); ?></span>
			<strong><?php echo esc_html( self::sentence( $offer ) ); ?></strong>
			<span>
				<?php
				printf(
					/* translators: %s: amount saved */
					esc_html__( 'That takes %s off the labels already in your cart. Any design or size counts.', 'yeffoprint-core' ),
					wp_kses_post( wc_price( (float) $offer['savings'] ) )
				);
				?>
			</span>
		</div>
		<?php
	}
}
