// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { replayFrom } from '../../../core/replay';
import { store } from '../../../core/store';
import { Transcript, type Message } from '../../../core/transcript';
import type { Desk, Viewer } from '../../viewers';
import { BOARD, definition } from '../../blocks';
import { tokenize } from '../../cues';
import { Director } from '../../director';
import { boardView } from '..';

/* The scene in the pane, with the real direction gestures: what shows, what is focused, what is marked, what state it has. */

const SRC = `<div class="riga">
  <div class="scheda" data-part="tok"><span class="titolo">parola</span><div class="vettore"><span class="cella">0,7</span><span class="cella" data-part="tok1">0,2</span></div></div>
  <span class="op" data-part="piu">+</span>
  <div class="scheda" data-part="pos"><span class="titolo">posizione</span><div class="vettore"><span class="cella">0,05</span></div></div>
  <span class="op">=</span>
  <div class="scheda" data-part="x"><span class="cella" data-text="round(0.7 + s / 100, 2)"></span></div>
</div>
<div class="controlli" data-part="prova"><input type="range" data-var="s" min="0" max="10" value="5"><script>alert(1)</script></div>`;

beforeAll(() => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
});
afterEach(() => { store.reset(); document.body.replaceChildren(); document.body.className = ''; });

function draw(progressive = true) {
  const paper = document.createElement('div');
  const desk: Desk = { paper, bring: vi.fn(), target: vi.fn(), side: vi.fn(), where: vi.fn(), drift: vi.fn(), glide: vi.fn() };
  const view = boardView(definition(`scena id=somma title="Parola più posizione"${progressive ? ' reveal=progressive' : ''}`, SRC)!, desk, () => undefined);
  paper.append(view.el);
  document.body.append(paper);
  const box = view.el, part = (name: string) => box.querySelector<HTMLElement>(`[data-part="${name}"]`)!;
  const with_ = (cls: string) => [...box.querySelectorAll<HTMLElement>(`[data-part].${cls}`)].map(e => e.dataset.part);
  return { view, box, part, with: with_ };
}

describe('a scene board', () => {
  it('is drawn cleaned, in its own box, with the kit classes kept', () => {
    const { box, view } = draw();
    expect(box.classList.contains('board-scena')).toBe(true);
    expect(box.querySelector('.scena .riga .scheda .vettore .cella')).not.toBeNull();
    expect(box.querySelector('script')).toBeNull();
    expect(view.label).toBe('Parola più posizione');
  });

  it('with reveal=progressive starts empty and show uncovers one part, with the parts that hold it', () => {
    const { view, with: on } = draw();
    expect(on('on')).toEqual([]);
    view.cue!('show', 'tok1');
    expect(on('on')).toEqual(['tok', 'tok1']);
    view.cue!('show', 'piu');
    expect(on('on')).toEqual(['tok', 'tok1', 'piu']);
    expect(on('now')).toEqual(['piu']);
  });

  it('without reveal=progressive appears whole', () => {
    expect(draw(false).with('on')).toEqual(['tok', 'tok1', 'piu', 'pos', 'x', 'prova']);
  });

  it('step N uncovers the first N parts in order', () => {
    const { view, with: on } = draw();
    view.cue!('step', '3');
    expect(on('on')).toEqual(['tok', 'tok1', 'piu']);
  });

  it('focus keeps the part, the parts around it and inside it full, and dims the others; focus without a part clears', () => {
    const { view, box, with: on } = draw(false);
    view.cue!('focus', 'tok');
    expect(box.querySelector('.scena')!.classList.contains('focusing')).toBe(true);
    expect([on('in'), on('now')]).toEqual([['tok'], ['tok']]);
    view.cue!('focus', 'tok1');
    expect([on('in'), on('in-via')]).toEqual([['tok1'], ['tok']]);
    view.cue!('focus', '');
    expect(box.querySelector('.focusing, .in, .in-via, .now')).toBeNull();
  });

  it('mark and note work on its parts like on every board', () => {
    const { view, box, part } = draw();
    view.cue!('mark', 'x');
    expect(part('x').classList.contains('marked')).toBe(true);
    view.cue!('note', 'x resta di 3 numeri');
    const note = box.querySelector<HTMLElement>('.note.pinned')!;
    expect([note.dataset.for, note.textContent]).toEqual(['x', 'resta di 3 numeri']);
    expect(part('x').classList.contains('on')).toBe(true);
  });

  it('set moves the state from the voice: slider and bindings follow', () => {
    const { view, box } = draw(false);
    expect(box.querySelector('[data-text]')!.textContent).toBe('0,75');
    view.cue!('set', 's=10');
    expect((box.querySelector('input') as HTMLInputElement).value).toBe('10');
    expect(box.querySelector('[data-text]')!.textContent).toBe('0,8');
  });
});

describe('the state of a scene in references and replay', () => {
  // The real Director, with the real viewers: like the stage, without React.
  function stage() {
    const director = new Director(vi.fn()), mounted = new Set<number>();
    const mount = async () => {
      for (const { file } of store.get().stage.panes) {
        if (mounted.has(file.key)) continue;
        mounted.add(file.key);
        const d = director.desk(file.key);
        d.paper = Object.assign(document.createElement('div'), { scrollTo: vi.fn() });
        document.body.append(d.paper);
        const viewer: Viewer = boardView(director.board(file.path.slice(BOARD.length))!, d, id => director.board(id));
        d.paper.append(viewer.el);
        await viewer.ready;
        director.ready(file.key, viewer);
      }
    };
    const settle = async () => { for (let i = 0; i < 4; i++) { await new Promise(r => setTimeout(r, 0)); await mount(); } };
    const value = () => document.querySelector('.board-scena [data-text]')!.textContent;
    const done = () => { director.reset(); document.body.replaceChildren(); };
    return { director, settle, value, done };
  }
  const REPLY = '```scena id=somma title="Somma"\n' + SRC + '\n```\n'
    + '[[board somma]] [[set somma s=0]] Partiamo da zero.\n\n[[set somma s=10]] Ora al massimo.';

  it('a reference and replay from a paragraph put back the state the voice had set there', async () => {
    let messages: Message[] = [];
    new Transcript(m => { messages = m; }).history([{ id: 'r', type: 'agentMessage', text: REPLY }]);
    const reply = messages[0] as Extract<Message, { role: 'ugo' }>;
    const [chip] = reply.paragraphs[0];
    if (!('chip' in chip)) throw new Error('manca il riferimento');

    const again = stage();
    again.director.show(chip.chip);
    await again.settle();
    expect(again.value()).toBe('0,8');   // the latest state: s=10
    again.done();

    const { text } = replayFrom(reply.raw, reply.starts[1]), prefix = text.slice(0, text.length - (reply.raw.length - reply.starts[1]));
    const replay = stage();
    for (const t of tokenize(prefix)) {
      if ('block' in t) replay.director.define(t.block!);
      if ('cue' in t) { replay.director.cue(t.cue); await replay.settle(); }
    }
    expect(replay.value()).toBe('0,7');   // as it was at the end of the first paragraph: s=0
    replay.done();
  });
});
