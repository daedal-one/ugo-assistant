import { useRef, useState } from 'react';
import { EngineChip, EngineChips } from '../EngineChip';
import { why, type CommonProject, type ProjectCatalog, type ProjectSource, type ProjectSuggestion } from '../../core/api';

async function mutate(path: string, method: string, body?: object) {
  const response = await fetch(`/api/catalog/groups${path}`, {
    method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined,
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error ?? result.detail ?? 'Non riesco a salvare il gruppo.');
  return result;
}

const signature = (members: string[]) => [...members].sort().join('\n');
const shortPath = (path: string) => path.replace(/^\/Users\/[^/]+/, '~');

type Props = { catalog: ProjectCatalog; query: string; changed: (id?: string) => Promise<void>; busyChanged: (busy: boolean) => void };

export function ProjectGroups({ catalog, query, changed, busyChanged }: Props) {
  const [editing, setEditing] = useState(false), [id, setId] = useState<string | null>(null), [name, setName] = useState('');
  const [members, setMembers] = useState<string[]>([]), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [notice, setNotice] = useState(''), [accepted, setAccepted] = useState<string[]>([]);
  const nameInput = useRef<HTMLInputElement>(null), content = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const sources = new Map<string, ProjectSource>();
  catalog.sources.forEach(p => sources.set(p.key, p));
  const groups = catalog.data.filter(p => p.grouped);
  groups.forEach(p => p.members.forEach(m => { if (!sources.has(m.key)) sources.set(m.key, m); }));
  const suggestions = catalog.suggestions.filter(s => !accepted.includes(signature(s.members)));
  const search = query.trim().toLocaleLowerCase();
  const matches = (p: ProjectSource) => [p.name, p.engineTitle, ...p.roots.map(r => r.path)].some(v => v.toLocaleLowerCase().includes(search));
  const visibleSources = [...sources.values()].filter(matches);
  const visibleSuggestions = suggestions.filter(s => s.name.toLocaleLowerCase().includes(search) || s.members.some(k => sources.has(k) && matches(sources.get(k)!)));
  const visibleGroups = groups.filter(g => g.name.toLocaleLowerCase().includes(search) || g.members.some(matches));

  function edit(project?: CommonProject | ProjectSuggestion) {
    setEditing(true); setId(project && 'id' in project ? project.id : null); setName(project?.name ?? '');
    setMembers(project ? project.members.map(m => typeof m === 'string' ? m : m.key) : []);
    setError(''); setNotice('');
    content.current?.scrollTo?.({ top: 0 });
    requestAnimationFrame(() => nameInput.current?.focus());
  }
  function cancel() {
    setEditing(false); setId(null); setName(''); setMembers([]); setError('');
    requestAnimationFrame(() => heading.current?.focus());
  }
  function toggle(key: string, checked: boolean) {
    if (!editing) { setEditing(true); setName(sources.get(key)?.name ?? ''); setId(null); setNotice(''); }
    setMembers(m => checked ? [...m, key] : m.filter(k => k !== key)); setError('');
  }
  async function run(action: () => Promise<void>) {
    setBusy(true); busyChanged(true); setError(''); setNotice('');
    try { await action(); }
    catch (e) { setError(why(e)); }
    finally { setBusy(false); busyChanged(false); }
  }
  async function reload(id?: string) {
    try { await changed(id); setAccepted([]); }
    catch { throw new Error('Modifiche salvate. Riapra i progetti per aggiornare l’elenco.'); }
  }
  async function save() {
    if (busy || !name.trim() || !members.length) return;
    await run(async () => {
      const saved = await mutate(id ? `/${encodeURIComponent(id)}` : '', id ? 'PUT' : 'POST', { name: name.trim(), members });
      setId(saved.id);
      await reload(saved.id); cancel(); setNotice('Gruppo salvato.');
    });
  }
  async function accept(items: ProjectSuggestion[]) {
    if (busy || !items.length) return;
    await run(async () => {
      const result = await mutate('/suggestions', 'POST', { suggestions: items.map(s => ({ members: s.members })) });
      setAccepted(a => [...a, ...items.map(s => signature(s.members))]);
      await reload();
      setNotice(result.created === 1 ? 'Gruppo creato.' : result.created ? `${result.created} gruppi creati.` : 'I gruppi sono già stati creati.');
      heading.current?.focus();
    });
  }
  async function dissolve() {
    if (!id || busy) return;
    await run(async () => { await mutate(`/${encodeURIComponent(id)}`, 'DELETE'); cancel(); await reload(); setNotice('Gruppo sciolto. I progetti sono di nuovo separati.'); });
  }

  return <section className="project-groups" aria-label="Organizzi i progetti" aria-busy={busy}>
    <aside className="group-sources" aria-label="Progetti da includere">
      <div className="group-sources-heading"><h2>Progetti</h2><p>Selezioni i progetti da raggruppare.</p></div>
      <div className="group-source-list">
        {visibleSources.map(p => <label className="source-choice" key={p.key}>
          <input type="checkbox" disabled={busy} checked={members.includes(p.key)} onChange={e => toggle(p.key, e.target.checked)} />
          <span><span className="source-title"><strong>{p.name}</strong><EngineChip {...p} /></span>
            <span className="source-path" title={p.roots.map(r => r.path).join('\n')}>{p.roots.map(r => shortPath(r.path)).join(' · ') || 'Nessuna cartella'}</span>
            {!p.available && <small>Non disponibile</small>}</span>
        </label>)}
        {!visibleSources.length && <p className="group-empty">{sources.size ? 'Nessun progetto corrisponde alla ricerca.' : 'Nessun progetto disponibile. Riprovi quando un motore è collegato.'}</p>}
      </div>
      <div className="group-selection-count" role="status">{members.length ? `${members.length} progetti selezionati` : `${sources.size} progetti disponibili`}</div>
    </aside>
    <div className="group-workspace">
      <header className="group-heading">
        <div><h2 ref={heading} tabIndex={-1}>{editing ? id ? 'Modifica gruppo' : 'Nuovo gruppo' : 'Organizzi i progetti'}</h2>
          <p>{editing ? 'Scelga un nome e aggiunga o rimuova progetti dall’elenco.' : 'Accetti gli abbinamenti suggeriti o crei un gruppo dai progetti nell’elenco.'}</p></div>
        {!editing && <button className="group-button" disabled={busy} onClick={() => edit()}>Nuovo gruppo</button>}
      </header>
      <div className="group-content" ref={content}>
        {catalog.warnings.length > 0 && <p className="catalog-warning" role="status">{catalog.warnings.join(' ')}</p>}
        {editing ? <form id="project-group-form" onSubmit={e => { e.preventDefault(); void save(); }}>
          <label className="group-name">Nome del gruppo<input ref={nameInput} autoComplete="off" maxLength={120} required value={name} disabled={busy} onChange={e => setName(e.target.value)} /></label>
          <h3>Progetti inclusi <span>{members.length}</span></h3>
          {!members.length && <p className="group-empty">Selezioni almeno un progetto dall’elenco per creare il gruppo.</p>}
          <ul className="included-projects">{members.map(key => {
            const p = sources.get(key);
            return p && <li key={key}><strong>{p.name}</strong><span><EngineChip {...p} />{!p.available ? ' · non disponibile' : ''}</span><small>{p.roots.map(r => shortPath(r.path)).join(' · ')}</small></li>;
          })}</ul>
          <p className="group-help">Le conversazioni restano nei progetti originali.</p>
        </form> : <>
          <section aria-labelledby="suggestions-heading">
            <h3 id="suggestions-heading">Abbinamenti suggeriti <span>{suggestions.length}</span></h3>
            {visibleSuggestions.map(s => <div className="suggestion" key={signature(s.members)}>
              <div className="suggestion-info"><strong>{s.name}</strong><span className="suggestion-meta"><span>{s.reason}</span><EngineChips members={s.members.flatMap(k => sources.get(k) ? [sources.get(k)!] : [])} /></span></div>
              <div className="suggestion-actions">
                <button className="group-button group-button-quiet" disabled={busy} aria-label={`Modifica suggerimento ${s.name}`} onClick={() => edit(s)}>Modifica</button>
                <button className="group-button" disabled={busy} aria-label={`Crea gruppo ${s.name}`} onClick={() => void accept([s])}>Crea gruppo</button>
              </div>
            </div>)}
            {!visibleSuggestions.length && <p className="group-empty">{suggestions.length ? 'Nessun suggerimento corrisponde alla ricerca.' : 'Nessun abbinamento da accettare. Può creare un gruppo scegliendo i progetti nell’elenco.'}</p>}
          </section>
          {groups.length > 0 && <section className="saved-groups" aria-labelledby="saved-groups-heading">
            <h3 id="saved-groups-heading">I suoi gruppi <span>{groups.length}</span></h3>
            {visibleGroups.map(p => <button className="saved-group" key={p.id} disabled={busy} aria-label={`Modifica ${p.name}`} onClick={() => edit(p)}>
              <span><strong>{p.name}</strong><span className="saved-group-meta"><small>{p.members.length} progetti</small><EngineChips members={p.members} /></span></span><span>Modifica</span>
            </button>)}
            {!visibleGroups.length && <p className="group-empty">Nessun gruppo corrisponde alla ricerca.</p>}
          </section>}
        </>}
      </div>
      <footer className="group-footer">
        {error && <p role="alert">{error}</p>}
        {notice && <p role="status">{notice}</p>}
        {editing ? <div className="group-actions">
          {id && <button className="group-button group-button-quiet" disabled={busy} onClick={() => void dissolve()}>Sciogli gruppo</button>}
          <button className="group-button cancel-group" disabled={busy} onClick={cancel}>Annulla</button>
          <button className="group-button save-group" type="submit" form="project-group-form" disabled={busy || !name.trim() || !members.length}>{busy ? 'Salvo…' : 'Salva gruppo'}</button>
        </div> : <div className="group-actions">
          <span className="group-help">{suggestions.length ? `${suggestions.length} gruppi da creare` : 'Tutti i gruppi sono modificabili.'}</span>
          {suggestions.length > 0 && <button className="group-button save-group" disabled={busy} onClick={() => void accept(suggestions)}>{busy ? 'Creo i gruppi…' : 'Accetta tutti i suggerimenti'}</button>}
        </div>}
      </footer>
    </div>
  </section>;
}
