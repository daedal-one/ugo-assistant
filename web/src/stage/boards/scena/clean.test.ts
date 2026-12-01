// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { clean } from './clean';

const html = (src: string) => { const box = document.createElement('div'); box.append(clean(src)); return box; };

// What the model might write after reading a file or page crafted on purpose.
const HOSTILE = [
  '<script>alert(1)</script>',
  '<div onclick="alert(1)" onmouseover="alert(1)">a</div>',
  '<a href="javascript:alert(1)">link</a>',
  '<img src=x onerror="alert(1)">',
  '<svg><use href="http://evil.test/s.svg#a"/><image href="http://evil.test/i.png"/></svg>',
  '<svg><foreignObject><div>dentro</div></foreignObject></svg>',
  '<style>body{display:none}</style>',
  '<div style="background:url(http://evil.test/x)">s</div>',
  '<div style="background:image-set(\'http://evil.test/x\' 1x)">s</div>',
  '<div style="background:u\\72 l(http://evil.test/x)">s</div>',
  '<svg><rect fill="url(http://evil.test/p#g)"/></svg>',
  '<form action="http://evil.test"><input type="text" name="q"></form>',
  '<iframe src="http://evil.test"></iframe>',
  '<object data="x"></object><embed src="x">',
  '<div name="createElement" id="app">x</div>',
  '<svg><animate attributeName="href" to="javascript:alert(1)"/></svg>',
  '<input type="text" value="x"><input type="file">',
  '<button type="submit" formaction="http://evil.test">b</button>',
];

describe('cleaning a scene', () => {
  it('lets nothing hostile in', () => {
    const box = html(HOSTILE.join('\n'));
    expect(box.querySelectorAll('script, a, img, use, image, foreignObject, style, form, iframe, object, embed, animate')).toHaveLength(0);
    const attributes = [...box.querySelectorAll('*')].flatMap(el => [...el.attributes].map(a => `${a.name}=${a.value}`));
    expect(attributes.filter(a => /^on|href|src|action|^name=|evil|javascript|url|image-set|\\72/i.test(a))).toEqual([]);
    expect(box.querySelectorAll('input')).toHaveLength(0);
    expect(box.querySelector('button')!.getAttribute('type')).toBe('button');
    expect(box.querySelector('#app')).toBeNull();
    expect(box.textContent).toContain('link');   // a link's text stays, the link does not
  });

  it('keeps what a scene is made of: layout, numbers, SVG, parts, bindings and controls', () => {
    const src = `<div class="riga" data-part="tok" data-vars="s=1" style="gap: 8px; color: var(--ink)">
      <span class="cella" data-text="round(s, 2)">1</span>
      <button data-set="s=2">due</button><input type="range" data-var="s" min="0" max="4" step="1" value="1">
      <svg viewBox="0 0 100 20" width="100"><defs><marker id="m" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto"><path d="M0,0 L6,3 L0,6"/></marker></defs>
      <line x1="0" y1="10" x2="90" y2="10" stroke="currentColor" marker-end="url(#m)" data-part="freccia"/><text x="4" y="8" text-anchor="start">+</text></svg>
    </div>`;
    const box = html(src), row = box.querySelector<HTMLElement>('[data-part="tok"]')!;
    expect(row.className).toBe('riga');
    expect(row.dataset.vars).toBe('s=1');
    expect(row.getAttribute('style')).toContain('gap: 8px');
    expect(box.querySelector('[data-text]')!.textContent).toBe('1');
    expect(box.querySelector('input')!.getAttribute('max')).toBe('4');
    expect(box.querySelector('svg')!.getAttribute('viewBox')).toBe('0 0 100 20');
    const marker = box.querySelector('marker')!, line = box.querySelector('line')!;
    expect(marker.getAttribute('refX')).toBe('5');
    expect(line.getAttribute('marker-end')).toBe(`url(#${marker.id})`);
    expect(marker.id).toMatch(/^scena\d+-m$/);
  });

  it('gives every scene its own ids', () => {
    const a = html('<i id="x"></i>').querySelector('i')!.id, b = html('<i id="x"></i>').querySelector('i')!.id;
    expect(a).not.toBe(b);
  });
});
