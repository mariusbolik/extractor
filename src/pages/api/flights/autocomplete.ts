import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { ExtractionError, isCanonicalResultRequest, normalizeCountryCode, normalizeLanguageTag, runPublicFlightAutocomplete, toExtractionError, toPublicJsonExtractionResult } from '../../../features/extraction';

export const prerender = false;
const errorResponse = (error: unknown) => { const normalized = toExtractionError(error); return new Response(JSON.stringify({ error: { code: normalized.code, message: normalized.message } }), { status: normalized.status, headers: { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store', 'Content-Type': 'application/json; charset=utf-8' } }); };
export const GET: APIRoute = async ({ request, url }) => {
  const format = url.searchParams.get('format') ?? 'json';
  if (format !== 'json' && format !== 'markdown') return errorResponse(new ExtractionError('invalid_request', 'Format must be json or markdown.', 400));
  try {
    const query = url.searchParams.get('q')?.replace(/\s+/g, ' ').trim() ?? '';
    if (query.length < 2 || query.length > 120) throw new ExtractionError('invalid_request', 'Query must contain 2 to 120 characters.', 400);
    const language = normalizeLanguageTag(url.searchParams.get('language') ?? undefined, 'en-US');
    const country = normalizeCountryCode(url.searchParams.get('country') ?? undefined, 'US')!;
    const resultUrl = new URL('/v1/flights/autocomplete', 'https://api.webstractor.com'); resultUrl.searchParams.set('q', query); resultUrl.searchParams.set('format', format);
    if (language !== 'en-US') resultUrl.searchParams.set('language', language); if (country !== 'US') resultUrl.searchParams.set('country', country);
    const search = await runPublicFlightAutocomplete(query, request.headers.get('cf-connecting-ip') || 'local-development', env, { resultUrl: resultUrl.toString(), language, country });
    const headers = { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'public, max-age=0, must-revalidate', 'Content-Type': format === 'markdown' ? 'text/markdown; charset=utf-8' : 'application/json; charset=utf-8', 'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex', 'X-Webstractor-Cache-TTL': String(search.ttl) };
    return new Response(format === 'markdown' ? search.result.content : JSON.stringify(isCanonicalResultRequest(request) ? search.result : toPublicJsonExtractionResult(search.result)), { headers });
  } catch (error) { return errorResponse(error); }
};
export const ALL: APIRoute = () => new Response(JSON.stringify({ error: { code: 'method_not_allowed', message: 'Use GET https://api.webstractor.com/v1/flights/autocomplete.' } }), { status: 405, headers: { Allow: 'GET', 'Cache-Control': 'no-store', 'Content-Type': 'application/json; charset=utf-8' } });
