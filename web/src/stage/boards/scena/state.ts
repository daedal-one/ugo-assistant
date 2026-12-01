import { assignments, compile, format, type Expr, type Value } from './expr';

/* A scene's state: the variables, the controls that change them and the bindings that show them.
   data-vars="a=1; parola='il'" declares them; a slider data-var="s" holds one; a button data-set="parola='gatto'"
   assigns it and is pressed while it holds. data-text writes it, data-show shows or hides, data-size maps it to --v between
   0 and 1 (bars and heat cells read it from CSS). The voice assigns with [[set NAME …]], using the same assignments. */

type Binding = { el: HTMLElement; expr: Expr };

export function sceneState(root: HTMLElement) {
  const vars = new Map<string, Value>();
  const run = (src: string) => assignments(src).forEach(({ name, expr }) => {
    const v = expr(vars);
    if (v !== undefined) vars.set(name, v);
  });
  const holds = (src: string) => { const list = assignments(src); return list.length > 0 && list.every(({ name, expr }) => vars.get(name) === expr(vars)); };
  const bind = (key: 'text' | 'show' | 'size') => [...root.querySelectorAll<HTMLElement>(`[data-${key}]`)]
    .flatMap(el => { const expr = compile(el.dataset[key]!); return expr ? [{ el, expr }] : []; });

  root.querySelectorAll<HTMLElement>('[data-vars]').forEach(el => run(el.dataset.vars!));
  const sliders = [...root.querySelectorAll<HTMLInputElement>('input[type="range"][data-var]')];
  sliders.forEach(s => { if (!vars.has(s.dataset.var!)) vars.set(s.dataset.var!, +s.value); });
  const buttons = [...root.querySelectorAll<HTMLButtonElement>('button[data-set]')];
  const texts: Binding[] = bind('text'), shows: Binding[] = bind('show'), sizes: Binding[] = bind('size');

  function update() {
    for (const { el, expr } of texts) { const v = expr(vars); if (v !== undefined) el.textContent = format(v); }
    for (const { el, expr } of shows) { const v = expr(vars); if (v !== undefined) el.classList.toggle('off', !v); }
    for (const { el, expr } of sizes) { const v = expr(vars); if (typeof v === 'number') el.style.setProperty('--v', String(Math.max(0, Math.min(1, v)))); }
    for (const s of sliders) { const v = vars.get(s.dataset.var!); if (typeof v === 'number') s.value = String(v); }
    for (const b of buttons) b.setAttribute('aria-pressed', String(holds(b.dataset.set!)));
  }

  const changed = new Set<() => void>();
  const set = (src: string) => { run(src); update(); changed.forEach(fn => fn()); };
  sliders.forEach(s => s.addEventListener('input', () => set(`${s.dataset.var}=${+s.value}`)));
  buttons.forEach(b => b.addEventListener('click', () => set(b.dataset.set!)));
  update();
  return { set, vars: vars as ReadonlyMap<string, Value>, onChange: (fn: () => void) => { changed.add(fn); } };
}
