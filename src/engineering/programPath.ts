import {relief} from './railRelief';
import { distance, pt, sampleGeometry, type Edge, type Geometry, type Point } from '../local/developable/geometry';
import { hasCrossingBoundary } from '../local/offsetBoundaries';
import type { Panel, Unit } from './programSchema';
import { curves, movePath, offsetCurves, reversePath, splitCurve, trim, walk, type Curve } from './curves';

type Scalar = string | number;
export type Evaluate = (expression:Scalar, unit?:Unit, t?:number) => number;
export type Aliases = Map<string, string[]>;
const coordinates = (n:Evaluate) => ([x,y]: [Scalar,Scalar]) => pt(n(x,'mm'), n(y,'mm'));

// The names of compound curves are retained as aliases. Each concrete edge
// is claimed exactly once, even if a later command uses a pre-split handle.
function nameParts(alias:Aliases, id:string, edges:Edge[]):Edge[] {
  if (alias.has(id) || id === 'all' || !edges.length) throw Error('Give each curve a unique name instead of ' + id + '.');
  const names = edges.map((_, i) => edges.length === 1 ? id : id + '_' + (i+1));
  alias.set(id, names);
  return edges.map((edge,i) => ({ ...edge, id:names[i] }));
}

export function namedPath(p:Panel, n:Evaluate, read:(ref:string)=>Curve[], alias:Aliases):Geometry {
  if (!p.start || !p.path || p.form !== 'path' || p.size || p.points || p.profile)
    throw Error('Give the named path ' + p.id + ' a start point and path instructions only.');
  const point = coordinates(n), start = point(p.start), edges:Edge[] = [];
  for (const step of p.path) {
    const {id} = step;
    const cursor = edges.at(-1)?.to ?? start;
    let next:Edge[];
    switch (step.op) {
      case 'line': next = [{id,kind:'line',to:point(step.to)}]; break;
      case 'quadratic': next = [{id,kind:step.op,control:point(step.control),to:point(step.to)}]; break;
      case 'cubic': next = [{id,kind:step.op,control1:point(step.control1),control2:point(step.control2),to:point(step.to)}]; break;
      case 'arc': next = [{id,kind:step.op,center:point(step.center),radians:n(step.radians,'rad'),to:point(step.to)}]; break;
      case 'polyline': next = step.points.map(to => ({id,kind:'line',to:point(to)})); break;
      case 'trace': {
        const source = read(step.edge);
        let section = trim(source, step.from === undefined ? 0 : n(step.from,'mm'),
          step.to === undefined ? walk(source) : n(step.to,'mm'));
        if (step.reverse) section = reversePath(section);
        const {x,y} = section[0].start;
        next = movePath(section, q => pt(q.x + cursor.x - x, q.y + cursor.y - y)).map(c => c.edge);
        break;
      }
      case 'parametric': {
        const sample = (t:number) => ({
          point:pt(n(step.x,'mm',t), n(step.y,'mm',t)),
          d:pt(n(step.dx,'mm',t), n(step.dy,'mm',t)),
        });
        let a = sample(0);
        if (distance(cursor,a.point) > 1e-5)
          throw Error('Join the beginning of ' + id + ' to the preceding endpoint.');
        const h = 1 / (3 * step.steps);
        next = [];
        for (let i = 1; i <= step.steps; ++i) {
          const b = sample(i / step.steps);
          const edge:Edge = {id,kind:'cubic',to:b.point,
            control1:pt(a.point.x+h*a.d.x,a.point.y+h*a.d.y),
            control2:pt(b.point.x-h*b.d.x,b.point.y-h*b.d.y)};
          // Check off-grid stations so a wave with coincident endpoints
          // cannot silently turn into a short straight seam.
          for (const t of [.211324865405187,.5,.788675134594813]) {
            const u = (i-1+t)/step.steps;
            const actual = splitCurve({start:a.point,edge},t)[0].edge.to;
            if (distance(actual,pt(n(step.x,'mm',u),n(step.y,'mm',u))) > .02)
              throw Error('Check derivatives or increase steps on ' + id + ' to resolve its curve within 0.02 mm.');
          }
          next.push(edge);
          a = b;
        }
        break;
      }
    }
    edges.push(...nameParts(alias,id,next));
    if (edges.length > 120) throw Error('Reduce the path segments on ' + p.id + '.');
  }
  if (distance(edges.at(-1)!.to,start) > 1e-5) edges.push({id:'close',kind:'line',to:start});
  return {version:1,start,edges};
}

export function transformed(g:Geometry, p:Panel, n:Evaluate, alias:Aliases,
  before?:(g:Geometry)=>void):Geometry {
  const point = coordinates(n);
  let path = curves(g);
  for (const t of p.transforms ?? []) {
    if (before && new RegExp('(?:^|[^A-Za-z0-9_])'+p.id+'[.]').test(JSON.stringify(t)))
      before({version:1,start:path[0].start,edges:path.map(c=>c.edge)});
    switch (t.op) {
      case 'scoop': {
        const group=alias.get(t.edge)??[t.edge];
        const index=path.findIndex(c=>c.edge.id===group[0]);
        if(index<0||group.length!==1)throw Error('Place the scoop on one continuous edge of '+p.id+'.');
        const c=path[index],key=c.edge.id;
        const edges=relief(c,n(t.at,'mm'),n(t.span,'mm'),n(t.depth,'mm'));
        const names=edges.map(e=>e.id);
        if(names.some(k=>alias.has(k)||path.some(c=>c.edge.id===k)))
          throw Error('Give the shaped section an unused edge name.');
        for(const [name,keys] of alias)
          alias.set(name,keys.flatMap(k=>k===key?names:k));
        alias.set(key,names);
        path.splice(index,1,...edges.map((edge,i)=>({start:i?edges[i-1].to:c.start,edge})));
        break;
      }
      case 'join': {
        const ids = t.edges.flatMap(key=>alias.get(key) ?? [key]);
        const first = path.findIndex(c=>c.edge.id===ids[0]);
        if (alias.has(t.id) || t.id==='all' || path.some(c=>c.edge.id===t.id))
          throw Error('Choose an unused interval name instead of ' + t.id + '.');
        if (first<0 || ids.some((id,i)=>path[first+i]?.edge.id!==id))
          throw Error('Join adjacent curves in boundary order on ' + p.id + '.');
        alias.set(t.id,ids);
        break;
      }
      case 'split': {
        const ids = t.edge==='all' ? path.map(c=>c.edge.id) : alias.get(t.edge) ?? [t.edge];
        const first = path.findIndex(c => c.edge.id === ids[0]);
        const source = path.slice(first, first+ids.length);
        if (first < 0 || source.length!==ids.length || source.some((c,i)=>c.edge.id !== ids[i]))
          throw Error('Split a named contiguous edge on ' + p.id + '.');
        const at = n(t.at,'mm');
        if (t.ids.includes(t.edge) || t.ids.some(id=>path.some(c=>c.edge.id===id)))
          throw Error('Choose two unused names for the split.');
        // Rewrite every containing alias by concrete edge, including
        // overlapping intervals and previously split sections.
        const old = [...alias.entries()];
        const section = (name:string, cs:Curve[]) => {
          const edges = nameParts(alias, name, cs.map(c=>c.edge));
          return cs.map((c,i) => ({...c,edge:edges[i]}));
        };
        const replacements = [...section(t.ids[0],trim(source,0,at)),...section(t.ids[1],trim(source,at,walk(source)))];
        const segments = new Map<string,string[]>();
        let offset = 0, j = 0;
        for (const c of source) {
          const end = offset + walk([c]);
          const count = at > offset+1e-6 && at < end-1e-6 ? 2 : 1;
          segments.set(c.edge.id,replacements.slice(j,j+count).map(q=>q.edge.id));
          offset = end;
          j += count;
        }
        for (const [name, group] of old)
          alias.set(name,group.flatMap(id=>segments.get(id) ?? [id]));
        for (const [name, keys] of segments) if (!alias.has(name)) alias.set(name,keys);
        if (t.edge!=='all') alias.set(t.edge,replacements.map(c=>c.edge.id));
        path.splice(first,ids.length,...replacements);
        break;
      }
      case 'rotate': {
        const center = point(t.center), angle = n(t.radians,'rad'), c = Math.cos(angle), s = Math.sin(angle);
        path = movePath(path, q => {
          const x = q.x - center.x, y = q.y - center.y;
          return pt(center.x + c*x - s*y, center.y + s*x + c*y);
        });
        break;
      }
      case 'mirror': {
        const a = point(t.a), b = point(t.b), length = distance(a,b);
        if (length < 1e-5) throw Error('Choose two different points for the mirror line.');
        const u = (b.x-a.x)/length, v = (b.y-a.y)/length;
        path = reversePath(movePath(path,q => {
          const dx = q.x-a.x, dy = q.y-a.y, d = u*dx + v*dy;
          return pt(a.x + 2*u*d - dx, a.y + 2*v*d - dy);
        },true));
        for (const [name,ids] of alias) alias.set(name,[...ids].reverse());
        break;
      }
      case 'translate': {
        const d = point(t.by);
        path = movePath(path,q => pt(q.x + d.x,q.y + d.y));
        break;
      }
      case 'offset': {
        const current = {version:1 as const,start:path[0].start,edges:path.map(c=>c.edge)};
        const {points} = sampleGeometry(current), mm=n(t.mm,'mm');
        if (points.length>1800 || hasCrossingBoundary(points))
          throw Error('Simplify the crossing outline before offsetting it.');
        if (!mm) break;
        const result=offsetCurves(path,mm);
        path=result.path;
        for (const [k,v] of alias)
          alias.set(k,v.flatMap(key=>result.parts.get(key) ?? [key]));
        for (const [id,names] of result.parts)
          if (!alias.has(id)) alias.set(id,names);
        const samples=sampleGeometry({version:1,start:path[0].start,edges:path.map(c=>c.edge)}).points;
        if (samples.length>1800 || hasCrossingBoundary(samples))
          throw Error('The offset crosses itself. Reduce its magnitude.');
        break;
      }
    }
  }
  const edges = path.map(c=>c.edge);
  for (const [name, ids] of alias) {
    if ((ids.length > 1 || ids[0]!==name) && edges.some(e => e.id === name))
      throw Error('An edge name shadows the interval ' + name + '.');
  }
  return {version:1,start:path[0].start,edges};
}
