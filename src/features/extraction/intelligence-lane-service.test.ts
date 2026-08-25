import { describe, expect, it, vi } from 'vitest';
import { runPublicIntelligenceLane } from './intelligence-lane-service';

describe('public intelligence lane service', () => {
  it('charges once and returns one independently cacheable catalog lane', async () => {
    const limiter = vi.fn(async () => ({ success: true }));
    const fetcher = vi.fn<typeof fetch>(async () => Response.json([{
      id: 'acme/useful-model', author: 'acme', private: false, likes: 25, downloads: 2_000, trendingScore: 4,
      createdAt: '2026-08-20T10:00:00Z', lastModified: '2026-08-23T10:00:00Z',
    }]));
    const lane = await runPublicIntelligenceLane('client-1', {
      EXTRACT_RATE_LIMITER: { limit: limiter } as unknown as RateLimit,
    }, { source: 'model', sort: 'likes', limit: 1, fetcher });

    expect(limiter).toHaveBeenCalledOnce();
    expect(fetcher).toHaveBeenCalledOnce();
    expect(lane.ttl).toBe(3_600);
    expect(lane.result).toMatchObject({ schemaVersion: 1, source: 'model-search', type: 'feed', attributes: { modelType: 'model', modelSort: 'likes' } });
    expect(lane.result).not.toHaveProperty('method');
  });

  it('does not start lane work after the standard quota is exhausted', async () => {
    const fetcher = vi.fn<typeof fetch>();
    await expect(runPublicIntelligenceLane('client-2', {
      EXTRACT_RATE_LIMITER: { limit: vi.fn(async () => ({ success: false })) } as unknown as RateLimit,
    }, { source: 'model', fetcher })).rejects.toMatchObject({ code: 'rate_limited', status: 429 });
    expect(fetcher).not.toHaveBeenCalled();
  });
});
