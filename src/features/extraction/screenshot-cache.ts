import {
  SCREENSHOT_CACHE_TTL_SECONDS,
  screenshotContentType,
  screenshotSuccessResponse,
  type ScreenshotRequestOptions,
} from './screenshot';

export async function readScreenshotR2(
  bucket: R2Bucket,
  key: string,
  options: ScreenshotRequestOptions,
  now = Date.now(),
): Promise<Response | null> {
  const object = await bucket.get(key);
  if (!object) return null;

  const expiresAt = object.uploaded.getTime() + SCREENSHOT_CACHE_TTL_SECONDS * 1_000;
  if (expiresAt <= now) {
    await bucket.delete(key);
    return null;
  }

  const response = screenshotSuccessResponse(object.body, options.format);
  response.headers.set('Content-Length', String(object.size));
  response.headers.set('ETag', object.customMetadata?.etag ?? object.httpEtag);
  return response;
}

export async function writeScreenshotR2(
  bucket: R2Bucket,
  key: string,
  response: Response,
  options: ScreenshotRequestOptions,
): Promise<R2Object> {
  return bucket.put(key, response.body, {
    customMetadata: {
      ...(response.headers.get('ETag') ? { etag: response.headers.get('ETag')! } : {}),
    },
    httpMetadata: {
      cacheControl: `public, max-age=${SCREENSHOT_CACHE_TTL_SECONDS}`,
      contentDisposition: `inline; filename="screenshot.${options.format}"`,
      contentType: screenshotContentType(options.format),
    },
  });
}

export function screenshotResponseForEdgeStorage(response: Response): Response {
  const stored = new Response(response.body, response);
  stored.headers.set('Cache-Control', `public, max-age=${SCREENSHOT_CACHE_TTL_SECONDS}`);
  stored.headers.delete('Authorization');
  stored.headers.delete('X-Webstractor-Credits-Used');
  stored.headers.delete('X-Webstractor-Credits-Remaining');
  stored.headers.delete('X-Webstractor-Free-Remaining');
  stored.headers.delete('X-Extractor-Credits-Used');
  stored.headers.delete('X-Extractor-Credits-Remaining');
  stored.headers.delete('X-Extractor-Free-Remaining');
  return stored;
}
