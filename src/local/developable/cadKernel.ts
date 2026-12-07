import type { AssemblyStep, ConstructionRef, PatternPiece } from '../../types/pattern';
import { line, locateRef, measureRef, rim, type GraphBuilder } from '../graphBuilder';
import { cadProgramSchema, type CadJoint, type CadProgram, type EdgeHandle } from './cadProgramSchema';
import { executeCadFeatures } from './cadRegistry';
import { CadConstraint, CadState, cutInstances, uniqueById, type ResolvedCut } from './cadState';
import type { Design } from './design';
import { pt, type Point } from './geometry';

type Instance = { piece: string; copy: number };
const keyOf = ({ piece, copy }: Instance) => piece + '@' + copy;
const handleKey = (edge: EdgeHandle) => keyOf(edge) + '.' + edge.edge;
type ResolvedRim = Extract<ConstructionRef, { kind: 'rim' }>;

function assembleMembership(program: CadProgram, state: CadState, declaredJoints: CadJoint[]) {
  const definitions = uniqueById(program.assemblies, 'assembly');
  const descending = new Set<string>();
  const used = new Set<string>();
  function unfold(id: string): Instance[] {
    const group = definitions.get(id);
    if (!group || descending.has(id))
      throw new CadConstraint('assembly-dependency', 'Unknown or circular subassembly ' + id + '.');
    if (used.has(id))
      throw new CadConstraint('assembly-ownership', 'Subassembly ' + id + ' belongs to more than one finished configuration.');
    used.add(id);
    descending.add(id);
    const all = group.members.flatMap(member => {
      if (member.kind === 'assembly') {
        if (definitions.get(member.assembly)?.purpose === 'finished')
          throw new CadConstraint('assembly-dependency', 'A finished item cannot be nested as a subassembly.');
        return unfold(member.assembly);
      }
      if (member.copy !== 'all') {
        state.piece(member.piece, member.copy);
        return [{ piece: member.piece, copy: member.copy }];
      }
      return Array.from({length:cutInstances(state.piece(member.piece).definition)},(_,copy)=>({piece:member.piece,copy}));
    });
    descending.delete(id);
    return all;
  }
  const roots = new Map<string, Instance[]>();
  const owners = new Map<string, string>();
  const rootDefinitions = new Map<string, CadProgram['assemblies'][number]>();
  if (program.assemblies.some(group=>group.separateCopies && (group.purpose!=='finished' || group.members.length!==1 ||
      group.members[0].kind!=='piece' || group.members[0].copy!=='all')))
    throw new CadConstraint('assembly-repeat','Repeat a finished item from one anchor template with copy:all. Use real joints to attach each anchor’s component copies.');
  for (const group of program.assemblies.filter(value => value.purpose === 'finished')) {
    const all = unfold(group.id);
    const stride=group.separateCopies && state.piece(all[0].piece).definition.foldEdge?2:1;
    const configurations=group.separateCopies?all.filter((_,index)=>index%stride===0).map(anchor=>all.slice(anchor.copy,anchor.copy+stride)):[all];
    for (const members of configurations) {
      const root=group.separateCopies?group.id+'@'+members[0].copy:group.id;
      for (const member of members) {
        const key = keyOf(member);
        if (owners.has(key)) throw new CadConstraint('instance-ownership', key + ' is listed in more than one assembly position.');
        owners.set(key,root);
      }
      roots.set(root,members);
      rootDefinitions.set(root,group);
    }
  }
  const instances = [...state.pieces].flatMap(([piece,cut])=>
    Array.from({length:cutInstances(cut.definition)},(_,copy)=>({piece,copy})));
  if (!instances.length || instances.length > 96) throw new CadConstraint('instance-limit', 'A program needs between 1 and 96 physical pieces.');
  if (program.assemblies.some(group=>group.purpose==='finished' && group.includeAttached)) {
    const adjacency=new Map<string,Instance[]>();
    function attach(a:Instance,b:Instance) {
      const list=adjacency.get(keyOf(a))??[];
      list.push(b);
      adjacency.set(keyOf(a),list);
    }
    for (const {a,b} of declaredJoints) {
      state.piece(a.piece,a.copy);
      state.piece(b.piece,b.copy);
      attach(a,b);
      attach(b,a);
    }
    for (const member of instances) {
      if (!(member.copy % 2) || !state.piece(member.piece).definition.foldEdge) continue;
      const mate={piece:member.piece,copy:member.copy-1};
      attach(member,mate);
      attach(mate,member);
    }
    for (const [root,members] of roots) {
      if (!rootDefinitions.get(root)?.includeAttached) continue;
      for (const member of members) for (const next of adjacency.get(keyOf(member))??[]) {
        const owner=owners.get(keyOf(next));
        if (owner===root) continue;
        if (owner) throw new CadConstraint('assembly-crossing','An attachment crosses two finished items.',{piece:next.piece});
        owners.set(keyOf(next),root);
        members.push({piece:next.piece,copy:next.copy});
      }
    }
  }
  const unassigned=instances.filter(instance=>!owners.has(keyOf(instance)));
  if (unassigned.length)
    throw new CadConstraint('instance-ownership', 'Place every physical copy in a finished item. Unassigned: '+unassigned.slice(0,8).map(keyOf).join(', ')+'.',
      {piece:unassigned[0].piece,repair:['add the specific physical copy to its finished item','use includeAttached on a named finished item if a verified attachment connects the copy']});
  if (used.size !== definitions.size) throw new CadConstraint('unattached-assembly', 'Assign every subassembly to a finished item.');
  return { roots, owners, rootDefinitions };
}

function validateJoints(declaredJoints: CadJoint[], state: CadState, owners: Map<string, string>) {
  if (declaredJoints.length > 180) throw new CadConstraint('joint-limit','The draft exceeds 180 sewn or hardware joins.');
  const byId = uniqueById(declaredJoints, 'joint');
  const declared = new Set<string>();
  const active = new Set<string>();
  const order: CadJoint[] = [];
  function visit(joint: CadJoint) {
    if (declared.has(joint.id)) return;
    if (active.has(joint.id)) throw new CadConstraint('joint-cycle', 'Sewing dependencies contain a cycle at ' + joint.id + '.');
    active.add(joint.id);
    for (const dependency of joint.after ?? []) {
      const previous = byId.get(dependency);
      if (previous) visit(previous);
      else if (!state.reports.has(dependency)) throw new CadConstraint('joint-dependency', 'No sewing operation called ' + dependency + '.');
    }
    const { a, b } = joint;
    const first = state.edge(a), second = state.edge(b);
    const kind = joint.kind;
    if (handleKey(a) === handleKey(b) || owners.get(keyOf(a)) !== owners.get(keyOf(b)))
      throw new CadConstraint('joint-topology', 'Join ' + joint.id + ' must connect different handles from the same finished item.');
    if ((first.mark || second.mark) && kind !== 'overlay')
      throw new CadConstraint('interior-join', 'An internal mark is not a cut opening. Use an overlay or draft a cut boundary.', { operation: joint.id });
    if (kind === 'fold' && (keyOf(a) !== keyOf(b) || joint.mode && joint.mode !== 'match'))
      throw new CadConstraint('fold-joint', 'A fold joint matches equal intervals on the same cut instance.');
    if (kind === 'overlay' && (!second.mark && joint.orientation !== 'same'))
      throw new CadConstraint('overlay-order', 'Use starts-aligned edges or an explicit interior host placement for an overlay.', { operation: joint.id });
    const mode = joint.mode ?? 'match', ratio = joint.ratio ?? 1, tolerance = joint.toleranceMm ?? 1.5;
    const actual = first.length, expected = second.length * ratio;
    if ((mode === 'match') !== (ratio === 1) || Math.abs(actual - expected) > tolerance)
      throw new CadConstraint('seam-length', 'The walked lengths of ' + joint.id + ' disagree.', {
        operation: joint.id, actual, expected, repair: ['inspect both named intervals', 'resize an unlocked attachment or choose a measured easing ratio'],
      });
    if (mode === 'stretch') {
      const needed = Math.max(ratio, 1 / ratio) - 1;
      const shorter = ratio > 1 ? second : first;
      const stock = state.materials.get(shorter.piece.definition.material)!;
      const grain = shorter.piece.grain;
      const a = shorter.at(0), b = shorter.at(1);
      // Supplied cross-grain material tests only establish stretch on straight
      // cross-grain runs, not on arbitrary curved seams or on lengthwise grain.
      const vector = pt(b.x - a.x, b.y - a.y);
      const crosswise = grain && Math.abs(vector.x * (grain[1].x - grain[0].x) + vector.y * (grain[1].y - grain[0].y))
        <= .03 * shorter.length * Math.hypot(grain[1].x - grain[0].x, grain[1].y - grain[0].y);
      if ((stock.stretchAcross ?? 0) < needed || !crosswise || Math.abs(Math.hypot(vector.x, vector.y) - shorter.length) > .1)
        throw new CadConstraint('material-stretch', 'This seam needs measured stretch along its actual attachment direction.', {
          operation: joint.id, expected: needed, actual: stock.stretchAcross ?? 0,
        });
    }
    let priorA = 0, priorB = 0;
    for (const station of joint.correspondence ?? []) {
      const bStation = joint.orientation === 'opposite' ? 1 - station.b : station.b;
      if (station.a <= priorA || station.a >= 1 || bStation <= priorB || bStation >= 1 ||
          Math.abs((station.a - priorA) * actual - (bStation - priorB) * expected) > tolerance)
        throw new CadConstraint('seam-correspondence', 'Match stations in sewn order and verify the length between marks.', { operation: joint.id });
      priorA = station.a;
      priorB = bStation;
    }
    if (Math.abs((1 - priorA) * actual - (1 - priorB) * expected) > tolerance)
      throw new CadConstraint('seam-correspondence', 'The final span between seam stations does not walk.', { operation: joint.id });
    if (kind === 'hardware' || kind === 'removable') {
      const hardware = joint.feature && state.reports.get(joint.feature);
      if (!hardware || !hardware.hardware || !hardware.edges?.some(edge => handleKey(edge) === handleKey(a)) ||
          !hardware.edges.some(edge => handleKey(edge) === handleKey(b)))
        throw new CadConstraint('hardware-evidence', 'The closure needs physically registered hardware marks on both matching rails.', { operation: joint.id });
    }
    if (joint.openingMm !== undefined) {
      const gap = state.mm(joint.openingMm);
      if (kind !== 'seam' || joint.zipper || mode !== 'match' || gap < 10 || gap >= Math.min(first.length, second.length) - 10)
        throw new CadConstraint('turning-opening', 'A turning gap needs a match seam with at least 5 mm of sewn seam on each side.', {
          operation: joint.id, actual: gap, expected: Math.min(first.length, second.length) - 10,
          repair: ['move the opening to another matching rail', 'choose a suitable open root'],
        });
    }
    if (joint.zipper) {
      const teeth = state.mm(joint.zipper.teethMm);
      const length = Math.min(first.length,second.length);
      const center = joint.zipper.center;
      const inset = center===undefined ? 0 : Math.min(center,1-center)*length - teeth/2;
      const full = Math.abs(teeth-first.length)<=1 && Math.abs(teeth-second.length)<=1;
      const fits = center===undefined ? full : inset>=5 || full && center===.5;
      if (kind !== 'seam' || mode !== 'match' || teeth < 30 || teeth > 1800 || !fits ||
        joint.correspondence?.length && Math.abs(teeth-length)>1)
        throw new CadConstraint('zipper-length', 'Use full-length zipper rails or mark a shorter opening with at least 5 mm of joined seam beyond both stops.', {
          operation: joint.id, actual: Math.min(first.length, second.length), expected: teeth,
        });
      if (center!==undefined) for (const [i,bank] of [first,second].entries()) {
        const middle=i && joint.orientation==='opposite'?1-center:center, half=teeth/(2*bank.length);
        const a=bank.at(Math.max(0,middle-half)), b=bank.at(Math.min(1,middle+half));
        if (Math.abs(Math.min(teeth,bank.length)-Math.hypot(b.x-a.x,b.y-a.y)) > .2)
          throw new CadConstraint('zipper-bend','Place this straight zipper on a straight section or draft dedicated curved zipper tape.', {operation:joint.id});
      }
    }
    active.delete(joint.id);
    declared.add(joint.id);
    order.push(joint);
  }
  for (const joint of declaredJoints) visit(joint);
  return order;
}

export function materializeCadCuts(program: Pick<CadProgram, 'parameters' | 'materials' | 'pieces' | 'features'>) {
  const state = new CadState(program);
  for (const piece of program.pieces) {
    state.addCut(piece, state.geometry(piece.outline), piece.edges);
    for (const mark of piece.internal ?? []) state.addMark(piece.id, { ...mark, type: mark.kind, points: mark.points.map(state.point) });
  }
  executeCadFeatures(state, program.features);
  return state;
}

export function lowerCadProgram(input: unknown) {
  const parsed = cadProgramSchema.safeParse(input);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    throw new CadConstraint('program-schema', (first.path.join('.') || 'Program') + ': ' + first.message);
  }
  const program = parsed.data;
  const state = materializeCadCuts(program);
  const reports=[...state.reports.values()];
  const declaredJoints=[...reports.filter(report=>report.stage==='flat-prep').flatMap(report=>report.automaticJoints??[]),
    ...reports.filter(report=>report.stage!=='flat-prep').flatMap(report=>report.automaticJoints??[]),...program.joints];
  const membership = assembleMembership(program, state,declaredJoints);
  const joints = validateJoints(declaredJoints, state, membership.owners);
  const finishes = [...[...state.reports.values()].flatMap(report=>report.automaticFinishes ?? []),...program.finishes];
  if (finishes.length > 200) throw new CadConstraint('finish-limit','The draft exceeds 200 distinct finished rails.');
  uniqueById(finishes, 'finish');
  uniqueById(program.measures, 'measurement');
  uniqueById(program.evidence ?? [], 'evidence request');
  const usedIds = new Set<string>();
  for (const id of [...state.pieces.keys(), ...state.reports.keys(), ...joints.map(j => j.id), ...finishes.map(f => f.id), ...program.measures.map(m => m.id)]) {
    if (usedIds.has(id)) throw new CadConstraint('duplicate-handle', 'The handle ' + id + ' has more than one meaning.');
    usedIds.add(id);
  }
  const axes = new Set<string>();
  for (const measure of program.measures) {
    if (measure.axis && (measure.scope !== 'finished' || axes.has(measure.axis)))
      throw new CadConstraint('measure-axis', 'Use one finished landmark measure per named envelope axis.', { operation: measure.id });
    if (measure.axis) axes.add(measure.axis);
    if (state.mm(measure.targetMm) <= 0)
      throw new CadConstraint('measure-target', 'A target distance must be positive.', { operation: measure.id });
    if ((measure.scope === 'body' || measure.scope === 'cut' || measure.outline) && measure.terms.length ||
        measure.outline && !['finished','component'].includes(measure.scope) ||
        (measure.scope === 'cut') !== Boolean(measure.cut))
      throw new CadConstraint('measure-scope', 'Use a body target, a cut extent, a stitch outline extent, or walked landmark terms.', { operation: measure.id });
    if (measure.cut) state.piece(measure.cut.piece);
    if (measure.outline) state.piece(measure.outline.piece);
    if (measure.scope !== 'body' && measure.scope !== 'cut' && !measure.outline && !measure.terms.length)
      throw new CadConstraint('measure-landmark', 'A component or finished measurement needs physical landmarks.', { operation: measure.id });
    for (const edge of measure.terms) state.edge(edge.edge);
    if (new Set(measure.takeUp ?? []).size !== (measure.takeUp?.length ?? 0))
      throw new CadConstraint('measure-take-up', 'A shaping operation may only contribute once to a measurement.', { operation: measure.id });
    for (const id of measure.takeUp ?? []) {
      const feature = state.reports.get(id);
      if (!feature?.takeUpMm || !feature.edges?.every(edge => measure.terms.some(term =>
        (feature.sharedDart ? term.edge.piece === edge.piece && term.edge.edge === edge.edge : handleKey(term.edge) === handleKey(edge)) && (term.multiplier ?? 1) === 1)))
        throw new CadConstraint('measure-take-up', 'The shaping operation ' + id + ' must be on the measured rail.', { operation: measure.id });
    }
  }
  const design: Design = {
    version: 1, kernel: program, joins: [], finishes: [],
    panels: [...state.pieces.values()].map(({ definition, geometry }) => ({
      id: definition.id, label: definition.label.slice(0, 68), material: state.materials.get(definition.material)!.group,
      quantity: definition.quantity, mirror: definition.mirror, form: { kind: 'outline', geometry },
    })),
  };
  return { design, state, program, joints, finishes, membership };
}

export type LoweredKernel = ReturnType<typeof lowerCadProgram>;

function normalize(cut: ResolvedCut, point: Point) {
  return pt(point.x - cut.origin.x, point.y - cut.origin.y);
}

export function applyKernelCut(kernel: LoweredKernel, piece: PatternPiece) {
  const cut = kernel.state.piece(piece.pieceKey);
  const material = kernel.state.materials.get(cut.definition.material)!;
  piece.materialGroup = material.label;
  if (material.widthMm !== undefined) {
    piece.stockWidthMm = kernel.state.mm(material.widthMm);
    if (piece.stockWidthMm < 250 || piece.stockWidthMm > 3500)
      throw new CadConstraint('stock-width','Usable stock width must be between 250 and 3500 mm.', {piece:piece.pieceKey});
  }
  piece.directionalNap = material.nap;
  piece.materialColor = material.color;
  piece.materialSpec = material.label + (material.nap ? ' · directional nap' : '') + ((material.stretchAcross ?? 0) > 0 ? ' · cross-grain stretch' : '');
  if (cut.grain) {
    piece.grainlineStart = normalize(cut, cut.grain[0]);
    piece.grainlineEnd = normalize(cut, cut.grain[1]);
  }
  if (cut.definition.foldEdge) {
    const range = kernel.state.edge({ piece: piece.pieceKey, copy: 0, edge: cut.definition.foldEdge });
    if (range.mark || Math.abs(range.length - Math.hypot(range.at(1).x - range.at(0).x, range.at(1).y - range.at(0).y)) > .05)
      throw new CadConstraint('fold-axis', 'The cut-on-fold handle must be a straight boundary.', { piece: piece.pieceKey });
    const start = range.at(0), end = range.at(1);
    const dx = end.x - start.x, dy = end.y - start.y;
    if (Math.abs(dx) > .001 && Math.abs(dy) > .001)
      throw new CadConstraint('fold-axis', 'Orient the fold along a vertical or horizontal layout axis.', { piece: piece.pieceKey });
    const sides = cut.points.map(p => dx * (p.y - start.y) - dy * (p.x - start.x));
    if (Math.min(...sides) < -.001 && Math.max(...sides) > .001)
      throw new CadConstraint('fold-axis', 'The entire half-piece must lie on one side of its fold line.', { piece: piece.pieceKey });
    piece.foldEdgeStart = normalize(cut, start);
    piece.foldEdgeEnd = normalize(cut, end);
    piece.cutOnFold = true;
    if (piece.gradedContours[0]) Object.assign(piece.gradedContours[0], { foldEdgeStart: piece.foldEdgeStart, foldEdgeEnd: piece.foldEdgeEnd });
  }
  if (piece.gradedContours[0]) Object.assign(piece.gradedContours[0], { grainlineStart: piece.grainlineStart, grainlineEnd: piece.grainlineEnd });
}

const prepareFold = 'Place half-patterns on the fabric fold';
const finishTitle = (id: string) => 'Finish ' + id;
const joinTitle = (id: string) => 'Join ' + id;
const turningTitle = (id: string) => 'Turn through ' + id;
const featureTitle = (id: string) => 'Prepare ' + id;

export function kernelInstructions(kernel: LoweredKernel, nominalAllowance: number, pieces: PatternPiece[]) {
  const steps: AssemblyStep[] = [];
  const step = (title: string, instruction: string, pieceKeysUsed: string[]) => {
    steps.push({ title, instruction, pieceKeysUsed: [...new Set(pieceKeysUsed)], stepNumber: steps.length + 1,
      piecesUsed: pieceKeysUsed.map(id => pieces.find(piece => piece.pieceKey === id)!.name), diagramSvg: '' });
  };
  const describe = (ref: EdgeHandle) => kernel.state.piece(ref.piece).definition.label + ' (copy ' + (ref.copy + 1) + ', ' + ref.edge + ')';
  step('Cut and transfer marks', 'Print at actual size, check the calibration marks and cut the listed copies. Transfer the labelled marks to the wrong side.', pieces.map(piece => piece.pieceKey));
  const folded = pieces.filter(piece => piece.cutOnFold);
  if (folded.length) step(prepareFold, 'Place the printed fold line against the fabric fold. Keep the fold intact when cutting and unfold the cut piece before assembling.', folded.map(piece => piece.pieceKey));
  for (const feature of kernel.state.reports.values())
    if (feature.instruction && feature.stage!=='after-joins') step(featureTitle(feature.id),feature.instruction,feature.pieces);
  for (const finish of kernel.finishes) {
    const text = { finish: 'Finish the raw edge using a stitch appropriate to the material.', bind: 'Wrap the raw edge in the specified binding and secure it without stretching the edge.',
      hem: 'Turn at the printed stitch line and secure the hem without stretching the cloth.', open: 'Finish the edge and keep it open for the indicated access.' }[finish.kind];
    step(finishTitle(finish.id), describe(finish.edge) + '. ' + text, [finish.edge.piece]);
  }
  for (const joint of kernel.joints) {
    const start = 'Match the registered marks on ' + describe(joint.a) + ' and ' + describe(joint.b) + '. ';
    const orientation = joint.orientation === 'same' ? 'Align starts and ends.' : 'Align the start of either edge to the end of the other.';
    const sewing = joint.zipper ? 'Install the closure between the registered stops. Sew any marked shoulder seams beyond the stops, leaving the teeth unobstructed.'
      : joint.kind === 'overlay' ? 'Baste the marked backing or overlay in place before surrounding seams.'
      : joint.kind === 'hardware' || joint.kind === 'removable' ? 'Engage the registered fasteners. Check that the overlap closes and opens freely.'
      : joint.kind === 'fold' ? 'Fold the marked rails together and secure the fold.'
      : 'Sew right sides together along the printed stitch lines. The default seam allowance is ' + nominalAllowance + ' mm.';
    const zip = joint.zipper && ' Baste the ' + kernel.state.mm(joint.zipper.teethMm) + ' mm ' + joint.zipper.style +
      ' zipper tape to the marked rails. Use a zipper foot. Check both stops and test the slider before closing adjoining seams.';
    const ease = joint.mode && joint.mode !== 'match' ? ' ' + joint.mode + ' the indicated run evenly between matched stations.' : '';
    const gap = joint.openingMm === undefined ? '' : ' Leave the marked ' + kernel.state.mm(joint.openingMm) + ' mm turning gap open.';
    step(joinTitle(joint.id), (joint.instruction ?? start + orientation + ' ' + sewing) + (zip ?? '') + ease + gap, [joint.a.piece, joint.b.piece]);
  }
  for (const feature of kernel.state.reports.values())
    if (feature.instruction && feature.stage==='after-joins') step(featureTitle(feature.id),feature.instruction,feature.pieces);
  for (const joint of kernel.joints.filter(joint => joint.openingMm !== undefined)) {
    const group = kernel.membership.owners.get(keyOf(joint.a))!;
    const filled = kernel.membership.rootDefinitions.get(group)?.construction==='padded';
    step(turningTitle(joint.id), 'Turn through the marked gap. ' + (filled ? 'Insert filling in small amounts without straining the seams. ' : '') +
      'Check the shape and alignment, then close the folded gap with small hand stitches.', [joint.a.piece, joint.b.piece]);
  }
  return steps;
}

function mapRef(kernel: LoweredKernel, pieces: Map<string, PatternPiece>, handle: EdgeHandle): ConstructionRef {
  const edge = kernel.state.edge(handle);
  const { piece: id, copy } = handle;
  if (edge.mark) return line(id, copy, edge.mark.points.map(point => normalize(edge.piece, point)));
  const a = edge.piece.ranges.get(edge.chain[0].edge.id)!, b = edge.piece.ranges.get(edge.chain.at(-1)!.edge.id)!;
  const complete = rim(id, copy, a.start, b.end);
  const n = edge.piece.points.length;
  if (!edge.span || (edge.span.from === undefined && edge.span.to === undefined)) return complete;
  const piece = pieces.get(id)!;
  const start = locateRef(complete, piece, edge.span.from ?? 0).index % n;
  const end = edge.span.to === undefined || edge.span.to === 1 ? b.end : locateRef(complete, piece, edge.span.to).index % n;
  return rim(id, copy, start, end);
}

export function declareKernel(kernel: LoweredKernel, g: GraphBuilder) {
  const { state, program } = kernel;
  const pieces = new Map(g.pieces.map(piece => [piece.pieceKey, piece]));
  const ref = (handle: EdgeHandle) => mapRef(kernel, pieces, handle);
  g.data.finishedItems = [...kernel.membership.roots.values()];
  g.data.guideMarks = [];
  g.data.allowances = [];
  const openings = new Map<string, number[]>();
  const registerOpening = (id: string, piece: Instance, refs: ConstructionRef[], minimum: number, step: string) => {
    const root = kernel.membership.owners.get(keyOf(piece))!;
    const sizes = openings.get(root) ?? [];
    sizes.push(minimum);
    openings.set(root, sizes);
    g.opening(id, refs, minimum, step);
  };
  for (const [id, cut] of state.pieces) {
    const count = cutInstances(cut.definition);
    for (const mark of cut.marks.values()) {
      for (const copy of mark.copy === undefined ? Array.from({ length: count }, (_, i) => i) : [mark.copy]) {
        const marker = ref({ piece: id, copy, edge: mark.id });
        if (marker.kind !== 'line') throw Error('Guide mark is not registered on a physical line.');
        const kind=mark.type==='opening' || mark.type==='slit' || mark.type==='hem-fold'?mark.type:'placement';
        g.data.guideMarks.push({ref:marker,kind,label:mark.label??(mark.type==='slit'?'Cut after stitching · '+mark.id:mark.id)});
      }
    }
    for (const allowance of cut.definition.allowances ?? []) {
      const mm = state.mm(allowance.mm), region = ref({ piece: id, copy: 0, edge: allowance.edge });
      if (mm < 0 || mm > 75 || region.kind !== 'rim')
        throw new CadConstraint('allowance-range', 'Allowances require a boundary interval and a value from 0 to 75 mm.', { piece: id });
      g.data.allowances.push({ ref: region, mm });
    }
    if (cut.definition.foldEdge) for (let copy = 0; copy < count; copy++)
      g.finish(ref({ piece: id, copy, edge: cut.definition.foldEdge }), 'fold', 'Fabric fold', prepareFold, 0);
  }
  for (const feature of state.reports.values()) {
    for (const hem of feature.autoHems ?? []) g.finish(ref(hem.edge),'hem',feature.id,featureTitle(feature.id),hem.mm);
    if (feature.allowance) {
      const defined = feature.allowance;
      g.finish(ref(defined.edge), 'hem', feature.id, featureTitle(feature.id), defined.mm);
    }
    if (feature.opening) {
      const physicalOpening = ref(feature.opening);
      // A patch pocket opening is access to the pocket. It does not supply a
      // turning path into an enclosing shell.
      g.opening(feature.id + ' access', [physicalOpening], g.length(physicalOpening), featureTitle(feature.id));
    }
    if (feature.dart) {
      const { edge, leg1, leg2, tip } = feature.dart, piece = state.piece(edge.piece);
      const cut = pieces.get(edge.piece)!;
      const copies = feature.sharedDart ? Array.from({length:cut.cutQty * (cut.cutOnFold ? 2 : 1)},(_,copy)=>copy) : [edge.copy];
      for (const copy of copies)
        g.join(copy ? feature.id + ' copy ' + (copy+1) : feature.id,
          line(edge.piece, copy, [normalize(piece, leg1), normalize(piece, tip)]),
          line(edge.piece, copy, [normalize(piece, leg2), normalize(piece, tip)]), featureTitle(feature.id),
          { overlay: 'both', orientation: 'same', mechanics: 'match' });
    }
  }
  for (const finish of kernel.finishes) {
    const edge = ref(finish.edge);
    g.finish(edge, finish.kind === 'bind' ? 'finish' : finish.kind === 'open' ? 'opening' : finish.kind, finish.id, finishTitle(finish.id));
    if (finish.kind === 'open') registerOpening(finish.id, finish.edge, [edge], g.length(edge), finishTitle(finish.id));
  }
  for (const joint of kernel.joints) {
    const a = ref(joint.a), b = ref(joint.b), step = joinTitle(joint.id), mode = joint.mode ?? 'match';
    const connection = joint.kind === 'overlay' || joint.kind === 'removable' || joint.kind === 'hardware' ? joint.kind : undefined;
    const options = {
      orientation: joint.orientation, easeRatio: joint.ratio ?? 1, mechanics: mode, toleranceMm: joint.toleranceMm,
      registerEnds: true, correspondence: joint.correspondence, connection,
      overlay: joint.kind === 'overlay' && b.kind === 'rim' ? 'b' as const : connection && connection !== 'overlay' ? 'both' as const : undefined,
      insertion: mode !== 'match' ? mode + ' between registered stations' : undefined,
    };
    const centeredZipper = joint.zipper?.center !== undefined && g.length(a) - state.mm(joint.zipper.teethMm) > 1;
    if (joint.openingMm === undefined && !centeredZipper) {
      g.join(joint.id, a, b, step, options);
      if (joint.zipper) registerOpening(joint.id + ' zipper', joint.a, [a], state.mm(joint.zipper.teethMm) - 1, step);
      continue;
    }
    if (a.kind !== 'rim' || b.kind !== 'rim') throw Error('A seam opening needs two physical rim intervals.');
    const gap = state.mm(joint.zipper?.teethMm ?? joint.openingMm!);
    const center = joint.zipper?.center ?? .5;
    const halfA=gap/(2*g.length(a)),halfB=centeredZipper?gap/(2*g.length(b)):halfA;
    const lo = center-halfA, hi = center+halfA;
    const lowB=center-halfB, highB=center+halfB;
    const slice = (r: ResolvedRim, from: number, to: number) => {
      const n = g.p(r.piece).verticesMm.length;
      return rim(r.piece, r.copy, from === 0 ? r.start : g.index(r, from) % n, to === 1 ? r.end : g.index(r, to) % n);
    };
    const paired = (from: number, to: number) => slice(b, ...(joint.orientation === 'same' ? [from, to] : [1 - to, 1 - from]) as [number, number]);
    const intervalOptions = { ...options, correspondence: undefined };
    g.join(joint.id + ' start', slice(a, 0, lo), paired(0, lowB), step, intervalOptions);
    g.join(joint.id + ' end', slice(a, hi, 1), paired(highB, 1), step, intervalOptions);
    const opening = slice(a, lo, hi);
    if (centeredZipper) {
      const opposing=paired(lowB,highB);
      g.join(joint.id,opening,opposing,step,intervalOptions);
      registerOpening(joint.id+' zipper',joint.a,[opening],gap,step);
    } else {
      g.join(joint.id + ' close', opening, paired(lowB, highB), turningTitle(joint.id), intervalOptions);
      registerOpening(joint.id + ' gap', joint.a, [opening], gap, turningTitle(joint.id));
    }
  }
  for (const measure of program.measures) {
    if (measure.scope === 'body') continue;
    const takeUpMm = (measure.takeUp ?? []).reduce((sum, id) => {
      const feature=state.reports.get(id)!;
      const count=feature.sharedDart ? measure.terms.filter(term=>feature.edges?.some(edge=>
        term.edge.piece===edge.piece && term.edge.edge===edge.edge && (term.multiplier ?? 1)===1)).length : 1;
      return sum + (feature.takeUpMm ?? 0)*count;
    }, 0);
    g.data.measures.push({ label: measure.label, targetMm: state.mm(measure.targetMm), toleranceMm: measure.toleranceMm,
      comparison: 'exact', terms: measure.terms.map(term => ({ ref: ref(term.edge), factor: term.multiplier })), takeUpMm,
      ...(measure.cut && {cutSpan:measure.cut}),...(measure.outline && {span:measure.outline}) });
  }
  for (const [id,members] of kernel.membership.roots) {
    const assembly=kernel.membership.rootDefinitions.get(id)!;
    if (assembly.construction!=='padded') continue;
    const minWidths = members.map(member => {
      const p = g.p(member.piece), stock = state.materials.get(state.piece(member.piece).definition.material)!;
      return { width: Math.min(p.widthMm, p.heightMm), thickness: stock.thicknessMm ?? .5 };
    });
    const minimum = Math.min(95, Math.max(16, Math.max(...minWidths.map(part => part.width * .24 + 8 * part.thickness))));
    if (!(openings.get(id) ?? []).some(size => size + .01 >= minimum))
      g.block(assembly.label + ' needs a turning or filling access of at least ' + Math.ceil(minimum) + ' mm for the specified cuts and material.');
  }
}

export function kernelNotions(kernel: LoweredKernel) {
  return [
    ...[...kernel.state.reports.values()].flatMap(feature => feature.hardware
      ? [{ ...feature.hardware, quantity: String(feature.hardware.quantity) }] : []),
    ...kernel.joints.flatMap(joint => joint.zipper ? [{
      item: joint.zipper.style + ' zipper', spec: kernel.state.mm(joint.zipper.teethMm) + ' mm usable teeth', quantity: '1',
    }] : []),
    ...(kernel.program.assemblies.some(group => group.construction === 'padded')
      ? [{ item: 'Stuffing', spec: 'Washable loose fiber fill', quantity: 'Fill without straining the stitch lines' }] : []),
  ];
}

export function inspectCadProgram(kernel: LoweredKernel, graph?: GraphBuilder['data'], pieces: PatternPiece[] = [],
  offset?: (piece: PatternPiece) => Point[]) {
  const shapes = new Map(pieces.map(piece => [piece.pieceKey, piece]));
  const cutExtent = ({piece:id,axis}:NonNullable<GraphBuilder['data']['measures'][number]['cutSpan']>) => {
    const piece=shapes.get(id)!;
    const points=(piece.seamAllowanceVerticesMm?.length ? piece.seamAllowanceVerticesMm : offset?.(piece)) ?? [];
    const coords=points.map(point=>axis==='width' ? point.x : point.y);
    return coords.length ? Math.max(...coords)-Math.min(...coords) : NaN;
  };
  const measuredDefinitions = kernel.program.measures.filter(entry=>entry.scope!=='body');
  const measured = graph?.measures.map((measure,i) => ({
    id: measuredDefinitions[i]?.id,
    label: measure.label, expected: measure.targetMm, tolerance: measure.toleranceMm,
    actual: measure.cutSpan ? cutExtent(measure.cutSpan) : measure.span ?
      shapes.get(measure.span.piece)![measure.span.axis==='width'?'widthMm':'heightMm'] :
      measure.terms.reduce((total, term) => total + measureRef(term.ref, shapes.get(term.ref.piece)!) * (term.factor ?? 1), 0) - (measure.takeUpMm ?? 0),
  })) ?? [];
  const compiledJoins = new Set(graph?.joins.map(joint=>joint.id));
  const backedHandles = new Set([
    ...kernel.state.pieces.keys(), ...kernel.state.reports.keys(),
    ...(graph?.finishedItems?kernel.program.assemblies.filter(group=>group.purpose==='finished').map(group=>group.id):[]),
    ...kernel.joints.filter(joint=>compiledJoins.has(joint.id) ||
      ['start','end','close'].every(part=>compiledJoins.has(joint.id+' '+part))).map(joint=>joint.id),
    ...kernel.finishes.map(finish => finish.id),
    ...kernel.program.measures.filter(measure => {
      const result = measured.find(result => result.id === measure.id);
      return result && Math.abs(result.actual - result.expected) <= measure.toleranceMm;
    }).map(measure => measure.id),
  ]);
  return {
    revision: kernel.program.revision,
    pieces: [...kernel.state.pieces.values()].map(piece => ({
      id: piece.definition.id, quantity: piece.definition.quantity, material: piece.definition.material,
      edges: [...piece.ranges.keys(), ...piece.intervals.keys()].map(edge => ({
        edge, lengthMm: kernel.state.edge({ piece: piece.definition.id, copy: 0, edge }).length,
      })),
      marks: [...piece.marks.keys()],
    })),
    features: [...kernel.state.reports.values()],
    joints: kernel.joints.map(joint => ({ id: joint.id, aMm: kernel.state.edge(joint.a).length, bMm: kernel.state.edge(joint.b).length })),
    measurements: measured,
    gaps: (kernel.program.evidence ?? []).flatMap(request => {
      const missing = request.handles.filter(handle => !backedHandles.has(handle));
      return missing.length ? [{ id: request.id, label: request.label, missing }] : [];
    }),
  };
}
