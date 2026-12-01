// @vitest-environment jsdom
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { layered } from './layout-layered';
import { readFlow } from './parse';

/* Arrow labels in the schema Ugo lays out: each one readable, on its own arrow. */

beforeAll(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ font: '', measureText: (text: string) => ({ width: text.length * 8 }) } as unknown as CanvasRenderingContext2D);
});

// The schema from the screenshot: one node fanning out to three, with a long label on each arrow.
const QKV = `flowchart LR
x[gatto<br/>vettore x = 1, 2]
q[Q di gatto<br/>3, 2]
k[K di gatto<br/>altri 2 numeri]
v[V di gatto<br/>altri 2 numeri]
x -->|q_proj: x per pesi| q
x -->|k_proj: altri pesi| k
x -->|v_proj: altri pesi| v`;

// Labels wider than the nodes: the schema widens to fit them.
const WIDE = `flowchart TD
a[A]
a -->|una etichetta molto lunga| b[B]
a -->|un'altra etichetta lunga| c[C]
a -->|e una terza| d[D]`;

const CASES = [['TD', QKV, 300], ['LR', QKV, 2000], ['TD', WIDE, 300]] as const;

type Box = { left: number; top: number; right: number; bottom: number };

function lay(src: string, width: number) {
  const out = layered(readFlow(src), width), svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.innerHTML = out.svg;
  const tags = [...svg.querySelectorAll('.edge')].filter(e => e.querySelector('.tag')).map(e => {
    const r = e.querySelector('.tag rect')!, [x, y, w, h] = ['x', 'y', 'width', 'height'].map(k => +r.getAttribute(k)!);
    return { box: { left: x, top: y, right: x + w, bottom: y + h }, d: e.querySelector('.ln')!.getAttribute('d')! };
  });
  return { ...out, tags };
}

const overlap = (a: Box, b: Box) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

// The minimum distance between a point and the stroke (M followed by C curves), sampled at 200 points per curve.
function distance(d: string, px: number, py: number) {
  const n = d.match(/-?[\d.]+/g)!.map(Number);
  let best = Infinity;
  for (let i = 2; i + 6 <= n.length; i += 6) {
    const [x0, y0] = [n[i - 2], n[i - 1]], [x1, y1, x2, y2, x3, y3] = n.slice(i, i + 6);
    for (let k = 0; k <= 200; k++) {
      const t = k / 200, u = 1 - t;
      const x = u ** 3 * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t ** 3 * x3, y = u ** 3 * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t ** 3 * y3;
      best = Math.min(best, Math.hypot(x - px, y - py));
    }
  }
  return best;
}

describe('arrow labels in a layered schema', () => {
  it.each(CASES)('never overlap one another (%s)', (dir, src, width) => {
    const { dir: got, tags } = lay(src, width);
    expect(got).toBe(dir);
    tags.forEach((a, i) => tags.slice(i + 1).forEach(b => expect(overlap(a.box, b.box)).toBe(false)));
  });

  it.each(CASES)('each sits on its own arrow, inside the schema (%s)', (_, src, width) => {
    const { W, H, tags } = lay(src, width);
    tags.forEach(({ box, d }) => {
      expect(distance(d, (box.left + box.right) / 2, (box.top + box.bottom) / 2)).toBeLessThan(1);
      expect(box.left).toBeGreaterThanOrEqual(0);
      expect(box.right).toBeLessThanOrEqual(W);
      expect(box.bottom).toBeLessThanOrEqual(H);
    });
  });
});
