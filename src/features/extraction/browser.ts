import puppeteer from '@cloudflare/puppeteer';
import {
  assertNoAccessInterstitial,
  ExtractionError,
  sourceResponseError,
  validateTargetUrl,
} from '@webstractor/core';

const BROWSER_TIMEOUT_MS = 12_000;
const NETWORK_SETTLE_TIMEOUT_MS = 2_000;
const CLIENT_RENDER_SETTLE_TIMEOUT_MS = 4_000;
const CLIENT_RENDER_STABILITY_MS = 500;
const BROWSER_CLOSE_TIMEOUT_MS = 1_000;
const MAX_RENDERED_BYTES = 5 * 1024 * 1024;
const MAX_COPART_LOT_BYTES = 500_000;
export const MAX_SCREENSHOT_BYTES = 10 * 1024 * 1024;
export const MAX_SCREENSHOT_PAGE_HEIGHT = 10_000;

const UNNEEDED_RESOURCE_TYPES = new Set(['font', 'image', 'media']);
const CLIENT_ROOT_SELECTORS = [
  '#__next', '#__nuxt', '#root', '#app', '[data-reactroot]', '[data-v-app]',
  '[data-server-rendered]', 'app-root', 'main', '[role="main"]', 'body',
];

export type BrowserEngine = 'kitesurf' | 'chromium';

type BrowserRenderer = (
  url: URL,
  binding: BrowserRun,
  engine: BrowserEngine,
) => Promise<string>;

type BrowserJsonFetcher = (
  lotNumber: string,
  binding: BrowserRun,
  engine: BrowserEngine,
) => Promise<unknown>;

/** Select a Browser Run engine without introducing a runtime API credential. */
export function browserRunBindingForEngine(
  binding: BrowserRun,
  engine: BrowserEngine,
): BrowserRun {
  if (engine === 'chromium') return binding;

  return {
    fetch(input: RequestInfo | URL, init?: RequestInit) {
      const rawUrl = typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;
      const url = new URL(rawUrl);
      if (url.pathname === '/v1/devtools/browser') {
        url.searchParams.set('browser', 'kitesurf');
        return binding.fetch(url.toString(), init);
      }
      return binding.fetch(input, init);
    },
  } as BrowserRun;
}

/** Retry only failures that indicate incomplete Kitesurf/CDP compatibility. */
export function shouldFallbackFromKitesurf(error: unknown): boolean {
  return error instanceof ExtractionError && (
    error.code === 'extraction_failed'
    || (
      error.code === 'upstream_error'
      && /(?:service ended unexpectedly|service is temporarily unavailable)/i.test(error.message)
    )
  );
}

export function alignedBrowserUserAgent(originalUserAgent: string, browserVersion: string): string {
  const version = browserVersion.match(/(?:HeadlessChrome|Chrome)\/([\d.]+)/i)?.[1];
  if (!version) return originalUserAgent;
  return originalUserAgent.replace(/HeadlessChrome\/[\d.]+/i, `Chrome/${version}`);
}

/** Select the public DOM root whose content should settle after hydration. */
export function clientRenderRootSelector(document: Pick<Document, 'querySelector'>): string {
  return CLIENT_ROOT_SELECTORS.find((selector) => document.querySelector(selector)) ?? 'body';
}

function rootSnapshot(selectors: string[]) {
  for (const selector of selectors) {
    const root = document.querySelector(selector);
    if (root) return { selector, text: (root as HTMLElement).innerText ?? root.textContent ?? '' };
  }
  return { selector: 'body', text: document.body?.innerText ?? '' };
}

function meaningfulText(value: string): boolean {
  return value.replace(/\s+/g, ' ').trim().length >= 80;
}

function numericErrorStatus(error: unknown): number | null {
  if (!error || typeof error !== 'object') return null;
  const record = error as Record<string, unknown>;
  for (const key of ['status', 'statusCode', 'code']) {
    const value = record[key];
    if (typeof value === 'number') return value;
    if (typeof value === 'string' && /^\d{3}$/.test(value)) return Number(value);
  }
  return null;
}

export function normalizeBrowserRunError(error: unknown, browserStarted: boolean): ExtractionError {
  if (error instanceof ExtractionError) return error;

  const message = error instanceof Error ? error.message : String(error);
  const status = numericErrorStatus(error);
  if (
    status === 429
    || /(?:too many requests|browser time limit exceeded|unable to create new browser[^\n]*429|browser acquisition[^\n]*limit)/i.test(message)
  ) {
    return new ExtractionError(
      'rate_limited',
      'High-cost extraction capacity is temporarily exhausted. Try again shortly.',
      429,
      20,
    );
  }
  if (/timeout/i.test(message)) {
    return new ExtractionError('timeout', 'The source did not finish loading within 12 seconds.', 504);
  }
  if (/ERR_NAME_NOT_RESOLVED/i.test(message)) {
    return new ExtractionError('upstream_error', 'The source hostname could not be resolved.', 502);
  }
  if (/ERR_CONNECTION_REFUSED/i.test(message)) {
    return new ExtractionError('upstream_error', 'The source refused the connection.', 502);
  }
  if (/ERR_CONNECTION_(?:TIMED_OUT|CLOSED|RESET)|ERR_TIMED_OUT/i.test(message)) {
    return new ExtractionError('timeout', 'The connection to the source timed out.', 504);
  }
  if (/ERR_TOO_MANY_REDIRECTS/i.test(message)) {
    return new ExtractionError('upstream_error', 'The source redirected too many times.', 502);
  }
  if (/ERR_CERT_/i.test(message)) {
    return new ExtractionError('upstream_error', 'The source has an invalid or unsupported TLS certificate.', 502);
  }
  if (/(?:protocol error|target closed|browser closed|session closed|connection closed)/i.test(message)) {
    return new ExtractionError('upstream_error', 'A required extraction service ended unexpectedly.', 502);
  }
  if (!browserStarted) {
    return new ExtractionError('upstream_error', 'A required extraction service is temporarily unavailable.', 502);
  }
  return new ExtractionError('extraction_failed', 'The source loaded, but its content could not be extracted.', 422);
}

async function closeBrowserWithinDeadline(
  browser: Awaited<ReturnType<typeof puppeteer.launch>>,
): Promise<void> {
  // Browser cleanup has occasionally stalled after a failed navigation. Do not
  // keep the API request—and the billable browser session—open indefinitely.
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      browser.close(),
      new Promise<void>((resolve) => {
        timeout = setTimeout(resolve, BROWSER_CLOSE_TIMEOUT_MS);
      }),
    ]);
  } catch {
    // Cleanup must not replace the extraction result or its error.
  } finally {
    if (timeout) clearTimeout(timeout);
  }
}

export interface BrowserScreenshotOptions {
  width: number;
  height: number;
  fullPage: boolean;
  format: 'webp' | 'png';
}

/** Render one deterministic, unauthenticated public-page screenshot. */
export async function captureWebsiteScreenshot(
  url: URL,
  binding: BrowserRun,
  options: BrowserScreenshotOptions,
): Promise<Uint8Array<ArrayBuffer>> {
  let browser: Awaited<ReturnType<typeof puppeteer.launch>> | null = null;

  try {
    browser = await puppeteer.launch(binding);
    const page = await browser.newPage();
    await page.setViewport({
      width: options.width,
      height: options.height,
      deviceScaleFactor: 1,
      isMobile: false,
      hasTouch: false,
    });
    await page.emulateMediaType('screen');
    await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'light' }]);

    try {
      const [originalUserAgent, browserVersion] = await Promise.all([
        browser.userAgent(),
        browser.version(),
      ]);
      const userAgent = alignedBrowserUserAgent(originalUserAgent, browserVersion);
      if (userAgent !== originalUserAgent) await page.setUserAgent(userAgent);
    } catch {
      // The managed browser's default identity is a safe fallback.
    }

    await page.setExtraHTTPHeaders({ 'Accept-Language': 'en-US,en;q=0.9' });
    await page.setRequestInterception(true);
    page.on('request', (request) => {
      const requestUrl = request.url();
      if (requestUrl.startsWith('data:') || requestUrl.startsWith('blob:')) {
        void request.continue();
        return;
      }
      try {
        validateTargetUrl(requestUrl);
        void request.continue();
      } catch {
        void request.abort('blockedbyclient');
      }
    });

    const response = await page.goto(url.toString(), {
      waitUntil: 'domcontentloaded',
      timeout: BROWSER_TIMEOUT_MS,
    });
    if (!response) {
      throw new ExtractionError('upstream_error', 'The source did not return an HTTP response.', 502);
    }
    if (!response.ok()) {
      const status = response.status();
      if (status === 404 || status === 410) {
        throw new ExtractionError('not_found', `The source was not found (HTTP ${status}).`, 404);
      }
      throw sourceResponseError(status);
    }

    try {
      await page.waitForNetworkIdle({
        concurrency: 2,
        idleTime: 500,
        timeout: NETWORK_SETTLE_TIMEOUT_MS,
      });
    } catch {
      // Streaming and analytics requests must not make capture unbounded.
    }

    const interstitialSample = await page.evaluate(() =>
      document.documentElement?.outerHTML.slice(0, 1_000_000) ?? '');
    assertNoAccessInterstitial(interstitialSample);

    await page.addStyleTag({
      content: `
        *, *::before, *::after {
          animation-delay: 0s !important;
          animation-duration: 0s !important;
          caret-color: transparent !important;
          scroll-behavior: auto !important;
          transition-delay: 0s !important;
          transition-duration: 0s !important;
        }
      `,
    }).catch(() => undefined);

    let clip: { x: number; y: number; width: number; height: number } | undefined;
    if (options.fullPage) {
      const pageHeight = await page.evaluate(() => Math.max(
        document.body?.scrollHeight ?? 0,
        document.body?.offsetHeight ?? 0,
        document.documentElement?.clientHeight ?? 0,
        document.documentElement?.scrollHeight ?? 0,
        document.documentElement?.offsetHeight ?? 0,
      ));
      if (!Number.isFinite(pageHeight) || pageHeight < 1 || pageHeight > MAX_SCREENSHOT_PAGE_HEIGHT) {
        throw new ExtractionError(
          'content_too_large',
          `Full-page screenshots are limited to ${MAX_SCREENSHOT_PAGE_HEIGHT.toLocaleString('en-US')} pixels in height.`,
          413,
        );
      }
      clip = { x: 0, y: 0, width: options.width, height: Math.ceil(pageHeight) };
    }

    const output = await page.screenshot({
      type: options.format,
      ...(options.format === 'webp' ? { quality: 82 } : {}),
      ...(clip ? { clip, captureBeyondViewport: true } : {}),
      optimizeForSpeed: true,
    });
    const bytes = Uint8Array.from(output);
    if (bytes.byteLength > MAX_SCREENSHOT_BYTES) {
      throw new ExtractionError('content_too_large', 'The screenshot is larger than 10 MB.', 413);
    }
    return bytes;
  } catch (error) {
    const normalized = normalizeBrowserRunError(error, Boolean(browser));
    if (normalized.code === 'extraction_failed') {
      throw new ExtractionError('extraction_failed', 'The page loaded, but a screenshot could not be created.', 422);
    }
    throw normalized;
  } finally {
    if (browser) await closeBrowserWithinDeadline(browser);
  }
}

async function renderPageHtmlWithEngine(
  url: URL,
  binding: BrowserRun,
  engine: BrowserEngine,
): Promise<string> {
  let browser: Awaited<ReturnType<typeof puppeteer.launch>> | null = null;

  try {
    browser = await puppeteer.launch(browserRunBindingForEngine(binding, engine));
    const page = await browser.newPage();
    // Keep the browser's real platform and Chromium version. Removing only the
    // HeadlessChrome token avoids stale, internally inconsistent identities;
    // it does not add cookies, credentials, stealth patches, or challenge work.
    try {
      const [originalUserAgent, browserVersion] = await Promise.all([
        browser.userAgent(),
        browser.version(),
      ]);
      const userAgent = alignedBrowserUserAgent(originalUserAgent, browserVersion);
      if (userAgent !== originalUserAgent) await page.setUserAgent(userAgent);
    } catch {
      // Identity normalization is optional; the managed browser default is safe.
    }
    await page.setExtraHTTPHeaders({ 'Accept-Language': 'en-US,en;q=0.9' });
    await page.setRequestInterception(true);
    page.on('request', (request) => {
      // Extraction needs DOM text, not visual assets. Blocking these resource
      // types reduces transfer, page activity, and billable session duration.
      if (UNNEEDED_RESOURCE_TYPES.has(request.resourceType())) {
        void request.abort('blockedbyclient');
        return;
      }

      const requestUrl = request.url();
      if (requestUrl.startsWith('data:') || requestUrl.startsWith('blob:')) {
        void request.continue();
        return;
      }

      try {
        validateTargetUrl(requestUrl);
        void request.continue();
      } catch {
        void request.abort('blockedbyclient');
      }
    });

    const response = await page.goto(url.toString(), {
      // Modern pages often keep analytics and streaming requests open forever.
      // DOMContentLoaded gives scripts a document without waiting for all
      // background traffic to finish.
      waitUntil: 'domcontentloaded',
      timeout: BROWSER_TIMEOUT_MS,
    });

    if (!response) {
      throw new ExtractionError(
        'upstream_error',
        'The source did not return an HTTP response.',
        502,
      );
    }

    if (!response.ok()) {
      const status = response.status();
      if (status === 404 || status === 410) {
        throw new ExtractionError('not_found', `The source was not found (HTTP ${status}).`, 404);
      }
      throw sourceResponseError(status);
    }

    const initialRoot = await page.evaluate(rootSnapshot, CLIENT_ROOT_SELECTORS).catch(() => ({ selector: 'body', text: '' }));

    try {
      // Give client-rendered content a short opportunity to settle. A timeout
      // here is intentionally non-fatal because the current DOM may be useful.
      await page.waitForNetworkIdle({
        concurrency: 2,
        idleTime: 500,
        timeout: NETWORK_SETTLE_TIMEOUT_MS,
      });
    } catch {
      // Long-lived requests are common; the loaded DOM is still useful.
    }

    let renderedRoot = await page.evaluate(rootSnapshot, CLIENT_ROOT_SELECTORS).catch(() => initialRoot);
    try {
      // React, Vue, Next, and Nuxt all hydrate a stable application root. A
      // body-level change is too broad: analytics banners can arrive before
      // the actual application data. Wait only for the selected root to gain
      // meaningful content, then sample it again to avoid serializing a
      // transient loading state.
      if (
        renderedRoot.selector === initialRoot.selector
        && renderedRoot.text === initialRoot.text
        && renderedRoot.selector !== 'body'
      ) {
        await page.waitForFunction(
          ({ selector, initialText }) => {
            const root = document.querySelector(selector);
            const current = (root as HTMLElement | null)?.innerText ?? root?.textContent ?? '';
            return current !== initialText && current.replace(/\s+/g, ' ').trim().length >= 80;
          },
          { timeout: CLIENT_RENDER_SETTLE_TIMEOUT_MS, polling: 250 },
          { selector: renderedRoot.selector, initialText: renderedRoot.text },
        );
        renderedRoot = await page.evaluate(rootSnapshot, CLIENT_ROOT_SELECTORS).catch(() => renderedRoot);
      }
      if (meaningfulText(renderedRoot.text)) {
        await new Promise((resolve) => setTimeout(resolve, CLIENT_RENDER_STABILITY_MS));
        const afterStability = await page.evaluate(rootSnapshot, CLIENT_ROOT_SELECTORS).catch(() => renderedRoot);
        if (afterStability.selector === renderedRoot.selector && afterStability.text !== renderedRoot.text) {
          // One additional quiet interval captures a final hydration update
          // without extending the bounded wait into an open-ended poll.
          await new Promise((resolve) => setTimeout(resolve, CLIENT_RENDER_STABILITY_MS));
        }
      }
    } catch {
      // The current DOM may already be complete or the application may be
      // static. Extraction below decides whether it is useful.
    }

    const html = await page.content();
    if (new TextEncoder().encode(html).byteLength > MAX_RENDERED_BYTES) {
      throw new ExtractionError('content_too_large', 'The processed page is larger than 5 MB.', 413);
    }
    assertNoAccessInterstitial(html);

    return html;
  } catch (error) {
    throw normalizeBrowserRunError(error, Boolean(browser));
  } finally {
    if (browser) await closeBrowserWithinDeadline(browser);
  }
}

/**
 * Prefer the lightweight Kitesurf engine for rendered HTML, then use Chromium
 * only when Kitesurf reports an engine or CDP compatibility failure.
 * Screenshot capture remains explicitly Chromium-backed.
 */
export async function renderPageHtml(
  url: URL,
  binding: BrowserRun,
  renderer: BrowserRenderer = renderPageHtmlWithEngine,
): Promise<string> {
  try {
    return await renderer(url, binding, 'kitesurf');
  } catch (error) {
    if (!shouldFallbackFromKitesurf(error)) throw error;
    return renderer(url, binding, 'chromium');
  }
}

async function fetchCopartLotJsonWithEngine(
  lotNumber: string,
  binding: BrowserRun,
  engine: BrowserEngine,
): Promise<unknown> {
  if (!/^\d{6,12}$/.test(lotNumber)) {
    throw new ExtractionError('invalid_url', 'A valid Copart lot number is required.', 400);
  }

  let browser: Awaited<ReturnType<typeof puppeteer.launch>> | null = null;
  try {
    browser = await puppeteer.launch(browserRunBindingForEngine(binding, engine));
    const page = await browser.newPage();
    const endpoint = `https://www.copart.com/public/data/lotdetails/solr/${lotNumber}`;
    const response = await page.goto(endpoint, {
      waitUntil: 'domcontentloaded',
      timeout: BROWSER_TIMEOUT_MS,
    });
    if (!response) throw new ExtractionError('upstream_error', 'The source did not return an HTTP response.', 502);
    if (!response.ok()) {
      if (response.status() === 404 || response.status() === 410) {
        throw new ExtractionError('not_found', 'The Copart lot was not found.', 404);
      }
      throw sourceResponseError(response.status());
    }

    const body = await page.evaluate(() => document.body?.innerText ?? '');
    if (new TextEncoder().encode(body).byteLength > MAX_COPART_LOT_BYTES) {
      throw new ExtractionError('content_too_large', 'The Copart lot data is larger than 500 KB.', 413);
    }
    if (!/^\s*\{/.test(body)) {
      assertNoAccessInterstitial(body);
      throw new ExtractionError('extraction_failed', 'The Copart lot did not return structured data.', 422);
    }
    try {
      return JSON.parse(body);
    } catch {
      throw new ExtractionError('extraction_failed', 'The Copart lot returned malformed structured data.', 422);
    }
  } catch (error) {
    throw normalizeBrowserRunError(error, Boolean(browser));
  } finally {
    if (browser) await closeBrowserWithinDeadline(browser);
  }
}

/** Fetch one numeric Copart lot from its fixed public structured representation. */
export async function fetchCopartLotJson(
  lotNumber: string,
  binding: BrowserRun,
  fetcher: BrowserJsonFetcher = fetchCopartLotJsonWithEngine,
): Promise<unknown> {
  try {
    return await fetcher(lotNumber, binding, 'kitesurf');
  } catch (error) {
    if (!shouldFallbackFromKitesurf(error)) throw error;
    return fetcher(lotNumber, binding, 'chromium');
  }
}
