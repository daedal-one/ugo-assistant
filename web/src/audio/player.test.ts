import { afterEach, describe, expect, it, vi } from 'vitest';
import { Player } from './player';

const sources: {stop: ReturnType<typeof vi.fn>; disconnect: ReturnType<typeof vi.fn>; start: ReturnType<typeof vi.fn>; onended: (() => void) | null}[] = [];
class Context {
  state = 'running'; currentTime = 10; destination = {};
  resume = vi.fn(async () => { this.state = 'running'; });
  suspend = vi.fn(async () => { this.state = 'suspended'; });
  createBuffer = vi.fn(() => ({ duration: 1, copyToChannel: vi.fn() }));
  createAnalyser = vi.fn(() => ({ fftSize: 0, connect: vi.fn(), getFloatTimeDomainData: vi.fn() }));
  createGain = vi.fn(() => ({ gain: { value: 1, setValueAtTime: vi.fn() }, connect: vi.fn() }));
  createBufferSource() {
    const source = { buffer: null, connect: vi.fn(), disconnect: vi.fn(), stop: vi.fn(), start: vi.fn(), onended: null };
    sources.push(source); return source;
  }
}
vi.stubGlobal('AudioContext', Context);
const pcm = btoa(String.fromCharCode(...new Uint8Array(new Float32Array([.1, -.1]).buffer)));
afterEach(() => { sources.length = 0; });

describe('speaker interruption', () => {
  it('stops playing and scheduled audio synchronously, rejects stale chunks', async () => {
    const player = new Player(); await player.unlock(); player.stop(1);
    player.enqueue(pcm, 24000, 1); player.enqueue(pcm, 24000, 1);
    player.stop(2);
    expect(sources.every(s => s.stop.mock.calls.length === 1 && s.onended === null)).toBe(true);
    expect(player.enqueue(pcm, 24000, 1)).toBeNull();
    expect(sources).toHaveLength(2);
    expect(player.playing).toBe(false);
    player.enqueue(pcm, 24000, 2);
    expect(player.playing).toBe(true);
  });
  it('resumes a tentative noise without discarding the response', async () => {
    const player = new Player(); await player.unlock();
    player.enqueue(pcm, 24000, 0); player.pause(); player.resume();
    expect(sources[0].stop).not.toHaveBeenCalled();
    expect(player.playing).toBe(true);
    expect(player.context!.state).toBe('running');
  });
});

describe('scheduling for the narrator', () => {
  it('queues the next sentence while the previous one is playing, without an added gap', async () => {
    const player = new Player(); await player.unlock();
    const first = player.enqueue(pcm, 24000, 0)!;
    Object.defineProperty(player.context, 'currentTime', { value: 10.5 });
    const next = player.enqueue(pcm, 24000, 0)!;
    expect(next.start).toBe(first.start + first.duration);
    expect(sources[0].stop).not.toHaveBeenCalled();
    expect(sources[1].start).toHaveBeenCalledWith(11.02);
  });

  it('reports when each chunk starts and how long it lasts, back to back', async () => {
    const player = new Player(); await player.unlock();
    expect(player.enqueue(pcm, 24000, 0)).toEqual({ start: 10.02, duration: 1 });
    expect(player.enqueue(pcm, 24000, 0)).toEqual({ start: 11.02, duration: 1 });
    expect(sources[1].start).toHaveBeenCalledWith(11.02);
  });
});
