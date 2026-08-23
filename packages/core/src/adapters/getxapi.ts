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

function profileVerified(profile: JsonObject | null): boolean | undefined {
  if (typeof profile?.isBlueVerified === 'boolean' || typeof profile?.isVerified === 'boolean') {
    return profile?.isBlueVerified === true || profile?.isVerified === true;
  }
  return undefined;
}

function postHashtags(post: JsonObject): string[] {
  const entities = object(post.entities);
  const values = list(entities?.hashtags).flatMap((value) => {
    if (typeof value === 'string') return [value.replace(/^#/, '').trim()];
    const tag = text(object(value)?.text) || text(object(value)?.tag);
    return tag ? [tag.replace(/^#/, '')] : [];
  });
  return [...new Set(values.filter(Boolean))].slice(0, 50);
}

function postMedia(post: JsonObject): { media: ExtractedMedia[]; types: Set<string> } {
  const types = new Set<string>();
  const media = list(post.media).flatMap((value) => {
    const item = object(value);
    const type = text(item?.type).toLowerCase();
    if (type) types.add(type);
    // Keep direct video streams private; the canonical post page remains the
    // public way to view moving media, matching the existing X normalization.
    if (type !== 'photo') return [];
    const url = publicHttpUrl(item?.url);
    if (!url) return [];
    const width = count(item?.width);
    const height = count(item?.height);
    return [{
      type: 'image' as const,
      url,
      ...(text(item?.altText) || text(item?.alt_text) ? { alt: text(item?.altText) || text(item?.alt_text) } : {}),
      ...(width && width > 0 ? { width } : {}),
      ...(height && height > 0 ? { height } : {}),
    }];
  });
  return { media: media.slice(0, 20), types };
}

function mediaType(types: Set<string>): 'text' | 'image' | 'video' | 'mixed' {
  const hasImage = types.has('photo');
  const hasVideo = types.has('video') || types.has('animated_gif');
  if (hasImage && hasVideo) return 'mixed';
  if (hasImage) return 'image';
  if (hasVideo) return 'video';
  return 'text';
}

/** Fetch one fixed, read-only GetXAPI representation through a host-injected credential transport. */
export async function fetchGetXApi(pathname: string, fetcher: typeof fetch | undefined): Promise<JsonObject> {
  if (!fetcher) {
    throw new ExtractionError('upstream_error', 'The X data fallback is not configured in this runtime.', 502);
  }
  const endpoint = new URL(pathname, 'https://api.getxapi.com');
  if (endpoint.origin !== 'https://api.getxapi.com') {
    throw new ExtractionError('upstream_error', 'The X data request was rejected.', 502);
  }

  let page;
  try {
    page = await fetchPublicPage(endpoint, fetcher, 'application/json');
  } catch (error) {
    if (error instanceof ExtractionError && error.code === 'not_found') {
      throw new ExtractionError('not_found', 'The X post or profile is unavailable, private, or deleted.', 404);
    }
    throw error;
  }
  if (!page.body.trim()) return {};

  let payload: JsonObject;
  try {
    payload = object(JSON.parse(page.body)) ?? {};
  } catch {
    throw new ExtractionError('upstream_error', 'X returned invalid data.', 502);
  }
  if (text(payload.error)) {
    throw new ExtractionError('upstream_error', 'X could not return that public data.', 502);
  }
  return payload;
}

export function getXApiData(payload: JsonObject): unknown {
  return payload.data;
}

export function getXApiTweets(payload: JsonObject): unknown[] {
  return list(payload.tweets);
}

export function getXApiUsers(payload: JsonObject): unknown[] {
  return list(payload.users);
}

export function getXApiTrends(payload: JsonObject): unknown[] {
  return list(payload.trends);
}

/** Convert a GetXAPI tweet payload into Webstractor's provider-neutral post entity. */
export function getXApiPostItem(value: unknown, fallbackHandle = ''): ExtractedItem | null {
  const post = object(value);
  const id = text(post?.id);
  const authorData = object(post?.author);
  const handle = text(authorData?.userName) || fallbackHandle;
  if (!post || !id || !/^[A-Za-z0-9_]{1,15}$/.test(handle)) return null;

  const name = text(authorData?.name);
  const author = name ? `${name} (@${handle})` : `@${handle}`;
  const canonicalUrl = publicHttpUrl(post.url) ?? postUrl(handle, id);
  const body = text(post.text)
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#(?:39|x27);/gi, "'");
  const { media, types } = postMedia(post);
  const quoted = object(post.quoted_tweet);
  const quotedAuthor = object(quoted?.author);
  const quotedHandle = text(quotedAuthor?.userName);
  const quotedId = text(quoted?.id);
  const quotedUrl = publicHttpUrl(quoted?.url) ?? (quotedHandle && quotedId ? postUrl(quotedHandle, quotedId) : null);
  const replyId = text(post.inReplyToId);
  const replyUrl = replyId ? `https://x.com/i/status/${encodeURIComponent(replyId)}` : null;
  const avatar = publicHttpUrl(authorData?.profilePicture);
  const verified = profileVerified(authorData);
  const tags = postHashtags(post);

  return {
    type: 'post',
    source: 'x',
    id,
    url: canonicalUrl,
    title: body ? body.replace(/\s+/g, ' ').slice(0, 180) : `Post by @${handle}`,
    author,
    publishedAt: isoDate(post.createdAt),
    content: [
      `# Post by ${escapeMarkdown(author)}`,
      body ? escapeMarkdown(body) : '',
      quoted && quotedUrl && text(quoted.text)
        ? `## Quoted post\n\n${escapeMarkdown(text(quoted.text))}\n\n[View quoted post](${quotedUrl})`
        : '',
      `[View on X](${canonicalUrl})`,
    ].filter(Boolean).join('\n\n'),
    media,
    attributes: {
      handle: `@${handle}`,
      ...(avatar ? { authorImageUrl: avatar } : {}),
      ...(text(post.lang) ? { language: text(post.lang) } : {}),
      ...(verified !== undefined ? { verified } : {}),
      ...(typeof post.possiblySensitive === 'boolean' ? { sensitive: post.possiblySensitive } : {}),
      ...(replyUrl ? { inReplyToUrl: replyUrl } : {}),
      ...(quotedUrl ? { quotedPostUrl: quotedUrl } : {}),
      ...(tags.length ? { hashtags: tags } : {}),
      ...(count(post.likeCount) !== undefined ? { likeCount: count(post.likeCount)! } : {}),
      ...(count(post.replyCount) !== undefined ? { replyCount: count(post.replyCount)! } : {}),
      ...(count(post.retweetCount) !== undefined ? { repostCount: count(post.retweetCount)! } : {}),
      ...(count(post.quoteCount) !== undefined ? { quoteCount: count(post.quoteCount)! } : {}),
      ...(count(post.viewCount) !== undefined ? { viewCount: count(post.viewCount)! } : {}),
      mediaType: mediaType(types),
    },
  };
}

/** Convert a GetXAPI user payload into Webstractor's provider-neutral profile entity. */
export function getXApiProfileItem(value: unknown, fallbackHandle = ''): ExtractedItem | null {
  const profile = object(value);
  const id = text(profile?.id);
  const handle = text(profile?.userName) || fallbackHandle;
  if (!profile || !id || !/^[A-Za-z0-9_]{1,15}$/.test(handle)) return null;

  const name = text(profile.name) || handle;
  const biography = text(profile.description);
  const avatar = publicHttpUrl(profile.profilePicture);
  const banner = publicHttpUrl(profile.coverPicture);
  const verified = profileVerified(profile);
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
      ...(count(profile.followers) !== undefined ? { followerCount: count(profile.followers)! } : {}),
      ...(count(profile.following) !== undefined ? { followingCount: count(profile.following)! } : {}),
      ...(count(profile.statusesCount ?? profile.tweets) !== undefined
        ? { postCount: count(profile.statusesCount ?? profile.tweets)! }
        : {}),
    },
    items: [],
  };
}
