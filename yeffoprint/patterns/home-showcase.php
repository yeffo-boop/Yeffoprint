<?php
/**
 * Title: Home showcase
 * Slug: yeffoprint/home-showcase
 * Categories: yeffoprint
 * Inserter: no
 *
 * Homepage top: a dark hero with the three things we make (labels,
 * stickers, websites) as equal cards, then "one brand, everywhere" and a
 * row of real examples. Images are 3D renders of real label templates and
 * stickers (assets/images/showcase/); the website shot is the Velora demo
 * store. Starting prices are read live.
 */

defined( 'ABSPATH' ) || exit;

$yp_label_from   = function_exists( 'yeffoprint_core_base_unit_price' ) ? (float) yeffoprint_core_base_unit_price() : 0.0;
$yp_sticker_from = function_exists( 'yeffoprint_sticker_showcase_from' ) ? yeffoprint_sticker_showcase_from() : 0.0;
$yp_web_from     = function_exists( 'yeffoprint_web_design_from_price' ) ? yeffoprint_web_design_from_price() : 0.0;
$yp_bottle_each  = function_exists( 'yeffoprint_sticker_showcase_each' ) ? yeffoprint_sticker_showcase_each( '2x2', 'glossy', true ) : 0.0;
$yp_img          = 'yeffoprint_showcase_img';
$yp_money        = 'yeffoprint_showcase_money';
$yp_vials        = static function ( array $names, string $alt ) use ( $yp_img ): string {
	$out = '<span class="yp-bs-vials" role="img" aria-label="' . esc_attr( $alt ) . '">';
	foreach ( $names as $i => $name ) {
		$out .= $yp_img( 'vial-' . $name, '', 1 === $i ? 'is-front' : '' );
	}
	return $out . '</span>';
};
?>
<!-- wp:html -->
<div class="yp-bs">

<section class="yp-bs-hero yp-bs-hero--home">
	<div class="yp-bs-wrap">
		<header class="yp-bs-head yp-bs-head--hero">
			<p class="yp-bs-eyebrow yp-bs-eyebrow--cyan">Labels · Stickers · Websites</p>
			<h1 class="yp-bs-hero__title yp-bs-hero__title--center">Everything your brand needs to <em>stand out.</em></h1>
			<p class="yp-bs-hero__lede">Product labels, custom stickers and online stores, designed and printed by one small team in Oregon.</p>
		</header>

		<div class="yp-bs-doors">
			<a class="yp-bs-door" href="<?php echo esc_url( home_url( '/shop-labels/' ) ); ?>">
				<span class="yp-bs-door__vis yp-bs-dstudio"><?php echo $yp_vials( [ 'research', 'rainbow', 'deep-blue' ], 'Three peptide vials wearing YeffoDesign label templates' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></span>
				<span class="yp-bs-door__body">
					<span class="yp-bs-door__kicker yp-bs-door__kicker--cyan">Labels</span>
					<span class="yp-bs-door__title">Product labels</span>
					<span class="yp-bs-door__line">Pick a template or get a custom design. Waterproof stock, exact color, and a proof before print.</span>
					<span class="yp-bs-door__foot">
						<?php if ( $yp_label_from > 0 ) : ?><span class="yp-bs-door__from">from <b><?php echo esc_html( $yp_money( $yp_label_from ) ); ?></b>/label</span><?php endif; ?>
						<span class="yp-bs-btn yp-bs-btn--sm yp-bs-btn--ghost-light">Browse labels</span>
					</span>
				</span>
			</a>
			<a class="yp-bs-door" href="<?php echo esc_url( home_url( '/stickers/' ) ); ?>">
				<span class="yp-bs-door__vis yp-bs-dstudio"><?php echo $yp_img( 'laptop-bomb', 'Laptop lid covered in custom die-cut stickers', 'yp-bs-door__img', true ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></span>
				<span class="yp-bs-door__body">
					<span class="yp-bs-door__kicker yp-bs-door__kicker--mag">Stickers · New designer</span>
					<span class="yp-bs-door__title">Custom stickers</span>
					<span class="yp-bs-door__line">Upload your art and watch it get cut. Die-cut, kiss-cut, sheets, holographic and clear.</span>
					<span class="yp-bs-door__foot">
						<?php if ( $yp_sticker_from > 0 ) : ?><span class="yp-bs-door__from">from <b><?php echo esc_html( $yp_money( $yp_sticker_from ) ); ?></b> each</span><?php endif; ?>
						<span class="yp-bs-btn yp-bs-btn--sm yp-bs-btn--mag">Design stickers</span>
					</span>
				</span>
			</a>
			<a class="yp-bs-door" href="<?php echo esc_url( home_url( '/web-design/' ) ); ?>">
				<span class="yp-bs-door__vis yp-bs-dstudio"><?php echo $yp_img( 'laptop-web', 'Laptop showing the Velora research store we designed and built', 'yp-bs-door__img', true ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></span>
				<span class="yp-bs-door__body">
					<span class="yp-bs-door__kicker yp-bs-door__kicker--yel">Web design</span>
					<span class="yp-bs-door__title">Online stores</span>
					<span class="yp-bs-door__line">A WooCommerce store built for what you sell. Domain, email and checkout set up for you.</span>
					<span class="yp-bs-door__foot">
						<?php if ( $yp_web_from > 0 ) : ?><span class="yp-bs-door__from">from <b>$<?php echo esc_html( number_format_i18n( $yp_web_from, floor( $yp_web_from ) == $yp_web_from ? 0 : 2 ) ); ?></b></span><?php endif; ?>
						<span class="yp-bs-btn yp-bs-btn--sm yp-bs-btn--ghost-light">See packages</span>
					</span>
				</span>
			</a>
		</div>
	</div>
</section>

<section class="yp-bs-section yp-bs-section--white">
	<div class="yp-bs-wrap yp-bs-split">
		<div>
			<p class="yp-bs-eyebrow">One brand, everywhere</p>
			<h2>Your label, your sticker and your store, all matching.</h2>
			<p class="yp-bs-split__lede">Most brands piece this together from three vendors. We design it once and carry the same logo and colors from the bottle to the box to the browser.</p>
			<ul class="yp-bs-ticks"><li>Same logo files</li><li>Same colors</li><li>One team to call</li></ul>
			<div class="yp-bs-ctas"><a class="yp-bs-btn yp-bs-btn--mag" href="<?php echo esc_url( home_url( '/contact/' ) ); ?>">Start your brand <span aria-hidden="true">→</span></a></div>
		</div>
		<div class="yp-bs-combo yp-bs-studio" role="img" aria-label="A store on a laptop, a labeled vial and a shipping box with the same brand sticker">
			<span class="yp-bs-combo__in">
				<?php
				// phpcs:disable WordPress.Security.EscapeOutput.OutputNotEscaped
				echo $yp_img( 'laptop-web', '', 'yp-bs-combo__web' );
				echo $yp_img( 'box-brand', '', 'yp-bs-combo__box' );
				echo $yp_img( 'vial-rainbow', '', 'yp-bs-combo__vial' );
				// phpcs:enable
				?>
			</span>
		</div>
	</div>
</section>

<section class="yp-bs-section">
	<div class="yp-bs-wrap">
		<header class="yp-bs-head">
			<p class="yp-bs-eyebrow">Popular right now</p>
			<h2>Start with something real</h2>
		</header>
		<div class="yp-bs-row3">
			<a class="yp-bs-card yp-bs-mini" href="<?php echo esc_url( home_url( '/shop-labels/' ) ); ?>">
				<span class="yp-bs-mini__vis yp-bs-studio"><?php echo $yp_vials( [ 'molecular', 'scientific', 'apothecary' ], 'Molecular, Scientific and Apothecary label templates on vials' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></span>
				<span class="yp-bs-mini__body"><b>Label templates</b><small>Peptide &amp; Vial, Cosmetics, Skincare<?php echo $yp_label_from > 0 ? esc_html( ' · from ' . $yp_money( $yp_label_from ) . '/label' ) : ''; ?></small></span>
			</a>
			<a class="yp-bs-card yp-bs-mini" href="<?php echo esc_url( yeffoprint_sticker_designer_url( [ 'type' => 'die_cut', 'shape' => 'custom', 'size' => '2x2', 'finish' => 'glossy', 'view' => 'bottle' ] ) ); ?>">
				<span class="yp-bs-mini__vis yp-bs-studio"><?php echo $yp_img( 'bottle', 'Water bottle with die-cut stickers', 'yp-bs-mini__tall' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></span>
				<span class="yp-bs-mini__body"><b>Water bottle stickers</b><small>2×2" die-cut<?php echo $yp_bottle_each > 0 ? esc_html( ' · ' . $yp_money( $yp_bottle_each ) . ' each' ) : ''; ?></small></span>
			</a>
			<a class="yp-bs-card yp-bs-mini" href="https://demo.yeffodesign.com/" target="_blank" rel="noopener">
				<span class="yp-bs-mini__vis yp-bs-studio"><?php echo $yp_img( 'laptop-web', 'The Velora demo store on a laptop', 'yp-bs-mini__wide' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></span>
				<span class="yp-bs-mini__body"><b>Velora demo store</b><small>A real store we designed and built. Take a look around.</small></span>
			</a>
		</div>
	</div>
</section>

</div>
<!-- /wp:html -->
