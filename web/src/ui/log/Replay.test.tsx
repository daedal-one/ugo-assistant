// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { store } from '../../core/store';
import { Transcript, type Message } from '../../core/transcript';
import { Replay } from './Replay';

const session = vi.hoisted(() => ({ replay: vi.fn(), stop: vi.fn() }));
vi.mock('../../core/session', () => ({ session }));
afterEach(() => { cleanup(); store.reset(); vi.clearAllMocks(); });

function answer(text: string, finished = true) {
  let messages: Message[] = [];
  const t = new Transcript(m => { messages = m; });
  t.delta('a1', text, 1);
  if (finished) t.end();
  return messages[0] as Extract<Message, { role: 'ugo' }>;
}

describe('Replay', () => {
  it('appears under a finished answer and replays it from the start', () => {
    store.set({ connected: true });
    const message = answer('[[open a.ts]] [[focus 3]] Ecco il login.');
    render(<Replay message={message} />);
    fireEvent.click(screen.getByRole('button', { name: 'riascolta' }));
    expect(session.replay).toHaveBeenCalledWith(message);
  });

  it('is absent while the answer streams, for an answer of only commands, and while a turn runs', () => {
    store.set({ connected: true });
    const { rerender } = render(<Replay message={answer('Ecco il', false)} />);
    expect(screen.queryByRole('button')).toBeNull();
    rerender(<Replay message={answer('[[open a.ts]] [[focus 3]]')} />);
    expect(screen.queryByRole('button')).toBeNull();
    rerender(<Replay message={answer('Fatto.')} />);
    expect(screen.getByRole('button', { name: 'riascolta' })).toBeTruthy();
    act(() => store.set({ playing: true }));
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('becomes the live label while it reads, and stops the reading on click', () => {
    store.set({ connected: true });
    render(<Replay message={answer('Fatto.')} />);
    act(() => store.set({ replaying: { id: 'a1', from: 0 }, playing: true }));
    const live = screen.getByRole('button', { name: 'in lettura' });
    expect(live.className).toContain('live');
    fireEvent.click(live);
    expect(session.stop).toHaveBeenCalled();
    act(() => store.set({ playing: false }));
    expect(screen.getByRole('button', { name: 'riascolta' })).toBeTruthy();
  });
});
