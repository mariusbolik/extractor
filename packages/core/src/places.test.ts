import { describe, expect, it, vi } from 'vitest';
import { searchPlaces } from './places';
import { ExtractionResponseSchema } from './schema';
import { toPublicExtractionResult } from './types';

const fixture = {
  type: 'FeatureCollection',
  features: [{
    type: 'Feature',
    properties: {
      osm_type: 'W',
      osm_id: 518071791,
      osm_key: 'tourism',
      osm_value: 'attraction',
      name: 'Brandenburg Gate',
      street: 'Pariser Platz',
      housenumber: '1',
      postcode: '10117',
      city: 'Berlin',
      state: 'Berlin',
      country: 'Germany',
      countrycode: 'DE',
      extent: [13.37, 52.52, 13.38, 52.51],
      extra: {
        website: 'https://www.visitberlin.de/en/brandenburg-gate',
        phone: '+49 30 123456',
        opening_hours: '24/7',
      },
    },
    geometry: { type: 'Point', coordinates: [13.3777, 52.5163] },
  }],
};

const listingCard = {
  geometryType: 1,
  geometry: { x: 13.3777, y: 52.5163, bounds: [52.5163, 13.3777, 52.5163, 13.3777] },
  entity: {
    title: 'Brandenburg Gate',
    id: 'ypid:YNTEST123',
    address: 'Pariser Platz 1 · 10117 Berlin',
    imageUrl: 'https://www.bing.com/th?id=OLC.example&pid=Local',
    primaryCategoryName: 'Landmark',
    phone: '+49 30 123456',
    website: 'https://www.visitberlin.de/en/brandenburg-gate',
    openStatus: 'Open',
    openHoursText: 'Open until 10 PM',
    ratingValue: 4.8,
    ratingCount: 120,
  },
  routablePoint: { latitude: 52.5163, longitude: 13.3777 },
};

function listingResponse(card: unknown = listingCard): Response {
  const encoded = JSON.stringify(card).replace(/"/g, '&quot;');
  return new Response(`<ul><li data-entity="${encoded}" href="#"></li></ul>`, {
    headers: { 'Content-Type': 'text/html' },
  });
}

function listingEmpty(): Response {
  return new Response('<ul class="overlay-listings"></ul>', { headers: { 'Content-Type': 'text/html' } });
}

function photonResponse(body: unknown = fixture): Response {
  return new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });
}

function photonOnly(handler: (url: URL, init?: RequestInit) => Response): typeof fetch {
  return async (input, init) => {
    const url = new URL(String(input));
    if (url.hostname.includes('bing.')) return listingEmpty();
    return handler(url, init);
  };
}

describe('place search', () => {
  it('returns provider-neutral listing documents without a catalog prefetch', async () => {
    const fetcher = vi.fn<typeof fetch>(async (input, init) => {
      const url = new URL(String(input));
      expect(url.origin + url.pathname).toBe('https://www.bing.com/maps/overlaybfpr');
      expect(url.searchParams.get('q')).toBe('Brandenburg Gate Berlin');
      expect(url.searchParams.get('FORM')).toBe('MPSRDF');
      expect(url.searchParams.get('count')).toBe('10');
      expect(url.searchParams.has('cp')).toBe(false);
      expect(init?.method).toBe('GET');
      const headers = new Headers(init?.headers);
      expect(headers.has('Cookie')).toBe(false);
      expect(headers.get('User-Agent')).toMatch(/Chrome\//);
      expect(headers.get('Referer')).toBe('https://www.bing.com/maps');
      return listingResponse();
    });

    const result = toPublicExtractionResult(await searchPlaces('Brandenburg Gate Berlin', {
      fetcher,
      limit: 3,
      resultUrl: 'https://webstractor.com/api/places?q=Brandenburg+Gate+Berlin&limit=3&format=json',
    }));

    expect(ExtractionResponseSchema.parse(result)).toEqual(result);
    expect(result).toMatchObject({
      schemaVersion: 1,
      type: 'feed',
      source: 'place-search',
      attributes: {
        feedType: 'place-search',
        query: 'Brandenburg Gate Berlin',
        resultCount: 1,
      },
    });
    expect(result.attributes.attribution).toBeUndefined();
    expect(result.attributes.latitude).toBeUndefined();
    expect(result.items?.[0]).toMatchObject({
      type: 'document',
      title: 'Brandenburg Gate',
      attributes: {
        latitude: 52.5163,
        longitude: 13.3777,
        locality: 'Berlin',
        postalCode: '10117',
        street: 'Pariser Platz 1',
        website: 'https://www.visitberlin.de/en/brandenburg-gate',
        phoneNumber: '+49 30 123456',
        openingHours: 'Open until 10 PM',
        openNow: true,
        openStatus: 'open',
        rating: 4.8,
        ratingScale: 5,
        reviewCount: 120,
        category: 'Landmark',
      },
    });
    expect(result.items?.[0]?.media).toEqual([{
      type: 'image',
      url: 'https://www.bing.com/th?id=OLC.example&pid=Local',
      alt: 'Brandenburg Gate',
    }]);
    expect(result.items?.[0]?.url).toBe('https://www.visitberlin.de/en/brandenburg-gate');
    expect(JSON.stringify(result)).not.toMatch(/openstreetmap/i);
    expect(result).not.toHaveProperty('method');
    expect(JSON.stringify(result)).not.toMatch(/overlaybfpr|photon|tbm=map|google\.com\/search/i);
    expect(fetcher.mock.calls.map((call) => new URL(String(call[0])).hostname)).toEqual([
      'www.bing.com',
    ]);
  });

  it('keeps caller coordinates as a listing bias and skips the catalog', async () => {
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const url = new URL(String(input));
      expect(url.hostname.includes('bing.')).toBe(true);
      expect(url.searchParams.get('cp')).toBe('52.52~13.405');
      expect(url.searchParams.get('lvl')).toBe('14');
      return listingResponse();
    });

    const result = toPublicExtractionResult(await searchPlaces('Brandenburg Gate Berlin', {
      fetcher,
      latitude: 52.52,
      longitude: 13.405,
      limit: 1,
    }));
    expect(result.attributes).toMatchObject({ latitude: 52.52, longitude: 13.405, resultCount: 1 });
    expect(result.attributes.attribution).toBeUndefined();
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it('tries the next public listing host after a rate-limited listing', async () => {
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const url = new URL(String(input));
      expect(url.searchParams.get('q')).toBe('Brandenburg Gate Berlin');
      if (url.hostname === 'www.bing.com') {
        return new Response('Too Many Requests', { status: 429 });
      }
      expect(url.hostname).toBe('www.bing.de');
      return listingResponse();
    });

    const result = await searchPlaces('Brandenburg Gate Berlin', { fetcher, limit: 1 });
    expect(result.method).toBe('place-search-bing');
    expect(result.items?.[0]?.title).toBe('Brandenburg Gate');
    expect(fetcher.mock.calls.map((call) => new URL(String(call[0])).hostname)).toEqual([
      'www.bing.com',
      'www.bing.de',
    ]);
  });

  it('falls back to the catalog when every listing host is rate-limited', async () => {
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const url = new URL(String(input));
      if (url.hostname.includes('bing.')) {
        return new Response('Too Many Requests', { status: 429 });
      }
      expect(url.hostname).toBe('photon.komoot.io');
      return photonResponse();
    });

    const result = toPublicExtractionResult(await searchPlaces('Brandenburg Gate Berlin', { fetcher, limit: 1 }));
    expect(result.attributes.attribution).toBe('© OpenStreetMap contributors');
    expect(result.items?.[0]?.title).toBe('Brandenburg Gate');
    expect(fetcher.mock.calls.map((call) => new URL(String(call[0])).hostname)).toEqual([
      'www.bing.com',
      'www.bing.de',
      'photon.komoot.io',
    ]);
  });

  it('uses the OSM catalog when the primary listing is empty', async () => {
    const fetcher = vi.fn<typeof fetch>(photonOnly((url, init) => {
      expect(url.origin + url.pathname).toBe('https://photon.komoot.io/api/');
      expect(url.searchParams.get('q')).toBe('Brandenburg Gate Berlin');
      expect(url.searchParams.get('limit')).toBe('3');
      expect(url.searchParams.get('lang')).toBe('en');
      expect(init?.method).toBe('GET');
      return new Response(JSON.stringify(fixture), { headers: { 'Content-Type': 'application/json' } });
    }));

    const result = toPublicExtractionResult(await searchPlaces('Brandenburg Gate Berlin', {
      fetcher,
      limit: 3,
      resultUrl: 'https://webstractor.com/api/places?q=Brandenburg+Gate+Berlin&limit=3&format=json',
    }));

    expect(ExtractionResponseSchema.parse(result)).toEqual(result);
    expect(result).toMatchObject({
      schemaVersion: 1,
      type: 'feed',
      source: 'place-search',
      attributes: {
        feedType: 'place-search',
        query: 'Brandenburg Gate Berlin',
        attribution: '© OpenStreetMap contributors',
      },
    });
    expect(result.items?.[0]).toMatchObject({
      type: 'document',
      url: 'https://www.openstreetmap.org/way/518071791',
      title: 'Brandenburg Gate',
      attributes: {
        latitude: 52.5163,
        longitude: 13.3777,
        address: 'Pariser Platz 1, 10117 Berlin, Germany',
        category: 'tourism:attraction',
        countryCode: 'DE',
        street: 'Pariser Platz',
        houseNumber: '1',
        postalCode: '10117',
        locality: 'Berlin',
        region: 'Berlin',
        country: 'Germany',
        boundingBox: [13.37, 52.51, 13.38, 52.52],
        website: 'https://www.visitberlin.de/en/brandenburg-gate',
        phoneNumber: '+49 30 123456',
        openingHours: '24/7',
      },
    });
    expect(result).not.toHaveProperty('method');
    expect(JSON.stringify(result)).not.toContain('photon');
  });

  it('rejects invalid limits and malformed upstream data', async () => {
    await expect(searchPlaces('Berlin', { limit: 11 })).rejects.toMatchObject({ code: 'invalid_request', status: 400 });
    await expect(searchPlaces('Berlin', {
      fetcher: async () => new Response('{}', { headers: { 'Content-Type': 'application/json' } }),
    })).rejects.toMatchObject({ code: 'upstream_error', status: 502 });
  });

  it('forwards localization, country, paired bias, and place type controls', async () => {
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const url = new URL(String(input));
      expect(url.hostname.includes('bing.')).toBe(false);
      expect(url.searchParams.get('lang')).toBe('de-DE');
      expect(url.searchParams.get('countrycode')).toBe('de');
      expect(url.searchParams.get('lat')).toBe('52.52');
      expect(url.searchParams.get('lon')).toBe('13.405');
      expect(url.searchParams.get('layer')).toBe('city');
      return new Response(JSON.stringify(fixture), { headers: { 'Content-Type': 'application/json' } });
    });
    const result = toPublicExtractionResult(await searchPlaces('Berlin', {
      fetcher,
      language: 'de-de',
      country: 'de',
      latitude: 52.52,
      longitude: 13.405,
      type: 'city',
    }));
    expect(result.attributes).toMatchObject({
      language: 'de-DE', country: 'DE', latitude: 52.52, longitude: 13.405,
      placeType: 'city', resultCount: 1,
    });
  });

  it('requires coordinates as a valid pair', async () => {
    await expect(searchPlaces('Berlin', { latitude: 52.52 })).rejects.toMatchObject({ status: 400 });
    await expect(searchPlaces('Berlin', { latitude: -91, longitude: 13 })).rejects.toMatchObject({ status: 400 });
  });

  it('drops connector words so cafe-in-city queries list as a local category', async () => {
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const url = new URL(String(input));
      expect(url.hostname.includes('bing.')).toBe(true);
      expect(url.searchParams.get('q')).toBe('cafe koblenz');
      return listingResponse();
    });

    const result = toPublicExtractionResult(await searchPlaces('cafe in koblenz', { fetcher, limit: 1 }));
    expect(result.attributes.query).toBe('cafe in koblenz');
    expect(result.attributes.attribution).toBeUndefined();
    expect(result.items?.[0]?.title).toBe('Brandenburg Gate');
  });

  it('marks closed listings without inventing a rating', async () => {
    const closed = {
      ...listingCard,
      entity: { ...listingCard.entity, openStatus: 'Closed', openHoursText: '', ratingValue: undefined, ratingCount: undefined },
    };
    const result = await searchPlaces('cafe', { fetcher: async () => listingResponse(closed), limit: 1 });
    expect(result.items?.[0]?.attributes).toMatchObject({ openNow: false, openStatus: 'closed' });
    expect(result.items?.[0]?.attributes.rating).toBeUndefined();
  });

  it('localizes common German categories and orders biased results by distance', async () => {
    const far = fixture.features[0]!;
    const close = {
      ...far,
      properties: { ...far.properties, osm_id: 2, name: 'Nearby bakery' },
      geometry: { type: 'Point', coordinates: [7.831, 50.434] },
    };
    const fetcher = vi.fn<typeof fetch>(photonOnly((url) => {
      expect(url.searchParams.get('q')).toBe('Bäcker');
      return new Response(JSON.stringify({ type: 'FeatureCollection', features: [far, close] }), {
        headers: { 'Content-Type': 'application/json' },
      });
    }));

    const result = toPublicExtractionResult(await searchPlaces('bakery', {
      fetcher,
      country: 'DE',
      latitude: 50.437,
      longitude: 7.825,
    }));

    expect(result.attributes.query).toBe('bakery');
    expect(result.items?.map((item) => item.title)).toEqual(['Nearby bakery', 'Brandenburg Gate']);
  });
});
