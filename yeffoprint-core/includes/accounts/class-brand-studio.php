<?php
/**
 * Brand Studio (direct request 2026-12-16, mockups/brand-studio-profit/
 * 1a-1d): My Account › Brand Studio.
 *
 * A customer keeps several brands, each with a name, a logo (and where it
 * goes, how big), background / text / accent colors, and the details they
 * put on every label (QR link, batch prefix, usual material). One is the
 * default. On a template page the active brand fills a fresh design:
 * colors on the template's color choices, the logo in the template's
 * matching logo spot, the QR link, the batch prefix and the material.
 * The customer can switch brand or "Original colors" there and still
 * change anything by hand. The brand name goes on the cart line and the
 * order (_yp_brand_name, the same key staff set on Create Order).
 *
 * Nothing here touches past orders or designs made for a customer
 * (customer templates keep their own artwork); saving a brand only
 * changes designs started after it.
 *
 * User meta META: [ { id b1, name, logo CODE|spot|size|color, bg, text,
 * accent, qr_url, lot_prefix, material_id, default, updated } ].
 * The Sets tab lists the brand bundles saved on /brand-bundles/
 * (YeffoPrint_Brand_Bundles).
 *
 * REST (signed in, nonce): GET/POST brands, POST brands/{id}, DELETE brands/{id}.
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Brand_Studio {

	public const META     = '_yp_brands';
	public const ENDPOINT = 'brand-studio';
	public const MAX      = 12;

	/** Where a brand's logo can go; a template uses the first of these it has. */
	public const SPOTS = [
		'top-right'    => 'Top right',
		'top'          => 'Top',
		'top-left'     => 'Top left',
		'middle'       => 'Middle',
		'left'         => 'Left',
		'bottom'       => 'Bottom',
		'bottom-right' => 'Bottom right',
	];

	public function __construct() {
		add_action( 'rest_api_init', [ $this, 'register_routes' ] );
		add_action( 'woocommerce_account_' . self::ENDPOINT . '_endpoint', [ $this, 'render_page' ] );
		add_action( 'wp_enqueue_scripts', [ $this, 'enqueue' ], 30 );
		add_filter( 'woocommerce_get_item_data', [ $this, 'show_in_cart' ], 10, 2 );
		add_action( 'woocommerce_checkout_create_order_line_item', [ $this, 'order_item_brand' ], 20, 4 );
	}

	/* ---------- Data ---------- */

	public static function brands( int $user_id ): array {
		$rows = get_user_meta( $user_id, self::META, true );
		return is_array( $rows ) ? array_values( $rows ) : [];
	}

	public static function find( int $user_id, string $id ): ?array {
		foreach ( self::brands( $user_id ) as $brand ) {
			if ( (string) $brand['id'] === $id ) {
				return $brand;
			}
		}
		return null;
	}

	private static function hex( $value ): string {
		$value = strtoupper( trim( (string) $value ) );
		return preg_match( '/^#[0-9A-F]{6}$/', $value ) ? $value : '';
	}

	private static function clean( array $in, array $prev = [] ): array {
		$logo = trim( (string) ( $in['logo'] ?? '' ) );
		if ( '' !== $logo && class_exists( 'YeffoPrint_Logo_Files' ) ) {
			$parsed = YeffoPrint_Logo_Files::parse( $logo );
			$logo   = $parsed && YeffoPrint_Logo_Files::exists( $parsed['code'] ) ? $logo : '';
		}
		$qr = esc_url_raw( trim( (string) ( $in['qr_url'] ?? '' ) ) );
		return [
			'id'          => (string) ( $prev['id'] ?? '' ),
			'name'        => mb_substr( sanitize_text_field( (string) ( $in['name'] ?? '' ) ), 0, 60 ),
			'logo'        => $logo,
			'bg'          => self::hex( $in['bg'] ?? '' ),
			'text'        => self::hex( $in['text'] ?? '' ),
			'accent'      => self::hex( $in['accent'] ?? '' ),
			'qr_url'      => mb_substr( $qr, 0, 300 ),
			'lot_prefix'  => mb_substr( preg_replace( '/[^A-Za-z0-9\-_.\/ ]/', '', (string) ( $in['lot_prefix'] ?? '' ) ), 0, 12 ),
			'material_id' => 'yp_material' === get_post_type( (int) ( $in['material_id'] ?? 0 ) ) ? (int) $in['material_id'] : 0,
			'default'     => ! empty( $prev['default'] ),
			'updated'     => time(),
		];
	}

	/** @return array|\WP_Error the saved brand */
	public static function save( int $user_id, array $in, string $id = '' ) {
		$rows = self::brands( $user_id );
		$idx  = null;
		foreach ( $rows as $i => $row ) {
			if ( '' !== $id && (string) $row['id'] === $id ) {
				$idx = $i;
			}
		}
		if ( '' !== $id && null === $idx ) {
			return new \WP_Error( 'yeffoprint_brand_missing', __( 'That brand could not be found.', 'yeffoprint-core' ), [ 'status' => 404 ] );
		}
		if ( null === $idx && count( $rows ) >= self::MAX ) {
			return new \WP_Error( 'yeffoprint_brand_limit', __( 'That’s the most brands one account can keep. Remove one first.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}
		$brand = self::clean( $in, null !== $idx ? $rows[ $idx ] : [] );
		if ( '' === $brand['name'] ) {
			return new \WP_Error( 'yeffoprint_brand_name', __( 'Give your brand a name.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}
		if ( null === $idx ) {
			$n = 1;
			$ids = array_column( $rows, 'id' );
			while ( in_array( 'b' . $n, $ids, true ) ) {
				$n++;
			}
			$brand['id']      = 'b' . $n;
			$brand['default'] = ! $rows;
			$rows[]           = $brand;
		} else {
			$rows[ $idx ] = $brand;
		}
		if ( ! empty( $in['make_default'] ) ) {
			foreach ( $rows as $i => $row ) {
				$rows[ $i ]['default'] = (string) $row['id'] === $brand['id'];
			}
			$brand['default'] = true;
		}
		update_user_meta( $user_id, self::META, array_values( $rows ) );
		return $brand;
	}

	public static function remove( int $user_id, string $id ): bool {
		$rows = self::brands( $user_id );
		$kept = array_values( array_filter( $rows, static fn( array $r ): bool => (string) $r['id'] !== $id ) );
		if ( count( $kept ) === count( $rows ) ) {
			return false;
		}
		if ( $kept && ! array_filter( $kept, static fn( array $r ): bool => ! empty( $r['default'] ) ) ) {
			$kept[0]['default'] = true;
		}
		update_user_meta( $user_id, self::META, $kept );
		return true;
	}

	/** A brand for the browser, with its logo picture and material name. */
	public static function to_array( array $brand ): array {
		$logo = class_exists( 'YeffoPrint_Logo_Files' ) && '' !== $brand['logo'] ? YeffoPrint_Logo_Files::parse( $brand['logo'] ) : null;
		return array_merge( $brand, [
			'logo_url'      => $logo ? YeffoPrint_Logo_Files::url( $logo['code'] ) : '',
			'logo_spot'     => $logo ? $logo['spot'] : '',
			'material_name' => $brand['material_id'] ? get_the_title( $brand['material_id'] ) : '',
		] );
	}

	/** How many past orders carry this brand name, and the last one's date. */
	private static function usage( int $user_id, string $name ): array {
		if ( '' === $name || ! function_exists( 'wc_get_orders' ) ) {
			return [ 'orders' => 0, 'last' => null ];
		}
		$count = 0;
		$last  = null;
		foreach ( wc_get_orders( [ 'customer_id' => $user_id, 'limit' => 50, 'type' => 'shop_order', 'orderby' => 'date', 'order' => 'DESC' ] ) as $order ) {
			foreach ( $order->get_items() as $item ) {
				if ( 0 === strcasecmp( trim( (string) $item->get_meta( '_yp_brand_name' ) ), $name ) ) {
					$count++;
					$last = $last ?? ( $order->get_date_created() ? $order->get_date_created()->date_i18n( 'M j' ) : null );
					break;
				}
			}
		}
		return [ 'orders' => $count, 'last' => $last ];
	}

	/* ---------- REST ---------- */

	public function register_routes(): void {
		$signed_in = static function ( \WP_REST_Request $request ) {
			if ( ! is_user_logged_in() ) {
				return new \WP_Error( 'yeffoprint_sign_in', __( 'Sign in to keep brands.', 'yeffoprint-core' ), [ 'status' => 401 ] );
			}
			return YeffoPrint_Rest_Security::guest_or_nonced_write( $request );
		};
		register_rest_route( 'yeffoprint-core/v1', '/brands', [
			[
				'methods'             => \WP_REST_Server::READABLE,
				'callback'            => [ $this, 'rest_list' ],
				'permission_callback' => $signed_in,
			],
			[
				'methods'             => \WP_REST_Server::CREATABLE,
				'callback'            => [ $this, 'rest_save' ],
				'permission_callback' => $signed_in,
			],
		] );
		register_rest_route( 'yeffoprint-core/v1', '/brands/(?P<brand>b\d+)', [
			[
				'methods'             => \WP_REST_Server::CREATABLE,
				'callback'            => [ $this, 'rest_save' ],
				'permission_callback' => $signed_in,
			],
			[
				'methods'             => \WP_REST_Server::DELETABLE,
				'callback'            => [ $this, 'rest_delete' ],
				'permission_callback' => $signed_in,
			],
		] );
	}

	private function payload( int $user_id ): array {
		return [
			'brands' => array_map( static function ( array $b ) use ( $user_id ): array {
				return self::to_array( $b ) + [ 'usage' => self::usage( $user_id, $b['name'] ) ];
			}, self::brands( $user_id ) ),
		];
	}

	public function rest_list() {
		return rest_ensure_response( $this->payload( get_current_user_id() ) );
	}

	public function rest_save( \WP_REST_Request $request ) {
		$result = self::save( get_current_user_id(), (array) $request->get_json_params(), (string) ( $request['brand'] ?? '' ) );
		if ( is_wp_error( $result ) ) {
			return $result;
		}
		return rest_ensure_response( $this->payload( get_current_user_id() ) + [ 'saved' => $result['id'] ] );
	}

	public function rest_delete( \WP_REST_Request $request ) {
		if ( ! self::remove( get_current_user_id(), (string) $request['brand'] ) ) {
			return new \WP_Error( 'yeffoprint_brand_missing', __( 'That brand could not be found.', 'yeffoprint-core' ), [ 'status' => 404 ] );
		}
		return rest_ensure_response( $this->payload( get_current_user_id() ) );
	}

	/* ---------- My Account page ---------- */

	public function render_page(): void {
		$materials = array_map( static fn( \WP_Post $p ): array => [ 'id' => $p->ID, 'name' => get_the_title( $p ) ], get_posts( [
			'post_type'      => 'yp_material',
			'post_status'    => 'publish',
			'posts_per_page' => 50,
			'orderby'        => 'menu_order title',
			'order'          => 'ASC',
		] ) );
		$colors = class_exists( 'YeffoPrint_Label_Color_Meta' ) ? array_values( array_map( static fn( array $c ): array => [ 'name' => $c['name'], 'hex' => $c['hex'] ], YeffoPrint_Label_Color_Meta::get_colors() ) ) : [];
		wp_enqueue_script( 'yeffoprint-brand-studio' );
		wp_enqueue_style( 'yeffoprint-brand-studio' );
		// Config on the page itself: the block theme can print this
		// page's scripts before the account content renders, so a
		// wp_localize_script() here could arrive too late.
		$config = [
			'restUrl'   => esc_url_raw( rest_url( 'yeffoprint-core/v1/' ) ),
			'nonce'     => wp_create_nonce( 'wp_rest' ),
			'spots'     => array_map( static fn( string $k, string $v ): array => [ 'key' => $k, 'label' => $v ], array_keys( self::SPOTS ), array_values( self::SPOTS ) ),
			'materials' => $materials,
			'colors'    => $colors,
			'shopUrl'   => home_url( '/shop-labels/' ),
			'brands'    => $this->payload( get_current_user_id() )['brands'],
			// Saved brand bundles (YeffoPrint_Brand_Bundles); null hides the Sets tab while bundles are Coming soon.
			'sets'       => YeffoPrint_Brand_Bundles::can_order() ? YeffoPrint_Brand_Bundles::sets_payload( get_current_user_id() ) : null,
			'bundlesUrl' => YeffoPrint_Brand_Bundles::page_url(),
		];
		echo '<div class="yp-brand-studio" data-yp-brand-studio="' . esc_attr( (string) wp_json_encode( $config ) ) . '"><p>' . esc_html__( 'Loading…', 'yeffoprint-core' ) . '</p></div>';
	}

	public function enqueue(): void {
		wp_register_script(
			'yeffoprint-brand-studio',
			YEFFOPRINT_CORE_URL . 'assets/frontend/brand-studio.js',
			[ 'yeffoprint-logo-upload', 'yeffoprint-brand-set-art' ],
			yeffoprint_core_asset_version( 'assets/frontend/brand-studio.js' ),
			[ 'strategy' => 'defer' ]
		);
		wp_register_style(
			'yeffoprint-brand-studio',
			YEFFOPRINT_CORE_URL . 'assets/frontend/brand-studio.css',
			[],
			yeffoprint_core_asset_version( 'assets/frontend/brand-studio.css' )
		);

		// Template page: the signed-in customer's brands for configurator.js.
		if ( is_user_logged_in() && wp_script_is( 'yeffoprint-configurator', 'enqueued' ) ) {
			wp_enqueue_style( 'yeffoprint-brand-studio' );
			$brands = array_map( [ self::class, 'to_array' ], self::brands( get_current_user_id() ) );
			wp_add_inline_script( 'yeffoprint-configurator', 'window.ypBrands = ' . wp_json_encode( [
				'brands'    => $brands,
				'studioUrl' => function_exists( 'wc_get_account_endpoint_url' ) ? wc_get_account_endpoint_url( self::ENDPOINT ) : '',
			] ) . ';', 'before' );
		}
	}

	/* ---------- Cart and order ---------- */

	/** cart/add's brand_id: the signed-in customer's brand name, or ''. */
	public static function name_for_request( string $brand_id ): string {
		if ( '' === $brand_id || ! is_user_logged_in() ) {
			return '';
		}
		$brand = self::find( get_current_user_id(), $brand_id );
		return $brand ? (string) $brand['name'] : '';
	}

	public function show_in_cart( array $rows, array $cart_item ): array {
		if ( ! empty( $cart_item[ YeffoPrint_Cart_Item_Keys::BRAND_NAME ] ) ) {
			$rows[] = [ 'key' => __( 'Brand', 'yeffoprint-core' ), 'value' => esc_html( (string) $cart_item[ YeffoPrint_Cart_Item_Keys::BRAND_NAME ] ) ];
		}
		return $rows;
	}

	public function order_item_brand( $item, $cart_item_key, $values, $order ): void {
		$name = (string) ( $values[ YeffoPrint_Cart_Item_Keys::BRAND_NAME ] ?? '' );
		if ( '' !== $name && '' === (string) $item->get_meta( '_yp_brand_name' ) ) {
			$item->add_meta_data( '_yp_brand_name', $name, true );
			$item->add_meta_data( __( 'Brand', 'yeffoprint-core' ), $name, true );
		}
	}
}
