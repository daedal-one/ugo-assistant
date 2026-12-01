/* Scene expressions: numbers, quoted strings, scene variables, operators and a few functions.
   Ugo's own interpreter: no eval, no access to JavaScript objects. A malformed expression does not
   compile (null); one that cannot be computed (missing variable, text in arithmetic) gives undefined. */

export type Value = number | string | boolean;
export type Vars = ReadonlyMap<string, Value>;
export type Expr = (vars: Vars) => Value | undefined;

class Fail extends Error {}

const FUNCTIONS = new Map<string, (...args: number[]) => number>([
  ['exp', Math.exp], ['log', Math.log], ['sqrt', Math.sqrt], ['abs', Math.abs], ['min', Math.min], ['max', Math.max],
  ['round', (x, n = 0) => Math.round(x * 10 ** n) / 10 ** n],
]);

const TOKEN = /\s*(\d+(?:\.\d+)?|'[^']*'|"[^"]*"|[A-Za-z_]\w*|==|!=|<=|>=|&&|\|\||[-+*/%^<>!?:(),])/y;

function tokens(src: string) {
  const out: string[] = [];
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < src.length) {
    if (!src.slice(TOKEN.lastIndex).trim()) break;
    const m = TOKEN.exec(src);
    if (!m) throw new Fail();
    out.push(m[1]);
  }
  return out;
}

type Node = (vars: Vars) => Value;

const num = (v: Value) => { if (typeof v === 'string') throw new Fail(); return Number(v); };
const BINARY: Record<string, (a: Value, b: Value) => Value> = {
  '+': (a, b) => typeof a === 'string' || typeof b === 'string' ? format(a) + format(b) : num(a) + num(b),
  '-': (a, b) => num(a) - num(b), '*': (a, b) => num(a) * num(b), '/': (a, b) => num(a) / num(b),
  '%': (a, b) => num(a) % num(b), '^': (a, b) => num(a) ** num(b),
  '==': (a, b) => a === b, '!=': (a, b) => a !== b,
  '<': (a, b) => num(a) < num(b), '>': (a, b) => num(a) > num(b), '<=': (a, b) => num(a) <= num(b), '>=': (a, b) => num(a) >= num(b),
};
const LEVELS = [['||'], ['&&'], ['==', '!='], ['<', '>', '<=', '>='], ['+', '-'], ['*', '/', '%']];

function parse(list: string[]): Node {
  let at = 0;
  const peek = () => list[at], take = (t?: string) => { if (t !== undefined && list[at] !== t) throw new Fail(); return list[at++]; };

  const ternary = (): Node => {
    const test = level(0);
    if (peek() !== '?') return test;
    take('?'); const yes = ternary(); take(':'); const no = ternary();
    return v => test(v) ? yes(v) : no(v);
  };
  const level = (k: number): Node => {
    if (k === LEVELS.length) return unary();
    let left = level(k + 1);
    while (LEVELS[k].includes(peek())) {
      const op = take(), a = left, b = level(k + 1);
      left = op === '&&' ? v => a(v) && b(v) : op === '||' ? v => a(v) || b(v) : v => BINARY[op](a(v), b(v));
    }
    return left;
  };
  const unary = (): Node => {
    if (peek() === '-') { take(); const x = unary(); return v => -num(x(v)); }
    if (peek() === '!') { take(); const x = unary(); return v => !x(v); }
    const base = primary();
    if (peek() !== '^') return base;
    take(); const exponent = unary();
    return v => BINARY['^'](base(v), exponent(v));
  };
  const primary = (): Node => {
    const t = take();
    if (t === undefined) throw new Fail();
    if (t === '(') { const x = ternary(); take(')'); return x; }
    if (/^\d/.test(t)) { const n = Number(t); return () => n; }
    if (/^['"]/.test(t)) { const s = t.slice(1, -1); return () => s; }
    if (!/^[A-Za-z_]/.test(t)) throw new Fail();
    if (t === 'true' || t === 'false') { const b = t === 'true'; return () => b; }
    if (peek() !== '(') return v => { if (!v.has(t)) throw new Fail(); return v.get(t)!; };
    const fn = FUNCTIONS.get(t);
    if (!fn) throw new Fail();
    take('(');
    const args: Node[] = [];
    if (peek() !== ')') do args.push(ternary()); while (peek() === ',' && take(','));
    take(')');
    return v => fn(...args.map(a => num(a(v))));
  };

  const root = ternary();
  if (at !== list.length) throw new Fail();
  return root;
}

export function compile(src: string): Expr | null {
  let root: Node;
  try { root = parse(tokens(src)); } catch { return null; }
  return vars => {
    try {
      const v = root(vars);
      return typeof v === 'number' && !Number.isFinite(v) ? undefined : v;
    } catch { return undefined; }
  };
}

// How a value reads: Italian number format, at most two decimals and no thousands separator.
const NUMBER = new Intl.NumberFormat('it-IT', { maximumFractionDigits: 2, useGrouping: false });
export const format = (v: Value) => typeof v === 'number' ? NUMBER.format(v) : typeof v === 'boolean' ? (v ? 'sì' : 'no') : v;

// An assignment «name=expression»; several assignments are separated by semicolons.
export function assignments(src: string): { name: string; expr: Expr }[] {
  return src.split(';').flatMap(part => {
    const m = part.match(/^\s*([A-Za-z_]\w*)\s*=(?!=)\s*(.+?)\s*$/), expr = m && compile(m[2]);
    return m && expr ? [{ name: m[1], expr }] : [];
  });
}
