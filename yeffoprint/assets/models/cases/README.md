# 3D print case models

Live 3D previews on 3D print product pages (assets/js/print-3d.js). One
`.ypb` file per case size, converted from Jeff's Bambu Studio 3MF projects
(Slicer Files/3mL Storage and 10mL Storage) with
`tools/print-models/convert.py`. Add a new case: convert its 3MF, drop the
`.ypb` here, add a label to `index.json`, then pick it for a size in the
admin app (Catalog > 3D Prints > Sizes > 3D model).

The 3MF must hold the case assembled with the lid lying open flat behind
the base (how Jeff's files are laid out): `Box - Bottom` or
`Box Waterproof` (Base), `Box - Lid`, `Box - Latch*`, `Box - Seal` (TPU,
always grey) and `Insert`. The lid and latches are stored relative to the
hinge line so the page can swing the lid open and shut.

`.ypb` layout: `YPB1`, uint32 header length, JSON header
(`parts[]` with role, vertex/index counts and byte offsets, `hinge`,
`scale`), then per part int16 positions (x `scale` mm), int8 normals and
uint16/uint32 indices. Y is up, the case front faces +Z.

pep10-80 comes from a print plate, not an assembly: tools/print-models/asm80.py
places its parts the way the 40ct file assembles.
