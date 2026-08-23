import { describe, expect, it, vi } from 'vitest';
import { ExtractionResponseSchema } from '@webstractor/core';
import { runPublicHotelSearch } from './hotel-search-service';

const shell = '<script>window.WIZ_global_data={"FdrFJe":"session","cfb2h":"build"}</script>';
const hotelCard = [
  'Example Hotel', '/aclk?sa=L', '$199', null, 12, 4.2, 'Example Hotel', '', '', [], 3, false,
  [], 'id', true, 'avs=x', [40.7, -74.0], null, ['$199'], ['2026-10-01', '2026-10-03', 2],
  [1, true, null, 199, 99, 1, 1], ['https://encrypted-tbn0.gstatic.com/images?q=tbn:photo'],
];

describe('runPublicHotelSearch', () => {
  it('charges one standard request on a cache miss and returns a one-hour schema feed', async () => {
    const limit = vi.fn(async ({ key }: { key: string }) => ({ success: key === 'client-1' }));
    const fetcher = vi.fn<typeof fetch>(async (_input, init) => {
      if (!init?.method || init.method === 'GET') {
        return new Response(shell, { headers: { 'content-type': 'text/html' } });
      }
      return new Response(`)]}'\n\n120\n${JSON.stringify([['wrb.fr', 'AtySUc', JSON.stringify([null, null, { '300000000': [null, null, [hotelCard]] }])]])}`, {
        headers: { 'content-type': 'application/json' },
      });
    });

    const search = await runPublicHotelSearch('New York', '2026-10-01', '2026-10-03', 'client-1', {
      EXTRACT_RATE_LIMITER: { limit } as unknown as RateLimit,
    }, { fetcher, resultUrl: 'https://api.webstractor.com/v1/hotels?q=New+York' });

    expect(limit).toHaveBeenCalledOnce();
    expect(search.ttl).toBe(3_600);
    expect(ExtractionResponseSchema.parse(search.result)).toEqual(search.result);
    expect(search.result).toMatchObject({ schemaVersion: 1, source: 'hotel-search', type: 'feed' });
    expect(search.result).not.toHaveProperty('method');
  });

  it('stops before upstream work when the shared quota is exhausted', async () => {
    const fetcher = vi.fn<typeof fetch>();
    await expect(runPublicHotelSearch('New York', '2026-10-01', '2026-10-03', 'client-2', {
      EXTRACT_RATE_LIMITER: { limit: vi.fn(async () => ({ success: false })) } as unknown as RateLimit,
    }, { fetcher })).rejects.toMatchObject({ code: 'rate_limited', status: 429 });
    expect(fetcher).not.toHaveBeenCalled();
  });
});
