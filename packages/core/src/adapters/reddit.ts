import { XMLParser } from 'fast-xml-parser';
import { parseHTML } from 'linkedom';
import { ExtractionError } from '../errors';
import { fetchPublicPage } from '../fetch';
import { escapeMarkdown, htmlFragmentToMarkdown } from '../markdown';
import type { ExtractedItem, ExtractionDependencies, ExtractionResult } from '../types';

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  textNodeName: '#text',
  processEntities: true,
});

// Reddit's public endpoints ask clients to identify their application. Keep
// this honest and stable: it is neither a browser impersonation nor a rotating
// identifier, and it gives Reddit a meaningful contact URL for this traffic.
const REDDIT_USER_AGENT = 'observe.social/1.0 (+https://observe.social; public social signal observation)';

function list<T>(value: T | T[] | undefined): T[] {
  if (value === undefined) return [];
  return Array.isArray(value) ? value : [value];
}

function text(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return String(value);
  if (value && typeof value === 'object' && '#text' in value) return text((value as Record<string, unknown>)['#text']);
  return '';
}

function entryUrl(entry: Record<string, unknown>): string {
  const links = list(entry.link as Record<string, unknown> | Record<string, unknown>[] | undefined);
  const alternate = links.find((link) => link['@_rel'] === 'alternate') ?? links[0];
  return text(alternate?.['@_href']);
}

function makeRssUrl(url: URL): URL {
  let path = url.pathname.replace(/\/+$/, '').replace(/\.rss$/i, '');
  if (!path) path = '/';
  const suffix = path === '/' ? '.rss' : `${path}/.rss`;
  const rss = new URL(`https://www.reddit.com${suffix}`);
  rss.search = url.search;
  return rss;
}

function oldRedditUrl(url: URL): URL {
  const output = new URL(url);
  output.protocol = 'https:';
  output.hostname = 'old.reddit.com';
  output.port = '';
  output.search = '';
  output.hash = '';
  return output;
}

function publicHttpUrl(value: string | null | undefined, base?: string): string | null {
  if (!value?.trim()) return null;
  try {
    const url = new URL(value, base);
    if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.username || url.password) return null;
    return url.toString();
  } catch {
    return null;
  }
}

function positiveInteger(value: string | null): number | undefined {
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : undefined;
}

/** Cheap post-only rescue. It intentionally reads the submission, not comments. */
async function extractOldRedditPost(
  url: URL,
  dependencies: ExtractionDependencies,
): Promise<ExtractionResult> {
  const response = await fetchPublicPage(
    oldRedditUrl(url),
    dependencies.fetcher ?? fetch,
    'text/html, application/xhtml+xml;q=0.9',
    { 'User-Agent': REDDIT_USER_AGENT },
  );
  const { document } = parseHTML(response.body);
  const post = document.querySelector('.thing.link[data-type="link"], .thing.link[data-fullname^="t3_"]');
  if (!post) throw new ExtractionError('not_found', 'No public Reddit post was found.', 404);

  const canonical = publicHttpUrl(
    document.querySelector('link[rel="canonical"]')?.getAttribute('href'),
    url.toString(),
  ) ?? new URL(post.getAttribute('data-permalink') || url.pathname, 'https://www.reddit.com').toString();
  const title = post.querySelector('.entry .title a.title')?.textContent?.trim()
    || document.querySelector('meta[property="og:title"]')?.getAttribute('content')?.trim()
    || 'Reddit post';
  const authorName = post.querySelector('.entry .tagline .author')?.textContent?.trim() || '';
  const author = authorName ? `u/${authorName}` : null;
  const publishedAt = post.querySelector('.entry .tagline time')?.getAttribute('datetime')?.trim() || null;
  const body = post.querySelector('.entry .usertext-body .md');
  const bodyMarkdown = body ? htmlFragmentToMarkdown(body.innerHTML, canonical) : '';
  const outbound = publicHttpUrl(post.querySelector('.entry .title a.title')?.getAttribute('href'), canonical);
  const readable = bodyMarkdown
    || (outbound && outbound !== canonical ? `[Open linked page](${outbound})` : '');
  const imageUrl = publicHttpUrl(document.querySelector('meta[property="og:image"]')?.getAttribute('content'));
  const imageWidth = positiveInteger(document.querySelector('meta[property="og:image:width"]')?.getAttribute('content') ?? null);
  const imageHeight = positiveInteger(document.querySelector('meta[property="og:image:height"]')?.getAttribute('content') ?? null);
  const media = imageUrl ? [{
    type: 'image' as const,
    url: imageUrl,
    alt: `${title} thumbnail`,
    ...(imageWidth ? { width: imageWidth } : {}),
    ...(imageHeight ? { height: imageHeight } : {}),
  }] : [];
  const content = [
    `# ${escapeMarkdown(title)}`,
    readable,
    `[View on Reddit](${canonical})`,
  ].filter(Boolean).join('\n\n');

  return {
    type: 'post',
    source: 'reddit',
    id: canonical.match(/\/comments\/([a-z0-9]+)/i)?.[1] ?? null,
    url: canonical,
    title,
    author,
    publishedAt,
    content,
    media,
    attributes: {
      ...(author ? { handle: author } : {}),
      mediaType: media.length ? 'image' : 'text',
    },
    method: 'reddit-html',
  };
}

export async function extractReddit(
  url: URL,
  dependencies: ExtractionDependencies,
): Promise<ExtractionResult> {
  const isPost = /\/comments\/[a-z0-9]+/i.test(url.pathname);
  const rssUrl = makeRssUrl(url);
  let response;
  try {
    response = await fetchPublicPage(
      rssUrl,
      dependencies.fetcher ?? fetch,
      'application/atom+xml, application/rss+xml, application/xml, text/xml;q=0.9',
      { 'User-Agent': REDDIT_USER_AGENT },
    );
  } catch (error) {
    if (isPost) return extractOldRedditPost(url, dependencies);
    throw error;
  }

  let feed: Record<string, unknown>;
  try {
    feed = parser.parse(response.body).feed as Record<string, unknown>;
  } catch {
    if (isPost) return extractOldRedditPost(url, dependencies);
    throw new ExtractionError('upstream_error', 'Reddit returned an invalid public response.', 502);
  }

  if (!feed) {
    if (isPost) return extractOldRedditPost(url, dependencies);
    throw new ExtractionError('not_found', 'No public Reddit content was found.', 404);
  }
  const entries = list(feed.entry as Record<string, unknown> | Record<string, unknown>[] | undefined);
  if (!entries.length) {
    if (isPost) return extractOldRedditPost(url, dependencies);
    throw new ExtractionError('not_found', 'The Reddit page contains no public posts.', 404);
  }

  const items: ExtractedItem[] = entries.map((entry) => {
    const permalink = entryUrl(entry) || url.toString();
    const bodyHtml = text(entry.content);
    const author = text((entry.author as Record<string, unknown> | undefined)?.name).trim() || null;
    return {
      type: 'post',
      source: 'reddit',
      id: permalink.match(/\/comments\/([a-z0-9]+)/i)?.[1] ?? null,
      url: permalink,
      title: text(entry.title).trim() || null,
      author,
      publishedAt: text(entry.updated).trim() || text(entry.published).trim() || null,
      content: htmlFragmentToMarkdown(bodyHtml, permalink),
      media: [],
      attributes: author ? { handle: author } : {},
    };
  });

  if (isPost) {
    const item = items[0];
    const content = [
      item.title ? `# ${escapeMarkdown(item.title)}` : '# Reddit post',
      item.content,
      `[View on Reddit](${item.url})`,
    ].filter(Boolean).join('\n\n');
    return {
      ...item,
      content,
      method: 'reddit-rss',
    };
  }

  const title = text(feed.title).trim() || 'Reddit feed';
  const content = [
    `# ${escapeMarkdown(title)}`,
    ...items.map((item) => [
      `## [${escapeMarkdown(item.title || 'Untitled post')}](${item.url})`,
      item.author ? `By ${escapeMarkdown(item.author)}` : '',
      item.content,
    ].filter(Boolean).join('\n\n')),
  ].join('\n\n---\n\n');

  return {
    type: 'feed',
    url: url.toString(),
    source: 'reddit',
    id: url.pathname.match(/^\/(?:r|u|user)\/([^/]+)/i)?.[1] ?? null,
    title,
    author: null,
    publishedAt: text(feed.updated).trim() || null,
    content,
    media: [],
    attributes: { feedType: /\/r\//i.test(url.pathname) ? 'community' : 'profile' },
    items,
    method: 'reddit-rss',
  };
}
