import { moving } from '../../../ui/motion';
import { byPart, fit, type Drawn, type Kind } from '../kit';
import { tableParts } from '../table';
import { family, focus, reveal } from './attention';
import { fillTables } from './draw';
import { elkLayout } from './layout-elk';
import { layered } from './layout-layered';
import { readFlow } from './parse';

/* The schema: the Mermaid subset of parse.ts. Without containers Ugo lays it out in layers, with containers
   ELK does; the drawing (draw.ts) and the gestures (attention.ts) are the same. */

type Laid = { dir: 'LR' | 'TD'; W: number; H: number; svg: string };

export const schema: Kind = (box, board, scene, room) => {
  const flow = readFlow(board.src), tree = family(flow), named = (id: string) => flow.alias.get(id) ?? id;
  fillTables(flow.nodes, scene);
  // a node, a container, an arrow a>b (even against the declared direction), or a mini-table's node
  // and its cells: b B3:C3 (formerly also b.B3:C3)
  const parts = (address: string) => {
    const [, id, cells] = address.match(/^([\w-]+)[.\s]+(.+)$/) ?? [];
    const mini = id && [...box.querySelectorAll<HTMLElement>('[data-table-node]')].find(el => el.dataset.tableNode === id);
    if (mini) return tableParts(mini, cells);
    const [a, b] = address.split('>').map(named);
    if (b === undefined) return byPart(box, a);
    const edge = byPart(box, `${a}>${b}`);
    return edge.length ? edge : byPart(box, `${b}>${a}`);
  };
  const draw = ({ dir, W, H, svg }: Laid, elk: boolean): Drawn => {
    box.dataset.dir = dir;
    box.innerHTML = `<svg class="flow${elk ? ' elk' : ''}" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${elk ? 'Mappa' : 'Schema'}">${svg}</svg>`;
    const drawn: Drawn = {
      label: `schema · ${flow.nodes.length} nodi`,
      parts,
      reveal: el => reveal(box, el, tree),
      focus(address) {
        const [a, b] = address.split('>').map(named);
        focus(box, tree, address ? parts(address)[0] ?? null : null, b === undefined ? [] : [a, b], !scene.still() && moving());
      },
    };
    const resize = () => fit(box.querySelector('svg')!, scene.desk.paper);
    resize();
    if (!elk) return { ...drawn, side: () => dir === 'TD' ? 'right' : 'below', resize };
    return { ...drawn, side: () => 'right', resize };
  };
  if (!flow.groups.length) return draw(layered(flow, room.w - 40), false);
  // If ELK fails, the map stays readable without frames: the nodes and the arrows between nodes.
  const nodes = new Set(flow.nodes.map(n => n.id)), plain = { ...flow, edges: flow.edges.filter(e => nodes.has(e.a) && nodes.has(e.b)) };
  return elkLayout(flow, room).then(lay => draw(lay, true), () => draw(layered(plain, room.w - 40), false));
};
