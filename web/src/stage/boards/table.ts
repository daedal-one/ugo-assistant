import { cells } from '../address';
import type { Desk } from '../viewers';
import { uncover, type Kind } from './kit';

type Value = string | number;
type Table = { headers: string[]; rows: Value[][] };

/** The first JSON row holds the headers; all the others have the same columns. */
export function readTable(src: string): Table {
  const data: unknown = JSON.parse(src);
  if (!Array.isArray(data) || data.length < 2 || !Array.isArray(data[0]) || !data[0].length
    || !data[0].every(value => typeof value === 'string' && value.trim())
    || !data.slice(1).every(row => Array.isArray(row) && row.length === data[0].length
      && row.every(value => typeof value === 'string' || typeof value === 'number'))) {
    throw new Error('Tabella: servono intestazioni testuali e righe della stessa lunghezza, con testi o numeri.');
  }
  return { headers: data[0], rows: data.slice(1) };
}

export function drawTable(box: HTMLElement, { headers, rows }: Table, title: string) {
  const table = document.createElement('table'), head = table.createTHead(), body = table.createTBody();
  table.setAttribute('aria-label', title);
  for (const [r, values] of [headers, ...rows].entries()) {
    const row = (r === 0 ? head : body).insertRow();
    row.dataset.part = String(r + 1);
    row.dataset.label = r === 0 ? 'intestazioni' : `riga ${r + 1} · ${values[0]}`;
    if (r === 0) row.classList.add('on');
    for (const [c, value] of values.entries()) {
      const cell = document.createElement(r === 0 || c === 0 ? 'th' : 'td');
      if (r === 0 || c === 0) cell.scope = r === 0 ? 'col' : 'row';
      cell.dataset.c = String(c);
      cell.dataset.r = String(r + 1);
      cell.dataset.label = `${headers[c]}: ${value}`;
      cell.textContent = String(value);
      row.append(cell);
    }
  }
  box.append(table);
}

/** Same A1 addresses as spreadsheets; a bare number identifies a row, headers included. */
export function tableParts(box: HTMLElement, part: string): HTMLElement[] {
  if (/^\d+$/.test(part)) return [...box.querySelectorAll<HTMLElement>('tr')].filter(row => row.dataset.part === part);
  const range = cells(part, '');
  if (!range || range.sheet) return [];
  return [...box.querySelectorAll<HTMLElement>('[data-c]')].filter(cell =>
    +cell.dataset.c! >= range.c1 && +cell.dataset.c! <= range.c2 && +cell.dataset.r! >= range.r1 && +cell.dataset.r! <= range.r2);
}

/** Table: headers show right away, [[step NAME N]] reveals the first N data rows. */
export const table: Kind = (box, board) => {
  const data = readTable(board.src);
  drawTable(box, data, board.title);
  return {
    label: `tabella · ${data.rows.length} righe`,
    parts: address => tableParts(box, address),
    reveal: el => uncover(el.closest('tr')!),
    steps: () => [...box.querySelectorAll<HTMLElement>('tbody tr')],
  };
};

// Focuses table cells or rows (also a mini-table in a schema): the rest dims
// and the dossier scrolls to them, sideways too.
export function focusCells(table: HTMLElement, els: HTMLElement[], desk: Desk, still: boolean) {
  const selected = new Set(els.flatMap(el => el.tagName === 'TR' ? [...el.children] : [el]));
  table.querySelectorAll('[data-c]').forEach(cell => cell.classList.toggle('in', selected.has(cell)));
  table.classList.add('focusing');
  if (still) return;
  const first = els[0], row = first.closest('tr')!, paper = desk.paper;
  const cellLeft = first.getBoundingClientRect().left, paperLeft = paper.getBoundingClientRect().left;
  const headerWidth = row.firstElementChild!.getBoundingClientRect().width;
  desk.target(first, els.at(-1));
  desk.side(Math.max(0, cellLeft - paperLeft + paper.scrollLeft - headerWidth - 20));
}
