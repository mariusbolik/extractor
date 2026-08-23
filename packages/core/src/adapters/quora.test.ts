import { describe, expect, it, vi } from 'vitest';
import { parseQuoraFeedXml, quoraTopicFeedUrl, searchQuoraTopicFeed } from './quora';

const rssFixture = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:dc="http://purl.org/dc/elements/1.1/">
  <channel>
    <title>Artificial Intelligence</title>
    <item>
      <title><![CDATA[How is AI changing software development?]]></title>
      <link>https://www.quora.com/How-is-AI-changing-software-development</link>
      <guid>quora-answer-123</guid>
      <dc:creator>Ada Example</dc:creator>
      <pubDate>Thu, 20 Aug 2026 10:00:00 GMT</pubDate>
      <content:encoded><![CDATA[<p>A bounded public answer with <strong>useful context</strong>.</p>]]></content:encoded>
    </item>
    <item>
      <title>Off-site promotion</title>
      <link>https://tracker.example/quora-copy</link>
      <description>Must not enter the public result.</description>
    </item>
  </channel>
</rss>`;

const atomFixture = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>Machine Learning</title>
  <entry>
    <id>tag:quora.com,2026:answer-456</id>
    <title>What makes a model useful?</title>
    <link rel="alternate" href="https://ml.quora.com/What-makes-a-model-useful" />
    <author><name>Grace Example</name></author>
    <updated>2026-08-21T09:30:00Z</updated>
    <summary type="html">A concise public explanation.</summary>
  </entry>
</feed>`;

describe('Quora public feeds', () => {
  it('builds one bounded topic-feed candidate from the normalized query', () => {
    expect(quoraTopicFeedUrl('artificial intelligence').toString())
      .toBe('https://www.quora.com/topic/Artificial-Intelligence/Rss');
    expect(quoraTopicFeedUrl('OpenAI research').toString())
      .toBe('https://www.quora.com/topic/OpenAI-Research/Rss');
  });

  it('normalizes valid RSS entries and rejects non-Quora item links', () => {
    expect(parseQuoraFeedXml(rssFixture, 5)).toEqual([{
      type: 'post',
      source: 'quora',
      id: 'quora-answer-123',
      url: 'https://www.quora.com/How-is-AI-changing-software-development',
      title: 'How is AI changing software development?',
      author: 'Ada Example',
      publishedAt: '2026-08-20T10:00:00.000Z',
      content: 'A bounded public answer with **useful context**.',
      media: [],
      attributes: { mediaType: 'text' },
    }]);
  });

  it('accepts Atom while preserving a public Space hostname', () => {
    expect(parseQuoraFeedXml(atomFixture, 1)).toMatchObject([{
      type: 'post',
      source: 'quora',
      id: 'tag:quora.com,2026:answer-456',
      url: 'https://ml.quora.com/What-makes-a-model-useful',
      author: 'Grace Example',
      publishedAt: '2026-08-21T09:30:00.000Z',
    }]);
  });

  it('identifies itself as a feed reader and requires an XML response type', async () => {
    const fetcher = vi.fn<typeof fetch>(async () => new Response(rssFixture, {
      headers: { 'Content-Type': 'text/html; charset=UTF-8' },
    }));

    await expect(searchQuoraTopicFeed('artificial intelligence', 5, fetcher))
      .rejects.toMatchObject({ code: 'upstream_error', status: 502 });
    expect(fetcher).toHaveBeenCalledWith(
      expect.objectContaining({ hostname: 'www.quora.com', pathname: '/topic/Artificial-Intelligence/Rss' }),
      expect.objectContaining({
        method: 'GET',
        redirect: 'manual',
        headers: expect.objectContaining({
          Accept: expect.stringContaining('application/rss+xml'),
          'User-Agent': expect.stringContaining('public RSS reader'),
        }),
      }),
    );
  });
});
