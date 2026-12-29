import{SP,GAP,Manifold,poly,lathe,box,rot,un,ex,slab}from'./kit.mjs';
export function butler(k){const s=SP[k],R=s.R,cz=s.cz,T=46,rt=R+3,rb=R+9,fit=.2,F=R-4;         // F = flat shirt front, distance from the middle
 const br=h=>Math.sqrt(R*R-(h-cz)**2);                                                        // ball radius at height h
 const wide=z=>1+.42*Math.pow(Math.max(0,(T-z)/T),.8);
 let bust=lathe([[0,0],[rb-1,0],[rb,1],[rb,14],[rb-1,22],[rb-2.6,30],[rt+1.6,38],[rt,43],[rt-1.6,T],[0,T]]).refineToLength(5).warp(v=>{v[0]*=wide(v[2]);});
 bust=bust.subtract(Manifold.cube([400,100,200]).translate(-200,-F-100,-1));
 // arm pocket on the side (customer's right)
 const xe=rb*wide(16)-1.5,at=16;bust=bust.subtract(box(xe-6,0,4-fit,24,at+2*fit,20+2*fit));
 // monocle cord slot
 const ma=44,mt=4,mr=R+1.6;const mslot=rot(box(5,-(mr+mt/2),24,8+2*fit,mt+2*fit,40),ma);bust=bust.subtract(mslot);const mcut=mslot.translate(0,0,-T);
 // shirt panel: white V, black lapels on top, prints lying flat
 const ph=T-4,shirt=poly([[-21,ph],[21,ph],[7,1],[5,0],[-5,0],[-7,1]]);
 const lap=q=>poly([[q*2,0],[q*5,0],[q*7,1],[q*21,ph],[q*23,ph-9],[q*17.5,ph-13.5],[q*20.5,ph-16],[q*9,0.2]].concat([[q*2,0]])); // notch lapel outline
 const lapel=q=>poly([[q*1,0],[q*8,0],[q*20.5,ph-15],[q*17,ph-12.5],[q*22.5,ph-8],[q*20,ph],[q*13,ph],[q*1,6]]);
 const lp=un([slab(lapel(1),1.8,.6),slab(lapel(-1),1.8,.6)]).translate(0,0,2.2);
 const studs=un([18,28].map(y=>slab(poly([...Array(32)].map((_,i)=>[2.2*Math.cos(i*Math.PI/16),y+2.2*Math.sin(i*Math.PI/16)])),1.8,.5).translate(0,0,2.2)));
 const panel=ex(shirt.add(lapel(1)).add(lapel(-1)),2.2);const trim=lp.add(studs.trimByPlane([0,0,1],0));
 const up=(m,y)=>m.rotate([90,0,0]).translate(0,y,0);                                         // flat piece stood up, back at y
 // collar: a white dish the ball drops into; gap at the back for the cord
 let collar=lathe([[br(0)+3,0],[rt-3,0],[rt+.4,6.4],[rt-.6,7.4],[rt-2.4,7.4],[br(5)+3,4.4],[br(1)+3,1.2]]);collar=collar.subtract(box(0,rt-6,-1,16,40,20)).subtract(box(0,-F-3.8-20,-1,200,40,20));
 // mustache on a black stem that hides behind the bow tie
 const st=GAP+.6+R,mh=cz-9,base=T-8;                                                          // stem runs from the tie up to the mustache
 const cat=(P,n=8)=>{const o=[];for(let i=0;i<P.length-1;i++)for(let t=0;t<n;t++){const u=t/n,p=[P[Math.max(0,i-1)],P[i],P[i+1],P[Math.min(P.length-1,i+2)]];o.push([0,1].map(q=>.5*(2*p[1][q]+(p[2][q]-p[0][q])*u+(2*p[0][q]-5*p[1][q]+4*p[2][q]-p[3][q])*u*u+(3*p[1][q]-p[0][q]-3*p[2][q]+p[3][q])*u**3)));}o.push(P[P.length-1]);return o;};
 const half=[...cat([[0,5],[5,7.4],[12,6.2],[20,2.6],[26,3],[30,7],[31.5,13]]),...cat([[33.4,12.4],[33,5],[28,-2.6],[20,-6.2],[11,-6.6],[4,-4.4],[0,-1.5]])];
 const mus=poly([...half,...half.slice(1,-1).map(([x,y])=>[-x,y]).reverse()]);const my=T+mh-base;
 collar=collar.subtract(mcut);const mback=ex(mus.offset(-1.2,'Round',2,16).translate([0,my]).add(poly([[-5,0],[5,0],[5,my],[-5,my]])),2),mfront=slab(mus,4.6,1.4).translate(0,my,2);
 // bow tie, channel in the back for the stem
 const bw=poly(cat([[0,5],[8,8],[18,12],[24,10],[25,0],[24,-10],[18,-12],[8,-8],[0,-5],[-8,-8],[-18,-12],[-24,-10],[-25,0],[-24,10],[-18,12],[-8,8],[0,5]],6).slice(0,-1));
 const knot=poly([[-6,-6.5],[6,-6.5],[6,6.5],[-6,6.5]]);const deep=(st+2)-(F+4);              // stem's front face measured from the lapels
 let tie=slab(bw,8,2.2).add(slab(knot,11,2)).subtract(box(0,2,-1,10+2*fit,20+2*fit,1+Math.max(0,deep)+.2));
 // monocle and its cord, one flat piece
 const mz=cz+13,c0=24.4;const ring=slab(poly([...Array(96)].map((_,i)=>[-6+13*Math.cos(i*Math.PI/48),13*Math.sin(i*Math.PI/48)])),mt,1).subtract(ex(poly([...Array(96)].map((_,i)=>[-6+9.6*Math.cos(i*Math.PI/48),9.6*Math.sin(i*Math.PI/48)])),20,-5));
 const zc=T+mz,P=cat([[4.8,zc-4],[10.5,zc-13],[11.5,zc-26],[7.5,zc-40],[5,40]]),L=[],Q=[];P.forEach((p,i)=>{const a=P[Math.max(0,i-1)],b=P[Math.min(P.length-1,i+1)],d=Math.hypot(b[0]-a[0],b[1]-a[1]),nx=-(b[1]-a[1])/d*1.9,ny=(b[0]-a[0])/d*1.9;L.push([p[0]+nx,p[1]+ny]);Q.push([p[0]-nx,p[1]-ny]);});
 const mono=un([ring.translate(0,zc,0),slab(poly([...L,...Q.reverse()]),mt,.8),slab(poly([[1,c0],[9,c0],[9,43],[1,43]]),mt,.6)]);
 // arm lies flat to print; its elbow rests on the table
 const aw=poly(cat([[0,4],[10,4],[22,0],[36,0],[46,5],[51,16],[52.5,30]],6).concat(cat([[37.5,30],[36,21],[30,17],[20,20],[10,24],[0,24]],6)));
 const arm=slab(aw.add(poly([[-11,4],[2,4],[2,24],[-11,24]])).add(poly([[41,29],[49,29],[49,37],[41,37]])),at,2.4);
 let hand=lathe([[0,0],[11.4,0],[12,.6],[12,5],[10.6,6.4],[10.6,7.4],[12.4,9.6],[12.4,13],[10,15],[0,15]]).subtract(box(0,0,-1,8+2*fit,at+2*fit,8.4)).add(box(0,0,14.5,8,8,2.4));
 hand=hand;
 const tr=34;let tray=lathe([[0,0],[tr-4,0],[tr+1,5],[tr+2.4,6.4],[tr+2.2,6.8],[tr+.4,6.6],[tr-4.4,2.6],[0,2.6]]).subtract(box(0,0,-1,8.4,8.4,3.2));
 const pp=m=>m.rotate([90,0,0]).translate(xe,at/2,0);bust=bust.subtract(box(xe+8,0,4-fit,28,at+2*fit,20+2*fit)).subtract(pp(arm).scale([1,1.03,1]));                                         // arm standing beside the bust
 const hx=xe+45,mstand=m=>rot(m.rotate([90,0,0]).translate(0,-mr,0),ma);
 return{k,s,T,rb,xe,bridges:{bust:1,tie:1,hand:1,tray:1},   /* pocket roofs up to 17 mm wide, bridged between two walls */
  parts:{bust,panel,trim,collar,mback,mfront,tie,mono,arm,hand,tray},speakerZ:T,
  asm:[['bust',bust,1],['panel',up(panel,-F).translate(0,0,2),2],['trim',up(trim,-F).translate(0,0,2),1],['collar',collar.translate(0,0,T),2],['mback',up(mback,-st).translate(0,0,base),1],['mfront',up(mfront,-st).translate(0,0,base),2],['tie',up(tie,-(F+4)).translate(0,0,T-2),3],['mono',mstand(mono),2],['arm',pp(arm),1],['hand',hand.translate(hx,0,30),2],['tray',tray.translate(hx,0,45),2]]};}
