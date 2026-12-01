import { why } from './api';
import { store } from './store';

/* Attachments for the next message, typed or spoken. Each file uploads right away (PUT /api/upload);
   the turn waits for uploads in progress, takes the ready ones and clears the queue. */

export type Kind = 'image' | 'file';
export type Attachment = { id: number; name: string; kind: Kind; path: string | null };   // path null: still uploading
export type Ready = { path: string; name: string; kind: Kind };

const uploads = new Map<number, { abort: AbortController; done: Promise<unknown> }>();
let serial = 0;

const edit = (change: (list: Attachment[]) => Attachment[]) => store.set(s => ({ attachments: change(s.attachments) }));

async function upload(file: File, signal: AbortSignal): Promise<Ready> {
  const response = await fetch(`/api/upload?${new URLSearchParams({ name: file.name })}`, { method: 'PUT', body: file, signal });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error.error ?? `errore ${response.status}`);
  }
  return response.json();
}

export function attach(files: Iterable<File>) {
  for (const file of files) {
    const id = ++serial, abort = new AbortController();
    edit(list => [...list, { id, name: file.name, kind: file.type.startsWith('image/') ? 'image' : 'file', path: null }]);
    const done = upload(file, abort.signal).then(
      ({ path, name, kind }) => edit(list => list.map(a => a.id === id ? { id, name, kind, path } : a)),
      error => {
        edit(list => list.filter(a => a.id !== id));
        if (!abort.signal.aborted) store.set({ notice: `Non riesco a caricare ${file.name}: ${why(error)}` });
      },
    ).finally(() => uploads.delete(id));
    uploads.set(id, { abort, done });
  }
}

export function detach(id: number) {
  uploads.get(id)?.abort.abort();
  edit(list => list.filter(a => a.id !== id));
}

// Waits for every upload, including those added in the meantime.
export async function settled() {
  while (uploads.size) await Promise.all([...uploads.values()].map(u => u.done));
}

export function take(): Ready[] {
  const ready = store.get().attachments.flatMap(({ path, name, kind }) => path ? [{ path, name, kind }] : []);
  edit(list => list.filter(a => !a.path));
  return ready;
}
