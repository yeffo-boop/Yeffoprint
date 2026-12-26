<?php
/**
 * Admin REST endpoints for the Shippo rate-shop/label-purchase panel
 * (yeffoprint-core/assets/admin-app/app.js's shippoPanelHtml()) —
 * direct request: "can we build something with the shippo API to
 * replace [WooCommerce Shipping]? ... I'd like to run alongside it a
 * bit." This panel sits beside, not instead of, the existing embedded
 * WooCommerce Shipping form (class-admin-order-controller.php,
 * wcOrderShippingLabelHtml()) — nothing here touches that flow.
 *
 * Two routes matching the drawer's two steps: rate-shop (always free on
 * Shippo's side, no purchase happens) and purchase (a real charge —
 * the frontend makes that unambiguous before this ever fires). A
 * successful purchase records the label via
 * YeffoPrint_Order_Tracking::record_shippo_label() and calls
 * $order->save() — the same save class-order-shipment-status.php's own
 * maybe_advance_to_shipped() is already hooked to, so an order still
 * in Processing/In Production auto-advances to Shipped and the
 * shipped-order email fires, exactly as it would for a WooCommerce
 * Shipping label, with no special-casing needed here.
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Admin_Shippo_Controller {

	private const NAMESPACE = 'yeffoprint-core/v1';

	public function __construct() {
		add_action( 'rest_api_init', [ $this, 'register_routes' ] );
	}

	public function register_routes(): void {
		register_rest_route( self::NAMESPACE, '/admin/order/(?P<id>\d+)/shippo/rates', [
			'methods'             => \WP_REST_Server::CREATABLE,
			'callback'            => [ $this, 'get_rates' ],
			'permission_callback' => [ 'YeffoPrint_Rest_Security', 'admin_write' ],
		] );

		register_rest_route( self::NAMESPACE, '/admin/order/(?P<id>\d+)/shippo/purchase', [
			'methods'             => \WP_REST_Server::CREATABLE,
			'callback'            => [ $this, 'purchase_label' ],
			'permission_callback' => [ 'YeffoPrint_Rest_Security', 'admin_write' ],
		] );

		register_rest_route( self::NAMESPACE, '/admin/order/(?P<id>\d+)/shippo/void', [
			'methods'             => \WP_REST_Server::CREATABLE,
			'callback'            => [ $this, 'void_label' ],
			'permission_callback' => [ 'YeffoPrint_Rest_Security', 'admin_write' ],
		] );
	}

	/** @return \WP_REST_Response|\WP_Error */
	public function get_rates( \WP_REST_Request $request ) {
		$order = $this->validate_order( (int) $request['id'] );
		if ( is_wp_error( $order ) ) {
			return $order;
		}

		$client = $this->client();
		if ( is_wp_error( $client ) ) {
			return $client;
		}

		$params      = $request->get_json_params() ?: [];
		$parcel      = $this->parcel_from_request( $params );
		$address_to  = $this->address_to( $order );

		// Direct report: an incomplete address (this order had neither a
		// shipping nor billing street/zip on file) reached Shippo and came
		// back as two genuine "must not be empty" messages buried inside a
		// dozen unrelated "Carrier account ... doesn't support" lines from
		// Shippo's own default sample international carrier accounts every
		// new account gets — technically correct, but an unreadable wall
		// of noise for what's really one clear problem. Catching this here
		// means a broken address reads as one sentence instead of that.
		if ( '' === trim( $address_to['street1'] ) || '' === trim( $address_to['zip'] ) ) {
			return new \WP_Error(
				'yeffoprint_shippo_incomplete_address',
				__( 'This order has no complete shipping or billing address on file — Shippo can\'t rate a shipment without a street address and ZIP/postal code.', 'yeffoprint-core' ),
				[ 'status' => 400 ]
			);
		}

		$customs = null;
		if ( 'international' === YeffoPrint_Shippo_Settings::region_for_country( $address_to['country'] ) ) {
			$customs = $this->customs_from_request( $order, $params );
			if ( is_wp_error( $customs ) ) {
				return $customs;
			}
		}

		$insure = $this->insurance_from_request( $params );
		if ( is_wp_error( $insure ) ) {
			return $insure;
		}

		$value  = YeffoPrint_Order_Value::package_value( $order );
		$result = $client->get_rates( $address_to, $parcel, $customs, [
			'insurance_amount' => $insure,
			'currency'         => $value['currency'],
			'content'          => $this->generic_contents( $order ),
			'metadata'         => sprintf(
				/* translators: 1: order number, 2: package value, e.g. "$45.00" */
				__( 'Order #%1$s · value %2$s', 'yeffoprint-core' ),
				$order->get_order_number(),
				html_entity_decode( wp_strip_all_tags( wc_price( $value['value'], [ 'currency' => $value['currency'] ] ) ) )
			) . ( $insure > 0 ? ' · ' . __( 'insured', 'yeffoprint-core' ) : '' ),
		] );
		if ( is_wp_error( $result ) ) {
			return $result;
		}

		return rest_ensure_response( $result );
	}

	/** @return \WP_REST_Response|\WP_Error */
	public function purchase_label( \WP_REST_Request $request ) {
		$order = $this->validate_order( (int) $request['id'] );
		if ( is_wp_error( $order ) ) {
			return $order;
		}

		$client = $this->client();
		if ( is_wp_error( $client ) ) {
			return $client;
		}

		$params  = $request->get_json_params() ?: [];
		$rate_id = sanitize_text_field( (string) ( $params['rate_id'] ?? '' ) );
		if ( '' === $rate_id ) {
			return new \WP_Error( 'yeffoprint_shippo_missing_rate', __( 'Choose a rate first.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}

		// Direct report: "the shipped packages dashboard doesn't show the
		// carrier for the labels we're making with shippo, it just shows
		// a -" — the frontend already displayed this exact rate's carrier
		// (get_rates() below), so it's sent along with the purchase
		// rather than re-derived from Shippo's own transaction response
		// afterward. See YeffoPrint_Shippo_Client::purchase_label()'s own
		// docblock for why that response can't be trusted for this.
		$carrier_id    = sanitize_key( (string) ( $params['carrier_id'] ?? '' ) );
		$carrier_label = sanitize_text_field( (string) ( $params['carrier_label'] ?? '' ) );

		// The insured amount the panel asked rates for (insurance rides on
		// the shipment those rates came from), kept with the label so the
		// order shows it later. Informational only.
		$insured = isset( $params['insured_amount'] ) ? max( 0.0, round( (float) $params['insured_amount'], 2 ) ) : 0.0;
		$amount  = isset( $params['amount'] ) && is_numeric( $params['amount'] ) ? (float) $params['amount'] : null;

		// A remake's own Ship screen (#/ship/1188-R1).
		$remake = strtoupper( preg_replace( '/[^A-Za-z0-9]/', '', (string) ( $params['remake'] ?? '' ) ) );
		if ( '' !== $remake && ! YeffoPrint_Order_Remakes::find( $order, $remake ) ) {
			return new \WP_Error( 'yeffoprint_remake_missing', __( 'That remake could not be found.', 'yeffoprint-core' ), [ 'status' => 404 ] );
		}

		$label = self::buy_label( $order, $client, $rate_id, $carrier_id, $carrier_label, $amount, $insured, $remake );
		if ( is_wp_error( $label ) ) {
			return $label;
		}

		$labels           = YeffoPrint_Order_Tracking::get_shippo_labels( $order );
		$label['customs'] = $labels ? end( $labels )['customs'] : null;
		$label['insured'] = $insured;

		return rest_ensure_response( [
			'label'  => $label,
			'id'     => $order->get_id(),
			'status' => $order->get_status(),
		] );
	}

	/**
	 * Buys one rate's label and records it on the order: tracking, postage
	 * for Profitability, insurance note, the shipped email for a second
	 * label. The Ship screen (purchase_label) and the station app's
	 * auto-bought labels (class-admin-pack-controller.php) both use this.
	 *
	 * @return array|\WP_Error the label from YeffoPrint_Shippo_Client::purchase_label()
	 */
	public static function buy_label( \WC_Order $order, YeffoPrint_Shippo_Client $client, string $rate_id, string $carrier_id, string $carrier_label, ?float $amount, float $insured, string $remake = '' ) {
		$label = $client->purchase_label( $rate_id, $carrier_id, $carrier_label );
		if ( is_wp_error( $label ) ) {
			return $label;
		}

		// Direct request: "The site would need to send a new tracking
		// notification if I generate a second label for an order." An
		// order still moving toward Shipped picks this label up for
		// free via class-order-shipment-status.php's own
		// maybe_advance_to_shipped() hook on $order->save() below — but
		// an order *already* Shipped has nowhere further to transition
		// into, so that hook never fires again for a second label on
		// the same order. Captured before record_shippo_label()/save()
		// below change anything, then acted on after, so a fresh label
		// on an already-shipped order always gets its own notification.
		$was_already_shipped = $order->has_status( YeffoPrint_Order_Shipment_Status::STATUS );

		YeffoPrint_Order_Tracking::record_shippo_label( $order, $label['tracking_number'], $label['carrier_id'], $label['label_url'], $label['transaction_id'], $label['customs'], $insured );
		// The label's price, for Profitability's recorded postage
		// (class-order-costs.php): the rate the panel showed and bought.
		if ( class_exists( 'YeffoPrint_Order_Costs' ) && null !== $amount ) {
			YeffoPrint_Order_Costs::record_postage( $order, (string) $label['tracking_number'], min( 1000.0, max( 0.0, $amount ) ) );
		}
		// Direct report (2026-12-17): open remakes on this order go out in
		// this box, so they're Shipped and leave Today's queue. A label
		// bought for one remake ($remake: its Ship screen or Pack box)
		// ships just that one. Remakes from the customer's other orders
		// set to "With their next order" ride in this order's own box.
		$remakes_shipped = [];
		if ( class_exists( 'YeffoPrint_Order_Remakes' ) ) {
			$tracking        = (string) $label['tracking_number'];
			$remakes_shipped = YeffoPrint_Order_Remakes::ship_open( $order, $tracking, null, $remake, (string) $label['carrier_id'] );
			if ( '' === $remake && ! $was_already_shipped ) {
				foreach ( YeffoPrint_Order_Remakes::riding_with( $order ) as $ride ) {
					if ( YeffoPrint_Order_Remakes::ship_open( $ride['order'], $tracking, null, (string) $ride['remake']['id'], (string) $label['carrier_id'] ) ) {
						$ride['order']->save();
					}
				}
			}
		}
		if ( $insured > 0 ) {
			/* translators: 1: amount, 2: tracking number */
			$order->add_order_note( sprintf( __( 'Shipping label insured with Shippo for %1$s (tracking %2$s).', 'yeffoprint-core' ), html_entity_decode( wp_strip_all_tags( wc_price( $insured, [ 'currency' => $order->get_currency() ] ) ) ), $label['tracking_number'] ), false, true );
		}
		$order->save();

		// A remake in its own package gets "Your replacement labels
		// shipped" instead of the order's Shipped email again.
		$own_box = array_filter( $remakes_shipped, static fn( array $r ): bool => 'new' === ( $r['ship'] ?? 'new' ) );
		if ( $own_box && ( '' !== $remake || $was_already_shipped ) ) {
			foreach ( $own_box as $row ) {
				YeffoPrint_Order_Remakes::email_shipped( $order, $row, (string) $label['tracking_number'], (string) $label['carrier_id'] );
			}
		} elseif ( $was_already_shipped ) {
			self::resend_shipped_email( $order );
		}

		return $label;
	}

	/**
	 * Manually re-triggers the "Shipped" customer email without a status
	 * transition — see class-email-customer-shipped-order.php's own
	 * trigger(), which only ever needs an order (a real status change
	 * isn't a precondition, it just sets up $this->object/$this->recipient
	 * and calls send_notification()). Registered under the semantic id
	 * 'customer_shipped_order' (class-order-shipped-email.php) rather
	 * than a stock WooCommerce class name — there's no core email at
	 * that key to collide with, so a plain array lookup is enough. A
	 * missing registry entry (WooCommerce mailer not yet booted, or the
	 * email class disabled by a filter) is a best-effort no-op: the
	 * label purchase itself already succeeded and shouldn't fail over a
	 * notification.
	 */
	private static function resend_shipped_email( \WC_Order $order ): void {
		if ( ! function_exists( 'WC' ) ) {
			return;
		}
		$emails = WC()->mailer()->get_emails();
		if ( isset( $emails['customer_shipped_order'] ) ) {
			$emails['customer_shipped_order']->trigger( $order->get_id(), $order );
		}
	}

	/** @return \WP_REST_Response|\WP_Error */
	public function void_label( \WP_REST_Request $request ) {
		$order = $this->validate_order( (int) $request['id'] );
		if ( is_wp_error( $order ) ) {
			return $order;
		}

		$client = $this->client();
		if ( is_wp_error( $client ) ) {
			return $client;
		}

		$params          = $request->get_json_params() ?: [];
		$tracking_number = sanitize_text_field( (string) ( $params['tracking_number'] ?? '' ) );
		if ( '' === $tracking_number ) {
			return new \WP_Error( 'yeffoprint_shippo_missing_tracking', __( 'Missing tracking number.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}

		$transaction_id = YeffoPrint_Order_Tracking::void_shippo_label( $order, $tracking_number );
		if ( null === $transaction_id ) {
			return new \WP_Error( 'yeffoprint_shippo_label_not_found', __( 'That label was not found on this order, or is already voided.', 'yeffoprint-core' ), [ 'status' => 404 ] );
		}

		if ( '' !== $transaction_id ) {
			// Best-effort, same reasoning as register_webhook()'s own
			// docblock: Shippo's refund is asynchronous (often PENDING,
			// resolving later) and this store has no way to react to that
			// resolution anyway, so a failed/slow refund call here still
			// leaves the label marked voided locally — staff explicitly
			// asked for a *local* way to stop treating a label as active
			// ("give me a way to void it"), not a guarantee Shippo/the
			// carrier actually cancels it.
			$client->refund_label( $transaction_id );
		}

		$order->save();

		return rest_ensure_response( [
			'labels' => YeffoPrint_Order_Tracking::get_shippo_labels( $order ),
			'id'     => $order->get_id(),
		] );
	}

	/** @return YeffoPrint_Shippo_Client|\WP_Error */
	public static function client() {
		if ( ! YeffoPrint_Shippo_Settings::is_configured() ) {
			return new \WP_Error( 'yeffoprint_shippo_not_configured', __( 'Add a Shippo API token in Settings → Shipping first.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}

		return new YeffoPrint_Shippo_Client( YeffoPrint_Shippo_Settings::get_api_key() );
	}

	/** @return array{weight_oz:float,length_in:float,width_in:float,height_in:float} */
	private function parcel_from_request( array $params ): array {
		$default = YeffoPrint_Shippo_Settings::get_default_package();

		return [
			'weight_oz' => isset( $params['weight_oz'] ) ? (float) $params['weight_oz'] : $default['weight_oz'],
			'length_in' => isset( $params['length_in'] ) ? (float) $params['length_in'] : $default['length_in'],
			'width_in'  => isset( $params['width_in'] ) ? (float) $params['width_in'] : $default['width_in'],
			'height_in' => isset( $params['height_in'] ) ? (float) $params['height_in'] : $default['height_in'],
		];
	}

	/**
	 * "Add insurance" on the panel: the amount to insure, or 0 when the box
	 * is off. Prefilled with the package value (YeffoPrint_Order_Value) and
	 * editable, e.g. to leave shipping out or to cover a replacement.
	 *
	 * @return float|\WP_Error
	 */
	private function insurance_from_request( array $params ) {
		if ( empty( $params['insure'] ) ) {
			return 0.0;
		}
		$amount = round( (float) ( $params['insurance_amount'] ?? 0 ), 2 );
		if ( $amount <= 0 ) {
			return new \WP_Error( 'yeffoprint_shippo_insurance_amount', __( 'Enter the amount to insure, or untick Add insurance.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}
		if ( $amount > 10000 ) {
			return new \WP_Error( 'yeffoprint_shippo_insurance_amount', __( 'Shippo insurance covers up to $10,000 per package.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}
		return $amount;
	}

	/** "Printed labels", "Printed labels, 3D printed item"…: never the label details. */
	public static function generic_contents( \WC_Order $order ): string {
		return implode( ', ', array_unique( array_column( YeffoPrint_Order_Value::lines( $order ), 'description' ) ) );
	}

	/**
	 * The panel's customs fields (prefilled from customs_payload()), falling
	 * back to the same defaults when a field is left blank.
	 *
	 * @return array{description:string,value:float,currency:string,tariff_number:string,signer:string}|\WP_Error
	 */
	private function customs_from_request( \WC_Order $order, array $params ) {
		$defaults    = self::customs_payload( $order );
		$description = sanitize_text_field( (string) ( $params['customs_description'] ?? '' ) );
		$value       = isset( $params['customs_value'] ) && '' !== $params['customs_value'] ? (float) $params['customs_value'] : $defaults['value'];

		if ( $value <= 0 ) {
			return new \WP_Error( 'yeffoprint_shippo_customs_value', __( 'Enter the customs value for this international shipment.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}
		if ( $value > 2500 ) {
			return new \WP_Error( 'yeffoprint_shippo_customs_value', __( 'International shipments valued over $2,500 need an export filing (AES/ITN), which this panel can\'t add. Buy this label in the Shippo dashboard instead.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}

		return [
			'description'   => '' !== $description ? $description : $defaults['description'],
			'value'         => $value,
			'currency'      => $defaults['currency'],
			'tariff_number' => $defaults['tariff_number'],
			'signer'        => YeffoPrint_Shippo_Settings::get_customs_defaults()['signer'],
		];
	}

	/**
	 * What the Shippo panel prefills its customs fields with, and whether
	 * to show them at all. Value is what the customer paid for the goods
	 * (items after discounts), not shipping or fees.
	 *
	 * @return array{international:bool,description:string,value:float,currency:string,tariff_number:string}
	 */
	public static function customs_payload( \WC_Order $order ): array {
		$defaults = YeffoPrint_Shippo_Settings::get_customs_defaults();
		$country  = '' !== trim( $order->get_shipping_address_1() ) ? $order->get_shipping_country() : $order->get_billing_country();

		$value = YeffoPrint_Order_Value::merchandise_value( $order );

		return [
			'international' => 'international' === YeffoPrint_Shippo_Settings::region_for_country( (string) $country ),
			'description'   => $defaults['description'],
			'value'         => round( $value, 2 ),
			'currency'      => $order->get_currency(),
			'tariff_number' => $defaults['tariff_number'],
		];
	}

	/** Falls back to billing when there's no separate shipping address, same as detail_payload()'s own shipping_address field. */
	public static function address_to( \WC_Order $order ): array {
		$has_shipping = '' !== trim( $order->get_shipping_address_1() );

		return [
			'name'    => $has_shipping ? $order->get_formatted_shipping_full_name() : $order->get_formatted_billing_full_name(),
			'street1' => $has_shipping ? $order->get_shipping_address_1() : $order->get_billing_address_1(),
			'street2' => $has_shipping ? $order->get_shipping_address_2() : $order->get_billing_address_2(),
			'city'    => $has_shipping ? $order->get_shipping_city() : $order->get_billing_city(),
			'state'   => $has_shipping ? $order->get_shipping_state() : $order->get_billing_state(),
			'zip'     => $has_shipping ? $order->get_shipping_postcode() : $order->get_billing_postcode(),
			'country' => $has_shipping ? $order->get_shipping_country() : $order->get_billing_country(),
			// Direct report: UPS wasn't offered for an international
			// customer. Carriers like UPS need the recipient's phone (and
			// often email) for international shipments, and neither was sent.
			// Each number is read by its own address's country.
			'phone'   => $order->get_shipping_phone()
				? YeffoPrint_Phone_Number::for_label( $order->get_shipping_phone(), $has_shipping ? $order->get_shipping_country() : $order->get_billing_country() )
				: YeffoPrint_Phone_Number::for_label( $order->get_billing_phone(), $order->get_billing_country() ),
			'email'   => $order->get_billing_email(),
		];
	}

	/** @return \WC_Order|\WP_Error */
	private function validate_order( int $order_id ) {
		if ( ! function_exists( 'wc_get_order' ) ) {
			return new \WP_Error( 'yeffoprint_woocommerce_inactive', __( 'WooCommerce is not active.', 'yeffoprint-core' ), [ 'status' => 500 ] );
		}

		$order = wc_get_order( $order_id );
		if ( ! $order instanceof \WC_Order ) {
			return new \WP_Error( 'yeffoprint_order_not_found', __( 'That order could not be found.', 'yeffoprint-core' ), [ 'status' => 404 ] );
		}

		return $order;
	}
}
