import{SP,GAP,Manifold,text,poly,lathe,box,ball,rot,un,ex,slab}from'./kit.mjs';
export function crystal(k){const s=SP[k],R=s.R,T=38,ri=R-4,rs=ri+10,rc=rs+4.5;           // claw foot from ri to rs, crown edge rc
 const rb=rc+13,fit=.2,A=[50,130,230,310];                                               // claw angles from the front, back and front left open
 // claw outline, x = radius, y = height above the platform; prints lying flat
 const cz=s.cz,ro=R+GAP,inn=[],e0=-Math.acos(ri/ro);for(let i=0;i<=24;i++){const e=e0*(1-i/24);inn.push([ro*Math.cos(e),cz+ro*Math.sin(e)]);}
 const tip=[ro+3.2,cz+30];inn.push([ro,cz+6]);
 // back of the claw: a smooth curve through these points, ending in a point at the tip
 const K=[[rs,4.2],[rs+.6,cz-31],[rs+4.5,cz-22],[ro+9.6,cz-10],[ro+9.2,cz+3],[ro+6.8,cz+16],[ro+4.4,cz+28]],bk=[];
 for(let i=0;i<K.length-1;i++)for(let t=0;t<8;t++){const u=t/8,P=[K[Math.max(0,i-1)],K[i],K[i+1],K[Math.min(K.length-1,i+2)]];bk.push([0,1].map(q=>.5*(2*P[1][q]+(P[2][q]-P[0][q])*u+(2*P[0][q]-5*P[1][q]+4*P[2][q]-P[3][q])*u*u+(3*P[1][q]-P[0][q]-3*P[2][q]+P[3][q])*u**3)));}
 bk.push(K[K.length-1]);
 const claw2=poly([[ri,-9.6],[ri,4.2],...inn,tip,...bk.reverse(),[rs,-9.6]].filter((p,i,a)=>!i||Math.hypot(p[0]-a[i-1][0],p[1]-a[i-1][1])>.01));
 const claw=slab(claw2,9,1.6);const b=claw.boundingBox();
 // claw standing in place at angle a (0 = front, -y)
 const stand=(a,g=0)=>rot(claw.translate(0,0,-4.5).rotate([90,0,0]).translate(0,0,T),a-90);
 const pocket=a=>rot(box((ri+rs)/2,0,T-10,rs-ri+2*fit,9+2*fit,30),a-90);
 // body
 let body=lathe([[0,0],[rb-.8,0],[rb,.8],[rb,5],[rb-1.2,6.2],[rc+.8,6.2],[rc+.2,9],[rc-6,13],[rc-10,17],[rc-10.2,19],[rc-9.4,21.4],[rc,30.8],[rc,T],[0,T]]);
 // sloped front block that carries the sign
 const pw=76,ph=17,pt=3,tilt=35;                                                          // sign lies back 35 degrees from upright
 const wl=pw+70,tn=Math.tan(tilt*Math.PI/180),plan=g=>poly([[-pw/2-3-g,-rb-10],[pw/2+3+g,-rb-10],[pw/2+3+g,-rb+2],[pw/2+18+g,-rb+30],[-pw/2-18-g,-rb+30],[-pw/2-3-g,-rb+2]]);
 const wd=Manifold.extrude(poly([[-(rb+2),0],[-(rb+2),2.5],[-(rb+2)+21*tn,23.5],[-(rc-14),23.5],[-(rc-14),0]]),wl).translate(0,0,-wl/2).rotate([90,0,90]).intersect(ex(plan(0),60,-1));
 const signAt=m=>m.translate(0,0,-1.4).rotate([90-tilt,0,0]).translate(0,-(rb+2)+11.6*Math.tan(tilt*Math.PI/180),2.5+11.2);
 body=body.add(wd);body=body.subtract(signAt(box(0,0,-.05,pw+2*fit,ph+2*fit,20)));
 for(const a of A)body=body.subtract(pocket(a));
 const rr=(w,h,r)=>poly([[-w/2+r,-h/2+r],[w/2-r,-h/2+r],[w/2-r,h/2-r],[-w/2+r,h/2-r]]).offset(r-.01,'Round',2,32);
 const plate=ex(rr(pw,ph,.5),pt),ltr=text('ASK ME ANYTHING',5).extrude(.8).translate(0,0,pt);
 // gold star ring lies on the ledge, open at the front for the sign
 const star=(r)=>poly([...Array(10)].map((_,i)=>{const q=i%2?r*.45:r,t=i*Math.PI/5;return[q*Math.sin(t),q*Math.cos(t)];}));
 const r1=rc+1.2,r2=rb-1.4;let ring=lathe([[r1,0],[r2,0],[r2,1.6],[r2-1,2.6],[r1+1,2.6],[r1,1.6]]);
 for(let i=1;i<14;i++){const a=i*360/14;if(Math.min(a,360-a)<40)continue;ring=ring.subtract(rot(ex(star(4.1),10,-2).translate(0,-(r1+r2)/2,0),a));}
 ring=ring.subtract(ex(plan(.6),20,-1));
 // gold crown on top hides the claw slots; gap at the back for the cord
 let cap=lathe([[ri-3.2,0],[rc+.8,0],[rc+1.6,.8],[rc+1.6,2.4],[rc+.4,3.6],[ri-2.2,3.6],[ri-3.2,2.6]]);
 for(const a of A)cap=cap.subtract(rot(box((ri+rs)/2,0,-1,rs-ri+2*fit,9+2*fit,9),a-90));
 cap=cap.subtract(box(0,rc,-1,16,30,20));
 return{k,s,T,rb,rc,ri,rs,A,parts:{body,plate,ltr,ring,cap,claw},
  asm:[['body',body,1],['ring',ring.translate(0,0,6.2),2],['cap',cap.translate(0,0,T),2],['plate',signAt(plate),1],['ltr',signAt(ltr),2],...A.map((a,i)=>['claw'+i,stand(a),2])],speakerZ:T};}
/* 3 mm gauge rings: if one slides down to the middle of the ball, the stand fits */
export function gauge(){return Object.keys(SP).map(k=>{const r=SP[k].R+GAP,g=lathe([[r,0],[r+2.6,0],[r+2.6,4],[r,4]]),t=box(0,-(r+7),0,24,12,4).subtract(ball(SP[k],-SP[k].cz,GAP));
  return[k,g.add(t).add(text(k==='dot'?'DOT':'MAX',6).extrude(.8).translate(0,-(r+7.6),4))];});}
