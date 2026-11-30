<?php
/**
 * Links a CustomOrder to its WooCommerce order once the $25 design
 * fee is actually paid, and starts the production-status workflow.
 *
 * "WooCommerce order status drives payment/fulfillment; CustomOrder.
 * status drives the production workflow" (Architecture §6) — this is
 * the seam between the two: once payment is confirmed, the CustomOrder
 * goes from draft (submitted, unpaid) to published and enters "Design
 * in progress", the first of PROJECT_SPEC §13's six states. Customer
 * name/email are picked up from the order's billing details here too —
 * see class-custom-order-controller.php for why they're not collected
 * on the form itself.
 *
 * Hooked to three separate events, not just `woocommerce_payment_complete`
 * — a real bug found via a live test order stuck on "Processing" but
 * never linked: `payment_complete()` is a method gateways are expected
 * to call themselves after actually processing a charge, but some
 * built-in ones don't. WC_Gateway_COD::process_payment(), for one,
 * moves the order straight to "processing"/"on-hold" via update_status()
 * and never calls payment_complete() at all, so a Cash on Delivery test
 * order — the easiest way to test checkout without a real card — would
 * never have fired this class's logic under the single-hook version.
 * `woocommerce_order_status_processing`/`_completed` fire on that exact
 * transition regardless of which gateway (or a manual admin status
 * change) got the order there, closing the gap. All three call the same
 * idempotent handler, so a real payment-gateway order that fires
 * `payment_complete` *and* transitions to "processing" only gets
 * processed once — the `'draft' !== $custom_order->post_status` check
 * already guards every entry point here, not just repeat fires of one.
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Custom_Order_Payment {

	public function __construct() {
		add_action( 'woocommerce_payment_complete', [ $this, 'link_paid_custom_orders' ] );
		add_action( 'woocommerce_order_status_processing', [ $this, 'link_paid_custom_orders' ] );
		add_action( 'woocommerce_order_status_completed', [ $this, 'link_paid_custom_orders' ] );

		// Direct request: unpaid orders and their proofs were "stuck on
		// awaiting payment" with no way to get rid of them. Cancelling or
		// deleting the order now takes its still-unpaid proof records
		// with it (trashed, so they can be restored from wp-admin).
		add_action( 'woocommerce_order_status_cancelled', [ $this, 'trash_unpaid_custom_orders' ] );
		add_action( 'woocommerce_trash_order', [ $this, 'trash_unpaid_custom_orders' ] );
		add_action( 'woocommerce_before_delete_order', [ $this, 'trash_unpaid_custom_orders' ] );

		add_action( 'init', [ $this, 'backfill_skipped_proofs' ], 20 );
	}

	private const SKIPPED_PROOFS_BACKFILLED_OPTION = 'yeffoprint_skipped_proofs_backfilled';

	/**
	 * One time: paid print-ready uploads and reorders that were already
	 * waiting on a proof (they all started in "Design in progress"
	 * before skips_proof() existed) move to Approved, unless a proof was
	 * already sent for them.
	 */
	public function backfill_skipped_proofs(): void {
		// Second pass (version 2): Custom Stickers stopped needing a proof
		// unless the customer asks for one, so paid sticker requests still
		// waiting on a proof that was never sent move to Approved too.
		if ( (int) get_option( self::SKIPPED_PROOFS_BACKFILLED_OPTION ) >= 2 ) {
			return;
		}
		update_option( self::SKIPPED_PROOFS_BACKFILLED_OPTION, 2 );

		$ids = get_posts( [
			'post_type'      => 'yp_custom_order',
			'post_status'    => 'publish',
			'posts_per_page' => -1,
			'fields'         => 'ids',
			'meta_query'     => [ [ 'key' => YeffoPrint_Custom_Order_Meta::STATUS, 'value' => [ 'design_in_progress', 'proof_ready' ], 'compare' => 'IN' ] ],
		] );

		foreach ( $ids as $custom_order_id ) {
			if ( self::is_staff_sticker_shell( (int) $custom_order_id ) ) {
				// Staff ticked "requires proof" in Create Order before PROOF_REQUESTED existed.
				update_post_meta( (int) $custom_order_id, YeffoPrint_Custom_Order_Meta::PROOF_REQUESTED, 1 );
				continue;
			}
			if ( YeffoPrint_Custom_Order_Meta::skips_proof( (int) $custom_order_id ) && ! YeffoPrint_Proof_Meta::get_for_custom_order( (int) $custom_order_id ) ) {
				update_post_meta( (int) $custom_order_id, YeffoPrint_Custom_Order_Meta::STATUS, 'approved' );
			}
		}
	}

	private static function is_staff_sticker_shell( int $custom_order_id ): bool {
		if ( 'sticker' !== YeffoPrint_Custom_Order_Meta::get_order_type( $custom_order_id ) ) {
			return false;
		}
		$wc_order = wc_get_order( (int) get_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::WC_ORDER_ID, true ) );
		return $wc_order && $wc_order->get_meta( '_yp_manually_created' );
	}

	/**
	 * Trashes the unpaid (still 'draft') CustomOrders this order's line
	 * items point at. Published ones are left alone: those were paid,
	 * possibly on another order, and have real design work behind them.
	 */
	public function trash_unpaid_custom_orders( $order_id ): void {
		$order = wc_get_order( (int) $order_id );
		if ( ! $order ) {
			return;
		}

		foreach ( self::linked_custom_order_ids( $order ) as $custom_order_id ) {
			$custom_order = get_post( $custom_order_id );
			if ( $custom_order && 'yp_custom_order' === $custom_order->post_type && 'draft' === $custom_order->post_status ) {
				wp_trash_post( $custom_order_id );
			}
		}
	}

	/** @return int[] Distinct CustomOrder ids referenced by $order's line items. */
	private static function linked_custom_order_ids( \WC_Order $order ): array {
		$ids = [];
		foreach ( $order->get_items() as $item ) {
			$id = (int) $item->get_meta( '_yp_custom_order_id' );
			if ( $id ) {
				$ids[ $id ] = $id;
			}
		}
		return array_values( $ids );
	}

	public function link_paid_custom_orders( int $order_id ): void {
		$order = wc_get_order( $order_id );
		if ( ! $order ) {
			return;
		}

		$linked = [];

		foreach ( $order->get_items() as $item ) {
			$custom_order_id = (int) $item->get_meta( '_yp_custom_order_id' );
			if ( ! $custom_order_id || isset( $linked[ $custom_order_id ] ) ) {
				continue;
			}

			$custom_order = get_post( $custom_order_id );
			if ( ! $custom_order || 'yp_custom_order' !== $custom_order->post_type || 'draft' !== $custom_order->post_status ) {
				continue; // Already linked (e.g. a re-fire from a second event above), or not ours.
			}

			$linked[ $custom_order_id ] = true;

			wp_update_post( [
				'ID'          => $custom_order_id,
				'post_status' => 'publish',
			] );

			update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::STATUS, YeffoPrint_Custom_Order_Meta::skips_proof( $custom_order_id ) ? 'approved' : 'design_in_progress' );
			update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::WC_ORDER_ID, $order_id );
			update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::DESIGN_FEE, $this->find_design_fee( $order, $custom_order_id ) );
			update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::CUSTOMER_EMAIL, $order->get_billing_email() );
			update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::CUSTOMER_NAME, trim( $order->get_formatted_billing_full_name() ) );
			update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::CUSTOMER_ID, $order->get_customer_id() );
		}
	}

	/**
	 * A CustomOrder can be linked from two order line items now (the
	 * flat design fee, and — as of the labels-pricing change — the
	 * customer's own print run), both carrying `_yp_custom_order_id` so
	 * either one can trigger linking. `$order->get_items()` isn't
	 * guaranteed to iterate the fee item first, so this looks it up
	 * explicitly by the one trait that tells them apart
	 * (`_yp_batch_quantity`, set only on the labels item — class-order-
	 * item-meta.php) rather than trusting "whichever item triggered
	 * this call" to be the fee.
	 *
	 * Custom Stickers and Template orders both have no equivalent flat fee
	 * item at all (Custom Stickers: direct pricing decision, docs/
	 * ARCHITECTURE.md — preset size tiers only, no separate proofing
	 * charge; Template: it's just a normal Template batch, priced exactly
	 * like the customer-facing flow, which never had a design fee to
	 * begin with — proof approval here is a staff-opt-in addition, not a
	 * paid design service), so either one's linked item *always* carries
	 * `_yp_batch_quantity` and would otherwise fall through to the label
	 * flow's own fee constant below — meaningless for either, and not
	 * even the right dollar amount. DESIGN_FEE's stored meaning here is
	 * really "what unlocked production," not literally "the flat design
	 * fee" — for these two it's just the sum of their own linked item(s).
	 */
	private function find_design_fee( \WC_Order $order, int $custom_order_id ): float {
		// A customer-provided-design or fee-free-reorder order never has a
		// fee item at all (direct request) — without this check, falling
		// through to the fallback below would wrongly record the nominal
		// $25 as "what was paid" even though nothing was charged.
		if ( YeffoPrint_Custom_Order_Meta::is_fee_skipped( $custom_order_id ) ) {
			return 0.0;
		}

		if ( 'label' !== YeffoPrint_Custom_Order_Meta::get_order_type( $custom_order_id ) ) {
			$total = 0.0;
			foreach ( $order->get_items() as $item ) {
				if ( (int) $item->get_meta( '_yp_custom_order_id' ) === $custom_order_id ) {
					$total += (float) $item->get_total();
				}
			}
			return $total;
		}

		foreach ( $order->get_items() as $item ) {
			if ( (int) $item->get_meta( '_yp_custom_order_id' ) !== $custom_order_id ) {
				continue;
			}

			if ( ! $item->get_meta( '_yp_batch_quantity' ) ) {
				return (float) $item->get_total();
			}
		}

		return YeffoPrint_Pricing_Rule::get_custom_design_fee();
	}
}
