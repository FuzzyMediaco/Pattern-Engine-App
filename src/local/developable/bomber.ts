import {facingPreparation,turningAccess} from './bomberAccess';
import {bandPlan,shortenNeck,sleevePlan} from './bomberTrim';
import {spreadBack} from './backPleat';
import {ribRecoveryProblem} from '../../stitch/rib';
import type { GarmentMeasurements, GarmentPlan } from '../../ai/garmentPlan';
import type { StitchPlan } from '../../stitch/plan';
import { placeWindow, windowIds } from '../../stitch/jacketWindow';
import type { Design, Endpoint } from './design';
import { pt, type Geometry } from './geometry';
import { bodice, edgeLength, outline, setInSleeve, straight } from './setInBlock';

export const bomberIds = {
  front: 'bomber-front', back: 'bomber-back', sleeve: 'bomber-sleeve',
  liningFront: 'bomber-lining-front', liningBack: 'bomber-lining-back', liningSleeve: 'bomber-lining-sleeve',
  facing: 'bomber-facing', facingSupport:'bomber-facing-support', cuff: 'bomber-cuff', collar: 'bomber-collar', band: 'bomber-band', bandTab:'bomber-band-tab',
  pocket: 'bomber-pocket', pocketBacking:'bomber-pocket-backing', undercollar:'bomber-undercollar', collarSupport:'bomber-collar-support',
} as const;

const port = (panel: string, edge: string, copy = 0): Endpoint => ({ panel, edge, copy });
const limit = (value: number, low: number, high: number) => Math.max(low, Math.min(value, high));

type Rail = readonly { name: string; length: number }[];

function foldedRib(upper: Rail, lower: Rail, depth: number) {
  const total = upper.reduce((sum, part) => sum + part.length, 0);
  let x = 0;
  const top = upper.map(part => straight('shell-' + part.name, pt(x += part.length, 0)));
  const bottom = [...lower].reverse().map((part, index) => {
    x -= part.length;
    return straight('lining-' + part.name, pt(index === lower.length - 1 ? 0 : x, depth * 2));
  });
  return outline(pt(0, 0), [
    ...top, straight('end-right', pt(total, depth * 2)), ...bottom, straight('end-left', pt(0, 0)),
  ]);
}

// Curve the upper edge into the neck with a constant-depth sector. Its longer
// rail matches the actual neckline. Unlike a rib, neither seam uses stretch.
function shapedStand(rail:Rail, layer:'shell'|'lining', depth:number) {
  const total=rail.reduce((sum,r)=>sum+r.length,0);
  const sweep=.62, radius=total/sweep, center=pt(total/2,-radius);
  const at=(s:number,r:number)=>pt(center.x+r*Math.sin(s/radius-sweep/2),center.y+r*Math.cos(s/radius-sweep/2));
  let length=0;
  const neck=rail.map(r=>({kind:'arc' as const,id:layer+'-'+r.name,center,
    radians:-r.length/radius,to:at(length+=r.length,radius)}));
  return outline(at(0,radius),[...neck,
    straight('end-right',at(total,radius-depth)),
    {id:'top',kind:'arc',center,radians:sweep,to:at(0,radius-depth)},
    straight('end-left',at(0,radius))]);
}

export const bomberNeckDrop=(shoulder:number)=>limit(shoulder*.172,59,88);

export function setInBomber(plan: GarmentPlan, body: GarmentMeasurements, stitch?:StitchPlan): Design {
  const length = plan.lengthMm, bandDepth = plan.waistbandDepthMm ?? 63, cuffDepth = plan.cuffDepthMm ?? 58;
  const chest = body.bust + plan.bustEaseMm, bodyLength = length - bandDepth;
  const hem = plan.hemSweepMm;
  if (length < 450 || length > 780 || plan.bustEaseMm < 100 || plan.waistEaseMm < 60)
    throw Error('This woven bomber needs a jacket length of 450–780 mm and room for layers at the chest and waist.');
  const hipLevel = body.shoulderToWaist + body.waistToHip;
  if (hem < Math.max(body.waist + 35, length >= hipLevel - 25 ? body.hip + plan.hipEaseMm : body.hip - 20) || hem > chest * 1.35)
    throw Error('Choose a hem that leaves room around the wearer at the jacket length.');
  const neckWidth = limit(body.shoulder * .20, 67, 112);
  const neckDrop = bomberNeckDrop(body.shoulder);
  const bicep = body.upperArm + limit(plan.bustEaseMm * .36, 55, 102);
  const underarm = Math.min(bodyLength - 115, Math.max(body.shoulder * .53 + 18, bicep * .54));
  const block = bodice({ halfShoulder: body.shoulder / 2 + 5, neckWidth, neckDrop, shoulderDrop: 23,
    underarm, quarterChest: chest / 4, quarterHem: hem / 4, shellLength: bodyLength });
  const recovery=plan.ribRecoveryPercent, thickness=plan.cuffThicknessMm;
  const recoveryProblem=ribRecoveryProblem(recovery,plan.ribStretchPercent);
  if(recoveryProblem)throw Error(recoveryProblem);
  const stretch=plan.ribStretchPercent??40;
  if(!Number.isFinite(stretch)||stretch<15||stretch>100)throw Error('Use rib knit with 15–100% recoverable stretch and check a swatch.');
  if(thickness!==undefined&&(!Number.isFinite(thickness)||thickness<=0||thickness>6))
    throw Error('Enter the uncompressed rib thickness in millimetres, up to 6 mm per layer.');
  const sleeveLength=plan.sleeveLengthMm??body.arm;
  if(!Number.isFinite(sleeveLength)||sleeveLength<360||sleeveLength>760)
    throw Error('Measure sleeve length from the shoulder seam to the finished cuff. Use 360–760 mm for this block.');
  const hand = body.handCircumference ?? body.wrist + 53;
  if (hand <= body.wrist) throw Error('Measure around the knuckles with the thumb tucked in. The hand measurement should exceed the wrist.');
  // On a doubled cuff, allow one layer of radial clearance at the
  // middle of the two layers. Verify the actual compressed bulk on a loop.
  const bulk=2*Math.PI*(thickness??0);
  const cuff = Math.max(body.wrist + 14 + bulk, (hand + 10 + bulk) / (1 + stretch / 100));
  const sleeveOpening = Math.min(Math.max(hand + 6, cuff / .86), cuff * (1 + stretch / 100));
  const cap=sleevePlan(block,plan);
  shortenNeck(block,plan.collarSetbackMm);
  const band=bandPlan(block,plan,body,stretch);
  const sleeve = setInSleeve(cap.front.cap,cap.back.cap,
    bicep, sleeveOpening, sleeveLength - cuffDepth);
  const lined = plan.lining !== 'unlined';
  const ids = bomberIds;
  const access=turningAccess(plan,block.lining,sleeve);
  const support=facingPreparation(plan.facingInterfacing??'none');
  const backPleat=lined&&plan.backPleatMm
    ? {intakeMm:plan.backPleatMm,anchorMm:Math.round(limit(bodyLength*.072,25,45))} : undefined;
  const shaped=stitch?.collar==='woven' || stitch?.collar==='corduroy';
  if (!lined && (stitch?.window || stitch?.lining))
    throw Error('Choose a lined jacket for a lining pocket or a separate lining material.');
  const design: Design = { version: 1, panels: [], joins: [], finishes: [] };
  const add = (id: string, label: string, geometry: Geometry, material: Design['panels'][number]['material'],
    quantity = 1, mirror = false) => design.panels.push({id,label,material,quantity,mirror,form:{kind:'outline',geometry}});
  add(ids.front,'Jacket front',block.front,'Main',2,true);
  add(ids.back,'Jacket back',block.back,'Main');
  add(ids.sleeve,'Set-in sleeve',sleeve,'Main',2,true);
  add(ids.facing,'Front zipper facing',block.facing,'Main',2,true);
  if(support)add(ids.facingSupport,'Front facing interfacing',structuredClone(block.facing),'Interfacing',2,true);
  if(lined){
    add(ids.liningFront,'Front lining',block.lining,'Lining',2,true);
    add(ids.liningBack,'Back lining',backPleat?spreadBack(block.back,backPleat.intakeMm):block.back,'Lining');
    add(ids.liningSleeve,'Sleeve lining',sleeve,'Lining',2,true);
  }
  const frontNeck = edgeLength(block.front,'neck'), backNeck = edgeLength(block.back,'neckRight');
  const neckRatio = shaped ? 1 : Math.max(.87, 1 / (1 + stretch / 100));
  const collarShell: Rail = [
    {name:'front0',length:frontNeck}, {name:'backRight',length:backNeck},
    {name:'backLeft',length:backNeck}, {name:'front1',length:frontNeck},
  ].map(p=>({...p,length:p.length*neckRatio}));
  const nearNeck = edgeLength(block.facing,'neckFacing') * neckRatio;
  const farNeck = edgeLength(block.lining,'neckLining') * neckRatio;
  const collarInside: Rail = [
    {name:'facing0',length:nearNeck},{name:'front0',length:farNeck},
    collarShell[1],collarShell[2],{name:'front1',length:farNeck},{name:'facing1',length:nearNeck},
  ];
  const collarDepth = plan.collarHeightMm ?? 32;
  if(shaped){
    const inside=shapedStand(collarInside,'lining',collarDepth);
    add(ids.collar,'Shaped outer stand collar',shapedStand(collarShell,'shell',collarDepth),'Contrast');
    add(ids.undercollar,'Shaped inner stand collar',inside,'Contrast');
    add(ids.collarSupport,'Collar interfacing',inside,'Interfacing');
  } else add(ids.collar,'Fold-over rib collar',foldedRib(collarShell,collarInside,collarDepth),'Contrast');
  const {outer:bandShell,inner:bandInside}=band;
  add(ids.band,'Fold-over rib waistband',foldedRib(bandShell,bandInside,bandDepth),'Contrast');
  if(band.tab)add(ids.bandTab,'Woven waistband end tab',
    foldedRib([{name:'tab',length:band.tab}],band.tabInner,bandDepth),'Main',2,true);
  const cuffs = [{name:'wrist',length:cuff}];
  add(ids.cuff,'Fold-over rib cuff',foldedRib(cuffs,cuffs,cuffDepth),'Contrast',2);

  let pocket: NonNullable<Design['bomber']>['pocket'];
  if(plan.pockets !== 'none'){
    const panelWidth = Math.min(chest,hem)/4;
    const width = Math.min(limit(body.bust*.14,118,175),panelWidth-80);
    const height = Math.min(width + 18, bodyLength - underarm - 53);
    if(width<94 || height<85) throw Error('This cropped body needs a little more room below the arm for a usable pocket.');
    pocket = {left:(panelWidth-width)/2 + 9,top:bodyLength-height-32,width,height};
    if(plan.pocketTackMm)pocket.tackMm=plan.pocketTackMm;
    if(plan.slantedMouth){
      // Keep room at both ends for reinforcement, then open the diagonal
      // far enough for half the measured hand girth plus entry ease.
      const need=Math.max(100,hand/2+12),maximum=width-24;
      const dropMm=Math.max(height*.55,Math.sqrt(Math.max(0,need**2-maximum**2)));
      const run=Math.max(width*.63,Math.sqrt(Math.max(0,need**2-dropMm**2)));
      if(dropMm>height-30||run>maximum+.001)
        throw Error('The hand needs a longer pocket opening. Increase the available jacket length or width.');
      pocket.slant={upperMm:width-run,dropMm};
    }
    const slant=pocket.slant;
    const geometry=outline(pt(0,0),[
      ...(slant?[straight('upper',pt(slant.upperMm,0))]:[]),
      straight('mouth',pt(width,slant?.dropMm??0)),straight('outside',pt(width,height)),
      straight('bottom',pt(0,height)),straight('inside',pt(0,0))]);
    add(ids.pocket,slant?'Slanted front patch pocket':'Front patch pocket',geometry,'Main',2,true);
    if(plan.patchBacking||slant){
      pocket.backing={fabric:plan.patchBacking??'poplin',gapMm:Math.round(limit(width*.47,55,80))};
      add(ids.pocketBacking,'Patch pocket backing',structuredClone(geometry),'Lining',2,true);
    }
  }
  const window=stitch?.window && placeWindow(stitch.window,{
    width:Math.min(chest,hem)/4-block.lining.start.x, top:underarm, bottom:bodyLength,
  });
  if(window){
    const {bagWidthMm:w,dropMm:d}=window;
    add(windowIds.bag,'Folded zipper pocket bag',outline(pt(0,0),[
      straight('top',pt(w,0)),straight('rightTop',pt(w,d)),straight('rightBottom',pt(w,d*2)),
      straight('bottom',pt(0,d*2)),straight('leftBottom',pt(0,d)),straight('leftTop',pt(0,0)),
    ]),'Lining');
    const sw=window.widthMm+24,sh=window.heightMm+24;
    add(windowIds.support,'Zipper window support',outline(pt(0,0),[straight('top',pt(sw,0)),straight('right',pt(sw,sh)),
      straight('bottom',pt(0,sh)),straight('left',pt(0,0))]),'Interfacing');
  }
  const fullOpening = length-neckDrop;
  const zipperMm = plan.zipperMm??Math.floor((fullOpening-5)/5)*5;
  if(!Number.isFinite(zipperMm)||zipperMm<100||fullOpening-zipperMm<5-1e-6||fullOpening-zipperMm>30+1e-6)
    throw Error('The separating zipper must leave 5–30 mm below the neckline. Check the jacket length and usable zipper length together.');
  design.bomber = {version:1,chestMm:chest,shoulderToHemMm:length,zipperMm,zipperStopInsetMm:fullOpening-zipperMm,
    ...(stitch?.collar && {collar:stitch.collar}),...(stitch?.lining && {lining:stitch.lining}),...(window && {window}),
    ...(plan.zipperTopstitchMm&&{zipperTopstitchMm:plan.zipperTopstitchMm}),
    ...(plan.neckStaystitch&&{staystitch:true}),...(backPleat&&{backPleat}),
    sleeveLengthMm:sleeveLength,...access,
    ...(support&&{facingInterfacing:plan.facingInterfacing}),
    ...(plan.collarSetbackMm && {collarSetbackMm:plan.collarSetbackMm}),
    frontCapEaseMm:cap.front.ease,backCapEaseMm:cap.back.ease,sleevePitchMm:cap.pitch,
    bandLengthMm:band.rib,bandSpanMm:band.span,bandWorkingPercent:band.required,bandReductionPercent:100*(1-band.ratio),
    ...(band.tab && {waistTabWidthMm:band.tab,waistTabFabric:plan.waistTabFabric??'shell'}),
    ribStretchPercent:stretch,measuredRibStretch:plan.ribStretchPercent !== undefined,
    ...(plan.ribStretchPercent!==undefined&&{declaredStretchPercent:plan.ribStretchPercent}),
    ...(recovery!==undefined&&{ribRecoveryPercent:recovery}),
    ...(thickness!==undefined&&{cuffThicknessMm:thickness}),
    handMm:hand,measuredHand:body.handCircumference!==undefined,sleeveOpeningMm:sleeveOpening,...(pocket && {pocket})};
  function geometry(id: string) {
    const piece = design.panels.find(candidate=>candidate.id===id)!;
    return (piece.form as {kind:'outline';geometry:Geometry}).geometry;
  }
  function join(a: Endpoint,b: Endpoint,instruction: string | undefined,options: Partial<Design['joins'][number]> = {}) {
    design.joins.push({a,b,orientation:'opposite',mode:'match',instruction,...options});
  }
  function rib(a: Endpoint,b: Endpoint,instruction: string,operation:string,orientation:Design['joins'][number]['orientation']='opposite') {
    const ratio = edgeLength(geometry(a.panel),a.edge)/edgeLength(geometry(b.panel),b.edge);
    join(a,b,instruction,{operation,orientation,registerEnds:true,...(Math.abs(ratio-1)<.00001 ? {} : {mode:'stretch',ratio})});
  }
  function finish(edge: Endpoint, allowance: number) {
    design.finishes.push({edge,treatment:'finish',allowanceMm:allowance});
  }
  function assemble(front: string,back: string,arm: string,isLining: boolean){
    const layer = isLining ? 'lining' : 'shell';
    for(const copy of [0,1]){
      const side=copy===0?'Right':'Left';
      const orientation=copy===0?'same':'opposite';
      join(port(front,'shoulder',copy),port(back,'shoulder'+side),'Sew the shoulders right sides together. Match the neckline ends and press the seams open.',{registerEnds:true,orientation,operation:'Join the '+layer+' shoulders'});
    }
    for(const copy of [0,1]){
      const side=copy===0?'Right':'Left';
      const orientation=copy===0?'same':'opposite';
      const operation='Set in the '+layer+' sleeves';
      const instruction='Pin the crown to the shoulder and match the single front and double back marks '+
        cap.pitch+' mm from the underarm. Sew flat below these marks. Distribute '+cap.front.ease.toFixed(1)+
        ' mm of front ease and '+cap.back.ease.toFixed(1)+' mm of back ease above them without pleating.';
      join(port(front,'armhole',copy),port(arm,'capFront',copy),instruction,{
        mode:cap.front.ease?'ease':'match',ratio:cap.front.ratio,intervals:cap.front.intervals(true),registerEnds:true,operation});
      join(port(back,'armhole'+side),port(arm,'capBack',copy),undefined,{
        mode:cap.back.ease?'ease':'match',ratio:cap.back.ratio,intervals:cap.back.intervals(copy===0),registerEnds:true,orientation,operation});
    }
    for(const copy of [0,1]){
      const side=copy===0?'Right':'Left';
      const orientation=copy===0?'same':'opposite';
      const operation='Close the '+layer+' sides and underarms';
      const opening=isLining&&access&&copy===(access.turningSide==='left'?0:1)?access:undefined;
      const gap={turningGapMm:opening?.turningGapMm,registerEnds:true};
      join(port(front,'side',copy),port(back,'side'+side),
        'Start at the wrist and sew across the underarm crossing to the hem. Keep the crossing seams aligned on both sides.',
        {registerEnds:true,orientation,operation,...(opening?.turningSeam==='side'?gap:{})});
      join(port(arm,'underarmFront',copy),port(arm,'underarmBack',copy),undefined,
        {operation,...(opening?.turningSeam==='sleeve'?gap:{})});
    }
  }
  if(support){
    for(const copy of [0,1]){
      for(const edge of geometry(ids.facing).edges)
        join(port(ids.facingSupport,edge.id,copy),port(ids.facing,edge.id,copy),support.instruction,
          {orientation:'same',overlay:true,registerEnds:true,operation:support.operation});
    }
  }
  if(shaped){
    for(const edge of geometry(ids.undercollar).edges)
      join(port(ids.collarSupport,edge.id),port(ids.undercollar,edge.id),
        'Test the interfacing on a scrap. Match the curved edges to the wrong side of the inner collar and baste inside the allowance, keeping the nap smooth.',
        {orientation:'same',overlay:true,operation:'Stabilize the inner collar'});
    for(const edge of ['end-left','top','end-right'])
      join(port(ids.collar,edge),port(ids.undercollar,edge),
        'Place the two collars right sides together. Sew the short ends and shorter curved top. Grade, clip and turn the corners. Roll the seam slightly inward and press on a towel to protect the pile. Leave the longer curved neckline open.',
        {orientation:'same',operation:'Shape the stand collar',registerEnds:true});
  }
  if(lined){
    for(const copy of [0,1])join(port(ids.facing,'liningEdge',copy),port(ids.liningFront,'facingEdge',copy),
      'Join the shell facings to the corresponding front linings right sides together. Keep the neckline and hem ends level.',{registerEnds:true,operation:'Join the facings to the lining'});
  }
  assemble(ids.front,ids.back,ids.sleeve,false);
  if(lined) assemble(ids.liningFront,ids.liningBack,ids.liningSleeve,true);
  for(const copy of [0,1]){
    join(port(ids.cuff,'end-left',copy),port(ids.cuff,'end-right',copy),
      'Close each cuff into a loop. Match the fold marks, press the seams flat and mark the quarter points.',{operation:'Sew the cuff loops'});
  }
  for(const copy of [0,1]){
    rib(port(ids.cuff,'shell-wrist',copy),port(ids.sleeve,'wrist',copy),
      'Align the cuff seams to the sleeve underarms. Stretch each cuff evenly around the wrist opening.','Attach the cuffs to the shell');
  }
  for(const copy of [0,1]){
    if(lined)rib(port(ids.cuff,'lining-wrist',copy),port(ids.liningSleeve,'wrist',copy),
      'Keep both sleeves and lining free of twists. Match the underarm seams on the inside cuff edges.','Attach the cuffs to the lining');
    else finish(port(ids.cuff,'lining-wrist',copy),7);
  }
  const attachTrim=(id:string,edge:string,outerRail:Rail,innerRail:Rail,frontEdge:(layer:'shell'|'lining')=>string)=>{
    const neckline=id===ids.collar;
    const trimName=neckline?'collar':'waistband';
    function attach(parts:Rail,layer:'shell'|'lining'){
      const woven=shaped && neckline;
      const panel=woven && layer==='lining' ? ids.undercollar : id;
      if(layer==='lining' && !lined) {
        parts.forEach(p=>finish(port(panel,layer+'-'+p.name),7));return;
      }
      for(const part of parts){
        const back = part.name.startsWith('back');
        const facing = part.name.startsWith('facing');
        const host = back ? (layer==='shell'?ids.back:ids.liningBack) : facing ? ids.facing :
          layer==='shell'?ids.front:ids.liningFront;
        const copy = back || part.name.endsWith('0') ? 0 : 1;
        const side = part.name.endsWith('Left')?'Left':'Right';
        const hostEdge = back ? edge+side : facing ? edge+'Facing' : frontEdge(layer);
        const sameDirection = neckline
          ? (layer==='shell' ? part.name==='front0' : ['backRight','backLeft','front1','facing1'].includes(part.name))
          : (layer==='shell' ? part.name!=='front0' : ['facing0','front0'].includes(part.name));
        const operation='Join the '+trimName+' to the '+(layer==='shell'?'shell':'lining and facings');
        if(woven){
          const same=layer==='lining' ? !sameDirection : sameDirection;
          join(port(panel,layer+'-'+part.name),port(host,hostEdge,copy),layer==='shell'
            ? 'Pin the outer stand to the neckline with the right sides together. Match the two front ends, shoulder points and center back. Stitch without stretching.'
            : 'Match the inner stand to the facings and lining. Keep the outer collar free. Clip the neckline curves, press the allowances into the stand and secure them together at the shoulders.',
            {operation,orientation:same?'same':'opposite',registerEnds:true});
          continue;
        }
        rib(port(id,layer+'-'+part.name),port(host,hostEdge,copy),layer==='shell'
          ? neckline?'Match the marked section ends and stretch only the rib edge as you stitch it to the shell.'
            : 'Match section ends. Spread the '+band.rib.toFixed(1)+' mm relaxed rib across the '+band.span.toFixed(1)+
              ' mm shell span ('+band.required.toFixed(1)+'% working stretch). Keep all woven edges flat.'
          : 'Join the other edge of the folded rib to the inside layer. Keep the shell seam out of the stitching.',operation,sameDirection?'same':'opposite');
      }
    }
    attach(outerRail,'shell');
    attach(innerRail,'lining');
  };
  attachTrim(ids.collar,'neck',collarShell,collarInside,layer=>layer==='shell'?'neck':'neckLining');
  if(plan.collarSetbackMm){
    for(const copy of [0,1])join(port(ids.front,'neckLead',copy),port(ids.facing,'neckLead',copy),
      'Keep each collar end '+plan.collarSetbackMm+' mm from center front. Sew the short front and facing edges together from each stop mark to the zipper seam. Keep the collar clear.',
      {orientation:'same',registerEnds:true,operation:'Close the collar setbacks'});
  }
  if(band.tab){
    for(const copy of [0,1]){
      join(port(ids.bandTab,'end-right',copy),port(ids.band,copy?'end-right':'end-left'),
        'With both folds open, sew each woven tab to its end of the rib, right sides together. Align folds, press seams toward the tabs and refold. Keep the outer ends free for the zipper.',
        {orientation:copy?'same':'opposite',operation:'Join the woven waistband tabs',registerEnds:true});
    }
    for(const copy of [0,1]){
      join(port(ids.bandTab,'shell-tab',copy),port(ids.front,'hemTab',copy),
        'Starting at center front, sew each '+band.tab+' mm tab to its front hem. Keep each tab flat and stop at the rib junction.',
        {operation:'Join the waistband to the shell',registerEnds:true});
      if(lined){
        const options={orientation:'same',operation:'Join the waistband to the lining and facings',registerEnds:true} as const;
        join(port(ids.bandTab,'lining-facing',copy),port(ids.facing,band.partialFacing?'hemTab':'hemFacing',copy),
          'Sew each inner tab to the marked facing'+(band.intoLining?' and lining':'')+' without stretching.',options);
        if(band.intoLining)join(port(ids.bandTab,'lining-front',copy),port(ids.liningFront,'hemTab',copy),undefined,options);
      } else {
        for(const part of band.tabInner)finish(port(ids.bandTab,'lining-'+part.name,copy),7);
        if(band.partialFacing)finish(port(ids.facing,'hemTab',copy),10);
      }
      finish(port(ids.bandTab,'end-left',copy),10);
    }
  }
  attachTrim(ids.band,'hem',bandShell,bandInside,layer=>layer==='shell'?'hem':'hemLining');
  for(const copy of [0,1]){
    join(port(ids.front,'zipper',copy),port(ids.facing,'zipper',copy),
      'Baste one separating zipper tape to this shell front and the corresponding waistband end, teeth in from the cut edge. Sandwich the tape with the facing, then stitch with a zipper foot. Check hem and neckline alignment before sewing the second tape.',{registerEnds:true,orientation:'same',operation:'Install the zipper and close the front facings'});
  }
  for(const end of ['end-left','end-right']){
    if(!band.tab)finish(port(ids.band,end),10);
    if(!shaped) finish(port(ids.collar,end),10);
  }
  if(!lined)for(const copy of [0,1]){
    finish(port(ids.facing,'liningEdge',copy),10);
    finish(port(ids.facing,'neckFacing',copy),10);
    finish(port(ids.facing,'hemFacing',copy),10);
  }
  return design;
}
