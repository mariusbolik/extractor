const browserMocks = vi.hoisted(() => ({
  launch: vi.fn(),
}));

vi.mock('@cloudflare/puppeteer', () => ({
  default: { launch: browserMocks.launch },
}));

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { captureWebsiteScreenshot } from './browser';

function browserFixture(pageHeight = 1200) {
  let requestHandler: ((request: any) => void) | undefined;
  let evaluateCall = 0;
  const page = {
    addStyleTag: vi.fn(async () => ({})),
    emulateMediaFeatures: vi.fn(async () => undefined),
    emulateMediaType: vi.fn(async () => undefined),
    evaluate: vi.fn(async () => (++evaluateCall === 1 ? '<html><body>Public page</body></html>' : pageHeight)),
    goto: vi.fn(async () => ({ ok: () => true, status: () => 200 })),
    on: vi.fn((event: string, handler: (request: any) => void) => {
      if (event === 'request') requestHandler = handler;
    }),
    screenshot: vi.fn(async () => Uint8Array.from([82, 73, 70, 70])),
    setExtraHTTPHeaders: vi.fn(async () => undefined),
    setRequestInterception: vi.fn(async () => undefined),
    setUserAgent: vi.fn(async () => undefined),
    setViewport: vi.fn(async () => undefined),
    waitForNetworkIdle: vi.fn(async () => undefined),
  };
  const browser = {
    close: vi.fn(async () => undefined),
    newPage: vi.fn(async () => page),
    userAgent: vi.fn(async () => 'HeadlessChrome/140.0.0.0'),
    version: vi.fn(async () => 'HeadlessChrome/140.0.0.0'),
  };
  browserMocks.launch.mockResolvedValue(browser);
  return { browser, page, requestHandler: () => requestHandler };
}

describe('website screenshot browser guard', () => {
  beforeEach(() => vi.clearAllMocks());

  it('captures a bounded full page and rejects unsafe subrequests', async () => {
    const fixture = browserFixture();
    const bytes = await captureWebsiteScreenshot(
      new URL('https://example.com'),
      {} as BrowserRun,
      { width: 1280, height: 720, fullPage: true, format: 'webp' },
    );
    expect(bytes).toEqual(Uint8Array.from([82, 73, 70, 70]));
    expect(fixture.page.setViewport).toHaveBeenCalledWith(expect.objectContaining({ width: 1280, height: 720, deviceScaleFactor: 1 }));
    expect(fixture.page.screenshot).toHaveBeenCalledWith(expect.objectContaining({
      type: 'webp', quality: 82, clip: { x: 0, y: 0, width: 1280, height: 1200 },
    }));

    const unsafe = { url: () => 'http://127.0.0.1/private', abort: vi.fn(), continue: vi.fn() };
    fixture.requestHandler()?.(unsafe);
    expect(unsafe.abort).toHaveBeenCalledWith('blockedbyclient');
    expect(unsafe.continue).not.toHaveBeenCalled();
    expect(fixture.browser.close).toHaveBeenCalledOnce();
  });

  it('rejects oversized full pages and still closes the browser', async () => {
    const fixture = browserFixture(10_001);
    await expect(captureWebsiteScreenshot(
      new URL('https://example.com'),
      {} as BrowserRun,
      { width: 1440, height: 900, fullPage: true, format: 'png' },
    )).rejects.toMatchObject({ code: 'content_too_large', status: 413 });
    expect(fixture.page.screenshot).not.toHaveBeenCalled();
    expect(fixture.browser.close).toHaveBeenCalledOnce();
  });
});
