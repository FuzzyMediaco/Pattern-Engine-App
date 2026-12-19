import { hasCrossingBoundary } from '../local/offsetBoundaries';
import { curveLength, curves, movePath, reversePath, splitCurve } from './curves';
import { along, refitSide, slashExit, turnHit } from './shapeCurves';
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
  const original=sampleGeometry(g).points;
  if (original.length>1800 || hasCrossingBoundary(original))
    throw Error('Start shaping on a simple, uncrossed outline for '+panel+'.');
  const area=original.reduce((sum,q,j)=>{
    const r=original[(j+1)%original.length];
    return sum+(q.x*r.y-q.y*r.x)/2;
  },0);
  if (area<10) throw Error('Start shaping on a clockwise, noncollapsed outline for '+panel+'.');
  const path=curves(g);
  const parts:Edge[][]=g.edges.map(e=>[e]);
  let from=A, to=B;
  let knots:Point[]=[];
  let crossing:Shaping['crossing'];
  if (turns) {
    if (amount<(op==='hem'?5:15) || amount>50)
      throw Error('Use a 5–50 mm hem or a 15–50 mm casing allowance.');
    const y=op==='hem'?amount*.6:amount-5;
    mark(op==='hem'?'Hem stitching':'Casing stitching',
      turnHit(path[prev],A,v,y,amount),turnHit(path[next],A,v,y,amount));
  } else if (op==='gather') {
    from=local(-amount/2,0);
    to=local(length+amount/2,0);
    for (let k=1;k<4;k++) {
      const x=-amount/2+(length+amount)*k/4;
      knots.push(local(x,0));
      mark('Gather quarter '+k,local(x,0),local(x,5));
    }
  } else {
    const exit=op==='dart'?undefined:slashExit(path,i,A,u,v,at);
    const depth=op==='dart'?n(s.depth,'mm'):exit!.depth;
    if (depth<10) throw Error('Give the fold at least 10 mm of depth.');
    const hinge=local(at,depth);
    if (!containsPlacement(original,[local(at,0),hinge],.02))
      throw Error('The '+op+' extends outside '+panel+'. Reduce depth or move the station.');
    let left=(q:Point)=>q;
    let right=(q:Point)=>pt(q.x+amount*u.x,q.y+amount*u.y);
    if (op==='dart'||op==='spread') {
      const theta=Math.atan2(amount/2,depth);
      if (theta>Math.PI/4) throw Error('Reduce the spread or increase its pivot depth.');
      const rotate=(sign:number)=>(q:Point)=>{
        const c=Math.cos(theta),sn=Math.sin(theta)*sign;
        const x=q.x-hinge.x,y=q.y-hinge.y;
        return pt(hinge.x+c*x-sn*y,hinge.y+sn*x+c*y);
      };
      left=rotate(-1);
      right=rotate(1);
      knots=[left(local(at,0)),local(at,depth-Math.hypot(depth,amount/2)),right(local(at,0))];
      mark(op==='dart'?'Dart leg A':'Slash left',knots[0],hinge);
      mark(op==='dart'?'Dart leg B':'Slash right',knots[2],hinge);
    } else {
      if (amount/2>Math.min(at,length-at)) throw Error('Keep the pressed fold clear of both side seams.');
      knots=[at,at+amount/2,at+amount].map(x=>local(x,0));
    }
    from=left(A);
    to=right(B);
    if (exit) {
      // Move both banks rigidly, including any intervening corners and
      // native control points. The crossing can wrap the path start.
      const {k,before,after}=exit;
      const order=(j:number)=>(j-i+path.length)%path.length;
      for (const [j,c] of path.entries()) if (j!==i && j!==k)
        parts[j]=[movePath([c],order(j)<order(k)?right:left)[0].edge];
      const id=path[k].edge.id;
      const first=movePath([before],right)[0], last=movePath([after],left)[0];
      if (op==='spread') {
        parts[k]=[{...first.edge,id:id+'_a'},{...last.edge,id:id+'_b'}];
      } else {
        mark('Match A',knots[0],after.start);
        if (op==='tuck') {
          // Press toward the second end of the intake. The two hidden
          // layers must follow that same exit contour when superimposed.
          const fold=slashExit(path,i,A,u,v,at+amount/2);
          if (fold.k!==k || fold.t>=exit.t)
            throw Error('Reduce the tuck width to keep its fold on the same exit edge.');
          const tail=splitCurve(before,fold.t/exit.t)[1];
          const reflect=(q:Point)=>{
            const shift=2*(at+amount/2-along(q,A,u));
            return pt(q.x+shift*u.x,q.y+shift*u.y);
          };
          const mirror=reversePath(movePath([tail],reflect,true))[0];
          const rail=[first,mirror,tail,last];
          parts[k]=rail.map((c,j)=>({...c.edge,id:id+'_s'+(j+1)}));
          const intervals=rail.map((c,j)=>{
            const mm=curveLength(c);
            return {edge:parts[k][j].id,mm,foldedMm:j===1||j===2?0:mm};
          });
          if (Math.abs(intervals[0].mm+intervals[3].mm-curveLength(path[k]))>.001)
            throw Error('The tucked exit no longer walks to '+id+'.');
          crossing={edge:id,intervals};
          mark('Fold',knots[1],tail.start);
        } else {
          // A pleat releases at this end. Add a level bridge without
          // shortening the exit or changing the shape of either bank.
          if (first.edge.kind==='line' && Math.abs(along(path[k].start,path[k].edge.to,v))<1e-7)
            parts[k]=[last.edge];
          else parts[k]=[{...first.edge,id:id+'_a'},{kind:'line',id:id+'_release',to:after.start},
            {...last.edge,id:id+'_b'}];
          mark('Fold',knots[1],local(at+amount/2,depth));
        }
        mark('Match B',knots[2],first.edge.to);
      }
    }
  }

  if (op==='dart'||op==='gather') {
    // A panel with just two edges has one shared return curve.
    parts[prev]=[refitSide(path[prev],prev===next?to:path[prev].start,from)];
    if (prev!==next) parts[next]=[refitSide(path[next],to,path[next].edge.to)];
  }
  const intervals:Shaping['intervals']=[];
  let previous=from;
  parts[i]=[...knots,to].map((end,j)=>{
    const id=g.edges[i].id+(knots.length?'_s'+(j+1):'');
    const mm=distance(previous,end);
    const foldedMm=op==='gather'?length/4:
      (op==='dart'||op==='pleat'||op==='tuck') && (j===1||j===2)?0:mm;
    intervals.push({edge:id,mm,foldedMm});
    previous=end;
    return {id,kind:'line',to:end};
  });
  const edges=parts.flat();
  const geometry:Geometry={version:1,start:edges.at(-1)!.to,edges};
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
  for (const [k,section] of parts.entries()) if (section.length>1) {
    const id=g.edges[k].id, ids=section.map(e=>e.id);
    for (const [key,group] of aliases) aliases.set(key,group.flatMap(x=>x===id?ids:[x]));
    aliases.set(id,ids);
  }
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
    const exit=s.crossing?' Press the tuck toward the side marked Match B. Check '+s.crossing.edge+
      ' for '+fmt(s.crossing.intervals.reduce((sum,p)=>sum+p.foldedMm,0))+' after pressing.':'';
    step(label(s),text+' Check '+s.panel+' '+s.edge+' on every copy. The '+fmt(s.rawMm)+
      ' flat seam should measure '+fmt(s.finishedMm)+' after shaping.'+exit,[s.panel]);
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
      if (s.crossing) {
        const parts=s.crossing.intervals;
        const rails=parts.map(interval=>{
          const {start,end}=ranges.get(interval.edge)!;
          return {ref:rim(s.panel,copy,start,end),factor:interval.foldedMm/interval.mm};
        });
        g.dimension(title+' crossing flat',parts.reduce((sum,p)=>sum+p.mm,0),rails.map(({ref})=>({ref})));
        g.dimension(title+' crossing',parts.reduce((sum,p)=>sum+p.foldedMm,0),rails);
      }
      const marks=s.marks.map(m=>line(s.panel,copy,[m.from,m.to]));
      for (const [i,m] of marks.entries()) g.dimension(title+' guide '+(i+1),g.length(m),[{ref:m}],'exact',s.marks[i].label);
      if (s.op==='dart'||s.op==='tuck')
        g.join(title+' copy '+(copy+1),marks[0],marks.at(-1)!,title,{orientation:'same',overlay:'both'});
    }
  }
}
