import type { Unit } from './programSchema';

/** A bounded numeric expression evaluator. No dynamic dispatch, member
 * access, loops, constructors, network or string values. Literal numbers
 * inherit an expected unit. Named parameters carry their declared units. */
type Scalar = string | number;
type Dims = { width: number; height: number; depth: number };
type Options = {
  units?: Map<string, Unit>;
  position?: (edge: string, distance: number) => {x:number; y:number; radians:number};
  crossing?: (a: string, b: string) => {x:number; y:number};
  folded?: (edge: string) => number;
  spend?: (units:number) => void;
  typed?: boolean;
};
type Quantity = { n: number; length?: number; angle?: number };
const unary = new Map<string, (n: number) => number>([
  ['abs', Math.abs], ['round', Math.round], ['ceil', Math.ceil], ['floor', Math.floor],
  ['sin', Math.sin], ['cos', Math.cos], ['sqrt', Math.sqrt],
]);
const binary = new Map<string, (a: number, b: number) => number>([
  ['min', Math.min], ['max', Math.max], ['hypot', Math.hypot], ['atan2', Math.atan2],
]);
const extensions = ['xAt','yAt','angleAt','crossX','crossY','folded'];
export const reservedName = (name:string) => ['width','height','depth','pi','sa','walk',...extensions].includes(name)
  || unary.has(name) || binary.has(name);
const quantity = (n:number, unit?:Unit):Quantity => unit
  ? {n, length: Number(unit==='mm'), angle:Number(unit==='rad')} : {n};

export function arithmetic(dims: Dims, sa: number, lets: Record<string, Scalar>,
  walk: (edge: string) => number, options: Options = {}) {
  const known = new Map<string, Quantity>([
    ['pi', quantity(Math.PI)], ['width', quantity(dims.width,'mm')],
    ['height', quantity(dims.height,'mm')], ['depth', quantity(dims.depth,'mm')], ['sa', quantity(sa,'mm')],
  ]);
  const resolving = new Set<string>();
  let remaining = 18000;
  let parameter: number | undefined;
  const checked = (n: number) => {
    if (!Number.isFinite(n) || Math.abs(n) > 1e8)
      throw Error('A calculation overflowed. Check the units and any divisions.');
    return n;
  };
  for (const key of Object.keys(lets))
    if (reservedName(key))
      throw Error('The program cannot redefine ' + key + '. Rename the local variable.');

  function compatible(a:Quantity, b:Quantity, expected?:Unit) {
    if (options.typed && a.length !== undefined && b.length !== undefined &&
      (a.length !== b.length || a.angle !== b.angle))
      throw Error('Incompatible measurement units' + (expected ? '. Expected ' + expected : '') + '.');
    return a.length !== undefined ? a : b;
  }
  function requireUnit(q:Quantity, unit:Unit) {
    // A sweep in radians is the dimensionless ratio of a walked arc
    // to its radius. It is valid only in angle slots. A pure distance,
    // a squared length or an angle used as a cut length still fails.
    if(unit==='rad'&&q.length===0&&q.angle===0)return quantity(q.n,'rad');
    compatible(q, quantity(0, unit), unit);
    return quantity(q.n, unit);
  }
  function value(name: string): Quantity {
    if (name === 't' && parameter !== undefined) return quantity(parameter);
    if (known.has(name)) return known.get(name)!;
    if (!Object.hasOwn(lets, name)) throw Error('Define the measurement ' + name + ' before using it.');
    if (resolving.has(name)) throw Error('Remove the circular measurement dependency at ' + name + '.');
    if (resolving.size >= 48) throw Error('Simplify the measurement dependencies.');
    // A parameter belongs only to its path expression, never to a cached let.
    const prior = parameter;
    parameter = undefined;
    resolving.add(name);
    try {
      const q = evaluate(lets[name]), unit = options.units?.get(name);
      const result = unit ? requireUnit(q,unit) : q;
      known.set(name, result);
      return result;
    } finally {
      resolving.delete(name);
      parameter = prior;
    }
  }
  function evaluate(input: Scalar): Quantity {
    if (typeof input === 'number') return quantity(checked(input));
    const expr = input;
    if (expr.length > 180) throw Error('Simplify the measurement expression.');
    let at = 0, tokens = 0;
    const space = () => { while (expr[at] === ' ') at++; };
    function take(s: string) {
      space();
      if (!expr.startsWith(s, at)) return false;
      at += s.length;
      return true;
    }
    function read(re: RegExp) {
      space();
      const part = re.exec(expr.slice(at))?.[0];
      if (part) at += part.length;
      return part;
    }
    const expect = (c: string) => {
      if (!take(c)) throw Error('Expected ' + c + ' in a measurement expression.');
    };
    const edge = () => {
      const ref = read(/^[A-Za-z]\w*\.(?:[1-9]\d?\.)?[A-Za-z][\w-]*(?::[A-Za-z][\w-]*)?/);
      if (!ref) throw Error('Walk an edge on an earlier piece, such as walk(face.top).');
      return ref;
    };
    function atom(depth: number): Quantity {
      if (++tokens > 64 || depth > 12 || --remaining < 0)
        throw Error('Simplify the measurement expressions or split the program.');
      if (take('-')) {
        const a = atom(depth + 1);
        return {...a, n: -a.n};
      }
      if (take('+')) return atom(depth + 1);
      if (take('(')) {
        const n = sum(depth + 1);
        expect(')');
        return n;
      }
      const number = read(/^(?:\d+(?:\.\d*)?|\.\d+)/);
      if (number) return quantity(checked(Number(number)));
      const id = read(/^[A-Za-z][a-zA-Z0-9_]*/);
      if (!id) throw Error('Use only numbers, parameter names and arithmetic in measurements.');
      if (!take('(')) return value(id);
      if (id === 'walk' || id === 'folded' && options.folded) {
        const ref = edge();
        expect(')');
        return quantity(checked(id==='walk' ? walk(ref) : options.folded!(ref)), 'mm');
      }
      if ((id === 'xAt' || id === 'yAt' || id === 'angleAt') && options.position) {
        const ref = edge();
        expect(',');
        const d = requireUnit(sum(depth + 1),'mm');
        expect(')');
        const point = options.position(ref, d.n);
        return id === 'angleAt' ? quantity(checked(point.radians),'rad')
          : quantity(checked(id === 'xAt' ? point.x : point.y),'mm');
      }
      if ((id === 'crossX' || id === 'crossY') && options.crossing) {
        const a = edge();
        expect(',');
        const b = edge();
        expect(')');
        const point = options.crossing(a,b);
        return quantity(checked(id === 'crossX' ? point.x : point.y),'mm');
      }
      // Handle these only in function position so older designs with a
      // variable of the same name keep their original meaning.
      if(id==='mm'||id==='cm'||id==='inches'){
        // A unit annotation qualifies a scalar, never converts an already
        // measured edge or an angle. In particular inches(walk(...)) is an
        // accidental second conversion, even in untyped compatibility mode.
        const arg=sum(depth+1);
        expect(')');
        if(arg.length!==undefined&&(arg.length!==0||arg.angle!==0))
          throw Error('Apply '+id+'() only to a number. Walked edges and overall dimensions are already in mm.');
        return quantity(checked(arg.n*(id==='inches'?25.4:id==='cm'?10:1)),'mm');
      }
      if(id==='arcLength'||id==='sweep'){
        const first=requireUnit(sum(depth+1),'mm').n;
        expect(',');
        const second=requireUnit(sum(depth+1),id==='sweep'?'mm':'rad').n;
        expect(')');
        if((id==='sweep'?second:first)<=0)throw Error('Use a positive arc radius.');
        return id==='sweep'?quantity(checked(first/second),'rad'):quantity(checked(first*second),'mm');
      }
      if(id==='asin'||id==='acos'||id==='radians'||id==='tan'){
        const arg=requireUnit(sum(depth+1),id==='tan'?'rad':'ratio').n;
        expect(')');
        if((id==='asin'||id==='acos')&&Math.abs(arg)>1)throw Error('The chord exceeds the available diameter.');
        if(id==='tan')return quantity(checked(Math.tan(arg)),'ratio');
        return quantity(checked(id==='asin'?Math.asin(arg):id==='acos'?Math.acos(arg):arg*Math.PI/180),'rad');
      }
      const one = unary.get(id), two = binary.get(id);
      if (!one && !two) throw Error('Unknown measurement function ' + id + '.');
      const a = sum(depth + 1);
      let result: Quantity;
      if (two) {
        expect(',');
        const b = sum(depth + 1), u = compatible(a,b);
        const n = checked(two(a.n,b.n));
        result = id === 'atan2' ? quantity(n,'rad') : {...u,n};
      } else {
        const n = checked(one!(a.n));
        if (id === 'sin' || id === 'cos') {
          if (a.length) requireUnit(a,'rad');
          result = quantity(n);
        } else if (id === 'sqrt' && a.length !== undefined)
          result = {n,length:a.length/2,angle:a.angle!/2};
        else result = {...a,n};
      }
      expect(')');
      return result;
    }
    function product(depth: number): Quantity {
      let a = atom(depth);
      for (;;) {
        const op = take('*') ? 1 : take('/') ? -1 : 0;
        if (!op) return a;
        const b = atom(depth);
        if (op < 0 && Math.abs(b.n) < 1e-9)
          throw Error('A measurement divides by zero. Check the source dimensions.');
        const n = checked(op > 0 ? a.n * b.n : a.n / b.n);
        a = a.length === undefined && b.length === undefined ? {n} : {
          n, length: (a.length ?? 0) + op * (b.length ?? 0), angle: (a.angle ?? 0) + op * (b.angle ?? 0),
        };
      }
    }
    function sum(depth: number): Quantity {
      let a = product(depth);
      for (;;) {
        const op = take('+') ? 1 : take('-') ? -1 : 0;
        if (!op) return a;
        const b = product(depth);
        a = {...compatible(a,b), n:checked(a.n + op * b.n)};
      }
    }
    const result = sum(0);
    options.spend?.(tokens);
    space();
    if (at !== expr.length) throw Error('Use a single numeric expression for each measurement.');
    return result;
  }
  function calculate(expression:Scalar, unit?:Unit, t?:number) {
    parameter = t;
    try {
      const q = evaluate(expression);
      return (unit ? requireUnit(q,unit) : q).n;
    } catch(error){
      if(error instanceof Error&&error.message.startsWith('Incompatible measurement units')){
        throw Error(error.message+' At '+String(expression).slice(0,100)+'. Qualify a fixed distance with mm(n), cm(n) or inches(n). Use sweep(run,radius) for an angle.');
      }
      throw error;
    } finally { parameter = undefined; }
  }
  return { calculate, verify: () => Object.keys(lets).forEach(value) };
}
