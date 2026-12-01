import { arrive, byPart, esc, fit, headPath, linesOf, r1, uncover, type Kind } from './kit';

/* A small vector space: points «name: x,y», arrows «freccia a -> b», axes «assi: x, y».
   Same unit on both axes: parallel arrows stay parallel. */

type Point = { name: string; x: number; y: number };

function readSpace(src: string) {
  const s = { points: [] as Point[], arrows: [] as { a: string; b: string }[], axes: ['', ''] };
  for (const line of linesOf(src)) {
    let m: RegExpMatchArray | null;
    if ((m = line.match(/^assi:\s*(.+?)\s*,\s*(.+)$/))) s.axes = [m[1], m[2]];
    else if ((m = line.match(/^freccia\s+(\S+)\s*->\s*(\S+)$/))) s.arrows.push({ a: m[1], b: m[2] });
    else if ((m = line.match(/^(\S+):\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)$/))) s.points.push({ name: m[1], x: +m[2], y: +m[3] });
  }
  return s;
}

export const space: Kind = (box, board, scene, room) => {
  const { points, arrows, axes } = readSpace(board.src);
  const at = Object.fromEntries(points.map(p => [p.name, p])), xs = points.map(p => p.x), ys = points.map(p => p.y);
  const x0 = Math.min(0, Math.floor(Math.min(...xs))), x1 = Math.ceil(Math.max(...xs)) + 1;
  const y0 = Math.min(0, Math.floor(Math.min(...ys))), y1 = Math.ceil(Math.max(...ys)) + 1;
  const pad = { l: 30, r: 70, t: 36, b: 40 };
  const unit = Math.max(26, Math.min(72, (room.w - 40 - pad.l - pad.r) / (x1 - x0), (room.h - 40 - pad.t - pad.b) / (y1 - y0)));
  const W = Math.ceil(pad.l + pad.r + unit * (x1 - x0)), H = Math.ceil(pad.t + pad.b + unit * (y1 - y0));
  const X = (x: number) => r1(pad.l + (x - x0) * unit), Y = (y: number) => r1(pad.t + (y1 - y) * unit);
  let svg = '';
  for (let i = x0; i <= x1; i++) svg += `<line class="gl" x1="${X(i)}" y1="${Y(y0)}" x2="${X(i)}" y2="${Y(y1)}"/>`;
  for (let j = y0; j <= y1; j++) svg += `<line class="gl" x1="${X(x0)}" y1="${Y(j)}" x2="${X(x1)}" y2="${Y(j)}"/>`;
  const ox = X(x0), oy = Y(y0), ex = r1(X(x1) + 12), ey = r1(Y(y1) - 12);
  svg += `<path class="axis" d="M${ox} ${oy}H${ex}M${ox} ${oy}V${ey}${headPath(ex, oy, 1, 0, 6)}${headPath(ox, ey, 0, -1, 6)}"/>`
    + `<text class="axis-tag" x="${ex}" y="${r1(oy + 24)}" text-anchor="end">${esc(axes[0])} →</text><text class="axis-tag" x="${ox}" y="${r1(ey - 10)}">↑ ${esc(axes[1])}</text>`;
  svg += arrows.filter(r => at[r.a] && at[r.b]).map(r => {
    const ax = X(at[r.a].x), ay = Y(at[r.a].y), bx = X(at[r.b].x), by = Y(at[r.b].y), d = Math.hypot(bx - ax, by - ay) || 1, ux = (bx - ax) / d, uy = (by - ay) / d;
    const tx = r1(bx - ux * 11), ty = r1(by - uy * 11);
    return `<g class="edge" data-part="${esc(r.a)}>${esc(r.b)}" data-a="${esc(r.a)}" data-b="${esc(r.b)}" data-label="${esc(r.a)} → ${esc(r.b)}"><path class="ln" pathLength="1" d="M${r1(ax + ux * 11)} ${r1(ay + uy * 11)}L${tx} ${ty}"/><path class="head" d="${headPath(tx, ty, ux, uy)}"/></g>`;
  }).join('');
  svg += points.map(p => `<g transform="translate(${X(p.x)} ${Y(p.y)})"><g class="pt" data-part="${esc(p.name)}" data-label="${esc(p.name)}">`
    + `<circle class="halo" r="16"/><circle class="ring" r="11" pathLength="1"/><circle class="dot" r="5"/><text x="12" y="-10">${esc(p.name)}</text></g></g>`).join('');
  box.innerHTML = `<svg class="flow space" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Spazio">${svg}</svg>`;
  const resize = () => fit(box.querySelector('svg')!, scene.desk.paper);
  resize();
  return {
    resize,
    label: `spazio · ${points.length} punti`,
    parts: address => byPart(box, address),
    // a point brings along its arrows to points already visible
    reveal: el => { if (el.classList.contains('pt')) arrive(box, el); else uncover(el); },
    side: () => 'right',
  };
};
