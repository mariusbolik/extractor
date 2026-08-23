import { describe, expect, it, vi } from 'vitest';
import { createGitHubApiFetcher } from './github-api-transport';

describe('GitHub API credential transport', () => {
  it('adds the token and fixed API headers only to repository search', async () => {
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const request = input instanceof Request ? input : new Request(input);
      expect(request.url).toContain('https://api.github.com/search/repositories?q=');
      expect(request.method).toBe('GET');
      expect(request.redirect).toBe('error');
      expect(request.headers.get('Accept')).toBe('application/vnd.github+json');
      expect(request.headers.get('Authorization')).toBe('Bearer server-secret');
      expect(request.headers.get('User-Agent')).toBe('webstractor.com/1.0 (+https://webstractor.com)');
      expect(request.headers.get('X-GitHub-Api-Version')).toBe('2026-03-10');
      expect(request.headers.has('Cookie')).toBe(false);
      return Response.json({ total_count: 0, items: [] });
    });
    const transport = createGitHubApiFetcher(' server-secret ', fetcher)!;

    await transport('https://api.github.com/search/repositories?q=created%3A%3E%3D2026-08-22', {
      headers: { Cookie: 'caller-session=secret', Authorization: 'Bearer caller-value' },
    });
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it('rejects other paths, hosts, and methods before network access', async () => {
    const fetcher = vi.fn<typeof fetch>();
    const transport = createGitHubApiFetcher('server-secret', fetcher)!;

    await expect(transport('https://example.com/search/repositories')).rejects.toThrow(TypeError);
    await expect(transport('https://api.github.com/user')).rejects.toThrow(TypeError);
    await expect(transport('https://api.github.com/search/code?q=secret')).rejects.toThrow(TypeError);
    await expect(transport('https://api.github.com/search/repositories', { method: 'POST' })).rejects.toThrow(TypeError);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('permits the fixed global advisory collection path', async () => {
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const request = input instanceof Request ? input : new Request(input);
      expect(new URL(request.url).pathname).toBe('/advisories');
      expect(request.headers.get('Authorization')).toBe('Bearer server-secret');
      return Response.json([]);
    });
    const transport = createGitHubApiFetcher('server-secret', fetcher)!;
    await transport('https://api.github.com/advisories?per_page=1');
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it('stays disabled when no token is configured', () => {
    expect(createGitHubApiFetcher('')).toBeUndefined();
  });
});
