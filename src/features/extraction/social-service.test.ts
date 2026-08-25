import { describe, expect, it, vi } from 'vitest';
import { runPublicSocialSearch, runPublicSocialTrends } from './social-service';

const redditFeed = `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom">
  <title>Reddit search</title><entry><title>Social search result</title>
  <link rel="alternate" href="https://www.reddit.com/r/example/comments/abc/topic/"/>
  <author><name>u/example</name></author><content type="html">Useful public discussion.</content>
</entry></feed>`;

describe('public social services', () => {
  it('charges the standard limiter once and returns a one-hour social topic feed', async () => {
    const limiter = vi.fn(async () => ({ success: true }));
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const url = new URL(String(input));
      if (url.hostname === 'www.reddit.com') return new Response(redditFeed, { headers: { 'Content-Type': 'application/atom+xml' } });
      throw new Error('platform unavailable');
    });

    const search = await runPublicSocialSearch('public discussion', 'client-1', {
      EXTRACT_RATE_LIMITER: { limit: limiter } as unknown as RateLimit,
    }, { fetcher });

    expect(limiter).toHaveBeenCalledOnce();
    expect(search.ttl).toBe(3_600);
    expect(search.result).toMatchObject({
      schemaVersion: 1,
      source: 'social-search',
      type: 'feed',
      attributes: { trendMode: 'rising', trendWindow: '24h' },
      items: [{ attributes: { trendMode: 'rising', trendWindow: '24h', trendReason: expect.stringMatching(/baseline/) } }],
    });
    expect(search.result).not.toHaveProperty('method');
  });

  it('does not begin current-signal work after the standard quota is exhausted', async () => {
    const fetcher = vi.fn<typeof fetch>();
    await expect(runPublicSocialTrends('client-2', {
      EXTRACT_RATE_LIMITER: { limit: vi.fn(async () => ({ success: false })) } as unknown as RateLimit,
    }, { fetcher })).rejects.toMatchObject({ code: 'rate_limited', status: 429 });
    expect(fetcher).not.toHaveBeenCalled();
  });
});
