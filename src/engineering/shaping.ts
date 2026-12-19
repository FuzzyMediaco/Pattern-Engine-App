import { distance, pt, sampleGeometry, type Edge, type Geometry, type Point } from '../local/developable/geometry';
import type { Design } from '../local/developable/design';
import type { PatternPiece } from '../types/pattern';
import { line, rim, type GraphBuilder } from '../local/graphBuilder';
import { containsPlacement } from '../local/surfaceContainment';
import type { Aliases, Evaluate } from './programPath';
import type { Shape, Shaping } from './programSchema';

type Mark = Shaping['marks'][number];
type Step = (title:string, text:string, keys:string[])=>void;
const label = (s:Shaping) => 'Shape '+s.panel+' '+s.edge;
const fmt = (v:number) => Number(v.toFixed(2))+' mm';

/** Input is the finished outline. Work in a frame with u running along the
 * requested edge and v pointing into the cloth. A dart or slash rotates
 * equal and opposite sides of an incision. The trued intake is two
 * tangent continuations reflected onto the neighboring cloth when folded. */
export function shapePanel(panel:string, g:Geometry, s:Shape, n:Evaluate, aliases:Aliases) {
  const {op,edge} = s;
  const selected=aliases.get(edge)??[edge];
  const i=g.edges.findIndex(e=>e.id===selected[0]);
  if (selected.length!==1 || i<0 || g.edges[i].kind!=='line')
    throw Error('Shape one named straight edge of '+panel+'. Split a longer path first.');
  const prev=(i+g.edges.length-1)%g.edges.length, next=(i+1)%g.edges.length;
  const A=g.edges[prev].to, B=g.edges[i].to, length=distance(A,B);
  const u=pt((B.x-A.x)/length,(B.y-A.y)/length), v=pt(-u.y,u.x);
  const local=(x:number,y:number)=>pt(A.x+x*u.x+y*v.x,A.y+x*u.y+y*v.y);
  const amount=n(s.amount,'mm');
  if (!(amount>=1 && amount<=3*length)) throw Error('Choose a positive, sewable shape amount for '+panel+'.'+edge+'.');
  const turns=op==='hem'||op==='casing';
  const at='at' in s?n(s.at,'mm'):length/2;
  if (Math.min(at,length-at)<5) throw Error('Leave 5 mm on both sides of the shaping station on '+edge+'.');
  const marks:Mark[]=[];
  const mark=(label:string,from:Point,to:Point)=>marks.push({label,from,to});
  const vertices=g.edges.map(e=>e.to);
  let knots:Point[]=[];
  let pivot:Point|undefined;
  if (turns) {
    if (amount<(op==='hem'?5:15) || amount>50)
      throw Error('Use a 5–50 mm hem or a 15–50 mm casing allowance.');
    const y=op==='hem'?amount*.6:amount-5;
    const hit=(a:Point,b:Point)=>{
      const h=(b.x-a.x)*v.x+(b.y-a.y)*v.y;
      if (h<amount) throw Error('Shorten the '+op+' to fit both adjacent seams.');
      return pt(a.x+(b.x-a.x)*y/h,a.y+(b.y-a.y)*y/h);
    };
    if (g.edges[prev].kind!=='line'||g.edges[next].kind!=='line')
      throw Error('Use straight side seams for a trued turn-up.');
    mark(op==='hem'?'Hem stitching':'Casing stitching',
      hit(A,vertices[(prev+vertices.length-1)%vertices.length]),hit(B,vertices[next]));
  } else {
    if (g.edges[prev].kind!=='line' || g.edges[next].kind!=='line')
      throw Error('True the shaping operation between straight side seams.');
    if (op==='gather') {
      vertices[prev]=local(-amount/2,0);
      vertices[i]=local(length+amount/2,0);
      for (let k=1;k<4;k++) {
        const x=-amount/2+(length+amount)*k/4;
        knots.push(local(x,0));
        mark('Gather quarter '+k,local(x,0),local(x,5));
      }
    } else {
      const side=vertices[next];
      const depth=op==='dart'?n(s.depth,'mm'):(side.x-A.x)*v.x+(side.y-A.y)*v.y;
      if (depth<10) throw Error('Give the fold at least 10 mm of depth.');
      if (op!=='dart') {
        const opposite=vertices[(next+1)%4];
        if (vertices.length!==4 || g.edges[(next+1)%4].kind!=='line' ||
            distance(side,local(length,depth))>1e-5 || distance(opposite,local(0,depth))>1e-5)
          throw Error('Use parallel sides and a square crossing edge for this full-depth slash.');
      }
      if (op==='dart'||op==='spread') {
        const theta=Math.atan2(amount/2,depth);
        if (theta>Math.PI/4) throw Error('Reduce the spread or increase its pivot depth.');
        const hinge=local(at,depth);
        const rotate=(x:number,sign:number)=>{
          const c=Math.cos(theta),sn=Math.sin(theta)*sign;
          return local(at+c*(x-at)+sn*depth,depth+sn*(x-at)-c*depth);
        };
        const left=rotate(at,-1), right=rotate(at,1);
        vertices[prev]=rotate(0,-1);
        vertices[i]=rotate(length,1);
        knots=[left,local(at,depth-Math.hypot(depth,amount/2)),right];
        if (op==='spread') {
          pivot=hinge;
          vertices[next]=local(at+(length-at)*Math.cos(theta),depth+(length-at)*Math.sin(theta));
          vertices[(next+1)%4]=local(at-at*Math.cos(theta),depth+at*Math.sin(theta));
        }
        mark(op==='dart'?'Dart leg A':'Slash left',left,hinge);
        mark(op==='dart'?'Dart leg B':'Slash right',right,hinge);
      } else {
        if (amount/2>Math.min(at,length-at)) throw Error('Keep the pressed fold clear of both side seams.');
        vertices[i]=local(length+amount,0);
        vertices[next]=local(length+amount,depth);
        knots=[at,at+amount/2,at+amount].map((x,k)=>{
          mark(['Match A','Fold','Match B'][k],local(x,0),local(x,depth));
          return local(x,0);
        });
      }
    }
  }
  const edges:Edge[] = [];
  const intervals:Shaping['intervals']=[];
  let crossing:Shaping['crossing'];
  for (const [k,e] of g.edges.entries()) {
    // A stitched tuck removes the same amount where it crosses the
    // opposite rim. A released pleat is only held at its intake edge.
    if (op==='tuck' && k===(next+1)%4) {
      let previous=vertices[next];
      const parts:Shaping['intervals']=[];
      for (const [j,to] of [...marks.map(m=>m.to).reverse(),vertices[k]].entries()) {
        const id=e.id+'_s'+(j+1), mm=distance(previous,to);
        parts.push({edge:id,mm,foldedMm:j===1||j===2?0:mm});
        edges.push({id,kind:'line',to});
        previous=to;
      }
      const ids=parts.map(p=>p.edge);
      for (const [key,group] of aliases) aliases.set(key,group.flatMap(x=>x===e.id?ids:[x]));
      aliases.set(e.id,ids);
      crossing={edge:e.id,intervals:parts};
      continue;
    }
    if (pivot && k===(next+1)%4) {
      const ids=[e.id+'_a',e.id+'_b'];
      edges.push({id:ids[0],kind:'line',to:pivot},{id:ids[1],kind:'line',to:vertices[k]});
      for (const [key,group] of aliases) aliases.set(key,group.flatMap(x=>x===e.id?ids:[x]));
      aliases.set(e.id,ids);
      continue;
    }
    if (k!==i) {
      edges.push({...e,to:vertices[k]});
      continue;
    }
    let previous=vertices[prev];
    for (const [j,to] of [...knots,vertices[i]].entries()) {
      const id=knots.length?e.id+'_s'+(j+1):e.id;
      const mm=distance(previous,to);
      const foldedMm=op==='gather'?length/4:
        (op==='dart'||op==='pleat'||op==='tuck') && (j===1||j===2)?0:mm;
      intervals.push({edge:id,mm,foldedMm});
      edges.push({id,kind:'line',to});
      previous=to;
    }
    for (const [key,group] of aliases)
      aliases.set(key,group.flatMap(x=>x===e.id?intervals.map(i=>i.edge):[x]));
    aliases.set(e.id,intervals.map(i=>i.edge));
  }
  const geometry:Geometry={version:1,start:vertices.at(-1)!,edges};
  const {points}=sampleGeometry(geometry);
  const left=Math.min(...points.map(p=>p.x)), top=Math.min(...points.map(p=>p.y));
  const normalize=(p:Point)=>pt(p.x-left,p.y-top);
  if (marks.some(m=>!containsPlacement(points,[m.from,m.to],.02)))
    throw Error('The '+op+' extends outside '+panel+'. Reduce depth or move the station.');
  const rawMm=intervals.reduce((sum,p)=>sum+p.mm,0);
  const finishedMm=intervals.reduce((sum,p)=>sum+p.foldedMm,0);
  if (Math.abs(finishedMm-length-(op==='spread'?amount:0))>.001)
    throw Error('The folded length no longer matches '+panel+'.'+edge+'.');
  const record:Shaping={
    panel,edge,op,intervals,rawMm,finishedMm,takeUpMm:rawMm-finishedMm,...(crossing&&{crossing}),
    allowanceMm:turns?amount:0,grainRadians:Math.atan2(v.y,v.x),
    marks:marks.map(m=>({...m,from:normalize(m.from),to:normalize(m.to)})),
  };
  return {geometry,record};
}

export function shapeSteps(design:Design, step:Step) {
  for (const s of design.drafting?.shaping??[]) {
    if (s.allowanceMm) continue;
    const text={
      dart:'Match the marked legs right sides together. Sew from the edge to the tip, tie off and press the dart to one side.',
      pleat:'Press the center crease. Bring mark A onto B, baste across the pleat and press the underfold flat.',
      tuck:'Fold on the center crease with wrong sides together. Match A to B and stitch the marked lines together from end to end.',
      spread:'Transfer the slash guides, keeping the added wedge intact. Check the two side lengths before sewing.',
      gather:'Run two rows of long basting stitches. Pull up evenly between quarter marks and secure the ends.',
      hem:'',casing:'',
    }[s.op];
    step(label(s),text+' Check '+s.panel+' '+s.edge+' on every copy. The '+fmt(s.rawMm)+
      ' flat seam should measure '+fmt(s.finishedMm)+' after shaping.',[s.panel]);
  }
}

export function dressShapes(design:Design,pieces:PatternPiece[]) {
  for (const s of design.drafting?.shaping??[]) {
    const p=pieces.find(x=>x.pieceKey===s.panel)!;
    if (s.op==='dart') {
      const dart={leg1:s.marks[0].from,leg2:s.marks[1].from,tip:s.marks[0].to};
      p.darts.push(dart);
      p.gradedContours[0].darts=p.darts;
    }
    // Project onto the actual grain axis. A rotated shaping operation
    // should not silently revert to the viewport's vertical direction.
    const c=Math.cos(s.grainRadians),d=Math.sin(s.grainRadians);
    const frame=p.verticesMm.map(q=>pt(q.x*d-q.y*c,q.x*c+q.y*d));
    const across=frame.map(q=>q.x),lo=Math.min(...across),hi=Math.max(...across);
    let best=0;
    for (let k=1;k<20;k++) {
      const x=lo+(hi-lo)*k/20, ys:number[]=[];
      for (const [i,a] of frame.entries()) {
        const b=frame[(i+1)%frame.length];
        if ((a.x>x)!==(b.x>x)) ys.push(a.y+(b.y-a.y)*(x-a.x)/(b.x-a.x));
      }
      ys.sort((a,b)=>a-b);
      for (let i=1;i<ys.length;i+=2) {
        const length=ys[i]-ys[i-1];
        if (length<=best) continue;
        best=length;
        const point=(y:number)=>pt(d*x+c*y,-c*x+d*y);
        p.grainlineStart=point(ys[i-1]+.2*best);
        p.grainlineEnd=point(ys[i]-.2*best);
      }
    }
    if (best<5) throw Error('A grainline will not fit inside the shaped '+s.panel+'.');
  }
}

export function declareShapes(design:Design,g:GraphBuilder) {
  for (const s of design.drafting?.shaping??[]) {
    const p=g.p(s.panel), title=label(s);
    const {ranges}=sampleGeometry(p.geometry!);
    for (let copy=0;copy<p.cutQty;copy++) {
      const terms=s.intervals.map(interval=>{
        const {start,end}=ranges.get(interval.edge)!;
        return {ref:rim(s.panel,copy,start,end),factor:interval.foldedMm/interval.mm};
      });
      g.dimension(title+' flat',s.rawMm,terms.map(({ref})=>({ref})));
      g.dimension(title+' finished',s.finishedMm,terms);
      if (s.crossing) g.dimension(title+' crossing',s.finishedMm,s.crossing.intervals.map(interval=>{
        const {start,end}=ranges.get(interval.edge)!;
        return {ref:rim(s.panel,copy,start,end),factor:interval.foldedMm/interval.mm};
      }));
      const marks=s.marks.map(m=>line(s.panel,copy,[m.from,m.to]));
      for (const [i,m] of marks.entries()) g.dimension(title+' guide '+(i+1),g.length(m),[{ref:m}],'exact',s.marks[i].label);
      if (s.op==='dart'||s.op==='tuck')
        g.join(title+' copy '+(copy+1),marks[0],marks.at(-1)!,title,{orientation:'same',overlay:'both'});
    }
  }
}
