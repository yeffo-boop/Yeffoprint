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

def endins(m,x):
    i=m.rfind('</svg>'); return m[:i]+x+m[i:]
def ruo_new(x,y,fs,fill,fam,w=700,ls=0):
    return '<g id="show-research-use-only-new"><text x="%g" y="%g" font-family="%s" font-size="%g" font-weight="%d" letter-spacing="%g" fill="%s">RESEARCH USE ONLY</text></g>'%(x,y,fam,fs,w,ls,fill)
def prof_label(m):
    return m.replace('<rect id="qr"',spot('right',56.5,21.3,36,8.3)+'<rect id="qr"')
def prof_box(m):
    return endins(m,spot('right',28,18,290,72)+ruo_new(28,660,26,'var(--yp-text,#111111)','Inter, Arial, sans-serif'))
def labs_label(m):
    a='id="box-note" x="10.87" y="43.4" width="35" height="14"'
    if a not in m:
        import re; print(re.findall(r'<rect id="box-note"[^>]*>',m)); raise SystemExit
    m=m.replace(a,'id="box-note" x="10.87" y="49.2" width="35" height="8.4"')
    return endins(m,ruo_new(11,47.2,4.6,'var(--yp-text,#110F0D)',"'Myriad Pro', 'Source Sans 3', Inter, Arial, sans-serif",ls=0.1))
def labs_box(m):
    return endins(m,ruo_new(28,650,26,'var(--yp-text,#111111)','Inter, Arial, sans-serif')+spot('bottom',28,672,290,112))
def sci_label(m):
    m=m.replace('id="box-note" x="4" y="8" width="38" height="32"','id="box-note" x="4" y="24.5" width="38" height="17"')
    assert 'y="24.5" width="38" height="17"' in m
    return m.replace('<rect id="qr"',spot('top-left',5,4,36,18)+'<rect id="qr"')
def sci_box(m):
    m=wrap_once(m,text_el(m,'RESEARCH USE ONLY'),RUO)
    return endins(m,spot('top-left',50,60,250,150))
S={'89-svg':prof_label,'89-svg_box':prof_box,'87-svg':labs_label,'87-svg_box':labs_box,'85-svg':sci_label,'85-svg_box':sci_box}
for k,fn in S.items():
    d=json.load(open(R+'live-'+k+'.json')); m=d['markup']
    cls=re.search(r'<svg[^>]*? class="yp-svg (yp-svg-[0-9a-f]+)"',m).group(1)
    m=m.replace('.'+cls+' ','')
    m=re.sub(r'(<svg[^>]*?) class="yp-svg[^"]*"',r'\1',m,count=1)
    assert cls not in m,(k,'scope left')
    m=fn(m)
    open(R+'b5/'+k+'.svg','w').write(m)
    out=subprocess.run(['php','/tmp/labsfix/an.php',R+'b5/'+k+'.svg'],capture_output=True,text=True).stdout
    j=json.loads(out); nm=j['markup']
    print(k,[l['key'] for l in j['logos']],j['warnings'],len(j['parts']),'vs',len(d['parts']),'ruo',nm.count('data-yp-show='),'off',nm.count('data-yp-logooff'),'qr','data-yp-qr' in nm,'note','data-yp-box="note"' in nm,'scopes',len(set(re.findall(r'yp-svg-[0-9a-f]{8}',nm))))
    j['colorways']=d.get('colorways',[])
    json.dump(j,open(R+'new-'+k+'.json','w'))
