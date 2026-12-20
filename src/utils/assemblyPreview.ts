import {mountedHardware} from '../engineering/mountedHardware';
import {materialShade} from '../engineering/materialShade';
import {lapDriver} from '../engineering/lapSurface';
import {elasticGeometry, type LoopFilm} from '../engineering/loopMesh';
import {polyhedralAssembly} from '../engineering/polyhedral';
import {gatheredAssembly} from "../engineering/gatheredSurface";
import * as THREE from 'three';
import {closedCandidate} from '../engineering/placementClosed';
import {backingRevision, placement, sewnRing, sewnFabric, type SewnSurface} from '../engineering/sewnSurface';
import {checkConstruction, type ConstructionCheck} from '../local/constructionGraph';
import {layeredAssembly} from '../engineering/layerPlacement';
import {createOpenings} from '../engineering/openingHardware';
import {waistcoatAssembly} from './waistcoatAssembly';
import {tailoredCut} from './garmentPose';
import {usesCatalogCutView} from './garmentPose';
export {prepareAssembly} from '../engineering/sewnSurface';
import {trouserAssembly} from '../stitch/trouserAssembly';
import {suggestUndersideColor} from '../local/contrastFabric';
import {pieceFinish,swatchSize,textileAppearance,textileSwatch} from './textileSwatch';
import {plushCamera} from './plushCamera';
import { blazerAssembly } from './blazerAssembly';
import {catalogAssembly} from './catalogAssembly';
import { garmentAssembly } from './garmentAssembly';
import {isRelaxedPose,type GarmentPoseInput} from './garmentPose';
import { contourAssembly, fittedAssembly } from './contourAssembly';
import { componentAssembly } from './componentAssembly';
import { flatSewnForm } from './flatSewnForms';
import { sewnDetails, sewnForm, fabricInstanceScale, type FabricPose } from './sewnForms';
import type { PatternPiece, UniversalPatternBundle } from '../types/pattern';

export function scaleForPattern(pieces: PatternPiece[]): number {
  return 0.78 / Math.max(180, ...pieces.map((p) => Math.max(p.widthMm || 120, p.heightMm || 120)));
}

function getAssemblyInstances(piece: PatternPiece): FabricPose[] {
  const spec3D = piece.assembly3D;
  const unregistered = (copy:number):FabricPose => {
    const dx = ((copy % 4) - (Math.min(piece.cutQty, 4) - 1) / 2) * 0.46;
    const dy = Math.floor(copy / 4) * 0.42;
    return { position: new THREE.Vector3(dx, dy + 0.72, 0),
      rotation: new THREE.Euler(),
      mirrorX: Boolean(piece.mirror && copy % 2),
      explode: new THREE.Vector3(dx * 0.5, dy * 0.35, 0.1 * (copy + 1)) };
  };
  if (piece.geometry) return Array.from({length:piece.cutQty},(_,copy)=>unregistered(copy));
  const instances: FabricPose[] = [];
  const radCount = THREE.MathUtils.clamp(Math.round(spec3D?.radialInstances || 1), 1, 32);
  const radRadius = spec3D?.radialRadius || 0;
  const radTilt = THREE.MathUtils.degToRad(spec3D?.radialTiltDeg || 0);
  const mirrorDup = Boolean(spec3D?.mirrorDuplicate && radCount === 1);
  const basePos = new THREE.Vector3(
    spec3D?.position?.x ?? 0,
    spec3D?.position?.y ?? 0.72,
    spec3D?.position?.z ?? 0,
  );
  const baseRot = new THREE.Euler(
    THREE.MathUtils.degToRad(spec3D?.rotationDeg?.x ?? 0),
    THREE.MathUtils.degToRad(spec3D?.rotationDeg?.y ?? 0),
    THREE.MathUtils.degToRad(spec3D?.rotationDeg?.z ?? 0),
  );
  const baseExplode = new THREE.Vector3(
    spec3D?.explodeOffset?.x ?? 0,
    spec3D?.explodeOffset?.y ?? 0.15,
    spec3D?.explodeOffset?.z ?? 0.35,
  );

  if (radCount > 1) {
    for (let r = 0; r < Math.min(radCount,piece.cutQty); r++) {
      const angle = (r / radCount) * Math.PI * 2;
      const pos = new THREE.Vector3(
        basePos.x + Math.sin(angle) * radRadius,
        basePos.y,
        basePos.z + Math.cos(angle) * radRadius,
      );
      const rot = new THREE.Euler(radTilt || baseRot.x, angle, baseRot.z);
      const exp = new THREE.Vector3(
        Math.sin(angle) * 0.42 + baseExplode.x * 0.3,
        baseExplode.y,
        Math.cos(angle) * 0.42 + baseExplode.z * 0.3,
      );
      instances.push({ position: pos, rotation: rot, explode: exp });
    }
  } else {
    instances.push({ position: basePos, rotation: baseRot, explode: baseExplode });
    if (mirrorDup && piece.cutQty>1) {
      const mPos = new THREE.Vector3(-basePos.x || -0.22, basePos.y, basePos.z);
      const mRot = new THREE.Euler(baseRot.x, -baseRot.y, -baseRot.z);
      const mExp = new THREE.Vector3(-baseExplode.x || -0.45, baseExplode.y, baseExplode.z);
      instances.push({ position: mPos, rotation: mRot, explode: mExp });
    }
  }
  for (let i=instances.length;i<piece.cutQty;i++) instances.push(unregistered(i));
  return instances;
}

/**
 * Converts a 2D pattern piece outline (verticesMm) into a sculpted 3D mesh geometry
 * with cloth thickness, stuffed puffing (for plush/cushions/limbs), and cylindrical/spherical curvature.
 */
function buildSculptedPieceGeometry(
  piece: PatternPiece,
  globalScaleFactor: number,
): {
  geometry: THREE.BufferGeometry;
  seamLineGeometry: THREE.BufferGeometry;
} {
  const spec3D = piece.assembly3D;
  const pts = piece.verticesMm;
  if (!pts || pts.length < 3 || pts.some((p) => !Number.isFinite(p.x) || !Number.isFinite(p.y)))
    throw new Error('This piece has no valid outline for an assembly preview.');

  const cx = piece.widthMm / 2;
  const cy = piece.heightMm / 2;
  const halfW = Math.max(10, piece.widthMm / 2) * globalScaleFactor;
  const halfH = Math.max(10, piece.heightMm / 2) * globalScaleFactor;

  const shape = new THREE.Shape();
  const seamPts: THREE.Vector3[] = [];

  // Dense imported paths retain their original vertices in the printable draft.
  // The display mesh needs fewer outline samples than a full-scale cutting sheet.
  const sampleCount = Math.min(512, pts.length);
  for (let i = 0; i < sampleCount; i++) {
    const pt = pts[Math.floor((i * pts.length) / sampleCount)];
    // Flip Y so top of pattern is +Y in 3D
    const sx = (pt.x - cx) * globalScaleFactor;
    const sy = -(pt.y - cy) * globalScaleFactor;
    if (i === 0) shape.moveTo(sx, sy);
    else shape.lineTo(sx, sy);
    seamPts.push(new THREE.Vector3(sx, sy, 0));
  }
  shape.closePath();
  if (seamPts.length > 0) seamPts.push(seamPts[0].clone());

  const thicknessMm = spec3D?.thicknessMm ?? 4;
  const depthWorld = Math.max(0.008, Math.min(0.24, thicknessMm * 0.0022));
  const isStuffed =
    thicknessMm >= 14 ||
    spec3D?.formType === 'stuffed-cushion' ||
    spec3D?.formType === 'tapered-limb' ||
    spec3D?.formType === 'dome-gore';

  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: depthWorld,
    bevelEnabled: isStuffed,
    bevelThickness: isStuffed ? depthWorld * 0.55 : 0.002,
    bevelSize: isStuffed ? Math.min(halfW, halfH) * 0.14 : 0.002,
    bevelSegments: isStuffed ? 3 : 1,
    curveSegments: 14,
  });

  // Center depth around z = 0
  geometry.translate(0, 0, -depthWorld / 2);

  const bendRad = THREE.MathUtils.degToRad(spec3D?.bendAngleDeg ?? 35);
  const posAttr = geometry.attributes.position;
  const formType = spec3D?.formType ?? 'curved-panel';

  const deformPoint = (x: number, y: number, z: number): [number, number, number] => {
    const nx = halfW > 0.001 ? Math.max(-1, Math.min(1, x / halfW)) : 0;
    const ny = halfH > 0.001 ? Math.max(-1, Math.min(1, y / halfH)) : 0;

    // Stuffed organic puffing from center toward edges
    let outZ = z;
    if (isStuffed) {
      const radial = Math.min(1, Math.hypot(nx, ny));
      const domePuff = Math.cos(radial * Math.PI * 0.5) * depthWorld * 0.85;
      outZ += Math.sign(z || 1) * domePuff;
    }

    // Apply form-specific curvature
    if (formType === 'dome-gore') {
      // Curve both horizontally & vertically into a spherical segment
      const theta = nx * (bendRad * 0.5);
      const phi = ny * (Math.abs(bendRad) * 0.42);
      const rX = Math.abs(bendRad) > 0.1 ? halfW / Math.max(0.25, Math.abs(bendRad * 0.5)) : 1.0;
      const curX = Math.sin(theta) * (rX + outZ);
      const curZ = (Math.cos(theta) - 1) * rX + Math.cos(phi) * 0.04 + outZ;
      const curY = y + (Math.cos(ny * 1.1) - 0.5) * 0.02;
      return [curX, curY, curZ];
    }

    if (formType === 'pleated-skirt-panel') {
      const theta = nx * (bendRad * 0.5);
      const r = Math.abs(bendRad) > 0.08 ? halfW / Math.abs(bendRad * 0.5) : 1.0;
      const flare = (1 - ny) * 0.09;
      const pleatRipple = Math.sin(nx * Math.PI * 5) * 0.014 * (1 - ny * 0.5);
      const curX = Math.sin(theta) * (r + flare + outZ + pleatRipple);
      const curZ = (Math.cos(theta) - 1) * r + outZ + flare * 0.6 + pleatRipple;
      return [curX, y, curZ];
    }

    if (formType === 'tapered-limb') {
      // Slightly curl limb gracefully along its Y length while curving cross-section around X
      const lengthCurl = (1 - ny) * 0.35;
      const crossR = halfW / Math.max(0.4, Math.abs(bendRad * 0.5));
      const theta = nx * (bendRad * 0.48);
      const curX = Math.sin(theta) * (crossR + outZ);
      const curZ = (Math.cos(theta) - 1) * crossR + outZ + Math.sin(lengthCurl) * 0.16;
      return [curX, y, curZ];
    }

    if (Math.abs(bendRad) > 0.05) {
      // Standard cylindrical wrap (tubes, curved front/back panels, straps, gussets)
      const halfArc = bendRad * 0.5;
      const r = halfW / Math.max(0.2, Math.abs(halfArc));
      const theta = nx * halfArc;
      const curX = Math.sin(theta) * (r + outZ);
      const curZ = Math.sign(bendRad) * (Math.cos(theta) - 1) * r + outZ;
      return [curX, y, curZ];
    }

    return [x, y, outZ];
  };

  for (let i = 0; i < posAttr.count; i++) {
    const [dx, dy, dz] = deformPoint(posAttr.getX(i), posAttr.getY(i), posAttr.getZ(i));
    posAttr.setXYZ(i, dx, dy, dz);
  }
  posAttr.needsUpdate = true;
  geometry.computeVertexNormals();

  // Build matching deformed seam overlay loop lifted 2mm above outer face
  const deformedSeam = seamPts.map((p) => {
    const [dx, dy, dz] = deformPoint(p.x, p.y, depthWorld * 0.55 + 0.003);
    return new THREE.Vector3(dx, dy, dz);
  });
  const seamLineGeometry = new THREE.BufferGeometry().setFromPoints(deformedSeam);

  return { geometry, seamLineGeometry };
}

export function buildAssemblyPiece(pattern: UniversalPatternBundle, piece: PatternPiece, unit: number, pose:GarmentPoseInput = 'relaxed'): SewnSurface {
  const item=tailoredCut(pattern,piece);
  if(item){
    const view=buildAssemblyPiece(item.bundle,item.cut,unit,pose);
    for(const instance of view.instances)instance.position.y-=item.waist*unit;
    view.geometry.userData.pieceKey=piece.pieceKey;
    return view;
  }
  const vest=waistcoatAssembly(pattern,piece,unit,pose);
  if(vest)return vest;
  // A verified backing follows its settled host even when a flat
  // technical view of the same single cut would also be available.
  if(placement(pattern).layers){
    const fabric=sewnFabric(pattern,piece,unit,pose);
    if(fabric)return fabric;
  }
  const layered=layeredAssembly(pattern,piece,unit);
  if(layered)return layered;
  const ring=sewnRing(pattern,piece,unit,pose)??sewnFabric(pattern,piece,unit,pose);
  if(ring)return ring;
  const derived=gatheredAssembly(pattern,piece,unit)??polyhedralAssembly(pattern,piece,unit);
  if(derived)return derived;
  const sewn = (pattern.draftSpec?.stitch?.trousers ? trouserAssembly(pattern,piece,unit,pose) : undefined) ?? contourAssembly(pattern,piece,unit) ?? fittedAssembly(pattern,piece,unit,pose) ?? blazerAssembly(pattern, piece, unit, pose) ?? garmentAssembly(pattern, piece, unit, pose) ?? catalogAssembly(pattern,piece,unit) ?? componentAssembly(pattern, piece, unit) ?? sewnForm(pattern, piece, unit) ?? flatSewnForm(pattern, piece, unit);
  if (sewn) return sewn;
  const { x, y, z } = piece.assembly3D?.scale ?? { x: 1, y: 1, z: 1 };
  return {
    ...buildSculptedPieceGeometry(piece, unit),
    schematic: true,
    instances: getAssemblyInstances(piece),
    scale: new THREE.Vector3(x, y, z),
  };
}

export interface AssemblyStatus {
  kind:'sewn'|'technical'|'unavailable';
  failure?:'topology'|'renderer'|'placement'|'solver';
  reason:string;
  missing:string[];
  defects?:ConstructionCheck[];
  copies:number;
  openings?:number;
  metrics?:import('../engineering/placement').RingPlacement['metrics'];
  pressure?:import('../engineering/placement').CushionPlacement['metrics'];
  cloth?:import('../engineering/placementOpen').OpenPlacement['metrics'];
  layers?:import('../engineering/placementBackings').LayerMetrics;
}
const statuses=new WeakMap<UniversalPatternBundle,{stamp?:string;status:AssemblyStatus}>();

/** A graphic placement hint cannot make a physically missing copy pass.
 * Treat revisions as immutable, exactly as the draft and unfold caches do. */
export function assemblyStatus(pattern:UniversalPatternBundle):AssemblyStatus {
  const stamp=backingRevision(pattern),cached=statuses.get(pattern);
  if(cached&&cached.stamp===stamp)return cached.status;
  const result=inspectAssembly(pattern);
  statuses.set(pattern,{stamp,status:result});
  return result;
}

function inspectAssembly(pattern:UniversalPatternBundle):AssemblyStatus {
  const graph=pattern.constructionGraph?.sizes.find(s=>s.size===pattern.baseSize);
  const copies=pattern.pieces.reduce((sum,p)=>sum+p.cutQty,0);
  const fail=(failure:AssemblyStatus['failure'],reason:string,missing:string[]=[]):AssemblyStatus=>
    ({kind:'unavailable',failure,reason,missing,copies});
  if(!pattern.validation.passed || graph?.blockers.length || !copies)
    return fail('topology',graph?.blockers[0]??'Resolve the blocked seams before assembling these cuts.');
  if(usesCatalogCutView(pattern))return fail('renderer','This project has print geometry only.');
  if(graph) {
    // Re-walk the loaded graph rather than trusting certification from an
    // earlier draft. This accounts for folded halves, rim coverage, declared
    // separate items, through-layer openings and every physical copy.
    const report=checkConstruction(pattern);
    const defects=report.checks.filter(c=>!c.passed&&c.size===pattern.baseSize&&
      ['topology','geometry','seams','markings','openings','dimensions'].includes(c.category));
    const joins=new Set(graph.joins.map(j=>j.id));
    const missing=pattern.techPack.assemblySteps.flatMap(step=>step.joinIds??[]).filter(id=>!joins.has(id));
    if(defects.length||missing.length)return {
      ...fail('topology',defects[0]?.name??'Missing seam in the assembly order.',missing),
      defects: defects.slice(0,12),
    };
  } else if(copies>1)return fail('topology','This project has no registered seam partners.');
  const {ring,cushion,open,layers,error}=placement(pattern);
  if(error)return fail('solver',error);
  if(!cushion&&closedCandidate(pattern))
    return fail('solver','Could not verify a closed, consistently oriented fabric surface for these seams.');
  const placed=ring?.surfaces??cushion?.panels??open?.panels;
  if(placed){
    const registered=new Set(placed.map(p=>p.piece+':'+p.copy));
    const missing=pattern.pieces.filter(p=>{
      for(let copy=0;copy<p.cutQty;copy++)if(!registered.has(p.pieceKey+':'+copy))return true;
      return false;
    }).map(p=>p.name);
    if(missing.length||registered.size!==copies||placed.length!==copies)
      return fail('placement','Each physical cut needs a unique sewn surface.',missing);
    const metrics=ring?.metrics??open?.metrics??cushion!.metrics;
    if(metrics.intersections>0)return fail('solver','The cloth still crosses itself after the seams are fitted.');
    if(Math.max(metrics.penetrationMm,metrics.surfacePenetrationMm)>1)return fail('solver','The cloth could not clear the body in the registered pose.');
    if(metrics.rmsStrain>.09||metrics.maxStrain>.8)return fail('solver','The sewn cuts require excessive stretching in this pose.');
    if(!(ring?.draped??open?.draped??cushion!.filled).every(Number.isFinite))
      return fail('solver','The drape did not settle to a finite shape.');
  }
  if(open){
    const high='supportedSheet' in open.metrics||('upperSupport' in open.metrics&&open.metrics.upperSupport);
    const support=high?'Cloth held at the top. Relaxed view estimates its hang.':'Estimated cloth pose supported at the free rim.';
    const closure=open.panels.some(s=>s.zippers?.length)?' Zipper shown closed.':'';
    return {kind:'sewn',reason:support+closure,missing:[],copies,layers,cloth:open.metrics};
  }
  if(cushion)return {kind:'sewn',reason:'Filled after closing all seam intervals.',missing:[],copies,layers,pressure:cushion.metrics};
  if(ring)return {kind:'sewn',reason:'Seams registered on the cut panels.',missing:[],copies,metrics:ring.metrics};
  const missing:string[]=[];
  const unit=scaleForPattern(pattern.pieces);
  let technical=false,openings=0;
  for(const piece of pattern.pieces) {
    try {
      const view=buildAssemblyPiece(pattern,piece,unit);
      const surfaces=view.copies??[view];
      if(view.schematic || view.instances.length<piece.cutQty || surfaces.some(s=>!s.geometry.getAttribute('position')?.count))
        missing.push(piece.name);
      if(view.technical)technical=true;
      for(const surface of surfaces)openings+=surface.geometry.userData.openings?.length??0;
      for(const copy of surfaces) {copy.geometry.dispose();copy.seamLineGeometry.dispose();}
    } catch {return fail('placement','The registered pose could not be placed.',[piece.name]);}
  }
  if(missing.length)return fail('renderer','A sewn pose is unavailable for these cuts.',missing);
  return {kind:technical?'technical':'sewn',reason:technical?'Registered flat seams.':'Approximate assembly.',copies,openings,missing:[]};
}

export function pieceColor(piece: PatternPiece, pattern: UniversalPatternBundle): string {
  const assigned=materialShade(pattern.draftSpec,piece.materialGroup||piece.fabricZone);
  if(assigned)return assigned.hex;
  if (pattern.draftSpec?.options?.atelierKind === 'program'||pattern.draftSpec?.constructionId==='tailoring'||pattern.draftSpec?.constructionId==='measured-skirt') {
    if(pattern.draftSpec.constructionId==='tailoring'&&piece.fabricZone==='Main'){
      const key=piece.pieceKey.startsWith('waistcoat.')?'waistcoatColor':
        piece.pieceKey.startsWith('stitch-trousers.')?'trousersColor':'jacketColor';
      const shade=pattern.draftSpec.options?.[key];
      if(typeof shade==='string'&&/^#[0-9a-f]{6}$/i.test(shade))return shade;
    }
    // The underside of a tailored collar is felt. Unless a specific
    // contrast dye was assigned, keep it in the shell's tonal range.
    if (pattern.draftSpec.constructionId==='tailoring'&&piece.fabricZone==='Contrast'&&!pattern.draftSpec.componentDesign?.undersideColor)
      return '#'+new THREE.Color(pattern.primaryColor).lerp(new THREE.Color('#9e9592'),.2).getHexString();
    if (piece.fabricZone === 'Contrast') return pattern.draftSpec.componentDesign?.undersideColor ?? suggestUndersideColor(pattern.primaryColor);
    if (piece.fabricZone==='Lining'&&pattern.draftSpec.options?.atelierKind==='program'&&
        pattern.draftSpec.componentDesign?.undersideColor&&!pattern.pieces.some(p=>p.fabricZone==='Contrast'))
      return pattern.draftSpec.componentDesign.undersideColor;
    if (piece.fabricZone === 'Lining') return '#' + new THREE.Color(pattern.primaryColor).lerp(new THREE.Color('#ddd2c5'), pattern.draftSpec.constructionId==='tailoring'?.11:.34).getHexString();
    if (piece.fabricZone === 'Interfacing') return '#f3f0e9';
  }
  if (piece.materialGroup==='Organza') return '#'+new THREE.Color(pattern.primaryColor).lerp(new THREE.Color('#fff9ed'),.44).getHexString();
  if (pattern.draftSpec?.componentDesign?.bomber) {
    if (piece.fabricZone==='Contrast') return '#'+new THREE.Color(pattern.primaryColor).lerp(new THREE.Color('#302420'),.34).getHexString();
    if (piece.fabricZone==='Lining') return '#'+new THREE.Color(pattern.primaryColor).lerp(new THREE.Color('#ddd2c5'),.34).getHexString();
  }
  if (pattern.draftSpec?.constructionId === 'hi') {
    const swatches: Record<string,string> = {'Belly contrast':'#e2dbcf','Mouth contrast':'#c68182','Tooth felt':'#eee5cc'};
    if (piece.materialGroup && swatches[piece.materialGroup]) return swatches[piece.materialGroup];
  }
  const enclosure=pattern.draftSpec?.cloudDesign?.proposal.shape;
  if (enclosure?.kind==='enclosure' && enclosure.pocket?.contrast &&
      pattern.draftSpec?.componentDesign?.patchPocket?.panel===piece.pieceKey) {
    if (enclosure.pocket.color) return enclosure.pocket.color;
    const base=new THREE.Color(pattern.primaryColor);
    const lightness=.2126*base.r+.7152*base.g+.0722*base.b;
    return lightness>.4?'#4a4141':'#e4cfb0';
  }
  let primaryColor=pattern.primaryColor;
  if(pattern.draftSpec?.intent?.kind==='plush-shell' || pattern.draftSpec?.cloudDesign?.proposal.shape.kind==='surface'){
    if(piece.fabricZone==='Contrast') return pattern.draftSpec.componentDesign?.undersideColor ?? suggestUndersideColor(primaryColor);
    const referencePalette:Record<string,string>={tan:'#bf8c60',beige:'#c9a17d',cream:'#d9bb95',orange:'#c97d50',gold:'#bf9752'};
    primaryColor=referencePalette[primaryColor.toLowerCase()] ?? primaryColor;
  }
  for (const candidate of [piece.assembly3D?.colorHex, primaryColor]) {
    const color = candidate?.trim().toLowerCase();
    if (color && (/^#(?:[\da-f]{3}|[\da-f]{6})$/.test(color) || Object.hasOwn(THREE.Color.NAMES, color))) {
      return color;
    }
  }
  return '#A86E88';
}

// Linearly interpolate depth, so crossing panels remain correctly occluded even on a
// device without WebGL. The three screen points have already been projected into pixels.
function shadeTriangle(
  image: ImageData,
  depths: Float32Array,
  a: THREE.Vector3,
  b: THREE.Vector3,
  c: THREE.Vector3,
  color: THREE.Color,
  colorB = color,
  colorC = color,
  section?: THREE.Vector3,
  surface?: {uv:THREE.BufferAttribute | THREE.InterleavedBufferAttribute; first:number; grain:Uint8Array;contrast:number},
) {
  const dx1 = b.x - a.x,
    dy1 = b.y - a.y;
  const dx2 = c.x - a.x,
    dy2 = c.y - a.y;
  const determinant = dx1 * dy2 - dy1 * dx2;
  if (Math.abs(determinant) < 0.001) return;
  const xMin = Math.max(0, Math.floor(Math.min(a.x, b.x, c.x)));
  const xMax = Math.min(image.width - 1, Math.ceil(Math.max(a.x, b.x, c.x)));
  const yMin = Math.max(0, Math.floor(Math.min(a.y, b.y, c.y)));
  const yMax = Math.min(image.height - 1, Math.ceil(Math.max(a.y, b.y, c.y)));
  const red = color.r * 255,
    green = color.g * 255,
    blue = color.b * 255;
  const drB=(colorB.r-color.r)*255, drC=(colorC.r-color.r)*255;
  const dgB=(colorB.g-color.g)*255, dgC=(colorC.g-color.g)*255;
  const dbB=(colorB.b-color.b)*255, dbC=(colorC.b-color.b)*255;
  const uv=surface?.uv, first=surface?.first ?? 0;
  const tx=uv ? uv.getX(first)*swatchSize : 0, ty=uv ? uv.getY(first)*swatchSize : 0;
  const ux=uv ? uv.getX(first+1)*swatchSize-tx : 0, uy=uv ? uv.getY(first+1)*swatchSize-ty : 0;
  const vx=uv ? uv.getX(first+2)*swatchSize-tx : 0, vy=uv ? uv.getY(first+2)*swatchSize-ty : 0;
  const texelsPerPixel=Math.max(Math.hypot(ux*dy2-vx*dy1,uy*dy2-vy*dy1),
    Math.hypot(vx*dx1-ux*dx2,vy*dx1-uy*dx2))/Math.abs(determinant);
  const contrast=surface ? surface.contrast*.58/Math.max(1,texelsPerPixel/2) : 0;
  for (let y = yMin; y <= yMax; y++) {
    for (let x = xMin; x <= xMax; x++) {
      const dx = x + 0.5 - a.x,
        dy = y + 0.5 - a.y;
      const u = (dx * dy2 - dy * dx2) / determinant;
      const v = (dx1 * dy - dy1 * dx) / determinant;
      if (u < 0 || v < 0 || u + v > 1) continue;
      const depth = a.z + u * (b.z - a.z) + v * (c.z - a.z);
      const index = y * image.width + x;
      if (depth < depths[index]) continue;
      if(section && depth > section.z + section.x*(x+.5) + section.y*(y+.5))continue;
      depths[index] = depth;
      const pixel = index * 4;
      let shade=1;
      if(surface && contrast>0){
        const ix=Math.floor(tx+ux*u+vx*v)&(swatchSize-1);
        const iy=Math.floor(ty+uy*u+vy*v)&(swatchSize-1);
        shade+=(surface.grain[iy*swatchSize+ix]/255-.65)*contrast;
      }
      image.data[pixel] = (red+u*drB+v*drC)*shade;
      image.data[pixel + 1] = (green+u*dgB+v*dgC)*shade;
      image.data[pixel + 2] = (blue+u*dbB+v*dbC)*shade;
    }
  }
}

function drawVisibleStitch(
  ctx: CanvasRenderingContext2D,
  geometry: THREE.BufferGeometry,
  transform: THREE.Matrix4,
  depths: Float32Array,
  fit: number,
  offsetX: number,
  offsetY: number,
  detail: boolean,
) {
  const points = geometry.getAttribute('position');
  const previous = new THREE.Vector3(),
    next = new THREE.Vector3();
  const { width, height } = ctx.canvas;
  // A trim is a pair of registered rails. Trace its center for the static
  // preview, retaining the same depth test as ordinary topstitching.
  const stride=geometry.userData.trimEdge?2:1;
  const order=stride===1?geometry.index:null;
  const edge=new THREE.Vector3();
  const strokeWidth=stride===2?Math.max(1,fit*edge.fromBufferAttribute(points,0).distanceTo(next.fromBufferAttribute(points,1))):detail?2.4:.9;
  ctx.beginPath();
  let penDown = false;
  for (let i = 0; i < (order?.count??points.count); i+=stride) {
    next.fromBufferAttribute(points, order?order.getX(i):i);
    if(stride===2)next.lerp(edge.fromBufferAttribute(points,i+1),.5);
    next.applyMatrix4(transform);
    next.set(offsetX + next.x * fit, offsetY - next.y * fit, next.z);
    const samples = i ? Math.max(1, Math.ceil(Math.hypot(next.x - previous.x, next.y - previous.y))) : 1;
    for (let step = 1; step <= samples; step++) {
      const t = i ? step / samples : 1;
      const x = previous.x + (next.x - previous.x) * t,
        y = previous.y + (next.y - previous.y) * t;
      const z = previous.z + (next.z - previous.z) * t;
      const visible =
        x >= 0 &&
        y >= 0 &&
        x < width &&
        y < height &&
        z >= depths[Math.floor(y) * width + Math.floor(x)] - 1.5 / fit;
      if (visible) {
        if (penDown) ctx.lineTo(x, y);
        else ctx.moveTo(x, y);
      }
      penDown = visible;
    }
    previous.copy(next);
  }
  ctx.lineWidth = strokeWidth;
  ctx.lineCap = 'round';
  ctx.strokeStyle = detail ? geometry.userData.threadColor ?? '#34262b' : 'rgba(65, 39, 49, 0.22)';
  ctx.stroke();
}

/** Render the same fabric meshes and assembly transforms as the 3D studio on a plain 2D canvas. */
export function renderAssemblyPreview(pattern: UniversalPatternBundle, viewIndex = 0, pose:GarmentPoseInput = 'relaxed', drawing?: 'front'|'back'): string | undefined {
  if (typeof document === 'undefined' || !pattern.pieces.length || assemblyStatus(pattern).kind==='unavailable') return;
  const canvas = document.createElement('canvas');
  if(drawAssembly(pattern,canvas,viewIndex,pose,drawing))return canvas.toDataURL('image/png');
}
function drawAssembly(pattern:UniversalPatternBundle,canvas:HTMLCanvasElement,viewIndex:number,pose:GarmentPoseInput,
    drawing?:'front'|'back', projection?:AssemblyView) {
  canvas.width = 640;
  canvas.height = 420;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const design = pattern.draftSpec?.componentDesign;
  const jersey = pattern.draftSpec?.constructionId==='teagan' || pattern.draftSpec?.constructionId==='sven';
  const tailoring=pattern.draftSpec?.constructionId==='tailoring';
  const smoothSurface = Boolean(tailoring || placement(pattern).open || placement(pattern).ring || pattern.draftSpec?.stitch?.trousers || jersey || design?.fit || pattern.draftSpec?.constructionId === 'hi' || design?.fill || design?.bomber ||
    (pattern.draftSpec?.constructionId === 'jaeger' && isRelaxedPose(pose)) ||
    design?.panels.some(panel => panel.form.kind === 'developed-strip'));
  const pieceScale = scaleForPattern(pattern.pieces);
  const shark=pattern.draftSpec?.constructionId==='hi';
  const plush=design?.fill==='loose-fiber';
  const garment=tailoring||placement(pattern).ring || pattern.draftSpec?.stitch?.trousers || jersey || design?.fit || pattern.draftSpec?.constructionId==='jaeger' || design?.bomber ||
    design?.panels.some(panel=>panel.form.kind==='developed-strip');
  const profile=design?.freeform;
  const overview=profile?{azimuth:.28,elevation:.12}:plushCamera(design);
  let elevation=plush ? overview.elevation : .24;
  let azimuth=(plush?-overview.azimuth:-.37)-(viewIndex*Math.PI)/2;
  if(shark && viewIndex===0) { elevation=.20; azimuth=-.30; }
  // The second angle is also sent for visual review. A front/ventral
  // inspection exposes paired fins, tooth rows and the contrast belly.
  if(viewIndex===1 && (shark || (plush&&!profile))) {
    elevation=shark ? -.85 : -.77;
    azimuth=shark ? -1.04 : -1.00;
  } else if(viewIndex===1 && garment) {
    elevation=.14; azimuth=-2.78;
  }
  if(drawing){elevation=0;azimuth=drawing==='front'?0:Math.PI;}
  const inside=projection==='inside';
  const supportedSheet=inside&&'supportedSheet' in (placement(pattern).open?.metrics??{});
  const lining=inside&&pattern.pieces.some(p=>p.fabricZone==='Lining');
  if(projection) {
    elevation=inside?.49:.035;
    azimuth=projection==='front'?0:projection==='side'?-Math.PI/2:projection==='back'?Math.PI:supportedSheet&&!lining?Math.PI-.42:-.33;
  }
  const view = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(elevation,azimuth,0,'XYZ'));
  if(shark && viewIndex===1){
    const axis=new THREE.Vector3(1,0,0).applyMatrix4(view);
    view.premultiply(new THREE.Matrix4().makeRotationZ(-Math.atan2(axis.y,axis.x)));
  }
  const light = new THREE.Vector3(-0.35, 0.55, 0.76).normalize();
  const extent = new THREE.Box3();
  const meshes: {
    points: THREE.BufferAttribute | THREE.InterleavedBufferAttribute;
    normals?: THREE.BufferAttribute | THREE.InterleavedBufferAttribute;
    uv?: THREE.BufferAttribute | THREE.InterleavedBufferAttribute;
    grain: Uint8Array;
    contrast: number;
    transform: THREE.Matrix4;
    color: THREE.Color;
  }[] = [];
  const stitches: { geometry: THREE.BufferGeometry; transform: THREE.Matrix4; detail: boolean }[] = [];
  const zipTrack:{point:THREE.Vector3;drop:number}[]=[];
  const travel=placement(pattern).ring?.zipper?.mm;
  const point = new THREE.Vector3();
  for (const piece of pattern.pieces) {
    if(lining&&piece.fabricZone!=='Lining'||tailoring&&piece.fabricZone==='Interfacing')continue;
    const surface=buildAssemblyPiece(pattern,piece,pieceScale,pose);
    const {instances,scale}=surface;
    const color = new THREE.Color(drawing ? '#e1dfe2' : pieceColor(piece, pattern));
    const finish=pieceFinish(pattern,piece);
    const grain=textileSwatch(finish);
    const contrast=textileAppearance[finish].contrast;
    const details = sewnDetails(pattern, piece, pieceScale, pose);
    for (const [index, instance] of instances.entries()) {
      const {geometry,seamLineGeometry}=surface.copies?.[index]??surface;
      const triangles = geometry.index ? geometry.toNonIndexed() : geometry;
      const points = triangles.getAttribute('position');
      const rotation = new THREE.Quaternion().setFromEuler(instance.rotation);
      const transform = new THREE.Matrix4().compose(instance.position, rotation, fabricInstanceScale(scale,instance)).premultiply(view);
      for (let i = 0; i < points.count; i++) {
        extent.expandByPoint(point.fromBufferAttribute(points, i).applyMatrix4(transform));
      }
      meshes.push({ points, transform, color, grain, contrast, uv:triangles.getAttribute('uv'), normals: smoothSurface ? triangles.getAttribute('normal') : undefined });
      if(!drawing&&travel&&geometry.userData.zipTrack){
        const tape=geometry.getAttribute('tape');
        for(const i of geometry.userData.zipTrack){
          const point=new THREE.Vector3().fromBufferAttribute(geometry.getAttribute('position'),i);
          point.z-=2*pieceScale;
          zipTrack.push({point,drop:tape.getY(i)});
        }
      }
      for(const part of mountedHardware(geometry,pieceScale)){
        const solid=part.geometry.index?part.geometry.toNonIndexed():part.geometry;
        const partPoints=solid.getAttribute('position');
        if(part.geometry.userData.drawcordKind)for(let i=0;i<partPoints.count;i++)
          extent.expandByPoint(point.fromBufferAttribute(partPoints,i).applyMatrix4(transform));
        meshes.push({points:partPoints,transform,color:new THREE.Color(part.color),grain,contrast:0});
        solid.dispose();
        if(solid!==part.geometry)part.geometry.dispose();
      }
      for(const cap of lapDriver(geometry)?.buttons??[]){
        const solid=cap.base.toNonIndexed();
        meshes.push({points:solid.getAttribute('position'),transform:transform.clone().multiply(cap.set(0)),
          color:new THREE.Color(cap.color),grain,contrast:0});
        cap.base.dispose();solid.dispose();
      }
      for(const loop of (geometry.userData.elastic??[]) as LoopFilm[]){
        const tape=elasticGeometry(loop.relaxed),solid=tape.toNonIndexed();
        meshes.push({points:solid.getAttribute('position'),transform,color:new THREE.Color('#d6bca3'),grain,contrast:0,
          normals:solid.getAttribute('normal')});
        tape.dispose();solid.dispose();
      }
      if(!drawing&&geometry.userData.openings?.length){
        const zip=createOpenings(geometry,pieceScale);
        zip.group.updateMatrixWorld(true);
        zip.group.traverse(part=>{
          if(!(part instanceof THREE.Mesh))return;
          const source=part.geometry.index?part.geometry.toNonIndexed():part.geometry;
          const local=transform.clone().multiply(part.matrixWorld);
          const append=(model:THREE.Matrix4)=>meshes.push({
            points:source.getAttribute('position'),transform:model,
            color:part.material.color,grain,contrast:0,
          });
          if(part instanceof THREE.InstancedMesh){
            for(let i=0;i<part.count;i++){
              const m=new THREE.Matrix4();
              part.getMatrixAt(i,m);
              append(m.premultiply(local));
            }
          }else append(local);
          if(source!==part.geometry)source.dispose();
        });
        zip.dispose();
      }
      stitches.push({ geometry: seamLineGeometry, transform, detail: false });
      if (index === 0 || instance.mirrorZ || Boolean(design?.bomber)) {
        for (const line of details) stitches.push({ geometry: line, transform, detail: true });
      }
      if (triangles !== geometry) triangles.dispose();
    }
    for(const copy of surface.copies??[surface])copy.geometry.dispose();
  }
  if (extent.isEmpty()) return;
  if(travel&&zipTrack.length){
    zipTrack.sort((a,b)=>a.drop-b.drop);
    const points=zipTrack.filter(p=>p.drop<travel).map(p=>p.point);
    const i=zipTrack.findIndex(p=>p.drop>=travel);
    if(i>0){
      const a=zipTrack[i-1],b=zipTrack[i];
      points.push(a.point.clone().lerp(b.point,(travel-a.drop)/(b.drop-a.drop)));
    }
    if(points.length>1){
      const tape=new THREE.BufferGeometry().setFromPoints(points);
      tape.userData.threadColor='#604939';
      stitches.push({geometry:tape,transform:view,detail:true});
      const pull=new THREE.BoxGeometry(7*pieceScale,19*pieceScale,4*pieceScale).toNonIndexed();
      const top=points[0];
      const transform=view.clone().multiply(new THREE.Matrix4().makeTranslation(top.x,top.y-8*pieceScale,top.z-2*pieceScale));
      meshes.push({points:pull.getAttribute('position'),transform,color:new THREE.Color('#bb9254'),grain:new Uint8Array(),contrast:0});
      pull.dispose();
    }
  }

  const { width, height } = canvas;
  const backdrop = ctx.createLinearGradient(0, 0, width, height);
  backdrop.addColorStop(0, drawing?'#ffffff':'#FCFAF7');
  backdrop.addColorStop(1, drawing?'#ffffff':'#EDE3E8');
  ctx.fillStyle = backdrop;
  ctx.fillRect(0, 0, width, height);

  const size = extent.getSize(new THREE.Vector3());
  const center = extent.getCenter(new THREE.Vector3());
  const fit = Math.min((width * 0.77) / Math.max(size.x, 0.001), (height * 0.77) / Math.max(size.y, 0.001));
  const floor = height * 0.49 + (size.y * fit) / 2;
  ctx.save();
  if(drawing || smoothSurface || elevation<0)ctx.globalAlpha=0;
  ctx.translate(width / 2, floor + 3);
  ctx.scale(Math.max(32, size.x * fit * 0.53), 12);
  const shadow = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
  shadow.addColorStop(0, 'rgba(73, 47, 61, 0.24)');
  shadow.addColorStop(1, 'rgba(73, 47, 61, 0)');
  ctx.fillStyle = shadow;
  ctx.fillRect(-1, -1, 2, 2);
  ctx.restore();

  const screenX = width / 2 - center.x * fit, screenY = height * .49 + center.y * fit;
  // Keep the section plane at world z=0, as in the interactive viewer.
  // Express it in pixels to clip each fragment without a saw-tooth edge.
  const [nx,ny,nz]=view.elements.slice(8,11);
  const section=inside&&!supportedSheet&&(!lining||!!assemblyStatus(pattern).openings)
    ?new THREE.Vector3(-nx,ny,nx*screenX-ny*screenY).divideScalar(nz*fit):undefined;
  // Project the same sewn triangles onto the support plane. Different arm
  // curls, fin placements and garment hems cast different contact shadows.
  // Orthographic review views compare the garment silhouette alone.
  // Keep the studio ground shadow on the interactive fallback only.
  if (!drawing && !projection && smoothSurface && elevation>=0) {
    const mask=document.createElement('canvas');
    mask.width=width; mask.height=height;
    const shadowCtx=mask.getContext('2d');
    if(shadowCtx){
      const inverseView=view.clone().invert();
      let ground=Infinity;
      for(const mesh of meshes){
        const world=inverseView.clone().multiply(mesh.transform);
        for(let j=0;j<mesh.points.count;j++)
          ground=Math.min(ground,point.fromBufferAttribute(mesh.points,j).applyMatrix4(world).y);
      }
      shadowCtx.fillStyle='#73636a';
      shadowCtx.beginPath();
      const tri=Array.from({length:3},()=>new THREE.Vector3());
      for(const mesh of meshes){
        const world=inverseView.clone().multiply(mesh.transform);
        for(let i=0;i<mesh.points.count;i+=3){
          for(let j=0;j<3;j++){
            const v=tri[j].fromBufferAttribute(mesh.points,i+j).applyMatrix4(world);
            const rise=v.y-ground;
            v.set(v.x+rise*.30,ground,v.z-rise*.20).applyMatrix4(view);
            v.set(screenX+v.x*fit,screenY-v.y*fit,0);
          }
          const [a,b,c]=tri;
          // Only upward projected winding contributes, so overlapping front
          // and back triangles cannot cancel in the silhouette fill.
          if((b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x)<=0) continue;
          shadowCtx.moveTo(a.x,a.y);shadowCtx.lineTo(b.x,b.y);shadowCtx.lineTo(c.x,c.y);shadowCtx.closePath();
        }
      }
      shadowCtx.fill();
      ctx.save();ctx.globalAlpha=.28;ctx.filter='blur(3px)';ctx.drawImage(mask,0,0);ctx.restore();
    }
  }
  const pixels = ctx.getImageData(0, 0, width, height);
  const depths = new Float32Array(width * height).fill(-Infinity);
  const a = new THREE.Vector3(),
    b = new THREE.Vector3(),
    c = new THREE.Vector3();
  const normal = new THREE.Vector3(),
    side = new THREE.Vector3();
  const tint = new THREE.Color(), tintB = new THREE.Color(), tintC = new THREE.Color();
  const vertexNormal = new THREE.Vector3();
  const toScreen = (v: THREE.Vector3) => v.set(screenX + v.x * fit, screenY - v.y * fit, v.z);
  for (const { points, normals, transform, color, uv, grain, contrast } of meshes) {
    const normalMatrix = new THREE.Matrix3().getNormalMatrix(transform);
    for (let i = 0; i + 2 < points.count; i += 3) {
      a.fromBufferAttribute(points, i).applyMatrix4(transform);
      b.fromBufferAttribute(points, i + 1).applyMatrix4(transform);
      c.fromBufferAttribute(points, i + 2).applyMatrix4(transform);
      normal.subVectors(b, a).cross(side.subVectors(c, a));
      if (Math.abs(normal.z) <= 1e-12) continue;
      normal.normalize();
      if (normal.z < 0) normal.negate();
      tint
        .copy(color)
        .multiplyScalar(0.59 + Math.max(0, normal.dot(light)) * 0.62)
        .convertLinearToSRGB();
      if (drawing) {
        shadeTriangle(pixels,depths,toScreen(a),toScreen(b),toScreen(c),tint.setRGB(.88,.87,.88));
      } else if (normals) {
        const vertexTint = (i:number, out:THREE.Color) => {
          vertexNormal.fromBufferAttribute(normals,i).applyNormalMatrix(normalMatrix);
          if (vertexNormal.dot(normal)<0) vertexNormal.negate();
          out.copy(color).multiplyScalar(.39+Math.max(0,vertexNormal.dot(light))*.85).convertLinearToSRGB();
        };
        vertexTint(i,tint); vertexTint(i+1,tintB); vertexTint(i+2,tintC);
        shadeTriangle(pixels,depths,toScreen(a),toScreen(b),toScreen(c),tint,tintB,tintC,section,uv && {uv,first:i,grain,contrast});
      } else {
        shadeTriangle(pixels,depths,toScreen(a),toScreen(b),toScreen(c),tint,tint,tint,section);
      }
    }
  }
  ctx.putImageData(pixels, 0, 0);
  if(!section)for (const stitch of stitches)
    drawVisibleStitch(ctx, stitch.geometry, stitch.transform, depths, fit, screenX, screenY, stitch.detail);
  for (const geometry of new Set(stitches.map(stitch=>stitch.geometry))) geometry.dispose();
  return true;
}

// Keep the review payload on a single image budget. All views use the same
// cached revision and the same sewn triangles as the interactive viewport.
export type AssemblyView = 'front'|'side'|'back'|'inside';
export function renderAssemblyReview(pattern:UniversalPatternBundle):string|undefined {
  if(typeof document==='undefined'||assemblyStatus(pattern).kind!=='sewn')return;
  const result=document.createElement('canvas');
  result.width=1024;result.height=680;
  const ctx=result.getContext('2d');
  if(!ctx)return;
  const frame=document.createElement('canvas');
  const views=['front','side','back','inside'] as const;
  for(const [i,view] of views.entries()) {
    if(!drawAssembly(pattern,frame,0,'relaxed',undefined,view))return;
    const x=(i%2)*512,y=Math.floor(i/2)*340;
    ctx.drawImage(frame,x,y,512,340);
    ctx.fillStyle='#3a2934';ctx.font='600 16px sans-serif';
    const label=view==='inside'
      ?pattern.pieces.some(p=>p.fabricZone==='Lining')?'Lining':('supportedSheet' in (placement(pattern).open?.metrics??{})?'Reverse detail':'Interior section')
      :view[0].toUpperCase()+view.slice(1);
    ctx.fillText(label,x+16,y+26);
  }
  return result.toDataURL('image/jpeg',.87);
}
