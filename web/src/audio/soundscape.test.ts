import { afterEach, describe, expect, it, vi } from 'vitest';
import { Soundscape } from './soundscape';
import type { Avatar } from '../core/avatars';

export const lia: Avatar = {
  version: 1, id: 'lia', name: 'Maestra Lia',
  appearance: { portrait: 'lia.png', states: {}, scale: 1, position_x: 50, position_y: 50, motion: true },
  welcome: ['Buongiorno.', 'Oggi impariamo.'], composer_placeholder: 'Oppure scriva a Maestra Lia…',
  voice: { model: 'omnivoice', denoise: 'off', profile: 'lia', speed: 1, pitch: 0, vocal_tags: false },
  music: { asset: 'tema.mp3', volume: .22, speech_volume: .055, loop: true, fade_ms: 700 }, effects: {},
};
const prefs = { music_enabled: true, effects_enabled: true };
const flush = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
function setup() {
  const sources: any[] = [], gains: any[] = [];
  const context = {
    currentTime: 20,
    decodeAudioData: vi.fn(async () => ({ duration: 3 })),
    createBufferSource: () => {
      const source = { buffer: null, loop: false, connect: vi.fn(), start: vi.fn(), stop: vi.fn(), disconnect: vi.fn(), onended: null };
      sources.push(source); return source;
    },
    createGain: () => {
      const gain = { gain: { value: 0, cancelScheduledValues: vi.fn(), setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn() }, connect: vi.fn(), disconnect: vi.fn() };
      gains.push(gain); return gain;
    },
  };
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(4) })));
  const notice = vi.fn();
  const sounds = new Soundscape(() => context as unknown as AudioContext, () => ({} as AudioNode), notice);
  return { sounds, sources, gains, context, notice };
}
afterEach(() => vi.unstubAllGlobals());

describe('avatar music lifecycle', () => {
  it('starts before speech, ducks on the audio clock once, and fades at audible completion', async () => {
    const { sounds, sources, gains } = setup();
    sounds.begin(lia, prefs); await flush();
    expect(sources[0].start).toHaveBeenCalledWith();
    expect(sources[0].loop).toBe(true);
    expect(gains[0].gain.linearRampToValueAtTime).toHaveBeenLastCalledWith(.22, 20.7);
    sounds.speech(21.02);
    expect(gains[0].gain.setValueAtTime).toHaveBeenLastCalledWith(0, 21.02);
    expect(gains[0].gain.linearRampToValueAtTime).toHaveBeenLastCalledWith(.055, 21.2);
    const ramps = gains[0].gain.linearRampToValueAtTime.mock.calls.length;
    sounds.speech(24); // Later sentences never restart or raise the bed.
    expect(gains[0].gain.linearRampToValueAtTime).toHaveBeenCalledTimes(ramps);
    expect(sources).toHaveLength(1);
    sounds.finish();
    expect(sources[0].stop).toHaveBeenCalledWith(20.7);
  });

  it('stops every source immediately and rejects music that finishes loading after cancellation', async () => {
    const { sounds, sources } = setup();
    sounds.begin(lia, prefs); await flush(); sounds.cancel();
    expect(sources[0].stop).toHaveBeenCalledWith();
    expect(sounds.playing).toBe(false);
    const next = setup();
    let release!: (value: ArrayBuffer) => void;
    vi.stubGlobal('fetch', async () => ({ ok: true, arrayBuffer: () => new Promise<ArrayBuffer>(r => { release = r; }) }));
    next.sounds.begin(lia, prefs); await flush(); next.sounds.stop();
    release(new ArrayBuffer(4)); await flush();
    expect(next.sources).toHaveLength(0);
  });

  it('holds music for approvals and resumes at the current speech level', async () => {
    const { sounds, gains, sources } = setup();
    sounds.begin(lia, prefs); await flush(); sounds.speech(20);
    sounds.hold(true);
    expect(gains[0].gain.linearRampToValueAtTime).toHaveBeenLastCalledWith(0, 20.12);
    sounds.hold(false);
    expect(gains[0].gain.linearRampToValueAtTime).toHaveBeenLastCalledWith(.055, 20.12);
    expect(sources).toHaveLength(1);
  });

  it('disables music independently and reports unavailable assets without blocking the turn', async () => {
    const { sounds, sources, notice } = setup();
    sounds.begin(lia, { ...prefs, music_enabled: false }); await flush();
    expect(sources).toHaveLength(0);
    vi.stubGlobal('fetch', async () => ({ ok: false }));
    sounds.begin(lia, prefs); await flush();
    expect(notice).toHaveBeenCalledOnce();
    expect(sources).toHaveLength(0);
  });

  it('does not play a late opening effect over speech or after completion', async () => {
    const { sounds, sources } = setup();
    let release!: (value: ArrayBuffer) => void;
    vi.stubGlobal('fetch', async () => ({ ok: true, arrayBuffer: () => new Promise<ArrayBuffer>(r => { release = r; }) }));
    sounds.begin({ ...lia, music: null, effects: { response_start: { asset: 'opening.wav', volume: .5 } } }, prefs);
    await flush(); sounds.speech(20); sounds.finish(); release(new ArrayBuffer(4)); await flush();
    expect(sources).toHaveLength(0);
  });
});
