import { describe, expect, it } from 'vitest';
import type { ExtractedItem } from '@webstractor/core';
import { applyTrendEvidence, type TrendSnapshot } from './trend-intelligence';

function post(source: ExtractedItem['source'], id: string, title: string, viewCount: number): ExtractedItem {
  return {
    type: 'post', source, id, url: `https://example.com/${source}/${id}`, title, author: null,
    publishedAt: '2026-08-23T10:00:00Z', content: title, media: [], attributes: { viewCount },
  };
}

describe('trend evidence', () => {
  it('ranks measured within-source velocity and records cross-source corroboration', () => {
    const items = [
      post('x', 'slow', 'Cloudflare edge AI launch', 140),
      post('x', 'fast', 'Cloudflare Workers AI launch', 500),
      post('reddit', 'thread', 'Cloudflare Workers AI launch discussion', 300),
    ];
    items[2]!.attributes.score = 300;
    const history: TrendSnapshot[] = [
      { source: 'x', entityKey: 'https://example.com/x/slow', capturedAt: 1787486400, rank: 1, metric: 100 },
      { source: 'x', entityKey: 'https://example.com/x/fast', capturedAt: 1787486400, rank: 2, metric: 100 },
      { source: 'reddit', entityKey: 'https://example.com/reddit/thread', capturedAt: 1787486400, rank: 1, metric: 100 },
    ];

    const result = applyTrendEvidence(items, history, {
      mode: 'rising', window: '1h', now: new Date('2026-08-23T13:00:00Z'),
    });

    expect(result.slice(0, 2).map((item) => item.id)).toEqual(['fast', 'slow']);
    expect(result[0]?.attributes).toMatchObject({ trendDelta: 400, trendMetricLabel: 'views', corroborationCount: 2 });
    expect(result[0]?.attributes.corroboratedSources).toEqual(['x', 'reddit']);
    expect(result[0]?.attributes.trendReason).toMatch(/measured over a 60m snapshot baseline/);
  });

  it('states when Rising is still collecting its first baseline', () => {
    const [result] = applyTrendEvidence([post('x', 'first', 'First signal', 10)], [], {
      mode: 'rising', window: '24h', now: new Date('2026-08-23T13:00:00Z'),
    });
    expect(result?.attributes).toMatchObject({ trendMode: 'rising', trendWindow: '24h', trendMetric: 10 });
    expect(result?.attributes.trendReason).toMatch(/collecting a comparison baseline/);
  });
});
