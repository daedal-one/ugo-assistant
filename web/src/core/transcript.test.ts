import { describe, expect, it } from 'vitest';
import { Transcript, type Message, type Part } from './transcript';

const text = (parts: Part[]) => parts.map(p => 'chip' in p ? `[${p.chip.path}${p.chip.focus ? ' ' + p.chip.focus : ''}]` : 'code' in p ? `\`${p.code.lang}\`` : p.word).join(' ');
const ugo = (m: Message[]) => m.filter((x): x is Extract<Message, { role: 'ugo' }> => x.role === 'ugo');

describe('transcript', () => {
  it('shows the model text without commands, with a reference where something opens or moves', () => {
    let messages: Message[] = [];
    const t = new Transcript(m => { messages = m; });
    t.user('Quali erano i casi?', 1);
    t.delta('i1', 'Ecco. [[open a.ts]] [[focus 9-13]] Il login [[ma', 1);
    expect(ugo(messages)[0].paragraphs.map(text)).toEqual(['Ecco.', '[a.ts 9-13] Il login']);   // the half-written cue stays out
    t.delta('i1', 'rk 12 x]] resta. [[focus 15-22]] Poi\n\naltro [[close]] Fine.', 1);
    t.end();
    expect(ugo(messages)[0].paragraphs.map(text)).toEqual(['Ecco.', '[a.ts 9-13] Il login resta. [a.ts 15-22] Poi', 'altro', 'Fine.']);
    expect(messages[0]).toMatchObject({ role: 'you', text: 'Quali erano i casi?' });
  });

  it('hides vocal metatags from displayed transcript text while preserving raw output', () => {
    let messages: Message[] = [];
    const t = new Transcript(m => { messages = m; });
    t.delta('i1', 'Ah [sospiro] purtroppo [sigh] [laughter] è fallito! ', 1);
    t.end();
    expect(ugo(messages)[0].paragraphs.map(text)).toEqual(['Ah purtroppo è fallito!']);
    expect(ugo(messages)[0].raw).toBe('Ah [sospiro] purtroppo [sigh] [laughter] è fallito! ');
  });

  it('hides a vocal metatag even when punctuation is stuck to it', () => {
    let messages: Message[] = [];
    const t = new Transcript(m => { messages = m; });
    t.delta('i1', 'Funziona [risata]. Bene [sigh], andiamo.', 1);
    t.end();
    expect(ugo(messages)[0].paragraphs.map(text)).toEqual(['Funziona Bene andiamo.']);
  });

  it('links each command of the turn to the view it leaves on screen, across messages', () => {
    const t = new Transcript(() => {});
    t.delta('i1', '[[open a.ts]] Uno ', 4);
    t.delta('i2', '[[mark 3 x]] due [[close]] ', 4);
    const open = t.cueView(4, 0);
    expect(open).toMatchObject({ path: 'a.ts', marks: ['3 x'] });
    expect(t.cueView(4, 1)).toBe(open);
    expect(t.cueView(4, 2)).toBeNull();
    expect(t.cueView(3, 0)).toBeUndefined();
  });

  it('cuts an interrupted answer and renders history the same way, older pages on top', () => {
    let messages: Message[] = [];
    const t = new Transcript(m => { messages = m; });
    t.delta('i1', 'Parto dal login. Tag', 2);
    t.interrupted(2);
    expect(ugo(messages)[0]).toMatchObject({ cut: true, paragraphs: [[{ word: 'Parto' }, { word: 'dal' }, { word: 'login.' }, { word: 'Tag' }]] });
    t.clear();
    t.history([{ id: 'u', type: 'userMessage', content: [{ type: 'text', text: 'Apri il pdf' }], files: [] }, { id: 'a', type: 'agentMessage', text: '[[open r.pdf]] [[focus p.3]] Qui.' }]);
    t.history([{ id: 'old', type: 'agentMessage', text: 'Prima.' }, { id: 'a', type: 'agentMessage', text: 'doppione' }], true);
    expect(messages.map(m => m.id)).toEqual(['old', 'u', 'a']);
    expect(ugo(messages)[1]).toMatchObject({ live: false, paragraphs: [[{ chip: { path: 'r.pdf', focus: 'p.3' } }, { word: 'Qui.' }]] });
    expect(messages[1]).toMatchObject({ role: 'you', text: 'Apri il pdf', files: [] });
  });

  it('gives a replayed answer its raw text and the references it lit the first time', () => {
    let messages: Message[] = [];
    const t = new Transcript(m => { messages = m; });
    t.history([{ id: 'a', type: 'agentMessage', text: '[[open r.pdf]] [[focus p.3]] Qui.' }]);
    expect(ugo(messages)[0]).toMatchObject({ raw: '[[open r.pdf]] [[focus p.3]] Qui.', ended: true });
    t.replay('a', 7, [0, 1]);
    const [first] = ugo(messages)[0].paragraphs[0];
    if (!('chip' in first)) throw new Error('manca il riferimento');
    expect(t.cueView(7, 1)).toBe(first.chip);   // the same object: the chip lights up again
  });

  it('merges references with no words between them into one, with the last state, and lights it for each of them', () => {
    let messages: Message[] = [];
    const t = new Transcript(m => { messages = m; });
    t.delta('i1', '[[open a.ts]] Uno. [[focus 3-4]] [[focus 9-10]] [[mark 9 x]] Due. ', 5);
    const [first, , merged] = ugo(messages)[0].paragraphs[0];
    expect(ugo(messages)[0].paragraphs.map(text)).toEqual(['[a.ts] Uno. [a.ts 9-10] Due.']);
    if (!('chip' in merged) || !('chip' in first)) throw new Error('mancano i riferimenti');
    expect(merged.chip).toMatchObject({ focus: '9-10', marks: ['9 x'] });
    expect(merged.also).toEqual([t.cueView(5, 1)]);                // the focus 3-4 is now summarized here
    expect([t.cueView(5, 2), t.cueView(5, 3)]).toEqual([merged.chip, merged.chip]);
    expect(first.also).toEqual([]);
  });

  it('does not repeat a reference equal to the previous one, even from the paragraph before: that one takes the last state', () => {
    let messages: Message[] = [];
    const t = new Transcript(m => { messages = m; });
    const raw = '```tabella id=t title="Tabella"\n[["A"],[1],[2]]\n```\n[[board t]] Uno. [[focus t A2]] Due. [[focus t A3]] Tre.\n\n[[focus t A2]] Quattro.';
    t.history([{ id: 'h', type: 'agentMessage', text: raw }]);
    const [reply] = ugo(messages);
    expect(reply.paragraphs.map(text)).toEqual(['[lavagna:t A2] Uno. Due. Tre.', 'Quattro.']);
    const [chip] = reply.paragraphs[0];
    if (!('chip' in chip)) throw new Error('manca il riferimento');
    expect(chip.also.map(v => v.focus)).toEqual([null, 'A2', 'A3']);
    expect(reply.starts.map(at => raw.slice(at, at + 11))).toEqual(['[[board t]]', '[[focus t A']);   // replay still starts from there
  });

  // The reported reply: the board, the file beside it, the board again and two paragraphs restarting from it.
  it('keeps the return to a board after a file, but not a board repeated at the start of the next paragraphs, live as in history', () => {
    const raw = '```mermaid id=pos title="Parola e posizione"\nflowchart LR\nids --> x\nx --> att\n```\n\n'
      + '[[board pos]] [[show pos ids]] Uno. [[beside a.py as=lavoro]] [[focus lavoro 29-33]] Due. [[show pos x]] Tre.\n\n'
      + '[[show pos att]] [[focus pos x>att]] Quattro.\n\n[[focus lavoro 1-2]] [[focus pos att]] Cinque.\n\n[[focus pos]]';
    let live: Message[] = [], stored: Message[] = [];
    const t = new Transcript(m => {
      live = m;
      for (const r of ugo(m)) expect(r.paragraphs.every(p => p.length)).toBe(true);   // never an empty paragraph, not even midway
    });
    for (const piece of raw.match(/.{1,5}/gs)!) t.delta('i1', piece, 1);
    t.end();
    new Transcript(m => { stored = m; }).history([{ id: 'h', type: 'agentMessage', text: raw }]);
    for (const messages of [live, stored]) {
      const [reply] = ugo(messages);
      expect(reply.paragraphs.map(text)).toEqual(['[lavagna:pos] Uno.', '[a.py 29-33] Due. [lavagna:pos] Tre.', 'Quattro.', 'Cinque.']);
      expect(reply.starts.map(at => raw.slice(at, at + 12))).toEqual(['[[board pos]', '[[beside a.p', '[[show pos a', '[[focus lavo']);
      const back = reply.paragraphs[1][2];
      if (!('chip' in back)) throw new Error('manca il ritorno alla lavagna');
      expect(back.chip.focus).toBe('');   // the latest state: focus removed at the end
      expect(back.also.map(v => `${v.path} ${v.focus}`)).toEqual(['lavagna:pos null', 'lavagna:pos x>att', 'a.py 1-2', 'lavagna:pos att']);
    }
  });

  it('knows where each paragraph starts in the raw text, live as in history', () => {
    const raw = '[[open a.ts]] Uno [[mark 1 x]].\n\n[[mark 2 y]] Due.\n\n[[close]] Tre [[open b.md]] Quattro.';
    let live: Message[] = [], stored: Message[] = [];
    const t = new Transcript(m => { live = m; });
    for (const piece of raw.match(/.{1,7}/gs)!) t.delta('i1', piece, 1);
    t.end();
    new Transcript(m => { stored = m; }).history([{ id: 'h', type: 'agentMessage', text: raw }]);
    for (const messages of [live, stored]) {
      const [reply] = ugo(messages);
      expect(reply.starts.map(at => raw.slice(at, at + 12))).toEqual(['[[open a.ts]', '[[mark 2 y]]', 'Tre [[open b', '[[open b.md]']);
      expect(reply.paragraphs.map(text)).toEqual(['[a.ts] Uno .', 'Due.', 'Tre', '[b.md] Quattro.']);
    }
  });

  it('keeps ordinary code blocks as code paragraphs, live and from history; only typed blocks with id= are boards', () => {
    const raw = 'Ecco il codice:\n```python\nprint("ciao")\n```\nE uno schema senza id:\n```mermaid\nflowchart LR\na --> b\n```\n'
      + '```tabella id=t\n[["A"],[1]]\n```\n[[board t]] Fine.';
    let live: Message[] = [], stored: Message[] = [];
    const t = new Transcript(m => { live = m; });
    for (const piece of raw.match(/.{1,5}/gs)!) t.delta('i1', piece, 1);
    t.end();
    new Transcript(m => { stored = m; }).history([{ id: 'h', type: 'agentMessage', text: raw }]);
    for (const messages of [live, stored]) {
      const [reply] = ugo(messages);
      expect(reply.paragraphs.map(text)).toEqual(['Ecco il codice:', '`python`', 'E uno schema senza id:', '`mermaid`', '[lavagna:t] Fine.']);
      expect(reply.paragraphs[1]).toEqual([{ code: { lang: 'python', text: 'print("ciao")' } }]);
      expect(reply.paragraphs[3]).toEqual([{ code: { lang: 'mermaid', text: 'flowchart LR\na --> b' } }]);
      expect(raw.slice(reply.starts[1], reply.starts[1] + 9)).toBe('```python');
    }
  });

  it('keeps the files of a message, live and from history', () => {
    let messages: Message[] = [];
    const t = new Transcript(m => { messages = m; });
    const files = [{ path: '/u/1/verbale.pdf', name: 'verbale.pdf' }];
    t.user('Riassuma', 1, files);
    t.history([{ id: 'h', type: 'userMessage', content: [{ type: 'text', text: 'Guardi' }], files }]);
    expect(messages).toMatchObject([{ role: 'you', text: 'Riassuma', files }, { role: 'you', text: 'Guardi', files }]);
  });
});
