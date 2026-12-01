import { describe, expect, it } from 'vitest';
import { readingAt, replayFrom } from './replay';
import type { Part } from './transcript';

const raw = '[[open a.ts]] [[focus 3-4]] Primo paragrafo. [[mark 3 x]]\n\nSecondo [[focus 9]] paragrafo.\n\n[[close]] Terzo.';

describe('replay from a paragraph', () => {
  it('carries the last open and its last focus, not marks or notes, on a line of their own', () => {
    expect(replayFrom(raw, raw.indexOf('Secondo'))).toEqual({
      text: '[[open a.ts]] [[focus 3-4]]\nSecondo [[focus 9]] paragrafo.\n\n[[close]] Terzo.',
      cues: [0, 1, 3, 4],   // the replayed cues, numbered as in the original reply
    });
    const opened = '[[open a.ts]] Uno.\n\n[[open b.md]] Due.\n\nTre.';
    expect(replayFrom(opened, opened.indexOf('Tre')).text).toBe('[[open b.md]]\nTre.');
  });

  it('carries nothing after a close, nor before any open', () => {
    expect(replayFrom(raw, raw.indexOf('Terzo'))).toEqual({ text: 'Terzo.', cues: [] });
    const plain = 'Premessa. [[focus 3]]\n\nPoi [[open a.ts]] il file.';
    expect(replayFrom(plain, plain.indexOf('Poi'))).toEqual({ text: 'Poi [[open a.ts]] il file.', cues: [1] });
    expect(replayFrom(raw, 0)).toEqual({ text: raw, cues: [0, 1, 2, 3, 4] });
  });

  it('rebuilds a pane whose content changed in place where it stood, with what it shows now', () => {
    const loaded = '```tabella id=t\n[["A"],[1]]\n```\n[[board t]] Mappa. [[beside a.ts as=lavoro]] [[focus lavoro 3]] Codice. [[open b.ts as=lavoro]] Altro.\n\nQui.';
    const { text, cues } = replayFrom(loaded, loaded.indexOf('Qui'));
    expect(text.split('\n').slice(-2)).toEqual(['[[board t]] [[beside b.ts as=lavoro]]', 'Qui.']);
    expect(cues).toEqual([0, 3]);   // the rebuilt pane relights the chip of the new content
    // the first pane changes content when a second one already exists: it comes back first, the second stays beside it
    const first = '[[open a.ts as=uno]] Uno. [[beside c.ts as=due]] Due. [[open b.md as=uno]] Tre.\n\nQuattro.';
    expect(replayFrom(first, first.indexOf('Quattro'))).toEqual({ text: '[[open b.md as=uno]] [[beside c.ts as=due]]\nQuattro.', cues: [2, 1] });
  });

  it('follows the voice paragraph by paragraph from the words already said', () => {
    const words = (n: number): Part[] => Array.from({ length: n }, () => ({ word: 'w' }));
    const paragraphs = [words(2), [{ chip: { path: 'a.ts', focus: null, marks: [], notes: [], words: [] }, also: [] }], words(3), words(1)];
    expect([0, 1, 2, 3, 4, 5, 6, 9].map(said => readingAt(paragraphs, 0, said))).toEqual([0, 0, 0, 2, 2, 2, 3, 3]);
    expect(readingAt(paragraphs, 2, 0)).toBe(2);
  });
});
