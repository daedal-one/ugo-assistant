/** The player owns interruption: stopping never waits for Codex or speech synthesis. */
export class Player {
  context: AudioContext | null = null;
  private meter: AnalyserNode | null = null;
  private master: GainNode | null = null;
  private samples = new Float32Array(512);
  private sources = new Set<AudioBufferSourceNode>();
  private nextTime = 0;
  private generation = 0;
  private paused = false;
  private volume = 1;
  onChange: (playing: boolean) => void = () => {};
  onStart: (start: number) => void = () => {};

  async unlock() {
    this.context ??= new AudioContext();
    await this.context.resume();
  }

  pause() {
    this.paused = true;
    if (this.context?.state === 'running') void this.context.suspend();
  }

  resume() {
    this.paused = false;
    if (this.context?.state === 'suspended') void this.context.resume();
  }

  stop(generation: number) {
    this.generation = generation;
    for (const source of this.sources) {
      source.onended = null;
      source.stop();
      source.disconnect();
    }
    this.sources.clear();
    this.nextTime = 0;
    this.onChange(false);
  }

  // Returns when the chunk will start and how long it lasts, in AudioContext time.
  enqueue(encoded: string, sampleRate: number, generation: number) {
    if (generation !== this.generation || !this.context) return null;
    const binary = atob(encoded);
    const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
    const samples = new Float32Array(bytes.buffer);
    const buffer = this.context.createBuffer(1, samples.length, sampleRate);
    buffer.copyToChannel(samples, 0);
    const source = this.context.createBufferSource();
    source.buffer = buffer;
    source.connect(this.output(this.context));
    const start = Math.max(this.context.currentTime + .02, this.nextTime);
    this.nextTime = start + buffer.duration;
    this.sources.add(source);
    source.onended = () => {
      source.disconnect();
      this.sources.delete(source);
      if (!this.sources.size) this.onChange(false);
    };
    source.start(start);
    this.onStart(start);
    if (!this.paused) this.resume();
    this.onChange(true);
    return { start, duration: buffer.duration };
  }

  get playing() { return this.sources.size > 0; }

  // Master volume: covers voice, music and effects.
  setVolume(volume: number) {
    this.volume = volume;
    if (this.master) this.master.gain.value = volume;
  }

  // Voice loudness now, 0 to 1: drives Ugo's figure.
  level() {
    if (!this.meter || !this.playing) return 0;
    this.meter.getFloatTimeDomainData(this.samples);
    let sum = 0;
    for (const s of this.samples) sum += s * s;
    return Math.min(1, Math.sqrt(sum / this.samples.length) * 4);
  }

  private output(context: AudioContext) {
    if (!this.meter) {
      this.meter = context.createAnalyser();
      this.meter.fftSize = this.samples.length;
      this.meter.connect(this.destination!);
    }
    return this.meter;
  }

  // Music and effects share the speech clock, but bypass its meter.
  get destination(): AudioNode | null {
    if (!this.context) return null;
    if (!this.master) {
      this.master = this.context.createGain();
      this.master.gain.value = this.volume;
      this.master.connect(this.context.destination);
    }
    return this.master;
  }
}
