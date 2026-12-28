<?php
/**
 * Address and shipping-method step on WooCommerce's "Pay for order"
 * page, for orders staff create in the admin app.
 *
 * First version — direct request: staff creating a manual order over
 * the phone/email don't always have the customer's address yet, and
 * want to check "customer will provide it" instead of blocking on it,
 * then have the customer fill it in themselves when they click the
 * payment link.
 *
 * This revision — direct request: "When I create an order, and the link
 * gets sent to the customer to pay, can they edit the billing/shipping
 * address that's already filled out? Can they also choose a shipping
 * option at that point so I don't need to? We also need to restrict
 * international shipping to just international customers and the other
 * 2 to domestic customers." So every admin-created order now shows its
 * shipping address (prefilled, editable) plus an optional separate
 * billing address, and an order staff left on "Customer picks" shipping
 * also shows the saved manual order shipping options (Settings →
 * Shipping) that fit the address's country, at live prices when live rates
 * are on (class-live-shipping-rates.php for_order()), with the page's totals
 * updating live as one is picked (assets/frontend/pay-order-address.js).
 *
 * WooCommerce's own checkout/form-pay.php has no address collection at
 * all (only line items, totals and payment method) — this adds one via
 * two hooks: `woocommerce_pay_order_before_payment` renders the fields
 * inside that same page's `<form id="order_review">` (so they ride along
 * with the normal payment POST, no separate step), and
 * `woocommerce_before_pay_action` — fired by WC_Form_Handler::pay_action()
 * right after it has already verified the order key/nonce, before any
 * payment gateway runs — validates and saves them, blocking payment with
 * a normal WC error notice when something is missing. Hooked at priority
 * 5 so the shipping line is already on the order when class-card-
 * surcharge.php's own before_pay_action handler (priority 10) sizes its
 * fee from the order total.
 *
 * The fields use WooCommerce's own shipping_ and billing_ field names and
 * wrappers, so the country-select script WooCommerce already loads on
 * this page turns State into a dropdown for countries that have states.
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Order_Pay_Address {

	public const NEEDS_ADDRESS_META           = '_yp_needs_customer_address';
	public const CUSTOMER_PICKS_SHIPPING_META = '_yp_customer_picks_shipping';

	/** Flags the shipping line the customer picked, so a later pick replaces it. */
	private const CHOSEN_SHIPPING_ITEM_META = '_yp_customer_chosen_shipping';

	/** On that line: which option it was, and the address and box its price was for. */
	private const CHOSEN_KEY_META = '_yp_chosen_key';
	private const CHOSEN_FOR_META = '_yp_chosen_for';

	/** Set while an invoice email's order table renders, so the totals filter leaves the pay page alone. */
	private bool $rendering_invoice_email = false;

	private const FIELDS = [ 'first_name', 'last_name', 'address_1', 'address_2', 'city', 'state', 'postcode', 'country', 'phone' ];

	public function __construct() {
		add_action( 'woocommerce_pay_order_before_payment', [ $this, 'render_form' ] );
		add_action( 'woocommerce_before_pay_action', [ $this, 'capture' ], 5 );
		add_action( 'wp_enqueue_scripts', [ $this, 'enqueue_script' ] );
		add_action( 'wp_ajax_yeffoprint_pay_order_shipping', [ $this, 'ajax_select_shipping' ] );
		add_action( 'wp_ajax_nopriv_yeffoprint_pay_order_shipping', [ $this, 'ajax_select_shipping' ] );
		add_action( 'wp_ajax_yeffoprint_pay_order_address', [ $this, 'ajax_save_address' ] );
		add_action( 'wp_ajax_nopriv_yeffoprint_pay_order_address', [ $this, 'ajax_save_address' ] );

		// Invoice email for an order still waiting on the customer's
		// shipping pick: say so, and that the total excludes it.
		add_action( 'woocommerce_email_order_details', [ $this, 'mark_invoice_email' ], 5, 4 );
		add_action( 'woocommerce_email_order_details', [ $this, 'unmark_invoice_email' ], 100 );
		add_filter( 'woocommerce_get_order_item_totals', [ $this, 'invoice_totals_rows' ], 20, 2 );
		add_action( 'woocommerce_email_before_order_table', [ $this, 'invoice_plain_text_notice' ], 10, 4 );
	}

	/**
	 * Direct request: "If I create a manual order and don't select a
	 * shipping method (because the customer will choose it) can the email
	 * with the order total and the payment link indicate that they will
	 * choose shipping when paying and that the total in the email doesn't
	 * reflect shipping charges?" True while staff left shipping on
	 * "Customer picks" and the customer hasn't picked one yet.
	 */
	public static function shipping_not_chosen_yet( \WC_Order $order ): bool {
		return self::customer_picks_shipping( $order ) && ! $order->get_items( 'shipping' ) && $order->needs_payment();
	}

	public function mark_invoice_email( \WC_Order $order, bool $sent_to_admin, bool $plain_text, \WC_Email $email ): void {
		$this->rendering_invoice_email = 'customer_invoice' === $email->id && self::shipping_not_chosen_yet( $order );
	}

	public function unmark_invoice_email(): void {
		$this->rendering_invoice_email = false;
	}

	/** Adds a "Shipping: Chosen when you pay" row and relabels the total. */
	public function invoice_totals_rows( array $rows, \WC_Order $order ): array {
		if ( ! $this->rendering_invoice_email || ! self::shipping_not_chosen_yet( $order ) ) {
			return $rows;
		}

		$out = [];
		foreach ( $rows as $key => $row ) {
			if ( 'order_total' === $key ) {
				$out['yp_shipping_pending'] = [
					'label' => __( 'Shipping:', 'yeffoprint-core' ),
					'value' => __( 'You’ll choose this when you pay', 'yeffoprint-core' ),
				];
				$row['label'] = __( 'Total before shipping:', 'yeffoprint-core' );
			}
			$out[ $key ] = $row;
		}

		return $out;
	}

	/** Plain-text copy of the note the HTML invoice template shows under "Total before shipping". */
	public function invoice_plain_text_notice( \WC_Order $order, bool $sent_to_admin, bool $plain_text, \WC_Email $email ): void {
		if ( ! $plain_text || $sent_to_admin || 'customer_invoice' !== $email->id || ! self::shipping_not_chosen_yet( $order ) ) {
			return;
		}

		echo esc_html( self::shipping_not_chosen_message() ) . "\n\n";
	}

	public static function shipping_not_chosen_message(): string {
		return __( 'You’ll choose your shipping option when you pay. Shipping isn’t included in the total below; it’s added on the payment page once you pick it.', 'yeffoprint-core' );
	}

	public static function needs_address( \WC_Order $order ): bool {
		if ( ! $order->get_meta( self::NEEDS_ADDRESS_META ) ) {
			return false;
		}

		// Also false once a real address exists on the order, regardless
		// of whether the flag was ever explicitly cleared — e.g. staff
		// added one later from the classic order screen instead of
		// waiting on the customer.
		return '' === trim( $order->get_shipping_address_1() ?: $order->get_billing_address_1() );
	}

	/** Admin-created orders only — an order the customer placed through the normal checkout already had its address and shipping chosen there. */
	public static function is_editable( \WC_Order $order ): bool {
		return $order->needs_payment()
			&& ( 'yeffoprint-admin' === $order->get_created_via() || (bool) $order->get_meta( self::NEEDS_ADDRESS_META ) );
	}

	public static function customer_picks_shipping( \WC_Order $order ): bool {
		return (bool) $order->get_meta( self::CUSTOMER_PICKS_SHIPPING_META );
	}

	private static function pay_page_order(): ?\WC_Order {
		$order_id = absint( get_query_var( 'order-pay' ) );
		$order    = $order_id ? wc_get_order( $order_id ) : false;

		return $order instanceof \WC_Order ? $order : null;
	}

	public function enqueue_script(): void {
		if ( ! function_exists( 'is_checkout_pay_page' ) || ! is_checkout_pay_page() ) {
			return;
		}

		$order = self::pay_page_order();
		if ( ! $order || ! self::is_editable( $order ) ) {
			return;
		}

		$path = 'assets/frontend/pay-order-address.js';
		wp_enqueue_script(
			'yeffoprint-pay-order-address',
			YEFFOPRINT_CORE_URL . $path,
			[ 'jquery' ],
			yeffoprint_core_asset_version( $path ),
			true
		);

		wp_localize_script( 'yeffoprint-pay-order-address', 'yeffoprintPayOrderAddress', [
			'ajaxUrl'         => admin_url( 'admin-ajax.php' ),
			'orderId'         => $order->get_id(),
			'nonce'           => wp_create_nonce( 'yeffoprint_pay_order_shipping' ),
			'amountUnknown'   => __( 'your order total, including shipping,', 'yeffoprint-core' ),
			'missingTitle'    => __( 'Before you send the payment, please finish your details:', 'yeffoprint-core' ),
		] );
	}

	/**
	 * WooCommerce doesn't pass $order to this particular hook (unlike
	 * woocommerce_before_pay_action below) — the pay-for-order endpoint
	 * sets it as the `order-pay` query var, the same place
	 * WC_Form_Handler::pay_action() itself reads the order id from.
	 */
	public function render_form(): void {
		$order = self::pay_page_order();
		if ( ! $order || ! self::is_editable( $order ) ) {
			return;
		}

		$shipping = self::order_address( $order, 'shipping' );
		$billing  = self::order_address( $order, 'billing' );

		// An order with only a billing address on file ships there too.
		if ( '' === $shipping['address_1'] && '' !== $billing['address_1'] ) {
			$shipping = array_merge( $billing, [ 'phone' => $shipping['phone'] ?: $billing['phone'] ] );
		}
		if ( '' === $shipping['first_name'] ) {
			$shipping['first_name'] = $order->get_billing_first_name();
			$shipping['last_name']  = $order->get_billing_last_name();
		}
		if ( '' === $shipping['country'] ) {
			$shipping['country'] = YeffoPrint_Shippo_Settings::domestic_country();
		}
		if ( '' === $billing['country'] ) {
			$billing['country'] = $shipping['country'];
		}

		$billing_differs = '' !== $billing['address_1'] && self::addresses_differ( $shipping, $billing );
		$posted_differs  = isset( $_POST['woocommerce_pay'] ) ? ! empty( $_POST['yp_bill_to_different'] ) : null; // phpcs:ignore WordPress.Security.NonceVerification.Missing -- only re-shows what the customer just posted after a failed submission.
		if ( null !== $posted_differs ) {
			$billing_differs = $posted_differs;
		}

		$body = self::needs_address( $order )
			? __( "We don't have a shipping address on file yet for this order. Please add it below before paying.", 'yeffoprint' )
			: __( 'Please check where this order ships. You can change it below.', 'yeffoprint' );

		?>
		<div class="yp-pay-address" data-yp-pay-address>
			<span class="yp-pay-address__title"><?php esc_html_e( 'Shipping address', 'yeffoprint' ); ?></span>
			<p class="yp-pay-address__body"><?php echo esc_html( $body ); ?></p>
			<div class="woocommerce-shipping-fields">
				<div class="yp-pay-address__grid">
					<?php $this->render_fields( 'shipping', $shipping ); ?>
				</div>
			</div>

			<p class="yp-pay-address__toggle">
				<label>
					<input type="checkbox" name="yp_bill_to_different" value="1" data-yp-bill-toggle<?php checked( $billing_differs ); ?> />
					<?php esc_html_e( 'Use a different billing address', 'yeffoprint' ); ?>
				</label>
			</p>

			<div class="woocommerce-billing-fields" data-yp-billing-fields<?php echo $billing_differs ? '' : ' hidden'; ?>>
				<span class="yp-pay-address__title"><?php esc_html_e( 'Billing address', 'yeffoprint' ); ?></span>
				<div class="yp-pay-address__grid">
					<?php $this->render_fields( 'billing', $billing ); ?>
				</div>
			</div>

			<?php $this->render_shipping_options( $order, $shipping ); ?>

			<?php $this->render_express( $order ); ?>
		</div>
		<?php
	}

	/** WooCommerce's own address fields for $country (its labels, required flags and ordering), minus company and email — the order already has the customer's email. */
	private function render_fields( string $type, array $values ): void {
		$posted = isset( $_POST['woocommerce_pay'] ); // phpcs:ignore WordPress.Security.NonceVerification.Missing -- display only.
		$fields = WC()->countries->get_address_fields( $values['country'], $type . '_' );

		unset( $fields[ $type . '_company' ], $fields[ $type . '_email' ] );

		if ( ! isset( $fields[ $type . '_phone' ] ) ) {
			$fields[ $type . '_phone' ] = [
				'label'    => __( 'Phone', 'yeffoprint' ),
				'type'     => 'tel',
				'required' => false,
				'class'    => [ 'form-row-wide' ],
				'priority' => 100,
			];
		}
		// Required on the shipping address, since some carriers need it
		// (direct request). A separate billing address may leave it blank
		// and falls back to the shipping phone in capture().
		$fields[ $type . '_phone' ]['required'] = 'shipping' === $type;

		foreach ( $fields as $key => $field ) {
			$short = substr( $key, strlen( $type ) + 1 );
			$value = $values[ $short ] ?? '';
			if ( $posted && isset( $_POST[ $key ] ) ) { // phpcs:ignore WordPress.Security.NonceVerification.Missing
				$value = wc_clean( wp_unslash( $_POST[ $key ] ) ); // phpcs:ignore WordPress.Security.NonceVerification.Missing
			}
			if ( 'state' === $short ) {
				$field['country'] = $posted && isset( $_POST[ $type . '_country' ] ) ? wc_clean( wp_unslash( $_POST[ $type . '_country' ] ) ) : $values['country']; // phpcs:ignore WordPress.Security.NonceVerification.Missing
			}
			woocommerce_form_field( $key, $field, $value );
		}
	}

	private function render_shipping_options( \WC_Order $order, array $address ): void {
		if ( ! self::customer_picks_shipping( $order ) || ! YeffoPrint_Shippo_Settings::get_manual_order_shipping_options() ) {
			return;
		}

		$chosen = null;
		// phpcs:disable WordPress.Security.NonceVerification.Missing -- display only.
		if ( isset( $_POST['woocommerce_pay'] ) ) {
			$address = $this->posted_address( 'shipping' );
			$chosen  = isset( $_POST['yp_pay_shipping'] ) ? sanitize_key( wp_unslash( $_POST['yp_pay_shipping'] ) ) : '';
		}
		// phpcs:enable

		?>
		<div class="yp-pay-shipping" data-yp-pay-shipping>
			<span class="yp-pay-address__title"><?php esc_html_e( 'Shipping method', 'yeffoprint' ); ?></span>
			<div data-yp-shipping-options aria-live="polite">
				<?php echo self::options_html( $order, $address, $chosen ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- escaped in options_html(). ?>
			</div>
		</div>
		<?php
	}

	/** The radio list for one address. $chosen null = whatever the order has now. */
	private static function options_html( \WC_Order $order, array $address, ?string $chosen = null ): string {
		$options = self::shipping_options( $order, $address );
		if ( ! $options ) {
			return '<p class="yp-pay-shipping__empty">' . esc_html__( "We don't have a shipping option for this country yet. Please contact us and we'll sort it out.", 'yeffoprint' ) . '</p>';
		}

		$chosen = $chosen ?? (string) ( self::chosen_option( $order, $options )['key'] ?? '' );
		$html   = '<ul class="yp-pay-shipping__list">';
		foreach ( $options as $option ) {
			$html .= sprintf(
				'<li><label><input type="radio" name="yp_pay_shipping" value="%1$s"%2$s /><span class="yp-pay-shipping__label">%3$s%4$s</span><span class="yp-pay-shipping__price">%5$s</span></label><input type="hidden" name="yp_pay_shipping_shown[%1$s]" value="%6$s" /></li>',
				esc_attr( $option['key'] ),
				checked( $chosen, $option['key'], false ),
				esc_html( $option['label'] ),
				$option['eta'] ? '<small class="yp-pay-shipping__eta">' . esc_html( $option['eta'] ) . '</small>' : '',
				wp_kses_post( wc_price( $option['amount'], [ 'currency' => $order->get_currency() ] ) ),
				esc_attr( wc_format_decimal( $option['amount'], 2 ) )
			);
		}
		$html .= '</ul>';

		if ( YeffoPrint_Live_Shipping_Rates::is_enabled() && '' === $address['postcode'] && YeffoPrint_Shippo_Settings::domestic_country() === $address['country'] ) {
			$html .= '<p class="yp-pay-shipping__empty">' . esc_html__( 'Prices update once your ZIP code is in.', 'yeffoprint' ) . '</p>';
		}
		return $html;
	}

	/**
	 * Direct request: "Can we add the ability for a customer to 'express'
	 * their order during this stage?" Same checkbox, fee and label as the
	 * regular checkout (class-express-order.php). Hidden while Express is
	 * off or paused for Away Mode, unless the order already carries the
	 * fee, so it can still be unticked.
	 */
	private function render_express( \WC_Order $order ): void {
		$on_order = YeffoPrint_Express_Order::is_express( $order );
		if ( ! $on_order && ! YeffoPrint_Express_Order::is_enabled() ) {
			return;
		}

		$checked = $on_order;
		if ( isset( $_POST['woocommerce_pay'] ) ) { // phpcs:ignore WordPress.Security.NonceVerification.Missing -- display only, re-shows a failed submission.
			$checked = ! empty( $_POST['yp_pay_express'] ); // phpcs:ignore WordPress.Security.NonceVerification.Missing
		}

		?>
		<div class="yp-pay-express" data-yp-pay-express>
			<?php
			echo YeffoPrint_Express_Order::option_html( 'name="yp_pay_express" value="1"' . ( $checked ? ' checked' : '' ) ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- option_html() escapes every substitution.
			?>
		</div>
		<?php
	}

	/**
	 * What the customer can pick for one address: the saved shipping options
	 * and free shipping, at live prices when those are on
	 * (YeffoPrint_Live_Shipping_Rates::for_order(), which also holds 3D prints
	 * to their own shipping prices where checkout would).
	 *
	 * A price the customer already picked stays theirs while the address and
	 * the box stay the same, so the amount a Venmo or Zelle customer was told
	 * to send never changes behind their back.
	 *
	 * @return array<int, array{key:string,label:string,amount:float,region:string,eta:string}>
	 */
	private static function shipping_options( \WC_Order $order, array $address ): array {
		$address['postcode'] = wc_format_postcode( (string) $address['postcode'], $address['country'] );

		$options = array_map(
			static fn( array $option ): array => [ 'key' => 'opt_' . substr( md5( $option['label'] . '|' . $option['region'] ), 0, 10 ) ] + $option,
			YeffoPrint_Shippo_Settings::get_manual_order_shipping_options()
		);

		// Free US shipping over the minimum, same as checkout (Jeff 2026-12-17).
		$free   = YeffoPrint_Free_Shipping_Bar::order_qualifies( $order ) ? YeffoPrint_Free_Shipping_Bar::manual_option() : null;
		$prices = YeffoPrint_Print_Shipping::order_shipping( $order );
		if ( $free && ( ! $prices || YeffoPrint_Print_Shipping::floor_for_option( $prices, $free ) <= 0 )
			&& ( ! YeffoPrint_Live_Shipping_Rates::is_enabled() || YeffoPrint_Live_Shipping_Rates::keep_free_shipping() ) ) {
			array_unshift( $options, [ 'key' => 'free' ] + $free );
		}

		$parcel  = YeffoPrint_Print_Parcel::for_order( $order );
		$for     = self::priced_for( $address, $parcel );
		$options = YeffoPrint_Live_Shipping_Rates::for_order( $order, $options, $address, $parcel );

		foreach ( $order->get_items( 'shipping' ) as $item ) {
			$was = (string) $item->get_meta( self::CHOSEN_FOR_META );
			if ( ! $item->get_meta( self::CHOSEN_SHIPPING_ITEM_META ) || ( '' !== $was && $was !== $for ) ) {
				continue;
			}
			$chosen = self::chosen_option( $order, $options );
			$kept   = [
				'amount'  => (float) $item->get_total(),
				'live'    => $item->get_meta( '_yp_live_rate' ),
				'service' => (string) $item->get_meta( YeffoPrint_Live_Shipping_Rates::SERVICE_META ),
			];
			if ( $chosen ) {
				$index             = array_search( $chosen['key'], array_column( $options, 'key' ), true );
				$options[ $index ] = array_merge( $options[ $index ], $kept );
			} elseif ( '' !== $was && '' !== (string) $kept['live'] ) {
				// Shippo isn't answering right now, or stopped listing it.
				array_unshift( $options, $kept + [ 'key' => (string) $item->get_meta( self::CHOSEN_KEY_META ), 'label' => $item->get_method_title(), 'region' => 'any', 'eta' => '' ] );
			}
		}
		return $options;
	}

	/** Changes when the address or the box a price was worked out for does. */
	private static function priced_for( array $address, array $parcel ): string {
		$domestic = YeffoPrint_Shippo_Settings::domestic_country() === $address['country'];
		$where    = $domestic ? [ $address['country'], $address['postcode'] ] : [ $address['country'], $address['postcode'], $address['state'], $address['city'], $address['address_1'], $address['address_2'] ];
		return md5( strtolower( (string) wp_json_encode( [ $where, $parcel ] ) ) );
	}

	/** The option the customer already picked (a live pick on this page, or an earlier visit), or null. */
	private static function chosen_option( \WC_Order $order, array $options ): ?array {
		foreach ( $order->get_items( 'shipping' ) as $item ) {
			if ( ! $item->get_meta( self::CHOSEN_SHIPPING_ITEM_META ) ) {
				continue;
			}
			$key = (string) $item->get_meta( self::CHOSEN_KEY_META );
			foreach ( $options as $option ) {
				// Picked before options had keys (0.9.104): go by the name.
				if ( '' !== $key ? $key === $option['key'] : $option['label'] === $item->get_method_title() ) {
					return $option;
				}
			}
		}

		return null;
	}

	/**
	 * Fires after WC_Form_Handler::pay_action() has already verified the
	 * order key + `woocommerce-pay` nonce, before any payment gateway
	 * runs — adding a wc_add_notice( …, 'error' ) here stops payment the
	 * same way an invalid payment method already does (pay_action() only
	 * calls process_payment() when wc_notice_count( 'error' ) is still 0).
	 * Everything is validated first; nothing is saved unless it all passes.
	 */
	public function capture( \WC_Order $order ): void {
		if ( ! self::is_editable( $order ) ) {
			return;
		}

		[ 'errors' => $errors, 'shipping' => $shipping, 'billing' => $billing, 'picked' => $picked ] = $this->check_posted( $order );

		if ( $errors ) {
			foreach ( $errors as $error ) {
				wc_add_notice( $error, 'error' );
			}
			return;
		}

		$this->save_addresses( $order, $shipping, $billing );

		if ( $picked ) {
			self::set_chosen_shipping( $order, $picked, $shipping );

			// The page updates the price as the address changes. If it never got
			// the chance to, show the new total before taking any money.
			$shown = $_POST['yp_pay_shipping_shown'][ $picked['key'] ] ?? null; // phpcs:ignore WordPress.Security.NonceVerification.Missing, WordPress.Security.ValidatedSanitizedInput -- compared as a number only.
			if ( ! is_scalar( $shown ) || abs( (float) $shown - (float) $picked['amount'] ) >= 0.005 ) {
				$order->calculate_totals();
				$order->save();
				wc_add_notice( sprintf(
					/* translators: 1: shipping method name, 2: price */
					__( '%1$s to this address is %2$s. Please check the new total, then pay again.', 'yeffoprint' ),
					esc_html( $picked['label'] ),
					wc_price( $picked['amount'], [ 'currency' => $order->get_currency() ] )
				), 'error' );
				return;
			}
		}

		$express = ! empty( $_POST['yp_pay_express'] ); // phpcs:ignore WordPress.Security.NonceVerification.Missing -- covered by pay_action()'s own woocommerce-pay nonce.
		if ( $express !== YeffoPrint_Express_Order::is_express( $order ) ) {
			YeffoPrint_Express_Order::set_on_order( $order, $express );
			if ( YeffoPrint_Express_Order::is_express( $order ) ) {
				$order->add_order_note( __( 'Customer added Express production on the payment page.', 'yeffoprint' ) );
			}
		}

		if ( $picked ) {
			$order->add_order_note( sprintf(
				/* translators: %s: shipping method name */
				__( 'Customer chose %s on the payment page.', 'yeffoprint' ),
				$picked['label']
			) );
		}

		// Also fills a customer account's own saved address when it has
		// none — same "never overwrite an existing one" rule as
		// class-manual-order-creator.php's own maybe_save_address_to_profile().
		if ( $order->get_customer_id() ) {
			$this->maybe_save_to_profile( $order->get_customer_id(), $shipping );
		}

		$order->calculate_totals();
		$order->save();
	}

	/**
	 * Reads and checks the posted addresses and shipping pick. Saves nothing.
	 *
	 * @return array{errors:string[],shipping:array,billing:array,picked:?array}
	 */
	private function check_posted( \WC_Order $order ): array {
		$errors = [];

		$shipping = $this->posted_address( 'shipping' );
		$errors   = array_merge( $errors, $this->validate_address( $shipping, __( 'Shipping', 'yeffoprint' ), true ) );

		$billing_differs = ! empty( $_POST['yp_bill_to_different'] ); // phpcs:ignore WordPress.Security.NonceVerification.Missing -- covered by pay_action()'s own woocommerce-pay nonce, already verified before this hook fires.
		if ( $billing_differs ) {
			$billing = $this->posted_address( 'billing' );
			$errors  = array_merge( $errors, $this->validate_address( $billing, __( 'Billing', 'yeffoprint' ), false ) );
		}

		$picked = null;
		if ( ! $errors ) {
			if ( self::customer_picks_shipping( $order ) ) {
				$picked = $this->posted_option( $order, $shipping );

				if ( ! $picked ) {
					$errors[] = __( 'Please choose a shipping method.', 'yeffoprint' );
				}
			} else {
				// Staff already chose the shipping. Changing the address to
				// another country can make that choice wrong (domestic
				// shipping to an international address, or the reverse).
				foreach ( $order->get_items( 'shipping' ) as $item ) {
					$option = YeffoPrint_Shippo_Settings::find_manual_order_shipping_option( $item->get_method_title() );
					if ( $option && ! YeffoPrint_Shippo_Settings::option_ships_to( $option, $shipping['country'] ) ) {
						$errors[] = sprintf(
							/* translators: %s: shipping method name */
							__( 'This order ships by %s, which isn’t available for this address. Please contact us to update your order before paying.', 'yeffoprint' ),
							$item->get_method_title()
						);
					}
				}
			}
		}

		if ( ! $billing_differs ) {
			$billing = $shipping;
		} elseif ( '' === $billing['phone'] ) {
			$billing['phone'] = $shipping['phone'];
		}

		return compact( 'errors', 'shipping', 'billing', 'picked' );
	}

	/** The posted shipping pick, if it's offered for this address. */
	private function posted_option( \WC_Order $order, array $address ): ?array {
		$key = isset( $_POST['yp_pay_shipping'] ) ? sanitize_key( wp_unslash( $_POST['yp_pay_shipping'] ) ) : ''; // phpcs:ignore WordPress.Security.NonceVerification.Missing -- see check_posted().
		foreach ( '' !== $key ? self::shipping_options( $order, $address ) : [] as $option ) {
			if ( $option['key'] === $key ) {
				return $option;
			}
		}
		return null;
	}

	/** Puts checked addresses on the order (without saving it) and notes what the customer changed. */
	private function save_addresses( \WC_Order $order, array $shipping, array $billing ): bool {
		$before = [ self::order_address( $order, 'shipping' ), self::order_address( $order, 'billing' ) ];

		self::apply_address( $order, 'shipping', $shipping );
		self::apply_address( $order, 'billing', $billing );

		$changed = $before !== [ self::order_address( $order, 'shipping' ), self::order_address( $order, 'billing' ) ];

		if ( $order->get_meta( self::NEEDS_ADDRESS_META ) ) {
			$order->update_meta_data( self::NEEDS_ADDRESS_META, '' );
			$order->add_order_note( __( 'Customer provided their shipping address on the payment page.', 'yeffoprint' ) );
			$changed = true;
		} elseif ( $changed ) {
			$order->add_order_note( __( 'Customer updated their address on the payment page.', 'yeffoprint' ) );
		}

		return $changed;
	}

	/**
	 * Saves the address and phone as soon as they're complete. Venmo and
	 * Zelle customers can pay from this page without ever pressing "Pay for
	 * order", and their phone and address were lost. Answers with what's
	 * still missing, which the page shows above the Venmo and Zelle details.
	 */
	public function ajax_save_address(): void {
		$order = self::ajax_order();
		$check = $this->check_posted( $order );

		if ( ! $check['errors'] && $this->save_addresses( $order, $check['shipping'], $check['billing'] ) ) {
			$order->save();
		}

		wp_send_json_success( [ 'errors' => array_map( 'wp_strip_all_tags', $check['errors'] ) ] );
	}

	/** The order a page request is about, once its nonce and order key check out. */
	private static function ajax_order(): \WC_Order {
		check_ajax_referer( 'yeffoprint_pay_order_shipping', 'nonce' );

		$order_id  = isset( $_POST['order_id'] ) ? absint( $_POST['order_id'] ) : 0;
		$order_key = isset( $_POST['order_key'] ) ? sanitize_text_field( wp_unslash( $_POST['order_key'] ) ) : '';
		$order     = $order_id ? wc_get_order( $order_id ) : false;

		if ( ! $order instanceof \WC_Order || '' === $order_key || ! hash_equals( $order->get_order_key(), $order_key ) ) {
			wp_send_json_error( [ 'message' => __( 'Order not found.', 'yeffoprint-core' ) ], 404 );
		}

		if ( ! self::is_editable( $order ) ) {
			wp_send_json_error( [ 'message' => __( 'This order no longer needs payment.', 'yeffoprint-core' ) ], 400 );
		}

		return $order;
	}

	/**
	 * Live totals as the customer picks a shipping method or ticks
	 * Express, before they
	 * submit — same order-key ownership check as class-card-surcharge.php's
	 * own AJAX handler, which pay-order-address.js re-runs right after this
	 * so the card fee is sized from the new total.
	 */
	public function ajax_select_shipping(): void {
		$order = self::ajax_order();

		// Shipping pick — only sent (and only honored) on a "customer picks"
		// order. The options and their prices depend on the address typed so
		// far, so the list goes back too.
		$options_html = null;
		if ( isset( $_POST['yp_pay_shipping'] ) && self::customer_picks_shipping( $order ) ) {
			$address = $this->posted_address( 'shipping' );
			$options = self::shipping_options( $order, $address );
			$option  = $this->posted_option( $order, $address );

			// One option for this address: pick it for them.
			if ( ! $option && 1 === count( $options ) ) {
				$option = $options[0];
			}
			if ( $option ) {
				self::set_chosen_shipping( $order, $option, $address );
			} else {
				self::remove_chosen_shipping( $order );
			}
			$options_html = self::options_html( $order, $address, $option ? $option['key'] : '' );
		} elseif ( isset( $_POST['option'] ) ) {
			// A page left open since before options had keys.
			wp_send_json_error( [ 'message' => __( 'Please refresh the page.', 'yeffoprint-core' ) ], 400 );
		}

		// Express checkbox — only sent when the page shows it.
		if ( isset( $_POST['express'] ) ) {
			YeffoPrint_Express_Order::set_on_order( $order, '1' === $_POST['express'] );
		}

		$order->calculate_totals();
		$order->save();

		wp_send_json_success( [
			'totalsHtml'  => YeffoPrint_Card_Surcharge::order_totals_rows_html( $order ),
			'amountHtml'  => YeffoPrint_Partial_Payments::balance_due_html( $order ),
			'optionsHtml' => $options_html,
		] );
	}

	private static function set_chosen_shipping( \WC_Order $order, array $option, array $address ): void {
		self::remove_chosen_shipping( $order );

		$item = new \WC_Order_Item_Shipping();
		$item->set_method_title( $option['label'] );
		$item->set_method_id( 'yeffoprint_shippo' ); // Same method id class-manual-order-creator.php's own add_shipping_line() uses.
		$item->set_total( $option['amount'] );
		$item->add_meta_data( self::CHOSEN_SHIPPING_ITEM_META, '1', true );
		$address['postcode'] = wc_format_postcode( (string) $address['postcode'], $address['country'] );
		$item->add_meta_data( self::CHOSEN_KEY_META, $option['key'], true );
		$item->add_meta_data( self::CHOSEN_FOR_META, self::priced_for( $address, YeffoPrint_Print_Parcel::for_order( $order ) ), true );
		// Same as a live checkout rate, so the Ship screen and the station's
		// auto-buy start on the service the customer paid for.
		if ( '' !== (string) ( $option['live'] ?? '' ) ) {
			$item->add_meta_data( '_yp_live_rate', (string) $option['live'], true );
			$item->add_meta_data( YeffoPrint_Live_Shipping_Rates::SERVICE_META, (string) $option['service'], true );
		}
		$order->add_item( $item );
	}

	/** Only ever runs on a "customer picks" order, where every shipping line is the customer's own pick — staff never added one. */
	private static function remove_chosen_shipping( \WC_Order $order ): void {
		foreach ( $order->get_items( 'shipping' ) as $item_id => $item ) {
			$order->remove_item( $item_id );
		}
	}

	/** @return array<string,string> */
	private static function order_address( \WC_Order $order, string $type ): array {
		$address = [];
		foreach ( self::FIELDS as $field ) {
			$getter            = "get_{$type}_{$field}";
			$address[ $field ] = (string) $order->{$getter}();
		}

		return $address;
	}

	private static function apply_address( \WC_Order $order, string $type, array $address ): void {
		foreach ( self::FIELDS as $field ) {
			$setter = "set_{$type}_{$field}";
			$order->{$setter}( $address[ $field ] );
		}
	}

	private static function addresses_differ( array $a, array $b ): bool {
		foreach ( [ 'first_name', 'last_name', 'address_1', 'address_2', 'city', 'state', 'postcode', 'country' ] as $field ) {
			if ( strtolower( trim( $a[ $field ] ?? '' ) ) !== strtolower( trim( $b[ $field ] ?? '' ) ) ) {
				return true;
			}
		}

		return false;
	}

	/** @return array<string,string> */
	private function posted_address( string $type ): array {
		$address = [];
		foreach ( self::FIELDS as $field ) {
			$key               = $type . '_' . $field;
			$address[ $field ] = isset( $_POST[ $key ] ) ? wc_clean( wp_unslash( $_POST[ $key ] ) ) : ''; // phpcs:ignore WordPress.Security.NonceVerification.Missing -- covered by pay_action()'s own woocommerce-pay nonce.
		}
		$address['country'] = strtoupper( $address['country'] );

		return $address;
	}

	/**
	 * Required fields per WooCommerce's own address locale for the chosen
	 * country (e.g. State isn't required everywhere), a real state for
	 * countries with a state list, and a valid postcode. Normalizes
	 * $address in place (state code, postcode format).
	 *
	 * @return string[] error messages
	 */
	private function validate_address( array &$address, string $which, bool $is_shipping ): array {
		$countries = $is_shipping ? WC()->countries->get_shipping_countries() : WC()->countries->get_allowed_countries();
		if ( '' === $address['country'] || ! isset( $countries[ $address['country'] ] ) ) {
			/* translators: %s: Shipping or Billing */
			return [ sprintf( __( '%s address: please choose a country.', 'yeffoprint' ), $which ) ];
		}

		$errors = [];
		$fields = WC()->countries->get_address_fields( $address['country'], '' );

		if ( $is_shipping && '' === $address['phone'] ) {
			/* translators: %s: Shipping */
			$errors[] = sprintf( __( '%s address: Phone is required.', 'yeffoprint' ), $which );
		} elseif ( '' !== $address['phone'] ) {
			$phone = YeffoPrint_Phone_Number::format( $address['phone'], $address['country'] );
			if ( null === $phone ) {
				$errors[] = YeffoPrint_Phone_Number::error_message( $address['country'], $is_shipping ? 'shipping' : 'billing' );
			} else {
				$address['phone'] = $phone;
			}
		}

		foreach ( $fields as $key => $field ) {
			if ( ! array_key_exists( $key, $address ) || empty( $field['required'] ) || 'phone' === $key ) {
				continue;
			}
			if ( '' === $address[ $key ] ) {
				$errors[] = sprintf(
					/* translators: 1: Shipping or Billing, 2: field label */
					__( '%1$s address: %2$s is required.', 'yeffoprint' ),
					$which,
					wp_strip_all_tags( (string) ( $field['label'] ?? $key ) )
				);
			}
		}

		$states = WC()->countries->get_states( $address['country'] );
		if ( is_array( $states ) && $states && '' !== $address['state'] ) {
			$code = strtoupper( $address['state'] );
			if ( ! isset( $states[ $code ] ) ) {
				$match = array_search( strtolower( $address['state'] ), array_map( 'strtolower', array_map( 'html_entity_decode', $states ) ), true );
				$code  = false !== $match ? (string) $match : '';
			}
			if ( '' === $code ) {
				/* translators: %s: Shipping or Billing */
				$errors[] = sprintf( __( '%s address: please choose a valid state.', 'yeffoprint' ), $which );
			} else {
				$address['state'] = $code;
			}
		}

		if ( '' !== $address['postcode'] ) {
			$address['postcode'] = wc_format_postcode( $address['postcode'], $address['country'] );
			if ( ! \WC_Validation::is_postcode( $address['postcode'], $address['country'] ) ) {
				/* translators: %s: Shipping or Billing */
				$errors[] = sprintf( __( '%s address: please enter a valid ZIP / postal code.', 'yeffoprint' ), $which );
			}
		}

		return $errors;
	}

	private function maybe_save_to_profile( int $user_id, array $address ): void {
		$customer = new \WC_Customer( $user_id );
		if ( '' !== trim( $customer->get_shipping_address_1() ) ) {
			return;
		}

		$customer->set_shipping_first_name( $address['first_name'] );
		$customer->set_shipping_last_name( $address['last_name'] );
		$customer->set_shipping_address_1( $address['address_1'] );
		$customer->set_shipping_address_2( $address['address_2'] );
		$customer->set_shipping_city( $address['city'] );
		$customer->set_shipping_state( $address['state'] );
		$customer->set_shipping_postcode( $address['postcode'] );
		$customer->set_shipping_country( $address['country'] );
		$customer->set_shipping_phone( $address['phone'] );
		$customer->save();
	}
}
