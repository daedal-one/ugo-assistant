import type { FileRef, HistoryItem } from './api';
import type { Code } from '../stage/blocks';
import { place } from './chips';
import { isVocal, Reading, settled, tokenizeAt, type Token, type View } from '../stage/cues';

/* The transcript: the model's text without cues, with a chip where something is opened or focused.
   Code blocks stay, each in its own paragraph; boards do not.
   Used for the incoming reply and for history. Owns the message order, not the active thread. */

export type Part = { word: string } | { chip: View; also: View[] } | { code: Code };   // also: the views this chip summarizes
export type Message =
  | { id: string; role: 'you'; text: string; files: FileRef[] }
  | { id: string; role: 'ugo'; paragraphs: Part[][]; starts: number[]; generation: number; cut: boolean; live: boolean; raw: string; ended: boolean };   // raw: the text including cues

// A reply built while it streams in: only settled text is shown.
class Reply {
  private raw = '';
  private done = 0;
  private paragraphs: Part[][] = [];
  private open = false;
  private from: number | null = null;     // where the next paragraph will start: the first piece after the break
  private ended = false;
  readonly links: (View | null)[] = [];   // the view after each of its cues: a replay relights the same chips
  readonly starts: number[] = [];         // where each paragraph starts in the raw text: replay starts from there
  cut = false;

  constructor(readonly id: string, readonly generation: number, private reading: Reading, private live: boolean, private link?: (view: View | null) => void) {}

  feed(text: string, final = false) {
    this.raw += text;
    this.ended ||= final;
    const end = settled(this.raw, final);
    if (end <= this.done) return;
    for (const { token, at } of tokenizeAt(this.raw.slice(this.done, end))) this.put(token, this.done + at);
    this.done = end;
  }

  private put(token: Token, at: number) {
    if ('word' in token && isVocal(token.word)) return;
    if ('block' in token) { this.reading.define(token.block); return; }
    if ('pause' in token) { this.open = false; this.from = null; return; }
    if ('code' in token) {
      this.open = false; this.from = at;
      this.paragraph().push({ code: token.code });
      this.open = false; this.from = null;
      return;
    }
    if (!this.open) this.from ??= at;
    if ('cue' in token) {
      const { verb } = token.cue;
      // Each stage cue opens a paragraph starting at itself; a close just closes the break.
      if (['open', 'board', 'beside', 'close'].includes(verb)) { this.open = false; this.from = verb !== 'close' ? at : null; }
      const fresh = this.reading.cue(token.cue);
      if (fresh) place(this.paragraphs, this.open ? this.paragraphs.at(-1) : undefined, fresh, () => this.paragraph());
      // Its only chip ended up in an earlier paragraph: the paragraph restarts from the next word.
      if (this.open && !this.paragraphs.at(-1)!.length) { this.paragraphs.pop(); this.from = this.starts.pop()!; this.open = false; }
      this.links.push(this.reading.current);
      this.link?.(this.reading.current);
      return;
    }
    this.reading.word(token.word);
    this.paragraph().push({ word: token.word });
  }

  private paragraph() {
    if (!this.open) { this.paragraphs.push([]); this.starts.push(this.from!); this.open = true; }
    return this.paragraphs.at(-1)!;
  }

  get message(): Message {
    return { id: this.id, role: 'ugo', paragraphs: this.paragraphs.map(p => [...p]), starts: [...this.starts], generation: this.generation, cut: this.cut, live: this.live, raw: this.raw, ended: this.ended };
  }
}

export class Transcript {
  private messages: Message[] = [];
  private replies = new Map<string, Reply>();
  private seen = new Set<string>();
  private last: Reply | null = null;
  private turn = { generation: -1, reading: new Reading(), links: [] as (View | null)[] };
  private serial = 0;

  constructor(private emit: (messages: Message[]) => void) {}

  clear() {
    this.messages = [];
    this.replies.clear();
    this.seen.clear();
    this.last = null;
    this.emit(this.messages);
  }

  user(text: string, generation: number, files: FileRef[] = []) {
    this.begin(generation);
    this.messages = [...this.messages, { id: `you-${++this.serial}`, role: 'you', text, files }];
    this.emit(this.messages);
  }

  delta(itemId: string, text: string, generation: number) {
    let reply = this.replies.get(itemId);
    if (!reply) {
      if (generation !== this.turn.generation) this.begin(generation);
      this.end();
      const links = this.turn.links;
      reply = new Reply(itemId, generation, this.turn.reading, true, view => links.push(view));
      this.replies.set(itemId, reply);
      this.last = reply;
      this.messages = [...this.messages, reply.message];
    }
    reply.feed(text);
    this.update(reply);
  }

  // The incoming reply is over (or interrupted, or failed): show the last word too.
  end() {
    if (!this.last) return;
    this.last.feed('', true);
    this.update(this.last);
  }

  interrupted(generation: number) {
    if (this.last?.generation !== generation || this.last.cut) return;
    this.last.cut = true;
    this.end();
  }

  // A replayed reply: the new turn has its own cues, and the chips they lit the first time.
  // `cues`: for each replayed cue, its index in the original reply.
  replay(id: string, generation: number, cues: number[]) {
    this.begin(generation);
    const links = this.replies.get(id)?.links ?? [];
    this.turn.links = cues.map(i => links[i]);
  }

  // Cue number `index` of the turn, and the view left in front after it.
  cueView(generation: number, index: number) {
    return generation === this.turn.generation ? this.turn.links[index] : undefined;
  }

  history(items: HistoryItem[], prepend = false) {
    const batch: Message[] = [];
    let reading = new Reading();
    for (const item of items) {
      if (this.seen.has(item.id)) continue;
      this.seen.add(item.id);
      if (item.type === 'userMessage') {
        reading = new Reading();
        batch.push({ id: item.id, role: 'you', text: item.content.filter(c => c.type === 'text').map(c => c.text).join('\n'), files: item.files });
      } else {
        const reply = new Reply(item.id, -1, reading, false);
        reply.feed(item.text, true);
        this.replies.set(item.id, reply);
        batch.push(reply.message);
      }
    }
    this.messages = prepend ? [...batch, ...this.messages] : [...this.messages, ...batch];
    this.emit(this.messages);
  }

  private begin(generation: number) {
    this.end();
    this.turn = { generation, reading: new Reading(), links: [] };
  }

  private update(reply: Reply) {
    const message = reply.message;
    this.messages = this.messages.map(m => m.id === reply.id ? message : m);
    this.emit(this.messages);
  }
}
