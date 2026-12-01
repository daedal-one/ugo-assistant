import { cascade, moving, spring } from './motion';

/* Voice states, their copy, and the animations that bypass React. */

export type State = 'idle' | 'listening' | 'transcribing' | 'thinking' | 'speaking' | 'loading' | 'starting' | 'switching' | 'disconnected';

export const COPY: Record<State, { h: [string, string]; label: string }> = {
  idle:         { h: ['A disposizione.', 'Mi dica, Dottore.'], label: 'a disposizione' },
  listening:    { h: ['La ascolto.', 'Prendo appunti.'], label: 'in ascolto' },
  transcribing: { h: ['Un attimo.', 'Metto a verbale.'], label: 'a verbale' },
  thinking:     { h: ['Consulto', 'la pratica…'], label: 'al lavoro' },
  speaking:     { h: ['Ecco qua.', 'Pratica evasa.'], label: 'resoconto' },
  loading:      { h: ['Timbro', 'il cartellino…'], label: 'avvio' },
  starting:     { h: ['Timbro', 'il cartellino…'], label: 'avvio' },
  switching:    { h: ['Un attimo.', 'Prendo il fascicolo.'], label: 'in archivio' },
  disconnected: { h: ['In pausa.', 'Non per mia scelta.'], label: 'in pausa' },
};
export const figureOf = (s: State): State => s === 'starting' || s === 'switching' ? 'loading' : s;
export const SPIN: Partial<Record<State, number>> = { listening: .38, transcribing: 1.1, thinking: .9, speaking: .5, loading: 1 };   // turns per second
export const AURA: Partial<Record<State, number>> = { thinking: .5, speaking: .3 };
export const DOTS: Partial<Record<State, number>> = { thinking: .12, speaking: .06 };
export const STATUS: Partial<Record<State, string>> = { loading: 'Avvio in corso', starting: 'Avvio in corso', disconnected: 'Codex non collegato' };

const $ = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector);
const $$ = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)];

export function reveal(s: State) {
  if (!moving()) return;
  const words = $$('#headline .w');
  const pace = s === 'thinking' ? 260 : 60;
  words.forEach((w, i) => w.animate([{ opacity: 0, transform: 'translateY(.4em)', filter: 'blur(8px)' }, { opacity: 1, transform: 'none', filter: 'none' }],
    { duration: 600, delay: i * pace, easing: spring(), fill: 'backwards' }));
  $('#headline .second')?.animate([{ backgroundSize: '0% 36%' }, { backgroundSize: '100% 36%' }],
    { duration: 650, delay: words.length * pace + 80, easing: 'cubic-bezier(.65, 0, .35, 1)', fill: 'backwards' });
  $('.state')?.animate([{ opacity: 0, transform: 'translateY(4px)' }, { opacity: 1, transform: 'none' }], { duration: 300, easing: 'ease-out' });
}

export function stamp() {
  if (!moving()) return;
  $('.stamp')?.animate([
    { opacity: 0, scale: 2.4, offset: 0 }, { opacity: 1, scale: .92, offset: .09 }, { opacity: 1, scale: 1, offset: .14 },
    { opacity: 1, scale: 1, offset: .8 }, { opacity: 0, scale: 1, offset: 1 }], { duration: 2600, delay: 120 });
  $('.figure')?.animate([{ transform: 'none' }, { transform: 'translateY(3px) scaleY(.985)' }, { transform: 'none' }], { duration: 280, delay: 330, easing: 'ease-out' });
  const shock = document.createElement('div');
  shock.className = 'shock';
  $('.halo')?.append(shock);
  shock.animate([{ transform: 'scale(.62)', opacity: .7, borderWidth: '5px' }, { transform: 'scale(1.8)', opacity: 0, borderWidth: '1px' }],
    { duration: 850, delay: 330, easing: 'cubic-bezier(.1,.7,.2,1)', fill: 'backwards' }).finished.then(() => shock.remove());
}

export function intro() {
  if (!moving()) return;
  $('.ugo')?.animate([{ transform: 'translateY(24px)', opacity: 0, filter: 'blur(8px)' }, { transform: 'none', opacity: 1, filter: 'none' }], { duration: 1100, easing: spring() });
  $$('.ring, .track, .dots').forEach((ring, i) => ring.animate([{ transform: 'scale(.7)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 1300, delay: 120 + i * 100, easing: spring(), fill: 'backwards' }));
  cascade([...$$('.state'), ...$$('#headline .w'), ...$$('.controls')], 70, 300);
  $('#headline .second')?.animate([{ backgroundSize: '0% 36%' }, { backgroundSize: '100% 36%' }], { duration: 700, delay: 900, easing: 'cubic-bezier(.65, 0, .35, 1)', fill: 'backwards' });
  cascade([...$$('.brand'), ...$$('.crumb'), ...$$('header .actions > *'), ...$$('.log-head'), ...$$('.messages > :not(.only)'), ...$$('.composer')], 35, 150);
}
