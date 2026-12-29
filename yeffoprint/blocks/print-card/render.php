<?php
/**
 * One 3D print in the /3d-prints/ grid: photo, name, the first sentence of
 * its description, starting price and how many colors the customer picks.
 *
 * @var WP_Block $block Block instance; $block->context['postId'] is set by the Query Loop.
 */

defined( 'ABSPATH' ) || exit;

$post_id = (int) ( $block->context['postId'] ?? 0 );
$print   = $post_id && function_exists( 'yeffoprint_core_get_print_data' ) ? yeffoprint_core_get_print_data( $post_id ) : null;

if ( ! $print ) {
	return;
}

$count = count( $print['slots'] );

// Paragraph ends become spaces first, so two paragraphs never run together.
$text  = wp_strip_all_tags( str_replace( '</p>', '</p> ', (string) get_post_field( 'post_content', $post_id ) ), true );
$text  = trim( html_entity_decode( $text, ENT_QUOTES, 'UTF-8' ) );
$blurb = wp_trim_words( (string) ( preg_split( '/(?<=[.!?])\s+/u', $text, 2 )[0] ?? '' ), 24 );
?>
<a class="yp-print-card" href="<?php echo esc_url( get_permalink( $post_id ) ); ?>">
	<span class="yp-print-card__media">
		<?php if ( $print['image_url'] ) : ?>
			<img src="<?php echo esc_url( $print['image_url'] ); ?>" alt="" loading="lazy" />
		<?php endif; ?>
	</span>
	<span class="yp-print-card__body">
		<span class="yp-print-card__title"><?php echo esc_html( $print['title'] ); ?></span>
		<?php if ( '' !== $blurb ) : ?>
			<span class="yp-print-card__blurb"><?php echo esc_html( $blurb ); ?></span>
		<?php endif; ?>
		<span class="yp-print-card__meta">
			<?php
			echo esc_html( sprintf(
				/* translators: %s: price, e.g. "$34.00" */
				__( 'From %s', 'yeffoprint' ),
				'$' . number_format( $print['from_price'], 2 )
			) );
			?>
			<?php if ( ! empty( $print['sold_out'] ) ) : ?>
				&middot; <?php esc_html_e( 'Out of stock', 'yeffoprint' ); ?>
			<?php elseif ( $count ) : ?>
				&middot;
				<?php
				/* translators: %d: number of color choices */
				echo esc_html( sprintf( _n( 'Pick %d color', 'Pick %d colors', $count, 'yeffoprint' ), $count ) );
				?>
			<?php endif; ?>
		</span>
	</span>
</a>
