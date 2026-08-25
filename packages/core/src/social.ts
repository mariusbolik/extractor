import { extractHackerNews } from './adapters/hacker-news';
import { discoverDevTrends, searchDevArticles } from './adapters/dev';
import { searchQuoraTopicFeed } from './adapters/quora';
import { extractReddit } from './adapters/reddit';
import { discoverStackOverflowTrends, searchStackOverflow } from './adapters/stack-overflow';
import { discoverSubstackTrends } from './adapters/substack-trends';
import {
  fetchFxBluesky,
  fetchFxTwitter,
  fxTwitterPostItem,
  fxTwitterResults,
} from './adapters/fxtwitter';
import {
  fetchGetXApi,
  getXApiPostItem,
  getXApiTrends,
  getXApiTweets,
} from './adapters/getxapi';
import { ExtractionError } from './errors';
import { fetchPublicPage } from './fetch';
import { stableSearchId } from './identity';
import { escapeMarkdown } from './markdown';
import { normalizeCountryCode, normalizeLanguageTag } from './options';
import { normalizeSearchQuery, searchWeb } from './search';
import { searchNews } from './news';
import type {
  ExtractedItem,
  ExtractionResult,
  ExtractionSource,
  BlueskyTrendSort,
  DevTrendSort,
  HackerNewsTrendSort,
  RedditTrendSort,
  SocialSearchDependencies,
  SocialSearchSort,
  TrendMode,
  TrendWindow,
  SocialTrendLaneDependencies,
  SocialTrendLaneSource,
  SocialTrendsDependencies,
  StackOverflowTrendSort,
  XSignalSort,
} from './types';
import { searchVideos } from './videos';
import { discoverGitHubTrends } from './github-trends';

const DEFAULT_LIMIT = 5;
const MAX_LIMIT = 10;
export const X_SIGNAL_SORTS = ['views', 'likes', 'reposts', 'replies'] as const;
export const SOCIAL_SEARCH_SORTS = ['viral', 'now'] as const;
export const TREND_MODES = ['rising', 'popular', 'latest'] as const;
export const TREND_WINDOWS = ['1h', '24h', '7d'] as const;
export const BLUESKY_TREND_SORTS = ['trending', 'posts', 'newest'] as const;
export const REDDIT_TREND_SORTS = ['hot', 'rising', 'top', 'new'] as const;
export const HACKER_NEWS_TREND_SORTS = ['top', 'best', 'active', 'newest'] as const;
export const DEV_TREND_SORTS = ['rising', 'top7', 'top30', 'fresh'] as const;
export const STACK_OVERFLOW_TREND_SORTS = ['hot', 'votes', 'activity', 'newest'] as const;
export const SOCIAL_TREND_LANE_SOURCES = ['x', 'bluesky', 'reddit', 'hacker-news', 'dev', 'substack', 'stack-overflow'] as const;
const X_SORT_ATTRIBUTE: Record<XSignalSort, 'viewCount' | 'likeCount' | 'replyCount' | 'repostCount'> = {
  views: 'viewCount',
  likes: 'likeCount',
  replies: 'replyCount',
  reposts: 'repostCount',
};
const SOCIAL_SEARCH_SOURCES: Array<{ label: string; source: ExtractionSource }> = [
  { label: 'X', source: 'x' },
  { label: 'Bluesky', source: 'bluesky' },
  { label: 'Reddit', source: 'reddit' },
  { label: 'Quora', source: 'quora' },
  { label: 'Google News', source: 'google-news' },
  { label: 'Hacker News', source: 'hacker-news' },
  { label: 'YouTube', source: 'youtube' },
  { label: 'DEV', source: 'dev' },
  { label: 'Substack', source: 'substack' },
  { label: 'Stack Overflow', source: 'stack-overflow' },
];
const SOCIAL_TREND_SOURCES: Array<{ label: string; source: ExtractionSource }> = [
  { label: 'X', source: 'x' },
  { label: 'Bluesky', source: 'bluesky' },
  { label: 'Reddit', source: 'reddit' },
  { label: 'Hacker News', source: 'hacker-news' },
  { label: 'GitHub', source: 'github' },
  { label: 'DEV', source: 'dev' },
  { label: 'Stack Overflow', source: 'stack-overflow' },
];

type JsonObject = Record<string, unknown>;

function object(value: unknown): JsonObject | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as JsonObject : null;
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function count(value: unknown): number | undefined {
  const raw = typeof value === 'number' ? value : text(value);
  if (raw === '') return undefined;
  const number = typeof raw === 'number' ? raw : Number(raw);
  return Number.isSafeInteger(number) && number >= 0 ? number : undefined;
}

function isoDate(value: unknown): string | null {
  const raw = text(value);
  const timestamp = Date.parse(raw);
  return raw && Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : null;
}

function safeHttpUrl(value: unknown, base?: string): string | null {
  const raw = text(value);
  if (!raw) return null;
  try {
    const url = new URL(raw, base);
    if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.username || url.password) return null;
    return url.toString();
  } catch {
    return null;
  }
}

function normalizedLimit(value: number | undefined): number {
  if (value === undefined) return DEFAULT_LIMIT;
  if (!Number.isInteger(value) || value < 1 || value > MAX_LIMIT) {
    throw new ExtractionError('invalid_request', `Limit must be an integer from 1 to ${MAX_LIMIT}.`, 400);
  }
  return value;
}

export function normalizeXSignalSort(value: string | undefined): XSignalSort {
  const normalized = value?.trim().toLowerCase() || 'views';
  if (!X_SIGNAL_SORTS.includes(normalized as XSignalSort)) {
    throw new ExtractionError('invalid_request', 'X sort must be views, likes, replies, or reposts.', 400);
  }
  return normalized as XSignalSort;
}

export function normalizeSocialSearchSort(value: string | undefined): SocialSearchSort {
  return normalizeTrendChoice(value, SOCIAL_SEARCH_SORTS, 'viral', 'Social search sort');
}

export function normalizeTrendMode(value: string | undefined, legacySort?: string): TrendMode {
  if (!value && legacySort) {
    const legacy = normalizeSocialSearchSort(legacySort);
    return legacy === 'now' ? 'latest' : 'popular';
  }
  return normalizeTrendChoice(value, TREND_MODES, 'rising', 'Trend mode');
}

export function normalizeTrendWindow(value: string | undefined): TrendWindow {
  return normalizeTrendChoice(value, TREND_WINDOWS, '24h', 'Trend window');
}

function windowMilliseconds(window: TrendWindow): number {
  return window === '1h' ? 60 * 60 * 1_000 : window === '24h' ? 24 * 60 * 60 * 1_000 : 7 * 24 * 60 * 60 * 1_000;
}

function newsWindow(window: TrendWindow): '1h' | '1d' | '7d' {
  return window === '1h' ? '1h' : window === '24h' ? '1d' : '7d';
}

function itemsInWindow(items: ExtractedItem[], now: Date, window: TrendWindow): ExtractedItem[] {
  const cutoff = now.getTime() - windowMilliseconds(window);
  return items.filter((item) => {
    if (!item.publishedAt) return true;
    const published = Date.parse(item.publishedAt);
    return !Number.isFinite(published) || (published >= cutoff && published <= now.getTime() + 5 * 60 * 1_000);
  });
}

function trendCandidateLimit(limit: number): number {
  return Math.min(25, Math.max(limit * 5, limit));
}

function compareEngagement(left: ExtractedItem, right: ExtractedItem): number {
  const reactions = (right.attributes.likeCount ?? 0) - (left.attributes.likeCount ?? 0);
  if (reactions !== 0) return reactions;
  const comments = (right.attributes.commentCount ?? 0) - (left.attributes.commentCount ?? 0);
  if (comments !== 0) return comments;
  return (right.attributes.viewCount ?? 0) - (left.attributes.viewCount ?? 0);
}

function uniqueItems(items: ExtractedItem[]): ExtractedItem[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    const key = `${item.source}:${item.id ?? item.url}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function normalizeTrendChoice<T extends string>(
  value: string | undefined,
  values: readonly T[],
  fallback: T,
  label: string,
): T {
  const normalized = value?.trim().toLowerCase() || fallback;
  if (!(values as readonly string[]).includes(normalized)) {
    throw new ExtractionError('invalid_request', `${label} must be one of: ${values.join(', ')}.`, 400);
  }
  return normalized as T;
}

export function normalizeSocialTrendLaneSource(value: string | undefined): SocialTrendLaneSource {
  return normalizeTrendChoice(value, SOCIAL_TREND_LANE_SOURCES, 'x', 'Source');
}

export function normalizeBlueskyTrendSort(value: string | undefined): BlueskyTrendSort {
  return normalizeTrendChoice(value, BLUESKY_TREND_SORTS, 'trending', 'Bluesky sort');
}

export function normalizeRedditTrendSort(value: string | undefined): RedditTrendSort {
  return normalizeTrendChoice(value, REDDIT_TREND_SORTS, 'hot', 'Reddit sort');
}

export function normalizeHackerNewsTrendSort(value: string | undefined): HackerNewsTrendSort {
  return normalizeTrendChoice(value, HACKER_NEWS_TREND_SORTS, 'top', 'Hacker News sort');
}

export function normalizeDevTrendSort(value: string | undefined): DevTrendSort {
  return normalizeTrendChoice(value, DEV_TREND_SORTS, 'top7', 'DEV sort');
}

export function normalizeStackOverflowTrendSort(value: string | undefined): StackOverflowTrendSort {
  return normalizeTrendChoice(value, STACK_OVERFLOW_TREND_SORTS, 'hot', 'Stack Overflow sort');
}

function publicResultUrl(value: string | undefined, path: string, parameters: Record<string, string>): string {
  if (value) {
    try {
      const url = new URL(value);
      if (url.protocol === 'http:' || url.protocol === 'https:') return url.toString();
    } catch {
      // Keep a stable public fallback below.
    }
  }
  const url = new URL(path, 'https://api.webstractor.com');
  for (const [key, parameter] of Object.entries(parameters)) url.searchParams.set(key, parameter);
  return url.toString();
}

function blueskyPostUrl(handle: string, uri: string): string {
  const rkey = uri.split('/').at(-1) || '';
  return `https://bsky.app/profile/${encodeURIComponent(handle)}/post/${encodeURIComponent(rkey)}`;
}

function blueskySearchItem(value: unknown): ExtractedItem | null {
  const post = object(value);
  const authorData = object(post?.author);
  const record = object(post?.record);
  const handle = text(authorData?.handle);
  const uri = text(post?.uri);
  const id = uri.split('/').at(-1) || '';
  const body = text(record?.text);
  if (!handle || !id || !body) return null;

  const name = text(authorData?.displayName);
  const author = name ? `${name} (@${handle})` : `@${handle}`;
  const url = blueskyPostUrl(handle, uri);
  const avatar = safeHttpUrl(authorData?.avatar);
  const language = list(record?.langs).map(text).find(Boolean);
  return {
    type: 'post',
    source: 'bluesky',
    id,
    url,
    title: `Post by @${handle}`,
    author,
    publishedAt: isoDate(record?.createdAt) ?? isoDate(post?.indexedAt),
    content: [
      `# Post by ${escapeMarkdown(author)}`,
      escapeMarkdown(body),
      `[View on Bluesky](${url})`,
    ].join('\n\n'),
    media: [],
    attributes: {
      handle: `@${handle}`,
      ...(avatar ? { authorImageUrl: avatar } : {}),
      ...(language ? { language } : {}),
      ...(count(post?.likeCount) !== undefined ? { likeCount: count(post?.likeCount)! } : {}),
      ...(count(post?.replyCount) !== undefined ? { replyCount: count(post?.replyCount)! } : {}),
      ...(count(post?.repostCount) !== undefined ? { repostCount: count(post?.repostCount)! } : {}),
      ...(count(post?.quoteCount) !== undefined ? { quoteCount: count(post?.quoteCount)! } : {}),
      mediaType: 'text',
    },
  };
}

async function searchBluesky(query: string, limit: number, fetcher: typeof fetch, mode: TrendMode): Promise<ExtractedItem[]> {
  try {
    const direct = await searchBlueskyDirect(query, limit, fetcher, mode);
    if (direct.length > 0) return direct;
  } catch {
    // Continue with the other fixed public representations below.
  }

  try {
    const endpoint = new URL('/2/search', 'https://api.fxbsky.app');
    endpoint.searchParams.set('q', query);
    endpoint.searchParams.set('feed', mode === 'latest' ? 'latest' : 'top');
    endpoint.searchParams.set('count', String(limit));
    const payload = await fetchFxBluesky(`${endpoint.pathname}${endpoint.search}`, fetcher, { emptyNotFound: true });
    const items = fxTwitterResults(payload)
      .map((item) => fxTwitterPostItem(item, '', 'bluesky'))
      .filter((item): item is ExtractedItem => item !== null)
      .slice(0, limit);
    if (items.length > 0) return items;
  } catch {
    // A public mirror can occasionally be unavailable without making all
    // social discovery unavailable. The bounded site discovery below remains
    // useful for known public post pages.
  }

  const fallback = await searchPlatformFallback(query, 'bsky.app', 'bluesky', limit, fetcher);
  return fallback.filter((item) => item.type === 'post');
}

async function searchBlueskyDirect(query: string, limit: number, fetcher: typeof fetch, mode: TrendMode): Promise<ExtractedItem[]> {
  const endpoint = new URL('https://public.api.bsky.app/xrpc/app.bsky.feed.searchPosts');
  endpoint.searchParams.set('q', query);
  endpoint.searchParams.set('limit', String(limit));
  endpoint.searchParams.set('sort', mode === 'latest' ? 'latest' : 'top');
  const page = await fetchPublicPage(endpoint, fetcher, 'application/json');
  let payload: JsonObject;
  try {
    payload = object(JSON.parse(page.body)) ?? {};
  } catch {
    throw new ExtractionError('upstream_error', 'Bluesky returned invalid public search data.', 502);
  }
  return list(payload.posts).map(blueskySearchItem).filter((item): item is ExtractedItem => item !== null).slice(0, limit);
}

async function searchReddit(query: string, limit: number, fetcher: typeof fetch, mode: TrendMode, window: TrendWindow): Promise<ExtractedItem[]> {
  try {
    const url = new URL('/search/', 'https://www.reddit.com');
    url.searchParams.set('q', query);
    url.searchParams.set('sort', mode === 'latest' ? 'new' : mode === 'rising' ? 'hot' : 'top');
    url.searchParams.set('t', window === '1h' ? 'hour' : window === '24h' ? 'day' : 'week');
    const feed = await extractReddit(url, { fetcher });
    const items = (feed.items ?? []).slice(0, limit);
    if (items.length > 0) return items;
  } catch {
    // Continue with constrained public page discovery.
  }
  const fallback = await searchPlatformFallback(query, 'reddit.com', 'reddit', limit, fetcher);
  return fallback.filter((item) => item.type === 'post');
}

async function searchX(
  query: string,
  limit: number,
  fetcher: typeof fetch,
  getXApiFetcher: typeof fetch | undefined,
  mode: TrendMode,
  window: TrendWindow,
): Promise<ExtractedItem[]> {
  if (getXApiFetcher) {
    try {
      const endpoint = new URL('/twitter/tweet/advanced_search', 'https://api.getxapi.com');
      endpoint.searchParams.set('q', `${query} within_time:${window}`);
      endpoint.searchParams.set('product', mode === 'latest' ? 'Latest' : 'Top');
      const payload = await fetchGetXApi(`${endpoint.pathname}${endpoint.search}`, getXApiFetcher);
      const items = getXApiTweets(payload)
        .map((item) => getXApiPostItem(item))
        .filter((item): item is ExtractedItem => item !== null)
        .slice(0, limit);
      if (items.length > 0) return items;
    } catch {
      // Continue with the bounded public-post fallback.
    }
  }

  const fallback = await searchPlatformFallback(query, 'x.com', 'x', limit, fetcher);
  return fallback.filter((item) => item.type === 'post');
}

type IndexedSocialSource = 'x' | 'bluesky' | 'reddit' | 'quora';

function platformItemType(source: IndexedSocialSource, url: string): ExtractedItem['type'] {
  try {
    const parsed = new URL(url);
    if (source === 'x' && /\/[^/]+\/status\/\d+/i.test(parsed.pathname)) return 'post';
    if (source === 'bluesky' && /\/profile\/[^/]+\/post\/[^/]+/i.test(parsed.pathname)) return 'post';
    if (source === 'reddit' && /\/comments\//i.test(parsed.pathname)) return 'post';
  } catch {
    // The web-search feed only exposes valid public URLs, but retain a safe
    // document fallback should that contract change.
  }
  return 'document';
}

async function searchPlatformFallback(
  query: string,
  site: 'x.com' | 'bsky.app' | 'reddit.com' | 'quora.com',
  source: IndexedSocialSource,
  limit: number,
  fetcher: typeof fetch,
  language?: string,
  country?: string,
): Promise<ExtractedItem[]> {
  try {
    const feed = await searchWeb(query, { fetcher, limit, site, language, country });
    return (feed.items ?? []).slice(0, limit).map((item) => ({
      ...item,
      type: platformItemType(source, item.url),
      source,
    }));
  } catch {
    return [];
  }
}

async function searchQuora(
  query: string,
  limit: number,
  fetcher: typeof fetch,
): Promise<ExtractedItem[]> {
  try {
    return await searchQuoraTopicFeed(query, limit, fetcher);
  } catch {
    return [];
  }
}

async function searchHackerNews(query: string, limit: number, fetcher: typeof fetch, mode: TrendMode, window: TrendWindow, now: Date): Promise<ExtractedItem[]> {
  const url = new URL('/', 'https://hn.algolia.com');
  url.searchParams.set('query', query);
  url.searchParams.set('tags', 'story');
  if (mode === 'latest') url.searchParams.set('sort', 'byDate');
  url.searchParams.set('dateStart', String(Math.floor((now.getTime() - windowMilliseconds(window)) / 1_000)));
  const feed = await extractHackerNews(url, { fetcher });
  return (feed.items ?? []).slice(0, limit);
}

async function searchYouTube(query: string, limit: number, language: string, country: string, fetcher: typeof fetch, mode: TrendMode): Promise<ExtractedItem[]> {
  const feed = await searchVideos(query, { fetcher, limit, language, country, platform: 'youtube', sort: mode === 'latest' ? 'date' : 'relevance' });
  return (feed.items ?? []).slice(0, limit).map((item) => ({ ...item, source: 'youtube' }));
}

async function searchGoogleNews(query: string, limit: number, language: string, country: string, fetcher: typeof fetch, window: TrendWindow): Promise<ExtractedItem[]> {
  const feed = await searchNews(query, { fetcher, limit, language, country, timeframe: newsWindow(window) });
  return (feed.items ?? []).slice(0, limit);
}

function feedMarkdown(title: string, items: ExtractedItem[], sources: Array<{ label: string; source: ExtractionSource }>): string {
  const sections = sources.flatMap(({ label, source }) => {
    const sourceItems = items.filter((item) => item.source === source);
    if (!sourceItems.length) return [];
    return [[
      `## ${label}`,
      ...sourceItems.map((item) => [
        `- [${escapeMarkdown(item.title || 'Untitled result')}](${item.url})`,
        item.author ? `  ${escapeMarkdown(item.author)}` : '',
      ].filter(Boolean).join('\n')),
    ].join('\n\n')];
  });
  return [`# ${escapeMarkdown(title)}`, ...sections].join('\n\n');
}

/** Search the public sources that support bounded, topic-based social discovery. */
export async function searchSocial(
  rawQuery: string,
  dependencies: SocialSearchDependencies = {},
): Promise<ExtractionResult> {
  const query = normalizeSearchQuery(rawQuery);
  const limit = normalizedLimit(dependencies.limit);
  const language = normalizeLanguageTag(dependencies.language, 'en-US');
  const country = normalizeCountryCode(dependencies.country, 'US')!;
  const mode = normalizeTrendMode(dependencies.mode, dependencies.sort);
  const window = normalizeTrendWindow(dependencies.window);
  const fetcher = dependencies.fetcher ?? fetch;
  const now = dependencies.now ?? new Date();
  const results = await Promise.allSettled([
    searchX(query, limit, fetcher, dependencies.getXApiFetcher, mode, window),
    searchBluesky(query, limit, fetcher, mode),
    searchReddit(query, limit, fetcher, mode, window),
    searchQuora(query, limit, fetcher),
    searchGoogleNews(query, limit, language, country, fetcher, window),
    searchHackerNews(query, limit, fetcher, mode, window, now),
    searchYouTube(query, limit, language, country, fetcher, mode),
    searchDevArticles(query, limit, fetcher, mode),
    searchStackOverflow(query, limit, dependencies.stackExchangeApiFetcher ?? fetcher, mode),
  ]);
  let quoraItems = results[3]?.status === 'fulfilled' ? results[3].value : [];
  if (!quoraItems.length) {
    // Wait until the parallel primary-source phase has finished before using
    // the shared web-search fallback. This prevents Quora discovery from
    // competing with another platform's rescue request to the same index.
    quoraItems = await searchPlatformFallback(query, 'quora.com', 'quora', limit, fetcher, language, country);
  }
  const items = results.flatMap((result, index) => index === 3
    ? quoraItems
    : result.status === 'fulfilled' ? result.value : []);
  if (!items.length) throw new ExtractionError('upstream_error', 'No public social source could return results.', 502);
  const title = `Social signals for ${query}`;
  const id = await stableSearchId('social-search', {
    query: query.toLocaleLowerCase('en-US'), limit, language: language.toLowerCase(), country: country.toLowerCase(), mode, window,
  });
  return {
    type: 'feed',
    source: 'social-search',
    id,
    url: publicResultUrl(dependencies.resultUrl, '/v1/social/search', { q: query, limit: String(limit), language, country, mode, window }),
    title,
    author: null,
    publishedAt: new Date().toISOString(),
    content: feedMarkdown(title, items, SOCIAL_SEARCH_SOURCES),
    media: [],
    attributes: { feedType: 'social-search', query, language, country, trendMode: mode, trendWindow: window, resultCount: items.length },
    items,
    method: 'social-search',
  };
}

function trendUrl(source: 'x' | 'bluesky', name: string, context: unknown): string {
  if (source === 'bluesky') {
    const direct = safeHttpUrl(context, 'https://bsky.app');
    if (direct && new URL(direct).hostname === 'bsky.app') return direct;
    const url = new URL('/search', 'https://bsky.app');
    url.searchParams.set('q', name);
    return url.toString();
  }
  const url = new URL('/search', 'https://x.com');
  url.searchParams.set('q', name);
  url.searchParams.set('src', 'typed_query');
  return url.toString();
}

function topicItem(source: 'x' | 'bluesky', value: unknown, index: number): ExtractedItem | null {
  const trend = object(value);
  const name = text(trend?.name) || text(trend?.topic) || text(trend?.displayName);
  if (!name) return null;
  const context = text(trend?.context) || text(trend?.description)
    || (count(trend?.tweet_volume) !== undefined ? `${count(trend?.tweet_volume)} public posts` : '');
  const url = trendUrl(source, name, trend?.search_url ?? trend?.context ?? trend?.link);
  return {
    type: 'document', source, id: `${index + 1}:${name}`, url, title: name, author: null, publishedAt: null,
    content: [
      `# ${escapeMarkdown(name)}`,
      context ? escapeMarkdown(context) : '',
      `[Open on ${source === 'x' ? 'X' : 'Bluesky'}](${url})`,
    ].filter(Boolean).join('\n\n'),
    media: [], attributes: context ? { description: context } : {},
  };
}

async function xTrends(
  limit: number,
  fetcher: typeof fetch,
  getXApiFetcher: typeof fetch | undefined,
): Promise<ExtractedItem[]> {
  let fxError: unknown;
  try {
    const payload = await fetchFxTwitter(`/2/trends?type=trending&count=${limit}`, fetcher);
    const items = list(payload.trends)
      .map((trend, index) => topicItem('x', trend, index))
      .filter((item): item is ExtractedItem => item !== null)
      .slice(0, limit);
    if (items.length) return items;
  } catch (error) {
    fxError = error;
  }
  if (!getXApiFetcher) {
    if (fxError) throw fxError;
    return [];
  }
  const payload = await fetchGetXApi(`/twitter/trends?count=${limit}`, getXApiFetcher);
  return getXApiTrends(payload)
    .map((trend, index) => topicItem('x', trend, index))
    .filter((item): item is ExtractedItem => item !== null)
    .slice(0, limit);
}

function xMinimumLikes(mode: TrendMode, window: TrendWindow): number {
  if (mode === 'latest') return 1;
  if (mode === 'rising') return window === '1h' ? 25 : window === '24h' ? 250 : 1_000;
  return window === '1h' ? 1_000 : 10_000;
}

async function xRankedEnglishPosts(
  limit: number,
  getXApiFetcher: typeof fetch,
  now: Date,
  sort: XSignalSort,
  mode: TrendMode,
  window: TrendWindow,
): Promise<ExtractedItem[]> {
  const endpoint = new URL('/twitter/tweet/advanced_search', 'https://api.getxapi.com');
  const minimumLikes = xMinimumLikes(mode, window);
  endpoint.searchParams.set('q', `lang:en min_faves:${minimumLikes} within_time:${window} -filter:replies`);
  endpoint.searchParams.set('product', mode === 'latest' ? 'Latest' : 'Top');
  const payload = await fetchGetXApi(`${endpoint.pathname}${endpoint.search}`, getXApiFetcher);
  const cutoff = now.getTime() - windowMilliseconds(window);
  return getXApiTweets(payload)
    .map((post) => getXApiPostItem(post))
    .filter((item): item is ExtractedItem => {
      const published = item?.publishedAt ? Date.parse(item.publishedAt) : Number.NaN;
      const language = item?.attributes.language;
      const sortAttribute = item?.attributes[X_SORT_ATTRIBUTE[sort]];
      return item !== null
        && typeof item.attributes.likeCount === 'number'
        && item.attributes.likeCount >= minimumLikes
        && typeof sortAttribute === 'number'
        && typeof language === 'string'
        && /^en(?:-|$)/i.test(language)
        && Number.isFinite(published)
        && published >= cutoff
        && published <= now.getTime() + 5 * 60 * 1_000;
    })
    .sort((left, right) => {
      if (mode === 'latest') {
        return (Date.parse(right.publishedAt ?? '') || 0) - (Date.parse(left.publishedAt ?? '') || 0);
      }
      const attribute = X_SORT_ATTRIBUTE[sort];
      const ranked = (right.attributes[attribute] ?? 0) - (left.attributes[attribute] ?? 0);
      if (ranked !== 0) return ranked;
      return (right.attributes.viewCount ?? 0) - (left.attributes.viewCount ?? 0);
    })
    .slice(0, limit);
}

async function xSignals(
  limit: number,
  fetcher: typeof fetch,
  getXApiFetcher: typeof fetch | undefined,
  now: Date,
  sort: XSignalSort,
  mode: TrendMode = 'popular',
  window: TrendWindow = '24h',
): Promise<ExtractedItem[]> {
  if (getXApiFetcher) {
    try {
      const posts = await xRankedEnglishPosts(limit, getXApiFetcher, now, sort, mode, window);
      if (posts.length) return posts;
    } catch {
      // Continue with the public topic fallback below.
    }
    // Never make a second credentialed X request for one current-signal load.
    return xTrends(limit, fetcher, undefined);
  }
  return xTrends(limit, fetcher, undefined);
}

function blueskyTrendItem(value: unknown, index: number): ExtractedItem | null {
  const trend = object(value);
  const topic = text(trend?.topic) || text(trend?.name);
  const name = text(trend?.displayName) || topic;
  if (!topic || !name) return null;
  const url = trendUrl('bluesky', topic, trend?.link);
  const startedAt = isoDate(trend?.startedAt);
  const posts = count(trend?.postCount);
  const category = text(trend?.category);
  const status = text(trend?.status);
  const context = [
    posts !== undefined ? `${posts.toLocaleString('en-US')} public posts` : '',
    category,
    status,
  ].filter(Boolean).join(' · ');
  return {
    type: 'document',
    source: 'bluesky',
    id: `${index + 1}:${topic}`,
    url,
    title: name,
    author: null,
    publishedAt: startedAt,
    content: [
      `# ${escapeMarkdown(name)}`,
      context ? escapeMarkdown(context) : '',
      `[Open on Bluesky](${url})`,
    ].filter(Boolean).join('\n\n'),
    media: [],
    attributes: {
      ...(context ? { description: context } : {}),
      ...(posts !== undefined ? { postCount: posts } : {}),
      ...(category ? { category } : {}),
      ...(status ? { trendStatus: status } : {}),
    },
  };
}

async function blueskyTrends(
  limit: number,
  fetcher: typeof fetch,
  sort: BlueskyTrendSort = 'trending',
): Promise<ExtractedItem[]> {
  const endpoint = new URL('https://public.api.bsky.app/xrpc/app.bsky.unspecced.getTrends');
  endpoint.searchParams.set('limit', '25');
  const page = await fetchPublicPage(endpoint, fetcher, 'application/json');
  let payload: JsonObject;
  try {
    payload = object(JSON.parse(page.body)) ?? {};
  } catch {
    throw new ExtractionError('upstream_error', 'Bluesky returned invalid trend data.', 502);
  }
  const items = list(payload.trends ?? payload.topics)
    .map((trend, index) => blueskyTrendItem(trend, index))
    .filter((item): item is ExtractedItem => item !== null);
  if (sort === 'posts') {
    items.sort((left, right) => (right.attributes.postCount ?? 0) - (left.attributes.postCount ?? 0));
  } else if (sort === 'newest') {
    items.sort((left, right) => {
      const rightTime = Date.parse(right.publishedAt ?? '');
      const leftTime = Date.parse(left.publishedAt ?? '');
      return (Number.isFinite(rightTime) ? rightTime : 0) - (Number.isFinite(leftTime) ? leftTime : 0);
    });
  }
  return items.slice(0, limit);
}

async function redditTrends(
  limit: number,
  fetcher: typeof fetch,
  sort: RedditTrendSort = 'hot',
  window: TrendWindow = '24h',
): Promise<ExtractedItem[]> {
  const topWindow = window === '1h' ? 'hour' : window === '24h' ? 'day' : 'week';
  const path = sort === 'top' ? `/r/popular/top/?t=${topWindow}` : `/r/popular/${sort}/`;
  const feed = await extractReddit(new URL(path, 'https://www.reddit.com'), { fetcher });
  return (feed.items ?? []).slice(0, limit);
}

async function currentRedditTrends(
  limit: number,
  fetcher: typeof fetch,
  sort: RedditTrendSort,
  now: Date,
  window: TrendWindow,
): Promise<ExtractedItem[]> {
  const candidates = await redditTrends(trendCandidateLimit(limit), fetcher, sort, window);
  return itemsInWindow(candidates, now, window).slice(0, limit);
}

async function hackerNewsTrends(
  limit: number,
  fetcher: typeof fetch,
  sort: HackerNewsTrendSort = 'top',
): Promise<ExtractedItem[]> {
  const path = sort === 'top' ? '/' : `/${sort}`;
  const feed = await extractHackerNews(new URL(path, 'https://news.ycombinator.com'), { fetcher });
  return (feed.items ?? []).slice(0, limit);
}

async function githubRepositoryTrends(
  limit: number,
  fetcher: typeof fetch,
  githubApiFetcher: typeof fetch | undefined,
  window: TrendWindow = '24h',
): Promise<ExtractedItem[]> {
  const feed = await discoverGitHubTrends({
    fetcher,
    githubApiFetcher,
    timeframe: window === '7d' ? '7d' : '1d',
    limit,
  });
  return feed.items ?? [];
}

async function currentDevTrends(
  limit: number,
  fetcher: typeof fetch,
  sort: DevTrendSort,
  mode: TrendMode,
  now: Date,
  window: TrendWindow,
): Promise<ExtractedItem[]> {
  const candidateLimit = trendCandidateLimit(limit);
  const primary = itemsInWindow(await discoverDevTrends(candidateLimit, fetcher, sort), now, window);
  if (primary.length >= limit || sort === 'fresh') return primary.slice(0, limit);

  const fresh = itemsInWindow(await discoverDevTrends(candidateLimit, fetcher, 'fresh'), now, window);
  const combined = uniqueItems([...primary, ...fresh]);
  if (mode === 'popular' || !primary.length) combined.sort(compareEngagement);
  return combined.slice(0, limit);
}

async function currentStackOverflowTrends(
  limit: number,
  fetcher: typeof fetch,
  sort: StackOverflowTrendSort,
  mode: TrendMode,
  now: Date,
  window: TrendWindow,
): Promise<ExtractedItem[]> {
  const cutoff = new Date(now.getTime() - windowMilliseconds(window));
  const items = await discoverStackOverflowTrends(limit, fetcher, sort, {
    fromDate: cutoff,
    quality: mode === 'latest' ? 'latest' : 'engaged',
  });
  return itemsInWindow(items, now, window).slice(0, limit);
}

async function currentSubstackTrends(
  limit: number,
  fetcher: typeof fetch,
  now: Date,
  window: TrendWindow,
): Promise<ExtractedItem[]> {
  const candidates = await discoverSubstackTrends(trendCandidateLimit(limit), fetcher);
  return itemsInWindow(candidates, now, window).slice(0, limit);
}

/** Refresh one homepage social lane with its source-native ranking. */
export async function discoverSocialTrendLane(
  dependencies: SocialTrendLaneDependencies,
): Promise<ExtractionResult> {
  const limit = normalizedLimit(dependencies.limit);
  const fetcher = dependencies.fetcher ?? fetch;
  const now = dependencies.now ?? new Date();
  const mode = dependencies.mode ? normalizeTrendMode(dependencies.mode) : undefined;
  const window = normalizeTrendWindow(dependencies.window);
  let sort: string;
  let items: ExtractedItem[];
  switch (dependencies.source) {
    case 'x': {
      const metric = normalizeXSignalSort(mode ? dependencies.xSort : dependencies.sort);
      sort = mode ?? metric;
      items = await xSignals(limit, fetcher, dependencies.getXApiFetcher, now, metric, mode ?? 'popular', window);
      break;
    }
    case 'bluesky': {
      const nativeSort = mode ? mode === 'latest' ? 'newest' : mode === 'popular' ? 'posts' : 'trending' : normalizeBlueskyTrendSort(dependencies.sort);
      sort = mode ?? nativeSort;
      const nativeItems = await blueskyTrends(limit, fetcher, nativeSort);
      items = mode ? itemsInWindow(nativeItems, now, window) : nativeItems;
      break;
    }
    case 'reddit': {
      const nativeSort = mode ? mode === 'latest' ? 'new' : mode === 'popular' ? 'top' : 'rising' : normalizeRedditTrendSort(dependencies.sort);
      sort = mode ?? nativeSort;
      items = mode
        ? await currentRedditTrends(limit, fetcher, nativeSort, now, window)
        : await redditTrends(limit, fetcher, nativeSort, window);
      break;
    }
    case 'hacker-news': {
      const nativeSort = mode ? mode === 'latest' ? 'newest' : mode === 'popular' ? 'top' : 'best' : normalizeHackerNewsTrendSort(dependencies.sort);
      sort = mode ?? nativeSort;
      const nativeItems = await hackerNewsTrends(limit, fetcher, nativeSort);
      items = mode ? itemsInWindow(nativeItems, now, window) : nativeItems;
      break;
    }
    case 'dev': {
      const nativeSort = mode ? mode === 'latest' ? 'fresh' : mode === 'popular' ? 'top7' : 'rising' : normalizeDevTrendSort(dependencies.sort);
      sort = mode ?? nativeSort;
      items = mode
        ? await currentDevTrends(limit, fetcher, nativeSort, mode, now, window)
        : await discoverDevTrends(limit, fetcher, nativeSort);
      break;
    }
    case 'substack': {
      sort = mode ?? 'technology';
      items = mode
        ? await currentSubstackTrends(limit, fetcher, now, window)
        : await discoverSubstackTrends(limit, fetcher);
      break;
    }
    case 'stack-overflow': {
      const nativeSort = mode ? mode === 'latest' ? 'newest' : mode === 'popular' ? 'votes' : 'hot' : normalizeStackOverflowTrendSort(dependencies.sort);
      sort = mode ?? nativeSort;
      items = mode
        ? await currentStackOverflowTrends(limit, dependencies.stackExchangeApiFetcher ?? fetcher, nativeSort, mode, now, window)
        : await discoverStackOverflowTrends(limit, dependencies.stackExchangeApiFetcher ?? fetcher, nativeSort);
      break;
    }
  }
  const title = `${SOCIAL_TREND_SOURCES.find((candidate) => candidate.source === dependencies.source)?.label ?? dependencies.source} signals`;
  const resultUrl = dependencies.resultUrl ?? 'https://webstractor.com/#now';
  return {
    type: 'feed',
    source: 'social-trends',
    id: await stableSearchId('social-trend-lane', { source: dependencies.source, sort, window, limit }),
    url: resultUrl,
    title,
    author: null,
    publishedAt: new Date().toISOString(),
    content: feedMarkdown(title, items, SOCIAL_TREND_SOURCES.filter((candidate) => candidate.source === dependencies.source)),
    media: [],
    attributes: { feedType: 'social-trend-lane', ...(mode ? { trendMode: mode, trendWindow: window } : {}), resultCount: items.length },
    items,
    method: 'social-trends',
  };
}

/** Return independent public signals using one global mode and observation window. */
export async function socialTrends(
  dependencies: SocialTrendsDependencies = {},
): Promise<ExtractionResult> {
  const limit = normalizedLimit(dependencies.limit);
  const xSort = normalizeXSignalSort(dependencies.xSort);
  const mode = normalizeTrendMode(dependencies.mode);
  const window = normalizeTrendWindow(dependencies.window);
  const fetcher = dependencies.fetcher ?? fetch;
  const now = dependencies.now ?? new Date();
  const blueskySort: BlueskyTrendSort = mode === 'latest' ? 'newest' : mode === 'popular' ? 'posts' : 'trending';
  const redditSort: RedditTrendSort = mode === 'latest' ? 'new' : mode === 'popular' ? 'top' : 'rising';
  const hackerNewsSort: HackerNewsTrendSort = mode === 'latest' ? 'newest' : mode === 'popular' ? 'top' : 'best';
  const devSort: DevTrendSort = mode === 'latest' ? 'fresh' : mode === 'popular' ? 'top7' : 'rising';
  const stackOverflowSort: StackOverflowTrendSort = mode === 'latest' ? 'newest' : mode === 'popular' ? 'votes' : 'hot';
  const results = await Promise.allSettled([
    xSignals(limit, fetcher, dependencies.getXApiFetcher, now, xSort, mode, window),
    blueskyTrends(limit, fetcher, blueskySort).then((items) => itemsInWindow(items, now, window)),
    currentRedditTrends(limit, fetcher, redditSort, now, window),
    hackerNewsTrends(limit, fetcher, hackerNewsSort).then((items) => itemsInWindow(items, now, window)),
    githubRepositoryTrends(limit, fetcher, dependencies.githubApiFetcher, window),
    currentDevTrends(limit, fetcher, devSort, mode, now, window),
    currentSubstackTrends(limit, fetcher, now, window),
    currentStackOverflowTrends(limit, dependencies.stackExchangeApiFetcher ?? fetcher, stackOverflowSort, mode, now, window),
  ]);
  if (results.every((result) => result.status === 'rejected')) {
    throw new ExtractionError('upstream_error', 'No public social source could return live signals.', 502);
  }
  const items = results.flatMap((result) => result.status === 'fulfilled' ? result.value : []);
  const title = 'Live social signals';
  const id = await stableSearchId('social-trends', { limit, xSort, mode, window });
  return {
    type: 'feed',
    source: 'social-trends',
    id,
    url: publicResultUrl(dependencies.resultUrl, '/v1/social/trends', { limit: String(limit), xSort, mode, window }),
    title,
    author: null,
    publishedAt: new Date().toISOString(),
    content: feedMarkdown(title, items, SOCIAL_TREND_SOURCES),
    media: [],
    attributes: { feedType: 'social-trends', xSignalSort: xSort, trendMode: mode, trendWindow: window, resultCount: items.length },
    items,
    method: 'social-trends',
  };
}
