import { describe, expect, it } from 'vitest';
import { autocompleteFlightLocations, searchFlights } from './flights';
import { toPublicExtractionResult, toPublicJsonExtractionResult } from './types';

function wrapped(rpc: string | null, payload: unknown): Response {
  return new Response(`)]}'\n\n120\n${JSON.stringify([['wrb.fr', rpc, JSON.stringify(payload)]])}`, { headers: { 'content-type': 'application/json' } });
}

const shell = '<script>window.WIZ_global_data={"FdrFJe":"session","cfb2h":"build"}</script>';
const airportPayload = [[
  [3, 'Berlin', 'Berlin', 'Capital of Germany', '/m/0156q'],
  [[1, 'Berlin Brandenburg Airport', 'Berlin', null, '/m/0156q', 'BER'], '18 km'],
]];
const destinationAirportPayload = [[[1, 'John F. Kennedy International Airport', 'New York', null, '/m/0p1l2', 'JFK'], '24 km']];
const segment = [null, null, null, 'BER', 'Berlin Brandenburg Airport', 'John F. Kennedy International Airport', 'JFK', null, [8, 30], null, [11, 0], 510, null, 1, null, [], 1, 'Airbus A330', null, false, [2026, 10, 15], [2026, 10, 15], ['AB', '123', null, 'Air Best']];
const itinerary = ['AB', ['Air Best'], [segment], 'BER', [2026, 10, 15], [8, 30], 'JFK', [2026, 10, 15], [11, 0], 510, null, null, false, [], null, null, []];
const shoppingPayload = [null, null, [[[itinerary, [[null, 250]], null, false, [], [], false, [], null, [[1]], false]]], [[]]];

const fetcher: typeof fetch = async (input, init) => {
  const url = new URL(String(input));
  if (init?.method === 'GET') return new Response(shell, { headers: { 'content-type': 'text/html' } });
  if (url.searchParams.get('rpcids') === 'H028ib') {
    const query = String(init?.body);
    return wrapped('H028ib', query.includes('JFK') ? destinationAirportPayload : airportPayload);
  }
  return wrapped(null, shoppingPayload);
};

describe('public flight search', () => {
  it('returns anonymous airport autocomplete as a schema-v1 feed', async () => {
    const result = toPublicExtractionResult(await autocompleteFlightLocations('ber', { fetcher }));
    expect(result).toMatchObject({ schemaVersion: 1, source: 'flight-search', type: 'feed', attributes: { feedType: 'flight-autocomplete', resultCount: 2 } });
    expect(result.items?.[1]).toMatchObject({ type: 'document', attributes: { flightAirportCode: 'BER', flightLocationType: 'airport' } });
    expect(JSON.stringify(result)).not.toContain('method');
  });

  it('normalizes public shopping results without leaking its transport', async () => {
    const result = toPublicExtractionResult(await searchFlights('BER', 'JFK', '2026-10-15', { fetcher, currency: 'USD' }));
    expect(result).toMatchObject({ schemaVersion: 1, source: 'flight-search', type: 'feed', attributes: { flightTrip: 'one-way', flightCurrency: 'USD', resultCount: 1 } });
    expect(result.items?.[0]).toMatchObject({ type: 'document', attributes: { flightPrice: 25000, flightCurrency: 'USD', flightStopCount: 0, flightSlices: [{ originCode: 'BER', destinationCode: 'JFK', segments: [{ flightNumber: 'AB123', aircraft: 'Airbus A330' }] }] } });
    const json = toPublicJsonExtractionResult(result);
    expect(JSON.stringify(json)).not.toContain('method');
    expect(JSON.stringify(json.items?.[0])).not.toContain('content');
  });

  it('retries one transient malformed flight frame', async () => {
    let shoppingAttempts = 0;
    const retryingFetcher: typeof fetch = async (input, init) => {
      const url = new URL(String(input));
      if (init?.method === 'GET') return new Response(shell, { headers: { 'content-type': 'text/html' } });
      if (url.searchParams.get('rpcids') === 'H028ib') {
        const query = String(init?.body);
        return wrapped('H028ib', query.includes('JFK') ? destinationAirportPayload : airportPayload);
      }
      shoppingAttempts += 1;
      return shoppingAttempts === 1 ? new Response(")]}'\n\n0\n[]") : wrapped(null, shoppingPayload);
    };

    const result = await searchFlights('BER', 'JFK', '2026-10-15', { fetcher: retryingFetcher, currency: 'USD' });
    expect(result.items).toHaveLength(1);
    expect(shoppingAttempts).toBe(2);
  });

  it('retries the complete anonymous flow through a public regional edge', async () => {
    const origins: string[] = [];
    const alternateFetcher: typeof fetch = async (input, init) => {
      const url = new URL(String(input));
      origins.push(url.origin);
      if (init?.method === 'GET') return new Response(shell, { headers: { 'content-type': 'text/html' } });
      if (url.searchParams.get('rpcids') === 'H028ib') {
        const query = String(init?.body);
        return wrapped('H028ib', query.includes('JFK') ? destinationAirportPayload : airportPayload);
      }
      return url.origin === 'https://www.google.co.uk' ? wrapped(null, shoppingPayload) : new Response(")]}'\n\n0\n[]");
    };

    const result = await searchFlights('BER', 'JFK', '2026-10-15', { fetcher: alternateFetcher, currency: 'USD' });
    expect(result.items).toHaveLength(1);
    expect(origins).toContain('https://www.google.com');
    expect(origins).toContain('https://www.google.de');
    expect(origins).toContain('https://www.google.co.uk');
  });

  it('uses the public current-browser representation without account state', async () => {
    const userAgents: string[] = [];
    const headerFetcher: typeof fetch = async (input, init) => {
      const headers = new Headers(init?.headers);
      userAgents.push(headers.get('user-agent') ?? '');
      const url = new URL(String(input));
      if (init?.method === 'GET') return new Response(shell, { headers: { 'content-type': 'text/html' } });
      if (url.searchParams.get('rpcids') === 'H028ib') {
        const query = String(init?.body);
        return wrapped('H028ib', query.includes('JFK') ? destinationAirportPayload : airportPayload);
      }
      return wrapped(null, shoppingPayload);
    };

    await searchFlights('BER', 'JFK', '2026-10-15', { fetcher: headerFetcher, currency: 'USD' });
    expect(userAgents.every((agent) => /Chrome\/140/.test(agent))).toBe(true);
  });

  it('falls back to a date-level fare without inventing an itinerary', async () => {
    const fallbackFetcher: typeof fetch = async (input, init) => {
      const url = new URL(String(input));
      if (url.origin === 'https://soar.flights') {
        expect(Object.fromEntries(url.searchParams)).toMatchObject({ origin: 'BER', destination: 'JFK', start: '2026-10-15', end: '2026-10-15', cabin: 'economy' });
        return new Response(JSON.stringify({ prices: [{ date: '2026-10-15', amount: 785, amount_per_passenger: 785, currency: 'USD', price_kind: 'exact', expires_at: '2026-12-01T00:00:00Z' }] }), { headers: { 'content-type': 'application/json' } });
      }
      if (init?.method === 'GET') return new Response(shell, { headers: { 'content-type': 'text/html' } });
      if (url.searchParams.get('rpcids') === 'H028ib') {
        const query = String(init?.body);
        return wrapped('H028ib', query.includes('JFK') ? destinationAirportPayload : airportPayload);
      }
      return wrapped(null, []);
    };

    const result = toPublicExtractionResult(await searchFlights('BER', 'JFK', '2026-10-15', { fetcher: fallbackFetcher, currency: 'EUR' }));
    expect(result).toMatchObject({ schemaVersion: 1, source: 'flight-search', type: 'feed', attributes: { flightResultType: 'date-price', flightCurrency: 'USD', resultCount: 1 } });
    expect(result.items?.[0]).toMatchObject({ type: 'document', attributes: { flightPrice: 78500, flightCurrency: 'USD', flightResultType: 'date-price' } });
    expect(result.items?.[0]?.attributes.flightSlices).toBeUndefined();
    expect(JSON.stringify(toPublicJsonExtractionResult(result))).not.toContain('soar.flights');
  });
});
