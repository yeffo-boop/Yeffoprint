import json,re,subprocess
R='/tmp/rs15/'
def load(k):
    d=json.load(open(R+'live-'+k+'.json')); m=d['markup']
    cls=re.search(r'<svg[^>]*? class="yp-svg (yp-svg-[0-9a-f]+)"',m).group(1)
    m=m.replace('.'+cls+' ','.'); m=re.sub(r'(<svg[^>]*?) class="yp-svg[^"]*"',r'\1',m,count=1)
    assert cls not in m; return m
def rep(m,a,b):
    assert m.count(a)==1,(a[:90],m.count(a)); return m.replace(a,b)
def endins(m,x):
    i=m.rfind('</svg>'); return m[:i]+x+m[i:]
def spot(s,x,y,w,h): return '<rect id="logo-%s" x="%g" y="%g" width="%g" height="%g" fill="none"/>'%(s,x,y,w,h)
OUT={}
# ---------- Noir 371 wide: small text up for 10mL ----------
m=load('371-svg')
m=rep(m,'class="m" font-size="15" letter-spacing="5" fill="#d9bc7f">NIGHT','class="m" font-size="22" letter-spacing="5" fill="#d9bc7f">NIGHT')
m=rep(m,'class="s" font-size="17" letter-spacing="4" id="text_2_"','class="s" font-size="22" letter-spacing="4" id="text_2_"')
m=rep(m,'<text x="740" y="80" class="m" font-size="13" fill="#d9bc7f" data-yp-slot="LOT {batch} / EXP {exp}">LOT {batch} / EXP {exp}</text>',
 '<text x="880" y="80" text-anchor="end" class="m" font-size="23" fill="#d9bc7f" data-yp-slot="LOT {batch}">LOT {batch}</text><text x="880" y="110" text-anchor="end" class="m" font-size="23" fill="#d9bc7f" data-yp-slot="EXP {exp}">EXP {exp}</text>')
m=rep(m,'<rect id="box-batch" x="740" y="66" width="150" height="18"','<rect id="box-batch" x="700" y="58" width="180" height="29"')
m=endins(m,'<rect id="box-exp" x="700" y="88" width="180" height="29" fill="none"/>')
m=rep(m,'class="m" font-size="14" letter-spacing="4" fill="#d9bc7f">RESEARCH','class="m" font-size="22" letter-spacing="4" fill="#d9bc7f">RESEARCH')
OUT['371-svg']=m
# ---------- Botanica 279 wide ----------
m=load('279-svg')
m=rep(m,'class="s" font-size="18" letter-spacing="5" style="fill:var(--yp-text,#25493B)">BOTANICAL','class="s" font-size="22" letter-spacing="5" style="fill:var(--yp-text,#25493B)">BOTANICAL')
m=rep(m,'<text x="63" y="310" class="s" font-size="24"','<text x="63" y="312" class="s" font-size="30"')
m=rep(m,'<rect id="box-strength" x="60" y="284" width="460" height="36"','<rect id="box-strength" x="60" y="280" width="460" height="40"')
m=rep(m,'<text x="60" y="385" class="s" font-size="16" letter-spacing="3"','<text x="60" y="380" class="s" font-size="21" letter-spacing="2"')
m=rep(m,'<text x="60" y="414" class="s" font-size="16" letter-spacing="3"','<text x="60" y="414" class="s" font-size="21" letter-spacing="2"')
m=rep(m,'<text x="744" y="390" class="m" font-size="13"','<text x="730" y="388" class="m" font-size="24"')
m=rep(m,'<text x="744" y="414" class="m" font-size="13"','<text x="730" y="420" class="m" font-size="24"')
m=rep(m,'<rect id="box-batch" x="744" y="374" width="150" height="22"','<rect id="box-batch" x="730" y="366" width="170" height="30"')
m=rep(m,'<rect id="box-exp" x="744" y="398" width="150" height="22"','<rect id="box-exp" x="730" y="398" width="170" height="30"')
m=rep(m,'<rect id="qr" x="534" y="334" width="110" height="110"','<rect id="qr" x="560" y="326" width="112" height="112"')
OUT['279-svg']=m
# ---------- Spectrum 358 wide + tall ----------
m=load('358-svg')
m=rep(m,'<text x="655" y="95" class="m" font-size="15" letter-spacing="2"','<text x="655" y="92" class="m" font-size="20" letter-spacing="2"')
m=rep(m,'<text x="655" y="126" class="s" font-size="14"','<text x="655" y="124" class="s" font-size="21"')
m=rep(m,'<text x="655" y="166" class="m" font-size="15" letter-spacing="2"','<text x="655" y="166" class="m" font-size="20" letter-spacing="2"')
m=rep(m,'<text x="655" y="197" class="s" font-size="14"','<text x="655" y="196" class="s" font-size="21"')
m=rep(m,'<text x="655" y="390" class="m" font-size="13" fill="#fff" data-yp-slot="LOT {batch} &#x2022; EXP {exp}">LOT {batch} • EXP {exp}</text>',
 '<text x="655" y="386" class="m" font-size="23" fill="#fff" data-yp-slot="LOT {batch}">LOT {batch}</text><text x="655" y="418" class="m" font-size="23" fill="#fff" data-yp-slot="EXP {exp}">EXP {exp}</text>')
m=rep(m,'<rect id="box-batch" x="655" y="375" width="250" height="20"','<rect id="box-batch" x="655" y="364" width="250" height="29"')
m=endins(m,'<rect id="box-exp" x="655" y="396" width="250" height="29" fill="none"/>')
m=rep(m,'<text x="60" y="70" class="m" font-size="18" letter-spacing="5" style="fill:var(--yp-text,#121922)">SKIN SCIENCE</text>','<g id="logo-top-left-off"><text x="60" y="72" class="m" font-size="22" letter-spacing="5" style="fill:var(--yp-text,#121922)">SKIN SCIENCE</text></g>')
m=rep(m,'class="m" font-size="16" letter-spacing="2" style="fill:var(--yp-text,#121922)">HYDRATE','class="m" font-size="20" letter-spacing="2" style="fill:var(--yp-text,#121922)">HYDRATE')
m=rep(m,'<text x="60" y="428" class="m" font-size="14" letter-spacing="3"','<text x="60" y="430" class="m" font-size="20" letter-spacing="3"')
m=rep(m,'<rect id="qr" x="655" y="215" width="135" height="135"','<rect id="qr" x="655" y="216" width="128" height="128"')
m=endins(m,spot('top-left',60,40,280,62))
OUT['358-svg']=m
m=load('358-svg_tall')
m=rep(m,'<text x="70" y="170" class="m" font-size="36" letter-spacing="5" style="fill:var(--yp-text,#121922)">SKIN SCIENCE</text>','<g id="logo-top-left-off"><text x="70" y="170" class="m" font-size="36" letter-spacing="5" style="fill:var(--yp-text,#121922)">SKIN SCIENCE</text></g>')
m=endins(m,spot('top-left',70,100,420,96))
OUT['358-svg_tall']=m
# Spectrum 358 Vial Box (new)
OUT['358-svg_box']='''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 350 900"><title>Spectrum skincare - Vial Box</title><defs><linearGradient id="sb-v" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#34c9ef"/><stop offset="1" stop-color="#1538dc"/></linearGradient><pattern id="sb-grid" width="18" height="18" patternUnits="userSpaceOnUse"><path d="M18 0H0V18" fill="none" stroke="#fff" stroke-opacity=".5"/></pattern><style>.s{font-family:'Arial Narrow',Arial,sans-serif}.m{font-family:'Roboto Mono',monospace}</style></defs>
<g><rect id="bg" width="350" height="900" style="fill:var(--yp-bg,#F7F8F7)"/></g>
<g><rect y="560" width="350" height="340" fill="url(#sb-v)"/><rect y="560" width="350" height="340" fill="url(#sb-grid)"/><path d="M0 560h350" stroke="#fff" stroke-width="6"/></g>
<g id="text" style="fill:var(--yp-text,#121922)"><g id="logo-top-left-off"><text x="28" y="92" class="m" font-size="22" letter-spacing="4" style="fill:var(--yp-text,#121922)">SKIN SCIENCE</text></g><path d="M28 112h70" stroke-width="5" style="stroke:var(--yp-text,#121922)"/>
<text x="28" y="300" class="s" font-size="58" font-weight="800" style="fill:var(--yp-text,#121922)" data-yp-slot="{compound}">{compound}</text>
<text x="28" y="372" class="s" font-size="36" font-weight="700" style="fill:var(--yp-text,#121922)" data-yp-slot="{strength}">{strength}</text><path d="M28 398h90" stroke-width="5" style="stroke:var(--yp-text,#121922)"/>
<text x="28" y="450" class="m" font-size="18" letter-spacing="1" style="fill:var(--yp-text,#121922)">HYDRATE • SUPPORT</text><text x="28" y="476" class="m" font-size="18" letter-spacing="1" style="fill:var(--yp-text,#121922)">• RENEW</text></g>
<g id="show-research-use-only-new"><text x="28" y="530" class="m" font-size="20" letter-spacing="2" style="fill:var(--yp-text,#121922)">RESEARCH USE ONLY</text></g>
<g fill="#fff"><text x="28" y="620" class="m" font-size="20" letter-spacing="2" fill="#fff">DIRECTIONS</text><text x="28" y="652" class="s" font-size="24" fill="#fff">Apply to clean skin.</text>
<text x="28" y="790" class="m" font-size="26" fill="#fff" data-yp-slot="LOT {batch}">LOT {batch}</text><text x="28" y="826" class="m" font-size="26" fill="#fff" data-yp-slot="EXP {exp}">EXP {exp}</text></g>
<rect id="box-compound-wrap" x="24" y="160" width="302" height="160" fill="none"/><rect id="box-strength" x="24" y="336" width="302" height="46" fill="none"/>
<rect id="box-batch" x="24" y="764" width="302" height="34" fill="none"/><rect id="box-exp" x="24" y="800" width="302" height="34" fill="none"/>
'''+spot('top-left',28,40,250,100)+'</svg>'
# ---------- Grid 384 ----------
GRID_STYLE="<style>.sans{font-family:'Arial Narrow','Roboto Condensed',Arial,sans-serif}.mono{font-family:'Roboto Mono','Courier New',monospace}</style>"
m=load('384-svg')
m=rep(m,'<text x="250" y="2800" class="mono" font-size="70" letter-spacing="2">BALANCED B-VITAMIN FORMULA</text>','<g id="show-research-use-only-new"><text x="250" y="2800" class="mono" font-size="70" letter-spacing="2">RESEARCH USE ONLY</text></g>')
m=rep(m,'<text x="250" y="2550" class="mono" font-size="70" letter-spacing="2" data-yp-slot="LOT {batch} &#xB7; EXP {exp}">LOT {batch} · EXP {exp}</text>','<text x="250" y="2560" class="mono" font-size="72" letter-spacing="2" data-yp-slot="LOT {batch}">LOT {batch}</text><text x="250" y="2670" class="mono" font-size="72" letter-spacing="2" data-yp-slot="EXP {exp}">EXP {exp}</text>')
m=rep(m,'<rect id="box-batch" x="250" y="2470" width="1270" height="100"','<rect id="box-batch" x="250" y="2475" width="1270" height="100"')
m=rep(m,'<rect id="box-compound" x="250" y="880" width="1260" height="300"','<rect id="box-compound-wrap" x="250" y="760" width="1260" height="440"')
m=endins(m,'<rect id="box-exp" x="250" y="2585" width="1270" height="100" fill="none"/>'+spot('top-left',250,250,1250,400)+'<rect id="qr" x="250" y="1800" width="320" height="320" fill="none"/><rect id="box-note" x="640" y="1790" width="880" height="340" font-size="80" fill="none"/>')
OUT['384-svg_tall']=m
OUT['384-svg']='''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 450"><title>Swiss Grid - 10mL label</title><defs>'''+GRID_STYLE+'''</defs>
<g><rect id="bg" width="900" height="450" style="fill:var(--yp-bg,#F4EDDD)"/></g>
<g shape-rendering="crispEdges"><rect id="accent" x="640" y="0" width="260" height="120" style="fill:var(--yp-accent,#E32920)"/><rect id="accent-2" x="725" y="120" width="175" height="200" style="fill:var(--yp-accent-2,#0649A8)"/><rect id="accent_2_" x="640" y="250" width="85" height="70" style="fill:var(--yp-accent,#E32920)"/><rect id="accent-2_2_" x="760" y="320" width="140" height="130" style="fill:var(--yp-accent-2,#0649A8)"/>
<g id="text_2_" fill="none" stroke-width="5" style="stroke:var(--yp-text,#111111)"><path d="M640 0v450M725 0v450M760 320v130M0 120h900M0 320h900"/></g></g>
<g id="text" style="fill:var(--yp-text,#111111)"><text x="40" y="225" class="sans" font-size="84" font-weight="900" letter-spacing="-2" data-yp-slot="{compound}">{compound}</text><text x="40" y="300" class="sans" font-size="38" font-weight="700" letter-spacing="3" data-yp-slot="{strength}">{strength}</text>
<text x="40" y="368" class="mono" font-size="26" letter-spacing="1" data-yp-slot="LOT {batch}">LOT {batch}</text><text x="40" y="402" class="mono" font-size="26" letter-spacing="1" data-yp-slot="EXP {exp}">EXP {exp}</text>
<g id="show-research-use-only-new"><text x="40" y="436" class="mono" font-size="22" letter-spacing="1">RESEARCH USE ONLY</text></g></g>
<rect id="box-compound-wrap" x="40" y="132" width="580" height="112" fill="none"/><rect id="box-strength" x="40" y="266" width="400" height="44" fill="none"/>
<rect id="box-batch" x="40" y="342" width="400" height="33" fill="none"/><rect id="box-exp" x="40" y="376" width="400" height="33" fill="none"/>
'''+spot('top-left',40,20,330,82)+'''<rect id="qr" x="510" y="332" width="110" height="110" fill="none"/><rect id="box-note" x="390" y="18" width="235" height="88" font-size="24" fill="none"/></svg>'''
OUT['384-svg_box']='''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 350 900"><title>Swiss Grid - Vial Box</title><defs>'''+GRID_STYLE+'''</defs>
<g><rect id="bg" width="350" height="900" style="fill:var(--yp-bg,#F4EDDD)"/></g>
<g shape-rendering="crispEdges"><rect id="accent" x="262" y="0" width="88" height="160" style="fill:var(--yp-accent,#E32920)"/><rect id="accent-2" x="300" y="160" width="50" height="420" style="fill:var(--yp-accent-2,#0649A8)"/><rect id="accent_2_" x="262" y="500" width="38" height="80" style="fill:var(--yp-accent,#E32920)"/><rect id="accent-2_2_" x="300" y="740" width="50" height="160" style="fill:var(--yp-accent-2,#0649A8)"/>
<g id="text_2_" fill="none" stroke-width="5" style="stroke:var(--yp-text,#111111)"><path d="M262 0v900M300 0v900M0 160h350M0 580h350M0 740h300"/></g></g>
<g id="text" style="fill:var(--yp-text,#111111)"><text x="24" y="300" class="sans" font-size="54" font-weight="900" letter-spacing="-1" data-yp-slot="{compound}">{compound}</text><path d="M24 420h70" stroke-width="5" style="stroke:var(--yp-text,#111111)"/>
<text x="24" y="474" class="sans" font-size="32" font-weight="700" letter-spacing="2" data-yp-slot="{strength}">{strength}</text>
<text x="24" y="640" class="mono" font-size="24" data-yp-slot="LOT {batch}">LOT {batch}</text><text x="24" y="676" class="mono" font-size="24" data-yp-slot="EXP {exp}">EXP {exp}</text>
<g id="show-research-use-only-new"><text x="24" y="800" class="mono" font-size="20">RESEARCH</text><text x="24" y="828" class="mono" font-size="20">USE ONLY</text></g></g>
<rect id="box-compound-wrap" x="24" y="190" width="230" height="210" fill="none"/><rect id="box-strength" x="24" y="440" width="230" height="44" fill="none"/>
<rect id="box-batch" x="24" y="614" width="230" height="32" fill="none"/><rect id="box-exp" x="24" y="650" width="230" height="32" fill="none"/>
'''+spot('top-left',24,30,222,110)+'</svg>'
# ---------- Spectrum 380 ----------
m=load('380-svg')
m=rep(m,'<text x="260" y="2740" class="mono" font-size="72" letter-spacing="2" data-yp-slot="LOT {batch} &#xB7; EXP {exp}">LOT {batch} · EXP {exp}</text>','<text x="260" y="2700" class="mono" font-size="72" letter-spacing="2" data-yp-slot="LOT {batch}">LOT {batch}</text><text x="260" y="2810" class="mono" font-size="72" letter-spacing="2" data-yp-slot="EXP {exp}">EXP {exp}</text>')
m=rep(m,'<rect id="box-batch" x="260" y="2660" width="1240" height="100"','<rect id="box-batch" x="260" y="2615" width="1100" height="100"')
m=rep(m,'<rect id="box-compound" x="260" y="1020" width="1100" height="280"','<rect id="box-compound-wrap" x="260" y="700" width="1100" height="600"')
m=endins(m,'<rect id="box-exp" x="260" y="2725" width="1100" height="100" fill="none"/><g id="show-research-use-only-new"><text x="260" y="2440" class="mono" font-size="72" letter-spacing="2" style="fill:var(--yp-text,#111820)">RESEARCH USE ONLY</text></g>'+spot('top-left',260,250,1080,290)+'<rect id="qr" x="260" y="1700" width="330" height="330" fill="none"/><rect id="box-note" x="650" y="1690" width="700" height="350" font-size="80" fill="none"/>')
OUT['380-svg_tall']=m
SP_STYLE=GRID_STYLE
OUT['380-svg']='''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 450"><title>Clinical Matrix - 10mL label</title><defs>'''+SP_STYLE+'''</defs>
<g><rect id="bg" width="900" height="450" style="fill:var(--yp-bg,#F9FAF8)"/></g>
<g shape-rendering="crispEdges"><g fill="#dff8ff"><rect x="640" y="0" width="65" height="450"/></g><g fill="#bdeffc"><rect x="705" y="0" width="65" height="450"/></g><g id="accent-2" style="fill:var(--yp-accent-2,#54CEF0)"><rect x="770" y="0" width="65" height="450"/></g><g id="accent" style="fill:var(--yp-accent,#174BD0)"><rect x="835" y="0" width="65" height="450"/></g>
<g fill="none" stroke="#fff" stroke-width="4" stroke-opacity="0.9"><path d="M705 0v450M770 0v450M835 0v450M640 65h260M640 130h260M640 195h260M640 260h260M640 325h260M640 390h260"/></g><path d="M640 0v450" stroke="#fff" stroke-width="10"/></g>
<g id="text" style="fill:var(--yp-text,#111820)"><path d="M40 112h90" stroke-width="5" style="stroke:var(--yp-text,#111820)"/>
<text x="40" y="225" class="sans" font-size="80" font-weight="900" letter-spacing="-2" data-yp-slot="{compound}">{compound}</text>
<text x="40" y="285" class="sans" font-size="40" font-weight="600" letter-spacing="6" data-yp-slot="{strength}">{strength}</text><path d="M40 308h150" stroke-width="5" style="stroke:var(--yp-text,#111820)"/>
<text x="40" y="348" class="mono" font-size="21" letter-spacing="1">MIX • HYDRATE • PERFORM</text>
<text x="40" y="384" class="mono" font-size="26" letter-spacing="1" data-yp-slot="LOT {batch}">LOT {batch}</text><text x="40" y="416" class="mono" font-size="26" letter-spacing="1" data-yp-slot="EXP {exp}">EXP {exp}</text>
<g id="show-research-use-only-new"><text x="40" y="442" class="mono" font-size="20" letter-spacing="1">RESEARCH USE ONLY</text></g></g>
<rect id="box-compound-wrap" x="40" y="128" width="580" height="112" fill="none"/><rect id="box-strength" x="40" y="250" width="420" height="44" fill="none"/>
<rect id="box-batch" x="40" y="360" width="400" height="32" fill="none"/><rect id="box-exp" x="40" y="392" width="400" height="32" fill="none"/>
'''+spot('top-left',40,20,330,82)+'''<rect id="qr" x="500" y="326" width="112" height="112" fill="none"/><rect id="box-note" x="390" y="20" width="235" height="88" font-size="24" fill="none"/></svg>'''
OUT['380-svg_box']='''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 350 900"><title>Clinical Matrix - Vial Box</title><defs>'''+SP_STYLE+'''</defs>
<g><rect id="bg" width="350" height="900" style="fill:var(--yp-bg,#F9FAF8)"/></g>
<g shape-rendering="crispEdges"><g fill="#dff8ff"><rect x="262" y="0" width="22" height="900"/></g><g fill="#bdeffc"><rect x="284" y="0" width="22" height="900"/></g><g id="accent-2" style="fill:var(--yp-accent-2,#54CEF0)"><rect x="306" y="0" width="22" height="900"/></g><g id="accent" style="fill:var(--yp-accent,#174BD0)"><rect x="328" y="0" width="22" height="900"/></g>
<g fill="none" stroke="#fff" stroke-width="3" stroke-opacity="0.9"><path d="M284 0v900M306 0v900M328 0v900M262 60h88M262 120h88M262 180h88M262 240h88M262 300h88M262 360h88M262 420h88M262 480h88M262 540h88M262 600h88M262 660h88M262 720h88M262 780h88M262 840h88"/></g><path d="M262 0v900" stroke="#fff" stroke-width="8"/></g>
<g id="text" style="fill:var(--yp-text,#111820)"><path d="M24 160h70" stroke-width="5" style="stroke:var(--yp-text,#111820)"/>
<text x="24" y="300" class="sans" font-size="54" font-weight="900" letter-spacing="-1" data-yp-slot="{compound}">{compound}</text>
<text x="24" y="470" class="sans" font-size="32" font-weight="600" letter-spacing="4" data-yp-slot="{strength}">{strength}</text><path d="M24 494h100" stroke-width="5" style="stroke:var(--yp-text,#111820)"/>
<text x="24" y="550" class="mono" font-size="18">MIX • HYDRATE</text><text x="24" y="576" class="mono" font-size="18">• PERFORM</text>
<text x="24" y="680" class="mono" font-size="24" data-yp-slot="LOT {batch}">LOT {batch}</text><text x="24" y="716" class="mono" font-size="24" data-yp-slot="EXP {exp}">EXP {exp}</text>
<g id="show-research-use-only-new"><text x="24" y="800" class="mono" font-size="20">RESEARCH</text><text x="24" y="828" class="mono" font-size="20">USE ONLY</text></g></g>
<rect id="box-compound-wrap" x="24" y="190" width="230" height="210" fill="none"/><rect id="box-strength" x="24" y="436" width="230" height="44" fill="none"/>
<rect id="box-batch" x="24" y="654" width="230" height="32" fill="none"/><rect id="box-exp" x="24" y="690" width="230" height="32" fill="none"/>
'''+spot('top-left',24,30,222,110)+'</svg>'
for k,m in OUT.items():
    open(R+'b6/'+k+'.svg','w').write(m)
    out=subprocess.run(['php','/tmp/labsfix/an.php',R+'b6/'+k+'.svg'],capture_output=True,text=True)
    try: j=json.loads(out.stdout)
    except Exception: print(k,'ERR',out.stdout[:300],out.stderr[:300]); continue
    nm=j['markup']
    print(k,[l['key'] for l in j['logos']],j['warnings'],[p['key'] for p in j['parts']],'ruo',nm.count('data-yp-show='),'qr','data-yp-qr' in nm,'note','data-yp-box="note"' in nm,'scopes',len(set(re.findall(r'yp-svg-[0-9a-f]{8}',nm))))
    j['colorways']=[]; json.dump(j,open(R+'new-'+k+'.json','w'))
