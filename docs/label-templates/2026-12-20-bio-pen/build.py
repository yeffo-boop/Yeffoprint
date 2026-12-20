# Bio-Pen 177: build the 51x45 mm pen label template from Jeff's Pen_Template.svg
import xml.etree.ElementTree as ET, re, sys
SRC, OUT, FONTSRC = sys.argv[1], sys.argv[2], sys.argv[3]
ns = '{http://www.w3.org/2000/svg}'
s = open(SRC).read().replace('xlink:href', 'href')
root = ET.fromstring(s); kids = [k for k in root if k.tag != ns + 'defs']
TEAL, DARK = '#1C7F8E', '#231F20'
def ser(e):
    x = ET.tostring(e, encoding='unicode').replace('ns0:', '').replace(':ns0', '').replace(' xmlns="http://www.w3.org/2000/svg"', '')
    return re.sub(r'\sclass="[^"]*"', '', x)
def firsty(d):
    m = re.match(r'M\s*(-?\d*\.?\d+)[ ,]?(-?\d*\.?\d+)', d); return float(m.group(2))
tag, ruo, pill, purity, body = kids[3], kids[8], kids[9], kids[10], kids[13]
# body lines 3-5 only (drop the product-specific lines 1-2)
line1 = list(body)[0:33]  # 'Solution for injection, pre-filled pen' without '(3x10mg)'
teal_line = [p for p in body if 93.5 < firsty(p.get('d')) < 99.5]
dark_lines = [p for p in body if firsty(p.get('d')) >= 99.5]
fonts = re.search(r'<style>.*?</style>', open(FONTSRC).read(), re.S).group(0)
keep = []
for m in re.finditer(r"@font-face\s*\{[^}]*\}", fonts):
    if re.search(r"'yd-label-(bold|reg)'", m.group(0)): keep.append(m.group(0))
W, H = 144.2, 127.2
o = []
o.append('<?xml version="1.0" encoding="UTF-8"?>')
o.append('<svg xmlns="http://www.w3.org/2000/svg" width="51mm" height="45mm" viewBox="0 0 %g %g">' % (W, H))
o.append('<title>Bio-Pen</title>')
o.append('<defs><style>%s</style><clipPath id="bp-trim"><rect width="%g" height="%g"/></clipPath></defs>' % ('\n'.join(keep), W, H))
o.append('<g clip-path="url(#bp-trim)">')
o.append('<rect x="0" y="0" width="%g" height="%g" fill="#FFFFFF" data-name="bg"/>' % (W, H))
o.append('<rect x="1.9" y="1.9" width="140.4" height="123.4" rx="9" ry="9" fill="none" stroke="%s" stroke-width=".3" data-name="accent"/>' % TEAL)
mark = kids[14], kids[15]
o.append('<g id="logo-top-left-off"><path d="%s" fill="none" stroke="%s" stroke-width=".6" data-name="accent"/><path d="%s" fill="%s" fill-rule="evenodd" data-name="accent"/>' % (mark[0].get('d'), TEAL, mark[1].get('d'), TEAL))
o.append('<text x="25.3" y="15.9" font-family="yd-label-bold" font-size="8.7"><tspan fill="#1C2B3A" data-name="text">Bio</tspan><tspan fill="%s" data-name="accent">synthix</tspan></text>' % TEAL)
o.append('<text x="25.7" y="22.2" font-family="yd-label-reg" font-size="4.2" letter-spacing=".45" fill="#989898">PEPTIDE RESEARCH LAB</text></g>')
o.append('<rect id="logo-top-left" x="4.5" y="4.5" width="82" height="21" fill="none"/>')
# compound
o.append('<rect id="box-compound-wrap" x="6" y="26.5" width="84" height="18" fill="none"/>')
o.append('<text x="6.5" y="41" font-family="yd-label-bold" font-style="italic" font-size="13" fill="%s" data-name="accent">{compound}</text>' % TEAL)
# strength tag (shifted up 2)
o.append('<g transform="translate(0 -2)"><path d="%s" fill="%s" data-name="accent"/></g>' % (tag.get('d'), TEAL))
o.append('<rect id="box-strength" x="103.5" y="29" width="32.5" height="12.5" fill="none"/>')
o.append('<text x="136" y="39" text-anchor="end" font-family="yd-label-bold" font-size="10" fill="#FFFFFF" data-name="color-light">{strength}</text>')
# band (shifted up 11.8)
o.append('<g transform="translate(0 -9)">')
o.append('<rect x="1.6" y="60.8" width="140.4" height="11.4" fill="%s" data-name="accent"/>' % TEAL)
o.append('<g id="show-research-use-only"><g fill="#FFFFFF" data-name="color-light">%s</g></g>' % ''.join(ser(p) for p in ruo))
o.append('<rect x="107.2" y="62.3" width="33.6" height="8.6" rx="4.3" ry="4.3" fill="#FFFFFF" data-name="color-light"/>')
o.append('<g fill="%s" data-name="accent">%s</g>' % (TEAL, ''.join(ser(p) for p in purity)))
o.append('</g>')
# design note spot where the product-specific lines were
o.append('<rect id="box-note" x="8" y="66" width="128" height="8" font-size="6" fill="none"/>')
o.append('<g id="note-off"><g transform="translate(0 -14)"><g fill="%s" data-name="text">%s</g></g></g>' % (DARK, ''.join(ser(p) for p in line1)))
o.append('<g transform="translate(0 -19.6)"><g fill="%s" data-name="accent">%s</g><g fill="%s" data-name="text">%s</g></g>' % (
    TEAL, ''.join(ser(p) for p in teal_line), DARK, ''.join(ser(p) for p in dark_lines)))
# bottom band: LOT / EXP + QR
o.append('<rect x="4.7" y="96.5" width="134.8" height="26" rx="8" ry="8" fill="%s" data-name="accent"/>' % TEAL)
o.append('<rect id="box-batch" x="14" y="100.3" width="88" height="9" fill="none"/>')
o.append('<text x="14" y="107" font-family="yd-label-reg" font-size="7.2" fill="#FFFFFF" data-name="color-light">LOT {batch}</text>')
o.append('<rect id="box-exp" x="14" y="109.8" width="88" height="9" fill="none"/>')
o.append('<text x="14" y="116.5" font-family="yd-label-reg" font-size="7.2" fill="#FFFFFF" data-name="color-light">EXP {exp}</text>')
# white rounded plate behind the QR, inset in the band (shows only with a QR)
o.append('<g id="qr-on"><rect x="113.5" y="98.5" width="22" height="22" rx="4" ry="4" fill="#FFFFFF" data-name="color-light"/></g>')
o.append('<rect id="qr" x="115" y="100" width="19" height="19" fill="none"/>')
o.append('</g></svg>')
open(OUT, 'w').write('\n'.join(o))
