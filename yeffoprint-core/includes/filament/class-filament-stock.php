<?php
/**
 * Filament tracker: the spools on the shelf and in the printers, how many
 * grams each has left and every change to that (Print floor > Filament,
 * assets/admin-app/next/filament.js).
 *
 * Two tables:
 *  - spools: one row per spool. `grams` NULL = nobody has said how much is on
 *    it yet; it then counts as unknown, never as empty. `slot` is a printer
 *    slot key ("P1S-1"), `place` a shelf. Spools are never deleted, only
 *    marked empty or removed. `rfid` is the chip of a Bambu spool, by which
 *    the AMS knows it (class-filament-trays.php).
 *  - log: every gram that came or went. `ref` is unique when set, which is
 *    what makes a printer report safe to send twice. A print from a slot with
 *    no spool in it is logged as kind 'unknown' with spool 0 until staff say
 *    which spool it was.
 *
 * What prints use arrives at POST filament/printer from Home Assistant on the
 * shop's own network (receive()), with a key of its own that can do nothing
 * else. If that server is off, everything here and the store keep working
 * with the last known numbers.
 *
 * Spool and slot stickers (NFC) hold a plain link, /f/CODE, which opens the
 * dashboard. Tapping a spool and then a slot within two minutes loads it.
 *
 * What orders need, and the longer wait shoppers see, is
 * class-filament-orders.php.
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Filament_Stock {

	public const OPTION       = 'yeffoprint_filament';
	public const KEY_OPTION   = 'yeffoprint_filament_key';
	/** Printer id => what it last said (job, status, progress, weights). */
	public const LIVE_OPTION  = 'yeffoprint_filament_live';
	/** When the first spool was added: orders paid before that never take grams by themselves. */
	public const SINCE_OPTION = 'yeffoprint_filament_since';

	private const DB_VERSION        = '1.1';
	private const DB_VERSION_OPTION = 'yeffoprint_filament_db_version';

	/** A spool tap waits this long for a slot tap. */
	private const TAP_SECONDS = 120;
	private const TAP_META    = '_yp_filament_tap';

	private const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

	/** Alert key => [ label, on until changed ]. */
	public const ALERTS = [
		'reorder' => [ 'A filament hits its reorder point', true ],
		'short'   => [ 'A paid order needs more than I have', true ],
		'unknown' => [ 'A print used an unknown spool', true ],
		'slot'    => [ 'A spool went into the AMS and I can’t tell which', true ],
		'added'   => [ 'A new Bambu spool added itself', true ],
		'wait'    => [ 'A shop color changes its wait', false ],
		'dry'     => [ 'An open spool needs drying', false ],
	];

	/** 'ams' = what Home Assistant calls the unit in its slot sensors: sensor.h3c_SERIAL_ams_3h_tray_9. */
	public const PRINTERS = [
		'p1s' => [ 'name' => 'P1S', 'slots' => 4, 'ams' => 'ams_1' ],
		'h3c' => [ 'name' => 'H3C', 'slots' => 9, 'ams' => 'ams_3h' ],
	];

	private const BUSY = [ 'running', 'pause', 'prepare', 'slicing' ];
	private const DONE = [ 'finish', 'failed', 'idle' ];

	public function __construct() {
		add_action( 'init', [ __CLASS__, 'maybe_install' ] );
		add_action( 'parse_request', [ $this, 'serve_sticker' ], 1 );
		add_action( 'rest_api_init', [ $this, 'register_routes' ] );
	}

	/* ---------- Setup ---------- */

	public static function spools_table(): string {
		global $wpdb;
		return $wpdb->prefix . 'yeffoprint_filament_spools';
	}

	public static function log_table(): string {
		global $wpdb;
		return $wpdb->prefix . 'yeffoprint_filament_log';
	}

	public static function maybe_install(): void {
		if ( get_option( self::DB_VERSION_OPTION ) === self::DB_VERSION ) {
			return;
		}
		global $wpdb;
		require_once ABSPATH . 'wp-admin/includes/upgrade.php';
		$charset = $wpdb->get_charset_collate();
		$spools  = self::spools_table();
		$log     = self::log_table();
		dbDelta( "CREATE TABLE {$spools} (
			id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
			filament_id BIGINT UNSIGNED NOT NULL,
			grams DECIMAL(8,1) NULL,
			full_g SMALLINT UNSIGNED NOT NULL DEFAULT 1000,
			tare_g SMALLINT UNSIGNED NOT NULL DEFAULT 0,
			price DECIMAL(8,2) NOT NULL DEFAULT 0,
			place VARCHAR(60) NOT NULL DEFAULT '',
			slot VARCHAR(20) NOT NULL DEFAULT '',
			tag VARCHAR(12) NOT NULL DEFAULT '',
			rfid VARCHAR(32) NOT NULL DEFAULT '',
			status VARCHAR(10) NOT NULL DEFAULT 'active',
			opened_at DATETIME NULL,
			dried_at DATETIME NULL,
			created_at DATETIME NOT NULL,
			PRIMARY KEY  (id),
			KEY filament_id (filament_id),
			KEY tag (tag)
		) {$charset};" );
		dbDelta( "CREATE TABLE {$log} (
			id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
			at DATETIME NOT NULL,
			spool_id BIGINT UNSIGNED NOT NULL DEFAULT 0,
			filament_id BIGINT UNSIGNED NOT NULL DEFAULT 0,
			grams DECIMAL(8,1) NOT NULL DEFAULT 0,
			kind VARCHAR(12) NOT NULL,
			note VARCHAR(190) NOT NULL DEFAULT '',
			source VARCHAR(60) NOT NULL DEFAULT '',
			order_id BIGINT UNSIGNED NOT NULL DEFAULT 0,
			ref VARCHAR(100) NULL,
			PRIMARY KEY  (id),
			UNIQUE KEY ref (ref),
			KEY spool_id (spool_id),
			KEY kind (kind)
		) {$charset};" );
		update_option( self::DB_VERSION_OPTION, self::DB_VERSION );
	}

	/* ---------- Settings ---------- */

	public static function settings(): array {
		$saved  = get_option( self::OPTION, [] );
		$saved  = is_array( $saved ) ? $saved : [];
		$alerts = [];
		foreach ( self::ALERTS as $key => $alert ) {
			$alerts[ $key ] = (bool) ( $saved['alerts'][ $key ] ?? $alert[1] );
		}
		$number = static fn( string $key, int $default, int $max ): int => max( 0, min( $max, (int) ( $saved[ $key ] ?? $default ) ) );
		return [
			'cutoff'     => $number( 'cutoff', 100, 5000 ),
			'wait_days'  => max( 1, $number( 'wait_days', 3, 30 ) ),
			'reorder_at' => $number( 'reorder_at', 200, 5000 ),
			'dry_days'   => max( 1, $number( 'dry_days', 30, 365 ) ),
			'places'     => array_values( array_filter( (array) ( $saved['places'] ?? [ 'Shelf A', 'Shelf B', 'Dry box' ] ) ) ),
			'alerts'     => $alerts,
			// "h3c|ams 1 tray 9" => "H3C-9": slot names a printer used that slot_for() couldn't read.
			'slot_names' => (array) ( $saved['slot_names'] ?? [] ),
			// "h3c" => "h3c_SERIAL": what each printer's sensors start with in Home Assistant.
			'sensors'    => array_intersect_key( (array) ( $saved['sensors'] ?? [] ), self::PRINTERS ),
		];
	}

	public static function save_settings( array $in ): array {
		$now = self::settings();
		foreach ( [ 'cutoff', 'wait_days', 'reorder_at', 'dry_days' ] as $key ) {
			if ( isset( $in[ $key ] ) && is_numeric( $in[ $key ] ) ) {
				$now[ $key ] = (int) $in[ $key ];
			}
		}
		if ( isset( $in['places'] ) && is_array( $in['places'] ) ) {
			$places        = array_filter( array_map( static fn( $p ): string => is_scalar( $p ) ? mb_substr( sanitize_text_field( (string) $p ), 0, 60 ) : '', $in['places'] ) );
			$now['places'] = array_values( array_unique( array_slice( $places, 0, 20 ) ) );
		}
		foreach ( array_keys( self::ALERTS ) as $key ) {
			if ( isset( $in['alerts'][ $key ] ) ) {
				$now['alerts'][ $key ] = rest_sanitize_boolean( $in['alerts'][ $key ] );
			}
		}
		foreach ( array_keys( self::PRINTERS ) as $printer ) {
			if ( is_string( $in['sensors'][ $printer ] ?? null ) ) {
				$now['sensors'][ $printer ] = self::sensor_start( $printer, $in['sensors'][ $printer ] );
			}
		}
		if ( isset( $in['slot_names'] ) ) {
			$now['slot_names'] = $in['slot_names'];
		}
		update_option( self::OPTION, $now, false );
		return self::settings();
	}

	/** What a printer's sensors start with, from its serial number or any one of its sensors. '' when it's neither. */
	public static function sensor_start( string $printer, string $typed ): string {
		$text = strtolower( trim( $typed ) );
		$text = (string) preg_replace( '/^sensor\./', '', $text );
		$text = trim( (string) preg_replace( '/[^a-z0-9]+/', '_', $text ), '_' );
		$text = (string) preg_replace( '/_(?:print_(?:status|progress|weight)|task_name|ams_[a-z0-9_]+)$/', '', $text );
		// Any other sensor of a printer that kept the name the integration gave it.
		$text = (string) preg_replace( '/^(' . $printer . '_[a-z0-9]{12,20})_.+$/', '$1', $text );
		// A bare serial number: the integration puts the model in front.
		if ( preg_match( '/^(?=.*\d)[a-z0-9]{12,20}$/', $text ) ) {
			$text = $printer . '_' . $text;
		}
		return strlen( $text ) <= 80 && $text !== $printer ? $text : '';
	}

	/** Every slot key: P1S-1 … P1S-4, H3C-1 … H3C-9. @return array<string,string> slot key => printer id */
	public static function slots(): array {
		$slots = [];
		foreach ( self::PRINTERS as $id => $printer ) {
			for ( $n = 1; $n <= $printer['slots']; $n++ ) {
				$slots[ $printer['name'] . '-' . $n ] = $id;
			}
		}
		return $slots;
	}

	/* ---------- Reading ---------- */

	private static function now(): string {
		return gmdate( 'Y-m-d H:i:s' );
	}

	private static function row( array $r ): array {
		$iso = static fn( ?string $at ): string => $at ? str_replace( ' ', 'T', $at ) . 'Z' : '';
		return [
			'id'          => (int) $r['id'],
			'filament_id' => (int) $r['filament_id'],
			'grams'       => null === $r['grams'] ? null : (float) $r['grams'],
			'full'        => (int) $r['full_g'],
			'tare'        => (int) $r['tare_g'],
			'price'       => (float) $r['price'],
			'place'       => (string) $r['place'],
			'slot'        => (string) $r['slot'],
			'tag'         => (string) $r['tag'],
			'chip'        => '' !== (string) ( $r['rfid'] ?? '' ),
			'status'      => (string) $r['status'],
			'opened'      => $iso( $r['opened_at'] ),
			'dried'       => $iso( $r['dried_at'] ),
			'created'     => $iso( $r['created_at'] ),
		];
	}

	/** Every spool that isn't removed; empty ones too. */
	public static function spools(): array {
		global $wpdb;
		$rows = $wpdb->get_results( 'SELECT * FROM ' . self::spools_table() . " WHERE status <> 'removed' ORDER BY id", ARRAY_A ); // phpcs:ignore WordPress.DB
		return array_map( [ __CLASS__, 'row' ], $rows ?: [] );
	}

	public static function spool( int $id ): ?array {
		global $wpdb;
		$row = $id ? $wpdb->get_row( $wpdb->prepare( 'SELECT * FROM ' . self::spools_table() . " WHERE id = %d AND status <> 'removed'", $id ), ARRAY_A ) : null; // phpcs:ignore WordPress.DB
		return $row ? self::row( $row ) : null;
	}

	private static function spool_by( string $column, string $value ): ?array {
		global $wpdb;
		if ( '' === $value || ! in_array( $column, [ 'tag', 'slot' ], true ) ) {
			return null;
		}
		$row = $wpdb->get_row( $wpdb->prepare( 'SELECT * FROM ' . self::spools_table() . " WHERE {$column} = %s AND status = 'active' ORDER BY id DESC", $value ), ARRAY_A ); // phpcs:ignore WordPress.DB
		return $row ? self::row( $row ) : null;
	}

	/** The spool in a printer slot. */
	public static function in_slot( string $slot ): ?array {
		return self::spool_by( 'slot', $slot );
	}

	/** The spool with this Bambu chip, an empty one too. */
	public static function by_chip( string $uuid ): ?array {
		global $wpdb;
		$row = '' === $uuid ? null : $wpdb->get_row( $wpdb->prepare( 'SELECT * FROM ' . self::spools_table() . " WHERE rfid = %s AND status <> 'removed' ORDER BY id DESC", $uuid ), ARRAY_A ); // phpcs:ignore WordPress.DB
		return $row ? self::row( $row ) : null;
	}

	/** A chip sits on one spool: it leaves any other one. '' = forget it. */
	public static function set_chip( int $id, string $uuid ): bool {
		global $wpdb;
		if ( '' !== $uuid ) {
			$wpdb->update( self::spools_table(), [ 'rfid' => '' ], [ 'rfid' => $uuid ] ); // phpcs:ignore WordPress.DB
		}
		self::update( $id, [ 'rfid' => $uuid ] );
		return true;
	}

	/** Newest first. $spool_id 0 = every spool. */
	public static function log( int $limit = 40, int $spool_id = 0 ): array {
		global $wpdb;
		$where = $spool_id ? $wpdb->prepare( 'WHERE spool_id = %d', $spool_id ) : '';
		$rows  = $wpdb->get_results( 'SELECT * FROM ' . self::log_table() . " {$where} ORDER BY id DESC LIMIT " . absint( $limit ), ARRAY_A ); // phpcs:ignore WordPress.DB
		return array_map( [ __CLASS__, 'log_row' ], $rows ?: [] );
	}

	/** Prints nobody has matched to a spool yet. */
	public static function unknown(): array {
		global $wpdb;
		$rows = $wpdb->get_results( 'SELECT * FROM ' . self::log_table() . " WHERE kind = 'unknown' ORDER BY id DESC LIMIT 20", ARRAY_A ); // phpcs:ignore WordPress.DB
		return array_map( [ __CLASS__, 'log_row' ], $rows ?: [] );
	}

	private static function log_row( array $r ): array {
		return [
			'id'          => (int) $r['id'],
			'at'          => str_replace( ' ', 'T', $r['at'] ) . 'Z',
			'spool_id'    => (int) $r['spool_id'],
			'filament_id' => (int) $r['filament_id'],
			'grams'       => (float) $r['grams'],
			'kind'        => (string) $r['kind'],
			'note'        => (string) $r['note'],
			'source'      => (string) $r['source'],
			'order_id'    => (int) $r['order_id'],
		];
	}

	/**
	 * Grams on the shelf per filament: [ 'grams' => sum of known spools,
	 * 'unknown' => active spools nobody has weighed, 'tracked' => it has ever
	 * had a spool here ].
	 *
	 * @return array<int, array{grams:float,unknown:int,tracked:bool}>
	 */
	public static function totals(): array {
		$out = [];
		foreach ( self::spools() as $spool ) {
			$t = $out[ $spool['filament_id'] ] ?? [ 'grams' => 0.0, 'unknown' => 0, 'tracked' => true ];
			if ( 'active' === $spool['status'] ) {
				if ( null === $spool['grams'] ) {
					$t['unknown']++;
				} else {
					$t['grams'] += $spool['grams'];
				}
			}
			$out[ $spool['filament_id'] ] = $t;
		}
		return $out;
	}

	/** @var array<int,int>|null */
	private static $listed = null;

	/**
	 * Whether the shop sells this color: it has a spool on the list, an empty
	 * one included, so a color that ran out keeps selling with its longer
	 * wait. With no spools at all nothing sells (owner's pick): see
	 * YeffoPrint_Print_Meta::no_colors().
	 */
	public static function for_sale( int $filament_id ): bool {
		global $wpdb;
		if ( null === self::$listed ) {
			$ids          = get_option( self::DB_VERSION_OPTION ) ? $wpdb->get_col( 'SELECT DISTINCT filament_id FROM ' . self::spools_table() . " WHERE status <> 'removed'" ) : []; // phpcs:ignore WordPress.DB
			self::$listed = array_fill_keys( array_map( 'intval', $ids ), 1 );
		}
		return isset( self::$listed[ $filament_id ] );
	}

	/** Spools came or went. */
	public static function forget_listed(): void {
		self::$listed = null;
	}

	/* ---------- Changing ---------- */

	private static function update( int $id, array $data ): void {
		global $wpdb;
		$wpdb->update( self::spools_table(), $data, [ 'id' => $id ] ); // phpcs:ignore WordPress.DB
		YeffoPrint_Filament_Orders::changed();
	}

	/**
	 * Adds a log line. False when its ref is already there: that change was
	 * made before and must not be made again.
	 */
	private static function write_log( array $line ): bool {
		global $wpdb;
		$line = array_merge( [ 'at' => self::now(), 'spool_id' => 0, 'filament_id' => 0, 'grams' => 0, 'kind' => 'use', 'note' => '', 'source' => '', 'order_id' => 0, 'ref' => null ], $line );
		$line['note']   = mb_substr( $line['note'], 0, 190 );
		$line['source'] = mb_substr( $line['source'], 0, 60 );
		if ( null !== $line['ref'] && $wpdb->get_var( $wpdb->prepare( 'SELECT id FROM ' . self::log_table() . ' WHERE ref = %s', $line['ref'] ) ) ) { // phpcs:ignore WordPress.DB
			return false;
		}
		// Two reports at once: the unique ref lets only one in.
		$quiet = $wpdb->suppress_errors( true );
		$added = $wpdb->insert( self::log_table(), $line ); // phpcs:ignore WordPress.DB
		$wpdb->suppress_errors( $quiet );
		return (bool) $added;
	}

	/** Takes grams off one spool (negative = puts them back). Never below 0. */
	private static function add_grams( int $id, float $grams ): void {
		global $wpdb;
		$wpdb->query( $wpdb->prepare( 'UPDATE ' . self::spools_table() . ' SET grams = CASE WHEN grams + %f < 0 THEN 0 ELSE grams + %f END WHERE id = %d AND grams IS NOT NULL', $grams, $grams, $id ) ); // phpcs:ignore WordPress.DB
		YeffoPrint_Filament_Orders::changed();
	}

	private static function error( string $message ): \WP_Error {
		return new \WP_Error( 'yeffoprint_filament', $message, [ 'status' => 400 ] );
	}

	private static function grams_in( $value ): ?float {
		return is_numeric( $value ) ? max( 0.0, min( 20000.0, round( (float) $value, 1 ) ) ) : null;
	}

	/** Adds a spool ( id 0 ) or changes its details. Its grams change through weigh(). $source 'ams' = it added itself. @return int|\WP_Error spool id */
	public static function save( array $in, string $source = '' ) {
		global $wpdb;
		$id       = absint( $in['id'] ?? 0 );
		$old      = self::spool( $id );
		$filament = absint( $in['filament_id'] ?? $old['filament_id'] ?? 0 );
		if ( $id && ! $old ) {
			return self::error( __( 'That spool was not found.', 'yeffoprint-core' ) );
		}
		if ( 'yp_filament' !== get_post_type( $filament ) ) {
			return self::error( __( 'Pick which filament it is.', 'yeffoprint-core' ) );
		}
		$tag = self::clean_code( $in['tag'] ?? $old['tag'] ?? '' );
		if ( '' !== $tag && isset( self::slots()[ $tag ] ) ) {
			return self::error( __( 'That sticker belongs to a printer slot.', 'yeffoprint-core' ) );
		}
		$data = [
			'filament_id' => $filament,
			'full_g'      => (int) ( self::grams_in( $in['full'] ?? null ) ?? $old['full'] ?? 1000 ),
			'tare_g'      => (int) ( self::grams_in( $in['tare'] ?? null ) ?? $old['tare'] ?? 0 ),
			'price'       => max( 0, min( 9999, round( (float) ( $in['price'] ?? $old['price'] ?? 0 ), 2 ) ) ),
			'place'       => mb_substr( sanitize_text_field( (string) ( $in['place'] ?? $old['place'] ?? '' ) ), 0, 60 ),
			'tag'         => $tag,
		];
		self::free_tag( $tag, $id );
		if ( $id ) {
			self::update( $id, $data );
			return $id;
		}
		$grams = self::grams_in( $in['grams'] ?? null );
		$wpdb->insert( self::spools_table(), $data + [ 'grams' => $grams, 'status' => 'active', 'slot' => '', 'created_at' => self::now() ] ); // phpcs:ignore WordPress.DB
		$id = (int) $wpdb->insert_id;
		if ( ! $id ) {
			return new \WP_Error( 'yeffoprint_filament', __( 'The spool wasn’t saved. Try again.', 'yeffoprint-core' ), [ 'status' => 500 ] );
		}
		add_option( self::SINCE_OPTION, time(), '', false );
		self::write_log( [ 'spool_id' => $id, 'filament_id' => $filament, 'grams' => $grams ?? 0, 'kind' => 'added', 'note' => 'ams' === $source ? __( 'New spool, read by the AMS', 'yeffoprint-core' ) : __( 'New spool', 'yeffoprint-core' ), 'source' => $source ] );
		YeffoPrint_Filament_Orders::arrived( $filament );
		YeffoPrint_Meta_Catalog_Feed::flush(); // 3D prints may be back in stock.
		YeffoPrint_Filament_Orders::changed();
		return $id;
	}

	/** Sets what's on a spool: `grams` of filament, or `gross` from the scale less its empty spool. @return true|\WP_Error */
	public static function weigh( int $id, array $in, string $note = '' ) {
		$spool = self::spool( $id );
		if ( ! $spool ) {
			return self::error( __( 'That spool was not found.', 'yeffoprint-core' ) );
		}
		$tare  = self::grams_in( $in['tare'] ?? null ) ?? (float) $spool['tare'];
		$gross = self::grams_in( $in['gross'] ?? null );
		$grams = null !== $gross ? $gross - $tare : self::grams_in( $in['grams'] ?? null );
		if ( null === $grams ) {
			return self::error( __( 'Type a weight in grams.', 'yeffoprint-core' ) );
		}
		if ( $grams < 0 ) {
			return self::error( __( 'That’s less than the empty spool weighs. Check both numbers.', 'yeffoprint-core' ) );
		}
		self::write_log( [ 'spool_id' => $id, 'filament_id' => $spool['filament_id'], 'grams' => $grams - (float) $spool['grams'], 'kind' => 'weighed', 'note' => '' !== $note ? $note : ( null !== $gross ? __( 'Weighed on the scale', 'yeffoprint-core' ) : __( 'Set by hand', 'yeffoprint-core' ) ) ] );
		self::update( $id, [ 'grams' => $grams, 'tare_g' => (int) $tare, 'status' => 'active' ] );
		YeffoPrint_Filament_Trays::full_answered( $id );
		return true;
	}

	/** @return true|\WP_Error */
	public static function mark_empty( int $id ) {
		$spool = self::spool( $id );
		if ( ! $spool ) {
			return self::error( __( 'That spool was not found.', 'yeffoprint-core' ) );
		}
		self::write_log( [ 'spool_id' => $id, 'filament_id' => $spool['filament_id'], 'grams' => -1 * (float) $spool['grams'], 'kind' => 'empty', 'note' => __( 'Marked empty', 'yeffoprint-core' ) ] );
		// Its sticker is free for the next spool.
		self::update( $id, [ 'grams' => 0, 'status' => 'empty', 'slot' => '', 'place' => '', 'tag' => '' ] );
		return true;
	}

	/** Takes a spool added by mistake off the list. @return true|\WP_Error */
	public static function remove( int $id ) {
		if ( ! self::spool( $id ) ) {
			return self::error( __( 'That spool was not found.', 'yeffoprint-core' ) );
		}
		self::update( $id, [ 'status' => 'removed', 'slot' => '', 'tag' => '' ] );
		YeffoPrint_Meta_Catalog_Feed::flush();
		return true;
	}

	/** Puts a spool on a shelf, out of any printer. @return true|\WP_Error */
	public static function place( int $id, string $place ) {
		if ( ! self::spool( $id ) ) {
			return self::error( __( 'That spool was not found.', 'yeffoprint-core' ) );
		}
		self::update( $id, [ 'slot' => '', 'place' => mb_substr( sanitize_text_field( $place ), 0, 60 ) ] );
		return true;
	}

	public static function dried( int $id ): bool {
		self::update( $id, [ 'dried_at' => self::now() ] );
		return true;
	}

	/**
	 * Loads a spool in a printer slot. Whatever was there comes out with no
	 * place, for staff to say where it went. $by_printer: the AMS said so.
	 *
	 * @return array|\WP_Error { type: 'loaded', slot, spool, previous, undo }
	 */
	public static function load( int $id, string $slot, bool $by_printer = false ) {
		$spool = self::spool( $id );
		if ( ! $spool || 'active' !== $spool['status'] ) {
			return self::error( __( 'That spool was not found, or it’s marked empty.', 'yeffoprint-core' ) );
		}
		if ( ! isset( self::slots()[ $slot ] ) ) {
			return self::error( __( 'That printer slot was not found.', 'yeffoprint-core' ) );
		}
		$previous = self::spool_by( 'slot', $slot );
		if ( $previous && $previous['id'] === $id ) {
			$previous = null;
		}
		if ( $previous ) {
			self::update( $previous['id'], [ 'slot' => '', 'place' => '' ] );
		}
		self::update( $id, array_merge( [ 'slot' => $slot, 'place' => '' ], '' === $spool['opened'] ? [ 'opened_at' => self::now() ] : [] ) );
		if ( ! $by_printer ) {
			YeffoPrint_Filament_Trays::staff_loaded( $slot, $id );
		}
		return [
			'type'     => 'loaded',
			'slot'     => $slot,
			'spool'    => $id,
			'previous' => $previous['id'] ?? 0,
			'undo'     => [ 'spool' => $id, 'from_slot' => $spool['slot'], 'from_place' => $spool['place'], 'opened' => '' !== $spool['opened'], 'slot' => $slot, 'previous' => $previous['id'] ?? 0 ],
		];
	}

	/** Puts both spools back where load() found them. */
	public static function undo_load( array $undo ): bool {
		$id   = absint( $undo['spool'] ?? 0 );
		$prev = absint( $undo['previous'] ?? 0 );
		$slot = self::clean_code( $undo['slot'] ?? '' );
		$from = self::clean_code( $undo['from_slot'] ?? '' );
		if ( $id && self::spool( $id ) ) {
			self::update( $id, array_merge(
				[ 'slot' => isset( self::slots()[ $from ] ) ? $from : '', 'place' => mb_substr( sanitize_text_field( (string) ( $undo['from_place'] ?? '' ) ), 0, 60 ) ],
				empty( $undo['opened'] ) ? [ 'opened_at' => null ] : []
			) );
		}
		if ( $prev && self::spool( $prev ) && isset( self::slots()[ $slot ] ) ) {
			self::update( $prev, [ 'slot' => $slot, 'place' => '', 'status' => 'active' ] );
		}
		return true;
	}

	/**
	 * Takes grams of one filament off its spools: the one in a printer first,
	 * then open ones, then the fullest use of what's nearly gone.
	 *
	 * @return array<int, array{0:int,1:float}> [ [ spool id, grams ], … ]; empty when this ref was already taken.
	 */
	public static function take( int $filament_id, float $grams, string $note, int $order_id, string $ref ): array {
		$spools = array_filter( self::spools(), static fn( array $s ): bool => $filament_id === $s['filament_id'] && 'active' === $s['status'] && (float) $s['grams'] > 0 );
		usort( $spools, static fn( array $a, array $b ): int => [ '' === $a['slot'], '' === $a['opened'], $a['grams'] ] <=> [ '' === $b['slot'], '' === $b['opened'], $b['grams'] ] );
		$taken = [];
		foreach ( $spools as $spool ) {
			$part = min( $grams, $spool['grams'] );
			if ( $part <= 0 ) {
				break;
			}
			if ( self::write_log( [ 'spool_id' => $spool['id'], 'filament_id' => $filament_id, 'grams' => -$part, 'kind' => 'order', 'note' => $note, 'order_id' => $order_id, 'ref' => $ref . ':' . $spool['id'] ] ) ) {
				self::add_grams( $spool['id'], -$part );
				$taken[] = [ $spool['id'], $part ];
			}
			$grams -= $part;
		}
		return $taken;
	}

	/** Puts back what take() took. */
	public static function give_back( array $taken, string $note, int $order_id ): void {
		foreach ( $taken as [ $id, $grams ] ) {
			$spool = self::spool( (int) $id );
			if ( $spool ) {
				self::write_log( [ 'spool_id' => $spool['id'], 'filament_id' => $spool['filament_id'], 'grams' => (float) $grams, 'kind' => 'order', 'note' => $note, 'order_id' => $order_id ] );
				self::add_grams( $spool['id'], (float) $grams );
			}
		}
	}

	/** Says which spool an unmatched print used, or drops it ( spool 0 ). @return true|\WP_Error */
	public static function assign( int $log_id, int $spool_id, bool $remember ) {
		global $wpdb;
		$line = $wpdb->get_row( $wpdb->prepare( 'SELECT * FROM ' . self::log_table() . " WHERE id = %d AND kind = 'unknown'", $log_id ), ARRAY_A ); // phpcs:ignore WordPress.DB
		if ( ! $line ) {
			return self::error( __( 'That print was already sorted out.', 'yeffoprint-core' ) );
		}
		$spool = $spool_id ? self::spool( $spool_id ) : null;
		if ( $spool_id && ! $spool ) {
			return self::error( __( 'That spool was not found.', 'yeffoprint-core' ) );
		}
		// The kind check in the WHERE lets only the first of two taps through.
		$done = $wpdb->update( self::log_table(), $spool ? [ 'kind' => 'print', 'spool_id' => $spool['id'], 'filament_id' => $spool['filament_id'] ] : [ 'kind' => 'skipped' ], [ 'id' => $log_id, 'kind' => 'unknown' ] ); // phpcs:ignore WordPress.DB
		if ( $done && $spool ) {
			self::add_grams( $spool['id'], (float) $line['grams'] );
		}
		// The printer calls this slot something slot_for() doesn't know: it's the slot this spool sits in.
		if ( $done && $remember && $spool && '' !== $spool['slot'] && preg_match( '/\|(?!whole print$)/', (string) $line['source'] ) ) {
			$settings = self::settings();
			self::save_settings( [ 'slot_names' => array_merge( $settings['slot_names'], [ (string) $line['source'] => $spool['slot'] ] ) ] );
		}
		return true;
	}

	/* ---------- Stickers ---------- */

	private static function clean_code( $code ): string {
		$code = strtoupper( preg_replace( '/[^A-Za-z0-9-]/', '', is_scalar( $code ) ? (string) $code : '' ) );
		return strlen( $code ) >= 4 && strlen( $code ) <= 12 ? $code : '';
	}

	/** Unused codes to write on blank stickers. */
	public static function new_codes( int $count ): array {
		$used  = array_column( self::spools(), 'tag' );
		$codes = [];
		while ( count( $codes ) < min( 30, max( 1, $count ) ) ) {
			$code = '';
			for ( $i = 0; $i < 6; $i++ ) {
				$code .= self::ALPHABET[ random_int( 0, strlen( self::ALPHABET ) - 1 ) ];
			}
			if ( ! in_array( $code, $used, true ) && ! in_array( $code, $codes, true ) ) {
				$codes[] = $code;
			}
		}
		return $codes;
	}

	/** A sticker sits on one spool: it leaves any other one. */
	private static function free_tag( string $tag, int $keep ): void {
		$other = self::spool_by( 'tag', $tag );
		if ( $other && $other['id'] !== $keep ) {
			self::update( $other['id'], [ 'tag' => '' ] );
		}
	}

	/** /f/CODE: the link on a sticker. Opens the dashboard, which asks for a sign-in first. */
	public function serve_sticker( \WP $wp ): void {
		if ( ! preg_match( '#^f/([A-Za-z0-9-]{4,12})/?$#i', (string) $wp->request, $m ) ) {
			return;
		}
		nocache_headers();
		// In the query, not the #: a # is lost on the way through the sign-in page.
		wp_safe_redirect( add_query_arg( 'yp_tap', self::clean_code( $m[1] ), admin_url( 'admin.php?page=' . YeffoPrint_Admin_Push::APP_SLUG ) ) );
		exit;
	}

	/**
	 * A sticker was tapped.
	 *
	 * @return array|\WP_Error { type: 'spool', spool } waits for a slot; { type: 'loaded', … } from load();
	 *                         { type: 'slot', slot, spool } when no spool was tapped first; { type: 'new', code }.
	 */
	public static function tap( string $code ) {
		$code = self::clean_code( $code );
		if ( '' === $code ) {
			return self::error( __( 'That sticker’s link isn’t complete.', 'yeffoprint-core' ) );
		}
		$user = get_current_user_id();
		if ( isset( self::slots()[ $code ] ) ) {
			$tap = get_user_meta( $user, self::TAP_META, true );
			delete_user_meta( $user, self::TAP_META );
			if ( is_array( $tap ) && time() - (int) $tap['at'] <= self::TAP_SECONDS && self::spool( (int) $tap['spool'] ) ) {
				return self::load( (int) $tap['spool'], $code );
			}
			return [ 'type' => 'slot', 'slot' => $code, 'spool' => self::spool_by( 'slot', $code )['id'] ?? 0 ];
		}
		$spool = self::spool_by( 'tag', $code );
		if ( ! $spool ) {
			return [ 'type' => 'new', 'code' => $code ];
		}
		return self::wait_for_slot( $spool['id'] );
	}

	/** The next slot sticker tapped loads this spool. */
	public static function wait_for_slot( int $id ): array {
		update_user_meta( get_current_user_id(), self::TAP_META, [ 'spool' => $id, 'at' => time() ] );
		return [ 'type' => 'spool', 'spool' => $id, 'seconds' => self::TAP_SECONDS ];
	}

	/* ---------- The printers ---------- */

	public function register_routes(): void {
		register_rest_route( 'yeffoprint-core/v1', '/filament/printer', [
			'methods'             => 'POST',
			'callback'            => static function ( \WP_REST_Request $request ) {
				$result = self::receive( (array) $request->get_json_params() );
				return is_wp_error( $result ) ? $result : rest_ensure_response( $result );
			},
			'permission_callback' => [ __CLASS__, 'has_key' ],
		] );
	}

	/** @return true|\WP_Error */
	public static function has_key( \WP_REST_Request $request ) {
		$key  = (string) $request->get_header( 'X-YP-Filament-Key' );
		$hash = (string) get_option( self::KEY_OPTION, '' );
		return '' !== $key && '' !== $hash && hash_equals( $hash, hash( 'sha256', $key ) )
			? true
			: new \WP_Error( 'yeffoprint_filament_key', __( 'This key isn’t valid. Make a new one on the Filament page.', 'yeffoprint-core' ), [ 'status' => 401 ] );
	}

	/** Shown once; only its hash is kept. The old one stops working. */
	public static function new_key(): string {
		$key = wp_generate_password( 40, false );
		update_option( self::KEY_OPTION, hash( 'sha256', $key ), false );
		return $key;
	}

	public static function live(): array {
		$live = get_option( self::LIVE_OPTION, [] );
		return is_array( $live ) ? $live : [];
	}

	/** Whether a printer has reported in the last three days, so what prints use is already coming in by itself. */
	public static function connected(): bool {
		foreach ( self::live() as $printer ) {
			if ( time() - (int) ( $printer['seen'] ?? 0 ) < 3 * DAY_IN_SECONDS ) {
				return true;
			}
		}
		return false;
	}

	/**
	 * What a printer is doing, sent every few minutes and on every change:
	 * { printer, status, name, progress, weight, slots: { "AMS 1 Tray 1": 38.2, … },
	 *   trays: [ what each AMS slot holds, for YeffoPrint_Filament_Trays ] }
	 *
	 * The site follows the job itself, because the printer's own start time
	 * drifts and it can go offline for a moment as a print ends: a busy
	 * report opens a job, the first finished one closes it and takes the
	 * grams, once. A print that stopped early is charged for the part it got
	 * through (its progress), which is close, not exact.
	 *
	 * @return array|\WP_Error
	 */
	public static function receive( array $in ) {
		$printer = sanitize_key( is_scalar( $in['printer'] ?? null ) ? (string) $in['printer'] : '' );
		if ( ! isset( self::PRINTERS[ $printer ] ) ) {
			return self::error( __( 'Unknown printer. Use p1s or h3c.', 'yeffoprint-core' ) );
		}
		$status   = strtolower( sanitize_text_field( is_scalar( $in['status'] ?? null ) ? (string) $in['status'] : '' ) );
		$name     = mb_substr( sanitize_text_field( is_scalar( $in['name'] ?? null ) ? (string) $in['name'] : '' ), 0, 120 );
		$name     = in_array( strtolower( $name ), [ 'unknown', 'unavailable', 'none' ], true ) ? '' : $name;
		$progress = is_numeric( $in['progress'] ?? null ) ? max( 0.0, min( 100.0, (float) $in['progress'] ) ) : null;
		$slots    = self::read_weights( $in );

		$all  = self::live();
		$now  = $all[ $printer ] ?? [];
		$job  = (string) ( $now['job'] ?? '' );
		$done = [];
		$now['seen'] = time();

		if ( in_array( $status, self::BUSY, true ) ) {
			// Another print is running than the one we knew: that one ended while we heard nothing.
			$changed = $job && ( ( '' !== $name && '' !== $now['name'] && $name !== $now['name'] ) || ( null !== $progress && $progress + 20 < (float) $now['progress'] ) );
			if ( $changed ) {
				$done = self::charge( $printer, $now, 100.0 );
				$job  = '';
			}
			if ( ! $job ) {
				$now = [ 'seen' => time(), 'job' => wp_generate_password( 12, false ), 'name' => $name, 'progress' => 0.0, 'slots' => [] ];
			}
			$now['status']   = $status;
			$now['name']     = '' !== $name ? $name : $now['name'];
			$now['progress'] = max( (float) $now['progress'], (float) $progress );
			$now['slots']    = $slots ?: $now['slots'];
		} elseif ( in_array( $status, self::DONE, true ) ) {
			$now['status'] = $status;
			if ( $job ) {
				$now['slots'] = $slots ?: $now['slots'];
				$reached      = max( (float) $now['progress'], (float) $progress );
				// Idle without a "finish" in between: nearly done counts as done.
				$whole        = 'finish' === $status || ( 'idle' === $status && $reached >= 95 );
				$done         = self::charge( $printer, $now, $whole ? 100.0 : $reached );
				$now['job']   = '';
			}
		}
		// Anything else (offline, unknown) says nothing about the print.
		if ( empty( $now['status'] ) ) {
			unset( $now['seen'] ); // Home Assistant has the settings but not this printer: nothing was ever heard from it.
		}
		$all[ $printer ] = $now;
		update_option( self::LIVE_OPTION, $all, false );
		YeffoPrint_Filament_Trays::report( $printer, $in['trays'] ?? null, $now );
		return [ 'ok' => true, 'taken' => $done ];
	}

	/** The grams per slot name in a report. Without a split, the total goes under the one name we have for it. */
	private static function read_weights( array $in ): array {
		$raw = $in['slots'] ?? [];
		$raw = is_string( $raw ) ? json_decode( $raw, true ) : $raw;
		$out = [];
		foreach ( is_array( $raw ) ? array_slice( $raw, 0, 60, true ) : [] as $name => $grams ) {
			// The sensor's other attributes (unit, icon, name) aren't slots.
			if ( is_numeric( $grams ) && (float) $grams > 0 && preg_match( '/tray|slot|ams|spool/i', (string) $name ) ) {
				$out[ strtolower( mb_substr( trim( preg_replace( '/[^A-Za-z0-9]+/', ' ', (string) $name ) ), 0, 50 ) ) ] = min( 20000.0, round( (float) $grams, 1 ) );
			}
		}
		$total = is_numeric( $in['weight'] ?? null ) ? (float) $in['weight'] : 0.0;
		return $out ?: ( $total > 0 ? [ 'whole print' => min( 20000.0, round( $total, 1 ) ) ] : [] );
	}

	/** "ams 1 tray 3" => "P1S-3", '' when the name isn't one we can read. */
	public static function slot_for( string $printer, string $name ): string {
		$known = self::settings()['slot_names'][ $printer . '|' . $name ] ?? '';
		if ( isset( self::slots()[ $known ] ) ) {
			return $known;
		}
		if ( ! preg_match( '/^ams(?: 3h| 3p| 2 pro)? ?1? ?(?:tray|slot) ?(\d+)$/', $name, $m ) ) {
			return '';
		}
		$slot = self::PRINTERS[ $printer ]['name'] . '-' . (int) $m[1];
		return isset( self::slots()[ $slot ] ) ? $slot : '';
	}

	/** Takes a finished job's grams off the spools in its slots. */
	private static function charge( string $printer, array $job, float $percent ): array {
		$out  = [];
		$name = '' !== (string) $job['name'] ? (string) $job['name'] : __( 'A print', 'yeffoprint-core' );
		$note = $percent < 100
			/* translators: 1: print name, 2: percent */
			? sprintf( __( '%1$s, stopped at %2$d%%', 'yeffoprint-core' ), $name, (int) round( $percent ) )
			: $name;
		foreach ( $job['slots'] ?: [ 'whole print' => 0.0 ] as $source => $grams ) {
			$grams = round( $grams * $percent / 100, 1 );
			if ( $percent <= 0 || ( $grams <= 0 && $job['slots'] ) ) {
				continue;
			}
			$slot  = self::slot_for( $printer, (string) $source );
			$spool = $slot ? self::spool_by( 'slot', $slot ) : null;
			$added = self::write_log( [
				'spool_id'    => $spool['id'] ?? 0,
				'filament_id' => $spool['filament_id'] ?? 0,
				'grams'       => -$grams,
				'kind'        => $spool ? 'print' : 'unknown',
				'note'        => $note,
				// A slot we know by its key; a name we couldn't read as "printer|name", for assign() to learn.
				'source'      => $slot ?: $printer . '|' . $source,
				'ref'         => 'job:' . $job['job'] . ':' . $source,
			] );
			if ( $added && $spool ) {
				self::add_grams( $spool['id'], -$grams );
			}
			if ( $added ) {
				$out[] = [ 'slot' => $slot, 'grams' => $grams, 'spool' => $spool['id'] ?? 0 ];
				YeffoPrint_Filament_Orders::changed();
			}
		}
		return $out;
	}
}
