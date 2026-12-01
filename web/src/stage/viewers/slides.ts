import { moving, spring } from '../../ui/motion';
import { onPage, page as slideOf, unquote } from '../address';
import { quote } from '../marks';
import { lazily, load, paint, shapes } from './pdf';
import type { Desk, Viewer } from '.';

// Slides: Ugo receives them already as pdf, one page per slide. The large slide with the film strip below.
export async function slidesView(data: ArrayBuffer, desk: Desk): Promise<Viewer> {
  const doc = await load(data), forms = await shapes(doc);
  const box = document.createElement('div'), main = document.createElement('div'), strip = document.createElement('div');
  box.className = 'deck';
  main.className = 'main-slide';
  strip.className = 'strip';
  box.append(main, strip);
  const drawn = new WeakSet<HTMLElement>();
  const near = lazily(el => {
    if (drawn.has(el)) return;
    drawn.add(el);
    void paint(doc, +el.dataset.n!, el, 184, false);
  });
  forms.forEach((form, i) => {
    const b = document.createElement('button'), mini = document.createElement('div');
    b.type = 'button';
    b.ariaLabel = `Slide ${i + 1}`;
    mini.className = 'slide';
    mini.dataset.n = String(i + 1);
    mini.style.aspectRatio = form;
    b.append(mini);
    b.addEventListener('click', () => { desk.drift(); void show(i + 1); });
    strip.append(b);
    near.observe(mini);
  });

  let on = 0, latest = 0;
  async function show(n: number) {
    if (n === on || n < 1 || n > doc.numPages) return;
    const ticket = ++latest, slide = document.createElement('div'), back = n < on;
    slide.className = 'slide';
    slide.style.aspectRatio = forms[n - 1];
    main.replaceChildren(slide);
    await paint(doc, n, slide, 600, true);
    if (ticket !== latest) return;
    if (on && moving()) slide.animate([{ opacity: 0, transform: `translateX(${back ? -28 : 28}px)` }, { opacity: 1, transform: 'none' }], { duration: 520, easing: spring() });
    on = n;
    const current = strip.children[n - 1] as HTMLElement;
    [...strip.children].forEach(b => b.classList.toggle('on', b === current));
    strip.scrollTo({ left: current.offsetLeft - (strip.clientWidth - current.offsetWidth) / 2, behavior: moving() ? 'smooth' : 'auto' });
  }
  await show(1);

  return {
    el: box,
    // [[focus s.4]] · [[focus s.4 "exact text"]]
    async focus(arg) {
      const at = onPage(arg, 's'), n = slideOf(arg, 's');
      await show(n);
      desk.target((at && quote(main, unquote(at.what))) || box);
      return `slide ${n} di ${doc.numPages}`;
    },
    // [[mark s.4 "exact text"]]
    async mark(arg) {
      const at = onPage(arg, 's');
      if (!at) return;
      await show(at.n);
      const hit = quote(main, unquote(at.what));
      if (hit) desk.bring(hit);
    },
    leave() {
      near.disconnect();
      void doc.loadingTask.destroy();
    },
  };
}
