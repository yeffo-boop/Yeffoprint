# Current handoff

**Remove Chrome print station · claude/project-thread-7skhgq from d9740b34 (0.9.30 live)**

Goal (owner 2026-12-16: "The windows script is working, the chrome print station can go"): remove the browser station backup from the Print station page and the server's `?station=1` polling path.

Done: next.js print-station view now only shows the Windows station card + Recent print jobs; "Again" always puts the job back in the queue (pending) for the script. Removed loadPdf/printJob iframe printing, wake lock, toggle, test button, .ypn-station-card/.ypn-print-frame CSS. Controller: `?station=1` branch and STATION_SEEN_OPTION gone; station_online = script online and set to print labels. Ship page station note text no longer wraps oddly (wrapped in a span). Plugin 0.9.31. Old option yeffoprint_print_station_seen is left in the DB (unused, harmless).
Checks: local Print station + Ship pages render, no JS errors; site-check before PR.
Earlier: #533 dark admin + Print runs, #534 Today fix, #535 PNG preview removal, all merged + live.
Pending owner: "merge" on this PR; 5x9 perf ship panels after his test strip (project files print-files/perf-test/).
Next step: wait for owner review; then perf panels option in Print runs.
