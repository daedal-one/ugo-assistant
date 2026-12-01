import { why } from '../core/api';
import { store, type OpenFile } from '../core/store';
import { moving } from '../ui/motion';
import type { Cue, View } from './cues';
import { BOARD, type Board } from './blocks';
import { Composition } from './composition';
import { Lead } from './lead';
import { Pane } from './pane';
import { labelOf, type Viewer } from './viewers';

export type StagePane = { name: string; file: OpenFile; touched: number; label: string; where: string; focusing: boolean };

/** Runs the direction in order; the model composes, the stage lays out. */
export class Director {
  private scene = new Composition();
  private lead = new Lead();
  private panes = new Map<number, Pane>();
  private serial = 0;
  private chain = Promise.resolve();
  private run = 0;
  private dismissed = false;

  constructor(private fail: (message: string) => void) {}
  define(board: Board) { this.scene.define(board); }
  board(id: string) { return this.scene.boards.get(id); }
  desk(key: number) { return this.panes.get(key)!; }
  ready(key: number, viewer: Viewer) { this.panes.get(key)?.ready(viewer); }
  cue(c: Cue) { this.queue(async run => {
    const { pane, arg } = this.scene.apply(c);
    if (c.verb === 'close') { this.sync(); if (!this.scene.panes.length) await this.setStage(false, run); return; }
    if (['open', 'board', 'beside'].includes(c.verb)) {
      this.lead.take(pane!.name);
      const previous = store.get().stage.panes.find(p => p.name === pane!.name);
      // A new file instance remounts its viewer even when the alias is reused.
      if (previous) this.release(previous.file.key);
      const done = this.mount(pane!.name, pane!.path);
      this.sync();
      if (!this.dismissed) await this.setStage(true, run);
      const desk = await done;
      if (run !== this.run || !desk) return;
    } else {
      if (pane) this.lead.visit(pane.name);
      this.sync();
      if (!pane) return;
      const entry = store.get().stage.panes.find(p => p.name === pane.name), desk = entry && this.panes.get(entry.file.key);
      if (!desk?.viewer) return;
      if (pane.path.startsWith(BOARD)) desk.viewer.cue?.(c.verb, arg);
      else if (c.verb === 'focus') await desk.focus(arg);
      else if (c.verb === 'mark') await desk.viewer.mark?.(arg);
      else if (c.verb === 'note') await desk.viewer.note?.(arg);
    }
  }); }

  // A sentence starts: the voice has stayed one more sentence where it was.
  sentence() { this.queue(async () => { if (this.lead.sentence()) this.sync(); }); }

  show(view: View) { this.queue(async run => {
    this.clear();
    if (view.composition) this.scene.restore(view.composition);
    else {
      this.scene.apply({ verb: 'open', arg: view.path, src: '' });
      Object.assign(this.scene.current!, { focus: view.focus, marks: [...view.marks], notes: [...view.notes] });
    }
    this.lead.take(this.scene.active);
    const draws = this.scene.panes.map(p => this.mount(p.name, p.path));
    this.sync(); await this.setStage(true, run);
    const desks = await Promise.all(draws);
    if (run !== this.run) return;
    for (let i = 0; i < desks.length; i++) {
      const desk = desks[i], p = this.scene.panes[i];
      if (!desk) continue;
      if (p.focus) await desk.focus(p.focus);
      for (const mark of p.marks) await desk.viewer?.mark?.(mark);
      for (const note of p.notes) await desk.viewer?.note?.(note);
      for (const op of p.ops) desk.viewer?.cue?.(op.verb, op.arg, true);
    }
  }); }

  begin() { this.dismissed = false; }
  hush() {
    this.run++; this.chain = Promise.resolve();
    for (const p of this.panes.values()) p.release();
    store.stage({ follow: true });
  }
  dismiss(name?: string) {
    if ((!name || this.scene.panes.length === 1) && store.get().playing) this.dismissed = true;
    this.scene.close(name); this.sync();
    if (!this.scene.panes.length) void this.setStage(false, this.run);
  }
  promote(name: string) { this.scene.promote(name); this.lead.take(this.scene.active); this.sync(); }
  follow() { store.stage({ follow: true }); for (const p of this.panes.values()) p.aim(); }
  reset() { this.hush(); this.clear(); this.scene = new Composition(); this.lead = new Lead(); document.body.classList.remove('on-stage'); store.stage({ on: false, panes: [], active: null, lead: null, view: null, logPin: null }); }

  private queue(job: (run: number) => Promise<void>) {
    const run = this.run;
    this.chain = this.chain.then(() => run === this.run ? job(run) : undefined).catch(error => { if (run === this.run) this.fail(why(error)); });
  }
  private release(key: number) { this.panes.get(key)?.release(); this.panes.delete(key); }
  private clear() { for (const key of this.panes.keys()) this.release(key); store.stage({ panes: [] }); }
  private mount(name: string, path: string) {
    const key = ++this.serial;
    const desk = new Pane(key, name, patch => store.stage({ panes: store.get().stage.panes.map(p => p.file.key === key ? { ...p, ...patch } : p) }));
    this.panes.set(key, desk);
    const waiting = desk.drawn();
    const label = path.startsWith(BOARD) ? this.board(path.slice(BOARD.length))?.title ?? path.slice(BOARD.length) : labelOf(path);
    store.stage({ panes: [...store.get().stage.panes.filter(p => p.name !== name), { name, file: { key, path }, label, where: '', focusing: false, touched: this.scene.panes.find(p => p.name === name)!.touched }] });
    return waiting.then(viewer => viewer ? desk : null);
  }
  private sync() {
    const live = this.scene.panes;
    for (const p of store.get().stage.panes) if (!live.some(s => s.name === p.name && s.path === p.file.path)) this.release(p.file.key);
    const panes = live.flatMap(p => { const current = store.get().stage.panes.find(s => s.name === p.name && s.file.path === p.path); return current ? [{ ...current, touched: p.touched }] : []; });
    this.lead.keep(live.map(p => p.name), this.scene.active);
    store.stage({ panes, active: this.scene.active, lead: this.lead.name });
  }
  private setStage(on: boolean, run: number) {
    if (run !== this.run || store.get().stage.on === on) return Promise.resolve();
    const apply = () => { if (run === this.run) { document.body.classList.toggle('on-stage', on); store.stage({ on }); } };
    if (!document.startViewTransition || !moving()) { apply(); return Promise.resolve(); }
    const transition = document.startViewTransition(apply); transition.ready.catch(() => {});
    return transition.finished;
  }
}
