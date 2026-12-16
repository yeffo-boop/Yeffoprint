<?php
/**
 * The branded My Account dashboard's non-native tabs (PROJECT_SPEC
 * §16: "Orders, Saved Designs, Rewards, Proofs, Addresses").
 *
 * Orders and Addresses are native WooCommerce — presentation-only
 * restyling lives in the theme. Rewards is real as of this pass — see
 * includes/rewards/class-rewards.php for the actual points engine;
 * this tab is just the customer-facing balance/history/redeem view.
 * Saved Designs is real as of the V2 pass — see
 * includes/rest/class-saved-design-controller.php for the create/list/
 * fetch/delete REST endpoints this tab's list and "Remove" action use.
 * Proofs is real too: it queries the customer's own CustomOrders and
 * any Proofs uploaded against them — this is the "foundation" half of
 * "Proof Foundation" (Phase 8) actually being visible to the customer
 * it belongs to, still short of the customer-facing approve/request-
 * changes UI that's its own V2 item.
 *
 * Connect Telegram (direct request: "as many people to use this as
 * possible") links this account to a Telegram chat_id — see
 * class-telegram-account-link.php for the actual link mechanics; this
 * tab is just the code/deep-link display and disconnect action.
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Account_Endpoints {

	private const ENDPOINTS = [
		// Private customer designs (YeffoPrint_Customer_Template renders it;
		// the menu item only shows for customers who have one).
		'my-designs'    => 'My Designs',
		// Brand Studio (YeffoPrint_Brand_Studio renders it).
		'brand-studio'  => 'Brand Studio',
		'saved-designs' => 'Saved Designs',
		'rewards'       => 'Rewards',
		'proofs'        => 'Proofs',
		'qr-links'      => 'QR Links',
		'telegram'      => 'Connect Telegram',
	];

	private const REMOVE_NONCE_ACTION = 'yeffoprint_remove_saved_design';
	private const REMOVE_NONCE_NAME   = 'yp_saved_design_nonce';

	private const REWARDS_NONCE_ACTION = 'yeffoprint_rewards_redeem';
	private const REWARDS_NONCE_NAME   = 'yp_rewards_nonce';

	private const TELEGRAM_NONCE_ACTION = 'yeffoprint_telegram_disconnect';
	private const TELEGRAM_NONCE_NAME   = 'yp_telegram_nonce';

	/**
	 * Flags a just-created account for the one-time "Connect Telegram"
	 * banner on its first Dashboard-tab view (render_registration_banner()
	 * below) — direct request: "I'd like as many people to use this as
	 * possible... can it also be an option to setup through the
	 * registration flow." `user_register` fires for every path that
	 * creates a WP user on this site (the classic WooCommerce Register
	 * form, class-social-login.php's first-time signup, and even the
	 * admin's manual-order-creator — all three call wc_create_new_
	 * customer(), which fires this internally), so hooking it once here
	 * covers all of them without each needing its own "just registered"
	 * signal. A transient, not a permanent flag: the banner only needs
	 * to survive to that first post-registration page view, and self-
	 * expires if a fresh account's first Dashboard visit is delayed for
	 * some reason rather than lingering forever.
	 */
	private const NEW_ACCOUNT_TRANSIENT_PREFIX = 'yp_telegram_new_account_';
	private const NEW_ACCOUNT_TRANSIENT_TTL    = DAY_IN_SECONDS;

	public function __construct() {
		add_action( 'init', [ $this, 'register_endpoints' ] );
		add_filter( 'query_vars', [ $this, 'register_query_vars' ] );
		add_filter( 'woocommerce_account_menu_items', [ $this, 'reorder_menu_items' ] );
		add_action( 'template_redirect', [ $this, 'maybe_handle_remove_saved_design' ] );
		add_action( 'template_redirect', [ $this, 'maybe_handle_rewards_redeem' ] );
		add_action( 'template_redirect', [ $this, 'maybe_handle_telegram_disconnect' ] );

		add_action( 'woocommerce_account_saved-designs_endpoint', [ $this, 'render_saved_designs' ] );
		add_action( 'woocommerce_account_rewards_endpoint', [ $this, 'render_rewards' ] );
		add_action( 'woocommerce_account_proofs_endpoint', [ $this, 'render_proofs' ] );
		add_action( 'woocommerce_account_telegram_endpoint', [ $this, 'render_telegram' ] );

		add_action( 'user_register', [ $this, 'flag_new_account_for_telegram_banner' ] );
		add_action( 'woocommerce_before_account_dashboard', [ $this, 'render_registration_banner' ] );
	}

	public function flag_new_account_for_telegram_banner( int $user_id ): void {
		set_transient( self::NEW_ACCOUNT_TRANSIENT_PREFIX . $user_id, 1, self::NEW_ACCOUNT_TRANSIENT_TTL );
	}

	/**
	 * A dismissible-by-navigating-away banner (not a form/checkbox on
	 * the register form itself, which can't actually generate a working
	 * link/code before the account exists) on the very next Dashboard-
	 * tab view after signup — the natural "welcome" moment WooCommerce's
	 * own post-registration redirect already lands a customer on.
	 * Cleared the moment it's shown, not left to expire on its own, so
	 * it truly only ever appears once regardless of how many times the
	 * customer revisits Dashboard afterward.
	 */
	public function render_registration_banner(): void {
		if ( ! is_user_logged_in() ) {
			return;
		}

		$user_id = get_current_user_id();
		$key     = self::NEW_ACCOUNT_TRANSIENT_PREFIX . $user_id;

		if ( ! get_transient( $key ) ) {
			return;
		}

		delete_transient( $key );

		if ( YeffoPrint_Telegram_Account_Link::is_linked( $user_id ) || ! YeffoPrint_Telegram_Settings::is_enabled() ) {
			return; // Already connected some other way, or the bot isn't configured — nothing to prompt for.
		}
		?>
		<div class="yp-telegram-banner">
			<p>
				<?php esc_html_e( "Welcome! Want order updates the moment they happen — a proof ready to review, your order shipping? Connect Telegram and I'll message you directly.", 'yeffoprint-core' ); ?>
			</p>
			<a class="wp-block-button__link is-style-outline" href="<?php echo esc_url( wc_get_account_endpoint_url( 'telegram' ) ); ?>"><?php esc_html_e( 'Connect Telegram', 'yeffoprint-core' ); ?></a>
		</div>
		<?php
	}

	/**
	 * Plain POST-and-redirect, no REST/JS needed — the "Remove" form
	 * posts back to the same account page, this processes it on
	 * template_redirect (before any output starts, so a real redirect
	 * is still possible) and sends the customer back to a clean URL
	 * rather than leaving a resubmit-on-refresh POST in their history.
	 */
	public function maybe_handle_remove_saved_design(): void {
		if ( empty( $_POST['yp_remove_saved_design'] ) || ! isset( $_POST[ self::REMOVE_NONCE_NAME ] ) ) {
			return;
		}

		if ( ! wp_verify_nonce( wp_unslash( $_POST[ self::REMOVE_NONCE_NAME ] ), self::REMOVE_NONCE_ACTION ) ) {
			return;
		}

		if ( ! is_user_logged_in() ) {
			return;
		}

		$design_id = absint( $_POST['yp_remove_saved_design'] );
		$design    = get_post( $design_id );

		if ( $design && 'yp_saved_design' === $design->post_type && (int) $design->post_author === get_current_user_id() ) {
			wp_delete_post( $design_id, true );
		}

		wp_safe_redirect( function_exists( 'wc_get_account_endpoint_url' ) ? wc_get_account_endpoint_url( 'saved-designs' ) : home_url( '/my-account/saved-designs/' ) );
		exit;
	}

	/**
	 * Same plain POST-and-redirect pattern as
	 * maybe_handle_remove_saved_design() above — no REST/JS needed for
	 * a once-in-a-while account-page action. Two values only: apply the
	 * customer's full current balance to their next cart, or cancel an
	 * already-pending one. Actually spending it happens later, when
	 * that cart is checked out (YeffoPrint_Rewards::apply_pending_
	 * redemption(), then finalize_order() at payment) — this just
	 * records the customer's choice.
	 */
	public function maybe_handle_rewards_redeem(): void {
		if ( ! isset( $_POST['yp_rewards_action'], $_POST[ self::REWARDS_NONCE_NAME ] ) ) {
			return;
		}

		if ( ! wp_verify_nonce( wp_unslash( $_POST[ self::REWARDS_NONCE_NAME ] ), self::REWARDS_NONCE_ACTION ) ) {
			return;
		}

		if ( ! is_user_logged_in() ) {
			return;
		}

		$user_id = get_current_user_id();
		$action  = sanitize_text_field( wp_unslash( $_POST['yp_rewards_action'] ) );

		if ( 'apply' === $action ) {
			update_user_meta( $user_id, YeffoPrint_Rewards::PENDING_REDEEM_META, YeffoPrint_Rewards::get_balance( $user_id ) );
		} elseif ( 'cancel' === $action ) {
			update_user_meta( $user_id, YeffoPrint_Rewards::PENDING_REDEEM_META, 0 );
		}

		wp_safe_redirect( function_exists( 'wc_get_account_endpoint_url' ) ? wc_get_account_endpoint_url( 'rewards' ) : home_url( '/my-account/rewards/' ) );
		exit;
	}

	/** Same plain POST-and-redirect pattern as maybe_handle_rewards_redeem() above. */
	public function maybe_handle_telegram_disconnect(): void {
		if ( ! isset( $_POST['yp_telegram_disconnect'], $_POST[ self::TELEGRAM_NONCE_NAME ] ) ) {
			return;
		}

		if ( ! wp_verify_nonce( wp_unslash( $_POST[ self::TELEGRAM_NONCE_NAME ] ), self::TELEGRAM_NONCE_ACTION ) ) {
			return;
		}

		if ( ! is_user_logged_in() ) {
			return;
		}

		YeffoPrint_Telegram_Account_Link::unlink( get_current_user_id() );

		wp_safe_redirect( function_exists( 'wc_get_account_endpoint_url' ) ? wc_get_account_endpoint_url( 'telegram' ) : home_url( '/my-account/telegram/' ) );
		exit;
	}

	public function register_endpoints(): void {
		foreach ( array_keys( self::ENDPOINTS ) as $endpoint ) {
			add_rewrite_endpoint( $endpoint, EP_ROOT | EP_PAGES );
		}
	}

	public function register_query_vars( array $vars ): array {
		return array_merge( $vars, array_keys( self::ENDPOINTS ) );
	}

	/**
	 * WooCommerce's default order is Dashboard, Orders, Downloads*,
	 * Addresses, Payment methods*, Account details, Logout (*if
	 * applicable). PROJECT_SPEC §16 wants Orders, Saved Designs,
	 * Rewards, Proofs, Addresses — rebuilt here rather than just
	 * appended, preserving any WC-provided items (like Downloads) this
	 * store might still show.
	 */
	public function reorder_menu_items( array $items ): array {
		$after_orders = [];
		foreach ( self::ENDPOINTS as $slug => $label ) {
			$after_orders[ $slug ] = __( $label, 'yeffoprint-core' );
		}

		$ordered = [];
		foreach ( $items as $key => $label ) {
			$ordered[ $key ] = $label;
			if ( 'orders' === $key ) {
				$ordered = array_merge( $ordered, $after_orders );
			}
		}

		// If this store has no native "orders" item for some reason,
		// still surface ours rather than silently dropping them.
		if ( ! isset( $items['orders'] ) ) {
			$ordered = array_merge( $ordered, $after_orders );
		}

		return $ordered;
	}

	public function render_saved_designs(): void {
		$design_ids = YeffoPrint_Saved_Design_Meta::get_for_customer( get_current_user_id() );

		if ( ! $design_ids ) {
			echo '<p>' . esc_html__( "You haven't saved any designs yet — while customizing a label, use \"Save this design\" to bookmark it and pick it back up later.", 'yeffoprint-core' ) . '</p>';
			echo '<p><a class="wp-block-button__link" href="' . esc_url( home_url( '/shop-labels/' ) ) . '">' . esc_html__( 'Browse Designs', 'yeffoprint-core' ) . '</a></p>';
			return;
		}

		echo '<div class="yp-saved-designs-list">';
		foreach ( $design_ids as $design_id ) {
			$this->render_saved_design_card( $design_id );
		}
		echo '</div>';
	}

	private function render_saved_design_card( int $design_id ): void {
		$template_id = (int) get_post_meta( $design_id, YeffoPrint_Saved_Design_Meta::TEMPLATE_ID, true );
		$template    = $template_id ? get_post( $template_id ) : null;
		$size        = get_post( (int) get_post_meta( $design_id, YeffoPrint_Saved_Design_Meta::SIZE_ID, true ) );
		$material    = get_post( (int) get_post_meta( $design_id, YeffoPrint_Saved_Design_Meta::MATERIAL_ID, true ) );
		$variants    = (array) get_post_meta( $design_id, YeffoPrint_Saved_Design_Meta::VARIANTS, true );
		$thumbnail   = $template ? get_the_post_thumbnail_url( $template, 'thumbnail' ) : '';
		$edit_url    = $template ? add_query_arg( 'saved', $design_id, get_permalink( $template ) ) : '';
		?>
		<div class="yp-saved-design-card">
			<?php if ( $thumbnail ) : ?>
				<img class="yp-saved-design-card__thumb" src="<?php echo esc_url( $thumbnail ); ?>" alt="" />
			<?php endif; ?>
			<div class="yp-saved-design-card__body">
				<strong><?php echo esc_html( $template ? get_the_title( $template ) : __( '(design removed)', 'yeffoprint-core' ) ); ?></strong>
				<span>
					<?php
					echo esc_html( implode( ' · ', array_filter( [
						$size ? $size->post_title : '',
						$material ? $material->post_title : '',
						sprintf(
							/* translators: %d: number of label variants in the batch */
							_n( '%d label variant', '%d label variants', count( $variants ), 'yeffoprint-core' ),
							count( $variants )
						),
					] ) ) );
					?>
				</span>
				<span class="yp-saved-design-card__date"><?php echo esc_html( get_the_date( '', $design_id ) ); ?></span>
				<div class="yp-saved-design-card__actions">
					<?php if ( $edit_url ) : ?>
						<a class="wp-block-button__link" href="<?php echo esc_url( $edit_url ); ?>"><?php esc_html_e( 'Edit & Order', 'yeffoprint-core' ); ?></a>
					<?php endif; ?>
					<form method="post">
						<?php wp_nonce_field( self::REMOVE_NONCE_ACTION, self::REMOVE_NONCE_NAME ); ?>
						<button type="submit" name="yp_remove_saved_design" value="<?php echo esc_attr( $design_id ); ?>" class="button-link-delete"><?php esc_html_e( 'Remove', 'yeffoprint-core' ); ?></button>
					</form>
				</div>
			</div>
		</div>
		<?php
	}

	public function render_rewards(): void {
		$user_id = get_current_user_id();
		$balance = YeffoPrint_Rewards::get_balance( $user_id );
		$pending = min( YeffoPrint_Rewards::get_pending_redeem( $user_id ), $balance );
		?>
		<div class="yp-rewards-balance">
			<span class="yp-rewards-balance__points"><?php echo esc_html( number_format_i18n( $balance ) ); ?></span>
			<span class="yp-rewards-balance__label"><?php esc_html_e( 'points', 'yeffoprint-core' ); ?></span>
			<span class="yp-rewards-balance__value">
				<?php
				echo wp_kses_post( wc_price( YeffoPrint_Rewards::points_to_dollars( $balance ) ) );
				esc_html_e( ' available to spend', 'yeffoprint-core' );
				?>
			</span>
		</div>

		<p class="description">
			<?php
			printf(
				/* translators: %s: points earned per dollar spent, formatted */
				esc_html__( 'Earn %s point(s) for every $1 you spend — added automatically once an order is paid.', 'yeffoprint-core' ),
				esc_html( YeffoPrint_Rewards::points_per_dollar_label() )
			);
			?>
		</p>

		<?php if ( $balance > 0 ) : ?>
			<form method="post" class="yp-rewards-redeem-form">
				<?php wp_nonce_field( self::REWARDS_NONCE_ACTION, self::REWARDS_NONCE_NAME ); ?>
				<?php if ( $pending > 0 ) : ?>
					<p>
						<?php
						printf(
							/* translators: 1: points pending redemption, 2: dollar value */
							esc_html__( 'Currently set to apply %1$s points (%2$s) to your next order.', 'yeffoprint-core' ),
							'<strong>' . esc_html( number_format_i18n( $pending ) ) . '</strong>',
							wp_kses_post( wc_price( YeffoPrint_Rewards::points_to_dollars( $pending ) ) )
						);
						?>
					</p>
					<button type="submit" name="yp_rewards_action" value="cancel" class="button-link"><?php esc_html_e( 'Stop applying rewards', 'yeffoprint-core' ); ?></button>
				<?php else : ?>
					<button type="submit" name="yp_rewards_action" value="apply" class="wp-block-button__link"><?php esc_html_e( 'Apply my balance to my next order', 'yeffoprint-core' ); ?></button>
				<?php endif; ?>
			</form>
		<?php endif; ?>

		<?php $this->render_referrals( $user_id ); ?>
		<?php $this->render_rewards_history( $user_id ); ?>
		<?php
	}

	private function render_referrals( int $user_id ): void {
		if ( ! YeffoPrint_Referrals::enabled() ) {
			return; // Referrals turned off (admin app › Rewards) — nothing to show or share.
		}

		$code    = YeffoPrint_Referrals::get_or_create_code( $user_id );
		$link    = YeffoPrint_Referrals::short_url( $code );
		$stats   = YeffoPrint_Referrals::stats_for( $user_id );
		$credit  = YeffoPrint_Referrals::money( YeffoPrint_Referrals::credit_dollars() );
		$pct     = rtrim( rtrim( number_format( YeffoPrint_Referrals::friend_percent(), 2 ), '0' ), '.' );
		$svg     = class_exists( 'YeffoPrint_Qr_Renderer' ) ? YeffoPrint_Qr_Renderer::render_svg( $link ) : '';
		$svg     = is_wp_error( $svg ) ? '' : (string) $svg;
		$earned  = YeffoPrint_Referrals::money( YeffoPrint_Rewards::points_to_dollars( $stats['earned_points'] ) );
		?>
		<div class="yp-referrals">
			<h3><?php esc_html_e( 'Refer a friend', 'yeffoprint-core' ); ?></h3>
			<p class="description">
				<?php
				printf(
					/* translators: 1: percent off, 2: store credit amount */
					esc_html__( 'Share your link or QR code. Friends get %1$s off their first order, and you get %2$s store credit for each one once their order ships.', 'yeffoprint-core' ),
					'<strong>' . esc_html( $pct . '%' ) . '</strong>',
					'<strong>' . esc_html( $credit ) . '</strong>'
				);
				?>
			</p>
			<div class="yp-referrals__share">
				<?php if ( '' !== $svg ) : ?>
					<div class="yp-referrals__qr" aria-hidden="true"><?php echo $svg; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- SVG built by our own QR renderer from our own URL. ?></div>
				<?php endif; ?>
				<div class="yp-referrals__share-text">
					<p class="yp-referrals__code">
						<?php
						printf(
							/* translators: %s: referral code */
							esc_html__( 'Your code: %s', 'yeffoprint-core' ),
							'<strong>' . esc_html( $code ) . '</strong>'
						);
						?>
					</p>
					<div class="yp-referrals__link-row">
						<input type="text" readonly class="yp-referrals__link" aria-label="<?php esc_attr_e( 'Your referral link', 'yeffoprint-core' ); ?>" value="<?php echo esc_url( $link ); ?>" onclick="this.select();" />
						<button type="button" class="button" data-yp-copy-referral-link><?php esc_html_e( 'Copy link', 'yeffoprint-core' ); ?></button>
					</div>
					<?php if ( '' !== $svg ) : ?>
						<a class="yp-referrals__save" href="<?php echo esc_attr( 'data:image/svg+xml;base64,' . base64_encode( $svg ) ); // phpcs:ignore WordPress.PHP.DiscouragedPHPFunctions.obfuscation_base64_encode -- data URL for the QR download. ?>" download="<?php echo esc_attr( 'yeffodesign-referral-' . strtolower( $code ) . '.svg' ); ?>"><?php esc_html_e( 'Save QR code', 'yeffoprint-core' ); ?></a>
					<?php endif; ?>
					<p class="yp-referrals__hint"><?php esc_html_e( 'Friends can also type your code in the coupon box at checkout.', 'yeffoprint-core' ); ?></p>
				</div>
			</div>
			<?php if ( $stats['credited'] > 0 || $stats['waiting'] > 0 ) : ?>
				<p class="yp-referrals__stats">
					<?php
					if ( $stats['credited'] > 0 ) {
						printf(
							/* translators: 1: number of friends, 2: dollars earned */
							esc_html( _n( '%1$s friend ordered, %2$s earned.', '%1$s friends ordered, %2$s earned.', $stats['credited'], 'yeffoprint-core' ) ),
							esc_html( number_format_i18n( $stats['credited'] ) ),
							esc_html( $earned )
						);
						echo ' ';
					}
					if ( $stats['waiting'] > 0 ) {
						printf(
							/* translators: %s: number of orders */
							esc_html( _n( '%s more on the way: your credit lands when it ships.', '%s more on the way: your credit lands when they ship.', $stats['waiting'], 'yeffoprint-core' ) ),
							esc_html( number_format_i18n( $stats['waiting'] ) )
						);
					}
					?>
				</p>
			<?php endif; ?>
		</div>
		<?php
	}

	/**
	 * Pulls from YeffoPrint_Rewards::get_history_for_user() — direct
	 * report: a manual admin adjustment or a referral bonus changes a
	 * customer's balance but, when this only queried orders, never
	 * showed up in their own history here. Same markup/CSS classes as
	 * before (the theme's own woocommerce.css already styles these), just fed
	 * from the unified list so an order row and an adjustment row both
	 * render — an adjustment row's "order" span shows its reason instead
	 * of an order number, and has no date-independent order link.
	 */
	private function render_rewards_history( int $user_id ): void {
		$entries = YeffoPrint_Rewards::get_history_for_user( $user_id, 15 );

		if ( ! $entries ) {
			return;
		}

		echo '<h3>' . esc_html__( 'Recent activity', 'yeffoprint-core' ) . '</h3>';
		echo '<ul class="yp-rewards-history">';

		foreach ( $entries as $entry ) {
			?>
			<li class="yp-rewards-history__row">
				<span class="yp-rewards-history__order">
					<?php echo esc_html( $entry['label'] ); ?>
					<span class="yp-rewards-history__date"><?php echo esc_html( wp_date( wc_date_format(), $entry['timestamp'] ) ); ?></span>
				</span>
				<span class="yp-rewards-history__amounts">
					<?php if ( $entry['earned'] > 0 ) : ?>
						<span class="yp-rewards-history__earned">+<?php echo esc_html( number_format_i18n( $entry['earned'] ) ); ?></span>
					<?php endif; ?>
					<?php if ( $entry['redeemed'] > 0 ) : ?>
						<span class="yp-rewards-history__redeemed">&minus;<?php echo esc_html( number_format_i18n( $entry['redeemed'] ) ); ?></span>
					<?php endif; ?>
				</span>
			</li>
			<?php
		}

		echo '</ul>';
	}

	public function render_proofs(): void {
		$custom_order_ids = get_posts( [
			'post_type'      => 'yp_custom_order',
			'post_status'    => 'publish',
			'posts_per_page' => -1,
			'orderby'        => 'date',
			'order'          => 'DESC',
			'fields'         => 'ids',
			'meta_query'     => [
				[
					'key'   => YeffoPrint_Custom_Order_Meta::CUSTOMER_ID,
					'value' => get_current_user_id(),
				],
			],
		] );

		if ( ! $custom_order_ids ) {
			echo '<p>' . esc_html__( "You don't have any custom design requests yet.", 'yeffoprint-core' ) . '</p>';
			echo '<p><a class="wp-block-button__link" href="' . esc_url( home_url( '/custom-design/' ) ) . '">' . esc_html__( 'Create a Custom Label', 'yeffoprint-core' ) . '</a></p>';
			return;
		}

		echo '<div class="yp-proofs-list">';
		foreach ( $custom_order_ids as $custom_order_id ) {
			$this->render_custom_order_card( $custom_order_id );
		}
		echo '</div>';
	}

	private function render_custom_order_card( int $custom_order_id ): void {
		$status      = (string) get_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::STATUS, true );
		$brand       = get_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::BRAND_NAME, true );
		$proof_ids   = YeffoPrint_Proof_Meta::get_for_custom_order( $custom_order_id );
		$order_type  = YeffoPrint_Custom_Order_Meta::get_order_type( $custom_order_id );
		$has_canvas  = (string) get_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::CANVAS_DESIGN_JSON, true ) !== '';
		$is_sticker  = 'sticker' === $order_type;
		$thumb_url   = $this->proof_card_thumb_url( $custom_order_id );

		if ( $is_sticker ) {
			$reorder_url   = add_query_arg( 'reorder', $custom_order_id, home_url( '/custom-stickers/' ) );
			$reorder_label = __( 'Reorder & edit stickers', 'yeffoprint-core' );
		} elseif ( $has_canvas ) {
			$reorder_url   = add_query_arg( 'edit_canvas', $custom_order_id, home_url( '/custom-design/' ) );
			$reorder_label = __( 'Reorder & edit in Designer', 'yeffoprint-core' );
		} else {
			$reorder_url   = add_query_arg( 'reorder', $custom_order_id, home_url( '/custom-design/' ) );
			$reorder_label = __( 'Reorder & edit', 'yeffoprint-core' );
		}
		?>
		<div class="yp-proof-card">
			<div class="yp-proof-card__thumb<?php echo $thumb_url ? '' : ' yp-proof-card__thumb--empty'; ?>" aria-hidden="true">
				<?php if ( $thumb_url ) : ?>
					<img src="<?php echo esc_url( $thumb_url ); ?>" alt="" />
				<?php else : ?>
					<svg width="26" height="26" viewBox="0 0 20 20" fill="none" aria-hidden="true" focusable="false">
						<rect x="6" y="2" width="8" height="16" rx="2" stroke="currentColor" stroke-width="1.5" />
						<line x1="8" y1="6.5" x2="12" y2="6.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
						<line x1="8" y1="9.5" x2="12" y2="9.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
					</svg>
				<?php endif; ?>
			</div>
			<div class="yp-proof-card__body">
				<div class="yp-proof-card__header">
					<strong><?php echo esc_html( $brand ?: get_the_title( $custom_order_id ) ); ?></strong>
					<span class="yp-proof-card__status"><?php echo esc_html( YeffoPrint_Custom_Order_Meta::get_status_label( $status ) ?: __( 'Submitted', 'yeffoprint-core' ) ); ?></span>
				</div>
				<p class="yp-proof-card__date"><?php echo esc_html( get_the_date( '', $custom_order_id ) ); ?></p>
				<?php if ( $proof_ids ) : ?>
					<ul class="yp-proof-card__files">
						<?php foreach ( $proof_ids as $proof_id ) :
							$file_id = (int) get_post_meta( $proof_id, YeffoPrint_Proof_Meta::FILE_ID, true );
							$url     = $file_id ? wp_get_attachment_url( $file_id ) : '';
							if ( ! $url ) {
								continue;
							}
							?>
							<li><a href="<?php echo esc_url( $url ); ?>" target="_blank" rel="noopener noreferrer"><?php esc_html_e( 'View proof', 'yeffoprint-core' ); ?> — <?php echo esc_html( get_the_date( '', $proof_id ) ); ?></a></li>
						<?php endforeach; ?>
					</ul>
				<?php else : ?>
					<p class="description"><?php esc_html_e( 'No proof uploaded yet.', 'yeffoprint-core' ); ?></p>
				<?php endif; ?>
				<?php if ( 'awaiting_approval' === $status ) : ?>
					<p class="yp-reorder-cta"><a class="wp-block-button__link is-style-accent" href="<?php echo esc_url( add_query_arg( 'custom_order', $custom_order_id, home_url( '/proof-approval/' ) ) ); ?>"><?php esc_html_e( 'Review & approve this proof', 'yeffoprint-core' ); ?></a></p>
				<?php endif; ?>
				<p class="yp-reorder-cta"><a class="wp-block-button__link" href="<?php echo esc_url( $reorder_url ); ?>"><?php echo esc_html( $reorder_label ); ?></a></p>
			</div>
		</div>
		<?php
	}

	/**
	 * Thumb priority: latest image proof → canvas/print-ready artwork PNG
	 * (Label Designer export in ARTWORK_UPLOADS) → inspiration uploads.
	 * PDF proofs are skipped so the card never shows a broken image icon.
	 */
	private function proof_card_thumb_url( int $custom_order_id ): string {
		$proof_thumb = YeffoPrint_Proof_Meta::get_latest_proof_image_url( $custom_order_id );
		if ( $proof_thumb ) {
			return $proof_thumb;
		}

		$candidate_ids = array_merge(
			array_map( 'absint', (array) get_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::ARTWORK_UPLOADS, true ) ),
			array_map( 'absint', (array) get_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::CANVAS_SOURCE_IMAGE_UPLOADS, true ) ),
			array_map( 'absint', (array) get_post_meta( $custom_order_id, YeffoPrint_Custom_Order_Meta::INSPIRATION_UPLOADS, true ) )
		);

		foreach ( $candidate_ids as $attachment_id ) {
			if ( ! $attachment_id || ! wp_attachment_is_image( $attachment_id ) ) {
				continue;
			}
			$url = (string) wp_get_attachment_image_url( $attachment_id, 'medium' );
			if ( $url ) {
				return $url;
			}
		}

		return '';
	}

	/**
	 * Direct request: "as many people to use this as possible" — a
	 * short one-time code (class-telegram-account-link.php), shown as
	 * both a tappable deep-link button (opens Telegram, taps its own
	 * "Start" button, done — class-telegram-message-handler.php's
	 * `/start link_CODE` handling) and, as a fallback if the bot's
	 * username couldn't be resolved, the equivalent typed `/link CODE`
	 * instructions. Once linked, this tab just shows connected state +
	 * a Disconnect action — no code/link shown any more, since there's
	 * nothing left to do.
	 */
	public function render_telegram(): void {
		if ( ! YeffoPrint_Telegram_Settings::is_enabled() ) {
			echo '<p>' . esc_html__( "Telegram notifications aren't available right now — check back later.", 'yeffoprint-core' ) . '</p>';
			return;
		}

		$user_id = get_current_user_id();

		if ( YeffoPrint_Telegram_Account_Link::is_linked( $user_id ) ) {
			?>
			<p><strong><?php esc_html_e( "You're connected.", 'yeffoprint-core' ); ?></strong> <?php esc_html_e( "We'll message you on Telegram about your orders — proofs ready to review (with a one-tap Approve/Request changes), and when an order ships.", 'yeffoprint-core' ); ?></p>
			<form method="post">
				<?php wp_nonce_field( self::TELEGRAM_NONCE_ACTION, self::TELEGRAM_NONCE_NAME ); ?>
				<button type="submit" name="yp_telegram_disconnect" value="1" class="button-link-delete"><?php esc_html_e( 'Disconnect Telegram', 'yeffoprint-core' ); ?></button>
			</form>
			<?php
			return;
		}

		$code      = YeffoPrint_Telegram_Account_Link::generate_code( $user_id );
		$deep_link = YeffoPrint_Telegram_Account_Link::deep_link_url( $code );
		?>
		<p><?php esc_html_e( "Connect Telegram to get order updates the moment they happen — a proof ready to review (with a one-tap Approve/Request changes), or your order shipping — instead of only by email.", 'yeffoprint-core' ); ?></p>

		<?php if ( $deep_link ) : ?>
			<p><a class="wp-block-button__link" href="<?php echo esc_url( $deep_link ); ?>" target="_blank" rel="noopener noreferrer"><?php esc_html_e( 'Open Telegram & Connect', 'yeffoprint-core' ); ?></a></p>
			<p class="description"><?php esc_html_e( 'Or open our Telegram bot yourself and send:', 'yeffoprint-core' ); ?></p>
		<?php else : ?>
			<p class="description"><?php esc_html_e( 'Open our Telegram bot and send:', 'yeffoprint-core' ); ?></p>
		<?php endif; ?>

		<p><code class="yp-telegram-code">/link <?php echo esc_html( $code ); ?></code></p>
		<p class="description"><?php esc_html_e( 'This code expires in 15 minutes — reload this page for a new one.', 'yeffoprint-core' ); ?></p>
		<?php
	}
}
