# Current handoff

**Brand Studio (0.9.38) · claude/project-thread-j3lrzr restarted from Prod after #544 merged**

Goal (owner 2026-12-16: "I want to build all of this", mockups in project files mockups/brand-studio-profit/ 1a-1d): last of four features (Profitability #538, Remakes #543, Scan-to-pack #544 all merged and live).

This branch: My Account › Brand Studio (list + editor with logo upload, colors, QR link, batch prefix, usual material), template page prefill and "Showing as" picker, brand name on cart line and order item (_yp_brand_name). See docs/SITE.md "Brand Studio".
Checked on local WP (SQLite): create brand with uploaded logo, list card, template page prefill (bg/text/accent, logo top-right, LOT prefix, QR, Holographic), cart/add payload brand_id, cart shows Brand row, checkout line-item hook writes _yp_brand_name (and keeps an existing one). site-check 0 failures.
Not tested: real checkout end to end, phone layout, templates without SVG (PNG-only templates only get colors via color dots), Brand usage counts on real orders.
Next step: owner review of the PR; merge only on his "merge".
