import { describe, expect, it, vi } from 'vitest';
import { ExtractionResponseSchema } from './schema';
import { toPublicExtractionResult } from './types';
import { searchXPosts } from './x-search';

const searchFixture = {
  code: 200,
  results: [{
    type: 'status',
    id: '2084648084131242402',
    url: 'https://twitter.com/Cloudflare/status/2084648084131242402',
    text: 'Cloudflare Workers shipped a useful update. #Cloudflare',
    created_at: 'Wed Aug 12 18:00:00 +0000 2026',
    likes: 42,
    replies: 3,
    reposts: 7,
    quotes: 1,
    views: 1200,
    possibly_sensitive: false,
    author: {
      type: 'profile',
      id: '324867713',
      name: 'Cloudflare',
      screen_name: 'Cloudflare',
      avatar_url: 'https://pbs.twimg.com/profile_images/example.jpg',
      verification: { verified: true, type: 'organization' },
    },
    media: {
      photos: [{
        id: '1',
        type: 'photo',
        url: 'https://pbs.twimg.com/media/example.jpg',
        width: 1200,
        height: 630,
        altText: 'Cloudflare product screenshot',
      }],
      videos: [],
    },
  }],
  cursor: { top: null, bottom: 'next' },
};

describe('X post search', () => {
  it('returns a bounded schema-v1 feed of semantic public posts', async () => {
    const fetcher = vi.fn<typeof fetch>(async (input, init) => {
      const url = new URL(String(input));
      expect(url.origin + url.pathname).toBe('https://api.fxtwitter.com/2/search');
      expect(url.searchParams.get('q')).toBe('cloudflare workers');
      expect(url.searchParams.get('feed')).toBe('media');
      expect(url.searchParams.get('count')).toBe('5');
      expect(init?.method).toBe('GET');
      expect(new Headers(init?.headers).has('Authorization')).toBe(false);
      expect(new Headers(init?.headers).has('Cookie')).toBe(false);
      return Response.json(searchFixture);
    });

    const result = toPublicExtractionResult(await searchXPosts(' cloudflare   workers ', {
      fetcher,
      feed: 'media',
      limit: 5,
      resultUrl: 'https://api.webstractor.com/v1/x/search?q=cloudflare+workers&feed=media&limit=5',
    }));

    expect(ExtractionResponseSchema.parse(result)).toEqual(result);
    expect(result).toMatchObject({
      schemaVersion: 1,
      type: 'feed',
      source: 'x',
      attributes: {
        feedType: 'x-search',
        query: 'cloudflare workers',
        xSearchFeed: 'media',
        resultCount: 1,
      },
    });
    expect(result.items?.[0]).toMatchObject({
      type: 'post',
      source: 'x',
      id: '2084648084131242402',
      url: 'https://x.com/Cloudflare/status/2084648084131242402',
      author: 'Cloudflare (@Cloudflare)',
      publishedAt: '2026-08-12T18:00:00.000Z',
      attributes: {
        handle: '@Cloudflare',
        verified: true,
        mediaType: 'image',
        hashtags: ['Cloudflare'],
        likeCount: 42,
        viewCount: 1200,
      },
    });
    expect(result.items?.[0]?.media[0]).toMatchObject({
      type: 'image',
      url: 'https://pbs.twimg.com/media/example.jpg',
      width: 1200,
      height: 630,
    });
    expect(result).not.toHaveProperty('method');
    expect(JSON.stringify(result)).not.toMatch(/fxtwitter|searchtimeline/i);
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it('rescues an unavailable representation through one bounded public-web search', async () => {
    const braveFixture = `<!doctype html><html><body>
      <div class="snippet" data-type="web">
        <a href="https://x.com/Cloudflare/status/2084648084131242402"><div class="title">Cloudflare Workers update</div></a>
        <div class="generic-snippet">Cloudflare Workers shipped a useful update.</div>
      </div>
    </body></html>`;
    const emptyRss = '<?xml version="1.0"?><rss><channel></channel></rss>';
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const url = new URL(String(input));
      if (url.hostname === 'api.fxtwitter.com') return Response.json({ code: 404, results: [] });
      if (url.hostname === 'www.bing.com') return new Response(emptyRss, { headers: { 'Content-Type': 'application/rss+xml' } });
      if (url.hostname === 'safe.search.brave.com') return new Response(braveFixture, { headers: { 'Content-Type': 'text/html' } });
      throw new Error(`Unexpected fallback URL: ${url}`);
    });

    const result = toPublicExtractionResult(await searchXPosts('cloudflare workers', { fetcher }));

    expect(ExtractionResponseSchema.parse(result)).toEqual(result);
    expect(result.items).toHaveLength(1);
    expect(result.items?.[0]).toMatchObject({
      type: 'post',
      source: 'x',
      url: 'https://x.com/Cloudflare/status/2084648084131242402',
      attributes: { handle: '@Cloudflare' },
    });
    expect(result).not.toHaveProperty('method');
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it('rejects invalid controls before making a request', async () => {
    const fetcher = vi.fn<typeof fetch>();
    await expect(searchXPosts('', { fetcher })).rejects.toMatchObject({ code: 'invalid_request' });
    await expect(searchXPosts('cloudflare', { fetcher, limit: 21 })).rejects.toMatchObject({ code: 'invalid_request' });
    expect(fetcher).not.toHaveBeenCalled();
  });
});
