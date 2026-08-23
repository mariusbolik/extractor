import { extractHackerNews } from './adapters/hacker-news';
import { discoverDevTrends, searchDevArticles } from './adapters/dev';
import { searchQuoraTopicFeed } from './adapters/quora';
import { extractReddit } from './adapters/reddit';
import { discoverStackOverflowTrends, searchStackOverflow } from './adapters/stack-overflow';
import {
  fetchFxBluesky,
  fetchFxTwitter,
  fxTwitterPostItem,
  fxTwitterProfileItem,
  fxTwitterResults,
} from './adapters/fxtwitter';
import {
  fetchGetXApi,
  getXApiPostItem,
  getXApiProfileItem,
  getXApiTrends,
  getXApiTweets,
  getXApiUsers,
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
  SocialSearchDependencies,
  SocialTrendsDependencies,
} from './types';
import { searchVideos } from './videos';
import { discoverGitHubTrends } from './github-trends';

const DEFAULT_LIMIT = 5;
const MAX_LIMIT = 10;
const X_VIRAL_MIN_LIKES = 10_000;
const SOCIAL_SEARCH_SOURCES: Array<{ label: string; source: ExtractionSource }> = [
  { label: 'X', source: 'x' },
  { label: 'Bluesky', source: 'bluesky' },
  { label: 'Reddit', source: 'reddit' },
  { label: 'Quora', source: 'quora' },
  { label: 'Google News', source: 'google-news' },
  { label: 'Hacker News', source: 'hacker-news' },
  { label: 'YouTube', source: 'youtube' },
  { label: 'DEV', source: 'dev' },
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

function blueskyProfileSearchItem(value: unknown): ExtractedItem | null {
  const actor = object(value);
  const id = text(actor?.did);
  const handle = text(actor?.handle);
  if (!id || !/^[A-Za-z0-9][A-Za-z0-9.-]{0,252}$/.test(handle)) return null;

  const name = text(actor?.displayName) || handle;
  const biography = text(actor?.description);
  const avatar = safeHttpUrl(actor?.avatar);
  const url = `https://bsky.app/profile/${encodeURIComponent(handle)}`;
  return {
    type: 'profile',
    source: 'bluesky',
    id,
    url,
    title: `${name} (@${handle})`,
    author: `${name} (@${handle})`,
    publishedAt: null,
    content: biography,
    media: avatar ? [{ type: 'image', url: avatar, alt: `${name} profile image` }] : [],
    attributes: {
      handle: `@${handle}`,
      ...(biography ? { biography } : {}),
    },
    items: [],
  };
}

async function searchBluesky(query: string, limit: number, fetcher: typeof fetch): Promise<ExtractedItem[]> {
  try {
    const direct = await searchBlueskyDirect(query, limit, fetcher);
    if (direct.length > 0) return direct;
  } catch {
    // Continue with the other fixed public representations below.
  }

  try {
    const endpoint = new URL('/2/search', 'https://api.fxbsky.app');
    endpoint.searchParams.set('q', query);
    endpoint.searchParams.set('feed', 'top');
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

  try {
    const actors = await searchBlueskyActors(query, limit, fetcher);
    if (actors.length > 0) return actors;
  } catch {
    // Continue with bounded public page discovery.
  }

  return searchPlatformFallback(query, 'bsky.app', 'bluesky', limit, fetcher);
}

async function searchBlueskyDirect(query: string, limit: number, fetcher: typeof fetch): Promise<ExtractedItem[]> {
  const endpoint = new URL('https://public.api.bsky.app/xrpc/app.bsky.feed.searchPosts');
  endpoint.searchParams.set('q', query);
  endpoint.searchParams.set('limit', String(limit));
  const page = await fetchPublicPage(endpoint, fetcher, 'application/json');
  let payload: JsonObject;
  try {
    payload = object(JSON.parse(page.body)) ?? {};
  } catch {
    throw new ExtractionError('upstream_error', 'Bluesky returned invalid public search data.', 502);
  }
  return list(payload.posts).map(blueskySearchItem).filter((item): item is ExtractedItem => item !== null).slice(0, limit);
}

async function searchBlueskyActors(query: string, limit: number, fetcher: typeof fetch): Promise<ExtractedItem[]> {
  const endpoint = new URL('https://public.api.bsky.app/xrpc/app.bsky.actor.searchActorsTypeahead');
  endpoint.searchParams.set('q', query);
  endpoint.searchParams.set('limit', String(limit));
  const page = await fetchPublicPage(endpoint, fetcher, 'application/json');
  let payload: JsonObject;
  try {
    payload = object(JSON.parse(page.body)) ?? {};
  } catch {
    throw new ExtractionError('upstream_error', 'Bluesky returned invalid public profile data.', 502);
  }
  return list(payload.actors).map(blueskyProfileSearchItem).filter((item): item is ExtractedItem => item !== null).slice(0, limit);
}

async function searchReddit(query: string, limit: number, fetcher: typeof fetch): Promise<ExtractedItem[]> {
  try {
    const url = new URL('/search/', 'https://www.reddit.com');
    url.searchParams.set('q', query);
    url.searchParams.set('sort', 'relevance');
    url.searchParams.set('t', 'all');
    const feed = await extractReddit(url, { fetcher });
    const items = (feed.items ?? []).slice(0, limit);
    if (items.length > 0) return items;
  } catch {
    // Continue with constrained public page discovery.
  }
  return searchPlatformFallback(query, 'reddit.com', 'reddit', limit, fetcher);
}

async function searchX(
  query: string,
  limit: number,
  fetcher: typeof fetch,
  getXApiFetcher: typeof fetch | undefined,
): Promise<ExtractedItem[]> {
  if (getXApiFetcher) {
    try {
      const endpoint = new URL('/twitter/tweet/advanced_search', 'https://api.getxapi.com');
      endpoint.searchParams.set('q', query);
      endpoint.searchParams.set('product', 'Top');
      const payload = await fetchGetXApi(`${endpoint.pathname}${endpoint.search}`, getXApiFetcher);
      const items = getXApiTweets(payload)
        .map((item) => getXApiPostItem(item))
        .filter((item): item is ExtractedItem => item !== null)
        .slice(0, limit);
      if (items.length > 0) return items;
    } catch {
      // Continue with profile discovery and the bounded public-page fallback.
    }
  }

  try {
    let users = await searchXProfiles(query, limit, fetcher, getXApiFetcher);
    const conciseQuery = typeaheadQuery(query);
    if (users.length === 0 && conciseQuery !== query) {
      users = await searchXProfiles(conciseQuery, limit, fetcher, getXApiFetcher);
    }
    if (users.length > 0) return users;
  } catch {
    // Continue with constrained public page discovery.
  }

  return searchPlatformFallback(query, 'x.com', 'x', limit, fetcher);
}

async function searchXProfiles(
  query: string,
  limit: number,
  fetcher: typeof fetch,
  getXApiFetcher: typeof fetch | undefined,
): Promise<ExtractedItem[]> {
  let fxError: unknown;
  try {
    const endpoint = new URL('/2/typeahead', 'https://api.fxtwitter.com');
    endpoint.searchParams.set('q', query);
    endpoint.searchParams.set('count', String(limit));
    const payload = await fetchFxTwitter(`${endpoint.pathname}${endpoint.search}`, fetcher, { emptyNotFound: true });
    const items = list(payload.users)
      .map((item) => fxTwitterProfileItem(item))
      .filter((item): item is ExtractedItem => item !== null)
      .slice(0, limit);
    if (items.length > 0) return items;
  } catch (error) {
    fxError = error;
  }

  if (!getXApiFetcher) {
    if (fxError) throw fxError;
    return [];
  }
  const endpoint = new URL('/twitter/user/search', 'https://api.getxapi.com');
  endpoint.searchParams.set('q', query);
  const payload = await fetchGetXApi(`${endpoint.pathname}${endpoint.search}`, getXApiFetcher);
  return getXApiUsers(payload)
    .map((item) => getXApiProfileItem(item))
    .filter((item): item is ExtractedItem => item !== null)
    .slice(0, limit);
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

function typeaheadQuery(query: string): string {
  const words = query.match(/[\p{L}\p{N}][\p{L}\p{N}-]*/gu) ?? [];
  return words.slice(0, 2).join(' ') || query;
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

async function searchHackerNews(query: string, limit: number, fetcher: typeof fetch): Promise<ExtractedItem[]> {
  const url = new URL('/', 'https://hn.algolia.com');
  url.searchParams.set('query', query);
  url.searchParams.set('tags', 'story');
  const feed = await extractHackerNews(url, { fetcher });
  return (feed.items ?? []).slice(0, limit);
}

async function searchYouTube(query: string, limit: number, language: string, country: string, fetcher: typeof fetch): Promise<ExtractedItem[]> {
  const feed = await searchVideos(query, { fetcher, limit, language, country, platform: 'youtube' });
  return (feed.items ?? []).slice(0, limit).map((item) => ({ ...item, source: 'youtube' }));
}

async function searchGoogleNews(query: string, limit: number, language: string, country: string, fetcher: typeof fetch): Promise<ExtractedItem[]> {
  const feed = await searchNews(query, { fetcher, limit, language, country });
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
  const fetcher = dependencies.fetcher ?? fetch;
  const results = await Promise.allSettled([
    searchX(query, limit, fetcher, dependencies.getXApiFetcher),
    searchBluesky(query, limit, fetcher),
    searchReddit(query, limit, fetcher),
    searchQuora(query, limit, fetcher),
    searchGoogleNews(query, limit, language, country, fetcher),
    searchHackerNews(query, limit, fetcher),
    searchYouTube(query, limit, language, country, fetcher),
    searchDevArticles(query, limit, fetcher),
    searchStackOverflow(query, limit, dependencies.stackExchangeApiFetcher ?? fetcher),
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
    query: query.toLocaleLowerCase('en-US'), limit, language: language.toLowerCase(), country: country.toLowerCase(),
  });
  return {
    type: 'feed',
    source: 'social-search',
    id,
    url: publicResultUrl(dependencies.resultUrl, '/v1/social/search', { q: query, limit: String(limit), language, country }),
    title,
    author: null,
    publishedAt: new Date().toISOString(),
    content: feedMarkdown(title, items, SOCIAL_SEARCH_SOURCES),
    media: [],
    attributes: { feedType: 'social-search', query, language, country, resultCount: items.length },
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

async function xViralEnglishPosts(
  limit: number,
  getXApiFetcher: typeof fetch,
  now: Date,
): Promise<ExtractedItem[]> {
  const endpoint = new URL('/twitter/tweet/advanced_search', 'https://api.getxapi.com');
  endpoint.searchParams.set('q', `lang:en min_faves:${X_VIRAL_MIN_LIKES} within_time:24h -filter:replies`);
  endpoint.searchParams.set('product', 'Top');
  const payload = await fetchGetXApi(`${endpoint.pathname}${endpoint.search}`, getXApiFetcher);
  const cutoff = now.getTime() - 24 * 60 * 60 * 1_000;
  return getXApiTweets(payload)
    .map((post) => getXApiPostItem(post))
    .filter((item): item is ExtractedItem => {
      const published = item?.publishedAt ? Date.parse(item.publishedAt) : Number.NaN;
      const language = item?.attributes.language;
      return item !== null
        && typeof item.attributes.viewCount === 'number'
        && typeof item.attributes.likeCount === 'number'
        && item.attributes.likeCount >= X_VIRAL_MIN_LIKES
        && typeof language === 'string'
        && /^en(?:-|$)/i.test(language)
        && Number.isFinite(published)
        && published >= cutoff
        && published <= now.getTime() + 5 * 60 * 1_000;
    })
    .sort((left, right) => (right.attributes.viewCount ?? 0) - (left.attributes.viewCount ?? 0))
    .slice(0, limit);
}

async function xSignals(
  limit: number,
  fetcher: typeof fetch,
  getXApiFetcher: typeof fetch | undefined,
  now: Date,
): Promise<ExtractedItem[]> {
  if (getXApiFetcher) {
    try {
      const posts = await xViralEnglishPosts(limit, getXApiFetcher, now);
      if (posts.length) return posts;
    } catch {
      // Continue with the public topic fallback below.
    }
    // Never make a second credentialed X request for one current-signal load.
    return xTrends(limit, fetcher, undefined);
  }
  return xTrends(limit, fetcher, undefined);
}

async function blueskyTrends(limit: number, fetcher: typeof fetch): Promise<ExtractedItem[]> {
  const endpoint = new URL('https://public.api.bsky.app/xrpc/app.bsky.unspecced.getTrendingTopics');
  endpoint.searchParams.set('limit', String(limit));
  const page = await fetchPublicPage(endpoint, fetcher, 'application/json');
  let payload: JsonObject;
  try {
    payload = object(JSON.parse(page.body)) ?? {};
  } catch {
    throw new ExtractionError('upstream_error', 'Bluesky returned invalid trend data.', 502);
  }
  return list(payload.topics).map((trend, index) => topicItem('bluesky', trend, index)).filter((item): item is ExtractedItem => item !== null).slice(0, limit);
}

async function redditTrends(limit: number, fetcher: typeof fetch): Promise<ExtractedItem[]> {
  const feed = await extractReddit(new URL('https://www.reddit.com/r/popular/'), { fetcher });
  return (feed.items ?? []).slice(0, limit);
}

async function hackerNewsTrends(limit: number, fetcher: typeof fetch): Promise<ExtractedItem[]> {
  const feed = await extractHackerNews(new URL('https://news.ycombinator.com/'), { fetcher });
  return (feed.items ?? []).slice(0, limit);
}

async function githubRepositoryTrends(
  limit: number,
  fetcher: typeof fetch,
  githubApiFetcher: typeof fetch | undefined,
): Promise<ExtractedItem[]> {
  const feed = await discoverGitHubTrends({
    fetcher,
    githubApiFetcher,
    timeframe: '1d',
    limit,
  });
  return feed.items ?? [];
}

/** Return independent public topic and top-story signals without storing history. */
export async function socialTrends(
  dependencies: SocialTrendsDependencies = {},
): Promise<ExtractionResult> {
  const limit = normalizedLimit(dependencies.limit);
  const fetcher = dependencies.fetcher ?? fetch;
  const now = dependencies.now ?? new Date();
  const results = await Promise.allSettled([
    xSignals(limit, fetcher, dependencies.getXApiFetcher, now),
    blueskyTrends(limit, fetcher),
    redditTrends(limit, fetcher),
    hackerNewsTrends(limit, fetcher),
    githubRepositoryTrends(limit, fetcher, dependencies.githubApiFetcher),
    discoverDevTrends(limit, fetcher),
    discoverStackOverflowTrends(limit, dependencies.stackExchangeApiFetcher ?? fetcher),
  ]);
  if (results.every((result) => result.status === 'rejected')) {
    throw new ExtractionError('upstream_error', 'No public social source could return live signals.', 502);
  }
  const items = results.flatMap((result) => result.status === 'fulfilled' ? result.value : []);
  const title = 'Live social signals';
  const id = await stableSearchId('social-trends', { limit });
  return {
    type: 'feed',
    source: 'social-trends',
    id,
    url: publicResultUrl(dependencies.resultUrl, '/v1/social/trends', { limit: String(limit) }),
    title,
    author: null,
    publishedAt: new Date().toISOString(),
    content: feedMarkdown(title, items, SOCIAL_TREND_SOURCES),
    media: [],
    attributes: { feedType: 'social-trends', resultCount: items.length },
    items,
    method: 'social-trends',
  };
}
