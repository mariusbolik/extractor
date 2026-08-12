import { describe, expect, it, vi } from 'vitest';
import { runPublicXSearch } from './x-search-service';

describe('public X search service', () => {
  it('uses the standard limiter and returns a one-hour cache TTL', async () => {
    const fetcher = vi.fn<typeof fetch>(async () => Response.json({
      code: 200,
      results: [{
        id: '123',
        url: 'https://x.com/example/status/123',
        text: 'Example public post',
        created_at: '2026-08-12T12:00:00Z',
        author: { name: 'Example', screen_name: 'example' },
      }],
    }));
    const limit = vi.fn(async () => ({ success: true }));
    const search = await runPublicXSearch('example', 'client', {
      EXTRACT_RATE_LIMITER: { limit },
    } as never, { fetcher });

    expect(search.ttl).toBe(3_600);
    expect(search.result).toMatchObject({ schemaVersion: 1, type: 'feed', source: 'x' });
    expect(limit).toHaveBeenCalledWith({ key: 'client' });
  });
});
