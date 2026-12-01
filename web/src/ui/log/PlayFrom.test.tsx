// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { session } from '../../core/session';
import { store } from '../../core/store';
import { Transcript as Model } from '../../core/transcript';
import { Transcript } from './Transcript';

// Real session without audio; the fake socket records what is sent to Ugo.
vi.mock('../../audio/player', () => ({
  Player: class { playing = false; context = null; onChange = () => {}; async unlock() {} stop() {} resume() {} pause() {} enqueue() { return null; } level() { return 0; } setVolume() {} },
}));
vi.mock('../../audio/microphone', () => ({ Microphone: class { active = false; async start() {} async stop() {} }, pcmBase64: () => '' }));

const sent: { type: string; text?: string }[] = [];
class FakeSocket {
  static OPEN = 1;
  readyState = 1;
  onmessage?: (event: { data: string }) => void;
  onclose?: () => void;
  constructor() { socket = this; }
  send(data: string) { sent.push(JSON.parse(data)); }
}
let socket: FakeSocket | undefined;

const raw = '[[open a.ts]] [[focus 3-4]] Primo paragrafo. [[mark 3 x]]\n\nSecondo [[focus 9]] paragrafo.\n\n[[close]] Terzo.';
const replays = () => sent.filter(m => m.type === 'replay').map(m => m.text);

beforeAll(async () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  HTMLElement.prototype.scrollBy = vi.fn();
  HTMLElement.prototype.scrollTo = vi.fn();
  vi.stubGlobal('requestAnimationFrame', () => 0);
  vi.stubGlobal('WebSocket', FakeSocket);
  vi.stubGlobal('fetch', async () => ({ ok: true, json: async () => ({ ready: true, error: null }) }));
  session.start();
  await vi.waitFor(() => expect(socket).toBeDefined());
  socket!.onmessage!({ data: JSON.stringify({ type: 'opened' }) });
  render(<Transcript />);
  act(() => new Model(messages => store.set({ messages })).history([{ id: 'a1', type: 'agentMessage', text: raw }]));
});

describe('PlayFrom', () => {
  it('replays from the gutter of a paragraph, with the open and focus that were on screen there', async () => {
    const [, second] = screen.getAllByRole('button', { name: 'Riascolta da qui' });
    fireEvent.click(second);
    await vi.waitFor(() => expect(replays()).toEqual(['[[open a.ts]] [[focus 3-4]]\nSecondo [[focus 9]] paragrafo.\n\n[[close]] Terzo.']));
    expect(store.get().replaying).toEqual({ id: 'a1', from: 1 });
    expect(store.get().stage.logPin).toBe('open');
  });

  it('starts from a click on the text, but not while selecting nor from a reference', async () => {
    const third = screen.getByText('Terzo.', { exact: false });
    const selection = vi.spyOn(window, 'getSelection').mockReturnValue({ toString: () => 'Terz' } as Selection);
    fireEvent.click(third);
    selection.mockRestore();
    fireEvent.click(screen.getByRole('button', { name: 'a.ts:3–4' }));
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(replays()).toHaveLength(1);
    fireEvent.click(third);
    await vi.waitFor(() => expect(replays().at(-1)).toBe('Terzo.'));
  });

  it('stops from the active paragraph without sending another replay, then can play again', async () => {
    act(() => store.set({ playing: true }));
    const stop = screen.getByRole('button', { name: 'Ferma la lettura' });
    expect(stop.closest('p')!.getAttribute('aria-current')).toBe('true');
    const before = replays().length;

    fireEvent.click(stop);
    expect(sent.at(-1)!.type).toBe('begin');
    expect(store.get().replaying).toBeNull();
    expect(replays()).toHaveLength(before);

    act(() => store.set({ playing: false }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Riascolta da qui' })[2]);
    await vi.waitFor(() => expect(replays()).toHaveLength(before + 1));
    expect(replays().at(-1)).toBe('Terzo.');
  });

  it('marks the paragraph being read from the words said, and hides during a turn of Codex', () => {
    const paragraphs = () => [...document.querySelectorAll('p.para')];
    act(() => store.set({ replaying: { id: 'a1', from: 1 }, playing: true, regia: { raw: '', fired: 0, said: 2 } }));
    expect(paragraphs().map(p => p.classList.contains('reading'))).toEqual([false, true, false]);
    act(() => store.set(s => ({ regia: { ...s.regia, said: 3 } })));
    expect(paragraphs().map(p => p.classList.contains('reading'))).toEqual([false, false, true]);
    expect(screen.getAllByRole('button', { name: 'Riascolta da qui' })).toHaveLength(2);   // skipped while replaying
    expect(screen.getByRole('button', { name: 'Ferma la lettura' }).closest('p')).toBe(paragraphs()[2]);
    act(() => store.set({ replaying: null }));
    expect(screen.queryAllByRole('button', { name: 'Riascolta da qui' })).toHaveLength(0);
  });
});
