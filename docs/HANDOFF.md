# Current handoff

**Create Order: several template batches on one order (plugin 0.9.52) · claude/project-thread-xl4wb4 from Prod e269d7d7 · PR, Jeff said merge**

Goal (owner 2026-12-17): in Create Order he couldn't add one customer design in 10mL and 10mL Shorty on the same order.
Done: views/manual-order.js "+ Add another batch" (saved batches list with Edit/Remove, pooled price preview, submit sends templates: [...]); class-manual-order-creator.php validate_groups() reads templates[] plus the old template key.
Checks: php -l, node --check, git diff --check, site-check (0 failures). The new view was injected into the live dashboard: two batches (10mL + Shorty) priced and the submit body carried both (submit intercepted, no order made). Server create with templates[] not run on a test WordPress.
Next step: after merge, check /version shows 0.9.52; then Jeff wants Create Order reworked (it's clunky): mockups first.
