"""Adds the tablet / capsule count line to the bag templates. Input: the live files
(templates/{id}/configurator, svg.markup and svg_tall.markup) as {id}-svg.svg and
{id}-svg_tall.svg in argv[1]; output to argv[2] with the same names.

The count field is listed in the main file (own fields are read from there) and
drawn only in the tall file, the one bags use."""
import json, sys
src, out = sys.argv[1:3]
DESC = '<desc id="label-fields">' + json.dumps([{
    "id": "count", "label": "Tablet or capsule count", "type": "text", "max": 30,
    "example": "60 Capsules", "for_size": "bag",
    "help": "How many are in the bag, typed the way it should print.",
}]).replace('&', '&amp;') + '</desc>'
def line(x, y, box, attrs):
    bx, by, bw, bh = box
    return (f'<text x="{x}" y="{y}" {attrs}>{{count}}</text>',
            f'<rect id="box-count" x="{bx}" y="{by}" width="{bw}" height="{bh}" fill="none"/>')
TALL = {
    # Grid: at the foot of the QR panel, just above the LOT / EXP panel.
    384: ('<text x="250" y="2560"', *line(250, 2325, (250, 2205, 1260, 150), 'class="sans" font-size="125" font-weight="700" letter-spacing="4"')),
    # Spectrum: under the QR spot, above the small print.
    380: ('<text x="260" y="2570"', *line(260, 2270, (260, 2150, 1100, 150), 'class="sans" font-size="125" font-weight="700" letter-spacing="4"')),
    # Botanica: last line, under LOT / EXP.
    279: ('<text x="70" y="875"', *line(70, 943, (70, 900, 660, 58), 'class="s" font-size="44" font-weight="700" letter-spacing="1" style="fill:var(--yp-text,#25493B)"')),
}
for i, (before, text, box) in TALL.items():
    for name in ('svg', 'svg_tall'):
        s = open(f'{src}/{i}-{name}.svg').read()
        assert '{count}' not in s and 'label-fields' not in s
        if name == 'svg':
            at = s.index('>', s.index('<svg')) + 1
            s = s[:at] + DESC + s[at:]
        else:
            assert s.count(before) == 1
            s = s.replace(before, text + before)
            s = s[:s.rindex('</svg>')] + box + s[s.rindex('</svg>'):]
        open(f'{out}/{i}-{name}.svg', 'w').write(s)
