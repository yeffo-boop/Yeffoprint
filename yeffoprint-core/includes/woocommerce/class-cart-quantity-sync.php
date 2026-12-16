<?php
/**
 * Keeps a cart line's own count (TOTAL_QTY) and WooCommerce's line
 * quantity the same.
 *
 * Every label, sticker, decal and skin line is priced per unit and
 * charged unit price x WooCommerce's line quantity, but production,
 * the saved order ("Sheets: 1 (70 stickers)", _yp_sheet_count,
 * _yp_batch_quantity) and the pricing tiers all read TOTAL_QTY. The
 * Cart block's +/- stepper only changes WooCommerce's quantity, so a
 * customer who bumped a sticker sheet from 1 to 2 paid for 2 and the
 * order said 1 (YP-950, 2026-12-04).
 *
 * The stepper also let a customer drop a 10-label batch to 2 and pay
 * for 2 while production printed 10 (YP-1054, 2026-12-09), below the
 * minimum. So, before every price calculation (and so before checkout
 * saves the order):
 * - Sticker sheets, which have no minimum (Jeff, 2026-11-30), take the
 *   stepper's quantity as their new sheet count.
 * - Every other line goes back to its own count, and the Cart block
 *   shows no stepper for it. Customers change those with Edit
 *   customization, which checks minimums and splits batches properly.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class YeffoPrint_Cart_Quantity_Sync {

	public function __construct() {
		// Before YeffoPrint_Cart_Pricing::apply_price() (priority 20).
		add_action( 'woocommerce_before_calculate_totals', [ __CLASS__, 'sync_cart' ], 5, 1 );
		add_filter( 'woocommerce_store_api_product_quantity_editable', [ __CLASS__, 'quantity_editable' ], 10, 3 );
	}

	/** Cart block: no stepper on lines whose count can't follow it. */
	public static function quantity_editable( $editable, $product = null, $cart_item = null ) {
		if ( is_array( $cart_item ) && self::is_batch_line( $cart_item ) && self::is_locked( $cart_item ) ) {
			return false;
		}
		return $editable;
	}

	/** @param \WC_Cart $cart */
	public static function sync_cart( $cart ): void {
		if ( ! is_object( $cart ) || ! isset( $cart->cart_contents ) || ! is_array( $cart->cart_contents ) ) {
			return;
		}
		foreach ( $cart->cart_contents as $key => $item ) {
			$synced = self::sync_item( $item );
			if ( $synced !== $item ) {
				$cart->cart_contents[ $key ] = $synced;
			}
		}
	}

	/** One line with its count and WooCommerce quantity made the same. */
	public static function sync_item( array $item ): array {
		if ( ! self::is_batch_line( $item ) ) {
			return $item;
		}
		$count    = (int) $item[ YeffoPrint_Cart_Item_Keys::TOTAL_QTY ];
		$quantity = (int) ( $item['quantity'] ?? 0 );
		if ( $quantity < 1 || $quantity === $count ) {
			return $item;
		}

		if ( self::is_locked( $item ) ) {
			$item['quantity'] = $count;
			return $item;
		}

		$item[ YeffoPrint_Cart_Item_Keys::TOTAL_QTY ] = $quantity;
		return $item;
	}

	/** A line whose count lives in TOTAL_QTY (not a 3D print or the design fee). */
	private static function is_batch_line( array $item ): bool {
		return ! empty( $item[ YeffoPrint_Cart_Item_Keys::TOTAL_QTY ] )
			&& empty( $item[ YeffoPrint_Cart_Item_Keys::PRINT_ID ] );
	}

	/** Every line but a sticker sheet keeps its own count. */
	private static function is_locked( array $item ): bool {
		return ! self::is_sticker_sheet( $item );
	}

	/** Priced per sheet, no minimum (YeffoPrint_Cart_Pricing::calculate_sticker_for_cart_item()). */
	private static function is_sticker_sheet( array $item ): bool {
		$design = (array) ( $item[ YeffoPrint_Cart_Item_Keys::STICKER_DESIGN ] ?? [] );
		return 'sheet' === ( $item[ YeffoPrint_Cart_Item_Keys::STICKER_TYPE ] ?? '' )
			&& ! empty( $design['sheet']['key'] )
			&& empty( $item[ YeffoPrint_Cart_Item_Keys::STICKER_PACK ] );
	}
}
