// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AvatarLibrary } from './avatars';
const sounds = vi.hoisted(() => ({ begin: vi.fn(), speech: vi.fn(), finish: vi.fn(), cancel: vi.fn(), hold: vi.fn(), stop: vi.fn(), preferences: vi.fn(), preload: vi.fn(), playing: false }));
vi.mock('../audio/soundscape', () => ({ Soundscape: class { constructor() { return sounds; } } }));
vi.mock('../audio/microphone', () => ({ Microphone: class { active = false; async start() {} async stop() {} }, pcmBase64: () => '' }));
vi.mock('../audio/player', () => ({ Player: class {
  playing = false; context = { currentTime: 10 }; onChange = (_playing: boolean) => {}; onStart = (_start: number) => {};
  async unlock() {} resume() {} pause() {} level() { return 0; } setVolume() {}
  stop() { this.playing = false; this.onChange(false); }
  enqueue() { this.playing = true; this.onStart(10.02); this.onChange(true); return { start: 10.02, duration: 1 }; }
} }));
import { Session } from './session';
import { store } from './store';
const library: AvatarLibrary = { version: 1, selected: 'lia', music_enabled: true, effects_enabled: true, avatars: [{
  version: 1, id: 'lia', name: 'Maestra Lia', appearance: { portrait: 'lia.png', states: {}, scale: 1, position_x: 50, position_y: 50, motion: true },
  welcome: ['Buongiorno.', 'Oggi impariamo.'], composer_placeholder: 'Oppure scriva a Maestra Lia…',
  voice: { model: 'omnivoice', denoise: 'off', profile: 'lia', speed: 1, pitch: 0, vocal_tags: false }, music: null, effects: {},
}] };
let socket: FakeSocket, frame: () => void;
class FakeSocket {
  static OPEN = 1; readyState = 1; sent: any[] = []; onmessage?: (event: { data: string }) => void;
  constructor() { socket = this; }
  send(text: string) { this.sent.push(JSON.parse(text)); }
  emit(event: object) { this.onmessage?.({ data: JSON.stringify(event) }); }
}
beforeEach(() => {
  vi.clearAllMocks(); store.reset();
  vi.stubGlobal('WebSocket', FakeSocket);
  vi.stubGlobal('requestAnimationFrame', (fn: () => void) => { frame = fn; return 1; });
  vi.stubGlobal('fetch', async (url: string) => ({ ok: true, json: async () => url === '/api/avatars' ? structuredClone(library) : { ready: true } }));
});
async function setup() {
  const session = new Session(); session.start();
  await vi.waitFor(() => expect(socket.onmessage).toBeDefined());
  store.set({ connected: true, context: { id: 'thread', name: 'Test', cwd: '/tmp', projectId: null } });
  return session;
}
describe('avatar integration with conversation playback', () => {
  it('starts music once after transcription and finishes only after speech drains', async () => {
    const session = await setup();
    await session.sendText('Ciao');
    expect(socket.sent.at(-1).voice.profile).toBe('lia');
    socket.emit({ type: 'state', state: 'transcribing', generation: 1 });
    expect(sounds.begin).not.toHaveBeenCalled();
    socket.emit({ type: 'state', state: 'thinking', generation: 1 });
    socket.emit({ type: 'state', state: 'thinking', generation: 1 });
    expect(sounds.begin).toHaveBeenCalledTimes(1);
    socket.emit({ type: 'audio', audio: 'pcm', sampleRate: 24000, generation: 1 });
    expect(sounds.speech).toHaveBeenCalledWith(10.02);
    socket.emit({ type: 'complete', generation: 1 });
    expect(sounds.finish).not.toHaveBeenCalled();
    Object.defineProperty(session.player, 'playing', { value: false, writable: true });
    session.player.onChange(false); frame();
    expect(sounds.finish).toHaveBeenCalledOnce();
    expect(store.get().activeAvatar).toBeNull();
  });
  it('freezes appearance and voice, stops all sounds and discards old events', async () => {
    const session = await setup(); await session.sendText('Ciao');
    const active = store.get().activeAvatar!;
    const changed = structuredClone(library); changed.avatars[0].name = 'Changed'; changed.avatars[0].voice.profile = 'other';
    session.applyAvatars(changed);
    expect(store.get().activeAvatar).toBe(active);
    expect(active.name).toBe('Maestra Lia');
    socket.emit({ type: 'state', state: 'thinking', generation: 1 });
    expect(sounds.begin.mock.calls.at(-1)?.[0].voice.profile).toBe('lia');
    session.stop(); expect(sounds.cancel).toHaveBeenCalled();
    sounds.begin.mockClear();
    socket.emit({ type: 'state', state: 'thinking', generation: 1 });
    expect(sounds.begin).not.toHaveBeenCalled();
  });
  it('pauses music until every approval has been answered', async () => {
    const session = await setup(); await session.sendText('Ciao');
    socket.emit({ type: 'request', request: { id: 1 }, generation: 1 });
    socket.emit({ type: 'request', request: { id: 2 }, generation: 1 });
    session.answer(1, { decision: 'accept' }); expect(sounds.hold).toHaveBeenLastCalledWith(true);
    session.answer(2, { decision: 'accept' }); expect(sounds.hold).toHaveBeenLastCalledWith(false);
  });
  it('drops an approval the engine withdraws, and resumes music when none is left', async () => {
    const session = await setup(); await session.sendText('Ciao');
    socket.emit({ type: 'request', request: { id: 1 }, generation: 1 });
    socket.emit({ type: 'request_withdrawn', id: 1, generation: null });
    expect(store.get().requests).toEqual([]);
    expect(sounds.hold).toHaveBeenLastCalledWith(false);
  });
  it('previews an unsaved avatar without saving or submitting a model turn, and cancels the delayed preview', async () => {
    vi.useFakeTimers();
    try {
      const session = new Session(); session.start(); await vi.advanceTimersByTimeAsync(0);
      store.set({ connected: true });
      const draft = structuredClone(library); draft.avatars[0].voice.pitch = -2;
      const pending = session.tryAvatar(draft.avatars[0], draft);
      await vi.advanceTimersByTimeAsync(0); session.stopVoice();
      await vi.advanceTimersByTimeAsync(1600); await pending;
      expect(socket.sent.some(m => m.type === 'preview' || m.type === 'text')).toBe(false);
      expect(store.get().avatars?.avatars[0].voice.pitch).toBe(0);
    } finally { vi.useRealTimers(); }
  });
});
