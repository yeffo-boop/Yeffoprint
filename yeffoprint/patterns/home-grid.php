<?php
/**
 * Title: Home grid
 * Slug: yeffoprint/home-grid
 * Categories: yeffoprint
 * Inserter: no
 *
 * Homepage "Pick where to start" photo grid under the full-screen hero
 * (patterns/home-hero.php), then a short reviews row. Starting prices
 * are read live; photos are assets/images/showcase/photo-*.webp.
 */

defined( 'ABSPATH' ) || exit;

$yp_label_from   = function_exists( 'yeffoprint_core_base_unit_price' ) ? (float) yeffoprint_core_base_unit_price() : 0.0;
$yp_sticker_from = function_exists( 'yeffoprint_sticker_showcase_from' ) ? yeffoprint_sticker_showcase_from() : 0.0;
$yp_web_from     = function_exists( 'yeffoprint_web_design_from_price' ) ? yeffoprint_web_design_from_price() : 0.0;
$yp_money        = static function ( float $n ): string {
	return function_exists( 'yeffoprint_showcase_money' ) ? yeffoprint_showcase_money( $n ) : '$' . number_format( $n, 2 );
};
$yp_img          = static function ( string $name, string $alt ): string {
	return function_exists( 'yeffoprint_showcase_img' ) ? yeffoprint_showcase_img( $name, $alt, 'yp-hg-tile__bg' ) : '';
};
$yp_reviews      = class_exists( 'YeffoPrint_Order_Reviews' ) ? YeffoPrint_Order_Reviews::published( '', 2 ) : [];
$yp_summary      = class_exists( 'YeffoPrint_Order_Reviews' ) ? YeffoPrint_Order_Reviews::summary() : [ 'average' => 0, 'count' => 0 ];
// Live "12,400+ labels printed" counter from real orders (class-store-stats.php).
$yp_stats        = class_exists( 'YeffoPrint_Store_Stats' ) ? YeffoPrint_Store_Stats::items() : [];

$tiles = [
	[
		'mod'   => 'big',
		'url'   => home_url( '/shop-labels/' ),
		'photo' => 'photo-vials',
		'alt'   => __( 'Three peptide vials wearing YeffoDesign label templates', 'yeffoprint' ),
		'kick'  => __( 'Labels', 'yeffoprint' ),
		'title' => __( 'Labels that look like the product costs more.', 'yeffoprint' ),
		'line'  => __( 'Pick a template or get a custom design. Waterproof stock, exact color, proof before print.', 'yeffoprint' ),
		/* translators: %s: price */
		'chip'  => $yp_label_from > 0 ? sprintf( __( 'from %s/label', 'yeffoprint' ), $yp_money( $yp_label_from ) ) : '',
	],
	[
		'mod'   => '',
		'url'   => home_url( '/custom-stickers/' ),
		'photo' => 'photo-laptop-stickers',
		'alt'   => __( 'Laptop lid with holographic and glossy die-cut stickers', 'yeffoprint' ),
		'kick'  => __( 'Stickers', 'yeffoprint' ),
		'title' => __( 'Custom stickers', 'yeffoprint' ),
		'line'  => __( 'Upload your art and watch the cut line appear.', 'yeffoprint' ),
		/* translators: %s: price */
		'chip'  => $yp_sticker_from > 0 ? sprintf( __( 'from %s', 'yeffoprint' ), $yp_money( $yp_sticker_from ) ) : '',
	],
	[
		'mod'   => '',
		'url'   => home_url( '/web-design/' ),
		'photo' => 'photo-laptop-store',
		'alt'   => __( 'Laptop showing an online store for handmade candles and stickers', 'yeffoprint' ),
		'kick'  => __( 'Web design', 'yeffoprint' ),
		'title' => __( 'Online stores', 'yeffoprint' ),
		'line'  => __( 'Domain, email and checkout set up for you.', 'yeffoprint' ),
		/* translators: %s: price */
		'chip'  => $yp_web_from > 0 ? sprintf( __( 'from $%s', 'yeffoprint' ), number_format_i18n( $yp_web_from, floor( $yp_web_from ) == $yp_web_from ? 0 : 2 ) ) : '',
	],
	[
		'mod'   => '',
		'url'   => home_url( '/food-labels/' ),
		'photo' => 'photo-jar',
		'alt'   => __( 'Amber candle jar with a clear pine label', 'yeffoprint' ),
		'kick'  => __( 'Labels', 'yeffoprint' ),
		'title' => __( 'Food & pantry', 'yeffoprint' ),
		'line'  => __( 'Ingredients, allergens and dates built in.', 'yeffoprint' ),
		'chip'  => '',
	],
	[
		'mod'   => '',
		'url'   => home_url( '/sticker-packs/' ),
		'photo' => 'photo-mailer',
		'alt'   => __( 'Shipping box with a round sun logo sticker and a thank-you card', 'yeffoprint' ),
		'kick'  => __( 'Stickers', 'yeffoprint' ),
		'title' => __( 'Thank-you packs', 'yeffoprint' ),
		'line'  => __( '25, 50 or 100 with your own QR code.', 'yeffoprint' ),
		'chip'  => '',
	],
	[
		'mod'   => 'wide',
		'url'   => home_url( '/contact/' ),
		'photo' => 'photo-one-brand',
		'alt'   => __( 'One sun logo on a store website, a candle jar label and a shipping box sticker', 'yeffoprint' ),
		'kick'  => __( 'One brand', 'yeffoprint' ),
		'title' => __( 'From the bottle to the browser.', 'yeffoprint' ),
		'line'  => __( 'Same logo and colors on your label, box sticker and store.', 'yeffoprint' ),
		'chip'  => '',
	],
	[
		'mod'   => 'prints',
		'url'   => home_url( '/3d-prints/' ),
		'photo' => '',
		'alt'   => '',
		'kick'  => __( '3D Prints', 'yeffoprint' ),
		'title' => __( 'Vial boxes & cases', 'yeffoprint' ),
		'line'  => __( 'Printed to order in the filament color you pick.', 'yeffoprint' ),
		'chip'  => '',
	],
];
?>
<!-- wp:html -->
<section class="yp-hg">
	<div class="yp-hg__wrap">
		<header class="yp-hg__head">
			<div>
				<p class="yp-hh-eyebrow yp-hg__eyebrow"><?php esc_html_e( 'What we make', 'yeffoprint' ); ?></p>
				<h2 class="yp-hg__title"><?php esc_html_e( 'Pick where to start.', 'yeffoprint' ); ?></h2>
			</div>
			<a class="yp-hh-btn yp-hh-btn--ghost yp-hg__quote" href="<?php echo esc_url( home_url( '/contact/' ) ); ?>"><?php esc_html_e( 'Get a quote', 'yeffoprint' ); ?> <span aria-hidden="true">→</span></a>
		</header>

		<div class="yp-hg__grid">
			<?php foreach ( $tiles as $tile ) : ?>
			<a class="yp-hg-tile<?php echo $tile['mod'] ? ' yp-hg-tile--' . esc_attr( $tile['mod'] ) : ''; ?>" href="<?php echo esc_url( $tile['url'] ); ?>">
				<?php if ( $tile['photo'] ) : ?>
					<?php echo $yp_img( $tile['photo'], $tile['alt'] ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- escaped in yeffoprint_showcase_img(). ?>
				<?php else : ?>
					<svg class="yp-hg-tile__cube" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1" aria-hidden="true"><path d="M12 2l9 5v10l-9 5-9-5V7z"/><path d="M12 22V12M21 7l-9 5-9-5"/></svg>
				<?php endif; ?>
				<span class="yp-hg-tile__shade"></span>
				<?php if ( $tile['chip'] ) : ?><span class="yp-hg-tile__chip"><?php echo esc_html( $tile['chip'] ); ?></span><?php endif; ?>
				<span class="yp-hg-tile__body">
					<span class="yp-hh-eyebrow"><?php echo esc_html( $tile['kick'] ); ?></span>
					<span class="yp-hg-tile__title"><?php echo esc_html( $tile['title'] ); ?></span>
					<span class="yp-hg-tile__line"><?php echo esc_html( $tile['line'] ); ?></span>
				</span>
			</a>
			<?php endforeach; ?>
		</div>

		<?php if ( $yp_stats ) : ?>
		<ul class="yp-hg__stats" aria-label="<?php esc_attr_e( 'YeffoDesign by the numbers', 'yeffoprint' ); ?>">
			<?php foreach ( $yp_stats as $stat ) : ?>
			<li><b><?php echo esc_html( $stat[0] ); ?></b><span><?php echo esc_html( $stat[1] ); ?></span></li>
			<?php endforeach; ?>
		</ul>
		<?php endif; ?>

		<?php if ( $yp_reviews ) : ?>
		<div class="yp-hg__reviews">
			<?php if ( ! empty( $yp_summary['count'] ) ) : ?>
			<div class="yp-hg-rev yp-hg-rev--sum">
				<span class="yp-hh-eyebrow"><?php esc_html_e( 'Reviews', 'yeffoprint' ); ?></span>
				<b><?php echo esc_html( number_format_i18n( (float) $yp_summary['average'], 1 ) ); ?> ★</b>
				<small><?php echo esc_html( sprintf( /* translators: %s: number of reviews */ _n( 'from %s review', 'average from %s reviews', (int) $yp_summary['count'], 'yeffoprint' ), number_format_i18n( (int) $yp_summary['count'] ) ) ); ?></small>
			</div>
			<?php endif; ?>
			<?php foreach ( $yp_reviews as $review ) :
				$rating = max( 0, min( 5, (int) $review['rating'] ) );
				?>
			<figure class="yp-hg-rev">
				<span class="yp-hg-rev__stars" aria-label="<?php echo esc_attr( sprintf( /* translators: %d: star rating */ __( '%d out of 5 stars', 'yeffoprint' ), $rating ) ); ?>"><?php echo esc_html( str_repeat( '★', $rating ) ); ?></span>
				<?php if ( '' !== trim( (string) $review['text'] ) ) : ?>
				<blockquote>&ldquo;<?php echo esc_html( wp_trim_words( $review['text'], 24, '…' ) ); ?>&rdquo;</blockquote>
				<?php endif; ?>
				<figcaption><?php echo esc_html( $review['name'] ); ?> · <?php esc_html_e( 'Verified buyer', 'yeffoprint' ); ?></figcaption>
			</figure>
			<?php endforeach; ?>
		</div>
		<?php endif; ?>
	</div>
</section>
<!-- /wp:html -->
