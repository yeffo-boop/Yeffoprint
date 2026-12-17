# Current handoff

**Remakes close when their label is bought (plugin 0.9.48) · claude/project-thread-6kjjyb from Prod 75ff1a1c · PR open**

Goal (owner 2026-12-17: "The remake orders don't disappear off the today screen even after I mark them shipped by printing a label"): buying a shipping label should mark the order's open remakes Shipped so they leave Today.

Done: class-order-remakes.php ship_open() + last_label_time(); class-admin-shippo-controller.php buy_label() calls ship_open() before saving (covers the Ship screen and station auto-ship); class-admin-next-controller.php open_remakes() backfills remakes that already had a live label bought after they were created.
Checks: php -l, git diff --check, site-check (see PR). Not tested on a real WordPress install.
Next step: after merge, check /wp-json/yeffoprint-core/v1/version shows 0.9.48 and that Today no longer lists remakes whose label was bought (YP-1140-R1 had one).
