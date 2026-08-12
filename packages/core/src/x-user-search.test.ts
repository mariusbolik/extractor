import { describe, expect, it, vi } from 'vitest';
import { ExtractionResponseSchema } from './schema';
import { toPublicExtractionResult } from './types';
import { searchXUsers } from './x-user-search';

describe('X user search', () => {
  it('returns bounded semantic public profiles without misleading redacted counts', async () => {
    const fetcher = vi.fn<typeof fetch>(async (input, init) => {
      const url = new URL(String(input));
      expect(url.origin + url.pathname).toBe('https://api.fxtwitter.com/2/typeahead');
      expect(url.searchParams.get('q')).toBe('cloudflare');
      expect(url.searchParams.get('count')).toBe('2');
      expect(new Headers(init?.headers).has('Authorization')).toBe(false);
      expect(new Headers(init?.headers).has('Cookie')).toBe(false);
      return Response.json({
        code: 200,
        users: [{
          id: '32499999',
          name: 'Cloudflare',
          screen_name: 'Cloudflare',
          avatar_url: 'https://pbs.twimg.com/profile_images/example.jpg',
          banner_url: null,
          description: 'The connectivity cloud.',
          followers: 0,
          following: 0,
          statuses: 0,
          verification: { verified: true, type: 'organization' },
        }],
      });
    });

    const result = toPublicExtractionResult(await searchXUsers(' cloudflare ', {
      fetcher,
      limit: 2,
      resultUrl: 'https://api.webstractor.com/v1/x/users?q=cloudflare&limit=2',
    }));

    expect(ExtractionResponseSchema.parse(result)).toEqual(result);
    expect(result).toMatchObject({
      schemaVersion: 1,
      type: 'feed',
      source: 'x',
      attributes: { feedType: 'x-user-search', query: 'cloudflare', resultCount: 1 },
    });
    expect(result.items?.[0]).toMatchObject({
      type: 'profile',
      source: 'x',
      id: '32499999',
      url: 'https://x.com/Cloudflare',
      title: 'Cloudflare (@Cloudflare)',
      attributes: { handle: '@Cloudflare', biography: 'The connectivity cloud.', verified: true },
      items: [],
    });
    expect(result.items?.[0]?.attributes).not.toHaveProperty('followerCount');
    expect(result).not.toHaveProperty('method');
    expect(JSON.stringify(result)).not.toMatch(/fxtwitter|typeahead/i);
  });

  it('rejects invalid limits before making a request', async () => {
    const fetcher = vi.fn<typeof fetch>();
    await expect(searchXUsers('cloudflare', { fetcher, limit: 21 })).rejects.toMatchObject({ code: 'invalid_request' });
    expect(fetcher).not.toHaveBeenCalled();
  });
});
