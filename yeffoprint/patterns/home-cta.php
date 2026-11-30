<?php
/**
 * Title: Home closing call to action
 * Slug: yeffoprint/home-cta
 * Categories: yeffoprint
 * Inserter: no
 *
 * Dark "Not sure where to start?" band at the bottom of the homepage.
 */

defined( 'ABSPATH' ) || exit;
?>
<!-- wp:html -->
<div class="yp-bs">
<section class="yp-bs-section yp-bs-section--tight">
	<div class="yp-bs-wrap">
		<div class="yp-bs-band">
			<div>
				<h2>Not sure where to start?</h2>
				<p>Tell us what you're making. We'll point you to the right label, sticker or store package.</p>
				<div class="yp-bs-ctas">
					<a class="yp-bs-btn yp-bs-btn--mag" href="<?php echo esc_url( home_url( '/contact/' ) ); ?>">Get a quote <span aria-hidden="true">→</span></a>
					<a class="yp-bs-btn yp-bs-btn--ghost-light" href="<?php echo esc_url( home_url( '/how-it-works/' ) ); ?>">How it works</a>
				</div>
			</div>
			<div class="yp-bs-band__art yp-bs-dstudio">
				<?php
				if ( function_exists( 'yeffoprint_showcase_img' ) ) {
					echo '<span class="yp-bs-vials" role="img" aria-label="' . esc_attr__( 'Noir, Rainbow and Molecular label templates on vials', 'yeffoprint' ) . '">'
						. yeffoprint_showcase_img( 'vial-noir', '' ) . yeffoprint_showcase_img( 'vial-rainbow', '', 'is-front' ) . yeffoprint_showcase_img( 'vial-molecular', '' ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
						. '</span>';
				}
				?>
			</div>
		</div>
	</div>
</section>
</div>
<!-- /wp:html -->
