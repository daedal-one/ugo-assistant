import { moving, spring } from '../ui/motion';

const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE']);

// Highlights the first occurrence of a quoted text: the highlighter sweeps from the left.
// Searches the text as rendered (spaces and newlines count as one space), even across several nodes:
// the lines of a pdf, a bold run. If the text is not there, nothing is highlighted.
export function quote(root: Node, text: string): HTMLElement | undefined {
  const doc = root.ownerDocument ?? root as Document;
  const walk = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
    acceptNode: n => n.nodeType === Node.ELEMENT_NODE && SKIP.has(n.nodeName) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
  });
  let flat = '';
  const at: { node: Text | null; offset: number }[] = [];   // for each character of flat, where it comes from (a <br> newline comes from no node)
  const space = (node: Text | null, offset: number) => { if (flat && !flat.endsWith(' ')) { flat += ' '; at.push({ node, offset }); } };
  while (walk.nextNode()) {
    const node = walk.currentNode;
    if (node.nodeName === 'BR') space(null, 0);
    if (node.nodeType !== Node.TEXT_NODE) continue;
    const t = node as Text;
    for (let i = 0; i < t.data.length; i++) {
      if (/\s/.test(t.data[i])) space(t, i);
      else { flat += t.data[i]; at.push({ node: t, offset: i }); }
    }
  }
  const wanted = text.replace(/\s+/g, ' ').trim(), from = wanted ? flat.indexOf(wanted) : -1;
  if (from < 0) return;
  // Collect each touched node's slice first, then wrap: one slice per node, so the others do not shift.
  const parts = new Map<Text, [number, number]>();
  for (const { node, offset } of at.slice(from, from + wanted.length)) {
    if (!node) continue;
    parts.set(node, [parts.get(node)?.[0] ?? offset, offset + 1]);
  }
  const spans = [...parts].map(([node, [start, end]]) => {
    const middle = node.splitText(start);
    middle.splitText(end - start);
    const span = doc.createElement('span');
    span.className = 'hl quoted';
    middle.before(span);
    span.append(middle);
    return span;
  });
  void spans[0].offsetWidth;   // the stroke must start from zero
  spans.forEach(s => s.classList.add('lit'));
  return spans[0];
}

// Characters [from, to) of `root`'s text in a single element, even across several colored pieces:
// split pieces are divided, half outside and half inside, and keep their color.
export function wrapText(root: HTMLElement, from: number, to: number, el: HTMLElement) {
  const range = document.createRange(), walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let seen = 0; walk.nextNode();) {
    const t = walk.currentNode as Text, end = seen + t.length;
    if (from >= seen && from < end) range.setStart(t, from - seen);
    if (to > seen && to <= end) { range.setEnd(t, to - seen); break; }
    seen = end;
  }
  el.append(range.extractContents());
  range.insertNode(el);
  return el;
}

// A zone in percent: where there is no text to quote (charts, scans).
export function zone(host: HTMLElement, [x, y, w, h]: number[]) {
  const z = document.createElement('i');
  z.className = 'zone';
  z.style.cssText = `left:${x}%;top:${y}%;width:${w}%;height:${h}%`;
  host.append(z);
  if (moving()) z.animate([{ opacity: 0, scale: 1.2 }, { opacity: 1, scale: 1 }], { duration: 700, easing: spring() });
  return z;
}

export function noteEl(text: string) {
  const n = document.createElement('span');
  n.className = 'note';
  n.innerHTML = '<span class="face" aria-hidden="true"></span>';
  n.append(text);
  return n;
}
