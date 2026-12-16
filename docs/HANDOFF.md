# Current handoff

**Station app Print tab (app 2.1.0, plugin 0.9.41) · claude/project-thread-qmlixi from Prod 82fdec96**

Goal (owner 2026-12-16: "Can I choose orders to actually print from this app? Would like to limit my need to open a browser"): a Print tab in the station app showing the real dashboard (Print runs, orders, Ship screen) via WebView2, so the sheet maker isn't duplicated.

Done: station-app/DashboardView.cs (toolbar Back / Print runs / Board / All orders / Reload / Open in browser; same-site pop-outs in app windows; other hosts open in the browser; fallback message if the WebView2 runtime is missing), WebView2 DLLs embedded in the exe, Pack "Open order"/"Open Ship screen" and Print station links open in the tab. APP_VERSION 2.1.0.
Checks: dotnet build 0 warnings; mono run: embedded assembly loading works and the tab shows its fallback (no WebView2 on Linux); Pack still works. Not tested: WebView2 on real Windows, sign-in, Send to VersaWorks from inside the tab, downloads.
Next step: after merge, check release station-v2.1.0 and /station/app; the installed app updates itself within the hour (or Settings > Check for an update).
