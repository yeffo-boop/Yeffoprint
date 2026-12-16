# Current handoff

**Remakes in Today's queue (plugin 0.9.47) · claude/project-thread-6kjjyb from Prod 917005ed · PR open**

Goal (owner 2026-12-16: "They need to show up in the queue on the today screen"): waiting remakes (created for YP-1140, YP-950, YP-1054) weren't in Today's "Your queue" because they live on shipped orders.

Done: class-admin-next-controller.php get_board adds `remakes` (open_remakes(): status print/ready). next.js queueItems() adds kind 'remake' items: print → "Print remake #N" linking #/print-runs; ready → "Ship remake #N" linking the order page.
Checks: php -l, node --check, git diff --check, site-check (see PR). Not tested on a real WordPress install.
Next step: after merge, check /wp-json/yeffoprint-core/v1/version shows 0.9.47 and that Today lists the three remakes.
