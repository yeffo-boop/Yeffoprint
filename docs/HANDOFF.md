# Current handoff

**Packing slips built into the Windows station · claude/project-thread-7skhgq from 6caee9af (0.9.31 live)**

Goal (owner 2026-12-16: slips weren't printing because the station wanted the old packing slip script + its folder; "can it not just all be together?"): the station prints packing slips itself.

Done: includes/woocommerce/class-packing-slip-lines.php builds 4x6 slip lines from the order (Template batches from _yp_variants/_yp_template_snapshot, other items from formatted meta). Print queue controller queues one 'slip' job per paid order (payment_complete or unpaid-to-paid status change; meta _yp_station_slip_queued), serves GET /admin/next/print-queue/{id}/slip, gives slip jobs only to stations sending X-YP-Station-Version >= 1.1.0. Setup: print_slips (default on), slip_printer ('' = label printer); packing_slips always false so station 1.0.0 stops its child script. Station 1.1.0: Send-PackingSlip (GDI+ port of the old script), Stop-OldSlipScript at start and every report. Admin: Print station "Packing slips" section, jobs list "Packing slip for #N", order page "Send slip to print station". tools/packing-slips removed. Plugin 0.9.32.
Checks: local site, paid transition queues exactly one job; v1.0.0 station gets 0 jobs, v1.1.0 gets it; slip lines render; order page button and settings save work. PowerShell parses (pwsh 7 on Linux); GDI+ printing not run (Windows only).
Pending owner: "merge"; first real slip on the print PC (station self-updates within the hour). 5x9 perf ship panels after his test strip.
Next step: wait for owner review.
