const GETXAPI_ORIGIN = 'https://api.getxapi.com';

/** Add the server-held credential only to fixed, read-only GetXAPI requests. */
export function createGetXApiFetcher(apiKey: string | undefined, fetcher: typeof fetch = fetch): typeof fetch | undefined {
  const credential = apiKey?.trim();
  if (!credential) return undefined;

  return async (input, init) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    if (url.origin !== GETXAPI_ORIGIN || request.method !== 'GET' || url.username || url.password) {
      throw new TypeError('GetXAPI transport only accepts fixed HTTPS GET requests.');
    }

    const headers = new Headers(request.headers);
    headers.delete('Cookie');
    headers.set('Authorization', `Bearer ${credential}`);
    return fetcher(new Request(request.url, {
      method: 'GET',
      credentials: 'omit',
      redirect: 'error',
      headers,
      signal: request.signal,
    }));
  };
}
