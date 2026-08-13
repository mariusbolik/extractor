import { describe, expect, it, vi } from 'vitest';
import { ExtractionResponseSchema } from './schema';
import { toPublicExtractionResult } from './types';
import { searchXUsers } from './x-user-search';

describe('X profile lookup', () => {
  it('resolves one exact handle without misleading redacted counts', async () => {
    const xGuestFetcher = vi.fn<typeof fetch>(async (input, init) => {
      const url = new URL(String(input));
      expect(url.origin).toBe('https://api.x.com');
      expect(url.pathname).toMatch(/^\/graphql\/[^/]+\/UserByScreenName$/);
      expect(JSON.parse(url.searchParams.get('variables') ?? '{}')).toEqual({ screen_name: 'cloudflare' });
      expect(new Headers(init?.headers).has('Authorization')).toBe(false);
      expect(new Headers(init?.headers).has('Cookie')).toBe(false);
      return Response.json({
        data: {
          user: {
            result: {
              __typename: 'User',
              rest_id: '32499999',
              is_blue_verified: true,
              core: { name: 'Cloudflare', screen_name: 'Cloudflare' },
              profile_bio: { description: 'The connectivity cloud.' },
              avatar: { image_url: 'https://pbs.twimg.com/profile_images/example.jpg' },
            },
          },
        },
      });
    });

    const result = toPublicExtractionResult(await searchXUsers(' cloudflare ', {
      xGuestFetcher,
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
    expect(JSON.stringify(result)).not.toMatch(/api\.x\.com|typeahead/i);
  });

  it('rejects broad display-name discovery without making a request', async () => {
    const xGuestFetcher = vi.fn<typeof fetch>();
    await expect(searchXUsers('Cloudflare Developers', { xGuestFetcher })).rejects.toMatchObject({
      code: 'invalid_request',
      status: 400,
    });
    expect(xGuestFetcher).not.toHaveBeenCalled();
  });

  it('rejects invalid limits before making a request', async () => {
    const xGuestFetcher = vi.fn<typeof fetch>();
    await expect(searchXUsers('cloudflare', { xGuestFetcher, limit: 21 })).rejects.toMatchObject({ code: 'invalid_request' });
    expect(xGuestFetcher).not.toHaveBeenCalled();
  });
});
