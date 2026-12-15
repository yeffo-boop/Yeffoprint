# Current handoff

**Release 0.9.27 · claude/project-thread-7skhgq from 915bc5d0**

- Fix: Today's Shipped Packages list was capped at 25 orders, oldest first, with no way to see the rest. It now loads up to 300 orders newest first, shows 10 rows and a "Show all N packages" button, and says "Showing the newest X of Y" if the cap is ever hit. Files: includes/rest/admin/class-admin-dashboard-controller.php (shipped_orders_total added), assets/admin-app/app.js, records.css.
- Checks: php -l, node --check, git diff --check, `node tools/site-check.cjs --require-php` passed. Skipped: no WordPress test site here, so the panel was not clicked through. Verify on the live Today screen after merge.
- Open separately: admin redesign/material batching mockups in /mnt/project-files/mockups/production-batching/ await the owner's pick. No code for them yet.
- Next action: after merge, check /wp-json/yeffoprint-core/v1/version shows 0.9.27 and open Today with more than 10 shipped packages.
