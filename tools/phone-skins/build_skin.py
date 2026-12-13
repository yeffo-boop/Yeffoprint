"""Build phone skin cut files from models.json.
Usage: python3 build_skin.py models.json MODEL OUTDIR
Writes OUTDIR/MODEL-cut.pdf (CutContour spot, Roland VersaWorks), MODEL-pieces.svg (mm).
"""
import json, sys, math
from shapely.geometry import Polygon, Point, box
from shapely.ops import unary_union

def rrect(x0, y0, x1, y1, r, n=24):
    # r = [tl, tr, br, bl]
    pts = []
    corners = [((x0 + r[0], y0 + r[0]), r[0], 180), ((x1 - r[1], y0 + r[1]), r[1], 270),
               ((x1 - r[2], y1 - r[2]), r[2], 0), ((x0 + r[3], y1 - r[3]), r[3], 90)]
    for (cx, cy), rr, a0 in corners:
        for i in range(n + 1):
            a = math.radians(a0 + 90 * i / n)
            pts.append((cx + rr * math.cos(a), cy + rr * math.sin(a)))
    return Polygon(pts)

def piece_geom(p):
    if 'stadium' in p:  # [x0, y0, x1, y1] pill with round ends
        x0, y0, x1, y1 = p['stadium']; r = (y1 - y0) / 2
        shape = box(x0 + r, y0 + r, x1 - r, y1 - r).buffer(r, 64) if x1 - x0 > 2 * r else Point((x0 + x1) / 2, (y0 + y1) / 2).buffer(r, 64)
    else:
        shape = rrect(*p['rect'], p['r'])
    def hole_geom(h):
        if 'w' in h:  # slot w x h, round ends
            r = h['h'] / 2; cx, cy = h['c']
            return box(cx - h['w'] / 2 + r, cy, cx + h['w'] / 2 - r, cy + 0.001).buffer(r, 32)
        return Point(*h['c']).buffer(h['d'] / 2, 64)
    holes = [hole_geom(h) for h in p['holes']]
    for ex in p.get('exclude', []):  # keep-out areas (e.g. raised camera plateau), stadium + margin
        x0, y0, x1, y1 = ex['stadium']; r = (y1 - y0) / 2
        holes.append(box(x0 + r, y0 + r, x1 - r, y1 - r).buffer(r + ex['grow'], 64))
    # webs thinner than 1.4 mm between holes are removed (closing joins the holes)
    hole = unary_union(holes).buffer(0.7, 64).buffer(-0.7, 64) if holes else None
    g = shape.difference(hole) if holes else shape
    if g.geom_type != 'Polygon':
        g = max(g.geoms, key=lambda q: q.area)
    # drop slivers: open then close by 0.5 mm
    g = g.buffer(-0.5, 32).buffer(0.5, 32)
    if g.geom_type != 'Polygon':
        g = max(g.geoms, key=lambda q: q.area)
    return g

def rings(g):
    return [list(g.exterior.coords)] + [list(i.coords) for i in g.interiors]

def main():
    models, key, out = json.load(open(sys.argv[1])), sys.argv[2], sys.argv[3]
    m = models[key]
    gap, margin, bleed = 8.0, 6.35, 1.6
    geoms = {k: piece_geom(p) for k, p in m['pieces'].items()}
    # lay pieces left to right, each shifted to its own bbox
    placed, x = [], margin + bleed
    for k, g in geoms.items():
        bx = g.bounds
        dx, dy = x - bx[0], margin + bleed - bx[1]
        placed.append((k, g, dx, dy))
        x += (bx[2] - bx[0]) + gap + 2 * bleed
    page_w = x - gap - bleed + margin
    page_h = max(g.bounds[3] - g.bounds[1] for g in geoms.values()) + 2 * (margin + bleed) + 10
    PT = 72 / 25.4
    def P(xm, ym):
        return '%.3f %.3f' % (xm * PT, (page_h - ym) * PT)
    def path(rs, dx, dy):
        o = []
        for r in rs:
            o.append(P(r[0][0] + dx, r[0][1] + dy) + ' m')
            o += [P(px + dx, py + dy) + ' l' for px, py in r[1:]]
            o.append('h')
        return '\n'.join(o)
    c = []
    for k, g, dx, dy in placed:
        b = g.buffer(bleed, 32)
        # art: light test tint over bleed area + label
        c.append('q 0.10 0.02 0 0 k\n' + path(rings(b), dx, dy) + '\nf* Q')
        bx = g.bounds
        cx, cy = (bx[0] + bx[2]) / 2 + dx, bx[3] + dy - 6
        label = '%s %s - TEST FIT v1' % (m['name'].replace('iPhone ', ''), m['pieces'][k]['label'])
        c.append('BT /F1 6 Tf 0 0 0 1 k %s Td (%s) Tj ET' % (P(bx[0] + dx + 3, bx[3] + dy - 4), label))
    c.append('q /CS0 cs /CS0 CS 1 SCN 0.25 w /GS0 gs')
    for k, g, dx, dy in placed:
        c.append(path(rings(g), dx, dy) + '\nS')
    c.append('Q')
    # 50 mm scale bar, black, outside the cut
    y = page_h - margin + 1
    c.append('q 0 0 0 1 K 0.5 w %s m %s l S Q' % (P(margin, y), P(margin + 50, y)))
    c.append('BT /F1 5 Tf 0 0 0 1 k %s Td (50 mm - check this with a ruler. %s) Tj ET' % (P(margin + 52, y + 1), m['name']))
    content = '\n'.join(c).encode()
    W, H = page_w * PT, page_h * PT
    objs = [
        b'<< /Type /Catalog /Pages 2 0 R >>',
        b'<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
        ('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 %.3f %.3f] /TrimBox [0 0 %.3f %.3f] /Resources << /Font << /F1 5 0 R >> /ColorSpace << /CS0 6 0 R >> /ExtGState << /GS0 7 0 R >> >> /Contents 4 0 R >>' % (W, H, W, H)).encode(),
        b'<< /Length %d >>\nstream\n' % len(content) + content + b'\nendstream',
        b'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
        b'[/Separation /CutContour /DeviceCMYK << /FunctionType 2 /Domain [0 1] /C0 [0 0 0 0] /C1 [0 1 0 0] /N 1 >>]',
        b'<< /Type /ExtGState /OP true /op true /OPM 1 >>',
    ]
    pdf, offs = b'%PDF-1.4\n', []
    for i, o in enumerate(objs):
        offs.append(len(pdf)); pdf += b'%d 0 obj\n' % (i + 1) + o + b'\nendobj\n'
    xref = len(pdf)
    pdf += b'xref\n0 %d\n0000000000 65535 f \n' % (len(objs) + 1) + b''.join(b'%010d 00000 n \n' % o for o in offs)
    pdf += b'trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n' % (len(objs) + 1, xref)
    open('%s/%s-cut.pdf' % (out, key), 'wb').write(pdf)
    # mm SVG of the pieces in phone coordinates (for the web designer)
    s = ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 %.2f %.2f" width="%.2fmm" height="%.2fmm">' % (m['body']['w'], m['body']['h'], m['body']['w'], m['body']['h'])]
    for k, g in geoms.items():
        g = g.simplify(0.02)
        d = ' '.join('M' + ' L'.join('%.2f,%.2f' % pt for pt in r) + ' Z' for r in rings(g))
        s.append('<path id="%s" d="%s" fill="none" stroke="#e0007a" stroke-width="0.2" fill-rule="evenodd"/>' % (k, d))
    s.append('</svg>')
    open('%s/%s-pieces.svg' % (out, key), 'w').write('\n'.join(s))
    print('page %.1f x %.1f mm' % (page_w, page_h))

main()
