import { useId, useLayoutEffect, useRef, useState } from 'react';
import type { AutoSelection, Engine } from '../../core/api';
import { EngineChip } from '../EngineChip';

/** Engine details follow hover, focus or tap without changing who responds. */
export function EngineOverview({ engines, current, decision, open }: {
  engines: Engine[]; current: string; decision: AutoSelection | null; open: boolean;
}) {
  const id = useId(), popup = useRef<HTMLDivElement>(null);
  const triggers = useRef(new Map<string, HTMLButtonElement>());
  const [shown, setShown] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null), pinned = useRef(false);
  const engine = engines.find(e => e.id === shown);
  const selection = engine?.id === current ? decision : null;
  const cancelHide = () => { if (timer.current !== null) clearTimeout(timer.current); timer.current = null; };
  const hide = () => { cancelHide(); pinned.current = false; setShown(null); };
  const show = (key: string, pin = false) => {
    cancelHide();
    if (shown !== key || pin) pinned.current = pin;
    setShown(key);
  };
  const hideLater = () => {
    cancelHide();
    timer.current = setTimeout(() => {
      const trigger = shown ? triggers.current.get(shown) : undefined;
      if (!pinned.current && !trigger?.matches(':focus-visible')) hide();
    }, 140);
  };

  useLayoutEffect(() => {
    const el = popup.current, trigger = shown && triggers.current.get(shown);
    if (!open) { hide(); return cancelHide; }
    if (!engine || !el || !trigger) return cancelHide;
    const place = () => {
      const r = trigger.getBoundingClientRect(), width = Math.min(280, innerWidth - 24);
      el.style.width = width + 'px';
      el.style.maxHeight = Math.max(80, innerHeight - r.bottom - 20, r.top - 20) + 'px';
      el.style.left = Math.max(12, Math.min(innerWidth - width - 12, r.left + (r.width - width) / 2)) + 'px';
      el.style.top = (r.bottom + el.offsetHeight + 20 <= innerHeight ? r.bottom + 8 : Math.max(12, r.top - el.offsetHeight - 8)) + 'px';
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault(); event.stopPropagation(); hide();
    };
    const outside = (event: PointerEvent) => {
      if (!trigger.contains(event.target as Node) && !el.contains(event.target as Node)) hide();
    };
    const scroll = (event: Event) => { if (!el.contains(event.target as Node)) hide(); };
    el.showPopover(); place();
    document.addEventListener('keydown', escape, true);
    document.addEventListener('pointerdown', outside, true);
    window.addEventListener('resize', place);
    window.addEventListener('scroll', scroll, true);
    return () => {
      cancelHide();
      if (el.isConnected) el.hidePopover();
      document.removeEventListener('keydown', escape, true);
      document.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', scroll, true);
    };
  }, [engine, shown, open, decision]);

  return <>
    <ul className="engine-overview" aria-labelledby="connected-engines-label">
      {engines.map(e => <li key={e.id}>
        <button type="button" className="engine-info" aria-label={`Dettagli di ${e.title}`}
          aria-describedby={shown === e.id ? id : undefined}
          ref={el => { if (el) triggers.current.set(e.id, el); else triggers.current.delete(e.id); }}
          onPointerEnter={event => { if (event.pointerType !== 'touch') show(e.id); }} onPointerLeave={hideLater}
          onFocus={() => show(e.id)} onBlur={() => { pinned.current = false; hideLater(); }}
          onClick={() => { if (shown === e.id && pinned.current) hide(); else show(e.id, true); }}>
          <EngineChip engine={e.id} engineTitle={e.title} />
        </button>
      </li>)}
    </ul>
    {engine && <div className="pop engine-tooltip" id={id} ref={popup} popover="manual" role="tooltip"
      aria-label={`Dettagli di ${engine.title}`} onPointerEnter={cancelHide} onPointerLeave={hideLater}>
      <b>{engine.title}</b>
      <p>{engine.account ?? 'Collegato'}</p>
      {selection && !selection.effort && <p>Ragionamento gestito dal motore.</p>}
      {selection?.usage.state === 'unknown' && <p>Credito non comunicato.</p>}
    </div>}
  </>;
}
