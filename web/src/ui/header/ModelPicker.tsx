import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { Model } from '../../core/api';
import { effortLevels, effortName, lowestEffort } from '../../core/effort';
import { session } from '../../core/session';
import { useStore } from '../../core/store';
import { EngineOverview } from './EngineOverview';
import { Icon } from '../Icons';
import './header.css';

const version = (m: Model) => Number(m.displayName.match(/(\d+(?:\.\d+)?)/)?.[1] ?? 0);
const family = (m: Model) => m.displayName.replace(/\d+(?:\.\d+)?/g, '').trim();
const previous = (m: Model, models: Model[], newest: number) => version(m) > 0 &&
  (Math.floor(version(m)) < newest || models.some(o => family(o) === family(m) && version(o) > version(m)));

function Option({ model, checked }: { model: Model; checked: boolean }) {
  const effort = useStore(s => s.effort);
  const levels = effortLevels(model);
  return <label className="opt">
    <input type="radio" name="model" value={model.model} checked={checked}
      onChange={() => session.configure(model.model, levels.includes(effort) ? effort : lowestEffort(model))} />
    <span><b>{model.displayName}</b></span>
    <Icon name="i-check" className="i tick" />
  </label>;
}

/** Auto is the everyday control. Native engine/model/effort controls are an explicit choice. */
export function ModelPicker() {
  const models = useStore(s => s.models), model = useStore(s => s.model), effort = useStore(s => s.effort);
  const engines = useStore(s => s.engines), engine = useStore(s => s.engine);
  const mode = useStore(s => s.selectionMode), decision = useStore(s => s.autoSelection);
  const context = useStore(s => s.context);
  const available = useStore(s => s.connected && !s.switching && !s.changingMic);
  const current = models.find(m => m.model === model), selected = engines.find(e => e.id === engine);
  const levels = effortLevels(current);
  const at = levels.indexOf(effort), top = levels.length > 0 && at === levels.length - 1;
  const newest = Math.floor(Math.max(0, ...models.map(version)));
  const older = models.filter(m => previous(m, models, newest)), recent = models.filter(m => !older.includes(m));
  const described = models.filter(m => m.description);
  const connected = engines.filter(e => e.available);
  const automatic = mode === 'auto';
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null), pop = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = pop.current!;
    const toggle = (event: Event) => {
      const opening = (event as ToggleEvent).newState === 'open';
      setOpen(opening);
      if (!opening) return;
      const r = button.current!.getBoundingClientRect();
      el.style.top = r.bottom + 10 + 'px';
      if (innerWidth < 520) Object.assign(el.style, { left: '12px', right: '12px', width: 'auto' });
      else Object.assign(el.style, { left: 'auto', right: innerWidth - r.right + 'px', width: '' });
    };
    el.addEventListener('beforetoggle', toggle);
    return () => el.removeEventListener('beforetoggle', toggle);
  }, []);

  return <>
    <button className={automatic ? 'model-btn automatic' : 'model-btn'} id="model-btn" ref={button}
      popoverTarget="model-pop" aria-expanded={open} aria-label="Scelta di chi risponde"
      disabled={!available}>
      <span className="glyph" aria-hidden="true">{automatic ? <Icon name="i-check" /> :
        <svg className="brand"><use href={`#e-${engine}`} /></svg>}</span>
      <span className="model-name">{automatic ? 'Automatico' : current?.displayName ?? selected?.title ?? 'Manuale'}</span>
      <Icon name="i-down" className="i chev" />
    </button>
    <div className="pop models" id="model-pop" popover="auto" ref={pop}>
      <div className="automatic-setting">
        <label className="automatic-toggle">Automatico
          <input type="checkbox" role="switch" checked={automatic} disabled={!available}
            aria-describedby="automatic-help"
            onChange={e => session.selectMode(e.target.checked ? 'auto' : 'manual')} />
        </label>
        <p id="automatic-help">Ugo sceglie in base alla richiesta.</p>
      </div>
      {automatic ? <div className="auto-summary">
        {connected.length > 0 ? <>
          <p className="engine-overview-label" id="connected-engines-label">Motori collegati</p>
          <EngineOverview engines={connected} current={engine} decision={decision} open={open} />
        </> : <p>Nessun motore collegato.</p>}
        {(context?.id || decision) && <p className="auto-current" aria-live="polite">
          Questa chat resta con <b>{selected?.title ?? engine}</b>.
          {decision?.effort && <> {effortName(decision.effort)}.</>}
        </p>}
      </div> : <>
        <div className="pop-head">
          <div className="engines" role="radiogroup" aria-label="Chi risponde">
            {engines.map(e => <label key={e.id} className="engine" title={(e.available ? e.account : e.reason) ?? undefined}>
              <input type="radio" name="engine" checked={e.id === engine} disabled={!available || !e.available}
                onChange={() => void session.chooseEngine(e.id)} />
              <svg className="brand" aria-hidden="true"><use href={`#e-${e.id}`} /></svg>{e.title}
            </label>)}
          </div>
          {selected?.account && <p className="engine-note">{selected.account}</p>}
        </div>
        <div className="pop-body">
          <span className="pop-label model-label">Modello</span>
          <div id="models-now">{recent.map(m => <Option key={m.model} model={m} checked={m.model === model} />)}</div>
          {older.length > 0 && <details>
            <summary>Versioni precedenti · {older.length} <Icon name="i-down" /></summary>
            {older.map(m => <Option key={m.model} model={m} checked={m.model === model} />)}
          </details>}
          {described.length > 0 && <details className="model-descriptions">
            <summary>Descrizioni <Icon name="i-down" /></summary>
            <dl>{described.map(m => <div key={m.model}>
              <dt>{m.displayName}</dt><dd>{m.description}</dd>
            </div>)}</dl>
          </details>}
        </div>
        <div className="pop-end">
          {levels.length > 0 ? <div className="effort">
            <div className="effort-head"><span>Ragionamento</span>
              <b className={top ? 'max' : undefined}>{effortName(effort)}</b>
            </div>
            <div className="meter" role="radiogroup" aria-label="Ragionamento" data-max={String(top)}>
              {levels.map((level, i) => <label key={level} className={i <= at ? 'seg on' : 'seg'}
                title={effortName(level)} style={{ '--i': i * 5 / Math.max(1, levels.length - 1), '--d': i * 45 + 'ms' } as CSSProperties}>
                <input type="radio" name="effort" value={level} aria-label={effortName(level)}
                  checked={level === effort} disabled={!available} onChange={() => session.configure(model, level)} />
              </label>)}
            </div>
            <div className="scale"><span>sbrigativo</span><span>scrupoloso</span></div>
          </div> : <p className="engine-note">Ragionamento non regolabile.</p>}
          <span className="pop-foot">Dal prossimo messaggio</span>
        </div>
      </>}
    </div>
  </>;
}
