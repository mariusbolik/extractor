import { describe, expect, it, vi } from 'vitest';
import { ExtractionResponseSchema } from '../schema';
import { discoverSocialTrendLane } from '../social';
import { toPublicExtractionResult } from '../types';
import { discoverSubstackTrends } from './substack-trends';

function leaderboardHtml(): string {
  const payload = {
    pubsForSeoLeaderboard: [{
      pub: {
        id: 10,
        name: 'Practical Systems',
        subdomain: 'practical-systems',
        custom_domain: null,
        author_name: 'Ada Example',
        logo_url: 'https://substack-post-media.s3.amazonaws.com/public/images/logo.png',
        explicit: false,
      },
      mostRecentPost: {
        id: 99,
        title: 'A current systems signal',
        subtitle: 'What changed in production systems this week.',
        canonical_url: 'https://practical-systems.substack.com/p/current-systems-signal',
        post_date: '2026-08-23T10:00:00Z',
        cover_image: 'https://substack-post-media.s3.amazonaws.com/public/images/cover.png',
        reaction_count: 42,
        restacks: 7,
        comment_count: 5,
        postTags: [{ name: 'Systems' }, { name: 'Engineering' }],
        publishedBylines: [{ name: 'Ada Example' }],
        is_geoblocked: false,
      },
    }],
  };
  return `<html><body><script>window._preloads = JSON.parse(${JSON.stringify(JSON.stringify(payload))})</script></body></html>`;
}

describe('Substack public trend discovery', () => {
  it('normalizes current leaderboard posts and their public engagement', async () => {
    const fetcher = vi.fn<typeof fetch>(async () => new Response(leaderboardHtml(), {
      headers: { 'Content-Type': 'text/html; charset=utf-8' },
    }));
    const items = await discoverSubstackTrends(5, fetcher);

    expect(items).toMatchObject([{
      type: 'article',
      source: 'substack',
      id: '99',
      title: 'A current systems signal',
      author: 'Ada Example',
      publishedAt: '2026-08-23T10:00:00.000Z',
      attributes: {
        publisher: 'Practical Systems',
        publisherUrl: 'https://practical-systems.substack.com/',
        likeCount: 42,
        repostCount: 7,
        commentCount: 5,
        tags: ['Systems', 'Engineering'],
      },
    }]);
    const url = new URL(String(fetcher.mock.calls[0]?.[0]));
    expect(url.origin).toBe('https://substack.com');
    expect(url.pathname).toBe('/top/technology');
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it('returns a schema-v1 Substack trend lane without internal retrieval details', async () => {
    const fetcher = vi.fn<typeof fetch>(async () => new Response(leaderboardHtml(), {
      headers: { 'Content-Type': 'text/html; charset=utf-8' },
    }));
    const result = toPublicExtractionResult(await discoverSocialTrendLane({
      source: 'substack',
      fetcher,
      limit: 5,
      mode: 'rising',
      window: '24h',
      now: new Date('2026-08-23T12:00:00Z'),
    }));

    expect(ExtractionResponseSchema.parse(result)).toEqual(result);
    expect(result).toMatchObject({
      schemaVersion: 1,
      source: 'social-trends',
      attributes: { feedType: 'social-trend-lane', trendMode: 'rising', trendWindow: '24h', resultCount: 1 },
      items: [{ type: 'article', source: 'substack' }],
    });
    expect(result).not.toHaveProperty('method');
  });
});
