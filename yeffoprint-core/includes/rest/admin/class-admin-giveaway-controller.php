<?php
/**
 * Customers > Giveaway (see giveaway/class-giveaway.php).
 *
 * - GET  /admin/giveaway                 settings, weeks, draws, latest entries
 * - POST /admin/giveaway                 save { open, coupon, rounds }
 * - POST /admin/giveaway/draw            { round }
 * - POST /admin/giveaway/winner          { round, action: email|claimed|pass }
 * - POST /admin/giveaway/entries/{id}    { removed }
 * - GET  /admin/giveaway/export          every confirmed entry
 * - POST /admin/giveaway/clear           delete all entries and draws
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Admin_Giveaway_Controller {

	private const NAMESPACE = 'yeffoprint-core/v1';

	public function __construct() {
		add_action( 'rest_api_init', [ $this, 'register_routes' ] );
	}

	public function register_routes(): void {
		$this->route( '', 'GET', static fn() => true );
		$this->route( '', 'POST', static fn( \WP_REST_Request $r ) => YeffoPrint_Giveaway::save_settings( (array) $r->get_json_params() ) );
		$this->route( '/draw', 'POST', static fn( \WP_REST_Request $r ) => YeffoPrint_Giveaway::draw( (int) $r['round'] ) );
		$this->route( '/winner', 'POST', static fn( \WP_REST_Request $r ) => YeffoPrint_Giveaway::update_winner( (int) $r['round'], sanitize_key( (string) $r['action'] ) ) );
		$this->route( '/clear', 'POST', static fn() => YeffoPrint_Giveaway::clear() );
		$this->route( '/entries/(?P<id>\d+)', 'POST', static function ( \WP_REST_Request $r ) {
			YeffoPrint_Giveaway::set_removed( (int) $r['id'], rest_sanitize_boolean( $r['removed'] ) );
			return true;
		} );
		register_rest_route( self::NAMESPACE, '/admin/giveaway/export', [
			'methods'             => 'GET',
			'callback'            => static fn() => rest_ensure_response( YeffoPrint_Giveaway::export() ),
			'permission_callback' => [ 'YeffoPrint_Rest_Security', 'admin_write' ],
		] );
	}

	/** Every action answers with the fresh screen, or its error. */
	private function route( string $path, string $method, callable $action ): void {
		register_rest_route( self::NAMESPACE, '/admin/giveaway' . $path, [
			'methods'             => $method,
			'callback'            => static function ( \WP_REST_Request $request ) use ( $action ) {
				$result = $action( $request );
				return is_wp_error( $result ) ? $result : rest_ensure_response( YeffoPrint_Giveaway::admin_payload() );
			},
			'permission_callback' => [ 'YeffoPrint_Rest_Security', 'admin_write' ],
		] );
	}
}
