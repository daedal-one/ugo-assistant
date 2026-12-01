import type { HighlighterCore, ThemedToken } from 'shiki/core';
import { extension } from './viewers';

/* VS Code colors (light-plus theme) for code on the dossier. Shiki, the theme and each language load
   as separate chunks, only when needed: the text shows plain right away, colors come later. */

const GRAMMARS = {
  python: () => import('shiki/langs/python.mjs'),
  typescript: () => import('shiki/langs/typescript.mjs'),
  tsx: () => import('shiki/langs/tsx.mjs'),
  javascript: () => import('shiki/langs/javascript.mjs'),
  jsx: () => import('shiki/langs/jsx.mjs'),
  json: () => import('shiki/langs/json.mjs'),
  yaml: () => import('shiki/langs/yaml.mjs'),
  toml: () => import('shiki/langs/toml.mjs'),
  shellscript: () => import('shiki/langs/shellscript.mjs'),
  css: () => import('shiki/langs/css.mjs'),
  scss: () => import('shiki/langs/scss.mjs'),
  html: () => import('shiki/langs/html.mjs'),
  xml: () => import('shiki/langs/xml.mjs'),
  sql: () => import('shiki/langs/sql.mjs'),
  markdown: () => import('shiki/langs/markdown.mjs'),
  go: () => import('shiki/langs/go.mjs'),
  rust: () => import('shiki/langs/rust.mjs'),
  java: () => import('shiki/langs/java.mjs'),
  c: () => import('shiki/langs/c.mjs'),
  cpp: () => import('shiki/langs/cpp.mjs'),
  csharp: () => import('shiki/langs/csharp.mjs'),
  swift: () => import('shiki/langs/swift.mjs'),
  kotlin: () => import('shiki/langs/kotlin.mjs'),
  ruby: () => import('shiki/langs/ruby.mjs'),
  php: () => import('shiki/langs/php.mjs'),
  dockerfile: () => import('shiki/langs/dockerfile.mjs'),
  ini: () => import('shiki/langs/ini.mjs'),
  dotenv: () => import('shiki/langs/dotenv.mjs'),
};
export type Lang = keyof typeof GRAMMARS;

// File extensions and short names of ``` blocks.
const NAMES: Record<string, Lang> = {
  py: 'python', pyi: 'python', ts: 'typescript', mts: 'typescript', cts: 'typescript', tsx: 'tsx',
  js: 'javascript', mjs: 'javascript', cjs: 'javascript', jsx: 'jsx', json: 'json', yaml: 'yaml', yml: 'yaml', toml: 'toml',
  sh: 'shellscript', bash: 'shellscript', zsh: 'shellscript', shell: 'shellscript', css: 'css', scss: 'scss',
  html: 'html', htm: 'html', xml: 'xml', sql: 'sql', md: 'markdown', markdown: 'markdown', go: 'go', rs: 'rust',
  java: 'java', c: 'c', h: 'c', cpp: 'cpp', cc: 'cpp', cxx: 'cpp', hpp: 'cpp', hh: 'cpp', cs: 'csharp', swift: 'swift',
  kt: 'kotlin', kts: 'kotlin', rb: 'ruby', php: 'php', dockerfile: 'dockerfile', ini: 'ini', cfg: 'ini', env: 'dotenv',
};

// Beyond this size the text stays plain, as in VS Code: coloring it would freeze the page (~1 ms per 1000 characters).
const LIMIT = 200_000;

export function languageOf(path: string): Lang | undefined {
  const name = (path.split('/').at(-1) ?? '').toLowerCase();
  if (name === 'dockerfile' || name.startsWith('dockerfile.')) return 'dockerfile';
  if (name === '.env' || name.startsWith('.env.')) return 'dotenv';
  return NAMES[extension(name)];
}

export const fenceLanguage = (info: string) => {
  const name = info.trim().split(/\s/)[0].toLowerCase();
  return name in GRAMMARS ? name as Lang : NAMES[name];
};

let shiki: Promise<HighlighterCore> | null = null;

const highlighter = () => shiki ??= Promise.all([import('shiki/core'), import('shiki/engine/javascript')]).then(
  ([{ createHighlighterCore }, { createJavaScriptRegexEngine }]) =>
    createHighlighterCore({ themes: [import('shiki/themes/light-plus.mjs')], langs: [], engine: createJavaScriptRegexEngine() }));

// Each line of the text as colored pieces; the same line split as the plain text.
export async function highlight(text: string, lang: Lang): Promise<HTMLSpanElement[][] | null> {
  if (text.length > LIMIT) return null;
  const core = await highlighter();
  if (!core.getLoadedLanguages().includes(lang)) await core.loadLanguage(GRAMMARS[lang]);
  return core.codeToTokensBase(text, { lang, theme: 'light-plus' }).map(line => line.map(span));
}

function span({ content, color, fontStyle = 0 }: ThemedToken) {
  const el = document.createElement('span');
  el.textContent = content;
  if (color) el.style.color = color;
  if (fontStyle & 1) el.style.fontStyle = 'italic';
  if (fontStyle & 2) el.style.fontWeight = '600';
  return el;
}
