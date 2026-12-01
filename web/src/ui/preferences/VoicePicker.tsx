import { useEffect, useId, useRef, useState } from 'react';
import { cascade } from '../motion';
import { Icon } from '../Icons';

type Choice = { id: string; name: string };

export function VoicePicker({ label, choices, value, disabled, onChange }: { label: string; choices: Choice[]; value: string; disabled: boolean; onChange: (id: string) => void }) {
  const id = useId(), button = useRef<HTMLButtonElement>(null), pop = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const current = choices.find(c => c.id === value);

  useEffect(() => {
    const el = pop.current!;
    const toggle = (e: Event) => {
      const opening = (e as ToggleEvent).newState === 'open';
      setOpen(opening);
      if (!opening) return;
      const r = button.current!.getBoundingClientRect();
      Object.assign(el.style, { left: r.left + 'px', top: r.bottom + 6 + 'px', width: r.width + 'px' });
      cascade([...el.querySelectorAll('.opt')], 30, 40);
    };
    const shown = (e: Event) => { if ((e as ToggleEvent).newState === 'open') el.querySelector<HTMLInputElement>('input:checked')?.focus(); };
    el.addEventListener('beforetoggle', toggle);
    el.addEventListener('toggle', shown);
    return () => { el.removeEventListener('beforetoggle', toggle); el.removeEventListener('toggle', shown); };
  }, []);

  return (
    <div className="field">
      <span id={id + 'label'}>{label}</span>
      <button type="button" className="choice" ref={button} popoverTarget={id} aria-expanded={open} aria-labelledby={id + 'label ' + id + 'value'} disabled={disabled}>
        <span id={id + 'value'}>{current?.name ?? '—'}</span>
        <Icon name="i-down" />
      </button>
      <div className="pop voices" id={id} popover="auto" ref={pop} role="radiogroup" aria-label={label}>
        {choices.map(c => (
          <label key={c.id} className="opt plain" onClick={() => { if (pop.current?.matches(':popover-open')) pop.current.hidePopover(); }}>
            <input type="radio" name={id} value={c.id} checked={c.id === value} onChange={() => onChange(c.id)} />
            <b>{c.name}</b>
            <Icon name="i-check" className="i tick" />
          </label>
        ))}
      </div>
    </div>
  );
}
