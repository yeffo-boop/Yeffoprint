<?php
/**
 * The /giveaway/ page: this week's case and countdown, the entry form,
 * the line-up and the Official Rules. What shows comes from
 * YeffoPrint_Giveaway::page_data() (Customers > Giveaway). Text that
 * covers Oregon's disclosure rules (odds, sponsor and address, free
 * entry) has to stay on the page: see class-giveaway.php.
 */

defined( 'ABSPATH' ) || exit;

if ( ! class_exists( 'YeffoPrint_Giveaway' ) ) {
	return;
}
yeffoprint_mark_dark_page();

$g     = YeffoPrint_Giveaway::page_data();
$prize = $g['prize'];
if ( $prize ) { // A winner's link: only the form, whatever week it is.
	require __DIR__ . '/prize.php';
	return;
}
$week = $g['current'];
$left = 0;
foreach ( $g['weeks'] as $w ) {
	$left += 'secret' === $w['state'] ? 1 : 0;
}
$photo = static function ( int $id, string $name, string $size ): string {
	return $id ? wp_get_attachment_image( $id, $size, false, [ 'alt' => sprintf( /* translators: %s: case name */ __( 'The YeffoVault %s case', 'yeffoprint' ), $name ) ] ) : '';
};
$no_purchase = __( 'No purchase necessary. A purchase won’t improve your chances.', 'yeffoprint' );
?>
<div class="yp-gw">
	<?php if ( $g['is_staff'] && ( ! $g['staff_open'] || $g['preview'] ) ) : ?>
		<p class="yp-gw__staff">
			<?php echo esc_html( $g['staff_open'] ? __( 'Preview.', 'yeffoprint' ) : __( 'Only you can see this page. Open it in Customers › Giveaway.', 'yeffoprint' ) ); ?>
			<?php foreach ( $g['weeks'] as $w ) : ?>
				<a href="<?php echo esc_url( add_query_arg( 'week', $w['number'], get_permalink() ) ); ?>"<?php echo $g['preview'] === $w['number'] ? ' aria-current="true"' : ''; ?>><?php echo esc_html( sprintf( /* translators: %d: week number */ __( 'Week %d', 'yeffoprint' ), $w['number'] ) ); ?></a>
			<?php endforeach; ?>
		</p>
	<?php endif; ?>

	<section class="yp-gw__hero" style="--yp-gw-bg:url(<?php echo esc_url( get_theme_file_uri( 'assets/images/print-3d-desk.jpg' ) ); ?>)">
		<div class="yp-gw__wrap yp-gw__heroin">
			<div>
				<p class="yp-gw__eb">
					<?php
					echo esc_html( $week
						/* translators: 1: week number, 2: number of weeks */
						? sprintf( __( 'YeffoVault giveaway · Week %1$d of %2$d', 'yeffoprint' ), $week['number'], count( $g['weeks'] ) )
						: __( 'YeffoVault giveaway', 'yeffoprint' ) );
					?>
				</p>
				<?php if ( $week ) : ?>
					<h1><?php esc_html_e( 'One case.', 'yeffoprint' ); ?> <em><?php esc_html_e( 'One week.', 'yeffoprint' ); ?></em></h1>
					<p class="yp-gw__lede">
						<?php
						/* translators: 1: case name, 2: description, 3: dollars */
						echo esc_html( sprintf( __( 'This week it’s the YeffoVault %1$s. %2$s Worth about $%3$d, and free to win.', 'yeffoprint' ), $week['name'], $week['text'], $week['worth'] ) );
						?>
					</p>
					<div class="yp-gw__cd" data-gw-left="<?php echo esc_attr( (string) $week['seconds_left'] ); ?>" role="timer">
						<?php foreach ( [ 'd' => __( 'days', 'yeffoprint' ), 'h' => __( 'hours', 'yeffoprint' ), 'm' => __( 'minutes', 'yeffoprint' ) ] as $unit => $label ) : ?>
							<div><b data-gw-<?php echo esc_attr( $unit ); ?>>&ndash;</b><small><?php echo esc_html( $label ); ?></small></div>
						<?php endforeach; ?>
					</div>
					<p class="yp-gw__mu"><?php echo esc_html( sprintf( /* translators: %s: day */ __( 'Closes %s at 11:59 PM Pacific.', 'yeffoprint' ), $week['closes_on'] ) ); ?></p>
				<?php elseif ( $g['next'] ) : ?>
					<h1><?php esc_html_e( 'The next case', 'yeffoprint' ); ?> <em><?php esc_html_e( 'opens soon.', 'yeffoprint' ); ?></em></h1>
					<p class="yp-gw__lede"><?php echo esc_html( sprintf( /* translators: %s: day */ __( 'Come back on %s to see it and enter.', 'yeffoprint' ), $g['next']['opens_on'] ) ); ?></p>
				<?php else : ?>
					<h1><?php esc_html_e( 'That’s a wrap.', 'yeffoprint' ); ?> <em><?php esc_html_e( 'Thank you.', 'yeffoprint' ); ?></em></h1>
					<p class="yp-gw__lede"><?php esc_html_e( 'Entries are closed. We email every winner directly, so keep an eye on your inbox.', 'yeffoprint' ); ?></p>
					<p><a class="yp-ph__btn yp-ph__btn--mag" href="<?php echo esc_url( home_url( '/3d-prints/' ) ); ?>"><?php esc_html_e( 'Shop 3D prints', 'yeffoprint' ); ?></a></p>
				<?php endif; ?>
			</div>
			<?php if ( $week && $week['photo'] ) : ?>
				<div>
					<div class="yp-gw__pic" data-gw-pic>
						<?php echo $photo( $week['photo'], $week['name'], 'large' ); // phpcs:ignore WordPress.Security.EscapeOutput -- Built by wp_get_attachment_image(). ?>
						<?php echo $photo( $week['photo2'], $week['name'], 'large' ); // phpcs:ignore WordPress.Security.EscapeOutput -- Built by wp_get_attachment_image(). ?>
					</div>
					<?php if ( $week['photo2'] ) : ?>
						<div class="yp-gw__picks">
							<?php foreach ( [ $week['photo'], $week['photo2'] ] as $i => $id ) : ?>
								<button type="button" data-gw-pick="<?php echo esc_attr( (string) $i ); ?>" aria-pressed="<?php echo $i ? 'false' : 'true'; ?>" aria-label="<?php echo esc_attr( sprintf( /* translators: %d: photo number */ __( 'Show photo %d', 'yeffoprint' ), $i + 1 ) ); ?>"><?php echo wp_get_attachment_image( $id, 'thumbnail', false, [ 'alt' => '' ] ); ?></button>
							<?php endforeach; ?>
						</div>
					<?php endif; ?>
				</div>
			<?php endif; ?>
		</div>
	</section>

	<?php if ( $g['entered'] ) : ?>
		<div class="yp-gw__wrap">
			<div class="yp-gw__result" role="status">
				<?php if ( 'yes' === $g['entered'] ) : ?>
					<h2><?php esc_html_e( 'You’re in!', 'yeffoprint' ); ?></h2>
					<p><?php esc_html_e( 'Your entry is confirmed. If your name is drawn, we’ll email you.', 'yeffoprint' ); ?></p>
				<?php elseif ( 'closed' === $g['entered'] ) : ?>
					<h2><?php esc_html_e( 'That week has closed', 'yeffoprint' ); ?></h2>
					<p><?php echo esc_html( $week ? __( 'Your link was for a week that’s over. You can still enter this week below.', 'yeffoprint' ) : __( 'Your link was for a week that’s over.', 'yeffoprint' ) ); ?></p>
				<?php else : ?>
					<h2><?php esc_html_e( 'That link didn’t work', 'yeffoprint' ); ?></h2>
					<p><?php esc_html_e( 'A newer link may have replaced it. Use the latest email from us, or enter again below.', 'yeffoprint' ); ?></p>
				<?php endif; ?>
			</div>
		</div>
	<?php endif; ?>

	<?php if ( $week && 'yes' !== $g['entered'] ) : ?>
		<div class="yp-gw__wrap">
			<form class="yp-gw__form" data-gw-form novalidate>
				<label class="yp-gw__f"><span><?php esc_html_e( 'First name', 'yeffoprint' ); ?></span><input type="text" name="name" maxlength="80" autocomplete="given-name" required></label>
				<label class="yp-gw__f"><span><?php esc_html_e( 'Email', 'yeffoprint' ); ?></span><input type="email" name="email" maxlength="190" autocomplete="email" required></label>
				<div class="yp-gw__hp" aria-hidden="true"><label>Website <input type="text" name="website" tabindex="-1" autocomplete="off"></label></div>
				<button type="submit" class="yp-ph__btn yp-ph__btn--mag"><?php esc_html_e( 'Enter this week', 'yeffoprint' ); ?></button>
				<div class="yp-gw__ticks">
					<label><input type="checkbox" name="agree" required> <span><?php esc_html_e( 'I’m 18 or older, live in the US, and agree to the', 'yeffoprint' ); ?> <a href="#rules"><?php esc_html_e( 'Official Rules', 'yeffoprint' ); ?></a>.</span></label>
					<?php if ( $left ) : ?>
						<label><input type="checkbox" name="all_weeks" checked> <span><?php echo esc_html( 1 === $left ? __( 'Enter me in next week’s draw too.', 'yeffoprint' ) : sprintf( /* translators: %d: number of weeks */ __( 'Enter me in the next %d weeks too.', 'yeffoprint' ), $left ) ); ?></span></label>
					<?php endif; ?>
					<label><input type="checkbox" name="news"> <span><?php esc_html_e( 'Email me when YeffoVault goes on sale. (Optional)', 'yeffoprint' ); ?></span></label>
				</div>
				<p class="yp-gw__mu">
					<?php echo esc_html( $no_purchase ); ?> <?php esc_html_e( 'See the', 'yeffoprint' ); ?> <a href="#rules"><?php esc_html_e( 'Official Rules', 'yeffoprint' ); ?></a>.
					<?php if ( $g['coupon_text'] ) : ?>
						<?php echo esc_html( sprintf( /* translators: %s: discount, e.g. 10% off */ __( 'Everyone who enters gets a code for %s.', 'yeffoprint' ), $g['coupon_text'] ) ); ?>
					<?php endif; ?>
				</p>
				<p class="yp-gw__error" data-gw-error role="alert" hidden></p>
			</form>
			<div class="yp-gw__result" data-gw-sent role="status" tabindex="-1" hidden>
				<h2><?php esc_html_e( 'Now check your email', 'yeffoprint' ); ?></h2>
				<p><?php esc_html_e( 'We sent a link to', 'yeffoprint' ); ?> <b data-gw-to></b>. <?php esc_html_e( 'Tap it and your entry counts. If it isn’t there in a few minutes, look in spam.', 'yeffoprint' ); ?></p>
				<button type="button" class="yp-gw__link" data-gw-again><?php esc_html_e( 'Use a different email or send it again', 'yeffoprint' ); ?></button>
			</div>
		</div>
	<?php endif; ?>

	<section class="yp-gw__wrap yp-gw__sec">
		<p class="yp-gw__eb"><?php esc_html_e( 'The line-up', 'yeffoprint' ); ?></p>
		<h2><?php esc_html_e( 'One new case at a time.', 'yeffoprint' ); ?></h2>
		<div class="yp-gw__weeks">
			<?php foreach ( $g['weeks'] as $w ) : ?>
				<div class="yp-gw__week<?php echo 'now' === $w['state'] ? ' is-now' : ''; ?>">
					<div class="yp-gw__thumb"><?php echo $w['photo'] ? $photo( $w['photo'], $w['name'], 'medium' ) : '<span aria-hidden="true">?</span>'; // phpcs:ignore WordPress.Security.EscapeOutput -- Built by wp_get_attachment_image(). ?></div>
					<div>
						<h3><?php echo esc_html( $w['name'] ); ?></h3>
						<p class="yp-gw__mu">
							<?php
							if ( 'now' === $w['state'] ) {
								/* translators: %s: day */
								echo esc_html( sprintf( __( 'Open now, drawn %s', 'yeffoprint' ), $w['draw_on'] ) );
							} elseif ( 'secret' === $w['state'] ) {
								/* translators: %s: day */
								echo esc_html( sprintf( __( 'Revealed %s', 'yeffoprint' ), $w['opens_on'] ) );
							} else {
								esc_html_e( 'Entries closed', 'yeffoprint' );
							}
							?>
						</p>
					</div>
				</div>
			<?php endforeach; ?>
		</div>
	</section>

	<section class="yp-gw__wrap yp-gw__sec" id="rules">
		<p class="yp-gw__eb"><?php esc_html_e( 'YeffoVault giveaway', 'yeffoprint' ); ?></p>
		<h2><?php esc_html_e( 'Official Rules', 'yeffoprint' ); ?></h2>
		<div class="yp-gw__rules">
			<h3>No purchase necessary</h3>
			<p>You don’t need to buy or pay anything to enter or win. A purchase won’t improve your chances. Void where prohibited by law.</p>

			<h3>Sponsor</h3>
			<p>YeffoDesign<?php echo $g['sponsor'] ? ', ' . esc_html( $g['sponsor'] ) : ''; ?>. Questions: <a href="mailto:<?php echo esc_attr( $g['contact'] ); ?>"><?php echo esc_html( $g['contact'] ); ?></a>.</p>

			<h3>Who can enter</h3>
			<p>Legal residents of the 50 United States and Washington, DC who are 18 or older when they enter. People who work for YeffoDesign, and their immediate family and household members, can’t win.</p>

			<h3>When</h3>
			<p>The giveaway runs from <?php echo esc_html( $g['first_day'] ); ?> to <?php echo esc_html( $g['last_day'] ); ?>, one case at a time. Each case has its own entry period and its own draw. All times are Pacific.</p>
			<ul>
				<?php foreach ( $g['weeks'] as $w ) : ?>
					<li>YeffoVault <?php echo esc_html( $w['name'] ); ?>: 12:00 AM on <?php echo esc_html( $w['opens_on'] ); ?> to 11:59 PM on <?php echo esc_html( $w['closes_on'] ); ?>.</li>
				<?php endforeach; ?>
			</ul>

			<h3>How to enter for free</h3>
			<p>Fill in the form on this page with your first name and email, then tap the link we email you. Your entry counts once you tap the link, and you have to tap it before that case’s entry period ends. If you choose to be entered for the later cases too, you don’t need to do anything else.</p>
			<p>One entry per person for each case, even if you have more than one email address. Entries made by software, or with someone else’s details, don’t count.</p>

			<h3>Prizes</h3>
			<ul>
				<?php foreach ( $g['weeks'] as $w ) : ?>
					<li>One 3D-printed YeffoVault <?php echo esc_html( $w['name'] ); ?> vial case, worth about $<?php echo esc_html( (string) $w['worth'] ); ?>.</li>
				<?php endforeach; ?>
			</ul>
			<p>All the prizes together are worth about $<?php echo esc_html( (string) $g['total_worth'] ); ?>. The cases come empty. Shipping within the US is free. Prizes can’t be swapped for cash. If we can’t make a case as shown, we’ll send one worth the same or more. Winners are responsible for any taxes.</p>

			<h3>Odds of winning</h3>
			<p>There is 1 winner for each case. Your odds depend on how many eligible entries we receive for that case.</p>

			<h3>How winners are picked</h3>
			<p>After each entry period ends, we draw one name at random from all the confirmed entries for that case, usually the next day. Each person can win only one case.</p>
			<p>We email the winner, who has <?php echo esc_html( (string) $g['reply_days'] ); ?> days to reply with a US shipping address and confirm they’re eligible. If they don’t reply in time, can’t be reached or aren’t eligible, we draw another name, and the first person isn’t entered in later draws. We won’t publish a winner’s name without asking first.</p>

			<h3>Your details</h3>
			<p>We use your name and email to run the giveaway. We only email you about YeffoVault going on sale if you ticked that box, and you can ask us to stop at any time. See our <a href="<?php echo esc_url( home_url( '/privacy-policy/' ) ); ?>">Privacy Policy</a>.</p>

			<h3>Other terms</h3>
			<p>By entering, you agree to these rules. We can disqualify anyone who cheats or breaks them. If something outside our control, like fraud or a technical failure, stops us from running the giveaway fairly, we may pause or end it and draw from the eligible entries we already have. To the extent the law allows, YeffoDesign isn’t responsible for lost or late entries or emails, or for harm from using a prize. Oregon law applies.</p>
			<p>This giveaway isn’t sponsored, endorsed or run by, or connected with, Facebook, Instagram, Meta, Telegram or any other platform where you may have seen it.</p>

			<h3>Winners list</h3>
			<p>To find out who won, email us within 60 days of the last draw. We’ll share winners’ first names and states.</p>
		</div>
	</section>
</div>
