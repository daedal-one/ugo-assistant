import type { MouseEvent, ReactNode } from 'react';
import { readingAt } from '../../core/replay';
import { session } from '../../core/session';
import { useStore } from '../../core/store';
import type { Message } from '../../core/transcript';
import './log.css';

// Only a plain click on the text: not on a reference or link, and not while selecting.
const plain = (e: MouseEvent) => !getSelection()?.toString() && !(e.target as Element).closest('a, button');

export function PlayFrom({ message, index, children }: { message: Extract<Message, { role: 'ugo' }>; index: number; children: ReactNode }) {
  const reading = useStore(s => s.replaying?.id === message.id && s.playing && readingAt(message.paragraphs, s.replaying.from, s.regia.said) === index);
  const free = useStore(s => s.connected && (!s.playing || s.replaying !== null));   // not during a Codex turn
  const playable = free && message.ended && message.paragraphs[index].some(part => 'word' in part);
  const toggle = () => reading ? session.stop() : void session.replay(message, index);
  const action = reading ? 'Ferma la lettura' : 'Riascolta da qui';
  return (
    <p className={['para', playable && 'playable', reading && 'reading'].filter(Boolean).join(' ')} aria-current={reading ? 'true' : undefined} onClick={playable ? e => { if (plain(e)) toggle(); } : undefined}>
      {playable && <button type="button" className="from" aria-label={action} title={action} onClick={toggle} />}
      {children}
    </p>
  );
}
