import { describe, expect, it, vi } from 'vitest';
import {
  parseScreenshotOptions,
  runPublicScreenshot,
  screenshotCacheKey,
  screenshotEtag,
  screenshotR2Key,
  screenshotSuccessResponse,
} from './screenshot';
import {
  readScreenshotR2,
  screenshotResponseForEdgeStorage,
  writeScreenshotR2,
} from './screenshot-cache';

describe('screenshot request contract', () => {
  it('normalizes defaults into one versioned cache identity', async () => {
    const request = new Request('https://api.webstractor.com/v1/screenshot?url=https%3A%2F%2Fexample.com%2Fpage%23section&junk=1');
    const options = parseScreenshotOptions(new URL(request.url));
    expect(options).toEqual({
      url: new URL('https://example.com/page'),
      width: 1440,
      height: 900,
      fullPage: false,
      format: 'webp',
    });

    const concise = screenshotCacheKey(request, options);
    const explicitRequest = new Request('https://webstractor.com/api/screenshot?height=900&format=webp&fullPage=false&width=1440&url=https%3A%2F%2Fexample.com%2Fpage');
    const explicit = screenshotCacheKey(explicitRequest, parseScreenshotOptions(new URL(explicitRequest.url)));
    expect(concise.url).toBe(explicit.url);
    expect(new URL(concise.url).pathname).toBe('/api/screenshot');
    expect(new URL(concise.url).searchParams.has('junk')).toBe(false);
    await expect(screenshotR2Key(concise, 'webp')).resolves.toMatch(/^screenshots\/v1\/[a-f0-9]{64}\.webp$/);
  });

  it.each([
    ['missing URL', 'https://example.test/api/screenshot'],
    ['unsafe URL', 'https://example.test/api/screenshot?url=http%3A%2F%2F127.0.0.1'],
    ['small width', 'https://example.test/api/screenshot?url=https%3A%2F%2Fexample.com&width=319'],
    ['large height', 'https://example.test/api/screenshot?url=https%3A%2F%2Fexample.com&height=1081'],
    ['decimal width', 'https://example.test/api/screenshot?url=https%3A%2F%2Fexample.com&width=1000.5'],
    ['invalid fullPage', 'https://example.test/api/screenshot?url=https%3A%2F%2Fexample.com&fullPage=1'],
    ['invalid format', 'https://example.test/api/screenshot?url=https%3A%2F%2Fexample.com&format=jpeg'],
  ])('rejects %s before browser work', (_label, input) => {
    expect(() => parseScreenshotOptions(new URL(input))).toThrow();
  });

  it('returns deterministic binary headers and ETags', async () => {
    const bytes = Uint8Array.from([82, 73, 70, 70, 1, 2, 3]);
    const response = screenshotSuccessResponse(bytes, 'webp');
    response.headers.set('ETag', await screenshotEtag(bytes));
    expect(response.headers.get('Content-Type')).toBe('image/webp');
    expect(response.headers.get('Content-Disposition')).toBe('inline; filename="screenshot.webp"');
    expect(response.headers.get('ETag')).toMatch(/^"sha256-[a-f0-9]{64}"$/);
    await expect(response.arrayBuffer()).resolves.toHaveProperty('byteLength', bytes.byteLength);
  });

  it('applies both request limits before requiring the browser binding', async () => {
    const options = parseScreenshotOptions(new URL('https://example.test/api/screenshot?url=https%3A%2F%2Fexample.com'));
    const standard = vi.fn(async () => ({ success: false }));
    const browser = vi.fn(async () => ({ success: true }));
    await expect(runPublicScreenshot(options, 'client', {
      EXTRACT_RATE_LIMITER: { limit: standard } as unknown as RateLimit,
      BROWSER_RATE_LIMITER: { limit: browser } as unknown as RateLimit,
    })).rejects.toMatchObject({ code: 'rate_limited', status: 429 });
    expect(browser).not.toHaveBeenCalled();
  });
});

describe('screenshot R2 cache', () => {
  const options = parseScreenshotOptions(new URL('https://example.test/api/screenshot?url=https%3A%2F%2Fexample.com'));

  it('reads a fresh object and preserves the generated ETag', async () => {
    const body = new Response(Uint8Array.from([1, 2, 3])).body!;
    const bucket = {
      get: vi.fn(async () => ({
        body,
        customMetadata: { etag: '"sha256-test"' },
        httpEtag: '"r2-etag"',
        size: 3,
        uploaded: new Date('2026-08-10T00:00:00Z'),
      })),
      delete: vi.fn(),
    } as unknown as R2Bucket;
    const response = await readScreenshotR2(bucket, 'key', options, Date.parse('2026-08-11T00:00:00Z'));
    expect(response?.headers.get('ETag')).toBe('"sha256-test"');
    expect(response?.headers.get('Content-Length')).toBe('3');
  });

  it('deletes and ignores an expired object', async () => {
    const remove = vi.fn(async () => undefined);
    const bucket = {
      get: vi.fn(async () => ({
        body: new Response('old').body!, customMetadata: {}, httpEtag: '"old"', size: 3,
        uploaded: new Date('2026-06-01T00:00:00Z'),
      })),
      delete: remove,
    } as unknown as R2Bucket;
    await expect(readScreenshotR2(bucket, 'old-key', options, Date.parse('2026-08-11T00:00:00Z'))).resolves.toBeNull();
    expect(remove).toHaveBeenCalledWith('old-key');
  });

  it('stores no source URL metadata and strips metering headers from L1', async () => {
    const put = vi.fn(async (_key: string, _body: unknown, _options: unknown) => ({}) as R2Object);
    const bucket = { put } as unknown as R2Bucket;
    const response = screenshotSuccessResponse(Uint8Array.from([1]), 'webp');
    response.headers.set('ETag', '"sha256-test"');
    response.headers.set('X-Webstractor-Credits-Used', '1');
    await writeScreenshotR2(bucket, 'screenshots/v1/hash.webp', response.clone(), options);
    expect(put.mock.calls[0]?.[2]).toMatchObject({ customMetadata: { etag: '"sha256-test"' } });
    expect(JSON.stringify(put.mock.calls[0]?.[2])).not.toContain('example.com');

    const edge = screenshotResponseForEdgeStorage(response);
    expect(edge.headers.get('X-Webstractor-Credits-Used')).toBeNull();
    expect(edge.headers.get('Cache-Control')).toBe('public, max-age=2592000');
  });
});
