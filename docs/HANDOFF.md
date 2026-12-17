# Current handoff

**Remake flow: print → pack → ship (plugin 0.9.50, station app 2.2.0) · claude/project-thread-6kjjyb from Prod · PR open**

Goal (owner 2026-12-17, "How should I create a shipping label for a remake? How can we get them to the pack screen first?"; approved plan with "Build"): remakes print in Print runs with their own barcode, become ready to pack automatically, get packed on their own Pack box, ship on their own label with a replacement email; "next order" remakes ride in the customer's next box.

Done: class-order-remakes.php (ship_open $only/carrier, record_sent, save_pack, riding_with, email_shipped), class-admin-print-queue-controller.php (sent_remakes), class-admin-pack-controller.php ({id}-R1 routes, remake_box, riding lines), class-station-auto-ship.php (remake quote/buy), class-admin-shippo-controller.php (remake param, emails), class-admin-next-controller.php (packed), next.js (Ship screen remake mode, Today steps), pack.js, print-runs.js, remakes.js, station-app/Pack.cs + MainForm.cs (2.2.0, APP_VERSION 2.2.0).
Checks: php -l, node --check, git diff --check, site-check; station app built with dotnet 8 on Linux (net48 ref assemblies, WinForms referenced directly); PHP stub test of record_sent/ship_open. Not tested on a real WordPress install or Windows.
Next step: after merge, confirm /version shows 0.9.50, the station-v2.2.0 release exists, and walk a remake through Print runs → Pack → Ship.
