"""Turn Jeff's 15 flat label SVGs into YeffoDesign SVG templates.

Per file: brand text -> customer logo spot, sample text -> {slots} with
fit boxes, LOT/EXP added, RUO lines behind the Research Use Only switch,
every painted shape named for its color part, art squared off (the cut
line and corner come from the order), margins kept 10mL-safe.
"""
import re, sys, os

SRC, OUT = sys.argv[1], sys.argv[2]
os.makedirs(OUT, exist_ok=True)

M = 24  # left text margin (10mL prints cover-cropped: 15 units lost each side)
RATIO = {'yd-label-bold':1.21,'yd-label-cond':1.2,'yd-label-display':1.2,'yd-label-jost':1.45,'yd-label-mono':1.17,'yd-label-reg':1.21,'yd-label-ser':1.33,'yd-label-serb':1.33}
R = 426  # right limit

D = {
 '01-index-tab': dict(qr=(242, 142, 62), creg=(58, 150), name='Index Tab', parts={'#F1F1E7':'bg','#141C25':'text','#0F675D':'accent','#FFFFFF':'color-tab-text'},
   cbox=316, sbox=(336, 428), lot=('col', 340, 143, 161, 14)),
 '02-violet-ledger': dict(qr=(366, 146, 58), creg=(62, 138), name='Violet Ledger', parts={'#FAF5EB':'bg','#55264D':'text','#502346':'text','#482443':'text','#71335E':'accent'},
   cbox=314, sbox=(322, 428), lot=('row', 424, 32, 15)),
 '03-cobalt-block': dict(qr=(222, 142, 62), creg=(46, 150), name='Cobalt Block', parts={'#F0F1E9':'bg','#2147B9':'accent','#FFFFFF':'text','#141C25':'color-side-text'},
   cbox=304, sbox=(327, 428), lot=('col', 334, 174, 192, 14), unit_drop=True),
 '04-midnight-atlas': dict(qr=(222, 148, 58), creg=(46, 140), name='Midnight Atlas', parts={'#102733':'bg','#8F6B4D':'accent-2','#E7B684':'accent','#F6F0E3':'text'},
   cbox=300, sbox=(312, 430), lot=('col', 322, 166, 185, 14)),
 '05-carbon-standard': dict(qr=(366, 152, 54), creg=(52, 150), name='Carbon Standard', parts={'#EBECE9':'bg','#20232A':'accent','#141C25':'text'},
   field_parts={'amount':'color-panel-text'}, el_parts={'rect48':'color-band'},
   cbox=294, sbox=(309, 428), lot=('row', 424, 33, 15)),
 '06-black-signal': dict(qr=(366, 150, 56), creg=(72, 143), name='Black Signal', parts={'#252927':'bg','#FFFFFF':'text','#FFD373':'accent','#69716C':'accent-2'},
   cbox=296, sbox=(300, 430), lot=('row', 424, 33, 15)),
 '07-flare': dict(qr=(372, 152, 56), note_part='color-footer-text', creg=(70, 163), name='Flare', parts={'#FF643B':'bg','#FFF3DC':'color-panel','#141C25':'text','#222A2B':'accent','#FFFFFF':'color-footer-text'},
   cbox=304, sbox=(316, 430), lot=('row', 424, 33, 15)),
 '08-batch-ticket': dict(qr=(370, 150, 56), creg=(58, 142), name='Batch Ticket', parts={'#F7F3FB':'bg','#BEADE4':'accent-2','#6F5894':'accent','#685485':'accent','#483568':'accent','#141C25':'text','#FFFFFF':'color-box-text'},
   cbox=300, sbox=(316, 424), lot=('row', 424, 35, 15)),
 '09-foundry': dict(qr=(366, 140, 62), creg=(60, 162), name='Foundry', parts={'#F1EBDD':'bg','#141C25':'text'}, line_part='accent',
   cbox=294, sbox=(300, 430), lot=('row', 424, 32, 15)),
 '10-tide-mark': dict(qr=(220, 142, 60), creg=(46, 155), name='Tide Mark', parts={'#0D5059':'bg','#91C9BD':'accent','#DAE9D7':'accent-2','#FFFFFF':'text','#133E41':'color-side-text'},
   cbox=296, sbox=(330, 430), lot=('col', 340, 172, 191, 14)),
 '11-mulberry-press': dict(qr=(366, 151, 56), creg=(64, 144), name='Mulberry Press', parts={'#F9F0EA':'bg','#682743':'accent','#FFFFFF':'color-header-text','#522039':'text','#822D51':'accent-2','#B6788C':'accent-2'},
   cbox=310, sbox=(316, 430), lot=('row', 424, 37, 15)),
 '12-terra-line': dict(qr=(222, 149, 56), creg=(46, 148), name='Terra Line', parts={'#F5EAD9':'bg','#B95131':'accent','#28736B':'accent-2','#293E39':'text','#FFFFFF':'color-panel-text'},
   cbox=296, sbox=(315, 430), lot=('col', 321, 172, 191, 14), unit_drop=True),
 '13-red-register': dict(qr=(222, 147, 58), creg=(61, 139), name='Red Register', parts={'#F8F1DE':'bg','#A42F35':'accent','#AD4946':'accent','#A4534D':'accent','#962D32':'accent','#141C25':'text'},
   cbox=278, sbox=(300, 430), lot=('col', 304, 170, 189, 14)),
 '14-magenta-phase': dict(qr=(222, 142, 62), creg=(46, 152), name='Magenta Phase', parts={'#211A2E':'bg','#ED68B4':'accent','#F5A4D1':'accent-2','#FFFFFF':'text'},
   cbox=310, sbox=(320, 430), lot=('col', 325, 172, 191, 14)),
 '15-green-trace': dict(qr=(222, 147, 52), creg=(60, 140), name='Green Trace', parts={'#EBF1DD':'bg','#135C3D':'text'}, line_part='accent',
   cbox=300, sbox=(316, 428), lot=('col', 322, 166, 185, 14), shrink=True),
}

def attr(tag, a):
    m = re.search(r'\s%s="([^"]*)"' % a, tag)
    return m.group(1) if m else None

def setattr_(tag, a, v):
    if attr(tag, a) is None:
        return tag.replace('<', '<', 1).rstrip('/> ').rstrip() + ' %s="%s"' % (a, v) + (' />' if tag.rstrip().endswith('/>') else '>')
    return re.sub(r'(\s%s=")[^"]*(")' % a, lambda m: m.group(1) + v + m.group(2), tag, count=1)

def name_tag(tag, part):
    # data-name marks the color part; analyze() merges same names.
    return setattr_(tag, 'data-name', part)

for key, spec in D.items():
    s = open(os.path.join(SRC, key + '.svg'), encoding='utf-8').read()
    head, rest = s.split('<g clip-path', 1)
    body, tail = rest.split('</g>\n', 1) if '</g>\n' in rest else rest.rsplit('</g>', 1)
    open_tag, body = body.split('>', 1)
    lines = [l for l in body.split('\n') if l.strip()]

    # Header: own title, squared trim (the cut line and corner come from the order).
    head = re.sub(r'<title id="[^"]*">[^<]*</title>', '<title>%s</title>' % spec['name'], head)
    head = re.sub(r'\s(role|aria-labelledby|data-design)="[^"]*"', '', head)
    head = re.sub(r'(<rect width="450" height="210") rx="9"', r'\1', head)
    tail = tail.replace('</g>', '', 0)

    out, ruo, art = [], [], []
    bg_done = False
    fonts = {}
    for l in lines:
        tag = l.strip()
        field = attr(tag, 'data-field')
        fill = (attr(tag, 'fill') or '').upper()
        stroke = (attr(tag, 'stroke') or '').upper()
        color = fill if fill and fill != 'NONE' else stroke
        if tag.startswith('<text'):
            m = re.match(r'(<text[^>]*>)([^<]*)</text>', tag)
            ttag, txt = m.group(1), m.group(2)
            ttag = re.sub(r'\sdata-field="[^"]*"', '', ttag)
            x = float(attr(ttag, 'x')); y = float(attr(ttag, 'y')); fs = float(attr(ttag, 'font-size'))
            part = spec.get('field_parts', {}).get(field) or spec['parts'].get(color)
            if part:
                ttag = name_tag(ttag, part)
            if not spec.get('shrink') and x < M:
                ttag = setattr_(ttag, 'x', '%g' % M); x = M
            if field == 'brand':
                # Customer logo goes where the sample brand was (fits inside, centered).
                out.append('<rect id="logo-top-left" x="%g" y="%g" width="130" height="32" fill="none" />' % (x, y - 25))
                continue
            if field == 'compound':
                f = fs
                ratio = RATIO.get(attr(ttag, 'font-family'), 1.2)
                top, bot = spec['creg']
                full = ratio * f * 1.02
                h = full  # never shrink a name that fits on one line
                cy = (top + bot) / 2
                over = (0.89 * h - (bot - top)) / 2
                print('  ', key, 'single-line scale', round(min(1, h / full * 1.02), 2), 'overflow', round(over, 1))
                if over > 2: print('  wrap overflow', key, round(over, 1), 'single-line shrink', round(h / full, 2))
                out.append('<rect id="box-compound-wrap" x="%g" y="%.1f" width="%g" height="%.1f" fill="none" />' % (x, cy - h / 2, spec['cbox'] - x, h))
                out.append(ttag + '{compound}</text>')
                continue
            if field in ('amount', 'amount-value'):
                x0, x1 = spec['sbox']
                out.append('<rect id="box-strength" x="%g" y="%g" width="%g" height="%.1f" fill="none" />' % (x, y - 1.01 * fs, x1 - x, RATIO.get(attr(ttag, 'font-family'), 1.2) * fs * 1.04))
                out.append(ttag + '{strength}</text>')
                continue
            if field == 'amount-heading':
                continue  # Jeff 2026-12-20: no NET MASS / MASS NET wording
            if field == 'amount-unit':
                continue  # one Strength field ("10 mg") replaces the split number + unit
            if field == 'lot':
                lot = spec['lot']
                base = re.sub(r'\s(x|y|font-size)="[^"]*"', '', ttag)[:-1]
                if lot[0] == 'row':
                    _, xe, ly, lf = lot
                    out.append('<rect id="box-batch" x="%g" y="%g" width="%g" height="%g" fill="none" />' % (190, ly - 1.01 * lf, xe - 190, 1.3 * lf))
                    out.append('%s x="%g" y="%g" font-size="%g" text-anchor="end">LOT {batch} · EXP {exp}</text>' % (base, xe, ly, lf))
                else:
                    _, lx, y1, y2, lf = lot
                    w = R + 4 - lx
                    out.append('<rect id="box-batch" x="%g" y="%g" width="%g" height="%g" fill="none" />' % (lx, y1 - 1.01 * lf, w, 1.3 * lf))
                    out.append('%s x="%g" y="%g" font-size="%g">LOT {batch}</text>' % (base, lx, y1, lf))
                    out.append('<rect id="box-exp" x="%g" y="%g" width="%g" height="%g" fill="none" />' % (lx, y2 - 1.01 * lf, w, 1.3 * lf))
                    out.append('%s x="%g" y="%g" font-size="%g">EXP {exp}</text>' % (base, lx, y2, lf))
                continue
            if field in ('research-use', 'use-restriction'):
                ruo.append(ttag + txt + '</text>')
                continue
            out.append(ttag + txt + '</text>')  # fixed words (NET MASS)
            continue
        # Shapes
        if not bg_done and tag.startswith('<rect x="0" y="0" width="450" height="210"'):
            out.append(name_tag(tag, 'bg')); bg_done = True; continue
        part = None
        if tag.startswith('<rect') and 'rect%s' % attr(tag, 'y') in spec.get('el_parts', {}) and attr(tag, 'width') == '450':
            part = spec['el_parts']['rect%s' % attr(tag, 'y')]
        if not part and spec.get('line_part') and (tag.startswith('<line') or tag.startswith('<polyline')):
            part = spec['line_part']
        part = part or spec['parts'].get(color)
        if not part:
            print('  ! no part for', key, tag[:80])
        if tag.startswith('<line') and not spec.get('shrink'):
            x1, x2 = float(attr(tag, 'x1')), float(attr(tag, 'x2'))
            if attr(tag, 'y1') == attr(tag, 'y2'):
                if x1 < M and x1 > 5: tag = setattr_(tag, 'x1', '%g' % M)
                if x2 > R and x2 < 445: tag = setattr_(tag, 'x2', '%g' % R)
        out.append(name_tag(tag, part) if part else tag)

    if ruo:
        # Design note (production files): it takes the first RUO line's place.
        qx, qy, qs = spec['qr']
        rx = float(attr(ruo[0], 'x')); ry = float(attr(ruo[0], 'y'))
        np_ = spec.get('note_part')
        out.append('<rect id="box-note" x="%g" y="%g" width="%g" height="18" font-size="13" fill="none"%s />' % (rx, ry - 14, qx - rx - 10, (' data-note-part="%s"' % np_) if np_ else ''))
        out.append('<g id="show-research-use-only"><g id="note-off">' + ruo[0] + '</g>' + ''.join(ruo[1:]) + '</g>')
        # QR code spot (shows only when the customer adds a QR link).
        out.append('<rect id="qr" x="%g" y="%g" width="%g" height="%g" fill="none" />' % (qx, qy, qs, qs))

    if spec.get('shrink'):
        # Framed design: pull everything but the background in so the frame
        # survives the 10mL crop (420 of 450 units wide show there).
        bgl = out[0]
        out = [bgl, '<g transform="translate(15 7) scale(0.93333)">'] + out[1:] + ['</g>']

    svg = head + '<g clip-path' + open_tag + '>\n    ' + '\n    '.join(out) + '\n  </g>\n' + tail
    open(os.path.join(OUT, key + '.svg'), 'w', encoding='utf-8').write(svg)
    print('ok', key, len(svg))
