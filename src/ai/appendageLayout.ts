import ClipperLib from 'clipper-lib';
import { appendageAnchor, appendageStation, developAppendage, flankStations, type Appendage } from '../local/developable/appendage';
import { sampleGeometry, type Point } from '../local/developable/geometry';
import type { Loft } from '../local/developable/loft';
import type { Proposal } from './protocol';

type Surface = Extract<Proposal['shape'],{kind:'surface'}>;
type Limb = Surface['limbs'][number];
type Path = {X:number;Y:number}[];
const coordinateScale = 1000;
const overlapToleranceMm2 = 10;

/** Project the sagittal bend onto the cutting table. At each swept station
 * both tube radii are bounded above by the flat quarter skin width. Enclose
 * the projections in a convex hull so a tip bending back toward the body can
 * never hide a possible collision from the planar overlap test. */
function uprightEnvelope(form:Appendage,bodyHeight:number,label:string) {
  const corners:Point[]=[];
  for(let i=0;i<=flankStations;i++) {
    const {center,normal,halfWidth}=appendageStation(form,i/flankStations);
    const last=i===flankStations;
    const extentX=last?halfWidth:Math.abs(normal.x)*halfWidth;
    const extentY=last?halfWidth:Math.abs(normal.y)*halfWidth;
    if(center.x-extentX<-.01)throw Error(label+' bends back through its body attachment. Reduce its elevation or width.');
    if(center.y+extentY>bodyHeight+.01)throw Error(label+' may rise above the specified finished height. Shorten the arm or reduce its elevation.');
    for(const x of [center.x-extentX,center.x+extentX])for(const y of [-halfWidth,halfWidth])corners.push({x,y});
  }
  const turn=(a:Point,b:Point,c:Point)=>(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
  const halfHull=(points:Point[])=>{
    const result:Point[]=[];
    for(const p of points) {
      while(result.length>1 && turn(result.at(-2)!,result.at(-1)!,p)<=0)result.pop();
      result.push(p);
    }
    return result.slice(0,-1);
  };
  corners.sort((a,b)=>a.x-b.x||a.y-b.y);
  return [...halfHull(corners),...halfHull(corners.reverse())];
}

/** Use the full unfilled stitch-line envelope as a conservative planar layout.
 * Stuffing contracts the transverse span; it gives no permission to pass through
 * another flat skin, change the cut width, or move an attachment. */
export function limbSizing(loft: Loft, limb: Limb, allowance: number) {
  const {bank}=appendageAnchor(loft,limb.sector,limb.center);
  const setback=Math.max(12,allowance+4);
  const maxRoot=Math.min(160,2*(Math.min(limb.center,1-limb.center)*bank-setback));
  const upright=limb.curlPlane==='upright';
  const safeRoot=Math.max(20,(upright?4:2)*allowance+10);
  if (maxRoot<safeRoot)
    throw Error(limb.name+' needs more stitching room next to its attachment. Its base edge is '+bank.toFixed(1)+
      ' mm; it needs at least '+((safeRoot+2*setback)/(2*Math.min(limb.center,1-limb.center))).toFixed(1)+
      ' mm. Widen the bottom cross-section or move the attachment toward the center.');
  const mouth = safeRoot+limb.root*(maxRoot-safeRoot);
  const safeTip=Math.max(8,2*allowance+(upright?6:2));
  const tip=safeTip+limb.tip*(Math.min(120,mouth-2)-safeTip);
  const profile={shoulderMm:limb.shoulderMm,curlAtTip:limb.curlAtTip,curlPlane:limb.curlPlane,
    straightLeadFraction:limb.straightLeadFraction};
  const form:Appendage={kind:'swept-appendage',reach:limb.reach,mouth,tipWidth:tip,curlDegrees:upright?Math.abs(limb.curl):limb.curl,...profile};
  return {maxRoot,safeRoot,safeTip,mouth,tip,profile,form};
}

export function limbFootprint(loft: Loft, limb: Limb, allowance: number) {
  const {across,outward,origin}=appendageAnchor(loft,limb.sector,limb.center);
  const {form,mouth,tip,profile}=limbSizing(loft,limb,allowance);
  const upright=limb.curlPlane==='upright';
  const {geometry}=developAppendage(form);
  const points=upright?uprightEnvelope(form,loft.stations.at(-1)!.height-loft.stations[0].height,limb.name):sampleGeometry(geometry).points;
  const outline=points.map(p=>({
    X:Math.round(coordinateScale*(origin[0]+p.x*outward[0]+p.y*across[0])),
    Y:Math.round(coordinateScale*(origin[2]+p.x*outward[2]+p.y*across[2])),
  }));
  return {outline,mouth,tip,profile};
}

export function footprintsOverlap(a:Path,b:Path) {
  const solver=new ClipperLib.Clipper();
  solver.AddPath(a,ClipperLib.PolyType.ptSubject,true);
  solver.AddPath(b,ClipperLib.PolyType.ptClip,true);
  const intersection:Path[]=[];
  const fill=ClipperLib.PolyFillType.pftNonZero;
  if (!solver.Execute(ClipperLib.ClipType.ctIntersection,intersection,fill,fill))
    throw Error('The appendage outlines could not be compared. Check the attachment and curve dimensions.');
  return intersection.some(path=>Math.abs(ClipperLib.Clipper.Area(path))>overlapToleranceMm2*coordinateScale**2);
}

/** Pick the least number of mirrored arms that clears every pair. Magnitudes,
 * taper, root slots, and centerline lengths remain exact. With at most twelve
 * roots, two choices per root bound the search; test each pair at most four times. */
export function packCurlDirections(loft:Loft,limbs:Limb[],allowance:number) {
  const options=limbs.map(limb=>[limb.curl,...(limb.curl===0 || limb.curlPlane==='upright'?[]:[-limb.curl])]
    .map(curl=>({curl,path:limbFootprint(loft,{...limb,curl},allowance).outline})));
  const conflicts=new Map<number,boolean>();
  function clashes(i:number,choice:number,j:number,other:number) {
    const key=4*(i*limbs.length+j)+2*choice+other;
    if(!conflicts.has(key))conflicts.set(key,footprintsOverlap(options[i][choice].path,options[j][other].path));
    return conflicts.get(key)!;
  }
  let bestCount=Infinity, bestDegrees=Infinity, best:number[]|undefined;
  const selected:number[]=[];
  function visit(index:number,count:number,degrees:number) {
    if(count>bestCount || (count===bestCount && degrees>=bestDegrees))return;
    if(index===limbs.length){
      bestCount=count;bestDegrees=degrees;best=selected.map((choice,i)=>options[i][choice].curl);
      return;
    }
    for(let choice=0;choice<options[index].length;choice++){
      if(selected.some((other,j)=>clashes(index,choice,j,other)))continue;
      selected.push(choice);
      visit(index+1,count+choice,degrees+choice*Math.abs(limbs[index].curl));
      selected.pop();
    }
  }
  visit(0,0,0);
  return best;
}
