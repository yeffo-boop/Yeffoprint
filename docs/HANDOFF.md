# Current handoff

**Perf panels on Production view sheets, 200-label files, shorter small runs (plugin 0.9.57) · claude/project-thread-rqgtw2 from Prod · PR open**

Goal (owner 2026-12-17): a Golden Era Create Order sent to VersaWorks from the Production view had no perf. Not a 0.9.56 regression: Production view sheets never used panels (only Print runs and Print-ready art did).
Done: next/design-sheet.js sheets() gives each material's labels an order group (job line + label count, pack barcode) and passes panels: the Print runs switch (localStorage ypPrintRunPanels, default on). Toast says how many perf panels, or why it fell back to a plain sheet. Owner also asked (same night) for files every ~200 labels (splitItems + Sheet setup perFile, wired into design-sheet.js, print-runs.js, print-art.js) and less vinyl on small runs (panelPages height search + PANEL_COST_IN), then sideways 8.5x5.5 panels (Jeff asked: 4 labels = 1 panel not 2, 200x 3mL 29" -> 26.5").
Checks: node --check, site-check, node harnesses for splitItems and panelPages (10 labels/1 order 5.9" -> 3.0", 6x30 10mL 50" -> 42"). Not run in a browser or on the Roland.
Next step: after merge, check /version shows 0.9.57.
