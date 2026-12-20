import json,re,subprocess
R='/tmp/rs15/'
def plate(spot,x,y,w,h,fill):
    return '<g id="logo-%s-on"><rect x="%g" y="%g" width="%g" height="%g" style="fill:%s"/></g>'%(spot,x,y,w,h,fill)
def spot(s,x,y,w,h): return '<rect id="logo-%s" x="%g" y="%g" width="%g" height="%g" fill="none"/>'%(s,x,y,w,h)
def ruo(x,y,fs,fill,family,anchor='middle',ls=1,new=True,weight=700):
    return '<g id="show-research-use-only%s"><text x="%g" y="%g" text-anchor="%s" font-family="%s" font-size="%g" font-weight="%d" letter-spacing="%g" style="fill:%s">RESEARCH USE ONLY</text></g>'%('-new' if new else '',x,y,anchor,family,fs,weight,ls,fill)
NAR="'Arial Narrow','Roboto Condensed',Arial,sans-serif"
DARK_RUO='<text x="175.0" y="812" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="26" font-weight="700" letter-spacing="0">RESEARCH USE ONLY</text>'
S={
 '32-svg':dict(rep=[('id="box-compound" x="34" y="66" width="770"','id="box-compound" x="34" y="66" width="760"')],ins=plate('right',800,40,192,400,'var(--yp-bg,#2E0F45)')+'<rect id="logo-right" transform="translate(808 420) rotate(-90)" x="0" y="0" width="360" height="176" fill="none"/>'),
 '32-svg_box':dict(ins=plate('right',196,515,154,330,'var(--yp-bg,#2E0F45)')+'<rect id="logo-right" transform="translate(206 835) rotate(-90)" x="0" y="0" width="305" height="138" fill="none"/>'),
 '390-svg':dict(before='<rect id="qr"',ins=spot('top',230,38,180,50)+ruo(320,294,24,'var(--yp-text,#F7F8F5)',NAR,ls=2)),
 '390-svg_box':dict(ins=spot('top',75,790,200,80)+ruo(175,592,24,'var(--yp-text,#EEF1ED)',NAR)),
 '83-svg':dict(rep=[('id="box-compound" x="140" y="128" width="744"','id="box-compound" x="200" y="128" width="624"')],before='<rect id="qr"',ins=plate('top',298,4,428,122,'var(--yp-bg,#000000)')+spot('top',345,12,334,104)),
 '83-svg_box':dict(ins=plate('top',18,50,314,136,'var(--yp-bg,#000000)')+spot('top',35,58,280,118)+ruo(175,330,26,'var(--yp-text,#FFFFFF)','Montserrat,Inter,Arial,sans-serif')),
 '109-svg':dict(rep=[('<text x="41.7" y="18.84"','<text x="45" y="18.84"'),('id="box-compound" x="41.7" y="6" width="82.6"','id="box-compound" x="45" y="6" width="79.3"'),('<g id="qr-off" data-yp-qrstate="off"><g mask="url(#mask-0)">','<g id="hexart"><g mask="url(#mask-0)">'),('id="box-note" x="45" y="24" width="78" height="9"','id="box-note" x="70" y="23.5" width="53" height="9.5"'),('<rect id="qr" x="12.5" y="14" width="20" height="20"','<rect id="qr" x="47" y="23.5" width="20" height="20"')],before='<rect id="qr"',ins=plate('left',1.5,5.5,43.1,37.7,'var(--yp-bg,#231F20)')+spot('left',3.5,9,35.5,30)),
 '109-svg_box':dict(rep=[(DARK_RUO,'<g id="show-research-use-only">'+DARK_RUO+'</g>')],ins=plate('left',30,60,290,262,'var(--yp-bg,#1E1E1E)')+spot('left',45,120,260,140)),
 '105-svg':dict(rep=[('<g fill-opacity="1" id="color-highlight"','<g transform="translate(0 5)" fill-opacity="1" id="color-highlight"'),('<text x="3.1" y="21.85"','<text x="3.1" y="26.6"'),('id="box-compound" x="3.1" y="8.65"','id="box-compound" x="3.1" y="13.4"'),('id="box-note" x="27" y="29" width="50" height="12"','id="box-note" x="27" y="32" width="50" height="9"')],before='<rect id="qr"',ins=spot('top-left',3.5,1.5,52,10.5)),
 '105-svg_box':dict(ins=spot('top-left',28,170,230,90)+ruo(28,762,26,'var(--yp-color-band-text,#FFFFFF)','Arial, Helvetica, sans-serif',anchor='start',ls=0)),
 '97-svg':dict(before='<rect id="qr"',ins=plate('top',47.5,0.8,34,35,'var(--yp-bg,#FFFFFF)')+spot('top',50,3.5,29,29)),
 '97-svg_box':dict(ins=plate('top',35,92,280,262,'var(--yp-bg,#FFFFFF)')+spot('top',45,140,260,160)+ruo(175,770,24,'var(--yp-text,#FFFFFF)','Inter, Arial, sans-serif',ls=0.5)),
}
for k,sp in S.items():
    d=json.load(open(R+'live-'+k+'.json')); m=d['markup']
    cls=re.search(r'<svg[^>]*? class="yp-svg (yp-svg-[0-9a-f]+)"',m).group(1)
    m=m.replace('.'+cls+' ','')
    m=re.sub(r'(<svg[^>]*?) class="yp-svg[^"]*"',r'\1',m,count=1)
    assert cls not in m,(k,'scope left')
    for a,b in sp.get('rep',[]):
        assert m.count(a)==1,(k,a,m.count(a)); m=m.replace(a,b)
    if 'before' in sp:
        assert m.count(sp['before'])==1; m=m.replace(sp['before'],sp['ins']+'\n'+sp['before'])
    else:
        i=m.rfind('</svg>'); m=m[:i]+sp['ins']+'\n'+m[i:]
    open(R+'b2/'+k+'.svg','w').write(m)
    out=subprocess.run(['php','/tmp/b15/analyze.php',R+'b2/'+k+'.svg'],capture_output=True,text=True).stdout
    j=json.loads(out); nm=j['markup']
    print(k,[l['key'] for l in j['logos']],j['warnings'],len(j['parts']),'vs',len(d['parts']),'ruo',nm.count('data-yp-show='),'blankhide',nm.count('data-yp-show-blank'),'scopes',len(set(re.findall(r'yp-svg-[0-9a-f]{8}',nm))))
    j['colorways']=d.get('colorways',[])
    json.dump(j,open(R+'new-'+k+'.json','w'))
