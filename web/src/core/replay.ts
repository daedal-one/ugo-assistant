import { Composition, type PaneState } from '../stage/composition';
import { BOARD } from '../stage/blocks';
import { tokenize } from '../stage/cues';
import type { Part } from './transcript';

/* Replay from a paragraph, like «play from here» in a podcast. */

type Op = [order: number, index: number, src: string];   // order in the replay, index in the original reply, cue source

// The text from `start` to the end, preceded by the cues that restore the stage as it was there: the last open
// and the last focus after it (not marks or notes; nothing after a close). They sit on a line of their own so they are not read aloud.
// `cues`: for each replayed cue, its index in the original reply, to relight the same chips.
export function replayFrom(raw: string, start: number) {
  if (!start) return { text: raw, cues: tokenize(raw).filter(t => 'cue' in t).map((_, i) => i) };
  const scene = new Composition(), prior = raw.slice(0, start);
  const operations = new Map<object, Op[]>();
  let before = 0;
  const definitions = tokenize(prior).flatMap(t => 'block' in t && t.block ? [t.block] : []);
  const blocks = definitions.map(b => '```' + b.lang + ' id=' + b.id + ' title="' + b.title + '" reveal=' + b.reveal + '\n' + b.src + '\n```').join('\n');
  definitions.forEach(b => scene.define(b));
  for (const token of tokenize(prior)) {
    if (!('cue' in token)) continue;
    const { verb, src } = token.cue, n = before++, here: Op = [n, n, src];
    const { pane } = scene.apply(token.cue);
    if (!pane || verb === 'close') continue;
    if (['open', 'board', 'beside'].includes(verb)) operations.set(pane, [rebuilt(operations.get(pane)?.[0], here, pane)]);
    else if (pane.path.startsWith(BOARD) || verb === 'focus') {
      const list = operations.get(pane)!;
      if (verb === 'focus') operations.set(pane, list.filter(([, , c]) => !c.startsWith('[[focus ')).concat([here]));
      else list.push(here);
    }
  }
  const prefix = scene.panes.flatMap(p => operations.get(p)!).sort((a, b) => a[0] - b[0]);
  const rest = raw.slice(start), after = tokenize(rest).filter(t => 'cue' in t).length;
  return { text: [blocks, prefix.map(([, , src]) => src).join(' '), rest].filter(Boolean).join('\n'), cues: [...prefix.map(([, n]) => n), ...Array.from({ length: after }, (_, i) => before + i)] };

}

// New content in a pane already on stage: it goes back to the pane's slot (the cue that created it)
// with the current content and name, skipping the previous content.
function rebuilt(slot: Op | undefined, here: Op, pane: PaneState): Op {
  if (!slot?.[2].startsWith('[[beside ')) return slot ? [slot[0], here[1], here[2]] : here;
  const content = pane.path.startsWith(BOARD) ? pane.path.slice(BOARD.length) : pane.path;
  return [slot[0], here[1], `[[beside ${content} as=${pane.name}]]`];
}

// The paragraph the voice is reading, given the words already said starting from paragraph `from`.
export function readingAt(paragraphs: Part[][], from: number, said: number) {
  let left = Math.max(said - 1, 0);
  for (let i = from; i < paragraphs.length; i++) {
    const words = paragraphs[i].filter(part => 'word' in part).length;
    if (left < words) return i;
    left -= words;
  }
  return paragraphs.length - 1;
}
