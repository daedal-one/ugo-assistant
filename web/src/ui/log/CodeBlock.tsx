import { useLayoutEffect, useRef } from 'react';
import type { Code } from '../../stage/blocks';
import { fenceLanguage, highlight } from '../../stage/highlight';
import './log.css';

/** A fenced block that is not a board: shown as code, highlighted when the language is known. Speech skips it. */
export function CodeBlock({ code }: { code: Code }) {
  const el = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const box = el.current!, lang = fenceLanguage(code.lang);
    box.textContent = code.text;   // plain text at once; highlighting arrives later
    let live = true;
    if (lang) void highlight(code.text, lang).then(lines => { if (live && lines) box.replaceChildren(...lines.flatMap((spans, i) => i ? ['\n', ...spans] : spans)); });
    return () => { live = false; };
  }, [code.text, code.lang]);
  return <pre className="fence" data-lang={code.lang || undefined}><code ref={el} /></pre>;
}
