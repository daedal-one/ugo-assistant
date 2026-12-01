import { NEW_THREAD } from '../../core/api';
import { papers } from '../motion';
import { STATUS } from '../presence';
import { session } from '../../core/session';
import { store, useStore } from '../../core/store';
import { Icon } from '../Icons';
import { ModelPicker } from './ModelPicker';
import './header.css';

// Project name once the palette has loaded it; until then, the folder.
export function useProject() {
  const context = useStore(s => s.context), projects = useStore(s => s.projects);
  const common = useStore(s => s.commonProjects), engine = useStore(s => s.engine);
  return common.find(p => p.members.some(m => m.engine === engine && m.id === context?.projectId))?.name
    ?? projects.find(p => p.id === context?.projectId)?.name ?? context?.cwd.split('/').pop() ?? '';
}

export function Header() {
  const context = useStore(s => s.context), state = useStore(s => s.state), project = useProject();
  const available = useStore(s => s.connected && !s.switching && !s.changingMic);
  const title = !context ? 'Scelga un incarico' : context.name === NEW_THREAD ? 'Nuovo incarico' : context.name;
  return (
    <header>
      <div className="left">
        <a className="brand" href="/" aria-label="UGO, home"><span className="face" aria-hidden="true" /><span className="word">UGO</span></a>
        <span className="slash" aria-hidden="true" />
        <button className="crumb" aria-label="Cambia progetto o incarico" title={context?.cwd} disabled={!available} onClick={() => store.set({ palette: true })}>
          {project && <><span className="proj">{project}</span><span className="sep">/</span></>}
          <span className="title">{title}</span>
          <Icon name="i-updown" /><kbd>⌘K</kbd>
        </button>
      </div>
      <div className="actions">
        <ModelPicker />
        <span className="status" id="status" title={STATUS[state] ?? 'Codex collegato'} />
        <button className="icon-btn" aria-label="Regolamento" onClick={() => store.set({ settings: true })}><Icon name="i-sliders" /></button>
        <button className="icon-btn" aria-label="Nuovo incarico" disabled={!available} onClick={e => { papers(e.currentTarget); void session.select(); }}><Icon name="i-pen" /></button>
      </div>
    </header>
  );
}
