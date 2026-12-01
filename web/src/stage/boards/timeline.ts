import { byPart, esc, linesOf, uncover, type Kind } from './kit';

/* Timeline: one row per event, YEAR | event. The ink advances to the last revealed event. */

export const timeline: Kind = (box, board) => {
  const events = linesOf(board.src).map(l => l.split('|').map(s => s.trim())).filter(([y, t]) => y && t).map(([year, text]) => ({ year, text }));
  box.innerHTML = `<div class="tl" style="--n:${events.length}"><i class="tl-line"></i>${events.map((e, i) =>
    `<div class="ev" data-part="${esc(e.year)}" data-label="${esc(e.year)}" data-side="${i % 2 ? 'down' : 'up'}" style="--i:${i}"><i class="tick"></i><i class="dot"></i>`
    + `<span class="lab"><b>${esc(e.year)}</b><span class="t"><span>${esc(e.text)}</span></span></span></div>`).join('')}</div>`;
  const tl = box.querySelector<HTMLElement>('.tl')!;
  const grow = () => {
    const evs = [...tl.querySelectorAll('.ev')], last = evs.findLastIndex(e => e.classList.contains('on'));
    tl.style.setProperty('--grow', String(last === evs.length - 1 ? 1 : (last + .5) / evs.length));
  };
  return {
    label: `linea del tempo · ${events.length} date`,
    parts: address => byPart(box, address),
    reveal: el => { uncover(el.closest('.ev') ?? el); grow(); },
    whole: grow,
  };
};
