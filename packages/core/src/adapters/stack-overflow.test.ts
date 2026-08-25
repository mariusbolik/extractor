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
    const url = new URL(String(fetcher.mock.calls[0]?.[0]));
    expect(url.searchParams.get('sort')).toBe('votes');
    expect(url.searchParams.get('order')).toBe('desc');
  });

  it('uses creation order for now topic matches', async () => {
    const fetcher = vi.fn<typeof fetch>(async () => Response.json({ items: [], quota_remaining: 10 }));
    await searchStackOverflow('typescript', 2, fetcher, 'latest');
    const url = new URL(String(fetcher.mock.calls[0]?.[0]));
    expect(url.searchParams.get('sort')).toBe('creation');
    expect(url.searchParams.get('order')).toBe('desc');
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

  it.each([
    ['hot', 'hot'],
    ['votes', 'votes'],
    ['activity', 'activity'],
    ['newest', 'creation'],
  ] as const)('maps the %s lane to the %s question ordering', async (sort, apiSort) => {
    const fetcher = vi.fn<typeof fetch>(async () => Response.json({ items: [], quota_remaining: 10 }));
    await discoverStackOverflowTrends(2, fetcher, sort);
    const url = new URL(String(fetcher.mock.calls[0]?.[0]));
    expect(url.searchParams.get('sort')).toBe(apiSort);
    expect(url.searchParams.get('order')).toBe('desc');
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it('filters the hot candidate pool to positively engaged questions', async () => {
    const fetcher = vi.fn<typeof fetch>(async () => Response.json({ items: [
      {
        question_id: 1, title: 'Low quality', link: 'https://stackoverflow.com/questions/1/low-quality',
        creation_date: 1787500000, score: -5, answer_count: 0, is_answered: false, view_count: 100, tags: ['javascript'],
      },
      {
        question_id: 2, title: 'Useful current question', link: 'https://stackoverflow.com/questions/2/useful-current-question',
        creation_date: 1787500100, score: 3, answer_count: 2, is_answered: true, view_count: 80, tags: ['typescript'],
      },
      {
        question_id: 3, title: 'Unproven question', link: 'https://stackoverflow.com/questions/3/unproven-question',
        creation_date: 1787500200, score: 0, answer_count: 1, is_answered: false, view_count: 20, tags: ['python'],
      },
    ], quota_remaining: 10 }));

    const fromDate = new Date('2026-08-23T00:00:00Z');
    const items = await discoverStackOverflowTrends(5, fetcher, 'hot', { fromDate, quality: 'engaged' });
    expect(items.map((item) => item.id)).toEqual(['2']);
    const url = new URL(String(fetcher.mock.calls[0]?.[0]));
    expect(url.searchParams.get('pagesize')).toBe('30');
    expect(url.searchParams.get('fromdate')).toBe(String(Math.floor(fromDate.getTime() / 1_000)));
  });
});
