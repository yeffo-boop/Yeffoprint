# Current handoff

**Edit a grouped design from the cart (plugin 0.9.53) · claude/project-thread-pb06ir from Prod 27bdcf2a · PR open**

Goal (owner 2026-12-18): a customer (customer design + a premade template in one cart) couldn't get back to his 7-label batch to fix the count.
Cause: Cart/Checkout blocks linked lines to the hidden product page; and configurator.js fetched cart/item/{key} without the nonce, so for a signed-in shopper REST ran signed out, WooCommerce destroyed the session and Edit opened a blank designer.
Done: woocommerce_cart_item_permalink + "Edit customization" item-data link (class-cart-pricing.php edit_url), drawer uses the same helper, nonce on configurator cart item / pricing fetches and custom-order-form pricing preview.
Checks: php -l, node --check, git diff --check, site-check. Not run on a test WordPress.
Next step: after merge, check /version shows 0.9.53, then open the live cart signed in and click Edit customization on a template line.
