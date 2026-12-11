<?php
/**
 * "Your design is ready" (customer) email, sent by yeffoprint-core's
 * class-design-ready-notice.php when a custom design is added to the
 * customer's account. Same header/footer/styles as every other email in
 * this theme; reuses the yp-review-cta card; design cards are inline-styled.
 *
 * @see https://woocommerce.com/document/template-structure/
 */

defined( 'ABSPATH' ) || exit;

$several = count( $designs ) > 1;

do_action( 'woocommerce_email_header', $email_heading, $email );
?>

<p><?php
/* translators: %s: customer's first name or "there" */
printf( esc_html__( 'Hi %s,', 'yeffoprint-core' ), esc_html( $name ) );
?></p>
<p><?php
echo esc_html( $several
	? __( 'Good news: your label designs are now saved in your YeffoDesign account. Next time you need labels, there’s no need to send artwork again. Open My Designs, pick your design, fill in the compound, strength and LOT / EXP, and check out.', 'yeffoprint-core' )
	: __( 'Good news: your label design is now saved in your YeffoDesign account. Next time you need labels, there’s no need to send artwork again. Open My Designs, pick your design, fill in the compound, strength and LOT / EXP, and check out.', 'yeffoprint-core' ) );
?></p>

<table class="yp-design-cards" role="presentation" cellpadding="0" cellspacing="0" width="100%" style="margin:0 0 24px;border-collapse:separate;">
	<?php foreach ( $designs as $design ) : ?>
	<tr><td style="padding:0 0 12px;">
		<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="border:1px solid #E8E6E1;border-radius:12px;border-collapse:separate;">
			<tr><td align="center" style="padding:20px 20px 14px;">
				<?php if ( ! empty( $design['image'] ) ) : ?>
				<a href="<?php echo esc_url( $design['url'] ); ?>"><img src="<?php echo esc_url( $design['image'] ); ?>" alt="<?php echo esc_attr( $design['name'] ); ?>" width="320" style="display:block;width:100%;max-width:320px;height:auto;border-radius:6px;" /></a>
				<?php endif; ?>
				<a href="<?php echo esc_url( $design['url'] ); ?>" style="display:block;margin-top:12px;font-weight:700;font-size:16px;color:#141414;text-decoration:none;"><?php echo esc_html( $design['name'] ); ?></a>
			</td></tr>
		</table>
	</td></tr>
	<?php endforeach; ?>
</table>

<table class="yp-review-cta" role="presentation" cellpadding="0" cellspacing="0" width="100%">
	<tr><td>
		<span class="yp-review-cta-label"><?php esc_html_e( 'Ready when you are', 'yeffoprint-core' ); ?></span>
		<span class="yp-review-cta-title"><?php echo esc_html( $several ? __( 'Reorder your labels in a few taps', 'yeffoprint-core' ) : __( 'Reorder your label in a few taps', 'yeffoprint-core' ) ); ?></span>
		<a class="yp-review-cta-button" href="<?php echo esc_url( $order_url ); ?>"><?php esc_html_e( 'Order my labels →', 'yeffoprint-core' ); ?></a>
		<span class="yp-review-cta-sub"><?php
		printf(
			/* translators: %s: link to My Account › My Designs */
			wp_kses( __( 'You’ll always find it under <a href="%s">My Account › My Designs</a>. Only you can see it.', 'yeffoprint-core' ), [ 'a' => [ 'href' => [] ] ] ),
			esc_url( $my_designs )
		);
		?></span>
	</td></tr>
</table>

<p><?php esc_html_e( 'If anything on the design needs changing, just reply to this email.', 'yeffoprint-core' ); ?></p>

<?php
do_action( 'woocommerce_email_footer', $email );
