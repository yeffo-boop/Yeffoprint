# YeffoPrint Station app

The Windows app on the print computer (direct request 2026-12-16: one small
app for labels, VersaWorks, packing slips and scan-to-pack, with the label
bought and printed once a box is verified). It replaces
`yeffoprint-core/station/YeffoPrint-Station.ps1` and uses the same station
key, jobs and Print station page settings.

- **Build:** `dotnet build -c Release` (Linux or Windows, .NET SDK 8). Output
  `bin/Release/net48/YeffoPrintStation.exe` targets .NET Framework 4.8,
  which ships with Windows 10 and 11, so nothing else is installed.
- **Release:** `.github/workflows/station-app.yml` builds every change and,
  on Prod, publishes release `station-v<Version>`. Bump `<Version>` here and
  `APP_VERSION` in `class-admin-print-queue-controller.php` together (the
  workflow fails if they differ). Installed copies check `/station/app`
  every hour and swap themselves in between boxes.
- **Install:** the one-line PowerShell from the Print station page
  (`station/Install-YeffoPrintStation.ps1`) downloads the exe into
  `%LOCALAPPDATA%\YeffoPrint\Station`, writes `station.json`, stops the old
  script and points the Startup shortcut at the app. Downloading from
  PowerShell avoids the SmartScreen prompt for the unsigned exe.
- **Scanner:** `Scanner.cs` opens USB serial (COM) ports, so scans never go
  to another window. Keyboard-mode scanners type into the Pack screen's box
  while the window is in front.
- **Pack:** `Pack.cs` follows `next/pack.js`: "P<id>" (packing slip) opens a
  box, "P<id>:<MATERIAL>" ticks that order's labels on that material, other
  rows are taps. When all are checked it asks the site for the label rate
  (`class-station-auto-ship.php`), counts down 8 seconds (Esc or any scan
  stops it), buys it and prints it.
- **Print tab:** `DashboardView.cs` shows the dashboard (Print runs by
  default) in WebView2, the Edge engine Windows 10/11 already have. The
  WebView2 DLLs are embedded resources (`Embedded.Hook()` loads them;
  the native WebView2Loader.dll is written to `WebView2Bin\`), so the
  exe is still the only download. Sign-in lives in `WebView2Data\`.
- **Local test:** `station.json` may point at `http://localhost` or
  `http://127.0.0.1` for a fake site. Mono runs it on Linux for layout
  checks (no printers, WMI or COM ports there).

## 3.0 look (plugin 0.9.64)

Chrome.cs draws the side rail brand (the logo's cyan/magenta/yellow stripes and "YeffoDesign"), icon rail items (Segoe Fluent Icons / Segoe MDL2 Assets glyphs, magenta bar on the open tab) and the status bar along the bottom (scanner, label printer, VersaWorks hot folders, site). Theme colors match the dashboard. Rail: Pack, Print (dashboard on Print runs), 3D Print (3.5.0), Admin (the same dashboard view on Home, so the whole admin is in the app), Print queue, Settings. Print queue lists the site's last 30 jobs (GET admin/next/print-queue?history=1 with the station key) with Again, which sets the job back to pending and checks right away.

## Vinyl swap prompt (3.1.0)

Station.cs holds a pending sheet job whose material differs from the vinyl the app last heard was loaded (station.json "vinyl"), and MainForm shows a magenta "Load Holographic vinyl" banner across every tab (window comes forward, tray balloon, sound). "Loaded, send it" saves that vinyl and checks right away. The oldest waiting sheet picks the vinyl; other sheets for it go with it. Labels and packing slips never wait. On by default; Settings has the switch (station.json "swap_prompt"). The first sheet after install always asks, since the loaded vinyl isn't known yet.

## Every sheet scanned (3.2.0, plugin 0.9.69)

When an order's material takes more than one panel or sheet, each header barcode carries its own number, "P1188:WHITEG:2/3" (label-print.js sheetCoder; numbered across every file when a big order is split). Pack.cs notes each one in Scanned and ticks that material's label rows only once sheets 1 to 3 are all in, so the box can't finish (or auto-buy the label) with a sheet missing. A row part way shows "1 OF 3 SHEETS"; scanning the same sheet twice warns and says which are left. Scanned sheets are saved with the box (POST admin/next/pack/{id} "scanned"), so the dashboard's Pack screen carries on from the same place. A lone sheet still reads "P1188:WHITEG" and sheets printed before 0.9.69 tick the material in one scan as before. Tapping a row still checks it by hand.

## Remake packing slips (3.3.0, plugin 0.9.76)

A remake prints its own slip when it's made. The slip job's `/slip` answer carries `barcode` ("P1188", or "P1188R1" for a remake) and the app draws that. Scanning a remake's slip opens the remake's box and ticks its packing slip row. The site holds remake slips back from apps older than 3.3.0, which would draw the original order's barcode.

## QR codes on slips (3.4.0, plugin 0.9.79)

The `/slip` answer also carries `qr`, the code's squares as rows of 1 and 0, and `Printing.cs` DrawQr draws them at the top right (up to 0.52", whole printer dots). The text inside is the same as `barcode`, so `Pack.cs` reads old and new prints alike. Without `qr` (an older site) the slip falls back to Code 128 bars.

## 3D Print tab (3.5.0, plugin 0.9.117)

The same dashboard view on `#/print-3d` (every 3D print to make), with its own shortcuts on top: 3D prints, Filament, Reorder list. `DashboardView.cs` saves a downloaded `.3mf` to Downloads like any other file, without the download bubble, and `BambuStudio.cs` opens it: in the copy that's running, else in Program Files, else with whatever Windows opens .3mf files with. If nothing opens it, a message says where the file is. The dashboard knows it's inside the app by `YeffoStation/<version>` at the end of the browser name.
