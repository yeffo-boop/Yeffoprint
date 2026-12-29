import{SP,Manifold,poly,lathe,box,rot,un,ex,slab,CrossSection}from'./kit.mjs';
const cat=(P,n=8)=>{const o=[];for(let i=0;i<P.length-1;i++)for(let t=0;t<n;t++){const u=t/n,p=[P[Math.max(0,i-1)],P[i],P[i+1],P[Math.min(P.length-1,i+2)]];o.push([0,1].map(q=>.5*(2*p[1][q]+(p[2][q]-p[0][q])*u+(2*p[0][q]-5*p[1][q]+4*p[2][q]-p[3][q])*u*u+(3*p[1][q]-p[0][q]-3*p[2][q]+p[3][q])*u**3)));}o.push(P[P.length-1]);return o;};
const circ=(r,x=0,y=0,n=72)=>poly([...Array(n)].map((_,i)=>[x+r*Math.cos(i*2*Math.PI/n),y+r*Math.sin(i*2*Math.PI/n)]));
export function polly(k){const s=SP[k],R=s.R,cz=s.cz,T=14,fit=.2,N=8,th=4,rc=R+20,rb=rc+7;    // rc = middle of the cage bars
 const st=R+1.6;                                                                              // flat pieces stand this far from the middle, clear of the ball
 // base: a disc with a step the cage ring sits around
 let base=lathe([[0,0],[rb-1,0],[rb,1],[rb,5],[rb-1,6],[rc-5.4,6],[rc-5.4,T-1],[rc-6.4,T],[0,T]]);
 const foot=(w,x=0)=>box(x,-(st+th/2),T-9.6,w+2*fit,th+2*fit,30);
 const wa=[82,-82];base=base.subtract(foot(14)).subtract(rot(foot(14,-17),180)).subtract(rot(foot(14,17),180));for(const a of wa)base=base.subtract(rot(foot(18),a));
 // face: black backing on a stem, gold eyes and beak on top, black pupils
 const fh=T+cz,yb=T-9.4,E=[[-15.5,15],[15.5,15]],by=fh-yb-(k==='max'?14:0);   // Dot Max: face sits lower, clear of the round control panel

 const beak=poly(cat([[0,11],[8,9],[11.5,2],[9.5,-7],[5,-15],[0,-23],[-5,-15],[-9.5,-7],[-11.5,2],[-8,9],[0,11]],6).slice(0,-1)).translate([0,by+0]);
 const eyes=un.call?E.map(([x,y])=>circ(12.5,x,y+by)):0;
 const mask=eyes[0].add(eyes[1]).add(beak).offset(1.4,'Round',2,24).add(poly([[-7,0],[7,0],[7,by],[-7,by]]));
 const fback=ex(mask,th);const fgold=un([slab(eyes[0],2,.6),slab(eyes[1],2,.6)]).translate(0,0,th).subtract(ex(beak,9,th-1)).add(un([0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15].map(i=>{const q=beak.offset(-.032*i*i-.12*i,'Round',2,24);return q.isEmpty()?null:ex(q,.8,th+i*.8);}).filter(Boolean)));
 const pupil=un(E.map(([x,y])=>slab(circ(5.6,x-Math.sign(x)*3,y+by-1),1.2,.4))).translate(0,0,th+2);const pup=pupil.subtract(ex(beak.offset(.3),20,0));
 // wings: teal, with gold feather tips laid on top
 const wy=T-9.4;const wing=poly(cat([[-9,34],[-20,52],[-23,72],[-15,88],[-2,93],[12,86],[20,72],[24,54],[27,34],[17,40],[13,28],[4,37],[-2,27],[-9,34]],7).slice(0,-1)).translate([0,-3]);
 const wback=slab(wing.add(poly([[-9,0],[9,0],[9,45],[-9,45]])),th,.6);
 const feather=(x,y,l,w,a)=>{const p=cat([[0,l/2],[w/2,l*.1],[w*.38,-l*.32],[0,-l/2],[-w*.38,-l*.32],[-w/2,l*.1],[0,l/2]],6).slice(0,-1),c=Math.cos(a),d=Math.sin(a);return poly(p.map(([u,v])=>[x+u*c-v*d,y+u*d+v*c]));};
 const wtop=un([[-12,63,26,8,-.12],[-1,60,30,8.4,0],[10,63,26,8,.12],[-8,80,13,6.6,-.15],[2.5,81,13,6.6,.1]].map(q=>slab(feather(...q),1.6,.5))).translate(0,0,th);
 // tail and crest: one tall piece behind the ball, two legs so the cord passes between them
 const top=s.H+T-yb;const crest=ex(poly([[-24,0],[-10,0],[-10,38],[10,38],[10,0],[24,0],[24,40],[17,top-6],[-17,top-6],[-24,40]]),th);
 const fe=q=>feather(...q).offset(0);const cf=[[-13,top+4,40,15,.42],[13,top+4,40,15,-.42],[0,top+8,46,16,0]];
 const crestB=un([crest,...cf.map(q=>ex(fe(q),th))]);const crestF=un(cf.map(([x,y,l,w,a])=>slab(feather(x-Math.sin(a)*3,y+4,l*.62,w*.5,a),1.6,.5))).translate(0,0,th);
 // cage: flat ribs, a slotted ring at the bottom, a slotted cap on top
 const zc=T+s.H-12,rr=rc,h0=6;const zt=zc+rr;                                                 // straight up to zc, then a quarter circle
 const arc=(r,n=40,a1=Math.acos(7.6/r))=>[...Array(n+1)].map((_,i)=>{const a=a1*i/n;return[r*Math.cos(a),zc+r*Math.sin(a)];});
 const o=arc(rr+th/2),i=arc(rr-th/2);
 const rib2=poly([[rr-th/2,h0+1],[rr+th/2,h0+1],...o,...i.reverse()]).add(poly([[7.6,zt-1.9],[13,zt-2.4],[13,zt+6.4],[7.6,zt+6.4]]));
 const mid=T+cz+30;                                                                           // height of the hoop
 const rib=slab(rib2.add(poly([[rr+1.2,mid-5.4],[rr+3.8,mid-1.65],[rr+1.2,mid-1.65]])),th,.7)   /* small ledge the hoop rests on */;
 const ang=[...Array(N)].map((_,j)=>(j+.5)*360/N);
 const stand=(m,a)=>rot(m.translate(0,0,-th/2).rotate([90,0,0]),a-90);
 const slot=(a,g=fit)=>rot(box(rr,0,1,th+2*g,th+2*g,40),a-90);
 let hoopB=lathe([[rr-5.1,0],[rr+5.6,0],[rr+6.2,.6],[rr+6.2,7],[rr+4.2,9],[rr-3.7,9],[rr-5.1,7.6]]);for(const a of ang)hoopB=hoopB.subtract(slot(a));
 hoopB=hoopB.subtract(box(0,rr,-1,14,40,6.5));base=base.subtract(box(0,rb-4,5,14,30,30));     // cord way out at the back
 let hoopM=lathe([[rr+.2,0],[rr+4,0],[rr+4.6,.6],[rr+4.6,2.4],[rr+4,3],[rr+.2,3]]);for(const a of ang)hoopM=hoopM.subtract(rot(box(rr,0,-1,th+.3,th+.3,9),a-90));
 // cap prints upside down; slots open upward on the plate
 let cap=lathe([[0,0],[12.5,0],[16,3.5],[16,10],[0,10]]).subtract(lathe([[7.3,5.5],[13.3,5.5],[13.3,20],[7.3,20]]));cap=cap.subtract(box(0,0,-1,10.4,th+2*fit,5.2));   // one groove holds all the bar ends
 const loop=slab(circ(13,0,16).add(poly([[-5,-3.9],[5,-3.9],[5,6],[-5,6]])),th,.8).subtract(ex(circ(8.6,0,16),20,-5));
 const flip=m=>m.rotate([180,0,0]);const up=(m,y)=>m.rotate([90,0,0]).translate(0,-y,0);const zr=zt+12.1;
 return{k,s,T,rc,rb,N,liftOff:['rib','hoopB','hoopM','cap','loop'],bridges:{base:1,cap:1,hoopB:1},parts:{base,fback,fgold,pup,wback,wtop,crestB,crestF,rib,hoopB,hoopM,cap,loop},speakerZ:T,
  asm:[['base',base,1],['fback',up(fback,st).translate(0,0,yb),3],['fgold',up(fgold,st).translate(0,0,yb),2],['pup',up(pup,st).translate(0,0,yb),3],...wa.flatMap((a,j)=>[['wback'+j,rot(up(wback,st).translate(0,0,wy),a),1],['wtop'+j,rot(up(wtop,st).translate(0,0,wy),a),2]]),
   ['crestB',crestB.rotate([90,0,0]).translate(0,st+th,yb),1],['crestF',crestF.translate(0,0,0).rotate([90,0,0]).translate(0,st+th,yb).intersect(Manifold.cube([200,200,400]).translate(-100,0,T+s.H-2)),2],
   ['hoopB',hoopB.translate(0,0,6),2],['hoopM',hoopM.translate(0,0,mid-1.5),2],...ang.map((a,j)=>['rib'+j,stand(rib,a),2]),['cap',flip(cap).translate(0,0,zr),1],['loop',up(loop,-th/2).translate(0,0,zr),2]]};}
