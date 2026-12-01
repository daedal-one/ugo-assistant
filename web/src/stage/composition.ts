import { BOARD, type Board } from './blocks';
import type { Cue } from './cues';

export type PaneState = { name: string; path: string; focus: string | null; marks: string[]; notes: string[]; ops: Cue[]; touched: number };
export type Snapshot = { active: string | null; panes: PaneState[]; boards: Board[] };
export const baseName = (path: string) => path.startsWith(BOARD) ? path.slice(BOARD.length) : /^https?:/.test(path) ? new URL(path).pathname.split('/').filter(Boolean).at(-1) || new URL(path).host : path.split('/').at(-1)!;

/** Composition semantics, shared by the stage and the transcript chips. */
export class Composition {
  panes: PaneState[] = [];
  active: string | null = null;
  boards = new Map<string, Board>();
  private tick = 0;

  define(board: Board) { this.boards.set(board.id, board); }
  get current() { return this.panes.find(p => p.name === this.active) ?? null; }
  snapshot(): Snapshot {
    return { active: this.active, boards: [...this.boards.values()], panes: this.panes.map(p => ({ ...p, marks: [...p.marks], notes: [...p.notes], ops: [...p.ops] })) };
  }
  restore(s: Snapshot) {
    this.panes = s.panes.map(p => ({ ...p, marks: [...p.marks], notes: [...p.notes], ops: [...p.ops] }));
    this.active = s.active;
    this.boards = new Map(s.boards.map(b => [b.id, b]));
    this.tick = Math.max(0, ...this.panes.map(p => p.touched));
  }
  promote(name: string) {
    const p = this.panes.find(p => p.name === name);
    if (p) { this.active = name; p.touched = ++this.tick; }
  }
  close(name?: string) {
    this.panes = name ? this.panes.filter(p => p.name !== name) : [];
    if (!this.panes.some(p => p.name === this.active)) this.active = [...this.panes].sort((a, b) => b.touched - a.touched)[0]?.name ?? null;
  }

  apply(cue: Cue): { pane: PaneState | null; arg: string } {
    const { verb } = cue;
    const alias = cue.arg.match(/(?:^|\s)as=([\w.-]+)/)?.[1], arg = cue.arg.replace(/(?:^|\s)as=\S+/, '').trim();
    if (verb === 'close') { this.close(arg ? this.named(arg)?.name ?? arg : undefined); return { pane: this.current, arg }; }
    if (['open', 'board', 'beside'].includes(verb)) {
      const path = verb === 'board' || verb === 'beside' && this.boards.has(arg) ? BOARD + arg : arg;
      // open and board replace the active pane; with as= and the name of a pane on stage they only change
      // its content: name and slot stay, and the other panes do not move.
      const into = verb !== 'beside' && alias ? this.panes.find(p => p.name === alias) : undefined;
      let pane = verb === 'beside' ? null : into ?? this.current;
      const wanted = alias ?? baseName(path);
      let name = wanted, n = 2;
      while (this.panes.some(p => p !== pane && p.name === name)) name = `${wanted}-${n++}`;
      if (pane) Object.assign(pane, { name, path, focus: null, marks: [], notes: [], ops: [] });
      else {
        pane = { name, path, focus: null, marks: [], notes: [], ops: [], touched: 0 };
        const at = verb === 'beside' && this.current ? this.panes.indexOf(this.current) + 1 : this.panes.length;
        this.panes.splice(at, 0, pane);
      }
      this.promote(pane.name);
      return { pane, arg };
    }
    const { pane, address } = this.target(arg);
    if (pane) {
      this.promote(pane.name);
      if (pane.path.startsWith(BOARD)) pane.ops.push({ ...cue, arg: address });
      else if (verb === 'focus') pane.focus = address;
      else if (verb === 'mark') pane.marks.push(address);
      else if (verb === 'note') pane.notes.push(address);
    }
    return { pane, arg: address };
  }

  // [[verb NAME ADDRESS]]: NAME is the name of an open pane or the id of a declared board (if the board
  // is not on stage the cue has nowhere to go); without NAME the active pane is used. Older replies
  // also wrote NAME.ADDRESS with a board open (vettori.A3:E3, percorso.b.B3:C3): those are still read.
  private target(arg: string): { pane: PaneState | null; address: string } {
    const first = arg.split(/\s+/)[0], rest = arg.slice(first.length).trim();
    if (this.boards.has(first) || this.panes.some(p => p.name === first)) return { pane: this.named(first), address: rest };
    const [, id, part] = first.match(/^([\w-]+)\.(.+)$/) ?? [];
    const board = id ? this.showing(id) ?? this.panes.find(p => p.name === id && p.path.startsWith(BOARD)) : null;
    return board ? { pane: board, address: `${part} ${rest}`.trim() } : { pane: this.current, address: arg };
  }
  // A pane by name, or else the one showing the board with that id.
  private named = (name: string) => this.panes.find(p => p.name === name) ?? this.showing(name);
  private showing = (id: string) => this.panes.find(p => p.path === BOARD + id) ?? null;
}
