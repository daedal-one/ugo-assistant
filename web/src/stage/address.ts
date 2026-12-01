/* Direction addresses, per file type (ugo/conversation/regia.md). Read exactly as written: no corrections. */

// code: [[focus 12-30]]; a single line counts as 12-12
export function lines(arg: string) {
  const m = arg.match(/^(\d+)(?:\s*[-–]\s*(\d+))?$/);
  return m && { from: +m[1], to: +(m[2] ?? m[1]) };
}

// code: [[mark 18 text]] · [[note 18 text]]
export function line(arg: string) {
  const m = arg.match(/^(\d+)\s+(.+)$/);
  return m && { n: +m[1], text: m[2] };
}

// markdown, docx, web pages: [[focus §Exact title]]
export const section = (arg: string) => arg.replace(/^§\s*/, '').trim();

// [[mark "exact text"]]: the quotes are not part of the quotation
export const unquote = (s: string) => s.replace(/^"(.+)"$/, '$1');

// images and pdf: zona x,y,width,height in percent
export function spot(what: string) {
  const m = what.match(/^zona\s+([\d.,\s]+)$/);
  return m && m[1].split(',').map(Number) as [number, number, number, number];
}

// pdf: [[focus p.7]] · slides: [[focus s.4]]; a quotation may follow the number
export const page = (arg: string, prefix: 'p' | 's') => Number(arg.match(new RegExp(`^${prefix}\\.\\s*(\\d+)`))?.[1]);

// pdf: [[mark p.7 "text"]] or [[mark p.3 zona …]] · slides: [[mark s.4 "text"]]
export function onPage(arg: string, prefix: 'p' | 's') {
  const m = arg.match(new RegExp(`^${prefix}\\.(\\d+)\\s+(.+)$`));
  return m && { n: +m[1], what: m[2] };
}

// spreadsheets: Sheet!A2:E9, 'Sheet with spaces'!E5, or E5 on the open sheet
export type Cells = { sheet: string; c1: number; r1: number; c2: number; r2: number; a1: string };
const column = (letters: string) => [...letters].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;

export function cells(ref: string, current: string): Cells | null {
  const m = ref.match(/^(?:(?:'((?:[^']|'')+)'|([^!]+))!)?([A-Z]+)(\d+)(?::([A-Z]+)(\d+))?$/);
  if (!m) return null;
  const [, quoted, plain, ca, ra, cb, rb] = m;
  return {
    sheet: quoted?.replace(/''/g, "'") ?? plain ?? current,
    c1: column(ca), r1: +ra, c2: column(cb ?? ca), r2: +(rb ?? ra),
    a1: cb ? `${ca}${ra}:${cb}${rb}` : ca + ra,
  };
}

// spreadsheets: [[note Sheet!E5 note text]]
export function cellNote(arg: string) {
  const m = arg.match(/^('(?:[^']|'')+'!\S+|\S+)\s+(.+)$/);
  return m && { ref: m[1], text: m[2] };
}
