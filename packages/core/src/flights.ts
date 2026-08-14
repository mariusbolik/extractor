import { ExtractionError } from './errors';
import { fetchPublicFormPost, fetchPublicPage } from './fetch';
import { stableSearchId } from './identity';
import { escapeMarkdown } from './markdown';
import { normalizeCountryCode, normalizeLanguageTag } from './options';
import type { ExtractedItem, ExtractionResult, FlightSearchDependencies, FlightSegment, FlightSlice } from './types';

const GOOGLE_ORIGIN = 'https://www.google.com';
const ALTERNATE_GOOGLE_ORIGIN = 'https://www.google.de';
const SECOND_ALTERNATE_GOOGLE_ORIGIN = 'https://www.google.co.uk';
const PRICE_CALENDAR_URL = 'https://soar.flights/api/price-calendar';
const MAX_RESULTS = 30;
const MAX_AUTOCOMPLETE_RESULTS = 10;
const FLIGHT_REQUEST_ATTEMPTS = 2;
// The public flight representation serves current-browser responses. This is
// deliberately a generic browser identifier: it carries no user identity,
// cookies, visitor token, or account state.
const FLIGHT_USER_AGENT = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
const CURRENCY_ZERO_DECIMAL = new Set(['BIF', 'CLP', 'DJF', 'GNF', 'JPY', 'KMF', 'KRW', 'MGA', 'PYG', 'RWF', 'UGX', 'VND', 'VUV', 'XAF', 'XOF', 'XPF']);
function flightFormHeaders(origin: string): Record<string, string> {
  return { 'User-Agent': FLIGHT_USER_AGENT, Origin: origin, Referer: `${origin}/travel/flights?hl=en`, 'X-Same-Domain': '1' };
}

type FlightShell = { sid: string; build: string; origin: string };
type FlightLocation = { id: string; title: string; locality: string; description: string; type: 'city' | 'airport' | 'station'; code?: string };
type CalendarPrice = { date: string; amount: number; currency: string };

function text(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number' ? String(value).replace(/\s+/g, ' ').trim() : '';
}

function positiveInteger(value: number | undefined, fallback: number, name: string, maximum: number): number {
  const resolved = value ?? fallback;
  if (!Number.isInteger(resolved) || resolved < 1 || resolved > maximum) throw new ExtractionError('invalid_request', `${name} must be an integer from 1 to ${maximum}.`, 400);
  return resolved;
}

function date(value: string, name: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(`${value}T12:00:00Z`))) {
    throw new ExtractionError('invalid_request', `${name} must be an ISO date (YYYY-MM-DD).`, 400);
  }
  return value;
}

function publicUrl(value: string | undefined, fallback: string): string {
  if (!value) return fallback;
  try { return new URL(value).toString(); } catch { return fallback; }
}

function isAirportCode(value: string): boolean {
  return /^[A-Z]{3}$/.test(value);
}

function priceInMinorUnits(amount: number, currency: string): number {
  return Math.round(amount * (CURRENCY_ZERO_DECIMAL.has(currency) ? 1 : 100));
}

function localDateTime(day: unknown, time: unknown): string {
  const dateParts = Array.isArray(day) ? day.map(Number) : [];
  const timeParts = Array.isArray(time) ? time.map(Number) : [];
  if (dateParts.length !== 3 || timeParts.length !== 2 || ![...dateParts, ...timeParts].every(Number.isFinite)) return '';
  return `${dateParts[0]}-${String(dateParts[1]).padStart(2, '0')}-${String(dateParts[2]).padStart(2, '0')}T${String(timeParts[0]).padStart(2, '0')}:${String(timeParts[1]).padStart(2, '0')}`;
}

function wrappedPayload(body: string): unknown {
  const frames = body.split(/\r?\n/).filter((line) => line.startsWith('[')).flatMap((line) => {
    try { return [JSON.parse(line)]; } catch { return []; }
  });
  for (const frame of frames) {
    if (!Array.isArray(frame)) continue;
    for (const row of frame) {
      if (Array.isArray(row) && row[0] === 'wrb.fr' && typeof row[2] === 'string') {
        try { return JSON.parse(row[2]); } catch { break; }
      }
    }
  }
  throw new ExtractionError('upstream_error', 'Flight search returned an unexpected response.', 502);
}

function retryableFlightError(error: unknown): boolean {
  return error instanceof ExtractionError &&
    (error.code === 'timeout' ||
      (error.code === 'upstream_error' && !error.message.includes('HTTP 429')));
}

/**
 * The public flight service occasionally acknowledges a request with an empty
 * or incomplete frame. Retrying that transient transport failure once keeps
 * the adapter deterministic without widening its request surface.
 */
async function flightPayload(url: URL, fReq: string, fetcher: typeof fetch): Promise<unknown> {
  let lastError: unknown;
  for (let attempt = 0; attempt < FLIGHT_REQUEST_ATTEMPTS; attempt += 1) {
    try {
      const response = await fetchPublicFormPost(url, new URLSearchParams({ 'f.req': fReq }), fetcher, flightFormHeaders(url.origin));
      return wrappedPayload(response.body);
    } catch (error) {
      lastError = error;
      if (!retryableFlightError(error) || attempt === FLIGHT_REQUEST_ATTEMPTS - 1) throw error;
      await new Promise<void>((resolve) => setTimeout(resolve, 250));
    }
  }
  throw lastError;
}

async function flightShell(fetcher: typeof fetch, origin = GOOGLE_ORIGIN): Promise<FlightShell> {
  const page = await fetchPublicPage(new URL('/travel/flights?hl=en', origin), fetcher, 'text/html, */*;q=0.1', { 'User-Agent': FLIGHT_USER_AGENT });
  const sid = page.body.match(/"FdrFJe":"([^"]+)"/)?.[1];
  const build = page.body.match(/"cfb2h":"([^"]+)"/)?.[1];
  if (!sid || !build) throw new ExtractionError('upstream_error', 'Flight search is temporarily unavailable.', 502);
  return { sid, build, origin };
}

function requestUrl(shell: FlightShell, language: string, country: string, currency?: string, rpcId?: string): URL {
  const url = new URL(rpcId
    ? '/_/FlightsFrontendUi/data/batchexecute'
    : '/_/FlightsFrontendUi/data/travel.frontend.flights.FlightsFrontendService/GetShoppingResults', shell.origin);
  if (rpcId) url.searchParams.set('rpcids', rpcId);
  if (rpcId) url.searchParams.set('source-path', '/travel/flights');
  url.searchParams.set('f.sid', shell.sid);
  url.searchParams.set('bl', shell.build);
  url.searchParams.set('hl', language.split('-')[0] || 'en');
  url.searchParams.set('gl', country);
  url.searchParams.set('soc-app', '162');
  url.searchParams.set('soc-platform', '1');
  url.searchParams.set('soc-device', '1');
  url.searchParams.set('rt', 'c');
  if (currency) url.searchParams.set('curr', currency);
  return url;
}

async function locationOptions(query: string, shell: FlightShell, language: string, country: string, fetcher: typeof fetch): Promise<FlightLocation[]> {
  const rpc = 'H028ib';
  const fReq = JSON.stringify([[[rpc, JSON.stringify([query, [1, 2, 3, 5], null, [2], 1]), null, 'generic']]]);
  const payload = await flightPayload(requestUrl(shell, language, country, undefined, rpc), fReq, fetcher);
  const results: FlightLocation[] = [];
  const seen = new Set<string>();
  const walk = (value: unknown): void => {
    if (!Array.isArray(value)) return;
    const id = text(value[4]);
    const title = text(value[1]);
    const locality = text(value[2]);
    const code = text(value[5]).toUpperCase();
    if (/^\/m\//.test(id) && title) {
      const type: FlightLocation['type'] = /^[A-Z]{3}$/.test(code) ? 'airport' : value[0] === 5 ? 'station' : 'city';
      const key = `${id}:${code}:${title}`;
      if (!seen.has(key)) {
        seen.add(key);
        results.push({ id, title, locality, description: text(value[3]), type, ...(type === 'airport' ? { code } : {}) });
      }
    }
    for (const item of value) walk(item);
  };
  walk(payload);
  return results.slice(0, MAX_AUTOCOMPLETE_RESULTS);
}

function locationScore(candidate: FlightLocation, query: string): number {
  const normalized = query.trim().toLocaleLowerCase('en-US');
  if (candidate.code?.toLowerCase() === normalized) return 100;
  if (candidate.title.toLocaleLowerCase('en-US') === normalized) return 90;
  if (candidate.locality.toLocaleLowerCase('en-US') === normalized) return 80;
  return candidate.type === 'airport' ? 30 : 20;
}

async function resolveLocation(query: string, shell: FlightShell, language: string, country: string, fetcher: typeof fetch): Promise<FlightLocation> {
  const options = await locationOptions(query, shell, language, country, fetcher);
  const result = [...options].sort((left, right) => locationScore(right, query) - locationScore(left, query))[0];
  if (!result) throw new ExtractionError('not_found', `No airport or city matched ${JSON.stringify(query)}.`, 404);
  return result;
}

function parseSegment(value: unknown): FlightSegment | null {
  if (!Array.isArray(value)) return null;
  const originCode = text(value[3]).toUpperCase();
  const destinationCode = text(value[6]).toUpperCase();
  const originName = text(value[4]);
  const destinationName = text(value[5]);
  const departureLocal = localDateTime(value[20], value[8]);
  const arrivalLocal = localDateTime(value[21], value[10]);
  const durationMinutes = Number(value[11]);
  if (!/^[A-Z]{3}$/.test(originCode) || !/^[A-Z]{3}$/.test(destinationCode) || !originName || !destinationName || !departureLocal || !arrivalLocal || !Number.isFinite(durationMinutes) || durationMinutes < 0) return null;
  const carrier = Array.isArray(value[22]) ? value[22] : [];
  const operatingCarriers = Array.isArray(value[16]) ? value[16].map((entry) => Array.isArray(entry) ? text(entry[3]) || text(entry[0]) : '').filter(Boolean) : [];
  return {
    originCode, originName, destinationCode, destinationName, departureLocal, arrivalLocal, durationMinutes,
    ...(text(carrier[3]) ? { marketingCarrier: text(carrier[3]) } : {}),
    ...(text(carrier[0]) ? { marketingCarrierCode: text(carrier[0]).toUpperCase() } : {}),
    ...(text(carrier[1]) ? { flightNumber: `${text(carrier[0]).toUpperCase()}${text(carrier[1])}` } : {}),
    ...(operatingCarriers.length ? { operatingCarriers } : {}),
    ...(text(value[17]) ? { aircraft: text(value[17]) } : {}),
  };
}

type ParsedOffer = { slice: FlightSlice; price?: number; priceDisplay?: string; airlines: string[] };

function parseOffer(value: unknown, currency: string): ParsedOffer | null {
  if (!Array.isArray(value) || !Array.isArray(value[0])) return null;
  const itinerary = value[0];
  const segments = (Array.isArray(itinerary[2]) ? itinerary[2] : []).map(parseSegment).filter((segment): segment is FlightSegment => segment !== null);
  const originCode = text(itinerary[3]).toUpperCase();
  const destinationCode = text(itinerary[6]).toUpperCase();
  const departureLocal = localDateTime(itinerary[4], itinerary[5]);
  const arrivalLocal = localDateTime(itinerary[7], itinerary[8]);
  const durationMinutes = Number(itinerary[9]);
  if (!segments.length || !/^[A-Z]{3}$/.test(originCode) || !/^[A-Z]{3}$/.test(destinationCode) || !departureLocal || !arrivalLocal || !Number.isFinite(durationMinutes)) return null;
  const priceMajor = Number(Array.isArray(value[1]) && Array.isArray(value[1][0]) ? value[1][0][1] : NaN);
  const price = Number.isFinite(priceMajor) && priceMajor >= 0 ? priceInMinorUnits(priceMajor, currency) : undefined;
  const layovers = (Array.isArray(itinerary[13]) ? itinerary[13] : []).map((layover) => Array.isArray(layover) ? text(layover[4]) || text(layover[1]) : '').filter(Boolean);
  const airlines = [...new Set([text(itinerary[1]?.[0]), ...segments.map((segment) => segment.marketingCarrier ?? '')].filter(Boolean))];
  const slice: FlightSlice = { originCode, destinationCode, departureLocal, arrivalLocal, durationMinutes, stopCount: Math.max(0, segments.length - 1), ...(layovers.length ? { layovers } : {}), segments };
  const priceDisplay = price === undefined ? '' : `${currency} ${priceMajor.toLocaleString('en-US')}`;
  return {
    slice,
    ...(price === undefined ? {} : { price, priceDisplay }),
    airlines,
  };
}

function offerRows(payload: unknown, origin?: string, destination?: string): unknown[] {
  const rows: unknown[] = [];
  const seen = new Set<unknown>();
  const isOffer = (value: unknown): value is unknown[] => {
    if (!Array.isArray(value) || !Array.isArray(value[0])) return false;
    const itinerary = value[0];
    return Array.isArray(itinerary[2]) && itinerary[2].length > 0 &&
      (origin === undefined || text(itinerary[3]).toUpperCase() === origin) &&
      (destination === undefined || text(itinerary[6]).toUpperCase() === destination);
  };
  if (Array.isArray(payload)) {
    for (const section of [payload[2], payload[3]]) {
      if (Array.isArray(section) && Array.isArray(section[0])) {
        for (const row of section[0]) if (isOffer(row)) rows.push(row);
      }
    }
  }
  const walk = (value: unknown): void => {
    if (!Array.isArray(value) || seen.has(value)) return;
    seen.add(value);
    if (isOffer(value)) {
      if (!rows.includes(value)) rows.push(value);
      return;
    }
    for (const child of value) walk(child);
  };
  walk(payload);
  return rows;
}

function itemFromOffer(offer: ParsedOffer, currency: string, url: string, index: number): ExtractedItem {
  const { slice, price, priceDisplay, airlines } = offer;
  const title = `${slice.originCode} → ${slice.destinationCode} · ${slice.departureLocal.slice(11)}–${slice.arrivalLocal.slice(11)}`;
  const content = [
    `## ${escapeMarkdown(title)}`,
    priceDisplay ? `Price: ${escapeMarkdown(priceDisplay)}` : '',
    `Duration: ${slice.durationMinutes} minutes · ${slice.stopCount} stop${slice.stopCount === 1 ? '' : 's'}`,
    airlines.length ? `Airlines: ${escapeMarkdown(airlines.join(', '))}` : '',
    ...slice.segments.map((segment) => `- ${segment.originCode} ${segment.departureLocal.slice(11)} → ${segment.destinationCode} ${segment.arrivalLocal.slice(11)}${segment.marketingCarrier ? ` · ${segment.marketingCarrier}` : ''}${segment.flightNumber ? ` ${segment.flightNumber}` : ''}`),
  ].filter(Boolean).join('\n\n');
  return {
    type: 'document', source: 'flight-search', id: `flight-${index + 1}`, url: `${url}#offer-${index + 1}`,
    title, author: null, publishedAt: null, content, media: [],
    attributes: {
      ...(price === undefined ? {} : { flightPrice: price, flightCurrency: currency, flightPriceDisplay: priceDisplay }),
      flightResultType: 'itinerary',
      flightDurationMinutes: slice.durationMinutes, flightStopCount: slice.stopCount, ...(airlines.length ? { flightAirlines: airlines } : {}), flightSlices: [slice],
    },
  };
}

function itemFromRoundTrip(outbound: ParsedOffer, inbound: ParsedOffer, currency: string, url: string, index: number): ExtractedItem {
  const slices = [outbound.slice, inbound.slice];
  const price = inbound.price ?? outbound.price;
  const priceDisplay = inbound.priceDisplay ?? outbound.priceDisplay;
  const airlines = [...new Set([...outbound.airlines, ...inbound.airlines])];
  const title = `${outbound.slice.originCode} ↔ ${outbound.slice.destinationCode} · ${outbound.slice.departureLocal.slice(5, 10)}–${inbound.slice.departureLocal.slice(5, 10)}`;
  const content = [
    `## ${escapeMarkdown(title)}`,
    priceDisplay ? `Price: ${escapeMarkdown(priceDisplay)}` : '',
    ...slices.flatMap((slice) => [
      `### ${slice.originCode} → ${slice.destinationCode} · ${slice.durationMinutes} minutes · ${slice.stopCount} stop${slice.stopCount === 1 ? '' : 's'}`,
      ...slice.segments.map((segment) => `- ${segment.originCode} ${segment.departureLocal.slice(11)} → ${segment.destinationCode} ${segment.arrivalLocal.slice(11)}${segment.marketingCarrier ? ` · ${segment.marketingCarrier}` : ''}${segment.flightNumber ? ` ${segment.flightNumber}` : ''}`),
    ]),
  ].filter(Boolean).join('\n\n');
  return {
    type: 'document', source: 'flight-search', id: `flight-${index + 1}`, url: `${url}#offer-${index + 1}`,
    title, author: null, publishedAt: null, content, media: [],
    attributes: {
      ...(price === undefined ? {} : { flightPrice: price, flightCurrency: currency, flightPriceDisplay: priceDisplay }),
      flightResultType: 'itinerary',
      flightDurationMinutes: slices.reduce((total, slice) => total + slice.durationMinutes, 0),
      flightStopCount: slices.reduce((total, slice) => total + slice.stopCount, 0),
      ...(airlines.length ? { flightAirlines: airlines } : {}),
      flightSlices: slices,
    },
  };
}

function markdown(origin: FlightLocation, destination: FlightLocation, departureDate: string, items: ExtractedItem[]): string {
  return [`# Flights from ${escapeMarkdown(origin.title)} to ${escapeMarkdown(destination.title)}`, `Departure: ${departureDate}`, ...items.map((item, index) => `${index + 1}. [${escapeMarkdown(item.title ?? item.url)}](${item.url})${item.attributes.flightPriceDisplay ? ` — ${escapeMarkdown(item.attributes.flightPriceDisplay)}` : ''}`)].join('\n\n');
}

export async function autocompleteFlightLocations(rawQuery: string, dependencies: FlightSearchDependencies = {}): Promise<ExtractionResult> {
  const query = rawQuery.replace(/\s+/g, ' ').trim();
  if (query.length < 2 || query.length > 120) throw new ExtractionError('invalid_request', 'Query must contain 2 to 120 characters.', 400);
  const language = normalizeLanguageTag(dependencies.language, 'en-US');
  const country = normalizeCountryCode(dependencies.country, 'US')!;
  const shell = await flightShell(dependencies.fetcher ?? fetch);
  const locations = await locationOptions(query, shell, language, country, dependencies.fetcher ?? fetch);
  const resultUrl = publicUrl(dependencies.resultUrl, `https://api.webstractor.com/v1/flights/autocomplete?q=${encodeURIComponent(query)}`);
  const items: ExtractedItem[] = locations.map((location, index) => ({
    type: 'document', source: 'flight-search', id: `flight-location-${index + 1}`, url: `${resultUrl}#location-${index + 1}`,
    title: location.code ? `${location.title} (${location.code})` : location.title, author: null, publishedAt: null, content: location.description || location.locality, media: [],
    attributes: { flightLocationId: location.id, flightLocationType: location.type, ...(location.code ? { flightAirportCode: location.code } : {}), ...(location.locality ? { locality: location.locality } : {}) },
  }));
  return { type: 'feed', source: 'flight-search', id: await stableSearchId('flight-autocomplete', { query: query.toLowerCase(), language, country }), url: resultUrl, title: `Flight locations for ${query}`, author: null, publishedAt: null, content: [`# Flight locations for ${escapeMarkdown(query)}`, ...items.map((item, index) => `${index + 1}. ${escapeMarkdown(item.title ?? '')}`)].join('\n\n'), media: [], attributes: { feedType: 'flight-autocomplete', query, language, country, resultCount: items.length }, items, method: 'flight-search-json' };
}

async function searchFlightsAtOrigin(originQuery: string, destinationQuery: string, departureValue: string, dependencies: FlightSearchDependencies, sourceOrigin: string): Promise<ExtractionResult> {
  const originInput = originQuery.replace(/\s+/g, ' ').trim();
  const destinationInput = destinationQuery.replace(/\s+/g, ' ').trim();
  if (!originInput || !destinationInput) throw new ExtractionError('invalid_request', 'Origin and destination are required.', 400);
  const departureDate = date(departureValue, 'Departure date');
  const returnDate = dependencies.returnDate ? date(dependencies.returnDate, 'Return date') : undefined;
  if (returnDate && returnDate < departureDate) throw new ExtractionError('invalid_request', 'Return date must not precede departure date.', 400);
  const limit = positiveInteger(dependencies.limit, 20, 'Limit', MAX_RESULTS);
  const adults = positiveInteger(dependencies.adults, 1, 'Adults', 9);
  const language = normalizeLanguageTag(dependencies.language, 'en-US');
  const country = normalizeCountryCode(dependencies.country, 'US')!;
  const currency = (dependencies.currency ?? 'USD').trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) throw new ExtractionError('invalid_request', 'Currency must be a three-letter ISO code.', 400);
  const fetcher = dependencies.fetcher ?? fetch;
  const shell = await flightShell(fetcher, sourceOrigin);
  const origin = await resolveLocation(originInput, shell, language, country, fetcher);
  const destination = await resolveLocation(destinationInput, shell, language, country, fetcher);
  const leg = (from: string, to: string, value: string, selected: unknown = null, classifier = 3) => [[[[from, 5]]], [[[to, 5]]], null, 0, null, null, value, null, selected, null, null, null, null, null, classifier];
  const trip = returnDate ? 1 : 2;
  const legs = [leg(origin.id, destination.id, departureDate), ...(returnDate ? [leg(destination.id, origin.id, returnDate, null, 1)] : [])];
  const inner = [[], [null, null, trip, null, [], 1, [adults, 0, 0, 0], null, null, null, null, null, null, legs, null, null, null, 1], 0, 0, 0, 1];
  const payload = await flightPayload(requestUrl(shell, language, country, currency), JSON.stringify([null, JSON.stringify(inner)]), fetcher) as unknown[];
  const resultUrl = publicUrl(dependencies.resultUrl, `https://api.webstractor.com/v1/flights?origin=${encodeURIComponent(originInput)}&destination=${encodeURIComponent(destinationInput)}&departure=${departureDate}`);
  const outboundRows = offerRows(payload, origin.code, destination.code);
  const outboundOffers = outboundRows.map((row) => ({ row, offer: parseOffer(row, currency) })).filter((entry): entry is { row: unknown[]; offer: ParsedOffer } => entry.offer !== null);
  let items: ExtractedItem[];
  if (!returnDate) {
    items = outboundOffers.map(({ offer }, index) => itemFromOffer(offer, currency, resultUrl, index)).slice(0, limit);
  } else {
    const pairs: ExtractedItem[] = [];
    for (const { row: outboundRow, offer: outbound } of outboundOffers.slice(0, 5)) {
      const itinerary = Array.isArray(outboundRow[0]) ? outboundRow[0] : [];
      const selected = (Array.isArray(itinerary[2]) ? itinerary[2] : []).map((segment) => Array.isArray(segment)
        ? [text(segment[3]).toUpperCase(), Array.isArray(segment[20]) ? segment[20].map(Number).join('-') : '', text(segment[6]).toUpperCase(), null, text(Array.isArray(segment[22]) ? segment[22][0] : '').toUpperCase(), text(Array.isArray(segment[22]) ? segment[22][1] : '')]
        : null).filter((segment): segment is [string, string, string, null, string, string] => segment !== null && typeof segment[1] === 'string' && /^\d{4}-\d{1,2}-\d{1,2}$/.test(segment[1]));
      if (!selected.length) continue;
      const selectedLegs = [leg(origin.id, destination.id, departureDate, selected), leg(destination.id, origin.id, returnDate, null, 1)];
      const selectedInner = [[], [null, null, 1, null, [], 1, [adults, 0, 0, 0], null, null, null, null, null, null, selectedLegs, null, null, null, 1], 0, 0, 0, 1];
      const inboundRows = offerRows(await flightPayload(requestUrl(shell, language, country, currency), JSON.stringify([null, JSON.stringify(selectedInner)]), fetcher), destination.code, origin.code);
      for (const inboundRow of inboundRows) {
        const inbound = parseOffer(inboundRow, currency);
        if (inbound) pairs.push(itemFromRoundTrip(outbound, inbound, currency, resultUrl, pairs.length));
        if (pairs.length >= limit) break;
      }
      if (pairs.length >= limit) break;
    }
    items = pairs;
  }
  if (!items.length) throw new ExtractionError('not_found', 'No flight options matched this search.', 404);
  return { type: 'feed', source: 'flight-search', id: await stableSearchId('flight-search', { origin: origin.id, destination: destination.id, departureDate, returnDate, adults, language, country, currency, limit }), url: resultUrl, title: `Flights from ${origin.title} to ${destination.title}`, author: null, publishedAt: null, content: markdown(origin, destination, departureDate, items), media: [], attributes: { feedType: 'flight-search', query: `${originInput} to ${destinationInput}`, language, country, flightTrip: returnDate ? 'round-trip' : 'one-way', flightOrigin: origin.code ?? origin.title, flightDestination: destination.code ?? destination.title, flightDepartureDate: departureDate, ...(returnDate ? { flightReturnDate: returnDate } : {}), flightAdults: adults, flightCurrency: currency, flightResultType: 'itinerary', resultCount: items.length }, items, method: 'flight-search-json' };
}

function fallbackEligible(error: unknown): boolean {
  return retryableFlightError(error) || (error instanceof ExtractionError && error.code === 'not_found');
}

function calendarPrices(payload: unknown, departureDate: string): CalendarPrice[] {
  if (!payload || typeof payload !== 'object' || !Array.isArray((payload as { prices?: unknown }).prices)) return [];
  return (payload as { prices: unknown[] }).prices.flatMap((entry) => {
    if (!entry || typeof entry !== 'object') return [];
    const record = entry as Record<string, unknown>;
    const amount = Number(record.amount_per_passenger ?? record.amount);
    const currency = text(record.currency).toUpperCase();
    const expiresAt = text(record.expires_at);
    const expiry = expiresAt ? Date.parse(expiresAt) : Number.NaN;
    if (text(record.date) !== departureDate || text(record.price_kind) !== 'exact' || !Number.isFinite(amount) || amount < 0 || !/^[A-Z]{3}$/.test(currency) || (Number.isFinite(expiry) && expiry <= Date.now())) return [];
    return [{ date: departureDate, amount, currency }];
  });
}

/**
 * A fixed public calendar is a resilience path for exact one-way airport-code
 * requests. It provides date-level fares only, so the normalized result never
 * invents schedules, airlines, or booking links that it did not receive.
 */
async function searchCalendarFallback(originQuery: string, destinationQuery: string, departureValue: string, dependencies: FlightSearchDependencies): Promise<ExtractionResult> {
  const origin = originQuery.replace(/\s+/g, '').toUpperCase();
  const destination = destinationQuery.replace(/\s+/g, '').toUpperCase();
  const departureDate = date(departureValue, 'Departure date');
  const adults = positiveInteger(dependencies.adults, 1, 'Adults', 9);
  if (!isAirportCode(origin) || !isAirportCode(destination) || origin === destination || dependencies.returnDate || adults !== 1) {
    throw new ExtractionError('not_found', 'No flight options matched this search.', 404);
  }
  const url = new URL(PRICE_CALENDAR_URL);
  url.search = new URLSearchParams({ origin, destination, start: departureDate, end: departureDate, cabin: 'economy' }).toString();
  const response = await fetchPublicPage(url, dependencies.fetcher ?? fetch, 'application/json, text/plain;q=0.9, */*;q=0.1');
  let payload: unknown;
  try { payload = JSON.parse(response.body); } catch { throw new ExtractionError('upstream_error', 'Flight search returned an unexpected response.', 502); }
  const resultUrl = publicUrl(dependencies.resultUrl, `https://api.webstractor.com/v1/flights?origin=${origin}&destination=${destination}&departure=${departureDate}`);
  const prices = calendarPrices(payload, departureDate);
  if (!prices.length) throw new ExtractionError('not_found', 'No flight options matched this search.', 404);
  const items: ExtractedItem[] = prices.slice(0, 1).map((price, index) => {
    const priceMinor = priceInMinorUnits(price.amount, price.currency);
    const priceDisplay = `${price.currency} ${price.amount.toLocaleString('en-US')}`;
    const title = `${origin} → ${destination} · ${price.date}`;
    return {
      type: 'document', source: 'flight-search', id: `flight-${index + 1}`, url: `${resultUrl}#offer-${index + 1}`,
      title, author: null, publishedAt: null,
      content: [`## ${escapeMarkdown(title)}`, `Price: ${escapeMarkdown(priceDisplay)}`, 'Date-level fare; airline, schedule, and booking details are unavailable.'].join('\n\n'), media: [],
      attributes: { flightPrice: priceMinor, flightCurrency: price.currency, flightPriceDisplay: priceDisplay, flightResultType: 'date-price' },
    };
  });
  return {
    type: 'feed', source: 'flight-search', id: await stableSearchId('flight-search', { origin, destination, departureDate, adults, kind: 'date-price' }), url: resultUrl,
    title: `Flights from ${origin} to ${destination}`, author: null, publishedAt: null,
    content: [`# Flights from ${origin} to ${destination}`, `Departure: ${departureDate}`, ...items.map((item, index) => `${index + 1}. [${escapeMarkdown(item.title ?? item.url)}](${item.url}) — ${escapeMarkdown(item.attributes.flightPriceDisplay ?? '')}`)].join('\n\n'), media: [],
    attributes: { feedType: 'flight-search', query: `${origin} to ${destination}`, language: normalizeLanguageTag(dependencies.language, 'en-US'), country: normalizeCountryCode(dependencies.country, 'US')!, flightTrip: 'one-way', flightOrigin: origin, flightDestination: destination, flightDepartureDate: departureDate, flightAdults: adults, flightCurrency: prices[0]!.currency, flightResultType: 'date-price', resultCount: items.length }, items, method: 'flight-search-json',
  };
}

/**
 * The public flight service is deployed across independently throttled
 * regional edges. Retry the full anonymous flow through a small fixed set of
 * public regional origins when one edge returns a transient response.
 */
export async function searchFlights(originQuery: string, destinationQuery: string, departureValue: string, dependencies: FlightSearchDependencies = {}): Promise<ExtractionResult> {
  let lastError: unknown;
  for (const sourceOrigin of [GOOGLE_ORIGIN, ALTERNATE_GOOGLE_ORIGIN, SECOND_ALTERNATE_GOOGLE_ORIGIN]) {
    try {
      return await searchFlightsAtOrigin(originQuery, destinationQuery, departureValue, dependencies, sourceOrigin);
    } catch (error) {
      lastError = error;
      if (!fallbackEligible(error)) throw error;
    }
  }
  if (fallbackEligible(lastError)) {
    try {
      return await searchCalendarFallback(originQuery, destinationQuery, departureValue, dependencies);
    } catch {
      // Keep the primary failure when the calendar has no equivalent answer.
    }
  }
  throw lastError;
}
