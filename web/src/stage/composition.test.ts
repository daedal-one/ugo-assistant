import { describe, expect, it } from 'vitest';
import { Composition } from './composition';
import { Reading, settled, tokenize } from './cues';
import { replayFrom } from '../core/replay';
const cue = (verb: string, arg = '') => ({ verb, arg, src: `[[${verb} ${arg}]]` });
const raw = '```grafico id=loss title="loss"\ntipo: linea\nassi: epoca, loss\n1,2.4\n```\n[[open train.py as=codice]] [[focus 18-31]] Eccolo.\n\n[[beside loss as=grafico]] [[add loss 2,1.6]] Secondo.\n\n[[focus codice 21-26]] Terzo.';

describe('composition contract', () => {
  it('keeps file focus with a dotted alias separate from a board with the same basename', () => {
    const scene = new Composition();
    scene.define({ id: 'vettori', lang: 'tabella', title: 'vettori', src: '[["A"],[1]]', reveal: 'all' });
    scene.apply(cue('board', 'vettori'));
    scene.apply(cue('beside', 'vettori.ts'));
    scene.apply(cue('focus', 'vettori.ts 1-3'));
    expect(scene.current!.name).toBe('vettori.ts');
    expect(scene.current!.focus).toBe('1-3');
    expect(scene.panes[0].ops).toEqual([]);
  });
  it('routes table focus by board id after another pane becomes active, and preserves it on replay', () => {
    const raw = '```tabella id=vettori\n[["Token","v1"],["gatto",0.7]]\n```\n[[board vettori as=dati]][[step vettori 1]] Il vettore.\n\n[[beside a.ts as=codice]][[focus codice 1-3]] Il codice.\n\n[[focus vettori.A2:B2]][[mark vettori.B2]] Le celle.';
    const reading = new Reading();
    for (const t of tokenize(raw)) {
      if ('block' in t && t.block) reading.define(t.block);
      else if ('cue' in t) reading.cue(t.cue);
      else if ('word' in t) reading.word(t.word);
    }
    const snapshot = reading.current!.composition!;
    expect(snapshot.active).toBe('dati');
    expect(snapshot.boards[0].lang).toBe('tabella');
    expect(snapshot.panes[0].ops.map(c => c.verb)).toEqual(['step', 'focus', 'mark']);
    const replay = replayFrom(raw, raw.indexOf('Le celle.'));
    expect(replay.text).toContain('```tabella id=vettori');
    expect(replay.text).toContain('[[step vettori 1]]');
    expect(replay.text).toContain('[[focus vettori.A2:B2]]');
    expect(replay.text).toContain('[[mark vettori.B2]]');
  });
  it('keeps files and boards together, routes by alias or board id, closes one', () => {
    const s = new Composition();s.define({ id: 'loss', title: 'loss', lang: 'grafico', src: '1,2.4', reveal: 'all' });
    s.apply(cue('open', 'train.py as=codice'));s.apply(cue('beside', 'loss as=grafico'));
    expect(s.panes.map(p => p.path)).toEqual(['train.py','lavagna:loss']);
    s.apply(cue('focus','codice 21-26'));expect(s.current?.name).toBe('codice');
    s.apply(cue('add','loss 2,1.6'));expect(s.current?.name).toBe('grafico');
    s.apply(cue('close','codice'));expect(s.panes.map(p=>p.name)).toEqual(['grafico']);
  });
  it('snapshots do not change when the following explanation updates the graph', () => {
    const s = new Composition();s.apply(cue('board','loss'));s.apply(cue('add','loss 1,2.4'));
    const first = s.snapshot();s.apply(cue('add','loss 2,1.6'));
    expect(first.panes[0].ops).toHaveLength(1);
    s.restore(first);expect(s.current?.ops).toHaveLength(1);
  });
  it('never releases a partial fence into the transcript and registers it after every possible split', () => {
    const end = raw.indexOf('```\n[[open')+3;
    for (let i=1;i<=end;i++) expect(tokenize(raw.slice(0,settled(raw.slice(0,i)))).filter(t=>'word' in t)).toEqual([]);
    const tokens=tokenize(raw);expect(tokens.filter(t=>'block' in t)).toHaveLength(1);
    expect(tokens.filter(t=>'word' in t).map(t=>'word' in t&&t.word)).toEqual(['Eccolo.','Secondo.','Terzo.']);
  });
  it('treats control-like text inside a board as content, not an unfinished command', () => {
    const raw = '```mermaid id=f\nflowchart LR\na["[[esempio"]\n```\n[[board f]] Guarda.';
    expect(settled(raw, true)).toBe(raw.length);
    expect(tokenize(raw).filter(t => 'cue' in t)).toHaveLength(1);
  });
  it('replay from a paragraph restores both panes and accumulated graph data', () => {
    const result=replayFrom(raw,raw.indexOf('[[focus codice'));
    expect(result.text).toContain('```grafico id=loss');
    expect(result.text).toContain('[[open train.py as=codice]]');
    expect(result.text).toContain('[[beside loss as=grafico]]');
    expect(result.text).toContain('[[add loss 2,1.6]]');
    expect(result.cues).toEqual([0,1,2,3,4]);
  });
  it('reading references retain the complete stage', () => {
    const r=new Reading();
    for(const t of tokenize(raw)){if('block' in t&&t.block)r.define(t.block);else if('cue' in t)r.cue(t.cue);else if('word' in t)r.word(t.word);}
    expect(r.current?.composition?.panes).toHaveLength(2);
    expect(r.current?.composition?.boards[0].id).toBe('loss');
  });
});

describe('one command form: [[verbo NOME INDIRIZZO]]', () => {
  const scene = () => {
    const s = new Composition();
    s.define({ id: 'vettori', lang: 'tabella', title: 'Vettori', src: '[["Token","v1"],["gatto",0.7]]', reveal: 'all' });
    s.define({ id: 'percorso', lang: 'mermaid', title: 'Percorso', src: 'flowchart LR\na --> b', reveal: 'progressive' });
    s.define({ id: 'loss', lang: 'grafico', title: 'Loss', src: '1,2.1', reveal: 'all' });
    return s;
  };
  const ops = (s: Composition, name: string) => s.panes.find(p => p.name === name)!.ops.map(c => `${c.verb} ${c.arg}`);

  it('names a board by its id and a file by as=, and hands the viewer only the address', () => {
    const s = scene();
    s.apply(cue('open', 'train.py as=codice'));
    s.apply(cue('beside', 'loss'));
    expect(s.apply(cue('note', 'codice 41 calcola i gradienti'))).toMatchObject({ pane: { name: 'codice' }, arg: '41 calcola i gradienti' });
    expect(s.apply(cue('add', 'loss 5,0.9'))).toMatchObject({ pane: { name: 'loss' }, arg: '5,0.9' });
    s.apply(cue('board', 'percorso'));
    s.apply(cue('show', 'percorso a'));
    s.apply(cue('mark', 'percorso b B3:C3'));
    s.apply(cue('note', 'percorso b B3 vettore di gatto'));
    expect(ops(s, 'percorso')).toEqual(['show a', 'mark b B3:C3', 'note b B3 vettore di gatto']);
    s.apply(cue('beside', 'vettori'));
    expect(s.apply(cue('focus', 'vettori A3:E3')).arg).toBe('A3:E3');
  });

  it('without NOME applies to the active pane', () => {
    const s = scene();
    s.apply(cue('board', 'percorso'));
    s.apply(cue('show', 'a'));
    s.apply(cue('beside', 'train.py as=codice'));
    s.apply(cue('focus', '30-48'));
    expect(ops(s, 'percorso')).toEqual(['show a']);
    expect(s.current).toMatchObject({ name: 'codice', focus: '30-48' });
  });

  it('a declared board that is not on stage takes no command, and nothing else gets it', () => {
    const s = scene();
    s.apply(cue('board', 'vettori'));
    expect(s.apply(cue('show', 'percorso a')).pane).toBeNull();
    expect(ops(s, 'vettori')).toEqual([]);
  });

  it('still reads the previous forms: NOME.INDIRIZZO, mini-table NOME.nodo.celle, as= on boards', () => {
    const s = scene();
    s.apply(cue('board', 'percorso'));
    s.apply(cue('show', 'percorso.a'));
    s.apply(cue('focus', 'percorso.b.B3:C3'));
    s.apply(cue('show', 'percorso.a>b'));
    expect(ops(s, 'percorso')).toEqual(['show a', 'focus b.B3:C3', 'show a>b']);
    s.apply(cue('beside', 'vettori as=dati'));
    s.apply(cue('focus', 'vettori.A3:E3'));
    s.apply(cue('note', 'vettori.C3 tre coordinate'));
    s.apply(cue('step', 'vettori 2'));
    s.apply(cue('mark', 'dati.C3'));
    expect(ops(s, 'dati')).toEqual(['focus A3:E3', 'note C3 tre coordinate', 'step 2', 'mark C3']);
    s.apply(cue('beside', 'loss as=grafico'));
    s.apply(cue('add', 'grafico 2,1.6'));
    s.apply(cue('add', 'loss 3,1.2'));
    expect(ops(s, 'grafico')).toEqual(['add 2,1.6', 'add 3,1.2']);
  });

  it('open and board with as= and the name of a pane on stage change only that pane, which keeps name and place', () => {
    const s = scene();
    s.apply(cue('board', 'percorso'));
    s.apply(cue('show', 'percorso a'));
    s.apply(cue('beside', 'train.py as=lavoro'));
    s.apply(cue('show', 'percorso b'));            // the voice goes back to the map: it becomes the active pane
    s.apply(cue('board', 'vettori as=lavoro'));
    expect(s.panes.map(p => [p.name, p.path])).toEqual([['percorso', 'lavagna:percorso'], ['lavoro', 'lavagna:vettori']]);
    expect(ops(s, 'percorso')).toEqual(['show a', 'show b']);
    expect(s.current!.name).toBe('lavoro');
    expect(s.apply(cue('focus', 'vettori B2:B4'))).toMatchObject({ pane: { name: 'lavoro' }, arg: 'B2:B4' });   // the board answers to its id
    s.apply(cue('open', 'main.py as=lavoro'));
    expect(s.panes.map(p => [p.name, p.path])).toEqual([['percorso', 'lavagna:percorso'], ['lavoro', 'main.py']]);
    expect(s.panes[1].ops).toEqual([]);
    s.apply(cue('close', 'lavoro'));
    expect(s.panes.map(p => p.name)).toEqual(['percorso']);
    expect(s.current!.name).toBe('percorso');
  });

  it('with as= and a name not on stage, open and board still replace the active pane and take the name', () => {
    const s = scene();
    s.apply(cue('board', 'percorso'));
    s.apply(cue('beside', 'train.py as=codice'));
    s.apply(cue('board', 'vettori as=dati'));
    expect(s.panes.map(p => [p.name, p.path])).toEqual([['percorso', 'lavagna:percorso'], ['dati', 'lavagna:vettori']]);
    s.apply(cue('focus', 'percorso a'));
    s.apply(cue('open', 'b.md as=nota'));
    expect(s.panes.map(p => [p.name, p.path])).toEqual([['nota', 'b.md'], ['dati', 'lavagna:vettori']]);
  });

  it('closes a board by its id even when it was opened with another name', () => {
    const s = scene();
    s.apply(cue('open', 'a.ts as=codice'));
    s.apply(cue('beside', 'vettori as=dati'));
    s.apply(cue('close', 'vettori'));
    expect(s.panes.map(p => p.name)).toEqual(['codice']);
  });
});
