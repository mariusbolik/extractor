const GITHUB_API_ORIGIN = 'https://api.github.com';
const GITHUB_READ_PATHS = new Set(['/search/repositories', '/advisories']);

/** Add the server-held token only to fixed, read-only GitHub intelligence requests. */
export function createGitHubApiFetcher(
  accessToken: string | undefined,
  fetcher: typeof fetch = fetch,
): typeof fetch | undefined {
  const credential = accessToken?.trim();
  if (!credential) return undefined;

  return async (input, init) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    if (
      url.origin !== GITHUB_API_ORIGIN
      || !GITHUB_READ_PATHS.has(url.pathname)
      || request.method !== 'GET'
      || url.username
      || url.password
    ) {
      throw new TypeError('GitHub API transport only accepts fixed repository and advisory GET requests.');
    }

    const headers = new Headers(request.headers);
    headers.delete('Cookie');
    headers.set('Accept', 'application/vnd.github+json');
    headers.set('Authorization', `Bearer ${credential}`);
    headers.set('User-Agent', 'webstractor.com/1.0 (+https://webstractor.com)');
    headers.set('X-GitHub-Api-Version', '2026-03-10');
    return fetcher(new Request(request.url, {
      method: 'GET',
      credentials: 'omit',
      redirect: 'error',
      headers,
      signal: request.signal,
    }));
  };
}
