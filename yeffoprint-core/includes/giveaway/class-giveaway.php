<?php
/**
 * The YeffoVault giveaway (/giveaway/): one case a week for three weeks,
 * one random draw per case (Jeff picked this layout 2026-12-26).
 *
 * How an entry works:
 *  - The form (POST giveaway/enter) saves the person with the weeks they
 *    asked for as `pending`, and emails a link. Tapping it moves those
 *    weeks to `rounds`, so only confirmed people are ever in a draw. A
 *    week that closed before the tap is dropped.
 *  - One row per person: `email_key` ignores capitals, "+tags" and, for
 *    Gmail, dots. Weeks are a bitmask (week 1 = 1, week 2 = 2, week 3 = 4).
 *  - The form always answers "check your email", so it never tells a
 *    stranger who has entered.
 *
 * After a week closes, staff press Draw in Customers > Giveaway: one
 * confirmed entry is picked with random_int(). Staff see the name before
 * anyone is emailed, and can draw again if the winner doesn't answer. The
 * winner's address and free order: class-giveaway-prize.php.
 * Nobody can win twice, and staff accounts are left out.
 *
 * Legal shape (Oregon ORS 646A.803 and OAR 137-020-0430): the page shows
 * the odds, the sponsor's name and address and how to enter free, and
 * buying something must never change anyone's odds. Keep it that way.
 *
 * Hidden (sends shoppers to the homepage) until opened in Customers >
 * Giveaway; staff can preview each week with ?week=1.
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Giveaway {

	private const NAMESPACE = 'yeffoprint-core/v1';

	public const OPTION       = 'yeffoprint_giveaway';
	public const DRAWS_OPTION = 'yeffoprint_giveaway_draws';
	public const PAGE_SLUG    = 'giveaway';
	public const REPLY_DAYS   = 7;

	private const SEEDED_OPTION     = 'yeffoprint_giveaway_seeded';
	private const REMINDED_OPTION   = 'yeffoprint_giveaway_reminded';
	private const DB_VERSION        = '1.0';
	private const DB_VERSION_OPTION = 'yeffoprint_giveaway_db_version';
	private const CRON_HOOK         = 'yeffoprint_giveaway_daily';
	private const TIMEZONE          = 'America/Los_Angeles';

	private const DEFAULT_ROUNDS = [
		[ 'name' => 'Field', 'text' => 'It has two latches and room for 25 × 3 mL vials.', 'worth' => 35, 'photo' => 0, 'photo2' => 0, 'start' => '2027-01-04', 'end' => '2027-01-10' ],
		[ 'name' => 'Carry', 'text' => 'It has two latches, a carry handle and room for 24 × 3 mL vials.', 'worth' => 34, 'photo' => 0, 'photo2' => 0, 'start' => '2027-01-11', 'end' => '2027-01-17' ],
		[ 'name' => 'Stack', 'text' => 'It snaps shut, locks onto the next one and has room for 24 × 3 mL vials.', 'worth' => 34, 'photo' => 0, 'photo2' => 0, 'start' => '2027-01-18', 'end' => '2027-01-24' ],
	];

	public function __construct() {
		add_action( 'init', [ __CLASS__, 'maybe_install' ] );
		add_action( 'init', [ $this, 'maybe_seed' ], 30 );
		add_action( 'rest_api_init', [ $this, 'register_routes' ] );
		add_action( 'template_redirect', [ $this, 'on_page' ], 5 );
		add_action( self::CRON_HOOK, [ $this, 'remind_to_draw' ] );
	}

	/* ------------------------------------------------------------------
	 * Setup
	 * ---------------------------------------------------------------- */

	public static function table_name(): string {
		global $wpdb;
		return $wpdb->prefix . 'yeffoprint_giveaway_entries';
	}

	public static function maybe_install(): void {
		if ( ! wp_next_scheduled( self::CRON_HOOK ) ) {
			// 9 AM Pacific, the morning after a week closes.
			wp_schedule_event( ( new \DateTimeImmutable( 'tomorrow 09:00', self::timezone() ) )->getTimestamp(), 'daily', self::CRON_HOOK );
		}
		if ( get_option( self::DB_VERSION_OPTION ) === self::DB_VERSION ) {
			return;
		}

		global $wpdb;
		require_once ABSPATH . 'wp-admin/includes/upgrade.php';
		$table           = self::table_name();
		$charset_collate = $wpdb->get_charset_collate();
		dbDelta( "CREATE TABLE {$table} (
			id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
			name VARCHAR(80) NOT NULL,
			email VARCHAR(190) NOT NULL,
			email_key VARCHAR(190) NOT NULL,
			rounds INT UNSIGNED NOT NULL DEFAULT 0,
			pending INT UNSIGNED NOT NULL DEFAULT 0,
			news TINYINT UNSIGNED NOT NULL DEFAULT 0,
			removed TINYINT UNSIGNED NOT NULL DEFAULT 0,
			token_hash VARCHAR(64) NOT NULL DEFAULT '',
			created_at DATETIME NOT NULL,
			PRIMARY KEY  (id),
			UNIQUE KEY email_key (email_key)
		) {$charset_collate};" );
		update_option( self::DB_VERSION_OPTION, self::DB_VERSION );
	}

	/** Once: the page. Shoppers can't see it until the giveaway is opened. */
	public function maybe_seed(): void {
		if ( get_option( self::SEEDED_OPTION ) ) {
			return;
		}
		update_option( self::SEEDED_OPTION, 1 );
		if ( get_page_by_path( self::PAGE_SLUG ) ) {
			return;
		}
		$page_id = wp_insert_post( [
			'post_type'   => 'page',
			'post_status' => 'publish',
			'post_title'  => __( 'YeffoVault Giveaway', 'yeffoprint-core' ),
			'post_name'   => self::PAGE_SLUG,
		], true );
		if ( ! is_wp_error( $page_id ) && $page_id ) {
			update_post_meta( $page_id, '_wp_page_template', 'giveaway' );
		}
	}

	/* ------------------------------------------------------------------
	 * Settings and weeks
	 * ---------------------------------------------------------------- */

	public static function timezone(): \DateTimeZone {
		return new \DateTimeZone( self::TIMEZONE );
	}

	public static function now(): int {
		/** Lets a test site move the clock. */
		return (int) apply_filters( 'yeffoprint_giveaway_now', time() );
	}

	/** Times are timestamps: `opens` is midnight on the first day, `closes` midnight after the last. */
	public static function settings(): array {
		$saved  = get_option( self::OPTION, [] );
		$saved  = is_array( $saved ) ? $saved : [];
		$rounds = [];
		foreach ( self::DEFAULT_ROUNDS as $i => $default ) {
			$round           = array_merge( $default, array_intersect_key( (array) ( $saved['rounds'][ $i ] ?? [] ), $default ) );
			$round['number'] = $i + 1;
			$round['opens']  = ( new \DateTimeImmutable( $round['start'], self::timezone() ) )->getTimestamp();
			$round['closes'] = ( new \DateTimeImmutable( $round['end'] . ' +1 day', self::timezone() ) )->getTimestamp();
			$rounds[]        = $round;
		}
		return [
			'open'   => ! empty( $saved['open'] ),
			'coupon' => (string) ( $saved['coupon'] ?? '' ),
			'rounds' => $rounds,
		];
	}

	/** @return true|\WP_Error */
	public static function save_settings( array $raw ) {
		$now  = self::settings();
		$save = [ 'open' => $now['open'], 'coupon' => $now['coupon'], 'rounds' => [] ];

		if ( array_key_exists( 'coupon', $raw ) ) {
			$save['coupon'] = wc_format_coupon_code( sanitize_text_field( (string) $raw['coupon'] ) );
			if ( '' !== $save['coupon'] && ! wc_get_coupon_id_by_code( $save['coupon'] ) ) {
				return self::error( __( 'That coupon doesn’t exist yet. Make it in Customers › Coupons first.', 'yeffoprint-core' ) );
			}
		}

		foreach ( $now['rounds'] as $i => $round ) {
			$in    = is_array( $raw['rounds'][ $i ] ?? null ) ? $raw['rounds'][ $i ] : [];
			$saved = array_intersect_key( $round, self::DEFAULT_ROUNDS[0] );
			foreach ( [ 'name' => 40, 'text' => 200 ] as $key => $max ) {
				if ( isset( $in[ $key ] ) ) {
					$saved[ $key ] = mb_substr( sanitize_text_field( (string) $in[ $key ] ), 0, $max );
				}
			}
			if ( isset( $in['worth'] ) ) {
				$saved['worth'] = max( 0, (int) round( (float) $in['worth'] ) );
			}
			foreach ( [ 'photo', 'photo2' ] as $key ) {
				if ( isset( $in[ $key ] ) ) {
					$saved[ $key ] = wp_attachment_is_image( (int) $in[ $key ] ) ? (int) $in[ $key ] : 0;
				}
			}
			foreach ( [ 'start', 'end' ] as $key ) {
				if ( isset( $in[ $key ] ) ) {
					$date = \DateTimeImmutable::createFromFormat( '!Y-m-d', (string) $in[ $key ] );
					if ( ! $date || $date->format( 'Y-m-d' ) !== $in[ $key ] ) {
						return self::error( sprintf( /* translators: %d: week number */ __( 'Week %d needs a first and last day.', 'yeffoprint-core' ), $i + 1 ) );
					}
					$saved[ $key ] = $in[ $key ];
				}
			}
			if ( '' === $saved['name'] ) {
				return self::error( sprintf( /* translators: %d: week number */ __( 'Week %d needs a name.', 'yeffoprint-core' ), $i + 1 ) );
			}
			if ( $saved['end'] < $saved['start'] || ( $i && $saved['start'] <= $save['rounds'][ $i - 1 ]['end'] ) ) {
				return self::error( sprintf( /* translators: %d: week number */ __( 'Check the dates for week %d. Each week has to start after the one before it ends.', 'yeffoprint-core' ), $i + 1 ) );
			}
			$save['rounds'][ $i ] = $saved;
		}

		if ( array_key_exists( 'open', $raw ) ) {
			$save['open'] = rest_sanitize_boolean( $raw['open'] );
		}
		if ( $save['open'] && ! $now['open'] ) {
			$missing = self::missing( $save['rounds'] );
			if ( $missing ) {
				return self::error( implode( ' ', $missing ) );
			}
		}

		update_option( self::OPTION, $save, false );
		return true;
	}

	/** What still has to be filled in before the page can open. @return string[] */
	private static function missing( array $rounds ): array {
		$missing = [];
		if ( '' === self::sponsor_address() ) {
			$missing[] = __( 'The rules need your mailing address. Add it in WooCommerce › Settings › General.', 'yeffoprint-core' );
		}
		if ( ! $rounds[0]['photo'] ) {
			$missing[] = __( 'Week 1 needs a photo.', 'yeffoprint-core' );
		}
		foreach ( $rounds as $i => $round ) {
			if ( ! $round['worth'] ) {
				$missing[] = sprintf( /* translators: %d: week number */ __( 'Week %d needs what the case is worth, for the rules.', 'yeffoprint-core' ), $i + 1 );
			}
		}
		return $missing;
	}

	private static function sponsor_address(): string {
		if ( '' === trim( (string) get_option( 'woocommerce_store_address', '' ) ) ) {
			return '';
		}
		$place = wc_get_base_location();
		return implode( ', ', array_filter( [
			trim( (string) get_option( 'woocommerce_store_address', '' ) ),
			trim( (string) get_option( 'woocommerce_store_address_2', '' ) ),
			trim( (string) get_option( 'woocommerce_store_city', '' ) ),
			trim( ( $place['state'] ?? '' ) . ' ' . get_option( 'woocommerce_store_postcode', '' ) ),
		] ) );
	}

	public static function contact_email(): string {
		$email = (string) get_option( YeffoPrint_Admin_Menu::CONTACT_RECIPIENT_EMAIL_OPTION, YeffoPrint_Admin_Menu::CONTACT_RECIPIENT_EMAIL_DEFAULT );
		return is_email( $email ) ? $email : YeffoPrint_Admin_Menu::CONTACT_RECIPIENT_EMAIL_DEFAULT;
	}

	private static function bit( int $number ): int {
		return 1 << ( $number - 1 );
	}

	/** The week taking entries right now, or null. */
	private static function current_round(): ?array {
		$now = self::now();
		foreach ( self::settings()['rounds'] as $round ) {
			if ( $now >= $round['opens'] && $now < $round['closes'] ) {
				return $round;
			}
		}
		return null;
	}

	/** "Sunday, January 10" */
	private static function day( string $date, string $format = 'l, F j' ): string {
		return wp_date( $format, ( new \DateTimeImmutable( $date . ' 12:00', self::timezone() ) )->getTimestamp(), self::timezone() );
	}

	/** "10% off", "$5 off" or "a discount", for the coupon entrants get. */
	private static function coupon_text( string $code ): string {
		if ( '' === $code || ! wc_get_coupon_id_by_code( $code ) ) {
			return '';
		}
		$coupon = new \WC_Coupon( $code );
		$amount = (float) $coupon->get_amount();
		if ( $amount <= 0 ) {
			return __( 'a discount', 'yeffoprint-core' );
		}
		$amount = floor( $amount ) === $amount ? (string) (int) $amount : number_format( $amount, 2 );
		return 'percent' === $coupon->get_discount_type() ? $amount . '% off' : '$' . $amount . ' off';
	}

	/* ------------------------------------------------------------------
	 * The page
	 * ---------------------------------------------------------------- */

	private static function is_page(): bool {
		return is_page() && in_array( get_page_template_slug(), [ 'giveaway', 'giveaway.html' ], true );
	}

	public function on_page(): void {
		if ( ! self::is_page() ) {
			return;
		}
		nocache_headers(); // It changes by the clock.
		if ( YeffoPrint_Giveaway_Prize::on_page() ) {
			return; // A winner can claim after the giveaway has closed.
		}
		if ( ! self::settings()['open'] && ! current_user_can( 'manage_woocommerce' ) ) {
			wp_safe_redirect( home_url( '/' ) );
			exit;
		}
		// phpcs:disable WordPress.Security.NonceVerification.Recommended -- A link from our email; the key is the check.
		if ( isset( $_GET['entry'], $_GET['key'] ) ) {
			$result = self::confirm( absint( $_GET['entry'] ), sanitize_text_field( wp_unslash( $_GET['key'] ) ) );
			wp_safe_redirect( add_query_arg( 'entered', $result, get_permalink() ) );
			exit;
		}
		// phpcs:enable
	}

	/**
	 * Everything the giveaway block prints. Pictures and text of a week
	 * that hasn't started are left out, so they can't be found early.
	 */
	public static function page_data(): array {
		$settings = self::settings();
		$staff    = current_user_can( 'manage_woocommerce' );
		$now      = self::now();
		$preview  = 0;
		// phpcs:ignore WordPress.Security.NonceVerification.Recommended -- Display only.
		if ( $staff && isset( $_GET['week'] ) ) {
			$preview = min( count( $settings['rounds'] ), max( 1, absint( $_GET['week'] ) ) ); // phpcs:ignore WordPress.Security.NonceVerification.Recommended
			$now     = $settings['rounds'][ $preview - 1 ]['opens'];
		}

		$current = null;
		$next    = null;
		$weeks   = [];
		foreach ( $settings['rounds'] as $round ) {
			$state = $now < $round['opens'] ? 'secret' : ( $now < $round['closes'] ? 'now' : 'closed' );
			$shown = [
				'number'    => $round['number'],
				'name'      => $round['name'],
				'worth'     => $round['worth'],
				'state'     => $state,
				'opens_on'  => self::day( $round['start'] ),
				'closes_on' => self::day( $round['end'] ),
				'draw_on'   => self::day( gmdate( 'Y-m-d', strtotime( $round['end'] . ' +1 day' ) ) ),
				'photo'     => 'secret' === $state ? 0 : $round['photo'],
				'photo2'    => 'secret' === $state ? 0 : $round['photo2'],
				'text'      => 'secret' === $state ? '' : $round['text'],
			];
			if ( 'now' === $state ) {
				$current = $shown + [ 'seconds_left' => $preview ? $round['closes'] - $round['opens'] : $round['closes'] - $now ];
			} elseif ( 'secret' === $state && ! $next ) {
				$next = $shown;
			}
			$weeks[] = $shown;
		}
		$last = end( $settings['rounds'] );

		// phpcs:ignore WordPress.Security.NonceVerification.Recommended -- Display only.
		$entered = isset( $_GET['entered'] ) ? sanitize_key( wp_unslash( $_GET['entered'] ) ) : '';
		return [
			'staff_open'  => $settings['open'],
			'is_staff'    => $staff,
			'prize'       => YeffoPrint_Giveaway_Prize::page_data(),
			'preview'     => $preview,
			'current'     => $current,
			'next'        => $next,
			'weeks'       => $weeks,
			'entered'     => in_array( $entered, [ 'yes', 'expired', 'closed' ], true ) ? $entered : '',
			'coupon_text' => self::coupon_text( $settings['coupon'] ),
			'sponsor'     => self::sponsor_address(),
			'contact'     => self::contact_email(),
			'first_day'   => self::day( $settings['rounds'][0]['start'], 'F j, Y' ),
			'last_day'    => self::day( $last['end'], 'F j, Y' ),
			'total_worth' => array_sum( array_column( $settings['rounds'], 'worth' ) ),
			'reply_days'  => self::REPLY_DAYS,
		];
	}

	/* ------------------------------------------------------------------
	 * Entering
	 * ---------------------------------------------------------------- */

	public function register_routes(): void {
		register_rest_route( self::NAMESPACE, '/giveaway/enter', [
			'methods'             => \WP_REST_Server::CREATABLE,
			'callback'            => [ $this, 'enter' ],
			'permission_callback' => [ 'YeffoPrint_Rest_Security', 'guest_or_nonced_write' ],
		] );
	}

	private static function error( string $message, int $status = 400 ): \WP_Error {
		return new \WP_Error( 'yeffoprint_giveaway', $message, [ 'status' => $status ] );
	}

	/** Same inbox, same key: capitals, +tags and Gmail's dots don't make a second person. */
	public static function email_key( string $email ): string {
		[ $name, $domain ] = array_pad( explode( '@', strtolower( trim( $email ) ), 2 ), 2, '' );
		$name = explode( '+', $name )[0];
		if ( in_array( $domain, [ 'gmail.com', 'googlemail.com' ], true ) ) {
			$name   = str_replace( '.', '', $name );
			$domain = 'gmail.com';
		}
		return $name . '@' . $domain;
	}

	/** @return \WP_REST_Response|\WP_Error */
	public function enter( \WP_REST_Request $request ) {
		global $wpdb;

		$sent  = rest_ensure_response( [ 'success' => true ] );
		$name  = mb_substr( sanitize_text_field( (string) $request->get_param( 'name' ) ), 0, 80 );
		$email = sanitize_email( (string) $request->get_param( 'email' ) );

		// Bots get the same answer as people, so they learn nothing.
		$bot = '' !== (string) $request->get_param( 'website' ) ? 'Hidden field filled in'
			: ( YeffoPrint_Spam_Guard::sent_too_fast( $request ) ? 'Sent within 2 seconds of opening'
			: ( YeffoPrint_Spam_Guard::looks_like_junk_name( $name ) ? 'Link or gibberish in the name' : '' ) );
		if ( '' !== $bot ) {
			YeffoPrint_Spam_Guard::record( 'giveaway', $bot, $email );
			return $sent;
		}

		$settings = self::settings();
		$current  = self::current_round();
		if ( ! $settings['open'] || ! $current ) {
			return self::error( __( 'The giveaway isn’t taking entries right now.', 'yeffoprint-core' ), 409 );
		}
		if ( '' === $name ) {
			return self::error( __( 'Please enter your first name.', 'yeffoprint-core' ) );
		}
		if ( ! is_email( $email ) ) {
			return self::error( __( 'Please enter a valid email address.', 'yeffoprint-core' ) );
		}
		if ( ! rest_sanitize_boolean( $request->get_param( 'agree' ) ) ) {
			return self::error( __( 'Please confirm you’re 18 or older, live in the US and agree to the Official Rules.', 'yeffoprint-core' ) );
		}
		$problem = YeffoPrint_Spam_Guard::email_problem( $email );
		if ( '' !== $problem ) {
			YeffoPrint_Spam_Guard::record( 'giveaway', $problem, $email );
			return self::error( __( 'We can’t send email to that address. Please use your everyday email.', 'yeffoprint-core' ) );
		}
		if ( YeffoPrint_Spam_Guard::over_limit( 'giveaway', 10, HOUR_IN_SECONDS ) ) {
			return self::error( __( 'Too many entries from your connection. Please try again in an hour.', 'yeffoprint-core' ), 429 );
		}

		$mask = self::bit( $current['number'] );
		if ( rest_sanitize_boolean( $request->get_param( 'all_weeks' ) ) ) {
			foreach ( $settings['rounds'] as $round ) {
				if ( $round['number'] > $current['number'] ) {
					$mask |= self::bit( $round['number'] );
				}
			}
		}

		$table = self::table_name();
		$key   = self::email_key( $email );
		$row   = $wpdb->get_row( $wpdb->prepare( "SELECT * FROM {$table} WHERE email_key = %s", $key ), ARRAY_A ); // phpcs:ignore WordPress.DB
		if ( $row && $row['removed'] ) {
			return $sent;
		}

		// One email a minute and six a day to any address, whoever is asking.
		$recent = 'yp_giveaway_mail_' . md5( $key );
		$mails  = array_filter( (array) get_transient( $recent ), static fn( $t ) => $t > time() - DAY_IN_SECONDS );
		if ( count( $mails ) >= 6 || ( $mails && max( $mails ) > time() - MINUTE_IN_SECONDS ) ) {
			return $sent;
		}

		$token = wp_generate_password( 32, false );
		$hash  = hash( 'sha256', $token );
		$news  = rest_sanitize_boolean( $request->get_param( 'news' ) ) ? 1 : 0;
		if ( $row ) {
			$id = (int) $row['id'];
			$ok = $wpdb->query( $wpdb->prepare( // phpcs:ignore WordPress.DB
				"UPDATE {$table} SET pending = %d, token_hash = %s, news = %d WHERE id = %d", // phpcs:ignore WordPress.DB.PreparedSQL
				(int) $row['pending'] | $mask,
				$hash,
				max( $news, (int) $row['news'] ),
				$id
			) );
		} else {
			$ok = $wpdb->insert( $table, [ // phpcs:ignore WordPress.DB
				'name'       => $name,
				'email'      => $email,
				'email_key'  => $key,
				'pending'    => $mask,
				'news'       => $news,
				'token_hash' => $hash,
				'created_at' => gmdate( 'Y-m-d H:i:s' ),
			] );
			$id = (int) $wpdb->insert_id;
		}

		if ( false === $ok || ! self::send_confirm( $id, $row ? $row['name'] : $name, $email, $token ) ) {
			return self::error( __( 'We couldn’t send your email just now. Please try again in a few minutes.', 'yeffoprint-core' ), 500 );
		}
		$mails[] = time();
		set_transient( $recent, $mails, DAY_IN_SECONDS );
		return $sent;
	}

	/** @return string yes, closed or expired */
	private static function confirm( int $id, string $token ): string {
		global $wpdb;
		$table = self::table_name();
		$row   = $wpdb->get_row( $wpdb->prepare( "SELECT * FROM {$table} WHERE id = %d", $id ), ARRAY_A ); // phpcs:ignore WordPress.DB
		if ( ! $row || $row['removed'] || '' === $row['token_hash'] || ! hash_equals( $row['token_hash'], hash( 'sha256', $token ) ) ) {
			return 'expired';
		}

		$pending = (int) $row['pending'];
		if ( ! $pending ) {
			return (int) $row['rounds'] ? 'yes' : 'closed'; // Tapped twice.
		}
		$settings = self::settings();
		$still    = 0;
		foreach ( $settings['rounds'] as $round ) {
			if ( self::now() < $round['closes'] ) {
				$still |= self::bit( $round['number'] );
			}
		}
		$add = $settings['open'] ? $pending & $still : 0;
		$wpdb->query( $wpdb->prepare( "UPDATE {$table} SET rounds = rounds | %d, pending = 0 WHERE id = %d", $add, $id ) ); // phpcs:ignore WordPress.DB
		if ( ! $add ) {
			return 'closed';
		}
		if ( ! (int) $row['rounds'] ) {
			self::send_entered( $row, $add, $settings );
		}
		return 'yes';
	}

	/* ------------------------------------------------------------------
	 * Emails
	 * ---------------------------------------------------------------- */

	public static function send( string $to, string $subject, string $heading, string $body ): bool {
		$mailer = WC()->mailer();
		return (bool) $mailer->send(
			$to,
			$subject,
			$mailer->wrap_message( $heading, $body ),
			"Content-Type: text/html\r\nReply-To: YeffoDesign <" . self::contact_email() . ">\r\n"
		);
	}

	public static function p( string $text ): string {
		return '<p>' . esc_html( $text ) . '</p>';
	}

	public static function button( string $label, string $text, string $url, string $sub ): string {
		return '<table class="yp-payment-cta" role="presentation" cellpadding="0" cellspacing="0" width="100%"><tbody><tr><td>' .
			'<span class="yp-payment-cta-label">' . esc_html( $label ) . '</span>' .
			'<a class="yp-payment-cta-button" href="' . esc_url( $url ) . '">' . esc_html( $text ) . '</a>' .
			'<span class="yp-payment-cta-sub">' . esc_html( $sub ) . '</span></td></tr></tbody></table>';
	}

	public static function page_url(): string {
		return home_url( '/' . self::PAGE_SLUG . '/' );
	}

	private static function send_confirm( int $id, string $name, string $email, string $token ): bool {
		$current = self::current_round();
		return self::send(
			$email,
			__( 'Confirm your giveaway entry', 'yeffoprint-core' ),
			__( 'One tap and you’re in', 'yeffoprint-core' ),
			self::p( sprintf( /* translators: %s: first name */ __( 'Hi %s,', 'yeffoprint-core' ), $name ) ) .
			self::p( __( 'Thanks for entering the YeffoVault giveaway. Your entry counts once you tap this button.', 'yeffoprint-core' ) ) .
			self::button(
				__( 'Last step', 'yeffoprint-core' ),
				__( 'Confirm my entry →', 'yeffoprint-core' ),
				add_query_arg( [ 'entry' => $id, 'key' => $token ], self::page_url() ),
				$current ? sprintf( /* translators: %s: day */ __( 'Confirm by %s at 11:59 PM Pacific.', 'yeffoprint-core' ), self::day( $current['end'] ) ) : ''
			) .
			self::p( __( 'If you didn’t enter, you can ignore this email.', 'yeffoprint-core' ) ) .
			self::p( 'Yeffo' )
		);
	}

	/** Sent once, when someone's first entry is confirmed. Carries the coupon, if there is one. */
	private static function send_entered( array $row, int $mask, array $settings ): void {
		$lines = '';
		foreach ( $settings['rounds'] as $round ) {
			if ( $mask & self::bit( $round['number'] ) ) {
				$lines .= '<li>' . esc_html( sprintf(
					/* translators: 1: case name, 2: day */
					__( 'YeffoVault %1$s, entries close %2$s', 'yeffoprint-core' ),
					$round['name'],
					self::day( $round['end'] )
				) ) . '</li>';
			}
		}
		$discount = self::coupon_text( $settings['coupon'] );
		self::send(
			$row['email'],
			__( 'You’re in the YeffoVault giveaway', 'yeffoprint-core' ),
			__( 'You’re in', 'yeffoprint-core' ),
			self::p( sprintf( /* translators: %s: first name */ __( 'Hi %s,', 'yeffoprint-core' ), $row['name'] ) ) .
			self::p( __( 'Your entry is confirmed for:', 'yeffoprint-core' ) ) . '<ul>' . $lines . '</ul>' .
			self::p( sprintf( /* translators: %d: days */ __( 'If your name is drawn, we’ll email you here and you’ll have %d days to reply. Good luck!', 'yeffoprint-core' ), self::REPLY_DAYS ) ) .
			( '' === $discount ? '' : self::button(
				__( 'A thank you for entering', 'yeffoprint-core' ),
				sprintf( /* translators: 1: discount, 2: coupon code */ __( '%1$s with code %2$s', 'yeffoprint-core' ), ucfirst( $discount ), strtoupper( $settings['coupon'] ) ),
				home_url( '/shop-labels/' ),
				__( 'Using it doesn’t change your chances in the giveaway.', 'yeffoprint-core' )
			) ) .
			self::p( 'Yeffo' )
		);
	}

	private static function send_winner( array $draw, array $round, int $emailed_at ): bool {
		return self::send(
			$draw['email'],
			sprintf( /* translators: %s: case name */ __( 'You won the YeffoVault %s!', 'yeffoprint-core' ), $round['name'] ),
			__( 'You won!', 'yeffoprint-core' ),
			self::p( sprintf( /* translators: %s: first name */ __( 'Hi %s,', 'yeffoprint-core' ), $draw['name'] ) ) .
			self::p( sprintf( /* translators: %s: case name */ __( 'Your name was drawn, and the YeffoVault %s is yours. It’s free, and so is shipping.', 'yeffoprint-core' ), $round['name'] ) ) .
			self::p( __( 'Tell us where to send it. It takes about a minute.', 'yeffoprint-core' ) ) .
			self::button(
				__( 'Claim your prize', 'yeffoprint-core' ),
				__( 'Enter my shipping details →', 'yeffoprint-core' ),
				YeffoPrint_Giveaway_Prize::url( $round['number'], $draw ),
				/* translators: %s: day */
				sprintf( __( 'Do this by %s at 11:59 PM Pacific, or we’ll draw another name.', 'yeffoprint-core' ), YeffoPrint_Giveaway_Prize::reply_by( $emailed_at ) )
			) .
			self::p( __( 'You need to be 18 or older and live in the US. If the button doesn’t work, reply to this email with your full name, address and phone number.', 'yeffoprint-core' ) ) .
			self::p( __( 'We’ll never ask you for money or card details to claim it.', 'yeffoprint-core' ) ) .
			self::p( 'Yeffo' )
		);
	}

	/* ------------------------------------------------------------------
	 * Drawing (rest/admin/class-admin-giveaway-controller.php)
	 * ---------------------------------------------------------------- */

	/** @return array<int,array[]> By week number, oldest draw first. */
	public static function draws(): array {
		$draws = get_option( self::DRAWS_OPTION, [] );
		return is_array( $draws ) ? $draws : [];
	}

	/** The week's draw that still stands (not passed over), or null. */
	public static function standing( array $draws, int $number ): ?array {
		$list = $draws[ $number ] ?? [];
		$last = end( $list );
		return $last && 'passed' !== $last['status'] ? $last : null;
	}

	public static function round( int $number ): ?array {
		return self::settings()['rounds'][ $number - 1 ] ?? null;
	}

	/** Confirmed entries that can win this week. */
	private static function eligible( int $number ): array {
		global $wpdb;
		$drawn = [];
		foreach ( self::draws() as $list ) {
			$drawn = array_merge( $drawn, array_column( $list, 'entry' ) );
		}
		$rows = $wpdb->get_results( $wpdb->prepare( 'SELECT id, name, email FROM ' . self::table_name() . ' WHERE removed = 0 AND ( rounds & %d ) > 0', self::bit( $number ) ), ARRAY_A ); // phpcs:ignore WordPress.DB
		return array_values( array_filter( $rows, static function ( array $row ) use ( $drawn ): bool {
			if ( in_array( (int) $row['id'], $drawn, true ) ) {
				return false;
			}
			$user = get_user_by( 'email', $row['email'] );
			return ! $user || ! user_can( $user, 'manage_woocommerce' );
		} ) );
	}

	/** @return true|\WP_Error */
	public static function draw( int $number ) {
		$round = self::round( $number );
		if ( ! $round || self::now() < $round['closes'] ) {
			return self::error( __( 'You can draw once that week has closed.', 'yeffoprint-core' ), 409 );
		}
		$draws            = self::draws();
		$draws[ $number ] = $draws[ $number ] ?? [];
		if ( self::standing( $draws, $number ) ) {
			return self::error( __( 'That week already has a winner.', 'yeffoprint-core' ), 409 );
		}
		$eligible = self::eligible( $number );
		if ( ! $eligible ) {
			return self::error( __( 'There are no confirmed entries left to draw from.', 'yeffoprint-core' ), 409 );
		}
		$pick               = $eligible[ random_int( 0, count( $eligible ) - 1 ) ];
		$draws[ $number ][] = [
			'entry'      => (int) $pick['id'],
			'name'       => $pick['name'],
			'email'      => $pick['email'],
			'from'       => count( $eligible ),
			'status'     => 'drawn',
			'drawn_at'   => time(),
			'emailed_at' => 0,
		];
		update_option( self::DRAWS_OPTION, $draws, false );
		return true;
	}

	/** Email the winner, mark the case claimed, or pass and draw again later. @return true|\WP_Error */
	public static function update_winner( int $number, string $action ) {
		$round = self::round( $number );
		$draws = self::draws();
		if ( ! $round || empty( $draws[ $number ] ) || ! self::standing( $draws, $number ) ) {
			return self::error( __( 'That week has no winner yet.', 'yeffoprint-core' ), 409 );
		}
		$last = array_key_last( $draws[ $number ] );
		$draw = $draws[ $number ][ $last ];

		if ( 'email' === $action ) {
			// Sending it again keeps the first email's last day to reply.
			$emailed_at = (int) $draw['emailed_at'] ?: self::now();
			if ( 'claimed' === $draw['status'] || self::now() >= YeffoPrint_Giveaway_Prize::deadline( $emailed_at ) ) {
				return self::error( __( 'It’s too late to email this winner.', 'yeffoprint-core' ), 409 );
			}
			if ( ! self::send_winner( $draw, $round, $emailed_at ) ) {
				return self::error( __( 'The email didn’t send. Please try again.', 'yeffoprint-core' ), 500 );
			}
			$draw['status']     = 'emailed';
			$draw['emailed_at'] = $emailed_at;
		} elseif ( 'claimed' === $action ) {
			$draw['status'] = 'claimed';
		} elseif ( 'pass' === $action && 'claimed' !== $draw['status'] ) {
			$draw['status'] = 'passed';
		} else {
			return self::error( __( 'That can’t be done now.', 'yeffoprint-core' ), 409 );
		}
		$draws[ $number ][ $last ] = $draw;
		update_option( self::DRAWS_OPTION, $draws, false );
		return true;
	}

	/** The winner sent their address and it's on an order now. */
	public static function mark_claimed( int $number, int $order_id ): void {
		$draws = self::draws();
		$last  = array_key_last( $draws[ $number ] );
		$draws[ $number ][ $last ]['status']   = 'claimed';
		$draws[ $number ][ $last ]['order_id'] = $order_id;
		update_option( self::DRAWS_OPTION, $draws, false );
	}

	/** One push per week, the morning after it closes, if nobody has been drawn. */
	public function remind_to_draw(): void {
		if ( ! self::settings()['open'] ) {
			return;
		}
		$done  = (array) get_option( self::REMINDED_OPTION, [] );
		$draws = self::draws();
		foreach ( self::settings()['rounds'] as $round ) {
			if ( self::now() < $round['closes'] || ! empty( $draws[ $round['number'] ] ) || in_array( $round['end'], $done, true ) ) {
				continue;
			}
			$done[] = $round['end'];
			YeffoPrint_Admin_Push::send_to_admins( [
				'title' => sprintf( /* translators: %s: case name */ __( 'Draw the YeffoVault %s winner', 'yeffoprint-core' ), $round['name'] ),
				'body'  => __( 'Entries have closed. Open Customers › Giveaway to pick a name.', 'yeffoprint-core' ),
				'url'   => admin_url( 'admin.php?page=' . YeffoPrint_Admin_Push::APP_SLUG ) . '#/giveaway',
				'tag'   => 'giveaway-' . $round['number'],
			] );
		}
		update_option( self::REMINDED_OPTION, $done, false );
	}

	/* ------------------------------------------------------------------
	 * Dashboard
	 * ---------------------------------------------------------------- */

	public static function admin_payload(): array {
		global $wpdb;
		$table    = self::table_name();
		$settings = self::settings();
		$draws    = self::draws();
		$now      = self::now();

		foreach ( $settings['rounds'] as &$round ) {
			$n                  = $round['number'];
			foreach ( [ 'photo', 'photo2' ] as $key ) {
				$round[ $key . '_url' ] = $round[ $key ] ? (string) wp_get_attachment_image_url( $round[ $key ], 'medium_large' ) : '';
			}
			$round['state']     = $now < $round['opens'] ? 'upcoming' : ( $now < $round['closes'] ? 'open' : 'closed' );
			$round['closes_on'] = self::day( $round['end'] );
			$round['entries']   = (int) $wpdb->get_var( $wpdb->prepare( "SELECT COUNT(*) FROM {$table} WHERE removed = 0 AND ( rounds & %d ) > 0", self::bit( $n ) ) ); // phpcs:ignore WordPress.DB
			$round['draws']     = array_map( static fn( array $d ): array => $d + YeffoPrint_Giveaway_Prize::admin_data( $n, $d ), $draws[ $n ] ?? [] );
		}
		unset( $round );

		$rows = $wpdb->get_results( "SELECT id, name, email, rounds, pending, news, removed, created_at FROM {$table} ORDER BY id DESC LIMIT 100", ARRAY_A ); // phpcs:ignore WordPress.DB
		return [
			'open'        => $settings['open'],
			'coupon'      => $settings['coupon'],
			'coupon_text' => self::coupon_text( $settings['coupon'] ),
			'rounds'      => $settings['rounds'],
			'missing'     => self::missing( $settings['rounds'] ),
			'page_url'    => self::page_url(),
			'counts'      => [
				'confirmed' => (int) $wpdb->get_var( "SELECT COUNT(*) FROM {$table} WHERE removed = 0 AND rounds > 0" ), // phpcs:ignore WordPress.DB
				'waiting'   => (int) $wpdb->get_var( "SELECT COUNT(*) FROM {$table} WHERE removed = 0 AND rounds = 0" ), // phpcs:ignore WordPress.DB
				'news'      => (int) $wpdb->get_var( "SELECT COUNT(*) FROM {$table} WHERE removed = 0 AND rounds > 0 AND news = 1" ), // phpcs:ignore WordPress.DB
			],
			'entries'     => array_map( [ __CLASS__, 'entry_to_array' ], $rows ),
		];
	}

	private static function entry_to_array( array $row ): array {
		$weeks = [];
		foreach ( self::DEFAULT_ROUNDS as $i => $unused ) {
			if ( (int) $row['rounds'] & self::bit( $i + 1 ) ) {
				$weeks[] = $i + 1;
			}
		}
		return [
			'id'      => (int) $row['id'],
			'name'    => $row['name'],
			'email'   => $row['email'],
			'weeks'   => $weeks,
			'news'    => (bool) $row['news'],
			'removed' => (bool) $row['removed'],
			'at'      => gmdate( 'c', strtotime( $row['created_at'] . ' UTC' ) ),
		];
	}

	/** Every confirmed entry, for the spreadsheet. */
	public static function export(): array {
		global $wpdb;
		$rows = $wpdb->get_results( 'SELECT id, name, email, rounds, pending, news, removed, created_at FROM ' . self::table_name() . ' WHERE removed = 0 AND rounds > 0 ORDER BY id', ARRAY_A ); // phpcs:ignore WordPress.DB
		return array_map( [ __CLASS__, 'entry_to_array' ], $rows );
	}

	/** Removed people stay out of every draw and can't enter again. */
	public static function set_removed( int $id, bool $removed ): void {
		global $wpdb;
		$wpdb->update( self::table_name(), [ 'removed' => $removed ? 1 : 0 ], [ 'id' => $id ] ); // phpcs:ignore WordPress.DB
	}

	/** Deletes everyone's details and the draws, once it's over. @return true|\WP_Error */
	public static function clear() {
		global $wpdb;
		if ( self::settings()['open'] ) {
			return self::error( __( 'Close the giveaway first.', 'yeffoprint-core' ), 409 );
		}
		$wpdb->query( 'DELETE FROM ' . self::table_name() ); // phpcs:ignore WordPress.DB
		delete_option( self::DRAWS_OPTION );
		delete_option( self::REMINDED_OPTION );
		return true;
	}
}
