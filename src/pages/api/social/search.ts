import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import {
  ExtractionError,
  isCanonicalResultRequest,
  normalizeCountryCode,
  normalizeLanguageTag,
  normalizeSearchQuery,
  normalizeSocialSearchSort,
  normalizeTrendMode,
  normalizeTrendWindow,
  runPublicSocialSearch,
  toExtractionError,
  toPublicJsonExtractionResult,
  type OutputFormat,
  type SocialSearchSort,
  type TrendMode,
  type TrendWindow,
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

  let query: string;
  let language: string;
  let country: string;
  try {
    query = normalizeSearchQuery(url.searchParams.get('q') ?? '');
    language = normalizeLanguageTag(url.searchParams.get('language') ?? undefined, 'en-US');
    country = normalizeCountryCode(url.searchParams.get('country') ?? undefined, 'US')!;
  } catch (error) {
    return errorResponse(error);
  }

  const format = formatValue as OutputFormat;
  let sort: SocialSearchSort;
  let mode: TrendMode;
  let window: TrendWindow;
  try {
    sort = normalizeSocialSearchSort(url.searchParams.get('sort') ?? undefined);
    mode = normalizeTrendMode(url.searchParams.get('mode') ?? undefined, url.searchParams.has('sort') ? sort : undefined);
    window = normalizeTrendWindow(url.searchParams.get('window') ?? undefined);
  } catch (error) {
    return errorResponse(error);
  }
  const resultUrl = new URL('/api/social/search', 'https://webstractor.com');
  resultUrl.searchParams.set('q', query);
  if (limit !== undefined) resultUrl.searchParams.set('limit', String(limit));
  if (language !== 'en-US') resultUrl.searchParams.set('language', language);
  if (country !== 'US') resultUrl.searchParams.set('country', country);
  resultUrl.searchParams.set('mode', mode);
  resultUrl.searchParams.set('window', window);
  resultUrl.searchParams.set('format', format);

  try {
    const search = await runPublicSocialSearch(
      query,
      request.headers.get('cf-connecting-ip') || 'local-development',
      env,
      {
        ...(limit === undefined ? {} : { limit }),
        resultUrl: resultUrl.toString(),
        language,
        country,
        mode,
        window,
      },
    );
    if (format === 'markdown') {
      return new Response(search.result.content, {
        headers: successHeaders(search.ttl, 'text/markdown; charset=utf-8'),
      });
    }
    return new Response(
      JSON.stringify(isCanonicalResultRequest(request) ? search.result : toPublicJsonExtractionResult(search.result)),
      { headers: successHeaders(search.ttl, 'application/json; charset=utf-8') },
    );
  } catch (error) {
    return errorResponse(error);
  }
};

export const ALL: APIRoute = () => new Response(
  JSON.stringify({ error: { code: 'method_not_allowed', message: 'Use GET https://api.webstractor.com/v1/social/search.' } }),
  {
    status: 405,
    headers: {
      Allow: 'GET',
      'Cache-Control': 'no-store',
      'Content-Type': 'application/json; charset=utf-8',
    },
  },
);
