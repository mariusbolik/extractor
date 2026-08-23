import { XMLParser } from 'fast-xml-parser';
import { parseHTML } from 'linkedom';
import { ExtractionError } from '../errors';
import { fetchPublicPage } from '../fetch';
import { htmlFragmentToMarkdown } from '../markdown';
import type { ExtractedItem } from '../types';

const QUORA_FEED_ACCEPT = [
  'application/rss+xml',
  'application/atom+xml',
  'application/xml;q=0.9',
  'text/xml;q=0.8',
].join(', ');
const QUORA_FEED_USER_AGENT = 'observe.social/1.0 (+https://observe.social; public RSS reader)';
const QUORA_FEED_TIMEOUT_MS = 4_000;
const XML_MEDIA_TYPES = new Set([
  'application/atom+xml',
  'application/rdf+xml',
  'application/rss+xml',
  'application/xml',
  'text/xml',
]);

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  textNodeName: '#text',
  processEntities: true,
  trimValues: true,
});

type XmlObject = Record<string, unknown>;

function object(value: unknown): XmlObject | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as XmlObject : null;
}

function list<T>(value: T | T[] | undefined): T[] {
  if (value === undefined) return [];
  return Array.isArray(value) ? value : [value];
}

function text(value: unknown): string {
  if (typeof value === 'string' || typeof value === 'number') return String(value).trim();
  const record = object(value);
  return record ? text(record['#text']) : '';
}

function plainText(value: unknown): string {
  const raw = text(value);
  if (!raw) return '';
  const { document } = parseHTML(`<html><body>${raw}</body></html>`);
  return (document.body?.textContent ?? '').replace(/\s+/g, ' ').trim();
}

function isoDate(value: unknown): string | null {
  const raw = text(value);
  const timestamp = Date.parse(raw);
  return raw && Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : null;
}

function quoraUrl(value: unknown): string | null {
  const raw = text(value);
  if (!raw) return null;
  try {
    const url = new URL(raw);
    const hostname = url.hostname.toLowerCase();
    if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.username || url.password) return null;
    if (hostname !== 'quora.com' && !hostname.endsWith('.quora.com')) return null;
    url.protocol = 'https:';
    url.port = '';
    return url.toString();
  } catch {
    return null;
  }
}

function entryLink(entry: XmlObject): string | null {
  for (const link of list(entry.link as unknown | unknown[] | undefined)) {
    const record = object(link);
    const candidate = record ? record['@_href'] ?? record['#text'] : link;
    const relation = record ? text(record['@_rel']) : '';
    const url = quoraUrl(candidate);
    if (url && (!relation || relation === 'alternate')) return url;
  }
  return null;
}

function entryAuthor(entry: XmlObject): string | null {
  const author = object(entry.author);
  return text(entry['dc:creator']) || text(author?.name) || text(entry.author) || null;
}

function entryItem(entry: XmlObject): ExtractedItem | null {
  const url = entryLink(entry);
  const title = plainText(entry.title);
  const bodyHtml = text(entry['content:encoded']) || text(entry.content) || text(entry.description) || text(entry.summary);
  if (!url || (!title && !bodyHtml)) return null;

  const content = bodyHtml ? htmlFragmentToMarkdown(bodyHtml, url) : '';
  return {
    type: 'post',
    source: 'quora',
    id: text(entry.guid) || text(entry.id) || url,
    url,
    title: title || null,
    author: entryAuthor(entry),
    publishedAt: isoDate(entry.pubDate) ?? isoDate(entry.published) ?? isoDate(entry.updated),
    content,
    media: [],
    attributes: { mediaType: 'text' },
  };
}

function feedEntries(parsed: XmlObject): XmlObject[] {
  const channel = object(object(parsed.rss)?.channel);
  if (channel) {
    return list(channel.item as unknown | unknown[] | undefined)
      .map(object)
      .filter((entry): entry is XmlObject => entry !== null);
  }

  const feed = object(parsed.feed);
  if (feed) {
    return list(feed.entry as unknown | unknown[] | undefined)
      .map(object)
      .filter((entry): entry is XmlObject => entry !== null);
  }
  return [];
}

/** Parse only a genuine RSS or Atom document fetched from Quora. */
export function parseQuoraFeedXml(xml: string, limit: number): ExtractedItem[] {
  let parsed: XmlObject;
  try {
    parsed = object(parser.parse(xml)) ?? {};
  } catch {
    throw new ExtractionError('upstream_error', 'Quora returned invalid public feed data.', 502);
  }

  const entries = feedEntries(parsed);
  if (!entries.length) {
    throw new ExtractionError('not_found', 'The Quora topic has no public feed items.', 404);
  }
  const items = entries
    .map(entryItem)
    .filter((item): item is ExtractedItem => item !== null)
    .slice(0, limit);
  if (!items.length) {
    throw new ExtractionError('not_found', 'The Quora topic has no usable public feed items.', 404);
  }
  return items;
}

function topicToken(token: string): string {
  if (token !== token.toLocaleLowerCase('en-US')) return token;
  const [first = '', ...rest] = [...token];
  return `${first.toLocaleUpperCase('en-US')}${rest.join('')}`;
}

/** Build one bounded historical Quora topic-feed candidate from a topic query. */
export function quoraTopicFeedUrl(query: string): URL {
  const tokens = query.normalize('NFKC').match(/[\p{L}\p{N}]+/gu) ?? [];
  if (!tokens.length) {
    throw new ExtractionError('invalid_request', 'The Quora topic query must contain letters or numbers.', 400);
  }
  const slug = tokens.map(topicToken).map(encodeURIComponent).join('-');
  return new URL(`/topic/${slug}/Rss`, 'https://www.quora.com');
}

/**
 * Read a topic's anonymous machine-readable representation. Callers own the
 * indexed discovery fallback so this adapter never fetches Quora HTML.
 */
export async function searchQuoraTopicFeed(
  query: string,
  limit: number,
  fetcher: typeof fetch = fetch,
): Promise<ExtractedItem[]> {
  const response = await fetchPublicPage(
    quoraTopicFeedUrl(query),
    fetcher,
    QUORA_FEED_ACCEPT,
    { 'User-Agent': QUORA_FEED_USER_AGENT },
    undefined,
    QUORA_FEED_TIMEOUT_MS,
  );
  const mediaType = response.contentType.split(';', 1)[0]?.trim().toLowerCase() || '';
  if (!XML_MEDIA_TYPES.has(mediaType)) {
    throw new ExtractionError('upstream_error', 'Quora did not return a public XML feed.', 502);
  }
  return parseQuoraFeedXml(response.body, limit);
}
