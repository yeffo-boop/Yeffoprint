<?php
/**
 * What a winner sees after tapping the link in their email: the form for
 * their shipping details, or why there isn't one. render.php includes this
 * instead of the giveaway itself. $prize comes from
 * YeffoPrint_Giveaway_Prize::page_data().
 */

defined( 'ABSPATH' ) || exit;

$field = static function ( string $name, string $label, string $attrs, string $class = '' ): void {
	printf(
		'<label class="yp-gw__f %1$s"><span>%2$s</span><input name="%3$s" %4$s></label>',
		esc_attr( $class ),
		esc_html( $label ),
		esc_attr( $name ),
		$attrs // phpcs:ignore WordPress.Security.EscapeOutput -- Written below.
	);
};
?>
<div class="yp-gw">
	<section class="yp-gw__hero yp-gw__hero--prize" style="--yp-gw-bg:url(<?php echo esc_url( get_theme_file_uri( 'assets/images/print-3d-desk.jpg' ) ); ?>)">
		<div class="yp-gw__wrap">
			<p class="yp-gw__eb"><?php esc_html_e( 'YeffoVault giveaway', 'yeffoprint' ); ?></p>
			<?php if ( 'form' === $prize['state'] ) : ?>
				<div data-gw-claim-intro>
					<h1><?php esc_html_e( 'You won.', 'yeffoprint' ); ?> <em><?php esc_html_e( 'Where to?', 'yeffoprint' ); ?></em></h1>
					<p class="yp-gw__lede">
						<?php
						/* translators: 1: winner's first name, 2: case name */
						echo esc_html( sprintf( __( 'Hi %1$s. The YeffoVault %2$s is yours, and shipping is free. Tell us where to send it.', 'yeffoprint' ), $prize['first'], $prize['case'] ) );
						?>
					</p>
				</div>
				<div class="yp-gw__prize">
					<form class="yp-gw__form yp-gw__form--prize" data-gw-claim novalidate>
						<?php
						$field( 'first_name', __( 'First name', 'yeffoprint' ), 'type="text" maxlength="60" autocomplete="given-name" value="' . esc_attr( $prize['first'] ) . '"', 'is-half' );
						$field( 'last_name', __( 'Last name', 'yeffoprint' ), 'type="text" maxlength="60" autocomplete="family-name"', 'is-half' );
						$field( 'address_1', __( 'Street address', 'yeffoprint' ), 'type="text" maxlength="100" autocomplete="address-line1"' );
						$field( 'address_2', __( 'Apartment, suite or unit (optional)', 'yeffoprint' ), 'type="text" maxlength="100" autocomplete="address-line2"' );
						$field( 'city', __( 'City', 'yeffoprint' ), 'type="text" maxlength="60" autocomplete="address-level2"' );
						?>
						<label class="yp-gw__f is-half"><span><?php esc_html_e( 'State', 'yeffoprint' ); ?></span>
							<select name="state" autocomplete="address-level1">
								<option value=""><?php esc_html_e( 'Choose', 'yeffoprint' ); ?></option>
								<?php foreach ( $prize['states'] as $code => $name ) : ?>
									<option value="<?php echo esc_attr( $code ); ?>"><?php echo esc_html( $name ); ?></option>
								<?php endforeach; ?>
							</select>
						</label>
						<?php
						$field( 'postcode', __( 'ZIP code', 'yeffoprint' ), 'type="text" inputmode="numeric" maxlength="10" autocomplete="postal-code"', 'is-half' );
						$field( 'phone', __( 'Phone, for the carrier', 'yeffoprint' ), 'type="tel" maxlength="30" autocomplete="tel"' );
						?>
						<div class="yp-gw__ticks">
							<label><input type="checkbox" name="agree"> <span><?php esc_html_e( 'I’m 18 or older and I live in the US.', 'yeffoprint' ); ?></span></label>
						</div>
						<p class="yp-gw__error" data-gw-error role="alert" hidden></p>
						<button type="submit" class="yp-ph__btn yp-ph__btn--mag"><?php esc_html_e( 'Send me my prize', 'yeffoprint' ); ?></button>
						<p class="yp-gw__mu">
							<?php
							if ( $prize['reply_by'] ) {
								/* translators: %s: day */
								echo esc_html( sprintf( __( 'Send this by %s at 11:59 PM Pacific.', 'yeffoprint' ), $prize['reply_by'] ) . ' ' );
							}
							/* translators: %s: email address */
							echo esc_html( sprintf( __( 'We’ll email the tracking number to %s. We’ll never ask for money or card details.', 'yeffoprint' ), $prize['email'] ) );
							?>
						</p>
					</form>
					<?php if ( $prize['photo'] ) : ?>
						<div class="yp-gw__pic"><?php echo wp_get_attachment_image( $prize['photo'], 'large', false, [ 'alt' => sprintf( /* translators: %s: case name */ __( 'The YeffoVault %s case', 'yeffoprint' ), $prize['case'] ) ] ); ?></div>
					<?php endif; ?>
				</div>
			<?php elseif ( 'late' === $prize['state'] ) : ?>
				<h1><?php esc_html_e( 'This link', 'yeffoprint' ); ?> <em><?php esc_html_e( 'has run out.', 'yeffoprint' ); ?></em></h1>
				<p class="yp-gw__lede"><?php echo esc_html( sprintf( /* translators: %s: day */ __( 'The last day to claim this prize was %s. If you think that’s wrong, reply to our email.', 'yeffoprint' ), $prize['reply_by'] ) ); ?></p>
			<?php elseif ( 'invalid' === $prize['state'] ) : ?>
				<h1><?php esc_html_e( 'That link', 'yeffoprint' ); ?> <em><?php esc_html_e( 'didn’t work.', 'yeffoprint' ); ?></em></h1>
				<p class="yp-gw__lede"><?php esc_html_e( 'Please open the button in your email again. If it still doesn’t work, write to', 'yeffoprint' ); ?> <a href="mailto:<?php echo esc_attr( $prize['contact'] ); ?>"><?php echo esc_html( $prize['contact'] ); ?></a>.</p>
			<?php endif; ?>
			<?php if ( in_array( $prize['state'], [ 'form', 'claimed' ], true ) ) : ?>
				<div data-gw-claimed tabindex="-1"<?php echo 'form' === $prize['state'] ? ' hidden' : ''; ?>>
					<h1><?php esc_html_e( 'All set.', 'yeffoprint' ); ?> <em><?php esc_html_e( 'It’s on its way soon.', 'yeffoprint' ); ?></em></h1>
					<p class="yp-gw__lede">
						<?php
						/* translators: 1: case name, 2: email address */
						echo esc_html( sprintf( __( 'We have your shipping details. We’ll email the tracking number to %2$s when your YeffoVault %1$s ships.', 'yeffoprint' ), $prize['case'], $prize['email'] ) );
						?>
					</p>
				</div>
			<?php endif; ?>
		</div>
	</section>
</div>
