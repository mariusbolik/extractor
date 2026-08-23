import { ExtractionError } from './errors';
import { fetchPublicFormPost, fetchPublicPage } from './fetch';
import { stableSearchId } from './identity';
import { escapeMarkdown } from './markdown';
import { normalizeCountryCode, normalizeLanguageTag } from './options';
import { normalizeSearchQuery } from './search';
import type { ExtractedItem, ExtractionResult, HotelSearchDependencies } from './types';

const GOOGLE_ORIGIN = 'https://www.google.com';
const ALTERNATE_GOOGLE_ORIGIN = 'https://www.google.de';
const SECOND_ALTERNATE_GOOGLE_ORIGIN = 'https://www.google.co.uk';
const HOTEL_RPC = 'AtySUc';
const MAX_RESULTS = 20;
const DEFAULT_LIMIT = 10;
const DEFAULT_ADULTS = 2;
const HOTEL_REQUEST_ATTEMPTS = 2;
const HOTEL_USER_AGENT = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
const CURRENCY_ZERO_DECIMAL = new Set(['BIF', 'CLP', 'DJF', 'GNF', 'JPY', 'KMF', 'KRW', 'MGA', 'PYG', 'RWF', 'UGX', 'VND', 'VUV', 'XAF', 'XOF', 'XPF']);

type HotelShell = { sid: string; build: string; origin: string };

function hotelFormHeaders(origin: string): Record<string, string> {
  return { 'User-Agent': HOTEL_USER_AGENT, Origin: origin, Referer: `${origin}/travel/search?hl=en`, 'X-Same-Domain': '1' };
}

function text(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number' ? String(value).replace(/\s+/g, ' ').trim() : '';
}

function positiveInteger(value: number | undefined, fallback: number, name: string, maximum: number): number {
  const resolved = value ?? fallback;
  if (!Number.isInteger(resolved) || resolved < 1 || resolved > maximum) {
    throw new ExtractionError('invalid_request', `${name} must be an integer from 1 to ${maximum}.`, 400);
  }
  return resolved;
}

function date(value: string, name: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(`${value}T12:00:00Z`))) {
    throw new ExtractionError('invalid_request', `${name} must be an ISO date (YYYY-MM-DD).`, 400);
  }
  return value;
}

function dateParts(value: string): [number, number, number] {
  const [year, month, day] = value.split('-').map(Number);
  return [year!, month!, day!];
}

function nightsBetween(checkIn: string, checkOut: string): number {
  const start = Date.parse(`${checkIn}T12:00:00Z`);
  const end = Date.parse(`${checkOut}T12:00:00Z`);
  return Math.round((end - start) / 86_400_000);
}

function publicUrl(value: string | undefined, fallback: string): string {
  if (!value) return fallback;
  try { return new URL(value).toString(); } catch { return fallback; }
}

function discoveryQuery(query: string): string {
  return /\bhotels?\b/i.test(query) ? query : `${query} hotels`;
}

function priceInMinorUnits(amount: number, currency: string): number {
  return Math.round(amount * (CURRENCY_ZERO_DECIMAL.has(currency) ? 1 : 100));
}

function parseDisplayedAmount(value: string): number | undefined {
  const compact = value.replace(/[^\d.,]/g, '');
  if (!compact) return undefined;
  const normalized = compact.includes(',') && !compact.includes('.')
    ? compact.replace(/,/g, '')
    : compact.includes(',') && compact.includes('.')
      ? compact.replace(/,/g, '')
      : compact;
  const amount = Number(normalized);
  return Number.isFinite(amount) ? amount : undefined;
}

function wrappedPayload(body: string): unknown {
  const frames = body.split(/\r?\n/).filter((line) => line.startsWith('[')).flatMap((line) => {
    try { return [JSON.parse(line)]; } catch { return []; }
  });
  for (const frame of frames) {
    if (!Array.isArray(frame)) continue;
    for (const row of frame) {
      if (Array.isArray(row) && row[0] === 'wrb.fr' && row[1] === HOTEL_RPC && typeof row[2] === 'string') {
        try { return JSON.parse(row[2]); } catch { break; }
      }
    }
  }
  throw new ExtractionError('upstream_error', 'Hotel search returned an unexpected response.', 502);
}

function isRateLimitedHotelError(error: unknown): boolean {
  return error instanceof ExtractionError
    && (error.code === 'rate_limited' || error.message.includes('HTTP 429'));
}

function retrySameOrigin(error: unknown): boolean {
  return error instanceof ExtractionError
    && (error.code === 'timeout' || (error.code === 'upstream_error' && !isRateLimitedHotelError(error)));
}

function retryNextOrigin(error: unknown): boolean {
  return retrySameOrigin(error) || isRateLimitedHotelError(error);
}

async function hotelPayload(url: URL, fReq: string, fetcher: typeof fetch): Promise<unknown> {
  let lastError: unknown;
  for (let attempt = 0; attempt < HOTEL_REQUEST_ATTEMPTS; attempt += 1) {
    try {
      const response = await fetchPublicFormPost(url, new URLSearchParams({ 'f.req': fReq }), fetcher, hotelFormHeaders(url.origin));
      return wrappedPayload(response.body);
    } catch (error) {
      lastError = error;
      if (!retrySameOrigin(error) || attempt === HOTEL_REQUEST_ATTEMPTS - 1) throw error;
      await new Promise<void>((resolve) => setTimeout(resolve, 250));
    }
  }
  throw lastError;
}

async function hotelShell(fetcher: typeof fetch, origin = GOOGLE_ORIGIN): Promise<HotelShell> {
  const page = await fetchPublicPage(
    new URL('/travel/search?hl=en', origin),
    fetcher,
    'text/html, */*;q=0.1',
    { 'User-Agent': HOTEL_USER_AGENT },
  );
  const sid = page.body.match(/"FdrFJe":"([^"]+)"/)?.[1];
  const build = page.body.match(/"cfb2h":"([^"]+)"/)?.[1];
  if (!sid || !build) throw new ExtractionError('upstream_error', 'Hotel search is temporarily unavailable.', 502);
  return { sid, build, origin };
}

function requestUrl(shell: HotelShell, language: string, country: string, currency: string): URL {
  const url = new URL('/_/TravelFrontendUi/data/batchexecute', shell.origin);
  url.searchParams.set('rpcids', HOTEL_RPC);
  url.searchParams.set('source-path', '/travel/search');
  url.searchParams.set('f.sid', shell.sid);
  url.searchParams.set('bl', shell.build);
  url.searchParams.set('hl', language.split('-')[0] || 'en');
  url.searchParams.set('gl', country);
  url.searchParams.set('soc-app', '162');
  url.searchParams.set('soc-platform', '1');
  url.searchParams.set('soc-device', '1');
  url.searchParams.set('rt', 'c');
  url.searchParams.set('curr', currency);
  return url;
}

function searchPayload(query: string, checkIn: string, checkOut: string, adults: number, currency: string): unknown[] {
  const extras = adults === DEFAULT_ADULTS ? null : [Array.from({ length: adults }, () => [3]), 1];
  const dates = [null, [dateParts(checkIn), dateParts(checkOut), nightsBetween(checkIn, checkOut)], null, null, null, [null, 0]];
  return [
    query,
    [
      1,
      extras,
      [null, dates],
      null,
      [[null, null, null, null, null, null, currency, null], null, [], [null, null, 1]],
    ],
    [1, null, null, null, null, null, 13, null, 0],
  ];
}

function pairCoordinates(value: unknown): [number, number] | null {
  if (!Array.isArray(value) || value.length < 2) return null;
  const latitude = value[0];
  const longitude = value[1];
  if (typeof latitude !== 'number' || typeof longitude !== 'number') return null;
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) return null;
  return [latitude, longitude];
}

function hotelName(value: unknown): string {
  const name = text(value);
  return name.length >= 3 && name.length <= 120 ? name : '';
}

function isCompactHotelCard(value: unknown): value is unknown[] {
  if (!Array.isArray(value) || value.length < 17 || !hotelName(value[0])) return false;
  if (!Number.isInteger(value[4]) || (value[4] as number) < 0) return false;
  if (typeof value[5] !== 'number' || value[5] <= 0 || value[5] > 5) return false;
  return pairCoordinates(value[16]) !== null;
}

function isStructuredHotelEntry(value: unknown): value is unknown[] {
  if (!Array.isArray(value) || value.length < 8 || !hotelName(value[1])) return false;
  const location = Array.isArray(value[2]) ? value[2][0] : null;
  return pairCoordinates(location) !== null;
}

function collectHotelCards(value: unknown, output: unknown[][]): void {
  if (isCompactHotelCard(value) || isStructuredHotelEntry(value)) {
    output.push(value);
    return;
  }
  if (Array.isArray(value)) {
    for (const child of value) collectHotelCards(child, output);
    return;
  }
  if (value && typeof value === 'object') {
    for (const child of Object.values(value as Record<string, unknown>)) collectHotelCards(child, output);
  }
}

function firstHttpUrl(value: unknown): string | null {
  if (typeof value === 'string' && /^https?:\/\//i.test(value) && !/aclk\?|adssettings\.google|gclid=/i.test(value)) {
    return value;
  }
  if (Array.isArray(value)) {
    for (const child of value) {
      const url = firstHttpUrl(child);
      if (url) return url;
    }
  }
  return null;
}

function structuredPrice(card: unknown[]): { amount?: number; display: string } {
  const pricing = Array.isArray(card[6]) ? card[6] : [];
  const pair = Array.isArray(pricing[1]) && Array.isArray(pricing[1][0]) ? pricing[1][0][0] : undefined;
  const displayNumber = Array.isArray(pricing[2]) && Array.isArray(pricing[2][1]) ? pricing[2][1][4] : undefined;
  const amount = typeof displayNumber === 'number' && displayNumber > 0
    ? displayNumber
    : typeof pair === 'number' && pair > 0
      ? pair
      : undefined;
  return { amount, display: amount === undefined ? '' : '' };
}

function structuredRating(card: unknown[]): number | undefined {
  const block = Array.isArray(card[7]) ? card[7][0] : null;
  const rating = Array.isArray(block) ? block[0] : undefined;
  return typeof rating === 'number' && rating > 0 && rating <= 5 ? rating : undefined;
}

function structuredStars(card: unknown[]): number | undefined {
  const label = Array.isArray(card[3]) ? text(card[3][0]) : text(card[3]);
  const match = label.match(/\b([1-5])\b/);
  return match ? Number(match[1]) : undefined;
}

function parseHotelCard(card: unknown[], currency: string, resultUrl: string, index: number): ExtractedItem {
  const structured = isStructuredHotelEntry(card) && !isCompactHotelCard(card);
  const title = structured ? hotelName(card[1]) : hotelName(card[0]);
  const display = structured
    ? ''
    : text(card[2]) || text(Array.isArray(card[18]) ? card[18][0] : '');
  const numeric = structured
    ? structuredPrice(card).amount
    : Array.isArray(card[20]) && typeof card[20][3] === 'number' ? card[20][3] : undefined;
  const amount = display ? parseDisplayedAmount(display) : numeric;
  const price = amount === undefined ? undefined : priceInMinorUnits(amount, currency);
  const priceDisplay = display || (price === undefined ? '' : `${currency} ${CURRENCY_ZERO_DECIMAL.has(currency) ? price : (price / 100).toFixed(0)}`);
  const rating = structured ? structuredRating(card) : typeof card[5] === 'number' ? card[5] : undefined;
  const reviewCount = structured
    ? undefined
    : Number.isInteger(card[4]) ? card[4] as number : undefined;
  const stars = structured
    ? structuredStars(card)
    : Number.isInteger(card[10]) && (card[10] as number) >= 1 && (card[10] as number) <= 5
      ? card[10] as number
      : undefined;
  const coordinates = structured
    ? pairCoordinates(Array.isArray(card[2]) ? card[2][0] : null)
    : pairCoordinates(card[16]);
  const image = firstHttpUrl(structured ? card[5] ?? card[12] : card[21]);
  const id = structured && typeof card[20] === 'string' && /^[A-Za-z0-9+/=_-]{8,}$/.test(card[20])
    ? card[20]
    : `hotel-${index + 1}`;
  return {
    type: 'document',
    source: 'hotel-search',
    id,
    url: `${resultUrl}#hotel-${index + 1}`,
    title,
    author: null,
    publishedAt: null,
    content: [title, priceDisplay, rating === undefined ? '' : `Rating ${rating}`].filter(Boolean).join(' — '),
    media: image ? [{ type: 'image', url: image, alt: title }] : [],
    attributes: {
      ...(price === undefined ? {} : { hotelPrice: price, hotelCurrency: currency, hotelPriceDisplay: priceDisplay }),
      ...(rating === undefined ? {} : { hotelRating: rating }),
      ...(reviewCount === undefined ? {} : { hotelReviewCount: reviewCount }),
      ...(stars === undefined ? {} : { hotelStars: stars }),
      ...(coordinates ? { latitude: coordinates[0], longitude: coordinates[1] } : {}),
    },
  };
}

function markdown(query: string, checkIn: string, checkOut: string, items: ExtractedItem[]): string {
  return [
    `# Hotels in ${escapeMarkdown(query)}`,
    `${checkIn} to ${checkOut}`,
    ...items.map((item, index) => {
      const price = item.attributes.hotelPriceDisplay ? ` — ${escapeMarkdown(item.attributes.hotelPriceDisplay)}` : '';
      return `${index + 1}. [${escapeMarkdown(item.title ?? item.url)}](${item.url})${price}`;
    }),
  ].join('\n\n');
}

async function searchHotelsAtOrigin(
  query: string,
  checkIn: string,
  checkOut: string,
  adults: number,
  currency: string,
  language: string,
  country: string,
  limit: number,
  resultUrl: string,
  fetcher: typeof fetch,
  sourceOrigin: string,
): Promise<ExtractionResult> {
  const shell = await hotelShell(fetcher, sourceOrigin);
  const payload = await hotelPayload(
    requestUrl(shell, language, country, currency),
    JSON.stringify([[[HOTEL_RPC, JSON.stringify(searchPayload(discoveryQuery(query), checkIn, checkOut, adults, currency)), null, '1']]]),
    fetcher,
  );
  const cards: unknown[][] = [];
  collectHotelCards(payload, cards);
  if (cards.length === 0) {
    throw new ExtractionError('upstream_error', 'Hotel search returned no listings.', 502);
  }
  const items = cards.slice(0, limit).map((card, index) => parseHotelCard(card, currency, resultUrl, index));
  return {
    type: 'feed',
    source: 'hotel-search',
    id: await stableSearchId('hotel-search', { query: query.toLowerCase(), checkIn, checkOut, adults, currency, language, country, limit }),
    url: resultUrl,
    title: `Hotels in ${query}`,
    author: null,
    publishedAt: null,
    content: markdown(query, checkIn, checkOut, items),
    media: [],
    attributes: {
      feedType: 'hotel-search',
      query,
      language,
      country,
      hotelCheckIn: checkIn,
      hotelCheckOut: checkOut,
      hotelAdults: adults,
      hotelCurrency: currency,
      resultCount: items.length,
    },
    items,
    method: 'hotel-search-json',
  };
}

/**
 * Search public hotel listings for a destination and stay window.
 * The provider-specific transport remains private. Public items never include
 * booking URLs, session tokens, or checkout destinations.
 */
export async function searchHotels(
  rawQuery: string,
  checkInValue: string,
  checkOutValue: string,
  dependencies: HotelSearchDependencies = {},
): Promise<ExtractionResult> {
  const query = normalizeSearchQuery(rawQuery);
  const checkIn = date(checkInValue, 'Check-in date');
  const checkOut = date(checkOutValue, 'Check-out date');
  if (checkOut <= checkIn) throw new ExtractionError('invalid_request', 'Check-out date must be after check-in date.', 400);
  const adults = positiveInteger(dependencies.adults, DEFAULT_ADULTS, 'Adults', 9);
  const limit = positiveInteger(dependencies.limit, DEFAULT_LIMIT, 'Limit', MAX_RESULTS);
  const language = normalizeLanguageTag(dependencies.language, 'en-US');
  const country = normalizeCountryCode(dependencies.country, 'US')!;
  const currency = (dependencies.currency ?? 'USD').trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) throw new ExtractionError('invalid_request', 'Currency must be a three-letter ISO code.', 400);
  const resultUrl = publicUrl(
    dependencies.resultUrl,
    `https://api.webstractor.com/v1/hotels?q=${encodeURIComponent(query)}&checkIn=${checkIn}&checkOut=${checkOut}`,
  );
  const fetcher = dependencies.fetcher ?? fetch;
  let lastError: unknown;
  for (const origin of [GOOGLE_ORIGIN, ALTERNATE_GOOGLE_ORIGIN, SECOND_ALTERNATE_GOOGLE_ORIGIN]) {
    try {
      return await searchHotelsAtOrigin(
        query, checkIn, checkOut, adults, currency, language, country, limit, resultUrl, fetcher, origin,
      );
    } catch (error) {
      lastError = error;
      if (!retryNextOrigin(error)) throw error;
    }
  }
  throw lastError;
}
