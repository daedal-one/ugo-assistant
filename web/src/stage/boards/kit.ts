import type { Board } from '../blocks';
import type { Desk } from '../viewers';

/* The contract between the dispatcher and each board type, and the drawing pieces the types share. */

export type Room = { w: number; h: number };
export type Side = 'right' | 'left' | 'above' | 'below';
type Rect = { left: number; top: number; right: number; bottom: number; width: number; height: number };

// A board's stage, the same for every type.
export type Scene = {
  desk: Desk;
  lookup(id: string): Board | undefined;   // boards declared earlier: a schema's tables
  still(): boolean;                        // reopened from a chip: back to how it was, without animations
  repin(): void;                           // notes follow a redraw
};

// A drawn board: how its parts are found, how they are revealed, and the gestures only it can do.
export type Drawn = {
  label: string;
  parts(address: string): HTMLElement[];
  reveal(el: HTMLElement): void;            // makes the part visible along with whatever it needs
  steps?(): HTMLElement[];                  // the parts [[step]] reveals, in order
  whole?(): void;                           // everything is already revealed (the board appears whole)
  focus?(address: string): void;            // its own focus, after the shared one; an empty address clears it
  side?(): Side;                            // which side a note goes on
  place?(note: HTMLElement, at: HTMLElement): void;
  mark?(address: string): void;
  add?(address: string): void;
  set?(assignments: string): void;          // a scene's state: [[set NAME a=1; b='x']]
  resize?(): void;
  leave?(): void;
};

// Each type reads its block and draws it whole in the pane, with parts hidden where needed.
// A type that must wait for layout (the schema with containers) hands over the drawing when ready.
export type Kind = (box: HTMLElement, board: Board, scene: Scene, room: Room) => Drawn | Promise<Drawn>;

export const esc = (s: string | number) => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
export const r1 = (n: number) => Math.round(n * 10) / 10;
export const linesOf = (src: string) => src.split('\n').map(l => l.trim()).filter(Boolean);
export const headPath = (x: number, y: number, ux: number, uy: number, s = 8) =>
  `M${r1(x - ux * s - uy * s * .55)} ${r1(y - uy * s + ux * s * .55)}L${r1(x)} ${r1(y)}L${r1(x - ux * s + uy * s * .55)} ${r1(y - uy * s - ux * s * .55)}`;

// Named parts: nodes, arrows a>b, events, points, steps.
export const byPart = (box: HTMLElement, address: string) => [...box.querySelectorAll<HTMLElement>('[data-part]')].filter(e => e.dataset.part === address);

// The board fills the pane: grows up to double, shrinks down to half (below that, it scrolls). The viewBox is the
// whole schema, so the zoom does not change while parts are revealed. Notes find a free spot on their own.
export function fit(svg: SVGSVGElement, host: HTMLElement) {
  if (!host.clientWidth) return;
  const W = +svg.getAttribute('width')!, H = +svg.getAttribute('height')!;
  svg.style.width = Math.floor(W * Math.max(.5, Math.min(2, (host.clientWidth - 40) / W, (host.clientHeight - 40) / H))) + 'px';
}

// The board is laid out on the dossier's real space, even when it is not open yet.
export function onStage<T>(fn: () => T): T {
  const off = !document.body.classList.contains('on-stage');
  if (off) document.body.classList.add('on-stage');
  try { return fn(); } finally { if (off) document.body.classList.remove('on-stage'); }
}

export function uncover(el: Element, delay = 0) {
  if (el.classList.contains('on')) return false;
  (el as HTMLElement).style.setProperty('--d', delay + 'ms');
  el.getBoundingClientRect();   // the stroke must start from zero
  el.classList.add('on');
  return true;
}

// A part linked by arrows (schema, space): an arrow appears on its own once both its ends are on the board.
// First the arrows reaching the part, then the part, then the others.
export function arrive(box: HTMLElement, el: HTMLElement) {
  const id = el.dataset.part!, shown = (end: string) => end === id || byPart(box, end)[0]?.classList.contains('on');
  const due = [...box.querySelectorAll<HTMLElement>('.edge:not(.on)')].filter(e => shown(e.dataset.a!) && shown(e.dataset.b!));
  const lead = due.some(e => e.dataset.b === id) ? 380 : 0;
  due.forEach(e => uncover(e, e.dataset.b === id ? 0 : lead + 420));
  uncover(el, lead);
}

// Where the part will be when its animation ends: SVG nodes and points are measured without their running «pop».
export function rectOf(el: Element): Rect {
  const g = el.closest('.node, .pt');
  if (!g || !(el instanceof SVGGraphicsElement)) return el.getBoundingClientRect();
  const b = el.getBBox(), m = (g.parentNode as SVGGraphicsElement).getScreenCTM()!;
  const [p, q] = [new DOMPoint(b.x, b.y).matrixTransform(m), new DOMPoint(b.x + b.width, b.y + b.height).matrixTransform(m)];
  return { left: p.x, top: p.y, right: q.x, bottom: q.y, width: q.x - p.x, height: q.y - p.y };
}

const SIDES: Side[] = ['below', 'above', 'right', 'left'];

// The speech-bubble note in a spot: the tip points at the part's center (cx), all relative to the board.
function put(n: HTMLElement, { side, x, y }: Spot, cx: number) {
  n.classList.remove(...SIDES);
  n.classList.add(side);
  n.style.cssText = `left:${r1(x)}px;top:${r1(y)}px;--tip:${r1(cx - x - 6)}px`;
}

// The speech-bubble note attaches to the part on the chosen side: formulas make room for it on their own.
export function pin(box: HTMLElement, n: HTMLElement, anchor: Element | Rect, side: Side) {
  const B = box.getBoundingClientRect(), a = anchor instanceof Element ? rectOf(anchor) : anchor, w = n.offsetWidth, h = n.offsetHeight, cx = a.left + a.width / 2 - B.left;
  const x = side === 'right' ? a.right - B.left + 14 : Math.max(8, Math.min(cx - 22, box.clientWidth - w - 8));
  const y = side === 'right' ? a.top - B.top + a.height / 2 - h / 2 : side === 'above' ? a.top - B.top - h - 12 : a.bottom - B.top + 12;
  put(n, { side, x, y }, cx);
}

export type Bounds = { left: number; top: number; right: number; bottom: number };
export type Spot = { side: Side; x: number; y: number };
const shared = (a: Bounds, b: Bounds) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));

// The spots next to the part: centered at the sides; above and below with the tip at the center, left or right of the note,
// within the board's width. The first is the preferred side with the note centered on the part: at equal cost
// it leaves more room for the notes of nearby parts.
function spots(a: Bounds, w: number, h: number, width: number, side: Side): Spot[] {
  const cx = (a.left + a.right) / 2, cy = (a.top + a.bottom) / 2, across = (x: number) => Math.max(8, Math.min(x, width - w - 8));
  return [side, ...SIDES.filter(s => s !== side)].flatMap<Spot>(s =>
    s === 'right' ? [{ side: s, x: a.right + 14, y: cy - h / 2 }]
    : s === 'left' ? [{ side: s, x: a.left - 14 - w, y: cy - h / 2 }]
    : [cx - w / 2, cx - 22, cx - w + 22].map(x => ({ side: s, x: across(x), y: s === 'above' ? a.top - h - 12 : a.bottom + 12 })));
}

// The note goes where it covers least. Weighted: area outside the board (three times), area of covered shapes with 6 px
// of breathing room around the note, and covered line points (40 each, less than a shape). On a tie the first spot wins.
export function bestSpot(a: Bounds, note: { w: number; h: number }, room: { w: number; h: number }, solids: Bounds[], points: { x: number; y: number }[], side: Side): Spot {
  const { w, h } = note, board = { left: 0, top: 0, right: room.w, bottom: room.h };
  const cost = ({ x, y }: Spot) => {
    const near = { left: x - 6, top: y - 6, right: x + w + 6, bottom: y + h + 6 };
    return 3 * (w * h - shared({ left: x, top: y, right: x + w, bottom: y + h }, board))
      + solids.reduce((sum, s) => sum + shared(near, s), 0)
      + 40 * points.filter(p => p.x > near.left && p.x < near.right && p.y > near.top && p.y < near.bottom).length;
  };
  const all = spots(a, w, h, room.w, side), costs = all.map(cost);
  return all[costs.indexOf(Math.min(...costs))];
}

// What a note must not cover, in every board type: shapes and text, including parts still hidden
// (they will appear there), and lines.
const SOLID = '.node .box, .edge .tag, .gtitle, .pt .dot, .pt > text:not(.val), .pt.now .val, .bar .box, .bar .val, .axis-tag, .ev .lab, .ev .dot, th, td, .scena [data-part]';
const LINES = '.edge .ln, .trend';

// The note on the page, in the best spot next to part at. Earlier notes count by their layout
// position, which the entry animation does not move. The shapes of the part and of those containing it do not count
// (a mini-table's node, for one of its cells).
export function settle(box: HTMLElement, n: HTMLElement, at: HTMLElement, side: Side, before: HTMLElement[]) {
  const B = box.getBoundingClientRect(), on = (r: Bounds) => ({ left: r.left - B.left, top: r.top - B.top, right: r.right - B.left, bottom: r.bottom - B.top });
  const a = on(rectOf(at.querySelector('.lab, .box, .frame, .tag') ?? at));
  const holds = (r: Bounds) => r.left <= a.left && r.top <= a.top && r.right >= a.right && r.bottom >= a.bottom;
  const solids = [...box.querySelectorAll(SOLID)].filter(x => !at.contains(x)).map(x => on(rectOf(x)))
    .filter(r => r.right > r.left && r.bottom > r.top && !holds(r))
    .concat(before.map(o => ({ left: o.offsetLeft, top: o.offsetTop, right: o.offsetLeft + o.offsetWidth, bottom: o.offsetTop + o.offsetHeight })));
  // a line counts by its points, one every 8 units
  const points = [...box.querySelectorAll<SVGGeometryElement>(LINES)].filter(p => !at.contains(p))
    .flatMap(p => Array.from({ length: Math.floor(p.getTotalLength() / 8) }, (_, i) => p.getPointAtLength(i * 8 + 4).matrixTransform(p.getScreenCTM()!)))
    .map(p => ({ x: p.x - B.left, y: p.y - B.top }));
  put(n, bestSpot(a, { w: n.offsetWidth, h: n.offsetHeight }, { w: box.clientWidth, h: box.clientHeight }, solids, points, side), (a.left + a.right) / 2);
}
