import { describe, expect, it, vi } from 'vitest';
import { ExtractionResponseSchema } from './schema';
import { toPublicExtractionResult } from './types';
import { searchXUsers } from './x-user-search';

describe('X profile lookup', () => {
  it('resolves one exact handle through FxTwitter without credentials', async () => {
    const fetcher = vi.fn<typeof fetch>(async (input, init) => {
      const url = new URL(String(input));
      expect(url.origin).toBe('https://api.fxtwitter.com');
      expect(url.pathname).toBe('/2/profile/cloudflare');
      expect(new Headers(init?.headers).has('Authorization')).toBe(false);
      expect(new Headers(init?.headers).has('Cookie')).toBe(false);
      return Response.json({
        code: 200,
        user: {
          type: 'profile', id: '32499999', screen_name: 'Cloudflare', name: 'Cloudflare',
          description: 'The connectivity cloud.', avatar_url: 'https://pbs.twimg.com/profile_images/example.jpg',
          followers: 99, following: 7, statuses: 42, verification: { verified: true },
        },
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
      attributes: {
        handle: '@Cloudflare', biography: 'The connectivity cloud.', verified: true,
        followerCount: 99, followingCount: 7, postCount: 42,
      },
      items: [],
    });
    expect(result).not.toHaveProperty('method');
    expect(JSON.stringify(result)).not.toMatch(/fxtwitter/i);
  });

  it('rejects broad display-name discovery without making a request', async () => {
    const fetcher = vi.fn<typeof fetch>();
    await expect(searchXUsers('Cloudflare Developers', { fetcher })).rejects.toMatchObject({
      code: 'invalid_request',
      status: 400,
    });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('falls back to GetXAPI when FxTwitter profile lookup is unavailable', async () => {
    const fetcher = vi.fn<typeof fetch>(async () => new Response('Unavailable', { status: 503 }));
    const getXApiFetcher = vi.fn<typeof fetch>(async (input) => {
      const url = new URL(String(input));
      expect(url.pathname).toBe('/twitter/user/info');
      expect(url.searchParams.get('userName')).toBe('cloudflare');
      return Response.json({
        status: 'success',
        data: {
          id: '32499999', userName: 'Cloudflare', name: 'Cloudflare', description: 'The connectivity cloud.',
          profilePicture: 'https://pbs.twimg.com/profile_images/cloudflare.jpg', followers: 100,
          following: 8, statusesCount: 43, isVerified: false, isBlueVerified: true,
        },
      });
    });

    const result = toPublicExtractionResult(await searchXUsers('cloudflare', { fetcher, getXApiFetcher }));
    expect(ExtractionResponseSchema.parse(result)).toEqual(result);
    expect(result.items?.[0]).toMatchObject({
      type: 'profile', source: 'x', id: '32499999',
      attributes: { verified: true, followerCount: 100, followingCount: 8, postCount: 43 },
    });
    expect(result).not.toHaveProperty('method');
  });

  it('rejects invalid limits before making a request', async () => {
    const fetcher = vi.fn<typeof fetch>();
    await expect(searchXUsers('cloudflare', { fetcher, limit: 21 })).rejects.toMatchObject({ code: 'invalid_request' });
    expect(fetcher).not.toHaveBeenCalled();
  });
});
