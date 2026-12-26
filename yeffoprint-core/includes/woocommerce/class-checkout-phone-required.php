<?php
/**
 * Customers must give a phone number when they order.
 *
 * Direct request: "How do we require phone numbers from customers when
 * ordering? Some shipping methods require it". WooCommerce 11's block
 * checkout, its address field definitions (WC_Countries) and the
 * checkout block editor's own Phone toggle all read one option,
 * `woocommerce_checkout_phone_field` (hidden / optional / required).
 * Pinning it to "required" here keeps phone required even if that
 * editor toggle is later switched back. The payment link page for
 * admin-created orders has its own phone rule in
 * class-order-pay-address.php.
 *
 * The number must also be a real one for its address's country, and is
 * saved the way carriers read it (class-phone-number.php). Direct request
 * after an international label was refused over the phone number.
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Checkout_Phone_Required {

	public function __construct() {
		add_filter( 'pre_option_woocommerce_checkout_phone_field', [ $this, 'required' ] );

		// Block checkout.
		add_action( 'woocommerce_store_api_checkout_update_customer_from_request', [ $this, 'tidy_customer' ] );
		add_action( 'woocommerce_checkout_validate_order_before_payment', [ $this, 'check_order' ], 10, 2 );
		add_action( 'wp_enqueue_scripts', [ $this, 'enqueue_script' ] );
		add_action( 'rest_api_init', [ $this, 'register_route' ] );

		// Classic checkout and My Account addresses.
		add_filter( 'woocommerce_validate_phone', [ $this, 'validate' ], 10, 3 );
		add_filter( 'woocommerce_checkout_posted_data', [ $this, 'tidy_posted' ] );
		foreach ( [ 'billing', 'shipping' ] as $type ) {
			add_filter( "woocommerce_process_myaccount_field_{$type}_phone", static function ( $value ) use ( $type ) {
				$country = isset( $_POST[ $type . '_country' ] ) ? wc_clean( wp_unslash( $_POST[ $type . '_country' ] ) ) : ''; // phpcs:ignore WordPress.Security.NonceVerification.Missing -- WC_Form_Handler::save_address() already checked its nonce.
				return YeffoPrint_Phone_Number::for_label( (string) $value, (string) $country );
			} );
		}
	}

	public function required(): string {
		return 'required';
	}

	/** Leaves an unreadable number as typed: check_order() refuses it with a message. */
	public function tidy_customer( \WC_Customer $customer ): void {
		$customer->set_billing_phone( YeffoPrint_Phone_Number::for_label( (string) $customer->get_billing_phone( 'edit' ), (string) $customer->get_billing_country( 'edit' ) ) );
		$customer->set_shipping_phone( YeffoPrint_Phone_Number::for_label( (string) $customer->get_shipping_phone( 'edit' ), (string) $customer->get_shipping_country( 'edit' ) ) );
	}

	/** Runs before any payment is taken. WooCommerce has already refused a blank phone. */
	public function check_order( \WC_Order $order, \WP_Error $errors ): void {
		$shipping = trim( (string) $order->get_shipping_phone() );
		$billing  = trim( (string) $order->get_billing_phone() );

		if ( '' !== $shipping && null === YeffoPrint_Phone_Number::format( $shipping, (string) $order->get_shipping_country() ) ) {
			$errors->add( 'yeffoprint_phone', YeffoPrint_Phone_Number::error_message( (string) $order->get_shipping_country(), 'shipping' ) );
			// Same number, same address: one message is enough.
			if ( $billing === $shipping ) {
				return;
			}
		}
		if ( '' !== $billing && null === YeffoPrint_Phone_Number::format( $billing, (string) $order->get_billing_country() ) ) {
			$errors->add( 'yeffoprint_phone', YeffoPrint_Phone_Number::error_message( (string) $order->get_billing_country(), 'billing' ) );
		}
	}

	/**
	 * Not for block cart/checkout requests: those send the whole address on
	 * every change, so an old saved phone would stop shipping prices from
	 * loading. check_order() covers them when the order is placed.
	 */
	public function validate( $valid, $phone, $country ): bool {
		if ( ! $valid || '' === trim( (string) $phone ) || ! $country || ( function_exists( 'WC' ) && WC()->is_store_api_request() ) ) {
			return (bool) $valid;
		}
		return null !== YeffoPrint_Phone_Number::format( (string) $phone, (string) $country );
	}

	public function tidy_posted( array $data ): array {
		foreach ( [ 'billing', 'shipping' ] as $type ) {
			if ( ! empty( $data[ $type . '_phone' ] ) ) {
				$country                   = (string) ( $data[ $type . '_country' ] ?? '' );
				$data[ $type . '_phone' ] = YeffoPrint_Phone_Number::for_label( (string) $data[ $type . '_phone' ], $country ?: (string) ( $data['billing_country'] ?? '' ) );
			}
		}
		return $data;
	}

	public function enqueue_script(): void {
		if ( ! function_exists( 'is_checkout' ) || ! is_checkout() || is_order_received_page() || is_checkout_pay_page() ) {
			return;
		}
		$path = 'assets/frontend/checkout-phone.js';
		wp_enqueue_script( 'yeffoprint-checkout-phone', YEFFOPRINT_CORE_URL . $path, [ 'wp-data' ], yeffoprint_core_asset_version( $path ), true );
		wp_localize_script( 'yeffoprint-checkout-phone', 'yeffoprintCheckoutPhone', [ 'url' => rest_url( 'yeffoprint-core/v1/phone-check' ) ] );
	}

	/** Lets the checkout page say so while the customer is still at the phone box. POST keeps the number out of server logs. */
	public function register_route(): void {
		register_rest_route( 'yeffoprint-core/v1', '/phone-check', [
			'methods'             => 'POST',
			'permission_callback' => '__return_true', // Only tests the number that was sent; nothing is stored or looked up.
			'args'                => [
				'phone'   => [ 'type' => 'string', 'required' => true, 'maxLength' => 60 ],
				'country' => [ 'type' => 'string', 'required' => true, 'maxLength' => 2 ],
			],
			'callback'            => static function ( \WP_REST_Request $request ): \WP_REST_Response {
				$phone = YeffoPrint_Phone_Number::format( (string) $request['phone'], (string) $request['country'] );
				return new \WP_REST_Response( [
					'phone'   => $phone,
					'message' => null === $phone ? YeffoPrint_Phone_Number::error_message( (string) $request['country'] ) : '',
				] );
			},
		] );
	}
}
