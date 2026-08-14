import { ExtractionError, sourceResponseError } from './errors';
import { validateTargetUrl } from './url';

const MAX_REDIRECTS = 5;
const MAX_SOURCE_BYTES = 5 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 10_000;

export interface FetchedPage {
  url: string;
  contentType: string;
  body: string;
  bodyBytes: Uint8Array;
  linkHeader: string | null;
}

async function readBytesLimited(response: Response): Promise<Uint8Array> {
  const declaredLength = Number(response.headers.get('content-length') || 0);
  if (declaredLength > MAX_SOURCE_BYTES) {
    throw new ExtractionError('content_too_large', 'The source is larger than 5 MB.', 413);
  }

  if (!response.body) return new Uint8Array();
  const reader = response.body.getReader();
  let total = 0;
  const chunks: Uint8Array[] = [];

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_SOURCE_BYTES) {
      await reader.cancel();
      throw new ExtractionError('content_too_large', 'The source is larger than 5 MB.', 413);
    }
    chunks.push(value);
  }

  const output = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    output.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return output;
}

function responseBody(bytes: Uint8Array, contentType: string): Pick<FetchedPage, 'body' | 'bodyBytes'> {
  const declaredPdf = contentType.split(';', 1)[0]?.trim().toLowerCase() === 'application/pdf';
  const prefix = new TextDecoder('latin1').decode(bytes.subarray(0, Math.min(bytes.byteLength, 1_024)));
  const looksLikePdf = prefix.includes('%PDF-');
  return declaredPdf || looksLikePdf
    ? { body: '', bodyBytes: bytes }
    : { body: new TextDecoder().decode(bytes), bodyBytes: new Uint8Array() };
}

export async function fetchPublicPage(
  initialUrl: URL,
  fetcher: typeof fetch = fetch,
  accept = 'text/markdown, text/html;q=0.9, application/xhtml+xml;q=0.8, */*;q=0.1',
  additionalHeaders: Record<string, string> = {},
  cf?: RequestInitCfProperties,
  timeoutMs = FETCH_TIMEOUT_MS,
): Promise<FetchedPage> {
  let current = initialUrl;

  for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects += 1) {
    let response: Response;
    try {
      response = await fetcher(current, {
        method: 'GET',
        redirect: 'manual',
        signal: AbortSignal.timeout(timeoutMs),
        ...(cf ? { cf } : {}),
        headers: {
          Accept: accept,
          'User-Agent': 'webstractor.com/1.0 (+https://webstractor.com)',
          ...additionalHeaders,
        },
      });
    } catch (error) {
      if (error instanceof DOMException && error.name === 'TimeoutError') {
        const seconds = Math.ceil(timeoutMs / 1_000);
        throw new ExtractionError('timeout', `The source did not respond within ${seconds} seconds.`, 504);
      }
      throw new ExtractionError('upstream_error', 'The source could not be reached.', 502);
    }

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location || redirects === MAX_REDIRECTS) {
        throw new ExtractionError('upstream_error', 'The source redirected too many times.', 502);
      }
      current = validateTargetUrl(new URL(location, current).toString());
      continue;
    }

    if (response.status === 404 || response.status === 410) {
      throw new ExtractionError('not_found', 'The source was not found.', 404);
    }

    if (!response.ok) {
      throw sourceResponseError(response.status);
    }

    const bodyBytes = await readBytesLimited(response);
    const contentType = response.headers.get('content-type')?.toLowerCase() || '';
    return {
      url: response.url || current.toString(),
      contentType,
      ...responseBody(bodyBytes, contentType),
      linkHeader: response.headers.get('link'),
    };
  }

  throw new ExtractionError('upstream_error', 'The source redirected too many times.', 502);
}

/**
 * Submit JSON to a fixed public endpoint while retaining the same redirect,
 * timeout, URL-safety, status, and response-size protections as page GETs.
 * Callers remain responsible for choosing a source that needs no credentials.
 */
export async function fetchPublicJsonPost(
  initialUrl: URL,
  payload: unknown,
  fetcher: typeof fetch = fetch,
  additionalHeaders: Record<string, string> = {},
  timeoutMs = FETCH_TIMEOUT_MS,
): Promise<FetchedPage> {
  let current = validateTargetUrl(initialUrl.toString());
  const body = JSON.stringify(payload);

  for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects += 1) {
    let response: Response;
    try {
      response = await fetcher(current, {
        method: 'POST',
        redirect: 'manual',
        credentials: 'omit',
        signal: AbortSignal.timeout(timeoutMs),
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          'User-Agent': 'webstractor.com/1.0 (+https://webstractor.com)',
          ...additionalHeaders,
        },
        body,
      });
    } catch (error) {
      if (error instanceof DOMException && error.name === 'TimeoutError') {
        const seconds = Math.ceil(timeoutMs / 1_000);
        throw new ExtractionError('timeout', `The source did not respond within ${seconds} seconds.`, 504);
      }
      throw new ExtractionError('upstream_error', 'The source could not be reached.', 502);
    }

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location || redirects === MAX_REDIRECTS) {
        throw new ExtractionError('upstream_error', 'The source redirected too many times.', 502);
      }
      current = validateTargetUrl(new URL(location, current).toString());
      continue;
    }

    if (response.status === 404 || response.status === 410) {
      throw new ExtractionError('not_found', 'The source was not found.', 404);
    }
    if (!response.ok) throw sourceResponseError(response.status);

    const bodyBytes = await readBytesLimited(response);
    const contentType = response.headers.get('content-type')?.toLowerCase() || '';
    return {
      url: response.url || current.toString(),
      contentType,
      ...responseBody(bodyBytes, contentType),
      linkHeader: response.headers.get('link'),
    };
  }

  throw new ExtractionError('upstream_error', 'The source redirected too many times.', 502);
}

/**
 * Submit form data to a fixed public endpoint. Like the JSON variant, this
 * deliberately omits credentials and retains the guarded redirect, timeout,
 * and response-size policy used by all portable adapters.
 */
export async function fetchPublicFormPost(
  initialUrl: URL,
  form: URLSearchParams,
  fetcher: typeof fetch = fetch,
  additionalHeaders: Record<string, string> = {},
  timeoutMs = FETCH_TIMEOUT_MS,
): Promise<FetchedPage> {
  let current = validateTargetUrl(initialUrl.toString());

  for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects += 1) {
    let response: Response;
    try {
      response = await fetcher(current, {
        method: 'POST',
        redirect: 'manual',
        credentials: 'omit',
        signal: AbortSignal.timeout(timeoutMs),
        headers: {
          Accept: 'application/json, text/plain;q=0.9, */*;q=0.1',
          'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
          'User-Agent': 'webstractor.com/1.0 (+https://webstractor.com)',
          ...additionalHeaders,
        },
        body: form,
      });
    } catch (error) {
      if (error instanceof DOMException && error.name === 'TimeoutError') {
        throw new ExtractionError('timeout', `The source did not respond within ${Math.ceil(timeoutMs / 1_000)} seconds.`, 504);
      }
      throw new ExtractionError('upstream_error', 'The source could not be reached.', 502);
    }

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location || redirects === MAX_REDIRECTS) throw new ExtractionError('upstream_error', 'The source redirected too many times.', 502);
      current = validateTargetUrl(new URL(location, current).toString());
      continue;
    }
    if (response.status === 404 || response.status === 410) throw new ExtractionError('not_found', 'The source was not found.', 404);
    if (!response.ok) throw sourceResponseError(response.status);

    const bodyBytes = await readBytesLimited(response);
    const contentType = response.headers.get('content-type')?.toLowerCase() || '';
    return { url: response.url || current.toString(), contentType, ...responseBody(bodyBytes, contentType), linkHeader: response.headers.get('link') };
  }
  throw new ExtractionError('upstream_error', 'The source redirected too many times.', 502);
}
