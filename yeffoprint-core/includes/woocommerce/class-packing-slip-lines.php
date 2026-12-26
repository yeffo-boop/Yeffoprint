<?php
/**
 * Packing slip lines for the Windows print station. The station app draws
 * them on a 4x6 slip (station-app/Printing.cs, PackingSlip) under the
 * slip's QR code:
 *
 *   YEFFODESIGN                          #1047
 *   PACKING SLIP                   Aug 25, 2026
 *   ------------------------------------------
 *   SHIP TO / name / address / service
 *   ITEMS (7 total)
 *   1. Custom Labels: Modern             x5
 *      2in x 3in · White Glossy · 2 designs
 *   NOTE / footer
 *
 * Always one page (direct request 2026-12-22: "Can we shorten the slips
 * to one page now? I don't need all the label details anymore since
 * everything has barcodes and auto prints"). What each label says is on
 * the Pack screen and the order page. When an order has more than fits,
 * the size and material lines go first, then the last items become
 * "+ 4 more items".
 *
 * Each line: text, style (brand, kicker, label, item, bold, body, footer,
 * rule, space), right (text on the right edge), indent (levels), value
 * (only for 'field' rows, which slips no longer use).
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Packing_Slip_Lines {

	/**
	 * Height one page has for these lines, in 1/100": 6" less the 0.18"
	 * margins and the QR code, with a little to spare for a printer whose
	 * text runs taller.
	 */
	private const PAGE_HEIGHT = 490;

	/** Longest customer note printed; the whole one is on the order page. */
	private const NOTE_MAX = 200;

	/** Each style's font size in points (Printing.cs SlipFont). */
	private const POINTS = [ 'brand' => 13, 'kicker' => 8, 'label' => 8.5, 'item' => 10.5, 'bold' => 9.5, 'body' => 9.5, 'footer' => 7.5 ];

	public static function for_order( \WC_Order $order ): array {
		$date = $order->get_date_created();
		$head = [];
		self::header( self::adder( $head ), $order, (string) $order->get_order_number(), 'PACKING SLIP', $date ? $date->date_i18n( 'M j, Y' ) : '', (string) $order->get_shipping_method() );

		$items = [];
		foreach ( $order->get_items() as $item ) {
			$items[] = [
				'name'   => (string) $item->get_name(),
				'qty'    => (int) $item->get_quantity(),
				'detail' => self::item_detail( $item ),
			];
		}

		$foot = [];
		$add  = self::adder( $foot );
		$note = self::clean( (string) $order->get_customer_note() );
		if ( '' !== $note ) {
			$add( '', 'rule' );
			$add( 'NOTE', 'label' );
			$add( self::shorten( $note, self::NOTE_MAX ), 'body', '', 1 );
		}
		$add( '', 'rule' );
		$add( sprintf( '%d item(s), %d qty total', count( $items ), array_sum( array_column( $items, 'qty' ) ) ), 'footer', 'Printed ' . wp_date( 'M j, g:i A' ) );

		return self::one_page( $head, $items, $foot );
	}

	/**
	 * A remake's own slip ("#1188-R1"): only the items being replaced and
	 * how many. The reason, who pays and the staff note stay off it, since
	 * the customer reads this.
	 */
	public static function for_remake( \WC_Order $order, array $remake ): array {
		$number = YeffoPrint_Order_Remakes::number( $order, $remake );
		$noun   = YeffoPrint_Order_Remakes::noun( (array) ( $remake['items'] ?? [] ) );
		$head   = [];
		self::header( self::adder( $head ), $order, $number, 'PACKING SLIP · REPLACEMENT ' . strtoupper( $noun ), wp_date( 'M j, Y', (int) ( $remake['created'] ?? time() ) ), 'pickup' === ( $remake['ship'] ?? '' ) ? 'Pickup' : '' );

		$by = [];
		foreach ( YeffoPrint_Order_Design_Sheet::sheet( $order )['labels'] as $label ) {
			$by[ $label['key'] ] = $label;
		}
		$items = [];
		foreach ( (array) ( $remake['items'] ?? [] ) as $item ) {
			$label   = $by[ $item['key'] ] ?? [];
			$items[] = [
				// Which label it is, since a remake is often one of several.
				'name'   => (string) ( ( $item['title'] ?? '' ) ?: ( $label['name'] ?? '' ) ),
				'qty'    => (int) $item['qty'],
				'detail' => implode( ' · ', array_filter( [ (string) ( $label['size'] ?? '' ), (string) ( $item['material'] ?? ( $label['material'] ?? '' ) ) ] ) ),
			];
		}

		$foot = [];
		$add  = self::adder( $foot );
		$add( '', 'rule' );
		$add( sprintf( 'Replaces %s from order #%s', $noun, $order->get_order_number() ), 'footer', 'Printed ' . wp_date( 'M j, g:i A' ) );

		return self::one_page( $head, $items, $foot );
	}

	/**
	 * "2in x 3in · White Glossy · 2 designs". An item with no material (a
	 * 3D print, say) adds its other picks, such as colors, since no
	 * barcode tells those apart.
	 */
	private static function item_detail( \WC_Order_Item $item ): string {
		$rows = [];
		foreach ( $item->get_formatted_meta_data( '_', true ) as $meta ) {
			$key   = self::clean( (string) $meta->display_key );
			$value = self::clean( (string) $meta->display_value );
			if ( '' !== $key && '' !== $value ) {
				$rows[ $key ] = $value;
			}
		}
		$parts    = array_values( array_filter( [ $rows['Size'] ?? '', $rows['Material'] ?? '' ] ) );
		$variants = json_decode( (string) $item->get_meta( '_yp_variants' ), true );
		if ( is_array( $variants ) && $variants ) {
			if ( count( $variants ) > 1 ) {
				$parts[] = sprintf( '%d designs', count( $variants ) );
			}
		} elseif ( ! isset( $rows['Material'] ) ) {
			unset( $rows['Size'] );
			foreach ( $rows as $key => $value ) {
				$parts[] = $key . ': ' . $value;
			}
		}
		return self::shorten( implode( ' · ', $parts ), 110 );
	}

	/**
	 * The whole slip, never taller than a page.
	 *
	 * @param array[] $items [ { name, qty, detail } ]
	 */
	private static function one_page( array $head, array $items, array $foot ): array {
		$count = count( $items );
		$title = [];
		$add   = self::adder( $title );
		$add( sprintf( 'ITEMS (%d total)', array_sum( array_column( $items, 'qty' ) ) ), 'label' );
		$add( '', 'rule' );
		$room = self::PAGE_HEIGHT - self::height( array_merge( $head, $title, $foot ) );

		$rows = [];
		foreach ( [ true, false ] as $with_detail ) {
			$rows = [];
			foreach ( $items as $n => $item ) {
				$row = [];
				$add = self::adder( $row );
				$add( ( $n + 1 ) . '. ' . self::shorten( self::clean( $item['name'] ), 80 ), 'item', 'x' . $item['qty'] );
				if ( $with_detail && '' !== $item['detail'] ) {
					$add( self::clean( $item['detail'] ), 'kicker', '', 1 );
				}
				$rows[] = $row;
			}
			if ( self::height( array_merge( [], ...$rows ) ) <= $room ) {
				return array_merge( $head, $title, array_merge( [], ...$rows ), $foot );
			}
		}

		$more = [];
		$add  = self::adder( $more );
		$add( '+ more', 'bold' );
		$room -= self::height( $more );
		$shown = [];
		$n     = 0;
		foreach ( $rows as $row ) {
			if ( self::height( array_merge( $shown, $row ) ) > $room ) {
				break;
			}
			$shown = array_merge( $shown, $row );
			$n++;
		}
		$more[0]['text'] = $n
			? sprintf( '+ %d more %s', $count - $n, 1 === $count - $n ? 'item' : 'items' )
			: sprintf( '%d items: see the Pack screen', $count );
		return array_merge( $head, $title, $shown, $more, $foot );
	}

	/** About how tall the station draws these lines (Printing.cs PackingSlip), in 1/100", rounding up. */
	private static function height( array $lines ): float {
		$total = 0.0;
		foreach ( $lines as $line ) {
			if ( 'rule' === $line['style'] ) {
				$total += 12;
				continue;
			}
			if ( 'space' === $line['style'] ) {
				$total += 6;
				continue;
			}
			$em    = ( self::POINTS[ $line['style'] ] ?? 9.5 ) * 100 / 72;
			$width = ( 364 - 14 * $line['indent'] ) * ( '' !== $line['right'] ? 0.68 : 1 );
			$chars = max( 1, (int) floor( $width / ( $em * 0.58 ) ) );
			$rows  = substr_count( wordwrap( $line['text'], $chars, "\n", true ), "\n" ) + 1;
			$total += $rows * $em * 1.36 + 3;
		}
		return $total;
	}

	private static function shorten( string $text, int $max ): string {
		return mb_strlen( $text ) > $max ? rtrim( mb_substr( $text, 0, $max - 1 ) ) . '…' : $text;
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
			$add( self::shorten( $name, 60 ), 'bold' );
		}
		foreach ( [ 'company', 'address_1', 'address_2' ] as $field ) {
			if ( '' !== $get( $field ) ) {
				$add( self::shorten( $get( $field ), 80 ) );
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
			$add( self::shorten( self::clean( $shipping ), 100 ), 'kicker' );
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
