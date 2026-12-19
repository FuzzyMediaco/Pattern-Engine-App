import { Box3, BufferGeometry, Euler, Float32BufferAttribute, Quaternion, ShapeUtils, Vector2, Vector3 } from 'three';
import type { ConstructionRef, PatternPiece, Point2D, UniversalPatternBundle } from '../types/pattern';
import type { Endpoint } from '../local/developable/design';
import { geometryMatches, distance } from '../local/developable/geometry';
import { rangeEnd, traceRef } from '../local/graphBuilder';
import { hasCrossingBoundary } from '../local/offsetBoundaries';
import { textileGeometry, type SewnSurface } from './sewnSurface';

type Point = Point2D;
type Face = {
  piece: PatternPiece;
  copy: number;
  hand: number;
  winding: number;
  area: number;
  triangles: number[];
  coverage: [number, number][];
  free: [Point, Point][];
  seams: Seam[];
};
type Edge = { face: Face; a: Point; b: Point };
type Seam = { a: Edge; b: Edge; reverse: boolean; id: string };
type Frame = { origin: Vector3; x: Vector3; y: Vector3; normal: Vector3; ancestors: number[] };
type Closure = { root: Face; branches: Seam[]; loops: Seam[] };
type Panel = { copy: number; xyz: Vector3[]; normal: Vector3; triangles: number[]; seams: string[] };
type Shell = { panels: Map<string, Panel[]>; maxGapMm: number; hinges: number; loops: number };
const key = (piece: string, copy: number) => piece + ':' + copy;
const cache = new WeakMap<UniversalPatternBundle, { signature: string; shell?: Shell }>();
const tolerance = .02; // maximum seam endpoint error in physical millimetres

/** Collect physical faces, never graphical instances. All rim stations must be accounted
 * for exactly once. A sewn turning gap contributes its own final closure interval. */
function topology(pattern: UniversalPatternBundle) {
  const graph = pattern.constructionGraph?.sizes.find(s => s.size === pattern.baseSize);
  const spec = pattern.draftSpec, design = spec?.componentDesign;
  if (!graph || !design || graph.blockers.length || graph.separateItems?.length || !graph.joins.length ||
      !pattern.validation.passed || pattern.validation.blockers?.length ||
      spec.closures.length || (spec.stitch && Object.entries(spec.stitch).some(([k,v]) => k !== 'version' && v)) ||
      pattern.techPack.notions.some(n => !['Thread','Bias binding'].includes(n.item)) ||
      design.fill || design.features?.length || design.motion?.length || design.insertFrame || design.patchPocket ||
      design.lofts?.length || design.freeform || design.ornaments?.length || design.embroidery?.length ||
      design.drafting?.shaping?.length || design.drafting?.states?.length ||
      design.panels.length !== pattern.pieces.length || design.joins.some(j => j.mode !== 'match' ||
        j.overlay || j.zipperMm || j.a.window || j.b.window || j.ratio !== undefined && j.ratio !== 1)) return;

  const faces = new Map<string, Face>();
  for (const piece of pattern.pieces) {
    const panel = design.panels.find(p => p.id === piece.pieceKey);
    const points = piece.verticesMm;
    if (!panel || !Number.isInteger(piece.cutQty) || piece.cutQty<1 || faces.size+piece.cutQty>40 ||
        !['panel','outline'].includes(panel.form.kind) || panel.quantity !== piece.cutQty ||
        !(distance(piece.grainlineStart,piece.grainlineEnd)>0) ||
        ![piece.grainlineStart,piece.grainlineEnd].every(p => Number.isFinite(p.x) && Number.isFinite(p.y)) ||
        panel.material !== piece.fabricZone || !!panel.mirror !== piece.mirror ||
        !['Main','Contrast'].includes(piece.fabricZone) || piece.catalogDrawing || piece.cutOnFold ||
        piece.darts.length || !piece.geometry || piece.geometry.edges.some(e => e.kind !== 'line') ||
        !geometryMatches(piece.geometry, points, piece.pathD) || hasCrossingBoundary(points) ||
        points.length < 3 || points.some(p => !Number.isFinite(p.x) || !Number.isFinite(p.y))) return;
    const contour = points.map(p => new Vector2(p.x,p.y));
    const area = ShapeUtils.area(contour);
    if (!Number.isFinite(area) || Math.abs(area) < 1) return;
    const triangles = ShapeUtils.triangulateShape(contour,[]);
    let total = 0;
    for (const [a,b,c] of triangles) {
      const triangle = ShapeUtils.area([contour[a],contour[b],contour[c]]);
      if (!(triangle > 1e-7)) return;
      total += triangle;
    }
    if (Math.abs(total - Math.abs(area)) > 1e-6 * total) return;
    for (let copy = 0; copy < piece.cutQty; copy++) {
      const id = key(piece.pieceKey,copy);
      if (faces.has(id)) return;
      const hand = Boolean(piece.flipForLayout) !== Boolean(piece.mirror && copy % 2) ? -1 : 1;
      faces.set(id,{piece,copy,hand,area:Math.abs(area),winding:hand*Math.sign(area),
        triangles: triangles.flatMap(([a,b,c]) => hand === 1 ? [a,b,c] : [a,c,b]), coverage:[],free:[],seams:[]});
    }
  }
  if (faces.size < 3 || graph.joins.length > 180) return;
  // Resolve authored edge names independently of the graph's interval order.
  // Neither a stale graph nor a free finish in place of a join is a closure.
  function span(endpoint:Endpoint) {
    const edges = faces.get(key(endpoint.panel,endpoint.copy))?.piece.geometry?.edges ?? [];
    const start = edges.findIndex(e => e.id===endpoint.edge);
    const end = 1+edges.findIndex(e => e.id===(endpoint.through ?? endpoint.edge));
    if (endpoint.window || start<0 || end<=start) return;
    return {
      length:end-start,
      contains:(r:ConstructionRef) => r.kind==='rim' && r.piece===endpoint.panel && r.copy===endpoint.copy &&
        r.start>=start-1e-8 && r.end<=end+1e-8 && r.end>r.start,
    };
  }
  const registered = new Set<string>();
  for (const j of design.joins) {
    const a = span(j.a), b = span(j.b);
    if (!a || !b) return;
    let left=0, right=0;
    for (const join of graph.joins) {
      if (!a.contains(join.a) || !b.contains(join.b)) continue;
      if (join.a.kind!=='rim' || join.b.kind!=='rim' || registered.has(join.id) ||
          join.orientation!==j.orientation) return;
      registered.add(join.id);
      left += join.a.end-join.a.start;
      right += join.b.end-join.b.start;
    }
    if (Math.abs(left-a.length)>1e-7 || Math.abs(right-b.length)>1e-7) return;
  }
  if (registered.size!==graph.joins.length || design.finishes.length!==graph.finishes.length) return;
  for (const f of design.finishes) {
    const edge = span(f.edge);
    const kind = f.treatment==='open' ? 'opening' : f.treatment==='bind' ? 'finish' : f.treatment;
    if (!edge || !graph.finishes.some(g => g.kind===kind && g.ref.kind==='rim' &&
        edge.contains(g.ref) && Math.abs(g.ref.end-g.ref.start-edge.length)<1e-7)) return;
  }
  function edge(ref: ConstructionRef, joining: boolean): Edge | undefined {
    const face = faces.get(key(ref.piece,ref.copy));
    if (!face || ref.kind !== 'rim') return;
    const n = face.piece.verticesMm.length;
    const end = rangeEnd(ref.start,ref.end,n);
    const path = traceRef(ref,face.piece);
    const a = path[0], b = path.at(-1)!;
    if (joining) {
      const chord = distance(a,b);
      // A curved walk, retrace or corner cannot be treated as a straight hinge.
      if (chord < .01 || Math.abs(path.slice(1).reduce((d,p,i) => d+distance(p,path[i]),0)-chord) > 1e-7) return;
    }
    if (!joining) path.slice(1).forEach((p,i) => face.free.push([path[i],p]));
    face.coverage.push([ref.start,Math.min(end,n)]);
    if (end > n) face.coverage.push([0,end-n]);
    return {face,a,b};
  }
  const seams: Seam[] = [];
  const ids = new Set<string>();
  for (const j of graph.joins) {
    if (!j.id || ids.has(j.id) || j.overlay || j.lane || j.insertion || j.easeRatio !== 1 ||
        j.mechanics && j.mechanics !== 'match' || !['same','opposite'].includes(j.orientation)) return;
    ids.add(j.id);
    const a = edge(j.a,true), b = edge(j.b,true);
    const reverse = j.orientation === 'opposite';
    if (!a || !b || a.face === b.face || (a.face.winding === b.face.winding) !== reverse ||
        Math.abs(distance(a.a,a.b)-distance(b.a,b.b)) > Math.min(tolerance,j.toleranceMm ?? tolerance)) return;
    const seam = {a,b,reverse,id:j.id};
    a.face.seams.push(seam);
    b.face.seams.push(seam);
    seams.push(seam);
  }
  for (const finish of graph.finishes) {
    if (!['hem','opening','finish'].includes(finish.kind) || !edge(finish.ref,false)) return;
  }
  for (const face of faces.values()) {
    let at = 0;
    for (const [a,b] of face.coverage.sort((u,v) => u[0]-v[0])) {
      if (Math.abs(a-at)>1e-7 || !(b>a)) return;
      at = b;
    }
    if (Math.abs(at-face.piece.verticesMm.length)>1e-7) return;
  }
  // An opening inside a face requires actual cut-out geometry. Only recognize
  // registered boundary finishes and gaps that have a matching final seam.
  for (const opening of graph.openings) for (const ref of opening.refs) {
    if (ref.kind !== 'rim') return;
    const matches = (r:ConstructionRef) => r.kind === 'rim' && r.piece === ref.piece &&
      r.copy === ref.copy && r.start === ref.start && r.end === ref.end;
    if (!graph.finishes.some(f => matches(f.ref)) &&
        !graph.joins.some(j => j.step === opening.step && (matches(j.a) || matches(j.b)))) return;
  }
  return {faces:[...faces.values()],seams};
}

// One unknown dihedral per edge of a spanning tree. All non-tree joins
// independently constrain both endpoints. A chain with a free hinge has no pose.
function tree(faces: Face[], seams: Seam[]): Closure | undefined {
  const root = faces.reduce((a,b) => b.area > a.area ? b : a);
  const reached = new Set([root]), used = new Set<Seam>();
  const branches: Seam[] = [];
  for (const face of reached) {
    for (const seam of face.seams) {
      const {a,b} = seam;
      const branch = a.face === face ? seam : {...seam,a:b,b:a};
      if (reached.has(branch.b.face)) continue;
      reached.add(branch.b.face);
      used.add(seam);
      branches.push(branch);
    }
  }
  const loops = seams.filter(s => !used.has(s));
  if (reached.size !== faces.length || loops.length*6 < branches.length) return;
  return {root,branches,loops};
}

function map(frame: Frame, p: Point) {
  return frame.origin.clone().addScaledVector(frame.x,p.x).addScaledVector(frame.y,p.y);
}

function evaluate({root,branches,loops}: Closure, angles: number[]) {
  const frames = new Map<Face, Frame>([[root,{
    origin:new Vector3(), x:new Vector3(1,0,0), y:new Vector3(0,0,root.hand),
    normal:new Vector3(0,-1,0), ancestors:[],
  }]]);
  const axes: {axis:Vector3; pivot:Vector3}[] = [];
  for (const [i,{a,b,reverse}] of branches.entries()) {
    const parent = frames.get(a.face)!;
    const pivot = map(parent,a.a), along = map(parent,a.b).sub(pivot).normalize();
    const axis = along.clone().multiplyScalar(a.face.winding);
    axes.push({axis,pivot});
    const normal = parent.normal.clone().applyAxisAngle(axis,angles[i]);
    const across = normal.clone().cross(along).multiplyScalar(b.face.hand);
    const [from,to] = reverse ? [b.b,b.a] : [b.a,b.b];
    const len = distance(from,to), u = (to.x-from.x)/len, v = (to.y-from.y)/len;
    const x = along.clone().multiplyScalar(u).addScaledVector(across,-v);
    const y = along.clone().multiplyScalar(v).addScaledVector(across,u);
    const origin = pivot.clone().addScaledVector(x,-from.x).addScaledVector(y,-from.y);
    frames.set(b.face,{origin,x,y,normal,ancestors:[...parent.ancestors,i]});
  }

  const gram = angles.map(() => new Float64Array(angles.length));
  const rhs = new Float64Array(angles.length);
  let cost = 0, gap = 0;
  for (const {a,b,reverse} of loops) {
    const f = frames.get(a.face)!, g = frames.get(b.face)!;
    for (const [start,end] of [[a.a,reverse ? b.b:b.a],[a.b,reverse ? b.a:b.b]]) {
      const p = map(f,start), q = map(g,end);
      const error = p.clone().sub(q);
      cost += error.lengthSq();
      gap = Math.max(gap,error.length());
      // A revolute joint changes every descendant by axis × (point - pivot).
      // Common ancestors rigidly rotate the entire residual, so skip them.
      const derivatives = new Map<number, Vector3>();
      for (const i of f.ancestors) {
        const {axis,pivot} = axes[i];
        derivatives.set(i,axis.clone().cross(p.clone().sub(pivot)));
      }
      for (const i of g.ancestors) {
        if (derivatives.delete(i)) continue;
        const {axis,pivot} = axes[i];
        derivatives.set(i,axis.clone().cross(pivot.clone().sub(q)));
      }
      for (const [i,v] of derivatives) {
        rhs[i] -= v.dot(error);
        for (const [j,w] of derivatives) gram[i][j] += v.dot(w);
      }
    }
  }
  return {frames,gram,rhs,cost,gap};
}

/** Damped normal equations. The *undamped* factorization must also succeed
 * before accepting a pose, otherwise free fold angles remain unmeasured. */
function step({gram,rhs}: ReturnType<typeof evaluate>, damping: number) {
  const n = rhs.length;
  const scale = Math.max(...gram.map((r,i) => r[i]));
  const factor = gram.map(row => row.slice()), x = rhs.slice();
  for (let i=0; i<n; i++) {
    factor[i][i] += scale*damping;
    for (let j=0; j<=i; j++) {
      let v = factor[i][j];
      for (let k=0; k<j; k++) v -= factor[i][k]*factor[j][k];
      if (i === j && !(v>scale*1e-9)) return;
      factor[i][j] = i === j ? Math.sqrt(v) : v/factor[j][j];
    }
  }
  for (let i=0; i<n; i++) {
    for (let j=0; j<i; j++) x[i] -= factor[i][j]*x[j];
    x[i] /= factor[i][i];
  }
  for (let i=n-1; i>=0; i--) {
    for (let j=i+1; j<n; j++) x[i] -= factor[j][i]*x[j];
    x[i] /= factor[i][i];
  }
  return x;
}

function fold(tree: Closure, seed: number) {
  let angles = tree.branches.map(() => seed);
  let state = evaluate(tree,angles), damping = .001;
  for (let trial=0; trial<30 && state.gap>1e-6; trial++) {
    const delta = step(state,damping);
    if (!delta) return;
    const scale = .55/Math.max(.55,...delta.map(Math.abs));
    const proposal = angles.map((a,i) => a+scale*delta[i]);
    const next = evaluate(tree,proposal);
    if (next.cost < state.cost) {
      state = next;
      angles = proposal;
      damping = Math.max(1e-8,damping/4);
    } else if ((damping*=8)>1e4) break;
  }
  if (state.gap <= tolerance && step(state,0)) return state.frames;
}

function certify(faces: Face[], seams: Seam[], frames: Map<Face,Frame>, closure: Closure): Shell | undefined {
  const points = new Map(faces.map(face => [face,face.piece.verticesMm.map(p => map(frames.get(face)!,p))]));
  const all = [...points.values()].flat();
  const box = new Box3().setFromPoints(all);
  const center = box.getCenter(new Vector3());
  if (!all.every(p => p.toArray().every(Number.isFinite))) return;
  const panels = new Map<string,Panel[]>();
  // A supporting plane at each face is a conservative non-intersection
  // certificate. Reject folded-through, coincident or entirely flat solutions.
  for (const [i,face] of faces.entries()) {
    const {normal,origin} = frames.get(face)!;
    const signed = (p:Vector3) => normal.dot(p)-normal.dot(origin);
    if (all.some(p => signed(p)>tolerance) || !all.some(p => signed(p)<-.5)) return;
    if (faces.slice(0,i).some(other => points.get(other)!.every(p => Math.abs(signed(p))<=tolerance))) return;
    // A free boundary on a second support plane can look closed even if its
    // stitches are missing. Do not render that ambiguous contact as sewn.
    for (const other of faces) {
      if (other===face || !other.free.length) continue;
      const frame = frames.get(other)!;
      if (other.free.some(edge => edge.every(p => Math.abs(signed(map(frame,p)))<=tolerance))) return;
    }
    const rows = panels.get(face.piece.pieceKey) ?? [];
    rows.push({copy:face.copy,normal,xyz:points.get(face)!.map(v => v.clone().sub(center)),
      triangles:face.triangles,seams:face.seams.map(s => s.id)});
    panels.set(face.piece.pieceKey,rows);
  }
  let maxGapMm = 0;
  for (const {a,b,reverse} of seams) {
    const f = frames.get(a.face)!, g = frames.get(b.face)!;
    maxGapMm = Math.max(maxGapMm,map(f,a.a).distanceTo(map(g,reverse?b.b:b.a)),
      map(f,a.b).distanceTo(map(g,reverse?b.a:b.b)));
  }
  if (!(maxGapMm<=tolerance)) return;
  orientOpenRim(panels,frames,all);
  return {panels,maxGapMm,hinges:closure.branches.length,loops:closure.loops.length};
}

// The largest panel can be vertical. If all finished edges lie on one
// supporting plane, put that opening at the top without changing any seam.
function orientOpenRim(panels:Map<string,Panel[]>,frames:Map<Face,Frame>,all:Vector3[]) {
  const rim = [...frames].flatMap(([face,f]) => face.free.flatMap(([a,b]) => [map(f,a),map(f,b)]));
  if (rim.length<3) return;
  const a=rim[0], axis=rim[1].clone().sub(a).normalize();
  const normal = rim.map(p => p.clone().sub(a).cross(axis))
    .reduce((u,v) => u.lengthSq()>v.lengthSq()?u:v);
  if (normal.length()<.5) return;
  normal.normalize();
  const side = (p:Vector3) => normal.dot(p)-normal.dot(a);
  if (rim.some(p => Math.abs(side(p))>tolerance)) return;
  if (all.some(p => side(p)>tolerance)) normal.negate();
  if (all.some(p => side(p)>tolerance)) return;
  const rotation = new Quaternion().setFromUnitVectors(normal,new Vector3(0,1,0));
  const bounds = new Box3();
  for (const rows of panels.values()) for (const panel of rows) {
    panel.normal.applyQuaternion(rotation);
    for (const p of panel.xyz) bounds.expandByPoint(p.applyQuaternion(rotation));
  }
  const center=bounds.getCenter(new Vector3());
  for (const rows of panels.values()) for (const panel of rows)
    for (const p of panel.xyz) p.sub(center);
}

function solve(pattern:UniversalPatternBundle) {
  const model = topology(pattern);
  if (!model) return;
  const closure = tree(model.faces,model.seams);
  if (!closure) return;
  for (const seed of [Math.PI/2,Math.PI/3,Math.PI/5]) {
    const frames = fold(closure,seed);
    if (!frames) continue;
    const shell = certify(model.faces,model.seams,frames,closure);
    if (shell) return shell;
  }
}

/** Registered rigid folds for single-layer, straight-edged polyhedral panels.
 * The result is a geometric assembly, with no pressure, ease or drape model. */
export function polyhedralAssembly(pattern:UniversalPatternBundle,piece:PatternPiece,unit:number):SewnSurface|undefined {
  if (!(Math.fround(unit)>0) || !Number.isFinite(Math.fround(unit*30000)) || !pattern.pieces.includes(piece) ||
      !pattern.draftSpec?.componentDesign || pattern.pieces.length>40) return;
  let entry = cache.get(pattern);
  try {
    if (pattern.pieces.some(p => !p.geometry || p.geometry.edges.some(e => e.kind!=='line'))) return;
    const graph = pattern.constructionGraph?.sizes.find(g => g.size===pattern.baseSize);
    const signature = JSON.stringify([pattern.validation.passed,pattern.validation.blockers,pattern.draftSpec.componentDesign,
      pattern.draftSpec.closures,pattern.draftSpec.stitch,pattern.techPack.notions,graph?.joins,graph?.blockers,
      graph?.finishes,graph?.openings,graph?.separateItems,pattern.pieces.map(p => [p.pieceKey,p.cutQty,p.cutOnFold,
        p.mirror,p.flipForLayout,p.fabricZone,p.geometry,p.verticesMm,p.pathD,p.darts,
        p.grainlineStart,p.grainlineEnd,p.catalogDrawing!==undefined])]);
    if (entry?.signature !== signature) {
      entry = {signature,shell:solve(pattern)};
      cache.set(pattern,entry);
    }
  } catch { return; }
  const shell = entry.shell, faces = shell?.panels.get(piece.pieceKey);
  if (!shell || !faces || faces.length!==piece.cutQty) return;
  const copies = faces.map(face => {
    const vertices = face.xyz.map(p => p.clone().multiplyScalar(unit));
    const geometry = textileGeometry(piece,face.copy,vertices,piece.verticesMm,face.triangles.slice(),face.seams.slice());
    // Collinear intermediate notches need a normal even if triangulation
    // skipped their boundary vertex.
    geometry.setAttribute('normal',new Float32BufferAttribute(vertices.flatMap(() => face.normal.toArray()),3));
    geometry.userData.boundary = [...vertices.keys(),0];
    geometry.userData.polyhedral = {maxGapMm:shell.maxGapMm,hinges:shell.hinges,loops:shell.loops};
    const seamLineGeometry = new BufferGeometry().setFromPoints([...vertices,vertices[0]]);
    return {geometry,seamLineGeometry};
  });
  const instances = faces.map(face => ({
    position:new Vector3(),rotation:new Euler(),explode:face.normal.clone().multiplyScalar(.32),
  }));
  return {...copies[0],copies,instances,scale:new Vector3(1,1,1)};
}
