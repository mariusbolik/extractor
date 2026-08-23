import { parseHTML } from 'linkedom';
import { fetchPublicPage } from '../fetch';
import { stableSearchId } from '../identity';
import { escapeMarkdown, htmlFragmentToMarkdown } from '../markdown';
import type { ExtractedItem, ExtractionDependencies, ExtractionResult } from '../types';
import { parsePublicFeedXml } from './public-feed';

const MAX_FEED_ITEMS = 20;
const MAX_SUMMARY_LENGTH = 8_000;

function boundedMarkdown(html: string, base: string): string {
  const markdown = htmlFragmentToMarkdown(html, base);
  if (markdown.length <= MAX_SUMMARY_LENGTH) return markdown;
  return `${markdown.slice(0, MAX_SUMMARY_LENGTH).replace(/\s+\S*$/, '').trim()}…`;
}

export function isSubstackPublicationUrl(url: URL): boolean {
  if (!url.hostname.toLowerCase().endsWith('.substack.com')) return false;
  return /^\/(?:feed|archive)?\/?$/i.test(url.pathname);
}

function feedUrl(url: URL): URL {
  return new URL('/feed', url.origin);
}

function substackArticle(entry: ReturnType<typeof parsePublicFeedXml>['entries'][number]): ExtractedItem {
  const summary = boundedMarkdown(entry.summaryHtml || entry.contentHtml, entry.url);
  return {
    type: 'article',
    source: 'substack',
    id: entry.id,
    url: entry.url,
    title: entry.title,
    author: entry.author,
    publishedAt: entry.publishedAt,
    content: [
      entry.title ? `# ${escapeMarkdown(entry.title)}` : '',
      summary,
      `[Read publication](${entry.url})`,
    ].filter(Boolean).join('\n\n'),
    media: entry.media,
    attributes: {
      ...(summary ? { description: summary.replace(/\s+/g, ' ').slice(0, 1_000) } : {}),
    },
  };
}

export async function extractSubstackFeed(
  requestedUrl: URL,
  dependencies: ExtractionDependencies = {},
): Promise<ExtractionResult | null> {
  const endpoint = feedUrl(requestedUrl);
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
    return null;
  }
  if (!/^substack$/i.test(feed.generator)) return null;
  const items = feed.entries.map(substackArticle);
  const title = feed.title || 'Publication feed';
  return {
    type: 'feed',
    source: 'substack',
    id: await stableSearchId('substack-feed', { origin: requestedUrl.origin }),
    url: requestedUrl.toString(),
    title,
    author: null,
    publishedAt: feed.updatedAt,
    content: [
      `# ${escapeMarkdown(title)}`,
      feed.description ? escapeMarkdown(feed.description) : '',
      ...items.map((item) => `- [${escapeMarkdown(item.title || 'Untitled article')}](${item.url})${item.author ? ` — ${escapeMarkdown(item.author)}` : ''}`),
    ].filter(Boolean).join('\n\n'),
    media: feed.imageUrl ? [{ type: 'image', url: feed.imageUrl, alt: title }] : [],
    attributes: {
      feedType: 'publication',
      ...(feed.description ? { description: feed.description } : {}),
      ...(feed.language ? { language: feed.language } : {}),
      resultCount: items.length,
    },
    items,
    method: 'substack-rss',
  };
}

/** Recognize a custom-domain publication from already fetched root HTML. */
export async function extractSubstackFeedFromHtml(
  html: string,
  url: URL,
  dependencies: ExtractionDependencies,
): Promise<ExtractionResult | null> {
  if (!/^\/(?:archive)?\/?$/i.test(url.pathname)) return null;
  const { document } = parseHTML(html);
  const generator = document.querySelector('meta[name="generator"]')?.getAttribute('content') ?? '';
  const signals = /substack/i.test(generator)
    || (html.includes('substackcdn.com') && /substack\.com|publication_id/i.test(html));
  if (!signals) return null;
  return extractSubstackFeed(url, dependencies);
}
