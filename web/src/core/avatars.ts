import { read, why, type VoiceSettings } from './api';

export type AvatarState = 'idle' | 'listening' | 'thinking' | 'speaking';
export type Hook = 'response_start' | 'speech_start' | 'response_end' | 'interrupted' | 'error';
export type Cue = { asset: string; volume: number };
export type Music = Cue & { speech_volume: number; loop: boolean; fade_ms: number };
export type Avatar = {
  version: 1; id: string; name: string;
  welcome: [string, string]; composer_placeholder: string;
  appearance: { portrait: string; states: Partial<Record<AvatarState, string>>; scale: number; position_x: number; position_y: number; motion: boolean };
  voice: VoiceSettings; music: Music | null; effects: Partial<Record<Hook, Cue>>;
};
export type SoundPreferences = { music_enabled: boolean; effects_enabled: boolean };
export type AvatarLibrary = SoundPreferences & { version: 1; selected: string; avatars: Avatar[] };
export const assetUrl = (name: string) => `/api/avatar-assets/${encodeURIComponent(name)}`;
export const selectedAvatar = (library: AvatarLibrary | null) => library?.avatars.find(a => a.id === library.selected) ?? null;
export const loadAvatars = () => read<AvatarLibrary>('/api/avatars');
// A new avatar starts from Ugo, with the server's default values and the given voice.
export const newAvatar = (voice: VoiceSettings): Avatar => ({
  version: 1, id: `avatar-${crypto.randomUUID()}`, name: 'Nuovo avatar',
  welcome: ['A disposizione.', 'Mi dica, Dottore.'], composer_placeholder: 'Oppure scriva a Ugo…',
  appearance: { portrait: 'ugo.png', states: {}, scale: 1, position_x: 50, position_y: 50, motion: true },
  voice: { ...voice }, music: null, effects: {},
});
// Removing an avatar always leaves at least one; if it was the selected one, the first remaining is selected.
export function withoutAvatar(library: AvatarLibrary, id: string): AvatarLibrary {
  const avatars = library.avatars.filter(a => a.id !== id);
  if (!avatars.length) return library;
  return { ...library, avatars, selected: library.selected === id ? avatars[0].id : library.selected };
}
export const HOOKS: { id: Hook; label: string }[] = [
  { id: 'response_start', label: 'Inizio della risposta' },
  { id: 'speech_start', label: 'Inizio della voce' },
  { id: 'response_end', label: 'Fine della risposta' },
  { id: 'interrupted', label: 'Interruzione' },
  { id: 'error', label: 'Errore' },
];

export async function saveAvatars(library: AvatarLibrary) {
  const response = await fetch('/api/avatars', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(library) });
  if (!response.ok) throw new Error((await response.json()).error ?? 'Avatar non salvati. Riprovi.');
  return response.json() as Promise<AvatarLibrary>;
}

export async function uploadAsset(file: File) {
  const response = await fetch(`/api/avatar-assets?name=${encodeURIComponent(file.name)}`, { method: 'PUT', body: file });
  if (!response.ok) throw new Error((await response.json()).error ?? 'File non caricato. Riprovi.');
  const data = await response.json() as { asset: string };
  return data.asset;
}

export const mediaError = (error: unknown) => `Non riesco a caricare i suoni dell'avatar. La risposta prosegue. ${why(error)}`;
