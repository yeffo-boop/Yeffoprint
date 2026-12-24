<?php
/**
 * "Your QR codes and test reports" on the thank-you page and in order emails.
 *
 * Direct requests: "Are those instructions clear somewhere?" (a customer
 * who ordered QR stickers without a test report scanned one, found an
 * empty vial page and couldn't tell where the files go), then "if the
 * customer already uploaded the test report during the order process, can
 * you notate on their email that was done already ... so they don't think
 * they need to do it again".
 *
 * Lists the order's QR codes that carry a test report or could: one with
 * its report gets a green "Done" and the file's name, one without gets a
 * link straight to its upload form (My Account › QR Links, which asks to
 * sign in first). COAs uploaded for labels are listed as done too. Codes
 * that open the customer's own link are left out.
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Qr_Report_Prompt {

	private const EMAIL_IDS = [ 'customer_processing_order', 'customer_shipped_order' ];

	public function __construct() {
		add_action( 'woocommerce_thankyou', [ $this, 'render_thankyou' ], 15 );
		add_action( 'woocommerce_email_after_order_table', [ $this, 'render_email' ], 20, 4 );
	}

	/** [ [ label, display, done, file, url ] ] for the order's QR codes, the ones still to do first. */
	public static function rows( \WC_Order $order ): array {
		$rows = [];
		foreach ( $order->get_items() as $item ) {
			$pack  = json_decode( (string) $item->get_meta( YeffoPrint_Sticker_Packs::ITEM_META ), true );
			$codes = YeffoPrint_Coa_Links::codes_in_item( $item );
			if ( is_array( $pack ) && ! empty( $pack['short_code'] ) ) {
				$codes[] = strtoupper( (string) $pack['short_code'] );
			}
			foreach ( array_unique( $codes ) as $code ) {
				$post = YeffoPrint_Short_Links::find( $code );
				if ( ! $post || isset( $rows[ $post->ID ] ) || ! self::on_order( $post, $order ) ) {
					continue;
				}
				$mode = (string) get_post_meta( $post->ID, YeffoPrint_Short_Links::META_MODE, true );
				$coa  = YeffoPrint_Coa_Links::MODE === $mode ? YeffoPrint_Coa_Links::file_info( $post->ID ) : null;
				if ( ! $coa && 'vial' !== $mode ) {
					continue;
				}
				$done    = $coa || '' !== YeffoPrint_Short_Links::report_url( $post );
				$display = YeffoPrint_Short_Links::display_url( $code );
				$label   = (string) preg_replace( '/^COA · /u', '', $post->post_title );

				$rows[ $post->ID ] = [
					'label'   => strtoupper( $label ) === $code ? $display : $label,
					'display' => $display,
					'done'    => $done,
					'file'    => $coa ? $coa['name'] : YeffoPrint_Short_Links::report_name( $post ),
					'url'     => $done ? home_url( '/v/' . $code ) : YeffoPrint_Short_Links::edit_url( $code ),
				];
			}
		}
		$rows = array_values( $rows );
		usort( $rows, static function ( $a, $b ) {
			return (int) $a['done'] <=> (int) $b['done'];
		} );
		return $rows;
	}

	/** Only this order's own codes: a link typed in by hand could be somebody else's. */
	private static function on_order( \WP_Post $post, \WC_Order $order ): bool {
		$order_id = (int) get_post_meta( $post->ID, YeffoPrint_Short_Links::META_ORDER, true );
		$author   = (int) $post->post_author;
		return $order_id === $order->get_id() || ( $author ? $author === (int) $order->get_customer_id() : ! $order_id );
	}

	/** [ title, intro ] for what is done and what is left. */
	private static function words( \WC_Order $order, array $rows ): array {
		$done = count( array_filter( array_column( $rows, 'done' ) ) );
		$left = count( $rows ) - $done;
		if ( ! $left ) {
			return [
				_n( 'Your test report is already added', 'Your test reports are already added', $done, 'yeffoprint-core' ),
				_n( 'Your QR code opens it. There is nothing else to do.', 'Your QR codes open them. There is nothing else to do.', $done, 'yeffoprint-core' ),
			];
		}
		$intro = $done
			? __( 'The ones marked Done already have their report, so you don’t need to upload those again. For the rest, tap Upload report and pick a PDF or picture. You can do it any time and the printed codes keep working.', 'yeffoprint-core' )
			: __( 'Your QR codes open a page that is still empty. Tap Upload report and pick a PDF or picture. You can do it any time and the printed codes keep working.', 'yeffoprint-core' );
		if ( ! $order->get_customer_id() ) {
			$intro .= ' ' . __( 'Sign in or create an account with the email on this order first.', 'yeffoprint-core' );
		}
		return [ $done ? __( 'Finish adding your test reports', 'yeffoprint-core' ) : __( 'Add your test reports', 'yeffoprint-core' ), $intro ];
	}

	private static function done_text( array $row ): string {
		/* translators: %s: file name */
		return '' !== $row['file'] ? sprintf( __( 'Report added: %s', 'yeffoprint-core' ), $row['file'] ) : __( 'Report added', 'yeffoprint-core' );
	}

	public function render_thankyou( $order_id ): void {
		$order = $order_id ? wc_get_order( $order_id ) : null;
		$rows  = $order instanceof \WC_Order ? self::rows( $order ) : [];
		if ( ! $rows ) {
			return;
		}
		list( $title, $intro ) = self::words( $order, $rows );
		?>
		<section class="yp-qr-reports" style="margin:2rem 0;padding:1.25rem;border:1px solid var(--wp--preset--color--fog, #e5e5e5);border-radius:12px;">
			<h2><?php echo esc_html( $title ); ?></h2>
			<p><?php echo esc_html( $intro ); ?></p>
			<ul style="list-style:none;padding:0;margin:1rem 0 0;display:grid;gap:0.75rem;">
				<?php foreach ( $rows as $row ) : ?>
					<li style="display:flex;gap:1rem;align-items:center;justify-content:space-between;">
						<span style="min-width:0;overflow-wrap:anywhere;"><strong><?php echo esc_html( $row['label'] ); ?></strong><br><small><?php echo esc_html( $row['done'] ? self::done_text( $row ) : $row['display'] ); ?></small></span>
						<?php if ( $row['done'] ) : ?>
							<strong style="color:#0f7a5f;white-space:nowrap;"><?php echo esc_html( '✓ ' . __( 'Done', 'yeffoprint-core' ) ); ?></strong>
						<?php else : ?>
							<a class="wp-block-button__link" style="flex:none;" href="<?php echo esc_url( $row['url'] ); ?>" aria-label="<?php echo esc_attr( sprintf( /* translators: %s: vial name */ __( 'Upload the test report for %s', 'yeffoprint-core' ), $row['label'] ) ); ?>"><?php esc_html_e( 'Upload report', 'yeffoprint-core' ); ?></a>
						<?php endif; ?>
					</li>
				<?php endforeach; ?>
			</ul>
		</section>
		<?php
	}

	public function render_email( $order, $sent_to_admin, $plain_text, $email = null ): void {
		if ( $sent_to_admin || ! $order instanceof \WC_Order || ! is_object( $email ) || ! in_array( $email->id ?? '', self::EMAIL_IDS, true ) ) {
			return;
		}
		$rows = self::rows( $order );
		if ( ! $rows ) {
			return;
		}
		list( $title, $intro ) = self::words( $order, $rows );
		if ( $plain_text ) {
			echo "\n" . esc_html( $title ) . "\n" . esc_html( $intro ) . "\n";
			foreach ( $rows as $row ) {
				echo esc_html( $row['label'] ) . ': ' . ( $row['done'] ? esc_html( __( 'Done.', 'yeffoprint-core' ) . ' ' . self::done_text( $row ) ) : esc_html__( 'Upload report', 'yeffoprint-core' ) . ' ' . esc_url_raw( $row['url'] ) ) . "\n";
			}
			return;
		}
		echo '<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="margin:24px 0;border:1px solid #C9CEDB;border-radius:12px"><tr><td style="padding:16px 18px 8px;font-family:Arial,Helvetica,sans-serif">'
			. '<p style="margin:0 0 4px;font-size:16px;font-weight:bold;color:#161B2C">' . esc_html( $title ) . '</p>'
			. '<p style="margin:0 0 8px;font-size:14px;line-height:1.5;color:#5B6275">' . esc_html( $intro ) . '</p>'
			. '<table role="presentation" cellpadding="0" cellspacing="0" width="100%">';
		foreach ( $rows as $row ) {
			$cell = 'padding:10px 0;border-top:1px solid #E3E6EE;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.4;';
			echo '<tr><td style="' . esc_attr( $cell ) . 'color:#161B2C;word-break:break-word"><strong>' . esc_html( $row['label'] ) . '</strong><br><span style="font-size:12px;color:#5B6275">' . esc_html( $row['done'] ? self::done_text( $row ) : $row['display'] ) . '</span></td>'
				. '<td align="right" style="' . esc_attr( $cell ) . 'padding-left:12px;white-space:nowrap;width:1%">'
				. ( $row['done']
					? '<strong style="color:#0F7A5F">&#10003; ' . esc_html__( 'Done', 'yeffoprint-core' ) . '</strong>'
					: '<a href="' . esc_url( $row['url'] ) . '" style="display:inline-block;background:#E6007E;color:#ffffff;text-decoration:none;font-weight:bold;font-size:13px;border-radius:999px;padding:8px 14px">' . esc_html__( 'Upload report', 'yeffoprint-core' ) . '</a>' )
				. '</td></tr>';
		}
		echo '</table></td></tr></table>';
	}
}
