import { useId, useLayoutEffect, useRef, useState } from 'react';
import type { VoiceModel, VoiceSettings } from '../../core/api';
import { useStore } from '../../core/store';
import { Icon } from '../Icons';

type ModelId = VoiceSettings['model'];
const MODES: [ModelId, string, string][] = [['omnivoice', 'OmniVoice', 'frasi complete'], ['qwen-1.7b', 'Qwen3-TTS', 'audio in streaming']];
const downloadSize = (bytes: number | null) => bytes === null ? 'Non disponibile' : bytes >= 1e9
  ? `${(bytes / 1e9).toLocaleString('it-IT', { maximumFractionDigits: 2 })} GB`
  : `${(bytes / 1e6).toLocaleString('it-IT', { maximumFractionDigits: 1 })} MB`;

/** Each model describes itself on hover without changing the selection. */
export function VoiceModels({ models, value, onChange }: { models: VoiceModel[]; value: ModelId; onChange: (id: ModelId) => void }) {
  const id = useId(), preferencesOpen = useStore(s => s.settings);
  const [shown, setShown] = useState<ModelId | null>(null);
  const popup = useRef<HTMLDivElement>(null), triggers = useRef(new Map<ModelId, HTMLDivElement>());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null), pinned = useRef(false);
  const model = models.find(m => m.id === shown);
  const name = MODES.find(([key]) => key === shown)?.[1];
  const cancelHide = () => { if (timer.current !== null) clearTimeout(timer.current); timer.current = null; };
  const hide = () => { cancelHide(); pinned.current = false; setShown(null); };
  const show = (key: ModelId, pin = false) => {
    if (!models.some(m => m.id === key)) return;
    cancelHide();
    if (shown !== key || pin) pinned.current = pin;
    setShown(key);
  };
  const hideLater = () => {
    cancelHide();
    timer.current = setTimeout(() => {
      const focused = document.activeElement;
      const keyboardFocus = shown && focused?.matches(':focus-visible') && triggers.current.get(shown)?.contains(focused);
      if (!pinned.current && !keyboardFocus) hide();
    }, 140);
  };

  useLayoutEffect(() => {
    const el = popup.current, trigger = shown && triggers.current.get(shown);
    if (!preferencesOpen) { hide(); return cancelHide; }
    if (!model || !el || !trigger) return cancelHide;
    const place = () => {
      const r = trigger.getBoundingClientRect(), width = Math.min(360, window.innerWidth - 24);
      const below = window.innerHeight - r.bottom - 20, above = r.top - 20;
      el.style.width = width + 'px';
      el.style.maxHeight = Math.max(80, below, above) + 'px';
      const lower = below >= el.offsetHeight || below >= above;
      el.style.left = Math.max(12, Math.min(window.innerWidth - width - 12, r.left + (r.width - width) / 2)) + 'px';
      el.style.top = (lower ? r.bottom + 8 : Math.max(12, r.top - el.offsetHeight - 8)) + 'px';
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault(); event.stopPropagation(); hide();
    };
    const outside = (event: PointerEvent) => {
      if (!trigger.contains(event.target as Node) && !el.contains(event.target as Node)) hide();
    };
    const scroll = (event: Event) => { if (!el.contains(event.target as Node)) hide(); };
    el.showPopover(); place();
    document.addEventListener('keydown', escape, true);
    document.addEventListener('pointerdown', outside, true);
    window.addEventListener('resize', place);
    window.addEventListener('scroll', scroll, true);
    return () => {
      cancelHide();
      if (el.isConnected) el.hidePopover();
      document.removeEventListener('keydown', escape, true);
      document.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', scroll, true);
    };
  }, [model, shown, preferencesOpen]);

  return <>
    <div className="modes" role="radiogroup" aria-label="Modello vocale">
      {MODES.map(([key, label, note]) => <div className="voice-model-choice" key={key}
        ref={el => { if (el) triggers.current.set(key, el); else triggers.current.delete(key); }}
        onPointerEnter={event => { if (event.pointerType !== 'touch') show(key); }} onPointerLeave={hideLater}
        onFocus={() => show(key)} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) { pinned.current = false; hideLater(); } }}>
        <label>
          <input type="radio" name={id} value={key} checked={value === key} aria-describedby={shown === key && model ? id : undefined} onChange={() => onChange(key)} />
          <b>{label}</b><small>{note}</small>
        </label>
        {models.some(m => m.id === key) && <button type="button" className="voice-model-info" aria-label={`Dettagli di ${label}`} aria-controls={shown === key ? id : undefined} aria-expanded={shown === key}
          onClick={() => { if (shown === key && pinned.current) hide(); else show(key, true); }}><Icon name="i-info" /></button>}
      </div>)}
    </div>
    {model && <div className="pop voice-model-popup" id={id} role="tooltip" aria-label={`Dettagli di ${name}`} popover="manual" ref={popup}
      onPointerEnter={cancelHide} onPointerLeave={hideLater}>
      <b className="voice-model-title">{name}</b>
      <dl className="voice-model-details">
        <div><dt>Parametri</dt><dd>{model.parameters}</dd></div>
        <div><dt>Formato</dt><dd>{model.format}</dd></div>
        <div><dt>Quantizzazione</dt><dd>{model.quantization}</dd></div>
        <div><dt>Scaricati</dt><dd>{downloadSize(model.downloadedBytes)}</dd></div>
      </dl>
      <p className="field-help">Dimensione locale, inclusi codec e tokenizer.</p>
    </div>}
  </>;
}
