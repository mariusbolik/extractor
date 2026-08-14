import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import {
  ExtractionError,
  isCanonicalResultRequest,
  normalizeCountryCode,
  normalizeLanguageTag,
  runPublicFlightSearch,
  toExtractionError,
  toPublicJsonExtractionResult,
} from '../../features/extraction';

export const prerender = false;

function headers(ttl: number, contentType: string): Headers {
  return new Headers({ 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'public, max-age=0, must-revalidate', 'Content-Type': contentType, 'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex', 'X-Webstractor-Cache-TTL': String(ttl) });
}
function errorResponse(error: unknown): Response {
  const normalized = toExtractionError(error);
  const headers = new Headers({ 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store', 'Content-Type': 'application/json; charset=utf-8', 'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex' });
  if (normalized.retryAfter) headers.set('Retry-After', String(normalized.retryAfter));
  return new Response(JSON.stringify({ error: { code: normalized.code, message: normalized.message } }), { status: normalized.status, headers });
}
function integer(value: string | null, fallback: number, name: string, maximum: number): number {
  if (value === null) return fallback;
  const number = Number(value);
  if (!/^\d+$/.test(value) || !Number.isInteger(number) || number < 1 || number > maximum) throw new ExtractionError('invalid_request', `${name} must be an integer from 1 to ${maximum}.`, 400);
  return number;
}

export const GET: APIRoute = async ({ request, url }) => {
  const formatValue = url.searchParams.get('format') ?? 'json';
  if (formatValue !== 'json' && formatValue !== 'markdown') return errorResponse(new ExtractionError('invalid_request', 'Format must be json or markdown.', 400));
  try {
    const origin = url.searchParams.get('origin')?.replace(/\s+/g, ' ').trim() ?? '';
    const destination = url.searchParams.get('destination')?.replace(/\s+/g, ' ').trim() ?? '';
    const departure = url.searchParams.get('departure')?.trim() ?? '';
    if (!origin || !destination || !departure) throw new ExtractionError('invalid_request', 'Origin, destination, and departure are required.', 400);
    const language = normalizeLanguageTag(url.searchParams.get('language') ?? undefined, 'en-US');
    const country = normalizeCountryCode(url.searchParams.get('country') ?? undefined, 'US')!;
    const currency = (url.searchParams.get('currency') ?? 'USD').trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(currency)) throw new ExtractionError('invalid_request', 'Currency must be a three-letter ISO code.', 400);
    const limit = integer(url.searchParams.get('limit'), 20, 'Limit', 30);
    const adults = integer(url.searchParams.get('adults'), 1, 'Adults', 9);
    const returnDate = url.searchParams.get('return')?.trim() || undefined;
    const resultUrl = new URL('/v1/flights', 'https://api.webstractor.com');
    resultUrl.searchParams.set('origin', origin); resultUrl.searchParams.set('destination', destination); resultUrl.searchParams.set('departure', departure);
    if (returnDate) resultUrl.searchParams.set('return', returnDate);
    if (limit !== 20) resultUrl.searchParams.set('limit', String(limit));
    if (adults !== 1) resultUrl.searchParams.set('adults', String(adults));
    if (language !== 'en-US') resultUrl.searchParams.set('language', language);
    if (country !== 'US') resultUrl.searchParams.set('country', country);
    if (currency !== 'USD') resultUrl.searchParams.set('currency', currency);
    resultUrl.searchParams.set('format', formatValue);
    const search = await runPublicFlightSearch(origin, destination, departure, request.headers.get('cf-connecting-ip') || 'local-development', env, { resultUrl: resultUrl.toString(), limit, adults, language, country, currency, ...(returnDate ? { returnDate } : {}) });
    if (formatValue === 'markdown') return new Response(search.result.content, { headers: headers(search.ttl, 'text/markdown; charset=utf-8') });
    return new Response(JSON.stringify(isCanonicalResultRequest(request) ? search.result : toPublicJsonExtractionResult(search.result)), { headers: headers(search.ttl, 'application/json; charset=utf-8') });
  } catch (error) { return errorResponse(error); }
};
export const ALL: APIRoute = () => new Response(JSON.stringify({ error: { code: 'method_not_allowed', message: 'Use GET https://api.webstractor.com/v1/flights.' } }), { status: 405, headers: { Allow: 'GET', 'Cache-Control': 'no-store', 'Content-Type': 'application/json; charset=utf-8' } });
