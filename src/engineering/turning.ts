import {DraftConstraint,type Reading} from './diagnostic';
import type {ProgramTool} from './programSchema';
import type {TurningLoad} from './turningMaterial';
import {clearWindow,continuous,drawingLength,segmentRun,type TurningPair} from './turningWalk';

type Request = {
  panel:string; index:number; pairs:TurningPair[]; opposite:boolean; tolerance:number;
  allowance:number; input:ProgramTool['turning']; filled:boolean; load:TurningLoad;
  rails:Reading[]; requested?:number;
};
type Candidate = {from:number;to:number;straight:boolean;length:number;space:number;anchor:number};

// A slot of length L opens to at most 2L perimeter. Allow for a rounded
// bundle around the largest attached rigid item or the turning tool, plus
// seam allowance. A swatch or a known component can raise this lower bound.
export function gapPlan(request:Request) {
  const {panel,index,pairs,opposite,tolerance,allowance,input,filled,load,rails,requested}=request;
  const automatic=requested===undefined;
  const base=filled?4:2;
  const stack=Math.max(input?.stackMm??base,load.stackMm);
  const rigid=Math.max(input?.toolDiameterMm??18,input?.largestRigidMm??0,load.rigidMm);
  const diameter=rigid+2*stack;
  const materialChange=stack>Math.max(4,input?.stackMm??0)||rigid>Math.max(input?.toolDiameterMm??18,input?.largestRigidMm??0);
  const minimum=Math.max(50,Math.ceil(Math.PI*diameter/2+Math.max(allowance,6)));
  const reserve=Math.max(6,Math.ceil(allowance*.9));
  const data=pairs.map(({a,b})=>({
    a:a.reduce((s,p)=>s+p.mm,0),b:b.reduce((s,p)=>s+p.mm,0),
    da:drawingLength(a),db:drawingLength(b),straight:[...a,...b].every(p=>p.straight),
  }));
  const singles:Candidate[]=[],combined:Candidate[]=[];
  let available=0,work=0;
  for (let from=0;from<pairs.length;from++) {
    let x=0,y=0,u=0,v=0,straight=true;
    for (let to=from;to<pairs.length;to++) {
      const p=pairs[to],prev=pairs[to-1],d=data[to];
      if (to>from && (!continuous(prev.a.at(-1)!,p.a[0]) ||
        !(opposite?continuous(p.b.at(-1)!,prev.b[0]):continuous(prev.b.at(-1)!,p.b[0])))) break;
      x+=d.a;y+=d.b;u+=d.da;v+=d.db;straight&&=d.straight;
      if (Math.abs(x-y)>tolerance+1e-6 || Math.abs(u-v)>tolerance+1e-6) continue;
      // Only a pre-existing explicit single-edge gap can use its
      // original 6 mm margins. New composite walks use the full bound.
      const legacy=!automatic&&!input&&!materialChange&&from===to&&p.a.length===1&&p.b.length===1;
      const anchor=legacy?6:reserve;
      const length=Math.min(x,y,u,v),room=length-2*anchor;
      const space=Math.min(500,legacy?room:Math.floor(room+1e-7));
      available=Math.max(available,space);
      const required=legacy?50:minimum;
      if ((requested??required)<required || space<(requested??required)-1e-7) continue;
      (from===to?singles:combined).push({from,to,straight,length,space,anchor});
    }
  }

  // Prefer an existing seam. Merge only the selected contiguous walk, so
  // corner registrations and unrelated assembly steps stay independent.
  for (const group of [singles,combined]) {
    if (!group.length) continue;
    const best=Math.max(...group.map(c=>c.length));
    const extra=Math.ceil(Math.PI*Math.max(0,stack-Math.max(4,input?.stackMm??0)));
    const ideal=Math.max(minimum,Math.min(180,Math.round(best*(filled?.42:.31))+extra));
    const target=requested??Math.min(ideal,Math.max(...group.map(c=>c.space)));
    group.sort((a,b)=>Number(b.space>=target)-Number(a.space>=target)||
      Number(b.straight)-Number(a.straight)||b.length-a.length);
    for (const {from,to,space,anchor} of group) {
      const {a,b}=segmentRun(pairs,from,to,opposite);
      const cost=[...a,...b].reduce((sum,p)=>sum+p.points.length,0);
      const safe=(size:number)=>{
        if ((work+=cost)>1000000) throw Error('Select a shorter smooth interval for the turning opening.');
        return clearWindow(a,size,anchor,diameter)&&clearWindow(b,size,anchor,diameter);
      };
      let size=requested??Math.min(target,space);
      if (!safe(size)) {
        if (!automatic || size===minimum || !safe(minimum)) continue;
        let low=minimum,high=size;
        while (high-low>1) {
          const mid=Math.floor((high+low)/2);
          if (safe(mid)) low=mid;
          else high=mid;
        }
        size=low;
      }
      return {from,to,size,stack,rigid,materialChange};
    }
  }

  const small=requested!==undefined&&requested<minimum;
  const expected=small?minimum:requested??minimum;
  const blocked=available>=expected && !small;
  const actual=small?Math.max(0,requested):blocked?0:Math.max(0,available);
  throw new DraftConstraint('Choose a turning gap on '+panel+' with at least '+minimum+' mm clear. '+
    (blocked?'The opening or its anchors bend too sharply for this stack.':
      'The usable seam permits '+Number(available.toFixed(2))+' mm after anchoring.'),{
    operation:'access',index,constraint:'turning-gap',piece:panel,unit:'mm',rails,
    actual:Number(actual.toFixed(3)),expected,choices:[
      'Place the gap on a longer smooth matched seam away from corners.',
      'Attach the rigid component after turning, or open a separate seam in the lining.']});
}
