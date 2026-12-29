<?php
/**
 * Every 3D print, grouped by category (YeffoPrint_Print_Meta::GROUP), with
 * links on top that jump to each group. Groups come in the order of their
 * first item; items without a category go last. With one group or none it's a
 * plain grid. Cards are blocks/print-card.
 */

defined( 'ABSPATH' ) || exit;

global $wp_query;

$groups = [];
foreach ( is_post_type_archive( 'yp_print' ) ? $wp_query->posts : [] as $item ) {
	$groups[ trim( (string) get_post_meta( $item->ID, '_yp_print_group', true ) ) ][] = (int) $item->ID;
}

if ( ! $groups ) {
	echo '<p class="yp-gallery-empty">' . esc_html__( 'New 3D prints are on the way. Check back soon.', 'yeffoprint' ) . '</p>';
	return;
}

if ( isset( $groups[''] ) ) {
	$others = $groups[''];
	unset( $groups[''] );
	$groups[ $groups ? __( 'More prints', 'yeffoprint' ) : '' ] = $others;
}
$titled = count( $groups ) > 1;
?>
<div class="yp-print-list">
	<?php if ( $titled ) : ?>
		<nav class="yp-print-jump" aria-label="<?php esc_attr_e( '3D print categories', 'yeffoprint' ); ?>">
			<?php foreach ( $groups as $name => $ids ) : ?>
				<a href="#prints-<?php echo esc_attr( sanitize_title( $name ) ); ?>"><?php echo esc_html( $name ); ?> <span><?php echo esc_html( (string) count( $ids ) ); ?></span></a>
			<?php endforeach; ?>
		</nav>
	<?php endif; ?>
	<?php foreach ( $groups as $name => $ids ) : ?>
		<section class="yp-print-group"<?php echo $titled ? ' id="prints-' . esc_attr( sanitize_title( $name ) ) . '"' : ''; ?>>
			<?php if ( $titled ) : ?>
				<h3 class="yp-print-group__title"><?php echo esc_html( $name ); ?></h3>
			<?php endif; ?>
			<ul class="yp-print-grid">
				<?php foreach ( $ids as $id ) : ?>
					<li><?php echo ( new WP_Block( [ 'blockName' => 'yeffoprint/print-card' ], [ 'postId' => $id ] ) )->render(); // phpcs:ignore WordPress.Security.EscapeOutput ?></li>
				<?php endforeach; ?>
			</ul>
		</section>
	<?php endforeach; ?>
</div>
