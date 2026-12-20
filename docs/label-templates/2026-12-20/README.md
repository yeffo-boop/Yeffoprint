# 15 new label templates (2026-12-20)

Source: Jeff's "YeffoDesign-15-Label-SVGs" lookbook (450 x 210 viewBox, 45 x 21 mm).
`_build.py <source dir> <out dir>` makes these files. They are not live until
they are uploaded as Templates (admin Templates drawer, or PUT admin/template/{id}).

What the build changes in every file:
- Sample brand "ALDER LAB" removed (no branding on templates). Its spot is a
  customer logo spot `logo-top-left`.
- `{compound}` with a `box-compound-wrap` fit box (long names wrap to two
  lines), `{strength}` with `box-strength`, `LOT {batch}` and `EXP {exp}`
  (EXP added; both drop off when blank). LOT/EXP raised from 12 to 14-15 units.
- Designs 03 and 12 split the amount into number + unit; both are one
  `{strength}` now (the Strength field already holds "10 mg").
- "Research use only / Not for human or veterinary use" in
  `show-research-use-only`, so the Research Use Only = No answer hides it.
- Every painted shape is named for a color part (bg, text, accent, accent-2,
  color-*), so customers can recolor it.
- Rounded trim clip squared off: the cut line and corner come from the order
  (Corner Finish), not the art.
- Text kept 24 units in from the left and lines ended at 426, because the
  10mL size (60 x 30) cover-crops 15 units off each side. Green Trace's frame
  is scaled 93% for the same reason.
- NET MASS / MASS NET headings removed (Jeff 2026-12-20).
- QR spot `qr` and production design-note spot `box-note` (takes the first RUO line's place via note-off).
- Vial Box copies in vial-box/ (_build_box.py).
