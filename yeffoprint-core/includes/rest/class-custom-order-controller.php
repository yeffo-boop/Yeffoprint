<?php
/**
 * The Fully Custom Design flow's two endpoints (PROJECT_SPEC §13):
 * uploading inspiration files, and submitting the request itself
 * (which creates the CustomOrder record and adds the $25 design fee
 * to the cart — the customer then pays it through the normal
 * WooCommerce checkout, same as any other cart item).
 *
 * No customer name field here — checkout already collects billing
 * details; the CustomOrder record picks those up from its linked order
 * once payment completes (class-custom-order-payment.php). A signed-out
 * shopper does give an email (direct request: "add an email field to
 * the custom label order form so we can capture it if they're not
 * logged in ... that way the abandoned cart feature works") — it
 * prefills the checkout email and starts abandoned cart tracking, since
 * most shoppers who leave never type one at checkout.
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Custom_Order_Controller {

	private const NAMESPACE = 'yeffoprint-core/v1';

	// Unauthenticated, multi-file, 10MB-per-file uploads are exactly the
	// kind of endpoint abuse tries first — this caps how many upload
	// requests one IP can make in a window, independent of
	// YeffoPrint_Secure_Upload's per-request file count/size limits.
	private const UPLOAD_RATE_LIMIT_WINDOW  = 600; // 10 minutes
	private const UPLOAD_RATE_LIMIT_MAX     = 40; // Sticker Designer sends two per sticker (the art, then its preview).

	// Label Designer only — sane bounds on a customer-entered label size,
	// same "never trust the client" reasoning as everything else in this
	// controller. A few mm (nothing meaningfully printable smaller) to a
	// few hundred mm (past which this stops being a "label" in any normal
	// sense) — matched by the same bounds enforced client-side.
	private const CANVAS_MIN_DIMENSION_MM = 5.0;
	private const CANVAS_MAX_DIMENSION_MM = 500.0;

	// Label Designer only — the Fabric.js canvas JSON, kept only so a
	// design can be reopened later; nothing downstream depends on it, so
	// a generous but bounded cap is enough to stop abuse without needing
	// to actually parse/validate its internal shape.
	private const CANVAS_DESIGN_JSON_MAX_BYTES = 200000;

	public function __construct() {
		add_action( 'rest_api_init', [ $this, 'register_routes' ] );
	}

	public function register_routes(): void {
		register_rest_route( self::NAMESPACE, '/custom-orders/uploads', [
			'methods'             => \WP_REST_Server::CREATABLE,
			'callback'            => [ $this, 'upload' ],
			'permission_callback' => [ 'YeffoPrint_Rest_Security', 'guest_or_nonced_write' ],
		] );

		register_rest_route( self::NAMESPACE, '/custom-orders', [
			'methods'             => \WP_REST_Server::CREATABLE,
			'callback'            => [ $this, 'submit' ],
			'permission_callback' => [ 'YeffoPrint_Rest_Security', 'guest_or_nonced_write' ],
		] );

		register_rest_route( self::NAMESPACE, '/custom-orders/options', [
			'methods'             => \WP_REST_Server::READABLE,
			'callback'            => [ $this, 'options' ],
			'permission_callback' => '__return_true',
		] );

		// Reorder (V2): pre-fills a fresh Custom Design form from a past
		// request's own details. Unlike Template Reorder (which restores
		// into the configurator via a public-ish, session-scoped cart/
		// order lookup), a CustomOrder is always private customer data —
		// there's no guest path here, only the request's own customer.
		register_rest_route( self::NAMESPACE, '/custom-orders/(?P<id>\d+)', [
			'methods'             => \WP_REST_Server::READABLE,
			'callback'            => [ $this, 'get_custom_order' ],
			'permission_callback' => [ $this, 'check_ownership' ],
		] );

		// A literal-string path — never collides with the /(?P<id>\d+)
		// route above, since "eligible-reorders" can never match \d+.
		// Direct request: reorder a past design without the $25 fee, once
		// it's actually finished (YeffoPrint_Custom_Order_Meta::
		// is_eligible_for_fee_free_reorder()) — this is what the Custom
		// Design form's "Reorder a past design" picker lists.
		register_rest_route( self::NAMESPACE, '/custom-orders/eligible-reorders', [
			'methods'             => \WP_REST_Server::READABLE,
			'callback'            => [ $this, 'eligible_reorders' ],
			'permission_callback' => static function () {
				return is_user_logged_in();
			},
		] );

		// Batch-aware pricing preview — direct request (batching). Can't
		// reuse /pricing/calculate as-is: that endpoint prices one
		// size/material/quantity against the cart's own existing
		// quantity, but a not-yet-submitted batch's rows need to count
		// toward *each other's* shared bulk-discount tier too, or the
		// preview would understate the real total once submitted.
		register_rest_route( self::NAMESPACE, '/custom-orders/pricing-preview', [
			'methods'             => \WP_REST_Server::CREATABLE,
			'callback'            => [ $this, 'pricing_preview' ],
			'permission_callback' => '__return_true',
		] );
	}

	public function check_ownership( \WP_REST_Request $request ) {
		if ( ! is_user_logged_in() ) {
			return false;
		}

		$post = get_post( absint( $request->get_param( 'id' ) ) );
		if ( ! $post || 'yp_custom_order' !== $post->post_type ) {
			return new \WP_Error( 'yeffoprint_custom_order_not_found', __( 'That custom design request was not found.', 'yeffoprint-core' ), [ 'status' => 404 ] );
		}

		$customer_id = (int) get_post_meta( $post->ID, YeffoPrint_Custom_Order_Meta::CUSTOMER_ID, true );
		return $customer_id && $customer_id === get_current_user_id();
	}

	public function get_custom_order( \WP_REST_Request $request ) {
		$id = absint( $request->get_param( 'id' ) );

		$uploads = array_map( 'absint', (array) get_post_meta( $id, YeffoPrint_Custom_Order_Meta::INSPIRATION_UPLOADS, true ) );
		$upload_data = [];
		foreach ( $uploads as $attachment_id ) {
			$url = wp_get_attachment_url( $attachment_id );
			if ( $url ) {
				$upload_data[] = [
					'id'   => $attachment_id,
					'name' => get_the_title( $attachment_id ) ?: basename( $url ),
				];
			}
		}

		$order_type = YeffoPrint_Custom_Order_Meta::get_order_type( $id );

		$artwork_ids  = array_map( 'absint', (array) get_post_meta( $id, YeffoPrint_Custom_Order_Meta::ARTWORK_UPLOADS, true ) );
		$artwork_data = [];
		foreach ( $artwork_ids as $attachment_id ) {
			$url = wp_get_attachment_url( $attachment_id );
			if ( $url ) {
				$artwork_data[] = [
					'id'   => $attachment_id,
					'name' => get_the_title( $attachment_id ) ?: basename( $url ),
					// The Sticker Designer reloads the art into its preview on reorder.
					'url'  => $url,
					'mime' => (string) get_post_mime_type( $attachment_id ),
				];
			}
		}

		$canvas_json = (string) get_post_meta( $id, YeffoPrint_Custom_Order_Meta::CANVAS_DESIGN_JSON, true );

		return rest_ensure_response( [
			// Direct report: reordering a past design that had more than
			// one label row (different compound/strength combos) only
			// ever brought back the first row — size_id/material_id/
			// quantity/compound_strength below are that same single row,
			// kept for whatever else in this response's own shape still
			// expects them, but `batch` is the real, complete answer:
			// every row this order actually had, via the same shared
			// reader the admin editor already uses for the same purpose
			// (falls back to a single row built from the fields below for
			// any order submitted before batching existed, which never
			// wrote a BATCH row at all).
			'order_type'        => $order_type,
			'size_id'           => (int) get_post_meta( $id, YeffoPrint_Custom_Order_Meta::SIZE_ID, true ),
			'material_id'       => (int) get_post_meta( $id, YeffoPrint_Custom_Order_Meta::MATERIAL_ID, true ),
			'quantity'          => (int) get_post_meta( $id, YeffoPrint_Custom_Order_Meta::QUANTITY, true ),
			'compound_strength' => (string) get_post_meta( $id, YeffoPrint_Custom_Order_Meta::COMPOUND_STRENGTH, true ),
			'batch'             => YeffoPrint_Custom_Order_Meta::batch_rows_with_files( $id ),
			'brand_name'        => (string) get_post_meta( $id, YeffoPrint_Custom_Order_Meta::BRAND_NAME, true ),
			'style_notes'       => (string) get_post_meta( $id, YeffoPrint_Custom_Order_Meta::STYLE_NOTES, true ),
			'instructions'      => (string) get_post_meta( $id, YeffoPrint_Custom_Order_Meta::INSTRUCTIONS, true ),
			'uploads'           => $upload_data,
			// Sticker reorder + Label Designer reopen (same GET, gated by
			// order_type / canvas presence on the client).
			'sticker_type'      => (string) get_post_meta( $id, YeffoPrint_Custom_Order_Meta::STICKER_TYPE, true ),
			'shape'             => (string) get_post_meta( $id, YeffoPrint_Custom_Order_Meta::SHAPE, true ),
			'custom_width_in'   => (float) get_post_meta( $id, YeffoPrint_Custom_Order_Meta::CUSTOM_WIDTH_IN, true ),
			'custom_height_in'  => (float) get_post_meta( $id, YeffoPrint_Custom_Order_Meta::CUSTOM_HEIGHT_IN, true ),
			'artwork'           => $artwork_data,
			'sticker_design'    => json_decode( (string) get_post_meta( $id, YeffoPrint_Custom_Order_Meta::STICKER_DESIGN, true ), true ) ?: null,
			'canvas_design'     => $canvas_json,
			'canvas_width_mm'   => (float) get_post_meta( $id, YeffoPrint_Custom_Order_Meta::CANVAS_WIDTH_MM, true ),
			'canvas_height_mm'  => (float) get_post_meta( $id, YeffoPrint_Custom_Order_Meta::CANVAS_HEIGHT_MM, true ),
			'has_canvas'        => '' !== $canvas_json,
		] );
	}

	/**
	 * Labels outside this batch that share its bulk tier. A shopper:
	 * whatever's in their cart. The admin app's Create Order
	 * (manual_order set, staff only): never the staff member's own cart,
	 * just the order's Template labels (other_labels) plus
	 * labels already on the order when adding items to it
	 * (order_id), the same pool
	 * YeffoPrint_Manual_Order_Creator::add_groups() prices against.
	 */
	private function preview_other_labels( \WP_REST_Request $request ): int {
		if ( $request->get_param( 'manual_order' ) && current_user_can( 'manage_options' ) ) {
			$existing = YeffoPrint_Manual_Order_Creator::preview_existing_quantities( absint( $request->get_param( 'order_id' ) ) );
			return absint( $request->get_param( 'other_labels' ) ) + $existing['labels'];
		}

		return YeffoPrint_Cart_Pricing::combined_label_quantity();
	}

	/** Every one of the current customer's past custom label orders eligible to reorder without the design fee — the "Reorder a past design" picker's own data source. */
	public function eligible_reorders(): \WP_REST_Response {
		$customer_id = get_current_user_id();

		$posts = get_posts( [
			'post_type'      => 'yp_custom_order',
			'post_status'    => 'publish',
			'posts_per_page' => -1,
			'meta_query'     => [ // phpcs:ignore WordPress.DB.SlowDBQuery.slow_db_query_meta_query
				[
					'key'   => YeffoPrint_Custom_Order_Meta::CUSTOMER_ID,
					'value' => $customer_id,
				],
			],
			'orderby'        => 'date',
			'order'          => 'DESC',
		] );

		$eligible = [];
		foreach ( $posts as $post ) {
			if ( ! YeffoPrint_Custom_Order_Meta::is_eligible_for_fee_free_reorder( $post->ID, $customer_id ) ) {
				continue;
			}

			$status = (string) get_post_meta( $post->ID, YeffoPrint_Custom_Order_Meta::STATUS, true );

			$eligible[] = [
				'id'           => $post->ID,
				'brand_name'   => (string) get_post_meta( $post->ID, YeffoPrint_Custom_Order_Meta::BRAND_NAME, true ),
				'status_label' => YeffoPrint_Custom_Order_Meta::get_status_label( $status ),
				'date'         => get_the_date( 'Y-m-d', $post ),
			];
		}

		return rest_ensure_response( $eligible );
	}

	public function pricing_preview( \WP_REST_Request $request ) {
		if ( function_exists( 'wc_load_cart' ) ) {
			wc_load_cart(); // So the shared tier quantity below reflects this session's actual cart, not an empty/uninitialized one.
		}

		$mode = $this->parse_mode( $request );

		// Same Label Designer detection as submit() — see that method's
		// own comment for why width_mm/height_mm presence (not mode) is
		// the marker.
		$request_width_mm  = (float) $request->get_param( 'width_mm' );
		$request_height_mm = (float) $request->get_param( 'height_mm' );
		$is_canvas_submission = $request_width_mm > 0 && $request_height_mm > 0;

		$batch = $is_canvas_submission
			? $this->validate_canvas_row( $request_width_mm, $request_height_mm, $request )
			: $this->validate_batch_rows( $request->get_param( 'batch' ), false );

		if ( is_wp_error( $batch ) ) {
			return $batch;
		}

		// Every row in a not-yet-submitted batch counts toward the same
		// shared bulk-discount tier as each other, same as they will once
		// actually added to the cart as separate labels items (class-
		// cart-pricing.php's apply_price()) — otherwise this preview
		// would understate the real total.
		$tier_quantity = array_sum( array_column( $batch, 'quantity' ) ) + $this->preview_other_labels( $request );

		$rows       = [];
		$nudge_rows = [];
		$subtotal   = 0.0;

		foreach ( $batch as $row ) {
			$material_adjustment = $this->record_adjustment( 'yp_material', $row['material_id'] );

			if ( ! empty( $row['width_mm'] ) && ! empty( $row['height_mm'] ) ) {
				$base_price_override = YeffoPrint_Pricing_Rule::dynamic_base_price( $row['width_mm'], $row['height_mm'] );
				$breakdown            = YeffoPrint_Pricing_Rule::calculate( $material_adjustment, 0.0, $row['quantity'], $tier_quantity, $base_price_override );
			} else {
				$size_adjustment = $this->record_adjustment( 'yp_size', $row['size_id'] );
				$breakdown       = YeffoPrint_Pricing_Rule::calculate( $material_adjustment, $size_adjustment, $row['quantity'], $tier_quantity );
			}

			$rows[]       = $breakdown;
			$nudge_rows[] = [
				'material_adjustment' => (float) $breakdown['material_adjustment'],
				'size_adjustment'     => (float) $breakdown['size_adjustment'],
				'quantity'            => (int) $row['quantity'],
				'base_price_override' => (float) $breakdown['base_unit_price'],
			];
			$subtotal += $breakdown['unit_price_after_discount'] * $row['quantity'];
		}

		// Skipped for 'own_design' and 'reorder' — see YeffoPrint_Custom_Order_Meta::is_fee_skipped().
		$design_fee = 'new_design' === $mode ? YeffoPrint_Pricing_Rule::get_custom_design_fee() : 0.0;

		return rest_ensure_response( [
			'rows'            => $rows,
			'design_fee'      => $design_fee,
			'labels_subtotal' => round( $subtotal, 2 ),
			'total'           => round( $subtotal + $design_fee, 2 ),
			// "Add 150 more labels and every label drops to $0.20" (class-tier-nudge.php).
			'next_tier'       => YeffoPrint_Tier_Nudge::offer( $nudge_rows, $tier_quantity ),
		] );
	}

	public function upload( \WP_REST_Request $request ) {
		$rate_limited = $this->check_upload_rate_limit();
		if ( is_wp_error( $rate_limited ) ) {
			return $rate_limited;
		}

		$files = $request->get_file_params();

		if ( empty( $files ) ) {
			return new \WP_Error( 'yeffoprint_no_files', __( 'No files were received.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}

		// Normalize a single multi-file <input name="files[]"> field
		// (PHP's $_FILES shape for that is arrays-of-arrays) into a flat
		// list of single-file arrays.
		$flat = [];
		foreach ( $files as $field ) {
			if ( is_array( $field['name'] ?? null ) ) {
				foreach ( $field['name'] as $i => $name ) {
					$flat[] = [
						'name'     => $name,
						'type'     => $field['type'][ $i ],
						'tmp_name' => $field['tmp_name'][ $i ],
						'error'    => $field['error'][ $i ],
						'size'     => $field['size'][ $i ],
					];
				}
			} else {
				$flat[] = $field;
			}
		}

		if ( count( $flat ) > YeffoPrint_Secure_Upload::MAX_FILES ) {
			return new \WP_Error(
				'yeffoprint_too_many_files',
				sprintf(
					/* translators: %d: max file count */
					__( 'Please attach %d files or fewer at a time.', 'yeffoprint-core' ),
					YeffoPrint_Secure_Upload::MAX_FILES
				),
				[ 'status' => 400 ]
			);
		}

		$results = [];
		foreach ( $flat as $file ) {
			$result = YeffoPrint_Secure_Upload::handle( $file );

			if ( is_wp_error( $result ) ) {
				$results[] = [ 'name' => $file['name'], 'success' => false, 'message' => $result->get_error_message() ];
			} else {
				$results[] = [
					'name'    => $file['name'],
					'success' => true,
					'id'      => $result,
					'url'     => wp_get_attachment_url( $result ),
				];
			}
		}

		return rest_ensure_response( [ 'files' => $results ] );
	}

	/**
	 * @return \WP_Error|null Error if this IP has hit the window's cap;
	 *                        null (and the attempt is now counted) otherwise.
	 */
	private function check_upload_rate_limit(): ?\WP_Error {
		$ip = isset( $_SERVER['REMOTE_ADDR'] ) ? sanitize_text_field( wp_unslash( $_SERVER['REMOTE_ADDR'] ) ) : '';
		if ( '' === $ip ) {
			return null; // Can't key a limit without an IP — fail open rather than block legitimate requests.
		}

		$key   = 'yp_upload_rl_' . md5( $ip );
		$count = (int) get_transient( $key );

		if ( $count >= self::UPLOAD_RATE_LIMIT_MAX ) {
			return new \WP_Error(
				'yeffoprint_rate_limited',
				__( 'Too many upload attempts. Please wait a few minutes and try again.', 'yeffoprint-core' ),
				[ 'status' => 429 ]
			);
		}

		set_transient( $key, $count + 1, self::UPLOAD_RATE_LIMIT_WINDOW );
		return null;
	}

	public function options() {
		// Raw post_title, not get_the_title() — this feeds custom-
		// order-form.js's <option> text via the same escapeHtml()
		// (textContent/innerHTML) round trip as the Custom Stickers and
		// main configurator size/material pickers, so it has the same
		// double-escaping problem with any texturized title (e.g. a
		// "2x3"-style Size name becomes the literal text "2&#215;3"
		// instead of "2×3") — see class-custom-sticker-controller.php's
		// options() for the full explanation.
		// Print size, add-on and "Fits…" note feed the to-scale size
		// strip (assets/js/label-pickers.js); the Label Designer and CSV
		// import still only read id/name.
		$format = static function ( \WP_Post $post ) {
			return [
				'id'               => $post->ID,
				'name'             => $post->post_title,
				'print_width_mm'   => (float) get_post_meta( $post->ID, YeffoPrint_Commerce_Record_Meta::PRINT_WIDTH_MM, true ),
				'print_height_mm'  => (float) get_post_meta( $post->ID, YeffoPrint_Commerce_Record_Meta::PRINT_HEIGHT_MM, true ),
				'price_adjustment' => (float) get_post_meta( $post->ID, YeffoPrint_Commerce_Record_Meta::PRICE_ADJUSTMENT, true ),
				'fit_note'         => (string) get_post_meta( $post->ID, YeffoPrint_Commerce_Record_Meta::FIT_NOTE, true ),
				'shape'            => YeffoPrint_Commerce_Record_Meta::size_shape( $post->ID ),
			];
		};

		$material_format = static function ( \WP_Post $post ) {
			return [
				'id'               => $post->ID,
				'name'             => $post->post_title,
				'in_stock'         => (bool) get_post_meta( $post->ID, YeffoPrint_Commerce_Record_Meta::IN_STOCK, true ),
				// Label Designer only — its client-side price estimate needs
				// this to reflect the chosen Material before the debounced
				// authoritative pricing-preview round trip lands; every
				// existing consumer of this endpoint (custom-order-form.js)
				// simply doesn't read this new key.
				'price_adjustment' => (float) get_post_meta( $post->ID, YeffoPrint_Commerce_Record_Meta::PRICE_ADJUSTMENT, true ),
				'swatch_finish'    => YeffoPrint_Commerce_Record_Meta::swatch_finish( $post ),
				'thickness_mil'    => (float) get_post_meta( $post->ID, YeffoPrint_Commerce_Record_Meta::THICKNESS_MIL, true ),
			];
		};

		return rest_ensure_response( [
			'sizes'            => array_map( $format, $this->published( 'yp_size' ) ),
			// Scoped to 'label' — a Material an admin marks 'sticker'-only
			// (Custom Stickers) shouldn't leak into this, the label form's
			// picker. See YeffoPrint_Commerce_Record_Meta::get_materials_for().
			'materials'        => array_map( $material_format, YeffoPrint_Commerce_Record_Meta::get_materials_for( 'label' ) ),
			'design_fee'       => function_exists( 'yeffoprint_core_custom_design_fee_label' ) ? yeffoprint_core_custom_design_fee_label() : '',
			'quantity_presets' => function_exists( 'yeffoprint_core_quantity_presets' ) ? yeffoprint_core_quantity_presets() : [],
			'label_fields'     => array_map( static function ( array $field ): array {
				return [
					'id'                => (string) $field['id'],
					'label'             => (string) $field['label'],
					'type'              => (string) $field['type'],
					'required'          => ! empty( $field['required'] ),
					'max_chars'         => (int) $field['max_chars'],
					'default'           => (string) ( $field['default'] ?? '' ),
					'admin_description' => (string) ( $field['admin_description'] ?? '' ),
					'example'           => (string) ( $field['example'] ?? '' ),
					'for_size'          => (string) ( $field['for_size'] ?? '' ),
				];
			}, YeffoPrint_Custom_Order_Meta::label_fields() ),
		] );
	}

	public function submit( \WP_REST_Request $request ) {
		if ( ! function_exists( 'WC' ) ) {
			return new \WP_Error( 'yeffoprint_cart_unavailable', __( 'The cart is not available right now.', 'yeffoprint-core' ), [ 'status' => 503 ] );
		}

		// Pause all sales: say why before a design request post is made.
		if ( YeffoPrint_Sales_Pause::is_paused() ) {
			return new \WP_Error( 'yeffoprint_sales_paused', YeffoPrint_Sales_Pause::message(), [ 'status' => 403 ] );
		}

		// Each request makes a design request post (and, for guests, starts
		// abandoned-cart emails), so a bot looping this would flood Drafts.
		// 30 an hour is far past any real shopper.
		if ( YeffoPrint_Spam_Guard::over_limit( 'custom-labels', 30, HOUR_IN_SECONDS ) ) {
			YeffoPrint_Spam_Guard::record( 'custom-labels', 'Too many requests from one connection', (string) $request->get_param( 'email' ) );
			return new \WP_Error( 'yeffoprint_rate_limited', __( 'Too many requests sent recently. Please wait a few minutes and try again.', 'yeffoprint-core' ), [ 'status' => 429 ] );
		}

		if ( function_exists( 'wc_load_cart' ) ) {
			wc_load_cart();
		}

		// Load the saved cart before adding, or the add is lost (see
		// YeffoPrint_Cart_Controller::ensure_cart_loaded()).
		if ( function_exists( 'WC' ) && WC()->cart ) {
			WC()->cart->get_cart();
		}

		$mode = $this->parse_mode( $request );

		// Label Designer: a customer-entered width/height instead of a
		// picked yp_size post, and always exactly one row (no batching in
		// this flow — see class-cart-item-keys.php's own CANVAS_WIDTH_MM
		// doc for why that's a deliberate v1 scope cut, not an oversight).
		// Presence of width_mm/height_mm is what marks this as a Label
		// Designer request — independent of $mode (a canvas submission is
		// always 'new_design' in practice: direct clarification, "I can't
		// just download that and print, I'm using it as a template to
		// design their label," so the $25 fee still applies same as any
		// other new_design request — see the 'new_design' === $mode fee
		// block below).
		$request_width_mm  = (float) $request->get_param( 'width_mm' );
		$request_height_mm = (float) $request->get_param( 'height_mm' );
		$is_canvas_submission = $request_width_mm > 0 && $request_height_mm > 0;

		$batch = $is_canvas_submission
			? $this->validate_canvas_row( $request_width_mm, $request_height_mm, $request )
			// Required Label Fields only for a new design: an own print-ready
			// file or a reorder already has its text in the artwork.
			: $this->validate_batch_rows( $request->get_param( 'batch' ), true, 'new_design' === $mode );

		if ( is_wp_error( $batch ) ) {
			return $batch;
		}

		$canvas_design_json = $is_canvas_submission ? $this->sanitize_canvas_design_json( $request->get_param( 'canvas_design' ) ) : '';

		$brand_name = sanitize_text_field( (string) $request->get_param( 'brand_name' ) );
		if ( '' === $brand_name ) {
			return new \WP_Error( 'yeffoprint_missing_brand_name', __( 'Brand name is required.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}

		// Signed-in shoppers already have an email on file (and reach
		// checkout signed in, which starts tracking on its own).
		$guest_email = '';
		if ( ! is_user_logged_in() ) {
			$guest_email = strtolower( trim( sanitize_email( (string) $request->get_param( 'email' ) ) ) );
			if ( '' === $guest_email || ! is_email( $guest_email ) ) {
				return new \WP_Error( 'yeffoprint_missing_email', __( 'Please enter a valid email address.', 'yeffoprint-core' ), [ 'status' => 400 ] );
			}
		}

		$style_notes  = sanitize_textarea_field( (string) $request->get_param( 'style_notes' ) );
		$instructions = sanitize_textarea_field( (string) $request->get_param( 'instructions' ) );
		$uploads      = $this->sanitize_upload_ids( $request->get_param( 'uploads' ) );

		// Label Designer only — the original file(s) behind every image
		// the customer placed on the canvas (usually a logo), separate
		// from $uploads' flattened print-ready PNG export. See
		// YeffoPrint_Custom_Order_Meta::CANVAS_SOURCE_IMAGE_UPLOADS' own
		// doc comment for why staff need both.
		$source_image_uploads = $is_canvas_submission
			? $this->sanitize_upload_ids( $request->get_param( 'source_image_uploads' ) )
			: [];

		// Direct request: reorder a past, already-finished design without
		// paying the fee again.
		$source_custom_order_id = 0;
		if ( 'reorder' === $mode ) {
			if ( ! is_user_logged_in() ) {
				return new \WP_Error( 'yeffoprint_login_required', __( 'Please log in to reorder a past custom design.', 'yeffoprint-core' ), [ 'status' => 403 ] );
			}

			$source_custom_order_id = absint( $request->get_param( 'source_custom_order_id' ) );
			if ( ! $source_custom_order_id || ! YeffoPrint_Custom_Order_Meta::is_eligible_for_fee_free_reorder( $source_custom_order_id, get_current_user_id() ) ) {
				return new \WP_Error(
					'yeffoprint_ineligible_reorder',
					__( "That design isn't eligible to reorder without the design fee — it may still be in progress, or may not belong to you.", 'yeffoprint-core' ),
					[ 'status' => 403 ]
				);
			}
		}

		// A row's print-ready file must be one of this request's own
		// uploads (never someone else's attachment id).
		$row_files = 0;
		foreach ( $batch as $i => $row ) {
			if ( ! empty( $row['file_id'] ) && ! in_array( (int) $row['file_id'], $uploads, true ) ) {
				unset( $batch[ $i ]['file_id'], $batch[ $i ]['file_check'] );
			} elseif ( ! empty( $row['file_id'] ) ) {
				$row_files++;
			}
		}

		// Direct request (2026-12-09): one print-ready file per label row.
		// A form that sends row files must send one for every row; an
		// older form's order-wide files still work as before.
		if ( 'own_design' === $mode && $row_files && $row_files < count( $batch ) ) {
			return new \WP_Error( 'yeffoprint_row_file_required', __( 'Please add a print-ready file for every label.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}

		// Direct request: a customer who already has their own completed,
		// print-ready design needs no design work, so no fee — but they
		// do need to actually attach it, or there's nothing to print.
		if ( 'own_design' === $mode && ! $uploads ) {
			return new \WP_Error( 'yeffoprint_own_design_upload_required', __( 'Please attach your print-ready design file(s).', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}

		// Row 0 also populates the legacy single-row fields, so anything
		// still reading only SIZE_ID/MATERIAL_ID/QUANTITY/COMPOUND_STRENGTH
		// (rather than BATCH) keeps working on an order created here.
		$first_row = $batch[0];

		// Publishes once the $25 fee is paid (or immediately eligible once
		// paid, for a fee-skipped order) — see class-custom-order-payment.php,
		// which also overwrites customer identity from the WC order's
		// billing details at that point. A logged-in customer's account is
		// recorded now, so a request that's never checked out (Order
		// History → Drafts) still says who it was; guests stay blank.
		$submitter = wp_get_current_user();
		$custom_order_id = YeffoPrint_Custom_Order_Meta::create_shell(
			'label',
			sprintf( '%s — %s', $brand_name, current_time( 'Y-m-d H:i' ) ),
			(int) $submitter->ID,
			$submitter->ID ? (string) $submitter->user_email : '',
			$submitter->ID ? ( trim( $submitter->first_name . ' ' . $submitter->last_name ) ?: (string) $submitter->display_name ) : ''
		);

		if ( ! $custom_order_id ) {
			return new \WP_Error( 'yeffoprint_custom_order_failed', __( "Couldn't submit your request. Please try again.", 'yeffoprint-core' ), [ 'status' => 500 ] );
		}

		update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::SIZE_ID, $first_row['size_id'] );
		update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::MATERIAL_ID, $first_row['material_id'] );
		update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::QUANTITY, $first_row['quantity'] );
		update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::COMPOUND_STRENGTH, $first_row['compound_strength'] );
		update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::BATCH, wp_json_encode( $batch ) );
		update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::BRAND_NAME, $brand_name );
		update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::STYLE_NOTES, $style_notes );
		update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::INSTRUCTIONS, $instructions );
		update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::INSPIRATION_UPLOADS, $uploads );

		if ( 'own_design' === $mode ) {
			update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::CUSTOMER_PROVIDED_DESIGN, '1' );
			// Same files, also under ARTWORK_UPLOADS — that's the field
			// staff/the admin editor treat as "the actual print file(s)",
			// distinct from INSPIRATION_UPLOADS' "reference only" meaning.
			update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::ARTWORK_UPLOADS, $uploads );
		}

		if ( $is_canvas_submission ) {
			update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::CANVAS_WIDTH_MM, $request_width_mm );
			update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::CANVAS_HEIGHT_MM, $request_height_mm );
			if ( '' !== $canvas_design_json ) {
				update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::CANVAS_DESIGN_JSON, $canvas_design_json );
			}
			if ( $source_image_uploads ) {
				update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::CANVAS_SOURCE_IMAGE_UPLOADS, $source_image_uploads );
			}
		}

		if ( 'reorder' === $mode ) {
			update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::SOURCE_CUSTOM_ORDER_ID, $source_custom_order_id );
		}

		// ACCESS_TOKEN already generated by create_shell() above — not
		// lazily when a proof first exists — a guest customer has no
		// account to log back into, so the same link (grabbed from the
		// admin screen and sent to them) has to keep working for this
		// request's entire lifetime.

		$labels_product_id = YeffoPrint_Custom_Order_Labels_Product::get_product_id();
		if ( ! $labels_product_id ) {
			wp_delete_post( $custom_order_id, true );
			return new \WP_Error( 'yeffoprint_no_labels_product', __( 'Custom design orders are not available right now.', 'yeffoprint-core' ), [ 'status' => 503 ] );
		}

		$added_cart_item_keys = [];

		// Fee item — only for a normal new-design submission. Added
		// first, same order as before this change, so a fee-item-add
		// failure never leaves any labels items behind either.
		if ( 'new_design' === $mode ) {
			$fee_product_id = YeffoPrint_Custom_Design_Fee_Product::get_product_id();
			if ( ! $fee_product_id ) {
				wp_delete_post( $custom_order_id, true );
				return new \WP_Error( 'yeffoprint_no_fee_product', __( 'Custom design orders are not available right now.', 'yeffoprint-core' ), [ 'status' => 503 ] );
			}

			YeffoPrint_Cart_Pricing::allow_next_add( true );
			$fee_cart_item_key = WC()->cart->add_to_cart( $fee_product_id, 1, 0, [], [
				YeffoPrint_Cart_Item_Keys::CUSTOM_ORDER_ID => $custom_order_id,
			] );
			YeffoPrint_Cart_Pricing::allow_next_add( false );

			if ( ! $fee_cart_item_key ) {
				wp_delete_post( $custom_order_id, true );
				return new \WP_Error( 'yeffoprint_add_to_cart_failed', __( "Couldn't add the design fee to your cart.", 'yeffoprint-core' ), [ 'status' => 400 ] );
			}

			$added_cart_item_keys[] = $fee_cart_item_key;
		}

		// One labels line item per batch row — priced per-unit from the
		// same size/material adjustments and bulk tiers as a Template
		// batch (class-cart-pricing.php's apply_price()). CUSTOM_ORDER_ID
		// links every row back to the same record; CUSTOM_ORDER_ROW_INDEX
		// is required, not informational — see its own doc comment in
		// class-cart-item-keys.php for why two rows with identical data
		// would otherwise silently merge into one WooCommerce line item.
		foreach ( $batch as $row_index => $row ) {
			$row_cart_item_data = [
				YeffoPrint_Cart_Item_Keys::CUSTOM_ORDER_ID        => $custom_order_id,
				YeffoPrint_Cart_Item_Keys::SIZE_ID                => $row['size_id'],
				YeffoPrint_Cart_Item_Keys::MATERIAL_ID            => $row['material_id'],
				YeffoPrint_Cart_Item_Keys::TOTAL_QTY              => $row['quantity'],
				YeffoPrint_Cart_Item_Keys::CUSTOM_ORDER_ROW_INDEX => $row_index,
				YeffoPrint_Cart_Item_Keys::COMPOUND_STRENGTH      => $row['compound_strength'],
			];

			if ( ! empty( $row['qr_url'] ) ) {
				$row_cart_item_data[ YeffoPrint_Cart_Item_Keys::QR_URL ] = $row['qr_url'];
			}

			if ( ! empty( $row['values'] ) ) {
				$row_cart_item_data[ YeffoPrint_Cart_Item_Keys::ROW_VALUES ] = $row['values'];
			}

			if ( ! empty( $row['holo_border'] ) ) {
				$row_cart_item_data[ YeffoPrint_Cart_Item_Keys::HOLO_BORDER ] = $row['holo_border'];
			}

			// Label Designer row: no SIZE_ID (0, harmlessly ignored by
			// class-cart-pricing.php's adjustment() lookup) — these two
			// keys are what actually drive its dynamic base price instead.
			if ( ! empty( $row['custom_width_in'] ) ) {
				$row_cart_item_data[ YeffoPrint_Cart_Item_Keys::CUSTOM_WIDTH_IN ]  = $row['custom_width_in'];
				$row_cart_item_data[ YeffoPrint_Cart_Item_Keys::CUSTOM_HEIGHT_IN ] = $row['custom_height_in'];
			}

			if ( ! empty( $row['width_mm'] ) && ! empty( $row['height_mm'] ) ) {
				$row_cart_item_data[ YeffoPrint_Cart_Item_Keys::CANVAS_WIDTH_MM ]  = $row['width_mm'];
				$row_cart_item_data[ YeffoPrint_Cart_Item_Keys::CANVAS_HEIGHT_MM ] = $row['height_mm'];
			}

			YeffoPrint_Cart_Pricing::allow_next_add( true );
			$row_cart_item_key = WC()->cart->add_to_cart( $labels_product_id, $row['quantity'], 0, [], $row_cart_item_data );
			YeffoPrint_Cart_Pricing::allow_next_add( false );

			if ( ! $row_cart_item_key ) {
				foreach ( $added_cart_item_keys as $added_key ) {
					WC()->cart->remove_cart_item( $added_key );
				}
				wp_delete_post( $custom_order_id, true );
				return new \WP_Error( 'yeffoprint_add_to_cart_failed', __( "Couldn't add your labels to your cart.", 'yeffoprint-core' ), [ 'status' => 400 ] );
			}

			$added_cart_item_keys[] = $row_cart_item_key;
		}

		if ( '' !== $guest_email ) {
			// Prefills the block Checkout's email field, which reads the
			// session customer's billing email.
			if ( WC()->customer ) {
				WC()->customer->set_billing_email( $guest_email );
				WC()->customer->save();
			}
			YeffoPrint_Abandoned_Carts::capture_email( $guest_email );
		}

		return rest_ensure_response( [
			'success'      => true,
			'checkout_url' => wc_get_checkout_url(),
			'cart_count'   => WC()->cart->get_cart_contents_count(),
		] );
	}

	/** 'new_design' (default) / 'own_design' / 'reorder' — anything else falls back to 'new_design' rather than erroring, same as an unrecognized sort value elsewhere in this plugin (class-template-query.php). */
	private function parse_mode( \WP_REST_Request $request ): string {
		$mode = sanitize_key( (string) $request->get_param( 'mode' ) );
		return in_array( $mode, [ 'own_design', 'reorder' ], true ) ? $mode : 'new_design';
	}

	/**
	 * Validates and sanitizes the batch[] payload shared by submit() and
	 * pricing_preview() — direct request (batching): more than one
	 * compound/strength/size under one custom design order, each row its
	 * own size + material + quantity + compound/strength.
	 *
	 * @return array<int, array{size_id:int, material_id:int, quantity:int, compound_strength:string}>|\WP_Error
	 */
	private function validate_batch_rows( $raw, bool $require_custom_size = true, bool $require_fields = false ) {
		if ( ! is_array( $raw ) || ! $raw ) {
			return new \WP_Error( 'yeffoprint_empty_batch', __( 'Please add at least one label to your order.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}

		$rows         = [];
		$label_fields = YeffoPrint_Custom_Order_Meta::label_fields();
		$row_number   = 0;

		foreach ( $raw as $row ) {
			if ( ! is_array( $row ) ) {
				continue;
			}
			$row_number++;

			$size_id = absint( $row['size_id'] ?? 0 );
			if ( ! $size_id || ! $this->is_published( 'yp_size', $size_id ) ) {
				return new \WP_Error( 'yeffoprint_invalid_size', __( 'Please choose a valid size for every label.', 'yeffoprint-core' ), [ 'status' => 400 ] );
			}

			$material_id = absint( $row['material_id'] ?? 0 );
			if ( ! $material_id || ! $this->is_published( 'yp_material', $material_id ) ) {
				return new \WP_Error( 'yeffoprint_invalid_material', __( 'Please choose a valid material for every label.', 'yeffoprint-core' ), [ 'status' => 400 ] );
			}

			if ( ! (bool) get_post_meta( $material_id, YeffoPrint_Commerce_Record_Meta::IN_STOCK, true ) ) {
				return new \WP_Error( 'yeffoprint_material_out_of_stock', __( 'One of the materials you chose is currently out of stock. Please choose a different one.', 'yeffoprint-core' ), [ 'status' => 400 ] );
			}

			$quantity = absint( $row['quantity'] ?? 0 );
			if ( $quantity < 1 ) {
				return new \WP_Error( 'yeffoprint_invalid_quantity', __( 'Quantity must be at least 1 for every label.', 'yeffoprint-core' ), [ 'status' => 400 ] );
			}

			// A Size with no print dimensions ("Custom") takes the
			// customer's own label size, in inches (custom-order-form.js).
			$custom_width_in  = 0.0;
			$custom_height_in = 0.0;
			if ( ! YeffoPrint_Commerce_Record_Meta::size_has_dimensions( $size_id ) ) {
				$custom_width_in  = round( (float) ( $row['custom_width_in'] ?? 0 ), 2 );
				$custom_height_in = round( (float) ( $row['custom_height_in'] ?? 0 ), 2 );
				// The live price preview runs before the customer has typed
				// a size; only the real submission insists on one.
				if ( $require_custom_size && ( $custom_width_in < 0.25 || $custom_width_in > 24 || $custom_height_in < 0.25 || $custom_height_in > 24 ) ) {
					return new \WP_Error( 'yeffoprint_custom_size_required', __( 'Enter a width and height (0.25 to 24 inches) for every label with a Custom size.', 'yeffoprint-core' ), [ 'status' => 400 ] );
				}
			}

			// Optional QR code (same URL rules as a Template's qr_code field).
			$raw_qr = trim( (string) ( $row['qr_url'] ?? '' ) );
			$qr_url = '' !== $raw_qr ? esc_url_raw( substr( $raw_qr, 0, YeffoPrint_Field_Schema::QR_MAX_CHARS ) ) : '';
			// Only the real submission rejects a bad address; the live price
			// preview runs while the customer is still typing it.
			if ( $require_custom_size && '' !== $raw_qr && ( '' === $qr_url || ! wp_http_validate_url( $qr_url ) ) ) {
				return new \WP_Error( 'yeffoprint_invalid_qr_url', __( 'The QR code needs a valid web address (starting with https://).', 'yeffoprint-core' ), [ 'status' => 400 ] );
			}

			$clean_row = [
				'size_id'           => $size_id,
				'material_id'       => $material_id,
				'quantity'          => $quantity,
				'compound_strength' => sanitize_text_field( (string) ( $row['compound_strength'] ?? '' ) ),
				'qr_url'            => $qr_url,
				'custom_width_in'   => $custom_width_in,
				'custom_height_in'  => $custom_height_in,
				'holo_border'       => YeffoPrint_Holographic_Vinyl::border_choice( $row['holo_border'] ?? null, $material_id ),
			];

			// Print-ready file for this row (own design / reorder): the
			// upload's id and what the form's check found (print-file.js),
			// so the production view prints it with the cut line. The id
			// is matched against the request's own uploads in submit().
			$file_id = absint( $row['file_id'] ?? 0 );
			if ( $file_id ) {
				$clean_row['file_id']    = $file_id;
				$clean_row['file_check'] = YeffoPrint_Custom_Order_Meta::sanitize_file_check( $row['file_check'] ?? null );
			}

			// The shared Label Fields (Compound Name, Strength, Batch
			// Number, Expiration Date, …), checked exactly like a Template
			// label's. A form loaded before these existed sends only
			// compound_strength/qr_url, which stay as they were.
			if ( $label_fields && is_array( $row['values'] ?? null ) ) {
				$clean = YeffoPrint_Field_Schema::sanitize_variants( [ [ 'quantity' => 1, 'values' => $row['values'] ] ], YeffoPrint_Field_Schema::for_size( $label_fields, $size_id ), $require_fields );
				if ( is_wp_error( $clean ) ) {
					return new \WP_Error(
						$clean->get_error_code(),
						/* translators: 1: label number on the form, 2: what's wrong */
						sprintf( __( 'Label %1$d: %2$s', 'yeffoprint-core' ), $row_number, $clean->get_error_message() ),
						[ 'status' => 400 ]
					);
				}
				$clean_row['values'] = $clean[0]['values'];
				$clean_row           = array_merge( $clean_row, YeffoPrint_Custom_Order_Meta::legacy_row_text( $clean_row['values'], $label_fields ) );
			}

			$rows[] = $clean_row;
		}

		if ( ! $rows ) {
			return new \WP_Error( 'yeffoprint_empty_batch', __( 'Please add at least one label to your order.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}

		return $rows;
	}

	/**
	 * Label Designer's own_design row — the same shape validate_batch_rows()
	 * returns (so everything downstream in submit() can treat it
	 * identically), but with `size_id` always 0 and `width_mm`/`height_mm`
	 * added instead, since there's no yp_size post behind a customer-drawn
	 * canvas. Always exactly one row — this flow has no batching.
	 *
	 * @return array<int, array{size_id:int, material_id:int, quantity:int, compound_strength:string, width_mm:float, height_mm:float}>|\WP_Error
	 */
	private function validate_canvas_row( float $width_mm, float $height_mm, \WP_REST_Request $request ) {
		if (
			$width_mm < self::CANVAS_MIN_DIMENSION_MM || $width_mm > self::CANVAS_MAX_DIMENSION_MM ||
			$height_mm < self::CANVAS_MIN_DIMENSION_MM || $height_mm > self::CANVAS_MAX_DIMENSION_MM
		) {
			return new \WP_Error( 'yeffoprint_invalid_canvas_dimensions', __( 'Please enter a label width and height within the allowed range.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}

		$material_id = absint( $request->get_param( 'material_id' ) );
		if ( ! $material_id || ! $this->is_published( 'yp_material', $material_id ) ) {
			return new \WP_Error( 'yeffoprint_invalid_material', __( 'Please choose a valid material.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}

		if ( ! (bool) get_post_meta( $material_id, YeffoPrint_Commerce_Record_Meta::IN_STOCK, true ) ) {
			return new \WP_Error( 'yeffoprint_material_out_of_stock', __( 'That material is currently out of stock. Please choose a different one.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}

		$quantity = absint( $request->get_param( 'quantity' ) );
		if ( $quantity < 1 ) {
			return new \WP_Error( 'yeffoprint_invalid_quantity', __( 'Quantity must be at least 1.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}

		return [ [
			'size_id'           => 0,
			'material_id'       => $material_id,
			'quantity'          => $quantity,
			'compound_strength' => '',
			'width_mm'          => $width_mm,
			'height_mm'         => $height_mm,
		] ];
	}

	/** Label Designer only — the Fabric.js canvas JSON, kept only so a design can be reopened later; nothing downstream depends on its internal shape, so validation is just "does it decode, and is it small enough" rather than a schema check. Returns '' (nothing stored) for anything invalid or absent, rather than erroring the whole submission over an optional, non-print-affecting field. */
	private function sanitize_canvas_design_json( $raw ): string {
		$raw = (string) $raw;
		if ( '' === $raw || strlen( $raw ) > self::CANVAS_DESIGN_JSON_MAX_BYTES ) {
			return '';
		}

		return null === json_decode( $raw ) ? '' : $raw;
	}

	/** Same shape as class-pricing-controller.php's own private helper of the same name — kept local rather than shared, matching this plugin's existing per-controller convention (e.g. is_published()/published() below are also not shared). */
	private function record_adjustment( string $post_type, int $post_id ): float {
		$post = get_post( $post_id );
		if ( ! $post || $post_type !== $post->post_type || 'publish' !== $post->post_status ) {
			return 0.0;
		}

		return (float) get_post_meta( $post_id, YeffoPrint_Commerce_Record_Meta::PRICE_ADJUSTMENT, true );
	}

	/** @return int[] */
	private function sanitize_upload_ids( $raw ): array {
		$ids = array_map( 'absint', is_array( $raw ) ? $raw : [] );
		$ids = array_filter( $ids, static function ( $id ) {
			return $id && 'attachment' === get_post_type( $id );
		} );

		return array_values( $ids );
	}

	private function is_published( string $post_type, int $post_id ): bool {
		$post = get_post( $post_id );
		return $post && $post_type === $post->post_type && 'publish' === $post->post_status;
	}

	/** @return \WP_Post[] */
	private function published( string $post_type ): array {
		$posts = get_posts( [
			'post_type'      => $post_type,
			'post_status'    => 'publish',
			'posts_per_page' => -1,
			'orderby'        => 'menu_order title',
			'order'          => 'ASC',
		] );
		// Pen wrap sizes belong to YeffoWraps templates only, not the Custom Labels form.
		if ( 'yp_size' === $post_type && class_exists( 'YeffoPrint_Pen_Wraps' ) ) {
			$posts = array_values( array_filter( $posts, static function ( \WP_Post $p ): bool {
				return ! YeffoPrint_Pen_Wraps::is_wrap_size( $p->ID );
			} ) );
		}
		return $posts;
	}
}
