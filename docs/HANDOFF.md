# Current handoff

**Template completeness (Jeff 2026-12-20) · claude/project-thread-ikx58p · in progress**

Goal: every label template has logo spot, Research Use Only switch, color parts, LOT/EXP, QR + design-note spots, 10mL and Vial Box (with a box file). Review sheet per batch before anything goes live.
Done: 15 new templates live (IDs 1186-1228 step 3) with all of the above; files in docs/label-templates/2026-12-20/. Blueprint/Helix/Mineral/Spectrum 259 tagged Peptide & Vial. Audit table: project files label-svgs/audit-2026-12-20/audit.md.
Live edits go through PUT yeffoprint-core/v1/admin/template/{id} from a signed-in admin tab (template data lives in the DB, not git). Strip stacked yp-svg-* CSS scopes before re-saving stored markup.
Next step: batch 1 of older templates: logo spots on Apex 993, Paddock 996, Summit 999, Ember 1002 (label + box) and box copies of Spectra 688, Clarity 686, Core 684; review sheet to Jeff.
