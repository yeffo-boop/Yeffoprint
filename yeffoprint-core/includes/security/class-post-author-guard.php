<?php
/**
 * Keeps customer accounts from becoming the author of store content.
 *
 * Why this exists (2026-12-16): wp_insert_post() and WooCommerce's
 * $product->save() fill post_author with get_current_user_id() when the
 * caller doesn't pass one. Several setup routines create pages, sizes,
 * materials and the anchor products the first time they're needed, on
 * an ordinary request (init seeding, first custom order). When the
 * visitor on that request was a signed-in customer, the customer became
 * the author. That showed them as the author of site pages, and worse:
 * WordPress emails a post's author every time a comment on it is
 * approved ("New comment on your post"), including the commenter's
 * name, email address and IP address. The "Custom Order Labels"
 * product carries customer reviews, so the customer who owned it got
 * other customers' review details each time a review was approved.
 *
 * Three layers:
 *   1. wp_insert_post_data: any post type that isn't customer-owned by
 *      design is given the site owner as author when the author would be
 *      a non-staff account. Covers inserts, updates and revisions, from
 *      any code path (ours, WooCommerce, other plugins).
 *   2. Comment notifications never go to a non-staff post author, and
 *      moderation emails never go to a non-staff address, even if a
 *      record slips past layer 1 (e.g. older data, direct SQL).
 *   3. A one-time repair that reassigns existing records to the owner.
 *
 * Customer-owned post types (saved designs, QR short links, their
 * uploads, custom order shells, etc.) are left alone because ownership
 * of those is post_author by design. Extend the list with the
 * yeffoprint_customer_owned_post_types filter.
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Post_Author_Guard {

	/** Bump to run the repair again (e.g. after adding a post type to the guard). */
	private const REPAIR_VERSION = 1;
	private const REPAIR_OPTION  = 'yeffoprint_post_author_repair';
	private const REPAIR_LOG     = 'yeffoprint_post_author_repair_log';

	/** Post types where a customer may legitimately be post_author. */
	private const CUSTOMER_OWNED = [
		'attachment',          // Customer uploads: art, logos, COAs, review photos, profile photos.
		'user_request',        // WordPress privacy export/erase requests.
		'oembed_cache',
		'customize_changeset',
		'wc_push_token',
		'shop_order',
		'shop_order_refund',
		'shop_order_placehold',
		'yp_saved_design',     // Owner is post_author (saved-design controller, guest saved design).
		'yp_short_link',       // Owner is post_author (QR links, COA links, My Account › QR Links).
		'yp_custom_order',
		'yp_message',
		'yp_email_order',
		'yp_maintenance_sub',
	];

	/** @var int|null */
	private static $owner_id = null;

	/** @var array<int,bool> */
	private static $staff_cache = [];

	public function __construct() {
		add_filter( 'wp_insert_post_data', [ $this, 'guard_author' ], 999, 2 );
		add_filter( 'notify_post_author', [ $this, 'maybe_block_author_notice' ], 999, 2 );
		add_filter( 'comment_notification_recipients', [ $this, 'staff_recipients_only' ], 999 );
		add_filter( 'comment_moderation_recipients', [ $this, 'staff_recipients_only' ], 999 );
		add_action( 'init', [ $this, 'maybe_repair' ], 99 );
	}

	public static function customer_owned_types(): array {
		return (array) apply_filters( 'yeffoprint_customer_owned_post_types', self::CUSTOMER_OWNED );
	}

	public static function is_staff( int $user_id ): bool {
		if ( $user_id <= 0 ) {
			return false;
		}
		if ( ! isset( self::$staff_cache[ $user_id ] ) ) {
			self::$staff_cache[ $user_id ] = user_can( $user_id, 'edit_others_posts' ) || user_can( $user_id, 'manage_woocommerce' );
		}
		return self::$staff_cache[ $user_id ];
	}

	/**
	 * The account store content belongs to: the administrator with the
	 * site's admin email, else the lowest-ID administrator.
	 */
	public static function owner_id(): int {
		if ( null !== self::$owner_id ) {
			return self::$owner_id;
		}
		$owner = 0;
		$by_email = get_user_by( 'email', (string) get_option( 'admin_email' ) );
		if ( $by_email && user_can( $by_email, 'manage_options' ) ) {
			$owner = (int) $by_email->ID;
		}
		if ( ! $owner ) {
			$admins = get_users( [
				'role'    => 'administrator',
				'orderby' => 'ID',
				'order'   => 'ASC',
				'number'  => 1,
				'fields'  => 'ID',
			] );
			$owner = $admins ? (int) $admins[0] : 0;
		}
		self::$owner_id = (int) apply_filters( 'yeffoprint_content_owner_id', $owner );
		return self::$owner_id;
	}

	/**
	 * @param array $data    Slashed post data about to be written.
	 * @param array $postarr Raw arguments.
	 */
	public function guard_author( $data, $postarr ) {
		if ( ! is_array( $data ) ) {
			return $data;
		}
		$type = (string) ( $data['post_type'] ?? '' );
		if ( '' === $type || in_array( $type, self::customer_owned_types(), true ) ) {
			return $data;
		}
		$author = (int) ( $data['post_author'] ?? 0 );
		if ( $author <= 0 || self::is_staff( $author ) ) {
			return $data;
		}
		$owner = self::owner_id();
		$data['post_author'] = $owner > 0 ? $owner : 0;
		return $data;
	}

	/** Never send "New comment on your post" to a customer who somehow owns the post. */
	public function maybe_block_author_notice( $maybe_notify, $comment_id ) {
		if ( ! $maybe_notify ) {
			return $maybe_notify;
		}
		$comment = get_comment( $comment_id );
		$post    = $comment ? get_post( (int) $comment->comment_post_ID ) : null;
		if ( ! $post ) {
			return $maybe_notify;
		}
		return self::is_staff( (int) $post->post_author ) ? $maybe_notify : false;
	}

	/**
	 * Drops any address that belongs to a non-staff account. Addresses
	 * with no account (the site admin email set to a plain inbox) stay.
	 *
	 * @param string[] $emails
	 * @return string[]
	 */
	public function staff_recipients_only( $emails ) {
		if ( ! is_array( $emails ) ) {
			return $emails;
		}
		$keep = [];
		foreach ( $emails as $email ) {
			$user = get_user_by( 'email', (string) $email );
			if ( $user && ! self::is_staff( (int) $user->ID ) ) {
				continue;
			}
			$keep[] = $email;
		}
		return $keep;
	}

	/** One-time: reassign existing store records owned by customers to the site owner. */
	public function maybe_repair(): void {
		if ( (int) get_option( self::REPAIR_OPTION ) >= self::REPAIR_VERSION ) {
			return;
		}
		if ( get_transient( 'yeffoprint_post_author_repairing' ) ) {
			return;
		}
		set_transient( 'yeffoprint_post_author_repairing', 1, 5 * MINUTE_IN_SECONDS );

		$owner = self::owner_id();
		if ( $owner > 0 ) {
			self::repair( $owner );
		}

		update_option( self::REPAIR_OPTION, self::REPAIR_VERSION, false );
		delete_transient( 'yeffoprint_post_author_repairing' );
	}

	/** @return array<int,int> post ID => previous author ID */
	public static function repair( int $owner ): array {
		global $wpdb;

		$staff = get_users( [
			'capability__in' => [ 'edit_others_posts', 'manage_woocommerce' ],
			'fields'         => 'ID',
		] );
		$staff   = array_map( 'intval', (array) $staff );
		$staff[] = 0;
		$staff[] = $owner;
		$staff   = array_values( array_unique( $staff ) );
		$exempt  = self::customer_owned_types();

		$staff_in  = implode( ',', array_fill( 0, count( $staff ), '%d' ) );
		$exempt_in = implode( ',', array_fill( 0, count( $exempt ), '%s' ) );

		// phpcs:ignore WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQLPlaceholders.UnfinishedPrepare
		$rows = $wpdb->get_results( $wpdb->prepare(
			"SELECT ID, post_author, post_type FROM {$wpdb->posts} WHERE post_author NOT IN ($staff_in) AND post_type NOT IN ($exempt_in)", // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
			array_merge( $staff, $exempt )
		) );

		$changed = [];
		foreach ( (array) $rows as $row ) {
			$id = (int) $row->ID;
			// phpcs:ignore WordPress.DB.DirectDatabaseQuery
			$wpdb->update( $wpdb->posts, [ 'post_author' => $owner ], [ 'ID' => $id ], [ '%d' ], [ '%d' ] );
			clean_post_cache( $id );
			$changed[ $id ] = (int) $row->post_author;
		}

		if ( $changed ) {
			$log   = (array) get_option( self::REPAIR_LOG, [] );
			$log[] = [
				'at'      => gmdate( 'c' ),
				'owner'   => $owner,
				'changed' => $changed,
			];
			update_option( self::REPAIR_LOG, $log, false );
		}

		return $changed;
	}
}
