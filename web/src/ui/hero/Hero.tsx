import { Fragment, useEffect, useLayoutEffect, useRef } from 'react';
import { bounce, moving, papers, rampTo } from '../motion';
import { AURA, COPY, DOTS, figureOf, reveal, SPIN, stamp, type State } from '../presence';
import { session } from '../../core/session';
import { useStore } from '../../core/store';
import { assetUrl, selectedAvatar, type AvatarState } from '../../core/avatars';
import { Icon } from '../Icons';
import { Stage } from '../stage/Stage';
import { Subtitles } from '../stage/Subtitles';
import './hero.css';

function Figure({ state }: { state: State }) {
  const avatar = useStore(s => s.activeAvatar ?? selectedAvatar(s.avatars));
  const appearance = avatar?.appearance;
  const portrait = appearance?.states[state as AvatarState] ?? appearance?.portrait;
  const orb = useRef<HTMLDivElement>(null), spins = useRef<Animation[]>([]), current = useRef(state);
  const stamps = useStore(s => s.stamps);
  current.current = state;

  useEffect(() => {
    const el = orb.current!, turn = (part: string, rate: number) => {
      const a = el.querySelector(part)!.animate([{ transform: 'rotate(0turn)' }, { transform: 'rotate(1turn)' }], { duration: 1000, iterations: Infinity });
      a.playbackRate = rate;
      if (!moving()) a.pause();
      return a;
    };
    spins.current = [turn('.spinner', .38), turn('.aura', .14), turn('.dots', .03)];
    let level = 0, frame = 0;
    const breathe = () => {
      const s = current.current, target = moving() && (s === 'listening' || s === 'speaking') ? session.level(s) : 0;
      level += (target - level) * .18;
      el.style.setProperty('--level', level.toFixed(3));
      frame = requestAnimationFrame(breathe);
    };
    frame = requestAnimationFrame(breathe);
    return () => { cancelAnimationFrame(frame); spins.current.forEach(a => a.cancel()); };
  }, []);

  // Ease speed changes instead of jumping.
  useEffect(() => {
    const [spinner, aura, dots] = spins.current, f = figureOf(state);
    rampTo(spinner, SPIN[f] ?? .38);
    rampTo(aura, AURA[f] ?? .14);
    rampTo(dots, DOTS[f] ?? .03);
  }, [state]);

  useEffect(() => { if (stamps && appearance?.motion !== false) stamp(); }, [stamps]);

  return (
    <div className="figure" id="orb" ref={orb} data-state={figureOf(state)} data-motion={appearance?.motion ?? true}>
      <div className="halo">
        <div className="aura" /><div className="dots" />
        <div className="ring" /><div className="track" />
        <div className="pulse" /><div className="pulse" />
        <div className="spinner"><div className="arc" /><div className="ball" /></div>
      </div>
      <div className="floor" />
      <img key={portrait} className="ugo" src={portrait ? assetUrl(portrait) : '/ugo-cutout.png'} alt={avatar?.name ?? 'Ugo'}
        style={{ objectPosition: `${appearance?.position_x ?? 50}% ${appearance?.position_y ?? 50}%`, '--avatar-scale': appearance?.scale ?? 1 } as React.CSSProperties}
        onError={e => { if (!e.currentTarget.src.endsWith('/ugo-cutout.png')) e.currentTarget.src = '/ugo-cutout.png'; }} />
      <div className="bubble" aria-hidden="true"><span className="cloud"><b /><b /><b /></span><i /><i /></div>
      <div className="stamp" aria-hidden="true">FATTO</div>
    </div>
  );
}

const Headline = ({ lines }: { lines: string[] }) => (
  <h1 id="headline">
    {lines.map((text, i) => (
      <span key={i} className={i ? 'line second' : 'line'}>
        {i > 0 && ' '}
        {text.split(' ').map((word, j, all) => <Fragment key={j}><span className="w">{word}</span>{j < all.length - 1 ? ' ' : ''}</Fragment>)}
      </span>
    ))}
  </h1>
);

export function Hero() {
  const avatar = useStore(s => s.activeAvatar ?? selectedAvatar(s.avatars));
  const state = useStore(s => s.state), mic = useStore(s => s.mic), context = useStore(s => s.context);
  const available = useStore(s => s.connected && !s.switching && !s.changingMic);
  // «Si fermi» shows only while there is something to stop: thinking or speaking.
  const stoppable = useStore(s => !s.switching && (s.busy || s.playing));
  const first = useRef(true), cap = useRef<HTMLSpanElement>(null);
  const copy = COPY[state];
  const headline = state === 'idle' ? avatar?.welcome ?? copy.h : copy.h;

  useLayoutEffect(() => {
    if (first.current) { first.current = false; return; }
    reveal(state);
  }, [state, headline]);

  const toggle = () => {
    session.toggleMic();
    papers(cap.current!);
    if (moving()) cap.current!.querySelector('svg')!.animate([{ transform: 'rotate(-120deg) scale(.4)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 650, easing: bounce() });
  };

  return (
    <section className="hero" aria-label="Conversazione vocale con Ugo">
      <Stage />
      <Figure state={state} />
      <p className="state mono"><i /><span id="state-label">{copy.label}</span></p>
      <Headline lines={headline} />
      <Subtitles />
      <div className="controls">
        <button className={mic ? 'capsule on' : 'capsule'} id="mic-btn" aria-pressed={mic} disabled={!available || !context} onClick={toggle}>
          <span className="cap" ref={cap}><Icon name={mic ? 'i-mic-off' : 'i-mic'} /></span><span id="mic-label">{mic ? 'Spenga il microfono' : 'Detti a Ugo'}</span>
        </button>
        <button className="ghost" id="interrupt-btn" hidden={!stoppable} onClick={() => session.stop()}><Icon name="i-square" />Si fermi</button>
      </div>
    </section>
  );
}
