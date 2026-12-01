import { session } from '../../core/session';
import { useStore } from '../../core/store';
import type { FileRef } from '../../core/api';
import { kindOf } from '../../stage/viewers';
import { Icon } from '../Icons';
import './log.css';

export function FileChip({ path, name }: FileRef) {
  const live = useStore(s => s.stage.on && s.stage.panes.some(p => p.file.path === path));
  return (
    <button type="button" className={live ? 'ref live' : 'ref'} title={path}
      onClick={() => session.reopen({ path, focus: null, marks: [], notes: [], words: [] })}>
      <Icon name={kindOf(path) === 'image' ? 'i-image' : 'i-doc'} /><span>{name}</span>
    </button>
  );
}
