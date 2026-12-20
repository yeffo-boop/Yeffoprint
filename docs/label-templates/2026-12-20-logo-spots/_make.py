import json,re,subprocess,sys
R='/tmp/rs15/'
def plate(spot,x,y,w,h,fill,rx=0,op=None):
    o=' fill-opacity="%s"'%op if op else ''
    return '<g id="logo-%s-on"><rect x="%g" y="%g" width="%g" height="%g" rx="%g" style="fill:%s"%s/></g>'%(spot,x,y,w,h,rx,fill,o)
def spot(s,x,y,w,h): return '<rect id="logo-%s" x="%g" y="%g" width="%g" height="%g" fill="none"/>'%(s,x,y,w,h)
S={
 '993-svg':dict(ins=spot('middle-right',1000,455,330,175)),
 '993-svg_box':dict(rep=[('<g fill="none" stroke-width="6" stroke-linejoin="round"','<g transform="translate(0 16)" fill="none" stroke-width="6" stroke-linejoin="round"'),('<circle cx="302" cy="760" r="8"/><circle cx="48" cy="760" r="8"/>','<circle cx="302" cy="776" r="8"/><circle cx="48" cy="776" r="8"/>')],
   ins=plate('middle-right',30,712,290,106,'var(--yp-bg,#0A0A0A)')+spot('middle-right',55,722,240,88)),
 '996-svg':dict(rep=[('id="box-compound-wrap" x="172" y="160" width="1010" height="340"','id="box-compound-wrap" x="172" y="258" width="1010" height="236"')],before='<rect id="qr"',ins=spot('top-right',172,146,560,104)),
 '996-svg_box':dict(rep=[('id="box-compound-wrap" x="48" y="145" width="280" height="226"','id="box-compound-wrap" x="48" y="238" width="280" height="136"')],ins=spot('top-right',50,146,270,84)),
 '999-svg':dict(before='<rect id="qr"',ins=spot('top-left',90,180,360,130)),
 '999-svg_box':dict(ins=spot('top-left',75,100,200,72)),
 '1002-svg':dict(before='<rect id="qr"',ins=plate('top-right',1340,38,460,556,'var(--yp-bg,#0E0E0F)').replace('</g>','<clipPath id="ember-plate-clip"><rect x="1340" y="38" width="460" height="556"/></clipPath><rect width="1800" height="840" fill="url(#glow)" clip-path="url(#ember-plate-clip)"/></g>')+spot('top-right',1370,170,400,240)),
 '1002-svg_box':dict(rep=[('id="box-compound-wrap" x="20" y="100" width="310" height="250"','id="box-compound-wrap" x="20" y="176" width="310" height="176"')],ins=spot('top-right',55,78,240,88)),
 '684-svg_box':dict(ins=spot('top-right',75,215,200,90)),
 '686-svg_box':dict(ins=spot('top-right',75,215,200,90)),
 '688-svg_box':dict(ins=spot('top-right',75,215,200,90)),
}
for k,sp in S.items():
    d=json.load(open(R+'live-'+k+'.json')); m=d['markup']
    m=re.sub(r'(<svg[^>]*?) class="yp-svg[^"]*"',r'\1',m,count=1)
    for a,b in sp.get('rep',[]):
        assert m.count(a)==1,(k,a); m=m.replace(a,b)
    if 'before' in sp:
        assert m.count(sp['before'])==1; m=m.replace(sp['before'],sp['ins']+'\n'+sp['before'])
    else:
        i=m.rfind('</svg>'); m=m[:i]+sp['ins']+'\n'+m[i:]
    open(R+'b1/'+k+'.svg','w').write(m)
    out=subprocess.run(['php',R.replace('rs15','b15')+'analyze.php',R+'b1/'+k+'.svg'],capture_output=True,text=True).stdout
    j=json.loads(out); print(k,j['logos'],j['warnings'],len(j['parts']),'vs',len(d['parts']))
    j['colorways']=d.get('colorways',[])
    json.dump(j,open(R+'new-'+k+'.json','w'))
