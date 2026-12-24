# Current handoff

**Open: test reports for QR stickers (2026-12-23), branch claude/project-thread-xnqxg7, 0.9.83.** See docs/SITE.md "Test reports for QR stickers". Includes the fix for My Account › QR Links, which was stuck on Loading. Tested on a throwaway WordPress install (match and single sticker, signed-in COD order, email, thank-you page, account upload and remove); not tested: a guest checkout, a real phone, a sent email. Next: Jeff says merge, then check it's live.

Closed: stickers in Print runs (PR #590, 0.9.82), live 2026-12-23; not yet printed for real.

**Open: brand bundles (2026-12-23), branch claude/project-thread-olmlbg, 0.9.81.** See docs/SITE.md "Brand bundles". No insert or dosing cards for now (Jeff 2026-12-22). Tested on a throwaway WordPress install: signed in and out, desktop and phone, paste a list, own design, saved sets, Edit customization keeping the discount, dropping below 3 pieces, a COD order, order page, Production view, cap and thank-you print PDFs, Pricing save, Coming soon and blocked add. Not tested: a real print or cut, card checkout, a real phone. Next: Jeff says merge, check it's live; the page stays Coming soon until he opens it in Pricing.

**Open: order color picker (2026-12-23), branch claude/project-thread-a7xoxw, 0.9.80.** See docs/SITE.md "Order color picker". Tested on a throwaway WordPress install (Create Order, Edit labels save, Change template, Production view, phone size); the screen dropper needs a real browser and was not tried. Next: Jeff says merge, then check it's live.

**Open: one-page packing slips and QR pack codes (2026-12-22), branch claude/project-thread-fpxkpz, PR #587, 0.9.79, station app 3.4.0.** See docs/SITE.md "One-page packing slips" and "QR pack codes". Tested by decoding the drawn sheets, sticker files and slips; not on a real print or scanner. Next: Jeff says merge, check it's live and station-v3.4.0 is published, then he scans one real sheet.

Closed: remake packing slips (PR #585, 0.9.76, station app 3.3.0), live 2026-12-22; no real printed slip seen yet.

**Open: short QR links on labels (2026-12-22), branch claude/project-thread-fboj1d, 0.9.77.** See docs/SITE.md "Short QR links on labels". Tested on a throwaway WordPress install (links, forwarding, runs, remakes) and by decoding the drawn label blurred; not on a real print. Next: merge, check live, Jeff prints one remake label and scans it. Then, if he buys a shorter domain, use it in qr_url().

**Open: shorter Clinical form (2026-12-21), branch claude/project-thread-4r3fvr, 0.9.75.** Jeff's original wording is the default, long boxes are tucked away, strength is typed per mL and the 10 mL total is worked out. See docs/SITE.md "Strength per mL". Tested on a throwaway WordPress install (form, cart, edit from cart, Create Order), not on a placed order. Next: Jeff says merge; once live, replace template 1248's label file with docs/label-templates/2026-12-21-10ml-injectable/10ml-injectable.svg (send its sizes and materials unchanged) and check the live form.

**Open: window decals (2026-12-22), branch claude/project-thread-2nsek0, 0.9.74.** Goal: /window-decals/, see docs/SITE.md "Window decals". Step 1 (PR #582, 0.9.73, white ink switch + car decal prices) is live. Tested on a throwaway WordPress/WooCommerce install: hours, window and set designs, all styles, both sides, logos (SVG, JPG), set savings, a signed-in COD order, order page, Production view, print PDFs, Pricing save, signed-out Coming soon and blocked add. Not tested: a real cut or VersaWorks send, card checkout, a real phone. Noticed, not changed: car decals allow an 18" short side, whose print page is wider than 17.75". Next: Jeff reviews and says merge; the page stays Coming soon until he opens it.

**Open: card skins (2026-12-22), branch claude/project-thread-b16duy, 0.9.72.** Goal: sell credit/debit card skins. See docs/SITE.md "Card skins". Tested on a throwaway WordPress 7.2 / WooCommerce 11.4 install: designer (desktop, phone), photo and pattern, every price tier, pricing screen save, a signed-in shopper's COD order, print PDFs. Not tested: a real cut on a real card, tap to pay through a skin, a real VersaWorks send. Next: Jeff test-cuts the fit file and says merge; the page stays Coming soon until he opens it in Pricing.

Closed: Shop Labels order and Change template on orders (PR #580, 0.9.71), live 2026-12-21.

**Closed: Clinical, the 10mL injectable template (2026-12-21).** Live as template 1248 at /shop-labels/clinical/ (size 23 only, card picture media 1247). Code: PR #579, 0.9.70 (template-only fields and text flows, see docs/SITE.md). Tested live signed out: preview, add to cart, cart line, Edit customization. Not tested: a placed order, Edit labels on an order. Vial photo live (media 1250). No Vial Box version unless Jeff asks.

Closed: template completeness rollout (claude/project-thread-ikx58p), all live 2026-12-20/21.
