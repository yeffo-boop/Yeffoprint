# Current handoff

**Admin rebuild (0.9.58 step 1 live; step 2 Home = 0.9.59) · claude/project-thread-5zzdyz, restarted from Prod after each merge**

Goal (owner 2026-12-18): rebuild the clunky admin per the approved mockup (7 places, one PR per step: 1 shell, 2 Home, 3 Orders views + Shipped tracking, 4 Order page, 5 Print floor, 6 Customers/Money/Catalog/Settings, 7 Station app 3.0). No lost functionality.
Done in step 1: app.js NEXT_TABS / NEXT_MORE / renderMore, phone bar Home/Orders/+/Floor/More, next.css sidebar; next.js hasLabels(): orders with labels link to Print runs, others keep "Mark in production"; board payload label_totals.
Keep (owner): delay email, Rewards, Email Orders + Telegram + paste. Also keep card surcharge (live pay-later fee) and Print station Recent jobs until step 7 moves reprint into the app.
Checks: node --check, php -l, site-check (0 failures), static browser harness with mocked REST (desktop + phone). Not tested on real WordPress.
Step 2 (Home): Up next + Inbox split, On the way title, Dose Tracker under Money. Owner (2026-12-17 9:27 PM PT) authorized merging each remaining step once checks pass.
Step 3 (0.9.60, live): Orders › Shipped tracking view. Step 4 (0.9.61): order page tabs, Next step + More, Print-ready files tab.
Step 5 (0.9.62): Print floor steps strip, Production view points to Print runs (single-order send kept for one-offs).
Step 6 (0.9.63): Settings search + groups, Money › Payouts.
Next step: after merge check /version, then step 7 (station app 3.0: logo theme, Admin tab, Recent jobs + reprint in the app, then drop the web Recent jobs card). Station app needs a version bump in station-app + /station/app APP_VERSION together.
