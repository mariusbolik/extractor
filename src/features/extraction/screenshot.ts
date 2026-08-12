import { ExtractionError, validateTargetUrl } from '@webstractor/core';
import { captureWebsiteScreenshot, type BrowserScreenshotOptions } from './browser';

export const SCREENSHOT_CACHE_TTL_SECONDS = 30 * 24 * 60 * 60;
export const SCREENSHOT_CACHE_VERSION = '2026-08-screenshot-v1';
export const SCREENSHOT_R2_PREFIX = 'screenshots/v1/';

export interface ScreenshotRequestOptions extends BrowserScreenshotOptions {
  url: URL;
}

type ScreenshotRuntime = Pick<Env, 'BROWSER_RATE_LIMITER' | 'EXTRACT_RATE_LIMITER'> & {
  BROWSER?: BrowserRun;
};

function integerParameter(
  value: string | null,
  fallback: number,
  name: string,
  minimum: number,
  maximum: number,
): number {
  if (value === null) return fallback;
  if (!/^\d+$/.test(value)) {
    throw new ExtractionError('invalid_request', `${name} must be an integer from ${minimum} to ${maximum}.`, 400);
  }
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < minimum || number > maximum) {
    throw new ExtractionError('invalid_request', `${name} must be an integer from ${minimum} to ${maximum}.`, 400);
  }
  return number;
}

export function parseScreenshotOptions(url: URL): ScreenshotRequestOptions {
  const rawUrl = url.searchParams.get('url')?.trim() ?? '';
  if (!rawUrl) {
    throw new ExtractionError('invalid_request', 'The url query parameter is required.', 400);
  }

  const format = url.searchParams.get('format') ?? 'webp';
  if (format !== 'webp' && format !== 'png') {
    throw new ExtractionError('invalid_request', 'Format must be webp or png.', 400);
  }

  const fullPageValue = url.searchParams.get('fullPage') ?? 'false';
  if (fullPageValue !== 'true' && fullPageValue !== 'false') {
    throw new ExtractionError('invalid_request', 'fullPage must be true or false.', 400);
  }

  return {
    url: validateTargetUrl(rawUrl),
    width: integerParameter(url.searchParams.get('width'), 1440, 'width', 320, 1920),
    height: integerParameter(url.searchParams.get('height'), 900, 'height', 240, 1080),
    fullPage: fullPageValue === 'true',
    format,
  };
}

/** Build the one normalized identity shared by legacy, versioned, L1, and R2 requests. */
export function screenshotCacheKey(request: Request, options: ScreenshotRequestOptions): Request {
  const url = new URL(request.url);
  url.protocol = 'https:';
  url.hostname = 'webstractor.com';
  url.port = '';
  url.pathname = '/api/screenshot';
  url.search = '';
  url.searchParams.set('url', options.url.toString());
  url.searchParams.set('width', String(options.width));
  url.searchParams.set('height', String(options.height));
  url.searchParams.set('fullPage', String(options.fullPage));
  url.searchParams.set('format', options.format);
  url.searchParams.set('__webstractor_cache', SCREENSHOT_CACHE_VERSION);
  return new Request(url, { method: 'GET' });
}

export async function screenshotR2Key(cacheKey: Request, format: 'webp' | 'png'): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(cacheKey.url));
  const hash = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${SCREENSHOT_R2_PREFIX}${hash}.${format}`;
}

export async function screenshotEtag(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const hash = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  return `"sha256-${hash}"`;
}

export function screenshotContentType(format: 'webp' | 'png'): 'image/webp' | 'image/png' {
  return format === 'webp' ? 'image/webp' : 'image/png';
}

export function screenshotSuccessResponse(
  body: BodyInit | null,
  format: 'webp' | 'png',
  ttl = SCREENSHOT_CACHE_TTL_SECONDS,
): Response {
  return new Response(body, {
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'public, max-age=0, must-revalidate',
      'Cache-Tag': 'webstractor-api',
      'Content-Disposition': `inline; filename="screenshot.${format}"`,
      'Content-Type': screenshotContentType(format),
      'X-Content-Type-Options': 'nosniff',
      'X-Robots-Tag': 'noindex',
      'X-Webstractor-Cache-TTL': String(ttl),
    },
  });
}

export function screenshotErrorResponse(error: unknown): Response {
  const normalized = error instanceof ExtractionError
    ? error
    : new ExtractionError('extraction_failed', 'The screenshot could not be created.', 422);
  const headers = new Headers({
    'Access-Control-Allow-Origin': '*',
    'Cache-Control': 'no-store',
    'Content-Type': 'application/json; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    'X-Robots-Tag': 'noindex',
  });
  if (normalized.retryAfter) headers.set('Retry-After', String(normalized.retryAfter));
  return new Response(JSON.stringify({ error: { code: normalized.code, message: normalized.message } }), {
    status: normalized.status,
    headers,
  });
}

export async function runPublicScreenshot(
  options: ScreenshotRequestOptions,
  clientKey: string,
  runtime: ScreenshotRuntime,
): Promise<Uint8Array<ArrayBuffer>> {
  const standardRate = await runtime.EXTRACT_RATE_LIMITER.limit({ key: clientKey });
  if (!standardRate.success) {
    throw new ExtractionError('rate_limited', 'Extraction rate limit exceeded.', 429, 60);
  }
  const browserRate = await runtime.BROWSER_RATE_LIMITER.limit({ key: clientKey });
  if (!browserRate.success) {
    throw new ExtractionError('rate_limited', 'High-cost request capacity is temporarily exhausted. Try again shortly.', 429, 20);
  }
  if (!runtime.BROWSER) {
    throw new ExtractionError('upstream_error', 'The screenshot service is unavailable in this environment.', 503);
  }
  return captureWebsiteScreenshot(options.url, runtime.BROWSER, options);
}
