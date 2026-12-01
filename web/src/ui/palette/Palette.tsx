import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { read, why, type CommonProject, type CommonThread, type ProjectCatalog } from '../../core/api';
import { cascade } from '../motion';
import { session } from '../../core/session';
import { store, useStore } from '../../core/store';
import { Icon } from '../Icons';
import { EngineChip } from '../EngineChip';
import './palette.css';
import { ProjectGroups } from './ProjectGroups';

type Page = { data: CommonThread[]; nextCursor: string | null; warnings: string[] };

export const tilde = (path: string) => path.replace(/^\/Users\/[^/]+/, '~');

function day(seconds: number) {
  const d = new Date(seconds * 1000), today = new Date(), yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return 'oggi';
  if (d.toDateString() === yesterday.toDateString()) return 'ieri';
  return d.toLocaleDateString('it-IT', { day: 'numeric', month: 'long', year: d.getFullYear() === today.getFullYear() ? undefined : 'numeric' });
}
const time = (seconds: number) => new Date(seconds * 1000).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
const folderKey = (projectId: string) => `ugo.projectFolder.${projectId}`;

/** ⌘K palette: projects on the left, tasks on the right, and new tasks in the right folder. */
export function Palette() {
  const open = useStore(s => s.palette), context = useStore(s => s.context);
  const available = useStore(s => s.connected && !s.switching && !s.changingMic);
  const engine = useStore(s => s.engine);
  const mode = useStore(s => s.selectionMode);
  const [catalog, setCatalog] = useState<ProjectCatalog | null>(null);
  const projects = catalog?.data;
  const [managing, setManaging] = useState(false);
  const [organizingBusy, setOrganizingBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const [warning, setWarning] = useState('');
  const [project, setProject] = useState('');
  const [query, setQuery] = useState('');
  const [threads, setThreads] = useState<CommonThread[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const [failed, setFailed] = useState(false);
  const [root, setRoot] = useState('');
  const dialog = useRef<HTMLDialogElement>(null), search = useRef<HTMLInputElement>(null), list = useRef<HTMLDivElement>(null), more = useRef<AbortController | null>(null);
  const chosen = projects?.find(p => p.id === project);
  const members = useMemo(() => chosen?.members.filter(m => m.available && (mode === 'auto' || m.engine === engine)) ?? [], [chosen, mode, engine]);
  const folders = useMemo(() => [...new Set(members.flatMap(m => m.roots.map(r => r.path)))], [members]);
  const candidates = members.filter(m => m.roots.some(r => r.path === root));
  const target = candidates.find(m => m.engine === engine && m.id === context?.projectId) ?? candidates.find(m => m.engine === engine) ?? candidates[0];
  const unavailable = mode === 'manual'
    ? `Questo progetto non ha cartelle disponibili con ${store.get().engines.find(e => e.id === engine)?.title ?? engine}. Scelga Automatico o un altro motore.`
    : 'Nessuna cartella disponibile per questo progetto.';

  function chooseFolder(path: string) {
    setRoot(path);
    if (chosen) {
      try { localStorage.setItem(folderKey(chosen.id), path); } catch { /* Storage may be disabled. */ }
    }
  }
  async function refresh(id?: string) {
    const data = await read<ProjectCatalog>('/api/catalog');
    setCatalog(data); setWarning(data.warnings.join(' '));
    store.set({ commonProjects: data.data });
    setProject(id ?? ''); setRevision(v => v + 1);
  }

  useLayoutEffect(() => {
    const el = dialog.current!;
    if (open && !el.open) { el.showModal(); search.current!.focus(); }
    if (!open && el.open) el.close();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const request = new AbortController();
    setCatalog(null); setThreads([]); setQuery(''); setManaging(false); setStatus('Carico i suoi progetti…');
    read<ProjectCatalog>('/api/catalog', request.signal).then(data => {
      if (request.signal.aborted) return;
      setCatalog(data); setWarning(data.warnings.join(' '));
      store.set({ commonProjects: data.data });
      const current = data.data.find(p => p.members.some(m => m.engine === engine && m.id === context?.projectId));
      setProject(current?.id ?? '');
    }, error => { if (!request.signal.aborted) setStatus(why(error)); });
    return () => { request.abort(); more.current?.abort(); };
  }, [open]);

  useEffect(() => {
    let remembered: string | null = null;
    if (chosen) {
      try { remembered = localStorage.getItem(folderKey(chosen.id)); } catch { /* Use the current folder. */ }
    }
    setRoot(folders.find(path => path === remembered) ?? folders.find(path => path === context?.cwd) ?? folders[0] ?? '');
  }, [chosen?.id, folders, context?.cwd]);
  useLayoutEffect(() => { dialog.current!.querySelector('.rail input:checked')?.closest('label')?.scrollIntoView({ block: 'nearest' }); }, [projects]);

  async function load(signal: AbortSignal, append: boolean) {
    setStatus('Carico gli incarichi…'); setFailed(false);
    const params = new URLSearchParams({ search: query.trim() });
    if (project) params.set('projectId', project);
    if (append && cursor) params.set('cursor', cursor);
    try {
      const page = await read<Page>(`/api/catalog/threads?${params}`, signal);
      if (signal.aborted) return;
      setThreads(t => append ? [...t, ...page.data] : page.data);
      setCursor(page.nextCursor);
      setWarning([...(catalog?.warnings ?? []), ...page.warnings].join(' '));
      setStatus(page.data.length || append ? '' : page.nextCursor ? 'Nessun incarico qui: ne cerchi altri qui sotto.' : 'Nessun incarico trovato.');
    } catch (error) {
      if (signal.aborted) return;
      setStatus(why(error)); setFailed(true);
      if (!append) setCursor(null);
    }
  }

  useEffect(() => {
    if (!open || !projects || managing) return;
    more.current?.abort();
    const request = new AbortController();
    setThreads([]); setCursor(null);
    const timer = setTimeout(() => void load(request.signal, false), query ? 200 : 0);
    return () => { clearTimeout(timer); request.abort(); };
  }, [open, projects, project, query, managing, revision]);

  useLayoutEffect(() => { cascade([...(list.current?.querySelectorAll('li') ?? [])].slice(0, 12), 22); }, [threads.length > 0 && threads[0].id]);

  const loadMore = () => { more.current?.abort(); more.current = new AbortController(); void load(more.current.signal, true); };

  const keys = (e: KeyboardEvent) => {
    if (!['ArrowDown', 'ArrowUp'].includes(e.key)) return;
    e.preventDefault();
    const items = [...list.current!.querySelectorAll<HTMLButtonElement>('button.trow:not(:disabled)')];
    const next = items.indexOf(document.activeElement as HTMLButtonElement) + (e.key === 'ArrowDown' ? 1 : -1);
    if (next < 0) search.current!.focus(); else items[Math.min(next, items.length - 1)]?.focus();
  };

  const groups: { day: string; threads: CommonThread[] }[] = [];
  for (const t of threads) {
    const label = day(t.updatedAt);
    if (groups.at(-1)?.day === label) groups.at(-1)!.threads.push(t); else groups.push({ day: label, threads: [t] });
  }
  const nameOf = (t: CommonThread) => chosen?.name ?? projects?.find(p => p.members.some(m => m.engine === t.engine && m.id === t.projectId))?.name ?? t.cwd.split('/').pop();

  return (
    <dialog className={`palette${managing ? ' palette-organizing' : ''}`} id="palette" ref={dialog} aria-label="Progetti e incarichi" {...{ closedby: 'any' }}
      onClose={() => store.set({ palette: false })} onClick={e => { if (e.target === e.currentTarget) e.currentTarget.close(); }}>
      <div className="pal-search">
        <Icon name="i-search" />
        <input id="pal-q" ref={search} type="search" aria-label={managing ? 'Cerchi un progetto' : 'Cerchi un incarico'} placeholder={managing ? 'Cerchi un progetto…' : 'Cerchi un incarico…'} maxLength={200} autoComplete="off" value={query}
          onChange={e => setQuery(e.target.value)} onKeyDown={e => { if (!managing && e.key === 'ArrowDown') { e.preventDefault(); list.current?.querySelector<HTMLButtonElement>('button.trow:not(:disabled)')?.focus(); } }} />
        <button className="organize" disabled={!available || !catalog || organizingBusy} onClick={() => { setQuery(''); setManaging(m => !m); }}>{managing ? 'Torna agli incarichi' : 'Organizza progetti'}</button>
        <kbd>esc</kbd>
      </div>
      <div className={managing ? 'pal-organizer-body' : 'pal-body'}>
        {managing && catalog ? <ProjectGroups catalog={catalog} query={query} changed={refresh} busyChanged={setOrganizingBusy} /> : <>
        <nav className="rail" aria-label="Progetti">
          <span className="mono">progetti</span>
          {projects && [{ id: '', name: 'Tutti i progetti', roots: [], members: [], grouped: false } as CommonProject, ...projects].map(p => (
            <label key={p.id} className="ritem">
              <input type="radio" name="project" value={p.id} checked={p.id === project} disabled={!available} onChange={() => { setProject(p.id); setManaging(false); }} />
              <span title={p.name}>{p.name}</span>{p.grouped ? <span className="mono" title={`${p.members.length} progetti`}>{p.members.length}<span className="sr"> progetti</span></span> : p.members[0] && <EngineChip {...p.members[0]} compact />}
            </label>
          ))}
        </nav>
        <div className="threads" ref={list} onKeyDown={keys}>
          {warning && <p className="catalog-warning" role="status">{warning}</p>}
          {chosen && !folders.length && <p className="catalog-warning" role="status">{unavailable}</p>}
          {groups.map(g => (
            <div key={g.day}>
              <p className="group mono">{g.day}</p>
              <ul aria-label="Incarichi">
                {g.threads.map(t => {
                  const current = t.engine === engine && t.id === context?.id, active = t.status.type === 'active';
                  return (
                    <li key={`${t.engine}:${t.id}`}>
                      <button className="trow" title={t.cwd} disabled={!available || active} aria-current={current ? 'true' : undefined}
                        onClick={e => current ? store.set({ palette: false }) : void session.select({ threadId: t.id, engine: t.engine }, e.currentTarget.querySelector('strong')!)}>
                        <strong>{t.name}</strong>
                        <span className="meta"><EngineChip engine={t.engine} engineTitle={t.engineTitle} /><span className="thread-detail mono">{nameOf(t)} · {time(t.updatedAt)}</span></span>
                        <span className="side mono">{current ? 'aperto' : active ? 'in corso altrove' : ''}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
          <p className="none" role="status" hidden={!status}>{status}</p>
          {(cursor || failed) && <button className="more mono" onClick={loadMore}>{failed ? 'riprovi' : 'mostra altri incarichi'}</button>}
        </div>
        </>}
      </div>
      <div className="pal-foot" hidden={managing}>
        <div className="new-wrap">
          {chosen && (
            <button className="new-in" title={`Nuovo incarico in ${chosen.name}`} disabled={!available || !target} onClick={e => {
              if (!target) return;
              chooseFolder(root);
              void session.select({ projectId: target.id, cwd: root, engine: target.engine, groupId: chosen.id }, e.currentTarget.querySelector<HTMLElement>('span')!);
            }}>
              <Icon name="i-plus" /><span>Nuovo incarico in <b>{chosen.name}</b></span>
            </button>
          )}
          {chosen && folders.length > 1 && (
            <label className="root"><span className="sr">Cartella per il nuovo incarico</span>
              <select value={root} title={root} onChange={e => chooseFolder(e.target.value)}>{folders.map(path => <option key={path} value={path}>{tilde(path)}</option>)}</select>
              <Icon name="i-down" />
            </label>
          )}
          {chosen && folders.length === 1 && <span className="path mono" title={root}>{tilde(root)}</span>}
        </div>
        <span className="keys mono">↑↓ scegli · ⏎ apri · esc chiudi</span>
      </div>
    </dialog>
  );
}
