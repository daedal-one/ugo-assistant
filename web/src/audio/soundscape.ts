import { assetUrl, mediaError, type Avatar, type Cue, type Hook, type SoundPreferences } from '../core/avatars';

type Track = { source: AudioBufferSourceNode; gain: GainNode };

/** Declarative avatar sounds. One shared audio clock; no model calls or text parsing. */
export class Soundscape {
  private raw = new Map<string, Promise<ArrayBuffer>>();
  private decoded = new Map<string, Promise<AudioBuffer>>();
  private tracks = new Set<Track>();
  private music: Track | null = null;
  private avatar: Avatar | null = null;
  private prefs: SoundPreferences = { music_enabled: true, effects_enabled: true };
  private token = 0;
  private active = false;
  private spoken = false;
  private waiting = false;
  private warned = false;

  constructor(private context: () => AudioContext | null, private output: () => AudioNode | null, private notice: (message: string) => void) {}

  preload(avatar: Avatar) {
    const assets = [avatar.music?.asset, ...Object.values(avatar.effects).map(c => c.asset)].filter((a): a is string => !!a);
    for (const asset of assets) void this.fetch(asset).catch(() => {});
  }

  begin(avatar: Avatar | null, prefs: SoundPreferences, replay = false) {
    this.stop();
    this.avatar = avatar; this.prefs = { ...prefs }; this.active = true;
    this.spoken = false; this.waiting = false; this.warned = false;
    void this.startMusic(this.token);
    if (!replay) this.cue('response_start');
  }

  speech(start: number) {
    if (!this.active || this.spoken) return;
    this.spoken = true;
    if (this.music) this.ramp(this.music.gain, this.waiting ? 0 : this.avatar!.music!.speech_volume, start, .18);
    this.cue('speech_start', start);
  }

  preferences(prefs: SoundPreferences) {
    this.prefs = { ...prefs };
    if (!prefs.music_enabled) this.stopMusic(0);
    else if (this.active && !this.music) void this.startMusic(this.token);
    if (!prefs.effects_enabled) for (const track of [...this.tracks]) if (track !== this.music) this.dispose(track);
  }

  hold(waiting: boolean) {
    this.waiting = waiting;
    const music = this.avatar?.music;
    if (this.music && music) this.ramp(this.music.gain, waiting ? 0 : this.spoken ? music.speech_volume : music.volume);
    else if (!waiting && this.active) void this.startMusic(this.token);
  }

  finish() {
    if (!this.active) return;
    this.active = false;
    this.stopMusic((this.avatar?.music?.fade_ms ?? 0) / 1000);
    this.cue('response_end');
  }

  cancel(hook?: 'interrupted' | 'error', allowEffect = false) {
    const cue = hook && this.active && this.prefs.effects_enabled ? this.avatar?.effects[hook] : undefined;
    this.stop();
    // Never play an interruption cue back into an open microphone.
    if (allowEffect && cue) void this.playCue(cue, this.token);
  }

  stop() {
    this.token += 1; this.active = false;
    this.waiting = false;
    for (const track of [...this.tracks]) this.dispose(track);
    this.music = null;
  }

  get playing() { return this.tracks.size > 0; }

  private fetch(asset: string) {
    let pending = this.raw.get(asset);
    if (!pending) {
      pending = fetch(assetUrl(asset)).then(response => {
        if (!response.ok) throw new Error('File audio non disponibile.');
        return response.arrayBuffer();
      }).catch(error => { this.raw.delete(asset); throw error; });
      this.raw.set(asset, pending);
      if (this.raw.size > 12) {
        const oldest = this.raw.keys().next().value!;
        this.raw.delete(oldest); this.decoded.delete(oldest);
      }
    }
    return pending;
  }

  private async buffer(asset: string) {
    let pending = this.decoded.get(asset);
    if (!pending) {
      pending = this.fetch(asset).then(data => {
        const context = this.context();
        if (!context) throw new Error('Attivi prima l’audio.');
        return context.decodeAudioData(data.slice(0));
      }).catch(error => { this.decoded.delete(asset); throw error; });
      this.decoded.set(asset, pending);
    }
    return pending;
  }

  private async startMusic(token: number) {
    const music = this.avatar?.music;
    if (!music || !this.active || !this.prefs.music_enabled) return;
    try {
      const buffer = await this.buffer(music.asset);
      if (token !== this.token || !this.active || !this.prefs.music_enabled || this.music || this.waiting) return;
      const track = this.track(buffer);
      if (!track) return;
      this.music = track; track.source.loop = music.loop;
      track.gain.gain.value = 0;
      this.ramp(track.gain, this.spoken ? music.speech_volume : music.volume, undefined, music.fade_ms / 1000);
      track.source.start();
    } catch (error) { this.failed(error, token); }
  }

  private cue(hook: Hook, start?: number) {
    const cue = this.avatar?.effects[hook];
    if (cue && this.prefs.effects_enabled && !this.waiting) void this.playCue(cue, this.token, start, () => hook === 'response_end' || (this.active && (hook !== 'response_start' || !this.spoken)));
  }

  private async playCue(cue: Cue, token: number, start?: number, current = () => true) {
    try {
      const buffer = await this.buffer(cue.asset);
      if (token !== this.token || !this.prefs.effects_enabled || this.waiting || !current()) return;
      const track = this.track(buffer);
      if (!track) return;
      track.gain.gain.value = cue.volume;
      track.source.start(Math.max(this.context()!.currentTime, start ?? 0));
    } catch (error) { this.failed(error, token); }
  }

  private track(buffer: AudioBuffer): Track | null {
    const context = this.context(), output = this.output();
    if (!context || !output) return null;
    const source = context.createBufferSource(), gain = context.createGain();
    source.buffer = buffer; source.connect(gain); gain.connect(output);
    const track = { source, gain };
    this.tracks.add(track);
    source.onended = () => { source.disconnect(); gain.disconnect(); this.tracks.delete(track); if (this.music === track) this.music = null; };
    return track;
  }

  private ramp(gain: GainNode, value: number, start = this.context()!.currentTime, seconds = .12) {
    gain.gain.cancelScheduledValues(start);
    gain.gain.setValueAtTime(gain.gain.value, start);
    gain.gain.linearRampToValueAtTime(value, start + seconds);
  }

  private stopMusic(seconds: number) {
    if (!this.music) return;
    const track = this.music; this.music = null;
    if (!seconds) this.dispose(track);
    else { this.ramp(track.gain, 0, undefined, seconds); track.source.stop(this.context()!.currentTime + seconds); }
  }

  private dispose(track: Track) {
    track.source.onended = null; track.source.stop(); track.source.disconnect(); track.gain.disconnect();
    this.tracks.delete(track);
  }

  private failed(error: unknown, token: number) {
    if (token === this.token && this.active && !this.warned) { this.warned = true; this.notice(mediaError(error)); }
  }
}
