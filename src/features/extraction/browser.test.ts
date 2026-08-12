import { describe, expect, it, vi } from 'vitest';
import { parseHTML } from 'linkedom';
import { ExtractionError } from '@webstractor/core';
import {
  alignedBrowserUserAgent,
  browserRunBindingForEngine,
  clientRenderRootSelector,
  fetchCopartLotJson,
  normalizeBrowserRunError,
  renderPageHtml,
  shouldFallbackFromKitesurf,
} from './browser';

describe('Browser Run normalization', () => {
  it('uses the managed Chromium version instead of a stale hard-coded version', () => {
    expect(alignedBrowserUserAgent(
      'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 HeadlessChrome/138.0.0.0 Safari/537.36',
      'HeadlessChrome/142.0.7444.12',
    )).toBe('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/142.0.7444.12 Safari/537.36');
  });

  it('preserves the managed identity when its version cannot be determined', () => {
    const userAgent = 'ManagedBrowser/1.0';
    expect(alignedBrowserUserAgent(userAgent, 'unknown')).toBe(userAgent);
  });

  it('selects framework hydration roots before generic page landmarks', () => {
    const react = parseHTML('<body><main>Server content</main><div id="__next">React application</div></body>').document;
    const vue = parseHTML('<body><main>Server content</main><div id="app">Vue application</div></body>').document;
    const plain = parseHTML('<body><main>Server content</main></body>').document;

    expect(clientRenderRootSelector(react as unknown as Document)).toBe('#__next');
    expect(clientRenderRootSelector(vue as unknown as Document)).toBe('#app');
    expect(clientRenderRootSelector(plain as unknown as Document)).toBe('main');
  });

  it('maps platform capacity exhaustion to a retryable high-cost limit', () => {
    expect(normalizeBrowserRunError(
      new Error('Unable to create new browser: code: 429: Browser time limit exceeded for today'),
      false,
    )).toMatchObject({ code: 'rate_limited', status: 429, retryAfter: 20 });
  });

  it('keeps navigation and session failures distinct', () => {
    expect(normalizeBrowserRunError(new Error('net::ERR_NAME_NOT_RESOLVED'), true)).toMatchObject({
      code: 'upstream_error',
      status: 502,
      message: 'The source hostname could not be resolved.',
    });
    expect(normalizeBrowserRunError(new Error('Protocol error: Target closed'), true)).toMatchObject({
      code: 'upstream_error',
      status: 502,
      message: 'A required extraction service ended unexpectedly.',
    });
  });

  it('selects Kitesurf only when acquiring a new browser session', async () => {
    const fetcher = vi.fn(async () => new Response('{}'));
    const binding = { fetch: fetcher } as unknown as BrowserRun;
    const kitesurf = browserRunBindingForEngine(binding, 'kitesurf');

    await kitesurf.fetch('https://fake.host/v1/devtools/browser?keep_alive=1000', { method: 'POST' });
    await kitesurf.fetch('https://fake.host/v1/devtools/browser/session/page/target');

    expect(fetcher).toHaveBeenNthCalledWith(
      1,
      'https://fake.host/v1/devtools/browser?keep_alive=1000&browser=kitesurf',
      { method: 'POST' },
    );
    expect(fetcher).toHaveBeenNthCalledWith(2, 'https://fake.host/v1/devtools/browser/session/page/target', undefined);
    expect(browserRunBindingForEngine(binding, 'chromium')).toBe(binding);
  });

  it('falls back to Chromium only for Kitesurf compatibility failures', async () => {
    const binding = {} as BrowserRun;
    const compatibilityError = new ExtractionError(
      'upstream_error',
      'A required extraction service ended unexpectedly.',
      502,
    );
    const renderer = vi.fn()
      .mockRejectedValueOnce(compatibilityError)
      .mockResolvedValueOnce('<html><body>Rendered by Chromium</body></html>');

    await expect(renderPageHtml(new URL('https://example.com'), binding, renderer))
      .resolves.toContain('Rendered by Chromium');
    expect(renderer).toHaveBeenNthCalledWith(1, expect.any(URL), binding, 'kitesurf');
    expect(renderer).toHaveBeenNthCalledWith(2, expect.any(URL), binding, 'chromium');
    expect(shouldFallbackFromKitesurf(compatibilityError)).toBe(true);
  });

  it('does not retry source, capacity, or navigation failures with Chromium', async () => {
    const binding = {} as BrowserRun;
    for (const error of [
      new ExtractionError('source_blocked', 'The source denied access.', 502),
      new ExtractionError('rate_limited', 'Capacity exhausted.', 429, 20),
      new ExtractionError('timeout', 'The source timed out.', 504),
      new ExtractionError('upstream_error', 'The source hostname could not be resolved.', 502),
    ]) {
      const renderer = vi.fn().mockRejectedValue(error);
      await expect(renderPageHtml(new URL('https://example.com'), binding, renderer)).rejects.toBe(error);
      expect(renderer).toHaveBeenCalledOnce();
      expect(shouldFallbackFromKitesurf(error)).toBe(false);
    }
  });

  it('uses Kitesurf first for the fixed Copart lot transport', async () => {
    const binding = {} as BrowserRun;
    const fetcher = vi.fn().mockResolvedValue({ returnCode: 1 });

    await expect(fetchCopartLotJson('52547036', binding, fetcher)).resolves.toEqual({ returnCode: 1 });
    expect(fetcher).toHaveBeenCalledWith('52547036', binding, 'kitesurf');
  });
});
