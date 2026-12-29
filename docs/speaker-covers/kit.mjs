/* Echo Dot covers, shared parts. mm. Every part is modelled the way it prints: z up, plate at z = 0. Front is -y. */
import fs from'fs';import Module from'manifold-3d';
const wasm=await Module();wasm.setup();export const{Manifold,CrossSection}=wasm;
Manifold.setCircularSegments?.(180);wasm.setCircularSegments?.(180);
// R = ball radius, H = height. Dot 4/5: 100 x 100 x 89. Dot Max: 4.27 x 4.27 x 3.9 in.
export const SP={dot:{R:50,H:89,name:'Echo Dot (4th, 5th gen)'},max:{R:54.25,H:99,name:'Echo Dot Max'}};
for(const s of Object.values(SP))s.cz=s.H-s.R;
export const GAP=1;                                        // air between ball and anything around it
const TX=JSON.parse(fs.readFileSync(new URL('./text.json',import.meta.url)));
export const text=(t,h)=>{const g=TX[t],s=h/.71;return new CrossSection(g.c.map(c=>c.map(([x,y])=>[(x-g.w/2)*s,(y-.355)*s]).reverse()),'NonZero');};
export const textW=(t,h)=>TX[t].w*h/.71;
// outlines must run counter-clockwise or manifold drops them
const ar=p=>p.reduce((s,[x,y],i)=>{const[u,v]=p[(i+1)%p.length];return s+x*v-u*y;},0);
export const poly=p=>new CrossSection([ar(p)<0?[...p].reverse():p],'NonZero');
export const lathe=p=>{return Manifold.revolve(poly(p),180);};
export const box=(x,y,z,w,d,h)=>Manifold.cube([w,d,h],false).translate(x-w/2,y-d/2,z);
export const ball=(s,z=0,g=0)=>Manifold.sphere(s.R+g,180).translate(0,0,z+s.cz).trimByPlane([0,0,1],z);
export const rot=(m,a)=>m.rotate([0,0,a]);
export const un=a=>Manifold.union(a);
export const ex=(c,h,z=0)=>c.extrude(h).translate(0,0,z);
/* slab with 45 degree chamfers on both faces */
export const slab=(c,h,b)=>un([ex(c.offset(-b,'Miter'),.001),...[...Array(8)].map((_,i)=>ex(c.offset(-b+b*(i+1)/8,'Miter'),h-2*b*(i)/8,b*(i)/8))]);
