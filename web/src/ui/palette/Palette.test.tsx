// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { store } from '../../core/store';
import type { CommonProject, ProjectCatalog, ProjectSource } from '../../core/api';
import { session } from '../../core/session';
import { Palette } from './Palette';
vi.mock('../../core/session', () => ({ session: { select: vi.fn() } }));
vi.mock('../motion', () => ({ cascade: vi.fn() }));
const c: ProjectSource = { id: 'native-codex', key: 'codex:native-codex', name: 'UgoProxy', roots: [{ path: '/repo/ugo' }, { path: '/repo/lib' }], engine: 'codex', engineTitle: 'Codex', available: true };
const a: ProjectSource = { id: '/repo/ugo', key: 'claude:/repo/ugo', name: 'ugo-proxy', roots: [{ path: '/repo/ugo' }], engine: 'claude', engineTitle: 'Claude', available: true };
const group: CommonProject = { id: 'group-1', name: 'UgoProxy', roots: c.roots, members: [c, a], grouped: true };
let catalog: ProjectCatalog;
let requests: { url: string; init?: RequestInit }[];
beforeEach(() => {
  store.reset(); vi.clearAllMocks();
  const saved = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (key: string) => saved.get(key) ?? null, setItem: (key: string, value: string) => saved.set(key, value) });
  store.set({ connected: true, palette: true, engine: 'codex', context: { id: 'same', name: 'Current', cwd: '/repo/ugo', projectId: c.id } });
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };
  Element.prototype.scrollIntoView = vi.fn();
  catalog = { data: [group], sources: [c, a], suggestions: [], warnings: [] };
  requests = [];
  vi.stubGlobal('fetch', vi.fn(async (input: string, init?: RequestInit) => {
    requests.push({ url: input, init });
    const data = input.startsWith('/api/catalog/threads') ? { data: [
      { id: 'same', name: 'Current', cwd: '/repo/ugo', projectId: c.id, engine: 'codex', engineTitle: 'Codex', updatedAt: 2, status: { type: 'idle' } },
      { id: 'same', name: 'Other engine', cwd: '/repo/ugo', projectId: a.id, engine: 'claude', engineTitle: 'Claude', updatedAt: 1, status: { type: 'idle' } },
    ], nextCursor: null, warnings: [] } : init?.method ? { id: 'saved' } : catalog;
    if (input.endsWith('/groups/suggestions') && init?.method === 'POST') {
      const batch = JSON.parse(init.body as string).suggestions as { members: string[] }[];
      catalog = { ...catalog, suggestions: catalog.suggestions.filter(s => !batch.some(b => b.members.length === s.members.length && b.members.every(k => s.members.includes(k)))) };
      return { ok: true, json: async () => ({ created: batch.length }) };
    }
    return { ok: true, json: async () => data };
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
it('resumes colliding native thread ids with the correct engine', async () => {
  render(<Palette />); await screen.findByText('Other engine');
  expect(screen.getAllByRole('radio', { name: /UgoProxy/ })).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: /Other engine/ }));
  expect(session.select).toHaveBeenCalledWith({ threadId: 'same', engine: 'claude' }, expect.anything());
  expect(requests.some(r => r.url.includes('projectId=group-1'))).toBe(true);
});
it('offers each distinct folder once without an engine selector', async () => {
  render(<Palette />); await screen.findByText('Other engine');
  const picker = screen.getByRole('combobox', { name: 'Cartella per il nuovo incarico' });
  expect(screen.getAllByRole('option').map(o => o.textContent)).toEqual(['/repo/ugo', '/repo/lib']);
  fireEvent.change(picker, { target: { value: '/repo/lib' } });
  fireEvent.click(screen.getByRole('button', { name: 'Nuovo incarico in UgoProxy' }));
  expect(session.select).toHaveBeenCalledWith({ projectId: c.id, cwd: '/repo/lib', engine: 'codex', groupId: 'group-1' }, expect.anything());
  expect(store.get().selectionMode).toBe('auto');
});
it('creates directly when multiple engines share one folder', async () => {
  catalog.data = [{ ...group, members: [{ ...c, roots: a.roots }, a] }];
  render(<Palette />); await screen.findByText('Other engine');
  expect(screen.queryByRole('combobox')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Nuovo incarico in UgoProxy' }));
  expect(session.select).toHaveBeenCalledWith({ projectId: c.id, cwd: '/repo/ugo', engine: 'codex', groupId: 'group-1' }, expect.anything());
});
it('remembers folders separately for each project across closing and remounting the picker', async () => {
  catalog.data.push({ ...group, id: 'group-2', name: 'Research' });
  render(<Palette />); await screen.findByText('Other engine');
  fireEvent.change(screen.getByRole('combobox'), { target: { value: '/repo/lib' } });
  fireEvent.click(screen.getByRole('radio', { name: /Research/ }));
  expect(screen.getByRole('combobox')).toHaveProperty('value', '/repo/ugo');
  fireEvent.change(screen.getByRole('combobox'), { target: { value: '/repo/ugo' } });
  fireEvent.click(screen.getByRole('radio', { name: /UgoProxy/ }));
  expect(screen.getByRole('combobox')).toHaveProperty('value', '/repo/lib');
  await act(async () => { store.set({ palette: false }); });
  await act(async () => { store.set({ palette: true }); });
  await screen.findByText('Other engine');
  expect(screen.getByRole('combobox')).toHaveProperty('value', '/repo/lib');
  cleanup();
  render(<Palette />); await screen.findByText('Other engine');
  expect(screen.getByRole('combobox')).toHaveProperty('value', '/repo/lib');
});
it('replaces a stale saved folder with a valid project folder', async () => {
  localStorage.setItem('ugo.projectFolder.group-1', '/removed');
  store.set({ context: { id: 'same', name: 'Current', cwd: '/elsewhere', projectId: c.id } });
  render(<Palette />); await screen.findByText('Other engine');
  expect(screen.getByRole('combobox')).toHaveProperty('value', '/repo/ugo');
  fireEvent.click(screen.getByRole('button', { name: 'Nuovo incarico in UgoProxy' }));
  expect(localStorage.getItem('ugo.projectFolder.group-1')).toBe('/repo/ugo');
});
it('keeps the manually chosen engine and only offers folders it can use', async () => {
  store.set({ engine: 'claude', selectionMode: 'manual', model: 'chosen-model' });
  localStorage.setItem('ugo.projectFolder.group-1', '/repo/lib');
  render(<Palette />); await screen.findByText('Other engine');
  fireEvent.click(screen.getByRole('radio', { name: /UgoProxy/ }));
  expect(screen.queryByRole('combobox')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Nuovo incarico in UgoProxy' }));
  expect(session.select).toHaveBeenCalledWith({ projectId: a.id, cwd: '/repo/ugo', engine: 'claude', groupId: 'group-1' }, expect.anything());
  expect(store.get().selectionMode).toBe('manual');
  expect(store.get().model).toBe('chosen-model');
});
it('does not silently replace a manual engine that is absent from the project', async () => {
  store.set({ engine: 'copilot', selectionMode: 'manual' });
  render(<Palette />); await screen.findByText('Other engine');
  fireEvent.click(screen.getByRole('radio', { name: /UgoProxy/ }));
  expect(screen.getByRole('button', { name: 'Nuovo incarico in UgoProxy' })).toHaveProperty('disabled', true);
  expect(screen.getByText(/Scelga Automatico o un altro motore/)).toBeTruthy();
  expect(session.select).not.toHaveBeenCalled();
});
it('lets Automatico start in an available member when the previous engine is absent', async () => {
  store.set({ engine: 'copilot' });
  render(<Palette />); await screen.findByText('Other engine');
  fireEvent.click(screen.getByRole('radio', { name: /UgoProxy/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Nuovo incarico in UgoProxy' }));
  expect(session.select).toHaveBeenCalledWith({ projectId: c.id, cwd: '/repo/ugo', engine: 'codex', groupId: 'group-1' }, expect.anything());
  expect(store.get().selectionMode).toBe('auto');
});
it('only suggests until the user explicitly saves an editable grouping', async () => {
  catalog = { ...catalog, data: [{ ...group, id: c.key, members: [c], grouped: false }, { ...group, id: a.key, name: a.name, members: [a], grouped: false }], suggestions: [{ name: 'UgoProxy', members: [c.key, a.key], reason: 'Cartella condivisa' }] };
  render(<Palette />); await screen.findByText('Other engine');
  fireEvent.click(screen.getByRole('button', { name: 'Organizza progetti' }));
  fireEvent.click(screen.getByRole('button', { name: 'Modifica suggerimento UgoProxy' }));
  expect((screen.getByRole('textbox', { name: 'Nome del gruppo' }) as HTMLInputElement).value).toBe('UgoProxy');
  expect(screen.getAllByRole('checkbox').every(e => (e as HTMLInputElement).checked)).toBe(true);
  expect(requests.filter(r => r.init?.method)).toHaveLength(0);
  fireEvent.change(screen.getByRole('textbox', { name: 'Nome del gruppo' }), { target: { value: 'Il mio Ugo' } });
  fireEvent.click(screen.getByRole('button', { name: 'Salva gruppo' }));
  await waitFor(() => expect(requests.filter(r => r.init?.method)).toHaveLength(1));
  const mutation = requests.find(r => r.init?.method)!;
  expect(mutation.url).toBe('/api/catalog/groups');
  expect(JSON.parse(mutation.init?.body as string)).toEqual({ name: 'Il mio Ugo', members: [c.key, a.key] });
  await act(async () => {});
});
it('dissolves a group without deleting native projects', async () => {
  render(<Palette />); await screen.findByText('Other engine');
  fireEvent.click(screen.getByRole('button', { name: 'Organizza progetti' }));
  fireEvent.click(screen.getByRole('button', { name: 'Modifica UgoProxy' }));
  fireEvent.click(screen.getByRole('button', { name: 'Sciogli gruppo' }));
  await waitFor(() => expect(requests.some(r => r.url === '/api/catalog/groups/group-1' && r.init?.method === 'DELETE')).toBe(true));
  await act(async () => {});
});

it('selects projects from the side list without leaving the organizer and preserves selection through search', async () => {
  render(<Palette />); await screen.findByText('Other engine');
  fireEvent.click(screen.getByRole('button', { name: 'Organizza progetti' }));
  expect(screen.queryByRole('radio')).toBeNull();
  fireEvent.click(screen.getByRole('checkbox', { name: /UgoProxy/ }));
  expect(screen.getByRole('textbox', { name: 'Nome del gruppo' })).toHaveProperty('value', 'UgoProxy');
  fireEvent.change(screen.getByRole('searchbox', { name: 'Cerchi un progetto' }), { target: { value: 'Claude' } });
  expect(screen.getAllByRole('checkbox')).toHaveLength(1);
  fireEvent.click(screen.getByRole('checkbox', { name: /ugo-proxy/ }));
  expect(screen.getByText('2 progetti selezionati')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Salva gruppo' }));
  await waitFor(() => expect(screen.getByText('Gruppo salvato.')).toBeTruthy());
  const mutation = requests.find(r => r.init?.method)!;
  expect(JSON.parse(mutation.init?.body as string)).toEqual({ name: 'UgoProxy', members: [c.key, a.key] });
  expect(screen.getByRole('button', { name: 'Torna agli incarichi' })).toBeTruthy();
});
it('accepts all suggestions in one request, including suggestions outside the search filter', async () => {
  catalog.suggestions = [
    { name: 'UgoProxy', members: [c.key, a.key], reason: 'Cartella condivisa' },
    { name: 'Library', members: ['codex:lib', 'claude:lib'], reason: 'Stesso nome' },
  ];
  const expected = catalog.suggestions.map(({ members }) => ({ members }));
  render(<Palette />); await screen.findByText('Other engine');
  fireEvent.click(screen.getByRole('button', { name: 'Organizza progetti' }));
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'UgoProxy' } });
  expect(screen.queryByRole('button', { name: 'Crea gruppo Library' })).toBeNull();
  expect(screen.getByText('2 gruppi da creare')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Accetta tutti i suggerimenti' }));
  await waitFor(() => expect(requests.filter(r => r.init?.method)).toHaveLength(1));
  const mutation = requests.find(r => r.init?.method)!;
  expect(mutation.url).toBe('/api/catalog/groups/suggestions');
  expect(JSON.parse(mutation.init?.body as string)).toEqual({ suggestions: expected });
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Accetta tutti i suggerimenti' })).toBeNull());
});
it('creates one suggestion directly without opening the editor', async () => {
  catalog.suggestions = [{ name: 'UgoProxy', members: [c.key, a.key], reason: 'Cartella condivisa' }];
  render(<Palette />); await screen.findByText('Other engine');
  fireEvent.click(screen.getByRole('button', { name: 'Organizza progetti' }));
  fireEvent.click(screen.getByRole('button', { name: 'Crea gruppo UgoProxy' }));
  expect(screen.queryByRole('textbox', { name: 'Nome del gruppo' })).toBeNull();
  await waitFor(() => expect(requests.filter(r => r.init?.method)).toHaveLength(1));
  expect(JSON.parse(requests.find(r => r.init?.method)!.init?.body as string)).toEqual({ suggestions: [{ members: [c.key, a.key] }] });
  await act(async () => {});
});
it('keeps failed suggestions available for retry and disables navigation while saving', async () => {
  catalog.suggestions = [{ name: 'UgoProxy', members: [c.key, a.key], reason: 'Cartella condivisa' }];
  render(<Palette />); await screen.findByText('Other engine');
  fireEvent.click(screen.getByRole('button', { name: 'Organizza progetti' }));
  let finish!: (value: unknown) => void;
  vi.mocked(fetch).mockImplementationOnce(() => new Promise(resolve => { finish = resolve as typeof finish; }));
  fireEvent.click(screen.getByRole('button', { name: 'Accetta tutti i suggerimenti' }));
  expect(screen.getByRole('button', { name: 'Creo i gruppi…' })).toHaveProperty('disabled', true);
  expect(screen.getByRole('button', { name: 'Torna agli incarichi' })).toHaveProperty('disabled', true);
  await act(async () => { finish({ ok: false, json: async () => ({ detail: 'Riprovi tra poco.' }) }); });
  expect(screen.getByRole('alert').textContent).toBe('Riprovi tra poco.');
  expect(screen.getByRole('button', { name: 'Accetta tutti i suggerimenti' })).toHaveProperty('disabled', false);
  expect(screen.getByRole('button', { name: 'Crea gruppo UgoProxy' })).toBeTruthy();
});
it('clears the organizer search when returning to conversations', async () => {
  render(<Palette />); await screen.findByText('Other engine');
  fireEvent.click(screen.getByRole('button', { name: 'Organizza progetti' }));
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'Claude' } });
  fireEvent.click(screen.getByRole('button', { name: 'Torna agli incarichi' }));
  expect(screen.getByRole('searchbox', { name: 'Cerchi un incarico' })).toHaveProperty('value', '');
  await screen.findByText('Other engine');
});
