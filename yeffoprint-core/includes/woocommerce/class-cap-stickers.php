<?php
/**
 * Label → vial-cap stickers cross-sell (direct request: "cross merchandise
 * the vial lid stickers with the peptide labels").
 *
 * A peptide label already says the compound, strength, batch, color and
 * how many vials. This turns those label rows into matching cap stickers
 * (vial-dot / vial-qr designs from class-sticker-packs.php) with nothing
 * for the customer to type:
 *  - cap size from the label size's "Fits" note (10 mL and up get 0.75",
 *    everything else 0.5"),
 *  - the short name ("BPC-157" → "BPC") and strength on a color dot in the
 *    label's background color, or a QR code to a new vial page named after
 *    the label (optionally linked to the customer's YeffoHealth Supply line),
 *  - one cap sticker per label.
 *
 * The print file is drawn here as a PNG (png(); the print PDF builder,
 * class-cut-pdf.php, reads pictures with GD, which can't open an SVG) and
 * saved as an attachment, so cap lines can be added
 * server-side from the label page, the cart drawer, the sticker page's
 * "Match a label order" picker, the email links and the YeffoHealth
 * label reorder, without a browser canvas.
 *
 * Used from: class-cart-controller.php (cart/add `caps`, cart drawer
 * offer), this class's REST routes, emails (match_url()).
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Cap_Stickers {

	private const NAMESPACE = 'yeffoprint-core/v1';

	public const MODES = [ 'dot', 'qr' ];

	/** Cap color when the label has no color pick. */
	public const DEFAULT_COLOR = '#E6007E';

	public function __construct() {
		add_action( 'rest_api_init', [ $this, 'register_routes' ] );
		add_action( 'woocommerce_email_after_order_table', [ $this, 'render_email' ], 30, 4 );
	}

	/** Customer emails that get the "Match the caps" block. */
	private const EMAIL_IDS = [ 'customer_processing_order', 'customer_shipped_order' ];

	public function render_email( $order, $sent_to_admin, $plain_text, $email = null ): void {
		if ( $sent_to_admin || ! $order instanceof \WC_Order || ! is_object( $email ) || ! in_array( $email->id ?? '', self::EMAIL_IDS, true ) ) {
			return;
		}
		echo self::email_block( $order, (bool) $plain_text ); // phpcs:ignore WordPress.Security.EscapeOutput -- built escaped.
	}

	public function register_routes(): void {
		register_rest_route( self::NAMESPACE, '/cart/add-caps', [
			'methods'             => \WP_REST_Server::CREATABLE,
			'callback'            => [ $this, 'rest_add_for_cart_item' ],
			'permission_callback' => [ 'YeffoPrint_Rest_Security', 'guest_or_nonced_write' ],
		] );
		register_rest_route( self::NAMESPACE, '/sticker-packs/label-orders', [
			'methods'             => \WP_REST_Server::READABLE,
			'callback'            => [ $this, 'rest_label_orders' ],
			'permission_callback' => '__return_true',
		] );
		register_rest_route( self::NAMESPACE, '/sticker-packs/match', [
			'methods'             => \WP_REST_Server::CREATABLE,
			'callback'            => [ $this, 'rest_add_for_order' ],
			'permission_callback' => [ 'YeffoPrint_Rest_Security', 'guest_or_nonced_write' ],
		] );
	}

	/* ------------------------------------------------------------------
	 * Reading label rows
	 * ---------------------------------------------------------------- */

	/**
	 * Cap stickers for label rows: one per row that has a compound.
	 *
	 * @param array $field_schema The template's fields (with its color choices).
	 * @param array $variants     [ { quantity, values } ] as the cart / order stores them.
	 * @return array<int, array{index:int, compound:string, strength:string, batch:string, qty:int, color:string, large:bool}>
	 */
	public static function matches( array $field_schema, array $variants, int $size_id ): array {
		if ( ! class_exists( 'YeffoPrint_Label_Svg' ) ) {
			return [];
		}
		$compound_id = YeffoPrint_Label_Svg::resolve_slot( 'compound', $field_schema );
		if ( ! $compound_id ) {
			return [];
		}
		$strength_id = YeffoPrint_Label_Svg::resolve_slot( 'strength', $field_schema );
		$batch_id    = YeffoPrint_Label_Svg::resolve_slot( 'batch', $field_schema );
		$color_id    = self::color_field( $field_schema );
		$large       = self::large_cap( $size_id );

		$out = [];
		foreach ( array_values( $variants ) as $index => $variant ) {
			$values   = (array) ( $variant['values'] ?? [] );
			$compound = trim( (string) ( $values[ $compound_id ] ?? '' ) );
			$qty      = (int) ( $variant['quantity'] ?? 0 );
			if ( '' === $compound || $qty < 1 ) {
				continue;
			}
			$out[] = [
				'index'    => $index,
				'compound' => $compound,
				'strength' => $strength_id ? trim( (string) ( $values[ $strength_id ] ?? '' ) ) : '',
				'batch'    => $batch_id ? trim( (string) ( $values[ $batch_id ] ?? '' ) ) : '',
				'qty'      => $qty,
				'color'    => self::cap_color( $color_id ? (string) ( $values[ $color_id ] ?? '' ) : '' ),
				'large'    => $large,
			];
		}
		return $out;
	}

	/** The label's background color pick (or its first color pick). */
	private static function color_field( array $field_schema ): string {
		$first = '';
		foreach ( $field_schema as $field ) {
			if ( 'color_choice' !== ( $field['type'] ?? '' ) ) {
				continue;
			}
			if ( 'background' === ( $field['target'] ?? '' ) ) {
				return (string) $field['id'];
			}
			$first = $first ? $first : (string) $field['id'];
		}
		return $first;
	}

	/** A cap color that reads with white text: the label's color, or ink for white/very light picks. */
	public static function cap_color( string $hex ): string {
		$hex = (string) sanitize_hex_color( $hex );
		if ( ! $hex ) {
			return self::DEFAULT_COLOR;
		}
		$hex = strtoupper( 4 === strlen( $hex ) ? '#' . $hex[1] . $hex[1] . $hex[2] . $hex[2] . $hex[3] . $hex[3] : $hex );
		$r   = hexdec( substr( $hex, 1, 2 ) );
		$g   = hexdec( substr( $hex, 3, 2 ) );
		$b   = hexdec( substr( $hex, 5, 2 ) );
		return ( 0.2126 * $r + 0.7152 * $g + 0.0722 * $b ) / 255 > 0.8 ? '#161B2C' : $hex;
	}

	/** 10 mL and bigger vials have 20 mm caps (0.75" sticker); 2-3 mL have 13 mm (0.5"). From the size's "Fits" note. */
	public static function large_cap( int $size_id ): bool {
		$fits = $size_id && class_exists( 'YeffoPrint_Commerce_Record_Meta' ) ? (string) get_post_meta( $size_id, YeffoPrint_Commerce_Record_Meta::FIT_NOTE, true ) : '';
		return (bool) preg_match( '/\b([1-9]\d)\s*m\s*l\b/i', $fits );
	}

	/** "BPC-157" → "BPC", "TB-500" → "TB500", "Semaglutide" → "SEMA", "NAD+" → "NAD+". At most 5 characters. */
	public static function short_name( string $compound ): string {
		$parts = preg_split( '/[\s\-_\/]+/', strtoupper( trim( $compound ) ) );
		$parts = array_values( array_filter( array_map( static function ( $p ) {
			return preg_replace( '/[^A-Z0-9+]/', '', $p );
		}, $parts ) ) );
		if ( ! $parts ) {
			return '';
		}
		$first = $parts[0];
		if ( strlen( $first ) <= 2 && isset( $parts[1] ) ) {
			return substr( $first . $parts[1], 0, 5 );
		}
		return strlen( $first ) <= 5 ? $first : substr( $first, 0, 4 );
	}

	public static function design_key( string $mode, bool $large ): string {
		return ( 'qr' === $mode ? 'vial-qr' : 'vial-dot' ) . ( $large ? '-lg' : '' );
	}

	/** One label row's name for the order: "BPC-157 10 mg". */
	public static function label_text( array $match ): string {
		return trim( $match['compound'] . ' ' . $match['strength'] );
	}

	/**
	 * What the label page's "Match the caps" card needs (templates/{id}/configurator):
	 * which fields hold the name, strength, batch and color, and the cap
	 * price inputs (size price per cap size, the sticker tiers, the extras
	 * for the default material). Null when the template has no peptide name field.
	 */
	public static function schema_payload( array $field_schema ): ?array {
		$compound = class_exists( 'YeffoPrint_Label_Svg' ) ? YeffoPrint_Label_Svg::resolve_slot( 'compound', $field_schema ) : null;
		if ( ! $compound || ! class_exists( 'YeffoPrint_Sticker_Pricing' ) ) {
			return null;
		}
		$material = self::default_material();
		$price    = static function ( bool $large ) use ( $material ): array {
			$b = YeffoPrint_Sticker_Packs::formula_breakdown( self::design_key( 'dot', $large ), 1, $material );
			return $b ? [ 'base' => (float) $b['size_base_price'], 'extra' => round( (float) $b['unit_price_before_discount'] - (float) $b['size_base_price'], 4 ) ] : [ 'base' => 0, 'extra' => 0 ];
		};
		return [
			'fields' => [
				'compound' => $compound,
				'strength' => (string) YeffoPrint_Label_Svg::resolve_slot( 'strength', $field_schema ),
				'batch'    => (string) YeffoPrint_Label_Svg::resolve_slot( 'batch', $field_schema ),
				'color'    => self::color_field( $field_schema ),
			],
			'small'   => $price( false ),
			'large'   => $price( true ),
			'tiers'   => YeffoPrint_Sticker_Pricing::get_tiers(),
			'min_qty' => YeffoPrint_Sticker_Packs::min_quantity(),
			'sample'  => class_exists( 'YeffoPrint_Short_Links' ) ? YeffoPrint_Short_Links::qr_url( 'SAMPLE' ) : '',
		];
	}

	/* ------------------------------------------------------------------
	 * Artwork
	 * ---------------------------------------------------------------- */

	/**
	 * The QR cap's white panel: a rounded square on the solid color, half
	 * its side and its corner radius in the 100-unit square. Its corners
	 * end 0.026" inside a 0.5" cut. It replaced a white circle with a
	 * 0.017" color ring, where the printer's normal cut drift showed as a
	 * lopsided ring. Same numbers in sticker-packs.js vialQr() and
	 * configurator.js capSvg().
	 */
	private const QR_PANEL   = 37;
	private const QR_PANEL_R = 18;

	/** Width of the QR code with one white module around it. */
	private const QR_SIDE = 64.771;

	/** The cap sticker as SVG, sized in inches (vector print file). */
	public static function svg( string $mode, array $match, string $qr_text = '' ): string {
		$d     = $match['large'] ? 0.75 : 0.5;
		$color = self::cap_color( (string) $match['color'] );
		$head  = '<svg xmlns="http://www.w3.org/2000/svg" width="' . $d . 'in" height="' . $d . 'in" viewBox="0 0 100 100">';

		if ( 'qr' === $mode ) {
			$qr = '' !== $qr_text && class_exists( 'YeffoPrint_Qr_Renderer' ) ? YeffoPrint_Qr_Renderer::render_svg( $qr_text, YeffoPrint_QrCodeGen_Ecc::LOW ) : '';
			if ( ! is_string( $qr ) || ! preg_match( '/viewBox="0 0 (\d+) (\d+)"/', $qr, $m ) ) {
				return '';
			}
			// Trim the quiet zone off: the white panel is the border.
			$n    = (int) $m[1];
			$qr   = preg_replace( '/viewBox="0 0 \d+ \d+"/', 'viewBox="4 4 ' . ( $n - 8 ) . ' ' . ( $n - 8 ) . '"', $qr );
			$side = self::QR_SIDE * ( $n - 8 ) / ( $n - 6 );
			$at   = round( 50 - $side / 2, 3 );
			$qr   = preg_replace( '/ width="\d+" height="\d+"/', ' x="' . $at . '" y="' . $at . '" width="' . round( $side, 3 ) . '" height="' . round( $side, 3 ) . '"', $qr, 1 );
			$qr   = str_replace( ' xmlns="http://www.w3.org/2000/svg"', '', $qr );
			return $head
				. '<circle cx="50" cy="50" r="50" fill="' . esc_attr( $color ) . '"/>'
				. '<rect x="' . ( 50 - self::QR_PANEL ) . '" y="' . ( 50 - self::QR_PANEL ) . '" width="' . 2 * self::QR_PANEL . '" height="' . 2 * self::QR_PANEL . '" rx="' . self::QR_PANEL_R . '" fill="#FFFFFF"/>'
				. $qr
				. '</svg>';
		}

		$name   = self::short_name( (string) $match['compound'] );
		$second = mb_substr( (string) $match['strength'], 0, $match['large'] ? 12 : 10 );
		$font   = "font-family=\"Geist, 'Helvetica Neue', Arial, sans-serif\"";
		$out    = $head
			. '<circle cx="50" cy="50" r="50" fill="' . esc_attr( $color ) . '"/>'
			. '<circle cx="50" cy="50" r="43" fill="none" stroke="#FFFFFF" stroke-opacity="0.45" stroke-width="2"/>'
			. self::fit_text( $name, '' !== $second ? 52 : 60, 30, 800, 74, $font );
		if ( '' !== $second ) {
			$out .= self::fit_text( $second, 74, 13, 600, 66, $font );
		}
		return $out . '</svg>';
	}

	/** Centered white text, squeezed to max_w when it would run wider (rough width: 0.62 em per character). */
	private static function fit_text( string $text, float $y, float $size, int $weight, float $max_w, string $font ): string {
		$guess = mb_strlen( $text ) * $size * 0.62;
		$fit   = $guess > $max_w ? ' textLength="' . $max_w . '" lengthAdjust="spacingAndGlyphs"' : '';
		return '<text x="50" y="' . $y . '" text-anchor="middle" ' . $font . ' font-weight="' . $weight . '" font-size="' . $size . '" fill="#FFFFFF"' . $fit . '>' . esc_html( $text ) . '</text>';
	}

	/** Side of the PNG print file: 1200 dpi at 0.5", 800 dpi at 0.75". */
	private const PNG_PX = 600;

	/**
	 * The same sticker as svg(), as PNG bytes ('' when GD or its font
	 * support is missing). Transparent outside the circle.
	 */
	public static function png( string $mode, array $match, string $qr_text = '' ): string {
		if ( ! function_exists( 'imagettftext' ) || ! function_exists( 'imagecreatetruecolor' ) ) {
			return '';
		}
		// Drawn at twice the size and scaled down, so the circles come out smooth.
		$px    = self::PNG_PX * 2;
		$unit  = $px / 100; // Same 100-unit square as svg().
		$img   = self::clear_image( $px, $px );
		$rgb   = array_map( 'hexdec', str_split( substr( self::cap_color( (string) $match['color'] ), 1 ), 2 ) );
		$color = imagecolorallocate( $img, ...$rgb );
		$white = imagecolorallocate( $img, 255, 255, 255 );
		$disc  = static function ( float $r, int $fill ) use ( $img, $px, $unit ) {
			imagefilledellipse( $img, (int) ( $px / 2 ), (int) ( $px / 2 ), (int) round( 2 * $r * $unit ), (int) round( 2 * $r * $unit ), $fill );
		};

		if ( 'qr' === $mode ) {
			$rows = '' !== $qr_text && class_exists( 'YeffoPrint_Qr_Renderer' ) ? YeffoPrint_Qr_Renderer::rows( $qr_text, YeffoPrint_QrCodeGen_Ecc::LOW ) : [];
			if ( ! $rows ) {
				return '';
			}
			$disc( 50, $color );
			$from  = ( 50 - self::QR_PANEL ) * $unit;
			$to    = $px - $from - 1;
			$round = self::QR_PANEL_R * $unit;
			imagefilledrectangle( $img, (int) ( $from + $round ), (int) $from, (int) ( $to - $round ), (int) $to, $white );
			imagefilledrectangle( $img, (int) $from, (int) ( $from + $round ), (int) $to, (int) ( $to - $round ), $white );
			foreach ( [ $from + $round, $to - $round ] as $cx ) {
				foreach ( [ $from + $round, $to - $round ] as $cy ) {
					imagefilledellipse( $img, (int) $cx, (int) $cy, (int) ( 2 * $round ), (int) ( 2 * $round ), $white );
				}
			}
			// One white module around the code, like svg().
			$cell  = self::QR_SIDE / ( count( $rows ) + 2 ) * $unit;
			$at    = $px / 2 - $cell * count( $rows ) / 2;
			$black = imagecolorallocate( $img, 0, 0, 0 );
			foreach ( $rows as $y => $row ) {
				foreach ( str_split( $row ) as $x => $on ) {
					if ( '1' === $on ) {
						imagefilledrectangle( $img, (int) round( $at + $x * $cell ), (int) round( $at + $y * $cell ), (int) round( $at + ( $x + 1 ) * $cell ) - 1, (int) round( $at + ( $y + 1 ) * $cell ) - 1, $black );
					}
				}
			}
		} else {
			$disc( 50, $color );
			// The thin ring: white at 45% over the color.
			$ring = array_map( static function ( $c ) { return (int) round( $c + ( 255 - $c ) * 0.45 ); }, $rgb );
			$disc( 44, imagecolorallocate( $img, ...$ring ) );
			$disc( 42, $color );
			$second = mb_substr( (string) $match['strength'], 0, $match['large'] ? 12 : 10 );
			$drawn  = self::png_text( $img, self::short_name( (string) $match['compound'] ), '' !== $second ? 52 : 60, 30, 'geist-800.ttf', 74, $unit )
				&& ( '' === $second || self::png_text( $img, $second, 74, 13, 'geist-600.ttf', 66, $unit ) );
			if ( ! $drawn ) {
				return '';
			}
		}

		$out = self::clear_image( self::PNG_PX, self::PNG_PX );
		imagecopyresampled( $out, $img, 0, 0, 0, 0, self::PNG_PX, self::PNG_PX, $px, $px );
		imagedestroy( $img );
		ob_start();
		imagepng( $out );
		imagedestroy( $out );
		return (string) ob_get_clean();
	}

	private static function clear_image( int $w, int $h ) {
		$img = imagecreatetruecolor( $w, $h );
		imagealphablending( $img, false );
		imagefill( $img, 0, 0, imagecolorallocatealpha( $img, 255, 255, 255, 127 ) );
		imagesavealpha( $img, true );
		return $img;
	}

	/** Centered white text on its baseline $y, squeezed to $max_w when it runs wider. All but $unit in svg() units. */
	private static function png_text( $img, string $text, float $y, float $size, string $font, float $max_w, float $unit ): bool {
		$file = YEFFOPRINT_CORE_PATH . 'assets/fonts/' . $font;
		$pt   = $size * $unit * 0.75; // GD sizes text in points at 96 per inch.
		$box  = @imagettfbbox( $pt, 0, $file, $text ); // phpcs:ignore WordPress.PHP.NoSilencedErrors.Discouraged -- a font it can't read falls back to the SVG.
		if ( ! $box ) {
			return false;
		}
		$w     = max( 1, $box[2] - $box[0] );
		$h     = (int) ceil( $size * $unit * 1.5 );
		$base  = (int) round( $size * $unit * 1.1 );
		$layer = self::clear_image( $w, $h );
		imagealphablending( $layer, true );
		imagettftext( $layer, $pt, 0, -$box[0], $base, imagecolorallocate( $layer, 255, 255, 255 ), $file, $text );
		$to = (int) min( $w, round( $max_w * $unit ) );
		imagealphablending( $img, true );
		imagecopyresampled( $img, $layer, (int) round( 50 * $unit - $to / 2 ), (int) round( $y * $unit ) - $base, 0, 0, $to, $h, $w, $h );
		imagealphablending( $img, false );
		imagedestroy( $layer );
		return true;
	}

	/** Saves the print file as a media attachment. Returns its id, or 0. */
	private static function save_art( string $data, string $name, string $ext ): int {
		$dir = wp_upload_dir();
		if ( ! empty( $dir['error'] ) || ! wp_mkdir_p( $dir['path'] ) ) {
			return 0;
		}
		$file = trailingslashit( $dir['path'] ) . wp_unique_filename( $dir['path'], sanitize_file_name( $name ) . '.' . $ext );
		if ( false === file_put_contents( $file, $data ) ) { // phpcs:ignore WordPress.WP.AlternativeFunctions.file_system_operations_file_put_contents
			return 0;
		}
		$id = wp_insert_attachment( [
			'post_mime_type' => 'png' === $ext ? 'image/png' : 'image/svg+xml',
			'post_title'     => $name,
			'post_status'    => 'inherit',
			'post_author'    => get_current_user_id(),
		], $file );
		return is_wp_error( $id ) ? 0 : (int) $id;
	}

	/* ------------------------------------------------------------------
	 * Adding to the cart
	 * ---------------------------------------------------------------- */

	/** The default cap material: the first in-stock sticker material without an extra charge. */
	public static function default_material(): int {
		if ( ! class_exists( 'YeffoPrint_Commerce_Record_Meta' ) ) {
			return 0;
		}
		$fallback = 0;
		foreach ( YeffoPrint_Commerce_Record_Meta::get_materials_for( 'sticker' ) as $post ) {
			if ( ! get_post_meta( $post->ID, YeffoPrint_Commerce_Record_Meta::IN_STOCK, true ) ) {
				continue;
			}
			if ( ! YeffoPrint_Sticker_Packs::is_specialty_material( $post->ID ) ) {
				return (int) $post->ID;
			}
			$fallback = $fallback ? $fallback : (int) $post->ID;
		}
		return $fallback;
	}

	/** What one match costs as caps (formula price for its count). */
	public static function price( array $match, string $mode, int $material_id = 0 ): float {
		$qty       = max( YeffoPrint_Sticker_Packs::min_quantity(), (int) $match['qty'] );
		$breakdown = YeffoPrint_Sticker_Packs::formula_breakdown( self::design_key( $mode, (bool) $match['large'] ), $qty, $material_id ? $material_id : self::default_material() );
		return $breakdown ? (float) $breakdown['total'] : 0.0;
	}

	/**
	 * Adds a cap sticker line for each match.
	 *
	 * @param array $supply Label row index → the customer's YeffoHealth Supply record id (QR mode only).
	 * @return array{keys: string[], count: int}|\WP_Error
	 */
	public static function add( array $matches, string $mode, int $material_id = 0, array $supply = [], array $reports = [] ) {
		$mode = in_array( $mode, self::MODES, true ) ? $mode : 'dot';
		if ( ! $matches ) {
			return new \WP_Error( 'yeffoprint_caps_nothing', __( 'These labels have no peptide name to match.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}
		$material_id = $material_id ? $material_id : self::default_material();
		if ( ! $material_id ) {
			return new \WP_Error( 'yeffoprint_caps_no_material', __( 'Cap stickers are not available right now.', 'yeffoprint-core' ), [ 'status' => 503 ] );
		}
		if ( class_exists( 'YeffoPrint_Sales_Pause' ) && YeffoPrint_Sales_Pause::is_paused() ) {
			return new \WP_Error( 'yeffoprint_sales_paused', YeffoPrint_Sales_Pause::message(), [ 'status' => 403 ] );
		}

		$keys  = [];
		$count = 0;
		foreach ( array_slice( $matches, 0, 20 ) as $match ) {
			$key   = self::design_key( $mode, (bool) $match['large'] );
			$qty   = max( YeffoPrint_Sticker_Packs::min_quantity(), (int) $match['qty'] );
			$label = self::label_text( $match );
			$code  = '';
			$qr    = '';

			if ( 'qr' === $mode ) {
				if ( ! class_exists( 'YeffoPrint_Short_Links' ) ) {
					return new \WP_Error( 'yeffoprint_caps_no_links', __( 'QR cap stickers are not available right now.', 'yeffoprint-core' ), [ 'status' => 503 ] );
				}
				$vial = [ 'name' => $label, 'batch' => (string) $match['batch'] ];
				if ( ! empty( $supply[ $match['index'] ] ) ) {
					$vial['supply'] = (string) $supply[ $match['index'] ];
				}
				$link = ! empty( $reports[ $match['index'] ] )
					? YeffoPrint_Short_Links::claim_upload( (string) $reports[ $match['index'] ], get_current_user_id(), $label, $vial )
					: YeffoPrint_Short_Links::create( get_current_user_id(), [ 'target' => '', 'label' => $label, 'vial' => $vial ] );
				if ( is_wp_error( $link ) ) {
					return $link;
				}
				$code = (string) get_post_meta( $link->ID, YeffoPrint_Short_Links::META_CODE, true );
				$qr   = YeffoPrint_Short_Links::qr_url( $code );
			}

			$png  = self::png( $mode, $match, $qr );
			$file = '' !== $png ? $png : self::svg( $mode, $match, $qr );
			$art  = '' !== $file ? self::save_art( $file, 'cap-sticker-' . sanitize_title( $label ), '' !== $png ? 'png' : 'svg' ) : 0;
			if ( ! $art ) {
				return new \WP_Error( 'yeffoprint_caps_art', __( 'Couldn’t make the cap sticker file. Please try again.', 'yeffoprint-core' ), [ 'status' => 500 ] );
			}

			$cart_key = YeffoPrint_Sticker_Packs::add_line( $key, $qty, $material_id, [
				'design'     => $key,
				'collection' => 'vial',
				'pack'       => $qty,
				'personal'   => true,
				'shop'       => '',
				'line'       => 'qr' === $mode ? '' : self::short_name( (string) $match['compound'] ),
				'handle'     => 'qr' === $mode ? '' : (string) $match['strength'],
				'details'    => '',
				'size_text'  => '',
				'color'      => self::cap_color( (string) $match['color'] ),
				'qr_url'     => $qr,
				'short_code' => $code,
				'logo_id'    => 0,
				'match'      => $label,
			], $art, $art );
			if ( is_wp_error( $cart_key ) ) {
				return $cart_key;
			}
			$keys[] = $cart_key;
			$count += $qty;
		}

		return [ 'keys' => $keys, 'count' => $count ];
	}

	/* ------------------------------------------------------------------
	 * Cart
	 * ---------------------------------------------------------------- */

	/** Matches for a label cart line (empty for anything else). */
	public static function matches_for_cart_item( array $item ): array {
		$template_id = (int) ( $item[ YeffoPrint_Cart_Item_Keys::TEMPLATE_ID ] ?? 0 );
		if ( ! $template_id || empty( $item[ YeffoPrint_Cart_Item_Keys::TOTAL_QTY ] ) || ! empty( $item[ YeffoPrint_Cart_Item_Keys::STICKER_TYPE ] ) ) {
			return [];
		}
		return self::matches(
			YeffoPrint_Field_Schema::get_with_colors( $template_id ),
			(array) ( $item[ YeffoPrint_Cart_Item_Keys::VARIANTS ] ?? [] ),
			(int) ( $item[ YeffoPrint_Cart_Item_Keys::SIZE_ID ] ?? 0 )
		);
	}

	/** True when the cart already has cap stickers (any vial-top pack line). */
	public static function cart_has_caps(): bool {
		foreach ( WC()->cart->get_cart() as $item ) {
			$pack = (array) ( $item[ YeffoPrint_Cart_Item_Keys::STICKER_PACK ] ?? [] );
			if ( $pack && 'vial' === YeffoPrint_Sticker_Packs::collection_of( (string) ( $pack['design'] ?? '' ) ) ) {
				return true;
			}
		}
		return false;
	}

	public function rest_add_for_cart_item( \WP_REST_Request $request ) {
		if ( function_exists( 'wc_load_cart' ) ) {
			wc_load_cart();
		}
		if ( ! function_exists( 'WC' ) || ! WC()->cart ) {
			return new \WP_Error( 'yeffoprint_cart_unavailable', __( 'The cart is not available right now.', 'yeffoprint-core' ), [ 'status' => 503 ] );
		}
		$item = WC()->cart->get_cart_item( (string) $request->get_param( 'key' ) );
		if ( ! $item ) {
			return new \WP_Error( 'yeffoprint_cart_item_not_found', __( 'That cart item was not found.', 'yeffoprint-core' ), [ 'status' => 404 ] );
		}
		$added = self::add( self::matches_for_cart_item( $item ), (string) $request->get_param( 'mode' ) );
		if ( is_wp_error( $added ) ) {
			return $added;
		}
		WC()->cart->calculate_totals();
		return rest_ensure_response( [
			'success'     => true,
			'added'       => $added['count'],
			'cart_count'  => WC()->cart->get_cart_contents_count(),
			'drawer_html' => YeffoPrint_Cart_Controller::drawer_html(),
		] );
	}

	/**
	 * Cart drawer "Match the caps?" (one tap adds color dots for the first
	 * label line with peptide names, while the cart has no cap stickers).
	 */
	public static function render_drawer_offer(): void {
		if ( self::cart_has_caps() ) {
			return;
		}
		foreach ( WC()->cart->get_cart() as $key => $item ) {
			$matches = self::matches_for_cart_item( $item );
			if ( ! $matches ) {
				continue;
			}
			$qty    = array_sum( wp_list_pluck( $matches, 'qty' ) );
			$total  = array_sum( array_map( static function ( $m ) {
				return self::price( $m, 'dot' );
			}, $matches ) );
			$names  = implode( ', ', array_unique( array_map( [ __CLASS__, 'label_text' ], $matches ) ) );
			$size   = $matches[0]['large'] ? __( '10 mL caps', 'yeffoprint-core' ) : __( '2 & 3 mL caps', 'yeffoprint-core' );
			$thumbs = array_slice( $matches, 0, 3 );
			?>
			<div class="yp-cap-offer" data-yp-cap-offer>
				<div class="yp-cap-offer__art" aria-hidden="true">
					<?php foreach ( $thumbs as $m ) : ?>
						<img src="<?php echo esc_attr( 'data:image/svg+xml;base64,' . base64_encode( self::svg( 'dot', array_merge( $m, [ 'large' => true ] ) ) ) ); ?>" alt="" />
					<?php endforeach; ?>
				</div>
				<div class="yp-cap-offer__body">
					<span class="yp-cap-offer__eyebrow"><?php esc_html_e( 'Match the caps?', 'yeffoprint-core' ); ?></span>
					<strong><?php echo esc_html( $names ); ?></strong>
					<span>
						<?php
						/* translators: 1: number of cap stickers, 2: cap size */
						echo esc_html( sprintf( __( '%1$d color dot stickers for %2$s, same name and color as your labels. Find each vial from above.', 'yeffoprint-core' ), $qty, $size ) );
						?>
					</span>
				</div>
				<div class="yp-cap-offer__foot">
					<span class="yp-cap-offer__math"><?php echo esc_html( wp_strip_all_tags( wc_price( $total ) ) ); ?></span>
					<button type="button" class="yp-cap-offer__add" data-yp-cap-offer-add="<?php echo esc_attr( $key ); ?>">+ <?php esc_html_e( 'Add', 'yeffoprint-core' ); ?></button>
				</div>
			</div>
			<?php
			return;
		}
	}

	/* ------------------------------------------------------------------
	 * Past orders (sticker page picker, email links)
	 * ---------------------------------------------------------------- */

	/** Every label row with a peptide name on an order, across its label lines. */
	public static function matches_for_order( \WC_Order $order ): array {
		$out = [];
		foreach ( $order->get_items() as $item ) {
			$template = json_decode( (string) $item->get_meta( '_yp_template_snapshot' ), true );
			$variants = json_decode( (string) $item->get_meta( '_yp_variants' ), true );
			if ( ! is_array( $template ) || ! is_array( $variants ) || empty( $template['field_schema'] ) ) {
				continue;
			}
			$size  = json_decode( (string) $item->get_meta( '_yp_size_snapshot' ), true );
			$found = self::matches( (array) $template['field_schema'], $variants, (int) ( $size['id'] ?? 0 ) );
			foreach ( $found as $m ) {
				$m['index'] = count( $out );
				$out[]      = $m;
			}
		}
		return $out;
	}

	/** The order a request may read: the signed-in customer's own, or any with its order key (email links). */
	private static function readable_order( \WP_REST_Request $request ): ?\WC_Order {
		$order = function_exists( 'wc_get_order' ) ? wc_get_order( absint( $request->get_param( 'order' ) ) ) : null;
		if ( ! $order instanceof \WC_Order ) {
			return null;
		}
		$user_id = get_current_user_id();
		$key     = (string) $request->get_param( 'key' );
		if ( ( $user_id && (int) $order->get_customer_id() === $user_id ) || ( '' !== $key && hash_equals( $order->get_order_key(), $key ) ) ) {
			return $order;
		}
		return null;
	}

	private static function order_summary( \WC_Order $order, array $matches ): array {
		return [
			'id'      => $order->get_id(),
			'number'  => $order->get_order_number(),
			'date'    => $order->get_date_created() ? $order->get_date_created()->date_i18n( 'M j' ) : '',
			'matches' => array_map( static function ( $m ) {
				return [
					'index' => $m['index'],
					'label' => self::label_text( $m ),
					'short' => self::short_name( $m['compound'] ),
					'strength' => $m['strength'],
					'qty'   => $m['qty'],
					'color' => $m['color'],
					'large' => $m['large'],
					'dot'   => self::price( $m, 'dot' ),
					'qr'    => self::price( $m, 'qr' ),
				];
			}, $matches ),
		];
	}

	/** Label orders with peptide names: the signed-in customer's last 10, or the one ?order=&key= names. */
	public function rest_label_orders( \WP_REST_Request $request ) {
		$out = [];
		if ( $request->get_param( 'order' ) ) {
			$order = self::readable_order( $request );
			if ( ! $order ) {
				return new \WP_Error( 'yeffoprint_order_not_found', __( 'That order wasn’t found.', 'yeffoprint-core' ), [ 'status' => 404 ] );
			}
			$matches = self::matches_for_order( $order );
			if ( $matches ) {
				$out[] = self::order_summary( $order, $matches );
			}
		} elseif ( is_user_logged_in() && function_exists( 'wc_get_orders' ) ) {
			foreach ( wc_get_orders( [ 'customer_id' => get_current_user_id(), 'limit' => 20, 'orderby' => 'date', 'order' => 'DESC' ] ) as $order ) {
				$matches = self::matches_for_order( $order );
				if ( $matches ) {
					$out[] = self::order_summary( $order, $matches );
				}
				if ( count( $out ) >= 10 ) {
					break;
				}
			}
		}
		return rest_ensure_response( [ 'orders' => $out ] );
	}

	public function rest_add_for_order( \WP_REST_Request $request ) {
		$order = self::readable_order( $request );
		if ( ! $order ) {
			return new \WP_Error( 'yeffoprint_order_not_found', __( 'That order wasn’t found.', 'yeffoprint-core' ), [ 'status' => 404 ] );
		}
		if ( YeffoPrint_Spam_Guard::over_limit( 'custom-stickers', 30, HOUR_IN_SECONDS ) ) {
			return new \WP_Error( 'yeffoprint_rate_limited', __( 'Too many requests sent recently. Please wait a few minutes and try again.', 'yeffoprint-core' ), [ 'status' => 429 ] );
		}
		$matches = self::matches_for_order( $order );
		$pick    = $request->get_param( 'indexes' );
		if ( is_array( $pick ) ) {
			$pick    = array_map( 'intval', $pick );
			$matches = array_values( array_filter( $matches, static function ( $m ) use ( $pick ) {
				return in_array( $m['index'], $pick, true );
			} ) );
		}
		$material_id = absint( $request->get_param( 'material_id' ) );
		if ( $material_id && ( 'yp_material' !== get_post_type( $material_id ) || ! get_post_meta( $material_id, YeffoPrint_Commerce_Record_Meta::IN_STOCK, true ) ) ) {
			$material_id = 0;
		}

		if ( function_exists( 'wc_load_cart' ) ) {
			wc_load_cart();
		}
		$added = self::add( $matches, (string) $request->get_param( 'mode' ), $material_id, [], array_filter( (array) $request->get_param( 'reports' ), 'is_string' ) );
		if ( is_wp_error( $added ) ) {
			return $added;
		}
		WC()->cart->calculate_totals();
		return rest_ensure_response( [
			'success'      => true,
			'added'        => $added['count'],
			'checkout_url' => wc_get_checkout_url(),
			'cart_count'   => WC()->cart->get_cart_contents_count(),
			'drawer_html'  => YeffoPrint_Cart_Controller::drawer_html(),
		] );
	}

	/** The sticker page link that opens with this order's labels ready to match (emails). */
	public static function match_url( \WC_Order $order ): string {
		return add_query_arg( [
			'collection' => 'vial',
			'match'      => $order->get_id(),
			'key'        => $order->get_order_key(),
		], home_url( '/sticker-packs/' ) );
	}

	/** Email block: shown when the order has peptide labels and no cap stickers. */
	public static function email_block( \WC_Order $order, bool $plain = false ): string {
		$matches = self::matches_for_order( $order );
		if ( ! $matches ) {
			return '';
		}
		foreach ( $order->get_items() as $item ) {
			$pack = json_decode( (string) $item->get_meta( YeffoPrint_Sticker_Packs::ITEM_META ), true );
			if ( is_array( $pack ) && 'vial' === YeffoPrint_Sticker_Packs::collection_of( (string) ( $pack['design'] ?? '' ) ) ) {
				return '';
			}
		}
		$names = implode( ', ', array_slice( array_unique( array_map( static function ( $m ) {
			return $m['compound'];
		}, $matches ) ), 0, 3 ) );
		$url   = self::match_url( $order );
		$title = __( 'Match the caps', 'yeffoprint-core' );
		/* translators: %s: peptide names */
		$text  = sprintf( __( 'Put a color dot or a QR code on top of every %s vial, in the same color as your labels. A QR opens a page with your batch, test report and vials left. Everything is filled in from this order.', 'yeffoprint-core' ), $names );
		if ( $plain ) {
			return "\n" . $title . "\n" . $text . "\n" . $url . "\n";
		}
		return '<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="margin:24px 0;border:1px dashed #C9CEDB;border-radius:12px"><tr><td style="padding:16px 18px;font-family:Arial,Helvetica,sans-serif">'
			. '<p style="margin:0 0 4px;font-size:16px;font-weight:bold;color:#161B2C">' . esc_html( $title ) . '</p>'
			. '<p style="margin:0 0 12px;font-size:14px;line-height:1.5;color:#5B6275">' . esc_html( $text ) . '</p>'
			. '<a href="' . esc_url( $url ) . '" style="display:inline-block;background:#E6007E;color:#ffffff;text-decoration:none;font-weight:bold;font-size:14px;border-radius:999px;padding:10px 20px">' . esc_html__( 'Match my caps', 'yeffoprint-core' ) . '</a>'
			. '</td></tr></table>';
	}
}
