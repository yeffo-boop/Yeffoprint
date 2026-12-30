<?php
/**
 * What a box with 3D prints weighs and measures. Direct request: "Can you
 * figure the weight of these 3d prints and save them for shipping
 * calculations when customers check out?"
 *
 * Every 3D print keeps the weight and closed size of each size it's sold in
 * (META, edited in Catalog › 3D Prints). A YeffoVault is built to order, so
 * YeffoPrint_Print_Vault::measure() works its weight and size out from the
 * slots instead. parcel() turns a list of prints into one box: the prints,
 * a carton that fits around them with padding, and the usual label mailer's
 * weight when labels ride along.
 *
 * Used for checkout's live rates (class-live-shipping-rates.php), the
 * numbers the Ship screen starts with, and the station's auto-bought
 * labels, so the label that's bought matches what the customer was quoted.
 * With no measured print it is always the default package from Settings ›
 * Shipping, exactly as before.
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Print_Parcel {

	/** yp_print meta: size name ('*' when sold in one size) => [ 'oz', 'l', 'w', 'h' ], ounces and inches, unpacked. */
	public const META = '_yp_print_packed';

	private const OZ_PER_GRAM = 0.035274;
	private const MM_PER_INCH = 25.4;

	/** Room for padding around the prints, in inches across the whole carton. */
	private const PADDING_IN = 1.0;

	/** Smallest carton worth using; carriers won't take a much smaller parcel. */
	private const MIN_BOX = [ 6, 4, 3 ];

	/** Corrugated board with its flaps, ounces per square inch of the carton's outside, plus the padding itself. */
	private const BOARD_OZ   = 0.0186;
	private const PADDING_OZ = 1.0;

	/** A print this thin goes in the label mailer (the labeler). */
	private const MAILER_MAX_IN = 1.25;

	public function __construct() {
		add_action( 'init', [ $this, 'register_meta' ] );
	}

	public function register_meta(): void {
		$number = [ 'type' => 'number' ];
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
					'additionalProperties' => [
						'type'                 => 'object',
						'additionalProperties' => false,
						'properties'           => [ 'oz' => $number, 'l' => $number, 'w' => $number, 'h' => $number ],
					],
				],
			],
		] );
	}

	/** Only sizes with a weight and all three measurements; half-filled rows would quote a wrong box. */
	public static function sanitize( $value ): array {
		$out = [];
		foreach ( is_array( $value ) ? $value : [] as $size => $row ) {
			$size = sanitize_text_field( (string) $size );
			$row  = is_array( $row ) ? $row : (array) $row;
			$row  = array_map( static fn( string $key ): float => is_numeric( $row[ $key ] ?? null ) ? round( (float) $row[ $key ], 2 ) : 0.0, [ 'oz' => 'oz', 'l' => 'l', 'w' => 'w', 'h' => 'h' ] );
			if ( '' !== $size && min( $row ) > 0 ) {
				$out[ $size ] = $row;
			}
		}
		return $out;
	}

	/** One print's weight and closed size, or null when it hasn't been measured. */
	public static function measure( int $print_id, string $size ): ?array {
		$vault = YeffoPrint_Print_Vault::settings( $print_id );
		$scan  = YeffoPrint_Print_Scan::settings( $print_id );
		$kit   = YeffoPrint_Print_Kit::settings( $print_id );
		if ( $vault || $scan || $kit || YeffoPrint_Print_Bins::settings( $print_id ) ) {
			$made = $kit ? YeffoPrint_Print_Kit::measure( $print_id, $size ) : ( $scan ? YeffoPrint_Print_Scan::measure( $print_id, $size ) : ( $vault ? YeffoPrint_Print_Vault::measure( $size ) : YeffoPrint_Print_Bins::measure( $size ) ) );
			if ( ! $made ) {
				return null;
			}
			return [
				'oz' => round( $made['grams'] * self::OZ_PER_GRAM, 1 ),
				'l'  => round( $made['w'] / self::MM_PER_INCH, 2 ),
				'w'  => round( $made['d'] / self::MM_PER_INCH, 2 ),
				'h'  => round( $made['h'] / self::MM_PER_INCH, 2 ),
			];
		}
		$rows = self::sanitize( get_post_meta( $print_id, self::META, true ) );
		return $rows[ '' !== $size ? $size : '*' ] ?? null;
	}

	/**
	 * One box for these prints.
	 *
	 * @param array<int, array{oz:float,l:float,w:float,h:float,qty:int}> $prints
	 * @param bool  $others  Labels or anything else rides along.
	 * @param array $mailer  The default package: { weight_oz, length_in, width_in, height_in }.
	 * @return array{weight_oz:float,length_in:float,width_in:float,height_in:float}
	 */
	public static function parcel( array $prints, bool $others, array $mailer ): array {
		if ( ! $prints ) {
			return $mailer;
		}

		$weight = 0.0;
		$volume = 0.0;
		$count  = 0;
		$block  = [ 0.0, 0.0, 0.0 ]; // longest, middle, shortest side of what goes in
		foreach ( $prints as $print ) {
			$sides = [ (float) $print['l'], (float) $print['w'], (float) $print['h'] ];
			rsort( $sides );
			$weight += $print['oz'] * $print['qty'];
			$volume += array_product( $sides ) * $print['qty'];
			$count  += $print['qty'];
			$block   = array_map( 'max', $block, $sides );
		}

		if ( $count > 1 ) {
			// Stack them, then spread the pile out once it's taller than it is wide.
			$volume  *= 1.1;
			$block[2] = max( $block[2], $volume / ( $block[0] * $block[1] ) );
			if ( $block[2] > $block[1] ) {
				$block[1] = max( $block[1], sqrt( $volume / $block[0] ) );
				$block[2] = max( self::shortest( $prints ), $volume / ( $block[0] * $block[1] ) );
			}
			if ( $block[1] > $block[0] ) {
				$block = array_fill( 0, 3, max( $block[0], $volume ** ( 1 / 3 ) ) );
			}
		}

		$mailer_sides = [ $mailer['length_in'], $mailer['width_in'] ];
		rsort( $mailer_sides );
		if ( $block[2] <= self::MAILER_MAX_IN && $block[0] <= $mailer_sides[0] - 1 && $block[1] <= $mailer_sides[1] - 1 ) {
			return array_merge( $mailer, [
				'weight_oz' => round( $weight + $mailer['weight_oz'], 1 ),
				'height_in' => max( (float) $mailer['height_in'], ceil( $block[2] * 2 ) / 2 ),
			] );
		}

		$box = array_map( static fn( float $side, int $least ): float => (float) max( $least, ceil( round( $side + self::PADDING_IN, 2 ) ) ), $block, self::MIN_BOX );
		rsort( $box );
		$board = 2 * ( $box[0] * $box[1] + $box[0] * $box[2] + $box[1] * $box[2] ) * self::BOARD_OZ;

		return [
			'weight_oz' => round( $weight + $board + self::PADDING_OZ + ( $others ? $mailer['weight_oz'] : 0 ), 1 ),
			'length_in' => $box[0],
			'width_in'  => $box[1],
			'height_in' => $box[2],
		];
	}

	/** The thickest of the prints' shortest sides: no pile is thinner. */
	private static function shortest( array $prints ): float {
		return max( array_map( static fn( array $print ): float => (float) min( $print['l'], $print['w'], $print['h'] ), $prints ) );
	}

	/**
	 * @param array<int, array{print_id:int,size:string,qty:int,made?:?array}> $rows print_id 0 = not a 3D print
	 */
	private static function from_rows( array $rows ): array {
		$prints = [];
		$others = false;
		foreach ( $rows as $row ) {
			$made = $row['made'] ?? ( $row['print_id'] ? self::measure( $row['print_id'], $row['size'] ) : null );
			if ( $made ) {
				$prints[] = $made + [ 'qty' => max( 1, $row['qty'] ) ];
			} else {
				$others = true;
			}
		}
		return self::parcel( $prints, $others, YeffoPrint_Shippo_Settings::get_default_package() );
	}

	private static function cart_rows( array $contents ): array {
		return array_map( static fn( array $item ): array => [
			'print_id' => (int) ( $item[ YeffoPrint_Cart_Item_Keys::PRINT_ID ] ?? 0 ),
			'size'     => (string) ( $item[ YeffoPrint_Cart_Item_Keys::PRINT_SIZE ] ?? '' ),
			'qty'      => (int) ( $item['quantity'] ?? 1 ),
		], array_values( $contents ) );
	}

	/** The box for a checkout shipping package's contents. */
	public static function for_cart( array $contents ): array {
		return self::from_rows( self::cart_rows( $contents ) );
	}

	/** Whether every 3D print in the cart has a weight, so a live price can stand on its own. */
	public static function cart_is_measured( array $contents ): bool {
		foreach ( self::cart_rows( $contents ) as $row ) {
			if ( $row['print_id'] && ! self::measure( $row['print_id'], $row['size'] ) ) {
				return false;
			}
		}
		return true;
	}

	/** Whether every 3D print on the order has a weight. */
	public static function order_is_measured( \WC_Order $order ): bool {
		foreach ( $order->get_items() as $item ) {
			$row = self::order_row( $item, 1 );
			if ( $row['print_id'] && ! self::measure( $row['print_id'], $row['size'] ) ) {
				return false;
			}
		}
		return true;
	}

	/** The box an order ships in, linked add-on orders included, or one of its remakes. */
	public static function for_order( \WC_Order $order, ?array $remake = null ): array {
		$rows = [];
		if ( $remake ) {
			foreach ( (array) ( $remake['items'] ?? [] ) as $made ) {
				$key  = (string) ( $made['key'] ?? '' );
				$item = 0 === strpos( $key, 'item:' ) ? $order->get_item( (int) substr( $key, 5 ) ) : null;
				$rows[] = self::order_row( $item instanceof \WC_Order_Item_Product ? $item : null, (int) ( $made['qty'] ?? 1 ) );
			}
			return self::from_rows( $rows );
		}

		foreach ( YeffoPrint_Order_Addon_Shipping::box_ids( $order ) as $id ) {
			$one = $id === $order->get_id() ? $order : wc_get_order( $id );
			foreach ( $one instanceof \WC_Order ? $one->get_items() : [] as $item ) {
				$product = $item->get_product();
				if ( ! $product || $product->needs_shipping() ) {
					$rows[] = self::order_row( $item, (int) $item->get_quantity() );
				}
			}
		}
		return self::from_rows( $rows );
	}

	private static function order_row( ?\WC_Order_Item_Product $item, int $qty ): array {
		$snapshot = $item ? json_decode( (string) $item->get_meta( '_yp_print_snapshot', true ), true ) : null;
		return [
			'print_id' => (int) ( $snapshot['id'] ?? 0 ),
			'size'     => (string) ( $snapshot['size'] ?? '' ),
			'qty'      => $qty,
			// A giveaway case isn't an item in the shop, so its line carries its own weight and size.
			'made'     => $item ? ( $item->get_meta( YeffoPrint_Giveaway_Prize::PACKED, true ) ?: null ) : null,
		];
	}
}
