/* Echo Dot covers for the shop's live 3D preview: node make-ypb.mjs <out dir>.
   One .ypb per cover and speaker (format: yeffoprint/assets/models/cases/README.md). Color 1, 2, 3 of the print file
   are the roles Cover1, Cover2, Cover3; the speaker is Speaker, Button and Glow. */
import fs from'fs';import{Manifold,CrossSection,ball,box,un,SP}from'./kit.mjs';
import{crystal}from'./crystal.mjs';import{butler}from'./butler.mjs';import{polly}from'./polly.mjs';
const out=process.argv[2];
function speaker(k,z){const s=SP[k],R=s.R,b=ball(s,z);
 if(k==='dot'){const lo=z+5.2,hi=z+9.3,band=b.trimByPlane([0,0,1],lo).trimByPlane([0,0,-1],-hi),rest=b.trimByPlane([0,0,1],hi).add(b.trimByPlane([0,0,-1],-lo));
  const btn=un([[0,1],[1,0],[0,-1],[-1,0]].map(([x,y])=>Manifold.cylinder(1.4,4.2,4.2,40).rotate([-y*14.5,x*14.5,0]).translate(x*12.5,y*12.5,z+s.cz+Math.sqrt(R*R-12.5**2)-.6)));
  return{Speaker:rest.scale([.999,.999,1]),Glow:band,Button:btn};}
 // Dot Max: flat round panel on the upper front with the light around it
 const t=40,rd=34,d=Math.sqrt(R*R-rd*rd),T=t*Math.PI/180,n=[0,-Math.cos(T),Math.sin(T)],c=z+s.cz,off=n[2]*c+d;
 const cut=b.trimByPlane(n.map(v=>-v),-off),at=(m,g)=>m.rotate([90-t,0,0]).translate(n[0]*(d+g),n[1]*(d+g),c+n[2]*(d+g));
 const ring=Manifold.cylinder(1.6,rd-.4,rd-.4,120).subtract(Manifold.cylinder(9,rd-3,rd-3,120).translate(0,0,-1));
 const icons=Manifold.cylinder(.8,6.4,6.4,48).subtract(Manifold.cylinder(9,5.8,5.8,48).translate(0,0,-1)).add(box(-19,0,0,5,.8,.8)).add(box(19,0,0,5,.8,.8)).add(box(19,0,0,.8,5,.8));
 return{Speaker:cut,Glow:at(ring,-.8),Button:at(icons,-.2)};}
function part(m,cx,cy){m=m.simplify(.07);const g=m.getMesh(),N=g.numProp,V=g.vertProperties,T=g.triVerts,nt=T.length/3,P=i=>[V[i*N]-cx,V[i*N+2],-(V[i*N+1]-cy)];
 const fn=[],inc={};const key=i=>P(i).map(v=>Math.round(v*100)).join();
 for(let i=0;i<nt;i++){const[a,b,c]=[0,1,2].map(j=>P(T[i*3+j])),u=b.map((v,q)=>v-a[q]),w=c.map((v,q)=>v-a[q]),n=[u[1]*w[2]-u[2]*w[1],u[2]*w[0]-u[0]*w[2],u[0]*w[1]-u[1]*w[0]];fn.push(n);for(let j=0;j<3;j++)(inc[key(T[i*3+j])]??=[]).push(i);}
 const un1=n=>{const l=Math.hypot(...n)||1;return n.map(v=>v/l);},un_=fn.map(un1),map=new Map,pos=[],nrm=[],idx=[];
 for(let i=0;i<nt;i++)for(let j=0;j<3;j++){const p=P(T[i*3+j]).map(v=>Math.round(v*100)),s=[0,0,0];for(const f of inc[p.join()])if(un_[f][0]*un_[i][0]+un_[f][1]*un_[i][1]+un_[f][2]*un_[i][2]>.82)for(let q=0;q<3;q++)s[q]+=fn[f][q];const n=un1(s).map(v=>Math.round(v*127)),k=p.join()+'|'+n.join();let q=map.get(k);if(q===undefined){q=pos.length/3;map.set(k,q);pos.push(...p);nrm.push(...n);}idx.push(q);}
 return{pos,nrm,idx};}
const F={crystal,butler,polly},K={crystal:'crystal-ball',butler:'butler',polly:'polly'};
for(const kind in F)for(const k of['dot','max']){const o=F[kind](k),roles={};for(const[,m,c]of o.asm)(roles['Cover'+c]??=[]).push(m);for(const r in roles)roles[r]=un(roles[r]);
 Object.assign(roles,speaker(k,o.speakerZ));const cov=['Cover1','Cover2','Cover3'].filter(r=>roles[r]).map(r=>roles[r].boundingBox()),mn=q=>Math.min(...cov.map(b=>b.min[q])),mx=q=>Math.max(...cov.map(b=>b.max[q])),cx=(mn(0)+mx(0))/2,cy=(mn(1)+mx(1))/2;
 const parts=[],bufs=[];let at=0;const put=b=>{const p=at;bufs.push(b);at+=b.length;const pad=(4-at%4)%4;if(pad){bufs.push(Buffer.alloc(pad));at+=pad;}return p;};
 for(const r in roles){const q=part(roles[r],cx,cy),v=q.pos.length/3,u32=v>65535;parts.push({role:r,verts:v,count:q.idx.length,u32,pos:put(Buffer.from(Int16Array.from(q.pos).buffer)),nrm:put(Buffer.from(Int8Array.from(q.nrm).buffer)),idx:put(Buffer.from((u32?Uint32Array:Uint16Array).from(q.idx).buffer))});}
 let h=JSON.stringify({parts,hinge:[0,0,0],scale:.01});while((8+h.length)%4)h+=' ';const H=Buffer.alloc(8);H.write('YPB1');H.writeUInt32LE(h.length,4);const file=`${out}/cover-${K[kind]}-${k}.ypb`;fs.writeFileSync(file,Buffer.concat([H,Buffer.from(h),...bufs]));
 const all=un(['Cover1','Cover2','Cover3'].filter(r=>roles[r]).map(r=>roles[r])).boundingBox();console.log(file,fs.statSync(file).size,all.max.map((v,i)=>(v-all.min[i]).toFixed(0)).join('x'),parts.map(p=>p.role+':'+p.count/3).join(' '));}
