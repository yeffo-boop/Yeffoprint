<?php
/**
 * COA uploads for label QR codes.
 *
 * Direct request: "can customers upload a pdf of their COA to include a
 * QR code on their label? ... would need to be an option for template
 * and custom label orders".
 *
 * Next to every label QR box (the template page's QR field and each row
 * of the Custom Labels form) a customer can upload their certificate of
 * analysis instead of typing a link. We keep the file, make a QR short
 * link for it (yeffodesign.com/v/CODE, class-short-links.php, mode
 * 'file') and put that link in the QR box, so the label prints a QR
 * code that opens the COA. Everything after that (cart, order, print
 * PDFs, production view) is the normal QR path.
 *
 *  - One link per upload, so each label row (each compound) has its own.
 *  - PDF, PNG or JPG, up to 10 MB. Stored outside the media library in
 *    uploads/yp-coa/ under a random name and served only through
 *    /v/CODE, so turning a link off really hides the file.
 *  - Public to anyone who scans, on purpose: that is what a QR code on a
 *    vial is for.
 *  - Starts working once the order it's printed on is paid (or right
 *    away for staff). Until then only its owner can open it.
 *  - The customer can swap the file later in My Account › QR Links and
 *    the printed code keeps working (same link, new file).
 *  - Vial-top QR stickers (/sticker-packs/) upload here too, with
 *    page=vial: the code then opens a vial page with the file on it.
 *  - Uploads never ordered are cleaned up after 45 days.
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Coa_Links {

	private const NAMESPACE = 'yeffoprint-core/v1';

	public const META_FILE = '_yp_sl_file'; // JSON: file (stored name), name, type, size, at
	public const MODE      = 'file';

	private const DIR       = 'yp-coa';
	private const MAX_BYTES = 10 * 1024 * 1024;
	private const TYPES     = [
		'pdf'  => 'application/pdf',
		'png'  => 'image/png',
		'jpg'  => 'image/jpeg',
		'jpeg' => 'image/jpeg',
	];
	private const CLEANUP_HOOK = 'yeffoprint_coa_cleanup';
	private const CLEANUP_DAYS = 45;

	public function __construct() {
		add_action( 'rest_api_init', [ $this, 'register_routes' ] );

		add_action( 'woocommerce_payment_complete', [ $this, 'activate_order_files' ], 20 );
		add_action( 'woocommerce_order_status_processing', [ $this, 'activate_order_files' ], 20 );
		add_action( 'woocommerce_order_status_completed', [ $this, 'activate_order_files' ], 20 );

		add_action( 'before_delete_post', [ $this, 'delete_file_with_link' ] );

		add_action( self::CLEANUP_HOOK, [ $this, 'cleanup' ] );
		add_action( 'init', [ $this, 'schedule_cleanup' ] );
	}

	/* ------------------------------------------------------------------
	 * Files
	 * ---------------------------------------------------------------- */

	private static function dir(): string {
		$uploads = wp_upload_dir( null, false );
		$dir     = trailingslashit( $uploads['basedir'] ) . self::DIR;
		if ( ! is_dir( $dir ) ) {
			wp_mkdir_p( $dir );
		}
		// Files are only ever handed out through /v/CODE.
		if ( ! file_exists( $dir . '/.htaccess' ) ) {
			@file_put_contents( $dir . '/.htaccess', "Require all denied\nDeny from all\n" ); // phpcs:ignore
		}
		if ( ! file_exists( $dir . '/index.php' ) ) {
			@file_put_contents( $dir . '/index.php', "<?php\n// Silence is golden.\n" ); // phpcs:ignore
		}
		return $dir;
	}

	/** The stored file's details, or null when the link has none. */
	public static function file_info( int $post_id ): ?array {
		$info = json_decode( (string) get_post_meta( $post_id, self::META_FILE, true ), true );
		if ( ! is_array( $info ) || empty( $info['file'] ) ) {
			return null;
		}
		return [
			'file' => basename( (string) $info['file'] ),
			'name' => (string) ( $info['name'] ?? '' ),
			'type' => (string) ( $info['type'] ?? '' ),
			'size' => (int) ( $info['size'] ?? 0 ),
			'at'   => (string) ( $info['at'] ?? '' ),
		];
	}

	/** What the account page and the order forms show about the file. */
	public static function public_info( int $post_id ): ?array {
		$info = self::file_info( $post_id );
		if ( ! $info ) {
			return null;
		}
		return [
			'name'     => $info['name'],
			'type'     => $info['type'],
			'size'     => $info['size'],
			'uploaded' => $info['at'],
		];
	}

	/**
	 * Checks an uploaded file ($_FILES entry). Returns [ ext, mime ] or a
	 * WP_Error with a message for the customer.
	 *
	 * @return array|\WP_Error
	 */
	private static function check_upload( $file ) {
		if ( ! is_array( $file ) || ! empty( $file['error'] ) || empty( $file['tmp_name'] ) || ! is_uploaded_file( $file['tmp_name'] ) ) {
			return new \WP_Error( 'yeffoprint_coa_missing', __( 'Please choose your COA file (PDF, PNG or JPG).', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}
		if ( (int) $file['size'] > self::MAX_BYTES ) {
			return new \WP_Error( 'yeffoprint_coa_big', __( 'That file is over 10 MB. Please use a smaller PDF.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}
		$ext = strtolower( (string) pathinfo( (string) $file['name'], PATHINFO_EXTENSION ) );
		if ( ! isset( self::TYPES[ $ext ] ) ) {
			return new \WP_Error( 'yeffoprint_coa_type', __( 'COAs can be a PDF, PNG or JPG file.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}
		// Look at the bytes, not just the name.
		$head = (string) file_get_contents( $file['tmp_name'], false, null, 0, 1024 ); // phpcs:ignore WordPress.WP.AlternativeFunctions.file_get_contents_file_get_contents
		$mime = '';
		if ( 0 === strpos( ltrim( $head ), '%PDF-' ) || false !== strpos( substr( $head, 0, 1024 ), '%PDF-' ) ) {
			$mime = 'application/pdf';
		} elseif ( 0 === strpos( $head, "\x89PNG\r\n\x1a\n" ) ) {
			$mime = 'image/png';
		} elseif ( 0 === strpos( $head, "\xFF\xD8\xFF" ) ) {
			$mime = 'image/jpeg';
		}
		if ( '' === $mime || self::TYPES[ $ext ] !== $mime ) {
			return new \WP_Error( 'yeffoprint_coa_type', __( 'That file doesn’t look like a PDF, PNG or JPG. Please try another copy of your COA.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}
		return [ 'pdf' === $ext ? 'pdf' : ( 'png' === $ext ? 'png' : 'jpg' ), $mime ];
	}

	/** A file name safe to show and to send back in Content-Disposition. */
	private static function clean_name( string $name, string $ext ): string {
		$base = sanitize_file_name( (string) pathinfo( $name, PATHINFO_FILENAME ) );
		$base = mb_substr( '' !== $base ? $base : 'COA', 0, 80 );
		return $base . '.' . $ext;
	}

	/**
	 * Saves a checked upload as this link's file, replacing (and deleting)
	 * any earlier one, and points the link at it.
	 *
	 * @return true|\WP_Error
	 */
	private static function store( int $post_id, array $file ) {
		$checked = self::check_upload( $file );
		if ( is_wp_error( $checked ) ) {
			return $checked;
		}
		list( $ext, $mime ) = $checked;

		$dir    = self::dir();
		$stored = bin2hex( random_bytes( 16 ) ) . '.' . $ext;
		if ( ! @move_uploaded_file( $file['tmp_name'], $dir . '/' . $stored ) ) { // phpcs:ignore
			return new \WP_Error( 'yeffoprint_coa_failed', __( 'Couldn’t save your COA. Please try again.', 'yeffoprint-core' ), [ 'status' => 500 ] );
		}
		@chmod( $dir . '/' . $stored, 0644 ); // phpcs:ignore

		$old = self::file_info( $post_id );
		update_post_meta( $post_id, self::META_FILE, wp_json_encode( [
			'file' => $stored,
			'name' => self::clean_name( (string) $file['name'], $ext ),
			'type' => $mime,
			'size' => (int) $file['size'],
			'at'   => gmdate( 'c' ),
		] ) );
		update_post_meta( $post_id, YeffoPrint_Short_Links::META_MODE, self::MODE );
		if ( $old && $old['file'] !== $stored ) {
			wp_delete_file( $dir . '/' . $old['file'] );
		}
		return true;
	}

	/** Streams a link's file to whoever scanned it (called from YeffoPrint_Short_Links::maybe_serve()). */
	public static function serve( \WP_Post $post ): bool {
		$info = self::file_info( $post->ID );
		$path = $info ? self::dir() . '/' . $info['file'] : '';
		if ( ! $info || ! is_file( $path ) ) {
			return false;
		}
		while ( ob_get_level() ) {
			ob_end_clean();
		}
		status_header( 200 );
		header( 'Content-Type: ' . ( in_array( $info['type'], self::TYPES, true ) ? $info['type'] : 'application/octet-stream' ) );
		header( 'Content-Length: ' . filesize( $path ) );
		header( 'Content-Disposition: inline; filename="' . str_replace( [ '"', "\r", "\n" ], '', $info['name'] ) . '"' );
		header( 'X-Content-Type-Options: nosniff' );
		header( 'Cache-Control: no-store, max-age=0' );
		readfile( $path ); // phpcs:ignore WordPress.WP.AlternativeFunctions.file_system_operations_readfile
		exit;
	}

	public function delete_file_with_link( $post_id ): void {
		if ( YeffoPrint_Short_Links::POST_TYPE !== get_post_type( $post_id ) ) {
			return;
		}
		self::remove_file( (int) $post_id );
	}

	/** Deletes a link's file and forgets it. */
	public static function remove_file( int $post_id ): void {
		$info = self::file_info( $post_id );
		if ( $info ) {
			wp_delete_file( self::dir() . '/' . $info['file'] );
			delete_post_meta( $post_id, self::META_FILE );
		}
	}

	/* ------------------------------------------------------------------
	 * REST
	 * ---------------------------------------------------------------- */

	public function register_routes(): void {
		// New upload from the template page or the Custom Labels form (guests too).
		register_rest_route( self::NAMESPACE, '/coa-files', [
			'methods'             => \WP_REST_Server::CREATABLE,
			'callback'            => [ $this, 'rest_upload' ],
			'permission_callback' => [ 'YeffoPrint_Rest_Security', 'guest_or_nonced_write' ],
		] );

		// Swap the file on an existing link (My Account › QR Links); the printed code stays the same.
		register_rest_route( self::NAMESPACE, '/short-links/(?P<code>[A-Za-z0-9]{4,10})/file', [
			'methods'             => \WP_REST_Server::CREATABLE,
			'callback'            => [ $this, 'rest_replace' ],
			'permission_callback' => [ YeffoPrint_Short_Links::class, 'can_write' ],
		] );
	}

	public function rest_upload( \WP_REST_Request $request ) {
		$user_id = get_current_user_id();
		if ( YeffoPrint_Spam_Guard::over_limit( 'coa-files', $user_id ? 60 : 20, HOUR_IN_SECONDS ) ) {
			YeffoPrint_Spam_Guard::record( 'coa-files', 'Too many COA uploads from one connection', '' );
			return new \WP_Error( 'yeffoprint_rate_limited', __( 'Too many uploads recently. Please wait a few minutes and try again.', 'yeffoprint-core' ), [ 'status' => 429 ] );
		}

		$files   = $request->get_file_params();
		$file    = $files['file'] ?? null;
		$checked = self::check_upload( $file );
		if ( is_wp_error( $checked ) ) {
			return $checked;
		}

		// From the sticker page: the QR code opens a vial page with the file on it, not the file itself.
		$vial_page = 'vial' === (string) $request->get_param( 'page' );

		$label = trim( sanitize_text_field( (string) $request->get_param( 'label' ) ) );
		$label = '' !== $label ? $label : (string) pathinfo( (string) $file['name'], PATHINFO_FILENAME );
		$post  = YeffoPrint_Short_Links::create( $user_id, [
			'target' => '',
			'label'  => $vial_page ? $label : 'COA · ' . mb_substr( $label, 0, 50 ),
			'vial'   => $vial_page ? [
				'name'  => (string) $request->get_param( 'vial_name' ),
				'batch' => (string) $request->get_param( 'vial_batch' ),
			] : [],
		] );
		if ( is_wp_error( $post ) ) {
			return $post;
		}

		$saved = self::store( $post->ID, $file );
		if ( is_wp_error( $saved ) ) {
			wp_delete_post( $post->ID, true );
			return $saved;
		}

		if ( $vial_page ) {
			update_post_meta( $post->ID, YeffoPrint_Short_Links::META_MODE, 'vial' );
			YeffoPrint_Short_Links::set_report_upload( $post->ID, true );
		}

		// A customer's COA link starts working once its label order is paid
		// (activate_order_files()); staff uploads work right away.
		update_post_meta( $post->ID, YeffoPrint_Short_Links::META_ACTIVE, current_user_can( 'manage_woocommerce' ) ? '1' : '0' );

		return rest_ensure_response( [ 'link' => YeffoPrint_Short_Links::to_array( get_post( $post->ID ) ) ] );
	}

	public function rest_replace( \WP_REST_Request $request ) {
		$post = YeffoPrint_Short_Links::find( (string) $request['code'] );
		if ( YeffoPrint_Spam_Guard::over_limit( 'coa-files', 60, HOUR_IN_SECONDS ) ) {
			return new \WP_Error( 'yeffoprint_rate_limited', __( 'Too many uploads recently. Please wait a few minutes and try again.', 'yeffoprint-core' ), [ 'status' => 429 ] );
		}
		$files = $request->get_file_params();
		$saved = self::store( $post->ID, $files['file'] ?? [] );
		if ( is_wp_error( $saved ) ) {
			return $saved;
		}
		return rest_ensure_response( [ 'link' => YeffoPrint_Short_Links::to_array( get_post( $post->ID ) ) ] );
	}

	/* ------------------------------------------------------------------
	 * Orders
	 * ---------------------------------------------------------------- */

	/**
	 * Our own /v/CODE links anywhere in an order line's saved details
	 * (template field values, Custom Labels rows, the QR snapshot).
	 */
	public static function codes_in_item( \WC_Order_Item $item ): array {
		$host = preg_quote( (string) preg_replace( '#^www\.#i', '', (string) wp_parse_url( home_url(), PHP_URL_HOST ) ), '#' );
		$text = '';
		foreach ( $item->get_meta_data() as $meta ) {
			$value = $meta->value;
			$text .= ' ' . ( is_scalar( $value ) ? (string) $value : (string) wp_json_encode( $value ) );
		}
		$text = str_replace( '\\/', '/', $text );
		if ( ! preg_match_all( '#(?<![a-z0-9.\-])(?:www\.)?' . $host . '/v/([A-Za-z0-9]{4,10})\b#i', $text, $m ) ) {
			return [];
		}
		return array_values( array_unique( array_map( 'strtoupper', $m[1] ) ) );
	}

	/**
	 * A paid order turns on the COA links printed on it. A link only
	 * joins an order that's allowed to have it: its owner's order, or a
	 * guest/staff upload not yet tied to any order (then the order's
	 * customer becomes its owner, so they can swap the file later).
	 */
	public function activate_order_files( $order_id ): void {
		$order = function_exists( 'wc_get_order' ) ? wc_get_order( $order_id ) : null;
		if ( ! $order instanceof \WC_Order || ! $order->is_paid() ) {
			return;
		}
		$customer = (int) $order->get_customer_id();
		foreach ( $order->get_items() as $item ) {
			foreach ( self::codes_in_item( $item ) as $code ) {
				$post = YeffoPrint_Short_Links::find( $code );
				if ( ! $post || self::MODE !== get_post_meta( $post->ID, YeffoPrint_Short_Links::META_MODE, true ) ) {
					continue;
				}
				$author   = (int) $post->post_author;
				$on_order = (int) get_post_meta( $post->ID, YeffoPrint_Short_Links::META_ORDER, true );
				$by_staff = $author && user_can( $author, 'manage_woocommerce' );
				$mine     = $customer && $author === $customer;
				$free     = ! $on_order && ( 0 === $author || $by_staff );
				if ( ! $mine && ! $free && $on_order !== (int) $order->get_id() ) {
					continue;
				}
				if ( ! $on_order ) {
					update_post_meta( $post->ID, YeffoPrint_Short_Links::META_ORDER, $order->get_id() );
				}
				if ( $customer && $author !== $customer && ( 0 === $author || $by_staff ) ) {
					wp_update_post( [ 'ID' => $post->ID, 'post_author' => $customer ] );
				}
				update_post_meta( $post->ID, YeffoPrint_Short_Links::META_ACTIVE, '1' );
			}
		}
	}

	/** For the order screen and production view: the COA behind a QR link, or null. */
	public static function for_qr_url( string $url ): ?array {
		$host = preg_replace( '#^www\.#i', '', (string) wp_parse_url( home_url(), PHP_URL_HOST ) );
		if ( ! preg_match( '#^https?://(?:www\.)?' . preg_quote( $host, '#' ) . '/v/([A-Za-z0-9]{4,10})/?$#i', trim( $url ), $m ) ) {
			return null;
		}
		$post = YeffoPrint_Short_Links::find( $m[1] );
		if ( ! $post || self::MODE !== get_post_meta( $post->ID, YeffoPrint_Short_Links::META_MODE, true ) ) {
			return null;
		}
		$info = self::file_info( $post->ID );
		return $info ? [ 'name' => $info['name'], 'url' => home_url( '/v/' . strtoupper( $m[1] ) ) ] : null;
	}

	/* ------------------------------------------------------------------
	 * Cleanup: uploads that never made it onto a paid order.
	 * ---------------------------------------------------------------- */

	public function schedule_cleanup(): void {
		if ( ! wp_next_scheduled( self::CLEANUP_HOOK ) ) {
			wp_schedule_event( time() + HOUR_IN_SECONDS, 'daily', self::CLEANUP_HOOK );
		}
	}

	public function cleanup(): void {
		$ids = get_posts( [
			'post_type'      => YeffoPrint_Short_Links::POST_TYPE,
			'post_status'    => 'publish',
			'posts_per_page' => 200,
			'fields'         => 'ids',
			'date_query'     => [ [ 'before' => self::CLEANUP_DAYS . ' days ago' ] ],
			'meta_query'     => [ // phpcs:ignore WordPress.DB.SlowDBQuery.slow_query_meta_query
				[ 'key' => self::META_FILE, 'compare' => 'EXISTS' ],
				[ 'key' => YeffoPrint_Short_Links::META_ACTIVE, 'value' => '0' ],
				[ 'key' => YeffoPrint_Short_Links::META_ORDER, 'compare' => 'NOT EXISTS' ],
			],
		] );
		foreach ( $ids as $id ) {
			wp_delete_post( $id, true ); // delete_file_with_link() removes the file.
		}
	}
}
