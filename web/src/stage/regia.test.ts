// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import regia from '../../../ugo/conversation/regia.md?raw';
import previous from '../../../design/archivio/regia-v2-bozza.md?raw';
import { store } from '../core/store';
import { Transcript, type Message } from '../core/transcript';
import { blocks, BOARD, FENCES } from './blocks';
import { boardView } from './boards';
import { Composition } from './composition';
import { label, tokenize } from './cues';
import { Director } from './director';
import { codeView } from './viewers/code';
import type { Viewer } from './viewers';

/* The prompt and the parser must not diverge: the direction examples go through the parser, the Director
   and the real viewers, and every cue must reach its target. Examples from the older direction
   (the dotted form) live in replies already saved: they must keep working. */

const VERBS = ['open', 'board', 'beside', 'close', 'focus', 'mark', 'note', 'show', 'step', 'add', 'set'];
const ATTENTION = ['focus', 'mark', 'note', 'show', 'step', 'add', 'set'];
// The train.py of the examples: the loop at lines 30-48, loss.backward() at line 41.
const TRAIN = Array.from({ length: 60 }, (_, i) => i === 40 ? '        loss.backward()' : `riga ${i + 1}`).join('\n');

const examples = (text: string) => text.split(/^Esempio\b[^\n]*\n/m).slice(1).map(s => s.replace(/<\/ugo>[\s\S]*$/, '').trim());
const settle = () => new Promise(r => setTimeout(r, 0));

beforeAll(() => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  // jsdom does not measure SVG lines: for notes they have no points.
  Object.assign(SVGElement.prototype, { getTotalLength: () => 0 });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ font: '', measureText: (text: string) => ({ width: text.length * 8 }) } as unknown as CanvasRenderingContext2D);
});
afterEach(() => { store.reset(); document.body.replaceChildren(); document.body.className = ''; });

// Every cue of the example goes through the Director; every pane gets its real viewer.
// An attention cue arrives if the pane it names changes.
async function perform(example: string, named: boolean) {
  const fail = vi.fn(), director = new Director(fail), viewers = new Map<number, Viewer>();
  for (const b of blocks(example)) director.define(b);
  const mount = async () => {
    for (const { file } of store.get().stage.panes) {
      if (viewers.has(file.key)) continue;
      const desk = director.desk(file.key);
      desk.paper = Object.assign(document.createElement('div'), { scrollTo: vi.fn() });
      document.body.append(desk.paper);
      const viewer = file.path.startsWith(BOARD) ? boardView(director.board(file.path.slice(BOARD.length))!, desk, id => director.board(id)) : codeView(TRAIN, desk);
      desk.paper.append(viewer.el);
      viewers.set(file.key, viewer);
      await viewer.ready;   // a schema with containers waits for layout
      director.ready(file.key, viewer);
    }
  };
  const missed: string[] = [];
  for (const token of tokenize(example)) {
    if (!('cue' in token)) continue;
    const { verb, arg, src } = token.cue;
    if (!VERBS.includes(verb)) missed.push(`${src}: verbo sconosciuto`);
    const first = arg.split(/\s+/)[0], panes = store.get().stage.panes;
    if (named && ATTENTION.includes(verb) && !panes.some(p => p.name === first || p.file.path === BOARD + first)) missed.push(`${src}: NOME non in scena`);
    const before = new Map([...viewers].map(([key, v]) => [key, v.el.outerHTML]));
    director.cue(token.cue);
    await settle(); await mount(); await settle();
    if (!ATTENTION.includes(verb)) continue;
    const key = store.get().stage.panes.find(p => p.name === store.get().stage.active)!.file.key;
    if (viewers.get(key)!.el.outerHTML === before.get(key)) missed.push(`${src}: indirizzo senza effetto`);
  }
  expect(fail).not.toHaveBeenCalled();
  return missed;
}

describe('the regia sent to Codex', () => {
  const list = examples(regia);

  it('has examples, and every block in each of them is a board that draws', async () => {
    expect(list.length).toBeGreaterThan(0);
    for (const example of list) {
      const boards = blocks(example), paper = document.createElement('div');
      const desk = { paper, bring: vi.fn(), target: vi.fn(), side: vi.fn(), where: vi.fn(), drift: vi.fn(), glide: vi.fn() };
      expect(boards).toHaveLength([...example.matchAll(FENCES)].length);
      for (const b of boards) await boardView(b, desk, id => boards.find(x => x.id === id)).ready;
    }
  });

  it.each(list.map((example, i) => [i + 1, example]))('example %i: every command has a known verb, an open NOME and an address that lands', async (_, example) => {
    expect(await perform(example as string, true)).toEqual([]);
  });

  it('example 1: the work pane changes content beside the map, and closing it gives the stage back to the map', async () => {
    const scene = new Composition(), after = new Map<string, string[][]>();
    for (const token of tokenize(list[0])) {
      if ('block' in token) scene.define(token.block);
      if (!('cue' in token)) continue;
      scene.apply(token.cue);
      after.set(token.cue.src, scene.panes.map(p => [p.name, p.path]));
    }
    expect(after.get('[[beside /Users/me/corso/main.py as=lavoro]]')).toEqual([['mappa', `${BOARD}mappa`], ['lavoro', '/Users/me/corso/main.py']]);
    expect(after.get('[[board softmax as=lavoro]]')).toEqual([['mappa', `${BOARD}mappa`], ['lavoro', `${BOARD}softmax`]]);
    expect(after.get('[[close lavoro]]')).toEqual([['mappa', `${BOARD}mappa`]]);
    expect(await perform(list[0], true)).toEqual([]);
    expect(store.get().stage).toMatchObject({ panes: [{ name: 'mappa' }], active: 'mappa', lead: 'mappa' });
  });

  it('the scene example: numbers first, the voice switches the case, then the controls are left to try', async () => {
    const example = list.find(e => /```scena id=somma/.test(e))!;
    expect(await perform(example, true)).toEqual([]);
    const box = document.querySelector<HTMLElement>('.board-scena')!;
    expect([...box.querySelectorAll<HTMLElement>('[data-part].on')].map(p => p.dataset.part)).toEqual(['prova', 'tok', 'piu', 'pos', 'x']);
    expect([...box.querySelectorAll('[data-part="x"] .cella')].map(c => c.textContent)).toEqual(['0,15', '0,3', '-0,1']);   // the sum for «il»
    expect(box.querySelector('button[aria-pressed="true"]')!.textContent).toBe('il');
    expect(box.querySelectorAll('.focusing, .in')).toHaveLength(0);
    expect([...box.querySelectorAll<HTMLElement>('.now')].map(p => p.dataset.part)).toEqual(['prova']);   // the last part shown
    expect([...box.querySelectorAll<HTMLElement>('.note.pinned')].map(n => n.dataset.for)).toEqual(['pos', 'x']);
  });

  it('the containers example: frames first, then their parts; the last focus gives the whole map back', async () => {
    const example = list.find(e => /id=app\b/.test(e))!;
    expect(await perform(example, true)).toEqual([]);
    const box = document.querySelector<HTMLElement>('.board-mermaid')!;
    expect([...box.querySelectorAll<HTMLElement>('.group.on')].map(g => g.dataset.part)).toEqual(['backend', 'dati']);
    expect(box.querySelectorAll('.node:not(.on), .edge:not(.on)')).toHaveLength(0);
    expect(box.querySelectorAll('.focusing, .in, .lit, .focus, .now')).toHaveLength(0);
    expect(box.querySelector('.note.pinned')!.textContent).toBe('la prossima volta è qui');
  });

  it('the self-attention example: progressive reveal of mini-tables in containers, edges appear, and last focus restores whole map', async () => {
    const example = list.find(e => /self-attention/i.test(e) || /id=att\b/.test(e))!;
    expect(await perform(example, true)).toEqual([]);
    const box = document.querySelector<HTMLElement>('.board-mermaid')!;
    expect([...box.querySelectorAll<HTMLElement>('.group.on')].map(g => g.dataset.part)).toEqual(['input', 'calcolo', 'uscita']);
    expect([...box.querySelectorAll<HTMLElement>('.node.on')].map(g => g.dataset.part)).toEqual(['t', 'c', 'p']);
    expect([...box.querySelectorAll<HTMLElement>('.edge.on')].map(g => g.dataset.part)).toEqual(['t>c', 'c>p']);
    expect(box.querySelectorAll('.node:not(.on), .edge:not(.on), .group:not(.on)')).toHaveLength(0);
    expect(box.querySelectorAll('.focusing, .lit, .focus, .now')).toHaveLength(0);
  });

  it('the self-attention example in the transcript: reference chips and composition restore', () => {
    const example = list.find(e => /self-attention/i.test(e) || /id=att\b/.test(e))!;
    let messages: Message[] = [];
    new Transcript(m => { messages = m; }).history([{ id: 'r', type: 'agentMessage', text: example }]);
    const reply = messages[0] as Extract<Message, { role: 'ugo' }>;
    const chips = reply.paragraphs.map(p => p.flatMap(part => 'chip' in part ? [label(part.chip)] : []));
    expect(chips).toEqual([["lavagna · Come 'dorme' raccoglie contesto"]]);
    const first = reply.paragraphs[0][0];
    if (!('chip' in first)) throw new Error('manca il riferimento');
    expect(first.chip.composition!.panes.map(p => [p.name, p.ops.map(c => `${c.verb} ${c.arg}`)])).toEqual([
      ['att', [
        'show input',
        'show t',
        'focus t>c',
        'show calcolo',
        'show c',
        'focus c B3:D3',
        'note c B3 soggetto dell\'azione',
        'focus c>p',
        'show uscita',
        'show p',
        'focus p B3',
        'note p B3 quota 72%',
        'focus ',
      ]],
    ]);
    const scene = new Composition();
    scene.restore(first.chip.composition!);
    expect(scene.panes.map(p => [p.name, p.path])).toEqual([['att', `${BOARD}att`]]);
  });


  it('example 1 in the transcript: no glued references and no repeats, the last one restores the whole composition', () => {
    let messages: Message[] = [];
    new Transcript(m => { messages = m; }).history([{ id: 'r', type: 'agentMessage', text: list[0] }]);
    const reply = messages[0] as Extract<Message, { role: 'ugo' }>;
    const chips = reply.paragraphs.map(p => p.flatMap(part => 'chip' in part ? [label(part.chip)] : []));
    const map = 'lavagna · Come il modello sceglie la parola', scores = 'lavagna · Punteggi e probabilità, valori inventati';
    expect(chips).toEqual([[map], ['main.py:16–20', map, 'main.py:57–61', map], [scores], []]);
    const last = reply.paragraphs[2][0];
    if (!('chip' in last)) throw new Error('manca il riferimento');
    expect(last.chip.composition!.panes.map(p => [p.name, p.ops.map(c => `${c.verb} ${c.arg}`)])).toEqual([
      ['mappa', ['show t', 'show e', 'mark e B3:D3', 'show p', 'show q']],
      ['lavoro', ['focus B2:B4', 'focus C2:C4', 'mark C2', 'note C2 resta la favorita']],
    ]);
  });

  it('reports a command that would not land', async () => {
    const broken = '```tabella id=t\n[["A","B"],["x",1]]\n```\n[[board t]] [[mark t Z9]] [[zoom t A2]] [[focus altro A2]] Fine.';
    expect(await perform(broken, true)).toEqual([
      '[[mark t Z9]]: indirizzo senza effetto', '[[zoom t A2]]: verbo sconosciuto',
      '[[focus altro A2]]: NOME non in scena', '[[focus altro A2]]: indirizzo senza effetto',
    ]);
  });

  it('previous replies, written with NOME.INDIRIZZO, still land', async () => {
    const old = examples(previous);
    expect(old).toHaveLength(3);
    for (const example of old) expect(await perform(example, false)).toEqual([]);
  });
});
