import type { Desk, Viewer } from './viewers';
import { store } from '../core/store';
import { moving } from '../ui/motion';

/** A sheet and its gestures. Each pane owns its scrolling and its viewer. */
export class Pane implements Desk {
  paper!: HTMLElement;
  viewer: Viewer | null = null;
  private waiting: ((viewer: Viewer | null) => void) | null = null;
  private targets: (Element | null | undefined)[] = [];
  private x = 0;
  constructor(readonly key: number, readonly name: string, private update: (patch: { where?: string; focusing?: boolean; label?: string }) => void) {}
  drawn() { return new Promise<Viewer | null>(done => { this.waiting = done; }); }
  ready(viewer: Viewer) { this.viewer = viewer; this.waiting?.(viewer); this.waiting = null; }
  release() { this.waiting?.(null); this.waiting = null; }
  async focus(arg: string) {
    this.update({ focusing: true }); this.x = 0;
    this.where(await this.viewer?.focus?.(arg) ?? ''); this.aim();
  }
  private band = () => this.paper.querySelector<HTMLElement>('.sticky')?.offsetHeight ?? 0;
  target = (first?: Element | null, last?: Element | null) => { this.targets = [first, last ?? first]; };
  side = (x: number) => { this.x = x; this.aim(); };
  where = (where: string) => this.update({ where });
  aim = () => {
    const [a, b] = this.targets;
    if (!a || !b || !store.get().stage.follow) return;
    const behavior = moving() ? 'smooth' : 'auto';
    if (a.ownerDocument !== document) { a.scrollIntoView({ block: 'center', behavior }); return; }
    const host = this.paper.getBoundingClientRect(), first = a.getBoundingClientRect(), last = b.getBoundingClientRect(), pad = this.band();
    this.paper.scrollTo({ top: Math.max(0, first.top - host.top + this.paper.scrollTop - pad - Math.max(28, (this.paper.clientHeight - pad - (last.bottom - first.top)) / 2)), left: Math.max(0, this.x), behavior });
  };
  bring = (el: Element) => {
    const r = el.getBoundingClientRect(), host = this.paper.getBoundingClientRect();
    if (el.ownerDocument !== document ? r.top > 16 && r.bottom < el.ownerDocument.defaultView!.innerHeight - 16 : r.top > host.top + this.band() + 16 && r.bottom < host.bottom - 16) return;
    this.target(el); this.aim();
  };
  glide = (el: Element) => this.paper.scrollTo({ top: el.getBoundingClientRect().top - this.paper.getBoundingClientRect().top + this.paper.scrollTop - this.band() - 16, behavior: moving() ? 'smooth' : 'auto' });
  drift = () => { if (store.get().playing) store.stage({ follow: false }); };
}
