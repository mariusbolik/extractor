import { ExtractionError } from '../errors';
import { fetchPublicPage } from '../fetch';
import { escapeMarkdown } from '../markdown';
import type { ExtractedItem } from '../types';

const SUBSTACK_ORIGIN = 'https://substack.com';
const MAX_LEADERBOARD_ITEMS = 25;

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

function publicUrl(value: unknown): string | null {
  const raw = text(value);
  if (!raw) return null;
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' && !url.username && !url.password ? url.toString() : null;
  } catch {
    return null;
  }
}

function publicationUrl(publication: JsonObject): string | null {
  const customDomain = text(publication.custom_domain);
  if (customDomain) return publicUrl(`https://${customDomain}`);
  const subdomain = text(publication.subdomain);
  return subdomain ? `https://${subdomain}.substack.com/` : null;
}

function parsePreloads(html: string): JsonObject {
  const assignment = /window\._preloads\s*=\s*JSON\.parse\(/.exec(html);
  if (!assignment) throw new ExtractionError('upstream_error', 'Substack returned invalid public trend data.', 502);
  const start = assignment.index + assignment[0].length;
  const end = html.indexOf(')</script>', start);
  if (end < 0) throw new ExtractionError('upstream_error', 'Substack returned invalid public trend data.', 502);
  try {
    const encoded = JSON.parse(html.slice(start, end));
    return object(JSON.parse(encoded)) ?? {};
  } catch {
    throw new ExtractionError('upstream_error', 'Substack returned invalid public trend data.', 502);
  }
}

function leaderboardPost(value: unknown): ExtractedItem | null {
  const entry = object(value);
  const publication = object(entry?.pub);
  const post = object(entry?.mostRecentPost);
  if (!publication || !post || publication.explicit === true || post.is_geoblocked === true) return null;

  const id = count(post.id);
  const title = text(post.title);
  const url = publicUrl(post.canonical_url);
  if (id === undefined || !title || !url) return null;

  const publisher = text(publication.name);
  const publisherUrl = publicationUrl(publication);
  const bylines = Array.isArray(post.publishedBylines)
    ? post.publishedBylines.map((value) => text(object(value)?.name)).filter(Boolean).slice(0, 8)
    : [];
  const author = bylines.join(', ') || text(publication.author_name) || publisher || null;
  const description = (text(post.subtitle) || text(post.description) || text(post.truncated_body_text)).slice(0, 1_000);
  const cover = publicUrl(post.cover_image);
  const logo = publicUrl(publication.logo_url);
  const tags = Array.isArray(post.postTags)
    ? post.postTags.map((value) => text(object(value)?.name)).filter(Boolean).slice(0, 20)
    : [];
  const likeCount = count(post.reaction_count);
  const repostCount = count(post.restacks);
  const commentCount = count(post.comment_count);

  return {
    type: 'article',
    source: 'substack',
    id: String(id),
    url,
    title,
    author,
    publishedAt: date(post.post_date),
    content: [
      `# ${escapeMarkdown(title)}`,
      description ? escapeMarkdown(description) : '',
      publisher ? `Published by ${escapeMarkdown(publisher)}` : '',
      `[Read publication](${url})`,
    ].filter(Boolean).join('\n\n'),
    media: cover ? [{ type: 'image', url: cover, alt: title }] : [],
    attributes: {
      ...(publisher ? { publisher } : {}),
      ...(publisherUrl ? { publisherUrl } : {}),
      ...(description ? { description } : {}),
      ...(logo ? { authorImageUrl: logo } : {}),
      ...(tags.length ? { tags } : {}),
      ...(likeCount !== undefined ? { likeCount } : {}),
      ...(repostCount !== undefined ? { repostCount } : {}),
      ...(commentCount !== undefined ? { commentCount } : {}),
    },
  };
}

/** Return current posts from Substack's public technology publication ranking. */
export async function discoverSubstackTrends(limit: number, fetcher: typeof fetch): Promise<ExtractedItem[]> {
  const boundedLimit = Math.min(Math.max(Math.trunc(limit), 1), MAX_LEADERBOARD_ITEMS);
  const page = await fetchPublicPage(
    new URL('/top/technology', SUBSTACK_ORIGIN),
    fetcher,
    'text/html, application/xhtml+xml;q=0.9',
  );
  if (!page.contentType.includes('text/html') && !page.contentType.includes('application/xhtml+xml')) {
    throw new ExtractionError('upstream_error', 'Substack returned invalid public trend data.', 502);
  }
  const payload = parsePreloads(page.body);
  const entries = Array.isArray(payload.pubsForSeoLeaderboard) ? payload.pubsForSeoLeaderboard : [];
  const items = entries.map(leaderboardPost).filter((item): item is ExtractedItem => item !== null);
  if (!items.length) throw new ExtractionError('not_found', 'No current public Substack posts were found.', 404);
  return items.slice(0, boundedLimit);
}
