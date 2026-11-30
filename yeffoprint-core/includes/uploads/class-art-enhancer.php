<?php
/**
 * "Enhance my art" on the Sticker Designer (designer idea A, direct
 * request): a low-resolution upload is redrawn at print size by an
 * AI upscaler (Real-ESRGAN on Replicate, about half a cent a run),
 * saved as a new upload, and printed instead of the original. The
 * customer's original stays on the order too, so production sees both.
 *
 * Off until a Replicate API token is pasted in Settings › Integrations ›
 * Sticker art Enhance; the designer only offers the button when it's on.
 * Guarded by a per-visitor hourly limit and a site-wide daily cap so a
 * script can't run up the bill.
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Art_Enhancer {

	public const TOKEN_OPTION     = 'yeffoprint_replicate_api_token';
	public const DAILY_CAP_OPTION = 'yeffoprint_art_enhance_daily_cap';
	private const DAILY_CAP_DEFAULT = 100;
	private const VISITOR_LIMIT   = 6;   // Per IP, per hour.
	private const MODEL           = 'nightmareai/real-esrgan';
	private const MAX_INPUT_PX    = 1500; // Bigger art doesn't need it (and the model runs out of memory).
	private const MAX_OUTPUT_PX   = 6000;

	public function __construct() {
		add_action( 'rest_api_init', [ $this, 'register_routes' ] );
	}

	public function register_routes(): void {
		register_rest_route( 'yeffoprint-core/v1', '/custom-stickers/enhance', [
			'methods'             => \WP_REST_Server::CREATABLE,
			'callback'            => [ $this, 'enhance' ],
			'permission_callback' => [ 'YeffoPrint_Rest_Security', 'guest_or_nonced_write' ],
		] );
	}

	public static function is_enabled(): bool {
		return '' !== self::token();
	}

	private static function token(): string {
		if ( defined( 'YEFFOPRINT_REPLICATE_API_TOKEN' ) && YEFFOPRINT_REPLICATE_API_TOKEN ) {
			return (string) YEFFOPRINT_REPLICATE_API_TOKEN;
		}
		return trim( (string) get_option( self::TOKEN_OPTION, '' ) );
	}

	/** For the admin Settings screen: never the token itself. */
	public static function settings(): array {
		return [
			'token_set'   => '' !== self::token(),
			'daily_cap'   => (int) get_option( self::DAILY_CAP_OPTION, self::DAILY_CAP_DEFAULT ),
			'used_today'  => (int) get_transient( self::day_key() ),
		];
	}

	/** A blank token keeps the saved one; "clear" removes it. */
	public static function save_settings( array $params ): void {
		if ( ! empty( $params['replicate_token_clear'] ) ) {
			update_option( self::TOKEN_OPTION, '', false );
		}
		$token = trim( (string) ( $params['replicate_token'] ?? '' ) );
		if ( '' !== $token ) {
			update_option( self::TOKEN_OPTION, sanitize_text_field( $token ), false );
		}
		if ( array_key_exists( 'art_enhance_daily_cap', $params ) ) {
			update_option( self::DAILY_CAP_OPTION, max( 0, min( 5000, (int) $params['art_enhance_daily_cap'] ) ) );
		}
	}

	private static function day_key(): string {
		return 'yp_enhance_day_' . gmdate( 'Ymd' );
	}

	public function enhance( \WP_REST_Request $request ) {
		if ( ! self::is_enabled() ) {
			return new \WP_Error( 'yeffoprint_enhance_off', __( 'Enhance isn’t available right now.', 'yeffoprint-core' ), [ 'status' => 503 ] );
		}

		$upload_id = absint( $request->get_param( 'upload_id' ) );
		$file      = $upload_id ? get_attached_file( $upload_id ) : '';
		$mime      = $upload_id ? (string) get_post_mime_type( $upload_id ) : '';
		// Only a fresh, unattached PNG/JPG from the designer's own upload step.
		$post = $upload_id ? get_post( $upload_id ) : null;
		if ( ! $post || 'attachment' !== $post->post_type || $post->post_parent || ! in_array( $mime, [ 'image/png', 'image/jpeg' ], true ) || ! $file || ! is_readable( $file )
			|| strtotime( $post->post_date_gmt . ' UTC' ) < time() - DAY_IN_SECONDS ) {
			return new \WP_Error( 'yeffoprint_enhance_file', __( 'Only a PNG or JPG you just uploaded can be enhanced.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}

		$size = wp_getimagesize( $file );
		if ( ! $size || max( $size[0], $size[1] ) > self::MAX_INPUT_PX ) {
			return new \WP_Error( 'yeffoprint_enhance_big', __( 'This file is already large enough to print sharp.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}

		$limited = $this->check_limits();
		if ( is_wp_error( $limited ) ) {
			return $limited;
		}

		// 2× or 4×, whichever reaches the pixels the sticker needs.
		$target = max( 1, (int) $request->get_param( 'target_px' ) );
		$long   = max( $size[0], $size[1] );
		$scale  = $long * 2 >= $target ? 2 : 4;
		while ( $scale > 2 && $long * $scale > self::MAX_OUTPUT_PX ) {
			$scale = 2;
		}

		$output = $this->run_model( $file, $mime, $scale );
		if ( is_wp_error( $output ) ) {
			return $output;
		}

		$saved = $this->save_output( $output, $post );
		if ( is_wp_error( $saved ) ) {
			return $saved;
		}

		$meta = wp_get_attachment_metadata( $saved );
		return rest_ensure_response( [
			'id'     => $saved,
			'url'    => wp_get_attachment_url( $saved ),
			'width'  => (int) ( $meta['width'] ?? $size[0] * $scale ),
			'height' => (int) ( $meta['height'] ?? $size[1] * $scale ),
		] );
	}

	private function check_limits(): ?\WP_Error {
		$cap  = (int) get_option( self::DAILY_CAP_OPTION, self::DAILY_CAP_DEFAULT );
		$used = (int) get_transient( self::day_key() );
		if ( $used >= $cap ) {
			return new \WP_Error( 'yeffoprint_enhance_cap', __( 'Enhance is busy today. Please try again tomorrow, or upload a bigger file.', 'yeffoprint-core' ), [ 'status' => 429 ] );
		}

		$ip = isset( $_SERVER['REMOTE_ADDR'] ) ? sanitize_text_field( wp_unslash( $_SERVER['REMOTE_ADDR'] ) ) : '';
		if ( '' !== $ip ) {
			$key   = 'yp_enhance_ip_' . md5( $ip );
			$count = (int) get_transient( $key );
			if ( $count >= self::VISITOR_LIMIT ) {
				return new \WP_Error( 'yeffoprint_enhance_rate', __( 'You’ve enhanced a lot of art in the last hour. Please try again a bit later.', 'yeffoprint-core' ), [ 'status' => 429 ] );
			}
			set_transient( $key, $count + 1, HOUR_IN_SECONDS );
		}

		set_transient( self::day_key(), $used + 1, DAY_IN_SECONDS );
		return null;
	}

	/** @return string|\WP_Error The upscaled image's URL on Replicate. */
	private function run_model( string $file, string $mime, int $scale ) {
		$headers = [
			'Authorization' => 'Bearer ' . self::token(),
			'Content-Type'  => 'application/json',
		];

		// Latest model version, looked up once a day.
		$version = get_transient( 'yp_enhance_version' );
		if ( ! $version ) {
			$res  = wp_remote_get( 'https://api.replicate.com/v1/models/' . self::MODEL, [ 'headers' => $headers, 'timeout' => 15 ] );
			$body = json_decode( (string) wp_remote_retrieve_body( $res ), true );
			$version = is_array( $body ) ? (string) ( $body['latest_version']['id'] ?? '' ) : '';
			if ( ! $version ) {
				return $this->failed( 'model lookup: ' . ( is_wp_error( $res ) ? $res->get_error_message() : wp_remote_retrieve_response_code( $res ) ) );
			}
			set_transient( 'yp_enhance_version', $version, DAY_IN_SECONDS );
		}

		// phpcs:ignore WordPress.WP.AlternativeFunctions.file_get_contents_file_get_contents -- Local upload.
		$data = 'data:' . $mime . ';base64,' . base64_encode( (string) file_get_contents( $file ) );
		$res  = wp_remote_post( 'https://api.replicate.com/v1/predictions', [
			'headers' => $headers + [ 'Prefer' => 'wait=55' ],
			'timeout' => 60,
			'body'    => wp_json_encode( [
				'version' => $version,
				'input'   => [ 'image' => $data, 'scale' => $scale, 'face_enhance' => false ],
			] ),
		] );
		$prediction = json_decode( (string) wp_remote_retrieve_body( $res ), true );
		if ( ! is_array( $prediction ) || empty( $prediction['id'] ) ) {
			return $this->failed( 'start: ' . ( is_wp_error( $res ) ? $res->get_error_message() : wp_remote_retrieve_response_code( $res ) ) );
		}

		// "Prefer: wait" usually returns the finished result; otherwise poll briefly.
		$deadline = time() + 50;
		while ( in_array( $prediction['status'] ?? '', [ 'starting', 'processing' ], true ) && time() < $deadline ) {
			sleep( 2 );
			$poll       = wp_remote_get( 'https://api.replicate.com/v1/predictions/' . rawurlencode( $prediction['id'] ), [ 'headers' => $headers, 'timeout' => 15 ] );
			$prediction = json_decode( (string) wp_remote_retrieve_body( $poll ), true ) ?: [];
		}

		$output = $prediction['output'] ?? '';
		if ( is_array( $output ) ) {
			$output = (string) reset( $output );
		}
		if ( 'succeeded' !== ( $prediction['status'] ?? '' ) || ! $output || 0 !== strpos( (string) $output, 'https://' ) ) {
			return $this->failed( 'status: ' . ( $prediction['status'] ?? '?' ) . ' ' . substr( (string) ( $prediction['error'] ?? '' ), 0, 200 ) );
		}

		return (string) $output;
	}

	/** @return int|\WP_Error Attachment ID of the enhanced copy. */
	private function save_output( string $url, \WP_Post $original ) {
		require_once ABSPATH . 'wp-admin/includes/file.php';
		require_once ABSPATH . 'wp-admin/includes/media.php';
		require_once ABSPATH . 'wp-admin/includes/image.php';

		$tmp = download_url( $url, 60 );
		if ( is_wp_error( $tmp ) ) {
			return $this->failed( 'download: ' . $tmp->get_error_message() );
		}
		if ( filesize( $tmp ) > 40 * MB_IN_BYTES ) {
			wp_delete_file( $tmp );
			return $this->failed( 'output too large' );
		}

		$name   = sanitize_file_name( pathinfo( (string) get_attached_file( $original->ID ), PATHINFO_FILENAME ) ) . '-enhanced.png';
		$result = wp_handle_sideload( [ 'name' => $name, 'tmp_name' => $tmp ], [ 'test_form' => false, 'mimes' => [ 'png' => 'image/png', 'jpg|jpeg' => 'image/jpeg' ] ] );
		if ( isset( $result['error'] ) ) {
			wp_delete_file( $tmp );
			return $this->failed( 'save: ' . $result['error'] );
		}

		$id = wp_insert_attachment( [
			'post_mime_type' => $result['type'],
			'post_title'     => pathinfo( $result['file'], PATHINFO_FILENAME ),
			'post_status'    => 'inherit',
			'post_content'   => '',
		], $result['file'] );
		if ( is_wp_error( $id ) ) {
			wp_delete_file( $result['file'] );
			return $this->failed( 'attachment: ' . $id->get_error_message() );
		}
		wp_update_attachment_metadata( $id, wp_generate_attachment_metadata( $id, $result['file'] ) );
		update_post_meta( $id, '_yp_enhanced_from', $original->ID );

		return $id;
	}

	private function failed( string $detail ): \WP_Error {
		if ( function_exists( 'wc_get_logger' ) ) {
			wc_get_logger()->warning( 'Sticker art Enhance failed: ' . $detail, [ 'source' => 'yeffoprint-enhance' ] );
		}
		return new \WP_Error( 'yeffoprint_enhance_failed', __( 'We couldn’t enhance this file right now. You can keep it as is or upload a bigger one.', 'yeffoprint-core' ), [ 'status' => 502 ] );
	}
}
