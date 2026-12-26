<?php
/**
 * The "template schema fetch" REST endpoint (docs/ARCHITECTURE.md §7).
 *
 * Public, read-only: everything it returns is already public storefront
 * data (published Template + its compatible, published Sizes/Materials).
 * This is what the Phase 5 configurator (assets/js/configurator.js)
 * loads on a Template's single page to know what fields, sizes,
 * materials, and starting price to render — it never talks to the
 * database directly from the theme.
 *
 * base_unit_price here is still the Phase 3 placeholder constant, not
 * a real PricingRule; the price this endpoint returns is provisional
 * only. See docs/ARCHITECTURE.md §9 — Phase 6 replaces it with an
 * authoritative, server-validated calculation the client can't spoof.
 *
 * `tiers` (direct request: "a bulk pricing table... dynamic and show
 * whatever tiered pricing is assigned") is the same already-public
 * `YeffoPrint_Pricing_Rule::get_tiers()` list every checkout price is
 * already computed from — not per-Template data (there's only ever one
 * active site-wide tier set, same "one active rule" model as
 * base_unit_price itself), riding along here since this is where
 * configurator.js already loads its own base price/size/material
 * adjustments from. The bulk-pricing table itself is still just a
 * client-side *estimate* built from this, same "instant estimate, no
 * server round-trip" precedent renderEstimatedSummary() already
 * established for the live price display — the transactional price a
 * customer actually pays always goes through the separate,
 * authoritative `/pricing/calculate` endpoint before Add to Cart,
 * unchanged.
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Template_Schema_Controller {

	private const NAMESPACE = 'yeffoprint-core/v1';

	public function __construct() {
		add_action( 'rest_api_init', [ $this, 'register_routes' ] );
	}

	public function register_routes(): void {
		register_rest_route( self::NAMESPACE, '/templates/(?P<id>\d+)/configurator', [
			'methods'             => \WP_REST_Server::READABLE,
			'callback'            => [ $this, 'get_configurator_data' ],
			'permission_callback' => '__return_true',
			'args'                => [
				'id' => [
					'validate_callback' => static function ( $value ) {
						return is_numeric( $value );
					},
				],
				// A size's ID, for pages that only show a small picture of the
				// label: the box and the other sizes come without their fonts
				// and pictures, enough for label-colors.js to read their colors.
				'drawing_size' => [
					'sanitize_callback' => 'absint',
				],
			],
		] );
	}

	public function get_configurator_data( \WP_REST_Request $request ) {
		$template_id = absint( $request->get_param( 'id' ) );
		$template    = get_post( $template_id );

		if ( ! $template || 'yp_template' !== $template->post_type || 'publish' !== $template->post_status || ! YeffoPrint_Customer_Template::can_access( $template->ID )
			|| ( class_exists( 'YeffoPrint_Pen_Wraps' ) && ! YeffoPrint_Pen_Wraps::can_order() && YeffoPrint_Pen_Wraps::is_wrap_template( $template->ID ) ) ) {
			return new \WP_Error(
				'yeffoprint_template_not_found',
				__( 'This design is not available.', 'yeffoprint-core' ),
				[ 'status' => 404 ]
			);
		}

		$field_schema = YeffoPrint_Field_Schema::get_with_colors( $template->ID );
		$one_size     = absint( $request->get_param( 'drawing_size' ) );
		$svg_box      = self::outline( YeffoPrint_Label_Svg::customer_payload( $template->ID, $field_schema, 'box' ), (bool) $one_size );
		$sizes        = $this->records( YeffoPrint_Template_Meta::COMPATIBLE_SIZES, $template->ID, [ $this, 'format_size' ] );
		if ( ! $svg_box ) {
			// A box size without its box layout would print the vial
			// design squeezed onto the box, so it isn't offered.
			$sizes = array_values( array_filter( $sizes, static function ( array $size ): bool {
				return 'box' !== $size['layout'];
			} ) );
		}

		$data = [
			'id'                    => $template->ID,
			// Raw post_title, not get_the_title() — see format_size()
			// below for why (configurator.js sets this straight via
			// titleEl.textContent, so a texturized entity would show up
			// on the page literally rather than being decoded).
			'title'                 => $template->post_title,
			// post_content is raw block markup, not renderable text as-is
			// — run it through the_content first (so blocks actually
			// render to HTML) before stripping tags down to plain text.
			'description'           => wp_strip_all_tags( apply_filters( 'the_content', $template->post_content ) ),
			'artwork_url'           => get_the_post_thumbnail_url( $template, 'large' ) ?: null,
			'vial_mockup_url'       => $this->vial_mockup_url( $template->ID ),
			// Empty string (the default/unset state) tells configurator.js
			// to leave Label View on the site's own font rather than set
			// an empty font-family.
			'preview_font'          => (string) get_post_meta( $template->ID, YeffoPrint_Template_Meta::PREVIEW_FONT, true ),
			// Dashboard → YeffoPrint → Settings → Label Configurator.
			'base_unit_price'       => function_exists( 'yeffoprint_core_base_unit_price' ) ? yeffoprint_core_base_unit_price() : 0,
			'tiers'                 => YeffoPrint_Pricing_Rule::get_tiers(),
			'quantity_presets'      => function_exists( 'yeffoprint_core_quantity_presets' ) ? yeffoprint_core_quantity_presets() : [],
			'field_schema'          => $field_schema,
			// SVG template (class-label-svg.php): when set, Label View draws
			// this file live instead of text over the artwork image.
			'svg'                   => YeffoPrint_Label_Svg::customer_payload( $template->ID, $field_schema ),
			// Tall single-vial box copy of the same design, drawn when a
			// Size with layout 'box' is picked (null when there is none,
			// and then box sizes are left out of 'sizes' below).
			'svg_box'               => $svg_box,
			// Square/tall copy, drawn on sizes that aren't wide
			// (YeffoPrint_Label_Svg::is_tall_size()); null when there is none.
			'svg_tall'              => YeffoPrint_Label_Svg::customer_payload( $template->ID, $field_schema, 'tall' ),
			// A Size's own file, keyed by size ID (e.g. a 60x30 10mL layout
			// of a 3mL design); drawn instead of any other copy on that size.
			'svg_sizes'             => $this->size_svgs( $template->ID, $field_schema, $one_size ),
			// Product Type slugs (e.g. "peptide-vial-labels") —
			// configurator.js shows its reconstitution/dose tip only on
			// peptide templates, not on the cosmetics/skincare ones.
			'product_types'         => $this->product_type_slugs( $template->ID ),
			// "Match the caps" card: cap stickers from the label's own text (class-cap-stickers.php).
			'caps'                  => class_exists( 'YeffoPrint_Cap_Stickers' ) ? YeffoPrint_Cap_Stickers::schema_payload( $field_schema ) : null,
			'sizes'                 => $sizes,
			'materials'             => $this->records( YeffoPrint_Template_Meta::COMPATIBLE_MATERIALS, $template->ID, [ $this, 'format_material' ] ),
			// What one piece is called in prices and buttons ("label", or "wrap" for pen wraps).
			'unit_noun'             => 'label',
		];

		// YeffoWraps: wraps have their own price, pack tiers and quantities (class-pen-wraps.php).
		if ( class_exists( 'YeffoPrint_Pen_Wraps' ) && YeffoPrint_Pen_Wraps::is_wrap_template( $template->ID ) ) {
			$data = array_merge( $data, YeffoPrint_Pen_Wraps::schema_overrides() );
			// One price per wrap: material and size adjustments don't apply.
			foreach ( [ 'sizes', 'materials' ] as $list ) {
				$data[ $list ] = array_map( static function ( array $row ): array {
					$row['price_adjustment'] = 0.0;
					return $row;
				}, $data[ $list ] );
			}
		}

		return rest_ensure_response( $data );
	}

	private function product_type_slugs( int $template_id ): array {
		$slugs = wp_get_post_terms( $template_id, 'yp_product_type', [ 'fields' => 'slugs' ] );

		return is_wp_error( $slugs ) ? [] : array_values( $slugs );
	}

	private function vial_mockup_url( int $template_id ): ?string {
		$vial_id = (int) get_post_meta( $template_id, YeffoPrint_Template_Meta::VIAL_MOCKUP, true );

		return $vial_id ? ( wp_get_attachment_image_url( $vial_id, 'large' ) ?: null ) : null;
	}

	/**
	 * Listed in the Catalog → Sizes / Materials order (menu_order, set by
	 * the up/down arrows there), not the order the ids happen to be
	 * stored in on the Template — that is only a snapshot of the catalog
	 * order at the Template's last save, so reordering the catalog never
	 * reached existing product pages. Same order the custom label form
	 * already uses (custom-orders/options).
	 */
	private function records( string $meta_key, int $template_id, callable $formatter ): array {
		$ids   = array_map( 'absint', (array) get_post_meta( $template_id, $meta_key, true ) );
		$posts = [];

		foreach ( $ids as $id ) {
			$post = get_post( $id );
			if ( $post && 'publish' === $post->post_status ) {
				$posts[] = $post;
			}
		}

		usort( $posts, static function ( \WP_Post $a, \WP_Post $b ): int {
			return [ $a->menu_order, $a->post_title ] <=> [ $b->menu_order, $b->post_title ];
		} );

		return array_map( $formatter, $posts );
	}

	private function format_size( \WP_Post $size ): array {
		return [
			'id'               => $size->ID,
			// Raw post_title, not get_the_title() — configurator.js
			// renders this through its own escapeHtml() (textContent
			// then innerHTML) before building each Size/Material
			// picker option, a plain-data context. get_the_title() runs
			// the 'the_title' filter (wptexturize), which turns a title
			// like "2x3" into the HTML entity "2&#215;3" — correct for
			// direct HTML output, but escapeHtml() then escapes that
			// entity's "&" a second time, so the page shows the raw
			// entity text instead of "×". Same reasoning in
			// format_material() below.
			'name'             => $size->post_title,
			// configurator.js keys the stronger pen-label dose tip off
			// this ("pen"), rather than the admin-editable title.
			'slug'             => $size->post_name,
			'print_width_mm'   => (float) get_post_meta( $size->ID, YeffoPrint_Commerce_Record_Meta::PRINT_WIDTH_MM, true ),
			'print_height_mm'  => (float) get_post_meta( $size->ID, YeffoPrint_Commerce_Record_Meta::PRINT_HEIGHT_MM, true ),
			'price_adjustment' => (float) get_post_meta( $size->ID, YeffoPrint_Commerce_Record_Meta::PRICE_ADJUSTMENT, true ),
			'fit_note'         => (string) get_post_meta( $size->ID, YeffoPrint_Commerce_Record_Meta::FIT_NOTE, true ),
			// 'circle' draws the size card and the label preview round.
			'shape'            => YeffoPrint_Commerce_Record_Meta::size_shape( $size->ID ),
			// 'box' = single-vial box sticker (draws svg_box).
			'layout'           => YeffoPrint_Commerce_Record_Meta::size_layout( $size->ID ),
		];
	}

	private function format_material( \WP_Post $material ): array {
		$hover_id = (int) get_post_meta( $material->ID, YeffoPrint_Commerce_Record_Meta::HOVER_IMAGE, true );

		return [
			'id'               => $material->ID,
			'name'             => $material->post_title,
			'description'      => wp_strip_all_tags( $material->post_content ),
			'swatch_url'       => get_the_post_thumbnail_url( $material, 'thumbnail' ) ?: null,
			'hover_image_url'  => $hover_id ? ( wp_get_attachment_image_url( $hover_id, 'thumbnail' ) ?: null ) : null,
			'price_adjustment' => (float) get_post_meta( $material->ID, YeffoPrint_Commerce_Record_Meta::PRICE_ADJUSTMENT, true ),
			'in_stock'         => (bool) get_post_meta( $material->ID, YeffoPrint_Commerce_Record_Meta::IN_STOCK, true ),
			// Label designer swatch (assets/js/label-pickers.js).
			'swatch_finish'    => YeffoPrint_Commerce_Record_Meta::swatch_finish( $material ),
			'thickness_mil'    => (float) get_post_meta( $material->ID, YeffoPrint_Commerce_Record_Meta::THICKNESS_MIL, true ),
		];
	}

	/** @return array<string, array>|null Size ID => SVG payload, or null when no size has its own file. */
	/** The drawing without its embedded fonts and pictures, which are most of its size. */
	private static function outline( ?array $payload, bool $strip ): ?array {
		if ( $payload && $strip ) {
			$payload['markup'] = preg_replace( [ '/@font-face\s*\{[^}]*\}/', '/data:image\/[a-z+]+;base64,[^"\')]*+/' ], [ '', 'data:,' ], $payload['markup'] ) ?? '';
		}
		return $payload;
	}

	private function size_svgs( int $template_id, array $field_schema, int $one_size = 0 ): ?array {
		$out = [];
		$ids = (array) get_post_meta( $template_id, YeffoPrint_Template_Meta::COMPATIBLE_SIZES, true );
		foreach ( YeffoPrint_Label_Svg::size_file_ids( $template_id, $ids ) as $size_id ) {
			$payload = YeffoPrint_Label_Svg::customer_payload( $template_id, $field_schema, YeffoPrint_Label_Svg::size_variant( $size_id ) );
			if ( $payload ) {
				$out[ (string) $size_id ] = self::outline( $payload, $one_size && $size_id !== $one_size );
			}
		}
		return $out ? $out : null;
	}
}
