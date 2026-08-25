import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import {
  ExtractionError,
  isCanonicalResultRequest,
  normalizeXSignalSort,
  normalizeTrendMode,
  normalizeTrendWindow,
  runPublicIntelligenceOverview,
  toExtractionError,
  toPublicJsonExtractionResult,
  type OutputFormat,
} from '../../../features/extraction';

export const prerender = false;

function headers(ttl: number, contentType: string): Headers {
  return new Headers({ 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'public, max-age=0, must-revalidate', 'Cache-Tag': 'webstractor-api', 'Content-Type': contentType, 'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex', 'X-Webstractor-Cache-TTL': String(ttl) });
}
function errorResponse(error: unknown): Response {
  const normalized = toExtractionError(error);
  const responseHeaders = headers(0, 'application/json; charset=utf-8');
  responseHeaders.set('Cache-Control', 'no-store'); responseHeaders.delete('X-Webstractor-Cache-TTL');
  if (normalized.retryAfter) responseHeaders.set('Retry-After', String(normalized.retryAfter));
  return new Response(JSON.stringify({ error: { code: normalized.code, message: normalized.message } }), { status: normalized.status, headers: responseHeaders });
}
export const GET: APIRoute = async ({ request, url }) => {
  try {
    const formatValue = url.searchParams.get('format') ?? 'json';
    if (formatValue !== 'json' && formatValue !== 'markdown') throw new ExtractionError('invalid_request', 'Format must be json or markdown.', 400);
    const rawLimit = url.searchParams.get('limit');
    const limit = rawLimit === null ? 5 : Number(rawLimit);
    if (rawLimit !== null && (!/^\d+$/.test(rawLimit) || !Number.isInteger(limit) || limit < 1 || limit > 5)) throw new ExtractionError('invalid_request', 'Limit must be an integer from 1 to 5.', 400);
    const xSort = normalizeXSignalSort(url.searchParams.get('xSort') ?? undefined);
    const mode = normalizeTrendMode(url.searchParams.get('mode') ?? undefined);
    const window = normalizeTrendWindow(url.searchParams.get('window') ?? undefined);
    const format = formatValue as OutputFormat;
    const resultUrl = new URL('/v1/intelligence/overview', 'https://api.webstractor.com');
    if (limit !== 5) resultUrl.searchParams.set('limit', String(limit));
    if (xSort !== 'views') resultUrl.searchParams.set('xSort', xSort);
    resultUrl.searchParams.set('mode', mode);
    resultUrl.searchParams.set('window', window);
    resultUrl.searchParams.set('format', format);
    const result = await runPublicIntelligenceOverview(request.headers.get('cf-connecting-ip') || 'local-development', env, { limit, xSort, mode, window, resultUrl: resultUrl.toString() });
    if (format === 'markdown') return new Response(result.result.content, { headers: headers(result.ttl, 'text/markdown; charset=utf-8') });
    return new Response(JSON.stringify(isCanonicalResultRequest(request) ? result.result : toPublicJsonExtractionResult(result.result)), { headers: headers(result.ttl, 'application/json; charset=utf-8') });
  } catch (error) { return errorResponse(error); }
};
export const ALL: APIRoute = () => new Response(JSON.stringify({ error: { code: 'method_not_allowed', message: 'Use GET https://api.webstractor.com/v1/intelligence/overview.' } }), { status: 405, headers: { Allow: 'GET', 'Cache-Control': 'no-store', 'Content-Type': 'application/json; charset=utf-8' } });
