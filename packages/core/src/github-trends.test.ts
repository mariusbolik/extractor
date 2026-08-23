import { describe, expect, it, vi } from 'vitest';
import { discoverGitHubTrends, parseGitHubTrendingHtml } from './github-trends';
import { ExtractionResponseSchema } from './schema';
import { toPublicExtractionResult } from './types';

const trendingFixture = `<!doctype html><html><body>
  <article class="Box-row">
    <h2><a href="/acme/rocket"> acme / rocket </a></h2>
    <p class="col-9 color-fg-muted my-1">A fast public repository.</p>
    <span itemprop="programmingLanguage">TypeScript</span>
    <a href="/acme/rocket/stargazers">1.2k</a>
    <a href="/acme/rocket/forks">87</a>
    <span class="d-inline-block float-sm-right">345 stars today</span>
  </article>
  <article class="Box-row">
    <h2><a href="/example/data-kit">example / data-kit</a></h2>
    <p>Data tooling.</p>
    <span itemprop="programmingLanguage">Python</span>
    <a href="/example/data-kit/stargazers">9,876</a>
    <a href="/example/data-kit/forks">1.1k</a>
    <span>2,345 stars this week</span>
  </article>
  <article class="Box-row"><h2><a href="https://example.com/not-github">Unsafe</a></h2></article>
</body></html>`;

describe('GitHub repository trends', () => {
  it('parses ranked repository momentum and compact counters', () => {
    const items = parseGitHubTrendingHtml(trendingFixture, '7d');
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({
      type: 'document',
      source: 'github',
      id: 'acme/rocket',
      url: 'https://github.com/acme/rocket',
      author: 'acme',
      attributes: {
        repositoryOwner: 'acme',
        repositoryName: 'rocket',
        repositoryFullName: 'acme/rocket',
        programmingLanguage: 'TypeScript',
        starCount: 1_200,
        forkCount: 87,
        starsInPeriod: 345,
        trendRank: 1,
        trendTimeframe: '7d',
      },
    });
    expect(items[1]?.attributes).toMatchObject({ starCount: 9_876, forkCount: 1_100, starsInPeriod: 2_345 });
  });

  it('returns a schema-v1 feed and does not call the fallback after a usable public result', async () => {
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const url = new URL(String(input));
      expect(url.toString()).toBe('https://github.com/trending/typescript?since=weekly');
      return new Response(trendingFixture, { headers: { 'Content-Type': 'text/html' } });
    });
    const githubApiFetcher = vi.fn<typeof fetch>();
    const result = await discoverGitHubTrends({
      fetcher,
      githubApiFetcher,
      timeframe: '7d',
      programmingLanguage: ' TypeScript ',
      limit: 2,
      now: new Date('2026-08-23T08:00:00Z'),
      resultUrl: 'https://api.webstractor.com/v1/github/trends?timeframe=7d&programmingLanguage=TypeScript&limit=2',
    });
    const publicResult = toPublicExtractionResult(result);

    expect(ExtractionResponseSchema.parse(publicResult)).toEqual(publicResult);
    expect(result.method).toBe('github-trending-html');
    expect(publicResult).toMatchObject({
      schemaVersion: 1,
      type: 'feed',
      source: 'github',
      attributes: {
        feedType: 'github-trends',
        timeframe: '7d',
        programmingLanguage: 'TypeScript',
        resultCount: 2,
      },
    });
    expect(publicResult).not.toHaveProperty('method');
    expect(githubApiFetcher).not.toHaveBeenCalled();
  });

  it('uses exactly one authenticated repository-search fallback for an empty public ranking', async () => {
    const fetcher = vi.fn<typeof fetch>(async () => new Response('<html><body></body></html>', {
      headers: { 'Content-Type': 'text/html' },
    }));
    const githubApiFetcher = vi.fn<typeof fetch>(async (input) => {
      const url = new URL(String(input));
      expect(url.origin).toBe('https://api.github.com');
      expect(url.pathname).toBe('/search/repositories');
      expect(url.searchParams.get('q')).toContain('created:>=2026-08-22T08:00:00Z');
      expect(url.searchParams.get('q')).toContain('language:"C++"');
      expect(url.searchParams.get('sort')).toBe('stars');
      expect(url.searchParams.get('order')).toBe('desc');
      expect(url.searchParams.get('per_page')).toBe('1');
      return Response.json({
        total_count: 1,
        items: [{
          full_name: 'acme/native-kit',
          name: 'native-kit',
          html_url: 'https://github.com/acme/native-kit',
          description: 'New native tooling.',
          language: 'C++',
          stargazers_count: 42,
          forks_count: 3,
          created_at: '2026-08-22T09:00:00Z',
          owner: { login: 'acme' },
        }],
      });
    });

    const result = await discoverGitHubTrends({
      fetcher,
      githubApiFetcher,
      timeframe: '1d',
      programmingLanguage: 'C++',
      limit: 1,
      now: new Date('2026-08-23T08:00:00Z'),
    });

    expect(result.method).toBe('github-search-json');
    expect(result.items).toMatchObject([{
      source: 'github',
      id: 'acme/native-kit',
      attributes: { starCount: 42, starsInPeriod: 42, forkCount: 3, trendRank: 1 },
    }]);
    expect(githubApiFetcher).toHaveBeenCalledOnce();
  });

  it('returns a valid empty feed when both representations respond without repositories', async () => {
    const fetcher = vi.fn<typeof fetch>(async () => new Response('<html><body></body></html>'));
    const githubApiFetcher = vi.fn<typeof fetch>(async () => Response.json({ total_count: 0, items: [] }));
    const result = toPublicExtractionResult(await discoverGitHubTrends({ fetcher, githubApiFetcher, limit: 3 }));
    expect(ExtractionResponseSchema.parse(result)).toEqual(result);
    expect(result.items).toEqual([]);
    expect(result.attributes.resultCount).toBe(0);
  });

  it('validates timeframe, language, and limit before upstream work', async () => {
    const fetcher = vi.fn<typeof fetch>();
    await expect(discoverGitHubTrends({ fetcher, timeframe: '2d' as '1d' })).rejects.toMatchObject({ code: 'invalid_request', status: 400 });
    await expect(discoverGitHubTrends({ fetcher, programmingLanguage: 'TypeScript/../../admin' })).rejects.toMatchObject({ code: 'invalid_request', status: 400 });
    await expect(discoverGitHubTrends({ fetcher, limit: 26 })).rejects.toMatchObject({ code: 'invalid_request', status: 400 });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('fails safely when both upstream representations fail', async () => {
    const fetcher = vi.fn<typeof fetch>(async () => new Response('Unavailable', { status: 503 }));
    const githubApiFetcher = vi.fn<typeof fetch>(async () => new Response('Unavailable', { status: 503 }));
    await expect(discoverGitHubTrends({ fetcher, githubApiFetcher })).rejects.toMatchObject({
      code: 'upstream_error',
      status: 502,
    });
  });
});
