import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Microphone, pcmBase64 } from './microphone';

const engine = vi.hoisted(() => ({
  options: {} as Record<string, (...args: never[]) => void>,
  listening: false,
  start: vi.fn(async () => { engine.listening = true; }),
  pause: vi.fn(async () => { engine.listening = false; }),
  destroy: vi.fn(async () => { engine.listening = false; }),
}));
vi.mock('@ricky0123/vad-web', () => ({ MicVAD: { new: vi.fn(async options => { engine.options = options; return engine; }) } }));
const track = { stop: vi.fn(), getSettings: () => ({ echoCancellation: true }), addEventListener: vi.fn() };
const stream = { getTracks: () => [track], getAudioTracks: () => [track] };
const getUserMedia = vi.fn(async () => stream);
const callbacks = () => ({ tentative: vi.fn(), misfire: vi.fn(), speech: vi.fn(), end: vi.fn(), level: vi.fn(), disconnected: vi.fn() });
beforeEach(() => {
  vi.clearAllMocks(); engine.listening = false;
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });
});
afterEach(() => { vi.unstubAllGlobals(); });

it('stops capture and ignores VAD events after switching conversation', async () => {
  const events = callbacks(); const mic = new Microphone(events);
  await mic.start();
  engine.options.onSpeechStart(); engine.options.onSpeechRealStart();
  expect(events.tentative).toHaveBeenCalledOnce(); expect(events.speech).toHaveBeenCalledOnce();
  await mic.stop();
  engine.options.onSpeechStart(); engine.options.onSpeechRealStart(); engine.options.onSpeechEnd();
  expect(events.speech).toHaveBeenCalledOnce(); expect(events.end).not.toHaveBeenCalled();
  expect(track.stop).toHaveBeenCalledOnce(); expect(mic.active).toBe(false);
});

it('reacquires the stream when microphone is restarted', async () => {
  const mic = new Microphone(callbacks());
  await mic.start(); await mic.stop(); await mic.start();
  expect(getUserMedia).toHaveBeenCalledTimes(2); expect(engine.start).toHaveBeenCalledTimes(2);
  expect(mic.active).toBe(true); expect(mic.echoCancellation).toBe(true);
  await mic.stop();
});

it('leaves microphone inactive when permission is refused', async () => {
  getUserMedia.mockRejectedValueOnce(new DOMException('Permission denied', 'NotAllowedError'));
  const mic = new Microphone(callbacks());
  await expect(mic.start()).rejects.toThrow('Permission denied');
  expect(mic.active).toBe(false); expect(engine.start).not.toHaveBeenCalled();
});

it('keeps resumed speech samples in order and enforces the message limit', () => {
  const encoded = pcmBase64([new Float32Array([.25]), new Float32Array([-.5])]);
  const bytes = Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
  expect([...new Float32Array(bytes.buffer)]).toEqual([.25, -.5]);
  expect(() => pcmBase64([new Float32Array(16000 * 60 + 1)])).toThrow('supera un minuto');
});
