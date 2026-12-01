import { session } from '../../core/session';
import { useStore } from '../../core/store';
import type { Message } from '../../core/transcript';
import './log.css';

/** Replays a finished reply with its gestures on the dossier; while replaying, stops it.
    Hidden for replies without words and while a turn is running. */
export function Replay({ message }: { message: Extract<Message, { role: 'ugo' }> }) {
  const reading = useStore(s => s.replaying?.id === message.id && s.playing);
  const free = useStore(s => !s.playing), connected = useStore(s => s.connected);
  if (!message.ended || !message.paragraphs.some(p => p.some(part => 'word' in part))) return null;
  if (reading) return <button type="button" className="cut live replay mono" title="Fermi la lettura" onClick={() => session.stop()}>in lettura</button>;
  if (!free) return null;
  return <button type="button" className="cut replay mono" disabled={!connected} onClick={() => void session.replay(message)}>riascolta</button>;
}
