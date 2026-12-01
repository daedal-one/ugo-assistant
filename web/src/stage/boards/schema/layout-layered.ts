import { esc, headPath, r1 } from '../kit';
import { cleanLabel, edgeSvg, nodeSize, nodeSvg, tagSvg, TAG_FONT, textWidth } from './draw';
import type { Edge, Flow, FlowNode } from './parse';

/* The schema without containers, laid out in layers by Ugo itself. */

type Box = { x: number; y: number; w: number; h: number };

// Layers by longest path. Edges closing a cycle do not count: they loop around outside the schema.
export function layered({ dir, nodes, edges }: Flow, width: number) {
  const out = new Map(nodes.map(n => [n.id, [] as Edge[]])), seen = new Map<string, number>(), back = new Set<Edge>();
  edges.forEach(e => out.get(e.a)!.push(e));
  const visit = (id: string) => {
    seen.set(id, 1);
    out.get(id)!.forEach(e => { if (seen.get(e.b) === 1) back.add(e); else if (!seen.has(e.b)) visit(e.b); });
    seen.set(id, 2);
  };
  nodes.forEach(n => seen.has(n.id) || visit(n.id));
  const ahead = edges.filter(e => !back.has(e)), rank = new Map(nodes.map(n => [n.id, 0]));
  nodes.forEach(() => ahead.forEach(e => rank.set(e.b, Math.max(rank.get(e.b)!, rank.get(e.a)! + 1))));
  const layers: FlowNode[][] = [], size = new Map<string, { k: number; w: number; h: number }>();
  nodes.forEach(n => (layers[rank.get(n.id)!] ??= []).push(n));
  // one barycenter pass: each node moves close to its predecessors
  layers.forEach((layer, i) => {
    const bary = (n: FlowNode) => { const k = ahead.filter(e => e.b === n.id).map(e => size.get(e.a)!.k); return k.length ? k.reduce((s, x) => s + x, 0) / k.length : 0; };
    if (i) layer.sort((p, q) => bary(p) - bary(q));
    layer.forEach((n, k) => size.set(n.id, { k, ...nodeSize(n) }));
  });

  // In an LR schema a note fits between two stacked nodes; in TD notes go to the side. In TD the space below a
  // row whose arrows carry labels is taller: the labels fit on a row of their own (ROW).
  const PAD = 22, STACK = 48, ROW = 70, tw = Math.max(0, ...[...back].map(e => e.text ? textWidth(cleanLabel(e.text), TAG_FONT) + 14 : 0));
  const tagged = (i: number) => ahead.filter(e => e.text && rank.get(e.a) === i);
  const place = (lr: boolean) => {
    const loop = back.size ? (lr ? 44 : Math.max(44, tw + 24)) : 0;
    const along = layers.map(l => Math.max(...l.map(n => size.get(n.id)![lr ? 'w' : 'h'])));
    const gaps = layers.map((_, i) => lr ? Math.max(52, ...tagged(i).map(e => textWidth(cleanLabel(e.text), TAG_FONT) + 34)) : tagged(i).length ? ROW : 40);
    const span = (l: FlowNode[]) => l.reduce((s, n) => s + (lr ? size.get(n.id)!.h + STACK : size.get(n.id)!.w + 24), 0) - (lr ? STACK : 24);
    const across = Math.max(...layers.map(span)), pos = new Map<string, Box>(), row: number[] = [];
    let m = PAD;
    layers.forEach((l, i) => {
      let c = PAD + (lr ? 0 : loop) + (across - span(l)) / 2;
      l.forEach(n => {
        const { w, h } = size.get(n.id)!;
        pos.set(n.id, lr ? { x: m + (along[i] - w) / 2, y: c, w, h } : { x: c, y: m, w, h });
        c += lr ? h + STACK : w + 24;
      });
      row[i] = m + along[i] + gaps[i] / 2;
      m += along[i] + (i < layers.length - 1 ? gaps[i] : 0);
    });
    return { lr, pos, row, W: Math.ceil(lr ? m + PAD : across + 2 * PAD + loop), H: Math.ceil(lr ? across + 2 * PAD + loop : m + PAD) };
  };
  let lay = place(dir === 'LR');
  if (lay.lr && lay.W > width) lay = place(false);   // does not fit in width: the schema flows top-down instead
  const { lr, pos, H } = lay;

  // In TD each label wants to sit halfway along its arrow and neighbors on the same row move apart just enough
  // not to touch; the arrow passes through its label. If the labels overflow the sides, the schema widens.
  const tags = new Map<Edge, { x: number; y: number; w: number }>();
  if (!lr) layers.forEach((_, i) => {
    const line = tagged(i).map(e => {
      const a = pos.get(e.a)!, b = pos.get(e.b)!;
      return { e, want: (a.x + a.w / 2 + b.x + b.w / 2) / 2, w: textWidth(cleanLabel(e.text), TAG_FONT) + 14 };
    }).sort((p, q) => p.want - q.want);
    spread(line.map(t => t.want), line.map(t => t.w)).forEach((x, k) => tags.set(line[k].e, { x, y: lay.row[i], w: line[k].w }));
  });
  const spots = [...tags.values()], shift = PAD - Math.min(PAD, ...spots.map(s => s.x - s.w / 2));
  if (shift) { pos.forEach(p => p.x += shift); spots.forEach(s => s.x += shift); }
  const W = Math.ceil(Math.max(lay.W + shift, ...spots.map(s => s.x + s.w / 2 + PAD)));

  const svgEdges = edges.map(e => {
    const a = pos.get(e.a)!, b = pos.get(e.b)!, t = tags.get(e);
    let p: number[];
    if (!back.has(e)) {
      const [x1, y1, x2, y2] = lr ? [a.x + a.w, a.y + a.h / 2, b.x, b.y + b.h / 2] : [a.x + a.w / 2, a.y + a.h, b.x + b.w / 2, b.y];
      const k = (lr ? x2 - x1 : y2 - y1) / 2;
      p = t ? [x1, y1, x1, (y1 + t.y) / 2, t.x, (y1 + t.y) / 2, t.x, t.y, t.x, (t.y + y2) / 2, x2, (t.y + y2) / 2, x2, y2]
        : lr ? [x1, y1, x1 + k, y1, x2 - k, y2, x2, y2] : [x1, y1, x1, y1 + k, x2, y2 - k, x2, y2];
    } else if (lr) {   // backwards: the loop goes underneath
      const y0 = Math.max(a.y + a.h, b.y + b.h), c = (4 * (H - PAD - 9) - y0) / 3;
      p = [a.x + a.w / 2, a.y + a.h, a.x + a.w / 2, c, b.x + b.w / 2, c, b.x + b.w / 2, b.y + b.h];
    } else {           // backwards: the loop goes to the left
      const x0 = Math.min(a.x, b.x), c = (4 * (PAD + Math.max(6, tw / 2)) - x0) / 3;
      p = [a.x, a.y + a.h / 2, c, a.y + a.h / 2, c, b.y + b.h / 2, b.x, b.y + b.h / 2];
    }
    const q = p.map(r1), [x0, y0] = q, [x2, y2, x3, y3] = q.slice(-4);
    let ux = x3 - x2, uy = y3 - y2;
    if (!ux && !uy) { ux = x3 - x0; uy = y3 - y0; }
    const d = Math.hypot(ux, uy) || 1, [mx, my] = t ? [t.x, t.y] : [(x0 + 3 * q[2] + 3 * q[4] + x3) / 8, (y0 + 3 * q[3] + 3 * q[5] + y3) / 8];
    const A = nodes.find(n => n.id === e.a)!.text, B = nodes.find(n => n.id === e.b)!.text;
    return edgeSvg(e, `${esc(cleanLabel(A))} → ${esc(cleanLabel(B))}`, `M${x0} ${y0}C${q.slice(2).join(' ')}`, headPath(x3, y3, ux / d, uy / d), e.text ? tagSvg(e.text, mx, my) : '');
  });
  const svgNodes = nodes.map(n => {
    const { x, y, w, h } = pos.get(n.id)!;
    return nodeSvg(n, x, y, w, h);
  });
  return { dir: lr ? 'LR' : 'TD', W, H, svg: svgEdges.join('') + svgNodes.join('') } as const;
}

// Pieces on a line, in order, each w[k] wide and wanting its center at want[k]: none touches its neighbor (8 of
// breathing room). Those that would touch move together, centered on the average of where they want to be.
function spread(want: number[], w: number[]) {
  const pre = [0], runs: { from: number; to: number; left: number }[] = [];
  w.forEach((x, k) => pre.push(pre[k] + x + 8));
  const run = (from: number, to: number) => {
    let sum = 0;
    for (let k = from; k <= to; k++) sum += want[k] - (pre[k] - pre[from]) - w[k] / 2;
    return { from, to, left: sum / (to - from + 1) };
  };
  want.forEach((_, k) => {
    let r = run(k, k);
    for (let p = runs.at(-1); p && p.left + pre[p.to + 1] - pre[p.from] > r.left; p = runs.at(-1)) r = run(runs.pop()!.from, r.to);
    runs.push(r);
  });
  return runs.flatMap(r => want.slice(r.from, r.to + 1).map((_, j) => r.left + pre[r.from + j] - pre[r.from] + w[r.from + j] / 2));
}
