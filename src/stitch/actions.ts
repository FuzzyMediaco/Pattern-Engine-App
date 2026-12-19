import {z} from 'zod';
import {resolveInserts} from './carryChoice';
export {bayWanted,baysDefault,carrySummary} from './carryChoice';
import {emptyPlan,sampleTrousers,stitchSchema,type StitchPlan,type TrouserPlan} from './plan';
import {measurement,change,positionAt,editAmount} from './changes';
import {namedLength} from '../local/intakeDimensions';
import type {ConfirmedDraftSpec,UnitSystem} from '../types/pattern';
import type {Concept} from '../atelier/contract';

// Provider actions are bounded deltas. The host supplies registered defaults,
// confirmed measurements and the previous program. No generated code or paths.
const choices=['button-elastic','side-tabs','under-bump','over-bump','natural-waist',
  'zip-window','remove-window','woven-collar','corduroy-collar','rib-collar','silk-lining','cotton-lining',
  'cable-left','cable-right','remove-cable','bottle-bay','wipes','remove-wipes','divider','remove-divider','remove-bay'] as const;
const numbers=['windowWidth','windowHeight','zipLength','hem','ease','pitch','travel',
 'dividerOffset','wipeWidth','wipeHeight','wipeDepth','insulation','bottleDiameter','bottleHeight','grip','plugWidth','plugHeight','bend','batteryWidth','batteryHeight','batteryDepth'] as const;
export const actionsSchema=z.array(z.object({op:z.enum([...choices,...numbers]),mm:z.number().min(0).max(1800).nullable()}).strict()).max(24);
export type Actions=z.infer<typeof actionsSchema>;
export type Host='trouser'|'jacket'|'bag';
export const windowDefault=()=>({widthMm:146.05,heightMm:9.525,zipMm:170});
export const routeDefault=()=>({plugWidthMm:16,plugHeightMm:10,bendMm:20,batteryWidthMm:76,batteryHeightMm:145,batteryDepthMm:20,side:'right' as const});
export const adjustable=/\b(?:maternity|pregnan\w*|buttonhole elastic|adjustable|expandable|flex[- ]?waist|wide[- ]?leg|flowy|woven|drapey|palazzo|non[- ]?stretch|twill|tailored)\b/i;
export const pants=/\b(?:pants|trousers|palazzos?|slacks|culottes)\b/i;
export const interiorZip=/\b(?:zip(?:p?er)?(?:ed)?|zipped)[- ](?:(?:inside|internal|inner|interior|concealed|hidden|chest) )?(?:pockets?|pick)\b|\b(?:inside|internal|inner|interior|concealed|hidden) (?:\w+ ){0,2}pocket\b[^.!?]{0,24}\bzip/i;
export const routeWanted=/\b(?:usb[- ]?c|charg(?:ing|er) (?:cord|cable|port)|power bank|cable (?:channel|pass|sleeve|port|route|exit)|wired backpack)\b/i;
export const novice=/\b(?:beginner|first[- ]time|inexperienced|never (?:sewn|sewed)|new to sewing|doesn.t know how to sew)\b/i;
const variations=/\b(?:another|different|alternative|change the silhouette)\b/i;
export const isTailored=(text:string)=>pants.test(text)&&adjustable.test(text);
export const isActivity=(p?:StitchPlan)=>!!(p?.trousers||p?.window||p?.route||p?.bays||p?.collar||p?.lining);
export const measurementNames={
 seat:'(?:full(?:est)? )?(?:hips?|seat)(?! ease)',band:'under[- ]?bump(?: circumference)?|band circumference|waist(?:band)? circumference|waist',
 inseam:'inseam|inside leg',frontRise:'front rise',backRise:'back rise',thigh:'(?:upper )?thigh(?: circumference)?',
 hem:'hem circumference|leg opening',ease:'(?:seat|hip) ease',travel:'(?:(?:total|waist) )?(?:travel|adjustment(?: range)?)',pitch:'(?:button|slot) (?:pitch|spacing)'
} as const;
type BodyField=keyof typeof measurementNames;
function setBody(t:TrouserPlan,request:string,units:UnitSystem){
 // Do not interpret a week, age, body mass or standing height as a sewing dimension.
 const text=request.replace(/\b\d+(?:\.\d+)?\s*(?:weeks?|lbs?|kg|pounds?|years?)\b/gi,'').replace(/\b\d\s*['′]\s*\d+(?:\s*["″])?/g,'');
 for(const [k,n] of Object.entries(measurementNames) as [BodyField,string][]){
  const value=measurement(text,n,t[k],units);
  if(value===undefined)continue;
  t[k]=value;
  if(t.recheck)t.recheck=t.recheck.filter(x=>x!==k);
  if(!t.confirmed.includes(k))t.confirmed.push(k);
 }
}
export function resolvePlan(host:Host,request:string,units:UnitSystem,prior?:StitchPlan,actions:Actions=[],manual?:StitchPlan){
 const surface={trouser:'waist',jacket:'panel',bag:'cavity'} as const;
 return resolveInterface(surface[host],request,units,prior,actions,manual,host);
}

/** The catalog and a custom program use the same bounded deltas. The
 * caller must still prove that a suitable physical interface exists. */
export function resolveInterface(surface:'waist'|'panel'|'cavity',request:string,units:UnitSystem,prior?:StitchPlan,actions:Actions=[],manual?:StitchPlan,catalogHost?:Host){
 if(manual)return stitchSchema.parse(manual);
 const p=prior?structuredClone(prior):emptyPlan();
 const clauses=request.split(/[,;!?]|\b(?:and|but|while)\b/i);
 const targetText=(subject:RegExp)=>clauses.filter(s=>subject.test(s)).join(' ');
 // A missing model dimension is a request to keep the saved value or
 // sample. Never coerce a null into either a zero or a confirmed measurement.
 actions=actions.filter(a=>a.mm!==null||!(numbers as readonly string[]).includes(a.op));
 const has=(op:Actions[number]['op'])=>actions.some(x=>x.op===op);
 const val=(op:Actions[number]['op'])=>actions.find(x=>x.op===op)?.mm??undefined;
 if(new Set(actions.map(a=>a.op)).size!==actions.length)throw Error('Choose one value for each adjustment.');
 for(const a of actions){
  if((numbers as readonly string[]).includes(a.op)!==(a.mm!==null))throw Error('Supply a number only for a dimension.');
  const target=/(?:window|collar|lining)|zipLength/i.test(a.op)?'panel':
   /(?:bottle|bay|divider|wipe|cable|grip|battery|insulation|plug|bend)/i.test(a.op)?'cavity':'waist';
  if(surface!==target){
   const block={waist:'trouser',panel:'jacket',cavity:'bag'}[target];
   throw Error(catalogHost?'This adjustment needs a '+block+' construction.':'This adjustment needs a measured '+target+' attachment.');
  }
 }
 if(surface==='waist'){
  let t=p.trousers??sampleTrousers();
  let position=t.position;
  if(!p.trousers&&!/under|pregnan|maternity|bump/i.test(request))position='natural';
  if(has('side-tabs')||/\b(?:side tabs?|tab fasten|without elastic|no elastic|non[- ]?elastic)\b/i.test(request))t.adjuster='tabs';
  if((has('button-elastic')||/buttonhole elastic/i.test(request))&&!/side tabs?|without elastic|no elastic|non[- ]?elastic/i.test(request))t.adjuster='buttons';
  if(has('over-bump')||/over (?:the |my |her )?bump/i.test(request))position='over';
  if(has('under-bump')||/(?:below|under)[- ](?:the |my |her )?bump/i.test(request))position='under';
  if(has('natural-waist'))position='natural';
  t=positionAt(t,position);
  if(t.adjuster==='tabs'&&t.pitch<20&&!t.confirmed.includes('pitch'))t.pitch=20;
  const baseline={...t};
  const changing=!!prior?.trousers&&prior.trousers.adjuster!==t.adjuster;
  for(const key of ['hem','ease','travel','pitch'] as const){
   const value=val(key);
   if(value!==undefined&&!t.confirmed.includes(key)&&!(changing&&(key==='travel'||key==='hem'||key==='ease')))t[key]=value;
  }
  if(!prior&&/wide[- ]leg|flowy|palazzo/i.test(request)&&!has('hem'))t.hem=640;
  if(prior&&!t.confirmed.includes('hem')&&!has('hem')&&!/\b(?:fixed|hold|same|keep|travel|adjustment|pitch|waist|band|thigh|rise|seat)\b/i.test(request)){
   const wider=/wider|flowier|more flare|fuller/i.test(request);
   if(wider||/narrower|tapered|slimmer/i.test(request)||variations.test(request))
     t.hem=Math.round(t.hem*(wider||(!/narrower|tapered|slimmer/i.test(request)&&t.hem<600)?1.2:.82));
  }
  // Relative requests override any provider-proposed absolute values. Apply once.
  setBody(t,request,units);
  for(const key of ['hem','ease','travel','pitch'] as const){
   const value=change(request,measurementNames[key],baseline[key],units);
   if(value!==undefined)t[key]=value;
  }
  if(!t.confirmed.includes('pitch')&&t.adjuster==='tabs'&&t.pitch<20)t.pitch=20;
  if(t.travel>0&&!t.confirmed.includes('pitch')&&Math.abs(t.travel%(2*t.pitch))>.0001){
   const min=t.adjuster==='tabs'?20:8;
   const pitches=Array.from({length:15},(_,i)=>t.travel/(2*(i+1))).filter(n=>n>=min&&n<=35&&Math.abs(100*n-Math.round(100*n))<.00001);
   if(t.adjuster==='tabs'&&pitches.length)t.pitch=pitches.sort((a,b)=>Math.abs(a-t.pitch)-Math.abs(b-t.pitch))[0];
  }
  if(!t.confirmed.includes('travel')&&t.adjuster!=='none'&&t.pitch>=8){
   const slots=Math.max(1,Math.min(Math.floor(120/t.pitch),Math.round(t.travel/(2*t.pitch))));
   t.travel=Math.round(slots*2*t.pitch*1000)/1000;
  }
  p.trousers=t;
 }else if(surface==='panel'){
  if(has('zip-window')||interiorZip.test(request)||has('windowWidth'))p.window??=windowDefault();
  if(has('remove-window')||/\b(?:without|remove|omit|no) (?:the |an? )?(?:inside |inner |interior )?(?:zip(?:per)?[ -])?pocket/i.test(request))p.window=null;
  if(has('silk-lining')||/silk (?:lining|lined|interior)/i.test(request))p.lining='silk';
  if(has('cotton-lining')||/cotton lining/i.test(request))p.lining='cotton';
  if(has('woven-collar')||/woven collar/i.test(request))p.collar='woven';
  if(has('corduroy-collar')||/corduroy collar/i.test(request))p.collar='corduroy';
  if(has('rib-collar')||/rib(?:bed)? collar/i.test(request))p.collar='rib';
  if(p.window){
   const w=p.window;
   // A lining opening left for turning has no relation to the installed
   // zipper window. Isolate those clauses before computing relative edits.
   const pocketRequest=request.split(/[,;!?]|\.(?=\s|$)|\b(?:and|but|while)\b/i).filter(part=>
      !/\b(?:turning|side seam|lining opening|sleeve lining|lining sleeve|opening (?:in|on|from) (?:the )?(?:left |right )?(?:sleeve|lining))\b/i.test(part)||
      /\b(?:pocket|window|inside zip)\b/i.test(part)).join(', ');
   const pocket=pocketRequest.split(', ').filter(part=>/\b(?:pocket|window|opening|inside zip)\b/i.test(part)).join(' ');
   if(prior?.window&&/\b(?:unchanged|same|keep|preserve|fixed|leave)\b/i.test(pocket)&&!/\b(?:shorten|widen|reduce|narrow|shorter|larger)\b/i.test(pocket)){
    return stitchSchema.parse(p);
   }
   const sign=/shorter|narrower|smaller|shrink|shorten|narrow\b/i.test(pocket)?-1:/longer|wider|enlarge|lengthen|widen/i.test(pocket)?1:0;
   const relative=prior?.window && sign && /pocket|window|opening/i.test(pocketRequest)&&!/(?:\bto\s+\d)/i.test(pocketRequest);
   w.widthMm=relative?Math.round((prior!.window!.widthMm+sign*(editAmount(pocket,units)??12.7))*1000)/1000:
    namedLength(pocketRequest,'(?:pocket|window|opening) width|pocket opening',units)??val('windowWidth')??w.widthMm;
   w.heightMm=val('windowHeight')??w.heightMm;
   const preserve=!!prior?.window&&/\b(?:opening|window|pocket)\b/i.test(pocketRequest)&&!/(?:replace|new|different|longer|shorter) (?:the )?(?:pocket )?zip(?:per)?\b|zipper length/i.test(pocketRequest);
   if(preserve)w.heightMm=prior!.window!.heightMm;
   const specifiedZip=namedLength(pocketRequest,'inside zipper length|pocket zipper length',units);
   w.zipMm=specifiedZip??(preserve?undefined:val('zipLength'))??w.zipMm;
   // A zipper length describes the hardware. A model can accidentally
   // repeat that number as its proposed aperture. On a new opening only,
   // reserve stop clearance without changing either confirmed dimension.
   if(specifiedZip!==undefined&&!prior?.window&&!manual&&
      !/\b(?:window|opening)\b[^,;.]{0,28}\d|\d[^,;.]{0,21}\b(?:window|opening)\b|pocket width/i.test(pocket)&&
      (w.zipMm<w.widthMm+6||w.zipMm>w.widthMm+50)){
     const min=Math.max(80,w.zipMm-50),max=Math.min(220,w.zipMm-6);
     if(min<=max)w.widthMm=Math.round(Math.max(min,Math.min(max,w.zipMm-16))*1000)/1000;
   }
   if((preserve||!has('zipLength'))&&!/zipper length/i.test(pocketRequest)&&(w.zipMm<w.widthMm+6||w.zipMm>w.widthMm+50))w.zipMm=Math.ceil((w.widthMm+15)/5)*5;
  }
 }else{
  if(has('cable-left')||has('cable-right')||routeWanted.test(request))p.route??=routeDefault();
  if(has('remove-cable')||/remove (?:the )?(?:cable|port|cord)/i.test(request))p.route=null;
  if(p.route){
   const r=p.route;
   const cable=targetText(/\b(?:cable|lead|port|exit|power bank|usb[- ]?c|plug)\b/i);
   const changingBay=!!prior?.route&&/divider|lane|bay|bottle|wipes?|refill|insulation|compartment/i.test(request)&&!cable;
   if(!changingBay){
    if(has('cable-left'))r.side='left';
    if(has('cable-right'))r.side='right';
    if(/\bleft\b/i.test(cable))r.side='left';
    if(/\bright\b/i.test(cable))r.side='right';
   }
   for(const key of ['plugWidth','plugHeight','bend','batteryWidth','batteryHeight','batteryDepth'] as const){
    const label=key==='bend'?'bend radius':key==='plugWidth'?'(?:connector|plug)(?: width)?':key==='plugHeight'?'(?:plug|connector) (?:height|thickness)':key.replace(/[A-Z]/g,x=>' '+x);
    r[`${key}Mm`]=measurement(request,label,r[`${key}Mm`],units)??val(key)??r[`${key}Mm`];
   }
  }
  p.bays=resolveInserts(p.bays,request,units,actions);
 }
 const parsed=stitchSchema.safeParse(p);
 if(!parsed.success)throw Error('Check the '+parsed.error.issues[0].path.join(' ').replace(/([A-Z])/g,' $1').toLowerCase()+' and its units. '+parsed.error.issues[0].message);
 return parsed.data;
}

export function trouserSpec(plan:StitchPlan,units:UnitSystem,request:string,prior?:ConfirmedDraftSpec,concept?:Concept):ConfirmedDraftSpec{
 const t=plan.trousers!;
 const mat=concept?.material??request.match(/\b(?:linen|cotton|denim|twill|wool)\b/i)?.[0].toLowerCase()??prior?.fabricType??'twill';
 if(!/^(linen|cotton|twill|denim|wool|canvas)$/i.test(mat))throw Error('Choose a drapey woven such as cotton twill or linen for this trouser construction.');
 return {stitch:plan,constructionId:'stitch-trousers',objectName:concept?.title??prior?.objectName??(t.position==='natural'?'Adjustable trousers':'Adjustable maternity trousers'),
  category:'Clothing',subSilhouette:'Woven trousers with an adjustable back band',primaryColor:concept?.color??prior?.primaryColor??'#76624D',
  targetDimensionsSummary:'Fitting sample. Confirm seat, waist position, rises, thigh and inseam.',scaleMm:{height:t.frontRise+t.inseam,width:t.seat/2,depth:t.hem},
  unitSystem:units,sourceType:'prompt',baseSize:'Custom',seamAllowanceMm:prior?.seamAllowanceMm??10,fabricType:mat,closures:[],
  gradingStyle:'single-size',proficiencyLevel:novice.test(request)?1:prior?.proficiencyLevel??3,options:{atelierKind:'stitch-trousers'},
  additionalNotes:'Use a fitting sample first. Measure around the band position while seated and standing.'};
}
