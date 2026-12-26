<?php
/**
 * Admin REST endpoints for the new Customers screen — direct request:
 * "customer list/CRM... I want to be able to add notes to customers so
 * when I print their future orders I can refer to them."
 *
 * The customer list itself is built from WordPress user accounts
 * (`WP_User_Query`, every non-administrator user — administrator is
 * this store's only staff-capable role, since `admin_write` already
 * gates every route in `includes/rest/admin/` on `manage_options`), not
 * a new aggregate table: `wc_get_customer_order_count()`/
 * `wc_get_customer_total_spent()`/`wc_get_customer_last_order()` are
 * WooCommerce's own official, storage-backend-agnostic helpers for
 * exactly these numbers (`WC_Customer` under the hood), so there's
 * nothing to reimplement or keep in sync here.
 *
 * Deliberate scope limit: this only ever lists registered accounts. A
 * guest order (no account) still gets full note support — the note
 * itself is keyed by email (`YeffoPrint_Customer_Notes`), and the order
 * drawer surfaces/adds notes straight from `class-admin-order-controller.php`'s
 * own `customer_notes` field — but a guest who's never created an
 * account won't show up as a browsable row on this list screen. Staff
 * reach that person's notes via the order they're looking at instead.
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Admin_Customer_Controller {

	private const NAMESPACE = 'yeffoprint-core/v1';

	public function __construct() {
		add_action( 'rest_api_init', [ $this, 'register_routes' ] );
	}

	public function register_routes(): void {
		register_rest_route( self::NAMESPACE, '/admin/customers', [
			'methods'             => \WP_REST_Server::READABLE,
			'callback'            => [ $this, 'list_customers' ],
			'permission_callback' => [ 'YeffoPrint_Rest_Security', 'admin_write' ],
		] );

		register_rest_route( self::NAMESPACE, '/admin/customer/(?P<id>\d+)', [
			[
				'methods'             => \WP_REST_Server::READABLE,
				'callback'            => [ $this, 'get_customer' ],
				'permission_callback' => [ 'YeffoPrint_Rest_Security', 'admin_write' ],
			],
			[
				'methods'             => \WP_REST_Server::EDITABLE,
				'callback'            => [ $this, 'save_customer' ],
				'permission_callback' => [ 'YeffoPrint_Rest_Security', 'admin_write' ],
			],
		] );

		// "Your design is ready" email by hand (class-design-ready-notice.php).
		register_rest_route( self::NAMESPACE, '/admin/customer/(?P<id>\d+)/design-email', [
			'methods'             => \WP_REST_Server::CREATABLE,
			'callback'            => [ $this, 'send_design_email' ],
			'permission_callback' => [ 'YeffoPrint_Rest_Security', 'admin_write' ],
		] );

		register_rest_route( self::NAMESPACE, '/admin/customer/(?P<id>\d+)/password-reset', [
			'methods'             => \WP_REST_Server::CREATABLE,
			'callback'            => [ $this, 'send_password_reset' ],
			'permission_callback' => [ 'YeffoPrint_Rest_Security', 'admin_write' ],
		] );

		// Notes are keyed by email, not user id — the same endpoints
		// serve both this screen (which knows a user id and resolves it
		// to an email first) and the order drawer (which only ever has
		// the order's billing email, guest or not).
		register_rest_route( self::NAMESPACE, '/admin/customer-notes', [
			[
				'methods'             => \WP_REST_Server::READABLE,
				'callback'            => [ $this, 'get_notes' ],
				'permission_callback' => [ 'YeffoPrint_Rest_Security', 'admin_write' ],
			],
			[
				'methods'             => \WP_REST_Server::CREATABLE,
				'callback'            => [ $this, 'add_note' ],
				'permission_callback' => [ 'YeffoPrint_Rest_Security', 'admin_write' ],
			],
		] );

		register_rest_route( self::NAMESPACE, '/admin/customer-notes/(?P<id>\d+)', [
			'methods'             => \WP_REST_Server::DELETABLE,
			'callback'            => [ $this, 'delete_note' ],
			'permission_callback' => [ 'YeffoPrint_Rest_Security', 'admin_write' ],
		] );
	}

	public function list_customers( \WP_REST_Request $request ): \WP_REST_Response {
		$search   = trim( (string) $request->get_param( 'search' ) );
		$page     = max( 1, (int) $request->get_param( 'page' ) );
		$per_page = min( 100, max( 1, (int) ( $request->get_param( 'per_page' ) ?: 20 ) ) );

		$args = [
			'number'       => $per_page,
			'paged'        => $page,
			'orderby'      => 'display_name',
			'order'        => 'ASC',
			'role__not_in' => [ 'administrator' ],
			'fields'       => 'all',
		];

		if ( '' !== $search ) {
			$args['search']         = '*' . $search . '*';
			$args['search_columns'] = [ 'user_login', 'user_email', 'display_name' ];
		}

		$query = new \WP_User_Query( $args );
		$users = $query->get_results();

		return rest_ensure_response( [
			'customers'     => array_map( [ $this, 'summary_payload' ], $users ),
			'total'         => (int) $query->get_total(),
			'max_num_pages' => (int) ceil( $query->get_total() / $per_page ),
			'page'          => $page,
		] );
	}

	/** @return \WP_REST_Response|\WP_Error */
	public function get_customer( \WP_REST_Request $request ) {
		$user = get_userdata( (int) $request['id'] );
		if ( ! $user ) {
			return new \WP_Error( 'yeffoprint_customer_not_found', __( 'That customer could not be found.', 'yeffoprint-core' ), [ 'status' => 404 ] );
		}

		$orders = wc_get_orders( [
			'type' => 'shop_order',
			'customer_id' => $user->ID,
			'limit'       => 10,
			'orderby'     => 'date',
			'order'       => 'DESC',
		] );

		return rest_ensure_response( array_merge(
			$this->summary_payload( $user ),
			[
				'registered'    => $user->user_registered,
				'first_name'    => $user->first_name,
				'last_name'     => $user->last_name,
				'billing'       => $this->address_payload( $user->ID, 'billing' ),
				'shipping'      => $this->address_payload( $user->ID, 'shipping' ),
				'notes'         => YeffoPrint_Customer_Notes::get_notes( $user->user_email ),
				// How the order reader (Telegram, Email Orders, paste box) should read this customer's lists.
				'order_rules'   => YeffoPrint_Email_Order_Reader::rules( $user->ID ),
				// Customer designs: private templates only this customer sees.
				'designs'       => array_map( static function ( int $template_id ) use ( $user ): array {
					$owner = YeffoPrint_Customer_Template::owner( $template_id );
					return [
						'id'      => $template_id,
						'title'   => html_entity_decode( get_the_title( $template_id ), ENT_QUOTES, 'UTF-8' ),
						'status'  => get_post_status( $template_id ),
						'preview' => YeffoPrint_Customer_Template::preview_markup( $template_id ),
						'url'     => (string) get_permalink( $template_id ),
						'short_url' => YeffoPrint_Customer_Template::short_url( $template_id ),
						'emailed'   => YeffoPrint_Design_Ready_Notice::was_sent( $template_id, (int) $user->ID ),
						// Another account's design shared with this one: whose it is.
						'shared_from' => $owner && $owner !== (int) $user->ID ? YeffoPrint_Customer_Template::owner_summary( $template_id ) : null,
						'shared_with' => YeffoPrint_Customer_Template::shared_summaries( $template_id ),
					];
				}, YeffoPrint_Customer_Template::get_for_customer( $user->ID, false ) ),
				'recent_orders' => array_map( static function ( \WC_Order $order ): array {
					return [
						'id'           => $order->get_id(),
						'number'       => $order->get_order_number(),
						'date'         => $order->get_date_created() ? $order->get_date_created()->format( 'c' ) : null,
						'status'       => $order->get_status(),
						'status_label' => wc_get_order_status_name( $order->get_status() ),
						'total'        => (float) $order->get_total(),
					];
				}, $orders ),
			]
		) );
	}

	/**
	 * Edits a customer account (direct request: run the business from the
	 * dashboard without wp-admin): name, account email, and the saved
	 * billing/shipping addresses checkout fills in. Only fields sent are
	 * changed. Staff accounts can't be edited here.
	 *
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function save_customer( \WP_REST_Request $request ) {
		$user = get_userdata( (int) $request['id'] );
		if ( ! $user ) {
			return new \WP_Error( 'yeffoprint_customer_not_found', __( 'That customer could not be found.', 'yeffoprint-core' ), [ 'status' => 404 ] );
		}
		if ( user_can( $user, 'manage_options' ) ) {
			return new \WP_Error( 'yeffoprint_customer_is_staff', __( 'Staff accounts can’t be edited here.', 'yeffoprint-core' ), [ 'status' => 403 ] );
		}

		$params   = $request->get_json_params() ?: [];
		$customer = new \WC_Customer( $user->ID );

		if ( array_key_exists( 'email', $params ) ) {
			$email = sanitize_email( (string) $params['email'] );
			if ( ! is_email( $email ) ) {
				return new \WP_Error( 'yeffoprint_invalid_email', __( 'That email address doesn’t look right.', 'yeffoprint-core' ), [ 'status' => 400 ] );
			}
			$owner = email_exists( $email );
			if ( $owner && (int) $owner !== $user->ID ) {
				return new \WP_Error( 'yeffoprint_email_taken', __( 'Another account already uses that email.', 'yeffoprint-core' ), [ 'status' => 409 ] );
			}
			if ( class_exists( 'YeffoPrint_Customer_Notes' ) ) {
				YeffoPrint_Customer_Notes::rename_email( (string) $user->user_email, $email );
			}
			$customer->set_email( $email );
		}

		foreach ( [ 'first_name', 'last_name' ] as $field ) {
			if ( array_key_exists( $field, $params ) ) {
				$customer->{"set_{$field}"}( sanitize_text_field( (string) $params[ $field ] ) );
			}
		}

		foreach ( [ 'billing', 'shipping' ] as $type ) {
			if ( ! isset( $params[ $type ] ) || ! is_array( $params[ $type ] ) ) {
				continue;
			}
			foreach ( YeffoPrint_Admin_Order_Controller::address_fields( $type ) as $field ) {
				if ( ! array_key_exists( $field, $params[ $type ] ) ) {
					continue;
				}
				$value = 'email' === $field ? sanitize_email( (string) $params[ $type ][ $field ] ) : sanitize_text_field( (string) $params[ $type ][ $field ] );
				$customer->{"set_{$type}_{$field}"}( $value );
			}
		}

		if ( array_key_exists( 'order_rules', $params ) ) {
			YeffoPrint_Email_Order_Reader::save_rules( $user->ID, (string) $params['order_rules'] );
		}

		if ( array_key_exists( 'first_name', $params ) || array_key_exists( 'last_name', $params ) ) {
			$name = trim( $customer->get_first_name() . ' ' . $customer->get_last_name() );
			if ( '' !== $name ) {
				$customer->set_display_name( $name );
			}
		}

		$customer->save();

		return $this->get_customer( $request );
	}

	/**
	 * Emails the customer WordPress's own "reset your password" link —
	 * the same email the Lost password form sends.
	 *
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function send_design_email( \WP_REST_Request $request ) {
		$user = get_userdata( (int) $request['id'] );
		if ( ! $user ) {
			return new \WP_Error( 'yeffoprint_customer_not_found', __( 'That customer could not be found.', 'yeffoprint-core' ), [ 'status' => 404 ] );
		}
		$count = YeffoPrint_Design_Ready_Notice::send( $user->ID, true );
		if ( is_wp_error( $count ) ) {
			return $count;
		}
		if ( ! $count ) {
			return new \WP_Error( 'yeffoprint_design_email', __( 'They have no published designs with a label file yet.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}
		return rest_ensure_response( [ 'sent' => true, 'count' => $count, 'email' => $user->user_email ] );
	}

	public function send_password_reset( \WP_REST_Request $request ) {
		$user = get_userdata( (int) $request['id'] );
		if ( ! $user ) {
			return new \WP_Error( 'yeffoprint_customer_not_found', __( 'That customer could not be found.', 'yeffoprint-core' ), [ 'status' => 404 ] );
		}

		$result = retrieve_password( $user->user_login );
		if ( is_wp_error( $result ) ) {
			return $result;
		}

		return rest_ensure_response( [ 'sent' => true, 'email' => $user->user_email ] );
	}

	private function address_payload( int $user_id, string $type ): array {
		$customer = new \WC_Customer( $user_id );
		$out      = [];
		foreach ( YeffoPrint_Admin_Order_Controller::address_fields( $type ) as $field ) {
			$out[ $field ] = (string) $customer->{"get_{$type}_{$field}"}();
		}
		return $out;
	}

	private function summary_payload( \WP_User $user ): array {
		$last_order = wc_get_customer_last_order( $user->ID );

		return [
			'id'               => $user->ID,
			'name'             => $user->display_name,
			'email'            => $user->user_email,
			'order_count'      => wc_get_customer_order_count( $user->ID ),
			'total_spent'      => (float) wc_get_customer_total_spent( $user->ID ),
			'last_order_date'  => $last_order && $last_order->get_date_created() ? $last_order->get_date_created()->format( 'c' ) : null,
			'note_count'       => YeffoPrint_Customer_Notes::count_notes( $user->user_email ),
		];
	}

	public function get_notes( \WP_REST_Request $request ): \WP_REST_Response {
		$email = sanitize_email( (string) $request->get_param( 'email' ) );
		return rest_ensure_response( YeffoPrint_Customer_Notes::get_notes( $email ) );
	}

	/** @return \WP_REST_Response|\WP_Error */
	public function add_note( \WP_REST_Request $request ) {
		$params = $request->get_json_params() ?: [];
		$email  = sanitize_email( (string) ( $params['email'] ?? '' ) );
		$note   = sanitize_textarea_field( (string) ( $params['note'] ?? '' ) );

		$note_id = YeffoPrint_Customer_Notes::add_note( $email, $note, get_current_user_id() );
		if ( is_wp_error( $note_id ) ) {
			return $note_id;
		}

		return rest_ensure_response( YeffoPrint_Customer_Notes::get_notes( $email ) );
	}

	public function delete_note( \WP_REST_Request $request ): \WP_REST_Response {
		YeffoPrint_Customer_Notes::delete_note( (int) $request['id'] );
		return rest_ensure_response( [ 'deleted' => true ] );
	}
}
