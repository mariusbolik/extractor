import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import {
  ExtractionError,
  isCanonicalResultRequest,
  normalizeGitHubTrendTimeframe,
  normalizeProgrammingLanguage,
  runPublicGitHubTrends,
  toExtractionError,
  toPublicJsonExtractionResult,
  type OutputFormat,
} from '../../../features/extraction';

export const prerender = false;

function successHeaders(ttl: number, contentType: string): Headers {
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
  const headers = new Headers({
    'Access-Control-Allow-Origin': '*',
    'Cache-Control': 'no-store',
    'Content-Type': 'application/json; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    'X-Robots-Tag': 'noindex',
  });
  if (normalized.retryAfter) headers.set('Retry-After', String(normalized.retryAfter));
  return new Response(
    JSON.stringify({ error: { code: normalized.code, message: normalized.message } }),
    { status: normalized.status, headers },
  );
}

function normalizedLimit(value: string | null): number {
  if (value === null) return 10;
  const limit = Number(value);
  if (!/^\d+$/.test(value) || !Number.isInteger(limit) || limit < 1 || limit > 25) {
    throw new ExtractionError('invalid_request', 'Limit must be an integer from 1 to 25.', 400);
  }
  return limit;
}

export const GET: APIRoute = async ({ request, url }) => {
  const formatValue = url.searchParams.get('format') ?? 'json';
  if (formatValue !== 'json' && formatValue !== 'markdown') {
    return errorResponse(new ExtractionError('invalid_request', 'Format must be json or markdown.', 400));
  }

  try {
    const timeframe = normalizeGitHubTrendTimeframe(url.searchParams.get('timeframe') ?? undefined);
    const programmingLanguage = normalizeProgrammingLanguage(url.searchParams.get('programmingLanguage') ?? undefined);
    const limit = normalizedLimit(url.searchParams.get('limit'));
    const format = formatValue as OutputFormat;
    const resultUrl = new URL('/v1/github/trends', 'https://api.webstractor.com');
    if (timeframe !== '1d') resultUrl.searchParams.set('timeframe', timeframe);
    if (programmingLanguage) resultUrl.searchParams.set('programmingLanguage', programmingLanguage);
    if (limit !== 10) resultUrl.searchParams.set('limit', String(limit));
    resultUrl.searchParams.set('format', format);

    const trends = await runPublicGitHubTrends(
      request.headers.get('cf-connecting-ip') || 'local-development',
      env,
      { timeframe, programmingLanguage, limit, resultUrl: resultUrl.toString() },
    );
    if (format === 'markdown') {
      return new Response(trends.result.content, {
        headers: successHeaders(trends.ttl, 'text/markdown; charset=utf-8'),
      });
    }
    return new Response(
      JSON.stringify(isCanonicalResultRequest(request) ? trends.result : toPublicJsonExtractionResult(trends.result)),
      { headers: successHeaders(trends.ttl, 'application/json; charset=utf-8') },
    );
  } catch (error) {
    return errorResponse(error);
  }
};

export const ALL: APIRoute = () => new Response(
  JSON.stringify({ error: { code: 'method_not_allowed', message: 'Use GET https://api.webstractor.com/v1/github/trends.' } }),
  {
    status: 405,
    headers: { Allow: 'GET', 'Cache-Control': 'no-store', 'Content-Type': 'application/json; charset=utf-8' },
  },
);
