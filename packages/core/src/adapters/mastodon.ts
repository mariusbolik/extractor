import { ExtractionError } from '../errors';
import { fetchPublicPage } from '../fetch';
import { escapeMarkdown, htmlFragmentToMarkdown } from '../markdown';
import type { ExtractionDependencies, ExtractionResult } from '../types';
import { fetchOembed, oembedDocument, type OembedData } from './oembed';
import { parsePublicFeedXml } from './public-feed';

const MAX_FEED_ITEMS = 20;
const MAX_POST_LENGTH = 8_000;

type UnknownRecord = Record<string, unknown>;

function record(value: unknown): UnknownRecord | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as UnknownRecord : null;
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function count(value: unknown): number | null {
  return Number.isSafeInteger(value) && (value as number) >= 0 ? value as number : null;
}

function mastodonStatusResult(body: string, url: URL, oembed: OembedData): ExtractionResult | null {
  let status: UnknownRecord;
  try {
    status = JSON.parse(body) as UnknownRecord;
  } catch {
    return null;
  }
  const account = record(status.account);
  const rawHandle = text(account?.acct);
  const handle = rawHandle.includes('@') ? rawHandle : `${rawHandle}@${url.hostname}`;
  const displayName = text(account?.display_name) || text(oembed.author_name);
  const author = displayName ? `${displayName} (@${handle})` : `@${handle}`;
  const post = htmlFragmentToMarkdown(text(status.content), url.toString());
  if (!post) return null;
  const warning = text(status.spoiler_text);
  const media = Array.isArray(status.media_attachments) ? status.media_attachments : [];
  const descriptions = media
    .map((item) => text(record(item)?.description))
    .filter(Boolean);
  const published = Date.parse(text(status.created_at));
  const extractedMedia = media.flatMap((item) => {
    const attachment = record(item);
    const mediaUrl = text(attachment?.url) || text(attachment?.preview_url);
    const mediaType = text(attachment?.type);
    if (!mediaUrl || !['image', 'video', 'audio', 'gifv'].includes(mediaType)) return [];
    return [{
      type: mediaType === 'gifv' ? 'video' as const : mediaType as 'image' | 'video' | 'audio',
      url: mediaUrl,
      ...(text(attachment?.description) ? { alt: text(attachment?.description) } : {}),
    }];
  });
  const hashtags = (Array.isArray(status.tags) ? status.tags : [])
    .map((tag) => text(record(tag)?.name).replace(/^#/, ''))
    .filter(Boolean)
    .slice(0, 50);
  const likeCount = count(status.favourites_count);
  const replyCount = count(status.replies_count);
  const repostCount = count(status.reblogs_count);

  return {
    type: 'post',
    url: text(status.url) || url.toString(),
    source: 'mastodon',
    id: text(status.id) || url.pathname.match(/\/(\d+)\/?$/)?.[1] || null,
    title: `Mastodon post by @${handle}`,
    author,
    publishedAt: Number.isNaN(published) ? null : new Date(published).toISOString(),
    content: [
      `# Mastodon post by ${escapeMarkdown(author)}`,
      warning ? `Content warning: ${escapeMarkdown(warning)}` : '',
      post,
      descriptions.length ? `Media descriptions:\n\n${descriptions.map((item) => `- ${escapeMarkdown(item)}`).join('\n')}` : '',
      `[View on Mastodon](${url.toString()})`,
    ].filter(Boolean).join('\n\n'),
    media: extractedMedia,
    attributes: {
      ...(handle ? { handle: `@${handle}` } : {}),
      ...(warning ? { contentWarning: warning } : {}),
      ...(extractedMedia.length ? {
        mediaType: extractedMedia.length > 1 ? 'mixed' as const : extractedMedia[0].type,
      } : {}),
      ...(hashtags.length ? { hashtags } : {}),
      ...(likeCount !== null ? { likeCount } : {}),
      ...(replyCount !== null ? { replyCount } : {}),
      ...(repostCount !== null ? { repostCount } : {}),
    },
    method: 'mastodon-oembed',
  };
}

export async function extractMastodon(
  url: URL,
  dependencies: ExtractionDependencies = {},
): Promise<ExtractionResult | null> {
  const fetcher = dependencies.fetcher ?? fetch;
  const statusId = url.pathname.match(/\/(\d+)\/?$/)?.[1];
  if (!statusId) return null;

  const oembedEndpoint = new URL('/api/oembed', url.origin);
  oembedEndpoint.searchParams.set('url', url.toString());
  let oembed: OembedData;
  try {
    oembed = await fetchOembed(oembedEndpoint, fetcher, 'Mastodon');
  } catch {
    // A status-shaped path can exist on a non-Mastodon site. In that case the
    // normal webpage extractor remains responsible for the URL.
    return null;
  }

  try {
    const statusEndpoint = new URL(`/api/v1/statuses/${statusId}`, url.origin);
    const response = await fetchPublicPage(statusEndpoint, fetcher, 'application/json');
    const result = mastodonStatusResult(response.body, url, oembed);
    if (result) return result;
  } catch (error) {
    if (error instanceof ExtractionError) {
      console.warn('Mastodon public status details unavailable; using oEmbed metadata', { code: error.code });
    }
  }

  return oembedDocument({
    data: oembed,
    url,
    provider: 'Mastodon',
    source: 'mastodon',
    method: 'mastodon-oembed',
    fallbackTitle: `Mastodon post by ${text(oembed.author_name) || 'unknown author'}`,
    type: 'post',
    id: statusId,
  });
}

function mastodonFeedUrl(url: URL): URL | null {
  const path = url.pathname.replace(/\/+$/, '').replace(/\.rss$/i, '');
  if (!/^\/@[^/]+$/i.test(path) && !/^\/tags\/[^/]+$/i.test(path)) return null;
  const endpoint = new URL(url);
  endpoint.pathname = `${path}.rss`;
  endpoint.search = '';
  endpoint.hash = '';
  return endpoint;
}

function boundedPost(html: string, base: string): string {
  const markdown = htmlFragmentToMarkdown(html, base);
  if (markdown.length <= MAX_POST_LENGTH) return markdown;
  return `${markdown.slice(0, MAX_POST_LENGTH).replace(/\s+\S*$/, '').trim()}…`;
}

/** Extract a public Mastodon account or hashtag feed without comments or rendering. */
export async function extractMastodonFeed(
  requestedUrl: URL,
  dependencies: ExtractionDependencies = {},
): Promise<ExtractionResult | null> {
  const endpoint = mastodonFeedUrl(requestedUrl);
  if (!endpoint) return null;

  let response;
  try {
    response = await fetchPublicPage(
      endpoint,
      dependencies.fetcher ?? fetch,
      'application/rss+xml, application/xml;q=0.9, text/xml;q=0.8',
    );
  } catch {
    return null;
  }
  let feed;
  try {
    feed = parsePublicFeedXml(response.body, endpoint.toString(), MAX_FEED_ITEMS);
  } catch {
    // Account-shaped paths occur on unrelated sites too. Let those URLs
    // continue through generic extraction when the response is not a feed.
    return null;
  }
  if (!/^mastodon\b/i.test(feed.generator)) return null;

  const account = requestedUrl.pathname.match(/^\/@([^/.]+)(?:\.rss)?\/?$/i)?.[1] ?? null;
  const tag = requestedUrl.pathname.match(/^\/tags\/([^/.]+)(?:\.rss)?\/?$/i)?.[1] ?? null;
  const localHandle = account ? `${account}@${requestedUrl.hostname}` : null;
  const feedAuthor = localHandle ? `@${localHandle}` : null;
  const items = feed.entries.map((entry) => {
    const content = boundedPost(entry.summaryHtml || entry.contentHtml, entry.url);
    const author = entry.author || feedAuthor;
    return {
      type: 'post' as const,
      source: 'mastodon' as const,
      id: entry.id,
      url: entry.url,
      title: entry.title || (author ? `Post by ${author}` : 'Mastodon post'),
      author,
      publishedAt: entry.publishedAt,
      content: [
        entry.title ? `# ${escapeMarkdown(entry.title)}` : '',
        content,
        `[View on Mastodon](${entry.url})`,
      ].filter(Boolean).join('\n\n'),
      media: entry.media,
      attributes: {
        ...(author?.startsWith('@') ? { handle: author } : {}),
        ...(entry.categories.length ? { hashtags: entry.categories.map((value) => value.replace(/^#/, '')) } : {}),
        mediaType: entry.media.length ? 'mixed' as const : 'text' as const,
      },
    };
  });
  const title = feed.title || (tag ? `#${tag} on Mastodon` : `@${localHandle}`);
  const common = {
    source: 'mastodon' as const,
    id: tag ? `tag:${tag}` : localHandle,
    url: requestedUrl.toString(),
    title,
    author: feedAuthor,
    publishedAt: feed.updatedAt,
    content: [
      `# ${escapeMarkdown(title)}`,
      feed.description ? escapeMarkdown(feed.description) : '',
      ...items.map((item) => `- [${escapeMarkdown(item.title || 'Mastodon post')}](${item.url})`),
    ].filter(Boolean).join('\n\n'),
    media: feed.imageUrl ? [{ type: 'image' as const, url: feed.imageUrl, alt: title }] : [],
    items,
    method: 'mastodon-rss' as const,
  };

  if (account && localHandle) {
    return {
      ...common,
      type: 'profile',
      attributes: {
        handle: `@${localHandle}`,
        ...(feed.description ? { biography: feed.description } : {}),
      },
    };
  }
  return {
    ...common,
    type: 'feed',
    attributes: {
      feedType: 'hashtag',
      ...(tag ? { query: `#${tag}` } : {}),
      ...(feed.description ? { description: feed.description } : {}),
      ...(feed.language ? { language: feed.language } : {}),
      resultCount: items.length,
    },
  };
}
