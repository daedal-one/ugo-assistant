import { section, unquote } from '../address';
import { quote } from '../marks';
import type { Desk, Viewer } from '.';

// Ugo's highlighter, injected into the page: the page's own styles must not override it.
const HIGHLIGHT = `
.hl.quoted { color: inherit; background: linear-gradient(#b9dcff, #b9dcff) left 90% / 0% 62% no-repeat !important;
  -webkit-box-decoration-break: clone; box-decoration-break: clone; transition: background-size .7s cubic-bezier(.65, 0, .35, 1); }
.hl.quoted.lit { background-size: 100% 62% !important; }
@media (prefers-reduced-motion: reduce) { .hl.quoted { transition: none; } }`;

const clean = (s: string | null) => (s ?? '').replace(/\s+/g, ' ').trim();

/* The real page, served by Ugo under its own address (/api/web): same origin, scripts disabled.
   That is why highlighting inside the iframe's document is possible. */
export function webView(url: string, desk: Desk): Viewer {
  const frame = document.createElement('iframe');
  frame.className = 'webpage';
  frame.title = url;
  frame.setAttribute('sandbox', 'allow-same-origin');
  frame.src = `/api/web?${new URLSearchParams({ url })}`;
  const ready = new Promise<void>(done => frame.addEventListener('load', () => {
    const doc = frame.contentDocument!, style = doc.createElement('style');
    style.textContent = HIGHLIGHT;
    doc.head?.append(style);
    ['wheel', 'touchmove'].forEach(t => doc.addEventListener(t, desk.drift, { passive: true }));
    doc.addEventListener('keydown', e => { if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(e.key)) desk.drift(); });
    done();
  }, { once: true }));
  const doc = () => frame.contentDocument!;

  return {
    el: frame, ready,
    // [[focus §Title]]: brings the heading to the center and marks it
    focus(arg) {
      const title = section(arg), heading = [...doc().querySelectorAll('h1, h2, h3, h4, h5, h6')].find(h => clean(h.textContent) === title);
      if (heading) {
        quote(heading, title);
        desk.target(heading);
      }
      return '§ ' + title;
    },
    // [[mark "exact text"]]
    mark(arg) {
      const hit = doc().body && quote(doc().body, unquote(arg));
      if (hit) desk.bring(hit);
    },
  };
}
