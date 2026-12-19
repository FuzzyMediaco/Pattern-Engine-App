import type {GarmentMeasurements,GarmentPlan} from '../../ai/garmentPlan';
import type {Design} from './design';
import {pt,type Geometry} from './geometry';
import {edgeLength,splitStart,straight} from './setInBlock';

// Split a straight attachment without changing the outer cutting shape.
// The remainder keeps the existing edge name for its original partner.
function splitEnd(g:Geometry,id:string,mm:number,end:string){
  const index=g.edges.findIndex(e=>e.id===id),edge=g.edges[index];
  const a=g.edges[index-1]?.to??g.start,b=edge.to,length=edgeLength(g,id);
  if(edge.kind!=='line'||mm<.01||mm>=length-.01)throw Error('Check the straight end-panel interval.');
  const f=mm/length;
  g.edges.splice(index,1,straight(id,pt(b.x+(a.x-b.x)*f,b.y+(a.y-b.y)*f)),straight(end,b));
}

type Block={front:Geometry,facing:Geometry,lining:Geometry};
export function shortenNeck(block:Block,mm=0){
  if(!mm)return;
  const max=Math.min(40,edgeLength(block.facing,'neckFacing')-10);
  if(mm<3||mm>max||!Number.isFinite(mm))
    throw Error('Use a collar setback of 3–'+Math.floor(max)+' mm at each front or choose zero for a flush collar.');
  splitStart(block.front,'neck',mm,'neckLead');
  splitStart(block.facing,'neckFacing',mm,'neckLead');
}

export function bandPlan(block:Block,plan:GarmentPlan,body:GarmentMeasurements,stretch:number){
  const tab=plan.waistTabWidthMm??0,hem=plan.hemSweepMm;
  const quarter=hem/4, facing=edgeLength(block.facing,'hemFacing');
  if(!Number.isFinite(tab)||tab!==0&&(tab<15||tab>120||tab>quarter-24))
    throw Error('Each woven waistband tab needs 15–120 mm between the zipper and the rib, leaving at least 24 mm of rib on each front.');
  // A very short sliver between two almost coincident joins is hard
  // to mark and sew. Align both facing-foot partners with the tab in
  // this case, retaining the maker's tab width and the whole shell.
  const align=tab>0&&Math.abs(tab-facing)<4;
  if(align){
    block.facing.edges.find(e=>e.id==='liningEdge')!.to.x=tab;
    block.lining.edges.find(e=>e.id==='hemLining')!.to.x=tab;
  }
  const foot=align?tab:facing,excess=tab-foot;
  const span=hem-2*tab;
  const allowance=Math.max(24,Math.min(65,plan.waistEaseMm*.32));
  const natural=Math.min(span,Math.max(body.waist+allowance-2*tab,span/(1+stretch/100)));
  if([plan.bandLengthMm,plan.bandReductionPercent,plan.bandWorkingPercent].filter(x=>x!==undefined).length>1)
    throw Error('Choose a single sizing method for the waistband rib.');
  const rib=plan.bandLengthMm??(plan.bandWorkingPercent!==undefined?span/(1+plan.bandWorkingPercent/100):
    plan.bandReductionPercent===undefined?natural:span*(1-plan.bandReductionPercent/100));
  const required=100*(span/rib-1);
  if(!Number.isFinite(rib)||rib<180||rib>span||required>stretch+.001)
    throw Error('The waistband needs '+required.toFixed(1)+'% working stretch on the rib alone. Lengthen the rib or check the tested '+stretch+'% crosswise stretch.');
  if(rib+2*tab<body.waist+24)throw Error('Leave at least 24 mm of relaxed room over the waist. Reduce the rib reduction or increase the waistband length.');
  if(tab){
    splitEnd(block.front,'hem',tab,'hemTab');
    if(excess<-.001)splitEnd(block.facing,'hemFacing',tab,'hemTab');
    if(excess>.001)splitEnd(block.lining,'hemLining',excess,'hemTab');
  }
  const ratio=rib/span;
  const pair=[{name:'backRight',length:quarter*ratio},{name:'backLeft',length:quarter*ratio}];
  const outside=(n:number)=>({name:'front'+n,length:(quarter-tab)*ratio});
  const lining=(n:number)=>({name:'front'+n,length:(quarter-Math.max(tab,foot))*ratio});
  const ends=(n:number)=>excess<-.001?[{name:'facing'+n,length:-excess*ratio}]:[];
  const outer=[outside(0),...pair,outside(1)];
  const inner=[...ends(0),lining(0),...pair,lining(1),...ends(1)];
  const tabInner=[{name:'facing',length:Math.min(tab,foot)},...(excess>.001?[{name:'front',length:excess}]:[])];
  return {tab,span,rib,ratio,required,outer,inner,tabInner,partialFacing:excess<-.001,intoLining:excess>.001};
}

type Interval=NonNullable<Design['joins'][number]['intervals']>;
export function sleevePlan(block:Block&{back:Geometry},plan:GarmentPlan){
  const front=edgeLength(block.front,'armhole'),back=edgeLength(block.back,'armholeRight');
  const pitch=plan.sleevePitchMm??Math.round(Math.min(front,back)*.43);
  if(!Number.isFinite(pitch)||pitch<30||pitch>Math.min(front,back)-45)
    throw Error('Measure the sleeve pitch from the underarm along the seam. Leave 45 mm above the mark for cap shaping.');
  const half=(hole:number,ease:number)=>{
    if(!Number.isFinite(ease)||ease<0||ease>(hole-pitch)*.12)
      throw Error('Use 0–'+((hole-pitch)*.12).toFixed(1)+' mm of cap ease above this pitch mark. Keep the underarm flat.');
    const cap=hole+ease;
    const upper=(hole-pitch)/(cap-pitch);
    const intervals=(fromShoulder:boolean):Interval=>fromShoulder?
      [{a:1-pitch/hole,b:1-pitch/cap,ratio:upper},{a:1,b:1,ratio:1}]:
      [{a:pitch/hole,b:pitch/cap,ratio:1},{a:1,b:1,ratio:upper}];
    return {cap,ease,ratio:hole/cap,intervals};
  };
  return {pitch,front:half(front,plan.frontCapEaseMm??front*.01),back:half(back,plan.backCapEaseMm??back*.01)};
}
