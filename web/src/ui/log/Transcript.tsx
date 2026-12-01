import { useLayoutEffect, useRef } from 'react';
import { bounce, moving } from '../motion';
import { session } from '../../core/session';
import { useStore } from '../../core/store';
import { readingAt } from '../../core/replay';
import { label, type View } from '../../stage/cues';
import type { Message, Part } from '../../core/transcript';
import { iconOf } from '../stage/Stage';
import { Icon } from '../Icons';
import { CodeBlock } from './CodeBlock';
import { FileChip } from './FileChip';
import { InlineText } from './InlineText';
import { PlayFrom } from './PlayFrom';
import { Replay } from './Replay';
import './log.css';

// Reopens the dossier where Ugo left it. Also lights up for the views it summarizes.
function Chip({ view, also, fresh }: { view: View; also: View[]; fresh: boolean }) {
  const live = useStore(s => s.stage.view === view || also.some(v => v === s.stage.view)), el = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (fresh && moving()) el.current!.animate([{ opacity: 0, scale: .6 }, { opacity: 1, scale: 1 }], { duration: 500, easing: bounce() });
  }, []);
  return <><button type="button" ref={el} className={live ? 'ref live' : 'ref'} onClick={() => session.reopen(view)}><Icon name={iconOf(view.path)} /><span>{label(view)}</span></button>{' '}</>;
}

// History keeps the words in a single text; live, each word arrives on its own.
function Paragraph({ parts, live }: { parts: Part[]; live: boolean }) {
  const runs: (string | Extract<Part, { chip: View }>)[] = [];
  for (const part of parts) {
    if ('chip' in part) runs.push(part);
    else if ('word' in part && typeof runs.at(-1) === 'string') runs[runs.length - 1] += part.word + ' ';
    else if ('word' in part) runs.push(part.word + ' ');
  }
  return runs.map((run, i) => typeof run === 'string' ? <InlineText key={i} text={run} live={live} /> : <Chip key={i} view={run.chip} also={run.also} fresh={live} />);
}

function You({ message }: { message: Extract<Message, { role: 'you' }> }) {
  return (
    <div className="you">
      {message.text}
      {message.files.length > 0 && <span className="files">{message.files.map(f => <FileChip key={f.path} {...f} />)}</span>}
    </div>
  );
}

function Reply({ message, who }: { message: Extract<Message, { role: 'ugo' }>; who: string }) {
  return (
    <div className="ugo-msg">
      <div className="who"><span className="face" /><span className="mono">ugo · {who}</span></div>
      {message.paragraphs.map((parts, i) => 'code' in parts[0] ? <CodeBlock key={i} code={parts[0].code} />
        : <PlayFrom key={i} message={message} index={i}><Paragraph parts={parts} live={message.live} /></PlayFrom>)}
      {message.cut && <span className="cut mono">risposta interrotta</span>}
      <Replay message={message} />
    </div>
  );
}

export function Transcript() {
  const messages = useStore(s => s.messages), older = useStore(s => s.older), state = useStore(s => s.state);
  const replaying = useStore(s => s.replaying);
  const reading = useStore(s => {
    if (!s.replaying || !s.playing) return -1;
    const { id, from } = s.replaying, message = s.messages.find(m => m.id === id);
    return message?.role === 'ugo' ? readingAt(message.paragraphs, from, s.regia.said) : -1;
  });
  const who = useStore(s => s.models.find(m => m.model === s.model)?.displayName.toLowerCase() ?? 'codex');
  const box = useRef<HTMLDivElement>(null), stick = useRef(true), height = useRef(0), first = useRef<string | undefined>(undefined), count = useRef(0);
  const previousReading = useRef(-1);

  // While replaying, follow the voice; otherwise keep the position or stay at the bottom.
  useLayoutEffect(() => {
    const el = box.current!, id = messages[0]?.id;
    const prepended = first.current !== undefined && id !== first.current && messages.some(m => m.id === first.current);
    const last = messages.at(-1), asked = messages.length > count.current && last?.role === 'you';
    const stopped = (last?.role === 'ugo' && last.cut) || (previousReading.current >= 0 && reading < 0);
    if (reading >= 0) {
      stick.current = false;
      const paragraph = el.querySelector<HTMLElement>('.para.reading')!.getBoundingClientRect();
      const viewport = el.getBoundingClientRect(), top = paragraph.top - viewport.top - 28;
      if (top < 0 || paragraph.bottom > viewport.bottom - 28) el.scrollBy({ top, behavior: moving() ? 'smooth' : 'instant' });
    } else if (prepended) el.scrollTop += el.scrollHeight - height.current;
    else if (stopped && !asked) {
      stick.current = false;
      el.scrollTo({ top: el.scrollTop, behavior: 'instant' });
    } else if (!replaying && (stick.current || asked)) el.scrollTop = el.scrollHeight;
    height.current = el.scrollHeight;
    first.current = id;
    count.current = messages.length;
    previousReading.current = reading;
  }, [messages, state, reading, replaying]);

  return (
    <div className={messages.at(-1)?.role === 'ugo' ? 'messages replying' : 'messages'} role="log" aria-label="Messaggi" ref={box}
      onScroll={e => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 90; height.current = el.scrollHeight; }}>
      <button className="older mono" hidden={!older.cursor} disabled={older.loading} onClick={() => void session.loadOlder()}>carica messaggi precedenti</button>
      {messages.map(m => m.role === 'you' ? <You key={m.id} message={m} /> : <Reply key={m.id} message={m} who={who} />)}
      <div className="shimmer only transcribing" />
      <div className="ugo-msg only thinking">
        <div className="who"><span className="face" /><span className="mono">ugo · consulta la pratica</span></div>
        <span className="dotty"><i /><i /><i /></span>
      </div>
    </div>
  );
}
