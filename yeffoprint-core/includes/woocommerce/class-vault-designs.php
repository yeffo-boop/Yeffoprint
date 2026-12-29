<?php
/**
 * Special designs for the YeffoVault cases (Jeff, 2026-12-27: "Can we offer
 * specialty designs for a premium?", "Create a way in admin panel for me to
 * add these type of special designs across the fleet").
 *
 * A design is a filament for every part plus, if wanted, a picture on the
 * lid, a picture across the tray, a message inside the lid and a colored band
 * around the base. It is added once under Catalog > Special designs and shows
 * on every YeffoVault, now and later, because the art is fitted to whatever
 * lid the customer's slot counts make. The customer still picks the slots,
 * the finish and a front text; the design settles everything else.
 *
 * On a cart line the design becomes the ordinary picks and lid image, so the
 * order and its print file work as they do for a customer's own colors. What
 * only a design has (message, tray, band) travels in PRINT_DESIGN, frozen when
 * it is added, so changing or deleting a design never changes a past order.
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Vault_Designs {

	/** [ [ 'id' => 'd1', 'name', 'note', 'price', 'live', 'starts', 'parts', 'lid', 'tray', 'inside', 'thumb', 'skip' ], … ] in the order customers see them. */
	private const OPTION = 'yeffoprint_vault_designs';

	public const MAX         = 60;
	public const INSIDE_MAX  = 30;
	private const TIMEZONE   = 'America/Los_Angeles';

	/** Parts only a special design colors. The rest are YeffoPrint_Print_Vault::PARTS. */
	private const EXTRA_PARTS = [ 'rim', 'inside' ];

	/** What prints together, so shares the printer's spools. */
	private const PLATES = [
		'lid'  => [ 'lid', 'lettering', 'inside' ],
		'tray' => [ 'insert', 'ring3', 'ring10', 'ring30' ],
	];

	/* ---------- Saved designs ---------- */

	public static function all(): array {
		return array_values( array_map( [ __CLASS__, 'sanitize' ], array_filter( (array) get_option( self::OPTION, [] ), 'is_array' ) ) );
	}

	public static function find( string $id ): ?array {
		foreach ( self::all() as $design ) {
			if ( $design['id'] === $id ) {
				return $design;
			}
		}
		return null;
	}

	private static function sanitize( array $value ): array {
		$parts = [];
		foreach ( array_merge( array_keys( YeffoPrint_Print_Vault::PARTS ), self::EXTRA_PARTS ) as $part ) {
			$parts[ $part ] = absint( $value['parts'][ $part ] ?? 0 );
		}
		// Designs from before the 30 mL slots.
		$parts['ring30'] = $parts['ring30'] ?: $parts['ring10'];
		$live   = ! empty( $value['live'] );
		$starts = $live ? '' : self::sanitize_day( $value['starts'] ?? '' );
		if ( '' !== $starts && $starts <= wp_date( 'Y-m-d', null, new \DateTimeZone( self::TIMEZONE ) ) ) {
			// Its day came: on sale from here on, until someone switches it off.
			$live   = true;
			$starts = '';
		}
		return [
			'id'     => (string) preg_replace( '/[^a-z0-9]/', '', (string) ( $value['id'] ?? '' ) ),
			'name'   => mb_substr( trim( sanitize_text_field( (string) ( $value['name'] ?? '' ) ) ), 0, 40 ),
			'note'   => mb_substr( trim( sanitize_text_field( (string) ( $value['note'] ?? '' ) ) ), 0, 80 ),
			'price'  => max( 0.0, min( 500.0, round( (float) ( $value['price'] ?? 0 ), 2 ) ) ),
			'live'   => $live,
			// 'Y-m-d' a hidden design goes on sale by itself, at midnight Pacific like the giveaway weeks, or ''.
			'starts' => $starts,
			'parts'  => $parts,
			'lid'    => self::sanitize_picture( $value['lid'] ?? null ),
			'tray'   => self::sanitize_picture( $value['tray'] ?? null ),
			'inside' => mb_substr( trim( sanitize_text_field( (string) ( $value['inside'] ?? '' ) ) ), 0, self::INSIDE_MAX ),
			'thumb'  => absint( $value['thumb'] ?? 0 ),
			// Items it isn't offered on. New cases get every design.
			'skip'   => array_values( array_unique( array_filter( array_map( 'absint', (array) ( $value['skip'] ?? [] ) ) ) ) ),
		];
	}

	/** A real 'Y-m-d' date, or ''. */
	private static function sanitize_day( $value ): string {
		$day = is_string( $value ) ? \DateTimeImmutable::createFromFormat( '!Y-m-d', $value ) : false;
		return $day && $day->format( 'Y-m-d' ) === $value ? $value : '';
	}

	/** { image_id, scale, rotate, matches: [ { from, filament_id } ] }, or null for no picture. */
	private static function sanitize_picture( $value ): ?array {
		$image_id = is_array( $value ) ? absint( $value['image_id'] ?? 0 ) : 0;
		if ( ! $image_id ) {
			return null;
		}
		$style   = YeffoPrint_Print_Meta::sanitize_image_style( $value );
		$matches = [];
		foreach ( $style['matches'] ?? [] as $match ) {
			$matches[] = [ 'from' => $match['from'], 'filament_id' => $match['filament_id'] ];
		}
		return [ 'image_id' => $image_id, 'scale' => $style['scale'], 'rotate' => $style['rotate'], 'matches' => $matches ];
	}

	/** Adds a design, or replaces the one with the same id. Returns its id or a WP_Error that says what is missing. */
	public static function save( array $value ) {
		$design = self::sanitize( $value );
		$list   = self::all();
		$at     = '' !== $design['id'] ? array_search( $design['id'], array_column( $list, 'id' ), true ) : false;
		if ( '' !== $design['id'] && false === $at ) {
			return new \WP_Error( 'yeffoprint_vault_design_gone', __( 'That design was deleted.', 'yeffoprint-core' ), [ 'status' => 404 ] );
		}
		if ( '' === $design['name'] ) {
			return new \WP_Error( 'yeffoprint_vault_design_name', __( 'Give the design a name.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}
		if ( false === $at && count( $list ) >= self::MAX ) {
			return new \WP_Error( 'yeffoprint_vault_design_full', __( 'That’s as many designs as fit. Delete one first.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}
		foreach ( [ 'lid', 'tray' ] as $place ) {
			if ( $design[ $place ] && ! in_array( get_post_mime_type( $design[ $place ]['image_id'] ), [ 'image/png', 'image/jpeg', 'image/svg+xml' ], true ) ) {
				return new \WP_Error( 'yeffoprint_vault_design_image', __( 'Pictures have to be a PNG, JPG or SVG.', 'yeffoprint-core' ), [ 'status' => 400 ] );
			}
		}

		if ( false === $at ) {
			$next         = 1 + array_reduce( $list, static fn( int $most, array $d ): int => max( $most, (int) substr( $d['id'], 1 ) ), (int) get_option( self::OPTION . '_last', 0 ) );
			$design['id'] = 'd' . $next;
			// Numbers aren't used again, so a cart holding a deleted design never turns into another one.
			update_option( self::OPTION . '_last', $next, false );
			$list[] = $design;
		} else {
			$old         = $list[ $at ]['thumb'];
			$list[ $at ] = $design;
			if ( $old !== $design['thumb'] ) {
				self::delete_thumb( $old );
			}
		}
		if ( $design['thumb'] ) {
			update_post_meta( $design['thumb'], '_yp_vault_design_thumb', 1 );
		}
		update_option( self::OPTION, $list );
		return $design['id'];
	}

	/** Its pictures stay in the library: orders print from them. */
	public static function delete( string $id ): void {
		$list = self::all();
		foreach ( $list as $i => $design ) {
			if ( $design['id'] === $id ) {
				self::delete_thumb( $design['thumb'] );
				unset( $list[ $i ] );
			}
		}
		update_option( self::OPTION, array_values( $list ) );
	}

	/** Swaps a design with the one before it. */
	public static function move_up( string $id ): void {
		$list = self::all();
		$at   = array_search( $id, array_column( $list, 'id' ), true );
		if ( $at ) {
			[ $list[ $at - 1 ], $list[ $at ] ] = [ $list[ $at ], $list[ $at - 1 ] ];
			update_option( self::OPTION, $list );
		}
	}

	/** Only pictures the editor made itself. */
	private static function delete_thumb( int $image_id ): void {
		if ( $image_id && get_post_meta( $image_id, '_yp_vault_design_thumb', true ) ) {
			wp_delete_attachment( $image_id, true );
		}
	}

	/* ---------- Ready-made ones ---------- */

	/**
	 * Adds the designs Jeff asked for, each set once and hidden: Electric and
	 * Ghost, his giveaway cases (2026-12-27), then the space set (2026-12-29).
	 * After that they are his to price, edit, sell or delete under Catalog >
	 * Special designs. Called on init.
	 */
	public static function add_starters(): void {
		foreach ( [ '_starters' => 'starters', '_space' => 'space_set' ] as $option => $set ) {
			if ( get_option( self::OPTION . $option ) || ! post_type_exists( 'yp_filament' ) || ! add_option( self::OPTION . $option, 1 ) ) {
				continue;
			}
			foreach ( self::$set( self::pla_by_name() ) as $design ) {
				self::save( $design );
			}
		}
	}

	/** Filament name => id. Where two PLAs share a name, one that's in stock wins. */
	private static function pla_by_name(): array {
		$ids   = [];
		$stock = [];
		foreach ( YeffoPrint_Print_Meta::get_filaments( true ) as $filament ) {
			$name = $filament['name'];
			if ( YeffoPrint_Print_Vault::is_pla( $filament ) && ( ! isset( $ids[ $name ] ) || ( $filament['in_stock'] && ! $stock[ $name ] ) ) ) {
				$ids[ $name ]   = $filament['id'];
				$stock[ $name ] = $filament['in_stock'];
			}
		}
		return $ids;
	}

	private static function starter_parts( array $ids, array $names ): array {
		return array_map( static fn( string $name ): int => $ids[ $name ] ?? 0, $names );
	}

	/** colors = the picture's color => the filament it prints in. The piece's own filament = left bare, for gaps drawn in its color. */
	private static function starter_picture( array $ids, string $file, array $colors, int $scale = 100 ): array {
		$matches = [];
		foreach ( $colors as $from => $name ) {
			$matches[] = [ 'from' => $from, 'filament_id' => $ids[ $name ] ?? 0 ];
		}
		return [ 'image_id' => self::attach( $file, 'image/svg+xml' ), 'scale' => $scale, 'rotate' => 0, 'matches' => $matches ];
	}

	private static function starters( array $ids ): array {
		return [
			[
				'name'   => 'Electric',
				'note'   => 'Yellow and black with a lightning bolt',
				'price'  => 10,
				'parts'  => self::starter_parts( $ids, [ 'lid' => 'Yellow', 'lettering' => 'Yellow', 'base' => 'Yellow', 'name' => 'Black', 'insert' => 'Black', 'ring3' => 'Black', 'ring10' => 'Black', 'latch' => 'Black', 'rim' => 'Black', 'inside' => 'Black' ] ),
				'lid'    => self::starter_picture( $ids, 'electric-lid.svg', [ '#1d1d1f' => 'Black', '#d9262e' => 'Red' ] ),
				'tray'   => self::starter_picture( $ids, 'electric-tray.svg', [ '#f7c81e' => 'Yellow' ] ),
				'inside' => 'FULLY CHARGED',
				'thumb'  => self::attach( 'electric.jpg', 'image/jpeg' ),
			],
			[
				'name'   => 'Ghost',
				'note'   => 'Purple with friendly white ghosts',
				'price'  => 10,
				'parts'  => self::starter_parts( $ids, [ 'lid' => 'Purple', 'lettering' => 'Purple', 'base' => 'Purple', 'name' => 'White', 'insert' => 'Purple', 'ring3' => 'White', 'ring10' => 'White', 'latch' => 'Black', 'rim' => 'Black', 'inside' => 'White' ] ),
				'lid'    => self::starter_picture( $ids, 'ghost-lid.svg', [ '#f2f2ef' => 'White', '#1d1d1f' => 'Black' ] ),
				'inside' => 'BOO!',
				'thumb'  => self::attach( 'ghost.jpg', 'image/jpeg' ),
			],
		];
	}

	/** Our own drawings: no film's logos, characters, ships or lines, and it has to stay that way. */
	private static function space_set( array $ids ): array {
		return [
			[
				'name'   => 'Crossed Blades',
				'note'   => 'Black with a red and a blue energy blade',
				'price'  => 10,
				'parts'  => self::starter_parts( $ids, [ 'lid' => 'Black', 'lettering' => 'Black', 'base' => 'Black', 'name' => 'Red', 'insert' => 'Black', 'ring3' => 'Black', 'ring10' => 'Black', 'latch' => 'Cyan', 'rim' => 'Red', 'inside' => 'Red' ] ),
				'lid'    => self::starter_picture( $ids, 'blades-lid.svg', [ '#141414' => 'Black', '#ea1414' => 'Red', '#0086d6' => 'Cyan' ] ),
				'tray'   => self::starter_picture( $ids, 'blades-tray.svg', [ '#ea1414' => 'Red', '#0086d6' => 'Cyan' ], 140 ),
				'inside' => 'CHOOSE YOUR SIDE',
				'thumb'  => self::attach( 'blades.jpg', 'image/jpeg' ),
			],
			[
				'name'   => 'Light Speed',
				'note'   => 'Blue and black with a starfighter at full speed',
				'price'  => 10,
				'parts'  => self::starter_parts( $ids, [ 'lid' => 'Cyan', 'lettering' => 'Cyan', 'base' => 'Black', 'name' => 'White', 'insert' => 'Black', 'ring3' => 'Black', 'ring10' => 'Black', 'latch' => 'Black', 'rim' => 'White', 'inside' => 'White' ] ),
				'lid'    => self::starter_picture( $ids, 'speed-lid.svg', [ '#f7f7f5' => 'White', '#141414' => 'Black' ] ),
				'tray'   => self::starter_picture( $ids, 'speed-tray.svg', [ '#f7f7f5' => 'White' ], 140 ),
				'inside' => 'HOLD ON TIGHT',
				'thumb'  => self::attach( 'speed.jpg', 'image/jpeg' ),
			],
			[
				'name'   => 'Desert World',
				'note'   => 'Sand, orange and black with a ringed planet over the dunes',
				'price'  => 10,
				'parts'  => self::starter_parts( $ids, [ 'lid' => 'Matte Light Brown', 'lettering' => 'Matte Light Brown', 'base' => 'Matte Light Brown', 'name' => 'Black', 'insert' => 'Black', 'ring3' => 'Black', 'ring10' => 'Black', 'latch' => 'Black', 'rim' => 'Orange', 'inside' => 'Black' ] ),
				'lid'    => self::starter_picture( $ids, 'desert-lid.svg', [ '#c5a575' => 'Matte Light Brown', '#fd7c18' => 'Orange', '#141414' => 'Black' ] ),
				'tray'   => self::starter_picture( $ids, 'desert-tray.svg', [ '#fd7c18' => 'Orange' ], 140 ),
				'inside' => 'FAR FROM HOME',
				'thumb'  => self::attach( 'desert.jpg', 'image/jpeg' ),
			],
		];
	}

	/** Copies assets/vault/designs/{file} into the media library. */
	private static function attach( string $file, string $type ): int {
		$dir  = wp_upload_dir();
		$name = wp_unique_filename( $dir['path'], 'yeffovault-' . $file );
		if ( $dir['error'] || ! copy( YEFFOPRINT_CORE_PATH . 'assets/vault/designs/' . $file, $dir['path'] . '/' . $name ) ) {
			return 0;
		}
		$id = wp_insert_attachment( [ 'post_mime_type' => $type, 'post_title' => $name, 'post_status' => 'inherit' ], $dir['path'] . '/' . $name );
		if ( 'image/jpeg' === $type ) {
			require_once ABSPATH . 'wp-admin/includes/image.php';
			wp_update_attachment_metadata( $id, wp_generate_attachment_metadata( $id, $dir['path'] . '/' . $name ) );
		}
		return (int) $id;
	}

	/* ---------- Which case can have it ---------- */

	/** Why this design can't be sold on this item right now, or '' when it can. */
	public static function problem( array $design, int $print_id, ?array $filaments = null ): string {
		$settings  = YeffoPrint_Print_Vault::settings( $print_id );
		$filaments = $filaments ?? YeffoPrint_Print_Meta::get_filaments();
		if ( ! YeffoPrint_Print_Vault::is_case( $settings ) || in_array( $print_id, $design['skip'], true ) ) {
			return __( 'Turned off for this case', 'yeffoprint-core' );
		}
		foreach ( self::filament_ids( $design ) as $id ) {
			if ( ! isset( $filaments[ $id ] ) ) {
				return __( 'One of its filaments was removed', 'yeffoprint-core' );
			}
			if ( ! $filaments[ $id ]['in_stock'] ) {
				/* translators: %s: filament name */
				return sprintf( __( '%s is out of stock', 'yeffoprint-core' ), $filaments[ $id ]['name'] );
			}
			if ( ! YeffoPrint_Print_Vault::is_pla( $filaments[ $id ] ) ) {
				/* translators: %s: filament name */
				return sprintf( __( '%s isn’t PLA, so it can’t print with the rest', 'yeffoprint-core' ), $filaments[ $id ]['name'] );
			}
		}
		foreach ( array_keys( YeffoPrint_Print_Vault::PARTS ) as $part ) {
			if ( ! $design['parts'][ $part ] ) {
				/* translators: %s: part name */
				return sprintf( __( 'Pick a filament for: %s', 'yeffoprint-core' ), YeffoPrint_Print_Vault::PARTS[ $part ][0] );
			}
		}
		if ( '' !== $design['inside'] && ! $design['parts']['inside'] ) {
			return __( 'Pick a filament for the message inside the lid', 'yeffoprint-core' );
		}
		foreach ( self::PLATES as $place => $parts ) {
			if ( $design[ $place ] && ! array_filter( array_column( $design[ $place ]['matches'], 'filament_id' ) ) ) {
				return 'lid' === $place ? __( 'Pick filaments for the lid picture', 'yeffoprint-core' ) : __( 'Pick filaments for the tray picture', 'yeffoprint-core' );
			}
			if ( count( self::plate_ids( $design, $place ) ) > $settings['max_colors'] ) {
				/* translators: %d: number of colors */
				return sprintf( 'lid' === $place ? __( 'The lid uses more than %d colors', 'yeffoprint-core' ) : __( 'The tray uses more than %d colors', 'yeffoprint-core' ), $settings['max_colors'] );
			}
		}
		return '';
	}

	/** Every filament the design prints in. */
	private static function filament_ids( array $design ): array {
		$parts = $design['parts'];
		if ( '' === $design['inside'] ) {
			unset( $parts['inside'] );
		}
		$ids = array_values( $parts );
		foreach ( [ 'lid', 'tray' ] as $place ) {
			$ids = array_merge( $ids, array_column( $design[ $place ]['matches'] ?? [], 'filament_id' ) );
		}
		return array_values( array_unique( array_filter( $ids ) ) );
	}

	/** The filaments one printed piece needs. */
	private static function plate_ids( array $design, string $place ): array {
		$ids = array_column( $design[ $place ]['matches'] ?? [], 'filament_id' );
		foreach ( self::PLATES[ $place ] as $part ) {
			if ( 'inside' !== $part || '' !== $design['inside'] ) {
				$ids[] = $design['parts'][ $part ];
			}
		}
		return array_values( array_unique( array_filter( $ids ) ) );
	}

	/** The designs a customer can pick on this item, ready for the page and its live preview. */
	public static function for_item( int $print_id ): array {
		$designs = array_filter( self::all(), static fn( array $d ): bool => $d['live'] );
		if ( ! $designs || ! YeffoPrint_Print_Vault::is_case( YeffoPrint_Print_Vault::settings( $print_id ) ) ) {
			return [];
		}
		$filaments = YeffoPrint_Print_Meta::get_filaments();
		$out       = [];
		foreach ( $designs as $design ) {
			if ( '' === self::problem( $design, $print_id, $filaments ) ) {
				$out[] = self::payload( $design, $filaments );
			}
		}
		return $out;
	}

	/** Filaments and picture addresses filled in. */
	private static function payload( array $design, array $filaments ): array {
		$used = [];
		foreach ( self::filament_ids( $design ) as $id ) {
			if ( isset( $filaments[ $id ] ) ) {
				$used[ $id ] = array_intersect_key( $filaments[ $id ], [ 'name' => 1, 'hex' => 1, 'finish' => 1 ] );
			}
		}
		return [
			'id'        => $design['id'],
			'name'      => $design['name'],
			'note'      => $design['note'],
			'price'     => $design['price'],
			'thumb_url' => $design['thumb'] ? (string) wp_get_attachment_image_url( $design['thumb'], 'medium_large' ) : '',
			'parts'     => array_filter( $design['parts'] ),
			'lid'       => self::picture_payload( $design['lid'] ),
			'tray'      => self::picture_payload( $design['tray'] ),
			'inside'    => $design['inside'],
			'filaments' => (object) $used,
			'wait'      => YeffoPrint_Filament_Orders::longest( self::filament_ids( $design ) ),
		];
	}

	private static function picture_payload( ?array $picture ): ?array {
		$url = $picture ? (string) wp_get_attachment_url( $picture['image_id'] ) : '';
		return '' !== $url ? array_merge( $picture, [ 'url' => $url ] ) : null;
	}

	/* ---------- Cart ---------- */

	/**
	 * A picked design as cart data: [ 'picks' => like resolve_picks(), 'addons'
	 * => like resolve_addons(), 'design' => the PRINT_DESIGN value ], or a WP_Error.
	 */
	public static function resolve( string $id, int $print_id, string $size, string $front_text ) {
		$design    = self::find( $id );
		$filaments = YeffoPrint_Print_Meta::get_filaments();
		if ( ! $design || ! $design['live'] || '' !== self::problem( $design, $print_id, $filaments ) ) {
			return new \WP_Error( 'yeffoprint_vault_design_gone', __( 'That design isn’t available right now. Pick another one, or build your own.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}

		$pick = static fn( int $filament_id ): array => [
			'filament_id' => $filament_id,
			'name'        => YeffoPrint_Print_Meta::filament_label( $filaments[ $filament_id ] ),
			'hex'         => $filaments[ $filament_id ]['hex'],
		];
		$matches = static function ( ?array $picture ) use ( $pick ): array {
			return array_map( static fn( array $m ): array => array_merge( [ 'from' => $m['from'], 'name' => '', 'hex' => '' ], $m['filament_id'] ? $pick( $m['filament_id'] ) : [ 'filament_id' => 0 ] ), $picture['matches'] ?? [] );
		};

		// Named as this item names its parts.
		$names = array_column( YeffoPrint_Print_Meta::get_slots( $print_id ), 'name', 'part' );
		$skip  = YeffoPrint_Print_Vault::unused_parts( $size, $front_text );
		$picks = [];
		foreach ( YeffoPrint_Print_Vault::PARTS as $part => $info ) {
			if ( isset( $names[ $part ] ) && ! in_array( $part, $skip, true ) ) {
				$picks[] = array_merge( [ 'slot' => $names[ $part ], 'extra' => 0.0, 'part' => $part ], $pick( $design['parts'][ $part ] ) );
			}
		}

		$tray = self::picture_payload( $design['tray'] );
		return [
			'picks'  => $picks,
			'addons' => [
				'text'        => '',
				'text_color'  => null,
				'image_id'    => $design['lid']['image_id'] ?? 0,
				'image_color' => null,
				'image_style' => $design['lid'] ? [ 'scale' => $design['lid']['scale'], 'rotate' => $design['lid']['rotate'], 'mode' => 'match', 'palette' => [], 'matches' => $matches( $design['lid'] ) ] : null,
			],
			'design' => [
				'id'           => $design['id'],
				'name'         => $design['name'],
				'price'        => $design['price'],
				'rim'          => $design['parts']['rim'] ? $pick( $design['parts']['rim'] ) : null,
				'inside'       => $design['inside'],
				'inside_color' => '' !== $design['inside'] ? $pick( $design['parts']['inside'] ) : null,
				'tray'         => $tray ? [ 'url' => $tray['url'], 'scale' => $tray['scale'], 'matches' => $matches( $design['tray'] ) ] : null,
			],
		];
	}

	/** What the design adds to the case: today's price, or the price it was added at once it's gone. */
	public static function price( array $line ): float {
		$design = self::find( (string) ( $line['id'] ?? '' ) );
		return $design ? $design['price'] : (float) ( $line['price'] ?? 0 );
	}

	/* ---------- Dashboard ---------- */

	public static function admin_payload(): array {
		$filaments = YeffoPrint_Print_Meta::get_filaments( true );
		$items     = [];
		foreach ( get_posts( [ 'post_type' => 'yp_print', 'post_status' => [ 'publish', 'draft' ], 'posts_per_page' => -1, 'orderby' => 'menu_order', 'order' => 'ASC', 'meta_key' => YeffoPrint_Print_Vault::META ] ) as $post ) {
			$settings = YeffoPrint_Print_Vault::settings( $post->ID );
			if ( YeffoPrint_Print_Vault::is_case( $settings ) ) {
				$items[] = [
					'id'         => $post->ID,
					'title'      => $post->post_title,
					'live'       => 'publish' === $post->post_status,
					'url'        => (string) get_permalink( $post->ID ),
					'style'      => $settings['style'],
					'holds'      => $settings['holds'],
					'max_colors' => $settings['max_colors'],
				];
			}
		}
		$designs = [];
		foreach ( self::all() as $design ) {
			$problems = [];
			foreach ( $items as $item ) {
				$problem = self::problem( $design, $item['id'], $filaments );
				if ( '' !== $problem ) {
					$problems[ $item['id'] ] = $problem;
				}
			}
			$designs[] = array_merge( $design, [
				'thumb_url' => $design['thumb'] ? (string) wp_get_attachment_image_url( $design['thumb'], 'medium_large' ) : '',
				'lid'       => self::picture_payload( $design['lid'] ),
				'tray'      => self::picture_payload( $design['tray'] ),
				'problems'  => (object) $problems,
			] );
		}
		$labels = array_map( static fn( array $info ): string => $info[0], YeffoPrint_Print_Vault::PARTS );
		return [
			'designs'    => $designs,
			'items'      => $items,
			'parts'      => $labels,
			'inside_max' => self::INSIDE_MAX,
			'photo'      => YeffoPrint_Vault_Photo::settings(),
			'filaments'  => array_values( array_filter( $filaments, [ 'YeffoPrint_Print_Vault', 'is_pla' ] ) ),
		];
	}
}
