<?php
/**
 * YeffoPrint theme bootstrap.
 *
 * Presentation-only setup. Business logic (pricing, templates, orders,
 * proofs) lives entirely in the yeffoprint-core plugin — see
 * docs/ARCHITECTURE.md §1 for the split.
 */

defined( 'ABSPATH' ) || exit;

add_action( 'after_setup_theme', function () {
	add_theme_support( 'woocommerce' );
	add_theme_support( 'wp-block-styles' );
	add_theme_support( 'responsive-embeds' );
	add_theme_support( 'editor-styles' );
	add_theme_support( 'html5', [ 'search-form', 'comment-form', 'comment-list', 'gallery', 'caption', 'script', 'style' ] );
	add_theme_support( 'custom-logo', [
		'height'      => 48,
		'width'       => 160,
		'flex-height' => true,
		'flex-width'  => true,
	] );
} );

/**
 * Global presentation assets: component styles + header/drawer behavior.
 * Business logic never lives here — see docs/ARCHITECTURE.md §1.
 */
/**
 * A content hash of the asset file itself, not the theme's declared
 * style.css Version — busts every browser/CDN/host cache automatically
 * whenever the file's actual bytes change, rather than depending on
 * remembering to bump a version string by hand. That manual version
 * was never once bumped across dozens of CSS/JS-only changes in this
 * theme's history, meaning every one of them risked being served stale
 * from cache indefinitely — exactly the "the fix is live but I don't
 * see it" symptom this replaces.
 *
 * A content hash rather than filemtime() on purpose: some git-based
 * deploy tools don't reliably bump a file's modified-time on checkout
 * (only truly-changed files, or none, depending on how the sync is
 * done), which would silently reintroduce the same stale-cache problem
 * for any deploy path where mtimes aren't trustworthy. Hashing the
 * actual bytes has no such dependency — it changes if and only if the
 * file's content did, regardless of how it got onto the server.
 */
function yeffoprint_asset_version( string $relative_path ) {
	$path = get_theme_file_path( $relative_path );
	if ( ! file_exists( $path ) ) {
		return wp_get_theme()->get( 'Version' );
	}

	$hash = md5_file( $path );
	return $hash ? substr( $hash, 0, 12 ) : (string) filemtime( $path );
}

/**
 * The label designer's shared Size/Material/Quantity pickers
 * (assets/js/label-pickers.js + assets/css/label-pickers.css), used by
 * both the Template page's configurator and the custom label form —
 * each of those enqueues its own script with this as a dependency.
 */
function yeffoprint_register_label_pickers(): void {
	wp_enqueue_style(
		'yeffoprint-label-pickers',
		get_theme_file_uri( 'assets/css/label-pickers.css' ),
		[ 'yeffoprint-global' ],
		yeffoprint_asset_version( 'assets/css/label-pickers.css' )
	);

	wp_register_script(
		'yeffoprint-label-pickers',
		get_theme_file_uri( 'assets/js/label-pickers.js' ),
		[],
		yeffoprint_asset_version( 'assets/js/label-pickers.js' ),
		[ 'strategy' => 'defer' ]
	);
}

/**
 * Compound spell-check + the required "I've double-checked my label
 * details" box (assets/js/label-proofing.js + assets/css/label-
 * proofing.css), used by the Template page's configurator and the
 * custom label form (and the Label Designer it lazy-loads). The
 * Compound List comes from the plugin (Catalog → Compound List).
 */
function yeffoprint_register_label_proofing(): void {
	wp_enqueue_style(
		'yeffoprint-label-proofing',
		get_theme_file_uri( 'assets/css/label-proofing.css' ),
		[ 'yeffoprint-global' ],
		yeffoprint_asset_version( 'assets/css/label-proofing.css' )
	);

	wp_register_script(
		'yeffoprint-label-proofing',
		get_theme_file_uri( 'assets/js/label-proofing.js' ),
		[],
		yeffoprint_asset_version( 'assets/js/label-proofing.js' ),
		[ 'strategy' => 'defer' ]
	);

	wp_localize_script(
		'yeffoprint-label-proofing',
		'yeffoprintLabelProofing',
		class_exists( 'YeffoPrint_Compound_List' ) ? YeffoPrint_Compound_List::storefront_payload() : [ 'enabled' => false, 'compounds' => [] ]
	);
	// "Upload your COA" next to every label QR box (coa-upload.js,
	// class-coa-links.php). Same two pages, so it rides along here.
	if ( class_exists( 'YeffoPrint_Coa_Links' ) ) {
		wp_enqueue_style(
			'yeffoprint-coa-upload',
			get_theme_file_uri( 'assets/css/coa-upload.css' ),
			[ 'yeffoprint-global' ],
			yeffoprint_asset_version( 'assets/css/coa-upload.css' )
		);
		wp_enqueue_script(
			'yeffoprint-coa-upload',
			get_theme_file_uri( 'assets/js/coa-upload.js' ),
			[],
			yeffoprint_asset_version( 'assets/js/coa-upload.js' ),
			[ 'strategy' => 'defer' ]
		);
		wp_localize_script( 'yeffoprint-coa-upload', 'yeffoprintCoa', [
			'restUrl'  => esc_url_raw( rest_url( 'yeffoprint-core/v1/' ) ),
			'nonce'    => is_user_logged_in() ? wp_create_nonce( 'wp_rest' ) : '',
			'homeUrl'  => trailingslashit( home_url() ),
			'host'     => (string) wp_parse_url( home_url(), PHP_URL_HOST ),
			'loggedIn' => is_user_logged_in(),
		] );
	}
}

/**
 * The Reconstitution Calculator page's URL, or '' while that page
 * doesn't exist yet — the configurator's and Label Designer's
 * reconstitution/dose tip links to it, and simply drops the link
 * rather than pointing at a 404 if this ships first.
 */
function yeffoprint_reconstitution_calculator_url(): string {
	// The calculator page now sends people to the Dose Tracker's
	// Calculator tab (class-calculator-app.php), so link there directly.
	return esc_url_raw( home_url( '/tracker/?tab=calc' ) );
}

add_filter( 'wp_resource_hints', function ( $urls, $relation_type ) {
	if ( 'preconnect' === $relation_type ) {
		$urls[] = [ 'href' => 'https://fonts.gstatic.com', 'crossorigin' ];
	}
	return $urls;
}, 10, 2 );

/**
 * Direct report: the "Pay for order" page read as floating, title-less
 * blank space above the order table — page-checkout.html (the Checkout
 * page's own template) has no page-title block at all, by design, since
 * the normal Checkout Blocks flow never needed one. This page is the one
 * exception: it's reached cold, from an email or a retry link, so it
 * needs to actually say what it is. There's no hook in WooCommerce's own
 * checkout/form-pay.php early enough to inject a heading via an action,
 * so this prepends one to the_content() instead, gated tightly to this
 * one endpoint so every other page (including the normal Checkout page
 * itself) is untouched.
 */
add_filter( 'the_content', function ( $content ) {
	if ( ! is_main_query() || ! function_exists( 'is_checkout_pay_page' ) || ! is_checkout_pay_page() ) {
		return $content;
	}

	return '<h1 class="yp-pay-page-heading">' . esc_html__( 'Complete Your Payment', 'yeffoprint' ) . '</h1>' . $content;
} );

add_action( 'wp_enqueue_scripts', function () {
	// theme.json declares Geist/Inter/IBM Plex Mono as the brand's font
	// stack, but nothing actually loaded those files — every page was
	// silently falling back to each visitor's OS default sans-serif.
	// Google Fonts serves all three; the system-font fallback chain
	// already on each theme.json family stays in place for the brief
	// window before this loads (or if the CDN is unreachable).
	wp_enqueue_style(
		'yeffoprint-fonts',
		'https://fonts.googleapis.com/css2?family=Geist:wght@500;600;700;800&family=Inter:wght@400;500;600&family=IBM+Plex+Mono:wght@500;600&display=swap',
		[],
		null
	);

	wp_enqueue_style(
		'yeffoprint-global',
		get_theme_file_uri( 'assets/css/global.css' ),
		[ 'yeffoprint-fonts' ],
		yeffoprint_asset_version( 'assets/css/global.css' )
	);

	// Homepage/storefront section styling — kept separate from
	// global.css so that file stays scoped to header/footer/drawer/
	// form/button chrome. See docs/ARCHITECTURE.md §9.
	wp_enqueue_style(
		'yeffoprint-patterns',
		get_theme_file_uri( 'assets/css/patterns.css' ),
		[ 'yeffoprint-global' ],
		yeffoprint_asset_version( 'assets/css/patterns.css' )
	);

	wp_enqueue_script(
		'yeffoprint-site',
		get_theme_file_uri( 'assets/js/site.js' ),
		[],
		yeffoprint_asset_version( 'assets/js/site.js' ),
		[ 'strategy' => 'defer' ]
	);

	// Recently viewed templates — records on singular, rail reads cookie in PHP.
	if ( is_singular( 'yp_template' ) || is_post_type_archive( 'yp_template' ) ) {
		wp_enqueue_script(
			'yeffoprint-recently-viewed',
			get_theme_file_uri( 'assets/js/recently-viewed.js' ),
			[],
			yeffoprint_asset_version( 'assets/js/recently-viewed.js' ),
			[ 'strategy' => 'defer' ]
		);
		wp_localize_script( 'yeffoprint-recently-viewed', 'yeffoprintRecentlyViewed', [
			'templateId' => is_singular( 'yp_template' ) ? (int) get_the_ID() : 0,
		] );
	}

	wp_enqueue_script(
		'yeffoprint-search',
		get_theme_file_uri( 'assets/js/search.js' ),
		[],
		yeffoprint_asset_version( 'assets/js/search.js' ),
		[ 'strategy' => 'defer' ]
	);

	wp_localize_script( 'yeffoprint-search', 'yeffoprintSearch', [
		'restUrl' => esc_url_raw( rest_url( 'wp/v2/yp_template' ) ),
	] );

	// On-site chat widget (direct request, following the Telegram bot's
	// own launch) — site-wide, not template-gated, same "the header/cart
	// icon are everywhere" reasoning as yeffoprint-site above. Gated on
	// the Telegram bot's own on/off switch (Settings → Telegram Bot):
	// this widget answers with that bot's exact same brain
	// (class-web-chat-controller.php calls YeffoPrint_Telegram_Message_
	// Handler::handle() directly), so turning the bot off turns this off
	// too rather than leaving a widget that quietly still works while
	// looking like it's part of a "disabled" feature.
	if ( class_exists( 'YeffoPrint_Telegram_Settings' ) && YeffoPrint_Telegram_Settings::is_enabled() ) {
		wp_enqueue_style(
			'yeffoprint-web-chat-widget',
			get_theme_file_uri( 'assets/css/web-chat-widget.css' ),
			[ 'yeffoprint-global' ],
			yeffoprint_asset_version( 'assets/css/web-chat-widget.css' )
		);

		wp_enqueue_script(
			'yeffoprint-web-chat-widget',
			get_theme_file_uri( 'assets/js/web-chat-widget.js' ),
			[],
			yeffoprint_asset_version( 'assets/js/web-chat-widget.js' ),
			[ 'strategy' => 'defer' ]
		);

		wp_localize_script( 'yeffoprint-web-chat-widget', 'yeffoprintWebChat', [
			'restUrl'      => esc_url_raw( rest_url( 'yeffoprint-core/v1/' ) ),
			// guest_or_nonced_write() (class-rest-security.php) only ever
			// checks this for a logged-in request — sent unconditionally
			// since a guest visitor can start chatting, then log in
			// (My Account, a different tab) without a page reload.
			'nonce'        => wp_create_nonce( 'wp_rest' ),
			'greeting'     => __( "Hi! I'm YeffoBot. Ask me about labels, stickers, food labels, 3D prints, web design or YeffoHealth, or send your order number and email to check an order.", 'yeffoprint' ),
			'status'       => __( 'Online · answers right away', 'yeffoprint' ),
			// The robot launcher Jeff sent 2026-12-08 (with its CMYK ring),
			// and the same robot cropped inside the ring for small avatars.
			'mascotUrl'    => esc_url_raw( get_theme_file_uri( 'assets/images/yeffobot-launcher.webp' ) ),
			'avatarUrl'    => esc_url_raw( get_theme_file_uri( 'assets/images/yeffobot-avatar.webp' ) ),
			// Starter buttons under the greeting. Each sends `text` as if
			// typed, so it must match a keyword in class-telegram-faq.php.
			'quickReplies' => [
				[ 'label' => __( '📦 Track my order', 'yeffoprint' ), 'text' => __( 'Where is my order?', 'yeffoprint' ) ],
				[ 'label' => __( '🏷️ Label prices', 'yeffoprint' ), 'text' => __( 'How much do labels cost?', 'yeffoprint' ) ],
				[ 'label' => __( '✨ Stickers', 'yeffoprint' ), 'text' => __( 'Tell me about stickers', 'yeffoprint' ) ],
				[ 'label' => __( '🍯 Food labels', 'yeffoprint' ), 'text' => __( 'Tell me about food labels', 'yeffoprint' ) ],
				[ 'label' => __( '🖨️ 3D prints', 'yeffoprint' ), 'text' => __( 'Tell me about 3D prints', 'yeffoprint' ) ],
				[ 'label' => __( '💻 Web design', 'yeffoprint' ), 'text' => __( 'Tell me about web design', 'yeffoprint' ) ],
				[ 'label' => __( '🚚 Shipping', 'yeffoprint' ), 'text' => __( 'How much is shipping?', 'yeffoprint' ) ],
				[ 'label' => __( '❓ Everything else', 'yeffoprint' ), 'text' => __( 'What can you help with?', 'yeffoprint' ) ],
			],
			// "Prefer a person?" links under the chat box (same as the footer).
			'contact'      => [
				'telegram' => 'https://t.me/senoryeffo',
				'whatsapp' => 'https://wa.me/12538304840',
				'page'     => esc_url_raw( home_url( '/contact/' ) ),
			],
		] );
	}

	// Cart drawer data — global (the cart icon/drawer live in the
	// header on every page), not just on the configurator screen.
	if ( function_exists( 'WC' ) ) {
		wp_localize_script( 'yeffoprint-site', 'yeffoprintCart', [
			'restUrl' => esc_url_raw( rest_url( 'yeffoprint-core/v1/' ) ),
			// Without it a logged-in shopper's drawer refresh is read as
			// logged out (WP ignores the auth cookie on REST calls with no
			// nonce) and shows the empty guest cart instead of theirs.
			'nonce'   => wp_create_nonce( 'wp_rest' ),
		] );
	}

	// 3D Prints: the /3d-prints/ grid and each item's product page.
	if ( is_singular( 'yp_print' ) || is_post_type_archive( 'yp_print' ) ) {
		wp_enqueue_style(
			'yeffoprint-prints',
			get_theme_file_uri( 'assets/css/prints.css' ),
			[ 'yeffoprint-global' ],
			yeffoprint_asset_version( 'assets/css/prints.css' )
		);
	}

	if ( is_singular( 'yp_print' ) ) {
		// Stacking bins: print-bins.js runs first and hands print-product.js the size and price.
		$print_bins = class_exists( 'YeffoPrint_Print_Bins' ) && YeffoPrint_Print_Bins::settings( (int) get_queried_object_id() );
		// So does print-scan.js for a YeffoScan stand.
		$print_scan = ! $print_bins && class_exists( 'YeffoPrint_Print_Scan' ) && YeffoPrint_Print_Scan::settings( (int) get_queried_object_id() );
		$print_kit  = ! $print_bins && ! $print_scan && class_exists( 'YeffoPrint_Print_Kit' ) && YeffoPrint_Print_Kit::settings( (int) get_queried_object_id() ); // Name signs, price stands and the like.
		$print_own  = $print_bins ? 'print-bins' : ( $print_scan ? 'print-scan' : ( $print_kit ? 'print-kit' : '' ) );
		if ( $print_own ) {
			foreach ( [ 'vault-preview' => [], $print_own => [ 'yeffoprint-vault-preview' ] ] as $script => $needs ) {
				wp_enqueue_script( 'yeffoprint-' . $script, get_theme_file_uri( 'assets/js/' . $script . '.js' ), $needs, yeffoprint_asset_version( 'assets/js/' . $script . '.js' ), [ 'strategy' => 'defer' ] );
			}
			wp_localize_script( 'yeffoprint-' . $print_own, 'yeffoprintVault', array_merge( YeffoPrint_Print_Vault::script_config(), [
				'threeUrl' => add_query_arg( 'ver', '0.160.1', get_theme_file_uri( 'assets/vendor/three/three.module.min.js' ) ),
				'photo'    => add_query_arg( 'ver', (string) filemtime( get_theme_file_path( 'assets/images/print-3d-desk.jpg' ) ), get_theme_file_uri( 'assets/images/print-3d-desk.jpg' ) ),
			] ) );
		}
		wp_enqueue_script(
			'yeffoprint-print-product',
			get_theme_file_uri( 'assets/js/print-product.js' ),
			$print_own ? [ 'yeffoprint-site', 'yeffoprint-' . $print_own ] : [ 'yeffoprint-site' ],
			yeffoprint_asset_version( 'assets/js/print-product.js' ),
			[ 'strategy' => 'defer' ]
		);

		// Same stale-nonce-from-a-cached-page risk as the configurator
		// below — see that comment.
		if ( is_user_logged_in() ) {
			nocache_headers();
		}

		wp_localize_script( 'yeffoprint-print-product', 'yeffoprintPrint', [
			'restUrl' => esc_url_raw( rest_url( 'yeffoprint-core/v1/' ) ),
			'nonce'   => wp_create_nonce( 'wp_rest' ),
		] );

		// Live 3D case preview, only on items with a size that has a case
		// model (assets/models/cases). three.js loads only when it shows.
		$print_models = class_exists( 'YeffoPrint_Print_Meta' ) ? YeffoPrint_Print_Meta::item_model_urls( (int) get_queried_object_id() ) : [];
		// YeffoVault: the case is built in the browser from the slot counts and
		// colors (yeffoprint-core's assets/vault), then drawn by vault-preview.js.
		$print_vault = class_exists( 'YeffoPrint_Print_Vault' ) ? YeffoPrint_Print_Vault::settings( (int) get_queried_object_id() ) : null;
		if ( $print_vault ) {
			foreach ( [ 'print-photo', 'vault-preview', 'print-vault' ] as $script ) {
				wp_enqueue_script(
					'yeffoprint-' . $script,
					get_theme_file_uri( 'assets/js/' . $script . '.js' ),
					[ 'print-photo' => [ 'yeffoprint-print-product' ], 'print-vault' => [ 'yeffoprint-print-photo', 'yeffoprint-vault-preview' ] ][ $script ] ?? [],
					yeffoprint_asset_version( 'assets/js/' . $script . '.js' ),
					[ 'strategy' => 'defer' ]
				);
			}
			wp_localize_script( 'yeffoprint-print-photo', 'yeffoprintVault', array_merge( YeffoPrint_Print_Vault::script_config(), [
				'style'    => $print_vault['style'],
				'holds'    => $print_vault['holds'],
				'threeUrl' => add_query_arg( 'ver', '0.160.1', get_theme_file_uri( 'assets/vendor/three/three.module.min.js' ) ),
				'photo'    => add_query_arg( 'ver', (string) filemtime( get_theme_file_path( 'assets/images/print-3d-desk.jpg' ) ), get_theme_file_uri( 'assets/images/print-3d-desk.jpg' ) ),
			] ) );
		} elseif ( $print_models ) {
			wp_enqueue_script(
				'yeffoprint-print-3d',
				get_theme_file_uri( 'assets/js/print-3d.js' ),
				[ 'yeffoprint-print-product' ],
				yeffoprint_asset_version( 'assets/js/print-3d.js' ),
				[ 'strategy' => 'defer' ]
			);
			wp_localize_script( 'yeffoprint-print-3d', 'yeffoprintPrint3d', [
				'threeUrl' => add_query_arg( 'ver', '0.160.1', get_theme_file_uri( 'assets/vendor/three/three.module.min.js' ) ),
				'models'   => $print_models,
				// Desk photo behind the 3D case (Jeff picked it 2026-12-10).
				'backdrop' => [
					'photo' => add_query_arg( 'ver', (string) filemtime( get_theme_file_path( 'assets/images/print-3d-desk.jpg' ) ), get_theme_file_uri( 'assets/images/print-3d-desk.jpg' ) ),
				],
			] );
		}
	}

	if ( is_singular( 'yp_template' ) ) {
		wp_enqueue_style(
			'yeffoprint-configurator',
			get_theme_file_uri( 'assets/css/configurator.css' ),
			[ 'yeffoprint-global' ],
			yeffoprint_asset_version( 'assets/css/configurator.css' )
		);

		yeffoprint_register_label_pickers();
		yeffoprint_register_label_proofing();

		// Vial View in 3D: the live label on a real-looking vial. Small;
		// it loads three.js (assets/vendor/three) only when that view opens.
		wp_register_script(
			'yeffoprint-vial-3d',
			get_theme_file_uri( 'assets/js/vial-3d.js' ),
			[],
			yeffoprint_asset_version( 'assets/js/vial-3d.js' ),
			[ 'strategy' => 'defer' ]
		);

		wp_enqueue_script(
			'yeffoprint-configurator',
			get_theme_file_uri( 'assets/js/configurator.js' ),
			// SVG templates' live renderer ships with the plugin
			// (class-label-svg.php); only depended on when registered, so
			// the theme still loads against an older plugin.
			array_merge(
				[ 'yeffoprint-label-pickers', 'yeffoprint-label-proofing', 'yeffoprint-vial-3d' ],
				wp_script_is( 'yeffoprint-label-svg', 'registered' ) ? [ 'yeffoprint-label-svg', 'yeffoprint-label-colors' ] : [],
				wp_script_is( 'yeffoprint-label-paste-list', 'registered' ) ? [ 'yeffoprint-label-paste-list' ] : [],
				wp_script_is( 'yeffoprint-logo-upload', 'registered' ) ? [ 'yeffoprint-logo-upload' ] : []
			),
			yeffoprint_asset_version( 'assets/js/configurator.js' ),
			[ 'strategy' => 'defer' ]
		);

		// Direct request: Label View's live preview should render in
		// whatever font the real printed label actually uses, set per
		// Template from the admin (class-template-editor.php) — loaded
		// only here, on that one Template's own page, not site-wide,
		// since it's specific to this one design. The SVG label preview
		// draws its text in this font; a handful of weights covers it
		// without pulling every cut of the family.
		$preview_font = get_post_meta( get_the_ID(), YeffoPrint_Template_Meta::PREVIEW_FONT, true );
		if ( $preview_font ) {
			wp_enqueue_style(
				'yeffoprint-preview-font',
				// urlencode(), not rawurlencode() — Google Fonts' family
				// param expects a space as "+" (the convention the
				// hardcoded Geist/Inter/IBM Plex Mono link elsewhere in
				// this function already uses), which is what urlencode()
				// produces; rawurlencode() would emit "%20" instead.
				'https://fonts.googleapis.com/css2?family=' . urlencode( $preview_font ) . ':wght@400;500;600;700&display=swap',
				[],
				null
			);
		}

		// This page bakes a nonce for the *current visitor's session*
		// into its HTML (below). If a page cache (host-level cache
		// plugin, a CDN) ever serves that same cached response back to
		// a different or later session, every visitor gets that one
		// stale nonce — REST requests then fail cookie/nonce validation
		// ("Cookie check failed") for no reason a visitor would
		// associate with caching. Guests aren't affected (class-rest-
		// security.php doesn't nonce-check them), so this only needs to
		// run for a logged-in visitor, and only tells a well-behaved
		// cache not to store *this* response — it can't override a
		// cache that already served a stale copy without ever asking
		// our server this time.
		if ( is_user_logged_in() ) {
			nocache_headers();
		}

		wp_localize_script( 'yeffoprint-configurator', 'yeffoprintConfigurator', [
			'restUrl'     => esc_url_raw( rest_url( 'yeffoprint-core/v1/' ) ),
			'templateId'  => get_the_ID(),
			// A customer's private design: its configurator data is only
			// served to the signed-in owner, so that request sends the nonce.
			'privateDesign' => class_exists( 'YeffoPrint_Customer_Template' ) && YeffoPrint_Customer_Template::is_customer_design( (int) get_the_ID() ),
			// Required for the ?reorder= flow (class-order-item-controller.php
			// requires a logged-in request) and sent on every cart/add call
			// too — guests aren't checked (class-rest-security.php), but a
			// signed-in customer's request needs a valid nonce to pass.
			'nonce'       => wp_create_nonce( 'wp_rest' ),
			// Guests can stash a pending save (class-guest-saved-design.php);
			// logged-in customers save immediately. Label/redirect still
			// branches on this in configurator.js.
			'isLoggedIn'  => is_user_logged_in(),
			'accountUrl'  => function_exists( 'wc_get_page_permalink' ) ? esc_url_raw( wc_get_page_permalink( 'myaccount' ) ) : esc_url_raw( home_url( '/my-account/' ) ),
			// Linked from the reconstitution/dose tip on peptide templates.
			'calculatorUrl' => yeffoprint_reconstitution_calculator_url(),
			// Loaded on demand by vial-3d.js (an ES module).
			'threeUrl'      => add_query_arg( 'ver', '0.160.1', get_theme_file_uri( 'assets/vendor/three/three.module.min.js' ) ),
		] );
	}

	// Direct report: the "Pay for order" page (a declined-payment retry
	// link, or an admin-created order's own payment link) rendered with
	// none of this file's styling at all — plain browser radio buttons,
	// square-cornered table, an unstyled "Pay with Venmo" link. That page
	// is the checkout/order-pay/{id} endpoint, still technically "the
	// Checkout page" as far as is_checkout() is concerned in most
	// WooCommerce versions — but not reliably enough to trust blind, and
	// the visual evidence (literally nothing here landed, not even a
	// single rule) points at this enqueue gate never firing for that
	// endpoint at all, not a CSS specificity loss. is_wc_endpoint_url()
	// checks the endpoint directly, sidestepping whatever is_checkout()
	// itself does — belt-and-suspenders, and it's what Checkout.php's own
	// is_checkout_endpoint() checks internally for the exact same
	// decision (whether to fall back to the classic template at all).
	if ( function_exists( 'is_cart' ) && ( is_cart() || is_checkout() || is_account_page()
		|| ( function_exists( 'is_wc_endpoint_url' ) && ( is_wc_endpoint_url( 'order-pay' ) || is_wc_endpoint_url( 'order-received' ) ) ) ) ) {
		wp_enqueue_style(
			'yeffoprint-woocommerce',
			get_theme_file_uri( 'assets/css/woocommerce.css' ),
			[ 'yeffoprint-global' ],
			yeffoprint_asset_version( 'assets/css/woocommerce.css' )
		);
	}

	// The visual order-status stepper (class-order-status-stepper.php)
	// only ever renders on a single order's own "View Order" page —
	// scoped tighter than the woocommerce.css gate above the same way
	// payment-icons.js is scoped to is_cart() specifically.
	if ( function_exists( 'is_wc_endpoint_url' ) && is_wc_endpoint_url( 'view-order' ) ) {
		wp_enqueue_style(
			'yeffoprint-order-stepper',
			get_theme_file_uri( 'assets/css/order-stepper.css' ),
			[ 'yeffoprint-woocommerce' ],
			yeffoprint_asset_version( 'assets/css/order-stepper.css' )
		);
	}

	// Cart page only — direct request, mockup approved (Option C: a
	// plain payment-icon strip under "Proceed to Checkout"). Scoped
	// tighter than the woocommerce.css gate above (Cart specifically,
	// not Checkout/My Account too) since that's the one button this
	// strip is meant to sit under.
	if ( function_exists( 'is_cart' ) && is_cart() ) {
		wp_enqueue_script(
			'yeffoprint-payment-icons',
			get_theme_file_uri( 'assets/js/payment-icons.js' ),
			[],
			yeffoprint_asset_version( 'assets/js/payment-icons.js' ),
			true
		);
	}

	// Custom template slug is stored without the .html extension on
	// some WP versions and with it on others — check both rather than
	// guessing which this install uses.
	if ( is_page() && in_array( get_page_template_slug(), [ 'custom-design-form', 'custom-design-form.html' ], true ) ) {
		wp_enqueue_style(
			'yeffoprint-configurator',
			get_theme_file_uri( 'assets/css/configurator.css' ),
			[ 'yeffoprint-global' ],
			yeffoprint_asset_version( 'assets/css/configurator.css' )
		);

		wp_enqueue_style(
			'yeffoprint-custom-order',
			get_theme_file_uri( 'assets/css/custom-order.css' ),
			[ 'yeffoprint-configurator' ],
			yeffoprint_asset_version( 'assets/css/custom-order.css' )
		);

		yeffoprint_register_label_pickers();
		yeffoprint_register_label_proofing();

		wp_enqueue_script(
			'yeffoprint-custom-order-form',
			get_theme_file_uri( 'assets/js/custom-order-form.js' ),
			array_merge( [ 'yeffoprint-label-pickers', 'yeffoprint-label-proofing' ], wp_script_is( 'yeffoprint-print-file', 'registered' ) ? [ 'yeffoprint-print-file' ] : [] ),
			yeffoprint_asset_version( 'assets/js/custom-order-form.js' ),
			[ 'strategy' => 'defer' ]
		);

		// Same stale-nonce-from-a-cached-page risk as the configurator
		// above — see that comment.
		if ( is_user_logged_in() ) {
			nocache_headers();
		}

		wp_localize_script( 'yeffoprint-custom-order-form', 'yeffoprintCustomOrder', [
			'restUrl'      => esc_url_raw( rest_url( 'yeffoprint-core/v1/' ) ),
			// Sent on every upload/submit call — guests aren't checked
			// (class-rest-security.php), but a signed-in customer's
			// request needs a valid nonce to pass.
			'nonce'        => wp_create_nonce( 'wp_rest' ),
			// Reorder mode has no guest path (class-custom-order-
			// controller.php's /custom-orders/eligible-reorders is
			// logged-in only) — told up front so the form can disable
			// that option for a guest instead of letting them pick it
			// and only then discovering the picker has nothing to show.
			'isLoggedIn'   => is_user_logged_in(),
			// Label Designer assets are lazy-loaded when the customer
			// picks "Use our online Designer" (or lands with ?edit_canvas=)
			// — keeps ~300KB of Fabric/fonts off the describe-it path.
			'designerAssets' => [
				'fontsCss'  => 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Geist:wght@500;600;700&family=Playfair+Display:wght@600;700&family=Merriweather:wght@400;700&family=Poppins:wght@400;600;700&family=Pacifico&family=Bebas+Neue&family=Caveat:wght@600&family=Oswald:wght@500;700&family=Lora:wght@500;700&family=Josefin+Sans:wght@500;700&family=Dancing+Script:wght@600&display=swap',
				'css'       => esc_url_raw( get_theme_file_uri( 'assets/css/label-designer.css' ) ),
				'cssVer'    => yeffoprint_asset_version( 'assets/css/label-designer.css' ),
				'fabric'    => esc_url_raw( get_theme_file_uri( 'assets/vendor/fabric.min.js' ) ),
				'fabricVer' => yeffoprint_asset_version( 'assets/vendor/fabric.min.js' ),
				'icons'     => esc_url_raw( get_theme_file_uri( 'assets/js/label-designer-icons.js' ) ),
				'iconsVer'  => yeffoprint_asset_version( 'assets/js/label-designer-icons.js' ),
				'js'        => esc_url_raw( get_theme_file_uri( 'assets/js/label-designer.js' ) ),
				'jsVer'     => yeffoprint_asset_version( 'assets/js/label-designer.js' ),
				'restUrl'   => esc_url_raw( rest_url( 'yeffoprint-core/v1/' ) ),
				'nonce'     => wp_create_nonce( 'wp_rest' ),
				'designFee' => class_exists( 'YeffoPrint_Pricing_Rule' ) ? YeffoPrint_Pricing_Rule::get_custom_design_fee() : 25.0,
			],
		] );
	}

	// Label Designer CSS/JS are no longer enqueued on every Custom Design
	// page load — custom-order-form.js loads them on demand via
	// designerAssets above. configurator.css is already enqueued with the
	// form block above.

	if ( is_page() && in_array( get_page_template_slug(), [ 'custom-stickers-form', 'custom-stickers-form.html' ], true ) ) {
		wp_enqueue_style(
			'yeffoprint-configurator',
			get_theme_file_uri( 'assets/css/configurator.css' ),
			[ 'yeffoprint-global' ],
			yeffoprint_asset_version( 'assets/css/configurator.css' )
		);

		// Same custom-order.css both forms share — see that file's own
		// docblock for why it isn't split in two.
		wp_enqueue_style(
			'yeffoprint-custom-order',
			get_theme_file_uri( 'assets/css/custom-order.css' ),
			[ 'yeffoprint-configurator' ],
			yeffoprint_asset_version( 'assets/css/custom-order.css' )
		);

		wp_enqueue_style(
			'yeffoprint-sticker-designer',
			get_theme_file_uri( 'assets/css/sticker-designer.css' ),
			[ 'yeffoprint-custom-order' ],
			yeffoprint_asset_version( 'assets/css/sticker-designer.css' )
		);

		// "On bottle" in 3D uses the label Vial View's renderer (three.js loads only when that view opens).
		if ( ! wp_script_is( 'yeffoprint-vial-3d', 'registered' ) ) {
			wp_register_script(
				'yeffoprint-vial-3d',
				get_theme_file_uri( 'assets/js/vial-3d.js' ),
				[],
				yeffoprint_asset_version( 'assets/js/vial-3d.js' ),
				[ 'strategy' => 'defer' ]
			);
		}

		wp_enqueue_script(
			'yeffoprint-custom-sticker-form',
			get_theme_file_uri( 'assets/js/custom-sticker-form.js' ),
			[ 'yeffoprint-vial-3d' ],
			yeffoprint_asset_version( 'assets/js/custom-sticker-form.js' ),
			[ 'strategy' => 'defer' ]
		);

		// Same stale-nonce-from-a-cached-page risk as the configurator
		// above — see that comment.
		if ( is_user_logged_in() ) {
			nocache_headers();
		}

		wp_localize_script( 'yeffoprint-custom-sticker-form', 'yeffoprintCustomSticker', [
			'restUrl'  => esc_url_raw( rest_url( 'yeffoprint-core/v1/' ) ),
			'nonce'    => wp_create_nonce( 'wp_rest' ),
			// Same shard pattern the label preview's prism finish uses.
			'prismUrl' => esc_url_raw( get_theme_file_uri( 'assets/images/prism-shards.svg' ) ),
			'threeUrl' => add_query_arg( 'ver', '0.160.1', get_theme_file_uri( 'assets/vendor/three/three.module.min.js' ) ),
		] );
	}

	// YeffoWraps (/yeffowraps/): pen wrap designs on 3D pens (blocks/pen-wraps, class-pen-wraps.php).
	if ( is_page() && in_array( get_page_template_slug(), [ 'yeffowraps', 'yeffowraps.html' ], true ) ) {
		wp_enqueue_style(
			'yeffoprint-pen-wraps',
			get_theme_file_uri( 'assets/css/pen-wraps.css' ),
			[ 'yeffoprint-global' ],
			yeffoprint_asset_version( 'assets/css/pen-wraps.css' )
		);
		if ( class_exists( 'YeffoPrint_Pen_Wraps' ) && YeffoPrint_Pen_Wraps::can_order() ) {
			if ( ! wp_script_is( 'yeffoprint-vial-3d', 'registered' ) ) {
				wp_register_script(
					'yeffoprint-vial-3d',
					get_theme_file_uri( 'assets/js/vial-3d.js' ),
					[],
					yeffoprint_asset_version( 'assets/js/vial-3d.js' ),
					[ 'strategy' => 'defer' ]
				);
			}
			wp_enqueue_script(
				'yeffoprint-pen-wraps',
				get_theme_file_uri( 'assets/js/pen-wraps.js' ),
				[ 'yeffoprint-vial-3d' ],
				yeffoprint_asset_version( 'assets/js/pen-wraps.js' ),
				[ 'strategy' => 'defer' ]
			);
			wp_localize_script( 'yeffoprint-pen-wraps', 'yeffoprintPenWraps', [
				'threeUrl' => add_query_arg( 'ver', '0.160.1', get_theme_file_uri( 'assets/vendor/three/three.module.min.js' ) ),
			] );
		}
	}

	// Car decals (/car-decals/): printed decals (the Sticker Designer in its
	// decal mode) and vinyl lettering (class-car-decals.php).
	if ( is_page() && in_array( get_page_template_slug(), [ 'car-decals', 'car-decals.html' ], true ) ) {
		wp_enqueue_style(
			'yeffoprint-configurator',
			get_theme_file_uri( 'assets/css/configurator.css' ),
			[ 'yeffoprint-global' ],
			yeffoprint_asset_version( 'assets/css/configurator.css' )
		);
		wp_enqueue_style(
			'yeffoprint-custom-order',
			get_theme_file_uri( 'assets/css/custom-order.css' ),
			[ 'yeffoprint-configurator' ],
			yeffoprint_asset_version( 'assets/css/custom-order.css' )
		);
		wp_enqueue_style(
			'yeffoprint-sticker-designer',
			get_theme_file_uri( 'assets/css/sticker-designer.css' ),
			[ 'yeffoprint-custom-order' ],
			yeffoprint_asset_version( 'assets/css/sticker-designer.css' )
		);
		wp_enqueue_style(
			'yeffoprint-car-decals',
			get_theme_file_uri( 'assets/css/car-decals.css' ),
			[ 'yeffoprint-sticker-designer' ],
			yeffoprint_asset_version( 'assets/css/car-decals.css' )
		);

		if ( ! wp_script_is( 'yeffoprint-vial-3d', 'registered' ) ) {
			wp_register_script(
				'yeffoprint-vial-3d',
				get_theme_file_uri( 'assets/js/vial-3d.js' ),
				[],
				yeffoprint_asset_version( 'assets/js/vial-3d.js' ),
				[ 'strategy' => 'defer' ]
			);
		}
		wp_enqueue_script(
			'yeffoprint-car-decal-scene',
			get_theme_file_uri( 'assets/js/car-decal-scene.js' ),
			[],
			yeffoprint_asset_version( 'assets/js/car-decal-scene.js' ),
			[ 'strategy' => 'defer' ]
		);
		wp_enqueue_script(
			'yeffoprint-custom-sticker-form',
			get_theme_file_uri( 'assets/js/custom-sticker-form.js' ),
			[ 'yeffoprint-vial-3d', 'yeffoprint-car-decal-scene' ],
			yeffoprint_asset_version( 'assets/js/custom-sticker-form.js' ),
			[ 'strategy' => 'defer' ]
		);
		wp_enqueue_script(
			'yeffoprint-opentype',
			get_theme_file_uri( 'assets/vendor/opentype/opentype.min.js' ),
			[],
			'1.3.4',
			[ 'strategy' => 'defer' ]
		);
		wp_enqueue_script(
			'yeffoprint-decal-trace',
			get_theme_file_uri( 'assets/js/decal-trace.js' ),
			[],
			yeffoprint_asset_version( 'assets/js/decal-trace.js' ),
			[ 'strategy' => 'defer' ]
		);
		wp_enqueue_script(
			'yeffoprint-car-decal-lettering',
			get_theme_file_uri( 'assets/js/car-decal-lettering.js' ),
			[ 'yeffoprint-opentype', 'yeffoprint-decal-trace', 'yeffoprint-car-decal-scene' ],
			yeffoprint_asset_version( 'assets/js/car-decal-lettering.js' ),
			[ 'strategy' => 'defer' ]
		);
		wp_enqueue_script(
			'yeffoprint-car-decals',
			get_theme_file_uri( 'assets/js/car-decals.js' ),
			[ 'yeffoprint-car-decal-lettering', 'yeffoprint-custom-sticker-form' ],
			yeffoprint_asset_version( 'assets/js/car-decals.js' ),
			[ 'strategy' => 'defer' ]
		);

		if ( is_user_logged_in() ) {
			nocache_headers();
		}

		$decal_cfg = [
			'restUrl'  => esc_url_raw( rest_url( 'yeffoprint-core/v1/' ) ),
			'nonce'    => wp_create_nonce( 'wp_rest' ),
			'prismUrl' => esc_url_raw( get_theme_file_uri( 'assets/images/prism-shards.svg' ) ),
			'threeUrl' => add_query_arg( 'ver', '0.160.1', get_theme_file_uri( 'assets/vendor/three/three.module.min.js' ) ),
			'mode'     => 'decal',
		];
		wp_localize_script( 'yeffoprint-custom-sticker-form', 'yeffoprintCustomSticker', $decal_cfg );
		wp_localize_script( 'yeffoprint-car-decal-lettering', 'yeffoprintCarDecals', [
			'restUrl'  => $decal_cfg['restUrl'],
			'nonce'    => $decal_cfg['nonce'],
			'fontsUrl' => esc_url_raw( get_theme_file_uri( 'assets/fonts/decal/' ) ),
		] );
	}

	// Window decals (/window-decals/): store hours, logo and lettering for
	// shop glass (class-window-decals.php). Fonts, tabs and the Coming soon
	// card are car decals' (car-decals.css).
	if ( is_page() && in_array( get_page_template_slug(), [ 'window-decals', 'window-decals.html' ], true ) ) {
		$window_style_dep = 'yeffoprint-global';
		foreach ( [ 'configurator', 'custom-order', 'sticker-designer', 'car-decals', 'window-decals' ] as $sheet ) {
			wp_enqueue_style(
				'yeffoprint-' . $sheet,
				get_theme_file_uri( 'assets/css/' . $sheet . '.css' ),
				[ $window_style_dep ],
				yeffoprint_asset_version( 'assets/css/' . $sheet . '.css' )
			);
			$window_style_dep = 'yeffoprint-' . $sheet;
		}
		wp_enqueue_script(
			'yeffoprint-opentype',
			get_theme_file_uri( 'assets/vendor/opentype/opentype.min.js' ),
			[],
			'1.3.4',
			[ 'strategy' => 'defer' ]
		);
		wp_enqueue_script(
			'yeffoprint-decal-trace',
			get_theme_file_uri( 'assets/js/decal-trace.js' ),
			[],
			yeffoprint_asset_version( 'assets/js/decal-trace.js' ),
			[ 'strategy' => 'defer' ]
		);
		wp_enqueue_script(
			'yeffoprint-window-decals',
			get_theme_file_uri( 'assets/js/window-decals.js' ),
			[ 'yeffoprint-opentype', 'yeffoprint-decal-trace' ],
			yeffoprint_asset_version( 'assets/js/window-decals.js' ),
			[ 'strategy' => 'defer' ]
		);
		if ( is_user_logged_in() ) {
			nocache_headers();
		}
		wp_localize_script( 'yeffoprint-window-decals', 'yeffoprintWindowDecals', [
			'restUrl'  => esc_url_raw( rest_url( 'yeffoprint-core/v1/' ) ),
			'nonce'    => wp_create_nonce( 'wp_rest' ),
			'fontsUrl' => esc_url_raw( get_theme_file_uri( 'assets/fonts/decal/' ) ),
		] );
	}

	// The weekly giveaway (/giveaway/, blocks/giveaway, class-giveaway.php).
	if ( is_page() && in_array( get_page_template_slug(), [ 'giveaway', 'giveaway.html' ], true ) ) {
		wp_enqueue_style(
			'yeffoprint-giveaway',
			get_theme_file_uri( 'assets/css/giveaway.css' ),
			[ 'yeffoprint-global' ],
			yeffoprint_asset_version( 'assets/css/giveaway.css' )
		);
		wp_enqueue_script(
			'yeffoprint-giveaway',
			get_theme_file_uri( 'assets/js/giveaway.js' ),
			[],
			yeffoprint_asset_version( 'assets/js/giveaway.js' ),
			[ 'strategy' => 'defer' ]
		);
		wp_localize_script( 'yeffoprint-giveaway', 'yeffoprintGiveaway', [
			'enterUrl' => esc_url_raw( rest_url( 'yeffoprint-core/v1/giveaway/enter' ) ),
			'claimUrl' => esc_url_raw( rest_url( 'yeffoprint-core/v1/giveaway/claim' ) ),
			'nonce'    => is_user_logged_in() ? wp_create_nonce( 'wp_rest' ) : '',
		] );
	}

	// Brand bundles (/brand-bundles/): matching labels, boxes, caps and
	// thank-you stickers (class-brand-bundles.php). The Coming soon card is
	// car decals' (car-decals.css).
	if ( is_page() && in_array( get_page_template_slug(), [ 'brand-bundles', 'brand-bundles.html' ], true ) ) {
		foreach ( [ 'car-decals', 'brand-bundles' ] as $sheet ) {
			wp_enqueue_style(
				'yeffoprint-' . $sheet,
				get_theme_file_uri( 'assets/css/' . $sheet . '.css' ),
				[ 'yeffoprint-global' ],
				yeffoprint_asset_version( 'assets/css/' . $sheet . '.css' )
			);
		}
		yeffoprint_register_label_proofing();
		wp_enqueue_script(
			'yeffoprint-brand-bundles',
			get_theme_file_uri( 'assets/js/brand-bundles.js' ),
			[ 'yeffoprint-brand-set-art', 'yeffoprint-label-paste-list', 'yeffoprint-label-proofing' ],
			yeffoprint_asset_version( 'assets/js/brand-bundles.js' ),
			[ 'strategy' => 'defer' ]
		);
		if ( is_user_logged_in() ) {
			nocache_headers();
		}
		wp_localize_script( 'yeffoprint-brand-bundles', 'yeffoprintBrandBundles', [
			'restUrl' => esc_url_raw( rest_url( 'yeffoprint-core/v1/' ) ),
			'nonce'   => is_user_logged_in() ? wp_create_nonce( 'wp_rest' ) : '',
		] );
	}

	// Phone skins and card skins (/phone-skins/, /card-skins/): one skin designer, on a drawing of the phone or card (class-phone-skins.php, class-card-skins.php).
	$skin_page = is_page() ? preg_replace( '/\.html$/', '', (string) get_page_template_slug() ) : '';
	if ( in_array( $skin_page, [ 'phone-skins', 'card-skins' ], true ) ) {
		wp_enqueue_style(
			'yeffoprint-configurator',
			get_theme_file_uri( 'assets/css/configurator.css' ),
			[ 'yeffoprint-global' ],
			yeffoprint_asset_version( 'assets/css/configurator.css' )
		);
		wp_enqueue_style(
			'yeffoprint-phone-skins',
			get_theme_file_uri( 'assets/css/phone-skins.css' ),
			[ 'yeffoprint-configurator' ],
			yeffoprint_asset_version( 'assets/css/phone-skins.css' )
		);
		wp_enqueue_script(
			'yeffoprint-phone-skins',
			get_theme_file_uri( 'assets/js/phone-skins.js' ),
			[],
			yeffoprint_asset_version( 'assets/js/phone-skins.js' ),
			[ 'strategy' => 'defer' ]
		);
		if ( is_user_logged_in() ) {
			nocache_headers();
		}
		wp_localize_script( 'yeffoprint-phone-skins', 'yeffoprintPhoneSkins', [
			'route'   => $skin_page,
			'restUrl' => esc_url_raw( rest_url( 'yeffoprint-core/v1/' ) ),
			'nonce'   => wp_create_nonce( 'wp_rest' ),
		] );
	}

	// Sticker packs (/sticker-packs/): thank-you, vial-top QR, candle & jar.
	if ( is_page() && in_array( get_page_template_slug(), [ 'sticker-packs', 'sticker-packs.html' ], true ) ) {
		wp_enqueue_style(
			'yeffoprint-configurator',
			get_theme_file_uri( 'assets/css/configurator.css' ),
			[ 'yeffoprint-global' ],
			yeffoprint_asset_version( 'assets/css/configurator.css' )
		);
		// The sticker fonts, so the canvas draws them (Geist is in the site's own font link).
		wp_enqueue_style(
			'yeffoprint-sticker-pack-fonts',
			'https://fonts.googleapis.com/css2?family=Geist:wght@400;500;700;800&family=Pacifico&family=Playfair+Display:ital,wght@0,700;1,600;1,700&display=swap',
			[],
			null
		);
		wp_enqueue_style(
			'yeffoprint-sticker-packs',
			get_theme_file_uri( 'assets/css/sticker-packs.css' ),
			[ 'yeffoprint-configurator' ],
			yeffoprint_asset_version( 'assets/css/sticker-packs.css' )
		);
		// "Upload your test report" button and messages.
		wp_enqueue_style(
			'yeffoprint-coa-upload',
			get_theme_file_uri( 'assets/css/coa-upload.css' ),
			[ 'yeffoprint-global' ],
			yeffoprint_asset_version( 'assets/css/coa-upload.css' )
		);
		// Candle & jar designs preview in 3D with the label Vial View's renderer (three.js loads only when shown).
		if ( ! wp_script_is( 'yeffoprint-vial-3d', 'registered' ) ) {
			wp_register_script(
				'yeffoprint-vial-3d',
				get_theme_file_uri( 'assets/js/vial-3d.js' ),
				[],
				yeffoprint_asset_version( 'assets/js/vial-3d.js' ),
				[ 'strategy' => 'defer' ]
			);
		}
		wp_enqueue_script(
			'yeffoprint-sticker-packs',
			get_theme_file_uri( 'assets/js/sticker-packs.js' ),
			[ 'yeffoprint-vial-3d' ],
			yeffoprint_asset_version( 'assets/js/sticker-packs.js' ),
			[ 'strategy' => 'defer' ]
		);
		if ( is_user_logged_in() ) {
			nocache_headers();
		}
		wp_localize_script( 'yeffoprint-sticker-packs', 'yeffoprintStickerPacks', [
			'restUrl'  => esc_url_raw( rest_url( 'yeffoprint-core/v1/' ) ),
			'nonce'    => wp_create_nonce( 'wp_rest' ),
			'threeUrl' => add_query_arg( 'ver', '0.160.1', get_theme_file_uri( 'assets/vendor/three/three.module.min.js' ) ),
		] );
	}

	// Food & pantry labels (/food-labels/): ingredients, allergens, net weight, maker and dates
	// laid out on jar, pouch, box and lid labels, previewed in 3D.
	if ( is_page() && in_array( get_page_template_slug(), [ 'food-labels', 'food-labels.html' ], true ) ) {
		// Same dark header (no search row) as the other designers; the page's
		// own hero is restyled to match the work-strip title (food-labels.css).
		yeffoprint_mark_dark_page( 'work' );
		wp_enqueue_style(
			'yeffoprint-configurator',
			get_theme_file_uri( 'assets/css/configurator.css' ),
			[ 'yeffoprint-global' ],
			yeffoprint_asset_version( 'assets/css/configurator.css' )
		);
		// The label fonts, so the canvas draws them.
		wp_enqueue_style(
			'yeffoprint-food-label-fonts',
			'https://fonts.googleapis.com/css2?family=Fraunces:ital,opsz,wght@0,9..144,600;0,9..144,700;1,9..144,500;1,9..144,600&family=Geist:wght@400;500;700;800;900&display=swap',
			[],
			null
		);
		wp_enqueue_style(
			'yeffoprint-food-labels',
			get_theme_file_uri( 'assets/css/food-labels.css' ),
			[ 'yeffoprint-configurator' ],
			yeffoprint_asset_version( 'assets/css/food-labels.css' )
		);
		if ( ! wp_script_is( 'yeffoprint-vial-3d', 'registered' ) ) {
			wp_register_script(
				'yeffoprint-vial-3d',
				get_theme_file_uri( 'assets/js/vial-3d.js' ),
				[],
				yeffoprint_asset_version( 'assets/js/vial-3d.js' ),
				[ 'strategy' => 'defer' ]
			);
		}
		// Suggested home kitchen statements by state.
		wp_register_script(
			'yeffoprint-food-label-states',
			get_theme_file_uri( 'assets/js/food-labels-states.js' ),
			[],
			yeffoprint_asset_version( 'assets/js/food-labels-states.js' ),
			[ 'strategy' => 'defer' ]
		);
		wp_enqueue_script(
			'yeffoprint-food-labels',
			get_theme_file_uri( 'assets/js/food-labels.js' ),
			[ 'yeffoprint-vial-3d', 'yeffoprint-food-label-states' ],
			yeffoprint_asset_version( 'assets/js/food-labels.js' ),
			[ 'strategy' => 'defer' ]
		);
		if ( is_user_logged_in() ) {
			nocache_headers();
		}
		wp_localize_script( 'yeffoprint-food-labels', 'yeffoprintFoodLabels', [
			'restUrl'  => esc_url_raw( rest_url( 'yeffoprint-core/v1/' ) ),
			'nonce'    => wp_create_nonce( 'wp_rest' ),
			'threeUrl' => add_query_arg( 'ver', '0.160.1', get_theme_file_uri( 'assets/vendor/three/three.module.min.js' ) ),
		] );
	}

	if ( is_page() && in_array( get_page_template_slug(), [ 'proof-approval', 'proof-approval.html' ], true ) ) {
		wp_enqueue_style(
			'yeffoprint-configurator',
			get_theme_file_uri( 'assets/css/configurator.css' ),
			[ 'yeffoprint-global' ],
			yeffoprint_asset_version( 'assets/css/configurator.css' )
		);

		wp_enqueue_style(
			'yeffoprint-proof-approval',
			get_theme_file_uri( 'assets/css/proof-approval.css' ),
			[ 'yeffoprint-configurator' ],
			yeffoprint_asset_version( 'assets/css/proof-approval.css' )
		);

		wp_enqueue_script(
			'yeffoprint-proof-approval',
			get_theme_file_uri( 'assets/js/proof-approval.js' ),
			[],
			yeffoprint_asset_version( 'assets/js/proof-approval.js' ),
			[ 'strategy' => 'defer' ]
		);

		// Same stale-nonce-from-a-cached-page risk as the configurator
		// above — see that comment.
		if ( is_user_logged_in() ) {
			nocache_headers();
		}

		wp_localize_script( 'yeffoprint-proof-approval', 'yeffoprintProofApproval', [
			'restUrl' => esc_url_raw( rest_url( 'yeffoprint-core/v1/' ) ),
			// Only meaningful for a logged-in customer/staff viewing
			// their own request — a guest is authenticated by the
			// `token` query param instead (class-proof-approval-
			// controller.php's check_access()), which needs no nonce.
			'nonce'   => wp_create_nonce( 'wp_rest' ),
		] );
	}

	// The three public Web Design portal pages (agreement sign, staging
	// review, go-live access) — same guest-via-token pattern as
	// proof-approval above (class-web-design-portal-controller.php's
	// check_access()), sharing one CSS file (web-design-portal.css)
	// since all three are variations of the same "one card, a status
	// line, an action" shape.
	$web_design_portal_pages = [
		'web-design-agreement'        => [ 'web-design-agreement.html', 'web-design-agreement.js', 'yeffoprint-wd-agreement' ],
		'web-design-staging-review'   => [ 'web-design-staging-review.html', 'web-design-staging-review.js', 'yeffoprint-wd-staging-review' ],
		'web-design-golive'           => [ 'web-design-golive.html', 'web-design-golive.js', 'yeffoprint-wd-golive' ],
		'web-design-updates'          => [ 'web-design-updates.html', 'web-design-updates.js', 'yeffoprint-wd-updates' ],
	];

	foreach ( $web_design_portal_pages as $slug => $config ) {
		list( $template_slug, $script_file, $script_handle ) = $config;

		if ( ! is_page() || ! in_array( get_page_template_slug(), [ $slug, $template_slug ], true ) ) {
			continue;
		}

		wp_enqueue_style(
			'yeffoprint-configurator',
			get_theme_file_uri( 'assets/css/configurator.css' ),
			[ 'yeffoprint-global' ],
			yeffoprint_asset_version( 'assets/css/configurator.css' )
		);

		wp_enqueue_style(
			'yeffoprint-web-design-portal',
			get_theme_file_uri( 'assets/css/web-design-portal.css' ),
			[ 'yeffoprint-configurator' ],
			yeffoprint_asset_version( 'assets/css/web-design-portal.css' )
		);

		wp_enqueue_script(
			$script_handle,
			get_theme_file_uri( 'assets/js/' . $script_file ),
			[],
			yeffoprint_asset_version( 'assets/js/' . $script_file ),
			[ 'strategy' => 'defer' ]
		);

		// Same stale-nonce-from-a-cached-page risk as proof-approval above.
		if ( is_user_logged_in() ) {
			nocache_headers();
		}

		wp_localize_script( $script_handle, 'yeffoprintWebDesign', [
			'restUrl' => esc_url_raw( rest_url( 'yeffoprint-core/v1/' ) ),
			// Only meaningful for a logged-in customer/staff viewing
			// their own order — a guest is authenticated by the `token`
			// query param instead, which needs no nonce.
			'nonce'   => wp_create_nonce( 'wp_rest' ),
		] );

		break;
	}

	if ( is_page() && in_array( get_page_template_slug(), [ 'leave-a-review', 'leave-a-review.html' ], true ) ) {
		wp_enqueue_style(
			'yeffoprint-configurator',
			get_theme_file_uri( 'assets/css/configurator.css' ),
			[ 'yeffoprint-global' ],
			yeffoprint_asset_version( 'assets/css/configurator.css' )
		);

		wp_enqueue_style(
			'yeffoprint-leave-review',
			get_theme_file_uri( 'assets/css/leave-review.css' ),
			[ 'yeffoprint-configurator' ],
			yeffoprint_asset_version( 'assets/css/leave-review.css' )
		);

		wp_enqueue_script(
			'yeffoprint-leave-review',
			get_theme_file_uri( 'assets/js/leave-review.js' ),
			[],
			yeffoprint_asset_version( 'assets/js/leave-review.js' ),
			[ 'strategy' => 'defer' ]
		);

		// Same stale-nonce-from-a-cached-page risk as the configurator
		// above — see that comment.
		if ( is_user_logged_in() ) {
			nocache_headers();
		}

		wp_localize_script( 'yeffoprint-leave-review', 'yeffoprintLeaveReview', [
			'restUrl' => esc_url_raw( rest_url( 'yeffoprint-core/v1/' ) ),
			// Only meaningful for a logged-in customer viewing their own
			// order — a guest is authenticated by the `key` query param
			// instead (class-review-controller.php's check_access()).
			'nonce'   => is_user_logged_in() ? wp_create_nonce( 'wp_rest' ) : '',
			'shopUrl' => home_url( '/shop-labels/' ),
		] );
	}

	// YeffoWraps pen measurement form (private link, yeffoprint-core
	// class-pen-measurements.php gates it by the ?k= key).
	if ( is_page() && in_array( get_page_template_slug(), [ 'pen-measurements', 'pen-measurements.html' ], true ) ) {
		wp_enqueue_style(
			'yeffoprint-configurator',
			get_theme_file_uri( 'assets/css/configurator.css' ),
			[ 'yeffoprint-global' ],
			yeffoprint_asset_version( 'assets/css/configurator.css' )
		);

		wp_enqueue_style(
			'yeffoprint-pen-measure',
			get_theme_file_uri( 'assets/css/pen-measure.css' ),
			[ 'yeffoprint-configurator' ],
			yeffoprint_asset_version( 'assets/css/pen-measure.css' )
		);

		wp_enqueue_script(
			'yeffoprint-pen-measure',
			get_theme_file_uri( 'assets/js/pen-measure.js' ),
			[],
			yeffoprint_asset_version( 'assets/js/pen-measure.js' ),
			[ 'strategy' => 'defer' ]
		);

		$is_admin_viewer = current_user_can( 'manage_options' );
		wp_localize_script( 'yeffoprint-pen-measure', 'yeffoprintPenMeasure', [
			'restUrl'  => esc_url_raw( rest_url( 'yeffoprint-core/v1/' ) ),
			'nonce'    => is_user_logged_in() ? wp_create_nonce( 'wp_rest' ) : '',
			'shareUrl' => $is_admin_viewer && class_exists( 'YeffoPrint_Pen_Measurements' ) ? YeffoPrint_Pen_Measurements::share_url() : '',
		] );
	}

	if ( is_page() && in_array( get_page_template_slug(), [ 'track-order', 'track-order.html' ], true ) ) {
		wp_enqueue_style(
			'yeffoprint-configurator',
			get_theme_file_uri( 'assets/css/configurator.css' ),
			[ 'yeffoprint-global' ],
			yeffoprint_asset_version( 'assets/css/configurator.css' )
		);

		wp_enqueue_style(
			'yeffoprint-order-stepper',
			get_theme_file_uri( 'assets/css/order-stepper.css' ),
			[ 'yeffoprint-configurator' ],
			yeffoprint_asset_version( 'assets/css/order-stepper.css' )
		);

		wp_enqueue_style(
			'yeffoprint-track-order',
			get_theme_file_uri( 'assets/css/track-order.css' ),
			[ 'yeffoprint-order-stepper' ],
			yeffoprint_asset_version( 'assets/css/track-order.css' )
		);

		wp_enqueue_script(
			'yeffoprint-track-order',
			get_theme_file_uri( 'assets/js/track-order.js' ),
			[],
			yeffoprint_asset_version( 'assets/js/track-order.js' ),
			[ 'strategy' => 'defer' ]
		);

		// Same stale-nonce-from-a-cached-page risk as the configurator
		// above — see that comment.
		if ( is_user_logged_in() ) {
			nocache_headers();
		}

		wp_localize_script( 'yeffoprint-track-order', 'yeffoprintTrackOrder', [
			'restUrl' => esc_url_raw( rest_url( 'yeffoprint-core/v1/' ) ),
			// Only meaningful for a logged-in customer/staff viewing
			// their own order — a guest is authenticated by the `key`
			// query param instead (class-order-tracking-controller.php's
			// check_access()), which needs no nonce.
			'nonce'   => wp_create_nonce( 'wp_rest' ),
		] );
	}

	if ( is_page() && in_array( get_page_template_slug(), [ 'add-to-order', 'add-to-order.html' ], true ) ) {
		wp_enqueue_style(
			'yeffoprint-configurator',
			get_theme_file_uri( 'assets/css/configurator.css' ),
			[ 'yeffoprint-global' ],
			yeffoprint_asset_version( 'assets/css/configurator.css' )
		);

		wp_enqueue_style(
			'yeffoprint-add-to-order',
			get_theme_file_uri( 'assets/css/add-to-order.css' ),
			[ 'yeffoprint-configurator' ],
			yeffoprint_asset_version( 'assets/css/add-to-order.css' )
		);

		wp_enqueue_script(
			'yeffoprint-order-addon-form',
			get_theme_file_uri( 'assets/js/order-addon-form.js' ),
			[],
			yeffoprint_asset_version( 'assets/js/order-addon-form.js' ),
			[ 'strategy' => 'defer' ]
		);

		// The manual-lookup fallback form's endpoint (/addon/verify) is
		// unauthenticated on purpose — same as its own
		// class-order-addon-controller.php permission_callback — so, unlike
		// every other form on this theme, no nonce is needed here.
		wp_localize_script( 'yeffoprint-order-addon-form', 'yeffoprintOrderAddon', [
			'restUrl' => esc_url_raw( rest_url( 'yeffoprint-core/v1/' ) ),
		] );
	}

	// Peptide & Hormone Calculator — pure client-side math, so no
	// REST URL/nonce to localize and nothing user-specific to keep out
	// of a page cache.
	if ( is_page() && in_array( get_page_template_slug(), [ 'peptide-calculator', 'peptide-calculator.html' ], true ) ) {
		wp_enqueue_style(
			'yeffoprint-peptide-calculator',
			get_theme_file_uri( 'assets/css/peptide-calculator.css' ),
			[ 'yeffoprint-patterns' ],
			yeffoprint_asset_version( 'assets/css/peptide-calculator.css' )
		);

		wp_enqueue_script(
			'yeffoprint-peptide-calculator',
			get_theme_file_uri( 'assets/js/peptide-calculator.js' ),
			[],
			yeffoprint_asset_version( 'assets/js/peptide-calculator.js' ),
			[ 'strategy' => 'defer' ]
		);
	}

	if ( is_page() && in_array( get_page_template_slug(), [ 'contact-form', 'contact-form.html' ], true ) ) {
		wp_enqueue_style(
			'yeffoprint-configurator',
			get_theme_file_uri( 'assets/css/configurator.css' ),
			[ 'yeffoprint-global' ],
			yeffoprint_asset_version( 'assets/css/configurator.css' )
		);

		wp_enqueue_style(
			'yeffoprint-custom-order',
			get_theme_file_uri( 'assets/css/custom-order.css' ),
			[ 'yeffoprint-configurator' ],
			yeffoprint_asset_version( 'assets/css/custom-order.css' )
		);

		wp_enqueue_script(
			'yeffoprint-contact-form',
			get_theme_file_uri( 'assets/js/contact-form.js' ),
			[],
			yeffoprint_asset_version( 'assets/js/contact-form.js' ),
			[ 'strategy' => 'defer' ]
		);

		// Same stale-nonce-from-a-cached-page risk as the configurator
		// above — see that comment.
		if ( is_user_logged_in() ) {
			nocache_headers();
		}

		wp_localize_script( 'yeffoprint-contact-form', 'yeffoprintContact', [
			'restUrl' => esc_url_raw( rest_url( 'yeffoprint-core/v1/' ) ),
			'nonce'   => wp_create_nonce( 'wp_rest' ),
		] );
	}

	if ( is_page() && in_array( get_page_template_slug(), [ 'web-design-quote', 'web-design-quote.html' ], true ) ) {
		wp_enqueue_style(
			'yeffoprint-configurator',
			get_theme_file_uri( 'assets/css/configurator.css' ),
			[ 'yeffoprint-global' ],
			yeffoprint_asset_version( 'assets/css/configurator.css' )
		);

		wp_enqueue_style(
			'yeffoprint-custom-order',
			get_theme_file_uri( 'assets/css/custom-order.css' ),
			[ 'yeffoprint-configurator' ],
			yeffoprint_asset_version( 'assets/css/custom-order.css' )
		);

		wp_enqueue_script(
			'yeffoprint-web-design-quote-form',
			get_theme_file_uri( 'assets/js/web-design-quote-form.js' ),
			[],
			yeffoprint_asset_version( 'assets/js/web-design-quote-form.js' ),
			[ 'strategy' => 'defer' ]
		);

		// Same stale-nonce-from-a-cached-page risk as the configurator
		// above — see that comment.
		if ( is_user_logged_in() ) {
			nocache_headers();
		}

		wp_localize_script( 'yeffoprint-web-design-quote-form', 'yeffoprintWebDesignQuote', [
			'restUrl'  => esc_url_raw( rest_url( 'yeffoprint-core/v1/' ) ),
			'nonce'    => wp_create_nonce( 'wp_rest' ),
			// Same published-tier source the pricing table itself reads
			// (YeffoPrint_Web_Design_Package_Meta::get_published()) — the
			// package <select> is built from this list client-side rather
			// than a separate REST call, since it's already known here.
			'packages' => array_values( array_map( 'get_the_title', YeffoPrint_Web_Design_Package_Meta::get_published() ) ),
		] );
	}

	if ( is_page() && in_array( get_page_template_slug(), [ 'legal-page', 'legal-page.html' ], true ) ) {
		wp_enqueue_style(
			'yeffoprint-legal',
			get_theme_file_uri( 'assets/css/legal.css' ),
			[ 'yeffoprint-global' ],
			yeffoprint_asset_version( 'assets/css/legal.css' )
		);
	}

	if ( is_page() && in_array( get_page_template_slug(), [ 'yeffohealth', 'yeffohealth.html' ], true ) ) {
		wp_enqueue_style(
			'yeffoprint-yeffohealth',
			get_theme_file_uri( 'assets/css/yeffohealth.css' ),
			[ 'yeffoprint-global' ],
			yeffoprint_asset_version( 'assets/css/yeffohealth.css' )
		);
		wp_enqueue_script(
			'yeffoprint-yeffohealth',
			get_theme_file_uri( 'assets/js/yeffohealth.js' ),
			[],
			yeffoprint_asset_version( 'assets/js/yeffohealth.js' ),
			[ 'strategy' => 'defer' ]
		);
	}

	if ( is_page() && in_array( get_page_template_slug(), [ 'web-design-showcase', 'web-design-showcase.html' ], true ) ) {
		wp_enqueue_style(
			'yeffoprint-showcase',
			get_theme_file_uri( 'assets/css/showcase.css' ),
			[ 'yeffoprint-global' ],
			yeffoprint_asset_version( 'assets/css/showcase.css' )
		);
	}

	if ( is_page() && in_array( get_page_template_slug(), [ 'web-design', 'web-design.html' ], true ) ) {
		wp_enqueue_style(
			'yeffoprint-custom-order',
			get_theme_file_uri( 'assets/css/custom-order.css' ),
			[ 'yeffoprint-global' ],
			yeffoprint_asset_version( 'assets/css/custom-order.css' )
		);

		wp_enqueue_script(
			'yeffoprint-web-design-order',
			get_theme_file_uri( 'assets/js/web-design-order.js' ),
			[ 'yeffoprint-site' ],
			yeffoprint_asset_version( 'assets/js/web-design-order.js' ),
			[ 'strategy' => 'defer' ]
		);

		if ( is_user_logged_in() ) {
			nocache_headers();
		}

		$user = wp_get_current_user();
		wp_localize_script( 'yeffoprint-web-design-order', 'yeffoprintWebDesignOrder', [
			'restUrl'      => esc_url_raw( rest_url( 'yeffoprint-core/v1/' ) ),
			'nonce'        => wp_create_nonce( 'wp_rest' ),
			'defaultName'  => $user && $user->ID ? (string) $user->display_name : '',
			'defaultEmail' => $user && $user->ID ? (string) $user->user_email : '',
		] );
	}
} );

/**
 * "We've upgraded" homepage splash — Dashboard → YeffoPrint → Settings
 * → Splash Screen. Reuses the same accessible drawer primitive already
 * driving the header's search/cart drawers (assets/js/site.js's
 * openDrawer/closeDrawer + the .yp-drawer markup convention), just a
 * centered-modal variant instead of a side panel — see global.css's
 * .yp-drawer--center rules and site.js's initSplashScreen(). Markup
 * only exists in the page at all when there's something to show,
 * rather than always being present and CSS/JS-hidden — a disabled or
 * unconfigured splash costs this page nothing.
 */
add_action( 'wp_footer', function () {
	if ( ! is_front_page() || ! get_option( YeffoPrint_Admin_Menu::SPLASH_ENABLED_OPTION ) ) {
		return;
	}

	$image_id  = (int) get_option( YeffoPrint_Admin_Menu::SPLASH_IMAGE_ID_OPTION );
	$image_url = $image_id ? wp_get_attachment_image_url( $image_id, 'large' ) : '';
	if ( ! $image_url ) {
		return; // Nothing configured yet — see the Settings screen's own description.
	}
	?>
	<div id="yp-splash-drawer" class="yp-drawer yp-drawer--center" aria-hidden="true">
		<div class="yp-drawer__backdrop"></div>
		<div class="yp-drawer__panel yp-splash" role="dialog" aria-modal="true" aria-labelledby="yp-splash-heading">
			<button type="button" class="yp-icon-button yp-splash__close" data-yp-drawer-close aria-label="<?php esc_attr_e( 'Close', 'yeffoprint' ); ?>">
				<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
					<line x1="2" y1="2" x2="14" y2="14" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
					<line x1="14" y1="2" x2="2" y2="14" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
				</svg>
			</button>
			<img class="yp-splash__image" src="<?php echo esc_url( $image_url ); ?>" alt="<?php esc_attr_e( 'A preview of the new YeffoDesign site', 'yeffoprint' ); ?>" />
			<div class="yp-splash__body">
				<p class="yp-eyebrow"><?php esc_html_e( "We've Upgraded", 'yeffoprint' ); ?></p>
				<h2 id="yp-splash-heading"><?php esc_html_e( 'Welcome to the New YeffoDesign', 'yeffoprint' ); ?></h2>
				<p><?php esc_html_e( "You're looking at our newly rebuilt site — faster, and easier to order from. We're still smoothing out a few rough edges after the move, so if anything looks off or isn't working the way it should, we'd genuinely appreciate you letting us know.", 'yeffoprint' ); ?></p>
				<div class="yp-splash__actions">
					<button type="button" class="wp-block-button__link is-style-accent" data-yp-drawer-close><?php esc_html_e( 'Continue to the site', 'yeffoprint' ); ?></button>
					<a href="/contact/" class="yp-splash__dismiss"><?php esc_html_e( 'Report an Issue', 'yeffoprint' ); ?></a>
				</div>
			</div>
		</div>
	</div>
	<?php
} );

/**
 * The Shop Labels gallery card. Server-rendered (no editor script
 * needed) so Query Loop can place it as the Post Template's content —
 * see blocks/template-card/render.php.
 */
add_action( 'init', function () {
	register_block_type( get_theme_file_path( 'blocks/template-card' ) );
	register_block_type( get_theme_file_path( 'blocks/gallery-toolbar' ) );
	register_block_type( get_theme_file_path( 'blocks/gallery-heading' ) );
	register_block_type( get_theme_file_path( 'blocks/announcement-bar' ) );
	register_block_type( get_theme_file_path( 'blocks/promo-banner' ) );
	register_block_type( get_theme_file_path( 'blocks/away-bar' ) );
	register_block_type( get_theme_file_path( 'blocks/away-card' ) );
	register_block_type( get_theme_file_path( 'blocks/label-designer-choice' ) );
	register_block_type( get_theme_file_path( 'blocks/label-configurator' ) );
	register_block_type( get_theme_file_path( 'blocks/order-addon-gate' ) );
	register_block_type( get_theme_file_path( 'blocks/print-product' ) );
	register_block_type( get_theme_file_path( 'blocks/print-card' ) );
	register_block_type( get_theme_file_path( 'blocks/print-list' ) );
	register_block_type( get_theme_file_path( 'blocks/showcase' ) );
	register_block_type( get_theme_file_path( 'blocks/legal-document' ) );
	register_block_type( get_theme_file_path( 'blocks/page-hero' ) );
	register_block_type( get_theme_file_path( 'blocks/page-band' ) );
	register_block_type( get_theme_file_path( 'blocks/work-strip' ) );
	register_block_type( get_theme_file_path( 'blocks/pen-wraps' ) );
	register_block_type( get_theme_file_path( 'blocks/giveaway' ) );
} );

/**
 * Homepage/storefront patterns register themselves from patterns/*.php
 * (core auto-discovers that directory); this just gives them a
 * dedicated category so they're easy to find in the inserter.
 */
add_action( 'init', function () {
	register_block_pattern_category( 'yeffoprint', [
		'label' => __( 'YeffoPrint', 'yeffoprint' ),
	] );
} );

/**
 * WooCommerce auto-injects its own Mini Cart block into block-theme
 * headers via the Block Hooks API. The header already has its own
 * cart icon + slide-out drawer (parts/header.html, assets/js/site.js)
 * wired to yeffoprint-core's cart endpoints, so the auto-injected one
 * is a second, independently-updating cart UI rather than a fallback —
 * strip it instead of letting both render. See docs/ARCHITECTURE.md §9.
 */
add_filter( 'hooked_block_types', function ( $hooked_block_types, $relative_position, $anchor_block_type, $context ) {
	// No type hints: WordPress core controls what it passes here, and
	// a strict scalar hint (e.g. string $anchor_block_type) throws a
	// fatal TypeError the moment core passes something that doesn't
	// match exactly — not worth risking on a value this filter doesn't
	// even use.
	if ( ! is_array( $hooked_block_types ) ) {
		return $hooked_block_types;
	}

	return array_values( array_diff( $hooked_block_types, [ 'woocommerce/mini-cart' ] ) );
}, 20, 4 );

/**
 * Login page — direct request to style wp-login.php like the rest of
 * the site, plus make sure it's the *only* login screen a visitor ever
 * sees. WordPress deliberately never loads the theme's normal
 * stylesheet or template parts on wp-login.php, so this styles it
 * directly (assets/css/login.css) rather than trying to route it
 * through global.css's theme.json custom properties, which don't exist
 * on that page at all.
 *
 * The consolidation half: WooCommerce renders its own inline login
 * form on the My Account page for a logged-out visitor (same idea as
 * the Mini Cart block hook stripped above — a second, independently-
 * styled UI competing with the one this theme actually owns) instead of
 * sending them here. Redirecting that one specific case to wp-login.php
 * is enough to cover every entry point on this site: the header's
 * Customer Account icon and the configurator's "Log in to save this
 * design" button (assets/js/configurator.js) both just link to the My
 * Account page already, wp-admin's own access check already sends
 * logged-out staff to wp-login.php on its own, and this deliberately
 * leaves the "Lost your password?" flow alone — WooCommerce sends its
 * own branded reset email (woocommerce/emails/customer-reset-
 * password.php) from its own version of that flow, not core's, so
 * rerouting it here would silently swap that for WordPress's plain
 * default email instead.
 */
add_action( 'login_enqueue_scripts', function () {
	wp_enqueue_style(
		'yeffoprint-fonts',
		'https://fonts.googleapis.com/css2?family=Geist:wght@600;700;800&family=Inter:wght@400;500;600&display=swap',
		[],
		null
	);

	wp_enqueue_style(
		'yeffoprint-login',
		get_theme_file_uri( 'assets/css/login.css' ),
		[ 'login', 'yeffoprint-fonts' ],
		yeffoprint_asset_version( 'assets/css/login.css' )
	);
} );

add_filter( 'login_headerurl', function () {
	return home_url( '/' );
} );

add_filter( 'login_headertext', function () {
	return get_bloginfo( 'name' );
} );

/**
 * Same brand lockup markup as parts/header.html's — WordPress's own
 * logo/h1 is hidden via login.css instead of overridden in place, so
 * this doesn't have to fight its background-image approach.
 *
 * The visible word gets header.html/footer.html's same two-weight
 * "Yeffo"/"Design" split, but derived from the actual site title
 * rather than hardcoded — this is the one brand lockup that's real PHP
 * (the other two are static template-part markup, which can't run
 * PHP), so it can stay correct on its own once Settings → General's
 * Site Title is updated, rather than needing a matching manual edit
 * here. Falls back to the plain site title, single weight, for any
 * name that doesn't start with "Yeffo" — during the transition before
 * that setting is updated, or if it's ever renamed to something else
 * entirely.
 */
add_action( 'login_header', function () {
	$site_name = get_bloginfo( 'name' );
	$word_html = 0 === stripos( $site_name, 'Yeffo' )
		? '<strong>' . esc_html( substr( $site_name, 0, 5 ) ) . '</strong>' . esc_html( substr( $site_name, 5 ) )
		: esc_html( $site_name );
	?>
	<div class="yp-login-lockup">
		<a href="<?php echo esc_url( home_url( '/' ) ); ?>" class="yp-brand-lockup" aria-label="<?php echo esc_attr( $site_name ); ?>">
			<svg class="yp-brand-lockup__mark" viewBox="0 0 30 34" aria-hidden="true" focusable="false">
				<clipPath id="ypLoginBrandMarkClip"><path d="M4 6C4 3.79 5.79 2 8 2h14c2.21 0 4 1.79 4 4v22c0 3.31-2.69 6-6 6h-10c-3.31 0-6-2.69-6-6V6z" /></clipPath>
				<g clip-path="url(#ypLoginBrandMarkClip)">
					<rect x="4" y="2" width="6.63" height="34" fill="#00AEEF" />
					<rect x="11.63" y="2" width="6.63" height="34" fill="#EC008C" />
					<rect x="19.26" y="2" width="6.63" height="34" fill="#FFF200" />
				</g>
			</svg>
			<span class="yp-brand-lockup__word"><?php echo $word_html; // phpcs:ignore WordPress.Security.EscapeOutput -- $word_html is built entirely from esc_html()'d parts above. ?></span>
		</a>
	</div>
	<?php
} );

/** The consolidation redirect described above. */
add_action( 'template_redirect', function () {
	if ( is_user_logged_in() || ! function_exists( 'is_account_page' ) || ! is_account_page() ) {
		return;
	}

	if ( function_exists( 'is_wc_endpoint_url' ) && is_wc_endpoint_url( 'lost-password' ) ) {
		return; // Left on WooCommerce's own page — see the doc comment above.
	}

	// wp-login.php only shows a "Register" link/form when the site-wide
	// users_can_register option is on — a separate setting from this
	// one, which is what actually controls the Register column WC's own
	// login form shows here. If a store has this on, it's actively using
	// self-service registration from this exact page, so redirecting
	// away would silently remove that ability rather than just
	// reskinning it; leaving WooCommerce's page in place for that case
	// is the safe default until wp-login.php's own register flow is
	// confirmed to cover the same ground.
	if ( 'yes' === get_option( 'woocommerce_enable_myaccount_registration' ) ) {
		return;
	}

	wp_safe_redirect( wp_login_url( home_url( add_query_arg( [] ) ) ) );
	exit;
} );

/**
 * Direct request: "combine everything into one flow" — the Label
 * Designer's canvas is no longer its own page, it's a choice inside
 * Custom Design (blocks/label-designer-choice). The page itself is kept
 * (rather than deleted) purely as a redirect target for anything that
 * still links or has bookmarked the old URL — its own FSE template
 * assignment no longer matters, since this fires before WordPress ever
 * resolves one.
 */
add_action( 'template_redirect', function () {
	if ( is_page( 'design-your-label' ) ) {
		wp_safe_redirect( home_url( '/custom-design/' ), 301 );
		exit;
	}
} );

/**
 * WooCommerce's own login form used to default a customer straight back
 * to the My Account page after signing in; now that this is the only
 * login screen, this replicates that so a customer who lands here
 * directly (no explicit redirect_to already set, e.g. by the
 * consolidation redirect above) doesn't end up dropped into wp-admin,
 * which they have no reason to be in. Staff/admin logins are
 * untouched — manage_options is the same capability every other
 * admin-only screen in this codebase gates on (e.g. class-rewards-
 * admin.php).
 */
add_filter( 'login_redirect', function ( $redirect_to, $requested_redirect_to, $user ) {
	if ( '' !== $requested_redirect_to || ! ( $user instanceof WP_User ) || user_can( $user, 'manage_options' ) ) {
		return $redirect_to;
	}

	return function_exists( 'wc_get_page_permalink' ) ? wc_get_page_permalink( 'myaccount' ) : $redirect_to;
}, 10, 3 );

/**
 * The Material Guide's per-material data — shared by the guide itself
 * (patterns/material-guide.php, on the How It Works page) and the
 * label configurator's Material info modal
 * (patterns/material-info-modal.php), so "the material information"
 * only exists in one place and the two surfaces can't drift apart.
 *
 * V6, direct request: "make that dynamic so I can add/remove materials
 * from the dashboard and they add/remove from that page." Earlier
 * versions of this function started from a hardcoded list of six
 * materials and tried to match each one to a live yp_material record
 * for its photo — which meant a material removed from the dashboard
 * kept showing here regardless (nothing to "remove" from), and a new
 * one added there never showed up at all until someone edited this
 * file. That's backwards for admin-managed content. This now queries
 * published yp_material records directly, the same source of truth
 * the configurator's own material picker and the (now-removed)
 * homepage swatch grid always read from — add, remove, publish, or
 * unpublish one in the dashboard and this list follows immediately,
 * same ordering (menu_order, i.e. drag-to-reorder on the Materials
 * screen) as everywhere else Materials are listed.
 *
 * The business copy that used to be hardcoded per material now comes
 * from the record itself: `body` is the Material's own Description
 * (post_content — already shown in the admin-app's Add/Edit Material
 * form with the placeholder "Shown on the Material Guide"), and `note`
 * is the new optional Guide note field
 * (YeffoPrint_Commerce_Record_Meta::GUIDE_NOTE) for the kind of
 * logistics caveat a material occasionally needs (e.g. holographic's
 * shipping-delay note) — both editable from the same Material record
 * that already controls its photo, thickness, and price.
 */
function yeffoprint_material_guide_entries(): array {
	$materials = get_posts( [
		'post_type'      => 'yp_material',
		'post_status'    => 'publish',
		'posts_per_page' => -1,
		'orderby'        => 'menu_order title',
		'order'          => 'ASC',
	] );

	return array_map( function ( $post ) {
		$hover_id  = (int) get_post_meta( $post->ID, YeffoPrint_Commerce_Record_Meta::HOVER_IMAGE, true );
		$photo_url = get_the_post_thumbnail_url( $post, 'thumbnail' ) ?: '';
		$zoom_url  = $hover_id
			? ( wp_get_attachment_image_url( $hover_id, 'large' ) ?: '' )
			: ( get_the_post_thumbnail_url( $post, 'large' ) ?: '' );
		$thickness = (float) get_post_meta( $post->ID, YeffoPrint_Commerce_Record_Meta::THICKNESS_MIL, true );
		$spec      = '';

		if ( $thickness > 0 ) {
			$spec = rtrim( rtrim( number_format( $thickness, 2, '.', '' ), '0' ), '.' ) . 'mil';
		}

		return [
			'slug'      => $post->post_name,
			'name'      => get_the_title( $post ),
			'spec'      => $spec,
			'body'      => wp_strip_all_tags( $post->post_content ),
			'note'      => (string) get_post_meta( $post->ID, YeffoPrint_Commerce_Record_Meta::GUIDE_NOTE, true ),
			'photo_url' => $photo_url,
			'zoom_url'  => $zoom_url,
		];
	}, $materials );
}


/**
 * Render a grid of template-card blocks for the given post IDs.
 * Same WP_Block context pattern as patterns/featured-designs.php.
 *
 * @param int[] $template_ids
 */
function yeffoprint_render_template_card_grid( array $template_ids ): void {
	$template_ids = array_values( array_filter( array_map( 'absint', $template_ids ) ) );
	if ( ! $template_ids ) {
		return;
	}
	echo '<div class="wp-block-query"><ul class="wp-block-post-template yp-card-grid">';
	foreach ( $template_ids as $template_id ) {
		$post = get_post( $template_id );
		if ( ! $post || 'yp_template' !== $post->post_type || 'publish' !== $post->post_status ) {
			continue;
		}
		echo '<li>';
		$card_block = new WP_Block(
			[
				'blockName'    => 'yeffoprint/template-card',
				'attrs'        => [],
				'innerBlocks'  => [],
				'innerHTML'    => '',
				'innerContent' => [],
			],
			[
				'postType' => 'yp_template',
				'postId'   => $template_id,
			]
		);
		echo $card_block->render(); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
		echo '</li>';
	}
	echo '</ul></div>';
}

/**
 * Recently-viewed template IDs from the yp_recent_templates cookie
 * (written by assets/js/recently-viewed.js on singular template pages).
 *
 * @return int[]
 */
function yeffoprint_recent_template_ids( int $limit = 4, int $exclude_id = 0 ): array {
	$raw = isset( $_COOKIE['yp_recent_templates'] ) ? (string) wp_unslash( $_COOKIE['yp_recent_templates'] ) : '';
	if ( '' === $raw ) {
		return [];
	}
	$ids = array_values( array_unique( array_filter( array_map( 'absint', explode( ',', $raw ) ) ) ) );
	if ( $exclude_id > 0 ) {
		$ids = array_values( array_filter( $ids, static function ( $id ) use ( $exclude_id ) {
			return $id !== $exclude_id;
		} ) );
	}
	return array_slice( $ids, 0, $limit );
}

/**
 * Review cards shared by the homepage "What Customers Say" section
 * (patterns/reviews.php) and the product-page reviews
 * (patterns/product-reviews.php). $reviews are
 * YeffoPrint_Order_Reviews::format() rows. Photos open full-size in the
 * site.js lightbox (initReviewPhotos()).
 */
function yeffoprint_render_review_cards( array $reviews ): string {
	$star_svg = '<svg class="yp-review-card__star" viewBox="0 0 20 20" aria-hidden="true" focusable="false"><path d="M10 1.5l2.4 5.2 5.6.6-4.2 3.8 1.2 5.5L10 13.8 4.9 16.6l1.2-5.5L2 7.3l5.6-.6z"/></svg>';
	$accents  = [ 'cyan', 'magenta', 'yellow' ];

	ob_start();
	echo '<div class="yp-reviews-grid">';
	foreach ( array_values( $reviews ) as $i => $review ) {
		$rating = max( 0, min( 5, (int) $review['rating'] ) );
		?>
		<div class="yp-review-card yp-review-card--accent-<?php echo esc_attr( $accents[ $i % 3 ] ); ?>">
			<?php if ( $rating > 0 ) : ?>
				<div class="yp-review-card__stars" role="img" aria-label="<?php echo esc_attr( sprintf( /* translators: %d: star rating */ __( '%d out of 5 stars', 'yeffoprint' ), $rating ) ); ?>">
					<?php echo str_repeat( $star_svg, $rating ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- static SVG markup above. ?>
				</div>
			<?php endif; ?>
			<?php if ( '' !== trim( $review['text'] ) ) : ?>
				<p class="yp-review-card__text">&ldquo;<?php echo esc_html( $review['text'] ); ?>&rdquo;</p>
			<?php endif; ?>
			<?php if ( ! empty( $review['photos'] ) ) : ?>
				<div class="yp-review-card__photos">
					<?php foreach ( $review['photos'] as $photo ) : ?>
						<a href="<?php echo esc_url( $photo['full'] ); ?>" data-yp-review-photo>
							<img src="<?php echo esc_url( $photo['thumb'] ); ?>" alt="<?php echo esc_attr( sprintf( /* translators: %s: reviewer name */ __( 'Photo from %s', 'yeffoprint' ), $review['name'] ) ); ?>" loading="lazy" />
						</a>
					<?php endforeach; ?>
				</div>
			<?php endif; ?>
			<p class="yp-review-card__author">— <?php echo esc_html( $review['name'] ); ?> <span class="yp-review-card__verified"><?php esc_html_e( 'Verified buyer', 'yeffoprint' ); ?></span></p>
			<?php if ( '' !== trim( (string) ( $review['reply'] ?? '' ) ) ) : ?>
				<div class="yp-review-card__reply">
					<p class="yp-review-card__reply-label"><?php esc_html_e( 'Reply from YeffoDesign', 'yeffoprint' ); ?></p>
					<p class="yp-review-card__reply-text"><?php echo esc_html( $review['reply'] ); ?></p>
				</div>
			<?php endif; ?>
		</div>
		<?php
	}
	echo '</div>';
	return (string) ob_get_clean();
}

/** "★ 4.9 average from 23 reviews" line above the review cards. */
function yeffoprint_render_review_summary( array $summary ): string {
	if ( empty( $summary['count'] ) ) {
		return '';
	}
	return sprintf(
		'<p class="yp-reviews-summary"><span class="yp-reviews-summary__star" aria-hidden="true">&#9733;</span> <strong>%1$s</strong> %2$s</p>',
		esc_html( number_format_i18n( (float) $summary['average'], 1 ) ),
		esc_html( sprintf(
			/* translators: %s: number of reviews */
			_n( 'from %s review', 'average from %s reviews', (int) $summary['count'], 'yeffoprint' ),
			number_format_i18n( (int) $summary['count'] )
		) )
	);
}

/**
 * Five SVG stars, the average rounded to the nearest whole star.
 * Shared by the product-page rating button and the shop cards.
 */
function yeffoprint_render_stars( float $average ): string {
	$filled = (int) round( max( 0, min( 5, $average ) ) );
	$path   = '<path d="M10 1.5l2.4 5.2 5.6.6-4.2 3.8 1.2 5.5L10 13.8 4.9 16.6l1.2-5.5L2 7.3l5.6-.6z"/>';
	$out    = '';
	for ( $i = 1; $i <= 5; $i++ ) {
		$out .= '<svg viewBox="0 0 20 20" focusable="false"' . ( $i > $filled ? ' class="is-off"' : '' ) . '>' . $path . '</svg>';
	}
	return '<span class="yp-stars" aria-hidden="true">' . $out . '</span>';
}

/** @return array{average:float, count:int} Published review summary for a template or print, or zeros. */
function yeffoprint_review_summary_for( string $for ): array {
	return class_exists( 'YeffoPrint_Order_Reviews' ) && method_exists( 'YeffoPrint_Order_Reviews', 'summary_for' )
		? YeffoPrint_Order_Reviews::summary_for( $for )
		: [ 'average' => 0.0, 'count' => 0 ];
}

/**
 * The rating button under a product page title: stars, the average and
 * the review count, scrolling to the Customer Reviews section
 * (patterns/product-reviews.php, id="reviews") when tapped. Nothing for
 * a design with no published reviews yet.
 */
function yeffoprint_render_rating_jump( string $for ): string {
	$summary = yeffoprint_review_summary_for( $for );
	if ( ! $summary['count'] ) {
		return '';
	}
	$average = number_format_i18n( $summary['average'], 1 );
	/* translators: %s: number of reviews */
	$count   = sprintf( _n( '%s review', '%s reviews', $summary['count'], 'yeffoprint' ), number_format_i18n( $summary['count'] ) );

	return sprintf(
		'<a class="yp-rating-jump" href="#reviews" data-yp-rating-jump aria-label="%1$s">%2$s<strong>%3$s</strong><span class="yp-rating-jump__count">%4$s</span><span class="yp-rating-jump__go" aria-hidden="true"><svg viewBox="0 0 12 12" focusable="false"><path d="M2.5 4.5 6 8l3.5-3.5"/></svg></span></a>',
		/* translators: 1: average rating, 2: review count text */
		esc_attr( sprintf( __( 'Rated %1$s out of 5 from %2$s. See reviews', 'yeffoprint' ), $average, $count ) ),
		yeffoprint_render_stars( $summary['average'] ),
		esc_html( $average ),
		esc_html( $count )
	);
}

/* ---------------------------------------------------------------------
 * Homepage + /stickers/ showcase (patterns home-*.php, stickers-landing.php)
 * ------------------------------------------------------------------ */

/**
 * Page CSS for the homepage and the sticker landing page. Both use the
 * same product renders (assets/images/showcase/) and building blocks.
 */
function yeffoprint_enqueue_brand_showcase() {
	$is_stickers = is_page() && in_array( get_page_template_slug(), [ 'stickers', 'stickers.html' ], true );
	if ( ! is_front_page() && ! $is_stickers ) {
		return;
	}
	wp_enqueue_style(
		'yeffoprint-brand-showcase',
		get_theme_file_uri( 'assets/css/brand-showcase.css' ),
		[ 'yeffoprint-global' ],
		yeffoprint_asset_version( 'assets/css/brand-showcase.css' )
	);
}
add_action( 'wp_enqueue_scripts', 'yeffoprint_enqueue_brand_showcase', 20 );

/**
 * Dark storefront pages (Shop Labels, Stickers, 3D Prints, Web Design,
 * YeffoHealth, Contact), and the "work" pages with a dark title strip
 * ($kind 'work', blocks/work-strip): the block calls this while
 * the template renders, which in a block theme is before <head> and
 * <body> are printed, so the body class and stylesheet still land.
 */
function yeffoprint_mark_dark_page( string $kind = 'dark' ): void {
	$GLOBALS['yeffoprint_dark_page'] = 'work' === $kind ? 'work' : 'dark';
	if ( did_action( 'wp_enqueue_scripts' ) ) {
		yeffoprint_enqueue_dark_pages();
	}
}

function yeffoprint_is_dark_page(): bool {
	return ! empty( $GLOBALS['yeffoprint_dark_page'] );
}

function yeffoprint_enqueue_dark_pages(): void {
	if ( ! yeffoprint_is_dark_page() ) {
		return;
	}
	wp_enqueue_style(
		'yeffoprint-dark-pages',
		get_theme_file_uri( 'assets/css/dark-pages.css' ),
		[ 'yeffoprint-global' ],
		yeffoprint_asset_version( 'assets/css/dark-pages.css' )
	);
}
add_action( 'wp_enqueue_scripts', 'yeffoprint_enqueue_dark_pages', 30 );

add_filter( 'body_class', function ( array $classes ): array {
	if ( yeffoprint_is_dark_page() ) {
		// Work pages (blocks/work-strip) only get the dark header + title strip.
		$classes[] = 'work' === $GLOBALS['yeffoprint_dark_page'] ? 'yp-work-page' : 'yp-dark-page';
	}
	return $classes;
} );

/**
 * A product render from assets/images/showcase/ (3D renders of real
 * label designs and stickers on vials, laptops, bottles and boxes).
 */
function yeffoprint_showcase_img( string $name, string $alt, string $class = '', bool $eager = false ): string {
	$file = 'assets/images/showcase/' . $name . '.webp';
	$path = get_theme_file_path( $file );
	$size = @getimagesize( $path ); // phpcs:ignore WordPress.PHP.NoSilencedErrors.Discouraged
	return sprintf(
		'<img src="%1$s" alt="%2$s"%3$s%4$s loading="%5$s" decoding="async">',
		esc_url( get_theme_file_uri( $file ) . '?ver=' . ( file_exists( $path ) ? filemtime( $path ) : '1' ) ),
		esc_attr( $alt ),
		$class ? ' class="' . esc_attr( $class ) . '"' : '',
		$size ? sprintf( ' width="%d" height="%d"', (int) $size[0], (int) $size[1] ) : '',
		$eager ? 'eager' : 'lazy'
	);
}

/** "$0.37" from a float. */
function yeffoprint_showcase_money( float $amount ): string {
	return '$' . number_format_i18n( $amount, 2 );
}

/**
 * Live sticker prices for the showcase pages, read from the same settings
 * the Sticker Designer uses (admin Pricing), with today's values as a
 * fallback if the plugin is off.
 *
 * @return array{sizes: array<string,float>, finishes: array<string,array{name:string,add:float}>, contour: float, tiers: array<int,float>, sheets: array<int,array{key:string,price:float}>, min_qty: int, max_short: float, max_designs: int}
 */
function yeffoprint_sticker_showcase_data(): array {
	static $data = null;
	if ( null !== $data ) {
		return $data;
	}
	$data = [
		'sizes'       => [ '2x2' => 0.37, '3x3' => 0.65, '5x5' => 1.53 ],
		'finishes'    => [
			'glossy'      => [ 'name' => 'White Glossy', 'add' => 0.0 ],
			'matte'       => [ 'name' => 'White Matte', 'add' => 0.0 ],
			'holographic' => [ 'name' => 'Holographic', 'add' => 0.03 ],
			'prism'       => [ 'name' => 'Prism', 'add' => 0.03 ],
			'clear'       => [ 'name' => 'Clear', 'add' => 0.02 ],
		],
		'contour'     => 0.03,
		'tiers'       => [ 100 => 5.0, 250 => 10.0, 500 => 15.0, 1000 => 20.0 ],
		'sheets'      => [ [ 'key' => '4x6', 'price' => 1.84 ], [ 'key' => '5.5x8.5', 'price' => 3.40 ], [ 'key' => '8.5x11', 'price' => 6.61 ] ],
		'min_qty'     => 10,
		'max_short'   => 18.0,
		'max_designs' => 12,
	];
	if ( ! class_exists( 'YeffoPrint_Sticker_Pricing' ) || ! class_exists( 'YeffoPrint_Sticker_Size_Meta' ) ) {
		return $data;
	}

	$sizes = [];
	foreach ( get_posts( [ 'post_type' => 'yp_sticker_size', 'post_status' => 'publish', 'posts_per_page' => -1, 'orderby' => 'menu_order title', 'order' => 'ASC' ] ) as $post ) {
		if ( get_post_meta( $post->ID, YeffoPrint_Sticker_Size_Meta::IS_CUSTOM, true ) ) {
			continue;
		}
		$price = (float) get_post_meta( $post->ID, YeffoPrint_Sticker_Size_Meta::PRICE, true );
		if ( $price > 0 ) {
			$sizes[ strtolower( trim( $post->post_title ) ) ] = $price;
		}
	}
	if ( $sizes ) {
		$data['sizes'] = $sizes;
	}

	if ( class_exists( 'YeffoPrint_Commerce_Record_Meta' ) ) {
		$finishes = [];
		foreach ( YeffoPrint_Commerce_Record_Meta::get_materials_for( 'sticker' ) as $material ) {
			if ( ! get_post_meta( $material->ID, YeffoPrint_Commerce_Record_Meta::IN_STOCK, true ) ) {
				continue;
			}
			$finish = YeffoPrint_Commerce_Record_Meta::swatch_finish( $material );
			if ( isset( $data['finishes'][ $finish ] ) && ! isset( $finishes[ $finish ] ) ) {
				$finishes[ $finish ] = [
					'name' => $material->post_title,
					'add'  => (float) get_post_meta( $material->ID, YeffoPrint_Commerce_Record_Meta::PRICE_ADJUSTMENT, true ),
				];
			}
		}
		if ( $finishes ) {
			// Keep the page's order (glossy, matte, holographic, prism, clear).
			$data['finishes'] = array_intersect_key( array_replace( $data['finishes'], $finishes ), $finishes );
		}
	}

	$shapes          = YeffoPrint_Sticker_Pricing::get_shape_adjustments();
	$data['contour'] = (float) ( $shapes['custom'] ?? $data['contour'] );

	$tiers = [];
	foreach ( (array) YeffoPrint_Sticker_Pricing::get_tiers() as $tier ) {
		if ( 'percent' === ( $tier['type'] ?? '' ) && ! empty( $tier['threshold'] ) ) {
			$tiers[ (int) $tier['threshold'] ] = (float) $tier['value'];
		}
	}
	ksort( $tiers );
	$data['tiers'] = $tiers;

	$settings = YeffoPrint_Sticker_Pricing::custom_size_settings();
	$sheets   = [];
	foreach ( (array) ( $settings['sheet_sizes'] ?? [] ) as $sheet ) {
		if ( ! empty( $sheet['key'] ) && ! empty( $sheet['price'] ) ) {
			$sheets[] = [ 'key' => (string) $sheet['key'], 'price' => (float) $sheet['price'] ];
		}
	}
	if ( $sheets ) {
		$data['sheets'] = $sheets;
	}
	$data['min_qty']     = (int) ( $settings['min_quantity'] ?? $data['min_qty'] );
	$data['max_short']   = (float) ( $settings['custom_max_short_in'] ?? $data['max_short'] );
	$data['max_designs'] = (int) ( $settings['sheet_max_designs'] ?? $data['max_designs'] );

	return $data;
}

/** Price of one sticker before volume discounts, or 0 when that size isn't sold. */
function yeffoprint_sticker_showcase_each( string $size, string $finish, bool $contour ): float {
	$d = yeffoprint_sticker_showcase_data();
	if ( ! isset( $d['sizes'][ $size ] ) ) {
		return 0.0;
	}
	return $d['sizes'][ $size ] + ( $d['finishes'][ $finish ]['add'] ?? 0.0 ) + ( $contour ? $d['contour'] : 0.0 );
}

/** Lowest per-sticker price (smallest preset size, plain finish). */
function yeffoprint_sticker_showcase_from(): float {
	$d = yeffoprint_sticker_showcase_data();
	return $d['sizes'] ? (float) min( $d['sizes'] ) : 0.0;
}

/** A Sticker Designer link that opens with these options already picked. */
function yeffoprint_sticker_designer_url( array $preset = [] ): string {
	return add_query_arg( array_map( 'rawurlencode', $preset ), home_url( '/custom-stickers/' ) );
}

/** Lowest web design package price, from the published packages (0 if none). */
function yeffoprint_web_design_from_price(): float {
	if ( ! class_exists( 'YeffoPrint_Web_Design_Package_Meta' ) ) {
		return 0.0;
	}
	$low = 0.0;
	foreach ( YeffoPrint_Web_Design_Package_Meta::get_published() as $post ) {
		$checkout = (float) get_post_meta( $post->ID, YeffoPrint_Web_Design_Package_Meta::CHECKOUT_PRICE, true );
		if ( $checkout <= 0 ) {
			$checkout = (float) preg_replace( '/[^0-9.]/', '', (string) get_post_meta( $post->ID, YeffoPrint_Web_Design_Package_Meta::PRICE, true ) );
		}
		if ( $checkout > 0 && ( ! $low || $checkout < $low ) ) {
			$low = $checkout;
		}
	}
	return $low;
}
