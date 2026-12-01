import { describe, expect, it } from 'vitest';
import { Lead } from './lead';

describe('lead: the large pane changes slowly', () => {
  it('stays put while the voice alternates every sentence', () => {
    const lead = new Lead();
    lead.take('codice');
    for (let i = 0; i < 6; i++) {
      lead.visit(i % 2 ? 'codice' : 'mappa');
      expect(lead.sentence()).toBe(false);
      expect(lead.name).toBe('codice');
    }
  });

  it('moves when the voice stays on the other pane for two sentences in a row', () => {
    const lead = new Lead();
    lead.take('codice');
    lead.visit('mappa');                  // at a sentence start: this sentence and the next on the map
    expect(lead.sentence()).toBe(false);
    lead.visit('mappa');                  // more cues on the same map do not reset the wait
    expect(lead.sentence()).toBe(true);
    expect(lead.name).toBe('mappa');
  });

  it('a return to the large pane resets the wait', () => {
    const lead = new Lead();
    lead.take('codice');
    lead.visit('mappa'); lead.sentence();
    lead.visit('codice'); lead.visit('mappa'); lead.sentence();
    expect(lead.name).toBe('codice');
  });

  it('a strong signal moves it at once; a closed lead passes to the active pane', () => {
    const lead = new Lead();
    lead.visit('mappa');
    expect(lead.name).toBe('mappa');      // the first pane takes the lead right away
    lead.visit('codice');
    lead.take('codice');
    expect(lead.name).toBe('codice');
    expect(lead.sentence()).toBe(false);
    lead.keep(['mappa'], 'mappa');
    expect(lead.name).toBe('mappa');
  });
});
