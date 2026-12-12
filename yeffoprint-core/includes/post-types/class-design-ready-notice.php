<?php
/**
 * "Your design is ready" email (Jeff 2026-12-10): every time a custom
 * design is added to a customer's account (YeffoPrint_Customer_Template),
 * the customer gets one email saying it's in My Account › My Designs and
 * future orders can be placed from there.
 *
 * - Fires when a design is published, has an owner and has an SVG, and
 *   hasn't been announced before (meta _yp_design_ready_sent).
 * - Sends right when the design is saved (end of that request), ONE
 *   email per customer. A 3mL + 10mL pair is one design with a size
 *   file (PR #516), so it's one email.
 * - Designs that existed before this shipped are marked as already
 *   announced on first run, so nobody gets a surprise email.
 * - Customers drawer › Custom designs › "Email customer" sends it by
 *   hand (new designs, or all of them again if none are new).
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Design_Ready_Notice {

	public const META_SENT = '_yp_design_ready_sent';
	public const HOOK      = 'yeffoprint_design_ready_email';
	private const SEEDED   = 'yeffoprint_design_ready_seeded';

	public function __construct() {
		add_action( self::HOOK, [ __CLASS__, 'run' ], 10, 1 );
		add_action( 'init', [ __CLASS__, 'seed' ], 30 );
		add_action( 'transition_post_status', [ $this, 'on_status' ], 10, 3 );
		add_action( 'added_post_meta', [ $this, 'on_meta' ], 10, 3 );
		add_action( 'updated_post_meta', [ $this, 'on_meta' ], 10, 3 );
	}

	public function on_status( string $new, string $old, \WP_Post $post ): void {
		if ( 'publish' === $new && 'yp_template' === $post->post_type ) {
			self::queue( (int) $post->ID );
		}
	}

	public function on_meta( $meta_id, $post_id, $key ): void {
		// Owner set, or the SVG saved after the owner (either order works).
		if ( YeffoPrint_Customer_Template::META === $key || YeffoPrint_Customer_Template::META_SHARED === $key || 0 === strpos( (string) $key, '_yp_label_svg' ) ) {
			self::queue( (int) $post_id );
		}
	}

	/** Schedules the owner's email if this design is ready and not announced yet. */
	public static function queue( int $template_id ): void {
		self::seed();
		if ( ! self::is_ready( $template_id ) ) {
			return;
		}
		// Jeff 2026-12-10: send right when the design is saved, not 10
		// minutes later (WP-cron only runs on site visits, so the wait could
		// run long). Sent once at the end of the request, so the several
		// hooks one save fires (owner, SVG, size files, publish) are one email.
		// The owner and everyone it's shared with each get their email.
		foreach ( YeffoPrint_Customer_Template::people( $template_id ) as $person ) {
			if ( self::was_sent( $template_id, $person ) || isset( self::$pending[ $person ] ) ) {
				continue;
			}
			self::$pending[ $person ] = true;
			if ( 1 === count( self::$pending ) ) {
				add_action( 'shutdown', [ __CLASS__, 'flush' ] );
			}
		}
	}

	/**
	 * True once this person has been told about the design. The owner's
	 * is META_SENT (as before); each shared account has its own key.
	 * Designs from before this shipped ('existing') count as told for all.
	 */
	public static function was_sent( int $template_id, int $user_id ): bool {
		$legacy = get_post_meta( $template_id, self::META_SENT, true );
		if ( 'existing' === $legacy ) {
			return true;
		}
		if ( $user_id === YeffoPrint_Customer_Template::owner( $template_id ) ) {
			return (bool) $legacy;
		}
		return (bool) get_post_meta( $template_id, self::META_SENT . '_' . $user_id, true );
	}

	private static function mark_sent( int $template_id, int $user_id ): void {
		$key = $user_id === YeffoPrint_Customer_Template::owner( $template_id ) ? self::META_SENT : self::META_SENT . '_' . $user_id;
		update_post_meta( $template_id, $key, time() );
	}

	/** @var array<int, true> Owners to email at the end of this request. */
	private static $pending = [];

	/** Sends the queued owners' emails (end of the request). */
	public static function flush(): void {
		$owners       = array_keys( self::$pending );
		self::$pending = [];
		foreach ( $owners as $owner ) {
			// The admin app saves each design's picture right after the
			// save (its own request, which queues again). Until then, wait,
			// with a cron fallback in case the picture never comes.
			if ( self::waiting_for_picture( (int) $owner ) ) {
				if ( ! wp_next_scheduled( self::HOOK, [ (int) $owner ] ) ) {
					wp_schedule_single_event( time() + self::PICTURE_WAIT, self::HOOK, [ (int) $owner ] );
				}
				continue;
			}
			self::send( (int) $owner, false );
		}
	}

	/** How long the cron fallback waits for a picture that never came. */
	private const PICTURE_WAIT = 2 * MINUTE_IN_SECONDS;

	/** True while one of the owner's unannounced designs has no picture yet. */
	private static function waiting_for_picture( int $owner ): bool {
		foreach ( YeffoPrint_Customer_Template::get_for_customer( $owner ) as $id ) {
			if ( self::is_ready( $id ) && ! self::was_sent( $id, $owner ) && '' === YeffoPrint_Customer_Template::picture_path( $id ) ) {
				return true;
			}
		}
		return false;
	}

	private static function is_ready( int $template_id ): bool {
		return 'yp_template' === get_post_type( $template_id )
			&& 'publish' === get_post_status( $template_id )
			&& YeffoPrint_Customer_Template::owner( $template_id ) > 0
			&& class_exists( 'YeffoPrint_Label_Svg' ) && YeffoPrint_Label_Svg::has( $template_id );
	}

	/** First run: every design that already exists counts as announced. */
	public static function seed(): void {
		if ( get_option( self::SEEDED ) ) {
			return;
		}
		update_option( self::SEEDED, time(), false );
		$ids = get_posts( [
			'post_type'        => 'yp_template',
			'post_status'      => 'any',
			'posts_per_page'   => -1,
			'fields'           => 'ids',
			'no_found_rows'    => true,
			'meta_key'         => YeffoPrint_Customer_Template::META, // phpcs:ignore WordPress.DB.SlowDBQuery
			'meta_compare'     => 'EXISTS',
			YeffoPrint_Customer_Template::QUERY_VAR => true,
			'suppress_filters' => false,
		] );
		foreach ( $ids as $id ) {
			if ( ! get_post_meta( (int) $id, self::META_SENT, true ) ) {
				update_post_meta( (int) $id, self::META_SENT, 'existing' );
			}
		}
	}

	/** Cron fallback: the owner's designs not announced yet, in one email (with or without pictures). */
	public static function run( $user_id ): void {
		self::send( (int) $user_id, false );
	}

	/**
	 * @param bool $resend_all With nothing new, send about all their designs (admin button).
	 * @return int|\WP_Error Number of designs in the email (0 = nothing to send).
	 */
	public static function send( int $user_id, bool $resend_all ) {
		$user = $user_id > 0 ? get_userdata( $user_id ) : false;
		if ( ! $user || ! is_email( $user->user_email ) ) {
			return new \WP_Error( 'yeffoprint_design_email', __( 'That customer has no email address.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}
		$ready = array_values( array_filter( YeffoPrint_Customer_Template::get_for_customer( $user_id ), [ __CLASS__, 'is_ready' ] ) );
		$new   = array_values( array_filter( $ready, static function ( int $id ) use ( $user_id ): bool {
			return ! self::was_sent( $id, $user_id );
		} ) );
		$ids = $new ? $new : ( $resend_all ? $ready : [] );
		if ( ! $ids ) {
			return 0;
		}

		if ( ! function_exists( 'WC' ) ) {
			return new \WP_Error( 'yeffoprint_design_email', __( 'WooCommerce is not active.', 'yeffoprint-core' ), [ 'status' => 500 ] );
		}
		WC()->mailer();
		require_once YEFFOPRINT_CORE_PATH . 'includes/post-types/class-email-design-ready.php';

		$first   = trim( (string) $user->first_name );
		$designs = array_map( [ __CLASS__, 'design_line' ], $ids );
		$several = count( $designs ) > 1;
		$sent    = ( new YeffoPrint_Email_Design_Ready() )->send_notice( $user->user_email, [
			'subject'       => $several
				? __( 'Your custom label designs are ready in your account', 'yeffoprint-core' )
				: __( 'Your custom label design is ready in your account', 'yeffoprint-core' ),
			'email_heading' => $several ? __( 'Your designs are saved', 'yeffoprint-core' ) : __( 'Your design is saved', 'yeffoprint-core' ),
			'name'          => '' !== $first ? $first : __( 'there', 'yeffoprint-core' ),
			'designs'       => $designs,
			'order_url'     => $several ? self::my_designs_url() : $designs[0]['url'],
			'my_designs'    => self::my_designs_url(),
		] );
		if ( ! $sent ) {
			return new \WP_Error( 'yeffoprint_design_email', __( 'The email could not be sent.', 'yeffoprint-core' ), [ 'status' => 500 ] );
		}
		foreach ( $ids as $id ) {
			self::mark_sent( $id, $user_id );
		}
		return count( $ids );
	}

	/** @return array{name:string, image:string, url:string} */
	private static function design_line( int $id ): array {
		$path = YeffoPrint_Customer_Template::picture_path( $id );
		$img  = '';
		if ( '' !== $path ) {
			$uploads = wp_upload_dir( null, false );
			$base    = trailingslashit( $uploads['basedir'] );
			if ( 0 === strpos( $path, $base ) ) {
				$img = trailingslashit( $uploads['baseurl'] ) . substr( $path, strlen( $base ) );
			}
		}
		$short = YeffoPrint_Customer_Template::short_url( $id );
		return [
			'name'  => html_entity_decode( get_the_title( $id ), ENT_QUOTES, 'UTF-8' ),
			'image' => $img,
			'url'   => '' !== $short ? $short : (string) get_permalink( $id ),
		];
	}

	private static function my_designs_url(): string {
		return function_exists( 'wc_get_account_endpoint_url' ) ? wc_get_account_endpoint_url( 'my-designs' ) : home_url( '/my-account/my-designs/' );
	}
}
