# Current handoff

**Print-ready art upload (plugin 0.9.44) · claude/project-thread-635x1k from Prod 76df741e, merged Prod f89bc80d · PR open, awaiting owner review**

Goal (owner 2026-12-16: "upload an svg file of a customers labels for their order and the site creates and sends the print sheets"; owner said "Build" to mockups/svg-print-art/): order page "Print-ready art" card. See docs/SITE.md "Print-ready art (0.9.42)".

Done: next/print-art.js (finding labels, checks, review table, save, per-material Send to VersaWorks / Download PDFs), class-order-print-art.php (meta, files, sanitizer, sheet labels), class-admin-print-art-controller.php, sheet() merges art labels (replaced count shown in Production view), label-print.js file.exact + item.cornerIn.
Checks: php -l, node --check, git diff --check, site-check --require-php (0 failures). Browser harness (stubbed REST, real label-print/print-file): cut-line sheet (4 labels 2x1, rounded 2 mm found, low-res/live text/near-cut/linked picture flagged, scripts dropped), groups, mm artboard, circle/star/rounded-path shapes; saved, edited qty, sent White Gloss (2-page panel sheet with CutContour), downloaded both materials, removed. PHP sanitizer tested in CLI.
Not tested: a real WordPress install (REST routes, file writes, nonce image URLs), the Production view and Print runs rendering art rows, Pack, a real Illustrator export.
Next step: owner reviews; after merge check /wp-json/yeffoprint-core/v1/version and try one real order's SVG.
