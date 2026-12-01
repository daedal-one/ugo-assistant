// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { fenceLanguage, highlight, languageOf } from './highlight';

describe('highlight', () => {
  it('picks the language from the file name, or from the name of a fenced block', () => {
    expect(languageOf('ugo/server.py')).toBe('python');
    expect(languageOf('web/src/App.tsx')).toBe('tsx');
    expect(languageOf('scripts/copy-vad.mjs')).toBe('javascript');
    expect(languageOf('.github/ci.YML')).toBe('yaml');
    expect(languageOf('Avvia.sh')).toBe('shellscript');
    expect(languageOf('docker/Dockerfile')).toBe('dockerfile');
    expect(languageOf('.env.local')).toBe('dotenv');
    expect(languageOf('include/vad.hpp')).toBe('cpp');
    expect(languageOf('README')).toBeUndefined();
    expect(languageOf('note.txt')).toBeUndefined();
    expect(fenceLanguage('ts')).toBe('typescript');
    expect(fenceLanguage('bash title="avvio"')).toBe('shellscript');
    expect(fenceLanguage('Python')).toBe('python');
    expect(fenceLanguage('')).toBeUndefined();
  });

  it('colours each line without changing its text or the number of lines', async () => {
    const source = 'class Ugo:\n    """Il proxy."""\n\n    def ascolta(self, testo: str) -> None:\n        print(f"{testo}")  # eco';
    const lines = (await highlight(source, 'python'))!;
    expect(lines.map(spans => spans.map(s => s.textContent).join(''))).toEqual(source.split('\n'));
    const color = (text: string) => lines.flat().find(s => s.textContent === text)!.style.color;
    expect(color('class')).toBe('rgb(0, 0, 255)');    // keywords blue, as in VS Code
    expect(color('Ugo')).toBe('rgb(38, 127, 153)');   // class names
    expect(color('# eco')).toBe('rgb(0, 128, 0)');    // comments green
  });
});
