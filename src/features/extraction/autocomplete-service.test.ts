import { describe, expect, it, vi } from 'vitest';
import { ExtractionResponseSchema } from '@webstractor/core';
import { runPublicAutocomplete } from './autocomplete-service';

describe('runPublicAutocomplete', () => {
  it('charges one standard request on a cache miss and returns a one-hour schema feed', async () => {
    const limit = vi.fn(async ({ key }: { key: string }) => ({ success: key === 'client-1' }));
    const fetcher = vi.fn<typeof fetch>(async () => new Response(
      JSON.stringify(['cloudflare', ['cloudflare workers', 'cloudflare pages']]),
      { headers: { 'Content-Type': 'application/json' } },
    ));

    const autocomplete = await runPublicAutocomplete('cloudflare', 'client-1', {
      EXTRACT_RATE_LIMITER: { limit } as unknown as RateLimit,
    }, { fetcher, resultUrl: 'https://webstractor.com/api/autocomplete?q=cloudflare' });

    expect(limit).toHaveBeenCalledOnce();
    expect(fetcher).toHaveBeenCalledOnce();
    expect(autocomplete.ttl).toBe(3_600);
    expect(ExtractionResponseSchema.parse(autocomplete.result)).toEqual(autocomplete.result);
    expect(autocomplete.result).toMatchObject({ schemaVersion: 1, source: 'autocomplete', type: 'feed' });
    expect(autocomplete.result).not.toHaveProperty('method');
  });

  it('stops before upstream work when the shared quota is exhausted', async () => {
    const fetcher = vi.fn<typeof fetch>();
    await expect(runPublicAutocomplete('example', 'client-2', {
      EXTRACT_RATE_LIMITER: {
        limit: vi.fn(async () => ({ success: false })),
      } as unknown as RateLimit,
    }, { fetcher })).rejects.toMatchObject({ code: 'rate_limited', status: 429 });
    expect(fetcher).not.toHaveBeenCalled();
  });
});
