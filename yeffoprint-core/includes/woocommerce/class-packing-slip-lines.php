<?php
/**
 * Packing slip lines for the Windows print station (direct request,
 * 2026-12-16: "can it not just all be together?" — packing slips used
 * to need a separate script with its own WooCommerce API key, GitHub
 * token and folder). The station draws these lines on a 4x6 slip with
 * GDI+ (station/YeffoPrint-Station.ps1, Print-PackingSlip), the same
 * layout the old tools/packing-slips script printed:
 *
 *   YEFFODESIGN                          #1047
 *   PACKING SLIP                   Aug 25, 2026
 *   ------------------------------------------
 *   SHIP TO / name / address
 *   ITEMS (7 total)
 *   1. Custom Labels — Modern            x5
 *       Size:      2in x 3in
 *       Label 1 (qty 3)
 *         Compound: NAD+
 *   NOTE / footer
 *
 * Each line: text, style (brand, kicker, label, item, variant, field,
 * bold, body, footer, rule, space), right (text on the right edge),
 * indent (levels), value (for 'field' rows).
 *
 * Built only from what the order already stores, so old orders work
 * too: a Template batch reads its _yp_variants / _yp_template_snapshot
 * JSON (never re-splits the joined "Label N" row text); every other
 * item prints its human-readable meta rows as they are.
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Packing_Slip_Lines {

	/** Rows already shown another way on a Template batch. */
	private const BATCH_ROWS = [ 'Customization', 'Labels in this batch' ];

	public static function for_order( \WC_Order $order ): array {
		$lines = [];
		$add   = self::adder( $lines );
		$date  = $order->get_date_created();
		self::header( $add, $order, (string) $order->get_order_number(), 'PACKING SLIP', $date ? $date->date_i18n( 'M j, Y' ) : '', (string) $order->get_shipping_method() );

		$items = $order->get_items();
		$qty   = 0;
		foreach ( $items as $item ) {
			$qty += (int) $item->get_quantity();
		}
		$add( sprintf( 'ITEMS (%d total)', $qty ), 'label' );
		$add( '', 'rule' );

		$n = 0;
		foreach ( $items as $item ) {
			++$n;
			$add( $n . '. ' . self::clean( $item->get_name() ), 'item', 'x' . (int) $item->get_quantity() );

			$variants = json_decode( (string) $item->get_meta( '_yp_variants' ), true );
			$snapshot = json_decode( (string) $item->get_meta( '_yp_template_snapshot' ), true );
			$schema   = is_array( $snapshot ) && is_array( $snapshot['field_schema'] ?? null ) ? $snapshot['field_schema'] : null;
			$batch    = is_array( $variants ) && $variants && null !== $schema;

			foreach ( $item->get_formatted_meta_data( '_', true ) as $meta ) {
				$key = self::clean( (string) $meta->display_key );
				if ( $batch && ( in_array( (string) $meta->key, self::BATCH_ROWS, true ) || preg_match( '/^Label \d+ \(qty \d+\)$/', (string) $meta->key ) ) ) {
					continue;
				}
				$value = self::clean( (string) $meta->display_value );
				if ( '' === $key || '' === $value ) {
					continue;
				}
				$add( $key, 'field', '', 1, $value );
			}

			if ( $batch ) {
				$multiple = count( $variants ) > 1;
				foreach ( array_values( $variants ) as $i => $variant ) {
					$add( $multiple ? sprintf( 'Label %d (qty %d)', $i + 1, (int) ( $variant['quantity'] ?? 0 ) ) : 'Customization', 'variant', '', 1 );
					$values = is_array( $variant['values'] ?? null ) ? $variant['values'] : [];
					foreach ( $schema as $field ) {
						$id  = (string) ( $field['id'] ?? '' );
						$val = $values[ $id ] ?? '';
						if ( '' === $id || ! is_scalar( $val ) ) {
							continue;
						}
						$val = self::clean( (string) $val );
						if ( '' !== $val ) {
							$add( self::clean( (string) ( $field['label'] ?? $id ) ), 'field', '', 2, $val );
						}
					}
				}
			}
			$add( '', 'space' );
		}

		if ( $order->get_customer_note() ) {
			$add( '', 'rule' );
			$add( 'NOTE', 'label' );
			$add( self::clean( $order->get_customer_note() ), 'body', '', 1 );
		}

		$add( '', 'rule' );
		$add( sprintf( '%d item(s), %d qty total', count( $items ), $qty ), 'footer', 'Printed ' . wp_date( 'M j, g:i A' ) );

		return $lines;
	}

	/**
	 * A remake's own slip ("#1188-R1"): only the labels being replaced and
	 * how many. The reason, who pays and the staff note stay off it, since
	 * the customer reads this.
	 */
	public static function for_remake( \WC_Order $order, array $remake ): array {
		$lines  = [];
		$add    = self::adder( $lines );
		$number = YeffoPrint_Order_Remakes::number( $order, $remake );
		self::header( $add, $order, $number, 'PACKING SLIP · REPLACEMENT LABELS', wp_date( 'M j, Y', (int) ( $remake['created'] ?? time() ) ), 'pickup' === ( $remake['ship'] ?? '' ) ? 'Pickup' : '' );

		$by = [];
		foreach ( YeffoPrint_Order_Design_Sheet::sheet( $order )['labels'] as $label ) {
			$by[ $label['key'] ] = $label;
		}
		$items = (array) ( $remake['items'] ?? [] );
		$qty   = array_sum( array_map( static fn( array $i ): int => (int) $i['qty'], $items ) );
		$add( sprintf( 'ITEMS (%d total)', $qty ), 'label' );
		$add( '', 'rule' );

		foreach ( array_values( $items ) as $n => $item ) {
			$label = $by[ $item['key'] ] ?? null;
			$add( ( $n + 1 ) . '. ' . self::clean( (string) ( $label['name'] ?? $item['title'] ) ), 'item', 'x' . (int) $item['qty'] );
			$rows = [
				[ 'Size', (string) ( $label['size'] ?? '' ) ],
				[ 'Material', (string) ( $item['material'] ?? ( $label['material'] ?? '' ) ) ],
			];
			foreach ( (array) ( $label['fields'] ?? [] ) as $field ) {
				$rows[] = [ (string) $field['label'], (string) $field['display'] ];
			}
			foreach ( $rows as [ $key, $value ] ) {
				$value = self::clean( $value );
				if ( '' !== $value ) {
					$add( self::clean( $key ), 'field', '', 1, $value );
				}
			}
			$add( '', 'space' );
		}

		$add( '', 'rule' );
		$add( sprintf( 'Replaces labels from order #%s', $order->get_order_number() ), 'footer', 'Printed ' . wp_date( 'M j, g:i A' ) );
		return $lines;
	}

	/** Appends one line to $lines per call. */
	private static function adder( array &$lines ): \Closure {
		return static function ( string $text = '', string $style = 'body', string $right = '', int $indent = 0, string $value = '' ) use ( &$lines ): void {
			$lines[] = [
				'text'   => $text,
				'style'  => $style,
				'right'  => $right,
				'indent' => $indent,
				'value'  => $value,
			];
		};
	}

	/** Store name, number, date, who it ships to and how. */
	private static function header( \Closure $add, \WC_Order $order, string $number, string $kicker, string $date, string $shipping ): void {
		$add( strtoupper( wp_strip_all_tags( get_bloginfo( 'name' ) ) ?: 'YEFFODESIGN' ), 'brand', '#' . $number );
		$add( $kicker, 'kicker', $date );
		$add( '', 'rule' );

		$add( 'SHIP TO', 'label' );
		$name    = trim( $order->get_formatted_shipping_full_name() );
		$use     = '' !== $name ? 'shipping' : 'billing';
		$name    = '' !== $name ? $name : trim( $order->get_formatted_billing_full_name() );
		$get     = static function ( string $field ) use ( $order, $use ): string {
			$method = 'get_' . $use . '_' . $field;
			return is_callable( [ $order, $method ] ) ? trim( (string) $order->$method() ) : '';
		};
		if ( '' !== $name ) {
			$add( $name, 'bold' );
		}
		foreach ( [ 'company', 'address_1', 'address_2' ] as $field ) {
			if ( '' !== $get( $field ) ) {
				$add( $get( $field ) );
			}
		}
		$city = implode( ', ', array_filter( [ $get( 'city' ), $get( 'state' ), $get( 'postcode' ) ] ) );
		if ( '' !== $city ) {
			$add( $city );
		}
		$country = $get( 'country' );
		if ( '' !== $country && 'US' !== $country ) {
			$countries = function_exists( 'WC' ) && WC()->countries ? WC()->countries->get_countries() : [];
			$add( (string) ( $countries[ $country ] ?? $country ) );
		}
		if ( '' !== $shipping ) {
			$add( wp_strip_all_tags( $shipping ), 'kicker' );
		}
		$add( '', 'rule' );
	}

	/** Plain text: no tags, entities decoded, runs of whitespace kept to single spaces. */
	private static function clean( string $text ): string {
		$text = wp_strip_all_tags( str_replace( [ '<br>', '<br/>', '<br />', '</li>', '</tr>' ], ' ', $text ) );
		$text = html_entity_decode( $text, ENT_QUOTES | ENT_HTML5, 'UTF-8' );
		return trim( preg_replace( '/\s+/u', ' ', $text ) );
	}
}
