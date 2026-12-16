# Current handoff

**Cart quantity stepper fix (plugin 0.9.42) · claude/project-thread-y69ydv from Prod 76df741e**

Goal (owner 2026-12-16, "Go and fix that bug"): YP-950 paid for 2 holo sticker sheets but the order saved "Sheets: 1". Cause: the Cart block's +/- stepper changes only WooCommerce's line quantity (what's charged); TOTAL_QTY, which the order meta and production read, stayed 1. YP-1054 had the same on template labels (10 -> 20 and 10 -> 2).

Done: includes/woocommerce/class-cart-quantity-sync.php (before_calculate_totals priority 5 + woocommerce_store_api_product_quantity_editable). Sticker sheets follow the stepper; all other batch lines snap back to TOTAL_QTY and lose the stepper. Tests added to tools/cart-pricing-test.php.
Checks: php -l, cart-pricing-test, site-check --require-php all pass. Not tested on a live cart block (no staging WordPress here).
Next step: after merge, check /wp-json/yeffoprint-core/v1/version shows the merge commit, then try the cart stepper on the live site with a test line.
