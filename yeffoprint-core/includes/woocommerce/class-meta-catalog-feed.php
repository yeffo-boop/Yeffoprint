<?php
/**
 * A product feed for the Meta (Facebook / Instagram) catalog, at
 * https://yeffodesign.com/meta-catalog.csv.
 *
 * Direct request (2026-12-12): fill the Meta catalog so Jeff can run
 * shopping and retargeting (Advantage+ catalog) ads.
 *
 * Why a feed and not the Meta for WooCommerce plugin's own catalog
 * sync: every product here is a hidden "linked" WooCommerce product
 * (class-linked-product.php, class-print-product.php,
 * class-custom-sticker-product.php) priced $0, with the real page,
 * price and picture living on a Template / 3D print / page instead.
 * The plugin skips hidden products, and would send $0 and no picture
 * if it didn't. So this builds the rows itself, and Jeff adds the URL
 * as a scheduled data feed in Commerce Manager.
 *
 * Each row's id is the plugin's own retailer id for the linked product
 * (WC_Facebookcommerce_Utils::get_fb_retailer_id), which is the same
 * content_id the pixel sends with ViewContent / AddToCart
 * (class-meta-pixel.php). That match is what lets Meta show a visitor
 * the exact design they looked at.
 *
 * In the feed: published shop Templates, published 3D prints, Custom
 * Stickers. Never in it: customer designs (private to one account),
 * YeffoWraps templates until wraps are open, car decals (not sold as a
 * product of their own), anything unpublished. Which groups are
 * included, and which picture peptide templates use, are set in the
 * admin app under Settings › Integrations › Meta catalog feed.
 *
 * Served on template_redirect by path, like /llms.txt, so no rewrite
 * flush is needed on deploy.
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Meta_Catalog_Feed {

	public const PATH   = '/meta-catalog.csv';
	public const OPTION = 'yeffoprint_meta_feed';

	/** The yp_product_type term for peptide/vial templates (Meta ad policy risk). */
	public const PEPTIDE_TYPE = 'peptide-vial-labels';

	private const CACHE_KEY = 'yeffoprint_meta_feed_csv';
	private const CACHE_TTL = HOUR_IN_SECONDS;

	private const COLUMNS = [
		'id', 'title', 'description', 'availability', 'condition', 'price', 'link', 'image_link',
		'additional_image_link', 'brand', 'product_type', 'custom_label_0', 'custom_label_1',
	];

	public function __construct() {
		add_action( 'template_redirect', [ $this, 'maybe_serve' ] );

		// Rebuild after anything that changes what's in it.
		foreach ( [ 'save_post_yp_template', 'save_post_yp_print', 'save_post_yp_sticker_size', 'save_post_yp_pricing_rule' ] as $hook ) {
			add_action( $hook, [ __CLASS__, 'flush' ] );
		}
		add_action( 'update_option_' . self::OPTION, [ __CLASS__, 'flush' ] );
	}

	/* ------------------------------------------------------------------
	 * Settings
	 * ---------------------------------------------------------------- */

	/** @return array{labels: bool, peptide: bool, prints: bool, stickers: bool, peptide_image: string} */
	public static function settings(): array {
		$saved = get_option( self::OPTION, [] );
		$saved = is_array( $saved ) ? $saved : [];

		return [
			'labels'        => (bool) ( $saved['labels'] ?? true ),
			'peptide'       => (bool) ( $saved['peptide'] ?? true ),
			'prints'        => (bool) ( $saved['prints'] ?? true ),
			'stickers'      => (bool) ( $saved['stickers'] ?? true ),
			// 'label' = the flat label art (no compound name on it), 'photo' = the vial mockup photo.
			'peptide_image' => 'photo' === ( $saved['peptide_image'] ?? '' ) ? 'photo' : 'label',
		];
	}

	public static function save( array $raw ): void {
		update_option( self::OPTION, [
			'labels'        => ! empty( $raw['labels'] ),
			'peptide'       => ! empty( $raw['peptide'] ),
			'prints'        => ! empty( $raw['prints'] ),
			'stickers'      => ! empty( $raw['stickers'] ),
			'peptide_image' => 'photo' === ( $raw['peptide_image'] ?? '' ) ? 'photo' : 'label',
		], false );
		self::flush();
	}

	/** For the admin Settings screen. */
	public static function admin_payload(): array {
		$counts = [ 'labels' => 0, 'peptide' => 0, 'prints' => 0, 'stickers' => 0 ];
		foreach ( self::items( true ) as $item ) {
			$counts[ $item['_group'] ]++;
		}

		return self::settings() + [
			'url'    => home_url( self::PATH ),
			'counts' => $counts,
		];
	}

	public static function flush(): void {
		delete_transient( self::CACHE_KEY );
	}

	/* ------------------------------------------------------------------
	 * Serving
	 * ---------------------------------------------------------------- */

	public function maybe_serve(): void {
		$path = (string) wp_parse_url( (string) ( $_SERVER['REQUEST_URI'] ?? '' ), PHP_URL_PATH );
		if ( self::PATH !== untrailingslashit( $path ) ) {
			return;
		}

		$csv = get_transient( self::CACHE_KEY );
		if ( ! is_string( $csv ) || '' === $csv ) {
			$csv = self::csv();
			set_transient( self::CACHE_KEY, $csv, self::CACHE_TTL );
		}

		status_header( 200 );
		header( 'Content-Type: text/csv; charset=utf-8' );
		header( 'Content-Disposition: inline; filename="meta-catalog.csv"' );
		header( 'X-Robots-Tag: noindex' );
		header( 'Cache-Control: public, max-age=900' );
		echo $csv; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- CSV, not HTML.
		exit;
	}

	public static function csv(): string {
		$out = fopen( 'php://temp', 'r+' );
		fputcsv( $out, self::COLUMNS );
		foreach ( self::items() as $item ) {
			$row = [];
			foreach ( self::COLUMNS as $column ) {
				$row[] = (string) ( $item[ $column ] ?? '' );
			}
			fputcsv( $out, $row );
		}
		rewind( $out );
		$csv = (string) stream_get_contents( $out );
		fclose( $out );

		return $csv;
	}

	/* ------------------------------------------------------------------
	 * Rows
	 * ---------------------------------------------------------------- */

	/**
	 * Every row, each with an extra `_group` key (labels / peptide /
	 * prints / stickers). $all ignores the include switches (for the
	 * admin counts).
	 *
	 * @return array<int, array<string, string>>
	 */
	public static function items( bool $all = false ): array {
		$settings = self::settings();
		$items    = [];

		if ( $all || $settings['labels'] || $settings['peptide'] ) {
			foreach ( self::template_items( $settings ) as $item ) {
				if ( $all || $settings[ $item['_group'] ] ) {
					$items[] = $item;
				}
			}
		}
		if ( $all || $settings['prints'] ) {
			$items = array_merge( $items, self::print_items() );
		}
		if ( $all || $settings['stickers'] ) {
			$items = array_merge( $items, self::sticker_items() );
		}

		/**
		 * Filters the Meta catalog rows before they're written.
		 *
		 * @param array $items Rows keyed by Meta column name.
		 */
		return (array) apply_filters( 'yeffoprint_meta_catalog_items', $items );
	}

	private static function template_items( array $settings ): array {
		$posts = get_posts( [
			'post_type'        => 'yp_template',
			'post_status'      => 'publish',
			'posts_per_page'   => -1,
			'orderby'          => 'menu_order title',
			'order'            => 'ASC',
			'suppress_filters' => false, // Lets YeffoPrint_Customer_Template drop customer designs...
			'meta_query'       => [     // ...and this is the belt to its braces.
				[ 'key' => YeffoPrint_Customer_Template::META, 'compare' => 'NOT EXISTS' ],
			],
		] );

		$price     = class_exists( 'YeffoPrint_Pricing_Rule' ) ? YeffoPrint_Pricing_Rule::get_base_unit_price() : 0.0;
		$available = self::label_availability();
		$items     = [];

		foreach ( $posts as $template ) {
			if ( class_exists( 'YeffoPrint_Pen_Wraps' ) && YeffoPrint_Pen_Wraps::is_wrap_template( $template->ID ) && ! YeffoPrint_Pen_Wraps::is_open() ) {
				continue; // YeffoWraps stay Coming soon until Jeff opens them.
			}

			$product_id = YeffoPrint_Linked_Product::get_linked_product_id( $template->ID );
			$id         = self::retailer_id( $product_id );
			if ( '' === $id || $price <= 0 ) {
				continue;
			}

			$types      = get_the_terms( $template->ID, 'yp_product_type' );
			$types      = is_array( $types ) ? $types : [];
			$type_name  = $types ? html_entity_decode( $types[0]->name, ENT_QUOTES, 'UTF-8' ) : 'Labels';
			$is_peptide = (bool) array_filter( $types, static function ( $term ) {
				return self::PEPTIDE_TYPE === $term->slug;
			} );

			$label_art = (int) get_post_thumbnail_id( $template->ID );
			$photo     = (int) get_post_meta( $template->ID, YeffoPrint_Template_Meta::VIAL_MOCKUP, true );
			if ( $is_peptide && 'label' === $settings['peptide_image'] ) {
				$main  = $label_art ?: $photo;
				$extra = 0; // Keep the compound-name vial photo out entirely.
			} else {
				$main  = $photo ?: $label_art;
				$extra = $main === $label_art ? 0 : $label_art;
			}
			$image = self::image_url( $main );
			if ( '' === $image ) {
				continue; // Meta rejects a row without a picture.
			}

			$title = sprintf(
				/* translators: %s: template name. */
				$is_peptide ? __( '%s Vial Label Template', 'yeffoprint-core' ) : __( '%s Label Template', 'yeffoprint-core' ),
				html_entity_decode( get_the_title( $template ), ENT_QUOTES, 'UTF-8' )
			);

			$items[] = [
				'_group'                => $is_peptide ? 'peptide' : 'labels',
				'id'                    => $id,
				'title'                 => self::clip( $title, 150 ),
				'description'           => self::description(
					$template->post_content,
					__( 'Ready-made label design you customize online with your own brand and product details. Printed to order in your choice of size and material, with bulk discounts.', 'yeffoprint-core' )
				),
				'availability'          => $available,
				'condition'             => 'new',
				'price'                 => self::price( $price ),
				'link'                  => (string) get_permalink( $template ),
				'image_link'            => $image,
				'additional_image_link' => self::image_url( $extra ),
				'brand'                 => self::brand(),
				'product_type'          => 'Labels > ' . $type_name,
				'custom_label_0'        => $type_name,
				'custom_label_1'        => $is_peptide ? 'peptide' : 'labels',
			];
		}

		return $items;
	}

	private static function print_items(): array {
		$posts = get_posts( [
			'post_type'      => 'yp_print',
			'post_status'    => 'publish',
			'posts_per_page' => -1,
			'orderby'        => 'menu_order title',
			'order'          => 'ASC',
		] );

		$items = [];
		foreach ( $posts as $print ) {
			$id    = self::retailer_id( YeffoPrint_Print_Product::get_linked_product_id( $print->ID ) );
			$price = YeffoPrint_Print_Meta::from_price( $print->ID );
			$image = self::image_url( (int) get_post_thumbnail_id( $print->ID ) );
			if ( '' === $id || $price <= 0 || '' === $image ) {
				continue;
			}

			$items[] = [
				'_group'         => 'prints',
				'id'             => $id,
				'title'          => self::clip( html_entity_decode( get_the_title( $print ), ENT_QUOTES, 'UTF-8' ), 150 ),
				'description'    => self::description(
					$print->post_content,
					__( '3D printed to order in your choice of colors.', 'yeffoprint-core' )
				),
				'availability'   => YeffoPrint_Print_Meta::no_colors( $print->ID ) ? 'out of stock' : 'in stock', // 3D prints stay open when label sales are paused.
				'condition'      => 'new',
				'price'          => self::price( $price ),
				'link'           => (string) get_permalink( $print ),
				'image_link'     => $image,
				'brand'          => self::brand(),
				'product_type'   => '3D Prints',
				'custom_label_0' => '3D Prints',
				'custom_label_1' => 'prints',
			];
		}

		return $items;
	}

	private static function sticker_items(): array {
		$product_id = class_exists( 'YeffoPrint_Custom_Sticker_Product' ) ? YeffoPrint_Custom_Sticker_Product::get_existing_product_id() : 0;
		$id         = self::retailer_id( $product_id );
		$price      = self::cheapest_sticker_price();
		if ( '' === $id || $price <= 0 ) {
			return [];
		}

		return [
			[
				'_group'         => 'stickers',
				'id'             => $id,
				'title'          => __( 'Custom Die-Cut Stickers', 'yeffoprint-core' ),
				'description'    => __( 'Custom stickers in any shape and size. Upload your art or design it online, see the cut line live, and pick matte, glossy, clear or holographic vinyl. Printed to order with bulk discounts.', 'yeffoprint-core' ),
				'availability'   => self::label_availability(),
				'condition'      => 'new',
				'price'          => self::price( $price ),
				'link'           => home_url( '/custom-stickers/' ),
				'image_link'     => YEFFOPRINT_CORE_URL . 'assets/meta-feed/custom-stickers.jpg',
				'brand'          => self::brand(),
				'product_type'   => 'Stickers > Custom Stickers',
				'custom_label_0' => 'Stickers',
				'custom_label_1' => 'stickers',
			],
		];
	}

	/* ------------------------------------------------------------------
	 * Helpers
	 * ---------------------------------------------------------------- */

	/** The same id the pixel sends as content_ids for this product. */
	private static function retailer_id( int $product_id ): string {
		if ( $product_id <= 0 || ! function_exists( 'wc_get_product' ) ) {
			return '';
		}
		$product = wc_get_product( $product_id );
		if ( ! $product || 'publish' !== $product->get_status() ) {
			return '';
		}
		if ( class_exists( 'WC_Facebookcommerce_Utils' ) && method_exists( 'WC_Facebookcommerce_Utils', 'get_fb_retailer_id' ) ) {
			return (string) WC_Facebookcommerce_Utils::get_fb_retailer_id( $product );
		}

		return (string) $product_id;
	}

	/** Labels and stickers show out of stock while "Pause all sales" is on. */
	private static function label_availability(): string {
		return class_exists( 'YeffoPrint_Sales_Pause' ) && YeffoPrint_Sales_Pause::is_paused() ? 'out of stock' : 'in stock';
	}

	private static function cheapest_sticker_price(): float {
		$sizes = get_posts( [
			'post_type'      => 'yp_sticker_size',
			'post_status'    => 'publish',
			'posts_per_page' => -1,
			'fields'         => 'ids',
		] );

		$prices = [];
		foreach ( $sizes as $size_id ) {
			if ( get_post_meta( $size_id, YeffoPrint_Sticker_Size_Meta::IS_CUSTOM, true ) ) {
				continue;
			}
			$price = (float) get_post_meta( $size_id, YeffoPrint_Sticker_Size_Meta::PRICE, true );
			if ( $price > 0 ) {
				$prices[] = $price;
			}
		}

		return $prices ? min( $prices ) : 0.0;
	}

	private static function image_url( int $attachment_id ): string {
		if ( $attachment_id <= 0 ) {
			return '';
		}
		// Meta wants at least 500×500; 'large' (1024) keeps the file small, full size if that's missing.
		$url = wp_get_attachment_image_url( $attachment_id, 'large' ) ?: wp_get_attachment_url( $attachment_id );

		return $url ? (string) $url : '';
	}

	private static function price( float $amount ): string {
		return number_format( $amount, 2, '.', '' ) . ' ' . get_woocommerce_currency();
	}

	private static function brand(): string {
		return 'YeffoDesign';
	}

	private static function description( string $content, string $fallback ): string {
		$text = trim( preg_replace( '/\s+/', ' ', wp_strip_all_tags( strip_shortcodes( html_entity_decode( $content, ENT_QUOTES, 'UTF-8' ) ) ) ) );

		return self::clip( '' !== $text ? $text : $fallback, 5000 );
	}

	private static function clip( string $text, int $max ): string {
		return mb_strlen( $text ) > $max ? rtrim( mb_substr( $text, 0, $max - 1 ) ) . '…' : $text;
	}
}
