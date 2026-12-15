# YeffoDesign integration guide

Reviewed against Prod e35b573 on December 14, 2026. Paths below start in yeffoprint-core/includes/ unless specified. Follow current code when it changes. Check with the owner before changing a disputed business rule.

## Trace a change before writing code

1. Start with the user action in yeffoprint/assets/js/ or yeffoprint-core/assets/. Find the script registration in yeffoprint/functions.php or admin-app/class-admin-app.php. Check route-specific loading, localized settings, CSS and dependencies. The asset helpers use file content hashes. A plugin version bump alone does not verify what a browser loaded.
2. Search the endpoint in rest/ and rest/admin/ and follow registration in class-yeffoprint-core.php. For example, run these from the root.

       git grep -nF '/cart/add' -- yeffoprint yeffoprint-core
       git grep -nF '_yp_variants' -- yeffoprint yeffoprint-core
       git grep -nF 'yeffoprint_proof_approved' -- yeffoprint-core

3. Follow writes through session, checkout and saved metadata. Locate readers in admin, emails, reorders, print and customer pages. New optional fields need defaults for old records. Preserve WooCommerce CRUD and existing authorization. Use a staging fixture with outbound services disabled.
4. Run the offline checks below and the relevant staging scenarios. Record evidence, remaining gaps and the next step in HANDOFF.md.

## Template, cart and price

- The configurator obtains /templates/{id}/configurator under yeffoprint-core/v1. Trace schema/class-field-schema.php, theme configurator.js, label-designer.js, label-pickers.js and label-proofing.js. Align allowed fields, preview and server sanitization. Check saved designs, uploads/class-logo-files.php and customer template assignments when changing artwork.
- rest/class-cart-controller.php handles /cart/add. A template batch has one line with yp_variants and yp_total_quantity equal to the sum of variant quantities. Custom Design can have multiple label rows linked by yp_custom_order_id plus a fee line without a batch quantity. See woocommerce/class-cart-item-keys.php. Matching boxes and caps have separate add logic suppressed on edits.
- Compare /pricing/calculate and /pricing/calculate-sticker with woocommerce/class-cart-pricing.php and pricing/class-pricing-rule.php. The edit preview uses exclude_cart_item_key. The add request uses edit_key. Discount the base, then add size and material adjustments. A fixed tier sets the resulting base. Check the line total as well as the displayed unit price. Custom dimensions can override the base. Never assume the default price is the live setting.
- Pen wraps have separate tiers. Sticker sheets count quantity times per_sheet for sticker tiers. Packs, car decals, phone skins and food statement pieces have exclusions in combined_sticker_quantity(). 3D prints use post-types/class-print-meta.php. Check each product branch before changing a shared quantity or unit price. Meta Pixel also uses unit_price_for_cart_item().

### Two review findings

**Mixed carts.** ARCHITECTURE.md describes independent pools. Current combined_label_quantity() sums TOTAL_QTY except wraps and the excluded edit key. A fixture with 60 template labels, 30 custom labels and 20 die-cut stickers produces a label tier quantity of 110 and a sticker tier quantity of 20. The same direction is explicit in custom-orders/class-manual-order-creator.php (group_label_quantity and add_groups) and assets/admin-app/views/manual-order.js in the plugin. The test records existing behavior. Confirm the intended rule before changing pricing. If changed, update previews, staff additions to unpaid orders, cart totals, checkout snapshots, tests and documentation together.

**Failed edits.** In rest/class-cart-controller.php, add() removes the target before calling add_to_cart(). The false return path reports an error without an explicit restore. This is a code-review risk. On staging, reject the replacement through a test WooCommerce validation filter, reload the session and check that the original batch survives without duplicate add-ons. No production reproduction attempted.

## Checkout, proofs and customer edits

- woocommerce/class-order-item-meta.php snapshots line items on woocommerce_checkout_create_order_line_item. Inspect _yp_template_snapshot, _yp_variants, _yp_size_snapshot, _yp_material_snapshot, _yp_batch_quantity and _yp_pricing_snapshot. Custom rows may instead need _yp_row_values and _yp_batch_row_index. Check the manual creator's apply() calls and class-reorder.php.
- class-order-label-changes.php permits customer requests in pending, on-hold, processing or failed with editable lines and no shipment. Staff can also edit in-production before shipment. Old snapshots can borrow a live logo field and freeze it on save. Compare order-change-page.php, rest/admin/class-admin-label-changes-controller.php and the production editor. Verify one batch updates together and a different batch remains unchanged.
- custom-orders/class-custom-order-payment.php links paid orders on payment completion, processing or completion. Check duplicate callbacks and cancellation cleanup. rest/class-proof-approval-controller.php handles approval and change requests. Check reminders and yeffoprint_proof_approved listeners. Web design has separate agreement, staging, project metadata, in-design status and maintenance/ Stripe paths.
- Check classic and Store API checkout hooks. Trace partial payments in woocommerce/class-partial-payments.php through _yp_amount_received, _yp_payments_received and balance emails. Test a synthetic second payment, an ignored duplicate notification and a final balance of zero. Use sandbox gateways and a mail sink.

## Production, shipping and follow-on effects

- woocommerce/class-production-time.php stores _yp_promised_ship_date and handles later payment once via _yp_promise_from_paid. Proof-dependent orders can wait for approval. Test a weekend, closed date, delayed payment and repeat order save. Compare customer promise, production board and alert timing.
- Staff use the shared admin-app/app.js and views/ plus next/next.js under plugin assets. Check both interfaces. Trace woocommerce/class-order-design-sheet.php, next/design-sheet.js, next/label-print.js, woocommerce/class-cut-pdf.php, rest/admin/class-admin-print-queue-controller.php and station/YeffoPrint-Station.ps1. Compare a multi-page PDF with source dimensions, material, cut paths, header clearance and quantity. Use an isolated output folder and no connected printer.
- woocommerce/class-order-addon.php links to a root with _yp_ship_with_order_id. Customer maximum is two add-ons. Active statuses include processing, in-production and curing. Check ownership, eligibility and shipping fees on the root and linked orders. Staff additions have separate logic.
- class-order-shipment-status.php watches saved shipment data. class-order-delivery-status.php records the shipment fingerprint before completing an order when every package is delivered. Simulate two shipments, one delivered, then both. Re-save to check completion sticks. Verify class-order-status-stepper.php, notifications and rewards/class-referrals.php. Multiple shipped/completed/delivered hooks must not pay the referrer twice.
- Check cron configuration for delivery sweeps, proof reminders and alerts. See docs/deploy-setup.md and wp-content/mu-plugins/disable-wp-cron.php. Repository presence does not establish server scheduling.

## Access, devices and other consumers

- Check each route's actual permission callback. In rest/class-rest-security.php guest_or_nonced_write permits guests and checks X-WP-Nonce for authenticated users. admin_write requires manage_options and a REST nonce. For private records check ownership or the specific link access mechanism too. Test guest, owner, another account, staff and expired session on staging.
- Review accounts/ for guest order linking and account deletion, messages/ and telegram/ for additional communication paths, uploads/ for artwork storage, and seo/ plus woocommerce/class-meta-catalog-feed.php for public listings. Check previews, search and feeds when retiring or hiding products. Avoid real customer data in logs and tests.
- Tracker changes reach both mobile apps through tracker-android/capacitor.config.json. Trace plugin assets/tracker/tracker.js, tracker-es.js and sw.js through rest/class-tracker-controller.php and tracker/class-tracker-store.php. Review record kinds, size limits, encryption, sharing and reminder scheduling. Test signed-out to signed-in transition, offline reconnect, account switch and duplicate notifications with synthetic data. Check cached clients against new responses. See docs/dose-tracker.md and tracker-android/README.md.

## Validation and release

Run `node tools/site-check.cjs --require-php` from the root with Node 20+ and PHP CLI. It checks local Git whitespace, the top-level theme and core plugin PHP, JavaScript and JSON, a standalone pricing fixture and tracker barcode, cycle and import tests. It detects Homebrew php@8.3 if php is missing from PATH. The cart fixture uses simulated WordPress metadata and a minimal cart. No database, browser, native build or live payment is tested.

For storefront changes, use a staging WordPress and WooCommerce installation with matching plugins, settings and PHP, synthetic accounts, isolated uploads and disabled external side effects. At mobile and desktop widths compare guest and signed-in flows. Add two identical batches, edit one across a tier boundary, refresh, check drawer and checkout totals, then inspect a test order, email preview and production output. Include an older order missing any new fields.

After an authorized release, compare the public /wp-json/yeffoprint-core/v1/version commit with the first seven characters of the merged Prod SHA. Verify the changed page separately in a fresh session. A matching SHA alone does not confirm cached assets, database settings or scheduled jobs. The plugin header and runtime constant differ at this baseline (0.9.22 and 0.9.25).
