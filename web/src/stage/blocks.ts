/** The ``` blocks of a reply: boards declared by the model, and code. The voice reads no block;
    the transcript shows code, not boards. */
export const BOARD = 'lavagna:';
const LANGS = ['latex', 'mermaid', 'timeline', 'spazio', 'grafico', 'tabella', 'scena'] as const;
export type BoardLang = typeof LANGS[number];
export type Board = { id: string; lang: BoardLang; title: string; src: string; reveal: 'all' | 'progressive' };
export type Code = { lang: string; text: string };   // any other ``` block: shown as code in the transcript
export const FENCES = /^[ \t]*```([^\n]*)\n([\s\S]*?)^[ \t]*```[ \t]*(?=\n|$)/gm;
const isBoard = (lang: string): lang is BoardLang => (LANGS as readonly string[]).includes(lang);

// A board is a block with a board type and an id=; without either one it is code.
export function definition(header: string, src: string): Board | null {
  const lang = header.trim().split(/\s+/)[0], id = header.match(/\bid=([\w-]+)/)?.[1];
  return id && isBoard(lang) ? { id, lang, title: header.match(/\btitle="([^"]+)"/)?.[1] ?? id, src, reveal: /\breveal=progressive\b/.test(header) ? 'progressive' : 'all' } : null;
}

export function blocks(raw: string) {
  return [...raw.matchAll(FENCES)].map(m => definition(m[1], m[2])).filter((b): b is Board => b !== null);
}

// Limit of the complete text: a block or cue still streaming in never becomes speech.
export function contentLimit(raw: string) {
  let fence = -1;
  for (const m of raw.matchAll(/^[ \t]*```[^\n]*(?:\n|$)/gm)) fence = fence < 0 ? m.index : -1;
  const outside = raw.replace(FENCES, block => ' '.repeat(block.length));
  const open = outside.lastIndexOf('[['), command = open > outside.lastIndexOf(']]') ? open : raw.length;
  return Math.min(fence < 0 ? raw.length : fence, command);
}
export const withoutBlocks = (raw: string) => raw.replace(FENCES, '');
