import re,json,subprocess,sys
sys.path.insert(0,'/tmp/rs15/b5')
R='/tmp/rs15/'
def grp(m,gid):
    i=m.find('id="%s"'%gid); s=m.rfind('<g',0,i); e=m.find('</g>',i)+4; return s,e
def elem(m,gid):
    i=m.find('id="%s"'%gid); s=m.rfind('<',0,i); e=m.find('/>',i)+2; return s,e
def shift(m,s,e,dy): return m[:s]+'<g transform="translate(0 %g)">'%dy+m[s:e]+'</g>'+m[e:]
def sety(m,old,new):
    assert m.count(old)==1,(old,m.count(old)); return m.replace(old,new)
def labs(m):
    s,e=grp(m,'text'); assert 'glyph-0-9' in m[s:e]; m=m[:s]+m[e:]
    # strength bar ... underline
    s,_=elem(m,'accent_2_'); _,e=elem(m,'text_3_'); m=shift(m,s,e,DL)
    m=sety(m,'<text x="11.18" y="13.77" font-family="Arial, Helvetica, sans-serif" font-size="10"','<text x="11.18" y="15.5" font-family="Arial, Helvetica, sans-serif" font-size="%g"'%FL)
    m=sety(m,'id="box-compound" x="11.1" y="4.27" width="53.5" height="12.5"','id="box-compound-wrap" x="11.1" y="3.2" width="53.5" height="%g"'%HL)
    m=sety(m,'<text x="37.05" y="33.64"','<text x="37.05" y="%g"'%(33.64+DL))
    m=sety(m,'id="box-strength" x="13" y="28.7"','id="box-strength" x="13" y="%g"'%(28.7+DL))
    m=sety(m,'<text x="11" y="47.2"','<text x="11" y="%g"'%(47.2+DL))
    m=sety(m,'id="logo-bottom" x="47.5" y="45.5" width="15.5" height="11"','id="logo-bottom" x="11" y="%g" width="32" height="8"'%(48.6+DL))
    m=sety(m,'id="box-note" x="10.87" y="49.2" width="35" height="8.4"','id="box-note" x="10.87" y="%g" width="33" height="%g"'%(57.5+DL, 58-(57.5+DL)))
    i=m.rfind('</svg>'); return m[:i]+'<rect id="qr" x="45.5" y="%g" width="18" height="18" fill="none"/>'%(40.2+DL if DL>-7 else 39.5)+m[i:]
def prof(m):
    for g in ['text','text_2_','text_3_']:
        s,e=grp(m,g); m=m[:s]+m[e:]
    s,_=elem(m,'accent'); _,e=grp(m,'text_8_'); m=shift(m,s,e,DP)
    m=sety(m,'id="box-compound" x="4.5" y="1.72" width="86" height="19.38"','id="box-compound-wrap" x="4.5" y="1.72" width="86" height="%g"'%HP)
    m=sety(m,'<text x="40.65" y="36.37"','<text x="40.65" y="%g"'%(36.37+DP))
    m=sety(m,'id="box-strength" x="6" y="29.72"','id="box-strength" x="6" y="%g"'%(29.72+DP))
    m=sety(m,'<text x="4.6" y="57.3"','<text x="4.6" y="%g"'%(57.3+DP))
    m=sety(m,'<rect id="logo-right" x="56.5" y="21.3" width="36" height="8.3" fill="none"/>','<rect id="logo-right" x="52" y="37.6" width="20" height="8" fill="none"/>')
    m=sety(m,'id="box-note" x="22" y="45" width="49" height="8"','id="box-note" x="4.6" y="51.6" width="66" height="6.4"')
    m=sety(m,'id="qr" x="73.5" y="39.5" width="18" height="18"','id="qr" x="73" y="%g" width="20" height="20"'%(37.5))
    return m
def box_noinj(m,txt,boxold,boxnew):
    t=re.findall(r'<text\b[^>]*>'+re.escape(txt)+'</text>',m); assert len(t)==1; m=m.replace(t[0],'')
    return sety(m,boxold,boxnew)
DL=-8; FL=12.5; HL=17.5; DP=-7; HP=20
S={'87-svg':labs,'89-svg':prof,
 '87-svg_box':lambda m: box_noinj(m,'Injection','id="box-compound" x="24" y="99" width="302" height="63"','id="box-compound-wrap" x="24" y="99" width="302" height="140"'),
 '89-svg_box':lambda m: box_noinj(m,'Injection, USP','id="box-compound" x="24" y="97" width="302" height="65"','id="box-compound-wrap" x="24" y="97" width="302" height="140"')}
for k,fn in S.items():
    m=open(R+'b5/'+k+'.svg').read(); m=fn(m)
    open(R+'b5/'+k+'.svg.v2','w').write(m)
    j=json.loads(subprocess.run(['php','/tmp/labsfix/an.php',R+'b5/'+k+'.svg.v2'],capture_output=True,text=True).stdout)
    print(k,[l['key'] for l in j['logos']],j['warnings'],len(j['parts']),'qr','data-yp-qr' in j['markup'])
    j['colorways']=[]; json.dump(j,open(R+'new-'+k+'.json','w'))
