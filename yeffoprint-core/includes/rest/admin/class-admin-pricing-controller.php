<?php
/**
 * Admin REST endpoint for the Pricing Rules screen (docs/ARCHITECTURE.md,
 * Phase 4) — the first genuinely new admin REST surface this dashboard
 * has needed. `yp_pricing_rule` has no REST-registered meta at all
 * (base price, design fee, and every tier/adjustment map are plain
 * `get_post_meta()`/JSON-encoded arrays — see YeffoPrint_Pricing_Rule
 * and YeffoPrint_Sticker_Pricing's own docblocks for why), so there
 * was nothing for WP core's own `/wp/v2/yp_pricing_rule` route to
 * expose even if it were reachable.
 *
 * This controller is a thin wrapper, not a reimplementation: `save()`
 * here calls the exact same `YeffoPrint_Pricing_Rule::save()`/
 * `YeffoPrint_Sticker_Pricing::save()` the classic editor's own
 * `save_post_yp_pricing_rule` hook calls (class-pricing-rule-editor.php)
 * — same validation, same "highest matching tier wins" resolution,
 * same single-active-record model — just reached over REST instead of
 * a form POST.
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Admin_Pricing_Controller {

	private const NAMESPACE = 'yeffoprint-core/v1';

	public function __construct() {
		add_action( 'rest_api_init', [ $this, 'register_routes' ] );
	}

	public function register_routes(): void {
		register_rest_route( self::NAMESPACE, '/admin/pricing-rule', [
			[
				'methods'             => \WP_REST_Server::READABLE,
				'callback'            => [ $this, 'get_rule' ],
				'permission_callback' => [ 'YeffoPrint_Rest_Security', 'admin_write' ],
			],
			[
				'methods'             => \WP_REST_Server::EDITABLE,
				'callback'            => [ $this, 'save_rule' ],
				'permission_callback' => [ 'YeffoPrint_Rest_Security', 'admin_write' ],
			],
		] );
	}

	public function get_rule(): \WP_REST_Response {
		return rest_ensure_response( $this->rule_payload() );
	}

	/** @return \WP_REST_Response|\WP_Error */
	public function save_rule( \WP_REST_Request $request ) {
		$rule_id = YeffoPrint_Pricing_Rule::get_active_rule_id();

		if ( ! $rule_id ) {
			return new \WP_Error(
				'yeffoprint_pricing_rule_unavailable',
				__( 'Could not load the active pricing rule.', 'yeffoprint-core' ),
				[ 'status' => 500 ]
			);
		}

		$params = $request->get_json_params() ?: [];

		YeffoPrint_Pricing_Rule::save(
			$rule_id,
			(float) ( $params['base_unit_price'] ?? 0 ),
			(float) ( $params['custom_design_fee'] ?? 0 ),
			is_array( $params['tiers'] ?? null ) ? $params['tiers'] : []
		);

		$sticker = is_array( $params['sticker'] ?? null ) ? $params['sticker'] : [];

		YeffoPrint_Sticker_Pricing::save(
			$rule_id,
			(float) ( $sticker['custom_rate_per_sq_in'] ?? 0 ),
			is_array( $sticker['type_adjustments'] ?? null ) ? $sticker['type_adjustments'] : [],
			is_array( $sticker['shape_adjustments'] ?? null ) ? $sticker['shape_adjustments'] : [],
			is_array( $sticker['tiers'] ?? null ) ? $sticker['tiers'] : []
		);

		if ( isset( $sticker['custom_base_per_sticker'] ) ) {
			YeffoPrint_Sticker_Pricing::save_custom_size_settings(
				$rule_id,
				(float) $sticker['custom_base_per_sticker'],
				(float) ( $sticker['custom_rate_per_sq_in'] ?? 0 ),
				(float) ( $sticker['custom_min_area_sq_in'] ?? 0 ),
				(int) ( $sticker['min_quantity'] ?? 1 )
			);
		}

		if ( isset( $sticker['white_ink'] ) ) {
			update_option( YeffoPrint_Sticker_Design::WHITE_INK_OPTION, rest_sanitize_boolean( $sticker['white_ink'] ) ? 1 : 0 );
		}

		// Sticker sheet multiplier + sizes (this block used to sit in
		// get_rule(), where $sticker never existed, so sheet settings
		// never saved).
		if ( isset( $sticker['sheet_multiplier'] ) ) {
			YeffoPrint_Sticker_Pricing::save_sheet_settings(
				$rule_id,
				(float) $sticker['sheet_multiplier'],
				is_array( $sticker['sheet_sizes'] ?? null ) ? $sticker['sheet_sizes'] : []
			);
		}

		if ( isset( $params['food_labels']['statement_discount'] ) && class_exists( 'YeffoPrint_Food_Labels' ) ) {
			YeffoPrint_Food_Labels::save_statement_discount( $params['food_labels']['statement_discount'] );
		}

		if ( isset( $params['car_decals'] ) && is_array( $params['car_decals'] ) && class_exists( 'YeffoPrint_Car_Decals' ) ) {
			YeffoPrint_Car_Decals::save_settings( $params['car_decals'] );
		}

		if ( isset( $params['window_decals'] ) && is_array( $params['window_decals'] ) && class_exists( 'YeffoPrint_Window_Decals' ) ) {
			YeffoPrint_Window_Decals::save_settings( $params['window_decals'] );
		}

		if ( isset( $params['brand_bundles'] ) && is_array( $params['brand_bundles'] ) && class_exists( 'YeffoPrint_Brand_Bundles' ) ) {
			YeffoPrint_Brand_Bundles::save_settings( $params['brand_bundles'] );
		}

		if ( isset( $params['phone_skins'] ) && is_array( $params['phone_skins'] ) && class_exists( 'YeffoPrint_Phone_Skins' ) ) {
			YeffoPrint_Phone_Skins::save_settings( $params['phone_skins'] );
		}

		if ( isset( $params['card_skins'] ) && is_array( $params['card_skins'] ) && class_exists( 'YeffoPrint_Card_Skins' ) ) {
			YeffoPrint_Card_Skins::save_settings( $params['card_skins'] );
		}

		if ( isset( $params['pen_wraps'] ) && is_array( $params['pen_wraps'] ) && class_exists( 'YeffoPrint_Pen_Wraps' ) ) {
			YeffoPrint_Pen_Wraps::save_settings( $params['pen_wraps'] );
		}

		if ( isset( $params['sticker_packs'] ) && class_exists( 'YeffoPrint_Sticker_Packs' ) ) {
			YeffoPrint_Sticker_Packs::save_prices( $params['sticker_packs'] );
		}

		return rest_ensure_response( $this->rule_payload() );
	}

	/**
	 * `tier_types`/`sticker.types`/`sticker.shapes` ride along on every
	 * response so the client never hardcodes its own copy of those
	 * label maps — one source of truth (YeffoPrint_Pricing_Rule::TIER_TYPES,
	 * YeffoPrint_Sticker_Pricing::TYPES/SHAPES) either way.
	 */
	private function rule_payload(): array {
		return [
			'base_unit_price'   => YeffoPrint_Pricing_Rule::get_base_unit_price(),
			'custom_design_fee' => YeffoPrint_Pricing_Rule::get_custom_design_fee(),
			'tiers'             => YeffoPrint_Pricing_Rule::get_tiers(),
			'tier_types'        => YeffoPrint_Pricing_Rule::TIER_TYPES,
			'rule_version'      => YeffoPrint_Pricing_Rule::get_version(),
			'sticker'           => array_merge( YeffoPrint_Sticker_Pricing::custom_size_settings(), [
				'type_adjustments'      => YeffoPrint_Sticker_Pricing::get_type_adjustments(),
				'shape_adjustments'     => YeffoPrint_Sticker_Pricing::get_shape_adjustments(),
				'tiers'                 => YeffoPrint_Sticker_Pricing::get_tiers(),
				'types'                 => YeffoPrint_Sticker_Pricing::TYPES,
				'shapes'                => YeffoPrint_Sticker_Pricing::SHAPES,
				'white_ink'             => YeffoPrint_Sticker_Design::white_ink(),
			] ),
			'sticker_packs'     => class_exists( 'YeffoPrint_Sticker_Packs' ) ? YeffoPrint_Sticker_Packs::admin_prices() : null,
			'car_decals'        => class_exists( 'YeffoPrint_Car_Decals' ) ? array_merge( YeffoPrint_Car_Decals::settings(), [
				'page_url'         => ( $decal_page = get_page_by_path( 'car-decals' ) ) ? (string) get_permalink( $decal_page ) : '',
				'page_status'      => $decal_page ? $decal_page->post_status : '',
				'lettering_ready'  => (bool) YeffoPrint_Car_Decals::lettering_material_id(),
				'printed_materials' => count( YeffoPrint_Car_Decals::printed_materials() ),
			] ) : null,
			'window_decals'     => class_exists( 'YeffoPrint_Window_Decals' ) ? array_merge( YeffoPrint_Window_Decals::settings(), [
				'page_url' => ( $window_page = get_page_by_path( YeffoPrint_Window_Decals::PAGE_SLUG ) ) ? (string) get_permalink( $window_page ) : '',
			] ) : null,
			'brand_bundles'     => class_exists( 'YeffoPrint_Brand_Bundles' ) ? array_merge( YeffoPrint_Brand_Bundles::settings(), [
				'page_url' => ( $bundle_page = get_page_by_path( YeffoPrint_Brand_Bundles::PAGE_SLUG ) ) ? (string) get_permalink( $bundle_page ) : '',
				'pieces'   => count( YeffoPrint_Brand_Bundles::PIECES ),
			] ) : null,
			'phone_skins'       => class_exists( 'YeffoPrint_Phone_Skins' ) ? array_merge( YeffoPrint_Phone_Skins::settings(), [
				'page_url'   => ( $skin_page = get_page_by_path( YeffoPrint_Phone_Skins::PAGE_SLUG ) ) ? (string) get_permalink( $skin_page ) : '',
				'materials'  => count( YeffoPrint_Phone_Skins::materials() ),
				'all_models' => array_map( static function ( $m ) { return $m['name']; }, YeffoPrint_Phone_Skins::all_models() ),
			] ) : null,
			'card_skins'        => class_exists( 'YeffoPrint_Card_Skins' ) ? array_merge( YeffoPrint_Card_Skins::settings(), [
				'page_url' => ( $card_page = get_page_by_path( YeffoPrint_Card_Skins::PAGE_SLUG ) ) ? (string) get_permalink( $card_page ) : '',
			] ) : null,
			'pen_wraps'         => class_exists( 'YeffoPrint_Pen_Wraps' ) ? array_merge( YeffoPrint_Pen_Wraps::settings(), [
				'page_url'  => ( $wrap_page = get_page_by_path( YeffoPrint_Pen_Wraps::PAGE_SLUG ) ) ? (string) get_permalink( $wrap_page ) : '',
				'templates' => count( YeffoPrint_Pen_Wraps::gallery_templates() ),
				'sizes'     => count( YeffoPrint_Pen_Wraps::sizes() ),
			] ) : null,
			'food_labels'       => class_exists( 'YeffoPrint_Food_Labels' ) ? [
				'statement_discount' => YeffoPrint_Food_Labels::statement_discount(),
				'tiers'              => YeffoPrint_Food_Labels::TIERS,
			] : null,
		];
	}
}
