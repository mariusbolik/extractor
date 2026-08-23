import { ExtractionError } from './errors';
import { fetchPublicPage } from './fetch';
import { escapeMarkdown } from './markdown';
import { normalizeChoice, normalizeCoordinate, normalizeCountryCode, normalizeLanguageTag } from './options';
import { normalizeSearchQuery } from './search';
import type { ExtractedItem, ExtractionResult, PlaceSearchDependencies, PlaceType } from './types';
import { stableSearchId } from './identity';

const MAX_RESULTS = 10;
const ATTRIBUTION = '© OpenStreetMap contributors';
const LISTING_USER_AGENT = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
const LISTING_ORIGINS = ['https://www.bing.com', 'https://www.bing.de'] as const;
const PLACE_CONNECTORS = new Set([
  'a', 'an', 'and', 'at', 'for', 'in', 'near', 'of', 'or', 'the', 'around',
  'am', 'bei', 'im', 'und', 'von', 'zum', 'zur',
]);
const PLACE_TYPES = ['any', 'house', 'street', 'locality', 'city', 'county', 'state', 'country', 'other'] as const;
const GERMAN_CATEGORY_QUERIES = new Map<string, string>([
  ['bakery', 'Bäcker'],
  ['bakeries', 'Bäcker'],
  ['baker', 'Bäcker'],
  ['pharmacy', 'Apotheke'],
  ['pharmacies', 'Apotheke'],
  ['drugstore', 'Drogerie'],
  ['grocery store', 'Supermarkt'],
  ['supermarket', 'Supermarkt'],
  ['coffee shop', 'Café'],
  ['gas station', 'Tankstelle'],
  ['petrol station', 'Tankstelle'],
  ['hospital', 'Krankenhaus'],
]);
const CLOSED_STATUS = /\b(closed|geschlossen|ferm[eé]|chiuso|cerrado|stängt|gesloten)\b/i;
const OPEN_STATUS = /\b(open|geöffnet|ouvert|aperto|abierto|öppet|geopend)\b/i;

function normalizedLimit(value: number | undefined): number {
  if (value === undefined) return 5;
  if (!Number.isInteger(value) || value < 1 || value > MAX_RESULTS) {
    throw new ExtractionError('invalid_request', `Limit must be an integer from 1 to ${MAX_RESULTS}.`, 400);
  }
  return value;
}

function publicHttpUrl(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  try {
    const url = new URL(value.trim());
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.toString() : null;
  } catch {
    return null;
  }
}

function text(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number'
    ? String(value).replace(/\s+/g, ' ').trim()
    : '';
}

function endpointFor(
  query: string,
  limit: number,
  language: string,
  country: string | undefined,
  latitude: number | undefined,
  longitude: number | undefined,
  type: PlaceType,
): URL {
  const endpoint = new URL('https://photon.komoot.io/api/');
  endpoint.searchParams.set('q', query);
  endpoint.searchParams.set('limit', String(limit));
  endpoint.searchParams.set('lang', language);
  if (country) endpoint.searchParams.set('countrycode', country.toLowerCase());
  if (latitude !== undefined && longitude !== undefined) {
    endpoint.searchParams.set('lat', String(latitude));
    endpoint.searchParams.set('lon', String(longitude));
  }
  if (type !== 'any') endpoint.searchParams.set('layer', type);
  return endpoint;
}

function upstreamQuery(query: string, country: string | undefined): string {
  if (country !== 'DE') return query;
  return GERMAN_CATEGORY_QUERIES.get(query.toLocaleLowerCase('en-US')) ?? query;
}

function placeLookupQuery(query: string): string {
  const kept = query.split(/\s+/).filter((word) => !PLACE_CONNECTORS.has(word.toLocaleLowerCase('en-US')));
  return kept.length > 0 ? kept.join(' ') : query;
}

function distanceSquared(latitude: number, longitude: number, item: ExtractedItem): number {
  const itemLatitude = item.attributes.latitude;
  const itemLongitude = item.attributes.longitude;
  if (typeof itemLatitude !== 'number' || typeof itemLongitude !== 'number') return Number.POSITIVE_INFINITY;
  const latitudeScale = Math.cos(latitude * Math.PI / 180);
  const deltaLatitude = itemLatitude - latitude;
  const deltaLongitude = (itemLongitude - longitude) * latitudeScale;
  return deltaLatitude ** 2 + deltaLongitude ** 2;
}

function coordinate(value: unknown, minimum: number, maximum: number): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= minimum && value <= maximum
    ? value
    : null;
}

function distinct(values: string[]): string[] {
  const seen = new Set<string>();
  return values.filter((value) => {
    const key = value.toLocaleLowerCase('en-US');
    if (!value || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function addressFrom(properties: Record<string, unknown>, title: string): string {
  const street = text(properties.street);
  const houseNumber = text(properties.housenumber);
  const postcode = text(properties.postcode);
  const city = text(properties.city) || text(properties.locality) || text(properties.district);
  const state = text(properties.state);
  const streetLine = [street, houseNumber].filter(Boolean).join(' ');
  const cityLine = [postcode, city].filter(Boolean).join(' ');
  return distinct([
    streetLine,
    cityLine,
    text(properties.county),
    state.toLocaleLowerCase('en-US') === city.toLocaleLowerCase('en-US') ? '' : state,
    text(properties.country),
  ]).filter((part) => part.toLocaleLowerCase('en-US') !== title.toLocaleLowerCase('en-US')).join(', ');
}

function osmUrl(properties: Record<string, unknown>, latitude: number, longitude: number): string {
  const type = { N: 'node', W: 'way', R: 'relation' }[text(properties.osm_type).toUpperCase()];
  const id = Number(properties.osm_id);
  if (type && Number.isSafeInteger(id) && id > 0) {
    return `https://www.openstreetmap.org/${type}/${id}`;
  }
  const map = new URL('https://www.openstreetmap.org/');
  map.searchParams.set('mlat', String(latitude));
  map.searchParams.set('mlon', String(longitude));
  map.hash = `map=16/${latitude}/${longitude}`;
  return map.toString();
}

function boundingBox(feature: Record<string, unknown>, properties: Record<string, unknown>): [number, number, number, number] | null {
  const direct = Array.isArray(feature.bbox) ? feature.bbox : null;
  if (direct?.length === 4) {
    const [minLon, minLat, maxLon, maxLat] = direct.map(Number);
    if ([minLon, minLat, maxLon, maxLat].every(Number.isFinite)
      && minLon >= -180 && maxLon <= 180 && minLat >= -90 && maxLat <= 90
      && minLon <= maxLon && minLat <= maxLat) {
      return [minLon, minLat, maxLon, maxLat];
    }
  }

  const extent = Array.isArray(properties.extent) ? properties.extent.map(Number) : null;
  if (extent?.length === 4) {
    const [west, north, east, south] = extent;
    if ([west, north, east, south].every(Number.isFinite)
      && west >= -180 && east <= 180 && south >= -90 && north <= 90
      && west <= east && south <= north) {
      return [west, south, east, north];
    }
  }
  return null;
}

function listingEndpoint(
  query: string,
  language: string,
  country: string | undefined,
  latitude: number | undefined,
  longitude: number | undefined,
  limit: number,
  origin: string,
): URL {
  const endpoint = new URL('/maps/overlaybfpr', origin);
  const baseLanguage = language.split('-')[0] || 'en';
  endpoint.searchParams.set('q', query);
  endpoint.searchParams.set('count', String(limit));
  endpoint.searchParams.set('ecount', String(limit));
  endpoint.searchParams.set('first', '0');
  endpoint.searchParams.set('efirst', '1');
  endpoint.searchParams.set('FORM', 'MPSRDF');
  endpoint.searchParams.set('setlang', baseLanguage);
  endpoint.searchParams.set('mkt', language.includes('-') ? language : `${baseLanguage}-${country ?? 'US'}`);
  if (country) endpoint.searchParams.set('ur', country);
  if (latitude !== undefined && longitude !== undefined) {
    endpoint.searchParams.set('cp', `${latitude}~${longitude}`);
    endpoint.searchParams.set('lvl', '14');
  }
  return endpoint;
}

function listingHeaders(language: string, origin: string): Record<string, string> {
  const baseLanguage = language.split('-')[0] || 'en';
  return {
    'User-Agent': LISTING_USER_AGENT,
    Accept: 'text/html, application/json;q=0.9, */*;q=0.1',
    'Accept-Language': `${language},${baseLanguage};q=0.9`,
    Referer: `${origin}/maps`,
  };
}

function decodeListingValue(value: string): string {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

function listingImageUrl(value: unknown, origin: string): string | null {
  const raw = text(value).replace(/\\u0026/gi, '&');
  if (!raw) return null;
  const absolute = raw.startsWith('/') ? `${origin}${raw}` : raw;
  const url = publicHttpUrl(absolute);
  if (!url || /aclk\?|gclid=|adssettings/i.test(url)) return null;
  return url;
}

function listingWebsite(value: unknown): string | null {
  const url = publicHttpUrl(value);
  if (!url || /bing\.com\/|microsoft\.com\/|msn\.com\//i.test(url)) return null;
  return url;
}

function parseListingAddress(address: string): { street?: string; postalCode?: string; locality?: string } {
  const parts = address.split(/\s*·\s*/).map((part) => part.trim()).filter(Boolean);
  const street = parts[0] && !/^\d{4,6}\b/.test(parts[0]) ? parts[0] : '';
  const cityLine = parts.find((part) => /^\d{4,6}\b/.test(part)) ?? parts[1] ?? '';
  const match = cityLine.match(/^(\d{4,6})\s+(.+)$/);
  return {
    ...(street ? { street } : {}),
    ...(match ? { postalCode: match[1], locality: match[2] } : cityLine && !street ? { locality: cityLine } : {}),
  };
}

function openNowFrom(status: string, hours: string): boolean | undefined {
  const haystack = `${status} ${hours}`.trim();
  if (!haystack) return undefined;
  if (/permanently|dauerhaft|définitivement/i.test(haystack)) return false;
  if (CLOSED_STATUS.test(haystack) && !/\buntil\b|\bbis\b/i.test(status)) return false;
  if (OPEN_STATUS.test(haystack)) return true;
  return undefined;
}

function openStatusLabel(openNow: boolean | undefined): 'open' | 'closed' | undefined {
  if (openNow === true) return 'open';
  if (openNow === false) return 'closed';
  return undefined;
}

function listingUsable(page: { url: string; body: string }): boolean {
  try {
    const host = new URL(page.url).hostname;
    if (host.includes('consent.') || host.includes('account.microsoft') || host.includes('login.live')) {
      return false;
    }
  } catch {
    return false;
  }
  return !/\/sorry\/|captcha|bot.?check/i.test(page.body.slice(0, 4_000));
}

function retryableListingError(error: unknown): boolean {
  return error instanceof ExtractionError
    && (error.code === 'upstream_error' || error.code === 'timeout' || error.code === 'rate_limited');
}

function listingItemUrl(website: string | null, resultUrl: string, index: number): string {
  return website ?? `${resultUrl}#place-${index + 1}`;
}

function parseListingCards(body: string, origin: string, resultUrl: string): ExtractedItem[] {
  const items: ExtractedItem[] = [];
  const seen = new Set<string>();
  for (const match of body.matchAll(/data-entity="([^"]*)"/g)) {
    let payload: unknown;
    try {
      payload = JSON.parse(decodeListingValue(match[1] ?? ''));
    } catch {
      continue;
    }
    if (!payload || typeof payload !== 'object') continue;
    const wrapper = payload as Record<string, unknown>;
    const card = wrapper.entity && typeof wrapper.entity === 'object'
      ? wrapper.entity as Record<string, unknown>
      : null;
    const point = wrapper.routablePoint && typeof wrapper.routablePoint === 'object'
      ? wrapper.routablePoint as Record<string, unknown>
      : null;
    const geometry = wrapper.geometry && typeof wrapper.geometry === 'object'
      ? wrapper.geometry as Record<string, unknown>
      : null;
    const latitude = coordinate(point?.latitude, -90, 90) ?? coordinate(geometry?.y, -90, 90);
    const longitude = coordinate(point?.longitude, -180, 180) ?? coordinate(geometry?.x, -180, 180);
    const title = text(card?.title);
    if (!card || !title || latitude === null || longitude === null) continue;
    const key = `${title.toLocaleLowerCase('en-US')}:${latitude.toFixed(5)}:${longitude.toFixed(5)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const address = text(card.address).replace(/\s*·\s*/g, ', ');
    const parsedAddress = parseListingAddress(text(card.address));
    const category = text(card.primaryCategoryName) || text(card.primaryStyleCategory);
    const website = listingWebsite(card.website);
    const phoneNumber = text(card.phone);
    const hours = text(card.openHoursText);
    const openNow = openNowFrom(text(card.openStatus), hours);
    const openStatus = openStatusLabel(openNow);
    const rating = typeof card.ratingValue === 'number' && card.ratingValue > 0 && card.ratingValue <= 5
      ? card.ratingValue
      : undefined;
    const parsedReviewCount = Number(card.ratingCount);
    const reviewCount = Number.isInteger(parsedReviewCount) && parsedReviewCount >= 0
      ? parsedReviewCount
      : undefined;
    const image = listingImageUrl(card.imageUrl, origin);
    const url = listingItemUrl(website, resultUrl, items.length);
    const content = [
      `## ${escapeMarkdown(title)}`,
      address ? escapeMarkdown(address) : '',
      category ? `Category: ${escapeMarkdown(category)}` : '',
      rating === undefined ? '' : `Rating: ${rating}${reviewCount === undefined ? '' : ` (${reviewCount})`}`,
      openStatus ? `Status: ${openStatus}` : '',
      hours ? `Hours: ${escapeMarkdown(hours)}` : '',
      phoneNumber ? `Phone: ${escapeMarkdown(phoneNumber)}` : '',
      website ? `[Website](${website})` : '',
      `Coordinates: ${latitude}, ${longitude}`,
    ].filter(Boolean).join('\n\n');
    items.push({
      type: 'document',
      source: 'place-search',
      id: text(card.id) || null,
      url,
      title,
      author: null,
      publishedAt: null,
      content,
      media: image ? [{ type: 'image', url: image, alt: title }] : [],
      attributes: {
        latitude,
        longitude,
        ...(address ? { address, description: address } : {}),
        ...parsedAddress,
        ...(category ? { category } : {}),
        ...(website ? { website } : {}),
        ...(phoneNumber ? { phoneNumber } : {}),
        ...(hours ? { openingHours: hours } : {}),
        ...(openNow === undefined ? {} : { openNow }),
        ...(openStatus ? { openStatus } : {}),
        ...(rating === undefined ? {} : { rating, ratingScale: 5 }),
        ...(reviewCount === undefined ? {} : { reviewCount }),
      },
    });
  }
  return items;
}

async function fetchListingFromOrigin(
  query: string,
  language: string,
  country: string | undefined,
  latitude: number | undefined,
  longitude: number | undefined,
  limit: number,
  resultUrl: string,
  fetcher: typeof fetch | undefined,
  origin: string,
): Promise<ExtractedItem[]> {
  const listingLimit = Math.min(20, Math.max(limit, 10));
  const page = await fetchPublicPage(
    listingEndpoint(query, language, country, latitude, longitude, listingLimit, origin),
    fetcher,
    'text/html, application/json;q=0.9, */*;q=0.1',
    listingHeaders(language, origin),
  );
  if (!listingUsable(page)) return [];
  return parseListingCards(page.body, new URL(page.url).origin || origin, resultUrl);
}

async function fetchListingItems(
  query: string,
  language: string,
  country: string | undefined,
  latitude: number | undefined,
  longitude: number | undefined,
  limit: number,
  resultUrl: string,
  fetcher: typeof fetch | undefined,
): Promise<ExtractedItem[]> {
  let lastError: unknown;
  for (const origin of LISTING_ORIGINS) {
    try {
      const items = await fetchListingFromOrigin(
        query, language, country, latitude, longitude, limit, resultUrl, fetcher, origin,
      );
      if (items.length > 0) return items;
    } catch (error) {
      lastError = error;
      if (!retryableListingError(error)) throw error;
    }
  }
  if (lastError) throw lastError;
  return [];
}

function parseItems(body: string): ExtractedItem[] {
  let payload: unknown;
  try {
    payload = JSON.parse(body);
  } catch {
    throw new ExtractionError('upstream_error', 'Place search returned malformed data.', 502);
  }

  const features = (payload as { features?: unknown })?.features;
  if (!Array.isArray(features)) {
    throw new ExtractionError('upstream_error', 'Place search returned an unexpected response.', 502);
  }

  const items: ExtractedItem[] = [];
  for (const value of features) {
    if (!value || typeof value !== 'object') continue;
    const feature = value as Record<string, unknown>;
    const properties = feature.properties && typeof feature.properties === 'object'
      ? feature.properties as Record<string, unknown>
      : null;
    const extra = properties?.extra && typeof properties.extra === 'object'
      ? properties.extra as Record<string, unknown>
      : {};
    const geometry = feature.geometry && typeof feature.geometry === 'object'
      ? feature.geometry as Record<string, unknown>
      : null;
    const coordinates = geometry && Array.isArray(geometry.coordinates) ? geometry.coordinates : [];
    const longitude = coordinate(coordinates[0], -180, 180);
    const latitude = coordinate(coordinates[1], -90, 90);
    if (!properties || longitude === null || latitude === null) continue;

    const title = text(properties.name)
      || text(properties.street)
      || text(properties.city)
      || text(properties.country);
    if (!title) continue;
    const address = addressFrom(properties, title);
    const street = text(properties.street);
    const houseNumber = text(properties.housenumber);
    const postalCode = text(properties.postcode);
    const locality = text(properties.city) || text(properties.locality) || text(properties.district);
    const region = text(properties.state);
    const country = text(properties.country);
    const bounds = boundingBox(feature, properties);
    const categoryParts = [text(properties.osm_key), text(properties.osm_value)].filter(Boolean);
    const category = categoryParts.join(':');
    const website = publicHttpUrl(extra.website) ?? publicHttpUrl(extra['contact:website']);
    const phoneNumber = text(extra.phone) || text(extra['contact:phone']);
    const openingHours = text(extra.opening_hours);
    const countryCode = /^[A-Za-z]{2}$/.test(text(properties.countrycode))
      ? text(properties.countrycode).toUpperCase()
      : '';
    const url = osmUrl(properties, latitude, longitude);
    const content = [
      `## ${escapeMarkdown(title)}`,
      address ? escapeMarkdown(address) : '',
      category ? `Category: ${escapeMarkdown(category)}` : '',
      phoneNumber ? `Phone: ${escapeMarkdown(phoneNumber)}` : '',
      openingHours ? `Opening hours: ${escapeMarkdown(openingHours)}` : '',
      website ? `[Website](${website})` : '',
      `Coordinates: ${latitude}, ${longitude}`,
      `[View place](${url})`,
    ].filter(Boolean).join('\n\n');

    items.push({
      type: 'document',
      source: 'place-search',
      id: properties.osm_id !== undefined ? `${text(properties.osm_type)}${text(properties.osm_id)}` : null,
      url,
      title,
      author: null,
      publishedAt: null,
      content,
      media: [],
      attributes: {
        latitude,
        longitude,
        ...(address ? { address, description: address } : {}),
        ...(street ? { street } : {}),
        ...(houseNumber ? { houseNumber } : {}),
        ...(postalCode ? { postalCode } : {}),
        ...(locality ? { locality } : {}),
        ...(region ? { region } : {}),
        ...(country ? { country } : {}),
        ...(bounds ? { boundingBox: bounds } : {}),
        ...(category ? { category } : {}),
        ...(website ? { website } : {}),
        ...(phoneNumber ? { phoneNumber } : {}),
        ...(openingHours ? { openingHours } : {}),
        ...(countryCode ? { countryCode } : {}),
      },
    });
  }
  return items;
}

async function fetchPhotonItems(
  query: string,
  limit: number,
  language: string,
  country: string | undefined,
  latitude: number | undefined,
  longitude: number | undefined,
  type: PlaceType,
  fetcher: typeof fetch | undefined,
): Promise<ExtractedItem[]> {
  const response = await fetchPublicPage(
    endpointFor(upstreamQuery(query, country), limit, language, country, latitude, longitude, type),
    fetcher,
    'application/json',
  );
  if (!/application\/json/i.test(response.contentType)) {
    throw new ExtractionError('upstream_error', 'Place search returned an unexpected response.', 502);
  }
  return parseItems(response.body);
}

/**
 * Resolve named public places and addresses through a browser-free lookup.
 * Unfiltered queries request the public map listing first. Caller-supplied
 * coordinates only bias that listing. Typed OSM-layer filters stay on the OSM
 * catalog. The catalog is the backup when the listing returns no cards.
 */
export async function searchPlaces(
  rawQuery: string,
  dependencies: PlaceSearchDependencies = {},
): Promise<ExtractionResult> {
  const query = normalizeSearchQuery(rawQuery);
  const limit = normalizedLimit(dependencies.limit);
  const language = normalizeLanguageTag(dependencies.language, 'en');
  const country = normalizeCountryCode(dependencies.country);
  const latitude = normalizeCoordinate(dependencies.latitude, -90, 90, 'Latitude');
  const longitude = normalizeCoordinate(dependencies.longitude, -180, 180, 'Longitude');
  if ((latitude === undefined) !== (longitude === undefined)) {
    throw new ExtractionError('invalid_request', 'Latitude and longitude must be provided together.', 400);
  }
  const type = normalizeChoice(dependencies.type, PLACE_TYPES, 'any', 'Type');
  const lookupQuery = placeLookupQuery(query);
  const resultUrl = publicHttpUrl(dependencies.resultUrl)
    ?? `https://api.webstractor.com/v1/places?q=${encodeURIComponent(query)}`;
  let parsedItems: ExtractedItem[] = [];
  let method: ExtractionResult['method'] = 'place-search-bing';
  if (type === 'any') {
    try {
      parsedItems = await fetchListingItems(lookupQuery, language, country, latitude, longitude, limit, resultUrl, dependencies.fetcher);
    } catch {
      parsedItems = [];
    }
  }
  if (parsedItems.length === 0) {
    parsedItems = await fetchPhotonItems(lookupQuery, limit, language, country, latitude, longitude, type, dependencies.fetcher);
    method = 'place-search-photon';
  }
  if (latitude !== undefined && longitude !== undefined) {
    parsedItems.sort((left, right) => (
      distanceSquared(latitude, longitude, left) - distanceSquared(latitude, longitude, right)
    ));
  }
  const items = parsedItems.slice(0, limit);
  const title = `Place results for ${query}`;
  const id = await stableSearchId('place-search', {
    query: query.toLocaleLowerCase('en-US'),
    limit,
    language: language.toLowerCase(),
    country: country?.toLowerCase(),
    latitude,
    longitude,
    type,
  });
  const photon = method === 'place-search-photon';

  return {
    type: 'feed',
    source: 'place-search',
    id,
    url: resultUrl,
    title,
    author: null,
    publishedAt: null,
    content: [
      `# ${escapeMarkdown(title)}`,
      ...items.map((item) => item.content),
      ...(photon ? ['[Data © OpenStreetMap contributors](https://www.openstreetmap.org/copyright)'] : []),
    ].join('\n\n---\n\n'),
    media: [],
    attributes: {
      feedType: 'place-search',
      query,
      language,
      ...(country ? { country } : {}),
      ...(latitude !== undefined ? { latitude, longitude } : {}),
      placeType: type,
      resultCount: items.length,
      ...(photon ? { attribution: ATTRIBUTION } : {}),
    },
    items,
    method,
  };
}
