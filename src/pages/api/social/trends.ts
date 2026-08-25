import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import {
  ExtractionError,
  isCanonicalResultRequest,
  normalizeXSignalSort,
  normalizeTrendMode,
  normalizeTrendWindow,
  runPublicSocialTrends,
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

export const GET: APIRoute = async ({ request, url }) => {
  const formatValue = url.searchParams.get('format') ?? 'json';
  const limitValue = url.searchParams.get('limit');
  let xSort: ReturnType<typeof normalizeXSignalSort>;
  let mode: ReturnType<typeof normalizeTrendMode>;
  let window: ReturnType<typeof normalizeTrendWindow>;
  try {
    xSort = normalizeXSignalSort(url.searchParams.get('xSort') ?? undefined);
    mode = normalizeTrendMode(url.searchParams.get('mode') ?? undefined);
    window = normalizeTrendWindow(url.searchParams.get('window') ?? undefined);
  } catch (error) {
    return errorResponse(error);
  }
  if (formatValue !== 'json' && formatValue !== 'markdown') {
    return errorResponse(new ExtractionError('invalid_request', 'Format must be json or markdown.', 400));
  }

  let limit: number | undefined;
  if (limitValue !== null) {
    limit = Number(limitValue);
    if (!/^\d+$/.test(limitValue) || !Number.isInteger(limit) || limit < 1 || limit > 10) {
      return errorResponse(new ExtractionError('invalid_request', 'Limit must be an integer from 1 to 10.', 400));
    }
  }

  const format = formatValue as OutputFormat;
  const resultUrl = new URL('/api/social/trends', 'https://webstractor.com');
  if (limit !== undefined) resultUrl.searchParams.set('limit', String(limit));
  if (xSort !== 'views') resultUrl.searchParams.set('xSort', xSort);
  resultUrl.searchParams.set('mode', mode);
  resultUrl.searchParams.set('window', window);
  resultUrl.searchParams.set('format', format);

  try {
    const trends = await runPublicSocialTrends(
      request.headers.get('cf-connecting-ip') || 'local-development',
      env,
      {
        ...(limit === undefined ? {} : { limit }),
        xSort,
        mode,
        window,
        resultUrl: resultUrl.toString(),
      },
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
  JSON.stringify({ error: { code: 'method_not_allowed', message: 'Use GET https://api.webstractor.com/v1/social/trends.' } }),
  {
    status: 405,
    headers: {
      Allow: 'GET',
      'Cache-Control': 'no-store',
      'Content-Type': 'application/json; charset=utf-8',
    },
  },
);
