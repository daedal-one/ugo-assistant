// KaTeX ships no types: only what the latex board uses.
declare module 'katex' {
  type Options = {
    displayMode?: boolean;
    throwOnError?: boolean;
    trust?: boolean | ((context: { command: string }) => boolean);
    strict?: boolean | string | ((code: string) => string);
  };
  const katex: { render(tex: string, element: HTMLElement, options?: Options): void };
  export default katex;
}
