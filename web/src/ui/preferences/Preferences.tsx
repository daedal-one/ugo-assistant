import { useLayoutEffect, useRef, useState } from 'react';
import { session } from '../../core/session';
import { store, useStore } from '../../core/store';
import { Icon } from '../Icons';
import { tilde } from '../palette/Palette';
import { AvatarEditor, type Tab } from './AvatarEditor';
import { AvatarList } from './AvatarList';
import { useAvatarDraft } from './useAvatarDraft';
import './preferences.css';

export function Preferences() {
  const open = useStore(s => s.settings), readAloud = useStore(s => s.readAloud), regiaOn = useStore(s => s.regiaOn);
  const account = useStore(s => s.account), cwd = useStore(s => s.context?.cwd ?? '');
  const draft = useAvatarDraft();
  const [general, setGeneral] = useState(true), [tab, setTab] = useState<Tab>('personaggio');
  const dialog = useRef<HTMLDialogElement>(null), nav = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const el = dialog.current!;
    if (open && !el.open) {
      el.showModal();
      // Focus the open entry in the list, not the first scrollable element.
      nav.current?.querySelector<HTMLElement>('[aria-current="page"]')?.focus();
    }
    if (!open && el.open) el.close();
  }, [open]);
  const close = () => {
    if (store.get().trying) session.stopVoice();
    const saved = store.get().avatars;
    if (saved) session.audioPreferences(saved);
    store.set({ settings: false });
  };
  return <dialog className="settings" id="settings" aria-labelledby="settings-title" ref={dialog} {...{ closedby: 'any' }} onClose={close} onClick={e => { if (e.target === e.currentTarget) e.currentTarget.close(); }}>
    <div className="prefs">
      <nav className="prefs-nav" ref={nav} aria-label="Preferenze">
        <h2 id="settings-title">Preferenze</h2>
        <button type="button" className="nav-item" aria-current={general ? 'page' : undefined} onClick={() => setGeneral(true)}>Generale</button>
        <span className="nav-label mono">avatar</span>
        <AvatarList draft={draft} current={general ? null : draft.avatar?.id ?? null} onOpen={() => setGeneral(false)} />
      </nav>
      <div className="prefs-main">
        <button className="icon-btn prefs-close" aria-label="Chiudi preferenze" onClick={() => dialog.current!.close()}><Icon name="i-x" /></button>
        {general ? (
          <section className="prefs-pane">
            <h3>Generale</h3>
            <label className="toggle">Legga le risposte ad alta voce<input type="checkbox" role="switch" checked={readAloud} onChange={e => session.readAloud(e.target.checked)} /></label>
            <label className="toggle">Mostra la regia<input type="checkbox" role="switch" checked={regiaOn} onChange={e => store.set({ regiaOn: e.target.checked })} /></label>
            <p className="about">Ugo trascrive e dà voce alla conversazione. Modello, strumenti e cronologia sono gestiti da Codex.<br />{account}{account && cwd && ' · '}<span id="workspace">{tilde(cwd)}</span></p>
          </section>
        ) : <AvatarEditor draft={draft} tab={tab} setTab={setTab} />}
      </div>
    </div>
  </dialog>;
}
