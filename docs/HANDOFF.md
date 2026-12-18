# Current handoff

**Create Order rework, A + paste box (plugin 0.9.54) · claude/project-thread-sl4xbb from Prod 27bdcf2a · PR open, waiting on Jeff**

Goal (owner 2026-12-17): Create Order was clunky. Jeff picked mockup A + C's paste box (project files mockups/create-order/), and asked to keep every item type and the design fee waiver.
Done: views/manual-order.js two-column layout (render(), bindLayout(), addItem(), renderSummary(), fillFromPaste()); shipping panel as a ship-to summary that opens the fields; size/material chips; batches as cards; applyEmailOrder() puts other template designs/sizes into batches and adds to what's typed; new POST admin/manual-orders/read-text (class-admin-manual-order-controller.php); reader items carry size_name/material_name. CSS at the end of records.css (.yp-mo--v2).
Checks: php -l, node --check, git diff --check, site-check (0 failures). Static harness (mocked REST, real CSS) drove: customer pick, their design, two template batches, custom design + waive fee, sticker, shipping, submit payload; paste fill; add-to-order with web design; phone width. Not run on a real WordPress, and the paste box's Claude call wasn't run live.
Next step: after merge, check /version shows 0.9.54 and try one paste on the live dashboard.
