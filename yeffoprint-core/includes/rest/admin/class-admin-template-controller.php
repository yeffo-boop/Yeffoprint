<?php
/**
 * Admin REST endpoint for the Templates screen (docs/ARCHITECTURE.md,
 * Phase 5) — `yp_template` itself is already reachable through WP
 * core's own `/wp/v2/yp_template` route (title, content, status,
 * featured_media, and the simple meta fields registered in
 * class-template-meta.php: featured/popularity/vial_mockup/badge/
 * preview_font are all `show_in_rest => true`). This controller only
 * covers the three fields that route can't reach at all:
 * compatible_sizes, compatible_materials (plain arrays, never
 * REST-registered — see class-template-meta.php's own docblock), and
 * field_schema (its own class, YeffoPrint_Field_Schema, with no meta
 * registration of its own either).
 *
 * The admin app's save flow for a Template is therefore always two
 * REST calls: one to core's own route for everything it already
 * covers, one here for the rest — same "reuse core wherever it
 * reaches, fill only the real gap" split the plan called for.
 *
 * The field-type/alignment/formatting/preview-behavior/badge label
 * maps are NOT repeated in this payload — unlike Pricing Rules'
 * `tier_types` (which only ever accompanies an existing rule), a new
 * Template's editor needs those maps before any post/id exists yet
 * (the drawer must render fully before the first Save creates the
 * post), so class-admin-app.php localizes them once for the whole app
 * instead — see YeffoPrint_Admin_App::enqueue_assets()'s `fieldSchema`
 * key.
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Admin_Template_Controller {

	private const NAMESPACE = 'yeffoprint-core/v1';

	public function __construct() {
		add_action( 'rest_api_init', [ $this, 'register_routes' ] );
	}

	public function register_routes(): void {
		register_rest_route( self::NAMESPACE, '/admin/template-svg/analyze', [
			'methods'             => \WP_REST_Server::CREATABLE,
			'callback'            => [ $this, 'analyze_svg' ],
			'permission_callback' => [ 'YeffoPrint_Rest_Security', 'admin_write' ],
		] );

		// A picture of a customer design, drawn by the admin app after a
		// save, for the Telegram bot to show (YeffoPrint_Customer_Template).
		register_rest_route( self::NAMESPACE, '/admin/template/(?P<id>\d+)/picture', [
			'methods'             => \WP_REST_Server::CREATABLE,
			'callback'            => [ $this, 'save_picture' ],
			'permission_callback' => [ 'YeffoPrint_Rest_Security', 'admin_write' ],
		] );

		register_rest_route( self::NAMESPACE, '/admin/template/(?P<id>\d+)', [
			[
				'methods'             => \WP_REST_Server::READABLE,
				'callback'            => [ $this, 'get_template' ],
				'permission_callback' => [ 'YeffoPrint_Rest_Security', 'admin_write' ],
			],
			[
				'methods'             => \WP_REST_Server::EDITABLE,
				'callback'            => [ $this, 'save_template' ],
				'permission_callback' => [ 'YeffoPrint_Rest_Security', 'admin_write' ],
			],
		] );
	}

	/**
	 * Reads an SVG the admin just picked, before it's saved — the
	 * drawer shows what was found (parts, slots, problems) and a
	 * preview, and a brand new Template has no id yet.
	 *
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function analyze_svg( \WP_REST_Request $request ) {
		$params = $request->get_json_params() ?: [];
		$result = YeffoPrint_Label_Svg::analyze( (string) ( $params['svg'] ?? '' ) );
		if ( is_wp_error( $result ) ) {
			return $result;
		}

		$fields = array_merge( YeffoPrint_Field_Schema::get( YeffoPrint_Field_Schema::get_default_preset_id() ?: 0 ), YeffoPrint_Label_Svg::own_fields( $result ) );
		$result['slot_fields'] = (object) array_filter( array_combine( $result['slots'], array_map( static function ( $slot ) use ( $fields ) {
			return YeffoPrint_Label_Svg::resolve_slot( $slot, $fields );
		}, $result['slots'] ) ?: [] ) ?: [] );

		return rest_ensure_response( $result );
	}

	/** @return \WP_REST_Response|\WP_Error */
	public function get_template( \WP_REST_Request $request ) {
		$post_id = $this->validate_template( (int) $request['id'] );
		if ( is_wp_error( $post_id ) ) {
			return $post_id;
		}

		return rest_ensure_response( $this->template_payload( $post_id ) );
	}

	/** @return \WP_REST_Response|\WP_Error */
	public function save_picture( \WP_REST_Request $request ) {
		$post_id = $this->validate_template( (int) $request['id'] );
		if ( is_wp_error( $post_id ) ) {
			return $post_id;
		}
		if ( ! YeffoPrint_Customer_Template::is_customer_design( $post_id ) ) {
			return new \WP_Error( 'yeffoprint_not_customer_design', __( 'Only customer designs keep a picture.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}
		$params = $request->get_json_params() ?: [];
		$saved  = YeffoPrint_Customer_Template::save_picture( $post_id, (string) ( $params['png'] ?? '' ) );
		if ( ! is_wp_error( $saved ) && class_exists( 'YeffoPrint_Design_Ready_Notice' ) ) {
			// The design-ready email waits for this picture (it shows it).
			YeffoPrint_Design_Ready_Notice::queue( $post_id );
		}
		return is_wp_error( $saved ) ? $saved : rest_ensure_response( [ 'saved' => true ] );
	}

	/** @return \WP_REST_Response|\WP_Error */
	public function save_template( \WP_REST_Request $request ) {
		$post_id = $this->validate_template( (int) $request['id'] );
		if ( is_wp_error( $post_id ) ) {
			return $post_id;
		}

		$params = $request->get_json_params() ?: [];

		// Checked before anything is written, so a bad pick saves nothing.
		$customer_id = absint( $params['customer_id'] ?? 0 );
		if ( $customer_id && ! get_userdata( $customer_id ) ) {
			return new \WP_Error( 'yeffoprint_customer_not_found', __( 'That customer account could not be found.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}

		$compatible_sizes = is_array( $params['compatible_sizes'] ?? null )
			? array_map( 'absint', $params['compatible_sizes'] )
			: [];
		$compatible_materials = is_array( $params['compatible_materials'] ?? null )
			? array_map( 'absint', $params['compatible_materials'] )
			: [];

		update_post_meta( $post_id, YeffoPrint_Template_Meta::COMPATIBLE_SIZES, $compatible_sizes );
		update_post_meta( $post_id, YeffoPrint_Template_Meta::COMPATIBLE_MATERIALS, $compatible_materials );

		// Skipped, not just overridden on the next read, whenever a shared
		// default preset is active for this Template — the admin app's own
		// editor already renders read-only in that case (views/templates.js),
		// but a stale tab or a direct API call could still submit a
		// field_schema here; writing it would silently drift from what's
		// actually shown/used everywhere else, for no benefit.
		if ( ! YeffoPrint_Field_Schema::is_shared_for_template( $post_id ) ) {
			YeffoPrint_Field_Schema::update( $post_id, is_array( $params['field_schema'] ?? null ) ? $params['field_schema'] : [] );
		}

		// SVG template file: a string replaces it, null/"" removes it.
		// Only when sent, so an older admin tab never wipes it.
		if ( array_key_exists( 'svg', $params ) ) {
			if ( is_string( $params['svg'] ) && '' !== trim( $params['svg'] ) ) {
				$saved = YeffoPrint_Label_Svg::save( $post_id, $params['svg'] );
				if ( is_wp_error( $saved ) ) {
					return $saved;
				}
			} else {
				YeffoPrint_Label_Svg::remove( $post_id );
			}
		}
		// Tall vial-box copy, same rules.
		if ( array_key_exists( 'svg_box', $params ) ) {
			if ( is_string( $params['svg_box'] ) && '' !== trim( $params['svg_box'] ) ) {
				$saved = YeffoPrint_Label_Svg::save( $post_id, $params['svg_box'], 'box' );
				if ( is_wp_error( $saved ) ) {
					return $saved;
				}
			} else {
				YeffoPrint_Label_Svg::remove( $post_id, 'box' );
			}
		}
		// Square/tall copy for jar, dropper and bag sizes, same rules.
		if ( array_key_exists( 'svg_tall', $params ) ) {
			if ( is_string( $params['svg_tall'] ) && '' !== trim( $params['svg_tall'] ) ) {
				$saved = YeffoPrint_Label_Svg::save( $post_id, $params['svg_tall'], 'tall' );
				if ( is_wp_error( $saved ) ) {
					return $saved;
				}
			} else {
				YeffoPrint_Label_Svg::remove( $post_id, 'tall' );
			}
		}
		// One Size's own file: { sizeId: markup } sets it, { sizeId: null/"" } removes it.
		if ( isset( $params['svg_sizes'] ) && is_array( $params['svg_sizes'] ) ) {
			foreach ( $params['svg_sizes'] as $size_id => $raw ) {
				$size_id = absint( $size_id );
				if ( ! $size_id ) {
					continue;
				}
				$variant = YeffoPrint_Label_Svg::size_variant( $size_id );
				if ( is_string( $raw ) && '' !== trim( $raw ) ) {
					$saved = YeffoPrint_Label_Svg::save( $post_id, $raw, $variant );
					if ( is_wp_error( $saved ) ) {
						return $saved;
					}
				} else {
					YeffoPrint_Label_Svg::remove( $post_id, $variant );
				}
			}
		}
		if ( array_key_exists( 'svg_colorways', $params ) ) {
			YeffoPrint_Label_Svg::update_colorways( $post_id, $params['svg_colorways'] );
		}

		// Customer design owner: a user ID, or 0 for a normal shop template.
		// Only when sent, so an older admin tab never clears it.
		if ( array_key_exists( 'customer_id', $params ) ) {
			YeffoPrint_Customer_Template::set_owner( $post_id, $customer_id );
		}
		// Other accounts that see and order it too (owner excluded). Only when sent.
		if ( array_key_exists( 'shared_with', $params ) ) {
			YeffoPrint_Customer_Template::set_shared_with( $post_id, is_array( $params['shared_with'] ) && YeffoPrint_Customer_Template::owner( $post_id ) ? $params['shared_with'] : [] );
		}
		// The name the customer orders it by ("the Peptydes label"), for the
		// Telegram / email order reader.
		if ( array_key_exists( 'design_name', $params ) ) {
			YeffoPrint_Customer_Template::set_order_name( $post_id, is_string( $params['design_name'] ) ? $params['design_name'] : '' );
		}

		// Only when sent, so an older admin tab without the Color choices
		// editor never wipes them.
		if ( array_key_exists( 'color_choices', $params ) ) {
			YeffoPrint_Label_Color_Meta::update_choices( $post_id, $params['color_choices'] );
		}

		return rest_ensure_response( $this->template_payload( $post_id ) );
	}

	/** @return array<string, array> */
	private function size_svg_payloads( int $post_id ): array {
		$out = [];
		$ids = array_map( 'absint', (array) get_post_meta( $post_id, YeffoPrint_Template_Meta::COMPATIBLE_SIZES, true ) );
		// Also any stored for a size no longer ticked, so it can be removed.
		foreach ( array_keys( (array) get_post_meta( $post_id ) ) as $key ) {
			if ( 0 === strpos( (string) $key, YeffoPrint_Label_Svg::META_SIZE_PREFIX ) ) {
				$ids[] = (int) substr( (string) $key, strlen( YeffoPrint_Label_Svg::META_SIZE_PREFIX ) );
			}
		}
		foreach ( YeffoPrint_Label_Svg::size_file_ids( $post_id, array_unique( $ids ) ) as $size_id ) {
			$out[ (string) $size_id ] = $this->svg_payload( $post_id, YeffoPrint_Label_Svg::size_variant( $size_id ) );
		}
		return $out;
	}

	/** @return int|\WP_Error Post ID on success. */
	private function validate_template( int $post_id ) {
		if ( ! $post_id || 'yp_template' !== get_post_type( $post_id ) ) {
			return new \WP_Error(
				'yeffoprint_template_not_found',
				__( 'That template could not be found.', 'yeffoprint-core' ),
				[ 'status' => 404 ]
			);
		}

		return $post_id;
	}

	private function template_payload( int $post_id ): array {
		return [
			'compatible_sizes'     => array_map( 'absint', (array) get_post_meta( $post_id, YeffoPrint_Template_Meta::COMPATIBLE_SIZES, true ) ),
			'compatible_materials' => array_map( 'absint', (array) get_post_meta( $post_id, YeffoPrint_Template_Meta::COMPATIBLE_MATERIALS, true ) ),
			'field_schema'         => YeffoPrint_Field_Schema::get( $post_id ),
			'color_choices'        => array_map( static function ( array $choice ) {
				$choice['layer_url'] = $choice['layer_id'] ? (string) wp_get_attachment_image_url( $choice['layer_id'], 'medium' ) : '';
				return $choice;
			}, YeffoPrint_Label_Color_Meta::get_choices( $post_id ) ),
			// The stored (already cleaned) file, or null.
			'svg'                  => $this->svg_payload( $post_id ),
			'svg_box'              => $this->svg_payload( $post_id, 'box' ),
			'svg_tall'             => $this->svg_payload( $post_id, 'tall' ),
			// Size ID => that size's own file (only sizes that have one).
			'svg_sizes'            => $this->size_svg_payloads( $post_id ),
			'svg_colorways'        => YeffoPrint_Label_Svg::get_colorways( $post_id ),
			// Customer design: who it belongs to ({id,name,email}) or null.
			'customer'             => YeffoPrint_Customer_Template::owner_summary( $post_id ),
			'shared_with'          => YeffoPrint_Customer_Template::shared_summaries( $post_id ),
			'short_url'            => YeffoPrint_Customer_Template::short_url( $post_id ),
			'design_name'          => YeffoPrint_Customer_Template::order_name( $post_id ),
			'has_design_picture'   => '' !== YeffoPrint_Customer_Template::picture_path( $post_id ),
			'my_designs_url'       => function_exists( 'wc_get_account_endpoint_url' ) ? wc_get_account_endpoint_url( 'my-designs' ) : home_url( '/my-account/my-designs/' ),
		];
	}

	private function svg_payload( int $post_id, string $variant = '' ): ?array {
		$svg = YeffoPrint_Label_Svg::get( $post_id, $variant );
		if ( ! $svg ) {
			return null;
		}
		$fields = array_merge( YeffoPrint_Field_Schema::get( $post_id ), YeffoPrint_Label_Svg::own_fields( $svg ) );
		$svg['slot_fields'] = (object) array_filter( array_combine( $svg['slots'], array_map( static function ( $slot ) use ( $fields ) {
			return YeffoPrint_Label_Svg::resolve_slot( $slot, $fields );
		}, $svg['slots'] ) ?: [] ) ?: [] );
		$svg['warnings'] = [];
		return $svg;
	}
}
