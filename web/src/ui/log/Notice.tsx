import { useLayoutEffect, useRef } from 'react';
import { moving, spring } from '../motion';
import { session } from '../../core/session';
import { useStore } from '../../core/store';
import { Icon } from '../Icons';
import './log.css';

export function Notice() {
  const notice = useStore(s => s.notice), el = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (notice && moving()) el.current!.animate([{ opacity: 0, transform: 'translateY(12px) scale(.97)' }, { opacity: 1, transform: 'none' }], { duration: 550, easing: spring() });
  }, [notice]);
  return (
    <div className="notice" id="notice" role="alert" ref={el} hidden={!notice}>
      <span>{notice}</span>
      <button className="icon-btn" aria-label="Chiudi avviso" onClick={() => session.notice(null)}><Icon name="i-x" /></button>
    </div>
  );
}
