import { useEffect, useId, useRef } from 'react';
import { assetUrl, type Avatar } from '../../core/avatars';
import { Icon } from '../Icons';
import type { AvatarDraft } from './useAvatarDraft';

const MENU_WIDTH = 168;

function RowMenu({ avatar, draft, onOpen }: { avatar: Avatar; draft: AvatarDraft; onOpen: () => void }) {
  const id = useId(), button = useRef<HTMLButtonElement>(null), pop = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = pop.current!;
    const place = (e: Event) => {
      if ((e as ToggleEvent).newState !== 'open') return;
      const r = button.current!.getBoundingClientRect();
      Object.assign(el.style, { top: r.bottom + 4 + 'px', left: Math.max(8, r.right - MENU_WIDTH) + 'px', width: MENU_WIDTH + 'px' });
    };
    el.addEventListener('beforetoggle', place);
    return () => el.removeEventListener('beforetoggle', place);
  }, []);
  const run = (action: () => void) => { pop.current?.hidePopover(); action(); };
  const last = (draft.draft?.avatars.length ?? 0) <= 1;
  return <>
    <button type="button" className="row-more" ref={button} popoverTarget={id} aria-label={`Altre azioni per ${avatar.name}`} disabled={draft.busy}><Icon name="i-more" /></button>
    <div className="pop row-menu" id={id} popover="auto" ref={pop} role="menu" aria-label={avatar.name}>
      <button type="button" role="menuitem" onClick={() => run(() => { draft.duplicate(avatar.id); onOpen(); })}>Duplica</button>
      <button type="button" role="menuitem" className="danger" disabled={last} title={last ? 'Serve almeno un avatar' : 'Vale quando salva'} onClick={() => run(() => draft.remove(avatar.id))}>Elimina</button>
    </div>
  </>;
}

/** current is null while «Generale» is open. */
export function AvatarList({ draft, current, onOpen }: { draft: AvatarDraft; current: string | null; onOpen: () => void }) {
  const library = draft.draft;
  if (!library) return null;
  return <>
    <ul className="nav-avatars">
      {library.avatars.map(a => (
        <li key={a.id} className="avatar-row">
          <button type="button" className="nav-item avatar-item" aria-current={current === a.id ? 'page' : undefined} onClick={() => { draft.open(a.id); onOpen(); }}>
            <img src={assetUrl(a.appearance.portrait)} alt="" />
            <span className="avatar-text">
              <b>{a.name || 'Senza nome'}</b>
              <small>{library.selected === a.id && 'in uso · '}{a.voice.model === 'omnivoice' ? 'OmniVoice' : 'Qwen3-TTS'}</small>
            </span>
          </button>
          <RowMenu avatar={a} draft={draft} onOpen={onOpen} />
        </li>
      ))}
    </ul>
    <button type="button" className="nav-item new-avatar" aria-label="Nuovo avatar" disabled={draft.busy || library.avatars.length >= 64} onClick={() => { draft.create(); onOpen(); }}>
      <span className="new-mark"><Icon name="i-plus" /></span><span className="new-label">Nuovo avatar</span>
    </button>
  </>;
}
