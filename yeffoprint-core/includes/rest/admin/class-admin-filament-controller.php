<?php
/**
 * Print floor > Filament (includes/filament/). GET admin/filament is the whole
 * tracker; POST admin/filament/{action} does one thing and answers with the
 * fresh tracker, plus what the action itself returned as `result`. `jobs=1`
 * adds every 3D print to make (YeffoPrint_Print_Jobs), for the 3D prints screen.
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Admin_Filament_Controller {

	private const NAMESPACE = 'yeffoprint-core/v1';

	public function __construct() {
		add_action( 'rest_api_init', [ $this, 'register_routes' ] );
	}

	public function register_routes(): void {
		$this->route( '', 'GET', static fn() => null );
		foreach ( $this->actions() as $name => $action ) {
			$this->route( '/' . $name, 'POST', $action );
		}
		register_rest_route( self::NAMESPACE, '/admin/filament/spool/(?P<id>\d+)', [
			'methods'             => 'GET',
			'callback'            => static fn( \WP_REST_Request $r ) => rest_ensure_response( [ 'log' => YeffoPrint_Filament_Stock::log( 50, (int) $r['id'] ) ] ),
			'permission_callback' => [ 'YeffoPrint_Rest_Security', 'admin_write' ],
		] );
		register_rest_route( self::NAMESPACE, '/admin/filament/estimate/(?P<id>\d+)', [
			'methods'             => 'GET',
			'callback'            => static fn( \WP_REST_Request $r ) => rest_ensure_response( YeffoPrint_Print_Estimate::estimate( (int) $r['id'], (array) $r['picks'] ) ),
			'permission_callback' => [ 'YeffoPrint_Rest_Security', 'admin_write' ],
		] );
	}

	/** @return array<string, callable> */
	private function actions(): array {
		$stock  = 'YeffoPrint_Filament_Stock';
		$orders = 'YeffoPrint_Filament_Orders';
		$id     = static fn( array $in, string $key = 'id' ): int => absint( $in[ $key ] ?? 0 );
		$text   = static fn( array $in, string $key ): string => is_scalar( $in[ $key ] ?? null ) ? sanitize_text_field( (string) $in[ $key ] ) : '';
		return [
			'save'         => static fn( array $in ) => $stock::save( $in ),
			'weigh'        => static fn( array $in ) => $stock::weigh( $id( $in ), $in ),
			'empty'        => static fn( array $in ) => $stock::mark_empty( $id( $in ) ),
			'remove'       => static fn( array $in ) => $stock::remove( $id( $in ) ),
			'place'        => static fn( array $in ) => $stock::place( $id( $in ), $text( $in, 'place' ) ),
			'dried'        => static fn( array $in ) => $stock::dried( $id( $in ) ),
			'load'         => static fn( array $in ) => $stock::load( $id( $in ), $text( $in, 'slot' ) ),
			'slot-skip'    => static fn( array $in ) => YeffoPrint_Filament_Trays::skip( $text( $in, 'slot' ) ),
			'is-new'       => static fn( array $in ) => YeffoPrint_Filament_Trays::full_answered( $id( $in ) ),
			'forget-chip'  => static fn( array $in ) => $stock::set_chip( $id( $in ), '' ),
			'undo-load'    => static fn( array $in ) => $stock::undo_load( $in ),
			'wait-slot'    => static fn( array $in ) => $stock::wait_for_slot( $id( $in ) ),
			'tap'          => static fn( array $in ) => $stock::tap( $text( $in, 'code' ) ),
			'codes'        => static fn( array $in ) => $stock::new_codes( $id( $in, 'count' ) ),
			'assign'       => static fn( array $in ) => $stock::assign( $id( $in ), $id( $in, 'spool' ), ! empty( $in['remember'] ) ),
			'settings'     => static fn( array $in ) => (bool) $stock::save_settings( array_diff_key( $in, [ 'slot_names' => 1 ] ) ) && self::changed(),
			'key'          => static fn() => $stock::new_key(),
			'filament'     => static fn( array $in ) => $orders::save_filament( $id( $in ), $in ),
			'ordered'      => static fn( array $in ) => $orders::set_on_order( $id( $in ), $id( $in, 'qty' ) ),
			'printed'      => static fn( array $in ) => $orders::mark_printed( $id( $in, 'order' ), $id( $in, 'item' ), ! empty( $in['take'] ) ),
			'undo-printed' => static fn( array $in ) => $orders::undo_printed( $id( $in, 'order' ), $id( $in, 'item' ) ),
			'start'        => static fn( array $in ) => YeffoPrint_Print_Jobs::start( $id( $in, 'order' ), $id( $in, 'item' ), ! empty( $in['on'] ) ),
			'remake-printed' => static fn( array $in ) => self::remake_printed( $id( $in, 'order' ), $text( $in, 'remake' ) ),
			'part-grams'   => static fn( array $in ) => $orders::save_part_grams( $id( $in ), $text( $in, 'size' ), (array) ( $in['parts'] ?? [] ) ),
			'grams-scale'  => static fn( array $in ) => YeffoPrint_Print_Estimate::save_scale( $id( $in ), (array) ( $in['picks'] ?? [] ), $in['total'] ?? '' ),
		];
	}

	/** @return true|\WP_Error */
	private static function remake_printed( int $order_id, string $remake ) {
		$order = wc_get_order( $order_id );
		$done  = $order instanceof \WC_Order ? YeffoPrint_Order_Remakes::set_status( $order, $remake, 'ready' ) : null;
		return is_wp_error( $done ) || $done ? ( is_wp_error( $done ) ? $done : true ) : new \WP_Error( 'yeffoprint_filament', __( 'That order was not found.', 'yeffoprint-core' ), [ 'status' => 404 ] );
	}

	private static function changed(): bool {
		YeffoPrint_Filament_Orders::changed();
		return true;
	}

	private function route( string $path, string $method, callable $action ): void {
		register_rest_route( self::NAMESPACE, '/admin/filament' . $path, [
			'methods'             => $method,
			'callback'            => static function ( \WP_REST_Request $request ) use ( $action, $method ) {
				$result = $action( 'POST' === $method ? (array) $request->get_json_params() : [] );
				if ( is_wp_error( $result ) ) {
					return $result;
				}
				// Waits first, so the answer already shows them.
				YeffoPrint_Filament_Orders::flush();
				$response = rest_ensure_response( self::payload() + [ 'result' => $result ] + ( $request['jobs'] ? [ 'jobs' => YeffoPrint_Print_Jobs::all() ] : [] ) );
				$response->header( 'Cache-Control', 'no-store' );
				return $response;
			},
			'permission_callback' => [ 'YeffoPrint_Rest_Security', 'admin_write' ],
		] );
	}

	private static function payload(): array {
		$to_print = YeffoPrint_Filament_Orders::to_print();
		$live     = YeffoPrint_Filament_Stock::live();
		$printers = [];
		foreach ( YeffoPrint_Filament_Stock::PRINTERS as $id => $printer ) {
			$now        = $live[ $id ] ?? [];
			$printers[] = [
				'id'       => $id,
				'name'     => $printer['name'],
				'slots'    => $printer['slots'],
				'ams'      => $printer['ams'],
				'sensor'   => YeffoPrint_Filament_Stock::settings()['sensors'][ $id ] ?? '',
				'trays'    => YeffoPrint_Filament_Trays::reported( $id ),
				'seen'     => empty( $now['seen'] ) ? '' : gmdate( 'c', (int) $now['seen'] ),
				'status'   => (string) ( $now['status'] ?? '' ),
				'job'      => ! empty( $now['job'] ) ? (string) $now['name'] : '',
				'busy'     => ! empty( $now['job'] ),
				'progress' => (float) ( $now['progress'] ?? 0 ),
				'grams'    => round( array_sum( (array) ( $now['slots'] ?? [] ) ), 1 ),
			];
		}
		return [
			'settings'  => array_diff_key( YeffoPrint_Filament_Stock::settings(), [ 'slot_names' => 1, 'sensors' => 1 ] ),
			'alerts'    => array_map( static fn( array $a ): string => $a[0], YeffoPrint_Filament_Stock::ALERTS ),
			'printers'  => $printers,
			'connected' => YeffoPrint_Filament_Stock::connected(),
			'has_key'   => (bool) get_option( YeffoPrint_Filament_Stock::KEY_OPTION ),
			'filaments' => array_values( YeffoPrint_Filament_Orders::overview( $to_print ) ),
			'spools'    => YeffoPrint_Filament_Stock::spools(),
			'to_print'  => array_map( static fn( array $r ): array => array_merge( $r, [ 'needs' => (object) $r['needs'] ] ), $to_print ),
			'unknown'   => YeffoPrint_Filament_Stock::unknown(),
			'asks'      => YeffoPrint_Filament_Trays::asks(),
			'full_asks' => YeffoPrint_Filament_Trays::full_asks(),
			'log'       => YeffoPrint_Filament_Stock::log( 30 ),
			'prints'    => self::prints( array_column( $to_print, 'print_id' ) ),
			'sticker'   => home_url( '/f/' ),
			'endpoint'  => rest_url( self::NAMESPACE . '/filament/printer' ),
		];
	}

	/**
	 * Every 3D print on sale. Fixed sizes list their grams per part; the ones
	 * customers put together themselves carry the options to try instead
	 * (YeffoPrint_Print_Estimate). One off the shop shows only while a paid
	 * order still needs it.
	 */
	private static function prints( array $needed ): array {
		$out = [];
		foreach ( get_posts( [ 'post_type' => 'yp_print', 'post_status' => [ 'publish', 'draft' ], 'posts_per_page' => -1, 'orderby' => 'menu_order title', 'order' => 'ASC' ] ) as $post ) {
			$slots = YeffoPrint_Print_Meta::get_slots( $post->ID );
			$row   = [ 'id' => $post->ID, 'title' => $post->post_title, 'active' => 'publish' === $post->post_status ];
			if ( ! $slots || ( ! $row['active'] && ! in_array( $post->ID, $needed, true ) ) ) {
				continue;
			}
			$fields = YeffoPrint_Print_Estimate::fields( $post->ID );
			if ( $fields ) {
				$out[] = $row + [
					'fields'   => $fields,
					'estimate' => YeffoPrint_Print_Estimate::estimate( $post->ID, array_column( $fields, 'value', 'key' ) ),
				];
				continue;
			}
			$typed = YeffoPrint_Filament_Orders::saved_grams( $post->ID );
			$sizes = [];
			foreach ( YeffoPrint_Print_Meta::get_sizes( $post->ID ) ?: [ '*' ] as $size ) {
				$grams   = YeffoPrint_Filament_Orders::part_grams( $post->ID, '*' === $size ? '' : $size, $slots );
				$sizes[] = [
					'name'  => $size,
					'parts' => array_map( static fn( string $name ): array => [ 'name' => $name, 'grams' => $grams[ $name ], 'typed' => isset( $typed[ $size ][ $name ] ) ], array_keys( $grams ) ),
				];
			}
			$out[] = $row + [ 'sizes' => $sizes ];
		}
		return $out;
	}
}
