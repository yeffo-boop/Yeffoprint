<?php
/**
 * YeffoWraps (/yeffowraps/): printed, laminated vinyl wraps for peptide
 * pens (Jeff, 2026-12-10). Starts with V2, V3 and Savvio pens.
 *
 * A wrap design is an ordinary label Template (same SVG templates,
 * field set, materials, cart and production screens) tagged with the
 * "Pen Wraps" Product Type and offered in Sizes whose "Used for" is
 * "Pen wrap" (Size layout 'wrap'), one per pen model. What's different:
 *
 *  - Price: a flat price per wrap with whole-pack prices (Jeff: 1 for
 *    $6, 3 for $15, 5 for $23, no .99 prices), not the label formula.
 *    Stored as a base price plus "fixed" tiers (3+ = $5 each, 5+ =
 *    $4.60 each), so 4 wraps = $20 and 10 wraps = $46. Wraps count
 *    toward their own tiers only, never the label bulk tiers. Material
 *    and size price adjustments don't apply. Editable in the admin app,
 *    Pricing > Pen Wraps.
 *  - Lists: wrap templates live on the YeffoWraps page only; they and
 *    the Pen Wraps product type are kept out of the label gallery,
 *    search and the Custom Labels form.
 *  - Coming soon: until Jeff turns "Pen wraps open" on, only shop
 *    managers (Jeff) can see the designs, open their pages or add them
 *    to the cart; shoppers get a "Coming soon" page.
 *  - Preview: the product page's 3D view shows the wrap on the picked
 *    pen (vial-3d.js containers penV2 / penV3 / penSavvio, chosen from
 *    the Size's slug).
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Pen_Wraps {

	public const OPTION = 'yeffoprint_pen_wraps';

	/*
	 * v2: the first setup (option yeffoprint_pen_wraps_seeded) marked
	 * itself done before creating anything, then crashed in the
	 * 2026-12-10 term lookup loop, so the live site never got its
	 * product type, sizes or page. Setup now only marks itself done once
	 * everything exists, and each step skips what's already there.
	 */
	private const SEEDED_OPTION = 'yeffoprint_pen_wraps_seeded_v2';

	/** Product Type (yp_product_type) slug every wrap template carries. */
	public const PRODUCT_TYPE = 'pen-wraps';

	/** Size layout (YeffoPrint_Commerce_Record_Meta::LAYOUT) of a wrap size. */
	public const LAYOUT = 'wrap';

	public const PAGE_SLUG = 'yeffowraps';

	/** Query var the YeffoWraps gallery sets so the list filter below lets wraps through. */
	public const QUERY_VAR = 'yp_pen_wraps';

	public const DEFAULTS = [
		'enabled' => false,
		'price'   => 6.00,
		// "fixed" = the price of each wrap once the cart has this many.
		'tiers'   => [
			[ 'threshold' => 3, 'type' => 'fixed', 'value' => 5.00 ],
			[ 'threshold' => 5, 'type' => 'fixed', 'value' => 4.60 ],
		],
	];

	/** Pen models the 3D preview knows, matched in the Size's slug/title. */
	public const PENS = [
		'savvio' => 'Savvio',
		'v3'     => 'V3',
		'v2'     => 'V2',
	];

	public function __construct() {
		add_action( 'init', [ $this, 'maybe_seed' ], 30 );
		add_filter( 'body_class', [ $this, 'body_class' ] );
		add_action( 'pre_get_posts', [ $this, 'keep_out_of_lists' ] );
		add_filter( 'get_terms_args', [ $this, 'hide_product_type' ], 10, 2 );
		add_action( 'template_redirect', [ $this, 'guard_single_page' ], 2 );
	}

	/* ------------------------------------------------------------------
	 * Settings
	 * ---------------------------------------------------------------- */

	public static function settings(): array {
		$saved          = get_option( self::OPTION, [] );
		$s              = array_merge( self::DEFAULTS, is_array( $saved ) ? $saved : [] );
		$s['enabled']   = (bool) $s['enabled'];
		$s['price']     = max( 0.0, (float) $s['price'] );
		$s['tiers']     = self::clean_tiers( $s['tiers'] );
		return $s;
	}

	/** Saves what the admin app's Pricing screen sends; anything missing keeps its value. */
	public static function save_settings( array $raw ): void {
		$s = self::settings();
		if ( array_key_exists( 'enabled', $raw ) ) {
			$s['enabled'] = rest_sanitize_boolean( $raw['enabled'] );
		}
		if ( isset( $raw['price'] ) && is_numeric( $raw['price'] ) ) {
			$s['price'] = round( max( 0.0, (float) $raw['price'] ), 2 );
		}
		if ( isset( $raw['tiers'] ) && is_array( $raw['tiers'] ) ) {
			$s['tiers'] = self::clean_tiers( $raw['tiers'] );
		}
		update_option( self::OPTION, $s, false );
	}

	/** Each tier: at least N wraps in the cart = this price per wrap. */
	private static function clean_tiers( $tiers ): array {
		$clean = [];
		foreach ( (array) $tiers as $t ) {
			if ( ! is_array( $t ) ) {
				continue;
			}
			$threshold = absint( $t['threshold'] ?? 0 );
			$value     = round( (float) ( $t['value'] ?? 0 ), 2 );
			if ( $threshold < 2 || $value <= 0 ) {
				continue;
			}
			$clean[ $threshold ] = [ 'threshold' => $threshold, 'type' => 'fixed', 'value' => $value ];
		}
		ksort( $clean );
		return array_values( $clean );
	}

	public static function is_open(): bool {
		return self::settings()['enabled'];
	}

	/** Shoppers once wraps are open; shop managers (Jeff) always, to test. */
	public static function can_order(): bool {
		return self::is_open() || current_user_can( 'manage_woocommerce' );
	}

	/* ------------------------------------------------------------------
	 * What's a wrap
	 * ---------------------------------------------------------------- */

	public static function is_wrap_size( int $size_id ): bool {
		return $size_id > 0 && self::LAYOUT === YeffoPrint_Commerce_Record_Meta::size_layout( $size_id );
	}

	public static function is_wrap_template( int $template_id ): bool {
		return $template_id > 0 && has_term( self::PRODUCT_TYPE, 'yp_product_type', $template_id );
	}

	public static function is_wrap_item( array $cart_item ): bool {
		return ! empty( $cart_item[ YeffoPrint_Cart_Item_Keys::TEMPLATE_ID ] )
			&& self::is_wrap_size( (int) ( $cart_item[ YeffoPrint_Cart_Item_Keys::SIZE_ID ] ?? 0 ) );
	}

	/** 'v2' | 'v3' | 'savvio' from a Size's slug or title ('' when none matches). */
	public static function pen_for_size( int $size_id ): string {
		$post = get_post( $size_id );
		if ( ! $post ) {
			return '';
		}
		$key = strtolower( $post->post_name . ' ' . $post->post_title );
		foreach ( array_keys( self::PENS ) as $pen ) {
			if ( preg_match( '/(^|[^a-z0-9])' . $pen . '([^a-z0-9]|$)/', $key ) ) {
				return $pen;
			}
		}
		return '';
	}

	/* ------------------------------------------------------------------
	 * Pricing
	 * ---------------------------------------------------------------- */

	/** Wraps in the cart (their own tier pool), optionally leaving one line out. */
	public static function combined_quantity( ?\WC_Cart $cart = null, ?string $exclude_cart_item_key = null ): int {
		$cart = $cart ?? ( function_exists( 'WC' ) ? WC()->cart : null );
		if ( ! $cart ) {
			return 0;
		}
		$total = 0;
		foreach ( $cart->get_cart() as $key => $item ) {
			if ( ( $exclude_cart_item_key && $key === $exclude_cart_item_key ) || ! self::is_wrap_item( $item ) ) {
				continue;
			}
			$total += (int) ( $item[ YeffoPrint_Cart_Item_Keys::TOTAL_QTY ] ?? 0 );
		}
		return $total;
	}

	/** Same shape as YeffoPrint_Pricing_Rule::calculate(), so every caller reads it the same. */
	public static function calculate( int $quantity, ?int $tier_quantity = null ): array {
		$s = self::settings();
		return YeffoPrint_Pricing_Rule::calculate( 0.0, 0.0, $quantity, $tier_quantity, $s['price'], $s['tiers'] );
	}

	public static function calculate_for_cart_item( array $cart_item, ?int $tier_quantity = null ): array {
		return self::calculate(
			(int) ( $cart_item[ YeffoPrint_Cart_Item_Keys::TOTAL_QTY ] ?? 1 ),
			$tier_quantity ?? self::combined_quantity()
		);
	}

	/** Configurator schema overrides for a wrap template (class-template-schema-controller.php). */
	public static function schema_overrides(): array {
		$s = self::settings();
		return [
			'base_unit_price'  => $s['price'],
			'tiers'            => $s['tiers'],
			'quantity_presets' => [ 1, 3, 5, 10 ],
			'unit_noun'        => 'wrap',
			'caps'             => null,
		];
	}

	/* ------------------------------------------------------------------
	 * Who sees what
	 * ---------------------------------------------------------------- */

	/** "Coming soon" on the YeffoWraps page for shoppers while wraps are closed. */
	public function body_class( array $classes ): array {
		if ( is_page() && in_array( get_page_template_slug(), [ 'yeffowraps', 'yeffowraps.html' ], true ) && ! self::can_order() ) {
			$classes[] = 'yp-wraps-soon';
		}
		return $classes;
	}

	private static function product_type_id(): int {
		static $id = null;
		if ( null === $id ) {
			// get_term_by() runs get_terms(), which fires the get_terms_args
			// filter (hide_product_type) that calls back in here. Set $id
			// first so that nested call returns 0 instead of recursing
			// forever (that recursion took the whole site down, 2026-12-10).
			$id   = 0;
			$term = get_term_by( 'slug', self::PRODUCT_TYPE, 'yp_product_type' );
			$id   = $term ? (int) $term->term_id : 0;
		}
		return $id;
	}

	/** Storefront requests only: the admin, the admin app, cron and CLI see everything. */
	private static function is_storefront(): bool {
		if ( is_admin() || wp_doing_cron() || ( defined( 'WP_CLI' ) && WP_CLI ) ) {
			return false;
		}
		if ( defined( 'REST_REQUEST' ) && REST_REQUEST && current_user_can( 'edit_posts' ) ) {
			return false;
		}
		return true;
	}

	/** Wrap templates stay out of the label gallery, search and related lists (they live on /yeffowraps/). */
	public function keep_out_of_lists( \WP_Query $query ): void {
		if ( $query->get( self::QUERY_VAR ) || ! self::is_storefront() ) {
			return;
		}
		$type = $query->get( 'post_type' );
		if ( ! ( in_array( 'yp_template', (array) $type, true ) || 'any' === $type || ( '' === $type && $query->is_search() ) ) ) {
			return;
		}
		// Its own page: guard_single_page() decides.
		if ( $query->is_main_query() && $query->is_singular() ) {
			return;
		}
		$term_id = self::product_type_id();
		if ( ! $term_id ) {
			return;
		}
		$tax_query   = (array) $query->get( 'tax_query' );
		$tax_query[] = [
			'taxonomy' => 'yp_product_type',
			'field'    => 'term_id',
			'terms'    => [ $term_id ],
			'operator' => 'NOT IN',
		];
		$query->set( 'tax_query', $tax_query );
	}

	/** The Pen Wraps product type isn't a label category chip. */
	public function hide_product_type( array $args, array $taxonomies ): array {
		// A post's own terms (has_term, wp_get_post_terms) always list it.
		if ( ! in_array( 'yp_product_type', $taxonomies, true ) || ! empty( $args['object_ids'] ) || ! self::is_storefront() ) {
			return $args;
		}
		// A lookup by slug or ID (get_term_by included) is never a chip list.
		if ( ! empty( $args['include'] ) || ! empty( $args['slug'] ) ) {
			return $args;
		}
		$term_id = self::product_type_id();
		if ( $term_id ) {
			$args['exclude'] = array_merge( wp_parse_id_list( $args['exclude'] ?? [] ), [ $term_id ] );
		}
		return $args;
	}

	/** While closed, a wrap template's own page sends shoppers to the Coming soon page. */
	public function guard_single_page(): void {
		if ( ! is_singular( 'yp_template' ) || self::can_order() ) {
			return;
		}
		$id = (int) get_queried_object_id();
		if ( ! self::is_wrap_template( $id ) ) {
			return;
		}
		wp_safe_redirect( home_url( '/' . self::PAGE_SLUG . '/' ) );
		exit;
	}

	/** Wrap templates for the YeffoWraps gallery (published, newest menu order first). @return \WP_Post[] */
	public static function gallery_templates(): array {
		return get_posts( [
			'post_type'        => 'yp_template',
			'post_status'      => 'publish',
			'posts_per_page'   => 60,
			'orderby'          => 'menu_order title',
			'order'            => 'ASC',
			self::QUERY_VAR    => true,
			'suppress_filters' => false,
			'tax_query'        => [ // phpcs:ignore WordPress.DB.SlowDBQuery.slow_db_query_tax_query
				[
					'taxonomy' => 'yp_product_type',
					'field'    => 'slug',
					'terms'    => [ self::PRODUCT_TYPE ],
				],
			],
		] );
	}

	/** Wrap sizes (one per pen), in Catalog order. @return \WP_Post[] */
	public static function sizes(): array {
		return get_posts( [
			'post_type'      => 'yp_size',
			'post_status'    => 'publish',
			'posts_per_page' => -1,
			'orderby'        => 'menu_order title',
			'order'          => 'ASC',
			'meta_key'       => YeffoPrint_Commerce_Record_Meta::LAYOUT, // phpcs:ignore WordPress.DB.SlowDBQuery.slow_db_query_meta_key
			'meta_value'     => self::LAYOUT, // phpcs:ignore WordPress.DB.SlowDBQuery.slow_db_query_meta_value
		] );
	}

	/* ------------------------------------------------------------------
	 * Setup (once)
	 * ---------------------------------------------------------------- */

	/**
	 * The "Pen Wraps" product type, one wrap Size per pen and the
	 * YeffoWraps page (Coming soon to shoppers). Wrap sizes start at
	 * 51 x 45 mm (a 16 mm pen barrel all the way round, 45 mm long),
	 * a stand-in until Jeff's measurements: edit them in Catalog > Sizes.
	 */
	public function maybe_seed(): void {
		if ( get_option( self::SEEDED_OPTION ) || ! post_type_exists( 'yp_size' ) || ! taxonomy_exists( 'yp_product_type' ) || ! class_exists( 'YeffoPrint_Commerce_Record_Meta' ) ) {
			return;
		}
		// One request at a time (a few minutes), so two page loads don't both create sizes.
		if ( get_transient( 'yeffoprint_pen_wraps_seeding' ) ) {
			return;
		}
		set_transient( 'yeffoprint_pen_wraps_seeding', 1, 5 * MINUTE_IN_SECONDS );

		if ( ! term_exists( self::PRODUCT_TYPE, 'yp_product_type' ) ) {
			wp_insert_term( 'Pen Wraps', 'yp_product_type', [ 'slug' => self::PRODUCT_TYPE ] );
		}

		if ( ! self::sizes() ) {
			$order = 80;
			foreach ( [ 'v2' => 'V2', 'v3' => 'V3', 'savvio' => 'Savvio' ] as $slug => $name ) {
				$id = wp_insert_post( [
					'post_type'   => 'yp_size',
					'post_status' => 'publish',
					'post_title'  => $name . ' Pen Wrap',
					'post_name'   => $slug . '-pen-wrap',
					'menu_order'  => $order++,
				], true );
				if ( is_wp_error( $id ) || ! $id ) {
					continue;
				}
				update_post_meta( $id, YeffoPrint_Commerce_Record_Meta::LAYOUT, self::LAYOUT );
				update_post_meta( $id, YeffoPrint_Commerce_Record_Meta::SHAPE, 'rectangle' );
				update_post_meta( $id, YeffoPrint_Commerce_Record_Meta::PRINT_WIDTH_MM, 51 );
				update_post_meta( $id, YeffoPrint_Commerce_Record_Meta::PRINT_HEIGHT_MM, 45 );
				update_post_meta( $id, YeffoPrint_Commerce_Record_Meta::PRICE_ADJUSTMENT, 0 );
				update_post_meta( $id, YeffoPrint_Commerce_Record_Meta::FIT_NOTE, 'Fits ' . $name . ' peptide pens' );
			}
		}

		if ( ! get_page_by_path( self::PAGE_SLUG ) ) {
			$page_id = wp_insert_post( [
				'post_type'   => 'page',
				'post_status' => 'publish',
				'post_title'  => 'YeffoWraps',
				'post_name'   => self::PAGE_SLUG,
			], true );
			if ( ! is_wp_error( $page_id ) && $page_id ) {
				update_post_meta( $page_id, '_wp_page_template', 'yeffowraps' );
			}
		}

		$done = term_exists( self::PRODUCT_TYPE, 'yp_product_type' ) && self::sizes() && get_page_by_path( self::PAGE_SLUG );
		if ( $done ) {
			update_option( self::SEEDED_OPTION, 1, false );
		}
		delete_transient( 'yeffoprint_pen_wraps_seeding' );
	}
}
