<?php
/**
 * The "your design is ready" customer email (class-design-ready-notice.php),
 * through the site's branded template like YeffoPrint_Email_Review_Request:
 * extends \WC_Email only for its rendering plumbing, not registered with
 * `woocommerce_email_classes`.
 */

defined( 'ABSPATH' ) || exit;

class YeffoPrint_Email_Design_Ready extends \WC_Email {

	private array $args = [];

	public function __construct() {
		$this->id             = 'yeffoprint_design_ready';
		$this->customer_email = true;
		$this->template_html  = 'emails/customer-design-ready.php';

		parent::__construct();
	}

	public function send_notice( string $to, array $args ): bool {
		$this->args      = $args;
		$this->recipient = $to;

		$this->setup_locale();
		$sent = $this->send( $to, $args['subject'], $this->get_content_html(), $this->get_headers(), $this->get_attachments() );
		$this->restore_locale();

		return (bool) $sent;
	}

	public function get_content_html() {
		return wc_get_template_html(
			$this->template_html,
			array_merge( $this->args, [ 'email' => $this ] )
		);
	}
}
