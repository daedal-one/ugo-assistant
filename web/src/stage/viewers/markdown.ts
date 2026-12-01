import { section, unquote } from '../address';
import { fenceLanguage, highlight, type Lang } from '../highlight';
import { quote } from '../marks';
import { esc } from './code';
import type { Desk, Viewer } from '.';

// Minimal Markdown: headings, paragraphs, lists, code blocks (colored if the language is known).
export function markdown(text: string) {
  const inline = (s: string) => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/\*([^*]+)\*/g, '<em>$1</em>');
  let html = '', list = '', fence = false, gap = false, para: string[] = [], item: string[] = [];
  // Consecutive lines form a single paragraph or list item: files wrap lines for convenience, not meaning.
  const flush = () => {
    if (item.length) { html += `<li>${inline(item.join(' '))}</li>`; item = []; }
    if (para.length) { html += `<p>${inline(para.join(' '))}</p>`; para = []; }
  };
  const close = () => { flush(); if (list) { html += `</${list}>`; list = ''; } };
  for (const row of text.split(/\r?\n/)) {
    if (row.startsWith('```')) {
      const lang = fenceLanguage(row.slice(3));
      close(); html += fence ? '</code></pre>' : lang ? `<pre><code data-lang="${lang}">` : '<pre><code>'; fence = !fence; continue;
    }
    if (fence) { html += esc(row) + '\n'; continue; }
    if (!row.trim()) { flush(); gap = true; continue; }
    const bullet = row.match(/^\s*(\d+\.|[-*+])\s+(.*)/), head = row.match(/^(#{1,6})\s+(.*)/);
    if (head) { close(); html += `<h${head[1].length}>${inline(head[2])}</h${head[1].length}>`; }
    else if (bullet) {
      const kind = /\d/.test(bullet[1]) ? 'ol' : 'ul';
      flush();
      if (list !== kind) { close(); html += `<${kind}>`; list = kind; }
      item = [bullet[2]];
    } else if (list && (!gap || /^\s/.test(row))) item.push(row.trim());   // the list item continues on the next line
    else { if (list) close(); para.push(row.trim()); }
    gap = false;
  }
  close();
  const box = document.createElement('article');
  box.className = 'md';
  box.innerHTML = html + (fence ? '</code></pre>' : '');
  return box;
}

const clean = (s: string | null) => (s ?? '').replace(/\s+/g, ' ').trim();

// Each heading opens a section at its level; headings and list items go under the highlighter.
export function sectionize(box: HTMLElement) {
  const sections: HTMLElement[] = [];
  const open = (title: string, level: number) => {
    const s = document.createElement('section');
    s.dataset.title = title;
    s.dataset.level = String(level);
    sections.push(s);
    return s;
  };
  let current = open('', 0);
  for (const node of [...box.childNodes]) {
    if (/^H[1-6]$/.test(node.nodeName)) current = open(clean(node.textContent), +node.nodeName[1]);
    current.append(node);
  }
  box.replaceChildren(...sections.filter(s => s.childNodes.length));
  box.querySelectorAll('h1, h2, h3, h4, h5, h6, li').forEach(el => {
    const hl = document.createElement('span');
    hl.className = 'hl';
    hl.append(...el.childNodes);
    if (el.nodeName !== 'LI') { el.append(hl); return; }
    const wrap = document.createElement('span');   // the item text sits in the second column, the number in the first
    wrap.append(hl);
    el.append(wrap);
  });
  return box;
}

// markdown and docx: a section is addressed by heading, then the text is quoted.
export function docView(box: HTMLElement, desk: Desk): Viewer {
  return {
    el: box,
    // the section and its subsections, up to the next heading of the same level
    focus(arg) {
      const title = section(arg), all = [...box.querySelectorAll<HTMLElement>('section')];
      const at = all.findIndex(s => s.dataset.title === title), level = +(all[at]?.dataset.level ?? 0);
      const end = at < 0 ? -1 : all.findIndex((s, i) => i > at && +s.dataset.level! <= level);
      const last = end < 0 ? all.length - 1 : end - 1;
      all.forEach((s, i) => s.classList.toggle('in', at >= 0 && i >= at && i <= last));
      desk.target(all[at], all[last]);
      return '§ ' + title;
    },
    // a list item lights up whole, otherwise the text is quoted
    mark(arg) {
      const text = unquote(arg), li = [...box.querySelectorAll('li')].find(li => li.textContent?.includes(text));
      li?.classList.add('hit');
      const hit = li ?? quote(box, text);
      if (hit) desk.bring(hit);
    },
  };
}

// Code blocks take their colors when they arrive; one already marked stays as it is.
function colour(box: HTMLElement) {
  box.querySelectorAll<HTMLElement>('code[data-lang]').forEach(code => void highlight(code.textContent!.replace(/\n$/, ''), code.dataset.lang as Lang)
    .then(lines => { if (lines && !code.querySelector('.hl')) code.replaceChildren(...lines.flatMap(spans => [...spans, '\n'])); }));
  return box;
}

export const markdownView = (text: string, desk: Desk) => docView(colour(sectionize(markdown(text))), desk);
