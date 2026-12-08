<?php
/**
 * Title: Home hero
 * Slug: yeffoprint/home-hero
 * Categories: yeffoprint
 * Inserter: no
 *
 * Full-screen homepage hero that slides through a few full-bleed
 * photo slides. Any Homepage Promo theme that is on (Settings >
 * Homepage Promo, YeffoPrint_Admin_Menu::active_promo_banners()) comes
 * first, in that theme's colors, then the three fixed brand slides.
 * site.js initHomeHero() advances it; without JS the first slide shows.
 * Photos are assets/images/showcase/photo-*.webp.
 */

defined( 'ABSPATH' ) || exit;

$yp_label_from = function_exists( 'yeffoprint_core_base_unit_price' ) ? (float) yeffoprint_core_base_unit_price() : 0.0;
$yp_summary    = class_exists( 'YeffoPrint_Order_Reviews' ) ? YeffoPrint_Order_Reviews::summary() : [ 'average' => 0, 'count' => 0 ];
$yp_promos     = class_exists( 'YeffoPrint_Admin_Menu' ) && method_exists( 'YeffoPrint_Admin_Menu', 'active_promo_banners' ) ? YeffoPrint_Admin_Menu::active_promo_banners() : [];

/** Brightest of a theme's bar/accent colors, used to highlight the offer on a dark photo. */
$yp_bright = static function ( array $theme ): string {
	$best  = '#FFE600';
	$score = -1.0;
	foreach ( array_merge( (array) ( $theme['bars'] ?? [] ), [ $theme['accent'] ?? '' ] ) as $hex ) {
		if ( ! preg_match( '/^#([0-9a-f]{6})$/i', (string) $hex, $m ) ) {
			continue;
		}
		$rgb = array_map( 'hexdec', str_split( $m[1], 2 ) );
		$lum = 0.2126 * $rgb[0] + 0.7152 * $rgb[1] + 0.0722 * $rgb[2];
		if ( $lum > $score ) {
			$score = $lum;
			$best  = $hex;
		}
	}
	return $best;
};

/** Newest published 3D print photo, for the 3D Prints Are Back promo. */
$yp_print_photo = static function (): string {
	$ids = get_posts( [
		'post_type'      => 'yp_print',
		'post_status'    => 'publish',
		'posts_per_page' => 1,
		'fields'         => 'ids',
		'meta_key'       => '_thumbnail_id', // phpcs:ignore WordPress.DB.SlowDBQuery.slow_db_query_meta_key
	] );
	return $ids ? (string) get_the_post_thumbnail_url( $ids[0], 'full' ) : '';
};

$yp_img = static function ( string $name, bool $eager ): string {
	return function_exists( 'yeffoprint_showcase_img' ) ? yeffoprint_showcase_img( $name, '', 'yp-hh-slide__bg', $eager ) : '';
};

$slides = [];

foreach ( $yp_promos as $banner ) {
	$theme = $banner['theme'];
	$cta   = $theme['cta_url'] ?? home_url( '/shop-labels/' );
	$photo = 'photo-mailer';
	if ( false !== strpos( $cta, '/web-design' ) ) {
		$photo = 'photo-laptop-store';
	} elseif ( false !== strpos( $cta, '/custom-design' ) ) {
		$photo = 'photo-vials';
	}
	$slides[] = [
		'kind'  => 'promo',
		'tab'   => $theme['label'] ?? __( 'Sale', 'yeffoprint' ),
		'photo' => $photo,
		'url'   => 'prints' === ( $theme['visual'] ?? '' ) ? $yp_print_photo() : '',
		'b'     => $banner,
	];
}

$slides[] = [ 'kind' => 'brand', 'tab' => __( 'Designed to stand out', 'yeffoprint' ), 'photo' => 'photo-one-brand' ];
$slides[] = [ 'kind' => 'stickers', 'tab' => __( 'Stickers', 'yeffoprint' ), 'photo' => 'photo-laptop-stickers' ];
$slides[] = [ 'kind' => 'web', 'tab' => __( 'Web design', 'yeffoprint' ), 'photo' => 'photo-laptop-store' ];

$count = count( $slides );
?>
<!-- wp:html -->
<section class="yp-hh" data-yp-home-hero aria-roledescription="carousel" aria-label="<?php esc_attr_e( 'Featured', 'yeffoprint' ); ?>">
	<?php foreach ( $slides as $i => $slide ) :
		$style = '';
		if ( 'promo' === $slide['kind'] ) {
			$t     = $slide['b']['theme'];
			$style = sprintf(
				'--yp-hh-tint:%1$s;--yp-hh-glow:%2$s;--yp-hh-hi:%3$s;--yp-hh-accent:%4$s;--yp-hh-accent-ink:%5$s;--yp-hh-code-bg:%6$s;--yp-hh-code-ink:%7$s;',
				esc_attr( $t['bg'] ),
				esc_attr( $t['glow_a'] ),
				esc_attr( $yp_bright( $t ) ),
				esc_attr( $t['accent'] ),
				esc_attr( $t['accent_ink'] ),
				esc_attr( $t['code_bg'] ),
				esc_attr( $t['code_ink'] )
			);
		}
		?>
	<div class="yp-hh-slide yp-hh-slide--<?php echo esc_attr( $slide['kind'] ); ?><?php echo 0 === $i ? ' is-active' : ''; ?>" data-yp-hh-slide role="group" aria-roledescription="slide" aria-label="<?php echo esc_attr( sprintf( '%d / %d', $i + 1, $count ) ); ?>"<?php echo 0 !== $i ? ' aria-hidden="true"' : ''; ?><?php echo $style ? ' style="' . $style . '"' : ''; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- built from esc_attr() parts above. ?>>
		<?php if ( ! empty( $slide['url'] ) ) : ?>
			<img class="yp-hh-slide__bg" src="<?php echo esc_url( $slide['url'] ); ?>" alt="" decoding="async" loading="<?php echo 0 === $i ? 'eager' : 'lazy'; ?>">
		<?php else : ?>
			<?php echo $yp_img( $slide['photo'], 0 === $i ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- escaped in yeffoprint_showcase_img(). ?>
		<?php endif; ?>
		<div class="yp-hh-slide__shade"></div>
		<div class="yp-hh-slide__in">
			<div class="yp-hh-slide__copy">
			<?php if ( 'promo' === $slide['kind'] ) :
				$b          = $slide['b'];
				$t          = $b['theme'];
				$parts      = explode( '%s', (string) $t['headline'], 2 );
				$chip_label = $t['code_label'] ?? __( 'Code', 'yeffoprint-core' );
				$chip_value = empty( $t['code_optional'] ) ? $b['code'] : $b['offer'];
				?>
				<p class="yp-hh-eyebrow"><?php echo esc_html( $t['eyebrow'] ); ?></p>
				<h2 class="yp-hh-title"><?php echo esc_html( $parts[0] ); ?><?php if ( isset( $parts[1] ) ) : ?><em><?php echo esc_html( $b['offer'] ); ?></em><?php echo esc_html( $parts[1] ); ?><?php endif; ?></h2>
				<p class="yp-hh-lede"><?php echo esc_html( $t['body'] ); ?></p>
				<div class="yp-hh-ctas">
					<a class="yp-hh-btn yp-hh-btn--promo" href="<?php echo esc_url( $t['cta_url'] ?? home_url( '/shop-labels/' ) ); ?>"><?php echo esc_html( $t['cta_label'] ?? __( 'Shop the Sale', 'yeffoprint-core' ) ); ?> <span aria-hidden="true">→</span></a>
					<?php if ( '' !== trim( (string) $chip_value ) ) : ?>
					<span class="yp-hh-code"><small><?php echo esc_html( $chip_label ); ?></small><?php echo esc_html( $chip_value ); ?></span>
					<?php endif; ?>
				</div>
			<?php elseif ( 'brand' === $slide['kind'] ) : ?>
				<p class="yp-hh-eyebrow"><?php esc_html_e( 'Labels · Stickers · 3D Prints · Websites', 'yeffoprint' ); ?></p>
				<h1 class="yp-hh-title"><?php esc_html_e( 'Designed to', 'yeffoprint' ); ?><br><em class="yp-hh-grad"><?php esc_html_e( 'stand out.', 'yeffoprint' ); ?></em></h1>
				<p class="yp-hh-lede"><?php esc_html_e( 'Product labels, custom stickers and online stores, designed and printed to order by one small team.', 'yeffoprint' ); ?></p>
				<div class="yp-hh-ctas">
					<a class="yp-hh-btn yp-hh-btn--mag" href="<?php echo esc_url( home_url( '/shop-labels/' ) ); ?>"><?php esc_html_e( 'Shop labels', 'yeffoprint' ); ?> <span aria-hidden="true">→</span></a>
					<a class="yp-hh-btn yp-hh-btn--ghost" href="<?php echo esc_url( home_url( '/custom-stickers/' ) ); ?>"><?php esc_html_e( 'Design stickers', 'yeffoprint' ); ?></a>
				</div>
			<?php elseif ( 'stickers' === $slide['kind'] ) : ?>
				<p class="yp-hh-eyebrow"><?php esc_html_e( 'Custom stickers', 'yeffoprint' ); ?></p>
				<h2 class="yp-hh-title"><?php esc_html_e( 'Upload it.', 'yeffoprint' ); ?><br><em class="yp-hh-grad"><?php esc_html_e( 'Watch it get cut.', 'yeffoprint' ); ?></em></h2>
				<p class="yp-hh-lede"><?php esc_html_e( 'Die-cut, kiss-cut, sheets, holographic and clear in the live Sticker Designer.', 'yeffoprint' ); ?></p>
				<div class="yp-hh-ctas">
					<a class="yp-hh-btn yp-hh-btn--mag" href="<?php echo esc_url( home_url( '/custom-stickers/' ) ); ?>"><?php esc_html_e( 'Design stickers', 'yeffoprint' ); ?> <span aria-hidden="true">→</span></a>
					<a class="yp-hh-btn yp-hh-btn--ghost" href="<?php echo esc_url( home_url( '/stickers/' ) ); ?>"><?php esc_html_e( 'Sticker ideas', 'yeffoprint' ); ?></a>
				</div>
			<?php else : ?>
				<p class="yp-hh-eyebrow"><?php esc_html_e( 'Web design', 'yeffoprint' ); ?></p>
				<h2 class="yp-hh-title"><?php esc_html_e( 'A store that', 'yeffoprint' ); ?><br><em class="yp-hh-grad"><?php esc_html_e( 'matches your label.', 'yeffoprint' ); ?></em></h2>
				<p class="yp-hh-lede"><?php esc_html_e( 'WooCommerce stores built for what you sell, with domain, email and checkout set up.', 'yeffoprint' ); ?></p>
				<div class="yp-hh-ctas">
					<a class="yp-hh-btn yp-hh-btn--yel" href="<?php echo esc_url( home_url( '/web-design/' ) ); ?>"><?php esc_html_e( 'See packages', 'yeffoprint' ); ?> <span aria-hidden="true">→</span></a>
				</div>
			<?php endif; ?>
			</div>
		</div>
	</div>
	<?php endforeach; ?>

	<div class="yp-hh-stats" aria-hidden="true">
		<?php if ( $yp_label_from > 0 && function_exists( 'yeffoprint_showcase_money' ) ) : ?>
		<div class="yp-hh-stat"><b><?php echo esc_html( yeffoprint_showcase_money( $yp_label_from ) ); ?></b><small><?php esc_html_e( 'labels from, per label', 'yeffoprint' ); ?></small></div>
		<?php endif; ?>
		<?php if ( ! empty( $yp_summary['count'] ) ) : ?>
		<div class="yp-hh-stat"><b><?php echo esc_html( number_format_i18n( (float) $yp_summary['average'], 1 ) ); ?> ★</b><small><?php echo esc_html( sprintf( /* translators: %s: number of reviews */ _n( 'from %s review', 'average from %s reviews', (int) $yp_summary['count'], 'yeffoprint' ), number_format_i18n( (int) $yp_summary['count'] ) ) ); ?></small></div>
		<?php endif; ?>
		<div class="yp-hh-stat"><b><?php esc_html_e( 'Proof', 'yeffoprint' ); ?></b><small><?php esc_html_e( 'before every label prints', 'yeffoprint' ); ?></small></div>
	</div>

	<div class="yp-hh-ctrl">
		<div class="yp-hh-tabs">
			<?php foreach ( $slides as $i => $slide ) : ?>
			<button type="button" class="yp-hh-tab<?php echo 0 === $i ? ' is-active' : ''; ?>" data-yp-hh-tab="<?php echo (int) $i; ?>" aria-label="<?php echo esc_attr( sprintf( /* translators: 1: slide number, 2: slide name */ __( 'Show slide %1$d: %2$s', 'yeffoprint' ), $i + 1, $slide['tab'] ) ); ?>"><i><span></span></i><span class="yp-hh-tab__label"><?php echo esc_html( $slide['tab'] ); ?></span></button>
			<?php endforeach; ?>
		</div>
		<div class="yp-hh-arrows">
			<button type="button" class="yp-hh-arrow" data-yp-hh-prev aria-label="<?php esc_attr_e( 'Previous slide', 'yeffoprint' ); ?>">←</button>
			<button type="button" class="yp-hh-arrow" data-yp-hh-next aria-label="<?php esc_attr_e( 'Next slide', 'yeffoprint' ); ?>">→</button>
		</div>
	</div>
</section>
<!-- /wp:html -->
