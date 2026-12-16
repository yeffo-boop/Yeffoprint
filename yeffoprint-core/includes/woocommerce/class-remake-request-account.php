<?php
/**
 * My Account › Orders › view order: "Something wrong with your labels?"
 * (Remakes, mockup 3c). The customer ticks the labels that came out
 * wrong, says how many, picks what happened and can add up to three
 * photos. It lands on the order as a remake request (class-order-remakes.php)
 * and pushes an owner alert. Shown for shipped/completed orders, for
 * REQUEST_DAYS after they ship.
 *
 * POST /yeffoprint-core/v1/remake-request (multipart: order_id, items JSON,
 * reason, note, photos[]). Signed-in owner of the order only.
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Remake_Request_Account {

	private const MAX_BYTES = 8 * MB_IN_BYTES;

	public function __construct() {
		add_action( 'woocommerce_order_details_after_order_table', [ $this, 'render' ], 30 );
		add_action( 'rest_api_init', [ $this, 'register_routes' ] );
	}

	public function register_routes(): void {
		register_rest_route( 'yeffoprint-core/v1', '/remake-request', [
			'methods'             => \WP_REST_Server::CREATABLE,
			'callback'            => [ $this, 'submit' ],
			'permission_callback' => static fn(): bool => is_user_logged_in(),
		] );
	}

	public function render( \WC_Order $order ): void {
		if ( ! is_wc_endpoint_url( 'view-order' ) || ! YeffoPrint_Order_Remakes::customer_can_request( $order ) ) {
			return;
		}
		if ( (int) $order->get_customer_id() !== get_current_user_id() ) {
			return;
		}
		$labels = YeffoPrint_Order_Remakes::labels( $order );
		if ( ! $labels ) {
			return;
		}
		$open = array_filter( YeffoPrint_Order_Remakes::requests( $order ), static fn( array $r ): bool => 'new' === ( $r['status'] ?? '' ) );
		?>
		<section class="yp-remake-request" data-yp-remake="<?php echo esc_attr( (string) $order->get_id() ); ?>">
			<h2><?php esc_html_e( 'Something wrong with your labels?', 'yeffoprint-core' ); ?></h2>
			<?php if ( $open ) : ?>
				<p class="yp-remake-request__done"><?php esc_html_e( 'We have your request and will be in touch soon, usually within 2 business days.', 'yeffoprint-core' ); ?></p>
			<?php else : ?>
				<p><?php esc_html_e( 'Tell us which ones and how many. We’ll take a look and send replacements, usually within 2 business days.', 'yeffoprint-core' ); ?></p>
				<button type="button" class="button" data-yp-remake-open><?php esc_html_e( 'Report a problem', 'yeffoprint-core' ); ?></button>
				<form class="yp-remake-request__form" hidden>
					<fieldset>
						<legend><?php esc_html_e( 'Which labels', 'yeffoprint-core' ); ?></legend>
						<?php foreach ( $labels as $label ) : ?>
							<label class="yp-remake-request__row">
								<input type="checkbox" data-yp-remake-key="<?php echo esc_attr( $label['key'] ); ?>">
								<span><b><?php echo esc_html( $label['title'] ); ?></b><small><?php echo esc_html( trim( $label['material'] . ' · ' . sprintf( /* translators: %d: label count */ _n( '%d label', '%d labels', $label['quantity'], 'yeffoprint-core' ), $label['quantity'] ), ' ·' ) ); ?></small></span>
								<input type="number" min="1" max="<?php echo esc_attr( (string) max( 1, $label['quantity'] ) ); ?>" placeholder="<?php esc_attr_e( 'Qty', 'yeffoprint-core' ); ?>" aria-label="<?php esc_attr_e( 'How many', 'yeffoprint-core' ); ?>" data-yp-remake-qty>
							</label>
						<?php endforeach; ?>
					</fieldset>
					<p><label><?php esc_html_e( 'What happened', 'yeffoprint-core' ); ?><br>
						<select name="reason">
							<?php foreach ( YeffoPrint_Order_Remakes::CUSTOMER_REASONS as $key => $text ) : ?>
								<option value="<?php echo esc_attr( $key ); ?>"><?php echo esc_html( $text ); ?></option>
							<?php endforeach; ?>
						</select></label></p>
					<p><label><?php esc_html_e( 'Anything else we should know', 'yeffoprint-core' ); ?><br>
						<textarea name="note" rows="3" maxlength="1000"></textarea></label></p>
					<p><label><?php esc_html_e( 'Photos (up to 3, optional)', 'yeffoprint-core' ); ?><br>
						<input type="file" name="photos[]" accept="image/jpeg,image/png,image/webp" multiple></label></p>
					<p class="yp-remake-request__msg" role="status"></p>
					<p><button type="submit" class="button alt"><?php esc_html_e( 'Send request', 'yeffoprint-core' ); ?></button></p>
				</form>
			<?php endif; ?>
		</section>
		<style>
			.yp-remake-request{margin:32px 0;padding:20px;border:1px solid rgba(127,127,127,.3);border-radius:14px}
			.yp-remake-request h2{margin-top:0}
			.yp-remake-request__form[hidden]{display:none}
			.yp-remake-request fieldset{border:0;padding:0;margin:12px 0}
			.yp-remake-request__row{display:grid;grid-template-columns:22px 1fr 84px;gap:10px;align-items:center;padding:10px 0;border-top:1px solid rgba(127,127,127,.2)}
			.yp-remake-request__row small{display:block;opacity:.7}
			.yp-remake-request select,.yp-remake-request textarea{width:100%}
			.yp-remake-request__msg:empty{display:none}
		</style>
		<script>
		( function () {
			var box = document.querySelector( '[data-yp-remake]' );
			if ( ! box ) { return; }
			var form = box.querySelector( 'form' );
			var open = box.querySelector( '[data-yp-remake-open]' );
			if ( ! form || ! open ) { return; }
			var msg = form.querySelector( '.yp-remake-request__msg' );
			open.addEventListener( 'click', function () { form.hidden = false; open.style.display = 'none'; } );
			form.addEventListener( 'input', function ( e ) {
				if ( e.target.hasAttribute( 'data-yp-remake-qty' ) ) {
					e.target.closest( 'label' ).querySelector( '[data-yp-remake-key]' ).checked = '' !== e.target.value;
				}
			} );
			form.addEventListener( 'submit', function ( e ) {
				e.preventDefault();
				var items = [];
				form.querySelectorAll( '[data-yp-remake-key]' ).forEach( function ( box ) {
					var qty = parseInt( box.closest( 'label' ).querySelector( '[data-yp-remake-qty]' ).value, 10 );
					if ( box.checked ) { items.push( { key: box.getAttribute( 'data-yp-remake-key' ), qty: qty > 0 ? qty : 1 } ); }
				} );
				if ( ! items.length ) { msg.textContent = <?php echo wp_json_encode( __( 'Tick the labels that came out wrong.', 'yeffoprint-core' ) ); ?>; return; }
				var files = form.querySelector( 'input[type=file]' ).files;
				if ( files.length > <?php echo (int) YeffoPrint_Order_Remakes::MAX_PHOTOS; ?> ) { msg.textContent = <?php echo wp_json_encode( __( 'Up to 3 photos, please.', 'yeffoprint-core' ) ); ?>; return; }
				var data = new FormData( form );
				data.append( 'order_id', box.getAttribute( 'data-yp-remake' ) );
				data.append( 'items', JSON.stringify( items ) );
				var button = form.querySelector( 'button[type=submit]' );
				button.disabled = true;
				msg.textContent = <?php echo wp_json_encode( __( 'Sending…', 'yeffoprint-core' ) ); ?>;
				fetch( <?php echo wp_json_encode( rest_url( 'yeffoprint-core/v1/remake-request' ) ); ?>, {
					method: 'POST',
					credentials: 'same-origin',
					headers: { 'X-WP-Nonce': <?php echo wp_json_encode( wp_create_nonce( 'wp_rest' ) ); ?> },
					body: data
				} ).then( function ( r ) {
					return r.json().then( function ( j ) { if ( ! r.ok ) { throw new Error( j.message || 'Error' ); } return j; } );
				} ).then( function () {
					form.outerHTML = '<p class="yp-remake-request__done">' + <?php echo wp_json_encode( __( 'Thanks. We have your request and will be in touch soon, usually within 2 business days.', 'yeffoprint-core' ) ); ?> + '</p>';
					open.remove();
				} ).catch( function ( err ) {
					button.disabled = false;
					msg.textContent = err.message;
				} );
			} );
		}() );
		</script>
		<?php
	}

	/** @return \WP_REST_Response|\WP_Error */
	public function submit( \WP_REST_Request $request ) {
		$order = wc_get_order( (int) $request->get_param( 'order_id' ) );
		if ( ! $order instanceof \WC_Order || (int) $order->get_customer_id() !== get_current_user_id() ) {
			return new \WP_Error( 'yeffoprint_order_not_found', __( 'That order could not be found.', 'yeffoprint-core' ), [ 'status' => 404 ] );
		}
		if ( ! YeffoPrint_Order_Remakes::customer_can_request( $order ) ) {
			return new \WP_Error( 'yeffoprint_remake_closed', __( 'This order can’t take a replacement request online. Please contact us.', 'yeffoprint-core' ), [ 'status' => 400 ] );
		}
		$items = json_decode( (string) $request->get_param( 'items' ), true );

		$photos = [];
		$files  = $request->get_file_params()['photos'] ?? null;
		if ( is_array( $files ) && isset( $files['name'] ) && is_array( $files['name'] ) ) {
			require_once ABSPATH . 'wp-admin/includes/file.php';
			$dir = static function ( array $dirs ): array {
				$dirs['subdir'] = '/yp-remakes';
				$dirs['path']   = $dirs['basedir'] . '/yp-remakes';
				$dirs['url']    = $dirs['baseurl'] . '/yp-remakes';
				return $dirs;
			};
			add_filter( 'upload_dir', $dir );
			$count = min( count( $files['name'] ), YeffoPrint_Order_Remakes::MAX_PHOTOS );
			for ( $i = 0; $i < $count; $i++ ) {
				if ( UPLOAD_ERR_OK !== (int) $files['error'][ $i ] || (int) $files['size'][ $i ] > self::MAX_BYTES ) {
					continue;
				}
				$file = [
					'name'     => 'remake-' . $order->get_id() . '-' . wp_generate_password( 8, false ) . '-' . sanitize_file_name( (string) $files['name'][ $i ] ),
					'type'     => $files['type'][ $i ],
					'tmp_name' => $files['tmp_name'][ $i ],
					'error'    => $files['error'][ $i ],
					'size'     => $files['size'][ $i ],
				];
				$saved = wp_handle_upload( $file, [
					'test_form' => false,
					'mimes'     => [ 'jpg|jpeg' => 'image/jpeg', 'png' => 'image/png', 'webp' => 'image/webp' ],
				] );
				if ( ! empty( $saved['url'] ) ) {
					$photos[] = $saved['url'];
				}
			}
			remove_filter( 'upload_dir', $dir );
		}

		$result = YeffoPrint_Order_Remakes::add_request(
			$order,
			is_array( $items ) ? $items : [],
			(string) $request->get_param( 'reason' ),
			(string) $request->get_param( 'note' ),
			$photos
		);
		if ( is_wp_error( $result ) ) {
			return $result;
		}
		return rest_ensure_response( [ 'ok' => true ] );
	}
}
