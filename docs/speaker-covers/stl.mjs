import fs from'fs';export function stl(m,f){const g=m.getMesh(),N=g.numProp,n=g.triVerts.length/3,B=Buffer.alloc(84+n*50);B.writeUInt32LE(n,80);
 for(let i=0;i<n;i++)for(let j=0;j<3;j++)for(let k=0;k<3;k++)B.writeFloatLE(g.vertProperties[g.triVerts[i*3+j]*N+k],84+i*50+12+j*12+k*4);fs.writeFileSync(f,B);}
