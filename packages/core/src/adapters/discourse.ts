import { parseHTML } from 'linkedom';
import { fetchPublicPage } from '../fetch';
import { stableSearchId } from '../identity';
import { escapeMarkdown, htmlFragmentToMarkdown } from '../markdown';
import type { ExtractedItem, ExtractionDependencies, ExtractionResult } from '../types';
import { parsePublicFeedXml } from './public-feed';

const MAX_FEED_ITEMS = 20;
const MAX_SUMMARY_LENGTH = 8_000;

export function isPossibleDiscourseListingUrl(url: URL): boolean {
  return /^\/(?:latest|hot|top)(?:\.rss)?\/?$/i.test(url.pathname)
    || /^\/(?:c|tag|tags)\/[^?#]+(?:\.rss)?\/?$/i.test(url.pathname);
}

function discourseFeedUrl(url: URL): URL {
  const endpoint = new URL(url);
  endpoint.search = '';
  endpoint.hash = '';
  endpoint.pathname = endpoint.pathname.replace(/\/+$/, '').replace(/\.rss$/i, '') + '.rss';
  return endpoint;
}

function boundedMarkdown(html: string, base: string): string {
  const markdown = htmlFragmentToMarkdown(html, base);
  if (markdown.length <= MAX_SUMMARY_LENGTH) return markdown;
  return `${markdown.slice(0, MAX_SUMMARY_LENGTH).replace(/\s+\S*$/, '').trim()}…`;
}

function discourseTopic(entry: ReturnType<typeof parsePublicFeedXml>['entries'][number]): ExtractedItem {
  const summary = boundedMarkdown(entry.summaryHtml || entry.contentHtml, entry.url);
  return {
    type: 'post',
    source: 'discourse',
    id: entry.id,
    url: entry.url,
    title: entry.title,
    author: entry.author,
    publishedAt: entry.publishedAt,
    content: [
      entry.title ? `# ${escapeMarkdown(entry.title)}` : '',
      summary,
      `[Open discussion](${entry.url})`,
    ].filter(Boolean).join('\n\n'),
    media: entry.media,
    attributes: {
      ...(entry.categories.length ? { tags: entry.categories } : {}),
      mediaType: entry.media.length ? 'mixed' : 'text',
    },
  };
}

export async function extractDiscourseFeed(
  requestedUrl: URL,
  dependencies: ExtractionDependencies = {},
): Promise<ExtractionResult | null> {
  const endpoint = discourseFeedUrl(requestedUrl);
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
  if (!/xmlns:discourse\s*=|<discourse:/i.test(response.body)) return null;
  let feed;
  try {
    feed = parsePublicFeedXml(response.body, endpoint.toString(), MAX_FEED_ITEMS);
  } catch {
    return null;
  }
  const items = feed.entries.map(discourseTopic);
  const title = feed.title || 'Discussion feed';
  return {
    type: 'feed',
    source: 'discourse',
    id: await stableSearchId('discourse-feed', { url: endpoint.toString() }),
    url: requestedUrl.toString(),
    title,
    author: null,
    publishedAt: feed.updatedAt,
    content: [
      `# ${escapeMarkdown(title)}`,
      feed.description ? escapeMarkdown(feed.description) : '',
      ...items.map((item) => `- [${escapeMarkdown(item.title || 'Untitled topic')}](${item.url})${item.author ? ` — ${escapeMarkdown(item.author)}` : ''}`),
    ].filter(Boolean).join('\n\n'),
    media: feed.imageUrl ? [{ type: 'image', url: feed.imageUrl, alt: title }] : [],
    attributes: {
      feedType: 'discussion-listing',
      ...(feed.description ? { description: feed.description } : {}),
      ...(feed.language ? { language: feed.language } : {}),
      resultCount: items.length,
    },
    items,
    method: 'discourse-rss',
  };
}

/** Recognize a custom Discourse root from HTML already retrieved by the generic extractor. */
export async function extractDiscourseFeedFromHtml(
  html: string,
  url: URL,
  dependencies: ExtractionDependencies,
): Promise<ExtractionResult | null> {
  if (!/^\/?$/i.test(url.pathname)) return null;
  const { document } = parseHTML(html);
  const generator = document.querySelector('meta[name="generator"]')?.getAttribute('content') ?? '';
  if (!/^discourse\b/i.test(generator.trim())) return null;
  const result = await extractDiscourseFeed(new URL('/latest', url.origin), dependencies);
  return result ? { ...result, url: url.toString() } : null;
}
