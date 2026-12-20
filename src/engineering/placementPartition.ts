import type {Point2D as Point} from '../types/pattern';
import type {SewnPanel} from './placementClosed';

const dist=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.y-b.y);

// The outer cut is one sheet. Several independently drafted cuts may
// form the second ply. Recover their common paper coordinates strictly
// from corresponding stitch particles, never from matching bounding boxes.
export function partitionSheet(front:SewnPanel,parts:SewnPanel[]){
  const rim=front.outline.slice(0,-1);
  const placed=new Map(rim.map(i=>[front.particles[i],front.paper[i]]));
  if(placed.size!==rim.length)return;
  const pending=new Set(parts);
  while(pending.size){
    let progress=false;
    for(const part of pending){
      const linked=part.outline.filter(i=>placed.has(part.particles[i]));
      if(linked.length<2)continue;
      const i=linked[0],u=part.paper[i],a=placed.get(part.particles[i])!;
      const j=linked.reduce((best,k)=>dist(u,part.paper[k])>dist(u,part.paper[best])?k:best);
      const v=part.paper[j],b=placed.get(part.particles[j])!;
      const length=dist(u,v);
      if(length<.1||Math.abs(length-dist(a,b))>.001)return;
      const dx=v.x-u.x,dy=v.y-u.y;
      const cos=((b.x-a.x)*dx+(b.y-a.y)*dy)/(length*dist(a,b));
      const sin=((b.y-a.y)*dx-(b.x-a.x)*dy)/(length*dist(a,b));
      for(const [k,id] of part.particles.entries()){
        const p=part.paper[k];
        const q={x:a.x+cos*(p.x-u.x)-sin*(p.y-u.y),y:a.y+sin*(p.x-u.x)+cos*(p.y-u.y)};
        const old=placed.get(id);
        if(old&&dist(old,q)>.001)return;
        placed.set(id,old??q);
      }
      pending.delete(part);
      progress=true;
    }
    if(!progress)return;
  }

  // Cancel opposite half-edges of internal joins. Every remaining
  // interval must follow the real face perimeter exactly once. The two
  // sides of an unsewn slit keep independent particles at the hem.
  const half=new Map<string,[number,number]>();
  const ids=new Map<number,number>(),paper:Point[]=[];
  for(const part of parts){
    for(const id of part.particles)if(!ids.has(id)){
      ids.set(id,paper.length);
      paper.push(placed.get(id)!);
    }
    for(const [k,i] of part.outline.slice(0,-1).entries()){
      const a=part.particles[i],b=part.particles[part.outline[k+1]];
      if(half.has(a+':'+b))return;
      if(!half.delete(b+':'+a))half.set(a+':'+b,[a,b]);
    }
  }
  const edges=new Map(half.values());
  if(edges.size!==half.size)return;
  if(edges.size!==rim.length||paper.length>6500)return;
  const first=rim.find(i=>edges.has(front.particles[i]));
  if(first===undefined)return;
  const order:number[]=[],free=new Set(front.free);
  let sewn=0,length=0;
  let cur=front.particles[first];
  for(let k=0;k<rim.length;k++){
    const i=rim[(first+k)%rim.length],j=rim[(first+k+1)%rim.length];
    const next=edges.get(cur);
    if(next===undefined||dist(placed.get(cur)!,front.paper[i])>.001)return;
    const mm=dist(front.paper[i],front.paper[j]);
    length+=mm;
    if(!free.has(i)){
      if(front.particles[i]!==cur||front.particles[j]!==next)return;
      sewn+=mm;
    }
    order[i]=ids.get(cur)!;
    edges.delete(cur);cur=next;
  }
  const area=parts.reduce((s,p)=>s+p.area,0);
  if(edges.size||cur!==front.particles[first]||sewn<length*.65||Math.abs(front.area-area)>.01)return;
  // Reuse the exact common tessellation on the host. This keeps a split
  // lining seam from cutting across a draped triangle of the outer face.
  const face:SewnPanel={...front,paper,outline:[...order,order[0]],particles:paper.map((_,i)=>i),
    free:front.free.map(i=>order[i]),triangles:parts.flatMap(p=>p.triangles.map(i=>ids.get(p.particles[i])!))};
  return {face,parts:parts.map(p=>({...p,particles:p.particles.map(i=>paper.length+ids.get(i)!)}))};
}
