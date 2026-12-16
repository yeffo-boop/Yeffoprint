<?php
/**
 * Print-ready art on an order (see woocommerce/class-order-print-art.php).
 *
 * - GET    /admin/order/{id}/print-art             art, the order's form labels (for matching), materials
 * - POST   /admin/order/{id}/print-art             { name, replace_form, new_upload, labels: [...] }
 * - DELETE /admin/order/{id}/print-art             remove it
 * - POST   /admin/order/{id}/print-art/{a1}/file   raw SVG body for one label
 * - GET    /admin/order/{id}/print-art/{a1}.svg    the label's file (?_wpnonce=, it's an image source)
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Admin_Print_Art_Controller {

	private const NAMESPACE = 'yeffoprint-core/v1';

	public function __construct() {
		add_action( 'rest_api_init', [ $this, 'register_routes' ] );
	}

	public function register_routes(): void {
		$admin = [ 'YeffoPrint_Rest_Security', 'admin_write' ];

		register_rest_route( self::NAMESPACE, '/admin/order/(?P<id>\d+)/print-art', [
			[
				'methods'             => \WP_REST_Server::READABLE,
				'callback'            => [ $this, 'get_art' ],
				'permission_callback' => $admin,
			],
			[
				'methods'             => \WP_REST_Server::CREATABLE,
				'callback'            => [ $this, 'save_art' ],
				'permission_callback' => $admin,
			],
			[
				'methods'             => \WP_REST_Server::DELETABLE,
				'callback'            => [ $this, 'delete_art' ],
				'permission_callback' => $admin,
			],
		] );
		register_rest_route( self::NAMESPACE, '/admin/order/(?P<id>\d+)/print-art/(?P<label>a\d{1,3})/file', [
			'methods'             => \WP_REST_Server::CREATABLE,
			'callback'            => [ $this, 'save_file' ],
			'permission_callback' => $admin,
		] );
		register_rest_route( self::NAMESPACE, '/admin/order/(?P<id>\d+)/print-art/(?P<label>a\d{1,3})\.svg', [
			'methods'             => \WP_REST_Server::READABLE,
			'callback'            => [ $this, 'serve_file' ],
			'permission_callback' => [ $this, 'can_view' ],
		] );
	}

	/** Same rule as admin_write, but the nonce may come as ?_wpnonce= (an <img> sends no header). */
	public function can_view( \WP_REST_Request $request ) {
		$nonce = (string) $request->get_param( '_wpnonce' );
		if ( $nonce && is_user_logged_in() && current_user_can( 'manage_options' ) && wp_verify_nonce( $nonce, 'wp_rest' ) ) {
			return true;
		}
		return YeffoPrint_Rest_Security::admin_write( $request );
	}

	public function get_art( \WP_REST_Request $request ) {
		$order = $this->order( $request );
		if ( is_wp_error( $order ) ) {
			return $order;
		}
		return rest_ensure_response( $this->payload( $order ) );
	}

	public function save_art( \WP_REST_Request $request ) {
		$order = $this->order( $request );
		if ( is_wp_error( $order ) ) {
			return $order;
		}
		$input = (array) $request->get_json_params();
		$saved = YeffoPrint_Order_Print_Art::save( $order, $input );
		if ( is_wp_error( $saved ) ) {
			return $saved;
		}
		if ( ! empty( $input['new_upload'] ) ) {
			$order->add_order_note( sprintf(
				/* translators: 1: file name, 2: label count */
				__( 'Print-ready art uploaded: %1$s (%2$d labels).', 'yeffoprint-core' ),
				$saved['name'],
				count( $saved['labels'] )
			) );
		}
		return rest_ensure_response( $this->payload( $order ) );
	}

	public function delete_art( \WP_REST_Request $request ) {
		$order = $this->order( $request );
		if ( is_wp_error( $order ) ) {
			return $order;
		}
		YeffoPrint_Order_Print_Art::delete( $order );
		return rest_ensure_response( $this->payload( $order ) );
	}

	public function save_file( \WP_REST_Request $request ) {
		$order = $this->order( $request );
		if ( is_wp_error( $order ) ) {
			return $order;
		}
		$saved = YeffoPrint_Order_Print_Art::save_file( $order, (string) $request['label'], (string) $request->get_body() );
		if ( is_wp_error( $saved ) ) {
			return $saved;
		}
		return rest_ensure_response( [ 'ok' => true ] );
	}

	public function serve_file( \WP_REST_Request $request ) {
		$order = $this->order( $request );
		if ( is_wp_error( $order ) ) {
			return $order;
		}
		$svg = YeffoPrint_Order_Print_Art::file_contents( $order, (string) $request['label'] );
		if ( null === $svg ) {
			return new \WP_Error( 'yeffoprint_art_missing', __( 'That label’s file isn’t on the server.', 'yeffoprint-core' ), [ 'status' => 404 ] );
		}
		nocache_headers();
		header( 'Content-Type: image/svg+xml; charset=utf-8' );
		// Opened on its own, the file still can't run anything.
		header( "Content-Security-Policy: default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:; sandbox" );
		header( 'X-Content-Type-Options: nosniff' );
		header( 'Content-Disposition: inline; filename="order-' . $order->get_order_number() . '-' . $request['label'] . '.svg"' );
		header( 'Content-Length: ' . strlen( $svg ) );
		echo $svg; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- sanitized SVG (YeffoPrint_Order_Print_Art::sanitize_svg) under a script-blocking CSP.
		exit;
	}

	private function payload( \WC_Order $order ): array {
		$form = [];
		foreach ( YeffoPrint_Order_Design_Sheet::sheet( $order, false )['labels'] as $label ) {
			$p      = $label['print'] ?? null;
			$form[] = [
				'key'       => $label['key'],
				'title'     => class_exists( 'YeffoPrint_Order_Remakes' ) ? YeffoPrint_Order_Remakes::label_title( $label ) : $label['name'],
				'name'      => $label['name'],
				'size'      => $label['size'],
				'material'  => $label['material'],
				'quantity'  => $label['quantity'],
				'width_in'  => $p['width_in'] ?? null,
				'height_in' => $p['height_in'] ?? null,
				'shape'     => $p['shape'] ?? '',
			];
		}
		return [
			'art'         => YeffoPrint_Order_Print_Art::to_array( $order ),
			'form_labels' => $form,
			'materials'   => $this->materials(),
			'order'       => [
				'id'       => $order->get_id(),
				'number'   => (string) $order->get_order_number(),
				'customer' => trim( $order->get_formatted_shipping_full_name() ) ?: ( trim( $order->get_formatted_billing_full_name() ) ?: $order->get_billing_email() ),
			],
		];
	}

	private function materials(): array {
		$ids = get_posts( [
			'post_type'      => 'yp_material',
			'post_status'    => 'publish',
			'posts_per_page' => 100,
			'orderby'        => 'title',
			'order'          => 'ASC',
			'fields'         => 'ids',
		] );
		$out = [];
		foreach ( $ids as $id ) {
			$title = trim( wp_strip_all_tags( get_the_title( $id ) ) );
			if ( '' !== $title && ! in_array( $title, $out, true ) ) {
				$out[] = $title;
			}
		}
		return $out;
	}

	private function order( \WP_REST_Request $request ) {
		$order = function_exists( 'wc_get_order' ) ? wc_get_order( (int) $request['id'] ) : null;
		if ( ! $order instanceof \WC_Order ) {
			return new \WP_Error( 'yeffoprint_order_not_found', __( 'That order could not be found.', 'yeffoprint-core' ), [ 'status' => 404 ] );
		}
		return $order;
	}
}
