# Current handoff

**International auto-buy at the station (plugin 0.9.66) · claude/project-thread-17w9tz from Prod c2799948 · merged #573, live 0.9.66 · CLOSED**

Goal (owner 2026-12-18): packing an international order told him to use the Ship screen's customs form. His customs go electronically, so auto-buy should handle them.
Done: yeffoprint-core/includes/woocommerce/class-station-auto-ship.php quote() rates international boxes with customs() (same defaults the Ship screen prefills); holds only for no item value or over $2,500; Shippo address check is US only. buy() adds an order note if the carrier didn't confirm a paperless invoice. Print station page hint updated (next.js). Station app blurb (MainForm.cs) left as is until the next app release.
Checks: php -l, node --check, git diff --check, site-check (0 failures). Not tested against real Shippo or the station.
Next step: owner merges, then packs the next international order and checks the label prints by itself.
