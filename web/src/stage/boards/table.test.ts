// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Desk } from '../viewers';
import { definition } from '../blocks';
import { replayFrom } from '../../core/replay';
import { boardView } from '.';
import { readTable } from './table';

const src = JSON.stringify([
  ['Token', 'ID', 'v1', 'v2', 'v3'],
  ['il', 17, 0, -0.1, 0.8],
  ['gatto', 42, 0.7, 0.4, -0.3],
]);

beforeAll(() => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  // jsdom does not measure SVG lines: for notes they have no points.
  Object.assign(SVGElement.prototype, { getTotalLength: () => 0 });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ font: '', measureText: (text: string) => ({ width: text.length * 8 }) } as unknown as CanvasRenderingContext2D);
});
afterEach(() => { document.body.replaceChildren(); });

function setup(source = src) {
  const paper = document.createElement('div');
  const desk: Desk = { paper, bring: vi.fn(), target: vi.fn(), side: vi.fn(), where: vi.fn(), drift: vi.fn(), glide: vi.fn() };
  const view = boardView({ id: 'vettori', lang: 'tabella', title: 'Due token', src: source, reveal: 'progressive' }, desk, () => undefined);
  paper.append(view.el);
  document.body.append(paper);
  return { view, desk, box: view.el, rows: [...view.el.querySelectorAll('tbody tr')] };
}

describe('table board', () => {
  it('shows the exact reported formula without needing an animation command', () => {
    const { desk } = setup();
    const board = definition('latex id=punteggio', '\\text{Input inventato: } [2,1]\\qquad\\text{Pesi: } [3,-1]\n2 \\times 3 + 1 \\times (-1) = 5')!;
    const view = boardView(board, desk, () => undefined);
    expect(view.el.querySelectorAll('.step.on')).toHaveLength(2);
    expect(view.el.querySelectorAll('.katex')).toHaveLength(2);
  });

  it('keeps progressive reveal explicit and preserves it in paragraph replay', () => {
    const raw = '```latex id=f reveal=progressive\nx=1\ny=2\n```\n[[board f]][[step f 1]] Prima.\n\n[[step f 2]] Seconda.';
    const { desk } = setup();
    const view = boardView(definition('latex id=f reveal=progressive', 'x=1\ny=2')!, desk, () => undefined);
    expect(view.el.querySelectorAll('.step.on')).toHaveLength(0);
    view.cue!('step', '1');
    expect(view.el.querySelectorAll('.step.on')).toHaveLength(1);
    expect(replayFrom(raw, raw.indexOf('[[step f 2]]')).text).toContain('reveal=progressive');
  });

  it('draws the documented points syntax and categorical bar labels instead of silently discarding data', () => {
    const { desk } = setup();
    const line = boardView(definition('grafico id=loss', 'tipo: linea\nassi: p, loss\npunti 0.1,2.30\npunti 0.9,0.11')!, desk, () => undefined);
    expect(line.el.querySelectorAll('.pt')).toHaveLength(2);
    expect(line.el.querySelector('.trend')!.getAttribute('d')).not.toContain('NaN');
    const bars = boardView(definition('grafico id=scores', 'tipo: barre\nassi: candidato, punteggio\npunti il,0\npunti gatto,0\npunti dorme,2')!, desk, () => undefined);
    expect(bars.el.querySelectorAll('.bar')).toHaveLength(3);
    expect(bars.el.textContent).toContain('dorme');
    expect(bars.el.querySelector('[data-part="dorme"] rect')!.getAttribute('height')).not.toBe('0');
    expect(() => boardView(definition('grafico id=bad', 'tipo: linea\ncoordinate inventate')!, desk, () => undefined)).toThrow('Grafico:');
  });

  it('embeds mini-tables in one diagram with arrows and targets their cells', () => {
    const { desk } = setup();
    const table = definition('tabella id=vettori', src)!;
    const flow = definition('mermaid id=percorso reveal=progressive', 'flowchart LR\na[tabella:vettori] --> b[Proiezione]')!;
    const view = boardView(flow, desk, id => id === 'vettori' ? table : undefined);
    expect(view.el.querySelector('foreignObject table')).not.toBeNull();
    expect(view.el.querySelectorAll('.edge')).toHaveLength(1);
    expect(view.el.querySelectorAll('.node.on')).toHaveLength(0);
    view.cue!('show', 'a');
    view.cue!('focus', 'a C3:E3');
    view.cue!('mark', 'a.C3:E3');   // the older form, percorso.a.C3:E3, without the board name
    expect(view.el.querySelector('.node')!.classList.contains('on')).toBe(true);
    expect(view.el.querySelectorAll('.mini-table .in')).toHaveLength(3);
    expect(view.el.querySelectorAll('.mini-table .marked')).toHaveLength(3);
    view.cue!('note', 'a C3 tre componenti', true);
    expect(view.el.querySelector('.note')!.textContent).toBe('tre componenti');
  });

  it('preserves values and uses semantic headers, rendering cell contents as text', () => {
    const { box } = setup('[ ["Token", "Valore"], ["<img src=x onerror=alert(1)>", 0] ]');
    expect(box.querySelector('table')!.getAttribute('aria-label')).toBe('Due token');
    expect(box.querySelectorAll('thead th[scope="col"]')).toHaveLength(2);
    expect(box.querySelector('tbody th[scope="row"]')!.textContent).toContain('<img');
    expect(box.querySelector('img')).toBeNull();
    expect(box.querySelector('td')!.textContent).toBe('0');
    expect(readTable(src).rows[0]).toEqual(['il', 17, 0, -0.1, 0.8]);
  });

  it.each(['[]', '[["A"]]', '[[1],[2]]', '[["A","B"],[1]]', '[["A"],[{}]]', '[[""],[1]]'])('rejects a malformed table instead of changing its data: %s', source => {
    expect(() => readTable(source)).toThrow();
  });

  it('reveals data rows through step and sheet row numbers through show', () => {
    const { view, box, rows } = setup();
    expect(box.querySelector('thead tr')!.classList.contains('on')).toBe(true);
    expect(rows.map(row => row.classList.contains('on'))).toEqual([false, false]);
    view.cue!('step', '1');
    expect(rows.map(row => row.classList.contains('on'))).toEqual([true, false]);
    view.cue!('show', '3');
    expect(rows[1].classList.contains('on')).toBe(true);
    expect(rows[1].classList.contains('now')).toBe(true);
  });

  it('focuses and marks cell ranges, revealing their rows even without a preceding step', () => {
    const { view, desk, box, rows } = setup();
    view.cue!('focus', 'C3:E3');
    expect(rows[1].classList.contains('on')).toBe(true);
    expect(box.classList.contains('focusing')).toBe(true);
    expect([...box.querySelectorAll('.in')].map(cell => cell.textContent)).toEqual(['0.7', '0.4', '-0.3']);
    expect(desk.where).toHaveBeenLastCalledWith('C3:E3');
    expect(desk.target).toHaveBeenCalled();
    view.cue!('mark', 'C3:D3');
    expect([...box.querySelectorAll('.marked')].map(cell => cell.textContent)).toEqual(['0.7', '0.4']);
    view.cue!('focus', '2');
    expect(box.querySelectorAll('.in')).toHaveLength(5);
    expect(rows[0].classList.contains('on')).toBe(true);
  });

  it('restores progressive rows, focus, marks and notes as a static reference', () => {
    const { view, desk, box, rows } = setup();
    for (const [verb, arg] of [['step', '2'], ['focus', 'A3:E3'], ['mark', 'C3:E3'], ['note', 'C3 tre coordinate']]) view.cue!(verb, arg, true);
    expect(rows.every(row => row.classList.contains('on'))).toBe(true);
    expect(box.querySelectorAll('.in')).toHaveLength(5);
    expect(box.querySelectorAll('.marked')).toHaveLength(3);
    expect(box.querySelector('.note.pinned')!.textContent).toBe('tre coordinate');
    expect(box.classList.contains('still')).toBe(true);
    expect(desk.bring).not.toHaveBeenCalled();
    view.leave!();
  });
});
