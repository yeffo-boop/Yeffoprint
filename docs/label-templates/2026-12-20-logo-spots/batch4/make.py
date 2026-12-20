import json,re,subprocess
R='/tmp/rs15/'
def spot(s,x,y,w,h): return '<rect id="logo-%s" x="%g" y="%g" width="%g" height="%g" fill="none"/>'%(s,x,y,w,h)
def off(s,inner): return '<g id="logo-%s-off">%s</g>'%(s,inner)
RUO='<g id="show-research-use-only">%s</g>'
def wrap_once(m,t,fmt):
    assert m.count(t)==1,(t[:80],m.count(t)); return m.replace(t,fmt%t)
def text_el(m,content):
    # the one plain <text ...>content</text>
    r=re.findall(r'<text\b[^>]*>'+re.escape(content)+'</text>',m); assert len(r)==1,(content,len(r)); return r[0]
def group_el(m,gid):
    i=m.find('id="%s"'%gid); s=m.rfind('<g',0,i); d=0; k=s
    for t in re.finditer(r'<g\b[^>]*?(/?)>|</g>',m[s:]):
        if t.group(0)=='</g>': d-=1
        elif not t.group(1): d+=1
        if d==0: return m[s:s+t.end()]
def hdr_label(key,x,y,w,h):
    def f(m):
        g=group_el(m,'text'); m=wrap_once(m,g,off(key,'%s'))
        return m.replace('<rect id="qr"',spot(key,x,y,w,h)+'<rect id="qr"') if '<rect id="qr"' in m else m[:m.rfind('</svg>')]+spot(key,x,y,w,h)+m[m.rfind('</svg>'):]
    return f
def hdr_box(key,texts,sp,ruo):
    def f(m):
        els=[text_el(m,t) for t in texts]; joined=None
        for e in els: m=wrap_once(m,e,off(key,'%s'))
        m=wrap_once(m,text_el(m,ruo),RUO)
        i=m.rfind('</svg>'); return m[:i]+spot(key,*sp)+m[i:]
    return f
def spectrum_label(m):
    m=hdr_label('top-left',9,2,72,15.5)(m)
    a='<use xlink:href="#glyph-4-9" x="27.4638" y="4.045714"/>'; b='<use xlink:href="#glyph-4-1" x="83.0534" y="4.045714"/>'
    i=m.find(a); j=m.find(b,i)+len(b); assert i>0 and j>i
    m=m[:i]+'<g id="show-research-use-only">'+m[i:j]+'</g>'+m[j:]
    m=m.replace('id="box-compound" x="8.9" y="35.31" width="116"','id="box-compound" x="8.9" y="35.31" width="99"')
    m=m.replace('id="box-strength" x="9.1" y="46.83" width="80"','id="box-strength" x="9.1" y="46.83" width="31"')
    i=m.rfind('</svg>')
    return m[:i]+'<rect id="qr" x="110" y="37" width="19" height="19" fill="none"/><rect id="box-note" x="41" y="47.3" width="60" height="8" font-size="4.5" fill="none"/>'+m[i:]
def deepblue_label(m):
    m=m.replace('id="box-note" x="5" y="18" width="31" height="26"','id="box-note" x="4" y="2.5" width="38" height="13"'); assert 'x="4" y="2.5"' in m
    return m.replace('<rect id="qr"',spot('top',44,3,40,12.5)+'<rect id="qr"')
def molecular_label(m):
    m=m.replace('<rect id="qr" x="12" y="14"','<rect id="qr" x="12" y="24"')
    return m.replace('<rect id="qr"',spot('left',5,3,34,18)+'<rect id="qr"')
def research_label(m):
    i=m.find('id="color-atom'); s=m.rfind('<path',0,i); j=m.rfind('id="color-atom'); k=m.find('/>',j)+2
    assert m[s:k].count('<path')==4,m[s:k].count('<path')
    m=m[:s]+off('top',m[s:k])+m[k:]
    m=m.replace('id="box-note" x="6" y="8" width="46"','id="box-note" x="6" y="8" width="38"')
    return m.replace('<rect id="qr"',spot('top',45,6.5,36,22)+'<rect id="qr"')
def research_box(m):
    i=m.find('<svg x="85" y="150"'); j=m.find('</svg>',i)+6
    m=m[:i]+off('top',m[i:j])+m[j:]
    m=wrap_once(m,text_el(m,'RESEARCH USE ONLY'),RUO)
    i=m.rfind('</svg>'); return m[:i]+spot('top',60,150,230,170)+m[i:]
def plain_box(key,sp):
    def f(m):
        m=wrap_once(m,text_el(m,'RESEARCH USE ONLY'),RUO)
        i=m.rfind('</svg>'); return m[:i]+spot(key,*sp)+m[i:]
    return f
S={
 '263-svg':lambda m: hdr_label('top-left',9,2.5,62,11)(m.replace('id="box-note" x="9" y="15.5" width="75" height="7"','id="box-note" x="42" y="37.5" width="41" height="10"').replace('id="box-strength" x="9" y="36.69" width="70"','id="box-strength" x="9" y="36.69" width="31"')),
 '263-svg_box':hdr_box('top-left',['PEPTIDE','RESEARCH SERIES'],(28,62,250,70),'FOR RESEARCH USE ONLY'),
 '261-svg':lambda m: hdr_label('top-left',9,3,62,10.5)(m.replace('<rect id="qr" x="70" y="31.5" width="19" height="19"','<rect id="qr" x="73.5" y="41" width="17" height="17"').replace('id="box-strength" x="9.4" y="40.84" width="75"','id="box-strength" x="9.4" y="40.84" width="60"')),
 '261-svg_box':hdr_box('top-left',['PEPTIDE','RESEARCH SERIES'],(28,62,250,70),'FOR RESEARCH USE ONLY'),
 '259-svg':spectrum_label,
 '259-svg_box':hdr_box('top-left',['PEPTIDE','RESEARCH','SERIES'],(28,62,260,100),'FOR RESEARCH USE ONLY'),
 '95-svg':deepblue_label,
 '95-svg_box':plain_box('top',(50,100,250,140)),
 '93-svg':molecular_label,
 '93-svg_box':plain_box('left',(50,80,250,160)),
 '91-svg':research_label,
 '91-svg_box':research_box,
}
for k,fn in S.items():
    d=json.load(open(R+'live-'+k+'.json')); m=d['markup']
    cls=re.search(r'<svg[^>]*? class="yp-svg (yp-svg-[0-9a-f]+)"',m).group(1)
    m=m.replace('.'+cls+' ','')
    m=re.sub(r'(<svg[^>]*?) class="yp-svg[^"]*"',r'\1',m,count=1)
    assert cls not in m,(k,'scope left')
    m=fn(m)
    open(R+'b4/'+k+'.svg','w').write(m)
    out=subprocess.run(['php','/tmp/b15/analyze.php',R+'b4/'+k+'.svg'],capture_output=True,text=True).stdout
    j=json.loads(out); nm=j['markup']
    print(k,[l['key'] for l in j['logos']],j['warnings'],len(j['parts']),'vs',len(d['parts']),'ruo',nm.count('data-yp-show='),'off',nm.count('data-yp-logooff'),'qr','data-yp-qr' in nm,'note','data-yp-box="note"' in nm,'scopes',len(set(re.findall(r'yp-svg-[0-9a-f]{8}',nm))))
    j['colorways']=d.get('colorways',[])
    json.dump(j,open(R+'new-'+k+'.json','w'))
