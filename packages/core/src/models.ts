import { ExtractionError } from './errors';
import { fetchPublicPage } from './fetch';
import { stableSearchId } from './identity';
import { escapeMarkdown } from './markdown';
import type {
  ExtractedItem,
  ExtractionResult,
  ModelCatalogType,
  ModelSearchDependencies,
  ModelSort,
} from './types';

export const MODEL_CATALOG_TYPES = ['model', 'dataset', 'space'] as const;
export const MODEL_SORTS = ['trending', 'downloads', 'likes', 'newest'] as const;

const DEFAULT_LIMIT = 10;
const MAX_LIMIT = 20;
const HUGGING_FACE_ORIGIN = 'https://huggingface.co';

type JsonObject = Record<string, unknown>;

function object(value: unknown): JsonObject | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as JsonObject : null;
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function count(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}

function number(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;
}

function isoDate(value: unknown): string | null {
  const raw = text(value);
  const timestamp = Date.parse(raw);
  return raw && Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : null;
}

function normalizedLimit(value: number | undefined): number {
  if (value === undefined) return DEFAULT_LIMIT;
  if (!Number.isInteger(value) || value < 1 || value > MAX_LIMIT) {
    throw new ExtractionError('invalid_request', `Limit must be an integer from 1 to ${MAX_LIMIT}.`, 400);
  }
  return value;
}

export function normalizeModelQuery(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  const query = value.normalize('NFKC').replace(/\s+/g, ' ').trim();
  if (!query || query.length > 200 || /[\u0000-\u001f\u007f]/.test(query)) {
    throw new ExtractionError('invalid_request', 'Model query must contain 1 to 200 printable characters.', 400);
  }
  return query;
}

export function normalizeModelType(value: string | undefined): ModelCatalogType {
  const candidate = value?.trim().toLowerCase() || 'model';
  if (!(MODEL_CATALOG_TYPES as readonly string[]).includes(candidate)) {
    throw new ExtractionError('invalid_request', 'Type must be one of: model, dataset, space.', 400);
  }
  return candidate as ModelCatalogType;
}

export function normalizeModelSort(value: string | undefined): ModelSort {
  const candidate = value?.trim().toLowerCase() || 'trending';
  if (!(MODEL_SORTS as readonly string[]).includes(candidate)) {
    throw new ExtractionError('invalid_request', 'Sort must be one of: trending, downloads, likes, newest.', 400);
  }
  return candidate as ModelSort;
}

function catalogPath(type: ModelCatalogType): string {
  if (type === 'dataset') return '/api/datasets';
  if (type === 'space') return '/api/spaces';
  return '/api/models';
}

function publicItemUrl(type: ModelCatalogType, id: string): string {
  const prefix = type === 'dataset' ? '/datasets/' : type === 'space' ? '/spaces/' : '/';
  const encodedId = id.split('/').map(encodeURIComponent).join('/');
  return new URL(`${prefix}${encodedId}`, HUGGING_FACE_ORIGIN).toString();
}

function modelItem(value: unknown, type: ModelCatalogType): ExtractedItem | null {
  const item = object(value);
  const id = text(item?.id) || text(item?.modelId);
  if (!id || id.length > 512 || !id.includes('/') || item?.private === true) return null;
  const url = publicItemUrl(type, id);
  const author = text(item?.author) || id.split('/')[0] || null;
  const tags = Array.isArray(item?.tags) ? item.tags.map(text).filter(Boolean).slice(0, 50) : [];
  const description = text(item?.description).replace(/\s+/g, ' ').slice(0, 1_000);
  const pipelineTag = text(item?.pipeline_tag);
  const libraryName = text(item?.library_name);
  const sdk = text(item?.sdk);
  const downloads = count(item?.downloads);
  const likes = count(item?.likes);
  const trendScore = number(item?.trendingScore);
  const createdAt = isoDate(item?.createdAt);
  const modifiedAt = isoDate(item?.lastModified);
  const metrics = [
    downloads !== undefined ? `${downloads.toLocaleString('en-US')} downloads` : '',
    likes !== undefined ? `${likes.toLocaleString('en-US')} likes` : '',
    trendScore !== undefined ? `trend score ${trendScore.toLocaleString('en-US')}` : '',
  ].filter(Boolean).join(' · ');

  return {
    type: 'document',
    source: 'hugging-face',
    id,
    url,
    title: id,
    author,
    publishedAt: createdAt,
    content: [
      `# ${escapeMarkdown(id)}`,
      description ? escapeMarkdown(description) : '',
      metrics,
      tags.length ? `Tags: ${tags.map(escapeMarkdown).join(', ')}` : '',
      `[Open ${type}](${url})`,
    ].filter(Boolean).join('\n\n'),
    media: [],
    attributes: {
      modelType: type,
      modelId: id,
      ...(description ? { description } : {}),
      ...(pipelineTag ? { pipelineTag } : {}),
      ...(libraryName ? { libraryName } : {}),
      ...(sdk ? { sdk } : {}),
      ...(tags.length ? { tags } : {}),
      ...(typeof item?.gated === 'boolean' ? { gated: item.gated } : {}),
      ...(downloads !== undefined ? { downloadCount: downloads } : {}),
      ...(likes !== undefined ? { likeCount: likes } : {}),
      ...(trendScore !== undefined ? { trendScore } : {}),
      ...(modifiedAt ? { modifiedAt } : {}),
    },
  };
}

function resultUrl(
  value: string | undefined,
  query: string | undefined,
  type: ModelCatalogType,
  sort: ModelSort,
  limit: number,
): string {
  if (value) {
    try {
      const url = new URL(value);
      if (url.protocol === 'https:' || url.protocol === 'http:') return url.toString();
    } catch {
      // Use the canonical public URL below.
    }
  }
  const url = new URL('/v1/models', 'https://api.webstractor.com');
  if (query) url.searchParams.set('q', query);
  url.searchParams.set('type', type);
  url.searchParams.set('sort', sort);
  url.searchParams.set('limit', String(limit));
  return url.toString();
}

/** Discover public models, datasets, or Spaces from one bounded catalog request. */
export async function discoverModels(dependencies: ModelSearchDependencies = {}): Promise<ExtractionResult> {
  const query = normalizeModelQuery(dependencies.query);
  const type = normalizeModelType(dependencies.type);
  const sort = normalizeModelSort(dependencies.sort);
  const limit = normalizedLimit(dependencies.limit);
  const endpoint = new URL(catalogPath(type), HUGGING_FACE_ORIGIN);
  if (query) endpoint.searchParams.set('search', query);
  endpoint.searchParams.set('sort', sort === 'trending' ? 'trendingScore' : sort === 'newest' ? 'createdAt' : sort);
  endpoint.searchParams.set('direction', '-1');
  endpoint.searchParams.set('limit', String(limit));

  const page = await fetchPublicPage(endpoint, dependencies.fetcher ?? fetch, 'application/json');
  let payload: unknown;
  try {
    payload = JSON.parse(page.body);
  } catch {
    throw new ExtractionError('upstream_error', 'The public model catalog returned invalid data.', 502);
  }
  if (!Array.isArray(payload)) throw new ExtractionError('upstream_error', 'The public model catalog returned invalid data.', 502);
  const items = payload.map((value) => modelItem(value, type)).filter((item): item is ExtractedItem => item !== null).slice(0, limit);
  if (!items.length) throw new ExtractionError('not_found', 'No matching public catalog entries were found.', 404);

  const title = query ? `${type} signals for ${query}` : `Trending ${type}s`;
  return {
    type: 'feed',
    source: 'model-search',
    id: await stableSearchId('model-search', { query: query?.toLowerCase(), type, sort, limit }),
    url: resultUrl(dependencies.resultUrl, query, type, sort, limit),
    title,
    author: null,
    publishedAt: new Date().toISOString(),
    content: [
      `# ${escapeMarkdown(title)}`,
      ...items.map((item) => `- [${escapeMarkdown(item.title || 'Untitled catalog entry')}](${item.url})`),
    ].join('\n\n'),
    media: [],
    attributes: {
      feedType: 'model-search',
      ...(query ? { query } : {}),
      modelType: type,
      modelSort: sort,
      resultCount: items.length,
    },
    items,
    method: 'hugging-face-json',
  };
}
