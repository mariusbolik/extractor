import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import {
  ExtractionError,
  isCanonicalResultRequest,
  normalizeIntelligenceLaneSource,
  normalizeTrendMode,
  normalizeTrendWindow,
  runPublicIntelligenceLane,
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
    const source = normalizeIntelligenceLaneSource(url.searchParams.get('source') ?? undefined);
    const mode = url.searchParams.has('mode') ? normalizeTrendMode(url.searchParams.get('mode') ?? undefined) : undefined;
    const window = url.searchParams.has('window') ? normalizeTrendWindow(url.searchParams.get('window') ?? undefined) : undefined;
    const format = formatValue as OutputFormat;
    const result = await runPublicIntelligenceLane(request.headers.get('cf-connecting-ip') || 'local-development', env, {
      source,
      limit,
      sort: url.searchParams.get('sort') ?? undefined,
      mode,
      window,
      timeframe: url.searchParams.get('timeframe') ?? undefined,
      severity: url.searchParams.get('severity') ?? undefined,
      resultUrl: 'https://webstractor.com/#now',
    });
    if (format === 'markdown') return new Response(result.result.content, { headers: headers(result.ttl, 'text/markdown; charset=utf-8') });
    return new Response(JSON.stringify(isCanonicalResultRequest(request) ? result.result : toPublicJsonExtractionResult(result.result)), { headers: headers(result.ttl, 'application/json; charset=utf-8') });
  } catch (error) { return errorResponse(error); }
};

export const ALL: APIRoute = () => new Response(JSON.stringify({ error: { code: 'method_not_allowed', message: 'Use GET.' } }), { status: 405, headers: { Allow: 'GET', 'Cache-Control': 'no-store', 'Content-Type': 'application/json; charset=utf-8' } });
