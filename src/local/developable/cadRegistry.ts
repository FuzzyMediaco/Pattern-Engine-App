import type { z } from 'zod';
import { containsPlacement } from '../surfaceContainment';
import { developTube } from './forms';
import { fittedPanel } from './fit';
import { computePolygonAreaSigned } from '../geometryTools';
import { cadOperations, type CadCut, type CadProgram, type CadTool, type EdgeHandle } from './cadProgramSchema';
import { mapOutline } from './cadCurves';
import { CadConstraint, CadState, uniqueById, type FeatureEvidence } from './cadState';
import { distance, pt, type Edge, type Point } from './geometry';
import { loftCircumferenceLoss, loftSchema, unfoldLoft } from './loft';
import { bodice, outline, setInSleeve, straight } from './setInBlock';

type Operation<K extends CadTool['op']> = Extract<CadTool, { op: K }>;
type OperationResult = Omit<FeatureEvidence, 'id' | 'operation'>;

function positive(value: number, name: string, minimum: number, maximum: number) {
  if (value < minimum || value > maximum)
    throw new CadConstraint('feature-dimension', name + ' must be between ' + minimum + ' and ' + maximum + ' mm.', { actual: value });
  return value;
}

function rail(state: CadState, handle: EdgeHandle) {
  const edge = state.edge(handle), a = edge.at(0), b = edge.at(1), length = edge.length;
  if (edge.mark || Math.abs(length - distance(a, b)) > .05 || length < 4)
    throw new CadConstraint('straight-boundary-required', 'Use a straight exposed edge for this operation.', {
      piece: handle.piece, repair: ['select an existing straight interval', 'draft a custom feature for this curve'],
    });
  const ux = (b.x - a.x) / length, uy = (b.y - a.y) / length;
  const direction = Math.sign(computePolygonAreaSigned(edge.piece.points));
  return {
    ...edge,
    position: (distanceMm: number, insideMm: number) =>
      pt(a.x + ux * distanceMm - uy * insideMm * direction, a.y + uy * distanceMm + ux * insideMm * direction),
  };
}

function define<K extends CadTool['op']>(
  op: K,
  consumes: (command: Operation<K>) => string[],
  produces: (command: Operation<K>) => CadCut[],
  execute: (state: CadState, command: Operation<K>) => OperationResult,
) {
  return {
    schema: cadOperations[op],
    consumes,
    produces,
    execute(state: CadState, command: Operation<K>) {
      const result = { id: command.id, operation: op, ...execute(state, command) };
      state.reports.set(command.id, result);
      return result;
    },
    inspect(state: CadState, id: string) {
      const result = state.reports.get(id);
      return result?.operation === op ? structuredClone(result) : undefined;
    },
  };
}

const transform = define('transform', command => [command.source], command => [command.output], (state, command) => {
  const source = state.piece(command.source);
  const angle = (command.angleDegrees ?? 0) * Math.PI / 180, c = Math.cos(angle), s = Math.sin(angle);
  const dx = state.mm(command.dx ?? 0), dy = state.mm(command.dy ?? 0), reflect = command.reflect ? -1 : 1;
  const scaleX = command.scaleX ?? 1, scaleY = command.scaleY ?? 1;
  if (scaleX !== scaleY && source.geometry.edges.some(edge=>edge.kind==='arc'))
    throw new CadConstraint('arc-grade','Use equal grading factors on circular arcs or draft a new shaped curve.',{piece:command.source});
  const map = (p: Point) => pt(reflect * scaleX * p.x * c - scaleY * p.y * s + dx, reflect * scaleX * p.x * s + scaleY * p.y * c + dy);
  const output = state.addCut(command.output, mapOutline(source.geometry, map, !!command.reflect), [...source.intervals.values()]);
  if (!output.grain && source.grain) output.grain = [map(source.grain[0]), map(source.grain[1])];
  for (const mark of source.marks.values()) {
    if (mark.copy === undefined) state.addMark(command.output.id, { ...mark, points: mark.points.map(map) });
  }
  return { pieces: [command.output.id], lengthMm: Math.abs(computePolygonAreaSigned(output.points)) ** .5 };
});

const layer = define('layer', command => [command.source], command => [command.output], (state, command) => {
  const source = state.piece(command.source);
  const output = state.addCut(command.output, source.geometry, [...source.intervals.values()]);
  if (!output.grain && source.grain) output.grain = structuredClone(source.grain);
  return {
    pieces: [command.output.id], details: command.role,
    instruction: 'Cut the ' + command.role + ' separately and transfer registered marks. Align it to the matching stitch geometry before the layers are joined.',
  };
});

const span = define('span', command => [command.piece], () => [], (state, command) => {
  state.addInterval(command.piece, command.interval);
  const edge = { piece: command.piece, copy: 0, edge: command.interval.id };
  return { pieces: [command.piece], edges: [edge], lengthMm: state.edge(edge).length };
});

const strip = define('strip', command => [command.edge.piece], command => [command.output], (state, command) => {
  const host = state.edge(command.edge);
  const length = positive(host.length + state.mm(command.endEaseMm ?? 0), 'Strip length', 10, 9000);
  const width = positive(state.mm(command.widthMm), 'Strip width', 8, 1800);
  const id = command.output.id;
  if (command.style === 'facing' && Math.abs(distance(host.at(0), host.at(1)) - host.length) > .1)
    throw new CadConstraint('curved-facing-required', 'A fitted curved edge needs a shaped facing. Draft its contour from the same curves.', { piece: command.edge.piece });
  state.addCut(command.output, outline(pt(0, 0), [
    straight('attach', pt(length, 0)), straight('end', pt(length, width)),
    straight('return', pt(0, width)), straight('start', pt(0, 0)),
  ]));
  if (['binding', 'piping', 'casing'].includes(command.style))
    state.addMark(id, { id: 'longFold', type: 'fold', points: [pt(0, width / 2), pt(length, width / 2)] });
  return {
    pieces: [id], edges: [{ piece: id, copy: 0, edge: 'attach' }], lengthMm: length,
    marks: ['binding', 'piping', 'casing'].includes(command.style) ? ['longFold'] : undefined,
    ...(command.style === 'piping' && { hardware:{item:'Piping cord',spec:length+' mm to the measured rail',quantity:1} }),
    instruction: command.style === 'piping'
      ? 'Fold the strip around the piping cord along the registered center line. Baste beside the cord and sew with a zipper foot, matching the marked attachment rail.'
      : 'Cut the ' + command.style + ' to the printed size. Align its named attachment edge to the marked host edge.',
  };
});

const tube = define('tube', () => [], command => [command.output], (state, command) => {
  const large = positive(state.mm(command.largeDiameterMm), 'Large rim diameter', 20, 1800);
  const small = positive(state.mm(command.smallDiameterMm), 'Small rim diameter', 0, large);
  const length = positive(state.mm(command.axialLengthMm), 'Axial length', 15, 2500);
  const geometry = developTube(large, small, length);
  const id = command.output.id;
  state.addCut(command.output, geometry, [
    { id:'largeRim', first:'largeRimA', last:'largeRimB' },
    ...(small ? [{ id:'smallRim', first:'smallRimA', last:'smallRimB' }] : []),
  ]);
  return { pieces:[id], edges: ['largeRim', ...(small ? ['smallRim'] : []), 'seamStart', 'seamEnd'].map(edge => ({piece:id,copy:0,edge})),
    lengthMm:Math.hypot(length,(large-small)/2), details:'Developable circular section with measured rims.' };
});

const perimeterBand = define('perimeter-band', command => [command.source], command => [command.output], (state, command) => {
  const source = state.piece(command.source), width = positive(state.mm(command.widthMm), 'Sidewall depth', 10, 1800);
  const edges = source.geometry.edges.map(edge => ({id:edge.id, length:state.edge({piece:command.source,copy:0,edge:edge.id}).length}));
  if (edges.length > 59) throw new CadConstraint('band-detail','The perimeter band supports up to 59 distinct sewn sections.');
  const near: Edge[] = [], far: Edge[] = [];
  let along = 0;
  for (const [i, edge] of [...edges].reverse().entries()) {
    far.unshift(straight('far' + (edges.length - i), pt(along, width)));
    along += edge.length;
    near.push(straight('near' + (edges.length - i), pt(along, 0)));
  }
  const contour = outline(pt(0, 0), [...near, straight('seamEnd', pt(along, width)), ...far, straight('seamStart', pt(0, 0))]);
  const piece = state.addCut(command.output, contour);
  if (!piece.grain) piece.grain = [pt(along * .2, width / 2), pt(along * .8, width / 2)];
  const handles = edges.flatMap((_, i) => ['near', 'far'].map(side => ({piece:command.output.id,copy:0,edge:side+(i+1)})));
  return { pieces:[command.output.id], edges:handles, lengthMm:along,
    details:'Near and far stations match the source perimeter in the order of its outline edges, starting at 1.' };
});

const joinEdges = define('join-edges', command=>[command.a,command.b], () => [], (state, command) => {
  if (command.opening && command.zipper?.edge === command.opening.edge)
    throw new CadConstraint('join-access','Register a zipper or a turning gap on a rail. They need separate locations.');
  if ([command.opening?.edge,command.zipper?.edge].some(edge=>edge && !command.pairs.some(pair=>pair.a===edge)))
    throw new CadConstraint('join-access','The named opening must be on a rail in this operation.');
  const automaticJoints = command.pairs.map((pair,i) => {
    const a = {piece:command.a,copy:command.aCopy,edge:pair.a}, b = {piece:command.b,copy:command.bCopy,edge:pair.b};
    state.edge(a);
    state.edge(b);
    return {
      id:command.id.slice(0,39)+'-rail'+(i+1), a, b, kind:command.kind, orientation:command.orientation,
      ...(command.opening?.edge===pair.a && {openingMm:command.opening.mm}),
      ...(command.zipper?.edge===pair.a && {zipper:{style:command.zipper.style,teethMm:command.zipper.teethMm}}),
    };
  });
  return {pieces:[...new Set([command.a,command.b])],edges:automaticJoints.flatMap(joint=>[joint.a,joint.b]),automaticJoints};
});

const finishEdges = define('finish-edges', command=>[command.piece], () => [], (state, command) => {
  const cut=state.piece(command.piece,command.copy??0);
  const count=cut.definition.quantity*(cut.definition.foldEdge ? 2 : 1);
  const copies=command.copy===undefined?Array.from({length:count},(_,copy)=>copy):[command.copy];
  const edges=copies.flatMap(copy=>command.edges.map(edge=>({piece:command.piece,copy,edge})));
  const automaticFinishes=edges.map((edge,i)=>{
    if(state.edge(edge).mark) throw new CadConstraint('finish-interior','Finish an actual raw boundary, not an interior guide.');
    return {id:command.id.slice(0,39)+'-edge'+(i+1),edge,kind:command.treatment};
  });
  return {pieces:[command.piece],edges,automaticFinishes};
});

const skirtPanel = define('skirt-panel', () => [], command => [command.output], (state, command) => {
  const finishedWaist = positive(state.mm(command.finishedWaistMm), 'Finished waist arc', 50, 900);
  const finishedHip = positive(state.mm(command.finishedHipMm), 'Finished hip arc', 65, 1200);
  const hem = positive(state.mm(command.hemMm), 'Hem arc', 65, 1400);
  const length = positive(state.mm(command.lengthMm), 'Skirt length', 240, 1500);
  const hipDrop = positive(state.mm(command.hipDropMm), 'Hip drop', 75, length - 40);
  const dartIntake = positive(state.mm(command.dartIntakeMm), 'Waist dart intake', 5, 70);
  const dartDepth = positive(state.mm(command.dartDepthMm), 'Waist dart depth', dartIntake, hipDrop - 8);
  const opening = positive(state.mm(command.openingMm), 'Fastener rail', 30, length - 30);
  const fitted = fittedPanel({ finishedWaist, finishedHip, hem, length, hipDrop, dartIntake, dartDepth, opening,
    kind:'fitted-panel' });
  const id = command.output.id;
  state.addCut(command.output, fitted.geometry, [{ id:'waist', first:'waistStart', last:'waistEnd' }]);
  state.addMark(id, { id:'dart', type:'fold', points:[fitted.dart.leg1, fitted.dart.tip, fitted.dart.leg2] });
  state.addMark(id, { id:'hipLine', type:'placement', points:[pt(0, hipDrop), pt(finishedHip, hipDrop)] });
  return { pieces:[id], marks:['dart','hipLine'], takeUpMm:dartIntake, edges:[{piece:id,copy:0,edge:'waist'}],
    dart:{...fitted.dart,edge:{piece:id,copy:0,edge:'waist'}},sharedDart:true,
    instruction:'Close the marked waist dart with right sides together, checking both legs meet. Press the dart toward the center.' };
});

const patchPocket = define('patch-pocket', command => [command.source,command.host], () => [], (state, command) => {
  const pocket = state.piece(command.source, command.pocketCopy), host = state.piece(command.host, command.hostCopy);
  if (command.source === command.host || !!pocket.definition.foldEdge || !!host.definition.foldEdge
      || (pocket.definition.mirror && command.pocketCopy%2) || (host.definition.mirror && command.hostCopy%2))
    throw new CadConstraint('pocket-placement','Draft pocket placement on an explicit full-size, non-reflected template.');
  const offset = state.point(command.location);
  const move = (p:Point) => pt(p.x - pocket.origin.x + offset.x, p.y - pocket.origin.y + offset.y);
  const border = pocket.points.map(move);
  if (!containsPlacement(host.points, [...border,border[0]], .05))
    throw new CadConstraint('pocket-containment','The pocket stitch outline has to fit entirely inside the host fabric.',{piece:command.host});
  const opening = {piece:command.source,copy:command.pocketCopy,edge:command.openingEdge};
  const lip = positive(state.mm(command.lipMm),'Pocket turn-under',6,36);
  const mouth = rail(state, opening);
  if (mouth.span || mouth.length < 30 || !containsPlacement(pocket.points, [mouth.position(4,lip),mouth.position(mouth.length-4,lip)],.1))
    throw new CadConstraint('pocket-access','Use a clear, straight mouth at least 30 mm long with room to turn the lip.',{piece:command.source});
  const marks: string[] = [];
  const automaticJoints = pocket.geometry.edges.filter(item=>item.id!==command.openingEdge).map(({id},i)=>{
    const a = {piece:command.source,copy:command.pocketCopy,edge:id}, along = state.edge(a);
    const range = pocket.ranges.get(id)!;
    const count = Math.max(2,Math.min(48,range.end-range.start+1));
    const mark = command.id + 'Seat' + (i+1);
    state.addMark(command.host,{id:mark,copy:command.hostCopy,type:'placement',
      points:Array.from({length:count},(_,j)=>move(along.at(j/(count-1))))});
    marks.push(mark);
    return {
      id:command.id.slice(0,40)+'-rail'+(i+1), kind:'overlay' as const, a,
      b:{piece:command.host,copy:command.hostCopy,edge:mark}, orientation:'same' as const, after:[command.id],
      instruction:'Align the turned pocket edge to the marked line and edgestitch. Keep the pocket mouth open.',
    };
  });
  return {pieces:[command.source,command.host],marks,edges:[opening],lengthMm:mouth.length,automaticJoints,opening,
    allowance:{edge:opening,mm:lip,hem:true,turns:1},
    instruction:'Finish the raw pocket mouth, turn the allowance under and edgestitch it. Turn in the remaining allowances to the stitch lines, then align the pocket to the host placement marks.'};
});

const bodiceBlock = define('bodice', () => [], command => [command.front, command.back], (state, command) => {
  const chest = positive(state.mm(command.chestMm), 'Body chest', 450, 2500);
  const ease = positive(state.mm(command.easeMm), 'Finished chest ease', 0, 400);
  const halfShoulder = positive(state.mm(command.shoulderMm), 'Shoulder width', 220, 700) / 2;
  const shellLength = positive(state.mm(command.lengthMm), 'Body length', 290, 1550);
  const underarm = positive(state.mm(command.armholeDepthMm), 'Armhole depth', 130, shellLength - 105);
  const neckWidth = positive(state.mm(command.neckWidthMm), 'Half neckline width', 40, halfShoulder - 30);
  const neckDrop = positive(state.mm(command.frontNeckDropMm), 'Front neckline drop', 18, underarm - 30);
  const backNeckDrop = positive(state.mm(command.backNeckDropMm), 'Back neckline drop', 6, underarm - 30);
  const quarterChest = (chest + ease) / 4;
  if (quarterChest < halfShoulder - 35)
    throw new CadConstraint('bodice-proportions', 'The chest and shoulder measurements are not compatible with this set-in block.');
  const formed = bodice({ halfShoulder, neckWidth, neckDrop, backNeckDrop, shoulderDrop: 25, underarm,
    quarterChest, quarterHem: quarterChest, shellLength });
  state.addCut(command.front, formed.front);
  state.addCut(command.back, formed.back);
  state.addMark(command.front.id, { id: 'chestLine', type: 'placement', points: [pt(0, underarm), pt(quarterChest, underarm)] });
  state.addMark(command.back.id, { id: 'chestLine', type: 'placement', points: [pt(-quarterChest, underarm), pt(quarterChest, underarm)] });
  return { pieces: [command.front.id, command.back.id], lengthMm: chest + ease, marks: ['chestLine'] };
});

const sleeve = define('sleeve', command => [command.front.piece, command.back.piece], command => [command.output], (state, command) => {
  const front = state.edge(command.front).length, back = state.edge(command.back).length;
  const bicep = positive(state.mm(command.bicepMm), 'Finished upper arm', 120, 850);
  const wrist = positive(state.mm(command.wristMm), 'Sleeve opening', 80, bicep);
  const length = positive(state.mm(command.lengthMm), 'Sleeve length', 240, 1200);
  const contour = setInSleeve(front, back, bicep, wrist, length);
  state.addCut(command.output, contour);
  return { pieces: [command.output.id], edges: ['capFront', 'capBack'].map(edge => ({ piece: command.output.id, copy: 0, edge })), lengthMm: front + back };
});

const loft = define('loft', () => [], command => command.outputs, (state, command) => {
  const target = loftSchema.parse({
    id: 'target', sides: command.outputs.length,
    stations: command.stations.map(station => ({
      height: state.mm(station.height), width: state.mm(station.width), depth: state.mm(station.depth),
      across: state.mm(station.offsetX ?? 0), forward: state.mm(station.offsetZ ?? 0),
    })),
  });
  const loss = Math.max(...loftCircumferenceLoss(target).map(section => section.differencePercent));
  if (loss > 9) throw new CadConstraint('surface-error', 'The panels lose too much perimeter relative to the smooth target.', {
    actual: loss, expected: 9, repair: ['use a less elongated cross-section', 'increase the number of declared gore panels'],
  });
  for (const [index, cut] of command.outputs.entries()) {
    const result = unfoldLoft(target, index);
    state.addCut(cut, result.geometry, ['right', 'left'].map(id => {
      const range = result.edgeGroups.get(id)!;
      return { id, first: result.geometry.edges[range.start].id, last: result.geometry.edges[range.end - 1].id };
    }));
  }
  return { pieces: command.outputs.map(value => value.id), details: 'Maximum perimeter loss ' + loss.toFixed(2) + '%. Measured at cross-sections.' };
});

const dart = define('dart', command => [command.edge.piece], () => [], (state, command) => {
  const edge = rail(state, command.edge);
  const intake = positive(state.mm(command.intakeMm), 'Dart intake', 2, 80);
  const depth = positive(state.mm(command.depthMm), 'Dart depth', intake, 300);
  const center = edge.length * command.position;
  if (center - intake / 2 < 8 || edge.length - center - intake / 2 < 8)
    throw new CadConstraint('dart-end', 'The dart needs at least 8 mm of seam beyond each leg.', { piece: command.edge.piece });
  const leg1 = edge.position(center - intake / 2, 0), leg2 = edge.position(center + intake / 2, 0), tip = edge.position(center, depth);
  const mark = command.id + 'Dart';
  state.addMark(command.edge.piece, { id: mark, type: 'fold', points: [leg1, tip, leg2], copy: command.edge.copy });
  return {
    pieces: [command.edge.piece], edges: [command.edge], marks: [mark], takeUpMm: intake,
    dart: { edge: command.edge, leg1, leg2, tip },
    instruction: 'Match the two printed dart legs right sides together. Sew from the edge toward the point and secure the thread tails. Press the intake according to the fabric.',
  };
});

const fold = define('fold', command => [command.edge.piece], () => [], (state, command) => {
  const edge = rail(state, command.edge);
  const depth = positive(state.mm(command.depthMm), 'Fold depth', 3, command.kind === 'hem' ? 37.5 : 35);
  const id = command.edge.piece, copy = command.edge.copy;
  const marks = [command.id + 'Fold'];
  const outside = command.kind === 'hem' || command.kind === 'casing';
  const atDepth = (offset: number) => [edge.position(0, offset), edge.position(edge.length, offset)];
  state.addMark(id, { id: marks[0], copy, type: 'fold', points: atDepth(outside ? 0 : depth) });
  if (!outside) {
    marks.push(command.id + 'Return');
    state.addMark(id, { id: marks[1], copy, type: 'fold', points: atDepth(2 * depth) });
  }
  return {
    pieces: [id], edges: [command.edge], marks, lengthMm: edge.length,
    ...(outside && { allowance: { edge: command.edge, mm: command.kind === 'hem' ? 2 * depth : depth, hem: true, turns: command.kind === 'hem' ? 2 as const : 1 as const } }),
    instruction: command.kind === 'hem' ? 'Press the marked edge to the wrong side twice at ' + depth + ' mm. Stitch the inner fold.'
      : command.kind === 'casing' ? 'Finish the raw edge. Turn in ' + depth + ' mm and stitch along the finished edge. Leave access to thread the insert.'
      : 'Fold on the first printed line to meet the second. Baste the ends before joining the surrounding edges.',
  };
});

const miterHem = define('miter-hem', command => [command.piece], () => [], (state, command) => {
  const cut = state.piece(command.piece);
  const depth = positive(state.mm(command.depthMm), 'Hem turn depth', 4, 37.5);
  const rails = cut.chain;
  if (rails.length !== 4 || rails.some(({edge})=>edge.kind!=='line') || cut.definition.foldEdge)
    throw new CadConstraint('miter-outline','A four-corner miter requires a full rectangular stitch outline.',{piece:command.piece});
  const marks = rails.map(({start,edge}, i) => {
    const prev = rails[(i+3)%4].start;
    const a = pt(prev.x-start.x,prev.y-start.y), b = pt(edge.to.x-start.x,edge.to.y-start.y);
    const pa = Math.hypot(a.x,a.y), pb = Math.hypot(b.x,b.y);
    if (Math.min(pa,pb) < 5*depth || Math.abs(a.x*b.x+a.y*b.y) > pa*pb*1e-6)
      throw new CadConstraint('miter-corner','The adjacent turned edges must make a right angle and have full pressing clearance.',{piece:command.piece});
    const tip = pt(start.x + depth*(a.x/pa+b.x/pb),start.y + depth*(a.y/pa+b.y/pb));
    const id = command.id+'Corner'+(i+1);
    state.addMark(command.piece,{id,points:[start,tip],type:'fold'});
    return id;
  });
  return {
    pieces:[command.piece], marks, lengthMm:2*depth,
    autoHems:Array.from({length:cut.definition.quantity},(_,copy)=>rails.map(({edge})=>({
      edge:{piece:command.piece,copy,edge:edge.id},mm:2*depth,
    }))).flat(),
    instruction:'Press each raw edge to the wrong side by '+depth+' mm, then press a second '+depth+
      ' mm turn. Open the second folds. Bring the adjacent fold lines right sides together at each corner. Sew across the corner along the marked miter direction. Check the turn, trim the excess corner leaving a small allowance, and turn it out. Topstitch the inner fold all the way around.',
  };
});

const placement = define('placement', command => [command.piece], () => [], (state, command) => {
  const points = command.points.map(state.point);
  state.addMark(command.piece, { id: command.mark, type: command.purpose === 'overlay' ? 'placement' : command.purpose, points });
  const edge = { piece: command.piece, copy: 0, edge: command.mark };
  return { pieces: [command.piece], edges: [edge], marks: [command.mark], lengthMm: state.edge(edge).length };
});

const fastener = define('fastener', command => [command.a.piece, command.b.piece], () => [], (state, command) => {
  const a = rail(state, command.a), b = rail(state, command.b);
  const inset = positive(state.mm(command.insetMm), 'Hardware inset', 4, 75);
  const size = positive(state.mm(command.sizeMm), 'Hardware size', 3, 100);
  const length = Math.min(a.length, b.length);
  if (Math.abs(a.length - b.length) > 1)
    throw new CadConstraint('hardware-length', 'Choose two closure rails of the same length.', { actual: Math.abs(a.length - b.length), expected: 1 });
  if (length < command.count * (size + 4) || (command.kind === 'button' && inset < size / 2 + 2))
    throw new CadConstraint('hardware-clearance', 'The fasteners have insufficient spacing or clearance from the edge.', { actual: length, expected: command.count * (size + 4) });
  const marks: string[] = [];
  for (let i = 0; i < command.count; i++) {
    const d = (i + .5) * length / command.count;
    for (const [suffix, edge, run] of [['Base', command.a, a], ['Mate', command.b, b]] as const) {
      const id = command.id + suffix + (i + 1);
      const half = command.kind === 'button' && suffix === 'Mate' ? (size + 2) / 2 : size / 4;
      state.addMark(edge.piece, { id, copy: edge.copy, type: 'placement',
        points: [run.position(d - half, inset), run.position(d + half, inset)] });
      marks.push(id);
    }
  }
  const item = { button: 'Button', snap: 'Snap set', 'hook-loop': 'Hook-and-loop pair', buckle: 'Buckle' }[command.kind];
  return {
    pieces: [...new Set([command.a.piece, command.b.piece])], edges: [command.a, command.b], marks, lengthMm: length,
    hardware: { item, spec: size + ' mm, at registered ' + command.id + ' marks', quantity: command.count },
    instruction: 'Reinforce both marked areas with fabric-appropriate backing. Fit the ' + item.toLowerCase() +
      ' at matching marks, then operate the closure before joining the remaining layers.',
  };
});

export const cadRegistry = {
  transform, layer, span, strip, tube, 'perimeter-band':perimeterBand, 'join-edges':joinEdges, 'finish-edges':finishEdges, 'skirt-panel':skirtPanel, 'patch-pocket':patchPocket,
  sleeve, bodice: bodiceBlock, loft, dart, fold, 'miter-hem':miterHem, placement, fastener,
};

type RegistryEntry = {
  schema: z.ZodType<CadTool>;
  consumes: (command: CadTool) => string[];
  produces: (command: CadTool) => CadCut[];
  execute: (state: CadState, command: CadTool) => FeatureEvidence;
  inspect: (state: CadState, id: string) => FeatureEvidence | undefined;
};

// Discriminated dispatch. The caller always obtains the entry from command.op.
export function registryEntry(command: CadTool): RegistryEntry {
  return cadRegistry[command.op] as RegistryEntry;
}

export function executeCadFeatures(state: CadState, features: CadProgram['features']) {
  const commands = uniqueById(features, 'feature');
  const producers = new Map<string, string>();
  for (const command of features) {
    for (const output of registryEntry(command).produces(command)) {
      if (producers.has(output.id) || state.pieces.has(output.id))
        throw new CadConstraint('duplicate-output', 'Two operations declare the same output ' + output.id + '.', { operation: command.id });
      producers.set(output.id, command.id);
    }
  }
  const running = new Set<string>();
  function execute(id: string) {
    if (state.reports.has(id)) return;
    if (running.has(id)) throw new CadConstraint('feature-cycle', 'Feature dependencies contain a cycle at ' + id + '.', { operation: id });
    const command = commands.get(id);
    if (!command) throw new CadConstraint('unknown-feature', 'No operation has ID ' + id + '.', { operation: id });
    running.add(id);
    try {
      const entry = registryEntry(command);
      for (const source of entry.consumes(command)) {
        const producer = producers.get(source);
        if (producer) execute(producer);
      }
      for (const dependency of command.after ?? []) execute(dependency);
      entry.execute(state, command);
    } catch (error) {
      if (error instanceof CadConstraint) throw new CadConstraint(error.constraint, error.message, { operation: id, ...error.details });
      throw new CadConstraint('operation-geometry', (error as Error).message, { operation: id });
    } finally {
      running.delete(id);
    }
  }
  for (const id of commands.keys()) execute(id);
}
