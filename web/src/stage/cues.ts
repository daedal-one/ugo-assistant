import { contentLimit, definition, FENCES, BOARD, type Board, type Code } from './blocks';
import { Composition, type Snapshot } from './composition';
/* Direction: the model writes cues between [[ ]] inside the text. Here they are only read:
   Ugo does not check them, it draws what is written. */

export type Cue = { verb: string; arg: string; src: string };
export type Word = { text: string; cues: Cue[]; starts: boolean; cued: boolean };
export type Token = { cue: Cue } | { word: string } | { pause: true } | { block: Board } | { code: Code };
export type View = { path: string; focus: string | null; marks: string[]; notes: string[]; words: string[]; pane?: string; composition?: Snapshot };

// A cue, a paragraph break (blank line) or a word; a word never starts with [[.
const TOKENS = /^[ \t]*```([^\n]*)\n([\s\S]*?)^[ \t]*```[ \t]*(?=\n|$)|\[\[(.+?)\]\]|\n\s*\n|(?:(?!\[\[)\S)+/gm;

const VOCAL = /^\[(laughter|sigh|confirmation-en|question-en|question-ah|question-oh|question-ei|question-yi|surprise-ah|surprise-oh|surprise-wa|surprise-yo|dissatisfaction-hnn|risata|sospiro|sbuffo|sorpresa|dubbio|assenso)\][.,;:!?]*$/i;

export const isVocal = (word: string) => VOCAL.test(word);

function command(inner: string): Cue {
  const [, verb, arg] = inner.match(/^\s*(\S*)\s*(.*?)\s*$/)!;
  return { verb, arg, src: `[[${inner}]]` };
}

// A ``` block: a board if it declares one, otherwise code shown as is.
function fence(header: string, body: string): Token {
  const board = definition(header, body);
  return board ? { block: board } : { code: { lang: header.trim().split(/\s+/)[0], text: body.replace(/\n$/, '') } };
}

const token = ([all, header, body, inner]: RegExpMatchArray): Token =>
  header !== undefined ? fence(header, body) : inner !== undefined ? { cue: command(inner) } : /^\s/.test(all) ? { pause: true } : { word: all };

export const tokenize = (raw: string): Token[] => [...raw.matchAll(TOKENS)].map(token);

export const tokenizeAt = (raw: string) => [...raw.matchAll(TOKENS)].map(m => ({ token: token(m), at: m.index }));

// A sentence as the voice reads it: each word carries the cues that precede it.
// Trailing cues, with no word after them, fire at the end of the sentence.
export function parse(raw: string): { words: Word[]; tail: Cue[] } {
  const words: Word[] = [];
  let cues: Cue[] = [], group = false;
  for (const token of tokenize(raw)) {
    if ('cue' in token) { cues.push(token.cue); continue; }
    if (!('word' in token) || isVocal(token.word)) continue;
    const starts = cues.some(c => c.verb === 'mark' || c.verb === 'note');
    group ||= starts;
    words.push({ text: token.word, cues, starts, cued: group });
    cues = [];
    if (/[,.:;!?]$/.test(token.word)) group = false;
  }
  return { words, tail: cues };
}

// Inside a cue that is not closed yet?
const inside = (text: string, at: number) => text.lastIndexOf('[[', at) > text.lastIndexOf(']]', at);

// Sentences as Ugo splits them for the voice: after . ! ? ; : followed by a space, or at a newline; never inside [[...]].
export function sentences(text: string, final: boolean): { list: string[]; used: number } {
  const list: string[] = [];
  let from = 0;
  const limit = contentLimit(text), fences = [...text.matchAll(FENCES)];
  for (const m of text.matchAll(/(?<=[.!?;:])\s+|\n+/g)) {
    if (inside(text, m.index) || m.index >= limit || fences.some(f => m.index >= f.index && m.index < f.index + f[0].length)) continue;
    const s = text.slice(from, m.index).trim();
    if (s) list.push(s);
    from = m.index + m[0].length;
  }
  if (final) {
    const s = text.slice(from, limit).trim();
    if (s) list.push(s);
    from = text.length;
  }
  return { list, used: from };
}

// How far the incoming text is final: the last word followed by a space, or the last closed cue.
// A [[ still open is never shown, not even at the end of the reply.
export function settled(raw: string, final = false) {
  const limit = contentLimit(raw);
  if (final) return limit;
  let end = 0;
  for (const m of raw.slice(0, limit).matchAll(/\S(?=\s)|\]\]/g)) end = m.index + m[0].length;
  for (const fence of raw.slice(0, limit).matchAll(FENCES)) {
    if (end >= fence.index && end < fence.index + fence[0].length) end = fence.index + fence[0].length;
  }
  return end;
}

const view = (path: string): View => ({ path, focus: null, marks: [], notes: [], words: [] });

// The transcript: each open opens a view; a focus on a view already used opens another one on the same file.
export class Reading {
  current: View | null = null;
  readonly scene = new Composition();
  define(board: Board) { this.scene.define(board); }

  cue(c: Cue): View | null {
    const previous = this.current, { pane, arg } = this.scene.apply(c);
    if (c.verb === 'close') { this.current = null; return null; }
    if (!pane) return null;
    const fresh = ['open', 'board', 'beside'].includes(c.verb) || !previous || previous.pane !== pane.name || c.verb === 'focus' && (!!previous.focus || !!previous.words.length) || pane.path.startsWith(BOARD) && c.verb === 'mark' && !!previous.words.length;
    if (fresh) this.current = { ...view(pane.path), pane: pane.name };
    const v = this.current!;
    if (c.verb === 'focus') v.focus = arg;
    if (c.verb === 'mark') v.marks.push(arg);
    if (c.verb === 'note') v.notes.push(arg);
    v.composition = this.scene.snapshot();
    return fresh ? v : null;
  }

  word(text: string) { this.current?.words.push(text); }
}

export const isWeb = (path: string) => /^https?:\/\//i.test(path);

// The label on the chip: file (or site) and, if present, the spot pointed at.
export function label(v: View) {
  const board = v.path.startsWith(BOARD) && v.composition?.boards.find(b => BOARD + b.id === v.path);
  if (board) return `${board.lang === 'grafico' ? 'grafico' : 'lavagna'} · ${board.title}`;
  const name = isWeb(v.path) && URL.canParse(v.path) ? new URL(v.path).host.replace(/^www\./, '') : v.path.split('/').at(-1) || v.path;
  return !v.focus ? name : /^\d/.test(v.focus) ? `${name}:${v.focus.replace('-', '–')}` : `${name} ${v.focus}`;
}
