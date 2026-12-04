<?php
/**
 * Which commit the live site is running. Direct request: "What do you do
 * to see if the new code is live?" … "let's do that" (a public page that
 * says which version is running). The server deploys by `git reset --hard
 * origin/Prod` in a clone that the plugin folder is symlinked into
 * (deploy/pull-and-deploy.sh, docs/deploy-setup.md), so the clone's own
 * .git says exactly what's live.
 *
 * GET /wp-json/yeffoprint-core/v1/version →
 *   { "commit": "aac36a1", "deployed": "2026-12-03T16:45:10-08:00", "plugin": "0.9.25" }
 *
 * Public on purpose so it can be checked from anywhere: a short commit id
 * and a time say nothing about the code itself (the repo is private).
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Version_Controller {

	private const NAMESPACE = 'yeffoprint-core/v1';

	public function __construct() {
		add_action( 'rest_api_init', [ $this, 'register_routes' ] );
	}

	public function register_routes(): void {
		register_rest_route( self::NAMESPACE, '/version', [
			'methods'             => \WP_REST_Server::READABLE,
			'callback'            => [ $this, 'version' ],
			'permission_callback' => '__return_true',
		] );
	}

	public function version(): \WP_REST_Response {
		[ $commit, $changed ] = self::head();

		$response = rest_ensure_response( [
			'commit'   => '' !== $commit ? substr( $commit, 0, 7 ) : null,
			// When the clone's branch last moved, i.e. when the newest deploy landed.
			'deployed' => $changed ? wp_date( 'c', $changed ) : null,
			'plugin'   => YEFFOPRINT_CORE_VERSION,
		] );
		$response->header( 'Cache-Control', 'no-store, max-age=0' );
		return $response;
	}

	/** @return array{0:string, 1:int} the full commit id and when its ref file last changed (0 if unknown). */
	private static function head(): array {
		$root = realpath( YEFFOPRINT_CORE_PATH . '..' );
		$git  = $root ? $root . '/.git' : '';
		if ( '' === $git || ! is_readable( $git . '/HEAD' ) ) {
			return [ '', 0 ];
		}

		$head = trim( (string) file_get_contents( $git . '/HEAD' ) ); // phpcs:ignore WordPress.WP.AlternativeFunctions.file_get_contents_file_get_contents
		if ( 0 !== strpos( $head, 'ref: ' ) ) {
			return [ self::sha( $head ), (int) @filemtime( $git . '/HEAD' ) ]; // Detached HEAD holds the commit itself.
		}

		$ref  = substr( $head, 5 );
		$file = $git . '/' . $ref;
		if ( preg_match( '#^refs/[A-Za-z0-9._/-]+$#', $ref ) && is_readable( $file ) ) {
			return [ self::sha( (string) file_get_contents( $file ) ), (int) @filemtime( $file ) ]; // phpcs:ignore WordPress.WP.AlternativeFunctions.file_get_contents_file_get_contents
		}

		// Ref only in packed-refs (right after a fresh clone or `git gc`).
		$packed = $git . '/packed-refs';
		if ( is_readable( $packed ) ) {
			foreach ( (array) file( $packed, FILE_IGNORE_NEW_LINES ) as $line ) {
				$parts = explode( ' ', (string) $line, 2 );
				if ( 2 === count( $parts ) && $parts[1] === $ref ) {
					return [ self::sha( $parts[0] ), (int) @filemtime( $packed ) ];
				}
			}
		}
		return [ '', 0 ];
	}

	private static function sha( string $value ): string {
		$value = strtolower( trim( $value ) );
		return preg_match( '/^[0-9a-f]{40}$/', $value ) ? $value : '';
	}
}
