<?php
/**
 * Post meta for 3D Prints (yp_print) and the shared Filament Colors
 * list (yp_filament) they pick from.
 *
 * Direct request: a 3D Prints section where the customer picks a color
 * for each part of a print, with an admin way to set how many color
 * choices an item has and where on the print each color goes. A "color
 * choice" is one slot on the item: a part name ("Base"), a short hint,
 * a dot position on the item's main photo (x/y as percentages, so the
 * dot stays put at any image size) and a default. Every part of every
 * item offers every filament on the Filament page (offered_filaments());
 * each slot's old `colors` list is still saved but no longer read, so
 * going back to per-part lists loses nothing. Slots live in one
 * COLOR_SLOTS array on the item rather than their own post type — they
 * only ever exist as part of one item and are always read/written
 * together, same reasoning as a Template's field_schema.
 *
 * Filament colors are their own records because one color's stock and
 * extra charge are shared by every item offering it: running out of
 * Silk Gold is one switch, not an edit per item. Active/inactive
 * reuses post_status (publish/draft) and sort order reuses menu_order,
 * same as Materials/Sizes.
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Print_Meta {

	/* yp_print */
	public const PRICE         = '_yp_print_price';
	public const SHIPS_IN      = '_yp_print_ships_in';
	/** The category it's listed under on /3d-prints/ (theme blocks/print-list). Any name; '' = none. */
	public const GROUP         = '_yp_print_group';
	public const COLOR_SLOTS   = '_yp_print_color_slots';
	public const SIZES         = '_yp_print_sizes';
	public const SIZE_PRICES   = '_yp_print_size_prices';
	public const SIZE_IMAGES   = '_yp_print_size_images';
	public const SIZE_MODELS   = '_yp_print_size_models';
	/** Theme folder holding the 3D case models (*.ypb + index.json). */
	public const MODELS_DIR    = 'assets/models/cases';
	public const ADDONS        = '_yp_print_addons';
	public const SHIPPING      = '_yp_print_shipping';
	public const PLATES        = '_yp_print_plates';

	/**
	 * Build plates Jeff can print on (direct request: "3 different types
	 * of build plates I can use to change the pattern on the top/bottom
	 * of the case"). The plate's surface prints into the face that
	 * touches it: the bottom of the base and the outside of the lid.
	 * Key => [ name, short line for the customer ].
	 */
	public const PLATE_TYPES = [
		'standard' => [ 'Standard', 'Fine, even matte texture.' ],
		'carbon'   => [ 'Carbon fiber', 'Woven carbon fiber pattern with a soft sheen.' ],
		'prism'    => [ 'Prism', 'Faceted geometric pattern, like cut crystal, that catches the light.' ],
	];

	/** Longest lid text a customer can type, when the item doesn't set its own. */
	public const DEFAULT_TEXT_MAX = 30;

	/* yp_filament */
	public const HEX          = '_yp_filament_hex';
	public const FINISH       = '_yp_filament_finish';
	public const EXTRA_CHARGE = '_yp_filament_extra_charge';
	public const IN_STOCK     = '_yp_filament_in_stock';
	public const BRAND        = '_yp_filament_brand';
	public const LINE         = '_yp_filament_line';
	public const IMAGE        = '_yp_filament_image';
	public const FOCUS        = '_yp_filament_focus';

	/**
	 * The groups the product page's filament picker sorts into (and
	 * filters by). Silk also draws with a sheen on a photo-less swatch.
	 * Existing filaments were saved as Matte/Silk before Solid and
	 * Specialty existed, so Matte keeps its key.
	 */
	public const FINISHES = [
		'solid'     => 'Solid',
		'matte'     => 'Matte',
		'silk'      => 'Silk',
		'specialty' => 'Specialty',
	];

	/** How far a filament photo can be zoomed into its focus point (100 = whole photo). */
	/** Materials that don't bond with PLA, and how a filament's name or line says so. See material(). */
	public const MATERIALS = [
		'PETG'  => '/petg|pctg|\bpet\b/i',
		'TPU'   => '/\btpu/i',
		'ABS'   => '/\b(abs|asa)\b/i',
		'Nylon' => '/\b(nylon|pa6|pa12|paht)\b/i',
		'PC'    => '/\bpc\b|polycarbonate/i',
	];

	/**
	 * What each type is good at and what to know first, on the product
	 * page's filament picker, in this order. Heat and toughness are from
	 * Bambu Lab's filament guide (softens at 0.45 MPa, rounded to 5 F).
	 */
	public const TYPES = [
		'PLA'     => [ 'The most colors, and the sharpest detail. Stiff, and great for anything that stays indoors.', 'Softens at about 135°F, so don’t leave it in a hot car or full sun.' ],
		'PLA-CF'  => [ 'PLA with bits of carbon fiber. A matte, textured look that hides the print lines.', 'Can snap instead of bending if dropped. Softens in heat like PLA.' ],
		'PETG'    => [ 'About twice as tough as PLA, and it bends a little before it breaks. Good for bags, travel and daily use.', 'Softens at about 155°F. Fewer colors, and fine detail is a little softer.' ],
		'PETG-CF' => [ 'PETG with bits of carbon fiber. Stiffer, with a matte, textured look.', 'Few colors, mostly dark. Softens in heat like PETG.' ],
		'ASA'     => [ 'Made for outdoors. Holds up in sun, and takes heat to about 210°F, so a hot car is fine.', 'Few colors. More likely to split along its print lines if dropped hard.' ],
		'ABS'     => [ 'Tough, and takes heat to about 190°F, so a hot car is fine.', 'Fades and gets brittle in long sun. Few colors.' ],
		'TPU'     => [ 'Soft and flexible like rubber. Very hard to break.', 'It bends, so it won’t hold a stiff shape. Few colors.' ],
		'Nylon'   => [ 'Very tough, and slides well against other parts.', 'Soaks up moisture from the air, which can change its size a little. Few colors.' ],
		'PC'      => [ 'Very strong, and takes heat to about 240°F.', 'Few colors, and fine detail is a little softer.' ],
	];

	public const ZOOM_MIN = 100;
	public const ZOOM_MAX = 800;

	public function __construct() {
		add_action( 'init', [ $this, 'register_meta' ] );
		add_action( 'pre_get_posts', [ $this, 'order_archive' ] );
		add_action( 'template_redirect', [ $this, 'redirect_hidden_item' ], 1 ); // Before WordPress guesses another address at 10.
	}

	/** Old links to a print that's off the shop go to /3d-prints/ instead of a "not found" page. */
	public function redirect_hidden_item(): void {
		$slug = get_query_var( 'yp_print' );
		if ( ! is_404() || ! is_string( $slug ) || '' === $slug ) {
			return;
		}
		$hidden = get_posts( [ 'post_type' => 'yp_print', 'name' => sanitize_title( $slug ), 'post_status' => [ 'draft', 'private' ], 'posts_per_page' => 1, 'fields' => 'ids' ] );
		if ( $hidden ) {
			wp_safe_redirect( (string) get_post_type_archive_link( 'yp_print' ), 302 ); // Temporary: the item may come back.
			exit;
		}
	}

	/** /3d-prints/ lists items in the admin's own order, not newest first. */
	public function order_archive( \WP_Query $query ): void {
		if ( is_admin() || ! $query->is_main_query() || ! $query->is_post_type_archive( 'yp_print' ) ) {
			return;
		}

		$query->set( 'posts_per_page', -1 ); // The page has no "next page" link, so WordPress's 10 per page hid the rest.
		$query->set( 'orderby', [ 'menu_order' => 'ASC', 'title' => 'ASC' ] );
	}

	public function register_meta(): void {
		register_post_meta( 'yp_print', self::PRICE, [
			'type'          => 'number',
			'single'        => true,
			'default'       => 0,
			'show_in_rest'  => true,
			'auth_callback' => [ $this, 'can_edit' ],
		] );

		register_post_meta( 'yp_print', self::GROUP, [
			'type'              => 'string',
			'single'            => true,
			'default'           => '',
			'show_in_rest'      => true,
			'sanitize_callback' => 'sanitize_text_field',
			'auth_callback'     => [ $this, 'can_edit' ],
		] );

		register_post_meta( 'yp_print', self::SHIPS_IN, [
			'type'          => 'string',
			'single'        => true,
			'default'       => '',
			'show_in_rest'  => true,
			'auth_callback' => [ $this, 'can_edit' ],
		] );

		register_post_meta( 'yp_print', self::COLOR_SLOTS, [
			'type'              => 'array',
			'single'            => true,
			'default'           => [],
			'sanitize_callback' => [ __CLASS__, 'sanitize_slots' ],
			'auth_callback'     => [ $this, 'can_edit' ],
			'show_in_rest'      => [
				'schema' => [
					'type'  => 'array',
					'items' => [
						'type'                 => 'object',
						'additionalProperties' => false,
						'properties'           => [
							'name'       => [ 'type' => 'string' ],
							'hint'       => [ 'type' => 'string' ],
							'x'          => [ 'type' => [ 'number', 'null' ] ],
							'y'          => [ 'type' => [ 'number', 'null' ] ],
							'colors'     => [ 'type' => 'array', 'items' => [ 'type' => 'integer' ] ],
							'default_id' => [ 'type' => 'integer' ],
							// Which piece of a YeffoVault this colors ('' on every other item).
							'part'       => [ 'type' => 'string' ],
						],
					],
				],
			],
		] );

		// The sizes a customer picks one of ("12oz Can", "8.4oz Slim Can").
		// An item with none skips the picker. Each size's own price lives
		// in SIZE_PRICES below; a size without one costs the base price.
		register_post_meta( 'yp_print', self::SIZES, [
			'type'              => 'array',
			'single'            => true,
			'default'           => [],
			'sanitize_callback' => [ __CLASS__, 'sanitize_sizes' ],
			'auth_callback'     => [ $this, 'can_edit' ],
			'show_in_rest'      => [
				'schema' => [
					'type'  => 'array',
					'items' => [ 'type' => 'string' ],
				],
			],
		] );

		// Size name => that size's price (e.g. "10 vials" => 32). Keyed by
		// name rather than position so reordering the sizes can't hand one
		// size another's price.
		register_post_meta( 'yp_print', self::SIZE_PRICES, [
			'type'              => 'object',
			'single'            => true,
			'default'           => [],
			'sanitize_callback' => [ __CLASS__, 'sanitize_size_prices' ],
			'auth_callback'     => [ $this, 'can_edit' ],
			'show_in_rest'      => [
				'schema' => [
					'type'                 => 'object',
					'additionalProperties' => [ 'type' => 'number' ],
				],
			],
		] );

		// Size name => photo attachment ID (direct request: "I will want
		// to set a picture per size"). The product page swaps to it when
		// that size is picked; a size without one keeps the main photo.
		register_post_meta( 'yp_print', self::SIZE_IMAGES, [
			'type'              => 'object',
			'single'            => true,
			'default'           => [],
			'sanitize_callback' => [ __CLASS__, 'sanitize_size_images' ],
			'auth_callback'     => [ $this, 'can_edit' ],
			'show_in_rest'      => [
				'schema' => [
					'type'                 => 'object',
					'additionalProperties' => [ 'type' => 'integer' ],
				],
			],
		] );

		// Size name => 3D case model key (direct request: 3D renderings of
		// the peptide boxes that change color as customers customize). The
		// key names a file in the theme's assets/models/cases; the product
		// page shows that model live for the picked size.
		register_post_meta( 'yp_print', self::SIZE_MODELS, [
			'type'              => 'object',
			'single'            => true,
			'default'           => [],
			'sanitize_callback' => [ __CLASS__, 'sanitize_size_models' ],
			'auth_callback'     => [ $this, 'can_edit' ],
			'show_in_rest'      => [
				'schema' => [
					'type'                 => 'object',
					'additionalProperties' => [ 'type' => 'string' ],
				],
			],
		] );

		// Paid personalization (direct request: "Customers can also add
		// text to the lid of the box for a small up charge, and an image
		// for a slightly higher up charge"). `area` names the spot on the
		// print ("lid") so the same switches work on any item.
		register_post_meta( 'yp_print', self::ADDONS, [
			'type'              => 'object',
			'single'            => true,
			'default'           => self::sanitize_addons( [] ),
			'sanitize_callback' => [ __CLASS__, 'sanitize_addons' ],
			'auth_callback'     => [ $this, 'can_edit' ],
			'show_in_rest'      => [
				'schema' => [
					'type'                 => 'object',
					'additionalProperties' => false,
					'properties'           => [
						'area'        => [ 'type' => 'string' ],
						'text'        => [ 'type' => 'boolean' ],
						'text_price'  => [ 'type' => 'number' ],
						'text_max'    => [ 'type' => 'integer' ],
						'image'       => [ 'type' => 'boolean' ],
						'image_price' => [ 'type' => 'number' ],
						// "Match my logo's colors" choice for the image (Jeff
						// matches each color with filament), and its charge.
						'image_multi'       => [ 'type' => 'boolean' ],
						'image_multi_price' => [ 'type' => 'number' ],
					],
				],
			],
		] );

		// Build plate finishes this item offers: plate key => extra
		// charge (0 = no charge). A key left out isn't offered; an empty
		// object hides the choice.
		register_post_meta( 'yp_print', self::PLATES, [
			'type'              => 'object',
			'single'            => true,
			'default'           => [],
			'sanitize_callback' => [ __CLASS__, 'sanitize_plates' ],
			'auth_callback'     => [ $this, 'can_edit' ],
			'show_in_rest'      => [
				'schema' => [
					'type'                 => 'object',
					'additionalProperties' => [ 'type' => 'number' ],
				],
			],
		] );

		// Direct request: "I need to set shipping prices for the 3d prints
		// I have. It costs a little more to ship those." One price per
		// shipping option, keyed by the zone method's instance id ("3" =>
		// 12 for USPS Ground Advantage). An option left out keeps its
		// normal rate. class-print-shipping.php raises checkout's rates to
		// the highest of these in the cart; it never adds them up.
		register_post_meta( 'yp_print', self::SHIPPING, [
			'type'              => 'object',
			'single'            => true,
			'default'           => [],
			'sanitize_callback' => [ __CLASS__, 'sanitize_size_prices' ],
			'auth_callback'     => [ $this, 'can_edit' ],
			'show_in_rest'      => [
				'schema' => [
					'type'                 => 'object',
					'additionalProperties' => [ 'type' => 'number' ],
				],
			],
		] );

		register_post_meta( 'yp_filament', self::HEX, [
			'type'              => 'string',
			'single'            => true,
			'default'           => '#888888',
			'sanitize_callback' => [ __CLASS__, 'sanitize_hex' ],
			'show_in_rest'      => true,
			'auth_callback'     => [ $this, 'can_edit' ],
		] );

		register_post_meta( 'yp_filament', self::FINISH, [
			'type'              => 'string',
			'single'            => true,
			'default'           => 'solid',
			'sanitize_callback' => static function ( $value ) {
				return isset( self::FINISHES[ $value ] ) ? $value : 'solid';
			},
			'show_in_rest'      => true,
			'auth_callback'     => [ $this, 'can_edit' ],
		] );

		register_post_meta( 'yp_filament', self::EXTRA_CHARGE, [
			'type'          => 'number',
			'single'        => true,
			'default'       => 0,
			'show_in_rest'  => true,
			'auth_callback' => [ $this, 'can_edit' ],
		] );

		register_post_meta( 'yp_filament', self::IN_STOCK, [
			'type'          => 'boolean',
			'single'        => true,
			'default'       => true,
			'show_in_rest'  => true,
			'auth_callback' => [ $this, 'can_edit' ],
		] );

		// Brand ("Bambu Lab") and product line ("PLA Silk+") show under
		// the filament's name so the customer (and Jeff, on the order)
		// knows exactly which spool it is.
		foreach ( [ self::BRAND, self::LINE ] as $key ) {
			register_post_meta( 'yp_filament', $key, [
				'type'              => 'string',
				'single'            => true,
				'default'           => '',
				'sanitize_callback' => 'sanitize_text_field',
				'show_in_rest'      => true,
				'auth_callback'     => [ $this, 'can_edit' ],
			] );
		}

		// Direct request: "grab a preview for the selector" — a photo of
		// the filament (usually the brand's own product shot). Without
		// one the picker falls back to the hex swatch.
		register_post_meta( 'yp_filament', self::IMAGE, [
			'type'              => 'integer',
			'single'            => true,
			'default'           => 0,
			'sanitize_callback' => 'absint',
			'show_in_rest'      => true,
			'auth_callback'     => [ $this, 'can_edit' ],
		] );

		// Brand photos show a whole spool; the picker's small tile zooms
		// into the spot that shows the filament itself. x/y are % of the
		// photo, zoom is % (100 = whole photo).
		register_post_meta( 'yp_filament', self::FOCUS, [
			'type'              => 'object',
			'single'            => true,
			'default'           => self::sanitize_focus( [] ),
			'sanitize_callback' => [ __CLASS__, 'sanitize_focus' ],
			'auth_callback'     => [ $this, 'can_edit' ],
			'show_in_rest'      => [
				'schema' => [
					'type'                 => 'object',
					'additionalProperties' => false,
					'properties'           => [
						'x'    => [ 'type' => 'number' ],
						'y'    => [ 'type' => 'number' ],
						'zoom' => [ 'type' => 'number' ],
					],
				],
			],
		] );

		// The admin list and the 3D Prints editor show the photo tile too.
		// Whether shoppers can pick it: it has a spool on the Filament page.
		register_rest_field( 'yp_filament', 'filament_for_sale', [
			'get_callback' => static fn( array $post ): bool => YeffoPrint_Filament_Stock::for_sale( (int) $post['id'] ),
			'schema'       => [ 'type' => 'boolean', 'readonly' => true, 'context' => [ 'view', 'edit' ] ],
		] );
		register_rest_field( 'yp_filament', 'filament_image_url', [
			'get_callback' => static function ( array $post ): string {
				$image_id = absint( get_post_meta( (int) $post['id'], self::IMAGE, true ) );
				return $image_id ? (string) wp_get_attachment_image_url( $image_id, 'medium_large' ) : '';
			},
			'schema'       => [ 'type' => 'string', 'context' => [ 'view', 'edit' ], 'readonly' => true ],
		] );
	}

	public static function sanitize_focus( $value ): array {
		$value = is_array( $value ) ? $value : [];
		$num   = static function ( $n, float $fallback, float $min, float $max ): float {
			return is_numeric( $n ) ? max( $min, min( $max, round( (float) $n, 1 ) ) ) : $fallback;
		};

		return [
			'x'    => $num( $value['x'] ?? null, 50.0, 0.0, 100.0 ),
			'y'    => $num( $value['y'] ?? null, 50.0, 0.0, 100.0 ),
			'zoom' => $num( $value['zoom'] ?? null, (float) self::ZOOM_MIN, (float) self::ZOOM_MIN, (float) self::ZOOM_MAX ),
		];
	}

	public function can_edit(): bool {
		return current_user_can( 'edit_posts' );
	}

	public static function sanitize_hex( $value ): string {
		$hex = sanitize_hex_color( is_string( $value ) ? $value : '' );
		return $hex ? $hex : '#888888';
	}

	/** Keeps only well-formed slots; dot positions clamp to the photo (0–100%). */
	public static function sanitize_slots( $value ): array {
		if ( ! is_array( $value ) ) {
			return [];
		}

		$slots = [];
		foreach ( $value as $slot ) {
			if ( ! is_array( $slot ) ) {
				continue;
			}

			$colors = array_values( array_unique( array_filter( array_map( 'absint', (array) ( $slot['colors'] ?? [] ) ) ) ) );
			// Any filament can be the default, in `colors` or not. One that's
			// unpublished stays saved and get_item_payload() stands in for it.
			$default = absint( $slot['default_id'] ?? 0 );

			$slots[] = [
				'name'       => sanitize_text_field( (string) ( $slot['name'] ?? '' ) ),
				'hint'       => sanitize_text_field( (string) ( $slot['hint'] ?? '' ) ),
				'x'          => isset( $slot['x'] ) && is_numeric( $slot['x'] ) ? max( 0.0, min( 100.0, (float) $slot['x'] ) ) : null,
				'y'          => isset( $slot['y'] ) && is_numeric( $slot['y'] ) ? max( 0.0, min( 100.0, (float) $slot['y'] ) ) : null,
				'colors'     => $colors,
				'default_id' => $default ?: ( $colors[0] ?? 0 ),
				'part'       => sanitize_key( (string) ( $slot['part'] ?? '' ) ),
			];
		}

		return $slots;
	}

	/** Trimmed, non-empty, de-duplicated size names in admin order. */
	public static function sanitize_sizes( $value ): array {
		if ( ! is_array( $value ) ) {
			return [];
		}

		$sizes = array_filter( array_map( static function ( $size ) {
			return is_scalar( $size ) ? sanitize_text_field( (string) $size ) : '';
		}, $value ), 'strlen' );

		return array_values( array_unique( $sizes ) );
	}

	public static function get_sizes( int $print_id ): array {
		return self::sanitize_sizes( get_post_meta( $print_id, self::SIZES, true ) );
	}

	/** Size name (or shipping option id) => price, positive prices only. */
	public static function sanitize_size_prices( $value ): array {
		if ( ! is_array( $value ) ) {
			return [];
		}

		$prices = [];
		foreach ( $value as $size => $price ) {
			$size = sanitize_text_field( (string) $size );
			if ( '' !== $size && is_numeric( $price ) && (float) $price > 0 ) {
				$prices[ $size ] = round( (float) $price, 2 );
			}
		}

		return $prices;
	}

	/** Size name => attachment ID, real IDs only. */
	public static function sanitize_size_images( $value ): array {
		if ( ! is_array( $value ) ) {
			return [];
		}

		$images = [];
		foreach ( $value as $size => $image_id ) {
			$size     = sanitize_text_field( (string) $size );
			$image_id = absint( $image_id );
			if ( '' !== $size && $image_id ) {
				$images[ $size ] = $image_id;
			}
		}

		return $images;
	}

	/** Size name => model key (lowercase letters, digits, dashes). */
	public static function sanitize_size_models( $value ): array {
		if ( ! is_array( $value ) ) {
			return [];
		}

		$models = [];
		foreach ( $value as $size => $key ) {
			$size = sanitize_text_field( (string) $size );
			$key  = strtolower( (string) $key );
			if ( '' !== $size && preg_match( '/^[a-z0-9-]{1,40}$/', $key ) ) {
				$models[ $size ] = $key;
			}
		}

		return $models;
	}

	/**
	 * The 3D model of an item sold without sizes (stored under the size
	 * name '*' in the size models), or '' when it has none or the theme
	 * doesn't ship that model.
	 */
	public static function item_model( int $print_id ): string {
		$models = self::sanitize_size_models( get_post_meta( $print_id, self::SIZE_MODELS, true ) );
		$key    = $models['*'] ?? '';
		return '' !== $key && isset( self::models()[ $key ] ) ? $key : '';
	}

	/**
	 * The 3D case models the theme ships: key => label, from
	 * assets/models/cases/index.json, only keys whose file is there.
	 */
	public static function models(): array {
		static $models = null;
		if ( null !== $models ) {
			return $models;
		}

		$models = [];
		$index  = get_theme_file_path( self::MODELS_DIR . '/index.json' );
		$list   = file_exists( $index ) ? json_decode( (string) file_get_contents( $index ), true ) : null; // phpcs:ignore WordPress.WP.AlternativeFunctions.file_get_contents_file_get_contents -- local theme file.
		foreach ( is_array( $list ) ? $list : [] as $key => $label ) {
			$key = (string) $key;
			if ( preg_match( '/^[a-z0-9-]{1,40}$/', $key ) && file_exists( get_theme_file_path( self::MODELS_DIR . '/' . $key . '.ypb' ) ) ) {
				$models[ $key ] = sanitize_text_field( (string) $label );
			}
		}

		return $models;
	}

	/** Public URL of a model file, versioned by its contents so a new export isn't cached. */
	public static function model_url( string $key ): string {
		$path = get_theme_file_path( self::MODELS_DIR . '/' . $key . '.ypb' );
		$hash = file_exists( $path ) ? substr( (string) md5_file( $path ), 0, 12 ) : '';
		return add_query_arg( 'ver', $hash, get_theme_file_uri( self::MODELS_DIR . '/' . $key . '.ypb' ) );
	}

	/** Model key => URL for the models this item's sizes use (empty: no 3D preview). */
	public static function item_model_urls( int $print_id ): array {
		$urls = [];
		foreach ( self::get_size_options( $print_id ) as $option ) {
			if ( '' !== $option['model'] && ! isset( $urls[ $option['model'] ] ) ) {
				$urls[ $option['model'] ] = self::model_url( $option['model'] );
			}
		}
		$item = self::get_sizes( $print_id ) ? '' : self::item_model( $print_id );
		if ( '' !== $item ) {
			$urls[ $item ] = self::model_url( $item );
		}
		return $urls;
	}

	public static function sanitize_addons( $value ): array {
		$value = is_array( $value ) ? $value : [];
		$area  = sanitize_text_field( (string) ( $value['area'] ?? '' ) );
		$max   = absint( $value['text_max'] ?? 0 );

		return [
			'area'        => '' !== $area ? $area : 'lid',
			'text'        => ! empty( $value['text'] ),
			'text_price'  => max( 0.0, round( (float) ( $value['text_price'] ?? 0 ), 2 ) ),
			'text_max'    => $max ? min( 200, $max ) : self::DEFAULT_TEXT_MAX,
			'image'       => ! empty( $value['image'] ),
			'image_price' => max( 0.0, round( (float) ( $value['image_price'] ?? 0 ), 2 ) ),
			'image_multi'       => ! empty( $value['image_multi'] ),
			'image_multi_price' => max( 0.0, round( (float) ( $value['image_multi_price'] ?? 0 ), 2 ) ),
		];
	}

	/** Plate key => extra charge, known plates only, in PLATE_TYPES order. */
	public static function sanitize_plates( $value ): array {
		$value  = is_array( $value ) ? $value : [];
		$plates = [];
		foreach ( array_keys( self::PLATE_TYPES ) as $key ) {
			if ( isset( $value[ $key ] ) && is_numeric( $value[ $key ] ) ) {
				$plates[ $key ] = max( 0.0, round( (float) $value[ $key ], 2 ) );
			}
		}
		return $plates;
	}

	/** The plates an item offers: [ [ key, name, blurb, price ], … ] (empty = no choice). */
	public static function get_plates( int $print_id ): array {
		$plates = [];
		foreach ( self::sanitize_plates( get_post_meta( $print_id, self::PLATES, true ) ) as $key => $price ) {
			$plates[] = [
				'key'   => $key,
				'name'  => self::PLATE_TYPES[ $key ][0],
				'blurb' => self::PLATE_TYPES[ $key ][1],
				'price' => $price,
			];
		}
		return $plates;
	}

	/** A plate key's customer-facing name ('' for none/unknown). */
	public static function plate_name( string $key ): string {
		return isset( self::PLATE_TYPES[ $key ] ) ? self::PLATE_TYPES[ $key ][0] : '';
	}

	/**
	 * The customer's plate pick checked against the item's offered
	 * plates: the key, '' when the item offers none, or a WP_Error.
	 * An item offering exactly one plate uses it without asking.
	 */
	public static function resolve_plate( int $print_id, $plate ) {
		$offered = self::sanitize_plates( get_post_meta( $print_id, self::PLATES, true ) );
		if ( ! $offered ) {
			return '';
		}

		$plate = is_scalar( $plate ) ? sanitize_key( (string) $plate ) : '';
		if ( 1 === count( $offered ) && '' === $plate ) {
			return (string) array_key_first( $offered );
		}
		if ( ! isset( $offered[ $plate ] ) ) {
			return new \WP_Error( 'yeffoprint_print_plate_missing', __( 'Pick a top & bottom finish.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}

		return $plate;
	}

	/** A plate's extra charge on this item at today's price (0 for none). */
	public static function plate_price( int $print_id, string $plate ): float {
		$offered = self::sanitize_plates( get_post_meta( $print_id, self::PLATES, true ) );
		return (float) ( $offered[ $plate ] ?? 0 );
	}

	public static function get_addons( int $print_id ): array {
		return self::sanitize_addons( get_post_meta( $print_id, self::ADDONS, true ) );
	}

	/**
	 * One entry per size, in admin order, each with the price it sells
	 * at, its own photo ('' when it uses the main photo) and its 3D case
	 * model key ('' for none).
	 */
	public static function get_size_options( int $print_id ): array {
		$base    = (float) get_post_meta( $print_id, self::PRICE, true );
		$prices  = self::sanitize_size_prices( get_post_meta( $print_id, self::SIZE_PRICES, true ) );
		$images  = self::sanitize_size_images( get_post_meta( $print_id, self::SIZE_IMAGES, true ) );
		$models  = self::sanitize_size_models( get_post_meta( $print_id, self::SIZE_MODELS, true ) );
		$known   = $models ? self::models() : [];
		$options = [];

		foreach ( self::get_sizes( $print_id ) as $size ) {
			$options[] = [
				'name'      => $size,
				'price'     => $prices[ $size ] ?? $base,
				'image_id'  => $images[ $size ] ?? 0,
				'image_url' => isset( $images[ $size ] ) ? (string) wp_get_attachment_image_url( $images[ $size ], 'large' ) : '',
				'model'     => isset( $models[ $size ], $known[ $models[ $size ] ] ) ? $models[ $size ] : '',
			];
		}

		return $options;
	}

	/** The picked size's own photo URL at the given image size, or '' to use the main photo. */
	public static function size_image_url( int $print_id, string $size, string $image_size = 'large' ): string {
		$images = self::sanitize_size_images( get_post_meta( $print_id, self::SIZE_IMAGES, true ) );
		return '' !== $size && isset( $images[ $size ] ) ? (string) wp_get_attachment_image_url( $images[ $size ], $image_size ) : '';
	}

	/** What the item sells at before colors and add-ons: the size's own price, else the base price. */
	public static function price_for_size( int $print_id, string $size ): float {
		if ( YeffoPrint_Print_Vault::settings( $print_id ) ) {
			return YeffoPrint_Print_Vault::price( $print_id, $size );
		}
		if ( YeffoPrint_Print_Bins::settings( $print_id ) ) {
			return YeffoPrint_Print_Bins::price( $print_id, $size );
		}
		if ( YeffoPrint_Print_Scan::settings( $print_id ) ) {
			return YeffoPrint_Print_Scan::price( $print_id, $size );
		}
		if ( YeffoPrint_Print_Kit::settings( $print_id ) ) {
			return YeffoPrint_Print_Kit::price( $print_id, $size );
		}

		foreach ( self::get_size_options( $print_id ) as $option ) {
			if ( $option['name'] === $size ) {
				return (float) $option['price'];
			}
		}

		return (float) get_post_meta( $print_id, self::PRICE, true );
	}

	/** @return array<string, float> Shipping option instance id => this item's price for it. */
	public static function get_shipping( int $print_id ): array {
		return self::sanitize_size_prices( get_post_meta( $print_id, self::SHIPPING, true ) );
	}

	/** The lowest price a customer can pay: the cheapest size, or the base price for an item without sizes. */
	public static function from_price( int $print_id ): float {
		if ( YeffoPrint_Print_Vault::settings( $print_id ) ) {
			return YeffoPrint_Print_Vault::from_price( $print_id );
		}
		if ( YeffoPrint_Print_Bins::settings( $print_id ) ) {
			return YeffoPrint_Print_Bins::from_price( $print_id );
		}
		if ( YeffoPrint_Print_Scan::settings( $print_id ) ) {
			return YeffoPrint_Print_Scan::from_price( $print_id );
		}
		if ( YeffoPrint_Print_Kit::settings( $print_id ) ) {
			return YeffoPrint_Print_Kit::from_price( $print_id );
		}

		$options = self::get_size_options( $print_id );
		if ( ! $options ) {
			return (float) get_post_meta( $print_id, self::PRICE, true );
		}

		$prices = array_filter( array_column( $options, 'price' ), static function ( $price ) {
			return $price > 0;
		} );

		return $prices ? (float) min( $prices ) : 0.0;
	}

	public static function get_slots( int $print_id ): array {
		return self::sanitize_slots( get_post_meta( $print_id, self::COLOR_SLOTS, true ) );
	}

	/**
	 * Every filament the shop sells, keyed by ID: the active ones with a spool
	 * on the Filament page (YeffoPrint_Filament_Stock::for_sale()). With $all,
	 * the other active ones too, as out of stock.
	 */
	public static function get_filaments( bool $all = false ): array {
		$posts = get_posts( [
			'post_type'      => 'yp_filament',
			'post_status'    => 'publish',
			'posts_per_page' => -1,
			'orderby'        => 'menu_order title',
			'order'          => 'ASC',
		] );

		$filaments = [];
		foreach ( $posts as $post ) {
			$listed = YeffoPrint_Filament_Stock::for_sale( $post->ID );
			if ( ! $listed && ! $all ) {
				continue;
			}
			$filaments[ $post->ID ] = self::filament_data( $post );
			if ( ! $listed ) {
				$filaments[ $post->ID ]['in_stock'] = false;
			}
		}

		return $filaments;
	}

	/** This item has colors to pick and the shop has none: it can't be ordered until a spool is added. */
	public static function no_colors( int $print_id ): bool {
		return self::get_slots( $print_id ) && ! array_filter( self::offered_filaments(), static fn( array $f ): bool => $f['in_stock'] );
	}

	public static function filament_data( \WP_Post $post ): array {
		$finish   = (string) get_post_meta( $post->ID, self::FINISH, true );
		$image_id = absint( get_post_meta( $post->ID, self::IMAGE, true ) );

		$name     = $post->post_title;
		$line     = (string) get_post_meta( $post->ID, self::LINE, true );

		return [
			'id'           => $post->ID,
			// Raw post_title, not get_the_title() — see class-custom-sticker-
			// controller.php's options() for the double-escape this avoids.
			'name'         => $name,
			'brand'        => (string) get_post_meta( $post->ID, self::BRAND, true ),
			'line'         => $line,
			'material'     => self::material( [ 'name' => $name, 'line' => $line ] ),
			'type'         => self::type( [ 'name' => $name, 'line' => $line ] ),
			'hex'          => self::sanitize_hex( get_post_meta( $post->ID, self::HEX, true ) ),
			'finish'       => isset( self::FINISHES[ $finish ] ) ? $finish : 'solid',
			'extra_charge' => (float) get_post_meta( $post->ID, self::EXTRA_CHARGE, true ),
			'in_stock'     => (bool) get_post_meta( $post->ID, self::IN_STOCK, true ),
			// Extra business days while it runs low (class-filament-orders.php). It can still be ordered.
			'wait_days'    => YeffoPrint_Filament_Orders::days( $post->ID ),
			'image_url'    => $image_id ? (string) wp_get_attachment_image_url( $image_id, 'medium_large' ) : '',
			'focus'        => self::sanitize_focus( get_post_meta( $post->ID, self::FOCUS, true ) ),
		];
	}

	/**
	 * How a filament reads on a cart line and an order: "Rose Gold Silk
	 * (Bambu Lab)", so the order names the exact spool to print with.
	 */
	public static function filament_label( array $filament ): string {
		return '' !== $filament['brand'] ? sprintf( '%s (%s)', $filament['name'], $filament['brand'] ) : $filament['name'];
	}

	/**
	 * Everything the product page needs in one shape: the item, its main
	 * photo, and each color choice with full data for every filament the
	 * item offers (drafted/deleted ones drop out).
	 */
	public static function get_item_payload( int $print_id ): ?array {
		$post = get_post( $print_id );
		if ( ! $post || 'yp_print' !== $post->post_type ) {
			return null;
		}

		$offered = self::offered_filaments();
		$colors  = array_values( $offered );
		$slots   = [];

		// With no filaments at all there are no choices to show, and 'sold_out' says why.
		foreach ( $colors ? self::get_slots( $print_id ) : [] as $slot ) {
			if ( ! isset( $offered[ $slot['default_id'] ] ) ) {
				$slot['default_id'] = self::first_available( $colors );
			}
			$slots[] = array_merge( $slot, [ 'colors' => $colors, 'piece' => self::piece( $print_id, $slot['name'], $slot['part'] ) ] );
		}

		$size_options = self::get_size_options( $print_id );
		$vault        = YeffoPrint_Print_Vault::settings( $print_id );
		$bins         = YeffoPrint_Print_Bins::settings( $print_id );
		$scan         = YeffoPrint_Print_Scan::settings( $print_id );
		$kit          = YeffoPrint_Print_Kit::settings( $print_id );

		return [
			'id'           => $post->ID,
			'title'        => $post->post_title,
			'price'        => (float) get_post_meta( $print_id, self::PRICE, true ),
			'from_price'   => self::from_price( $print_id ),
			'ships_in'     => (string) get_post_meta( $print_id, self::SHIPS_IN, true ),
			'image_url'    => (string) get_the_post_thumbnail_url( $print_id, 'large' ),
			'sizes'        => array_column( $size_options, 'name' ),
			'size_options' => $size_options,
			'addons'       => self::get_addons( $print_id ),
			'plates'       => self::get_plates( $print_id ),
			// Lid text / image print in the same filaments as the parts.
			'addon_colors' => $colors,
			// Slot prices and limits of a YeffoVault, null for any other item.
			'vault'        => $vault ? YeffoPrint_Print_Vault::page_payload( $print_id, $vault ) : null,
			// Sizes, patterns and prices of the stacking bins, null for any other item.
			'bins'         => $bins ? YeffoPrint_Print_Bins::page_payload( $print_id, $bins ) : null,
			// Which YeffoScan stand it is and its prices, null for any other item.
			'scan'         => $scan ? YeffoPrint_Print_Scan::page_payload( $print_id, $scan ) : null,
			// A customizable piece's options and words, null for any other item.
			'kit'          => $kit ? YeffoPrint_Print_Kit::page_payload( $print_id, $kit ) : null,
			'slots'        => $slots,
			'sold_out'     => self::no_colors( $print_id ),
		];
	}

	/**
	 * Validates a customer's picks against the item's live color choices
	 * and returns [ [ 'slot' => name, 'filament_id' => id, 'name' => color
	 * name, 'extra' => charge ], … ] in slot order, or a WP_Error.
	 *
	 * @param array $picks slot index => filament ID.
	 * @param array $skip  YeffoVault parts this case doesn't have (rings for slots it lacks, the front text's color without one).
	 */
	public static function resolve_picks( int $print_id, array $picks, array $skip = [] ) {
		$payload = self::get_item_payload( $print_id );
		if ( ! $payload ) {
			return new \WP_Error( 'yeffoprint_print_not_found', __( 'That item was not found.', 'yeffoprint-core' ), [ 'status' => 404 ] );
		}

		if ( $payload['sold_out'] ) {
			return new \WP_Error( 'yeffoprint_print_no_colors', __( 'No colors are available for this right now. Please check back soon.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}

		$resolved = [];
		foreach ( $payload['slots'] as $index => $slot ) {
			if ( '' !== $slot['part'] && in_array( $slot['part'], $skip, true ) ) {
				continue;
			}
			$filament_id = absint( $picks[ $index ] ?? 0 );
			$match       = null;
			foreach ( $slot['colors'] as $color ) {
				if ( $color['id'] === $filament_id ) {
					$match = $color;
					break;
				}
			}

			if ( ! $match ) {
				/* translators: %s: part name, e.g. "Base" */
				return new \WP_Error( 'yeffoprint_print_color_missing', sprintf( __( 'Pick a color for %s.', 'yeffoprint-core' ), $slot['name'] ), [ 'status' => 400 ] );
			}

			if ( ! $match['in_stock'] ) {
				/* translators: 1: color name, 2: part name */
				return new \WP_Error( 'yeffoprint_print_color_out', sprintf( __( '%1$s is out of stock. Pick another color for %2$s.', 'yeffoprint-core' ), $match['name'], $slot['name'] ), [ 'status' => 400 ] );
			}

			$pick = [
				'slot'        => $slot['name'],
				'filament_id' => $match['id'],
				'name'        => self::filament_label( $match ),
				'extra'       => $match['extra_charge'],
			];
			if ( '' !== $slot['part'] ) {
				$pick['part'] = $slot['part'];
			}
			$resolved[] = $pick;
		}

		return $resolved;
	}

	/**
	 * The customer's size pick checked against the item's live sizes:
	 * the size name, '' when the item has no sizes, or a WP_Error.
	 */
	public static function resolve_size( int $print_id, $size ) {
		if ( YeffoPrint_Print_Vault::settings( $print_id ) ) {
			return YeffoPrint_Print_Vault::resolve_size( $print_id, $size );
		}
		if ( YeffoPrint_Print_Bins::settings( $print_id ) ) {
			return YeffoPrint_Print_Bins::resolve_size( $size );
		}
		if ( YeffoPrint_Print_Scan::settings( $print_id ) ) {
			return YeffoPrint_Print_Scan::resolve_size( $print_id, $size );
		}
		if ( YeffoPrint_Print_Kit::settings( $print_id ) ) {
			return YeffoPrint_Print_Kit::resolve_size( $print_id, $size );
		}

		$sizes = self::get_sizes( $print_id );
		if ( ! $sizes ) {
			return '';
		}

		$size = is_scalar( $size ) ? sanitize_text_field( (string) $size ) : '';
		if ( ! in_array( $size, $sizes, true ) ) {
			return new \WP_Error( 'yeffoprint_print_size_missing', __( 'Pick a size.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}

		// A size with no price of its own on an item with no base price
		// would go in the cart for free.
		if ( self::price_for_size( $print_id, $size ) <= 0 ) {
			return new \WP_Error( 'yeffoprint_print_size_unpriced', __( "That size isn't available to order yet.", 'yeffoprint-core' ), [ 'status' => 400 ] );
		}

		return $size;
	}

	/**
	 * The customer's lid text / lid image checked against the item's
	 * live add-on switches, each with the filament color it prints in
	 * (the image is printed as a single-color design): [ 'text' =>
	 * string, 'text_color' => pick|null, 'image_id' => int,
	 * 'image_color' => pick|null ] ('' / 0 / null when not added), or a
	 * WP_Error. A pick is [ 'filament_id' => id, 'name' => color name ].
	 */
	/**
	 * How the customer placed their image: [ 'scale' => % of the fitted
	 * size, 'rotate' => degrees clockwise, 'mode' => 'single' (one
	 * filament) or 'match' (match the logo's colors), 'palette' => the
	 * logo's main colors as hex, picked in the browser ].
	 */
	public static function sanitize_image_style( $style ): array {
		$style   = is_array( $style ) ? $style : [];
		$palette = [];
		foreach ( array_slice( (array) ( $style['palette'] ?? [] ), 0, 8 ) as $hex ) {
			$hex = is_string( $hex ) ? sanitize_hex_color( $hex ) : '';
			if ( $hex ) {
				$palette[] = strtolower( $hex );
			}
		}
		$out = [
			'scale'   => max( 25, min( 200, (int) ( $style['scale'] ?? 100 ) ) ),
			'rotate'  => max( -180, min( 180, (int) ( $style['rotate'] ?? 0 ) ) ),
			'mode'    => 'match' === ( $style['mode'] ?? '' ) ? 'match' : 'single',
			'palette' => array_values( array_unique( $palette ) ),
		];
		// YeffoVault only: the filament each logo color prints in (0 = left out). See resolve_logo_matches().
		$matches = [];
		foreach ( array_slice( (array) ( $style['matches'] ?? [] ), 0, 8 ) as $match ) {
			$from = is_array( $match ) && is_string( $match['from'] ?? null ) ? sanitize_hex_color( $match['from'] ) : '';
			if ( $from && 7 === strlen( $from ) ) {
				$matches[] = [
					'from'        => strtolower( $from ),
					'filament_id' => absint( $match['filament_id'] ?? 0 ),
					'name'        => sanitize_text_field( (string) ( $match['name'] ?? '' ) ),
					'hex'         => self::sanitize_hex( $match['hex'] ?? '' ),
				];
			}
		}
		if ( $matches ) {
			$out['matches'] = $matches;
		}
		return $out;
	}

	public static function resolve_addons( int $print_id, $text, $image_id, $text_color = 0, $image_color = 0, $image_style = [] ) {
		$addons   = self::get_addons( $print_id );
		$text     = is_scalar( $text ) ? trim( sanitize_text_field( (string) $text ) ) : '';
		$image_id = absint( $image_id );
		$area     = $addons['area'];

		if ( '' !== $text ) {
			if ( ! $addons['text'] ) {
				return new \WP_Error( 'yeffoprint_print_addon_off', __( "This item doesn't offer custom text.", 'yeffoprint-core' ), [ 'status' => 400 ] );
			}
			if ( mb_strlen( $text ) > $addons['text_max'] ) {
				/* translators: %d: max characters */
				return new \WP_Error( 'yeffoprint_print_text_long', sprintf( __( 'Keep your text to %d characters or fewer.', 'yeffoprint-core' ), $addons['text_max'] ), [ 'status' => 400 ] );
			}
		}

		if ( $image_id ) {
			if ( ! $addons['image'] ) {
				return new \WP_Error( 'yeffoprint_print_addon_off', __( "This item doesn't offer a custom image.", 'yeffoprint-core' ), [ 'status' => 400 ] );
			}
			if ( 'attachment' !== get_post_type( $image_id ) ) {
				return new \WP_Error( 'yeffoprint_print_image_missing', __( 'Your image didn’t upload. Please try again.', 'yeffoprint-core' ), [ 'status' => 400 ] );
			}
		}

		$text_pick = null;
		if ( '' !== $text ) {
			/* translators: %s: where on the print, e.g. "lid" */
			$text_pick = self::resolve_addon_color( $print_id, $text_color, sprintf( __( 'your %s text', 'yeffoprint-core' ), $area ) );
			if ( is_wp_error( $text_pick ) ) {
				return $text_pick;
			}
		}

		$image_pick  = null;
		$image_style = $image_id ? self::sanitize_image_style( $image_style ) : null;
		if ( $image_style && 'match' === $image_style['mode'] && ! $addons['image_multi'] ) {
			return new \WP_Error( 'yeffoprint_print_addon_off', __( "This item doesn't offer matching your logo's colors. Pick one filament color for it.", 'yeffoprint-core' ), [ 'status' => 400 ] );
		}
		if ( $image_id && 'match' === $image_style['mode'] && YeffoPrint_Print_Vault::settings( $print_id ) ) {
			$matches = self::resolve_logo_matches( $print_id, $image_style['matches'] ?? [] );
			if ( is_wp_error( $matches ) ) {
				return $matches;
			}
			$image_style['matches'] = $matches;
		}
		if ( $image_id && 'match' !== $image_style['mode'] ) {
			/* translators: %s: where on the print, e.g. "lid" */
			$image_pick = self::resolve_addon_color( $print_id, $image_color, sprintf( __( 'your %s image', 'yeffoprint-core' ), $area ) );
			if ( is_wp_error( $image_pick ) ) {
				return $image_pick;
			}
		}

		return [
			'text'        => $text,
			'text_color'  => $text_pick,
			'image_id'    => $image_id,
			'image_color' => $image_pick,
			'image_style' => $image_style,
		];
	}

	/** A YeffoVault logo's filaments checked and named; the print file is built from them. */
	private static function resolve_logo_matches( int $print_id, array $matches ) {
		$filaments = self::get_filaments();
		$any       = false;
		foreach ( $matches as $i => $match ) {
			if ( ! $match['filament_id'] ) {
				$matches[ $i ]['name'] = '';
				$matches[ $i ]['hex']  = '';
				continue;
			}
			$pick = self::resolve_addon_color( $print_id, $match['filament_id'], __( 'your logo', 'yeffoprint-core' ) );
			if ( is_wp_error( $pick ) ) {
				return $pick;
			}
			$any                   = true;
			$matches[ $i ]['name'] = $pick['name'];
			$matches[ $i ]['hex']  = $filaments[ $match['filament_id'] ]['hex'];
		}
		if ( ! $any ) {
			return new \WP_Error( 'yeffoprint_print_logo_colors', __( 'We couldn’t match your logo’s colors. Upload a PNG, JPG or SVG, or pick one filament color for it.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}
		return $matches;
	}

	/** The filaments every item offers, for every part and for lid text and images, keyed by ID. */
	public static function offered_filaments(): array {
		return self::get_filaments();
	}

	/* ---------- Materials ----------
	 * PLA and PETG don't bond, so colors printed into one piece must all be
	 * the same material. Which choices share a piece: on a YeffoVault or a
	 * stacking bin its PIECES map; on any other item each choice is a piece of its own, and
	 * lid text and images print into the choice named like the add-on's
	 * area ("Lid"). print-product.js keeps the page's picks to the same
	 * rule; material_error() is what every order goes through.
	 */

	/** What a filament is made of, read from its name and line: "PETG Basic" => PETG. PLA unless it says otherwise. */
	public static function material( array $filament ): string {
		$text = $filament['name'] . ' ' . ( $filament['line'] ?? '' );
		foreach ( self::MATERIALS as $material => $pattern ) {
			if ( preg_match( $pattern, $text ) ) {
				return $material;
			}
		}
		return 'PLA';
	}

	/**
	 * The type a customer reads: material(), except that ASA isn't called ABS
	 * (they bond, so material() treats them alike) and carbon or glass fiber
	 * shows: "PLA-CF".
	 */
	public static function type( array $filament ): string {
		$text  = $filament['name'] . ' ' . ( $filament['line'] ?? '' );
		$type  = self::material( $filament );
		$type  = 'ABS' === $type && preg_match( '/\basa\b/i', $text ) ? 'ASA' : $type;
		$fiber = preg_match( '/\bcf\d*\b|carbon fib/i', $text ) ? '-CF' : ( preg_match( '/\bgf\d*\b|glass fib/i', $text ) ? '-GF' : '' );
		return $type . $fiber;
	}

	/** Pros and cons of the types among these filaments: type => [ good, watch ]. A fiber type without its own words uses its plain type's. */
	public static function type_guide( array $filaments ): array {
		$guide = [];
		foreach ( $filaments as $filament ) {
			if ( $filament['in_stock'] ) {
				$guide[ $filament['type'] ] = self::TYPES[ $filament['type'] ] ?? self::TYPES[ strtok( $filament['type'], '-' ) ];
			}
		}
		$order = array_flip( array_keys( self::TYPES ) );
		uksort( $guide, static fn( string $a, string $b ): int => ( $order[ $a ] ?? 99 ) <=> ( $order[ $b ] ?? 99 ) );
		return $guide;
	}

	/** The printed piece a color choice belongs to. Lid text and images are always part of the piece called 'lid'. */
	private static function piece( int $print_id, string $name, string $part ): string {
		if ( '' !== $part ) {
			return YeffoPrint_Print_Vault::PIECES[ $part ] ?? YeffoPrint_Print_Bins::PIECES[ $part ] ?? YeffoPrint_Print_Scan::PIECES[ $part ] ?? YeffoPrint_Print_Covers::PIECES[ $part ] ?? $part;
		}
		return 0 === strcasecmp( trim( $name ), trim( self::get_addons( $print_id )['area'] ) ) ? 'lid' : 'own:' . $name;
	}

	/**
	 * The in-stock filaments lid text or an image can print in on a lid of
	 * this filament: the lid's own material. Empty when the lid's own color
	 * is the only one, since nothing printed in it would show.
	 *
	 * @param int $lid_id 0 when the item has no color choice for that piece.
	 */
	public static function lid_filaments( int $lid_id ): array {
		$filaments = array_filter( self::offered_filaments(), static fn( array $f ): bool => $f['in_stock'] );
		if ( ! $lid_id ) {
			return $filaments;
		}
		$lid  = get_post( $lid_id );
		$lid  = $lid ? self::material( self::filament_data( $lid ) ) : 'PLA';
		$same = array_filter( $filaments, static fn( array $f ): bool => $f['material'] === $lid );
		return array_diff_key( $same, [ $lid_id => 1 ] ) ? $same : [];
	}

	/** The filament picked for the piece lid text and images print into, 0 when the item has no such choice. */
	public static function lid_pick( int $print_id, array $picks ): int {
		foreach ( $picks as $pick ) {
			if ( 'lid' === self::piece( $print_id, (string) $pick['slot'], (string) ( $pick['part'] ?? '' ) ) ) {
				return (int) $pick['filament_id'];
			}
		}
		return 0;
	}

	/**
	 * Null when every printed piece is one material, else what to change.
	 *
	 * @param array $picks  resolve_picks() result.
	 * @param array $addons resolve_addons() result.
	 */
	public static function material_error( int $print_id, array $picks, array $addons ): ?\WP_Error {
		$filaments = self::offered_filaments();
		$area      = self::get_addons( $print_id )['area'];
		$used      = []; // [ piece, what it's called, filament ID ]
		foreach ( $picks as $pick ) {
			$used[] = [ self::piece( $print_id, (string) $pick['slot'], (string) ( $pick['part'] ?? '' ) ), (string) $pick['slot'], (int) $pick['filament_id'] ];
		}
		/* translators: %s: where on the print, e.g. "lid" */
		$text  = sprintf( __( 'your %s text', 'yeffoprint-core' ), strtolower( $area ) );
		/* translators: %s: where on the print, e.g. "lid" */
		$image = sprintf( __( 'your %s image', 'yeffoprint-core' ), strtolower( $area ) );
		$used[] = [ 'lid', $text, (int) ( $addons['text_color']['filament_id'] ?? 0 ) ];
		$used[] = [ 'lid', $image, (int) ( $addons['image_color']['filament_id'] ?? 0 ) ];
		foreach ( $addons['image_style']['matches'] ?? [] as $match ) {
			$used[] = [ 'lid', $image, (int) $match['filament_id'] ];
		}

		$first = []; // piece => [ name, material, type ]
		foreach ( $used as [ $piece, $name, $id ] ) {
			if ( ! isset( $filaments[ $id ] ) ) {
				continue; // Nothing there, or resolve_picks() has already refused it.
			}
			$material = $filaments[ $id ]['material'];
			if ( ! isset( $first[ $piece ] ) ) {
				$first[ $piece ] = [ $name, $material, $filaments[ $id ]['type'] ];
			} elseif ( $first[ $piece ][1] !== $material ) {
				return new \WP_Error(
					'yeffoprint_print_materials',
					/* translators: 1: part, e.g. "Lid", 2: its material, e.g. "PETG", 3: other part, 4: its material */
					sprintf( __( '%1$s is %2$s and %3$s is %4$s. They print as one piece, and those two don’t stick to each other. Pick the same material for both.', 'yeffoprint-core' ), $first[ $piece ][0], $first[ $piece ][2], $name, $filaments[ $id ]['type'] ),
					[ 'status' => 400 ]
				);
			}
		}

		$lid = self::lid_pick( $print_id, $picks );
		if ( $lid && isset( $filaments[ $lid ] ) && ( '' !== $addons['text'] || $addons['image_id'] ) && ! self::lid_filaments( $lid ) ) {
			return new \WP_Error(
				'yeffoprint_print_materials',
				/* translators: 1: filament name, 2: material, 3: where on the print, e.g. "lid" */
				sprintf( __( '%1$s is our only %2$s filament, so text or an image on the %3$s wouldn’t show. Pick another %3$s color, or leave the text and image off.', 'yeffoprint-core' ), $filaments[ $lid ]['name'], $filaments[ $lid ]['type'], strtolower( $area ) ),
				[ 'status' => 400 ]
			);
		}
		return null;
	}

	/**
	 * The color a part starts in when its own default isn't sold: an in-stock
	 * solid PLA, else any in-stock PLA, else any in-stock one. PLA because
	 * it's most of what the shop has: a lid starting in the only ASA color
	 * would take no text, logo or contrasting lines.
	 */
	public static function first_available( array $colors ): int {
		$best = [ -1, $colors[0]['id'] ?? 0 ];
		foreach ( $colors as $color ) {
			$score = $color['in_stock'] ? 1 + ( 'PLA' === $color['material'] ? 2 + ( 'solid' === $color['finish'] ? 1 : 0 ) : 0 ) : -1;
			if ( $score > $best[0] ) {
				$best = [ $score, $color['id'] ];
			}
		}
		return $best[1];
	}

	/** An add-on's color: any in-stock filament this item offers for it. */
	private static function resolve_addon_color( int $print_id, $filament_id, string $what ) {
		$filaments   = self::offered_filaments();
		$filament_id = absint( $filament_id );

		if ( ! isset( $filaments[ $filament_id ] ) ) {
			/* translators: %s: e.g. "your lid text" */
			return new \WP_Error( 'yeffoprint_print_color_missing', sprintf( __( 'Pick a color for %s.', 'yeffoprint-core' ), $what ), [ 'status' => 400 ] );
		}

		if ( ! $filaments[ $filament_id ]['in_stock'] ) {
			/* translators: 1: color name, 2: e.g. "your lid text" */
			return new \WP_Error( 'yeffoprint_print_color_out', sprintf( __( '%1$s is out of stock. Pick another color for %2$s.', 'yeffoprint-core' ), $filaments[ $filament_id ]['name'], $what ), [ 'status' => 400 ] );
		}

		return [
			'filament_id' => $filament_id,
			'name'        => self::filament_label( $filaments[ $filament_id ] ),
		];
	}

	/**
	 * "Lid text" / "Lid image" rows for a cart line's add-ons, for the
	 * cart, drawer and order screens: [ [ 'label', 'value', 'url' ], … ].
	 * The image row's value is the file name and its url the upload.
	 */
	public static function addon_rows( int $print_id, array $cart_item ): array {
		$area     = ucfirst( self::get_addons( $print_id )['area'] );
		$text     = (string) ( $cart_item[ YeffoPrint_Cart_Item_Keys::PRINT_TEXT ] ?? '' );
		$image_id = (int) ( $cart_item[ YeffoPrint_Cart_Item_Keys::PRINT_IMAGE ] ?? 0 );
		$rows     = [];

		$design = (string) ( $cart_item[ YeffoPrint_Cart_Item_Keys::PRINT_DESIGN ]['name'] ?? '' );
		if ( '' !== $design ) {
			$rows[]   = [ 'label' => __( 'Design', 'yeffoprint-core' ), 'value' => $design, 'url' => '' ];
			$image_id = 0; // Its lid picture is ours, not something the customer added.
		}

		$plate = self::plate_name( (string) ( $cart_item[ YeffoPrint_Cart_Item_Keys::PRINT_PLATE ] ?? '' ) );
		if ( '' !== $plate ) {
			$rows[] = [ 'label' => __( 'Top & bottom finish', 'yeffoprint-core' ), 'value' => $plate, 'url' => '' ];
		}

		$text_color  = (array) ( $cart_item[ YeffoPrint_Cart_Item_Keys::PRINT_TEXT_COLOR ] ?? [] );
		$image_color = (array) ( $cart_item[ YeffoPrint_Cart_Item_Keys::PRINT_IMAGE_COLOR ] ?? [] );
		$image_style = isset( $cart_item[ YeffoPrint_Cart_Item_Keys::PRINT_IMAGE_STYLE ] ) ? self::sanitize_image_style( $cart_item[ YeffoPrint_Cart_Item_Keys::PRINT_IMAGE_STYLE ] ) : null;

		$front = (string) ( $cart_item[ YeffoPrint_Cart_Item_Keys::PRINT_FRONT_TEXT ] ?? '' );
		if ( '' !== $front ) {
			$rows[] = [ 'label' => YeffoPrint_Print_Bins::settings( $print_id ) ? __( 'Name on the sides', 'yeffoprint-core' ) : __( 'Front text', 'yeffoprint-core' ), 'value' => $front, 'url' => '' ];
		}

		$scan = $cart_item[ YeffoPrint_Cart_Item_Keys::PRINT_SCAN ] ?? null;
		if ( $scan ) {
			$rows = array_merge( $rows, YeffoPrint_Print_Scan::rows( $scan, $scan['kind'] ) );
		}

		$kit = $cart_item[ YeffoPrint_Cart_Item_Keys::PRINT_KIT ] ?? null;
		if ( $kit ) {
			$rows = array_merge( $rows, YeffoPrint_Print_Kit::rows( $kit ) );
		}

		$photo = $cart_item[ YeffoPrint_Cart_Item_Keys::PRINT_PHOTO ] ?? null;
		if ( $photo ) {
			$url    = (string) wp_get_attachment_url( $photo['image_id'] );
			$rows[] = [ 'label' => __( 'Photo lid', 'yeffoprint-core' ), 'value' => $url ? wp_basename( $url ) : __( 'Uploaded photo', 'yeffoprint-core' ), 'url' => $url ];
		}

		if ( '' !== $text ) {
			/* translators: %s: where on the print, e.g. "Lid" */
			$rows[] = [ 'label' => sprintf( __( '%s text', 'yeffoprint-core' ), $area ), 'value' => $text, 'url' => '' ];
			if ( ! empty( $text_color['name'] ) ) {
				/* translators: %s: where on the print, e.g. "Lid" */
				$rows[] = [ 'label' => sprintf( __( '%s text color', 'yeffoprint-core' ), $area ), 'value' => (string) $text_color['name'], 'url' => '' ];
			}
		}

		if ( $image_id ) {
			$url    = (string) wp_get_attachment_url( $image_id );
			/* translators: %s: where on the print, e.g. "Lid" */
			$rows[] = [ 'label' => sprintf( __( '%s image', 'yeffoprint-core' ), $area ), 'value' => $url ? wp_basename( $url ) : __( 'Uploaded image', 'yeffoprint-core' ), 'url' => $url ];
			if ( $image_style && 'match' === $image_style['mode'] ) {
				$names  = array_unique( array_filter( array_column( $image_style['matches'] ?? [], 'name' ) ) );
				$colors = $image_style['palette'] ? ' (' . implode( ', ', $image_style['palette'] ) . ')' : '';
				/* translators: %s: where on the print, e.g. "Lid" */
				$rows[] = [ 'label' => sprintf( __( '%s image colors', 'yeffoprint-core' ), $area ), 'value' => $names ? implode( ', ', $names ) : __( 'Match the logo colors', 'yeffoprint-core' ) . $colors, 'url' => '' ];
			} elseif ( ! empty( $image_color['name'] ) ) {
				/* translators: %s: where on the print, e.g. "Lid" */
				$rows[] = [ 'label' => sprintf( __( '%s image color', 'yeffoprint-core' ), $area ), 'value' => (string) $image_color['name'], 'url' => '' ];
			}
			if ( $image_style && ( 100 !== $image_style['scale'] || 0 !== $image_style['rotate'] ) ) {
				$place = sprintf( /* translators: %d: percent */ __( '%d%% size', 'yeffoprint-core' ), $image_style['scale'] );
				if ( 0 !== $image_style['rotate'] ) {
					/* translators: %d: degrees */
					$place .= ', ' . sprintf( __( 'rotated %d° clockwise', 'yeffoprint-core' ), $image_style['rotate'] );
				}
				/* translators: %s: where on the print, e.g. "Lid" */
				$rows[] = [ 'label' => sprintf( __( '%s image placement', 'yeffoprint-core' ), $area ), 'value' => $place, 'url' => '' ];
			}
		}

		return $rows;
	}

	/** Add-on charges for what the customer added, at today's prices. */
	public static function addons_price( int $print_id, string $text, int $image_id, string $image_mode = 'single' ): float {
		$addons = self::get_addons( $print_id );
		$price  = 0.0;

		if ( '' !== $text && $addons['text'] ) {
			$price += $addons['text_price'];
		}
		if ( $image_id && $addons['image'] ) {
			$price += $addons['image_price'];
			if ( 'match' === $image_mode && $addons['image_multi'] ) {
				$price += $addons['image_multi_price'];
			}
		}

		return $price;
	}

	/**
	 * The size's price (or base price) plus every picked color's extra
	 * charge plus any lid text / image charge, per item — read live,
	 * never cached in the cart. $design = a YeffoVault's PRINT_DESIGN,
	 * $photo = its PRINT_PHOTO.
	 */
	public static function unit_price( int $print_id, array $picks, string $size = '', string $text = '', int $image_id = 0, string $plate = '', string $image_mode = 'single', string $front_text = '', ?array $design = null, ?array $photo = null ): float {
		$price = self::price_for_size( $print_id, $size ) + YeffoPrint_Vault_Photo::price( $photo ) + YeffoPrint_Print_Vault::front_price( $print_id, $front_text ) + YeffoPrint_Print_Bins::name_price( $print_id, $size, $front_text ) + self::plate_price( $print_id, $plate );

		// A special design is one price: its lid picture and filaments are in it.
		if ( $design ) {
			return round( $price + YeffoPrint_Vault_Designs::price( $design ), 2 );
		}
		$price += self::addons_price( $print_id, $text, $image_id, $image_mode );

		foreach ( $picks as $pick ) {
			$filament_id = absint( $pick['filament_id'] ?? 0 );
			if ( $filament_id && 'yp_filament' === get_post_type( $filament_id ) ) {
				$price += (float) get_post_meta( $filament_id, self::EXTRA_CHARGE, true );
			}
		}

		return round( $price, 2 );
	}
}
