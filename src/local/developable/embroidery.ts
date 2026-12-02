import { unfoldLoft, type Loft } from './loft';
import type { Point } from './geometry';

/** A circular embroidery guide entirely inside a developed surface triangle.
 * Its vertices use the same triangle transform for the flat pattern and view. */
export function embroideryOnLoft(loft: Loft, sector: number, triangle: number, size: number, style: 'circle'|'arc' = 'circle', anchor?: [number,number]) {
  const surface = unfoldLoft(loft,sector);
  const ids = surface.triangles.slice(triangle*3,triangle*3+3);
  if (ids.length !== 3) throw Error('Choose a triangle on the selected body panel for embroidery.');
  const flat = ids.map(id=>surface.flat[id]);
  const weights = anchor ? [1-anchor[0]-anchor[1],...anchor] : [1/3,1/3,1/3];
  if (weights.some(w=>w<0)) throw Error('Place the embroidery inside the selected panel triangle.');
  const center = {x:flat.reduce((s,p,i)=>s+p.x*weights[i],0),y:flat.reduce((s,p,i)=>s+p.y*weights[i],0)};
  const edgeDistance = (a:Point,b:Point) => Math.abs((b.x-a.x)*(a.y-center.y)-(a.x-center.x)*(b.y-a.y))/Math.hypot(b.x-a.x,b.y-a.y);
  const radius = Math.min(...flat.map((p,i)=>edgeDistance(p,flat[(i+1)%3])))*size;
  if (radius < 1.5) throw Error('This panel is too narrow for the requested embroidery.');
  const ox = Math.min(...surface.flat.map(p=>p.x));
  const oy = Math.min(...surface.flat.map(p=>p.y));
  const points = Array.from({length:25},(_,i)=>{
    const position = i/12-1;
    return style === 'circle' ? {
      x:center.x-ox+radius*Math.cos(i*Math.PI/12),
      y:center.y-oy+radius*Math.sin(i*Math.PI/12),
    } : {
      x:center.x-ox+radius*position,
      y:center.y-oy-radius*.5*(1-position*position),
    };
  });
  return {points,flat,ids,vertices:ids.map(id=>surface.vertices[id]),ox,oy};
}
