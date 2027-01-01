<?php
/**
 * Filament tracker: what paid orders still need, and the longer wait shoppers
 * see on a color that's running low.
 *
 *   free = grams left on every spool of a color - grams paid orders still need
 *
 * free under the cutoff puts the extra wait on that color; at or over it, the
 * wait clears. A wait set (or switched off) by hand wins until it goes back to
 * automatic. A color with no spools in the tracker, or with one nobody has
 * weighed, is never given a wait automatically. The color stays orderable
 * either way: only switching it off, or having no spool on the list, stops it.
 *
 * Nothing is stored as "held". What orders need is worked out from the open
 * paid orders each time, so a cancelled or shipped order lets go by itself.
 * "Printed" on an item ( PRINTED ) lets go of it earlier and, when no printer
 * reports what it used, takes its grams off the spools. An order that ships
 * without anyone pressing it does the same.
 *
 * Grams per part, first one that exists:
 *  1. what staff typed in ( PART_GRAMS on the 3D print, "size" => part => g )
 *  2. a YeffoVault or a stacking bin: worked out from its slots or its size
 *     (YeffoPrint_Print_Vault::part_grams(), YeffoPrint_Print_Bins::part_grams()),
 *     times staff's correction for that item (YeffoPrint_Print_Estimate::SCALE)
 *  3. a case with a 3D model: its sliced weight split by the model's own parts
 *  4. an item with a single color: its sliced weight
 * Otherwise the part has no grams, and every screen says so.
 *
 * The wait an order was placed with is frozen on its line ( WAIT ), the
 * longest of its colors, never the sum.
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Filament_Orders {

	/* yp_filament */
	/** Extra business days right now (0 = normal), whoever set it. */
	public const EXTRA_DAYS = '_yp_filament_extra_days';
	/** auto | on | off */
	public const WAIT_MODE  = '_yp_filament_wait_mode';
	/** Its own reorder point in grams ('' = the shared one). */
	public const REORDER_AT = '_yp_filament_reorder_at';
	/** { qty, at }: spools ordered and not here yet. */
	public const ON_ORDER   = '_yp_filament_on_order';

	/* yp_print */
	public const PART_GRAMS = '_yp_print_part_grams';

	/* Order lines */
	public const WAIT    = '_yp_filament_wait';
	public const PRINTED = '_yp_filament_printed';

	/** Lid text, a lid picture's color, a design's extras: small, and not worth asking for. */
	private const DETAIL_GRAMS = 3.0;

	private const CRON_HOOK    = 'yeffoprint_filament_hourly';
	private const ALERT_OPTION = 'yeffoprint_filament_alerted';

	private static bool $changed = false;

	public function __construct() {
		add_action( 'init', [ $this, 'register_meta' ] );
		add_action( 'init', [ __CLASS__, 'ensure_scheduled' ] );
		add_action( self::CRON_HOOK, [ __CLASS__, 'hourly' ] );
		add_action( 'woocommerce_order_status_changed', [ $this, 'on_status' ], 20, 4 );
		add_action( 'woocommerce_order_refunded', [ __CLASS__, 'changed' ] );
		add_action( 'woocommerce_saved_order_items', [ __CLASS__, 'changed' ] );
		add_action( 'shutdown', [ __CLASS__, 'flush' ] );
	}

	public function register_meta(): void {
		// Read by the dashboard; only this class writes them.
		foreach ( [ self::EXTRA_DAYS => [ 'integer', 0 ], self::WAIT_MODE => [ 'string', 'auto' ] ] as $key => [ $type, $default ] ) {
			register_post_meta( 'yp_filament', $key, [
				'type'          => $type,
				'single'        => true,
				'default'       => $default,
				'show_in_rest'  => true,
				'auth_callback' => static fn(): bool => current_user_can( 'manage_options' ),
			] );
		}
	}

	public static function ensure_scheduled(): void {
		if ( ! wp_next_scheduled( self::CRON_HOOK ) ) {
			wp_schedule_event( time() + 300, 'hourly', self::CRON_HOOK );
		}
	}

	/** Paid and not finished. is_paid() misses three of these. */
	public static function open_statuses(): array {
		return [ 'processing', YeffoPrint_Order_Production_Status::STATUS, YeffoPrint_Order_Curing_Status::STATUS, YeffoPrint_Order_Preparing_Status::STATUS ];
	}

	/* ---------- The wait ---------- */

	/** Extra business days on one filament right now. */
	public static function days( int $filament_id ): int {
		return max( 0, (int) get_post_meta( $filament_id, self::EXTRA_DAYS, true ) );
	}

	/** The longest wait among these filaments. */
	public static function longest( array $filament_ids ): int {
		return $filament_ids ? max( array_map( [ __CLASS__, 'days' ], $filament_ids ) ) : 0;
	}

	public static function wait_text( int $days ): string {
		/* translators: %d: business days */
		return sprintf( _n( 'Ships in about %d extra day', 'Ships in about %d extra days', $days, 'yeffoprint-core' ), $days );
	}

	/** Cart keys renamed to the order snapshot's, so one function reads both. */
	private static function cart_print( array $cart_item ): array {
		return [
			'id'          => (int) $cart_item[ YeffoPrint_Cart_Item_Keys::PRINT_ID ],
			'size'        => (string) ( $cart_item[ YeffoPrint_Cart_Item_Keys::PRINT_SIZE ] ?? '' ),
			'colors'      => (array) ( $cart_item[ YeffoPrint_Cart_Item_Keys::PRINT_COLORS ] ?? [] ),
			'text_color'  => $cart_item[ YeffoPrint_Cart_Item_Keys::PRINT_TEXT_COLOR ] ?? null,
			'image_color' => $cart_item[ YeffoPrint_Cart_Item_Keys::PRINT_IMAGE_COLOR ] ?? null,
			'image_style' => $cart_item[ YeffoPrint_Cart_Item_Keys::PRINT_IMAGE_STYLE ] ?? null,
			'design'      => $cart_item[ YeffoPrint_Cart_Item_Keys::PRINT_DESIGN ] ?? null,
		];
	}

	/** Wait on one cart line, 0 for anything that isn't a 3D print. */
	public static function cart_item_days( array $cart_item ): int {
		return empty( $cart_item[ YeffoPrint_Cart_Item_Keys::PRINT_ID ] ) ? 0 : self::longest( self::filament_ids( self::cart_print( $cart_item ) ) );
	}

	/** Longest wait in the cart. */
	public static function cart_days(): int {
		$days = 0;
		foreach ( function_exists( 'WC' ) && WC()->cart ? WC()->cart->get_cart() : [] as $cart_item ) {
			$days = max( $days, self::cart_item_days( $cart_item ) );
		}
		return $days;
	}

	/** Freezes the wait on a new order line, with a row the customer sees too (order page, emails). */
	public static function freeze( \WC_Order_Item_Product $item, array $values ): void {
		$days = self::cart_item_days( $values );
		if ( $days ) {
			$item->update_meta_data( self::WAIT, $days );
			$item->update_meta_data( __( 'Extra time', 'yeffoprint-core' ), self::wait_text( $days ) );
		}
	}

	/* ---------- What a print uses ---------- */

	/** Every color choice of a print: [ filament id, part key, slot name, what kind ]. */
	private static function uses( array $print ): array {
		$uses = [];
		foreach ( (array) ( $print['colors'] ?? [] ) as $pick ) {
			$uses[] = [ (int) ( $pick['filament_id'] ?? 0 ), (string) ( $pick['part'] ?? '' ), (string) ( $pick['slot'] ?? '' ), 'part' ];
		}
		$design  = is_array( $print['design'] ?? null ) ? $print['design'] : [];
		$details = [ $print['text_color'] ?? null, $print['image_color'] ?? null, $design['rim'] ?? null, $design['inside_color'] ?? null ];
		foreach ( [ $print['image_style']['matches'] ?? [], $design['tray']['matches'] ?? [] ] as $matches ) {
			$details = array_merge( $details, (array) $matches );
		}
		foreach ( $details as $pick ) {
			if ( ! empty( $pick['filament_id'] ) ) {
				$uses[] = [ (int) $pick['filament_id'], '', '', 'detail' ];
			}
		}
		return array_values( array_filter( $uses, static fn( array $u ): bool => $u[0] > 0 ) );
	}

	/** @return int[] */
	public static function filament_ids( array $print ): array {
		return array_values( array_unique( array_column( self::uses( $print ), 0 ) ) );
	}

	/** Typed-in grams: size (or '*') => part name => grams. */
	public static function saved_grams( int $print_id ): array {
		$out = [];
		foreach ( (array) get_post_meta( $print_id, self::PART_GRAMS, true ) as $size => $parts ) {
			foreach ( is_array( $parts ) ? $parts : [] as $part => $grams ) {
				if ( is_numeric( $grams ) && $grams >= 0 ) {
					$out[ (string) $size ][ (string) $part ] = round( min( 20000.0, (float) $grams ), 1 );
				}
			}
		}
		return $out;
	}

	/** Which part of a case model a color choice is, from its name. '' when it isn't one. */
	private static function model_part( string $name ): string {
		$name = strtolower( $name );
		foreach ( [ 'insert' => 'insert', 'latch' => 'latch', 'hinge' => 'latch', 'lid' => 'lid', 'base' => 'base', 'box' => 'base' ] as $word => $part ) {
			if ( str_contains( $name, $word ) ) {
				return $part;
			}
		}
		return '';
	}

	/**
	 * Grams of each color choice for one of these prints: name => grams, null
	 * for a part nobody has grams for.
	 *
	 * @param array<int,array{name:string,part:string}> $slots the item's color choices
	 */
	public static function part_grams( int $print_id, string $size, array $slots ): array {
		$typed  = self::saved_grams( $print_id )[ '' !== $size ? $size : '*' ] ?? [];
		$vault  = YeffoPrint_Print_Vault::settings( $print_id ) ? YeffoPrint_Print_Vault::part_grams( $size ) : null;
		$vault  = YeffoPrint_Print_Bins::settings( $print_id ) ? YeffoPrint_Print_Bins::part_grams( $size ) : $vault;
		$vault  = YeffoPrint_Print_Scan::settings( $print_id ) ? YeffoPrint_Print_Scan::part_grams( $print_id, $size ) : $vault;
		$vault  = YeffoPrint_Print_Kit::settings( $print_id ) ? YeffoPrint_Print_Kit::part_grams( $print_id, $size ) : $vault;
		$scale  = YeffoPrint_Print_Estimate::scale( $print_id );
		$packed = null === $vault ? YeffoPrint_Print_Parcel::measure( $print_id, $size ) : null;
		$total  = $packed ? $packed['oz'] * 28.3495 : 0.0;
		$models = YeffoPrint_Print_Meta::sanitize_size_models( get_post_meta( $print_id, YeffoPrint_Print_Meta::SIZE_MODELS, true ) );
		$split  = self::model_shares()[ $models[ '' !== $size ? $size : '*' ] ?? '' ] ?? [];

		$out = [];
		foreach ( $slots as $slot ) {
			$name = (string) $slot['name'];
			$part = (string) ( $slot['part'] ?? '' );
			if ( isset( $typed[ $name ] ) ) {
				$out[ $name ] = $typed[ $name ];
			} elseif ( null !== $vault ) {
				$out[ $name ] = $vault ? round( ( $vault[ $part ] ?? 1.0 ) * $scale, 1 ) : null; // The front text's plate, or the name on a bin: about a gram.
			} elseif ( $total && 1 === count( $slots ) ) {
				$out[ $name ] = round( $total, 1 );
			} elseif ( $total && isset( $split[ $part ] ) ) {
				$out[ $name ] = round( $total * $split[ $part ], 1 );
			} elseif ( $total && isset( $split[ self::model_part( $name ) ] ) ) {
				$out[ $name ] = round( $total * $split[ self::model_part( $name ) ], 1 );
			} else {
				$out[ $name ] = null;
			}
		}
		return $out;
	}

	private static function model_shares(): array {
		static $shares = null;
		$shares = $shares ?? require YEFFOPRINT_CORE_PATH . 'includes/data/print-part-shares.php';
		return $shares;
	}

	/**
	 * What one line of an order needs in all.
	 *
	 * @return array{grams:array<int,float>,missing:string[],qty:int}|null null when it isn't a 3D print
	 */
	public static function item_needs( \WC_Order_Item_Product $item ): ?array {
		$print = json_decode( (string) $item->get_meta( '_yp_print_snapshot', true ), true );
		if ( ! is_array( $print ) || empty( $print['id'] ) ) {
			return null;
		}
		$order = $item->get_order();
		$qty   = max( 0, $item->get_quantity() - ( $order ? abs( (int) $order->get_qty_refunded_for_item( $item->get_id() ) ) : 0 ) );
		$uses  = self::uses( $print );
		$slots = [];
		foreach ( $uses as $use ) {
			if ( 'part' === $use[3] ) {
				$slots[] = [ 'name' => $use[2], 'part' => $use[1] ];
			}
		}
		$each    = self::part_grams( (int) $print['id'], (string) ( $print['size'] ?? '' ), $slots );
		$grams   = [];
		$missing = [];
		foreach ( $uses as [ $id, , $name, $kind ] ) {
			$g = 'detail' === $kind ? self::DETAIL_GRAMS : $each[ $name ];
			if ( null === $g ) {
				$missing[] = $name;
			}
			$grams[ $id ] = round( ( $grams[ $id ] ?? 0 ) + (float) $g * $qty, 1 );
		}
		return [ 'grams' => $grams, 'missing' => $missing, 'qty' => $qty ];
	}

	/** { at, taken } once an item was marked printed, else null. */
	public static function printed( \WC_Order_Item $item ): ?array {
		$printed = json_decode( (string) $item->get_meta( self::PRINTED, true ), true );
		return is_array( $printed ) ? $printed : null;
	}

	/**
	 * Every 3D print on an open paid order that hasn't been marked printed,
	 * oldest order first.
	 */
	public static function to_print(): array {
		$out = [];
		$orders = wc_get_orders( [ 'type' => 'shop_order', 'status' => self::open_statuses(), 'limit' => -1, 'orderby' => 'date', 'order' => 'ASC' ] );
		foreach ( $orders as $order ) {
			foreach ( $order->get_items() as $item ) {
				$needs = $item instanceof \WC_Order_Item_Product ? self::item_needs( $item ) : null;
				if ( ! $needs || ! $needs['qty'] || self::printed( $item ) ) {
					continue;
				}
				$print = json_decode( (string) $item->get_meta( '_yp_print_snapshot', true ), true );
				$out[] = [
					'order_id' => $order->get_id(),
					'number'   => (string) $order->get_order_number(),
					'item_id'  => $item->get_id(),
					'print_id' => (int) $print['id'],
					'title'    => (string) ( $print['title'] ?? $item->get_name() ),
					'size'     => (string) ( $print['size'] ?? '' ),
					'qty'      => $needs['qty'],
					'needs'    => $needs['grams'],
					'missing'  => $needs['missing'],
				];
			}
		}
		return $out;
	}

	/** Grams open orders need per filament. */
	private static function held( array $to_print ): array {
		$held = [];
		foreach ( $to_print as $row ) {
			foreach ( $row['needs'] as $id => $grams ) {
				$held[ $id ] = round( ( $held[ $id ] ?? 0 ) + $grams, 1 );
			}
		}
		return $held;
	}

	/* ---------- Printed ---------- */

	/**
	 * Marks one line printed. $take also takes its grams off the spools, for
	 * when no printer has done that already.
	 *
	 * @return true|\WP_Error
	 */
	public static function mark_printed( int $order_id, int $item_id, bool $take ) {
		$order = wc_get_order( $order_id );
		$item  = $order ? $order->get_item( $item_id ) : null;
		$needs = $item instanceof \WC_Order_Item_Product ? self::item_needs( $item ) : null;
		if ( ! $needs ) {
			return new \WP_Error( 'yeffoprint_filament', __( 'That 3D print was not found on the order.', 'yeffoprint-core' ), [ 'status' => 404 ] );
		}
		if ( self::printed( $item ) ) {
			return true;
		}
		$round = (int) $item->get_meta( self::PRINTED . '_round' ) + 1;
		$taken = [];
		if ( $take ) {
			/* translators: 1: print name, 2: order number */
			$note = sprintf( __( '%1$s, order %2$s', 'yeffoprint-core' ), $item->get_name(), $order->get_order_number() );
			foreach ( $needs['grams'] as $id => $grams ) {
				$taken = array_merge( $taken, YeffoPrint_Filament_Stock::take( $id, $grams, $note, $order_id, "item:{$item_id}:{$round}:{$id}" ) );
			}
		}
		$item->update_meta_data( self::PRINTED . '_round', $round );
		$item->update_meta_data( self::PRINTED, wp_json_encode( [ 'at' => time(), 'taken' => $taken ] ) );
		$item->delete_meta_data( YeffoPrint_Print_Jobs::STARTED );
		$item->save();
		// Read again, so it sees the mark just saved.
		YeffoPrint_Order_Print_Progress::print_done( wc_get_order( $order_id ), $item->get_name() );
		self::changed();
		return true;
	}

	/** @return true|\WP_Error */
	public static function undo_printed( int $order_id, int $item_id ) {
		$order   = wc_get_order( $order_id );
		$item    = $order ? $order->get_item( $item_id ) : null;
		$printed = $item ? self::printed( $item ) : null;
		if ( ! $printed ) {
			return new \WP_Error( 'yeffoprint_filament', __( 'That 3D print isn’t marked printed.', 'yeffoprint-core' ), [ 'status' => 404 ] );
		}
		$item->delete_meta_data( self::PRINTED );
		$item->save();
		/* translators: %s: order number */
		YeffoPrint_Filament_Stock::give_back( (array) ( $printed['taken'] ?? [] ), sprintf( __( 'Printed undone, order %s', 'yeffoprint-core' ), $order->get_order_number() ), $order_id );
		YeffoPrint_Order_Print_Progress::print_undone( wc_get_order( $order_id ), $item->get_name() );
		self::changed();
		return true;
	}

	/** An order that ships without anyone pressing Printed was printed all the same. */
	public function on_status( $order_id, string $from, string $to, $order = null ): void {
		self::changed();
		if ( ! in_array( $from, self::open_statuses(), true ) || ! in_array( $to, [ YeffoPrint_Order_Shipment_Status::STATUS, 'completed' ], true ) ) {
			return;
		}
		$since = (int) get_option( YeffoPrint_Filament_Stock::SINCE_OPTION, 0 );
		$order = $order instanceof \WC_Order ? $order : wc_get_order( $order_id );
		$paid  = $order ? $order->get_date_paid() : null;
		if ( ! $since || ! $paid ) {
			return;
		}
		$take = $paid->getTimestamp() >= $since && ! YeffoPrint_Filament_Stock::connected();
		foreach ( $order->get_items() as $item ) {
			if ( $item instanceof \WC_Order_Item_Product && $item->get_meta( '_yp_print_snapshot', true ) && ! self::printed( $item ) ) {
				self::mark_printed( $order->get_id(), $item->get_id(), $take );
			}
		}
	}

	/** An order page line: what it uses, its frozen wait and whether it's printed. Null when it isn't a 3D print. */
	public static function order_payload( \WC_Order_Item_Product $item ): ?array {
		$needs = self::item_needs( $item );
		if ( ! $needs ) {
			return null;
		}
		$order   = $item->get_order();
		$printed = self::printed( $item );
		return [
			'wait'      => (int) $item->get_meta( self::WAIT ),
			'needs'     => array_map( static fn( int $id ): array => [
				'id'    => $id,
				'name'  => (string) get_post_field( 'post_title', $id, 'raw' ) ?: __( 'Removed filament', 'yeffoprint-core' ),
				'hex'   => YeffoPrint_Print_Meta::sanitize_hex( get_post_meta( $id, YeffoPrint_Print_Meta::HEX, true ) ),
				'grams' => $needs['grams'][ $id ],
			], array_keys( $needs['grams'] ) ),
			'missing'   => $needs['missing'],
			'printed'   => $printed ? gmdate( 'c', (int) $printed['at'] ) : '',
			'open'      => $order && in_array( $order->get_status(), self::open_statuses(), true ),
			'connected' => YeffoPrint_Filament_Stock::connected(),
			'tracking'  => (bool) get_option( YeffoPrint_Filament_Stock::SINCE_OPTION ),
		];
	}

	/* ---------- Ordering more ---------- */

	public static function on_order( int $filament_id ): array {
		$saved = get_post_meta( $filament_id, self::ON_ORDER, true );
		return is_array( $saved ) && ! empty( $saved['qty'] ) ? [ 'qty' => (int) $saved['qty'], 'at' => gmdate( 'c', (int) $saved['at'] ) ] : [ 'qty' => 0, 'at' => '' ];
	}

	/** 0 = nothing on the way. */
	public static function set_on_order( int $filament_id, int $qty ): bool {
		if ( $qty > 0 ) {
			update_post_meta( $filament_id, self::ON_ORDER, [ 'qty' => min( 99, $qty ), 'at' => time() ] );
		} else {
			delete_post_meta( $filament_id, self::ON_ORDER );
		}
		self::changed();
		return true;
	}

	/** A new spool was added: one fewer on the way. */
	public static function arrived( int $filament_id ): void {
		$saved = get_post_meta( $filament_id, self::ON_ORDER, true );
		if ( is_array( $saved ) && ! empty( $saved['qty'] ) ) {
			if ( (int) $saved['qty'] > 1 ) {
				$saved['qty'] = (int) $saved['qty'] - 1;
				update_post_meta( $filament_id, self::ON_ORDER, $saved );
			} else {
				delete_post_meta( $filament_id, self::ON_ORDER );
			}
		}
	}

	/** @return true|\WP_Error */
	public static function save_filament( int $filament_id, array $in ) {
		if ( 'yp_filament' !== get_post_type( $filament_id ) ) {
			return new \WP_Error( 'yeffoprint_filament', __( 'That filament was not found.', 'yeffoprint-core' ), [ 'status' => 404 ] );
		}
		if ( isset( $in['mode'] ) && in_array( $in['mode'], [ 'auto', 'on', 'off' ], true ) ) {
			update_post_meta( $filament_id, self::WAIT_MODE, $in['mode'] );
		}
		if ( array_key_exists( 'reorder_at', $in ) ) {
			if ( is_numeric( $in['reorder_at'] ) ) {
				update_post_meta( $filament_id, self::REORDER_AT, max( 0, min( 20000, (int) $in['reorder_at'] ) ) );
			} else {
				delete_post_meta( $filament_id, self::REORDER_AT );
			}
		}
		self::changed();
		return true;
	}

	/** One size's typed-in grams, part => grams; a blank part goes back to the worked-out number. @return true|\WP_Error */
	public static function save_part_grams( int $print_id, string $size, array $parts ) {
		if ( 'yp_print' !== get_post_type( $print_id ) ) {
			return new \WP_Error( 'yeffoprint_filament', __( 'That 3D print was not found.', 'yeffoprint-core' ), [ 'status' => 404 ] );
		}
		$names = array_column( YeffoPrint_Print_Meta::get_slots( $print_id ), 'name' );
		$sizes = YeffoPrint_Print_Meta::get_sizes( $print_id ) ?: [ '*' ];
		if ( ! in_array( $size, $sizes, true ) ) {
			return new \WP_Error( 'yeffoprint_filament', __( 'That size was not found.', 'yeffoprint-core' ), [ 'status' => 404 ] );
		}
		$saved = self::saved_grams( $print_id );
		$saved[ $size ] = [];
		foreach ( $parts as $name => $grams ) {
			if ( in_array( (string) $name, $names, true ) && is_numeric( $grams ) && $grams >= 0 ) {
				$saved[ $size ][ (string) $name ] = round( min( 20000.0, (float) $grams ), 1 );
			}
		}
		update_post_meta( $print_id, self::PART_GRAMS, wp_slash( array_filter( $saved ) ) );
		self::changed();
		return true;
	}

	/* ---------- Keeping it all right ---------- */

	/** Something moved: work the waits out again once this request is done. */
	public static function changed(): void {
		self::$changed = true;
		YeffoPrint_Filament_Stock::forget_listed();
	}

	public static function flush(): void {
		if ( self::$changed ) {
			self::$changed = false;
			self::recheck();
		}
	}

	/** Every hour in case something was missed, and for alerts held overnight. */
	public static function hourly(): void {
		self::recheck();
	}

	/**
	 * Every filament, drafts too, with its grams, what's held, its wait and
	 * its place on the reorder list.
	 */
	public static function overview( ?array $to_print = null ): array {
		$settings = YeffoPrint_Filament_Stock::settings();
		$totals   = YeffoPrint_Filament_Stock::totals();
		$held     = self::held( $to_print ?? self::to_print() );
		$posts    = get_posts( [ 'post_type' => 'yp_filament', 'post_status' => [ 'publish', 'draft' ], 'posts_per_page' => -1, 'orderby' => 'menu_order title', 'order' => 'ASC' ] );
		$out      = [];
		foreach ( $posts as $post ) {
			$total = $totals[ $post->ID ] ?? [ 'grams' => 0.0, 'unknown' => 0, 'tracked' => false ];
			$need  = $held[ $post->ID ] ?? 0.0;
			$known = $total['tracked'] && ! $total['unknown'];
			$free  = round( $total['grams'] - $need, 1 );
			$mode  = (string) get_post_meta( $post->ID, self::WAIT_MODE, true );
			$mode  = in_array( $mode, [ 'on', 'off' ], true ) ? $mode : 'auto';
			$own   = get_post_meta( $post->ID, self::REORDER_AT, true );
			$at    = is_numeric( $own ) ? (int) $own : $settings['reorder_at'];
			$out[ $post->ID ] = array_merge( YeffoPrint_Print_Meta::filament_data( $post ), [
				'active'      => 'publish' === $post->post_status,
				// What shoppers can pick right now.
				'for_sale'    => 'publish' === $post->post_status && YeffoPrint_Filament_Stock::for_sale( $post->ID ) && (bool) get_post_meta( $post->ID, YeffoPrint_Print_Meta::IN_STOCK, true ),
				'tracked'     => $total['tracked'],
				'known'       => $known,
				'unknown'     => $total['unknown'],
				'grams'       => round( $total['grams'], 1 ),
				'held'        => $need,
				'free'        => $free,
				'mode'        => $mode,
				'wait_days'   => 'on' === $mode || ( 'auto' === $mode && $known && $free < $settings['cutoff'] ) ? $settings['wait_days'] : 0,
				'reorder_at'  => $at,
				'own_reorder' => is_numeric( $own ),
				'short'       => $known && $need > $total['grams'] ? round( $need - $total['grams'], 1 ) : 0.0,
				'low'         => $known && $total['grams'] <= $at,
				'on_order'    => self::on_order( $post->ID ),
			] );
		}
		return $out;
	}

	/** Puts every wait where it belongs and sends what alerts are due. */
	public static function recheck(): void {
		if ( ! post_type_exists( 'yp_filament' ) || ! function_exists( 'wc_get_orders' ) ) {
			return;
		}
		$to_print  = self::to_print();
		$filaments = self::overview( $to_print );
		$moved     = [];
		foreach ( $filaments as $id => $f ) {
			if ( self::days( $id ) !== $f['wait_days'] ) {
				update_post_meta( $id, self::EXTRA_DAYS, $f['wait_days'] );
				$moved[ $id ] = $f['wait_days'];
			}
		}
		self::send_alerts( $filaments, $to_print, $moved );
	}

	/** Once per thing, between 7am and 9pm; the rest wait for the hourly check. */
	private static function send_alerts( array $filaments, array $to_print, array $moved ): void {
		if ( ! get_option( YeffoPrint_Filament_Stock::SINCE_OPTION ) && ! $moved ) {
			return;
		}
		$settings = YeffoPrint_Filament_Stock::settings();
		$saved    = get_option( self::ALERT_OPTION, [] );
		$told     = is_array( $saved ) ? $saved : [];
		$due      = [ 'reorder' => [], 'short' => [], 'unknown' => [], 'slot' => [], 'added' => [], 'wait' => (array) ( $told['wait_due'] ?? [] ), 'dry' => [] ];

		foreach ( $filaments as $id => $f ) {
			if ( $f['active'] && $f['low'] && ! $f['on_order']['qty'] ) {
				/* translators: 1: filament name, 2: grams */
				$due['reorder'][ $id ] = $f['grams'] > 0 ? sprintf( __( '%1$s, %2$d g left', 'yeffoprint-core' ), $f['name'], (int) $f['grams'] ) : sprintf( __( '%s is out', 'yeffoprint-core' ), $f['name'] );
			}
			if ( $f['short'] > 0 ) {
				$orders = array_unique( array_column( array_filter( $to_print, static fn( array $r ): bool => isset( $r['needs'][ $id ] ) ), 'number' ) );
				/* translators: 1: filament name, 2: grams needed, 3: grams left, 4: order numbers */
				$due['short'][ $id . ':' . implode( ',', $orders ) ] = sprintf( __( '%1$s: orders need %2$d g, you have %3$d g (%4$s)', 'yeffoprint-core' ), $f['name'], (int) ceil( $f['held'] ), (int) $f['grams'], implode( ', ', $orders ) );
			}
			if ( isset( $moved[ $id ] ) && $f['active'] ) {
				/* translators: %s: filament name */
				$due['wait'][ $id ] = $f['wait_days'] ? sprintf( __( '%s now shows a longer wait', 'yeffoprint-core' ), $f['name'] ) : sprintf( __( '%s is back to normal', 'yeffoprint-core' ), $f['name'] );
			}
		}
		foreach ( YeffoPrint_Filament_Stock::unknown() as $line ) {
			/* translators: 1: print name, 2: grams, 3: slot */
			$due['unknown'][ $line['id'] ] = sprintf( __( '%1$s used %2$d g from %3$s', 'yeffoprint-core' ), $line['note'], (int) round( -$line['grams'] ), str_replace( '|', ' ', $line['source'] ) );
		}
		foreach ( YeffoPrint_Filament_Trays::asks() as $ask ) {
			if ( $ask['told'] ) {
				/* translators: 1: printer slot, 2: filament type */
				$due['slot'][ $ask['slot'] . ':' . $ask['at'] ] = sprintf( __( '%1$s, %2$s', 'yeffoprint-core' ), str_replace( '-', ' slot ', $ask['slot'] ), $ask['type'] ?: __( 'type not set', 'yeffoprint-core' ) );
			}
		}
		$full = YeffoPrint_Filament_Trays::full_asks();
		foreach ( YeffoPrint_Filament_Stock::log( 40 ) as $line ) {
			if ( 'added' === $line['kind'] && 'ams' === $line['source'] && time() - strtotime( $line['at'] ) < 2 * DAY_IN_SECONDS ) {
				$f = $filaments[ $line['filament_id'] ] ?? null;
				/* translators: 1: type, 2: color */
				$due['added'][ $line['id'] ] = $f ? sprintf( $f['for_sale'] ? __( '%1$s %2$s is on your list and in the shop', 'yeffoprint-core' ) : __( '%1$s %2$s is on your list', 'yeffoprint-core' ), $f['line'], $f['name'] ) . ( in_array( $line['spool_id'], $full, true ) ? '. ' . __( 'Is it a new spool, or should you weigh it?', 'yeffoprint-core' ) : '' ) : '';
			}
		}
		foreach ( YeffoPrint_Filament_Stock::spools() as $spool ) {
			$from = strtotime( $spool['dried'] ?: $spool['opened'] );
			if ( 'active' === $spool['status'] && $from && time() - $from > $settings['dry_days'] * DAY_IN_SECONDS ) {
				$due['dry'][ $spool['id'] . ':' . $from ] = $filaments[ $spool['filament_id'] ]['name'] ?? '';
			}
		}

		$titles = [
			'reorder' => __( 'Time to reorder filament', 'yeffoprint-core' ),
			'short'   => __( 'Not enough filament for a paid order', 'yeffoprint-core' ),
			'unknown' => __( 'Which spool was that?', 'yeffoprint-core' ),
			'slot'    => __( 'Which spool did you load?', 'yeffoprint-core' ),
			'added'   => __( 'New Bambu spool added', 'yeffoprint-core' ),
			'wait'    => __( 'Shop wait changed', 'yeffoprint-core' ),
			'dry'     => __( 'Spools that need drying', 'yeffoprint-core' ),
		];
		$pages  = [ 'reorder' => 'reorder', 'short' => 'reorder', 'unknown' => '', 'slot' => '', 'added' => '', 'wait' => 'shop', 'dry' => '' ];
		$awake  = (int) wp_date( 'G' ) >= 7 && (int) wp_date( 'G' ) < 21;
		$next   = [ 'wait_due' => [] ];
		foreach ( $due as $kind => $lines ) {
			$new = 'wait' === $kind ? $lines : array_diff_key( $lines, array_flip( (array) ( $told[ $kind ] ?? [] ) ) );
			if ( $new && $settings['alerts'][ $kind ] && ! $awake ) {
				// Not told yet: leave them out, so they still count as new in the morning.
				$next[ $kind ] = array_values( array_intersect( array_map( 'strval', array_keys( $lines ) ), array_map( 'strval', (array) ( $told[ $kind ] ?? [] ) ) ) );
				if ( 'wait' === $kind ) {
					$next['wait_due'] = $lines;
				}
				continue;
			}
			// Gone from the list = forgotten, so it can alert again next time.
			$next[ $kind ] = 'wait' === $kind ? [] : array_map( 'strval', array_keys( $lines ) );
			if ( $new && $settings['alerts'][ $kind ] ) {
				YeffoPrint_Admin_Push::send_to_admins( [
					'title' => $titles[ $kind ],
					'body'  => mb_strimwidth( implode( ' · ', $new ), 0, 240, '…' ),
					'url'   => admin_url( 'admin.php?page=' . YeffoPrint_Admin_Push::APP_SLUG ) . '#/filament' . ( $pages[ $kind ] ? '/' . $pages[ $kind ] : '' ),
					'tag'   => 'filament-' . $kind,
				] );
			}
		}
		if ( $next !== $told ) {
			update_option( self::ALERT_OPTION, $next, false );
		}
	}
}
