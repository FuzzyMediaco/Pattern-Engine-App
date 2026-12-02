import { z } from 'zod';
import { pt, type Edge, type Geometry } from './geometry';
import { third } from './loft';

const vertex = z.tuple([z.number().min(-3500).max(3500), z.number().min(-3500).max(3500), z.number().min(-3500).max(3500)]);
export const stripSchema = z.object({
  kind: z.literal('developed-strip'),
  groups: z.array(z.object({id:z.string().regex(/^[a-zA-Z][a-zA-Z0-9]*$/),start:z.number().int().nonnegative(),end:z.number().int().positive()}).strict()).max(12).optional(),
  rows: z.array(z.tuple([vertex, vertex])).min(2).max(24),
}).strict();
export type Strip = z.infer<typeof stripSchema>;
export type V3 = z.infer<typeof vertex>;
export type Row = [V3,V3];
export const distance3 = (a:V3,b:V3) => Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);

/** An open ribbon of triangles is intrinsically developable. Each flat triangle
 * is reconstructed from its three surface edge lengths, including the diagonal. */
export function developStrip(rows: Row[]) {
  const left = [pt(0,0)], right = [pt(distance3(...rows[0]),0)];
  const triangles: number[] = [];
  rows.slice(1).forEach(([c,d],i)=>{
    const [a,b] = rows[i];
    const l = third(left[i],right[i],distance3(a,c),distance3(b,c),1);
    left.push(l);
    right.push(third(right[i],l,distance3(b,d),distance3(c,d),-1));
    const j=i*2;
    triangles.push(j,j+1,j+2,j+1,j+3,j+2);
  });
  const flat = left.flatMap((point,i)=>[point,right[i]]);
  const last = 2*rows.length-1;
  const boundary = [
    {id:'base',a:0,b:1},
    ...rows.slice(1).map((_,i)=>({id:'right'+i,a:2*i+1,b:2*i+3})),
    {id:'crown',a:last,b:last-1},
    ...rows.slice(1).map((_,i)=>({id:'left'+(rows.length-2-i),a:last-1-2*i,b:last-3-2*i})),
  ];
  const edges: Edge[]=boundary.map(({id,b})=>({kind:'line',id,to:flat[b]}));
  const geometry: Geometry={version:1,start:flat[0],edges};
  return {geometry, flat, triangles, boundary};
}
