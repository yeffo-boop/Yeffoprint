import{crystal,gauge}from'./crystal.mjs';import{pack}from'./pack.mjs';const O='/tmp/out/';import fs from'fs';fs.mkdirSync(O,{recursive:true});const one=(n,m,c,x,y,o={})=>({name:n,parts:[[n,m,c]],x,y,...o});let S=[];
S.push(...pack([{name:'Fit rings',items:gauge().map(([k,g],i)=>one(k==='dot'?'Ring for Echo Dot':'Ring for Dot Max',g,2,i?190:70,128))}],O+'Echo-FIT-RINGS.3mf','Echo fit rings','./p1s-crystal.json'));
for(const k of['dot','max']){const o=crystal(k),p=o.parts,W=2*o.rb;
 S.push(...pack([{name:'1 Stand',items:[one('Stand',p.body,1,20+W/2,106-8),{name:'Sign',parts:[['Sign',p.plate,1],['Letters',p.ltr,2]],x:215,y:100,rz:90}]},
  {name:'2 Gold crown and claws',items:[one('Crown',p.cap,2,84,176),...[0,1,2,3].map(i=>one('Claw '+(i+1),p.claw,2,163+i*23,186,{brim:3}))]},{name:'3 Star ring',items:[one('Star ring',p.ring,2,128,128)]}],O+`Crystal-Ball-${k==='dot'?'Echo-Dot':'Echo-Dot-Max'}.3mf`,'Crystal Ball '+k,'./p1s-crystal.json'));}
fs.writeFileSync('/tmp/slices.json',JSON.stringify(S));
