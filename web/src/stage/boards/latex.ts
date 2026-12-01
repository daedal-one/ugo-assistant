import katex from 'katex';
import { linesOf, pin, rectOf, uncover, type Kind } from './kit';

/* Formula: one numbered step per line; a term is addressed by the name given with \htmlClass. */

const KATEX = { displayMode: true, throwOnError: false, trust: (t: { command: string }) => t.command === '\\htmlClass', strict: (code: string) => code === 'htmlExtension' ? 'ignore' : 'warn' };

// The note goes in the free space right of the line, level with the term; if there is no room there
// it goes below the line, and the line grows to make room: it never covers another step.
function placeNote(box: HTMLElement, n: HTMLElement, term: HTMLElement) {
  const row = term.closest<HTMLElement>('.step')!, t = rectOf(term);
  row.style.marginBottom = '';
  const end = Math.max(...[...row.querySelectorAll('.base')].map(b => b.getBoundingClientRect().right));
  if (end - box.getBoundingClientRect().left + 18 + n.offsetWidth <= box.clientWidth - 8) return pin(box, n, { left: t.left, right: end, top: t.top, bottom: t.bottom, width: end - t.left, height: t.height }, 'right');
  row.style.marginBottom = n.offsetHeight + 16 + 'px';
  const r = row.getBoundingClientRect();
  pin(box, n, { left: t.left, right: t.right, top: t.top, bottom: r.bottom, width: t.width, height: r.bottom - t.top }, 'below');
}

export const latex: Kind = (box, board) => {
  const lines = linesOf(board.src);
  lines.forEach((src, i) => {
    const row = document.createElement('div');
    row.className = 'step';
    row.dataset.part = String(i + 1);
    row.dataset.label = `passo ${i + 1}/${lines.length}`;
    row.innerHTML = '<span class="no"></span><span class="tex"></span>';
    row.firstElementChild!.textContent = String(i + 1);
    katex.render(src, row.lastElementChild as HTMLElement, KATEX);
    box.append(row);
  });
  const steps = () => [...box.querySelectorAll<HTMLElement>('.step')];
  return {
    label: `formula · ${lines.length} passaggi`,
    // a number is the step, a name is the term, even in a step still hidden
    parts: address => /^\d+$/.test(address) ? steps().filter(s => s.dataset.part === address)
      : [...box.querySelectorAll<HTMLElement>('.katex *')].filter(e => e.classList.contains(address)),
    reveal: el => uncover(el.closest('.step')!),
    steps,
    place: (note, at) => placeNote(box, note, at),
  };
};
