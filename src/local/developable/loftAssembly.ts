import type { UniversalPatternBundle } from '../../types/pattern';
import { loftCap, unfoldLoft, type Point3 } from './loft';
import type { Design } from './design';

/** Match the target only when every sector is present and sewn along the
 * interfaces that produced the target. Arbitrary re-wiring stays schematic. */
export function supportedLoft(pattern: UniversalPatternBundle) {
  const design=pattern.draftSpec?.componentDesign;
  if (!pattern.validation.passed || design?.lofts?.length!==1 ||
      design.joins.some(j=>j.a.window || j.b.window || j.mode!=='match' || j.overlay || j.orientation!=='opposite')) return;
  const target=design.lofts[0];
  const sides: Design['panels']=[];
  const caps: Partial<Record<'top'|'bottom',string>>={};
  for (const panel of design.panels) {
    const form=panel.form;
    if (panel.quantity!==1 || panel.mirror || (form.kind!=='loft-sheet' && form.kind!=='loft-cap') || form.target!==target.id)
      return;
    if (form.kind==='loft-sheet') {
      if (sides[form.sector]) return;
      sides[form.sector]=panel;
    } else {
      if (caps[form.end]) return;
      caps[form.end]=panel.id;
    }
  }
  if (sides.filter(Boolean).length!==target.sides) return;
  const paired=(a:string,edgeA:string,b:string,edgeB:string)=>design.joins.some(j=>
    (j.a.panel===a && j.a.edge===edgeA && j.b.panel===b && j.b.edge===edgeB) ||
    (j.b.panel===a && j.b.edge===edgeA && j.a.panel===b && j.a.edge===edgeB));
  for (let i=0;i<target.sides;i++) {
    if (!paired(sides[i].id,'right',sides[(i+1)%target.sides].id,'left')) return;
    for (const end of ['bottom','top'] as const)
      if (caps[end] && !paired(sides[i].id,end,caps[end]!, 'sector'+i)) return;
  }
  if (design.joins.length!==target.sides*(1+Object.keys(caps).length)) return;
  return {target,sides,caps,filled:design.fill==='loose-fiber' && !!caps.top && !!caps.bottom};
}

interface Surface { key:string; vertices:Point3[]; indices:number[]; outline:number[] }

export function loftSurfaces(plan:NonNullable<ReturnType<typeof supportedLoft>>):Surface[] {
  const faces=plan.sides.map((side,i) => {
    const result=unfoldLoft(plan.target,i);
    const n=result.vertices.length;
    return {key:side.id,vertices:result.vertices,
      indices:result.triangles.flatMap((v,k,a)=>k%3===0?[v,a[k+2],a[k+1]]:[]),
      outline:[0,...Array.from({length:n/2},(_,j)=>2*j+1),...Array.from({length:n/2},(_,j)=>n-2-2*j)]};
  });
  for (const end of ['bottom','top'] as const) {
    const key=plan.caps[end];
    if (!key) continue;
    const {vertices}=loftCap(plan.target,end);
    const origin:Point3=[0,0,0];
    vertices.forEach(p=>p.forEach((v,j)=>origin[j]+=v/vertices.length));
    const count=vertices.length;
    // The cap's pattern winds counter to its sewn wall; this ordered
    // vertex list requires reversing triangle normals for exterior shading.
    const indices=vertices.flatMap((_,j)=>[count,(j+1)%count,j]);
    faces.push({key,vertices:[...vertices,origin],indices,outline:[...vertices.map((_,i)=>i),0]});
  }
  return faces;
}

export type StudyMaterial = 'supple'|'woven'|'firm';
export function loftMesh(plan:NonNullable<ReturnType<typeof supportedLoft>>, subdivisions=3) {
  const points:number[]=[], triangles:number[]=[];
  const table=new Map<string,number>();
  const add=(point:Point3)=>{
    const key=point.map(v=>Math.round(v*1e5)).join(',');
    let i=table.get(key);
    if (i===undefined) {
      i=points.length/3; table.set(key,i); points.push(...point.map(v=>v/1000));
    }
    return i;
  };
  for (const panel of loftSurfaces(plan))
    for (let i=0;i<panel.indices.length;i+=3) {
      const [a,b,c]=panel.indices.slice(i,i+3).map(j=>panel.vertices[j]);
      const rows:number[][]=[];
      for (let u=0;u<=subdivisions;u++){
        const row:number[]=[];
        for (let v=0;v<=subdivisions-u;v++)
          row.push(add(a.map((x,k)=>x+(u*(b[k]-x)+v*(c[k]-x))/subdivisions) as Point3));
        rows.push(row);
      }
      for (let u=0;u<subdivisions;u++)
        for (let v=0;v<subdivisions-u;v++) {
          triangles.push(rows[u][v],rows[u+1][v],rows[u][v+1]);
          if (v+1<rows[u+1].length)
            triangles.push(rows[u+1][v],rows[u+1][v+1],rows[u][v+1]);
        }
    }
  return {vertices:new Float32Array(points),triangles:new Uint32Array(triangles),filled:plan.filled};
}
