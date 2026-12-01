import { drawTable, readTable } from '../table';
import { esc, onStage, r1, type Scene } from '../kit';
import type { Edge, FlowNode, Group, Shape } from './parse';

/* Ugo's drawing, the same with both layout engines: ink-stroke shapes, thin frames, arrows with
   a mono label. The layout engines only decide where. */

export const NODE_FONT = '600 14px Sora', TAG_FONT = '11px "JetBrains Mono"';
let ruler: CanvasRenderingContext2D | null = null;
export function textWidth(text: string, font: string) {
  ruler ??= document.createElement('canvas').getContext('2d')!;
  ruler.font = font;
  return ruler.measureText(text).width;
}

export function splitLines(text: string): string[] {
  const lines = text.split(/<br\s*\/?>|\r?\n/gi).map(s => s.trim());
  return lines.filter(Boolean).length ? lines.filter(Boolean) : [text];
}

export function cleanLabel(text: string): string {
  return splitLines(text).join(' ');
}

// A node a[tabella:ID] holds the table ID declared earlier, at its natural size, measured on the real dossier.
export function fillTables(nodes: FlowNode[], { desk, lookup }: Scene) {
  for (const n of nodes) {
    const tableId = n.text.match(/^tabella:([\w-]+)$/)?.[1];
    if (!tableId) continue;
    const table = lookup(tableId);
    if (!table || table.lang !== 'tabella') throw new Error(`La tabella «${tableId}» deve essere definita prima dello schema.`);
    const mini = document.createElement('div');
    mini.className = 'mini-table';
    mini.dataset.tableNode = n.id;
    mini.setAttribute('xmlns', 'http://www.w3.org/1999/xhtml');
    drawTable(mini, readTable(table.src), table.title);
    mini.querySelectorAll('tr').forEach(row => row.classList.add('on'));
    mini.style.position = 'absolute'; mini.style.visibility = 'hidden';
    onStage(() => {
      desk.paper.append(mini);
      const r = mini.getBoundingClientRect();
      n.w = Math.ceil(r.width); n.h = Math.ceil(r.height);
      mini.remove();
    });
    mini.style.position = ''; mini.style.visibility = '';
    n.html = mini.outerHTML; n.text = table.title;
  }
}

// A shape's size: the box widens to fit the text, the circle stays round.
export function nodeSize(n: FlowNode) {
  if (n.html) return { w: n.w!, h: n.h! };
  const lines = splitLines(n.text);
  const t = Math.max(...lines.map(l => textWidth(l, NODE_FONT)));
  const extraH = (lines.length - 1) * 18;
  return n.shape === 'circle' ? { w: Math.max(60 + extraH, t + 28), h: Math.max(60 + extraH, t + 28) }
    : n.shape === 'diamond' ? { w: t + 64 + extraH, h: 60 + extraH }
    : n.shape === 'db' ? { w: Math.max(84, t + 36), h: 54 + extraH }
    : { w: Math.max(84, t + 36), h: 40 + extraH };
}

// Circle, database cylinder, diamond; pad enlarges the shape for the mark's ring.
function shapePath(shape: Exclude<Shape, 'box'>, x: number, y: number, w: number, h: number, pad = 0) {
  [x, y, w, h] = [x - pad, y - pad, w + 2 * pad, h + 2 * pad];
  const cx = r1(x + w / 2), cy = r1(y + h / 2), rx = r1(w / 2), ry = r1(h / 2);
  if (shape === 'circle') return `M${r1(x)} ${cy}A${rx} ${ry} 0 1 0 ${r1(x + w)} ${cy}A${rx} ${ry} 0 1 0 ${r1(x)} ${cy}Z`;
  if (shape === 'diamond') return `M${cx} ${r1(y)}L${r1(x + w)} ${cy}L${cx} ${r1(y + h)}L${r1(x)} ${cy}Z`;
  const e = 7;
  return `M${r1(x)} ${r1(y + e)}A${rx} ${e} 0 0 1 ${r1(x + w)} ${r1(y + e)}V${r1(y + h - e)}A${rx} ${e} 0 0 1 ${r1(x)} ${r1(y + h - e)}ZM${r1(x)} ${r1(y + e)}A${rx} ${e} 0 0 0 ${r1(x + w)} ${r1(y + e)}`;
}

function textSvg(lines: string[], cx: number, cy: number, offset: number) {
  if (lines.length <= 1) {
    return `<text x="${cx}" y="${r1(cy + offset)}" text-anchor="middle">${esc(lines[0] ?? '')}</text>`;
  }
  const startY = cy + offset - ((lines.length - 1) * 18) / 2;
  const tspans = lines.map((l, i) => `<tspan x="${cx}"${i ? ' dy="18"' : ''}>${esc(l)}</tspan>`).join('');
  return `<text x="${cx}" y="${r1(startY)}" text-anchor="middle">${tspans}</text>`;
}

export function nodeSvg(n: FlowNode, x: number, y: number, w: number, h: number) {
  const lines = splitLines(n.text);
  const open = `<g class="node" data-part="${esc(n.id)}" data-label="${esc(cleanLabel(n.text))}">`;
  const cx = r1(x + w / 2), cy = y + h / 2;
  if (n.html || n.shape === 'box') {
    return open + `<rect class="ring" x="${r1(x - 5)}" y="${r1(y - 5)}" width="${r1(w + 10)}" height="${h + 10}" rx="19" pathLength="1"/>`
      + `<rect class="box" x="${r1(x)}" y="${r1(y)}" width="${r1(w)}" height="${h}" rx="14"/>`
      + (n.html ? `<foreignObject x="${r1(x)}" y="${r1(y)}" width="${w}" height="${h}">${n.html}</foreignObject>` : textSvg(lines, cx, cy, 5)) + '</g>';
  }
  return open + `<path class="ring" d="${shapePath(n.shape, x, y, w, h, 5)}" pathLength="1"/><path class="box" d="${shapePath(n.shape, x, y, w, h)}"/>`
    + textSvg(lines, cx, cy, n.shape === 'db' ? 8 : 5) + '</g>';
}

// A container: flush frame, radius 12, mono title; depth says how deeply it is nested.
export const frameSvg = (g: Group, depth: number, x: number, y: number, w: number, h: number) =>
  `<g class="group" data-part="${esc(g.id)}" data-label="${esc(cleanLabel(g.text))}" data-depth="${depth}"><rect class="ring" x="${r1(x - 4)}" y="${r1(y - 4)}" width="${r1(w + 8)}" height="${r1(h + 8)}" rx="15" pathLength="1"/>`
  + `<rect class="frame" x="${r1(x)}" y="${r1(y)}" width="${r1(w)}" height="${r1(h)}" rx="12" pathLength="1"/><text class="gtitle" x="${r1(x + 14)}" y="${r1(y + 22)}">${esc(cleanLabel(g.text))}</text></g>`;

// An arrow: the stroke, the head and the label halfway; the part is named a>b.
export const edgeSvg = (e: Edge, label: string, d: string, head: string, tag: string) =>
  `<g class="edge" data-part="${esc(e.a)}>${esc(e.b)}" data-a="${esc(e.a)}" data-b="${esc(e.b)}" data-label="${label}">`
  + `<path class="ln" pathLength="1" d="${d}"/><path class="head" d="${head}"/>${tag}</g>`;

export function tagSvg(text: string, mx: number, my: number) {
  const clean = cleanLabel(text);
  const w = textWidth(clean, TAG_FONT) + 14;
  return `<g class="tag"><rect x="${r1(mx - w / 2)}" y="${r1(my - 9)}" width="${r1(w)}" height="18" rx="9"/><text x="${r1(mx)}" y="${r1(my + 4)}" text-anchor="middle">${esc(clean)}</text></g>`;
}
