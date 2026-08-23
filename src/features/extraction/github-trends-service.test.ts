import { describe, expect, it, vi } from 'vitest';
import { ExtractionResponseSchema } from '@webstractor/core';
import { runPublicGitHubTrends } from './github-trends-service';

const fixture = `<article class="Box-row"><h2><a href="/acme/rocket">acme/rocket</a></h2>
  <p>Fast tooling.</p><span itemprop="programmingLanguage">TypeScript</span>
  <a href="/acme/rocket/stargazers">120</a><a href="/acme/rocket/forks">4</a>
  <span>25 stars today</span></article>`;

describe('runPublicGitHubTrends', () => {
  it('charges one standard request and returns a one-hour schema feed', async () => {
    const limiter = vi.fn(async ({ key }: { key: string }) => ({ success: key === 'client-1' }));
    const fetcher = vi.fn<typeof fetch>(async () => new Response(fixture, {
      headers: { 'Content-Type': 'text/html' },
    }));
    const trends = await runPublicGitHubTrends('client-1', {
      EXTRACT_RATE_LIMITER: { limit: limiter } as unknown as RateLimit,
      GITHUB_ACCESS_TOKEN: 'server-secret',
    }, { fetcher, now: new Date('2026-08-23T08:00:00Z') });

    expect(limiter).toHaveBeenCalledOnce();
    expect(trends.ttl).toBe(3_600);
    expect(ExtractionResponseSchema.parse(trends.result)).toEqual(trends.result);
    expect(trends.result).toMatchObject({ schemaVersion: 1, source: 'github', type: 'feed' });
    expect(trends.result).not.toHaveProperty('method');
  });

  it('stops before upstream work when the shared quota is exhausted', async () => {
    const fetcher = vi.fn<typeof fetch>();
    await expect(runPublicGitHubTrends('client-2', {
      EXTRACT_RATE_LIMITER: { limit: vi.fn(async () => ({ success: false })) } as unknown as RateLimit,
      GITHUB_ACCESS_TOKEN: 'server-secret',
    }, { fetcher })).rejects.toMatchObject({ code: 'rate_limited', status: 429 });
    expect(fetcher).not.toHaveBeenCalled();
  });
});
