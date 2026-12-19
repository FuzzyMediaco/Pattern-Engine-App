import type { Constraint, Drafting, ExpandedProgram, Parameter } from './programSchema';
import type { Evaluate } from './programPath';
import { reservedName } from './programArithmetic';

type Check = Drafting['checks'][number];
type Candidate = { x:number[]; rows:Check[]; residual:number[]; score:number };
const clamp = (n:number, lo:number, hi:number) => Math.min(hi,Math.max(lo,n));

/** Capture dependencies before numerical work. Namespaces distinguish a
 * scalar from a panel, even when an older program uses the same spelling. */
export function dependencyGraph(tool:ExpandedProgram) {
  const records = new Map<string,Set<string>>();
  function node(id:string, values:unknown[], panels:string[]=[], local:unknown[] = []) {
    const reads = new Set(panels.map(p=>'panel.'+p));
    function scan(value:unknown) {
      if (Array.isArray(value)) return value.forEach(scan);
      if (value && typeof value === 'object') {
        for (const [key,v] of Object.entries(value))
          if (!['op','id','ids','edges'].includes(key) && (key!=='edge' || String(v).includes('.'))) scan(v);
        return;
      }
      if (typeof value !== 'string') return;
      for (const [token] of value.matchAll(/[A-Za-z]\w*(?:\.(?:[1-9]\d?\.)?[A-Za-z][\w-]*(?::[A-Za-z][\w-]*)?)?/g)) {
        if (token.includes('.')) reads.add('panel.'+token.split('.')[0]);
        else if (!reservedName(token) && token!=='t') reads.add('value.'+token);
        else if (['width','height','depth','sa'].includes(token)) reads.add('input.'+token);
      }
    }
    // A transform may measure its input rail. It cannot read the result
    // of the same transform, the future panel or another dependent panel.
    scan(local);
    if (local.length && !panels.some(p=>'panel.'+p===id)) reads.delete(id);
    scan(values);
    records.set(id,reads);
  }
  for (const p of tool.panels) node('panel.'+p.id,[p.size,p.points,p.start,p.path],p.profile?[p.profile]:[],p.transforms);
  for (const [id,v] of Object.entries(tool.lets ?? {})) node('value.'+id,[v]);
  for (const c of tool.constraints ?? []) node('check.'+c.id,[c.actual,c.target]);
  for (const [i,j] of (tool.joins??[]).entries())
    node('join.'+i,[j.gap==='auto'?undefined:j.gap,j.opening,j.at,j.zip,j.ratio==='auto'?undefined:j.ratio,j.notches],[j.a.split('.')[0],j.b.split('.')[0]]);
  for (const [i,f] of (tool.finishes??[]).entries()) node('finish.'+i,[f.allowance],[f.edge.split('.')[0]]);
  for (const s of tool.states??[]) node('state.'+s.id,[],[s.edge.split('.')[0]]);
  for (const [i,f] of (tool.features??[]).entries())
    node('feature.'+i,Object.entries(f).filter(([k])=>k.endsWith('Mm')).map(([,v])=>v),
      f.panel?[f.panel]:tool.panels.map(p=>p.id));
  const active = new Set<string>(), sorted = new Map<string,string[]>();
  function visit(key:string) {
    if (sorted.has(key) || !records.has(key)) return;
    if (active.has(key)) throw Error('Remove the circular measurement dependency at ' + key + '.');
    active.add(key);
    const reads = [...records.get(key)!];
    reads.forEach(visit);
    active.delete(key);
    sorted.set(key,reads);
  }
  for (const key of records.keys()) visit(key);
  return [...sorted].map(([id,reads])=>({id,reads}));
}

export class ConstraintConflict extends Error {
  constructor(readonly conflicts:Check[],readonly movable:string[],readonly locked:string[]) {
    super(conflicts.map(c=>c.id + ': ' + Number(c.actual.toFixed(5)) + ' vs ' + Number(c.target.toFixed(5)) +
      ' ' + c.unit + ' (tolerance ' + c.tolerance + ')').join(', ') +
      '. ' + (movable.length ? 'Adjust bounds on ' + movable.join(', ') + ' or change the seam route.' :
        'Keep the locked values. Change the target or choose a different construction.') +
      (locked.length ? ' Locked: ' + locked.join(', ') + '.' : ''));
    this.name = 'ConstraintConflict';
  }
}

export function checks(constraints:Constraint[],n:Evaluate):Check[] {
  return constraints.map(({id,unit,tolerance,relation,actual:a,target:b})=>{
    const actual = n(a,unit), target = n(b,unit), delta = actual-target;
    const residual = relation === 'atMost' ? Math.max(0,delta) : relation === 'atLeast' ? Math.min(0,delta) : delta;
    return {id,unit,tolerance,actual,target,residual,relation:relation??'equal'};
  });
}

// Small dense, damped normal equations (maximum eight columns). Pivoting
// protects the step when two construction measurements are nearly dependent.
function solve(A:number[][], b:number[]) {
  for (let i = 0; i < b.length; ++i) {
    let pivot = i;
    for (let k = i+1; k < b.length; ++k)
      if (Math.abs(A[k][i]) > Math.abs(A[pivot][i])) pivot=k;
    [A[pivot],A[i]]=[A[i],A[pivot]];
    [b[pivot],b[i]]=[b[i],b[pivot]];
    if (Math.abs(A[i][i]) < 1e-14) return;
    const d = A[i][i];
    b[i] /= d;
    for (let j=i; j<b.length; ++j) A[i][j] /= d;
    for (let k=0; k<b.length; ++k) if (k!==i) {
      const f = A[k][i];
      b[k] -= f*b[i];
      for (let j=i; j<b.length; ++j) A[k][j] -= f*A[i][j];
    }
  }
  return b;
}
const dot = (a:number[],b:number[]) => a.reduce((sum,x,i)=>sum+x*b[i],0);
// The conditioning scale of a numerical search is independent of the
// promised precision. A zero tolerance requires an actual zero residual.
const searchScale = (c:Check) => Math.max(c.tolerance,1e-5);
export const meetsTarget = (c:Check) => Math.abs(c.residual)<=c.tolerance;
const valid = (c:Candidate) => c.rows.every(meetsTarget);
const outsideDomain=(error:unknown)=>error instanceof Error &&
  /collaps|crosses|coincident|dimensions for|clockwise|doubles back|[Cc]orner radius|divides by zero|calculation overflowed|station on the measured|outside the|margin on|offset around/.test(error.message);

export function solveConstraints(parameters:Parameter[], measure:(values:Record<string,number>)=>Check[],
  dependencies?:Map<string,string[]>) {
  for (const p of parameters)
    if (p.min>p.max || p.value<p.min || p.value>p.max) throw Error('Set ' + p.id + ' inside its declared bounds.');
  const free = parameters.filter(p=>!p.locked && p.max>p.min);
  const values = (x:number[]) => Object.fromEntries(free.map((p,i)=>[p.id,x[i]]));
  let evaluations = 0;
  const budget = 180;
  const run = (x:number[]):Candidate => {
    ++evaluations;
    const rows = measure(values(x));
    const residual = rows.map(c=>c.residual/searchScale(c));
    return {x,rows,residual,score:dot(residual,residual)};
  };
  // Bounds may include a singular endpoint (zero radius, division by an
  // unknown length, collapsed offset). Search a fixed number of interior
  // seeds, while immediately propagating malformed programs and limits.
  function seed() {
    try { return run(free.map(p=>p.value)); }
    catch (error) {
      if (!free.length || !outsideDomain(error)) throw error;
      for (const fraction of [.5,.25,.75,.125,.875,.0625,.9375,0,1]) {
        try { return run(free.map(p=>p.min+(p.max-p.min)*fraction)); }
        catch (e) { if (!outsideDomain(e)) throw e; }
      }
      throw error;
    }
  }
  let best = seed();
  if (free.length && !best.rows.length) throw Error('Give free parameters a measurable constraint.');
  function relatedParameters(rows:Check[]) {
    const reachable=new Set(rows.map(c=>'check.'+c.id));
    for (const key of reachable) for (const name of dependencies?.get(key)??[]) reachable.add(name);
    return parameters.filter(p=>!dependencies||reachable.has('value.'+p.id));
  }
  function conflict(rows:Check[]) {
    const related=relatedParameters(rows);
    return new ConstraintConflict(rows,related.filter(p=>free.includes(p)).map(p=>p.id),
      related.filter(p=>!free.includes(p)).map(p=>p.id));
  }
  // Do not nudge unrelated dimensions when a failed measurement has
  // no path to any of the free parameters in the dependency graph.
  const fixed=best.rows.filter(c=>!meetsTarget(c)&&!relatedParameters([c]).some(p=>free.includes(p)));
  if (fixed.length) throw conflict(fixed);
  function trial(x:number[]) {
    if (evaluations >= budget || !x.every(Number.isFinite)) return;
    // Trials may collapse a curve at the edge of the search box. The
    // candidate must still compile and pass independently before acceptance.
    try {
      const c = run(x);
      if (valid(c) || !valid(best) && c.score < best.score) best=c;
      return c;
    } catch (error) {
      if (outsideDomain(error)) return;
      throw error;
    }
  }
  if (!valid(best) && free.length === 1) {
    const {min,max} = free[0];
    const row = best.residual.reduce((index,r,i)=>Math.abs(r)>Math.abs(best.residual[index]) ? i : index,0);
    // First isolate a sign change, including non-monotone walks. Bisect
    // only inside an observed bracket. A failed trial never moves a lock.
    let left:Candidate|undefined;
    for (let i=0; i<=16 && !valid(best); ++i) {
      const right=trial([min+(max-min)*i/16]);
      const sign=(c:Candidate)=>Math.sign(c.rows[row].actual-c.rows[row].target);
      if (left && right && sign(left)*sign(right)<0) {
        let lo:Candidate=left, hi:Candidate=right;
        for (let k=0; k<44 && !valid(best); ++k) {
          const middle=trial([(lo.x[0]+hi.x[0])/2]);
          if (!middle || sign(middle)===0) break;
          if (sign(middle)===sign(lo)) lo=middle;
          else hi=middle;
        }
      }
      left=right;
    }
  }
  // Bounded Levenberg–Marquardt. Residuals are scaled by the requested
  // tolerances, columns by the variable ranges. Test the projected step
  // against the actual rebuilt curves, not just the linearization.
  const scales = free.map(p=>p.max-p.min);
  let damping = 1e-5;
  for (let iter=0; free.length && iter<24 && evaluations<budget && !valid(best); ++iter) {
    const base = best;
    const columns = free.map((p,i)=>{
      const delta = scales[i]*1e-5;
      for (const d of [delta,-delta]) {
        const x = [...base.x];
        x[i] = clamp(x[i]+d,p.min,p.max);
        if (x[i]===base.x[i]) continue;
        const next = trial(x);
        if (next) return next.residual.map((r,j)=>(r-base.residual[j])*scales[i]/(x[i]-base.x[i]));
      }
      return base.residual.map(()=>0);
    });
    if (valid(best)) break;
    const A = columns.map((a,i)=>columns.map((b,j)=>dot(a,b)+(i===j?damping*Math.max(1,dot(a,a)):0)));
    const step = solve(A,columns.map(c=>-dot(c,base.residual)));
    if (!step) break;
    for (const alpha of [1,.5,.25,.125]) {
      const next = trial(free.map((p,i)=>clamp(base.x[i]+alpha*step[i]*scales[i],p.min,p.max)));
      if (valid(best) || next && next.score<base.score) break;
    }
    damping = best.score<base.score ? Math.max(1e-9,damping/4) : damping*10;
    if (damping>10000 || step.every(x=>Math.abs(x)<1e-12)) break;
  }
  if (!valid(best)) throw conflict(best.rows.filter(c=>!meetsTarget(c)));
  const solved = values(best.x);
  return {evaluations,values:solved,variables:parameters.map(p=>({...p,value:solved[p.id]??p.value})),checks:best.rows};
}
