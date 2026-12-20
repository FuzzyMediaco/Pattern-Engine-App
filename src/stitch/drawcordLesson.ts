import type {Point2D as Point,UniversalPatternBundle as Pattern} from '../types/pattern';
import type {ActionSpec,Copy} from './timeline';
import type {Lesson} from './operationLessons';

type Bank={
  copy:Copy; edge:string; mm:number; guides:Point[][]; rim:Point[];
  runs:{flanges:Point[][];thread:Point[]}[];
};
export type CordLesson={stage:'mark'|'sew'|'thread';banks:Bank[];exits:Point[][];tailMm:number};

// Tie the three operations to the registered physical opening. This works
// on issued projects even if the maker edits the titles or teaching text.
export function cordLessons(p:Pattern,list:Lesson[]){
  const route=p.draftSpec?.componentDesign?.drafting?.drawcord;
  const work=new Map<number,ActionSpec[]>();
  if(!route?.legs.length)return work;
  const index=list.findIndex(l=>l.operation.openings.some(o=>o.label==='Space between casing ends'));
  if(index<=0||!list[index+1]||list.slice(index-1,index+2).some(l=>l.operation.joins.length||l.operation.finishes.length))return work;
  const base=p.constructionGraph?.sizes.find(s=>s.size===p.baseSize);
  const terms=base?.measures.find(m=>m.label==='Drawcord rim at full release')?.terms;
  const banks:Bank[]=[],exits:Point[][]=[];
  const marks:ActionSpec[]=[],sewing:ActionSpec[]=[],threading:ActionSpec[]=[];
  work.set(index-1,marks);work.set(index,sewing);work.set(index+1,threading);
  function fail(){
    for(const key of work.keys())work.set(key,[{kind:'check',copies:[],paths:[],
      caption:'Recheck the channel markings.',incomplete:'The drawcord rim does not match the printed channel.'}]);
    return work;
  }
  for(const [i,leg] of route.legs.entries()){
    const ref=terms?.[i]?.ref;
    const piece=p.pieces.find(q=>q.pieceKey===leg.panel);
    if(!piece||ref?.kind!=='rim'||ref.piece!==leg.panel||ref.copy!==leg.copy)return fail();
    const copy={piece,copy:leg.copy};
    const printed=piece.constructionMarks?.filter(m=>m.copy===leg.copy&&m.kind==='placement')??[];
    const guides=printed.filter(m=>i?m.label==='Cord tape '+(i+1):/^Cord tape [AB]$/.test(m.label)).map(m=>m.points);
    if(guides.length!==(i?1:2))return fail();
    const points=piece.verticesMm,n=points.length;
    const a=points[ref.start],b=points[ref.end%n];
    if(!a||!b||Math.abs(Math.hypot(a.x-b.x,a.y-b.y)-leg.mm)>.05)return fail();
    const dx=(b.x-a.x)/leg.mm,dy=(b.y-a.y)/leg.mm;
    const point=(s:number,d:number)=>({x:a.x+dx*s-dy*d,y:a.y+dy*s+dx*d});
    const mid=leg.mm/2;
    // Walk back to the two actual side seams at each working depth.
    // A flared cut has different lengths at the two stitching flanges.
    const slope=(origin:Point,side:Point)=>{
      const x=side.x-origin.x,y=side.y-origin.y,depth=y*dx-x*dy;
      return depth>.0001?(x*dx+y*dy)/depth:0;
    };
    const left=slope(a,points[(ref.start+n-1)%n]),right=slope(b,points[(ref.end+1)%n]);
    const range=(d:number,part:number)=>{
      const l=left*d,r=leg.mm+right*d;
      const a=point(!i&&part===1?mid+6:l,d),b=point(!i&&part===-1?mid-6:r,d);
      return leg.reverse?[b,a]:[a,b];
    };
    const first=leg.reverse?-1:1;
    const runs=(i?[0]:[first,-first]).map(k=>({
      thread:range(10,k),flanges:[2,18].map(d=>range(d,k)),
    }));
    if(!i){
      const outlet=printed.find(m=>m.label==='Cord outlet');
      if(outlet?.points.length!==2)return fail();
      for(const q of outlet.points)exits.push([{x:q.x+10*dy,y:q.y-10*dx},{x:q.x-10*dy,y:q.y+10*dx}]);
    }
    banks.push({copy,edge:leg.edge,mm:leg.mm,guides,rim:range(0,0),runs});
  }
  const sheet=(stage:CordLesson['stage'])=>({stage,banks,exits,tailMm:route.tailMm});
  for(const [i,bank] of banks.entries()){
    marks.push({kind:'mark',copies:[bank.copy],paths:i?bank.guides:[...exits,...bank.guides],face:'right side',
      caption:i?'Trace the inset tape guide. Continue the same tape across both seams.':'Mark the two exits 12 mm apart. Trace the tape guides on the outside.',
      warning:'Chalk marks only. Never slit the cloth.',cord:sheet('mark')});
  }
  const circuit=banks.map(b=>({bank:b,run:b.runs[0]})).concat({bank:banks[0],run:banks[0].runs[1]});
  for(const side of [0,1])for(const [i,{bank,run}] of circuit.entries()){
    const label=side?'inner':'rim';
    sewing.push({kind:'sew',copies:[bank.copy],paths:[run.flanges[side]],face:'right side',cord:sheet('sew'),
      caption:(!i?'Start at the first exit. ':i===banks.length?'Stop at the second exit and backstitch. ':'Cross the seam without cutting the tape. ')+
        'Follow the '+label+' flange. Keep the tunnel clear.',
      warning:'The example stitches 2 mm in from each edge. Follow the stitch lines on your tape.'});
  }
  for(const [i,{bank,run}] of circuit.entries()){
    threading.push({kind:'hardware',hardware:'thread',copies:[bank.copy],paths:[run.thread],face:'right side',cord:sheet('thread'),
      caption:i===banks.length?'Bring each tail through its own lock hole. Knot each end separately.':'Feed the bodkin along the tunnel. Keep the free tail outside.',
      warning:'Keep the free tail clipped outside while feeding the cord.'});
  }
  return work;
}
