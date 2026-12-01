import type { StagePane } from '../stage/director';
import { useSyncExternalStore } from 'react';
import type { AgentRequest, AutoSelection, CommonProject, Context, Engine, Model, SelectionMode } from './api';
import type { Attachment } from './attachments';
import type { State } from '../ui/presence';
import type { View, Word } from '../stage/cues';
import type { Message } from './transcript';
import type { Avatar, AvatarLibrary } from './avatars';

/* The single app state. Modules write it, components read it through useStore. */

export type OpenFile = { path: string; key: number };

export type AppState = {
  avatars: AvatarLibrary | null;
  activeAvatar: Avatar | null;
  state: State;
  connected: boolean;
  switching: boolean;           // another thread is being opened
  busy: boolean;
  playing: boolean;             // Ugo is reading aloud: chips do not reopen views
  replaying: { id: string; from: number } | null;   // from: the paragraph the replay started at
  mic: boolean;
  changingMic: boolean;
  account: string;
  engines: Engine[];
  engine: string;
  context: Context | null;
  projects: { id: string; name: string }[];
  commonProjects: CommonProject[];
  models: Model[];
  model: string;
  effort: string;
  selectionMode: SelectionMode;
  autoSelection: AutoSelection | null;
  messages: Message[];
  older: { cursor: string | null; loading: boolean };
  requests: AgentRequest[];
  attachments: Attachment[];
  notice: string | null;
  readAloud: boolean;
  volume: number;               // 0 to 1, for voice, music and effects
  regiaOn: boolean;
  regia: { raw: string; fired: number; said: number };
  sub: { id: number; words: Word[]; said: number };
  stage: { on: boolean; panes: StagePane[]; active: string | null; lead: string | null; follow: boolean; view: View | null; logPin: 'open' | 'closed' | null };   // lead: the larger pane
  palette: boolean;
  settings: boolean;
  trying: boolean;              // the voice preview is playing
  stamps: number;               // completed turns: each one drops the stamp
};

const initial: AppState = {
  avatars: null, activeAvatar: null,
  state: 'starting', connected: false, switching: false, busy: false, playing: false, replaying: null, mic: false, changingMic: false,
  account: '', engines: [], engine: '', context: null, projects: [], commonProjects: [], models: [], model: '', effort: 'low',
  selectionMode: 'auto', autoSelection: null,
  messages: [], older: { cursor: null, loading: false }, requests: [], attachments: [], notice: null,
  readAloud: true, volume: 1, regiaOn: false, regia: { raw: '', fired: 0, said: 0 }, sub: { id: 0, words: [], said: 0 },
  stage: { on: false, panes: [], active: null, lead: null, follow: true, view: null, logPin: null },
  palette: false, settings: false, trying: false, stamps: 0,
};

let state = initial;
const listeners = new Set<() => void>();

export const store = {
  get: () => state,
  set(patch: Partial<AppState> | ((s: AppState) => Partial<AppState>)) {
    state = { ...state, ...(typeof patch === 'function' ? patch(state) : patch) };
    listeners.forEach(l => l());
  },
  stage(patch: Partial<AppState['stage']>) { store.set(s => ({ stage: { ...s.stage, ...patch } })); },
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  },
  reset() { state = initial; },
};

// The selector must return a value already in the state (or a primitive): no new objects on every read.
export const useStore = <T>(select: (s: AppState) => T) => useSyncExternalStore(store.subscribe, () => select(state));
