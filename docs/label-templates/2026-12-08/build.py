"""Builds the four new label template SVGs (45x21 mm, viewBox 1800x840) + Vial Box copies."""
import base64, io, math, os, sys
from fontTools import subset
from fontTools.ttLib import TTFont

FONTS = '/tmp/fonts/'
OUT = sys.argv[1] if len(sys.argv) > 1 else '/tmp/work/out/'
os.makedirs(OUT, exist_ok=True)
W, H = 1800, 840
CHARS = ''.join(chr(c) for c in range(0x20, 0x7F)) + '·–—°±µμ®™×é'

_font_cache = {}
def font_face(family, file, weight, style='normal'):
    key = (family, file)
    if key not in _font_cache:
        opts = subset.Options(); opts.flavor = 'woff2'; opts.layout_features = ['kern', 'liga']
        opts.name_IDs = []; opts.notdef_outline = True
        f = TTFont(FONTS + file)
        s = subset.Subsetter(opts); s.populate(text=CHARS); s.subset(f)
        buf = io.BytesIO(); f.flavor = 'woff2'; f.save(buf)
        _font_cache[key] = base64.b64encode(buf.getvalue()).decode()
    return "@font-face{font-family:'%s';font-weight:%s;font-style:%s;src:url(data:font/woff2;base64,%s) format('woff2');}" % (family, weight, style, _font_cache[key])

def outline_text(file, text, x, y, size, anchor='start', ls=0):
    """Fixed art text as a path (no font needed)."""
    from fontTools.pens.svgPathPen import SVGPathPen
    from fontTools.pens.transformPen import TransformPen
    f = TTFont(FONTS + file); gs = f.getGlyphSet(); cmap = f.getBestCmap(); upm = f['head'].unitsPerEm
    sc = size / upm
    widths = [f['hmtx'][cmap[ord(ch)]][0] * sc + ls for ch in text]
    total = sum(widths) - ls
    cx = x - (total / 2 if anchor == 'middle' else total if anchor == 'end' else 0)
    d = []
    for ch, w in zip(text, widths):
        pen = SVGPathPen(gs)
        gs[cmap[ord(ch)]].draw(TransformPen(pen, (sc, 0, 0, -sc, cx, y)))
        d.append(pen.getCommands()); cx += w
    return ' '.join(d), total

def poly(pts):
    return 'M' + ' L'.join('%.1f %.1f' % p for p in pts) + 'Z'

def hexagon(cx, cy, r, flat=True):
    a0 = 0 if flat else 30
    return [(cx + r * math.cos(math.radians(a0 + 60 * i)), cy + r * math.sin(math.radians(a0 + 60 * i))) for i in range(6)]

def svg_doc(title, w, h, rx, fonts, body, defs=''):
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}">
  <title>{title}</title>
  <defs>
    <style>{''.join(fonts)}</style>
    <clipPath id="shape"><rect width="{w}" height="{h}" rx="{rx}"/></clipPath>{defs}
  </defs>
  <g clip-path="url(#shape)">
{body}
  </g>
</svg>
'''

def T(txt, x, y, fam, size, weight=400, anchor='start', ls=0, fill='#000', italic=False, extra=''):
    it = ' font-style="italic"' if italic else ''
    lsa = f' letter-spacing="{ls}"' if ls else ''
    return f'<text x="{x}" y="{y}" font-family="{fam}" font-size="{size}" font-weight="{weight}"{it}{lsa} text-anchor="{anchor}" fill="{fill}"{extra}>{txt}</text>'

def box(name, x, y, w, h):
    return f'<rect id="box-{name}" x="{x}" y="{y}" width="{w}" height="{h}" fill="none"/>'

# ---------------------------------------------------------------- 1. APEX (racing, black + lime)
KANIT = "'YP Kanit', 'Kanit', 'Arial Black', Arial, sans-serif"
MONT = "'YP Montserrat', 'Montserrat', Arial, Helvetica, sans-serif"

def apex():
    BG, TX, AC = '#0A0A0A', '#FFFFFF', '#DCFA05'
    fonts = [font_face('YP Kanit', 'Kanit-900i.ttf', 900, 'italic'), font_face('YP Montserrat', 'Montserrat-700.ttf', 700), font_face('YP Montserrat', 'Montserrat-600.ttf', 600)]
    S = 9  # line weight
    def slash(xb, yb, yt, w, slant):  # parallelogram, bottom-left at xb
        return poly([(xb, yb), (xb + w, yb), (xb + w + slant, yt), (xb + slant, yt)])
    acc = []
    acc.append(f'<path d="{poly([(0, 0), (284, 0), (0, 288)])}"/>')                       # top-left wedge
    acc.append(f'<path d="{poly([(1622, 582), (1800, 582), (1800, 372)])}"/>')            # right wedge
    acc.append(f'<path d="{poly([(1112, 840), (1193, 759), (1800, 759), (1800, 840)])}"/>')  # bottom band
    acc.append(f'<path d="{slash(268, 140, 67, 74, 58)}"/>')                                # lime slash (top left)
    acc.append(f'<rect x="112" y="414" width="1210" height="17"/>')                         # rule under name
    lines = (f'<polyline points="-10,370 160,176 1222,176 1257,145 1810,145" />'
             f'<polyline points="-10,672 1238,672" />'
             f'<polyline points="1077,850 1478,430 1702,430" />')
    acc.append(f'<g fill="none" stroke="{AC}" stroke-width="{S}">{lines}</g>')
    # molecule
    R = 64; hx = [(1452, 655), (1548, 600), (1644, 655)]
    mol = ''.join(f'<path d="{poly(hexagon(cx, cy, R))}"/>' for cx, cy in hx)
    v2 = hexagon(*hx[1], R)[5]; v3r = hexagon(*hx[2], R)[0]; v1l = hexagon(*hx[0], R)[3]; v3bl = hexagon(*hx[2], R)[2]
    mol += f'<path d="M{v2[0]:.1f} {v2[1]:.1f} L1612 492"/>'
    mol += f'<path d="M{v3r[0]:.1f} {v3r[1]:.1f} L1758 655"/>'
    mol += f'<path d="M{v1l[0]:.1f} {v1l[1]:.1f} L1348 {v1l[1]:.1f}"/>'
    mol += f'<path d="M{v3bl[0]:.1f} {v3bl[1]:.1f} L1560 764 L1494 764"/>'
    acc.append(f'<g fill="none" stroke="{AC}" stroke-width="11" stroke-linejoin="round">{mol}</g>')
    acc.append(f'<g><circle cx="1612" cy="492" r="15"/><circle cx="1762" cy="655" r="15"/><circle cx="1560" cy="764" r="15"/></g>')
    accent = f'    <g id="accent" fill="{AC}">{"".join(acc)}</g>\n'

    # white: slashes top-left + top-right
    wsl = slash(196, 140, 67, 46, 58)
    tr = ''.join(f'<path d="{slash(1418 + i * 64, 111, 62, 40, 32)}"/>' for i in range(5))
    # strength chip (follows Text color) + its slashes and number (follow Background color)
    chip = poly([(0, 477), (984, 477), (873, 642), (0, 642)])
    chip_sl = ''.join(f'<path d="{slash(712 + i * 52, 612, 506, 22, 70)}"/>' for i in range(4))
    cy = (205 + 404) / 2
    body = (f'    <rect id="bg" width="{W}" height="{H}" fill="{BG}"/>\n' + accent +
            f'    <path data-name="text" d="{chip}" fill="{TX}"/>\n'
            f'    <g data-name="bg" fill="{BG}">{chip_sl}\n'
            f'      {T("{strength}", 158, 610, KANIT, 140, 900, "start", 0, BG, True)}\n    </g>\n'
            f'    <g id="text" fill="{TX}">\n'
            f'      <path d="{wsl}"/>{tr}\n'
            f'      {T("{compound}", 900, round(295 + 0.644 * 154 / 2), KANIT, 154, 900, "middle", 0, TX, True)}\n'
            f'      {T("RESEARCH USE ONLY", 112, 765, MONT, 64, 600, "start", 15.5, TX)}\n'
            f'      {T("LOT {batch}", 420, 103, MONT, 44, 700, "start", 3, TX)}\n'
            f'      {T("EXP {exp}", 1380, 103, MONT, 44, 700, "end", 3, TX)}\n'
            f'    </g>\n'
            + box('compound-wrap', 110, 178, 1580, 234) + '\n'
            + box('strength', 150, 450, 560, 222) + '\n'
            + box('batch', 420, 58, 440, 58) + '\n'
            + box('exp', 920, 58, 460, 58) + '\n')
    return svg_doc('Apex', W, H, 44, fonts, body)

# ---------------------------------------------------------------- 2. PADDOCK (cream + orange "01")
def paddock():
    BG, TX, AC = '#FCF2E2', '#0B0B0B', '#F04E01'
    fonts = [font_face('YP Montserrat', 'Montserrat-800.ttf', 800), font_face('YP Montserrat', 'Montserrat-600.ttf', 600), font_face('YP Montserrat', 'Montserrat-500.ttf', 500)]
    X0 = 178
    d01, w01 = outline_text('BarlowCondensed-800.ttf', '01', 0, 0, 100)
    # scale "01" to 620 tall cap (Barlow cap 0.70) and right edge at 1752
    sy = 620 / 70.0; sx = 525 / w01; tx = 1752 - w01 * sx; ty = 168 + 620
    acc = [f'<path d="{poly([(1377, 0), (1800, 0), (1800, 127), (1283, 127)])}"/>',
           f'<rect x="57" y="148" width="60" height="562"/>',
           f'<path d="{poly([(0, 738), (1012, 738), (930, 840), (0, 840)])}"/>',
           f'<path transform="translate({tx:.1f} {ty:.1f}) scale({sx:.4f} {sy:.4f})" d="{d01}"/>']
    for i in range(3):   # bottom slashes
        x = 1032 + i * 64
        acc.append(f'<path d="{poly([(x, 738), (x + 42, 738), (x + 42 - 64, 818), (x - 64, 818)])}"/>')
    for i in range(3):   # top-left slashes
        x = 128 + i * 46
        acc.append(f'<path d="{poly([(x, 40), (x + 26, 40), (x + 26 - 36, 88), (x - 36, 88)])}"/>')
    accent = (f'    <g id="accent" fill="{AC}">{"".join(acc)}\n'
              f'      <rect x="3" y="3" width="{W - 6}" height="{H - 6}" rx="41" fill="none" stroke="{AC}" stroke-width="6"/>\n    </g>\n')
    body = (f'    <rect id="bg" width="{W}" height="{H}" fill="{BG}"/>\n' + accent +
            f'    <g id="text" fill="{TX}">\n'
            f'      <rect x="{X0}" y="122" width="1062" height="6"/>\n'
            f'      <rect x="{X0}" y="519" width="972" height="7"/>\n'
            f'      <rect x="655" y="562" width="7" height="140"/>\n'
            f'      {T("{compound}", X0 - 6, round(336 + 0.7 * 180 / 2), MONT, 180, 800, "start", 0, TX)}\n'
            f'      {T("{strength}", X0 - 4, 680, MONT, 138, 800, "start", -2, TX)}\n'
            f'      {T("RESEARCH", 712, 615, MONT, 74, 500, "start", 1, TX)}\n'
            f'      {T("USE ONLY", 712, 685, MONT, 74, 500, "start", 1, TX)}\n'
            f'      {T("LOT {batch}", 262, 86, MONT, 42, 600, "start", 2, TX)}\n'
            f'      {T("EXP {exp}", 1240, 86, MONT, 42, 600, "end", 2, TX)}\n'
            f'    </g>\n'
            + box('compound-wrap', X0 - 6, 160, 1010, 340) + '\n'
            + box('strength', X0 - 4, 545, 455, 172) + '\n'
            + box('batch', 262, 38, 440, 60) + '\n'
            + box('exp', 760, 38, 480, 60) + '\n')
    return svg_doc('Paddock', W, H, 44, fonts, body)

# ---------------------------------------------------------------- 3. SUMMIT (cream, navy, gold, mountains)
SERIF_M = "'YP Merriweather', 'Merriweather', Georgia, 'Times New Roman', serif"
def summit():
    BG, TX, AC, NAVY, BT = '#F4EFE5', '#0A1422', '#D4A23A', '#0F2347', '#FFFFFF'
    fonts = [font_face('YP Merriweather', 'Merriweather-900.ttf', 900), font_face('YP Montserrat', 'Montserrat-700.ttf', 700), font_face('YP Montserrat', 'Montserrat-600.ttf', 600)]
    C1 = 'M0 0 L885 0 C 600 40, 260 130, 0 262 Z'
    C1s = 'M-10 267 C 260 135, 600 45, 890 -2'
    C2 = 'M20 850 C 400 640, 950 515, 1810 385 L1810 850 Z'
    C2s = 'M20 850 C 400 640, 950 515, 1810 385'
    defs = ('\n    <linearGradient id="sheen" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFFFFF" stop-opacity="0.45"/><stop offset="0.5" stop-color="#FFFFFF" stop-opacity="0"/><stop offset="1" stop-color="#000000" stop-opacity="0.18"/></linearGradient>'
            '\n    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0F2347" stop-opacity="0"/><stop offset="1" stop-color="#0F2347" stop-opacity="0.9"/></linearGradient>')
    # mountains: back range, main massif, snow, foothills/forest
    back = poly([(0, 470), (110, 430), (190, 440), (260, 400), (330, 420), (420, 445), (560, 500), (690, 540), (780, 548), (880, 560), (1000, 585), (1080, 640), (0, 700)])
    main = poly([(0, 560), (60, 520), (120, 490), (160, 505), (220, 455), (285, 400), (330, 365), (372, 412), (410, 430), (470, 470), (520, 485), (600, 535), (680, 568), (780, 590), (900, 625), (960, 700), (0, 740)])
    shade = poly([(330, 365), (372, 412), (410, 430), (470, 470), (520, 485), (600, 535), (680, 570), (560, 600), (430, 560), (360, 470)])
    snow = (poly([(330, 365), (300, 395), (318, 398), (296, 430), (332, 412), (346, 440), (360, 408), (372, 412)]) + ' ' +
            poly([(120, 490), (100, 510), (124, 506), (116, 525), (140, 508), (160, 505)]))
    front = poly([(0, 640), (80, 600), (160, 610), (240, 580), (330, 600), (420, 590), (520, 620), (640, 648), (760, 668), (860, 700), (880, 800), (0, 840)])
    mtn = (f'    <g id="mountains">\n'
           f'      <path d="{back}" fill="#B9C9DF"/>\n      <path d="{main}" fill="#4E6FA6"/>\n'
           f'      <path d="{shade}" fill="#2D4C83"/>\n      <path d="{snow}" fill="#E8EFF8"/>\n'
           f'      <path d="{front}" fill="#1B3263"/>\n      <rect x="0" y="520" width="1100" height="320" fill="url(#sky)"/>\n    </g>\n')
    cx = 900
    pill_x, pill_w, pill_y, pill_h = cx - 325, 650, 372, 140
    body = (f'    <rect id="bg" width="{W}" height="{H}" fill="{BG}"/>\n' + mtn +
            f'    <g id="color-bands" fill="{NAVY}"><path d="{C1}"/><path d="{C2}"/></g>\n'
            f'    <g id="accent" fill="{AC}">\n'
            f'      <g fill="none" stroke="{AC}"><path d="{C1s}" stroke-width="10"/><path d="{C2s}" stroke-width="12"/>'
            f'<rect x="5" y="5" width="{W - 10}" height="{H - 10}" rx="55" stroke-width="10"/></g>\n'
            f'      <rect x="{pill_x}" y="{pill_y}" width="{pill_w}" height="{pill_h}" rx="{pill_h / 2}"/>\n'
            f'      <rect x="1000" y="682" width="320" height="4"/>\n'
            f'    </g>\n'
            f'    <rect x="{pill_x}" y="{pill_y}" width="{pill_w}" height="{pill_h}" rx="{pill_h / 2}" fill="url(#sheen)"/>\n'
            f'    <g id="text" fill="{TX}">\n'
            f'      {T("{compound}", cx, 316, SERIF_M, 212, 900, "middle", 0, TX)}\n'
            f'      {T("{strength}", cx, round(pill_y + pill_h / 2 + 0.743 * 118 / 2), SERIF_M, 118, 900, "middle", 0, TX)}\n'
            f'    </g>\n'
            f'    <g id="color-band-text" fill="{BT}">\n'
            f'      {T("RESEARCH USE ONLY", 1160, 658, MONT, 68, 700, "middle", 3, BT)}\n'
            f'      {T("NOT FOR HUMAN", 1160, 744, MONT, 46, 600, "middle", 6, BT)}\n'
            f'      {T("OR VETERINARY USE", 1160, 796, MONT, 46, 600, "middle", 6, BT)}\n'
            f'      {T("LOT {batch}", 58, 78, MONT, 32, 600, "start", 2, BT)}\n'
            f'      {T("EXP {exp}", 58, 120, MONT, 32, 600, "start", 2, BT)}\n'
            f'    </g>\n'
            + box('compound-wrap', 420, 70, 960, 256) + '\n'
            + box('strength', pill_x + 40, pill_y - 18, pill_w - 80, 178) + '\n'
            + box('batch', 58, 45, 300, 44) + '\n'
            + box('exp', 58, 87, 250, 44) + '\n')
    return svg_doc('Summit', W, H, 60, fonts, body, defs)

# ---------------------------------------------------------------- 4. EMBER (black, orange hexes)
SERIF_S = "'YP Source Serif', 'Source Serif 4', Georgia, 'Times New Roman', serif"
def ember():
    BG, TX, AC = '#0E0E0F', '#FFFFFF', '#F28A1A'
    fonts = [font_face('YP Source Serif', 'SourceSerif4-700.ttf', 700), font_face('YP Montserrat', 'Montserrat-700.ttf', 700), font_face('YP Montserrat', 'Montserrat-600.ttf', 600)]
    defs = ('\n    <radialGradient id="glow" cx="0.4" cy="0.45" r="0.75"><stop offset="0" stop-color="#FFFFFF" stop-opacity="0.035"/><stop offset="1" stop-color="#000000" stop-opacity="0.35"/></radialGradient>'
            '\n    <linearGradient id="sheen" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFFFFF" stop-opacity="0.4"/><stop offset="0.55" stop-color="#FFFFFF" stop-opacity="0"/><stop offset="1" stop-color="#000000" stop-opacity="0.2"/></linearGradient>')
    R = 108
    hexes = [(1640, 150), (1546, 313), (1734, 313), (1640, 476)]
    hx = ''.join(f'<path d="{poly(hexagon(cx, cy, R, flat=False))}"/>' for cx, cy in hexes)
    hx += f'<path d="M1452 96 L1359 150 L1359 258 L1452 312"/>'   # partial hex, top left
    # double-bond marks
    def inner(cx, cy, i, k=0.72):
        p = hexagon(cx, cy, R * k, flat=False); a, b = p[i], p[(i + 1) % 6]
        a = (a[0] + (b[0] - a[0]) * 0.2, a[1] + (b[1] - a[1]) * 0.2); b = (b[0] + (a[0] - b[0]) * 0.25, b[1] + (a[1] - b[1]) * 0.25)
        return f'<path d="M{a[0]:.1f} {a[1]:.1f} L{b[0]:.1f} {b[1]:.1f}"/>'
    hx += inner(1640, 150, 3) + inner(1546, 313, 3) + inner(1640, 476, 4)
    cx = 760
    pill_w, pill_h = 740, 170; pill_x, pill_y = cx - pill_w / 2, 382
    body = (f'    <rect id="bg" width="{W}" height="{H}" fill="{BG}"/>\n'
            f'    <rect width="{W}" height="{H}" fill="url(#glow)"/>\n'
            f'    <g id="accent" fill="{AC}">\n'
            f'      <g fill="none" stroke="{AC}" stroke-width="20"><polyline points="-10,96 965,96 1010,62 1326,62 1372,24 1810,24"/>'
            f'<polyline points="-10,806 1290,806 1335,772 1810,772"/></g>\n'
            f'      <g fill="none" stroke="{AC}" stroke-width="7" stroke-linejoin="round" stroke-linecap="round">{hx}</g>\n'
            f'      <rect x="{pill_x}" y="{pill_y}" width="{pill_w}" height="{pill_h}" rx="{pill_h / 2}"/>\n'
            f'    </g>\n'
            f'    <rect x="{pill_x}" y="{pill_y}" width="{pill_w}" height="{pill_h}" rx="{pill_h / 2}" fill="url(#sheen)"/>\n'
            f'    <g data-name="bg" fill="{BG}">{T("{strength}", cx, round(pill_y + pill_h / 2 + 0.67 * 150 / 2), SERIF_S, 150, 700, "middle", 0, BG)}</g>\n'
            f'    <g id="text" fill="{TX}">\n'
            f'      {T("{compound}", cx, 312, SERIF_S, 224, 700, "middle", 0, TX)}\n'
            f'      {T("RESEARCH USE ONLY", cx, 630, MONT, 72, 700, "middle", 2, TX)}\n'
            f'      {T("NOT FOR HUMAN", cx, 702, MONT, 56, 600, "middle", 3, TX)}\n'
            f'      {T("OR VETERINARY USE", cx, 762, MONT, 56, 600, "middle", 3, TX)}\n'
            f'      {T("LOT {batch}", 1748, 690, MONT, 38, 600, "end", 2, TX)}\n'
            f'      {T("EXP {exp}", 1748, 740, MONT, 38, 600, "end", 2, TX)}\n'
            f'    </g>\n'
            + box('compound-wrap', 230, 108, 1060, 232) + '\n'
            + box('strength', pill_x + 40, pill_y - 20, pill_w - 80, 210) + '\n'
            + box('batch', 1390, 650, 358, 50) + '\n'
            + box('exp', 1390, 700, 358, 50) + '\n')
    return svg_doc('Ember', W, H, 44, fonts, body, defs)


# ================================================================ Vial Box copies (0.875" x 2.25", 350x900)
VW, VH = 350, 900
def apex_box():
    BG, TX, AC = '#0A0A0A', '#FFFFFF', '#DCFA05'
    fonts = [font_face('YP Kanit', 'Kanit-900i.ttf', 900, 'italic'), font_face('YP Montserrat', 'Montserrat-700.ttf', 700), font_face('YP Montserrat', 'Montserrat-600.ttf', 600)]
    def slash(xb, yb, yt, w, sl): return poly([(xb, yb), (xb + w, yb), (xb + w + sl, yt), (xb + sl, yt)])
    R = 34; hx = [(127, 760), (178, 731), (229, 760)]
    mol = ''.join(f'<path d="{poly(hexagon(cx, cy, R))}"/>' for cx, cy in hx)
    acc = (f'<path d="{poly([(0, 0), (130, 0), (0, 130)])}"/>'
           f'<path d="{poly([(0, 900), (0, 860), (40, 820), (350, 820), (350, 900)])}"/>'
           f'<path d="{slash(126, 70, 30, 34, 26)}"/>'
           f'<rect x="40" y="398" width="270" height="9"/>'
           f'<g fill="none" stroke="{AC}" stroke-width="5"><polyline points="-5,175 70,108 360,108"/><polyline points="-5,575 360,575"/></g>'
           f'<g fill="none" stroke="{AC}" stroke-width="6" stroke-linejoin="round">{mol}<path d="M{hexagon(*hx[2], R)[0][0]:.1f} 760 L300 760"/><path d="M{hexagon(*hx[0], R)[3][0]:.1f} 760 L50 760"/></g>'
           f'<circle cx="302" cy="760" r="8"/><circle cx="48" cy="760" r="8"/>')
    chip = poly([(0, 438), (310, 438), (270, 530), (0, 530)])
    body = (f'    <rect id="bg" width="{VW}" height="{VH}" fill="{BG}"/>\n'
            f'    <g id="accent" fill="{AC}">{acc}</g>\n'
            f'    <path data-name="text" d="{chip}" fill="{TX}"/>\n'
            f'    <g data-name="bg" fill="{BG}">{T("{strength}", 142, 504, KANIT, 58, 900, "middle", 0, BG, True)}</g>\n'
            f'    <g id="text" fill="{TX}"><path d="{slash(92, 70, 30, 22, 26)}"/>'
            + ''.join(f'<path d="{slash(226 + i * 34, 64, 36, 20, 16)}"/>' for i in range(3)) + '\n'
            f'      {T("{compound}", 175, round(300 + 0.644 * 64 / 2), KANIT, 64, 900, "middle", 0, TX, True)}\n'
            f'      {T("RESEARCH USE ONLY", 175, 620, MONT, 21, 600, "middle", 3.5, TX)}\n'
            f'      {T("LOT {batch}", 175, 662, MONT, 20, 700, "middle", 1.5, TX)}\n'
            f'      {T("EXP {exp}", 175, 690, MONT, 20, 700, "middle", 1.5, TX)}\n    </g>\n'
            + box('compound-wrap', 18, 145, 314, 240) + '\n' + box('strength', 22, 430, 240, 100) + '\n'
            + box('batch', 30, 642, 290, 28) + '\n' + box('exp', 30, 670, 290, 28) + '\n')
    return svg_doc('Apex Vial Box', VW, VH, 22, fonts, body)

def paddock_box():
    BG, TX, AC = '#FCF2E2', '#0B0B0B', '#F04E01'
    fonts = [font_face('YP Montserrat', 'Montserrat-800.ttf', 800), font_face('YP Montserrat', 'Montserrat-600.ttf', 600), font_face('YP Montserrat', 'Montserrat-500.ttf', 500)]
    d01, w01 = outline_text('BarlowCondensed-800.ttf', '01', 0, 0, 100)
    sy = 250 / 70.0; sx = 215 / w01; tx = 175 - w01 * sx / 2; ty = 560 + 250
    acc = [f'<path d="{poly([(215, 0), (350, 0), (350, 46), (180, 46)])}"/>',
           f'<rect x="18" y="140" width="16" height="320"/>',
           f'<path d="{poly([(0, 852), (150, 852), (122, 900), (0, 900)])}"/>',
           f'<path transform="translate({tx:.1f} {ty:.1f}) scale({sx:.4f} {sy:.4f})" d="{d01}"/>']
    acc += [f'<path d="{poly([(x, 852), (x + 20, 852), (x - 8, 900), (x - 28, 900)])}"/>' for x in (172, 204, 236)]
    acc += [f'<path d="{poly([(x, 22), (x + 12, 22), (x - 4, 44), (x - 16, 44)])}"/>' for x in (66, 88, 110)]
    body = (f'    <rect id="bg" width="{VW}" height="{VH}" fill="{BG}"/>\n'
            f'    <g id="accent" fill="{AC}">{"".join(acc)}<rect x="2.5" y="2.5" width="{VW - 5}" height="{VH - 5}" rx="20" fill="none" stroke="{AC}" stroke-width="5"/></g>\n'
            f'    <g id="text" fill="{TX}">\n'
            f'      <rect x="50" y="128" width="270" height="3"/><rect x="50" y="384" width="270" height="3"/>\n'
            f'      {T("LOT {batch}", 50, 86, MONT, 20, 600, "start", 1, TX)}\n'
            f'      {T("EXP {exp}", 50, 112, MONT, 20, 600, "start", 1, TX)}\n'
            f'      {T("{compound}", 48, round(258 + 0.7 * 62 / 2), MONT, 62, 800, "start", 0, TX)}\n'
            f'      {T("{strength}", 48, 450, MONT, 52, 800, "start", -1, TX)}\n'
            f'      {T("RESEARCH USE ONLY", 50, 500, MONT, 20, 500, "start", 1.2, TX)}\n    </g>\n'
            + box('compound-wrap', 48, 145, 280, 226) + '\n' + box('strength', 48, 400, 280, 68) + '\n'
            + box('batch', 50, 66, 260, 26) + '\n' + box('exp', 50, 92, 260, 26) + '\n')
    return svg_doc('Paddock Vial Box', VW, VH, 22, fonts, body)

def summit_box():
    BG, TX, AC, NAVY, BT = '#F4EFE5', '#0A1422', '#D4A23A', '#0F2347', '#FFFFFF'
    fonts = [font_face('YP Merriweather', 'Merriweather-900.ttf', 900), font_face('YP Montserrat', 'Montserrat-700.ttf', 700), font_face('YP Montserrat', 'Montserrat-600.ttf', 600)]
    defs = ('\n    <linearGradient id="sheen" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFFFFF" stop-opacity="0.45"/><stop offset="0.5" stop-color="#FFFFFF" stop-opacity="0"/><stop offset="1" stop-color="#000000" stop-opacity="0.18"/></linearGradient>')
    top = 'M0 0 H350 V70 C 250 80, 110 110, 0 150 Z'; tops = 'M-5 152 C 110 112, 250 82, 355 72'
    bot = 'M0 735 C 110 700, 230 660, 350 640 V900 H0 Z'; bots = 'M-5 737 C 110 702, 230 662, 355 642'
    back = poly([(0, 640), (40, 610), (80, 618), (120, 585), (160, 600), (230, 640), (300, 660), (350, 668), (350, 760), (0, 760)])
    main = poly([(0, 690), (60, 640), (110, 600), (140, 570), (165, 600), (200, 625), (260, 655), (330, 680), (330, 760), (0, 760)])
    snow = poly([(140, 570), (128, 588), (136, 589), (127, 603), (143, 594), (150, 606), (156, 592), (165, 600)])
    body = (f'    <rect id="bg" width="{VW}" height="{VH}" fill="{BG}"/>\n'
            f'    <g id="mountains"><path d="{back}" fill="#B9C9DF"/><path d="{main}" fill="#4E6FA6"/><path d="{snow}" fill="#E8EFF8"/></g>\n'
            f'    <g id="color-bands" fill="{NAVY}"><path d="{top}"/><path d="{bot}"/></g>\n'
            f'    <g id="accent" fill="{AC}"><g fill="none" stroke="{AC}" stroke-width="5"><path d="{tops}"/><path d="{bots}"/><rect x="3" y="3" width="{VW - 6}" height="{VH - 6}" rx="20"/></g>'
            f'<rect x="60" y="440" width="230" height="64" rx="32"/><rect x="115" y="812" width="120" height="2"/></g>\n'
            f'    <rect x="60" y="440" width="230" height="64" rx="32" fill="url(#sheen)"/>\n'
            f'    <g id="text" fill="{TX}">\n'
            f'      {T("{compound}", 175, round(300 + 0.743 * 60 / 2), SERIF_M, 60, 900, "middle", 0, TX)}\n'
            f'      {T("{strength}", 175, round(472 + 0.743 * 40 / 2), SERIF_M, 40, 900, "middle", 0, TX)}\n    </g>\n'
            f'    <g id="color-band-text" fill="{BT}">\n'
            f'      {T("LOT {batch}", 175, 38, MONT, 18, 600, "middle", 1, BT)}\n'
            f'      {T("EXP {exp}", 175, 62, MONT, 18, 600, "middle", 1, BT)}\n'
            f'      {T("RESEARCH USE ONLY", 175, 798, MONT, 20, 700, "middle", 1, BT)}\n'
            f'      {T("NOT FOR HUMAN", 175, 838, MONT, 15, 600, "middle", 2, BT)}\n'
            f'      {T("OR VETERINARY USE", 175, 860, MONT, 15, 600, "middle", 2, BT)}\n    </g>\n'
            + box('compound-wrap', 22, 185, 306, 230) + '\n' + box('strength', 75, 430, 200, 84) + '\n'
            + box('batch', 40, 20, 270, 24) + '\n' + box('exp', 40, 44, 270, 24) + '\n')
    return svg_doc('Summit Vial Box', VW, VH, 22, fonts, body, defs)

def ember_box():
    BG, TX, AC = '#0E0E0F', '#FFFFFF', '#F28A1A'
    fonts = [font_face('YP Source Serif', 'SourceSerif4-700.ttf', 700), font_face('YP Montserrat', 'Montserrat-700.ttf', 700), font_face('YP Montserrat', 'Montserrat-600.ttf', 600)]
    defs = ('\n    <linearGradient id="sheen" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFFFFF" stop-opacity="0.4"/><stop offset="0.55" stop-color="#FFFFFF" stop-opacity="0"/><stop offset="1" stop-color="#000000" stop-opacity="0.2"/></linearGradient>')
    R = 48; hexes = [(175, 670), (133.4, 742), (216.6, 742), (175, 814)]
    hx = ''.join(f'<path d="{poly(hexagon(cx, cy, R, flat=False))}"/>' for cx, cy in hexes)
    body = (f'    <rect id="bg" width="{VW}" height="{VH}" fill="{BG}"/>\n'
            f'    <g id="accent" fill="{AC}"><g fill="none" stroke="{AC}" stroke-width="9"><polyline points="-5,62 190,62 214,40 355,40"/><polyline points="-5,880 136,880 160,858 355,858"/></g>'
            f'<g fill="none" stroke="{AC}" stroke-width="3.5" stroke-linejoin="round">{hx}</g>'
            f'<rect x="45" y="370" width="260" height="70" rx="35"/></g>\n'
            f'    <rect x="45" y="370" width="260" height="70" rx="35" fill="url(#sheen)"/>\n'
            f'    <g data-name="bg" fill="{BG}">{T("{strength}", 175, round(405 + 0.67 * 46 / 2), SERIF_S, 46, 700, "middle", 0, BG)}</g>\n'
            f'    <g id="text" fill="{TX}">\n'
            f'      {T("{compound}", 175, round(250 + 0.67 * 66 / 2), SERIF_S, 66, 700, "middle", 0, TX)}\n'
            f'      {T("RESEARCH USE ONLY", 175, 488, MONT, 22, 700, "middle", 0.5, TX)}\n'
            f'      {T("NOT FOR HUMAN", 175, 520, MONT, 17, 600, "middle", 1.5, TX)}\n'
            f'      {T("OR VETERINARY USE", 175, 544, MONT, 17, 600, "middle", 1.5, TX)}\n'
            f'      {T("LOT {batch}", 175, 590, MONT, 18, 600, "middle", 1, TX)}\n'
            f'      {T("EXP {exp}", 175, 616, MONT, 18, 600, "middle", 1, TX)}\n    </g>\n'
            + box('compound-wrap', 20, 100, 310, 250) + '\n' + box('strength', 60, 360, 230, 90) + '\n'
            + box('batch', 30, 570, 290, 26) + '\n' + box('exp', 30, 596, 290, 26) + '\n')
    return svg_doc('Ember Vial Box', VW, VH, 22, fonts, body, defs)

if __name__ == '__main__':
    for name, fn in [('apex', apex), ('paddock', paddock), ('summit', summit), ('ember', ember),
                     ('apex-vial-box', apex_box), ('paddock-vial-box', paddock_box), ('summit-vial-box', summit_box), ('ember-vial-box', ember_box)]:
        open(OUT + name + '.svg', 'w').write(fn())
        print(name, os.path.getsize(OUT + name + '.svg'))
