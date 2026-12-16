# Current handoff

**Remove old PNG live preview · claude/project-thread-7skhgq from acb5f743 (0.9.29 live)**

Goal (owner asked 2026-12-16 "let's get that old png preview code gone next"): retire the storefront text overlay that drew customer text on top of flat PNG template art (one shared field layout never lined up with every picture), plus its Settings switch.

Done: theme configurator.js keeps SVG previews, 3D vial, PNG color fills/dots; PNG-only templates show the picture + note "The text in this picture is a sample..." (render.php). Removed overlay fields, fitText/refit, QR overlay, overflow warning (JS, CSS, markup), and the live_preview_enabled option (class-admin-menu.php, schema controller, admin settings controller, views/settings.js). Plugin 0.9.30.
Checks: local site, PNG-only template page (temp test) shows picture + note, no JS errors; SVG template page still live-previews; admin Settings loads. site-check run before PR.
Earlier: dark admin + Print runs (#533) and Today Shipped Packages fix (#534) merged + live.
Pending owner: "merge" on this PR; 5x9 perf ship panels (PerfCutContour grid lines, 1mm cut / 5mm bridge) after his test strip (project files print-files/perf-test/).
Next step: wait for owner review; then perf panels option in Print runs.
