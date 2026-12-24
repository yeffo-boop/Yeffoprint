<?php
/**
 * The production screen's data (admin app `#/design-sheet/{id}`): every
 * label on an order as plain field/value pairs, plus which ones are
 * already designed.
 *
 * Direct request: on a big order (35 lines, 870 labels) the order page
 * made Jeff open each label's Details one by one while designing. This
 * screen sits beside the design software instead, and each label's
 * "designed" check is saved on the order, so stopping halfway and coming
 * back (or opening it on another computer) still shows where he was.
 *
 * Labels come from YeffoPrint_Order_Label_Changes::editable_lines(), the
 * same list the Edit labels form uses, so a label edited there shows its
 * new text here. That list leaves the Label Color picks off a Custom
 * Labels row (they aren't editable there), so they're added back here.
 *
 * A label's QR links come as their own list (qr_codes), drawn as SVG
 * in qr_svgs(), so the screen shows each code with PNG/SVG/PDF downloads
 * (direct request: "a one stop shop screen so I don't need to flip
 * around").
 *
 * Template labels whose Template has an SVG file (YeffoPrint_Label_Svg)
 * also carry what it takes to draw them exactly like the site's live
 * preview: the template's file key (print.svg), the label's raw field
 * values (customer text + color picks by field id), and the finished
 * size and cut shape. The files themselves come once per template in
 * label_svgs(). The screen draws each label with label-svg.js and makes
 * the print-ready PDF (art + 1/16" bleed + CutContour cut line, and a
 * sheet with every label repeated its ordered quantity) in the browser
 * (direct request: "a view of what each label should look like using
 * the same preview as the site" + "the final label file with their
 * customizations and the cutline added so I can just print it").
 * Older PNG-only templates and Custom Labels rows have no file to draw.
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Order_Design_Sheet {

	/** Order meta: { "itemId:labelIndex": unix time it was checked }. */
	public const META_KEY = '_yp_designed_labels';

	/**
	 * Order meta: { print, skip } — the production view's "Print design
	 * notes on labels" switch (direct request 2026-12-09: customers put
	 * dosing instructions in each label's Design Notes). With print on,
	 * the print files add each label's own Design Notes to that label,
	 * in its template's `box-note` spot, except labels listed in skip
	 * (notes that are just for Jeff).
	 */
	public const NOTE_META = '_yp_print_note';

	/** @return array{print: bool, skip: string[]} */
	public static function print_note( \WC_Order $order ): array {
		$note = json_decode( (string) $order->get_meta( self::NOTE_META ), true );
		return [
			'print' => is_array( $note ) && ! empty( $note['print'] ),
			'skip'  => is_array( $note ) && is_array( $note['skip'] ?? null ) ? array_values( array_map( 'strval', $note['skip'] ) ) : [],
		];
	}

	/** @return array{print: bool, skip: string[]} */
	public static function set_print_note( \WC_Order $order, bool $print, array $skip ): array {
		$skip = array_values( array_unique( array_filter( array_map( static function ( $key ) {
			return preg_match( '/^\d+:\d+$/', (string) $key ) ? (string) $key : '';
		}, $skip ) ) ) );
		if ( ! $print && ! $skip ) {
			$order->delete_meta_data( self::NOTE_META );
		} else {
			$order->update_meta_data( self::NOTE_META, wp_json_encode( [ 'print' => $print, 'skip' => array_slice( $skip, 0, 500 ) ] ) );
		}
		$order->save();
		return self::print_note( $order );
	}

	/**
	 * with_art: the order's uploaded print-ready art (class-order-print-art.php)
	 * joins the labels, and with its "print these instead" switch on it
	 * takes the form labels' place. Off: the form labels only.
	 *
	 * @return array{labels: array, other_items: array}
	 */
	public static function sheet( \WC_Order $order, bool $with_art = true ): array {
		$labels  = [];
		$covered = [];

		foreach ( YeffoPrint_Order_Label_Changes::editable_lines( $order ) as $line ) {
			$item = $order->get_item( (int) $line['item_id'] );
			if ( ! $item instanceof \WC_Order_Item_Product ) {
				continue;
			}
			$covered[ $item->get_id() ] = true;

			$extra_fields = 'custom' === $line['kind'] ? self::custom_row_colors( $item ) : [];
			$product      = $item->get_product();
			$print        = 'template' === $line['kind'] ? self::print_info( $item ) : ( 'custom' === $line['kind'] ? self::file_print_info( $item ) : null );
			// Holographic line whose customer wants the bare holo edge:
			// the screen shrinks the printed art inside the cut.
			$holo_border = class_exists( 'YeffoPrint_Holographic_Vinyl' ) && true === YeffoPrint_Holographic_Vinyl::item_border( $item );

			foreach ( $line['labels'] as $label ) {
				$fields   = [];
				$qr_codes = [];
				$logo     = null;
				foreach ( array_merge( $label['fields'], $extra_fields ) as $field ) {
					// The customer's logo: its files for download, next to the label.
					if ( 'logo' === $field['type'] && class_exists( 'YeffoPrint_Logo_Files' ) ) {
						$parsed = YeffoPrint_Logo_Files::parse( (string) $field['value'] );
						$info   = $parsed ? YeffoPrint_Logo_Files::info( $parsed['code'] ) : null;
						if ( $info ) {
							$logo = array_merge( YeffoPrint_Logo_Files::to_array( $info ), [ 'display' => (string) $field['display'], 'anyway' => $parsed['anyway'] ] );
						}
					}
					// A QR link isn't text to retype: it gets its own code
					// and downloads on the screen instead of a field value.
					if ( 'qr_code' === $field['type'] ) {
						$url = trim( (string) $field['value'] );
						if ( '' !== $url ) {
							$qr_codes[] = [ 'field' => (string) ( $field['id'] ?? '' ) ] + self::qr_entry( (string) $field['label'], $url );
						}
						continue;
					}
					$fields[] = [
						'id'      => (string) ( $field['id'] ?? '' ),
						'label'   => (string) $field['label'],
						'type'    => (string) $field['type'],
						// Hex for a color pick, so the screen can show a swatch.
						'value'   => 'color_choice' === $field['type'] ? (string) $field['value'] : '',
						'display' => (string) $field['display'],
					];
				}

				// An older Custom Labels row keeps its QR link only in
				// its own meta, with no QR field to carry it.
				$row_qr = 'custom' === $line['kind'] ? trim( (string) $item->get_meta( '_yp_qr_url_snapshot' ) ) : '';
				if ( '' !== $row_qr && ! in_array( $row_qr, array_column( $qr_codes, 'url' ), true ) ) {
					$qr_codes[] = self::qr_entry( __( 'QR code', 'yeffoprint-core' ), $row_qr );
				}

				$labels[] = [
					'key'       => $item->get_id() . ':' . (int) $label['index'],
					'item_id'   => $item->get_id(),
					'kind'      => (string) $line['kind'],
					'name'      => $item->get_name(),
					'size'      => self::meta_text( $item, __( 'Size', 'yeffoprint-core' ) ),
					'material'  => self::meta_text( $item, __( 'Material', 'yeffoprint-core' ) ),
					'brand'     => self::meta_text( $item, '_yp_brand_name' ),
					'quantity'  => (int) $label['quantity'],
					'holo_border' => $holo_border,
					'image_url' => $product ? ( wp_get_attachment_image_url( $product->get_image_id(), 'medium' ) ?: null ) : null,
					'fields'    => $fields,
					'qr_codes'  => $qr_codes,
					'logo'      => $logo,
					'print'     => $print ? array_merge( $print, [
						'values' => (object) self::raw_values( $label['fields'] ),
						// The customer's Squared / Rounded pick, for the cut line.
						'corner' => self::corner_style( $label['fields'] ),
					] ) : null,
				];
			}
		}

		$replaced = 0;
		$art      = $with_art && class_exists( 'YeffoPrint_Order_Print_Art' ) ? YeffoPrint_Order_Print_Art::sheet_labels( $order ) : [];
		if ( $art ) {
			if ( YeffoPrint_Order_Print_Art::replaces_form( $order ) ) {
				$replaced = count( $labels );
				$labels   = $art;
			} else {
				$labels = array_merge( $labels, $art );
			}
		}

		return [
			'labels'      => $labels,
			'other_items' => self::other_items( $order, $covered ),
			'print_note'  => self::print_note( $order ),
			// Form labels left out because uploaded art prints instead.
			'replaced'    => $replaced,
		];
	}

	/** One QR code for the screen, with the customer's uploaded COA when the link opens one (class-coa-links.php). */
	private static function qr_entry( string $label, string $url ): array {
		$coa = class_exists( 'YeffoPrint_Coa_Links' ) ? YeffoPrint_Coa_Links::for_qr_url( $url ) : null;
		return $coa ? [ 'label' => $label, 'url' => $url, 'coa' => $coa ] : [ 'label' => $label, 'url' => $url ];
	}

	/**
	 * Swaps long QR links for our short ones on labels about to be printed
	 * (YeffoPrint_Short_Links::for_print()): the code shown and downloaded
	 * on the screen, and the one drawn in the label's art. The customer's
	 * own link stays as `opens`.
	 */
	public static function shorten_qrs( \WC_Order $order, array $labels ): array {
		if ( ! class_exists( 'YeffoPrint_Short_Links' ) ) {
			return $labels;
		}
		foreach ( $labels as &$label ) {
			foreach ( $label['qr_codes'] ?? [] as $i => $qr ) {
				$short = YeffoPrint_Short_Links::for_print( $order, (string) $qr['url'], self::qr_link_name( $order, $label ) );
				if ( $short === $qr['url'] ) {
					continue;
				}
				$label['qr_codes'][ $i ]['url'] = $short;
				if ( empty( $qr['coa'] ) ) {
					$label['qr_codes'][ $i ]['opens'] = $qr['url'];
				}
				$field = (string) ( $qr['field'] ?? '' );
				if ( '' !== $field && isset( $label['print']['values'] ) ) {
					$values = (array) $label['print']['values'];
					if ( isset( $values[ $field ] ) ) {
						$values[ $field ]          = $short;
						$label['print']['values'] = (object) $values;
					}
				}
			}
		}
		unset( $label );
		return $labels;
	}

	/** "Retatrutide · Order YP-799": the link's name in the customer's QR Links. */
	private static function qr_link_name( \WC_Order $order, array $label ): string {
		$name = (string) ( $label['name'] ?? '' );
		foreach ( $label['fields'] ?? [] as $field ) {
			if ( false !== stripos( (string) $field['label'], 'compound' ) && '' !== trim( (string) $field['display'] ) ) {
				$name = trim( (string) $field['display'] );
				break;
			}
		}
		/* translators: 1: what the label is for, 2: order number */
		return sprintf( __( '%1$s · Order %2$s', 'yeffoprint-core' ), mb_substr( $name, 0, 35 ), $order->get_order_number() );
	}

	/**
	 * Each QR link on the sheet drawn once as SVG, for the screen to
	 * show and download without a request per code.
	 *
	 * @return array<string, string> url => SVG markup
	 */
	public static function qr_svgs( array $labels ): array {
		$svgs = [];
		foreach ( $labels as $label ) {
			foreach ( $label['qr_codes'] ?? [] as $qr ) {
				if ( isset( $svgs[ $qr['url'] ] ) ) {
					continue;
				}
				$svg = YeffoPrint_Qr_Renderer::render_svg( $qr['url'], YeffoPrint_QrCodeGen_Ecc::MEDIUM, YeffoPrint_Qr_Renderer::LABEL_MARGIN );
				if ( ! is_wp_error( $svg ) ) {
					$svgs[ $qr['url'] ] = $svg;
				}
			}
		}
		return $svgs;
	}

	/**
	 * Every SVG file the sheet's labels use, once each, keyed like
	 * labels[].print.svg ("12" or "12:box").
	 *
	 * @return array<string, array>
	 */
	public static function label_svgs( array $labels ): array {
		$out = [];
		foreach ( $labels as $label ) {
			$key = $label['print']['svg'] ?? '';
			if ( '' === $key || isset( $out[ $key ] ) ) {
				continue;
			}
			list( $template_id, $variant ) = array_pad( explode( ':', $key, 2 ), 2, '' );
			$template_id = (int) $template_id;
			$payload     = YeffoPrint_Label_Svg::customer_payload( $template_id, YeffoPrint_Field_Schema::get_with_colors( $template_id ), $variant );
			if ( $payload ) {
				// Each part's starting color too: a label saved without a
				// pick shows the design's own color, and the bleed behind
				// see-through corners uses the background's.
				$defaults = [];
				foreach ( (array) ( YeffoPrint_Label_Svg::get( $template_id, $variant )['parts'] ?? [] ) as $part ) {
					$defaults[ $part['key'] ] = (string) ( $part['default'] ?? '' );
				}
				$payload['parts'] = array_map( static function ( $part ) use ( $defaults ) {
					return $part + [ 'default' => $defaults[ $part['key'] ] ?? '' ];
				}, $payload['parts'] );
				$out[ $key ] = [
					'markup'       => $payload['markup'],
					'width'        => $payload['width'],
					'height'       => $payload['height'],
					'slot_fields'  => $payload['slot_fields'],
					'parts'        => $payload['parts'],
					'preview_font' => (string) get_post_meta( $template_id, YeffoPrint_Template_Meta::PREVIEW_FONT, true ),
				];
			}
		}
		return $out;
	}

	/**
	 * What a template label needs to be drawn and cut: its SVG file key,
	 * finished size in inches and shape. Null when the Template has no
	 * SVG file (older PNG templates), so the screen says so instead.
	 */
	private static function print_info( \WC_Order_Item_Product $item ): ?array {
		if ( ! class_exists( 'YeffoPrint_Label_Svg' ) ) {
			return null;
		}
		$snapshot    = json_decode( (string) $item->get_meta( '_yp_template_snapshot' ), true );
		$template_id = (int) ( $snapshot['id'] ?? 0 );
		if ( ! $template_id ) {
			return null;
		}

		$size    = json_decode( (string) $item->get_meta( '_yp_size_snapshot' ), true );
		$size_id = (int) ( $size['id'] ?? 0 );

		return self::template_print_info( $template_id, $size_id, (float) $item->get_meta( '_yp_custom_width_in' ), (float) $item->get_meta( '_yp_custom_height_in' ) );
	}

	/** print_info() for a design and size on their own (Change template's picture). $w and $h: a typed custom size in inches, else 0. */
	public static function template_print_info( int $template_id, int $size_id, float $w = 0.0, float $h = 0.0 ): ?array {
		if ( ( $w <= 0 || $h <= 0 ) && $size_id ) {
			$w = (float) get_post_meta( $size_id, YeffoPrint_Commerce_Record_Meta::PRINT_WIDTH_MM, true ) / 25.4;
			$h = (float) get_post_meta( $size_id, YeffoPrint_Commerce_Record_Meta::PRINT_HEIGHT_MM, true ) / 25.4;
		}

		// The tall Vial Box copy when that's the size ordered, or the
		// square/tall copy on a jar/dropper/bag size, like the site.
		// A file made for this exact size wins (e.g. a 10mL layout of a 3mL design).
		$variant = '';
		if ( $size_id && YeffoPrint_Label_Svg::has( $template_id, YeffoPrint_Label_Svg::size_variant( $size_id ) ) ) {
			$variant = YeffoPrint_Label_Svg::size_variant( $size_id );
		} elseif ( $size_id && 'box' === YeffoPrint_Commerce_Record_Meta::size_layout( $size_id ) ) {
			$variant = YeffoPrint_Label_Svg::has( $template_id, 'box' ) ? 'box' : '';
		} elseif ( YeffoPrint_Label_Svg::is_tall_size( $w, $h ) && YeffoPrint_Label_Svg::has( $template_id, 'tall' ) ) {
			$variant = 'tall';
		}
		if ( ! YeffoPrint_Label_Svg::has( $template_id, $variant ) ) {
			return null;
		}

		return [
			'svg'      => $template_id . ( '' !== $variant ? ':' . $variant : '' ),
			'width_in' => $w > 0 && $h > 0 ? round( $w, 4 ) : null,
			'height_in' => $w > 0 && $h > 0 ? round( $h, 4 ) : null,
			'shape'    => $size_id ? YeffoPrint_Commerce_Record_Meta::size_shape( $size_id ) : 'rectangle',
		];
	}

	/**
	 * A Custom Labels row the customer sent a print-ready file for
	 * (direct request 2026-12-09): the file to draw and the finished
	 * size and shape to cut, like a template label's print_info(). The
	 * screen draws the file itself (print-file.js) instead of an SVG.
	 */
	private static function file_print_info( \WC_Order_Item_Product $item ): ?array {
		if ( ! class_exists( 'YeffoPrint_Custom_Order_Meta' ) || ! method_exists( 'YeffoPrint_Custom_Order_Meta', 'row_print_file' ) ) {
			return null;
		}
		$file = YeffoPrint_Custom_Order_Meta::row_print_file( (int) $item->get_meta( '_yp_custom_order_id' ), (int) $item->get_meta( '_yp_batch_row_index' ) );
		if ( ! $file ) {
			return null;
		}

		$size    = json_decode( (string) $item->get_meta( '_yp_size_snapshot' ), true );
		$size_id = (int) ( $size['id'] ?? 0 );
		$w       = (float) $item->get_meta( '_yp_custom_width_in' );
		$h       = (float) $item->get_meta( '_yp_custom_height_in' );
		if ( $w <= 0 || $h <= 0 ) {
			$w = (float) $item->get_meta( '_yp_canvas_width_mm' ) / 25.4;
			$h = (float) $item->get_meta( '_yp_canvas_height_mm' ) / 25.4;
		}
		if ( ( $w <= 0 || $h <= 0 ) && $size_id ) {
			$w = (float) get_post_meta( $size_id, YeffoPrint_Commerce_Record_Meta::PRINT_WIDTH_MM, true ) / 25.4;
			$h = (float) get_post_meta( $size_id, YeffoPrint_Commerce_Record_Meta::PRINT_HEIGHT_MM, true ) / 25.4;
		}

		return [
			'svg'       => '',
			'file'      => [
				'url'     => $file['url'],
				'mime'    => $file['mime'],
				'name'    => $file['name'],
				'check'   => $file['check'],
				'guessed' => $file['guessed'],
			],
			'width_in'  => $w > 0 && $h > 0 ? round( $w, 4 ) : null,
			'height_in' => $w > 0 && $h > 0 ? round( $h, 4 ) : null,
			'shape'     => $size_id ? YeffoPrint_Commerce_Record_Meta::size_shape( $size_id ) : 'rectangle',
		];
	}

	/** 'rounded', 'squared', or '' when the label has no Corner style field. */
	private static function corner_style( array $fields ): string {
		foreach ( $fields as $field ) {
			if ( 'corner_style' === ( $field['type'] ?? '' ) ) {
				return 'rounded' === (string) $field['value'] ? 'rounded' : 'squared';
			}
		}
		return '';
	}

	/** Field id => saved value (customer text, color hex, corner style key). */
	private static function raw_values( array $fields ): array {
		$values = [];
		foreach ( $fields as $field ) {
			if ( isset( $field['id'] ) && '' !== (string) $field['value'] ) {
				$values[ (string) $field['id'] ] = (string) $field['value'];
			}
		}
		return $values;
	}

	/** @return array<string, int> */
	public static function designed( \WC_Order $order ): array {
		$saved = json_decode( (string) $order->get_meta( self::META_KEY ), true );
		return is_array( $saved ) ? array_map( 'intval', $saved ) : [];
	}

	/**
	 * Checks or unchecks labels. Only keys that are labels on the order
	 * now are kept, so a label removed by Edit labels drops out.
	 *
	 * @param string[] $keys
	 * @return array<string, int>
	 */
	public static function set_designed( \WC_Order $order, array $keys, bool $done ): array {
		$valid = [];
		foreach ( self::sheet( $order )['labels'] as $label ) {
			$valid[ $label['key'] ] = true;
		}

		$designed = array_intersect_key( self::designed( $order ), $valid );
		foreach ( $keys as $key ) {
			$key = (string) $key;
			if ( ! isset( $valid[ $key ] ) ) {
				continue;
			}
			if ( $done ) {
				$designed[ $key ] = $designed[ $key ] ?? time();
			} else {
				unset( $designed[ $key ] );
			}
		}

		$order->update_meta_data( self::META_KEY, wp_json_encode( (object) $designed ) );
		$order->save();

		return $designed;
	}

	/**
	 * "9 of 35" for the order page, or null on an order with no labels
	 * to design (3D prints, web design, stickers only).
	 *
	 * @return array{done:int, total:int}|null
	 */
	public static function progress( \WC_Order $order ): ?array {
		$labels = self::sheet( $order )['labels'];
		if ( ! $labels ) {
			return null;
		}
		$designed = self::designed( $order );
		$done     = 0;
		foreach ( $labels as $label ) {
			if ( isset( $designed[ $label['key'] ] ) ) {
				$done++;
			}
		}
		return [ 'done' => $done, 'total' => count( $labels ) ];
	}

	/** A Custom Labels row's Background/Text picks, which editable_lines() leaves out. */
	private static function custom_row_colors( \WC_Order_Item_Product $item ): array {
		$fields = json_decode( (string) $item->get_meta( '_yp_row_fields' ), true );
		$values = json_decode( (string) $item->get_meta( '_yp_row_values' ), true );
		if ( ! is_array( $fields ) || ! is_array( $values ) ) {
			return [];
		}

		$colors = [];
		foreach ( $fields as $field ) {
			if ( ! is_array( $field ) || 'color_choice' !== ( $field['type'] ?? '' ) || ! isset( $field['id'] ) ) {
				continue;
			}
			$value    = trim( (string) ( $values[ $field['id'] ] ?? '' ) );
			$colors[] = [
				'label'   => (string) ( $field['label'] ?? '' ),
				'type'    => 'color_choice',
				'value'   => $value,
				'display' => '' !== $value ? YeffoPrint_Field_Schema::display_value( $field, $value ) : '',
			];
		}
		return $colors;
	}

	/**
	 * The order's stickers, food labels, packs, decals and skins for Print
	 * runs, shaped like sheet() labels so they sit in the same vinyl lanes
	 * (direct request 2026-12-23: a sticker-only order never showed there).
	 * `print` set: laid out on the run's sheet with the labels. `own_file`:
	 * sent as its own site-made file, as from the Production view.
	 */
	public static function run_stickers( \WC_Order $order ): array {
		$out = [];
		foreach ( YeffoPrint_Order_Print_Progress::sticker_lines( $order ) as $key => $custom_order_id ) {
			$run = YeffoPrint_Cut_Pdf::run_item( $custom_order_id );
			if ( ! $run ) {
				continue;
			}
			$item  = $order->get_item( (int) substr( $key, strlen( 'sticker:' ) ) );
			$job   = YeffoPrint_Cut_Pdf::job( $custom_order_id );
			$title = trim( preg_replace( '/\s+—\s+.*$/u', '', html_entity_decode( (string) get_post_field( 'post_title', $custom_order_id ), ENT_QUOTES, 'UTF-8' ) ) );
			$match = $item instanceof \WC_Order_Item_Product ? self::meta_text( $item, __( 'Matches labels', 'yeffoprint-core' ) ) : '';
			$out[] = [
				'key'             => $key,
				'kind'            => 'sticker',
				'custom_order_id' => $custom_order_id,
				'name'            => $match ?: ( $title ?: __( 'Sticker', 'yeffoprint-core' ) ),
				'material'        => $job['material'],
				'quantity'        => $job['copies'],
				'fields'          => [],
				'qr_codes'        => [],
				'print'           => $run['print'],
				'own_file'        => null === $run['print'],
				'pdf_url'         => null === $run['print'] ? YeffoPrint_Cut_Pdf::admin_url( $custom_order_id ) : '',
				'filename'        => YeffoPrint_Cut_Pdf::filename( $custom_order_id ),
			];
		}
		return $out;
	}

	/** Everything else on the order (stickers, Label Designer artwork, 3D prints), as name, quantity and plain-text details. */
	private static function other_items( \WC_Order $order, array $covered ): array {
		$fee_product = class_exists( 'YeffoPrint_Custom_Design_Fee_Product' ) ? (int) YeffoPrint_Custom_Design_Fee_Product::get_product_id() : 0;
		$items       = [];
		$sent        = class_exists( 'YeffoPrint_Order_Print_Progress' ) ? YeffoPrint_Order_Print_Progress::sent( $order ) : [];

		foreach ( $order->get_items() as $item ) {
			if ( ! $item instanceof \WC_Order_Item_Product || isset( $covered[ $item->get_id() ] ) ) {
				continue;
			}
			if ( $fee_product && $item->get_product_id() === $fee_product ) {
				continue;
			}

			$count   = YeffoPrint_Order_Label_Count::for_item( $item );
			$details = [];
			YeffoPrint_Order_Item_Meta::mark_admin_app_context();
			$formatted = $item->get_formatted_meta_data();
			YeffoPrint_Order_Item_Meta::unmark_admin_app_context();
			foreach ( $formatted as $meta ) {
				// Plain text for the page, which escapes it itself ("Fern & Fable", not "Fern &amp; Fable").
				$text = trim( preg_replace( '/\s+/', ' ', html_entity_decode( wp_strip_all_tags( str_replace( [ '<br>', '<br/>', '<br />', '</div>', '</li>', '</tr>' ], ' · ', (string) $meta->display_value ) ), ENT_QUOTES, 'UTF-8' ) ) );
				$text = trim( preg_replace( '/(\s*·\s*)+/', ' · ', $text ), ' ·' );
				if ( '' !== $text ) {
					$details[] = [ 'label' => wp_strip_all_tags( (string) $meta->display_key ), 'value' => $text ];
				}
			}

			$custom_order_id = (int) $item->get_meta( '_yp_custom_order_id' );
			$print_file      = $custom_order_id && class_exists( 'YeffoPrint_Cut_Pdf' ) && YeffoPrint_Cut_Pdf::available( $custom_order_id );
			$items[] = [
				'item_id'  => $item->get_id(),
				// Site-made print file (every copy, cut + perf): Send to VersaWorks.
				'custom_order_id' => $print_file ? $custom_order_id : 0,
				'print_file'      => $print_file,
				'print_layout'    => $print_file ? YeffoPrint_Cut_Pdf::layout( $custom_order_id ) : '',
				'sent_at'         => $print_file && isset( $sent[ 'sticker:' . $item->get_id() ] ) ? gmdate( 'c', $sent[ 'sticker:' . $item->get_id() ] ) : '',
				'name'     => $item->get_name(),
				'quantity' => $count ? (int) $count['quantity'] : (int) $item->get_quantity(),
				'details'  => $details,
				// Custom Stickers: the sticker itself, so it's clear what to make.
				'image_url' => YeffoPrint_Sticker_Design::item_image_url( $item, 'medium' ),
				'files'     => YeffoPrint_Sticker_Design::item_artwork_files( $item ),
			];
		}

		return $items;
	}

	private static function meta_text( \WC_Order_Item_Product $item, string $key ): string {
		$value = trim( wp_strip_all_tags( (string) $item->get_meta( $key ) ) );
		return '—' === $value ? '' : $value;
	}
}
