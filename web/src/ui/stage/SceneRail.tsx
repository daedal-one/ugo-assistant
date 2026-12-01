import { createPortal } from 'react-dom';
import { useState } from 'react';
import { useStore } from '../../core/store';
import { session } from '../../core/session';
import { label, type View } from '../../stage/cues';
import { iconOf } from './Stage';
import { Icon } from '../Icons';

export function SceneRail() {
  const messages = useStore(s => s.messages), stage = useStore(s => s.stage);
  const [tip, setTip] = useState<{ text: string; left: number; top: number } | null>(null);
  const views = new Map<string, View>();
  const last = messages.findLast(m => m.role === 'ugo');
  if (last?.role === 'ugo') for (const p of last.paragraphs) for (const part of p) if ('chip' in part) for (const view of [...part.also, part.chip]) views.set(view.path, view);
  return <>
    <nav className="lograil" aria-label="In scena"><ul className="rail-list">{[...views].map(([path, view]) => {
      const pane = stage.panes.find(p => p.file.path === path), now = pane?.name === stage.active;
      const show = (button: HTMLButtonElement) => { const r = button.getBoundingClientRect(); setTip({ text: label({ ...view, focus: pane ? pane.where : view.focus }), left: r.left - 12, top: r.top + r.height / 2 }); };
      return <li key={path}><button className={`rail-icon ${pane ? now ? 'now' : 'shown' : 'gone'}`} aria-label={label(view)} onClick={() => pane ? session.director.promote(pane.name) : session.reopen(view)} onPointerEnter={e => show(e.currentTarget)} onPointerLeave={() => setTip(null)} onFocus={e => show(e.currentTarget)} onBlur={() => setTip(null)}><Icon name={iconOf(path)} /></button></li>;
    })}</ul></nav>
    {tip && createPortal(<span className="rail-tip on mono" aria-hidden="true" style={{ left: tip.left, top: tip.top, transform: 'translate(-100%,-50%)' }}>{tip.text}</span>, document.body)}
  </>;
}
