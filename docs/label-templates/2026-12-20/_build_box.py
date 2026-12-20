"""Vial Box copies (22.2 x 57.2 mm, viewBox 350 x 900) of the 15 label templates.
Same part names, slots, logo spot key and RUO switch as the label files."""
import re, sys, os
SRC, OUT = sys.argv[1], sys.argv[2]
os.makedirs(OUT, exist_ok=True)
W, H = 350, 900
RATIO = {'yd-label-bold':1.21,'yd-label-cond':1.2,'yd-label-display':1.2,'yd-label-jost':1.45,'yd-label-mono':1.17,'yd-label-reg':1.21,'yd-label-ser':1.33,'yd-label-serb':1.33}
CF = {'yd-label-cond':84,'yd-label-display':92,'yd-label-jost':62,'yd-label-bold':60,'yd-label-ser':64,'yd-label-serb':60,'yd-label-mono':52}

def src_points(key, tag):
    s = open(os.path.join(SRC, key + '.svg')).read()
    return re.findall(r'<%s points="([^"]+)"[^>]*>' % tag, s)

def t(x, y, font, size, fill, part, txt, anchor='middle'):
    return '<text x="%g" y="%g" font-family="%s" font-size="%g" fill="%s" data-name="%s" text-anchor="%s">%s</text>' % (x, y, font, size, fill, part, anchor, txt)

def build(key, d):
    s = open(os.path.join(SRC, key + '.svg')).read()
    style = re.search(r'<style>.*?</style>', s, re.S).group(0)
    meta = re.search(r'<metadata>.*?</metadata>', s, re.S)
    out = ['<rect x="0" y="0" width="%d" height="%d" fill="%s" data-name="bg" />' % (W, H, d['bg'])]
    out += d.get('deco', [])
    cx = d.get('cx', 175)
    # Logo spot: same key as the label file so a customer's logo carries over.
    lx, ly = d.get('logo', (75, 36))
    out.append('<rect id="logo-top-left" x="%g" y="%g" width="200" height="70" fill="none" />' % (lx, ly))
    # Compound
    cf = d['cfont']; f = d.get('csize', CF[cf]); top, bot = d.get('creg', (160, 420))
    h = RATIO[cf] * f * 1.02; cy = (top + bot) / 2
    out.append('<rect id="box-compound-wrap" x="28" y="%.1f" width="294" height="%.1f" fill="none" />' % (cy - h / 2, h))
    out.append(t(cx, cy + 0.36 * f, cf, f, d['cfill'], d.get('cpart', 'text'), '{compound}'))
    # Strength
    sf = d['sfont']; ss = d.get('ssize', 58); sy = d.get('sy', 545); sx0, sx1 = d.get('sbox', (40, 310))
    out.append('<rect id="box-strength" x="%g" y="%.1f" width="%g" height="%.1f" fill="none" />' % (sx0, sy - 1.01 * ss, sx1 - sx0, RATIO[sf] * ss * 1.04))
    out.append(t(cx, sy, sf, ss, d['sfill'], d.get('spart', 'text'), '{strength}'))
    # RUO
    ry = d.get('ry', 652); rf = d.get('rfill', d['cfill']); rp = d.get('rpart', 'text')
    out.append('<g id="show-research-use-only">' + t(cx, ry, 'yd-label-bold', 22, rf, rp, 'Research use only') + t(cx, ry + 29, 'yd-label-reg', 19, rf, rp, 'Not for human or veterinary use') + '</g>')
    # LOT / EXP
    ly1 = d.get('ly', 790); lf = d.get('lfill', d['cfill']); lp = d.get('lpart', 'text')
    for slot, yy, box in (('LOT {batch}', ly1, 'box-batch'), ('EXP {exp}', ly1 + 34, 'box-exp')):
        out.append('<rect id="%s" x="40" y="%g" width="270" height="30" fill="none" />' % (box, yy - 24))
        out.append(t(cx, yy, 'yd-label-mono', 24, lf, lp, slot))
    svg = ('<?xml version=\'1.0\' encoding=\'utf-8\'?>\n<svg xmlns="http://www.w3.org/2000/svg" width="22.2mm" height="57.2mm" viewBox="0 0 %d %d">\n'
           '  <title>%s Vial Box</title>\n  <defs>\n    <clipPath id="trim"><rect width="%d" height="%d" /></clipPath>\n    %s\n  </defs>\n'
           '  <g clip-path="url(#trim)" style="font-kerning:none;font-variant-ligatures:none;white-space:pre">\n    %s\n  </g>\n  %s\n</svg>\n') % (W, H, d['name'], W, H, style, '\n    '.join(out), meta.group(0) if meta else '')
    open(os.path.join(OUT, key + '-vial-box.svg'), 'w').write(svg)

def poly(points, fill, part, extra=''):
    return '<polygon points="%s" fill="%s" data-name="%s"%s />' % (points, fill, part, extra)

def lines(pts_list, stroke, part, sw, transform):
    return '<g transform="%s">' % transform + ''.join('<polyline points="%s" fill="none" stroke="%s" stroke-width="%g" data-name="%s" />' % (p, stroke, sw, part) for p in pts_list) + '</g>'

def ticks(x0, x1, y, step, stroke, part, long_every=5, horizontal=True):
    o = []
    i = 0
    x = x0
    while x <= x1:
        L = 13 if i % long_every == 0 else 7
        o.append('<line x1="%g" y1="%g" x2="%g" y2="%g" stroke="%s" stroke-width="2" data-name="%s" />' % (((x, y, x, y + L) if horizontal else (y, x, y + L, x)) + (stroke, part)))
        x += step; i += 1
    return ''.join(o)

D = {}
D['01-index-tab'] = dict(name='Index Tab', bg='#F1F1E7', cfont='yd-label-jost', cfill='#141C25', sfont='yd-label-cond', ssize=64, sfill='#FFFFFF', spart='color-tab-text',
    lfill='#FFFFFF', lpart='color-tab-text', sy=640, ry=470, creg=(150, 420), ly=760,
    deco=[poly('0,900 350,900 350,540 70,540 0,600', '#0F675D', 'accent'),
          '<line x1="40" y1="130" x2="310" y2="130" stroke="#141C25" stroke-width="2.5" data-name="text" />'])
D['02-violet-ledger'] = dict(name='Violet Ledger', bg='#FAF5EB', cfont='yd-label-serb', cfill='#502346', sfont='yd-label-serb', ssize=52, sfill='#55264D',
    deco=['<rect x="0" y="130" width="350" height="12" fill="#71335E" data-name="accent" />',
          '<line x1="40" y1="600" x2="310" y2="600" stroke="#71335E" stroke-width="2.5" data-name="accent" />'], ry=652)
D['03-cobalt-block'] = dict(name='Cobalt Block', bg='#F0F1E9', cfont='yd-label-cond', cfill='#FFFFFF', sfont='yd-label-display', ssize=96, sfill='#141C25', spart='color-side-text',
    lfill='#141C25', lpart='color-side-text', creg=(150, 400), ry=488, sy=690, ly=780,
    deco=[poly('0,0 350,0 350,560 300,560 300,600 0,600', '#2147B9', 'accent')])
D['04-midnight-atlas'] = dict(name='Midnight Atlas', bg='#102733', cfont='yd-label-ser', cfill='#F6F0E3', sfont='yd-label-serb', ssize=60, sfill='#E7B684', spart='accent',
    lfill='#E7B684', lpart='accent', creg=(140, 380), sy=470, ry=550, ly=630,
    deco=[lines(src_points('04-midnight-atlas', 'polyline'), '#8F6B4D', 'accent-2', 1.3, 'matrix(1.98 0 0 -1.85 -540 877.8)'),
          '<line x1="40" y1="505" x2="310" y2="505" stroke="#E7B684" stroke-width="1.5" data-name="accent" />'])
D['05-carbon-standard'] = dict(name='Carbon Standard', bg='#EBECE9', cfont='yd-label-bold', cfill='#141C25', sfont='yd-label-cond', ssize=70, sfill='#FFFFFF', spart='color-panel-text',
    creg=(170, 410), sy=560, ry=690, ly=790,
    deco=['<rect x="0" y="140" width="350" height="300" fill="#FFFFFF" data-name="color-band" />', '<rect x="0" y="440" width="350" height="170" fill="#20232A" data-name="accent" />'])
D['06-black-signal'] = dict(name='Black Signal', bg='#252927', cfont='yd-label-cond', cfill='#FFFFFF', sfont='yd-label-mono', ssize=52, sfill='#FFD373', spart='accent', lfill='#FFD373', lpart='accent',
    creg=(170, 420),
    deco=[ticks(30, 320, 130, 13, '#FFD373', 'accent'), '<line x1="40" y1="600" x2="310" y2="600" stroke="#69716C" stroke-width="2" data-name="accent-2" />'])
D['07-flare'] = dict(name='Flare', bg='#FF643B', cfont='yd-label-display', cfill='#141C25', sfont='yd-label-cond', ssize=62, sfill='#141C25', rfill='#FFFFFF', rpart='color-footer-text',
    lfill='#FFFFFF', lpart='color-footer-text', creg=(190, 420), sy=545, ry=680, ly=790,
    deco=[poly('0,150 230,150 350,210 350,620 0,620', '#FFF3DC', 'color-panel'), '<rect x="0" y="620" width="350" height="280" fill="#222A2B" data-name="accent" />'])
D['08-batch-ticket'] = dict(name='Batch Ticket', bg='#F7F3FB', cfont='yd-label-mono', csize=50, cfill='#141C25', sfont='yd-label-mono', ssize=44, sfill='#FFFFFF', spart='color-box-text',
    cx=190, logo=(90, 36), sbox=(70, 316),
    deco=['<rect x="0" y="0" width="30" height="900" fill="#BEADE4" data-name="accent-2" />'] + ['<rect x="10" y="%d" width="10" height="6" fill="#6F5894" data-name="accent" />' % y for y in range(14, 900, 30)] +
         ['<line x1="50" y1="140" x2="330" y2="140" stroke="#685485" stroke-width="2.5" data-name="accent" />', '<rect x="60" y="470" width="260" height="100" fill="#483568" data-name="accent" />',
          '<line x1="50" y1="610" x2="330" y2="610" stroke="#685485" stroke-width="2" data-name="accent" />'], sy=537)
D['09-foundry'] = dict(name='Foundry', bg='#F1EBDD', cfont='yd-label-display', csize=104, cfill='#141C25', sfont='yd-label-cond', ssize=66, sfill='#141C25',
    creg=(170, 430), sy=548,
    deco=['<line x1="30" y1="128" x2="320" y2="128" stroke="#141C25" stroke-width="7" data-name="accent" />', '<line x1="30" y1="142" x2="320" y2="142" stroke="#141C25" stroke-width="2" data-name="accent" />',
          '<line x1="30" y1="600" x2="320" y2="600" stroke="#141C25" stroke-width="2" data-name="accent" />'])
tide = src_points('10-tide-mark', 'polygon')
D['10-tide-mark'] = dict(name='Tide Mark', bg='#0D5059', cfont='yd-label-jost', cfill='#FFFFFF', sfont='yd-label-cond', ssize=60, sfill='#133E41', spart='color-side-text',
    lfill='#133E41', lpart='color-side-text', creg=(150, 390), ry=470, sy=690, ly=790,
    deco=['<g transform="matrix(0 1.69 -1.667 0 350 140)">' + poly(tide[0], '#91C9BD', 'accent') + poly(tide[1], '#DAE9D7', 'accent-2') + '</g>'])
D['11-mulberry-press'] = dict(name='Mulberry Press', bg='#F9F0EA', cfont='yd-label-serb', cfill='#522039', sfont='yd-label-ser', ssize=58, sfill='#822D51', spart='accent-2',
    lfill='#FFFFFF', lpart='color-header-text', ly=800, ry=650,
    deco=['<rect x="0" y="0" width="350" height="140" fill="#682743" data-name="accent" />', '<rect x="0" y="740" width="350" height="160" fill="#682743" data-name="accent" />',
          '<line x1="40" y1="595" x2="310" y2="595" stroke="#B6788C" stroke-width="2" data-name="accent-2" />'])
D['12-terra-line'] = dict(name='Terra Line', bg='#F5EAD9', cfont='yd-label-serb', cfill='#293E39', sfont='yd-label-cond', ssize=90, sfill='#FFFFFF', spart='color-panel-text',
    lfill='#FFFFFF', lpart='color-panel-text', creg=(150, 400), ry=470, sy=680, ly=790,
    deco=['<rect x="0" y="540" width="350" height="360" fill="#B95131" data-name="accent" />', '<rect x="0" y="530" width="350" height="10" fill="#28736B" data-name="accent-2" />'])
D['13-red-register'] = dict(name='Red Register', bg='#F8F1DE', cfont='yd-label-cond', cfill='#141C25', sfont='yd-label-mono', ssize=52, sfill='#962D32', spart='accent', cx=187, logo=(87, 36), sbox=(52, 322),
    deco=['<rect x="0" y="0" width="24" height="900" fill="#A42F35" data-name="accent" />'] +
         ['<line x1="44" y1="%d" x2="330" y2="%d" stroke="#A4534D" stroke-width="2" data-name="accent" />' % (y, y) for y in (140, 450, 600, 740)])
mag = src_points('14-magenta-phase', 'polyline')
D['14-magenta-phase'] = dict(name='Magenta Phase', bg='#211A2E', cfont='yd-label-jost', cfill='#FFFFFF', sfont='yd-label-cond', ssize=64, sfill='#F5A4D1', spart='accent-2',
    creg=(140, 380), sy=480, ry=548, ly=630,
    deco=[lines(mag, '#ED68B4', 'accent', 2.6, 'matrix(1.83 0 0 -1.65 -476 903.3)')])
D['15-green-trace'] = dict(name='Green Trace', bg='#EBF1DD', cfont='yd-label-jost', csize=58, cfill='#135C3D', sfont='yd-label-cond', ssize=62, sfill='#135C3D', logo=(75, 60), creg=(170, 420),
    deco=['<polyline points="22,878 328,878 328,22 230,22 214,42 22,42 22,878" fill="none" stroke="#135C3D" stroke-width="3" data-name="accent" />',
          '<line x1="44" y1="600" x2="306" y2="600" stroke="#135C3D" stroke-width="1.5" data-name="accent" />'])

for k, d in D.items():
    build(k, d); print('ok', k)
