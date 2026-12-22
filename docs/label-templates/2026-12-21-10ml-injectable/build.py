"""Builds the 10mL injectable vial label (60 x 30 mm, 20 units per mm).

Redrawn from Jeff's "10mL Prof.pdf": left panel like Professional, sideways
details on the right. No maker's name, barcode or "USP" is printed; the maker
and every line of wording are the customer's own fields. File rules are at the
top of yeffoprint-core/includes/post-types/class-label-svg.php.

    python3 build.py    # writes 10ml-injectable.svg next to this file
"""
import base64
import json
import os
from xml.sax.saxutils import escape, quoteattr

HERE = os.path.dirname(os.path.abspath(__file__))
FONT = 'YP Source Sans'

FIELDS = [
    dict(id='strength-per-ml', label='Strength per mL', max=30, example='250 mg', times=10,
         help='The strength in each mL. The label shows the total for the 10 mL vial, with this in parentheses under it.'),
    dict(id='contains', label='What each mL contains', max=220, more=True, amount=True,
         default='250 mg. Also contains benzyl benzoate 0.2 mL and benzyl alcohol 9.45 mg as a preservative, in cottonseed oil 560 mg.',
         help='Starts with "Each mL contains" and your compound name, so begin with the amount. The amount follows your strength.'),
    dict(id='preservative', label='Preservative line', max=45, more=True, default='Contains Benzyl Alcohol as a Preservative'),
    dict(id='route', label='Route', type='choice', options=['For Intramuscular Use Only', 'For Subcutaneous Use Only'],
         default='For Intramuscular Use Only'),
    dict(id='vial-type', label='Vial type', more=True, max=40, default='10 mL Multiple Dose Vial'),
    dict(id='dosage', label='Usual dosage', more=True, max=60, default='See package insert.'),
    dict(id='storage', label='Storage', more=True, max=100, default='Store at 20° to 25°C (68° to 77°F).'),
    dict(id='highlighted', label='Highlighted message', more=True, max=150,
         default='Warming and shaking the vial should redissolve any crystals that may have formed during storage at temperatures lower than recommended.',
         help='Prints on the highlight color. Clear it to leave it off.'),
    dict(id='carton', label='Light protection', more=True, max=80, default='Store product in the carton to protect contents from light.'),
    dict(id='made-by', label='Made by', more=True, max=50, help='Optional. Your own company name and city.'),
    dict(id='distributed-by', label='Distributed by', more=True, max=50, help='Optional. Your own company name and city.'),
]

L_CONTAINS = dict(lead='Each mL contains', text='{compound} {contains}', needs='contains')
L_DOSAGE = dict(lead='Usual Dosage:', text='{dosage}', needs='dosage')
L_STORAGE = dict(text='{storage}', needs='storage', weight=700)
L_MARK = dict(text='{highlighted}', needs='highlighted', mark='highlighted')
L_CARTON = dict(text='{carton}', needs='carton', weight=700)
L_NOTE = dict(note=True)
L_MADE = dict(text='Mfd. by {made-by}', needs='made-by')
L_DIST = dict(text='Dist. by {distributed-by}', needs='distributed-by')


def flow(name, x, y, w, h, size, lines, extra=''):
    return '<rect id="flow-%s" x="%s" y="%s" width="%s" height="%s" font-size="%s" font-family="\'%s\'" fill="none"%s data-flow=%s/>' % (
        name, x, y, w, h, size, FONT, extra, quoteattr(json.dumps(lines, ensure_ascii=False)))


def side(name, left, bottom, w, h, size, lines):
    """A block that reads bottom to top: `left`/`bottom` is where its first line starts."""
    return flow(name, 0, 0, w, h, size, lines, ' transform="translate(%s %s) rotate(-90)"' % (left, bottom))


def face(weight):
    data = open('%s/fonts/source-sans-3-latin-%d-normal.woff2' % (HERE, weight), 'rb').read()
    return "@font-face{font-family:'%s';font-weight:%d;src:url(data:font/woff2;base64,%s) format('woff2')}" % (
        FONT, weight, base64.b64encode(data).decode())


CENTER = ' text-anchor="middle" data-flow-align="middle"'
MARK = '<g id="color-highlight%s"><rect data-flow-mark="highlighted" x="0" y="0" width="0" height="0" fill="#F4EE18"/></g>'

svg = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 600">
<desc id="label-fields">{escape(json.dumps(FIELDS, ensure_ascii=False))}</desc>
<style>{face(400)}{face(700)}.t{{font-family:'{FONT}',Arial,sans-serif}}</style>
<rect id="bg" x="0" y="0" width="1200" height="600" fill="#FFFFFF"/>
<rect id="logo-top-left" x="30" y="24" width="500" height="76" fill="none"/>
<g id="text" fill="#110F0D">
<g id="logo-top-left-off">
<rect id="box-compound-wrap" x="30" y="14" width="506" height="196" fill="none"/>
<text class="t" x="30" y="150" font-size="112">{{compound}}</text>
</g>
<g id="logo-top-left-on">
<rect id="box-compound-wrap_2_" x="30" y="100" width="506" height="112" fill="none"/>
<text class="t" x="30" y="184" font-size="80">{{compound}}</text>
</g>
{flow('front', 24, 358, 512, 162, 42, [
    dict(text='{preservative}', needs='preservative'),
    dict(text='{route}', needs='route'),
    dict(text='{vial-type}', needs='vial-type'),
    dict(text='Research Use Only', when='research_use_only', weight=700)], CENTER)}
<rect id="box-batch" x="24" y="524" width="512" height="54" fill="none"/>
<text class="t" x="280" y="562" font-size="38" font-weight="700" text-anchor="middle">LOT {{batch}} • EXP {{exp}}</text>
</g>
<rect id="accent" x="0" y="226" width="560" height="124" fill="#9B165E"/>
<g id="color-band-text" fill="#FFFFFF">
{flow('band', 24, 230, 512, 116, 58, [
    dict(text='{strength}', weight=700),
    dict(text='({strength-per-ml})', needs='strength-per-ml', weight=700)], CENTER)}
</g>
<g id="qr-off">
{MARK % ''}
<g id="text_2_" fill="#110F0D">
{side('side', 588, 572, 544, 584, 38, [L_CONTAINS, L_DOSAGE, L_STORAGE, L_MARK, L_CARTON, L_NOTE, L_MADE, L_DIST])}
</g>
</g>
<g id="qr-on">
{MARK % '_2_'}
<g id="text_3_" fill="#110F0D">
{side('side-qr', 588, 572, 544, 366, 38, [L_CONTAINS, L_DOSAGE, L_STORAGE, L_MARK])}
{side('beside-qr', 968, 572, 324, 204, 34, [L_CARTON, L_NOTE, L_MADE, L_DIST])}
</g>
</g>
<rect id="qr" x="966" y="28" width="206" height="206" fill="none"/>
</svg>
'''
open(HERE + '/10ml-injectable.svg', 'w', encoding='utf-8').write(svg)
print(len(svg), 'bytes')
