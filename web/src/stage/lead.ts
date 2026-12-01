/* The lead: with two panes side by side, the one that gets the larger share (62/38).
   The voice jumping between panes every sentence must not make the sizes dance: the lead moves
   to the other pane only when the voice stays there for two sentences in a row. Opening a pane, changing its
   content or picking it by hand gives it the lead immediately. */

const SENTENCES = 2;

export class Lead {
  name: string | null = null;
  private candidate: string | null = null;
  private heard = 0;              // sentences started with the voice on the candidate

  // A strong signal: the pane takes the lead now.
  take(name: string | null) { this.name = name; this.candidate = null; }

  // The voice moves to a pane: going back to the lead resets the wait.
  visit(name: string) {
    if (this.name === null || name === this.name) this.take(name);
    else if (name !== this.candidate) { this.candidate = name; this.heard = 0; }
  }

  // A sentence starts; true if the lead changed.
  sentence() {
    if (this.candidate === null || ++this.heard < SENTENCES) return false;
    this.take(this.candidate);
    return true;
  }

  // The panes on stage: if the lead was closed, its place goes to the active pane.
  keep(names: string[], active: string | null) {
    if (this.name === null || !names.includes(this.name)) this.take(active);
    if (this.candidate !== null && !names.includes(this.candidate)) this.candidate = null;
  }
}
