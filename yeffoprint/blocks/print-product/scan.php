<?php
/**
 * The choices for a YeffoScan stand: shape, link or network, words and tap
 * chip. Included by render.php; assets/js/print-scan.js runs it and
 * yeffoprint-core's class-print-scan.php checks what comes back.
 */

defined( 'ABSPATH' ) || exit;

$scan_kind = $scan['kind'];
$scan_most = $scan['most'];

/** One labeled text box. */
$scan_field = static function ( string $key, string $label, string $value, int $max, string $hint = '', string $example = '', string $type = 'text' ): void {
	$id = 'yp-scan-' . $key;
	?>
	<div class="yp-scan__field">
		<label for="<?php echo esc_attr( $id ); ?>"><?php echo esc_html( $label ); ?></label>
		<?php // Links are plain text boxes: a "url" box refuses yourshop.com without https://. ?>
		<input type="text" id="<?php echo esc_attr( $id ); ?>" value="<?php echo esc_attr( $value ); ?>" maxlength="<?php echo (int) $max; ?>" placeholder="<?php echo esc_attr( $example ); ?>" autocomplete="off"<?php echo 'url' === $type ? ' inputmode="url"' : ''; ?><?php echo in_array( $key, [ 'ssid', 'pass' ], true ) || 'url' === $type ? ' autocapitalize="off" autocorrect="off" spellcheck="false"' : ''; ?> data-yp-scan-field="<?php echo esc_attr( $key ); ?>"<?php echo '' !== $hint ? ' aria-describedby="' . esc_attr( $id ) . '-hint"' : ''; ?> />
		<?php if ( '' !== $hint ) : ?>
			<small id="<?php echo esc_attr( $id ); ?>-hint"><?php echo esc_html( $hint ); ?></small>
		<?php endif; ?>
	</div>
	<?php
};

/** One tick box with a line of explanation. */
$scan_tick = static function ( string $key, string $label, string $hint, bool $on, string $price = '' ): void {
	?>
	<div class="yp-print-addon">
		<label class="yp-print-addon__toggle">
			<input type="checkbox" data-yp-scan-tick="<?php echo esc_attr( $key ); ?>"<?php checked( $on ); ?> />
			<span><strong><?php echo esc_html( $label ); ?></strong><?php echo '' !== $price ? ' <em>' . esc_html( $price ) . '</em>' : ''; ?></span>
		</label>
		<p class="yp-print-addon__hint"><?php echo esc_html( $hint ); ?></p>
	</div>
	<?php
};

$scan_change = static function () use ( $scan_tick, $scan_kind ): void {
	$scan_tick( 'change', 'menu' === $scan_kind ? __( 'Let me change the links later', 'yeffoprint' ) : __( 'Let me change the link later', 'yeffoprint' ), __( 'We print a short yeffodesign.com link that opens yours. Point it somewhere new any time in My Account › QR Links. You’ll need a free account with the email you order with.', 'yeffoprint' ), true, __( 'Free', 'yeffoprint' ) );
};
?>
<div class="yp-vault yp-scan" data-yp-scan="<?php echo esc_attr( wp_json_encode( $scan ) ); ?>">

	<?php if ( $scan['shapes'] ) : ?>
		<fieldset class="yp-print-sizes">
			<legend class="yp-print__section-title"><?php esc_html_e( 'Pick a shape', 'yeffoprint' ); ?></legend>
			<div class="yp-vault__cards yp-vault__cards--three">
				<?php foreach ( $scan['shapes'] as $key => $name ) : ?>
					<label class="yp-print-size">
						<input type="radio" name="scan_shape" value="<?php echo esc_attr( $key ); ?>"<?php checked( $scan['shape'], $key ); ?> />
						<span><i class="yp-scan__shape is-<?php echo esc_attr( $key ); ?>" aria-hidden="true"></i><?php echo esc_html( $name ); ?></span>
					</label>
				<?php endforeach; ?>
			</div>
		</fieldset>
	<?php elseif ( 'tap' === $scan_kind ) : ?>
		<fieldset class="yp-print-sizes">
			<legend class="yp-print__section-title"><?php esc_html_e( 'Pick the top', 'yeffoprint' ); ?></legend>
			<div class="yp-vault__cards">
				<label class="yp-print-size">
					<input type="radio" name="scan_top" value="" checked />
					<span><?php esc_html_e( 'Tap only', 'yeffoprint' ); ?> <small><?php esc_html_e( 'Clean look, big waves', 'yeffoprint' ); ?></small></span>
				</label>
				<label class="yp-print-size">
					<input type="radio" name="scan_top" value="code" />
					<span><?php esc_html_e( 'Tap or scan', 'yeffoprint' ); ?> <small><?php esc_html_e( 'Adds a scan code, same price', 'yeffoprint' ); ?></small></span>
				</label>
			</div>
		</fieldset>
	<?php endif; ?>

	<?php if ( 'wifi' === $scan_kind ) : ?>
		<fieldset class="yp-print-sizes">
			<legend class="yp-print__section-title"><?php esc_html_e( 'Your Wi-Fi', 'yeffoprint' ); ?></legend>
			<?php
			$scan_field( 'ssid', __( 'Network name', 'yeffoprint' ), '', $scan_most['ssid'], __( 'Exactly as it shows on your phone, capitals and spaces too.', 'yeffoprint' ), __( 'e.g. Corner Cafe Guest', 'yeffoprint' ) );
			$scan_field( 'pass', __( 'Password', 'yeffoprint' ), '', $scan_most['pass'], __( 'Leave it empty for an open network. We keep it with your order so we can print it, so use a guest network if you have one.', 'yeffoprint' ) );
			$scan_tick( 'show', __( 'Show the network and password on the front', 'yeffoprint' ), __( 'Handy for laptops. Off means only the scan code carries them.', 'yeffoprint' ), true );
			?>
		</fieldset>
	<?php elseif ( 'menu' === $scan_kind ) : ?>
		<fieldset class="yp-print-sizes">
			<legend class="yp-print__section-title"><?php esc_html_e( 'The four sides', 'yeffoprint' ); ?></legend>
			<?php foreach ( [ [ __( 'MENU', 'yeffoprint' ), __( 'scan to see it', 'yeffoprint' ) ], [ '', '' ], [ '', '' ], [ '', '' ] ] as $i => [ $side_head, $side_sub ] ) : ?>
				<details class="yp-scan__side"<?php echo $i ? '' : ' open'; ?>>
					<?php /* translators: %d: side of the tower, 1 to 4 */ ?>
					<summary><strong><?php echo esc_html( sprintf( __( 'Side %d', 'yeffoprint' ), $i + 1 ) ); ?></strong> <span data-yp-scan-side="<?php echo (int) $i; ?>"></span></summary>
					<?php
					$scan_field( 'side' . $i . 'link', __( 'Link', 'yeffoprint' ), '', 300, '', [ __( 'e.g. yourcafe.com/menu', 'yeffoprint' ), __( 'e.g. yourcafe.com/drinks', 'yeffoprint' ), __( 'e.g. yourcafe.com/order', 'yeffoprint' ), __( 'e.g. your review link', 'yeffoprint' ) ][ $i ], 'url' );
					$scan_field( 'side' . $i . 'head', __( 'Headline', 'yeffoprint' ), $side_head, $scan_most['head'], '', $i ? [ '', 'DRINKS', 'ORDER', 'REVIEW US' ][ $i ] : '' );
					$scan_field( 'side' . $i . 'sub', __( 'Small line', 'yeffoprint' ), $side_sub, $scan_most['sub'] );
					?>
				</details>
			<?php endforeach; ?>
			<p class="yp-print__note"><?php esc_html_e( 'Sides you leave empty repeat the ones you filled in.', 'yeffoprint' ); ?></p>
			<?php $scan_change(); ?>
		</fieldset>
		<fieldset class="yp-print-sizes">
			<legend class="yp-print__section-title"><?php esc_html_e( 'On top', 'yeffoprint' ); ?></legend>
			<div class="yp-scan__pair">
				<?php
				$scan_field( 'top', __( 'Word', 'yeffoprint' ), 'TABLE', $scan_most['top'] );
				$scan_field( 'number', __( 'Number', 'yeffoprint' ), '1', $scan_most['number'] );
				?>
			</div>
			<p class="yp-print__note"><?php esc_html_e( 'Ordering more than one? They count up from your number: 1, 2, 3. Leave both empty for a flat top.', 'yeffoprint' ); ?></p>
		</fieldset>
	<?php else : ?>
		<fieldset class="yp-print-sizes">
			<legend class="yp-print__section-title"><?php echo esc_html( $scan['link'] ); ?></legend>
			<?php
			$scan_field( 'link', __( 'Web address', 'yeffoprint' ), '', 300, [
				'review' => __( 'In your Google Business Profile, tap Ask for reviews and copy that link. Yelp and Facebook links work too.', 'yeffoprint' ),
				'pay'    => __( 'For example venmo.com/u/yourname, cash.app/$yourname or paypal.me/yourname.', 'yeffoprint' ),
				'follow' => __( 'Open your profile, tap Share profile and copy the link.', 'yeffoprint' ),
				'tap'    => __( 'Your website, booking page, digital card or anything else with a link.', 'yeffoprint' ),
			][ $scan_kind ], __( 'Paste your link', 'yeffoprint' ), 'url' );
			$scan_change();
			?>
		</fieldset>
	<?php endif; ?>

	<?php if ( 'menu' !== $scan_kind ) : ?>
		<fieldset class="yp-print-sizes">
			<legend class="yp-print__section-title"><?php esc_html_e( 'The words', 'yeffoprint' ); ?></legend>
			<?php
			if ( 'pay' === $scan_kind ) {
				$scan_field( 'head', __( 'First line', 'yeffoprint' ), $scan['start']['head'], $scan_most['head'] );
				$scan_field( 'sub', __( 'Second line, in the accent color', 'yeffoprint' ), $scan['start']['sub'], $scan_most['sub'] );
			} else {
				$scan_field( 'head', __( 'Headline', 'yeffoprint' ), $scan['start']['head'], $scan_most['head'] );
			}
			$scan_field( 'foot', 'tap' === $scan_kind ? __( 'Second line', 'yeffoprint' ) : __( 'Line under the code', 'yeffoprint' ), $scan['start']['foot'], $scan_most['foot'], '', 'follow' === $scan_kind ? __( 'e.g. @yourshop', 'yeffoprint' ) : '' );
			$scan_field( 'name', 'tap' === $scan_kind ? __( 'Your name', 'yeffoprint' ) : __( 'Your name, on the base', 'yeffoprint' ), '', $scan_most['name'], __( 'Leave it empty for no name.', 'yeffoprint' ), __( 'e.g. Corner Cafe', 'yeffoprint' ) );
			?>
		</fieldset>
		<?php if ( 'follow' === $scan_kind ) : ?>
			<fieldset class="yp-print-sizes">
				<legend class="yp-print__section-title"><?php esc_html_e( 'Corner', 'yeffoprint' ); ?></legend>
				<div class="yp-vault__cards yp-vault__cards--three">
					<?php foreach ( [ 'heart' => __( 'Heart', 'yeffoprint' ), 'star' => __( 'Star', 'yeffoprint' ), '' => __( 'None', 'yeffoprint' ) ] as $key => $name ) : ?>
						<label class="yp-print-size">
							<input type="radio" name="scan_icon" value="<?php echo esc_attr( $key ); ?>"<?php checked( 'heart', $key ); ?> />
							<span><?php echo esc_html( $name ); ?></span>
						</label>
					<?php endforeach; ?>
				</div>
			</fieldset>
		<?php endif; ?>
	<?php endif; ?>

	<?php if ( ! in_array( $scan_kind, [ 'wifi', 'tap' ], true ) ) : ?>
		<fieldset class="yp-print-sizes">
			<legend class="yp-print__section-title"><?php esc_html_e( 'Tap to connect', 'yeffoprint' ); ?></legend>
			<?php $scan_tick( 'tap', __( 'Add a tap chip', 'yeffoprint' ), 'menu' === $scan_kind ? __( 'Phones can touch side 1 instead of scanning. No battery, no app.', 'yeffoprint' ) : __( 'Phones can touch the stand instead of scanning. No battery, no app.', 'yeffoprint' ), false, '+' . $money( $scan['tap'] ) ); ?>
		</fieldset>
	<?php endif; ?>

	<p class="yp-vault__note" data-yp-scan-note role="status" aria-live="polite"></p>
</div>
