import { bounce, moving } from '../../ui/motion';
import { noteEl } from '../marks';
import { focusCells } from './table';
import { settle, uncover, type Drawn, type Scene, type Side } from './kit';

/* The direction gestures on a board, the same for every type: show, step, focus, mark, note, add, set.
   Each gesture gets the address without NAME, which has already picked the board. A hidden part
   that is referred to becomes visible. */

const GESTURES = ['show', 'step', 'focus', 'mark', 'note', 'add', 'set'] as const;
type Gesture = typeof GESTURES[number];
export const isGesture = (verb: string): verb is Gesture => (GESTURES as readonly string[]).includes(verb);

const bounceIn = (el: HTMLElement) => { if (moving()) el.animate([{ scale: .4, opacity: 0 }, { scale: 1, opacity: 1 }], { duration: 700, easing: bounce() }); };

export function gestures(box: HTMLElement, drawn: Drawn, scene: Scene) {
  const { desk } = scene, notes = new Map<HTMLElement, (before: HTMLElement[]) => void>();

  // The part just revealed is the one Ugo is talking about: it turns ice, and the dossier follows it.
  function spotlight(el: HTMLElement) {
    box.querySelectorAll('.now').forEach(x => x.classList.remove('now'));
    el.classList.add('now');
    desk.where(el.dataset.label ?? '');
    if (!scene.still()) desk.bring(el);
  }

  // In front: the note just arrived and those on focused parts (schema and table dim the rest); the others
  // step back, like parts out of focus.
  function shade() {
    const last = [...notes.keys()].at(-1);
    notes.forEach((_, n) => {
      const at = drawn.parts(n.dataset.for!).at(-1);
      n.classList.toggle('aside', n !== last && !(at?.closest('.focusing') && at.closest('.in')));
    });
  }

  // [[note NAME ADDRESS text]]: the address is the longest piece that names a part, the rest is the note.
  function split(address: string) {
    const words = address.split(/\s+/);
    for (let k = words.length - 1; k > 0; k--) {
      const part = words.slice(0, k).join(' ');
      if (drawn.parts(part).length) return { part, text: words.slice(k).join(' ') };
    }
    return null;
  }

  const verbs: Record<Gesture, (address: string) => void> = {
    show(address) {
      const el = drawn.parts(address)[0];
      if (!el) return;
      drawn.reveal(el);
      if (el.classList.contains('edge')) desk.where(el.dataset.label!);
      else spotlight(el);
    },
    step(address) {
      const steps = (drawn.steps?.() ?? []).slice(0, /^\d+$/.test(address) ? +address : 0);
      let k = 0;
      steps.forEach(s => uncover(s, k * 300) && k++);
      if (steps.length) spotlight(steps.at(-1)!);
    },
    // Table cells and rows are focused by dimming the others; any other part turns ice, then the type
    // adds its own focus (the schema dims the rest). [[focus NAME]] without an address clears the focus.
    focus(address) {
      if (!address) {
        box.querySelectorAll('.now, .focusing').forEach(x => x.classList.remove('now', 'focusing'));
        drawn.focus?.('');
        desk.where('');
        return shade();
      }
      const els = drawn.parts(address);
      if (!els.length) return;
      els.forEach(drawn.reveal);
      const table = els[0].closest<HTMLElement>('.board-tabella, .mini-table');
      if (table) { desk.where(address); focusCells(table, els, desk, scene.still()); return shade(); }
      spotlight(els[0].closest<HTMLElement>('[data-part]') ?? els[0]);
      drawn.focus?.(address);
      shade();
    },
    mark(address) {
      const els = drawn.parts(address);
      els.forEach(drawn.reveal);
      els.forEach(e => { e.getBoundingClientRect(); e.classList.add('marked'); });
      if (!els.length) return;
      drawn.mark?.(address);
      desk.where(els[0].dataset.label ?? address);
      if (!scene.still()) desk.bring(els.at(-1)!);
    },
    note(address) {
      const found = split(address);
      if (!found) return;
      const { part, text } = found;
      drawn.parts(part).forEach(drawn.reveal);
      const old = [...box.querySelectorAll<HTMLElement>('.note.pinned')].find(n => n.dataset.for === part);
      if (old) { notes.delete(old); old.remove(); }
      const n = noteEl(text);
      n.classList.add('pinned');
      n.dataset.for = part;
      box.append(n);
      // The note goes where it covers least; on a tie, on the layout's side: the timeline writes it in --pin, the other
      // types state it themselves. If the pane changes size the note reattaches.
      const place = (before: HTMLElement[]) => {
        const at = drawn.parts(part).at(-1);
        if (!at) return;
        if (drawn.place) return drawn.place(n, at);
        const side = getComputedStyle(at).getPropertyValue('--pin').trim() as Side || drawn.side?.() || 'below';
        settle(box, n, at, side, before);
      };
      const before = [...notes.keys()];
      notes.set(n, place);
      place(before);
      shade();
      if (!scene.still()) { bounceIn(n); desk.bring(n); }
    },
    add(address) { drawn.add?.(address); },
    set(address) { drawn.set?.(address); },
  };
  // Notes reattach in arrival order and each one avoids only those that came before: with equal sizes none jumps.
  const repin = () => {
    const before: HTMLElement[] = [];
    notes.forEach((place, n) => { place(before); before.push(n); });
  };
  return { verbs, repin };
}
