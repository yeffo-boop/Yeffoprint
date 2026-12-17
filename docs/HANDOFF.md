# Current handoff

**Sticker sheet perf cut at sheet size (plugin 0.9.49) · claude/project-thread-guerry from Prod 75ff1a1c · PR open**

Goal (owner 2026-12-17): "when they select 8.5x11 ... create the perfcut around the stickers to make the sheet 8.5x11. Make sure stickers are centered ... any sheet".

Done: includes/woocommerce/class-cut-pdf.php: sheet designs (design['sheet']) build via sheets_pdf(): order quantity sheets stacked, each sheet size from the order, stickers centered by their cut-line bounds, art clipped per sheet, PerfCutContour outer box + one line between sheets. yeffoprint/assets/js/custom-sticker-form.js packSheet() centers the layout for new orders.
Stickers are not in Production view / Print runs / station sheet jobs (they use this download), so those were unchanged.
Checks: php -l, node --check, git diff --check, site-check; synthetic 3- and 40-sheet PDFs rendered with pdftoppm. Not tested on a real WordPress install or VersaWorks.
Next step: after merge, check /wp-json/yeffoprint-core/v1/version shows 0.9.49 and download a sheet order's Print PDF.
