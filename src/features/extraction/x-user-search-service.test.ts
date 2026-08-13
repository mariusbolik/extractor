import { describe, expect, it, vi } from 'vitest';
import { runPublicXUserSearch } from './x-user-search-service';

describe('public X user search service', () => {
  it('uses the standard limiter and returns a one-hour cache TTL', async () => {
    const xGuestFetcher = vi.fn<typeof fetch>(async () => Response.json({
      data: {
        user: {
          result: {
            __typename: 'User',
            rest_id: '32499999',
            core: { name: 'Cloudflare', screen_name: 'Cloudflare' },
            profile_bio: { description: 'The connectivity cloud.' },
          },
        },
      },
    }));
    const limit = vi.fn(async () => ({ success: true }));
    const search = await runPublicXUserSearch('cloudflare', 'client', {
      EXTRACT_RATE_LIMITER: { limit },
    } as never, { xGuestFetcher });

    expect(search.ttl).toBe(3_600);
    expect(search.result).toMatchObject({ schemaVersion: 1, type: 'feed', source: 'x' });
    expect(search.result.items?.[0]).toMatchObject({ type: 'profile', url: 'https://x.com/Cloudflare' });
    expect(limit).toHaveBeenCalledWith({ key: 'client' });
  });
});
