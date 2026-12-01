import { store } from '../../core/store';
import { Icon } from '../Icons';
import { SceneRail } from '../stage/SceneRail';
import { useStore } from '../../core/store';
import { Attachments } from './Attachments';
import { Composer } from './Composer';
import { Notice } from './Notice';
import { RequestCard } from './RequestCard';
import { Transcript } from './Transcript';
import './log.css';

export function Log() {
  const count = useStore(s => s.messages.length), requests = useStore(s => s.requests);
  const stage = useStore(s => s.stage), slim = stage.logPin ? stage.logPin === 'closed' : stage.panes.length > 1;
  return (
    <section className="log" aria-label="Trascrizione">
      <div className="log-head">
        <button className="icon-btn log-toggle" aria-label={slim ? "Apri il resoconto" : "Ritira il resoconto"} aria-expanded={!slim} onClick={() => store.stage({ logPin: slim ? 'open' : 'closed' })}><Icon name="i-panel" /></button><h2>Incarico</h2>
        <span className="mono" id="count">{count ? `${count} ${count === 1 ? 'messaggio' : 'messaggi'}` : 'nuovo'}</span>
      </div>
      <SceneRail />
      <Transcript />
      <div className="empty"><span className="face" aria-hidden="true" /><p>Scrivania in ordine.<br />Nessun incarico aperto, per ora.</p></div>
      {requests.map(r => <RequestCard key={r.id} request={r} />)}
      <Notice />
      <Attachments />
      <Composer />
    </section>
  );
}
