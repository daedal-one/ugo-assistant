import { afterEach, describe, expect, it, vi } from 'vitest';
import { attach, detach, settled, take } from './attachments';
import { store } from './store';

afterEach(() => { store.reset(); vi.unstubAllGlobals(); });

describe('attachments', () => {
  it('uploads each file with a PUT and hands the ready ones to the next turn, once', async () => {
    let finish!: (response: Response) => void;
    const fetch = vi.fn(() => new Promise<Response>(resolve => { finish = resolve; }));
    vi.stubGlobal('fetch', fetch);
    const file = new File(['ciao'], 'nota 1.md', { type: 'text/markdown' });
    attach([file]);
    expect(store.get().attachments).toMatchObject([{ name: 'nota 1.md', kind: 'file', path: null }]);
    expect(fetch).toHaveBeenCalledWith('/api/upload?name=nota+1.md', expect.objectContaining({ method: 'PUT', body: file }));

    let waited = false;
    const turn = settled().then(() => { waited = true; });
    await Promise.resolve();
    expect(waited).toBe(false);   // the turn waits for the upload
    finish(Response.json({ path: '/u/1/nota 1.md', name: 'nota 1.md', size: 4, kind: 'file' }));
    await turn;
    expect(take()).toEqual([{ path: '/u/1/nota 1.md', name: 'nota 1.md', kind: 'file' }]);
    expect(store.get().attachments).toEqual([]);
    expect(take()).toEqual([]);
  });

  it('drops a failed upload with a notice, a removed one in silence', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ error: 'Il file supera i 200 MB.' }, { status: 413 })));
    attach([new File(['x'], 'grande.mov')]);
    await settled();
    expect(store.get().attachments).toEqual([]);
    expect(store.get().notice).toBe('Non riesco a caricare grande.mov: Il file supera i 200 MB.');

    store.set({ notice: null });
    const hanging = (_url: string, init: RequestInit) =>
      new Promise<Response>((_, reject) => init.signal!.addEventListener('abort', () => reject(new DOMException('fermato', 'AbortError'))));
    vi.stubGlobal('fetch', vi.fn(hanging));
    attach([new File(['x'], 'foto.png', { type: 'image/png' })]);
    const [photo] = store.get().attachments;
    expect(photo.kind).toBe('image');
    detach(photo.id);
    await settled();
    expect(store.get().attachments).toEqual([]);
    expect(store.get().notice).toBeNull();
  });
});
