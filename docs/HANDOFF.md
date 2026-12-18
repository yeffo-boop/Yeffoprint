# Current handoff

**Print runs perf only around used panels (plugin 0.9.56) · claude/project-thread-rqgtw2 from Prod 49b3d90a · PR open**

Goal (owner 2026-12-18): one order on one panel got a perf box and lines across the whole sheet width, wasting cut time.
Done: next/label-print.js panelPages() caps columns at the panel count and closes each page with an outline that steps in on a short last row; inside lines stop where panels end. Sticker PDFs (class-cut-pdf.php grid_perfs) already did this.
Checks: node --check, node harness of panelPages (1, 2, 4, 5, 7 orders; old vs new), site-check. Not tried on the Roland.
Next step: after merge, check /version shows 0.9.56.
