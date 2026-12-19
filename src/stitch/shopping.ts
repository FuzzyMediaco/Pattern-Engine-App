import {bomberAccessProblems} from '../local/developable/bomberChecks';
import {ribRecoveryProblem} from './rib';
import { materialGroup, planCuttingLayout, transformPoint, type PrintRepeat } from '../local/materialLayout';
import { measureRef } from '../local/graphBuilder';
import { draftComponents } from '../local/developable/draft';
import type { LibraryWorkspace } from '../local/library';
import type { PaperFormat, Point2D, UniversalPatternBundle as Pattern } from '../types/pattern';
import { reusablePaperTemplates } from '../utils/printTemplates';
import { practicePlan, type PracticeCut } from './practicePlan';
import { waistPlan } from './trouserWaist';

export type KitStock = { widths: Record<string,number>; shrink: number; repeat?: PrintRepeat };
export const defaultStock: KitStock = { widths: {}, shrink: 3 };
export type KitSettings = { stock: KitStock; paper: PaperFormat; multiSize: boolean; reuseTemplates: boolean };

// Paper and available cloth are maker preferences. Keep them out of the
// shared design, and restore them only in the same account and project.
const settingsKey = (p:Pattern,w:LibraryWorkspace) => JSON.stringify([w??'legacy',p.atelier?.project??p.id]);
const localSettings = new Map<string,KitSettings>();
export function saveKitSettings(p:Pattern,w:LibraryWorkspace,settings:KitSettings) {
  if(w===null)return;
  const key=settingsKey(p,w);
  try {
    localStorage.setItem('pe:material:v2:'+key,JSON.stringify(settings));
    localSettings.delete(key);
  } catch { localSettings.set(key,settings); }
}
export function readKitSettings(p:Pattern,w?:LibraryWorkspace):KitSettings {
  const pair=reusablePaperTemplates(p.pieces).length<p.pieces.length;
  const initial:KitSettings={paper:'letter',multiSize:false,reuseTemplates:pair,stock:defaultStock};
  if(w===null)return initial;
  const key=settingsKey(p,w);
  try {
    const value=localSettings.get(key) ?? JSON.parse(localStorage.getItem('pe:material:v2:'+key)??'null');
    const stock:KitStock=value?.stock ?? {
      widths:JSON.parse(localStorage.getItem('pe:material:v1:'+key)??'{}'),shrink:3,
    };
    if(!stock.widths || typeof stock.widths!=='object' || Array.isArray(stock.widths) ||
      !Object.values(stock.widths).every(Number.isFinite) || !Number.isFinite(stock.shrink) ||
      (stock.repeat && ![stock.repeat.across,stock.repeat.along].every(Number.isFinite))) return initial;
    return {
      paper:value?.paper==='a0'||value?.paper==='a4'?value.paper:'letter',
      reuseTemplates:pair && value?.reuseTemplates!==false,
      multiSize:p.availableSizes.length>1 && value?.multiSize===true,
      stock,
    };
  } catch { return initial; }
}
const rounded = (n:number) => Number(n.toFixed(3));
const mm = (n:number) => rounded(n)+' mm';
const graph = (p:Pattern) => p.constructionGraph?.sizes.find(s=>s.size===p.baseSize);
const area = (points:Point2D[]) => Math.abs(points.reduce((s,a,i)=>{
  const b=points[(i+1)%points.length];
  return s+a.x*b.y-a.y*b.x;
},0))/2;

// A dedicated end strip makes every exercise possible even if the remnants
// between cut shapes are too small or the wrong way round. Dimensions on the
// shop floor are measured after washing. Compensate length shrinkage once.
function reservePractice(cuts:PracticeCut[],width:number) {
  let x=0,y=8,depth=0;
  return cuts.map(cut=>{
    if(x+cut.width>width+.001){x=0;y+=depth+8;depth=0;}
    const slot={...cut,x,y};
    x+=cut.width+8;
    depth=Math.max(depth,cut.height);
    return slot;
  });
}

export function purchaseCheck(p:Pattern,rolls:Record<string,number>,shrink:number,repeat?:PrintRepeat,cutPieces=p.pieces) {
  let scraps:PracticeCut[]=[], practiceError='';
  try {scraps=practicePlan(p).cuts;}
  catch(e){practiceError=e instanceof Error?e.message:'Check the practice materials.';}
  const standard=Number(graph(p)?.brief.fabricWidthMm??p.draftSpec?.options?.fabricWidthMm??1400);
  return [...new Set(cutPieces.map(materialGroup))].map(zone=>{
    const width=Object.hasOwn(rolls,zone)?rolls[zone]:standard;
    const pieces=cutPieces.filter(x=>materialGroup(x)===zone);
    const item=zone+' fabric';
    const spec=p.techPack?.materials.find(m=>m.item===item)?.spec ?? pieces[0].materialSpec ?? zone;
    const defaults={zone,width,item,spec,shrink,repeat};
    function error(problem:string){
      return {...defaults,problem,length:0,lengthMm:0,ok:false,cutAreaMm2:0,scrapAreaMm2:0,
        practiceMm:0,practice:[] as ReturnType<typeof reservePractice>,
        placements:[] as ReturnType<typeof planCuttingLayout>[number]['placements']};
    }
    if(practiceError)return error(practiceError);
    if(!(width>0&&width<=6000&&shrink>=0&&shrink<=40))return error('Check width and shrinkage.');
    if(repeat&&![repeat.across,repeat.along].every(n=>Number.isFinite(n)&&n>=0&&n<=3000))
      return error('Use a print repeat between 0 and 3000 mm.');
    const bad=pieces.find(x=>!Number.isInteger(x.cutQty)||x.cutQty<1||
      x.cutOnFold&&(!x.foldEdgeEnd||!x.foldEdgeStart||
        Math.hypot(x.foldEdgeEnd.x-x.foldEdgeStart.x,x.foldEdgeEnd.y-x.foldEdgeStart.y)<.01)||
      Math.hypot(x.grainlineEnd.x-x.grainlineStart.x,x.grainlineEnd.y-x.grainlineStart.y)<.01);
    if(bad)return error('Check count, fold and grain on '+bad.name+'.');
    const {placements,lengthMm}=planCuttingLayout(pieces,width,repeat)[0];
    let cutAreaMm2=0;
    for(const {bounds:b,piece,unfolded,transform} of placements){
      const span=b.right-b.left;
      if(!(span>0&&b.bottom>b.top&&b.left>=0&&b.top>=0&&b.bottom<=lengthMm+.001))
        return error('Check the cutting bounds of '+piece.name+'.');
      if(b.right>width+.001)return error(piece.name+' needs '+Math.ceil(span)+' mm usable width on grain. Choose a wider roll.');
      for(const mark of piece.constructionMarks??[]){
        if(mark.kind!=='nap')continue;
        const [a,c]=mark.points.map(point=>transformPoint(point,transform));
        if(!c||c.y<=a.y||Math.abs(c.x-a.x)>.05)return error('Check nap against the grain on '+piece.name+'.');
      }
      cutAreaMm2+=area(piece.seamAllowanceVerticesMm?.length?piece.seamAllowanceVerticesMm:piece.verticesMm)*(unfolded?2:1);
    }
    const practice=reservePractice(scraps.filter(c=>c.zone===zone),width);
    const oversized=practice.find(c=>c.width>width+.001);
    if(oversized)return error('Practice for “'+oversized.purpose+'” needs '+mm(oversized.width)+' of usable width.');
    const practiceMm=Math.ceil(Math.max(0,...practice.map(c=>c.y+c.height)));
    const minimum=(lengthMm+practiceMm)/(1-shrink/100);
    // Buy in 5 cm increments, rounding up before turning mm into display units.
    const length=50*Math.ceil(minimum/50);
    const scrapAreaMm2=width*(lengthMm+practiceMm)-cutAreaMm2-practice.reduce((s,c)=>s+c.width*c.height,0);
    if(!(scrapAreaMm2>=-.01&&cutAreaMm2>0&&Number.isFinite(length)))return error('Recheck the occupied area on '+zone+'.');
    return {...defaults,placements,lengthMm,length,ok:true,problem:'',practiceMm,practice,cutAreaMm2,scrapAreaMm2:Math.max(0,scrapAreaMm2)};
  });
}
export type PurchaseRow = ReturnType<typeof purchaseCheck>[number];

export function stockRows(p:Pattern,stock:KitStock=defaultStock){
  return purchaseCheck(p,stock.widths,stock.shrink,stock.repeat);
}
// Each alternate size is an independent cutting option. Preserve the printed
// grade's coordinate frame, including shifts in folds and direction marks.
// The common practice sheet uses the base-size sample for all options.
export function alternateStock(p:Pattern,stock:KitStock=defaultStock) {
  return p.availableSizes.filter(size=>size!==p.baseSize).map(size=>{
    const design=p.constructionGraph?.sizes.find(s=>s.size===size)?.brief.componentDesign;
    const original=design&&p.draftSpec?draftComponents({...p.draftSpec,baseSize:size,componentDesign:design}).bundle:undefined;
    const pieces=p.pieces.map(piece=>{
      const g=piece.gradedContours.find(c=>c.sizeLabel===size);
      if(!g?.cutPoints?.length || !g.cutPathD)throw Error('Missing cut for '+piece.name+', size '+size+'.');
      const source=original?.pieces.find(q=>q.pieceKey===piece.pieceKey)??piece;
      return {...piece,geometry:g.geometry,verticesMm:g.points,pathD:g.pathD,seamAllowancePathD:g.cutPathD,
        seamAllowanceVerticesMm:g.cutPoints,constructionMarks:g.constructionMarks,
        grainlineStart:g.grainlineStart??source.grainlineStart,grainlineEnd:g.grainlineEnd??source.grainlineEnd,
        foldEdgeStart:g.foldEdgeStart??piece.foldEdgeStart,foldEdgeEnd:g.foldEdgeEnd??piece.foldEdgeEnd};
    });
    const rows=purchaseCheck(p,stock.widths,stock.shrink,stock.repeat,pieces);
    return {size,rows,notions:notionList(original??{...p,pieces})};
  });
}
export function requireStock(p:Pattern,stock?:KitStock,multiSize=false){
  const rows=stockRows(p,stock);
  const problems=rows.filter(r=>!r.ok).map(r=>r.zone+' · '+r.problem);
  if(multiSize)for(const option of alternateStock(p,stock))
    for(const row of option.rows)if(!row.ok)problems.push(option.size+' · '+row.zone+' · '+row.problem);
  if(problems.length || !rows.length)throw Error('Printing is on hold. '+(problems.join(' ')||'No measured cuts.'));
  return rows;
}

export function openingWalks(p:Pattern) {
  const pieces=new Map(p.pieces.map(piece=>[piece.pieceKey,piece]));
  return (graph(p)?.openings??[]).map(o=>({
    ...o, length:o.refs.reduce((n,ref)=>n+measureRef(ref,pieces.get(ref.piece)!),0),
  }));
}

// Compare the installed operations with the bill, including quantities on
// designs saved before the current issue format. Never trust validation.passed.
export function kitBlockers(p:Pattern):string[] {
  const problems=stockRows(p).flatMap(r=>r.ok?[]:[r.zone+' · '+r.problem]);
  const spec=p.draftSpec,design=spec?.componentDesign;
  const notions=p.techPack.notions;
  const stale='The zipper length or count does not match its installed opening. Rebuild the supply list.';
  if(['backpack','tote','pouch'].includes(spec?.constructionId??'')){
    const zipper=openingWalks(p).find(o=>o.label==='Zipped opening');
    const rows=notions.filter(n=>n.item==='Zipper');
    const printed=/^1, ([\d.]+) mm between end seams$/.exec(rows[0]?.quantity??'');
    if(zipper ? rows.length!==1||!printed||Math.abs(Number(printed[1])-zipper.length)>.11 : rows.length>0)
      problems.push(stale);
  }
  if(design){
    const expected=design.joins.filter(j=>j.zipperMm).map(j=>
      (j.zipperStyle==='separating'?'Separating front zipper':'Invisible zipper')+' · Usable teeth: '+j.zipperMm+' mm · 1');
    const installed=notions.filter(n=>n.item==='Separating front zipper'||n.item==='Invisible zipper')
      .map(n=>[n.item,n.spec,n.quantity].join(' · '));
    if(JSON.stringify(expected.sort())!==JSON.stringify(installed.sort()))problems.push(stale);
    if(design.bomber){
      const b=design.bomber,shape=spec?.cloudDesign?.proposal.shape;
      const plan=shape?.kind==='garment'&&shape.style==='bomber'?shape:undefined;
      problems.push(...bomberAccessProblems(p,plan));
      const recovery=ribRecoveryProblem(b.ribRecoveryPercent,b.declaredStretchPercent)??
        ribRecoveryProblem(plan?.ribRecoveryPercent,plan?.ribStretchPercent);
      if(recovery)problems.push(recovery);
      const stock=p.pieces.filter(piece=>piece.materialGroup==='Rib knit');
      if((plan?.ribStretchPercent!==undefined&&plan.ribStretchPercent!==b.ribStretchPercent)||
        (plan&&plan.ribRecoveryPercent!==b.ribRecoveryPercent)||(plan&&plan.cuffThicknessMm!==b.cuffThicknessMm)||
        (b.declaredStretchPercent!==undefined&&b.declaredStretchPercent!==b.ribStretchPercent)||
        stock.some(piece=>!piece.materialSpec?.includes(b.ribStretchPercent+'% crosswise stretch')))
        problems.push('Rebuild the rib knit specification for the current stretch, recovery and cuff thickness.');
      const runs=openingWalks(p).filter(o=>/^(Left|Right) zipper path/.test(o.label));
      if((plan?.zipperMm!==undefined&&plan.zipperMm!==b.zipperMm)||runs.length!==2||
        runs.some(r=>!Number.isFinite(r.length)||Math.abs(r.length-b.zipperMm)>.1))problems.push(stale);
      const front=notions.filter(n=>n.item==='Separating jacket zipper');
      if(front.length!==1 || front[0].quantity!=='1' || !front[0].spec.startsWith(design.bomber.zipperMm+' mm'))problems.push(stale);
      if(notions.filter(n=>n.item==='Pocket coil zipper').length!==(design.bomber.window?1:0))problems.push(stale);
      const tape=notions.filter(n=>n.item==='Lightweight fusible stay tape');
      if(tape.length!==1 || tape[0].quantity!==2*design.bomber.zipperMm+40+' mm')
        problems.push('The stay tape must cover both zipper edges and their ends.');
    }
  }
  if(notions.some(n=>!n.item.trim()||!n.spec.trim()||!n.quantity.trim()))problems.push('A required supply has no quantity or specification.');
  return [...new Set(problems)];
}

export function practiceList(row:PurchaseRow){
  const cuts=new Map<string,number>();
  for(const {purpose,width,height} of row.practice){
    const key=purpose+' · '+rounded(width)+' × '+mm(height);
    cuts.set(key,(cuts.get(key)??0)+1);
  }
  return [...cuts].map(([cut,n])=>n+' × '+cut);
}
export function materialList(rows:PurchaseRow[]){
  return rows.map(r=>({
    item:r.item, quantity:r.ok?(r.length/1000).toFixed(2)+' m × '+mm(r.width)+' wide':'Check roll',
    spec:r.ok?r.spec+' · '+r.placements.length+(r.placements.length===1?' cut on ':' cuts on ')+mm(r.lengthMm)+
      (r.practiceMm?' + '+mm(r.practiceMm)+' practice':'')+' · '+r.shrink+'% length shrinkage':r.problem,
  }));
}

export function machineSetup(p:Pattern) {
  const notions=p.techPack.notions;
  const settings=new Map<string,string[]>();
  for(const row of p.techPack.materials){
    const material=row.item+' '+row.spec;
    const setup=/stretch|rib knit|minky|jersey|elastane/i.test(material)
      ?'Stretch 75/11 needle. Test a narrow 0.5 × 2.5 mm zigzag and check recovery.'
      :/silk|satin|organza|taffeta/i.test(material)
        ?'Microtex 70/10 needle. Test a 2 mm straight stitch and a cool press cloth.'
        :/canvas|denim|insulation|batting|corduroy|heavy/i.test(material)
          ?'Jeans 90/14 needle. Start at 3 mm straight stitches. Test a walking foot over the thickest join.'
          :'Universal 80/12 needle. Start with a 2.5 mm straight stitch and an all-purpose foot.';
    settings.set(setup,[...(settings.get(setup)??[]),row.item]);
  }
  const tips=[...settings].map(([setup,items])=>items.join(', ')+' · '+setup);
  if(notions.some(n=>/zipper/i.test(n.item)))tips.push('Use a zipper foot beside the teeth. Handwheel near each stop and keep the needle off the hardware.');
  if(notions.some(n=>/invisible zipper/i.test(n.item)))tips.push('Use the grooved invisible zipper foot before closing the seam below it.');
  if(p.draftSpec?.stitch?.trousers?.adjuster==='tabs'||p.draftSpec?.componentDesign?.features?.some(f=>f.kind==='tab'&&f.fastener==='button'))
    tips.push('Use a buttonhole foot. Test the actual button through a finished hole before opening the remaining slots.');
  tips.push('Starting settings only. Handwheel through a scrap of the complete stack. Stop if the presser foot cannot sit flat or the needle deflects. Check tension on both faces.');
  return tips;
}

export function notionList(p:Pattern) {
  const job=p.draftSpec?.stitch;
  const notions=p.techPack.notions.map(row=>{
    let spec=row.spec,quantity=row.quantity;
    if(row.item==='Buttonhole elastic' && job?.trousers){
      const band=waistPlan(job.trousers);
      spec+=' Paired travel '+mm(band.travel)+' in '+(band.settings.length-1)+' intervals. Verify recovery before wearing.';
    }
    if(row.item==='Pocket coil zipper' && job?.window)
      spec+=' Opening '+mm(job.window.widthMm)+'. Use a second matching zipper for practice or unpick the sample to reuse it.';
    if(/^(stuffing|fiberfill|fibre fill)$/i.test(row.item)&&!/\d/.test(quantity)){
      // Isoperimetric upper bound on enclosed volume for unstretched cloth.
      // A spherical fill estimate overstates capacity for thin or branched toys.
      const surface=p.pieces.filter(q=>q.fabricZone==='Main'||q.fabricZone==='Contrast')
        .reduce((n,q)=>n+area(q.verticesMm)*q.cutQty*(q.cutOnFold?2:1),0);
      const litres=surface**1.5/(6*Math.sqrt(Math.PI)*1e6);
      quantity='About '+Math.max(25,Math.ceil(litres*20/25)*25)+' g to trial';
      spec+=' · Based on '+rounded(litres)+' L maximum at 20 g/L before stretch. Start lightly and weigh a sample.';
    }
    return {...row,spec,quantity};
  });
  return notions;
}
