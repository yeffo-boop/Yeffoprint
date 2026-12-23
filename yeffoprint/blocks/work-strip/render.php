<?php
/**
 * Dark title strip for the "work" pages (Sticker Designer, Create a
 * Custom Label, label template and 3D print product pages, cart,
 * checkout): option A of mockups/work-pages/. Sits between the header
 * and <main>; rendering it adds body.yp-work-page (dark header, see
 * dark-pages.css). The work area below keeps its light look.
 *
 * Product pages keep their own <h1> (configurator.js and the print
 * block need it), hidden visually by dark-pages.css; the strip shows the
 * same title. Step chips jump to the page's own numbered steps
 * (site.js initWorkStrip()); on cart/checkout they show where you are.
 *
 * @var array $attributes Block attributes (page).
 */

defined( 'ABSPATH' ) || exit;

$yp_page = sanitize_key( $attributes['page'] ?? '' );

$strip = [
	'crumbs' => [],
	'eb'     => '',
	'h1'     => '',
	'em'     => '',
	'tag'    => 'h1',
	'lede'   => '',
	'steps'  => [],
	'jump'   => '',
	'match'  => [],
	'on'     => -1,
	'join'   => false,
	'data'   => '', // data-* attribute pair for JS that rewrites the title/lede (e.g. 'sp' -> data-sp-title / data-sp-lede).
];

switch ( $yp_page ) {
	case 'stickers':
		$strip = array_merge( $strip, [
			'eb'    => __( 'Custom stickers', 'yeffoprint' ),
			'h1'    => __( 'Design your', 'yeffoprint' ),
			'em'    => __( 'stickers.', 'yeffoprint' ),
			'lede'  => __( 'Upload your art and watch it become a sticker. Pick how it\'s cut, the shape, size and material, and see the price as you go. A designer still checks every file before it prints.', 'yeffoprint' ),
			'steps' => [ __( 'Artwork', 'yeffoprint' ), __( 'Cut', 'yeffoprint' ), __( 'Size', 'yeffoprint' ), __( 'Material', 'yeffoprint' ), __( 'Quantity', 'yeffoprint' ) ],
			'jump'  => '.yp-sd__step',
		] );
		break;

	case 'sticker-packs':
		// assets/js/sticker-packs.js swaps the title and lede when the
		// shopper changes tabs (its COPY list holds the same words).
		$packs = [
			'thank-you' => [ __( 'Thank-you', 'yeffoprint' ), __( 'stickers.', 'yeffoprint' ), __( 'Ready-made designs in packs of 25, 50 or 100. Add your shop name, @handle, logo or a QR code, and you\'ll see exactly what prints. No design fee and no waiting for a proof.', 'yeffoprint' ) ],
			'vial'      => [ __( 'Vial-top', 'yeffoprint' ), __( 'QR stickers.', 'yeffoprint' ), __( 'Round stickers sized for vial caps: 0.5" for 2mL and 3mL vials, 0.75" for 10mL. Each QR code gets its own short link, so you can change what it opens later (a test report, your inventory, any link) without reprinting.', 'yeffoprint' ) ],
			'home'      => [ __( 'Candle & jar', 'yeffoprint' ), __( 'stickers.', 'yeffoprint' ), __( 'Fill in your shop name, scent or product, and you\'ll see exactly what prints. Packs of 25, 50 or 100, or a pantry set with your own words. No design fee and no waiting for a proof.', 'yeffoprint' ) ],
		];
		$pick = sanitize_key( wp_unslash( $_GET['collection'] ?? '' ) ); // phpcs:ignore WordPress.Security.NonceVerification.Recommended
		$pack = $packs[ $pick ] ?? $packs['thank-you'];
		$strip = array_merge( $strip, [
			'eb'    => __( 'Sticker packs', 'yeffoprint' ),
			'h1'    => $pack[0],
			'em'    => $pack[1],
			'lede'  => $pack[2],
			'steps' => [ __( 'Design', 'yeffoprint' ), __( 'Make it yours', 'yeffoprint' ), __( 'Material', 'yeffoprint' ), __( 'Pack size', 'yeffoprint' ) ],
			'jump'  => '.yp-sp__h',
			'data'  => 'sp',
		] );
		break;

	case 'pen-measurements':
		$strip = array_merge( $strip, [
			'eb'   => __( 'YeffoWraps', 'yeffoprint' ),
			'h1'   => __( 'Pen measurement', 'yeffoprint' ),
			'em'   => __( 'guide.', 'yeffoprint' ),
			'lede' => __( 'For V2, V3 and HumaPen Savvio pens. A few quick caliper measurements help us make wraps that fit your exact pen.', 'yeffoprint' ),
		] );
		break;

	case 'car-decals':
		$strip = array_merge( $strip, [
			'eb'   => __( 'Car decals', 'yeffoprint' ),
			'h1'   => __( 'Decals made for', 'yeffoprint' ),
			'em'   => __( 'the road.', 'yeffoprint' ),
			'lede' => __( 'Full-color printed decals or cut vinyl lettering for windows, doors, bumpers, boats and trailers. Outdoor vinyl, see it on a car at true size, order just one.', 'yeffoprint' ),
		] );
		break;

	case 'window-decals':
		$strip = array_merge( $strip, [
			'eb'   => __( 'Window decals', 'yeffoprint' ),
			'h1'   => __( 'Your hours,', 'yeffoprint' ),
			'em'   => __( 'on the glass.', 'yeffoprint' ),
			'lede' => __( 'Store hours, names and logos for shop doors and windows. Set your hours, see it on the glass at true size, order just one.', 'yeffoprint' ),
		] );
		break;

	case 'brand-bundles':
		$strip = array_merge( $strip, [
			'eb'   => __( 'Brand bundles', 'yeffoprint' ),
			'h1'   => __( 'One brand,', 'yeffoprint' ),
			'em'   => __( 'every piece.', 'yeffoprint' ),
			'lede' => __( 'Enter your compounds once. Your vial labels, boxes, caps and thank-you stickers all come out matching.', 'yeffoprint' ),
		] );
		break;

	case 'phone-skins':
		$strip = array_merge( $strip, [
			'eb'   => __( 'Phone skins', 'yeffoprint' ),
			'h1'   => __( 'Your phone,', 'yeffoprint' ),
			'em'   => __( 'your design.', 'yeffoprint' ),
			'lede' => __( 'Upload a photo or pick a pattern, add your name, and see it on your phone. Printed, laminated vinyl skins cut to fit, starting with iPhone.', 'yeffoprint' ),
		] );
		break;

	case 'card-skins':
		$strip = array_merge( $strip, [
			'eb'   => __( 'Card skins', 'yeffoprint' ),
			'h1'   => __( 'Your card,', 'yeffoprint' ),
			'em'   => __( 'your design.', 'yeffoprint' ),
			'lede' => __( 'Upload a photo or pick a pattern, add your name, and see it on your card. Printed vinyl skins for the front of credit, debit and gift cards, with the chip left open.', 'yeffoprint' ),
		] );
		break;

	case 'yeffowraps':
		$strip = array_merge( $strip, [
			'eb'   => __( 'YeffoWraps', 'yeffoprint' ),
			'h1'   => __( 'Wraps made for', 'yeffoprint' ),
			'em'   => __( 'your pens.', 'yeffoprint' ),
			'lede' => __( 'Printed, laminated wraps for V2, V3 and Savvio peptide pens. Pick a design, add your compound and strength, and see it on your pen in 3D.', 'yeffoprint' ),
		] );
		break;

	case 'custom':
		$strip = array_merge( $strip, [
			'eb'    => __( 'Fully custom', 'yeffoprint' ),
			'h1'    => __( 'Create a', 'yeffoprint' ),
			'em'    => __( 'custom label.', 'yeffoprint' ),
			'lede'  => __( 'Tell us about your brand and we\'ll build a one-off label from scratch. A designer reviews every request and sends a proof before anything prints.', 'yeffoprint' ),
			'steps' => [ __( 'Your labels', 'yeffoprint' ), __( 'Your brand', 'yeffoprint' ), __( 'Your order', 'yeffoprint' ) ],
			'jump'  => '.yp-custom-order__step',
		] );
		break;

	case 'template':
		$terms  = get_the_terms( get_the_ID(), 'yp_product_type' );
		$base   = get_post_type_archive_link( 'yp_template' ) ?: home_url( '/shop-labels/' );
		$crumbs = [ [ __( 'Shop Labels', 'yeffoprint' ), $base ] ];
		if ( $terms && ! is_wp_error( $terms ) ) {
			$crumbs[] = [ $terms[0]->name, add_query_arg( 'yp_product_type', $terms[0]->slug, $base ) ];
		}
		$strip = array_merge( $strip, [
			'crumbs' => $crumbs,
			'eb'     => __( 'Label template', 'yeffoprint' ),
			'h1'     => get_the_title(),
			'tag'    => 'p',
			'steps'  => [ __( 'Size', 'yeffoprint' ), __( 'Material', 'yeffoprint' ), __( 'Colors', 'yeffoprint' ), __( 'Your details', 'yeffoprint' ) ],
			'jump'   => '#yp-configurator h2',
			'match'  => [ 'Size', 'Material', 'colors', 'Customize' ],
		] );
		// YeffoWraps pen wrap design: back to the YeffoWraps page, "Pen wrap" eyebrow.
		if ( class_exists( 'YeffoPrint_Pen_Wraps' ) && YeffoPrint_Pen_Wraps::is_wrap_template( (int) get_the_ID() ) ) {
			$strip['crumbs'] = [ [ 'YeffoWraps', home_url( '/' . YeffoPrint_Pen_Wraps::PAGE_SLUG . '/' ) ] ];
			$strip['eb']     = __( 'Pen wrap', 'yeffoprint' );
			$strip['steps']  = [ __( 'Pen', 'yeffoprint' ), __( 'Material', 'yeffoprint' ), __( 'Colors', 'yeffoprint' ), __( 'Your details', 'yeffoprint' ) ];
		}
		break;

	case 'print':
		$strip = array_merge( $strip, [
			'crumbs' => [ [ __( 'Home', 'yeffoprint' ), home_url( '/' ) ], [ __( '3D Prints', 'yeffoprint' ), get_post_type_archive_link( 'yp_print' ) ?: home_url( '/3d-prints/' ) ] ],
			'eb'     => __( '3D prints', 'yeffoprint' ),
			'h1'     => get_the_title(),
			'tag'    => 'p',
		] );
		break;

	case 'cart':
		$strip = array_merge( $strip, [
			'eb'    => __( 'Your cart', 'yeffoprint' ),
			'h1'    => __( 'Almost', 'yeffoprint' ),
			'em'    => __( 'there.', 'yeffoprint' ),
			'lede'  => __( 'Printed to order and shipped from Oregon.', 'yeffoprint' ),
			'steps' => [ __( 'Cart', 'yeffoprint' ), __( 'Checkout', 'yeffoprint' ), __( 'Done', 'yeffoprint' ) ],
			'on'    => 0,
		] );
		if ( function_exists( 'WC' ) && WC()->cart && WC()->cart->is_empty() ) {
			$strip['h1']   = __( 'Your cart is', 'yeffoprint' );
			$strip['em']   = __( 'empty.', 'yeffoprint' );
			$strip['lede'] = '';
		}
		break;

	case 'checkout':
		$strip = array_merge( $strip, [
			'eb'    => __( 'Secure checkout', 'yeffoprint' ),
			'h1'    => __( 'Check', 'yeffoprint' ),
			'em'    => __( 'out.', 'yeffoprint' ),
			'join'  => true,
			'steps' => [ __( 'Cart', 'yeffoprint' ), __( 'Checkout', 'yeffoprint' ), __( 'Done', 'yeffoprint' ) ],
			'on'    => function_exists( 'is_order_received_page' ) && is_order_received_page() ? 2 : 1,
		] );
		if ( 2 === $strip['on'] ) {
			$strip['eb'] = __( 'Order placed', 'yeffoprint' );
			$strip['h1'] = __( 'Thank', 'yeffoprint' );
			$strip['em'] = __( 'you.', 'yeffoprint' );
			$strip['join'] = false;
		}
		break;

	case 'legal':
		$strip = array_merge( $strip, [
			'eb' => __( 'Legal', 'yeffoprint' ),
			'h1' => get_the_title(),
		] );
		break;

	case 'review':
		// assets/js/leave-review.js swaps the title once a review is sent.
		$strip = array_merge( $strip, [
			'eb'   => __( 'Your review', 'yeffoprint' ),
			'h1'   => __( 'How did', 'yeffoprint' ),
			'em'   => __( 'we do?', 'yeffoprint' ),
			'data' => 'yp-lr',
		] );
		break;

	case 'page':
		// Generic pages (page.html / index.html): the page's own title.
		$strip = array_merge( $strip, [
			'eb' => function_exists( 'is_account_page' ) && is_account_page() ? __( 'Your account', 'yeffoprint' ) : '',
			'h1' => is_404() ? __( 'Page not', 'yeffoprint' ) : get_the_title(),
			'em' => is_404() ? __( 'found.', 'yeffoprint' ) : '',
		] );
		break;

	default:
		// Any other page names its words in the block attributes.
		if ( '' === trim( (string) ( $attributes['title'] ?? '' ) ) ) {
			return;
		}
		$strip = array_merge( $strip, [
			'eb'   => (string) ( $attributes['eyebrow'] ?? '' ),
			'h1'   => (string) $attributes['title'],
			'em'   => (string) ( $attributes['em'] ?? '' ),
			'lede' => (string) ( $attributes['lede'] ?? '' ),
		] );
}

if ( function_exists( 'yeffoprint_mark_dark_page' ) ) {
	yeffoprint_mark_dark_page( 'work' );
}

$tag = 'h1' === $strip['tag'] ? 'h1' : 'p';
?>
<section <?php echo get_block_wrapper_attributes( [ 'class' => 'yp-ws yp-ws--' . $yp_page ] ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>>
	<div class="yp-ws__in">
		<div class="yp-ws__copy">
			<?php if ( $strip['crumbs'] ) : ?>
				<nav class="yp-ws__crumbs" aria-label="<?php esc_attr_e( 'Breadcrumb', 'yeffoprint' ); ?>">
					<?php foreach ( $strip['crumbs'] as $crumb ) : ?>
						<a href="<?php echo esc_url( $crumb[1] ); ?>"><?php echo esc_html( $crumb[0] ); ?></a><span aria-hidden="true">/</span>
					<?php endforeach; ?>
					<span aria-current="page"><?php echo esc_html( $strip['h1'] ); ?></span>
				</nav>
			<?php endif; ?>
			<?php if ( $strip['eb'] ) : ?>
				<p class="yp-ws__eyebrow"><?php echo esc_html( $strip['eb'] ); ?></p>
			<?php endif; ?>
			<<?php echo $tag; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?> class="yp-ws__title"<?php echo $strip['data'] ? ' data-' . esc_attr( $strip['data'] ) . '-title' : ''; ?><?php echo 'p' === $tag ? ' aria-hidden="true"' : ''; ?>><?php echo esc_html( $strip['h1'] ); ?><?php if ( $strip['em'] ) : ?><?php echo $strip['join'] ? '' : ' '; ?><em><?php echo esc_html( $strip['em'] ); ?></em><?php endif; ?></<?php echo $tag; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>>
			<?php if ( $strip['lede'] ) : ?>
				<p class="yp-ws__lede"<?php echo $strip['data'] ? ' data-' . esc_attr( $strip['data'] ) . '-lede' : ''; ?>><?php echo esc_html( $strip['lede'] ); ?></p>
			<?php endif; ?>
		</div>
		<?php if ( $strip['steps'] ) : ?>
			<?php if ( $strip['jump'] ) : ?>
				<nav class="yp-ws__steps" aria-label="<?php esc_attr_e( 'Jump to a step', 'yeffoprint' ); ?>" data-yp-ws-jump="<?php echo esc_attr( $strip['jump'] ); ?>">
					<?php foreach ( $strip['steps'] as $i => $step ) : ?>
						<button type="button" class="yp-ws__step" data-yp-ws-step="<?php echo (int) $i; ?>"<?php echo isset( $strip['match'][ $i ] ) ? ' data-yp-ws-match="' . esc_attr( $strip['match'][ $i ] ) . '"' : ''; ?>><span><?php echo (int) $i + 1; ?></span> <?php echo esc_html( $step ); ?></button>
					<?php endforeach; ?>
				</nav>
			<?php else : ?>
				<ol class="yp-ws__steps">
					<?php foreach ( $strip['steps'] as $i => $step ) : ?>
						<li class="yp-ws__step<?php echo $i === $strip['on'] ? ' is-current' : ( $i < $strip['on'] ? ' is-done' : '' ); ?>"<?php echo $i === $strip['on'] ? ' aria-current="step"' : ''; ?>><span><?php echo (int) $i + 1; ?></span> <?php echo esc_html( $step ); ?></li>
					<?php endforeach; ?>
				</ol>
			<?php endif; ?>
		<?php endif; ?>
	</div>
</section>
