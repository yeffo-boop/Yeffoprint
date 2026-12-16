<?php
/**
 * Print-ready art on an order: the customer's finished labels as one
 * SVG, uploaded by staff on the order page (admin app, next/print-art.js).
 *
 * Direct request (2026-12-16): "upload an svg file of a customers labels
 * for their order and the site creates and sends the print sheets for
 * me … sometimes the customizations are too much for the form".
 *
 * The browser finds the labels in the file (cut lines, else top-level
 * groups, else the whole artboard) and sends each one as its own SVG cut
 * to the label's finished size. Those files live outside the public
 * uploads URL space (uploads/yp-print-art/{order id}/, web access denied)
 * and are only served by the nonce-checked admin route, after
 * sanitize_svg() has dropped scripts, event handlers and outside links.
 *
 * The labels then come out of YeffoPrint_Order_Design_Sheet::sheet() like
 * any other label (kind "art", print.file), so the Production view, Print
 * runs (one sheet per material) and Scan-to-pack treat them the same.
 * With replace_form on (the default), the order's form labels leave
 * those screens; the order page still lists the order's items as bought.
 *
 * Order meta (JSON): { token, name, uploaded, replace_form, labels: [ {
 *   id: "a1", name, width_in, height_in, shape: rectangle|circle,
 *   corner_in, material, quantity, checks: [ { level, text } ], file: bool
 * } ] }
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Order_Print_Art {

	public const META = '_yp_print_art';

	public const MAX_LABELS = 60;

	/** One label's SVG (embedded pictures included). */
	public const MAX_FILE_BYTES = 15 * 1024 * 1024;

	private const DIR = 'yp-print-art';

	/** @return array|null The saved art, or null when the order has none. */
	public static function get( \WC_Order $order ): ?array {
		$art = json_decode( (string) $order->get_meta( self::META ), true );
		if ( ! is_array( $art ) || empty( $art['labels'] ) || ! is_array( $art['labels'] ) ) {
			return null;
		}
		return $art;
	}

	/** True when the art's labels print in place of the order's form labels. */
	public static function replaces_form( \WC_Order $order ): bool {
		$art = self::get( $order );
		return $art && ! empty( $art['replace_form'] ) && self::sheet_labels( $order );
	}

	/**
	 * Saves the labels found in a file (new upload) or new quantities,
	 * materials and sizes for the ones already there.
	 *
	 * @param array $input { name, replace_form, labels: [ { id?, name, width_in, height_in, shape, corner_in, material, quantity, checks } ], new_upload }
	 * @return array|\WP_Error The saved art.
	 */
	public static function save( \WC_Order $order, array $input ) {
		$old  = self::get( $order );
		$new  = ! empty( $input['new_upload'] ) || ! $old;
		$rows = array_slice( array_values( array_filter( (array) ( $input['labels'] ?? [] ), 'is_array' ) ), 0, self::MAX_LABELS );
		if ( ! $rows ) {
			return new \WP_Error( 'yeffoprint_art_empty', __( 'No labels were found in that file.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}

		$kept = [];
		if ( ! $new ) {
			foreach ( $old['labels'] as $label ) {
				$kept[ $label['id'] ] = $label;
			}
		}

		$labels = [];
		foreach ( $rows as $i => $row ) {
			$id = $new ? 'a' . ( $i + 1 ) : (string) ( $row['id'] ?? '' );
			if ( ! $new && ! isset( $kept[ $id ] ) ) {
				continue;
			}
			$w = round( (float) ( $row['width_in'] ?? 0 ), 4 );
			$h = round( (float) ( $row['height_in'] ?? 0 ), 4 );
			if ( $w < 0.1 || $h < 0.1 || $w > 40 || $h > 200 ) {
				return new \WP_Error( 'yeffoprint_art_size', sprintf(
					/* translators: %d: label number */
					__( 'Label %d needs a size between 0.1" and 40" wide.', 'yeffoprint-core' ),
					$i + 1
				), [ 'status' => 400 ] );
			}
			$checks = [];
			foreach ( array_slice( (array) ( $row['checks'] ?? [] ), 0, 12 ) as $check ) {
				$text = sanitize_text_field( (string) ( is_array( $check ) ? ( $check['text'] ?? '' ) : $check ) );
				if ( '' !== $text ) {
					$checks[] = [
						'level' => is_array( $check ) && 'bad' === ( $check['level'] ?? '' ) ? 'bad' : 'warn',
						'text'  => mb_substr( $text, 0, 160 ),
					];
				}
			}
			$labels[] = [
				'id'        => $id,
				'name'      => mb_substr( sanitize_text_field( (string) ( $row['name'] ?? '' ) ), 0, 80 ) ?: sprintf( 'Label %d', $i + 1 ),
				'width_in'  => $w,
				'height_in' => $h,
				'shape'     => 'circle' === ( $row['shape'] ?? '' ) ? 'circle' : 'rectangle',
				'corner_in' => max( 0, min( 1, round( (float) ( $row['corner_in'] ?? 0 ), 4 ) ) ),
				'material'  => mb_substr( sanitize_text_field( (string) ( $row['material'] ?? '' ) ), 0, 80 ),
				'quantity'  => max( 0, min( 100000, (int) ( $row['quantity'] ?? 0 ) ) ),
				'checks'    => $checks,
				'file'      => $new ? false : ! empty( $kept[ $id ]['file'] ),
			];
		}
		if ( ! $labels ) {
			return new \WP_Error( 'yeffoprint_art_empty', __( 'None of those labels are on this order any more. Reload the page.', 'yeffoprint-core' ), [ 'status' => 409 ] );
		}

		if ( $new ) {
			self::delete_files( $order );
		}

		$art = [
			'token'        => $new ? strtolower( wp_generate_password( 10, false ) ) : (string) $old['token'],
			'name'         => mb_substr( sanitize_file_name( (string) ( $input['name'] ?? ( $old['name'] ?? 'labels.svg' ) ) ), 0, 120 ),
			'uploaded'     => $new ? time() : (int) $old['uploaded'],
			'replace_form' => array_key_exists( 'replace_form', $input ) ? (bool) $input['replace_form'] : ( $old ? ! empty( $old['replace_form'] ) : true ),
			'labels'       => $labels,
		];
		$order->update_meta_data( self::META, wp_json_encode( $art ) );
		$order->save();
		return $art;
	}

	/**
	 * Stores one label's SVG.
	 *
	 * @return array|\WP_Error The saved art.
	 */
	public static function save_file( \WC_Order $order, string $label_id, string $svg ) {
		$art = self::get( $order );
		$at  = $art ? array_search( $label_id, array_column( $art['labels'], 'id' ), true ) : false;
		if ( false === $at ) {
			return new \WP_Error( 'yeffoprint_art_missing', __( 'That label isn’t on this order. Reload the page.', 'yeffoprint-core' ), [ 'status' => 404 ] );
		}
		if ( strlen( $svg ) > self::MAX_FILE_BYTES ) {
			return new \WP_Error( 'yeffoprint_art_big', __( 'That label’s file is over 15 MB. Shrink its pictures (300–600 ppi is plenty) and upload again.', 'yeffoprint-core' ), [ 'status' => 413 ] );
		}
		$clean = self::sanitize_svg( $svg );
		if ( is_wp_error( $clean ) ) {
			return $clean;
		}
		$dir = self::dir( $order, true );
		if ( ! $dir || false === file_put_contents( $dir . '/' . self::file_name( $art, $label_id ), $clean ) ) { // phpcs:ignore WordPress.WP.AlternativeFunctions.file_system_operations_file_put_contents
			return new \WP_Error( 'yeffoprint_art_write', __( 'The file couldn’t be saved on the server.', 'yeffoprint-core' ), [ 'status' => 500 ] );
		}
		$art['labels'][ $at ]['file'] = true;
		$order->update_meta_data( self::META, wp_json_encode( $art ) );
		$order->save();
		return $art;
	}

	/** Removes the art and its files. */
	public static function delete( \WC_Order $order ): void {
		self::delete_files( $order );
		$order->delete_meta_data( self::META );
		$order->save();
	}

	/** One label's stored SVG, or null. */
	public static function file_contents( \WC_Order $order, string $label_id ): ?string {
		$art = self::get( $order );
		if ( ! $art || ! in_array( $label_id, array_column( $art['labels'], 'id' ), true ) ) {
			return null;
		}
		$dir  = self::dir( $order, false );
		$path = $dir ? $dir . '/' . self::file_name( $art, $label_id ) : '';
		if ( ! $path || ! is_readable( $path ) ) {
			return null;
		}
		$data = file_get_contents( $path ); // phpcs:ignore WordPress.WP.AlternativeFunctions.file_get_contents_file_get_contents
		return false === $data ? null : $data;
	}

	/** URL the admin app draws a label's file from (nonce in the query: it's an image source). */
	public static function file_url( \WC_Order $order, array $art, string $label_id ): string {
		return add_query_arg( [
			'v'        => $art['token'],
			'_wpnonce' => wp_create_nonce( 'wp_rest' ),
		], rest_url( 'yeffoprint-core/v1/admin/order/' . $order->get_id() . '/print-art/' . $label_id . '.svg' ) );
	}

	/**
	 * The art's labels in the shape YeffoPrint_Order_Design_Sheet::sheet()
	 * returns, for every label that has its file.
	 */
	public static function sheet_labels( \WC_Order $order ): array {
		$art = self::get( $order );
		if ( ! $art ) {
			return [];
		}
		$out = [];
		foreach ( $art['labels'] as $label ) {
			if ( empty( $label['file'] ) || (int) $label['quantity'] < 1 ) {
				continue;
			}
			$size  = self::size_text( (float) $label['width_in'], (float) $label['height_in'], (string) $label['shape'] );
			$out[] = [
				'key'         => 'art:' . $label['id'],
				'item_id'     => 0,
				'kind'        => 'art',
				'name'        => sprintf(
					/* translators: %s: uploaded file name */
					__( 'Uploaded art · %s', 'yeffoprint-core' ),
					(string) $art['name']
				),
				'size'        => $size,
				'material'    => (string) $label['material'],
				'brand'       => '',
				'quantity'    => (int) $label['quantity'],
				'holo_border' => false,
				'image_url'   => null,
				'fields'      => [ [
					'id'      => '',
					'label'   => __( 'Label', 'yeffoprint-core' ),
					'type'    => 'text',
					'value'   => '',
					'display' => (string) $label['name'],
				] ],
				'qr_codes'    => [],
				'logo'        => null,
				'art'         => [ 'id' => $label['id'], 'checks' => $label['checks'] ],
				'print'       => [
					'svg'       => '',
					'file'      => [
						'url'     => self::file_url( $order, $art, (string) $label['id'] ),
						'mime'    => 'image/svg+xml',
						'name'    => (string) $label['name'] . '.svg',
						// Already cut to the label's edge: print it as is.
						'exact'   => true,
						'check'   => null,
						'guessed' => false,
					],
					'width_in'  => (float) $label['width_in'],
					'height_in' => (float) $label['height_in'],
					'shape'     => (string) $label['shape'],
					'corner'    => '',
					'corner_in' => (float) $label['corner_in'],
					'values'    => (object) [],
				],
			];
		}
		return $out;
	}

	/** The art for the order page card: labels with their file URLs. */
	public static function to_array( \WC_Order $order ): ?array {
		$art = self::get( $order );
		if ( ! $art ) {
			return null;
		}
		$art['labels'] = array_map( static function ( array $label ) use ( $order, $art ) {
			$label['url'] = ! empty( $label['file'] ) ? self::file_url( $order, $art, (string) $label['id'] ) : null;
			return $label;
		}, $art['labels'] );
		return $art;
	}

	public static function size_text( float $w, float $h, string $shape ): string {
		$fmt = static fn( float $v ): string => rtrim( rtrim( number_format( $v, 3, '.', '' ), '0' ), '.' );
		if ( 'circle' === $shape && abs( $w - $h ) < 0.01 ) {
			return $fmt( $w ) . '" circle';
		}
		return $fmt( $w ) . '" × ' . $fmt( $h ) . '"';
	}

	/**
	 * Keeps the drawing, drops anything that could run or reach out:
	 * scripts, foreignObject/iframes, animation that could swap links,
	 * on* handlers, and links that aren't in-file (#id) or embedded
	 * pictures (data:image/…). Entity declarations are refused outright.
	 *
	 * @return string|\WP_Error
	 */
	public static function sanitize_svg( string $svg ) {
		if ( ! class_exists( 'DOMDocument' ) ) {
			return new \WP_Error( 'yeffoprint_art_dom', __( 'The server can’t read SVG files (PHP XML extension missing).', 'yeffoprint-core' ), [ 'status' => 500 ] );
		}
		if ( preg_match( '/<!ENTITY/i', $svg ) ) {
			return new \WP_Error( 'yeffoprint_art_bad', __( 'That SVG has entity declarations, which aren’t allowed. Export it again from Illustrator.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}
		$doc  = new \DOMDocument();
		$prev = libxml_use_internal_errors( true );
		$ok   = $doc->loadXML( $svg, LIBXML_NONET | LIBXML_COMPACT | LIBXML_PARSEHUGE );
		libxml_clear_errors();
		libxml_use_internal_errors( $prev );
		$root = $ok ? $doc->documentElement : null;
		if ( ! $root || 'svg' !== strtolower( $root->localName ) ) {
			return new \WP_Error( 'yeffoprint_art_bad', __( 'That isn’t an SVG file the server can read.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}
		foreach ( iterator_to_array( $doc->childNodes ) as $node ) {
			if ( XML_DOCUMENT_TYPE_NODE === $node->nodeType || XML_PI_NODE === $node->nodeType ) {
				$doc->removeChild( $node );
			}
		}

		$drop  = [ 'script', 'foreignobject', 'iframe', 'embed', 'object', 'audio', 'video', 'animate', 'animatemotion', 'animatetransform', 'set', 'handler', 'listener', 'a' ];
		$xpath = new \DOMXPath( $doc );
		foreach ( iterator_to_array( $xpath->query( '//*' ) ) as $el ) {
			if ( ! $el instanceof \DOMElement || ! $el->parentNode ) {
				continue;
			}
			$name = strtolower( $el->localName );
			if ( in_array( $name, $drop, true ) ) {
				if ( 'a' === $name ) {
					// Keep a link's drawing, lose the link.
					while ( $el->firstChild ) {
						$el->parentNode->insertBefore( $el->firstChild, $el );
					}
				}
				$el->parentNode->removeChild( $el );
				continue;
			}
			foreach ( iterator_to_array( $el->attributes ) as $attr ) {
				$attr_name = strtolower( $attr->localName );
				$value     = trim( (string) $attr->value );
				if ( 0 === strpos( $attr_name, 'on' ) ) {
					$el->removeAttributeNode( $attr );
				} elseif ( 'href' === $attr_name && '' !== $value && '#' !== $value[0] && ! preg_match( '#^data:image/(png|jpe?g|gif|webp);base64,#i', $value ) ) {
					$el->removeAttributeNode( $attr );
				} elseif ( preg_match( '/(javascript|vbscript):|expression\s*\(/i', $value ) ) {
					$el->removeAttributeNode( $attr );
				}
			}
			if ( 'style' === $name ) {
				// No outside stylesheets or fonts.
				$el->textContent = preg_replace( '/@import[^;]*;?/i', '', (string) $el->textContent );
			}
		}
		$out = $doc->saveXML( $root );
		return false === $out ? new \WP_Error( 'yeffoprint_art_bad', __( 'That SVG couldn’t be saved.', 'yeffoprint-core' ), [ 'status' => 400 ] ) : $out;
	}

	private static function file_name( array $art, string $label_id ): string {
		return sanitize_file_name( $art['token'] . '-' . $label_id . '.svg' );
	}

	private static function dir( \WC_Order $order, bool $create ): ?string {
		$uploads = wp_upload_dir( null, false );
		if ( ! empty( $uploads['error'] ) && empty( $uploads['basedir'] ) ) {
			return null;
		}
		$base = trailingslashit( $uploads['basedir'] ) . self::DIR;
		$dir  = $base . '/' . $order->get_id();
		if ( $create ) {
			if ( ! is_dir( $dir ) && ! wp_mkdir_p( $dir ) ) {
				return null;
			}
			// Never served straight from uploads (Apache; nginx has no
			// listing and the names carry a random token).
			if ( ! file_exists( $base . '/.htaccess' ) ) {
				file_put_contents( $base . '/.htaccess', "<IfModule mod_authz_core.c>\nRequire all denied\n</IfModule>\n<IfModule !mod_authz_core.c>\nDeny from all\n</IfModule>\n" ); // phpcs:ignore WordPress.WP.AlternativeFunctions.file_system_operations_file_put_contents
			}
			if ( ! file_exists( $base . '/index.php' ) ) {
				file_put_contents( $base . '/index.php', "<?php\n// Silence is golden.\n" ); // phpcs:ignore WordPress.WP.AlternativeFunctions.file_system_operations_file_put_contents
			}
		}
		return is_dir( $dir ) ? $dir : null;
	}

	private static function delete_files( \WC_Order $order ): void {
		$dir = self::dir( $order, false );
		if ( ! $dir ) {
			return;
		}
		foreach ( (array) glob( $dir . '/*.svg' ) as $file ) {
			if ( is_string( $file ) && is_file( $file ) ) {
				wp_delete_file( $file );
			}
		}
	}
}
