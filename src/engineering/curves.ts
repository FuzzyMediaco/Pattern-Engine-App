import { distance, polar, pt, type Edge, type Geometry, type Point } from '../local/developable/geometry';

export type Curve = { start: Point; edge: Edge };
const mix = (a: Point, b: Point, t: number) => pt(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t);
const vector = (a: Point, b: Point) => pt(b.x - a.x, b.y - a.y);
const cross = (u: Point, v: Point) => u.x * v.y - u.y * v.x;
export function curves(g: Geometry): Curve[] {
  return g.edges.map((edge, i) => ({ start: i ? g.edges[i - 1].to : g.start, edge }));
}

export function tangent({ start, edge: e }: Curve, t: number) {
  if (e.kind === 'line') return vector(start, e.to);
  if (e.kind === 'arc') {
    const r = distance(start, e.center) * e.radians;
    const a = Math.atan2(start.y - e.center.y, start.x - e.center.x) + t * e.radians;
    return pt(-r * Math.sin(a), r * Math.cos(a));
  }
  const degree = e.kind === 'quadratic' ? 2 : 3;
  const d = e.kind === 'quadratic'
    ? mix(vector(start, e.control), vector(e.control, e.to), t)
    : mix(mix(vector(start, e.control1), vector(e.control1, e.control2), t),
      mix(vector(e.control1, e.control2), vector(e.control2, e.to), t), t);
  return pt(degree * d.x, degree * d.y);
}

// Integrate the speed of the stored curve, independently of tessellation,
// export resolution, and the phase of the registration points.
export function curveLength(c: Curve, end = 1): number {
  if (!Number.isFinite(end) || end<0 || end>1) throw Error('Use an integration endpoint in [0,1].');
  const { start, edge } = c;
  if (edge.kind === 'line') return distance(start, edge.to) * end;
  if (edge.kind === 'arc') return distance(start, edge.center) * Math.abs(edge.radians) * end;
  const speed = (t: number) => {
    const v = tangent(c, t);
    return Math.hypot(v.x, v.y);
  };
  function integrate(a: number, b: number, u: number, v: number, w: number, depth: number): number {
    const m = (a + b) / 2;
    const l = speed((a + m) / 2), r = speed((m + b) / 2);
    const approx = (u + 4 * v + w) * (b - a) / 6;
    const refined = (u + 4 * l + 2 * v + 4 * r + w) * (b - a) / 12;
    if (Math.abs(refined - approx) < (b - a) * 1e-6) return refined + (refined - approx) / 15;
    if (depth >= 14) throw Error('Simplify the curve at ' + edge.id + ' to walk it accurately.');
    return integrate(a, m, u, l, v, depth + 1) + integrate(m, b, v, r, w, depth + 1);
  }
  return end ? integrate(0, end, speed(0), speed(end / 2), speed(end), 0) : 0;
}

export const walk = (path: Curve[]) => path.reduce((sum, c) => sum + curveLength(c), 0);

export function parameterAt(c: Curve, mm: number) {
  const full = curveLength(c);
  if (!Number.isFinite(mm) || mm < -1e-6 || mm > full + 1e-6 || !(full > 1e-6))
    throw Error('Keep the station on the measured edge ' + c.edge.id + '.');
  if (mm <= 0) return 0;
  if (mm >= full) return 1;
  if (c.edge.kind === 'line' || c.edge.kind === 'arc') return mm / full;
  let lo = 0, hi = 1;
  for (let i = 0; i < 38; ++i) {
    const m = (lo + hi) / 2;
    if (curveLength(c, m) < mm) lo = m;
    else hi = m;
  }
  return (lo + hi) / 2;
}

// de Casteljau subdivision keeps endpoint tangents, including at an
// asymmetric station. Arcs keep their center and signed sweep.
export function splitCurve(c: Curve, t: number): [Curve, Curve] {
  const { start, edge: e } = c;
  const pair = (first: Edge, second: Edge): [Curve, Curve] => [{ start, edge: first }, { start: first.to, edge: second }];
  if (!Number.isFinite(t) || t < 0 || t > 1) throw Error('Split at a parameter in [0,1].');
  switch (e.kind) {
    case 'line': return pair({ ...e, to: mix(start, e.to, t) }, e);
    case 'arc': {
      const a = Math.atan2(start.y - e.center.y, start.x - e.center.x);
      const to = polar(e.center, distance(start, e.center), a + e.radians * t);
      return pair({ ...e, to, radians: e.radians * t }, { ...e, radians: e.radians * (1 - t) });
    }
    case 'quadratic': {
      const l = mix(start, e.control, t), r = mix(e.control, e.to, t);
      return pair({ ...e, to: mix(l, r, t), control: l }, { ...e, control: r });
    }
    case 'cubic': {
      const a = mix(start, e.control1, t), b = mix(e.control1, e.control2, t), d = mix(e.control2, e.to, t);
      const l = mix(a, b, t), r = mix(b, d, t);
      return pair({ ...e, to: mix(l, r, t), control1: a, control2: l }, { ...e, control1: r, control2: d });
    }
  }
}

export function station(path: Curve[], mm: number) {
  for (const c of path) {
    const length = curveLength(c);
    if (mm <= length + 1e-6) {
      const t = parameterAt(c, mm), v = tangent(c, t);
      return { ...splitCurve(c, t)[0].edge.to, radians: Math.atan2(v.y, v.x) };
    }
    mm -= length;
  }
  throw Error('Keep the station on the measured path.');
}

export function trim(path: Curve[], from: number, to: number) {
  if (!Number.isFinite(from + to) || from < 0 || to > walk(path) + 1e-6 || to - from < 1e-5)
    throw Error('Trim an increasing interval in mm inside the measured path.');
  const result: Curve[] = [];
  let offset = 0;
  for (const c of path) {
    const n = curveLength(c);
    const a = Math.max(0, from - offset), b = Math.min(n, to - offset);
    if (b - a > 1e-6) {
      let section = b < n - 1e-6 ? splitCurve(c, parameterAt(c, b))[0] : c;
      if (a > 1e-6) section = splitCurve(section, parameterAt(section, a))[1];
      result.push(section);
    }
    offset += n;
  }
  return result;
}

export function reversePath(path: Curve[]) {
  return [...path].reverse().map(({ start, edge: e }): Curve => {
    const edge: Edge = e.kind === 'arc' ? { ...e, to: start, radians: -e.radians }
      : e.kind === 'cubic' ? { ...e, to: start, control1: e.control2, control2: e.control1 }
      : { ...e, to: start };
    return { start: e.to, edge };
  });
}

export function movePath(path: Curve[], transform: (p: Point) => Point, reflect = false) {
  return path.map(({ start, edge: e }): Curve => {
    const to = transform(e.to);
    const edge: Edge = e.kind === 'arc' ? { ...e, center: transform(e.center), to, radians: reflect ? -e.radians : e.radians }
      : e.kind === 'cubic' ? { ...e, to, control1: transform(e.control1), control2: transform(e.control2) }
      : e.kind === 'quadratic' ? { ...e, to, control: transform(e.control) }
      : { ...e, to };
    return { start: transform(start), edge };
  });
}

// Crossing a seam with another construction path is evaluated on the same
// 0.015 mm sagitta-bounded walks used for offsets. Never guess at an
// ambiguous crossing. Split one of the intervals to select the desired hit.
export function intersection(a: Point[], b: Point[]) {
  if (a.length * b.length > 100000) throw Error('Trim to smaller paths before intersecting them.');
  let hit: Point | undefined;
  for (let i = 1; i < a.length; ++i) for (let j = 1; j < b.length; ++j) {
    const p = a[i - 1], q = b[j - 1];
    const u = vector(p, a[i]), v = vector(q, b[j]), w = vector(p, q), det = cross(u, v);
    if (Math.abs(det) < 1e-10) {
      if (Math.abs(cross(u,w)) > 1e-8) continue;
      const den=u.x*u.x+u.y*u.y;
      if (den<1e-12) continue;
      const s=(w.x*u.x+w.y*u.y)/den, t=s+(v.x*u.x+v.y*u.y)/den;
      const lo=Math.max(0,Math.min(s,t)),hi=Math.min(1,Math.max(s,t));
      if (hi < lo-1e-8) continue;
      if (hi-lo>1e-8) throw Error('The named paths overlap. Choose a unique crossing.');
      const point=mix(p,a[i],lo);
      if (hit && distance(point,hit)>1e-5) throw Error('These paths cross more than once. Trim one interval.');
      hit=point;
      continue;
    }
    const t = cross(w, v) / det, s = cross(w, u) / det;
    if (Math.min(t, s) < -1e-8 || Math.max(t, s) > 1 + 1e-8) continue;
    const point = mix(p, a[i], t);
    if (hit && distance(point, hit) > 1e-5) throw Error('These paths cross more than once. Trim one interval.');
    hit = point;
  }
  if (!hit) throw Error('The named paths do not cross at a unique point.');
  return hit;
}

// Positive is outwards in the clockwise, y-down stitch frame. Lines and
// circular arcs stay exact. A general Bézier offset is not a Bézier: fit
// shorter Hermite segments with endpoint normals and test inner stations.
export function offsetCurves(input:Curve[], mm:number, closed=true) {
  const normal = (c:Curve,t:number) => {
    const v = tangent(c,t), speed = Math.hypot(v.x,v.y);
    if (speed < 1e-7) throw Error('An offset needs a regular tangent at '+c.edge.id+'.');
    return pt(v.y/speed,-v.x/speed);
  };
  const shifted = (c:Curve,t:number) => {
    const p = splitCurve(c,t)[0].edge.to, n = normal(c,t);
    return pt(p.x+mm*n.x,p.y+mm*n.y);
  };
  const result:Curve[] = [];
  const parts = new Map<string,string[]>();
  for (const c of input) {
    const {id,kind} = c.edge;
    const start=shifted(c,0), to=shifted(c,1);
    const sections:Curve[]=[];
    if (kind==='line') sections.push({start,edge:{...c.edge,to}});
    else if (kind==='arc') {
      if (distance(c.start,c.edge.center)+Math.sign(c.edge.radians)*mm<1e-5)
        throw Error('The offset collapses arc '+id+'. Reduce its magnitude.');
      sections.push({start,edge:{...c.edge,to}});
    } else {
      const handle = (t:number, dt:number) => {
        const lo=Math.max(0,t-1e-5), hi=Math.min(1,t+1e-5);
        const v=vector(shifted(c,lo),shifted(c,hi)), p=shifted(c,t);
        const d=tangent(c,t);
        if (d.x*v.x+d.y*v.y<=0) throw Error('The offset collapses at '+id+'. Reduce its magnitude.');
        return pt(p.x+v.x*dt/(hi-lo),p.y+v.y*dt/(hi-lo));
      };
      const fit = (a:number,b:number,depth:number) => {
        if (depth>7 || sections.length+result.length>=120) throw Error('Simplify the offset around '+id+'.');
        const span=b-a;
        const curve:Curve={start:shifted(c,a),edge:{id,kind:'cubic',
          control1:handle(a,span/3),control2:handle(b,-span/3),to:shifted(c,b)}};
        if ([.2,.4,.6,.8].some(t=>distance(shifted(c,a+t*span),splitCurve(curve,t)[0].edge.to)>.008)) {
          fit(a,a+span/2,depth+1);
          fit(a+span/2,b,depth+1);
        } else sections.push(curve);
      };
      fit(0,1,0);
    }
    const names=sections.map((p,i)=>(p.edge.id=sections.length===1?id:id+'_o'+(i+1)));
    parts.set(id,names);
    result.push(...sections);
  }
  for (const [i,a] of result.entries()) {
    if (!closed && i===result.length-1) break;
    const b=result[(i+1)%result.length];
    if (distance(a.edge.to,b.start)<1e-6) continue;
    const u=tangent(a,1), v=tangent(b,0), det=cross(u,v);
    if (Math.abs(det)<1e-8 || a.edge.kind!=='line' || b.edge.kind!=='line')
      throw Error('True curved corners to a common tangent before offsetting '+a.edge.id+'.');
    const t=cross(vector(a.edge.to,b.start),v)/det;
    const corner=pt(a.edge.to.x+t*u.x,a.edge.to.y+t*u.y);
    if (Math.abs(t)*Math.hypot(u.x,u.y)>8*Math.abs(mm))
      throw Error('Bevel the acute point before offsetting '+a.edge.id+'.');
    a.edge.to=b.start=corner;
  }
  const originals=new Map(input.map(c=>[c.edge.id,c]));
  for (const c of result) if (c.edge.kind==='line') {
    const v=tangent(c,0), d=tangent(originals.get(c.edge.id)!,0);
    if (d.x*v.x+d.y*v.y<=0) throw Error('The offset collapses '+c.edge.id+'. Reduce its magnitude.');
  }
  return {path:result,parts};
}
