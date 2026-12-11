<?php
/**
 * "Your design is ready" (customer) email, sent by yeffoprint-core's
 * class-design-ready-notice.php when a custom design is added to the
 * customer's account. Same header/footer/styles as every other email in
 * this theme; reuses the yp-cart-* rows and the yp-review-cta card.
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

<table class="yp-cart-items" role="presentation" cellpadding="0" cellspacing="0" width="100%">
	<?php foreach ( $designs as $design ) : ?>
	<tr>
		<?php if ( ! empty( $design['image'] ) ) : ?>
		<td class="yp-cart-thumb" width="164"><a href="<?php echo esc_url( $design['url'] ); ?>"><img src="<?php echo esc_url( $design['image'] ); ?>" alt="" width="150" /></a></td>
		<?php endif; ?>
		<td class="yp-cart-line"><span class="yp-cart-line-name"><a href="<?php echo esc_url( $design['url'] ); ?>"><?php echo esc_html( $design['name'] ); ?></a></span></td>
	</tr>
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
