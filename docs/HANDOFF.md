# Current handoff

**Reload the dashboard after a deploy (plugin 0.9.68) · claude/project-thread-rqgtw2 from Prod · PR open**

Goal (owner 2026-12-18 evening): after PR 574 (17.75" default) went live, a send from an order's Production view used 3 panels across but Print runs still used 2. Same code and settings (tools.printSettings); the Print runs tab in the station app had been open since before the deploy, so it ran the old script (pop-outs load fresh).
Done: class-admin-app.php localizes pluginVersion; app.js checkForUpdate() (route, visibilitychange, 10-min interval) fetches GET version and, when the plugin version differs, shows a Reload now bar and reloads on the next navigation.
Checks: node --check, php -l, site-check, harness (3 orders 10mL: 12" = 2 across 35.3", 17.75" = 3 across 21.5"). Not run in a browser.
Next step: after merge, check /version; Jeff reloads the station Print tab once.
