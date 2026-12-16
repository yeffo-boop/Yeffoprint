<?php
/**
 * What an order cost to make and ship, for Today › Profitability
 * (direct request 2026-12-16: configurable costs for vinyl, ink,
 * lamination, packaging, postage, payment fees, labor, reprints and
 * waste, "distinguish estimated costs from recorded expenses and show
 * contribution margin before overhead"; mockups/brand-studio-profit/).
 *
 * Every cost line is either
 *   - recorded: a real number the site saw (the Shippo label price saved
 *     when it was bought, the WooPayments fee on the payment, a reprint
 *     or waste cost staff logged on the order), or
 *   - estimated: printed area × the rates in Settings › Costs.
 *
 * Rates live in one option (OPTION). When an order ships, the rates of
 * that day are copied onto it (META_RATES), so later price changes don't
 * rewrite old orders. Orders shipped before this existed use today's.
 *
 * Purchases (rolls, ink, mailers) are a separate log (EXPENSES_OPTION),
 * only compared with the estimates; they never change an order's cost.
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Order_Costs {

	public const OPTION          = 'yeffoprint_cost_settings';
	public const EXPENSES_OPTION = 'yeffoprint_cost_expenses';

	/** Rates frozen when the order shipped. */
	public const META_RATES = '_yp_cost_rates';
	/** Shippo label prices: [ tracking => [ amount, at ] ]. */
	public const META_POSTAGE = '_yp_postage_costs';
	/** Staff-logged costs on the order: reprints, waste, other. */
	public const META_EXTRAS = '_yp_cost_extras';
	/** Labor minutes staff typed in, replacing the estimate. */
	public const META_LABOR_MINUTES = '_yp_labor_minutes';

	public const EXTRA_TYPES = [
		'reprint' => 'Reprint',
		'waste'   => 'Waste',
		'other'   => 'Other',
	];

	public const EXPENSE_TYPES = [
		'vinyl'     => 'Vinyl',
		'ink'       => 'Ink',
		'laminate'  => 'Lamination',
		'packaging' => 'Packaging',
		'filament'  => '3D filament',
		'postage'   => 'Postage',
		'other'     => 'Other',
	];

	/** Cost lines in display order. */
	public const CATEGORIES = [
		'labor'     => 'Labor',
		'postage'   => 'Postage',
		'vinyl'     => 'Vinyl',
		'fees'      => 'Payment fees',
		'ink'       => 'Ink',
		'packaging' => 'Packaging',
		'laminate'  => 'Lamination + finishes',
		'prints3d'  => '3D print material',
		'reprints'  => 'Reprints + waste',
	];

	public function __construct() {
		add_action( 'woocommerce_order_status_changed', [ $this, 'freeze_rates' ], 20, 3 );
	}

	/* ---------- Settings ---------- */

	public static function defaults(): array {
		return [
			// Per material id: roll width (in), length (yd), usable %, price, laminated, extra finish $/sq in.
			'materials'          => [],
			// For materials with no roll entered.
			'default_sq_in'      => 0.005,
			// Jetbest 220 ml BN2-20 cartridge $49.95 (PremierColour), about 10 ml per sq m.
			'ink_sq_in'          => 0.0015,
			'laminate_sq_in'     => 0.004,
			'waste_pct'          => 5.0,
			'labor_rate'         => 24.0,
			'minutes_per_order'  => 8.0,
			'minutes_per_100'    => 6.0,
			'minutes_per_3d'     => 10.0,
			'packaging_order'    => 0.87,
			'print3d_item'       => 4.0,
			'card_pct'           => 2.9,
			'card_fixed'         => 0.30,
			'crypto_pct'         => 0.5,
			'venmo_pct'          => 0.0,
			'zelle_pct'          => 0.0,
			// Live rates add $1 to the carrier price at checkout.
			'postage_markup'     => 1.0,
		];
	}

	public static function settings(): array {
		$saved = get_option( self::OPTION, [] );
		$out   = self::defaults();
		if ( ! is_array( $saved ) ) {
			return $out;
		}
		foreach ( $out as $key => $default ) {
			if ( 'materials' === $key ) {
				continue;
			}
			if ( isset( $saved[ $key ] ) && is_numeric( $saved[ $key ] ) ) {
				$out[ $key ] = max( 0.0, (float) $saved[ $key ] );
			}
		}
		$out['materials'] = self::clean_materials( $saved['materials'] ?? [] );
		if ( ! isset( $saved['materials'] ) ) {
			$out['materials'] = self::starter_rolls();
		}
		return $out;
	}

	/**
	 * The owner's own rolls (2026-12-16), matched to materials by name until
	 * Settings › Costs is saved. All 20" rolls; he prints about 17.75" of
	 * the width, so 89% usable. Supplier list prices, 2026-12-16:
	 *   Substance PM-2755 white gloss / matte, 150 ft, $94.95
	 *   GVR 4 mil holographic rainbow (die cut / perf cut), 150 ft, $219.99
	 *   GVR 4 mil silver metallic, 75 ft, $149.99
	 *   GVR printable holographic crystal / mosaic (prism), 164 ft, $249.99
	 */
	public const STARTER_ROLLS = [
		'white glossy' => [ 'length_yd' => 50, 'price' => 94.95 ],
		'white matte'  => [ 'length_yd' => 50, 'price' => 94.95 ],
		'holographic'  => [ 'length_yd' => 50, 'price' => 219.99 ],
		'metallic'     => [ 'length_yd' => 25, 'price' => 149.99 ],
		'prism'        => [ 'length_yd' => 54.67, 'price' => 249.99 ],
	];

	public static function starter_rolls(): array {
		$rows = [];
		foreach ( self::materials() as $mat ) {
			$roll = self::STARTER_ROLLS[ strtolower( trim( (string) $mat['name'] ) ) ] ?? null;
			if ( ! $roll ) {
				continue;
			}
			$rows[ (string) $mat['id'] ] = [
				'width_in'     => 20.0,
				'length_yd'    => (float) $roll['length_yd'],
				'usable_pct'   => 89.0,
				'price'        => (float) $roll['price'],
				'laminated'    => true,
				'finish_sq_in' => 0.0,
			];
		}
		return $rows;
	}

	public static function save_settings( array $in ): array {
		$current = self::settings();
		foreach ( self::defaults() as $key => $default ) {
			if ( 'materials' === $key ) {
				continue;
			}
			if ( array_key_exists( $key, $in ) && is_numeric( $in[ $key ] ) ) {
				$current[ $key ] = min( 100000.0, max( 0.0, round( (float) $in[ $key ], 4 ) ) );
			}
		}
		if ( isset( $in['materials'] ) && is_array( $in['materials'] ) ) {
			$current['materials'] = self::clean_materials( $in['materials'] );
		}
		update_option( self::OPTION, $current, false );
		return $current;
	}

	private static function clean_materials( $rows ): array {
		$out = [];
		if ( ! is_array( $rows ) ) {
			return $out;
		}
		foreach ( $rows as $id => $row ) {
			$id = (int) ( is_array( $row ) && isset( $row['id'] ) ? $row['id'] : $id );
			if ( $id <= 0 || ! is_array( $row ) ) {
				continue;
			}
			$out[ (string) $id ] = [
				'width_in'   => max( 0.0, (float) ( $row['width_in'] ?? 0 ) ),
				'length_yd'  => max( 0.0, (float) ( $row['length_yd'] ?? 0 ) ),
				'usable_pct' => min( 100.0, max( 0.0, (float) ( $row['usable_pct'] ?? 90 ) ) ),
				'price'      => max( 0.0, (float) ( $row['price'] ?? 0 ) ),
				'laminated'  => ! empty( $row['laminated'] ),
				'finish_sq_in' => max( 0.0, (float) ( $row['finish_sq_in'] ?? 0 ) ),
			];
		}
		return $out;
	}

	/** Vinyl cost per square inch for one material, from its roll. */
	public static function material_sq_in( array $rates, int $material_id ): float {
		$row = $rates['materials'][ (string) $material_id ] ?? null;
		if ( $row ) {
			$area = $row['width_in'] * $row['length_yd'] * 36 * ( $row['usable_pct'] / 100 );
			if ( $area > 0 && $row['price'] > 0 ) {
				return $row['price'] / $area;
			}
		}
		return (float) $rates['default_sq_in'];
	}

	/** Every label material, for the Costs screen. */
	public static function materials(): array {
		$posts = get_posts( [
			'post_type'      => 'yp_material',
			'post_status'    => 'publish',
			'posts_per_page' => 100,
			'orderby'        => 'menu_order title',
			'order'          => 'ASC',
		] );
		return array_map( static function ( \WP_Post $post ): array {
			return [ 'id' => $post->ID, 'name' => get_the_title( $post ) ];
		}, $posts );
	}

	/* ---------- Recorded numbers ---------- */

	/** Called when a Shippo label is bought on the Ship screen. */
	public static function record_postage( \WC_Order $order, string $tracking, float $amount ): void {
		if ( $amount <= 0 ) {
			return;
		}
		$rows = $order->get_meta( self::META_POSTAGE, true );
		$rows = is_array( $rows ) ? $rows : [];
		$key  = '' !== $tracking ? $tracking : 'label-' . count( $rows );
		$rows[ $key ] = [ 'amount' => round( $amount, 2 ), 'at' => time() ];
		$order->update_meta_data( self::META_POSTAGE, $rows );
	}

	public static function extras( \WC_Order $order ): array {
		$rows = $order->get_meta( self::META_EXTRAS, true );
		return is_array( $rows ) ? array_values( $rows ) : [];
	}

	/** Log a reprint, waste or other cost on an order. Returns the new row. */
	public static function add_extra( \WC_Order $order, string $type, float $amount, string $note, string $ref = '' ): array {
		$rows = self::extras( $order );
		$row  = [
			'id'     => wp_generate_password( 8, false ),
			'type'   => isset( self::EXTRA_TYPES[ $type ] ) ? $type : 'other',
			'amount' => round( max( 0.0, $amount ), 2 ),
			'note'   => mb_substr( sanitize_text_field( $note ), 0, 200 ),
			'ref'    => sanitize_key( $ref ),
			'at'     => time(),
		];
		$rows[] = $row;
		$order->update_meta_data( self::META_EXTRAS, $rows );
		return $row;
	}

	public static function remove_extra( \WC_Order $order, string $id ): bool {
		$rows = self::extras( $order );
		$kept = array_values( array_filter( $rows, static fn( array $r ): bool => (string) ( $r['id'] ?? '' ) !== $id ) );
		if ( count( $kept ) === count( $rows ) ) {
			return false;
		}
		$order->update_meta_data( self::META_EXTRAS, $kept );
		return true;
	}

	/** Copy today's rates onto an order the first time it ships. */
	public function freeze_rates( $order_id, $from, $to ): void {
		if ( ! in_array( $to, [ 'shipped', 'completed' ], true ) ) {
			return;
		}
		$order = wc_get_order( $order_id );
		if ( ! $order instanceof \WC_Order || is_array( $order->get_meta( self::META_RATES, true ) ) ) {
			return;
		}
		$order->update_meta_data( self::META_RATES, self::settings() );
		$order->save_meta_data();
	}

	/* ---------- Purchases log ---------- */

	public static function expenses(): array {
		$rows = get_option( self::EXPENSES_OPTION, [] );
		$rows = is_array( $rows ) ? array_values( $rows ) : [];
		usort( $rows, static fn( array $a, array $b ): int => strcmp( (string) $b['date'], (string) $a['date'] ) );
		return $rows;
	}

	public static function add_expense( string $date, string $what, string $type, float $amount ): array {
		$rows = self::expenses();
		$d    = \DateTimeImmutable::createFromFormat( 'Y-m-d', $date, wp_timezone() );
		$row  = [
			'id'     => wp_generate_password( 8, false ),
			'date'   => $d ? $d->format( 'Y-m-d' ) : wp_date( 'Y-m-d' ),
			'what'   => mb_substr( sanitize_text_field( $what ), 0, 160 ),
			'type'   => isset( self::EXPENSE_TYPES[ $type ] ) ? $type : 'other',
			'amount' => round( max( 0.0, $amount ), 2 ),
		];
		array_unshift( $rows, $row );
		// Keep the log from growing without end: three years of buying is plenty.
		update_option( self::EXPENSES_OPTION, array_slice( $rows, 0, 1000 ), false );
		return $row;
	}

	public static function remove_expense( string $id ): bool {
		$rows = self::expenses();
		$kept = array_values( array_filter( $rows, static fn( array $r ): bool => (string) $r['id'] !== $id ) );
		if ( count( $kept ) === count( $rows ) ) {
			return false;
		}
		update_option( self::EXPENSES_OPTION, $kept, false );
		return true;
	}

	/* ---------- One order ---------- */

	/**
	 * Cost lines for one order.
	 *
	 * @return array{revenue:float, cost:float, margin:float, margin_pct:?float, recorded:float, lines:array, area_sq_in:float, labels:int, line_revenue:array}
	 */
	public static function breakdown( \WC_Order $order, ?array $rates = null ): array {
		$frozen = $order->get_meta( self::META_RATES, true );
		$rates  = $rates ?? ( is_array( $frozen ) ? array_merge( self::defaults(), $frozen ) : self::settings() );
		$lines  = [];
		$add    = static function ( string $cat, string $label, float $amount, bool $recorded, string $detail = '' ) use ( &$lines ): void {
			if ( $amount <= 0 ) {
				return;
			}
			$lines[] = [
				'category' => $cat,
				'label'    => $label,
				'detail'   => $detail,
				'amount'   => round( $amount, 2 ),
				'recorded' => $recorded,
			];
		};

		$waste     = 1 + $rates['waste_pct'] / 100;
		$area      = 0.0;
		$labels    = 0;
		$prints    = 0;
		$by_mat    = [];
		$line_rev  = [];

		foreach ( $order->get_items() as $item ) {
			if ( ! $item instanceof \WC_Order_Item_Product ) {
				continue;
			}
			$kind = self::item_line( $item );
			$line_rev[ $kind ] = ( $line_rev[ $kind ] ?? 0.0 ) + (float) $item->get_total();

			if ( '3d' === $kind ) {
				$prints += max( 1, (int) $item->get_quantity() );
				continue;
			}
			$dims = self::item_area( $item );
			if ( ! $dims ) {
				continue;
			}
			$mat              = json_decode( (string) $item->get_meta( '_yp_material_snapshot' ), true );
			$mat_id           = (int) ( $mat['id'] ?? 0 );
			$mat_name         = (string) ( $mat['name'] ?? '' );
			$key              = (string) $mat_id;
			$by_mat[ $key ]   = $by_mat[ $key ] ?? [ 'id' => $mat_id, 'name' => $mat_name, 'area' => 0.0 ];
			$by_mat[ $key ]['area'] += $dims['area'];
			$area            += $dims['area'];
			$labels          += $dims['count'];
		}

		// Vinyl, ink and lamination by printed area (plus the waste allowance).
		foreach ( $by_mat as $row ) {
			$sq   = $row['area'] * $waste;
			$name = '' !== $row['name'] ? $row['name'] : __( 'Vinyl', 'yeffoprint-core' );
			$add( 'vinyl', $name, $sq * self::material_sq_in( $rates, $row['id'] ), false, sprintf( '%s sq in', number_format_i18n( $sq, 0 ) ) );
			$mrow = $rates['materials'][ (string) $row['id'] ] ?? null;
			if ( ! $mrow || ! empty( $mrow['laminated'] ) ) {
				$add( 'laminate', __( 'Laminate', 'yeffoprint-core' ) . ' · ' . $name, $sq * $rates['laminate_sq_in'], false, sprintf( '%s sq in', number_format_i18n( $sq, 0 ) ) );
			}
			if ( $mrow && $mrow['finish_sq_in'] > 0 ) {
				$add( 'laminate', __( 'Finish', 'yeffoprint-core' ) . ' · ' . $name, $sq * $mrow['finish_sq_in'], false );
			}
		}
		if ( $area > 0 ) {
			$add( 'ink', __( 'Ink', 'yeffoprint-core' ), $area * $waste * $rates['ink_sq_in'], false, sprintf( '%s sq in printed', number_format_i18n( $area * $waste, 0 ) ) );
		}
		if ( $prints ) {
			$add( 'prints3d', __( '3D print material', 'yeffoprint-core' ), $prints * $rates['print3d_item'], false, sprintf( _n( '%s item', '%s items', $prints, 'yeffoprint-core' ), number_format_i18n( $prints ) ) );
		}

		// Packaging: one box per order, but an add-on shipped inside
		// another order's box has none of its own.
		$ships_with = (int) $order->get_meta( '_yp_ship_with_order_id' );
		if ( ! $ships_with && $order->has_shipping_address() && ( $area > 0 || $prints ) ) {
			$add( 'packaging', __( 'Packaging', 'yeffoprint-core' ), $rates['packaging_order'], false );
		}

		// Postage: the label price saved when it was bought, else the
		// shipping the customer paid less the live-rate markup.
		$postage = self::recorded_postage( $order );
		if ( null !== $postage ) {
			$add( 'postage', __( 'Postage', 'yeffoprint-core' ), $postage, true, __( 'Shippo label bought', 'yeffoprint-core' ) );
		} elseif ( ! $ships_with && (float) $order->get_shipping_total() > 0 ) {
			$add( 'postage', __( 'Postage', 'yeffoprint-core' ), max( 0.0, (float) $order->get_shipping_total() - $rates['postage_markup'] ), false, __( 'from shipping charged', 'yeffoprint-core' ) );
		}

		// Payment fee: the real WooPayments fee when it's on the order.
		[ $fee, $fee_recorded, $fee_detail ] = self::payment_fee( $order, $rates );
		$add( 'fees', __( 'Payment fee', 'yeffoprint-core' ), $fee, $fee_recorded, $fee_detail );

		// Labor.
		$typed = $order->get_meta( self::META_LABOR_MINUTES, true );
		if ( '' !== (string) $typed && is_numeric( $typed ) ) {
			$minutes = (float) $typed;
			$add( 'labor', __( 'Labor', 'yeffoprint-core' ), $minutes / 60 * $rates['labor_rate'], true, sprintf( '%s min you entered', number_format_i18n( $minutes ) ) );
		} elseif ( $area > 0 || $prints ) {
			$minutes = $rates['minutes_per_order'] + $labels / 100 * $rates['minutes_per_100'] + $prints * $rates['minutes_per_3d'];
			$add( 'labor', __( 'Labor', 'yeffoprint-core' ), $minutes / 60 * $rates['labor_rate'], false, sprintf( '%s min @ %s/h', number_format_i18n( round( $minutes ) ), html_entity_decode( wp_strip_all_tags( wc_price( $rates['labor_rate'] ) ) ) ) );
		}

		// Staff-logged reprints and waste.
		foreach ( self::extras( $order ) as $extra ) {
			$add( 'reprints', self::EXTRA_TYPES[ $extra['type'] ] ?? __( 'Other', 'yeffoprint-core' ), (float) $extra['amount'], true, (string) $extra['note'] );
		}

		$revenue  = (float) $order->get_total() - (float) $order->get_total_refunded();
		$cost     = array_sum( array_column( $lines, 'amount' ) );
		$recorded = array_sum( array_map( static fn( array $l ): float => $l['recorded'] ? $l['amount'] : 0.0, $lines ) );

		return [
			'revenue'      => round( $revenue, 2 ),
			'cost'         => round( $cost, 2 ),
			'margin'       => round( $revenue - $cost, 2 ),
			'margin_pct'   => $revenue > 0 ? round( ( $revenue - $cost ) / $revenue * 100, 1 ) : null,
			'recorded'     => round( $recorded, 2 ),
			'lines'        => $lines,
			'area_sq_in'   => round( $area, 1 ),
			'labels'       => $labels,
			'line_revenue' => $line_rev,
			'frozen'       => is_array( $frozen ),
			'extras'       => self::extras( $order ),
			'labor_minutes' => '' !== (string) $typed && is_numeric( $typed ) ? (float) $typed : null,
		];
	}

	/** Sum of live (not voided) Shippo labels' saved prices, or null when none were saved. */
	public static function recorded_postage( \WC_Order $order ): ?float {
		$rows = $order->get_meta( self::META_POSTAGE, true );
		if ( ! is_array( $rows ) || ! $rows ) {
			return null;
		}
		$voided = [];
		$labels = class_exists( 'YeffoPrint_Order_Tracking' ) ? YeffoPrint_Order_Tracking::get_shippo_labels( $order ) : [];
		foreach ( $labels as $label ) {
			if ( ! empty( $label['voided'] ) ) {
				$voided[ (string) $label['tracking_number'] ] = true;
			}
		}
		$sum = 0.0;
		foreach ( $rows as $tracking => $row ) {
			if ( isset( $voided[ (string) $tracking ] ) ) {
				continue;
			}
			$sum += (float) ( $row['amount'] ?? 0 );
		}
		return round( $sum, 2 );
	}

	/** @return array{0:float,1:bool,2:string} fee, recorded, detail */
	private static function payment_fee( \WC_Order $order, array $rates ): array {
		$paid = (float) $order->get_total();
		if ( $paid <= 0 ) {
			return [ 0.0, false, '' ];
		}
		$wcpay = $order->get_meta( '_wcpay_transaction_fee', true );
		if ( '' !== (string) $wcpay && is_numeric( $wcpay ) ) {
			return [ (float) $wcpay, true, 'WooPayments' ];
		}
		$method = strtolower( (string) $order->get_payment_method() );
		if ( false !== strpos( $method, 'venmo' ) ) {
			return [ $paid * $rates['venmo_pct'] / 100, false, 'Venmo' ];
		}
		if ( false !== strpos( $method, 'zelle' ) ) {
			return [ $paid * $rates['zelle_pct'] / 100, false, 'Zelle' ];
		}
		if ( false !== strpos( $method, 'nowpayments' ) || false !== strpos( $method, 'crypto' ) ) {
			return [ $paid * $rates['crypto_pct'] / 100, false, 'Crypto' ];
		}
		if ( false !== strpos( $method, 'woocommerce_payments' ) || false !== strpos( $method, 'stripe' ) || false !== strpos( $method, 'card' ) ) {
			return [ $paid * $rates['card_pct'] / 100 + $rates['card_fixed'], false, sprintf( 'Card %s%% + %s', $rates['card_pct'], html_entity_decode( wp_strip_all_tags( wc_price( $rates['card_fixed'] ) ) ) ) ];
		}
		return [ 0.0, false, '' ];
	}

	/** Which product line an item belongs to, for "By product line". */
	public static function item_line( \WC_Order_Item_Product $item ): string {
		if ( class_exists( 'YeffoPrint_Print_Product' ) && (int) get_post_meta( (int) $item->get_product_id(), YeffoPrint_Print_Product::META_PRINT_ID, true ) ) {
			return '3d';
		}
		if ( '' !== (string) $item->get_meta( '_yp_sticker_type' ) ) {
			return 'stickers';
		}
		if ( '' !== (string) $item->get_meta( '_yp_template_snapshot' ) ) {
			return 'template';
		}
		if ( (int) $item->get_meta( '_yp_custom_order_id' ) ) {
			return 'custom';
		}
		$order = $item->get_order();
		if ( $order && '' !== (string) $order->get_meta( '_yp_web_design_order' ) ) {
			return 'web';
		}
		return 'other';
	}

	/**
	 * Printed area of one label/sticker line: label width × height ×
	 * how many. Null when the line has no known size (3D prints, fees).
	 *
	 * @return array{area:float,count:int}|null
	 */
	public static function item_area( \WC_Order_Item_Product $item ): ?array {
		$count = class_exists( 'YeffoPrint_Order_Label_Count' ) ? YeffoPrint_Order_Label_Count::for_item( $item ) : null;
		$qty   = $count ? (int) $count['quantity'] : 0;
		if ( $qty <= 0 ) {
			return null;
		}

		$w = (float) $item->get_meta( '_yp_custom_width_in' );
		$h = (float) $item->get_meta( '_yp_custom_height_in' );
		$size    = json_decode( (string) $item->get_meta( '_yp_size_snapshot' ), true );
		$size_id = (int) ( $size['id'] ?? 0 );
		if ( ( $w <= 0 || $h <= 0 ) && $size_id ) {
			if ( 'yp_sticker_size' === get_post_type( $size_id ) && class_exists( 'YeffoPrint_Sticker_Size_Meta' ) ) {
				$w = (float) get_post_meta( $size_id, YeffoPrint_Sticker_Size_Meta::WIDTH_IN, true );
				$h = (float) get_post_meta( $size_id, YeffoPrint_Sticker_Size_Meta::HEIGHT_IN, true );
			} else {
				$w = (float) get_post_meta( $size_id, YeffoPrint_Commerce_Record_Meta::PRINT_WIDTH_MM, true ) / 25.4;
				$h = (float) get_post_meta( $size_id, YeffoPrint_Commerce_Record_Meta::PRINT_HEIGHT_MM, true ) / 25.4;
			}
		}
		if ( $w <= 0 || $h <= 0 ) {
			// No size on file: count a 2" × 1" label so the order isn't free.
			$w = 2.0;
			$h = 1.0;
		}
		// Room around each label on the sheet (gap + bleed), about 0.125".
		$area = ( $w + 0.125 ) * ( $h + 0.125 ) * $qty;
		return [ 'area' => $area, 'count' => $qty ];
	}
}
