<?php
/**
 * Catalog > Special designs (see woocommerce/class-vault-designs.php).
 *
 * - GET    /admin/vault-designs            designs, YeffoVault items, filaments
 * - POST   /admin/vault-designs            save one; no id = a new one
 * - DELETE /admin/vault-designs/{id}
 * - POST   /admin/vault-designs/{id}/up    earlier in the customer's list
 * - POST   /admin/vault-designs/photo      photo lids: on or off, and their price (class-vault-photo.php)
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Admin_Vault_Designs_Controller {

	private const NAMESPACE = 'yeffoprint-core/v1';

	public function __construct() {
		add_action( 'rest_api_init', [ $this, 'register_routes' ] );
	}

	public function register_routes(): void {
		$this->route( '', 'GET', static fn() => true );
		$this->route( '', 'POST', static fn( \WP_REST_Request $r ) => YeffoPrint_Vault_Designs::save( (array) $r->get_json_params() ) );
		$this->route( '/photo', 'POST', static fn( \WP_REST_Request $r ) => YeffoPrint_Vault_Photo::save( (array) $r->get_json_params() ) );
		$this->route( '/(?P<id>d\d+)', 'DELETE', static function ( \WP_REST_Request $r ) {
			YeffoPrint_Vault_Designs::delete( (string) $r['id'] );
			return true;
		} );
		$this->route( '/(?P<id>d\d+)/up', 'POST', static function ( \WP_REST_Request $r ) {
			YeffoPrint_Vault_Designs::move_up( (string) $r['id'] );
			return true;
		} );
	}

	/** Every action answers with the fresh screen (and the saved design's id), or its error. */
	private function route( string $path, string $method, callable $action ): void {
		register_rest_route( self::NAMESPACE, '/admin/vault-designs' . $path, [
			'methods'             => $method,
			'callback'            => static function ( \WP_REST_Request $request ) use ( $action ) {
				$result = $action( $request );
				return is_wp_error( $result ) ? $result : rest_ensure_response( array_merge( YeffoPrint_Vault_Designs::admin_payload(), [ 'saved' => is_string( $result ) ? $result : '' ] ) );
			},
			'permission_callback' => [ 'YeffoPrint_Rest_Security', 'admin_write' ],
		] );
	}
}
