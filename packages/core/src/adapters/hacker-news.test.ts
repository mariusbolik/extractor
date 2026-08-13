import { describe, expect, it, vi } from 'vitest';
import { extractUrl } from '../extract';
import { toPublicExtractionResult } from '../types';

function rss(items: string, title = 'Hacker News: Front Page'): string {
  return `<?xml version="1.0"?><rss version="2.0" xmlns:dc="http://purl.org/dc/elements/1.1/"><channel>
    <title>${title}</title><description>Hacker News RSS</description>
    <lastBuildDate>Thu, 13 Aug 2026 09:43:16 +0000</lastBuildDate>${items}
  </channel></rss>`;
}

function rssItem(id = '49281916'): string {
  return `<item>
    <title><![CDATA[ChatGPT Desktop for Linux]]></title>
    <description><![CDATA[
      <p>Article URL: <a href="https://openai.com/codex/">https://openai.com/codex/</a></p>
      <p>Comments URL: <a href="https://news.ycombinator.com/item?id=${id}">discussion</a></p>
      <p>Points: 119</p><p># Comments: 55</p>
    ]]></description>
    <pubDate>Thu, 13 Aug 2026 04:53:41 +0000</pubDate>
    <link>https://openai.com/codex/</link><dc:creator>allanrbo</dc:creator>
    <comments>https://news.ycombinator.com/item?id=${id}</comments>
    <guid isPermaLink="false">https://news.ycombinator.com/item?id=${id}</guid>
  </item>`;
}

function algoliaHit(id = '49274107') {
  return {
    objectID: id,
    title: 'Microsoft Defender zero-day grants SYSTEM privileges',
    url: 'https://www.bleepingcomputer.com/news/security/example/',
    author: 'Brajeshwar',
    points: 14,
    num_comments: 3,
    created_at: '2026-08-12T15:36:25Z',
    story_text: null,
    _tags: ['story'],
  };
}

describe('Hacker News adapter', () => {
  it('uses a public RSS listing and retains discussion and submitted-page URLs', async () => {
    const renderPageHtml = vi.fn();
    const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(input.toString()).toBe('https://hnrss.org/frontpage?count=30');
      const headers = new Headers(init?.headers);
      expect(headers.get('Accept')).toMatch(/rss\+xml/);
      expect(headers.has('Authorization')).toBe(false);
      expect(headers.has('Cookie')).toBe(false);
      return new Response(rss(rssItem()), { headers: { 'Content-Type': 'application/xml' } });
    }) as unknown as typeof fetch;

    const result = await extractUrl('https://news.ycombinator.com/news', { fetcher, renderPageHtml });
    const publicResult = toPublicExtractionResult(result);

    expect(result).toMatchObject({
      type: 'feed',
      source: 'hacker-news',
      method: 'hacker-news-rss',
      attributes: { feedType: 'front_page', resultCount: 1 },
    });
    expect(result.items).toHaveLength(1);
    expect(result.items?.[0]).toMatchObject({
      type: 'post',
      source: 'hacker-news',
      id: '49281916',
      url: 'https://news.ycombinator.com/item?id=49281916',
      author: 'allanrbo',
      publishedAt: '2026-08-13T04:53:41.000Z',
      attributes: {
        handle: 'allanrbo',
        score: 119,
        commentCount: 55,
        outboundUrl: 'https://openai.com/codex/',
      },
    });
    expect(publicResult).toMatchObject({ schemaVersion: 1, type: 'feed', source: 'hacker-news' });
    expect(publicResult).not.toHaveProperty('method');
    expect(renderPageHtml).not.toHaveBeenCalled();
  });

  it('maps an HN Search page to a bounded Algolia-backed story feed', async () => {
    const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(input.toString());
      expect(url.origin + url.pathname).toBe('https://hn.algolia.com/api/v1/search_by_date');
      expect(url.searchParams.get('query')).toBe('microsoft');
      expect(url.searchParams.get('tags')).toBe('story');
      expect(url.searchParams.get('hitsPerPage')).toBe('30');
      expect(url.searchParams.get('page')).toBe('1');
      expect(url.searchParams.get('numericFilters')).toBe('created_at_i>1786004061.813');
      const headers = new Headers(init?.headers);
      expect(headers.has('Authorization')).toBe(false);
      expect(headers.has('Cookie')).toBe(false);
      return Response.json({ hits: [algoliaHit()], page: 1, hitsPerPage: 30 });
    }) as unknown as typeof fetch;

    const result = await extractUrl('https://hn.algolia.com/?query=microsoft&sort=byDate&type=story&page=1&dateStart=1786004061.813', { fetcher });

    expect(result).toMatchObject({
      type: 'feed',
      source: 'hacker-news',
      method: 'hacker-news-algolia',
      attributes: { feedType: 'story_search_newest', query: 'microsoft', resultCount: 1 },
    });
    expect(result.items?.[0]).toMatchObject({
      type: 'post',
      id: '49274107',
      attributes: { score: 14, commentCount: 3, outboundUrl: 'https://www.bleepingcomputer.com/news/security/example/' },
    });
  });

  it('falls back from a failed compatible listing feed to public HN Search data', async () => {
    const fetcherMock = vi.fn(async (input: RequestInfo | URL) => input.toString().startsWith('https://hnrss.org/')
      ? new Response('Unavailable', { status: 503 })
      : Response.json({ hits: [algoliaHit()] }));
    const fetcher = fetcherMock as unknown as typeof fetch;

    const result = await extractUrl('https://news.ycombinator.com/newest', { fetcher });

    expect(fetcherMock).toHaveBeenCalledTimes(2);
    expect(fetcherMock.mock.calls[1]?.[0].toString()).toContain('/api/v1/search_by_date');
    expect(result).toMatchObject({ method: 'hacker-news-algolia', attributes: { feedType: 'newest' } });
  });

  it('extracts one exact story while discarding comment bodies', async () => {
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      expect(input.toString()).toBe('https://hn.algolia.com/api/v1/items/17221527');
      return Response.json({
        id: 17221527,
        title: 'Microsoft agreed to acquire GitHub',
        url: 'https://example.com/github-acquisition',
        author: 'miguelrochefort',
        points: 2873,
        created_at: '2018-06-03T20:14:26.000Z',
        text: null,
        children: [{ id: 1, text: 'private fixture comment', children: [{ id: 2, text: 'nested fixture comment', children: [] }] }],
      });
    }) as unknown as typeof fetch;

    const result = await extractUrl('https://news.ycombinator.com/item?id=17221527', { fetcher });

    expect(result).toMatchObject({
      type: 'post',
      source: 'hacker-news',
      method: 'hacker-news-algolia',
      id: '17221527',
      attributes: { score: 2873, commentCount: 2, outboundUrl: 'https://example.com/github-acquisition' },
    });
    expect(result).not.toHaveProperty('items');
    expect(result.content).not.toMatch(/fixture comment/i);
  });

  it('returns an exact profile and optionally attaches recent public submissions', async () => {
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      const url = input.toString();
      if (url === 'https://hn.algolia.com/api/v1/users/pg') {
        return Response.json({ username: 'pg', about: '<p>Bug fixer.</p>', karma: 157316 });
      }
      expect(url).toBe('https://hnrss.org/submitted?count=20&id=pg');
      return new Response(rss(rssItem('49280061'), 'Hacker News: Stories submitted by pg'), {
        headers: { 'Content-Type': 'application/xml' },
      });
    }) as unknown as typeof fetch;

    const result = await extractUrl('https://news.ycombinator.com/user?id=pg', { fetcher });

    expect(result).toMatchObject({
      type: 'profile',
      source: 'hacker-news',
      method: 'hacker-news-algolia',
      id: 'pg',
      attributes: { handle: 'pg', biography: 'Bug fixer.', karma: 157316 },
    });
    expect(result.items).toHaveLength(1);
    expect(result.items?.[0]?.type).toBe('post');
  });

  it('rejects comment searches before making an upstream request', async () => {
    const fetcher = vi.fn<typeof fetch>();

    await expect(extractUrl('https://hn.algolia.com/?query=microsoft&type=comment', { fetcher }))
      .rejects.toMatchObject({ code: 'invalid_url', status: 400 });
    expect(fetcher).not.toHaveBeenCalled();
  });
});
