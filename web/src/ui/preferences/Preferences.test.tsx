// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { saveAvatars, type AvatarLibrary } from '../../core/avatars';
import { store } from '../../core/store';
import { Preferences } from './Preferences';

const session = vi.hoisted(() => ({
  applyAvatars: vi.fn(), audioPreferences: vi.fn(), stopVoice: vi.fn(), readAloud: vi.fn(), tryAvatar: vi.fn(),
}));
vi.mock('../../core/session', () => ({ session }));
vi.mock('../../core/avatars', async original => ({
  ...await original<typeof import('../../core/avatars')>(),
  saveAvatars: vi.fn(async (library: AvatarLibrary) => structuredClone(library)),
}));

const library: AvatarLibrary = {
  version: 1, selected: 'ugo', music_enabled: true, effects_enabled: true,
  avatars: ['ugo', 'lia'].map(id => ({
    version: 1, id, name: id === 'ugo' ? 'Ugo' : 'Maestra Lia',
    welcome: ['Buongiorno', 'Mi dica.'], composer_placeholder: 'Scriva qui…',
    appearance: { portrait: 'ugo.png', states: {}, scale: 1, position_x: 50, position_y: 50, motion: true },
    voice: { model: 'omnivoice', denoise: 'off', profile: 'ugo', speed: 1, pitch: 0, vocal_tags: false },
    music: null, effects: {},
  })),
};
const models = [
  { id: 'omnivoice', parameters: '0,6B (backbone Qwen3)', format: 'MLX / Safetensors', quantization: '4 bit, gruppi 64 · codec BF16', downloadedBytes: 759103533 },
  { id: 'qwen-1.7b', parameters: '1,7B (modello Base)', format: 'MLX / Safetensors', quantization: '4 bit, gruppi 64 · codec FP32', downloadedBytes: 2336076686 },
];

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); this.dispatchEvent(new Event('close')); };
  HTMLElement.prototype.showPopover = function () { this.style.display = 'grid'; };
  HTMLElement.prototype.hidePopover = function () { this.style.removeProperty('display'); };
  session.applyAvatars.mockImplementation(library => store.set({ avatars: library }));
  store.set({ settings: true, connected: true, avatars: structuredClone(library) });
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ profiles: [], models }) })));
});
afterEach(() => { cleanup(); store.reset(); vi.clearAllMocks(); vi.unstubAllGlobals(); });

it('shows avatar tabs within one preferences dialog and discards unsaved edits on close', () => {
  render(<Preferences />);
  const dialog = screen.getByRole('dialog', { name: 'Preferenze' });
  expect(within(dialog).queryByRole('textbox', { name: 'Nome' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /^Maestra Lia/ }));
  expect(screen.getAllByRole('dialog')).toHaveLength(1);
  expect(screen.getAllByRole('tab').map(tab => tab.textContent)).toEqual(['Personaggio', 'Aspetto', 'Voce', 'Suoni']);
  expect(store.get().avatars!.selected).toBe('ugo');
  fireEvent.change(screen.getByRole('textbox', { name: 'Nome' }), { target: { value: 'Prova' } });
  act(() => store.set({ trying: true }));
  fireEvent.click(screen.getByRole('button', { name: 'Chiudi preferenze' }));
  expect(session.stopVoice).toHaveBeenCalledOnce();
  expect(session.audioPreferences).toHaveBeenCalledWith(library);
  expect(saveAvatars).not.toHaveBeenCalled();
  expect(store.get().settings).toBe(false);
  act(() => store.set({ settings: true }));
  expect((screen.getByRole('textbox', { name: 'Nome' }) as HTMLInputElement).value).toBe('Ugo');
});

it('saves the explicit avatar selection and common sound preferences together', async () => {
  render(<Preferences />);
  fireEvent.click(screen.getByRole('button', { name: /^Maestra Lia/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Usa questo avatar' }));
  fireEvent.click(screen.getByRole('tab', { name: 'Suoni' }));
  fireEvent.click(screen.getByRole('switch', { name: 'Musica attiva' }));
  expect(store.get().avatars!.selected).toBe('ugo');
  expect(session.audioPreferences).toHaveBeenCalledWith({ ...library, selected: 'lia', music_enabled: false });
  fireEvent.click(screen.getByRole('button', { name: 'Salva' }));
  await waitFor(() => expect(store.get().avatars!.selected).toBe('lia'));
  expect(saveAvatars).toHaveBeenCalledWith({ ...library, selected: 'lia', music_enabled: false });
});

it('keeps saved settings and displays a save error', async () => {
  vi.mocked(saveAvatars).mockRejectedValueOnce(new Error('Salvataggio non riuscito.'));
  render(<Preferences />);
  fireEvent.click(screen.getByRole('button', { name: /^Maestra Lia/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Usa questo avatar' }));
  fireEvent.click(screen.getByRole('button', { name: 'Salva' }));
  await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Salvataggio non riuscito.'));
  expect(store.get().avatars).toEqual(library);
  expect(session.applyAvatars).not.toHaveBeenCalled();
  expect((screen.getByRole('button', { name: 'Salva' }) as HTMLButtonElement).disabled).toBe(false);
});

it('previews the opened avatar without saving or putting it in use', async () => {
  render(<Preferences />);
  fireEvent.click(screen.getByRole('button', { name: /^Maestra Lia/ }));
  fireEvent.click(screen.getByRole('tab', { name: 'Voce' }));
  fireEvent.change(screen.getByRole('slider', { name: 'Velocità' }), { target: { value: '.9' } });
  fireEvent.click(screen.getByRole('button', { name: 'Prova avatar' }));
  await waitFor(() => expect(session.tryAvatar).toHaveBeenCalled());
  expect(session.tryAvatar.mock.calls[0][0]).toMatchObject({ id: 'lia', voice: { speed: .9 } });
  expect(store.get().avatars).toEqual(library);
  expect(saveAvatars).not.toHaveBeenCalled();
});

it('offers vocal sounds only for OmniVoice and retains the choice across models', () => {
  render(<Preferences />);
  fireEvent.click(screen.getByRole('button', { name: /^Ugo/ }));
  fireEvent.click(screen.getByRole('tab', { name: 'Voce' }));
  expect(screen.queryByRole('slider', { name: 'Espressività' })).toBeNull();
  expect((screen.getByRole('radio', { name: /^OmniVoice/ }) as HTMLInputElement).checked).toBe(true);
  const sounds = screen.getByRole('switch', { name: 'Risate e sospiri nella voce' }) as HTMLInputElement;
  fireEvent.click(sounds);
  fireEvent.click(screen.getByRole('radio', { name: /^Qwen3-TTS/ }));
  expect(sounds.disabled).toBe(true);
  expect(sounds.checked).toBe(false);
  fireEvent.click(screen.getByRole('radio', { name: /^OmniVoice/ }));
  expect(sounds.disabled).toBe(false);
  expect(sounds.checked).toBe(true);
});

it('supports keyboard navigation between avatar tabs', () => {
  render(<Preferences />);
  fireEvent.click(screen.getByRole('button', { name: /^Ugo/ }));
  fireEvent.keyDown(screen.getByRole('tab', { name: 'Personaggio' }), { key: 'ArrowRight' });
  expect(screen.getByRole('tab', { name: 'Aspetto' }).getAttribute('aria-selected')).toBe('true');
  expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'Aspetto' }));
  fireEvent.keyDown(screen.getByRole('tab', { name: 'Aspetto' }), { key: 'ArrowLeft' });
  expect(screen.getByRole('tab', { name: 'Personaggio' }).getAttribute('aria-selected')).toBe('true');
});

it('shows each model’s metadata on hover without changing the selected model', async () => {
  render(<Preferences />);
  fireEvent.click(screen.getByRole('button', { name: /^Ugo/ }));
  fireEvent.click(screen.getByRole('tab', { name: 'Voce' }));
  await screen.findByRole('button', { name: 'Dettagli di OmniVoice' });
  expect(screen.queryByRole('tooltip')).toBeNull();
  const omni = screen.getByRole('radio', { name: /^OmniVoice/ }) as HTMLInputElement;
  fireEvent.pointerOver(omni);
  const details = screen.getByRole('tooltip', { name: 'Dettagli di OmniVoice' });
  expect(details.textContent).toContain('0,6B (backbone Qwen3)');
  expect(details.textContent).toContain('MLX / Safetensors');
  expect(details.textContent).toContain('4 bit, gruppi 64 · codec BF16');
  expect(details.textContent).toContain('759,1 MB');
  const qwen = screen.getByRole('radio', { name: /^Qwen3-TTS/ }) as HTMLInputElement;
  fireEvent.pointerOver(qwen);
  expect(details.textContent).toContain('1,7B (modello Base)');
  expect(details.textContent).toContain('4 bit, gruppi 64 · codec FP32');
  expect(details.textContent).toContain('2,34 GB');
  expect(omni.checked).toBe(true);
  expect(qwen.checked).toBe(false);
});

it('does not invent a download size when the model files are unavailable', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ profiles: [], models: models.map(model => ({ ...model, downloadedBytes: null })) }) })));
  render(<Preferences />);
  fireEvent.click(screen.getByRole('button', { name: /^Ugo/ }));
  fireEvent.click(screen.getByRole('tab', { name: 'Voce' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Dettagli di OmniVoice' }));
  expect(await screen.findByText('Non disponibile')).toBeTruthy();
});

it('opens model details on keyboard focus and consumes Escape without closing preferences', async () => {
  render(<Preferences />);
  fireEvent.click(screen.getByRole('button', { name: /^Ugo/ }));
  fireEvent.click(screen.getByRole('tab', { name: 'Voce' }));
  await screen.findByRole('button', { name: 'Dettagli di OmniVoice' });
  const radio = screen.getByRole('radio', { name: /^OmniVoice/ });
  fireEvent.focus(radio);
  const tooltip = screen.getByRole('tooltip', { name: 'Dettagli di OmniVoice' });
  expect(radio.getAttribute('aria-describedby')).toBe(tooltip.id);
  const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
  act(() => radio.dispatchEvent(escape));
  expect(escape.defaultPrevented).toBe(true);
  expect(screen.queryByRole('tooltip')).toBeNull();
  expect(screen.getByRole('dialog', { name: 'Preferenze' }).hasAttribute('open')).toBe(true);
});

it('toggles details by tapping the information button and dismisses them on an outside press', async () => {
  render(<Preferences />);
  fireEvent.click(screen.getByRole('button', { name: /^Ugo/ }));
  fireEvent.click(screen.getByRole('tab', { name: 'Voce' }));
  const info = await screen.findByRole('button', { name: 'Dettagli di Qwen3-TTS' });
  fireEvent.click(info);
  expect(screen.getByRole('tooltip', { name: 'Dettagli di Qwen3-TTS' })).toBeTruthy();
  expect((screen.getByRole('radio', { name: /^OmniVoice/ }) as HTMLInputElement).checked).toBe(true);
  fireEvent.click(info);
  expect(screen.queryByRole('tooltip')).toBeNull();
  fireEvent.click(info);
  fireEvent.pointerDown(screen.getByRole('slider', { name: 'Velocità' }));
  expect(screen.queryByRole('tooltip')).toBeNull();
  fireEvent.click(info);
  fireEvent.blur(info, { relatedTarget: screen.getByRole('slider', { name: 'Velocità' }) });
  await waitFor(() => expect(screen.queryByRole('tooltip')).toBeNull());
});
