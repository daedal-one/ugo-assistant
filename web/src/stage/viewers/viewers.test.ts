// @vitest-environment jsdom
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { codeView } from './code';
import { markdownView } from './markdown';
import type { Desk } from '.';

beforeAll(() => { vi.stubGlobal('matchMedia', () => ({ matches: true })); });

const desk = () => ({ paper: document.createElement('div'), target: vi.fn(), side: vi.fn(), bring: vi.fn(), glide: vi.fn(), drift: vi.fn(), where: vi.fn() }) satisfies Desk;

describe('code viewer', () => {
  const source = "import { a } from 'b';\nconst session = await login();\nexpect(session.active).toBe(true);\n";

  it('focuses a range of lines and reports where', () => {
    const d = desk(), v = codeView(source, d);
    expect(v.focus!('2-3')).toBe('righe 2–3');
    expect([...v.el.querySelectorAll('.ln.in')].map(l => (l as HTMLElement).dataset.n)).toEqual(['2', '3']);
    expect(v.el.querySelector('.ln.in')!.classList.contains('first')).toBe(true);
    expect(d.target).toHaveBeenCalledWith(v.el.querySelector('[data-n="2"]'), v.el.querySelector('[data-n="3"]'));
  });

  it('marks the exact text of a line, and pins a note under it', () => {
    const v = codeView(source, desk());
    v.mark!('3 session.active');
    expect(v.el.querySelector('[data-n="3"] mark.hit')!.textContent).toBe('session.active');
    v.mark!('3 non esiste');
    expect(v.el.querySelectorAll('mark.hit')).toHaveLength(1);
    v.note!('3 la sessione resta aperta');
    const row = v.el.querySelector('[data-n="3"]')!.nextElementSibling!;
    expect(row.classList.contains('note-row')).toBe(true);
    expect(row.textContent).toBe('la sessione resta aperta');
  });

  it('swaps in the colours on the same lines, keeping text, marks and notes', async () => {
    const v = codeView(source, desk(), 'typescript');
    const text = () => [...v.el.querySelectorAll('.ln:not(.note-row) .tx')].map(tx => tx.textContent);
    v.mark!('2 session = await');   // marked before the colors arrive
    v.note!('2 qui');
    await vi.waitFor(() => expect(v.el.querySelector('.tx span[style]')).toBeTruthy());
    expect(text()).toEqual(source.trimEnd().split('\n'));
    expect(v.el.querySelectorAll('.ln:not(.note-row)')).toHaveLength(3);
    expect(v.el.querySelector('[data-n="2"] mark.hit')!.textContent).toBe('session = await');
    expect(v.el.querySelector('[data-n="2"]')!.nextElementSibling!.textContent).toBe('qui');
  });

  it('marks text that crosses coloured tokens in one piece', async () => {
    const v = codeView(source, desk(), 'typescript');
    await vi.waitFor(() => expect(v.el.querySelector('.tx span[style]')).toBeTruthy());
    v.mark!('3 (session.active).toBe');
    const hit = v.el.querySelector('[data-n="3"] mark.hit')!;
    expect(hit.textContent).toBe('(session.active).toBe');
    expect(hit.querySelectorAll('span[style]').length).toBeGreaterThan(1);   // the pieces inside stay colored
    expect(v.el.querySelectorAll('mark.hit')).toHaveLength(1);
    expect(v.el.querySelector('[data-n="3"] .tx')!.textContent).toBe('expect(session.active).toBe(true);');
    v.mark!('3 toBe(true)');
    expect(v.el.querySelectorAll('mark.hit')).toHaveLength(1);
    expect(v.el.querySelector('[data-n="3"] .tx')!.textContent).toBe('expect(session.active).toBe(true);');
  });
});

describe('markdown viewer', () => {
  const text = '# Hermes Test\n\nIntro.\n\n## Da aggiornare\n\n1. **Login** — la sessione scade.\n2. Mail della sede\n\n### Dettagli\n\nUn ordine straordinario.\n\n## Come lanciarli\n\n```\nnpm run test\n```';

  it('turns headings into sections and focuses a section with its subsections', () => {
    const d = desk(), v = markdownView(text, d);
    expect([...v.el.querySelectorAll('section')].map(s => s.dataset.title)).toEqual(['Hermes Test', 'Da aggiornare', 'Dettagli', 'Come lanciarli']);
    expect(v.focus!('§Da aggiornare')).toBe('§ Da aggiornare');
    expect([...v.el.querySelectorAll('section.in')].map(s => (s as HTMLElement).dataset.title)).toEqual(['Da aggiornare', 'Dettagli']);
  });

  it('colours fenced code blocks with a known language', async () => {
    const v = markdownView('# Avvio\n\n```sh\nuv run python -m ugo\n```\n\n```\nsenza nome\n```', desk());
    const [sh, plain] = v.el.querySelectorAll('pre code');
    await vi.waitFor(() => expect(sh.querySelector('span[style]')).toBeTruthy());
    expect(sh.textContent).toBe('uv run python -m ugo\n');
    expect(plain.querySelector('span')).toBeNull();
  });

  it('lights a whole list item, or quotes the text', () => {
    const v = markdownView(text, desk());
    v.mark!('Login');
    expect(v.el.querySelector('li.hit')!.textContent).toContain('la sessione scade');
    v.mark!('"ordine straordinario"');
    expect(v.el.querySelector('.hl.quoted')!.textContent).toBe('ordine straordinario');
  });
});
