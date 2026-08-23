import { ExtractionError } from '../errors';
import { fetchPublicPage } from '../fetch';
import { escapeMarkdown } from '../markdown';
import type { ExtractedItem, ExtractedMedia } from '../types';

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
  const parsed = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
  return Number.isSafeInteger(parsed) && (parsed as number) >= 0 ? parsed as number : undefined;
}

function isoDate(value: unknown): string | null {
  const raw = text(value);
  if (!raw) return null;
  const timestamp = Date.parse(raw);
  return Number.isNaN(timestamp) ? null : new Date(timestamp).toISOString();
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

function postUrl(handle: string, id: string): string {
  return `https://x.com/${encodeURIComponent(handle)}/status/${encodeURIComponent(id)}`;
}

function blueskyPostUrl(handle: string, id: string): string {
  return `https://bsky.app/profile/${encodeURIComponent(handle)}/post/${encodeURIComponent(id)}`;
}

function hashtags(status: JsonObject): string[] {
  const facets = list(object(status.raw_text)?.facets);
  const tags = facets.flatMap((value) => {
    const facet = object(value);
    if (facet?.type !== 'hashtag') return [];
    const tag = (text(facet.display) || text(facet.original)).replace(/^#/, '');
    return tag ? [tag] : [];
  });
  return [...new Set(tags)].slice(0, 50);
}

function media(status: JsonObject): { media: ExtractedMedia[]; types: Set<string> } {
  const values = list(object(status.media)?.all);
  const types = new Set<string>();
  const output = values.flatMap((value) => {
    const item = object(value);
    const type = text(item?.type);
    if (type) types.add(type);
    if (type !== 'photo') return [];
    const url = publicHttpUrl(item?.url);
    if (!url) return [];
    const width = count(item?.width);
    const height = count(item?.height);
    return [{
      type: 'image' as const,
      url,
      ...(text(item?.altText) ? { alt: text(item?.altText) } : {}),
      ...(width && width > 0 ? { width } : {}),
      ...(height && height > 0 ? { height } : {}),
    }];
  });
  return { media: output.slice(0, 20), types };
}

function replyUrl(value: unknown): string | undefined {
  const reply = object(value);
  const direct = publicHttpUrl(reply?.url);
  if (direct) return direct;
  const id = text(reply?.id);
  const handle = text(reply?.screen_name) || text(reply?.username);
  return id && handle ? postUrl(handle, id) : undefined;
}

function quotedPost(status: JsonObject): { text: string; url?: string } {
  const quote = object(status.quote);
  if (!quote) return { text: '' };
  const quoteText = text(quote.text);
  const direct = publicHttpUrl(quote.url);
  const author = object(quote.author);
  const handle = text(author?.screen_name);
  const id = text(quote.id);
  return { text: quoteText, ...(direct || (handle && id ? postUrl(handle, id) : '') ? { url: direct || postUrl(handle, id) } : {}) };
}

function verification(value: unknown): boolean | undefined {
  const verified = object(object(value)?.verification)?.verified;
  return typeof verified === 'boolean' ? verified : undefined;
}

function mediaType(types: Set<string>): 'text' | 'image' | 'video' | 'mixed' {
  if (types.size > 1) return 'mixed';
  if (types.has('photo')) return 'image';
  if (types.has('video') || types.has('gif')) return 'video';
  return 'text';
}

interface FxFetchOptions {
  /** Search endpoints use a 404 envelope for an otherwise valid empty result set. */
  emptyNotFound?: boolean;
}

async function fetchFxEmbed(
  pathname: string,
  baseUrl: string,
  platform: 'X' | 'Bluesky',
  fetcher: typeof fetch,
  options: FxFetchOptions,
): Promise<JsonObject> {
  const endpoint = new URL(pathname, baseUrl);
  const page = await fetchPublicPage(endpoint, fetcher, 'application/json');
  if (!page.body.trim()) return {};

  let payload: JsonObject;
  try {
    payload = object(JSON.parse(page.body)) ?? {};
  } catch {
    throw new ExtractionError('upstream_error', 'X returned invalid public data.', 502);
  }

  const code = count(payload.code);
  if (code === 404 && options.emptyNotFound) return payload;
  if (code === 404 || code === 410) {
    throw new ExtractionError('not_found', `The ${platform} post or profile is unavailable, private, or deleted.`, 404);
  }
  if (code === 429) throw new ExtractionError('rate_limited', `${platform} temporarily rate-limited public access.`, 429, 60);
  if (code !== undefined && code >= 400) {
    throw new ExtractionError('upstream_error', `${platform} could not return that public data.`, 502);
  }
  return payload;
}

/** Fetch a fixed FxTwitter v2 endpoint without cookies, credentials, or caller-controlled destinations. */
export async function fetchFxTwitter(
  pathname: string,
  fetcher: typeof fetch = fetch,
  options: FxFetchOptions = {},
): Promise<JsonObject> {
  return fetchFxEmbed(pathname, 'https://api.fxtwitter.com', 'X', fetcher, options);
}

/** Fetch a fixed FxBlueSky v2 endpoint without cookies, credentials, or caller-controlled destinations. */
export async function fetchFxBluesky(
  pathname: string,
  fetcher: typeof fetch = fetch,
  options: FxFetchOptions = {},
): Promise<JsonObject> {
  return fetchFxEmbed(pathname, 'https://api.fxbsky.app', 'Bluesky', fetcher, options);
}

/** Convert the hosted X status payload into Webstractor's semantic post entity. */
export function fxTwitterPostItem(
  value: unknown,
  fallbackHandle = '',
  source: 'x' | 'bluesky' = 'x',
): ExtractedItem | null {
  const status = object(value);
  if (!status || text(status.type) !== 'status') return null;
  const id = text(status.id);
  const authorData = object(status.author);
  const handle = text(authorData?.screen_name) || fallbackHandle;
  const validHandle = source === 'x'
    ? /^[A-Za-z0-9_]{1,15}$/.test(handle)
    : /^[A-Za-z0-9][A-Za-z0-9.-]{0,252}$/.test(handle);
  if (!id || !validHandle) return null;

  const name = text(authorData?.name);
  const author = name ? `${name} (@${handle})` : `@${handle}`;
  const canonicalUrl = publicHttpUrl(status.url) ?? (source === 'x' ? postUrl(handle, id) : blueskyPostUrl(handle, id));
  const body = text(status.text);
  const { media: extractedMedia, types } = media(status);
  const quote = quotedPost(status);
  const authorImageUrl = publicHttpUrl(authorData?.avatar_url);
  const reply = replyUrl(status.replying_to);
  const tags = hashtags(status);
  const verified = verification(authorData);

  return {
    type: 'post',
    source,
    id,
    url: canonicalUrl,
    title: `Post by @${handle}`,
    author,
    publishedAt: isoDate(status.created_at),
    content: [
      `# Post by ${escapeMarkdown(author)}`,
      body ? escapeMarkdown(body) : '',
      quote.text && quote.url ? `## Quoted post\n\n${escapeMarkdown(quote.text)}\n\n[View quoted post](${quote.url})` : '',
      `[View on ${source === 'x' ? 'X' : 'Bluesky'}](${canonicalUrl})`,
    ].filter(Boolean).join('\n\n'),
    media: extractedMedia,
    attributes: {
      handle: `@${handle}`,
      ...(authorImageUrl ? { authorImageUrl } : {}),
      ...(text(status.lang) ? { language: text(status.lang) } : {}),
      ...(verified !== undefined ? { verified } : {}),
      ...(typeof status.possibly_sensitive === 'boolean' ? { sensitive: status.possibly_sensitive } : {}),
      ...(reply ? { inReplyToUrl: reply } : {}),
      ...(quote.url ? { quotedPostUrl: quote.url } : {}),
      ...(tags.length ? { hashtags: tags } : {}),
      ...(count(status.likes) !== undefined ? { likeCount: count(status.likes)! } : {}),
      ...(count(status.replies) !== undefined ? { replyCount: count(status.replies)! } : {}),
      ...(count(status.reposts) !== undefined ? { repostCount: count(status.reposts)! } : {}),
      ...(count(status.quotes) !== undefined ? { quoteCount: count(status.quotes)! } : {}),
      ...(count(status.views) !== undefined ? { viewCount: count(status.views)! } : {}),
      mediaType: mediaType(types),
    },
  };
}

/** Convert the hosted X profile payload into a profile item for a feed or profile adapter. */
export function fxTwitterProfileItem(value: unknown, fallbackHandle = ''): ExtractedItem | null {
  const profile = object(value);
  const id = text(profile?.id);
  const handle = text(profile?.screen_name) || fallbackHandle;
  if (!id || !/^[A-Za-z0-9_]{1,15}$/.test(handle)) return null;
  const name = text(profile?.name) || handle;
  const biography = text(profile?.description);
  const avatar = publicHttpUrl(profile?.avatar_url);
  const banner = publicHttpUrl(profile?.banner_url);
  const verified = verification(profile);

  return {
    type: 'profile',
    source: 'x',
    id,
    url: `https://x.com/${encodeURIComponent(handle)}`,
    title: `${name} (@${handle})`,
    author: `${name} (@${handle})`,
    publishedAt: null,
    content: biography,
    media: [
      ...(avatar ? [{ type: 'image' as const, url: avatar, alt: `${name} profile image` }] : []),
      ...(banner ? [{ type: 'image' as const, url: banner, alt: `${name} profile banner` }] : []),
    ],
    attributes: {
      handle: `@${handle}`,
      ...(biography ? { biography } : {}),
      ...(verified !== undefined ? { verified } : {}),
      ...(count(profile?.followers) !== undefined ? { followerCount: count(profile?.followers)! } : {}),
      ...(count(profile?.following) !== undefined ? { followingCount: count(profile?.following)! } : {}),
      ...(count(profile?.statuses) !== undefined ? { postCount: count(profile?.statuses)! } : {}),
    },
    items: [],
  };
}

export function fxTwitterResults(payload: JsonObject): unknown[] {
  return list(payload.results);
}
