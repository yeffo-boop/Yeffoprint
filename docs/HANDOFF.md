# Current handoff

**Template completeness (Jeff 2026-12-20) · claude/project-thread-ikx58p · in progress**

Goal: every label template has logo spot, Research Use Only switch, color parts, LOT/EXP, QR + design-note spots, 10mL and Vial Box (with a box file). Review sheet per batch before anything goes live.
Done: 15 new templates live (IDs 1186-1228 step 3) with all of the above; files in docs/label-templates/2026-12-20/. Blueprint/Helix/Mineral/Spectrum 259 tagged Peptide & Vial. Audit table: project files label-svgs/audit-2026-12-20/audit.md.
Live edits go through PUT yeffoprint-core/v1/admin/template/{id} from a signed-in admin tab (template data lives in the DB, not git). Strip stacked yp-svg-* CSS scopes before re-saving stored markup.
Batch 1 logo spots LIVE 2026-12-20 (Apex 993, Paddock 996, Summit 999, Ember 1002 label + box; Spectra 688, Clarity 686, Core 684 box copies). Files + generator: docs/label-templates/2026-12-20-logo-spots/ (_make.py edits the live payload markup). Any id starting logo- becomes a logo spot, so name helper ids otherwise.
Batch 2 LIVE 2026-12-20 (Pure 32, Evergreen 390, Rainbow 83, Dark 109, Bold 105, Modern 97; RUO switch added to boxes): docs/label-templates/2026-12-20-logo-spots/batch2/. A logo rect may carry a transform (Pure's is rotated -90); the renderer copies it onto the image.
Batch 3 LIVE 2026-12-20 (Midnight 375, Noir 371, Botanica 279, Apothecary 267, Blueprint 265, and Prism Glass 373 after #577 went live): docs/label-templates/2026-12-20-logo-spots/batch3/ (commit bc7c124e).
Labs 87: a lone label word above a slot ("BEYOND USE" over "DATE: {exp}") drops off with a blank field when named show-<slot>-new (here show-exp-new).
Batch 4 LIVE 2026-12-20 (Helix 263, Mineral 261, Spectrum 259, Deep Blue 95, Molecular 93, Research 91; label + box, Spectrum label gained QR/note/RUO, notes moved clear of names on Helix/Deep Blue): docs/label-templates/2026-12-20-logo-spots/batch4/ (commit d4cf272b).
Batch 5 LIVE 2026-12-20 (Scientific 85; Professional 89 and Labs 87 v2 without the Injection wording, bigger wrapping names, Labs gained QR + RUO switch): docs/label-templates/2026-12-20-logo-spots/batch5/ (commit f35d266b). Logo spots now on every live SVG template.
10mL + Vial Box LIVE 2026-12-20 3:13 PM PT: size 23 added to Noir 371, Botanica 279, Spectrum 358, Grid 384, Spectrum 380; Vial Box 921 + new box files for 358/384/380; Grid/380 portrait art moved to svg_tall, new wide main files; wide skincare files got bigger small text for 10mL. Files docs/label-templates/2026-12-20-10ml-box/ (commit 281985a6).
Bio-Pen 177: built from Jeff's Pen_Template.svg (51x45 viewBox 144.2x127.2; logo-top-left replaces the brand, compound/strength slots, RUO switch on the band, note spot replaces product-specific lines, LOT/EXP + QR in bottom band). Files docs/label-templates/2026-12-20-bio-pen/ (build.py takes the source SVG minus its embedded image). Review sheet sent; awaiting Jeff before PUT svg (keep sizes/materials).
Next step: after Jeff OKs Bio-Pen, upload; then extra color parts (Prism 373, Spectrum 358).
