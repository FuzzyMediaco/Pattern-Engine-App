import {cordPaths} from './cordPath';
import {line,measureRef,traceRef,type GraphBuilder,type rim} from '../local/graphBuilder';
import type {Design,Endpoint} from '../local/developable/design';
import type {PatternPiece} from '../types/pattern';
import type {Concept} from '../atelier/contract';

type Cord=NonNullable<NonNullable<Design['drafting']>['drawcord']>;
type Locate=(e:Endpoint)=>{piece:PatternPiece;ref:ReturnType<typeof rim>};
const name=(e:Cord['legs'][number])=>e.panel+'.'+(e.copy+1)+'.'+e.edge;
const display=(n:number)=>Number(n.toFixed(2))+' mm';
const width=20, gap=12,turn=10;
const apply='Stitch the drawcord channel',thread='Thread and test the lock';

// Rotate around a contiguous rim to place the two exits halfway along the
// chosen bank. Never infer adjacency from page positions or panel names.
export function resolveCord(design:Design,anchor:string):Cord{
  const loops=cordPaths(design).filter(l=>l.legs.some(e=>name(e)===anchor ||
    e.copy===0&&anchor===e.panel+'.'+e.edge&&design.panels.find(p=>p.id===e.panel)?.quantity===1));
  if(loops.length!==1)throw Error('Select one edge of a continuous bound opening. Use panel.copy.edge, with room for a 20 mm applied casing on every bank.');
  const {mm,legs}=loops[0];
  const i=legs.findIndex(e=>name(e)===anchor||anchor===e.panel+'.'+e.edge);
  if(mm<140||mm>12000||i<0||legs[i].mm<70)throw Error('Allow at least 70 mm at the outlet and a 140–12000 mm closed drawcord route.');
  return {mm,legs:legs.slice(i).concat(legs.slice(0,i)),diameterMm:3,tailMm:150};
}

// Guide segments sit clear of thick corners. They are positioning marks,
// not a series of short tape cuts. One strip crosses every seam.
const guideInset=(length:number)=>Math.min(length/4,width+2);
const rounded=(x:number)=>Number(x.toFixed(3));
export function cordMeasurements(c:Cord){
  const coverage=c.mm-gap;
  const across=c.legs.reduce((sum,e)=>sum+2*guideInset(e.mm),0);
  return {openRimMm:rounded(c.mm),coverageMm:rounded(coverage),outletMm:gap,
    cutTapeMm:Math.ceil(coverage+2*turn),endTurnMm:turn,guideInkMm:rounded(coverage-across),
    acrossJoinsMm:rounded(across),legs:c.legs.length,diameterMm:c.diameterMm,tailMm:c.tailMm};
}

export function cordStock(c:Cord){
  const tape=cordMeasurements(c).cutTapeMm,cord=Math.ceil(c.mm-gap+2*c.tailMm);
  return [
    {item:'Drawcord channel tape',spec:'20 mm wide flexible sew-on casing with two stitching flanges. Cut '+tape+' mm including two 10 mm end turns.',quantity:50*Math.ceil(tape/50)+' mm'},
    {item:'Drawcord',spec:'Round '+c.diameterMm+' mm braided cord. Cut '+cord+' mm including '+c.tailMm+' mm per free end.',quantity:50*Math.ceil(cord/50)+' mm'},
    {item:'Cord lock',spec:'Two holes sized for '+c.diameterMm+' mm cord. Test the grip on a scrap.',quantity:'1'},
  ];
}

export function cordSteps(c:Cord,step:(title:string,instruction:string,keys:string[])=>void){
  const ids=c.legs.map(e=>e.panel),first=name(c.legs[0]);
  step('Mark the two cord exits','On the outside of the finished binding find '+first+'. Mark 6 mm to either side of the midpoint. This 12 mm gap is between tape ends. Do not cut the fabric. Check the full rim measures '+display(c.mm)+'.',ids);
  const travel=cordMeasurements(c);
  step(apply,'Cut one continuous '+travel.cutTapeMm+' mm strip of 20 mm casing tape. Turn 10 mm under at each end. From one exit, pin '+display(travel.coverageMm)+' around the bound rim to the other exit. The printed guides stop short of seams. Carry the tape across every seam. Leave only the 12 mm outlet clear. Stitch both flanges, keeping the tunnel open. Backstitch each end and test with a bodkin.',ids);
  step(thread,'Cut '+Math.ceil(c.mm-gap+2*c.tailMm)+' mm of '+c.diameterMm+' mm cord. Feed through the full casing with a bodkin, securing the free tail. Bring both ends through the two-hole lock and knot each separately. Check the lock slides and the opening releases fully. Keep tails clear of moving parts. This is the open setting. Test the gathered fit on a sample.',ids);
}

export function declareCord(c:Cord,g:GraphBuilder,locate:Locate){
  const run=c.legs.map((e,i)=>{
    const {ref,piece}=locate({panel:e.panel,copy:e.copy,edge:e.edge});
    const path=traceRef(ref,piece),a=path[0],b=path.at(-1)!;
    const length=measureRef(ref,piece);
    if(Math.abs(length-e.mm)>.05||Math.abs(Math.hypot(b.x-a.x,b.y-a.y)-length)>.01)
      throw Error('Re-walk the casing bank on '+name(e)+'.');
    const ux=(b.x-a.x)/length,uy=(b.y-a.y)/length;
    const point=(s:number,inside:number)=>({x:a.x+ux*s-uy*inside,y:a.y+uy*s+ux*inside});
    // Mark the route back from bulky side seams. The printed ticks at
    // the outlet mark where the tape ends, not a slash in the shell.
    const mark=(label:string,from:number,to:number,depth:number)=>{
      const r=line(e.panel,e.copy,[point(from,depth),point(to,depth)]);
      g.dimension(label,to-from,[{ref:r}],'exact',label);
      return r;
    };
    const pad=guideInset(length);
    if(!i){
      const left=(length-gap)/2,right=left+gap;
      const opening=mark('Cord outlet',left,right,width/2);
      g.opening('Space between casing ends',[opening],gap,apply);
      mark('Cord tape A',pad,left,width);
      mark('Cord tape B',right,length-pad,width);
    }else mark('Cord tape '+(i+1),pad,length-pad,width);
    return {ref};
  });
  g.dimension('Drawcord rim at full release',c.mm,run);
}

// A local exact edit is possible only when the maker specifies one unique
// rim. Compound instructions, unknown dimensions and ties go to the designer.
export function cordEdit(text:string,concept?:Concept,design?:Design){
  if(!design?.drafting||design.drafting.drawcord||concept?.tool.method!=='program')return;
  const command=/^(?:please\s+)?(?:sew|put|add|fit|install|attach)\s+(?:an?\s+)?(?:draw[ -]?(?:cord|string)|cinch cord)\s+(?:to|at|on|around|along)\s+(?:the\s+)?(?:(small(?:er|est)?|narrow(?:er|est)?|larg(?:e|er|est)|wid(?:e|er|est))\s+)?(?:end|mouth|rim|opening)(?:\s+so (?:i can|it can|it will) (?:cinch|tighten|close|gather)\b[^,;.!?\d]{0,62})?[.!]?$/i.exec(text.trim());
  if(!command||/\b(?:and|without|except|also|instead|then|but|child|baby|infant|neck)\b/i.test(text))return;
  const rings=cordPaths(design).sort((a,b)=>a.mm-b.mm);
  // Never choose a second-best rim because another one is unsupported.
  if(!rings.length||!command[1]&&rings.length!==1||
     rings.reduce((n,r)=>n+r.legs.length,0)!==design.finishes.length)return;
  if(command[1]&&/^(?:larg|wid)/i.test(command[1]))rings.reverse();
  if(rings.length>1&&Math.abs(rings[0].mm-rings[1].mm)<1)return;
  const leg=rings[0].legs.find(e=>e.mm>=70);
  if(!leg)return;
  return {...concept,tool:{...concept.tool,drawcord:name(leg)}};
}

// Keep step keys stable. A continuous tape travels to the adjacent bank
// across the seam, even if the model listed opposite edges one after another.
export function orderBoundBanks(design:Design){
  const order=design.finishes.map((f,i)=>({f,i,binding:''}));
  if(!design.drafting?.drawcord)return order;
  const loops=cordPaths(design);
  const id=(e:Endpoint)=>[e.panel,e.copy,e.edge].join('.');
  const steps=new Map(order.map(r=>[id(r.f.edge),r]));
  const travel:typeof order=[];
  for(const {legs,mm} of loops){
    const banks=legs.map(e=>steps.get(id(e)));
    if(banks.some(r=>!r||r.f.edge.through||r.f.treatment!=='bind'))continue;
    for(const [i,r] of banks.entries()){
      const start='Cut one '+Math.ceil(mm+80)+' mm length of bias binding for this rim. Open one fold and align the raw edges right sides together. Start mid-edge, leaving a 40 mm tail. Stitch in the crease.';
      const continuation='Continue the same tape across the joining seam without twisting. Sew in the crease along this bank.';
      const end=' Return to the start, turn the end under and overlap it with the tail. Trim the excess. Wrap the tape around the whole edge and stitch down the other fold.';
      travel.push({...r!,binding:(i?continuation:start)+(i===banks.length-1?end:' Continue without cutting the tape.')});
    }
  }
  const moved=new Set(travel.map(r=>r.i));
  return travel.concat(order.filter(r=>!moved.has(r.i)));
}
