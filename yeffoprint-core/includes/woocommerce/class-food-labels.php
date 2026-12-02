<?php
/**
 * Food & pantry labels (/food-labels/): labels for small-batch food
 * makers (jam, granola, cookies, sauces) with the product name, net
 * weight, ingredients, allergens and the maker's name and address laid
 * out for them.
 *
 * The shopper picks what they're labeling (jar, pouch or bag, box, or a
 * lid / seal sticker on its own), a label set (one label, front + back,
 * or a main label plus a lid or date seal) and a style, then fills in
 * one form. assets/js/food-labels.js draws every label of the set on a
 * canvas from those answers, shows them flat and on a 3D jar, pouch or
 * box, and on Add to cart uploads one print file per label.
 *
 * Each label of the set becomes an ordinary Custom Stickers line (same
 * anchor product, same yp_custom_order record, same production screens)
 * at its own size, priced by the custom sticker formula like any other
 * custom-size sticker (so it also counts toward the sticker bulk tiers).
 * One extra cart key (YeffoPrint_Cart_Item_Keys::FOOD_LABEL) carries the
 * food details so the cart, the order and the admin app show what's on
 * the label.
 *
 * We print what the shopper typed. The page lists what US food labels
 * usually carry and says it isn't legal advice; the shopper must tick a
 * box saying they checked their ingredients, allergens and address.
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Food_Labels {

	/**
	 * Food labels' own bulk discounts, deeper than stickers' above 250
	 * (Jeff, 2026-12-01, after comparing with Sticker Mule: we're cheaper
	 * up to ~200 labels but were far higher at 500-1,000). Counted on the
	 * same pooled sticker quantity as everything else in the cart.
	 */
	public const TIERS = [
		[ 'threshold' => 100, 'type' => 'percent', 'value' => 5 ],
		[ 'threshold' => 250, 'type' => 'percent', 'value' => 15 ],
		[ 'threshold' => 500, 'type' => 'percent', 'value' => 25 ],
		[ 'threshold' => 1000, 'type' => 'percent', 'value' => 35 ],
	];

	private const NAMESPACE = 'yeffoprint-core/v1';

	/** Order line item meta: the food details, JSON. */
	public const ITEM_META = '_yp_food_label';

	/** The labels a set can hold. Sizes in inches. */
	public const PIECES = [
		'wrap'  => [ 'name' => 'Jar wrap',      'w' => 6,    'h' => 2,    'shape' => 'rounded_square' ],
		'lid'   => [ 'name' => 'Lid sticker',   'w' => 2.5,  'h' => 2.5,  'shape' => 'circle' ],
		'all'   => [ 'name' => 'Pouch label',   'w' => 3.5,  'h' => 4.5,  'shape' => 'rounded_square' ],
		'front' => [ 'name' => 'Pouch front',   'w' => 3.5,  'h' => 4.5,  'shape' => 'rounded_square' ],
		'back'  => [ 'name' => 'Pouch back',    'w' => 3.5,  'h' => 4.5,  'shape' => 'rounded_square' ],
		'box'   => [ 'name' => 'Box label',     'w' => 4,    'h' => 2.5,  'shape' => 'rounded_square' ],
		'seal'  => [ 'name' => 'Date seal',     'w' => 1.75, 'h' => 1.75, 'shape' => 'circle' ],
	];

	/**
	 * What the shopper is labeling, and the label sets each offers.
	 * 'info' => false: a lid or seal on its own carries no ingredients or
	 * maker details (it goes alongside their main label).
	 */
	public const CONTAINERS = [
		'jar'   => [ 'name' => 'Jar',          'info' => true,  'sets' => [ 'wrap' => [ 'wrap' ], 'wrap-lid' => [ 'wrap', 'lid' ] ] ],
		'pouch' => [ 'name' => 'Pouch or bag', 'info' => true,  'sets' => [ 'all' => [ 'all' ], 'front-back' => [ 'front', 'back' ] ] ],
		'box'   => [ 'name' => 'Box',          'info' => true,  'sets' => [ 'box' => [ 'box' ], 'box-seal' => [ 'box', 'seal' ] ] ],
		'lid'   => [ 'name' => 'Lid or seal',  'info' => false, 'sets' => [ 'lid' => [ 'lid' ], 'seal' => [ 'seal' ] ] ],
	];

	/**
	 * Statement sticker: when the home kitchen statement won't fit on the
	 * label at 10-point, the page offers to print it on its own small
	 * sticker instead (Jeff, 2026-12-02). Same colors and quantity as the
	 * labels, custom sticker formula less STATEMENT_DISCOUNT_DEFAULT %
	 * (editable in the admin app's Pricing screen). It is never a product
	 * of its own: it can only come with a food label set in the same
	 * request, and leaves the cart with its labels (drop_orphan_statements()).
	 *
	 * The page picks the smallest of these sizes (inches, width x height)
	 * that holds the statement at 10-point.
	 */
	public const STATEMENT_PIECE = 'statement';

	public const STATEMENT_SIZES = [
		[ 2, 0.75 ],
		[ 2.5, 1 ],
		[ 3, 1 ],
		[ 3, 1.25 ],
		[ 3.5, 1.5 ],
		[ 4, 1.75 ],
		[ 4, 2 ],
	];

	/** Pricing rule meta: the statement sticker's discount, percent. */
	public const META_STATEMENT_DISCOUNT = '_yp_food_statement_sticker_discount';

	public const STATEMENT_DISCOUNT_DEFAULT = 20.0;

	public const STYLES = [
		'farmhouse' => 'Farmhouse',
		'trailhead' => 'Trailhead',
		'bakery'    => 'Bakery',
		'modern'    => 'Modern',
		'botanical' => 'Botanical',
		'bold'      => 'Bold',
	];

	/** The 9 major US food allergens, in the order the page shows them. */
	public const ALLERGENS = [
		'milk'      => 'Milk',
		'eggs'      => 'Eggs',
		'fish'      => 'Fish',
		'shellfish' => 'Shellfish',
		'tree_nuts' => 'Tree nuts',
		'peanuts'   => 'Peanuts',
		'wheat'     => 'Wheat',
		'soy'       => 'Soy',
		'sesame'    => 'Sesame',
	];

	/** Allergens that name the kind, e.g. TREE NUTS (PECANS, ALMONDS). */
	public const ALLERGEN_DETAILS = [ 'tree_nuts', 'fish', 'shellfish' ];

	public const UNITS = [ 'oz', 'lb', 'fl oz', 'g', 'kg', 'mL', 'L' ];

	public const MAX_INGREDIENTS = 60;

	/** Text limits, by field. */
	public const MAX = [
		'brand'     => 32,
		'product'   => 40,
		'tagline'   => 48,
		'count'     => 24,
		'ingredient' => 80,
		'sub'       => 300,
		'detail'    => 80,
		'shared'    => 140,
		'business'  => 48,
		'address'   => 120,
		'website'   => 60,
		'statement' => 400,
		'storage'   => 120,
		'batch'     => 20,
		'made'      => 20,
		'best_by'   => 20,
	];

	public function __construct() {
		add_action( 'rest_api_init', [ $this, 'register_routes' ] );
		// A statement sticker never stays in the cart without its labels.
		add_action( 'woocommerce_cart_loaded_from_session', [ $this, 'drop_orphan_statements' ], 20 );
		add_action( 'woocommerce_cart_item_removed', [ $this, 'drop_orphan_statements' ], 20, 0 );
		add_action( 'woocommerce_check_cart_items', [ $this, 'drop_orphan_statements' ], 5, 0 );
	}

	/* ------------------------------------------------------------------
	 * Statement sticker
	 * ---------------------------------------------------------------- */

	/** The statement sticker's discount off the custom sticker price, percent (0-90). */
	public static function statement_discount(): float {
		$rule_id = class_exists( 'YeffoPrint_Pricing_Rule' ) ? YeffoPrint_Pricing_Rule::get_active_rule_id() : 0;
		$value   = $rule_id ? get_post_meta( $rule_id, self::META_STATEMENT_DISCOUNT, true ) : '';
		return '' === $value ? self::STATEMENT_DISCOUNT_DEFAULT : max( 0.0, min( 90.0, (float) $value ) );
	}

	/** Saves the discount (admin app Pricing screen). */
	public static function save_statement_discount( $percent ): void {
		$rule_id = class_exists( 'YeffoPrint_Pricing_Rule' ) ? YeffoPrint_Pricing_Rule::get_active_rule_id() : 0;
		if ( $rule_id && is_numeric( $percent ) ) {
			update_post_meta( $rule_id, self::META_STATEMENT_DISCOUNT, max( 0.0, min( 90.0, round( (float) $percent, 2 ) ) ) );
		}
	}

	/** True for a cart line (or its food data) that is a statement sticker. */
	public static function is_statement( array $food ): bool {
		return self::STATEMENT_PIECE === ( $food['piece'] ?? '' );
	}

	/** The statement sticker as a piece: name, size, shape. */
	public static function statement_piece( float $w, float $h ): array {
		return [ 'name' => __( 'Statement sticker', 'yeffoprint-core' ), 'w' => $w, 'h' => $h, 'shape' => 'rounded_square' ];
	}

	/** One of STATEMENT_SIZES, or null. */
	private static function statement_size( $w, $h ): ?array {
		foreach ( self::STATEMENT_SIZES as $size ) {
			if ( abs( (float) $w - $size[0] ) < 0.001 && abs( (float) $h - $size[1] ) < 0.001 ) {
				return $size;
			}
		}
		return null;
	}

	/**
	 * Removes statement stickers whose food labels are no longer in the
	 * cart (the customer removed them), so the sticker can't be bought on
	 * its own. Keeps its quantity matched to its labels too.
	 */
	public function drop_orphan_statements( $cart = null ): void {
		$cart = $cart instanceof \WC_Cart ? $cart : ( function_exists( 'WC' ) ? WC()->cart : null );
		if ( ! $cart ) {
			return;
		}
		$groups = [];
		foreach ( $cart->get_cart_contents() as $item ) {
			$food = (array) ( $item[ YeffoPrint_Cart_Item_Keys::FOOD_LABEL ] ?? [] );
			if ( $food && ! self::is_statement( $food ) && ! empty( $food['group'] ) ) {
				$groups[ $food['group'] ] = max( $groups[ $food['group'] ] ?? 0, (int) ( $item[ YeffoPrint_Cart_Item_Keys::TOTAL_QTY ] ?? 0 ) );
			}
		}
		foreach ( $cart->get_cart_contents() as $key => $item ) {
			$food = (array) ( $item[ YeffoPrint_Cart_Item_Keys::FOOD_LABEL ] ?? [] );
			if ( ! $food || ! self::is_statement( $food ) ) {
				continue;
			}
			$group = (string) ( $food['group'] ?? '' );
			if ( '' === $group || empty( $groups[ $group ] ) ) {
				$cart->remove_cart_item( $key );
				continue;
			}
			if ( (int) ( $item[ YeffoPrint_Cart_Item_Keys::TOTAL_QTY ] ?? 0 ) !== $groups[ $group ] ) {
				$cart->cart_contents[ $key ][ YeffoPrint_Cart_Item_Keys::TOTAL_QTY ] = $groups[ $group ];
				$cart->cart_contents[ $key ]['quantity']                           = $groups[ $group ];
			}
		}
	}

	public function register_routes(): void {
		register_rest_route( self::NAMESPACE, '/food-labels/options', [
			'methods'             => \WP_REST_Server::READABLE,
			'callback'            => [ $this, 'options' ],
			'permission_callback' => '__return_true',
		] );

		register_rest_route( self::NAMESPACE, '/food-labels', [
			'methods'             => \WP_REST_Server::CREATABLE,
			'callback'            => [ $this, 'submit' ],
			'permission_callback' => [ 'YeffoPrint_Rest_Security', 'guest_or_nonced_write' ],
		] );
	}

	/* ------------------------------------------------------------------
	 * Text helpers (the page builds the same strings in food-labels.js)
	 * ---------------------------------------------------------------- */

	/**
	 * The net quantity line, US units with metric: "NET WT 9 OZ (255 g)",
	 * "NET WT 24 OZ (1 LB 8 OZ) 680 g", "NET 12 FL OZ (355 mL)".
	 */
	public static function net_text( float $amount, string $unit ): string {
		if ( $amount <= 0 || ! in_array( $unit, self::UNITS, true ) ) {
			return '';
		}
		$num = static function ( float $n ): string {
			return rtrim( rtrim( number_format( $n, 2, '.', '' ), '0' ), '.' );
		};
		$grams = static function ( float $g ) use ( $num ): string {
			return $g >= 1000 ? $num( round( $g / 1000, 2 ) ) . ' kg' : round( $g ) . ' g';
		};
		$ml = static function ( float $m ) use ( $num ): string {
			return $m >= 1000 ? $num( round( $m / 1000, 2 ) ) . ' L' : round( $m ) . ' mL';
		};
		switch ( $unit ) {
			case 'oz':
			case 'lb':
				$oz = 'lb' === $unit ? $amount * 16 : $amount;
				$g  = $oz * 28.349523125;
				if ( $oz >= 16 && $oz < 64 ) {
					$lb   = floor( $oz / 16 );
					$rest = $oz - $lb * 16;
					$both = $lb . ' LB' . ( $rest > 0 ? ' ' . $num( $rest ) . ' OZ' : '' );
					return 'NET WT ' . $num( $oz ) . ' OZ (' . $both . ') ' . $grams( $g );
				}
				if ( $oz >= 64 ) {
					return 'NET WT ' . $num( $oz / 16 ) . ' LB (' . $grams( $g ) . ')';
				}
				return 'NET WT ' . $num( $oz ) . ' OZ (' . $grams( $g ) . ')';
			case 'fl oz':
				$m = $amount * 29.5735295625;
				if ( $amount >= 16 && $amount < 128 ) {
					$pt   = floor( $amount / 16 );
					$rest = $amount - $pt * 16;
					$both = ( 0 === (int) $pt % 2 && 0.0 === (float) $rest ) ? ( $pt / 2 ) . ' QT' : $pt . ' PT' . ( $rest > 0 ? ' ' . $num( $rest ) . ' FL OZ' : '' );
					return 'NET ' . $num( $amount ) . ' FL OZ (' . $both . ') ' . $ml( $m );
				}
				return 'NET ' . $num( $amount ) . ' FL OZ (' . $ml( $m ) . ')';
			case 'g':
				return 'NET WT ' . $grams( $amount ) . ' (' . $num( round( $amount / 28.349523125, 1 ) ) . ' OZ)';
			case 'kg':
				return 'NET WT ' . $num( $amount ) . ' kg (' . $num( round( $amount * 1000 / 453.59237, 2 ) ) . ' LB)';
			case 'mL':
				return 'NET ' . $ml( $amount ) . ' (' . $num( round( $amount / 29.5735295625, 1 ) ) . ' FL OZ)';
			case 'L':
				return 'NET ' . $num( $amount ) . ' L (' . $num( round( $amount * 1000 / 29.5735295625, 1 ) ) . ' FL OZ)';
		}
		return '';
	}

	/** "Strawberries, cane sugar, fruit pectin (citrus pectin, dextrose)." */
	public static function ingredients_text( array $ingredients ): string {
		$parts = [];
		foreach ( $ingredients as $row ) {
			$name = trim( (string) ( $row['name'] ?? '' ) );
			if ( '' === $name ) {
				continue;
			}
			$sub     = trim( (string) ( $row['sub'] ?? '' ) );
			$parts[] = '' !== $sub ? $name . ' (' . $sub . ')' : $name;
		}
		return $parts ? implode( ', ', $parts ) . '.' : '';
	}

	/** "CONTAINS: TREE NUTS (PECANS, ALMONDS), MILK." or '' for none. */
	public static function contains_text( array $allergens, array $details ): string {
		$out = [];
		foreach ( self::ALLERGENS as $key => $name ) {
			if ( ! in_array( $key, $allergens, true ) ) {
				continue;
			}
			$label  = strtoupper( 'tree_nuts' === $key ? 'Tree nuts' : $name );
			$detail = trim( (string) ( $details[ $key ] ?? '' ) );
			$out[]  = '' !== $detail ? $label . ' (' . strtoupper( $detail ) . ')' : $label;
		}
		return $out ? 'CONTAINS: ' . implode( ', ', $out ) . '.' : '';
	}

	/* ------------------------------------------------------------------
	 * Readable rows (cart, checkout, order, admin)
	 * ---------------------------------------------------------------- */

	/** @return array<int, array{key: string, value: string}> */
	public static function display_rows( array $food ): array {
		if ( self::is_statement( $food ) ) {
			$piece = self::statement_piece( (float) ( $food['statement_w'] ?? 0 ), (float) ( $food['statement_h'] ?? 0 ) );
			return array_values( array_filter( [
				[
					'key'   => __( 'Food label', 'yeffoprint-core' ),
					'value' => sprintf( /* translators: 1: label name, 2: size, 3: style */ __( '%1$s, %2$s, %3$s style', 'yeffoprint-core' ), $piece['name'], self::size_text( $piece ), self::STYLES[ $food['style'] ?? '' ] ?? '' ),
				],
				[ 'key' => __( 'Product', 'yeffoprint-core' ), 'value' => trim( ( $food['brand'] ?? '' ) . ' · ' . ( $food['product'] ?? '' ), ' ·' ) ],
				[ 'key' => __( 'Home kitchen statement', 'yeffoprint-core' ), 'value' => (string) ( $food['statement'] ?? '' ) ],
				[ 'key' => __( 'Goes with', 'yeffoprint-core' ), 'value' => __( 'The food labels in this order (the statement didn’t fit on them at 10-point)', 'yeffoprint-core' ) ],
			], static function ( $row ) {
				return '' !== trim( $row['value'] );
			} ) );
		}
		$piece = self::PIECES[ $food['piece'] ?? '' ] ?? null;
		if ( ! $piece ) {
			return [];
		}
		$rows = [
			[
				'key'   => __( 'Food label', 'yeffoprint-core' ),
				'value' => sprintf( /* translators: 1: label name, 2: size, 3: style */ __( '%1$s, %2$s, %3$s style', 'yeffoprint-core' ), $piece['name'], self::size_text( $piece ), self::STYLES[ $food['style'] ?? '' ] ?? '' ),
			],
		];
		$add = static function ( string $key, $value ) use ( &$rows ): void {
			$value = trim( (string) $value );
			if ( '' !== $value ) {
				$rows[] = [ 'key' => $key, 'value' => $value ];
			}
		};
		$add( __( 'Product', 'yeffoprint-core' ), trim( ( $food['brand'] ?? '' ) . ' · ' . ( $food['product'] ?? '' ), ' ·' ) );
		$add( __( 'Net quantity', 'yeffoprint-core' ), $food['net'] ?? '' );
		$add( __( 'Ingredients', 'yeffoprint-core' ), $food['ingredients'] ?? '' );
		if ( ! empty( $food['info'] ) ) {
			$add( __( 'Allergens', 'yeffoprint-core' ), '' !== ( $food['contains'] ?? '' ) ? $food['contains'] : __( 'None listed', 'yeffoprint-core' ) );
		}
		$add( __( 'Made by', 'yeffoprint-core' ), trim( ( $food['business'] ?? '' ) . ', ' . ( $food['address'] ?? '' ), ', ' ) );
		$dates = array_filter( [
			! empty( $food['batch'] ) ? sprintf( /* translators: %s: batch */ __( 'Batch %s', 'yeffoprint-core' ), $food['batch'] ) : '',
			! empty( $food['made'] ) ? sprintf( /* translators: %s: date */ __( 'Made %s', 'yeffoprint-core' ), $food['made'] ) : '',
			! empty( $food['best_by_blank'] ) ? __( 'Best by: blank line', 'yeffoprint-core' ) : ( ! empty( $food['best_by'] ) ? sprintf( /* translators: %s: date */ __( 'Best by %s', 'yeffoprint-core' ), $food['best_by'] ) : '' ),
		] );
		$add( __( 'Dates', 'yeffoprint-core' ), implode( ' · ', $dates ) );
		if ( ! empty( $food['statement_sticker'] ) && ! empty( $food['info'] ) ) {
			$add( __( 'Home kitchen statement', 'yeffoprint-core' ), __( 'On its own statement sticker', 'yeffoprint-core' ) );
		}
		if ( ! empty( $food['nutrition_id'] ) && 'back' === ( $food['piece'] ?? '' ) ) {
			$add( __( 'Nutrition Facts', 'yeffoprint-core' ), __( 'Uploaded', 'yeffoprint-core' ) );
		}
		if ( ! empty( $food['logo_id'] ) ) {
			$add( __( 'Logo', 'yeffoprint-core' ), __( 'Uploaded', 'yeffoprint-core' ) );
		}
		if ( ! empty( $food['info'] ) ) {
			$add( __( 'Customer checked label details', 'yeffoprint-core' ), __( 'Yes', 'yeffoprint-core' ) );
		}
		return $rows;
	}

	/** Cart drawer title: "Food Label: Strawberry Jam (Jar wrap)". */
	public static function title( array $food ): string {
		$piece = self::is_statement( $food ) ? __( 'Statement sticker', 'yeffoprint-core' ) : ( self::PIECES[ $food['piece'] ?? '' ]['name'] ?? __( 'Label', 'yeffoprint-core' ) );
		$name  = trim( (string) ( $food['product'] ?? '' ) );
		/* translators: 1: product name, 2: label name */
		return '' !== $name ? sprintf( __( 'Food Label: %1$s (%2$s)', 'yeffoprint-core' ), $name, $piece ) : sprintf( __( 'Food Label (%s)', 'yeffoprint-core' ), $piece );
	}

	public static function size_text( array $piece ): string {
		return 'circle' === $piece['shape'] ? $piece['w'] . '" round' : $piece['w'] . '" × ' . $piece['h'] . '"';
	}

	/* ------------------------------------------------------------------
	 * REST
	 * ---------------------------------------------------------------- */

	public function options() {
		$materials = [];
		if ( class_exists( 'YeffoPrint_Commerce_Record_Meta' ) ) {
			foreach ( YeffoPrint_Commerce_Record_Meta::get_materials_for( 'sticker' ) as $post ) {
				$materials[] = [
					'id'       => $post->ID,
					'name'     => $post->post_title,
					'in_stock' => (bool) get_post_meta( $post->ID, YeffoPrint_Commerce_Record_Meta::IN_STOCK, true ),
					'finish'   => YeffoPrint_Commerce_Record_Meta::swatch_finish( $post ),
					'adjust'   => (float) get_post_meta( $post->ID, YeffoPrint_Commerce_Record_Meta::PRICE_ADJUSTMENT, true ),
				];
			}
		}

		$formula = null;
		if ( class_exists( 'YeffoPrint_Sticker_Pricing' ) ) {
			$formula = [
				'base'     => YeffoPrint_Sticker_Pricing::get_custom_base(),
				'rate'     => YeffoPrint_Sticker_Pricing::get_custom_rate_per_sq_in(),
				'min_area' => YeffoPrint_Sticker_Pricing::get_custom_min_area(),
				'tiers'    => self::TIERS,
				'type'     => (float) ( YeffoPrint_Sticker_Pricing::get_type_adjustments()['die_cut'] ?? 0 ),
				'shapes'   => YeffoPrint_Sticker_Pricing::get_shape_adjustments(),
				'min_qty'  => self::min_quantity(),
				'statement_discount' => self::statement_discount(),
			];
		}

		// Signed in: their own name and address, to fill "Made by".
		$maker = null;
		if ( is_user_logged_in() && class_exists( 'WC_Customer' ) ) {
			try {
				$customer = new \WC_Customer( get_current_user_id() );
				$city     = trim( $customer->get_billing_city() . ', ' . $customer->get_billing_state() . ' ' . $customer->get_billing_postcode(), ', ' );
				$maker    = [
					'business' => (string) $customer->get_billing_company(),
					'address'  => trim( $customer->get_billing_address_1() . ( '' !== $city ? ', ' . $city : '' ), ', ' ),
				];
			} catch ( \Exception $e ) {
				$maker = null;
			}
		}

		$pieces = [];
		foreach ( self::PIECES as $key => $piece ) {
			$pieces[ $key ] = $piece + [ 'key' => $key ];
		}

		return rest_ensure_response( [
			'pieces'     => $pieces,
			'containers' => self::CONTAINERS,
			'styles'     => self::STYLES,
			'allergens'  => self::ALLERGENS,
			'units'      => self::UNITS,
			'max'        => self::MAX,
			'statement_sizes' => self::STATEMENT_SIZES,
			'materials'  => $materials,
			'formula'    => $formula,
			'maker'      => $maker,
			'signed_in'  => is_user_logged_in(),
			'paused'     => class_exists( 'YeffoPrint_Sales_Pause' ) && YeffoPrint_Sales_Pause::is_paused(),
		] );
	}

	public static function min_quantity(): int {
		return class_exists( 'YeffoPrint_Sticker_Pricing' ) ? max( 1, YeffoPrint_Sticker_Pricing::get_min_quantity() ) : 10;
	}

	private static function text( \WP_REST_Request $request, string $field, string $max_key = '' ): string {
		$max = self::MAX[ $max_key ? $max_key : $field ] ?? 60;
		return mb_substr( trim( sanitize_text_field( (string) $request->get_param( $field ) ) ), 0, $max );
	}

	private static function error( string $code, string $message, int $status = 400 ): \WP_Error {
		return new \WP_Error( 'yeffoprint_food_' . $code, $message, [ 'status' => $status ] );
	}

	public function submit( \WP_REST_Request $request ) {
		if ( ! function_exists( 'WC' ) ) {
			return self::error( 'cart_unavailable', __( 'The cart is not available right now.', 'yeffoprint-core' ), 503 );
		}
		if ( class_exists( 'YeffoPrint_Sales_Pause' ) && YeffoPrint_Sales_Pause::is_paused() ) {
			return new \WP_Error( 'yeffoprint_sales_paused', YeffoPrint_Sales_Pause::message(), [ 'status' => 403 ] );
		}
		// Same limit as the Sticker Designer: each label makes a request record.
		if ( YeffoPrint_Spam_Guard::over_limit( 'custom-stickers', 30, HOUR_IN_SECONDS ) ) {
			YeffoPrint_Spam_Guard::record( 'custom-stickers', 'Too many requests from one connection', '' );
			return self::error( 'rate_limited', __( 'Too many requests sent recently. Please wait a few minutes and try again.', 'yeffoprint-core' ), 429 );
		}

		$container_key = sanitize_key( (string) $request->get_param( 'container' ) );
		$container     = self::CONTAINERS[ $container_key ] ?? null;
		if ( ! $container ) {
			return self::error( 'container', __( 'Please choose what you’re labeling.', 'yeffoprint-core' ) );
		}
		$set_key = sanitize_key( (string) $request->get_param( 'set' ) );
		$set     = $container['sets'][ $set_key ] ?? null;
		if ( ! $set ) {
			return self::error( 'set', __( 'Please choose a label set.', 'yeffoprint-core' ) );
		}
		$style = sanitize_key( (string) $request->get_param( 'style' ) );
		if ( ! isset( self::STYLES[ $style ] ) ) {
			return self::error( 'style', __( 'Please pick a style.', 'yeffoprint-core' ) );
		}

		$info    = ! empty( $container['info'] );
		$product = self::text( $request, 'product' );
		if ( '' === $product ) {
			return self::error( 'product', __( 'Please add the product name.', 'yeffoprint-core' ) );
		}

		$amount = (float) $request->get_param( 'net_amount' );
		$unit   = (string) $request->get_param( 'net_unit' );
		$net    = self::net_text( $amount, $unit );
		if ( $info && '' === $net ) {
			return self::error( 'net', __( 'Please add the net weight or volume.', 'yeffoprint-core' ) );
		}

		$ingredients = [];
		foreach ( array_slice( (array) $request->get_param( 'ingredients' ), 0, self::MAX_INGREDIENTS ) as $row ) {
			$row  = (array) $row;
			$name = mb_substr( trim( sanitize_text_field( (string) ( $row['name'] ?? '' ) ) ), 0, self::MAX['ingredient'] );
			if ( '' !== $name ) {
				$ingredients[] = [ 'name' => $name, 'sub' => mb_substr( trim( sanitize_text_field( (string) ( $row['sub'] ?? '' ) ) ), 0, self::MAX['sub'] ) ];
			}
		}
		if ( $info && ! $ingredients ) {
			return self::error( 'ingredients', __( 'Please add your ingredients.', 'yeffoprint-core' ) );
		}

		$allergens = array_values( array_intersect( array_keys( self::ALLERGENS ), array_map( 'sanitize_key', (array) $request->get_param( 'allergens' ) ) ) );
		$details   = [];
		$raw       = (array) $request->get_param( 'allergen_details' );
		foreach ( self::ALLERGEN_DETAILS as $key ) {
			if ( in_array( $key, $allergens, true ) ) {
				$details[ $key ] = mb_substr( trim( sanitize_text_field( (string) ( $raw[ $key ] ?? '' ) ) ), 0, self::MAX['detail'] );
			}
		}

		$business = self::text( $request, 'business' );
		$address  = self::text( $request, 'address' );
		if ( $info && ( '' === $business || '' === $address ) ) {
			return self::error( 'maker', __( 'Please add your business name and address (city, state and ZIP at least).', 'yeffoprint-core' ) );
		}

		if ( $info && ! rest_sanitize_boolean( $request->get_param( 'confirm' ) ) ) {
			return self::error( 'confirm', __( 'Please tick the box to say you checked your ingredients, allergens and address.', 'yeffoprint-core' ) );
		}

		$quantity = absint( $request->get_param( 'quantity' ) );
		if ( $quantity < self::min_quantity() || $quantity > 10000 ) {
			/* translators: %d: minimum labels */
			return self::error( 'quantity', sprintf( __( 'Label orders start at %d labels.', 'yeffoprint-core' ), self::min_quantity() ) );
		}

		$material_id = absint( $request->get_param( 'material_id' ) );
		$material    = $material_id ? get_post( $material_id ) : null;
		if ( ! $material || 'yp_material' !== $material->post_type || 'publish' !== $material->post_status ) {
			return new \WP_Error( 'yeffoprint_invalid_material', __( 'Please choose a valid material.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}
		if ( ! (bool) get_post_meta( $material_id, YeffoPrint_Commerce_Record_Meta::IN_STOCK, true ) ) {
			return new \WP_Error( 'yeffoprint_material_out_of_stock', __( 'That material is currently out of stock. Please choose a different one.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}

		$attachment = static function ( $id ): int {
			$id = absint( $id );
			return $id && 'attachment' === get_post_type( $id ) ? $id : 0;
		};

		// One print file (and preview) per label in the set, in the set's order.
		$files = [];
		foreach ( (array) $request->get_param( 'pieces' ) as $row ) {
			$row = (array) $row;
			$key = sanitize_key( (string) ( $row['piece'] ?? '' ) );
			if ( in_array( $key, $set, true ) ) {
				$files[ $key ] = [ 'print' => absint( $row['print_id'] ?? 0 ), 'preview' => absint( $row['preview_id'] ?? 0 ) ];
			}
		}
		foreach ( $set as $key ) {
			if ( empty( $files[ $key ]['print'] ) || ! wp_attachment_is_image( $files[ $key ]['print'] ) ) {
				return self::error( 'artwork', __( 'Couldn’t create your label files. Please try again.', 'yeffoprint-core' ) );
			}
		}

		// Statement sticker: only with a label set that carries the details
		// and a statement, at one of the set sizes, never on its own.
		$statement_size  = null;
		$statement_files = null;
		$sticker         = $request->get_param( 'statement_sticker' );
		if ( is_array( $sticker ) && $sticker ) {
			$statement_size = self::statement_size( $sticker['w'] ?? 0, $sticker['h'] ?? 0 );
			if ( ! $info || '' === self::text( $request, 'statement' ) || ! $statement_size ) {
				return self::error( 'statement_sticker', __( 'The statement sticker is only for a home kitchen statement that doesn’t fit on your label. Please refresh the page and try again.', 'yeffoprint-core' ) );
			}
			$statement_files = [ 'print' => absint( $sticker['print_id'] ?? 0 ), 'preview' => absint( $sticker['preview_id'] ?? 0 ) ];
			if ( ! $statement_files['print'] || ! wp_attachment_is_image( $statement_files['print'] ) ) {
				return self::error( 'artwork', __( 'Couldn’t create your label files. Please try again.', 'yeffoprint-core' ) );
			}
		}

		$food = [
			'container'     => $container_key,
			'set'           => $set_key,
			'style'         => $style,
			'info'          => $info,
			'brand'         => self::text( $request, 'brand' ),
			'product'       => $product,
			'tagline'       => self::text( $request, 'tagline' ),
			'count'         => self::text( $request, 'count' ),
			'net'           => $net,
			'ingredients'   => self::ingredients_text( $ingredients ),
			'ingredient_list' => $ingredients,
			'allergens'     => $allergens,
			'allergen_details' => $details,
			'contains'      => self::contains_text( $allergens, $details ),
			'shared'        => self::text( $request, 'shared' ),
			'business'      => $business,
			'address'       => $address,
			'website'       => self::text( $request, 'website' ),
			'qr_url'        => class_exists( 'YeffoPrint_Sticker_Packs' ) ? YeffoPrint_Sticker_Packs::clean_url( (string) $request->get_param( 'qr_url' ) ) : '',
			'statement'     => self::text( $request, 'statement' ),
			'storage'       => self::text( $request, 'storage' ),
			'batch'         => self::text( $request, 'batch' ),
			'made'          => self::text( $request, 'made' ),
			'best_by'       => self::text( $request, 'best_by' ),
			'best_by_blank' => rest_sanitize_boolean( $request->get_param( 'best_by_blank' ) ),
			'nutrition_id'  => $attachment( $request->get_param( 'nutrition_id' ) ),
			'logo_id'       => $attachment( $request->get_param( 'logo_id' ) ),
			'group'         => wp_generate_password( 10, false ),
			'statement_sticker' => (bool) $statement_size,
		];
		if ( ! $info ) {
			$food['net'] = '' !== $net ? $net : '';
		}
		$proof = rest_sanitize_boolean( $request->get_param( 'proof' ) );

		if ( function_exists( 'wc_load_cart' ) ) {
			wc_load_cart();
		}
		if ( WC()->cart ) {
			WC()->cart->get_cart(); // Load the saved cart first, or the add is lost.
		}

		$added = [];
		foreach ( $set as $key ) {
			$line = self::add_line( $key, $quantity, $material_id, $food + [ 'piece' => $key ], $files[ $key ]['print'], $files[ $key ]['preview'] ?: $files[ $key ]['print'], $proof );
			if ( is_wp_error( $line ) ) {
				// Take back what this set already added, so the cart never holds half a set.
				foreach ( $added as $cart_key ) {
					WC()->cart->remove_cart_item( $cart_key );
				}
				return $line;
			}
			$added[] = $line;
		}

		if ( $statement_size ) {
			$line = self::add_line( self::STATEMENT_PIECE, $quantity, $material_id, $food + [ 'piece' => self::STATEMENT_PIECE, 'statement_w' => $statement_size[0], 'statement_h' => $statement_size[1] ], $statement_files['print'], $statement_files['preview'] ?: $statement_files['print'], $proof );
			if ( is_wp_error( $line ) ) {
				foreach ( $added as $cart_key ) {
					WC()->cart->remove_cart_item( $cart_key );
				}
				return $line;
			}
			$added[] = $line;
		}

		return rest_ensure_response( [
			'success'      => true,
			'added'        => count( $added ),
			'checkout_url' => wc_get_checkout_url(),
			'cart_count'   => WC()->cart->get_cart_contents_count(),
			'drawer_html'  => class_exists( 'YeffoPrint_Cart_Controller' ) ? YeffoPrint_Cart_Controller::drawer_html() : '',
		] );
	}

	/**
	 * Adds one label of the set as a Custom Stickers line: its custom
	 * order record (with the print file), the cart line. Returns the cart key.
	 *
	 * @return string|\WP_Error
	 */
	private static function add_line( string $piece_key, int $quantity, int $material_id, array $food, int $print_id, int $preview_id, bool $proof ) {
		$statement = self::STATEMENT_PIECE === $piece_key;
		$piece     = $statement ? self::statement_piece( (float) $food['statement_w'], (float) $food['statement_h'] ) : self::PIECES[ $piece_key ];
		$size_id = class_exists( 'YeffoPrint_Sticker_Packs' ) ? YeffoPrint_Sticker_Packs::custom_size_id() : 0;
		if ( ! $size_id ) {
			return self::error( 'no_size', __( 'Food labels are not available right now.', 'yeffoprint-core' ), 503 );
		}
		$product_id = YeffoPrint_Custom_Sticker_Product::get_product_id();
		if ( ! $product_id ) {
			return self::error( 'no_product', __( 'Food labels are not available right now.', 'yeffoprint-core' ), 503 );
		}

		$instructions = implode( "\n", array_map( static function ( $row ) {
			return $row['key'] . ': ' . $row['value'];
		}, self::display_rows( $food ) ) );
		foreach ( $statement ? [] : [ 'Shared kitchen' => 'shared', 'Storage' => 'storage', 'Home kitchen statement' => 'statement', 'Website' => 'website', 'QR code link' => 'qr_url' ] as $label => $field ) {
			if ( ! empty( $food[ $field ] ) ) {
				$instructions .= "\n" . $label . ': ' . $food[ $field ] . ( 'statement' === $field && ! empty( $food['statement_sticker'] ) ? ' (printed on its own statement sticker, not on this label)' : '' );
			}
		}

		$custom_order_id = wp_insert_post( [
			'post_type'   => 'yp_custom_order',
			'post_status' => 'draft', // Publishes once payment completes (class-custom-order-payment.php).
			'post_title'  => sprintf( /* translators: 1: label name, 2: product, 3: date/time */ __( 'Food Label: %1$s (%2$s) — %3$s', 'yeffoprint-core' ), $piece['name'], $food['product'], current_time( 'Y-m-d H:i' ) ),
		], true );
		if ( is_wp_error( $custom_order_id ) ) {
			return self::error( 'record', __( 'Couldn’t add your labels. Please try again.', 'yeffoprint-core' ), 500 );
		}

		$sticker_design = [
			'border_in'      => 0,
			'corner_pct'     => 'circle' === $piece['shape'] ? 0 : 6,
			'corner_in'      => 'circle' === $piece['shape'] ? 0 : 0.06, // Cut-line PDF (class-cut-pdf.php); matches food-labels.js.
			'remove_bg'      => false,
			'white_underlay' => false,
			'width_in'       => (float) $piece['w'],
			'height_in'      => (float) $piece['h'],
			'preview_id'     => $preview_id,
			'enhanced'       => false,
		];
		$uploads = array_values( array_unique( array_filter( [ $print_id, $statement ? 0 : (int) $food['logo_id'], 'back' === $piece_key ? (int) $food['nutrition_id'] : 0 ] ) ) );

		update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::ORDER_TYPE, 'sticker' );
		update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::SIZE_ID, $size_id );
		update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::MATERIAL_ID, $material_id );
		update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::QUANTITY, $quantity );
		update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::STICKER_TYPE, 'die_cut' );
		update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::SHAPE, $piece['shape'] );
		update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::CUSTOM_WIDTH_IN, (float) $piece['w'] );
		update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::CUSTOM_HEIGHT_IN, (float) $piece['h'] );
		update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::INSTRUCTIONS, $instructions );
		update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::ARTWORK_UPLOADS, $uploads );
		update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::STICKER_DESIGN, wp_json_encode( $sticker_design ) );
		update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::ACCESS_TOKEN, wp_generate_password( 40, false ) );
		if ( $proof ) {
			update_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::PROOF_REQUESTED, 1 );
		}

		// The cart line keeps only what the cart, order and admin show (not the raw ingredient rows).
		$cart_food = $food;
		unset( $cart_food['ingredient_list'] );

		$cart_item_data = [
			YeffoPrint_Cart_Item_Keys::CUSTOM_ORDER_ID  => $custom_order_id,
			YeffoPrint_Cart_Item_Keys::SIZE_ID          => $size_id,
			YeffoPrint_Cart_Item_Keys::MATERIAL_ID      => $material_id,
			YeffoPrint_Cart_Item_Keys::STICKER_TYPE     => 'die_cut',
			YeffoPrint_Cart_Item_Keys::SHAPE            => $piece['shape'],
			YeffoPrint_Cart_Item_Keys::CUSTOM_WIDTH_IN  => (float) $piece['w'],
			YeffoPrint_Cart_Item_Keys::CUSTOM_HEIGHT_IN => (float) $piece['h'],
			YeffoPrint_Cart_Item_Keys::TOTAL_QTY        => $quantity,
			YeffoPrint_Cart_Item_Keys::STICKER_DESIGN   => $sticker_design,
			YeffoPrint_Cart_Item_Keys::FOOD_LABEL       => $cart_food,
		];
		if ( class_exists( 'YeffoPrint_Holographic_Vinyl' ) && YeffoPrint_Holographic_Vinyl::is_holographic( $material_id ) ) {
			$cart_item_data[ YeffoPrint_Cart_Item_Keys::HOLO_BORDER ] = 'no';
		}

		YeffoPrint_Cart_Pricing::allow_next_add( true );
		$cart_item_key = WC()->cart->add_to_cart( $product_id, $quantity, 0, [], $cart_item_data );
		YeffoPrint_Cart_Pricing::allow_next_add( false );

		if ( ! $cart_item_key ) {
			wp_delete_post( $custom_order_id, true );
			return self::error( 'add_failed', __( 'Couldn’t add your labels to your cart.', 'yeffoprint-core' ) );
		}
		return $cart_item_key;
	}
}
