import {
  ExtractionResponseSchema,
  toPublicExtractJsonExtractionResult,
  toPublicJsonExtractionResult,
  type OutputFormat,
  type PublicExtractionResult,
} from '@webstractor/core';
import { canonicalApiUrlForInternal } from './public-api-route';

export const API_CACHE_VERSION = '2026-08-structured-collections-v26';
const SEARCH_CACHE_VERSION = '2026-08-direct-safe-search-v17';
const SOCIAL_SEARCH_CACHE_VERSION = '2026-08-trend-discovery-v5';
const SOCIAL_TRENDS_CACHE_VERSION = '2026-08-trend-discovery-v6';
const INTELLIGENCE_OVERVIEW_CACHE_VERSION = '2026-08-trend-discovery-v6';
const INTELLIGENCE_LANE_CACHE_VERSION = '2026-08-trend-discovery-v3';
const GITHUB_TRENDS_CACHE_VERSION = '2026-08-github-trends-v1';
const MODEL_SEARCH_CACHE_VERSION = '2026-08-model-search-v1';
const SECURITY_ADVISORIES_CACHE_VERSION = '2026-08-security-advisories-v1';
const AUTOCOMPLETE_CACHE_VERSION = '2026-08-autocomplete-v3';
const X_USER_SEARCH_CACHE_VERSION = '2026-08-x-user-search-v2';
const NEWS_CACHE_VERSION = '2026-08-hashed-id-v4';
const IMAGE_CACHE_VERSION = '2026-08-hashed-id-v3';
const VIDEO_CACHE_VERSION = '2026-08-hashed-id-v8';
const PLACE_CACHE_VERSION = '2026-08-hashed-id-v16';
const FLIGHT_CACHE_VERSION = '2026-08-public-flights-v3';
const HOTEL_CACHE_VERSION = '2026-08-hotel-search-v2';
const FINANCE_CACHE_VERSION = '2026-08-content-free-json-v3';
const FINANCE_SEARCH_CACHE_VERSION = '2026-08-hashed-id-v3';
const FINANCE_MOVERS_CACHE_VERSION = '2026-08-hashed-id-v2';

function normalizedQuery(value: string | null): string {
  return (value ?? '').replace(/\s+/g, ' ').trim();
}

function language(value: string | null, fallback: string): string {
  if (value === null) return fallback;
  try {
    return Intl.getCanonicalLocales(value.trim())[0] ?? value.trim();
  } catch {
    return value.trim();
  }
}

function coordinate(value: string | null): string | null {
  if (value === null || !value.trim()) return value;
  const number = Number(value);
  return Number.isFinite(number) ? String(number) : value.trim();
}

/**
 * Only successful route responses carrying an explicit positive internal TTL
 * may enter caches.default. Error responses remain uncacheable even if a
 * future route accidentally attaches a TTL header to one.
 */
export function cacheTtlForResponse(response: Response): number | null {
  if (!response.ok) return null;
  const ttl = Number(response.headers.get('X-Webstractor-Cache-TTL'));
  return Number.isFinite(ttl) && ttl > 0 ? ttl : null;
}

export const CANONICAL_RESULT_HEADER = 'X-Webstractor-Canonical-Result';

export function canonicalRouteRequest(request: Request): Request {
  const url = new URL(request.url);
  url.searchParams.set('format', 'json');
  const headers = new Headers(request.headers);
  headers.set(CANONICAL_RESULT_HEADER, '1');
  return new Request(url, { method: 'GET', headers });
}

export function isCanonicalResultRequest(request: Request): boolean {
  return request.headers.get(CANONICAL_RESULT_HEADER) === '1';
}

/** Keep the full entity only on the Worker's private canonical-cache lane. */
export function extractionRouteJsonResult(
  request: Request,
  result: PublicExtractionResult,
): PublicExtractionResult | ReturnType<typeof toPublicExtractJsonExtractionResult> {
  return isCanonicalResultRequest(request)
    ? result
    : toPublicExtractJsonExtractionResult(result);
}

export async function readCanonicalResult(response: Response): Promise<PublicExtractionResult> {
  const parsed = ExtractionResponseSchema.safeParse(await response.json());
  if (!parsed.success) throw new Error('Cached API result failed schema validation.');
  return parsed.data as PublicExtractionResult;
}

export function publicResultRepresentation(
  result: PublicExtractionResult,
  path: string,
  format: OutputFormat,
): { text: string; contentType: string; structuredContent?: ReturnType<typeof toPublicJsonExtractionResult> } {
  const canonicalUrl = path === '/api/extract' ? null : canonicalApiUrlForInternal(result.url);
  const publicResult = canonicalUrl ? { ...result, url: canonicalUrl.toString() } : result;
  if (format === 'markdown') {
    return { text: publicResult.content, contentType: 'text/markdown; charset=utf-8' };
  }
  if (path === '/api/extract') {
    return {
      text: JSON.stringify(toPublicExtractJsonExtractionResult(publicResult)),
      contentType: 'application/json; charset=utf-8',
    };
  }
  const structuredContent = toPublicJsonExtractionResult(publicResult);
  return {
    text: JSON.stringify(structuredContent),
    contentType: 'application/json; charset=utf-8',
    structuredContent,
  };
}

export async function renderCanonicalResponse(
  response: Response,
  path: string,
  format: OutputFormat,
): Promise<Response> {
  const representation = publicResultRepresentation(await readCanonicalResult(response), path, format);
  const headers = new Headers(response.headers);
  headers.set('Content-Type', representation.contentType);
  headers.delete('Content-Length');
  return new Response(representation.text, { status: response.status, headers });
}

export function canonicalResultResponse(result: PublicExtractionResult, ttl: number): Response {
  return new Response(JSON.stringify(result), {
    headers: {
      'Cache-Control': `public, max-age=${ttl}`,
      'Content-Type': 'application/json; charset=utf-8',
    },
  });
}

/**
 * Keep Cloudflare Cache API keys independent from the browser-visible URL.
 * Bump the version when a deployment must stop reusing older response shapes.
 */
export function apiCacheKey(request: Request): Request {
  const url = new URL(request.url);
  // /api/maps is retained only as a compatibility alias. Canonicalize it
  // before selecting controls and versions so either public URL warms the
  // same place-search entry and can never duplicate upstream work.
  if (url.pathname === '/api/maps') url.pathname = '/api/places';
  const input = new URLSearchParams(url.search);
  const output = new URLSearchParams();
  if (url.pathname === '/api/extract' || url.pathname === '/mcp-cache') {
    output.set('url', input.get('url')?.trim() ?? '');
    const focus = input.get('focus')?.trim();
    if (focus) output.set('focus', focus);
  }
  if (url.pathname === '/api/search') {
    // Canonicalize defaults and whitespace before touching caches.default.
    // This lets HTTP and MCP callers share entries even when one omits an
    // optional default or uses different whitespace in the same query.
    output.set('q', normalizedQuery(input.get('q')));
    output.set('limit', input.get('limit') || '10');
    output.set('language', language(input.get('language'), 'en-US'));
    output.set('country', (input.get('country') || 'US').trim().toUpperCase());
    output.set('filetype', input.get('filetype') || 'any');
    if (input.has('site')) {
      const site = input.get('site')?.trim().toLowerCase().replace(/\.$/, '') ?? '';
      // Preserve an explicitly empty/invalid known control so it cannot hit
      // the cache entry for the valid omitted default before route validation.
      output.set('site', site);
    }
  }
  if (url.pathname === '/api/social/search') {
    output.set('q', normalizedQuery(input.get('q')));
    output.set('limit', input.get('limit') || '5');
    output.set('language', language(input.get('language'), 'en-US'));
    output.set('country', (input.get('country') || 'US').trim().toUpperCase());
    const legacySort = input.get('sort')?.trim().toLowerCase();
    output.set('mode', (input.get('mode') || (legacySort === 'now' ? 'latest' : legacySort ? 'popular' : 'rising')).trim().toLowerCase());
    output.set('window', (input.get('window') || '24h').trim().toLowerCase());
  }
  if (url.pathname === '/api/social/trends') {
    output.set('limit', input.get('limit') || '5');
    output.set('xSort', (input.get('xSort') || 'views').trim().toLowerCase());
    output.set('mode', (input.get('mode') || 'rising').trim().toLowerCase());
    output.set('window', (input.get('window') || '24h').trim().toLowerCase());
  }
  if (url.pathname === '/api/intelligence/overview') {
    output.set('limit', input.get('limit') || '5');
    output.set('xSort', (input.get('xSort') || 'views').trim().toLowerCase());
    output.set('mode', (input.get('mode') || 'rising').trim().toLowerCase());
    output.set('window', (input.get('window') || '24h').trim().toLowerCase());
  }
  if (url.pathname === '/api/intelligence/lane') {
    const source = (input.get('source') || '').trim().toLowerCase();
    output.set('source', source);
    output.set('limit', input.get('limit') || '5');
    if (input.has('mode')) {
      output.set('mode', (input.get('mode') || '').trim().toLowerCase());
      output.set('window', (input.get('window') || '24h').trim().toLowerCase());
    }
    if (source === 'x') output.set('sort', (input.get('sort') || 'views').trim().toLowerCase());
    if (source === 'bluesky') output.set('sort', (input.get('sort') || 'trending').trim().toLowerCase());
    if (source === 'reddit') output.set('sort', (input.get('sort') || 'hot').trim().toLowerCase());
    if (source === 'hacker-news') output.set('sort', (input.get('sort') || 'top').trim().toLowerCase());
    if (source === 'dev') output.set('sort', (input.get('sort') || 'top7').trim().toLowerCase());
    if (source === 'stack-overflow') output.set('sort', (input.get('sort') || 'hot').trim().toLowerCase());
    if (source === 'github') output.set('timeframe', (input.get('timeframe') || '1d').trim().toLowerCase());
    if (source === 'model' || source === 'dataset' || source === 'space') {
      output.set('sort', (input.get('sort') || 'trending').trim().toLowerCase());
    }
    if (source === 'security-advisories') {
      const severity = (input.get('severity') || 'any').trim().toLowerCase();
      output.set('severity', severity === 'moderate' ? 'medium' : severity);
      output.set('timeframe', (input.get('timeframe') || '7d').trim().toLowerCase());
    }
  }
  if (url.pathname === '/api/github/trends') {
    output.set('timeframe', (input.get('timeframe') || '1d').trim().toLowerCase());
    output.set('limit', input.get('limit') || '10');
    if (input.has('programmingLanguage')) {
      output.set('programmingLanguage', normalizedQuery(input.get('programmingLanguage')).toLowerCase());
    }
  }
  if (url.pathname === '/api/models') {
    if (input.has('q')) output.set('q', normalizedQuery(input.get('q')));
    output.set('type', (input.get('type') || 'model').trim().toLowerCase());
    output.set('sort', (input.get('sort') || 'trending').trim().toLowerCase());
    output.set('limit', input.get('limit') || '10');
  }
  if (url.pathname === '/api/security/advisories') {
    if (input.has('identifier')) output.set('identifier', (input.get('identifier') || '').trim().toUpperCase());
    output.set('ecosystem', (input.get('ecosystem') || 'any').trim().toLowerCase());
    const severity = (input.get('severity') || 'any').trim().toLowerCase();
    output.set('severity', severity === 'moderate' ? 'medium' : severity);
    output.set('timeframe', (input.get('timeframe') || '7d').trim().toLowerCase());
    output.set('limit', input.get('limit') || '20');
  }
  if (url.pathname === '/api/autocomplete') {
    output.set('q', normalizedQuery(input.get('q')));
    output.set('limit', input.get('limit') || '10');
    output.set('language', language(input.get('language'), 'en-US'));
    output.set('country', (input.get('country') || 'US').trim().toUpperCase());
    const type = (input.get('type') || 'web').trim().toLowerCase();
    output.set('type', type === 'maps' ? 'places' : type);
  }
  if (url.pathname === '/api/x/users') {
    output.set('q', normalizedQuery(input.get('q')));
    output.set('limit', input.get('limit') || '10');
  }
  if (url.pathname === '/api/news') {
    output.set('q', normalizedQuery(input.get('q')));
    output.set('limit', input.get('limit') || '10');
    output.set('language', language(input.get('language'), 'en-US'));
    output.set('country', (input.get('country') || 'US').trim().toUpperCase());
    output.set('timeframe', input.get('timeframe') || 'any');
  }
  if (url.pathname === '/api/images') {
    output.set('q', normalizedQuery(input.get('q')));
    output.set('limit', input.get('limit') || '10');
    output.set('usage', input.get('usage') || 'all');
    output.set('orientation', input.get('orientation') || 'any');
  }
  if (url.pathname === '/api/videos') {
    output.set('q', normalizedQuery(input.get('q')));
    output.set('limit', input.get('limit') || '10');
    output.set('language', language(input.get('language'), 'en-US'));
    output.set('country', (input.get('country') || 'US').trim().toUpperCase());
    output.set('platform', input.get('platform') || 'any');
    output.set('sort', input.get('sort') || 'relevance');
    if (input.has('creator')) {
      const creator = input.get('creator')?.replace(/\s+/g, ' ').trim() ?? '';
      output.set('creator', creator);
    }
  }
  if (url.pathname === '/api/places') {
    output.set('q', normalizedQuery(input.get('q')));
    output.set('limit', input.get('limit') || '5');
    output.set('language', language(input.get('language'), 'en'));
    const country = input.get('country')?.trim();
    if (country) output.set('country', country.toUpperCase());
    const latitude = coordinate(input.get('lat'));
    const longitude = coordinate(input.get('lon'));
    if (latitude !== null) output.set('lat', latitude);
    if (longitude !== null) output.set('lon', longitude);
    output.set('type', input.get('type') || 'any');
  }
  if (url.pathname === '/api/flights/autocomplete') {
    output.set('q', normalizedQuery(input.get('q')));
    output.set('language', language(input.get('language'), 'en-US'));
    output.set('country', (input.get('country') || 'US').trim().toUpperCase());
  }
  if (url.pathname === '/api/hotels') {
    output.set('q', normalizedQuery(input.get('q')));
    output.set('checkIn', input.get('checkIn')?.trim() ?? '');
    output.set('checkOut', input.get('checkOut')?.trim() ?? '');
    output.set('limit', input.get('limit') || '10');
    output.set('adults', input.get('adults') || '2');
    output.set('language', language(input.get('language'), 'en-US'));
    output.set('country', (input.get('country') || 'US').trim().toUpperCase());
    output.set('currency', (input.get('currency') || 'USD').trim().toUpperCase());
  }
  if (url.pathname === '/api/flights') {
    output.set('origin', normalizedQuery(input.get('origin')));
    output.set('destination', normalizedQuery(input.get('destination')));
    output.set('departure', input.get('departure')?.trim() ?? '');
    const returnDate = input.get('return')?.trim();
    if (returnDate) output.set('return', returnDate);
    output.set('limit', input.get('limit') || '20');
    output.set('adults', input.get('adults') || '1');
    output.set('language', language(input.get('language'), 'en-US'));
    output.set('country', (input.get('country') || 'US').trim().toUpperCase());
    output.set('currency', (input.get('currency') || 'USD').trim().toUpperCase());
  }
  if (url.pathname === '/api/finance') {
    output.set('symbol', (input.get('symbol') ?? '').trim().toUpperCase());
    output.set('timeframe', input.get('timeframe') || '1mo');
    const quote = input.get('quote')?.trim();
    if (quote) output.set('quote', quote.toUpperCase());
  }
  if (url.pathname === '/api/finance/search') {
    output.set('q', normalizedQuery(input.get('q')));
    output.set('limit', input.get('limit') || '10');
    output.set('instrument', input.get('instrument') || 'equity');
  }
  if (url.pathname === '/api/finance/movers') {
    output.set('limit', input.get('limit') || '10');
    output.set('list', input.get('list') || 'gainers');
  }
  url.search = output.toString();
  // Search uses an independent version so ranking fixes can immediately evict
  // polluted result sets without invalidating the much larger extraction cache.
  url.searchParams.set(
    '__webstractor_cache',
    url.pathname === '/api/search'
      ? SEARCH_CACHE_VERSION
      : url.pathname === '/api/social/search'
        ? SOCIAL_SEARCH_CACHE_VERSION
      : url.pathname === '/api/social/trends'
        ? SOCIAL_TRENDS_CACHE_VERSION
        : url.pathname === '/api/intelligence/overview'
          ? INTELLIGENCE_OVERVIEW_CACHE_VERSION
        : url.pathname === '/api/intelligence/lane'
          ? INTELLIGENCE_LANE_CACHE_VERSION
      : url.pathname === '/api/github/trends'
        ? GITHUB_TRENDS_CACHE_VERSION
      : url.pathname === '/api/models'
        ? MODEL_SEARCH_CACHE_VERSION
      : url.pathname === '/api/security/advisories'
        ? SECURITY_ADVISORIES_CACHE_VERSION
      : url.pathname === '/api/autocomplete'
        ? AUTOCOMPLETE_CACHE_VERSION
      : url.pathname === '/api/x/users'
        ? X_USER_SEARCH_CACHE_VERSION
      : url.pathname === '/api/news'
        ? NEWS_CACHE_VERSION
        : url.pathname === '/api/images'
          ? IMAGE_CACHE_VERSION
          : url.pathname === '/api/videos'
            ? VIDEO_CACHE_VERSION
            : url.pathname === '/api/places'
              ? PLACE_CACHE_VERSION
            : url.pathname === '/api/hotels'
              ? HOTEL_CACHE_VERSION
            : url.pathname === '/api/flights/autocomplete' || url.pathname === '/api/flights'
              ? FLIGHT_CACHE_VERSION
            : url.pathname === '/api/finance/movers'
              ? FINANCE_MOVERS_CACHE_VERSION
            : url.pathname === '/api/finance/search'
              ? FINANCE_SEARCH_CACHE_VERSION
              : url.pathname === '/api/finance'
              ? FINANCE_CACHE_VERSION
            : API_CACHE_VERSION,
  );
  return new Request(url.toString(), { method: 'GET' });
}
