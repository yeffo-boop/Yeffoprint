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
Next step: theme pass on next.css with screenshots.
