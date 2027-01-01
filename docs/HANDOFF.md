# Current handoff

**Open: H3C printer (2026-12-31), branch claude/project-thread-cc7yas, 0.9.134.** See docs/SITE.md "H3C printer". Sensor names read from ha-bambulab's source; tested on a throwaway WordPress install by rendering the Home Assistant settings with made-up H3C sensors and posting them (not there yet, printing, finished); not with the real printer. Next: once live Jeff adds the H3C to Home Assistant, saves both serial numbers on Filament > Printers, pastes the settings, then one test print (check its grams came off the right slots).

**Open: spools that load themselves from the AMS (2026-12-30), branch claude/project-thread-02bqdm, 0.9.133.** See docs/SITE.md "Spools that load themselves". Tested on a throwaway WordPress install by posting made-up reports (25 cases, page on desktop and phone, a real photo lookup) and by rendering the Home Assistant settings with Jinja; not with a real printer. Live and working on his P1S since 2026-12-30. Next: watch the first swaps (false questions after a printer restart would mean `BLIP` is too short).

**Open: YeffoPlay (2026-12-30), branch claude/project-thread-sthx0w, 0.9.130.** See docs/SITE.md "YeffoPlay". Tested on a throwaway WordPress install (six pages, phone size on four, cart, a stand-in paid order, eleven print files) and site-check; sliced in PrusaSlicer, nothing printed, no file opened in Bambu Studio. Next: Jeff OKs prices and says merge, check it's live, publish the six drafts, and he buys switches, key rings and sticky dots.

**Open: YeffoMarket (PR #639, 0.9.129), live and on sale 2026-12-29.** Nothing printed yet. Next: after Jeff's test print fix any fit in market-kit.js.

**Open: YeffoScan counter stands (PR #638, 0.9.128), live and on sale 2026-12-29.** Nothing printed yet. Next: after Jeff's test print fix any fit in scan-stand.js.

**Open: giveaway winners enter their address, which makes a free order (2026-12-29), branch claude/project-thread-0gdq5e, 0.9.127.** See docs/SITE.md "Giveaway prizes as orders". Tested on a throwaway WordPress install (email, form on desktop and phone, double tap, late and passed-over links, staff entry, order, Pack, box size, Shipped email); no label bought, no real email. Next: Jeff says merge, before the first draw on 2027-01-03.

**Open: grams from the customer's options (2026-12-30), branch claude/project-thread-s8ex8g, 0.9.126.** See docs/SITE.md "Grams from the customer's options". Tested on a throwaway WordPress install (every customizable item, a paid order, correcting and undoing it, desktop and phone) and site-check; not against a real Bambu Studio total. Next: Jeff says merge, check it's live, he types the Witch Hat's grams.

**Open: filament types on 3D print pages (2026-12-29), branch claude/project-thread-8myt6f, 0.9.125.** See docs/SITE.md "Filament types". Tested on a throwaway WordPress install with his live list of colors (desktop and phone). Next: Jeff says merge, check it's live.
**Open: lower 10 mL and 30 mL slot prices (2026-12-29), branch claude/project-thread-51khzr, 0.9.125.** See docs/SITE.md "Slot prices". The code only rounds the Field up to whole dollars; the prices themselves are saved on prints 1332, 526 and 1407. Next: once live, set them there and check the three pages.

**Open: categories on the 3D Prints page (2026-12-29), branch claude/project-thread-0754wb, 0.9.124.** See docs/SITE.md "3D Prints categories". Tested on a throwaway WordPress install (desktop, phone, jump links, the Category box). His new top photo is in (photo-print-workshop). Next: he says merge, then set each live item's category and order: For vials and pens (1332, 1344, 1407, 526, 511), Storage for anything (1357, 1410), Fun for your desk (1425, 1427, 1429, 406).

**Open: special designs by date (2026-12-29), branch claude/project-thread-imbiyu, 0.9.122.** See docs/SITE.md "Special designs by date". Tested on a throwaway WordPress install (screen on desktop and phone, before and on the day, switched off again). Next: Jeff says merge, check it's live, then set Crossed Blades, Light Speed and Desert World (d3, d4, d5) to 2027-01-03.

**Open: speaker covers for the Echo Dot (PR #630, 0.9.121), live and on sale 2026-12-29 at Jeff's word.** See docs/SITE.md "Speaker covers". Nothing printed, no fit test on a real speaker, no file opened in Bambu Studio. Next: after his fit rings change the gaps in docs/speaker-covers/kit.mjs if needed.

**Open: 3D prints screen and station app 3D Print tab, plus "Print on" (2026-12-29), PR #626, branch claude/project-thread-r30o56, 0.9.119, station app 3.5.0.** See docs/SITE.md "3D prints screen". Tested on a throwaway WordPress install (list, remake, Started, Printed, Undo, order status, files, phone size) and the app's layout under Mono; WebView2 and opening Bambu Studio were not tried, they need Windows. Next: Jeff says merge, check it's live and station-v3.5.0 is published, then he opens one file from the tab.

**Open: car decals on sale (2026-12-29), PR #628 live and opened; phone Add to cart fix 0.9.120.** See docs/SITE.md "Car decals open". Next: check the lettering tab on a phone live, then Jeff's first real print (no VersaWorks send tried yet).

**Open: descriptions on the 3D Prints page (2026-12-29), branch claude/project-thread-ocjery, 0.9.117.** See docs/SITE.md "3D Prints page blurbs". Checked by drawing the live page's eight items with the changed card on desktop and phone. Next: Jeff says merge, check it's live.

**Open: 30 mL slots, H3C sizes and the pick-your-slots YeffoCaddy (PR #625, 0.9.116, merged 2026-12-29).** See docs/SITE.md. Next: after a test print set the 30 mL hole in yeffovault-model.js if 37.5 mm is wrong.

**Open: stacking bins (2026-12-29), branch claude/project-thread-vjfe3c, 0.9.115.** See docs/SITE.md "Stacking bins". Jeff approved launching it. Tested on a throwaway WordPress install (page on desktop and phone, cart, order, print file, price editor, filament and box weights) and by slicing 96 sizes; nothing printed, no file opened in Bambu Studio. Next: check it's live and on sale, then Jeff's test print; if the stack or the panels are tight or loose set `K.clear` or `SWAP.cl` in stacking-bin.js.

**Open: YeffoVault Outpost, the pen station (2026-12-29), branch claude/project-thread-niuzca, 0.9.114.** See docs/SITE.md "YeffoVault Outpost". Tested on a throwaway WordPress install (page on desktop and phone, cart, a stand-in order, the order page's print file) and by building and slicing 12 sizes in PrusaSlicer; nothing printed, no file opened in Bambu Studio, no real order. Next: merge, publish the draft it creates, set 519 to draft; after Jeff's test print change `HOLES` in yeffovault-station.js (and STATION_HOLES in class-print-vault.php) if a slot doesn't fit.

**Open: old 3D prints off the shop (2026-12-29), branch claude/project-thread-y4flgu, 0.9.113.** See docs/SITE.md "Old 3D prints off the shop". The items are already hidden live. This branch adds the homepage photo and the redirect for old links. Next: Jeff OKs the photo, merge, check it's live.

Closed: space designs (PR #621, 0.9.112), live but hidden 2026-12-29.

**Open: PLA starting color (2026-12-29), branch claude/print-start-color-1798565592, 0.9.111.** See docs/SITE.md "Starting color". Next: check it's live.

Closed: filament search (PR #619, 0.9.110), live 2026-12-29; his nine colors' swatches were corrected live.

Closed: just add spools (PR #618, 0.9.109), live 2026-12-29.

Closed: one filament list and Find photo (PR #617, 0.9.108), live 2026-12-29; his old 21 colors are private and there were no spools, so 3D prints are out of stock until he adds one.

**Open: filament tracker (PR #616, 0.9.107), live 2026-12-29.** The P1S reports through Home Assistant. Next: Jeff adds his spools, one test print on the P1S (check its grams came off), then the H3C (its slot names are a guess) and stickers.

Closed: every filament on every 3D print (PR #615, 0.9.106), live 2026-12-29; the PETG print file was not opened in Bambu Studio.

**Open: photo lids for every YeffoVault (PR #614, 0.9.105), live but switched off.** See docs/SITE.md "YeffoVault photo lids". Fit test printed 2026-12-29: Jeff picked the 3-dot back, set in 0.9.131 on branch claude/project-thread-z6imbh. No full photo lid printed yet. Next: he says merge, check it's live, then he switches it on in Catalog > Special designs.

**Open: 3D print weights and live rates on pay links (PR #613, 0.9.104, merged).** See docs/SITE.md. Next: save `_yp_print_packed` on prints 516, 428, 1088, 1086, 526, 523, 519 and 511 (numbers in docs/print-weights.json) if not done, then compare real checkout and pay link prices.

**Open: Extra Text on Label (2026-12-28), branch claude/project-thread-rx2q9w, 0.9.102.** See docs/SITE.md "Extra Text on Label". Tested on a throwaway WordPress install (form on desktop and phone, vial view, cart, box copy, Production view for new and old orders, Print runs) and by drawing all 74 live label drawings; not on a real print. Next: Jeff says merge, check the field is on a live template page and that 999, 373 and 267 changed.

**Open: max sheet length (2026-12-28), branch claude/project-thread-4lo0lz, 0.9.101.** See docs/SITE.md "Max sheet length". Tested on a throwaway WordPress install (Print runs send in a browser, every sticker layout, order status); not on a real print. Next: Jeff says merge, check it's live, he watches the next long order cut.

**Open: YeffoVault Loadout (PR #612, 0.9.103), live 2026-12-28.** Next: after Jeff's fit test (1 to 3 dots, 2 = the current sizes) set `GEAR` in yeffovault-model.js if needed, then he ticks the battery and memory card inserts on.

Closed: Electric and Ghost special designs (PR #609, 0.9.100), live but hidden 2026-12-27; Jeff sets prices and switches them on.

**Open: YeffoVault Quiver needle hole (PR #608, on sale since 2026-12-29 with the untested 17 mm hole).** Next: Jeff prints the fit test and says which needle hole (1 to 4 dots = 15.5, 16.5, 17.5, 18.5 mm) fits and whether pens and pads fit; if not 17, set `N.needle` (and `np`, hole + 2 mm) in yeffovault-model.js and the same spacing in pens_fit().

Closed: YeffoVault special designs screen (PR #608, 0.9.99), live 2026-12-27; no print from a design yet.

Closed: YeffoVault Field (PRs #606, #607, 0.9.98), live and on sale 2026-12-27. Not yet printed from the site: 10 mL slots, the glued front plate, a several-color logo. Later: H3C files once Jeff sends an H3C project, Carry and Stack.

**Open: Venmo/Zelle amount on the pay page (2026-12-27), branch claude/project-thread-c4xxrp, 0.9.96.** See docs/SITE.md "Amount on the pay page". Tested on a throwaway WordPress install (shipping, Express, switching methods, part-paid order, leftover fee, lost connection, thank-you page, on-hold and invoice emails). Next: merge, check it's live.

**Open: weekly giveaway is running (2026-12-27), branch claude/project-thread-l4elvm, 0.9.95 (second photo per week).** Jeff asked to open it on 2026-12-27, a week earlier than planned: weeks are Dec 27 to Jan 2, Jan 3 to 9, Jan 10 to 16. See docs/SITE.md "Weekly giveaway". Next: Carry photos before Jan 3, Stack photos before Jan 10, and Jeff draws each winner the day after a week closes.

**Open: bigger design notes on Labs (2026-12-27), branch claude/project-thread-ejzrww, 0.9.94.** See docs/SITE.md "Bigger design notes on Labs". Tested by drawing the live Labs label with short, medium and long notes and every mix of QR code, logo and Research Use Only; not on a real print. Next: Jeff says merge, wait for 0.9.94 to be live, then replace template 87's svg file with docs/label-templates/2026-12-27-labs-note/87-svg.svg (send sizes and materials unchanged) and check an order in Production view.

**Open: tablet or capsule count on bags (2026-12-27), branch claude/project-thread-mg6kwu, 0.9.93.** See docs/SITE.md "Tablet or capsule count on bags". Tested on a throwaway WordPress install (three templates, cart, order, Production view, Custom Labels form); not on a real print. Next: merge, wait for 0.9.93 to be live, then replace the svg and svg_tall files of templates 384, 380 and 279 from docs/label-templates/2026-12-27-bag-count/ (send sizes and materials unchanged).

**Open: readable brand colors (2026-12-26), branch claude/project-thread-ob0trk, 0.9.92.** See docs/SITE.md "Readable brand colors". Tested on 39 live templates with 8 sets of brand colors, on the live brand bundle and template pages with the changed files swapped in, and the stored file repair on a throwaway WordPress install; not on a real print. Next: merge, check it's live and that template 97's box file changed.

Closed: brand bundle template tiles (PR #600, 0.9.91), live 2026-12-26.

**Open: per-customer order reading rules, mg/mL hormone names, custom lines to templates (2026-12-26), branch claude/project-thread-5rwyjr, 0.9.90.** See docs/SITE.md "Order reading rules and custom lines on templates". Tested on a throwaway WordPress install with a stand-in for Claude's answer (bot chat to order, Change template on paid and unpaid orders, Production view, phone size); the real reading of a screenshot was not tried, there is no API key here. Next: Jeff says merge, check it's live, save the customer's rules in the dashboard, try their last screenshot in Create Order's paste box.

Closed: weekly giveaway page (PR #598, 0.9.89), live but not opened 2026-12-26; no real email sent yet.

**Open: phone numbers checked at checkout (2026-12-26), branch claude/project-thread-hu9lh0, 0.9.88.** See docs/SITE.md "Phone numbers". Tested on a throwaway WordPress install (block checkout, Venmo pay link, order edit, the data sent to Shippo); not with a bought label, a card payment or Apple Pay. Next: Jeff says merge, check it's live.

**Open: Venmo/Zelle matching for pay link orders (2026-12-26), branch claude/project-thread-q1f4jk, 0.9.87.** See docs/SITE.md "Venmo/Zelle sent from a pay link". Tested on a throwaway WordPress install by posting payments to the webhook; not with a real payment. Next: Jeff says merge, check it's live.

**Open: remake any item (2026-12-25), branch claude/project-thread-cmr17r, 0.9.86.** See docs/SITE.md "Remake any item". Tested on a throwaway WordPress install at phone size (panel stickers, die-cut, older sticker, 3D print, labels; create, Print runs send, print files, Pack box, slip). Not tested: a real print, a bought label. Next: Jeff says merge, check it's live, he retries the sticker order.

**Open: QR cap stickers without the thin ring (2026-12-26), branch claude/project-thread-3zmaz3, 0.9.85.** See docs/SITE.md "QR cap stickers without a thin ring". Tested by drawing the print files both ways and decoding the code at small sizes; not on a real print. Next: Jeff picks the look, merge, check it's live.

**Open: sticker panel scans and linked boxes on Pack (2026-12-25), branch claude/project-thread-xnqxg7, 0.9.84.** See docs/SITE.md "Sticker panels on Pack and linked boxes". Tested on a throwaway WordPress install (box data, dashboard scans, decoded solo code); not on the real station app or with a bought label. Next: Jeff says merge, check it's live, he rescans the panel that failed.

Closed: test reports for QR stickers (PR #591, 0.9.83), live 2026-12-23.

Closed: stickers in Print runs (PR #590, 0.9.82), live 2026-12-23; not yet printed for real.

Closed: brand bundles (PR #589, 0.9.81), live and opened by Jeff 2026-12-23, in the header and footer menus; not yet printed for real.

**Open: order color picker (2026-12-23), branch claude/project-thread-a7xoxw, 0.9.80.** See docs/SITE.md "Order color picker". Tested on a throwaway WordPress install (Create Order, Edit labels save, Change template, Production view, phone size); the screen dropper needs a real browser and was not tried. Next: Jeff says merge, then check it's live.

**Open: one-page packing slips and QR pack codes (2026-12-22), branch claude/project-thread-fpxkpz, PR #587, 0.9.79, station app 3.4.0.** See docs/SITE.md "One-page packing slips" and "QR pack codes". Tested by decoding the drawn sheets, sticker files and slips; not on a real print or scanner. Next: Jeff says merge, check it's live and station-v3.4.0 is published, then he scans one real sheet.

Closed: remake packing slips (PR #585, 0.9.76, station app 3.3.0), live 2026-12-22; no real printed slip seen yet.

**Open: short QR links on labels (2026-12-22), branch claude/project-thread-fboj1d, 0.9.77.** See docs/SITE.md "Short QR links on labels". Tested on a throwaway WordPress install (links, forwarding, runs, remakes) and by decoding the drawn label blurred; not on a real print. Next: merge, check live, Jeff prints one remake label and scans it. Then, if he buys a shorter domain, use it in qr_url().

**Open: shorter Clinical form (2026-12-21), branch claude/project-thread-4r3fvr, 0.9.75.** Jeff's original wording is the default, long boxes are tucked away, strength is typed per mL and the 10 mL total is worked out. See docs/SITE.md "Strength per mL". Tested on a throwaway WordPress install (form, cart, edit from cart, Create Order), not on a placed order. Next: Jeff says merge; once live, replace template 1248's label file with docs/label-templates/2026-12-21-10ml-injectable/10ml-injectable.svg (send its sizes and materials unchanged) and check the live form.

Closed: window decals (PR #583, 0.9.74), live and opened by Jeff 2026-12-23, in the header and footer menus; no real cut or VersaWorks send yet. Noticed, not changed: car decals allow an 18" short side, whose print page is wider than 17.75".

**Open: card skins (2026-12-22), branch claude/project-thread-b16duy, 0.9.72.** Goal: sell credit/debit card skins. See docs/SITE.md "Card skins". Tested on a throwaway WordPress 7.2 / WooCommerce 11.4 install: designer (desktop, phone), photo and pattern, every price tier, pricing screen save, a signed-in shopper's COD order, print PDFs. Not tested: a real cut on a real card, tap to pay through a skin, a real VersaWorks send. Next: Jeff test-cuts the fit file and says merge; the page stays Coming soon until he opens it in Pricing.

Closed: Shop Labels order and Change template on orders (PR #580, 0.9.71), live 2026-12-21.

**Closed: Clinical, the 10mL injectable template (2026-12-21).** Live as template 1248 at /shop-labels/clinical/ (size 23 only, card picture media 1247). Code: PR #579, 0.9.70 (template-only fields and text flows, see docs/SITE.md). Tested live signed out: preview, add to cart, cart line, Edit customization. Not tested: a placed order, Edit labels on an order. Vial photo live (media 1250). No Vial Box version unless Jeff asks.

Closed: template completeness rollout (claude/project-thread-ikx58p), all live 2026-12-20/21.
