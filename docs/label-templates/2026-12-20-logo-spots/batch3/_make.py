import json,re,subprocess
R='/tmp/rs15/'
def spot(s,x,y,w,h): return '<rect id="logo-%s" x="%g" y="%g" width="%g" height="%g" fill="none"/>'%(s,x,y,w,h)
def on(s,inner): return '<g id="logo-%s-on">%s</g>'%(s,inner)
def rect(x,y,w,h,fill): return '<rect x="%g" y="%g" width="%g" height="%g" style="fill:%s"/>'%(x,y,w,h,fill)
def clip(cid,x,y,w,h,inner): return '<clipPath id="%s"><rect x="%g" y="%g" width="%g" height="%g"/></clipPath><g clip-path="url(#%s)">%s</g>'%(cid,x,y,w,h,cid,inner)
def bgrep(W,H,bg,over): return '<rect width="%d" height="%d" style="fill:var(--yp-bg,%s)"/><rect width="%d" height="%d" fill="url(#%s)"/>'%(W,H,bg,W,H,over)
def nsvg(x,y,w,h,vb,par,bg,over): return '<svg x="%g" y="%g" width="%g" height="%g" viewBox="%s" preserveAspectRatio="%s">%s</svg>'%(x,y,w,h,vb,par,bgrep(940,490,bg,over))
def ruo(x,y,fs,fill,family,anchor='start',ls=1,weight=400):
    return '<g id="show-research-use-only-new"><text x="%g" y="%g" text-anchor="%s" font-family="%s" font-size="%g" font-weight="%d" letter-spacing="%g" fill="%s">RESEARCH USE ONLY</text></g>'%(x,y,anchor,family,fs,weight,ls,fill)
MONO="'JetBrains Mono','Roboto Mono',monospace"
AP1='<text x="175.0" y="592" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-size="23" font-weight="400" letter-spacing="0.5">FOR RESEARCH</text>'
AP2='<text x="175.0" y="622" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-size="23" font-weight="400" letter-spacing="0.5">USE ONLY</text>'
BP='<text x="28" y="812" text-anchor="start" font-family="\'JetBrains Mono\',\'Roboto Mono\',monospace" font-size="22" font-weight="400" letter-spacing="0">FOR RESEARCH USE ONLY</text>'

def prism_label(m):
    i=m.find('<g>\n    <rect class="st9"'); j=m.find('<g>\n    <text class="st4"'); bgart=m[i:j]
    old='<g id="show-research-use-only-new" data-yp-show-blank="hide" data-yp-show="research-use-only"><text x="17.9" y="35" font-family="Arial, sans-serif" font-size="9.5" letter-spacing="0.4" fill="#fff">RESEARCH USE ONLY</text></g>'
    assert m.count(old)==1
    m=m.replace(old,old.replace('x="17.9" y="35"','x="17.9" y="113"'))
    m=m.replace('id="box-note" x="17.9" y="102" width="150" height="18"','id="box-note" x="150" y="44" width="92" height="30"')
    t='<text class="st4" transform="translate(17 22)" style="font-size:8.5px"><tspan x="0" y="0">PRISM SERIES</tspan></text>'
    assert m.count(t)==1; m=m.replace(t,'<g id="logo-top-left-off">'+t+'</g>')
    ins=spot('top-left',17,11,96,26)
    return m.replace('<rect id="qr"',ins+'<rect id="qr"')
def prism_tall(m):
    i=m.find('<rect width="800" height="1000" fill="#0d82a4"'); j=m.find('<g><text x="70" y="160"'); bgart=m[i:j]
    m=m.replace('<text x="70" y="215" font-family="Arial, sans-serif" font-size="36"','<text x="70" y="612" font-family="Arial, sans-serif" font-size="36"')
    t='<text x="70" y="160" font-family="\'Roboto Mono\', monospace" font-size="34" letter-spacing="8" fill="#fff">PRISM SERIES</text>'
    assert m.count(t)==1; m=m.replace(t,'<g id="logo-top-left-off">'+t+'</g>')
    ins=spot('top-left',70,112,340,100)
    return m.replace('<rect id="qr"',ins+'<rect id="qr"')
def prism_box(m):
    i=m.find('<svg x="0" y="0" width="350" height="900"'); j=m.find('</svg>',i)+6; art=m[i:j]
    k=m.find('<g id="text"',j)
    t='<text x="28" y="114" text-anchor="start" font-family="\'Roboto Mono\',monospace" font-size="24" font-weight="400" letter-spacing="2">PRISM SERIES</text>'
    assert m.count(t)==1; m=m.replace(t,'<g id="logo-top-left-off">'+t+'</g>')
    return m[:k]+spot('top-left',28,80,240,100)+m[k:]
S={
 # Midnight: logo replaces the atom art
 '375-svg':dict(after=('<path d="M515 392q120-96 245-20t160-34" fill="none" id="accent_4_" stroke-width="4" stroke-dasharray="7 10" style="stroke:var(--yp-accent,#9EE8FF)"/></g>',on('right',clip('mid-pc',500,25,430,440,bgrep(940,490,'#07295B','ml-g'))+spot('right',560,70,320,250)))),
 '375-svg_tall':dict(after=('stroke-dasharray="7 10" style="stroke:var(--yp-accent,#9EE8FF)"/></g></g>',on('right',clip('midt-pc',225,205,350,355,bgrep(800,1000,'#07295B','ml-g'))+spot('right',250,240,300,250)))),
 '375-svg_box':dict(after=('</svg><g id="accent"',None),ins_after=on('right',nsvg(0,566,350,334,'425 87.5 495 382.5','xMidYMid slice','#07295B','midnig_ml-g'))+spot('right',50,620,250,190),end=ruo(28,170,22,'#a7edff',MONO,ls=1)),
 # Prism Glass: free areas, no art to cover
 '373-svg':dict(fn='prism_label'),
 '373-svg_tall':dict(fn='prism_tall'),
 '373-svg_box':dict(fn='prism_box',end=ruo(28,640,22,'#FFFFFF',"'Roboto Mono',monospace",ls=1)),
 # Noir: logo replaces the moon
 '371-svg':dict(before='<rect id="qr"',ins=on('top',clip('noir-pc',405,85,130,46,bgrep(940,490,'#21121F','nl-g')))+spot('top',360,86,220,46)),
 '371-svg_tall':dict(before='<rect id="qr"',ins=on('top',clip('noirt-pc',318,222,164,104,bgrep(800,1000,'#21121F','nl-g')))+spot('top',250,226,300,96)),
 '371-svg_box':dict(after=('</svg><g id="accent"',None),ins_after=on('top',clip('noirb-pc',118,212,114,84,nsvg(0,0,350,900,'245 177.5 450 112.5','xMidYMid slice','#21121F','noir_nl-g'))),end=spot('top',50,208,250,100)+ruo(175,722,20,'#d9bc7f',MONO,anchor='middle',ls=3)),
 # Botanica: logo replaces the leaf art
 '279-svg':dict(rep=[('id="box-note" x="60" y="90" width="450" height="48"','id="box-note" x="320" y="90" width="190" height="48"')],end=spot('top-left',60,88,240,58)),
 '279-svg_tall':dict(end=spot('top-left',228,228,224,62)),
 '279-svg_box':dict(end=spot('top-left',28,134,240,92)+ruo(28,578,20,'#25493B','Montserrat,Arial,sans-serif',ls=1)),
 # Apothecary: logo replaces the APOTHECARY NOIR wordmark
 '267-svg':dict(before='<rect id="qr"',ins=on('top',rect(45,21.8,88,18.6,'var(--yp-bg,#F1EAD9)'))+spot('top',48,22.4,82,17.6)),
 '267-svg_box':dict(rep=[(AP1+AP2,'<g id="show-research-use-only">'+AP1+AP2+'</g>')],after=('</svg><svg x="10" y="10"',None),ins_after=on('top',rect(40,130,270,140,'var(--yp-bg,#F1EAD9)'))+spot('top',50,140,250,120)),
 # Blueprint: free spot beside the BLUEPRINT word / above it on the box (grid background, so no plate)
 '265-svg':dict(before='<rect id="qr"',ins=spot('top',62,20.5,54,13.5)),
 '265-svg_box':dict(rep=[(BP,'<g id="show-research-use-only">'+BP+'</g>')],end=spot('top',28,150,260,120)),
}
for k,sp in S.items():
    d=json.load(open(R+'live-'+k+'.json')); m=d['markup']
    cls=re.search(r'<svg[^>]*? class="yp-svg (yp-svg-[0-9a-f]+)"',m).group(1)
    m=m.replace('.'+cls+' ','')
    m=re.sub(r'(<svg[^>]*?) class="yp-svg[^"]*"',r'\1',m,count=1)
    assert cls not in m,(k,'scope left')
    if 'fn' in sp: m=globals()[sp['fn']](m)
    for a,b in sp.get('rep',[]):
        assert m.count(a)==1,(k,a[:60],m.count(a)); m=m.replace(a,b)
    if 'after' in sp:
        a,ins=sp['after']; ins=ins if ins is not None else sp['ins_after']
        i=m.find(a); assert i>=0,(k,a)
        if a.startswith('</svg>'):
            m=m[:i+6]+ins+m[i+6:]
        else:
            m=m[:i+len(a)]+ins+m[i+len(a):]
    if 'before' in sp:
        assert m.count(sp['before'])==1,(k,sp['before']); m=m.replace(sp['before'],sp['ins']+'\n'+sp['before'])
    if 'end' in sp:
        i=m.rfind('</svg>'); m=m[:i]+sp['end']+'\n'+m[i:]
    open(R+'b3/'+k+'.svg','w').write(m)
    out=subprocess.run(['php','/tmp/b15/analyze.php',R+'b3/'+k+'.svg'],capture_output=True,text=True).stdout
    j=json.loads(out); nm=j['markup']
    print(k,[l['key'] for l in j['logos']],j['warnings'],len(j['parts']),'vs',len(d['parts']),'ruo',nm.count('data-yp-show='),'scopes',len(set(re.findall(r'yp-svg-[0-9a-f]{8}',nm))))
    j['colorways']=d.get('colorways',[])
    json.dump(j,open(R+'new-'+k+'.json','w'))
