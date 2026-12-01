import { bounce, bounceIn, moving } from '../../ui/motion';
import { line, lines } from '../address';
import { highlight, type Lang } from '../highlight';
import { noteEl, wrapText } from '../marks';
import type { Desk, Viewer } from '.';

/* Code and plain text: numbered lines, with VS Code colors when the language is known.
   Ice is Ugo's attention. */

export const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const hitMark = () => Object.assign(document.createElement('mark'), { className: 'hit' });

// Where the marked word starts, in the line's text.
function offset(tx: HTMLElement, hit: Element) {
  const range = document.createRange();
  range.setStart(tx, 0);
  range.setEndBefore(hit);
  return range.toString().length;
}

export function codeView(text: string, desk: Desk, lang?: Lang): Viewer {
  const rows = text.replace(/\r?\n$/, '').split(/\r?\n/);
  const box = document.createElement('div');
  box.className = 'code';
  box.innerHTML = rows.map((row, i) => `<div class="ln" data-n="${i + 1}"><span class="no">${i + 1}</span><span class="tx">${esc(row)}</span></div>`).join('');
  const row = (n: number) => box.querySelector<HTMLElement>(`.ln[data-n="${n}"]:not(.note-row)`);
  // Colors arrive later, line by line: focus and notes stay where they are, the marked word stays marked.
  if (lang) void highlight(rows.join('\n'), lang).then(colored => colored?.forEach((spans, i) => {
    const tx = row(i + 1)!.querySelector<HTMLElement>('.tx')!, hit = tx.querySelector('mark');
    const from = hit && offset(tx, hit);
    tx.replaceChildren(...spans);
    if (hit) wrapText(tx, from!, from! + hit.textContent!.length, hitMark());
  }));

  return {
    el: box,
    focus(arg) {
      const range = lines(arg);
      if (!range) return;
      const all = [...box.querySelectorAll<HTMLElement>('.ln')];
      let k = 0;
      all.forEach(ln => {
        const inside = +ln.dataset.n! >= range.from && +ln.dataset.n! <= range.to;
        ln.classList.toggle('in', inside);
        ln.classList.remove('first', 'last');
        ln.style.setProperty('--k', String(inside ? k++ : 0));
      });
      const ins = all.filter(ln => ln.classList.contains('in'));
      ins[0]?.classList.add('first');
      ins.at(-1)?.classList.add('last');
      desk.target(ins[0], ins.at(-1));
      return range.from === range.to ? `riga ${range.from}` : `righe ${range.from}–${range.to}`;
    },
    mark(arg) {
      const at = line(arg), tx = at && row(at.n)?.querySelector<HTMLElement>('.tx'), raw = tx?.textContent ?? '', from = at ? raw.indexOf(at.text) : -1;
      if (!at || !tx || from < 0) return;
      const old = tx.querySelector('mark');   // one mark per line, as before
      old?.replaceWith(...old.childNodes);
      const hit = wrapText(tx, from, from + at.text.length, hitMark());
      if (moving()) hit.animate([{ scale: .7, boxShadow: '0 0 0 6px rgba(17,17,17,0)' }, { scale: 1, boxShadow: '0 0 0 1.5px #111' }], { duration: 650, easing: bounce() });
      // On narrow screens the word may sit past the edge: the dossier scrolls sideways too.
      if (hit.offsetLeft + hit.offsetWidth > desk.paper.scrollLeft + desk.paper.clientWidth - 24) desk.side(hit.offsetLeft - 72);
    },
    // A margin note, below the line, with the tip on the marked word.
    note(arg) {
      const at = line(arg), ln = at && row(at.n);
      if (!at || !ln) return;
      if (ln.nextElementSibling?.classList.contains('note-row')) ln.nextElementSibling.remove();
      const extra = document.createElement('div'), tx = document.createElement('span'), n = noteEl(at.text);
      extra.className = 'ln note-row' + (ln.classList.contains('in') ? ' in' : '');
      extra.dataset.n = String(at.n);
      extra.style.setProperty('--k', ln.style.getPropertyValue('--k'));
      tx.className = 'tx';
      tx.append(n);
      extra.append(Object.assign(document.createElement('span'), { className: 'no' }), tx);
      if (ln.classList.contains('last')) { ln.classList.remove('last'); extra.classList.add('last'); }
      ln.after(extra);
      const hit = ln.querySelector('mark');
      if (hit) n.style.marginLeft = hit.offsetLeft - ln.querySelector<HTMLElement>('.tx')!.offsetLeft + 'px';
      if (moving()) extra.animate([{ height: '0px', opacity: 0 }, { height: extra.offsetHeight + 'px', opacity: 1 }], { duration: 420, easing: 'cubic-bezier(.22, 1, .36, 1)' });
      bounceIn(n);
    },
  };
}
