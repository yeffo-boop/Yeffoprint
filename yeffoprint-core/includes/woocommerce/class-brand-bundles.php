<?php
/**
 * Brand bundles (/brand-bundles/): one brand and one list of compounds
 * turned into matching vial labels, Vial Box labels, cap stickers and
 * thank-you stickers (mockups/brand-bundles/, Jeff 2026-12-22: "move
 * forward with the brand center without the inserts for now").
 *
 * Nothing here is a new kind of product. "Add set to cart" adds the same
 * lines the template page, the cap sticker match and the sticker packs
 * page add, at the same prices, so production, proofs and print files
 * need no changes:
 *  - vial: a template batch in the picked vial size, one label per kit
 *    for each compound,
 *  - box:  the same batch in the template's Vial Box size,
 *  - cap:  color dots (class-cap-stickers.php), one line per compound,
 *  - thanks: a 2" round sticker drawn by the page (sticker pack design
 *    'brand-thanks'), one per kit.
 *
 * Every line carries the BRAND_SET cart key. While a set still has
 * min_pieces different pieces in the cart, percent comes off those lines
 * as a cart fee, after bulk tiers and coupons. A line only counts up to
 * the quantity it was added with, so raising one line by editing it
 * doesn't stretch the discount.
 *
 * Saved sets live in user meta (META) and show in My Account > Brand
 * Studio > Sets. Closed ("Coming soon") to shoppers until opened in
 * Pricing > Brand Bundles; shop managers can order to test.
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Brand_Bundles {

	private const NAMESPACE = 'yeffoprint-core/v1';

	public const OPTION        = 'yeffoprint_brand_bundles';
	public const SEEDED_OPTION = 'yeffoprint_brand_bundles_seeded';
	public const PAGE_SLUG     = 'brand-bundles';

	/** User meta: the customer's saved sets. */
	public const META = '_yp_brand_sets';

	/** Order line item meta: { uid, piece, name, id }, JSON. */
	public const ITEM_META = '_yp_brand_set';

	private const TEMPLATES_CACHE = 'yeffoprint_bundle_templates';

	public const PIECES = [
		'vial'   => 'Vial labels',
		'box'    => 'Vial Box labels',
		'cap'    => 'Cap stickers',
		'thanks' => 'Thank-you stickers',
	];

	/** As many compounds as YeffoPrint_Cap_Stickers::add() takes in one go. */
	public const MAX_ROWS = 20;
	public const MAX_KITS = 5000;
	public const MAX_SETS = 30;

	public const DEFAULTS = [
		'enabled'    => false,
		'percent'    => 10.0,
		'min_pieces' => 3,
	];

	public function __construct() {
		add_action( 'rest_api_init', [ $this, 'register_routes' ] );
		add_action( 'init', [ $this, 'maybe_seed' ], 30 );
		add_filter( 'body_class', [ $this, 'body_class' ] );
		add_action( 'woocommerce_cart_calculate_fees', [ $this, 'apply_set_discount' ], 5 );
		add_filter( 'woocommerce_get_item_data', [ $this, 'show_in_cart' ], 11, 2 );
		add_action( 'woocommerce_checkout_create_order_line_item', [ $this, 'order_item' ], 21, 3 );
		add_action( 'save_post_yp_template', [ $this, 'forget_templates' ] );
		add_action( 'save_post_yp_size', [ $this, 'forget_templates' ] );
	}

	public function forget_templates(): void {
		delete_transient( self::TEMPLATES_CACHE );
	}

	/** "Coming soon" for shoppers while closed (same styles as car decals, car-decals.css). */
	public function body_class( array $classes ): array {
		if ( is_page() && in_array( get_page_template_slug(), [ 'brand-bundles', 'brand-bundles.html' ], true ) && ! self::can_order() ) {
			$classes[] = 'yp-decals-soon';
		}
		return $classes;
	}

	/** Once: the page, showing "Coming soon" until opened. */
	public function maybe_seed(): void {
		if ( get_option( self::SEEDED_OPTION ) ) {
			return;
		}
		update_option( self::SEEDED_OPTION, 1 );
		if ( get_page_by_path( self::PAGE_SLUG ) ) {
			return;
		}
		$page_id = wp_insert_post( [
			'post_type'   => 'page',
			'post_status' => 'publish',
			'post_title'  => __( 'Brand Bundles', 'yeffoprint-core' ),
			'post_name'   => self::PAGE_SLUG,
		], true );
		if ( ! is_wp_error( $page_id ) && $page_id ) {
			update_post_meta( $page_id, '_wp_page_template', 'brand-bundles' );
		}
	}

	public static function page_url(): string {
		return home_url( '/' . self::PAGE_SLUG . '/' );
	}

	/* ---------- Settings ---------- */

	public static function settings(): array {
		$saved = get_option( self::OPTION, [] );
		$s     = array_merge( self::DEFAULTS, is_array( $saved ) ? array_intersect_key( $saved, self::DEFAULTS ) : [] );
		return [
			'enabled'    => (bool) $s['enabled'],
			'percent'    => (float) $s['percent'],
			'min_pieces' => (int) $s['min_pieces'],
		];
	}

	/** Saves what the admin app's Pricing screen sends; anything missing keeps its value. */
	public static function save_settings( array $raw ): void {
		$s = self::settings();
		if ( array_key_exists( 'enabled', $raw ) ) {
			$s['enabled'] = rest_sanitize_boolean( $raw['enabled'] );
		}
		if ( isset( $raw['percent'] ) && is_numeric( $raw['percent'] ) ) {
			$s['percent'] = round( min( 50, max( 0, (float) $raw['percent'] ) ), 2 );
		}
		if ( isset( $raw['min_pieces'] ) && is_numeric( $raw['min_pieces'] ) ) {
			$s['min_pieces'] = min( count( self::PIECES ), max( 2, (int) $raw['min_pieces'] ) );
		}
		update_option( self::OPTION, $s, false );
	}

	public static function can_order(): bool {
		return self::settings()['enabled'] || current_user_can( 'manage_woocommerce' );
	}

	/* ---------- Templates ---------- */

	/** The template's vial label sizes: "3mL", "10mL", "10mL Shorty". Not the Vial Box, Custom or odd ones. */
	public static function vial_sizes( int $template_id ): array {
		$out = [];
		foreach ( array_map( 'absint', (array) get_post_meta( $template_id, YeffoPrint_Template_Meta::COMPATIBLE_SIZES, true ) ) as $size_id ) {
			if ( 'publish' === get_post_status( $size_id )
				&& '' === YeffoPrint_Commerce_Record_Meta::size_layout( $size_id )
				&& YeffoPrint_Commerce_Record_Meta::size_has_dimensions( $size_id )
				&& self::vial_ml( $size_id ) > 0 ) {
				$out[] = $size_id;
			}
		}
		return $out;
	}

	/** The vial a size is for, in mL, from its name or its "Fits" note; 0 when neither says. */
	private static function vial_ml( int $size_id ): float {
		$text = get_the_title( $size_id ) . ' ' . get_post_meta( $size_id, YeffoPrint_Commerce_Record_Meta::FIT_NOTE, true );
		return preg_match( '/(\d+(?:\.\d+)?)\s*m\s*l\b/i', $text, $m ) ? (float) $m[1] : 0.0;
	}

	/** 10 mL and bigger vials take the 0.75" cap sticker. */
	public static function large_cap( int $size_id ): bool {
		return self::vial_ml( $size_id ) >= 10;
	}

	/**
	 * Can a bundle be made from this template? It needs a live SVG, a
	 * compound field and a vial size, and no text fields of its own
	 * (those need the template's own form).
	 */
	public static function fits( int $template_id ): bool {
		$svg = YeffoPrint_Label_Svg::get( $template_id );
		if ( ! $svg || ! self::vial_sizes( $template_id ) || ! YeffoPrint_Linked_Product::get_linked_product_id( $template_id ) ) {
			return false;
		}
		// Ones only a bag asks for don't matter: a bundle's labels are for vials.
		$own = array_filter( YeffoPrint_Label_Svg::own_fields( $svg ), static function ( array $field ): bool {
			return '' === $field['for_size'];
		} );
		if ( $own || ( class_exists( 'YeffoPrint_Pen_Wraps' ) && YeffoPrint_Pen_Wraps::is_wrap_template( $template_id ) ) ) {
			return false;
		}
		return null !== YeffoPrint_Label_Svg::resolve_slot( 'compound', YeffoPrint_Field_Schema::get_with_colors( $template_id ) );
	}

	private static function card( int $template_id ): array {
		$picture = get_the_post_thumbnail_url( $template_id, 'medium' );
		if ( ! $picture ) {
			$mockup  = (int) get_post_meta( $template_id, YeffoPrint_Template_Meta::VIAL_MOCKUP, true );
			$picture = $mockup ? wp_get_attachment_image_url( $mockup, 'medium' ) : '';
		}
		return [
			'id'    => $template_id,
			'title' => html_entity_decode( get_the_title( $template_id ), ENT_QUOTES ),
			'image' => (string) $picture,
		];
	}

	/** The store's templates a bundle can use, featured first, then newest. Peptide & Vial ones only when any are tagged so. */
	public static function templates(): array {
		$cached = get_transient( self::TEMPLATES_CACHE );
		if ( is_array( $cached ) ) {
			return $cached;
		}
		$ids  = get_posts( [
			'post_type'        => 'yp_template',
			'post_status'      => 'publish',
			'posts_per_page'   => -1,
			'fields'           => 'ids',
			'yp_sort_meta'     => YeffoPrint_Template_Meta::FEATURED,
			'suppress_filters' => false,
		] );
		$vial = [];
		$all  = [];
		foreach ( $ids as $id ) {
			if ( ! YeffoPrint_Customer_Template::owner( $id ) && self::fits( $id ) ) {
				$all[] = self::card( $id );
				$types = wp_get_post_terms( $id, 'yp_product_type', [ 'fields' => 'names' ] );
				if ( ! is_wp_error( $types ) && preg_grep( '/vial/i', $types ) ) {
					$vial[] = end( $all );
				}
			}
			wp_cache_delete( $id, 'post_meta' ); // Each template's meta holds its drawings; don't keep them all in memory.
		}
		$out = $vial ? $vial : $all;
		set_transient( self::TEMPLATES_CACHE, $out, 10 * MINUTE_IN_SECONDS );
		return $out;
	}

	/** The signed-in customer's own designs that a bundle can use. */
	private static function my_designs(): array {
		return array_values( array_map( [ self::class, 'card' ], array_filter( YeffoPrint_Customer_Template::get_for_customer( get_current_user_id() ), [ self::class, 'fits' ] ) ) );
	}

	/* ---------- Prices ---------- */

	/** What the stickers are printed on: the labels' own vinyl when stickers come in it at no extra charge (one roll for the whole set), else the usual sticker vinyl. */
	private static function sticker_material( int $label_material ): int {
		foreach ( YeffoPrint_Commerce_Record_Meta::get_materials_for( 'sticker' ) as $post ) {
			if ( (int) $post->ID === $label_material && get_post_meta( $post->ID, YeffoPrint_Commerce_Record_Meta::IN_STOCK, true ) && ! YeffoPrint_Sticker_Packs::is_specialty_material( $label_material ) ) {
				return $label_material;
			}
		}
		return YeffoPrint_Cap_Stickers::default_material();
	}

	/**
	 * Each piece's count and price for a set, at the same prices its own
	 * page charges. The label tier counts the set's labels plus any
	 * already in the cart.
	 *
	 * @return array<string, array{qty:int, total:float, each:float}>
	 */
	public static function price_pieces( int $template_id, int $size_id, int $material_id, int $rows, int $kits, array $picked ): array {
		$out      = [];
		$labels   = $rows * $kits;
		$box_size = YeffoPrint_Cart_Controller::box_size_for( $template_id );
		$in_cart  = YeffoPrint_Cart_Pricing::combined_label_quantity();
		$chosen   = $labels * count( array_intersect( $box_size ? [ 'vial', 'box' ] : [ 'vial' ], $picked ) );

		foreach ( [ 'vial' => $size_id, 'box' => $box_size ] as $piece => $size ) {
			if ( ! $size ) {
				continue;
			}
			// A piece that isn't picked is priced as if it were added.
			$tier  = $in_cart + $chosen + ( in_array( $piece, $picked, true ) ? 0 : $labels );
			$price = YeffoPrint_Cart_Pricing::calculate_for_cart_item( [
				YeffoPrint_Cart_Item_Keys::TEMPLATE_ID => $template_id,
				YeffoPrint_Cart_Item_Keys::SIZE_ID     => $size,
				YeffoPrint_Cart_Item_Keys::MATERIAL_ID => $material_id,
				YeffoPrint_Cart_Item_Keys::TOTAL_QTY   => $labels,
			], $tier );
			if ( $price ) {
				$out[ $piece ] = [ 'qty' => $labels, 'total' => round( $price['unit_price_after_discount'] * $labels, 2 ), 'each' => (float) $price['unit_price_after_discount'] ];
			}
		}

		$vinyl = self::sticker_material( $material_id );
		$count = max( YeffoPrint_Sticker_Packs::min_quantity(), $kits );
		foreach ( [ 'cap' => YeffoPrint_Cap_Stickers::design_key( 'dot', self::large_cap( $size_id ) ), 'thanks' => 'brand-thanks' ] as $piece => $design ) {
			$price = $vinyl ? YeffoPrint_Sticker_Packs::formula_breakdown( $design, $count, $vinyl ) : null;
			if ( $price ) {
				$lines         = 'cap' === $piece ? $rows : 1;
				$out[ $piece ] = [ 'qty' => $count * $lines, 'total' => round( (float) $price['total'] * $lines, 2 ), 'each' => (float) $price['unit_price_after_discount'] ];
			}
		}
		return $out;
	}

	/** @param array<string,true> $pieces Different pieces, by key. */
	private static function earns_discount( array $pieces ): bool {
		$s = self::settings();
		return $s['percent'] > 0 && count( $pieces ) >= $s['min_pieces'];
	}

	/** The set discount: percent off every line of each set that still has enough different pieces in the cart. */
	public function apply_set_discount( \WC_Cart $cart ): void {
		if ( is_admin() && ! defined( 'DOING_AJAX' ) ) {
			return;
		}
		$sets = [];
		foreach ( $cart->get_cart() as $item ) {
			$set = $item[ YeffoPrint_Cart_Item_Keys::BRAND_SET ] ?? null;
			if ( ! is_array( $set ) || empty( $set['uid'] ) || ! isset( self::PIECES[ $set['piece'] ?? '' ] ) ) {
				continue;
			}
			$quantity = max( 1, (int) ( $item['quantity'] ?? 1 ) );
			$share    = min( 1, (int) ( $set['qty'] ?? 0 ) / $quantity );
			$uid      = (string) $set['uid'];
			$sets[ $uid ]['pieces'][ $set['piece'] ] = true;
			$sets[ $uid ]['amount'] = ( $sets[ $uid ]['amount'] ?? 0 ) + $share * (float) ( $item['line_total'] ?? 0 );
		}
		$amount = 0;
		foreach ( $sets as $set ) {
			if ( self::earns_discount( $set['pieces'] ) ) {
				$amount += round( $set['amount'] * self::settings()['percent'] / 100, 2 );
			}
		}
		if ( $amount > 0 ) {
			/* translators: %s: percent */
			$cart->add_fee( sprintf( __( 'Set discount (%s%%)', 'yeffoprint-core' ), self::percent_text() ), -round( $amount, 2 ), false );
		}
	}

	private static function percent_text(): string {
		return rtrim( rtrim( number_format( self::settings()['percent'], 2, '.', '' ), '0' ), '.' );
	}

	/* ---------- Cart and order ---------- */

	private static function set_label( array $set ): string {
		return '' !== (string) ( $set['name'] ?? '' ) ? (string) $set['name'] : __( 'Brand bundle', 'yeffoprint-core' );
	}

	public function show_in_cart( $item_data, $cart_item ) {
		$set = $cart_item[ YeffoPrint_Cart_Item_Keys::BRAND_SET ] ?? null;
		if ( is_array( $set ) ) {
			$item_data[] = [ 'key' => __( 'Set', 'yeffoprint-core' ), 'value' => esc_html( self::set_label( $set ) ) ];
		}
		return $item_data;
	}

	public function order_item( $item, $cart_item_key, $values ): void {
		$set = $values[ YeffoPrint_Cart_Item_Keys::BRAND_SET ] ?? null;
		if ( is_array( $set ) ) {
			$item->add_meta_data( self::ITEM_META, wp_json_encode( $set ), true );
			$item->add_meta_data( __( 'Set', 'yeffoprint-core' ), self::set_label( $set ), true );
		}
	}

	/* ---------- Saved sets ---------- */

	public static function sets( int $user_id ): array {
		$rows = get_user_meta( $user_id, self::META, true );
		return is_array( $rows ) ? array_values( $rows ) : [];
	}

	private static function clean_labels( $raw ): array {
		$out = [];
		foreach ( array_slice( is_array( $raw ) ? $raw : [], 0, self::MAX_ROWS ) as $row ) {
			$clean = [];
			foreach ( [ 'compound', 'strength', 'batch', 'exp' ] as $key ) {
				$clean[ $key ] = mb_substr( sanitize_text_field( (string) ( ( (array) $row )[ $key ] ?? '' ) ), 0, 60 );
			}
			if ( '' !== $clean['compound'] ) {
				$out[] = $clean;
			}
		}
		return $out;
	}

	private static function clean_pieces( $raw ): array {
		return array_values( array_intersect( array_keys( self::PIECES ), array_map( 'sanitize_key', (array) $raw ) ) );
	}

	private static function clean_name( $raw ): string {
		return mb_substr( sanitize_text_field( (string) $raw ), 0, 60 );
	}

	/** @return array|\WP_Error the saved set */
	public static function save_set( int $user_id, array $in, string $id = '' ) {
		$rows  = self::sets( $user_id );
		$index = array_search( $id, array_column( $rows, 'id' ), true );
		if ( '' !== $id && false === $index ) {
			return self::error( 'set_missing', __( 'That set could not be found.', 'yeffoprint-core' ), 404 );
		}
		if ( '' === $id && count( $rows ) >= self::MAX_SETS ) {
			return self::error( 'set_limit', __( 'That’s the most sets one account can keep. Remove one first.', 'yeffoprint-core' ) );
		}
		$template_id = absint( $in['template_id'] ?? 0 );
		$set         = [
			'id'          => $id,
			'name'        => self::clean_name( $in['name'] ?? '' ),
			'template_id' => $template_id,
			'size_id'     => absint( $in['size_id'] ?? 0 ),
			'material_id' => absint( $in['material_id'] ?? 0 ),
			'brand_id'    => preg_match( '/^(b\d+|none)$/', (string) ( $in['brand_id'] ?? '' ) ) ? (string) $in['brand_id'] : '',
			'brand_name'  => self::clean_name( $in['brand_name'] ?? '' ),
			'qr_url'      => YeffoPrint_Sticker_Packs::clean_url( (string) ( $in['qr_url'] ?? '' ) ),
			'ruo'         => ! empty( $in['ruo'] ),
			'kits'        => min( self::MAX_KITS, max( 1, absint( $in['kits'] ?? 0 ) ) ),
			'pieces'      => self::clean_pieces( $in['pieces'] ?? [] ),
			'labels'      => self::clean_labels( $in['labels'] ?? [] ),
			'updated'     => time(),
		];
		if ( '' === $set['name'] ) {
			return self::error( 'set_name', __( 'Give this set a name.', 'yeffoprint-core' ) );
		}
		if ( 'yp_template' !== get_post_type( $template_id ) || ! YeffoPrint_Customer_Template::can_access( $template_id ) || ! $set['labels'] ) {
			return self::error( 'set_empty', __( 'Pick a design and add at least one compound first.', 'yeffoprint-core' ) );
		}
		if ( '' === $id ) {
			$numbers   = array_map( static fn( array $r ): int => (int) substr( (string) $r['id'], 1 ), $rows );
			$set['id'] = 's' . ( $numbers ? max( $numbers ) + 1 : 1 );
			$rows[]    = $set;
		} else {
			$rows[ $index ] = $set;
		}
		update_user_meta( $user_id, self::META, wp_slash( $rows ) );
		return $set;
	}

	/** When each saved set was last ordered: set id => 'Dec 4'. */
	private static function last_ordered( int $user_id ): array {
		$out = [];
		foreach ( wc_get_orders( [ 'customer_id' => $user_id, 'limit' => 50, 'type' => 'shop_order', 'orderby' => 'date', 'order' => 'DESC' ] ) as $order ) {
			if ( $order->has_status( [ 'cancelled', 'failed', 'checkout-draft' ] ) ) {
				continue;
			}
			foreach ( $order->get_items() as $item ) {
				$set = json_decode( (string) $item->get_meta( self::ITEM_META ), true );
				$id  = (string) ( $set['id'] ?? '' );
				if ( '' !== $id && ! isset( $out[ $id ] ) && $order->get_date_created() ) {
					$out[ $id ] = $order->get_date_created()->date_i18n( 'M j' );
				}
			}
		}
		return $out;
	}

	/** The sets for the browser, newest first, with today's price. */
	public static function sets_payload( int $user_id ): array {
		$sets = array_reverse( self::sets( $user_id ) );
		if ( ! $sets ) {
			return [];
		}
		$last = self::last_ordered( $user_id );
		return array_map( static function ( array $set ) use ( $last ): array {
			$template_id = (int) $set['template_id'];
			$ready       = 'publish' === get_post_status( $template_id ) && YeffoPrint_Customer_Template::can_access( $template_id );
			return array_merge( $set, [
				'template'     => $ready ? html_entity_decode( get_the_title( $template_id ), ENT_QUOTES ) : '',
				'own_design'   => (bool) YeffoPrint_Customer_Template::owner( $template_id ),
				'available'    => $ready,
				'last_ordered' => $last[ $set['id'] ] ?? '',
				'url'          => add_query_arg( 'set', $set['id'], self::page_url() ),
			] );
		}, $sets );
	}

	/* ---------- REST ---------- */

	public function register_routes(): void {
		register_rest_route( self::NAMESPACE, '/brand-bundles/options', [
			'methods'             => \WP_REST_Server::READABLE,
			'callback'            => [ $this, 'options' ],
			'permission_callback' => '__return_true',
		] );
		register_rest_route( self::NAMESPACE, '/brand-bundles/quote', [
			'methods'             => \WP_REST_Server::CREATABLE,
			'callback'            => [ $this, 'quote' ],
			'permission_callback' => '__return_true',
		] );
		register_rest_route( self::NAMESPACE, '/brand-bundles/add', [
			'methods'             => \WP_REST_Server::CREATABLE,
			'callback'            => [ $this, 'add' ],
			'permission_callback' => [ 'YeffoPrint_Rest_Security', 'guest_or_nonced_write' ],
		] );

		$signed_in = static function ( \WP_REST_Request $request ) {
			return is_user_logged_in() ? YeffoPrint_Rest_Security::guest_or_nonced_write( $request ) : self::error( 'sign_in', __( 'Sign in to save sets.', 'yeffoprint-core' ), 401 );
		};
		register_rest_route( self::NAMESPACE, '/brand-sets', [
			'methods'             => \WP_REST_Server::CREATABLE,
			'callback'            => [ $this, 'rest_save_set' ],
			'permission_callback' => $signed_in,
		] );
		register_rest_route( self::NAMESPACE, '/brand-sets/(?P<set>s\d+)', [
			[
				'methods'             => \WP_REST_Server::CREATABLE,
				'callback'            => [ $this, 'rest_save_set' ],
				'permission_callback' => $signed_in,
			],
			[
				'methods'             => \WP_REST_Server::DELETABLE,
				'callback'            => [ $this, 'rest_delete_set' ],
				'permission_callback' => $signed_in,
			],
		] );
	}

	private static function error( string $code, string $message, int $status = 400 ): \WP_Error {
		return new \WP_Error( 'yeffoprint_bundle_' . $code, $message, [ 'status' => $status ] );
	}

	private static function load_cart(): bool {
		if ( function_exists( 'wc_load_cart' ) ) {
			wc_load_cart();
		}
		if ( ! function_exists( 'WC' ) || ! WC()->cart ) {
			return false;
		}
		WC()->cart->get_cart(); // Reads the saved cart, or the first add would replace it.
		return true;
	}

	public function options() {
		$s       = self::settings();
		$user_id = get_current_user_id();
		return rest_ensure_response( [
			'open'       => $s['enabled'],
			'can_order'  => self::can_order(),
			'paused'     => class_exists( 'YeffoPrint_Sales_Pause' ) && YeffoPrint_Sales_Pause::is_paused(),
			'percent'    => $s['percent'],
			'min_pieces' => $s['min_pieces'],
			'max_rows'   => self::MAX_ROWS,
			'max_kits'   => self::MAX_KITS,
			'min_qty'    => YeffoPrint_Sticker_Packs::min_quantity(),
			'templates'  => self::templates(),
			'my_designs' => $user_id ? self::my_designs() : [],
			'brands'     => $user_id ? array_map( [ 'YeffoPrint_Brand_Studio', 'to_array' ], YeffoPrint_Brand_Studio::brands( $user_id ) ) : [],
			'sets'       => $user_id ? self::sets_payload( $user_id ) : [],
			'signed_in'  => $user_id > 0,
			'studio_url' => wc_get_account_endpoint_url( YeffoPrint_Brand_Studio::ENDPOINT ),
			'login_url'  => wc_get_page_permalink( 'myaccount' ),
		] );
	}

	public function quote( \WP_REST_Request $request ) {
		self::load_cart();
		$template_id = absint( $request->get_param( 'template_id' ) );
		$size_id     = absint( $request->get_param( 'size_id' ) );
		if ( 'yp_template' !== get_post_type( $template_id ) || ! in_array( $size_id, self::vial_sizes( $template_id ), true ) ) {
			return self::error( 'size', __( 'Please choose a vial size.', 'yeffoprint-core' ) );
		}
		$rows   = min( self::MAX_ROWS, max( 1, absint( $request->get_param( 'rows' ) ) ) );
		$kits   = min( self::MAX_KITS, max( 1, absint( $request->get_param( 'kits' ) ) ) );
		$picked = self::clean_pieces( $request->get_param( 'pieces' ) );
		$prices = self::price_pieces( $template_id, $size_id, absint( $request->get_param( 'material_id' ) ), $rows, $kits, $picked );

		$chosen   = array_intersect_key( $prices, array_flip( $picked ) );
		$subtotal = round( array_sum( array_column( $chosen, 'total' ) ), 2 );
		$discount = self::earns_discount( $chosen ) ? round( $subtotal * self::settings()['percent'] / 100, 2 ) : 0.0;
		$rule     = class_exists( 'YeffoPrint_Free_Shipping_Bar' ) ? YeffoPrint_Free_Shipping_Bar::rule() : null;
		return rest_ensure_response( [
			'pieces'    => $prices,
			'subtotal'  => $subtotal,
			'discount'  => $discount,
			'total'     => round( $subtotal - $discount, 2 ),
			// What the items still need for free US shipping, with what's already in the cart.
			'ship_more' => $rule ? max( 0.0, round( $rule['min'] - $subtotal - ( WC()->cart ? YeffoPrint_Free_Shipping_Bar::cart_amount( WC()->cart, $rule['ignore_discounts'] ) : 0 ), 2 ) ) : null,
		] );
	}

	/** Adds every picked piece, or nothing: a piece that can't be added takes the earlier ones back out. */
	public function add( \WP_REST_Request $request ) {
		if ( ! self::load_cart() ) {
			return self::error( 'cart_unavailable', __( 'The cart is not available right now.', 'yeffoprint-core' ), 503 );
		}
		if ( class_exists( 'YeffoPrint_Sales_Pause' ) && YeffoPrint_Sales_Pause::is_paused() ) {
			return new \WP_Error( 'yeffoprint_sales_paused', YeffoPrint_Sales_Pause::message(), [ 'status' => 403 ] );
		}
		if ( ! self::can_order() ) {
			return self::error( 'closed', __( 'Brand bundles aren’t open for orders yet. Check back soon!', 'yeffoprint-core' ), 403 );
		}
		if ( YeffoPrint_Spam_Guard::over_limit( 'custom-stickers', 30, HOUR_IN_SECONDS ) ) {
			YeffoPrint_Spam_Guard::record( 'custom-stickers', 'Too many requests from one connection', '' );
			return self::error( 'rate_limited', __( 'Too many requests sent recently. Please wait a few minutes and try again.', 'yeffoprint-core' ), 429 );
		}

		$template_id = absint( $request->get_param( 'template_id' ) );
		if ( 'yp_template' !== get_post_type( $template_id ) || 'publish' !== get_post_status( $template_id ) || ! YeffoPrint_Customer_Template::can_access( $template_id ) || ! self::fits( $template_id ) ) {
			return self::error( 'template', __( 'This design is not available.', 'yeffoprint-core' ) );
		}
		$size_id = absint( $request->get_param( 'size_id' ) );
		if ( ! in_array( $size_id, self::vial_sizes( $template_id ), true ) ) {
			return self::error( 'size', __( 'Please choose a vial size.', 'yeffoprint-core' ) );
		}
		$material_id = absint( $request->get_param( 'material_id' ) );
		$allowed     = array_map( 'absint', (array) get_post_meta( $template_id, YeffoPrint_Template_Meta::COMPATIBLE_MATERIALS, true ) );
		if ( ! in_array( $material_id, $allowed, true ) || ! get_post_meta( $material_id, YeffoPrint_Commerce_Record_Meta::IN_STOCK, true ) ) {
			return self::error( 'material', __( 'Please choose a material that’s in stock.', 'yeffoprint-core' ) );
		}
		$kits = absint( $request->get_param( 'kits' ) );
		if ( $kits < 1 || $kits > self::MAX_KITS ) {
			/* translators: %s: most kits */
			return self::error( 'kits', sprintf( __( 'Please choose how many kits (1 to %s).', 'yeffoprint-core' ), number_format_i18n( self::MAX_KITS ) ) );
		}
		$pieces = self::clean_pieces( $request->get_param( 'pieces' ) );
		if ( ! $pieces ) {
			return self::error( 'pieces', __( 'Please pick at least one piece.', 'yeffoprint-core' ) );
		}

		$raw    = array_values( array_filter( (array) $request->get_param( 'labels' ), 'is_array' ) );
		$schema = YeffoPrint_Field_Schema::get_with_colors( $template_id );
		if ( ! $raw || count( $raw ) > self::MAX_ROWS ) {
			/* translators: %d: most compounds */
			return self::error( 'labels', sprintf( __( 'Please add 1 to %d compounds.', 'yeffoprint-core' ), self::MAX_ROWS ) );
		}
		$variants = YeffoPrint_Field_Schema::sanitize_variants( array_map( static function ( array $values ) use ( $kits ): array {
			return [ 'quantity' => $kits, 'values' => $values ];
		}, $raw ), $schema );
		if ( is_wp_error( $variants ) ) {
			return $variants;
		}

		$brand_name = YeffoPrint_Brand_Studio::name_for_request( sanitize_key( (string) $request->get_param( 'brand_id' ) ) );
		$brand_name = '' !== $brand_name ? $brand_name : self::clean_name( $request->get_param( 'brand_name' ) );
		$set_id     = sanitize_key( (string) $request->get_param( 'set_id' ) );
		$set        = [
			'uid'  => uniqid( '', true ),
			'name' => self::clean_name( $request->get_param( 'set_name' ) ),
			'id'   => is_user_logged_in() && in_array( $set_id, array_column( self::sets( get_current_user_id() ), 'id' ), true ) ? $set_id : '',
		];

		$added = [];
		foreach ( $pieces as $piece ) {
			switch ( $piece ) {
				case 'cap':
					$keys = self::add_caps( $schema, $variants, $size_id, self::sticker_material( $material_id ), (string) $request->get_param( 'cap_color' ) );
					break;
				case 'thanks':
					$keys = self::add_thanks( $kits, self::sticker_material( $material_id ), $brand_name, $request );
					break;
				default:
					$keys = self::add_labels( $template_id, 'box' === $piece ? YeffoPrint_Cart_Controller::box_size_for( $template_id ) : $size_id, $material_id, $variants );
			}
			if ( is_wp_error( $keys ) ) {
				foreach ( $added as $key ) {
					WC()->cart->remove_cart_item( $key );
					unset( WC()->cart->removed_cart_contents[ $key ] );
				}
				WC()->cart->calculate_totals();
				return $keys;
			}
			foreach ( $keys as $key ) {
				WC()->cart->cart_contents[ $key ][ YeffoPrint_Cart_Item_Keys::BRAND_SET ] = $set + [
					'piece' => $piece,
					'qty'   => (int) WC()->cart->cart_contents[ $key ]['quantity'],
				];
				if ( '' !== $brand_name ) {
					WC()->cart->cart_contents[ $key ][ YeffoPrint_Cart_Item_Keys::BRAND_NAME ] = $brand_name;
				}
				$added[] = $key;
			}
		}
		WC()->cart->calculate_totals(); // Also saves the cart, with the set on each line.

		return rest_ensure_response( [
			'success'      => true,
			'cart_count'   => WC()->cart->get_cart_contents_count(),
			'checkout_url' => wc_get_checkout_url(),
			'drawer_html'  => YeffoPrint_Cart_Controller::drawer_html(),
		] );
	}

	/** One template batch, the same line cart/add makes. @return string[]|\WP_Error cart keys */
	private static function add_labels( int $template_id, int $size_id, int $material_id, array $variants ) {
		if ( ! $size_id ) {
			return self::error( 'no_box', __( 'This design doesn’t come as a Vial Box label.', 'yeffoprint-core' ) );
		}
		$total = array_sum( array_column( $variants, 'quantity' ) );
		$data  = [
			YeffoPrint_Cart_Item_Keys::TEMPLATE_ID => $template_id,
			YeffoPrint_Cart_Item_Keys::SIZE_ID     => $size_id,
			YeffoPrint_Cart_Item_Keys::MATERIAL_ID => $material_id,
			YeffoPrint_Cart_Item_Keys::VARIANTS    => $variants,
			YeffoPrint_Cart_Item_Keys::TOTAL_QTY   => $total,
			'yp_unique_add'                        => uniqid( '', true ),
		];
		$border = YeffoPrint_Holographic_Vinyl::border_choice( null, $material_id );
		if ( '' !== $border ) {
			$data[ YeffoPrint_Cart_Item_Keys::HOLO_BORDER ] = $border;
		}
		YeffoPrint_Cart_Pricing::allow_next_add( true );
		try {
			$key = WC()->cart->add_to_cart( YeffoPrint_Linked_Product::get_linked_product_id( $template_id ), $total, 0, [], $data );
		} finally {
			YeffoPrint_Cart_Pricing::allow_next_add( false );
		}
		if ( ! $key ) {
			$notices = wc_get_notices( 'error' );
			wc_clear_notices();
			return self::error( 'add_failed', $notices ? wp_strip_all_tags( $notices[0]['notice'] ) : __( 'Could not add these labels to your cart.', 'yeffoprint-core' ) );
		}
		return [ $key ];
	}

	/** @return string[]|\WP_Error cart keys */
	private static function add_caps( array $schema, array $variants, int $size_id, int $material_id, string $color ) {
		$color = (string) sanitize_hex_color( $color );
		$caps  = YeffoPrint_Cap_Stickers::matches( $schema, $variants, $size_id );
		foreach ( $caps as $i => $cap ) {
			$caps[ $i ]['large'] = self::large_cap( $size_id );
			$caps[ $i ]['color'] = $color ? YeffoPrint_Cap_Stickers::cap_color( $color ) : $cap['color'];
		}
		$added = YeffoPrint_Cap_Stickers::add( $caps, 'dot', $material_id );
		return is_wp_error( $added ) ? $added : $added['keys'];
	}

	/** The thank-you sticker, from the picture the page drew and uploaded. @return string[]|\WP_Error cart keys */
	private static function add_thanks( int $kits, int $material_id, string $brand_name, \WP_REST_Request $request ) {
		$print_id = absint( $request->get_param( 'thanks_id' ) );
		if ( '' === $brand_name ) {
			return self::error( 'brand_name', __( 'Please add your brand name for the thank-you sticker.', 'yeffoprint-core' ) );
		}
		if ( ! $material_id || ! $print_id || ! wp_attachment_is_image( $print_id ) ) {
			return self::error( 'thanks_art', __( 'Couldn’t create your thank-you sticker file. Please try again.', 'yeffoprint-core' ) );
		}
		$raw_url = trim( (string) $request->get_param( 'qr_url' ) );
		$url     = YeffoPrint_Sticker_Packs::clean_url( $raw_url );
		if ( '' !== $raw_url && '' === $url ) {
			return self::error( 'qr', __( 'That QR code link doesn’t look right. Please use a full link starting with https://.', 'yeffoprint-core' ) );
		}
		$quantity = max( YeffoPrint_Sticker_Packs::min_quantity(), $kits );
		$key      = YeffoPrint_Sticker_Packs::add_line( 'brand-thanks', $quantity, $material_id, [
			'design'     => 'brand-thanks',
			'collection' => 'thank-you',
			'pack'       => $quantity,
			'personal'   => true,
			'shop'       => '',
			'line'       => $brand_name,
			'handle'     => '',
			'details'    => '',
			'size_text'  => '',
			'color'      => '',
			'qr_url'     => $url,
			'short_code' => '',
			'logo_id'    => 0,
		], $print_id, $print_id );
		return is_wp_error( $key ) ? $key : [ $key ];
	}

	public function rest_save_set( \WP_REST_Request $request ) {
		$saved = self::save_set( get_current_user_id(), (array) $request->get_json_params(), (string) ( $request['set'] ?? '' ) );
		if ( is_wp_error( $saved ) ) {
			return $saved;
		}
		return rest_ensure_response( [ 'saved' => $saved['id'], 'sets' => self::sets_payload( get_current_user_id() ) ] );
	}

	public function rest_delete_set( \WP_REST_Request $request ) {
		$user_id = get_current_user_id();
		$rows    = self::sets( $user_id );
		$kept    = array_values( array_filter( $rows, static fn( array $r ): bool => $r['id'] !== $request['set'] ) );
		if ( count( $kept ) === count( $rows ) ) {
			return self::error( 'set_missing', __( 'That set could not be found.', 'yeffoprint-core' ), 404 );
		}
		update_user_meta( $user_id, self::META, wp_slash( $kept ) );
		return rest_ensure_response( [ 'sets' => self::sets_payload( $user_id ) ] );
	}
}
