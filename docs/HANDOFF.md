# Current handoff

**Template completeness (Jeff 2026-12-20) · claude/project-thread-ikx58p · in progress**

Goal: every label template has logo spot, Research Use Only switch, color parts, LOT/EXP, QR + design-note spots, 10mL and Vial Box (with a box file). Review sheet per batch before anything goes live.
Done: 15 new templates live (IDs 1186-1228 step 3) with all of the above; files in docs/label-templates/2026-12-20/. Blueprint/Helix/Mineral/Spectrum 259 tagged Peptide & Vial. Audit table: project files label-svgs/audit-2026-12-20/audit.md.
Live edits go through PUT yeffoprint-core/v1/admin/template/{id} from a signed-in admin tab (template data lives in the DB, not git). Strip stacked yp-svg-* CSS scopes before re-saving stored markup.
Batch 1 logo spots LIVE 2026-12-20 (Apex 993, Paddock 996, Summit 999, Ember 1002 label + box; Spectra 688, Clarity 686, Core 684 box copies). Files + generator: docs/label-templates/2026-12-20-logo-spots/ (_make.py edits the live payload markup). Any id starting logo- becomes a logo spot, so name helper ids otherwise.
Batch 2 LIVE 2026-12-20 (Pure 32, Evergreen 390, Rainbow 83, Dark 109, Bold 105, Modern 97; RUO switch added to boxes): docs/label-templates/2026-12-20-logo-spots/batch2/. A logo rect may carry a transform (Pure's is rotated -90); the renderer copies it onto the image.
Batch 3 LIVE 2026-12-20 (Midnight 375, Noir 371, Botanica 279 incl. tall, Apothecary 267, Blueprint 265): docs/label-templates/2026-12-20-logo-spots/batch3/ (commit bc7c124e). Prism Glass 373 files are there too but need PR #577 (logo-<spot>-off groups) merged and live first; then PUT svg/svg_box/svg_tall for 373.
Next step: after #577 is live, upload Prism 373; then batch 4 (Helix 263, Mineral 261, Spectrum 259, Deep Blue 95, Molecular 93, Research 91), review sheet to Jeff.
