import { useEffect, useState } from 'react';
import { why } from '../../core/api';
import { newAvatar, saveAvatars, selectedAvatar, withoutAvatar, type Avatar, type AvatarLibrary } from '../../core/avatars';
import { session } from '../../core/session';
import { useStore } from '../../core/store';

/** The open avatar is not necessarily the one in use: making it active is a separate choice. */
export function useAvatarDraft() {
  const library = useStore(s => s.avatars), open = useStore(s => s.settings);
  const [draft, setDraft] = useState<AvatarLibrary | null>(null), [opened, setOpened] = useState<string | null>(null);
  const [saving, setSaving] = useState(false), [uploading, setUploading] = useState(false), [dirty, setDirty] = useState(false);
  const [status, setStatus] = useState('Carico gli avatar…');
  useEffect(() => { if (open && library) { setDraft(structuredClone(library)); setDirty(false); setStatus('Salvati sul suo Mac.'); } }, [open, library]);
  useEffect(() => { if (open) setOpened(null); }, [open]);
  const avatar = draft?.avatars.find(a => a.id === opened) ?? selectedAvatar(draft);

  const change = (next: AvatarLibrary) => { setDraft(next); setDirty(true); setStatus('Modifiche non salvate.'); };
  const edit = (patch: Partial<Avatar>) => { if (draft && avatar) change({ ...draft, avatars: draft.avatars.map(a => a.id === avatar.id ? { ...a, ...patch } : a) }); };
  const appearance = (patch: Partial<Avatar['appearance']>) => avatar && edit({ appearance: { ...avatar.appearance, ...patch } });
  const voice = (patch: Partial<Avatar['voice']>) => avatar && edit({ voice: { ...avatar.voice, ...patch } });
  const use = () => { if (draft && avatar) change({ ...draft, selected: avatar.id }); };
  const add = (added: Avatar) => {
    if (!draft) return;
    change({ ...draft, avatars: [...draft.avatars, added] });
    setOpened(added.id);
  };
  const duplicate = (id: string) => {
    const source = draft?.avatars.find(a => a.id === id);
    if (!source) return;
    const copy = structuredClone(source); copy.id = `avatar-${crypto.randomUUID()}`; copy.name = `${source.name} · copia`.slice(0, 80);
    add(copy);
  };
  // A new avatar speaks with the voice of the one in use, so it can be tried right away.
  const create = () => { const voice = selectedAvatar(draft)?.voice; if (voice) add(newAvatar(voice)); };
  const remove = (id: string) => {
    if (!draft) return;
    const next = withoutAvatar(draft, id);
    change(next);
    if (avatar?.id === id) setOpened(next.selected);
  };
  async function save() {
    if (!draft) return;
    setSaving(true);
    try { const saved = await saveAvatars(draft); session.applyAvatars(saved); setDirty(false); setStatus('Avatar salvati sul suo Mac.'); }
    catch (error) { setStatus(why(error)); } finally { setSaving(false); }
  }
  // The test plays the open avatar, even when it is not the one in use.
  async function preview() {
    if (!avatar || !draft) return;
    setStatus('Prova: attesa, voce e musica. Può interrompere in qualsiasi momento.');
    try { await session.tryAvatar(avatar, draft); } catch (error) { setStatus(why(error)); }
  }
  return {
    draft, avatar, open: setOpened, change, edit, appearance, voice, use, create, duplicate, remove, save, preview,
    status, report: setStatus, saving, uploading, pending: setUploading, dirty, busy: saving || uploading,
  };
}

export type AvatarDraft = ReturnType<typeof useAvatarDraft>;
