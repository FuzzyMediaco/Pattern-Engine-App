/** A bounded numeric expression evaluator. The token vocabulary has no object
 * access, dynamic dispatch, loops, constructors, network or string values. */
type Scalar = string | number;
type Dims = { width: number; height: number; depth: number };
const unary = new Map<string, (n: number) => number>([
  ['abs', Math.abs],
  ['round', Math.round],
  ['ceil', Math.ceil],
  ['floor', Math.floor],
  ['sin', Math.sin],
  ['cos', Math.cos],
  ['sqrt', Math.sqrt],
]);
const binary = new Map<string, (a: number, b: number) => number>([
  ['min', Math.min],
  ['max', Math.max],
  ['hypot', Math.hypot],
]);

export function arithmetic(dims: Dims, sa: number, lets: Record<string, Scalar>, walk: (edge: string) => number) {
  const known = new Map<string, number>([
    ['pi', Math.PI],
    ['width', dims.width],
    ['height', dims.height],
    ['depth', dims.depth],
    ['sa', sa],
  ]);
  const resolving = new Set<string>();
  let remaining = 7000;
  const checked = (n: number) => {
    if (!Number.isFinite(n) || Math.abs(n) > 1e8)
      throw Error('A calculation overflowed. Check the units and any divisions.');
    return n;
  };
  for (const key of Object.keys(lets))
    if (known.has(key) || unary.has(key) || binary.has(key) || key === 'walk')
      throw Error('The program cannot redefine ' + key + '. Rename the local variable.');

  function value(name: string): number {
    if (known.has(name)) return checked(known.get(name)!);
    if (!Object.hasOwn(lets, name)) throw Error('Define the measurement ' + name + ' before using it.');
    if (resolving.has(name)) throw Error('Remove the circular measurement dependency at ' + name + '.');
    resolving.add(name);
    const n = calculate(lets[name]);
    resolving.delete(name);
    known.set(name, n);
    return n;
  }
  function calculate(input: Scalar): number {
    if (typeof input === 'number') return checked(input);
    const expr = input;
    if (expr.length > 100) throw Error('Simplify the measurement expression.');
    let at = 0,
      tokens = 0;
    const space = () => {
      while (expr[at] === ' ') at++;
    };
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
    function atom(depth: number): number {
      if (++tokens > 64 || depth > 12 || --remaining < 0)
        throw Error('Simplify the measurement expressions or split the program.');
      if (take('-')) return -atom(depth + 1);
      if (take('+')) return atom(depth + 1);
      if (take('(')) {
        const n = sum(depth + 1);
        expect(')');
        return n;
      }
      const number = read(/^(?:\d+(?:\.\d*)?|\.\d+)/);
      if (number) return checked(Number(number));
      const id = read(/^[A-Za-z][a-zA-Z0-9_]*/);
      if (!id) throw Error('Use only numbers, parameter names and arithmetic in measurements.');
      if (!take('(')) return value(id);
      if (id === 'walk') {
        const edge = read(/^[A-Za-z]\w*\.[A-Za-z][\w-]*(?::[A-Za-z][\w-]*)?/);
        if (!edge) throw Error('Walk an edge on an earlier piece, such as walk(face.top).');
        expect(')');
        return checked(walk(edge));
      }
      const one = unary.get(id),
        two = binary.get(id);
      if (!one && !two) throw Error('Unknown measurement function ' + id + '.');
      const a = sum(depth + 1);
      let n: number;
      if (two) {
        expect(',');
        n = two(a, sum(depth + 1));
      } else n = one!(a);
      expect(')');
      return checked(n);
    }
    function product(depth: number): number {
      let n = atom(depth);
      for (;;) {
        if (take('*')) n = checked(n * atom(depth));
        else if (take('/')) {
          const d = atom(depth);
          if (Math.abs(d) < 1e-9) throw Error('A measurement divides by zero. Check the source dimensions.');
          n = checked(n / d);
        } else return n;
      }
    }
    function sum(depth: number): number {
      let n = product(depth);
      for (;;) {
        if (take('+')) n = checked(n + product(depth));
        else if (take('-')) n = checked(n - product(depth));
        else return n;
      }
    }
    const result = sum(0);
    space();
    if (at !== expr.length) throw Error('Use a single numeric expression for each measurement.');
    return result;
  }
  return { calculate, verify: () => Object.keys(lets).forEach(value) };
}
