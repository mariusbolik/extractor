import { describe, expect, it, vi } from 'vitest';
import { ExtractionResponseSchema } from '../schema';
import { toPublicExtractionResult } from '../types';
import { extractReddit } from './reddit';

const oldPostFixture = `<!doctype html><html><head>
  <link rel="canonical" href="https://www.reddit.com/r/webdev/comments/abc123/a_public_post/">
  <meta property="og:title" content="A public post">
  <meta property="og:image" content="https://preview.redd.it/example.jpg">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
</head><body>
  <div class="thing link" data-type="link" data-fullname="t3_abc123" data-permalink="/r/webdev/comments/abc123/a_public_post/">
    <div class="entry">
      <p class="title"><a class="title" href="https://example.com/story">A public post</a></p>
      <p class="tagline"><a class="author">example_user</a><time datetime="2026-08-12T18:00:00+00:00">today</time></p>
      <div class="usertext-body"><div class="md"><p>Useful <strong>self text</strong> with <a href="/r/webdev/">context</a>.</p></div></div>
    </div>
  </div>
  <div class="thing comment" data-type="comment"><div class="usertext-body"><div class="md"><p>Private from extraction scope.</p></div></div></div>
</body></html>`;

describe('Reddit old-page rescue', () => {
  it('falls back from a failed feed to the public old post without extracting comments', async () => {
    const fetcher = vi.fn<typeof fetch>(async (input, init) => {
      const url = new URL(String(input));
      expect(init?.method).toBe('GET');
      expect(new Headers(init?.headers).get('User-Agent')).toBe('observe.social/1.0 (+https://observe.social; public social signal observation)');
      if (url.hostname === 'www.reddit.com' && url.pathname.endsWith('/.rss')) {
        return new Response('rate limited', { status: 429 });
      }
      expect(url.hostname).toBe('old.reddit.com');
      expect(url.pathname).toBe('/r/webdev/comments/abc123/a_public_post/');
      return new Response(oldPostFixture, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
    });

    const result = toPublicExtractionResult(await extractReddit(
      new URL('https://www.reddit.com/r/webdev/comments/abc123/a_public_post/'),
      { fetcher },
    ));

    expect(ExtractionResponseSchema.parse(result)).toEqual(result);
    expect(result).toMatchObject({
      schemaVersion: 1,
      type: 'post',
      source: 'reddit',
      id: 'abc123',
      url: 'https://www.reddit.com/r/webdev/comments/abc123/a_public_post/',
      title: 'A public post',
      author: 'u/example_user',
      publishedAt: '2026-08-12T18:00:00+00:00',
      attributes: { handle: 'u/example_user', mediaType: 'image' },
    });
    expect(result.content).toContain('Useful **self text**');
    expect(result.content).not.toContain('Private from extraction scope');
    expect(result.media[0]).toMatchObject({
      type: 'image',
      url: 'https://preview.redd.it/example.jpg',
      width: 1200,
      height: 630,
    });
    expect(result).not.toHaveProperty('method');
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('does not add an old-page request when the feed succeeds', async () => {
    const feed = `<?xml version="1.0"?><feed>
      <title>Reddit</title>
      <entry><title>A public post</title><link rel="alternate" href="https://www.reddit.com/r/webdev/comments/abc123/a_public_post/"/><author><name>/u/example_user</name></author><updated>2026-08-12T18:00:00Z</updated><content type="html">&lt;p&gt;Feed body.&lt;/p&gt;</content></entry>
    </feed>`;
    const fetcher = vi.fn<typeof fetch>(async (_input, init) => {
      expect(new Headers(init?.headers).get('User-Agent')).toBe('observe.social/1.0 (+https://observe.social; public social signal observation)');
      return new Response(feed, {
        headers: { 'Content-Type': 'application/atom+xml' },
      });
    });

    const result = await extractReddit(
      new URL('https://www.reddit.com/r/webdev/comments/abc123/a_public_post/'),
      { fetcher },
    );
    expect(result.method).toBe('reddit-rss');
    expect(fetcher).toHaveBeenCalledOnce();
  });
});
