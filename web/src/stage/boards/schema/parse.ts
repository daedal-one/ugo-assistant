import { linesOf } from '../kit';

/* The schema as the model writes it: the slice of Mermaid it needs. flowchart LR|TD; nodes id[Label],
   id((Circle)), id[(Store)], id{Decision}; edges a --> b and a -->|label| b; containers
   «subgraph id[Title] … end», nested at most two levels deep, which can act as edge ends.
   Text only here: sizes, layout and drawing live in the other modules. */

export type Shape = 'box' | 'circle' | 'db' | 'diamond';
// html, w, h: the mini-table of a node a[tabella:ID], with sizes measured on the dossier
export type FlowNode = { id: string; text: string; shape: Shape; parent: string | null; html?: string; w?: number; h?: number };
export type Group = { id: string; text: string; parent: string | null };
export type Edge = { a: string; b: string; text: string };
// alias: the id of a third-level container, merged into the one enclosing it
export type Flow = { dir: 'LR' | 'TD'; nodes: FlowNode[]; groups: Group[]; edges: Edge[]; alias: Map<string, string> };

const SHAPES: [open: string, close: string, shape: Shape][] = [['[(', ')]', 'db'], ['((', '))', 'circle'], ['{', '}', 'diamond'], ['[', ']', 'box'], ['(', ')', 'box']];
const LEVELS = 2;

export function readFlow(src: string): Flow {
  const [head = '', ...lines] = linesOf(src), nodes = new Map<string, FlowNode>(), groups = new Map<string, Group | null>();
  const alias = new Map<string, string>(), edges: Edge[] = [], open: string[] = [];
  lines.forEach(l => { const m = l.match(/^subgraph\s+([\w-]+)/); if (m) groups.set(m[1], null); });   // an edge may name a container before it opens
  const end = (s?: string) => {
    const [, id, rest = ''] = s?.trim().match(/^([\w-]+)(.*)$/) ?? [];
    if (!id) return null;
    if (groups.has(id)) return id;
    const shape = SHAPES.find(([a, b]) => rest.startsWith(a) && rest.endsWith(b) && rest.length > a.length + b.length);
    if (rest && !shape) return null;
    if (!nodes.has(id)) nodes.set(id, { id, text: id, shape: 'box', parent: open.at(-1) ?? null });
    if (shape) Object.assign(nodes.get(id)!, { text: rest.slice(shape[0].length, -shape[1].length).replace(/^"(.*)"$/, '$1'), shape: shape[2] });
    return id;
  };
  for (const line of lines) {
    if (line.startsWith('%%') || /^(direction|style|classDef|class|linkStyle)\b/.test(line)) continue;
    const sub = line.match(/^subgraph\s+([\w-]+)\s*(?:\[\s*"?(.+?)"?\s*\])?$/);
    // A third level merges into the container enclosing it: its nodes go there and its id names that one.
    if (sub && open.length >= LEVELS) { alias.set(sub[1], open.at(-1)!); open.push(open.at(-1)!); continue; }
    if (sub) { groups.set(sub[1], { id: sub[1], text: sub[2] ?? sub[1], parent: open.at(-1) ?? null }); open.push(sub[1]); continue; }
    if (line === 'end') { open.pop(); continue; }
    const bits = line.split(/\s*-->\s*(?:\|([^|]*)\|\s*)?/);
    let from = end(bits[0]);
    for (let i = 1; i < bits.length; i += 2) {
      const to = end(bits[i + 1]);
      if (from && to) edges.push({ a: from, b: to, text: bits[i]?.trim() ?? '' });
      from = to;
    }
  }
  const named = (id: string) => alias.get(id) ?? id;
  return {
    dir: /\b(TD|TB)\b/.test(head) ? 'TD' : 'LR', nodes: [...nodes.values()], alias,
    groups: [...groups.values()].filter((g): g is Group => g !== null),
    edges: edges.map(e => ({ ...e, a: named(e.a), b: named(e.b) })),
  };
}
