import { ExtractionError } from './errors';
import { fetchPublicPage } from './fetch';
import { stableSearchId } from './identity';
import { escapeMarkdown } from './markdown';
import { normalizeSearchQuery, searchWeb } from './search';
import type {
  ExtractedItem,
  ExtractedMedia,
  ExtractionResult,
  XSearchDependencies,
  XSearchFeed,
} from './types';

const MAX_RESULTS = 20;
const STATUS_PATH = /^\/([A-Za-z0-9_]{1,15})\/status\/(\d+)(?:\/|$)/i;

function object(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function count(value: unknown): number | undefined {
  return Number.isSafeInteger(value) && (value as number) >= 0 ? value as number : undefined;
}

function date(value: unknown): string | null {
  const raw = text(value);
  if (!raw) return null;
  const timestamp = Date.parse(raw);
  return Number.isNaN(timestamp) ? null : new Date(timestamp).toISOString();
}

function normalizedLimit(value: number | undefined): number {
  const limit = value ?? 10;
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_RESULTS) {
    throw new ExtractionError('invalid_request', `Limit must be an integer from 1 to ${MAX_RESULTS}.`, 400);
  }
  return limit;
}

function normalizedFeed(value: XSearchFeed | undefined): XSearchFeed {
  const feed = value ?? 'latest';
  if (feed !== 'latest' && feed !== 'top' && feed !== 'media') {
    throw new ExtractionError('invalid_request', 'Feed must be latest, top, or media.', 400);
  }
  return feed;
}

function publicResultUrl(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.toString() : null;
  } catch {
    return null;
  }
}

function publicHttpUrl(value: unknown): string | null {
  const raw = text(value);
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.username || url.password) return null;
    return url.toString();
  } catch {
    return null;
  }
}

function canonicalStatusUrl(value: unknown, fallbackId = ''): { url: string; handle: string; id: string } | null {
  const raw = text(value);
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    const hostname = url.hostname.toLowerCase().replace(/^www\./, '');
    if (hostname !== 'x.com' && hostname !== 'twitter.com') return null;
    const match = url.pathname.match(STATUS_PATH);
    if (!match) return null;
    const [, handle, pathId] = match;
    const id = fallbackId && /^\d+$/.test(fallbackId) ? fallbackId : pathId;
    return { url: `https://x.com/${handle}/status/${id}`, handle, id };
  } catch {
    return null;
  }
}

function titleForPost(body: string, handle: string): string {
  const compact = body.replace(/\s+/g, ' ').trim();
  if (!compact) return `Post by @${handle}`;
  return compact.length <= 120 ? compact : `${compact.slice(0, 117).trimEnd()}…`;
}

function mediaFromStatus(value: unknown): { media: ExtractedMedia[]; mediaType: 'text' | 'image' | 'video' | 'mixed' } {
  const media = object(value);
  const photos = Array.isArray(media?.photos) ? media.photos : [];
  const videos = Array.isArray(media?.videos) ? media.videos : [];
  const output: ExtractedMedia[] = [];

  for (const value of photos) {
    const photo = object(value);
    const url = publicHttpUrl(photo?.url);
    if (!url) continue;
    const width = count(photo?.width);
    const height = count(photo?.height);
    output.push({
      type: 'image',
      url,
      ...(text(photo?.altText) ? { alt: text(photo?.altText) } : {}),
      ...(width && width > 0 ? { width } : {}),
      ...(height && height > 0 ? { height } : {}),
    });
  }

  // Search never exposes video streams or downloads. A public thumbnail still
  // gives clients useful typed media without turning discovery into playback.
  for (const value of videos) {
    const video = object(value);
    const url = publicHttpUrl(video?.thumbnail_url);
    if (!url) continue;
    const width = count(video?.width);
    const height = count(video?.height);
    output.push({
      type: 'image',
      url,
      alt: 'Post video thumbnail',
      ...(width && width > 0 ? { width } : {}),
      ...(height && height > 0 ? { height } : {}),
    });
  }

  return {
    media: output.slice(0, 20),
    mediaType: photos.length && videos.length ? 'mixed'
      : videos.length ? 'video'
        : photos.length ? 'image'
          : 'text',
  };
}

function statusItem(value: unknown): ExtractedItem | null {
  const status = object(value);
  const author = object(status?.author);
  const id = text(status?.id);
  const screenName = text(author?.screen_name);
  const statusUrl = canonicalStatusUrl(status?.url, id)
    ?? (screenName && /^\d+$/.test(id)
      ? canonicalStatusUrl(`https://x.com/${screenName}/status/${id}`, id)
      : null);
  const body = text(status?.text);
  if (!statusUrl || !body) return null;

  const name = text(author?.name);
  const authorLabel = name ? `${name} (@${statusUrl.handle})` : `@${statusUrl.handle}`;
  const avatar = publicHttpUrl(author?.avatar_url);
  const verification = object(author?.verification);
  const media = mediaFromStatus(status?.media);
  const quote = object(status?.quote);
  const quoted = quote ? canonicalStatusUrl(quote.url, text(quote.id)) : null;
  const hashtags = [...new Set([...body.matchAll(/(?:^|\s)#([\p{L}\p{N}_]+)/gu)].map((match) => match[1]))].slice(0, 50);

  return {
    type: 'post',
    source: 'x',
    id: statusUrl.id,
    url: statusUrl.url,
    title: titleForPost(body, statusUrl.handle),
    author: authorLabel,
    publishedAt: date(status?.created_at),
    content: body,
    media: media.media,
    attributes: {
      handle: `@${statusUrl.handle}`,
      ...(avatar ? { authorImageUrl: avatar } : {}),
      ...(typeof verification?.verified === 'boolean' ? { verified: verification.verified } : {}),
      mediaType: media.mediaType,
      ...(hashtags.length ? { hashtags } : {}),
      ...(quoted ? { quotedPostUrl: quoted.url } : {}),
      ...(count(status?.likes) !== undefined ? { likeCount: count(status?.likes)! } : {}),
      ...(count(status?.replies) !== undefined ? { replyCount: count(status?.replies)! } : {}),
      ...(count(status?.reposts) !== undefined ? { repostCount: count(status?.reposts)! } : {}),
      ...(count(status?.quotes) !== undefined ? { quoteCount: count(status?.quotes)! } : {}),
      ...(count(status?.views) !== undefined ? { viewCount: count(status?.views)! } : {}),
      ...(typeof status?.possibly_sensitive === 'boolean' ? { sensitive: status.possibly_sensitive } : {}),
    },
  };
}

function indexedStatusItem(item: ExtractedItem): ExtractedItem | null {
  const statusUrl = canonicalStatusUrl(item.url);
  if (!statusUrl) return null;
  const body = item.content.trim() || item.title?.trim() || '';
  if (!body) return null;
  return {
    type: 'post',
    source: 'x',
    id: statusUrl.id,
    url: statusUrl.url,
    title: titleForPost(item.title?.trim() || body, statusUrl.handle),
    author: `@${statusUrl.handle}`,
    publishedAt: item.publishedAt,
    content: body,
    media: [],
    attributes: { handle: `@${statusUrl.handle}`, mediaType: 'text' },
  };
}

function upstreamEndpoint(query: string, feed: XSearchFeed, limit: number): URL {
  const endpoint = new URL('https://api.fxtwitter.com/2/search');
  endpoint.searchParams.set('q', query);
  endpoint.searchParams.set('feed', feed);
  endpoint.searchParams.set('count', String(limit));
  return endpoint;
}

async function publicSearchItems(
  query: string,
  feed: XSearchFeed,
  limit: number,
  dependencies: XSearchDependencies,
): Promise<{ items: ExtractedItem[]; method: 'x-search-json' | 'x-search-web' }> {
  try {
    const response = await fetchPublicPage(
      upstreamEndpoint(query, feed, limit),
      dependencies.fetcher,
      'application/json',
      {},
      undefined,
      8_000,
    );
    const payload = object(JSON.parse(response.body));
    const results = Array.isArray(payload?.results) ? payload.results : [];
    const items = results.map(statusItem).filter((item): item is ExtractedItem => item !== null);
    if (items.length > 0) return { items: items.slice(0, limit), method: 'x-search-json' };
  } catch {
    // The public representation is best-effort. A normal public-web lookup is
    // the bounded rescue path when it is unavailable or yields no usable post.
  }

  const indexed = await searchWeb(query, {
    fetcher: dependencies.fetcher,
    limit,
    site: 'x.com',
  });
  const items = (indexed.items ?? [])
    .map(indexedStatusItem)
    .filter((item): item is ExtractedItem => item !== null)
    .filter((item) => feed !== 'media' || item.media.length > 0)
    .slice(0, limit);
  return { items, method: 'x-search-web' };
}

function markdown(query: string, items: ExtractedItem[]): string {
  const results = items.map((item, index) => [
    `${index + 1}. [${escapeMarkdown(item.title ?? 'X post')}](${item.url})`,
    item.author ? `   ${escapeMarkdown(item.author)}` : '',
    item.publishedAt ? `   Published ${item.publishedAt}` : '',
    item.content ? `   ${escapeMarkdown(item.content)}` : '',
  ].filter(Boolean).join('\n\n'));
  return [`# X post search results for ${escapeMarkdown(query)}`, ...results].join('\n\n');
}

/** Search public X posts without credentials, cookies, browser rendering, or caller-controlled destinations. */
export async function searchXPosts(
  rawQuery: string,
  dependencies: XSearchDependencies = {},
): Promise<ExtractionResult> {
  const query = normalizeSearchQuery(rawQuery);
  const limit = normalizedLimit(dependencies.limit);
  const feed = normalizedFeed(dependencies.feed);
  const { items, method } = await publicSearchItems(query, feed, limit, dependencies);
  const resultUrl = publicResultUrl(dependencies.resultUrl)
    ?? `https://api.webstractor.com/v1/x/search?q=${encodeURIComponent(query)}`;
  const id = await stableSearchId('x-search', {
    query: query.toLocaleLowerCase('en-US'),
    limit,
    feed,
  });

  return {
    type: 'feed',
    source: 'x',
    id,
    url: resultUrl,
    title: `X post search results for ${query}`,
    author: null,
    publishedAt: items.find((item) => item.publishedAt)?.publishedAt ?? null,
    content: markdown(query, items),
    media: [],
    attributes: {
      feedType: 'x-search',
      query,
      xSearchFeed: feed,
      resultCount: items.length,
    },
    items,
    method,
  };
}
