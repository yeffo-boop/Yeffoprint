<?php
defined( 'ABSPATH' ) || exit;
$missing = array_filter( array_diff_key( $prefs, $plans ), static fn( $p ) => is_array( $p ) && 'off' !== ( $p['channel'] ?? '' ) );
if ( ! $plans && ! $missing ) {
	return;
}
$fmt = static fn( $t ) => wp_date( 'M j, Y', $t );
uasort( $plans, static fn( $a, $b ) => [ ! $a['active'], $a['due'] ] <=> [ ! $b['active'], $b['due'] ] );
?>
<section id="yr-reminders" class="yr-panel">
	<h2>My restock reminders</h2>
	<p>Suggestions use your past purchases. Only you can place an order.</p>
	<?php foreach ( $plans as $key => $d ) :
		$p = $d['p'];
		$channel = $p['channel'] ?? 'account';
		$weekly = $p['weekly'] ?? ( $d['interval'] ? 0 : max( 1, round( $d['qty'] / 4 ) ) );
		$paused = $d['sent'] && ( $p['ignored'] ?? 0 ) >= 2;
		$due = $d['active'] && time() >= $d['due'];
		$status = $due ? 'Ready for a restock?' : ( $d['active'] ? 'Reminder · ' . $fmt( $d['due'] ) : 'Set a reminder' );
		if ( $d['off'] || $d['skip'] || $d['pending'] ) {
			$status = $d['off'] ? 'Off' : ( $d['skip'] ? 'Skipped' : 'Reorder in progress' );
		}
		$link = add_query_arg( 'reorder', $d['order'] . ':' . $d['item'], get_permalink( $d['template'] ) );
		?>
		<form class="yr-plan" id="yr-<?php echo esc_attr( $key ); ?>" method="post"
			data-number="<?php echo esc_attr( $d['number'] ); ?>" data-zone="<?php echo esc_attr( wp_timezone_string() ); ?>" data-qty="<?php echo (int) $d['qty']; ?>" data-interval="<?php echo (int) $d['interval']; ?>"
			data-start="<?php echo (int) $d['time']; ?>" data-delivered="<?php echo (int) $d['delivered']; ?>"
			data-auto="<?php echo (int) ( 3 + current_datetime()->setTime( 0, 0 )->diff( YeffoPrint_Production_Time::add_business_days( YeffoPrint_Production_Time::days_for( false, $d['holo'] ) ) )->days ); ?>">
			<?php wp_nonce_field( 'yr_' . $key, 'yr_nonce_' . $key, false ); ?>
			<input type="hidden" name="yr_key" value="<?php echo esc_attr( $key ); ?>">
			<input type="hidden" name="yr_order" value="<?php echo (int) $d['order']; ?>">
			<div class="yr-top">
				<div><strong><?php echo esc_html( $d['name'] ); ?></strong><br>
				<?php echo esc_html( $d['qty'] . ' labels · ' . $d['spec'] ); ?><br>
				<a href="<?php echo esc_url( wc_get_endpoint_url( 'view-order', $d['order'], wc_get_page_permalink( 'myaccount' ) ) ); ?>">Order #<?php echo esc_html( $d['number'] ); ?></a></div>
				<b><?php echo esc_html( $status ); ?></b>
			</div>
			<?php if ( $d['active'] ) : ?>
				<p><?php echo esc_html( $d['manual'] ? $weekly . ' labels a week' : 'Based on recent purchases, about every ' . $d['interval'] . ' days' ); ?> ·
				<?php echo esc_html( 'account' === $channel ? 'My Account only' : ucfirst( $channel ) ); ?></p>
				<?php if ( $paused ) : ?><p>Messages paused until you reorder or snooze.</p><?php endif; ?>
				<?php if ( 'telegram' === $channel && ( ! $chat || $chat !== ( $p['chat'] ?? 0 ) ) ) : ?><p>Telegram has changed. Link your account and save your preference again.</p><?php endif; ?>
			<?php endif; ?>
			<div class="yr-actions">
				<a class="yr-primary" href="<?php echo esc_url( $link ); ?>">Review reorder →</a>
				<?php if ( $d['active'] ) : ?>
					<button name="yr_action" value="snooze" formnovalidate>Snooze 7 days</button>
					<button name="yr_action" value="skip" formnovalidate>Skip this time</button>
				<?php endif; ?>
				<?php if ( ! $d['off'] ) : ?><button name="yr_action" value="off" formnovalidate>Turn off</button><?php endif; ?>
			</div>
			<details>
				<summary><?php echo $d['off'] || ! $p ? 'Set a restock reminder' : 'Edit reminder'; ?></summary>
				<div class="yr-fields">
					<label>Labels used each week
						<input name="weekly" type="number" min="<?php echo $d['interval'] ? 0 : 1; ?>" max="100000" required value="<?php echo (int) $weekly; ?>">
						<?php if ( $d['interval'] ) : ?><small>0 uses your purchase history.</small><?php endif; ?>
					</label>
					<label>Remind me
						<select name="lead">
							<?php foreach ( [ 0, 3, 7, 14, 21 ] as $lead ) : ?>
								<option value="<?php echo $lead; ?>" <?php selected( $p['lead'] ?? 7, $lead ); ?>><?php echo $lead ? $lead . ' days before' : 'Production time + 3 days'; ?></option>
							<?php endforeach; ?>
						</select>
					</label>
					<label>Send via
						<select name="channel">
							<option value="account">My Account only</option>
							<option value="email" <?php selected( $channel, 'email' ); ?>>Email</option>
							<?php if ( $chat ) : ?><option value="telegram" <?php selected( $channel, 'telegram' ); ?>>Telegram</option><?php endif; ?>
						</select>
					</label>
				</div>
				<output aria-live="polite"></output>
				<details><summary>Preview message</summary>
					<p data-yr-preview><?php echo esc_html( YeffoPrint_Restock::message( $d ) ); ?></p>
					<a href="<?php echo esc_url( $link ); ?>">Review reorder</a>
				</details>
				<p><small>Saving email or Telegram opts you into reminders for this design and one follow-up after 14 days. Turn off anytime. Timing resets after a matching purchase.</small></p>
				<button class="yr-primary" name="yr_action" value="save">Save reminder</button>
			</details>
		</form>
	<?php endforeach; ?>
	<?php foreach ( $missing as $key => $pref ) : ?>
		<form method="post" id="yr-<?php echo esc_attr( $key ); ?>">
			<?php wp_nonce_field( 'yr_' . $key, 'yr_nonce_' . $key, false ); ?>
			<input type="hidden" name="yr_key" value="<?php echo esc_attr( $key ); ?>">
			Previous design unavailable · <button name="yr_action" value="off">Turn off</button>
		</form>
	<?php endforeach; ?>
</section>
