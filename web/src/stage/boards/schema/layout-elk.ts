import type { ELK, ElkNode, ElkPoint } from 'elkjs/lib/elk-api';
import { esc, headPath, r1, type Room } from '../kit';
import { cleanLabel, edgeSvg, frameSvg, nodeSize, nodeSvg, tagSvg, TAG_FONT, textWidth } from './draw';
import type { Flow } from './parse';

/* ELK lays out the schema with containers (layered, hierarchy included, orthogonal edges): ELK only computes
   positions, the drawing stays Ugo's. ELK loads separately, on the first map with containers; every layout
   is kept, so reopening a chip does not wait. */

type Dir = Flow['dir'];
let engine: Promise<ELK> | null = null;
const laid = new Map<string, Promise<ElkNode>>();

function layout(graph: ElkNode) {
  engine ??= import('elkjs/lib/elk.bundled.js').then(({ default: Elk }) => new Elk());
  const key = JSON.stringify(graph);
  if (!laid.has(key)) laid.set(key, engine.then(elk => elk.layout(graph)));
  return laid.get(key)!;
}

function graph({ nodes, groups, edges }: Flow, dir: Dir): ElkNode {
  const kids = (parent: string | null): ElkNode[] => [
    ...groups.filter(g => g.parent === parent).map(g => ({ id: g.id, layoutOptions: { 'elk.padding': '[top=34,left=12,bottom=12,right=12]' }, children: kids(g.id) })),
    ...nodes.filter(n => n.parent === parent).map(n => { const { w, h } = nodeSize(n); return { id: n.id, width: w, height: h }; }),
  ];
  return {
    id: '__root',
    layoutOptions: { 'elk.algorithm': 'layered', 'elk.direction': dir === 'TD' ? 'DOWN' : 'RIGHT', 'elk.hierarchyHandling': 'INCLUDE_CHILDREN', 'elk.edgeRouting': 'ORTHOGONAL',
      'elk.layered.spacing.nodeNodeBetweenLayers': dir === 'TD' ? '30' : '34', 'elk.spacing.nodeNode': '18', 'elk.spacing.edgeNode': '16', 'elk.spacing.edgeEdge': '10',
      'elk.padding': '[top=12,left=12,bottom=12,right=12]' },
    children: kids(null),
    edges: edges.map((e, i) => ({ id: 'e' + i, sources: [e.a], targets: [e.b], labels: e.text ? [{ text: cleanLabel(e.text), width: textWidth(cleanLabel(e.text), TAG_FONT) + 14, height: 18 }] : [] })),
  };
}

// The corners of orthogonal edges are slightly rounded, like the rest of Ugo.
function roundedPath(pts: ElkPoint[], r = 8) {
  return pts.map((p, i) => {
    const prev = pts[i - 1], next = pts[i + 1];
    if (!prev || !next) return `${i ? 'L' : 'M'}${r1(p.x)} ${r1(p.y)}`;
    const du = Math.hypot(p.x - prev.x, p.y - prev.y), dv = Math.hypot(next.x - p.x, next.y - p.y), a = Math.min(r, du / 2, dv / 2), u = du || 1, v = dv || 1;
    return `L${r1(p.x - (p.x - prev.x) / u * a)} ${r1(p.y - (p.y - prev.y) / u * a)}Q${r1(p.x)} ${r1(p.y)} ${r1(p.x + (next.x - p.x) / v * a)} ${r1(p.y + (next.y - p.y) / v * a)}`;
  }).join('');
}

function svgOf(flow: Flow, res: ElkNode) {
  const pos = new Map<string, { x: number; y: number; w: number; h: number }>(), depth = new Map<string, number>();
  const byId = new Map([...flow.nodes, ...flow.groups].map(x => [x.id, x])), text = (id: string) => byId.get(id)?.text ?? id;
  // ELK gives edges relative to the innermost container enclosing both ends: they are mapped back to the whole map
  const chain = (id: string) => { const up: string[] = []; for (let p = byId.get(id)?.parent; p; p = byId.get(p)?.parent) up.unshift(p); return up; };
  const home = (a: string, b: string) => {
    const A = chain(a), B = chain(b);
    let g: string | null = null;
    for (let i = 0; i < A.length && A[i] === B[i]; i++) g = A[i];
    return g ? pos.get(g)! : { x: 0, y: 0 };
  };
  const walk = (n: ElkNode, ox: number, oy: number, d: number) => (n.children ?? []).forEach(c => {
    const x = ox + c.x!, y = oy + c.y!;
    pos.set(c.id, { x, y, w: c.width!, h: c.height! }); depth.set(c.id, d); walk(c, x, y, d + 1);
  });
  walk(res, 0, 0, 0);
  const frames = [...flow.groups].sort((a, b) => depth.get(a.id)! - depth.get(b.id)!).map(g => { const { x, y, w, h } = pos.get(g.id)!; return frameSvg(g, depth.get(g.id)!, x, y, w, h); });
  const lines = (res.edges ?? []).map(re => {
    const e = flow.edges[+re.id.slice(1)], sec = re.sections?.[0];
    if (!e || !sec) return '';
    const o = home(e.a, e.b), pts = [sec.startPoint, ...(sec.bendPoints ?? []), sec.endPoint].map(p => ({ x: p.x + o.x, y: p.y + o.y }));
    const [p, q] = pts.slice(-2), d = Math.hypot(q.x - p.x, q.y - p.y) || 1, seg = (i: number) => Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y);
    const k = pts.slice(1).reduce((best, _, i) => seg(i) > seg(best) ? i : best, 0);   // the label halfway along the longest segment
    const tag = e.text ? tagSvg(e.text, (pts[k].x + pts[k + 1].x) / 2, (pts[k].y + pts[k + 1].y) / 2) : '';
    return edgeSvg(e, `${esc(cleanLabel(text(e.a)))} → ${esc(cleanLabel(text(e.b)))}`, roundedPath(pts), headPath(q.x, q.y, (q.x - p.x) / d, (q.y - p.y) / d), tag);
  });
  const shapes = flow.nodes.map(n => { const { x, y, w, h } = pos.get(n.id)!; return nodeSvg(n, x, y, w, h); });
  return { W: Math.ceil(res.width!), H: Math.ceil(res.height!), svg: frames.join('') + lines.join('') + shapes.join('') };
}

// Ugo lays the map out in both directions and keeps the one that reads better in the pane (the declared one, on a tie).
export async function elkLayout(flow: Flow, room: Room) {
  const [LR, TD] = await Promise.all((['LR', 'TD'] as const).map(dir => layout(graph(flow, dir))));
  const res = { LR, TD }, fit = (r: ElkNode) => Math.min(1, (room.w - 40) / r.width!, (room.h - 40) / r.height!);
  const own = flow.dir, other = own === 'LR' ? 'TD' : 'LR', dir = fit(res[other]) > fit(res[own]) * 1.05 ? other : own;
  return { dir, ...svgOf(flow, res[dir]) };
}
