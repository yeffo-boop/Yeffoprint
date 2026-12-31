<?php
/**
 * Plugin bootstrap singleton.
 */

defined( 'ABSPATH' ) || exit;

final class YeffoPrint_Core {

	private static ?YeffoPrint_Core $instance = null;

	public static function instance(): YeffoPrint_Core {
		if ( null === self::$instance ) {
			self::$instance = new self();
		}

		return self::$instance;
	}

	private function __construct() {
		$this->includes();
	}

	/**
	 * Load post-type registrations and (in later phases) the schema
	 * engine, pricing engine, REST endpoints, and admin UI.
	 */
	private function includes(): void {
		require_once YEFFOPRINT_CORE_PATH . 'includes/post-types/class-post-type-registry.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/post-types/class-template-taxonomies.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/post-types/class-product-type-image.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/post-types/class-template-meta.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/post-types/class-commerce-record-meta.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/post-types/class-web-design-package-meta.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/post-types/class-web-design-addon-meta.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/post-types/class-saved-design-meta.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/post-types/class-sticker-size-meta.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/post-types/class-print-meta.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/post-types/class-label-color-meta.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/post-types/class-label-svg.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/post-types/class-customer-template.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/post-types/class-design-ready-notice.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/post-types/class-vial-box-setup.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/schema/class-field-schema.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/lib/class-qr-code-gen.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/qr/class-qr-renderer.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/rest/class-qr-controller.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/rest/class-version-controller.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/query/class-template-query.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/search/class-template-search.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/pricing/class-pricing-rule.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/pricing/class-sticker-pricing.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/pricing/class-tier-nudge.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/configurator/quantity-presets.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/configurator/class-compound-list.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/api/template-api.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/rest/class-template-schema-controller.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/rest/class-pricing-controller.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/rest/class-rest-security.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/rest/class-nonce-controller.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/rest/admin/class-admin-ping-controller.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/rest/admin/class-admin-pricing-controller.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/rest/admin/class-admin-template-controller.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/rest/admin/class-admin-field-preset-controller.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/rest/admin/class-admin-custom-order-controller.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/rest/admin/class-admin-proof-controller.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/rest/admin/class-admin-order-controller.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/rest/admin/class-admin-label-changes-controller.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/rest/admin/class-admin-design-sheet-controller.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/rest/admin/class-admin-print-art-controller.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/rest/admin/class-admin-order-actions-controller.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/customers/class-customer-notes.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/rest/admin/class-admin-customer-controller.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/rest/admin/class-admin-coupon-controller.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/rest/admin/class-admin-abandoned-cart-controller.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/rest/admin/class-admin-dashboard-controller.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/rest/admin/class-admin-next-controller.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/rest/admin/class-admin-payouts-controller.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/rest/admin/class-admin-disputes-controller.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/rest/admin/class-admin-sales-controller.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/rest/admin/class-admin-profit-controller.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/rest/admin/class-admin-remakes-controller.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/rest/admin/class-admin-giveaway-controller.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/rest/admin/class-admin-vault-designs-controller.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/giveaway/class-giveaway.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/giveaway/class-giveaway-prize.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/filament/class-filament-stock.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/filament/class-filament-trays.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/filament/class-filament-colors.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/filament/class-filament-photos.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/filament/class-filament-orders.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/filament/class-print-jobs.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/filament/class-print-estimate.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/rest/admin/class-admin-filament-controller.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/rest/admin/class-admin-pack-controller.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/rest/admin/class-admin-payments-controller.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/messages/class-messages.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/messages/class-pen-measurements.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/rest/admin/class-admin-messages-controller.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/email-orders/class-imap-client.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/email-orders/class-mime-message.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/email-orders/class-email-order-reader.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/email-orders/class-email-orders.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/rest/admin/class-admin-email-orders-controller.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/rest/admin/class-admin-print-queue-controller.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-packing-slip-lines.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/rest/admin/class-admin-settings-controller.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/rest/admin/class-admin-surcharge-controller.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/rest/admin/class-admin-rewards-controller.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/rest/admin/class-admin-manual-order-controller.php';
		// Moved out of the is_admin()-only block below — YeffoPrint_Admin_Dashboard_Controller
		// calls YeffoPrint_Dashboard_Widgets::due_date_days() on every
		// /admin/dashboard-summary REST request, which isn't an
		// is_admin() context; the class itself is still only ever
		// instantiated from class-admin-menu.php's render_dashboard().
		require_once YEFFOPRINT_CORE_PATH . 'includes/admin/class-dashboard-widgets.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-cart-item-keys.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-linked-product.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-web-design-package-product.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-cart-pricing.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-cart-quantity-sync.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-meta-pixel.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-meta-catalog-feed.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-card-surcharge.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-card-surcharge-blocks-integration.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-order-pay-address.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-phone-number.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-checkout-phone-required.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-away-mode-checkout-notice.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-international-duties-notice.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-sales-pause.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-order-minimum.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-order-delay-email.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-order-value.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-order-label-count.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-order-costs.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-station-auto-ship.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-order-remakes.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-remake-request-account.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-store-stats.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-order-queue-date.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-order-design-sheet.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-order-print-art.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-express-order.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-holographic-vinyl.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-order-curing-status.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-order-preparing-status.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-order-print-progress.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-local-pickup.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-print-shipping.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-print-parcel.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-live-shipping-rates.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-shipping-insurance.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-production-time.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-abandoned-carts.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-draft-order-retention.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-away-mode-email-notice.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-order-item-meta.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/rest/class-cart-controller.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-custom-design-fee-product.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-custom-order-labels-product.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-custom-sticker-product.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-sticker-design.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-cut-pdf.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-sticker-packs.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-food-labels.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-car-decals.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-window-decals.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-brand-bundles.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-phone-skins.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-card-skins.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-pen-wraps.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-short-links.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-coa-links.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-qr-report-prompt.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-cap-stickers.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-print-product.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-print-vault.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-print-bins.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-print-scan.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-print-kit.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-print-covers.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-vault-designs.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-vault-photo.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/rest/class-print-controller.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/uploads/class-secure-upload.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/custom-orders/class-custom-order-meta.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/custom-orders/class-proof-meta.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/custom-orders/class-proof-reminder-scheduler.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/custom-orders/class-custom-order-payment.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/custom-orders/class-manual-order-creator.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/rest/class-custom-order-controller.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/rest/class-custom-sticker-controller.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/uploads/class-art-enhancer.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/uploads/class-logo-files.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/rest/class-proof-approval-controller.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/accounts/class-account-endpoints.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/accounts/class-brand-studio.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/accounts/class-social-login.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/rewards/class-rewards.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/rewards/class-referrals.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/rest/class-order-item-controller.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/rest/class-saved-design-controller.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/rest/class-guest-saved-design.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-reorder.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-payment-webhook-secret.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-partial-payments.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/rest/class-payment-webhook-controller.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-nowpayments-client.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/rest/class-nowpayments-webhook-controller.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/maintenance/class-maintenance-sub-meta.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/maintenance/class-stripe-webhook-secret.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/maintenance/class-stripe-webhook-controller.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/promotions/class-promo-themes.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/admin/class-admin-menu.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/tracking-providers/class-tracking-exception.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/tracking-providers/interface-tracking-provider.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/tracking-providers/class-usps-tracking-provider.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/tracking-providers/class-ups-tracking-provider.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-shippo-settings.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-shippo-client.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-shippo-webhook-secret.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-shippo-webhook-sync.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/rest/class-shippo-webhook-controller.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/tracking-providers/class-shippo-tracking-provider.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/tracking-providers/class-tracking-provider-registry.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-order-tracking.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/rest/admin/class-admin-shippo-controller.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-order-production-status.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-order-design-status.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-order-shipment-status.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-order-delivery-status.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-order-status-stepper.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-order-shipped-email.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-order-completed-email.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-order-processing-email.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/security/class-secret-box.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/security/class-login-throttle.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/security/class-spam-guard.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/security/class-post-author-guard.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/security/class-retired-plugins.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-web-design-project-meta.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-web-design-credential-purge.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-web-design-showcase.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/rest/admin/class-admin-web-design-controller.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/rest/class-web-design-portal-controller.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/rest/class-web-design-digest-controller.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-order-number-format.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-order-addon.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-order-addon-checkout.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-order-addon-shipping.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-order-addon-account.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-order-addon-nudge.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-free-shipping-bar.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-order-label-changes.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-order-template-change.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-order-addon-email-notice.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/rest/class-order-addon-controller.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/rest/class-order-tracking-controller.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/rest/class-contact-controller.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/rest/class-web-design-quote-controller.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/rest/class-web-design-order-controller.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/admin-app/class-admin-app-shortcut.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/admin-app/class-admin-push.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/accounts/class-stay-signed-in.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/accounts/class-email-verification.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/accounts/class-guest-order-linking.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/accounts/class-account-deletion.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/accounts/class-profile-photo.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/legal/class-legal-pages.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/health/class-health-domains.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/health/class-home-screen-help.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/accounts/class-core-email-theme.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/telegram/class-telegram-webhook-secret.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/telegram/class-telegram-settings.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/telegram/class-telegram-client.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/telegram/class-telegram-webhook-sync.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/telegram/class-telegram-faq.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/telegram/class-telegram-order-lookup.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/telegram/class-telegram-template-search.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/telegram/class-telegram-escalation.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/telegram/class-telegram-message-handler.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/telegram/class-telegram-admin-alerts.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/telegram/class-telegram-order-notifications.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/telegram/class-telegram-account-link.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/telegram/class-telegram-callback-handler.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/telegram/class-telegram-login.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/telegram/class-telegram-order-email-badge.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/seo/class-seo-meta-tags.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/seo/class-llms-txt.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/telegram/class-telegram-admin-commands.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/telegram/class-telegram-express-alerts.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/telegram/class-telegram-address-update.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/telegram/class-telegram-unanswered-log.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/telegram/class-telegram-unanswered-digest.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/telegram/class-telegram-chat-orders.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/rest/class-telegram-webhook-controller.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/rest/class-web-chat-controller.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/tracker/class-tracker-crypto.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/tracker/class-tracker-store.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/tracker/class-tracker-usage.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/tracker/class-tracker-medications.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/tracker/class-tracker-compounds.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/tracker/class-tracker-food.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/tracker/class-tracker-schedule.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/tracker/class-tracker-push.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/tracker/class-tracker-shares.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/tracker/class-tracker-reminders.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/tracker/class-tracker-app.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/tracker/class-tracker-feedback.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/rest/admin/class-admin-tracker-feedback-controller.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/calculator/class-calculator-app.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/rest/class-tracker-controller.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/reviews/class-order-reviews.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/reviews/class-review-request.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-payment-reminder.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/rest/class-review-controller.php';
		require_once YEFFOPRINT_CORE_PATH . 'includes/rest/admin/class-admin-review-controller.php';

		new YeffoPrint_Post_Type_Registry();
		new YeffoPrint_Template_Taxonomies();
		new YeffoPrint_Product_Type_Image();
		new YeffoPrint_Template_Meta();
		new YeffoPrint_Commerce_Record_Meta();
		new YeffoPrint_Web_Design_Package_Meta();
		new YeffoPrint_Web_Design_Addon_Meta();
		new YeffoPrint_Sticker_Size_Meta();
		new YeffoPrint_Print_Meta();
		new YeffoPrint_Print_Vault();
		new YeffoPrint_Print_Bins();
		new YeffoPrint_Print_Scan();
		new YeffoPrint_Print_Kit();
		new YeffoPrint_Vault_Photo();
		new YeffoPrint_Label_Color_Meta();
		new YeffoPrint_Label_Svg();
		add_action( 'init', [ 'YeffoPrint_Field_Schema', 'maybe_add_extra_text' ], 32 );
		new YeffoPrint_Customer_Template();
		new YeffoPrint_Design_Ready_Notice();
		new YeffoPrint_Vial_Box_Setup();
		new YeffoPrint_Template_Query();
		new YeffoPrint_Template_Search();
		new YeffoPrint_Template_Schema_Controller();
		new YeffoPrint_Pricing_Controller();
		new YeffoPrint_Qr_Controller();
		new YeffoPrint_Version_Controller();
		new YeffoPrint_Linked_Product();
		new YeffoPrint_Web_Design_Package_Product();
		new YeffoPrint_Cart_Pricing();
		new YeffoPrint_Cart_Quantity_Sync();
		new YeffoPrint_Meta_Pixel();
		new YeffoPrint_Meta_Catalog_Feed();
		new YeffoPrint_Card_Surcharge();
		new YeffoPrint_Card_Surcharge_Blocks_Integration();
		new YeffoPrint_Order_Pay_Address();
		new YeffoPrint_Checkout_Phone_Required();
		new YeffoPrint_Away_Mode_Checkout_Notice();
		new YeffoPrint_International_Duties_Notice();
		new YeffoPrint_Sales_Pause();
		new YeffoPrint_Order_Minimum();
		new YeffoPrint_Order_Delay_Email();
		new YeffoPrint_Holographic_Vinyl();
		new YeffoPrint_Order_Curing_Status();
		new YeffoPrint_Order_Preparing_Status();
		new YeffoPrint_Express_Order();
		new YeffoPrint_Local_Pickup();
		new YeffoPrint_Print_Shipping();
		new YeffoPrint_Print_Parcel();
		new YeffoPrint_Live_Shipping_Rates();
		new YeffoPrint_Shipping_Insurance();
		new YeffoPrint_Production_Time();
		new YeffoPrint_Draft_Order_Retention();
		new YeffoPrint_Away_Mode_Email_Notice();
		new YeffoPrint_Order_Item_Meta();
		new YeffoPrint_Cart_Controller();
		new YeffoPrint_Nonce_Controller();
		new YeffoPrint_Admin_Ping_Controller();
		new YeffoPrint_Admin_Pricing_Controller();
		new YeffoPrint_Admin_Template_Controller();
		new YeffoPrint_Admin_Field_Preset_Controller();
		new YeffoPrint_Admin_Custom_Order_Controller();
		new YeffoPrint_Admin_Proof_Controller();
		new YeffoPrint_Admin_Order_Controller();
		new YeffoPrint_Admin_Label_Changes_Controller();
		new YeffoPrint_Admin_Design_Sheet_Controller();
		new YeffoPrint_Admin_Print_Art_Controller();
		new YeffoPrint_Admin_Order_Actions_Controller();
		new YeffoPrint_Customer_Notes();
		new YeffoPrint_Admin_Customer_Controller();
		new YeffoPrint_Admin_Coupon_Controller();
		new YeffoPrint_Admin_Shippo_Controller();
		new YeffoPrint_Shippo_Webhook_Sync();
		new YeffoPrint_Shippo_Webhook_Controller();
		new YeffoPrint_Admin_Dashboard_Controller();
		new YeffoPrint_Admin_Next_Controller();
		new YeffoPrint_Admin_Payouts_Controller();
		new YeffoPrint_Admin_Disputes_Controller();
		new YeffoPrint_Admin_Sales_Controller();
		new YeffoPrint_Admin_Profit_Controller();
		new YeffoPrint_Order_Costs();
		new YeffoPrint_Admin_Remakes_Controller();
		new YeffoPrint_Admin_Giveaway_Controller();
		new YeffoPrint_Admin_Vault_Designs_Controller();
		new YeffoPrint_Giveaway();
		new YeffoPrint_Giveaway_Prize();
		new YeffoPrint_Filament_Stock();
		new YeffoPrint_Filament_Trays();
		new YeffoPrint_Filament_Orders();
		new YeffoPrint_Admin_Filament_Controller();
		new YeffoPrint_Admin_Pack_Controller();
		new YeffoPrint_Remake_Request_Account();
		new YeffoPrint_Admin_Payments_Controller();
		new YeffoPrint_Messages();
		new YeffoPrint_Pen_Measurements();
		new YeffoPrint_Admin_Messages_Controller();
		new YeffoPrint_Email_Orders();
		new YeffoPrint_Admin_Email_Orders_Controller();
		new YeffoPrint_Admin_Print_Queue_Controller();
		new YeffoPrint_Admin_Push();
		new YeffoPrint_Admin_Settings_Controller();
		new YeffoPrint_Admin_Surcharge_Controller();
		new YeffoPrint_Compound_List();
		new YeffoPrint_Admin_Rewards_Controller();
		new YeffoPrint_Admin_Manual_Order_Controller();
		new YeffoPrint_Custom_Order_Meta();
		new YeffoPrint_Custom_Order_Payment();
		new YeffoPrint_Custom_Order_Controller();
		new YeffoPrint_Custom_Sticker_Controller();
		new YeffoPrint_Sticker_Packs();
		new YeffoPrint_Food_Labels();
		new YeffoPrint_Car_Decals();
		new YeffoPrint_Window_Decals();
		new YeffoPrint_Brand_Bundles();
		new YeffoPrint_Phone_Skins();
		new YeffoPrint_Card_Skins();
		new YeffoPrint_Pen_Wraps();
		new YeffoPrint_Short_Links();
		new YeffoPrint_Coa_Links();
		new YeffoPrint_Qr_Report_Prompt();
		new YeffoPrint_Cap_Stickers();
		new YeffoPrint_Art_Enhancer();
		new YeffoPrint_Logo_Files();
		new YeffoPrint_Print_Product();
		new YeffoPrint_Print_Controller();
		new YeffoPrint_Proof_Approval_Controller();
		new YeffoPrint_Account_Endpoints();
		new YeffoPrint_Brand_Studio();
		new YeffoPrint_Social_Login();
		new YeffoPrint_Rewards();
		new YeffoPrint_Referrals();
		new YeffoPrint_Order_Item_Controller();
		new YeffoPrint_Saved_Design_Controller();
		new YeffoPrint_Guest_Saved_Design();
		new YeffoPrint_Reorder();
		require_once YEFFOPRINT_CORE_PATH . 'includes/accounts/class-restock.php';
		new YeffoPrint_Restock();
		new YeffoPrint_Payment_Webhook_Controller();
		new YeffoPrint_NOWPayments_Webhook_Controller();
		new YeffoPrint_Maintenance_Sub_Meta();
		new YeffoPrint_Stripe_Webhook_Controller();
		new YeffoPrint_Order_Tracking();
		new YeffoPrint_Order_Production_Status();
		new YeffoPrint_Order_Design_Status();
		new YeffoPrint_Order_Shipment_Status();
		new YeffoPrint_Order_Delivery_Status();
		new YeffoPrint_Order_Status_Stepper();
		new YeffoPrint_Order_Shipped_Email();
		new YeffoPrint_Order_Completed_Email();
		new YeffoPrint_Order_Processing_Email();
		new YeffoPrint_Web_Design_Credential_Purge();
		new YeffoPrint_Web_Design_Showcase();
		new YeffoPrint_Admin_Web_Design_Controller();
		new YeffoPrint_Web_Design_Portal_Controller();
		new YeffoPrint_Web_Design_Digest_Controller();
		new YeffoPrint_Order_Number_Format();
		new YeffoPrint_Order_Addon_Checkout();
		new YeffoPrint_Order_Addon_Shipping();
		new YeffoPrint_Order_Addon_Account();
		new YeffoPrint_Order_Addon_Nudge();
		new YeffoPrint_Free_Shipping_Bar();
		new YeffoPrint_Order_Label_Changes();
		new YeffoPrint_Order_Addon_Email_Notice();
		new YeffoPrint_Order_Addon_Controller();
		new YeffoPrint_Order_Tracking_Controller();
		new YeffoPrint_Contact_Controller();
		new YeffoPrint_Web_Design_Quote_Controller();
		new YeffoPrint_Web_Design_Order_Controller();
		new YeffoPrint_Admin_App_Shortcut();
		new YeffoPrint_Stay_Signed_In();
		new YeffoPrint_Email_Verification();
		new YeffoPrint_Guest_Order_Linking();
		new YeffoPrint_Account_Deletion();
		new YeffoPrint_Profile_Photo();
		new YeffoPrint_Legal_Pages();
		new YeffoPrint_Core_Email_Theme();
		new YeffoPrint_Telegram_Webhook_Sync();
		new YeffoPrint_Telegram_Webhook_Controller();
		new YeffoPrint_Web_Chat_Controller();
		new YeffoPrint_Login_Throttle();
		new YeffoPrint_Spam_Guard();
		new YeffoPrint_Post_Author_Guard();
		new YeffoPrint_Retired_Plugins();
		new YeffoPrint_Tracker_Store();
		new YeffoPrint_Tracker_Usage();
		new YeffoPrint_Tracker_Shares();
		new YeffoPrint_Tracker_Reminders();
		new YeffoPrint_Tracker_App();
		new YeffoPrint_Calculator_App();
		new YeffoPrint_Health_Domains();
		new YeffoPrint_Home_Screen_Help();
		new YeffoPrint_Tracker_Controller();
		new YeffoPrint_Telegram_Admin_Alerts();
		new YeffoPrint_Telegram_Order_Notifications();
		new YeffoPrint_Telegram_Login();
		new YeffoPrint_Telegram_Order_Email_Badge();
		new YeffoPrint_Seo_Meta_Tags();
		new YeffoPrint_Llms_Txt();
		new YeffoPrint_Telegram_Unanswered_Log();
		new YeffoPrint_Telegram_Unanswered_Digest();
		new YeffoPrint_Telegram_Chat_Orders();
		new YeffoPrint_Proof_Reminder_Scheduler();
		new YeffoPrint_Telegram_Express_Alerts();
		new YeffoPrint_Abandoned_Carts();
		new YeffoPrint_Admin_Abandoned_Cart_Controller();
		new YeffoPrint_Order_Reviews();
		new YeffoPrint_Store_Stats();
		new YeffoPrint_Review_Request();
		new YeffoPrint_Payment_Reminder();
		new YeffoPrint_Review_Controller();
		new YeffoPrint_Admin_Review_Controller();
		new YeffoPrint_Tracker_Feedback();
		new YeffoPrint_Admin_Tracker_Feedback_Controller();

		// The gateway classes extend \WC_Payment_Gateway directly (a
		// class declaration, not a lazy reference inside a method body)
		// — unlike every other class in this plugin, that means the
		// *file itself* needs WooCommerce's class already resolvable
		// the moment it's require_once'd, not just by the time it's
		// used. Loading them here, inside the one filter WooCommerce
		// itself calls to ask "what gateways exist" (fired from deep
		// inside its own fully-booted payment-gateway registry), is the
		// standard safe pattern — it can never fire before WC_Payment_
		// Gateway exists, regardless of plugin load order edge cases
		// `Requires Plugins: woocommerce` (yeffoprint-core.php) doesn't
		// fully rule out on its own.
		add_filter( 'woocommerce_payment_gateways', static function ( array $gateways ): array {
			require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-manual-payment-gateway.php';
			require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-venmo-gateway.php';
			require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-zelle-gateway.php';
			require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-nowpayments-gateway.php';

			$gateways[] = 'YeffoPrint_Venmo_Gateway';
			$gateways[] = 'YeffoPrint_Zelle_Gateway';
			$gateways[] = 'YeffoPrint_NOWPayments_Gateway';
			return $gateways;
		} );

		// Separate registration for the Checkout *block* (Store API) —
		// found live: the classic WC_Payment_Gateway above worked fine
		// (enabled, saved, even present in the checkout page's initial
		// HTML) but never showed as a selectable option, because this
		// site's Checkout page uses the block, not the classic
		// [woocommerce_checkout] shortcode. Core WooCommerce gateways
		// ship this same registration built into WooCommerce itself,
		// which is why only the custom ones were missing. Same lazy-
		// require reasoning as the filter above — AbstractPaymentMethodType
		// is also a class *declaration* dependency, and this action only
		// ever fires from deep inside WooCommerce Blocks' own bootstrap.
		add_action( 'woocommerce_blocks_payment_method_type_registration', static function ( $registry ): void {
			require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-manual-payment-blocks-support.php';
			require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-venmo-blocks-support.php';
			require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-zelle-blocks-support.php';
			require_once YEFFOPRINT_CORE_PATH . 'includes/woocommerce/class-nowpayments-blocks-support.php';

			$registry->register( new YeffoPrint_Venmo_Blocks_Support() );
			$registry->register( new YeffoPrint_Zelle_Blocks_Support() );
			$registry->register( new YeffoPrint_NOWPayments_Blocks_Support() );
		} );

		// Flush once whenever needed — not just on activation. The
		// activation-hook flag (yeffoprint-core.php) covers a normal
		// install; the version check covers every other real-world
		// deployment path that skips activation entirely (uploading
		// updated plugin files over FTP/hosting file manager, syncing
		// from git, staging→production pushes) — those never fire
		// register_activation_hook, so without this, /shop-labels/ and
		// every custom rewrite rule silently 404 until someone happens
		// to open Settings → Permalinks and hits Save. Runs at priority
		// 20, after every CPT/endpoint has registered its rewrite rules
		// above at the default priority 10, in the same request.
		add_action( 'init', function () {
			$needs_flush = get_option( 'yeffoprint_core_flush_rewrite_rules' )
				|| get_option( 'yeffoprint_core_rewrite_version' ) !== YEFFOPRINT_CORE_VERSION;

			if ( $needs_flush ) {
				flush_rewrite_rules();
				delete_option( 'yeffoprint_core_flush_rewrite_rules' );
				update_option( 'yeffoprint_core_rewrite_version', YEFFOPRINT_CORE_VERSION );
			}
		}, 20 );

		if ( is_admin() ) {
			require_once YEFFOPRINT_CORE_PATH . 'includes/admin-app/class-admin-token-bridge.php';
			require_once YEFFOPRINT_CORE_PATH . 'includes/admin-app/class-admin-app.php';
			new YeffoPrint_Admin_App();

			new YeffoPrint_Admin_Menu();

			require_once YEFFOPRINT_CORE_PATH . 'includes/admin/class-admin-shell.php';
			require_once YEFFOPRINT_CORE_PATH . 'includes/admin/class-template-editor.php';
			require_once YEFFOPRINT_CORE_PATH . 'includes/admin/class-field-preset-editor.php';
			require_once YEFFOPRINT_CORE_PATH . 'includes/admin/class-material-size-editor.php';
			require_once YEFFOPRINT_CORE_PATH . 'includes/admin/class-sticker-size-editor.php';
			require_once YEFFOPRINT_CORE_PATH . 'includes/admin/class-pricing-rule-editor.php';
			require_once YEFFOPRINT_CORE_PATH . 'includes/admin/class-custom-order-editor.php';
			require_once YEFFOPRINT_CORE_PATH . 'includes/admin/class-proof-editor.php';
			require_once YEFFOPRINT_CORE_PATH . 'includes/admin/class-rewards-order-box.php';
			require_once YEFFOPRINT_CORE_PATH . 'includes/admin/class-design-setup-menu.php';
			require_once YEFFOPRINT_CORE_PATH . 'includes/admin/class-web-design-package-editor.php';

			new YeffoPrint_Admin_Shell();
			new YeffoPrint_Template_Editor();
			new YeffoPrint_Field_Preset_Editor();
			new YeffoPrint_Material_Size_Editor();
			new YeffoPrint_Sticker_Size_Editor();
			new YeffoPrint_Pricing_Rule_Editor();
			new YeffoPrint_Custom_Order_Editor();
			new YeffoPrint_Proof_Editor();
			new YeffoPrint_Rewards_Order_Box();
			new YeffoPrint_Design_Setup_Menu();
			new YeffoPrint_Web_Design_Package_Editor();
		}

		if ( defined( 'WP_CLI' ) && WP_CLI ) {
			require_once YEFFOPRINT_CORE_PATH . 'includes/cli/class-seed-command.php';
			require_once YEFFOPRINT_CORE_PATH . 'includes/cli/class-shipping-setup-command.php';
			require_once YEFFOPRINT_CORE_PATH . 'includes/cli/class-pages-setup-command.php';
			require_once YEFFOPRINT_CORE_PATH . 'includes/cli/class-web-design-packages-setup-command.php';
			require_once YEFFOPRINT_CORE_PATH . 'includes/cli/class-web-design-addons-setup-command.php';
			require_once YEFFOPRINT_CORE_PATH . 'includes/cli/class-telegram-setup-command.php';
			require_once YEFFOPRINT_CORE_PATH . 'includes/cli/class-material-guide-backfill-command.php';
			require_once YEFFOPRINT_CORE_PATH . 'includes/cli/class-product-templates-seed-command.php';
			require_once YEFFOPRINT_CORE_PATH . 'includes/cli/class-web-design-order-backfill-command.php';
			( new YeffoPrint_Seed_Command() )->register();
			( new YeffoPrint_Shipping_Setup_Command() )->register();
			( new YeffoPrint_Pages_Setup_Command() )->register();
			( new YeffoPrint_Web_Design_Packages_Setup_Command() )->register();
			( new YeffoPrint_Web_Design_Addons_Setup_Command() )->register();
			( new YeffoPrint_Telegram_Setup_Command() )->register();
			( new YeffoPrint_Material_Guide_Backfill_Command() )->register();
			( new YeffoPrint_Web_Design_Order_Backfill_Command() )->register();
			( new YeffoPrint_Product_Templates_Seed_Command() )->register();
		}
	}
}
