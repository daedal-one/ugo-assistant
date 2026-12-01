/* With prefers-reduced-motion nothing moves. */

export const moving = () => !matchMedia('(prefers-reduced-motion: reduce)').matches;

const tokens = new Map<string, string>();
const token = (name: string) => {
  if (!tokens.has(name)) tokens.set(name, getComputedStyle(document.documentElement).getPropertyValue(name).trim());
  return tokens.get(name)!;
};
export const spring = () => token('--spring');
export const bounce = () => token('--bounce');

export function cascade(els: Element[], step = 40, delay = 0) {
  if (!moving()) return;
  els.forEach((el, i) => el.animate([{ opacity: 0, transform: 'translateY(8px)', filter: 'blur(4px)' }, { opacity: 1, transform: 'none', filter: 'none' }],
    { duration: 480, delay: delay + i * step, easing: spring(), fill: 'backwards' }));
}

// Ease speed changes: accelerate and decelerate on the same curve.
const ramps = new WeakMap<Animation, number>();
export function rampTo(anim: Animation, rate: number, ms = 900) {
  const from = anim.playbackRate, start = performance.now();
  cancelAnimationFrame(ramps.get(anim) ?? 0);
  const step = (now: number) => {
    const k = Math.min(1, (now - start) / ms);
    anim.playbackRate = from + (rate - from) * (1 - (1 - k) ** 3);
    if (k < 1) ramps.set(anim, requestAnimationFrame(step));
  };
  ramps.set(anim, requestAnimationFrame(step));
}

export function papers(el: HTMLElement) {
  if (!moving()) return;
  el.animate([{ scale: 1 }, { scale: .86 }, { scale: 1 }], { duration: 600, easing: bounce() });
  const r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
  for (let i = 0; i < 9; i++) {
    const sheet = document.createElement('i');
    const angle = -Math.PI / 2 + (Math.random() - .5) * 2.6, distance = r.width * .5 + 20 + Math.random() * 40;
    const dx = Math.cos(angle) * distance, dy = Math.sin(angle) * distance, spin = (Math.random() - .5) * 320;
    sheet.className = 'sheetfx';
    sheet.style.cssText = `left:${x}px;top:${y}px`;
    document.body.append(sheet);
    sheet.animate([
      { transform: 'translate(0, 0) rotate(0deg) scale(.4)', opacity: 1 },
      { transform: `translate(${dx}px, ${dy}px) rotate(${spin}deg) scale(1)`, opacity: 1, offset: .55 },
      { transform: `translate(${dx * 1.2}px, ${dy + 34}px) rotate(${spin * 1.5}deg) scale(.9)`, opacity: 0 }],
      { duration: 950 + Math.random() * 300, easing: 'cubic-bezier(.15,.7,.3,1)' }).finished.then(() => sheet.remove());
  }
}

export const bounceIn = (el: HTMLElement) => moving() && el.animate([{ scale: .4, rotate: '-14deg', opacity: 0 }, { scale: 1, rotate: '-1.5deg', opacity: 1 }],
  { duration: 700, delay: 120, easing: bounce(), fill: 'backwards' });
