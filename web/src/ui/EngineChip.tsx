import './engine-chip.css';

type EngineLabel = { engine: string; engineTitle: string };

export function EngineChip({ engine, engineTitle, compact = false }: EngineLabel & { compact?: boolean }) {
  const hasIcon = ['codex', 'claude', 'copilot'].includes(engine);
  const iconOnly = compact && hasIcon;
  return <span className={`engine-chip${iconOnly ? ' engine-chip-icon' : ''}`} data-engine={engine} title={iconOnly ? engineTitle : undefined}>
    {hasIcon && <svg aria-hidden="true"><use href={`#e-${engine}`} /></svg>}
    <span className={iconOnly ? 'sr' : undefined}>{engineTitle}</span>
  </span>;
}

export function EngineChips({ members }: { members: EngineLabel[] }) {
  const engines = [...new Map(members.map(m => [m.engine, m])).values()];
  return <span className="engine-chips">{engines.map(m => <EngineChip key={m.engine} {...m} />)}</span>;
}
