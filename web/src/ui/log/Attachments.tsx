import { detach } from '../../core/attachments';
import { useStore } from '../../core/store';
import { Icon } from '../Icons';
import './log.css';

export function Attachments() {
  const list = useStore(s => s.attachments);
  if (!list.length) return null;
  return (
    <ul className="attachments" aria-label="Allegati del prossimo messaggio">
      {list.map(a => (
        <li key={a.id} className="attachment" aria-busy={!a.path}>
          <Icon name={a.kind === 'image' ? 'i-image' : 'i-doc'} />
          <span className="name" title={a.name}>{a.name}</span>
          {!a.path && <span className="mono">carico…</span>}
          <button type="button" aria-label={`Tolga ${a.name}`} onClick={() => detach(a.id)}><Icon name="i-x" /></button>
        </li>
      ))}
    </ul>
  );
}
