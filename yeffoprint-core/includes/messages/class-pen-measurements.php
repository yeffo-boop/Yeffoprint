<?php
/**
 * YeffoWraps pen measurement form (direct request: "I need to collect
 * the information on this pdf from several people ... I just don't
 * want random people clicking into it, direct link only").
 *
 * The online version of YeffoWraps_Pen_Measurement_Guide.pdf lives on
 * the /pen-measurements/ page (theme template pen-measurements.html).
 * The page only opens with the secret `?k=` key in its link; anyone
 * else gets a 404. It's also kept out of search engines, the WP sitemap
 * and site search, and nothing links to it. A signed-in admin can open
 * it without the key and sees the link to share at the top.
 *
 * Each submission lands in the admin app's Messages inbox (kind "pen",
 * class-messages.php) with its photos, is emailed to the contact
 * address with the photos attached, and fires a phone alert.
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Pen_Measurements {

	public const SLUG       = 'pen-measurements';
	public const TEMPLATE   = 'pen-measurements';
	public const KEY_OPTION = 'yeffoprint_pen_form_key';

	private const NAMESPACE  = 'yeffoprint-core/v1';
	private const MAX_PHOTOS = 4;

	/** Thank-you code for whoever sends measurements (Jeff 2026-12-10). */
	private const THANKS_PERCENT = 50;
	private const THANKS_DAYS    = 180;
	private const THANKS_META    = '_yp_pen_thanks_email';

	/** Dropdown choices for "Model". `other` asks for a typed name. */
	public const MODELS = [
		'v2'     => 'V2 pen',
		'v3'     => 'V3 pen',
		'savvio' => 'HumaPen Savvio',
		'other'  => 'Other (type it in)',
	];

	/** Measurement boxes, letter => label, in the PDF's order. All mm. */
	public const FIELDS = [
		'a'  => 'A  Cap usable length',
		'b'  => 'B  Barrel usable length',
		'c'  => 'C  Cap outer diameter',
		'd'  => 'D  Barrel outer diameter',
		'd2' => 'D2 Barrel diameter, other end (if it tapers)',
		'e'  => 'E  Window offset (barrel edge to near window edge)',
		'f'  => 'F  Window width',
		'g'  => 'G  Window height',
		'h'  => 'H  Clip length',
		'i'  => 'I  Clip width',
		'j'  => 'J  Clip offset from cap end',
	];

	public function __construct() {
		add_action( 'rest_api_init', [ $this, 'register_routes' ] );
		add_action( 'template_redirect', [ $this, 'gate_page' ], 1 );
		add_filter( 'wp_robots', [ $this, 'noindex' ] );
		add_filter( 'wp_sitemaps_posts_query_args', [ $this, 'hide_from_sitemap' ], 10, 2 );
		add_action( 'pre_get_posts', [ $this, 'hide_from_search' ] );
	}

	/** The secret part of the share link, made once on first use. */
	public static function key(): string {
		$key = (string) get_option( self::KEY_OPTION, '' );
		if ( strlen( $key ) < 16 ) {
			$key = wp_generate_password( 24, false, false );
			update_option( self::KEY_OPTION, $key, false );
		}
		return $key;
	}

	public static function share_url(): string {
		return add_query_arg( 'k', self::key(), home_url( '/' . self::SLUG . '/' ) );
	}

	public static function is_form_page(): bool {
		return is_page() && in_array( get_page_template_slug(), [ self::TEMPLATE, self::TEMPLATE . '.html' ], true );
	}

	private static function key_ok( string $given ): bool {
		return '' !== $given && hash_equals( self::key(), $given );
	}

	/** Wrong or missing key: a plain 404, so the page looks like it isn't there. */
	public function gate_page(): void {
		if ( ! self::is_form_page() ) {
			return;
		}
		nocache_headers();
		if ( current_user_can( 'manage_options' ) ) {
			return;
		}
		$given = isset( $_GET['k'] ) ? sanitize_text_field( wp_unslash( $_GET['k'] ) ) : ''; // phpcs:ignore WordPress.Security.NonceVerification.Recommended -- the key is the access check.
		if ( self::key_ok( $given ) ) {
			return;
		}
		global $wp_query;
		$wp_query->set_404();
		status_header( 404 );
	}

	public function noindex( array $robots ): array {
		if ( self::is_form_page() ) {
			$robots['noindex']  = true;
			$robots['nofollow'] = true;
			unset( $robots['max-image-preview'] );
		}
		return $robots;
	}

	private static function page_ids(): array {
		$ids = get_posts( [
			'post_type'      => 'page',
			'post_status'    => 'any',
			'fields'         => 'ids',
			'posts_per_page' => 5,
			'meta_query'     => [ [ // phpcs:ignore WordPress.DB.SlowDBQuery.slow_db_query_meta_query
				'key'     => '_wp_page_template',
				'value'   => [ self::TEMPLATE, self::TEMPLATE . '.html' ],
				'compare' => 'IN',
			] ],
		] );
		$by_slug = get_page_by_path( self::SLUG );
		if ( $by_slug ) {
			$ids[] = $by_slug->ID;
		}
		return array_values( array_unique( array_map( 'intval', $ids ) ) );
	}

	public function hide_from_sitemap( array $args, string $post_type ): array {
		if ( 'page' === $post_type ) {
			$args['post__not_in'] = array_merge( (array) ( $args['post__not_in'] ?? [] ), self::page_ids() );
		}
		return $args;
	}

	public function hide_from_search( \WP_Query $query ): void {
		if ( is_admin() || ! $query->is_main_query() || ! $query->is_search() ) {
			return;
		}
		$ids = self::page_ids();
		if ( $ids ) {
			$query->set( 'post__not_in', array_merge( (array) $query->get( 'post__not_in' ), $ids ) );
		}
	}

	/* ---------- Submit ---------- */

	public function register_routes(): void {
		register_rest_route( self::NAMESPACE, '/pen-measurements', [
			'methods'             => \WP_REST_Server::CREATABLE,
			'callback'            => [ $this, 'submit' ],
			'permission_callback' => [ 'YeffoPrint_Rest_Security', 'guest_or_nonced_write' ],
		] );
	}

	public function submit( \WP_REST_Request $request ) {
		if ( ! self::key_ok( (string) $request->get_param( 'k' ) ) && ! current_user_can( 'manage_options' ) ) {
			return new \WP_Error( 'yeffoprint_bad_link', __( 'This link has expired. Please ask YeffoDesign for a new one.', 'yeffoprint-core' ), [ 'status' => 403 ] );
		}

		if ( '' !== (string) $request->get_param( 'website' ) ) {
			return rest_ensure_response( [ 'success' => true ] );
		}

		if ( YeffoPrint_Spam_Guard::over_limit( 'pen', 10, HOUR_IN_SECONDS ) ) {
			return new \WP_Error( 'yeffoprint_rate_limited', __( 'Too many forms sent from here recently. Please wait a bit and try again.', 'yeffoprint-core' ), [ 'status' => 429 ] );
		}

		$name = sanitize_text_field( (string) $request->get_param( 'name' ) );
		if ( '' === $name ) {
			return new \WP_Error( 'yeffoprint_missing_name', __( 'Please enter your name.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}

		$email = sanitize_email( (string) $request->get_param( 'email' ) );
		if ( '' !== $email && ! is_email( $email ) ) {
			return new \WP_Error( 'yeffoprint_invalid_email', __( 'That email address doesn\'t look right.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}

		$model_key = sanitize_key( (string) $request->get_param( 'model' ) );
		if ( ! isset( self::MODELS[ $model_key ] ) ) {
			return new \WP_Error( 'yeffoprint_missing_model', __( 'Please pick which pen you measured.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}
		$model = self::MODELS[ $model_key ];
		if ( 'other' === $model_key ) {
			$model = mb_substr( sanitize_text_field( (string) $request->get_param( 'model_other' ) ), 0, 80 );
			if ( '' === $model ) {
				return new \WP_Error( 'yeffoprint_missing_model', __( 'Please type in the name of the pen.', 'yeffoprint-core' ), [ 'status' => 400 ] );
			}
			$model = 'Other: ' . $model;
		}

		$values = [];
		foreach ( self::FIELDS as $key => $label ) {
			$raw = trim( str_replace( ',', '.', (string) $request->get_param( 'm_' . $key ) ) );
			if ( '' === $raw ) {
				continue;
			}
			if ( ! is_numeric( $raw ) || (float) $raw < 0 || (float) $raw > 500 ) {
				return new \WP_Error( 'yeffoprint_bad_number', sprintf( /* translators: %s: field name */ __( 'Please enter a number in millimeters for %s.', 'yeffoprint-core' ), trim( $label ) ), [ 'status' => 400 ] );
			}
			$values[ $key ] = rtrim( rtrim( number_format( (float) $raw, 2, '.', '' ), '0' ), '.' );
		}
		if ( ! $values ) {
			return new \WP_Error( 'yeffoprint_no_numbers', __( 'Please fill in at least one measurement.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}

		$brand = mb_substr( sanitize_text_field( (string) $request->get_param( 'brand' ) ), 0, 120 );
		$notes = mb_substr( sanitize_textarea_field( (string) $request->get_param( 'notes' ) ), 0, 3000 );

		$photo_ids = $this->save_photos( $request->get_file_params()['photos'] ?? null );
		if ( is_wp_error( $photo_ids ) ) {
			return $photo_ids;
		}

		$lines   = [ 'Model: ' . $model ];
		$lines[] = 'Brand / seller: ' . ( '' !== $brand ? $brand : '-' );
		$lines[] = '';
		foreach ( self::FIELDS as $key => $label ) {
			$lines[] = $label . ': ' . ( isset( $values[ $key ] ) ? $values[ $key ] . ' mm' : '-' );
		}
		if ( '' !== $notes ) {
			$lines[] = '';
			$lines[] = 'Notes:';
			$lines[] = $notes;
		}
		$lines[] = '';
		$lines[] = sprintf( 'Photos: %d', count( $photo_ids ) );
		$body = implode( "\n", $lines );

		$code = $this->thanks_coupon( $name, $email );
		if ( '' !== $code ) {
			$body .= "\nThank-you code given: {$code} (" . self::THANKS_PERCENT . '% off next order)';
		}

		$message_id = YeffoPrint_Messages::store( 'pen', $name, $email, $body, '' );
		if ( $message_id && $photo_ids ) {
			YeffoPrint_Messages::set_photos( $message_id, $photo_ids );
		}

		$this->email( $name, $email, $model, $body, $photo_ids );

		do_action( 'yeffoprint_owner_alert', implode( "\n", [
			sprintf( 'Pen measurements from %s', $name ),
			$model,
			isset( $values['b'], $values['d'] ) ? sprintf( 'Barrel %s × %s mm', $values['b'], $values['d'] ) : '',
		] ), [ 'section' => 'messages' ] );

		return rest_ensure_response( [
			'success' => true,
			'coupon'  => $code,
			'percent' => self::THANKS_PERCENT,
			'expires' => '' !== $code ? wp_date( 'F j, Y', time() + self::THANKS_DAYS * DAY_IN_SECONDS ) : '',
		] );
	}

	/**
	 * One-time 50% off code for the sender's next order. Same email
	 * sending again gets the same code back instead of a second one.
	 */
	private function thanks_coupon( string $name, string $email ): string {
		if ( ! class_exists( 'WC_Coupon' ) ) {
			return '';
		}

		if ( '' !== $email ) {
			$existing = get_posts( [
				'post_type'      => 'shop_coupon',
				'post_status'    => 'publish',
				'posts_per_page' => 1,
				'meta_key'       => self::THANKS_META, // phpcs:ignore WordPress.DB.SlowDBQuery.slow_db_query_meta_key
				'meta_value'     => strtolower( $email ), // phpcs:ignore WordPress.DB.SlowDBQuery.slow_db_query_meta_value
			] );
			if ( $existing ) {
				return strtoupper( (string) get_the_title( $existing[0] ) );
			}
		}

		$code   = 'PEN50-' . strtoupper( wp_generate_password( 6, false, false ) );
		$coupon = new \WC_Coupon();
		$coupon->set_code( $code );
		$coupon->set_discount_type( 'percent' );
		$coupon->set_amount( self::THANKS_PERCENT );
		$coupon->set_individual_use( true );
		$coupon->set_usage_limit( 1 );
		$coupon->set_date_expires( time() + self::THANKS_DAYS * DAY_IN_SECONDS );
		$coupon->set_description( sprintf( 'Thank-you for YeffoWraps pen measurements from %s (created automatically).', $name . ( '' !== $email ? " <{$email}>" : '' ) ) );
		if ( '' !== $email ) {
			$coupon->update_meta_data( self::THANKS_META, strtolower( $email ) );
		}

		return $coupon->save() ? strtoupper( $code ) : '';
	}

	/** @return int[]|\WP_Error attachment IDs */
	private function save_photos( $files ) {
		if ( ! is_array( $files ) || empty( $files['name'] ) ) {
			return [];
		}
		// One file arrives as scalars, several as arrays: normalize.
		$list = [];
		if ( is_array( $files['name'] ) ) {
			foreach ( $files['name'] as $i => $file_name ) {
				if ( '' === (string) $file_name ) {
					continue;
				}
				$list[] = [
					'name'     => $file_name,
					'type'     => $files['type'][ $i ] ?? '',
					'tmp_name' => $files['tmp_name'][ $i ] ?? '',
					'error'    => $files['error'][ $i ] ?? 0,
					'size'     => $files['size'][ $i ] ?? 0,
				];
			}
		} else {
			$list[] = $files;
		}

		if ( count( $list ) > self::MAX_PHOTOS ) {
			return new \WP_Error( 'yeffoprint_too_many_files', sprintf( /* translators: %d: max photos */ __( 'Please send %d photos or fewer.', 'yeffoprint-core' ), self::MAX_PHOTOS ), [ 'status' => 400 ] );
		}

		$ids = [];
		foreach ( $list as $file ) {
			$ext = strtolower( pathinfo( (string) $file['name'], PATHINFO_EXTENSION ) );
			if ( ! in_array( $ext, [ 'jpg', 'jpeg', 'png' ], true ) ) {
				return new \WP_Error( 'yeffoprint_invalid_file', __( 'Photos must be JPG or PNG.', 'yeffoprint-core' ), [ 'status' => 400 ] );
			}
			$id = YeffoPrint_Secure_Upload::handle( $file );
			if ( is_wp_error( $id ) ) {
				$id->add_data( [ 'status' => 400 ] );
				return $id;
			}
			$ids[] = (int) $id;
		}
		return $ids;
	}

	private function email( string $name, string $email, string $model, string $body, array $photo_ids ): void {
		$recipient = get_option( YeffoPrint_Admin_Menu::CONTACT_RECIPIENT_EMAIL_OPTION, YeffoPrint_Admin_Menu::CONTACT_RECIPIENT_EMAIL_DEFAULT );
		if ( ! is_email( $recipient ) ) {
			$recipient = YeffoPrint_Admin_Menu::CONTACT_RECIPIENT_EMAIL_DEFAULT;
		}

		$headers = [];
		if ( '' !== $email ) {
			$headers[] = sprintf( 'Reply-To: %1$s <%2$s>', $name, $email );
		}

		$attachments = array_values( array_filter( array_map( 'get_attached_file', $photo_ids ) ) );

		wp_mail(
			$recipient,
			sprintf( 'YeffoWraps pen measurements: %s (%s)', $model, $name ),
			"From: {$name}" . ( '' !== $email ? " <{$email}>" : '' ) . "\n\n" . $body,
			$headers,
			$attachments
		);
	}
}
