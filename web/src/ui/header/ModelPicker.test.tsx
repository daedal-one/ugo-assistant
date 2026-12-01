// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { store } from '../../core/store';
import { session } from '../../core/session';
import { ModelPicker } from './ModelPicker';

vi.mock('../../core/session', () => ({ session: { selectMode: vi.fn(), configure: vi.fn(), chooseEngine: vi.fn() } }));

beforeEach(() => {
  store.reset();
  vi.clearAllMocks();
  store.set({ connected: true, engine: 'codex', model: 'workhorse', effort: 'minimal',
    engines: [{ id: 'codex', title: 'Codex', available: true, reason: null, account: 'ChatGPT' }],
    models: [{ model: 'workhorse', displayName: 'Workhorse model', isDefault: true,
      supportedReasoningEfforts: [{ reasoningEffort: 'high' }, { reasoningEffort: 'minimal' }, { reasoningEffort: 'low' }] }],
  });
});
afterEach(cleanup);

function renderPicker() {
  render(<ModelPicker />);
  // jsdom does not implement native popover button activation; browser QA covers it.
  document.getElementById('model-pop')!.style.display = 'block';
}

it('defaults to Automatico and omits model and effort controls', () => {
  renderPicker();
  expect(screen.getByRole('button', { name: 'Scelta di chi risponde' }).textContent).toContain('Automatico');
  expect(screen.queryByText('Workhorse model')).toBeNull();
  expect(screen.queryByRole('radiogroup', { name: 'Ragionamento' })).toBeNull();
  expect((screen.getByRole('switch', { name: 'Automatico' }) as HTMLInputElement).checked).toBe(true);
  fireEvent.click(screen.getByRole('switch', { name: 'Automatico' }));
  expect(session.selectMode).toHaveBeenCalledWith('manual');
});

it('reveals manual settings when Automatico is off and can turn it back on', () => {
  renderPicker();
  act(() => store.set({ selectionMode: 'manual' }));
  expect(screen.getByRole('radio', { name: 'Workhorse model' })).toBeTruthy();
  const effort = screen.getByRole('radiogroup', { name: 'Ragionamento' });
  expect(within(effort).getAllByRole('radio').map(r => (r as HTMLInputElement).value)).toEqual(['minimal', 'low', 'high']);
  expect((within(effort).getByRole('radio', { name: 'Essenziale' }) as HTMLInputElement).checked).toBe(true);
  fireEvent.click(within(effort).getByRole('radio', { name: 'Approfondito' }));
  expect(session.configure).toHaveBeenCalledWith('workhorse', 'high');
  expect((screen.getByRole('switch', { name: 'Automatico' }) as HTMLInputElement).checked).toBe(false);
  fireEvent.click(screen.getByRole('switch', { name: 'Automatico' }));
  expect(session.selectMode).toHaveBeenCalledWith('auto');
  act(() => store.set({ selectionMode: 'auto' }));
  expect(screen.queryByRole('radiogroup', { name: 'Ragionamento' })).toBeNull();
});

it('keeps Auto accessible when the current engine has no model catalog', () => {
  store.set({ models: [], model: '' });
  render(<ModelPicker />);
  expect(screen.getByRole('button', { name: 'Scelta di chi risponde' }).hasAttribute('disabled')).toBe(false);
});
