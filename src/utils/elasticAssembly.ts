import {Vector3} from 'three';
import {blocks} from '../ai/garmentPlan';
import type {UniversalPatternBundle} from '../types/pattern';
import type {Row} from '../local/developable/panelStrip';
import {curvedClothRing} from './bridalAssembly';

type BandPart={id:string;edge:Row;inside:Row};
type Fit=(raw:Vector3,across:number)=>Vector3;
const cache=new WeakMap<UniversalPatternBundle,Map<string,Fit>>();
const same=(a:number[],b:number[])=>a.every((value,i)=>Math.abs(value-b[i])<1e-5);

/** The elastic loop follows its fitted perimeter. The cloth casing retains the
 * length of its cut edge by gathering around that loop. This models a relaxed
 * pose for the stated wearer, without a force or material simulation. */
function registerBand(parts:BandPart[],target:number,fadeDepth:number,out:Map<string,Fit>){
  if(!parts.length)return;
  const ring=parts.map((part,i)=>{
    const next=parts[(i+1)%parts.length];
    const forward=next.edge.some(p=>same(p,part.edge[1]));
    return {part,forward,start:new Vector3(...part.edge[forward?0:1]),end:new Vector3(...part.edge[forward?1:0])};
  });
  if(!ring.every((e,i)=>e.end.distanceTo(ring[(i+1)%ring.length].start)<.001))return;
  const lengths=ring.map(e=>e.start.distanceTo(e.end));
  const cut=lengths.reduce((a,b)=>a+b,0);
  if(target>=cut || target<=0)return;
  const center=ring.reduce((p,e)=>p.add(e.start),new Vector3()).divideScalar(ring.length);
  const direction=parts.flatMap(p=>p.inside).reduce((a,p)=>a.add(new Vector3(...p)),new Vector3())
    .divideScalar(parts.length*2).sub(center).normalize();
  const ratio=target/cut;
  ring.forEach(({part,start,end,forward},i)=>{
    // Whole waves return to the elastic at every panel join. Solve each
    // casing segment independently, including narrow front and underarm strips.
    const cycles=Math.max(1,Math.round(lengths[i]/42));
    const sampleCount=cycles*64;
    const radial=(anchor:Vector3)=>{
      const ray=anchor.clone().sub(center);
      return ray.addScaledVector(direction,-ray.dot(direction));
    };
    const sample=(t:number)=>{
      const anchor=start.clone().lerp(end,t),ray=radial(anchor);
      const midpoint=anchor.clone().addScaledVector(ray,ratio-1);
      const wave=ray.normalize().multiplyScalar(Math.sin(2*Math.PI*cycles*t));
      return {midpoint,wave};
    };
    const samples=Array.from({length:sampleCount+1},(_,k)=>sample(k/sampleCount));
    const perimeter=(amplitude:number)=>{
      let length=0,previous=samples[0].midpoint;
      for(let k=1;k<samples.length;k++){
        const {midpoint,wave}=samples[k];
        const next=midpoint.clone().addScaledVector(wave,amplitude);
        length+=next.distanceTo(previous);previous=next;
      }
      return length;
    };
    let low=0,high=lengths[i]/cycles;
    if(perimeter(high)<lengths[i])return;
    for(let k=0;k<26;k++){
      const mid=(low+high)/2;
      if(perimeter(mid)<lengths[i])low=mid;else high=mid;
    }
    const amplitude=(low+high)/2;
    out.set(part.id,(raw,u)=>{
      const fraction=forward?u:1-u;
      const anchor=start.clone().lerp(end,fraction);
      const depth=raw.distanceTo(anchor);
      if(depth>=fadeDepth)return raw.clone();
      const t=depth/fadeDepth,amount=1-t*t*(3-2*t);
      const {midpoint,wave}=sample(fraction);
      const displacement=midpoint.addScaledVector(wave,amplitude).sub(anchor);
      return raw.clone().addScaledVector(displacement,amount);
    });
  });
}

export function relaxedCasing(pattern:UniversalPatternBundle,pieceKey:string):Fit|undefined{
  const cached=cache.get(pattern);
  if(cached)return cached.get(pieceKey);
  const out=new Map<string,Fit>();
  const design=pattern.draftSpec?.componentDesign,saved=pattern.draftSpec?.cloudDesign;
  const plan=saved?.proposal.shape;
  if(design && plan?.kind==='garment' && plan.style==='bomber'){
    const wearer=saved?.garmentMeasurements??blocks[plan.block];
    const body:BandPart[]=[],right:BandPart[]=[],left:BandPart[]=[];
    for(const p of design.panels){
      const form=p.form;
      if(form.kind!=='developed-strip')continue;
      const finish=design.finishes.find(f=>f.edge.panel===p.id&&f.treatment==='hem');
      if(!finish)continue;
      const base=finish.edge.edge==='base';
      if(!base&&finish.edge.edge!=='crown')continue;
      const end=base?0:form.rows.length-1,insideRow=base?1:end-1;
      const part={id:p.id,edge:form.rows[end],inside:form.rows[insideRow]};
      if(/^shell\d+$/.test(p.id))body.push(part);
      else if(/^arm1s\d+$/.test(p.id))right.push(part);
      else if(/^arm2s\d+$/.test(p.id))left.push(part);
    }
    registerBand(body,wearer.waist,135,out);
    registerBand(right,wearer.wrist,100,out);
    registerBand(left,wearer.wrist,100,out);
  }
  cache.set(pattern,out);
  return out.get(pieceKey);
}

type BodyPose=(raw:Vector3,u:number,level:number)=>Vector3;
const blousons=new WeakMap<UniversalPatternBundle,Map<string,BodyPose>>();

/** Support the upper shell at its armholes and the lower shell in its elastic.
 * Chest and waist fullness occupies smooth arcs measured from the actual body
 * panels. The zipper side stays smooth while softer folds form at the flanks. */
export function blousonBody(pattern:UniversalPatternBundle,key:string) {
  let values=blousons.get(pattern);if(values)return values.get(key);
  values=new Map();blousons.set(pattern,values);
  const spec=pattern.draftSpec,shape=spec?.cloudDesign?.proposal.shape,design=spec?.componentDesign;
  if(shape?.kind!=='garment'||shape.style!=='bomber'||!design)return;
  const wearer=spec?.cloudDesign?.garmentMeasurements??blocks[shape.block];
  const panels=design.panels.flatMap(p=>/^shell\d+$/.test(p.id)&&p.form.kind==='developed-strip'&&p.form.rows.length===4?[{id:p.id,rows:p.form.rows}]:[]);
  const ratio1=Math.min(.09,.36*shape.waistEaseMm/wearer.waist),ratio2=Math.min(.055,.24*shape.bustEaseMm/wearer.bust);
  const rings=[undefined,curvedClothRing(panels,1,ratio1),curvedClothRing(panels,2,ratio2)];
  panels.forEach((p,i)=>values!.set(p.id,(raw,u,level)=>{
    const lo=Math.floor(level),t=level-lo,result=raw.clone();
    if(rings[lo])result.addScaledVector(rings[lo]![i](u),1-t);
    if(t&&rings[lo+1])result.addScaledVector(rings[lo+1]![i](u),t);
    return result;
  }));
  return values.get(key);
}
