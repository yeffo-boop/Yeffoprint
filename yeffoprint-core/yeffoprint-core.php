<?php
/**
 * Plugin Name: YeffoPrint Core
 * Plugin URI: https://yeffoprint.com
 * Description: Business logic for YeffoPrint — templates, customization schemas, batches/variants, pricing, materials, sizes, custom orders, and proofs. Presentation lives in the yeffoprint theme; this plugin must work under any theme.
 * Version: 0.9.118
 * Requires at least: 6.4
 * Requires PHP: 8.0
 * Author: YeffoPrint
 * Author URI: https://yeffoprint.com
 * License: GPL v2 or later
 * License URI: https://www.gnu.org/licenses/gpl-2.0.html
 * Text Domain: yeffoprint-core
 * Requires Plugins: woocommerce
 */

defined( 'ABSPATH' ) || exit;

// The WordPress plugin header is the single release version.
define( 'YEFFOPRINT_CORE_VERSION', get_file_data( __FILE__, [ 'version' => 'Version' ] )['version'] );
define( 'YEFFOPRINT_CORE_PATH', plugin_dir_path( __FILE__ ) );
define( 'YEFFOPRINT_CORE_URL', plugin_dir_url( __FILE__ ) );

require_once YEFFOPRINT_CORE_PATH . 'includes/class-yeffoprint-core.php';

YeffoPrint_Core::instance();

/**
 * A content hash of the asset file, not YEFFOPRINT_CORE_VERSION — same
 * reasoning as the theme's yeffoprint_asset_version() (functions.php):
 * a manually-maintained version constant risks every admin CSS/JS
 * change being served stale from cache until someone remembers to
 * bump it, and a content hash has no such dependency — it changes if
 * and only if the file's actual bytes did.
 */
function yeffoprint_core_asset_version( string $relative_path ) {
	$path = YEFFOPRINT_CORE_PATH . $relative_path;
	if ( ! file_exists( $path ) ) {
		return YEFFOPRINT_CORE_VERSION;
	}

	$hash = md5_file( $path );
	return $hash ? substr( $hash, 0, 12 ) : YEFFOPRINT_CORE_VERSION;
}

/**
 * The Template CPT's archive/rewrite slug (Phase 3) and the My Account
 * endpoints (Phase 9) both need a rewrite flush to start working.
 * Activation runs before 'init' has registered them in this request,
 * so this just flags it — YeffoPrint_Core flushes on the next 'init'
 * once everything is actually registered. See class-yeffoprint-core.php.
 *
 * This only covers an actual WP activation. A version bump (also
 * checked in class-yeffoprint-core.php) covers every other real-world
 * update path — uploading changed files over FTP/a hosting file
 * manager, syncing from git, etc. — which never fires this hook at all.
 */
register_activation_hook( __FILE__, function () {
	update_option( 'yeffoprint_core_flush_rewrite_rules', 1 );
} );

/**
 * Only a real WP deactivation fires this (same caveat as the activation
 * hook above) — the proof-reminder cron event otherwise just keeps
 * firing hourly with nothing listening once the plugin's files are
 * gone. YeffoPrint_Proof_Reminder_Scheduler::ensure_scheduled() (hooked
 * on 'init') re-adds it the moment the plugin's active again, so this
 * only ever needs to stop it, never restart it.
 */
register_deactivation_hook( __FILE__, function () {
	wp_unschedule_hook( 'yp_restock_daily' );
	wp_unschedule_hook( 'yp_restock_continue' );
	wp_unschedule_hook( 'yeffoprint_filament_hourly' );
	require_once YEFFOPRINT_CORE_PATH . 'includes/custom-orders/class-proof-reminder-scheduler.php';
	YeffoPrint_Proof_Reminder_Scheduler::unschedule();

	// Same reasoning as the proof-reminder sweep above — otherwise the
	// delivery-tracking cron event just keeps firing hourly with nothing
	// listening once the plugin's files are gone.
	require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-order-delivery-status.php';
	YeffoPrint_Order_Delivery_Status::unschedule();

	// Same reasoning again — the unanswered-questions digest's own cron
	// event otherwise just keeps firing weekly with nothing listening.
	require_once YEFFOPRINT_CORE_PATH . 'includes/telegram/class-telegram-unanswered-digest.php';
	YeffoPrint_Telegram_Unanswered_Digest::unschedule();

	// Same reasoning again — the go-live credential purge sweep otherwise
	// just keeps firing hourly with nothing listening.
	require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-web-design-credential-purge.php';
	YeffoPrint_Web_Design_Credential_Purge::unschedule();

	// Same reasoning again — the express-order Telegram alert sweep.
	require_once YEFFOPRINT_CORE_PATH . 'includes/telegram/class-telegram-express-alerts.php';
	YeffoPrint_Telegram_Express_Alerts::unschedule();

	// Same reasoning again — the abandoned cart reminder sweep.
	require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-abandoned-carts.php';
	YeffoPrint_Abandoned_Carts::unschedule();

	// Same reasoning again — the review request email sweep.
	require_once YEFFOPRINT_CORE_PATH . 'includes/reviews/class-review-request.php';
	YeffoPrint_Review_Request::unschedule();

	// Same reasoning again — the unpaid Venmo/Zelle payment reminder sweep.
	require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-payment-reminder.php';
	YeffoPrint_Payment_Reminder::unschedule();

	// Same reasoning again — the promised ship date push alerts.
	require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-production-time.php';
	YeffoPrint_Production_Time::unschedule();
} );
