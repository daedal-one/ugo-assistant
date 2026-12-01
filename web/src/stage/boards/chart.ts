import { moving } from '../../ui/motion';
import { byPart, esc, headPath, linesOf, r1, type Kind } from './kit';

/* A growing chart: «tipo: linea|barre», «assi: x, y», declared points «x,y» (or «punti x,y») show right away;
   [[add NAME x,y]] adds more, the new stroke is drawn and the axes adjust smoothly. */

type Point = { x: number; y: number; label?: string };
type Domain = { x0: number; x1: number; y0: number; y1: number };
type Data = { type: 'linea' | 'barre'; axes: [string, string]; points: Point[] };

function readChart(src: string): Data {
  const c: Data = { type: 'linea', axes: ['', ''], points: [] };
  for (const line of linesOf(src)) {
    let m: RegExpMatchArray | null;
    if ((m = line.match(/^tipo:\s*(linea|barre)$/))) c.type = m[1] as Data['type'];
    else if ((m = line.match(/^assi:\s*(.+?)\s*,\s*(.+)$/))) c.axes = [m[1], m[2]];
    else {
      m = line.replace(/^punti\s+/, '').match(/^([^,]+)\s*,\s*(-?(?:\d+\.?\d*|\.\d+))$/);
      if (!m || c.type === 'linea' && !Number.isFinite(Number(m[1]))) throw new Error('Grafico: usa righe «punti x,y»; per le linee x deve essere numerico.');
      c.points.push(c.type === 'barre' ? { x: c.points.length, y: +m[2], label: m[1].trim() } : { x: +m[1], y: +m[2] });
    }
  }
  return c;
}

const niceUp = (v: number) => { const s = 10 ** Math.floor(Math.log10(v || 1)); return [1, 2, 2.5, 5, 10].map(m => m * s).find(m => m >= v - 1e-9)!; };
function domainOf({ type, points }: Data): Domain {
  const xs = points.map(p => p.x), ys = points.map(p => p.y), bars = type === 'barre';
  return { x0: bars ? Math.min(0, ...xs) - .5 : Math.min(0, ...xs), x1: Math.max(0, ...xs) + (bars ? .5 : 0), y0: Math.min(0, ...ys), y1: niceUp(Math.max(0, ...ys) * 1.08) };
}

export const chart: Kind = (box, board, scene, room) => {
  const data = readChart(board.src), last = data.points.at(-1);
  const c = { ...data, points: data.points.map(p => ({ ...p })), marked: new Set<string>(), now: last ? String(last.label ?? last.x) : null, fresh: null as Point | null, tween: 0, dom: domainOf(data), size: '', settle: 0 };
  const measure = () => {
    const host = box.isConnected ? scene.desk.paper : null;
    const W = Math.round(Math.max(260, c.type === 'barre' ? c.points.length * 86 : 0, (host ? host.clientWidth : room.w) - 40)), H = Math.round(Math.max(200, Math.min((host ? host.clientHeight : room.h) - 40, W * .8)));
    return { W, H };
  };

  // Redrawn whole at the pane's real size; during an [[add]] on every frame,
  // with the scale halfway (D) and the new stroke drawn up to fraction k.
  function draw(D = c.dom, k = 1) {
    const { W, H } = measure();
    c.size = `${W}x${H}`;
    const pad = { l: 50, r: 34, t: 40, b: 50 }, bars = c.type === 'barre';
    const X = (x: number) => r1(pad.l + (x - D.x0) / (D.x1 - D.x0 || 1) * (W - pad.l - pad.r)), Y = (y: number) => r1(H - pad.b - (y - D.y0) / (D.y1 - D.y0 || 1) * (H - pad.t - pad.b));
    const step = niceUp((D.y1 - D.y0) / 5), digits = step < 1 ? String(step).split('.')[1]?.length ?? 1 : 0, xstep = Math.max(1, niceUp((D.x1 - D.x0) / 8));
    let svg = '';
    for (let i = 0; D.y0 + i * step <= D.y1 + 1e-9; i++) {
      const v = D.y0 + i * step;
      svg += `<line class="gl" x1="${pad.l}" y1="${Y(v)}" x2="${W - pad.r}" y2="${Y(v)}"/><text class="axis-tag" x="${pad.l - 10}" y="${r1(Y(v) + 4)}" text-anchor="end">${v.toFixed(digits)}</text>`;
    }
    if (bars) c.points.forEach(p => { svg += `<text class="axis-tag" x="${X(p.x)}" y="${H - pad.b + 20}" text-anchor="middle">${esc(p.label ?? p.x)}</text>`; });
    else for (let x = Math.ceil(D.x0); x <= D.x1 + 1e-9; x += xstep) svg += `<text class="axis-tag" x="${X(x)}" y="${H - pad.b + 20}" text-anchor="middle">${x}</text>`;
    svg += `<path class="axis" d="M${pad.l} ${pad.t - 12}V${H - pad.b}H${W - pad.r + 12}${headPath(W - pad.r + 12, H - pad.b, 1, 0, 6)}${headPath(pad.l, pad.t - 12, 0, -1, 6)}"/>`
      + `<text class="axis-tag" x="${W - pad.r + 12}" y="${H - pad.b + 40}" text-anchor="end">${esc(c.axes[0])} →</text><text class="axis-tag" x="${pad.l}" y="${pad.t - 22}">↑ ${esc(c.axes[1])}</text>`;
    const pts = [...c.points].sort((a, b) => a.x - b.x), xy = (p: Point) => `${X(p.x)} ${Y(p.y)}`, grow = (p: Point) => p === c.fresh ? k : 1;
    const partOf = (p: Point) => String(p.label ?? p.x);
    const tag = (p: Point) => { const part = esc(partOf(p)); return `data-part="${part}" data-label="${esc(c.axes[0])} ${part}"`; };
    const state = (p: Point) => (c.now === partOf(p) ? ' now' : '') + (c.marked.has(partOf(p)) ? ' marked' : '');
    const value = (p: Point) => `<text class="val" x="0" y="-17" text-anchor="middle">${p.y}</text>`;   // on line charts it shows only on the .now point
    if (bars) {
      const w = r1(Math.min(56, (X(1) - X(0)) * .6));
      svg += pts.map(p => { const h = Math.max(0, (Y(Math.max(D.y0, 0)) - Y(p.y)) * grow(p)); return `<g class="bar${state(p)}" ${tag(p)}><rect class="box" x="${r1(X(p.x) - w / 2)}" y="${r1(Y(Math.max(D.y0, 0)) - h)}" width="${w}" height="${r1(h)}" rx="5"/><g transform="translate(${X(p.x)} ${r1(Y(Math.max(D.y0, 0)) - h)})">${value(p)}</g></g>`; }).join('');
    } else {
      const settled = pts.filter(p => p !== c.fresh), before = c.fresh && pts[pts.indexOf(c.fresh) - 1];
      if (settled.length > 1) svg += `<path class="trend" d="M${settled.map(xy).join('L')}"/>`;
      if (c.fresh && before) svg += `<path class="trend" pathLength="1" style="stroke-dasharray:1 1;stroke-dashoffset:${(1 - k).toFixed(3)}" d="M${xy(before)}L${xy(c.fresh)}"/>`;
      svg += pts.map(p => `<g transform="translate(${xy(p)}) scale(${Math.max(0, (grow(p) - .6) / .4).toFixed(2)})"><g class="pt on${state(p)}" ${tag(p)}><circle class="halo" r="13"/><circle class="ring" r="9" pathLength="1"/><circle class="dot" r="4"/>${value(p)}</g></g>`).join('');
    }
    const html = `<svg class="flow chart" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Grafico">${svg}</svg>`, old = box.querySelector('svg.chart');
    if (old) old.outerHTML = html; else box.insertAdjacentHTML('afterbegin', html);
    scene.repin();
  }
  draw();

  return {
    label: `grafico a ${c.type}`,
    parts: address => byPart(box, address),
    reveal: () => {},   // declared points are always visible
    side: () => 'above',
    // The chart redraws on [[add]] or on a new size: focus and marks also live in its state.
    focus: address => { c.now = address || null; },
    mark: address => { c.marked.add(address); },
    add(address) {
      const [x, y] = address.split(',').map(Number);
      if (Number.isNaN(x) || Number.isNaN(y)) return;
      if (c.tween) { cancelAnimationFrame(c.tween); c.tween = 0; }
      c.points = c.points.filter(p => p.x !== x).concat({ x, y });
      const from = c.dom, to = domainOf(c);
      Object.assign(c, { dom: to, now: String(x), fresh: scene.still() || !moving() ? null : c.points.at(-1)! });
      scene.desk.where(`${c.axes[0]} ${x}`);
      if (!c.fresh) return draw();
      const t0 = performance.now();
      const frame = (now: number) => {
        const k = Math.min(1, (now - t0) / 900), e = 1 - (1 - k) ** 3, mix = (key: keyof Domain) => from[key] + (to[key] - from[key]) * e;
        draw({ x0: mix('x0'), x1: mix('x1'), y0: mix('y0'), y1: mix('y1') }, e);
        if (k < 1) { c.tween = requestAnimationFrame(frame); return; }
        Object.assign(c, { tween: 0, fresh: null });
        draw();
      };
      c.tween = requestAnimationFrame(frame);
    },
    // Every gesture passes here to reattach notes: it redraws only if the pane changed size. While the
    // pane is moving (panes swapping widths) the previous drawing is just scaled; axes and ticks are
    // rebuilt once, when the size settles.
    resize: () => {
      const { W, H } = measure();
      if (c.tween || `${W}x${H}` === c.size) return;
      // Never taller than the space: scrollbars would narrow the sheet and trigger a new measure, in a loop.
      const svg = box.querySelector<SVGSVGElement>('svg.chart')!, w = +svg.getAttribute('width')!, h = +svg.getAttribute('height')!;
      svg.style.width = `${Math.floor(Math.min(W, w * H / h))}px`;
      clearTimeout(c.settle);
      c.settle = window.setTimeout(() => { if (!c.tween) draw(); }, 200);
    },
    leave: () => { if (c.tween) cancelAnimationFrame(c.tween); clearTimeout(c.settle); },
  };
};
