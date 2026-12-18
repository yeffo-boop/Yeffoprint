# Current handoff

**Sheet setup Media width default 17.75" (plugin 0.9.58) · claude/project-thread-rqgtw2 from Prod · PR open**

Goal (owner 2026-12-18, photo of YP-1173 10mL holo run): lots of empty roll on both sides. Cause: design-sheet.js PRINT_DEFAULTS.width was 12"; the station app's WebView2 has its own localStorage with nothing saved, so runs were 12" wide (2 panels across). Harness: 178 10mL labels 50.2" at 12" vs 32.9" at 17.75".
Done: default 17.75". A width saved on a computer still wins.
Next step: after merge, check /version shows 0.9.58; Jeff to check Sheet setup in the station Print tab.
