import * as THREE from 'three';
import type { PatternPiece, UniversalPatternBundle } from '../types/pattern';
import type { Design } from '../local/developable/design';
import { appendageAnchor, appendageStation, flankStations, type Appendage } from '../local/developable/appendage';
import { unfoldLoft, type Loft } from '../local/developable/loft';
import { patchPocketPlacement } from '../local/developable/patchPocket';
import { stuffedLoftPoint } from '../local/developable/stuffedLoft';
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

function limb(form: Appendage, target: Loft, sector: number, under: boolean, unit: number, attachment: number) {
  const anchor = appendageAnchor(target,sector,attachment);
  const across = new THREE.Vector3(...anchor.across), out = new THREE.Vector3(...anchor.outward);
  const middle = new THREE.Vector3(...anchor.origin);
  const points:THREE.Vector3[]=[], faces:number[]=[];
  const columns=16;
  const vector=(x:number,y:number,z:number)=>middle.clone().addScaledVector(out,x).addScaledVector(across,y).add(new THREE.Vector3(0,z,0)).multiplyScalar(unit);
  const tipSlices = 8;
  const lastRow = flankStations+tipSlices;
  const texCoords: number[] = [];
  for(let row=0;row<=lastRow;row++){
    const t=Math.min(1,row/flankStations);
    const section=appendageStation(form,t);
    const tipAngle=(Math.max(0,row-flankStations)/tipSlices)*Math.PI/2;
    const halfWidth = section.halfWidth*Math.cos(tipAngle);
    const forward=section.halfWidth*Math.sin(tipAngle);
    const x=section.center.x+section.normal.y*forward;
    const y=section.center.y-section.normal.x*forward;
    // Cross-sections measure the actual skin from flank to flank. Both halves
    // curve through equal arcs; the root flattens against the marked bank and
    // the semicircular cut tip closes progressively into the stuffed nose.
    const angle = Math.PI/2*Math.min(1,t*form.reach/section.halfWidth);
    for(let j=0;j<=columns;j++){
      const acrossBody=j/columns*2-1;
      const radius=angle>1e-7 ? halfWidth/angle : 0;
      const span=angle>1e-7 ? radius*Math.sin(angle*acrossBody) : halfWidth*acrossBody;
      const puff=radius*(Math.cos(angle*acrossBody)-Math.cos(angle));
      const restingHeight=radius*(1-Math.cos(angle));
      points.push(vector(x+span*section.normal.x,y+span*section.normal.y,restingHeight+(under?-puff:puff)));
      texCoords.push((x+halfWidth*acrossBody*section.normal.x)/100,
        (y+halfWidth*acrossBody*section.normal.y)/100);
    }
    if(row===0)continue;
    for(let j=0;j<columns;j++){
      const edge=(row-1)*(columns+1)+j, next=edge+columns+1;
      faces.push(edge,edge+1,next,edge+1,next+1,next);
    }
  }
  if(under)for(let i=0;i<faces.length;i+=3)[faces[i],faces[i+2]]=[faces[i+2],faces[i]];
  const edge=Array.from({length:lastRow+1},(_,i)=>points[i*(columns+1)]);
  edge.push(...Array.from({length:lastRow+1},(_,i)=>points[(lastRow-i)*(columns+1)+columns]),edge[0]);
  const geometry=buffer(points,faces);
  geometry.setAttribute('uv',new THREE.Float32BufferAttribute(texCoords,2));
  return {geometry,edge,explode:out.multiplyScalar(.35).add(new THREE.Vector3(0,under?-.07:.07,0))};
}

/** Pose the four registered skins of a lifting tube. The neutral cut rail
 * follows the sagittal sweep, the short dorsal rail bends inwards and the
 * long ventral rail bends outwards. Each section preserves its fabric arc
 * length while it rounds from the flat root bank into a filled tube. */
function uprightLimb(form: Appendage, quarter: NonNullable<Appendage['quarter']>, target: Loft,
  sector: number, unit: number, attachment: number) {
  const anchor=appendageAnchor(target,sector,attachment);
  const out=new THREE.Vector3(...anchor.outward), across=new THREE.Vector3(...anchor.across);
  const origin=new THREE.Vector3(...anchor.origin);
  const right=quarter.endsWith('right'), dorsal=quarter.startsWith('dorsal');
  const side=right?1:-1, upper=dorsal?1:-1;
  const cutSign=right?-1:1;
  const points:THREE.Vector3[]=[], triangles:number[]=[],uv:number[]=[];
  const columns=8,tipSlices=8,stride=columns+1,last=flankStations+tipSlices;
  for(let row=0;row<=last;row++) {
    const t=Math.min(1,row/flankStations), section=appendageStation(form,t);
    const tipAngle=Math.max(0,row-flankStations)*Math.PI/(2*tipSlices);
    const width=section.halfWidth*Math.cos(tipAngle);
    const forward=section.halfWidth*Math.sin(tipAngle);
    const x=section.center.x+section.normal.y*forward, y=section.center.y-section.normal.x*forward;
    const angle=Math.PI/2*Math.min(1,t*form.reach/section.halfWidth);
    const radius=angle>1e-7?width/angle:0;
    const maxDepth=radius*(1-Math.cos(angle));
    const restingLift=Math.max(0,maxDepth*Math.abs(section.normal.y)-y);
    for(let col=0;col<=columns;col++) {
      const s=col/columns, phi=(1-s)*angle;
      const span=side*(angle>1e-7?radius*Math.sin(phi):width*(1-s));
      const depth=upper*radius*(Math.cos(phi)-Math.cos(angle));
      const point=origin.clone().addScaledVector(out,x+depth*section.normal.x).addScaledVector(across,span);
      point.y+=y+restingLift+depth*section.normal.y;
      points.push(point.multiplyScalar(unit));
      // Right-hand templates are physical mirror cuts of the left rail.
      uv.push((x+upper*width*s*section.normal.x)/100,cutSign*(y+upper*width*s*section.normal.y)/100);
      if(row>0 && col<columns) {
        const i=(row-1)*stride+col;
        triangles.push(i,i+1,i+stride,i+1,i+stride+1,i+stride);
      }
    }
  }
  if(right===dorsal)for(let i=0;i<triangles.length;i+=3) [triangles[i],triangles[i+2]]=[triangles[i+2],triangles[i]];
  const edge=Array.from({length:columns+1},(_,col)=>points[col]);
  for(let row=1;row<=last;row++)edge.push(points[row*stride+columns]);
  for(let row=last-1;row>=0;row--)edge.push(points[row*stride]);
  const geometry=buffer(points,triangles);
  geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  const explode=out.clone().multiplyScalar(.35).addScaledVector(across,side*.09);
  explode.y=upper*.09;
  return {geometry,edge,explode};
}

function fittedCover(pattern:UniversalPatternBundle,piece:PatternPiece,unit:number) {
  const spec=pattern.draftSpec, design=spec?.componentDesign;
  if((spec?.intent?.kind!=='padded-cover' && spec?.cloudDesign?.proposal.shape.kind!=='enclosure') || !design || !pattern.validation.passed)return;
  const wall=design.panels.find(panel=>panel.form.kind==='band');
  if(wall?.form.kind!=='band')return;
  const profile=wall.form.profile;
  const face=pattern.pieces.find(panel=>panel.pieceKey===profile);
  if(!face?.geometry||!design.joins.some(join=>join.a.panel===face.pieceKey&&join.b.panel===wall.id))return;
  if (piece.pieceKey===design.patchPocket?.panel) {
    const pocket=patchPocketPlacement(design,spec.seamAllowanceMm);
    if (!pocket) return;
    const points=pocket.assembled.map(p=>new THREE.Vector3(p.x-face.widthMm/2,p.y,p.z-face.heightMm/2));
    const front=points[1].clone().sub(points[0]);
    const outward=new THREE.Vector3(-front.z,0,front.x).normalize();
    // The folded patch lies against the registered wall. One millimeter of
    // layer separation prevents z-fighting in the schematic.
    for (const p of points) p.add(outward).multiplyScalar(unit);
    const geometry=buffer(points,[0,2,1,0,3,2]);
    geometry.setAttribute('uv',new THREE.Float32BufferAttribute(
      [0,0,piece.widthMm/100,0,piece.widthMm/100,piece.heightMm/100,0,piece.heightMm/100],2));
    return {geometry,edge:[...points,points[0]],explode:outward.multiplyScalar(.28)};
  }
  const base = piece.pieceKey === 'base' && design.joins.some(j=>j.a.panel===piece.pieceKey && j.b.panel===wall.id);
  if(!base&&piece.pieceKey!==wall.id&&piece.pieceKey!==face.pieceKey&&
      !design.joins.some(j=>j.overlay&&j.a.panel===piece.pieceKey&&j.b.panel===face.pieceKey))return;
  const depth=wall.form.depth*unit;
  const ring=face.verticesMm.map(p=>new THREE.Vector2((p.x-face.widthMm/2)*unit,(p.y-face.heightMm/2)*unit));
  const contour=(y:number)=>ring.map(p=>new THREE.Vector3(p.x,y,p.y));
  if(piece.pieceKey===wall.id){
    const lower=contour(0), upper=contour(depth);
    // A sidewall is cut as one long strip. Duplicate its closure column so
    // the weave runs continuously through the last segment to the seam.
    const n=ring.length, stride=n+1;
    const distance=[0];
    for (let i=0;i<n;i++) distance.push(distance[i]+ring[i].distanceTo(ring[(i+1)%n])/unit);
    const triangles=ring.flatMap((_,i)=>[i,i+1,i+stride,i+1,i+1+stride,i+stride]);
    const geometry=buffer([...lower,lower[0],...upper,upper[0]],triangles);
    geometry.setAttribute('uv',new THREE.Float32BufferAttribute([wall.form.depth,0].flatMap(
      y=>distance.flatMap(x=>[x/100,y/100])),2));
    return {geometry,edge:[...lower,lower[0],upper[0],...upper.slice(1),upper[0]],
      explode:new THREE.Vector3(0,-.22,0) };
  }
  const faceTop=piece.pieceKey===face.pieceKey;
  const points=contour(base ? 0 : depth-(faceTop?0:.8*unit));
  const geometry=buffer(points,THREE.ShapeUtils.triangulateShape(ring,[]).flat());
  geometry.setAttribute('uv',new THREE.Float32BufferAttribute(face.verticesMm.flatMap(p=>[p.x/100,p.y/100]),2));
  return {geometry,edge:[...points,points[0]],
    explode:new THREE.Vector3(0,base ? -.34 : faceTop ? .34 : .12,0)};
}

export function enclosureStitches(pattern:UniversalPatternBundle,piece:PatternPiece,unit:number) {
  const spec=pattern.draftSpec,design=spec?.componentDesign;
  if (!spec || !design?.patchPocket || piece.pieceKey!==design.patchPocket.panel) return;
  const placement=patchPocketPlacement(design,spec.seamAllowanceMm);
  const wall=design.panels.find(panel=>panel.id===design.patchPocket!.wall)?.form;
  const face=wall?.kind==='band' ? pattern.pieces.find(p=>p.pieceKey===wall.profile) : undefined;
  if (!placement || !face) return [];
  const a=placement.assembled[0],b=placement.assembled[1];
  const across=new THREE.Vector3(b.x-a.x,0,b.z-a.z).normalize();
  const out=new THREE.Vector3(-across.z,0,across.x);
  const origin=new THREE.Vector3(a.x-face.widthMm/2,a.y,a.z-face.heightMm/2).addScaledVector(out,1.5);
  return placement.stitchLines.map(stitch=>{
    const geometry=new THREE.BufferGeometry().setFromPoints(stitch.points.map(p=>origin.clone()
      .addScaledVector(across,p.x).add(new THREE.Vector3(0,-p.y,0)).multiplyScalar(unit)));
    geometry.userData.threadColor='#746457';
    return geometry;
  });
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
  if (face && selected?.kind === 'loft-sheet' && design.fill === 'loose-fiber') {
    const columns = 12, divisions = 4, rows = (target.stations.length-1)*divisions;
    const points: THREE.Vector3[] = [], triangles: number[] = [], uv: number[] = [];
    const stride=columns+1;
    const flat=unfoldLoft(target,selected.sector).flat;
    // The stitch panel's flat millimeter coordinates also set the nap and yarn scale.
    for (let row=0; row<=rows; row++) {
      for (let col=0; col<=columns; col++) {
        points.push(new THREE.Vector3(...stuffedLoftPoint(target,selected.sector,col/columns,row/divisions)).multiplyScalar(unit));
        const station=Math.min(Math.floor(row/divisions),target.stations.length-2);
        const v=row/divisions-station,u=col/columns;
        const [a,b,c,d]=flat.slice(station*2,station*2+4);
        const mix=(key:'x'|'y')=>v+u<=1
          ? a[key]*(1-v-u)+b[key]*u+c[key]*v
          : b[key]*(1-v)+c[key]*(1-u)+d[key]*(v+u-1);
        uv.push(mix('x')/100,mix('y')/100);
        if (row<rows && col<columns) {
          const i=row*stride+col;
          triangles.push(i,i+stride,i+1,i+1,i+stride,i+stride+1);
        }
      }
    }
    const edge: THREE.Vector3[] = [];
    for(let col=0; col<=columns; col++) edge.push(points[col]);
    for(let row=1; row<=rows; row++) edge.push(points[row*stride+columns]);
    for(let col=columns-1; col>=0; col--) edge.push(points[rows*stride+col]);
    for(let row=rows-1; row>=0; row--) edge.push(points[row*stride]);
    const geometry=buffer(points,triangles);
    geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
    // Use the neighboring panels at an attached seam and both adjacent slopes
    // at a station. This interpolates the shading of the sewn cloth without
    // rounding the measured panel vertices, moving a seam or altering a cap.
    const point=(sector:number,u:number,row:number)=>new THREE.Vector3(...stuffedLoftPoint(target,sector,u,row));
    const stationNormal=(u:number,k:number)=>{
      const s=selected.sector;
      const du=.005, last=target.stations.length-1;
      const right=u===1 ? point((s+1)%target.sides,du,k) : point(s,u+du,k);
      const left=u===0 ? point((s+target.sides-1)%target.sides,1-du,k) : point(s,u-du,k);
      const along=point(s,u,Math.min(last,k+1)).sub(point(s,u,Math.max(0,k-1)));
      return along.cross(right.sub(left)).normalize();
    };
    const normals=geometry.getAttribute('normal');
    for(let col=0;col<=columns;col++){
      const slope=target.stations.map((_,k)=>stationNormal(col/columns,k));
      for(let row=0;row<=rows;row++){
        const station=Math.min(Math.floor(row/divisions),slope.length-2);
        const n=slope[station].clone().lerp(slope[station+1],row/divisions-station).normalize();
        normals.setXYZ(row*stride+col,n.x,n.y,n.z);
      }
    }
    model={geometry,edge,explode:points[Math.floor(points.length/2)].clone().normalize().multiplyScalar(.3)};
  } else if(face){
    const points=face.vertices.map(p=>new THREE.Vector3(...p).multiplyScalar(unit));
    const center=points.reduce((sum,p)=>sum.add(p),new THREE.Vector3()).divideScalar(points.length);
    const geometry=buffer(points,face.indices);
    if(selected?.kind==='loft-cap') {
      geometry.setAttribute('uv',new THREE.Float32BufferAttribute(face.vertices.flatMap(p=>[p[0]/100,p[2]/100]),2));
    }
    model={geometry,edge:face.outline.map(i=>points[i]),explode:center.normalize().multiplyScalar(.3)};
  } else if(selected?.kind==='swept-appendage') {
    const root=design.joins.find(j=>j.b.panel===piece.pieceKey&&j.b.edge==='root'&&j.a.window);
    if(!root)return;
    const support=design.panels.find(p=>p.id===root.a.panel)?.form;
    const under=support?.kind==='loft-cap'&&support.end==='bottom';
    const sector=support?.kind==='loft-sheet'&&root.a.edge==='bottom'?support.sector:under?Number(root.a.edge.slice(6)):NaN;
    if(!Number.isInteger(sector)||sector<0||sector>=target.sides)return;
    const opening=root.a.window!;
    const center=under?1-opening.center:opening.center;
    if(selected.quarter) {
      const left=selected.quarter.endsWith('left');
      if((opening.part!==(left!==under?'first-quarter':'second-quarter')) || under!==selected.quarter.startsWith('ventral'))return;
      model=uprightLimb(selected,selected.quarter,target,sector,unit,center);
    } else if(opening.part==='opening') {
      model=limb(under?{...selected,curlDegrees:-selected.curlDegrees}:selected,target,sector,under,unit,center);
    }
  }
  return model ? viewModel(model) : undefined;
}
