import { describe, expect, it, vi } from 'vitest';
import { ExtractionResponseSchema } from '../schema';
import { extractUrl } from '../extract';
import { toPublicExtractionResult } from '../types';

const mastodonFeed = `<?xml version="1.0"?><rss version="2.0"><channel>
  <title>Mastodon</title><description>Public posts from @Mastodon@mastodon.social</description><generator>Mastodon v4.7.0</generator>
  <link>https://mastodon.social/@Mastodon</link><image><url>https://files.mastodon.social/avatar.png</url></image>
  <item><guid>https://mastodon.social/@Mastodon/115000000000000001</guid><link>https://mastodon.social/@Mastodon/115000000000000001</link>
  <title>Platform update</title><pubDate>Thu, 20 Aug 2026 10:00:00 GMT</pubDate><description><![CDATA[<p>A public platform update.</p>]]></description><category>fediverse</category></item>
</channel></rss>`;

const discourseFeed = `<?xml version="1.0"?><rss version="2.0" xmlns:discourse="http://www.discourse.org/"><channel>
  <title>Example Community - Latest topics</title><description>Public discussions</description><link>https://community.example.com/latest</link>
  <item><guid>topic-12</guid><link>https://community.example.com/t/public-api-design/12</link><title>Public API design</title>
  <pubDate>Thu, 20 Aug 2026 09:00:00 GMT</pubDate><description><![CDATA[<p>A topic summary, without its replies.</p>]]></description><category>engineering</category></item>
</channel></rss>`;

const substackFeed = `<?xml version="1.0"?><rss version="2.0" xmlns:dc="http://purl.org/dc/elements/1.1/"><channel>
  <title>Signal Notes</title><description>Independent technology analysis</description><generator>Substack</generator><link>https://signalnotes.substack.com</link>
  <item><guid>post-7</guid><link>https://signalnotes.substack.com/p/edge-signals</link><title>Edge signals</title><dc:creator>Alice</dc:creator>
  <pubDate>Thu, 20 Aug 2026 08:00:00 GMT</pubDate><description><![CDATA[<p>A bounded public article summary.</p>]]></description>
  <enclosure url="https://substackcdn.com/image.jpg" type="image/jpeg"/></item>
</channel></rss>`;

describe('public social monitoring feeds', () => {
  it('extracts a Mastodon account as a profile with recent public posts', async () => {
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      expect(new URL(String(input)).pathname).toBe('/@Mastodon.rss');
      return new Response(mastodonFeed, { headers: { 'Content-Type': 'application/rss+xml' } });
    });
    const result = toPublicExtractionResult(await extractUrl('https://mastodon.social/@Mastodon', { fetcher }));
    expect(ExtractionResponseSchema.parse(result)).toEqual(result);
    expect(result).toMatchObject({
      schemaVersion: 1, type: 'profile', source: 'mastodon', attributes: { handle: '@Mastodon@mastodon.social' },
      items: [{ type: 'post', source: 'mastodon', attributes: { hashtags: ['fediverse'] } }],
    });
    expect(result).not.toHaveProperty('method');
  });

  it('leaves account-shaped paths on unrelated sites to generic extraction', async () => {
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const url = new URL(String(input));
      if (url.pathname === '/@alice.rss') {
        return new Response('<html><body>Not a feed</body></html>', { headers: { 'Content-Type': 'text/html' } });
      }
      return new Response('<html><head><title>Alice profile</title></head><body><main><h1>Alice</h1><p>This is an ordinary public profile page with enough readable text for extraction.</p></main></body></html>', { headers: { 'Content-Type': 'text/html' } });
    });
    const result = toPublicExtractionResult(await extractUrl('https://profiles.example.com/@alice', { fetcher }));
    expect(ExtractionResponseSchema.parse(result)).toEqual(result);
    expect(result).toMatchObject({ type: 'article', source: 'web', title: 'Alice profile' });
  });

  it('recognizes a custom Discourse root and returns topics, not reply entries', async () => {
    const renderPageHtml = vi.fn(async () => '<html><body>browser should not run</body></html>');
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const url = new URL(String(input));
      if (url.pathname === '/') {
        return new Response('<html><head><meta name="generator" content="Discourse 3.4"></head><body><main>Community home</main></body></html>', { headers: { 'Content-Type': 'text/html' } });
      }
      if (url.pathname === '/latest.rss') return new Response(discourseFeed, { headers: { 'Content-Type': 'application/rss+xml' } });
      throw new Error(`Unexpected ${url}`);
    });
    const result = toPublicExtractionResult(await extractUrl('https://community.example.com/', { fetcher, renderPageHtml }));
    expect(ExtractionResponseSchema.parse(result)).toEqual(result);
    expect(result).toMatchObject({
      type: 'feed', source: 'discourse', url: 'https://community.example.com/',
      items: [{ type: 'post', source: 'discourse', url: 'https://community.example.com/t/public-api-design/12' }],
    });
    expect(renderPageHtml).not.toHaveBeenCalled();
  });

  it('extracts a Substack publication feed without fetching article bodies', async () => {
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      expect(new URL(String(input)).pathname).toBe('/feed');
      return new Response(substackFeed, { headers: { 'Content-Type': 'application/rss+xml' } });
    });
    const result = toPublicExtractionResult(await extractUrl('https://signalnotes.substack.com/', { fetcher }));
    expect(ExtractionResponseSchema.parse(result)).toEqual(result);
    expect(result).toMatchObject({
      type: 'feed', source: 'substack', attributes: { feedType: 'publication', resultCount: 1 },
      items: [{ type: 'article', source: 'substack', author: 'Alice', media: [{ type: 'image' }] }],
    });
    expect(fetcher).toHaveBeenCalledOnce();
  });
});
