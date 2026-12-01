import { describe, expect, it } from 'vitest';
import { newAvatar, withoutAvatar, type Avatar, type AvatarLibrary } from './avatars';

const avatar = (id: string) => ({ id, name: id }) as Avatar;
const library = (selected: string, ...ids: string[]) => ({ version: 1, selected, music_enabled: true, effects_enabled: true, avatars: ids.map(avatar) }) as AvatarLibrary;

describe('withoutAvatar', () => {
  it('removes the chosen avatar and selects the first one left', () => {
    const next = withoutAvatar(library('copia', 'ugo', 'copia', 'lia'), 'copia');
    expect(next.avatars.map(a => a.id)).toEqual(['ugo', 'lia']);
    expect(next.selected).toBe('ugo');
  });

  it('keeps the selection when another avatar is removed', () => {
    expect(withoutAvatar(library('lia', 'ugo', 'lia'), 'ugo').selected).toBe('lia');
  });

  it('never leaves the library empty', () => {
    const only = library('ugo', 'ugo');
    expect(withoutAvatar(only, 'ugo')).toBe(only);
  });
});

describe('newAvatar', () => {
  it('starts from Ugo with the given voice and an id the server accepts', () => {
    const voice = { model: 'qwen-1.7b', denoise: 'off', profile: 'lia', speed: 1, pitch: 0, vocal_tags: false } as const;
    const avatar = newAvatar(voice);
    expect(avatar.id).toMatch(/^[a-z0-9][a-z0-9-]{0,63}$/);
    expect(avatar).toMatchObject({ name: 'Nuovo avatar', voice, music: null, effects: {}, appearance: { portrait: 'ugo.png', motion: true } });
    expect(avatar.welcome.every(line => line.trim())).toBe(true);
    expect(newAvatar(voice).id).not.toBe(avatar.id);
  });
});
