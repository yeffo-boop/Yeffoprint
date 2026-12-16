# Current handoff

**Ship-size perf panels (0.9.40) · claude/project-thread-7skhgq from bd746aee**

Goal (owner 2026-12-16, after the perf test strip cut fine): Print runs sheets on ship-size perf panels, with perf lines all the way to the edge or a box around the sheet (the test strip had neither).

Done: label-print.js pdf() gained a PerfCutContour separation (page.perfs) and sheetPdf opts.panels (panelPages/fillPanels); print-runs.js passes panels with a Print plan switch. See docs/SITE.md "Ship-size perf panels".
Checked on local WP: Clear and White Gloss lanes downloaded at 17.75" width, 3 across 5.5" panels, box + grid perf, headers and barcodes inside panels. site-check run before PR.
Not tested: a real VersaWorks cut of the full box (owner to print one run).
Next step: after merge, check /version shows 0.9.40.
