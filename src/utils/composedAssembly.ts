import * as THREE from 'three';
import type { PatternPiece, UniversalPatternBundle } from '../types/pattern';
import type { Design } from '../local/developable/design';
import { appendageAnchor, appendageStation, flankStations, type Appendage } from '../local/developable/appendage';
import { type Loft } from '../local/developable/loft';
import { loftSurfaces } from '../local/developable/loftAssembly';
import type { FabricPose } from './sewnForms';

const assemblies = new WeakMap<UniversalPatternBundle, ReturnType<typeof readShell>>();
function readShell(pattern: UniversalPatternBundle) {
  const design = pattern.draftSpec?.componentDesign;
  const target = design?.lofts?.[0];
  if (!target || design?.lofts?.length !== 1 || !pattern.validation.passed ||
    (!pattern.draftSpec?.cloudDesign && !design.panels.some(p=>p.form.kind==='swept-appendage'))) return;
  const sides: Design['panels'] = [];
  const caps: Partial<Record<'top'|'bottom',string>> = {};
  for (const panel of design.panels) {
    if (panel.form.kind==='loft-sheet' && panel.form.target===target.id) sides[panel.form.sector]=panel;
    if (panel.form.kind==='loft-cap' && panel.form.target===target.id) caps[panel.form.end]=panel.id;
  }
  if (sides.filter(Boolean).length !== target.sides || !caps.top || !caps.bottom) return;
  return {design,target,faces:loftSurfaces({target,sides,caps,filled:true})};
}

function buffer(points: THREE.Vector3[], faces: number[]) {
  const shape=new THREE.BufferGeometry();
  shape.setAttribute('position',new THREE.Float32BufferAttribute(points.flatMap(point=>point.toArray()),3));
  shape.setIndex(faces);
  shape.computeVertexNormals();
  return shape;
}

function limb(form: Appendage, target: Loft, sector: number, under: boolean, unit: number, attachment: number, volumetric: boolean) {
  const anchor = appendageAnchor(target,sector,attachment);
  const across = new THREE.Vector3(...anchor.across), out = new THREE.Vector3(...anchor.outward);
  const middle = new THREE.Vector3(...anchor.origin);
  const points:THREE.Vector3[]=[], faces:number[]=[];
  const columns=8;
  const vector=(x:number,y:number,z:number)=>middle.clone().addScaledVector(out,x).addScaledVector(across,y).add(new THREE.Vector3(0,z,0)).multiplyScalar(unit);
  for(let i=0;i<=flankStations;i++){
    const t=i/flankStations;
    const section=appendageStation(form,t);
    const soften=Math.sin(t*Math.PI)**.65;
    for(let j=0;j<=columns;j++){
      const acrossBody=j/columns*2-1;
      if (volumetric && soften > .001) {
        // Each cloth half takes the same cross-section arc length as its flat
        // width. The two flanks share a seam and the root stays on its join.
        const angle = Math.PI/2 * soften;
        const r = section.halfWidth/angle;
        const span = r*Math.sin(angle*acrossBody);
        const puff = r*(Math.cos(angle*acrossBody)-Math.cos(angle));
        points.push(vector(section.center.x+span*section.normal.x, section.center.y+span*section.normal.y, under ? -puff : puff));
      } else {
        const local=section.point(acrossBody);
        const lift=section.halfWidth * soften * .23;
        const puff=section.halfWidth * soften * (1-acrossBody**2) * (under?-.22:.7);
        points.push(vector(local.x,local.y,lift+puff));
      }
    }
    if(i===0)continue;
    for(let j=0;j<columns;j++){
      const edge=(i-1)*(columns+1)+j, next=edge+columns+1;
      faces.push(edge,edge+1,next,edge+1,next+1,next);
    }
  }
  const tip=appendageStation(form,1);
  const tipIndex=points.length;
  const center=vector(tip.center.x,tip.center.y,0);
  points.push(center);
  const angle=form.curlDegrees * Math.PI / 180;
  for(let i=0;i<=12;i++){
    const theta=angle-Math.PI/2+i*Math.PI/12;
    points.push(vector(tip.center.x+tip.halfWidth*Math.cos(theta),tip.center.y+tip.halfWidth*Math.sin(theta),0));
    if(i)faces.push(tipIndex,tipIndex+i,tipIndex+i+1);
  }
  if(under)for(let i=0;i<faces.length;i+=3)[faces[i],faces[i+2]]=[faces[i+2],faces[i]];
  const edge=Array.from({length:flankStations+1},(_,i)=>points[i*(columns+1)]);
  edge.push(...points.slice(tipIndex+2),...Array.from({length:flankStations+1},(_,i)=>points[(flankStations-i)*(columns+1)+columns]),edge[0]);
  return {geometry:buffer(points,faces),edge,explode:out.multiplyScalar(.35).add(new THREE.Vector3(0,under?-.07:.07,0))};
}

function fittedCover(pattern:UniversalPatternBundle,piece:PatternPiece,unit:number) {
  const spec=pattern.draftSpec, design=spec?.componentDesign;
  if((spec?.intent?.kind!=='padded-cover' && spec?.cloudDesign?.proposal.shape.kind!=='enclosure') || !design || !pattern.validation.passed)return;
  const wall=design.panels.find(panel=>panel.form.kind==='band');
  if(wall?.form.kind!=='band')return;
  const profile=wall.form.profile;
  const face=pattern.pieces.find(panel=>panel.pieceKey===profile);
  if(!face?.geometry||!design.joins.some(join=>join.a.panel===face.pieceKey&&join.b.panel===wall.id))return;
  const base = piece.pieceKey === 'base' && design.joins.some(j=>j.a.panel===piece.pieceKey && j.b.panel===wall.id);
  if(!base&&piece.pieceKey!==wall.id&&piece.pieceKey!==face.pieceKey&&
      !design.joins.some(j=>j.overlay&&j.a.panel===piece.pieceKey&&j.b.panel===face.pieceKey))return;
  const depth=wall.form.depth*unit;
  const ring=face.verticesMm.map(p=>new THREE.Vector2((p.x-face.widthMm/2)*unit,(p.y-face.heightMm/2)*unit));
  const contour=(y:number)=>ring.map(p=>new THREE.Vector3(p.x,y,p.y));
  if(piece.pieceKey===wall.id){
    const lower=contour(0), upper=contour(depth);
    const n=ring.length;
    const triangles=ring.flatMap((_,i)=>[i,(i+1)%n,i+n,(i+1)%n,(i+1)%n+n,i+n]);
    return { geometry:buffer([...lower,...upper],triangles),edge:[...lower,lower[0],upper[0],...upper.slice(1),upper[0]],
      explode:new THREE.Vector3(0,-.22,0) };
  }
  const faceTop=piece.pieceKey===face.pieceKey;
  const points=contour(base ? 0 : depth-(faceTop?0:.8*unit));
  return {geometry:buffer(points,THREE.ShapeUtils.triangulateShape(ring,[]).flat()),edge:[...points,points[0]],
    explode:new THREE.Vector3(0,base ? -.34 : faceTop ? .34 : .12,0)};
}

function viewModel(model:ReturnType<typeof limb>) {
  const instances:FabricPose[]=[{position:new THREE.Vector3(0,.28,0),rotation:new THREE.Euler(),explode:model.explode}];
  return {geometry:model.geometry,seamLineGeometry:new THREE.BufferGeometry().setFromPoints(model.edge),
    instances,scale:new THREE.Vector3(1,1,1)};
}

/** Graph-registered roots sit on the same target section as their marked
 * openings. The curved shell surfaces show approximate loft from the cut skins. */
export function composedAssembly(pattern: UniversalPatternBundle, piece: PatternPiece, unit: number) {
  const cover=fittedCover(pattern,piece,unit);
  if(cover)return viewModel(cover);
  if(!assemblies.has(pattern))assemblies.set(pattern,readShell(pattern));
  const data=assemblies.get(pattern);
  if(!data)return;
  const {design,target,faces}=data;
  const face=faces.find(f=>f.key===piece.pieceKey);
  const selected=design.panels.find(p=>p.id===piece.pieceKey)?.form;
  let model:ReturnType<typeof limb>|undefined;
  if(face){
    const points=face.vertices.map(p=>new THREE.Vector3(...p).multiplyScalar(unit));
    const center=points.reduce((sum,p)=>sum.add(p),new THREE.Vector3()).divideScalar(points.length);
    model={geometry:buffer(points,face.indices),edge:face.outline.map(i=>points[i]),explode:center.normalize().multiplyScalar(.3)};
  } else if(selected?.kind==='swept-appendage') {
    const root=design.joins.find(j=>j.b.panel===piece.pieceKey&&j.b.edge==='root'&&j.a.window?.part==='opening');
    if(!root)return;
    const support=design.panels.find(p=>p.id===root.a.panel)?.form;
    const under=support?.kind==='loft-cap'&&support.end==='bottom';
    const sector=support?.kind==='loft-sheet'&&root.a.edge==='bottom'?support.sector:under?Number(root.a.edge.slice(6)):NaN;
    if(!Number.isInteger(sector)||sector<0||sector>=target.sides)return;
    const center = root.a.window!.center;
    model=limb(under?{...selected,curlDegrees:-selected.curlDegrees}:selected,target,sector,under,unit,
      under ? 1-center : center, Boolean(pattern.draftSpec?.cloudDesign));
  }
  return model ? viewModel(model) : undefined;
}
