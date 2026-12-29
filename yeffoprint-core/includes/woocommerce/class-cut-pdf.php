<?php
/**
 * Print-ready PDF with cut lines for every sticker or label whose final
 * art the site itself draws (direct request: "Make sure all customized
 * labels/stickers get me a final pdf download with the proper cutlines").
 *
 * The PDF holds every copy the customer bought, laid out for the roll
 * (direct request 2026-12-16: "we need to get perf cuts into shipping
 * size pieces for everything practical, all of the food labels for
 * instance. Die cut stickers still need to be made onto a sheet but with
 * perfcut around each sticker rather than a contour cut ... stickers
 * should send the proper number of stickers in the order"), so the same
 * file is the download and what "Send to VersaWorks" drops into the
 * material's hot folder (YeffoPrint_Admin_Print_Queue_Controller::add_sticker).
 * Print one copy. Art has 1/16" bleed past the cut; cut lines are 0.25 pt
 * overprint spot colors VersaWorks reads: "CutContour" (cut through the
 * vinyl only) and "PerfCutContour" (perforated through the backing, so a
 * piece tears or pops out). A job line names the order on every page.
 *
 * Layouts (layout()):
 *  - 'panels' — food labels, statement stickers, sticker packs and cap
 *    stickers (preset rounded rectangles or circles): CutContour around
 *    each label, labels filled into ship-size panels (up to 5.5 x 8.5",
 *    like Print runs: order line and Scan-to-pack QR code on each) with
 *    a PerfCutContour grid between panels, each line drawn once. A label
 *    too big for a panel prints at its real size in plain rows with no
 *    perf (Jeff: never shrink to fit, he packs those differently).
 *  - 'die' — Sticker Designer die-cut stickers (and printed car decals
 *    ordered die-cut): every sticker in rows with a PerfCutContour line
 *    on its own outline instead of a CutContour, so each pops out of
 *    the roll. No perf between them.
 *  - 'kiss' — kiss-cut stickers: CutContour around the sticker, and its
 *    square backing is a cell of a PerfCutContour grid.
 *  - 'skin' — phone skins: CutContour on the skin (and its camera holes)
 *    with its bleed, in rows, no perf (Jeff peels the backing off).
 *  - 'sheet' — sticker sheets: every sheet bought stacked at its picked
 *    size, PerfCutContour box and one line between sheets (sheets_pdf()).
 *  - 'lettering' — car decal vinyl lettering: vector letters plus their
 *    CutContour and weeding box, one copy under another.
 *  - 'window' — window decals (class-window-decals.php): letters, logo or
 *    solid panel with CutContour, one copy under another; wide ones turned
 *    to run down the roll, inside-of-glass ones mirrored (window_pdf()).
 *
 * Where the art and cut come from:
 *  - Sticker Designer orders (custom-sticker-form.js), phone skins:
 *    the browser saves a print image with the bleed (kiss-cut: backing
 *    margin) already drawn and the cut path traced (sticker design
 *    'cut', see YeffoPrint_Sticker_Design::sanitize_cut()).
 *  - Food labels and sticker packs (incl. cap stickers): the 600 dpi
 *    print PNG is the label at its finished size, transparent outside a
 *    rounded rectangle or circle. The cut is that exact shape (corner
 *    radius saved as 'corner_in'; older orders: 0.06" food, 0.14" packs)
 *    and the bleed is made here by smearing the art's edge outward.
 *  - Car decal vinyl lettering (class-car-decals.php): solid-color
 *    letters printed on white outdoor vinyl, laminated, then cut.
 *
 * Template labels, customer print-ready files and Print-ready art go
 * through the Production view and Print runs sheets instead.
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Cut_Pdf {

	public const BLEED_IN = 0.0625;

	/** VersaWorks' cut line: 0.25 pt, shown in magenta. */
	private const STROKE_PT = 0.25;

	/** Page edge around a block of sticker sheets, like Print runs' margin. */
	private const SHEET_MARGIN_IN = 0.25;

	/** Longest page a PDF can have (PDF 1.4 tops out at 200"). */
	private const MAX_PAGE_IN = 200.0;

	/**
	 * Longest page unless the dashboard asks for another (label sheets'
	 * "Max sheet length", design-sheet.js PRINT_DEFAULTS.maxLen): longer
	 * ones skew when the printer pulls the vinyl back to cut (2026-12-28).
	 */
	private const DEFAULT_MAX_PAGE_IN = 36.0;

	/** Set by build_files() for the file being made; null = the default. */
	private static ?float $max_page_in = null;

	/** While build_files() runs: one [ 'pdf', 'length_in' ] per page. */
	private static ?array $files = null;

	/** Most sheets one PDF holds. */
	private const MAX_SHEETS = 500;

	/** Job line: 7 pt text in a 0.25" strip, like the dashboard's sheets (label-print.js). */
	private const JOB_PT = 7;
	private const JOB_STRIP_IN = 0.25;

	/** Space between labels or die-cut stickers (Print runs' 3.2 mm default). */
	private const GAP_IN = 0.125;

	/** Ship-size panels, as label-print.js PANEL_DEFAULTS: fit the 6x10 bubble mailers. */
	private const PANEL_H_IN     = 8.5;
	private const PANEL_MIN_W_IN = 3.5;
	private const PANEL_MAX_W_IN = 5.5;
	private const PANEL_INNER_IN = 0.125;

	/** QR code on panel headers: same size and spot as Print runs (label-print.js QR_IN, QR_RISE_IN). */
	private const QR_IN      = 0.22;
	private const QR_RISE_IN = 0.08;

	/** Most copies one PDF lays out. */
	private const MAX_COPIES = 5000;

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
	 * Builds the PDF bytes. $solo_item_id: the order line this file is for
	 * when it's sent on its own, so its panels check off only that line.
	 * $remake: only a remake's copies (YeffoPrint_Order_Remakes::sticker_job()).
	 *
	 * @return string|\WP_Error
	 */
	public static function build( int $custom_order_id, int $solo_item_id = 0, ?array $remake = null ) {
		$source = self::source( $custom_order_id );
		if ( is_wp_error( $source ) ) {
			return $source;
		}
		$job    = self::job( $custom_order_id );
		if ( $solo_item_id && $job['order_id'] ) {
			$job['code'] = 'P' . $job['order_id'] . ':' . self::solo_tag( $solo_item_id );
		}
		if ( $remake ) {
			$job['copies'] = max( 1, min( self::MAX_COPIES, (int) $remake['qty'] ) );
			$job['line']   = 'Remake #' . $remake['number'] . preg_replace( '/^[^·]*(?= · |$)/u', '', $job['line'] );
			$job['short']  = implode( ' · ', array_filter( [ '#' . $remake['number'], $job['customer'] ], 'strlen' ) );
			// Its own box: "P1188R1:WHITEG", as Print runs' remake rows.
			$job['code']   = preg_replace( '/^P\d+/', '$0' . $remake['id'], $job['code'] );
			if ( isset( $source['copies'] ) ) {
				$source['copies'] = min( self::MAX_SHEETS, $job['copies'] );
			}
		}
		$layout = self::layout( $custom_order_id, $source );

		if ( 'lettering' === $layout ) {
			return self::lettering_pdf( $source['page_w'], $source['page_h'], $source['layers'], $job['copies'], $job['line'] );
		}

		if ( 'window' === $layout ) {
			$image = $source['file'] ? self::jpeg_from_file( $source['file'] ) : null;
			return is_wp_error( $image ) ? $image : self::window_pdf( $source, $image, $job );
		}

		if ( 'sheet' === $layout ) {
			$image = self::jpeg_from_file( $source['file'] );
			if ( is_wp_error( $image ) ) {
				return $image;
			}
			return self::sheets_pdf( $source, $image, $job['line'] );
		}

		if ( in_array( $layout, [ 'die', 'kiss', 'skin' ], true ) ) {
			$image = self::jpeg_from_file( $source['file'] );
			if ( is_wp_error( $image ) ) {
				return $image;
			}
			return self::cells_pdf( $source, $image, $job, $layout );
		}

		if ( self::needs_browser( $custom_order_id ) ) {
			return new \WP_Error( 'yeffoprint_cut_pdf_svg', __( 'This cap sticker’s file is made in the dashboard: use Print runs (Send run to VersaWorks or Download PDF).', 'yeffoprint-core' ), [ 'status' => 409 ] );
		}

		// Exact shape: smear a bleed around the trim-size print PNG.
		$image = self::jpeg_with_bleed( $source['file'], $source['w'], self::BLEED_IN );
		if ( is_wp_error( $image ) ) {
			return $image;
		}
		return self::panels_pdf( $source, $image, $job );
	}

	/**
	 * build(), with every page as a file of its own, so the printer cuts
	 * one before it prints the next. $max_page_in: longest page in inches,
	 * 0 = as long as a PDF allows, null = the default. An item longer than
	 * that by itself still prints whole.
	 *
	 * @return array<int,array{pdf:string,length_in:float}>|\WP_Error
	 */
	public static function build_files( int $custom_order_id, int $solo_item_id = 0, ?array $remake = null, ?float $max_page_in = null ) {
		self::$max_page_in = $max_page_in;
		self::$files       = [];
		try {
			$pdf = self::build( $custom_order_id, $solo_item_id, $remake );
			return is_wp_error( $pdf ) ? $pdf : self::$files;
		} finally {
			self::$max_page_in = null;
			self::$files       = null;
		}
	}

	private static function max_page(): float {
		$max = self::$max_page_in ?? self::DEFAULT_MAX_PAGE_IN;
		return $max > 0 ? min( self::MAX_PAGE_IN, $max ) : self::MAX_PAGE_IN;
	}

	/** In place of the material in a pack code: just this order line ("P1188:S975"). */
	public static function solo_tag( int $item_id ): string {
		return 'S' . $item_id;
	}

	/**
	 * Which layout a request prints in: 'panels', 'die', 'kiss', 'skin',
	 * 'sheet', 'lettering' or 'window' (see the class comment).
	 */
	public static function layout( int $custom_order_id, ?array $source = null ): string {
		$source = $source ?? self::source( $custom_order_id );
		if ( is_wp_error( $source ) ) {
			return '';
		}
		if ( in_array( $source['kind'], [ 'lettering', 'window', 'sheet' ], true ) ) {
			return $source['kind'];
		}
		if ( 'shape' === $source['kind'] ) {
			return 'panels';
		}
		// Phone skins: kiss cut with their bleed, no perf (Jeff peels the
		// backing off before sending, 2026-12-16).
		if ( 0 === strpos( (string) get_post_field( 'post_title', $custom_order_id ), 'Phone Skin:' ) ) {
			return 'skin';
		}
		return 'kiss_cut' === (string) get_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::STICKER_TYPE, true ) ? 'kiss' : 'die';
	}

	/**
	 * What every page names: "Order #1234 · Jane Doe · Food Label: Jar ·
	 * White Glossy", the Scan-to-pack code ("P<order id>:<MATERIAL>", as
	 * label-print.js packCode()), the material and how many copies.
	 *
	 * @return array{line:string, short:string, code:string, material:string, customer:string, copies:int, order_id:int}
	 */
	public static function job( int $custom_order_id ): array {
		$wc       = (int) get_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::WC_ORDER_ID, true );
		$order    = $wc && function_exists( 'wc_get_order' ) ? wc_get_order( $wc ) : null;
		$order    = $order instanceof \WC_Order ? $order : null;
		$material = (int) get_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::MATERIAL_ID, true );
		$material = $material ? trim( html_entity_decode( wp_strip_all_tags( get_the_title( $material ) ), ENT_QUOTES, 'UTF-8' ) ) : '';
		$title    = trim( preg_replace( '/\s+—\s+.*$/u', '', html_entity_decode( (string) get_post_field( 'post_title', $custom_order_id ), ENT_QUOTES, 'UTF-8' ) ) );
		$name     = $order ? ( trim( $order->get_formatted_shipping_full_name() ) ?: trim( $order->get_formatted_billing_full_name() ) ) : '';
		$parts    = array_filter( [
			$order ? 'Order #' . $order->get_order_number() : 'Request ' . $custom_order_id,
			$name,
			$title,
			$material,
		], 'strlen' );
		$tag = strtoupper( preg_replace( '/[^A-Za-z0-9]/', '', remove_accents( $material ) ) );
		return [
			'line'     => implode( ' · ', $parts ),
			// Panel headers share their width with the QR code: "#1234 · Jane Doe".
			'short'    => implode( ' · ', array_filter( [ $order ? '#' . $order->get_order_number() : $parts[0], $name ], 'strlen' ) ),
			'code'     => $order ? 'P' . $order->get_id() . ( '' !== $tag ? ':' . substr( $tag, 0, 6 ) : '' ) : '',
			'material' => $material,
			'customer' => $name,
			'copies'   => max( 1, min( self::MAX_COPIES, (int) get_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::QUANTITY, true ) ) ),
			'order_id' => $order ? $order->get_id() : 0,
		];
	}

	/**
	 * This item for Print runs (class-order-design-sheet.php run_stickers()).
	 * `print`: a food label, sticker pack or cap sticker small enough for a
	 * ship panel, as label-print.js draws it, so it shares the run's sheet
	 * with the labels. null: it prints as its own file (build()).
	 *
	 * @return array{layout:string, print:?array}|null null when the item has no print file.
	 */
	public static function run_item( int $custom_order_id ): ?array {
		$s = self::source( $custom_order_id );
		if ( is_wp_error( $s ) ) {
			return null;
		}
		$layout = self::layout( $custom_order_id, $s );
		$fits   = 'panels' === $layout
			&& $s['w'] <= self::PANEL_MAX_W_IN - 2 * self::PANEL_INNER_IN + 1e-6
			&& $s['h'] <= self::PANEL_H_IN - 2 * self::PANEL_INNER_IN - self::JOB_STRIP_IN + 1e-6;
		if ( ! $fits ) {
			return [ 'layout' => $layout, 'print' => null ];
		}
		$uploads = array_values( array_filter( array_map( 'intval', (array) get_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::ARTWORK_UPLOADS, true ) ) ) );
		return [
			'layout' => $layout,
			'print'  => [
				'svg'       => '',
				'width_in'  => $s['w'],
				'height_in' => $s['h'],
				'shape'     => $s['shape'],
				'corner'    => '',
				'corner_in' => $s['corner_in'],
				'values'    => (object) [],
				'file'      => [
					'url'   => (string) wp_get_attachment_url( $uploads[0] ),
					'mime'  => (string) get_post_mime_type( $uploads[0] ),
					'exact' => true,
					// See-through corners take the art's edge color, not white.
					'grow'  => true,
				],
			],
		];
	}

	/**
	 * Caps made from label rows (class-cap-stickers.php) keep their art as
	 * an SVG, which GD can't read: the dashboard's browser draws those
	 * (design-sheet.js drawSticker(), Print runs), not build().
	 */
	public static function needs_browser( int $custom_order_id ): bool {
		$s = self::source( $custom_order_id );
		return ! is_wp_error( $s ) && 'shape' === $s['kind'] && 'svg' === strtolower( (string) pathinfo( $s['file'], PATHINFO_EXTENSION ) );
	}

	/** Page width the layouts fill: Jeff keeps prints to about 17.75" of his 20" roll (2026-12-16). */
	public static function print_width(): float {
		return max( 4.0, (float) apply_filters( 'yeffoprint_cut_pdf_print_width', 17.75 ) );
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

		// Window decal: vector letters, maybe a solid panel or a printed logo.
		$window = is_array( $design['window'] ?? null ) ? $design['window'] : [];
		if ( $window ) {
			$image = is_array( $window['image'] ?? null ) ? $window['image'] : [];
			$file  = $image ? get_attached_file( (int) ( $image['file_id'] ?? 0 ) ) : '';
			$paths = self::parse_paths( (string) ( $window['paths'] ?? '' ) );
			if ( ( $image && ( ! $file || ! is_readable( $file ) ) ) || ( ! $image && ! $paths ) ) {
				return new \WP_Error( 'yeffoprint_cut_pdf_missing', __( 'This order’s print file is missing.', 'yeffoprint-core' ), [ 'status' => 404 ] );
			}
			return [
				'kind'      => 'window',
				'file'      => $file,
				'box'       => array_map( 'floatval', (array) ( $image['box'] ?? [] ) ),
				'w'         => (float) $window['width_in'],
				'h'         => (float) $window['height_in'],
				'mirror'    => ! empty( $window['mirror'] ),
				'hex'       => (string) $window['hex'],
				'panel'     => (string) ( $window['panel'] ?? '' ),
				'paths'     => $paths,
				'image_cut' => self::parse_paths( (string) ( $window['image_cut'] ?? '' ) ),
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
			$saved = [
				'kind'   => 'saved',
				'file'   => $file,
				'page_w' => (float) $cut['page_w'],
				'page_h' => (float) $cut['page_h'],
				'trim'   => array_map( 'floatval', (array) $cut['trim'] ),
				'paths'  => $paths,
			];
			// Sticker sheet: the size the customer picked (from Pricing,
			// saved on the order) and how many sheets they bought.
			if ( ! empty( $design['sheet'] ) ) {
				$sheet_w = (float) ( $design['sheet']['width_in'] ?? 0 ) ?: $saved['page_w'];
				$sheet_h = (float) ( $design['sheet']['height_in'] ?? 0 ) ?: $saved['page_h'];
				$saved['kind']   = 'sheet';
				$saved['sheet_w'] = $sheet_w;
				$saved['sheet_h'] = $sheet_h;
				$saved['copies'] = max( 1, min( self::MAX_SHEETS, (int) get_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::QUANTITY, true ) ) );
			}
			return $saved;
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
		// Drawn a few times so a round edge's half-clear pixels turn solid;
		// grown as they are, they leave light streaks in the bleed.
		for ( $i = 0; $i < 8; $i++ ) {
			imagecopy( $acc, $src, $b, $b, 0, 0, $sw, $sh );
		}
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
	 * Vinyl lettering, print and cut: each color's letters filled in that
	 * color (nonzero winding, like the font), then every letter outline
	 * plus one weeding box in CutContour. Copies stack down the roll, each
	 * with its own weeding box; past max_page() they go on to a new page.
	 *
	 * @param array $layers [ [ 'hex' => '#RRGGBB', 'paths' => subpaths ], ... ];
	 *                      each layer's last subpath is the weeding box.
	 */
	public static function lettering_pdf( float $page_w, float $page_h, array $layers, int $copies = 1, string $line = '' ): string {
		$fill_parts = [];
		$letters    = [];
		$weed       = [];
		foreach ( $layers as $layer ) {
			$paths = array_values( $layer['paths'] );
			$weed  = $weed ?: array_slice( $paths, -1 );
			$shape = array_slice( $paths, 0, -1 );
			if ( ! $shape ) {
				continue;
			}
			$hex = ltrim( (string) ( $layer['hex'] ?? '' ), '#' );
			$hex = preg_match( '/^[0-9a-fA-F]{6}$/', $hex ) ? strtolower( $hex ) : '000000';
			// White letters are bare white vinyl: nothing to print.
			if ( 'ffffff' !== $hex ) {
				$fill_parts[] = [ implode( ' ', array_map( static function ( $c ) { return self::num( hexdec( $c ) / 255 ); }, str_split( $hex, 2 ) ) ), $shape ];
			}
			$letters = array_merge( $letters, $shape );
		}

		$move = static function ( callable $f ) use ( &$fill_parts, &$letters, &$weed ) {
			foreach ( $fill_parts as &$part ) {
				$part[1] = $f( $part[1] );
			}
			unset( $part );
			$letters = $f( $letters );
			$weed    = $f( $weed );
		};
		// Wider than the roll: a quarter turn, so it runs down the roll.
		if ( $page_w > self::print_width() + 0.001 && $page_h < $page_w ) {
			$move( static function ( array $paths ) use ( $page_h ) {
				return self::turn_paths( $paths, $page_h );
			} );
			[ $page_w, $page_h ] = [ $page_h, $page_w ];
		}
		// The page has 0.25" to spare outside its weeding box: trim that to the print width.
		$trim = min( 0.2, max( 0.0, ( $page_w - self::print_width() ) / 2 ) );
		if ( $trim > 0 ) {
			$move( static function ( array $paths ) use ( $trim ) {
				return self::translate_paths( $paths, -$trim, 0 );
			} );
			$page_w -= 2 * $trim;
		}

		$copies   = max( 1, $copies );
		$per_page = max( 1, (int) floor( ( self::max_page() + 1e-6 ) / $page_h ) );
		$pages    = [];
		for ( $done = 0; $done < $copies; $done += $per_page ) {
			$n      = min( $per_page, $copies - $done );
			$ph     = $n * $page_h;
			$fill   = '';
			$cuts   = [];
			for ( $i = 0; $i < $n; $i++ ) {
				foreach ( $fill_parts as $part ) {
					$fill .= $part[0] . " rg\n" . self::cut_ops( self::translate_paths( $part[1], 0, $i * $page_h ), $ph ) . "f\n";
				}
				$cuts = array_merge( $cuts, self::translate_paths( array_merge( $letters, $weed ), 0, $i * $page_h ) );
			}
			$content = "q\n" . $fill . "Q\n" . self::stroke( $cuts, $ph, false );
			if ( '' !== $line ) {
				$content .= self::text( 0.25, 0.2, self::page_line( $line, $pages, $copies, $per_page ), $ph, $page_w - 0.5 );
			}
			$pages[] = [ 'w' => $page_w, 'h' => $ph, 'trim' => null, 'content' => $content ];
		}
		return self::write_pdf( $pages, null );
	}

	/**
	 * Window decals, print and cut. Letters: filled in their color with a
	 * hair of bleed, cut around, plus one weeding box; a full-color logo is
	 * printed (its bleed is already in the picture) and cut around. Panels:
	 * the color with everything printed on it, cut once around the edge.
	 * White is bare vinyl. A decal too wide for the roll is turned a quarter
	 * turn. Copies stack down the roll.
	 *
	 * @param array $s A 'window' source().
	 */
	private static function window_pdf( array $s, ?array $image, array $job ): string {
		$m   = YeffoPrint_Window_Decals::MARGIN_IN;
		$pw  = $s['w'] + 2 * $m;
		$ph  = $s['h'] + 2 * $m;
		$rgb = static function ( string $hex ): string {
			$hex = ltrim( $hex, '#' );
			$hex = preg_match( '/^[0-9a-fA-F]{6}$/', $hex ) ? $hex : '000000';
			return implode( ' ', array_map( static function ( $c ) { return self::num( hexdec( $c ) / 255 ); }, str_split( $hex, 2 ) ) );
		};

		$art  = '';
		$cuts = [];
		if ( '' !== $s['panel'] ) {
			$r      = 0.03 * min( $s['w'], $s['h'] );
			$bleed  = self::BLEED_IN;
			$cuts[] = self::shape_path( 'rounded', $m, $m, $s['w'], $s['h'], $r );
			if ( '#FFFFFF' !== $s['panel'] ) {
				$art .= $rgb( $s['panel'] ) . " rg\n" . self::cut_ops( [ self::shape_path( 'rounded', $m - $bleed, $m - $bleed, $s['w'] + 2 * $bleed, $s['h'] + 2 * $bleed, $r + $bleed ) ], $ph ) . "f\n";
			}
		} else {
			$weed   = $m - YeffoPrint_Window_Decals::WEED_IN;
			$cuts   = array_merge( $s['paths'], $s['image_cut'] );
			$cuts[] = [ [ 'M', $weed, $weed ], [ 'L', $pw - $weed, $weed ], [ 'L', $pw - $weed, $ph - $weed ], [ 'L', $weed, $ph - $weed ], [ 'Z' ] ];
		}
		if ( $image ) {
			$art .= self::image_op( $s['box'][0], $s['box'][1], $s['box'][2], $s['box'][3], $ph );
		}
		if ( $s['paths'] ) {
			if ( '' !== $s['panel'] ) {
				$art .= $rgb( $s['hex'] ) . " rg\n" . self::cut_ops( $s['paths'], $ph ) . "f\n";
			} elseif ( '#FFFFFF' !== $s['hex'] ) {
				// Fill + a line in the same color, half of it outside the cut: 0.02" of bleed.
				$art .= $rgb( $s['hex'] ) . ' rg ' . $rgb( $s['hex'] ) . " RG 2.88 w 1 j\n" . self::cut_ops( $s['paths'], $ph ) . "B\n";
			}
		}
		$one = "q\n" . $art . "Q\n" . self::stroke( $cuts, $ph, false );
		if ( $s['mirror'] ) {
			$one = 'q -1 0 0 1 ' . self::num( $pw * 72 ) . " 0 cm\n" . $one . "Q\n";
		}

		$turn     = $pw > self::print_width() + 0.001 && $ph < $pw;
		$cell_w   = $turn ? $ph : $pw;
		$cell_h   = $turn ? $pw : $ph;
		$per_page = max( 1, (int) floor( ( self::max_page() - self::JOB_STRIP_IN + 1e-6 ) / $cell_h ) );
		$pages    = [];
		for ( $done = 0; $done < $job['copies']; $done += $per_page ) {
			$n       = min( $per_page, $job['copies'] - $done );
			$page_h  = self::JOB_STRIP_IN + $n * $cell_h;
			$content = self::text( 0.1, 0.17, self::page_line( $job['line'] . ( $s['mirror'] ? ' · inside glass, cut in reverse' : '' ), $pages, $job['copies'], $per_page ), $page_h, $cell_w - 0.2 );
			for ( $i = 0; $i < $n; $i++ ) {
				$up       = ( $page_h - self::JOB_STRIP_IN - ( $i + 1 ) * $cell_h ) * 72;
				$content .= 'q ' . ( $turn ? '0 1 -1 0 ' . self::num( $cell_w * 72 ) : '1 0 0 1 0' ) . ' ' . self::num( $up ) . " cm\n" . $one . "Q\n";
			}
			$pages[] = [ 'w' => $cell_w, 'h' => $page_h, 'trim' => null, 'content' => $content ];
		}
		return self::write_pdf( $pages, $image );
	}

	/** "line · page 2 of 3" when the copies need more than one page. */
	private static function page_line( string $line, array $pages_so_far, int $copies, int $per_page ): string {
		$total = (int) ceil( $copies / max( 1, $per_page ) );
		return $line . ( $total > 1 ? ' · page ' . ( count( $pages_so_far ) + 1 ) . ' of ' . $total : '' );
	}

	/* ---------------------------------------------------------------
	 * Content stream pieces (inches from the page's top-left).
	 * ------------------------------------------------------------- */

	private static function num( float $v ): string {
		return rtrim( rtrim( number_format( $v, 3, '.', '' ), '0' ), '.' ) ?: '0';
	}

	/** Cut lines: CutContour (round joins) or PerfCutContour (square, as label-print.js). */
	private static function stroke( array $paths, float $page_h, bool $perf ): string {
		if ( ! $paths ) {
			return '';
		}
		return 'q /GS0 gs /' . ( $perf ? 'CS1' : 'CS0' ) . ' CS 1 SCN ' . self::STROKE_PT . ( $perf ? ' w 0 J 0 j' : ' w 1 J 1 j' ) . "\n" .
			self::cut_ops( $paths, $page_h ) . "S Q\n";
	}

	/** The embedded image at (x, y) w x h, clipped to a box [x, y, w, h] if given. */
	private static function image_op( float $x, float $y, float $w, float $h, float $page_h, ?array $clip = null ): string {
		$out = 'q ';
		if ( $clip ) {
			$out .= self::num( $clip[0] * 72 ) . ' ' . self::num( ( $page_h - $clip[1] - $clip[3] ) * 72 ) . ' ' . self::num( $clip[2] * 72 ) . ' ' . self::num( $clip[3] * 72 ) . " re W n\n";
		}
		return $out . self::num( $w * 72 ) . ' 0 0 ' . self::num( $h * 72 ) . ' ' . self::num( $x * 72 ) . ' ' . self::num( ( $page_h - $y - $h ) * 72 ) . " cm /Im0 Do Q\n";
	}

	/** The whole image a quarter turn clockwise, filling the box (x, y) w x h. */
	private static function image_op_turned( float $x, float $y, float $w, float $h, float $page_h ): string {
		return 'q 0 ' . self::num( -$h * 72 ) . ' ' . self::num( $w * 72 ) . ' 0 ' . self::num( $x * 72 ) . ' ' . self::num( ( $page_h - $y ) * 72 ) . " cm /Im0 Do Q\n";
	}

	/** One line of 7 pt black Helvetica, baseline at y, cut to fit max_w inches. */
	private static function text( float $x, float $y, string $text, float $page_h, float $max_w ): string {
		$max = max( 8, (int) floor( $max_w / ( self::JOB_PT / 72 * 0.56 ) ) );
		if ( function_exists( 'mb_strlen' ) && mb_strlen( $text ) > $max ) {
			$text = mb_substr( $text, 0, $max - 3 ) . '...';
		}
		$enc = function_exists( 'iconv' ) ? @iconv( 'UTF-8', 'Windows-1252//TRANSLIT', $text ) : false; // phpcs:ignore WordPress.PHP.NoSilencedErrors.Discouraged -- unconvertible text falls back below.
		$enc = false === $enc ? preg_replace( '/[^\x20-\x7E]/', '?', $text ) : $enc;
		$enc = str_replace( [ '\\', '(', ')' ], [ '\\\\', '\\(', '\\)' ], $enc );
		return 'q 0 g BT /F1 ' . self::JOB_PT . ' Tf ' . self::num( $x * 72 ) . ' ' . self::num( ( $page_h - $y ) * 72 ) . ' Td (' . $enc . ") Tj ET Q\n";
	}

	/** A pack code as a QR code, right edge at x, top at y ('' if it can't be made). */
	private static function qr( string $code, float $right, float $y, float $page_h ): string {
		$rows = YeffoPrint_Qr_Renderer::rows( $code );
		if ( ! $rows ) {
			return '';
		}
		$m   = self::QR_IN / count( $rows );
		$ops = 'q 0 g ';
		foreach ( $rows as $r => $row ) {
			preg_match_all( '/1+/', $row, $runs, PREG_OFFSET_CAPTURE );
			foreach ( $runs[0] as $run ) {
				$ops .= self::num( ( $right - self::QR_IN + $run[1] * $m ) * 72 ) . ' ' . self::num( ( $page_h - $y - ( $r + 1 ) * $m ) * 72 ) . ' ' .
					self::num( strlen( $run[0] ) * $m * 72 ) . ' ' . self::num( $m * 72 ) . ' re ';
			}
		}
		return $ops . "f Q\n";
	}

	/**
	 * Perf lines for a grid of pieces, each line one stroke from edge to
	 * edge so nothing is cut twice (the Print runs rule). Rows can differ
	 * in height and the last ones can be short; pieces fill each row from
	 * the left.
	 *
	 * @param float $x0     Left edge.
	 * @param float $y0     Top edge.
	 * @param float $cell_w Piece width.
	 * @param array $rows   [ [ 'h' => height, 'n' => pieces in the row ], ... ].
	 */
	public static function grid_perfs( float $x0, float $y0, float $cell_w, array $rows ): array {
		$perfs = [];
		$tops  = [];
		$y     = $y0;
		foreach ( $rows as $row ) {
			$tops[] = $y;
			$y     += $row['h'];
		}
		$tops[] = $y;
		$count  = count( $rows );
		// Across: above row r, as wide as the wider of the rows it separates.
		for ( $r = 0; $r <= $count; $r++ ) {
			$n = max( $r > 0 ? $rows[ $r - 1 ]['n'] : 0, $r < $count ? $rows[ $r ]['n'] : 0 );
			if ( $n > 0 ) {
				$perfs[] = [ [ 'M', $x0, $tops[ $r ] ], [ 'L', $x0 + $n * $cell_w, $tops[ $r ] ] ];
			}
		}
		// Down: column edge c runs through every row that has a piece beside it.
		$most = 0;
		foreach ( $rows as $row ) {
			$most = max( $most, $row['n'] );
		}
		for ( $c = 0; $c <= $most; $c++ ) {
			$last = -1;
			foreach ( $rows as $r => $row ) {
				if ( $row['n'] >= max( 1, $c ) ) {
					$last = $r;
				}
			}
			if ( $last >= 0 ) {
				$perfs[] = [ [ 'M', $x0 + $c * $cell_w, $y0 ], [ 'L', $x0 + $c * $cell_w, $tops[ $last + 1 ] ] ];
			}
		}
		return $perfs;
	}

	/** Subpaths of a page $h inches tall, the page turned a quarter turn clockwise. */
	public static function turn_paths( array $paths, float $h ): array {
		foreach ( $paths as &$path ) {
			foreach ( $path as &$op ) {
				for ( $i = 1, $n = count( $op ); $i < $n; $i += 2 ) {
					[ $op[ $i ], $op[ $i + 1 ] ] = [ $h - $op[ $i + 1 ], $op[ $i ] ];
				}
			}
			unset( $op );
		}
		unset( $path );
		return $paths;
	}

	/** Subpaths moved by (dx, dy) inches. */
	public static function translate_paths( array $paths, float $dx, float $dy ): array {
		foreach ( $paths as &$path ) {
			foreach ( $path as &$op ) {
				for ( $i = 1, $n = count( $op ); $i < $n; $i += 2 ) {
					$op[ $i ]     += $dx;
					$op[ $i + 1 ] += $dy;
				}
			}
			unset( $op );
		}
		unset( $path );
		return $paths;
	}

	/**
	 * The box the cut lines actually cover, [x0, y0, x1, y1] inches, or
	 * null. Curves are sampled, so a control point that sticks out past
	 * the curve doesn't pull the box off.
	 */
	public static function paths_bounds( array $paths ): ?array {
		$x0 = INF;
		$y0 = INF;
		$x1 = -INF;
		$y1 = -INF;
		$add = static function ( float $x, float $y ) use ( &$x0, &$y0, &$x1, &$y1 ) {
			$x0 = min( $x0, $x );
			$y0 = min( $y0, $y );
			$x1 = max( $x1, $x );
			$y1 = max( $y1, $y );
		};
		foreach ( $paths as $path ) {
			$px = 0.0;
			$py = 0.0;
			foreach ( $path as $op ) {
				if ( 'M' === $op[0] || 'L' === $op[0] ) {
					$px = $op[1];
					$py = $op[2];
					$add( $px, $py );
				} elseif ( 'C' === $op[0] ) {
					for ( $s = 1; $s <= 8; $s++ ) {
						$t = $s / 8;
						$u = 1 - $t;
						$add(
							$u * $u * $u * $px + 3 * $u * $u * $t * $op[1] + 3 * $u * $t * $t * $op[3] + $t * $t * $t * $op[5],
							$u * $u * $u * $py + 3 * $u * $u * $t * $op[2] + 3 * $u * $t * $t * $op[4] + $t * $t * $t * $op[6]
						);
					}
					$px = $op[5];
					$py = $op[6];
				}
			}
		}
		return is_finite( $x0 ) ? [ $x0, $y0, $x1, $y1 ] : null;
	}

	/**
	 * Sticker sheets (direct request 2026-12-17: "when they select
	 * 8.5x11 ... create the perfcut around the stickers to make the sheet
	 * 8.5x11. Make sure stickers are centered ... any sheet").
	 *
	 * Every sheet the customer bought, stacked down the roll: each sheet
	 * is exactly the size they picked, with the stickers centered on it
	 * (the designer packs them from the top-left corner, so the art and
	 * cuts are moved by the gap the cut lines leave), and the sheet edges
	 * are a PerfCutContour box around the whole stack plus one straight
	 * line between each pair of sheets, so no edge is perf cut twice
	 * (same rule as Print runs' ship panels). Print one copy: the file
	 * already holds every sheet. Past max_page() the stack goes on to a new page.
	 * The job line sits in the top margin, outside the perf box.
	 *
	 * @param array $s     source(): file, page_w, page_h, paths, sheet_w, sheet_h, copies.
	 * @param array $image The designer's sheet JPEG (page_w x page_h).
	 */
	public static function sheets_pdf( array $s, array $image, string $line = '' ): string {
		$W      = (float) $s['sheet_w'];
		$H      = (float) $s['sheet_h'];
		$m      = self::SHEET_MARGIN_IN;
		$copies = max( 1, (int) $s['copies'] );

		// Center what's cut on the sheet.
		$bounds = self::paths_bounds( $s['paths'] );
		$dx     = $bounds ? ( $W - ( $bounds[2] - $bounds[0] ) ) / 2 - $bounds[0] : ( $W - $s['page_w'] ) / 2;
		$dy     = $bounds ? ( $H - ( $bounds[3] - $bounds[1] ) ) / 2 - $bounds[1] : ( $H - $s['page_h'] ) / 2;

		$per_page = max( 1, (int) floor( ( self::max_page() - 2 * $m + 1e-6 ) / $H ) );
		$pages    = [];
		for ( $done = 0; $done < $copies; $done += $per_page ) {
			$n      = min( $per_page, $copies - $done );
			$page_w = $W + 2 * $m;
			$page_h = $n * $H + 2 * $m;

			$art  = '';
			$cuts = [];
			for ( $i = 0; $i < $n; $i++ ) {
				$ox = $m;
				$oy = $m + $i * $H;
				// Art clipped to its sheet, so nothing prints past the perf.
				$art .= self::image_op( $ox + $dx, $oy + $dy, $s['page_w'], $s['page_h'], $page_h, [ $ox, $oy, $W, $H ] );
				$cuts = array_merge( $cuts, self::translate_paths( $s['paths'], $ox + $dx, $oy + $dy ) );
			}

			$content = $art . self::stroke( $cuts, $page_h, false ) .
				self::stroke( self::grid_perfs( $m, $m, $W, array_fill( 0, $n, [ 'h' => $H, 'n' => 1 ] ) ), $page_h, true );
			if ( '' !== $line ) {
				$content .= self::text( $m, 0.17, self::page_line( $line, $pages, $copies, $per_page ), $page_h, $W );
			}
			$pages[] = [ 'w' => $page_w, 'h' => $page_h, 'trim' => [ $m, $m, $m + $W, $page_h - $m ], 'content' => $content ];
		}
		return self::write_pdf( $pages, $image );
	}

	/**
	 * Designer stickers, phone skins and printed decals, one cell per
	 * copy (the browser's print page: the sticker plus its bleed, or its
	 * kiss-cut backing), filled into rows across the roll.
	 *
	 * Die-cut ($die): cells a gap apart and each sticker's own outline in
	 * PerfCutContour, so it pops out ("perfcut around each sticker rather
	 * than a contour cut"); nothing else is cut.
	 * Kiss-cut ('kiss'): cells touching, the sticker's outline in
	 * CutContour and the backings a PerfCutContour grid, each edge cut once.
	 * 'skin' and 'plain' (labels too big for a ship panel): cells a gap
	 * apart, CutContour only.
	 */
	public static function cells_pdf( array $s, array $image, array $job, string $mode ): string {
		$die    = 'die' === $mode;
		$perf   = 'kiss' === $mode; // A backing grid; 'plain' and 'skin' get CutContour only.
		$m      = self::SHEET_MARGIN_IN;
		$top    = $m + self::JOB_STRIP_IN;
		$cw     = (float) $s['page_w'];
		$ch     = (float) $s['page_h'];
		$gap    = $perf ? 0.0 : self::GAP_IN;
		$usable = self::print_width() - 2 * $m;
		// Wider than the roll (car decals go up to 48"): a quarter turn, so it runs down the roll.
		$turn   = $cw > $usable + 0.001 && $ch < $cw;
		if ( $turn ) {
			$s['paths']  = self::turn_paths( $s['paths'], $ch );
			[ $cw, $ch ] = [ $ch, $cw ];
		}
		$cols   = max( 1, (int) floor( ( $usable + $gap + 1e-6 ) / ( $cw + $gap ) ) );
		$copies = max( 1, (int) $job['copies'] );
		$cols   = min( $cols, $copies );
		$rows_per_page = max( 1, (int) floor( ( self::max_page() - $top - $m + $gap + 1e-6 ) / ( $ch + $gap ) ) );
		$per_page      = $cols * $rows_per_page;
		$page_w        = $cols * $cw + ( $cols - 1 ) * $gap + 2 * $m;

		$pages = [];
		for ( $done = 0; $done < $copies; $done += $per_page ) {
			$n      = min( $per_page, $copies - $done );
			$nrows  = (int) ceil( $n / $cols );
			$page_h = $top + $nrows * $ch + ( $nrows - 1 ) * $gap + $m;
			$art    = '';
			$cuts   = [];
			$rows   = [];
			for ( $i = 0; $i < $n; $i++ ) {
				$x = $m + ( $i % $cols ) * ( $cw + $gap );
				$y = $top + intdiv( $i, $cols ) * ( $ch + $gap );
				$art .= $turn ? self::image_op_turned( $x, $y, $cw, $ch, $page_h ) : self::image_op( $x, $y, $cw, $ch, $page_h, [ $x, $y, $cw, $ch ] );
				$cuts = array_merge( $cuts, self::translate_paths( $s['paths'], $x, $y ) );
			}
			for ( $r = 0; $r < $nrows; $r++ ) {
				$rows[] = [ 'h' => $ch, 'n' => min( $cols, $n - $r * $cols ) ];
			}
			$content = $art . self::stroke( $cuts, $page_h, $die ) . ( $perf ? self::stroke( self::grid_perfs( $m, $top, $cw, $rows ), $page_h, true ) : '' );
			$what     = [ 'die' => ' · die-cut (perf)', 'kiss' => ' · kiss-cut', 'skin' => ' · kiss-cut, no perf', 'plain' => ' · too big for ship panels: no perf' ];
			$content .= self::text( $m, $m + 0.12, self::page_line( $job['line'] . ' · qty ' . $copies . ( $what[ $mode ] ?? '' ), $pages, $copies, $per_page ), $page_h, $page_w - 2 * $m );
			$pages[]  = [ 'w' => $page_w, 'h' => $page_h, 'trim' => null, 'content' => $content ];
		}
		return self::write_pdf( $pages, $image );
	}

	/**
	 * Food labels, statement stickers, sticker packs and cap stickers on
	 * ship-size panels (direct request 2026-12-16, after Print runs'
	 * panels): each panel holds the order line, "1 of 3" when the order
	 * needs more, the Scan-to-pack QR code, and labels in rows below
	 * (CutContour around each). Panels sit in a grid whose lines are
	 * PerfCutContour, each drawn once, so the run tears apart into
	 * pieces that fit the 6x10 mailers. Of the panel widths that fit
	 * (3.5-5.5", one per file), the one using the least roll wins. A
	 * label too big for a panel prints at its own size with no perf
	 * (direct request 2026-12-16: "don't shrink things down to fit that
	 * packing size ... print normal size without perf").
	 *
	 * @param array $s     source(): w, h, shape, corner_in.
	 * @param array $image The label with its bleed (w + 2 bleed wide).
	 */
	public static function panels_pdf( array $s, array $image, array $job ): string {
		$m      = self::SHEET_MARGIN_IN;
		$b      = self::BLEED_IN;
		$in     = self::PANEL_INNER_IN;
		$gap    = self::GAP_IN;
		$w      = (float) $s['w'];
		$h      = (float) $s['h'];
		$usable = self::print_width() - 2 * $m;
		$copies = max( 1, (int) $job['copies'] );
		$head   = $in + self::JOB_STRIP_IN;

		// Too big for a ship panel: real size, plain rows, no perf (never shrunk).
		if ( $w > self::PANEL_MAX_W_IN - 2 * $in + 1e-6 || $h > self::PANEL_H_IN - $head - $in + 1e-6 ) {
			$cell = [
				'page_w' => $w + 2 * $b,
				'page_h' => $h + 2 * $b,
				'paths'  => [ self::shape_path( $s['shape'], $b, $b, $w, $h, $s['corner_in'] ) ],
			];
			return self::cells_pdf( $cell, $image, $job, 'plain' );
		}

		// Every count across that fits; keep the one using the least roll.
		$best = null;
		for ( $n = max( 1, (int) floor( ( $usable + 1e-6 ) / self::PANEL_MIN_W_IN ) ); $n >= 1; $n-- ) {
			$pw = min( self::PANEL_MAX_W_IN, $usable / $n );
			$ph = self::PANEL_H_IN;
			if ( $w > $pw - 2 * $in + 1e-6 || $h > $ph - $head - $in + 1e-6 ) {
				continue;
			}
			$across = max( 1, (int) floor( ( $pw - 2 * $in + $gap + 1e-6 ) / ( $w + $gap ) ) );
			$down   = max( 1, (int) floor( ( $ph - $head - $in + $gap + 1e-6 ) / ( $h + $gap ) ) );
			$fits   = $across * $down;
			$count  = (int) ceil( $copies / $fits );
			$cols   = min( $n, $count );
			$len    = 0.0;
			for ( $p = 0; $p < $count; $p += $cols ) {
				$len += self::panel_used( min( $fits, $copies - $p * $fits ), $across, $h, $head, $in, $gap );
				// Rows are as tall as their fullest panel: the first in the row.
			}
			if ( ! $best || $len < $best['len'] - 1e-6 ) {
				$best = compact( 'pw', 'ph', 'across', 'fits', 'count', 'cols', 'len' );
			}
		}

		$pw     = $best['pw'];
		$cols   = $best['cols'];
		$count  = $best['count'];
		$fits   = $best['fits'];
		$across = $best['across'];
		$page_w = $cols * $pw + 2 * $m;

		$pages = [];
		$page  = null;
		$y     = 0.0;
		$rows  = [];
		$top   = $m + self::JOB_STRIP_IN;
		$close = static function () use ( &$page, &$pages, &$rows, &$y, $m, $top, $pw ) {
			if ( ! $page ) {
				return;
			}
			$page['perfs'] = self::grid_perfs( $m, $top, $pw, $rows );
			$page['h']     = $y + $m;
			$pages[]       = $page;
			$page          = null;
		};
		for ( $p = 0; $p < $count; $p += $cols ) {
			$in_row = min( $cols, $count - $p );
			$row_h  = self::panel_used( min( $fits, $copies - $p * $fits ), $across, $h, $head, $in, $gap );
			if ( $page && $y + $row_h > self::max_page() - $m + 1e-6 ) {
				$close();
			}
			if ( ! $page ) {
				$page = [ 'items' => [], 'heads' => [] ];
				$y    = $top;
				$rows = [];
			}
			for ( $c = 0; $c < $in_row; $c++ ) {
				$k  = $p + $c;
				$px = $m + $c * $pw;
				$page['heads'][] = [ $px, $y, $k + 1 ];
				$left = min( $fits, $copies - $k * $fits );
				// Centered across the panel.
				$lx = $px + max( $in, ( $pw - ( $across * $w + ( $across - 1 ) * $gap ) ) / 2 );
				for ( $i = 0; $i < $left; $i++ ) {
					$page['items'][] = [ $lx + ( $i % $across ) * ( $w + $gap ), $y + $head + intdiv( $i, $across ) * ( $h + $gap ) ];
				}
			}
			$rows[] = [ 'h' => $row_h, 'n' => $in_row ];
			$y     += $row_h;
		}
		$close();

		$out = [];
		foreach ( $pages as $pg ) {
			$ph      = $pg['h'];
			$content = '';
			$cuts    = [];
			foreach ( $pg['items'] as $it ) {
				$content .= self::image_op( $it[0] - $b, $it[1] - $b, $w + 2 * $b, $h + 2 * $b, $ph );
				$cuts[]   = self::shape_path( $s['shape'], $it[0], $it[1], $w, $h, $s['corner_in'] );
			}
			$content .= self::stroke( $cuts, $ph, false ) . self::stroke( $pg['perfs'], $ph, true );
			foreach ( $pg['heads'] as $hd ) {
				$room = $pw - 2 * $in;
				if ( '' !== $job['code'] ) {
					$content .= self::qr( $job['code'], $hd[0] + $pw - $in, $hd[1] + $in - self::QR_RISE_IN, $ph );
					$room    -= self::QR_IN + 0.06;
				}
				$label    = $job['short'] . ( $count > 1 ? ' · ' . $hd[2] . ' of ' . $count : '' );
				$content .= self::text( $hd[0] + $in, $hd[1] + $in + 0.1, $label, $ph, $room );
			}
			$total    = count( $pages );
			$content .= self::text( $m, $m + 0.12, $job['line'] . ' · qty ' . $copies . ( $total > 1 ? ' · page ' . ( count( $out ) + 1 ) . ' of ' . $total : '' ), $ph, $page_w - 2 * $m );
			$out[] = [ 'w' => $page_w, 'h' => $ph, 'trim' => null, 'content' => $content ];
		}
		return self::write_pdf( $out, $image );
	}

	/** How tall a panel holding $n labels is: header, its rows, the inner margin. */
	private static function panel_used( int $n, int $across, float $h, float $head, float $inner, float $gap ): float {
		$rows = max( 1, (int) ceil( $n / max( 1, $across ) ) );
		return $head + $rows * $h + ( $rows - 1 ) * $gap + $inner;
	}

	/**
	 * The file: 1 catalog, 2 pages, 3 CutContour, 4 PerfCutContour,
	 * 5 overprint, 6 Helvetica, 7 the image (if any), then a page and its
	 * contents per page. The image is embedded once and placed as often
	 * as needed, so a 1,000-sticker file stays small.
	 *
	 * @param array      $pages [ [ 'w', 'h' (inches), 'trim' => [x0, y0, x1, y1] from the top-left or null, 'content' ], ... ].
	 * @param array|null $image JPEG data, w, h.
	 */
	private static function write_pdf( array $pages, ?array $image ): string {
		if ( null !== self::$files ) {
			foreach ( $pages as $page ) {
				self::$files[] = [ 'pdf' => self::pdf_bytes( [ $page ], $image ), 'length_in' => (float) $page['h'] ];
			}
			return '';
		}
		return self::pdf_bytes( $pages, $image );
	}

	/** write_pdf()'s bytes, all pages in one file. */
	private static function pdf_bytes( array $pages, ?array $image ): string {
		$objects = [
			'',
			'',
			'[/Separation /CutContour /DeviceCMYK << /FunctionType 2 /Domain [0 1] /C0 [0 0 0 0] /C1 [0 1 0 0] /N 1 >>]',
			// VersaWorks perf cuts paths in Roland's "PerfCutContour" spot color (as label-print.js).
			'[/Separation /PerfCutContour /DeviceCMYK << /FunctionType 2 /Domain [0 1] /C0 [0 0 0 0] /C1 [1 0 0 0] /N 1 >>]',
			'<< /Type /ExtGState /OP true /op true /OPM 1 >>',
			'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
		];
		$xobject = '';
		if ( $image ) {
			$objects[] = '<< /Type /XObject /Subtype /Image /Width ' . $image['w'] . ' /Height ' . $image['h'] . ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' . strlen( $image['data'] ) . " >>\nstream\n" . $image['data'] . "\nendstream";
			$xobject   = ' /XObject << /Im0 7 0 R >>';
		}
		$kids = [];
		foreach ( $pages as $page ) {
			$num    = count( $objects ) + 1;
			$kids[] = $num . ' 0 R';
			$box    = '0 0 ' . self::num( $page['w'] * 72 ) . ' ' . self::num( $page['h'] * 72 );
			$trim   = $page['trim']
				? self::num( $page['trim'][0] * 72 ) . ' ' . self::num( ( $page['h'] - $page['trim'][3] ) * 72 ) . ' ' . self::num( $page['trim'][2] * 72 ) . ' ' . self::num( ( $page['h'] - $page['trim'][1] ) * 72 )
				: $box;
			$objects[] = '<< /Type /Page /Parent 2 0 R /MediaBox [' . $box . '] /BleedBox [' . $box . '] /TrimBox [' . $trim . ']' .
				' /Resources <<' . $xobject . ' /ColorSpace << /CS0 3 0 R /CS1 4 0 R >> /ExtGState << /GS0 5 0 R >> /Font << /F1 6 0 R >> >> /Contents ' . ( $num + 1 ) . ' 0 R >>';
			$objects[] = '<< /Length ' . strlen( $page['content'] ) . " >>\nstream\n" . $page['content'] . 'endstream';
		}
		$objects[0] = '<< /Type /Catalog /Pages 2 0 R >>';
		$objects[1] = '<< /Type /Pages /Kids [' . implode( ' ', $kids ) . '] /Count ' . count( $kids ) . ' >>';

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
