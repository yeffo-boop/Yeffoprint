# Current handoff

**Build Brand Studio, Profitability, Remakes, Scan-to-pack · claude/project-thread-j3lrzr from 6caee9af (0.9.31 live)**

Goal (owner 2026-12-16: "I want to build all of this", after mockups in project files mockups/brand-studio-profit/): four features, one PR each, in this order: Profitability, Remakes, Scan-to-pack, Brand Studio.

Done: Profitability (0.9.35, merged with Prod 0.9.34) on this branch: class-order-costs.php (rates option, breakdown per order, recorded postage/fees/extras, purchases log, rates frozen at ship), class-admin-profit-controller.php (/admin/next/profit, /admin/next/costs, /admin/order/{id}/profit), next/profit.js (#/profit under Today, #/costs under Settings, order page Profit card), Ship screen + classic panel send the rate amount with the purchase. Sales bounds()/orders() made public static for reuse.
Checks: local WP (SQLite, WooCommerce 11.4) with synthetic orders: Profitability, Costs (save, add expense), order card (log reprint, labor minutes), Sales all render without JS errors; site-check passes. Not tested: real Shippo purchase, real WooPayments fee meta name on live.
Not this thread: packing slip / station setting (print station thread).
Next step: open the Profitability PR, then build Remakes (feeds _yp_cost_extras with type reprint and a ref to the remake).
