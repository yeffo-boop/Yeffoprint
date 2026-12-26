<?php
/**
 * Customer designs: a Template that belongs to one customer.
 *
 * Direct request (2026-12-08): "I've been making custom designs for
 * customers for a while, is there a way for me to attach an svg
 * template of their custom design to their account so they can order
 * easily and the site will generate the printable pdf for me like the
 * template labels?"
 *
 * A customer design is an ordinary published `yp_template` (same SVG
 * file, slots, sizes, materials, pricing, linked product, cart,
 * order lines, Production view and print PDFs) with one extra meta
 * value: the WordPress user it belongs to. This class keeps it out of
 * every public list and lets only that customer (and staff) open,
 * preview or order it.
 *
 *  - Lists: any WP_Query for templates (shop gallery, search, related
 *    designs, sitemaps, llms.txt, Telegram search, the public
 *    /wp/v2/yp_template route) skips customer designs. Staff requests
 *    with context=edit (the admin app) still get them.
 *  - Its own page: 404 for everyone but the owner and staff; never
 *    indexed.
 *  - Configurator data, the public REST item route and Add to Cart
 *    check can_access() too.
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Customer_Template {

	/** WordPress user ID the design belongs to. Absent = normal shop template. */
	public const META = '_yp_customer_id';

	/** Short link code: yeffodesign.com/d/CODE opens the design's order page. */
	public const META_CODE = '_yp_design_code';

	/**
	 * What the customer calls it when they order ("the Peptydes label"),
	 * comma-separated if they use more than one name. Jeff 2026-12-08:
	 * a Telegram or email order that names it should land on this design.
	 */
	public const META_NAME = '_yp_design_name';

	// Letters and digits that can't be confused with each other (no 0/O, 1/I/L).
	private const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

	/** WP_Query var that turns the "hide customer designs" filter off. */
	public const QUERY_VAR = 'yp_include_customer_designs';

	public function __construct() {
		add_action( 'pre_get_posts', [ $this, 'hide_from_lists' ] );
		add_action( 'template_redirect', [ $this, 'guard_single_page' ], 1 );
		add_filter( 'wp_robots', [ $this, 'noindex' ] );
		add_filter( 'rest_request_before_callbacks', [ $this, 'guard_rest_item' ], 10, 3 );
		add_action( 'rest_api_init', [ $this, 'register_rest_field' ] );
		add_action( 'parse_request', [ $this, 'maybe_serve_short_link' ], 1 );

		// My Account › My Designs (endpoint registered in class-account-endpoints.php).
		add_action( 'woocommerce_account_my-designs_endpoint', [ $this, 'render_my_designs' ] );
		add_filter( 'woocommerce_account_menu_items', [ $this, 'menu_item_only_with_designs' ], 20 );

		// Steer owners to their design from the usual label pages (Jeff 2026-12-08:
		// customers with a saved design almost always reorder just that).
		add_filter( 'render_block_yeffoprint/work-strip', [ $this, 'banner_after_strip' ], 10, 2 );
		add_filter( 'render_block_yeffoprint/page-hero', [ $this, 'banner_after_strip' ], 10, 2 );
		add_filter( 'render_block_core/navigation-link', [ $this, 'menu_link_before_templates' ], 10, 2 );
	}

	/* ---------- Data ---------- */

	public static function owner( int $template_id ): int {
		return (int) get_post_meta( $template_id, self::META, true );
	}

	/**
	 * Other accounts a design is shared with (Jeff 2026-12-11: one
	 * business, two people with their own accounts). They see it in My
	 * Designs and order it like the owner. One meta row per user ID.
	 */
	public const META_SHARED = '_yp_shared_with';

	/** @return int[] User IDs the design is shared with (not the owner). */
	public static function shared_with( int $template_id ): array {
		$owner = self::owner( $template_id );
		return array_values( array_unique( array_filter( array_map( 'intval', (array) get_post_meta( $template_id, self::META_SHARED ) ), static function ( $id ) use ( $owner ) {
			return $id > 0 && $id !== $owner;
		} ) ) );
	}

	/** @param int[] $user_ids Replaces the list; unknown accounts and the owner are left out. */
	public static function set_shared_with( int $template_id, array $user_ids ): void {
		$owner = self::owner( $template_id );
		delete_post_meta( $template_id, self::META_SHARED );
		foreach ( array_unique( array_map( 'absint', $user_ids ) ) as $user_id ) {
			if ( $user_id && $user_id !== $owner && get_userdata( $user_id ) ) {
				add_post_meta( $template_id, self::META_SHARED, $user_id );
			}
		}
	}

	/** @return int[] Owner first, then everyone it's shared with. */
	public static function people( int $template_id ): array {
		$owner = self::owner( $template_id );
		return $owner ? array_merge( [ $owner ], self::shared_with( $template_id ) ) : [];
	}

	/** @return array[] { id, name, email } for each account it's shared with. */
	public static function shared_summaries( int $template_id ): array {
		return array_values( array_filter( array_map( [ __CLASS__, 'user_summary' ], self::shared_with( $template_id ) ) ) );
	}

	public static function is_customer_design( int $template_id ): bool {
		return self::owner( $template_id ) > 0;
	}

	/** Sets (or clears, with 0) who a template belongs to. */
	public static function set_owner( int $template_id, int $user_id ): void {
		if ( $user_id > 0 ) {
			update_post_meta( $template_id, self::META, $user_id );
			self::short_code( $template_id ); // make sure it has one.
		} else {
			delete_post_meta( $template_id, self::META );
			delete_post_meta( $template_id, self::META_SHARED ); // a shop template is shared with no one.
		}
	}

	public static function order_name( int $template_id ): string {
		return (string) get_post_meta( $template_id, self::META_NAME, true );
	}

	public static function set_order_name( int $template_id, string $name ): void {
		$name = mb_substr( trim( preg_replace( '/\s+/', ' ', sanitize_text_field( $name ) ) ), 0, 80 );
		if ( '' === $name ) {
			delete_post_meta( $template_id, self::META_NAME );
		} else {
			update_post_meta( $template_id, self::META_NAME, $name );
		}
	}

	/**
	 * The customers' own published designs, as the order reader sees them
	 * (YeffoPrint_Email_Order_Reader): only the people the order is from,
	 * so nobody else's private design is ever offered.
	 *
	 * @param int[] $user_ids
	 * @return array[] { id, title, order_names[], customer_email, size_ids, material_ids, label_fields[] }
	 */
	public static function reader_catalog( array $user_ids ): array {
		$out = [];
		foreach ( array_unique( array_filter( array_map( 'intval', $user_ids ) ) ) as $user_id ) {
			$user = get_userdata( $user_id );
			if ( ! $user ) {
				continue;
			}
			foreach ( self::get_for_customer( $user_id ) as $template_id ) {
				$fields = [];
				// With the design's own fields (a bag's "Count"), except standard wording and
				// per-mL strengths, which YeffoPrint_Label_Svg::fill_own() works out.
				foreach ( YeffoPrint_Field_Schema::get_with_colors( $template_id ) as $field ) {
					$worked_out = ! empty( $field['times'] ) || ! empty( $field['amount'] ) || ! empty( $field['more'] );
					if ( ! $worked_out && ! empty( $field['id'] ) && in_array( $field['type'] ?? 'text', [ 'text', 'textarea', 'qr_code' ], true ) ) {
						$fields[] = array_filter( [
							'id'        => (string) $field['id'],
							'label'     => (string) ( $field['label'] ?? '' ),
							'required'  => ! empty( $field['required'] ),
							'default'   => (string) ( $field['default'] ?? '' ),
							'max_chars' => (int) ( $field['max_chars'] ?? 0 ),
						] );
					}
				}
				$out[] = [
					'id'             => $template_id,
					'title'          => get_the_title( $template_id ),
					'order_names'    => array_values( array_filter( array_map( 'trim', explode( ',', self::order_name( $template_id ) ) ) ) ),
					'customer_email' => strtolower( $user->user_email ),
					'size_ids'       => array_values( array_map( 'absint', (array) get_post_meta( $template_id, YeffoPrint_Template_Meta::COMPATIBLE_SIZES, true ) ) ),
					'material_ids'   => array_values( array_map( 'absint', (array) get_post_meta( $template_id, YeffoPrint_Template_Meta::COMPATIBLE_MATERIALS, true ) ) ),
					'label_fields'   => $fields,
				];
			}
		}
		return $out;
	}

	/** A PNG of the design (made by the admin app on save), for the Telegram bot to show. Path relative to uploads. */
	public const META_PICTURE = '_yp_design_picture';

	public static function picture_path( int $template_id ): string {
		$rel     = (string) get_post_meta( $template_id, self::META_PICTURE, true );
		$uploads = wp_upload_dir( null, false );
		$path    = '' !== $rel && empty( $uploads['error'] ) ? trailingslashit( $uploads['basedir'] ) . $rel : '';
		return '' !== $path && is_readable( $path ) ? $path : '';
	}

	/**
	 * Saves the picture from a data:image/png;base64 URL (max 3 MB). The
	 * file name is random, so it can't be guessed from the design id.
	 *
	 * @return true|\WP_Error
	 */
	public static function save_picture( int $template_id, string $data_url ) {
		if ( ! preg_match( '#^data:image/png;base64,([A-Za-z0-9+/=]+)$#', $data_url, $m ) ) {
			return new \WP_Error( 'yeffoprint_design_picture', __( 'The design picture must be a PNG.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}
		$png = base64_decode( $m[1], true ); // phpcs:ignore WordPress.PHP.DiscouragedPHPFunctions.obfuscation_base64_decode
		if ( false === $png || strlen( $png ) > 3 * MB_IN_BYTES || 0 !== strpos( $png, "\x89PNG" ) ) {
			return new \WP_Error( 'yeffoprint_design_picture', __( 'The design picture could not be read.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}
		$uploads = wp_upload_dir( null, false );
		if ( ! empty( $uploads['error'] ) ) {
			return new \WP_Error( 'yeffoprint_design_picture', (string) $uploads['error'], [ 'status' => 500 ] );
		}
		$dir = trailingslashit( $uploads['basedir'] ) . 'yeffoprint-designs';
		if ( ! wp_mkdir_p( $dir ) ) {
			return new \WP_Error( 'yeffoprint_design_picture', __( 'The design picture could not be saved.', 'yeffoprint-core' ), [ 'status' => 500 ] );
		}
		if ( ! file_exists( $dir . '/index.html' ) ) {
			file_put_contents( $dir . '/index.html', '' ); // phpcs:ignore WordPress.WP.AlternativeFunctions.file_system_operations_file_put_contents
		}
		$rel = 'yeffoprint-designs/' . $template_id . '-' . wp_generate_password( 16, false ) . '.png';
		if ( false === file_put_contents( trailingslashit( $uploads['basedir'] ) . $rel, $png ) ) { // phpcs:ignore WordPress.WP.AlternativeFunctions.file_system_operations_file_put_contents
			return new \WP_Error( 'yeffoprint_design_picture', __( 'The design picture could not be saved.', 'yeffoprint-core' ), [ 'status' => 500 ] );
		}
		$old = self::picture_path( $template_id );
		update_post_meta( $template_id, self::META_PICTURE, $rel );
		if ( '' !== $old ) {
			wp_delete_file( $old );
		}
		return true;
	}

	/* ---------- Short links: yeffodesign.com/d/CODE ---------- */

	/** The design's short code, made on first use. Kept if the owner changes. */
	public static function short_code( int $template_id ): string {
		$code = (string) get_post_meta( $template_id, self::META_CODE, true );
		if ( '' !== $code ) {
			return $code;
		}
		$max = strlen( self::ALPHABET ) - 1;
		for ( $try = 0; $try < 20; $try++ ) {
			$code = '';
			for ( $i = 0; $i < 5; $i++ ) {
				$code .= self::ALPHABET[ random_int( 0, $max ) ];
			}
			if ( ! self::find_by_code( $code ) ) {
				update_post_meta( $template_id, self::META_CODE, $code );
				return $code;
			}
		}
		return '';
	}

	public static function short_url( int $template_id ): string {
		$code = self::is_customer_design( $template_id ) ? self::short_code( $template_id ) : '';
		return '' !== $code ? untrailingslashit( home_url() ) . '/d/' . $code : '';
	}

	public static function find_by_code( string $code ): int {
		$code = strtoupper( preg_replace( '/[^A-Za-z0-9]/', '', $code ) );
		if ( '' === $code ) {
			return 0;
		}
		$ids = get_posts( [
			'post_type'        => 'yp_template',
			'post_status'      => 'any',
			'posts_per_page'   => 1,
			'fields'           => 'ids',
			'no_found_rows'    => true,
			'meta_key'         => self::META_CODE, // phpcs:ignore WordPress.DB.SlowDBQuery
			'meta_value'       => $code, // phpcs:ignore WordPress.DB.SlowDBQuery
			self::QUERY_VAR    => true,
			'suppress_filters' => false,
		] );
		return $ids ? (int) $ids[0] : 0;
	}

	/**
	 * /d/CODE → the design's order page. Signed out: sign in first, then
	 * straight to it (guard_single_page()). Unknown, unpublished or no
	 * longer a customer design: the regular "page not found".
	 */
	/** Template ID a retired design was folded into; its /d/ link goes there. */
	public const META_MERGED_INTO = '_yp_merged_into';

	public function maybe_serve_short_link( \WP $wp ): void {
		if ( ! preg_match( '#^d/([A-Za-z0-9]{4,10})/?$#i', (string) $wp->request, $m ) ) {
			return;
		}
		$id = self::find_by_code( $m[1] );
		// A design folded into another one (e.g. its 10mL copy moved onto
		// the 3mL design as a size file): old links go to the one kept.
		$merged = $id ? (int) get_post_meta( $id, self::META_MERGED_INTO, true ) : 0;
		if ( $merged && 'publish' !== get_post_status( $id ) ) {
			$id = $merged;
		}
		if ( ! $id || 'publish' !== get_post_status( $id ) || ! self::is_customer_design( $id ) ) {
			return; // WordPress serves its normal 404.
		}
		nocache_headers();
		header( 'X-Robots-Tag: noindex, nofollow' );
		wp_safe_redirect( (string) get_permalink( $id ), 302, 'YeffoDesign' );
		exit;
	}

	/** Shop templates: everyone. Customer designs: the owner, the accounts it's shared with, and staff. */
	public static function can_access( int $template_id, ?int $user_id = null ): bool {
		$owner = self::owner( $template_id );
		if ( ! $owner ) {
			return true;
		}
		$user_id = null === $user_id ? get_current_user_id() : $user_id;
		if ( $user_id && ( $user_id === $owner || in_array( $user_id, self::shared_with( $template_id ), true ) ) ) {
			return true;
		}
		return $user_id ? user_can( $user_id, 'edit_posts' ) : false;
	}

	/**
	 * A customer's designs, newest first.
	 *
	 * @param bool $published_only Only the ones they can order right now.
	 * @return int[]
	 */
	public static function get_for_customer( int $user_id, bool $published_only = true ): array {
		if ( $user_id <= 0 ) {
			return [];
		}
		return array_map( 'intval', get_posts( [
			'post_type'        => 'yp_template',
			'post_status'      => $published_only ? 'publish' : [ 'publish', 'draft' ],
			'posts_per_page'   => 100,
			'orderby'          => 'date',
			'order'            => 'DESC',
			'fields'           => 'ids',
			// Their own designs and the ones shared with them.
			'meta_query'       => [ // phpcs:ignore WordPress.DB.SlowDBQuery
				'relation' => 'OR',
				[ 'key' => self::META, 'value' => (string) $user_id ],
				[ 'key' => self::META_SHARED, 'value' => (string) $user_id ],
			],
			self::QUERY_VAR    => true,
			'suppress_filters' => false,
		] ) );
	}

	/** { id, name, email } for the admin app, or null. */
	public static function owner_summary( int $template_id ): ?array {
		return self::user_summary( self::owner( $template_id ) );
	}

	/** { id, name, email } of one account, or null. */
	public static function user_summary( int $owner ): ?array {
		$user  = $owner ? get_userdata( $owner ) : false;
		if ( ! $user ) {
			return $owner ? [ 'id' => $owner, 'name' => __( '(deleted account)', 'yeffoprint-core' ), 'email' => '' ] : null;
		}
		$name = trim( $user->first_name . ' ' . $user->last_name );
		return [
			'id'    => (int) $user->ID,
			'name'  => '' !== $name ? $name : $user->display_name,
			'email' => $user->user_email,
		];
	}

	/**
	 * Small preview SVG with sample text (or the given values, keyed by
	 * slot name: compound, strength, batch, exp…). Null without a file.
	 */
	public static function preview_markup( int $template_id, array $by_slot = [] ): ?string {
		$svg = YeffoPrint_Label_Svg::get( $template_id );
		if ( ! $svg ) {
			return null;
		}
		$fields  = YeffoPrint_Field_Schema::get_with_colors( $template_id );
		$sample  = array_merge( [ 'compound' => __( 'Your compound', 'yeffoprint-core' ), 'strength' => '10mg', 'batch' => 'A-001', 'lot' => 'A-001', 'exp' => '12/2027' ], $by_slot );
		$values  = [];
		foreach ( (array) $svg['slots'] as $slot ) {
			$field_id = YeffoPrint_Label_Svg::resolve_slot( (string) $slot, $fields );
			if ( $field_id && isset( $sample[ $slot ] ) ) {
				$values[ $field_id ] = $sample[ $slot ];
			}
		}
		$markup = YeffoPrint_Label_Svg::filled_markup( $template_id, $values );
		return null === $markup ? null : self::unique_ids( $markup, 'ypd' . $template_id . '-' );
	}

	/** Prefixes ids (and their url(#…) / href="#…" uses) so several previews can share one page. */
	private static function unique_ids( string $markup, string $prefix ): string {
		$markup = preg_replace( '/\bid="([^"]+)"/', 'id="' . $prefix . '$1"', $markup );
		$markup = preg_replace( '/url\(\s*([\'"]?)#/', 'url($1#' . $prefix, $markup );
		return (string) preg_replace( '/(href=")#/', '$1#' . $prefix, $markup );
	}

	/* ---------- My Account › My Designs ---------- */

	public function menu_item_only_with_designs( array $items ): array {
		if ( isset( $items['my-designs'] ) && ! self::get_for_customer( get_current_user_id() ) ) {
			unset( $items['my-designs'] );
		}
		return $items;
	}

	/**
	 * The customer's most recent order line for a design, for "Repeat last
	 * order" (class-reorder.php's ?reorder=ORDER:ITEM restores every label).
	 *
	 * @return array{url:string,date:string,labels:int}|null
	 */
	private static function last_order_line( int $template_id, int $user_id ): ?array {
		if ( ! function_exists( 'wc_get_orders' ) ) {
			return null;
		}
		$orders = wc_get_orders( [
			'customer_id' => $user_id,
			'limit'       => 25,
			'orderby'     => 'date',
			'order'       => 'DESC',
			// Every status but unpaid/cancelled ones (keeps custom statuses like In Production).
			'status'      => array_values( array_diff( array_keys( wc_get_order_statuses() ), [ 'wc-pending', 'wc-failed', 'wc-cancelled', 'wc-refunded', 'wc-checkout-draft' ] ) ),
		] );
		foreach ( $orders as $order ) {
			foreach ( $order->get_items() as $item_id => $item ) {
				$snapshot = json_decode( (string) $item->get_meta( '_yp_template_snapshot' ), true );
				if ( (int) ( $snapshot['id'] ?? 0 ) === $template_id ) {
					return [
						'url'    => add_query_arg( 'reorder', $order->get_id() . ':' . $item_id, get_permalink( $template_id ) ),
						'date'   => $order->get_date_created() ? $order->get_date_created()->date_i18n( get_option( 'date_format' ) ) : '',
						'labels' => (int) $item->get_quantity(),
					];
				}
			}
		}
		return null;
	}

	private static function titles( int $template_id, string $meta_key ): string {
		$ids = array_map( 'absint', (array) get_post_meta( $template_id, $meta_key, true ) );
		$names = [];
		foreach ( $ids as $id ) {
			if ( 'publish' === get_post_status( $id ) ) {
				$names[] = get_the_title( $id );
			}
		}
		return implode( ' or ', $names );
	}

	public function render_my_designs(): void {
		$user_id = get_current_user_id();
		$ids     = self::get_for_customer( $user_id );

		echo '<div class="yp-my-designs">';
		echo '<p class="yp-my-designs__intro">' . esc_html__( 'Label designs we made just for you. Pick one, fill in the details and order again any time. Only you can see these.', 'yeffoprint-core' ) . '</p>';

		if ( ! $ids ) {
			echo '<p>' . esc_html__( 'You don’t have any designs here yet. Once we save your custom label design to your account, it shows up here.', 'yeffoprint-core' ) . '</p>';
			echo '</div>';
			return;
		}

		echo '<div class="yp-my-designs__grid">';
		foreach ( $ids as $id ) {
			$preview = self::preview_markup( $id );
			$thumb   = $preview ? '' : get_the_post_thumbnail_url( $id, 'medium' );
			$last    = self::last_order_line( $id, $user_id );
			$details = array_filter( [ self::titles( $id, YeffoPrint_Template_Meta::COMPATIBLE_SIZES ), self::titles( $id, YeffoPrint_Template_Meta::COMPATIBLE_MATERIALS ) ] );
			?>
			<div class="yp-my-design-card">
				<a class="yp-my-design-card__art" href="<?php echo esc_url( get_permalink( $id ) ); ?>" aria-hidden="true" tabindex="-1">
					<?php
					if ( $preview ) {
						echo $preview; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- sanitized on upload (YeffoPrint_Label_Svg::analyze), text escaped in filled_markup().
					} elseif ( $thumb ) {
						echo '<img src="' . esc_url( $thumb ) . '" alt="" />';
					}
					?>
				</a>
				<div class="yp-my-design-card__body">
					<strong class="yp-my-design-card__title"><?php echo esc_html( get_the_title( $id ) ); ?></strong>
					<?php if ( $details ) : ?>
						<span><?php echo esc_html( implode( ' · ', $details ) ); ?></span>
					<?php endif; ?>
					<?php if ( $last ) : ?>
						<span>
							<?php
							/* translators: 1: date, 2: number of labels */
							echo esc_html( sprintf( _n( 'Last ordered %1$s (%2$d label)', 'Last ordered %1$s (%2$d labels)', $last['labels'], 'yeffoprint-core' ), $last['date'], $last['labels'] ) );
							?>
						</span>
					<?php endif; ?>
					<div class="yp-my-design-card__actions">
						<a class="wp-block-button__link" href="<?php echo esc_url( get_permalink( $id ) ); ?>"><?php esc_html_e( 'Order labels', 'yeffoprint-core' ); ?></a>
						<?php if ( $last ) : ?>
							<a class="wp-block-button__link is-style-outline" href="<?php echo esc_url( $last['url'] ); ?>"><?php esc_html_e( 'Repeat last order', 'yeffoprint-core' ); ?></a>
						<?php endif; ?>
					</div>
				</div>
			</div>
			<?php
		}
		echo '</div></div>';
	}

	/* ---------- "Your saved design" banner + Labels menu link ---------- */

	/** Designs of the signed-in visitor, cached for the request (null = not checked yet). */
	private ?array $mine = null;

	private function mine(): array {
		if ( null === $this->mine ) {
			$this->mine = is_user_logged_in() ? self::get_for_customer( get_current_user_id() ) : [];
		}
		return $this->mine;
	}

	private static function my_designs_url(): string {
		return function_exists( 'wc_get_account_endpoint_url' ) ? wc_get_account_endpoint_url( 'my-designs' ) : home_url( '/my-account/my-designs/' );
	}

	/**
	 * After the title strip on Custom Labels (work-strip page "custom") and
	 * the hero on Label Templates (page-hero page "shop"): a card with the
	 * visitor's own designs and Order buttons. The form below stays usable.
	 */
	public function banner_after_strip( string $content, array $block ): string {
		$page = (string) ( $block['attrs']['page'] ?? '' );
		$want = 'yeffoprint/work-strip' === ( $block['blockName'] ?? '' ) ? 'custom' : 'shop';
		if ( $page !== $want || ! $this->mine() ) {
			return $content;
		}
		return $content . $this->banner_html( 'custom' === $page );
	}

	private function banner_html( bool $on_custom_form ): string {
		$user_id = get_current_user_id();
		$ids     = array_slice( $this->mine(), 0, 3 );
		$more    = count( $this->mine() ) - count( $ids );

		ob_start();
		?>
		<section class="yp-mine-banner<?php echo $on_custom_form ? ' is-custom' : ''; ?>" aria-labelledby="yp-mine-banner-title">
			<div class="yp-mine-banner__inner">
				<div class="yp-mine-banner__head">
					<span class="yp-mine-banner__tag"><?php esc_html_e( 'Saved to your account', 'yeffoprint-core' ); ?></span>
					<h2 id="yp-mine-banner-title" class="yp-mine-banner__title">
						<?php echo esc_html( 1 === count( $this->mine() ) ? __( 'Ordering your label again?', 'yeffoprint-core' ) : __( 'Ordering your labels again?', 'yeffoprint-core' ) ); ?>
					</h2>
					<p class="yp-mine-banner__text">
						<?php
						echo esc_html(
							$on_custom_form
								? _n( 'Your design is already set up. Just fill in the details, with no design fee and no proof to wait for.', 'Your designs are already set up. Just fill in the details, with no design fee and no proof to wait for.', count( $this->mine() ), 'yeffoprint-core' )
								: _n( 'Your own design is saved here. Just fill in the details and order.', 'Your own designs are saved here. Just fill in the details and order.', count( $this->mine() ), 'yeffoprint-core' )
						);
						?>
					</p>
				</div>
				<ul class="yp-mine-banner__list">
					<?php
					foreach ( $ids as $id ) :
						$preview = self::preview_markup( $id );
						$thumb   = $preview ? '' : get_the_post_thumbnail_url( $id, 'medium' );
						$last    = self::last_order_line( $id, $user_id );
						?>
						<li class="yp-mine-banner__item">
							<a class="yp-mine-banner__art" href="<?php echo esc_url( get_permalink( $id ) ); ?>" aria-hidden="true" tabindex="-1">
								<?php
								if ( $preview ) {
									echo $preview; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- sanitized on upload (YeffoPrint_Label_Svg::analyze), text escaped in filled_markup().
								} elseif ( $thumb ) {
									echo '<img src="' . esc_url( $thumb ) . '" alt="" />';
								}
								?>
							</a>
							<div class="yp-mine-banner__body">
								<strong class="yp-mine-banner__name"><?php echo esc_html( get_the_title( $id ) ); ?></strong>
								<?php if ( $last ) : ?>
									<span class="yp-mine-banner__meta">
										<?php
										/* translators: %s: date */
										echo esc_html( sprintf( __( 'Last ordered %s', 'yeffoprint-core' ), $last['date'] ) );
										?>
									</span>
								<?php endif; ?>
								<div class="yp-mine-banner__actions">
									<a class="yp-mine-banner__btn" href="<?php echo esc_url( get_permalink( $id ) ); ?>"><?php esc_html_e( 'Order labels', 'yeffoprint-core' ); ?></a>
									<?php if ( $last ) : ?>
										<a class="yp-mine-banner__btn is-outline" href="<?php echo esc_url( $last['url'] ); ?>"><?php esc_html_e( 'Repeat last order', 'yeffoprint-core' ); ?></a>
									<?php endif; ?>
								</div>
							</div>
						</li>
					<?php endforeach; ?>
				</ul>
				<p class="yp-mine-banner__foot">
					<a href="<?php echo esc_url( self::my_designs_url() ); ?>">
						<?php
						echo esc_html(
							$more > 0
								/* translators: %d: number of other designs */
								? sprintf( _n( 'See %d more in My Designs', 'See %d more in My Designs', $more, 'yeffoprint-core' ), $more )
								: __( 'My Designs', 'yeffoprint-core' )
						);
						?>
					</a>
					<?php if ( $on_custom_form ) : ?>
						<span><?php esc_html_e( 'Need a different label? Keep going below.', 'yeffoprint-core' ); ?></span>
					<?php endif; ?>
				</p>
			</div>
		</section>
		<?php
		return (string) ob_get_clean();
	}

	/** Header Labels menu: "My Designs" above Label Templates, only for owners. */
	public function menu_link_before_templates( string $content, array $block ): string {
		if ( '/shop-labels/' !== ( $block['attrs']['url'] ?? '' ) || 'Label Templates' !== ( $block['attrs']['label'] ?? '' ) || ! $this->mine() ) {
			return $content;
		}
		$link = '<li class="wp-block-navigation-item wp-block-navigation-link yp-header__mine"><a class="wp-block-navigation-item__content" href="' . esc_url( self::my_designs_url() ) . '"><span class="wp-block-navigation-item__label">' . esc_html__( 'My Designs', 'yeffoprint-core' ) . '</span></a></li>';
		return $link . $content;
	}

	/* ---------- Hiding ---------- */

	public function hide_from_lists( \WP_Query $query ): void {
		if ( $query->get( self::QUERY_VAR ) ) {
			return;
		}
		$type = $query->get( 'post_type' );
		$is_template_query = in_array( 'yp_template', (array) $type, true )
			|| 'any' === $type
			|| ( '' === $type && $query->is_search() ); // site search covers every searchable type.
		$is_product_query = in_array( 'product', (array) $type, true ) || 'any' === $type || ( '' === $type && $query->is_search() );
		if ( ! $is_template_query && ! $is_product_query ) {
			return;
		}
		// The template's own page: guard_single_page() decides who sees it.
		if ( $query->is_main_query() && $query->is_singular() && ! is_admin() ) {
			return;
		}
		// wp-admin screens and the admin app (REST with context=edit) list them.
		if ( is_admin() && ! wp_doing_ajax() && current_user_can( 'edit_posts' ) ) {
			return;
		}
		if ( $this->is_staff_edit_rest_request() ) {
			return;
		}

		// The design's hidden WooCommerce product (YeffoPrint_Linked_Product)
		// carries its name too: keep it out of product lists and search.
		if ( $is_product_query && ! ( $query->is_main_query() && $query->is_singular() ) ) {
			$hidden = self::linked_product_ids();
			if ( $hidden ) {
				$query->set( 'post__not_in', array_merge( array_map( 'intval', (array) $query->get( 'post__not_in' ) ), $hidden ) );
			}
		}

		if ( ! $is_template_query ) {
			return;
		}
		$meta_query   = (array) $query->get( 'meta_query' );
		$meta_query[] = [
			'key'     => self::META,
			'compare' => 'NOT EXISTS',
		];
		$query->set( 'meta_query', $meta_query );
	}

	/** @return int[] Linked product IDs of every customer design (once per request). */
	private static function linked_product_ids(): array {
		static $ids = null;
		if ( null === $ids ) {
			$ids = [];
			$templates = get_posts( [
				'post_type'        => 'yp_template',
				'post_status'      => 'any',
				'posts_per_page'   => -1,
				'fields'           => 'ids',
				'no_found_rows'    => true,
				'meta_key'         => self::META, // phpcs:ignore WordPress.DB.SlowDBQuery
				self::QUERY_VAR    => true,
				'suppress_filters' => false,
			] );
			foreach ( $templates as $template_id ) {
				$product_id = YeffoPrint_Linked_Product::get_linked_product_id( (int) $template_id );
				if ( $product_id ) {
					$ids[] = $product_id;
				}
			}
		}
		return $ids;
	}

	private function is_staff_edit_rest_request(): bool {
		if ( ! ( defined( 'REST_REQUEST' ) && REST_REQUEST ) || ! current_user_can( 'edit_posts' ) ) {
			return false;
		}
		// phpcs:ignore WordPress.Security.NonceVerification.Recommended -- read-only routing hint.
		return isset( $_GET['context'] ) && 'edit' === $_GET['context'];
	}

	public function guard_single_page(): void {
		if ( is_singular( 'product' ) ) {
			// A design's hidden WooCommerce product page: never public.
			$template_id = (int) get_post_meta( (int) get_queried_object_id(), YeffoPrint_Linked_Product::META_TEMPLATE_ID, true );
			if ( $template_id && ! self::can_access( $template_id ) ) {
				global $wp_query;
				$wp_query->set_404();
				status_header( 404 );
				nocache_headers();
			}
			return;
		}
		if ( ! is_singular( 'yp_template' ) ) {
			return;
		}
		$id = (int) get_queried_object_id();
		if ( ! $id || self::can_access( $id ) ) {
			return;
		}

		// Signed out: send them to sign in, then straight back here.
		if ( ! is_user_logged_in() ) {
			// Same sign-in page signed-out My Account visits use (theme functions.php).
			wp_safe_redirect( wp_login_url( (string) get_permalink( $id ) ) );
			exit;
		}

		global $wp_query;
		$wp_query->set_404();
		status_header( 404 );
		nocache_headers();
	}

	public function noindex( array $robots ): array {
		if ( is_singular( 'yp_template' ) && self::is_customer_design( (int) get_queried_object_id() ) ) {
			$robots['noindex']  = true;
			$robots['nofollow'] = true;
		}
		return $robots;
	}

	/** Blocks /wp/v2/yp_template/{id} for a customer design the caller can't see. */
	public function guard_rest_item( $response, $handler, \WP_REST_Request $request ) {
		if ( preg_match( '#^/wp/v2/yp_template/(\d+)#', $request->get_route(), $m ) && ! self::can_access( (int) $m[1] ) ) {
			return new \WP_Error( 'rest_post_invalid_id', __( 'Invalid post ID.', 'default' ), [ 'status' => 404 ] );
		}
		return $response;
	}

	/** `yp_customer` on the admin app's template list rows (staff only). */
	public function register_rest_field(): void {
		register_rest_field( 'yp_template', 'yp_customer', [
			'get_callback' => static function ( $post ) {
				if ( ! current_user_can( 'edit_posts' ) ) {
					return null;
				}
				$owner = self::owner_summary( (int) $post['id'] );
				return $owner ? array_merge( $owner, [ 'short_url' => self::short_url( (int) $post['id'] ), 'shared_ids' => self::shared_with( (int) $post['id'] ) ] ) : null;
			},
			'schema'       => [ 'type' => [ 'object', 'null' ], 'context' => [ 'view', 'edit' ] ],
		] );
	}
}
