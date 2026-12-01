import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { AgentRequest } from '../../core/api';
import { moving, spring } from '../motion';
import { session } from '../../core/session';
import { useStore } from '../../core/store';
import { useProject } from '../header/Header';
import './log.css';

function Card({ title, children }: { title: string; children: ReactNode }) {
  const el = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (moving()) el.current!.animate([{ opacity: 0, transform: 'translateY(12px) scale(.97)' }, { opacity: 1, transform: 'none' }], { duration: 550, easing: spring() });
  }, []);
  return <div className="request" ref={el}><span className="head mono"><span className="face" />ugo · {title}</span>{children}</div>;
}

// A permission request: the command, files or permissions, shown exactly as the engine asks.
function Approval({ request }: { request: AgentRequest }) {
  const project = useProject();
  const details = [request.command, request.details].filter(Boolean).join('\n\n');
  return (
    <Card title="richiesta di permesso">
      <p>Dottore, procedo?</p>
      <small>{request.reason ?? <>Per andare avanti in <b>{project}</b> serve il suo ok.</>}</small>
      {details && <code>{details}</code>}
      <div className="req-actions">
        <button className="btn" onClick={() => session.answer(request.id, { decision: 'decline' })}>No, annulli</button>
        <button className="btn dark" disabled={!details} onClick={() => session.answer(request.id, { decision: 'accept' })}>Sì, proceda</button>
      </div>
    </Card>
  );
}

function Questions({ request }: { request: AgentRequest }) {
  const engine = useStore(s => s.engines.find(e => e.id === s.engine)?.title ?? 'Ugo');
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const set = (id: string, value: string) => setAnswers(a => ({ ...a, [id]: value }));
  return (
    <Card title={`domanda da ${engine.toLowerCase()}`}>
      {request.questions!.map(q => (
        <div key={q.id}>
          <p>{q.question}</p>
          {q.options?.length ? <div className="req-options">{q.options.map(o => <button key={o.label} className="btn" aria-pressed={answers[q.id] === o.label} onClick={() => set(q.id, o.label)}>{o.label}</button>)}</div> : null}
          <input className="answer" aria-label={q.question} value={answers[q.id] ?? ''} onChange={e => set(q.id, e.target.value)} />
        </div>
      ))}
      <div className="req-actions">
        <button className="btn dark" onClick={() => session.answer(request.id, { answers: Object.fromEntries(request.questions!.map(q => [q.id, answers[q.id] ?? ''])) })}>Invii la risposta</button>
      </div>
    </Card>
  );
}

export const RequestCard = ({ request }: { request: AgentRequest }) =>
  request.kind === 'questions' ? <Questions request={request} /> : <Approval request={request} />;
