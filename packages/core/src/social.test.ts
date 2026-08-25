import { describe, expect, it, vi } from 'vitest';
import { ExtractionResponseSchema } from './schema';
import { discoverSocialTrendLane, normalizeTrendMode, normalizeTrendWindow, searchSocial, socialTrends } from './social';
import { toPublicExtractionResult } from './types';

const redditFeed = `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom">
  <title>Reddit search</title><updated>2026-08-20T12:00:00Z</updated>
  <entry><title>OpenAI on Reddit</title><updated>2026-08-20T11:00:00Z</updated><author><name>u/example</name></author><link rel="alternate" href="https://www.reddit.com/r/example/comments/abc123/openai/"/><content type="html">A public discussion.</content></entry>
</feed>`;

const hnSearch = {
  hits: [{
    objectID: '12345', title: 'OpenAI release discussion', url: 'https://example.com/openai', author: 'pg', points: 12, num_comments: 3,
    created_at: '2026-08-20T10:00:00Z', story_text: null,
  }],
};

const hnRss = `<?xml version="1.0"?><rss version="2.0" xmlns:dc="http://purl.org/dc/elements/1.1/"><channel>
  <title>Hacker News: Front Page</title><description>Public stories</description><lastBuildDate>Thu, 20 Aug 2026 12:00:00 +0000</lastBuildDate>
  <item><title><![CDATA[Current HN signal]]></title><description><![CDATA[<p>Article URL: <a href="https://example.com/story">story</a></p><p>Comments URL: <a href="https://news.ycombinator.com/item?id=987">discussion</a></p><p>Points: 42</p><p># Comments: 8</p>]]></description><pubDate>Thu, 20 Aug 2026 10:00:00 +0000</pubDate><link>https://example.com/story</link><dc:creator>alice</dc:creator><comments>https://news.ycombinator.com/item?id=987</comments><guid>https://news.ycombinator.com/item?id=987</guid></item>
</channel></rss>`;

const youtubeSearch = {
  contents: {
    twoColumnSearchResultsRenderer: {
      primaryContents: {
        sectionListRenderer: {
          contents: [{ itemSectionRenderer: { contents: [{ videoRenderer: {
            videoId: 'video000001', title: { simpleText: 'OpenAI explained' }, ownerText: { simpleText: 'Example creator' },
          } }] } }],
        },
      },
    },
  },
};

const googleNewsFeed = `<?xml version="1.0"?><rss><channel>
  <title>Google News - OpenAI</title><description>Current coverage</description>
  <item><title>OpenAI public policy update</title><link>https://news.google.com/rss/articles/example</link><guid>example</guid><pubDate>Wed, 20 Aug 2026 10:00:00 GMT</pubDate><description>&lt;p&gt;Current coverage.&lt;/p&gt;<source url="https://publisher.example/">Example Publisher</source></item>
</channel></rss>`;

const quoraFeed = `<?xml version="1.0"?><rss version="2.0" xmlns:dc="http://purl.org/dc/elements/1.1/"><channel>
  <title>OpenAI on Quora</title><description>Public topic answers</description>
  <item><title>How does OpenAI train useful models?</title><link>https://www.quora.com/How-does-OpenAI-train-useful-models</link><guid>answer-789</guid><dc:creator>Quora Example</dc:creator><pubDate>Thu, 20 Aug 2026 09:00:00 GMT</pubDate><description>&lt;p&gt;A public answer about OpenAI.&lt;/p&gt;</description></item>
</channel></rss>`;

const devArticles = [{
  id: 77,
  title: 'OpenAI systems in production',
  description: 'A practical public engineering discussion.',
  url: 'https://dev.to/example/openai-systems-77',
  published_at: '2026-08-20T08:00:00Z',
  tag_list: ['ai', 'engineering'],
  public_reactions_count: 14,
  comments_count: 3,
  user: { name: 'Example Developer', username: 'example' },
}];

const stackQuestions = {
  items: [{
    question_id: 123,
    title: 'How should I stream OpenAI responses?',
    link: 'https://stackoverflow.com/questions/123/how-should-i-stream-openai-responses',
    creation_date: 1787212800,
    score: 9,
    answer_count: 2,
    is_answered: true,
    view_count: 400,
    tags: ['javascript', 'openai-api'],
    owner: { display_name: 'Example User', link: 'https://stackoverflow.com/users/1/example-user' },
  }],
  quota_remaining: 299,
};

const platformFallbackFeed = `<?xml version="1.0"?><rss><channel>
  <title>Public results</title><item><title>OpenAI discussion on Reddit</title><link>https://www.reddit.com/r/example/comments/abc123/openai/</link><description>Public OpenAI discussion.</description></item>
</channel></rss>`;

const quoraFallbackFeed = `<?xml version="1.0"?><rss><channel>
  <title>Public results</title><item><title>OpenAI discussion on Quora</title><link>https://www.quora.com/How-will-OpenAI-change-software</link><description>Indexed public OpenAI discussion.</description></item>
</channel></rss>`;

function fetcherForSocial(): typeof fetch {
  return vi.fn<typeof fetch>(async (input) => {
    const url = new URL(String(input));
    if (url.hostname === 'api.fxtwitter.com') {
      return Response.json({
        code: 200,
        results: [{
          type: 'status', id: '1970000000000000001', text: 'OpenAI public discussion on X.', created_at: '2026-08-20T10:45:00Z',
          author: { screen_name: 'openai', name: 'OpenAI' }, likes: 7, replies: 2, reposts: 1, quotes: 0,
        }],
      });
    }
    if (url.hostname === 'public.api.bsky.app') {
      return Response.json({
        posts: [{
          uri: 'at://did:plc:example/app.bsky.feed.post/3abc',
          author: { handle: 'alice.bsky.social', displayName: 'Alice' },
          record: { text: 'OpenAI public discussion', createdAt: '2026-08-20T10:30:00Z', langs: ['en'] },
          likeCount: 5, replyCount: 2, repostCount: 1, quoteCount: 0,
        }],
      });
    }
    if (url.hostname === 'www.reddit.com') return new Response(redditFeed, { headers: { 'Content-Type': 'application/atom+xml' } });
    if (url.hostname === 'www.quora.com') return new Response(quoraFeed, { headers: { 'Content-Type': 'application/rss+xml' } });
    if (url.hostname === 'news.google.com') return new Response(googleNewsFeed, { headers: { 'Content-Type': 'application/rss+xml' } });
    if (url.hostname === 'hn.algolia.com') return Response.json(hnSearch);
    if (url.hostname === 'www.youtube.com') return Response.json(youtubeSearch);
    if (url.hostname === 'dev.to') return Response.json(devArticles);
    if (url.hostname === 'api.stackexchange.com') return Response.json(stackQuestions);
    throw new Error(`Unexpected URL ${url}`);
  }) as unknown as typeof fetch;
}

function getXApiFetcherForSocial(): typeof fetch {
  return vi.fn<typeof fetch>(async (input) => {
    const url = new URL(String(input));
    if (url.pathname !== '/twitter/tweet/advanced_search') throw new Error(`Unexpected GetXAPI URL ${url}`);
    return Response.json({
      query: url.searchParams.get('q'),
      tweets: [{
        type: 'tweet', id: '1970000000000000001', text: 'OpenAI public discussion on X.',
        createdAt: '2026-08-20T10:45:00Z', likeCount: 7, replyCount: 2, retweetCount: 1, quoteCount: 0,
        author: { type: 'user', userName: 'openai', name: 'OpenAI' },
      }],
    });
  }) as unknown as typeof fetch;
}

describe('social discovery', () => {
  it('normalizes the global discovery defaults and rejects unsupported values', () => {
    expect(normalizeTrendMode(undefined)).toBe('rising');
    expect(normalizeTrendMode(' POPULAR ')).toBe('popular');
    expect(normalizeTrendMode(undefined, 'now')).toBe('latest');
    expect(normalizeTrendWindow(undefined)).toBe('24h');
    expect(normalizeTrendWindow(' 7D ')).toBe('7d');
    expect(() => normalizeTrendMode('viral')).toThrow(/rising, popular, latest/);
    expect(() => normalizeTrendWindow('30d')).toThrow(/1h, 24h, 7d/);
  });

  it('returns a source-grouped schema-v1 feed without internal methods', async () => {
    const fetcher = fetcherForSocial();
    const getXApiFetcher = getXApiFetcherForSocial();
    const result = toPublicExtractionResult(await searchSocial(' OpenAI ', {
      fetcher,
      getXApiFetcher,
      limit: 2,
      mode: 'popular',
      window: '7d',
      now: new Date('2026-08-23T12:00:00Z'),
      resultUrl: 'https://api.webstractor.com/v1/social/search?q=OpenAI&limit=2',
    }));

    expect(ExtractionResponseSchema.parse(result)).toEqual(result);
    expect(result).toMatchObject({
      schemaVersion: 1,
      source: 'social-search',
      type: 'feed',
      attributes: { feedType: 'social-search', query: 'OpenAI', trendMode: 'popular', trendWindow: '7d', resultCount: 9 },
    });
    expect(result.items?.map((item) => item.source)).toEqual(['x', 'bluesky', 'reddit', 'quora', 'google-news', 'hacker-news', 'youtube', 'dev', 'stack-overflow']);
    expect(result.items?.[0]).toMatchObject({ type: 'post', source: 'x', url: 'https://x.com/openai/status/1970000000000000001' });
    expect(result).not.toHaveProperty('method');
    expect(getXApiFetcher).toHaveBeenCalledWith(
      expect.objectContaining({ hostname: 'api.getxapi.com', pathname: '/twitter/tweet/advanced_search' }),
      expect.any(Object),
    );
    expect(fetcher).not.toHaveBeenCalledWith(
      expect.objectContaining({ hostname: 'api.fxtwitter.com', pathname: '/2/search' }),
      expect.anything(),
    );
  });

  it('keeps usable social results when another platform is unavailable', async () => {
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const url = new URL(String(input));
      if (url.hostname === 'public.api.bsky.app') return new Response('Blocked', { status: 403 });
      if (url.hostname === 'www.reddit.com') return new Response(redditFeed, { headers: { 'Content-Type': 'application/atom+xml' } });
      if (url.hostname === 'news.google.com') return new Response(googleNewsFeed, { headers: { 'Content-Type': 'application/rss+xml' } });
      if (url.hostname === 'hn.algolia.com') return Response.json(hnSearch);
      if (url.hostname === 'www.youtube.com') return Response.json(youtubeSearch);
      throw new Error(`Unexpected URL ${url}`);
    });

    const result = await searchSocial('OpenAI', { fetcher, limit: 1, mode: 'popular', window: '7d', now: new Date('2026-08-23T12:00:00Z') });
    expect(result.items?.map((item) => item.source)).toEqual(['reddit', 'google-news', 'hacker-news', 'youtube']);
  });

  it('uses bounded public discovery when Reddit temporarily rejects its topic feed', async () => {
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const url = new URL(String(input));
      if (url.hostname === 'api.fxtwitter.com' || url.hostname === 'api.fxbsky.app') return Response.json({ code: 404, results: [] });
      if (url.hostname === 'public.api.bsky.app' || url.hostname === 'www.reddit.com') return new Response('Blocked', { status: 403 });
      if (url.hostname === 'www.bing.com') {
        return new Response(platformFallbackFeed, { headers: { 'Content-Type': 'application/rss+xml' } });
      }
      if (url.hostname === 'news.google.com') return new Response(googleNewsFeed, { headers: { 'Content-Type': 'application/rss+xml' } });
      if (url.hostname === 'hn.algolia.com') return Response.json(hnSearch);
      if (url.hostname === 'www.youtube.com') return Response.json(youtubeSearch);
      throw new Error(`Unexpected URL ${url}`);
    });

    const result = await searchSocial('OpenAI', { fetcher, limit: 1 });
    expect(result.items?.find((item) => item.source === 'reddit')).toMatchObject({
      type: 'post', source: 'reddit', url: 'https://www.reddit.com/r/example/comments/abc123/openai/',
    });
  });

  it('uses site-bounded discovery when Quora does not serve its topic feed', async () => {
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const url = new URL(String(input));
      if (url.hostname === 'api.fxtwitter.com' || url.hostname === 'api.fxbsky.app') return Response.json({ code: 404, results: [] });
      if (url.hostname === 'public.api.bsky.app' || url.hostname === 'www.reddit.com') return new Response('Blocked', { status: 403 });
      if (url.hostname === 'www.quora.com') return new Response('Blocked', { status: 403, headers: { 'Content-Type': 'text/html' } });
      if (url.hostname === 'www.bing.com') return new Response(quoraFallbackFeed, { headers: { 'Content-Type': 'application/rss+xml' } });
      if (url.hostname === 'news.google.com') return new Response(googleNewsFeed, { headers: { 'Content-Type': 'application/rss+xml' } });
      if (url.hostname === 'hn.algolia.com') return Response.json(hnSearch);
      if (url.hostname === 'www.youtube.com') return Response.json(youtubeSearch);
      throw new Error(`Unexpected URL ${url}`);
    });

    const result = toPublicExtractionResult(await searchSocial('OpenAI', { fetcher, limit: 1 }));
    expect(ExtractionResponseSchema.parse(result)).toEqual(result);
    expect(result.items?.find((item) => item.source === 'quora')).toMatchObject({
      type: 'document', source: 'quora', url: 'https://www.quora.com/How-will-OpenAI-change-software',
    });
    const quoraCalls = fetcher.mock.calls
      .map(([input]) => new URL(String(input)))
      .filter((url) => url.hostname === 'www.quora.com');
    expect(quoraCalls).toHaveLength(1);
    expect(quoraCalls[0]?.pathname).toBe('/topic/OpenAI/Rss');
  });

  it('does not substitute profiles when topic post indexes are empty', async () => {
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const url = new URL(String(input));
      if (url.hostname === 'api.fxtwitter.com') {
        if (url.pathname === '/2/search') return Response.json({ code: 404, results: [] });
        throw new Error(`Unexpected X profile lookup ${url}`);
      }
      if (url.hostname === 'api.fxbsky.app') return Response.json({ code: 404, results: [] });
      if (url.hostname === 'public.api.bsky.app') {
        if (url.pathname.endsWith('searchPosts')) return new Response('Blocked', { status: 403 });
        throw new Error(`Unexpected Bluesky profile lookup ${url}`);
      }
      if (url.hostname === 'www.reddit.com') return new Response(redditFeed, { headers: { 'Content-Type': 'application/atom+xml' } });
      if (url.hostname === 'news.google.com') return new Response(googleNewsFeed, { headers: { 'Content-Type': 'application/rss+xml' } });
      if (url.hostname === 'hn.algolia.com') return Response.json(hnSearch);
      if (url.hostname === 'www.youtube.com') return Response.json(youtubeSearch);
      throw new Error(`Unexpected URL ${url}`);
    });

    const result = toPublicExtractionResult(await searchSocial('robotics', { fetcher, limit: 1 }));
    expect(ExtractionResponseSchema.parse(result)).toEqual(result);
    expect(result.items?.filter((item) => item.source === 'x' || item.source === 'bluesky')).toEqual([]);
    expect(result.items?.some((item) => item.type === 'profile')).toBe(false);
  });

  it('normalizes live topics and top public items without manufacturing unavailable sources', async () => {
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const url = new URL(String(input));
      if (url.hostname === 'api.fxtwitter.com') return Response.json({ code: 200, trends: [{ name: 'OpenAI', context: 'Technology · Trending' }] });
      if (url.hostname === 'public.api.bsky.app') return Response.json({ topics: [{ topic: 'OpenAI research', description: 'People are discussing a new paper.', link: '/profile/did:plc:example/feed/topic' }] });
      if (url.hostname === 'www.reddit.com') return new Response(redditFeed, { headers: { 'Content-Type': 'application/atom+xml' } });
      if (url.hostname === 'hnrss.org') return new Response(hnRss, { headers: { 'Content-Type': 'application/xml' } });
      throw new Error(`Unexpected URL ${url}`);
    });

    const result = toPublicExtractionResult(await socialTrends({ fetcher, limit: 1, mode: 'popular', window: '7d', now: new Date('2026-08-20T12:00:00Z') }));
    expect(ExtractionResponseSchema.parse(result)).toEqual(result);
    expect(result).toMatchObject({ schemaVersion: 1, source: 'social-trends', type: 'feed', attributes: { feedType: 'social-trends', resultCount: 4 } });
    expect(result.items?.map((item) => item.source)).toEqual(['x', 'bluesky', 'reddit', 'hacker-news']);
    expect(result.items?.[0]).toMatchObject({ title: 'OpenAI', url: 'https://x.com/search?q=OpenAI&src=typed_query', attributes: { description: 'Technology · Trending' } });
    expect(result).not.toHaveProperty('method');
  });

  it('uses source-native newest ordering for Latest topic discovery', async () => {
    const fetcher = fetcherForSocial();
    const getXApiFetcher = getXApiFetcherForSocial();
    const result = await searchSocial('Cloudflare', { fetcher, getXApiFetcher, limit: 1, mode: 'latest', window: '24h', now: new Date('2026-08-23T12:00:00Z') });
    expect(result.attributes).toMatchObject({ trendMode: 'latest', trendWindow: '24h' });
    const xUrl = new URL(String(vi.mocked(getXApiFetcher).mock.calls[0]?.[0]));
    expect(xUrl.searchParams.get('product')).toBe('Latest');
    const urls = vi.mocked(fetcher).mock.calls.map(([input]) => new URL(String(input)));
    expect(urls.find((url) => url.pathname.endsWith('app.bsky.feed.searchPosts'))?.searchParams.get('sort')).toBe('latest');
    expect(urls.find((url) => url.hostname === 'www.reddit.com')?.searchParams.get('sort')).toBe('new');
    expect(urls.some((url) => url.hostname === 'hn.algolia.com' && url.pathname === '/api/v1/search_by_date')).toBe(true);
    expect(urls.find((url) => url.hostname === 'api.stackexchange.com')?.searchParams.get('sort')).toBe('creation');
  });

  it('falls back to public X topics without making a second credentialed request', async () => {
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const url = new URL(String(input));
      if (url.hostname === 'api.fxtwitter.com') {
        return Response.json({ code: 200, trends: [{ name: '#Cloudflare', search_url: 'https://x.com/search?q=%23Cloudflare', tweet_volume: 1200 }] });
      }
      throw new Error(`Unavailable ${url}`);
    });
    const getXApiFetcher = vi.fn<typeof fetch>(async (input) => {
      const url = new URL(String(input));
      expect(url.pathname).toBe('/twitter/tweet/advanced_search');
      return Response.json({ tweets: [] });
    });

    const result = await socialTrends({ fetcher, getXApiFetcher, limit: 1 });
    expect(result.items).toMatchObject([{
      type: 'document', source: 'x', title: '#Cloudflare',
    }]);
    expect(result.items?.[0]?.content).toContain('1200 public posts');
    expect(getXApiFetcher).toHaveBeenCalledOnce();
  });

  it('returns view-ranked English X posts with strong engagement from the rolling 24-hour window', async () => {
    const fetcher = vi.fn<typeof fetch>(async () => { throw new Error('Other social sources unavailable'); });
    const getXApiFetcher = vi.fn<typeof fetch>(async (input) => {
      const url = new URL(String(input));
      expect(url.pathname).toBe('/twitter/tweet/advanced_search');
      expect(url.searchParams.get('q')).toBe('lang:en min_faves:10000 within_time:24h -filter:replies');
      expect(url.searchParams.get('q')).not.toContain('from:');
      expect(url.searchParams.get('product')).toBe('Top');
      return Response.json({ tweets: [
        { id: '2', text: 'Second by views', createdAt: '2026-08-23T10:00:00Z', lang: 'en', viewCount: 400, likeCount: 20_000, author: { userName: 'second', name: 'Second' } },
        { id: '1', text: 'First by views', createdAt: '2026-08-23T09:00:00Z', lang: 'en-US', viewCount: 900, likeCount: 10_000, author: { userName: 'first', name: 'First' } },
        { id: '3', text: 'Outside the window', createdAt: '2026-08-21T09:00:00Z', lang: 'en', viewCount: 5_000, likeCount: 100_000, author: { userName: 'old', name: 'Old' } },
        { id: '4', text: 'Not English', createdAt: '2026-08-23T08:00:00Z', lang: 'ja', viewCount: 6_000, likeCount: 100_000, author: { userName: 'japanese', name: 'Japanese' } },
        { id: '5', text: 'Below engagement floor', createdAt: '2026-08-23T07:00:00Z', lang: 'en', viewCount: 7_000, likeCount: 9_999, author: { userName: 'quiet', name: 'Quiet' } },
      ] });
    });

    const result = await socialTrends({
      fetcher,
      getXApiFetcher,
      limit: 2,
      mode: 'popular',
      now: new Date('2026-08-23T12:00:00Z'),
    });

    expect(result.items).toMatchObject([
      { type: 'post', source: 'x', title: 'First by views', attributes: { language: 'en-US', viewCount: 900, likeCount: 10_000 } },
      { type: 'post', source: 'x', title: 'Second by views', attributes: { language: 'en', viewCount: 400, likeCount: 20_000 } },
    ]);
    expect(getXApiFetcher).toHaveBeenCalledOnce();
    expect(fetcher.mock.calls.some(([input]) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      return url.hostname === 'api.fxtwitter.com';
    })).toBe(false);
  });

  it.each([
    ['views', 'Most viewed'],
    ['likes', 'Most liked'],
    ['replies', 'Most replied'],
    ['reposts', 'Most reposted'],
  ] as const)('ranks the bounded X candidate page by %s', async (xSort, expectedTitle) => {
    const fetcher = vi.fn<typeof fetch>(async () => { throw new Error('Other social sources unavailable'); });
    const getXApiFetcher = vi.fn<typeof fetch>(async () => Response.json({ tweets: [
      { id: 'views', text: 'Most viewed', createdAt: '2026-08-23T11:00:00Z', lang: 'en', viewCount: 900, likeCount: 10_000, replyCount: 1, retweetCount: 1, author: { userName: 'views' } },
      { id: 'likes', text: 'Most liked', createdAt: '2026-08-23T10:00:00Z', lang: 'en', viewCount: 800, likeCount: 40_000, replyCount: 2, retweetCount: 2, author: { userName: 'likes' } },
      { id: 'replies', text: 'Most replied', createdAt: '2026-08-23T09:00:00Z', lang: 'en', viewCount: 700, likeCount: 20_000, replyCount: 30, retweetCount: 3, author: { userName: 'replies' } },
      { id: 'reposts', text: 'Most reposted', createdAt: '2026-08-23T08:00:00Z', lang: 'en', viewCount: 600, likeCount: 15_000, replyCount: 4, retweetCount: 40, author: { userName: 'reposts' } },
    ] }));

    const result = await socialTrends({
      fetcher,
      getXApiFetcher,
      limit: 1,
      xSort,
      mode: 'popular',
      now: new Date('2026-08-23T12:00:00Z'),
    });

    expect(result.items?.[0]?.title).toBe(expectedTitle);
    expect(result.attributes.xSignalSort).toBe(xSort);
    expect(getXApiFetcher).toHaveBeenCalledOnce();
  });

  it('does not require view metadata when another X metric is selected', async () => {
    const fetcher = vi.fn<typeof fetch>(async () => { throw new Error('Other social sources unavailable'); });
    const getXApiFetcher = vi.fn<typeof fetch>(async () => Response.json({ tweets: [
      { id: 'likes', text: 'Likes without views', createdAt: '2026-08-23T11:00:00Z', lang: 'en', likeCount: 40_000, author: { userName: 'likes' } },
    ] }));

    const result = await socialTrends({
      fetcher,
      getXApiFetcher,
      limit: 1,
      xSort: 'likes',
      mode: 'popular',
      now: new Date('2026-08-23T12:00:00Z'),
    });

    expect(result.items?.[0]).toMatchObject({ title: 'Likes without views', attributes: { likeCount: 40_000 } });
  });

  it('rejects an unsupported X ranking before discovery begins', async () => {
    const fetcher = vi.fn<typeof fetch>();
    await expect(socialTrends({ fetcher, xSort: 'bookmarks' as never })).rejects.toMatchObject({
      code: 'invalid_request',
      status: 400,
    });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('includes GitHub repository momentum as an independent signal source', async () => {
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const url = new URL(String(input));
      if (url.hostname === 'github.com') {
        return new Response(`<article class="Box-row"><h2><a href="/acme/rocket">acme/rocket</a></h2>
          <p>Fast public tooling.</p><span itemprop="programmingLanguage">TypeScript</span>
          <a href="/acme/rocket/stargazers">1,200</a><a href="/acme/rocket/forks">30</a>
          <span>240 stars today</span></article>`, { headers: { 'Content-Type': 'text/html' } });
      }
      throw new Error(`Unavailable ${url}`);
    });

    const result = toPublicExtractionResult(await socialTrends({ fetcher, limit: 1 }));
    expect(ExtractionResponseSchema.parse(result)).toEqual(result);
    expect(result.items).toMatchObject([{
      type: 'document',
      source: 'github',
      id: 'acme/rocket',
      attributes: { starsInPeriod: 240, trendTimeframe: '1d', trendRank: 1 },
    }]);
    expect(result.content).toContain('## GitHub');
  });

  it('sorts a single Bluesky lane by public post volume from one bounded trend response', async () => {
    const fetcher = vi.fn<typeof fetch>(async () => Response.json({ trends: [
      { topic: 'small', displayName: 'Small topic', link: 'https://bsky.app/search?q=small', startedAt: '2026-08-23T11:00:00Z', postCount: 20, category: 'Technology', status: 'trending' },
      { topic: 'large', displayName: 'Large topic', link: 'https://bsky.app/search?q=large', startedAt: '2026-08-23T10:00:00Z', postCount: 900, category: 'News', status: 'cooling' },
    ] }));
    const result = toPublicExtractionResult(await discoverSocialTrendLane({ source: 'bluesky', sort: 'posts', fetcher, limit: 2 }));
    expect(ExtractionResponseSchema.parse(result)).toEqual(result);
    expect(result.items).toMatchObject([
      { title: 'Large topic', publishedAt: '2026-08-23T10:00:00.000Z', attributes: { postCount: 900, category: 'News', trendStatus: 'cooling' } },
      { title: 'Small topic', attributes: { postCount: 20, category: 'Technology', trendStatus: 'trending' } },
    ]);
    const url = new URL(String(fetcher.mock.calls[0]?.[0]));
    expect(url.pathname).toContain('app.bsky.unspecced.getTrends');
    expect(url.searchParams.get('limit')).toBe('25');
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it.each([
    ['reddit', 'top', 'www.reddit.com', '/r/popular/top/.rss', 't', 'day'],
    ['hacker-news', 'active', 'hnrss.org', '/active', null, null],
  ] as const)('uses one native %s listing for the %s lane', async (source, sort, hostname, pathname, queryKey, queryValue) => {
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const url = new URL(String(input));
      if (url.hostname === 'www.reddit.com') return new Response(redditFeed, { headers: { 'Content-Type': 'application/atom+xml' } });
      if (url.hostname === 'hnrss.org') return new Response(hnRss, { headers: { 'Content-Type': 'application/xml' } });
      throw new Error(`Unexpected URL ${url}`);
    });
    const result = await discoverSocialTrendLane({ source, sort, fetcher, limit: 1 });
    expect(result.items).toHaveLength(1);
    const url = new URL(String(fetcher.mock.calls[0]?.[0]));
    expect(url.hostname).toBe(hostname);
    expect(url.pathname).toBe(pathname);
    if (queryKey) expect(url.searchParams.get(queryKey)).toBe(queryValue);
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it('rescues an empty current DEV ranking with current public articles', async () => {
    const stale = [{
      ...devArticles[0],
      id: 70,
      url: 'https://dev.to/example/stale-70',
      published_at: '2026-08-20T08:00:00Z',
    }];
    const current = [{
      ...devArticles[0],
      id: 71,
      url: 'https://dev.to/example/current-71',
      published_at: '2026-08-23T10:00:00Z',
    }];
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const url = new URL(String(input));
      return Response.json(url.searchParams.get('state') === 'fresh' ? current : stale);
    });

    const result = await discoverSocialTrendLane({
      source: 'dev', fetcher, limit: 5, mode: 'rising', window: '24h', now: new Date('2026-08-23T12:00:00Z'),
    });
    expect(result.items?.map((item) => item.id)).toEqual(['71']);
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(new URL(String(fetcher.mock.calls[1]?.[0])).searchParams.get('state')).toBe('fresh');
  });
});
