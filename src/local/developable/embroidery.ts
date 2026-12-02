import { unfoldLoft, type Loft } from './loft';
import type { Point } from './geometry';

/** A guide on one developed fabric panel. A measured outline may span the
 * internal triangulation, while keeping clearance from the actual sew lines. */
export function embroideryOnLoft(loft: Loft, sector: number, triangle: number, size: number, style: 'circle'|'arc' = 'circle', anchor?: [number,number], widthMm?: number) {
  const surface = unfoldLoft(loft,sector);
  const ids = surface.triangles.slice(triangle*3,triangle*3+3);
  if (ids.length !== 3) throw Error('Choose a triangle on the selected body panel for embroidery.');
  const flat = ids.map(id=>surface.flat[id]);
  const weights = anchor ? [1-anchor[0]-anchor[1],...anchor] : [1/3,1/3,1/3];
  if (weights.some(w=>w<0)) throw Error('Place the embroidery inside the selected panel triangle.');
  const center = {x:flat.reduce((s,p,i)=>s+p.x*weights[i],0),y:flat.reduce((s,p,i)=>s+p.y*weights[i],0)};
  const edgeDistance = (a:Point,b:Point) => Math.abs((b.x-a.x)*(a.y-center.y)-(a.x-center.x)*(b.y-a.y))/Math.hypot(b.x-a.x,b.y-a.y);
  let radius = Math.min(...flat.map((p,i)=>edgeDistance(p,flat[(i+1)%3])))*size;
  if (widthMm !== undefined) {
    const boundary = surface.geometry.edges.map(edge=>edge.to);
    const clearance = Math.min(...boundary.map((a,i)=>{
      const b = boundary[(i+1)%boundary.length];
      const dx = b.x-a.x, dy = b.y-a.y;
      const fraction = Math.max(0,Math.min(1,((center.x-a.x)*dx+(center.y-a.y)*dy)/(dx*dx+dy*dy)));
      return Math.hypot(center.x-a.x-fraction*dx,center.y-a.y-fraction*dy);
    }));
    radius = widthMm/2;
    if (!Number.isFinite(radius) || radius+2>clearance)
      throw Error('The '+widthMm+' mm embroidery needs 2 mm inside the stitch boundary. At this placement it can be up to '+Math.max(0,Math.floor(2*(clearance-2)))+' mm wide.');
  }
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
  // Return the physical face under each plotted point. The same weights
  // place stitches on the flat, faceted or stuffed version of this panel.
  function locate(p: Point) {
    const x=p.x+ox,y=p.y+oy;
    for (let i=0;i<surface.triangles.length;i+=3) {
      const indices=surface.triangles.slice(i,i+3);
      const [a,b,c]=indices.map(id=>surface.flat[id]);
      const det=(b.y-c.y)*(a.x-c.x)+(c.x-b.x)*(a.y-c.y);
      const u=((b.y-c.y)*(x-c.x)+(c.x-b.x)*(y-c.y))/det;
      const v=((c.y-a.y)*(x-c.x)+(a.x-c.x)*(y-c.y))/det;
      const weights=[u,v,1-u-v];
      if (weights.every(weight=>weight>=-1e-7)) return {ids:indices,weights,vertices:indices.map(id=>surface.vertices[id])};
    }
    throw Error('An embroidery stitch falls outside the fabric panel.');
  }
  return {points,flat,ids,vertices:ids.map(id=>surface.vertices[id]),ox,oy,locate,widthMm:radius*2};
}
