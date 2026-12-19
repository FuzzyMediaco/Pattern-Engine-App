import type {ConfirmedDraftSpec,ConstructionRef,ConstructionSize,PatternPiece,Point2D,UniversalPatternBundle as Pattern} from '../types/pattern';
import {emptyPlan,trouserSchema} from '../stitch/plan';
import {GraphBuilder,line,rim} from './graphBuilder';
import {part} from './catalogSurface';
import {catalogAnnotation,catalogButtonCenters,sampleCatalogOutline} from './catalogDrawing';
import {absoluteCatalogSegments,catalogOutsideAllowance,setCatalogCut} from './catalogContours';
import {DOMParser,XMLSerializer} from '@xmldom/xmldom';
import svgpath from 'svgpath';

const groups=[
  {id:'jaeger',label:'Jacket',flag:'jacket'},
  {id:'waistcoat',label:'Waistcoat',flag:'waistcoat'},
  {id:'stitch-trousers',label:'Trousers',flag:'trousers'},
] as const;
type Group=typeof groups[number];
type Item={id:Group['id'],label:string,bundle:Pattern};
export function parentKey(id:Group['id'],key:string){return id+'.'+key}

export function tailoringSpecs(spec:ConfirmedDraftSpec){
  const m=spec.measurements!, o=spec.options!;
  const stock=groups.filter(g=>o[g.flag]===true);
  if(!stock.length)throw Error('Choose at least one garment to draft from the measured body.');
  if(spec.gradingStyle!=='single-size'||!Number.isFinite(spec.seamAllowanceMm)||spec.seamAllowanceMm<6||spec.seamAllowanceMm>15)
    throw Error('Use a single measured body and 6–15 mm seams for this tailoring construction.');
  return stock.map(({id,label,flag})=>{
    const fabricType=String(o[flag+'Fabric']??spec.fabricType);
    const item:ConfirmedDraftSpec={...spec,constructionId:id,objectName:label,fabricType};
    if(id==='stitch-trousers'){
      const confirmed=String(o.confirmedFields??'').split(',').filter(k=>['seat','band','thigh','inseam','frontRise','backRise'].includes(k));
      const measurements={seat:m.seat,band:m.band,thigh:m.thigh,inseam:m.inseam,frontRise:m.frontRise,backRise:m.backRise,
        hem:Number(o.trouserHemMm),ease:Number(o.trouserEaseMm),travel:Number(o.trouserTravelMm??80),pitch:Number(o.trouserPitchMm??20)};
      const parsed=trouserSchema.safeParse({...measurements,position:'natural',adjuster:'tabs',confirmed});
      if(!parsed.success){
        const issue=parsed.error.issues[0];
        throw Error('Check trouser '+issue.path.join(' ').replace(/([A-Z])/g,' $1').toLowerCase()+' in mm. '+issue.message);
      }
      const trousers=parsed.data;
      item.stitch={...emptyPlan(),trousers};
      item.measurements=measurements;
      item.scaleMm={height:m.inseam+m.frontRise,width:(m.seat+trousers.ease)/2,depth:trousers.hem};
    }
    return {id,label,spec:item};
  });
}

// Scope the complete graph, including opening, marking and dimensional
// evidence. Reversing the map gives the viewer the actual issued cuts.
function mapGraph(src:ConstructionSize,key:(v:string)=>string,name:(v:string)=>string,
    remap?:(r:ConstructionRef)=>ConstructionRef){
  const ref=(r:ConstructionRef):ConstructionRef=>remap?remap(r):({...r,piece:key(r.piece)});
  return {
    joins:src.joins.map(j=>({...j,a:ref(j.a),b:ref(j.b),id:name(j.id),step:name(j.step),...(j.lane&&{lane:name(j.lane)})})),
    finishes:src.finishes.map(f=>({...f,ref:ref(f.ref),label:name(f.label),step:name(f.step)})),
    measures:src.measures.map(d=>({...d,label:name(d.label),terms:d.terms.map(t=>({...t,ref:ref(t.ref)})),
      ...(d.span&&{span:{...d.span,piece:key(d.span.piece)}})})),
    openings:src.openings.map(o=>({...o,label:name(o.label),step:name(o.step),refs:o.refs.map(ref)})),
    blockers:src.blockers.map(name),
  };
}

export function composeGarments(spec:ConfirmedDraftSpec,items:Item[]){
  const lead=items[0].bundle;
  const result:Pattern={...lead,id:'pat_'+crypto.randomUUID(),title:spec.objectName,subSilhouette:spec.subSilhouette,draftSpec:spec,
    pieces:[],searchCitations:[],techPack:{fabricSummary:spec.fabricType+' · '+spec.subSilhouette,estimatedYardage:'',
      materials:[],notions:[],cuttingInstructions:[spec.targetDimensionsSummary,spec.additionalNotes],cuttingLayoutSvg:'',assemblySteps:[]}};
  const pack=result.techPack;
  const graph=new GraphBuilder(result.pieces,pack.assemblySteps,spec,spec.baseSize);
  result.constructionGraph={version:1,sizes:[graph.data]};
  for(const [n,{id,label,bundle}] of items.entries()){
    if(id==='jaeger'&&bundle.validation.passed)tailorJacket(bundle);
    const key=(s:string)=>parentKey(id,s), name=(s:string)=>label+' · '+s;
    const source=bundle.constructionGraph?.sizes.find(s=>s.size===spec.baseSize);
    if(!source||bundle.availableSizes.length!==1)throw Error('Check the shared body measurements for '+label+'.');
    const data=mapGraph(source,key,name);
    const fabric=bundle.draftSpec!.fabricType;
    const flag=groups.find(g=>g.id===id)!.flag;
    const shade=spec.options?.[flag+'Shade'];
    const cloth=(shade?shade+' ':'')+fabric;
    for(const piece of bundle.pieces){
      const support=piece.fabricZone==='Interfacing', lining=piece.fabricZone==='Lining';
      const materialGroup=support?(id==='jaeger'?'Hair canvas':'Woven support'):
        piece.fabricZone==='Main'&&cloth!==spec.fabricType?cloth+' suiting':piece.materialGroup;
      const materialSpec=piece.materialSpec??(support?'Tailoring hair canvas':lining?'Lightweight lining or pocketing':
        piece.fabricZone==='Contrast'?'Collar felt':cloth+' suiting');
      result.pieces.push({...piece,pieceKey:key(piece.pieceKey),name:name(piece.name),materialGroup,materialSpec});
    }
    if(n)graph.separateItem(key(bundle.pieces[0].pieceKey));
    for(const part of source.separateItems??[])graph.separateItem(key(part.piece),part.copy);
    for(const step of bundle.techPack.assemblySteps){
      pack.assemblySteps.push({...step,stepNumber:pack.assemblySteps.length+1,title:name(step.title),
        pieceKeysUsed:step.pieceKeysUsed?.map(key),piecesUsed:step.piecesUsed.map(name),joinIds:step.joinIds?.map(name)});
    }
    graph.data.joins.push(...data.joins);
    graph.data.finishes.push(...data.finishes);
    graph.data.measures.push(...data.measures);
    graph.data.openings.push(...data.openings);
    graph.data.blockers.push(...data.blockers);
    if(!bundle.validation.passed)graph.data.blockers.push(...(bundle.validation.blockers??['Failed garment check']).map(name));
    pack.cuttingInstructions.push(name('Shell fabric · '+cloth),...bundle.techPack.cuttingInstructions.map(name));
    pack.notions.push(...bundle.techPack.notions.map(r=>({...r,item:name(r.item)})));
    result.searchCitations.push(...bundle.searchCitations);
  }
  return result;
}

const cache=new WeakMap<Pattern,Item[]>();
/** Get each item without re-drafting. No geometry comes from the catalog,
 * a second model pass or a saved preview when reassembling a project. */
export function tailoringItems(pattern:Pattern):Item[] {
  if(pattern.draftSpec?.constructionId!=='tailoring'||!pattern.constructionGraph)return [];
  const existing=cache.get(pattern);
  if(existing)return existing;
  const graph=pattern.constructionGraph.sizes[0];
  const items=tailoringSpecs(pattern.draftSpec).map(({id,label,spec})=>{
    const prefix=parentKey(id,''), group=label+' · ';
    const key=(s:string)=>s.slice(prefix.length),name=(s:string)=>s.slice(group.length);
    const pieces=pattern.pieces.filter(p=>p.pieceKey.startsWith(prefix)).map(p=>({...p,pieceKey:key(p.pieceKey),name:name(p.name)}));
    const data=mapGraph({...graph,joins:graph.joins.filter(j=>j.a.piece.startsWith(prefix)&&j.b.piece.startsWith(prefix)),
      measures:graph.measures.filter(m=>m.label.startsWith(group)),finishes:graph.finishes.filter(f=>f.ref.piece.startsWith(prefix)),
      openings:graph.openings.filter(o=>o.label.startsWith(group)),blockers:graph.blockers.filter(b=>b.startsWith(group))},key,name);
    const assemblySteps=pattern.techPack.assemblySteps.filter(step=>step.title.startsWith(group)).map((step,n)=>({
      ...step,stepNumber:n+1,title:name(step.title),pieceKeysUsed:step.pieceKeysUsed?.map(key),piecesUsed:step.piecesUsed.map(name),joinIds:step.joinIds?.map(name),
    }));
    const individual=new GraphBuilder(pieces,assemblySteps,spec,spec.baseSize);
    const bundle:Pattern={...pattern,title:label,draftSpec:spec,pieces,techPack:{...pattern.techPack,assemblySteps},
      constructionGraph:{version:1,sizes:[{...individual.data,...data}]}};
    return {id,label,bundle};
  });
  cache.set(pattern,items);
  return items;
}

const distance=(a:Point2D,b:Point2D)=>Math.hypot(a.x-b.x,a.y-b.y);
const round=(v:number)=>Number(v.toFixed(4));

// Keep the original hem turn, shoulder notch and armhole allowance. Only
// replace the cut between the neckline and the straight button extension.
function lapelAllowance(piece:PatternPiece, allowance:number, top:Point2D, bottom:Point2D) {
  const native=piece.seamAllowanceVerticesMm!;
  const rebuilt=catalogOutsideAllowance(piece.verticesMm,piece.name,allowance);
  const nearest=(path:Point2D[],target:Point2D)=>path.reduce((i,v,j)=>
    distance(v,target)<distance(path[i],target)?j:i,0);
  // Choose the interval that runs around the lapel, never the long way
  // around the body. Offset libraries can reverse or rotate the point order.
  const split=(path:Point2D[])=>{
    const a=nearest(path,top),b=nearest(path,bottom);
    const rotated=[...path.slice(a),...path.slice(0,a)],end=(b-a+path.length)%path.length;
    if(!end)throw Error('The lapel allowance lost its upper or lower junction.');
    const aToB=rotated.slice(0,end+1),bToA=[...rotated.slice(end),rotated[0]];
    const reachesHem=(arc:Point2D[])=>arc.some(p=>p.y>bottom.y+30);
    return reachesHem(aToB)?{outer:bToA.reverse(),retained:aToB.reverse()}:{outer:aToB,retained:bToA};
  };
  const {outer}=split(rebuilt),{retained}=split(native);
  if(distance(outer[0],retained.at(-1)!)>2||distance(outer.at(-1)!,retained[0])>2)
    throw Error('The new lapel allowance does not meet the neckline or button edge. Check the seam allowance.');
  return [...outer,...retained.slice(1,-1)];
}

function jacketLayer(source:PatternPiece,side:0|1,extension:number,allowance:number){
  const canvas=source.name==='Front canvas',facing=source.name==='Front Facing';
  // A constant horizontal paper margin keeps both fronts in the same frame
  // even when a very broad lapel would otherwise extend beyond the SVG.
  const dx=canvas?0:30;
  const shift=<T extends Point2D>(p:T)=>({...p,x:round(p.x+dx)});
  const piece=structuredClone(source);
  piece.pieceKey+=side?'-right':'';
  piece.name+=side?' right':'';
  piece.cutQty=1;
  piece.mirror=false;
  if(side)piece.flipForLayout=true;
  piece.widthMm+=dx;
  piece.grainlineStart=shift(piece.grainlineStart);
  piece.grainlineEnd=shift(piece.grainlineEnd);
  piece.notches=piece.notches.map(shift);
  piece.seamAllowanceVerticesMm=piece.seamAllowanceVerticesMm!.map(shift);
  const commands=absoluteCatalogSegments(source.pathD);
  // In these native blocks the gorge terminates at the lapel notch. Move
  // the point along the notch edge and blend back into the original curve,
  // fixing the collar, roll line, button stance and lower front.
  const notch=facing?3:9;
  const start=commands[notch], tip=commands[notch+1],curve=commands[notch+2];
  if(start[0]!=='L'||tip[0]!=='L'||curve[0]!=='C')throw Error('The jacket needs a notch and a curved lapel edge.');
  const x=+tip[1]-Number(start[1]),y=+tip[2]-Number(start[2]),length=Math.hypot(x,y);
  if(!Number.isFinite(extension)||extension< -8||extension>35||length+extension<8)
    throw Error('Keep at least 8 mm of lapel beyond the gorge and use at most 35 mm of extension.');
  for(const segment of [tip,curve]){
    segment[1]=round(+segment[1]+extension*x/length);
    segment[2]=round(+segment[2]+extension*y/length);
  }
  const updated=commands.map(s=>s.join(' ')).join(' ');
  piece.pathD=dx?svgpath(updated).translate(dx,0).abs().round(4).toString():updated;
  const old=sampleCatalogOutline(source.pathD),fresh=sampleCatalogOutline(piece.pathD);
  if(old.nodes.length!==fresh.nodes.length)throw Error('The lapel lost a seam junction.');
  piece.verticesMm=fresh.points;
  const point=(i:number)=>fresh.points[fresh.nodes[i]];
  const base=point(notch+3);
  const cut=canvas?fresh.points:!extension?piece.seamAllowanceVerticesMm:
    lapelAllowance(piece,allowance,{x:point(notch-1).x-allowance,y:point(notch-1).y-allowance},
      {x:base.x-allowance,y:base.y});
  // Keep the original internal construction marks and only replace the
  // native outer stitch path. The canvas uses its 45° paper coordinates.
  const drawing=piece.catalogDrawing!;
  const dom=new DOMParser().parseFromString(drawing.svg,'image/svg+xml'),root=dom.documentElement!;
  const ns='http://www.w3.org/2000/svg';
  const outer=Array.from(root.getElementsByTagName('path')).find(p=>p.getAttribute('class')==='fabric');
  if(!outer)throw Error('The jacket drawing has no front seam.');
  outer.parentNode!.removeChild(outer);
  const group=dom.createElementNS(ns,'g');
  group.setAttribute('transform','translate('+dx+' 0)');
  for(const child of Array.from(root.childNodes))group.appendChild(child);
  root.appendChild(group);
  root.setAttribute('width',piece.widthMm+'mm');
  root.setAttribute('viewBox','0 0 '+piece.widthMm+' '+piece.heightMm);
  const seam=dom.createElementNS(ns,'path');
  for(const [attr,value] of Object.entries({class:'fabric',fill:'none',stroke:'#212121','stroke-width':'.4','stroke-dasharray':'3 2',d:piece.pathD}))
    seam.setAttribute(attr,value);
  root.appendChild(seam);
  drawing.cutInstructions=drawing.cutInstructions.replace('Cut 2 mirrored','Cut 1')+
    (side?' · right, flip paper':' · left, paper face up');
  piece.sewingNotes=drawing.cutInstructions;
  for(const label of Array.from(root.getElementsByTagName('text'))){
    const text=label.textContent?.trim();
    if(text===source.name)label.textContent=source.name+(side?' · right':' · left');
    if(text?.startsWith('Cut 2 mirrored'))label.textContent=side?'Cut 1 · flip paper':'Cut 1 · face up';
  }
  drawing.svg=new XMLSerializer().serializeToString(dom).replaceAll(source.pieceKey+'-',piece.pieceKey+'-');
  setCatalogCut(piece,cut);
  const index=(v:number)=>{
    const i=old.nodes.findIndex(x=>x>=v);
    if(i<0)throw Error('The jacket seam extends past its starting point.');
    if(old.nodes[i]===v)return fresh.nodes[i];
    const t=(v-old.nodes[i-1])/(old.nodes[i]-old.nodes[i-1]);
    return fresh.nodes[i-1]+t*(fresh.nodes[i]-fresh.nodes[i-1]);
  };
  const ref=(r:ConstructionRef):ConstructionRef=>r.kind==='line'?
    {...r,piece:piece.pieceKey,copy:0,points:r.points.map(shift)}:
    {...r,piece:piece.pieceKey,copy:0,start:index(r.start),end:index(r.end)};
  return {piece,ref,notch:rim(piece.pieceKey,0,fresh.nodes[notch],fresh.nodes[notch+1]),width:length+extension};
}

// Model a temporary opening by deferring the middle of the seam to the
// closing operation. Both lining edges retain their full measured length.
function jacketAccess(bundle:Pattern){
  const steps=bundle.techPack.assemblySteps,graph=bundle.constructionGraph!.sizes[0],spec=bundle.draftSpec!;
  const walk=new GraphBuilder(bundle.pieces,steps,spec,spec.baseSize);
  const join=(id:string)=>{
    const seam=graph.joins.find(j=>j.id===id);
    if(!seam)throw Error('Missing jacket seam for '+id+'.');
    return seam;
  };
  const lower=join('left lining lower back side panel');
  const shell=steps.find(s=>s.title===lower.step)!,finish=steps.at(-1)!;
  const gap=180;
  const interval=(ref:ConstructionRef,n:number)=>{
    const length=walk.length(ref),margin=(length-gap)/(2*length);
    if(margin*length<15)throw Error('The left back lining seam needs room for a 180 mm turning gap.');
    const marks=[0,margin,1-margin,1];
    return part(walk,ref,marks[n],marks[n+1]);
  };
  const splits=['below gap','turning gap','above gap'].map((name,n)=>({
    ...lower,id:lower.id+' '+name,a:interval(lower.a,n),b:interval(lower.b,n),registerEnds:true,
    ...(n===1&&{step:finish.title,insertion:'Slipstitch the lining closed after turning and fitting the jacket.'}),
  }));
  graph.joins.splice(graph.joins.indexOf(lower),1,...splits);
  graph.openings.push({label:'Left lining turning gap',refs:[splits[1].a],minimumMm:gap,step:shell.title});
  shell.sourceInstruction=(shell.sourceInstruction??shell.instruction)+' Leave 180 mm open between the marked stops on the left back lining side seam. Backstitch at both stops.';
  finish.sourceInstruction=(finish.sourceInstruction??finish.instruction).replace('Close the lining access opening',
    'Turn the jacket through the 180 mm opening in the left lining, then check the lining hangs freely. Close this opening');
  const breast=join('Breast welt lower lip'),inside=join('Inside welt 1 lip');
  graph.openings.push({label:'Breast welt pocket',refs:[breast.b],minimumMm:60,step:breast.step},
    {label:'Inside double-welt pocket',refs:[inside.b],minimumMm:80,step:inside.step});
  for(const number of [1,2]){
    const label='Patch '+number+' ',turn=join(label+'hand close turning gap');
    graph.openings.push({label:label+'turning gap',refs:[turn.a],minimumMm:50,step:turn.step},
      {label:label+'pocket mouth',refs:[join(label+'mouth left').a,turn.a,join(label+'mouth right').a],minimumMm:100,step:turn.step});
  }
}

// Separate measurements keep a missing underarm segment from being
// disguised by a plausible total cap length on another side or layer.
function sleeveWalks(bundle:Pattern){
  const {assemblySteps}=bundle.techPack,graph=bundle.constructionGraph!.sizes[0],spec=bundle.draftSpec!;
  const walk=new GraphBuilder(bundle.pieces,assemblySteps,spec,spec.baseSize);
  for(const hand of ['left','right'])for(const layer of ['shell','lining']){
    const prefix=hand+' '+layer+' ',runs=graph.joins.filter(j=>j.id.startsWith(prefix+'armhole '));
    if(!runs.length)throw Error('The '+prefix+'sleeve has no armhole attachment.');
    const measure=(name:string,refs:ConstructionRef[])=>{
      const targetMm=refs.reduce((sum,r)=>sum+walk.length(r),0);
      graph.measures.push({label:prefix+name,targetMm,comparison:'exact',terms:refs.map(ref=>({ref}))});
      return targetMm;
    };
    const cap=measure('sleeve cap',runs.map(j=>j.a));
    const hole=measure('armhole',runs.map(j=>j.b));
    if(cap-hole< -1.5||cap>hole*1.06)throw Error('Check the '+prefix+'sleeve cap against its armhole.');
    const step=assemblySteps.find(s=>s.title===runs[0].step)!;
    if(hand==='left'){
      const ease=Math.max(0,cap-hole);
      step.sourceInstruction=(step.sourceInstruction??step.instruction)+' The '+layer+' cap measures '+cap.toFixed(1)+
        ' mm around a '+hole.toFixed(1)+' mm armhole.'+(ease>1.5?' Ease '+ease.toFixed(1)+' mm above the pitch marks.':' Match the seams without gathering.');
    }
  }
}

// Each jacket has independently addressable left and right shell, facing
// and bias support. Stable keys keep a one-sided edit out of the opposite
// sleeve, body, collar and any other garments that share the same profile.
function tailorJacket(bundle:Pattern){
  const spec=bundle.draftSpec!,graph=bundle.constructionGraph!.sizes[0],pack=bundle.techPack;
  const layers=new Map<string,ReturnType<typeof jacketLayer>[]>();
  const selected=['Front','Front Facing','Front canvas'];
  const cuts=new Map<string,string[]>();
  bundle.pieces=bundle.pieces.flatMap(p=>{
    if(!selected.includes(p.name))return [p];
    const pair=([0,1] as const).map(side=>jacketLayer(p,side,
      Number(spec.options?.[side?'rightLapelMm':'leftLapelMm']??0),spec.seamAllowanceMm));
    layers.set(p.pieceKey,pair);
    cuts.set(p.name,pair.map(x=>x.piece.name+' — '+x.piece.catalogDrawing!.cutInstructions));
    return pair.map(x=>x.piece);
  });
  if(layers.size!==3)throw Error('The jacket requires both fronts, lapel facings and canvas.');
  const unchanged=(s:string)=>s;
  Object.assign(graph,mapGraph(graph,unchanged,unchanged,r=>layers.get(r.piece)?.[r.copy].ref(r)??r));
  jacketAccess(bundle);
  sleeveWalks(bundle);
  const byName=(name:string)=>bundle.pieces.find(p=>p.name===name)!;
  const support=graph.joins.find(j=>j.id==='left front canvas shoulder basting')!.step;
  const buttons=pack.assemblySteps.at(-1)!;
  const centers=catalogButtonCenters(byName('Front'));
  if(!centers.length)throw Error('Mark the button stance before closing the jacket.');
  for(const side of [0,1] as const){
    const label=side?'Right':'Left',suffix=side?' right':'';
    const front=byName('Front'+suffix),facing=byName('Front Facing'+suffix),supportLayer=byName('Front canvas'+suffix);
    for(const pair of layers.values()){
      const layer=pair[side];
      graph.measures.push({label:label+' lapel notch edge on '+pair[0].piece.name,targetMm:layer.width,
        comparison:'exact',terms:[{ref:layer.notch}]});
    }
    const roll=(p:PatternPiece)=>line(p.pieceKey,0,catalogAnnotation(p,['fabric','help'],1));
    graph.joins.push({id:label+' lapel roll basting',a:roll(front),b:roll(supportLayer),orientation:'same',easeRatio:1,
      overlay:'both',step:support,insertion:'Pad-stitch the supported lapel around the marked roll line over a rounded pad.'});
    for(const [i,p] of centers.entries()){
      const loc=(piece:PatternPiece)=>line(piece.pieceKey,0,[{x:p.x-11,y:p.y},{x:p.x+11,y:p.y}]);
      const id=label+(side?' button ':' buttonhole ')+(i+1);
      graph.joins.push({id,a:loc(front),b:loc(facing),orientation:'same',easeRatio:1,step:buttons.title});
      if(!side)graph.openings.push({label:id,refs:[loc(front)],minimumMm:22,step:buttons.title});
    }
  }
  pack.cuttingInstructions=pack.cuttingInstructions.flatMap(text=>cuts.get(text.split(' — ')[0])??[text]);
  pack.cuttingInstructions.unshift('Cut the fronts, canvas and facings singly. Use the paper face up for the wearer’s left and flip it for the right. Keep each facing and its canvas with its own front.');
  buttons.sourceInstruction=(buttons.sourceInstruction??buttons.instruction)+' Test a 22 mm horizontal hole for the chosen 20 mm button. Work the holes on the wearer’s left front, then sew the buttons at the matching centres on the right.';
  pack.notions=pack.notions.filter(x=>!x.item.startsWith('Buttons,'));
  pack.notions.push({item:'Jacket buttons',quantity:centers.length+' plus one spare',spec:'20 mm flat buttons for the marked 22 mm buttonholes'},
    {item:'Shoulder pads',quantity:'1 pair',spec:'Thin tailoring pads. Baste before checking shoulder balance.'},
    {item:'Sleeve heads',quantity:'1 pair',spec:'Soft sleeve-head rolls to ease the caps over each shoulder'});
  for(const step of pack.assemblySteps){
    const joins=graph.joins.filter(j=>j.step===step.title);
    const keys=(step.pieceKeysUsed??[]).flatMap(k=>layers.get(k)?.map(l=>l.piece.pieceKey)??[k]);
    step.pieceKeysUsed=[...new Set([...keys,...joins.flatMap(j=>[j.a.piece,j.b.piece])])];
    step.piecesUsed=step.pieceKeysUsed.map(k=>bundle.pieces.find(p=>p.pieceKey===k)!.name);
    step.joinIds=joins.map(j=>j.id);
    // Earlier drawings still show a single mirrored front.
    step.diagramSvg='';
  }
}
