# YeffoDesign.com developer guide

YeffoDesign is the customer-facing brand. The GitHub repository is yeffo-boop/Yeffoprint. Keep existing YeffoPrint identifiers, paths and data keys compatible. The store runs on WordPress and WooCommerce. The core plugin declares WordPress 6.4+ and PHP 8.0+.

## Where to edit

| Work | Start here |
| --- | --- |
| Storefront, navigation, gallery, styles | yeffoprint/ contains the block theme. Check theme.json, templates/, parts/, patterns/, blocks/, assets/ and woocommerce/ overrides. |
| Business rules and hooks | yeffoprint-core/yeffoprint-core.php loads the plugin. Trace registration in includes/class-yeffoprint-core.php. Business logic must survive a theme switch. |
| Design to order | Under yeffoprint-core/includes/, follow post-types/, schema/class-field-schema.php, configurator/, pricing/ and woocommerce/. Check cart-pricing, cart-item-keys and order-item-meta together when changing options. |
| Proofs and fulfillment | Check includes/custom-orders/, uploads/, admin-app/, assets/admin-app/next/ and includes/woocommerce/. For logo edits trace class-order-label-changes.php and order-change-page.php. Print station code lives in station/. These paths are relative to yeffoprint-core/. |
| Customer tools | Accounts, rewards and reviews live under yeffoprint-core/includes/. The /tracker/ web app uses includes/tracker/, includes/rest/class-tracker-controller.php and assets/tracker/ in that plugin. Read docs/dose-tracker.md for sign-in and storage behavior. |

For a label change, trace the design from the template through customization, batch quantities, server pricing, cart, saved order, proofs and printed output. Older orders may have frozen fields that differ from today's template. Test an older order and a new multi-label batch with synthetic data. Check both customer and production views.

## Deployment and evidence

- docs/deploy-setup.md describes symlinks to the **top-level** theme and plugin. Avoid editing duplicate copies under wp-content/themes or plugins. Check wp-content/mu-plugins separately for site-wide behavior.
- deploy/pull-and-deploy.sh tracks **Prod** and hard-resets the server clone. Never use it to refresh a development checkout. Verify live state separately. Git cannot show current WordPress settings, uploads, orders or server cron state.
- Read docs/PROJECT_SPEC.md for intent. Search docs/ARCHITECTURE.md by feature for decisions, then verify against current code and recent commits. See docs/backup-setup.md and docs/venmo-zelle-setup.md for operations.
- Admin app (0.9.29): dark theme; Orders › Print runs batches ready orders by vinyl into one sheet per material (next/print-runs.js); the old pop-out order window and Proofs list are folded into the order page; /peptide-calculator/ redirects to /tracker/?tab=calc.
- Print station (0.9.31): only the Windows station script (yeffoprint-core/station/) prints labels and VersaWorks sheets; the Chrome browser station is gone.
- Template live preview (0.9.30): only SVG templates draw the customer's text. A template with only a flat PNG shows the picture plus a "sample text" note; the old PNG text overlay and its Settings switch (live_preview_enabled) are gone.
- Profitability (0.9.32): Today › Profitability and Settings › Costs (next/profit.js, woocommerce/class-order-costs.php, rest/admin/class-admin-profit-controller.php). Recorded costs: Shippo label price saved at purchase (_yp_postage_costs, from the rate amount the Ship screen sends), WooPayments _wcpay_transaction_fee, staff-logged reprints/waste (_yp_cost_extras) and typed labor minutes. Everything else is estimated from the yeffoprint_cost_settings option by printed area; rates freeze onto the order (_yp_cost_rates) when it ships. Orders shipped before 0.9.32 have no saved postage, so postage is estimated from shipping charged minus the $1 markup.
- Recent work through 7f8e1427 includes order logo replacement (#527), print sheet headers (#525), phone skins marked Coming soon (#524), and Windows print station integration (#523). Check current feature visibility before promising availability.

## Post authors

Customers must never author store content: WordPress emails a post's author on approved comments (with commenter email and IP). yeffoprint-core/includes/security/class-post-author-guard.php reassigns any non-customer-owned post type to the site owner. A new post type that customers own via post_author must be added to its CUSTOMER_OWNED list.

## Verification

Run git diff --check, php -l on changed PHP files and node --check on changed classic JavaScript. Exercise affected flows on a test WordPress installation. For tracker changes run each of the following and check output for skipped PHP coverage.

    node tools/tracker-barcode-test.js
    node tools/tracker-cycle-test.js
    node tools/tracker-import-test.js

These tests do not cover storefront checkout, payment, order editing or printing. The iOS workflows do not validate the store.

See [Integration guide](INTEGRATION.md) for cross-feature rules, staging checks and the mixed-cart pricing discrepancy. Run `node tools/site-check.cjs --require-php` for offline validation, including the cart fixture.
