const STACK_EXCHANGE_API_ORIGIN = 'https://api.stackexchange.com';
const ALLOWED_PATHS = new Set(['/2.3/search/advanced', '/2.3/questions']);

/** Add a server-held application key only to fixed, anonymous Stack Exchange GETs. */
export function createStackExchangeApiFetcher(
  apiKey: string | undefined,
  fetcher: typeof fetch = fetch,
): typeof fetch | undefined {
  const credential = apiKey?.trim();
  if (!credential) return undefined;

  return async (input, init) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    if (
      url.origin !== STACK_EXCHANGE_API_ORIGIN
      || !ALLOWED_PATHS.has(url.pathname)
      || request.method !== 'GET'
      || url.username
      || url.password
    ) {
      throw new TypeError('Stack Exchange API transport only accepts fixed public question GET requests.');
    }

    url.searchParams.set('key', credential);
    const headers = new Headers(request.headers);
    headers.delete('Authorization');
    headers.delete('Cookie');
    headers.set('Accept', 'application/json');
    headers.set('User-Agent', 'webstractor.com/1.0 (+https://webstractor.com)');
    return fetcher(new Request(url, {
      method: 'GET',
      credentials: 'omit',
      redirect: 'error',
      headers,
      signal: request.signal,
    }));
  };
}
