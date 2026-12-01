import { useLayoutEffect, useRef, useState } from 'react';
import { attach } from '../../core/attachments';
import { session } from '../../core/session';
import { useStore } from '../../core/store';
import { selectedAvatar } from '../../core/avatars';
import { Icon } from '../Icons';
import { Volume } from './Volume';
import './log.css';

export function Composer() {
  const avatar = useStore(s => selectedAvatar(s.avatars));
  const [text, setText] = useState(''), field = useRef<HTMLTextAreaElement>(null), form = useRef<HTMLFormElement>(null), picker = useRef<HTMLInputElement>(null);
  const ready = useStore(s => s.connected && !s.switching && !s.changingMic && !!s.context);
  // Auto-grow up to the max height set in the stylesheet.
  useLayoutEffect(() => {
    const el = field.current!;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [text, avatar?.composer_placeholder]);
  return (
    <form className="composer" ref={form} onSubmit={e => { e.preventDefault(); void session.sendText(text).then(sent => { if (sent) setText(''); }); }}>
      <label className="sr" htmlFor="message">Messaggio a {avatar?.name ?? 'Ugo'}</label>
      <textarea id="message" ref={field} rows={1} placeholder={avatar?.composer_placeholder ?? 'Oppure scriva a Ugo…'} value={text} disabled={!ready}
        onChange={e => setText(e.target.value)}
        onPaste={e => {
          const images = [...e.clipboardData.files].filter(f => f.type.startsWith('image/'));
          if (images.length) { e.preventDefault(); attach(images); }
        }}
        onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); form.current!.requestSubmit(); } }} />
      <Volume />
      <input type="file" multiple hidden ref={picker} onChange={e => { attach([...e.target.files!]); e.target.value = ''; }} />
      <button type="button" className="attach" aria-label="Alleghi un file" title="Allega" onClick={() => picker.current!.click()}><Icon name="i-clip" /></button>
      <button className="send" aria-label="Invia messaggio" disabled={!ready}><Icon name="i-up" /></button>
    </form>
  );
}
