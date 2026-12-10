<?php
/**
 * YeffoWraps (/yeffowraps/): the pen wrap designs (templates with the
 * Pen Wraps product type), each card a 3D pen wearing that design with
 * sample text (pen-wraps.js takes the snapshots). Tapping a card opens
 * the design's own page: pick the pen, fill in compound + strength,
 * material and how many (Jeff picked this gallery layout, 2026-12-10).
 *
 * Until pen wraps are opened (admin app Pricing > Pen Wraps), shoppers
 * only get "Coming soon" here, with no designs in the markup; shop
 * managers (Jeff) see everything, with a note that it's hidden.
 *
 * @var array $attributes Block attributes (none).
 */

defined( 'ABSPATH' ) || exit;

if ( ! class_exists( 'YeffoPrint_Pen_Wraps' ) ) {
	return;
}

$yp_wraps_open = YeffoPrint_Pen_Wraps::is_open();

if ( ! YeffoPrint_Pen_Wraps::can_order() ) :
	?>
	<section class="yp-wraps-soon" aria-labelledby="yp-wraps-soon-h">
		<span class="yp-wraps-soon__tag"><?php esc_html_e( 'Coming soon', 'yeffoprint' ); ?></span>
		<h2 id="yp-wraps-soon-h"><?php esc_html_e( 'YeffoWraps are almost here.', 'yeffoprint' ); ?></h2>
		<p><?php esc_html_e( 'Printed, laminated wraps for your peptide pens, with your compound and strength right on them. Made for V2, V3 and Savvio pens.', 'yeffoprint' ); ?></p>
		<p class="yp-wraps-soon__cta"><a class="yp-wraps-soon__btn" href="<?php echo esc_url( home_url( '/templates/' ) ); ?>"><?php esc_html_e( 'Shop pen labels today', 'yeffoprint' ); ?></a> <a href="<?php echo esc_url( home_url( '/contact/' ) ); ?>"><?php esc_html_e( 'Ask about wraps', 'yeffoprint' ); ?></a></p>
	</section>
	<?php
	return;
endif;

$yp_settings = YeffoPrint_Pen_Wraps::settings();
$yp_price    = static function ( float $amount ): string {
	return '$' . ( floor( $amount ) == $amount ? number_format_i18n( $amount ) : number_format_i18n( $amount, 2 ) ); // phpcs:ignore Universal.Operators.StrictComparisons.LooseEqual
};
$yp_packs = [ '1 ' . __( 'wrap', 'yeffoprint' ) . ' ' . $yp_price( $yp_settings['price'] ) ];
foreach ( $yp_settings['tiers'] as $yp_tier ) {
	/* translators: 1: number of wraps, 2: price for all of them */
	$yp_packs[] = sprintf( __( '%1$d for %2$s', 'yeffoprint' ), $yp_tier['threshold'], $yp_price( $yp_tier['threshold'] * $yp_tier['value'] ) );
}

// Pens offered on at least one design, in Catalog order.
$yp_wrap_sizes = YeffoPrint_Pen_Wraps::sizes();
$yp_pen_names  = [];
foreach ( $yp_wrap_sizes as $yp_size ) {
	$yp_pen = YeffoPrint_Pen_Wraps::pen_for_size( $yp_size->ID );
	if ( $yp_pen ) {
		$yp_pen_names[ $yp_pen ] = YeffoPrint_Pen_Wraps::PENS[ $yp_pen ];
	}
}

$yp_examples = [ [ 'BPC-157', '10mg' ], [ 'Tirzepatide', '15mg' ], [ 'TB-500', '5mg' ], [ 'CJC/Ipa', '5/5mg' ], [ 'Retatrutide', '12mg' ], [ 'GHK-Cu', '50mg' ] ];
$yp_templates = YeffoPrint_Pen_Wraps::gallery_templates();
?>
<div class="yp-wraps" data-yp-wraps>
	<?php if ( ! $yp_wraps_open ) : ?>
		<p class="yp-wraps__admin-note"><?php esc_html_e( 'Only you can see this. Shoppers see “Coming soon” until you open pen wraps (admin app › Pricing › Pen Wraps).', 'yeffoprint' ); ?></p>
	<?php endif; ?>

	<div class="yp-wraps__bar">
		<?php if ( count( $yp_pen_names ) > 1 ) : ?>
			<div class="yp-wraps__filters" role="group" aria-label="<?php esc_attr_e( 'Fits', 'yeffoprint' ); ?>">
				<span class="yp-wraps__filters-label"><?php esc_html_e( 'Fits', 'yeffoprint' ); ?></span>
				<button type="button" class="yp-wraps__chip" aria-pressed="true" data-yp-wrap-pen=""><?php esc_html_e( 'All pens', 'yeffoprint' ); ?></button>
				<?php foreach ( $yp_pen_names as $yp_key => $yp_name ) : ?>
					<button type="button" class="yp-wraps__chip" aria-pressed="false" data-yp-wrap-pen="<?php echo esc_attr( $yp_key ); ?>"><?php echo esc_html( $yp_name ); ?></button>
				<?php endforeach; ?>
			</div>
		<?php endif; ?>
		<p class="yp-wraps__prices"><?php echo esc_html( implode( ' · ', $yp_packs ) ); ?></p>
	</div>

	<?php if ( ! $yp_templates ) : ?>
		<p class="yp-wraps__empty"><?php esc_html_e( 'No wrap designs yet. Add a template with the “Pen Wraps” product type and a pen wrap size (admin app › Catalog).', 'yeffoprint' ); ?></p>
	<?php else : ?>
		<div class="yp-wraps__grid">
			<?php
			foreach ( $yp_templates as $yp_i => $yp_template ) :
				$yp_card = function_exists( 'yeffoprint_core_get_template_card_data' ) ? yeffoprint_core_get_template_card_data( $yp_template->ID ) : null;
				if ( ! $yp_card ) {
					continue;
				}
				// The pens (and wrap size) this design comes in.
				$yp_size_ids = array_map( 'absint', (array) get_post_meta( $yp_template->ID, YeffoPrint_Template_Meta::COMPATIBLE_SIZES, true ) );
				$yp_pens     = [];
				$yp_first    = null;
				foreach ( $yp_wrap_sizes as $yp_size ) {
					if ( in_array( $yp_size->ID, $yp_size_ids, true ) ) {
						$yp_pen = YeffoPrint_Pen_Wraps::pen_for_size( $yp_size->ID );
						if ( $yp_pen ) {
							$yp_pens[ $yp_pen ] = YeffoPrint_Pen_Wraps::PENS[ $yp_pen ];
						}
						$yp_first = $yp_first ?? $yp_size;
					}
				}
				$yp_example = $yp_examples[ $yp_i % count( $yp_examples ) ];
				$yp_svg     = class_exists( 'YeffoPrint_Customer_Template' ) ? YeffoPrint_Customer_Template::preview_markup( $yp_template->ID, [ 'compound' => $yp_example[0], 'strength' => $yp_example[1] ] ) : null;
				$yp_w       = $yp_first ? (float) get_post_meta( $yp_first->ID, YeffoPrint_Commerce_Record_Meta::PRINT_WIDTH_MM, true ) : 51;
				$yp_h       = $yp_first ? (float) get_post_meta( $yp_first->ID, YeffoPrint_Commerce_Record_Meta::PRINT_HEIGHT_MM, true ) : 45;
				?>
				<a class="yp-wraps__card" href="<?php echo esc_url( $yp_card['permalink'] ); ?>"
					data-yp-wrap-card
					data-pens="<?php echo esc_attr( implode( ' ', array_keys( $yp_pens ) ) ); ?>"
					data-pen="<?php echo esc_attr( $yp_first ? YeffoPrint_Pen_Wraps::pen_for_size( $yp_first->ID ) : 'v2' ); ?>"
					data-w="<?php echo esc_attr( $yp_w ?: 51 ); ?>" data-h="<?php echo esc_attr( $yp_h ?: 45 ); ?>"
					<?php if ( $yp_card['artwork_url'] ) : ?>data-art="<?php echo esc_url( $yp_card['artwork_url'] ); ?>"<?php endif; ?>>
					<span class="yp-wraps__media">
						<img class="yp-wraps__shot" alt="<?php echo esc_attr( sprintf( /* translators: %s: design name */ __( '%s pen wrap on a pen', 'yeffoprint' ), $yp_card['title'] ) ); ?>" data-yp-wrap-shot hidden />
						<?php if ( $yp_card['artwork_url'] ) : ?>
							<img class="yp-wraps__flat" src="<?php echo esc_url( $yp_card['artwork_url'] ); ?>" alt="" loading="lazy" decoding="async" data-yp-wrap-flat />
						<?php endif; ?>
						<?php if ( $yp_svg ) : ?>
							<template data-yp-wrap-svg><?php echo $yp_svg; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- sanitized template SVG (YeffoPrint_Label_Svg). ?></template>
						<?php endif; ?>
					</span>
					<span class="yp-wraps__body">
						<b><?php echo esc_html( $yp_card['title'] ); ?></b>
						<span><?php echo esc_html( implode( ' · ', $yp_pens ?: [ __( 'Pen wrap', 'yeffoprint' ) ] ) ); ?> · <?php echo esc_html( sprintf( /* translators: %s: price */ __( 'from %s', 'yeffoprint' ), $yp_price( $yp_settings['price'] ) ) ); ?></span>
					</span>
				</a>
			<?php endforeach; ?>
		</div>
	<?php endif; ?>
</div>
