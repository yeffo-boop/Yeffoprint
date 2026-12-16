# Current handoff

**Brand Studio (0.9.39) · claude/project-thread-j3lrzr, merged Prod (station app 0.9.38) into it**

Goal (owner 2026-12-16: "I want to build all of this", mockups in project files mockups/brand-studio-profit/ 1a-1d): last of four features (Profitability #538, Remakes #543, Scan-to-pack #544 merged and live).

This branch (PR #546): My Account › Brand Studio, template page prefill and "Showing as" picker, brand name on cart line and order item (_yp_brand_name). See docs/SITE.md "Brand Studio".
Checked on local WP: create brand with uploaded logo, list card, template prefill, cart/add brand_id, cart Brand row, checkout line-item hook. site-check 0 failures.
Not tested: real checkout end to end, phone layout, PNG-only templates.
Station app (PR #545, 0.9.38) is a separate thread: see its notes in docs/SITE.md "Print station".
Next step: after merge, check /version shows 0.9.39.
