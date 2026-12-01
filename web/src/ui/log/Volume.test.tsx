// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { session } from '../../core/session';
import { store } from '../../core/store';
import { Volume } from './Volume';

// The fake session only holds the two choices; the store is the real one, also read by Preferences.
vi.mock('../../core/session', async () => {
  const { store } = await import('../../core/store');
  return { session: { readAloud: vi.fn((on: boolean) => store.set({ readAloud: on })), volume: vi.fn((volume: number) => store.set({ volume })) } };
});

afterEach(() => { cleanup(); store.reset(); vi.clearAllMocks(); });

describe('Volume', () => {
  it('mutes and unmutes the reading through the same switch as the preferences', () => {
    render(<Volume />);
    const mute = screen.getByRole('button', { name: 'Silenzia la voce' });
    expect(mute.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(mute);
    expect(session.readAloud).toHaveBeenCalledWith(false);
    expect(store.get().readAloud).toBe(false);
    expect(mute.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(mute);
    expect(session.readAloud).toHaveBeenLastCalledWith(true);
  });

  it('sets the volume from the slider and shows the current one', () => {
    render(<Volume />);
    const slider = screen.getByRole('slider', { name: 'Volume' }) as HTMLInputElement;
    expect(slider.value).toBe('100');
    fireEvent.change(slider, { target: { value: '35' } });
    expect(session.volume).toHaveBeenCalledWith(.35);
    act(() => store.set({ volume: .6 }));
    expect(slider.value).toBe('60');
  });
});
