<?php
/**
 * Closing call-to-action band for the dark storefront pages (see
 * blocks/page-hero). Dark card with magenta and cyan glows.
 *
 * @var array $attributes Block attributes (page).
 */

defined( 'ABSPATH' ) || exit;

$yp_bands = [
	'shop'   => [
		__( 'Want something one of a kind?', 'yeffoprint' ),
		__( 'Send us your idea and our designer builds your label from scratch, with a proof before we print.', 'yeffoprint' ),
		[ [ __( 'Create a custom label', 'yeffoprint' ), home_url( '/custom-design/' ), 'yel' ] ],
	],
	'prints' => [
		__( 'Looking for something else?', 'yeffoprint' ),
		__( 'Need a different size, color or a print for your business? Send us a message and we\'ll see what we can do.', 'yeffoprint' ),
		[ [ __( 'Ask about a print', 'yeffoprint' ), home_url( '/contact/' ), 'yel' ] ],
	],
	'health' => [
		__( 'Label your vials while you\'re at it.', 'yeffoprint' ),
		__( 'Ready-made vial and pen labels with your compound, strength and batch, printed to order.', 'yeffoprint' ),
		[ [ __( 'Shop vial labels', 'yeffoprint' ), home_url( '/shop-labels/' ), 'yel' ] ],
	],
];

$yp_page = sanitize_key( $attributes['page'] ?? '' );
if ( ! isset( $yp_bands[ $yp_page ] ) ) {
	return;
}
[ $title, $text, $btns ] = $yp_bands[ $yp_page ];
?>
<section <?php echo get_block_wrapper_attributes( [ 'class' => 'yp-pband' ] ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>>
	<div class="yp-pband__card">
		<div>
			<h2 class="yp-pband__title"><?php echo esc_html( $title ); ?></h2>
			<p class="yp-pband__text"><?php echo esc_html( $text ); ?></p>
		</div>
		<div class="yp-ph__ctas">
			<?php foreach ( $btns as $btn ) : ?>
				<a class="yp-ph__btn yp-ph__btn--<?php echo esc_attr( $btn[2] ); ?>" href="<?php echo esc_url( $btn[1] ); ?>"><?php echo esc_html( $btn[0] ); ?> <span aria-hidden="true">→</span></a>
			<?php endforeach; ?>
		</div>
	</div>
</section>
