import { describe, expect, it } from 'vitest';
import { label, parse, Reading, sentences, settled, tokenize } from './cues';

describe('tokenize', () => {
  it('separates commands, words and paragraph breaks', () => {
    expect(tokenize('[[open a.ts]] Ecco qui.\n\nPoi [[close]]fine')).toEqual([
      { cue: { verb: 'open', arg: 'a.ts', src: '[[open a.ts]]' } }, { word: 'Ecco' }, { word: 'qui.' }, { pause: true },
      { word: 'Poi' }, { cue: { verb: 'close', arg: '', src: '[[close]]' } }, { word: 'fine' },
    ]);
  });
  it('keeps a word glued to a command apart from it', () => {
    expect(tokenize('vedi[[mark 3 x]]')).toEqual([{ word: 'vedi' }, { cue: { verb: 'mark', arg: '3 x', src: '[[mark 3 x]]' } }]);
  });
});

describe('parse', () => {
  it('attaches each command to the word that follows it and leaves trailing ones in the tail', () => {
    const { words, tail } = parse('[[focus 9-13]] Il login: [[mark 12 session.active]] la sessione resta, ok. [[close]]');
    expect(words.map(w => [w.text, w.cues.map(c => c.verb)])).toEqual([
      ['Il', ['focus']], ['login:', []], ['la', ['mark']], ['sessione', []], ['resta,', []], ['ok.', []]]);
    expect(tail.map(c => c.verb)).toEqual(['close']);
  });
  it('never reads a code block aloud, and keeps it apart from the boards', () => {
    const raw = 'Ecco: [[open a.py]]\n```python\nx = 1 [[non un comando]]\n```\nFine.';
    expect(parse(raw)).toEqual({ words: [expect.objectContaining({ text: 'Ecco:' }), expect.objectContaining({ text: 'Fine.', cues: [expect.objectContaining({ verb: 'open' })] })], tail: [] });
    expect(tokenize(raw).filter(t => 'code' in t || 'block' in t)).toEqual([{ code: { lang: 'python', text: 'x = 1 [[non un comando]]' } }]);
  });
  it('marks the words bound to a mark until the next punctuation (subtitle highlight)', () => {
    const { words } = parse('Qui [[mark 1 x]] la sessione resta, poi basta.');
    expect(words.map(w => w.cued)).toEqual([false, true, true, true, false, false]);
    expect(words[1].starts).toBe(true);
  });
  it('omits expressive non-verbal vocal tags from speech words and transfers preceding cues', () => {
    const { words, tail } = parse('[[open a.ts]] [sigh] Purtroppo [laughter] non va.');
    expect(words.map(w => [w.text, w.cues.map(c => c.verb)])).toEqual([
      ['Purtroppo', ['open']], ['non', []], ['va.', []],
    ]);
    expect(tail).toEqual([]);
  });
});

describe('sentences', () => {
  it('splits like the voice does, never inside a command', () => {
    expect(sentences('Primo. [[note 3 attenzione: qui]] Secondo; terzo\nquarto', false))
      .toEqual({ list: ['Primo.', '[[note 3 attenzione: qui]] Secondo;', 'terzo'], used: 'Primo. [[note 3 attenzione: qui]] Secondo; terzo\n'.length });
    expect(sentences('quarto', true)).toEqual({ list: ['quarto'], used: 6 });
  });
});

describe('settled', () => {
  it('holds back the last word and any open command', () => {
    expect(settled('Ciao a tu')).toBe('Ciao a'.length);
    expect(settled('Ecco [[mark 12 se')).toBe('Ecco'.length);
    expect(settled('Ecco [[mark 12 x]]')).toBe('Ecco [[mark 12 x]]'.length);
    expect(settled('Fine [[mark', true)).toBe('Fine '.length);
  });
});

describe('Reading', () => {
  it('opens a view per file and a new one when focus moves after words', () => {
    const r = new Reading(), seen = [] as unknown[];
    const feed = (raw: string) => tokenize(raw).forEach(t => { if ('cue' in t) seen.push(r.cue(t.cue)); else if ('word' in t) r.word(t.word); });
    feed('[[open a.ts]] [[focus 9-13]] Il login [[mark 12 x]] [[focus 15-22]] Il secondo [[close]] fine');
    const [first, , , second] = seen as ({ path: string; focus: string; marks: string[]; words: string[] } | null)[];
    expect(first).toMatchObject({ path: 'a.ts', focus: '9-13', marks: ['12 x'], words: ['Il', 'login'] });
    expect(seen[1]).toBeNull();   // the first focus stays on the view just opened
    expect(second).toMatchObject({ path: 'a.ts', focus: '15-22', words: ['Il', 'secondo'] });
    expect(r.current).toBeNull();
  });
  it('labels references like the mock', () => {
    expect(label({ path: 'tests/hermes.spec.ts', focus: '9-13', marks: [], notes: [], words: [] })).toBe('hermes.spec.ts:9–13');
    expect(label({ path: 'rendiconto.pdf', focus: 'p.3', marks: [], notes: [], words: [] })).toBe('rendiconto.pdf p.3');
    expect(label({ path: 'https://www.megaditta.it/c/14', focus: null, marks: [], notes: [], words: [] })).toBe('megaditta.it');
  });
});
