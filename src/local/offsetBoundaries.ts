import type { Point2D } from '../types/pattern';

const epsilon = 1e-7;
const cross = (a: Point2D, b: Point2D) => a.x * b.y - a.y * b.x;
const minus = (a: Point2D, b: Point2D) => ({ x: a.x - b.x, y: a.y - b.y });
const along = (a: Point2D, d: Point2D, t: number) => ({ x: a.x + d.x * t, y: a.y + d.y * t });
const dot = (a: Point2D, b: Point2D) => a.x * b.x + a.y * b.y;

// A slit can end in a seam on the very same straight run. In that case
// the two raw widths meet at a step perpendicular to the stitch line.
// A reversal or a merely shallow corner is not a continuation.
export function straightStation(points:Point2D[],i:number){
  const n=points.length,p=points[i%n],a=minus(p,points[(i+n-1)%n]),b=minus(points[(i+1)%n],p);
  return dot(a,b)>0&&Math.abs(cross(a,b))<=epsilon*Math.hypot(a.x,a.y)*Math.hypot(b.x,b.y);
}

function lineIntersection(a: Point2D, u: Point2D, b: Point2D, v: Point2D) {
  const det = cross(u, v);
  return Math.abs(det) < epsilon ? undefined : along(a, u, cross(minus(b, a), v) / det);
}

function signedArea(points: Point2D[]) {
  return points.reduce((sum, p, i) => sum + cross(p, points[(i + 1) % points.length]), 0) / 2;
}

export function hasCrossingBoundary(points: Point2D[]) {
  // Sweep actual edge boxes from left to right. Long native curves may contain
  // thousands of samples, most of which cannot touch the current edge.
  const edges = points
    .map((a, i) => {
      const b = points[(i + 1) % points.length];
      return {
        a,
        b,
        i,
        x0: Math.min(a.x, b.x),
        x1: Math.max(a.x, b.x),
        y0: Math.min(a.y, b.y),
        y1: Math.max(a.y, b.y),
      };
    })
    .sort((a, b) => a.x0 - b.x0);
  for (let i = 0; i < edges.length; i++) {
    const edge = edges[i],
      { a, b } = edge,
      ab = minus(b, a);
    for (let j = i + 1; j < edges.length; j++) {
      const other = edges[j];
      if (other.x0 > edge.x1 + epsilon) break;
      const diff = Math.abs(edge.i - other.i);
      if (
        diff === 1 ||
        diff === points.length - 1 ||
        edge.y1 < other.y0 - epsilon ||
        other.y1 < edge.y0 - epsilon
      )
        continue;
      const c = other.a,
        d = other.b;
      const cd = minus(d, c);
      const s = cross(ab, minus(c, a)),
        t = cross(ab, minus(d, a));
      const u = cross(cd, minus(a, c)),
        v = cross(cd, minus(b, c));
      if (
        ((s <= epsilon && t >= -epsilon) || (t <= epsilon && s >= -epsilon)) &&
        ((u <= epsilon && v >= -epsilon) || (v <= epsilon && u >= -epsilon))
      )
        return true;
    }
  }
  return false;
}

type Corner = { incoming: Point2D; outgoing: Point2D; between?: Point2D[] };

/** Reflect the actual offset side up to the turn depth. A single reflected
 * endpoint tangent only fits when the whole turn fits on one straight span.
 * Use the unmodified corners so one turn cannot become another's side. */
function trueTurn(
  corners: Corner[],
  i: number,
  step: 1 | -1,
  outward: Point2D,
  depth: number,
  hems: ReadonlySet<number>,
): Corner {
  const n = corners.length, corner = corners[i];
  const pivot = step === 1 ? corner.outgoing : corner.incoming;
  const height = (q: Point2D) => dot(minus(pivot, q), outward);
  const between: Point2D[] = [];
  let previous = pivot, h = 0;
  for (let m = 1; m < n; m++) {
    const j = (i + step * m + n) % n;
    const { incoming, outgoing } = corners[j];
    const points = step === 1 ? [incoming, outgoing] : [outgoing, incoming];
    for (const q of points) {
      const y = height(q);
      if (Math.hypot(q.x - previous.x, q.y - previous.y) < epsilon) continue;
      if (y <= h + epsilon)
        throw Error('The side turns back inside the hem allowance. Reduce the turn depth.');
      if (y >= depth - epsilon) {
        const hit = along(previous, minus(q, previous), (depth - h) / (y - h));
        const tip = along(hit, outward, 2 * depth);
        return step === 1
          ? { incoming: tip, between: between.reverse(), outgoing: pivot }
          : { incoming: pivot, between, outgoing: tip };
      }
      between.push(along(q, outward, 2 * y));
      previous = q;
      h = y;
    }
    if (hems.has(step === 1 ? j : (j + n - 1) % n)) break;
  }
  throw Error('Shorten the turn-up to stay clear of the next hem.');
}

// miter reach = stock / cos(turn / 2). Keep the recess open, even
// where this demands a larger reach than a convex bevel would permit.
const maxMiter=8;
const maxTurn=2*Math.acos(1/maxMiter);

// A concave curve can have several consecutive tessellation chords shorter
// than their two offset mitres. Their *offset* intersections reverse locally.
// Trim back to the intersection of the two surviving tangent rails, never
// modify the paper stitch curve or pinch a full-width seam into less stock.
// Genuine cuts, width steps and folds are never deleted. For a sharp
// recess, the two offset arms must still intersect on separate, finite
// rails. A second sharp corner would signal a slot instead of one return.
function trueSampledOffset(
  points:Point2D[],width:number,direction:Point2D[],offset:Point2D[],corners:Corner[],area:number,
):Point2D[]|undefined{
  const n=points.length;
  if(n<5||n>1800||width<.1)return;
  if(corners.some(c=>c.between?.length||dot(minus(c.incoming,c.outgoing),minus(c.incoming,c.outgoing))>epsilon))return;
  const keep=points.map((_,i)=>i),cut=corners.map(c=>c.outgoing);
  const turn=(i:number)=>dot(direction[(i+n-1)%n],direction[i]);
  const returns=new Set<Point2D>();
  let trims=0;
  for(;;){
    const k=cut.findIndex((p,i)=>dot(minus(cut[(i+1)%cut.length],p),direction[keep[i]])<epsilon);
    if(k<0)break;
    if(++trims>300||cut.length<=3)return;
    const left=keep[(k+cut.length-1)%cut.length],right=keep[(k+1)%cut.length];
    // Tangents can intersect well beyond a short chord on either
    // side of a V or a tight fillet. Walk the entire original run on
    // each trim. Limit its signed turn and reject two opposing walls,
    // a second designed corner, a widening pocket or a full curl.
    let run=0,sharp=0,inward=0,outward=0;
    for(let i=(left+1)%n;;i=(i+1)%n){
      const angle=Math.atan2(cross(direction[(i+n-1)%n],direction[i])*Math.sign(area),turn(i));
      if(angle>0)outward+=angle;
      else inward-=angle;
      if(turn(i)<.965)sharp++;
      if(i===right)break;
      run+=Math.hypot(points[(i+1)%n].x-points[i].x,points[(i+1)%n].y-points[i].y);
    }
    const meet=lineIntersection(offset[left],direction[left],offset[right],direction[right]);
    if(!meet)return;
    const reach=Math.hypot(meet.x-points[keep[k]].x,meet.y-points[keep[k]].y);
    const short=!sharp&&dot(direction[left],direction[right])>=.15&&run<=1.7*width&&reach<=1.35*width;
    if(!short){
      if(sharp>1||inward<=outward||outward>8*Math.PI/180||inward>maxTurn||
         run>2*maxMiter*width||reach>maxMiter*width)return;
      // Both surviving cut rails must lead towards the outside of
      // the recess. Never intersect their backward extensions.
      const end=along(offset[left],minus(points[(left+1)%n],points[left]),1);
      if(dot(minus(meet,end),direction[left])>epsilon||
         dot(minus(meet,offset[right]),direction[right])<-epsilon)return;
    }
    if(!short||returns.has(cut[k])||returns.has(cut[(k+1)%cut.length]))returns.add(meet);
    cut[(k+1)%cut.length]=meet;
    cut.splice(k,1);
    keep.splice(k,1);
  }
  // Check the remaining ends once all intermediate chords are gone.
  // A cut that bridges the mouth of a slot can look simple yet remove
  // the opening. Both rails must reach this turn before either ends.
  for(let i=0;i<cut.length;i++)if(returns.has(cut[i])){
    const l=keep[(i+cut.length-1)%cut.length],r=keep[i];
    const end=along(offset[r],minus(points[(r+1)%n],points[r]),1);
    if(dot(minus(cut[i],offset[l]),direction[l])<-epsilon||
       dot(minus(cut[i],end),direction[r])>epsilon)return;
  }
  const result=cut.map(p=>({x:+p.x.toFixed(4),y:+p.y.toFixed(4)}));
  if(!trims||hasCrossingBoundary(result)||signedArea(result)/area<=1)return;
  // Verify both ways at delivered precision, including interior minima
  // between segments. A valid simple outline with no crossings encloses
  // the stitch loop if (and only if) one stitch station lies inside it.
  const threshold=width-.0002;
  function near(p:Point2D,a:Point2D,b:Point2D) {
    const ab=minus(b,a),pa=minus(p,a),d=dot(ab,ab);
    if(d<1e-12)return true;
    const delta=minus(p,along(a,ab,Math.min(1,Math.max(0,dot(pa,ab)/d))));
    return dot(delta,delta)<threshold*threshold;
  }
  let inside=false;
  for(let i=0;i<result.length;i++){
    const a=result[i],b=result[(i+1)%result.length],s=points[0];
    if((a.y>s.y)!==(b.y>s.y)&&s.x<a.x+(s.y-a.y)*(b.x-a.x)/(b.y-a.y))inside=!inside;
    const l=Math.min(a.x,b.x)-width,r=Math.max(a.x,b.x)+width;
    const t=Math.min(a.y,b.y)-width,z=Math.max(a.y,b.y)+width;
    const ab=minus(b,a);
    if(!Number.isFinite(ab.x+ab.y)||dot(ab,ab)<1e-12)return;
    for(let j=0;j<n;j++){
      const c=points[j],d=points[(j+1)%n];
      if(Math.max(c.x,d.x)<l||Math.min(c.x,d.x)>r||Math.max(c.y,d.y)<t||Math.min(c.y,d.y)>z)continue;
      const cd=minus(d,c);
      if((cross(ab,minus(c,a))*cross(ab,minus(d,a))<0&&cross(cd,minus(a,c))*cross(cd,minus(b,c))<0)||
        near(a,c,d)||near(b,c,d)||near(c,a,b)||near(d,a,b))return;
    }
  }
  return inside?result:undefined;
}

// The intersection of two tangent lines at a real corner may lie several
// short *sampling chords* past the end of one or both curves. Intersect
// the two actual parallel runs instead. Keep each seam station intact.
// A change of width is allowed only at the corner itself where a raw
// bound edge meets the varying run. Hems and neighboring corners are inert.
function trueCurveJunctions(points:Point2D[],widths:number[],direction:Point2D[],offset:Point2D[],corners:Corner[],area:number,hems:ReadonlySet<number>) {
  const n=points.length;
  if(n<5||n>8192)return;
  const at=(i:number)=>(i+n)%n;
  const reversed=(i:number)=>dot(minus(corners[at(i+1)].incoming,corners[i].outgoing),direction[i]) < -epsilon;
  if(!corners.some((_,i)=>reversed(i)))return;
  const simple=(i:number)=>!corners[i].between&&corners[i].incoming.x===corners[i].outgoing.x&&corners[i].incoming.y===corners[i].outgoing.y;
  const protectedCorners=new Set<number>();
  let attempts=0;
  for(let i=0;i<n;i++) {
    const prev=at(i-1),u=direction[prev],v=direction[i];
    if(!(reversed(prev)||reversed(i))||!simple(i)||hems.has(i)||hems.has(prev))continue;
    const w=widths[i],b=widths[prev],allowance=Math.max(w,b);
    const outside=cross(u,v)*Math.sign(area)>0;
    // A straight arm split into named subedges must cut exactly like its
    // unsplit equivalent. Even on a panel with a separate hem, discard
    // collinear *cut* stations strictly inside one recessed miter.
    const straightOnly=n<12||dot(u,v)<-.67;
    if(allowance<1||dot(u,v)>.87||(straightOnly&&outside)||++attempts>64)continue;
    // A convex zero-width edge can require an extension to the new
    // partner. A concave pair needs stock on both sides for clipping.
    if(outside?((w===0)===(b===0)):(w!==b))continue;
    const enoughStock=(x:Point2D)=>{
      for(let j=0;j<n;j++){
        const p=points[j],q=points[at(j+1)];
        const len=dot(minus(q,p),direction[j]);
        const foot=along(p,direction[j],Math.max(0,Math.min(len,dot(minus(x,p),direction[j]))));
        if(Math.hypot(foot.x-x.x,foot.y-x.y)<Math.min(widths[j],allowance)-.0001)return false;
      }
      return true;
    };
    if(straightOnly){
      const x=corners[i].incoming;
      if(Math.hypot(x.x-points[i].x,x.y-points[i].y)>maxMiter*allowance)continue;
      const walk=(step:-1|1)=>{
        let j=step===1?i:prev;
        for(let m=0;m<Math.min(n,512);m++,j=at(j+step)){
          const t=step===1?at(j+1):j;
          const end=step===1?corners[t].incoming:corners[t].outgoing;
          const axis=step===1?v:u;
          if(Math.abs(cross(minus(points[t],points[i]),axis))>epsilon)break;
          if(dot(minus(end,x),axis)*step>epsilon){
            if(dot(minus(points[t],x),axis)*step>=-epsilon)return j;
            break;
          }
          if(hems.has(at(j+step))||protectedCorners.has(t)||corners[t].between||
             widths[at(j+step)]!==allowance||!straightStation(points,t))break;
        }
      };
      const l=walk(-1),r=walk(1);
      if(l!==undefined&&r!==undefined&&l!==r&&enoughStock(x)){
        for(let j=at(l+1);j!==at(r+1);j=at(j+1)){
          corners[j]={incoming:x,outgoing:x};
          protectedCorners.add(j);
        }
      }
      continue;
    }
    const run=(step:-1|1,start:number)=>{
      const result=[start];
      if(!widths[start])return result;
      for(let m=1;m<=Math.min(30,Math.floor(n/3));m++){
        const j=at(start+step*m),t=step===1?j:at(j+1);
        if(hems.has(j)||protectedCorners.has(t)||!simple(t)||widths[j]!==widths[start]||
           dot(direction[j],direction[at(j-step)])<.985||dot(direction[start],direction[j])<.90||
           Math.hypot(points[t].x-points[i].x,points[t].y-points[i].y)>2.5*allowance)break;
        result.push(j);
      }
      return result;
    };
    const a=run(-1,prev),c=run(1,i);
    outer:for(const l of a)for(const r of c){
      if(l===prev&&r===i)continue;
      const x=lineIntersection(offset[l],direction[l],offset[r],direction[r]);
      if(!x||Math.hypot(x.x-points[i].x,x.y-points[i].y)>2.75*allowance)continue;
      // The proposed corner must lie within both surviving finite rails.
      const left=corners[l].outgoing,right=corners[at(r+1)].incoming;
      if(dot(minus(x,left),direction[l])<epsilon||dot(minus(right,x),direction[r])<epsilon)continue;
      if(l!==prev&&dot(minus(corners[at(l+1)].incoming,x),direction[l])<-epsilon)continue;
      if(r!==i&&dot(minus(x,corners[r].outgoing),direction[r])<-epsilon)continue;
      if(!outside&&((l===prev&&dot(minus(x,offset[l]),direction[l])>dot(minus(points[i],points[l]),direction[l])+epsilon)||
                   (r===i&&dot(minus(x,offset[r]),direction[r])<-epsilon)))continue;
      if(outside&&(w===0?dot(minus(x,points[i]),v)>epsilon:dot(minus(x,points[i]),u)<-epsilon))continue;
      // Check clearance of the new miter against all nearby stations, even
      // the chords that disappear from the *cut* walk. A slot cannot close.
      if(!enoughStock(x))continue;
      for(let j=at(l+1);j!==at(r+1);j=at(j+1)){
        corners[j]={incoming:x,outgoing:x};
        protectedCorners.add(j);
      }
      break outer;
    }
  }
}

/** Develop cut edges from stitch segments. Along a turn-up, the side edge of the hem
 * reflects across its fold so its width matches the garment when pressed up. */
export function offsetBoundaries(
  points: Point2D[],
  edgeAllowances: number[],
  mirroredHemEdges: ReadonlySet<number> = new Set(),
): Point2D[] {
  const n = points.length;
  if (
    n < 3 ||
    n !== edgeAllowances.length ||
    points.some((p) => !Number.isFinite(p.x) || !Number.isFinite(p.y)) ||
    edgeAllowances.some((a) => !Number.isFinite(a) || a < 0)
  )
    throw new Error('Define a finite, nonnegative allowance for every boundary segment.');
  const area = signedArea(points);
  if (Math.abs(area) < epsilon || hasCrossingBoundary(points))
    throw new Error('The stitching outline crosses itself or encloses no area.');
  const direction = points.map((p, i) => {
    const v = minus(points[(i + 1) % n], p),
      length = Math.hypot(v.x, v.y);
    if (length <= epsilon) throw new Error('Remove repeated corners from the stitching outline.');
    return { x: v.x / length, y: v.y / length };
  });
  const normal = direction.map((u) => (area > 0 ? { x: u.y, y: -u.x } : { x: -u.y, y: u.x }));
  const offset = points.map((p, i) => along(p, normal[i], edgeAllowances[i]));

  const turns: {i: number; hem: number; side: number; step: 1 | -1}[] = [];
  const rawCorners = points.map((p, i): Corner => {
    const prev = (i + n - 1) % n;
    const first = along(p, normal[prev], edgeAllowances[prev]),
      second = offset[i];
    const previousHem = edgeAllowances[prev] > 0 && mirroredHemEdges.has(prev);
    const nextHem = edgeAllowances[i] > 0 && mirroredHemEdges.has(i);
    if (previousHem !== nextHem) {
      const hem = previousHem ? prev : i,
        side = previousHem ? i : prev;
      const u = direction[hem],
        v = direction[side];
      const pivot = lineIntersection(p, u, offset[side], v);
      if(!pivot&&straightStation(points,i)){
        if(edgeAllowances[side]<3||edgeAllowances[hem]<5)
          throw Error('Keep material for reinforcement on both sides of a straight hem stop.');
        return {incoming:first,outgoing:second};
      }
      if (!pivot) throw new Error('A turned hem needs a distinct side seam at its end.');
      turns.push({ i, hem, side, step: previousHem ? 1 : -1 });
      return { incoming: pivot, outgoing: pivot };
    }
    const meet = lineIntersection(first, direction[prev], second, direction[i]);
    if (!meet) {
      if (dot(direction[prev], direction[i]) < 0)
        throw new Error('The outline doubles back at a corner.');
      return { incoming: first, outgoing: second };
    }
    // Bevel a long outward spike at an acute point. A concave intersection must
    // stay on its adjacent offset edges, where it can be checked for collapse.
    const convex = cross(direction[prev], direction[i]) * Math.sign(area) > 0;
    if (
      convex &&
      Math.hypot(meet.x - p.x, meet.y - p.y) >
        4 * Math.max(edgeAllowances[i], edgeAllowances[prev], epsilon)
    ) {
      return { incoming: first, outgoing: second };
    }
    return { incoming: meet, outgoing: meet };
  });

  // A curved offset can meet the fold several samples past the side's
  // endpoint. Clip only a monotone run of the same allowance outside the
  // fold. Otherwise a tangent extension could reverse a short cut segment.
  for (const { i, side, hem, step } of turns) {
    const height = (q: Point2D) => dot(minus(points[i], q), normal[hem]);
    let p = along(points[i], normal[side], edgeAllowances[side]);
    if (height(p) >= -epsilon) continue;
    const clipped = [i];
    for (let m = 1; m < n; m++) {
      const j = (i + step * m + n) % n;
      const { incoming, outgoing } = rawCorners[j];
      const q = step === 1 ? incoming : outgoing;
      const y = height(q), h = height(p);
      if (y <= h + epsilon)
        throw Error('A cutting edge collapses where the side meets the turn-up.');
      if (y >= 0) {
        const pivot = along(p, minus(q, p), -h / (y - h));
        for (const index of clipped) rawCorners[index] = { incoming: pivot, outgoing: pivot };
        break;
      }
      const beyond = step === 1 ? j : (j + n - 1) % n;
      if (mirroredHemEdges.has(beyond) || edgeAllowances[beyond] !== edgeAllowances[side] ||
          Math.hypot(incoming.x - outgoing.x, incoming.y - outgoing.y) > epsilon ||
          height(points[j]) >= edgeAllowances[hem])
        throw Error('Keep changes in the side allowance clear of the turn-up.');
      clipped.push(j);
      p = q;
    }
  }
  const corners = [...rawCorners];
  for (const { i, step, hem } of turns)
    corners[i] = trueTurn(rawCorners, i, step, normal[hem], edgeAllowances[hem], mirroredHemEdges);
  trueCurveJunctions(points,edgeAllowances,direction,offset,corners,area,mirroredHemEdges);
  const cut: Point2D[] = [];
  function append(point: Point2D) {
    const last = cut.at(-1);
    if (!last || Math.hypot(last.x - point.x, last.y - point.y) > epsilon) cut.push(point);
  }
  for (let i = 0; i < n; i++) {
    const corner = corners[i],
      next = corners[(i + 1) % n];
    if (dot(minus(next.incoming, corner.outgoing), direction[i]) < -epsilon) {
      if(!mirroredHemEdges.size&&edgeAllowances.every(a=>a===edgeAllowances[0])){
        const trued=trueSampledOffset(points,edgeAllowances[0],direction,offset,corners,area);
        if(trued)return trued;
        // A rounded intersection can lie a few microns short of full
        // stock at an inflection. Add 5 microns of cutting stock and
        // recheck clearance against the unaltered nominal width.
        const extra=.005;
        const extended=offset.map((p,j)=>along(p,normal[j],extra));
        const hits=extended.map((p,j)=>{
          const k=(j+n-1)%n;
          return lineIntersection(extended[k],direction[k],p,direction[j])??
            (dot(direction[k],direction[j])>0?p:undefined);
        });
        if(corners.every(c=>Math.hypot(c.incoming.x-c.outgoing.x,c.incoming.y-c.outgoing.y)<epsilon)&&hits.every(x=>!!x)){
          const retry=trueSampledOffset(points,edgeAllowances[0],direction,extended,
              hits.map(p=>({incoming:p!,outgoing:p!})),area);
          if(retry)return retry;
        }
      }
      throw new Error(
        'A cutting edge collapses at this allowance. Reduce the allowance or widen the curve.',
      );
    }
    append(corner.incoming);
    corner.between?.forEach(append);
    append(corner.outgoing);
  }
  // A clipped span may wrap through the starting vertex.
  if (cut.length > 1 && cut[0] === cut.at(-1)) cut.pop();
  if (
    cut.some((p) => !Number.isFinite(p.x) || !Number.isFinite(p.y)) ||
    signedArea(cut) * area <= 0 ||
    hasCrossingBoundary(cut)
  )
    throw new Error(
      'The cutting outline overlaps itself. Reduce the allowance or widen the curve.',
    );
  return cut.map((p) => ({ x: Number(p.x.toFixed(4)), y: Number(p.y.toFixed(4)) }));
}
