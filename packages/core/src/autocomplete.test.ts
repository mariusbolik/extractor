import { describe, expect, it, vi } from 'vitest';
import { autocompleteSearch } from './autocomplete';
import { ExtractionResponseSchema } from './schema';
import { toPublicExtractionResult } from './types';

describe('search autocomplete', () => {
  it('returns one ordered, provider-neutral schema-v1 feed from an anonymous fixed GET', async () => {
    const fetcher = vi.fn<typeof fetch>(async (input, init) => {
      const url = new URL(String(input));
      expect(url.origin + url.pathname).toBe('https://suggestqueries.google.com/complete/search');
      expect(url.searchParams.get('client')).toBe('firefox');
      expect(url.searchParams.get('q')).toBe('python');
      expect(url.searchParams.get('hl')).toBe('de-DE');
      expect(url.searchParams.get('gl')).toBe('de');
      expect(url.searchParams.get('ie')).toBe('utf-8');
      expect(url.searchParams.get('oe')).toBe('utf-8');
      expect(url.searchParams.get('safe')).toBe('active');
      expect(init?.method).toBe('GET');
      expect(new Headers(init?.headers).has('Cookie')).toBe(false);
      expect(new Headers(init?.headers).has('Authorization')).toBe(false);
      return new Response(JSON.stringify([
        'python',
        ['python', 'python lernen', 'python lernen', '', 42, 'python online'],
      ]), { headers: { 'Content-Type': 'text/javascript; charset=UTF-8' } });
    });

    const result = toPublicExtractionResult(await autocompleteSearch('  python ', {
      fetcher,
      limit: 2,
      language: 'de-de',
      country: 'de',
      resultUrl: 'https://webstractor.com/api/autocomplete?q=python&language=de-DE&country=DE&format=json',
    }));

    expect(ExtractionResponseSchema.parse(result)).toEqual(result);
    expect(result).toMatchObject({
      schemaVersion: 1,
      type: 'feed',
      source: 'autocomplete',
      attributes: {
        feedType: 'autocomplete', query: 'python', language: 'de-DE', country: 'DE', resultCount: 2,
      },
    });
    expect(result.items?.map((item) => item.title)).toEqual(['python', 'python lernen']);
    expect(result.items?.[1]?.url).toBe('https://api.webstractor.com/v1/search?q=python+lernen&language=de-DE&country=DE');
    expect(result.content).toContain('[python lernen](https://api.webstractor.com/v1/search?');
    expect(result).not.toHaveProperty('method');
    expect(JSON.stringify(result)).not.toMatch(/suggestqueries|google|firefox/i);
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it('rejects malformed responses and invalid limits', async () => {
    await expect(autocompleteSearch('python', {
      fetcher: async () => new Response('{}', { headers: { 'Content-Type': 'application/json' } }),
    })).rejects.toMatchObject({ code: 'upstream_error', status: 502 });
    await expect(autocompleteSearch('python', { limit: 11 })).rejects.toMatchObject({
      code: 'invalid_request', status: 400,
    });
  });
});
