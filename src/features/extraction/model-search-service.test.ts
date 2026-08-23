import { describe, expect, it, vi } from 'vitest';
import { ExtractionResponseSchema } from '@webstractor/core';
import { runPublicModelSearch } from './model-search-service';

describe('runPublicModelSearch', () => {
  it('uses the standard limiter and returns a one-hour schema feed', async () => {
    const limiter = vi.fn(async () => ({ success: true }));
    const fetcher = vi.fn<typeof fetch>(async () => Response.json([{
      id: 'acme/signal-model', private: false, likes: 3, downloads: 20,
    }]));
    const search = await runPublicModelSearch('client-1', {
      EXTRACT_RATE_LIMITER: { limit: limiter } as unknown as RateLimit,
    }, { fetcher, query: 'signals', limit: 1 });
    expect(limiter).toHaveBeenCalledOnce();
    expect(fetcher).toHaveBeenCalledOnce();
    expect(search.ttl).toBe(3_600);
    expect(ExtractionResponseSchema.parse(search.result)).toEqual(search.result);
    expect(search.result).toMatchObject({ schemaVersion: 1, type: 'feed', source: 'model-search' });
  });
});
