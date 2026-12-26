<?php
/**
 * "Change template" on an order that hasn't shipped (direct request
 * 2026-12-21: "If a customer chooses the wrong template when ordering, am
 * I able to fix that?"). One Template batch moves to another design:
 *
 * - Each label's quantity stays, and its answers carry over by field id,
 *   then by the field's name (older orders froze their own fields).
 *   Colors carry over only when the customer picked something other than
 *   the old design's own color, so the new design keeps its look.
 * - Size and material stay when the new design comes in them; otherwise
 *   staff pick one.
 * - A paid order's price never changes. On an unpaid order a new size or
 *   material reprices the line at the order's bulk tier (hand-set prices
 *   stay) and the pay link charges the new total.
 * - Labels of that line go back to "not designed", "not sent" and "not
 *   packed", so Production view, Print runs and Pack show them again. An
 *   order already in Curing or Preparing returns to In Production.
 *
 * Custom label lines (no design behind them, so Production view has
 * nothing to draw) can move onto a design too, and every custom line of
 * one size and material can move together (direct request 2026-12-26).
 *
 * plan() works out the new line for the order page's form without saving;
 * apply() checks the submitted answers like checkout does and saves.
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Order_Template_Change {

	/** Statuses after every label was sent, which go back to In Production. */
	private const PRINTED_STATUSES = [ 'curing', 'preparing' ];

	public static function can_change( \WC_Order $order ): bool {
		return YeffoPrint_Order_Label_Changes::admin_can_edit( $order )
			|| ( in_array( $order->get_status(), self::PRINTED_STATUSES, true ) && ! YeffoPrint_Order_Label_Changes::has_shipment( $order ) );
	}

	/** The order's label lines, for the order page's picker. Custom lines that match come together first, as one choice. */
	public static function lines( \WC_Order $order ): array {
		if ( ! self::can_change( $order ) ) {
			return [];
		}
		$out    = [];
		$groups = [];
		foreach ( YeffoPrint_Order_Label_Changes::editable_lines( $order ) as $line ) {
			$item = $order->get_item( (int) $line['item_id'] );
			if ( self::is_wrap( $item ) ) {
				continue;
			}
			$row = [
				'item_ids'    => [ (int) $line['item_id'] ],
				'template_id' => self::template_id( $item ),
				'name'        => (string) $line['name'],
				'details'     => (string) $line['details'],
				'quantity'    => (int) array_sum( array_column( $line['labels'], 'quantity' ) ),
			];
			if ( 'custom' === $line['kind'] ) {
				// They're all named "Custom Order Labels", so the picker says what each one is.
				$text = trim( (string) $item->get_meta( '_yp_compound_strength_snapshot' ) );
				if ( '' !== $text ) {
					$row['name'] = $text;
				}
				$groups[ self::match_key( $item ) ][] = $row;
			}
			$out[] = $row;
		}
		foreach ( array_reverse( $groups ) as $rows ) {
			if ( count( $rows ) > 1 ) {
				array_unshift( $out, [
					'item_ids'    => array_merge( ...array_column( $rows, 'item_ids' ) ),
					'template_id' => 0,
					/* translators: %d: how many order lines */
					'name'        => sprintf( __( 'All %d custom lines', 'yeffoprint-core' ), count( $rows ) ),
					'details'     => $rows[0]['details'],
					'quantity'    => (int) array_sum( array_column( $rows, 'quantity' ) ),
				] );
			}
		}
		return $out;
	}

	/**
	 * The line as it would be on $template_id. Several custom lines come
	 * back as one list of labels, numbered through in line order.
	 *
	 * @param int[] $item_ids
	 * @return array|\WP_Error
	 */
	public static function plan( \WC_Order $order, array $item_ids, int $template_id, int $size_id = 0, int $material_id = 0 ) {
		$items = self::check( $order, $item_ids, $template_id );
		if ( is_wp_error( $items ) ) {
			return $items;
		}
		$item = $items[0];

		$new_schema = YeffoPrint_Field_Schema::get_with_colors( $template_id );
		$old_size   = self::snapshot_id( $item, '_yp_size_snapshot' );
		$old_mat    = self::snapshot_id( $item, '_yp_material_snapshot' );
		$sizes      = self::sizes( $template_id, $old_size );
		$materials  = self::materials( $template_id, $old_mat );
		$size_id    = self::pick( $sizes, $size_id, $old_size );
		$mat_id     = self::pick( $materials, $material_id, $old_mat );

		$labels = [];
		$notes  = [];
		$links  = [];
		foreach ( $items as $line ) {
			$source = self::source( $line, $new_schema );
			foreach ( $source['variants'] as $variant ) {
				$carried = self::carry( $source['schema'], $new_schema, (array) ( $variant['values'] ?? [] ) );
				foreach ( $carried['notes'] as $note ) {
					$notes[ $note ][] = count( $labels ) + 1;
				}
				foreach ( $new_schema as $field ) {
					if ( 'qr_code' === ( $field['type'] ?? '' ) && '' !== $carried['values'][ $field['id'] ] ) {
						$links[] = [ 'url' => $carried['values'][ $field['id'] ] ];
					}
				}
				$labels[] = [
					'index'    => count( $labels ),
					'quantity' => (int) ( $variant['quantity'] ?? 0 ),
					'fields'   => array_values( array_map( static function ( array $field ) use ( $carried ): array {
						return YeffoPrint_Order_Label_Changes::field_payload( $field, $carried['values'][ $field['id'] ] );
					}, $new_schema ) ),
				];
			}
		}

		return [
			'item_id'     => $item->get_id(),
			'template_id' => $template_id,
			'title'       => self::title( $template_id ),
			'from'        => count( $items ) > 1
				/* translators: %d: how many order lines */
				? sprintf( __( '%d custom lines', 'yeffoprint-core' ), count( $items ) )
				: $item->get_name(),
			'sizes'       => $sizes,
			'size_id'     => $size_id,
			'materials'   => $materials,
			'material_id' => $mat_id,
			'labels'      => $labels,
			'notes'       => self::numbered( $notes, count( $labels ) ),
			'warnings'    => self::warnings( $order, $items ),
			'reprices'    => YeffoPrint_Order_Label_Changes::can_edit_quantities( $order ),
			'qr_svgs'     => (object) YeffoPrint_Order_Design_Sheet::qr_svgs( [ [ 'qr_codes' => $links ] ] ),
			'preview'     => $size_id ? self::preview( $item, $template_id, $size_id, $size_id !== $old_size ) : null,
		];
	}

	/**
	 * @param int[] $item_ids
	 * @param mixed $raw {label_index: {field_id: value}}
	 * @return string[]|\WP_Error What changed, one line each.
	 */
	public static function apply( \WC_Order $order, array $item_ids, int $template_id, int $size_id, int $material_id, $raw, string $who ) {
		$items = self::check( $order, $item_ids, $template_id );
		if ( is_wp_error( $items ) ) {
			return $items;
		}
		$item = $items[0];

		$old_size = self::snapshot_id( $item, '_yp_size_snapshot' );
		$old_mat  = self::snapshot_id( $item, '_yp_material_snapshot' );
		if ( ! $size_id || $size_id !== self::pick( self::sizes( $template_id, $old_size ), $size_id, 0 ) ) {
			return new \WP_Error( 'yeffoprint_invalid_size', __( 'Choose a size the new design comes in.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}
		if ( ! $material_id || $material_id !== self::pick( self::materials( $template_id, $old_mat ), $material_id, 0 ) ) {
			return new \WP_Error( 'yeffoprint_invalid_material', __( 'Choose a material the new design comes in.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}

		$product_id = YeffoPrint_Linked_Product::get_linked_product_id( $template_id );
		if ( ! $product_id || ! wc_get_product( $product_id ) ) {
			return new \WP_Error( 'yeffoprint_no_template_product', __( 'This design is not orderable yet.', 'yeffoprint-core' ), [ 'status' => 503 ] );
		}

		// Every label is checked before any line is written.
		$new_schema = YeffoPrint_Field_Schema::get_with_colors( $template_id );
		$raw        = is_array( $raw ) ? $raw : [];
		$sources    = [];
		foreach ( $items as $line ) {
			$sources[ $line->get_id() ] = self::source( $line, $new_schema );
		}
		$total = array_sum( array_map( static function ( array $source ): int {
			return count( $source['variants'] );
		}, $sources ) );
		if ( count( $raw ) !== $total ) {
			return new \WP_Error( 'yeffoprint_missing_label', __( 'The order changed while this was open. Reload it and try again.', 'yeffoprint-core' ), [ 'status' => 409 ] );
		}
		$number  = 0;
		$cleaned = [];
		foreach ( $sources as $line_id => $source ) {
			foreach ( $source['variants'] as $variant ) {
				$submitted = $raw[ $number ] ?? $raw[ (string) $number ] ?? null;
				$number++;
				if ( ! is_array( $submitted ) ) {
					return new \WP_Error( 'yeffoprint_missing_label', __( 'The order changed while this was open. Reload it and try again.', 'yeffoprint-core' ), [ 'status' => 409 ] );
				}
				$clean = YeffoPrint_Field_Schema::sanitize_variants(
					[ [ 'quantity' => max( 1, (int) ( $variant['quantity'] ?? 0 ) ), 'values' => array_filter( $submitted, 'is_scalar' ) ] ],
					self::relax_required( $source['schema'], $new_schema, (array) ( $variant['values'] ?? [] ) )
				);
				if ( is_wp_error( $clean ) ) {
					return $total > 1
						/* translators: 1: label number, 2: what's wrong */
						? new \WP_Error( $clean->get_error_code(), sprintf( __( 'Label %1$d: %2$s', 'yeffoprint-core' ), $number, $clean->get_error_message() ), [ 'status' => 400 ] )
						: $clean;
				}
				$cleaned[ $line_id ][] = $clean[0];
			}
		}

		$changed   = [];
		$can_price = YeffoPrint_Order_Label_Changes::can_edit_quantities( $order );
		$reprice   = false;
		foreach ( $items as $line ) {
			$lines   = self::write( $order, $line, $template_id, $product_id, $size_id, $material_id, $cleaned[ $line->get_id() ], $new_schema, $can_price );
			$reprice = $reprice || ( $can_price && count( $lines ) > 1 );
			$changed = array_merge( $changed, $lines );
		}

		if ( $reprice && YeffoPrint_Order_Label_Changes::reprice_unpaid_labels( $order ) ) {
			if ( $order->get_coupon_codes() ) {
				$order->recalculate_coupons();
			} else {
				$order->calculate_totals();
			}
			/* translators: %s: order total */
			$changed[] = sprintf( __( 'New total: %s', 'yeffoprint-core' ), html_entity_decode( wp_strip_all_tags( wc_price( (float) $order->get_total() ) ) ) );
		}

		$order->add_order_note( sprintf(
			/* translators: 1: who made the change, 2: one line per change */
			__( "Template changed (%1\$s):\n%2\$s", 'yeffoprint-core' ),
			$who,
			implode( "\n", $changed )
		) );
		if ( in_array( $order->get_status(), self::PRINTED_STATUSES, true ) ) {
			$order->set_status( YeffoPrint_Order_Production_Status::STATUS, __( 'Its new design still has to print.', 'yeffoprint-core' ) );
		}
		$order->save();

		return $changed;
	}

	/** Moves one checked line onto the design. @return string[] What changed, the design first. */
	private static function write( \WC_Order $order, \WC_Order_Item_Product $item, int $template_id, int $product_id, int $size_id, int $material_id, array $variants, array $new_schema, bool $can_price ): array {
		$old_size     = self::snapshot_id( $item, '_yp_size_snapshot' );
		$old_mat      = self::snapshot_id( $item, '_yp_material_snapshot' );
		$old_material = (string) $item->get_meta( __( 'Material', 'yeffoprint-core' ) );
		$changed      = [ sprintf( '%s → %s', $item->get_name(), self::title( $template_id ) ) ];

		if ( YeffoPrint_Order_Label_Changes::is_custom_labels_row( $item ) ) {
			$summary = YeffoPrint_Field_Schema::format_variant_summary( $variants[0], $new_schema );
			if ( '' !== $summary ) {
				$changed[0] .= ' (' . $summary . ')';
			}
			YeffoPrint_Order_Item_Meta::clear_custom_row( $item );
		}
		$item->set_product_id( $product_id );
		$item->set_name( self::title( $template_id ) );
		$item->update_meta_data( '_yp_template_snapshot', wp_json_encode( [
			'id'           => $template_id,
			'title'        => get_the_title( $template_id ),
			'field_schema' => $new_schema,
		] ) );
		$item->update_meta_data( '_yp_variants', wp_json_encode( $variants ) );
		YeffoPrint_Order_Item_Meta::rewrite_variant_rows( $item, $variants, $new_schema );

		$pricing = json_decode( (string) $item->get_meta( '_yp_pricing_snapshot' ), true );
		if ( $size_id !== $old_size ) {
			$label     = __( 'Size', 'yeffoprint-core' );
			$changed[] = sprintf( '%s: %s → %s', $label, (string) $item->get_meta( $label ), get_the_title( $size_id ) );
			$snapshot  = YeffoPrint_Order_Item_Meta::record_snapshot( $size_id );
			$item->update_meta_data( '_yp_size_snapshot', wp_json_encode( $snapshot ) );
			$item->update_meta_data( $label, get_the_title( $size_id ) );
			$item->delete_meta_data( '_yp_custom_width_in' );
			$item->delete_meta_data( '_yp_custom_height_in' );
			if ( is_array( $pricing ) ) {
				$pricing['size_adjustment'] = $snapshot['price_adjustment'];
			}
		}
		if ( $material_id !== $old_mat ) {
			$label     = __( 'Material', 'yeffoprint-core' );
			$changed[] = sprintf( '%s: %s → %s', $label, (string) $item->get_meta( $label ), get_the_title( $material_id ) );
			$snapshot  = YeffoPrint_Order_Item_Meta::record_snapshot( $material_id );
			$item->update_meta_data( '_yp_material_snapshot', wp_json_encode( $snapshot ) );
			$item->update_meta_data( $label, get_the_title( $material_id ) );
			if ( is_array( $pricing ) ) {
				$pricing['material_adjustment'] = $snapshot['price_adjustment'];
			}
		}

		// Paid: the line keeps its price and its record of how it was priced.
		if ( $can_price && count( $changed ) > 1 && is_array( $pricing ) ) {
			$item->update_meta_data( '_yp_pricing_snapshot', wp_json_encode( $pricing ) );
		}
		$item->save();

		self::update_proof_request( (int) $item->get_meta( '_yp_custom_order_id' ), $template_id, $size_id, $material_id, $variants, $new_schema );
		self::reset_progress( $order, $item->get_id(), $old_material );

		return $changed;
	}

	/* ---------- Carrying answers over ---------- */

	/**
	 * One label's answers on the new design's fields. Nothing the
	 * customer typed is dropped quietly: notes name what has no place.
	 *
	 * @return array{values: array<string,string>, notes: string[]}
	 */
	public static function carry( array $old_schema, array $new_schema, array $old_values ): array {
		$values = [];
		$notes  = [];
		$used   = [];
		$filled = [];
		$blank  = [];
		foreach ( $new_schema as $field ) {
			$old = self::matching_field( $field, $old_schema );
			if ( ! $old ) {
				// Wording that opens with a strength would contradict this label's own.
				$amount                 = ! empty( $field['amount'] );
				$values[ $field['id'] ] = $amount ? '' : (string) ( $field['default'] ?? '' );
				if ( $amount || ! empty( $field['times'] ) ) {
					$blank[] = $field['label'];
				}
				if ( '' !== $values[ $field['id'] ] && in_array( $field['type'] ?? '', [ 'text', 'textarea', 'choice' ], true ) ) {
					$filled[] = $field['label'];
				}
				continue;
			}
			$used[ $old['id'] ] = true;
			$value              = (string) ( $old_values[ $old['id'] ] ?? '' );
			$type               = (string) ( $field['type'] ?? '' );

			if ( 'color_choice' === $type ) {
				$picked = '' !== $value && 0 !== strcasecmp( $value, (string) ( $old['default'] ?? '' ) );
				$value  = YeffoPrint_Label_Color_Meta::sanitize_pick( $field, $picked ? $value : '' );
			} elseif ( 'logo' === $type && '' !== $value ) {
				$value = self::carry_logo( $field, $value, $notes );
			} elseif ( 'choice' === $type && '' !== $value && ! in_array( $value, (array) ( $field['options'] ?? [] ), true ) ) {
				/* translators: 1: field name, 2: the customer's answer */
				$notes[] = sprintf( __( '%1$s “%2$s” isn’t a choice on the new design. Pick another.', 'yeffoprint-core' ), $field['label'], $value );
				$value   = '';
			} elseif ( mb_strlen( $value ) > (int) ( $field['max_chars'] ?? PHP_INT_MAX ) ) {
				/* translators: 1: field name, 2: character limit */
				$notes[] = sprintf( __( '%1$s is longer than the new design allows (%2$d characters). Shorten it.', 'yeffoprint-core' ), $field['label'], (int) $field['max_chars'] );
			}
			$values[ $field['id'] ] = $value;
		}

		if ( $filled ) {
			/* translators: %s: field names */
			$notes[] = sprintf( __( 'The customer never saw these. They’re filled with the new design’s standard wording, so check they’re right: %s', 'yeffoprint-core' ), implode( ', ', $filled ) );
		}

		if ( $blank ) {
			/* translators: %s: field names */
			$notes[] = sprintf( __( 'The strength carries over as the total in the vial. These are blank, so fill them in to match it: %s', 'yeffoprint-core' ), implode( ', ', $blank ) );
		}

		foreach ( $old_schema as $old ) {
			$value = (string) ( $old_values[ $old['id'] ] ?? '' );
			if ( '' === $value || isset( $used[ $old['id'] ] ) ) {
				continue;
			}
			if ( 'color_choice' === ( $old['type'] ?? '' ) && 0 === strcasecmp( $value, (string) ( $old['default'] ?? '' ) ) ) {
				continue;
			}
			/* translators: 1: field name, 2: the customer's answer */
			$notes[] = sprintf( __( 'The new design has no place for %1$s: %2$s', 'yeffoprint-core' ), $old['label'], YeffoPrint_Field_Schema::display_value( $old, $value ) );
		}

		return [ 'values' => $values, 'notes' => $notes ];
	}

	/** The old field with the same id, else the same name, always of the same type. */
	private static function matching_field( array $field, array $old_schema ): ?array {
		$name = static function ( array $f ): string {
			return strtolower( trim( (string) ( $f['label'] ?? '' ) ) );
		};
		foreach ( [ 'id', 'label' ] as $by ) {
			foreach ( $old_schema as $old ) {
				if ( ( $old['type'] ?? '' ) !== ( $field['type'] ?? '' ) ) {
					continue;
				}
				if ( 'id' === $by ? $old['id'] === $field['id'] : $name( $old ) === $name( $field ) ) {
					return $old;
				}
			}
		}
		return null;
	}

	/** Keeps the logo in the same spot, or moves it to the new design's first one. */
	private static function carry_logo( array $field, string $value, array &$notes ): string {
		$logo  = YeffoPrint_Logo_Files::parse( $value );
		$spots = array_column( (array) ( $field['options'] ?? [] ), 'key' );
		if ( ! $logo || ! $spots || in_array( $logo['spot'], $spots, true ) ) {
			return $value;
		}
		$moved   = implode( '|', array_filter( [ $logo['code'], $spots[0], $logo['size'], $logo['color'], $logo['anyway'] ? 'anyway' : '' ] ) );
		/* translators: %s: where the logo goes now */
		$notes[] = sprintf( __( 'The logo moves to a spot the new design has: %s', 'yeffoprint-core' ), YeffoPrint_Logo_Files::display( $field, $moved ) );
		return $moved;
	}

	/** A required field this label already had blank (staff may skip Brand) doesn't block the change. */
	private static function relax_required( array $old_schema, array $new_schema, array $old_values ): array {
		return array_map( static function ( array $field ) use ( $old_schema, $old_values ): array {
			$old = self::matching_field( $field, $old_schema );
			if ( $old && '' === (string) ( $old_values[ $old['id'] ] ?? '' ) ) {
				$field['required'] = false;
			}
			return $field;
		}, $new_schema );
	}

	/* ---------- What the new design comes in ---------- */

	private static function sizes( int $template_id, int $current ): array {
		$has_box = YeffoPrint_Label_Svg::has( $template_id, 'box' );
		$out     = [];
		foreach ( self::records( $template_id, YeffoPrint_Template_Meta::COMPATIBLE_SIZES, 'yp_size' ) as $id ) {
			$has_dimensions = (float) get_post_meta( $id, YeffoPrint_Commerce_Record_Meta::PRINT_WIDTH_MM, true ) > 0;
			// "Custom" has no size of its own: only the order's own typed one can stay.
			if ( ( ! $has_dimensions && $id !== $current ) || ( 'box' === YeffoPrint_Commerce_Record_Meta::size_layout( $id ) && ! $has_box ) ) {
				continue;
			}
			$out[] = [ 'id' => $id, 'name' => self::title( $id ) ];
		}
		return $out;
	}

	private static function materials( int $template_id, int $current ): array {
		$out = [];
		foreach ( self::records( $template_id, YeffoPrint_Template_Meta::COMPATIBLE_MATERIALS, 'yp_material' ) as $id ) {
			if ( $id === $current || get_post_meta( $id, YeffoPrint_Commerce_Record_Meta::IN_STOCK, true ) ) {
				$out[] = [ 'id' => $id, 'name' => self::title( $id ) ];
			}
		}
		return $out;
	}

	/** Published records the design lists; every published one when it lists none (same rule as Create Order). */
	private static function records( int $template_id, string $meta_key, string $post_type ): array {
		$ids = array_filter( array_map( 'absint', (array) get_post_meta( $template_id, $meta_key, true ) ) );
		if ( ! $ids ) {
			$ids = get_posts( [ 'post_type' => $post_type, 'post_status' => 'publish', 'posts_per_page' => -1, 'orderby' => 'menu_order title', 'order' => 'ASC', 'fields' => 'ids' ] );
		}
		return array_values( array_filter( array_map( 'intval', $ids ), static function ( int $id ) use ( $post_type ): bool {
			return $post_type === get_post_type( $id ) && 'publish' === get_post_status( $id );
		} ) );
	}

	/** $wanted when it's on the list, else $fallback when it is, else 0 (staff must choose). */
	private static function pick( array $list, int $wanted, int $fallback ): int {
		$ids = array_column( $list, 'id' );
		foreach ( [ $wanted, $fallback ] as $id ) {
			if ( $id && in_array( $id, $ids, true ) ) {
				return $id;
			}
		}
		return 0;
	}

	/** The file and finished size the picture is drawn from, as Production view does. */
	private static function preview( \WC_Order_Item_Product $item, int $template_id, int $size_id, bool $new_size ): ?array {
		$print = YeffoPrint_Order_Design_Sheet::template_print_info(
			$template_id,
			$size_id,
			$new_size ? 0.0 : (float) $item->get_meta( '_yp_custom_width_in' ),
			$new_size ? 0.0 : (float) $item->get_meta( '_yp_custom_height_in' )
		);
		if ( ! $print ) {
			return null;
		}
		$svgs = YeffoPrint_Order_Design_Sheet::label_svgs( [ [ 'print' => $print ] ] );
		return isset( $svgs[ $print['svg'] ] ) ? array_merge( $print, [ 'svg' => $svgs[ $print['svg'] ] ] ) : null;
	}

	/* ---------- Checks and bookkeeping ---------- */

	/** @return \WC_Order_Item_Product[]|\WP_Error */
	private static function check( \WC_Order $order, array $item_ids, int $template_id ) {
		if ( ! self::can_change( $order ) ) {
			return new \WP_Error( 'yeffoprint_order_locked', __( 'This order has shipped or is closed, so its template can no longer be changed.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}
		// From the order's own list, not get_item(): that one loads any order's item, and a separate copy of it.
		$all      = $order->get_items();
		$items    = [];
		$item_ids = array_values( array_unique( array_map( 'intval', $item_ids ) ) );
		foreach ( $item_ids as $item_id ) {
			$item   = $all[ $item_id ] ?? null;
			$custom = $item instanceof \WC_Order_Item_Product && YeffoPrint_Order_Label_Changes::is_custom_labels_row( $item );
			if ( ! $custom && ( ! $item instanceof \WC_Order_Item_Product || ! YeffoPrint_Order_Label_Changes::template_schema( $item ) ) ) {
				return new \WP_Error( 'yeffoprint_not_a_template_line', __( 'That line isn’t a label.', 'yeffoprint-core' ), [ 'status' => 400 ] );
			}
			if ( $items && ( ! $custom || self::match_key( $item ) !== self::match_key( $items[0] ) ) ) {
				return new \WP_Error( 'yeffoprint_lines_differ', __( 'Those lines aren’t the same size and material. Change them one at a time.', 'yeffoprint-core' ), [ 'status' => 400 ] );
			}
			$items[] = $item;
		}
		if ( ! $items || ( count( $items ) > 1 && ! YeffoPrint_Order_Label_Changes::is_custom_labels_row( $items[0] ) ) ) {
			return new \WP_Error( 'yeffoprint_not_a_template_line', __( 'That line isn’t a label.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}
		$item = $items[0];
		if ( 'yp_template' !== get_post_type( $template_id ) || 'publish' !== get_post_status( $template_id ) ) {
			return new \WP_Error( 'yeffoprint_invalid_template', __( 'Please choose a valid design.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}
		if ( $template_id === self::template_id( $item ) ) {
			return new \WP_Error( 'yeffoprint_same_template', __( 'The label already uses that design.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}
		if ( self::is_wrap( $item ) || ( class_exists( 'YeffoPrint_Pen_Wraps' ) && YeffoPrint_Pen_Wraps::is_wrap_template( $template_id ) ) ) {
			return new \WP_Error( 'yeffoprint_pen_wrap', __( 'Pen wraps have their own sizes and prices, so they can’t be swapped with a label.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}
		return $items;
	}

	/** Lines that can move together: same size (typed ones by their inches) and material. */
	private static function match_key( \WC_Order_Item_Product $item ): string {
		return implode( '|', [
			self::snapshot_id( $item, '_yp_size_snapshot' ),
			(string) $item->get_meta( '_yp_custom_width_in' ),
			(string) $item->get_meta( '_yp_custom_height_in' ),
			self::snapshot_id( $item, '_yp_material_snapshot' ),
		] );
	}

	/** @param array<string,int[]> $notes Note => label numbers. Says which labels when it isn't all of them. */
	private static function numbered( array $notes, int $total ): array {
		$out = [];
		foreach ( $notes as $note => $numbers ) {
			$out[] = count( $numbers ) < $total
				/* translators: 1: label numbers, 2: the note */
				? sprintf( _n( 'Label %1$s: %2$s', 'Labels %1$s: %2$s', count( $numbers ), 'yeffoprint-core' ), implode( ', ', $numbers ), $note )
				: $note;
		}
		return $out;
	}

	/** The line's fields and labels as they are now, a custom one read like a Template batch. */
	private static function source( \WC_Order_Item_Product $item, array $new_schema ): array {
		if ( YeffoPrint_Order_Label_Changes::is_custom_labels_row( $item ) ) {
			return YeffoPrint_Order_Label_Changes::custom_as_template( $item, $new_schema );
		}
		return [
			'schema'   => YeffoPrint_Order_Label_Changes::template_schema( $item ),
			'variants' => YeffoPrint_Order_Label_Changes::variants( $item ),
		];
	}

	private static function is_wrap( $item ): bool {
		return $item instanceof \WC_Order_Item_Product && class_exists( 'YeffoPrint_Pen_Wraps' ) && YeffoPrint_Pen_Wraps::is_wrap_template( self::template_id( $item ) );
	}

	private static function template_id( \WC_Order_Item_Product $item ): int {
		return self::snapshot_id( $item, '_yp_template_snapshot' );
	}

	private static function snapshot_id( \WC_Order_Item_Product $item, string $key ): int {
		$snapshot = json_decode( (string) $item->get_meta( $key ), true );
		return (int) ( $snapshot['id'] ?? 0 );
	}

	private static function title( int $post_id ): string {
		return html_entity_decode( get_the_title( $post_id ), ENT_QUOTES, 'UTF-8' );
	}

	/** @param \WC_Order_Item_Product[] $items */
	private static function warnings( \WC_Order $order, array $items ): array {
		$out   = [];
		$sent  = false;
		$proof = false;
		foreach ( $items as $item ) {
			$sent  = $sent || self::keys_of( array_keys( YeffoPrint_Order_Print_Progress::sent( $order ) ), $item->get_id() );
			$proof = $proof || (int) $item->get_meta( '_yp_custom_order_id' );
		}
		if ( $sent ) {
			$out[] = __( 'Labels from this line already went to VersaWorks with the old design. Delete that job if it hasn’t printed. The new ones will show in Print runs.', 'yeffoprint-core' );
		}
		if ( $proof ) {
			$out[] = __( 'This line has a proof request. Upload a new proof if the customer should approve the new design.', 'yeffoprint-core' );
		}
		if ( class_exists( 'YeffoPrint_Order_Print_Art' ) && YeffoPrint_Order_Print_Art::replaces_form( $order ) && YeffoPrint_Order_Print_Art::sheet_labels( $order ) ) {
			$out[] = __( 'Uploaded print-ready art prints on this order instead of its template labels. Turn that off in Print-ready files to print the new design.', 'yeffoprint-core' );
		}
		return $out;
	}

	/** @param string[] $keys "itemId:index" */
	private static function keys_of( array $keys, int $item_id ): array {
		return array_values( array_filter( array_map( 'strval', $keys ), static function ( string $key ) use ( $item_id ): bool {
			return 0 === strpos( $key, $item_id . ':' );
		} ) );
	}

	/** The line's labels are new: not designed, not at VersaWorks, not in the box. */
	private static function reset_progress( \WC_Order $order, int $item_id, string $old_material ): void {
		foreach ( [
			YeffoPrint_Order_Design_Sheet::META_KEY  => YeffoPrint_Order_Design_Sheet::designed( $order ),
			YeffoPrint_Order_Print_Progress::META    => YeffoPrint_Order_Print_Progress::sent( $order ),
		] as $meta_key => $saved ) {
			$stale = self::keys_of( array_keys( $saved ), $item_id );
			if ( $stale ) {
				$order->update_meta_data( $meta_key, wp_json_encode( (object) array_diff_key( $saved, array_flip( $stale ) ) ) );
			}
		}

		// Pack ticks sit on the box's root order (add-ons ship with it).
		$root_id = class_exists( 'YeffoPrint_Order_Addon' ) ? YeffoPrint_Order_Addon::root_id_for( $order ) : $order->get_id();
		$root    = $root_id === $order->get_id() ? $order : wc_get_order( $root_id );
		$pack    = $root instanceof \WC_Order ? $root->get_meta( YeffoPrint_Admin_Pack_Controller::META, true ) : null;
		if ( is_array( $pack ) ) {
			$prefix          = 'L:' . $order->get_id() . ':' . $item_id . ':';
			$pack['checked'] = array_values( array_filter( (array) ( $pack['checked'] ?? [] ), static function ( $id ) use ( $prefix ): bool {
				return 0 !== strpos( (string) $id, $prefix );
			} ) );
			// The new sheets are numbered from scratch, so scans of the old ones don't count.
			$sheet           = $order->get_id() . ':' . YeffoPrint_Admin_Pack_Controller::material_tag( $old_material ) . ':';
			$pack['scanned'] = array_values( array_filter( (array) ( $pack['scanned'] ?? [] ), static function ( $code ) use ( $sheet ): bool {
				return 0 !== strpos( (string) $code, $sheet );
			} ) );
			$pack['done']    = false;
			$root->update_meta_data( YeffoPrint_Admin_Pack_Controller::META, $pack );
			if ( $root !== $order ) {
				$root->save_meta_data();
			}
		}
	}

	/** A Create Order line made "with proof approval" keeps its own copy of the design. */
	private static function update_proof_request( int $custom_order_id, int $template_id, int $size_id, int $material_id, array $variants, array $schema ): void {
		if ( ! $custom_order_id || ! get_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::TEMPLATE_ID, true ) ) {
			return;
		}
		update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::TEMPLATE_ID, $template_id );
		update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::SIZE_ID, $size_id );
		update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::MATERIAL_ID, $material_id );
		update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::TEMPLATE_VARIANTS, wp_slash( wp_json_encode( $variants ) ) );
		update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::TEMPLATE_FIELD_SCHEMA, wp_slash( wp_json_encode( $schema ) ) );
	}
}
