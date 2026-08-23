import { describe, expect, it, vi } from 'vitest';
import { runPublicPlaceSearch } from './place-search-service';

describe('runPublicPlaceSearch', () => {
  it('charges the standard limiter and returns a one-hour schema feed', async () => {
    const limit = vi.fn(async () => ({ success: true }));
    const fetcher = vi.fn<typeof fetch>(async () => new Response(JSON.stringify({ features: [] }), {
      headers: { 'Content-Type': 'application/json' },
    }));
    const search = await runPublicPlaceSearch('Berlin', 'client-1', {
      EXTRACT_RATE_LIMITER: { limit } as unknown as RateLimit,
    }, { fetcher, resultUrl: 'https://webstractor.com/api/places?q=Berlin' });

    expect(limit).toHaveBeenCalledOnce();
    expect(search.ttl).toBe(3_600);
    expect(search.result).toMatchObject({ schemaVersion: 1, source: 'place-search', type: 'feed' });
    expect(search.result).not.toHaveProperty('method');
  });

  it('caches a catalog fallback briefly when the map listing is rate-limited', async () => {
    const fixture = {
      type: 'FeatureCollection',
      features: [{
        type: 'Feature',
        properties: { name: 'Cafe Hahn', osm_type: 'N', osm_id: 1 },
        geometry: { type: 'Point', coordinates: [7.55, 50.34] },
      }],
    };
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const url = new URL(String(input));
      if (url.hostname === 'photon.komoot.io') {
        return new Response(JSON.stringify(fixture), { headers: { 'Content-Type': 'application/json' } });
      }
      return new Response('Too Many Requests', { status: 429 });
    });
    const search = await runPublicPlaceSearch('cafe koblenz', 'client-3', {
      EXTRACT_RATE_LIMITER: { limit: vi.fn(async () => ({ success: true })) } as unknown as RateLimit,
    }, { fetcher, resultUrl: 'https://webstractor.com/api/places?q=cafe+koblenz' });
    expect(search.ttl).toBe(120);
    expect(search.result.attributes.attribution).toBe('© OpenStreetMap contributors');
  });
});
