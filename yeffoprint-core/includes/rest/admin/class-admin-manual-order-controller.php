<?php
/**
 * Admin REST endpoints for manually creating a WooCommerce order from
 * the admin app (docs/ARCHITECTURE.md — "Manual order creation") —
 * thin wrapper, same shape as every other admin/* controller: the real
 * work is YeffoPrint_Manual_Order_Creator::create(), this just parses
 * the request and formats the response.
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Admin_Manual_Order_Controller {

	private const NAMESPACE = 'yeffoprint-core/v1';

	public function __construct() {
		add_action( 'rest_api_init', [ $this, 'register_routes' ] );
	}

	public function register_routes(): void {
		register_rest_route( self::NAMESPACE, '/admin/manual-orders/customer-search', [
			'methods'             => \WP_REST_Server::READABLE,
			'callback'            => [ $this, 'search_customers' ],
			'permission_callback' => [ 'YeffoPrint_Rest_Security', 'admin_write' ],
		] );

		register_rest_route( self::NAMESPACE, '/admin/manual-orders', [
			'methods'             => \WP_REST_Server::CREATABLE,
			'callback'            => [ $this, 'create_order' ],
			'permission_callback' => [ 'YeffoPrint_Rest_Security', 'admin_write' ],
		] );

		// Direct request: "the ability to edit an order I made from my
		// dashboard before it's been paid? Like if a customer wants to add
		// something or I made a mistake." Both only work while the order
		// is still waiting on payment (YeffoPrint_Manual_Order_Creator::
		// is_editable()); the order keeps its pay link either way.
		register_rest_route( self::NAMESPACE, '/admin/manual-orders/(?P<id>\d+)', [
			'methods'             => \WP_REST_Server::EDITABLE,
			'callback'            => [ $this, 'update_order' ],
			'permission_callback' => [ 'YeffoPrint_Rest_Security', 'admin_write' ],
		] );

		register_rest_route( self::NAMESPACE, '/admin/manual-orders/(?P<id>\d+)/items', [
			'methods'             => \WP_REST_Server::CREATABLE,
			'callback'            => [ $this, 'add_items' ],
			'permission_callback' => [ 'YeffoPrint_Rest_Security', 'admin_write' ],
		] );

		// Custom Stickers has no public pricing-preview endpoint the way
		// Custom Design does (class-custom-order-controller.php's
		// /custom-orders/pricing-preview) — the storefront prices a
		// sticker live via the cart itself instead. This admin screen has
		// no cart to price against, so it gets its own small preview
		// wrapper around the same authoritative YeffoPrint_Sticker_Pricing::calculate().
		register_rest_route( self::NAMESPACE, '/admin/manual-orders/sticker-pricing-preview', [
			'methods'             => \WP_REST_Server::CREATABLE,
			'callback'            => [ $this, 'sticker_pricing_preview' ],
			'permission_callback' => [ 'YeffoPrint_Rest_Security', 'admin_write' ],
		] );

		// Same reasoning as sticker-pricing-preview above: the public
		// /custom-orders/pricing-preview endpoint reads the live session
		// cart's own combined_label_quantity() for its bulk-discount tier
		// (class-custom-order-controller.php::pricing_preview()), which
		// would silently pull in whatever's sitting in the *staff member's
		// own* cart here — the order's own labels are the tier pool
		// instead, same as YeffoPrint_Manual_Order_Creator::add_groups()
		// prices it.
		register_rest_route( self::NAMESPACE, '/admin/manual-orders/template-pricing-preview', [
			'methods'             => \WP_REST_Server::CREATABLE,
			'callback'            => [ $this, 'template_pricing_preview' ],
			'permission_callback' => [ 'YeffoPrint_Rest_Security', 'admin_write' ],
		] );

		// Direct request: "I need the ability to verify the shipping/billing
		// address... before finalizing." No order exists yet at this point
		// in the flow (unlike class-admin-shippo-controller.php's own
		// /admin/order/{id}/shippo/rates route, which reads an existing
		// order's saved address) — this takes the address straight from the
		// request instead. Shipping-method selection itself doesn't need a
		// route of its own — direct follow-up: "I don't need to rate shop
		// to add shipping, just use my default shipping options" — it
		// reads yeffoprintAdminApp.shippo.manualOrderShippingOptions
		// (Settings → Shipping), no API call.
		register_rest_route( self::NAMESPACE, '/admin/manual-orders/verify-address', [
			'methods'             => \WP_REST_Server::CREATABLE,
			'callback'            => [ $this, 'verify_address' ],
			'permission_callback' => [ 'YeffoPrint_Rest_Security', 'admin_write' ],
		] );

		// Direct request: "can it pull their existing address from their
		// profile if it has it filled out?" — fetched once, right when
		// staff pick an existing customer (not folded into search_customers()
		// above, which runs on every keystroke against up to 20 results at
		// once — this is one lookup for the one customer actually chosen).
		register_rest_route( self::NAMESPACE, '/admin/manual-orders/customer/(?P<id>\d+)/address', [
			'methods'             => \WP_REST_Server::READABLE,
			'callback'            => [ $this, 'customer_address' ],
			'permission_callback' => [ 'YeffoPrint_Rest_Security', 'admin_write' ],
		] );

		// Create Order's paste box (Jeff 2026-12-17): a customer's message
		// pasted in is read like a forwarded order email, and the form is
		// filled from the result. Nothing is stored.
		register_rest_route( self::NAMESPACE, '/admin/manual-orders/read-text', [
			'methods'             => \WP_REST_Server::CREATABLE,
			'callback'            => [ $this, 'read_text' ],
			'permission_callback' => [ 'YeffoPrint_Rest_Security', 'admin_write' ],
			'args'                => [
				'text'        => [ 'type' => 'string', 'required' => true ],
				'customer_id' => [ 'type' => 'integer', 'default' => 0 ],
			],
		] );
	}

	/**
	 * Reads a pasted customer message with the Email Orders reader
	 * (YeffoPrint_Email_Order_Reader::read()). The picked customer's email
	 * stands in as the sender, so their own designs and last custom design
	 * are used. Returns the same shape as an Email Orders record
	 * (YeffoPrint_Email_Orders::format()), with id 0 and source "paste".
	 *
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function read_text( \WP_REST_Request $request ) {
		$text = trim( sanitize_textarea_field( (string) $request->get_param( 'text' ) ) );
		if ( '' === $text ) {
			return new \WP_Error( 'yeffoprint_empty_text', 'Paste the customer’s message first.', [ 'status' => 400 ] );
		}
		if ( mb_strlen( $text ) > 20000 ) {
			return new \WP_Error( 'yeffoprint_text_too_long', 'That message is too long. Paste just the order part.', [ 'status' => 400 ] );
		}

		$customer = get_userdata( (int) $request->get_param( 'customer_id' ) );

		try {
			$result = YeffoPrint_Email_Order_Reader::read( [
				'from_email' => $customer ? (string) $customer->user_email : '',
				'from_name'  => $customer ? (string) $customer->display_name : '',
				'subject'    => 'Pasted into Create Order',
				'date'       => current_time( 'mysql' ),
				'text'       => $text,
				'earlier'    => '',
			] );
		} catch ( \RuntimeException $e ) {
			return new \WP_Error( 'yeffoprint_read_failed', str_replace( 'this email', 'this message', $e->getMessage() ), [ 'status' => 400 ] );
		}

		$email = (string) ( $result['customer']['email'] ?? '' );
		$user  = '' !== $email ? get_user_by( 'email', $email ) : false;

		return rest_ensure_response( [
			'id'            => 0,
			'source'        => 'paste',
			'subject'       => 'Your pasted message',
			'forwarded_by'  => '',
			'state'         => 'ready',
			'text'          => $text,
			'result'        => $result,
			'customer_user' => $user ? [ 'id' => $user->ID, 'display_name' => $user->display_name, 'email' => $user->user_email ] : null,
		] );
	}

	/** @return \WP_REST_Response */
	public function search_customers( \WP_REST_Request $request ) {
		$term = trim( (string) $request->get_param( 'q' ) );
		if ( '' === $term ) {
			return rest_ensure_response( [] );
		}

		$users = get_users( [
			'search'         => '*' . esc_attr( $term ) . '*',
			'search_columns' => [ 'user_login', 'user_email', 'display_name' ],
			'number'         => 20,
			'fields'         => [ 'ID', 'display_name', 'user_email' ],
		] );

		return rest_ensure_response( array_map( static function ( $user ) {
			return [
				'id'           => (int) $user->ID,
				'display_name' => $user->display_name,
				'email'        => $user->user_email,
			];
		}, $users ) );
	}

	/** @return \WP_REST_Response|\WP_Error */
	public function create_order( \WP_REST_Request $request ) {
		$params = $request->get_json_params() ?: [];

		$result = YeffoPrint_Manual_Order_Creator::create( $params );
		if ( is_wp_error( $result ) ) {
			return $result;
		}

		$order = $result['order'];

		return rest_ensure_response( [
			'success'         => true,
			'order_id'        => $order->get_id(),
			// $order->get_edit_order_url() rather than a hand-built
			// post.php?post=…&action=edit link — resolves correctly
			// whether this store is on classic post-based orders or HPOS.
			'order_edit_url'  => $order->get_edit_order_url(),
			// Direct request: a way to hand the customer a working payment
			// link right from this screen instead of finding it on the
			// order screen afterward (or via the "email the customer their
			// order details" checkbox's own invoice email, which already
			// includes this same URL — see class-manual-order-creator.php's
			// own docblock on that). needs_payment() is false for an order
			// this call itself already completed payment on some other way
			// (shouldn't happen here, defensive only) — get_checkout_payment_url()
			// still returns a URL either way, so no extra branching needed.
			'payment_url'     => $order->get_checkout_payment_url(),
			// Direct request: "customers order custom design items mixed
			// with template items... order them at the same time" — this
			// order can now carry more than one proof-approval shell (one
			// per item type present, when "Requires proof approval" is
			// checked), so this is a list rather than the single
			// custom_order_id/custom_order_approval_url pair returned
			// before that request.
			'custom_orders'   => array_map( static function ( array $custom_order ) {
				return [
					'id'           => $custom_order['id'],
					'order_type'   => $custom_order['order_type'],
					'approval_url' => yeffoprint_core_proof_approval_url( $custom_order['id'] ),
				];
			}, $result['custom_orders'] ),
		] );
	}

	/** @return \WP_REST_Response|\WP_Error */
	public function update_order( \WP_REST_Request $request ) {
		$order = $this->existing_order( (int) $request['id'] );
		if ( is_wp_error( $order ) ) {
			return $order;
		}

		$result = YeffoPrint_Manual_Order_Creator::update_unpaid( $order, $request->get_json_params() ?: [] );
		if ( is_wp_error( $result ) ) {
			return $result;
		}

		return rest_ensure_response( $this->edited_payload( $result, [] ) );
	}

	/** @return \WP_REST_Response|\WP_Error */
	public function add_items( \WP_REST_Request $request ) {
		$order = $this->existing_order( (int) $request['id'] );
		if ( is_wp_error( $order ) ) {
			return $order;
		}

		$result = YeffoPrint_Manual_Order_Creator::add_items( $order, $request->get_json_params() ?: [] );
		if ( is_wp_error( $result ) ) {
			return $result;
		}

		return rest_ensure_response( $this->edited_payload( $result['order'], $result['custom_orders'] ) );
	}

	/** @return \WC_Order|\WP_Error */
	private function existing_order( int $order_id ) {
		$order = function_exists( 'wc_get_order' ) ? wc_get_order( $order_id ) : false;
		if ( ! $order instanceof \WC_Order ) {
			return new \WP_Error( 'yeffoprint_order_not_found', __( 'That order could not be found.', 'yeffoprint-core' ), [ 'status' => 404 ] );
		}

		return $order;
	}

	/** Same shape create_order() returns, so the screen can reuse its "done" message and pay link. */
	private function edited_payload( \WC_Order $order, array $custom_orders ): array {
		return [
			'success'       => true,
			'order_id'      => $order->get_id(),
			'total'         => (float) $order->get_total(),
			'payment_url'   => $order->get_checkout_payment_url(),
			'custom_orders' => array_map( static function ( array $custom_order ) {
				return [
					'id'           => $custom_order['id'],
					'order_type'   => $custom_order['order_type'],
					'approval_url' => yeffoprint_core_proof_approval_url( $custom_order['id'] ),
				];
			}, $custom_orders ),
		];
	}

	/** @return \WP_REST_Response|\WP_Error */
	public function sticker_pricing_preview( \WP_REST_Request $request ) {
		$params = $request->get_json_params() ?: [];

		// Several stickers on one order: each priced on the order's
		// combined sticker quantity, same pool add_sticker_row() uses.
		if ( isset( $params['stickers'] ) && is_array( $params['stickers'] ) ) {
			$stickers      = array_values( array_filter( $params['stickers'], 'is_array' ) );
			// Plus stickers already on the order when adding items to it.
			$tier_quantity = YeffoPrint_Manual_Order_Creator::preview_existing_quantities( absint( $params['order_id'] ?? 0 ) )['stickers'];
			foreach ( $stickers as $sticker ) {
				$tier_quantity += max( 1, absint( $sticker['quantity'] ?? 1 ) );
			}

			$items = [];
			$total = 0.0;
			foreach ( $stickers as $sticker ) {
				$pricing = YeffoPrint_Sticker_Pricing::calculate(
					absint( $sticker['size_id'] ?? 0 ),
					(float) ( $sticker['custom_width_in'] ?? 0 ),
					(float) ( $sticker['custom_height_in'] ?? 0 ),
					absint( $sticker['material_id'] ?? 0 ),
					sanitize_key( (string) ( $sticker['sticker_type'] ?? '' ) ),
					sanitize_key( (string) ( $sticker['shape'] ?? '' ) ),
					max( 1, absint( $sticker['quantity'] ?? 1 ) ),
					$tier_quantity
				);
				if ( is_wp_error( $pricing ) ) {
					$items[] = [ 'error' => $pricing->get_error_message() ];
					continue;
				}
				$items[] = [ 'total' => $pricing['total'] ];
				$total  += $pricing['total'];
			}

			return rest_ensure_response( [ 'items' => $items, 'total' => round( $total, 2 ) ] );
		}

		$pricing = YeffoPrint_Sticker_Pricing::calculate(
			absint( $params['size_id'] ?? 0 ),
			(float) ( $params['custom_width_in'] ?? 0 ),
			(float) ( $params['custom_height_in'] ?? 0 ),
			absint( $params['material_id'] ?? 0 ),
			sanitize_key( (string) ( $params['sticker_type'] ?? '' ) ),
			sanitize_key( (string) ( $params['shape'] ?? '' ) ),
			max( 1, absint( $params['quantity'] ?? 1 ) )
		);

		if ( is_wp_error( $pricing ) ) {
			return $pricing;
		}

		return rest_ensure_response( $pricing );
	}

	/** @return \WP_REST_Response */
	public function template_pricing_preview( \WP_REST_Request $request ) {
		$params      = $request->get_json_params() ?: [];
		$size_id     = absint( $params['size_id'] ?? 0 );
		$material_id = absint( $params['material_id'] ?? 0 );
		$quantity    = max( 1, absint( $params['quantity'] ?? 1 ) );

		// Same pool the order itself uses: this template's labels, the
		// order's Custom Design labels (other_labels, from
		// the form) and labels already on the order when adding
		// items to it.
		$existing      = YeffoPrint_Manual_Order_Creator::preview_existing_quantities( absint( $params['order_id'] ?? 0 ) );
		$tier_quantity = $quantity + absint( $params['other_labels'] ?? 0 ) + $existing['labels'];

		$pricing = YeffoPrint_Pricing_Rule::calculate(
			$this->record_adjustment( 'yp_material', $material_id ),
			$this->record_adjustment( 'yp_size', $size_id ),
			$quantity,
			$tier_quantity
		);

		return rest_ensure_response( $pricing );
	}

	/** Same lookup class-cart-pricing.php's own adjustment() and class-custom-order-controller.php's own record_adjustment() already use — a size/material's PRICE_ADJUSTMENT meta, verified against the given post type first. */
	private function record_adjustment( string $post_type, int $post_id ): float {
		if ( ! $post_id ) {
			return 0.0;
		}

		$post = get_post( $post_id );
		if ( ! $post || $post_type !== $post->post_type ) {
			return 0.0;
		}

		return (float) get_post_meta( $post_id, YeffoPrint_Commerce_Record_Meta::PRICE_ADJUSTMENT, true );
	}

	/** @return \WP_REST_Response|\WP_Error */
	public function verify_address( \WP_REST_Request $request ) {
		$client = $this->shippo_client();
		if ( is_wp_error( $client ) ) {
			return $client;
		}

		$params  = $request->get_json_params() ?: [];
		$address = $this->address_to_shippo( is_array( $params['address'] ?? null ) ? $params['address'] : [] );

		if ( '' === trim( $address['street1'] ) || '' === trim( $address['zip'] ) ) {
			return new \WP_Error( 'yeffoprint_shippo_incomplete_address', __( 'Enter a complete street address and ZIP/postal code before verifying.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}

		$result = $client->validate_address( $address );
		if ( is_wp_error( $result ) ) {
			return $result;
		}

		return rest_ensure_response( $result );
	}

	/** @return \WP_REST_Response|\WP_Error */
	public function customer_address( \WP_REST_Request $request ) {
		$user_id = absint( $request['id'] );
		$user    = get_user_by( 'id', $user_id );
		if ( ! $user ) {
			return new \WP_Error( 'yeffoprint_invalid_customer', __( 'That customer could not be found.', 'yeffoprint-core' ), [ 'status' => 404 ] );
		}

		$customer = new \WC_Customer( $user_id );

		return rest_ensure_response( [
			'shipping' => $this->customer_half_address( $customer, 'shipping' ),
			'billing'  => $this->customer_half_address( $customer, 'billing' ),
		] );
	}

	/** One half (shipping or billing) of a WC_Customer's saved address, in this screen's own form shape — null when that half has no street address on file at all, so the caller can tell "nothing saved" from "saved, just blank fields." */
	private function customer_half_address( \WC_Customer $customer, string $type ): ?array {
		$getter = static fn( string $field ) => $customer->{"get_{$type}_{$field}"}();

		if ( '' === trim( (string) $getter( 'address_1' ) ) ) {
			return null;
		}

		return [
			'first_name' => (string) $getter( 'first_name' ),
			'last_name'  => (string) $getter( 'last_name' ),
			'address_1'  => (string) $getter( 'address_1' ),
			'address_2'  => (string) $getter( 'address_2' ),
			'city'       => (string) $getter( 'city' ),
			'state'      => (string) $getter( 'state' ),
			'postcode'   => (string) $getter( 'postcode' ),
			'country'    => (string) $getter( 'country' ),
			'phone'      => (string) $getter( 'phone' ),
		];
	}

	/** Same shape as class-admin-shippo-controller.php's own client() — a token check first, so a missing Shippo token reads as one clear message instead of an API-call failure. @return YeffoPrint_Shippo_Client|\WP_Error */
	private function shippo_client() {
		if ( ! YeffoPrint_Shippo_Settings::is_configured() ) {
			return new \WP_Error( 'yeffoprint_shippo_not_configured', __( 'Add a Shippo API token in Settings → Shipping first.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}

		return new YeffoPrint_Shippo_Client( YeffoPrint_Shippo_Settings::get_api_key() );
	}

	/** Maps this screen's address form shape (first_name/last_name/address_1/address_2/postcode/…, same field names WC_Order's own setters use) to Shippo's address_to shape (name/street1/street2/zip/…) — same mapping class-admin-shippo-controller.php's own address_to() does starting from a WC_Order instead of a raw form. */
	private function address_to_shippo( array $address ): array {
		$name = trim( sanitize_text_field( (string) ( $address['first_name'] ?? '' ) ) . ' ' . sanitize_text_field( (string) ( $address['last_name'] ?? '' ) ) );

		return [
			'name'    => $name,
			'street1' => sanitize_text_field( (string) ( $address['address_1'] ?? '' ) ),
			'street2' => sanitize_text_field( (string) ( $address['address_2'] ?? '' ) ),
			'city'    => sanitize_text_field( (string) ( $address['city'] ?? '' ) ),
			'state'   => sanitize_text_field( (string) ( $address['state'] ?? '' ) ),
			'zip'     => sanitize_text_field( (string) ( $address['postcode'] ?? '' ) ),
			'country' => strtoupper( sanitize_text_field( (string) ( $address['country'] ?? '' ) ) ),
			'phone'   => sanitize_text_field( (string) ( $address['phone'] ?? '' ) ),
		];
	}
}
