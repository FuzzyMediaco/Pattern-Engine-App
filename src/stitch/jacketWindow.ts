import type { Point2D, UniversalPatternBundle } from '../types/pattern';
import type { StitchPlan } from './plan';
import { containsPlacement } from '../local/surfaceContainment';

export type WindowInput = NonNullable<StitchPlan['window']>;
export type WindowPlacement = WindowInput & { cx:number; cy:number; bagWidthMm:number; dropMm:number };

export const windowIds = {
  lining: 'bomber-lining-front', bag: 'bomber-window-bag', support: 'bomber-window-support',
} as const;
export const windowTitles = [
  'Support the pocket opening', 'Stitch the window box', 'Cut the window and Y clips',
  'Turn the pocket through', 'Set the pocket zipper', 'Close the pocket bag',
] as const;
export const bagInsetMm = 26;

// All views use the same local coordinates. The clip guides stop short of the
// stitches. The maker checks each thread under magnification before turning.
export function windowGeometry({widthMm:w,heightMm:h,zipMm:z}: WindowInput, x:number, y:number) {
  const box = rectangle(x,y,w,h);
  const stops = [{x:x-z/2,y},{x:x+z/2,y}];
  const inset = Math.max(6,h*.8);
  const mid = [{x:x-w/2+inset,y},{x:x+w/2-inset,y}];
  const cuts = [mid, ...box.slice(0,4).map((corner,i) => {
    const from = mid[i===0 || i===3 ? 0 : 1];
    const keep = .75 / Math.hypot(from.x-corner.x,from.y-corner.y);
    return [from, {x:corner.x+(from.x-corner.x)*keep, y:corner.y+(from.y-corner.y)*keep}];
  })];
  return {box,cuts,stops};
}

export function rectangle(x:number,y:number,w:number,h:number) {
  return [{x:x-w/2,y:y-h/2},{x:x+w/2,y:y-h/2},{x:x+w/2,y:y+h/2},{x:x-w/2,y:y+h/2},{x:x-w/2,y:y-h/2}];
}

export function windowPractice({widthMm,heightMm,zipMm}:WindowInput) {
  const sheetWidthMm = Math.max(widthMm+40,zipMm+20), sheetHeightMm = heightMm+50;
  return {widthMm,heightMm,zipMm, sheetWidthMm, sheetHeightMm,
    supportWidthMm:widthMm+24, supportHeightMm:heightMm+24,
    ...windowGeometry({widthMm,heightMm,zipMm},sheetWidthMm/2,sheetHeightMm/2)};
}

export function placeWindow(input:WindowInput, space:{width:number; top:number; bottom:number}) : WindowPlacement {
  const {widthMm:w,heightMm:h,zipMm:z} = input;
  if (![w,h,z].every(Number.isFinite) || w<80 || w>220 || h<7 || h>16)
    throw Error('Choose a pocket opening 80–220 mm long and 7–16 mm high.');
  if (z<w+6 || z>w+50)
    throw Error('Choose a nylon coil zipper 6–50 mm longer than the pocket window to keep both stops clear.');
  const bagWidthMm = Math.max(z+16,w+30), dropMm = Math.min(188,space.bottom-space.top-30);
  if(bagWidthMm+12>space.width || dropMm<115)
    throw Error('The pocket bag must clear the facing, underarm, side and hem. Shorten the zipper and window or choose a longer, wider panel.');
  return {...input,bagWidthMm,dropMm,cx:space.width/2,cy:space.top+12+bagInsetMm};
}

const same = (a:Point2D[],b:Point2D[]) => a.length===b.length &&
  a.every((p,i)=>Math.hypot(p.x-b[i].x,p.y-b[i].y)<.05);

export function pocketSteps(w:WindowPlacement) {
  const text=[
    'Use only the wearer’s left front lining (copy 1). Rehearse on scraps. Center the organza on its wrong side and hand-baste around the support outline. Keep the other lining away. Transfer marks with thread on silk.',
    'Lay the short end of the unfolded pocket bag on the lining, right sides together, matching the two '+w.widthMm+' × '+w.heightMm+' mm rectangles. The long tail points down. Check all four corners with pins. Stitch the complete box through all three layers with a short straight stitch, pivoting with the needle down.',
    'Stop and check the four seams and corners. Open the bag out flat. Cut only the center line and four diagonal clips through the three stitched layers. Stop just short of each corner stitch. Keep the opposite front, shell and zipper clear.',
    'Pull the whole bag through to the wrong side. Roll the seam inward, ease the corners open with a blunt point and press through a cloth. Check the box lies flat. Remove the temporary support basting.',
    'Center the '+w.zipMm+' mm nylon coil between the stop marks, pull facing out through the opening and slider inside the box. Baste the tape to the turned window. Test the slide and item clearance. With a zipper foot, edgestitch 2 mm around the box, moving the pull out of the way. Hand-bar the ends through the coil clear of hard stops. Trim loose tape inside the bag seams.',
    'Lift the lining away. Fold the free end of the bag up on the marked fold toward the zipper tape, right sides together. Match the two short edges. Sew the top and both sides of the bag only, keeping the lining clear. Finish raw edges. Test both zipper travel and access before attaching the facing.',
  ];
  return windowTitles.map((title,i)=>({title,pieces:Object.values(windowIds),text:text[i]}));
}

export function jacketBlockers(pattern:UniversalPatternBundle):string[] {
  const spec=pattern.draftSpec, bomber=spec?.componentDesign?.bomber;
  if (!bomber) return [];
  const errors:string[]=[];
  const piece=(id:string)=>pattern.pieces.find(p=>p.pieceKey===id);
  const request=spec?.stitch;
  if (request?.collar && request.collar!==(bomber.collar ?? 'rib') ||
      request?.lining && request.lining!==bomber.lining)
    errors.push('The collar or lining differs from the selected fabric. Redraft before printing.');
  if(bomber.collar && bomber.collar!=='rib' &&
    (!piece('bomber-undercollar') || !piece('bomber-collar-support') ||
      !piece('bomber-collar')?.geometry?.edges.some(e=>e.kind==='arc')))
    errors.push('The shaped collar requires its matching undercollar and stabilizer.');
  const w=bomber.window, requested=request?.window;
  if(!w && !requested) {
    if(piece(windowIds.support) || piece(windowIds.bag)) errors.push('A saved pocket panel has lost its registered window.');
    return errors;
  }
  if(!w || !requested || w.widthMm!==requested.widthMm || w.heightMm!==requested.heightMm || w.zipMm!==requested.zipMm)
    return [...errors,'The pocket hardware or opening changed. Redraft both window faces together.'];
  const {widthMm:width,heightMm:height,zipMm,cx,cy,bagWidthMm,dropMm}=w;
  const bag=piece(windowIds.bag), host=piece(windowIds.lining), support=piece(windowIds.support);
  const expected=windowPractice(w);
  if(!bag || !host || !support || bag.cutQty!==1 || support.cutQty!==1 || host.cutQty!==2 || !host.mirror ||
    Math.abs(bagWidthMm-Math.max(zipMm+16,width+30))>.01 || dropMm<115 ||
    Math.abs(bag.widthMm-bagWidthMm)>.01 || Math.abs(bag.heightMm-2*dropMm)>.01 ||
    Math.abs(support.widthMm-expected.supportWidthMm)>.01 || Math.abs(support.heightMm-expected.supportHeightMm)>.01 ||
    !containsPlacement(host.verticesMm,rectangle(cx,cy-bagInsetMm+dropMm/2,bagWidthMm,dropMm),.01))
    return [...errors,'The bag and support must fit inside the front lining before it is closed.'];
  if (zipMm<width+6 || zipMm>width+50 || bagWidthMm<zipMm+16 ||
    !pattern.techPack.notions.some(n=>n.item==='Pocket coil zipper' && n.quantity==='1' && n.spec.startsWith(zipMm+' mm ')))
    errors.push('Check the pocket zipper length, stop clearance and tape width.');
  for(const [panel,x,y] of [[host,cx,cy],[bag,bagWidthMm/2,bagInsetMm]] as const) {
    const {box,cuts,stops}=windowGeometry(w,x,y);
    // Extra marks are dangerous too. A second cutting guide on the opposite
    // mirrored copy can ruin a valid piece even when the correct one exists.
    function marked(label:string,paths:Point2D[][]){
      const actual=panel.constructionMarks?.filter(m=>m.kind==='placement' && m.label===label)??[];
      return actual.length===paths.length && paths.every(path=>actual.some(m=>m.copy===0 && same(m.points,path)));
    }
    const placement=panel===host ?
      marked('Support outline',[rectangle(cx,cy,expected.supportWidthMm,expected.supportHeightMm)]) :
      marked('Fold up after zipper',[[{x:0,y:dropMm},{x:bagWidthMm,y:dropMm}]]);
    if(!placement || !marked('Sew box',[box]) || !marked('Clip after sewing',cuts) ||
       !marked('Zip stop',stops.map(({x,y})=>[{x,y:y-height/2},{x,y:y+height/2}])))
      errors.push(panel.name+' needs the matching pocket box, zipper stops and protected clip marks.');
  }
  const graph=pattern.constructionGraph?.sizes.find(size=>size.size===pattern.baseSize);
  const boxJoin=graph?.joins.find(j=>j.id==='Sew box');
  if(!boxJoin || boxJoin.a.piece!==host.pieceKey || boxJoin.b.piece!==bag.pieceKey ||
     boxJoin.a.copy!==0 || boxJoin.b.copy!==0 || boxJoin.orientation!=='same' || boxJoin.step!==windowTitles[1] ||
     !graph?.openings.some(o=>o.label==='Inside zipper window' && o.minimumMm===width && o.step===windowTitles[4])) {
    errors.push('Restore the matched left-side pocket seam and its measured opening before printing.');
  }
  for(const operation of pocketSteps(w)){
    const steps=pattern.techPack.assemblySteps.filter(s=>s.title===operation.title);
    if(steps.length!==1||steps[0].sourceInstruction!==operation.text){
      errors.push('Restore the registered zipper-window instructions before cutting.');break;
    }
  }
  const sequence=windowTitles.map(title=>pattern.techPack.assemblySteps.findIndex(s=>s.title===title));
  if(sequence.some((v,i)=>v<0 || i>0 && v<=sequence[i-1])) errors.push('Support and sew the window before slashing. Turn, set the zipper and close the bag in order.');
  return errors;
}
