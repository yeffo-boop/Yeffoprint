<?php
/**
 * QR short links: yeffodesign.com/v/CODE.
 *
 * A small vial-top sticker can only fit a QR code for a short link, so
 * every QR sticker that needs to stay editable gets one of these. The
 * printed code never changes; the customer decides (and can change any
 * time, in My Account › QR Links) whether it:
 *  - forwards to a link they give us (a lab test report, a spreadsheet,
 *    their shop), or
 *  - opens a small "vial page" we host: name, batch, mixed and use-by
 *    dates, a test report (uploaded PDF or a link) and how many vials of
 *    the batch are left, with a "Used one" button only the owner sees.
 *
 * Abuse guard: a short link is a redirect, so it only starts working
 * once it's tied to a verified account or to a paid order. A guest's
 * link (made while adding vial stickers to the cart) waits for the
 * order to be paid, then belongs to that order's customer.
 *
 * Stored as yp_short_link posts (post_name = lower-case code, author =
 * owner). Jeff can turn any link off from wp-admin › QR Short Links.
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Short_Links {

	public const POST_TYPE = 'yp_short_link';
	private const NAMESPACE = 'yeffoprint-core/v1';
	public const ENDPOINT = 'qr-links';

	// Codes use letters and digits that can't be confused with each other (no 0/O, 1/I/L).
	private const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
	private const CODE_LENGTH = 5;

	public const META_CODE     = '_yp_sl_code';
	public const META_TARGET   = '_yp_sl_target';
	public const META_MODE     = '_yp_sl_mode';      // 'link' or 'vial'
	public const META_VIAL     = '_yp_sl_vial';      // JSON, see vial_fields()
	public const META_SCANS    = '_yp_sl_scans';
	public const META_ORDER    = '_yp_sl_order_id';
	public const META_ACTIVE   = '_yp_sl_active';    // '1' once tied to a verified account or a paid order
	public const META_DISABLED = '_yp_sl_disabled';  // '1' when turned off by the shop

	// Order meta: JSON { link the customer typed: our code }, see for_print().
	public const ORDER_PRINT_CODES = '_yp_qr_short_codes';

	private const MAX_PER_USER = 300;

	public function __construct() {
		add_action( 'init', [ $this, 'register_post_type' ] );
		add_action( 'parse_request', [ $this, 'maybe_serve' ], 1 );
		add_action( 'rest_api_init', [ $this, 'register_routes' ] );

		add_action( 'woocommerce_account_' . self::ENDPOINT . '_endpoint', [ $this, 'render_account' ] );
		add_action( 'wp_enqueue_scripts', [ $this, 'enqueue_account' ] );

		add_action( 'woocommerce_payment_complete', [ $this, 'activate_order_links' ] );
		add_action( 'woocommerce_order_status_processing', [ $this, 'activate_order_links' ] );
		add_action( 'woocommerce_order_status_completed', [ $this, 'activate_order_links' ] );

		add_filter( 'manage_' . self::POST_TYPE . '_posts_columns', [ $this, 'admin_columns' ] );
		add_action( 'manage_' . self::POST_TYPE . '_posts_custom_column', [ $this, 'admin_column' ], 10, 2 );
		add_filter( 'post_row_actions', [ $this, 'admin_row_actions' ], 10, 2 );
		add_action( 'admin_post_yp_short_link_toggle', [ $this, 'admin_toggle' ] );

		// The shop's own named links (yeffodesign.com/v/TRUCK) for its own stickers and signs.
		add_action( 'admin_notices', [ $this, 'admin_shop_link_form' ] );
		add_action( 'admin_post_yp_short_link_shop', [ $this, 'admin_shop_link_save' ] );
		add_action( 'init', [ $this, 'seed_shop_links' ], 20 );
	}

	public function register_post_type(): void {
		register_post_type( self::POST_TYPE, [
			'labels'          => [
				'name'          => __( 'QR Short Links', 'yeffoprint-core' ),
				'singular_name' => __( 'QR Short Link', 'yeffoprint-core' ),
			],
			'public'          => false,
			'show_ui'         => true,
			'show_in_menu'    => true,
			'menu_icon'       => 'dashicons-admin-links',
			'supports'        => [ 'title', 'author' ],
			'capability_type' => 'post',
			'capabilities'    => [ 'create_posts' => 'do_not_allow' ],
			'map_meta_cap'    => true,
			'rewrite'         => false,
			'query_var'       => false,
		] );
	}

	/* ------------------------------------------------------------------
	 * Codes and lookups
	 * ---------------------------------------------------------------- */

	/**
	 * The link as printed in a QR code. Upper case on purpose: a QR code
	 * holding only capitals, digits and ":/." uses its compact
	 * alphanumeric mode, which keeps the code small enough to scan on a
	 * 0.5" vial cap. Domains don't care about case and /V/ is matched
	 * either way.
	 */
	public static function qr_url( string $code ): string {
		$home = untrailingslashit( home_url() );
		$url  = $home . '/v/' . strtoupper( $code );
		return preg_match( '#^https?://[a-z0-9.\-]+$#i', $home ) ? strtoupper( $url ) : $url;
	}

	/** The friendly form for people to read: yeffodesign.com/v/8K2QX */
	public static function display_url( string $code ): string {
		return preg_replace( '#^https?://(www\.)?#i', '', untrailingslashit( home_url() ) ) . '/v/' . strtoupper( $code );
	}

	public static function normalize_code( string $code ): string {
		$code = strtoupper( preg_replace( '/[^A-Za-z0-9]/', '', $code ) );
		return strlen( $code ) >= 4 && strlen( $code ) <= 10 ? $code : '';
	}

	public static function find( string $code ): ?\WP_Post {
		$code = self::normalize_code( $code );
		if ( '' === $code ) {
			return null;
		}
		$posts = get_posts( [
			'post_type'      => self::POST_TYPE,
			'post_status'    => 'publish',
			'name'           => strtolower( $code ),
			'posts_per_page' => 1,
			'no_found_rows'  => true,
		] );
		return $posts ? $posts[0] : null;
	}

	private static function new_code(): string {
		$max = strlen( self::ALPHABET ) - 1;
		for ( $try = 0; $try < 20; $try++ ) {
			$code = '';
			for ( $i = 0; $i < self::CODE_LENGTH; $i++ ) {
				$code .= self::ALPHABET[ random_int( 0, $max ) ];
			}
			if ( ! self::find( $code ) ) {
				return $code;
			}
		}
		return '';
	}

	/** The vial page fields and their max lengths. */
	public static function vial_fields(): array {
		return [
			'name'     => 60,
			'batch'    => 40,
			'supplier' => 60,
			'received' => 20,
			'mixed'    => 40,
			'strength' => 40,
			'use_by'   => 20,
			'note'     => 200,
		];
	}

	public static function vial_data( \WP_Post $post ): array {
		$saved = json_decode( (string) get_post_meta( $post->ID, self::META_VIAL, true ), true );
		$saved = is_array( $saved ) ? $saved : [];
		$data  = [];
		foreach ( self::vial_fields() as $key => $max ) {
			$data[ $key ] = isset( $saved[ $key ] ) ? (string) $saved[ $key ] : '';
		}
		$data['report_url']    = isset( $saved['report_url'] ) ? (string) $saved['report_url'] : '';
		$data['report_id']     = isset( $saved['report_id'] ) ? (int) $saved['report_id'] : 0;
		$data['report_label']  = isset( $saved['report_label'] ) ? (string) $saved['report_label'] : '';
		// The report was uploaded while ordering: a private file served at /v/CODE?report=1 (class-coa-links.php).
		$data['report_upload'] = ! empty( $saved['report_upload'] );
		$data['total']         = isset( $saved['total'] ) ? max( 0, (int) $saved['total'] ) : 0;
		$data['left']          = isset( $saved['left'] ) ? max( 0, (int) $saved['left'] ) : 0;
		$data['hide_supplier'] = ! isset( $saved['hide_supplier'] ) || ! empty( $saved['hide_supplier'] );
		$data['public_count']  = ! empty( $saved['public_count'] );
		$data['supply']        = isset( $saved['supply'] ) ? (string) $saved['supply'] : '';
		$data['supply_user']   = isset( $saved['supply_user'] ) ? (int) $saved['supply_user'] : 0;
		return $data;
	}

	/* ------------------------------------------------------------------
	 * YeffoHealth Supply: a vial page can be tied to one of the owner's
	 * unmixed-vial lines in the tracker (record kind 'stock'), so "Used one"
	 * takes a vial off there too.
	 * ---------------------------------------------------------------- */

	private static function tracker_ready(): bool {
		return class_exists( 'YeffoPrint_Tracker_Store' ) && class_exists( 'YeffoPrint_Tracker_Crypto' ) && YeffoPrint_Tracker_Crypto::is_ready();
	}

	/** Vials and pens can be counted off one at a time; pills and bac water can't. */
	private static function countable_stock( array $s ): bool {
		$form = isset( $s['form'] ) ? (string) $s['form'] : '';
		return in_array( $form, [ 'powder', 'pen', 'premixed' ], true );
	}

	private static function stock_label( array $s ): string {
		$name   = isset( $s['compound'] ) ? (string) $s['compound'] : '';
		$amount = isset( $s['amount'] ) && '' !== (string) $s['amount'] ? $s['amount'] . ' ' . ( $s['amountUnit'] ?? 'mg' ) : '';
		if ( 'premixed' === ( $s['form'] ?? '' ) && ! empty( $s['conc'] ) ) {
			$amount = $s['conc'] . ' mg/mL';
		}
		$kind = 'pen' === ( $s['form'] ?? '' ) ? __( 'pens', 'yeffoprint-core' ) : __( 'vials', 'yeffoprint-core' );
		return trim( $name . ( '' !== $amount ? ' ' . $amount : '' ) ) . ' ' . $kind;
	}

	/** The customer's vial and pen lines in YeffoHealth Supply, for the QR link editor. */
	public static function supply_items( int $user_id ): array {
		if ( ! $user_id || ! self::tracker_ready() ) {
			return [];
		}
		$items = [];
		foreach ( YeffoPrint_Tracker_Store::all( $user_id, 'stock' ) as $id => $s ) {
			if ( ! self::countable_stock( $s ) ) {
				continue;
			}
			$items[] = [
				'id'    => (string) $id,
				'label' => self::stock_label( $s ),
				'left'  => max( 0, (int) ( $s['count'] ?? 0 ) ),
			];
		}
		usort( $items, static function ( $a, $b ) {
			return strcasecmp( $a['label'], $b['label'] );
		} );
		return $items;
	}

	/** The linked Supply line, or null when there isn't one (not linked, deleted in the tracker, tracker off). */
	private static function linked_stock( array $v ): ?array {
		if ( '' === $v['supply'] || ! $v['supply_user'] || ! self::tracker_ready() || ! YeffoPrint_Tracker_Store::valid_id( $v['supply'] ) ) {
			return null;
		}
		$s = YeffoPrint_Tracker_Store::get( $v['supply_user'], 'stock', $v['supply'] );
		return $s && self::countable_stock( $s ) ? $s : null;
	}

	/** Takes one vial off the linked Supply line. Returns what's left there, or null when nothing is linked. */
	private static function use_from_supply( array $v ): ?int {
		$s = self::linked_stock( $v );
		if ( null === $s ) {
			return null;
		}
		$left = max( 0, (int) ( $s['count'] ?? 0 ) - 1 );
		$s['count']     = $left;
		$s['countedAt'] = gmdate( 'Y-m-d\TH:i:s.000\Z' );
		$saved = YeffoPrint_Tracker_Store::put( $v['supply_user'], 'stock', $v['supply'], $s );
		return true === $saved ? $left : null;
	}

	/** Who may edit a link: its author, or the customer on the order that printed it. */
	public static function can_edit( \WP_Post $post, int $user_id ): bool {
		if ( ! $user_id ) {
			return false;
		}
		if ( (int) $post->post_author === $user_id || user_can( $user_id, 'manage_woocommerce' ) ) {
			return true;
		}
		$order = self::order_for( $post );
		return $order && (int) $order->get_customer_id() === $user_id;
	}

	private static function order_for( \WP_Post $post ): ?\WC_Order {
		$order_id = (int) get_post_meta( $post->ID, self::META_ORDER, true );
		$order    = $order_id && function_exists( 'wc_get_order' ) ? wc_get_order( $order_id ) : null;
		return $order instanceof \WC_Order ? $order : null;
	}

	public static function is_active( \WP_Post $post ): bool {
		return '1' === get_post_meta( $post->ID, self::META_ACTIVE, true ) && '1' !== get_post_meta( $post->ID, self::META_DISABLED, true );
	}

	/** True if a signed-in customer may have their links work right away. */
	private static function trusted_user( int $user_id ): bool {
		if ( ! $user_id ) {
			return false;
		}
		return ! ( class_exists( 'YeffoPrint_Email_Verification' ) && YeffoPrint_Email_Verification::is_unverified( $user_id ) );
	}

	/**
	 * Makes a new link. $args: target (url or ''), label, vial (array).
	 * A blank target makes a vial page link.
	 *
	 * @return \WP_Post|\WP_Error
	 */
	public static function create( int $user_id, array $args ) {
		if ( $user_id && empty( $args['for_print'] ) ) {
			$count = (int) ( new \WP_Query( [
				'post_type'      => self::POST_TYPE,
				'post_status'    => 'publish',
				'author'         => $user_id,
				'posts_per_page' => 1,
				'fields'         => 'ids',
			] ) )->found_posts;
			if ( $count >= self::MAX_PER_USER ) {
				return new \WP_Error( 'yeffoprint_short_link_limit', __( 'You have a lot of QR links already. Please reuse or delete one, or message us for more.', 'yeffoprint-core' ), [ 'status' => 400 ] );
			}
		}

		// A chosen code (the shop's own links only, see shop_link()); else a random one.
		$code = isset( $args['code'] ) ? self::normalize_code( (string) $args['code'] ) : self::new_code();
		if ( isset( $args['code'] ) && ( '' === $code || self::find( $code ) ) ) {
			return new \WP_Error( 'yeffoprint_short_link_taken', __( 'That short link is taken or not valid (4 to 10 letters and numbers).', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}
		if ( '' === $code ) {
			return new \WP_Error( 'yeffoprint_short_link_code', __( 'Couldn’t make a QR link. Please try again.', 'yeffoprint-core' ), [ 'status' => 500 ] );
		}

		$target = self::clean_target( (string) ( $args['target'] ?? '' ) );
		$label  = mb_substr( sanitize_text_field( (string) ( $args['label'] ?? '' ) ), 0, 60 );

		$id = wp_insert_post( [
			'post_type'   => self::POST_TYPE,
			'post_status' => 'publish',
			'post_title'  => '' !== $label ? $label : $code,
			'post_name'   => strtolower( $code ),
			'post_author' => $user_id,
		], true );
		if ( is_wp_error( $id ) ) {
			return new \WP_Error( 'yeffoprint_short_link_save', __( 'Couldn’t make a QR link. Please try again.', 'yeffoprint-core' ), [ 'status' => 500 ] );
		}

		update_post_meta( $id, self::META_CODE, $code );
		update_post_meta( $id, self::META_TARGET, $target );
		update_post_meta( $id, self::META_MODE, '' === $target ? 'vial' : 'link' );
		update_post_meta( $id, self::META_SCANS, 0 );
		update_post_meta( $id, self::META_ACTIVE, self::trusted_user( $user_id ) ? '1' : '0' );
		self::save_vial( $id, (array) ( $args['vial'] ?? [] ), [] );

		return get_post( $id );
	}

	/**
	 * What to print in a label's QR code for the link the customer typed.
	 *
	 * Label QR spots are only 5 to 7 mm, and a lab test link (77 letters)
	 * makes squares so small they don't scan (direct report: "Some of the
	 * QR codes don't scan ... the url is too long"). So when one of our
	 * short links makes a code with fewer squares, that is printed and
	 * forwards to the customer's link. One link per order and address,
	 * kept on the order, so a reprint always carries the same code.
	 *
	 * Called by staff screens only. The order's customer owns the link, so
	 * they can point the printed labels somewhere else in My Account › QR
	 * Links. $create false only looks up a link made earlier.
	 * $always: the customer asked for a link they can change (class-print-scan.php),
	 * so it is used even when theirs is as short.
	 */
	public static function for_print( \WC_Order $order, string $url, string $label = '', bool $create = true, bool $always = false ): string {
		$url = trim( $url );
		$own = self::own_code( $url );
		if ( '' !== $own ) {
			return self::qr_url( $own ); // Capitals: the compact kind of QR code, however it was typed.
		}
		if ( ! preg_match( '#^(https?://|www\.)\S+$#i', $url ) || ( ! $always && ! self::makes_smaller_code( $url ) ) ) {
			return $url;
		}

		$codes = json_decode( (string) $order->get_meta( self::ORDER_PRINT_CODES ), true );
		$codes = is_array( $codes ) ? $codes : [];
		if ( isset( $codes[ $url ] ) && self::find( (string) $codes[ $url ] ) ) {
			return self::qr_url( (string) $codes[ $url ] );
		}
		$target = $create ? self::clean_target( $url ) : '';
		if ( '' === $target ) {
			return $url;
		}

		$post = self::create( (int) $order->get_customer_id(), [ 'target' => $target, 'label' => $label, 'for_print' => true ] );
		if ( is_wp_error( $post ) ) {
			return $url;
		}
		update_post_meta( $post->ID, self::META_ORDER, $order->get_id() );
		update_post_meta( $post->ID, self::META_ACTIVE, '1' ); // Staff are printing it.
		$code          = (string) get_post_meta( $post->ID, self::META_CODE, true );
		$codes[ $url ] = $code;
		$order->update_meta_data( self::ORDER_PRINT_CODES, wp_json_encode( $codes ) );
		$order->save_meta_data();
		return self::qr_url( $code );
	}

	/** The code in one of our own yeffodesign.com/v/CODE links, or ''. */
	private static function own_code( string $url ): string {
		$home = preg_replace( '#^https?://(www\.)?#i', '', untrailingslashit( home_url() ) );
		return preg_match( '#^https?://(?:www\.)?' . preg_quote( $home, '#' ) . '/v/([A-Za-z0-9]{4,10})/?$#i', $url, $m ) ? $m[1] : '';
	}

	/** True when our short link needs a smaller grid of squares than the link itself. */
	private static function makes_smaller_code( string $url ): bool {
		$ours   = YeffoPrint_Qr_Renderer::modules( self::qr_url( str_repeat( 'A', self::CODE_LENGTH ) ) );
		$theirs = YeffoPrint_Qr_Renderer::modules( $url );
		return $ours > 0 && ( 0 === $theirs || $ours < $theirs );
	}

	/** A full http(s) link that isn't one of our own short links (no loops), or ''. */
	public static function clean_target( string $raw ): string {
		$url = class_exists( 'YeffoPrint_Sticker_Packs' ) ? YeffoPrint_Sticker_Packs::clean_url( $raw ) : esc_url_raw( trim( $raw ), [ 'http', 'https' ] );
		if ( '' === $url ) {
			return '';
		}
		$home = wp_parse_url( home_url(), PHP_URL_HOST );
		$host = wp_parse_url( $url, PHP_URL_HOST );
		$path = (string) wp_parse_url( $url, PHP_URL_PATH );
		if ( $home && $host && preg_replace( '/^www\./i', '', strtolower( $host ) ) === preg_replace( '/^www\./i', '', strtolower( $home ) ) && preg_match( '#^/v/#i', $path ) ) {
			return '';
		}
		return $url;
	}

	private static function save_vial( int $post_id, array $raw, array $current ): void {
		$data = $current;
		foreach ( self::vial_fields() as $key => $max ) {
			if ( array_key_exists( $key, $raw ) ) {
				$data[ $key ] = mb_substr( sanitize_text_field( (string) $raw[ $key ] ), 0, $max );
			}
		}
		if ( array_key_exists( 'report_url', $raw ) ) {
			$data['report_url'] = self::clean_target( (string) $raw['report_url'] );
		}
		if ( array_key_exists( 'report_label', $raw ) ) {
			$data['report_label'] = mb_substr( sanitize_text_field( (string) $raw['report_label'] ), 0, 80 );
		}
		foreach ( [ 'total', 'left' ] as $key ) {
			if ( array_key_exists( $key, $raw ) ) {
				$data[ $key ] = min( 9999, max( 0, (int) $raw[ $key ] ) );
			}
		}
		if ( isset( $data['total'], $data['left'] ) && $data['left'] > $data['total'] ) {
			$data['left'] = $data['total'];
		}
		foreach ( [ 'hide_supplier', 'public_count' ] as $key ) {
			if ( array_key_exists( $key, $raw ) ) {
				$data[ $key ] = ! empty( $raw[ $key ] ) && 'false' !== $raw[ $key ];
			}
		}
		// Only a Supply line of the person saving can be linked (checked against their own tracker).
		if ( array_key_exists( 'supply', $raw ) ) {
			$supply  = (string) $raw['supply'];
			$user_id = get_current_user_id();
			$ids     = wp_list_pluck( self::supply_items( $user_id ), 'id' );
			if ( '' !== $supply && in_array( $supply, $ids, true ) ) {
				$data['supply']      = $supply;
				$data['supply_user'] = $user_id;
			} else {
				$data['supply']      = '';
				$data['supply_user'] = 0;
			}
		}
		update_post_meta( $post_id, self::META_VIAL, wp_json_encode( $data ) );
	}

	/* ------------------------------------------------------------------
	 * Orders: a paid order turns its stickers' links on and gives them to its customer.
	 * ---------------------------------------------------------------- */

	/** Marks (or unmarks) the link's own uploaded file as the test report on its vial page. */
	public static function set_report_upload( int $post_id, bool $on ): void {
		$data                  = self::vial_data( get_post( $post_id ) );
		$data['report_upload'] = $on;
		update_post_meta( $post_id, self::META_VIAL, wp_json_encode( $data ) );
	}

	/** Where a vial page's test report opens, or '' when it has none. */
	public static function report_url( \WP_Post $post ): string {
		$file = self::report_file_url( $post );
		return '' !== $file ? $file : self::vial_data( $post )['report_url'];
	}

	/** The uploaded test report's file name, or ''. */
	public static function report_name( \WP_Post $post ): string {
		$v = self::vial_data( $post );
		if ( $v['report_id'] ) {
			return basename( (string) get_attached_file( $v['report_id'] ) );
		}
		$info = $v['report_upload'] ? YeffoPrint_Coa_Links::file_info( $post->ID ) : null;
		return $info ? $info['name'] : '';
	}

	/** The uploaded test report's address, or ''. */
	private static function report_file_url( \WP_Post $post ): string {
		$v   = self::vial_data( $post );
		$url = $v['report_id'] ? (string) wp_get_attachment_url( $v['report_id'] ) : '';
		if ( '' === $url && $v['report_upload'] && YeffoPrint_Coa_Links::file_info( $post->ID ) ) {
			$url = home_url( '/v/' . get_post_meta( $post->ID, self::META_CODE, true ) . '?report=1' );
		}
		return $url;
	}

	/**
	 * A vial page made by a test report upload on the sticker page, filled in
	 * for the cap it's printed on. Only the uploader's own, not yet ordered.
	 *
	 * @return \WP_Post|\WP_Error
	 */
	public static function claim_upload( string $code, int $user_id, string $label, array $vial ) {
		$post = self::find( $code );
		if ( ! $post || (int) $post->post_author !== $user_id || (int) get_post_meta( $post->ID, self::META_ORDER, true ) || ! self::vial_data( $post )['report_upload'] ) {
			return new \WP_Error( 'yeffoprint_report_gone', __( 'We couldn’t find one of your test reports. Please pick the file again.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}
		wp_update_post( [ 'ID' => $post->ID, 'post_title' => mb_substr( sanitize_text_field( $label ), 0, 60 ) ] );
		self::save_vial( $post->ID, $vial, self::vial_data( $post ) );
		return get_post( $post->ID );
	}

	/** Ties a link to the cart line's order once the order exists (called from the order line meta). */
	public static function attach_to_order( string $code, \WC_Order $order ): void {
		$post = self::find( $code );
		if ( ! $post ) {
			return;
		}
		update_post_meta( $post->ID, self::META_ORDER, $order->get_id() );
		if ( ! (int) $post->post_author && $order->get_customer_id() ) {
			wp_update_post( [ 'ID' => $post->ID, 'post_author' => $order->get_customer_id() ] );
		}
	}

	public function activate_order_links( $order_id ): void {
		$order = function_exists( 'wc_get_order' ) ? wc_get_order( $order_id ) : null;
		if ( ! $order instanceof \WC_Order ) {
			return;
		}
		foreach ( $order->get_items() as $item ) {
			$pack = json_decode( (string) $item->get_meta( YeffoPrint_Sticker_Packs::ITEM_META ), true );
			$code = is_array( $pack ) ? (string) ( $pack['short_code'] ?? '' ) : '';
			$post = '' !== $code ? self::find( $code ) : null;
			if ( ! $post ) {
				continue;
			}
			self::attach_to_order( $code, $order );
			update_post_meta( $post->ID, self::META_ACTIVE, '1' );
		}
	}

	/* ------------------------------------------------------------------
	 * Serving /v/CODE
	 * ---------------------------------------------------------------- */

	public function maybe_serve( \WP $wp ): void {
		if ( ! preg_match( '#^v/([A-Za-z0-9]{4,10})/?$#i', (string) $wp->request, $m ) ) { // QR codes print /V/ in capitals.
			return;
		}
		$post = self::find( $m[1] );

		nocache_headers();
		header( 'X-Robots-Tag: noindex, nofollow' );

		if ( ! $post ) {
			$this->page( __( 'QR code not found', 'yeffoprint-core' ), '<p class="lede">' . esc_html__( 'This QR code isn’t set up on YeffoDesign. Please check with the person who gave it to you.', 'yeffoprint-core' ) . '</p>', 404 );
		}

		$user_id = get_current_user_id();
		$owner   = self::can_edit( $post, $user_id );
		$code    = (string) get_post_meta( $post->ID, self::META_CODE, true );

		if ( '1' === get_post_meta( $post->ID, self::META_DISABLED, true ) ) {
			$this->page( __( 'QR code turned off', 'yeffoprint-core' ), '<p class="lede">' . esc_html__( 'This QR code has been turned off.', 'yeffoprint-core' ) . '</p>', 410 );
		}
		if ( ! self::is_active( $post ) && ! $owner ) {
			$this->page( __( 'Almost ready', 'yeffoprint-core' ), '<p class="lede">' . esc_html__( 'This QR code starts working once its order is paid.', 'yeffoprint-core' ) . '</p>', 200 );
		}

		// The test report on a vial page (a tap, not another scan).
		if ( isset( $_GET['report'] ) && self::vial_data( $post )['report_upload'] && YeffoPrint_Coa_Links::serve( $post ) ) { // phpcs:ignore WordPress.Security.NonceVerification.Recommended
			exit;
		}

		if ( ! $owner ) {
			update_post_meta( $post->ID, self::META_SCANS, (int) get_post_meta( $post->ID, self::META_SCANS, true ) + 1 );
		}

		$target = (string) get_post_meta( $post->ID, self::META_TARGET, true );
		$mode   = (string) get_post_meta( $post->ID, self::META_MODE, true );
		// An uploaded file (a COA, class-coa-links.php) opens straight away.
		if ( 'file' === $mode && class_exists( 'YeffoPrint_Coa_Links' ) && YeffoPrint_Coa_Links::serve( $post ) ) {
			exit;
		}
		if ( 'link' === $mode && '' !== $target ) {
			wp_redirect( $target, 302, 'YeffoDesign' ); // phpcs:ignore WordPress.Security.SafeRedirect.wp_redirect_wp_redirect -- the customer's own link is the whole point.
			exit;
		}

		$this->vial_page( $post, $code, $owner );
	}

	/** My Account › QR Links with this link's editor open (asks to sign in first when needed). */
	public static function edit_url( string $code ): string {
		return function_exists( 'wc_get_account_endpoint_url' ) ? wc_get_account_endpoint_url( self::ENDPOINT ) . '?edit=' . rawurlencode( $code ) : home_url( '/my-account/' );
	}

	private function vial_page( \WP_Post $post, string $code, bool $owner ): void {
		$v    = self::vial_data( $post );
		$name = '' !== $v['name'] ? $v['name'] : $post->post_title;
		if ( $name === $code ) {
			$name = __( 'Vial', 'yeffoprint-core' );
		}

		$rows = [];
		$add  = static function ( string $label, string $value ) use ( &$rows ) {
			if ( '' !== trim( $value ) ) {
				$rows[] = '<div class="kv"><span>' . esc_html( $label ) . '</span><b>' . esc_html( $value ) . '</b></div>';
			}
		};
		if ( ! $v['hide_supplier'] || $owner ) {
			$add( __( 'Supplier', 'yeffoprint-core' ), $v['supplier'] );
		}
		$add( __( 'Received', 'yeffoprint-core' ), $v['received'] );
		$add( __( 'Mixed', 'yeffoprint-core' ), $v['mixed'] );
		$add( __( 'Strength', 'yeffoprint-core' ), $v['strength'] );
		$add( __( 'Use by', 'yeffoprint-core' ), $v['use_by'] );

		$html  = '<header class="top"><small>' . esc_html( self::display_url( $code ) ) . '</small><h1>' . esc_html( $name ) . '</h1>';
		$html .= '' !== $v['batch'] ? '<span class="pill">' . esc_html( sprintf( /* translators: %s: batch or lot */ __( 'Batch %s', 'yeffoprint-core' ), $v['batch'] ) ) . '</span>' : '';
		$html .= '</header>';

		if ( $rows ) {
			$html .= '<section class="sec">' . implode( '', $rows ) . '</section>';
		}

		$report = self::report_url( $post );
		if ( $report ) {
			$html .= '<section class="sec"><b>' . esc_html__( 'Test report', 'yeffoprint-core' ) . '</b>';
			$html .= '' !== $v['report_label'] ? '<p class="muted">' . esc_html( $v['report_label'] ) . '</p>' : '';
			$html .= '<a class="btn" href="' . esc_url( $report ) . '" target="_blank" rel="noopener nofollow">' . esc_html__( 'View test report', 'yeffoprint-core' ) . '</a></section>';
		}

		if ( '' !== $v['note'] ) {
			$html .= '<section class="sec"><p>' . esc_html( $v['note'] ) . '</p></section>';
		}

		$stock = $owner ? self::linked_stock( $v ) : null;
		if ( ( $v['total'] > 0 && ( $owner || $v['public_count'] ) ) || $stock ) {
			$html .= '<section class="sec">';
			if ( $v['total'] > 0 ) {
				$pct   = (int) round( 100 * $v['left'] / max( 1, $v['total'] ) );
				$html .= '<div class="count"><div><span class="muted">' . esc_html__( 'Vials left in this batch', 'yeffoprint-core' ) . '</span><br><b data-left>' . esc_html( sprintf( /* translators: 1: left, 2: total */ __( '%1$d of %2$d', 'yeffoprint-core' ), $v['left'], $v['total'] ) ) . '</b></div>';
				if ( $owner ) {
					$html .= '<button type="button" class="btn ghost" data-used' . ( $v['left'] < 1 && ! $stock ? ' disabled' : '' ) . '>' . esc_html__( 'Used one', 'yeffoprint-core' ) . '</button>';
				}
				$html .= '</div><div class="bar"><i data-bar style="width:' . $pct . '%"></i></div>';
			} elseif ( $stock ) {
				$html .= '<div class="count"><div><span class="muted">' . esc_html__( 'Opened a new one?', 'yeffoprint-core' ) . '</span></div><button type="button" class="btn ghost" data-used>' . esc_html__( 'Used one', 'yeffoprint-core' ) . '</button></div>';
			}
			if ( $stock ) {
				$html .= '<p class="yh"><span class="yh__dot">Y</span><span>' . sprintf(
					/* translators: 1: supply line, 2: count */
					esc_html__( 'Also takes one off %1$s in your YeffoHealth Supply (%2$s left).', 'yeffoprint-core' ),
					'<b>' . esc_html( self::stock_label( $stock ) ) . '</b>',
					'<b data-supply-left>' . (int) ( $stock['count'] ?? 0 ) . '</b>'
				) . '</span></p>';
			}
			$html .= '</section>';
		}

		if ( ! $rows && ! $report && '' === $v['note'] && ! $v['total'] && ! $stock ) {
			$html .= '<section class="sec"><p class="muted">' . esc_html__( 'Nothing has been added to this vial page yet.', 'yeffoprint-core' ) . '</p>';
			if ( ! is_user_logged_in() ) {
				$html .= '<p class="muted">' . esc_html__( 'Is this your QR code?', 'yeffoprint-core' ) . ' <a href="' . esc_url( self::edit_url( $code ) ) . '">' . esc_html__( 'Sign in to add your test report', 'yeffoprint-core' ) . '</a></p>';
			}
			$html .= '</section>';
		}

		if ( $owner ) {
			$edit  = self::edit_url( $code );
			$html .= '<p class="owner">' . esc_html__( 'Only you see the edit link and the "Used one" button.', 'yeffoprint-core' ) . ' <a href="' . esc_url( $edit ) . '">' . esc_html__( 'Edit this page', 'yeffoprint-core' ) . '</a></p>';
			$html .= '<script>(function(){var b=document.querySelector("[data-used]");if(!b)return;b.addEventListener("click",function(){b.disabled=true;fetch(' . wp_json_encode( rest_url( self::NAMESPACE . '/short-links/' . $code . '/used' ) ) . ',{method:"POST",credentials:"same-origin",headers:{"X-WP-Nonce":' . wp_json_encode( wp_create_nonce( 'wp_rest' ) ) . '}}).then(function(r){return r.json()}).then(function(d){if(d&&d.vial){var v=d.vial,l=document.querySelector("[data-left]"),s=document.querySelector("[data-supply-left]");if(l){l.textContent=v.left+" of "+v.total;document.querySelector("[data-bar]").style.width=Math.round(100*v.left/Math.max(1,v.total))+"%";}if(s&&d.supply_left!=null){s.textContent=d.supply_left;}b.disabled=l?v.left<1&&!s:false;}else{b.disabled=false;}}).catch(function(){b.disabled=false;});});})();</script>';
		}

		$html .= '<footer>' . sprintf(
			/* translators: %s: site link */
			esc_html__( 'QR page by %s', 'yeffoprint-core' ),
			'<a href="' . esc_url( home_url( '/' ) ) . '">YeffoDesign</a>'
		) . '</footer>';

		$this->page( $name, $html, 200, false );
	}

	/** A small standalone page (no theme): it loads fast on a phone in a fridge-door hurry. */
	private function page( string $title, string $body, int $status, bool $simple = true ): void {
		status_header( $status );
		header( 'Content-Type: text/html; charset=utf-8' );
		if ( $simple ) {
			$body = '<header class="top"><h1>' . esc_html( $title ) . '</h1></header><section class="sec">' . $body . '</section><footer><a href="' . esc_url( home_url( '/' ) ) . '">YeffoDesign</a></footer>';
		}
		echo '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>' . esc_html( $title ) . '</title><style>'
			. 'body{margin:0;background:#F4F5F8;color:#161B2C;font:16px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif}'
			. 'main{max-width:520px;margin:0 auto;padding-bottom:28px}.top{background:#161B2C;color:#fff;padding:28px 20px 20px}.top small{color:#9AA3B8;font-size:13px}.top h1{margin:4px 0 8px;font-size:26px;line-height:1.2}'
			. '.pill{display:inline-block;background:#E6007E;color:#fff;border-radius:99px;font-size:12px;font-weight:700;padding:3px 10px}'
			. '.sec{background:#fff;margin:12px 14px 0;border-radius:14px;padding:14px 16px;border:1px solid #E3E6EE}.sec p{margin:0}.lede{font-size:17px}'
			. '.kv{display:flex;justify-content:space-between;gap:12px;padding:7px 0;border-bottom:1px solid #F0F1F5}.kv:last-child{border:0}.kv span,.muted{color:#5B6275}.kv b{text-align:right}'
			. '.btn{display:block;text-align:center;border-radius:12px;padding:12px;font-weight:700;margin-top:10px;background:#E6007E;color:#fff;text-decoration:none;border:0;font-size:16px;cursor:pointer}'
			. '.btn.ghost{background:#fff;color:#161B2C;border:2px solid #E3E6EE;margin:0;padding:9px 14px}.btn[disabled]{opacity:.5}'
			. '.count{display:flex;align-items:center;justify-content:space-between}.count b{font-size:28px}.bar{height:8px;border-radius:9px;background:#EEF0F4;margin-top:10px;overflow:hidden}.bar i{display:block;height:100%;background:#14A37F}'
			. '.yh{display:flex;gap:10px;align-items:center;margin:16px 0 0;font-size:14px;color:#5B6275}.yh__dot{flex:none;width:26px;height:26px;border-radius:8px;background:#14A37F;color:#fff;font-weight:800;display:grid;place-items:center;font-size:14px}'
			. '.owner{margin:14px 16px 0;font-size:14px;color:#5B6275}.owner a,footer a{color:#E6007E;font-weight:600}footer{text-align:center;margin-top:22px;font-size:13px;color:#5B6275}'
			. '</style></head><body><main>' . $body . '</main></body></html>'; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- built from escaped parts above.
		exit;
	}

	/* ------------------------------------------------------------------
	 * REST
	 * ---------------------------------------------------------------- */

	public function register_routes(): void {
		register_rest_route( self::NAMESPACE, '/short-links', [
			[
				'methods'             => \WP_REST_Server::READABLE,
				'callback'            => [ $this, 'rest_list' ],
				'permission_callback' => 'is_user_logged_in',
			],
			[
				'methods'             => \WP_REST_Server::CREATABLE,
				'callback'            => [ $this, 'rest_create' ],
				'permission_callback' => [ 'YeffoPrint_Rest_Security', 'guest_or_nonced_write' ],
			],
		] );

		register_rest_route( self::NAMESPACE, '/short-links/(?P<code>[A-Za-z0-9]{4,10})', [
			[
				'methods'             => \WP_REST_Server::EDITABLE,
				'callback'            => [ $this, 'rest_update' ],
				'permission_callback' => [ $this, 'can_write' ],
			],
			[
				'methods'             => \WP_REST_Server::DELETABLE,
				'callback'            => [ $this, 'rest_delete' ],
				'permission_callback' => [ $this, 'can_write' ],
			],
		] );

		register_rest_route( self::NAMESPACE, '/short-links/(?P<code>[A-Za-z0-9]{4,10})/used', [
			'methods'             => \WP_REST_Server::CREATABLE,
			'callback'            => [ $this, 'rest_used' ],
			'permission_callback' => [ $this, 'can_write' ],
		] );

		register_rest_route( self::NAMESPACE, '/short-links/(?P<code>[A-Za-z0-9]{4,10})/report', [
			'methods'             => \WP_REST_Server::CREATABLE,
			'callback'            => [ $this, 'rest_report' ],
			'permission_callback' => [ $this, 'can_write' ],
		] );
	}

	/** Signed in (cookie + REST nonce) and allowed to edit this link. Static so class-coa-links.php's routes can use it too. */
	public static function can_write( \WP_REST_Request $request ) {
		if ( ! is_user_logged_in() ) {
			return new \WP_Error( 'rest_forbidden', __( 'Please sign in to change your QR links.', 'yeffoprint-core' ), [ 'status' => 401 ] );
		}
		$post = self::find( (string) $request['code'] );
		if ( ! $post || ! self::can_edit( $post, get_current_user_id() ) ) {
			return new \WP_Error( 'rest_forbidden', __( 'That QR link isn’t on your account.', 'yeffoprint-core' ), [ 'status' => 403 ] );
		}
		return true;
	}

	/** The JSON shape the account page and the sticker page use. */
	public static function to_array( \WP_Post $post ): array {
		$code = (string) get_post_meta( $post->ID, self::META_CODE, true );
		$v    = self::vial_data( $post );
		return [
			'code'        => $code,
			'label'       => $post->post_title !== $code ? $post->post_title : '',
			'url'         => home_url( '/v/' . $code ),
			'display'     => self::display_url( $code ),
			'qr_text'     => self::qr_url( $code ),
			'mode'        => (string) get_post_meta( $post->ID, self::META_MODE, true ),
			'target'      => (string) get_post_meta( $post->ID, self::META_TARGET, true ),
			'scans'       => (int) get_post_meta( $post->ID, self::META_SCANS, true ),
			'active'      => self::is_active( $post ),
			'disabled'    => '1' === get_post_meta( $post->ID, self::META_DISABLED, true ),
			'printed'     => (int) get_post_meta( $post->ID, self::META_ORDER, true ) > 0,
			'vial'        => array_merge( $v, [ 'report_file' => self::report_file_url( $post ) ] ),
			'file'        => class_exists( 'YeffoPrint_Coa_Links' ) ? YeffoPrint_Coa_Links::public_info( $post->ID ) : null,
			'created'     => get_post_time( 'c', true, $post ),
		];
	}

	/** Links on this account: ones the customer made, plus ones printed on their orders. */
	public static function links_for_user( int $user_id ): array {
		$ids = get_posts( [
			'post_type'      => self::POST_TYPE,
			'post_status'    => 'publish',
			'author'         => $user_id,
			'posts_per_page' => self::MAX_PER_USER,
			'fields'         => 'ids',
			'orderby'        => 'date',
			'order'          => 'DESC',
		] );

		// Guest orders linked to this account later (class-guest-order-linking.php): adopt their links.
		if ( function_exists( 'wc_get_orders' ) ) {
			$order_ids = wc_get_orders( [ 'customer_id' => $user_id, 'limit' => 200, 'return' => 'ids' ] );
			if ( $order_ids ) {
				$orphans = get_posts( [
					'post_type'      => self::POST_TYPE,
					'post_status'    => 'publish',
					'author'         => 0,
					'posts_per_page' => 100,
					'fields'         => 'ids',
					'meta_query'     => [ [ 'key' => self::META_ORDER, 'value' => array_map( 'intval', $order_ids ), 'compare' => 'IN' ] ], // phpcs:ignore WordPress.DB.SlowDBQuery.slow_query_meta_query
				] );
				foreach ( $orphans as $orphan_id ) {
					wp_update_post( [ 'ID' => $orphan_id, 'post_author' => $user_id ] );
					$ids[] = $orphan_id;
				}
			}
		}

		return array_values( array_filter( array_map( static function ( $id ) {
			$post = get_post( $id );
			return $post ? self::to_array( $post ) : null;
		}, array_unique( $ids ) ) ) );
	}

	public function rest_list() {
		$user_id = get_current_user_id();
		return rest_ensure_response( [
			'links'  => self::links_for_user( $user_id ),
			'supply' => self::supply_items( $user_id ),
		] );
	}

	public function rest_create( \WP_REST_Request $request ) {
		$user_id = get_current_user_id();
		$limit   = $user_id ? 60 : 20;
		if ( YeffoPrint_Spam_Guard::over_limit( 'short-links', $limit, HOUR_IN_SECONDS ) ) {
			YeffoPrint_Spam_Guard::record( 'short-links', 'Too many QR links from one connection', '' );
			return new \WP_Error( 'yeffoprint_rate_limited', __( 'Too many QR links made recently. Please wait a few minutes and try again.', 'yeffoprint-core' ), [ 'status' => 429 ] );
		}

		$raw_target = trim( (string) $request->get_param( 'target' ) );
		$target     = self::clean_target( $raw_target );
		if ( '' !== $raw_target && '' === $target ) {
			return new \WP_Error( 'yeffoprint_short_link_bad_target', __( 'That link doesn’t look right. Please use a full link starting with https://.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}

		$vial = (array) $request->get_param( 'vial' );
		$post = self::create( $user_id, [
			'target' => $target,
			'label'  => (string) $request->get_param( 'label' ),
			'vial'   => $user_id ? $vial : array_intersect_key( $vial, array_flip( [ 'name', 'batch' ] ) ),
		] );
		if ( is_wp_error( $post ) ) {
			return $post;
		}
		return rest_ensure_response( [ 'link' => self::to_array( $post ) ] );
	}

	public function rest_update( \WP_REST_Request $request ) {
		$post = self::find( (string) $request['code'] );

		if ( null !== $request->get_param( 'label' ) ) {
			$label = mb_substr( sanitize_text_field( (string) $request->get_param( 'label' ) ), 0, 60 );
			wp_update_post( [ 'ID' => $post->ID, 'post_title' => '' !== $label ? $label : (string) get_post_meta( $post->ID, self::META_CODE, true ) ] );
		}

		$mode = (string) $request->get_param( 'mode' );
		// Back to an uploaded COA file, when the link has one (class-coa-links.php).
		if ( 'file' === $mode && class_exists( 'YeffoPrint_Coa_Links' ) ) {
			if ( ! YeffoPrint_Coa_Links::file_info( $post->ID ) ) {
				return new \WP_Error( 'yeffoprint_short_link_no_file', __( 'Please upload your COA file first.', 'yeffoprint-core' ), [ 'status' => 400 ] );
			}
			update_post_meta( $post->ID, self::META_MODE, 'file' );
		}
		if ( in_array( $mode, [ 'link', 'vial' ], true ) ) {
			if ( 'link' === $mode ) {
				$raw    = (string) $request->get_param( 'target' );
				$target = self::clean_target( $raw );
				if ( '' === $target ) {
					return new \WP_Error( 'yeffoprint_short_link_bad_target', __( 'Please add the link your QR code should open, starting with https://.', 'yeffoprint-core' ), [ 'status' => 400 ] );
				}
				update_post_meta( $post->ID, self::META_TARGET, $target );
			}
			update_post_meta( $post->ID, self::META_MODE, $mode );
		}

		$vial = $request->get_param( 'vial' );
		if ( is_array( $vial ) ) {
			$current = self::vial_data( $post );
			if ( array_key_exists( 'report_url', $vial ) && '' !== trim( (string) $vial['report_url'] ) && '' === self::clean_target( (string) $vial['report_url'] ) ) {
				return new \WP_Error( 'yeffoprint_short_link_bad_report', __( 'That test report link doesn’t look right. Please use a full link starting with https://.', 'yeffoprint-core' ), [ 'status' => 400 ] );
			}
			if ( ! empty( $vial['remove_report_file'] ) ) {
				$current['report_id'] = 0;
				if ( $current['report_upload'] ) {
					$current['report_upload'] = false;
					YeffoPrint_Coa_Links::remove_file( $post->ID );
				}
			}
			self::save_vial( $post->ID, $vial, $current );
		}

		return rest_ensure_response( [ 'link' => self::to_array( get_post( $post->ID ) ) ] );
	}

	public function rest_delete( \WP_REST_Request $request ) {
		$post = self::find( (string) $request['code'] );
		if ( (int) get_post_meta( $post->ID, self::META_ORDER, true ) ) {
			return new \WP_Error( 'yeffoprint_short_link_printed', __( 'This QR code is already printed on stickers, so it can’t be deleted. You can point it somewhere else instead.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}
		wp_delete_post( $post->ID, true );
		return rest_ensure_response( [ 'deleted' => true ] );
	}

	public function rest_used( \WP_REST_Request $request ) {
		$post = self::find( (string) $request['code'] );
		$v    = self::vial_data( $post );
		if ( $v['total'] > 0 ) {
			self::save_vial( $post->ID, [ 'left' => max( 0, $v['left'] - 1 ) ], $v );
		}
		$supply_left = self::use_from_supply( $v );
		return rest_ensure_response( [
			'vial'        => self::vial_data( get_post( $post->ID ) ),
			'supply_left' => $supply_left,
		] );
	}

	/** Uploads a test report (PDF or image, up to 10 MB) and puts it on the vial page. */
	public function rest_report( \WP_REST_Request $request ) {
		$post  = self::find( (string) $request['code'] );
		$files = $request->get_file_params();
		$file  = $files['file'] ?? null;
		if ( ! $file || ! empty( $file['error'] ) || empty( $file['tmp_name'] ) ) {
			return new \WP_Error( 'yeffoprint_report_missing', __( 'Please choose a PDF or picture of the test report.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}
		if ( (int) $file['size'] > 10 * MB_IN_BYTES ) {
			return new \WP_Error( 'yeffoprint_report_big', __( 'That file is over 10 MB. Please use a smaller PDF.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}
		$check = wp_check_filetype_and_ext( $file['tmp_name'], $file['name'] );
		if ( ! in_array( $check['type'], [ 'application/pdf', 'image/png', 'image/jpeg', 'image/webp' ], true ) ) {
			return new \WP_Error( 'yeffoprint_report_type', __( 'Test reports can be a PDF, PNG, JPG or WebP file.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}
		if ( YeffoPrint_Spam_Guard::over_limit( 'short-link-reports', 30, HOUR_IN_SECONDS ) ) {
			return new \WP_Error( 'yeffoprint_rate_limited', __( 'Too many uploads recently. Please wait a few minutes and try again.', 'yeffoprint-core' ), [ 'status' => 429 ] );
		}

		require_once ABSPATH . 'wp-admin/includes/file.php';
		require_once ABSPATH . 'wp-admin/includes/media.php';
		require_once ABSPATH . 'wp-admin/includes/image.php';

		$attachment_id = media_handle_sideload( $file, 0 );
		if ( is_wp_error( $attachment_id ) ) {
			return new \WP_Error( 'yeffoprint_report_failed', __( 'Couldn’t upload the test report. Please try again.', 'yeffoprint-core' ), [ 'status' => 500 ] );
		}
		wp_update_post( [ 'ID' => $attachment_id, 'post_author' => get_current_user_id() ] );

		$v              = self::vial_data( $post );
		$v['report_id'] = (int) $attachment_id;
		if ( $v['report_upload'] ) { // The new file replaces the one uploaded while ordering.
			$v['report_upload'] = false;
			YeffoPrint_Coa_Links::remove_file( $post->ID );
		}
		update_post_meta( $post->ID, self::META_VIAL, wp_json_encode( $v ) );

		return rest_ensure_response( [ 'link' => self::to_array( get_post( $post->ID ) ) ] );
	}

	/* ------------------------------------------------------------------
	 * My Account › QR Links
	 * ---------------------------------------------------------------- */

	public function render_account(): void {
		echo '<div id="yp-qr-links" class="yp-ql"><p class="yp-ql__status" data-ql-status>' . esc_html__( 'Loading your QR links…', 'yeffoprint-core' ) . '</p></div>';
	}

	public function enqueue_account(): void {
		// Not is_wc_endpoint_url(): WooCommerce only knows its own endpoints, so it's always false
		// for this one and the page sat on "Loading your QR links…".
		if ( ! function_exists( 'is_account_page' ) || ! is_account_page() || ! isset( $GLOBALS['wp']->query_vars[ self::ENDPOINT ] ) || ! is_user_logged_in() ) {
			return;
		}
		$js  = 'assets/frontend/qr-links.js';
		$css = 'assets/frontend/qr-links.css';
		wp_enqueue_style( 'yeffoprint-qr-links', YEFFOPRINT_CORE_URL . $css, [], yeffoprint_core_asset_version( $css ) );
		wp_enqueue_script( 'yeffoprint-qr-links', YEFFOPRINT_CORE_URL . $js, [], yeffoprint_core_asset_version( $js ), true );
		wp_localize_script( 'yeffoprint-qr-links', 'yeffoprintQrLinks', [
			'restUrl'    => esc_url_raw( rest_url( self::NAMESPACE . '/' ) ),
			'nonce'      => wp_create_nonce( 'wp_rest' ),
			'stickerUrl' => home_url( '/sticker-packs/?collection=vial' ),
			'trackerUrl' => home_url( '/tracker/' ),
		] );
	}

	/* ------------------------------------------------------------------
	 * wp-admin list
	 * ---------------------------------------------------------------- */

	public function admin_columns( array $columns ): array {
		return [
			'cb'          => $columns['cb'] ?? '',
			'title'       => __( 'Name', 'yeffoprint-core' ),
			'yp_sl_code'  => __( 'Short link', 'yeffoprint-core' ),
			'yp_sl_goes'  => __( 'Opens', 'yeffoprint-core' ),
			'yp_sl_scans' => __( 'Scans', 'yeffoprint-core' ),
			'yp_sl_state' => __( 'Status', 'yeffoprint-core' ),
			'author'      => __( 'Customer', 'yeffoprint-core' ),
			'date'        => $columns['date'] ?? __( 'Date', 'yeffoprint-core' ),
		];
	}

	public function admin_column( string $column, int $post_id ): void {
		$post = get_post( $post_id );
		switch ( $column ) {
			case 'yp_sl_code':
				$code = (string) get_post_meta( $post_id, self::META_CODE, true );
				echo '<a href="' . esc_url( home_url( '/v/' . $code ) ) . '" target="_blank" rel="noopener">' . esc_html( self::display_url( $code ) ) . '</a>';
				break;
			case 'yp_sl_goes':
				$target = (string) get_post_meta( $post_id, self::META_TARGET, true );
				$file   = class_exists( 'YeffoPrint_Coa_Links' ) ? YeffoPrint_Coa_Links::file_info( $post_id ) : null;
				if ( $file && 'file' === get_post_meta( $post_id, self::META_MODE, true ) ) {
					echo esc_html( sprintf( /* translators: %s: file name */ __( 'COA file: %s', 'yeffoprint-core' ), $file['name'] ) );
					break;
				}
				echo 'link' === get_post_meta( $post_id, self::META_MODE, true ) && $target
					? '<a href="' . esc_url( $target ) . '" target="_blank" rel="noopener nofollow">' . esc_html( wp_html_excerpt( $target, 60, '…' ) ) . '</a>'
					: esc_html__( 'Vial page', 'yeffoprint-core' );
				break;
			case 'yp_sl_scans':
				echo (int) get_post_meta( $post_id, self::META_SCANS, true );
				break;
			case 'yp_sl_state':
				$order_id = (int) get_post_meta( $post_id, self::META_ORDER, true );
				if ( '1' === get_post_meta( $post_id, self::META_DISABLED, true ) ) {
					esc_html_e( 'Turned off', 'yeffoprint-core' );
				} elseif ( $post && self::is_active( $post ) ) {
					esc_html_e( 'Working', 'yeffoprint-core' );
				} else {
					esc_html_e( 'Waiting for payment', 'yeffoprint-core' );
				}
				if ( $order_id ) {
					echo '<br><small>' . esc_html( sprintf( /* translators: %d: order number */ __( 'Order #%d', 'yeffoprint-core' ), $order_id ) ) . '</small>';
				}
				break;
		}
	}

	public function admin_row_actions( array $actions, \WP_Post $post ): array {
		if ( self::POST_TYPE !== $post->post_type || ! current_user_can( 'manage_woocommerce' ) ) {
			return $actions;
		}
		$off   = '1' === get_post_meta( $post->ID, self::META_DISABLED, true );
		$url   = wp_nonce_url( admin_url( 'admin-post.php?action=yp_short_link_toggle&post=' . $post->ID ), 'yp_short_link_toggle_' . $post->ID );
		$keep  = array_intersect_key( $actions, array_flip( [ 'trash', 'delete' ] ) );
		$keep['yp_toggle'] = '<a href="' . esc_url( $url ) . '">' . ( $off ? esc_html__( 'Turn on', 'yeffoprint-core' ) : esc_html__( 'Turn off', 'yeffoprint-core' ) ) . '</a>';
		return $keep;
	}

	/* ------------------------------------------------------------------
	 * The shop's own named links
	 * ---------------------------------------------------------------- */

	/**
	 * Links the shop prints on its own things: the truck decal and the
	 * promo stickers tucked into orders (print-files/README.md). Made
	 * once, owned by the first administrator, opening the homepage until
	 * changed (My Account › QR Links, or the form on wp-admin › QR Short
	 * Links). Direct request: "The QR code we made should just lead to
	 * the YeffoDesign homepage".
	 */
	public const SHOP_LINKS = [
		'TRUCK'  => 'Truck door decal',
		'THANKS' => 'Thank-you insert sticker',
		'REVIEW' => 'Review insert sticker',
	];

	public function seed_shop_links(): void {
		if ( get_option( 'yeffoprint_shop_links_seeded' ) ) {
			return;
		}
		$owner = self::shop_owner();
		if ( ! $owner ) {
			return;
		}
		foreach ( self::SHOP_LINKS as $code => $label ) {
			if ( ! self::find( $code ) ) {
				self::shop_link( $owner, $code, home_url( '/' ), $label );
			}
		}
		update_option( 'yeffoprint_shop_links_seeded', 1, false );
	}

	private static function shop_owner(): int {
		$admins = get_users( [ 'role' => 'administrator', 'number' => 1, 'orderby' => 'ID', 'order' => 'ASC', 'fields' => 'ID' ] );
		return $admins ? (int) $admins[0] : 0;
	}

	/** @return \WP_Post|\WP_Error */
	public static function shop_link( int $owner, string $code, string $target, string $label ) {
		$post = self::create( $owner, [ 'code' => $code, 'target' => $target, 'label' => $label ] );
		if ( ! is_wp_error( $post ) ) {
			update_post_meta( $post->ID, self::META_ACTIVE, '1' ); // The shop's own link works right away.
		}
		return $post;
	}

	/** "New shop link" form above the wp-admin › QR Short Links list. */
	public function admin_shop_link_form(): void {
		$screen = function_exists( 'get_current_screen' ) ? get_current_screen() : null;
		if ( ! $screen || 'edit-' . self::POST_TYPE !== $screen->id || ! current_user_can( 'manage_woocommerce' ) ) {
			return;
		}
		$note = sanitize_text_field( wp_unslash( (string) ( $_GET['yp_shop_link'] ?? '' ) ) ); // phpcs:ignore WordPress.Security.NonceVerification.Recommended -- display only.
		if ( '' !== $note ) {
			echo '<div class="notice notice-info is-dismissible"><p>' . esc_html( $note ) . '</p></div>';
		}
		echo '<div class="notice notice-info"><form method="post" action="' . esc_url( admin_url( 'admin-post.php' ) ) . '" style="display:flex;flex-wrap:wrap;gap:8px;align-items:end;padding:10px 0">';
		echo '<input type="hidden" name="action" value="yp_short_link_shop">';
		wp_nonce_field( 'yp_short_link_shop' );
		echo '<strong style="width:100%">' . esc_html__( 'New shop link (for your own stickers, signs and decals)', 'yeffoprint-core' ) . '</strong>';
		echo '<label>' . esc_html( preg_replace( '#^https?://#', '', home_url( '/v/' ) ) ) . ' <input name="code" required pattern="[A-Za-z0-9]{4,10}" maxlength="10" placeholder="SPRING" style="width:110px;text-transform:uppercase"></label>';
		echo '<label>' . esc_html__( 'Opens', 'yeffoprint-core' ) . ' <input name="target" type="url" required value="' . esc_attr( home_url( '/' ) ) . '" style="width:280px"></label>';
		echo '<label>' . esc_html__( 'Name', 'yeffoprint-core' ) . ' <input name="label" maxlength="60" placeholder="' . esc_attr__( 'Spring flyer', 'yeffoprint-core' ) . '"></label>';
		submit_button( __( 'Make link', 'yeffoprint-core' ), 'secondary', 'submit', false );
		echo '</form></div>';
	}

	public function admin_shop_link_save(): void {
		check_admin_referer( 'yp_short_link_shop' );
		if ( ! current_user_can( 'manage_woocommerce' ) ) {
			wp_die( esc_html__( 'Not allowed.', 'yeffoprint-core' ) );
		}
		$code   = self::normalize_code( (string) wp_unslash( $_POST['code'] ?? '' ) );
		$target = self::clean_target( (string) wp_unslash( $_POST['target'] ?? '' ) );
		$label  = sanitize_text_field( (string) wp_unslash( $_POST['label'] ?? '' ) );
		if ( '' === $target ) {
			$note = __( 'That link doesn’t look right. Please use a full link starting with https://.', 'yeffoprint-core' );
		} else {
			$post = self::shop_link( get_current_user_id(), $code, $target, $label );
			$note = is_wp_error( $post ) ? $post->get_error_message() : sprintf( /* translators: %s: short link */ __( 'Made %s.', 'yeffoprint-core' ), self::display_url( $code ) );
		}
		wp_safe_redirect( add_query_arg( 'yp_shop_link', rawurlencode( $note ), admin_url( 'edit.php?post_type=' . self::POST_TYPE ) ) );
		exit;
	}

	public function admin_toggle(): void {
		$post_id = absint( $_GET['post'] ?? 0 ); // phpcs:ignore WordPress.Security.NonceVerification.Recommended -- checked just below.
		check_admin_referer( 'yp_short_link_toggle_' . $post_id );
		if ( ! current_user_can( 'manage_woocommerce' ) || self::POST_TYPE !== get_post_type( $post_id ) ) {
			wp_die( esc_html__( 'Not allowed.', 'yeffoprint-core' ) );
		}
		$off = '1' === get_post_meta( $post_id, self::META_DISABLED, true );
		update_post_meta( $post_id, self::META_DISABLED, $off ? '0' : '1' );
		if ( $off ) {
			update_post_meta( $post_id, self::META_ACTIVE, '1' ); // Turning a link back on is the shop's say-so.
		}
		wp_safe_redirect( admin_url( 'edit.php?post_type=' . self::POST_TYPE ) );
		exit;
	}
}
