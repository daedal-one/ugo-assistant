// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { replayFrom } from '../../../core/replay';
import { store } from '../../../core/store';
import { Transcript, type Message } from '../../../core/transcript';
import { BOARD, definition } from '../../blocks';
import { Director } from '../../director';
import type { View } from '../../cues';
import { tokenize } from '../../cues';
import type { Desk, Viewer } from '../../viewers';
import { boardView } from '..';
import { readFlow } from './parse';

/* Schemas with containers: the grammar, what appears and when, focus on containers and arrows,
   the state chips and replay restore, the ELK layout. */

const MAP = `flowchart LR
utente((Utente))
subgraph backend[Backend]
  api[API]
  subgraph lavori[Lavori]
    worker[Worker]
    coda[(Coda)]
  end
end
subgraph dati[Dati]
  cache[Cache]
  db[(Database)]
end
utente --> backend
api --> cache
cache --> db
api --> coda
coda --> worker`;

let reduced = true;
beforeAll(() => {
  vi.stubGlobal('matchMedia', () => ({ matches: reduced }));
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.stubGlobal('requestAnimationFrame', () => 0);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ font: '', measureText: (text: string) => ({ width: text.length * 8 }) } as unknown as CanvasRenderingContext2D);
  Object.assign(SVGElement.prototype, { getBBox: () => ({ x: 0, y: 0, width: 10, height: 10 }), getScreenCTM: () => ({}), getTotalLength: () => 0 });
  if (!('DOMPoint' in globalThis)) vi.stubGlobal('DOMPoint', class { constructor(readonly x = 0, readonly y = 0) {} matrixTransform() { return this; } });
});
beforeEach(() => { reduced = true; });
afterEach(() => { store.reset(); document.body.replaceChildren(); document.body.className = ''; });

const desk = (): Desk => {
  const paper = Object.assign(document.createElement('div'), { scrollTo: vi.fn() });
  document.body.append(paper);
  return { paper, bring: vi.fn(), target: vi.fn(), side: vi.fn(), where: vi.fn(), drift: vi.fn(), glide: vi.fn() };
};
async function map(src = MAP, progressive = true) {
  const view = boardView(definition(`mermaid id=m${progressive ? ' reveal=progressive' : ''}`, src)!, desk(), () => undefined);
  document.body.lastElementChild!.append(view.el);
  await view.ready;
  const box = view.el, svg = box.querySelector<SVGSVGElement>('svg')!;
  const on = () => [...box.querySelectorAll<HTMLElement>('.on')].map(e => e.dataset.part).sort();
  const having = (cls: string) => [...box.querySelectorAll<HTMLElement>(`.${cls}`)].map(e => e.dataset.part).sort();
  return { view, box, svg, on, having, cue: (verb: string, address: string) => view.cue!(verb, address) };
}

describe('the schema grammar', () => {
  it('reads containers nested two levels, with their parents, and the shapes', () => {
    const flow = readFlow(MAP);
    expect(flow.groups).toEqual([
      { id: 'backend', text: 'Backend', parent: null },
      { id: 'lavori', text: 'Lavori', parent: 'backend' },
      { id: 'dati', text: 'Dati', parent: null },
    ]);
    expect(flow.nodes.map(n => [n.id, n.text, n.shape, n.parent])).toEqual([
      ['utente', 'Utente', 'circle', null], ['api', 'API', 'box', 'backend'], ['worker', 'Worker', 'box', 'lavori'],
      ['coda', 'Coda', 'db', 'lavori'], ['cache', 'Cache', 'box', 'dati'], ['db', 'Database', 'db', 'dati'],
    ]);
    expect(readFlow('flowchart TD\nd{Scelta?}\nr(Arrotondato)\n%% nota\nstyle d fill:#fff\nd -->|sì| r').nodes.map(n => [n.id, n.text, n.shape])).toEqual([['d', 'Scelta?', 'diamond'], ['r', 'Arrotondato', 'box']]);
  });

  it('lets an edge start or end at a container, even one declared later', () => {
    const flow = readFlow('flowchart LR\nx[X] --> g\ng --> y[Y]\nsubgraph g[Gruppo]\nz[Z]\nend');
    expect(flow.edges.map(e => `${e.a}>${e.b}`)).toEqual(['x>g', 'g>y']);
    expect(flow.nodes.map(n => n.id)).toEqual(['x', 'y', 'z']);
  });

  it('folds a third level into the container around it: its nodes go there, and its id names that container', () => {
    const flow = readFlow('flowchart LR\nsubgraph a[A]\nsubgraph b[B]\nsubgraph c[C]\nx[X]\nend\ny[Y]\nend\nend\nw[W] --> c');
    expect(flow.groups.map(g => g.id)).toEqual(['a', 'b']);
    expect(flow.nodes.map(n => [n.id, n.parent])).toEqual([['x', 'b'], ['y', 'b'], ['w', null]]);
    expect(flow.edges).toEqual([{ a: 'w', b: 'b', text: '' }]);
    expect(flow.alias.get('c')).toBe('b');
  });

  it('keeps mini-tables inside containers, with their cells', async () => {
    const vettori = definition('tabella id=vettori title="Vettori"', JSON.stringify([['Token', 'ID'], ['il', 1], ['gatto', 2]]))!;
    const view = boardView(definition('mermaid id=m reveal=progressive', 'flowchart LR\nsubgraph g[Dentro]\nt[tabella:vettori]\nend\nt --> o[Fuori]')!, desk(), id => id === 'vettori' ? vettori : undefined);
    await view.ready;
    view.cue!('focus', 't B3');
    expect([...view.el.querySelectorAll('.mini-table .in')].map(c => c.textContent)).toEqual(['2']);
    expect([...view.el.querySelectorAll<HTMLElement>('.on')].filter(e => e.dataset.part && !e.closest('table')).map(e => e.dataset.part)).toEqual(['g', 't']);
  });
});

describe('what a progressive map shows', () => {
  it('a container appears empty; a node brings its containers; an edge appears once both ends are there, a container counting as one', async () => {
    const m = await map();
    m.cue('show', 'dati');
    expect(m.on()).toEqual(['dati']);
    m.cue('show', 'worker');
    expect(m.on()).toEqual(['backend', 'dati', 'lavori', 'worker']);
    m.cue('show', 'utente');
    expect(m.on()).toContain('utente>backend');
    m.cue('show', 'coda');
    expect(m.on()).toContain('coda>worker');
    expect(m.on()).not.toContain('api>coda');
  });

  it('focus, mark and note on a hidden part reveal it with its containers; mark and note work on containers', async () => {
    const m = await map();
    m.cue('focus', 'coda');
    expect(m.on()).toEqual(['backend', 'coda', 'lavori']);
    m.cue('mark', 'dati');
    expect(m.having('marked')).toEqual(['dati']);
    m.cue('note', 'dati dove ricorda');
    expect(m.box.querySelector<HTMLElement>('.note.pinned')!.dataset.for).toBe('dati');
    const fresh = await map();
    fresh.cue('note', 'cache la memoria veloce');
    expect(fresh.on()).toEqual(['cache', 'dati']);
  });

  it('a folded third level answers to its own id', async () => {
    const m = await map('flowchart LR\nsubgraph a[A]\nsubgraph b[B]\nsubgraph c[C]\nx[X]\nend\nend\nend');
    m.cue('show', 'c');
    expect(m.on()).toEqual(['a', 'b']);
  });

  it('a whole map shows frames, nodes and edges at once', async () => {
    const m = await map(MAP, false);
    expect(m.box.querySelectorAll('.group:not(.on), .node:not(.on), .edge:not(.on)')).toHaveLength(0);
  });
});

describe('attention on a map', () => {
  it('a container goes ice and everything outside it dims', async () => {
    const m = await map(MAP, false);
    m.cue('focus', 'backend');
    expect(m.svg.classList.contains('focusing')).toBe(true);
    expect(m.having('focus')).toEqual(['backend']);
    expect(m.having('in')).toEqual(['api', 'api>coda', 'backend', 'coda', 'coda>worker', 'lavori', 'worker']);
  });

  it('a child dims its siblings and keeps its containers', async () => {
    const m = await map(MAP, false);
    m.cue('focus', 'worker');
    expect(m.having('lit')).toEqual(['worker']);
    expect(m.having('in')).toEqual(['backend', 'lavori', 'worker']);
  });

  it('an edge lights both ends, also against the declared direction and with a container as an end', async () => {
    const m = await map();
    m.cue('focus', 'db>cache');
    expect(m.having('in')).toEqual(['cache', 'cache>db', 'dati', 'db']);
    expect(m.having('lit')).toEqual(['cache', 'db']);
    expect(m.svg.dataset.focus).toBe('db>cache');
    expect(m.on()).toEqual(['cache', 'cache>db', 'dati', 'db']);
    m.cue('focus', 'utente>backend');
    expect(m.having('lit')).toEqual(['utente']);
    expect(m.having('focus')).toEqual(['backend']);
    expect(m.having('in')).toEqual(['backend', 'utente', 'utente>backend']);
  });

  it('[[focus NOME]] with no address gives the whole map back', async () => {
    const m = await map(MAP, false);
    m.cue('focus', 'api>cache');
    m.cue('focus', '');
    expect(m.box.querySelectorAll('.focusing, .in, .lit, .focus, .now')).toHaveLength(0);
    expect(m.svg.dataset.focus).toBeUndefined();
  });

  it('an edge focus sends a dot along the routed edge, from the first end; with reduced motion only the highlight', async () => {
    Object.assign(SVGElement.prototype, { getTotalLength: () => 100, getPointAtLength: (d: number) => ({ x: d, y: 0 }) });
    const m = await map(MAP, false);
    m.cue('focus', 'cache>db');
    expect(m.svg.querySelector('.token')).toBeNull();
    reduced = false;
    m.cue('focus', 'cache>db');
    expect(m.svg.querySelector('.token')!.getAttribute('cx')).toBe('0');
    m.cue('focus', 'db>cache');
    expect(m.svg.querySelectorAll('.token')).toHaveLength(1);
    expect(m.svg.querySelector('.token')!.getAttribute('cx')).toBe('100');
  });
});

describe('the map in references and replay', () => {
  // The real Director, with the real viewers: like the stage, without React.
  function stage() {
    const director = new Director(vi.fn()), mounted = new Set<number>();
    const mount = async () => {
      for (const { file } of store.get().stage.panes) {
        if (mounted.has(file.key)) continue;
        mounted.add(file.key);
        const d = director.desk(file.key);
        d.paper = desk().paper;
        const viewer: Viewer = boardView(director.board(file.path.slice(BOARD.length))!, d, id => director.board(id));
        d.paper.append(viewer.el);
        await viewer.ready;
        director.ready(file.key, viewer);
      }
    };
    const settle = async () => { for (let i = 0; i < 4; i++) { await new Promise(r => setTimeout(r, 0)); await mount(); } };
    const box = () => document.querySelector<HTMLElement>('.board-mermaid')!;
    return { director, settle, box };
  }
  const state = (box: HTMLElement) => [box.querySelector('svg')!.getAttribute('class'), box.querySelector('svg')!.dataset.focus,
    ...[...box.querySelectorAll<HTMLElement>('.group, .node, .edge')].map(e => `${e.dataset.part}:${[...e.classList].sort().join('.')}`)];

  const REPLY = '```mermaid id=app title="App web" reveal=progressive\n' + MAP + '\n```\n'
    + '[[board app]] [[show app utente]] [[show app backend]] [[show app api]] Prima la struttura.\n\n'
    + '[[focus app backend]] Nel backend.\n\n'
    + '[[focus app db>cache]] Il dato torna indietro.\n\n'
    + '[[focus app]] Il giro intero.';

  it('one reference for the map restores its last state; replay from each paragraph restores the map as it was there', async () => {
    let messages: Message[] = [];
    new Transcript(m => { messages = m; }).history([{ id: 'r', type: 'agentMessage', text: REPLY }]);
    const reply = messages[0] as Extract<Message, { role: 'ugo' }>;
    const chips = reply.paragraphs.map(p => p.flatMap(part => 'chip' in part ? [part.chip] : [])[0]).filter((v): v is View => !!v);
    expect(chips).toHaveLength(1);   // paragraphs restarting from the same map do not repeat the chip

    // live: the state after the last cue of each paragraph
    const live = stage(), paragraphs = REPLY.split('\n\n'), seen: ReturnType<typeof state>[] = [];
    for (const b of tokenize(REPLY).flatMap(t => 'block' in t ? [t.block] : [])) live.director.define(b);
    for (const text of paragraphs) {
      for (const t of tokenize(text)) if ('cue' in t) { live.director.cue(t.cue); await live.settle(); }
      seen.push(state(live.box()));
    }
    live.director.reset(); document.body.replaceChildren();
    expect(seen[1]).toContain('backend:focus.group.in.now.on');
    expect(seen[2][1]).toBe('db>cache');
    expect(seen[3][1]).toBeUndefined();

    const again = stage();
    again.director.show(chips[0]);
    await again.settle();
    expect(state(again.box())).toEqual(seen[3]);
    again.director.reset(); document.body.replaceChildren();

    // «play from here» on each paragraph: the leading cues restore the map as it was at the end of the previous one
    expect(reply.starts).toHaveLength(4);
    for (const i of [1, 2, 3]) {
      const { text } = replayFrom(reply.raw, reply.starts[i]), prefix = text.slice(0, text.length - (reply.raw.length - reply.starts[i]));
      const replay = stage();
      for (const t of tokenize(prefix)) {
        if ('block' in t) replay.director.define(t.block);
        if ('cue' in t) { replay.director.cue(t.cue); await replay.settle(); }
      }
      expect(state(replay.box())).toEqual(seen[i - 1]);
      replay.director.reset(); document.body.replaceChildren();
    }
  });
});

describe('ELK layout', () => {
  type R = { x: number; y: number; w: number; h: number };
  const rect = (el: Element): R => ({ x: +el.getAttribute('x')!, y: +el.getAttribute('y')!, w: +el.getAttribute('width')!, h: +el.getAttribute('height')! });
  const within = (a: R, b: R) => a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h;
  const apart = (a: R, b: R) => a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;

  it('keeps every child inside its parent frame, and frames that are not nested never overlap', async () => {
    const flow = readFlow(MAP), m = await map(MAP, false);
    expect(m.svg.classList.contains('elk')).toBe(true);
    const frame = new Map([...m.box.querySelectorAll<HTMLElement>('.group')].map(g => [g.dataset.part!, rect(g.querySelector('.frame')!)]));
    const node = new Map([...m.box.querySelectorAll<HTMLElement>('.node')].filter(n => n.querySelector('rect.box')).map(n => [n.dataset.part!, rect(n.querySelector('.box')!)]));
    expect(node.size).toBe(3);
    for (const n of flow.nodes) if (n.parent && node.has(n.id)) expect(within(node.get(n.id)!, frame.get(n.parent)!)).toBe(true);
    for (const g of flow.groups) if (g.parent) expect(within(frame.get(g.id)!, frame.get(g.parent)!)).toBe(true);
    expect(apart(frame.get('backend')!, frame.get('dati')!)).toBe(true);
    expect(apart(frame.get('lavori')!, node.get('api')!)).toBe(true);
    expect(m.box.querySelector<HTMLElement>('.group[data-part="lavori"]')!.dataset.depth).toBe('1');
  });

  it('draws plain schemas without ELK, as before', async () => {
    const m = await map('flowchart LR\na[A] --> b[B]', false);
    expect(m.svg.getAttribute('class')).toBe('flow');
    expect(m.box.querySelectorAll('.group')).toHaveLength(0);
  });

  it('renders multi-line labels with <tspan>, adjusts height, and keeps data-labels clean from <br/>', async () => {
    const SRC = 'flowchart TD\na[Il gatto dorme<br/>vettori dei token] --> b[Query di dorme<br>confrontata con le key]';
    const m = await map(SRC, false);
    const nodeA = m.box.querySelector<HTMLElement>('.node[data-part="a"]')!;
    const nodeB = m.box.querySelector<HTMLElement>('.node[data-part="b"]')!;
    const edge = m.box.querySelector<HTMLElement>('.edge[data-part="a>b"]')!;

    expect(nodeA.dataset.label).toBe('Il gatto dorme vettori dei token');
    expect(nodeB.dataset.label).toBe('Query di dorme confrontata con le key');
    expect(edge.dataset.label).toBe('Il gatto dorme vettori dei token → Query di dorme confrontata con le key');

    const rectA = nodeA.querySelector('rect.box')!;
    expect(rectA.getAttribute('height')).toBe('58');

    const textA = nodeA.querySelector('text')!;
    expect(textA.textContent).not.toContain('<br/>');
    expect(textA.textContent).not.toContain('<br>');
    const tspansA = textA.querySelectorAll('tspan');
    expect(tspansA).toHaveLength(2);
    expect(tspansA[0].textContent).toBe('Il gatto dorme');
    expect(tspansA[1].textContent).toBe('vettori dei token');
    expect(tspansA[1].getAttribute('dy')).toBe('18');
  });
});
