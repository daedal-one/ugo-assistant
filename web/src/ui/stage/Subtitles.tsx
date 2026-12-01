import { useLayoutEffect, useRef } from 'react';
import { moving } from '../motion';
import { useStore } from '../../core/store';
import './stage.css';

// The ice highlight follows the words tied to what is on screen.
export function Subtitles() {
  const sub = useStore(s => s.sub), el = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => {
    if (moving() && sub.words.length) el.current!.animate([{ opacity: 0, filter: 'blur(4px)' }, { opacity: 1, filter: 'none' }], { duration: 260, easing: 'ease-out' });
  }, [sub.id]);
  return (
    <p className="sub" id="sub" aria-hidden="true" ref={el}>
      {sub.words.flatMap((w, i) => {
        const next = sub.words[i + 1];
        // words tied to one mark stay a single highlighter stroke
        const joined = w.cued && next?.cued && !next.starts && !/[,.:;!?]$/.test(w.text);
        const className = [w.cued && 'cued', i < sub.said && 'said'].filter(Boolean).join(' ') || undefined;
        return [<span key={i} className={className}>{w.text + (joined ? ' ' : '')}</span>, joined || !next ? '' : ' '];
      })}
    </p>
  );
}
