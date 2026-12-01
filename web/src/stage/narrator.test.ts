import { describe, expect, it } from 'vitest';
import { Narrator } from './narrator';

function setup() {
  let now = 0;
  const log: string[] = [];
  const narrator = new Narrator(() => now, {
    sentence: words => log.push(`« ${words.map(w => w.text).join(' ')}`),
    word: w => log.push(w.text),
    fire: (cue, index) => log.push(`${index}:${cue.verb}`),
  });
  return { narrator, log, at: (t: number) => { now = t; narrator.tick(); } };
}

describe('voice: commands follow the audio clock', () => {
  it('finishes words and trailing cues while the next sentence is still generating', () => {
    const { narrator, log, at } = setup();
    narrator.pace = 1;
    narrator.audio('ab cd [[close]]', 0, 1, 1);
    narrator.audio('ab cd [[close]]', 1, 1, 1, true);
    at(1);
    expect(log).toEqual(['« ab cd', 'ab', 'cd']);
    at(2);
    expect(log.at(-1)).toBe('0:close');
    expect(narrator.pending).toBe(false);
    narrator.audio('Dopo.', 10, 1, 2, true);
    at(9);
    expect(log).not.toContain('Dopo.');
    at(11);
    expect(log.slice(-2)).toEqual(['« Dopo.', 'Dopo.']);
    expect(narrator.pending).toBe(false);
  });

  it('times words by characters over the buffer and fires a command at the word after it', () => {
    const { narrator, log, at } = setup();
    // "aaa [[mark 1 x]] bbbbbbb": 4 + 8 = 12 characters; the second word starts at 4/12 of the duration
    narrator.audio('aaa [[mark 1 x]] bbbbbbb', 10, 3, 1);
    narrator.complete();
    at(9.9);
    expect(log).toEqual([]);
    at(10);
    expect(log).toEqual(['« aaa bbbbbbb', 'aaa']);
    at(10.99);
    expect(log).toHaveLength(2);
    at(11);
    expect(log.slice(2)).toEqual(['0:mark', 'bbbbbbb']);
    expect(narrator.pending).toBe(true);
    at(13);
    expect(narrator.pending).toBe(false);
  });

  it('joins the chunks of one sentence and only trusts the length once the next sentence arrives', () => {
    const { narrator, log, at } = setup();
    narrator.pace = 1;   // one second per character, for easy estimates
    narrator.audio('ab [[focus 2]] cd', 0, 1, 2);
    narrator.audio('ab [[focus 2]] cd', 1, 1, 2);
    // 6 characters estimated: 6 s; after 2 s of audio we are at 1/3, the second word starts halfway
    at(2);
    expect(log).toEqual(['« ab cd', 'ab']);
    narrator.audio('Dopo.', 2, 1, 4);   // the previous sentence is closed: it lasts 2 s, the second word was at 1 s
    at(2);
    expect(log).toEqual(['« ab cd', 'ab', '0:focus', 'cd', '« Dopo.', 'Dopo.']);
    expect(narrator.pace).toBeCloseTo(2 / 6);
  });

  it('fires a commands-only sentence when the audio before it is over, and trailing commands at sentence end', () => {
    const { narrator, log, at } = setup();
    narrator.audio('Fine. [[mark 3 y]]', 1, 1, 5);
    narrator.cues('[[close]]');
    expect(log).toEqual([]);
    at(1.5);
    expect(log).toEqual(['« Fine.', 'Fine.']);
    at(2);
    expect(log.slice(2)).toEqual(['0:mark', '1:close']);
  });

  it('fires commands right away when nothing is playing', () => {
    const { narrator, log } = setup();
    narrator.cues('[[open a.pdf]] [[focus p.1]]');
    expect(log).toEqual(['0:open', '1:focus']);
  });

  it('stops dead on interruption', () => {
    const { narrator, log, at } = setup();
    narrator.audio('una [[close]] due', 0, 1, 6);
    narrator.stop();
    at(5);
    expect(log).toEqual([]);
  });
});

describe('silent reading: commands follow the text, sentence by sentence', () => {
  it('fires each complete sentence as the text streams, the rest at the end', () => {
    const { narrator, log } = setup();
    narrator.begin(false);
    narrator.text('a', '[[open a.ts]] Ecco il fi');
    expect(log).toEqual([]);
    narrator.text('a', 'le. [[focus 3]] Riga');
    expect(log).toEqual(['« Ecco il file.', '0:open', 'Ecco', 'il', 'file.']);
    narrator.complete();
    expect(log.slice(5)).toEqual(['« Riga', '1:focus', 'Riga']);
  });

  it('switching the voice off mid-turn goes on from the text without repeating what already fired', () => {
    const { narrator, log, at } = setup();
    narrator.begin(true);
    narrator.text('a', '[[open a.ts]] Uno. [[focus 2]] Due. ');
    narrator.audio('[[open a.ts]] Uno.', 0, 1, 7);
    at(0);
    expect(log).toEqual(['« Uno.', '0:open', 'Uno.']);
    narrator.mute();
    expect(log.slice(3)).toEqual(['« Due.', '1:focus', 'Due.']);
    narrator.audio('[[focus 2]] Due.', 1, 1, 8);   // audio arriving later no longer counts
    at(3);
    expect(log).toHaveLength(6);
  });
});
