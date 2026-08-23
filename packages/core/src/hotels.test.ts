import { describe, expect, it, vi } from 'vitest';
import { searchHotels } from './hotels';
import { ExtractionResponseSchema } from './schema';
import { toPublicExtractionResult, toPublicJsonExtractionResult } from './types';

function wrapped(rpc: string, payload: unknown): Response {
  return new Response(`)]}'\n\n120\n${JSON.stringify([['wrb.fr', rpc, JSON.stringify(payload)]])}`, {
    headers: { 'content-type': 'application/json' },
  });
}

const shell = '<script>window.WIZ_global_data={"FdrFJe":"session","cfb2h":"build"}</script>';
const hotelCard = [
  'The Ritz-Carlton New York, Central Park',
  '/aclk?sa=L&gclid=SECRET',
  '$1,657',
  null,
  634,
  4.6,
  'The Ritz-Carlton New York, Central Park',
  '//www.gstatic.com/travel-hotels/branding/logo.png',
  '',
  [26, 18],
  5,
  false,
  [null, [null, null, null, 'https://adssettings.google.com/aboutthisad']],
  'CgsIqZuXw-DlyfncARAB',
  true,
  'avs=SECRETTOKEN',
  [40.765271999999996, -73.975999],
  null,
  ['$1,657', '$1,657', '$3,314'],
  ['2026-10-01', '2026-10-03', 2],
  [100231600, true, null, 1656.765, 216.01, 1, 1],
  [
    'https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcPhoto',
  ],
];
const listingPayload = [null, null, { '300000000': [null, null, [hotelCard]] }];

const fetcher: typeof fetch = async (input, init) => {
  const url = new URL(String(input));
  if (!init?.method || init.method === 'GET') {
    return new Response(shell, { headers: { 'content-type': 'text/html' } });
  }
  expect(url.pathname).toBe('/_/TravelFrontendUi/data/batchexecute');
  expect(url.searchParams.get('rpcids')).toBe('AtySUc');
  expect(new Headers(init.headers).has('Cookie')).toBe(false);
  return wrapped('AtySUc', listingPayload);
};

describe('public hotel search', () => {
  it('returns anonymous hotel listings as a schema-v1 feed', async () => {
    const result = toPublicExtractionResult(await searchHotels('New York', '2026-10-01', '2026-10-03', { fetcher }));
    expect(ExtractionResponseSchema.parse(result)).toEqual(result);
    expect(result).toMatchObject({
      schemaVersion: 1,
      source: 'hotel-search',
      type: 'feed',
      attributes: {
        feedType: 'hotel-search',
        query: 'New York',
        hotelCheckIn: '2026-10-01',
        hotelCheckOut: '2026-10-03',
        hotelAdults: 2,
        hotelCurrency: 'USD',
        resultCount: 1,
      },
    });
    expect(result.items?.[0]).toMatchObject({
      type: 'document',
      source: 'hotel-search',
      title: 'The Ritz-Carlton New York, Central Park',
      attributes: {
        hotelPrice: 165700,
        hotelCurrency: 'USD',
        hotelPriceDisplay: '$1,657',
        hotelRating: 4.6,
        hotelReviewCount: 634,
        hotelStars: 5,
        latitude: 40.765271999999996,
        longitude: -73.975999,
      },
    });
    expect(result.items?.[0]?.media?.[0]?.url).toContain('encrypted-tbn0.gstatic.com');
    expect(JSON.stringify(result)).not.toContain('method');
    expect(JSON.stringify(result)).not.toMatch(/TravelFrontendUi|AtySUc|gclid|avs=|aclk\?/);
  });

  it('omits booking tokens from public JSON', async () => {
    const json = toPublicJsonExtractionResult(toPublicExtractionResult(await searchHotels('New York', '2026-10-01', '2026-10-03', { fetcher })));
    expect(JSON.stringify(json)).not.toMatch(/SECRET|gclid|avs=|TravelFrontendUi/);
    expect(json.items?.[0]?.url).toContain('/v1/hotels');
  });

  it('parses the longer hotel-entry layout used by the travel listing RPC', async () => {
    const structured = [
      null,
      'Hotel Beacon',
      [[40.7808, -73.9814]],
      ['4-star hotel'],
      null,
      ['https://encrypted-tbn0.gstatic.com/images?q=tbn:structured'],
      [null, [[189, 0], null, null, 'USD'], [null, [null, null, null, null, 189]]],
      [[4.4]],
      ...Array.from({ length: 12 }, () => null),
      'CgsIqZuXw-DlyfncARAB',
    ];
    const listingFetcher: typeof fetch = async (_input, init) => {
      if (!init?.method || init.method === 'GET') {
        return new Response(shell, { headers: { 'content-type': 'text/html' } });
      }
      return wrapped('AtySUc', [null, null, { '300000000': [null, null, [structured]] }]);
    };

    const result = toPublicExtractionResult(await searchHotels('New York', '2026-10-01', '2026-10-03', {
      fetcher: listingFetcher,
    }));
    expect(result.items?.[0]).toMatchObject({
      title: 'Hotel Beacon',
      id: 'CgsIqZuXw-DlyfncARAB',
      attributes: {
        hotelPrice: 18900,
        hotelCurrency: 'USD',
        hotelRating: 4.4,
        hotelStars: 4,
        latitude: 40.7808,
        longitude: -73.9814,
      },
    });
    expect(JSON.stringify(result)).not.toMatch(/TravelFrontendUi|AtySUc/);
  });

  it('tries the next public travel host after a rate-limited listing', async () => {
    const listingFetcher = vi.fn<typeof fetch>(async (input, init) => {
      const url = new URL(String(input));
      if (!init?.method || init.method === 'GET') {
        return new Response(shell, { headers: { 'content-type': 'text/html' } });
      }
      if (url.hostname === 'www.google.com') {
        return new Response('Too Many Requests', { status: 429 });
      }
      expect(url.origin).toBe('https://www.google.de');
      return wrapped('AtySUc', listingPayload);
    });

    const result = await searchHotels('New York', '2026-10-01', '2026-10-03', { fetcher: listingFetcher });
    expect(result.items?.[0]?.title).toBe('The Ritz-Carlton New York, Central Park');
    expect(listingFetcher.mock.calls.some((call) => new URL(String(call[0])).hostname === 'www.google.de')).toBe(true);
  });

  it('rejects inverted stay dates and invalid limits', async () => {
    await expect(searchHotels('New York', '2026-10-03', '2026-10-01', { fetcher })).rejects.toMatchObject({
      code: 'invalid_request',
      status: 400,
    });
    await expect(searchHotels('New York', '2026-10-01', '2026-10-03', { fetcher, limit: 21 })).rejects.toMatchObject({
      code: 'invalid_request',
      status: 400,
    });
  });
});
