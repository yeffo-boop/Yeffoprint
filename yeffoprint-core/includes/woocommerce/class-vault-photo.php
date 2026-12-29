<?php
/**
 * Photo lids for the YeffoVault cases (Jeff, 2026-12-28: "How hard would it be
 * to accept orders using more realistic images and using HueForge for the
 * lid?", "$20 is good. Let's get it built but not live yet, this feature would
 * be available on all boxes that fit it").
 *
 * The lid prints as a picture frame. The photo is a separate flat tile that
 * staff make in HueForge from the picture on the order page. It drops into the
 * frame from the inside and a thin back clicks in behind it (photoLid() in
 * assets/vault/yeffovault-model.js). It takes the place of the lid text, the
 * logo and the special designs; everything else stays the customer's pick.
 *
 * One switch and one price cover every YeffoVault, under Catalog > Special
 * designs. While it's off, only staff see the choice on the product pages.
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Vault_Photo {

	/** [ 'on' => bool, 'price' => float ] */
	private const OPTION = 'yeffoprint_vault_photo';

	private const DEFAULT_PRICE = 20.0;

	/** The smallest window worth a photo, in mm. PHOTO.least in yeffovault-model.js. */
	private const LEAST = 45.0;

	/** The lid is this much wider and deeper than the slots, and the window this much smaller than the lid (2 x PHOTO.edge). */
	private const LID_OVER_ROOM = 11.2;
	private const LID_OVER_WINDOW = 26.0;

	/** Order item meta: [ 'status' => 'sent' | 'approved', 'image_id', 'at' ]. */
	public const PROOF_META = '_yp_photo_proof';

	private const NAMESPACE = 'yeffoprint-core/v1';

	public function __construct() {
		add_action( 'rest_api_init', [ $this, 'register_routes' ] );
	}

	public function register_routes(): void {
		register_rest_route( self::NAMESPACE, '/admin/order/(?P<id>\d+)/photo-proof', [
			'methods'             => \WP_REST_Server::CREATABLE,
			'callback'            => [ $this, 'proof' ],
			'permission_callback' => [ 'YeffoPrint_Rest_Security', 'admin_write' ],
		] );
	}

	/* ---------- Settings ---------- */

	/** @return array{on: bool, price: float} */
	public static function settings(): array {
		$saved = (array) get_option( self::OPTION, [] );
		return [
			'on'    => ! empty( $saved['on'] ),
			'price' => max( 0.0, min( 500.0, round( (float) ( $saved['price'] ?? self::DEFAULT_PRICE ), 2 ) ) ),
		];
	}

	public static function save( array $value ): bool {
		update_option( self::OPTION, [ 'on' => ! empty( $value['on'] ), 'price' => (float) ( $value['price'] ?? self::DEFAULT_PRICE ) ] );
		return true;
	}

	/** Whether this visitor can order one: everyone while it's on, staff always, so it can be tried first. */
	public static function offered( int $print_id ): bool {
		$case = YeffoPrint_Print_Vault::settings( $print_id );
		// The pen station has no lid.
		return $case && 'station' !== $case['holds'] && ( self::settings()['on'] || current_user_can( 'edit_posts' ) );
	}

	/* ---------- Which case fits one ---------- */

	/**
	 * The window in the lid of a case this size, in mm, or null when the lid is
	 * too small. A copy of photoArea() in yeffovault-model.js;
	 * tools/yeffovault-test.php keeps them equal.
	 *
	 * @return array{w: float, h: float}|null
	 */
	public static function area( string $size ): ?array {
		$room = YeffoPrint_Print_Vault::room( $size );
		if ( ! $room ) {
			return null;
		}
		$w = round( $room[0] + self::LID_OVER_ROOM - self::LID_OVER_WINDOW, 2 );
		$h = round( $room[1] + self::LID_OVER_ROOM - self::LID_OVER_WINDOW, 2 );
		return min( $w, $h ) >= self::LEAST ? [ 'w' => $w, 'h' => $h ] : null;
	}

	/* ---------- Cart ---------- */

	/**
	 * The customer's photo as cart data, null when they didn't ask for one, or
	 * a WP_Error. zoom is 100 to 300 (percent), x and y say which part shows:
	 * 0 = left / top edge, 100 = right / bottom edge.
	 */
	public static function resolve( $photo, int $print_id, string $size ) {
		if ( ! is_array( $photo ) || empty( $photo['image_id'] ) ) {
			return null;
		}
		if ( ! self::offered( $print_id ) ) {
			return new \WP_Error( 'yeffoprint_vault_photo_off', __( 'Photo lids aren’t available right now.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}
		if ( ! self::area( $size ) ) {
			return new \WP_Error( 'yeffoprint_vault_photo_small', __( 'This size is too small for a photo lid. Pick a bigger case, or untick the photo.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}
		$image_id = absint( $photo['image_id'] );
		$url      = 'attachment' === get_post_type( $image_id ) ? (string) wp_get_attachment_url( $image_id ) : '';
		// The page sends the address it got for its upload, so nobody can order with, or see, someone else's photo by its number.
		if ( '' === $url || $url !== (string) ( $photo['url'] ?? '' ) || ! in_array( get_post_mime_type( $image_id ), [ 'image/jpeg', 'image/png' ], true ) ) {
			return new \WP_Error( 'yeffoprint_vault_photo_missing', __( 'Your photo didn’t upload. Please choose it again as a JPG or PNG.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}
		$within = static fn( $value, float $least, float $most, float $else ): float => is_numeric( $value ) ? round( max( $least, min( $most, (float) $value ) ), 1 ) : $else;
		return [
			'image_id' => $image_id,
			'zoom'     => $within( $photo['zoom'] ?? null, 100, 300, 100.0 ),
			'x'        => $within( $photo['x'] ?? null, 0, 100, 50.0 ),
			'y'        => $within( $photo['y'] ?? null, 0, 100, 50.0 ),
		];
	}

	/** What a photo adds to the case. */
	public static function price( ?array $photo ): float {
		return $photo ? self::settings()['price'] : 0.0;
	}

	/** Frozen into the order line's snapshot. */
	public static function snapshot( ?array $photo ): ?array {
		return $photo ? array_merge( $photo, [ 'url' => (string) wp_get_attachment_url( $photo['image_id'] ), 'price' => self::price( $photo ) ] ) : null;
	}

	/* ---------- Order page ---------- */

	/** What the order page needs to make the tile's picture and show the proof, or null for a line without a photo. */
	public static function order_payload( \WC_Order_Item_Product $item, array $snapshot ): ?array {
		$photo = is_array( $snapshot['photo'] ?? null ) ? $snapshot['photo'] : null;
		$area  = $photo ? self::area( (string) ( $snapshot['size'] ?? '' ) ) : null;
		if ( ! $area ) {
			return null;
		}
		$proof = (array) $item->get_meta( self::PROOF_META, true );
		return [
			'url'     => (string) ( $photo['url'] ?? '' ),
			'zoom'    => (float) ( $photo['zoom'] ?? 100 ),
			'x'       => (float) ( $photo['x'] ?? 50 ),
			'y'       => (float) ( $photo['y'] ?? 50 ),
			'area'    => $area,
			'proof'   => [
				'status' => (string) ( $proof['status'] ?? '' ),
				'url'    => ! empty( $proof['image_id'] ) ? (string) wp_get_attachment_url( (int) $proof['image_id'] ) : '',
				'at'     => ! empty( $proof['at'] ) ? gmdate( 'c', (int) $proof['at'] ) : '',
			],
		];
	}

	/** POST admin/order/{id}/photo-proof: item_id, and either a `file` to email the customer or approved=1. Answers with the line's vault payload. */
	public function proof( \WP_REST_Request $request ) {
		$order = wc_get_order( (int) $request['id'] );
		$item  = $order ? $order->get_item( (int) $request->get_param( 'item_id' ) ) : null;
		$vault = $item instanceof \WC_Order_Item_Product ? YeffoPrint_Print_Vault::order_payload( $item ) : null;
		if ( ! $vault || empty( $vault['photo'] ) ) {
			return new \WP_Error( 'yeffoprint_photo_proof_line', __( 'That line has no photo lid.', 'yeffoprint-core' ), [ 'status' => 404 ] );
		}

		if ( $request->get_param( 'approved' ) ) {
			$proof = array_merge( (array) $item->get_meta( self::PROOF_META, true ), [ 'status' => 'approved', 'at' => time() ] );
			$order->add_order_note( sprintf( /* translators: %s: item name */ __( 'Photo lid proof approved: %s', 'yeffoprint-core' ), $item->get_name() ), 0, true );
		} else {
			$file = $request->get_file_params()['file'] ?? null;
			$type = $file && is_string( $file['tmp_name'] ?? null ) && '' !== $file['tmp_name'] ? wp_get_image_mime( $file['tmp_name'] ) : '';
			if ( ! in_array( $type, [ 'image/jpeg', 'image/png' ], true ) ) {
				return new \WP_Error( 'yeffoprint_photo_proof_file', __( 'Choose a JPG or PNG of the HueForge preview.', 'yeffoprint-core' ), [ 'status' => 400 ] );
			}
			if ( ! $order->get_billing_email() ) {
				return new \WP_Error( 'yeffoprint_photo_proof_email', __( 'This order has no email address to send the proof to.', 'yeffoprint-core' ), [ 'status' => 400 ] );
			}
			$image_id = YeffoPrint_Secure_Upload::handle( $file );
			if ( is_wp_error( $image_id ) ) {
				$image_id->add_data( [ 'status' => 400 ] );
				return $image_id;
			}
			if ( ! self::email_proof( $order, $item, (string) wp_get_attachment_url( $image_id ) ) ) {
				wp_delete_attachment( $image_id, true );
				return new \WP_Error( 'yeffoprint_photo_proof_send', __( 'The email didn’t send. Try again in a minute.', 'yeffoprint-core' ), [ 'status' => 502 ] );
			}
			$proof = [ 'status' => 'sent', 'image_id' => $image_id, 'at' => time() ];
			$order->add_order_note( sprintf( /* translators: %s: item name */ __( 'Photo lid proof emailed to the customer: %s', 'yeffoprint-core' ), $item->get_name() ), 0, true );
		}
		$item->update_meta_data( self::PROOF_META, $proof );
		$item->save();
		return rest_ensure_response( YeffoPrint_Print_Vault::order_payload( $item ) );
	}

	private static function email_proof( \WC_Order $order, \WC_Order_Item_Product $item, string $url ): bool {
		$name = $order->get_billing_first_name();
		$body = '<p>' . esc_html( sprintf( /* translators: %s: first name */ __( 'Hi %s,', 'yeffoprint-core' ), $name ?: __( 'there', 'yeffoprint-core' ) ) ) . '</p>'
			. '<p>' . esc_html( sprintf( /* translators: 1: item name, 2: order number */ __( 'Here is how your photo will look on the lid of your %1$s from order #%2$s:', 'yeffoprint-core' ), $item->get_name(), $order->get_order_number() ) ) . '</p>'
			. '<p><img src="' . esc_url( $url ) . '" alt="' . esc_attr__( 'Your photo lid proof', 'yeffoprint-core' ) . '" style="display:block;width:100%;max-width:520px;height:auto;border-radius:8px" /></p>'
			. '<p>' . esc_html__( 'It prints in thin layers of a few filament colors, so shades are close to your photo rather than exact.', 'yeffoprint-core' ) . '</p>'
			. '<p><strong>' . esc_html__( 'Reply to this email to approve it, or tell us what to change. We start printing once you say it looks good.', 'yeffoprint-core' ) . '</strong></p>'
			. '<p>' . esc_html__( 'Yeffo', 'yeffoprint-core' ) . '</p>';
		$mailer = WC()->mailer();
		return (bool) $mailer->send(
			$order->get_billing_email(),
			sprintf( /* translators: %s: order number */ __( 'Your photo lid proof for order #%s', 'yeffoprint-core' ), $order->get_order_number() ),
			$mailer->wrap_message( __( 'Does this look good?', 'yeffoprint-core' ), $body )
		);
	}
}
