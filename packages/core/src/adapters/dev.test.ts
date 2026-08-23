import { describe, expect, it, vi } from 'vitest';
import { discoverDevTrends, searchDevArticles } from './dev';

describe('DEV public article discovery', () => {
  it('normalizes bounded public search results and engagement fields', async () => {
    const fetcher = vi.fn<typeof fetch>(async () => Response.json([{
      id: 42,
      title: 'Signals for edge applications',
      description: 'A public engineering article.',
      url: 'https://dev.to/alice/signals-for-edge-applications-42',
      cover_image: 'https://media2.dev.to/example.png',
      published_at: '2026-08-20T10:00:00Z',
      tag_list: ['cloudflare', 'observability'],
      public_reactions_count: 12,
      comments_count: 4,
      page_views_count: 500,
      user: { name: 'Alice', username: 'alice' },
    }]));

    const items = await searchDevArticles('edge signals', 1, fetcher);
    expect(items).toMatchObject([{
      type: 'post',
      source: 'dev',
      id: '42',
      author: 'Alice (@alice)',
      attributes: { tags: ['cloudflare', 'observability'], likeCount: 12, commentCount: 4, viewCount: 500 },
    }]);
    const url = new URL(String(fetcher.mock.calls[0]?.[0]));
    expect(url.pathname).toBe('/api/articles/search');
    expect(url.searchParams.get('q')).toBe('edge signals');
    expect(url.searchParams.get('per_page')).toBe('1');
  });

  it('uses DEV rolling top ranking for trends', async () => {
    const fetcher = vi.fn<typeof fetch>(async () => Response.json([]));
    await discoverDevTrends(3, fetcher);
    const url = new URL(String(fetcher.mock.calls[0]?.[0]));
    expect(url.pathname).toBe('/api/articles');
    expect(url.searchParams.get('top')).toBe('7');
    expect(url.searchParams.get('per_page')).toBe('3');
  });
});
