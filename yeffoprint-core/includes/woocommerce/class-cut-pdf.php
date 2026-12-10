<?php
/**
 * Print-ready PDF with a cut line for every sticker or label whose final
 * art the site itself draws (direct request: "Make sure all customized
 * labels/stickers get me a final pdf download with the proper cutlines").
 *
 * The PDF is one page: the art at its exact printed size with 1/16"
 * bleed past the cut, and the cut path stroked in a spot color named
 * "CutContour" (0.25 pt, overprint), the name Roland VersaWorks reads
 * as a cut line. TrimBox is the finished size, BleedBox the page.
 *
 * Where the art and cut come from:
 *  - Sticker Designer orders (custom-sticker-form.js): the browser saves
 *    a print image with the bleed already drawn and the cut path traced
 *    from the sticker's own outline (sticker design 'cut', see
 *    YeffoPrint_Sticker_Design::sanitize_cut()). Sheets are one page
 *    with every sticker's cut.
 *  - Food labels and sticker packs (incl. cap stickers): the 600 dpi
 *    print PNG is the label at its finished size, transparent outside a
 *    rounded rectangle or circle. The cut is that exact shape (corner
 *    radius saved as 'corner_in'; older orders: 0.06" food, 0.14" packs)
 *    and the bleed is made here by smearing the art's edge outward.
 *
 *  - Car decal vinyl lettering (class-car-decals.php): solid-color
 *    letters printed on white outdoor vinyl (Jeff prints his colors
 *    rather than stocking colored cut vinyl), laminated, then cut around
 *    each letter and inside a weeding box. The PDF is vector: filled
 *    letters plus the CutContour lines, one page.
 *
 * Template labels and Custom Design labels are designed in the shop's
 * own design software, so they have no site-drawn final art to export.
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Cut_Pdf {

	public const BLEED_IN = 0.0625;

	/** VersaWorks' cut line: 0.25 pt, shown in magenta. */
	private const STROKE_PT = 0.25;

	private const FOOD_CORNER_IN = 0.06;
	private const PACK_CORNER_IN = 0.14;

	/**
	 * Whether this custom order can make a cut-line PDF (cheap check, no
	 * image work), so the admin app only shows the button where it works.
	 */
	public static function available( int $custom_order_id ): bool {
		$source = self::source( $custom_order_id );
		return ! is_wp_error( $source );
	}

	/** The admin download link (cookie auth + REST nonce), or ''. */
	public static function admin_url( int $custom_order_id ): string {
		if ( ! self::available( $custom_order_id ) ) {
			return '';
		}
		return add_query_arg( '_wpnonce', wp_create_nonce( 'wp_rest' ), rest_url( 'yeffoprint-core/v1/admin/custom-order/' . $custom_order_id . '/print-pdf' ) );
	}

	/** A file name like "order-1234-jar-wrap-cut.pdf". */
	public static function filename( int $custom_order_id ): string {
		$wc    = (int) get_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::WC_ORDER_ID, true );
		$order = $wc && function_exists( 'wc_get_order' ) ? wc_get_order( $wc ) : null;
		$title = preg_replace( '/\s+—\s+.*$/u', '', (string) get_the_title( $custom_order_id ) );
		$base  = ( $order ? 'order-' . $order->get_order_number() : 'request-' . $custom_order_id ) . '-' . sanitize_title( $title );
		return substr( $base, 0, 90 ) . '-cut.pdf';
	}

	/**
	 * Builds the PDF bytes.
	 *
	 * @return string|\WP_Error
	 */
	public static function build( int $custom_order_id ) {
		$source = self::source( $custom_order_id );
		if ( is_wp_error( $source ) ) {
			return $source;
		}

		if ( 'lettering' === $source['kind'] ) {
			return self::lettering_pdf( $source['page_w'], $source['page_h'], $source['layers'] );
		}

		if ( 'saved' === $source['kind'] ) {
			$image = self::jpeg_from_file( $source['file'] );
			if ( is_wp_error( $image ) ) {
				return $image;
			}
			return self::pdf( $source['page_w'], $source['page_h'], $source['trim'], $image, $source['paths'] );
		}

		// Exact shape: smear a bleed around the trim-size print PNG.
		$b     = self::BLEED_IN;
		$image = self::jpeg_with_bleed( $source['file'], $source['w'], $b );
		if ( is_wp_error( $image ) ) {
			return $image;
		}
		$paths = [ self::shape_path( $source['shape'], $b, $b, $source['w'], $source['h'], $source['corner_in'] ) ];
		return self::pdf( $source['w'] + 2 * $b, $source['h'] + 2 * $b, [ $b, $b, $source['w'], $source['h'] ], $image, $paths );
	}

	/**
	 * Works out what to draw, without touching the image.
	 *
	 * @return array|\WP_Error
	 */
	private static function source( int $custom_order_id ) {
		if ( 'yp_custom_order' !== get_post_type( $custom_order_id ) || 'sticker' !== YeffoPrint_Custom_Order_Meta::get_order_type( $custom_order_id ) ) {
			return new \WP_Error( 'yeffoprint_cut_pdf_none', __( 'Print PDFs are made for stickers and food labels only.', 'yeffoprint-core' ), [ 'status' => 404 ] );
		}

		$design = json_decode( (string) get_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::STICKER_DESIGN, true ), true );
		$design = is_array( $design ) ? $design : [];

		// Car decal vinyl lettering: vector letters + cut lines.
		$lettering = is_array( $design['lettering'] ?? null ) ? $design['lettering'] : [];
		if ( $lettering && ! empty( $lettering['layers'] ) ) {
			$layers = [];
			foreach ( (array) $lettering['layers'] as $layer ) {
				$paths = self::parse_paths( (string) ( $layer['paths'] ?? '' ) );
				if ( $paths ) {
					$layers[] = [ 'hex' => (string) ( $layer['hex'] ?? '' ), 'paths' => $paths ];
				}
			}
			if ( ! $layers || (float) ( $lettering['page_w'] ?? 0 ) <= 0 || (float) ( $lettering['page_h'] ?? 0 ) <= 0 ) {
				return new \WP_Error( 'yeffoprint_cut_pdf_missing', __( 'This order’s cut file is missing.', 'yeffoprint-core' ), [ 'status' => 404 ] );
			}
			return [
				'kind'   => 'lettering',
				'page_w' => (float) $lettering['page_w'],
				'page_h' => (float) $lettering['page_h'],
				'layers' => $layers,
			];
		}

		// Sticker Designer: print image + traced cut saved by the browser.
		$cut = is_array( $design['cut'] ?? null ) ? $design['cut'] : [];
		if ( $cut && ! empty( $cut['file_id'] ) ) {
			$file  = get_attached_file( (int) $cut['file_id'] );
			$paths = self::parse_paths( (string) ( $cut['paths'] ?? '' ) );
			if ( ! $file || ! is_readable( $file ) || ! $paths ) {
				return new \WP_Error( 'yeffoprint_cut_pdf_missing', __( 'This order’s print file is missing.', 'yeffoprint-core' ), [ 'status' => 404 ] );
			}
			return [
				'kind'   => 'saved',
				'file'   => $file,
				'page_w' => (float) $cut['page_w'],
				'page_h' => (float) $cut['page_h'],
				'trim'   => array_map( 'floatval', (array) $cut['trim'] ),
				'paths'  => $paths,
			];
		}

		// Food labels and sticker packs: exact rounded rectangle or circle.
		$title  = (string) get_post_field( 'post_title', $custom_order_id );
		$corner = isset( $design['corner_in'] ) ? (float) $design['corner_in'] : null;
		if ( null === $corner ) {
			if ( 0 === strpos( $title, 'Food Label:' ) ) {
				$corner = self::FOOD_CORNER_IN;
			} elseif ( false !== strpos( $title, 'Sticker Pack (' ) ) {
				$corner = self::PACK_CORNER_IN;
			}
		}
		if ( null === $corner ) {
			return new \WP_Error( 'yeffoprint_cut_pdf_old', __( 'This sticker was ordered before print PDFs were added. Use the customer’s file and preview.', 'yeffoprint-core' ), [ 'status' => 404 ] );
		}

		$uploads = array_values( array_filter( array_map( 'intval', (array) get_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::ARTWORK_UPLOADS, true ) ) ) );
		$file    = $uploads ? get_attached_file( $uploads[0] ) : '';
		$w       = (float) get_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::CUSTOM_WIDTH_IN, true );
		$h       = (float) get_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::CUSTOM_HEIGHT_IN, true );
		if ( ! $file || ! is_readable( $file ) || $w <= 0 || $h <= 0 ) {
			return new \WP_Error( 'yeffoprint_cut_pdf_missing', __( 'This order’s print file is missing.', 'yeffoprint-core' ), [ 'status' => 404 ] );
		}

		return [
			'kind'      => 'shape',
			'file'      => $file,
			'w'         => $w,
			'h'         => $h,
			'shape'     => 'circle' === get_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::SHAPE, true ) ? 'circle' : 'rounded',
			'corner_in' => max( 0, $corner ),
		];
	}

	/* ---------------------------------------------------------------
	 * Cut paths. In inches from the page's top-left corner, as lists of
	 * ['M', x, y], ['L', x, y], ['C', x1, y1, x2, y2, x, y], ['Z'].
	 * ------------------------------------------------------------- */

	/** A rounded rectangle (or ellipse for 'circle', diameter = shorter side). */
	public static function shape_path( string $shape, float $x, float $y, float $w, float $h, float $r ): array {
		$k = 0.5522847498;
		if ( 'circle' === $shape ) {
			$d  = min( $w, $h );
			$cx = $x + $w / 2;
			$cy = $y + $h / 2;
			$rr = $d / 2;
			$o  = $rr * $k;
			return [
				[ 'M', $cx + $rr, $cy ],
				[ 'C', $cx + $rr, $cy + $o, $cx + $o, $cy + $rr, $cx, $cy + $rr ],
				[ 'C', $cx - $o, $cy + $rr, $cx - $rr, $cy + $o, $cx - $rr, $cy ],
				[ 'C', $cx - $rr, $cy - $o, $cx - $o, $cy - $rr, $cx, $cy - $rr ],
				[ 'C', $cx + $o, $cy - $rr, $cx + $rr, $cy - $o, $cx + $rr, $cy ],
				[ 'Z' ],
			];
		}
		$r = min( $r, $w / 2, $h / 2 );
		if ( $r <= 0 ) {
			return [ [ 'M', $x, $y ], [ 'L', $x + $w, $y ], [ 'L', $x + $w, $y + $h ], [ 'L', $x, $y + $h ], [ 'Z' ] ];
		}
		$o = $r * ( 1 - $k );
		$R = $x + $w;
		$B = $y + $h;
		return [
			[ 'M', $x + $r, $y ],
			[ 'L', $R - $r, $y ],
			[ 'C', $R - $o, $y, $R, $y + $o, $R, $y + $r ],
			[ 'L', $R, $B - $r ],
			[ 'C', $R, $B - $o, $R - $o, $B, $R - $r, $B ],
			[ 'L', $x + $r, $B ],
			[ 'C', $x + $o, $B, $x, $B - $o, $x, $B - $r ],
			[ 'L', $x, $y + $r ],
			[ 'C', $x, $y + $o, $x + $o, $y, $x + $r, $y ],
			[ 'Z' ],
		];
	}

	/**
	 * Reads the browser's path text ("M 1.2 0.5 L ... Z", inches) into
	 * subpaths. Anything malformed is dropped rather than guessed at.
	 */
	public static function parse_paths( string $text ): array {
		if ( '' === $text || strlen( $text ) > 2000000 || preg_match( '/[^MLCZ0-9.\-\s]/', $text ) ) {
			return [];
		}
		preg_match_all( '/[MLCZ]|-?\d*\.?\d+/', $text, $m );
		$tokens = $m[0];
		$need   = [ 'M' => 2, 'L' => 2, 'C' => 6, 'Z' => 0 ];
		$paths  = [];
		$cur    = [];
		$n      = count( $tokens );
		for ( $i = 0; $i < $n; ) {
			$cmd = $tokens[ $i++ ];
			if ( ! isset( $need[ $cmd ] ) || $i + $need[ $cmd ] > $n ) {
				return [];
			}
			$op = [ $cmd ];
			for ( $j = 0; $j < $need[ $cmd ]; $j++ ) {
				$v = $tokens[ $i++ ];
				if ( isset( $need[ $v ] ) ) {
					return [];
				}
				$op[] = (float) $v;
			}
			if ( 'M' === $cmd && $cur ) {
				$paths[] = $cur;
				$cur     = [];
			}
			if ( ! $cur && 'M' !== $cmd ) {
				return [];
			}
			$cur[] = $op;
			if ( 'Z' === $cmd ) {
				$paths[] = $cur;
				$cur     = [];
			}
		}
		if ( $cur ) {
			$paths[] = $cur;
		}
		return $paths;
	}

	/* ---------------------------------------------------------------
	 * Images (always embedded as JPEG, so the PDF stays small).
	 * ------------------------------------------------------------- */

	/** @return array{data:string,w:int,h:int}|\WP_Error */
	private static function jpeg_from_file( string $file ) {
		$info = @getimagesize( $file ); // phpcs:ignore WordPress.PHP.NoSilencedErrors.Discouraged -- an unreadable file is reported below.
		if ( $info && IMAGETYPE_JPEG === $info[2] && 3 === (int) ( $info['channels'] ?? 3 ) ) {
			return [ 'data' => (string) file_get_contents( $file ), 'w' => (int) $info[0], 'h' => (int) $info[1] ]; // phpcs:ignore WordPress.WP.AlternativeFunctions.file_get_contents_file_get_contents -- local attachment.
		}
		$src = self::load( $file );
		if ( is_wp_error( $src ) ) {
			return $src;
		}
		$w   = imagesx( $src );
		$h   = imagesy( $src );
		$dst = self::white( $w, $h );
		imagecopy( $dst, $src, 0, 0, 0, 0, $w, $h );
		imagedestroy( $src );
		return self::encode( $dst );
	}

	/**
	 * The trim-size PNG on white with the bleed: the art's edge pixels
	 * grown outward (in doubling steps, each one filling only what's
	 * still empty from the band already grown), so the edge colors run
	 * past the cut and a slightly-off cut never shows a white sliver.
	 *
	 * @return array{data:string,w:int,h:int}|\WP_Error
	 */
	private static function jpeg_with_bleed( string $file, float $trim_w_in, float $bleed_in ) {
		$src = self::load( $file );
		if ( is_wp_error( $src ) ) {
			return $src;
		}
		$sw  = imagesx( $src );
		$sh  = imagesy( $src );
		$ppi = $sw / max( 0.01, $trim_w_in );
		$b   = max( 1, (int) round( $bleed_in * $ppi ) );
		$W   = $sw + 2 * $b;
		$H   = $sh + 2 * $b;
		$acc = self::clear( $W, $H );
		imagecopy( $acc, $src, $b, $b, 0, 0, $sw, $sh );
		imagedestroy( $src );

		$dirs = [ [ 1, 0 ], [ -1, 0 ], [ 0, 1 ], [ 0, -1 ], [ 1, 1 ], [ 1, -1 ], [ -1, 1 ], [ -1, -1 ] ];
		for ( $grown = 0; $grown < $b; ) {
			$step = max( 1, min( $grown ?: 1, $b - $grown ) );
			$next = self::clear( $W, $H );
			foreach ( $dirs as $d ) {
				$ox = $d[0] * $step;
				$oy = $d[1] * $step;
				imagecopy( $next, $acc, max( 0, $ox ), max( 0, $oy ), max( 0, -$ox ), max( 0, -$oy ), $W - abs( $ox ), $H - abs( $oy ) );
			}
			imagecopy( $next, $acc, 0, 0, 0, 0, $W, $H );
			imagedestroy( $acc );
			$acc    = $next;
			$grown += $step;
		}

		$dst = self::white( $W, $H );
		imagecopy( $dst, $acc, 0, 0, 0, 0, $W, $H );
		imagedestroy( $acc );
		return self::encode( $dst );
	}

	/** A fully transparent canvas that blends what's copied onto it. */
	private static function clear( int $w, int $h ) {
		$img = imagecreatetruecolor( max( 1, $w ), max( 1, $h ) );
		imagealphablending( $img, false );
		imagefilledrectangle( $img, 0, 0, $w, $h, imagecolorallocatealpha( $img, 0, 0, 0, 127 ) );
		imagealphablending( $img, true );
		return $img;
	}

	/** @return \GdImage|resource|\WP_Error */
	private static function load( string $file ) {
		if ( ! function_exists( 'imagecreatefromstring' ) ) {
			return new \WP_Error( 'yeffoprint_cut_pdf_gd', __( 'The server can’t read images (GD is missing).', 'yeffoprint-core' ), [ 'status' => 500 ] );
		}
		if ( function_exists( 'wp_raise_memory_limit' ) ) {
			wp_raise_memory_limit( 'image' );
		}
		$img = @imagecreatefromstring( (string) file_get_contents( $file ) ); // phpcs:ignore -- local attachment; a bad file is reported below.
		if ( ! $img ) {
			return new \WP_Error( 'yeffoprint_cut_pdf_read', __( 'The print file couldn’t be read.', 'yeffoprint-core' ), [ 'status' => 500 ] );
		}
		if ( ! imageistruecolor( $img ) ) {
			imagepalettetotruecolor( $img );
		}
		imagealphablending( $img, true );
		return $img;
	}

	private static function white( int $w, int $h ) {
		$img = imagecreatetruecolor( max( 1, $w ), max( 1, $h ) );
		imagefill( $img, 0, 0, imagecolorallocate( $img, 255, 255, 255 ) );
		imagealphablending( $img, true );
		return $img;
	}

	private static function encode( $img ): array {
		$w = imagesx( $img );
		$h = imagesy( $img );
		ob_start();
		imagejpeg( $img, null, 95 );
		$data = (string) ob_get_clean();
		imagedestroy( $img );
		return [ 'data' => $data, 'w' => $w, 'h' => $h ];
	}

	/* ---------------------------------------------------------------
	 * The PDF itself.
	 * ------------------------------------------------------------- */

	/** CutContour path operators for subpaths in inches from the top-left of a page $page_h tall. */
	private static function cut_ops( array $paths, float $page_h ): string {
		$pt  = static function ( float $v ): string {
			return rtrim( rtrim( number_format( $v, 3, '.', '' ), '0' ), '.' ) ?: '0';
		};
		$x   = static function ( float $in ) use ( $pt ) { return $pt( $in * 72 ); };
		$y   = static function ( float $in ) use ( $pt, $page_h ) { return $pt( ( $page_h - $in ) * 72 ); };
		$cut = '';
		foreach ( $paths as $path ) {
			foreach ( $path as $op ) {
				switch ( $op[0] ) {
					case 'M':
						$cut .= $x( $op[1] ) . ' ' . $y( $op[2] ) . " m\n";
						break;
					case 'L':
						$cut .= $x( $op[1] ) . ' ' . $y( $op[2] ) . " l\n";
						break;
					case 'C':
						$cut .= $x( $op[1] ) . ' ' . $y( $op[2] ) . ' ' . $x( $op[3] ) . ' ' . $y( $op[4] ) . ' ' . $x( $op[5] ) . ' ' . $y( $op[6] ) . " c\n";
						break;
					case 'Z':
						$cut .= "h\n";
						break;
				}
			}
		}
		return $cut;
	}

	/**
	 * Vinyl lettering, print and cut on one page: each color's letters
	 * filled in that color (nonzero winding, like the font), then every
	 * letter outline plus one weeding box in CutContour.
	 *
	 * @param array $layers [ [ 'hex' => '#RRGGBB', 'paths' => subpaths ], ... ];
	 *                      each layer's last subpath is the weeding box.
	 */
	public static function lettering_pdf( float $page_w, float $page_h, array $layers ): string {
		$pt   = static function ( float $v ): string {
			return rtrim( rtrim( number_format( $v, 3, '.', '' ), '0' ), '.' ) ?: '0';
		};
		$box  = '0 0 ' . $pt( $page_w * 72 ) . ' ' . $pt( $page_h * 72 );
		$fill = '';
		$cut  = '';
		$weed = [];
		foreach ( $layers as $layer ) {
			$paths   = array_values( $layer['paths'] );
			$weed    = $weed ?: array_slice( $paths, -1 );
			$letters = array_slice( $paths, 0, -1 );
			if ( ! $letters ) {
				continue;
			}
			$hex = ltrim( (string) ( $layer['hex'] ?? '' ), '#' );
			$hex = preg_match( '/^[0-9a-fA-F]{6}$/', $hex ) ? $hex : '000000';
			$rgb = array_map( static function ( $c ) use ( $pt ) { return $pt( hexdec( $c ) / 255 ); }, str_split( $hex, 2 ) );
			$ops = self::cut_ops( $letters, $page_h );
			// White letters are bare white vinyl: nothing to print.
			if ( 'ffffff' !== strtolower( $hex ) ) {
				$fill .= implode( ' ', $rgb ) . " rg\n" . $ops . "f\n";
			}
			$cut .= $ops;
		}
		$cut    .= self::cut_ops( $weed, $page_h );
		$content = "q\n" . $fill . "Q\nq /GS0 gs /CS0 CS 1 SCN " . self::STROKE_PT . " w 1 J 1 j\n" . $cut . "S Q\n";

		$objects = [
			'<< /Type /Catalog /Pages 2 0 R >>',
			'<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
			'<< /Type /Page /Parent 2 0 R /MediaBox [' . $box . '] /TrimBox [' . $box . '] /Resources << /ColorSpace << /CS0 5 0 R >> /ExtGState << /GS0 6 0 R >> >> /Contents 4 0 R >>',
			'<< /Length ' . strlen( $content ) . " >>\nstream\n" . $content . 'endstream',
			'[/Separation /CutContour /DeviceCMYK << /FunctionType 2 /Domain [0 1] /C0 [0 0 0 0] /C1 [0 1 0 0] /N 1 >>]',
			'<< /Type /ExtGState /OP true /op true /OPM 1 >>',
		];

		$pdf     = "%PDF-1.4\n%\xE2\xE3\xCF\xD3\n";
		$offsets = [];
		foreach ( $objects as $i => $body ) {
			$offsets[] = strlen( $pdf );
			$pdf      .= ( $i + 1 ) . " 0 obj\n" . $body . "\nendobj\n";
		}
		$xref  = strlen( $pdf );
		$count = count( $objects ) + 1;
		$pdf  .= "xref\n0 {$count}\n0000000000 65535 f \n";
		foreach ( $offsets as $offset ) {
			$pdf .= sprintf( "%010d 00000 n \n", $offset );
		}
		$pdf .= "trailer\n<< /Size {$count} /Root 1 0 R >>\nstartxref\n{$xref}\n%%EOF";
		return $pdf;
	}

	/**
	 * @param float $page_w Page width, inches.
	 * @param float $page_h Page height, inches.
	 * @param array $trim   [x, y, w, h] inches from the top-left.
	 * @param array $image  JPEG covering the whole page.
	 * @param array $paths  Cut subpaths (see shape_path()).
	 */
	public static function pdf( float $page_w, float $page_h, array $trim, array $image, array $paths ): string {
		$pt  = static function ( float $v ): string {
			return rtrim( rtrim( number_format( $v, 3, '.', '' ), '0' ), '.' ) ?: '0';
		};
		$W   = $page_w * 72;
		$H   = $page_h * 72;
		$x   = static function ( float $in ) use ( $pt ) { return $pt( $in * 72 ); };
		$y   = static function ( float $in ) use ( $pt, $page_h ) { return $pt( ( $page_h - $in ) * 72 ); };

		$cut = '';
		foreach ( $paths as $path ) {
			foreach ( $path as $op ) {
				switch ( $op[0] ) {
					case 'M':
						$cut .= $x( $op[1] ) . ' ' . $y( $op[2] ) . " m\n";
						break;
					case 'L':
						$cut .= $x( $op[1] ) . ' ' . $y( $op[2] ) . " l\n";
						break;
					case 'C':
						$cut .= $x( $op[1] ) . ' ' . $y( $op[2] ) . ' ' . $x( $op[3] ) . ' ' . $y( $op[4] ) . ' ' . $x( $op[5] ) . ' ' . $y( $op[6] ) . " c\n";
						break;
					case 'Z':
						$cut .= "h\n";
						break;
				}
			}
		}

		$content = 'q ' . $pt( $W ) . ' 0 0 ' . $pt( $H ) . " 0 0 cm /Im0 Do Q\n" .
			"q /GS0 gs /CS0 CS 1 SCN " . self::STROKE_PT . " w 1 J 1 j\n" . $cut . "S Q\n";

		$trim_box  = $x( $trim[0] ) . ' ' . $y( $trim[1] + $trim[3] ) . ' ' . $x( $trim[0] + $trim[2] ) . ' ' . $y( $trim[1] );
		$media_box = '0 0 ' . $pt( $W ) . ' ' . $pt( $H );

		$objects = [
			'<< /Type /Catalog /Pages 2 0 R >>',
			'<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
			'<< /Type /Page /Parent 2 0 R /MediaBox [' . $media_box . '] /BleedBox [' . $media_box . '] /TrimBox [' . $trim_box . ']' .
				' /Resources << /XObject << /Im0 4 0 R >> /ColorSpace << /CS0 6 0 R >> /ExtGState << /GS0 7 0 R >> >> /Contents 5 0 R >>',
			'<< /Type /XObject /Subtype /Image /Width ' . $image['w'] . ' /Height ' . $image['h'] . ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' . strlen( $image['data'] ) . " >>\nstream\n" . $image['data'] . "\nendstream",
			'<< /Length ' . strlen( $content ) . " >>\nstream\n" . $content . 'endstream',
			'[/Separation /CutContour /DeviceCMYK << /FunctionType 2 /Domain [0 1] /C0 [0 0 0 0] /C1 [0 1 0 0] /N 1 >>]',
			'<< /Type /ExtGState /OP true /op true /OPM 1 >>',
		];

		$pdf     = "%PDF-1.4\n%\xE2\xE3\xCF\xD3\n";
		$offsets = [];
		foreach ( $objects as $i => $body ) {
			$offsets[] = strlen( $pdf );
			$pdf      .= ( $i + 1 ) . " 0 obj\n" . $body . "\nendobj\n";
		}
		$xref  = strlen( $pdf );
		$count = count( $objects ) + 1;
		$pdf  .= "xref\n0 {$count}\n0000000000 65535 f \n";
		foreach ( $offsets as $offset ) {
			$pdf .= sprintf( "%010d 00000 n \n", $offset );
		}
		$pdf .= "trailer\n<< /Size {$count} /Root 1 0 R >>\nstartxref\n{$xref}\n%%EOF";
		return $pdf;
	}
}
