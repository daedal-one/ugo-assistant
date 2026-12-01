// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Desk } from '../viewers';
import { definition, type Board } from '../blocks';
import { boardView } from '.';

/* What shows at first, and how the rest is revealed: the direction rules, type by type. */

const SOURCES = {
  latex: 'a = \\htmlClass{peso}{w} x\nb = 2',
  mermaid: 'flowchart LR\na[Token] -->|ID| b[Vettore]\nb --> c[Input]',
  timeline: '1969 | Luna\n1989 | Muro\n2007 | Telefono',
  spazio: 'assi: x, y\no: 0,0\nv: 2,1\nfreccia o -> v',
  grafico: 'tipo: linea\nassi: epoca, loss\n1,2.1',
  tabella: JSON.stringify([['Token', 'ID', 'v1'], ['il', 1, 0.2], ['gatto', 2, 0.7]]),
};
type Lang = keyof typeof SOURCES;
const vettori = definition('tabella id=vettori title="Vettori"', SOURCES.tabella)!;

beforeAll(() => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ font: '', measureText: (text: string) => ({ width: text.length * 8 }) } as unknown as CanvasRenderingContext2D);
  // jsdom does not measure SVG: notes on nodes and points attach to an arbitrary box.
  Object.assign(SVGElement.prototype, { getBBox: () => ({ x: 0, y: 0, width: 10, height: 10 }), getScreenCTM: () => ({}), getTotalLength: () => 0 });
  if (!('DOMPoint' in globalThis)) vi.stubGlobal('DOMPoint', class { constructor(readonly x = 0, readonly y = 0) {} matrixTransform() { return this; } });
});
afterEach(() => { document.body.replaceChildren(); });

function draw(board: Board) {
  const paper = document.createElement('div');
  const desk: Desk = { paper, bring: vi.fn(), target: vi.fn(), side: vi.fn(), where: vi.fn(), drift: vi.fn(), glide: vi.fn() };
  const view = boardView(board, desk, id => id === 'vettori' ? vettori : undefined);
  paper.append(view.el);
  document.body.append(paper);
  const on = (selector: string) => [...view.el.querySelectorAll<HTMLElement>(selector)].filter(e => e.classList.contains('on')).map(e => e.dataset.part);
  return { view, box: view.el, desk, on };
}
const board = (lang: Lang, progressive = true, src = SOURCES[lang]) => draw(definition(`${lang} id=x${progressive ? ' reveal=progressive' : ''}`, src)!);

describe('what is visible at the start', () => {
  it.each(Object.keys(SOURCES) as Lang[])('a %s board appears whole by default', lang => {
    const { box } = board(lang, false);
    expect(box.querySelectorAll('.step:not(.on), .node:not(.on), .edge:not(.on), .pt:not(.on), .ev:not(.on), tbody tr:not(.on)')).toHaveLength(0);
    expect(box.querySelectorAll('.on').length).toBeGreaterThan(0);
  });

  it('with reveal=progressive a board starts empty: only table headers and declared chart points are there', () => {
    expect(board('latex').on('.step')).toEqual([]);
    expect(board('mermaid').on('.node, .edge')).toEqual([]);
    expect(board('timeline').on('.ev')).toEqual([]);
    expect(board('spazio').on('.pt, .edge')).toEqual([]);
    expect(board('tabella').on('tr')).toEqual(['1']);
    expect(board('grafico').on('.pt')).toEqual(['1']);
  });

  it('the whole timeline draws its line to the end', () => {
    expect(board('timeline', false).box.querySelector<HTMLElement>('.tl')!.style.getPropertyValue('--grow')).toBe('1');
  });
});

describe('revealing while speaking', () => {
  it('step shows latex passages and table data rows up to N', () => {
    const latex = board('latex'), table = board('tabella');
    latex.view.cue!('step', '1');
    table.view.cue!('step', '2');
    expect(latex.on('.step')).toEqual(['1']);
    expect(table.on('tbody tr')).toEqual(['2', '3']);
  });

  it('show uncovers nodes, years and points; an edge appears by itself once both ends are visible', () => {
    const flow = board('mermaid');
    flow.view.cue!('show', 'a');
    expect(flow.on('.node, .edge')).toEqual(['a']);
    flow.view.cue!('show', 'b');
    expect(flow.on('.edge')).toEqual(['a>b']);
    flow.view.cue!('show', 'b>c');   // an arrow can also be asked for on its own
    expect(flow.on('.edge')).toEqual(['a>b', 'b>c']);

    const space = board('spazio');
    space.view.cue!('show', 'o');
    expect(space.on('.edge')).toEqual([]);
    space.view.cue!('show', 'v');
    expect(space.on('.pt, .edge')).toEqual(['o>v', 'o', 'v']);

    const time = board('timeline');
    time.view.cue!('show', '1989');
    expect(time.on('.ev')).toEqual(['1989']);
    expect(time.box.querySelector('.ev.now')!.getAttribute('data-part')).toBe('1989');
    expect(time.box.querySelector<HTMLElement>('.tl')!.style.getPropertyValue('--grow')).toBe('0.5');
  });

  it('add appends a point to the chart, which keeps the declared ones', () => {
    const { view, box } = board('grafico');
    view.cue!('add', '5,0.9');
    expect([...box.querySelectorAll<HTMLElement>('.pt')].map(p => p.dataset.part)).toEqual(['1', '5']);
  });

  it('focus on a chart point keeps it in focus: the chart is not redrawn under the gesture', () => {
    const { view, box } = board('grafico');
    view.cue!('add', '5,0.9');
    const drawn = box.querySelector('svg.chart');
    view.cue!('focus', '1');
    view.cue!('mark', '1');
    expect(box.querySelector('svg.chart')).toBe(drawn);
    expect([...box.querySelectorAll<HTMLElement>('.pt.now')].map(p => p.dataset.part)).toEqual(['1']);
    expect(box.querySelector('.pt[data-part="1"]')!.classList.contains('marked')).toBe(true);
  });

  it.each([
    ['latex', 'mark', 'peso', '.step', ['1']],
    ['latex', 'focus', '2', '.step', ['2']],
    ['latex', 'note', 'peso il peso', '.step', ['1']],
    ['mermaid', 'mark', 'b', '.node', ['b']],
    ['mermaid', 'focus', 'c', '.node', ['c']],
    ['mermaid', 'note', 'a si parte da qui', '.node', ['a']],
    ['timeline', 'mark', '1969', '.ev', ['1969']],
    ['timeline', 'focus', '2007', '.ev', ['2007']],
    ['timeline', 'note', '1989 il muro cade', '.ev', ['1989']],
    ['spazio', 'mark', 'v', '.pt', ['v']],
    ['spazio', 'focus', 'o', '.pt', ['o']],
    ['spazio', 'note', 'v il vettore', '.pt', ['v']],
    ['tabella', 'mark', 'C3', 'tbody tr', ['3']],
    ['tabella', 'focus', 'A2:C2', 'tbody tr', ['2']],
    ['tabella', 'note', 'B3 il suo ID', 'tbody tr', ['3']],
  ] as const)('%s: %s on a hidden part reveals it (%s)', (lang, verb, address, parts, shown) => {
    const { view, on, box } = board(lang);
    view.cue!(verb, address);
    expect(on(parts)).toEqual(shown);
    if (verb === 'mark') expect(box.querySelectorAll('.marked').length).toBeGreaterThan(0);
    if (verb === 'note') expect(box.querySelector('.note.pinned')!.textContent).toBe(address.split(' ').slice(1).join(' '));
  });

  it('a focus on a part that is not a table cell puts it in ice and follows it', () => {
    const { view, box, desk } = board('mermaid');
    view.cue!('focus', 'b');
    expect(box.querySelector('.node.now')!.getAttribute('data-part')).toBe('b');
    expect(desk.where).toHaveBeenLastCalledWith('Vettore');
    expect(desk.bring).toHaveBeenCalled();
  });
});

describe('which notes stay in front', () => {
  const front = (box: HTMLElement) => [...box.querySelectorAll<HTMLElement>('.note.pinned:not(.aside)')].map(n => n.dataset.for).sort();

  it('in a schema: the newest note and the notes on the parts in focus; the others step back', () => {
    const { view, box } = board('mermaid', true, 'flowchart LR\nx[gatto] --> q[Q]\nx --> k[K]\nx --> v[V]');
    view.cue!('note', 'q somma pesata');
    expect(front(box)).toEqual(['q']);
    view.cue!('note', 'k altri pesi');
    expect(front(box)).toEqual(['k']);
    view.cue!('focus', 'x>q');
    expect(front(box)).toEqual(['k', 'q']);
    view.cue!('focus', '');
    expect(front(box)).toEqual(['k']);
  });

  it('in a table: the notes on the cells in focus', () => {
    const { view, box } = board('tabella');
    view.cue!('note', 'B2 primo');
    view.cue!('note', 'B3 secondo');
    view.cue!('focus', 'A2:C2');
    expect(front(box)).toEqual(['B2', 'B3']);
    view.cue!('focus', 'A3:C3');
    expect(front(box)).toEqual(['B3']);
  });
});

describe('a mini-table inside a schema', () => {
  const schema = () => board('mermaid', true, 'flowchart LR\na[tabella:vettori] -->|ID| b[Output]');

  it('takes the node, then the cells, then the note text', () => {
    const { view, box, on } = schema();
    view.cue!('note', 'a B3 vettore di gatto');
    expect(on('.node')).toEqual(['a']);
    const note = box.querySelector<HTMLElement>('.note.pinned')!;
    expect(note.textContent).toBe('vettore di gatto');
    expect(note.dataset.for).toBe('a B3');
  });

  it('focuses and marks the cells of the node, with spaces or with the dot of the previous form', () => {
    const { view, box } = schema();
    view.cue!('focus', 'a B3:C3');
    expect([...box.querySelectorAll('.mini-table .in')].map(c => c.textContent)).toEqual(['2', '0.7']);
    view.cue!('mark', 'a.B3:C3');
    expect([...box.querySelectorAll('.mini-table .marked')].map(c => c.textContent)).toEqual(['2', '0.7']);
    view.cue!('show', 'b');
    expect(box.querySelector('.edge')!.classList.contains('on')).toBe(true);
  });
});

describe('zoom to the pane', () => {
  // jsdom does not measure: the pane has the size given by the test.
  const sized = (w: number, h: number) => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(w);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(h);
  };
  const zoom = (svg: SVGSVGElement) => parseFloat(svg.style.width) / +svg.getAttribute('width')!;
  afterEach(() => { vi.restoreAllMocks(); });

  it('a small schema and a small space grow, up to twice their size, and stay so while parts appear', () => {
    sized(4000, 4000);
    for (const lang of ['mermaid', 'spazio'] as const) {
      const { view, box } = board(lang);
      const svg = box.querySelector('svg')!;
      expect(zoom(svg)).toBeCloseTo(2, 1);
      view.cue!('show', lang === 'mermaid' ? 'b' : 'v');
      expect(zoom(svg)).toBeCloseTo(2, 1);
    }
  });

  it('a schema larger than the pane shrinks to fit, never below half', () => {
    sized(200, 4000);
    const { box } = board('mermaid'), svg = box.querySelector('svg')!;
    const W = +svg.getAttribute('width')!;
    expect(zoom(svg)).toBeCloseTo(Math.max(.5, Math.min(2, (200 - 40) / W)), 2);
    sized(10, 10);
    expect(zoom(board('mermaid').box.querySelector('svg')!)).toBeCloseTo(.5, 2);
  });

  it('a vertical schema fills the pane like the others: its notes find their own room', () => {
    sized(400, 4000);
    const { box } = board('mermaid', true, 'flowchart TD\na[Spazio-tempo] -->|massa lo curva| b[Buco nero]'), svg = box.querySelector('svg')!;
    expect(box.dataset.dir).toBe('TD');
    expect(zoom(svg)).toBeCloseTo(Math.min(2, (400 - 40) / +svg.getAttribute('width')!), 2);
  });

  it('a pane not measured yet leaves the natural size', () => {
    sized(0, 0);
    expect(board('mermaid').box.querySelector('svg')!.style.width).toBe('');
  });
});

describe('a chart while its pane changes size', () => {
  afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

  it('scales the drawn chart while the pane moves and redraws once when it settles', () => {
    vi.useFakeTimers();
    const width = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1000);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(700);
    const { view, box } = board('grafico');
    view.cue!('add', '5,0.9');
    vi.runAllTimers();
    const drawn = box.querySelector<SVGSVGElement>('svg.chart')!;
    for (const w of [900, 800, 700]) { width.mockReturnValue(w); view.cue!('note', '1 qui'); }
    expect(box.querySelector('svg.chart')).toBe(drawn);
    expect(drawn.style.width).toBe('660px');
    vi.advanceTimersByTime(250);
    const settled = box.querySelector<SVGSVGElement>('svg.chart')!;
    expect(settled).not.toBe(drawn);
    expect(settled.getAttribute('width')).toBe('660');
  });
});

describe('a chart never grows taller than its pane while it scales', () => {
  afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

  // Taller than the sheet would bring up scrollbars, which narrow the sheet and trigger a new measure: a loop.
  it('keeps the scaled height within the pane when only the width grows', () => {
    vi.useFakeTimers();
    const width = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1000);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(700);
    const { view, box } = board('grafico');
    const drawn = box.querySelector<SVGSVGElement>('svg.chart')!;
    expect([drawn.getAttribute('width'), drawn.getAttribute('height')]).toEqual(['960', '660']);
    width.mockReturnValue(1100);
    view.cue!('note', '1 qui');
    expect(drawn.style.width).toBe('960px');
  });
});
