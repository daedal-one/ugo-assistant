// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { store } from '../../core/store';
import { Transcript as Model } from '../../core/transcript';
import { Transcript } from './Transcript';

const { reopen, replay } = vi.hoisted(() => ({ reopen: vi.fn(), replay: vi.fn() }));
vi.mock('../../core/session', () => ({ session: { reopen, replay, loadOlder: vi.fn() } }));
// Shiki highlights line by line: here each line becomes a single colored token.
vi.mock('../../stage/highlight', () => ({
  fenceLanguage: (info: string) => info === 'python' ? 'python' : undefined,
  highlight: async (text: string) => text.split('\n').map(row => [Object.assign(document.createElement('span'), { textContent: row, style: 'color: blue' })]),
}));

beforeAll(() => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  HTMLElement.prototype.scrollTo = vi.fn();
});
afterEach(() => { cleanup(); store.reset(); });

describe('Transcript', () => {
  it.each([true, false])('renders the reported citation as a link, preserving the following text and raw response (live=%s)', live => {
    const raw = 'Stessa architettura interna. [OpenRouter: What is Jev?](https://openrouter.ai/blog/insights/what-is-jev/)\n\nIl nostro Tiny concatena direttamente gli embedding.';
    const model = new Model(messages => store.set({ messages }));
    render(<Transcript />);
    act(() => {
      if (live) {
        for (let at = 0; at < raw.length; at += 7) model.delta('citation', raw.slice(at, at + 7), 1);
        model.end();
      } else model.history([{ id: 'citation', type: 'agentMessage', text: raw }]);
      store.set({ connected: true });
    });
    const link = screen.getByRole('link', { name: 'OpenRouter: What is Jev?' });
    expect(link.getAttribute('href')).toBe('https://openrouter.ai/blog/insights/what-is-jev/');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    expect(link.closest('p')!.textContent).toBe('Stessa architettura interna. OpenRouter: What is Jev? ');
    expect(screen.getByRole('log').textContent).toContain('Il nostro Tiny concatena direttamente gli embedding.');
    expect(store.get().messages[0]).toMatchObject({ raw });

    replay.mockClear();
    link.addEventListener('click', e => e.preventDefault(), { once: true });
    fireEvent.click(link);
    expect(replay).not.toHaveBeenCalled();
  });

  it('renders the answer without commands, with references that light up and reopen the view', () => {
    const model = new Model(messages => store.set({ messages }));
    render(<Transcript />);
    act(() => {
      model.user('Mi mostri il test?', 1);
      model.delta('i1', '[[open tests/hermes.spec.ts]] [[focus 9-13]] Il login [[mark 12 session.active]] resta. ', 1);
    });
    expect(screen.getByText('Mi mostri il test?').className).toBe('you');
    const chip = screen.getByRole('button', { name: 'hermes.spec.ts:9–13' });
    expect(chip.closest('p')!.textContent).toBe('hermes.spec.ts:9–13 Il login resta. ');
    expect(document.body.textContent).not.toContain('[[');

    act(() => store.stage({ view: model.cueView(1, 0)! }));
    expect(chip.className).toBe('ref live');

    fireEvent.click(chip);
    expect(reopen).toHaveBeenCalledWith(expect.objectContaining({ path: 'tests/hermes.spec.ts', focus: '9-13', marks: ['12 session.active'] }));
  });

  it('shows consecutive references as one chip with the last state, lit for each of them', () => {
    const model = new Model(messages => store.set({ messages }));
    render(<Transcript />);
    act(() => model.delta('i1', '[[open main.py]] Ecco. [[focus 135-137]] [[focus 177-182]] Qui cambia. ', 1));
    expect(screen.queryByRole('button', { name: 'main.py:135–137' })).toBeNull();
    const chip = screen.getByRole('button', { name: 'main.py:177–182' });
    expect(chip.closest('p')!.textContent).toBe('main.py Ecco. main.py:177–182 Qui cambia. ');
    act(() => store.stage({ view: model.cueView(1, 1)! }));   // focus on 135-137, summarized in the chip
    expect(chip.className).toBe('ref live');
    fireEvent.click(chip);
    expect(reopen).toHaveBeenCalledWith(expect.objectContaining({ path: 'main.py', focus: '177-182' }));
  });

  it('shows ordinary code blocks as highlighted code, outside the paragraphs, and never the boards', async () => {
    const raw = 'Ecco:\n```python\ndef f():\n    return 1\n```\n```text\nsolo testo\n```\n```tabella id=t\n[["A"],[1]]\n```\nFine.';
    const model = new Model(messages => store.set({ messages }));
    render(<Transcript />);
    await act(async () => model.history([{ id: 'h', type: 'agentMessage', text: raw }]));
    const blocks = [...document.querySelectorAll('pre.fence')];
    expect(blocks.map(b => [b.getAttribute('data-lang'), b.textContent])).toEqual([['python', 'def f():\n    return 1'], ['text', 'solo testo']]);
    expect(blocks.every(b => !b.closest('p'))).toBe(true);
    expect(blocks[0].querySelectorAll('code span')).toHaveLength(2);
    expect(blocks[1].querySelector('code span')).toBeNull();
    expect(screen.getByRole('log').textContent).not.toContain('[["A"]');
  });

  it('shows the files of a message as chips that open them in the stage', () => {
    const model = new Model(messages => store.set({ messages }));
    render(<Transcript />);
    act(() => model.user('Cosa ne pensa?', 1, [{ path: '/u/1/schema.png', name: 'schema.png' }, { path: '/u/2/verbale.pdf', name: 'verbale.pdf' }]));
    const image = screen.getByRole('button', { name: 'schema.png' });
    expect(image.closest('.you')!.textContent).toBe('Cosa ne pensa?schema.pngverbale.pdf');
    expect(image.querySelector('use')!.getAttribute('href')).toBe('#i-image');

    fireEvent.click(screen.getByRole('button', { name: 'verbale.pdf' }));
    expect(reopen).toHaveBeenCalledWith({ path: '/u/2/verbale.pdf', focus: null, marks: [], notes: [], words: [] });
    act(() => store.stage({ on: true, panes: [{ name: 'file', file: { path: '/u/1/schema.png', key: 1 }, touched: 1, label: 'file', where: '', focusing: false }] }));
    expect(image.className).toBe('ref live');
  });

  it('shows the interrupted mark and the older-messages button only when there is more history', () => {
    const model = new Model(messages => store.set({ messages }));
    render(<Transcript />);
    expect(screen.getByText('carica messaggi precedenti').hidden).toBe(true);
    act(() => {
      store.set({ older: { cursor: 'c1', loading: false } });
      model.delta('i1', 'Parto dal login. Tag', 1);
      model.interrupted(1);
    });
    expect(screen.getByText('carica messaggi precedenti').hidden).toBe(false);
    expect(screen.getByText('risposta interrotta')).toBeTruthy();
    expect(screen.getByText('Tag')).toBeTruthy();
  });

  it('follows the spoken paragraph of an older answer, without jumping to the end on voice state changes or stop', () => {
    const model = new Model(messages => store.set({ messages }));
    render(<Transcript />);
    act(() => {
      model.history([
        { id: 'a1', type: 'agentMessage', text: 'Primo paragrafo.\n\nSecondo paragrafo.\n\nTerzo.' },
        { id: 'a2', type: 'agentMessage', text: 'Una risposta successiva.' },
      ]);
      store.set({ connected: true });
    });
    const log = screen.getByRole('log'), paragraphs = [...log.querySelectorAll('p.para')];
    Object.defineProperties(log, { scrollHeight: { value: 1400 }, clientHeight: { value: 300 } });
    vi.spyOn(log, 'getBoundingClientRect').mockReturnValue({ top: 100, bottom: 400 } as DOMRect);
    let firstTop = 50;
    vi.spyOn(paragraphs[0], 'getBoundingClientRect').mockImplementation(() => ({ top: firstTop, bottom: firstTop + 40 } as DOMRect));
    vi.spyOn(paragraphs[1], 'getBoundingClientRect').mockReturnValue({ top: 450, bottom: 490 } as DOMRect);
    const scroll = vi.fn();
    log.scrollBy = scroll;
    log.scrollTo = vi.fn();

    act(() => store.set({ playing: true, replaying: { id: 'a1', from: 0 }, state: 'speaking' }));
    expect(scroll).toHaveBeenLastCalledWith({ top: -78, behavior: 'instant' });

    firstTop = 128;
    log.scrollTop = 200;
    act(() => store.set(s => ({ regia: { ...s.regia, said: 2 }, state: 'idle' })));
    expect(scroll).toHaveBeenCalledTimes(1);
    expect(log.scrollTop).toBe(200);

    act(() => store.set(s => ({ regia: { ...s.regia, said: 3 } })));
    expect(scroll).toHaveBeenLastCalledWith({ top: 322, behavior: 'instant' });
    expect(paragraphs[1].getAttribute('aria-current')).toBe('true');

    log.scrollTop = 1050;
    fireEvent.scroll(log); // Near the bottom: the last scroll re-enabled sticking to the end.
    act(() => store.set({ replaying: null, state: 'idle' }));
    expect(log.scrollTop).toBe(1050);
    expect(log.scrollTo).toHaveBeenCalledWith({ top: 1050, behavior: 'instant' });
    act(() => store.set({ playing: false }));
    expect(log.scrollTop).toBe(1050);
    expect(log.querySelector('.reading')).toBeNull();
  });

  it('keeps the viewport when a live reply is interrupted, then follows the next user message', () => {
    const model = new Model(messages => store.set({ messages }));
    render(<Transcript />);
    act(() => {
      model.delta('live', 'La voce è ancora al primo punto.\n\nIl testo è già arrivato più avanti. ', 1);
      store.set({ playing: true, state: 'speaking' });
    });
    const log = screen.getByRole('log');
    Object.defineProperties(log, { scrollHeight: { value: 550 }, clientHeight: { value: 300 } });
    log.scrollTo = vi.fn();
    log.scrollTop = 200;
    fireEvent.scroll(log);

    act(() => model.interrupted(1));
    act(() => store.set({ state: 'idle', playing: false }));
    expect(screen.getByText('risposta interrotta')).toBeTruthy();
    expect(log.scrollTop).toBe(200);
    expect(log.scrollTo).toHaveBeenCalledWith({ top: 200, behavior: 'instant' });

    act(() => model.user('Ripartiamo da qui.', 2));
    expect(log.scrollTop).toBe(550);
  });
});
