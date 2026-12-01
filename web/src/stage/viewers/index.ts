import { isWeb } from '../cues';

/* Viewers: Ugo just draws the file; the model says where to look.
   Chosen by extension; anything unrecognized is read as text. */

export type Desk = {
  paper: HTMLElement;
  target(first?: Element | null, last?: Element | null): void;   // the indicated part, to bring to the center
  side(x: number): void;      // sideways too, for long lines
  bring(el: Element): void;   // only if out of view
  glide(el: Element): void;   // scrolling the viewer asks for itself (thumbnails, film strip)
  drift(): void;              // the viewer scrolls on its own
  where(text: string): void;
};

// What a viewer can do once drawn: the direction verbs.
export type Viewer = {
  el: HTMLElement;
  label?: string;             // the file type, when known only after reading it (pdf · 12 pages)
  ready?: Promise<unknown>;   // ready only after entering the page (iframe)
  focus?(arg: string): string | undefined | Promise<string | undefined>;
  mark?(arg: string): unknown;
  note?(arg: string): unknown;
  cue?(verb: string, arg: string, still?: boolean): void;
  leave?(): void;
};

export type Kind = 'code' | 'markdown' | 'docx' | 'pdf' | 'sheet' | 'slides' | 'image' | 'web';

const KINDS: Record<string, Kind> = {
  md: 'markdown', markdown: 'markdown', docx: 'docx', pdf: 'pdf', doc: 'pdf', odt: 'pdf',
  xlsx: 'sheet', xls: 'sheet', csv: 'sheet', tsv: 'sheet', pptx: 'slides', ppt: 'slides', odp: 'slides',
  png: 'image', jpg: 'image', jpeg: 'image', gif: 'image', webp: 'image', avif: 'image', svg: 'image', bmp: 'image',
};
const LABELS: Partial<Record<Kind, string>> = { markdown: 'markdown', docx: 'docx', sheet: 'foglio di calcolo', slides: 'presentazione', image: 'immagine', web: 'pagina web' };

export function extension(path: string) {
  const name = path.split('/').at(-1) ?? '', dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
}

export function kindOf(path: string): Kind {
  return isWeb(path) ? 'web' : KINDS[extension(path)] ?? 'code';
}

export const labelOf = (path: string) => LABELS[kindOf(path)] ?? (extension(path) || 'testo');

// The dossier class, as in the mock: is-<type> lang-<extension>.
const PAPER: Record<Kind, string> = { code: 'code', markdown: 'doc', docx: 'doc', pdf: 'pdf', sheet: 'sheet', slides: 'slides', image: 'image', web: 'web' };
export const paperOf = (path: string) => `paper is-${PAPER[kindOf(path)]} lang-${isWeb(path) ? 'web' : extension(path) || 'txt'}`;

// The conversation's file, served by Ugo; slides and .doc files arrive already converted to pdf.
export async function fetchFile(path: string, pdf = false) {
  const response = await fetch(`/api/file?${new URLSearchParams(pdf ? { path, as: 'pdf' } : { path })}`);
  if (response.ok) return response;
  const detail = await response.json().then(d => d.error ?? d.detail, () => null);
  throw new Error(detail ? String(detail) : `errore ${response.status}`);
}

// The file does not open: say so on the dossier, without inventing anything else.
export function missing(error: unknown): Viewer {
  const el = document.createElement('div');
  el.className = 'missing';
  el.innerHTML = '<p>Non riesco ad aprirlo.</p><p class="mono"></p>';
  el.lastElementChild!.textContent = error instanceof Error ? error.message : String(error);
  return { el };
}
