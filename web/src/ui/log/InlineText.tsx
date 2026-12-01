import { useLayoutEffect, useRef } from 'react';
import { Lexer } from 'marked';
import { moving } from '../motion';

function Word({ text }: { text: string }) {
  const el = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    if (moving()) el.current!.animate([{ opacity: 0, filter: 'blur(6px)', transform: 'translateY(3px)' }, { opacity: 1, filter: 'none', transform: 'none' }], { duration: 380, easing: 'ease-out' });
  }, []);
  return <span className="w" ref={el}>{text}</span>;
}

function Words({ text, live }: { text: string; live: boolean }) {
  if (!live) return text;
  return text.split(/(\s+)/).map((part, i) => !part || /^\s/.test(part) ? part : <Word key={i} text={part} />);
}

/** Only citations become links; everything else stays text. Never interprets HTML or alters the raw reply. */
export function InlineText({ text, live }: { text: string; live: boolean }) {
  return Lexer.lexInline(text, { gfm: false }).map((token, i) =>
    token.type === 'link' && /^https?:\/\//i.test(token.href) && URL.canParse(token.href)
      ? <a key={i} href={token.href} target="_blank" rel="noopener noreferrer"><Words text={token.text} live={live} /></a>
      : <Words key={i} text={token.raw} live={live} />);
}
