<?php
/**
 * YeffoScan (Jeff, 2026-12-29: "A countertop QR code for leaving reviews, scan
 * to pay, social media follow, menu stand, wifi-access stand, custom NFC tap to
 * connect version", "Love them all!").
 *
 * A normal 3D Print (yp_print) with one extra setting, META, that says which
 * stand it is. The shape and the tap chip travel through the cart and the order
 * as the size text ("Arch stand, tap chip inside"), like a stacking bin's; what
 * the customer typed (words, links, network) is its own cart value,
 * PRINT_SCAN, frozen in the snapshot as `scan`. assets/vault/scan-stand.js
 * draws the stand for the page's preview and for the Bambu Studio file staff
 * download on the order.
 *
 * "Change the link later" prints one of our /v/ short links in place of the
 * customer's own (class-short-links.php). It is made when staff open the paid
 * order, so the preview shows a sample code of the same size.
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Print_Scan {

	/** yp_print meta: [ 'kind' => a key of KINDS, 'tap' => what a tap chip adds ]. Empty = not a YeffoScan stand. */
	public const META = '_yp_print_scan';

	/** kind => [ shape it starts in ('' = the only one it comes in), start wording: head, sub, foot, name of its link ]. */
	public const KINDS = [
		'review' => [ 'card', 'How did we do?', '', 'Scan to leave a review', 'Your review link' ],
		'pay'    => [ 'arch', 'SCAN TO', 'PAY', 'Thank you!', 'Your payment link' ],
		'follow' => [ 'round', 'FOLLOW US', '', '', 'Your profile link' ],
		'menu'   => [ '', 'MENU', '', '', 'Menu link' ],
		'wifi'   => [ 'card', 'FREE WI-FI', '', 'Scan to connect', '' ],
		'tap'    => [ '', 'TAP YOUR PHONE', '', 'to connect', 'Your link' ],
	];

	public const SHAPES = [ 'card' => 'Card', 'arch' => 'Arch', 'round' => 'Round' ];

	/** Longest wording that still prints crisp. */
	public const MOST = [ 'head' => 28, 'sub' => 20, 'foot' => 34, 'name' => 24, 'top' => 10, 'number' => 4, 'ssid' => 32, 'pass' => 63 ];

	/** Part key => [ name, hint, default filament ]. All one piece, so all one material. */
	public const PARTS = [
		'frame'  => [ 'Frame and base', '', 'Black' ],
		'front'  => [ 'Front', 'Light, so the code scans', 'White' ],
		'ink'    => [ 'Code', 'Dark, so the code scans', 'Black' ],
		'accent' => [ 'Accent', '', 'Cyan' ],
	];
	public const PIECES = [ 'frame' => 'stand', 'front' => 'stand', 'ink' => 'stand', 'accent' => 'stand' ];

	/** Smallest square of a printed code, mm: three passes of the nozzle. */
	private const SQUARE = 1.25;

	/** How much lighter the front has to be than the code (WCAG contrast). */
	public const CONTRAST = 4.0;

	/** Grams from sliced files (PrusaSlicer, three walls, 15% infill): the whole stand, by shape. tools/scan-stand-test.php checks them against the model. */
	private const GRAMS = [ 'card' => 129, 'arch' => 138, 'round' => 125, 'menu' => 311, 'tap' => 99 ];

	/** Packed size in mm: the sign lying on its base. */
	private const BOX = [ 'card' => [ 112, 142, 24 ], 'arch' => [ 116, 162, 24 ], 'round' => [ 136, 142, 24 ], 'menu' => [ 128, 128, 135 ], 'tap' => [ 124, 124, 22 ] ];

	private const NAMESPACE = 'yeffoprint-core/v1';

	public function __construct() {
		add_action( 'init', [ $this, 'register_meta' ] );
		add_action( 'init', [ $this, 'maybe_setup' ], 42 );
		add_action( 'rest_api_init', [ $this, 'register_routes' ] );
	}

	public function register_meta(): void {
		register_post_meta( 'yp_print', self::META, [
			'type'              => 'object',
			'single'            => true,
			'default'           => [],
			'sanitize_callback' => [ __CLASS__, 'sanitize' ],
			'auth_callback'     => static function (): bool {
				return current_user_can( 'edit_posts' );
			},
			'show_in_rest'      => [
				'schema' => [
					'type'                 => 'object',
					'additionalProperties' => false,
					'properties'           => [ 'kind' => [ 'type' => 'string' ], 'tap' => [ 'type' => 'number' ] ],
				],
			],
		] );
	}

	public static function sanitize( $value ): array {
		$kind = is_array( $value ) ? (string) ( $value['kind'] ?? '' ) : '';
		return isset( self::KINDS[ $kind ] ) ? [ 'kind' => $kind, 'tap' => max( 0.0, round( (float) ( $value['tap'] ?? 0 ), 2 ) ) ] : [];
	}

	/** Which stand this item is and what its chip costs, or null for any other 3D print. */
	public static function settings( int $print_id ): ?array {
		$value = self::sanitize( get_post_meta( $print_id, self::META, true ) );
		return $value ? $value : null;
	}

	/* ---------- Shape and chip ---------- */

	/** "Arch stand, tap chip inside". */
	public static function size_text( string $kind, string $shape, bool $tap, bool $code = false ): string {
		if ( 'tap' === $kind ) {
			return $code ? 'Tap puck with scan code' : 'Tap puck';
		}
		return ( 'menu' === $kind ? 'Table tower' : self::SHAPES[ $shape ] . ' stand' ) . ( $tap ? ', tap chip inside' : '' );
	}

	/** What a size text says: { shape, tap, code }, or null when this kind doesn't come that way. */
	public static function parse( string $kind, string $size ): ?array {
		foreach ( 'menu' === $kind || 'tap' === $kind ? [ $kind ] : array_keys( self::SHAPES ) as $shape ) {
			foreach ( [ false, true ] as $on ) {
				$tap = 'tap' === $kind || $on;
				if ( self::size_text( $kind, $shape, $tap, $on ) === $size && ! ( 'wifi' === $kind && $on ) ) {
					return [ 'shape' => $shape, 'tap' => $tap, 'code' => 'tap' !== $kind || $on ];
				}
			}
		}
		return null;
	}

	/** @return string|\WP_Error */
	public static function resolve_size( int $print_id, $size ) {
		$size = is_scalar( $size ) ? sanitize_text_field( (string) $size ) : '';
		if ( ! self::parse( self::settings( $print_id )['kind'] ?? '', $size ) ) {
			return new \WP_Error( 'yeffoprint_print_size_missing', __( 'Pick a shape for your stand.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}
		return $size;
	}

	/** Color choices that do nothing on this one. */
	public static function unused_parts( int $print_id, string $size ): array {
		$made = self::parse( self::settings( $print_id )['kind'] ?? '', $size );
		return $made && ! $made['code'] ? [ 'ink' ] : [];
	}

	/* ---------- What the customer typed ---------- */

	/**
	 * Their words and links, checked. The result is what the cart and the order
	 * keep: { head, sub, foot, name, icon, change, links, net, show, sides, top, number }.
	 *
	 * @param bool $draft For the preview: missing links are left out instead of refused.
	 * @return array|\WP_Error
	 */
	public static function clean( string $kind, string $size, $raw, bool $draft = false ) {
		$raw  = is_array( $raw ) ? $raw : [];
		$made = self::parse( $kind, $size );
		$no   = static fn( string $text ) => new \WP_Error( 'yeffoprint_print_scan', $text, [ 'status' => 400 ] );
		if ( ! $made ) {
			return $no( __( 'Pick a shape for your stand.', 'yeffoprint-core' ) );
		}
		$text = static fn( $value, string $key ): string => mb_substr( trim( sanitize_text_field( is_scalar( $value ) ? (string) $value : '' ) ), 0, self::MOST[ $key ] );
		$link = static function ( $value ): string {
			$value = is_scalar( $value ) ? trim( (string) $value ) : '';
			if ( '' === $value ) {
				return '';
			}
			// One of our own links, from an earlier stand, is fine too.
			$own = YeffoPrint_Short_Links::own_code( preg_match( '#^https?://#i', $value ) ? $value : 'https://' . $value );
			return '' !== $own ? home_url( '/v/' . strtoupper( $own ) ) : YeffoPrint_Short_Links::clean_target( $value );
		};

		$out = [
			'head'   => $text( $raw['head'] ?? '', 'head' ),
			'sub'    => 'pay' === $kind ? $text( $raw['sub'] ?? '', 'sub' ) : '',
			'foot'   => $text( $raw['foot'] ?? '', 'foot' ),
			'name'   => 'menu' === $kind ? '' : $text( $raw['name'] ?? '', 'name' ),
			'icon'   => 'follow' === $kind && in_array( $raw['icon'] ?? '', [ 'heart', 'star' ], true ) ? $raw['icon'] : '',
			'change' => 'wifi' !== $kind && ! empty( $raw['change'] ),
			'links'  => [],
			'net'    => [],
			'show'   => false,
			'sides'  => [],
			'top'    => '',
			'number' => '',
		];

		if ( 'wifi' === $kind ) {
			// Spaces inside a network name or password count, so only the ends of the name are trimmed.
			$plain         = static fn( $value, string $key ): string => mb_substr( preg_replace( '/[\x00-\x1F\x7F]/u', '', wp_check_invalid_utf8( is_scalar( $value ) ? (string) $value : '' ) ) ?? '', 0, self::MOST[ $key ] );
			$out['net']    = [ trim( $plain( $raw['ssid'] ?? '', 'ssid' ) ), $plain( $raw['pass'] ?? '', 'pass' ) ];
			$out['show']   = ! empty( $raw['show'] );
			if ( '' === $out['net'][0] && ! $draft ) {
				return $no( __( 'Type your Wi-Fi network’s name.', 'yeffoprint-core' ) );
			}
			if ( '' !== $out['net'][1] && strlen( $out['net'][1] ) < 8 && ! $draft ) {
				return $no( __( 'Wi-Fi passwords have at least 8 characters. Check yours, or leave it empty for an open network.', 'yeffoprint-core' ) );
			}
			return $out;
		}

		if ( 'menu' === $kind ) {
			$out['head']   = '';
			$out['foot']   = '';
			$out['top']    = $text( $raw['top'] ?? '', 'top' );
			$out['number'] = $text( $raw['number'] ?? '', 'number' );
			foreach ( array_slice( array_values( (array) ( $raw['sides'] ?? [] ) ), 0, 4 ) as $i => $side ) {
				$side  = is_array( $side ) ? $side : [];
				$typed = trim( is_scalar( $side['link'] ?? '' ) ? (string) $side['link'] : '' );
				$row   = [ 'head' => $text( $side['head'] ?? '', 'head' ), 'sub' => $text( $side['sub'] ?? '', 'sub' ), 'code' => 0 ];
				if ( $i && '' === $typed && '' === $row['head'] && '' === $row['sub'] ) {
					continue; // A side left empty repeats the ones before it.
				}
				$url = $link( $typed );
				if ( '' === $url && ! $draft && ( ! $i || '' !== $typed ) ) {
					/* translators: %d: side of the tower, 1 to 4 */
					return $no( sprintf( __( 'Type a full web address for side %d, like yourshop.com/menu.', 'yeffoprint-core' ), $i + 1 ) );
				}
				if ( '' !== $url ) {
					$at = array_search( $url, $out['links'], true );
					if ( false === $at ) {
						$out['links'][] = $url;
						$at             = count( $out['links'] ) - 1;
					}
					$row['code'] = $at;
				}
				$out['sides'][] = $row;
			}
			if ( ! $out['sides'] ) {
				$out['sides'][] = [ 'head' => '', 'sub' => '', 'code' => 0 ];
			}
		} else {
			$url = $link( $raw['link'] ?? '' );
			if ( '' !== $url ) {
				$out['links'][] = $url;
			} elseif ( ! $draft && is_scalar( $raw['link'] ?? '' ) && strlen( trim( (string) ( $raw['link'] ?? '' ) ) ) > 300 ) {
				return $no( __( 'That link is over 300 characters. Look for a shorter share link on the same page.', 'yeffoprint-core' ) );
			} elseif ( ! $draft ) {
				return $no( __( 'Type the full web address your stand should open, like yourshop.com/review.', 'yeffoprint-core' ) );
			}
		}

		$room = self::squares( $kind, $made );
		if ( ! $out['change'] && $made['code'] && ! $draft ) {
			foreach ( $out['links'] as $url ) {
				$needs = YeffoPrint_Qr_Renderer::modules( $url );
				if ( ! $needs || $needs > $room ) {
					return $no( __( 'That link is so long that its code would be too fine to print. Tick “Let me change the link later” and we’ll print a short one that opens it.', 'yeffoprint-core' ) );
				}
			}
		}
		return $out;
	}

	/** Width of the printed code in mm: FACES in scan-stand.js. */
	public static function code_mm( string $kind, array $made ): int {
		if ( 'menu' === $kind ) {
			return 54;
		}
		if ( 'tap' === $kind ) {
			return 40;
		}
		$style = 'pay' === $kind ? 'panel' : ( 'review' === $kind ? 'full' : 'plain' );
		return [ 'card' => [ 'full' => 62, 'plain' => 66, 'panel' => 56 ], 'arch' => [ 'full' => 64, 'plain' => 68, 'panel' => 60 ], 'round' => [ 'full' => 58, 'plain' => 58, 'panel' => 50 ] ][ $made['shape'] ][ $style ];
	}

	private static function squares( string $kind, array $made ): int {
		return (int) floor( self::code_mm( $kind, $made ) / self::SQUARE );
	}

	/** What a phone reads to join the network. */
	public static function wifi_text( string $name, string $password ): string {
		$safe = static fn( string $value ): string => preg_replace( '/([\\\\;,:"])/', '\\\\$1', $value );
		return '' === $password ? sprintf( 'WIFI:T:nopass;S:%s;;', $safe( $name ) ) : sprintf( 'WIFI:T:WPA;S:%s;P:%s;;', $safe( $name ), $safe( $password ) );
	}

	/** A stand the way scan-stand.js takes it. */
	private static function stand( string $kind, array $made, array $scan, array $codes, int $count = 1 ): array {
		$net = $scan['net'] && $scan['show'] ? $scan['net'] : [ '', '' ];
		return [
			'kind'   => $kind,
			'shape'  => $made['shape'],
			'tap'    => $made['tap'],
			'code'   => $made['code'],
			'head'   => $scan['head'],
			'sub'    => $scan['sub'],
			'foot'   => $scan['foot'],
			'name'   => $scan['name'],
			'icon'   => $scan['icon'],
			'net'    => $net,
			'sides'  => $scan['sides'],
			'top'    => $scan['top'],
			'number' => $scan['number'],
			'count'  => $count,
			'codes'  => $codes,
		];
	}

	/* ---------- Colors ---------- */

	private static function light( string $hex ): float {
		$sum = 0.0;
		foreach ( [ 0.2126, 0.7152, 0.0722 ] as $i => $weight ) {
			$c    = hexdec( substr( ltrim( $hex, '#' ), $i * 2, 2 ) ) / 255;
			$sum += $weight * ( $c <= 0.03928 ? $c / 12.92 : pow( ( $c + 0.055 ) / 1.055, 2.4 ) );
		}
		return $sum;
	}

	/** Phones need a dark code on a light front. 0 when it's the other way around. */
	public static function contrast( string $front, string $ink ): float {
		[ $a, $b ] = [ self::light( $front ), self::light( $ink ) ];
		return $a > $b ? ( $a + 0.05 ) / ( $b + 0.05 ) : 0.0;
	}

	/** Null when the code scans and the words show, else what to change. $picks = resolve_picks() result. */
	public static function colors_error( int $print_id, array $picks ): ?\WP_Error {
		$ids = array_column( $picks, 'filament_id', 'part' );
		$hex = static function ( string $part ) use ( $ids ): string {
			$filament = isset( $ids[ $part ] ) ? get_post( (int) $ids[ $part ] ) : null;
			return $filament ? (string) YeffoPrint_Print_Meta::filament_data( $filament )['hex'] : '';
		};
		if ( isset( $ids['ink'], $ids['front'] ) && self::contrast( $hex( 'front' ), $hex( 'ink' ) ) < self::CONTRAST ) {
			return new \WP_Error( 'yeffoprint_print_scan', __( 'Phones may not read a code in those colors. Pick a lighter Front or a darker Code.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}
		$kind = self::settings( $print_id )['kind'] ?? '';
		// Panel stands carry their words on the frame, the others on the front.
		foreach ( in_array( $kind, [ 'pay', 'menu', 'tap' ], true ) ? [ [ 'front', 'frame' ], [ 'accent', 'frame' ] ] : [ [ 'accent', 'front' ] ] as [ $words, $on ] ) {
			if ( isset( $ids[ $words ], $ids[ $on ] ) && (int) $ids[ $words ] === (int) $ids[ $on ] ) {
				/* translators: 1: a color choice, e.g. "Accent", 2: the one it sits on */
				return new \WP_Error( 'yeffoprint_print_scan', sprintf( __( '%1$s and %2$s are the same color, so part of your stand wouldn’t show. Pick another color for one of them.', 'yeffoprint-core' ), self::PARTS[ $words ][0], self::PARTS[ $on ][0] ), [ 'status' => 400 ] );
			}
		}
		return null;
	}

	/* ---------- Weight, size and price ---------- */

	/** Part key => grams, for the filament tracker (class-filament-orders.php). */
	public static function part_grams( int $print_id, string $size ): array {
		$kind = self::settings( $print_id )['kind'] ?? '';
		$made = self::parse( $kind, $size );
		if ( ! $made ) {
			return [];
		}
		if ( 'menu' === $kind ) {
			$part = [ 'front' => 20.0, 'ink' => 5.0, 'accent' => 78.0 ];
		} elseif ( 'tap' === $kind ) {
			$part = [ 'front' => $made['code'] ? 3.0 : 1.0, 'ink' => $made['code'] ? 1.0 : 0.0, 'accent' => 2.0 ];
		} else {
			$part = [ 'front' => 'pay' === $kind ? 6.0 : 15.0, 'ink' => 2.0, 'accent' => 'follow' === $kind ? 1.0 : 0.5 ];
		}
		return [ 'frame' => self::weight( $kind, $made ) - array_sum( $part ) ] + $part;
	}

	public static function weight( string $kind, array $made ): float {
		return self::GRAMS[ $made['shape'] ] + ( 'wifi' === $kind ? 3.0 : 0.0 );
	}

	/** What it weighs and measures packed, for shipping (class-print-parcel.php). @return array{grams:float,w:float,d:float,h:float}|null millimeters */
	public static function measure( int $print_id, string $size ): ?array {
		$kind = self::settings( $print_id )['kind'] ?? '';
		$made = self::parse( $kind, $size );
		if ( ! $made ) {
			return null;
		}
		[ $w, $d, $h ] = self::BOX[ $made['shape'] ];
		return [ 'grams' => self::weight( $kind, $made ), 'w' => (float) $w, 'd' => (float) $d + ( 'wifi' === $kind ? 39 : 0 ), 'h' => (float) $h ];
	}

	/** What this stand sells at, before filament charges. 0 for one that can't be ordered. */
	public static function price( int $print_id, string $size ): float {
		$settings = self::settings( $print_id );
		$made     = $settings ? self::parse( $settings['kind'], $size ) : null;
		return $made ? self::from_price( $print_id ) + ( $made['tap'] && 'tap' !== $settings['kind'] ? $settings['tap'] : 0.0 ) : 0.0;
	}

	public static function from_price( int $print_id ): float {
		return (float) get_post_meta( $print_id, YeffoPrint_Print_Meta::PRICE, true );
	}

	/* ---------- The product page ---------- */

	/** Our own thank-you link, so scanning a picture of a stand opens the shop. */
	private static function sample_code(): array {
		return YeffoPrint_Qr_Renderer::rows( YeffoPrint_Short_Links::qr_url( 'THANKS' ) );
	}

	/** Everything the page needs (assets/js/print-scan.js in the theme). */
	public static function page_payload( int $print_id, array $settings ): array {
		[ $shape, $head, $sub, $foot, $link ] = self::KINDS[ $settings['kind'] ];
		return [
			'kind'     => $settings['kind'],
			'tap'      => $settings['tap'],
			'price'    => self::from_price( $print_id ),
			'shape'    => $shape,
			'shapes'   => $shape ? self::SHAPES : [],
			'start'    => [ 'head' => $head, 'sub' => $sub, 'foot' => $foot ],
			'link'     => $link,
			'most'     => self::MOST,
			'contrast' => self::CONTRAST,
			'sample'   => self::sample_code(),
		];
	}

	public function register_routes(): void {
		register_rest_route( self::NAMESPACE, '/prints/scan-code', [
			'methods'             => \WP_REST_Server::CREATABLE,
			'callback'            => [ $this, 'preview' ],
			'permission_callback' => [ 'YeffoPrint_Rest_Security', 'guest_or_nonced_write' ],
		] );
	}

	/** The codes for the live preview, and what still has to be fixed. Nothing is stored. */
	public function preview( \WP_REST_Request $request ) {
		$kind = (string) $request->get_param( 'kind' );
		$size = (string) $request->get_param( 'size' );
		if ( ! isset( self::KINDS[ $kind ] ) || ! self::parse( $kind, $size ) ) {
			return new \WP_Error( 'yeffoprint_print_scan', __( 'Pick a shape for your stand.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}
		$raw   = $request->get_param( 'scan' );
		$scan  = self::clean( $kind, $size, $raw, true );
		$check = self::clean( $kind, $size, $raw );
		$codes = array_values( array_filter( array_map( static fn( string $text ): array => YeffoPrint_Qr_Renderer::rows( $text ), self::texts( $kind, $scan ) ) ) );
		return rest_ensure_response( [
			'codes'   => $codes ? $codes : [ self::sample_code() ],
			'sides'   => $scan['sides'],
			'problem' => is_wp_error( $check ) ? $check->get_error_message() : '',
		] );
	}

	/** What each code says, when it carries the customer's own link or network. */
	private static function texts( string $kind, array $scan ): array {
		return 'wifi' === $kind ? ( '' === $scan['net'][0] ? [] : [ self::wifi_text( ...$scan['net'] ) ] ) : $scan['links'];
	}

	/** The cart, checkout and order rows. */
	public static function rows( array $scan, string $kind ): array {
		$rows = [];
		$add  = static function ( string $label, string $value ) use ( &$rows ): void {
			if ( '' !== $value ) {
				$rows[] = [ 'label' => $label, 'value' => $value, 'url' => '' ];
			}
		};
		if ( 'menu' === $kind ) {
			foreach ( $scan['sides'] as $i => $side ) {
				/* translators: %d: side of the tower, 1 to 4 */
				$add( sprintf( __( 'Side %d', 'yeffoprint-core' ), $i + 1 ), implode( ', ', array_filter( [ $side['head'], $side['sub'], $scan['links'][ $side['code'] ] ?? '' ] ) ) );
			}
			$add( __( 'On top', 'yeffoprint-core' ), trim( $scan['top'] . ' ' . $scan['number'] ) );
		} else {
			$add( __( 'Headline', 'yeffoprint-core' ), trim( $scan['head'] . ' ' . $scan['sub'] ) );
			if ( 'wifi' === $kind ) {
				$add( __( 'Network', 'yeffoprint-core' ), $scan['net'][0] );
				$add( __( 'Password', 'yeffoprint-core' ), '' !== $scan['net'][1] ? $scan['net'][1] : __( 'None, open network', 'yeffoprint-core' ) );
				$add( __( 'Network and password on the front', 'yeffoprint-core' ), $scan['show'] ? __( 'Yes', 'yeffoprint-core' ) : __( 'No, code only', 'yeffoprint-core' ) );
			} else {
				$add( __( 'Opens', 'yeffoprint-core' ), $scan['links'][0] ?? '' );
			}
			if ( 'wifi' !== $kind || ! $scan['show'] ) {
				$add( __( 'Line below', 'yeffoprint-core' ), $scan['foot'] );
			}
			$add( 'tap' === $kind ? __( 'Name', 'yeffoprint-core' ) : __( 'Name on the base', 'yeffoprint-core' ), $scan['name'] );
			$add( __( 'Corner', 'yeffoprint-core' ), ucfirst( $scan['icon'] ) );
		}
		if ( $scan['change'] ) {
			$add( __( 'Link can change', 'yeffoprint-core' ), __( 'Yes, in My Account › QR Links', 'yeffoprint-core' ) );
		}
		return $rows;
	}

	/* ---------- The order page's print file ---------- */

	/** What the dashboard needs to build this line's Bambu Studio file (next/vault.js), or null for any other line. Staff screens only: it makes the short links. */
	public static function order_payload( \WC_Order_Item_Product $item ): ?array {
		$snapshot = json_decode( (string) $item->get_meta( '_yp_print_snapshot', true ), true );
		$scan     = is_array( $snapshot ) ? ( $snapshot['scan'] ?? null ) : null;
		$kind     = is_array( $scan ) ? (string) ( $scan['kind'] ?? '' ) : '';
		$made     = isset( self::KINDS[ $kind ] ) ? self::parse( $kind, (string) ( $snapshot['size'] ?? '' ) ) : null;
		if ( ! $made ) {
			return null;
		}

		$order   = $item->get_order();
		$paid    = $order && ( $order->get_date_paid() || $order->is_paid() );
		$texts   = self::texts( $kind, $scan );
		$tag     = $texts[0] ?? '';
		$waiting = false;
		if ( $scan['change'] ) {
			foreach ( $scan['links'] as $i => $url ) {
				// An unpaid order gets no working link: anyone could make one and never pay.
				$short       = $order ? YeffoPrint_Short_Links::for_print( $order, $url, $item->get_name(), $paid, true ) : $url;
				$waiting     = $waiting || '' === YeffoPrint_Short_Links::own_code( $short );
				$texts[ $i ] = $short;
			}
			// Android reads a tag's address with its case, so the chip gets the small-letter one.
			$tag = preg_match( '#/v/([a-z0-9]+)$#i', $texts[0] ?? '', $m ) ? home_url( '/v/' . strtoupper( $m[1] ) ) : ( $texts[0] ?? '' );
		}

		$colors = [];
		foreach ( (array) ( $snapshot['colors'] ?? [] ) as $pick ) {
			if ( ! empty( $pick['part'] ) && ! empty( $pick['filament_id'] ) ) {
				$colors[ (string) $pick['part'] ] = [
					'id'       => (int) $pick['filament_id'],
					'name'     => (string) ( $pick['name'] ?? '' ),
					'hex'      => YeffoPrint_Print_Meta::sanitize_hex( $pick['hex'] ?? '' ),
					'material' => (string) ( $pick['material'] ?? 'PLA' ),
				];
			}
		}
		return [
			'size'    => (string) $snapshot['size'],
			'stand'   => self::stand( $kind, $made, $scan, $made['code'] ? array_map( static fn( string $text ): array => YeffoPrint_Qr_Renderer::rows( $text ), $texts ) : [], max( 1, (int) $item->get_quantity() ) ),
			'opens'   => 'wifi' === $kind ? [] : $texts,
			'tag'     => $made['tap'] ? $tag : '',
			'waiting' => $waiting,
			'colors'  => $colors,
		];
	}

	/* ---------- One-time setup ---------- */

	/** The six stands, made once as drafts: Jeff sets the prices and puts them on sale in Catalog > 3D Prints. */
	public function maybe_setup(): void {
		$cap  = 'Add a tap chip and phones can touch it instead of scanning.';
		$same = "Pick the shape, the words, your name on the base and every color, and watch it change as you type. The code and the words are printed flush into the front, so nothing peels or fades.\n\nTick \"Let me change the link later\" and the same stand can open a new page any time. No reprint.";
		$make = [
			'review' => [ 'YeffoScan Review Stand', 'scan-review', 24, 'A counter stand that opens your review page. Works with Google, Yelp, Facebook or any other link.', 'A counter stand with five stars and a scan code for leaving a review', [ 'frame' => 'Black', 'ink' => 'Black', 'accent' => 'Sunflower Yellow' ] ],
			'pay'    => [ 'YeffoScan Pay Stand', 'scan-pay', 24, 'A counter stand that opens your payment page. Works with Venmo, Cash App, PayPal or any other payment link.', 'An arch shaped counter stand with a scan to pay code', [ 'frame' => 'Green', 'ink' => 'Black', 'accent' => 'Yellow' ] ],
			'follow' => [ 'YeffoScan Follow Stand', 'scan-follow', 24, 'A counter stand that opens your Instagram, TikTok or Facebook page. Add a heart or a star to the corner.', 'A round counter stand with a follow us code and a heart', [ 'frame' => 'Pink', 'ink' => 'Black', 'accent' => 'Pink' ] ],
			'menu'   => [ 'YeffoScan Table Tower', 'scan-menu', 45, 'A four-sided table stand for your menu, with the table number on top. Each side can open its own page.', 'A four-sided table stand with menu codes and a table number', [ 'frame' => 'Black', 'ink' => 'Black', 'accent' => 'Orange' ] ],
			'wifi'   => [ 'YeffoScan Wi-Fi Stand', 'scan-wifi', 24, 'A stand that puts guests on your Wi-Fi with one scan. Show the network and password on the front, or keep them in the code.', 'A counter stand with a Wi-Fi code and waves on top', [ 'frame' => 'Cyan', 'ink' => 'Black', 'accent' => 'Cyan' ] ],
			'tap'    => [ 'YeffoScan Tap to Connect', 'scan-tap', 22, 'A counter puck that opens your page when a phone touches it. A chip sits inside, with no battery and no app.', 'A round counter puck with a tap your phone mark', [ 'frame' => 'Black', 'ink' => 'Black', 'accent' => 'Cyan' ] ],
		];
		foreach ( $make as $kind => [ $title, $slug, $price, $first, $alt, $colors ] ) {
			$parts = self::PARTS;
			foreach ( $colors as $part => $color ) {
				$parts[ $part ][2] = $color;
			}
			$parts['accent'][1] = [ 'review' => 'The stars', 'pay' => 'The second line', 'follow' => 'The headline and corner', 'menu' => 'The foot, the table number and the small lines', 'wifi' => 'The headline', 'tap' => 'The ring, the waves and your name' ][ $kind ];
			$more               = [
				'menu' => "Each side has its own headline, small line and code. Leave a side empty and it repeats the others. Order several and the table numbers count up by themselves.\n\n\"Let me change the link later\" means a new menu never needs a new stand.",
				'wifi' => 'Pick the shape, the words, your name on the base and every color, and watch it change as you type. The code and the words are printed flush into the front, so nothing peels or fades.',
				'tap'  => "Works with iPhones from the XS on and with Android phones that have NFC switched on. Add a scan code to the top for everyone else.\n\nTick \"Let me change the link later\" and the same puck can open a new page any time.",
			][ $kind ] ?? $same . ' ' . $cap;
			YeffoPrint_Print_Vault::create_once( 'yeffoprint_scan_' . $kind . '_setup_done', [
				'title'       => $title,
				'slug'        => $slug,
				'status'      => 'draft',
				'price'       => $price,
				'meta'        => [ self::META => [ 'kind' => $kind, 'tap' => 5 ], YeffoPrint_Print_Meta::GROUP => 'For your business' ],
				'addons'      => false,
				'parts'       => $parts,
				'photo_alt'   => $alt,
				'description' => $first . "\n\n" . $more,
			] );
		}
	}
}
