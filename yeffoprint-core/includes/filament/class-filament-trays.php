<?php
/**
 * What the printers' AMS units say is in each slot, so a spool loads itself on
 * Print floor > Filament. Home Assistant sends it with every report
 * (YeffoPrint_Filament_Stock::receive(), key `trays`).
 *
 * Bambu's own spools carry a chip. Its tray_uuid is the same on both sides of
 * the spool, so once a spool here has it ( `rfid` ) that spool is known for
 * good. A chip never seen before goes to the one spool of that type and color
 * without a chip; with none it's a new spool, and its color is made and sold
 * right away (owner's pick 2026-12-30); with several, staff are asked.
 *
 * Other brands have no chip, only the type and color set on the printer, so
 * staff are asked which spool went in.
 *
 * Grams: ours stay the count. The AMS estimate only fills in a spool nobody
 * has weighed. Printers have no scale and can call a part-used spool full, so
 * one read as full is kept as that and staff are asked: new, or weigh it?
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Filament_Trays {

	/** Slot key => what the printer last said, and whether staff still have to say which spool it is. */
	private const OPTION = 'yeffoprint_filament_trays';
	/** Spool ids the AMS called full that nobody has confirmed or weighed. */
	private const FULL   = 'yeffoprint_filament_full';
	private const LOCK   = 'yeffoprint_filament_trays';
	private const PHOTO  = 'yeffoprint_filament_photo';

	/** A slot also reads empty for a moment while the AMS scans or changes filament. */
	private const BLIP      = 30;
	private const BLIP_BUSY = 120;
	/** Empty this long with no print running: the spool is out. */
	private const OUT_AFTER = 600;
	/** Staff loaded a spool here this shortly before it went in: they already said which. */
	private const TOLD_SECONDS = 600;
	/** The chip can take a moment to read, so the phone alert waits. */
	private const ALERT_AFTER = 120;

	private const EMPTY_TARE = 250;

	public function __construct() {
		add_action( self::PHOTO, [ __CLASS__, 'add_photo' ] );
	}

	private static function state(): array {
		$saved = get_option( self::OPTION, [] );
		return is_array( $saved ) ? $saved : [];
	}

	/* ---------- Reading ---------- */

	/** One slot of a report, cleaned. Null when it isn't one. */
	public static function read( $raw, string $printer ): ?array {
		$n = is_array( $raw ) && is_numeric( $raw['slot'] ?? null ) ? (int) $raw['slot'] : 0;
		if ( $n < 1 || $n > YeffoPrint_Filament_Stock::PRINTERS[ $printer ]['slots'] || ! array_key_exists( 'empty', $raw ) || null === $raw['empty'] ) {
			return null;
		}
		$text = static function ( string $key ) use ( $raw ): string {
			$value = is_scalar( $raw[ $key ] ?? null ) ? trim( sanitize_text_field( (string) $raw[ $key ] ) ) : '';
			return in_array( strtolower( $value ), [ 'none', 'null', 'unknown', 'unavailable', 'empty' ], true ) ? '' : mb_substr( $value, 0, 60 );
		};
		// "#D1D3D5FF": the last two are how see-through it is.
		$hex  = static fn( $value ): string => is_string( $value ) && preg_match( '/^#?([0-9a-f]{6})(?:[0-9a-f]{2})?$/i', trim( $value ), $m ) ? '#' . strtolower( $m[1] ) : '';
		$cols = $raw['cols'] ?? [];
		$cols = array_values( array_filter( array_map( $hex, is_array( $cols ) ? $cols : [ $cols ] ) ) );
		$uuid = strtoupper( $text( 'uuid' ) );
		$line = trim( (string) preg_replace( '/^bambu(?: lab)?\s+/i', '', $text( 'name' ) ?: $text( 'type' ) ) );
		$left = is_numeric( $raw['remain'] ?? null ) ? (float) $raw['remain'] : -1.0;
		// The H3C says the grams themselves, other printers only a percent.
		$kept = is_numeric( $raw['left'] ?? null ) && (float) $raw['left'] > 0 ? min( 10000.0, round( (float) $raw['left'], 1 ) ) : null;
		$full = is_numeric( $raw['weight'] ?? null ) && (float) $raw['weight'] >= 100 ? min( 10000, (int) $raw['weight'] ) : 1000;
		return [
			'slot'  => YeffoPrint_Filament_Stock::PRINTERS[ $printer ]['name'] . '-' . $n,
			'empty' => rest_sanitize_boolean( $raw['empty'] ),
			// All zeros = no chip.
			'uuid'  => preg_match( '/^[0-9A-F]{32}$/', $uuid ) && trim( $uuid, '0' ) ? $uuid : '',
			'type'  => $text( 'type' ),
			'line'  => $line,
			'color' => $text( 'color_name' ),
			'hex'   => $hex( $raw['color'] ?? '' ),
			'cols'  => $cols,
			'full'  => $full,
			'grams' => $kept ?? ( $left > 0 && $left <= 100 && rest_sanitize_boolean( $raw['remain_enabled'] ?? true ) ? round( $full * $left / 100, 1 ) : null ),
		];
	}

	/**
	 * Every slot of one printer. Runs after the print's own grams were taken,
	 * so a spool swapped as a print ends isn't charged for it.
	 *
	 * @param array $job What this printer is doing: { job, progress, slots }.
	 */
	public static function report( string $printer, $trays, array $job ): void {
		$trays = is_string( $trays ) ? json_decode( $trays, true ) : $trays;
		if ( ! is_array( $trays ) || ! $trays ) {
			return;
		}
		// Two reports at once must not add the same new spool twice. The next one says it all again.
		require_once ABSPATH . 'wp-admin/includes/class-wp-upgrader.php';
		if ( ! \WP_Upgrader::create_lock( self::LOCK, 60 ) ) {
			return;
		}
		try {
			foreach ( array_slice( $trays, 0, 16 ) as $raw ) {
				$tray = self::read( $raw, $printer );
				if ( $tray ) {
					// What this print already took from the slot: the AMS's number is without it, and it's charged at the end.
					$used = 0.0;
					foreach ( empty( $job['job'] ) ? [] : (array) ( $job['slots'] ?? [] ) as $name => $grams ) {
						$used += YeffoPrint_Filament_Stock::slot_for( $printer, (string) $name ) === $tray['slot'] ? $grams * (float) ( $job['progress'] ?? 0 ) / 100 : 0;
					}
					self::tray( $tray, ! empty( $job['job'] ), $used );
				}
			}
		} finally {
			\WP_Upgrader::release_lock( self::LOCK );
		}
	}

	private static function tray( array $tray, bool $busy, float $used ): void {
		$slot = $tray['slot'];
		$all  = self::state();
		$was  = $all[ $slot ] ?? null;
		$now  = array_merge( [ 'empty' => false, 'since' => 0, 'uuid' => '', 'type' => '', 'line' => '', 'color' => '', 'hex' => '', 'spool' => 0, 'ask' => 0, 'told' => false, 'staff' => 0 ], $was ?? [] );
		$in   = YeffoPrint_Filament_Stock::in_slot( $slot );

		if ( $tray['empty'] ) {
			if ( ! $now['empty'] ) {
				$now['empty'] = true;
				$now['since'] = time();
				$now['ask']   = 0;
			} elseif ( ! $busy && $now['spool'] && $in && $in['id'] === $now['spool'] && time() - $now['since'] >= self::OUT_AFTER ) {
				YeffoPrint_Filament_Stock::place( $in['id'], '' );
				$now['spool'] = 0;
			}
		} else {
			$look = [ 'type' => $tray['type'], 'line' => $tray['line'], 'color' => $tray['color'], 'hex' => $tray['hex'] ];
			$same = $was && array_intersect_key( $now, $look ) == $look && ( '' === $tray['uuid'] || $tray['uuid'] === $now['uuid'] );
			$blip = $same && $now['empty'] && time() - $now['since'] < ( $busy ? self::BLIP_BUSY : self::BLIP );
			$new  = ! $was || ( $now['empty'] && ! $blip );
			$ask  = null; // null = nothing changed.
			if ( '' !== $tray['uuid'] ) {
				if ( $new || $tray['uuid'] !== $now['uuid'] ) {
					$ask = ! self::identify( $tray, $in, $used );
				}
			} elseif ( $new ) {
				$ask = $was ? time() - $now['staff'] > self::TOLD_SECONDS : ! $in;
			}
			if ( null !== $ask ) {
				$now['ask']   = $ask ? time() : 0;
				$now['told']  = false;
				$now['staff'] = 0;
			}
			// A chip that's briefly not read is still that chip, until the slot was empty.
			$now['uuid']  = '' !== $tray['uuid'] || $new ? $tray['uuid'] : $now['uuid'];
			$now          = array_merge( $now, $look );
			$now['empty'] = false;
			$now['spool'] = YeffoPrint_Filament_Stock::in_slot( $slot )['id'] ?? 0;
			if ( $now['ask'] && ! $now['told'] && time() - $now['ask'] >= self::ALERT_AFTER ) {
				$now['told'] = true;
				YeffoPrint_Filament_Orders::changed(); // Sends what alerts are due.
			}
		}
		if ( $now !== $was ) {
			$all[ $slot ] = $now;
			update_option( self::OPTION, $all, false );
		}
	}

	/* ---------- Which spool ---------- */

	/** Loads the spool with this chip, adding it when it's new. False = staff have to say. */
	private static function identify( array $tray, ?array $in, float $used ): bool {
		$known = YeffoPrint_Filament_Stock::by_chip( $tray['uuid'] );
		if ( $known ) {
			if ( 'active' !== $known['status'] ) {
				return false; // Marked empty, but here it is.
			}
			return $known['slot'] === $tray['slot'] || ! is_wp_error( YeffoPrint_Filament_Stock::load( $known['id'], $tray['slot'], true ) );
		}

		$fits = array_values( array_filter( YeffoPrint_Filament_Stock::spools(), static fn( array $s ): bool => 'active' === $s['status'] && ! $s['chip'] && self::is_color( $tray, $s['filament_id'] ) ) );
		$here = array_values( array_filter( $fits, static fn( array $s ): bool => $in && $s['id'] === $in['id'] ) );
		$fits = $here ?: $fits;
		if ( count( $fits ) > 1 ) {
			return false;
		}
		$grams = null === $tray['grams'] ? null : round( $tray['grams'] + $used, 1 );
		$id    = $fits[0]['id'] ?? 0;
		$read  = ! $id || null === $fits[0]['grams'];
		if ( ! $id ) {
			$filament = self::filament( $tray );
			$id       = $filament ? YeffoPrint_Filament_Stock::save( [ 'filament_id' => $filament, 'grams' => $grams, 'full' => $tray['full'], 'tare' => self::EMPTY_TARE ], 'ams' ) : 0;
			if ( ! $id || is_wp_error( $id ) ) {
				return false;
			}
		} elseif ( null === $fits[0]['grams'] && null !== $grams ) {
			YeffoPrint_Filament_Stock::weigh( $id, [ 'grams' => $grams ], __( 'Read by the AMS', 'yeffoprint-core' ) );
		}
		if ( $read && self::is_full( $grams, $tray['full'] ) ) {
			update_option( self::FULL, array_values( array_unique( array_merge( self::full_ids(), [ $id ] ) ) ), false );
		}
		YeffoPrint_Filament_Stock::set_chip( $id, $tray['uuid'] );
		return ! is_wp_error( YeffoPrint_Filament_Stock::load( $id, $tray['slot'], true ) );
	}

	/** @return string[] */
	private static function words( string $text ): array {
		$words = preg_split( '/[^a-z0-9]+/', str_replace( 'grey', 'gray', strtolower( $text ) ), -1, PREG_SPLIT_NO_EMPTY ) ?: [];
		sort( $words );
		return array_values( array_unique( $words ) );
	}

	/** How far apart two colors are, 0 to 441. */
	private static function distance( string $a, string $b ): float {
		if ( ! preg_match( '/^#[0-9a-f]{6}$/i', $a ) || ! preg_match( '/^#[0-9a-f]{6}$/i', $b ) ) {
			return 441.0;
		}
		$sum = 0;
		foreach ( [ 1, 3, 5 ] as $i ) {
			$sum += ( hexdec( substr( $a, $i, 2 ) ) - hexdec( substr( $b, $i, 2 ) ) ) ** 2;
		}
		return sqrt( $sum );
	}

	/**
	 * Whether a Bambu color on the list is the one the AMS read. The type has
	 * to be the same; the color's name decides, less words the type already
	 * says ("Rose Gold Silk" in PLA Silk+). Without a name the shade does.
	 */
	public static function same_color( array $tray, string $brand, string $line, string $name, string $hex ): bool {
		if ( ! preg_match( '/^bambu/i', trim( $brand ) ) || self::words( $line ) !== self::words( $tray['line'] ) ) {
			return false;
		}
		$type = self::words( $line );
		$mine = array_values( array_diff( self::words( $name ), $type ) );
		$read = array_values( array_diff( self::words( $tray['color'] ), $type ) );
		return $read ? $mine === $read : self::distance( $hex, $tray['hex'] ) < 12;
	}

	private static function is_color( array $tray, int $filament_id ): bool {
		$meta = static fn( string $key ): string => (string) get_post_meta( $filament_id, $key, true );
		return self::same_color( $tray, $meta( YeffoPrint_Print_Meta::BRAND ), $meta( YeffoPrint_Print_Meta::LINE ), (string) get_post_field( 'post_title', $filament_id, 'raw' ), $meta( YeffoPrint_Print_Meta::HEX ) );
	}

	/** This color's post: one that's there, a hidden one brought back, or a new one. 0 when its name isn't known. */
	private static function filament( array $tray ): int {
		foreach ( [ 'publish', 'draft', 'private' ] as $status ) {
			foreach ( get_posts( [ 'post_type' => 'yp_filament', 'post_status' => $status, 'posts_per_page' => -1, 'fields' => 'ids' ] ) as $id ) {
				if ( self::is_color( $tray, (int) $id ) ) {
					if ( 'private' === $status ) {
						wp_update_post( [ 'ID' => $id, 'post_status' => 'publish' ] );
					}
					return (int) $id; // A draft was switched off by staff and stays that way.
				}
			}
		}
		$name = $tray['color'] ?: YeffoPrint_Filament_Colors::name_for( 'Bambu Lab', $tray['line'], $tray['hex'] );
		if ( '' === $name || '' === $tray['line'] || '' === $tray['hex'] ) {
			return 0;
		}
		$text = $tray['line'] . ' ' . $name;
		$cols = $tray['cols'] ?: [ $tray['hex'] ];
		// Same as the Add a spool form (views/filament-colors.js groupOf(), useColors()).
		$group = preg_match( '/silk/i', $text ) ? 'silk' : ( preg_match( '/matte/i', $text ) ? 'matte' : ( count( $cols ) > 1 || preg_match( '/galaxy|sparkle|marble|rainbow|gradient|glow|wood|metal|carbon|\bcf\b|dual|tri-?color/i', $text ) ? 'specialty' : 'solid' ) );
		$group = count( $cols ) > 1 ? 'specialty' : $group;
		$hex   = '#';
		foreach ( [ 1, 3, 5 ] as $at ) {
			$hex .= sprintf( '%02x', max( 20, (int) round( array_sum( array_map( static fn( string $c ): int => (int) hexdec( substr( $c, $at, 2 ) ), $cols ) ) / count( $cols ) ) ) );
		}
		$id = wp_insert_post( wp_slash( [
			'post_type'   => 'yp_filament',
			'post_status' => 'publish',
			'post_title'  => $name,
			'meta_input'  => [
				YeffoPrint_Print_Meta::HEX      => $hex,
				YeffoPrint_Print_Meta::FINISH   => $group,
				YeffoPrint_Print_Meta::BRAND    => 'Bambu Lab',
				YeffoPrint_Print_Meta::LINE     => $tray['line'],
				YeffoPrint_Print_Meta::IN_STOCK => true,
			],
		] ) );
		if ( $id ) {
			wp_schedule_single_event( time(), self::PHOTO, [ $id ] ); // The store can be slow; the printer's report can't wait.
		}
		return (int) $id;
	}

	/** The brand's own picture of a color that added itself. None found: shoppers see the swatch. */
	public static function add_photo( int $filament_id ): void {
		if ( 'yp_filament' !== get_post_type( $filament_id ) || get_post_meta( $filament_id, YeffoPrint_Print_Meta::IMAGE, true ) ) {
			return;
		}
		$brand = (string) get_post_meta( $filament_id, YeffoPrint_Print_Meta::BRAND, true );
		$name  = (string) get_post_field( 'post_title', $filament_id, 'raw' );
		$found = YeffoPrint_Filament_Photos::find( $brand, (string) get_post_meta( $filament_id, YeffoPrint_Print_Meta::LINE, true ), $name );
		if ( is_wp_error( $found ) || ! $found['exact'] ) {
			return;
		}
		$image = YeffoPrint_Print_Controller::copy_image( $found['photos'][0]['url'], $brand . ' ' . $name );
		if ( ! is_wp_error( $image ) ) {
			update_post_meta( $filament_id, YeffoPrint_Print_Meta::IMAGE, $image );
			if ( $found['focus'] ) {
				update_post_meta( $filament_id, YeffoPrint_Print_Meta::FOCUS, $found['focus'] );
			}
		}
	}

	/** Whether this printer's slots have ever come through. */
	public static function reported( string $printer ): bool {
		return (bool) array_intersect_key( self::state(), array_filter( YeffoPrint_Filament_Stock::slots(), static fn( string $p ): bool => $p === $printer ) );
	}

	/* ---------- Asking staff ---------- */

	/** Slots with a spool nobody has named yet, likeliest spools first. */
	public static function asks(): array {
		$out = [];
		foreach ( self::state() as $slot => $s ) {
			if ( empty( $s['ask'] ) ) {
				continue;
			}
			$scored = [];
			foreach ( YeffoPrint_Filament_Stock::spools() as $spool ) {
				if ( 'active' !== $spool['status'] || ( '' !== $spool['slot'] && $spool['slot'] !== $slot ) ) {
					continue;
				}
				$meta  = static fn( string $key ): string => (string) get_post_meta( $spool['filament_id'], $key, true );
				$score = self::distance( $meta( YeffoPrint_Print_Meta::HEX ), $s['hex'] );
				$name  = (string) get_post_field( 'post_title', $spool['filament_id'], 'raw' );
				if ( YeffoPrint_Print_Meta::material( [ 'name' => $name, 'line' => $meta( YeffoPrint_Print_Meta::LINE ) ] ) !== YeffoPrint_Print_Meta::material( [ 'name' => '', 'line' => $s['type'] . ' ' . $s['line'] ] ) ) {
					$score += 200;
				}
				// A chip means Bambu, no chip most likely another brand. A spool with its own chip would have been known.
				if ( $spool['chip'] || (bool) $s['uuid'] !== (bool) preg_match( '/^bambu/i', $meta( YeffoPrint_Print_Meta::BRAND ) ) ) {
					$score += 400;
				}
				$scored[ $spool['id'] ] = $score;
			}
			asort( $scored );
			$out[] = [
				'slot'   => $slot,
				'at'     => (int) $s['ask'],
				'told'   => (bool) $s['told'],
				'type'   => $s['line'] ?: $s['type'],
				'color'  => $s['color'],
				'hex'    => $s['hex'],
				'likely' => array_keys( array_slice( $scored, 0, 3, true ) ),
			];
		}
		return $out;
	}

	/** Whether the AMS calls this a full spool. It may have printed a little since. */
	public static function is_full( ?float $grams, int $full ): bool {
		return null !== $grams && $grams >= $full * 0.99;
	}

	/** @return int[] */
	private static function full_ids(): array {
		return array_map( 'intval', (array) get_option( self::FULL, [] ) );
	}

	/** Spools to ask about: new, or should they be weighed? @return int[] */
	public static function full_asks(): array {
		$ids = self::full_ids();
		return $ids ? array_values( array_filter( $ids, static fn( int $id ): bool => 'active' === ( YeffoPrint_Filament_Stock::spool( $id )['status'] ?? '' ) ) ) : [];
	}

	/** Staff said it's new, or weighed it. */
	public static function full_answered( int $spool_id ): bool {
		$ids = self::full_ids();
		if ( in_array( $spool_id, $ids, true ) ) {
			update_option( self::FULL, array_values( array_diff( $ids, [ $spool_id ] ) ), false );
		}
		return true;
	}

	/** Staff put this spool in this slot on the site. */
	public static function staff_loaded( string $slot, int $spool_id ): void {
		$all = self::state();
		$s   = $all[ $slot ] ?? null;
		if ( ! $s ) {
			return;
		}
		// Answering which spool a chip is on: remember it. Otherwise the slot may still hold the old one.
		if ( $s['ask'] && $s['uuid'] ) {
			YeffoPrint_Filament_Stock::set_chip( $spool_id, $s['uuid'] );
		}
		$all[ $slot ] = array_merge( $s, [ 'staff' => $s['ask'] ? 0 : time(), 'ask' => 0, 'told' => false ], $s['empty'] ? [] : [ 'spool' => $spool_id ] );
		update_option( self::OPTION, $all, false );
	}

	/** "Not tracking this one". */
	public static function skip( string $slot ): bool {
		$all = self::state();
		if ( isset( $all[ $slot ] ) ) {
			$all[ $slot ]['ask'] = 0;
			update_option( self::OPTION, $all, false );
		}
		return true;
	}
}
