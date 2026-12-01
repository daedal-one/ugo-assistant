import { describe, expect, it } from 'vitest';
import { cellNote, cells, line, lines, onPage, page, section, spot, unquote } from './address';

describe('addresses from the regia', () => {
  it('reads code ranges and lines', () => {
    expect(lines('12-30')).toEqual({ from: 12, to: 30 });
    expect(lines('7')).toEqual({ from: 7, to: 7 });
    expect(lines('§x')).toBeNull();
    expect(line('18 testo esatto')).toEqual({ n: 18, text: 'testo esatto' });
  });
  it('reads sections, quotes and zones', () => {
    expect(section('§Da aggiornare')).toBe('Da aggiornare');
    expect(section('§ Cosa cambia ')).toBe('Cosa cambia');
    expect(unquote('"dal 1° ottobre"')).toBe('dal 1° ottobre');
    expect(unquote("'Salvato alle'")).toBe("'Salvato alle'");
    expect(spot('zona 62,25,22,29')).toEqual([62, 25, 22, 29]);
    expect(spot('"zona"')).toBeNull();
  });
  it('reads pdf pages and slides', () => {
    expect(page('p.7', 'p')).toBe(7);
    expect(page('s.4', 's')).toBe(4);
    expect(page('p.1 "1. Lo spazio-tempo"', 'p')).toBe(1);
    expect(page('s.4 "Titolo"', 's')).toBe(4);
    expect(onPage('p.3 zona 1,2,3,4', 'p')).toEqual({ n: 3, what: 'zona 1,2,3,4' });
    expect(onPage('s.4 "Cancelleria"', 's')).toEqual({ n: 4, what: '"Cancelleria"' });
  });
  it('reads spreadsheet cells and ranges, on the open sheet when none is named', () => {
    expect(cells('Costi!A1:E8', 'X')).toEqual({ sheet: 'Costi', c1: 0, r1: 1, c2: 4, r2: 8, a1: 'A1:E8' });
    expect(cells('E5', 'Costi')).toEqual({ sheet: 'Costi', c1: 4, r1: 5, c2: 4, r2: 5, a1: 'E5' });
    expect(cells("'Foglio uno'!AA10", 'X')).toMatchObject({ sheet: 'Foglio uno', c1: 26, r1: 10 });
    expect(cells('e5', 'X')).toBeNull();
    expect(cellNote('Costi!E5 la voce che pesa')).toEqual({ ref: 'Costi!E5', text: 'la voce che pesa' });
    expect(cellNote("'Foglio uno'!E5 nota")).toEqual({ ref: "'Foglio uno'!E5", text: 'nota' });
  });
});
