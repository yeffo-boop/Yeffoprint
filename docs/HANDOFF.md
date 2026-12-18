# Current handoff

**Admin rebuild, all 7 steps (plugin 0.9.58 to 0.9.64, station app 3.0.0) · claude/project-thread-5zzdyz, restarted from Prod after each merge · CLOSED once step 7 merges and the station-v3.0.0 release builds**

Goal (owner 2026-12-18): rebuild the clunky admin per the approved mockup, no lost functionality. Owner authorized merging each step once checks pass (2026-12-17 9:27 PM PT).
Steps: 1 side menu (#565), 2 Home Up next/Inbox (#566), 3 Orders › Shipped (#567), 4 order page tabs (#568), 5 Print floor strip (#569), 6 Settings search + Money › Payouts (#570), 7 station app 3.0 look + Admin tab + Recent jobs with Again.
Checks: node --check, php -l, site-check, static browser harness with mocked REST (screens in project files mockups/admin-rebuild/built/), dotnet build of the station app. Not tested on real WordPress or on Windows.
Kept on purpose: card surcharge, delay email, Rewards, Email Orders, single-order sheet/send in Production view, folded Recent jobs card on the Print station page.
Follow-up (open PR, waits on owner's merge): station app 3.1.0 vinyl swap prompt.
Next step: owner tries it on the live site and the station computer (app updates itself within the hour).
