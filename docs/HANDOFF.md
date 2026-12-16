# Current handoff

**Build the Windows print station app · claude/project-thread-qmlixi from Prod a50ec30 (0.9.37 live)**

Goal (owner 2026-12-16, picked "Real Windows app (.exe)"): one Windows app replaces station/YeffoPrint-Station.ps1, reads the scanner itself, runs Pack, and once a box is verified buys and prints the label. Mockups: project files mockups/print-station-app/ (built/ has screenshots from mono).

Done (0.9.38, app 2.0.0): station-app/ (README there), station key on Pack routes, GET/POST admin/next/pack/{id}/ship (woocommerce/class-station-auto-ship.php; Shippo buy_label() shared with the Ship screen), Print station page auto-buy switch + limit (off by default), install line installs the app, /station/app, release workflow, slip barcode "P<order id>".
Checks: dotnet build (0 warnings); app run under mono + Xvfb against a fake site: slip scan, panel scans, wrong-order warning, taps, quote, countdown, buy, label job (failed as expected, no printer); php -l; pick_rate() unit check; site-check passes. Not tested: real Windows, real printers/SumatraPDF/GDI+ slip barcode, a real COM scanner, real Shippo quote/buy, the release workflow (runs on Prod), the install line.
Next step: after merge, check the station-v2.0.0 release exists and /station/app answers, then Jeff runs the new install line on the print PC; turn on Auto-buy on the Print station page when ready.
