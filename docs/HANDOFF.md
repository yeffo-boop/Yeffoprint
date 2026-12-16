# Current handoff

**Build Brand Studio, Profitability, Remakes, Scan-to-pack · claude/project-thread-j3lrzr restarted from Prod after #543 merged**

Goal (owner 2026-12-16: "I want to build all of this", after mockups in project files mockups/brand-studio-profit/): four features, one PR each, in this order: Profitability, Remakes, Scan-to-pack, Brand Studio.

Closed: Profitability (0.9.35, PR #538) and Remakes (0.9.36, PR #543), both merged 2026-12-16.
This branch: Scan-to-pack (0.9.37). Checked: the Code 128 header barcode decodes from a rendered PDF at 600 and 200 dpi (zxing-cpp); Pack flow on local WP (scan opens the box, warning for another order's sheet, taps, done goes to #/ship). Not tested: a real print run PDF with SVG templates, phone camera (BarcodeDetector works in Chrome on Android, not iPhone Safari), USB scanner.
Related: thread "Build Windows print station desktop app" may read the scanner in a station app and use the Pack screen.
Next step: after this PR merges, restart the branch from Prod and build Brand Studio (user meta brands; My Account page; configurator prefill of brand name, colors and logo field in yeffoprint/assets/js/configurator.js).
