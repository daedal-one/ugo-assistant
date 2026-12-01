import { describe, expect, it } from 'vitest';
import { assignments, compile, format, type Value } from './expr';

const run = (src: string, vars: Record<string, Value> = {}) => compile(src)?.(new Map(Object.entries(vars)));

describe('scene expressions', () => {
  it('computes with the usual precedence, right-associative powers and parentheses', () => {
    expect(run('1 + 2 * 3')).toBe(7);
    expect(run('(1 + 2) * 3')).toBe(9);
    expect(run('2 ^ 3 ^ 2')).toBe(512);
    expect(run('-2 ^ 2')).toBe(-4);
    expect(run('7 % 4 - 1')).toBe(2);
  });

  it('reads the variables of the scene, compares and chooses', () => {
    expect(run('a * b', { a: 0.7, b: 2 })).toBe(1.4);
    expect(run("parola == 'gatto'", { parola: 'gatto' })).toBe(true);
    expect(run('s >= 2 && !(s > 3)', { s: 3 })).toBe(true);
    expect(run("s > 2 ? 'alto' : 'basso'", { s: 1 })).toBe('basso');
    expect(run("'pos ' + p", { p: 1 })).toBe('pos 1');
  });

  it('has only its own functions', () => {
    expect(run('round(exp(2) / (exp(2) + exp(1)), 2)')).toBe(0.73);
    expect(run('max(1, 5, 3) + min(2, 4) + abs(-1) + sqrt(9)')).toBe(11);
    expect(compile('alert(1)')).toBeNull();
    expect(compile('constructor')?.(new Map())).toBeUndefined();
    expect(compile('Math.exp(1)')).toBeNull();
  });

  it('never throws: bad syntax does not compile, an impossible value is undefined', () => {
    for (const bad of ['1 +', '(1', "'a", '1 2', 'a = 1', '', '$x']) expect(compile(bad)).toBeNull();
    expect(run('mancante + 1')).toBeUndefined();
    expect(run("'a' * 2")).toBeUndefined();
    expect(run('1 / 0')).toBeUndefined();
  });

  it('formats numbers in Italian with at most two decimals', () => {
    expect(format(0.7312)).toBe('0,73');
    expect(format(1234.5)).toBe('1234,5');
    expect(format(-0.05)).toBe('-0,05');
    expect(format(true)).toBe('sì');
  });

  it('reads one or more assignments and skips the broken ones', () => {
    const list = assignments("parola='il'; s = s + 1; rotto=(; x==1");
    expect(list.map(a => a.name)).toEqual(['parola', 's']);
    expect(list[1].expr(new Map([['s', 2]]))).toBe(3);
  });
});
