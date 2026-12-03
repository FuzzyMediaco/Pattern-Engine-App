import type { z } from 'zod';
import { containsPlacement } from '../surfaceContainment';
import { buildForm, developTube } from './forms';
import { fittedPanel } from './fit';
import { computePolygonAreaSigned } from '../geometryTools';
import { cadOperations, type CadCut, type CadJoint, type CadProgram, type CadTool, type EdgeHandle } from './cadProgramSchema';
import { mapOutline } from './cadCurves';
import { CadConstraint, CadState, uniqueById, type FeatureEvidence } from './cadState';
import { distance, pt, type Edge, type Point } from './geometry';
import { loftCap, loftCircumferenceLoss, resolveCadLoft, unfoldLoft, type CadLoft } from './loft';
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

const profile = define('profile', () => [], command => [command.output], (state, command) => {
  const width = positive(state.mm(command.widthMm), 'Profile width', 10, 3000);
  const height = positive(state.mm(command.heightMm), 'Profile height', 10, 3000);
  const corner = positive(state.mm(command.cornerMm ?? 0), 'Corner radius', 0, Math.min(width, height) / 2 - .5);
  if (command.shape === 'ellipse' && corner) throw new CadConstraint('profile-corner','An ellipse has continuous curvature. Choose a rectangle for separate rounded corners.');
  const geometry = buildForm(command.shape === 'ellipse' ? {kind:'ellipse',width,height} : {kind:'panel',width,height,corner}).geometry;
  const id = command.output.id;
  state.addCut(command.output, geometry, [{id:'rim',first:geometry.edges[0].id,last:geometry.edges.at(-1)!.id}]);
  return { pieces:[id], edges:geometry.edges.map(edge=>({piece:id,copy:0,edge:edge.id})),
    details:'Finished stitch outline: ' + width + ' × ' + height + ' mm.' };
});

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

const perimeterBand = define('perimeter-band', command => [command.source, ...(command.sew?.far ? [command.sew.far.piece] : [])], command => [command.output], (state, command) => {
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
  const piece = state.addCut(command.output, contour, [
    {id:'nearRim',first:near[0].id,last:near.at(-1)!.id},
    {id:'farRim',first:far[0].id,last:far.at(-1)!.id},
  ]);
  if (!piece.grain) piece.grain = [pt(along * .2, width / 2), pt(along * .8, width / 2)];
  const band = command.output.id;
  const config = command.sew;
  const handles = ['nearRim','farRim','seamStart','seamEnd',
    ...edges.flatMap((_,i)=>['near'+(i+1),'far'+(i+1)])].map(edge=>({piece:band,copy:config?.bandCopy??0,edge}));
  const automaticJoints:CadJoint[] = [];
  const automaticFinishes:CadProgram['finishes'] = [];
  if (config) {
    const {sourceCopy,bandCopy,far,farFinish,rimZipper,endZipper} = config;
    state.piece(command.source, sourceCopy);
    state.piece(band, bandCopy);
    if (source.definition.foldEdge || (source.definition.mirror && sourceCopy % 2) ||
      command.output.foldEdge || (command.output.mirror && bandCopy % 2))
      throw new CadConstraint('band-instance','Use full templates for sewn sweep correspondences.');
    if (far && farFinish || !far && !farFinish || rimZipper?.side==='far' && !far)
      throw new CadConstraint('band-side','Choose either an attached far face or a finish for the entire open far rim.');
    if (rimZipper && !edges.some(edge=>edge.id===rimZipper.edge))
      throw new CadConstraint('band-opening','Choose an existing profile edge for a rim zipper.');
    const end = far && state.piece(far.piece, far.copy);
    if (far && end && (end.definition.foldEdge || (end.definition.mirror && far.copy % 2) ||
      JSON.stringify(mapOutline(end.geometry,p=>pt(p.x-end.origin.x,p.y-end.origin.y))) !==
      JSON.stringify(mapOutline(source.geometry,p=>pt(p.x-source.origin.x,p.y-source.origin.y)))))
      throw new CadConstraint('band-profile','The far face must have the same stitch outline and rail order as the near face. Use layer to copy the face.');
    const stem=command.id.slice(0,38);
    automaticJoints.push({
      id:stem+'-close', a:{piece:band,copy:bandCopy,edge:'seamEnd'}, b:{piece:band,copy:bandCopy,edge:'seamStart'},
      kind:'seam',orientation:'opposite',zipper:endZipper,
    });
    for (const [i,edge] of edges.entries()) {
      const nearId=stem+'-near'+(i+1), farId=stem+'-far'+(i+1);
      const selected = rimZipper?.edge===edge.id ? {style:rimZipper.style,teethMm:rimZipper.teethMm,center:rimZipper.center} : undefined;
      automaticJoints.push({
        id:nearId, a:{piece:command.source,copy:sourceCopy,edge:edge.id}, b:{piece:band,copy:bandCopy,edge:'near'+(i+1)},
        kind:'seam',orientation:'opposite',zipper:rimZipper?.side==='near'?selected:undefined,after:[stem+'-close'],
      });
      if (far) automaticJoints.push({
        id:farId, a:{...far,edge:edge.id}, b:{piece:band,copy:bandCopy,edge:'far'+(i+1)},
        kind:'seam',orientation:'same',zipper:rimZipper?.side==='far'?selected:undefined,after:[nearId],
      });
      else if (farFinish!=='by-operation') automaticFinishes.push({id:farId,edge:{piece:band,copy:bandCopy,edge:'far'+(i+1)},kind:farFinish!});
    }
  }
  return { pieces:[command.output.id], edges:handles, lengthMm:along,
    details:'Near and far stations match the source perimeter in the order of its outline edges, starting at 1. Sidewall depth: '+width+' mm.',
    automaticJoints,automaticFinishes };
});

const sewRims = define('sew-rims',command=>[command.a.piece,command.b.piece],()=>[],(state,command)=>{
  const a=state.piece(command.a.piece,command.a.copy), b=state.piece(command.b.piece,command.b.copy);
  const outlineEdges=a.geometry.edges;
  if (a.definition.foldEdge || b.definition.foldEdge || b.geometry.edges.length!==outlineEdges.length ||
    outlineEdges.some((edge,i)=>edge.id!==b.geometry.edges[i].id))
    throw new CadConstraint('rim-structure','Match full contours with the same named edges and order, or join distinct intervals explicitly.');
  if ([command.opening?.edge,command.zipper?.edge].some(id=>id && !a.ranges.has(id)) ||
    command.opening && command.zipper?.edge===command.opening.edge)
    throw new CadConstraint('join-access','Place each opening on a distinct, existing contour edge.');
  const automaticJoints:CadJoint[]=outlineEdges.map((edge,i)=>({
    id:command.id.slice(0,39)+'-rail'+(i+1),a:{...command.a,edge:edge.id},b:{...command.b,edge:edge.id},
    kind:command.kind,orientation:'same',
    openingMm:command.opening?.edge===edge.id?command.opening.mm:undefined,
    zipper:command.zipper?.edge===edge.id?{
      style:command.zipper.style,teethMm:command.zipper.teethMm,center:command.zipper.center,
    }:undefined,
  }));
  return {pieces:[...new Set([command.a.piece,command.b.piece])],automaticJoints};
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
      ...(command.zipper?.edge===pair.a && {zipper:{style:command.zipper.style,teethMm:command.zipper.teethMm,center:command.zipper.center}}),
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

function placeOverlay(
  state: CadState, id: string, sourceId: string, hostId: string,
  sourceCopy: number, hostCopy: number, offset: Point, openingEdge?: string, rotation=0,
) {
  const source = state.piece(sourceId, sourceCopy), host = state.piece(hostId, hostCopy);
  if (sourceId === hostId || source.definition.foldEdge || host.definition.foldEdge ||
      Boolean(source.definition.mirror && sourceCopy%2) !== Boolean(host.definition.mirror && hostCopy%2))
    throw new CadConstraint('overlay-placement','Place the overlay on a different, full-size host with matching handedness.');
  const angle=rotation*Math.PI/180, c=Math.cos(angle), s=Math.sin(angle);
  const move=(p:Point)=>{
    const x=p.x-source.origin.x,y=p.y-source.origin.y;
    return pt(offset.x+c*x-s*y,offset.y+s*x+c*y);
  };
  const border = source.points.map(move);
  if (!containsPlacement(host.points, [...border,border[0]], .05))
    throw new CadConstraint(openingEdge ? 'pocket-containment' : 'overlay-containment','The overlay stitch outline has to fit entirely inside the host fabric.',{piece:hostId});
  const marks: string[] = [];
  const automaticJoints:CadJoint[] = source.geometry.edges.filter(edge=>edge.id!==openingEdge).map((edge,i)=>{
    const a = {piece:sourceId,copy:sourceCopy,edge:edge.id}, along = state.edge(a);
    const range = source.ranges.get(edge.id)!;
    const count = Math.max(2,Math.min(48,range.end-range.start+1));
    const mark = id.slice(0,39) + 'Seat' + (i+1);
    state.addMark(hostId,{id:mark,copy:hostCopy,type:'placement',
      points:Array.from({length:count},(_,j)=>move(along.at(j/(count-1))))});
    marks.push(mark);
    return {
      id:id.slice(0,40)+'-rail'+(i+1), kind:'overlay',a,
      b:{piece:hostId,copy:hostCopy,edge:mark}, orientation:'same',
      instruction:openingEdge
        ? 'Align the turned pocket edge to the marked line and edgestitch. Keep the pocket mouth open.'
        : 'Turn in and secure this overlay edge to the marked placement line.',
    };
  });
  return {marks,automaticJoints};
}

const patchPocket = define('patch-pocket', command => [command.source,command.host], () => [], (state, command) => {
  const pocket = state.piece(command.source, command.pocketCopy);
  const opening = {piece:command.source,copy:command.pocketCopy,edge:command.openingEdge};
  const lip = positive(state.mm(command.lipMm),'Pocket turn-under',6,36);
  const mouth = rail(state, opening);
  if (mouth.span || mouth.length < 30 || !containsPlacement(pocket.points, [mouth.position(4,lip),mouth.position(mouth.length-4,lip)],.1))
    throw new CadConstraint('pocket-access','Use a clear, straight mouth at least 30 mm long with room to turn the lip.',{piece:command.source});
  const overlay=placeOverlay(state,command.id,command.source,command.host,command.pocketCopy,command.hostCopy,state.point(command.location),command.openingEdge);
  for (const joint of overlay.automaticJoints) joint.after=[command.id];
  return {pieces:[command.source,command.host],...overlay,edges:[opening],lengthMm:mouth.length,opening,
    allowance:{edge:opening,mm:lip,hem:true,turns:1},
    instruction:'Finish the raw pocket mouth, turn the allowance under and edgestitch it. Turn in the remaining allowances to the stitch lines, then align the pocket to the host placement marks.'};
});

const applyLayer = define('apply-layer',command=>[command.source,command.host],()=>[],(state,command)=>{
  const source=state.piece(command.source), host=state.piece(command.host);
  const offset=state.point(command.location);
  if (command.copies==='all' && (source.definition.quantity!==host.definition.quantity || command.sourceCopy!==undefined || command.hostCopy!==undefined))
    throw new CadConstraint('overlay-quantity','Choose matching cut quantities for a placement on every copy.');
  if (command.copies==='pair' && (source.definition.quantity>1 || host.definition.quantity>1) &&
      (command.sourceCopy===undefined || command.hostCopy===undefined))
    throw new CadConstraint('overlay-copy','Name both physical copies for a single placement, or use copies:all for identical placement on each pair.');
  const pairs=command.copies==='all' ?
    Array.from({length:source.definition.quantity},(_,copy)=>({a:copy,b:copy,id:command.id.slice(0,34)+'-'+(copy+1)})) :
    [{a:command.sourceCopy??0,b:command.hostCopy??0,id:command.id}];
  const placements=pairs.map(({a,b,id})=>placeOverlay(state,id,command.source,command.host,a,b,offset));
  const automaticJoints=placements.flatMap(result=>result.automaticJoints);
  return {pieces:[command.source,command.host], marks:placements.flatMap(result=>result.marks),
    edges:automaticJoints.flatMap(joint=>[joint.a,joint.b]), automaticJoints,
    instruction:'Transfer the placement lines, turn in the overlay allowances and secure each cut to its matching host. Complete this before encasing the host seams.'};
});

const placeLayers = define('place-layers',command=>[command.source,command.host],()=>[],(state,command)=>{
  if (new Set(command.placements.map(row=>row.sourceCopy)).size!==command.placements.length)
    throw new CadConstraint('overlay-copy','Attach each physical overlay copy at exactly one location.');
  const marks:string[]=[], automaticJoints:CadJoint[]=[];
  for (const [i,row] of command.placements.entries()) {
    const placement=placeOverlay(state,command.id.slice(0,33)+'-pose'+(i+1),command.source,command.host,
      row.sourceCopy,row.hostCopy,state.point(row.location),undefined,row.rotation);
    marks.push(...placement.marks);
    automaticJoints.push(...placement.automaticJoints);
  }
  return {pieces:[command.source,command.host],marks,automaticJoints,stage:'flat-prep',
    edges:automaticJoints.flatMap(joint=>[joint.a,joint.b]),
    instruction:'Keep the host flat. Transfer each labelled placement outline and sew its matching overlay copy in the marked orientation.'};
});

const zipWindow = define('zip-window',command=>[command.host.piece],command=>
  [command.facing,...(command.pocket?[command.pocket.back]:[])],(state,command)=>{
  const host=state.piece(command.host.piece,command.host.copy);
  const outputs=[command.facing,...(command.pocket?[command.pocket.back]:[])];
  if (host.definition.foldEdge || host.definition.mirror && command.host.copy%2 ||
    outputs.some(cut=>cut.foldEdge || cut.mirror || cut.quantity!==1))
    throw new CadConstraint('window-instance','Register the window on one explicit full template and draft one copy of each attached part.');
  const length=positive(state.mm(command.teethMm),'Usable zipper teeth',40,800);
  const height=positive(state.mm(command.windowHeightMm),'Zipper window height',6,20);
  const margin=positive(state.mm(command.marginMm),'Window facing margin',12,50);
  const depth=command.pocket?positive(state.mm(command.pocket.depthMm),'Pocket depth below the zipper',margin+15,950):margin;
  const center=state.point(command.center), angle=(command.angleDegrees??0)*Math.PI/180;
  const facing={piece:command.facing.id,copy:0};
  const width=length+margin*2, fullHeight=height+margin+depth;
  const project=(point:Point)=>pt(center.x+(point.x-length/2)*Math.cos(angle)-(point.y-height/2)*Math.sin(angle),
    center.y+(point.x-length/2)*Math.sin(angle)+(point.y-height/2)*Math.cos(angle));
  const faceCorners=[pt(-margin,-margin),pt(length+margin,-margin),pt(length+margin,height+depth),pt(-margin,height+depth)];
  const footprint=[...faceCorners,faceCorners[0]].map(project);
  if (!containsPlacement(host.points,footprint,.05)) {
    const projected=footprint.map(point=>`${point.x.toFixed(1)}, ${point.y.toFixed(1)}`).slice(0,4);
    throw new CadConstraint('window-clearance','Move the opening or change its dimensions so the full facing fits inside the host stitch outline.',{
      piece:command.host.piece,repair:[`inspect the host boundary against the four facing corners in mm (${projected.join(' / ')})`,
        'move the hardware inward or choose a measured seam zipper if the reference allows it'],
    });
  }
  const contour=buildForm({kind:'panel',width,height:fullHeight,corner:0}).geometry;
  state.addCut(command.facing,contour);
  const windowRails=[
    ['top',[pt(0,0),pt(length,0)]],
    ['end',[pt(length,0),pt(length,height)]],
    ['bottom',[pt(0,height),pt(length,height)]],
    ['start',[pt(0,0),pt(0,height)]],
  ] as const;
  const inset=height/2+1, y=height/2;
  const slash=[
    [pt(inset,y),pt(length-inset,y)],
    [pt(1,1),pt(inset,y),pt(1,height-1)],
    [pt(length-1,1),pt(length-inset,y),pt(length-1,height-1)],
  ];
  const stem=command.id.slice(0,31);
  const marks:string[]=[], automaticJoints:CadJoint[]=[], automaticFinishes:CadProgram['finishes']=[];
  function mark(copy:{piece:string;copy:number},name:string,points:Point[],type:'placement'|'slit') {
    state.addMark(copy.piece,{id:name,type,points,copy:copy.copy});
    marks.push(name);
    return {...copy,edge:name};
  }
  const move=(p:Point)=>pt(p.x+margin,p.y+margin);
  const facingRails=new Map<string,EdgeHandle>();
  for (const [name,points] of windowRails) {
    const a=mark(command.host,stem+'-Host-'+name,points.map(project),'placement');
    const b=mark(facing,stem+'-Face-'+name,points.map(move),'placement');
    facingRails.set(name,b);
    automaticJoints.push({id:stem+'-window-'+name,a,b,kind:'overlay',orientation:'same',
      ...(name==='start'&&{after:windowRails.slice(0,3).map(([side])=>stem+'-window-'+side)}),
      instruction:'With right sides together, stitch this side of the marked zipper window through the host and facing. Pivot where the lines meet.'});
  }
  for (const [i,points] of slash.entries()) {
    mark(command.host,stem+'-Slash-'+(i+1),points.map(project),'slit');
    mark(facing,stem+'-FaceCut-'+(i+1),points.map(move),'slit');
  }
  automaticJoints.at(-1)!.instruction+=' After all window sides are sewn, slash the marked opening, clip the corners, turn the facing through and press. Center the zipper and topstitch its tape.';
  const boundary=['top','right','bottom','left'];
  if (command.pocket) {
    state.addCut(command.pocket.back,contour);
    for (const edge of boundary)
      automaticJoints.push({
        id:stem+'-bag-'+edge,a:{...facing,edge},b:{piece:command.pocket.back.id,copy:0,edge},
        kind:'seam',orientation:'same',after:[stem+'-window-start'],
        instruction:'With the zipper partly open, place the uncut bag backing and the turned facing right sides together. Fold the host aside, stitch only the two pocket layers along this edge, and finish the allowances. The installed zipper provides access through the facing.',
      });
  } else {
    for (const edge of boundary) automaticFinishes.push({id:stem+'-finish-'+edge,edge:{...facing,edge},kind:'finish'});
  }
  return { pieces:[command.host.piece,...outputs.map(cut=>cut.id)],marks,automaticJoints,automaticFinishes,opening:facingRails.get('top'),
    stage:'flat-prep',lengthMm:length,edges:[facingRails.get('top')!,facingRails.get('bottom')!],
    hardware:{item:'Closed-end zipper',spec:length+' mm usable teeth in a '+height+' mm faced opening',quantity:1},
    instruction:'Transfer the window stitch lines and the separate slit guides. Stabilize both window margins. Complete the window stitching before making any interior cuts.' };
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

const loftEnds=['lower','upper'] as const;
const loftCaps=(command:CadLoft):CadCut[]=>loftEnds.flatMap(end=>{
  const value=command.sew?.[end];
  return typeof value==='object'?[value]:[];
});
const loft = define('loft', () => [], command => [...command.outputs,...loftCaps(command)], (state, command) => {
  const target=resolveCadLoft(command,state.mm);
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
  const caps=loftCaps(command), automaticJoints:CadJoint[]=[], automaticFinishes:CadProgram['finishes']=[];
  const {sew}=command;
  if (sew) {
    if ([...command.outputs,...caps].some(cut=>cut.quantity!==1 || cut.foldEdge || cut.mirror))
      throw new CadConstraint('loft-instance','Each sewn gore and cap needs one complete, independently named cut.');
    if (sew.opening && sew.opening.sector>=target.sides)
      throw new CadConstraint('loft-opening','Choose an existing gore index for the turning gap.');
    const stem=command.id.slice(0,36);
    const gore=(sector:number,edge:string)=>({piece:command.outputs[sector].id,copy:0,edge});
    const lateral=command.outputs.map((_,sector)=>stem+'-long'+sector);
    for (const [sector,id] of lateral.entries()) automaticJoints.push({
      id,a:gore(sector,'right'),b:gore((sector+1)%target.sides,'left'),kind:'seam',orientation:'opposite',
      openingMm:sew.opening?.sector===sector?sew.opening.lengthMm:undefined,
    });
    for (const end of loftEnds) {
      const treatment=sew[end], rail=end==='lower'?'bottom':'top';
      if (typeof treatment==='object') state.addCut(treatment,loftCap(target,rail).geometry);
      for (const sector of command.outputs.keys()) {
        const id=stem+'-'+end+sector;
        if (typeof treatment==='object') automaticJoints.push({id,a:gore(sector,rail),
          b:{piece:treatment.id,copy:0,edge:'sector'+sector},kind:'seam',orientation:'opposite',after:[lateral[sector]]});
        else if (treatment!=='by-operation') automaticFinishes.push({id,edge:gore(sector,rail),kind:treatment});
      }
    }
  }
  return { pieces: [...command.outputs,...caps].map(value => value.id),
    details: 'Maximum perimeter loss ' + loss.toFixed(2) + '%. Measured at cross-sections.',automaticJoints,automaticFinishes };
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

const channel=define('channel',command=>[command.edge.piece],()=>[],(state,command)=>{
  const run=rail(state,command.edge);
  const depth=positive(state.mm(command.depthMm),'Finished channel depth',10,60);
  const insertWidth=positive(state.mm(command.insertWidthMm),'Insert width',.5,depth-4);
  const length=positive(state.mm(command.insertLengthMm),'Insert stock length',25,9000);
  if (run.length < Math.max(32,4*insertWidth) || command.insert==='drawcord' && length<run.length+40 ||
    command.insert==='wire' && length>run.length-10)
    throw new CadConstraint('channel-fit','The insert must fit the walked channel with room for threading or securing its ends.',{actual:length,expected:run.length});
  const elasticLength=length-12;
  if (command.insert==='elastic' && (command.elasticStretch===undefined || elasticLength>run.length ||
    elasticLength*(1+command.elasticStretch)<run.length))
    throw new CadConstraint('elastic-fit','Supply the elastic’s measured stretch and enough length to reach the full rim after a 12 mm splice.',{
      actual:elasticLength*(1+(command.elasticStretch??0)),expected:run.length,
    });
  const {piece,copy}=command.edge;
  const seam=command.id.slice(0,37)+'-channel';
  const placement:[Point,Point]=[run.position(0,depth),run.position(run.length,depth)];
  state.addMark(piece,{id:seam,type:'placement',copy,points:placement});
  const marks=[seam];
  if (command.insert==='drawcord') {
    for (const [i,at] of [run.length/2-2*insertWidth,run.length/2+2*insertWidth].entries()) {
      const name=command.id.slice(0,40)+'-slot'+(i+1);
      const half=Math.min(depth/2-2,insertWidth/2+1);
      state.addMark(piece,{id:name,type:'slit',copy,points:[run.position(at,depth/2-half),run.position(at,depth/2+half)]});
      marks.push(name);
    }
  }
  return {pieces:[piece],edges:[command.edge],marks,lengthMm:run.length,stage:'after-joins',
    allowance:{edge:command.edge,mm:depth+5,hem:true,turns:1},
    hardware:{item:command.insert,spec:insertWidth+' mm × '+length+' mm',quantity:1},
    instruction:'Turn in the 5 mm raw edge and fold the casing on the registered rim. '+
      (command.insert==='drawcord'
        ? 'Before folding the casing, reinforce and sew around both marks, then slash the slots through the outer layer only. Stitch the inner channel line and feed the drawcord through the slots.'
        : 'Stitch the marked inner channel line, leaving a short opening to feed the insert. '+
          (command.insert==='elastic'?'Overlap the elastic ends by 12 mm and stitch the splice. ':'Secure the wire ends with clearance at both ends of the casing. ')+
          'Close the threading gap.')};
});

const pleatedJoin=define('pleated-join',command=>[command.source.piece,command.target.piece],()=>[],(state,command)=>{
  const raw=rail(state,command.source), target=state.edge(command.target);
  if (target.mark || command.source.piece===command.target.piece && command.source.copy===command.target.copy)
    throw new CadConstraint('pleat-target','Choose a boundary on a separate receiving cut.');
  const depth=positive(state.mm(command.depthMm),'Knife pleat fold depth',3,80);
  const basting=positive(state.mm(command.bastingDepthMm),'Fold marking depth',10,180);
  const intake=2*depth*command.count, sewn=raw.length-intake;
  if (Math.abs(sewn-target.length)>1 || sewn/(command.count+1)<5)
    throw new CadConstraint('pleat-take-up','The raw rail minus two fold depths per pleat must walk the receiving rail.',{
      operation:command.id,actual:sewn,expected:target.length,
      repair:['adjust unlocked raw width, fold depth or count','walk the receiving rail from its physical boundary'],
    });
  const stem=command.id.slice(0,33);
  const seams:CadJoint[]=[], folds:CadJoint[]=[], marks:string[]=[];
  function portion(handle:EdgeHandle,rail:ReturnType<CadState['edge']>,id:string,from:number,to:number) {
    const origin=rail.span?.from??0,span=(rail.span?.to??1)-origin;
    state.addInterval(handle.piece,{id,first:rail.chain[0].edge.id,last:rail.chain.at(-1)!.edge.id,
      from:Math.min(1,Math.max(0,origin+span*from)),to:Math.min(1,Math.max(0,origin+span*to))});
    return {...handle,edge:id};
  }
  const track=sewn/(command.count+1);
  for(let i=0;i<=command.count;i++) {
    const from=i*(track+2*depth),end=from+track;
    const a=portion(command.source,raw,stem+'-run'+i,from/raw.length,end/raw.length);
    const low=i/(command.count+1),high=(i+1)/(command.count+1);
    const b=portion(command.target,target,stem+'-mate'+i,command.orientation==='same'?low:1-high,command.orientation==='same'?high:1-low);
    seams.push({id:stem+'-stitch'+i,a,b,kind:'seam',orientation:command.orientation,
      instruction:'With each marked pleat basted, match the remaining rail to the receiving piece and stitch this interval.'});
    if(i===command.count)continue;
    for (const [label,at] of [['Fold',end+depth],['Placement',end+2*depth]] as const) {
      const id=stem+'-'+label+i;
      state.addMark(command.source.piece,{id,copy:command.source.copy,type:'fold',points:[raw.position(at,0),raw.position(at,basting)]});
      marks.push(id);
    }
    folds.push({id:stem+'-intake'+i,
      a:portion(command.source,raw,stem+'-foldA'+i,end/raw.length,(end+depth)/raw.length),
      b:portion(command.source,raw,stem+'-foldB'+i,(end+depth)/raw.length,(end+2*depth)/raw.length),
      kind:'fold',orientation:'opposite',instruction:'Bring the marked pleat to its placement line and baste the two halves of the intake.'});
  }
  return {pieces:[command.source.piece,command.target.piece],edges:[command.source],marks,takeUpMm:intake,lengthMm:sewn,
    automaticJoints:[...folds,...seams.map(join=>({...join,after:folds.map(fold=>fold.id)}))],
    instruction:'Form '+command.count+' knife pleats at the marked positions. Each fold takes '+(2*depth)+
    ' mm out of the raw edge. Baste the folds, then walk the resulting '+sewn.toFixed(1)+' mm seam to the receiving rail.'};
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
  if (command.printTurns) for (const [i,{edge}] of rails.entries()) {
    const run=rail(state,{piece:command.piece,copy:0,edge:edge.id});
    const prefix=command.id.slice(0,35);
    const first=prefix+'-first'+(i+1), second=prefix+'-second'+(i+1);
    state.addMark(command.piece,{id:first,type:'hem-fold',label:'First turn · '+depth+' mm',
      points:[run.position(-depth,-depth),run.position(run.length+depth,-depth)]});
    state.addMark(command.piece,{id:second,type:'hem-fold',label:'Second turn · '+depth+' mm',
      points:[run.position(0,0),run.position(run.length,0)]});
    marks.push(first,second);
  }
  return {
    pieces:[command.piece], marks, lengthMm:2*depth,
    details:'Two '+depth+' mm turns on each straight edge. Total cut extension: '+2*depth+' mm per edge. '+
      (command.stitch==='blind'?'Secure the turned hem with hand stitches or a machine blind hem.':'Topstitch the inner turn.'),
    autoHems:Array.from({length:cut.definition.quantity},(_,copy)=>rails.map(({edge})=>({
      edge:{piece:command.piece,copy,edge:edge.id},mm:2*depth,
    }))).flat(),
    instruction:'Press each raw edge to the wrong side by '+depth+' mm, then press a second '+depth+
      ' mm turn. Open the second folds. Bring the adjacent fold lines right sides together at each corner. Sew across the corner along the marked miter direction. Check the turn, trim the excess corner leaving a small allowance, and turn it out. '+
      (command.stitch==='blind'?'Secure the inner hem with small hand stitches or a machine blind hem.':'Topstitch the inner fold all the way around.'),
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
  profile, transform, layer, span, strip, tube, 'perimeter-band':perimeterBand, 'sew-rims':sewRims, 'join-edges':joinEdges,
  'finish-edges':finishEdges, 'skirt-panel':skirtPanel, 'patch-pocket':patchPocket, 'apply-layer':applyLayer,
  'place-layers':placeLayers, 'zip-window':zipWindow,
  sleeve, bodice: bodiceBlock, loft, dart, fold, channel, 'pleated-join':pleatedJoin, 'miter-hem':miterHem, placement, fastener,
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
