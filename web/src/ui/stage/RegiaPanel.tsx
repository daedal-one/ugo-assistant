import { useLayoutEffect, useRef } from 'react';
import { store, useStore } from '../../core/store';
import { sentences, tokenize } from '../../stage/cues';
import { Icon } from '../Icons';
import './regia.css';

/** The model's text as written, with stage commands lighting up as they fire. */
export function RegiaPanel() {
  const on = useStore(s => s.regiaOn), { raw, fired, said } = useStore(s => s.regia), box = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const el = box.current, now = el?.querySelector<HTMLElement>('.rc.now');
    if (el && now) el.scrollTop = now.offsetTop - el.offsetTop - el.clientHeight / 2;
  }, [fired, on]);

  if (!on) return null;
  let cue = 0, word = 0;
  return (
    <aside className="regia" id="regia" aria-label="Regia">
      <div className="regia-head"><span className="mono">regia · testo del modello</span><button className="icon-btn" aria-label="Chiudi la regia" onClick={() => store.set({ regiaOn: false })}><Icon name="i-x" /></button></div>
      <p className="regia-note">La voce legge le parole. I comandi tra [[ ]] li esegue lo schermo, nel punto esatto in cui compaiono nel testo.</p>
      <div className="regia-text" ref={box}>
        {sentences(raw, true).list.map((s, i) => (
          <p key={i}>
            {tokenize(s).flatMap((t, j) => {
              if ('block' in t) return t.block ? [<span key={j} className="rb" title={t.block.src}>{t.block.lang} · {t.block.title}</span>, ' '] : [];
              if ('cue' in t) { const k = cue++; return [<span key={j} className={k < fired ? (k === fired - 1 ? 'rc fired now' : 'rc fired') : 'rc'}>{t.cue.src}</span>, ' ']; }
              if ('word' in t) return [<span key={j} className={word++ < said ? 'said' : undefined}>{t.word}</span>, ' '];
              return [];
            })}
          </p>
        ))}
      </div>
    </aside>
  );
}
