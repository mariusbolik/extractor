import { describe, expect, it, vi } from 'vitest';
import { discoverModels } from './models';
import { ExtractionResponseSchema } from './schema';
import { toPublicExtractionResult } from './types';

describe('public model discovery', () => {
  it('returns schema-v1 catalog metrics from one bounded request', async () => {
    const fetcher = vi.fn<typeof fetch>(async () => Response.json([{
      _id: 'internal-id',
      id: 'acme/signal-model',
      author: 'acme',
      private: false,
      gated: false,
      downloads: 1234,
      likes: 55,
      trendingScore: 12.5,
      tags: ['transformers', 'license:apache-2.0'],
      pipeline_tag: 'text-classification',
      library_name: 'transformers',
      createdAt: '2026-08-20T10:00:00Z',
      lastModified: '2026-08-21T10:00:00Z',
    }]));
    const result = toPublicExtractionResult(await discoverModels({
      fetcher, query: 'signal intelligence', type: 'model', sort: 'trending', limit: 1,
    }));
    expect(ExtractionResponseSchema.parse(result)).toEqual(result);
    expect(result).toMatchObject({
      schemaVersion: 1,
      type: 'feed',
      source: 'model-search',
      attributes: { query: 'signal intelligence', modelType: 'model', modelSort: 'trending', resultCount: 1 },
      items: [{
        type: 'document', source: 'hugging-face', id: 'acme/signal-model',
        attributes: { downloadCount: 1234, likeCount: 55, trendScore: 12.5, pipelineTag: 'text-classification' },
      }],
    });
    expect(result).not.toHaveProperty('method');
    const url = new URL(String(fetcher.mock.calls[0]?.[0]));
    expect(url.pathname).toBe('/api/models');
    expect(url.searchParams.get('search')).toBe('signal intelligence');
    expect(url.searchParams.get('sort')).toBe('trendingScore');
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it('selects the matching public catalog path', async () => {
    const fetcher = vi.fn<typeof fetch>(async () => Response.json([{
      id: 'acme/public-data', author: 'acme', private: false, downloads: 2,
    }]));
    const result = await discoverModels({ fetcher, type: 'dataset', sort: 'downloads', limit: 1 });
    expect(result.items?.[0]?.url).toBe('https://huggingface.co/datasets/acme/public-data');
    const url = new URL(String(fetcher.mock.calls[0]?.[0]));
    expect(url.pathname).toBe('/api/datasets');
    expect(url.searchParams.get('sort')).toBe('downloads');
  });
});
