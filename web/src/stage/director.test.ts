// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { store } from '../core/store';
import { Director } from './director';

beforeAll(() => { vi.stubGlobal('matchMedia', () => ({ matches: true })); });
afterEach(() => { store.reset(); document.body.className = ''; });

const settle = () => new Promise(r => setTimeout(r, 0));
const cue = (verb: string, arg = '') => ({ verb, arg, src: `[[${verb} ${arg}]]` });

function setup() {
  const fail = vi.fn(), director = new Director(fail);
  // the viewer React would mount: here it is handed over manually
  const draw = (handle = {}) => { const key = store.get().stage.panes[0].file.key; director.desk(key).paper = Object.assign(document.createElement('div'), { scrollTo: vi.fn() }); director.ready(key, { el: document.createElement('div'), ...handle }); };
  return { director, fail, draw };
}

describe('director', () => {
  it('opens a file, waits for its viewer, then hands it the commands in order', async () => {
    const { director, draw } = setup(), focus = vi.fn(() => 'righe 1–2'), mark = vi.fn();
    director.cue(cue('open', 'src/a.ts'));
    director.cue(cue('focus', '1-2'));
    director.cue(cue('mark', '2 x'));
    await settle();
    expect(store.get().stage.panes[0]?.file.path).toBe('src/a.ts');
    expect(focus).not.toHaveBeenCalled();
    draw({ focus, mark });
    await settle();
    expect(document.body.classList.contains('on-stage')).toBe(true);
    expect(focus).toHaveBeenCalledWith('1-2');
    expect(mark).toHaveBeenCalledWith('2 x');
    expect(store.get().stage.on).toBe(true);
    expect(store.get().stage.panes[0]).toMatchObject({ where: 'righe 1–2', focusing: true });
  });

  it('ignores commands with nothing open and closes on close', async () => {
    const { director, draw } = setup(), mark = vi.fn();
    director.cue(cue('mark', '1 x'));
    director.cue(cue('open', 'a.md'));
    await settle();
    draw({ mark });
    director.cue(cue('close'));
    director.cue(cue('mark', '1 y'));
    await settle();
    expect(mark).not.toHaveBeenCalled();
    expect(store.get().stage.on).toBe(false);
  });

  it('keeps the split while the voice alternates panes; moves it after two sentences or on new content', async () => {
    const { director } = setup();
    director.define({ id: 'mappa', lang: 'tabella', title: 'Mappa', src: '[["A"],[1]]', reveal: 'all' });
    director.define({ id: 'softmax', lang: 'tabella', title: 'Softmax', src: '[["A"],[1]]', reveal: 'all' });
    const draw = () => { for (const { file } of store.get().stage.panes) if (!director.desk(file.key).viewer) director.ready(file.key, { el: document.createElement('div'), cue: vi.fn() }); };
    const step = async (...cues: [string, string][]) => { for (const [verb, arg] of cues) director.cue(cue(verb, arg)); for (let i = 0; i < 3; i++) { await settle(); draw(); } };
    const said = async () => { director.sentence(); await settle(); };
    const lead = () => store.get().stage.lead;
    await step(['board', 'mappa'], ['beside', 'main.py as=lavoro']);
    expect(store.get().stage.panes.map(p => p.name)).toEqual(['mappa', 'lavoro']);
    expect(lead()).toBe('lavoro');
    for (const name of ['mappa', 'lavoro', 'mappa', 'lavoro']) {
      await step(['focus', `${name} A1`]);
      expect(store.get().stage.active).toBe(name);   // the voice goes where it should
      await said();
      expect(lead()).toBe('lavoro');                 // the sizes do not
    }
    await step(['focus', 'mappa A1']);
    await said(); await said();
    expect(lead()).toBe('mappa');
    await step(['board', 'softmax as=lavoro']);
    expect(lead()).toBe('lavoro');
    expect(store.get().stage.panes.map(p => [p.name, p.file.path])).toEqual([['mappa', 'lavagna:mappa'], ['lavoro', 'lavagna:softmax']]);
    await step(['close', 'lavoro']);
    expect(store.get().stage).toMatchObject({ active: 'mappa', lead: 'mappa' });
  });

  it('a new incarico releases a draw still in progress, and the next commands run', async () => {
    const { director, draw } = setup(), focus = vi.fn();
    director.cue(cue('open', 'lento.pdf'));
    await settle();
    director.reset();
    director.cue(cue('open', 'b.ts'));
    await settle();
    expect(store.get().stage.panes[0]?.file.path).toBe('b.ts');
    draw({ focus });
    director.cue(cue('focus', '3'));
    await settle();
    expect(focus).toHaveBeenCalledWith('3');
  });
});
