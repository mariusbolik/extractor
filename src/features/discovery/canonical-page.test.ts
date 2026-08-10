import { describe, expect, it } from 'vitest';
import { canonicalPageRedirectUrl } from './canonical-page';

function target(path: string, method = 'GET'): string | null {
  return canonicalPageRedirectUrl(new Request(`https://webstractor.com${path}`, { method }))?.toString() ?? null;
}

describe('canonical page URLs', () => {
  it.each([
    ['/contact', 'https://webstractor.com/contact/'],
    ['/docs', 'https://webstractor.com/docs/'],
    ['/docs/finance', 'https://webstractor.com/docs/finance/'],
    ['/blog/web-search-api-for-ai-agents', 'https://webstractor.com/blog/web-search-api-for-ai-agents/'],
    ['/alternatives/firecrawl', 'https://webstractor.com/alternatives/firecrawl/'],
    ['/legal', 'https://webstractor.com/legal/'],
    ['/login', 'https://webstractor.com/login/'],
    ['/dashboard', 'https://webstractor.com/dashboard/'],
  ])('adds a trailing slash to %s', (input, expected) => {
    expect(target(input)).toBe(expected);
    expect(target(input, 'HEAD')).toBe(expected);
  });

  it('preserves the query string while canonicalizing the path', () => {
    expect(target('/contact?sent=1&utm_source=test')).toBe('https://webstractor.com/contact/?sent=1&utm_source=test');
  });

  it.each([
    '/',
    '/contact/',
    '/api/contact',
    '/api/finance?symbol=AAPL',
    '/mcp',
    '/openapi.json',
    '/.well-known/api-catalog',
    '/favicon.svg',
    '/not-a-real-page',
  ])('does not rewrite non-page URL %s', (input) => {
    expect(target(input)).toBeNull();
  });

  it('does not redirect non-idempotent page requests', () => {
    expect(target('/contact', 'POST')).toBeNull();
  });
});
