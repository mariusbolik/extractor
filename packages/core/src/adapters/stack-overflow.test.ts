import { describe, expect, it, vi } from 'vitest';
import { discoverStackOverflowTrends, searchStackOverflow } from './stack-overflow';

describe('Stack Overflow public question discovery', () => {
  it('normalizes questions without conflating answers and comments', async () => {
    const fetcher = vi.fn<typeof fetch>(async () => Response.json({
      items: [{
        question_id: 99,
        title: 'Why does x &lt; y?',
        link: 'https://stackoverflow.com/questions/99/why-does-x-y',
        creation_date: 1787212800,
        score: -1,
        answer_count: 2,
        is_answered: true,
        view_count: 55,
        tags: ['typescript'],
        owner: { display_name: 'A &amp; B', link: 'https://stackoverflow.com/users/1/a' },
      }],
      quota_remaining: 200,
    }));
    const items = await searchStackOverflow('typescript', 1, fetcher);
    expect(items).toMatchObject([{
      type: 'post', source: 'stack-overflow', title: 'Why does x < y?', author: 'A & B',
      attributes: { score: -1, answerCount: 2, answered: true, viewCount: 55, tags: ['typescript'] },
    }]);
  });

  it('uses hot ordering and surfaces requested API backoff', async () => {
    const fetcher = vi.fn<typeof fetch>(async () => Response.json({ items: [], backoff: 9, quota_remaining: 10 }));
    await expect(discoverStackOverflowTrends(2, fetcher)).rejects.toMatchObject({
      code: 'rate_limited', status: 429, retryAfter: 9,
    });
    const url = new URL(String(fetcher.mock.calls[0]?.[0]));
    expect(url.pathname).toBe('/2.3/questions');
    expect(url.searchParams.get('sort')).toBe('hot');
  });
});
