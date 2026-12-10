<?php
/**
 * Customer logos on template labels.
 *
 * Direct request (2026-12-10): "customers uploading a logo to include on
 * a template and allowing them to pick on the label where it will end
 * up". Jeff picked preset spots: each template's SVG names one or more
 * `logo-<spot>` rectangles (class-label-svg.php) and the customer picks
 * one, plus a size and "Original colors" / "Match label text".
 *
 * The browser does the image work before upload (logo-upload.js): white
 * background knocked out, trimmed to the art, an SVG drawn to a big
 * PNG. What arrives here is that cleaned PNG plus, optionally, the
 * customer's original file so Jeff can download it from the production
 * view. Both live in uploads/yp-logos/ under a random 12-character code
 * (the value the label's `logo` field carries) and are only handed out
 * through GET logo-files/<CODE>, which anyone holding the code can
 * read: a logo on a label is not a secret, and the live preview, the
 * cart and the production view all need it.
 *
 * Signed-in customers get the logo added to their account
 * (user meta _yp_logos) so the next order offers it again.
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Logo_Files {

	private const NAMESPACE = 'yeffoprint-core/v1';
	private const DIR       = 'yp-logos';

	public const USER_META = '_yp_logos';
	private const MAX_SAVED = 12;

	private const MAX_PNG_BYTES  = 8 * 1024 * 1024;
	private const MAX_ORIG_BYTES = 15 * 1024 * 1024;
	private const MAX_SIDE       = 6000;

	public function __construct() {
		add_action( 'rest_api_init', [ $this, 'register_routes' ] );
	}

	/* ---------- Files ---------- */

	private static function dir(): string {
		$uploads = wp_upload_dir( null, false );
		$dir     = trailingslashit( $uploads['basedir'] ) . self::DIR;
		if ( ! is_dir( $dir ) ) {
			wp_mkdir_p( $dir );
		}
		if ( ! file_exists( $dir . '/.htaccess' ) ) {
			@file_put_contents( $dir . '/.htaccess', "Require all denied\nDeny from all\n" ); // phpcs:ignore
		}
		if ( ! file_exists( $dir . '/index.php' ) ) {
			@file_put_contents( $dir . '/index.php', "<?php\n// Silence is golden.\n" ); // phpcs:ignore
		}
		return $dir;
	}

	public static function valid_code( string $code ): bool {
		return (bool) preg_match( '/^[A-Z0-9]{12}$/', $code );
	}

	/** { name, w, h, orig (ext or ''), user, at } or null. */
	public static function info( string $code ): ?array {
		if ( ! self::valid_code( $code ) ) {
			return null;
		}
		$dir = self::dir();
		if ( ! is_file( $dir . '/' . $code . '.png' ) ) {
			return null;
		}
		$info = json_decode( (string) @file_get_contents( $dir . '/' . $code . '.json' ), true ); // phpcs:ignore
		$info = is_array( $info ) ? $info : [];
		return [
			'code' => $code,
			'name' => (string) ( $info['name'] ?? 'logo' ),
			'w'    => (int) ( $info['w'] ?? 0 ),
			'h'    => (int) ( $info['h'] ?? 0 ),
			'orig' => (string) ( $info['orig'] ?? '' ),
			'user' => (int) ( $info['user'] ?? 0 ),
			'at'   => (string) ( $info['at'] ?? '' ),
		];
	}

	public static function exists( string $code ): bool {
		return null !== self::info( $code );
	}

	/** Where the cleaned PNG is read from (preview, cart, production view). */
	public static function url( string $code, bool $original = false ): string {
		return rest_url( self::NAMESPACE . '/logo-files/' . rawurlencode( $code ) . ( $original ? '/original' : '' ) );
	}

	/** The customer-facing bits for the template page and the production view. */
	public static function to_array( array $info ): array {
		return [
			'code'     => $info['code'],
			'name'     => $info['name'],
			'w'        => $info['w'],
			'h'        => $info['h'],
			'url'      => self::url( $info['code'] ),
			'original' => '' !== $info['orig'] ? self::url( $info['code'], true ) : '',
		];
	}

	/** First bytes → file type we accept as an original, else ''. */
	private static function sniff( string $path ): string {
		$head = (string) @file_get_contents( $path, false, null, 0, 1024 ); // phpcs:ignore
		if ( 0 === strpos( $head, "\x89PNG\r\n\x1a\n" ) ) {
			return 'png';
		}
		if ( 0 === strpos( $head, "\xFF\xD8\xFF" ) ) {
			return 'jpg';
		}
		if ( 0 === strpos( $head, 'RIFF' ) && 'WEBP' === substr( $head, 8, 4 ) ) {
			return 'webp';
		}
		if ( false !== strpos( $head, '%PDF-' ) ) {
			return 'pdf';
		}
		if ( preg_match( '/<svg[\s>]/i', $head ) ) {
			return 'svg';
		}
		return '';
	}

	private static function uploaded( $file ): bool {
		return is_array( $file ) && empty( $file['error'] ) && ! empty( $file['tmp_name'] ) && is_uploaded_file( $file['tmp_name'] );
	}

	/* ---------- REST ---------- */

	public function register_routes(): void {
		register_rest_route( self::NAMESPACE, '/logo-files', [
			[
				'methods'             => \WP_REST_Server::CREATABLE,
				'callback'            => [ $this, 'rest_upload' ],
				'permission_callback' => [ 'YeffoPrint_Rest_Security', 'guest_or_nonced_write' ],
			],
			[
				// The signed-in customer's saved logos.
				'methods'             => \WP_REST_Server::READABLE,
				'callback'            => [ $this, 'rest_mine' ],
				'permission_callback' => 'is_user_logged_in',
			],
		] );

		register_rest_route( self::NAMESPACE, '/logo-files/(?P<code>[A-Z0-9]{12})(?P<original>/original)?', [
			'methods'             => \WP_REST_Server::READABLE,
			'callback'            => [ $this, 'rest_serve' ],
			'permission_callback' => '__return_true',
		] );

		register_rest_route( self::NAMESPACE, '/logo-files/(?P<code>[A-Z0-9]{12})/forget', [
			'methods'             => \WP_REST_Server::CREATABLE,
			'callback'            => [ $this, 'rest_forget' ],
			'permission_callback' => [ 'YeffoPrint_Rest_Security', 'guest_or_nonced_write' ],
		] );
	}

	public function rest_upload( \WP_REST_Request $request ) {
		$user_id = get_current_user_id();
		if ( class_exists( 'YeffoPrint_Spam_Guard' ) && YeffoPrint_Spam_Guard::over_limit( 'logo-files', $user_id ? 60 : 20, HOUR_IN_SECONDS ) ) {
			YeffoPrint_Spam_Guard::record( 'logo-files', 'Too many logo uploads from one connection', '' );
			return new \WP_Error( 'yeffoprint_rate_limited', __( 'Too many uploads recently. Please wait a few minutes and try again.', 'yeffoprint-core' ), [ 'status' => 429 ] );
		}

		$files = $request->get_file_params();
		$png   = $files['file'] ?? null;
		if ( ! self::uploaded( $png ) ) {
			return new \WP_Error( 'yeffoprint_logo_missing', __( 'Please choose your logo file.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}
		if ( (int) $png['size'] > self::MAX_PNG_BYTES || 'png' !== self::sniff( $png['tmp_name'] ) ) {
			return new \WP_Error( 'yeffoprint_logo_type', __( 'That logo could not be read. Try a PNG, JPG or SVG file.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}
		$size = @getimagesize( $png['tmp_name'] ); // phpcs:ignore
		if ( ! $size || $size[0] < 1 || $size[1] < 1 || $size[0] > self::MAX_SIDE || $size[1] > self::MAX_SIDE ) {
			return new \WP_Error( 'yeffoprint_logo_size', __( 'That logo is too big to use. Try a smaller copy (under 6000 px).', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}

		$dir  = self::dir();
		$code = '';
		for ( $i = 0; $i < 5 && '' === $code; $i++ ) {
			$try = strtoupper( substr( str_replace( [ '+', '/', '=' ], '', base64_encode( random_bytes( 18 ) ) ), 0, 12 ) );
			if ( self::valid_code( $try ) && ! file_exists( $dir . '/' . $try . '.png' ) ) {
				$code = $try;
			}
		}
		if ( '' === $code || ! @move_uploaded_file( $png['tmp_name'], $dir . '/' . $code . '.png' ) ) { // phpcs:ignore
			return new \WP_Error( 'yeffoprint_logo_failed', __( 'Couldn’t save your logo. Please try again.', 'yeffoprint-core' ), [ 'status' => 500 ] );
		}
		@chmod( $dir . '/' . $code . '.png', 0644 ); // phpcs:ignore

		// The customer's own file, untouched, for Jeff to download.
		$orig = '';
		$raw  = $files['original'] ?? null;
		if ( self::uploaded( $raw ) && (int) $raw['size'] <= self::MAX_ORIG_BYTES ) {
			$ext = self::sniff( $raw['tmp_name'] );
			if ( '' !== $ext && @move_uploaded_file( $raw['tmp_name'], $dir . '/' . $code . '-orig.' . $ext ) ) { // phpcs:ignore
				$orig = $ext;
			}
		}

		$name = sanitize_file_name( (string) pathinfo( (string) ( $raw['name'] ?? $png['name'] ?? 'logo' ), PATHINFO_FILENAME ) );
		$info = [
			'name' => mb_substr( '' !== $name ? $name : 'logo', 0, 60 ),
			'w'    => (int) $size[0],
			'h'    => (int) $size[1],
			'orig' => $orig,
			'user' => $user_id,
			'at'   => gmdate( 'c' ),
		];
		@file_put_contents( $dir . '/' . $code . '.json', wp_json_encode( $info ) ); // phpcs:ignore

		if ( $user_id && '0' !== (string) $request->get_param( 'save' ) ) {
			self::remember( $user_id, $code );
		}

		return rest_ensure_response( [ 'logo' => self::to_array( self::info( $code ) ) ] );
	}

	public function rest_mine() {
		$out = [];
		foreach ( self::saved_codes( get_current_user_id() ) as $code ) {
			$info = self::info( $code );
			if ( $info ) {
				$out[] = self::to_array( $info );
			}
		}
		return rest_ensure_response( [ 'logos' => $out ] );
	}

	/** Drops a logo from the customer's saved list (the file stays for orders that use it). */
	public function rest_forget( \WP_REST_Request $request ) {
		$user_id = get_current_user_id();
		if ( $user_id ) {
			$codes = array_values( array_diff( self::saved_codes( $user_id ), [ (string) $request['code'] ] ) );
			update_user_meta( $user_id, self::USER_META, $codes );
		}
		return rest_ensure_response( [ 'ok' => true ] );
	}

	public function rest_serve( \WP_REST_Request $request ) {
		$info = self::info( (string) $request['code'] );
		if ( ! $info ) {
			return new \WP_Error( 'yeffoprint_logo_not_found', __( 'Logo not found.', 'yeffoprint-core' ), [ 'status' => 404 ] );
		}
		$original = ! empty( $request['original'] );
		if ( $original && '' === $info['orig'] ) {
			return new \WP_Error( 'yeffoprint_logo_not_found', __( 'The original file wasn’t kept for this logo.', 'yeffoprint-core' ), [ 'status' => 404 ] );
		}
		$path = self::dir() . '/' . $info['code'] . ( $original ? '-orig.' . $info['orig'] : '.png' );
		if ( ! is_file( $path ) ) {
			return new \WP_Error( 'yeffoprint_logo_not_found', __( 'Logo not found.', 'yeffoprint-core' ), [ 'status' => 404 ] );
		}

		while ( ob_get_level() ) {
			ob_end_clean();
		}
		status_header( 200 );
		header( 'X-Content-Type-Options: nosniff' );
		header( 'Cache-Control: public, max-age=31536000, immutable' );
		header( 'Access-Control-Allow-Origin: *' );
		if ( $original ) {
			// Never rendered by the browser (an SVG could carry script): download only.
			header( 'Content-Type: application/octet-stream' );
			header( 'Content-Disposition: attachment; filename="' . $info['name'] . '-original.' . $info['orig'] . '"' );
		} else {
			header( 'Content-Type: image/png' );
			header( 'Content-Disposition: inline; filename="' . $info['name'] . '.png"' );
		}
		header( 'Content-Length: ' . filesize( $path ) );
		readfile( $path ); // phpcs:ignore WordPress.WP.AlternativeFunctions.file_system_operations_readfile
		exit;
	}

	/* ---------- Saved to the account ---------- */

	public static function saved_codes( int $user_id ): array {
		$codes = get_user_meta( $user_id, self::USER_META, true );
		return is_array( $codes ) ? array_values( array_filter( array_map( 'strval', $codes ), [ __CLASS__, 'valid_code' ] ) ) : [];
	}

	public static function remember( int $user_id, string $code ): void {
		$codes = array_values( array_diff( self::saved_codes( $user_id ), [ $code ] ) );
		array_unshift( $codes, $code );
		update_user_meta( $user_id, self::USER_META, array_slice( $codes, 0, self::MAX_SAVED ) );
	}

	/* ---------- The label field's value ---------- */

	/**
	 * The `logo` field's value: CODE|spot|size|color[|anyway].
	 * size s / m / l; color orig (the logo as uploaded) or text (one
	 * color, the label's text pick); `anyway` marks a file the
	 * customer kept after a "may print blurry" warning.
	 *
	 * @return array{code:string,spot:string,size:string,color:string,anyway:bool}|null
	 */
	public static function parse( string $value ): ?array {
		if ( ! preg_match( '/^([A-Z0-9]{12})\|([a-z0-9-]{1,30})\|(s|m|l)\|(orig|text)(\|anyway)?$/', trim( $value ), $m ) ) {
			return null;
		}
		return [
			'code'   => $m[1],
			'spot'   => $m[2],
			'size'   => $m[3],
			'color'  => $m[4],
			'anyway' => ! empty( $m[5] ),
		];
	}

	/** A submitted value, kept only if it's well formed, names one of the field's spots and its file exists. */
	public static function sanitize_value( array $field, string $raw ): string {
		$logo = self::parse( $raw );
		if ( ! $logo || ! self::exists( $logo['code'] ) ) {
			return '';
		}
		$spots = array_column( (array) ( $field['options'] ?? [] ), 'key' );
		if ( $spots && ! in_array( $logo['spot'], $spots, true ) ) {
			return '';
		}
		return trim( $raw );
	}

	/** "Top right · M" (+ "· one color", "· low-res, kept anyway"). */
	public static function display( array $field, string $value ): string {
		$logo = self::parse( $value );
		if ( ! $logo ) {
			return $value;
		}
		$spot = self::spot_label( $logo['spot'] );
		foreach ( (array) ( $field['options'] ?? [] ) as $option ) {
			if ( ( $option['key'] ?? '' ) === $logo['spot'] ) {
				$spot = (string) $option['label'];
			}
		}
		$parts = [ $spot, strtoupper( $logo['size'] ) ];
		if ( 'text' === $logo['color'] ) {
			$parts[] = __( 'text color', 'yeffoprint-core' );
		}
		if ( $logo['anyway'] ) {
			$parts[] = __( 'low-res, kept anyway', 'yeffoprint-core' );
		}
		return implode( ' · ', $parts );
	}

	/** `top-right` → "Top right". */
	public static function spot_label( string $spot ): string {
		return ucfirst( str_replace( '-', ' ', $spot ) );
	}
}
