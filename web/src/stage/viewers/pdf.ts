import { getDocument, GlobalWorkerOptions, TextLayer, type PDFDocumentProxy } from 'pdfjs-dist';
import worker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { moving } from '../../ui/motion';
import { onPage, page as pageOf, spot, unquote } from '../address';
import { quote, zone } from '../marks';
import type { Desk, Viewer } from '.';

GlobalWorkerOptions.workerSrc = worker;

// Character maps and standard fonts served from public/pdfjs (pnpm assets): without them some PDFs lose their text.
export const load = (data: ArrayBuffer) => getDocument({ data, cMapUrl: '/pdfjs/cmaps/', cMapPacked: true, standardFontDataUrl: '/pdfjs/standard_fonts/' }).promise;

// The text layer follows the page width: pdf.js measures it through --total-scale-factor.
const sizes = new ResizeObserver(entries => entries.forEach(({ target, contentRect }) => {
  (target as HTMLElement).style.setProperty('--total-scale-factor', String(contentRect.width / +(target as HTMLElement).dataset.w!));
}));

// A real page: the canvas and, when quoting is needed, the text layer on top.
export async function paint(doc: PDFDocumentProxy, n: number, host: HTMLElement, width: number, text: boolean) {
  const page = await doc.getPage(n), base = page.getViewport({ scale: 1 }), canvas = document.createElement('canvas');
  const viewport = page.getViewport({ scale: width * devicePixelRatio / base.width });
  canvas.width = Math.floor(viewport.width);
  canvas.height = Math.floor(viewport.height);
  await page.render({ canvas, viewport }).promise;
  host.append(canvas);
  if (!text) return;
  const layer = document.createElement('div');
  layer.className = 'textLayer';
  host.dataset.w = String(base.width);
  host.style.setProperty('--total-scale-factor', String((host.clientWidth || width) / base.width));
  sizes.observe(host);
  await new TextLayer({ textContentSource: page.streamTextContent(), container: layer, viewport: page.getViewport({ scale: width / base.width }) }).render();
  host.append(layer);
}

// The sizes of all pages, to give each one its shape before drawing it.
export const shapes = (doc: PDFDocumentProxy) => Promise.all(Array.from({ length: doc.numPages },
  (_, i) => doc.getPage(i + 1).then(p => p.getViewport({ scale: 1 })).then(v => `${v.width} / ${v.height}`)));

// Draws only what comes close to the view: a pdf can have hundreds of pages.
export function lazily(draw: (el: HTMLElement) => void) {
  return new IntersectionObserver(entries => entries.forEach(e => {
    if (e.isIntersecting) draw(e.target as HTMLElement);
  }), { rootMargin: '300px' });
}

// pdf: real page thumbnails at the top, the indicated page in the center.
export async function pdfView(data: ArrayBuffer, ext: string, desk: Desk): Promise<Viewer> {
  const doc = await load(data), forms = await shapes(doc);
  const box = document.createElement('div'), rail = document.createElement('nav'), pages = document.createElement('div');
  box.className = 'pdf';
  rail.className = 'thumbs sticky';
  rail.ariaLabel = 'Pagine';
  pages.className = 'pages';
  const drawn = new Map<HTMLElement, Promise<void>>();
  const draw = (el: HTMLElement) => {
    if (!drawn.has(el)) drawn.set(el, el.classList.contains('thumb-page') ? paint(doc, +el.dataset.n!, el, 60, false) : paint(doc, +el.dataset.n!, el, 500, true));
    return drawn.get(el)!;
  };
  const near = lazily(draw);
  forms.forEach((form, i) => {
    const page = document.createElement('section'), thumb = document.createElement('button'), mini = document.createElement('div');
    page.className = 'page';
    page.dataset.n = mini.dataset.n = String(i + 1);
    page.style.aspectRatio = mini.style.aspectRatio = form;
    mini.className = 'page thumb-page';
    thumb.className = 'thumb';
    thumb.type = 'button';
    thumb.ariaLabel = `Pagina ${i + 1}`;
    thumb.append(mini, String(i + 1));
    thumb.addEventListener('click', () => { desk.drift(); desk.glide(page); });
    rail.append(thumb);
    pages.append(page);
    near.observe(page);
    near.observe(mini);
  });
  box.append(rail, pages);
  const all = () => [...pages.children] as HTMLElement[];

  return {
    el: box,
    label: `${ext} · ${doc.numPages} ${doc.numPages === 1 ? 'pagina' : 'pagine'}`,
    // [[focus p.7]]: physical page, the first is 1 · [[focus p.7 "exact text"]]: the page, centered on the text
    async focus(arg) {
      const at = onPage(arg, 'p'), n = pageOf(arg, 'p'), page = all()[n - 1], on = rail.children[n - 1];
      all().forEach(p => p.classList.toggle('in', p === page));
      [...rail.children].forEach(t => t.classList.toggle('on', t === on));
      on?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: moving() ? 'smooth' : 'auto' });
      if (at && page) await draw(page);
      desk.target((at && page && quote(page.querySelector('.textLayer')!, unquote(at.what))) || page);
      return `pagina ${n} di ${doc.numPages}`;
    },
    // [[mark p.7 "exact text"]] · [[mark p.3 zona x,y,width,height]]
    async mark(arg) {
      const at = onPage(arg, 'p'), page = at && all()[at.n - 1];
      if (!at || !page) return;
      const z = spot(at.what);
      if (!z) await draw(page);
      const hit = z ? zone(page, z) : quote(page.querySelector('.textLayer')!, unquote(at.what));
      if (hit) desk.bring(hit);
    },
    leave() {
      near.disconnect();
      void doc.loadingTask.destroy();
    },
  };
}
