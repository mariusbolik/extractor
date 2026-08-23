import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import {
  ExtractionError,
  isCanonicalResultRequest,
  normalizeAdvisoryEcosystem,
  normalizeAdvisoryIdentifier,
  normalizeAdvisorySeverity,
  normalizeSecurityTimeframe,
  runPublicSecurityAdvisories,
  toExtractionError,
  toPublicJsonExtractionResult,
  type OutputFormat,
} from '../../../features/extraction';

export const prerender = false;

function headers(ttl: number, contentType: string): Headers {
  return new Headers({
    'Access-Control-Allow-Origin': '*',
    'Cache-Control': 'public, max-age=0, must-revalidate',
    'Cache-Tag': 'webstractor-api',
    'Content-Type': contentType,
    'X-Content-Type-Options': 'nosniff',
    'X-Robots-Tag': 'noindex',
    'X-Webstractor-Cache-TTL': String(ttl),
  });
}

function errorResponse(error: unknown): Response {
  const normalized = toExtractionError(error);
  const responseHeaders = headers(0, 'application/json; charset=utf-8');
  responseHeaders.set('Cache-Control', 'no-store');
  responseHeaders.delete('X-Webstractor-Cache-TTL');
  if (normalized.retryAfter) responseHeaders.set('Retry-After', String(normalized.retryAfter));
  return new Response(JSON.stringify({ error: { code: normalized.code, message: normalized.message } }), {
    status: normalized.status,
    headers: responseHeaders,
  });
}

function limit(value: string | null): number {
  if (value === null) return 20;
  const parsed = Number(value);
  if (!/^\d+$/.test(value) || !Number.isInteger(parsed) || parsed < 1 || parsed > 50) {
    throw new ExtractionError('invalid_request', 'Limit must be an integer from 1 to 50.', 400);
  }
  return parsed;
}

export const GET: APIRoute = async ({ request, url }) => {
  try {
    const formatValue = url.searchParams.get('format') ?? 'json';
    if (formatValue !== 'json' && formatValue !== 'markdown') {
      throw new ExtractionError('invalid_request', 'Format must be json or markdown.', 400);
    }
    const identifier = normalizeAdvisoryIdentifier(url.searchParams.get('identifier') ?? undefined);
    const ecosystem = normalizeAdvisoryEcosystem(url.searchParams.get('ecosystem') ?? undefined);
    const severity = normalizeAdvisorySeverity(url.searchParams.get('severity') ?? undefined);
    const timeframe = normalizeSecurityTimeframe(url.searchParams.get('timeframe') ?? undefined);
    const resultLimit = limit(url.searchParams.get('limit'));
    const format = formatValue as OutputFormat;
    const resultUrl = new URL('/v1/security/advisories', 'https://api.webstractor.com');
    if (identifier) resultUrl.searchParams.set('identifier', identifier);
    if (ecosystem !== 'any') resultUrl.searchParams.set('ecosystem', ecosystem);
    if (severity !== 'any') resultUrl.searchParams.set('severity', severity);
    if (timeframe !== '7d') resultUrl.searchParams.set('timeframe', timeframe);
    if (resultLimit !== 20) resultUrl.searchParams.set('limit', String(resultLimit));
    resultUrl.searchParams.set('format', format);

    const result = await runPublicSecurityAdvisories(
      request.headers.get('cf-connecting-ip') || 'local-development',
      env,
      { identifier, ecosystem, severity, timeframe, limit: resultLimit, resultUrl: resultUrl.toString() },
    );
    if (format === 'markdown') return new Response(result.result.content, { headers: headers(result.ttl, 'text/markdown; charset=utf-8') });
    return new Response(
      JSON.stringify(isCanonicalResultRequest(request) ? result.result : toPublicJsonExtractionResult(result.result)),
      { headers: headers(result.ttl, 'application/json; charset=utf-8') },
    );
  } catch (error) {
    return errorResponse(error);
  }
};

export const ALL: APIRoute = () => new Response(
  JSON.stringify({ error: { code: 'method_not_allowed', message: 'Use GET https://api.webstractor.com/v1/security/advisories.' } }),
  { status: 405, headers: { Allow: 'GET', 'Cache-Control': 'no-store', 'Content-Type': 'application/json; charset=utf-8' } },
);
