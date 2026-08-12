import { describe, expect, it, vi } from 'vitest';
import { runPublicXUserSearch } from './x-user-search-service';

describe('public X user search service', () => {
  it('uses the standard limiter and returns a one-hour cache TTL', async () => {
    const fetcher = vi.fn<typeof fetch>(async () => Response.json({
      code: 200,
      users: [{
        id: '32499999',
        name: 'Cloudflare',
        screen_name: 'Cloudflare',
        description: 'The connectivity cloud.',
      }],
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
});
