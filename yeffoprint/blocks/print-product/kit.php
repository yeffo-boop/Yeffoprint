<?php
/**
 * The choices for a customizable piece (a YeffoMarket name sign, price stands
 * and so on), drawn from its entry in YeffoPrint_Print_Kit::KINDS. Included by
 * render.php; assets/js/print-kit.js runs it.
 */

defined( 'ABSPATH' ) || exit;

/** One labeled text box. */
$kit_field = static function ( string $key, string $label, string $value, int $max, string $hint, string $example ): void {
	$id = 'yp-kit-' . $key;
	?>
	<div class="yp-scan__field" data-yp-kit-box="<?php echo esc_attr( $key ); ?>">
		<label for="<?php echo esc_attr( $id ); ?>"><?php echo esc_html( $label ); ?></label>
		<input type="text" id="<?php echo esc_attr( $id ); ?>" value="<?php echo esc_attr( $value ); ?>" maxlength="<?php echo (int) $max; ?>" placeholder="<?php echo esc_attr( $example ); ?>" autocomplete="off" data-yp-kit-field="<?php echo esc_attr( $key ); ?>"<?php echo '' !== $hint ? ' aria-describedby="' . esc_attr( $id ) . '-hint"' : ''; ?> />
		<?php if ( '' !== $hint ) : ?>
			<small id="<?php echo esc_attr( $id ); ?>-hint"><?php echo esc_html( $hint ); ?></small>
		<?php endif; ?>
	</div>
	<?php
};

/** A row of buttons, the first or $on picked. $choices = [ [ value, name, dollars ] ]. */
$kit_cards = static function ( string $name, string $title, array $choices, string $on, string $note = '' ) use ( $money ): void {
	?>
	<fieldset class="yp-print-sizes">
		<legend class="yp-print__section-title"><?php echo esc_html( $title ); ?></legend>
		<div class="yp-vault__cards <?php echo count( $choices ) > 4 ? 'yp-kit__cards--many' : ( 2 === count( $choices ) ? '' : 'yp-vault__cards--three' ); ?>">
			<?php foreach ( $choices as [ $value, $label, $add ] ) : ?>
				<label class="yp-print-size">
					<input type="radio" name="kit_<?php echo esc_attr( $name ); ?>" value="<?php echo esc_attr( $value ); ?>"<?php checked( $on, $value ); ?> />
					<span<?php echo 'font' === $name ? ' class="yp-kit__font is-' . esc_attr( $value ) . '"' : ''; ?>><?php echo esc_html( $label ); ?><?php echo $add > 0 ? ' <small>+' . esc_html( $money( $add ) ) . '</small>' : ''; ?></span>
				</label>
			<?php endforeach; ?>
		</div>
		<?php if ( '' !== $note ) : ?>
			<p class="yp-print__note"><?php echo esc_html( $note ); ?></p>
		<?php endif; ?>
	</fieldset>
	<?php
};
$kit_named = static fn( array $names ): array => array_map( static fn( string $key ): array => [ $key, $names[ $key ], 0 ], array_keys( $names ) );
?>
<div class="yp-vault yp-scan yp-kit" data-yp-kit="<?php echo esc_attr( wp_json_encode( $kit ) ); ?>">
	<?php
	foreach ( $kit['options'] as $key => [ $kit_title, $kit_choices, $kit_note ] ) {
		if ( $key === $kit['counted'] || 1 === count( $kit_choices ) ) {
			continue; // Counted from what they type, or nothing to choose.
		}
		$kit_cards( $key, $kit_title, array_map( static fn( array $choice ): array => [ $choice[0], $choice[1], $kit['adds'][ $key . '.' . $choice[0] ] ], $kit_choices ), $kit_choices[0][0], $kit_note );
	}
	?>

	<?php if ( $kit['words'] ) : ?>
		<fieldset class="yp-print-sizes">
			<legend class="yp-print__section-title"><?php esc_html_e( 'The words', 'yeffoprint' ); ?></legend>
			<?php
			foreach ( $kit['words'] as $key => [ $kit_label, $kit_start, $kit_most, $kit_hint, $kit_example ] ) {
				$kit_field( $key, $kit_label, $kit_start, $kit_most, $kit_hint, $kit_example );
			}
			?>
			<?php if ( $kit['blank'] ) : ?>
				<label class="yp-kit__blank"><input type="checkbox" data-yp-kit-blank /> <?php esc_html_e( 'Leave the name off', 'yeffoprint' ); ?></label>
			<?php endif; ?>
		</fieldset>
	<?php endif; ?>

	<?php if ( $kit['rows'] ) : ?>
		<?php
		[ $kit_title, $kit_heading, $kit_boxes, $kit_note ] = $kit['rows'];
		$kit_most_rows = max( array_map( static fn( array $choice ): int => (int) $choice[0], $kit['options']['count'][1] ) );
		?>
		<fieldset class="yp-print-sizes">
			<legend class="yp-print__section-title"><?php echo esc_html( $kit_title ); ?></legend>
			<?php for ( $i = 0; $i < $kit_most_rows; $i++ ) : ?>
				<div class="yp-kit__row" data-yp-kit-row="<?php echo (int) $i; ?>">
					<strong><?php echo esc_html( sprintf( $kit_heading, $i + 1 ) ); ?></strong>
					<div class="yp-scan__pair">
						<?php
						foreach ( $kit_boxes as $key => [ $kit_label, $kit_most, $kit_examples ] ) {
							/* translators: %s: something they could type */
							$kit_field( 'row' . $i . $key, $kit_label, '', $kit_most + ( 'price' === $kit['kind'] && 'price' === $key ? 1 : 0 ), '', isset( $kit_examples[ $i ] ) ? sprintf( __( 'e.g. %s', 'yeffoprint' ), $kit_examples[ $i ] ) : '' );
						}
						?>
					</div>
				</div>
			<?php endfor; ?>
			<p class="yp-print__note"><?php echo esc_html( $kit_note ); ?></p>
		</fieldset>
	<?php endif; ?>

	<?php
	if ( $kit['fonts'] ) {
		$kit_cards( 'font', __( 'Lettering', 'yeffoprint' ), $kit_named( $kit['fonts'] ), $kit['font'] );
	}
	if ( $kit['icons'] ) {
		$kit_cards( 'icon', __( 'Picture', 'yeffoprint' ), $kit_named( $kit['icons'] ), $kit['icon'] );
	}
	?>

	<p class="yp-vault__note" data-yp-kit-note role="status" aria-live="polite"></p>
</div>
