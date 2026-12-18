# Current handoff

**Free shipping over $200 on Create Order and pay links (plugin 0.9.55) · claude/project-thread-sl4xbb from Prod 8648c5d0 · PR open**

Goal (owner 2026-12-17, "Is shipping not free over $200?"): admin-made orders never got the checkout's free US shipping. Create Order rework (#561, 0.9.54) is merged and live.
Done: YeffoPrint_Free_Shipping_Bar::manual_option()/order_qualifies(); pay link shipping_options() puts the free option first when the order qualifies (skipped with 3D prints); admin app localizes shippo.freeShipping {min, option}; views/manual-order.js shows the choice once items reach the minimum, US or unknown address.
Checks: php -l, node --check, site-check, harness (under/over $200, submit body). Not run on a real WordPress pay page.
Next step: after merge, check /version shows 0.9.55.
