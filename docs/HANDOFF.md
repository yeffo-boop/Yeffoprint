# Current handoff

**Auto-advance order status from print and ship (plugin 0.9.45) · claude/project-thread-5fusi3 from Prod c7668109 · PR open, awaiting owner review**

Goal (owner 2026-12-16: "When I send an order to versaworks can the status of the order move to in production? Then when all parts are sent to versaworks change status to 'preparing for shipment' then when the shipping label is printed it will change to shipped?"). Owner picked: orders with stickers/3D prints/other items stay In Production until moved by hand.

Done: class-order-preparing-status.php (status 'preparing', "Preparing for Shipment"), class-order-print-progress.php (_yp_sent_labels, advance), print queue stores sent_keys per sheet job and records on upload complete, Production view / Print runs / Print-ready art send label keys, Print runs keep In Production orders with unsent labels and reload after a send, board column + progress + pills, status added to every open/paid status list, Shipped now also from Preparing. See docs/SITE.md "Status from printing (0.9.45)".
Checks: php -l, node --check, git diff --check, site-check --require-php (0 failures), PHP CLI harness of record()/advance() with stubs (first send, all sent, other items stay, holo to Curing, shipped untouched).
Not tested: a real WordPress install (status registration/ordering, REST sends), real station.
Next step: owner reviews; after merge check /wp-json/yeffoprint-core/v1/version, then send one real order's sheets and watch the status.
