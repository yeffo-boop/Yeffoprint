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
- Ship-size perf panels (0.9.40): Print runs lay each order on its own panel(s), up to 5.5 x 8.5" to fit the 6x10 bubble mailers (label-print.js panelPages, PANEL_DEFAULTS; one panel width per run, 3.5-5.5", chosen for least roll; rows only as tall as their fullest panel). A PerfCutContour box goes around each page's block and single perf lines run box edge to box edge between panels, never a box per panel, so nothing is cut twice. Each panel has its order line, "1 of 3" when an order needs more panels, and the Scan-to-pack barcode. Switch in the Print plan box (localStorage ypPrintRunPanels, default on). Labels too big for a panel fall back to the plain sheet. The Production view's single-order sheets are unchanged.
- Print station (0.9.38, station app 2.0.0): the Windows app built from station-app/ (C#, .NET Framework 4.8 WinForms, one exe; see station-app/README.md) prints labels (SumatraPDF), VersaWorks sheets and 4x6 packing slips, reads a USB scanner in serial (COM) mode, and runs Scan-to-pack with its station key. Once a box is fully checked it asks GET admin/next/pack/{id}/ship (woocommerce/class-station-auto-ship.php) and, after an 8-second countdown, POSTs it to buy the Shippo label (YeffoPrint_Admin_Shippo_Controller::buy_label) and queue it for the label printer. Auto-buy is off until switched on on the Print station page (setup auto_ship, auto_ship_max). The .github/workflows/station-app.yml workflow publishes release station-v<Version> on Prod; /station/app (APP_VERSION) points the installer and the app's hourly update at it, so bump both together. App 2.1.0 (0.9.41) adds a Print tab: the real dashboard (Print runs, order pages, Ship screen) in WebView2 inside the app (DashboardView.cs; WebView2 DLLs embedded in the exe, sign-in kept in WebView2Data next to it), so picking orders and Send to VersaWorks need no browser; same-site pop-outs open in app windows, other links in the browser. The PowerShell script (station/YeffoPrint-Station.ps1 1.1.0) is still served at /station/script as a fallback; the install line now installs the app. A paid order queues one 'slip' job (order meta _yp_station_slip_queued); lines come from includes/woocommerce/class-packing-slip-lines.php; the app adds a Code 128 "P<order id>" barcode at the top.
- Template live preview (0.9.30): only SVG templates draw the customer's text. A template with only a flat PNG shows the picture plus a "sample text" note; the old PNG text overlay and its Settings switch (live_preview_enabled) are gone.
- Profitability (0.9.35): Today › Profitability and Settings › Costs (next/profit.js, woocommerce/class-order-costs.php, rest/admin/class-admin-profit-controller.php). Recorded costs: Shippo label price saved at purchase (_yp_postage_costs, from the rate amount the Ship screen sends), WooPayments _wcpay_transaction_fee, staff-logged reprints/waste (_yp_cost_extras) and typed labor minutes. Everything else is estimated from the yeffoprint_cost_settings option by printed area; rates freeze onto the order (_yp_cost_rates) when it ships. Orders shipped before 0.9.35 have no saved postage, so postage is estimated from shipping charged minus the $1 markup.
- Remakes (0.9.36): order page Remakes card, Orders › Remakes (next/remakes.js, woocommerce/class-order-remakes.php, rest/admin/class-admin-remakes-controller.php). A remake lives on the original order (_yp_remakes, ids R1, R2) and reprints its frozen design keys; waiting remakes join Print runs as "#1188-R1" rows (print-runs?remakes=1). When we or a carrier pay, the cost is logged as a Reprint extra (ref = remake id) for Profitability; cancelling removes it. Customers ask from My Account view-order on shipped/completed orders for 60 days (class-remake-request-account.php, POST remake-request, photos in uploads/yp-remakes), stored in _yp_remake_requests with an owner push.
- Scan-to-pack (0.9.37): Orders › Pack (next/pack.js, rest/admin/class-admin-pack-controller.php). Print run sheets put a Code 128 barcode "P<order id>:<MATERIAL>" (first 6 letters/digits) at the right end of each order's header line (label-print.js packCode/code128, page.rects). Scanning one (USB scanner or BarcodeDetector camera) or typing an order number opens the box (root + paid add-ons), ticks that order's labels on that material; other items and the packing slip are taps. Progress saves to _yp_pack on the root order; "packed"/"packed short" adds an order note. Remake rows have no barcode.
- Brand Studio (0.9.39): My Account › Brand Studio (accounts/class-brand-studio.php, assets/frontend/brand-studio.js/.css). Brands live in user meta _yp_brands (ids b1, b2; first is default; max 12): name, logo value (same CODE|spot|size|color format as the logo field), bg/text/accent hex, QR link, batch prefix, usual material. Signed-in template pages get window.ypBrands; configurator.js starts a fresh design (not edit/reorder/saved) in the active brand from ?brand=, then localStorage ypActiveBrand, then the default, and shows a "Showing as" picker (Original colors = ?brand=none). Colors map to color_choice targets background/text and the first part/layer; the logo goes to the template's matching logo spot or its first one. cart/add takes brand_id and stores the brand name (cart key yp_brand_name); checkout writes item meta _yp_brand_name, which the order page and production view already read. Edit in cart keeps a batch's brand. Customer designs and past orders are untouched.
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

## Smart restock (0.9.33)

- Core accounts/class-restock-history.php groups the latest 100 relevant WooCommerce orders per account by published accessible template, variant batch excluding quantity, size and finish. Three consistent completed purchases enable a quantity-adjusted prediction. In-flight purchases hold prompts. Refunded orders are excluded. Custom requests and guest orders without an account link are outside this model.
- accounts/class-restock.php and restock-panel.php power My Account, order detail links, homepage and YeffoBot prompts. Review opens the existing order-item configurator. Per-design preferences live in user meta _yp_restock_v1. External reminders require explicit enrollment and production environment. Daily WP-Cron yp_restock_daily batches ten accounts with yp_restock_continue. Verify real scheduler health before enabling delivery. Check tools/restock-test.php with site-check.
- Customers → Customer retention opens the native #/retention view with a manage_options REST endpoint. Figures are per page of accounts. A matching completed line within 14 days counts once against the most recent reminder. Sales are in store currency, excluding tax and shipping. Message history is capped at 30 per design.

The 3D Prints homepage tile in patterns/home-grid.php uses photo-vial-cases.webp. Keep the single left latch and two right latches visible when cropping in brand-showcase.css.

The storefront header SVG stripes loop every three seconds in yeffoprint/assets/css/global.css. Reduced motion keeps the logo static.
