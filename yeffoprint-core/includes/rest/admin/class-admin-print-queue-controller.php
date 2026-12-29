<?php
/**
 * Print station for shipping labels (direct request: "is there a way to
 * somehow connect my label printer to the site so I can print shipping
 * labels from my phone?" — the printer is USB only, and Jeff asked for a
 * free option).
 *
 * A phone can't reach a USB printer, but the computer it's plugged into
 * can. "Send to label printer" on a phone adds a job here and the
 * Windows station script (below) on that computer prints it. (The
 * first version was a Chrome kiosk page polling this queue; removed
 * 2026-12-16 once the script was working on the print PC.)
 *
 * - `GET  /admin/next/print-queue` — recent jobs and whether the
 *   station is online.
 * - `POST /admin/next/print-queue` — `{ order_id, tracking_number, kind }`
 *   queues one of that order's Shippo labels ('label') or its customs
 *   invoice ('invoice').
 * - `POST /admin/next/print-queue/{id}` — `{ status }` printed / failed /
 *   cancelled.
 * - `GET  /admin/next/print-queue/{id}/file` — the label PDF itself,
 *   served from this site for the station to download. The URL is
 *   looked up from the order's own saved labels, never taken from the
 *   request.
 *
 * Jobs live in one small option (the last MAX_JOBS); there is one shop
 * and one printer, so nothing heavier is needed.
 *
 * Windows station script (direct request: "Is there a powershell script
 * or a small windows app that can run all the time rather than relying
 * on chrome kiosk mode? Can it help with versaworks hot printing?"; Jeff
 * picked one PowerShell station script). station/YeffoPrint-Station.ps1
 * runs in the tray on the print PC and signs in with a station key
 * (X-YP-Station-Key, made on the Print station page, stored hashed),
 * not a browser session:
 * - it prints shipping labels to the label printer picked on the page;
 * - "Send to printer" in the Production view uploads each material's
 *   sheet PDF here as a 'sheet' job (in chunks, so PHP's upload limit
 *   never matters) and the script drops it into that material's
 *   VersaWorks hot folder, set on the page.
 * - `GET/POST /admin/next/print-queue/setup` — key, printer, hot folders.
 * - `POST /admin/next/print-queue/station` — the script reports its
 *   computer name, printers and version.
 * - `POST /admin/next/print-queue/sheet`, `/sheet/{id}/chunk` — upload.
 * - `GET /station/script|install` — the script itself (no secrets in it),
 *   for the one-line install and its own hourly self-update.
 *
 * Station app (direct request 2026-12-16: "Is there any way to have a
 * little app on the windows PC that runs the powershell script/versaworks
 * ... Could everything get built into this little app?"; Jeff picked a
 * real Windows app). station-app/ in the repository builds
 * YeffoPrintStation.exe; a GitHub workflow publishes it as a release
 * when Prod changes. It uses the same key and jobs as the script, plus
 * Scan-to-pack (class-admin-pack-controller.php) with auto-bought labels.
 * - `GET /station/app` — the app version this site expects and where to
 *   download it (the installer and the app's own update check).
 * - The install line now installs the app; the script stays served at
 *   /station/script as a fallback until the app has run on the print PC.
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Admin_Print_Queue_Controller {

	private const NAMESPACE = 'yeffoprint-core/v1';

	public const QUEUE_OPTION = 'yeffoprint_print_queue';

	private const MAX_JOBS = 30;

	/** A station that checked in within this many seconds counts as online. */
	private const ONLINE_SECONDS = 45;

	/** Script station: hashed key, last check-in, what it reported, its settings. */
	public const STATION_KEY_OPTION = 'yeffoprint_print_station_key';

	public const SCRIPT_SEEN_OPTION = 'yeffoprint_print_station_script_seen';

	public const SCRIPT_INFO_OPTION = 'yeffoprint_print_station_script_info';

	public const SETUP_OPTION = 'yeffoprint_print_station_setup';

	/** Sheet PDFs are kept this long (for "Again"), then deleted. */
	private const SHEET_KEEP_SECONDS = 3 * DAY_IN_SECONDS;

	private const SHEET_MAX_BYTES = 300 * MB_IN_BYTES;

	// Small enough for nginx's default 1 MB body limit and PHP's post_max_size.
	private const CHUNK_MAX_BYTES = 900 * KB_IN_BYTES;

	/** Order meta: when a packing slip job was queued for the station. */
	public const SLIP_META = '_yp_station_slip_queued';

	/** First station script version that prints packing slips itself. */
	private const SLIP_STATION_VERSION = '1.1.0';

	/**
	 * First station app that puts a remake's own barcode ("P1188R1") on
	 * its slip. An older one would print the original order's barcode and
	 * open the wrong box, so remake slips wait for the update.
	 */
	private const REMAKE_SLIP_STATION_VERSION = '3.3.0';

	/** Set once slips were queued for the remakes made before remakes had them. */
	private const REMAKE_SLIPS_OPTION = 'yeffoprint_remake_slips_caught_up';

	/**
	 * The station app this site expects (station-app/YeffoPrintStation.csproj
	 * <Version>; site-check compares them). The release workflow publishes
	 * it as tag station-v<version>.
	 */
	public const APP_VERSION = '3.5.0';

	private const APP_RELEASE_URL = 'https://github.com/yeffo-boop/Yeffoprint/releases/download/station-v%s/YeffoPrintStation.exe';

	/** Default most an auto-bought label may cost before the station asks. */
	public const AUTO_SHIP_MAX_DEFAULT = 25.0;

	/** @var self|null */
	private static $instance = null;

	public static function instance(): ?self {
		return self::$instance;
	}

	public function __construct() {
		self::$instance = $this;
		add_action( 'rest_api_init', [ $this, 'register_routes' ] );
		// A packing slip prints on the station when an order is paid.
		add_action( 'woocommerce_payment_complete', [ $this, 'queue_slip_for_paid_order' ], 30 );
		add_action( 'woocommerce_order_status_changed', [ $this, 'queue_slip_on_status' ], 30, 4 );
	}

	public function register_routes(): void {
		register_rest_route( self::NAMESPACE, '/admin/next/print-queue', [
			[
				'methods'             => \WP_REST_Server::READABLE,
				'callback'            => [ $this, 'list_jobs' ],
				'permission_callback' => [ $this, 'station_or_admin' ],
			],
			[
				'methods'             => \WP_REST_Server::CREATABLE,
				'callback'            => [ $this, 'add_job' ],
				'permission_callback' => [ 'YeffoPrint_Rest_Security', 'admin_write' ],
			],
		] );

		register_rest_route( self::NAMESPACE, '/admin/next/print-queue/setup', [
			[
				'methods'             => \WP_REST_Server::READABLE,
				'callback'            => [ $this, 'get_setup' ],
				'permission_callback' => [ 'YeffoPrint_Rest_Security', 'admin_write' ],
			],
			[
				'methods'             => \WP_REST_Server::CREATABLE,
				'callback'            => [ $this, 'save_setup' ],
				'permission_callback' => [ 'YeffoPrint_Rest_Security', 'admin_write' ],
			],
		] );

		register_rest_route( self::NAMESPACE, '/admin/next/print-queue/station', [
			'methods'             => \WP_REST_Server::CREATABLE,
			'callback'            => [ $this, 'station_report' ],
			'permission_callback' => [ $this, 'station_only' ],
		] );

		register_rest_route( self::NAMESPACE, '/admin/next/print-queue/sheet', [
			'methods'             => \WP_REST_Server::CREATABLE,
			'callback'            => [ $this, 'add_sheet' ],
			'permission_callback' => [ 'YeffoPrint_Rest_Security', 'admin_write' ],
		] );

		// Before the /{id} route below, which would match "sticker" too.
		register_rest_route( self::NAMESPACE, '/admin/next/print-queue/sticker', [
			'methods'             => \WP_REST_Server::CREATABLE,
			'callback'            => [ $this, 'add_sticker' ],
			'permission_callback' => [ 'YeffoPrint_Rest_Security', 'admin_write' ],
		] );

		register_rest_route( self::NAMESPACE, '/admin/next/print-queue/sheet/(?P<id>[a-z0-9]+)/chunk', [
			'methods'             => \WP_REST_Server::CREATABLE,
			'callback'            => [ $this, 'sheet_chunk' ],
			'permission_callback' => [ 'YeffoPrint_Rest_Security', 'admin_write' ],
		] );

		register_rest_route( self::NAMESPACE, '/admin/next/print-queue/(?P<id>[a-z0-9]+)', [
			'methods'             => \WP_REST_Server::CREATABLE,
			'callback'            => [ $this, 'update_job' ],
			'permission_callback' => [ $this, 'station_or_admin' ],
		] );

		register_rest_route( self::NAMESPACE, '/admin/next/print-queue/(?P<id>[a-z0-9]+)/slip', [
			'methods'             => \WP_REST_Server::READABLE,
			'callback'            => [ $this, 'job_slip' ],
			'permission_callback' => [ $this, 'station_or_admin' ],
		] );

		register_rest_route( self::NAMESPACE, '/admin/next/print-queue/(?P<id>[a-z0-9]+)/file', [
			'methods'             => \WP_REST_Server::READABLE,
			'callback'            => [ $this, 'job_file' ],
			'permission_callback' => [ $this, 'station_or_admin' ],
		] );

		// The script itself: public, it holds no key or setting.
		register_rest_route( self::NAMESPACE, '/station/(?P<file>script|install)', [
			'methods'             => \WP_REST_Server::READABLE,
			'callback'            => [ $this, 'station_file' ],
			'permission_callback' => '__return_true',
		] );

		// Where the station app downloads from: public, no secrets.
		register_rest_route( self::NAMESPACE, '/station/app', [
			'methods'             => \WP_REST_Server::READABLE,
			'callback'            => [ $this, 'station_app' ],
			'permission_callback' => '__return_true',
		] );
	}

	/** `{ version, url }` for the station app. */
	public function station_app(): \WP_REST_Response {
		$response = rest_ensure_response( [
			'version' => self::APP_VERSION,
			'url'     => sprintf( self::APP_RELEASE_URL, self::APP_VERSION ),
		] );
		$response->header( 'Cache-Control', 'no-cache, must-revalidate, max-age=0' );
		return $response;
	}

	/* ---------- Who is asking ---------- */

	/** True when the request carries this shop's station key. */
	public static function request_is_station( \WP_REST_Request $request ): bool {
		$key  = (string) $request->get_header( 'X-YP-Station-Key' );
		$hash = (string) get_option( self::STATION_KEY_OPTION, '' );
		return '' !== $key && '' !== $hash && hash_equals( $hash, hash( 'sha256', $key ) );
	}

	/** Permission callback for other controllers: the station app, or staff. @return true|\WP_Error */
	public static function station_or_staff( \WP_REST_Request $request ) {
		return self::request_is_station( $request ) ? true : YeffoPrint_Rest_Security::admin_write( $request );
	}

	private function is_station( \WP_REST_Request $request ): bool {
		return self::request_is_station( $request );
	}

	/** @return true|\WP_Error */
	public function station_or_admin( \WP_REST_Request $request ) {
		return $this->is_station( $request ) ? true : YeffoPrint_Rest_Security::admin_write( $request );
	}

	/** @return true|\WP_Error */
	public function station_only( \WP_REST_Request $request ) {
		if ( $this->is_station( $request ) ) {
			return true;
		}
		return new \WP_Error( 'yeffoprint_station_key', __( 'This station key isn’t valid anymore. Make a new one on the Print station page.', 'yeffoprint-core' ), [ 'status' => 401 ] );
	}

	/* ---------- Jobs ---------- */

	private function jobs(): array {
		$jobs = get_option( self::QUEUE_OPTION, [] );
		return is_array( $jobs ) ? $jobs : [];
	}

	private function save_jobs( array $jobs ): void {
		$jobs = array_values( $jobs );
		// The last MAX_JOBS, plus any still waiting: a big order split into
		// many short sheets must not push out files that haven't printed.
		$oldest = count( $jobs ) - self::MAX_JOBS;
		$keep   = [];
		foreach ( $jobs as $i => $job ) {
			if ( $i >= $oldest || in_array( $job['status'] ?? '', [ 'pending', 'uploading' ], true ) ) {
				$keep[] = $job;
			}
		}
		$now = time();
		// Sheet PDFs leave the disk with their job, or after a few days.
		foreach ( $jobs as $job ) {
			if ( 'sheet' !== ( $job['kind'] ?? '' ) || empty( $job['file'] ) ) {
				continue;
			}
			$old      = $now - (int) strtotime( (string) $job['created'] ) > self::SHEET_KEEP_SECONDS;
			$stale    = 'uploading' === $job['status'] && $now - (int) strtotime( (string) $job['updated'] ) > HOUR_IN_SECONDS;
			$dropped  = ! in_array( $job, $keep, true );
			if ( $old || $stale || $dropped ) {
				$this->delete_sheet_file( $job );
			}
		}
		$keep = array_values( array_filter( $keep, static function ( array $job ) use ( $now ): bool {
			return ! ( 'uploading' === $job['status'] && $now - (int) strtotime( (string) $job['updated'] ) > HOUR_IN_SECONDS );
		} ) );
		foreach ( $keep as &$job ) {
			// A sent sheet whose file was cleared can't be sent "Again".
			if ( 'sheet' === ( $job['kind'] ?? '' ) && 'uploading' !== $job['status'] && ! empty( $job['file'] ) && ! is_file( $this->sheet_path( $job ) ) ) {
				$job['file'] = '';
			}
		}
		unset( $job );
		update_option( self::QUEUE_OPTION, $keep, false );
	}

	private function station_payload(): array {
		$script_seen   = (int) get_option( self::SCRIPT_SEEN_OPTION, 0 );
		$setup         = $this->setup();
		$script_on     = $script_seen && ( time() - $script_seen ) <= self::ONLINE_SECONDS;
		$script_labels = $script_on && $setup['print_labels'] && '' !== $setup['label_printer'];
		return [
			// Only the Windows script prints labels now (the Chrome
			// browser station was removed 2026-12-16).
			'station_online' => $script_labels,
			'script_online'  => $script_on,
			'script_labels'  => $script_labels,
			'script_seen'    => $script_seen ? gmdate( 'c', $script_seen ) : null,
		];
	}

	public function list_jobs( \WP_REST_Request $request ): \WP_REST_Response {
		$jobs    = $this->jobs();
		$station = $this->is_station( $request );

		if ( $station && $request->get_param( 'history' ) ) {
			// Station app 3.0 Queue tab: recent jobs, newest first, with
			// "Again" (POST print-queue/{id} status pending). Read only:
			// doesn't count as a check-in or hand out any job.
			return rest_ensure_response( [ 'jobs' => array_map( [ $this, 'public_job' ], array_slice( array_reverse( $jobs ), 0, 30 ) ) ] );
		}

		if ( $station ) {
			// The Windows script: every waiting job it is set up for, and its settings.
			update_option( self::SCRIPT_SEEN_OPTION, time(), false );
			$setup = $this->setup();
			$slips = $this->station_prints_slips( $request );
			$remake_slips = $slips && version_compare( (string) $request->get_header( 'X-YP-Station-Version' ), self::REMAKE_SLIP_STATION_VERSION, '>=' );
			if ( $remake_slips && ! get_option( self::REMAKE_SLIPS_OPTION ) ) {
				$this->catch_up_remake_slips();
				$jobs = $this->jobs();
			}
			$jobs  = array_values( array_filter( $jobs, static function ( array $job ) use ( $setup, $slips, $remake_slips ): bool {
				if ( 'pending' !== $job['status'] ) {
					return false;
				}
				if ( 'sheet' === ( $job['kind'] ?? '' ) ) {
					return true;
				}
				if ( 'slip' === ( $job['kind'] ?? '' ) ) {
					// An older station (before 1.1.0) can't draw slips; it
					// gets them once it updates itself.
					return empty( $job['remake'] ) ? $slips : $remake_slips;
				}
				return $setup['print_labels'] && '' !== $setup['label_printer'];
			} ) );
			return rest_ensure_response( array_merge( [
				'jobs'  => array_map( [ $this, 'public_job' ], $jobs ),
				'setup' => $setup,
			], $this->station_payload() ) );
		}

		return rest_ensure_response( array_merge( [ 'jobs' => array_map( [ $this, 'public_job' ], array_reverse( $jobs ) ) ], $this->station_payload() ) );
	}

	/** A job as sent out: never the file name on disk. */
	public function public_job( array $job ): array {
		if ( 'sheet' === ( $job['kind'] ?? '' ) ) {
			$job['has_file'] = ! empty( $job['file'] );
			unset( $job['file'], $job['sent_keys'], $job['sent_remakes'] );
		}
		return $job;
	}

	/* ---------- Station setup (Print station page) ---------- */

	public static function current_setup(): array {
		return self::$instance ? self::$instance->setup() : [];
	}

	private function setup(): array {
		$saved = get_option( self::SETUP_OPTION, [] );
		$saved = is_array( $saved ) ? $saved : [];
		$folders = [];
		foreach ( (array) ( $saved['hot_folders'] ?? [] ) as $material => $path ) {
			$material = sanitize_text_field( (string) $material );
			$path     = $this->clean_path( (string) $path );
			if ( '' !== $material && '' !== $path ) {
				$folders[ $material ] = $path;
			}
		}
		return [
			'print_labels'       => ! isset( $saved['print_labels'] ) || ! empty( $saved['print_labels'] ),
			'label_printer'      => sanitize_text_field( (string) ( $saved['label_printer'] ?? '' ) ),
			'hot_folders'        => (object) $folders,
			'default_hot_folder' => $this->clean_path( (string) ( $saved['default_hot_folder'] ?? '' ) ),
			// Packing slips print on the station itself, on by default
			// (direct request 2026-12-16). '' slip printer = label printer.
			'print_slips'        => ! isset( $saved['print_slips'] ) || ! empty( $saved['print_slips'] ),
			'slip_printer'       => sanitize_text_field( (string) ( $saved['slip_printer'] ?? '' ) ),
			// Station 1.0.0 started tools/packing-slips as a second script
			// when this was true; false makes an old station stop it.
			'packing_slips'      => false,
			// Station app: buy + print the Shippo label once a box is fully
			// scanned (direct request: "once an order is all verified, the
			// label is purchased automatically and printed"). Off until
			// switched on, since it spends real postage.
			'auto_ship'          => ! empty( $saved['auto_ship'] ),
			'auto_ship_max'      => isset( $saved['auto_ship_max'] ) && (float) $saved['auto_ship_max'] > 0 ? min( 500.0, round( (float) $saved['auto_ship_max'], 2 ) ) : self::AUTO_SHIP_MAX_DEFAULT,
		];
	}

	/** A Windows folder path as typed: trimmed, no quotes, no control characters. */
	private function clean_path( string $path ): string {
		$path = trim( preg_replace( '/[\x00-\x1f"<>|*?]/', '', $path ) );
		return substr( $path, 0, 260 );
	}

	/** Materials the shop sells, for the hot folder table. */
	private function materials(): array {
		$names = get_posts( [
			'post_type'      => 'yp_material',
			'post_status'    => 'publish',
			'posts_per_page' => 100,
			'orderby'        => 'title',
			'order'          => 'ASC',
			'fields'         => 'ids',
		] );
		$out = [];
		foreach ( $names as $id ) {
			$title = trim( wp_strip_all_tags( get_the_title( $id ) ) );
			if ( '' !== $title && ! in_array( $title, $out, true ) ) {
				$out[] = $title;
			}
		}
		return $out;
	}

	private function setup_payload(): array {
		$info = get_option( self::SCRIPT_INFO_OPTION, [] );
		return array_merge( [
			'setup'     => $this->setup(),
			'materials' => $this->materials(),
			'key_set'   => '' !== (string) get_option( self::STATION_KEY_OPTION, '' ),
			'script'    => is_array( $info ) ? $info : [],
			'install'   => rest_url( self::NAMESPACE . '/station/install' ),
			'app'       => self::APP_VERSION,
		], $this->station_payload() );
	}

	public function get_setup(): \WP_REST_Response {
		return rest_ensure_response( $this->setup_payload() );
	}

	/** `{ setup }` saves settings; `{ new_key: true }` makes a new station key (shown once). */
	public function save_setup( \WP_REST_Request $request ): \WP_REST_Response {
		$params = $request->get_json_params() ?: [];
		$key    = '';
		if ( ! empty( $params['new_key'] ) ) {
			$key = 'yps_' . wp_generate_password( 40, false, false );
			update_option( self::STATION_KEY_OPTION, hash( 'sha256', $key ), false );
		}
		if ( isset( $params['setup'] ) && is_array( $params['setup'] ) ) {
			$in      = $params['setup'];
			$current = $this->setup();
			$merged  = [
				'print_labels'       => array_key_exists( 'print_labels', $in ) ? ! empty( $in['print_labels'] ) : $current['print_labels'],
				'label_printer'      => array_key_exists( 'label_printer', $in ) ? (string) $in['label_printer'] : $current['label_printer'],
				'hot_folders'        => array_key_exists( 'hot_folders', $in ) ? (array) $in['hot_folders'] : (array) $current['hot_folders'],
				'default_hot_folder' => array_key_exists( 'default_hot_folder', $in ) ? (string) $in['default_hot_folder'] : $current['default_hot_folder'],
				'print_slips'        => array_key_exists( 'print_slips', $in ) ? ! empty( $in['print_slips'] ) : $current['print_slips'],
				'slip_printer'       => array_key_exists( 'slip_printer', $in ) ? (string) $in['slip_printer'] : $current['slip_printer'],
				'auto_ship'          => array_key_exists( 'auto_ship', $in ) ? ! empty( $in['auto_ship'] ) : $current['auto_ship'],
				'auto_ship_max'      => array_key_exists( 'auto_ship_max', $in ) ? (float) $in['auto_ship_max'] : $current['auto_ship_max'],
			];
			update_option( self::SETUP_OPTION, $merged, false );
		}
		return rest_ensure_response( array_merge( $this->setup_payload(), $key ? [ 'key' => $key ] : [] ) );
	}

	/** The script says hello: computer name, printers, version, packing slips. */
	public function station_report( \WP_REST_Request $request ): \WP_REST_Response {
		$params = $request->get_json_params() ?: [];
		$text   = static function ( $v, int $max = 120 ): string {
			return substr( sanitize_text_field( (string) $v ), 0, $max );
		};
		$printers = array_slice( array_values( array_filter( array_map( $text, (array) ( $params['printers'] ?? [] ) ) ) ), 0, 40 );
		$folders  = [];
		foreach ( array_slice( (array) ( $params['folders'] ?? [] ), 0, 60, true ) as $path => $ok ) {
			$folders[ $this->clean_path( (string) $path ) ] = (bool) $ok;
		}
		update_option( self::SCRIPT_INFO_OPTION, [
			'computer'       => $text( $params['computer'] ?? '' ),
			'version'        => $text( $params['version'] ?? '', 40 ),
			'printers'       => $printers,
			'default'        => $text( $params['default_printer'] ?? '' ),
			'pdf_printer'    => ! empty( $params['pdf_printer'] ),
			'folders'        => (object) $folders,
			'packing_slips'  => $text( $params['packing_slips'] ?? '', 200 ),
			// Station app: what it found for the barcode scanner.
			'scanner'        => $text( $params['scanner'] ?? '', 200 ),
			'reported'       => gmdate( 'c' ),
		], false );
		update_option( self::SCRIPT_SEEN_OPTION, time(), false );
		return rest_ensure_response( [ 'ok' => true, 'setup' => $this->setup() ] );
	}

	/** Serves station/YeffoPrint-Station.ps1 or the installer, as plain text. */
	public function station_file( \WP_REST_Request $request ) {
		$name = 'install' === $request['file'] ? 'Install-YeffoPrintStation.ps1' : 'YeffoPrint-Station.ps1';
		$path = YEFFOPRINT_CORE_PATH . 'station/' . $name;
		if ( ! is_readable( $path ) ) {
			return new \WP_Error( 'yeffoprint_station_missing', 'Not found.', [ 'status' => 404 ] );
		}
		nocache_headers();
		header( 'Content-Type: text/plain; charset=utf-8' );
		header( 'Content-Disposition: inline; filename="' . $name . '"' );
		$text = (string) file_get_contents( $path ); // phpcs:ignore WordPress.WP.AlternativeFunctions
		echo str_replace( '__YP_SITE__', esc_url_raw( untrailingslashit( home_url() ) ), $text ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- plain text script.
		exit;
	}

	/* ---------- Sheet PDFs (Production view "Send to printer") ---------- */

	private function sheet_dir(): string {
		$uploads = wp_upload_dir( null, false );
		$dir     = trailingslashit( $uploads['basedir'] ) . 'yeffoprint-print-jobs';
		if ( ! is_dir( $dir ) ) {
			wp_mkdir_p( $dir );
			// Served only through job_file(); the names are random too.
			file_put_contents( $dir . '/.htaccess', "Require all denied\nDeny from all\n" ); // phpcs:ignore WordPress.WP.AlternativeFunctions
			file_put_contents( $dir . '/index.php', "<?php // Silence.\n" ); // phpcs:ignore WordPress.WP.AlternativeFunctions
		}
		return $dir;
	}

	private function sheet_path( array $job ): string {
		$file = preg_replace( '/[^a-z0-9]/', '', (string) ( $job['file'] ?? '' ) );
		return '' === $file ? '' : $this->sheet_dir() . '/' . $file . '.pdf';
	}

	private function delete_sheet_file( array $job ): void {
		$path = $this->sheet_path( $job );
		if ( '' !== $path && is_file( $path ) ) {
			wp_delete_file( $path );
		}
	}

	/** `{ order_id, material, filename, size, pages, length_in }` starts an upload; returns the job. */
	public function add_sheet( \WP_REST_Request $request ) {
		$params = $request->get_json_params() ?: [];
		// A print run (#/print-runs) sends every order on the sheet; the job
		// is filed under the first one and lists the rest.
		$run_ids = array_values( array_unique( array_filter( array_map( 'absint', (array) ( $params['order_ids'] ?? [] ) ) ) ) );
		if ( $run_ids && empty( $params['order_id'] ) ) {
			$params['order_id'] = $run_ids[0];
		}
		$order  = function_exists( 'wc_get_order' ) ? wc_get_order( absint( $params['order_id'] ?? 0 ) ) : null;
		$size   = absint( $params['size'] ?? 0 );
		// A PDF already in the media library (e.g. a cut test file) goes
		// straight to the station: no browser upload needed.
		$attachment = absint( $params['attachment_id'] ?? 0 );
		$source     = '';
		if ( $attachment ) {
			$source = (string) get_attached_file( $attachment );
			if ( 'application/pdf' !== get_post_mime_type( $attachment ) || '' === $source || ! is_readable( $source ) ) {
				return new \WP_Error( 'yeffoprint_sheet_pdf', __( 'That media file isn’t a PDF.', 'yeffoprint-core' ), [ 'status' => 400 ] );
			}
			$size = (int) filesize( $source );
			if ( empty( $params['filename'] ) ) {
				$params['filename'] = wp_basename( $source );
			}
		}
		// A media library PDF may go without an order (a test file).
		if ( ! $order instanceof \WC_Order && ! $attachment ) {
			return new \WP_Error( 'yeffoprint_order_not_found', __( 'That order could not be found.', 'yeffoprint-core' ), [ 'status' => 404 ] );
		}
		$order = $order instanceof \WC_Order ? $order : null;
		if ( $size < 8 || $size > self::SHEET_MAX_BYTES ) {
			return new \WP_Error( 'yeffoprint_sheet_size', __( 'That print file is too big to send.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}
		$filename = sanitize_file_name( (string) ( $params['filename'] ?? '' ) );
		if ( '' === $filename || ! preg_match( '/\.pdf$/i', $filename ) ) {
			$filename = $order ? 'order-' . sanitize_file_name( (string) $order->get_order_number() ) . '-sheet.pdf' : 'print-file.pdf';
		}
		$number   = $order ? (string) $order->get_order_number() : __( 'test file', 'yeffoprint-core' );
		$customer = $order ? ( trim( $order->get_formatted_shipping_full_name() ) ?: trim( $order->get_formatted_billing_full_name() ) ) : $filename;
		if ( count( $run_ids ) > 1 ) {
			$numbers = [];
			foreach ( array_slice( $run_ids, 0, 40 ) as $run_id ) {
				$run_order = wc_get_order( $run_id );
				if ( $run_order instanceof \WC_Order ) {
					$numbers[] = (string) $run_order->get_order_number();
				}
			}
			$number   = implode( ', ', $numbers );
			/* translators: %d: number of orders on one print sheet */
			$customer = sprintf( __( 'Print run · %d orders', 'yeffoprint-core' ), count( $numbers ) );
		}
		$jobs   = $this->jobs();
		$job    = [
			'id'              => strtolower( wp_generate_password( 12, false, false ) ),
			'order_id'        => $order ? $order->get_id() : 0,
			'number'          => $number,
			'customer'        => $customer,
			'tracking_number' => '',
			'kind'            => 'sheet',
			'material'        => substr( sanitize_text_field( (string) ( $params['material'] ?? '' ) ), 0, 80 ),
			'filename'        => $filename,
			'size'            => $size,
			'received'        => 0,
			'pages'           => absint( $params['pages'] ?? 0 ),
			'length_in'       => round( (float) ( $params['length_in'] ?? 0 ), 1 ),
			'file'            => strtolower( wp_generate_password( 24, false, false ) ),
			'status'          => 'uploading',
			'note'            => '',
			'created'         => gmdate( 'c' ),
			'updated'         => gmdate( 'c' ),
			// Labels on the sheet by order, so finishing the upload can move
			// each order along (class-order-print-progress.php).
			'sent_keys'       => $this->sent_keys( $params, $order, $run_ids ),
			// Remake rows on a print run: { order_id: { R1: [keys] } }.
			'sent_remakes'    => self::sent_remakes( $params ),
		];
		if ( '' !== $source ) {
			if ( ! copy( $source, $this->sheet_path( $job ) ) ) {
				return new \WP_Error( 'yeffoprint_sheet_copy', __( 'That PDF couldn’t be copied for the station.', 'yeffoprint-core' ), [ 'status' => 500 ] );
			}
			$job['received'] = $size;
			$job['status']   = 'pending';
		}
		$jobs[] = $job;
		$this->save_jobs( $jobs );
		if ( 'pending' === $job['status'] ) {
			$this->record_sent( $job );
		}
		return rest_ensure_response( [ 'job' => $this->public_job( $job ), 'chunk' => self::CHUNK_MAX_BYTES ] );
	}

	/**
	 * `{ custom_order_id, remake, max_length_in }` (remake R1: only its
	 * copies, counted toward that remake instead of the order;
	 * max_length_in: longest file, more copies go in more files): a sticker, food label, pack, decal or skin's
	 * print file (YeffoPrint_Cut_Pdf: every copy ordered, laid out with
	 * its cut and perf lines) built here and queued straight for the
	 * station, which drops it in that material's VersaWorks hot folder
	 * (direct request 2026-12-16: "Everything that generates print ready
	 * with cutlines needs a send to versaworks button"). The order then
	 * counts that line as sent (class-order-print-progress.php).
	 */
	public function add_sticker( \WP_REST_Request $request ) {
		$params = $request->get_json_params() ?: [];
		$id     = absint( $params['custom_order_id'] ?? 0 );
		if ( ! $id || ! class_exists( 'YeffoPrint_Cut_Pdf' ) || ! YeffoPrint_Cut_Pdf::available( $id ) ) {
			return new \WP_Error( 'yeffoprint_sticker_pdf', __( 'This item has no print file to send.', 'yeffoprint-core' ), [ 'status' => 404 ] );
		}
		$info  = YeffoPrint_Cut_Pdf::job( $id );
		$order = $info['order_id'] ? wc_get_order( $info['order_id'] ) : null;
		if ( ! $order instanceof \WC_Order ) {
			return new \WP_Error( 'yeffoprint_order_not_found', __( 'That order could not be found.', 'yeffoprint-core' ), [ 'status' => 404 ] );
		}
		$remake = null;
		$rid    = strtoupper( sanitize_key( (string) ( $params['remake'] ?? '' ) ) );
		if ( '' !== $rid ) {
			$remake = YeffoPrint_Order_Remakes::sticker_job( $order, $rid, $id );
			if ( ! $remake ) {
				return new \WP_Error( 'yeffoprint_remake_missing', __( 'That remake could not be found.', 'yeffoprint-core' ), [ 'status' => 404 ] );
			}
			$info['copies'] = $remake['qty'];
		}
		// SVG art: the page draws the file and uploads it like any sheet.
		if ( ! $remake && YeffoPrint_Cut_Pdf::needs_browser( $id ) ) {
			$draw = array_values( array_filter( YeffoPrint_Order_Design_Sheet::run_stickers( $order ), static fn( array $s ): bool => $s['custom_order_id'] === $id && ! $s['own_file'] ) );
			if ( $draw ) {
				return rest_ensure_response( [
					'draw'   => $draw[0],
					'order'  => [ 'id' => $order->get_id(), 'number' => (string) $order->get_order_number(), 'customer' => $info['customer'] ],
					'copies' => $info['copies'],
				] );
			}
		}
		if ( function_exists( 'set_time_limit' ) ) {
			@set_time_limit( 120 ); // phpcs:ignore WordPress.PHP.NoSilencedErrors.Discouraged -- best effort on big orders.
		}
		$keys = [];
		foreach ( $order->get_items() as $item ) {
			if ( (int) $item->get_meta( '_yp_custom_order_id' ) === $id ) {
				$keys[] = 'sticker:' . $item->get_id();
			}
		}
		$max  = isset( $params['max_length_in'] ) ? max( 0.0, (float) $params['max_length_in'] ) : null;
		$pdfs = YeffoPrint_Cut_Pdf::build_files( $id, $remake || 1 !== count( $keys ) ? 0 : (int) substr( $keys[0], strlen( 'sticker:' ) ), $remake, $max );
		if ( is_wp_error( $pdfs ) ) {
			return $pdfs;
		}
		if ( array_filter( $pdfs, static fn( array $file ): bool => strlen( $file['pdf'] ) > self::SHEET_MAX_BYTES ) ) {
			return new \WP_Error( 'yeffoprint_sheet_size', __( 'That print file is too big to send.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}

		$name = ( $remake ? 'remake-' . strtolower( $remake['id'] ) . '-' : '' ) . YeffoPrint_Cut_Pdf::filename( $id );
		$jobs = $this->jobs();
		$made = [];
		foreach ( $pdfs as $i => $file ) {
			$last = $i === count( $pdfs ) - 1;
			$job  = [
				'id'              => strtolower( wp_generate_password( 12, false, false ) ),
				'order_id'        => $order->get_id(),
				'number'          => $remake ? $remake['number'] : (string) $order->get_order_number(),
				'customer'        => trim( $order->get_formatted_shipping_full_name() ) ?: trim( $order->get_formatted_billing_full_name() ),
				'tracking_number' => '',
				'kind'            => 'sheet',
				'material'        => substr( $info['material'], 0, 80 ),
				'filename'        => count( $pdfs ) > 1 ? preg_replace( '/\.pdf$/', '', $name ) . '-part-' . ( $i + 1 ) . '-of-' . count( $pdfs ) . '.pdf' : $name,
				'size'            => strlen( $file['pdf'] ),
				'received'        => strlen( $file['pdf'] ),
				'pages'           => 1,
				'length_in'       => round( $file['length_in'], 1 ),
				'file'            => strtolower( wp_generate_password( 24, false, false ) ),
				'status'          => 'pending',
				'note'            => '',
				'created'         => gmdate( 'c' ),
				'updated'         => gmdate( 'c' ),
				// All the files are queued together: the last one counts the line as sent.
				'sent_keys'       => $remake ? [] : [ (string) $order->get_id() => $last ? YeffoPrint_Order_Print_Progress::clean_keys( $keys ) : null ],
				'sent_remakes'    => $remake && $last ? [ (string) $order->get_id() => [ $remake['id'] => [ $remake['key'] ] ] ] : [],
				'alone'           => ! $remake && 1 === count( $keys ),
			];
			if ( false === file_put_contents( $this->sheet_path( $job ), $file['pdf'] ) ) { // phpcs:ignore WordPress.WP.AlternativeFunctions
				array_map( [ $this, 'delete_sheet_file' ], $made );
				return new \WP_Error( 'yeffoprint_sheet_copy', __( 'The print file couldn’t be saved for the station.', 'yeffoprint-core' ), [ 'status' => 500 ] );
			}
			$made[] = $job;
		}
		$this->save_jobs( array_merge( $jobs, $made ) );
		if ( $keys ) {
			$this->record_sent( $job );
		}
		return rest_ensure_response( array_merge( [ 'job' => $this->public_job( $job ), 'copies' => $info['copies'] ], $this->station_payload() ) );
	}

	/**
	 * `{ order_id: [keys] }` from the request's `sent_keys` (a print run) or
	 * `keys` (one order). An order without keys maps to null (the sheet
	 * finishes none of its labels), or to [] (every label on the sheet's
	 * material) when the page sent no keys at all.
	 */
	private function sent_keys( array $params, ?\WC_Order $order, array $run_ids ): array {
		$ids = $run_ids ?: ( $order ? [ $order->get_id() ] : [] );
		$out = [];
		$map     = is_array( $params['sent_keys'] ?? null ) ? $params['sent_keys'] : [];
		$remakes = self::sent_remakes( $params );
		$named   = isset( $params['sent_keys'] ) || isset( $params['keys'] );
		foreach ( array_slice( $ids, 0, 40 ) as $id ) {
			// An order that's only on the sheet for its remake: its own
			// labels weren't sent.
			if ( isset( $remakes[ (string) $id ] ) && ! isset( $map[ $id ] ) && ! isset( $map[ (string) $id ] ) ) {
				continue;
			}
			$keys = $map[ $id ] ?? $map[ (string) $id ] ?? ( 1 === count( $ids ) ? ( $params['keys'] ?? [] ) : [] );
			$keys = YeffoPrint_Order_Print_Progress::clean_keys( $keys );
			// A big label split over several files is finished by its last
			// one only; the files before it name no labels (null).
			$out[ (string) $id ] = $keys || ! $named ? $keys : null;
		}
		return $out;
	}

	/** @return array<string,array<string,string[]>> { order id: { R1: [label keys] } } */
	private static function sent_remakes( array $params ): array {
		$out = [];
		$map = is_array( $params['sent_remakes'] ?? null ) ? $params['sent_remakes'] : [];
		foreach ( array_slice( $map, 0, 40, true ) as $id => $rows ) {
			foreach ( (array) $rows as $remake => $keys ) {
				$remake = strtoupper( preg_replace( '/[^A-Za-z0-9]/', '', (string) $remake ) );
				if ( absint( $id ) && preg_match( '/^R\d{1,3}$/', $remake ) ) {
					$out[ (string) absint( $id ) ][ $remake ] = YeffoPrint_Order_Print_Progress::clean_keys( $keys );
				}
			}
		}
		return $out;
	}

	/** A sheet finished uploading: each of its orders moves along (In Production, Preparing for Shipment). */
	private function record_sent( array $job ): void {
		foreach ( (array) ( $job['sent_remakes'] ?? [] ) as $id => $rows ) {
			$order = wc_get_order( (int) $id );
			if ( $order instanceof \WC_Order && class_exists( 'YeffoPrint_Order_Remakes' ) ) {
				foreach ( (array) $rows as $remake => $keys ) {
					YeffoPrint_Order_Remakes::record_sent( $order, (string) $remake, (array) $keys );
				}
			}
		}
		foreach ( (array) ( $job['sent_keys'] ?? [] ) as $id => $keys ) {
			$order = wc_get_order( (int) $id );
			if ( $order instanceof \WC_Order ) {
				YeffoPrint_Order_Print_Progress::record( $order, null === $keys ? null : (array) $keys, (string) ( $job['material'] ?? '' ), ! empty( $job['alone'] ) );
			}
		}
	}

	/** Raw PDF bytes at `?offset=`; the last chunk queues the job for the station. */
	public function sheet_chunk( \WP_REST_Request $request ) {
		$jobs  = $this->jobs();
		$index = null;
		foreach ( $jobs as $i => $candidate ) {
			if ( $candidate['id'] === $request['id'] && 'sheet' === ( $candidate['kind'] ?? '' ) ) {
				$index = $i;
			}
		}
		if ( null === $index || 'uploading' !== $jobs[ $index ]['status'] ) {
			return new \WP_Error( 'yeffoprint_job_not_found', __( 'That print job could not be found.', 'yeffoprint-core' ), [ 'status' => 404 ] );
		}
		$job    = $jobs[ $index ];
		$body   = (string) $request->get_body();
		$offset = absint( $request->get_param( 'offset' ) );
		$path   = $this->sheet_path( $job );
		if ( '' === $path ) {
			return new \WP_Error( 'yeffoprint_job_not_found', __( 'That print job could not be found.', 'yeffoprint-core' ), [ 'status' => 404 ] );
		}
		$have   = is_file( $path ) ? (int) filesize( $path ) : 0;
		if ( '' === $body || strlen( $body ) > self::CHUNK_MAX_BYTES || $offset !== $have || $have + strlen( $body ) > (int) $job['size'] ) {
			return new \WP_Error( 'yeffoprint_sheet_chunk', __( 'Part of the print file went missing. Try Send to printer again.', 'yeffoprint-core' ), [ 'status' => 400, 'received' => $have ] );
		}
		if ( 0 === $offset && 0 !== strncmp( $body, '%PDF', 4 ) ) {
			return new \WP_Error( 'yeffoprint_sheet_pdf', __( 'That isn’t a PDF.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}
		file_put_contents( $path, $body, FILE_APPEND | LOCK_EX ); // phpcs:ignore WordPress.WP.AlternativeFunctions
		clearstatcache( true, $path );
		$job['received'] = (int) filesize( $path );
		$job['updated']  = gmdate( 'c' );
		if ( $job['received'] >= (int) $job['size'] ) {
			$job['status'] = 'pending';
		}
		// Re-read: other jobs may have changed while this chunk arrived.
		$jobs = $this->jobs();
		foreach ( $jobs as &$row ) {
			if ( $row['id'] === $job['id'] ) {
				$row = $job;
			}
		}
		unset( $row );
		$this->save_jobs( $jobs );
		if ( 'pending' === $job['status'] ) {
			$this->record_sent( $job );
		}
		return rest_ensure_response( array_merge( [ 'job' => $this->public_job( $job ) ], $this->station_payload() ) );
	}

	/** @return \WP_REST_Response|\WP_Error */
	public function add_job( \WP_REST_Request $request ) {
		$params   = $request->get_json_params() ?: [];
		$order    = function_exists( 'wc_get_order' ) ? wc_get_order( absint( $params['order_id'] ?? 0 ) ) : null;
		$tracking = sanitize_text_field( (string) ( $params['tracking_number'] ?? '' ) );
		$kind     = in_array( $params['kind'] ?? '', [ 'invoice', 'slip' ], true ) ? $params['kind'] : 'label';

		if ( ! $order instanceof \WC_Order ) {
			return new \WP_Error( 'yeffoprint_order_not_found', __( 'That order could not be found.', 'yeffoprint-core' ), [ 'status' => 404 ] );
		}

		if ( 'slip' === $kind ) {
			$remake = null;
			$id     = strtoupper( sanitize_text_field( (string) ( $params['remake'] ?? '' ) ) );
			if ( '' !== $id ) {
				$remake = YeffoPrint_Order_Remakes::find( $order, $id );
				if ( ! $remake ) {
					return new \WP_Error( 'yeffoprint_remake_missing', __( 'That remake could not be found.', 'yeffoprint-core' ), [ 'status' => 404 ] );
				}
			}
			$job = $this->queue_slip( $order, $remake );
			return rest_ensure_response( array_merge( [ 'job' => $job ], $this->station_payload() ) );
		}

		$job = $this->queue_label( $order, $tracking, $kind );
		if ( is_wp_error( $job ) ) {
			return $job;
		}

		return rest_ensure_response( array_merge( [ 'job' => $job ], $this->station_payload() ) );
	}

	/**
	 * Queues one of the order's Shippo labels ('label') or its customs
	 * invoice ('invoice') for the station. Also used by the Pack screen's
	 * auto-bought labels.
	 *
	 * @return array|\WP_Error the job
	 */
	public function queue_label( \WC_Order $order, string $tracking, string $kind = 'label' ) {
		if ( '' === $this->file_url( $order, $tracking, $kind ) ) {
			return new \WP_Error( 'yeffoprint_label_not_found', __( 'That label isn’t on this order anymore.', 'yeffoprint-core' ), [ 'status' => 404 ] );
		}

		$jobs   = $this->jobs();
		$jobs[] = [
			'id'              => strtolower( wp_generate_password( 12, false, false ) ),
			'order_id'        => $order->get_id(),
			'number'          => (string) $order->get_order_number(),
			'customer'        => trim( $order->get_formatted_shipping_full_name() ) ?: trim( $order->get_formatted_billing_full_name() ),
			'tracking_number' => $tracking,
			'kind'            => $kind,
			'status'          => 'pending',
			'created'         => gmdate( 'c' ),
			'updated'         => gmdate( 'c' ),
		];
		$this->save_jobs( $jobs );

		return end( $jobs );
	}

	/** @return \WP_REST_Response|\WP_Error */
	public function update_job( \WP_REST_Request $request ) {
		$params = $request->get_json_params() ?: [];
		$status = sanitize_key( (string) ( $params['status'] ?? '' ) );
		if ( ! in_array( $status, [ 'printed', 'failed', 'cancelled', 'pending' ], true ) ) {
			return new \WP_Error( 'yeffoprint_invalid_status', __( 'That is not a valid status.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}

		$jobs = $this->jobs();
		foreach ( $jobs as &$job ) {
			if ( $job['id'] === $request['id'] ) {
				if ( 'uploading' === $job['status'] && 'cancelled' !== $status ) {
					return new \WP_Error( 'yeffoprint_job_uploading', __( 'That print file is still uploading.', 'yeffoprint-core' ), [ 'status' => 409 ] );
				}
				if ( 'pending' === $status && 'sheet' === ( $job['kind'] ?? '' ) && empty( $job['file'] ) ) {
					return new \WP_Error( 'yeffoprint_sheet_gone', __( 'That sheet file was cleared after 3 days. Send it from the Production view again.', 'yeffoprint-core' ), [ 'status' => 410 ] );
				}
				$job['status']  = $status;
				// Why a station couldn't print it (e.g. "No hot folder for Clear Gloss").
				$job['note']    = 'failed' === $status ? substr( sanitize_text_field( (string) ( $params['note'] ?? '' ) ), 0, 200 ) : '';
				$job['updated'] = gmdate( 'c' );
				$this->save_jobs( $jobs );
				return rest_ensure_response( [ 'job' => $this->public_job( $job ) ] );
			}
		}
		unset( $job );

		return new \WP_Error( 'yeffoprint_job_not_found', __( 'That print job could not be found.', 'yeffoprint-core' ), [ 'status' => 404 ] );
	}

	/** Streams the job's PDF and ends the request; returns a WP_Error only when there's nothing to send. */
	public function job_file( \WP_REST_Request $request ) {
		$job = null;
		foreach ( $this->jobs() as $candidate ) {
			if ( $candidate['id'] === $request['id'] ) {
				$job = $candidate;
			}
		}

		if ( $job && 'sheet' === ( $job['kind'] ?? '' ) ) {
			$path = 'uploading' === $job['status'] ? '' : $this->sheet_path( $job );
			// A job made straight from a media library PDF (attachment_id)
			// reads that file when it has no copy of its own.
			if ( ( '' === $path || ! is_file( $path ) ) && ! empty( $job['attachment_id'] ) && 'application/pdf' === get_post_mime_type( (int) $job['attachment_id'] ) ) {
				$path = (string) get_attached_file( (int) $job['attachment_id'] );
			}
			if ( '' === $path || ! is_file( $path ) ) {
				return new \WP_Error( 'yeffoprint_sheet_gone', __( 'That sheet file isn’t here anymore.', 'yeffoprint-core' ), [ 'status' => 404 ] );
			}
			nocache_headers();
			header( 'Content-Type: application/pdf' );
			header( 'Content-Length: ' . filesize( $path ) );
			header( 'Content-Disposition: attachment; filename="' . sanitize_file_name( $job['filename'] ) . '"' );
			readfile( $path ); // phpcs:ignore WordPress.WP.AlternativeFunctions
			exit;
		}

		$order = $job && function_exists( 'wc_get_order' ) ? wc_get_order( (int) $job['order_id'] ) : null;
		$url   = $order instanceof \WC_Order ? $this->file_url( $order, $job['tracking_number'], $job['kind'] ) : '';
		if ( '' === $url ) {
			return new \WP_Error( 'yeffoprint_label_not_found', __( 'That label isn’t on this order anymore.', 'yeffoprint-core' ), [ 'status' => 404 ] );
		}

		$response = wp_safe_remote_get( $url, [ 'timeout' => 20 ] );
		if ( is_wp_error( $response ) || 200 !== wp_remote_retrieve_response_code( $response ) ) {
			return new \WP_Error( 'yeffoprint_label_download_failed', __( 'The label couldn’t be downloaded from Shippo.', 'yeffoprint-core' ), [ 'status' => 502 ] );
		}

		$type = wp_remote_retrieve_header( $response, 'content-type' ) ?: 'application/pdf';
		nocache_headers();
		header( 'Content-Type: ' . ( false !== strpos( $type, 'pdf' ) ? 'application/pdf' : sanitize_mime_type( $type ) ) );
		header( 'Content-Disposition: inline; filename="label-' . sanitize_file_name( $job['number'] ) . '.pdf"' );
		echo wp_remote_retrieve_body( $response ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- a PDF from the order's own Shippo label.
		exit;
	}

	/* ---------- Packing slips (drawn by the station, 4x6) ---------- */

	/** Adds a packing slip job for this order, or for one of its remakes, and returns it. */
	public function queue_slip( \WC_Order $order, ?array $remake = null ): array {
		$jobs = $this->jobs();
		$job  = [
			'id'              => strtolower( wp_generate_password( 12, false, false ) ),
			'order_id'        => $order->get_id(),
			'number'          => (string) $order->get_order_number(),
			'customer'        => trim( $order->get_formatted_shipping_full_name() ) ?: trim( $order->get_formatted_billing_full_name() ),
			'tracking_number' => '',
			'kind'            => 'slip',
			'status'          => 'pending',
			'created'         => gmdate( 'c' ),
			'updated'         => gmdate( 'c' ),
		];
		if ( $remake ) {
			$job['number'] = YeffoPrint_Order_Remakes::number( $order, $remake );
			$job['remake'] = (string) $remake['id'];
		}
		$jobs[] = $job;
		$this->save_jobs( $jobs );
		if ( $remake ) {
			YeffoPrint_Order_Remakes::mark_slip( $order, (string) $remake['id'] );
			return $job;
		}
		$order->update_meta_data( self::SLIP_META, time() );
		$order->save_meta_data();
		return $job;
	}

	/** woocommerce_payment_complete. */
	public function queue_slip_for_paid_order( $order_id ): void {
		$order = function_exists( 'wc_get_order' ) ? wc_get_order( $order_id ) : null;
		if ( $order instanceof \WC_Order ) {
			$this->maybe_queue_slip( $order );
		}
	}

	/** woocommerce_order_status_changed: unpaid to paid (Venmo/Zelle marked paid, admin orders). */
	public function queue_slip_on_status( $order_id, $from, $to, $order = null ): void {
		if ( ! in_array( (string) $from, [ 'pending', 'on-hold', 'failed', 'checkout-draft' ], true ) || ! in_array( (string) $to, wc_get_is_paid_statuses(), true ) || 'completed' === $to ) {
			return;
		}
		$order = $order instanceof \WC_Order ? $order : wc_get_order( $order_id );
		if ( $order instanceof \WC_Order ) {
			$this->maybe_queue_slip( $order );
		}
	}

	/** A station is set up and prints packing slips. */
	private function slips_on(): bool {
		return $this->setup()['print_slips'] && '' !== (string) get_option( self::STATION_KEY_OPTION, '' );
	}

	/**
	 * A new remake prints its own slip, like a paid order does (direct
	 * report 2026-12-22: "When doing a remake order, a packing slip never
	 * prints so I can't use the pack station"). One going in the
	 * customer's next box is packed from that order's slip.
	 */
	public function maybe_queue_remake_slip( \WC_Order $order, array $remake ): void {
		if ( $this->slips_on() && 'next' !== ( $remake['ship'] ?? 'new' ) && empty( $remake['slip_at'] ) ) {
			$this->queue_slip( $order, $remake );
		}
	}

	/** Once: slips for the remakes still waiting to be packed that were made before remakes had slips. */
	private function catch_up_remake_slips(): void {
		update_option( self::REMAKE_SLIPS_OPTION, time(), true );
		$orders = wc_get_orders( [
			'limit'        => 100,
			'type'         => 'shop_order',
			'meta_key'     => YeffoPrint_Order_Remakes::META_REMAKES, // phpcs:ignore WordPress.DB.SlowDBQuery
			'meta_compare' => 'EXISTS',
			'orderby'      => 'date',
			'order'        => 'DESC',
		] );
		foreach ( $orders as $order ) {
			foreach ( YeffoPrint_Order_Remakes::remakes( $order ) as $remake ) {
				if ( in_array( $remake['status'] ?? '', [ 'print', 'ready' ], true ) && empty( $remake['pack']['done'] ) ) {
					$this->maybe_queue_remake_slip( $order, $remake );
				}
			}
		}
	}

	/** One automatic slip per order, only while a station is set up and slips are on. */
	private function maybe_queue_slip( \WC_Order $order ): void {
		if ( ! $this->slips_on() ) {
			return;
		}
		if ( $order->get_meta( self::SLIP_META ) || 'shop_order_refund' === $order->get_type() || 0 === count( $order->get_items() ) ) {
			return;
		}
		$this->queue_slip( $order );
	}

	/** True when the station asking draws packing slips (version 1.1.0+) and slips are on. */
	private function station_prints_slips( \WP_REST_Request $request ): bool {
		if ( ! $this->setup()['print_slips'] ) {
			return false;
		}
		$version = (string) $request->get_header( 'X-YP-Station-Version' );
		return '' !== $version && version_compare( $version, self::SLIP_STATION_VERSION, '>=' );
	}

	/** `{ lines, barcode, qr }` for a slip job: what the station draws. `qr` is the code's squares; apps before 3.4.0 draw `barcode` as bars. */
	public function job_slip( \WP_REST_Request $request ) {
		foreach ( $this->jobs() as $job ) {
			if ( $job['id'] !== $request['id'] || 'slip' !== ( $job['kind'] ?? '' ) ) {
				continue;
			}
			$order = function_exists( 'wc_get_order' ) ? wc_get_order( (int) $job['order_id'] ) : null;
			if ( ! $order instanceof \WC_Order ) {
				break;
			}
			if ( ! empty( $job['remake'] ) ) {
				$remake = YeffoPrint_Order_Remakes::find( $order, (string) $job['remake'] );
				if ( ! $remake ) {
					break;
				}
				return rest_ensure_response( [
					'number'  => YeffoPrint_Order_Remakes::number( $order, $remake ),
					'barcode' => 'P' . $order->get_id() . $remake['id'],
					'qr'      => YeffoPrint_Qr_Renderer::rows( 'P' . $order->get_id() . $remake['id'] ),
					'lines'   => YeffoPrint_Packing_Slip_Lines::for_remake( $order, $remake ),
				] );
			}
			return rest_ensure_response( [
				'number'  => (string) $order->get_order_number(),
				'barcode' => 'P' . $order->get_id(),
				'qr'      => YeffoPrint_Qr_Renderer::rows( 'P' . $order->get_id() ),
				'lines'   => YeffoPrint_Packing_Slip_Lines::for_order( $order ),
			] );
		}
		return new \WP_Error( 'yeffoprint_job_not_found', __( 'That order could not be found.', 'yeffoprint-core' ), [ 'status' => 404 ] );
	}

	/** The saved label (or its customs invoice) URL for this tracking number, '' if it isn't there or was voided. */
	private function file_url( \WC_Order $order, string $tracking, string $kind ): string {
		foreach ( YeffoPrint_Order_Tracking::get_shippo_labels( $order ) as $label ) {
			if ( $label['tracking_number'] !== $tracking || $label['voided'] ) {
				continue;
			}
			if ( 'invoice' === $kind ) {
				return (string) ( $label['customs']['commercial_invoice_url'] ?? '' );
			}
			return (string) $label['label_url'];
		}
		return '';
	}
}
