# Current handoff

**Dark admin rebuild · claude/project-thread-7skhgq from 09a012e9 (0.9.27 live)**

Goal (owner approved 2026-12-14, mockups in project files mockups/production-batching/): full dark admin app matching the dark storefront, a Print runs tab that batches several orders' labels by material into one sheet per vinyl (order header + cut line per order, Holo last), and these removals:
1. Today: drop old dashboard panels (stat tiles, Needs attention, Pending Orders, Pending Proofs, Awaiting Approval, Maintenance). Keep queue, Ship today, KPIs, Shipped Packages, Web Design milestones, Payouts.
2. Maintenance Subscribers screen (no records ever).
3. Old pop-out order window: move its actions onto #/order/{id}.
4. Chrome print station page, replaced by the Windows station script (#523).
5. Proofs list: fold into the order page.
6. /peptide-calculator/ page: send to the tracker Calculator tab.
7. Duplicate wp-admin pages (Rewards, Card Surcharge, classic editors).
8. Classic sidebar shell + old PNG live preview code.

Constraints: no deploy or merge without the owner's "merge". Historical orders and print files must keep working. One PDF per material, labels never rotated, gap >= 3mm.
Local test site: WordPress + SQLite + WooCommerce in /tmp/wp (not committed), php -S localhost:8099.
Done (commits on branch): dark theme; Today cleanup + Maintenance removed; Print runs tab (next/print-runs.js, GET /admin/print-runs?ids=, sheet jobs accept order_ids, sheetPdf items[].group headers, YP.sheetTools from design-sheet.js); pop-out order window retired (app.js YP.embedWcOrderDetail inline on #/order/{id} "Status, payments & editing", YP.openWcOrderDrawer routes to the order page); Proofs list removed (earlier proofs listed on the order page proof card); classic Rewards + Card Surcharge wp-admin pages removed; classic sidebar shell markup removed from app.js; Chrome browser station kept only as a collapsed backup on Print station (Windows script not yet proven on the print PC); /peptide-calculator/ 302s to /tracker/?tab=calc (tracker.js reads ?tab=calc), links updated. Version 0.9.29 (0.9.28 went to the post author guard, #532, merged into this branch). site-check 464/0.
Left on purpose: CPT classic editors (meta box save handlers not traced), storefront PNG live preview code in theme configurator.js (customer-facing; needs its own careful pass).
Pending owner: "merge" on the PR; 5x9 perf ship panels (PerfCutContour grid lines, 1mm cut / 5mm bridge) after his test strip (project files print-files/perf-test/).
Next step: wait for owner review; then perf panels option in Print runs.
