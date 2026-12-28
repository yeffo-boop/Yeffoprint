<?php
/**
 * Remakes (direct request 2026-12-16, "Record damaged or defective labels
 * and request replacements for specific quantities, tracking the cost of
 * mistakes"; mockups/brand-studio-profit/3a-3c).
 *
 * A remake lives on the original order, never as a new WooCommerce order:
 *   META_REMAKES  [ { id R1, created, reason, payer, ship, status, items
 *                     [ { key itemId:index, title, material, qty, of } ],
 *                     cost, note, request } ]
 *   META_REQUESTS [ { id Q1, at, items [ { key, qty } ], reason, note,
 *                     photos [ urls ], status new|accepted|declined } ]
 *
 * Its labels are the order's own frozen design (design sheet keys), so a
 * remake reprints exactly what shipped. Since 0.9.86 every item can be
 * remade: stickers with a site-made print file use "sticker:<item id>" and
 * go through Print runs too; anything else (3D prints) uses
 * "item:<item id>" and is made by hand. While it waits to print it shows
 * up in Orders › Print runs as "#1188-R1". When we pay (our mistake or a
 * carrier claim) its cost is logged on the order as a Reprint
 * (YeffoPrint_Order_Costs extras, ref = remake id), so Profitability
 * counts it. A customer-paid remake costs us nothing here; bill it with
 * Add items on the order.
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Order_Remakes {

	public const META_REMAKES  = '_yp_remakes';
	public const META_REQUESTS = '_yp_remake_requests';

	public const REASONS = [
		'streak'        => 'Printer streak / banding',
		'cut'           => 'Bad cut / weeding',
		'our_typo'      => 'Wrong text (our typo)',
		'customer_typo' => 'Customer typo',
		'shipping'      => 'Damaged in shipping',
		'cure'          => 'Smudged / not cured',
		'other'         => 'Other',
	];

	/** What a customer can pick on their request form. */
	public const CUSTOMER_REASONS = [
		'print'    => 'Print problem (lines, smudges, color)',
		'cut'      => 'Cut or peel problem',
		'text'     => 'Wrong text',
		'shipping' => 'Damaged in shipping',
		'other'    => 'Something else',
	];

	public const PAYERS = [
		'us'       => 'We do (free remake)',
		'customer' => 'Customer',
		'carrier'  => 'Carrier claim',
	];

	public const SHIPS = [
		'new'    => 'New package',
		'next'   => 'With their next order',
		'pickup' => 'Pickup',
	];

	public const STATUSES = [
		'print'     => 'Waiting to print',
		'ready'     => 'Printed, ready to pack',
		'shipped'   => 'Shipped',
		'cancelled' => 'Cancelled',
	];

	/** Requests are taken for this long after an order ships. */
	public const REQUEST_DAYS = 60;

	public const MAX_PHOTOS = 3;

	/* ---------- Reading ---------- */

	public static function remakes( \WC_Order $order ): array {
		$rows = $order->get_meta( self::META_REMAKES, true );
		return is_array( $rows ) ? array_values( $rows ) : [];
	}

	public static function requests( \WC_Order $order ): array {
		$rows = $order->get_meta( self::META_REQUESTS, true );
		return is_array( $rows ) ? array_values( $rows ) : [];
	}

	public static function find( \WC_Order $order, string $id ): ?array {
		foreach ( self::remakes( $order ) as $row ) {
			if ( (string) ( $row['id'] ?? '' ) === $id ) {
				return $row;
			}
		}
		return null;
	}

	/** "1188-R1". */
	public static function number( \WC_Order $order, array $remake ): string {
		return $order->get_order_number() . '-' . $remake['id'];
	}

	/**
	 * Everything on the order a remake can pick from, with what one more
	 * piece of each costs us: its labels, its stickers with a site-made
	 * print file, and every other physical item (3D prints, older
	 * stickers), which is made by hand. Website work and the design fee
	 * are left out.
	 *
	 * @return array<int,array{key:string,item_id:int,kind:string,title:string,name:string,material:string,quantity:int,unit_cost:float,unit_labor:float}>
	 */
	public static function pickable( \WC_Order $order ): array {
		$sheet    = YeffoPrint_Order_Design_Sheet::sheet( $order );
		$rates    = YeffoPrint_Order_Costs::settings();
		$costs    = [];
		$stickers = [];
		foreach ( YeffoPrint_Order_Design_Sheet::run_stickers( $order ) as $sticker ) {
			$stickers[ $sticker['key'] ] = $sticker;
		}

		$rows = [];
		foreach ( $sheet['labels'] as $label ) {
			$rows[] = [
				'key'      => (string) $label['key'],
				'item_id'  => (int) $label['item_id'],
				'kind'     => 'label',
				'title'    => self::label_title( $label ),
				'name'     => (string) $label['name'],
				'material' => (string) $label['material'],
				'quantity' => (int) $label['quantity'],
			];
		}
		foreach ( $sheet['other_items'] as $other ) {
			$item = $order->get_item( (int) $other['item_id'] );
			if ( ! $item instanceof \WC_Order_Item_Product || self::is_website_item( $item ) ) {
				continue;
			}
			$sticker = $stickers[ 'sticker:' . $item->get_id() ] ?? null;
			$rows[]  = [
				'key'      => ( $sticker ? 'sticker:' : 'item:' ) . $item->get_id(),
				'item_id'  => $item->get_id(),
				'kind'     => $sticker ? 'sticker' : 'item',
				'title'    => mb_substr( (string) ( $sticker['name'] ?? $other['name'] ), 0, 80 ),
				'name'     => (string) $other['name'],
				'material' => (string) ( $sticker['material'] ?? trim( wp_strip_all_tags( (string) $item->get_meta( __( 'Material', 'yeffoprint-core' ) ) ) ) ),
				'quantity' => (int) ( $sticker['quantity'] ?? $other['quantity'] ),
			];
		}

		foreach ( $rows as $i => $row ) {
			$id           = $row['item_id'];
			$costs[ $id ] = $costs[ $id ] ?? self::unit_costs( $order->get_item( $id ), $rates );
			$rows[ $i ]  += $costs[ $id ];
		}
		return $rows;
	}

	/** Website packages and add-ons: nothing to print or ship again. */
	private static function is_website_item( \WC_Order_Item_Product $item ): bool {
		$product = $item->get_product();
		return 'web' === YeffoPrint_Order_Costs::item_line( $item )
			|| ( $product && (int) $product->get_meta( YeffoPrint_Web_Design_Package_Product::META_PACKAGE_ID ) );
	}

	/** @return array{unit_cost:float,unit_labor:float} material and labor for one more piece of an order line. */
	private static function unit_costs( $item, array $rates ): array {
		$out = [
			'unit_cost'  => 0.0,
			'unit_labor' => $rates['minutes_per_100'] / 100 * $rates['labor_rate'] / 60,
		];
		if ( ! $item instanceof \WC_Order_Item_Product ) {
			return $out;
		}
		if ( '3d' === YeffoPrint_Order_Costs::item_line( $item ) ) {
			return [
				'unit_cost'  => (float) $rates['print3d_item'],
				'unit_labor' => $rates['minutes_per_3d'] * $rates['labor_rate'] / 60,
			];
		}
		$dims = YeffoPrint_Order_Costs::item_area( $item );
		if ( $dims && $dims['count'] > 0 ) {
			$mat    = json_decode( (string) $item->get_meta( '_yp_material_snapshot' ), true );
			$mat_id = (int) ( $mat['id'] ?? 0 );
			$row    = $rates['materials'][ (string) $mat_id ] ?? null;
			$per    = YeffoPrint_Order_Costs::material_sq_in( $rates, $mat_id ) + (float) $rates['ink_sq_in'];
			if ( ! $row || ! empty( $row['laminated'] ) ) {
				$per += (float) $rates['laminate_sq_in'];
			}
			$per += $row ? (float) $row['finish_sq_in'] : 0.0;
			$out['unit_cost'] = round( $dims['area'] / $dims['count'] * $per * ( 1 + $rates['waste_pct'] / 100 ), 4 );
		}
		return $out;
	}

	/** What a remake (or request) is replacing, for the customer: "labels", "stickers" or "items". */
	public static function noun( array $items ): string {
		$kinds = [];
		foreach ( $items as $item ) {
			$key = (string) ( $item['key'] ?? '' );
			$kinds[ 0 === strpos( $key, 'sticker:' ) ? 'sticker' : ( 0 === strpos( $key, 'item:' ) ? 'item' : 'label' ) ] = true;
		}
		if ( [ 'label' ] === array_keys( $kinds ) ) {
			return __( 'labels', 'yeffoprint-core' );
		}
		return [ 'sticker' ] === array_keys( $kinds ) ? __( 'stickers', 'yeffoprint-core' ) : __( 'items', 'yeffoprint-core' );
	}

	/** Does the remake still have labels or stickers to send from Print runs? The rest is made by hand. */
	public static function in_print_runs( array $remake ): bool {
		foreach ( array_diff( array_column( (array) ( $remake['items'] ?? [] ), 'key' ), (array) ( $remake['sent'] ?? [] ) ) as $key ) {
			if ( 0 !== strpos( (string) $key, 'item:' ) ) {
				return true;
			}
		}
		return false;
	}

	/**
	 * The remake's share of a sticker that prints as its own file.
	 *
	 * @return array{number:string,id:string,key:string,qty:int}|null
	 */
	public static function sticker_job( \WC_Order $order, string $id, int $custom_order_id ): ?array {
		$remake = self::find( $order, $id );
		$lines  = YeffoPrint_Order_Print_Progress::sticker_lines( $order );
		foreach ( (array) ( $remake['items'] ?? [] ) as $item ) {
			if ( ( $lines[ $item['key'] ] ?? 0 ) === $custom_order_id ) {
				return [ 'number' => self::number( $order, $remake ), 'id' => $id, 'key' => (string) $item['key'], 'qty' => (int) $item['qty'] ];
			}
		}
		return null;
	}

	/** The words that tell labels apart: "TB-500 10 mg". */
	public static function label_title( array $label ): string {
		$parts = [];
		foreach ( (array) ( $label['fields'] ?? [] ) as $field ) {
			if ( 'color_choice' === ( $field['type'] ?? '' ) || 'logo' === ( $field['type'] ?? '' ) ) {
				continue;
			}
			$text = trim( (string) ( $field['display'] ?? '' ) );
			if ( '' !== $text ) {
				$parts[] = $text;
			}
			if ( count( $parts ) >= 2 ) {
				break;
			}
		}
		$title = implode( ' ', $parts );
		return '' !== $title ? mb_substr( $title, 0, 80 ) : (string) ( $label['name'] ?? '' );
	}

	/** What packing and mailing a separate package costs, for the estimate. */
	public static function package_cost( \WC_Order $order ): float {
		$rates   = YeffoPrint_Order_Costs::settings();
		$postage = YeffoPrint_Order_Costs::recorded_postage( $order );
		if ( null === $postage ) {
			$postage = max( 0.0, (float) $order->get_shipping_total() - (float) $rates['postage_markup'] );
		}
		if ( $postage <= 0 ) {
			// Free-shipping or pickup orders: a Ground Advantage mailer.
			$postage = 5.0;
		}
		$labor = $rates['minutes_per_order'] * $rates['labor_rate'] / 60;
		return round( $postage + $rates['packaging_order'] + $labor, 2 );
	}

	/* ---------- Writing ---------- */

	/**
	 * @param array $in { items: [ { key, qty } ], reason, payer, ship, note, request }
	 * @return array|\WP_Error the new remake
	 */
	public static function create( \WC_Order $order, array $in ) {
		$labels = [];
		foreach ( self::pickable( $order ) as $label ) {
			$labels[ $label['key'] ] = $label;
		}
		$items  = [];
		$pieces = 0;
		$cost   = 0.0;
		foreach ( (array) ( $in['items'] ?? [] ) as $row ) {
			$key = (string) ( $row['key'] ?? '' );
			$qty = (int) ( $row['qty'] ?? 0 );
			if ( ! isset( $labels[ $key ] ) || $qty <= 0 ) {
				continue;
			}
			$label   = $labels[ $key ];
			$qty     = min( $qty, max( 1, $label['quantity'] ) * 2 );
			$items[] = [
				'key'      => $key,
				'title'    => $label['title'],
				'material' => $label['material'],
				'qty'      => $qty,
				'of'       => $label['quantity'],
			];
			$pieces += $qty;
			$cost   += ( $label['unit_cost'] + $label['unit_labor'] ) * $qty;
		}
		if ( ! $items ) {
			return new \WP_Error( 'yeffoprint_remake_empty', __( 'Pick at least one item and how many to remake.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}

		$reason = isset( self::REASONS[ $in['reason'] ?? '' ] ) ? $in['reason'] : 'other';
		$payer  = isset( self::PAYERS[ $in['payer'] ?? '' ] ) ? $in['payer'] : 'us';
		$ship   = isset( self::SHIPS[ $in['ship'] ?? '' ] ) ? $in['ship'] : 'new';
		$noun   = self::noun( $items );
		if ( 'new' === $ship ) {
			$cost += self::package_cost( $order );
		}

		$rows   = self::remakes( $order );
		$remake = [
			'id'      => 'R' . ( count( $rows ) + 1 ),
			'created' => time(),
			'reason'  => $reason,
			'payer'   => $payer,
			'ship'    => $ship,
			'status'  => 'print',
			'items'   => $items,
			'pieces'  => $pieces,
			'cost'    => round( $cost, 2 ),
			'note'    => mb_substr( sanitize_text_field( (string) ( $in['note'] ?? '' ) ), 0, 300 ),
			'request' => sanitize_key( (string) ( $in['request'] ?? '' ) ),
		];
		$rows[] = $remake;
		$order->update_meta_data( self::META_REMAKES, $rows );

		if ( 'customer' !== $payer ) {
			YeffoPrint_Order_Costs::add_extra(
				$order,
				'reprint',
				$remake['cost'],
				sprintf( 'Remake %s: %s, %d %s%s', $remake['id'], self::REASONS[ $reason ], $pieces, $noun, 'carrier' === $payer ? ' (carrier claim)' : '' ),
				strtolower( $remake['id'] )
			);
		}
		if ( '' !== $remake['request'] ) {
			self::set_request_status( $order, $remake['request'], 'accepted', false );
		}

		$order->add_order_note( sprintf(
			/* translators: 1: remake number, 2: how many, 3: labels, stickers or items, 4: reason */
			__( 'Remake %1$s created: %2$d %3$s, %4$s.', 'yeffoprint-core' ),
			self::number( $order, $remake ),
			$pieces,
			$noun,
			self::REASONS[ $reason ]
		) );
		$order->save();

		// Its own packing slip, so the box can be opened with a scan.
		$queue = class_exists( 'YeffoPrint_Admin_Print_Queue_Controller' ) ? YeffoPrint_Admin_Print_Queue_Controller::instance() : null;
		if ( $queue ) {
			$queue->maybe_queue_remake_slip( $order, $remake );
		}
		return $remake;
	}

	/** Remembers when the remake's packing slip was queued for the station. */
	public static function mark_slip( \WC_Order $order, string $id ): void {
		$rows = self::remakes( $order );
		foreach ( $rows as $i => $row ) {
			if ( (string) ( $row['id'] ?? '' ) === $id ) {
				$rows[ $i ]['slip_at'] = time();
			}
		}
		$order->update_meta_data( self::META_REMAKES, $rows );
		$order->save_meta_data();
	}

	/** @return array|\WP_Error the changed remake */
	public static function set_status( \WC_Order $order, string $id, string $status ) {
		if ( ! isset( self::STATUSES[ $status ] ) ) {
			return new \WP_Error( 'yeffoprint_remake_status', __( 'Unknown remake status.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}
		$rows  = self::remakes( $order );
		$found = null;
		foreach ( $rows as $i => $row ) {
			if ( (string) ( $row['id'] ?? '' ) !== $id ) {
				continue;
			}
			$rows[ $i ]['status']     = $status;
			$rows[ $i ][ $status . '_at' ] = time();
			$found = $rows[ $i ];
		}
		if ( ! $found ) {
			return new \WP_Error( 'yeffoprint_remake_missing', __( 'That remake could not be found.', 'yeffoprint-core' ), [ 'status' => 404 ] );
		}
		$order->update_meta_data( self::META_REMAKES, $rows );

		// A cancelled remake costs nothing.
		if ( 'cancelled' === $status ) {
			foreach ( YeffoPrint_Order_Costs::extras( $order ) as $extra ) {
				if ( strtolower( $id ) === (string) ( $extra['ref'] ?? '' ) ) {
					YeffoPrint_Order_Costs::remove_extra( $order, (string) $extra['id'] );
				}
			}
		}
		$order->save();
		return $found;
	}

	/**
	 * Direct report (2026-12-17): "The remake orders don't disappear off
	 * the today screen even after I mark them shipped by printing a
	 * label". A shipping label bought on an order sends whatever remakes
	 * are still open on it (not pickup ones), so those become Shipped.
	 * $only: just that remake (its own Ship screen / Pack box). $before:
	 * only remakes created before then (labels bought before this
	 * existed). Adds an order note; the caller saves the order.
	 *
	 * @return array[] the remakes marked shipped (with 'number')
	 */
	public static function ship_open( \WC_Order $order, string $tracking = '', ?int $before = null, string $only = '', string $carrier = '' ): array {
		$rows    = self::remakes( $order );
		$shipped = [];
		$now     = time();
		foreach ( $rows as $i => $row ) {
			if ( ! in_array( (string) ( $row['status'] ?? '' ), [ 'print', 'ready' ], true ) ) {
				continue;
			}
			if ( '' !== $only ? (string) ( $row['id'] ?? '' ) !== $only : 'pickup' === ( $row['ship'] ?? '' ) ) {
				continue;
			}
			if ( null !== $before && (int) ( $row['created'] ?? 0 ) >= $before ) {
				continue;
			}
			$rows[ $i ]['status']     = 'shipped';
			$rows[ $i ]['shipped_at'] = $before ?? $now;
			if ( '' !== $tracking ) {
				$rows[ $i ]['tracking'] = $tracking;
				$rows[ $i ]['carrier']  = $carrier;
			}
			$shipped[] = $rows[ $i ] + [ 'number' => self::number( $order, $rows[ $i ] ) ];
		}
		if ( $shipped ) {
			$order->update_meta_data( self::META_REMAKES, $rows );
			$order->add_order_note( sprintf(
				/* translators: 1: remake numbers, 2: tracking number */
				__( 'Remake %1$s marked shipped (shipping label %2$s).', 'yeffoprint-core' ),
				implode( ', ', array_column( $shipped, 'number' ) ),
				'' !== $tracking ? $tracking : __( 'bought', 'yeffoprint-core' )
			) );
		}
		return $shipped;
	}

	/**
	 * Labels from a print run reached the print station (sent_remakes on
	 * the sheet job). Once every label on the remake has gone out it's
	 * "Printed, ready to pack": no Printed tap needed.
	 */
	public static function record_sent( \WC_Order $order, string $id, array $keys ): void {
		$rows    = self::remakes( $order );
		$changed = false;
		foreach ( $rows as $i => $row ) {
			if ( (string) ( $row['id'] ?? '' ) !== $id || 'print' !== ( $row['status'] ?? '' ) ) {
				continue;
			}
			$sent = array_values( array_unique( array_merge( (array) ( $row['sent'] ?? [] ), $keys ) ) );
			$rows[ $i ]['sent'] = $sent;
			$changed            = true;
			$left = array_diff( array_column( (array) $row['items'], 'key' ), $sent );
			if ( ! $left ) {
				$rows[ $i ]['status']   = 'ready';
				$rows[ $i ]['ready_at'] = time();
				$order->add_order_note( sprintf(
					/* translators: %s: remake number */
					__( 'Remake %s sent to VersaWorks: ready to pack.', 'yeffoprint-core' ),
					self::number( $order, $row )
				) );
			}
		}
		if ( $changed ) {
			$order->update_meta_data( self::META_REMAKES, $rows );
			$order->save();
		}
	}

	/** Saves a remake's Scan-to-pack progress on the remake. */
	public static function save_pack( \WC_Order $order, string $id, array $pack ): void {
		$rows = self::remakes( $order );
		foreach ( $rows as $i => $row ) {
			if ( (string) ( $row['id'] ?? '' ) === $id ) {
				$rows[ $i ]['pack'] = $pack;
			}
		}
		$order->update_meta_data( self::META_REMAKES, $rows );
	}

	/**
	 * Open remakes set to "With their next order" that belong to this
	 * order's customer (same account, or same email for guests), from
	 * their other orders. They go in this order's box.
	 *
	 * @return array<int,array{order:\WC_Order,remake:array}>
	 */
	public static function riding_with( \WC_Order $order ): array {
		$args = [
			'limit'        => 30,
			'type'         => 'shop_order',
			'meta_key'     => self::META_REMAKES, // phpcs:ignore WordPress.DB.SlowDBQuery
			'meta_compare' => 'EXISTS',
			'exclude'      => [ $order->get_id() ],
		];
		if ( $order->get_customer_id() ) {
			$args['customer_id'] = $order->get_customer_id();
		} elseif ( '' !== (string) $order->get_billing_email() ) {
			$args['billing_email'] = $order->get_billing_email();
		} else {
			return [];
		}
		$out = [];
		foreach ( wc_get_orders( $args ) as $other ) {
			foreach ( self::remakes( $other ) as $remake ) {
				if ( 'next' === ( $remake['ship'] ?? '' ) && in_array( (string) ( $remake['status'] ?? '' ), [ 'print', 'ready' ], true ) ) {
					$out[] = [ 'order' => $other, 'remake' => $remake ];
				}
			}
		}
		return $out;
	}

	/** "Your replacement labels shipped", with tracking, for a remake in its own package. */
	public static function email_shipped( \WC_Order $order, array $remake, string $tracking, string $carrier = '' ): bool {
		$to = $order->get_billing_email();
		if ( ! $to || ! function_exists( 'WC' ) ) {
			return false;
		}
		$noun  = self::noun( (array) $remake['items'] );
		$lines = array_map( static fn( array $i ): string => sprintf( '%d × %s', $i['qty'], $i['title'] ), (array) $remake['items'] );
		$url   = class_exists( 'YeffoPrint_Order_Tracking' ) ? YeffoPrint_Order_Tracking::carrier_direct_url( $carrier, $tracking ) : '';
		$name  = $order->get_billing_first_name();
		$body  = '<p>' . esc_html( sprintf( /* translators: %s: first name */ __( 'Hi %s,', 'yeffoprint-core' ), $name ?: __( 'there', 'yeffoprint-core' ) ) ) . '</p>'
			. '<p>' . esc_html( sprintf( /* translators: 1: labels, stickers or items, 2: order number */ __( 'Your replacement %1$s for order #%2$s are on the way:', 'yeffoprint-core' ), $noun, $order->get_order_number() ) ) . '</p>'
			. '<ul><li>' . implode( '</li><li>', array_map( 'esc_html', $lines ) ) . '</li></ul>'
			. '<p>' . esc_html__( 'Tracking:', 'yeffoprint-core' ) . ' '
			. ( '' !== $url ? '<a href="' . esc_url( $url ) . '">' . esc_html( $tracking ) . '</a>' : esc_html( $tracking ) ) . '</p>'
			. '<p>' . esc_html__( 'Sorry again for the trouble, and thanks for your patience.', 'yeffoprint-core' ) . '</p>'
			. '<p>' . esc_html__( 'Yeffo', 'yeffoprint-core' ) . '</p>';
		$mailer  = WC()->mailer();
		$subject = sprintf( /* translators: 1: labels, stickers or items, 2: order number */ __( 'Your replacement %1$s for order #%2$s shipped', 'yeffoprint-core' ), $noun, $order->get_order_number() );
		return (bool) $mailer->send( $to, $subject, $mailer->wrap_message( ucfirst( sprintf( /* translators: %s: labels, stickers or items */ __( 'replacement %s on the way', 'yeffoprint-core' ), $noun ) ), $body ) );
	}

	/**
	 * Newest time a live (not voided) shipping label was bought on the
	 * order, from the postage Profitability records at purchase, or 0.
	 */
	public static function last_label_time( \WC_Order $order ): int {
		$labels = class_exists( 'YeffoPrint_Order_Tracking' ) ? YeffoPrint_Order_Tracking::get_shippo_labels( $order ) : [];
		$live   = [];
		foreach ( (array) $labels as $label ) {
			if ( empty( $label['voided'] ) ) {
				$live[ (string) ( $label['tracking_number'] ?? '' ) ] = true;
			}
		}
		$postage = class_exists( 'YeffoPrint_Order_Costs' ) ? $order->get_meta( YeffoPrint_Order_Costs::META_POSTAGE, true ) : [];
		$last    = 0;
		foreach ( is_array( $postage ) ? $postage : [] as $tracking => $row ) {
			if ( isset( $live[ (string) $tracking ] ) ) {
				$last = max( $last, (int) ( $row['at'] ?? 0 ) );
			}
		}
		return $last;
	}

	/** Customer: "Something wrong with your labels?". @return array|\WP_Error */
	public static function add_request( \WC_Order $order, array $items, string $reason, string $note, array $photos ) {
		$keys  = [];
		foreach ( self::pickable( $order ) as $label ) {
			$keys[ $label['key'] ] = $label['quantity'];
		}
		$clean = [];
		foreach ( $items as $row ) {
			$key = (string) ( $row['key'] ?? '' );
			$qty = (int) ( $row['qty'] ?? 0 );
			if ( isset( $keys[ $key ] ) && $qty > 0 ) {
				$clean[] = [ 'key' => $key, 'qty' => min( $qty, max( 1, $keys[ $key ] ) ) ];
			}
		}
		if ( ! $clean ) {
			return new \WP_Error( 'yeffoprint_remake_empty', __( 'Tick what came out wrong and say how many.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}
		$rows    = self::requests( $order );
		$open    = array_filter( $rows, static fn( array $r ): bool => 'new' === ( $r['status'] ?? '' ) );
		if ( count( $open ) >= 3 ) {
			return new \WP_Error( 'yeffoprint_remake_busy', __( 'We already have your request and will be in touch soon.', 'yeffoprint-core' ), [ 'status' => 429 ] );
		}
		$request = [
			'id'     => 'q' . ( count( $rows ) + 1 ),
			'at'     => time(),
			'items'  => $clean,
			'reason' => isset( self::CUSTOMER_REASONS[ $reason ] ) ? $reason : 'other',
			'note'   => mb_substr( sanitize_textarea_field( $note ), 0, 1000 ),
			'photos' => array_slice( array_values( array_filter( array_map( 'esc_url_raw', $photos ) ) ), 0, self::MAX_PHOTOS ),
			'status' => 'new',
		];
		$rows[] = $request;
		$order->update_meta_data( self::META_REQUESTS, $rows );
		$order->add_order_note( __( 'Customer asked for replacements (My Account).', 'yeffoprint-core' ) );
		$order->save();

		$pieces = array_sum( array_column( $clean, 'qty' ) );
		do_action( 'yeffoprint_owner_alert', implode( "\n", [
			__( '🔁 Remake request', 'yeffoprint-core' ),
			/* translators: 1: order number, 2: how many, 3: labels, stickers or items */
			sprintf( __( 'Order #%1$s · %2$d %3$s', 'yeffoprint-core' ), $order->get_order_number(), $pieces, self::noun( $clean ) ),
			self::CUSTOMER_REASONS[ $request['reason'] ] . ( '' !== $request['note'] ? ': ' . mb_substr( $request['note'], 0, 120 ) : '' ),
		] ), [ 'order_id' => $order->get_id() ] );

		return $request;
	}

	public static function set_request_status( \WC_Order $order, string $id, string $status, bool $save = true ): bool {
		$rows = self::requests( $order );
		$hit  = false;
		foreach ( $rows as $i => $row ) {
			if ( (string) ( $row['id'] ?? '' ) === $id ) {
				$rows[ $i ]['status'] = $status;
				$hit = true;
			}
		}
		if ( $hit ) {
			$order->update_meta_data( self::META_REQUESTS, $rows );
			if ( $save ) {
				$order->save();
			}
		}
		return $hit;
	}

	/** Email the customer that replacements are on the way. */
	public static function email_customer( \WC_Order $order, array $remake ): bool {
		$to = $order->get_billing_email();
		if ( ! $to || ! function_exists( 'WC' ) ) {
			return false;
		}
		$noun  = self::noun( $remake['items'] );
		$lines = array_map( static fn( array $i ): string => sprintf( '%d × %s', $i['qty'], $i['title'] ), $remake['items'] );
		$how   = [
			'new'    => __( 'They ship in their own package, and you’ll get tracking when they go out.', 'yeffoprint-core' ),
			'next'   => __( 'They’ll come in the box with your next order.', 'yeffoprint-core' ),
			'pickup' => __( 'We’ll let you know when they’re ready to pick up.', 'yeffoprint-core' ),
		][ $remake['ship'] ] ?? '';
		$name  = $order->get_billing_first_name();
		$body  = '<p>' . esc_html( sprintf( /* translators: %s: first name */ __( 'Hi %s,', 'yeffoprint-core' ), $name ?: __( 'there', 'yeffoprint-core' ) ) ) . '</p>'
			. '<p>' . esc_html( sprintf( /* translators: 1: labels, stickers or items, 2: order number */ __( 'Sorry about the %1$s on order #%2$s. We’re remaking these for you:', 'yeffoprint-core' ), $noun, $order->get_order_number() ) ) . '</p>'
			. '<ul><li>' . implode( '</li><li>', array_map( 'esc_html', $lines ) ) . '</li></ul>'
			. '<p>' . esc_html( $how ) . '</p>';
		$mailer  = WC()->mailer();
		$subject = sprintf( /* translators: 1: labels, stickers or items, 2: order number */ __( 'Your replacement %1$s for order #%2$s', 'yeffoprint-core' ), $noun, $order->get_order_number() );
		$html    = $mailer->wrap_message( ucfirst( sprintf( /* translators: %s: labels, stickers or items */ __( 'replacement %s on the way', 'yeffoprint-core' ), $noun ) ), $body );
		return (bool) $mailer->send( $to, $subject, $html );
	}

	/* ---------- Print runs ---------- */

	/**
	 * Remakes waiting to print, shaped like Print runs orders: the design
	 * sheet's labels and the order's stickers with the remake's quantities.
	 * What was already sent stays off, like on any order.
	 */
	public static function print_run_orders( int $limit = 20 ): array {
		$orders = wc_get_orders( [
			'limit'        => 100,
			'type'         => 'shop_order',
			'meta_key'     => self::META_REMAKES, // phpcs:ignore WordPress.DB.SlowDBQuery
			'meta_compare' => 'EXISTS',
			'orderby'      => 'date',
			'order'        => 'ASC',
		] );
		$out = [];
		foreach ( $orders as $order ) {
			$waiting = array_filter( self::remakes( $order ), static fn( array $r ): bool => 'print' === ( $r['status'] ?? '' ) );
			if ( ! $waiting ) {
				continue;
			}
			$sheet = YeffoPrint_Order_Design_Sheet::sheet( $order );
			$by    = [];
			foreach ( $sheet['labels'] as $label ) {
				$by[ $label['key'] ] = $label;
			}
			foreach ( YeffoPrint_Order_Design_Sheet::run_stickers( $order ) as $sticker ) {
				$by[ $sticker['key'] ] = $sticker;
			}
			foreach ( $waiting as $remake ) {
				$labels = [];
				foreach ( $remake['items'] as $item ) {
					if ( ! isset( $by[ $item['key'] ] ) || in_array( $item['key'], (array) ( $remake['sent'] ?? [] ), true ) ) {
						continue;
					}
					$label = array_merge( $by[ $item['key'] ], [ 'quantity' => (int) $item['qty'] ] );
					if ( ! empty( $label['pdf_url'] ) ) {
						$label['pdf_url'] = add_query_arg( 'remake', $remake['id'], $label['pdf_url'] );
					}
					$labels[] = $label;
				}
				if ( ! $labels ) {
					continue;
				}
				$labels = YeffoPrint_Order_Design_Sheet::shorten_qrs( $order, $labels );
				$out[] = [
					'id'         => 'r-' . $order->get_id() . '-' . strtolower( $remake['id'] ),
					'order_id'   => $order->get_id(),
					'remake'     => $remake['id'],
					'number'     => self::number( $order, $remake ),
					'customer'   => trim( $order->get_formatted_shipping_full_name() ) ?: ( trim( $order->get_formatted_billing_full_name() ) ?: $order->get_billing_email() ),
					'express'    => false,
					'labels'     => $labels,
					'print_note' => $sheet['print_note'],
				];
				if ( count( $out ) >= $limit ) {
					return $out;
				}
			}
		}
		return $out;
	}

	/* ---------- For the screens ---------- */

	public static function to_array( \WC_Order $order, array $remake ): array {
		return array_merge( $remake, [
			'number'       => self::number( $order, $remake ),
			'reason_label' => self::REASONS[ $remake['reason'] ] ?? $remake['reason'],
			'payer_label'  => self::PAYERS[ $remake['payer'] ] ?? $remake['payer'],
			'ship_label'   => self::SHIPS[ $remake['ship'] ] ?? $remake['ship'],
			'status_label' => self::STATUSES[ $remake['status'] ] ?? $remake['status'],
			'noun'         => self::noun( (array) $remake['items'] ),
			'package'      => YeffoPrint_Print_Parcel::for_order( $order, $remake ),
		] );
	}

	public static function request_to_array( \WC_Order $order, array $request, array $labels ): array {
		$by = [];
		foreach ( $labels as $label ) {
			$by[ $label['key'] ] = $label;
		}
		$request['items'] = array_map( static function ( array $i ) use ( $by ): array {
			return $i + [
				'title'    => $by[ $i['key'] ]['title'] ?? '',
				'material' => $by[ $i['key'] ]['material'] ?? '',
				'of'       => $by[ $i['key'] ]['quantity'] ?? 0,
			];
		}, (array) $request['items'] );
		$request['reason_label'] = self::CUSTOMER_REASONS[ $request['reason'] ] ?? $request['reason'];
		return $request;
	}

	/** Can the customer still ask for replacements on this order? */
	public static function customer_can_request( \WC_Order $order ): bool {
		if ( ! in_array( $order->get_status(), [ 'shipped', 'completed' ], true ) ) {
			return false;
		}
		$done = $order->get_date_completed() ?: $order->get_date_modified();
		return ! $done || $done->getTimestamp() > time() - self::REQUEST_DAYS * DAY_IN_SECONDS;
	}
}
