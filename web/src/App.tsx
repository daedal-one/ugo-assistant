import { useEffect, useLayoutEffect } from 'react';
import { intro } from './ui/presence';
import { session } from './core/session';
import { store, useStore } from './core/store';
import { DropZone } from './ui/drop/DropZone';
import { Header } from './ui/header/Header';
import { Hero } from './ui/hero/Hero';
import { Icons } from './ui/Icons';
import { Log } from './ui/log/Log';
import { Palette } from './ui/palette/Palette';
import { Preferences } from './ui/preferences/Preferences';
import { RegiaPanel } from './ui/stage/RegiaPanel';

let introduced = false;

export function App() {
  const stage = useStore(s => s.stage);
  const state = useStore(s => s.state), playing = useStore(s => s.playing);
  const empty = useStore(s => s.messages.length === 0 && s.state !== 'transcribing' && s.state !== 'thinking');

  // Stylesheets key off these body classes, as in the mock.
  useLayoutEffect(() => { document.body.dataset.state = state; }, [state]);
  useLayoutEffect(() => { document.body.classList.toggle('playing', playing); }, [playing]);
  useLayoutEffect(() => { document.body.classList.toggle('is-empty', empty); }, [empty]);

  useLayoutEffect(() => { document.body.classList.toggle('multi', stage.panes.length > 1); document.body.classList.toggle('slimlog', stage.logPin ? stage.logPin === 'closed' : stage.panes.length > 1); }, [stage.panes.length, stage.logPin]);

  useEffect(() => {
    if (!introduced) { introduced = true; intro(); }
    const keys = (e: KeyboardEvent) => {
      const s = store.get();
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (s.connected && !s.switching) store.set({ palette: true });
      }
      if (e.key === 'Escape' && s.stage.on && !document.querySelector('dialog[open]')) session.director.dismiss();
    };
    document.addEventListener('keydown', keys);
    return () => document.removeEventListener('keydown', keys);
  }, []);

  return (
    <>
      <Icons />
      <div className="app">
        <Header />
        <main>
          <Hero />
          <Log />
        </main>
      </div>
      <Palette />
      <Preferences />
      <RegiaPanel />
      <DropZone />
    </>
  );
}
