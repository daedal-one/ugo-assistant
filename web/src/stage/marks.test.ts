// @vitest-environment jsdom
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { quote, zone } from './marks';

beforeAll(() => { vi.stubGlobal('matchMedia', () => ({ matches: true })); });   // reduced motion: no animations in jsdom

const box = (html: string) => Object.assign(document.createElement('div'), { innerHTML: html });

describe('quote', () => {
  it('highlights the first occurrence inside one text node', () => {
    const el = box('<p>la penale del 2% e la penale del 2%</p>');
    const hit = quote(el, 'penale del 2%')!;
    expect(hit.className).toBe('hl quoted lit');
    expect(el.innerHTML).toBe('<p>la <span class="hl quoted lit">penale del 2%</span> e la penale del 2%</p>');
  });
  it('follows the text across nodes and line breaks, as it is read on the page', () => {
    const el = box('<span>un ordine</span><br><span>straordinario   di <b>carta</b></span>');
    quote(el, 'ordine straordinario di carta');
    expect([...el.querySelectorAll('.hl')].map(s => s.textContent)).toEqual(['ordine', 'straordinario   di ', 'carta']);
  });
  it('highlights nothing when the text is not there', () => {
    const el = box('<p>Cosa cambia</p>');
    expect(quote(el, 'cosa cambia')).toBeUndefined();
    expect(el.querySelector('.hl')).toBeNull();
  });
});

describe('zone', () => {
  it('places a frame in percentages of its host', () => {
    const host = box('');
    expect(zone(host, [62, 25, 22, 29]).getAttribute('style')).toBe('left: 62%; top: 25%; width: 22%; height: 29%;');
  });
});
