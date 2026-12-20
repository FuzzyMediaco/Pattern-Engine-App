import {walkRange} from './walk';
import { orderAssemblySteps } from '../../stitch/workOrder';
import {gapLocation,measureAccess} from './bomberAccess';
import type { AssemblyStep, ConfirmedDraftSpec, PatternPiece, UniversalPatternBundle } from '../../types/pattern';
import {cordSteps,cordStock,declareCord,orderBoundBanks} from '../../engineering/drawcord';
import {bindingSchedule} from './binding';
import {suggestUndersideColor} from '../contrastFabric';
import { blocks } from '../../ai/garmentPlan';
import { stitchMarksPath } from '../../utils/stitchMarks';
import { computePolygonAreaSigned } from '../geometryTools';
import { freeformInstructions } from './freeform';
import { containsPlacement } from '../surfaceContainment';
import { GraphBuilder, line, locateRef, measureRef, rim, traceRef } from '../graphBuilder';
import { hasCrossingBoundary, straightStation } from '../offsetBoundaries';
import { componentDesignSchema, type ComponentPanel, type Design, type Endpoint } from './design';
import { loftCircumferenceLoss, type Loft } from './loft';
import { buildForm } from './forms';
import {patchPocketPlacement, declarePatchPocket, pocketPrep, pocketAttach} from './patchPocket';
import { embroideryOnLoft } from './embroidery';
import { type Point, geometryPath, pt, sampleGeometry, translateGeometry } from './geometry';
import { layerMaterials, layerSteps, declareLayers, princessFinish } from './bridalLayers';
import { bomberIds,setInBomber } from './bomber';
import {zipperFinishStep} from './jacketDetails';
import { applyBomberMaterials, bomberNotions, bomberPreparation, declareBomber } from './bomberDetails';
import {replayFeatures} from '../../engineering/layers';
import type {FeatureWork} from '../../engineering/featureWork';
import {declareShapes,dressShapes,shapeSteps} from '../../engineering/shaping';

function bounds(points: Point[]) {
  return {
    left: Math.min(...points.map((p) => p.x)),
    top: Math.min(...points.map((p) => p.y)),
    right: Math.max(...points.map((p) => p.x)),
    bottom: Math.max(...points.map((p) => p.y)),
  };
}

function grain(points: Point[], across: boolean): [Point, Point] {
  // Use a real interior chord. The centre of the bounding box can lie
  // outside a custom concave outline or inside the hole of a turned sector.
  const align = (p: Point) => across ? pt(p.y, p.x) : p;
  const aligned = points.map(align);
  const width = Math.max(...aligned.map(p => p.x));
  let longest = 0;
  let result: [Point, Point] | undefined;
  for (let i = 1; i < 24; i++) {
    const x = width * i / 24;
    const crossings: number[] = [];
    for (let j = 0; j < points.length; j++) {
      const a = aligned[j], b = aligned[(j + 1) % aligned.length];
      if ((a.x > x) !== (b.x > x))
        crossings.push(a.y + (b.y - a.y) * (x - a.x) / (b.x - a.x));
    }
    crossings.sort((a, b) => a - b);
    for (let j = 0; j + 1 < crossings.length; j += 2) {
      const length = crossings[j + 1] - crossings[j];
      if (length <= longest) continue;
      longest = length;
      result = [pt(x, crossings[j] + length * 0.2), pt(x, crossings[j] + length * 0.8)];
    }
  }
  if (!result || longest < 5) throw new Error('There is no usable grainline inside the outline.');
  return [align(result[0]), align(result[1])];
}

function getDesign(spec: ConfirmedDraftSpec) {
  const garment=spec.cloudDesign?.proposal.shape;
  const requested=spec.stitch;
  const design=spec.componentDesign?.bomber && garment?.kind==='garment' && garment.style==='bomber' &&
    requested && (requested.window || requested.collar || requested.lining || spec.componentDesign.bomber.window || spec.componentDesign.bomber.collar || spec.componentDesign.bomber.lining)
    ? setInBomber(garment,spec.cloudDesign?.garmentMeasurements ?? blocks[garment.block],requested)
    : spec.componentDesign;
  const parsed = componentDesignSchema.safeParse(design);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new Error('Check the component design at ' + (issue.path.join('.') || 'the design') + '. ' + issue.message);
  }
  const result = parsed.data;
  if (new Set(result.panels.map((p) => p.id)).size !== result.panels.length)
    throw new Error('Use a distinct identifier for each component.');
  if (result.panels.reduce((total, p) => total + p.quantity, 0) > 96)
    throw new Error('Split this design into sections of at most 96 physical pieces.');
  if (new Set((result.lofts ?? []).map(loft => loft.id)).size !== (result.lofts?.length ?? 0))
    throw Error('Give each surface target its own identifier.');
  if (1 + result.panels.filter(p=>p.form.kind==='fitted-panel').length + result.finishes.length + result.joins.length + result.joins.filter(j => j.turningGapMm).length > 300)
    throw Error('Split the sewing plan into sections of at most 300 steps.');
  return result;
}

export function componentContour(p: ComponentPanel, panels: ComponentPanel[], lofts: Loft[] = []) {
  const form = buildForm(p.form, panels, lofts), initial = sampleGeometry(form.geometry);
  const raw = bounds(initial.points);
  const geometry = translateGeometry(form.geometry, -raw.left, -raw.top);
  const { points, ranges } = sampleGeometry(geometry);
  if (Math.abs(computePolygonAreaSigned(points)) < 10 || hasCrossingBoundary(points))
    throw new Error('The stitch boundary crosses itself or encloses too little material.');
  const move=(p:Point)=>pt(p.x-raw.left,p.y-raw.top);
  const dart=form.dart && {leg1:move(form.dart.leg1),leg2:move(form.dart.leg2),tip:move(form.dart.tip)};
  return { dart, geometry, points, ranges: form.edgeGroups ?? ranges, width: raw.right - raw.left, height: raw.bottom - raw.top, note: form.note };
}

function makeSurface(p: ComponentPanel, size: string, panels: ComponentPanel[], lofts: Loft[]) {
  if (p.mirror && p.quantity % 2) throw new Error('A mirrored cut needs an even number of copies.');
  if (p.form.kind === 'gore' && p.quantity !== p.form.panels)
    throw new Error('Set the cut quantity to the same number as the gore count.');
  const { geometry, points, ranges, width, height, note, dart } = componentContour(p, panels, lofts);
  const [grainlineStart, grainlineEnd] = grain(points, p.form.kind === 'band' && width > height);
  const pathD = geometryPath(geometry);
  const piece: PatternPiece = {
    pieceKey: p.id, name: p.label, geometry, pathD, verticesMm: points,
    widthMm: width, heightMm: height, seamAllowancePathD: '',
    cutQty: p.quantity, mirror: !!p.mirror, cutOnFold: false,
    fabricZone: p.material, grainlineStart, grainlineEnd, notches: [], darts: dart ? [dart] : [],
    seamEdges: [], sewingNotes: note || 'Transfer the seam identifiers and directional marks before cutting.',
    gradedContours: [{ sizeLabel: size, dashArray: 'none', strokeColor: '#432A38', points, pathD, geometry, grainlineStart,grainlineEnd,
      ...(dart && { darts:[dart], marksPathD:stitchMarksPath([], [dart]) }) }],
  };
  return { piece, ranges };
}

type Surface = ReturnType<typeof makeSurface>;
function locate(e: Endpoint, surfaces: Map<string, Surface>) {
  const surface = surfaces.get(e.panel);
  const range = surface?.ranges.get(e.edge);
  if (!surface || !range || e.copy >= surface.piece.cutQty)
    throw new Error('No such edge or physical copy: ' + [e.panel, e.copy + 1, e.edge].join(' / ') + '.');
  // Contiguous contours may have many curve segments but only one sewing run.
  const last = e.through ? surface.ranges.get(e.through) : range;
  if (!last || last.start < range.start || last.end < range.end)
    throw Error('The end of a seam run must follow its start on '+surface.piece.name+'.');
  const limitsOnPaper=walkRange(e,surface.piece,range.start,last.end);
  const complete = rim(e.panel, e.copy, limitsOnPaper.start, limitsOnPaper.end);
  if (!e.window) return { ref:complete, piece:surface.piece };
  const size = measureRef(complete,surface.piece);
  const from=e.window.center-e.window.spanMm/size/2, to=e.window.center+e.window.spanMm/size/2;
  if (from*size < 12 - 1e-7 || (1-to)*size < 12 - 1e-7)
    throw Error(surface.piece.name+' needs at least 12 mm of sewn seam on both sides of its branch opening.');
  const station=(f:number)=>locateRef(complete,surface.piece,f).index;
  const limits = e.window.part==='before' ? [range.start,station(from)]
    : e.window.part==='after' ? [station(to),last.end]
    : e.window.part==='first-quarter' ? [station(from),station(e.window.center)]
    : e.window.part==='second-quarter' ? [station(e.window.center),station(to)]
    : [station(from),station(to)];
  return { ref:rim(e.panel,e.copy,limits[0],limits[1]),piece:surface.piece };
}
function openingBank(e:Endpoint) {
  return e.window && e.window.part!=='before' && e.window.part!=='after';
}
function cutLabel(e: Endpoint, p: PatternPiece) {
  return `${p.name}, copy ${e.copy + 1}, ${e.edge}${e.window ? ' '+e.window.part+' the marked branch opening' : ''}`;
}

// Two unjoined rims of a self-seamed strip each need one continuous
// finish, regardless of how many segments make up each paper curve.
const rimStep='Finish both open rims';
function loopTurn(design:Design,surfaces:Map<string,Surface>,spec:ConfirmedDraftSpec){
  const percent=Number(spec.options?.stretchPercent);
  const [p]=design.panels,[j]=design.joins;
  const allowance=design.finishes[0]?.allowanceMm;
  if(!(percent>0&&percent<=250)||design.panels.length!==1||p.quantity!==1||p.form.kind!=='outline'||
    design.joins.length!==1||j.overlay||j.mode!=='match'||j.turningGapMm||j.zipperMm||j.orientation!=='opposite'||
    j.a.window||j.b.window||design.features?.length||design.fill||design.drafting?.shaping?.length||
    !allowance||allowance<5||allowance>14||design.finishes.length<2||
    design.finishes.some(f=>f.treatment!=='open'||f.allowanceMm!==allowance))return;
  const {piece}=surfaces.get(p.id)!;
  if(piece.widthMm<piece.heightMm||Math.abs(piece.grainlineEnd.x-piece.grainlineStart.x)>.02)return;
  const sides=[j.a,j.b].map(end=>{
    const ref=locate(end,surfaces).ref;
    const positions=traceRef(ref,piece).map(pt=>pt.x);
    return positions.every(x=>Math.abs(x)<.05)?-1:positions.every(x=>Math.abs(x-piece.widthMm)<.05)?1:0;
  });
  if(sides[0]*sides[1]!==-1)return;
  return {percent,allowance,width:Number(piece.widthMm.toFixed(2))};
}

function instructions(design: Design, surfaces: Map<string, Surface>, allowance: number, spec:ConfirmedDraftSpec, work?:FeatureWork) {
  const shape=spec.cloudDesign?.proposal.shape;
  const garment=shape?.kind==='garment'?shape:undefined;
  const stuff = design.fill === 'loose-fiber' || design.panels.some((p) => p.form.kind === 'gore');
  const steps: AssemblyStep[] = [];
  function step(title: string, instruction: string, keys: string[]) {
    steps.push({
      title, instruction, stepNumber: steps.length + 1, pieceKeysUsed: [...new Set(keys)],
      piecesUsed: [...new Set(keys)].map((key) => surfaces.get(key)!.piece.name), diagramSvg: '',
    });
  }
  const loop=loopTurn(design,surfaces,spec);
  const preparation=loop?
    'Mark 100 mm along the greatest stretch on a scrap. Check that it extends to '+(100+loop.percent)+' mm and springs back. Lay the long direction of the piece along this stretch. Keep the grain arrow parallel to the selvage. Transfer both S1 marks and the dashed lines.':
    'Cut the listed copies on grain. Transfer the seam labels, both ends of each seam and any marked turning gap.';
  step('Cut and transfer marks',preparation,[...surfaces.keys()]);
  work?.steps('before',step);
  if(design.freeform) {
    freeformInstructions(design,allowance,step);
    return steps;
  }
  const placement=patchPocketPlacement(design,allowance);
  if (placement) {
    step(pocketPrep,'At the marked top, fold the 20 mm allowance twice to the wrong side, 10 mm each time. Stitch the pocket mouth 8 mm below the finished top, catching the inner fold. Press the other three allowances to the wrong side on the marked finished edges. Trim bulk at the lower corners.',[placement.patch]);
    step(pocketAttach,'Keep the sidewall flat, right side up. Transfer all three printed pocket placement lines. Lay the pocket right side up with the sides and bottom on those lines. Sew the marked U-shaped path 2 mm inside the folded edges. Backstitch each upper corner. Keep the '+placement.openingWidth+' mm mouth free and test access before closing the wall.',[placement.patch,placement.wall]);
  }
  if (design.bomber) {
    step('Fit the shell before cutting final fabric', (spec.additionalNotes ?? '') +
      ' Baste the set-in sleeves and try the shell over your intended layers. Check movement, wrist reach and waistband comfort.', [...surfaces.keys()]);
    for (const item of bomberPreparation(design.bomber,allowance)) step(item.title,item.text,item.pieces);
  } else if(garment){
    step('Fit the toile', (spec.additionalNotes ?? '')+' Mark the bust and waist levels on the toile. Baste adjoining panels and the closure, try on over the intended underlayers and check breathing, reaching and sitting. Correct the paper pattern in matched pairs before using the final cloth.',[...surfaces.keys()]);
    if(garment.style==='bomber')step('Prepare the multi-panel bomber', 'Mark the sleeve, shoulder, front and back interfaces. Baste the sleeve and check the distance from the wearer’s shoulder tip over the elbow to the finished wrist before closing the casing. Walk the stand collar around the neckline using the marked joins, starting at one front and ending at the other. Keep the two front ends free. Finish or bind raw seam allowances and fuse stay tape at both center-front zipper allowances.',[...surfaces.keys()]);
    else step('Stabilize the gown', 'Staystitch the open neckline, armholes and strap ends inside the allowance. Baste the shoulder straps, mark both side seams and check the front bust arc at the fullest level over the intended foundation garments. Check that the neckline lies flat while moving before binding. This unlined slip is intended to be worn over separate foundation garments.',[...surfaces.keys()]);
  }
  if (design.bomber) {
    const operations = new Map<string,{ pieces:string[]; text:Set<string> }>();
    for (const [i,join] of design.joins.entries()) {
      const title = join.operation ?? 'Sew seam S' + (i+1);
      const group = operations.get(title) ?? {pieces:[],text:new Set<string>()};
      group.pieces.push(join.a.panel,join.b.panel);
      if (join.instruction) group.text.add(join.instruction);
      if (join.turningGapMm) group.text.add('On the wearer’s '+gapLocation(design.bomber)+
        ', stop at the first mark and resume at the second. Backstitch at both marks. Leave the '+join.turningGapMm+
        ' mm opening free. Test the folded bulk on a sample before closing the shell.');
      operations.set(title,group);
    }
    for (const [title,group] of operations) {
      const ids=design.joins.flatMap((join,i)=>join.operation===title
        ? join.turningGapMm?['S'+(i+1)+'a','S'+(i+1)+'b']:
          join.intervals?.map((_,k)=>'S'+(i+1)+'.'+(k+1))??['S'+(i+1)] : []);
      step(title,[...group.text].join(' ') + (ids.length ? ' Match the printed seam IDs '+ids.join(', ')+'.' : ''),group.pieces);
    }
    step('Finish the inside edges',(design.bomber.collar && design.bomber.collar!=='rib'
      ? 'Keep the shaped stand upright. On an unlined jacket, turn under the inside neck allowance and slipstitch it over the neckline seam.'
      : 'Turn the collar ends under and slipstitch them at the neckline.')+' Keep the ends clear of the zipper teeth. Enclose the waistband ends behind the zipper tape. If the jacket is unlined, finish the exposed allowances and secure the turned inner rib edges to the shell seam from the inside.',design.finishes.map(f=>f.edge.panel));
    for (const [i,join] of design.joins.entries()) if (join.turningGapMm) {
      step('Turn and close S'+(i+1),'Unzip the front. Turn the jacket a little at a time through the marked '+
        join.turningGapMm+' mm opening in the wearer’s '+gapLocation(design.bomber)+
        '. Smooth the corners. Check the lining for twists and test the zipper. Press the allowances inward and close the turning gap by hand with ladder stitch through the folded edges.',[join.a.panel,join.b.panel]);
    }
    const finish=zipperFinishStep(design.bomber);
    if(finish)step(finish.title,finish.text,finish.pieces);
    return steps;
  }
  for (const detail of design.embroidery ?? []) {
    const panel = design.panels.find(p=>p.id===detail.panel);
    if (!panel || panel.form.kind !== 'loft-sheet') throw Error('Embroidery needs a developed shell panel.');
    step('Embroider '+(detail.label ?? detail.id), detail.style === 'arc' ?
      'Transfer the printed curve to the right side. Backstitch along it before joining this panel. Secure the thread on the wrong side.' :
      'Transfer the printed outline to the right side. Fill the marked shape with closely spaced embroidery stitches before joining this panel. Secure the thread on the wrong side.', [panel.id]);
  }
  for (const panel of design.panels.filter(p=>p.form.kind==='fitted-panel'))
    step('Sew darts on '+panel.label, 'Transfer both dart legs and the point to the wrong side of each copy. Bring the legs together, stitch from waist to point, and tie off the thread at the point. Press the dart toward the centre. Check the waist edge with the dart folded before binding.', [panel.id]);
  // Raw edges can be finished flat. Hems and binding follow structural assembly.
  for (const [i, f] of design.finishes.entries()) {
    if (loop || f.treatment === 'hem' || f.treatment === 'bind') continue;
    const { piece } = locate(f.edge, surfaces);
    const treatment = f.treatment === 'open' ? 'Finish the cut edge and leave it unjoined for access.'
        : 'Secure the cut edge with a finish suitable for the fabric.';
    step('Finish edge ' + (i + 1), cutLabel(f.edge, piece) + '. ' + treatment, [f.edge.panel]);
  }
  // Keep shell-only work and lining-only work independent, secure the
  // layers, then open through-slots while all panels are still flat.
  let stacked=false;
  let shaped=false;
  for (const [i, j] of design.joins.entries()) {
    if (!shaped && !j.overlay) {
      shapeSteps(design,step);
      shaped=true;
    }
    if(!stacked&&!j.overlay){
      work?.steps('through',step);
      stacked=true;
    }
    if(loop){
      step('Sew seam S1','Place the short ends right sides together without twisting. Match the S1 marks. Baste on the dashed line '+allowance+' mm in from the cut ends. Check that the '+loop.width+' mm relaxed loop fits before sewing with a narrow zigzag. Open the seam allowances.',[j.a.panel]);
      step(rimStep,'Work around one open rim at a time. Turn the '+loop.allowance+' mm allowance to the wrong side along the dashed line. Ease the outer curves and clip tight inward curves just short of the fold. Baste, then zigzag close to the raw edge through the folded allowance. Keep the opposite side clear. Repeat around the other rim. Test that both rims stretch and recover.',[j.a.panel]);
      continue;
    }
    const a = locate(j.a, surfaces), b = locate(j.b, surfaces);
    const reference = j.turningGapMm ? ` Leave the marked ${j.turningGapMm} mm turning gap unsewn.` : '';
    if (j.instruction) {
      step('Sew seam S' + (i + 1), `${j.instruction}${reference}`, [j.a.panel,j.b.panel]);
      continue;
    }
    if (j.zipperMm && garment) {
      const start='Sew seam S'+(i+1);
      if(j.zipperStyle==='separating')step(start, 'Install a '+j.zipperMm+' mm separating zipper between '+cutLabel(j.a,a.piece)+' and '+cutLabel(j.b,b.piece)+'. Separate the tapes. Baste the teeth just inside the center-front fold with the box at the finished hem and top stops below the neckline. Reconnect to check level hems and all panel seams. Stitch with a zipper foot, finish the tape edges and secure both ends.',[j.a.panel,j.b.panel]);
      else step(start, 'Install a '+j.zipperMm+' mm invisible zipper between '+cutLabel(j.a,a.piece)+' and '+cutLabel(j.b,b.piece)+'. The opening runs from the back neckline to hip level. Place each tape right sides together, sew beside the unrolled teeth, close the zipper and check each matching waist and hip mark. Secure the lower seam beneath the stop and bind the neckline over the tape ends.',[j.a.panel,j.b.panel]);
      continue;
    }
    if (j.zipperMm) {
      step('Sew seam S'+(i+1), `Install an invisible zipper with ${j.zipperMm} mm of usable teeth between ${cutLabel(j.a,a.piece)} and ${cutLabel(j.b,b.piece)}. Open it fully. With each tape against the right side of the fabric, align both top stops below the waist binding. Use a zipper foot to stitch the tapes. Close and check matching waist edges, then sew the seam below the lower stop.`, [j.a.panel,j.b.panel]);
      continue;
    }
    if (openingBank(j.a) || openingBank(j.b)) {
      const quarter= [j.a,j.b].some(e=>e.window?.part.endsWith('quarter'));
      const attachment=quarter?'Match this root quarter to its registered half of the bank. Align the dorsal center seam to the body-bank midpoint and the ventral center seam to the underside-bank midpoint. This orients the short curved rail upward.':'Stitch around this half of the marked opening.';
      step('Sew seam S'+(i+1), `Place ${cutLabel(j.a,a.piece)} against ${cutLabel(j.b,b.piece)} with right sides together. ${j.orientation==='opposite'?'Match the start of each side to the end of the other.':'Match the starts and ends.'} ${attachment} Reinforce both junctions with a few reverse stitches. Keep the passage open for turning and filling.`, [j.a.panel,j.b.panel]);
      continue;
    }
    if (j.overlay) {
      const edges=design.finishes.filter(f=>f.edge.panel===j.b.panel&&f.edge.copy===j.b.copy);
      const bound=edges.length&&edges.every(f=>f.treatment==='bind'&&f.allowanceMm===0);
      const tack=bound?'Align the raw edges. Baste 3 mm from the edge where the binding will cover the stitches.':
        'Baste the backing edge within the seam allowance to hold both layers in place.';
      step('Sew seam S' + (i + 1), `Lay ${cutLabel(j.a, a.piece)} against the wrong side of ${cutLabel(j.b, b.piece)}. Align the matching markings. ${tack}`, [j.a.panel, j.b.panel]);
      continue;
    }
    const ends = j.orientation === 'opposite'
      ? 'Match the start of the first edge to the end of the second edge.'
      : 'Match the starts to each other and the ends to each other.';
    const distribute = j.intervals ? ' Work in order between registration marks. '+
      j.intervals.map(({ratio},index)=>'Section '+(index+1)+' '+(ratio===1?'matches':
        j.mode+' the '+(ratio>1?'first':'second')+' edge by '+Number(((Math.max(ratio,1/ratio)-1)*100).toFixed(2))+'%')).join('. ')+'.'
      : j.mode === 'match' ? ''
      : ` ${j.mode === 'gather' ? 'Gather' : j.mode === 'stretch' ? 'Stretch' : 'Ease'} the appropriate edge evenly between marks. The first seam measures ${measureRef(a.ref, a.piece).toFixed(1)} mm and the second ${measureRef(b.ref, b.piece).toFixed(1)} mm.`;
    step('Sew seam S' + (i + 1), `Place ${cutLabel(j.a, a.piece)} against ${cutLabel(j.b, b.piece)} with right sides together. ${ends}${distribute} Stitch the marked seam using the ${allowance} mm allowance.${reference}`, [j.a.panel, j.b.panel]);
  }
  if(!stacked)work?.steps('through',step);
  if (!shaped) shapeSteps(design,step);
  for (const [i, j] of design.joins.entries()) {
    if (!j.turningGapMm) continue;
    step('Turn and close S' + (i + 1), 'Turn through the marked opening. ' +
      (stuff ? 'Push out the ends and add filling a little at a time. Distribute it evenly and check that the seams are smooth. ' : '') +
      'Fold the allowance inward and close the gap with small alternating hand stitches between the folded edges.', [j.a.panel, j.b.panel]);
  }
  for (const {i,f,binding} of orderBoundBanks(design)) {
    if (f.treatment !== 'hem' && (f.treatment !== 'bind' || design.fit)) continue;
    if (garment?.paneling==='princess') continue;
    const {piece,ref} = locate(f.edge,surfaces);
    if(f.treatment==='hem'&&Number.isInteger(ref.start)&&ref.end===ref.start+1&&
      (straightStation(piece.verticesMm,ref.start)||straightStation(piece.verticesMm,ref.end))){
      step('Finish edge '+(i+1),cutLabel(f.edge,piece)+'. Transfer each hem stop before sewing. '+
        'Stop the adjoining seam at the mark and backstitch. Finish the raw edges separately and press the seam open. '+
        'Continue the fold along the opening with '+(f.allowanceMm??allowance)+' mm turned in. '+
        'Stitch each lip separately near its inner edge. Reinforce the stop across the closed seam. Keep the opening clear.',
        [f.edge.panel]);
      continue;
    }
    const turn=design.drafting?.shaping?.find(s=>s.allowanceMm && s.panel===f.edge.panel &&
      s.intervals[0].edge===f.edge.edge);
    if (turn) {
      step('Finish edge '+(i+1),cutLabel(f.edge,piece)+'. Press the '+turn.allowanceMm+
        ' mm turn-up to the wrong side. '+(turn.op==='casing'?
          'Turn under 5 mm at the raw edge. Stitch along the printed casing guide and leave an opening for threading.':
          'Finish the raw edge and stitch along the printed hem guide.'),[f.edge.panel]);
      continue;
    }
    if(!design.bomber && garment?.style==='bomber' && f.treatment==='hem'){
      step('Finish edge '+(i+1),cutLabel(f.edge,piece)+'. Press the full printed casing allowance to the wrong side along the finished edge. Turn 5 mm under at its raw edge. Match the folds across adjacent panels before stitching a continuous waist or wrist casing. Leave access for threading elastic.',[f.edge.panel]);
      continue;
    }
    if(f.folds===2){
      if(f.treatment!=='hem'||f.allowanceMm===undefined||f.allowanceMm<6)throw Error('Check the fabric for both hem turns.');
      const depth=Number((f.allowanceMm/2).toFixed(3))+' mm';
      step('Finish edge '+(i+1),cutLabel(f.edge,piece)+'. Turn the raw edge '+depth+' to the wrong side and press. Turn another '+depth+' at the finished edge. The raw edge is now inside. Press and stitch close to the inner fold. Use the full '+f.allowanceMm+' mm hem allowance.',[f.edge.panel]);
      continue;
    }
    const hem=f.allowanceMm ? f.allowanceMm+' mm' : 'marked';
    const finish=f.treatment==='bind'
      ? binding || 'Start away from a seam. Open one fold of the bias tape and align the raw edges, right sides together. Sew in the crease, continuing across joined sections without cutting the tape. On a closed edge, turn under the starting end and overlap it with the tail. On an open edge, tuck both ends inside. Wrap the tape over the edge and stitch down the other fold.'
      : (garment?'Let the garment hang, then check the hem is level. ':'')+
        'Finish the raw edge. Press the '+hem+' allowance to the inside on the fold line. Match the folds where sections meet. Stitch close to the finished inner edge without stretching it.';
    step('Finish edge '+(i+1),cutLabel(f.edge,piece)+'. '+finish,[f.edge.panel]);
  }
  if(!design.bomber && garment?.style==='bomber')step('Thread the waist and wrist elastic', 'Thread 25 mm elastic into the waist casing and 20 mm elastic into each cuff. Check the waist and wrist lengths on the wearer before trimming. Anchor each waist end securely at the zipper allowance. Overlap cuff ends by 20 mm, secure with a box stitch, distribute fullness evenly and stitch casing openings closed.',[...surfaces.keys()]);
  if (garment?.style==='bridal-slip') layerSteps(garment,allowance,step);
  if (design.fit) step('Bind the stitched waist', 'Press the folded darts and seam allowances toward the centre. Match the waist edges and bind the complete rim with lightweight bias binding. Enclose the cut edge and fold the tape ends away from the zipper teeth, then check that the closure still opens freely.',design.panels.map(p=>p.id));
  work?.steps('after',step);
  if(design.drafting?.drawcord)cordSteps(design.drafting.drawcord,step);
  if(steps.length>300)throw Error('Split the sewing plan into sections of at most 300 steps.');
  return steps;
}

export function draftComponents(input: ConfirmedDraftSpec) {
  const design = getDesign(input);
  const spec = { ...input, baseSize: input.baseSize || 'Custom', componentDesign: design };
  if (!spec.objectName.trim()) throw new Error('Name this project before drafting.');
  if (!Number.isFinite(spec.seamAllowanceMm) || spec.seamAllowanceMm < 0 || spec.seamAllowanceMm > 35)
    throw new Error('Enter a seam allowance from 0 to 35 mm.');
  const width = Number(spec.options?.fabricWidthMm ?? 1400);
  if (!Number.isFinite(width) || width < 250 || width > 3500)
    throw new Error('Enter a usable fabric width from 250 to 3500 mm.');
  const surfaces = new Map(design.panels.map((p) => {
    try { return [p.id, makeSurface(p, spec.baseSize, design.panels, design.lofts ?? [])]; }
    catch (error) { throw new Error(p.label + ': ' + (error instanceof Error ? error.message : String(error))); }
  }));
  const fabric = spec.fabricType || 'Medium-weight woven fabric';
  const pieces = [...surfaces.values()].map((surface) => surface.piece);
  if (design.bomber) applyBomberMaterials(pieces,design.bomber,fabric);
  if (spec.cloudDesign?.proposal.shape.kind==='garment' && spec.cloudDesign.proposal.shape.overskirt) layerMaterials(pieces);
  const undersideColor=design.undersideColor ?? (spec.intent?.kind==='plush-shell' && pieces.some(p=>p.fabricZone==='Contrast')
    ? suggestUndersideColor(spec.primaryColor) : undefined);
  if(undersideColor){
    for(const piece of pieces) if(piece.fabricZone==='Contrast')
      piece.materialSpec=fabric+' · underside fabric '+undersideColor;
  }
  const work=replayFeatures(design,spec.seamAllowanceMm,{...spec.scaleMm,depth:spec.scaleMm.depth??0});
  work?.dress(pieces);
  dressShapes(design,pieces);
  const binding=design.drafting?bindingSchedule(design,e=>locate(e,surfaces)):undefined;
  const steps = orderAssemblySteps(spec, pieces, instructions(design, surfaces, spec.seamAllowanceMm,spec,work));
  const garment=spec.cloudDesign?.proposal.shape;
  const body=garment?.kind==='garment'?(spec.cloudDesign?.garmentMeasurements??blocks[garment.block]):undefined;
  const stuffed = design.fill === 'loose-fiber' || design.panels.some(p => p.form.kind === 'gore');
  const bundle: UniversalPatternBundle = {
    id: 'pat_' + crypto.randomUUID(), title: spec.objectName, category: spec.category,
    subSilhouette: spec.subSilhouette, primaryColor: spec.primaryColor, sourceType: spec.sourceType,
    unitSystem: spec.unitSystem, proficiencyLevel: spec.proficiencyLevel ?? 4, baseSize: spec.baseSize,
    draftSpec: spec, seamAllowanceMm: spec.seamAllowanceMm, availableSizes: [spec.baseSize],
    driveReferencesUsed: [], searchCitations: [], pieces, createdAt: new Date().toISOString(),
    validation: { passed: false, maxDeltaMm: 0, symbolCompletenessScore: 0, seamParityChecks: [], summaryNotes: [] },
    techPack: {
      fabricSummary: fabric, estimatedYardage: '', materials: [],
      notions: [
        ...(work?.hardware??[]),
        ...(design.drafting?.drawcord?cordStock(design.drafting.drawcord):[]),
        ...design.joins.filter(j=>j.zipperMm).map(j=>({item:j.zipperStyle==='separating'?'Separating front zipper':'Invisible zipper',spec:'Usable teeth: '+j.zipperMm+' mm',quantity:'1'})),
        ...(garment?.kind==='garment' && garment.overskirt && body ? [{
          item:'Organza waist stay tape',spec:'6 mm wide, non-stretch, matching the overlay',
          quantity:Math.ceil(body.waist + garment.waistEaseMm + 40)+' mm including ends',
        }] : []),
        ...(design.bomber ? bomberNotions(design.bomber) : garment?.kind==='garment' && garment.style==='bomber' && body ? [
          {item:'Waist elastic',spec:'25 mm wide. Fit to wearer before trimming.',quantity:Math.ceil((body.hip+60)/10)*10+' mm stock'},
          {item:'Cuff elastic',spec:'20 mm wide. Fit at wrist before joining.',quantity:'2 lengths of '+(body.wrist+45)+' mm stock'},
          {item:'Fusible stay tape',spec:'Stabilize both front zipper edges.',quantity:(2*(design.joins.find(j=>j.zipperStyle==='separating')?.zipperMm??0)+40)+' mm'},
        ]:[]),
        ...(design.finishes.some(f=>f.treatment==='bind') ? [{
          item:'Bias binding',spec:binding?'6 mm double-fold. '+binding.lengthMm+' mm of edge + '+binding.endsMm+
            ' mm for ends (80 mm per run). Round up to 50 mm.':'Lightweight folded binding',
          quantity:(binding?.stockMm??Math.ceil(design.finishes.filter(f=>f.treatment==='bind').reduce((total,f)=>{
            const edge=locate(f.edge,surfaces);
            return total+measureRef(edge.ref,edge.piece);
          },80)/50)*50)+' mm including ends',
        }] : []),
        ...(design.ornaments?.length ? [{item:'Embroidery thread',spec:'Colourfast stranded thread and a suitable needle',quantity:'1 skein'}] : []),
        { item: 'Thread', spec: 'Compatible with the fabric and needle', quantity: '1 spool' },
        ...(stuffed ? [{ item: 'Stuffing', spec: 'Washable fiber filling', quantity: 'Enough to fill without straining the seams' }] : []),
      ],
      cuttingInstructions: ['Print at actual size and measure both calibration marks.',
        ...pieces.map((p) => `${p.name} (${p.pieceKey}): cut ${p.cutQty}${p.mirror ? ' in mirrored pairs' : ''} from ${p.materialGroup ?? p.fabricZone.toLowerCase()} fabric.`)],
      cuttingLayoutSvg: '', assemblySteps: steps,
    },
  };
  const declare = (g: GraphBuilder) => {
    for (const panel of design.drafting?.separate ?? []) g.separateItem(panel);
    work?.declare(g);
    declareShapes(design,g);
    if(design.drafting?.drawcord)declareCord(design.drafting.drawcord,g,e=>locate(e,surfaces));
    if (design.bomber) declareBomber(g,design.bomber);
    else if (garment?.kind==='garment' && body){
      // Both endpoints are existing sewing-line vertices in the actual flat
      // piece. The measured chord is also the line transferred onto the toile.
      const bridal=garment.style==='bridal-slip';
      const torso=pieces.filter(p=>(bridal?/^gore\d+$/:/^shell\d+$/).test(p.pieceKey));
      function balance(label:string,row:number,target:number){
        const terms=torso.map(piece=>{
          const edges=piece.geometry?.edges;
          const a=edges?.find(e=>e.id==='left'+row)?.to;
          const b=edges?.find(e=>e.id==='right'+(row-1))?.to;
          if(!a||!b)throw Error(piece.name+' has an incomplete '+label.toLowerCase()+' station.');
          return {ref:line(piece.pieceKey,0,[a,b])};
        });
        g.dimension('Finished '+label.toLowerCase()+' circumference',target,terms,'exact',label+' line');
      }
      if(bridal){
        declareLayers(g,garment,body.waist+garment.waistEaseMm);
        balance('Hip',2,body.hip+garment.hipEaseMm);
        balance('Waist',3,body.waist+garment.waistEaseMm);
        balance('Bust',5,body.bust+garment.bustEaseMm);
      } else balance('Chest',2,body.bust+garment.bustEaseMm);
    }
    if (design.fit) {
      const fit=design.fit;
      if (!fit.confirmed) g.block('Confirm the measured waist, hip, fit and closure before printing.');
      if (/knit|stretch|elastane|spandex/i.test(fabric)) g.block('This fitted skirt development is checked for stable woven material.');
      const fitted=design.panels.filter(p=>p.form.kind==='fitted-panel');
      if (fitted.length!==2 || fitted.some(p=>p.quantity!==2)) {
        g.block('The fitted skirt needs two front and two back quarters.');
      } else {
        const terms=fitted.flatMap(panel=>[0,1].flatMap(copy=>
          ['waistStart','waistEnd'].map(edge=>({ref:locate({panel:panel.id,copy,edge},surfaces).ref}))));
        g.dimension('Finished waist including ease',fit.bodyWaist+fit.waistEase,terms);
        const hip=fitted.reduce((sum,p)=>sum+2*(p.form.kind==='fitted-panel'?p.form.finishedHip:0),0);
        if (Math.abs(hip-fit.bodyHip-fit.hipEase)>0.1) g.block('The four hip widths must include the measured hip and selected ease.');
        if (fit.bodyWaist+fit.waistEase+2*fit.zipper<fit.bodyHip+30)
          g.block('The open zipper and waist do not leave enough room to step in. Choose a longer closure.');
        if (design.joins.filter(j=>j.zipperMm===fit.zipper).length!==1)
          g.block('The fitted skirt needs one measured zipper opening matching the closure length.');
      }
    }
    for (const loft of design.lofts ?? []) {
      const errors = loftCircumferenceLoss(loft);
      g.data.blockers.push(...errors.flatMap((ring, i) => ring.differencePercent > 9
        ? [`Section ${i+1} on ${loft.id} loses ${ring.differencePercent.toFixed(1)}% of its smooth perimeter. Use more panels or a less elongated cross-section.`] : []));
    }
    if (stuffed && !design.joins.some(j => j.turningGapMm))
      g.block('A stuffed shell needs a seam with a turning gap of at least 50 mm.');
    for (const panel of design.panels.filter(p=>p.form.kind==='fitted-panel')) {
      const surface=surfaces.get(panel.id)!;
      const dart=surface.piece.darts[0];
      const step='Sew darts on '+panel.label;
      for (let copy=0;copy<panel.quantity;copy++) {
        g.finish(locate({panel:panel.id,copy,edge:'dartIntake'},surfaces).ref,'finish','Fold dart intake into waist',step,0);
        g.join('Dart '+panel.id+' '+(copy+1),line(panel.id,copy,[dart.leg1,dart.tip]),
          line(panel.id,copy,[dart.leg2,dart.tip]),step,{orientation:'same',overlay:'both'});
      }
    }
    const loop=loopTurn(design,surfaces,spec);
    for (const [i, f] of design.finishes.entries()) {
      const { ref } = locate(f.edge, surfaces);
      g.finish(ref, f.treatment === 'open' ? 'opening' : f.treatment === 'bind' ? 'finish' : f.treatment, 'Edge ' + f.edge.edge, loop ? rimStep : garment?.kind==='garment' && garment.paneling==='princess' ? princessFinish(f) : design.bomber ? 'Finish the inside edges' : f.treatment==='bind' && design.fit ? 'Bind the stitched waist' : 'Finish edge ' + (i + 1), f.allowanceMm);
    }
    for (const detail of design.embroidery ?? []) {
      const panel = design.panels.find(p=>p.id===detail.panel);
      if (!panel || panel.form.kind !== 'loft-sheet') throw Error('Embroidery needs a developed shell panel.');
      const form = panel.form;
      const target = design.lofts?.find(l=>l.id===form.target);
      if (!target) throw Error('The embroidery panel has no measured body surface.');
      const points = embroideryOnLoft(target,panel.form.sector,detail.triangle,detail.size,detail.style,detail.anchor,detail.widthMm).points;
      const mark = line(panel.id,0,points);
      g.join('Embroidery '+detail.id,mark,mark,'Embroider '+(detail.label ?? detail.id),{orientation:'same',overlay:'both'});
    }
    for (const [i, detail] of (design.ornaments ?? []).entries()) {
      const front=surfaces.get('face')?.piece;
      if(!front || !containsPlacement(front.verticesMm,detail.path,.02))
        throw Error('Keep every embroidery stroke on the front panel.');
      const ref=line(front.pieceKey,0,detail.path);
      g.dimension('Embroidery '+(i+1)+' stitch length', g.length(ref), [{ref}], 'exact', 'Detail '+(i+1));
    }
    const face=surfaces.get('face')?.piece.geometry,wall=surfaces.get('wall')?.piece;
    if (design.freeform) {
      g.span('Requested outline width','face','width',spec.scaleMm.width);
      g.span('Requested outline height','face','height',spec.scaleMm.height);
      if(design.freeform==='gusset') {
        if(!spec.scaleMm.depth) g.block('Enter the finished depth of the gusset.');
        else g.span('Requested finished side depth','wall','height',spec.scaleMm.depth);
      }
    }
    if(design.freeform==='gusset' && face?.edges.every(e=>e.kind==='line') && wall?.geometry) {
      // A single turn line per sharp corner lets the maker pivot both gusset
      // seams together. The short end join registers the closing corner.
      const turns=wall.geometry.edges.filter(e=>e.id.startsWith('near-')).slice(0,-1);
      for(const [i,turn] of turns.entries()) {
        const ref=line(wall.pieceKey,0,[turn.to,pt(turn.to.x,wall.heightMm)]);
        g.dimension('Gusset turn '+(i+1),wall.heightMm,[{ref}],'exact','Turn '+(i+1));
      }
    }
    const pocket=patchPocketPlacement(design,spec.seamAllowanceMm);
    if (pocket) declarePatchPocket(g,pocket);
    const assembled = new Set<string>();
    for (const [i, j] of design.joins.entries()) {
      const a = locate(j.a, surfaces).ref, b = locate(j.b, surfaces).ref;
      const id = 'S' + (i + 1), step = j.operation ?? 'Sew seam ' + id;
      const ratio = j.ratio ?? 1;
      if (j.zipperMm && (j.mode!=='match' || j.overlay || j.turningGapMm ||
          Math.abs(g.length(a)-j.zipperMm)>1 || Math.abs(g.length(b)-j.zipperMm)>1)) {
        g.block(id+' needs a matching zipper opening within 1 mm of its usable tape length.');
        continue;
      }
      if (j.overlay && (j.a.panel === j.b.panel || j.turningGapMm || j.mode !== 'match' || j.orientation !== 'same')) {
        g.block(id + ' needs a separate matching backing layer with starts aligned and no turning gap.');
        continue;
      }
      if (j.overlay && assembled.has(j.b.panel + '@' + j.b.copy))
        g.block(id + ' must secure the backing before the host panel is sewn to another piece.');
      if (!j.overlay) {
        assembled.add(j.a.panel + '@' + j.a.copy);
        assembled.add(j.b.panel + '@' + j.b.copy);
      }
      if ((j.mode === 'match') !== (ratio === 1)) {
        g.block(id + ' needs an explicit length ratio for its selected seam type.');
        continue;
      }
      const ribEdge=[a,b].some(ref=>surfaces.get(ref.piece)?.piece.materialGroup==='Rib knit');
      if (j.mode === 'stretch' && !ribEdge && !/knit|stretch|jersey|ribbing|elastane|spandex/i.test(fabric)) {
        g.block(id + ' calls for a stretch seam. Choose a compatible stretch fabric.');
      }
      if (j.mode === 'stretch') {
        const required = 100 * (Math.max(ratio, 1/ratio) - 1);
        const stretch=design.bomber && ribEdge ? design.bomber.ribStretchPercent : design.measuredStretchPercent;
        if (stretch === undefined || stretch + 0.01 < required)
          g.block(id + ' needs at least ' + required.toFixed(1) + '% measured stretch along the stitch edge.');
      }
      const options = {
        orientation: j.orientation, easeRatio: ratio, toleranceMm: j.toleranceMm,
        mechanics: j.mode,
        ...(j.zipperMm || j.registerEnds || openingBank(j.a) || openingBank(j.b) ? { registerEnds:true } : {}),
        overlay: j.overlay ? 'b' as const : undefined,
        insertion: design.bomber&&j.overlay&&j.a.panel===bomberIds.facingSupport?j.instruction:
          j.mode === 'match' ? undefined : j.mode + ' the longer or shorter edge to the marked intervals.',
      };
      if (j.intervals) {
        if (j.overlay || j.turningGapMm || j.zipperMm || a.kind!=='rim' || b.kind!=='rim')
          throw Error('Use registered intervals on a plain joining seam.');
        const section=(ref:typeof a,from:number,to:number)=>rim(ref.piece,ref.copy,
          from===0?ref.start:g.index(ref,from),to===1?ref.end:g.index(ref,to));
        let x=0,y=0;
        for (const [k,q] of j.intervals.entries()) {
          if (q.a<x || q.b<y || q.a===x && q.b===y) throw Error('Order the intervals on '+id+'.');
          const left=section(a,x,q.a),right=j.orientation==='same'?section(b,y,q.b):section(b,1-q.b,1-y);
          if (q.a===x || q.b===y)
            g.finish(q.a===x?right:left,'fold','Take-up on '+id,step,spec.seamAllowanceMm);
          else g.join(id+'.'+(k+1),left,right,step,{...options,registerEnds:true,easeRatio:q.ratio,
            mechanics:q.ratio===1?'match':j.mode,insertion:q.ratio===1?undefined:options.insertion});
          x=q.a;
          y=q.b;
        }
        if (x!==1 || y!==1) throw Error('Complete both walks on '+id+'.');
        continue;
      }
      if (!j.turningGapMm) {
        g.join(id, a, b, step, options);
        continue;
      }
      const length = g.length(a);
      if (j.mode !== 'match' || j.turningGapMm >= Math.min(length, g.length(b)) - 10) {
        g.block(id + ' needs an equal-length seam with room for the turning opening and secure stitches at both ends.');
        continue;
      }
      const lo = 0.5 - j.turningGapMm / (2 * length), hi = 1 - lo;
      function slice(ref: typeof a, from: number, to: number) {
        return rim(ref.piece, ref.copy, from === 0 ? ref.start : g.index(ref, from), to === 1 ? ref.end : g.index(ref, to));
      }
      // A small allowed difference in total seam walks must not scale
      // either bank of a measured opening. Split each bank independently.
      const measured=!!design.drafting && j.registerEnds;
      const startB=measured ? .5-j.turningGapMm/(2*g.length(b)) : j.orientation==='same'?lo:1-hi;
      const endB=measured?1-startB:hi;
      const first=slice(b,0,startB),last=slice(b,endB,1);
      const anchors=measured?{...options,registerEnds:false}:options;
      g.join(id + 'a', slice(a, 0, lo), j.orientation==='same'?first:last, step, anchors);
      g.join(id + 'b', slice(a, hi, 1), j.orientation==='same'?last:first, step, anchors);
      const final = 'Turn and close ' + id, gap = slice(a, lo, hi);
      const mate=slice(b,startB,endB);
      if(measured) {
        g.dimension(id+' turning gap A',j.turningGapMm,[{ref:gap}]);
        g.dimension(id+' turning gap B',j.turningGapMm,[{ref:mate}]);
      }
      if(design.bomber)measureAccess(g,design.bomber,gap,mate,j.turningGapMm);
      g.join(id + ' gap', gap, mate, final, options);
      g.opening('Turning opening ' + id, [gap], j.turningGapMm, final);
    }
    for (const panel of design.panels) {
      const p = surfaces.get(panel.id)!.piece;
      const form = panel.form;
      if (form.kind === 'panel' || form.kind === 'ellipse' || form.kind === 'circle') {
        g.span(p.name + ' stitch width', p.pieceKey, 'width', form.kind === 'circle' ? form.diameter : form.width);
        g.span(p.name + ' stitch height', p.pieceKey, 'height', form.kind === 'circle' ? form.diameter : form.height);
      } else if (form.kind === 'frustum') {
        for (const [key, diameter] of [['large', form.largeDiameter], ['small', form.smallDiameter]] as const) {
          if (diameter === 0) continue;
          const refs = (['A', 'B'] as const).map((suffix) => ({
            ref: locate({ panel: panel.id, copy: 0, edge: key + 'Rim' + suffix }, surfaces).ref,
          }));
          g.dimension(p.name + ' ' + key + ' circumference', Math.PI * diameter, refs);
        }
        g.dimension(p.name + ' slant seam', Math.hypot(form.axialLength, (form.largeDiameter - form.smallDiameter) / 2), [
          { ref: locate({ panel: panel.id, copy: 0, edge: 'seamStart' }, surfaces).ref },
        ]);
      } else if (form.kind === 'band') {
        g.span(p.name + ' finished depth', p.pieceKey, 'height', form.depth);
      } else if (form.kind === 'gore') {
        g.span(p.name + ' equatorial width per gore', p.pieceKey, 'width', Math.PI * form.diameter / form.panels);
      } else if (form.kind === 'fitted-panel') {
        const edge=(name:string)=>locate({panel:panel.id,copy:0,edge:name},surfaces).ref;
        g.dimension(p.name+' waist after dart intake',form.finishedWaist,[{ref:edge('waistStart')},{ref:edge('waistEnd')}]);
        g.span(p.name+' measured length',p.pieceKey,'height',form.length);
      } else if (form.kind === 'swept-appendage') {
        g.dimension(p.name + ' root width', form.quarter?form.mouth/2:form.mouth, [{ref:locate({panel:panel.id,copy:0,edge:'root'},surfaces).ref}]);
      } else if (form.kind === 'developed-strip' || form.kind === 'loft-sheet' || form.kind === 'loft-cap') {
        const outline = buildForm(form, design.panels, design.lofts).geometry;
        const raw = bounds(sampleGeometry(outline).points);
        g.span(p.name + ' developed width', p.pieceKey, 'width', raw.right - raw.left);
      } else {
        const raw = bounds(sampleGeometry(form.geometry).points);
        g.span(p.name + ' authored width', p.pieceKey, 'width', raw.right - raw.left);
        g.span(p.name + ' authored height', p.pieceKey, 'height', raw.bottom - raw.top);
      }
    }
  };
  return { bundle, spec, declare };
}
