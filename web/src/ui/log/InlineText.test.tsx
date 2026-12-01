// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { InlineText } from './InlineText';

afterEach(cleanup);

describe('inline citations', () => {
  it('preserves parentheses in the destination and surrounding prose', () => {
    const href = 'https://en.wikipedia.org/wiki/Transformer_(deep_learning_architecture)';
    render(<InlineText text={`Leggi [Transformer](${href}), poi continuiamo.`} live={false} />);
    expect(screen.getByRole('link', { name: 'Transformer' }).getAttribute('href')).toBe(href);
    expect(document.body.textContent).toBe('Leggi Transformer, poi continuiamo.');
  });

  it('creates the link when its streamed destination is complete', () => {
    const { rerender } = render(<InlineText text="Fonte [OpenRouter](https://openrouter.ai/blog/" live={false} />);
    expect(screen.queryByRole('link')).toBeNull();
    rerender(<InlineText text="Fonte [OpenRouter](https://openrouter.ai/blog/insights/what-is-jev/)" live={false} />);
    expect(screen.getByRole('link', { name: 'OpenRouter' })).toBeTruthy();
  });

  it('never executes HTML or creates executable or malformed links', () => {
    render(<InlineText text={'[<img src=x onerror=alert(1)>](https://example.com) [script](javascript:alert(1)) [vuoto](https://)'} live={false} />);
    expect(document.querySelector('img')).toBeNull();
    expect(screen.getAllByRole('link')).toHaveLength(1);
    expect(screen.getByRole('link').textContent).toBe('<img src=x onerror=alert(1)>');
  });
});
