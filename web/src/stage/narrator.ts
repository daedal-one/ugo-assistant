import { blocks, type Board } from './blocks';
import { parse, sentences, type Cue, type Word } from './cues';

type Chunk = { start: number; duration: number };
type Speech = { kind: 'speech'; sentence: number; text: string; words: Word[]; tail: Cue[]; offsets: number[]; chars: number; chunks: Chunk[]; closed: boolean; at: number };
type Item = Speech | { kind: 'cues'; cues: Cue[] };

export type Hooks = {
  block?(block: Board): void;
  sentence(words: Word[]): void;        // a sentence enters the subtitles
  word(word: Word): void;               // reading reaches this word
  fire(cue: Cue, index: number): void;  // a cue for the screen; index counts the cues of the turn
};

/* Reading: each cue fires when the voice reaches the word that follows it.
   With voice, word timings are proportional to characters over the sentence's audio;
   without voice, cues fire sentence by sentence as the text arrives. */
export class Narrator {
  private queue: Item[] = [];
  private voice = true;
  private raw = '';            // the turn's text, for silent reading
  private item: string | null = null;
  private read = 0;            // how far silent reading has got in the text
  private fired = 0;           // cues fired this turn
  private said = 0;            // words read this turn
  private seenCues = 0;        // cues and words silent reading has already passed
  private seenWords = 0;
  pace = .06;                  // seconds per character, from the last complete sentence

  constructor(private clock: () => number, private hooks: Hooks) {}

  get pending() { return this.queue.length > 0; }

  begin(voice: boolean) {
    this.stop();
    this.voice = voice;
  }

  stop() {
    this.queue = [];
    this.raw = '';
    this.item = null;
    this.read = this.fired = this.said = this.seenCues = this.seenWords = 0;
  }

  // The voice is switched off midway: carry on over the text without repeating what already fired.
  mute() {
    if (!this.voice) return;
    this.voice = false;
    this.queue = [];
    this.read = this.seenCues = this.seenWords = 0;
    this.walk(false);
  }

  // An audio chunk of sentence `text`, scheduled by the player: chunks of the same sentence arrive in sequence.
  audio(text: string, start: number, duration: number, sentence: number, sentenceEnd = false) {
    if (!this.voice) return;
    blocks(text).forEach(b => this.hooks.block?.(b));
    const last = this.queue.at(-1);
    if (last?.kind === 'speech' && !last.closed && last.sentence === sentence) {
      last.chunks.push({ start, duration });
      if (sentenceEnd) this.close();
      return;
    }
    this.close();
    const { words, tail } = parse(text), offsets: number[] = [];
    const chars = words.reduce((at, w) => (offsets.push(at), at + w.text.length + 1), 0);
    this.queue.push({ kind: 'speech', sentence, text, words, tail, offsets, chars, chunks: [{ start, duration }], closed: false, at: -1 });
    if (sentenceEnd) this.close();
  }

  // A sentence made only of cues: fires when the voice has finished what precedes it.
  cues(text: string) {
    blocks(text).forEach(b => this.hooks.block?.(b));
    if (!this.voice) return;
    this.close();
    this.queue.push({ kind: 'cues', cues: parse(text).tail });
    this.tick();
  }

  text(item: string, delta: string) {
    if (this.item !== null && item !== this.item) this.raw += '\n';   // a new message closes the sentence
    this.item = item;
    this.raw += delta;
    blocks(this.raw).forEach(b => this.hooks.block?.(b));
    if (!this.voice) this.walk(false);
  }

  complete() {
    if (this.voice) this.close(); else this.walk(true);
  }

  // Advances reading up to the player's current time.
  tick() {
    const now = this.clock();
    while (this.queue.length) {
      const item = this.queue[0];
      if (item.kind === 'cues') { item.cues.forEach(c => this.fire(c)); this.queue.shift(); continue; }
      if (now < item.chunks[0].start) return;
      if (item.at < 0) this.hooks.sentence(item.words);
      let spoken = 0, known = 0, end = 0;
      for (const c of item.chunks) {
        spoken += Math.min(Math.max(now - c.start, 0), c.duration);
        known += c.duration;
        end = Math.max(end, c.start + c.duration);
      }
      const done = item.closed && now >= end;
      const total = item.closed ? known : Math.max(known, item.chars * this.pace);
      const reached = spoken / total * item.chars;
      this.reach(item, done ? item.words.length - 1 : item.offsets.findLastIndex(at => at <= reached));
      if (!done) return;
      item.tail.forEach(c => this.fire(c));
      this.queue.shift();
    }
  }

  // The queued sentence will get no more audio: its duration is the real one.
  private close() {
    const last = this.queue.at(-1);
    if (last?.kind !== 'speech' || last.closed) return;
    last.closed = true;
    if (last.chars) this.pace = last.chunks.reduce((sum, c) => sum + c.duration, 0) / last.chars;
  }

  private reach(item: Speech, k: number) {
    while (item.at < k) {
      const word = item.words[++item.at];
      word.cues.forEach(c => this.fire(c));
      this.said += 1;
      this.hooks.word(word);
    }
  }

  private fire(cue: Cue) { this.hooks.fire(cue, this.fired++); }

  // Silent reading: each complete sentence fires its cues and appears whole, without karaoke.
  private walk(final: boolean) {
    const { list, used } = sentences(this.raw.slice(this.read), final);
    this.read += used;
    for (const s of list) {
      const { words, tail } = parse(s);
      if (this.seenWords + words.length > this.said) this.hooks.sentence(words);
      for (const w of words) {
        for (const c of w.cues) if (this.seenCues++ >= this.fired) this.fire(c);
        if (this.seenWords++ >= this.said) { this.said += 1; this.hooks.word(w); }
      }
      for (const c of tail) if (this.seenCues++ >= this.fired) this.fire(c);
    }
  }
}
