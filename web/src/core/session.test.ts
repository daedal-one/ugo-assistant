// @vitest-environment jsdom
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { Transcript, type Message } from './transcript';

// No real audio: player and microphone are fakes, the socket records what is sent.
vi.mock('../audio/player', () => ({
  Player: class { playing = false; context = null; onChange = () => {}; async unlock() {} stop() {} resume() {} pause() {} enqueue() { return null; } level() { return 0; } setVolume() {} },
}));
vi.mock('../audio/microphone', () => ({ Microphone: class { active = false; async start() {} async stop() {} }, pcmBase64: () => '' }));

const sockets: FakeSocket[] = [];
class FakeSocket {
  static OPEN = 1;
  readyState = 1;
  sent: object[] = [];
  onmessage?: (event: { data: string }) => void;
  onclose?: () => void;
  constructor() { sockets.push(this); }
  send(data: string) { this.sent.push(JSON.parse(data)); }
}

beforeAll(() => {
  const saved = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => saved.set(key, value),
    removeItem: (key: string) => saved.delete(key),
    clear: () => saved.clear(),
  });
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  vi.stubGlobal('requestAnimationFrame', () => 0);
  vi.stubGlobal('WebSocket', FakeSocket);
  vi.stubGlobal('fetch', async () => ({ ok: true, json: async () => ({ ready: true, error: null }) }));
});

describe('session', () => {
  it('defaults to Auto despite legacy saved manual model and high effort', async () => {
    const { Session } = await import('./session');
    const { store } = await import('./store');
    localStorage.clear();
    localStorage.setItem('ugo.model', 'old-model');
    localStorage.setItem('ugo.effort', 'high');
    const local = new Session();
    const count = sockets.length;
    local.start();
    await vi.waitFor(() => expect(sockets.length).toBe(count + 1));
    const socket = sockets.at(-1)!;
    const receive = (data: object) => socket.onmessage!({ data: JSON.stringify(data) });
    receive({ type: 'hello', engines: [{ id: 'codex', available: true }], engine: 'codex', workspace: '/tmp' });
    expect(socket.sent.at(-1)).toMatchObject({ type: 'open', mode: 'auto' });
    receive({ type: 'engine', engine: 'claude', models: [{ model: 'native', isDefault: true, supportedReasoningEfforts: [{ reasoningEffort: 'low' }] }],
      model: 'native', effort: 'low', mode: 'auto', account: 'Claude', selection: { family: 'creative_writing' } });
    expect(socket.sent.some((m: any) => m.type === 'configure')).toBe(false);
    expect(store.get()).toMatchObject({ selectionMode: 'auto', engine: 'claude', model: 'native', effort: 'low' });
    expect(localStorage.getItem('ugo.effort')).toBe('high');
    store.reset();
    localStorage.clear();
    sockets.splice(count, 1);
  });

  it('replays an answer on a new generation, with its raw text, even with reading aloud off', async () => {
    const { session } = await import('./session');
    const { store } = await import('./store');
    session.start();
    await vi.waitFor(() => expect(sockets).toHaveLength(1));
    const socket = sockets[0];
    socket.onmessage!({ data: JSON.stringify({ type: 'opened' }) });
    store.set({ readAloud: false });

    let messages: Message[] = [];
    const answer = new Transcript(m => { messages = m; });
    answer.history([{ id: 'a1', type: 'agentMessage', text: '[[open a.ts]] Ecco.' }]);
    await session.replay(messages[0] as Extract<Message, { role: 'ugo' }>);
    expect(socket.sent.slice(-2)).toEqual([{ type: 'begin', generation: 1 }, { type: 'replay', generation: 1, text: '[[open a.ts]] Ecco.' }]);
    expect(store.get()).toMatchObject({ replaying: { id: 'a1', from: 0 }, state: 'speaking' });

    session.stop();   // «Si fermi», as for a reply
    expect(socket.sent.at(-1)).toEqual({ type: 'begin', generation: 2 });
    expect(store.get().replaying).toBeNull();
  });
});
