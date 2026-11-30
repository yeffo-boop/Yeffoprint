<?php
/**
 * Title: Stickers landing
 * Slug: yeffoprint/stickers-landing
 * Categories: yeffoprint
 * Inserter: no
 *
 * The /stickers/ showcase: a laptop covered in stickers, real-looking
 * examples of where people use them (each one opens the Sticker Designer
 * with the same cut, shape, size and finish already picked), the five
 * finishes, live pricing and a closing call to action. Prices come from
 * yeffoprint_sticker_showcase_data(), the designer's own settings.
 */

defined( 'ABSPATH' ) || exit;

if ( ! function_exists( 'yeffoprint_sticker_showcase_data' ) ) {
	return;
}

$yp_st      = yeffoprint_sticker_showcase_data();
$yp_from    = yeffoprint_sticker_showcase_from();
$yp_money   = 'yeffoprint_showcase_money';
$yp_size_lb = static function ( string $key ): string {
	return str_replace( 'x', '×', $key ) . '"';
};
$yp_designer = yeffoprint_sticker_designer_url();
$yp_names    = array_map( static function ( $f ) { return strtolower( str_replace( 'White ', '', $f['name'] ) ); }, array_values( $yp_st['finishes'] ) );
$yp_last     = array_pop( $yp_names );
$yp_finish_list = $yp_names ? implode( ', ', $yp_names ) . ' and ' . $yp_last : (string) $yp_last;

// Example uses: render, heading, line, size key, finish, shape (custom = contour cut), designer view.
$yp_uses = [
	[ 'laptop', 'Laptops', 'Holographic die-cuts that catch the light.', '3x3', 'holographic', 'custom', 'laptop', 'Laptop lid covered in custom die-cut stickers' ],
	[ 'bottle', 'Water bottles', 'Waterproof vinyl that handles everyday knocks and spills.', '2x2', 'glossy', 'custom', 'bottle', 'Insulated water bottle with die-cut stickers' ],
	[ 'box', 'Packaging &amp; mailers', 'Box seals and thank-you notes that make unboxing feel special.', '2x2', 'glossy', 'circle', '', 'Kraft mailer box with a seal and thank-you stickers' ],
	[ 'tub', 'Bags &amp; products', 'Your logo on kraft pouches, tins and tubs.', '3x3', 'matte', 'circle', '', 'Metal tin with a round logo sticker' ],
	[ 'jar', 'Jars &amp; candles', 'Clear stickers that look printed right on the glass.', '3x3', 'clear', 'rounded_square', '', 'Amber candle jar with a clear sticker' ],
	[ 'match', 'Match your labels', 'Already order labels? Add stickers in the same brand.', '3x3', 'glossy', 'rounded_square', '', 'Peptide vial label and the same design as a sticker on a shipping box' ],
];
$yp_shape_lb = [ 'custom' => 'die-cut', 'circle' => 'circle', 'rounded_square' => 'rounded', 'square' => 'square', 'oval' => 'oval' ];
$yp_mat_note = [
	'glossy'      => 'Bright and shiny',
	'matte'       => 'No glare, soft feel',
	'holographic' => 'Rainbow shift',
	'prism'       => 'Sparkly facets',
	'clear'       => 'Shows what\'s behind',
];
$yp_mat_tone = [ 'holographic' => ' yp-bs-mat--dark', 'prism' => ' yp-bs-mat--dark', 'clear' => ' yp-bs-mat--amber' ];
?>
<!-- wp:html -->
<div class="yp-bs">

<section class="yp-bs-hero">
	<div class="yp-bs-wrap yp-bs-hero__grid">
		<div class="yp-bs-hero__copy">
			<p class="yp-bs-eyebrow yp-bs-eyebrow--cyan">Custom stickers</p>
			<h1 class="yp-bs-hero__title">Stickers people <em>actually keep.</em></h1>
			<p class="yp-bs-hero__lede">Die-cut, kiss-cut and sticker sheets in <?php echo esc_html( $yp_finish_list ); ?>. Upload your art, watch it get cut live, and order in a few minutes.</p>
			<div class="yp-bs-ctas">
				<a class="yp-bs-btn yp-bs-btn--mag" href="<?php echo esc_url( $yp_designer ); ?>">Start designing <span aria-hidden="true">→</span></a>
				<a class="yp-bs-btn yp-bs-btn--ghost-light" href="#yp-sticker-ideas">See examples</a>
			</div>
			<ul class="yp-bs-ticks yp-bs-ticks--dark">
				<?php if ( $yp_from > 0 ) : ?><li>From <?php echo esc_html( $yp_money( $yp_from ) ); ?> each</li><?php endif; ?>
				<li><?php echo esc_html( number_format_i18n( $yp_st['min_qty'] ) ); ?> sticker minimum</li>
				<li>Proof optional</li>
			</ul>
		</div>
		<div class="yp-bs-hero__visual">
			<?php echo yeffoprint_showcase_img( 'laptop-bomb', 'Laptop lid covered in custom stickers: holographic, glossy, matte and a peptide label sticker', '', true ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
		</div>
	</div>
</section>

<section class="yp-bs-section" id="yp-sticker-ideas">
	<div class="yp-bs-wrap">
		<header class="yp-bs-head">
			<p class="yp-bs-eyebrow">Ideas</p>
			<h2>Made for wherever you stick them</h2>
			<p>Real sizes and materials from our designer. Tap one to start with the same settings.</p>
		</header>
		<div class="yp-bs-uses">
			<?php
			foreach ( $yp_uses as $use ) :
				list( $img, $title, $line, $size, $finish, $shape, $view, $alt ) = $use;
				$each = yeffoprint_sticker_showcase_each( $size, $finish, 'custom' === $shape );
				if ( $each <= 0 || ! isset( $yp_st['finishes'][ $finish ] ) ) {
					continue;
				}
				$url = yeffoprint_sticker_designer_url( array_filter( [
					'type'   => 'die_cut',
					'shape'  => $shape,
					'size'   => $size,
					'finish' => $finish,
					'view'   => $view,
				] ) );
				?>
				<a class="yp-bs-card yp-bs-use" href="<?php echo esc_url( $url ); ?>">
					<span class="yp-bs-use__vis yp-bs-studio">
						<?php
						if ( 'match' === $img ) {
							echo '<span class="yp-bs-stack">' . yeffoprint_showcase_img( 'box-brand', $alt, 'yp-bs-stack__back' ) . yeffoprint_showcase_img( 'vial-rainbow', '', 'yp-bs-stack__front' ) . '</span>'; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
						} else {
							echo yeffoprint_showcase_img( $img, $alt, 'yp-bs-use__img yp-bs-use__img--' . $img ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
						}
						?>
					</span>
					<span class="yp-bs-use__body">
						<span class="yp-bs-use__title"><?php echo wp_kses_post( $title ); ?></span>
						<span class="yp-bs-use__line"><?php echo esc_html( $line ); ?></span>
						<span class="yp-bs-use__row">
							<span class="yp-bs-use__spec"><?php echo esc_html( $yp_size_lb( $size ) . ' ' . $yp_shape_lb[ $shape ] . ' · ' . $yp_st['finishes'][ $finish ]['name'] ); ?></span>
							<span class="yp-bs-use__price"><?php echo esc_html( $yp_money( $each ) ); ?> ea</span>
						</span>
						<span class="yp-bs-link">Make one like this <span aria-hidden="true">→</span></span>
					</span>
				</a>
			<?php endforeach; ?>
		</div>
	</div>
</section>

<section class="yp-bs-section">
	<div class="yp-bs-wrap">
		<header class="yp-bs-head">
			<p class="yp-bs-eyebrow">Materials</p>
			<h2><?php echo esc_html( 5 === count( $yp_st['finishes'] ) ? 'Five finishes, one sticker' : 'Every finish, one sticker' ); ?></h2>
			<p>Same art on every material we stock. Waterproof vinyl, printed in Oregon.</p>
		</header>
		<div class="yp-bs-mats" style="--yp-bs-cols: <?php echo (int) max( 1, count( $yp_st['finishes'] ) ); ?>">
			<?php foreach ( $yp_st['finishes'] as $finish => $mat ) : ?>
				<a class="yp-bs-mat<?php echo esc_attr( $yp_mat_tone[ $finish ] ?? '' ); ?>" href="<?php echo esc_url( yeffoprint_sticker_designer_url( [ 'finish' => $finish ] ) ); ?>">
					<span class="yp-bs-mat__shot"><?php echo yeffoprint_showcase_img( 'mat-' . $finish, $mat['name'] . ' sticker on a water bottle' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></span>
					<strong><?php echo esc_html( $mat['name'] ); ?></strong>
					<small><?php echo esc_html( $yp_mat_note[ $finish ] . ' · ' . ( $mat['add'] > 0 ? '+' . $yp_money( $mat['add'] ) : 'included' ) ); ?></small>
				</a>
			<?php endforeach; ?>
		</div>
	</div>
</section>

<section class="yp-bs-section">
	<div class="yp-bs-wrap">
		<header class="yp-bs-head">
			<p class="yp-bs-eyebrow">Pricing</p>
			<h2>Simple pricing, shown as you design</h2>
			<p>No setup or design fee on stickers. Volume discounts apply automatically.</p>
		</header>
		<div class="yp-bs-prices">
			<div class="yp-bs-card yp-bs-price">
				<h3>Die-cut &amp; kiss-cut</h3>
				<ul>
					<?php foreach ( $yp_st['sizes'] as $key => $price ) : ?>
						<li><span><?php echo esc_html( $yp_size_lb( $key ) ); ?></span><b><?php echo esc_html( $yp_money( $price ) ); ?> each</b></li>
					<?php endforeach; ?>
					<li><span>Custom size, ½" to <?php echo esc_html( rtrim( rtrim( number_format( $yp_st['max_short'], 1 ), '0' ), '.' ) ); ?>"</span><b>priced by area</b></li>
				</ul>
			</div>
			<div class="yp-bs-card yp-bs-price">
				<h3>Sticker sheets</h3>
				<ul>
					<?php foreach ( $yp_st['sheets'] as $sheet ) : ?>
						<li><span><?php echo esc_html( $yp_size_lb( $sheet['key'] ) ); ?></span><b><?php echo esc_html( $yp_money( $sheet['price'] ) ); ?> / sheet</b></li>
					<?php endforeach; ?>
					<li><span>Up to <?php echo esc_html( number_format_i18n( $yp_st['max_designs'] ) ); ?> designs</span><b>no minimum</b></li>
				</ul>
			</div>
			<?php if ( $yp_st['tiers'] ) : ?>
				<div class="yp-bs-card yp-bs-price">
					<h3>Order more, save more</h3>
					<ul>
						<?php $yp_first = true; foreach ( $yp_st['tiers'] as $qty => $pct ) : ?>
							<li><span><?php echo esc_html( number_format_i18n( $qty ) . '+' . ( $yp_first ? ' stickers' : '' ) ); ?></span><b><?php echo esc_html( rtrim( rtrim( number_format( $pct, 1 ), '0' ), '.' ) ); ?>% off</b></li>
						<?php $yp_first = false; endforeach; ?>
					</ul>
				</div>
			<?php endif; ?>
		</div>
	</div>
</section>

<section class="yp-bs-section yp-bs-section--tight">
	<div class="yp-bs-wrap">
		<div class="yp-bs-band">
			<div>
				<h2>Got a logo, a doodle or a phrase?</h2>
				<p>Turn it into a sticker in minutes. Add text, pick a cut, and see the price before you check out.</p>
				<div class="yp-bs-ctas">
					<a class="yp-bs-btn yp-bs-btn--mag" href="<?php echo esc_url( $yp_designer ); ?>">Start designing <span aria-hidden="true">→</span></a>
					<a class="yp-bs-btn yp-bs-btn--ghost-light" href="<?php echo esc_url( yeffoprint_sticker_designer_url( [ 'type' => 'sheet' ] ) ); ?>">Sticker sheets</a>
				</div>
			</div>
			<div class="yp-bs-band__art">
				<?php echo yeffoprint_showcase_img( 'laptop-brand', 'Silver laptop with brand logo stickers made from label designs' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
			</div>
		</div>
	</div>
</section>

</div>
<!-- /wp:html -->
