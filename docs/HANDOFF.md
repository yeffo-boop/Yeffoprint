# Current handoff

**Every sheet must be scanned at Pack (plugin 0.9.69, station app 3.2.0) · claude/project-thread-2nqljx from Prod aede3aa7 · PR open**

Goal (owner 2026-12-20): scanning one sheet's barcode ticked all of an order's sheets on that material, so a missed sheet went unnoticed. Each sheet needs a unique barcode and all must be scanned before the box completes and the label auto-buys.
Done: label-print.js numbers every panel / plain-sheet header per order+material ("P1188:WHITEG:2/3", "2/3 ·" on the panel line, "sheet 2 of 3" on plain headers); sheetNumbers() numbers across split files (Print runs, Production view, Print-ready art pass it). pack.js and station Pack.cs tick the material only when 1..n are in, show progress, warn on repeats; scanned sheets saved in pack meta "scanned" (class-admin-pack-controller.php clean_scanned). Dashboard "P1188" now ticks the packing slip like the station. Lone sheets and old printed sheets unchanged.
Checks: node --check, php -l, dotnet build (Linux, net48 ref assemblies), node layout harness (40 labels = 1/3..3/3; 450 split into 3 files = 45 panels numbered 1-45). Not run on real WordPress, scanner or Windows.
Next step: after merge, check /version and that release station-v3.2.0 published; Jeff updates the station app (hourly auto-update) and reloads the Print tab before printing new runs.
