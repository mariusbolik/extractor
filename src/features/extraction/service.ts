import {
  ExtractionError,
  extractPdfBytes,
  extractUrl,
  extractionTtl,
  toPublicExtractionResult,
  type ExtractionDependencies,
  type PublicExtractionResult,
} from '@webstractor/core';
import { fetchCopartLotJson, renderPageHtml } from './browser';
import { createXGuestFetcher } from './x-guest-transport';

type ExtractionRuntime = Pick<Env, 'BROWSER_RATE_LIMITER' | 'DB' | 'EXTRACT_RATE_LIMITER'> & {
  BROWSER?: BrowserRun;
};

export interface PublicExtraction {
  result: PublicExtractionResult;
  ttl: number;
}

type PdfExtractionRuntime = Pick<Env, 'EXTRACT_RATE_LIMITER'>;

/** Parse a caller-supplied PDF in memory. Uploaded files are never cached or stored. */
export async function runPublicPdfExtraction(
  bytes: Uint8Array,
  fileName: string | undefined,
  clientKey: string,
  runtime: PdfExtractionRuntime,
): Promise<PublicExtractionResult> {
  const rate = await runtime.EXTRACT_RATE_LIMITER.limit({ key: clientKey });
  if (!rate.success) {
    throw new ExtractionError('rate_limited', 'Extraction rate limit exceeded.', 429, 60);
  }

  const extracted = await extractPdfBytes(bytes, {
    url: 'https://api.webstractor.com/v1/extract',
    ...(fileName ? { fileName } : {}),
  });
  return toPublicExtractionResult(extracted);
}

const workerGoogleNewsFetcher: typeof fetch = async (input, init) => {
  const { fetchGoogleNewsRss } = await import('./google-news-transport');
  return fetchGoogleNewsRss(input, init);
};

/**
 * Run one cache miss through the shared limits and extraction pipeline.
 * HTTP and MCP callers both use this function so neither can accidentally
 * bypass the expensive browser-rendering limit.
 */
export async function runPublicExtraction(
  rawUrl: string,
  clientKey: string,
  runtime: ExtractionRuntime,
  options: Pick<ExtractionDependencies, 'fetcher' | 'focus' | 'googleNewsFetcher'> = {},
): Promise<PublicExtraction> {
  const rate = await runtime.EXTRACT_RATE_LIMITER.limit({ key: clientKey });
  if (!rate.success) {
    throw new ExtractionError('rate_limited', 'Extraction rate limit exceeded.', 429, 60);
  }

  const extracted = await extractUrl(rawUrl, {
    ...(options.fetcher ? { fetcher: options.fetcher } : {}),
    googleNewsFetcher: options.googleNewsFetcher
      ?? options.fetcher
      ?? workerGoogleNewsFetcher,
    xGuestFetcher: createXGuestFetcher(runtime.DB, options.fetcher ?? fetch),
    ...(runtime.BROWSER
      ? { fetchCopartLot: (lotNumber: string) => fetchCopartLotJson(lotNumber, runtime.BROWSER!) }
      : {}),
    ...(runtime.BROWSER
      ? { renderPageHtml: (url: URL) => renderPageHtml(url, runtime.BROWSER!) }
      : {}),
    allowBrowser: async () => {
      const browserRate = await runtime.BROWSER_RATE_LIMITER.limit({ key: clientKey });
      return browserRate.success;
    },
    focus: options.focus,
  });

  return {
    result: toPublicExtractionResult(extracted),
    ttl: extractionTtl(extracted),
  };
}
