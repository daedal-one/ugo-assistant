import { flushSync } from 'react-dom';
import { NEW_THREAD, read, why, type Context, type EngineInfo, type History, type Project, type Selection, type SelectionMode, type ServerEvent } from './api';
import { lowestEffort } from './effort';
import { settled, take } from './attachments';
import { Microphone, pcmBase64 } from '../audio/microphone';
import { moving } from '../ui/motion';
import { Player } from '../audio/player';
import { Soundscape } from '../audio/soundscape';
import { loadAvatars, selectedAvatar, type Avatar, type AvatarLibrary } from './avatars';
import type { State } from '../ui/presence';
import { store } from './store';
import { replayFrom } from './replay';
import { Transcript, type Message } from './transcript';
import type { View } from '../stage/cues';
import { Director } from '../stage/director';
import { Narrator } from '../stage/narrator';

/** Coordinates the browser session: socket, voice, listening, transcript and stage. Components read the store. */
export class Session {
  readonly player = new Player();
  readonly soundscape = new Soundscape(() => this.player.context, () => this.player.destination, message => this.notice(message));
  private avatar: Avatar | null = null;
  private responseActive = false;
  private soundStarted = false;
  private avatarReady: Promise<void> = Promise.resolve();
  readonly director = new Director(message => this.notice(message));
  private transcript = new Transcript(messages => store.set({ messages }));
  private narrator = new Narrator(() => this.player.context?.currentTime ?? 0, {
    block: board => this.director.define(board),
    sentence: words => { store.set(s => ({ sub: { id: s.sub.id + 1, words, said: 0 } })); this.director.sentence(); },
    word: () => store.set(s => ({ sub: { ...s.sub, said: s.sub.said + 1 }, regia: { ...s.regia, said: s.regia.said + 1 } })),
    fire: (cue, index) => {
      this.director.cue(cue);
      store.set(s => ({ regia: { ...s.regia, fired: index + 1 } }));
      const view = this.transcript.cueView(this.generation, index);
      if (view !== undefined) store.stage({ view });
    },
  });
  private microphone = new Microphone({
    tentative: () => this.player.pause(),
    misfire: () => { this.player.resume(); this.rest(); },
    speech: () => { this.speaking = true; this.interrupt(); this.player.resume(); this.show('listening'); },
    end: audio => void this.submitAudio(audio),
    level: value => { this.heard = value; },
    disconnected: () => { void this.stopMic(); this.notice('Il microfono si è scollegato. Lo ricolleghi e riaccenda la voce.'); },
  });
  private socket: WebSocket | null = null;
  private generation = 0;
  private busy = false;
  private speaking = false;
  private previewing = false;
  private done = false;            // the turn ended with a reply: the stamp drops when returning to rest
  private heard = 0;               // speech probability of the last microphone frame
  private item: string | null = null;
  private pendingAudio: Float32Array[] = [];
  private historyRequest: AbortController | null = null;
  private sending = false;         // a typed message is waiting for its attachments: prevents duplicate sends
  private origin: HTMLElement | null = null;   // the title chosen in the palette, which flies to its place

  start() {
    this.avatarReady = loadAvatars().then(library => { if (Array.isArray(library.avatars)) this.applyAvatars(library); }, error => this.notice(why(error)));
    this.player.onStart = start => this.soundscape.speech(start);
    this.player.onChange = playing => { if (playing && !this.speaking) this.show('speaking'); else this.rest(); };
    const volume = Number(localStorage.getItem('ugo.volume') ?? 1);
    if (volume >= 0 && volume <= 1) this.volume(volume);
    const frame = () => {
      this.narrator.tick();
      this.finishPlayback();
      const playing = this.busy || this.player.playing || this.narrator.pending || this.soundscape.playing;
      if (playing !== store.get().playing) store.set({ playing });
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
    void this.connect();
  }

  level(state: State) { return state === 'listening' ? this.heard * .7 : state === 'speaking' ? this.player.level() : 0; }

  toggleMic() { void (this.microphone.active ? this.stopMic() : this.startMic()); }

  // «Si fermi» interrupts the reply; the stage stays as it is.
  stop() {
    if (store.get().switching) return;
    this.interrupt(); this.player.resume(); this.rest();
  }

  async sendText(text: string) {
    const context = store.get().context;
    if (!text.trim() || !this.available() || !context || this.sending) return false;
    this.sending = true;
    try {
      await this.player.unlock();
      await this.avatarReady;
      await settled();
      if (!this.available() || store.get().context !== context) return false;
      this.interrupt(); this.pendingAudio = [];
      this.turn(); this.show('thinking');
      this.send({ type: 'text', generation: this.generation, text: text.trim(), files: take(), voice: this.avatar?.voice });
      return true;
    } catch (error) { this.notice(why(error)); return false; }
    finally { this.sending = false; }
  }

  async select(selection?: Selection, origin?: HTMLElement) {
    if (store.get().switching || !store.get().connected) return;
    this.origin = origin ?? null;
    store.set({ switching: true }); this.show('switching');
    this.historyRequest?.abort();
    try {
      await this.stopMic();
      this.send({ type: selection ? 'select' : 'new', generation: this.generation, ...selection });
    } catch (error) { this.selectionFailed(why(error)); }
  }

  async loadOlder() {
    const { context, older } = store.get();
    if (!context?.id || !older.cursor || store.get().switching) return;
    store.set({ older: { ...older, loading: true } });
    const request = this.historyRequest = new AbortController();
    try {
      const page = await read<History>(`/api/threads/${encodeURIComponent(context.id)}/history?${new URLSearchParams({ cursor: older.cursor, engine: store.get().engine })}`, request.signal);
      if (store.get().context !== context || request.signal.aborted) return;
      this.transcript.history(page.items, true);
      store.set({ older: { cursor: page.nextCursor, loading: false } });
    } catch (error) {
      if (!request.signal.aborted) { this.notice(why(error)); store.set({ older: { ...older, loading: false } }); }
    }
  }

  configure(model: string, effort: string) {
    store.set({ model, effort, selectionMode: 'manual', autoSelection: null });
    this.send({ type: 'configure', model, effort });
    this.remember('model', model);
    this.remember('effort', effort);
    localStorage.setItem('ugo.selectionMode', 'manual');
  }

  selectMode(mode: SelectionMode) {
    if (!this.available()) return;
    this.send({ type: 'selection', mode });
  }

  /** Another engine answers: its last conversation reopens, if there is one. */
  async chooseEngine(engine: string) {
    const { switching, connected } = store.get();
    if (switching || !connected) return;
    if (engine === store.get().engine) { this.selectMode('manual'); return; }
    store.set({ switching: true }); this.show('switching');
    this.historyRequest?.abort();
    try {
      await this.stopMic();
      this.send({ type: 'engine', engine, generation: this.generation, threadId: this.remembered('thread', engine) });
    } catch (error) { this.selectionFailed(why(error)); }
  }

  // Choices are remembered per engine; Codex keeps the keys used before.
  private key(name: string, engine = store.get().engine) {
    return engine === 'codex' ? `ugo.${name}` : `ugo.${engine}.${name}`;
  }
  private remembered(name: string, engine?: string) { return localStorage.getItem(this.key(name, engine)); }
  private remember(name: string, value: string | null) {
    if (value) localStorage.setItem(this.key(name), value); else localStorage.removeItem(this.key(name));
  }

  // The remembered model and effort are restored only if the engine still offers them.
  private applyEngine({ engine, models, model, effort: selectedEffort, account, mode, selection, restoreManual }: EngineInfo) {
    if (engine !== store.get().engine) store.set({ projects: [] });
    store.set({ engine, models, selectionMode: mode, autoSelection: selection,
      model: model ?? '', effort: selectedEffort ?? '', account: account ? `Collegato con il suo ${account}` : '' });
    localStorage.setItem('ugo.engine', engine);
    localStorage.setItem('ugo.selectionMode', mode);
    if (mode === 'auto' || !restoreManual) return;  // Routing/catalog updates never restore preferences.
    const saved = this.remembered('model');
    const chosen = models.some(m => m.model === saved) ? saved! : model ?? '';
    const efforts = models.find(m => m.model === chosen)?.supportedReasoningEfforts.map(e => e.reasoningEffort) ?? [];
    const effort = this.remembered('effort');
    if (chosen) this.configure(chosen, effort && efforts.includes(effort) ? effort : lowestEffort(models.find(m => m.model === chosen)));
  }

  answer(id: number | string, reply: object) {
    this.send({ type: 'answer', id, ...reply });
    store.set(s => ({ requests: s.requests.filter(r => r.id !== id) }));
    this.soundscape.hold(store.get().requests.length > 0);
  }

  applyAvatars(library: AvatarLibrary) {
    store.set({ avatars: library });
    this.audioPreferences(library);
    const selected = selectedAvatar(library);
    if (selected) this.soundscape.preload(selected);
  }

  audioPreferences(prefs: AvatarLibrary) {
    this.soundscape.preferences(prefs);
  }

  async tryAvatar(avatar: Avatar, library: AvatarLibrary) {
    if (!store.get().connected || store.get().switching) throw new Error('Attenda il collegamento a Ugo.');
    await this.player.unlock();
    this.interrupt(); this.player.resume();
    this.turn(true, avatar);
    this.previewing = true; store.set({ trying: true });
    this.soundStarted = true;
    this.soundscape.begin(this.avatar, library);
    this.show('thinking');
    const generation = this.generation;
    await new Promise(resolve => setTimeout(resolve, 1600));
    if (generation === this.generation && this.previewing) this.send({ type: 'preview', generation, voice: this.avatar?.voice });
  }

  readAloud(on: boolean) {
    store.set({ readAloud: on });
    if (on) return;
    this.player.stop(this.generation);
    this.narrator.mute();
  }

  volume(volume: number) {
    store.set({ volume });
    this.player.setVolume(volume);
    localStorage.setItem('ugo.volume', String(volume));
  }

  // Alias for callers of the former voice-only preview; never saves preferences.
  async tryVoice() {
    await this.avatarReady;
    const library = store.get().avatars, avatar = selectedAvatar(library);
    if (!library || !avatar) throw new Error('Attenda il caricamento degli avatar.');
    await this.tryAvatar(avatar, library);
  }

  // Replays from the start or from paragraph `from`: the reply goes back to the voice with its cues,
  // even when reading aloud is off.
  async replay(message: Extract<Message, { role: 'ugo' }>, from = 0) {
    if (!this.available()) return;
    try {
      await this.player.unlock();
      await this.avatarReady;
      if (!this.available()) return;
      const { text, cues } = replayFrom(message.raw, from ? message.starts[from] : 0);
      this.interrupt(); this.player.resume();
      this.turn(true);
      this.send({ type: 'replay', generation: this.generation, text, voice: this.avatar?.voice });
      const library = store.get().avatars;
      if (library) { this.soundStarted = true; this.soundscape.begin(this.avatar, library, true); }
      this.transcript.replay(message.id, this.generation, cues);
      store.set(s => ({ replaying: { id: message.id, from }, regia: { ...s.regia, raw: text }, stage: { ...s.stage, logPin: 'open' } }));
      this.show('speaking');
    } catch (error) { this.notice(why(error)); }
  }

  stopVoice() {
    if (store.get().connected) { this.interrupt(); this.player.resume(); this.rest(); }
  }

  // A transcript chip: the stage as Ugo had left it.
  reopen(view: View) {
    if (store.get().playing) return;
    this.director.show(view);
    store.stage({ view });
    store.set(s => ({ sub: { id: s.sub.id + 1, words: [{ text: view.words.join(' '), cues: [], starts: false, cued: false }], said: 1 } }));
  }

  notice(message: string | null) { store.set({ notice: message }); }

  private available() { const s = store.get(); return s.connected && !s.switching && !s.changingMic; }

  private show(state: State) { store.set({ state }); }

  private rest() {
    if (!store.get().connected || store.get().switching || this.busy || this.player.playing || this.narrator.pending || this.speaking) return;
    this.show(this.microphone.active ? 'listening' : 'idle');
    if (this.done) { this.done = false; store.set(s => ({ stamps: s.stamps + 1 })); }
  }

  private finishPlayback() {
    if (!this.responseActive || this.busy || this.player.playing || this.narrator.pending) return;
    this.responseActive = false;
    this.soundscape.finish();
    this.previewing = false;
    store.set({ trying: false, activeAvatar: null, replaying: null });
    const library = store.get().avatars;
    if (library) this.soundscape.preferences(library);
    this.rest();
  }

  private send(message: object) {
    if (this.socket?.readyState !== WebSocket.OPEN) throw new Error('Ugo non è collegato. Ricarichi la pagina.');
    this.socket.send(JSON.stringify(message));
  }

  private interrupt() {
    if (this.busy || this.player.playing) this.transcript.interrupted(this.generation);
    this.previewing = false; store.set({ trying: false });
    this.generation += 1;
    this.busy = false;
    this.responseActive = false;
    this.soundscape.cancel('interrupted', !this.microphone.active);
    this.player.stop(this.generation);
    this.narrator.stop();
    this.director.hush();
    this.transcript.end();
    store.set({ requests: [], replaying: null, activeAvatar: null });
    this.send({ type: 'begin', generation: this.generation });
  }

  // A new turn: reading restarts, voiced if read-aloud is on (always when replaying).
  private turn(voice = store.get().readAloud, avatar = selectedAvatar(store.get().avatars)) {
    this.busy = true; this.done = false; this.item = null;
    this.avatar = avatar ? structuredClone(avatar) : null;
    this.responseActive = true; this.soundStarted = false;
    store.set({ activeAvatar: this.avatar });
    this.narrator.begin(voice);
    this.director.begin();
    store.set({ regia: { raw: '', fired: 0, said: 0 } });
  }

  private async startMic() {
    if (store.get().changingMic) return;
    store.set({ changingMic: true }); this.show('loading');
    try {
      await this.player.unlock();
      await this.microphone.start();
      if (!store.get().connected) {
        await this.microphone.stop();
        throw new Error('La connessione a Ugo si è chiusa.');
      }
      store.set({ mic: true }); this.rest();
    } catch (error) {
      this.notice(error instanceof DOMException && error.name === 'NotAllowedError'
        ? 'Il microfono non è autorizzato. Lo consenta nelle impostazioni del browser e riprovi.'
        : `Non riesco ad accendere il microfono: ${why(error)}`);
      this.rest();
    } finally { store.set({ changingMic: false }); }
  }

  private async stopMic() {
    if (store.get().changingMic) return;
    store.set({ changingMic: true });
    this.speaking = false; this.pendingAudio = [];
    try {
      // Turning the mic off only stops listening: the reply in progress goes on until «Si fermi».
      await this.microphone.stop();
      this.player.resume();
      store.set({ mic: false }); this.rest();
    } finally { store.set({ changingMic: false }); }
  }

  private async submitAudio(audio: Float32Array) {
    if (!this.speaking) return;
    this.speaking = false; this.pendingAudio.push(audio);
    const generation = this.generation;
    await settled();
    await this.avatarReady;
    // Interrupted while uploading: if the user spoke again the audio joins what follows, otherwise it is dropped.
    if (generation !== this.generation) { if (!this.speaking) this.pendingAudio = []; return; }
    try {
      this.turn(); this.show('transcribing');
      this.send({ type: 'audio', generation, audio: pcmBase64(this.pendingAudio), files: take(), voice: this.avatar?.voice });
    } catch (error) { this.pendingAudio = []; this.notice(why(error)); this.rest(); }
  }

  private selectionFailed(message: string) {
    store.set({ switching: false });
    this.notice(message);
    this.rest();
  }

  private setContext(context: Context, history: History) {
    this.historyRequest?.abort();
    this.remember('thread', context.id);
    this.remember('project', context.projectId);
    this.remember('cwd', context.cwd);
    const apply = () => {
      this.director.reset();
      this.transcript.clear();
      this.transcript.history(history.items);
      store.set({ context, autoSelection: null, switching: false, palette: false, requests: [], older: { cursor: history.nextCursor, loading: false }, sub: { id: store.get().sub.id + 1, words: [], said: 0 } });
      this.rest();
    };
    // The chosen title flies from the palette to its place (View Transition); the rest fades.
    const from = this.origin, target = document.querySelector<HTMLElement>('.crumb .title');
    this.origin = null;
    if (!from || !target || !document.startViewTransition || !moving()) apply();
    else {
      from.style.viewTransitionName = 'ctx-title';
      document.startViewTransition(() => {
        from.style.viewTransitionName = '';
        target.style.viewTransitionName = 'ctx-title';
        flushSync(apply);
      }).finished.finally(() => { target.style.viewTransitionName = ''; });
    }
  }

  private receive(data: ServerEvent) {
    switch (data.type) {
      case 'hello': {
        // The last used engine, if still available; models and account arrive with `engine`.
        const wanted = localStorage.getItem('ugo.engine');
        const engine = data.engines.some(e => e.id === wanted && e.available) ? wanted! : data.engine;
        store.set({ engines: data.engines });
        const mode = localStorage.getItem('ugo.selectionMode') === 'manual' ? 'manual' : 'auto';
        this.send({ type: 'open', engine, mode, threadId: this.remembered('thread', engine), projectId: this.remembered('project', engine), cwd: this.remembered('cwd', engine) });
        break;
      }
      case 'engine': this.applyEngine(data); break;
      case 'configured': store.set({ model: data.model, effort: data.effort ?? '', selectionMode: data.mode, autoSelection: null }); break;
      case 'opened': store.set({ connected: true }); this.rest(); break;
      case 'open_failed': store.set({ context: null }); break;
      case 'context': this.setContext({ id: data.id, name: data.name, cwd: data.cwd, projectId: data.projectId }, data); break;
      case 'selection_failed': this.selectionFailed(data.message); break;
      case 'thread': {
        this.remember('thread', data.id);
        this.remember('cwd', data.cwd);
        this.remember('project', data.projectId);
        const context = store.get().context;
        if (context) store.set({ context: { ...context, id: data.id, cwd: data.cwd, projectId: data.projectId } });
        break;
      }
      case 'user': {
        this.pendingAudio = [];
        this.transcript.user(data.text, this.generation, data.files);
        const context = store.get().context;
        if (context?.name === NEW_THREAD) store.set({ context: { ...context, name: data.text.slice(0, 100) } });
        break;
      }
      case 'delta':
        this.transcript.delta(data.itemId, data.text, this.generation);
        this.narrator.text(data.itemId, data.text);
        store.set(s => ({ regia: { ...s.regia, raw: s.regia.raw + (this.item !== null && this.item !== data.itemId ? '\n' : '') + data.text } }));
        this.item = data.itemId;
        break;
      case 'audio': {
        if (!this.previewing && !store.get().replaying && !store.get().readAloud) break;
        const slot = this.player.enqueue(data.audio, data.sampleRate, data.generation);
        if (slot && data.text && data.sentence && !this.previewing) this.narrator.audio(data.text, slot.start, slot.duration, data.sentence, data.sentenceEnd);
        break;
      }
      case 'cues': this.narrator.cues(data.text); break;
      case 'state':
        if (data.state === 'thinking' && this.responseActive && !this.soundStarted) {
          this.soundStarted = true;
          const library = store.get().avatars;
          if (library) this.soundscape.begin(this.avatar, library);
        }
        if (!this.speaking && !this.player.playing) this.show(data.state);
        break;
      case 'complete':
        if (!this.previewing && !store.get().replaying) this.done = true;
        this.busy = false;
        this.transcript.end();
        this.narrator.complete();
        this.finishPlayback();
        this.rest();
        break;
      case 'empty': this.pendingAudio = []; this.busy = false; this.soundscape.stop(); this.responseActive = false; store.set({ activeAvatar: null }); this.notice('Non ho colto le parole. Ripeta pure.'); this.rest(); break;
      case 'error':
        this.busy = false; this.pendingAudio = [];
        this.previewing = false; store.set({ trying: false });
        this.responseActive = false; this.soundscape.cancel('error', !this.microphone.active);
        store.set({ activeAvatar: null });
        this.player.stop(this.generation);
        this.narrator.stop();
        this.transcript.end();
        this.notice(data.message); this.rest();
        break;
      case 'request': store.set(s => ({ requests: [...s.requests, data.request] })); this.soundscape.hold(true); break;
      case 'requests_cleared': store.set({ requests: [] }); this.soundscape.hold(false); break;
      case 'request_withdrawn': store.set(s => ({ requests: s.requests.filter(r => r.id !== data.id) })); this.soundscape.hold(store.get().requests.length > 0); break;
    }
  }

  private async connect() {
    try {
      const status = await read<{ ready: boolean; error: string | null }>('/api/status');
      if (status.error) { this.notice(status.error); return; }
      if (!status.ready) { setTimeout(() => { void this.connect(); }, 1500); return; }
      this.socket = new WebSocket(`ws://${location.host}/ws`);
      this.socket.onmessage = event => {
        const data = JSON.parse(event.data) as ServerEvent & { generation?: number };
        if (data.generation != null && data.generation !== this.generation) return;
        this.receive(data);
      };
      this.socket.onclose = () => {
        this.soundscape.stop(); this.responseActive = false; store.set({ activeAvatar: null, trying: false });
        this.busy = false; this.player.stop(++this.generation); this.narrator.stop();
        store.set({ connected: false, switching: false });
        void this.stopMic();
        this.show('disconnected');
      };
    } catch (error) {
      this.notice(`Non riesco a collegarmi a Ugo. ${why(error)}`);
      this.show('disconnected');
    }
  }

  // Used by the palette and by the project name in the header.
  async projects(signal: AbortSignal) {
    const { data } = await read<{ data: Project[] }>(`/api/projects?${new URLSearchParams({ engine: store.get().engine })}`, signal);
    store.set({ projects: data.map(p => ({ id: p.id, name: p.name })) });
    return data;
  }
}

export const session = new Session();
