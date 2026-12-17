# Current handoff

**Sticker/label print files laid out + Send to VersaWorks (plugin 0.9.51) · claude/project-thread-w0rgw0 from Prod 2a20cf80 · PR open**

Goal (owner 2026-12-16): "perf cuts into shipping size pieces for everything practical, all of the food labels ... Die cut stickers ... onto a sheet but with perfcut around each sticker rather than a contour cut ... Everything that generates print ready with cutlines needs a send to versaworks button, stickers should send the proper number of stickers".

Done: includes/woocommerce/class-cut-pdf.php build() -> layout() panels / die / kiss / sheet / lettering (see class comment); job(); write_pdf() shared writer with Helvetica job line + Code 128. Print queue POST admin/next/print-queue/sticker (server-built PDF, pending sheet job). Print progress counts "sticker:<item id>". UI: design-sheet.js stickerSendHtml/onStickerSend (document click listener), order page sticker card (next.js), Production view other items.
Jeff 2026-12-16: phone skins kiss cut with bleed, no perf; never shrink to fit panels, too-big labels print full size without perf. Still to confirm: sticker packs + cap stickers on panels (not perf each).
Checks: php -l, node --check, site-check (0 failures); synthetic PDFs rendered with pdftoppm. Not tested on real WordPress, the station or VersaWorks.
Next step: after merge, check /version shows 0.9.51, then Send one food label and one die-cut order to VersaWorks.
