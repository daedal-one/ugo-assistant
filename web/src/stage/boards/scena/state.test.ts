// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { clean } from './clean';
import { sceneState } from './state';

function scene(src: string) {
  const root = document.createElement('div');
  root.append(clean(src));
  return { root, state: sceneState(root), q: (s: string) => root.querySelector<HTMLElement>(s)! };
}

describe('the state of a scene', () => {
  it('starts from data-vars and the sliders, and shows it through the bindings', () => {
    const { q } = scene(`<div data-vars="parola='gatto'; a=0.7"></div><input type="range" data-var="s" min="0" max="4" value="2">
      <span id="t" data-text="a + 0.05"></span><span id="w" data-show="parola == 'il'">il</span><i id="b" data-size="s / 4"></i>`);
    expect(q('[data-text]').textContent).toBe('0,75');
    expect(q('[data-show]').classList.contains('off')).toBe(true);
    expect(q('[data-size]').style.getPropertyValue('--v')).toBe('0.5');
  });

  it('a button assigns its case and looks pressed while the case holds', () => {
    const { q } = scene(`<div data-vars="parola='gatto'"></div><button data-set="parola='il'">il</button><button data-set="parola='gatto'">gatto</button>
      <span data-show="parola == 'il'">riga 1</span><span data-text="parola"></span>`);
    const [il, gatto] = [q('button[data-set="parola=\'il\'"]'), q('button[data-set="parola=\'gatto\'"]')];
    expect([il.getAttribute('aria-pressed'), gatto.getAttribute('aria-pressed')]).toEqual(['false', 'true']);
    il.click();
    expect([il.getAttribute('aria-pressed'), gatto.getAttribute('aria-pressed')]).toEqual(['true', 'false']);
    expect(q('[data-show]').classList.contains('off')).toBe(false);
    expect(q('[data-text]').textContent).toBe('il');
  });

  it('a slider moves its variable, and the voice moves the slider', () => {
    const { q, state } = scene(`<input type="range" data-var="s" min="0" max="4" step="1" value="1">
      <span data-text="round(exp(s) / (exp(s) + exp(1)), 2)"></span>`);
    const slider = q('input') as HTMLInputElement;
    slider.value = '4';
    slider.dispatchEvent(new Event('input'));
    expect(q('span').textContent).toBe('0,95');
    state.set('s=2');
    expect(slider.value).toBe('2');
    expect(q('span').textContent).toBe('0,73');
    state.set('s = s + 1');
    expect(state.vars.get('s')).toBe(3);
  });

  it('a broken expression or an unknown variable changes nothing and throws nothing', () => {
    const { q, state } = scene(`<span data-text="1 +">prima</span><span id="u" data-text="mai + 1">resta</span><b data-show="(">x</b>`);
    expect(q('[data-text="1 +"]').textContent).toBe('prima');
    expect(() => state.set('rotto=(')).not.toThrow();
    state.set('mai=1');
    expect(q('[data-text="mai + 1"]').textContent).toBe('2');   // [[set]] on a new variable creates it
  });
});
