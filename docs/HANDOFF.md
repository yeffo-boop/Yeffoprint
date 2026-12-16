# Current handoff

**Build Brand Studio, Profitability, Remakes, Scan-to-pack · claude/project-thread-j3lrzr restarted from Prod after #538 merged**

Goal (owner 2026-12-16: "I want to build all of this", after mockups in project files mockups/brand-studio-profit/): four features, one PR each, in this order: Profitability, Remakes, Scan-to-pack, Brand Studio.

Closed: Profitability (0.9.35), PR #538 merged 2026-12-16 (dad1631c), starter roll/ink prices by material name (STARTER_ROLLS).
This branch: Remakes (0.9.36). Checked on local WP (SQLite, WooCommerce 11.4, synthetic orders): create from customer request, statuses, cancel removes the Reprint cost, Print runs row, Remakes tab, customer form with photo upload at phone width. Not tested: real email send, live Print run upload of a remake row.
Waiting locally: Scan-to-pack commit (local branch remakes-wip, ffb7cfa6; patch in project files mockups/brand-studio-profit/scan-to-pack.patch). Bump it to the next version when it is applied.
Not this thread: packing slip / station setting (print station thread).
Next step: after the Remakes PR merges, restart the branch from Prod, apply Scan-to-pack, open its PR; build Brand Studio (configurator prefill of brand name, colors, logo field).
