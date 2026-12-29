import{SP,ball}from'./kit.mjs';
export function check(o,extra=[]){let bad=0;const say=(...a)=>{bad++;console.log('  !!',...a);};
 for(const[n,m]of Object.entries(o.parts)){const ok=o.bridges?.[n]||[];const b=m.boundingBox(),p=m.decompose().filter(x=>x.volume()>.01).length;console.log('  ',n,m.status(),b.max.map((v,i)=>(v-b.min[i]).toFixed(1)).join(' x '),'z0',b.min[2].toFixed(2),(m.volume()/1000).toFixed(1)+'cc','pieces',p);
  if(n==='ltr')continue;let prev=null;const h=.2;for(let z=b.min[2]+h/2;z<b.max[2];z+=h){const c=m.slice(z);if(prev){const g=prev.offset(.02,'Miter');c.decompose().forEach(q=>{if(q.intersect(g).area()<.01)q.area()>.06&&say(n,'starts in air at z',z.toFixed(1),q.area().toFixed(1));});
    c.subtract(prev.offset(.45,'Round',2,16)).decompose().filter(q=>q.area()>2).forEach(q=>{const w=q.bounds();if(Math.min(w.max[0]-w.min[0],w.max[1]-w.min[1])<=17.5&&o.bridges?.[n])return;say(n,'steep overhang z',z.toFixed(1),q.area().toFixed(1));});}prev=c;}}
 const A=o.asm;for(let i=0;i<A.length;i++)for(let j=i+1;j<A.length;j++){const v=A[i][1].intersect(A[j][1]).volume();if(v>.3)say('overlap',A[i][0],A[j][0],v.toFixed(2));}
 const sp=ball(o.s,o.speakerZ);for(const[n,m]of A){const v=sp.intersect(m).volume();if(v>.05)say('speaker hits',n,v.toFixed(2));}
 // lift the speaker straight out
 for(const d of[5,15,30,50,80])for(const[n,m]of A){if(o.liftOff?.some(q=>n.startsWith(q)))continue;const v=ball(o.s,o.speakerZ+d).intersect(m).volume();if(v>.05)say('lifting out hits',n,d,v.toFixed(2));}
 console.log(bad?'  problems '+bad:'  all clear');return bad;}
