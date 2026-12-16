<?php
defined( 'ABSPATH' ) || exit;
require_once __DIR__ . '/class-restock-history.php';
require_once __DIR__ . '/class-restock-report.php';

final class YeffoPrint_Restock {
	const META = '_yp_restock_v1';
	private array $cache = [];

	public function __construct() {
		add_action( 'woocommerce_account_dashboard', [ $this, 'panel' ] );
		add_action( 'woocommerce_order_item_meta_end', [ $this, 'item_link' ], 20, 3 );
		add_action( 'template_redirect', [ $this, 'save' ] );
		add_filter( 'render_block_core/group', [ $this, 'home' ], 10, 2 );
		add_action( 'wp_enqueue_scripts', [ $this, 'assets' ], 99 );
		add_action( 'init', [ $this, 'schedule' ] );
		add_action( 'yp_restock_daily', [ $this, 'sweep' ] );
		add_action( 'yp_restock_continue', [ $this, 'sweep' ] );
		add_action( 'rest_api_init', [ YeffoPrint_Restock_Report::class, 'register' ] );
	}

	public static function url( string $key = '' ): string {
		return wc_get_page_permalink( 'myaccount' ) . '#yr-' . ( $key ?: 'reminders' );
	}

	public static function chat( int $uid ): int {
		$id = YeffoPrint_Telegram_Account_Link::get_chat_id( $uid );
		return $id > 0 && YeffoPrint_Telegram_Settings::is_enabled() && YeffoPrint_Telegram_Settings::get_bot_token()
			&& YeffoPrint_Telegram_Account_Link::get_user_id_for_chat( $id ) === $uid ? $id : 0;
	}

	public static function plans( int $uid ): array {
		$prefs = get_user_meta( $uid, self::META, true ) ?: [];
		$result = [];
		foreach ( YeffoPrint_Restock_History::groups( $uid ) as $key => $d ) {
			$p = $prefs[ $key ] ?? [];
			$manual = ! empty( $p['weekly'] );
			$days = $manual ? (int) ceil( 7 * $d['qty'] / $p['weekly'] ) : $d['interval'];
			$target = ( $manual ? $d['delivered'] : $d['time'] ) + $days * DAY_IN_SECONDS;
			$same = ( $p['order'] ?? 0 ) === $d['order'];
			$lead = $p['lead'] ?? 7;
			if ( ! $lead ) {
				$production = YeffoPrint_Production_Time::days_for( false, $d['holo'] );
				$lead = 3 + (int) current_datetime()->setTime( 0, 0 )->diff( YeffoPrint_Production_Time::add_business_days( $production ) )->days;
			}
			$lead = max( 0, $lead - ( $p['later'] ?? 0 ) );
			$due = max( $d['delivered'], $target - $lead * DAY_IN_SECONDS );
			if ( $same && ! empty( $p['snooze'] ) ) {
				$due = $p['snooze'];
			}
			$sent = $same && ! empty( $p['sent'] );
			$skip = $same && ! empty( $p['skip'] );
			$off = 'off' === ( $p['channel'] ?? '' );
			$active = $days && ! $d['pending'] && ! $off && ! $skip && $target >= time() - 30 * DAY_IN_SECONDS;
			$result[ $key ] = $d + compact( 'p', 'days', 'target', 'due', 'sent', 'active', 'off', 'skip', 'manual', 'lead' );
		}
		return $result;
	}

	private function current(): array {
		$uid = get_current_user_id();
		return $this->cache[ $uid ] ??= self::plans( $uid );
	}

	public function save(): void {
		if ( ! isset( $_POST['yr_action'] ) || ! is_user_logged_in() || ! is_account_page() ) {
			return;
		}
		$uid = get_current_user_id();
		$key = sanitize_key( $_POST['yr_key'] ?? '' );
		check_admin_referer( 'yr_' . $key, 'yr_nonce_' . $key );
		$all = get_user_meta( $uid, self::META, true ) ?: [];
		$p = $all[ $key ] ?? [];
		$d = $this->current()[ $key ] ?? null;
		$action = $_POST['yr_action'];
		if ( 'off' === $action && ( $d || $p ) ) {
			$p = [ 'channel' => 'off', 'events' => $p['events'] ?? [] ];
		} elseif ( ! $d || (int) ( $_POST['yr_order'] ?? 0 ) !== $d['order'] ) {
			wp_die( 'Your order history changed. Refresh your account.' );
		} elseif ( 'save' === $action ) {
			$weekly = (int) ( $_POST['weekly'] ?? 0 );
			$lead = (int) ( $_POST['lead'] ?? -1 );
			$channel = $_POST['channel'] ?? '';
			if ( $weekly < 0 || $weekly > 100000 || ( ! $weekly && ! $d['interval'] ) ||
				! in_array( $lead, [ 0, 3, 7, 14, 21 ], true ) ||
				! in_array( $channel, [ 'account', 'email', 'telegram' ], true ) ||
				( 'telegram' === $channel && ! self::chat( $uid ) ) ) {
				wp_die( 'Choose a valid schedule and available reminder channel.' );
			}
			$p = compact( 'weekly', 'lead', 'channel' ) + [
				'events' => $p['events'] ?? [], 'order' => $d['order'], 'consent' => time(),
				'sent' => $d['sent'], 'chat' => 'telegram' === $channel ? self::chat( $uid ) : 0,
			];
		} elseif ( 'skip' === $action || 'snooze' === $action ) {
			$p['order'] = $d['order'];
			$p['channel'] ??= 'account';
			$p['skip'] = 'skip' === $action;
			if ( ! $p['skip'] ) {
				$p['snooze'] = max( time(), $d['due'] ) + WEEK_IN_SECONDS;
				$p['later'] = min( 14, 3 + ( $p['later'] ?? 0 ) );
				$p['sent'] = false;
				$p['ignored'] = 0;
			}
		} else {
			wp_die( 'Unknown reminder action.' );
		}
		if ( $d ) {
			$p['order_time'] = $d['time'];
		}
		$all[ $key ] = $p;
		update_user_meta( $uid, self::META, $all );
		wc_add_notice( 'Restock preferences updated.', 'success' );
		wp_safe_redirect( self::url( $key ) );
		exit;
	}

	public function item_link( $id, $item, $order ): void {
		if ( ! function_exists( 'is_account_page' ) || ! is_account_page() || ! is_wc_endpoint_url( 'view-order' ) || ! $order->has_status( 'completed' ) ||
			! is_user_logged_in() || get_current_user_id() !== (int) $order->get_customer_id() ) {
			return;
		}
		$d = YeffoPrint_Restock_History::design( $item, get_current_user_id() );
		if ( $d && isset( $this->current()[ $d['key'] ] ) ) {
			echo '<a href="' . esc_url( self::url( $d['key'] ) ) . '">Remind me to reorder</a>';
		}
	}

	public function panel(): void {
		if ( ! is_user_logged_in() ) {
			return;
		}
		$plans = $this->current();
		$prefs = (array) get_user_meta( get_current_user_id(), self::META, true );
		$chat = self::chat( get_current_user_id() );
		require __DIR__ . '/restock-panel.php';
	}

	private function due(): bool {
		foreach ( $this->current() as $d ) {
			if ( $d['active'] && $d['due'] <= time() ) {
				return true;
			}
		}
		return false;
	}

	public function home( $html, $block ) {
		if ( function_exists( 'wc_get_orders' ) && 'yp-home-main' === ( $block['attrs']['className'] ?? '' ) && is_front_page() && is_user_logged_in() && $this->due() ) {
			return '<aside class="yr-banner">Ready for a restock? <a href="' . esc_url( self::url() ) . '">Review your labels →</a></aside>' . $html;
		}
		return $html;
	}

	public function assets(): void {
		if ( ! function_exists( 'wc_get_orders' ) || ! is_user_logged_in() || ! ( is_account_page() || is_front_page() ) ) {
			return;
		}
		foreach ( [ 'css', 'js' ] as $ext ) {
			$path = 'assets/frontend/restock.' . $ext;
			$url = YEFFOPRINT_CORE_URL . $path;
			$ver = yeffoprint_core_asset_version( $path );
			if ( 'css' === $ext ) {
				wp_enqueue_style( 'yp-restock', $url, [], $ver );
			} else {
				wp_enqueue_script( 'yp-restock', $url, [], $ver, true );
			}
		}
		if ( wp_script_is( 'yeffoprint-web-chat-widget', 'enqueued' ) && $this->due() ) {
			wp_localize_script( 'yeffoprint-web-chat-widget', 'ypRestock', [ 'url' => self::url() ] );
		}
	}

	public function schedule(): void {
		if ( function_exists( 'wc_get_orders' ) && ! wp_next_scheduled( 'yp_restock_daily' ) ) {
			wp_schedule_event( time() + HOUR_IN_SECONDS, 'daily', 'yp_restock_daily' );
		}
	}

	public function sweep( int $offset = 0 ): void {
		$ids = get_users( [
			'fields' => 'ID', 'orderby' => 'ID', 'order' => 'ASC', 'number' => 10, 'offset' => $offset,
			'meta_key' => self::META,
		] );
		foreach ( $ids as $uid ) {
			$this->notify( (int) $uid );
		}
		if ( 10 === count( $ids ) ) {
			wp_schedule_single_event( time() + 60, 'yp_restock_continue', [ $offset + 10 ] );
		}
	}

	public function notify( int $uid ): void {
		// Local and staging runs never use an external transport.
		if ( ! function_exists( 'wc_get_orders' ) || 'production' !== wp_get_environment_type() || ! $uid ) {
			return;
		}
		$user = get_userdata( $uid );
		if ( ! $user || (int) get_user_meta( $uid, '_yp_restock_last', true ) > time() - DAY_IN_SECONDS ) {
			return;
		}
		foreach ( self::plans( $uid ) as $key => $d ) {
			$p = $d['p'];
			$channel = $p['channel'] ?? '';
			if ( ! $d['active'] || $d['due'] > time() || empty( $p['consent'] ) ||
				! in_array( $channel, [ 'email', 'telegram' ], true ) ) {
				continue;
			}
			$events = $p['events'] ?? [];
			$last = end( $events );
			if ( ( $p['order_time'] ?? 0 ) > $d['time'] ) {
				continue; // A refund or deleted order must not reactivate an older cycle.
			}
			if ( $d['sent'] && ( ( $p['ignored'] ?? 0 ) >= 2 || ! $last || $last + 14 * DAY_IN_SECONDS > time() ) ) {
				continue;
			}
			$chat = 'telegram' === $channel ? self::chat( $uid ) : 0;
			if ( 'telegram' === $channel && ( ! $chat || $chat !== ( $p['chat'] ?? 0 ) ) ) {
				continue;
			}
			// Atomic daily claim, including across overlapping cron workers.
			$lock = 'yp_restock_claim_' . $uid;
			$claim = get_option( $lock );
			if ( $claim && (int) $claim < time() - HOUR_IN_SECONDS ) {
				delete_option( $lock );
			}
			if ( ! add_option( $lock, time(), '', false ) ) {
				return;
			}
			try {
				$all = get_user_meta( $uid, self::META, true );
				if ( ( $all[ $key ] ?? null ) !== $p || (int) get_user_meta( $uid, '_yp_restock_last', true ) > time() - DAY_IN_SECONDS ) {
					return;
				}
				$url = self::url( $key );
				$message = self::message( $d );
				if ( $chat ) {
					$client = new YeffoPrint_Telegram_Client( YeffoPrint_Telegram_Settings::get_bot_token() );
					$ok = $client->send_message( $chat, $message, [ [ [ 'text' => 'Review, snooze or turn off', 'url' => $url ] ] ] );
				} else {
					$ok = wp_mail( $user->user_email, 'YeffoDesign · Time to restock?', $message . "\n\nReview, snooze or turn off this reminder in My Account\n" . $url );
				}
				if ( $ok ) {
					update_user_meta( $uid, '_yp_restock_last', time() );
					$p['ignored'] = $d['sent'] ? 2 : 1;
					$p['sent'] = true;
					$p['order_time'] = $d['time'];
					$p['order'] = $d['order'];
					$events[] = time();
					$p['events'] = array_slice( $events, -30 );
					$updated = $all;
					$updated[ $key ] = $p;
					update_user_meta( $uid, self::META, $updated, $all );
				}
			} finally {
				delete_option( $lock );
			}
			return;
		}
	}

	public static function message( array $d ): string {
		$reason = $d['manual'] ? 'Based on your weekly usage, you may be running low.' :
			'Your recent orders suggest you restock about every ' . $d['days'] . ' days.';
		return 'Hi from YeffoBot! ' . $reason . ' Is it time to reorder your labels from order #' . $d['number'] . '?';
	}
}
