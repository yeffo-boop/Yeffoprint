# Current handoff

**Admin rebuild step 1: side menu + Send-to-printer cleanup (plugin 0.9.58) · claude/project-thread-5zzdyz from Prod 8fbee75f · PR open**

Goal (owner 2026-12-18): rebuild the clunky admin per the approved mockup (7 places, one PR per step: 1 shell, 2 Home, 3 Orders views + Shipped tracking, 4 Order page, 5 Print floor, 6 Customers/Money/Catalog/Settings, 7 Station app 3.0). No lost functionality.
Done in step 1: app.js NEXT_TABS / NEXT_MORE / renderMore, phone bar Home/Orders/+/Floor/More, next.css sidebar; next.js hasLabels(): orders with labels link to Print runs, others keep "Mark in production"; board payload label_totals.
Keep (owner): delay email, Rewards, Email Orders + Telegram + paste. Also keep card surcharge (live pay-later fee) and Print station Recent jobs until step 7 moves reprint into the app.
Checks: node --check, php -l, site-check (0 failures), static browser harness with mocked REST (desktop + phone). Not tested on real WordPress.
Next step: after merge, check /version shows 0.9.58, then step 2 (Home).
