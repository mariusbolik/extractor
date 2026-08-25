import { ExtractionError } from '../errors';
import { fetchPublicPage } from '../fetch';
import { escapeMarkdown } from '../markdown';
import type { DevTrendSort, ExtractedItem, TrendMode } from '../types';

const DEV_API_ORIGIN = 'https://dev.to';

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

function date(value: unknown): string | null {
  const raw = text(value);
  const timestamp = Date.parse(raw);
  return raw && Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : null;
}

function publicDevUrl(value: unknown): string | null {
  const raw = text(value);
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' && (url.hostname === 'dev.to' || url.hostname.endsWith('.dev.to'))
      ? url.toString()
      : null;
  } catch {
    return null;
  }
}

function imageUrl(value: unknown): string | null {
  const raw = text(value);
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' ? url.toString() : null;
  } catch {
    return null;
  }
}

/** Normalize one public DEV article listing without requesting its full body. */
export function devArticleItem(value: unknown): ExtractedItem | null {
  const article = object(value);
  const user = object(article?.user);
  const id = count(article?.id);
  const title = text(article?.title);
  const url = publicDevUrl(article?.url);
  if (id === undefined || !title || !url) return null;

  const username = text(user?.username);
  const name = text(user?.name);
  const author = name && username ? `${name} (@${username})` : name || (username ? `@${username}` : null);
  const description = text(article?.description);
  const cover = imageUrl(article?.cover_image) ?? imageUrl(article?.social_image);
  const tags = Array.isArray(article?.tag_list)
    ? article.tag_list.map(text).filter(Boolean).slice(0, 20)
    : text(article?.tag_list).split(',').map((tag) => tag.trim()).filter(Boolean).slice(0, 20);

  return {
    type: 'post',
    source: 'dev',
    id: String(id),
    url,
    title,
    author,
    publishedAt: date(article?.published_at) ?? date(article?.published_timestamp),
    content: [
      `# ${escapeMarkdown(title)}`,
      description ? escapeMarkdown(description) : '',
      `[Read on DEV](${url})`,
    ].filter(Boolean).join('\n\n'),
    media: cover ? [{ type: 'image', url: cover, alt: title }] : [],
    attributes: {
      ...(username ? { handle: `@${username}` } : {}),
      ...(tags.length ? { tags } : {}),
      ...(count(article?.public_reactions_count) !== undefined ? { likeCount: count(article?.public_reactions_count)! } : {}),
      ...(count(article?.comments_count) !== undefined ? { commentCount: count(article?.comments_count)! } : {}),
      ...(count(article?.page_views_count) !== undefined ? { viewCount: count(article?.page_views_count)! } : {}),
      mediaType: cover ? 'image' : 'text',
    },
  };
}

async function fetchDevArticles(url: URL, limit: number, fetcher: typeof fetch): Promise<ExtractedItem[]> {
  const page = await fetchPublicPage(
    url,
    fetcher,
    'application/vnd.forem.api-v1+json, application/json;q=0.9',
  );
  let payload: unknown;
  try {
    payload = JSON.parse(page.body);
  } catch {
    throw new ExtractionError('upstream_error', 'DEV returned invalid public article data.', 502);
  }
  if (!Array.isArray(payload)) throw new ExtractionError('upstream_error', 'DEV returned invalid public article data.', 502);
  return payload.map(devArticleItem).filter((item): item is ExtractedItem => item !== null).slice(0, limit);
}

/** Search DEV's public article index. */
export async function searchDevArticles(
  query: string,
  limit: number,
  fetcher: typeof fetch,
  mode: TrendMode = 'popular',
): Promise<ExtractedItem[]> {
  const url = new URL('/api/articles/search', DEV_API_ORIGIN);
  url.searchParams.set('q', query);
  url.searchParams.set('per_page', String(limit));
  const items = await fetchDevArticles(url, limit, fetcher);
  return items.sort((left, right) => {
    if (mode === 'latest') {
      return (Date.parse(right.publishedAt ?? '') || 0) - (Date.parse(left.publishedAt ?? '') || 0);
    }
    const reactions = (right.attributes.likeCount ?? 0) - (left.attributes.likeCount ?? 0);
    if (reactions !== 0) return reactions;
    const views = (right.attributes.viewCount ?? 0) - (left.attributes.viewCount ?? 0);
    if (views !== 0) return views;
    return (right.attributes.commentCount ?? 0) - (left.attributes.commentCount ?? 0);
  });
}

/** Return DEV articles using one source-native ranking. */
export async function discoverDevTrends(
  limit: number,
  fetcher: typeof fetch,
  sort: DevTrendSort = 'top7',
): Promise<ExtractedItem[]> {
  const url = new URL('/api/articles', DEV_API_ORIGIN);
  if (sort === 'rising' || sort === 'fresh') url.searchParams.set('state', sort);
  else url.searchParams.set('top', sort === 'top30' ? '30' : '7');
  url.searchParams.set('per_page', String(limit));
  return fetchDevArticles(url, limit, fetcher);
}
