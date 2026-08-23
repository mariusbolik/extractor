import { describe, expect, it, vi } from 'vitest';
import { runPublicXUserSearch } from './x-user-search-service';

describe('public X user search service', () => {
  it('uses the standard limiter and returns a one-hour cache TTL', async () => {
    const fetcher = vi.fn<typeof fetch>(async () => Response.json({
      code: 200,
      user: {
        type: 'profile', id: '32499999', name: 'Cloudflare', screen_name: 'Cloudflare',
        description: 'The connectivity cloud.', followers: 1, following: 1, statuses: 1,
      },
    }));
    const limit = vi.fn(async () => ({ success: true }));
    const search = await runPublicXUserSearch('cloudflare', 'client', {
      EXTRACT_RATE_LIMITER: { limit },
    } as never, { fetcher });

    expect(search.ttl).toBe(3_600);
    expect(search.result).toMatchObject({ schemaVersion: 1, type: 'feed', source: 'x' });
    expect(search.result.items?.[0]).toMatchObject({ type: 'profile', url: 'https://x.com/Cloudflare' });
    expect(limit).toHaveBeenCalledWith({ key: 'client' });
  });

  it('injects the runtime GetXAPI key only when the anonymous profile source fails', async () => {
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const request = new Request(input);
      const url = new URL(request.url);
      if (url.hostname === 'api.fxtwitter.com') return new Response('Unavailable', { status: 503 });
      expect(url.hostname).toBe('api.getxapi.com');
      expect(url.pathname).toBe('/twitter/user/info');
      expect(request.headers.get('Authorization')).toBe('Bearer runtime-secret');
      return Response.json({
        status: 'success',
        data: { id: '32499999', userName: 'Cloudflare', name: 'Cloudflare' },
      });
    });

    const search = await runPublicXUserSearch('cloudflare', 'client', {
      EXTRACT_RATE_LIMITER: { limit: vi.fn(async () => ({ success: true })) },
      GETX_API_KEY: 'runtime-secret',
    } as never, { fetcher });

    expect(search.result.items?.[0]).toMatchObject({ id: '32499999', url: 'https://x.com/Cloudflare' });
  });
});
