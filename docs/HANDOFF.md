# Current handoff

**$10 order minimum at checkout (plugin 0.9.46) · claude/project-thread-ehqo58 from Prod 41a39450 · PR open, awaiting owner review**

Goal (owner 2026-12-16: "What kind of item minimum do I need to set to remain profitable always"; picked "$10 in items"). Analysis: Profitability uses default cost settings (Settings › Costs never saved); fixed cost per order about $3.65 (8 min labor at $24/h, $0.87 box, $0.30 card fee, less $1 shipping markup), each $0.35 label earns about $0.30, break-even about 13 labels.

Done: class-order-minimum.php (Store API checkout RouteException, Store API cart errors, classic checkout + cart notice; add-on carts exempt), settings read/save (only when order_minimum_enabled is sent), Settings › Storefront panel, Store quick switch 'order_minimum'. See docs/SITE.md "Order minimum (0.9.46)".
Not done (offered, owner hasn't asked): lower labor minutes for add-on orders in Profitability.
Checks: see PR. Not tested on a real WordPress install (cart block display of the error, checkout refusal).
Next step: owner reviews; after merge check /wp-json/yeffoprint-core/v1/version, then try a 10-label cart on the live site and confirm the message and that 30 labels checks out.
