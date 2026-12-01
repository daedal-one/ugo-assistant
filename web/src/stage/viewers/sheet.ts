import { read, utils } from 'xlsx';
import { bounce, bounceIn, moving, spring } from '../../ui/motion';
import { cellNote, cells } from '../address';
import { noteEl } from '../marks';
import { esc } from './code';
import type { Desk, Viewer } from '.';

const ROWS = 5000;   // beyond this, the grid gets too heavy to draw

// Spreadsheets: real headers, selection as in a spreadsheet.
export async function sheetView(response: Response, ext: string, desk: Desk): Promise<Viewer> {
  const book = ext === 'csv' || ext === 'tsv'
    ? read(await response.text(), { type: 'string', sheetRows: ROWS, ...(ext === 'tsv' ? { FS: '\t' } : {}) })
    : read(await response.arrayBuffer(), { sheetRows: ROWS });
  const box = document.createElement('div');
  box.className = 'spreadsheet';
  let current = '';

  function grid(name: string) {
    const ws = book.Sheets[name], ref = ws['!ref'] ? utils.decode_range(ws['!ref']) : null;
    const rows = ref ? ref.e.r + 1 : 0, cols = ref ? ref.e.c + 1 : 0;
    const letters = Array.from({ length: cols }, (_, c) => `<th>${utils.encode_col(c)}</th>`).join('');
    const body = Array.from({ length: rows }, (_, r) => `<tr><th>${r + 1}</th>${Array.from({ length: cols }, (_, c) => {
      const cell = ws[utils.encode_cell({ r, c })];
      return `<td data-c="${c}" data-r="${r + 1}"${cell?.t === 'n' ? ' class="num"' : ''}><span>${esc(cell ? utils.format_cell(cell) : '')}</span></td>`;
    }).join('')}</tr>`).join('');
    box.innerHTML = `<div class="grid"><table><thead><tr><th></th>${letters}</tr></thead><tbody>${body}</tbody></table></div>`
      + `<div class="tabs">${book.SheetNames.map(s => `<button type="button" data-sheet="${esc(s)}"${s === name ? ' class="on"' : ''}>${esc(s)}</button>`).join('')}</div>`;
    box.querySelectorAll<HTMLButtonElement>('.tabs button').forEach(b => b.addEventListener('click', () => { desk.drift(); swap(b.dataset.sheet!); }));
    current = name;
  }
  function swap(name: string) {
    if (!book.Sheets[name]) return;
    grid(name);
    if (moving()) box.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, easing: 'ease-out' });
  }
  grid(book.SheetNames[0]);

  const cellAt = (c: number, r: number) => box.querySelector<HTMLElement>(`td[data-c="${c}"][data-r="${r}"]`);
  // The selection frame starts on the first cell and grows to the last one.
  function select(a: HTMLElement, b: HTMLElement) {
    const area = box.querySelector<HTMLElement>('.grid')!, g = area.getBoundingClientRect(), r1 = a.getBoundingClientRect(), r2 = b.getBoundingClientRect();
    let sel = area.querySelector<HTMLElement>('.sel');
    const fresh = !sel;
    if (!sel) { sel = document.createElement('i'); sel.className = 'sel'; area.append(sel); }
    Object.assign(sel.style, { left: r1.left - g.left - 1 + 'px', top: r1.top - g.top - 1 + 'px', width: r2.right - r1.left + 1 + 'px', height: r2.bottom - r1.top + 1 + 'px' });
    if (fresh && moving()) sel.animate([{ width: r1.width + 'px', height: r1.height + 'px' }, { width: sel.style.width, height: sel.style.height }], { duration: 600, easing: spring() });
  }

  return {
    el: box,
    // [[focus Sheet!A2:E9]]
    focus(arg) {
      const r = cells(arg, current);
      if (!r) return;
      if (r.sheet !== current) swap(r.sheet);
      box.querySelectorAll<HTMLElement>('td').forEach(td => td.classList.toggle('in', +td.dataset.c! >= r.c1 && +td.dataset.c! <= r.c2 && +td.dataset.r! >= r.r1 && +td.dataset.r! <= r.r2));
      box.querySelectorAll('thead th').forEach((th, i) => th.classList.toggle('on', i - 1 >= r.c1 && i - 1 <= r.c2));
      box.querySelectorAll('tbody th').forEach((th, i) => th.classList.toggle('on', i + 1 >= r.r1 && i + 1 <= r.r2));
      const a = cellAt(r.c1, r.r1), b = cellAt(r.c2, r.r2);
      if (a && b) select(a, b);
      desk.target(a, b);
      return `${r.sheet} · ${r.a1}`;
    },
    // [[mark Sheet!E5]]
    mark(arg) {
      const r = cells(arg, current);
      if (r && r.sheet !== current) swap(r.sheet);
      const value = r && cellAt(r.c1, r.r1)?.querySelector('span');
      if (!value) return;
      value.classList.add('hit');
      if (moving()) value.animate([{ scale: .7 }, { scale: 1 }], { duration: 650, easing: bounce() });
      desk.bring(value);
    },
    // [[note Sheet!E5 note text]]
    note(arg) {
      const at = cellNote(arg), r = at && cells(at.ref, current);
      if (r && r.sheet !== current) swap(r.sheet);
      const td = r && cellAt(r.c1, r.r1);
      if (!at || !td) return;
      const area = box.querySelector<HTMLElement>('.grid')!, g = area.getBoundingClientRect(), t = td.getBoundingClientRect(), n = noteEl(at.text);
      n.classList.add('pinned');
      n.style.left = t.left - g.left + t.width / 2 - 21 + 'px';
      n.style.top = t.bottom - g.top + 10 + 'px';
      area.querySelector('.pinned')?.remove();
      area.append(n);
      bounceIn(n);
    },
  };
}
