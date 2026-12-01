import { arrive, byPart, r1, uncover } from '../kit';
import type { Flow } from './parse';

/* What shows and where to look in a schema: a part appears with its containers, focus dims
   what is unrelated, focus on an arrow sends a dot along it. */

export type Family = { up(id: string): string[]; inside(id: string): string[] };

// A part's containers, outermost first, and everything a container encloses.
export function family({ nodes, groups }: Flow): Family {
  const parent = new Map([...nodes, ...groups].map(x => [x.id, x.parent]));
  const up = (id: string) => { const list: string[] = []; for (let p = parent.get(id); p; p = parent.get(p)) list.unshift(p); return list; };
  return { up, inside: id => [...parent.keys()].filter(x => up(x).includes(id)) };
}

// A part appears with the containers enclosing it; a container appears empty. An arrow arrives on its own
// once both its ends are visible, and a container counts as an end.
export function reveal(box: HTMLElement, el: HTMLElement, { up }: Family) {
  const part = el.closest<HTMLElement>('.node, .group');
  if (!part) { uncover(el.closest('.edge') ?? el); return; }
  up(part.dataset.part!).forEach(id => uncover(byPart(box, id)[0]));
  arrive(box, part);
}

// Focus: a container turns ice and what is outside goes dark; a node darkens the rest, but not its containers.
// An arrow, asked as ends[0]>ends[1] even against the declared direction, lights both ends and sends an ice
// dot from one to the other. Without a part (el null) focus is cleared. data-focus names the part, with direction.
export function focus(box: HTMLElement, tree: Family, el: HTMLElement | null, ends: string[], travel: boolean) {
  const svg = box.querySelector<SVGSVGElement>('svg.flow')!, parts = svg.querySelectorAll<HTMLElement>('.node, .group, .edge');
  // Just-revealed parts start with their own delay (--d); from here on, dimming or relighting them does not wait.
  svg.getBoundingClientRect();
  parts.forEach(x => { x.style.setProperty('--d', '0ms'); x.classList.remove('in', 'focus', 'lit'); });
  svg.querySelector('.token')?.remove();
  svg.classList.toggle('focusing', !!el);
  if (!el) { delete svg.dataset.focus; return; }
  const edge = el.classList.contains('edge'), group = el.classList.contains('group'), id = el.dataset.part!, lit = edge ? ends : [id];
  svg.dataset.focus = lit.join('>');
  lit.forEach(x => { const end = byPart(box, x)[0]; if (end && !end.classList.contains('on')) reveal(box, end, tree); });
  const keep = new Set(edge ? ends.flatMap(x => [x, ...tree.up(x)]) : [id, ...tree.up(id), ...(group ? tree.inside(id) : [])]);
  parts.forEach(x => x.classList.toggle('in', x.classList.contains('edge') ? edge ? x === el : group && keep.has(x.dataset.a!) && keep.has(x.dataset.b!) : keep.has(x.dataset.part!)));
  lit.forEach(x => { const end = byPart(box, x)[0]; end?.classList.add(end.classList.contains('group') ? 'focus' : 'lit'); });
  if (edge && travel) run(svg, el, el.dataset.part !== ends.join('>'));
}

// The dot runs along the stroke in 600 ms (backwards if the declared arrow points the other way), then fades.
function run(svg: SVGSVGElement, edge: Element, back: boolean) {
  const path = edge.querySelector<SVGPathElement>('.ln')!, L = path.getTotalLength(), t0 = performance.now();
  svg.insertAdjacentHTML('beforeend', '<circle class="token" r="5"/>');
  const dot = svg.lastElementChild!;
  const at = (k: number) => { const p = path.getPointAtLength((back ? 1 - k : k) * L); dot.setAttribute('cx', String(r1(p.x))); dot.setAttribute('cy', String(r1(p.y))); };
  at(0);
  const step = (now: number) => {
    const k = Math.min(1, Math.max(0, now - t0) / 600);
    at(k < .5 ? 2 * k * k : 1 - (2 - 2 * k) ** 2 / 2);
    if (k < 1) requestAnimationFrame(step);
    else dot.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 450, delay: 250, fill: 'forwards' }).finished.then(() => dot.remove(), () => {});
  };
  requestAnimationFrame(step);
}
